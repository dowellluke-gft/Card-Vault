import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { initCollection } from './store/collection';
import { initCloud } from './cloud/sync';
import './styles.css';

function registerServiceWorker() {
  if (import.meta.env.DEV || !('serviceWorker' in navigator)) return;
  // Relative to the deployed folder (GitHub Pages /Card-Vault/).
  const swUrl = `${import.meta.env.BASE_URL}sw.js`;
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register(swUrl)
      .then((reg) => {
        // Pick up a newly deployed sw.js without waiting for a full browser navigation cycle.
        const ping = () => {
          void reg.update();
        };
        ping();
        setInterval(ping, 15 * 60 * 1000);
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') ping();
        });
      })
      .catch(() => {
        /* offline or blocked — app still works */
      });
  });
}

initCollection().then(() => {
  void initCloud();
  registerServiceWorker();
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
});
