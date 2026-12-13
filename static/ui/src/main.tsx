import '@atlaskit/css-reset';
import 'virtual:trodden-tokens.css';
import './styles.css';
import { view } from '@forge/bridge';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { bridgeAdminApi, bridgeApi, bridgePanelApi } from './bridgeApi';
import { IssuePanel } from './pages/issue-panel';
import { ProjectPage } from './pages/ProjectPage';
import { AdminPage } from './pages/admin/AdminPage';
import { bridgeSampleApi } from './pages/admin/sampleApi';

/** Module keys (manifest): the admin page and the issue panel; every other module renders the project page. */
const ADMIN_MODULE = 'trodden-admin-page';
const PANEL_MODULE = 'trodden-issue-panel';
type Surface = 'admin' | 'panel' | 'project';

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
    (ctx): { surface: Surface; timeZone: string | undefined } => ({
      surface: ctx.moduleKey === ADMIN_MODULE ? 'admin' : ctx.moduleKey === PANEL_MODULE ? 'panel' : 'project',
      timeZone: typeof ctx.timezone === 'string' ? ctx.timezone : undefined,
    }),
    () => ({ surface: 'project' as Surface, timeZone: undefined }),
  )
  .then(({ surface, timeZone }) =>
    root.render(
      <StrictMode>
        {surface === 'admin' ? (
          <AdminPage adminApi={bridgeAdminApi} sampleApi={bridgeSampleApi} {...(timeZone === undefined ? {} : { timeZone })} />
        ) : surface === 'panel' ? (
          <IssuePanel api={bridgePanelApi} timeZone={timeZone} />
        ) : (
          <ProjectPage api={bridgeApi} />
        )}
      </StrictMode>,
    ),
  );
