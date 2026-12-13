/** Preview and test fixture (M3-04): the M3-05 shape, Legal check skipped in 6 of the last 10 cases since v1. */
import type { DriftListView } from './driftApi';

export const KEYS = ['TROD-61', 'TROD-62', 'TROD-63', 'TROD-64', 'TROD-65', 'TROD-66'];

/** The M3-05 shape: Legal check skipped in 6 of the last 10 cases since v1. */
export const LEGAL_ALERT: DriftListView = {
  ok: true,
  procedureId: 'proc-1',
  versionN: 1,
  threshold: { k: 3, n: 10 },
  alerts: [
    {
      id: 'alert-1',
      deviationKey: 'skipped:status:10404',
      kind: 'skipped',
      label: 'Legal check',
      statusId: '10404',
      k: 6,
      windowN: 10,
      deviated: KEYS.map((key, i) => ({ id: String(70061 + i), key })),
      followed: ['TROD-67', 'TROD-68', 'TROD-69', null].map((key, i) => ({ id: String(70067 + i), key })),
      hidden: 1,
    },
  ],
  rate: { conforming: 4, checked: 10, workflowChanged: 0, rate: 0.4 },
  resolved: [],
  workflowChange: null,
  canDecide: true,
};
