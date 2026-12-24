#!/usr/bin/env bash
# phax security-audit orchestrator.
# Runs every check under scripts/security/, aggregates findings into a single
# JSONL + Markdown report, and fails closed: a check that crashes is a high finding.
#
# Usage:
#   scripts/security/run-audit.sh [check ...]
#     (no args)   run all checks: deps, secrets, code, release
#     deps        dependency & supply-chain (pnpm audit, SBOM)
#     secrets     secret/credential scan (gitleaks or fallback)
#     code        static source scan (injection, boundaries)
#     release     release/distribution & CI hardening
#
# Env:
#   AUDIT_OUT_DIR   report directory (default dist/security-audit); emptied first,
#                   so /, $HOME, the repository root and their ancestors are refused
#   FAIL_ON=high|med|none   exit-code gate (default high)
#
# Exit codes:
#   0  no finding at or above FAIL_ON
#   1  a finding at or above FAIL_ON
#   2  usage error: an unknown check name or an unsafe AUDIT_OUT_DIR; nothing
#      was run or deleted
# A check's own exit of 0, 1 or 2 means clean, med or high. An exit of 1 needs
# a med or high finding from that check, and an exit of 2 a high one; without
# it, and for any other exit, the audit records a high finding.
set -uo pipefail
SEC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OUT_DIR_EMPTY=0
[[ -n "${AUDIT_OUT_DIR+x}" && -z "$AUDIT_OUT_DIR" ]] && OUT_DIR_EMPTY=1
source "$SEC_DIR/lib.sh"

: "${FAIL_ON:=high}"

ALL_CHECKS=(deps secrets code release)
CHECKS=("$@")
[[ ${#CHECKS[@]} -eq 0 ]] && CHECKS=("${ALL_CHECKS[@]}")

# bash 3.2 (macOS default) has no associative arrays — use a lookup function.
script_for() {
  case "$1" in
    deps)    echo "deps-audit.sh";;
    secrets) echo "secrets-scan.sh";;
    code)    echo "code-scan.sh";;
    release) echo "release-audit.sh";;
    *)       echo "";;
  esac
}

# Every requested name is checked before anything runs.
for c in "${CHECKS[@]}"; do
  if [[ -z "$(script_for "$c")" ]]; then
    log "unknown check: $c (valid: ${ALL_CHECKS[*]})"
    exit 2
  fi
done

