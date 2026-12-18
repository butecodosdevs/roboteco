import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app';
import { storedTheme } from './format';
import './styles/panel.css';

// Applied before the first paint, the same way the single-file panel did it: a
// stored choice must not flash the system theme first.
const theme = storedTheme();
if (theme) document.documentElement.dataset.theme = theme;

const root = document.getElementById('root');
if (!root) throw new Error('#root is missing from index.html');

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
