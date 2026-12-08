import { useEffect, useRef, useState, type MutableRefObject, type RefObject } from 'react';
import { useCatalog } from '../../lib/useCatalog';
import { downscaleJpeg } from '../../lib/scan/imageFile';
import { onReaderProgress, readCardCrops, releaseReader } from '../../lib/scan/ocr';
import { closeScanCards, useScanOpen } from '../../lib/scan/open';
import { parseCardOcr, type ParsedCardText } from '../../lib/scan/parseOcr';
import { prepareCardCrops } from '../../lib/scan/preprocess';
import { Modal } from '../Modal';
import { ScanConfirm } from './ScanConfirm';

interface QueueItem {
  id: string;
  fileName: string;
  previewUrl: string;
  stored: Blob;
  ocrSource: Blob;
  status: 'queued' | 'reading' | 'ready' | 'error' | 'done' | 'skipped';
  parsed?: ParsedCardText;
  error?: string;
  result?: string;
}

const MAX_QUEUE = 40;

export function ScanCardsModal() {
  const open = useScanOpen();
  const { catalog } = useCatalog();
  const [items, setItems] = useState<QueueItem[]>([]);
  const [camOn, setCamOn] = useState(false);
  const [camError, setCamError] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const captureRef = useRef<HTMLInputElement>(null);
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const reading = useRef(false);

  useEffect(() => {
    if (open) return;
    stopCamera(streamRef, setCamOn);
    onReaderProgress(null);
    void releaseReader();
    setItems((curr) => {
      for (const item of curr) if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
      return [];
    });
    setStatus('');
    setBanner(null);
    setCamError(null);
  }, [open]);

  useEffect(() => {
    if (!open || reading.current) return;
    const next = items.find((item) => item.status === 'queued');
    if (!next) return;
    reading.current = true;
    void readOne(next.id).finally(() => {
      reading.current = false;
      setItems((curr) => curr.slice());
    });
  }, [open, items]);

  async function readOne(id: string) {
    setItems((curr) => curr.map((item) => (item.id === id ? { ...item, status: 'reading' } : item)));
    const item = itemsRef.current.find((entry) => entry.id === id);
    if (!item) return;
    try {
      onReaderProgress(setStatus);
      setStatus('Preparing the photo…');
      const crops = await prepareCardCrops(item.ocrSource);
      const read = await readCardCrops(crops);
      const parsed = parseCardOcr(read);
      setItems((curr) => curr.map((entry) => (entry.id === id ? { ...entry, status: 'ready', parsed } : entry)));
      setStatus('');
    } catch {
      setItems((curr) =>
        curr.map((entry) =>
          entry.id === id
            ? { ...entry, status: 'ready', parsed: parseCardOcr({}), error: 'The reader could not finish. Type the number and name instead.' }
            : entry,
        ),
      );
      setStatus('');
    }
  }

  if (!open) return null;

  const active = items.find((item) => item.status !== 'done' && item.status !== 'skipped');
  const finished = items.filter((item) => item.status === 'done' || item.status === 'skipped');

  return (
    <Modal title="Scan cards" onClose={closeScanCards} wide>
      <p className="muted small scan-privacy">
        Photos stay on this device. The reader runs in your browser and does not upload the picture. Our artwork stays the binder image; your photo is kept for the card info.
      </p>

      <div className="scan-capture">
        <video ref={videoRef} className="scan-video" playsInline muted autoPlay style={{ display: camOn ? 'block' : 'none' }} />
        {!camOn && <div className="scan-video scan-video-off">Open the camera to line up a card, or drop photos below.</div>}
        {camError && <div className="error-box">{camError}</div>}
        <div className="row">
          {!camOn ? (
            <button type="button" className="btn primary" onClick={() => void openCamera(videoRef, streamRef, setCamOn, setCamError)}>
              Open camera
            </button>
          ) : (
            <>
              <button type="button" className="btn primary" onClick={() => void snap(videoRef, addBlobs)}>
                Snap photo
              </button>
              <button type="button" className="btn" onClick={() => stopCamera(streamRef, setCamOn)}>
                Close camera
              </button>
            </>
          )}
          <button type="button" className="btn" onClick={() => captureRef.current?.click()}>
            Take a photo
          </button>
          <button type="button" className="btn" onClick={() => fileRef.current?.click()}>
            Choose pictures
          </button>
        </div>
        <input
          ref={captureRef}
          type="file"
          accept="image/*"
          capture="environment"
          hidden
          onChange={(e) => {
            void addFiles(e.target.files);
            e.target.value = '';
          }}
        />
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(e) => {
            void addFiles(e.target.files);
            e.target.value = '';
          }}
        />
      </div>

      <div
        className={`scan-drop${dragOver ? ' on' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          void addFiles(e.dataTransfer.files);
        }}
      >
        Drop one or more card photos here
      </div>

      {banner && <div className="error-box">{banner}</div>}
      {status && (
        <p className="muted small" role="status">
          {status}
        </p>
      )}

      {items.length > 0 && (
        <ol className="scan-queue">
          {items.map((item, index) => (
            <li key={item.id} className={item.id === active?.id ? 'on' : item.status}>
              <span className="scan-queue-n">{index + 1}</span>
              {item.previewUrl ? <img src={item.previewUrl} alt="" /> : <span className="scan-ph sm" />}
              <span className="muted small">{queueLabel(item)}</span>
            </li>
          ))}
        </ol>
      )}

      {active && (active.status === 'queued' || active.status === 'reading') && (
        <div className="scan-wait">
          {active.previewUrl && <img src={active.previewUrl} alt="" className="scan-wait-img" />}
          <div className="spinner" />
          <p>{active.status === 'reading' ? status || 'Reading this card…' : 'Waiting to read this card…'}</p>
        </div>
      )}

      {active && active.status === 'error' && (
        <div className="error-box row">
          <span style={{ flex: 1 }}>{active.error}</span>
          <button type="button" className="btn small" onClick={() => mark(active.id, 'skipped')}>
            Skip
          </button>
        </div>
      )}

      {active && active.status === 'ready' && active.parsed && (
        <>
          {active.error && <div className="error-box">{active.error}</div>}
          <ScanConfirm
            key={active.id}
            previewUrl={active.previewUrl}
            stored={active.stored}
            initial={active.parsed}
            catalog={catalog}
            onDone={(summary) => mark(active.id, 'done', summary)}
            onSkip={() => mark(active.id, 'skipped')}
          />
        </>
      )}

      {!active && finished.length > 0 && (
        <div className="scan-summary">
          <h3 className="dh">This batch</h3>
          <ul>
            {finished.map((item) => (
              <li key={item.id}>{item.result ?? 'Skipped'}</li>
            ))}
          </ul>
          <button type="button" className="btn" onClick={() => setItems([])}>
            Clear
          </button>
        </div>
      )}
    </Modal>
  );

  function mark(id: string, status: 'done' | 'skipped', result?: string) {
    setItems((curr) => curr.map((item) => (item.id === id ? { ...item, status, result } : item)));
  }

  async function addFiles(list: FileList | null) {
    if (!list?.length) return;
    const files = [...list].filter((file) => file.type.startsWith('image/') || /\.(jpe?g|png|webp|gif|heic|heif)$/i.test(file.name));
    if (!files.length) {
      setBanner('Those files are not pictures. Choose a JPEG, PNG, or WebP photo of a card.');
      return;
    }
    setBanner(files.length < list.length ? 'Skipped files that were not pictures.' : null);
    await addBlobs(files.slice(0, MAX_QUEUE).map((file) => ({ blob: file, name: file.name || 'card.jpg' })));
  }

  async function addBlobs(files: { blob: Blob; name: string }[]) {
    const next: QueueItem[] = [];
    for (const file of files) {
      try {
        const stored = await downscaleJpeg(file.blob, 1024, 0.82);
        const ocrSource = await downscaleJpeg(file.blob, 1600, 0.9);
        next.push({
          id: makeId(),
          fileName: file.name,
          previewUrl: URL.createObjectURL(stored),
          stored,
          ocrSource,
          status: 'queued',
        });
      } catch {
        next.push({
          id: makeId(),
          fileName: file.name,
          previewUrl: '',
          stored: file.blob,
          ocrSource: file.blob,
          status: 'error',
          error: `${file.name} could not be read. Try a JPEG or PNG.`,
        });
      }
    }
    setItems((curr) => {
      const room = Math.max(0, MAX_QUEUE - curr.length);
      if (next.length > room) setBanner(`Only ${MAX_QUEUE} photos can wait at once.`);
      return [...curr, ...next.slice(0, room)];
    });
  }
}

function queueLabel(item: QueueItem) {
  if (item.status === 'done') return item.result ?? 'Added';
  if (item.status === 'skipped') return 'Skipped';
  if (item.status === 'reading') return 'Reading…';
  if (item.status === 'error') return 'Could not read';
  if (item.status === 'ready') return item.parsed?.name || item.parsed?.number != null ? 'Confirm' : 'Needs a look';
  return 'Waiting';
}

function makeId() {
  return `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

async function openCamera(
  videoRef: RefObject<HTMLVideoElement>,
  streamRef: MutableRefObject<MediaStream | null>,
  setCamOn: (on: boolean) => void,
  setCamError: (message: string | null) => void,
) {
  setCamError(null);
  if (!navigator.mediaDevices?.getUserMedia) {
    setCamError('This browser has no camera access. Use Take a photo or Choose pictures instead.');
    return;
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: 'environment' } },
    });
    streamRef.current = stream;
    const video = videoRef.current;
    if (video) {
      video.srcObject = stream;
      video.setAttribute('playsinline', 'true');
      await video.play();
    }
    setCamOn(true);
  } catch (err) {
    const name = err instanceof DOMException ? err.name : '';
    setCamOn(false);
    setCamError(
      name === 'NotAllowedError' || name === 'PermissionDeniedError'
        ? 'Camera permission was denied. Use Take a photo or Choose pictures — the photo still stays on this device.'
        : 'The camera is not available here. Use Take a photo or Choose pictures instead.',
    );
  }
}

function stopCamera(streamRef: MutableRefObject<MediaStream | null>, setCamOn: (on: boolean) => void) {
  streamRef.current?.getTracks().forEach((track) => track.stop());
  streamRef.current = null;
  setCamOn(false);
}

async function snap(videoRef: RefObject<HTMLVideoElement>, addBlobs: (files: { blob: Blob; name: string }[]) => Promise<void>) {
  const video = videoRef.current;
  if (!video?.videoWidth) return;
  const canvas = document.createElement('canvas');
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.drawImage(video, 0, 0);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob((next) => resolve(next), 'image/jpeg', 0.92));
  if (!blob) return;
  await addBlobs([{ blob, name: `scan-${Date.now()}.jpg` }]);
}
