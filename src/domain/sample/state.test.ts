import { describe, expect, it } from 'vitest';
import { parseSampleProperty, parseSampleSchema, TRANSITION_IDS } from './schema';
import { failureOf, STALL_MS, viewOf } from './state';

const schema = {
  v: 1,
  projectId: '10202',
  projectKey: 'TROD',
  issueTypeId: '10205',
  otherIssueTypeId: '10002',
  fields: { amount: { id: 'customfield_1', options: {} }, accountType: { id: 'customfield_2', options: { Enterprise: '1' } }, team: { id: 'customfield_3', options: { Support: '2' } } },
  statusIds: { received: '1', check: '2', financeApproval: '3', legalCheck: '4', issueRefund: '5', done: '6' },
  workflowName: 'Trodden sample workflow (TROD)',
  schemeId: '10204',
  currency: 'USD',
};

describe('sample schema and property parsing (untrusted, ADR-0012)', () => {
  it('accepts a well-formed schema and rejects names or markup where IDs belong', () => {
    expect(parseSampleSchema(schema)).toEqual(schema);
    expect(parseSampleSchema({ ...schema, issueTypeId: 'Refund' })).toBeNull();
    expect(parseSampleSchema({ ...schema, statusIds: { ...schema.statusIds, done: 'Done' } })).toBeNull();
    expect(parseSampleSchema({ ...schema, projectKey: '<b>' })).toBeNull();
  });

  it('a property must name the same project as its schema; unknown object kinds are refused', () => {
    expect(parseSampleProperty({ v: 1, projectId: '10202', projectKey: 'TROD', schema, objects: [{ kind: 'field', id: 'customfield_1' }] })?.schema).toEqual(schema);
    expect(parseSampleProperty({ v: 1, projectId: '10202', projectKey: 'TROD', schema: null, objects: [] })).toMatchObject({ schema: null });
    expect(parseSampleProperty({ v: 1, projectId: '99999', projectKey: 'TROD', schema, objects: [] })).toBeNull();
    expect(parseSampleProperty({ v: 1, projectId: '10202', projectKey: 'TROD', schema: null, objects: [{ kind: 'user', id: 'x' }] })).toBeNull();
  });

  it('fixes one global transition ID per status', () => {
    expect(TRANSITION_IDS).toEqual({ received: '11', check: '21', financeApproval: '31', legalCheck: '41', issueRefund: '51', done: '61' });
  });
});

describe('admin-page view of a stored sample', () => {
  it('shows a stalled run as failed and resumable, never seeding forever', () => {
    expect(viewOf({ state: 'seeding', updatedAt: 0, errorCode: null }, STALL_MS)).toEqual({ state: 'seeding' });
    expect(viewOf({ state: 'seeding', updatedAt: 0, errorCode: null }, STALL_MS + 1)).toEqual({ state: 'failed', reason: 'stalled', during: 'seeding' });
    expect(viewOf({ state: 'removing', updatedAt: 0, errorCode: null }, STALL_MS + 1)).toEqual({ state: 'failed', reason: 'stalled', during: 'removing' });
    expect(viewOf({ state: 'schema', updatedAt: 0, errorCode: null }, 1)).toEqual({ state: 'seeding' });
  });

  it('maps error codes to the reasons the page explains', () => {
    expect(viewOf({ state: 'failed', updatedAt: 0, errorCode: 'rate_limited' }, 1)).toEqual({ state: 'failed', reason: 'rate_limited', during: 'seeding' });
    expect(viewOf({ state: 'failed', updatedAt: 0, errorCode: 'timeout' }, 1)).toEqual({ state: 'failed', reason: 'other', during: 'seeding' });
    expect(viewOf({ state: 'failed', updatedAt: 0, errorCode: 'foreign_items' }, 1)).toEqual({ state: 'failed', reason: 'foreign_items', during: 'removing' });
    expect(viewOf({ state: 'failed', updatedAt: 0, errorCode: 'remove:forbidden' }, 1)).toEqual({ state: 'failed', reason: 'forbidden', during: 'removing' });
  });

  it('parses the v1.0.4 codes: the HTTP status and the missing permissions, strictly (ADR-0021, 2026-12-22)', () => {
    expect(failureOf('transition_refused:400')).toEqual({ reason: 'transition_refused', detail: { httpStatus: 400 } });
    expect(failureOf('edit_refused:400')).toEqual({ reason: 'edit_refused', detail: { httpStatus: 400 } });
    expect(failureOf('no_transition')).toEqual({ reason: 'no_transition' });
    expect(failureOf('workflow_mismatch')).toEqual({ reason: 'workflow_mismatch' });
    expect(failureOf('jira_error:503')).toEqual({ reason: 'other', detail: { httpStatus: 503 } });
    expect(failureOf('forbidden:transition,comment')).toEqual({ reason: 'missing_permission', detail: { permissions: ['transition', 'comment'] } });
    // Unknown slugs are dropped; none left is the plain `forbidden`. A detail that isn't a status is ignored.
    expect(failureOf('forbidden:transition,<b>')).toEqual({ reason: 'missing_permission', detail: { permissions: ['transition'] } });
    expect(failureOf('forbidden:admin')).toEqual({ reason: 'forbidden' });
    expect(failureOf('jira_error:abc')).toEqual({ reason: 'other' });
    expect(failureOf(null)).toEqual({ reason: 'other' });
    expect(viewOf({ state: 'failed', updatedAt: 0, errorCode: 'transition_refused:400' }, 1)).toEqual({ state: 'failed', reason: 'transition_refused', during: 'seeding', detail: { httpStatus: 400 } });
    expect(viewOf({ state: 'failed', updatedAt: 0, errorCode: 'remove:jira_error:409' }, 1)).toEqual({ state: 'failed', reason: 'other', during: 'removing', detail: { httpStatus: 409 } });
  });
});
