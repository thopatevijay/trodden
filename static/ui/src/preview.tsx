/** Mounts the dev-only design-review harness (previewApp.tsx). Not part of the production build. */
import '@atlaskit/css-reset';
import 'virtual:trodden-tokens.css';
import './styles.css';
import { createRoot } from 'react-dom/client';
import { previewApp } from './previewApp';

const html = document.documentElement;
html.setAttribute('data-theme', 'light:light dark:dark spacing:spacing typography:typography shape:shape');
html.setAttribute('data-color-mode', new URLSearchParams(location.search).get('theme') === 'dark' ? 'dark' : 'light');

const container = document.getElementById('root');
if (!container) throw new Error('root element missing');
createRoot(container).render(previewApp(location.search));
