// On-device OCR. The engine is loaded the first time someone scans, not with the app.
// The photo is passed to a local worker. Language files may download once; the photo does not.

export interface OcrRead {
  numberText: string;
  nameText: string;
}

type Reader = {
  setParameters: (params: { tessedit_pageseg_mode?: string; tessedit_char_whitelist?: string }) => Promise<unknown>;
  recognize: (image: HTMLCanvasElement) => Promise<{ data: { text: string } }>;
  terminate: () => Promise<unknown>;
};

let workerPromise: Promise<Reader> | null = null;
let progressListener: ((message: string) => void) | null = null;

export function onReaderProgress(listener: ((message: string) => void) | null) {
  progressListener = listener;
}

async function getReader(): Promise<Reader> {
  if (!workerPromise) {
    workerPromise = (async () => {
      const { createWorker } = await import('tesseract.js');
      return await createWorker('eng', 1, {
        logger: (m) => {
          const status = m.status ?? '';
          if (/loading|downloading|fetch/i.test(status)) {
            progressListener?.('Downloading the on-device reader… your photo stays on this device.');
          }
        },
      });
    })().then((worker) => worker as Reader);
  }
  try {
    return await workerPromise;
  } catch (err) {
    workerPromise = null;
    throw err;
  }
}

/** Read the number band and the name band. Caller supplies already-cropped canvases. */
export async function readCardCrops(crops: { number: HTMLCanvasElement; numberWide: HTMLCanvasElement; name: HTMLCanvasElement }): Promise<OcrRead> {
  const reader = await getReader();
  progressListener?.('Reading the card number…');
  await reader.setParameters({
    // PSM.SINGLE_BLOCK — the crop is a short block, not a full page.
    tessedit_pageseg_mode: '6',
    tessedit_char_whitelist: '0123456789/ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz ',
  });
  const numberText = (await reader.recognize(crops.number)).data.text ?? '';
  const wide = fractionish(numberText) ? '' : ((await reader.recognize(crops.numberWide)).data.text ?? '');
  progressListener?.('Reading the card name…');
  await reader.setParameters({
    tessedit_pageseg_mode: '6',
    tessedit_char_whitelist: '',
  });
  const nameText = (await reader.recognize(crops.name)).data.text ?? '';
  return { numberText: `${numberText}\n${wide}`, nameText };
}

export async function releaseReader() {
  const pending = workerPromise;
  workerPromise = null;
  progressListener = null;
  if (!pending) return;
  try {
    const reader = await pending;
    await reader.terminate();
  } catch {
    /* already failed to start */
  }
}

function fractionish(text: string) {
  return /\d\s*[\/|]\s*\d/.test(text);
}
