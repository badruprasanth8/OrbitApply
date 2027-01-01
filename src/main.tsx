import React from 'react';
import ReactDOM from 'react-dom/client';
import PersonaRoot from './PersonaRoot';
import VersionSkewBanner from './components/VersionSkewBanner';
import { installCapHitObserver } from './lib/capHit';
import './index.css';
import './styles/print.css';

installCapHitObserver();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <PersonaRoot />
    <VersionSkewBanner />
  </React.StrictMode>
);

// pwa service worker — production only. in dev the cache-first static strategy
// fights hot reload, and the worker's whole value is installability + repeat
// loads, neither of which exists in dev. registration failure is not fatal.
if ((import.meta as { env?: { PROD?: boolean } }).env?.PROD === true && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => { /* installability simply absent */ });
  });
}
