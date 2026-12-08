// Several preprocess passes per band so glare and dark ink both get a chance.

import {
  ART_CROP,
  NAME_CROP,
  NUMBER_CROP,
  NUMBER_CROP_RIGHT,
  NUMBER_CROP_WIDE,
  cropPixels,
  type NormRect,
} from './crops';

export type PassKind = 'contrast' | 'stretch' | 'threshold' | 'invert';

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
    numberLeft: bandPasses(card, w, h, NUMBER_CROP, 3),
    numberWide: bandPasses(card, w, h, NUMBER_CROP_WIDE, 2.5),
    numberRight: bandPasses(card, w, h, NUMBER_CROP_RIGHT, 3),
    name: bandPasses(card, w, h, NAME_CROP, 2.5),
    art: renderCrop(card, w, h, ART_CROP, 1, 'contrast', 1.2),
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

function bandPasses(source: HTMLCanvasElement, sw: number, sh: number, rect: NormRect, scale: number): BandPass[] {
  const kinds: PassKind[] = ['contrast', 'stretch', 'threshold', 'invert'];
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
    const y = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    gray[j] = y;
    if (y < min) min = y;
    if (y > max) max = y;
  }
  const mid = (min + max) / 2;
  for (let i = 0, j = 0; i < data.length; i += 4, j++) {
    let v = gray[j];
    if (kind === 'stretch') {
      v = max <= min ? v : ((v - min) / (max - min)) * 255;
    } else if (kind === 'threshold') {
      // Local-ish: compare to neighborhood mean approximated by global mid + contrast.
      v = v > mid ? 255 : 0;
    } else if (kind === 'invert') {
      v = 255 - Math.max(0, Math.min(255, (v - 128) * contrast + 140));
    } else {
      v = Math.max(0, Math.min(255, (v - 128) * contrast + 140));
    }
    data[i] = data[i + 1] = data[i + 2] = v;
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}
