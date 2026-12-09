import { describe, expect, it } from 'vitest';
import { NAME_CROP, NUMBER_CROP, NUMBER_CROP_RIGHT, NUMBER_CROP_WIDE, SET_SYMBOL_CROP, cropPixels } from './crops';

describe('card crops', () => {
  it('keeps the number crop in the bottom-left and the name crop along the top', () => {
    expect(NUMBER_CROP.y).toBeGreaterThan(0.7);
    expect(NUMBER_CROP.x).toBeLessThanOrEqual(0.05);
    expect(NUMBER_CROP.x + NUMBER_CROP.w).toBeLessThanOrEqual(1);
    expect(NAME_CROP.y).toBeLessThan(0.1);
    expect(NAME_CROP.y + NAME_CROP.h).toBeLessThan(0.2);
    // Name stays left of HP; number stays clear of the bottom-center celebration stamp.
    expect(NAME_CROP.x + NAME_CROP.w).toBeLessThan(0.6);
    expect(NUMBER_CROP.x + NUMBER_CROP.w).toBeLessThan(0.55);
    expect(NUMBER_CROP_RIGHT.x).toBeGreaterThan(0.3);
    // Set symbol sits bottom-left, left of the collector number strip.
    expect(SET_SYMBOL_CROP.y).toBeGreaterThan(0.85);
    expect(SET_SYMBOL_CROP.x + SET_SYMBOL_CROP.w).toBeLessThan(0.25);
  });

  it('maps crops into pixel bounds', () => {
    const number = cropPixels(1000, 1400, NUMBER_CROP);
    expect(number.x).toBeLessThanOrEqual(30);
    expect(number.y).toBeGreaterThan(1000);
    expect(number.x + number.w).toBeLessThanOrEqual(1000);
    expect(number.y + number.h).toBeLessThanOrEqual(1400);

    const wide = cropPixels(1000, 1400, NUMBER_CROP_WIDE);
    expect(wide.h).toBeGreaterThan(number.h);
    expect(wide.y).toBeLessThan(number.y);

    const name = cropPixels(63, 88, NAME_CROP);
    expect(name.w).toBeGreaterThan(0);
    expect(name.h).toBeGreaterThan(0);
    expect(name.x + name.w).toBeLessThanOrEqual(63);
    expect(name.y + name.h).toBeLessThanOrEqual(88);
  });
});
