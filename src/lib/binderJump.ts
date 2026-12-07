/** Cross-screen jump intent: open a set binder on a card or sealed product. */

export type BinderJump =
  | { tab: 'cards'; slotKey: string }
  | { tab: 'sealed'; sealedId: string };

const keyFor = (setId: string) => `cv:jump:${setId}`;

export function stashBinderJump(setId: string, jump: BinderJump): void {
  try {
    sessionStorage.setItem(keyFor(setId), JSON.stringify(jump));
  } catch {
    /* ignore quota / private mode */
  }
}

export function takeBinderJump(setId: string): BinderJump | null {
  try {
    const raw = sessionStorage.getItem(keyFor(setId));
    if (!raw) return null;
    sessionStorage.removeItem(keyFor(setId));
    const parsed = JSON.parse(raw) as BinderJump;
    if (parsed?.tab === 'cards' && typeof parsed.slotKey === 'string') return parsed;
    if (parsed?.tab === 'sealed' && typeof parsed.sealedId === 'string') return parsed;
    return null;
  } catch {
    return null;
  }
}
