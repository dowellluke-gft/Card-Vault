// Connection details for Card Vault's Supabase project (accounts + synced collections).
// The publishable key is designed to be public: what each person can read or change is enforced by the
// database's row-level security rules (see supabase/migrations/), not by keeping this key secret.
export const SUPABASE_URL: string = import.meta.env.VITE_SUPABASE_URL ?? '';
export const SUPABASE_KEY: string = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? '';

/** Accounts & sync are available once the project is connected and switched on (VITE_ACCOUNTS=on). */
export const cloudEnabled = !!(SUPABASE_URL && SUPABASE_KEY) && import.meta.env.VITE_ACCOUNTS === 'on';
