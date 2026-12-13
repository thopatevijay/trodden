import { parseAccountId, parseIssueId, parseIssueTypeId, parseProjectId, type AccountId, type IssueId, type IssueTypeId, type ProjectId } from '../domain/ids';

/**
 * IDs a resolver may trust (ADR-0011, STRIDE "spoofing"): read only from the Forge-signed
 * `req.context`, never from the client-controlled payload. There is deliberately no function that
 * reads an ID from a payload.
 */
export interface ContextIds {
  readonly accountId: AccountId | null;
  readonly projectId?: ProjectId;
  readonly issueId?: IssueId;
  readonly issueTypeId?: IssueTypeId;
}

/** The part of a Forge resolver request this module reads. */
export interface ResolverRequest {
  readonly payload?: unknown;
  readonly context?: {
    readonly accountId?: unknown;
    readonly extension?: {
      readonly project?: { readonly id?: unknown };
      /** `jira:issuePanel` carries the work type as `issue.typeId`. */
      readonly issue?: { readonly id?: unknown; readonly typeId?: unknown };
      readonly issueType?: { readonly id?: unknown };
    };
  };
}

/** The trusted IDs of a request; an ID with the wrong shape is treated as absent. */
export function contextIds(req: ResolverRequest): ContextIds {
  const ctx = req.context;
  const ext = ctx?.extension;
  const projectId = parseProjectId(ext?.project?.id);
  const issueId = parseIssueId(ext?.issue?.id);
  const issueTypeId = parseIssueTypeId(ext?.issueType?.id) ?? parseIssueTypeId(ext?.issue?.typeId);
  return {
    accountId: parseAccountId(ctx?.accountId),
    ...(projectId === null ? {} : { projectId }),
    ...(issueId === null ? {} : { issueId }),
    ...(issueTypeId === null ? {} : { issueTypeId }),
  };
}
