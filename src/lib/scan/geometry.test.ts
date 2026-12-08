import { describe, expect, it } from 'vitest';
import { applyHomography, orderQuad, perspectiveFromUnitSquare } from './geometry';

describe('geometry', () => {
  it('orders four corners TL TR BR BL', () => {
    const q = orderQuad([
      { x: 0.9, y: 0.1 },
      { x: 0.1, y: 0.1 },
      { x: 0.1, y: 0.9 },
      { x: 0.9, y: 0.9 },
    ]);
    expect(q[0]).toEqual({ x: 0.1, y: 0.1 });
    expect(q[1]).toEqual({ x: 0.9, y: 0.1 });
    expect(q[2]).toEqual({ x: 0.9, y: 0.9 });
    expect(q[3]).toEqual({ x: 0.1, y: 0.9 });
  });

  it('maps the unit square onto a pixel quad', () => {
    const dest = [
      { x: 10, y: 20 },
      { x: 110, y: 20 },
      { x: 110, y: 220 },
      { x: 10, y: 220 },
    ] as const;
    const m = perspectiveFromUnitSquare([...dest]);
    const tl = applyHomography(m, 0, 0);
    const br = applyHomography(m, 1, 1);
    expect(tl.x).toBeCloseTo(10, 5);
    expect(tl.y).toBeCloseTo(20, 5);
    expect(br.x).toBeCloseTo(110, 5);
    expect(br.y).toBeCloseTo(220, 5);
  });
});
