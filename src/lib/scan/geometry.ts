// Card corners and perspective math. Points are normalized 0–1 unless noted as pixels.

export interface Point {
  x: number;
  y: number;
}

/** Top-left, top-right, bottom-right, bottom-left. */
export type Quad = [Point, Point, Point, Point];

/** Standard Pokémon card aspect (width : height). */
export const CARD_ASPECT = 63 / 88;

export const FLAT_WIDTH = 504;
export const FLAT_HEIGHT = 704;

export function clamp01(n: number) {
  return Math.max(0, Math.min(1, n));
}

export function orderQuad(points: Point[]): Quad {
  if (points.length !== 4) throw new Error('Need four corners');
  const sorted = [...points].sort((a, b) => a.y - b.y || a.x - b.x);
  const top = sorted.slice(0, 2).sort((a, b) => a.x - b.x);
  const bottom = sorted.slice(2).sort((a, b) => a.x - b.x);
  return [top[0], top[1], bottom[1], bottom[0]];
}

/** Full-frame quad when detection fails. */
export function fullFrameQuad(): Quad {
  return [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 1, y: 1 },
    { x: 0, y: 1 },
  ];
}

export function quadToPixels(quad: Quad, width: number, height: number): Quad {
  return quad.map((p) => ({
    x: clamp01(p.x) * Math.max(1, width),
    y: clamp01(p.y) * Math.max(1, height),
  })) as Quad;
}

export function pixelsToNorm(quad: Quad, width: number, height: number): Quad {
  const w = Math.max(1, width);
  const h = Math.max(1, height);
  return quad.map((p) => ({ x: clamp01(p.x / w), y: clamp01(p.y / h) })) as Quad;
}

/**
 * 3×3 perspective matrix that maps unit square (0,0)–(1,1) onto the destination quad,
 * returned as row-major 9 numbers. Used to sample the source photo when flattening.
 */
export function perspectiveFromUnitSquare(dest: Quad): number[] {
  const [tl, tr, br, bl] = dest;
  // Solve for homography H such that H * [u,v,1] = [x,y,w] for the four corners.
  // Standard linear system for 8 DOF (h33 = 1).
  const A: number[][] = [];
  const b: number[] = [];
  const pairs: [number, number, Point][] = [
    [0, 0, tl],
    [1, 0, tr],
    [1, 1, br],
    [0, 1, bl],
  ];
  for (const [u, v, p] of pairs) {
    A.push([u, v, 1, 0, 0, 0, -p.x * u, -p.x * v]);
    b.push(p.x);
    A.push([0, 0, 0, u, v, 1, -p.y * u, -p.y * v]);
    b.push(p.y);
  }
  const h = solve8(A, b);
  return [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1];
}

/** Inverse of a 3×3 matrix (row-major). */
export function invert3(m: number[]): number[] {
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h;
  const B = f * g - d * i;
  const C = d * h - e * g;
  const D = c * h - b * i;
  const E = a * i - c * g;
  const F = b * g - a * h;
  const G = b * f - c * e;
  const H = c * d - a * f;
  const I = a * e - b * d;
  const det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-12) return [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const s = 1 / det;
  return [A * s, D * s, G * s, B * s, E * s, H * s, C * s, F * s, I * s];
}

/** Map a point through a 3×3 homography. */
export function applyHomography(m: number[], x: number, y: number): Point {
  const w = m[6] * x + m[7] * y + m[8];
  if (Math.abs(w) < 1e-12) return { x, y };
  return {
    x: (m[0] * x + m[1] * y + m[2]) / w,
    y: (m[3] * x + m[4] * y + m[5]) / w,
  };
}

/** Gaussian elimination for an 8×8 system. */
function solve8(A: number[][], b: number[]): number[] {
  const n = 8;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(M[r][col]) > Math.abs(M[pivot][col])) pivot = r;
    [M[col], M[pivot]] = [M[pivot], M[col]];
    const div = M[col][col] || 1e-12;
    for (let c = col; c <= n; c++) M[col][c] /= div;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = M[r][col];
      for (let c = col; c <= n; c++) M[r][c] -= f * M[col][c];
    }
  }
  return M.map((row) => row[n]);
}
