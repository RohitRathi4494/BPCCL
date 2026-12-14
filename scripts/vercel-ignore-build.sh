#!/usr/bin/env bash
#
# Vercel "Ignored Build Step" guard.
#
# Vercel runs this command before building. Its EXIT CODE decides what happens:
#   exit 0  -> SKIP the build (no deployment is created)
#   exit 1  -> PROCEED with the build (any non-zero code builds)
#
# This script skips the build when a push touched ONLY documentation — any
# *.md file, or anything under a docs/ directory — so doc-only commits (of
# which this repo has many) don't spend build minutes or create deployments.
#
# HOW TO ENABLE (one-time, in the Vercel dashboard — this file alone does
# nothing until it's wired up):
#   Project -> Settings -> Git -> "Ignored Build Step" -> "Run my own command"
#   Command:  bash scripts/vercel-ignore-build.sh
#
set -uo pipefail

# Vercel injects the previous and current commit SHAs for the deployment.
BASE="${VERCEL_GIT_PREVIOUS_SHA:-}"
HEAD_SHA="${VERCEL_GIT_COMMIT_SHA:-HEAD}"

# No known previous commit (first deploy, or a shallow/again-cloned repo):
# build, to be safe — we never want to accidentally skip a real deploy.
if [ -z "$BASE" ]; then
  echo "No previous SHA available — proceeding with build."
  exit 1
fi

CHANGED="$(git diff --name-only "$BASE" "$HEAD_SHA" 2>/dev/null || true)"

# If we couldn't diff (e.g. BASE not in the shallow clone) we get an empty list;
# proceed with the build rather than risk skipping a code change.
if [ -z "$CHANGED" ]; then
  echo "Could not determine changed files — proceeding with build."
  exit 1
fi

# Any changed path that is NOT a Markdown file and NOT under docs/.
NON_DOCS="$(printf '%s\n' "$CHANGED" | grep -vE '(\.md$|^docs/)' || true)"

if [ -z "$NON_DOCS" ]; then
  echo "Only documentation changed — skipping build:"
  printf '%s\n' "$CHANGED"
  exit 0
fi

echo "Non-doc changes present — proceeding with build:"
printf '%s\n' "$NON_DOCS"
exit 1
