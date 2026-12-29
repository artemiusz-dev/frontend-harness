const { execFileSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { dirsUpToRepoRoot, loadConfig } = require('./lib/config.cjs');
const { gitSubcommand, toSegments, withoutPrefix } = require('./lib/shell.cjs');

// PreToolUse and PostToolUse (Bash, PowerShell): denies a `git commit` of a code change until the `dod` gate has run and
// recorded its verdict. The verdict is a command of its own,
//   node <plugin>/skills/dod/scripts/dod-verdict.cjs "Ready to commit"
// and this hook takes it from the command: text Claude writes between tool calls is not logged word for word, a
// command is. It is recorded only once the command has run (PostToolUse), so a refused or failed one leaves
// nothing. The hook then notes what the changed code files hold; a commit passes only if it takes nothing else. "Fix required" holds it. The user can waive the gate in their own message ("commit without dod").
//
// Whether `dod` ran, and what the user said, come from the session log, whose format is internal to Claude
// Code. If it can't be read, a commit with no verdict is only reminded about: denied once, then let through.
//
// Silent outside git, without a package.json, during a merge, and when only docs or data change.
// Any failure lets the commit through. Turn it off with `hooks.dodBeforeCommit: false` in
// .claude/frontend-harness.json or FRONTEND_HARNESS_DOD_BEFORE_COMMIT=0.

const CODE = /\.(?:[cm]?[jt]sx?|vue|svelte|astro|css|scss|sass|less|html)$/i;

const VERDICT_SCRIPT = 'dod-verdict.cjs';

const HOW =
  'The `dod` skill records its verdict by running its `scripts/dod-verdict.cjs` as a command of its own; ' +
  'commit only after that. If the user wants to skip the gate, they have to order it themselves, as a ' +
  'sentence of its own such as `commit without dod` or `коммить без dod`.';

const REASONS = {
  'no-run': 'the `frontend-harness:dod` skill has not run in this session. Run it now.',
  'no-verdict': 'no DoD verdict is recorded. Finish the steps of `frontend-harness:dod`; do not run it again if it ran.',
  'fix-required': 'the last DoD verdict is Fix required. Fix the findings and have the fix re-reviewed.',
  stale:
    'the code changed after the last DoD verdict, or the verdict was recorded in another repository or worktree. ' +
    'Have these changes reviewed first; recording the verdict again without reviewing them is wrong, unless ' +
    'they were reviewed and only the latest verdict command was refused or failed. ' +
    'Record it from the repository being committed.',
  'same-command': 'record the verdict in a command of its own, then do the rest.',
};

const REMINDER =
  'Not committed: no Definition-of-Done verdict is recorded, and the session log could not be read to tell ' +
  'whether the user waived the gate. If `frontend-harness:dod` has not run on this change, run it. ' +
  'Then repeat the commit.';

// A waiver is a whole sentence that orders it, such as "commit without dod". Anything else around the words
// ("never …", "… is blocked", a question) is talk about the gate, so only these shapes count.
const COMMIT_IT = '(?:commit(?: it| this)?|закоммить|коммить|коммит)';
const WAIVER = new RegExp(
  `^(?:(?:ok|okay|ок|ладно)[, ]+)?(?:(?:just |please |просто |сделай )?${COMMIT_IT}[, ]+)?` +
    '(?:without(?: the)?|skip(?: the)?|без|пропусти) (?:dod|дода?)' +
    `(?:[, ]+(?:and |и )?${COMMIT_IT})?(?:[, ]+(?:please|пожалуйста))?$`,
  'i',
);
const DELIVERED = /^\s*(?:Another Claude session sent a message|<(?:wake|cross-session-message|agent-message|teammate-message|coordinator-relay|task-notification)\b)/;
const COMMAND = /<command-name>\/(?:frontend-harness:)?dod<\/command-name>/;

const waives = (message) =>
  message.split(/(?<=[.!?\n;])\s+/).some((s) => WAIVER.test(s.trim().replace(/[.!;]+$/, '')));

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

/** Changed code files as absolute path -> content hash. `stagedOnly` leaves out what isn't in the index. */
function changedCode(cwd, stagedOnly) {
  const root = git(cwd, 'rev-parse', '--show-toplevel').trim();
  const files = names(git(root, 'diff', '--no-renames', '--cached', '--name-only', '-z'));
  if (!stagedOnly) {
    files.push(...names(git(root, 'diff', '--no-renames', '--name-only', '-z')));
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

/** The first `git commit` and the first verdict record in the command, each with the directory it runs in. */
function parse(command, cwd) {
  let dir = cwd;
  let stages = false;
  let commit = null;
  let record = null;
  let others = 0;
  for (const raw of toSegments(command)) {
    const tokens = withoutPrefix(raw);
    if (tokens[0] === 'cd' && tokens[1]) dir = path.resolve(dir, tokens[1]);
    const program = path.basename(tokens[0] || '').replace(/\.exe$/i, '');
    if (program === 'node' && path.basename((tokens[1] || '').replace(/\\/g, '/')) === VERDICT_SCRIPT)
      record ||= { dir, verdict: tokens.slice(2) };
    else if (tokens.length && tokens[0] !== 'cd') others += 1;
    if (program !== 'git') continue;
    const sub = gitSubcommand(tokens);
    if (/^(add|stage|rm|mv)$/.test(sub.name)) stages = true;
    if (sub.name !== 'commit' || commit) continue;
    const args = tokens.slice(sub.argsFrom);
    if (args.includes('--dry-run')) continue;
    const all = args.some((a) => a === '--all' || /^-[b-zA-Z]*a/.test(a));
    commit = { dir: path.resolve(dir, sub.dir), stagedOnly: !stages && !all };
  }
  // Anything run with the record could change the code after the verdict and be taken as reviewed.
  return { commit, record: record && { ...record, alone: !others } };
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

function run(payload) {
  const { tool_input: args = {}, session_id: sessionId, transcript_path: transcript, agent_id: agent } = payload;
  if (!sessionId || typeof args.command !== 'string') return;
  const after = payload.hook_event_name === 'PostToolUse';
  const { commit, record } = parse(args.command, payload.cwd || process.cwd());
  if ((!commit && !record) || !loadConfig().config.hooks.dodBeforeCommit) return;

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
    save(file, {
      ...state,
      verdict: { blocks: /required/i.test(verdict[1]), covered: changedCode(record.dir, false) },
    });
    return answer({ systemMessage: `DoD verdict: ${verdict[1]}` });
  }
  if (after) return;

  const { dir } = commit;
  let changed = changedCode(dir, commit.stagedOnly);
  // Nothing staged: the paths are named in the command itself, or git refuses the commit anyway.
  if (commit.stagedOnly && !git(dir, 'diff', '--cached', '--name-only').trim()) changed = changedCode(dir, false);
  if (!Object.keys(changed).length) return;
  if (!dirsUpToRepoRoot(dir).some((d) => fs.existsSync(path.join(d, 'package.json')))) return;
  if (fs.existsSync(path.resolve(dir, git(dir, 'rev-parse', '--git-path', 'MERGE_HEAD').trim()))) return;
  if (gate && gate.waived) return;

  const { verdict } = state;
  let why;
  let uncovered = [];
  if (!verdict) why = gate && !gate.ran && !agent ? 'no-run' : 'no-verdict';
  else if (verdict.blocks) why = 'fix-required';
  else {
    uncovered = Object.keys(changed).filter((name) => verdict.covered[name] !== changed[name]);
    if (uncovered.length) why = 'stale';
  }
  if (!why) return;
  if (!gate && !verdict) {
    if (Object.entries(changed).every(([name, hash]) => (state.reminded || {})[name] === hash)) return;
    // Written before the denial: if it can't be saved, the commit must pass, or it would be denied forever.
    save(file, { ...state, reminded: { ...state.reminded, ...changed } });
    return deny(REMINDER);
  }
  save(file, state);
  const files = why === 'stale' ? ` Not covered: ${uncovered.map((name) => path.basename(name)).join(', ')}.` : '';
  deny(`Not committed: ${REASONS[why]}${files} ${HOW}`);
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
