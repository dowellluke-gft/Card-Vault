// Grayscale and enlarge the number and name bands so the small print is readable.
import { NAME_CROP, NUMBER_CROP, NUMBER_CROP_WIDE, cropPixels, type NormRect } from './crops';

export interface CardCrops {
  number: HTMLCanvasElement;
  numberWide: HTMLCanvasElement;
  name: HTMLCanvasElement;
  width: number;
  height: number;
}

export async function prepareCardCrops(blob: Blob): Promise<CardCrops> {
  const bitmap = await createImageBitmap(blob);
  try {
    return {
      number: renderCrop(bitmap, bitmap.width, bitmap.height, NUMBER_CROP, 3, 1.7),
      numberWide: renderCrop(bitmap, bitmap.width, bitmap.height, NUMBER_CROP_WIDE, 2, 1.5),
      name: renderCrop(bitmap, bitmap.width, bitmap.height, NAME_CROP, 2, 1.35),
      width: bitmap.width,
      height: bitmap.height,
    };
  } finally {
    bitmap.close();
  }
}

function renderCrop(
  source: CanvasImageSource,
  sw: number,
  sh: number,
  rect: NormRect,
  scale: number,
  contrast: number,
): HTMLCanvasElement {
  const crop = cropPixels(sw, sh, rect);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, crop.w * scale);
  canvas.height = Math.max(1, crop.h * scale);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return canvas;
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(source, crop.x, crop.y, crop.w, crop.h, 0, 0, canvas.width, canvas.height);
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const data = image.data;
  for (let i = 0; i < data.length; i += 4) {
    const y = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    const v = Math.max(0, Math.min(255, (y - 128) * contrast + 140));
    data[i] = data[i + 1] = data[i + 2] = v;
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}
