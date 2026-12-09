// Map a vision identify payload into the scanner's ParsedCardText shape for ScanConfirm.

import { celebrationBindingFromIndex } from '../scan/celebrationIndex';
import type { ParsedCardText } from '../scan/parseOcr';
import type { VisionIdentifyResult } from './types';

export function visionToParsed(vision: VisionIdentifyResult): ParsedCardText {
  const celebration =
    vision.collectionIndex != null ? celebrationBindingFromIndex(vision.collectionIndex) : null;

  // Prefer primary collector number; if the model only saw NN/30, fall back via celebration map.
  let number = vision.collectorNumber;
  let total = vision.setTotal;
  if ((number == null || total == null) && celebration) {
    number = number ?? celebration.originalNumber;
    total = total ?? celebration.originalTotal;
  }

  const setCode = vision.setCode?.trim().toUpperCase() || (celebration ? '30C' : '');
  const isPromo = !total && !!setCode && /^(SVP|MEP|SWSH|SMP|XYP|BWP|DP|HGSS|BW|XY|SM)$/i.test(setCode);

  const rawNumber =
    number != null && total != null
      ? `${String(number).padStart(total >= 100 ? 3 : 0, '0')}/${String(total).padStart(total >= 100 ? 3 : 0, '0')}`
      : number != null
        ? String(number)
        : '';

  return {
    number,
    prefix: '',
    total,
    name: vision.name?.trim() || null,
    setCode,
    regulationMark: vision.regulationMark?.trim().toUpperCase() || '',
    isPromo,
    collectionIndex: vision.collectionIndex,
    hasHardFraction: number != null && total != null,
    rawNumber,
    rawName: vision.name?.trim() || '',
  };
}
