/**
 * Pure modules shared with the server (M3-01), imported directly so the UI and the server can never
 * disagree: the sentence splitter and its caps (the counters and the over-cap error), and the sample
 * SOP text ("Use the sample SOP"). The server stays authoritative and rejects over-cap text itself.
 */
export { SOP_MAX_CHARS, SOP_MAX_SENTENCES, splitSop } from '../../../../../../src/domain/sop/sentences';
export { REFUND_SOP } from '../../../../../../src/domain/sample/refund-sop';
