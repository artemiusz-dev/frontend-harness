const { execFileSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { dirsUpToRepoRoot, loadConfig } = require('./lib/config.cjs');
const { gitSubcommand, toSegments, withoutPrefix } = require('./lib/shell.cjs');

// PreToolUse and PostToolUse (Bash, PowerShell): denies a `git push` or `gh pr create` that carries code until
// the `dod` gate has run and recorded its verdict. Commits are not held: the gate is for work about to leave
// the machine. (Before 1.0 it was `dod-before-commit`; the `dodBeforeCommit` key still works.)
//
// The verdict is a command of its own,
//   node <plugin>/skills/dod/scripts/dod-verdict.cjs "Ready to commit"
// and this hook takes it from the command: text Claude writes between tool calls is not logged word for word, a
// command is. It is recorded only once the command has run (PostToolUse), so a refused or failed one leaves
// nothing. A push passes if every code file it changes holds what the verdict saw, committed or not at the
// time, so committing or splitting reviewed work needs no new verdict. "Fix required" holds it. The user can
// waive the gate in their own message ("push without dod").
//
// Whether `dod` ran, and what the user said, come from the session log, whose format is internal to Claude
// Code. If it can't be read, a push with no verdict is only reminded about: denied once, then let through.
//
// Silent outside git, without a package.json, for dry runs, deletions and tags, and when only docs or data
// change. `gh pr merge` and merging on the server are not touched. Any failure lets the command through. Turn
// it off with `hooks.dodBeforePush: false` in .claude/frontend-harness.json or
// FRONTEND_HARNESS_DOD_BEFORE_COMMIT=0.

const CODE = /\.(?:[cm]?[jt]sx?|vue|svelte|astro|css|scss|sass|less|html)$/i;

const VERDICT_SCRIPT = 'dod-verdict.cjs';

const HOW =
  'The `dod` skill records its verdict by running its `scripts/dod-verdict.cjs` as a command of its own; ' +
  'push only after that. If the user wants to skip the gate, they have to order it themselves, as a ' +
  'sentence of its own such as `push without dod` or `запушь без dod`.';

const REASONS = {
  'no-run': 'the `frontend-harness:dod` skill has not run in this session. Run it now.',
  'no-verdict': 'no DoD verdict is recorded. Finish the steps of `frontend-harness:dod`; do not run it again if it ran.',
  'fix-required': 'the last DoD verdict is Fix required. Fix the findings and have the fix re-reviewed.',
  stale:
    'this carries code the last DoD verdict did not see. Have it reviewed first; recording the verdict again ' +
    'without reviewing it is wrong, unless it was reviewed and only the latest verdict command was refused or ' +
    'failed. Record it from the repository being pushed.',
  'same-command': 'record the verdict in a command of its own, then do the rest.',
  'moved-head':
    'the command moves the branch before it pushes, so what would be sent cannot be checked yet. Run the push as a ' +
    'command of its own.',
};

const REMINDER =
  'Not run: no Definition-of-Done verdict is recorded, and the session log could not be read to tell whether ' +
  'the user waived the gate. If `frontend-harness:dod` has not run on this work, run it. Then repeat the command.';

// A waiver is a whole sentence that orders it, such as "push without dod". Anything else around the words
// ("never …", "… is blocked", a question) is talk about the gate, so only these shapes count.
const ACTION =
  '(?:(?:commit|push)(?: it| this)?|(?:open|create) (?:a |the )?pr|закоммить|коммить|коммит|запушь|пушь|пушни|пуш|(?:создай|открой) (?:pr|пиар))';
const ACTIONS = `${ACTION}(?:(?:, | and | и )${ACTION})*`;
const WAIVER = new RegExp(
  `^(?:(?:ok|okay|ок|ладно)[, ]+)?(?:(?:just |please |просто |сделай )?${ACTIONS}[, ]+)?` +
    '(?:without(?: the)?|skip(?: the)?|без|пропусти) (?:dod|дода?)' +
    `(?:[, ]+(?:and |и )?${ACTIONS})?(?:[, ]+(?:please|пожалуйста))?$`,
  'i',
);
const DELIVERED = /^\s*(?:Another Claude session sent a message|<(?:wake|cross-session-message|agent-message|teammate-message|coordinator-relay|task-notification)\b)/;
const COMMAND = /<command-name>\/(?:frontend-harness:)?dod<\/command-name>/;

// Commits are not held, so an order that names only a commit ("commit without dod") says nothing about a push.
const COMMITS = /\bcommit|коммит/i;
const SENDS = /\bpush|\bpr\b|пуш|пиар/i;

const waives = (message) =>
  message
    .split(/(?<=[.!?\n;])\s+/)
    .map((s) => s.trim().replace(/[.!;]+$/, ''))
    .some((s) => WAIVER.test(s) && (SENDS.test(s) || !COMMITS.test(s)));

const textBlocks = (content) =>
  typeof content === 'string' ? [content] : Array.isArray(content) ? content.filter((b) => b.type === 'text').map((b) => b.text) : [];

/** The words the user typed in a record, or '' for anything the app or another session put there. */
function typed(content, row) {
  const origin = (row.origin || (row.attachment && row.attachment.origin) || {}).kind;
  if ((origin && origin !== 'human') || row.textNotTyped || row.hostSaysNotTyped) return '';
  // Injected blocks (reminders, the open file in an IDE) start with a tag and sit next to the typed text.
  const texts = textBlocks(content).map((t) => t.replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '').trim());
  if (texts.some((t) => DELIVERED.test(t))) return '';
  return texts.filter((t) => t && !t.startsWith('<')).join('\n');
}

