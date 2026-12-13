import type { AdminApi } from '../../api';
import { t } from '../../i18n/t';
import { AdminHealth } from '../AdminHealth';
import { SampleSection } from './SampleWorkspace';
import type { SampleApi } from './sampleApi';

/**
 * The Trodden admin page (docs/design/screens/admin.md): the sample workspace in the main column
 * (M2-04) and the health panel in the right rail from 1024 px (M1-04), stacked below that width.
 */
export function AdminPage({ adminApi, sampleApi, timeZone }: { adminApi: AdminApi; sampleApi: SampleApi; timeZone?: string }) {
  return (
    <main className="page page-admin">
      <h1 className="page-title">{t('admin.title')}</h1>
      <div className="admin-layout">
        <div className="admin-main">
          <SampleSection api={sampleApi} />
        </div>
        <div className="admin-rail">
          <AdminHealth api={adminApi} embedded {...(timeZone === undefined ? {} : { timeZone })} />
        </div>
      </div>
    </main>
  );
}
