import { useState } from 'react';
import { href, useRoute } from './lib/router';
import { BackupModal } from './components/BackupModal';
import { useUpdateAvailable } from './lib/updateCheck';
import { AccountBar } from './components/Account';
import { ConfirmHost } from './lib/confirm';
import { JoinInvite } from './components/JoinInvite';
import { InstallHint } from './components/InstallHint';
import { ShareInviteButton } from './components/ShareInvite';
import { useStoreStatus } from './store/collection';
import { Library } from './components/Library';
import { Binder } from './components/Binder';
import { ShoppingList } from './components/ShoppingList';

export function App() {
  const route = useRoute();
  const { saveError } = useStoreStatus();
  const [backupOpen, setBackupOpen] = useState(false);
  const updateReady = useUpdateAvailable();
  return (
    <>
      <header className="topbar">
        <a className="brand" href={href.library()}>
          <div className="brand-mark" aria-hidden />
          <span>Card Vault</span>
        </a>
        <nav className="nav">
          <a href={href.library()} className={route.name === 'library' ? 'active' : ''}>Library</a>
          <a href={href.shopping()} className={route.name === 'shopping' ? 'active' : ''}>Shopping list</a>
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
      <main className="main">
        {route.name === 'set' ? <Binder key={route.id} setId={route.id} /> : route.name === 'shopping' ? <ShoppingList /> : <Library />}
        {route.name === 'join' && <JoinInvite code={route.code} />}
      </main>
      {backupOpen && <BackupModal onClose={() => setBackupOpen(false)} />}
      <ConfirmHost />
      <footer className="footer">
        Card data, images and prices from TCGdex (TCGplayer market prices, USD), with gaps filled from pokemontcg.io.
        Your collection is saved in this browser, and to your account when you're signed in. Card Vault is not affiliated with Nintendo, The Pokémon Company or TCGplayer.
      </footer>
    </>
  );
}

