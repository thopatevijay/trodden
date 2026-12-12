import '@atlaskit/css-reset';
import { token } from '@atlaskit/tokens';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import en from './i18n/en.json';

// Placeholder screen (M0-07): proves the Custom UI build and the i18n catalogue location.
function App() {
  return (
    <main style={{ padding: token('space.300', '24px'), color: token('color.text', '#172B4D') }}>
      <p>{en['app.placeholder']}</p>
    </main>
  );
}

const container = document.getElementById('root');
if (!container) throw new Error('root element missing');
createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
