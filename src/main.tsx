import React from 'react';
import ReactDOM from 'react-dom/client';
import PersonaRoot from './PersonaRoot';
import { installCapHitObserver } from './lib/capHit';
import './index.css';
import './styles/print.css';

installCapHitObserver();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <PersonaRoot />
  </React.StrictMode>
);
