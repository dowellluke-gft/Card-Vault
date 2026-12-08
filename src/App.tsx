import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { href, useRoute } from './lib/router';
import { BackupModal } from './components/BackupModal';
import { useUpdateAvailable } from './lib/updateCheck';
import { AccountBar } from './components/Account';
import { ConfirmHost } from './lib/confirm';
import { ToastHost } from './lib/toast';
import { JoinInvite } from './components/JoinInvite';
import { InstallHint } from './components/InstallHint';
import { ShareInviteButton } from './components/ShareInvite';
import { startedSetIds, useCollection, useStoreStatus } from './store/collection';
import { pendingCount } from './store/activity';
import { BulkPage } from './components/BulkPage';
import { Library } from './components/Library';
import { ScanCardsModal } from './components/scan/ScanCardsModal';
import { openScanCards } from './lib/scan/open';
import { Binder } from './components/Binder';
import { ShoppingList } from './components/ShoppingList';
import { Activity } from './components/Activity';
import { useCatalog } from './lib/useCatalog';
import { rememberedSetIds, subscribeRemembered, useCachedSets } from './lib/useSetData';
import { useSealedMany } from './lib/useSealed';
import { GlobalSearch } from './components/search/GlobalSearch';

/** Dev-only harness — tree-shaken from production builds. */
const DevCelebrations = import.meta.env.DEV
  ? lazy(() => import('./components/DevCelebrations').then((m) => ({ default: m.DevCelebrations })))
  : null;

function useDevCelebrationsRoute() {
  const [on, setOn] = useState(() => import.meta.env.DEV && /^#\/?dev\/celebrations\/?$/.test(location.hash));
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const sync = () => setOn(/^#\/?dev\/celebrations\/?$/.test(location.hash));
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);
  return on;
}

export function App() {
  const route = useRoute();
  const showDevCelebrations = useDevCelebrationsRoute();
  const { saveError } = useStoreStatus();
  const collection = useCollection();
  const toPlace = pendingCount(collection.activity ?? []);
  const [backupOpen, setBackupOpen] = useState(false);
  const updateReady = useUpdateAvailable();
  const { catalog } = useCatalog();
  const started = startedSetIds(collection);
  const startedKey = started.join(',');
  const [memoryTick, setMemoryTick] = useState(0);
  useEffect(() => subscribeRemembered(() => setMemoryTick((n) => n + 1)), []);
  const searchIds = useMemo(() => {
    void memoryTick;
    return [...new Set([...started, ...rememberedSetIds()])];
  }, [startedKey, memoryTick]); // eslint-disable-line react-hooks/exhaustive-deps
  const cached = useCachedSets(searchIds);
  const sealedMap = useSealedMany(searchIds);
  const headerSets = useMemo(() => catalog?.sets ?? [], [catalog]);
  const showHeaderSearch = route.name !== 'library' && !showDevCelebrations;
  return (
    <>
      <header className="topbar">
        <a className="brand" href={href.library()}>
          <div className="brand-mark" aria-hidden />
          <span>Card Vault</span>
        </a>
        {showHeaderSearch && catalog && (
          <GlobalSearch
            className="cv-search-topbar"
            compact
            sets={headerSets}
            cachedSets={cached}
            sealedMap={sealedMap}
            placeholder="Quick search…"
          />
        )}
        <nav className="nav">
          <a href={href.library()} className={route.name === 'library' ? 'active' : ''}>Library</a>
          <a href={href.shopping()} className={route.name === 'shopping' ? 'active' : ''}>Shopping list</a>
          <a href={href.activity()} className={route.name === 'activity' ? 'active' : ''}>
            Activity
            {toPlace > 0 && <span className="nav-badge" aria-label={`${toPlace} to place in binder`}>{toPlace > 99 ? '99+' : toPlace}</span>}
          </a>
          <a href={href.bulk()} className={route.name === 'bulk' ? 'active' : ''}>Bulk</a>
          <button type="button" onClick={() => openScanCards()}>Scan</button>
          <button onClick={() => setBackupOpen(true)}>Backup</button>
        </nav>
        <ShareInviteButton />
        <AccountBar />
      </header>
      <InstallHint />
      {updateReady && (
        <div className="update-bar" role="status">
          A new version of Card Vault is ready.
          <button
            className="btn small accent"
            // a fresh address skips any old copy the browser kept
            onClick={() => location.replace(`${location.pathname}?v=${Date.now()}${location.hash}`)}
          >
            Reload
          </button>
        </div>
      )}
      {saveError && <div className="error-box" style={{ borderRadius: 0 }}>{saveError}</div>}
      <main className={`main${route.name === 'set' && !showDevCelebrations ? ' binder-main' : ''}`}>
        {showDevCelebrations && DevCelebrations ? (
          <Suspense fallback={<div className="loading">Loading…</div>}>
            <DevCelebrations />
          </Suspense>
        ) : route.name === 'set' ? (
          <Binder key={route.id} setId={route.id} />
        ) : route.name === 'shopping' ? (
          <ShoppingList />
        ) : route.name === 'activity' ? (
          <Activity />
        ) : route.name === 'bulk' ? (
          <BulkPage />
        ) : (
          <Library />
        )}
        {route.name === 'join' && <JoinInvite code={route.code} />}
      </main>
      {backupOpen && <BackupModal onClose={() => setBackupOpen(false)} />}
      <ScanCardsModal />
      <ConfirmHost />
      <ToastHost />
      <footer className="footer">
        Card data, images and prices from TCGdex (TCGplayer market prices, USD), with gaps filled from pokemontcg.io.
        Cards that still have no scan show an art-pending frame.
        Your collection is saved in this browser, and to your account when you're signed in. Card Vault is not affiliated with Nintendo, The Pokémon Company or TCGplayer.
      </footer>
    </>
  );
}
