import { describe, expect, it } from 'vitest';
import {
  findPromoNumber,
  findSetMeta,
  fixOcrDigits,
  isPlausibleCardName,
  isPlausibleCollectorField,
  parseCardOcr,
  parseName,
  parsedFromFields,
} from './parseOcr';

describe('parseCardOcr', () => {
  it('reads a clean collector number and name', () => {
    const parsed = parseCardOcr({ numberText: '011/086', nameText: 'Fennekin' });
    expect(parsed.number).toBe(11);
    expect(parsed.total).toBe(86);
    expect(parsed.prefix).toBe('');
    expect(parsed.name).toBe('Fennekin');
  });

  it('fixes common OCR digit mixups in the fraction only', () => {
    expect(fixOcrDigits('OIl')).toBe('011');
    const parsed = parseCardOcr({ numberText: 'O11/O86', nameText: 'Fennekin' });
    expect(parsed.number).toBe(11);
    expect(parsed.total).toBe(86);
    expect(parsed.prefix).toBe('');
    expect(parsed.name).toBe('Fennekin');
  });

  it('accepts spaces, a secret-rare number above the total, and a letter prefix', () => {
    expect(parseCardOcr({ numberText: '25 / 165' }).number).toBe(25);
    expect(parseCardOcr({ numberText: '25 / 165' }).total).toBe(165);
    const secret = parseCardOcr({ numberText: '201/193', nameText: 'Charizard ex' });
    expect(secret.number).toBe(201);
    expect(secret.total).toBe(193);
    expect(secret.name).toBe('Charizard ex');
    const tg = parseCardOcr({ numberText: 'TG11/TG30', nameText: 'Duskull' });
    expect(tg.prefix).toBe('TG');
    expect(tg.number).toBe(11);
    expect(tg.total).toBe(30);
  });

  it('ignores a set symbol printed beside the number', () => {
    const parsed = parseCardOcr({ numberText: 'MEW 025/165', nameText: 'Pikachu' });
    expect(parsed.prefix).toBe('');
    expect(parsed.number).toBe(25);
    expect(parsed.total).toBe(165);
    expect(parsed.setCode).toBe('MEW');
  });

  it('reads set code and regulation mark from the bottom strip', () => {
    const parsed = parseCardOcr({ numberText: 'G\nSVI EN\n025/198', nameText: 'Sprigatito' });
    expect(parsed.number).toBe(25);
    expect(parsed.total).toBe(198);
    expect(parsed.setCode).toBe('SVI');
    expect(parsed.regulationMark).toBe('G');
  });

  it('parses promo formats without a slash total', () => {
    expect(findPromoNumber('SVP 044')).toEqual({ number: 44, setCode: 'SVP', index: 0 });
    expect(findPromoNumber('SWSH123')).toEqual({ number: 123, setCode: 'SWSH', index: 0 });
    const mep = parseCardOcr({ numberText: 'H MEP EN 093 ★', nameText: 'Lucario' });
    expect(mep.number).toBe(93);
    expect(mep.total).toBeNull();
    expect(mep.setCode).toBe('MEP');
    expect(mep.isPromo).toBe(true);
    expect(mep.name).toBe('Lucario');
    expect(isPlausibleCollectorField('SVP 044')).toBe(true);
    expect(isPlausibleCollectorField('SWSH123')).toBe(true);
  });

  it('findSetMeta prefers known codes over language tags', () => {
    expect(findSetMeta('MEP EN 093')).toEqual({ setCode: 'MEP', regulationMark: '' });
    expect(findSetMeta('G PAL EN 010/193')).toEqual({ setCode: 'PAL', regulationMark: 'G' });
  });

  it('ignores a fake prefix from nearby words and a rarity mark glued on the total', () => {
    const parsed = parseCardOcr({ numberText: 'No. 011/0860\nIllus. Arita' });
    expect(parsed.prefix).toBe('');
    expect(parsed.number).toBe(11);
    expect(parsed.total).toBe(86);
  });

  it('picks the card name out of stage and HP lines', () => {
    expect(parseName('BASIC\nPikachu\nHP 60')).toBe('Pikachu');
    expect(parseName('Pikachu uO')).toBe('Pikachu');
    expect(parseName('JE Charizard X')).toBe('Charizard');
    expect(parseName('Charizard ex')).toBe('Charizard ex');
    expect(parseName('Stage 1\nBraixen')).toBe('Braixen');
    const parsed = parseCardOcr({
      numberText: 'Illus. Mitsuhiro Arita\n025/165',
      nameText: 'BASIC\nPikachu\nHP 70',
    });
    expect(parsed.number).toBe(25);
    expect(parsed.total).toBe(165);
    expect(parsed.name).toBe('Pikachu');
  });

  it('falls back to the full read when the crops missed', () => {
    const parsed = parseCardOcr({
      fullText: 'Sprigatito\nHP 70\nLeafage\n001/198',
    });
    expect(parsed.number).toBe(1);
    expect(parsed.total).toBe(198);
    expect(parsed.name).toBe('Sprigatito');
  });

  it('returns empty fields instead of guessing when the text has no card', () => {
    const parsed = parseCardOcr({ numberText: 'hello glare', nameText: '###' });
    expect(parsed.number).toBeNull();
    expect(parsed.total).toBeNull();
    expect(parsed.name).toBeNull();
  });

  it('drops OCR garbage like SRR instead of prefilling the name', () => {
    expect(isPlausibleCardName('SRR')).toBe(false);
    expect(parseName('SRR')).toBeNull();
    expect(parseCardOcr({ numberText: '', nameText: 'SRR' }).name).toBeNull();
    expect(isPlausibleCardName('Pikachu')).toBe(true);
  });

  it('rebuilds a parse from the confirm fields', () => {
    const parsed = parsedFromFields('011', '086', 'Fennekin');
    expect(parsed.number).toBe(11);
    expect(parsed.total).toBe(86);
    expect(parsed.name).toBe('Fennekin');
    expect(parsedFromFields('TG05', 'TG30', 'Ralts').prefix).toBe('TG');
  });

  it('rejects OCR junk like REAT11 instead of treating it as a collector number', () => {
    const parsed = parseCardOcr({ numberText: 'REAT11', nameText: 'Pika' });
    expect(parsed.number).toBeNull();
    expect(parsed.prefix).toBe('');
    expect(parsed.total).toBeNull();
    expect(isPlausibleCollectorField('REAT11')).toBe(false);
    expect(isPlausibleCollectorField('025')).toBe(true);
    expect(isPlausibleCollectorField('TG11')).toBe(true);
  });

  it('does not promote a lone stamp digit to the card number (needs NNN/TTT)', () => {
    const parsed = parseCardOcr({ numberText: '30', nameText: 'Pikachu' });
    expect(parsed.number).toBeNull();
    expect(parsed.total).toBeNull();
    expect(parsed.name).toBe('Pikachu');
  });

  it('treats 30/30 as a celebration collection index, not the card number', () => {
    const onlyStamp = parseCardOcr({ numberText: '30/30', nameText: 'Pikachu' });
    expect(onlyStamp.collectionIndex).toBe(30);
    expect(onlyStamp.number).toBeNull();
    expect(onlyStamp.total).toBeNull();
    expect(onlyStamp.setCode).toBe('30C');

    const both = parseCardOcr({ numberText: '052/128\n30/30\n30C EN', nameText: 'Pikachu' });
    expect(both.number).toBe(52);
    expect(both.total).toBe(128);
    expect(both.collectionIndex).toBe(30);
    expect(both.number).not.toBe(30);
  });

  it('prefers 052/128 over a celebration stamp when both appear', () => {
    const parsed = parseCardOcr({ numberText: 'IEEX\n30/30\n052/128', nameText: 'SUA Re pee' });
    expect(parsed.number).toBe(52);
    expect(parsed.total).toBe(128);
    expect(parsed.collectionIndex).toBe(30);
    expect(parsed.setCode).not.toBe('IEEX');
    expect(parsed.name).toBe('Pikachu');
  });
});
