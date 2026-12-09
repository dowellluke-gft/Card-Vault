import { beforeEach, describe, expect, it, vi } from 'vitest';

describe('aiIdentify settings', () => {
  beforeEach(() => {
    vi.resetModules();
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    });
  });

  it('defaults on and persists off', async () => {
    const mod = await import('./settings');
    expect(mod.aiIdentifyEnabled()).toBe(true);
    mod.setAiIdentifyEnabled(false);
    expect(mod.aiIdentifyEnabled()).toBe(false);
    expect(localStorage.getItem('cardvault:ai-identify')).toBe('off');
  });
});
