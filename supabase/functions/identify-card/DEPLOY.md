# Deploy: `identify-card` edge function

Owner must approve before applying the migration or deploying. This PR only adds the SQL and function source.

## What you need

1. An **xAI API key** with access to Grok vision (`grok-4.7`).
2. Supabase CLI logged into the Card Vault project (`npx supabase login` / link the project).

## One secret

```bash
npx supabase secrets set XAI_API_KEY=xai-...
```

(`SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` are provided automatically to edge functions.)

To swap providers later, change `PROVIDER` in `config.ts` and set `OPENAI_API_KEY` or `ANTHROPIC_API_KEY` instead.

## Apply the usage table (migration)

```bash
# From the repo root — applies supabase/migrations/005_ai_scan_usage.sql
npx supabase db push
# or run the SQL in the Supabase SQL editor
```

## Deploy the function

```bash
npx supabase functions deploy identify-card --no-verify-jwt=false
```

JWT verification stays **on**: the function also checks `auth.getUser()` and enforces a **50 scans/user/UTC day** limit via `ai_scan_usage`.

## CORS

Allowed browser origins:

- `https://dowellluke-gft.github.io` (GitHub Pages)
- `http://localhost:5173` / `4173` (local Vite)

## Privacy

- Request body is a downscaled JPEG (~1280px long edge); images are **never logged**.
- The photo is forwarded to xAI for identification for that request only; Card Vault does not store the upload.