/** What the session log says: whether `dod` ran and whether the user waived it. Null if it can't be read. */
function readGate(transcript) {
  let text;
  try {
    text = fs.readFileSync(transcript, 'utf8');
  } catch {
    return null;
  }
  let ran = false;
  let lastUser = '';
  let replies = 0;
  for (const line of text.split('\n')) {
    let row;
    try {
      row = JSON.parse(line);
    } catch {
      continue;
    }
    if (!row || row.isSidechain || row.isMeta || row.isCompactSummary) continue;
    // A message sent while Claude is working is logged as an attachment.
    if (row.attachment && row.attachment.type === 'queued_command') {
      lastUser = typed(row.attachment.prompt, row);
      continue;
    }
    if (!row.message) continue;
    const { content } = row.message;
    if (row.type === 'user') {
      // A tool result is not a message: it neither runs the skill nor ends a waiver.
      const texts = textBlocks(content);
      if (!texts.length) continue;
      if (texts.some((t) => COMMAND.test(t)) && !(Array.isArray(content) && content.some((b) => b.type === 'tool_result')))
        ran = true;
      lastUser = typed(content, row);
    } else if (row.type === 'assistant' && Array.isArray(content)) {
      replies += 1;
      ran ||= content.some(
        (b) => b.type === 'tool_use' && b.name === 'Skill' && /^(?:frontend-harness:)?dod$/.test((b.input || {}).skill || ''),
      );
    }
  }
  return replies ? { ran, waived: waives(lastUser) } : null;
}

const git = (cwd, ...args) =>
  execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    maxBuffer: 64 * 1024 * 1024,
  });

const names = (output) => output.split('\0').filter(Boolean);

const tryGit = (cwd, ...args) => {
  try {
    return git(cwd, ...args).trim();
  } catch {
    return '';
  }
};

const rootOf = (cwd) => git(cwd, 'rev-parse', '--show-toplevel').trim();

/** Git's id of what a file in the working tree would be committed as. */
const blobOf = (root, file) =>
  fs.existsSync(path.join(root, file)) ? git(root, 'hash-object', `--path=${file}`, path.join(root, file)).trim() : 'deleted';

