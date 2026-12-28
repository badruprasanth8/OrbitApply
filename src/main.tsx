import React from 'react';
import ReactDOM from 'react-dom/client';
import PersonaRoot from './PersonaRoot';
import './index.css';
import './styles/print.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <PersonaRoot />
  </React.StrictMode>
);

// PWA installability: the worker only caches static assets — the API stays live.
// Production builds only: in dev it caches the shell referencing chunks the dev
// server recompiles away, blanking the app (verified on Android Chrome).
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(() => undefined);
  });
}
