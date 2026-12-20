#!/usr/bin/env bash

finish() {
  printf '%s\n' "$2"
  exit "$1"
}

umask 077
cd -- "${CLAUDE_PROJECT_DIR:-.}" || finish 2 'Session checks could not open the project.'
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
head=$(git rev-parse HEAD) || finish 2 'Session checks could not read HEAD.'

if [[ ${1:-} == --start ]]; then
  # Resumes and compaction must retain the original baseline.
  if [[ ! -f "$state/head" ]]; then
    printf '%s\n' "$head" > "$state/head" || finish 2 'Session checks could not save HEAD.'
  fi
  exit 0
fi

changes=$(git status --porcelain --untracked-files=normal) ||
  finish 2 'Session checks could not read the worktree.'
if [[ -f "$state/head" && "$(< "$state/head")" == "$head" && -z "$changes" ]]; then
  rm -f -- "$state/failures"
  finish 0 'Session checks skipped. No worktree or session commit changes.'
fi

failures=0
if [[ -f "$state/failures" ]]; then
  read -r failures < "$state/failures"
  [[ "$failures" =~ ^[0-3]$ ]] || failures=0
fi
if ((failures == 3)); then
  rm -f -- "$state/failures"
  echo "Session checks gave up after three consecutive failures. See $state/check.log." >&2
  finish 0 'Session checks gave up after three consecutive failures.'
fi

log="$state/check.log"
if ! : > "$log"; then
  finish 2 'Session checks could not open the private log.'
fi
if bash scripts/check.sh > "$log" 2>&1; then
  cat -- "$log" >&2
  rm -f -- "$state/failures"
  finish 0 'Session checks passed.'
fi
cat -- "$log" >&2
printf '%s\n' "$((failures + 1))" > "$state/failures" ||
  finish 2 'Session checks failed and could not save the retry count.'
echo "Session checks failed. See $log." >&2
finish 2 'Session checks failed.'
