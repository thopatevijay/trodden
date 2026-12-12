import { describe, expect, it } from 'vitest';
import { LABEL_CAPS, stepKey } from './draft';
import { activityFromField, activityFromStatus, type FieldId, type StatusId } from './ids';

describe('stepKey', () => {
  it('is derived from the activity ID, so equal activities give equal keys', () => {
    const a = activityFromStatus('10001' as StatusId);
    expect(stepKey(a)).toBe('status:10001');
    expect(stepKey(a)).toBe(stepKey(activityFromStatus('10001' as StatusId)));
  });

  it('differs for different activities', () => {
    const field = activityFromField('customfield_10050' as FieldId, '10300');
    expect(field).not.toBeNull();
    if (field !== null) expect(stepKey(field)).not.toBe(stepKey(activityFromStatus('10300' as StatusId)));
  });

  it('caps labels per ADR-0012', () => {
    expect(LABEL_CAPS).toEqual({ llm: 80, deterministic: 120 });
  });
});
