import { describe, expect, it } from 'vitest';
import {
  activityFromField,
  activityFromStatus,
  parseAccountId,
  parseActivityId,
  parseFieldId,
  parseIssueId,
  parseProcedureId,
  parseProjectId,
  parseRunId,
  parseStatusId,
  type FieldId,
  type StatusId,
} from './ids';

describe('Jira ID parsers', () => {
  it.each([parseProjectId, parseIssueId, parseStatusId])('accept digit strings only (%#)', (parse) => {
    expect(parse('10001')).toBe('10001');
    for (const bad of ['', 'Done', 'In Progress', 'PROJ-1', '10 01', '-1', '1.5', 10001, null, undefined]) {
      expect(parse(bad)).toBeNull();
    }
  });

  it('field IDs are customfield_<digits> or a system field ID', () => {
    for (const ok of ['customfield_10042', 'status', 'priority', 'issuetype', 'fixVersions']) {
      expect(parseFieldId(ok)).toBe(ok);
    }
    for (const bad of ['customfield_', 'customfield_abc', 'Team', 'my field', '10042', '']) {
      expect(parseFieldId(bad)).toBeNull();
    }
  });

  it('account and app IDs accept their shapes and reject spaces', () => {
    expect(parseAccountId('557058:f58131cb-b67d-43c7-b30d-6b58d40bd077')).not.toBeNull();
    expect(parseAccountId('Jane Doe')).toBeNull();
    expect(parseRunId('0f8fad5b-d9cb-469f-a165-70867728950e')).not.toBeNull();
    expect(parseProcedureId('42')).not.toBeNull();
    expect(parseRunId('a b')).toBeNull();
  });
});

describe('ActivityId', () => {
  const statusId = '10001' as StatusId;
  const teamField = 'customfield_10050' as FieldId;

  it('is built from a status ID or a field value ID', () => {
    expect(activityFromStatus(statusId)).toBe('status:10001');
    expect(activityFromField(teamField, '10300')).toBe('field:customfield_10050:10300');
    expect(activityFromField(teamField, '0f8fad5b-d9cb-469f-a165-70867728950e')).toBe(
      'field:customfield_10050:0f8fad5b-d9cb-469f-a165-70867728950e',
    );
  });

  it('refuses a field value that is a name, not an ID', () => {
    expect(activityFromField(teamField, 'Refunds Team')).toBeNull();
    expect(activityFromField(teamField, 'finance')).toBeNull();
  });

  it('round-trips through parseActivityId', () => {
    for (const id of [activityFromStatus(statusId), activityFromField(teamField, '10300')]) {
      expect(parseActivityId(id)).toBe(id);
    }
  });

  it('a status name passed where an ActivityId is expected fails to parse', () => {
    for (const bad of ['Done', 'In Progress', 'status:Done', 'status:In Progress', 'Waiting for customer']) {
      expect(parseActivityId(bad)).toBeNull();
    }
  });

  it('rejects malformed shapes', () => {
    for (const bad of ['', 'status:', 'status:1:2', 'field:customfield_1', 'field:Team:10300', 'field:status:Done', 'issue:1', 42]) {
      expect(parseActivityId(bad)).toBeNull();
    }
  });
});
