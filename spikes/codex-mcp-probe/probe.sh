#!/bin/sh
# Codex MCP probe. A person reruns it, outside any phase, whenever the supported
# codex-cli moves. It reads only what it creates in a scratch directory: never
# ~/.codex, auth.json or a credential. OPENAI_API_KEY and CODEX_API_KEY are
# unset below. Last run: codex-cli 0.172.0, 2026-12-08.
#
# Expected: steps 1-4 reproduce evidence 1-4 of the run-state-truth spec (the
# `-c mcp_servers={}` override does not stop servers; a trusted worktree's
# .codex/config.toml loads). Evidence 5 and 6: `--ignore-user-config` starts no
# server, and with one `-c mcp_servers.<name>` it starts exactly that server.
# The last check: `codex exec resume` accepts `--ignore-user-config`.
unset OPENAI_API_KEY CODEX_API_KEY

P=$(mktemp -d) && export CODEX_HOME="$P/codex-home" && mkdir -p "$CODEX_HOME"
codex --version
cat > "$P/fake-mcp.sh" <<'EOF'
#!/bin/sh
echo "started $1" >> "$MARK"
exit 0
EOF
chmod +x "$P/fake-mcp.sh"
cat > "$CODEX_HOME/config.toml" <<EOF
[mcp_servers.fake_user]
command = "$P/fake-mcp.sh"
args = ["user"]
env = { MARK = "$P/marker" }
EOF
# 1. resolution: the override empties the table
codex mcp list
codex -c 'mcp_servers={}' mcp list
# 2. spawn (no credential exists in CODEX_HOME)
git init -q "$P/repo" && git -C "$P/repo" commit -q --allow-empty -m init
(cd "$P/repo" && codex exec 'say ok'); cat "$P/marker"; rm -f "$P/marker"
(cd "$P/repo" && codex exec -c 'mcp_servers={}' 'say ok'); cat "$P/marker"; rm -f "$P/marker"
# 3. one chosen server by override
S="$P/fake-mcp.sh"
codex -c "mcp_servers={fake_allowed={command='$S',args=['allowed']}}" mcp list
# 4. a worktree's .codex/config.toml when the main repository is trusted
cat >> "$CODEX_HOME/config.toml" <<EOF
[projects."$P/repo"]
trust_level = "trusted"
EOF
git -C "$P/repo" worktree add -q "$P/wt" -b probe && mkdir "$P/wt/.codex"
cat > "$P/wt/.codex/config.toml" <<EOF
[mcp_servers.fake_worktree]
command = "$P/fake-mcp.sh"
args = ["worktree"]
env = { MARK = "$P/marker" }
EOF
(cd "$P/wt" && codex mcp list)
(cd "$P/wt" && codex -c 'mcp_servers={}' mcp list)
(cd "$P/wt" && codex exec -c 'mcp_servers={}' 'say ok'); cat "$P/marker"
rm -f "$P/marker"

# 5. --ignore-user-config starts no server: no marker, in the repository and in
#    the trusted worktree, also with -c 'mcp_servers={}'
(cd "$P/repo" && codex exec --ignore-user-config 'say ok'); ls "$P/marker" 2>&1
(cd "$P/wt" && codex exec --ignore-user-config 'say ok'); ls "$P/marker" 2>&1
(cd "$P/wt" && codex exec --ignore-user-config -c 'mcp_servers={}' 'say ok'); ls "$P/marker" 2>&1
rm -f "$P/marker"

# 6. --ignore-user-config plus one -c server starts exactly that server
#    (expected marker: "started allowed" and nothing else)
(cd "$P/wt" && codex exec --ignore-user-config \
  -c "mcp_servers.fake_allowed={command='$S',args=['allowed'],env={MARK='$P/marker'}}" 'say ok')
cat "$P/marker"
rm -f "$P/marker"

# 7. codex exec resume accepts --ignore-user-config (argument acceptance only:
#    a refusal of the flag as an unknown argument is the failure)
(cd "$P/wt" && codex exec resume --ignore-user-config --last 'say ok')
echo "exit: $?"
