import { useEffect, useRef } from 'react';
import { acceptInvite } from '../cloud/sync';
import { href } from '../lib/router';

/** Opened from an invite link (#/join/<code>): joins the shared collection, then shows the library. */
export function JoinInvite({ code }: { code: string }) {
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void acceptInvite(code).finally(() => {
      location.hash = href.library();
    });
  }, [code]);
  return null;
}
