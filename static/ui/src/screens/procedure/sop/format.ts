import { t, type MessageKey } from '../../../i18n/t';
import type { SopMapping, SopOp, SopView, StepRef } from './sopApi';

/** Display names only: every count shown comes from the server's domain core (ADR-0008). */
const OP_KEY: Readonly<Record<SopOp, MessageKey>> = { eq: 'sop.op.eq', neq: 'sop.op.neq', lt: 'sop.op.lt', lte: 'sop.op.lte', gt: 'sop.op.gt', gte: 'sop.op.gte', in: 'sop.op.in' };

export const opLabel = (op: SopOp): string => t(OP_KEY[op]);

const nf = new Intl.NumberFormat(undefined);

/** A step's display label: owner/LLM wording, else the Jira status name, else its key. */
export function stepLabel(step: StepRef | undefined, view: Pick<SopView, 'allowed'>, key: string): string {
  return step?.label ?? view.allowed.activities.find((a) => a.id === step?.activityId)?.name ?? key;
}

export const activityName = (id: string, view: Pick<SopView, 'allowed'>): string => view.allowed.activities.find((a) => a.id === id)?.name ?? id;
export const fieldName = (id: string, view: Pick<SopView, 'allowed'>): string => view.allowed.fields.find((f) => f.id === id)?.name ?? id;

/** "Matched to: Finance approval when Amount < 100", rendered from the grammar. */
export function mappingText(m: SopMapping, view: Pick<SopView, 'allowed' | 'steps'>): string {
  if (m.kind === 'none') return t('sop.match.none');
  if (m.kind === 'step') return t('sop.match.step', { step: stepLabel(view.steps.find((s) => s.key === m.stepKey), view, m.stepKey) });
  const activity = activityName(m.activityId, view);
  if (m.when === undefined) return t('sop.match.activity', { activity });
  const v = m.when.value;
  const value = Array.isArray(v) ? v.join(', ') : typeof v === 'number' ? nf.format(v) : v;
  return t('sop.match.condition', { activity, field: fieldName(m.when.fieldId, view), operator: opLabel(m.when.op), value });
}

/** The Jira status name beside an owner/LLM step label (the deterministic label). */
export function jiraNameOf(m: SopMapping, view: Pick<SopView, 'allowed' | 'steps'>): string | null {
  if (m.kind !== 'step') return null;
  const step = view.steps.find((s) => s.key === m.stepKey);
  const name = step === undefined ? null : (view.allowed.activities.find((a) => a.id === step.activityId)?.name ?? null);
  return name !== null && name !== step?.label ? name : null;
}
