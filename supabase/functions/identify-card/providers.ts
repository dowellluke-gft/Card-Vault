import {
  ANTHROPIC_BASE_URL,
  ANTHROPIC_MODEL,
  OPENAI_BASE_URL,
  OPENAI_MODEL,
  PROVIDER,
  XAI_BASE_URL,
  XAI_MODEL,
  type VisionProvider,
} from './config.ts';
import { IDENTIFY_JSON_SCHEMA, SYSTEM_PROMPT, USER_TEXT } from './prompt.ts';

export interface ProviderResult {
  provider: VisionProvider;
  model: string;
  rawText: string;
}

/** Call the configured vision provider with a JPEG data URL. Never log the image. */
export async function callVisionProvider(imageDataUrl: string): Promise<ProviderResult> {
  const provider = PROVIDER;
  if (provider === 'xai') return callOpenAiCompatible('xai', XAI_BASE_URL, XAI_MODEL, requireEnv('XAI_API_KEY'), imageDataUrl);
  if (provider === 'openai') {
    return callOpenAiCompatible('openai', OPENAI_BASE_URL, OPENAI_MODEL, requireEnv('OPENAI_API_KEY'), imageDataUrl);
  }
  return callAnthropic(requireEnv('ANTHROPIC_API_KEY'), imageDataUrl);
}

async function callOpenAiCompatible(
  provider: 'xai' | 'openai',
  baseUrl: string,
  model: string,
  apiKey: string,
  imageDataUrl: string,
): Promise<ProviderResult> {
  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model,
      temperature: 0,
      response_format: {
        type: 'json_schema',
        json_schema: {
          name: 'card_identify',
          strict: true,
          schema: IDENTIFY_JSON_SCHEMA,
        },
      },
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        {
          role: 'user',
          content: [
            { type: 'text', text: USER_TEXT },
            { type: 'image_url', image_url: { url: imageDataUrl, detail: 'high' } },
          ],
        },
      ],
    }),
  });

  if (!res.ok) {
    const detail = await safeErrorText(res);
    throw new HttpError(502, `Vision provider error (${provider})`, detail);
  }
  const body = await res.json();
  const rawText = body?.choices?.[0]?.message?.content;
  if (typeof rawText !== 'string' || !rawText.trim()) {
    throw new HttpError(502, 'Vision provider returned an empty response');
  }
  return { provider, model, rawText };
}

async function callAnthropic(apiKey: string, imageDataUrl: string): Promise<ProviderResult> {
  const match = /^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/.exec(imageDataUrl);
  if (!match) throw new HttpError(400, 'Invalid image data URL');
  const mediaType = match[1];
  const data = match[2];

  const res = await fetch(`${ANTHROPIC_BASE_URL}/messages`, {
    method: 'POST',
    headers: {
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: ANTHROPIC_MODEL,
      max_tokens: 1024,
      temperature: 0,
      system: SYSTEM_PROMPT,
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'image',
              source: { type: 'base64', media_type: mediaType, data },
            },
            { type: 'text', text: `${USER_TEXT}\nRespond with a single JSON object matching the schema fields exactly.` },
          ],
        },
      ],
    }),
  });

  if (!res.ok) {
    const detail = await safeErrorText(res);
    throw new HttpError(502, 'Vision provider error (anthropic)', detail);
  }
  const body = await res.json();
  const block = Array.isArray(body?.content) ? body.content.find((c: { type?: string }) => c.type === 'text') : null;
  const rawText = block?.text;
  if (typeof rawText !== 'string' || !rawText.trim()) {
    throw new HttpError(502, 'Vision provider returned an empty response');
  }
  return { provider: 'anthropic', model: ANTHROPIC_MODEL, rawText };
}

function requireEnv(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new HttpError(500, `Server misconfigured: missing ${name}`);
  return value;
}

async function safeErrorText(res: Response): Promise<string> {
  try {
    const text = await res.text();
    // Never echo large bodies that might include request echoes.
    return text.slice(0, 240);
  } catch {
    return `HTTP ${res.status}`;
  }
}

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly detail?: string,
  ) {
    super(message);
  }
}
