// Card Vault — AI card identify (authenticated). Photos are sent to the vision
// provider for this request only; never log image bytes or data URLs.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { DAILY_SCAN_LIMIT, MAX_IMAGE_BYTES } from './config.ts';
import { callVisionProvider, HttpError } from './providers.ts';

const ALLOWED_ORIGINS = [
  'https://dowellluke-gft.github.io',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:4173',
  'http://127.0.0.1:4173',
];

Deno.serve(async (req) => {
  const origin = req.headers.get('Origin');
  const cors = corsHeaders(origin);

  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: cors });
  }

  try {
    if (req.method !== 'POST') throw new HttpError(405, 'Method not allowed');

    const authHeader = req.headers.get('Authorization');
    if (!authHeader?.startsWith('Bearer ')) throw new HttpError(401, 'Sign in required');

    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!supabaseUrl || !anonKey || !serviceKey) throw new HttpError(500, 'Server misconfigured');

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: userData, error: userError } = await userClient.auth.getUser();
    if (userError || !userData.user) throw new HttpError(401, 'Sign in required');
    const userId = userData.user.id;

    const body = await req.json().catch(() => null);
    const imageBase64 = typeof body?.imageBase64 === 'string' ? body.imageBase64 : '';
    const mime = typeof body?.mimeType === 'string' && body.mimeType.startsWith('image/') ? body.mimeType : 'image/jpeg';
    if (!imageBase64) throw new HttpError(400, 'Missing imageBase64');

    const approxBytes = Math.floor((imageBase64.length * 3) / 4);
    if (approxBytes > MAX_IMAGE_BYTES) {
      throw new HttpError(413, `Image too large (max ${MAX_IMAGE_BYTES} bytes). Downscale to ~1280px long edge.`);
    }

    const admin = createClient(supabaseUrl, serviceKey);
    const day = utcDay();
    const used = await incrementUsage(admin, userId, day);
    if (used > DAILY_SCAN_LIMIT) {
      // Roll back the optimistic increment past the limit.
      await admin
        .from('ai_scan_usage')
        .update({ count: DAILY_SCAN_LIMIT, updated_at: new Date().toISOString() })
        .eq('user_id', userId)
        .eq('day', day);
      throw new HttpError(429, `Daily AI scan limit reached (${DAILY_SCAN_LIMIT}/day). Try again tomorrow.`);
    }

    const dataUrl = `data:${mime};base64,${imageBase64}`;
    const vision = await callVisionProvider(dataUrl);
    const parsed = parseModelJson(vision.rawText);

    return json(
      {
        ...parsed,
        provider: vision.provider,
        model: vision.model,
        usage: { day, count: used, limit: DAILY_SCAN_LIMIT },
      },
      200,
      cors,
    );
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 500;
    const message = err instanceof HttpError ? err.message : 'Identify failed';
    // Never include image data in error logs.
    console.error(JSON.stringify({ status, message, detail: err instanceof HttpError ? err.detail : undefined }));
    return json({ error: message }, status, cors);
  }
});

function corsHeaders(origin: string | null): Record<string, string> {
  const allow = origin && ALLOWED_ORIGINS.some((o) => origin === o || origin.startsWith(o)) ? origin : ALLOWED_ORIGINS[0];
  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function json(body: unknown, status: number, cors: Record<string, string>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json' },
  });
}

function utcDay(): string {
  return new Date().toISOString().slice(0, 10);
}

async function incrementUsage(
  admin: ReturnType<typeof createClient>,
  userId: string,
  day: string,
): Promise<number> {
  const { data: existing, error: readError } = await admin
    .from('ai_scan_usage')
    .select('count')
    .eq('user_id', userId)
    .eq('day', day)
    .maybeSingle();
  if (readError) throw new HttpError(500, 'Could not read scan usage');

  const next = (existing?.count ?? 0) + 1;
  if (existing) {
    const { error } = await admin
      .from('ai_scan_usage')
      .update({ count: next, updated_at: new Date().toISOString() })
      .eq('user_id', userId)
      .eq('day', day);
    if (error) throw new HttpError(500, 'Could not update scan usage');
  } else {
    const { error } = await admin.from('ai_scan_usage').insert({ user_id: userId, day, count: next });
    if (error) throw new HttpError(500, 'Could not create scan usage');
  }
  return next;
}

function parseModelJson(rawText: string): Record<string, unknown> {
  let text = rawText.trim();
  if (text.startsWith('```')) {
    text = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new HttpError(502, 'Vision provider returned invalid JSON');
  }
  if (!value || typeof value !== 'object') throw new HttpError(502, 'Vision provider returned invalid JSON');
  return normalizeIdentify(value as Record<string, unknown>);
}

function normalizeIdentify(raw: Record<string, unknown>) {
  const printing = raw.printing;
  return {
    name: strOrNull(raw.name),
    nameConfidence: conf(raw.nameConfidence),
    collectorNumber: intOrNull(raw.collectorNumber),
    collectorNumberConfidence: conf(raw.collectorNumberConfidence),
    setTotal: intOrNull(raw.setTotal),
    setTotalConfidence: conf(raw.setTotalConfidence),
    setCode: strOrNull(raw.setCode)?.toUpperCase() ?? null,
    setName: strOrNull(raw.setName),
    setConfidence: conf(raw.setConfidence),
    setSymbolDescription: strOrNull(raw.setSymbolDescription),
    setSymbolConfidence: conf(raw.setSymbolConfidence),
    regulationMark: strOrNull(raw.regulationMark)?.toUpperCase().slice(0, 1) ?? null,
    regulationMarkConfidence: conf(raw.regulationMarkConfidence),
    language: strOrNull(raw.language)?.toUpperCase() ?? null,
    languageConfidence: conf(raw.languageConfidence),
    printing:
      printing === 'holo' || printing === 'reverse' || printing === 'non-holo' || printing === 'stamp'
        ? printing
        : null,
    printingConfidence: conf(raw.printingConfidence),
    collectionIndex: celebrationIndexOrNull(raw.collectionIndex),
    collectionIndexConfidence: conf(raw.collectionIndexConfidence),
  };
}

function strOrNull(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  return t ? t : null;
}

function intOrNull(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return Math.round(v);
  if (typeof v === 'string' && /^\d+$/.test(v.trim())) return Number(v.trim());
  return null;
}

function celebrationIndexOrNull(v: unknown): number | null {
  const n = intOrNull(v);
  if (n == null || n < 1 || n > 30) return null;
  return n;
}

function conf(v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(1, v));
}
