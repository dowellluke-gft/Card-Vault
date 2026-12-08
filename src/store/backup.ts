// Export / import of your collection (JSON = complete backup, CSV = spreadsheet-friendly).
// Both include the set and copy every card belongs to, extras, and expenses.
import { parseCsv, toCsv } from '../lib/csv';
import type { SetData } from '../data/types';
import { mergeBulkLists } from './bulk';
import { normalize } from './persistence';
import { emptyCollection, MAX_COPIES, type CollectionState, type Condition, CONDITIONS } from './types';

export const BACKUP_FORMAT = 'card-vault-backup';

export function exportJson(state: CollectionState, setNames: Record<string, string>): string {
  return JSON.stringify(
    {
      format: BACKUP_FORMAT,
      version: 1,
      exportedAt: new Date().toISOString(),
      setNames: Object.fromEntries(Object.keys(state.sets).map((id) => [id, setNames[id] ?? id])),
      collection: state,
    },
    null,
    2,
  );
}

const CSV_HEADER = ['Record', 'Set ID', 'Set name', 'Copy ID', 'Copy name', 'Card ID', 'Number', 'Card name', 'Variant key', 'Variant', 'Condition', 'Quantity', 'Date', 'Amount', 'Note'];

export function exportCsv(
  state: CollectionState,
  setNames: Record<string, string>,
  setData: Record<string, SetData>,
  /** setId -> TCGplayer product id -> product name, for readable sealed rows */
  sealedNames?: Record<string, Record<string, string>>,
): string {
  const rows: (string | number | null)[][] = [CSV_HEADER];
  const slotInfo = (setId: string, key: string) =>
    setData[setId]?.slots.find((s) => s.key === key) ?? state.sets[setId]?.added?.find((s) => s.key === key);
  for (const [setId, sc] of Object.entries(state.sets)) {
    const name = setNames[setId] ?? setId;
    for (const c of sc.copies) rows.push(['copy', setId, name, c.id, c.name, '', '', '', '', '', '', '', '', '', '']);
    for (const c of sc.copies) {
      for (const [key, entry] of Object.entries(sc.owned[c.id] ?? {})) {
        const [cardId, variantKey] = key.split('|');
        const s = slotInfo(setId, key);
        rows.push(['card', setId, name, c.id, c.name, cardId, s?.localId ?? cardId.split('-').pop() ?? '', s?.name ?? '', variantKey, s?.variantLabel ?? '', entry.c ?? '', 1, '', '', '']);
      }
    }
    for (const [key, price] of Object.entries(sc.myPrices ?? {})) {
      const [cardId, variantKey] = key.split('|');
      const sl = slotInfo(setId, key);
      rows.push(['myprice', setId, name, '', '', cardId, sl?.localId ?? '', sl?.name ?? '', variantKey, sl?.variantLabel ?? '', '', '', '', price, '']);
    }
    for (const [pid, qty] of Object.entries(sc.sealed ?? {})) {
      if (qty) rows.push(['sealed', setId, name, '', '', pid, '', sealedNames?.[setId]?.[pid] ?? '', '', '', '', qty, '', '', '']);
    }
    for (const c of sc.sealedCustom ?? []) {
      rows.push(['sealed', setId, name, '', '', c.id, '', c.name, '', '', '', c.qty, '', c.price, 'custom']);
    }
    for (const a of sc.added ?? []) {
      rows.push(['added', setId, name, '', '', a.cardId, a.localId, a.name, a.variantKey, a.variantLabel, '', '', '', a.price, a.custom ? `custom|${a.rarity}` : `from|${a.addedFrom ?? ''}|${a.rarity}`]);
    }
    for (const [key, qty] of Object.entries(sc.extras)) {
      const [cardId, variantKey] = key.split('|');
      const s = slotInfo(setId, key);
      rows.push(['extra', setId, name, '', 'Extras', cardId, s?.localId ?? '', s?.name ?? '', variantKey, s?.variantLabel ?? '', '', qty, '', '', '']);
    }
  }
  for (const e of state.expenses) {
    rows.push(['expense', e.setId ?? '', e.setId ? setNames[e.setId] ?? e.setId : 'General', '', '', '', '', '', '', '', '', '', e.date, e.amount, e.note ?? '']);
  }
  return toCsv(rows);
}

export class ImportError extends Error {}

/** Reads a backup file (JSON or CSV) into a collection. */
export function parseBackup(text: string, filename: string): CollectionState {
  const trimmed = text.trim();
  if (filename.toLowerCase().endsWith('.json') || trimmed.startsWith('{')) {
    let raw: unknown;
    try {
      raw = JSON.parse(trimmed);
    } catch {
      throw new ImportError("This file isn't valid JSON.");
    }
    const obj = raw as { format?: string; collection?: unknown; sets?: unknown };
    if (obj.format === BACKUP_FORMAT && obj.collection) return normalize(obj.collection);
    if (obj.sets) return normalize(obj);
    throw new ImportError("This JSON file isn't a Card Vault backup.");
  }
  return fromCsv(trimmed);
}