# The output directory is emptied, so refuse one that could be something else.
# It is compared as an absolute physical path, so `.`, `..`, `$REPO_ROOT/.` and
# a symlink resolve to the folder they name. `/`, the repository root, $HOME and
# every ancestor of the repository root or of $HOME are refused.
refuse_out_dir() {
  log "refusing to clear unsafe AUDIT_OUT_DIR: '${AUDIT_OUT_DIR}'${1:+ ($1)}"
  exit 2
}
# Whether $1 is $2 or an ancestor of $2; both are absolute physical paths.
is_self_or_ancestor() { [[ "$1" == "/" || "$2" == "$1" || "$2" == "$1"/* ]]; }
if (( OUT_DIR_EMPTY == 1 )) || [[ -z "$AUDIT_OUT_DIR" ]]; then refuse_out_dir; fi
mkdir -p -- "$AUDIT_OUT_DIR" || refuse_out_dir "cannot create it"
out_abs="$(CDPATH= cd -- "$AUDIT_OUT_DIR" && pwd -P)" || refuse_out_dir "cannot resolve it"
repo_abs="$(CDPATH= cd -- "$REPO_ROOT" && pwd -P)" || refuse_out_dir "cannot resolve the repository root"
if is_self_or_ancestor "$out_abs" "$repo_abs"; then
  refuse_out_dir "$out_abs is the repository root or one of its ancestors"
fi
if [[ -n "${HOME:-}" ]]; then
  home_abs="$(CDPATH= cd -- "$HOME" 2>/dev/null && pwd -P)" || home_abs="$HOME"
  if is_self_or_ancestor "$out_abs" "$home_abs"; then
    refuse_out_dir "$out_abs is \$HOME or one of its ancestors"
  fi
fi
AUDIT_OUT_DIR="$out_abs"
export AUDIT_OUT_DIR
find "$AUDIT_OUT_DIR" -mindepth 1 -delete
export AUDIT_JSONL="$AUDIT_OUT_DIR/findings.jsonl"
: >"$AUDIT_JSONL"

printf '%s\n' "${C_BOLD}phax security audit${C_RESET} — $(git -C "$REPO_ROOT" rev-parse --short HEAD 2>/dev/null || echo 'no-git')" >&2
info "Output: $AUDIT_OUT_DIR"

# Whether check $1 recorded a finding whose severity matches the pattern $2.
has_finding() { grep -Eq "^\{\"check\":\"$1\",\"severity\":\"($2)\"" "$AUDIT_JSONL"; }

# A check that crashes before finish_check also exits 1 (an unbound variable
# under set -u) or 2 (a syntax error), so those exits count only when the check
# recorded a finding that explains them.
for c in "${CHECKS[@]}"; do
  s="$(script_for "$c")"
  AUDIT_JSONL="$AUDIT_JSONL" bash "$SEC_DIR/$s"
  rc=$?
  case "$rc" in
    0) ;;
    1|2)
      want="high"; (( rc == 1 )) && want="med|high"
      if ! has_finding "$c" "$want"; then
        CHECK_NAME="$c" finding high "check exited ${rc} without a matching finding" \
          "$s exited with status ${rc} but recorded no finding of severity ${want//|/ or }, so it may have crashed and its result cannot be trusted."
      fi;;
    *) CHECK_NAME="$c" finding high "check exited ${rc} — treated as high" \
         "$s exited with status ${rc}, so its result cannot be trusted.";;
  esac
done

# --- aggregate report --------------------------------------------------------
# grep -c prints 0 but exits 1 when there are no matches; swallow the exit so
# the count is never doubled by a fallback.
count_sev() { local n; n=$(grep -c "\"severity\":\"$1\"" "$AUDIT_JSONL" 2>/dev/null) || true; echo "${n:-0}"; }
H=$(count_sev high); M=$(count_sev med); L=$(count_sev low); I=$(count_sev info)

report="$AUDIT_OUT_DIR/report.md"
{
  echo "# phax security audit"
  echo
  echo "- Commit: \`$(git -C "$REPO_ROOT" rev-parse HEAD 2>/dev/null || echo unknown)\`"
  echo "- Checks: ${CHECKS[*]}"
  echo "- Findings: **${H} high**, **${M} medium**, ${L} low, ${I} info"
  echo
  for sev in high med low info; do
    label=$(printf '%s' "$sev" | tr '[:lower:]' '[:upper:]')
    rows=$(grep "\"severity\":\"$sev\"" "$AUDIT_JSONL" 2>/dev/null || true)
    [[ -z "$rows" ]] && continue
    echo "## ${label}"
    echo
    while IFS= read -r line; do
      chk=$(printf '%s' "$line" | sed -n 's/.*"check":"\([^"]*\)".*/\1/p')
      ttl=$(printf '%s' "$line" | sed -n 's/.*"title":"\([^"]*\)".*/\1/p')
      det=$(printf '%s' "$line" | sed -n 's/.*"detail":"\([^"]*\)".*/\1/p')
      echo "- **[${chk}]** ${ttl}"
      [[ -n "$det" ]] && echo "  - ${det}"
    done <<<"$rows"
    echo
  done
} >"$report"

head1 "Summary"
printf '%s%s high%s, %s%s medium%s, %s low, %s info\n' \
  "$C_RED" "$H" "$C_RESET" "$C_YELLOW" "$M" "$C_RESET" "$L" "$I" >&2
info "Markdown report: $report"
info "Raw findings:    $AUDIT_JSONL"

case "$FAIL_ON" in
  none) exit 0;;
  med)  (( H > 0 || M > 0 )) && exit 1 || exit 0;;
  *)    (( H > 0 )) && exit 1 || exit 0;;
esac
