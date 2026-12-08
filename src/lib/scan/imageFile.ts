// Shrink a card photo before it is stored. The bytes stay in this browser.

export function fittedSize(width: number, height: number, maxEdge: number): { width: number; height: number } {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const edge = Math.max(w, h);
  if (edge <= maxEdge) return { width: w, height: h };
  const scale = maxEdge / edge;
  return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) };
}

/** JPEG, longest side at most `maxEdge`. Used for the saved photo and for the OCR pass. */
export async function downscaleJpeg(file: Blob, maxEdge: number, quality = 0.82): Promise<Blob> {
  if (typeof createImageBitmap !== 'function') throw new Error('This browser cannot read that picture.');
  const bitmap = await createImageBitmap(file);
  try {
    const { width, height } = fittedSize(bitmap.width, bitmap.height, maxEdge);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('This browser cannot read that picture.');
    ctx.drawImage(bitmap, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob((b) => resolve(b), 'image/jpeg', quality));
    if (!blob) throw new Error('This browser cannot read that picture.');
    return blob;
  } finally {
    bitmap.close();
  }
}
