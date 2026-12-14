import { isRecord } from '../../adapters/jira/http';
import { readPanelIssue } from '../../adapters/jira/panelIssue';
import { getProcedureSettings } from '../../adapters/kvs/store';
import { appendAgentRead } from '../../adapters/sql/audit';
import { findProcedureByType } from '../../adapters/sql/procedure';
import { getCurrent } from '../../adapters/sql/versions';
import { buildCase } from '../../domain/history';
import type { AccountId } from '../../domain/ids';
import { caseCheck, JSON_NOTICE, renderProcedure, toCaseText, type CaseCheck } from '../../domain/render/procedure';
import { position } from '../../domain/replay/position';
import { forgeActionDeps, namesFor, parseInput, principalOf, refuse, resolveSubject, runTool, type ActionDeps, type RefusalStatus } from '../action/get-approved-procedure';
import { attributeFieldsOf } from '../resolvers/panel';

/**
 * The MCP tool `check-case` (M2-11, ADR-0009): where one work item stands against the current approved
 * version. As the user it reads the issue (the Browse proof, M2-09's resolver) and its status changelog
 * (M2-12's panel read), replays it with `position()` (`src/domain/replay/position.ts`, the one replay)
 * and names the steps with the one renderer. **Read-only**: only GETs; it never transitions or edits.
 * Shares M2-09's core: `paused`, `not_found`, and an `agent_read` row with `surface = mcp` and the issue.
 */

export const TOOL = 'check-case';

export type CaseResult =
  | { readonly status: 'ok'; readonly text: string; readonly case: CaseCheck & { readonly kind: 'trodden.case-check'; readonly notice: string } }
  | { readonly status: RefusalStatus; readonly text: string };

/** The tool core for `accountId`. Input: `issueKey` only. */
export async function checkCase(payload: unknown, accountId: AccountId | null, deps: ActionDeps): Promise<CaseResult> {
  const input = parseInput(isRecord(payload) ? { issueKey: payload.issueKey } : null);
  if (input?.kind !== 'issue') return refuse('invalid_input');
  if (await deps.isPaused()) return refuse('paused');
  if (accountId === null) return refuse('not_found');
  const subject = await resolveSubject(input, deps);
  if (subject?.issueId === undefined) return refuse('not_found');
  const procedureId = await findProcedureByType(subject.projectId, subject.issueTypeId, deps.sql);
  const version = procedureId === null ? null : await getCurrent(procedureId, deps.sql);
  if (procedureId === null || version === null) return refuse('none');
  const issue = await readPanelIssue(deps.jira, subject.issueId, attributeFieldsOf(version.steps));
  if (issue === null) return refuse('not_found');
  const kase = buildCase({ issueId: subject.issueId, projectId: issue.projectId, issueTypeId: issue.issueTypeId, resolvedAt: 0, attributes: issue.attributes, changes: issue.changes, teamFieldId: null });
  const pos = position(version.steps, kase.events, issue.attributes);
  const { showNames } = await getProcedureSettings(procedureId, deps.store);
  const model = renderProcedure(version, await namesFor(version, subject, showNames, deps), { showNames });
  const check = caseCheck(version.steps, model, pos, input.issueKey);
  await appendAgentRead({ surface: 'mcp', accountId, procedureId, versionN: version.n, issueId: subject.issueId }, { ...deps.sql, now: deps.now });
  return { status: 'ok', text: toCaseText(model, check), case: { kind: 'trodden.case-check', notice: JSON_NOTICE, ...check } };
}

export function runCheckCase(payload: unknown, context: unknown, deps: ActionDeps): Promise<CaseResult> {
  return runTool(() => checkCase(payload, principalOf(context), deps), { surface: 'mcp', tool: TOOL, versionOf: (r) => (r.status === 'ok' ? r.case.versionN : undefined) }, deps);
}

/** The Forge function (`manifest.yml`: function `check-case-fn`). */
export const handler = (payload: unknown, context: unknown): Promise<CaseResult> => runCheckCase(payload, context, forgeActionDeps());
