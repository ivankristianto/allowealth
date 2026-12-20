#!/usr/bin/env bash

finish() {
  printf '%s\n' "$2"
  exit "$1"
}

fail() {
  echo "$1" >&2
  if [[ "$mode" == --start ]]; then
    finish 0 'Session baseline unavailable. Stop will check without it.'
  fi
  printf '%s\n' "$((failures + 1))" > "$state/failures" ||
    finish 2 'Session checks failed and could not save the retry count.'
  finish 2 'Session checks failed.'
}

umask 077
mode=${1:-}
session=$(node -e '
  const input = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
  if (typeof input.session_id !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(input.session_id)) process.exit(1);
  process.stdout.write(input.session_id);
') || finish 2 'Session checks could not read the session ID.'

state="/tmp/allowealth-stop-$UID-$session"
if ! mkdir -- "$state" 2>/dev/null; then
  [[ -d "$state" && ! -L "$state" && -O "$state" ]] &&
    chmod 700 "$state" || finish 2 'Session checks could not open private state.'
fi

failures=0
if [[ -f "$state/failures" ]]; then
  read -r failures < "$state/failures"
  [[ "$failures" =~ ^[0-3]$ ]] || failures=0
fi
if [[ "$mode" != --start ]] && ((failures == 3)); then
  rm -f -- "$state/failures"
  echo 'Session checks gave up after three consecutive failures.' >&2
  finish 0 'Session checks gave up after three consecutive failures.'
fi

cd -- "${CLAUDE_PROJECT_DIR:-.}" || fail 'Session checks could not open the project.'
head=$(git rev-parse --verify HEAD) || fail 'Session checks could not read HEAD.'

if [[ "$mode" == --start ]]; then
  # Resumes and compaction must retain the original baseline.
  if [[ ! -f "$state/head" ]]; then
    printf '%s\n' "$head" > "$state/head" || fail 'Session checks could not save HEAD.'
  fi
  exit 0
fi

changes=$(git status --porcelain --untracked-files=normal) ||
  fail 'Session checks could not read the worktree.'
if [[ -f "$state/head" && "$(< "$state/head")" == "$head" && -z "$changes" ]]; then
  rm -f -- "$state/failures"
  finish 0 'Session checks skipped. No worktree or session commit changes.'
fi

log="$state/check.log"
: > "$log" || fail 'Session checks could not open the private log.'
if bash scripts/check.sh > "$log" 2>&1; then
  cat -- "$log" >&2
  rm -f -- "$state/failures"
  finish 0 'Session checks passed.'
fi
cat -- "$log" >&2
fail "Session checks failed. See $log."
