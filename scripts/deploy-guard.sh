#!/usr/bin/env bash
# Production deploy guards for .github/workflows/deploy.yml (ADR-0016, ADR-0009). Each check is its
# own workflow step, so a refusal names the guard that stopped it. Runs locally for testing:
#   DEPLOY_FREEZE=on ./scripts/deploy-guard.sh freeze                       -> exit 1
#   ACTOR=x OWNER=y CONFIRM=abc1234 SHA=abc1234… REF=refs/heads/main ./scripts/deploy-guard.sh approval
set -euo pipefail

freeze() {
  if [ "${DEPLOY_FREEZE:-}" = "on" ]; then
    echo "::error title=Production is frozen::DEPLOY_FREEZE is 'on': production deploys are frozen for judging (ADR-0009). Nothing was deployed. Only the owner may lift the freeze."
    exit 1
  fi
  echo "freeze guard: DEPLOY_FREEZE='${DEPLOY_FREEZE:-}' (not on), continuing"
}

# Fallback for a private repo whose plan has no required reviewers on environments: the run must be
# started by the owner, from main, with `confirm` equal to the short SHA being deployed.
approval() {
  local short="${SHA:0:7}"
  if [ "${REF:-}" != "refs/heads/main" ]; then
    echo "::error title=Refused::production deploys only from main (got '${REF:-}')."; exit 1
  fi
  if [ -z "${ACTOR:-}" ] || [ "${ACTOR}" != "${OWNER:-}" ]; then
    echo "::error title=Refused::only the repository owner may deploy production (actor '${ACTOR:-}')."; exit 1
  fi
  if [ -z "$short" ] || [ "${CONFIRM:-}" != "$short" ]; then
    echo "::error title=Refused::the 'confirm' input must equal the short SHA being deployed ($short)."; exit 1
  fi
  echo "owner approval: ${ACTOR} confirmed ${short} on main"
}

case "${1:-}" in
  freeze) freeze ;;
  approval) approval ;;
  *) echo "usage: $0 freeze|approval" >&2; exit 2 ;;
esac
