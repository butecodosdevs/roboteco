import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

const root = document.getElementById('root');
if (!root) throw new Error('#root is missing from front/index.html');

createRoot(root).render(
  <StrictMode>
    <p>front scaffold</p>
  </StrictMode>,
);
