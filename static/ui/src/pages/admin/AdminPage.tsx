import { useState } from 'react';
import type { AdminApi } from '../../api';
import { KillSwitchBanner } from '../../components/KillSwitchBanner';
import { t } from '../../i18n/t';
import { AdminHealth } from '../AdminHealth';
import { KillSwitchSection, type KillSwitchApi } from './KillSwitch';
import { SampleSection } from './SampleWorkspace';
import type { SampleApi } from './sampleApi';
import { TwgBlock, type TwgApi } from './TwgBlock';

/**
 * The Trodden admin page (docs/design/screens/admin.md): the sample workspace in the main column
 * (M2-04), then Settings with the kill switch (M2-06), and the health panel in the right rail from
 * 1024 px (M1-04) with the Teamwork Graph block under it (M4-08), stacked below settings under that width.
 */
export function AdminPage({ adminApi, sampleApi, killSwitchApi, twgApi, timeZone }: { adminApi: AdminApi; sampleApi: SampleApi; killSwitchApi?: KillSwitchApi; twgApi?: TwgApi; timeZone?: string }) {
  const [paused, setPaused] = useState(false);
  return (
    <>
    {/* The global banner shows on every Trodden screen while the switch is on, this one included (admin.md). */}
    <KillSwitchBanner on={paused} />
    <main className="page page-admin">
      <h1 className="page-title">{t('admin.title')}</h1>
      <div className="admin-layout">
        <div className="admin-main">
          <SampleSection api={sampleApi} />
          <KillSwitchSection onState={setPaused} {...(killSwitchApi === undefined ? {} : { api: killSwitchApi })} />
        </div>
        <div className="admin-rail">
          <AdminHealth api={adminApi} embedded {...(timeZone === undefined ? {} : { timeZone })} />
          <TwgBlock {...(twgApi === undefined ? {} : { api: twgApi })} />
        </div>
      </div>
    </main>
    </>
  );
}
