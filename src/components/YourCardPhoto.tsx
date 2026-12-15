import { useEffect, useRef, useState } from 'react';
import { downscaleJpeg } from '../lib/scan/imageFile';
import { binderPhotoId, loadCardPhoto, removeCardPhoto, saveCardPhoto } from '../lib/scan/photos';
import { logPhotoActivity } from '../store/collection';

/** The physical card photo for this printing. Stored on this device, next to our artwork. */
export function YourCardPhoto({
  setId,
  slotKey,
  cardName,
  setName,
  localId,
  variantLabel,
}: {
  setId: string;
  slotKey: string;
  cardName: string;
  setName?: string;
  localId?: string;
  variantLabel?: string;
}) {
  const id = binderPhotoId(setId, slotKey);
  const [url, setUrl] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const urlRef = useRef<string | null>(null);

  useEffect(() => {
    let alive = true;
    setOpen(false);
    setError(null);
    void loadCardPhoto('binder', id)
      .then((blob) => {
        if (!alive) return;
        replaceUrl(blob ? URL.createObjectURL(blob) : null, urlRef, setUrl);
      })
      .catch(() => {
        if (alive) setError('The saved photo could not be opened.');
      });
    return () => {
      alive = false;
    };
  }, [id]);

  useEffect(() => () => replaceUrl(null, urlRef, () => {}), []);

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const jpeg = await downscaleJpeg(file, 1024, 0.82);
      await saveCardPhoto('binder', id, jpeg);
      logPhotoActivity('photo_saved', { setId, slotKey, cardName, setName, localId, variantLabel });
      replaceUrl(URL.createObjectURL(jpeg), urlRef, setUrl);
      setOpen(false);
    } catch {
      setError('That picture could not be saved. Try a JPEG or PNG.');
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    try {
      await removeCardPhoto('binder', id);
      logPhotoActivity('photo_removed', { setId, slotKey, cardName, setName, localId, variantLabel });
      replaceUrl(null, urlRef, setUrl);
      setOpen(false);
    } catch {
      setError('The photo could not be removed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="your-card">
      <h3 className="dh">Your card</h3>
      <p className="muted small">A photo of your physical card. It stays on this device and does not replace our artwork.</p>
      {error && <div className="error-box">{error}</div>}
      {url ? (
        <>
          <button type="button" className="your-card-shot" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
            <img src={url} alt={`Your photo of ${cardName}`} />
          </button>
          {open && <img className="your-card-full" src={url} alt={`Your photo of ${cardName}, larger`} />}
          <div className="row">
            <button type="button" className="btn small" onClick={() => setOpen((v) => !v)}>
              {open ? 'Hide' : 'View'}
            </button>
            <button type="button" className="btn small" disabled={busy} onClick={() => fileRef.current?.click()}>
              Replace
            </button>
            <button type="button" className="btn small ghost danger" disabled={busy} onClick={() => void remove()}>
              Remove
            </button>
          </div>
        </>
      ) : (
        <button type="button" className="btn small" disabled={busy} onClick={() => fileRef.current?.click()}>
          {busy ? 'Saving…' : 'Add a photo'}
        </button>
      )}
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        onChange={(e) => {
          void onFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
    </section>
  );
}

function replaceUrl(next: string | null, ref: { current: string | null }, setUrl: (url: string | null) => void) {
  if (ref.current) URL.revokeObjectURL(ref.current);
  ref.current = next;
  setUrl(next);
}