/** Changed, not yet committed code files as path in the repository -> blob id. */
function changedCode(cwd, stagedOnly, untracked = true) {
  const root = rootOf(cwd);
  const files = names(git(root, 'diff', '--no-renames', '--cached', '--name-only', '-z'));
  if (!stagedOnly) {
    files.push(...names(git(root, 'diff', '--no-renames', '--name-only', '-z')));
    if (untracked) files.push(...names(git(root, 'ls-files', '--others', '--exclude-standard', '-z')));
  }
  return Object.fromEntries([...new Set(files)].filter((f) => CODE.test(f)).map((f) => [f, blobOf(root, f)]));
}

/** Every file of a commit as path -> blob id. */
function treeOf(root, commit) {
  const rows = names(git(root, 'ls-tree', '-r', '-z', '--full-tree', commit));
  return new Map(rows.map((row) => [row.slice(row.indexOf('\t') + 1), row.split(/\s+/)[2]]));
}

const changedBetween = (root, from, to) => names(git(root, 'diff', '--no-renames', '--name-only', '-z', from, to));

/** What the branch is compared with: a remote's default branch, else a local one that isn't being pushed. */
function baseOf(root, head, branch) {
  const remote = names(git(root, 'for-each-ref', '--format=%(refname)%00', 'refs/remotes'))
    .map((ref) => ref.trim())
    .filter((ref) => /^refs\/remotes\/[^/]+\/(?:HEAD|main|master)$/.test(ref))
    .sort((a, b) => Number(b.startsWith('refs/remotes/origin/')) - Number(a.startsWith('refs/remotes/origin/')));
  return [...remote, ...['main', 'master'].filter((name) => name !== branch)]
    .map((ref) => tryGit(root, 'merge-base', ref, head))
    .find(Boolean);
}

/**
 * The code a push or PR of `source` would carry, as path -> blob id: what the branch changes against the default
 * branch, for a push only what its upstream lacks. `commit` is a commit made earlier in the same command.
 */
