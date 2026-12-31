import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
// the same letters as on the website
import '@fontsource/readex-pro/arabic-400.css';
import '@fontsource/readex-pro/arabic-600.css';
import '@fontsource/readex-pro/latin-400.css';
import '@fontsource/readex-pro/latin-600.css';
import '@fontsource/league-spartan/latin-500.css';
import '@fontsource/league-spartan/latin-600.css';
import './styles/index.css';
import App from './App.jsx';
import { wipeAll } from './lib/photoStore.js';

// A reload ends the consultation: orphaned session photos from a previous run are erased at boot.
wipeAll();

try {
  const theme = localStorage.getItem('khusla.theme');
  if (theme === 'dark' || theme === 'light') document.documentElement.dataset.theme = theme;
} catch {
  // default light theme
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
