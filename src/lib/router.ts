import { useEffect, useState } from 'react';

// Hash-based routing (#/set/sv03.5) so the app works from any static host or a local file server.
export type Route =
  | { name: 'library' }
  | { name: 'set'; id: string }
  | { name: 'shopping' }
  | { name: 'activity' }
  | { name: 'bulk' }
  | { name: 'join'; code: string };

function parse(hash: string): Route {
  const h = hash.replace(/^#\/?/, '');
  const [path] = h.split('?');
  const parts = path.split('/').filter(Boolean).map(decodeURIComponent);
  if (parts[0] === 'set' && parts[1]) return { name: 'set', id: parts[1] };
  if (parts[0] === 'shopping') return { name: 'shopping' };
  if (parts[0] === 'activity') return { name: 'activity' };
  if (parts[0] === 'bulk') return { name: 'bulk' };
  if (parts[0] === 'join' && parts[1]) return { name: 'join', code: parts[1] };
  return { name: 'library' };
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parse(location.hash));
  useEffect(() => {
    const on = () => {
      setRoute(parse(location.hash));
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return route;
}

export const href = {
  library: () => '#/',
  set: (id: string) => `#/set/${encodeURIComponent(id)}`,
  shopping: () => '#/shopping',
  activity: () => '#/activity',
  bulk: () => '#/bulk',
};
