// Physical card photos live in IndexedDB on this device only.
// They are not part of the collection JSON that syncs to an account.
import { del, get, keys, set } from 'idb-keyval';

export type PhotoScope = 'binder' | 'bulk';

const prefix = 'cardvault:photo:v1:';

export function photoKey(scope: PhotoScope, id: string) {
  return `${prefix}${scope}:${id}`;
}

export function binderPhotoId(setId: string, slotKey: string) {
  return `${setId}:${slotKey}`;
}

export async function saveCardPhoto(scope: PhotoScope, id: string, blob: Blob): Promise<void> {
  await set(photoKey(scope, id), blob);
}

export async function loadCardPhoto(scope: PhotoScope, id: string): Promise<Blob | undefined> {
  const value = await get(photoKey(scope, id));
  return value instanceof Blob ? value : undefined;
}

export async function removeCardPhoto(scope: PhotoScope, id: string): Promise<void> {
  await del(photoKey(scope, id));
}

/** Which bulk ids (or binder ids) currently have a photo. One read for a list. */
export async function photoIds(scope: PhotoScope): Promise<Set<string>> {
  const all = await keys();
  const head = `${prefix}${scope}:`;
  const ids = new Set<string>();
  for (const key of all) {
    if (typeof key === 'string' && key.startsWith(head)) ids.add(key.slice(head.length));
  }
  return ids;
}
