// Call the identify-card Supabase edge function with a downscaled JPEG.
// Never logs the image. Failures throw IdentifyCardError for silent OCR fallback.

import { SUPABASE_KEY, SUPABASE_URL, cloudEnabled } from '../../cloud/config';
import { supabase } from '../../cloud/sync';
import { downscaleJpeg } from '../scan/imageFile';
import type { VisionIdentifyResult } from './types';

const MAX_EDGE = 1280;
const MAX_BYTES = 1_400_000;

export class IdentifyCardError extends Error {
  constructor(
    message: string,
    readonly code: 'auth' | 'offline' | 'rate_limit' | 'http' | 'disabled' | 'bad_image',
  ) {
    super(message);
  }
}

export function aiIdentifyAvailable(): boolean {
  return cloudEnabled && !!SUPABASE_URL && !!SUPABASE_KEY;
}

/** Downscale + POST the original photo. Requires a signed-in session. */
export async function identifyCardFromBlob(original: Blob): Promise<VisionIdentifyResult> {
  if (!aiIdentifyAvailable()) throw new IdentifyCardError('AI identify is not configured.', 'disabled');
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new IdentifyCardError('You are offline.', 'offline');
  }

  const { data: sessionData, error: sessionError } = await supabase().auth.getSession();
  const token = sessionData.session?.access_token;
  if (sessionError || !token) throw new IdentifyCardError('Sign in to use AI identify.', 'auth');

  const jpeg = await ensureJpegUnderLimit(original);
  const imageBase64 = await blobToBase64(jpeg);

  const url = `${SUPABASE_URL.replace(/\/$/, '')}/functions/v1/identify-card`;
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        apikey: SUPABASE_KEY,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ imageBase64, mimeType: 'image/jpeg' }),
    });
  } catch {
    throw new IdentifyCardError('Could not reach AI identify.', 'offline');
  }

  if (res.status === 401) throw new IdentifyCardError('Sign in to use AI identify.', 'auth');
  if (res.status === 429) throw new IdentifyCardError('Daily AI scan limit reached.', 'rate_limit');
  if (!res.ok) {
    let message = 'AI identify failed.';
    try {
      const body = await res.json();
      if (typeof body?.error === 'string') message = body.error;
    } catch {
      /* ignore */
    }
    throw new IdentifyCardError(message, 'http');
  }

  const body = (await res.json()) as VisionIdentifyResult;
  return body;
}

async function ensureJpegUnderLimit(blob: Blob): Promise<Blob> {
  let quality = 0.85;
  let out = await downscaleJpeg(blob, MAX_EDGE, quality);
  while (out.size > MAX_BYTES && quality > 0.5) {
    quality -= 0.1;
    out = await downscaleJpeg(blob, MAX_EDGE, quality);
  }
  if (out.size > MAX_BYTES) throw new IdentifyCardError('Photo is still too large after downscale.', 'bad_image');
  return out;
}

async function blobToBase64(blob: Blob): Promise<string> {
  const buffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const chunk = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}
