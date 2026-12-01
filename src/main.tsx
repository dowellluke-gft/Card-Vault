import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { initCollection } from './store/collection';
import { initCloud } from './cloud/sync';
import './styles.css';

initCollection().then(() => {
  void initCloud();
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
});
