/**
 * Vision provider for identify-card.
 * Swap PROVIDER to try another backend; each provider reads its own secret.
 */
export type VisionProvider = 'xai' | 'openai' | 'anthropic';

/** Default provider — owner preference: xAI Grok vision. */
export const PROVIDER: VisionProvider = 'xai';

/** Current Grok vision-capable chat model (OpenAI-compatible /v1/chat/completions). */
export const XAI_MODEL = 'grok-4.7';
export const XAI_BASE_URL = 'https://api.x.ai/v1';

export const OPENAI_MODEL = 'gpt-4o';
export const OPENAI_BASE_URL = 'https://api.openai.com/v1';

export const ANTHROPIC_MODEL = 'claude-sonnet-4-20250514';
export const ANTHROPIC_BASE_URL = 'https://api.anthropic.com/v1';

/** Max JPEG bytes accepted after client downscale (~1280px long edge). */
export const MAX_IMAGE_BYTES = 1_500_000;

/** Per authenticated user, UTC calendar day. */
export const DAILY_SCAN_LIMIT = 50;
