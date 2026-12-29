const { execFileSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { dirsUpToRepoRoot, loadConfig } = require('./lib/config.cjs');
const { gitSubcommand, toSegments, withoutPrefix } = require('./lib/shell.cjs');

// PreToolUse (Bash, PowerShell): denies a `git commit` of a code change until the `dod` gate has run in
// this session and Claude has written its verdict where the user can read it:
//   DoD verdict: Ready to commit            (or: Fix suggested but not blocking)
// The session log is the evidence: the verdict must be Claude's own text, written after the latest run of
// the skill, and the code must not have changed since. "Fix required" holds the commit. The user can waive
// the gate by saying so in their own message ("commit without dod", "коммить без dod").
//
// If the log can't be read (its format is internal to Claude Code), the hook only reminds: it denies the
// first commit of a change and lets the repeat through.
//
// Silent outside git, without a package.json, during a merge, and when only docs or data change.
// Any failure lets the commit through. Turn it off with `hooks.dodBeforeCommit: false` in
// .claude/frontend-harness.json or FRONTEND_HARNESS_DOD_BEFORE_COMMIT=0.

const CODE = /\.(?:[cm]?[jt]sx?|vue|svelte|astro|css|scss|sass|less|html)$/i;

const HOW =
  'Then write the verdict in your reply, its first line exactly `DoD verdict: ` followed by `Ready to commit`, ' +
  '`Fix suggested but not blocking` or `Fix required`, and only after that commit. ' +
  'If the user wants to skip the gate, they have to order it themselves, as a sentence of its own such as ' +
  '`commit without dod` or `коммить без dod`.';

const REASONS = {
  'no-run': 'the `frontend-harness:dod` skill has not run in this session. Run it now.',
  'no-verdict': 'the `frontend-harness:dod` run has no verdict yet. Finish its steps; do not run it again.',
  'fix-required': 'the last DoD verdict is Fix required. Fix the findings and have the fix re-reviewed.',
  stale: 'the code changed after the last DoD verdict. Have the new changes reviewed.',
};

const REMINDER =
  'Not committed: this change may not have been through the Definition-of-Done gate, and the session log ' +
  'could not be read to tell. If `frontend-harness:dod` has not run on it, run it and report its verdict. ' +
  'Then repeat the commit.';

// The whole line: nothing may follow the result, and a quoted line doesn't count.
const VERDICT = /^[ \t#*_`]*DoD verdict:[ \t*_`]*(Ready to commit|Fix suggested but not blocking|Fix required)[ \t*_`.]*$/gim;
const FENCED = /^[ \t]*(```|~~~)[\s\S]*?(?:^[ \t]*\1|(?![\s\S]))/gm;
// A waiver is a whole sentence that orders it, such as "commit without dod". Anything else around the words
// ("never …", "… is blocked", a question) is talk about the gate, so only these shapes count.
const COMMIT_IT = '(?:commit(?: it| this)?|закоммить|коммить)';
const WAIVER = new RegExp(
  `^(?:(?:ok|okay|ок|ладно)[, ]+)?(?:(?:just |просто )?${COMMIT_IT}[, ]+)?` +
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

/** What the session log says about the gate, or null if it can't be read. */
function readGate(transcript) {
  let text;
  try {
    text = fs.readFileSync(transcript, 'utf8');
  } catch {
    return null;
  }
  let ran = -1;
  let verdict = null;
  let lastUser = '';
  let replies = 0;
  text.split('\n').forEach((line, n) => {
    let row;
    try {
      row = JSON.parse(line);
    } catch {
      return;
    }
    if (!row || row.isSidechain || row.isMeta || row.isCompactSummary) return;
    // A message sent while Claude is working is logged as an attachment.
    if (row.attachment && row.attachment.type === 'queued_command') {
      lastUser = typed(row.attachment.prompt, row);
      return;
    }
    if (!row.message) return;
    const { content } = row.message;
    if (row.type === 'user') {
      // A tool result is not a message: it neither runs the skill nor ends a waiver.
      const texts = textBlocks(content);
      if (!texts.length) return;
      if (texts.some((t) => COMMAND.test(t)) && !(Array.isArray(content) && content.some((b) => b.type === 'tool_result')))
        ran = n;
      lastUser = typed(content, row);
      return;
    }
    if (row.type !== 'assistant' || !Array.isArray(content)) return;
    replies += 1;
    for (const block of content) {
      if (block.type === 'tool_use' && block.name === 'Skill' && /^(?:frontend-harness:)?dod$/.test((block.input || {}).skill || ''))
        ran = n;
      if (block.type !== 'text') continue;
      for (const match of block.text.replace(FENCED, '').matchAll(VERDICT))
        verdict = { at: n, id: String(row.uuid || n), time: Date.parse(row.timestamp), blocks: /required/i.test(match[1]) };
    }
  });
  if (!replies) return null;
  return { ran, verdict, waived: waives(lastUser) };
}

/** The log is written behind the session: wait until it holds the call being checked, and so all before it. */
function waitFor(transcript, toolUseId) {
  if (!toolUseId) return;
  const pause = new Int32Array(new SharedArrayBuffer(4));
  for (let tries = 0; tries < 20; tries += 1) {
    try {
      if (fs.readFileSync(transcript, 'utf8').includes(`"${toolUseId}"`)) return;
    } catch {
      return;
    }
    Atomics.wait(pause, 0, 0, 100);
  }
}

/** True unless the file was written after `time`. A removal or rename shows in the directory that held it. */
function unchangedSince(file, time) {
  let target = file;
  while (!fs.existsSync(target) && path.dirname(target) !== target) target = path.dirname(target);
  return fs.statSync(target).mtimeMs <= time;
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

const differs = (changed, seen = {}) => Object.entries(changed).some(([name, hash]) => seen[name] !== hash);

function save(file, state) {
  fs.writeFileSync(file, JSON.stringify(state), { mode: 0o600 });
}

function deny(permissionDecisionReason) {
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason },
    }),
  );
}

function run(payload) {
  const { tool_input: args = {}, session_id: sessionId, transcript_path: transcript } = payload;
  if (!sessionId || typeof args.command !== 'string') return;
  const commit = findCommit(args.command, payload.cwd || process.cwd());
  if (!commit || !loadConfig().config.hooks.dodBeforeCommit) return;

  const { dir } = commit;
  let changed = changedCode(dir, commit.stagedOnly);
  // Nothing staged: the paths are named in the command itself, or git refuses the commit anyway.
  if (commit.stagedOnly && !git(dir, 'diff', '--no-renames', '--cached', '--name-only').trim()) changed = changedCode(dir, false);
  if (!Object.keys(changed).length) return;
  if (!dirsUpToRepoRoot(dir).some((d) => fs.existsSync(path.join(d, 'package.json')))) return;
  if (fs.existsSync(path.resolve(dir, git(dir, 'rev-parse', '--git-path', 'MERGE_HEAD').trim()))) return;

  const file = stateFile(sessionId);
  const state = readSeen(file);
  // A subagent's own steps are in another log, so for it the hook can only remind.
  if (transcript && !payload.agent_id) waitFor(transcript, payload.tool_use_id);
  const gate = transcript && !payload.agent_id ? readGate(transcript) : null;

  if (!gate) {
    if (!differs(changed, state.reminded)) return;
    // Written before the denial: if it can't be saved, the commit must pass, or it would be denied forever.
    save(file, { ...state, reminded: { ...state.reminded, ...changed } });
    return deny(REMINDER);
  }
  if (gate.waived) return;

  const { ran, verdict } = gate;
  let why;
  if (ran < 0) why = 'no-run';
  else if (!verdict || verdict.at < ran) why = 'no-verdict';
  else if (verdict.blocks) why = 'fix-required';
  else {
    // A file is covered by a verdict if it was not written after it; once covered, its content must not
    // change. That lets one reviewed change be split into several commits, stashes and all.
    const covered = state.verdict === verdict.id ? state.covered : {};
    const tree = { ...changedCode(dir, false), ...changed };
    for (const [name, hash] of Object.entries(tree))
      if (!(name in covered) && unchangedSince(name, verdict.time)) covered[name] = hash;
    if (differs(changed, covered)) why = 'stale';
    save(file, { ...state, verdict: verdict.id, covered });
  }
  if (why) deny(`Not committed: ${REASONS[why]} ${HOW}`);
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