function outgoing(dir, source, kind, commit) {
  const root = rootOf(dir);
  const current = tryGit(root, 'symbolic-ref', '-q', '--short', 'HEAD');
  const name = (source || '').replace(/^refs\/heads\//, '');
  const checkedOut = !name || name === 'HEAD' || name === '@' || name === current;
  const head = !checkedOut && tryGit(root, 'rev-parse', '-q', '--verify', `${name}^{commit}`) ? name : 'HEAD';
  let files = [];
  if (tryGit(root, 'rev-parse', '-q', '--verify', head)) {
    const base = baseOf(root, head, head === 'HEAD' ? current : head);
    files = base ? changedBetween(root, base, head) : [...treeOf(root, head).keys()];
    const upstream = kind === 'push' && tryGit(root, 'rev-parse', '-q', '--verify', `${head === 'HEAD' ? '' : head}@{upstream}`);
    if (upstream) {
      const missing = new Set(changedBetween(root, upstream, head));
      files = files.filter((f) => missing.has(f));
    }
  }
  const tree = files.length ? treeOf(root, head) : new Map();
  const out = Object.fromEntries(files.filter((f) => CODE.test(f)).map((f) => [f, tree.get(f) || 'deleted']));
  if (commit && head === 'HEAD') {
    // `-a` takes tracked files only; after a `git add` in the same command anything may be taken.
    let pending = changedCode(commit.dir, commit.stagedOnly, commit.added);
    // Nothing staged: the paths are named in the command itself.
    if (commit.stagedOnly && !git(commit.dir, 'diff', '--cached', '--name-only').trim()) pending = changedCode(commit.dir, false, false);
    Object.assign(out, pending);
  }
  return out;
}

/** The refs a `git push` sends commits of: none for dry runs, deletions and tags. */
function pushSources(args, dir) {
  if (args.some((a) => a === '--dry-run' || a === '--delete' || /^-[a-zA-Z]*[nd]/.test(a))) return [];
  const positional = [];
  for (let i = 0; i < args.length; i++) {
    if (/^(?:-o|--push-option|--repo|--receive-pack|--exec)$/.test(args[i])) i++;
    else if (!/^-|^(?:\d?>|&>|#)/.test(args[i])) positional.push(args[i]);
    else if (/^(?:\d?>|&>|#)/.test(args[i])) break;
  }
  if (args.some((a) => a === '--all' || a === '--branches' || a === '--mirror'))
    return names(git(dir, 'for-each-ref', '--format=%(refname:short)%00', 'refs/heads')).map((ref) => ref.trim()).filter(Boolean);
  const specs = positional.slice(1);
  if (!specs.length) return args.includes('--tags') ? [] : ['HEAD'];
  const sources = [];
  for (let i = 0; i < specs.length; i++) {
    if (specs[i] === 'tag') {
      i++;
      continue;
    }
    const source = specs[i].replace(/^\+/, '').split(':')[0];
    if (!source || source.startsWith('refs/tags/')) continue;
    if (tryGit(dir, 'rev-parse', '-q', '--verify', `refs/tags/${source}`)) continue;
    sources.push(source);
  }
  return sources;
}

/** Whether a git command can put other commits under HEAD or the branch. */
function movesHead(name, args, dir) {
  if (!/^(merge|cherry-pick|revert|rebase|reset|am|checkout|switch)$/.test(name)) return false;
  const words = args.filter((a) => !a.startsWith('-'));
  // Restoring or unstaging files.
  if (/^(checkout|reset)$/.test(name) && (args.includes('--') || words.some((w) => fs.existsSync(path.resolve(dir, w)))))
    return false;
  // A new branch with no start point is on the same commit.
  const creates = args.some((a) => /^(-[bBcC]|--create|--force-create|--orphan)$/.test(a));
  return !(creates && words.length === 1);
}

/** The pushes and PRs in the command, a commit made before them, and the first verdict record. */
function parse(command, cwd) {
  let dir = cwd;
  let stages = false;
  let commit = null;
  let record = null;
  let others = 0;
  let moved = false;
  const sends = [];
  for (const raw of toSegments(command)) {
    const tokens = withoutPrefix(raw);
    if (tokens[0] === 'cd' && tokens[1]) {
      // A directory the hook can't work out (a variable, `cd -`) leaves it where it was.
      const target = path.resolve(dir, tokens[1].replace(/^(?:~|\$HOME|\$\{HOME\})(?=$|\/)/, os.homedir()));
      if (fs.existsSync(target)) dir = target;
    }
    const program = path.basename(tokens[0] || '').replace(/\.exe$/i, '');
    if (program === 'node' && path.basename((tokens[1] || '').replace(/\\/g, '/')) === VERDICT_SCRIPT)
      record ||= { dir, verdict: tokens.slice(2) };
    else if (tokens.length && tokens[0] !== 'cd') others += 1;
    if (program === 'gh') {
      const pr = tokens.indexOf('pr');
      if (pr < 0 || !/^(create|new)$/.test(tokens[pr + 1] || '') || tokens.some((t) => t === '--help' || t === '--dry-run'))
        continue;
      const at = tokens.findIndex((t) => t === '--head' || t === '-H');
      const head = at > 0 ? tokens[at + 1] : (tokens.find((t) => t.startsWith('--head=')) || '').slice(7);
      sends.push({ kind: 'pr', dir, source: (head || '').split(':').pop(), commit, moved });
    }
    if (program !== 'git') continue;
    const sub = gitSubcommand(tokens);
    const args = tokens.slice(sub.argsFrom);
    const at = path.resolve(dir, sub.dir);
    if (/^(add|stage|rm|mv)$/.test(sub.name)) stages = true;
    if (sub.name === 'commit' && !args.includes('--dry-run')) {
      const all = args.some((a) => a === '--all' || /^-[b-zA-Z]*a/.test(a));
      commit = { dir: at, stagedOnly: !stages && !all, added: stages };
    }
    if (movesHead(sub.name, args, at)) moved = true;
    if (sub.name === 'push') for (const source of pushSources(args, at)) sends.push({ kind: 'push', dir: at, source, commit, moved });
  }
  // Anything run with the record could change the code after the verdict and be taken as reviewed.
  return { sends, record: record && { ...record, alone: !others } };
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

const save = (file, state) => fs.writeFileSync(file, JSON.stringify(state), { mode: 0o600 });

const answer = (output) => process.stdout.write(JSON.stringify(output));

const deny = (permissionDecisionReason) =>
  answer({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason } });

/** What the verdict saw: the uncommitted code of the moment, and the commit it sat on. */
const snapshot = (dir) => ({ covered: changedCode(dir, false), head: tryGit(dir, 'rev-parse', '-q', '--verify', 'HEAD') });

function unseen(dir, files, verdict) {
  const root = rootOf(dir);
  let tree = new Map();
  try {
    if (verdict.head) tree = treeOf(root, verdict.head);
  } catch {
    // Recorded in another repository: only what was uncommitted then counts.
  }
  return Object.keys(files).filter((f) => files[f] !== verdict.covered[f] && files[f] !== (tree.get(f) || 'deleted'));
}

// Either key switches the hook off: `dodBeforeCommit` is its name before 1.0.
function enabled(hooks) {
  return hooks.dodBeforePush && hooks.dodBeforeCommit;
}

function run(payload) {
  const { tool_input: args = {}, session_id: sessionId, transcript_path: transcript, agent_id: agent } = payload;
  if (!sessionId || typeof args.command !== 'string') return;
  const after = payload.hook_event_name === 'PostToolUse';
  const { sends, record } = parse(args.command, payload.cwd || process.cwd());
  if ((!sends.length && !record) || !enabled(loadConfig().config.hooks)) return;

  const file = stateFile(sessionId);
  const state = readSeen(file);
  // For a subagent the log is the main session's, so it can't show what the subagent itself ran.
  const gate = transcript ? readGate(transcript) : null;

  if (record) {
    if (!record.alone) return after ? undefined : deny(`Not run: ${REASONS['same-command']}`);
    // The result and nothing else, as the script takes it; a redirect or a comment is the shell's.
    const end = record.verdict.findIndex((t) => /^(?:\d?>|&>|#)/.test(t));
    const given = (end < 0 ? record.verdict : record.verdict.slice(0, end)).join(' ').replace(/["']/g, '');
    const verdict = /^(Ready to commit|Fix suggested but not blocking|Fix required)$/i.exec(given.trim());
    if (!verdict) return;
    if (gate && !gate.ran && !agent) return after ? undefined : deny(`Verdict not recorded: ${REASONS['no-run']}`);
    if (!after) return;
    save(file, { ...state, verdict: { blocks: /required/i.test(verdict[1]), ...snapshot(record.dir) } });
    return answer({ systemMessage: `DoD verdict: ${verdict[1]}` });
  }
  if (after || (gate && gate.waived)) return;

  const { verdict } = state;
  for (const send of sends) {
    if (!dirsUpToRepoRoot(send.dir).some((d) => fs.existsSync(path.join(d, 'package.json')))) continue;
    if (send.moved) return deny(`Not run: ${REASONS['moved-head']}`);
    const files = outgoing(send.dir, send.source, send.kind, send.commit);
    if (!Object.keys(files).length) continue;

    let why;
    let uncovered = [];
    if (!verdict) why = gate && !gate.ran && !agent ? 'no-run' : 'no-verdict';
    else if (verdict.blocks) why = 'fix-required';
    else {
      uncovered = unseen(send.dir, files, verdict);
      if (uncovered.length) why = 'stale';
    }
    if (!why) continue;
    if (!gate && !verdict) {
      if (Object.entries(files).every(([name, id]) => (state.reminded || {})[name] === id)) continue;
      // Written before the denial: if it can't be saved, the command must pass, or it would be denied forever.
      save(file, { ...state, reminded: { ...state.reminded, ...files } });
      return deny(REMINDER);
    }
    save(file, state);
    const list = why === 'stale' ? ` Not covered: ${uncovered.join(', ')}.` : '';
    return deny(`Not run: ${REASONS[why]}${list} ${HOW}`);
  }
}

let input = '';
process.stdin.on('data', (chunk) => (input += chunk));
process.stdin.on('end', () => {
  try {
    run(JSON.parse(input));
  } catch {
    // Not a repository, no git, an unreadable file: never stand in the way of a command.
  }
});