function fromCsv(text: string): CollectionState {
  const rows = parseCsv(text);
  if (!rows.length) throw new ImportError('The CSV file is empty.');
  const head = rows[0].map((h) => h.trim().toLowerCase());
  const col = (name: string) => head.indexOf(name.toLowerCase());
  const need = ['Record', 'Set ID'];
  for (const n of need) if (col(n) < 0) throw new ImportError(`The CSV is missing the “${n}” column. Use a file exported from Card Vault.`);
  const get = (r: string[], name: string) => (col(name) >= 0 ? (r[col(name)] ?? '').trim() : '');
  const state = emptyCollection();
  const ensureSet = (id: string) => (state.sets[id] ??= { copies: [], owned: {}, extras: {}, updatedAt: Date.now() });
  const ensureCopy = (setId: string, copyId: string, copyName: string) => {
    const sc = ensureSet(setId);
    let c = sc.copies.find((x) => x.id === copyId) ?? (copyName ? sc.copies.find((x) => x.name === copyName) : undefined);
    if (!c) {
      if (sc.copies.length >= MAX_COPIES) return null;
      c = { id: copyId || `c${sc.copies.length + 1}`, name: copyName || `Copy ${sc.copies.length + 1}` };
      sc.copies.push(c);
    }
    return c;
  };
  let n = 0;
  for (const r of rows.slice(1)) {
    const kind = get(r, 'Record').toLowerCase();
    const setId = get(r, 'Set ID');
    if (kind === 'expense') {
      const amount = Number(get(r, 'Amount').replace(/[$,]/g, ''));
      const date = get(r, 'Date');
      if (!Number.isFinite(amount) || amount <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
      state.expenses.push({ id: `imp${n++}${Date.now().toString(36)}`, amount, date, note: get(r, 'Note') || undefined, setId: setId || null });
      continue;
    }
    if (!setId) continue;
    if (kind === 'copy') {
      ensureCopy(setId, get(r, 'Copy ID'), get(r, 'Copy name'));
    } else if (kind === 'card') {
      const c = ensureCopy(setId, get(r, 'Copy ID'), get(r, 'Copy name'));
      const key = `${get(r, 'Card ID')}|${get(r, 'Variant key')}`;
      if (!c || !get(r, 'Card ID') || !get(r, 'Variant key')) continue;
      const sc = state.sets[setId];
      const cond = get(r, 'Condition').toUpperCase() as Condition;
      sc.owned[c.id] = { ...(sc.owned[c.id] ?? {}), [key]: CONDITIONS.includes(cond) ? { c: cond } : {} };
    } else if (kind === 'myprice') {
      const price = Number(get(r, 'Amount'));
      if (!get(r, 'Card ID') || !Number.isFinite(price) || price < 0) continue;
      const sc = ensureSet(setId);
      (sc.myPrices ??= {})[`${get(r, 'Card ID')}|${get(r, 'Variant key')}`] = price;
    } else if (kind === 'sealed') {
      const pid = get(r, 'Card ID');
      const qty = Math.round(Number(get(r, 'Quantity')));
      if (!pid || !(qty >= 0)) continue;
      const sc = ensureSet(setId);
      if (get(r, 'Note') === 'custom') {
        const price = Number(get(r, 'Amount'));
        (sc.sealedCustom ??= []).push({ id: pid, name: get(r, 'Card name') || 'Sealed product', price: get(r, 'Amount') && Number.isFinite(price) ? price : null, qty });
      } else if (qty > 0) {
        (sc.sealed ??= {})[pid] = qty;
      }
    } else if (kind === 'added') {
      const cardId = get(r, 'Card ID');
      if (!cardId) continue;
      const [tag, a, b] = get(r, 'Note').split('|');
      const price = Number(get(r, 'Amount'));
      const variantKey = get(r, 'Variant key') || 'custom';
      const sc = ensureSet(setId);
      (sc.added ??= []).push({
        key: `${cardId}|${variantKey}`,
        cardId,
        localId: get(r, 'Number'),
        name: get(r, 'Card name'),
        rarity: (tag === 'custom' ? a : b) || 'Unknown',
        variantKey,
        variantLabel: get(r, 'Variant') || 'Normal',
        price: get(r, 'Amount') && Number.isFinite(price) ? price : null,
        promo: true,
        section: 3,
        sort: 0,
        custom: tag === 'custom' || undefined,
        addedFrom: tag === 'from' ? a : undefined,
      });
    } else if (kind === 'extra') {
      const qty = Math.round(Number(get(r, 'Quantity')));
      if (!get(r, 'Card ID') || !(qty > 0)) continue;
      ensureSet(setId).extras[`${get(r, 'Card ID')}|${get(r, 'Variant key')}`] = qty;
    }
  }
  for (const sc of Object.values(state.sets)) if (!sc.copies.length) sc.copies.push({ id: 'c1', name: 'Copy 1' });
  return normalize(state);
}

export interface BackupSummary {
  sets: number;
  cards: number;
  copies: number;
  extras: number;
  sealed: number;
  expenses: number;
  spent: number;
}

export function summarize(s: CollectionState): BackupSummary {
  let cards = 0, copies = 0, extras = 0, sealed = 0;
  for (const sc of Object.values(s.sets)) {
    for (const q of Object.values(sc.sealed ?? {})) sealed += q;
    for (const c of sc.sealedCustom ?? []) sealed += c.qty;
    copies += sc.copies.length;
    for (const m of Object.values(sc.owned)) cards += Object.keys(m).length;
    for (const q of Object.values(sc.extras)) extras += q;
  }
  return { sets: Object.keys(s.sets).length, cards, copies, extras, sealed, expenses: s.expenses.length, spent: s.expenses.reduce((a, e) => a + e.amount, 0) };
}

/**
 * Combine an imported collection with the current one. Copies are matched by id; new ones are added
 * (up to 10). A card owned in either is owned; extras take the larger count; expenses and value
 * snapshots are combined without duplicates.
 */
export function mergeCollections(current: CollectionState, incoming: CollectionState): CollectionState {
  const out: CollectionState = structuredClone(current);
  for (const [setId, inc] of Object.entries(incoming.sets)) {
    const cur = (out.sets[setId] ??= { copies: [], owned: {}, extras: {}, updatedAt: Date.now() });
    for (const c of inc.copies) {
      const match = cur.copies.find((x) => x.id === c.id);
      if (!match && cur.copies.length < MAX_COPIES) cur.copies.push({ ...c });
      const target = match ?? cur.copies.find((x) => x.id === c.id);
      if (!target) continue;
      cur.owned[target.id] = { ...(inc.owned[c.id] ?? {}), ...(cur.owned[target.id] ?? {}) };
    }
    for (const [k, q] of Object.entries(inc.extras)) cur.extras[k] = Math.max(cur.extras[k] ?? 0, q);
    if (inc.myPrices) cur.myPrices = { ...inc.myPrices, ...(cur.myPrices ?? {}) };
    for (const [pid, q] of Object.entries(inc.sealed ?? {})) {
      cur.sealed = { ...(cur.sealed ?? {}), [pid]: Math.max(cur.sealed?.[pid] ?? 0, q) };
    }
    if (inc.sealedCustom?.length) {
      const have = new Set((cur.sealedCustom ?? []).map((x) => x.id));
      cur.sealedCustom = [...(cur.sealedCustom ?? []), ...inc.sealedCustom.filter((x) => !have.has(x.id))];
    }
    if (inc.added?.length) {
      const have = new Set((cur.added ?? []).map((s) => s.key));
      cur.added = [...(cur.added ?? []), ...inc.added.filter((s) => !have.has(s.key))];
    }
    if (!cur.copies.length) cur.copies.push({ id: 'c1', name: 'Copy 1' });
    cur.updatedAt = Date.now();
  }
  const sig = (e: { date: string; amount: number; note?: string; setId: string | null }) => `${e.date}|${e.amount}|${e.note ?? ''}|${e.setId ?? ''}`;
  const have = new Set(out.expenses.map((e) => e.id));
  const haveSig = new Set(out.expenses.map(sig));
  for (const e of incoming.expenses) if (!have.has(e.id) && !haveSig.has(sig(e))) out.expenses.push(e);
  const snapKey = (s: { setId: string; at: number }) => `${s.setId}|${new Date(s.at).toDateString()}`;
  const snaps = new Map(out.snapshots.map((s) => [snapKey(s), s]));
  for (const s of incoming.snapshots) if (!snaps.has(snapKey(s))) snaps.set(snapKey(s), s);
  out.snapshots = [...snaps.values()].sort((a, b) => a.at - b.at);
  const actHave = new Set((out.activity ?? []).map((e) => e.id));
  for (const e of incoming.activity ?? []) {
    if (!actHave.has(e.id)) {
      (out.activity ??= []).push(e);
      actHave.add(e.id);
    }
  }
  if (out.activity) out.activity.sort((a, b) => a.at - b.at);
  const bulk = mergeBulkLists(out.bulk, incoming.bulk, out.deletedBulkIds, incoming.deletedBulkIds);
  out.bulk = bulk.bulk;
  out.deletedBulkIds = bulk.deletedBulkIds;
  return out;
}

