import { Fragment } from 'react';
import { t } from '../../i18n/t';
import { Glyph } from '../../components/Icon';
import { stepName } from './stepName';
import type { PanelSplit } from './types';

/** The one owner-decides marker (under Next, on the grouped row, on a row ahead): "?" plus the label. */
export function OwnerDecidesMark() {
  return (
    <span className="lozenge ip-decides-mark">
      <Glyph name="question-circle" />
      <span>{t('path.branch.ownerDecides')}</span>
    </span>
  );
}

const Count = ({ taken, reached }: { taken: number | null; reached: number }) =>
  taken === null ? null : <> <span className="badge badge-neutral ip-evidence"><Glyph name="chart-bar" />{t('evidence.badgeLong', { n: taken, total: reached })}</span></>;

/** The option rows of an owner-decides split: each step with its own "taken of reached" count. */
export function SplitOptions({ split }: { split: PanelSplit }) {
  return (
    <ul className="ip-arms">
      {split.options.map((o) => (
        <li key={o.step.key} className="ip-next">
          {stepName(o.step)}
          <Count taken={o.taken} reached={split.reached} />
        </li>
      ))}
    </ul>
  );
}

/** Where the cases that took none of the options went, from the version graph ("11 others went to …"). */
export function SplitOthers({ split }: { split: PanelSplit }) {
  if (split.others.length === 0) return null;
  return (
    <ul className="ip-split-others">
      {split.others.map((o) => <li key={o.step.key}>{t('issuePanel.split.others', { count: o.taken, step: stepName(o.step) })}</li>)}
    </ul>
  );
}

/** An owner-decides step further ahead, one line led by its decision point: "After Finance approval: Legal review 2 of 11 cases or …". */
export function AheadArms({ split }: { split: PanelSplit }) {
  return (
    <span className="ip-ahead">
      {split.at !== null && <>{t('issuePanel.decides.after', { step: stepName(split.at) })} </>}
      {split.options.map((o, i) => (
        <Fragment key={o.step.key}>
          {i > 0 && <> {t('issuePanel.decides.or')} </>}
          <span className="ip-ahead-arm">{stepName(o.step)}<Count taken={o.taken} reached={split.reached} /></span>
        </Fragment>
      ))}
    </span>
  );
}
