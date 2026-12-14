/**
 * Checks the LLM's proposed mappings against the allowed sets (M3-01, ADR-0008, ADR-0012). Anything
 * unknown or malformed becomes `none` ("couldn't match"); nothing is repaired, and no count is read
 * from the model. Every sentence gets exactly one mapping: a missing one is `none`, a repeat is ignored.
 */
import type { StepKey } from '../draft';
import type { ActivityId, FieldId } from '../ids';
import { NONE, SOP_OPS, type AllowedSets, type SopCondition, type SopMapping, type SopOp } from './grammar';

const record = (v: unknown): Record<string, unknown> | null => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const isOp = (v: unknown): v is SopOp => typeof v === 'string' && (SOP_OPS as readonly string[]).includes(v);
const MAX_VALUE = 200;

function value(op: SopOp, raw: unknown): SopCondition['value'] | null {
  if (op === 'in') {
    if (!Array.isArray(raw) || raw.length === 0 || raw.length > 20) return null;
    return raw.every((v) => typeof v === 'string' && v.length > 0 && v.length <= MAX_VALUE) ? (raw as string[]) : null;
  }
  if (op === 'lt' || op === 'lte' || op === 'gt' || op === 'gte') return typeof raw === 'number' && Number.isFinite(raw) ? raw : null;
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  return typeof raw === 'string' && raw.length > 0 && raw.length <= MAX_VALUE ? raw : null;
}

/** One mapping, or `none` when anything in it is not allowed. */
export function validateMapping(raw: unknown, allowed: AllowedSets): SopMapping {
  const m = record(raw);
  if (m === null) return NONE;
  if (m['kind'] === 'step') return typeof m['stepKey'] === 'string' && allowed.stepKeys.has(m['stepKey']) ? { kind: 'step', stepKey: m['stepKey'] as StepKey } : NONE;
  if (m['kind'] !== 'activity' || typeof m['activityId'] !== 'string' || !allowed.activityIds.has(m['activityId'])) return NONE;
  const activityId = m['activityId'] as ActivityId;
  if (m['when'] === undefined || m['when'] === null) return { kind: 'activity', activityId };
  const w = record(m['when']);
  if (w === null || typeof w['fieldId'] !== 'string' || !allowed.fieldIds.has(w['fieldId']) || !isOp(w['op'])) return NONE;
  const v = value(w['op'], w['value']);
  return v === null ? NONE : { kind: 'activity', activityId, when: { fieldId: w['fieldId'] as FieldId, op: w['op'], value: v } };
}

/**
 * The tool arguments `{ mappings: [{ sentence, mapping }] }` → one mapping per sentence index, in
 * order. Returns null only when the arguments have no `mappings` array at all (a failed call).
 */
export function validateMappings(args: unknown, sentenceCount: number, allowed: AllowedSets): { mappings: SopMapping[]; dropped: number } | null {
  const root = record(args);
  if (root === null || !Array.isArray(root['mappings'])) return null;
  const out: SopMapping[] = Array.from({ length: sentenceCount }, () => NONE);
  const seen = new Set<number>();
  let dropped = 0;
  for (const raw of root['mappings'] as unknown[]) {
    const item = record(raw);
    const idx = item?.['sentence'];
    if (item === null || typeof idx !== 'number' || !Number.isInteger(idx) || idx < 0 || idx >= sentenceCount || seen.has(idx)) {
      dropped++;
      continue;
    }
    seen.add(idx);
    const mapping = validateMapping(item['mapping'], allowed);
    if (mapping.kind === 'none' && record(item['mapping'])?.['kind'] !== 'none') dropped++;
    out[idx] = mapping;
  }
  return { mappings: out, dropped };
}
