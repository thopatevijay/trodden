/**
 * The sample SOP (M3-01, storyboard 1:00): the fictional refund team's written procedure, in English,
 * written against M2-04's ground truth so that, once every proposal is confirmed, it shows exactly:
 * - 2 practised, not written: "Check order and amount" and "Legal check" (the team does both; the SOP
 *   says neither);
 * - 1 written, never practised: a finance manager's sign-off on refunds under 100 → 0 of 31 (Finance
 *   approval only ever happens over 500);
 * - the other sentences agree: logging the request (50 of 50), Finance approval over 500 (9 of 50),
 *   issuing the refund (50 of 50) and closing the request (50 of 50).
 * Amounts are plain numbers: the currency lives on the field (ADR-0018). No people, teams only.
 */
export const REFUND_SOP = [
  '1. Log every refund request as soon as it arrives.',
  '2. Refunds over 500 need approval from the Finance approvals team.',
  '3. A finance manager signs off every refund under 100 before it is paid.',
  '4. Issue the refund to the original payment method.',
  '5. Close the request once the refund is sent.',
].join('\n');

/** The expected outcome, for tests and the judges' guide (M3-GATE, M4-01). */
export const REFUND_SOP_EXPECTED = {
  sentences: 5,
  practisedNotWritten: ['check', 'legalCheck'],
  writtenNeverPractised: { sentence: 2, n: 31 },
  agrees: 4,
} as const;
