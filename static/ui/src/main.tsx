import '@atlaskit/css-reset';
import 'virtual:trodden-tokens.css';
import './styles.css';
import { view } from '@forge/bridge';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { bridgeApi } from './bridgeApi';
import { ProjectPage } from './pages/ProjectPage';

// Token themes ship as a bundled stylesheet (vite.config.ts), so no inline <style> is needed under the
// Forge CSP. The colour mode follows the system until Jira's theme is applied by view.theme.enable().
const html = document.documentElement;
html.setAttribute('data-theme', 'light:light dark:dark spacing:spacing typography:typography shape:shape');
html.setAttribute('data-color-mode', window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
view.theme.enable().catch(() => undefined);

const container = document.getElementById('root');
if (!container) throw new Error('root element missing');
createRoot(container).render(
  <StrictMode>
    <ProjectPage api={bridgeApi} />
  </StrictMode>,
);
