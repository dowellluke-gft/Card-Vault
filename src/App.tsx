import { href, useRoute } from './lib/router';
import { useStoreStatus } from './store/collection';
import { Library } from './components/Library';
import { Binder } from './components/Binder';
import { ShoppingList } from './components/ShoppingList';

export function App() {
  const route = useRoute();
  const { saveError } = useStoreStatus();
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
        </nav>
      </header>
      {saveError && <div className="error-box" style={{ borderRadius: 0 }}>{saveError}</div>}
      <main className="main">
        {route.name === 'set' ? <Binder key={route.id} setId={route.id} /> : route.name === 'shopping' ? <ShoppingList /> : <Library />}
      </main>
      <footer className="footer">
        Card data, images and prices from TCGdex (TCGplayer market prices, USD), with gaps filled from pokemontcg.io.
        Your collection is saved only in this browser. Card Vault is not affiliated with Nintendo, The Pokémon Company or TCGplayer.
      </footer>
    </>
  );
}
