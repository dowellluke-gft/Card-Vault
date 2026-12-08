// Live typeahead over the TCGdex card catalog when OCR is weak.

import { fetchJson } from '../../data/http';
import { cardImage, TCGDEX, type TdCardBrief } from '../../data/tcgdex';
import { nameSimilarity, type MatchCard } from './match';

export interface NameHit {
  card: MatchCard;
  score: number;
}

/** Fuzzy name search: local candidates first, then the TCGdex cards?name= endpoint. */
export async function searchCardsByName(query: string, local: MatchCard[] = [], limit = 24): Promise<NameHit[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  const localHits = rankLocal(q, local).slice(0, limit);
  if (localHits.length >= 8 && localHits[0].score >= 0.92) return localHits;

  try {
    const remote = await fetchJson<TdCardBrief[]>(`${TCGDEX}/cards?name=${encodeURIComponent(q)}`, {
      retries: 2,
      timeoutMs: 12000,
    });
    const mapped: MatchCard[] = remote.slice(0, 80).map((c) => ({
      setId: setIdFromCardId(c.id),
      setName: setIdFromCardId(c.id),
      official: 0,
      total: 0,
      cardId: c.id,
      localId: c.localId,
      name: c.name,
      image: c.image ? cardImage(c.image, 'low') : undefined,
    }));
    // Prefer rows with a readable set id; enrich setName later from the app catalog.
    return mergeHits(localHits, rankLocal(q, mapped), limit);
  } catch {
    return localHits.slice(0, limit);
  }
}

export function rankLocal(query: string, cards: MatchCard[]): NameHit[] {
  const q = query.trim();
  if (!q) return [];
  const hits: NameHit[] = [];
  const seen = new Set<string>();
  for (const card of cards) {
    if (seen.has(card.cardId)) continue;
    const score = nameSimilarity(q, card.name);
    const starts = card.name.toLowerCase().startsWith(q.toLowerCase()) ? 0.08 : 0;
    const includes = card.name.toLowerCase().includes(q.toLowerCase()) ? 0.04 : 0;
    const total = Math.min(1, score + starts + includes);
    if (total < 0.45 && !card.name.toLowerCase().includes(q.toLowerCase())) continue;
    seen.add(card.cardId);
    hits.push({ card, score: total });
  }
  hits.sort((a, b) => b.score - a.score || a.card.name.localeCompare(b.card.name) || a.card.setName.localeCompare(b.card.setName));
  return hits;
}

function mergeHits(a: NameHit[], b: NameHit[], limit: number): NameHit[] {
  const map = new Map<string, NameHit>();
  for (const hit of [...a, ...b]) {
    const prev = map.get(hit.card.cardId);
    if (!prev || hit.score > prev.score) map.set(hit.card.cardId, hit);
  }
  return [...map.values()]
    .sort((x, y) => y.score - x.score || x.card.name.localeCompare(y.card.name))
    .slice(0, limit);
}

function setIdFromCardId(cardId: string) {
  const i = cardId.lastIndexOf('-');
  return i > 0 ? cardId.slice(0, i) : cardId;
}
