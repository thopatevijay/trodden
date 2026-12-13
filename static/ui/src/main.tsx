import '@atlaskit/css-reset';
import 'virtual:trodden-tokens.css';
import './styles.css';
import { view } from '@forge/bridge';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { bridgeAdminApi, bridgeApi } from './bridgeApi';
import { ProjectPage } from './pages/ProjectPage';
import { AdminPage } from './pages/admin/AdminPage';
import { bridgeSampleApi } from './pages/admin/sampleApi';

/** The admin page module key (manifest `jira:adminPage`); every other module renders the project page. */
const ADMIN_MODULE = 'trodden-admin-page';

// Token themes ship as a bundled stylesheet (vite.config.ts), so no inline <style> is needed under the
// Forge CSP. The colour mode follows the system until Jira's theme is applied by view.theme.enable().
const html = document.documentElement;
html.setAttribute('data-theme', 'light:light dark:dark spacing:spacing typography:typography shape:shape');
html.setAttribute('data-color-mode', window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
view.theme.enable().catch(() => undefined);

const container = document.getElementById('root');
if (!container) throw new Error('root element missing');
const root = createRoot(container);
void view
  .getContext()
  .then(
    (ctx) => ({ admin: ctx.moduleKey === ADMIN_MODULE, timeZone: typeof ctx.timezone === 'string' ? ctx.timezone : undefined }),
    () => ({ admin: false, timeZone: undefined }),
  )
  .then(({ admin, timeZone }) =>
    root.render(
      <StrictMode>
        {admin ? <AdminPage adminApi={bridgeAdminApi} sampleApi={bridgeSampleApi} {...(timeZone === undefined ? {} : { timeZone })} /> : <ProjectPage api={bridgeApi} />}
      </StrictMode>,
    ),
  );
