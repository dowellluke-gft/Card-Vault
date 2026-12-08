import { describe, expect, it } from 'vitest';
import { fittedSize } from './imageFile';

describe('fittedSize', () => {
  it('leaves a small photo alone and caps the long edge', () => {
    expect(fittedSize(800, 600, 1024)).toEqual({ width: 800, height: 600 });
    expect(fittedSize(2000, 1000, 1024)).toEqual({ width: 1024, height: 512 });
    expect(fittedSize(1000, 2000, 1024)).toEqual({ width: 512, height: 1024 });
  });
});
