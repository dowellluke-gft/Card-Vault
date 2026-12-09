// Several preprocess passes per band so glare and dark ink both get a chance.

import {
  ART_CROP,
  NAME_CROP,
  NUMBER_CROP,
  NUMBER_CROP_RIGHT,
  NUMBER_CROP_WIDE,
  ORIGINAL_BOTTOM_LEFT,
  ORIGINAL_BOTTOM_STRIP,
  ORIGINAL_NAME_BAND,
  cropPixels,
  type NormRect,
} from './crops';

export type PassKind =
  | 'contrast'
  | 'stretch'
  | 'threshold'
  | 'invert'
  | 'adaptive'
  | 'holo'
  | 'gray';

export interface BandPass {
  kind: PassKind;
  canvas: HTMLCanvasElement;
}

export interface PreparedBands {
  numberLeft: BandPass[];
  numberWide: BandPass[];
  numberRight: BandPass[];
  name: BandPass[];
  art: HTMLCanvasElement;
  width: number;
  height: number;
}

/** Build OCR canvases from an already-flattened card canvas. */
export function prepareBandsFromCard(card: HTMLCanvasElement): PreparedBands {
  const w = card.width;
  const h = card.height;
  return {
    numberLeft: bandPasses(card, w, h, NUMBER_CROP, 3, 'number'),
    numberWide: bandPasses(card, w, h, NUMBER_CROP_WIDE, 2.5, 'number'),
    numberRight: bandPasses(card, w, h, NUMBER_CROP_RIGHT, 3, 'number'),
    name: bandPasses(card, w, h, NAME_CROP, 3, 'name'),
    art: renderCrop(card, w, h, ART_CROP, 1, 'contrast', 1.2),
    width: w,
    height: h,
  };
}

/**
 * OCR bands from the original photo (letterboxed or raw). Uses a generous bottom
 * third so a processed crop that shaved the number strip cannot dead-end ID.
 */
export function prepareBandsFromOriginalFrame(frame: HTMLCanvasElement): PreparedBands {
  const w = frame.width;
  const h = frame.height;
  return {
    numberLeft: bandPasses(frame, w, h, ORIGINAL_BOTTOM_LEFT, 2.5, 'number'),
    numberWide: bandPasses(frame, w, h, ORIGINAL_BOTTOM_STRIP, 2, 'number'),
    numberRight: bandPasses(frame, w, h, NUMBER_CROP_RIGHT, 2.5, 'number'),
    name: bandPasses(frame, w, h, ORIGINAL_NAME_BAND, 2.5, 'name'),
    art: renderCrop(frame, w, h, ART_CROP, 1, 'contrast', 1.2),
    width: w,
    height: h,
  };
}

/** @deprecated Prefer flatten → prepareBandsFromCard. Kept for older call sites. */
export async function prepareCardCrops(blob: Blob) {
  const bitmap = await createImageBitmap(blob);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Could not read the photo.');
    ctx.drawImage(bitmap, 0, 0);
    const bands = prepareBandsFromCard(canvas);
    return {
      number: bands.numberLeft[0]?.canvas ?? canvas,
      numberWide: bands.numberWide[0]?.canvas ?? canvas,
      name: bands.name[0]?.canvas ?? canvas,
      width: bitmap.width,
      height: bitmap.height,
    };
  } finally {
    bitmap.close();
  }
}

function bandPasses(
  source: HTMLCanvasElement,
  sw: number,
  sh: number,
  rect: NormRect,
  scale: number,
  band: 'number' | 'name',
): BandPass[] {
  const kinds: PassKind[] =
    band === 'name'
      ? ['gray', 'contrast', 'stretch', 'adaptive', 'invert', 'holo', 'threshold']
      : ['contrast', 'stretch', 'threshold', 'invert', 'holo'];
  return kinds.map((kind) => ({
    kind,
    canvas: renderCrop(source, sw, sh, rect, scale, kind, kind === 'contrast' ? 1.7 : 1.4),
  }));
}

function renderCrop(
  source: CanvasImageSource,
  sw: number,
  sh: number,
  rect: NormRect,
  scale: number,
  kind: PassKind,
  contrast: number,
): HTMLCanvasElement {
  const crop = cropPixels(sw, sh, rect);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(crop.w * scale));
  canvas.height = Math.max(1, Math.round(crop.h * scale));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return canvas;
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(source, crop.x, crop.y, crop.w, crop.h, 0, 0, canvas.width, canvas.height);
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const data = image.data;
  const gray = new Float32Array(canvas.width * canvas.height);
  let min = 255;
  let max = 0;
  for (let i = 0, j = 0; i < data.length; i += 4, j++) {
    let y: number;
    if (kind === 'holo') {
      // Holo glare is bright and saturated; keep the darkest channel so foil flash drops out.
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const channelMin = Math.min(r, g, b);
      const maxc = Math.max(r, g, b);
      const sat = maxc === 0 ? 0 : (maxc - channelMin) / maxc;
      y = sat > 0.35 ? channelMin * 0.55 + (0.299 * r + 0.587 * g + 0.114 * b) * 0.45 : channelMin;
    } else {
      y = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    }
    gray[j] = y;
    if (y < min) min = y;
    if (y > max) max = y;
  }
  const mid = (min + max) / 2;
  const w = canvas.width;
  const h = canvas.height;
  for (let i = 0, j = 0; i < data.length; i += 4, j++) {
    let v = gray[j];
    if (kind === 'stretch') {
      v = max <= min ? v : ((v - min) / (max - min)) * 255;
    } else if (kind === 'threshold') {
      v = v > mid ? 255 : 0;
    } else if (kind === 'adaptive') {
      // Cheap local mean via a small box around the pixel.
      const x = j % w;
      const y = (j / w) | 0;
      const r = 4;
      let sum = 0;
      let n = 0;
      for (let dy = -r; dy <= r; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        for (let dx = -r; dx <= r; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= w) continue;
          sum += gray[yy * w + xx];
          n++;
        }
      }
      const local = n ? sum / n : mid;
      v = gray[j] > local - 8 ? 255 : 0;
    } else if (kind === 'invert') {
      v = 255 - Math.max(0, Math.min(255, (v - 128) * contrast + 140));
    } else if (kind === 'gray') {
      v = Math.max(0, Math.min(255, v));
    } else if (kind === 'holo') {
      v = Math.max(0, Math.min(255, (v - 128) * 1.55 + 128));
    } else {
      v = Math.max(0, Math.min(255, (v - 128) * contrast + 140));
    }
    data[i] = data[i + 1] = data[i + 2] = v;
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}
