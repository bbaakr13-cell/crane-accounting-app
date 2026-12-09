import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import App from './App.tsx';
import './index.css';

// Open the file manager immediately in this isolated test.
if (import.meta.env.VITE_BAKR_FILES_TEST === '1' && (!window.location.hash || window.location.hash === '#/')) {
  window.location.hash = '/storage-manager';
}
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <HashRouter>
      <App />
    </HashRouter>
  </StrictMode>
);
