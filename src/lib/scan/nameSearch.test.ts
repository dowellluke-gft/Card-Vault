import { describe, expect, it } from 'vitest';
import type { MatchCard } from './match';
import { rankLocal } from './nameSearch';

describe('rankLocal', () => {
  const cards: MatchCard[] = [
    { setId: 'cel25', setName: 'Celebrations', official: 25, total: 25, cardId: 'cel25-5', localId: '5', name: 'Pikachu' },
    { setId: 'sv03.5', setName: '151', official: 165, total: 207, cardId: 'sv03.5-025', localId: '025', name: 'Pikachu' },
    { setId: 'sv03.5', setName: '151', official: 165, total: 207, cardId: 'sv03.5-026', localId: '026', name: 'Raichu' },
    { setId: '30th', setName: '30th Celebration', official: 128, total: 161, cardId: '30th-025', localId: '025', name: 'Pikachu' },
  ];

  it('lists Pikachu cards for a short query', () => {
    const hits = rankLocal('pika', cards);
    expect(hits.length).toBeGreaterThanOrEqual(3);
    expect(hits.every((h) => /pika/i.test(h.card.name))).toBe(true);
    expect(hits[0].card.name).toBe('Pikachu');
  });
});
