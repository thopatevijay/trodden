import { graph, type types } from '@forge/teamwork-graph';
import type { Principal } from '../../domain/delivery/principals';
import type { TwgDocument } from '../../domain/delivery/twg-document';

/**
 * Teamwork Graph writes (ADR-0025, M0-06 findings). One `atlassian:document` per procedure, upserted
 * by `externalId` with a higher `updateSequenceNumber`, and deleted by `externalId` (idempotent). The
 * SDK **returns** errors rather than throwing (`{ success: false, originalError: { status,
 * responseBody: { message } } }`, recorded in `fixtures/teamwork-graph/G8-*`); a missing or unknown
 * connection becomes `not_connected`, never an exception. Every call has a timeout: the recorded
 * "Connection not found" took 7.6 s.
 */

export const OBJECT_TYPE = 'atlassian:document';
export const GRAPH_TIMEOUT_MS = 15_000;
/** Seconds to wait before retrying a 429 or 5xx when the SDK gives no Retry-After. */
export const GRAPH_RETRY_SEC = 30;

/** The two SDK calls Trodden makes; tests replay the recorded responses. */
export interface GraphApi {
  setObjects(req: types.SetObjectsRequest): Promise<unknown>;
  deleteObjectsByExternalId(req: types.DeleteObjectsByExternalIdRequest): Promise<unknown>;
}

export const forgeGraph: GraphApi = {
  setObjects: (req) => graph.setObjects(req),
  deleteObjectsByExternalId: (req) => graph.deleteObjectsByExternalId(req),
};

export type GraphOutcome =
  | { readonly kind: 'ok' }
  | { readonly kind: 'not_connected' }
  | { readonly kind: 'retry'; readonly retryAfterSec: number; readonly code: string }
  | { readonly kind: 'failed'; readonly code: string };

/** The connection errors M0-06 recorded (G8): no connection ID, or an unknown or disconnected one. */
const NOT_CONNECTED = /ConnectionId is required|Connection not found/i;

const rec = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {});

/** What an SDK response means for the publication. */
export function classify(response: unknown): GraphOutcome {
  const r = rec(response);
  if (r.success === true) {
    const rejected = rec(r.results).rejected;
    return Array.isArray(rejected) && rejected.length > 0 ? { kind: 'failed', code: 'twg_rejected' } : { kind: 'ok' };
  }
  const err = rec(r.originalError);
  const status = typeof err.status === 'number' ? err.status : null;
  const body = rec(err.responseBody).message;
  const message = `${typeof body === 'string' ? body : ''} ${typeof r.error === 'string' ? r.error : ''}`;
  if (status === 400 && NOT_CONNECTED.test(message)) return { kind: 'not_connected' };
  if (status === 429 || (status !== null && status >= 500)) return { kind: 'retry', retryAfterSec: GRAPH_RETRY_SEC, code: `twg_${status}` };
  return { kind: 'failed', code: status === null ? 'twg_error' : `twg_${status}` };
}

class Timeout extends Error {}

/** Runs one SDK call with a timeout. A timeout is retried: an upsert or delete is safe to repeat. */
async function call(fn: () => Promise<unknown>, timeoutMs: number): Promise<GraphOutcome> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Timeout()), timeoutMs);
  });
  try {
    return classify(await Promise.race([fn(), timeout]));
  } catch (err: unknown) {
    return err instanceof Timeout ? { kind: 'retry', retryAfterSec: GRAPH_RETRY_SEC, code: 'twg_timeout' } : { kind: 'failed', code: 'twg_error' };
  } finally {
    clearTimeout(timer);
  }
}

export interface DocumentMeta {
  /** A link back to the project on the site. */
  readonly url: string;
  /** Strictly higher than any earlier write of this object (M0-06 G2: a lower one is ignored). */
  readonly sequence: number;
  /** ISO time of the version's approval (the object's `createdAt`). */
  readonly createdAt: string;
  /** ISO time of this write. */
  readonly updatedAt: string;
}

/** The SDK object for one document: `USER` principals only (ADR-0025 amended). */
export function documentObject(doc: TwgDocument, principals: readonly Principal[], meta: DocumentMeta): types.DocumentObject {
  return {
    schemaVersion: '1.0',
    id: doc.externalId,
    updateSequenceNumber: meta.sequence,
    displayName: doc.displayName,
    description: doc.description,
    url: meta.url,
    createdAt: meta.createdAt,
    lastUpdatedAt: meta.updatedAt,
    permissions: { accessControls: [{ principals: principals.map((p) => ({ type: p.type, atlassianAccountId: p.atlassianAccountId })) }] },
    [OBJECT_TYPE]: {
      type: { category: 'DOCUMENT', mimeType: 'text/markdown' },
      content: { mimeType: 'text/markdown', text: doc.text },
    },
  };
}

/** Upserts the document. No stored connection is `not_connected` without a call. */
export function upsertDocument(api: GraphApi, connectionId: string | null, doc: TwgDocument, principals: readonly Principal[], meta: DocumentMeta, timeoutMs = GRAPH_TIMEOUT_MS): Promise<GraphOutcome> {
  if (connectionId === null) return Promise.resolve({ kind: 'not_connected' });
  return call(() => api.setObjects({ objects: [documentObject(doc, principals, meta)], connectionId }), timeoutMs);
}

/** Deletes the document (a retired procedure). Unknown IDs succeed (M0-06 G7). */
export function deleteDocument(api: GraphApi, connectionId: string | null, externalId: string, timeoutMs = GRAPH_TIMEOUT_MS): Promise<GraphOutcome> {
  if (connectionId === null) return Promise.resolve({ kind: 'not_connected' });
  return call(() => api.deleteObjectsByExternalId({ objectType: OBJECT_TYPE, externalIds: [externalId], connectionId }), timeoutMs);
}
