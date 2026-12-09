// Resolve a vision-model identify payload against a local catalog.
// Match order: name first (hard gate) → number/total → set code → printing hints.
// NEVER offer a card whose name conflicts with the model's name.

import { celebrationBindingFromIndex } from '../scan/celebrationIndex';
import { localIdParts, nameSimilarity } from '../scan/match';
import { setIdsForCode } from '../scan/setCodes';
import type {
  PrintingHint,
  ResolveVisionResult,
  ResolvedVisionMatch,
  VisionCatalogCard,
  VisionCatalogPrinting,
  VisionIdentifyResult,
} from './types';

const NAME_MATCH_MIN = 0.72;
/** Below this, the catalog name conflicts with the model — drop the candidate entirely. */
const NAME_CONFLICT_MAX = 0.4;

export function resolveVisionCatalog(
  vision: VisionIdentifyResult,
  catalog: VisionCatalogCard[],
  printingsByCardId: Record<string, VisionCatalogPrinting[]> = {},
): ResolveVisionResult {
  const modelName = vision.name?.trim() || null;
  if (!modelName || modelName.length < 2) {
    return { matches: [], confidentMatch: false, reason: 'Model did not read a card name.' };
  }

  const celebration =
    vision.collectionIndex != null ? celebrationBindingFromIndex(vision.collectionIndex) : null;
  const codeIds = vision.setCode ? new Set(setIdsForCode(vision.setCode)) : null;

  const named: { card: VisionCatalogCard; nameScore: number }[] = [];
  for (const card of catalog) {
    const nameScore = nameSimilarity(modelName, card.name);
    // Hard gate: never offer a conflicting name, even if number/total align.
    if (nameScore > 0 && nameScore < NAME_CONFLICT_MAX) continue;
    if (nameScore < NAME_MATCH_MIN && !softNameKeep(modelName, card.name, nameScore)) continue;
    named.push({ card, nameScore });
  }

  if (!named.length) {
    return {
      matches: [],
      confidentMatch: false,
      reason: 'No catalog card matches the AI name — refusing number-only matches.',
    };
  }

  const ranked: ResolvedVisionMatch[] = [];
  for (const { card, nameScore } of named) {
    const id = localIdParts(card.localId);
    if (!id) continue;

    const numberMatch =
      vision.collectorNumber != null &&
      id.number === vision.collectorNumber &&
      vision.collectorNumberConfidence >= 0.35;
    const totalMatch =
      vision.setTotal != null &&
      (card.official === vision.setTotal || card.total === vision.setTotal) &&
      vision.setTotalConfidence >= 0.35;
    let setMatch = false;
    if (codeIds && codeIds.has(card.setId)) setMatch = true;
    if (vision.setCode && card.abbreviation && card.abbreviation.toUpperCase() === vision.setCode.toUpperCase()) {
      setMatch = true;
    }
    if (vision.setName && nameSimilarity(vision.setName, card.setName) >= 0.85) setMatch = true;
    const collectionHit = !!(
      celebration &&
      (card.cardId === celebration.cardId ||
        (card.setId === celebration.setId && id.number === celebration.originalNumber))
    );
    if (collectionHit) setMatch = true;

    let score = nameScore * 0.5;
    if (numberMatch) score += 0.22;
    if (totalMatch) score += 0.14;
    if (setMatch) score += 0.16;
    if (collectionHit) score += 0.2;
    // Misleading totals (e.g. OCR-ish 001/086 on a Weedle that is really another set)
    // must not outrank a clear name when number/total disagree.
    if (vision.setTotal != null && !totalMatch && nameScore >= 0.9) score -= 0.04;
    if (vision.collectorNumber != null && !numberMatch && nameScore >= 0.9) score -= 0.03;

    const printings = printingsByCardId[card.cardId] ?? [];
    if (printings.length) {
      // Leave headroom so printing hints can break ties (base identity often saturates at 1).
      const base = Math.min(score, 0.82);
      for (const printing of printings) {
        const printBoost = printingHintScore(vision.printing, vision.printingConfidence, printing);
        ranked.push({
          card,
          score: round(Math.max(0, Math.min(1, base + printBoost))),
          nameScore: round(nameScore),
          numberMatch,
          totalMatch,
          setMatch,
          nameMatch: nameScore >= NAME_MATCH_MIN,
          printing,
        });
      }
    } else {
      ranked.push({
        card,
        score: round(Math.max(0, Math.min(1, score))),
        nameScore: round(nameScore),
        numberMatch,
        totalMatch,
        setMatch,
        nameMatch: nameScore >= NAME_MATCH_MIN,
      });
    }
  }

  ranked.sort(
    (a, b) =>
      b.score - a.score ||
      b.nameScore - a.nameScore ||
      a.card.setName.localeCompare(b.card.setName) ||
      (a.printing?.variantLabel ?? '').localeCompare(b.printing?.variantLabel ?? ''),
  );

  const matches = ranked.slice(0, 8);
  const top = matches[0];
  const confidentMatch = !!(
    top &&
    top.nameMatch &&
    (top.numberMatch || top.setMatch || top.totalMatch || (celebration && top.card.setId === '30th'))
  );

  return {
    matches,
    confidentMatch,
    reason: confidentMatch ? undefined : 'Closest name matches — confirm the printing.',
  };
}

function softNameKeep(model: string, card: string, score: number): boolean {
  // Exact-ish substring for short OCR-like clips still gated above conflict threshold.
  const a = model.toLowerCase();
  const b = card.toLowerCase();
  if (score >= 0.55 && (a.includes(b) || b.includes(a))) return true;
  return false;
}

function printingHintScore(
  hint: PrintingHint | null,
  confidence: number,
  printing: VisionCatalogPrinting,
): number {
  if (!hint || confidence < 0.35) return 0;
  const key = printing.variantKey.toLowerCase();
  const label = printing.variantLabel.toLowerCase();
  const isReverse = key.startsWith('reverse') || label.includes('reverse');
  const isHolo = (key.includes('holo') || label.includes('holo')) && !isReverse;
  const isNormal = key === 'normal' || label === 'normal' || label.includes('non-holo');
  const isStamp =
    key.includes('stamp') ||
    label.includes('stamp') ||
    label.includes('prerelease') ||
    label.includes('staff') ||
    label.includes('30th');

  let boost = 0;
  if (hint === 'reverse' && isReverse) boost = 0.18;
  else if (hint === 'holo' && isHolo) boost = 0.16;
  else if (hint === 'non-holo' && isNormal) boost = 0.12;
  else if (hint === 'stamp' && isStamp) boost = 0.16;
  else if (hint === 'reverse' && isHolo) boost = -0.1;
  else if (hint === 'holo' && isReverse) boost = -0.1;
  else if (hint === 'non-holo' && (isHolo || isReverse)) boost = -0.08;
  return boost * Math.min(1, confidence);
}

function round(n: number) {
  return Math.round(n * 1000) / 1000;
}
