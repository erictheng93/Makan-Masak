#!/usr/bin/env bash
#
#   scripts/ci-tree-verified.sh <before> <sha>
#
# Prints "true" when the push before..sha is a merge commit whose exact tree
# already passed test.yml on its pull request, so test.yml can skip the suites.
# Anything unproven, a failed API call included, prints "false".

set -euo pipefail

before="$1"
sha="$2"

verified() {
  local head runs
  head="$(git rev-parse --verify --quiet "${sha}^2")" || return 1
  # A PR run tests its head merged into the main of that moment. That equals
  # the head's own tree only if the head already contained everything on main.
  git merge-base --is-ancestor "$before" "$head" 2>/dev/null || return 1
  git diff --quiet "$sha" "$head" || return 1
  runs="$(timeout 15s gh api \
    "repos/$GITHUB_REPOSITORY/actions/workflows/test.yml/runs?event=pull_request&head_sha=$head&status=success&per_page=1" \
    --jq .total_count)" || return 1
  [[ "$runs" =~ ^[1-9][0-9]*$ ]]
}

if verified; then echo true; else echo false; fi
