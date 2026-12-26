const { execFileSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { dirsUpToRepoRoot, loadConfig } = require('./lib/config.cjs');
const { gitSubcommand, toSegments, withoutPrefix } = require('./lib/shell.cjs');

// PreToolUse (Bash, PowerShell, Skill): denies the first `git commit` of a code change that the `dod`
// gate has not seen in this session, and tells Claude to run it. The same commit passes when repeated,
// so the hook is a reminder that can't be missed, not a lock: the user can still say "just commit".
// Starting the `dod` skill marks the changed files as seen, by content, so several commits split out
// of one reviewed change all pass, and an edit made afterwards is asked about once more.
//
// Silent outside git, without a package.json, during a merge, and when only docs or data change.
// Any failure lets the commit through. Turn it off with `hooks.dodBeforeCommit: false` in
// .claude/frontend-harness.json or FRONTEND_HARNESS_DOD_BEFORE_COMMIT=0.

const CODE = /\.(?:[cm]?[jt]sx?|vue|svelte|astro|css|scss|sass|less|html)$/i;

const REASON =
  'Not committed: this change has not been through the Definition-of-Done gate in this session. ' +
  'Run the `frontend-harness:dod` skill now, report its verdict, and commit only if it is clean. ' +
  'Repeat the same commit without running it only if the user asked to skip the gate, or if it already ' +
  'ran and the edits made since then have been re-reviewed.';

const git = (cwd, ...args) =>
  execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    maxBuffer: 64 * 1024 * 1024,
  });

const names = (output) => output.split('\0').filter(Boolean);

/** Changed code files as absolute path -> content hash. `stagedOnly` leaves out what isn't in the index. */
function changedCode(cwd, stagedOnly) {
  const root = git(cwd, 'rev-parse', '--show-toplevel').trim();
  const files = names(git(root, 'diff', '--cached', '--name-only', '-z'));
  if (!stagedOnly) {
    files.push(...names(git(root, 'diff', '--name-only', '-z')));
    files.push(...names(git(root, 'ls-files', '--others', '--exclude-standard', '-z')));
  }
  const changed = {};
  for (const file of new Set(files.filter((f) => CODE.test(f)))) {
    const full = path.join(root, file);
    changed[full] = fs.existsSync(full)
      ? crypto.createHash('sha256').update(fs.readFileSync(full)).digest('hex')
      : 'deleted';
  }
  return changed;
}

/** The directory of the first `git commit` in the command, and whether it takes only the index. */
function findCommit(command, cwd) {
  let dir = cwd;
  let stages = false;
  for (const raw of toSegments(command)) {
    const tokens = withoutPrefix(raw);
    if (tokens[0] === 'cd' && tokens[1]) dir = path.resolve(dir, tokens[1]);
    if (path.basename(tokens[0] || '').replace(/\.exe$/i, '') !== 'git') continue;
    const sub = gitSubcommand(tokens);
    if (/^(add|stage|rm|mv)$/.test(sub.name)) stages = true;
    if (sub.name !== 'commit') continue;
    const args = tokens.slice(sub.argsFrom);
    if (args.includes('--dry-run')) continue;
    const all = args.some((a) => a === '--all' || /^-[b-zA-Z]*a/.test(a));
    return { dir: path.resolve(dir, sub.dir), stagedOnly: !stages && !all };
  }
  return null;
}

function stateFile(sessionId) {
  const id = crypto.createHash('sha256').update(String(sessionId)).digest('hex').slice(0, 32);
  return path.join(os.tmpdir(), `frontend-harness-dod-${id}.json`);
}

function readSeen(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return {};
  }
}

function run(payload) {
  const { tool_name: tool, tool_input: args = {}, session_id: sessionId } = payload;
  if (!sessionId) return;
  const cwd = payload.cwd || process.cwd();
  const isGate = tool === 'Skill' && /^(?:frontend-harness:)?dod$/.test(args.skill || '');
  const commit = typeof args.command === 'string' ? findCommit(args.command, cwd) : null;
  if (!isGate && !commit) return;
  if (!loadConfig().config.hooks.dodBeforeCommit) return;

  const dir = commit ? commit.dir : cwd;
  let changed = changedCode(dir, commit ? commit.stagedOnly : false);
  // Nothing staged: the paths are named in the command itself, or git refuses the commit anyway.
  if (commit && commit.stagedOnly && !git(dir, 'diff', '--cached', '--name-only').trim())
    changed = changedCode(dir, false);

  const file = stateFile(sessionId);
  const seen = readSeen(file);
  const isNew = Object.entries(changed).some(([name, hash]) => seen[name] !== hash);
  if (!isNew) return;
  if (commit) {
    if (!dirsUpToRepoRoot(dir).some((d) => fs.existsSync(path.join(d, 'package.json')))) return;
    if (fs.existsSync(path.resolve(dir, git(dir, 'rev-parse', '--git-path', 'MERGE_HEAD').trim()))) return;
  }
  // Written before the denial: if it can't be saved, the commit must pass, or it would be denied forever.
  fs.writeFileSync(file, JSON.stringify({ ...seen, ...changed }), { mode: 0o600 });
  if (!commit) return;
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason: REASON,
      },
    }),
  );
}

let input = '';
process.stdin.on('data', (chunk) => (input += chunk));
process.stdin.on('end', () => {
  try {
    run(JSON.parse(input));
  } catch {
    // Not a repository, no git, an unreadable file: never stand in the way of a commit.
  }
});
