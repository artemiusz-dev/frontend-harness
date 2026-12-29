#!/usr/bin/env node
// Shortens Claude Code session logs to a digest that `session-reviewer` can read.
//
//   session_digest.cjs [--session <id>] [--branch <name>] [--out <dir>] [--max-chars <n>]
//   session_digest.cjs --show s1:240 --digest <file>      one full record behind a digest line
//   session_digest.cjs --grep <text> --digest <file>      lines of the full logs that contain the text
//
// The session defaults to $CLAUDE_CODE_SESSION_ID, which Claude Code sets for shell commands. With
// --branch, sessions of the same repository that worked on that branch are added, oldest first.
// Writes digest.md, sources.json and one plan-<n>.md per version of the plan found in the log to --out
// (default: a new private directory under the system's temp directory, because logs can hold private
// code) and prints their paths as JSON. Which plan holds is for the reader to decide: a later version may
// have been agreed to in words.
//
// The log format is internal to Claude Code and can change with any release. Unknown records are
// skipped and counted; when no user message is recognised the script exits with 3 and writes nothing.
'use strict';

const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
const LOOKUP_TOOLS = new Set(['Read', 'Grep', 'Glob', 'LS', 'ToolSearch', 'TodoWrite', 'TaskCreate', 'TaskUpdate', 'TaskList', 'TaskGet']);
const AGENT_TOOLS = new Set(['Agent', 'Task']);
// Tools of the Claude apps through which the agent speaks to the user or asks for a decision.
const SPEAKING_TOOL = /(?:^|__)(?:wrap_up|post_message|request_decision)$/;
const PLAN_FILE = /(?:^|\/)plans?\/[^/]+\.md$|(?:^|\/)[^/]*\bplan\b[^/]*\.md$/i;
const MAX_CHARS = 120000;

const SECRETS = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
  /\b(?:sk-[\w-]{16,}|gh[pousr]_\w{20,}|github_pat_\w{20,}|glpat-[\w-]{16,}|xox[abposr]-[\w-]{10,}|AKIA[0-9A-Z]{16}|AIza[\w-]{30,}|npm_\w{30,})/g,
  /\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]*/g,
  /(?<=\bBearer\s)[\w.~+/=-]{12,}/gi,
  /(?<=:\/\/[^\s:/@]+:)[^\s@/]+(?=@)/g,
  /(?<=\b[\w-]*(?:password|passwd|secret|token|api_?key|private_?key)["']?\s*[=:]\s*["']?)[^\s"'`,;(){}]{6,}(?![\w(])/gi,
];
const redact = (text) => SECRETS.reduce((out, re) => out.replace(re, '[redacted]'), String(text));

function clip(text, max) {
  const flat = redact(text).replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max)}…` : flat;
}

const configDir = () => process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');

function sessionFiles() {
  const root = path.join(configDir(), 'projects');
  if (!fs.existsSync(root)) return [];
  return fs
    .readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .flatMap((d) =>
      fs
        .readdirSync(path.join(root, d.name))
        .filter((f) => f.endsWith('.jsonl'))
        .map((f) => ({ dir: d.name, id: f.slice(0, -'.jsonl'.length), file: path.join(root, d.name, f) })),
    );
}

/** Parsed records with their line numbers. A half-written last line is normal: the log lags the session. */
function readRecords(file) {
  const records = [];
  let broken = 0;
  fs.readFileSync(file, 'utf8')
    .split('\n')
    .forEach((line, i) => {
      if (!line.trim()) return;
      try {
        records.push({ n: i + 1, row: JSON.parse(line) });
      } catch {
        broken += 1;
      }
    });
  return { records, broken };
}

/** Logs of the subagents a session started; they hold the edits and commands those agents made. */
function subagentLogs(sessionFile) {
  const dir = path.join(sessionFile.slice(0, -'.jsonl'.length), 'subagents');
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => /^agent-.*\.jsonl$/.test(f))
    .sort()
    .map((f) => {
      let meta = {};
      try {
        meta = JSON.parse(fs.readFileSync(path.join(dir, f.replace(/\.jsonl$/, '.meta.json')), 'utf8'));
      } catch {
        // Older versions write no meta file.
      }
      return { file: path.join(dir, f), name: [meta.agentType, meta.description].filter(Boolean).join(': ') || f };
    });
}

/** Other sessions of this repository, its worktrees included, that have records on the branch. */
function sessionsOnBranch(branch, cwd, known) {
  let roots;
  try {
    roots = execFileSync('git', ['worktree', 'list', '--porcelain'], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
      .split('\n')
      .filter((l) => l.startsWith('worktree '))
      .map((l) => l.slice('worktree '.length));
  } catch {
    return [];
  }
  const inRoots = (dir) => typeof dir === 'string' && roots.some((r) => dir === r || dir.startsWith(r + path.sep));
  const encoded = roots.map((r) => r.replace(/[^A-Za-z0-9]/g, '-').slice(0, 200));
  return sessionFiles()
    .filter((s) => !known.has(s.id) && encoded.some((e) => s.dir.startsWith(e)))
    .filter((s) => {
      const text = fs.readFileSync(s.file, 'utf8');
      if (!text.includes(JSON.stringify(branch))) return false;
      return readRecords(s.file).records.some(({ row }) => row.gitBranch === branch && inRoots(row.cwd));
    });
}

const textOf = (content) =>
  typeof content === 'string'
    ? content
    : (Array.isArray(content) ? content : []).filter((b) => b && b.type === 'text').map((b) => b.text || '').join('\n');

// Text that Claude Code puts into user records itself.
const INJECTED = /^\s*<(?:system-reminder|local-command-(?:stdout|stderr|caveat)|command-(?:message|name|args)|task-notification|bash-(?:stdout|stderr)|ide_\w+)\b/;
// Text the app delivered: a message from another session, or one from a chat that wraps the user's words.
const DELIVERED = /^\s*<(?:wake|cross-session-message|agent-message|teammate-message|coordinator-relay)\b/;
const stripReminders = (text) => text.replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '').trim();

/** { kind, text } of a user record: USER for typed words, MESSAGE for delivered ones, null for the rest. */
function userText(row) {
  if (row.isMeta || row.isCompactSummary || row.isSidechain) return null;
  const origin = row.origin && row.origin.kind;
  const text = commandText(stripReminders(textOf(row.message && row.message.content)));
  if (!text) return null;
  const delivered = (origin && origin !== 'human') || row.textNotTyped || row.hostSaysNotTyped || DELIVERED.test(text);
  return { kind: delivered ? 'MESSAGE' : 'USER', text };
}

/** Pasted text is not the user's own wording, and can be long. */
const markPasted = (text) =>
  text.replace(/<pasted_content\b[^>]*>([\s\S]*?)(?:<\/pasted_content[^>]*>|$)/g, (_, body) => `[pasted: ${clip(body, 300)}]`);

/** Slash and `!` commands as typed; '' for text that Claude Code injected. */
function commandText(text) {
  const shell = text.match(/^\s*<bash-input>([\s\S]*?)<\/bash-input>/);
  if (shell) return `! ${shell[1].trim()}`;
  const command = text.match(/<command-name>\s*([^<]+?)\s*<\/command-name>/);
  if (command) {
    const args = text.match(/<command-args>([\s\S]*?)<\/command-args>/);
    return `${command[1]} ${args ? args[1] : ''}`.trim();
  }
  return INJECTED.test(text) ? '' : markPasted(text);
}

const relative = (file, cwd) => (cwd && file.startsWith(cwd + path.sep) ? file.slice(cwd.length + 1) : file);

/**
 * Files a shell command visibly writes and the subjects of its commits. A hint for the reader, not a
 * complete list: a path that is computed can't be seen.
 */
function shellEffects(command) {
  const files = new Set();
  const collect = (text, re) => {
    for (const m of text.matchAll(re)) files.add(m[1]);
  };
  // `>` inside a heredoc or a quoted string is not a redirect.
  const shell = command
    .replace(/<<-?\s*(['"]?)(\w+)\1([^\n]*)\n(?:[\s\S]*?\n)?\s*\2(?=\s|$)/g, '$3')
    .replace(/'[^']*'|"[^"]*"/g, (quoted) => (/[\s>]/.test(quoted) ? "''" : quoted));
  collect(shell, /(?<![0-9&<>=-])>{1,2}\s*["']?([\w./~${}-]*[\w}]\.[\w-]+|[\w./~${}-]+\/[\w.-]+)/g);
  collect(shell, /\btee\s+(?:-a\s+)?["']?([\w./~${}-]+)/g);
  for (const m of shell.matchAll(/\b(?:sed\s+(?:-\w+\s+)*-i|perl\s+-\w*i|git\s+(?:mv|rm)|rm|mv)\b([^\n;|&]*)/g)) {
    for (const word of m[1].match(/(?<=\s)[\w./~${}-]+\.\w+(?=\s|$)/g) || []) files.add(word);
  }
  // Python and Node one-off scripts.
  collect(command, /\bopen\(\s*["']([^"']+)["']\s*,\s*["'][wa]/g);
  collect(command, /\bPath\(\s*["']([^"']+)["']\s*\)\.write_/g);
  collect(command, /\bwriteFileSync\(\s*["'`]([^"'`]+)/g);
  if (/\bopen\(\s*\w+\s*,\s*["'][wa]|\b\w+\.write_(?:text|bytes)\(|\bwriteFileSync\(\s*\w+\s*,/.test(command)) {
    collect(command, /\b\w+\s*=\s*(?:\w+\.)?(?:Path\(\s*)?["']([\w./~-]+\.\w+)["']/g);
    collect(command, /\b(?:sub|edit|replace_in|patch)\(\s*["']([\w./~-]+\.\w+)["']/g);
  }
  const commits = [];
  if (/\bgit\b[^\n;|&]*\bcommit\b/.test(command)) {
    const subject = /\bcommit\b[^\n]*?(?:-\w*m\s*(?:"\$\(cat <<-?\s*['"]?\w+['"]?\s*\n([^\n]+)|"([^"\n]+)|'([^'\n]+))|(?:-F|--file)[ =]?-[^\n]*<<-?\s*['"]?\w+['"]?[^\n]*\n([^\n]+))/g;
    for (const m of command.matchAll(subject)) commits.push(m[1] || m[2] || m[3] || m[4]);
  }
  return { files: [...files].filter((f) => !f.startsWith('/dev/') && !/^[\d.]+$/.test(f)), commits };
}

/** Subjects git printed for the commits it made: `[branch 1a2b3c4] subject`. */
const madeCommits = (output) => [...output.matchAll(/^\[[^\]\n]+ [0-9a-f]{7,}\] (.+)$/gm)].map((m) => m[1]);

/** The report inside a background agent's or command's message, or '' when it holds none. */
function reportText(raw) {
  const agent = raw.match(/<agent-message\b[^>]*>([\s\S]*?)(?:<\/agent-message>|$)/);
  const body = agent ? agent[1] : (raw.match(/<result>([\s\S]*?)(?:<\/result>|$)/) || [])[1];
  if (body) return body.replace(/^[\s\S]{0,1500}?The report follows:\s*/, '').replace(/\[harness:[^\]]*\]/g, '').trim();
  const summary = (raw.match(/<summary>([\s\S]*?)<\/summary>/) || [])[1] || '';
  return /fail|error|exit code [1-9]|killed|stopped/i.test(summary) ? summary : '';
}

function patchSize(result) {
  if (!result || typeof result !== 'object') return '';
  let added = 0;
  let removed = 0;
  for (const hunk of result.structuredPatch || []) {
    for (const line of hunk.lines || []) {
      if (line.startsWith('+')) added += 1;
      else if (line.startsWith('-')) removed += 1;
    }
  }
  if (!added && result.type === 'create') added = String(result.content || '').split('\n').length;
  return added || removed ? ` +${added} -${removed}` : '';
}

/**
 * Log records -> events { ref, kind, text, level }. Level 0 is never dropped, 1 is shortened when the
 * digest is too long, 2 is dropped first.
 */
function toEvents(records, prefix, seen = new Set()) {
  const events = [];
  const calls = new Map();
  const unknown = {};
  const plans = [];
  let typed = 0;
  const queued = new Set();
  const add = (n, kind, text, level) => {
    const event = { ref: `${prefix}:${n}`, kind, text, level };
    events.push(event);
    return event;
  };

  for (const { n, row } of records) {
    const content = row.message && row.message.content;
    if (row.uuid) {
      // A fork starts with a copy of its parent's records.
      if (seen.has(row.uuid)) continue;
      seen.add(row.uuid);
    }
    if (row.type === 'user') {
      for (const block of Array.isArray(content) ? content : []) {
        if (!block || block.type !== 'tool_result') continue;
        const call = calls.get(block.tool_use_id);
        if (call) finish(call, textOf(block.content), Boolean(block.is_error), row);
      }
      const raw = row.isCompactSummary || row.isSidechain ? '' : textOf(content);
      if ((row.origin && row.origin.kind === 'task-notification') || /^\s*(?:Another Claude session sent a message[^\n]*\n\s*)?<(?:task-notification|agent-message)\b/.test(raw)) {
        // How a background agent or command hands in its result.
        const report = reportText(raw);
        if (report) add(n, 'REPORT', report, 1);
        continue;
      }
      if (row.isCompactSummary) add(n, 'COMPACTED', 'the agent went on from a summary of everything above', 0);
      const said = userText(row);
      if (said) said.text = said.text.trim();
      if (said && /^\[Request interrupted by user/.test(said.text)) add(n, 'USER', '(interrupted the agent)', 0);
      else if (said) {
        if (said.kind === 'USER' && queued.delete(said.text)) continue;
        typed += 1;
        add(n, said.kind, said.text, 0);
      }
    } else if (row.type === 'attachment' && row.attachment && row.attachment.type === 'queued_command') {
      // Sent while the agent was working. Some versions repeat it as a user record.
      const { prompt, origin } = row.attachment;
      const text = commandText(stripReminders(textOf(prompt)));
      if (text && !(origin && origin.kind && origin.kind !== 'human') && !DELIVERED.test(text)) {
        queued.add(text);
        typed += 1;
        add(n, 'USER', text, 0);
      }
    } else if (row.type === 'assistant') {
      for (const block of Array.isArray(content) ? content : []) {
        if (block.type === 'text' && block.text && block.text.trim()) add(n, 'AGENT', block.text, 1);
        else if (block.type === 'thinking' && block.thinking && block.thinking.trim()) add(n, 'THINK', block.thinking, 1);
        else if (block.type === 'tool_use') calls.set(block.id, start(n, block, row.cwd));
      }
    } else if (row.message && typeof row.message === 'object' && !/^api-/.test(row.type)) {
      // Only records that look like part of the conversation: the log has many kinds of bookkeeping.
      unknown[row.type] = (unknown[row.type] || 0) + 1;
    }
  }

  function start(n, block, cwd) {
    const input = block.input || {};
    const name = block.name;
    const file = input.file_path || input.notebook_path;
    if (EDIT_TOOLS.has(name)) return { name, input, event: add(n, 'EDIT', relative(String(file || '?'), cwd), 0) };
    if (name === 'AskUserQuestion') {
      const asked = (input.questions || []).map((q) => q.question).join(' | ');
      return { name, input, event: add(n, 'ASK', asked, 0) };
    }
    if (name === 'ExitPlanMode') return { name, input, event: add(n, 'PLAN', 'presented', 0) };
    if (AGENT_TOOLS.has(name)) return { name, input, event: add(n, 'SUBAGENT', `${input.subagent_type || ''} ${input.description || ''}`.trim(), 1) };
    if (name === 'Bash' || name === 'PowerShell') {
      const event = add(n, 'RUN', input.command || '', 1);
      event.shell = shellEffects(input.command || '');
      return { name, input, event };
    }
    if (SPEAKING_TOOL.test(name)) {
      const parts = [input.recap, input.text, input.context, input.ask || input.question, input.actions || input.options];
      const text = parts.filter(Boolean).map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' — ');
      return { name, input, event: add(n, input.ask || input.question ? 'ASK' : 'AGENT', text, input.ask || input.question ? 0 : 1) };
    }
    if (LOOKUP_TOOLS.has(name)) {
      const what = file ? relative(String(file), cwd) : input.pattern || input.query || '';
      return { name, input, event: add(n, 'LOOK', `${name} ${what}`.trim(), 2) };
    }
    const hint = input.skill || input.url || input.query || input.description || '';
    return { name, input, event: add(n, 'TOOL', `${name} ${hint}`.trim(), 1) };
  }

  function finish(call, output, failed, row) {
    const { event, name } = call;
    if (event.shell) {
      const made = madeCommits(output);
      if (made.length || failed) event.shell.commits = made;
      event.shell.confirmed = made.length > 0;
      if (!failed && plans.length && event.shell.files.some((f) => PLAN_FILE.test(f))) plans.at(-1).edits.push(event);
    }
    const result = row.toolUseResult;
    const decision = row.permissionDecision || {};
    const refused =
      decision.source === 'user_reject' ||
      row.toolDenialKind === 'user-rejected' ||
      (!row.toolDenialKind && failed && /^The user doesn't want to (?:proceed|take this action)/.test(output));
    if (refused) {
      event.level = 0;
      // The user's reason, when they gave one, is only here and not in a message of its own.
      const reason = output.match(/the user said:\s*([\s\S]+)/i);
      event.result = `refused by the user${reason ? `: ${reason[1]}` : ''}`;
      if (name === 'ExitPlanMode') {
        // The call can carry the text of one version earlier than the file, so the file wins.
        const last = plans.at(-1);
        if (last && last.fromFile) last.how += `, refused by the user at ${event.ref}`;
        else if (call.input.plan) keepPlan(event, call.input.plan, 'refused by the user');
      }
    } else if (failed && row.toolDenialKind) {
      event.result = row.toolDenialKind === 'interrupted' ? 'cut off' : `not allowed (${row.toolDenialKind})`;
      event.output = output;
    } else if (name === 'ExitPlanMode' && !failed) {
      event.text = 'approved';
      const text = (result && result.plan) || call.input.plan;
      if (text) keepPlan(event, text, 'approved in Plan Mode');
    } else if (name === 'AskUserQuestion') {
      event.answer = output;
    } else if (failed) {
      // The user never saw a question whose call failed.
      event.unseen = event.kind === 'ASK';
      event.result = 'failed';
      event.output = output;
    } else if (EDIT_TOOLS.has(name)) {
      event.text += patchSize(result);
      const file = String(call.input.file_path || '');
      if (PLAN_FILE.test(file)) {
        if (name === 'Write' && call.input.content) {
          keepPlan(event, call.input.content, 'written to a file');
          plans.at(-1).fromFile = true;
        }
        else if (plans.length) plans.at(-1).edits.push(event);
      }
    } else if (event.kind === 'RUN' || event.kind === 'SUBAGENT') {
      const launched = event.kind === 'SUBAGENT' && ((result && result.status === 'async_launched') || /launched successfully/i.test(output.slice(0, 200)));
      event.result = event.kind === 'RUN' ? 'exit 0' : launched ? 'started, see REPORT' : 'done';
      if (!launched) event.output = output;
    }
  }

  function keepPlan(event, text, how) {
    const last = plans.at(-1);
    if (last && last.text.trim() === text.trim()) last.how = `${last.how}, ${how}`;
    else plans.push({ event, text, how, edits: [] });
  }

  return { events, plans, typed, unknown };
}

/** The last characters matter in command output (the summary), the first ones in an agent's report. */
function tail(text, max) {
  const flat = redact(text).replace(/\s+/g, ' ').trim();
  return flat.length > max ? `…${flat.slice(-max)}` : flat;
}

// Each step shortens more. User messages, edits, questions and plan events are always kept.
const LIMITS = [
  { user: 4000, agent: 900, report: 3000, run: 300, output: 300, look: true },
  { user: 3000, agent: 500, report: 1800, run: 200, output: 160, look: false },
  { user: 2000, agent: 250, report: 900, run: 140, output: 80, look: false },
  { user: 1200, agent: 120, report: 400, run: 90, output: 0, look: false },
];

function render(parts, limits) {
  const lines = [];
  for (const s of parts) {
    lines.push('', s.heading, '');
    let looked = [];
    const flush = () => {
      if (looked.length) lines.push(`${looked[0].ref} LOOK ${clip(looked.map((e) => e.text).join('; '), 400)}`);
      looked = [];
    };
    for (const e of s.events) {
      if (e.unseen) continue;
      if (e.level === 2 && !e.result) {
        if (limits.look) looked.push(e);
        continue;
      }
      flush();
      const max = e.kind === 'USER' || e.kind === 'MESSAGE' || e.kind === 'ASK' ? limits.user : e.kind === 'RUN' ? limits.run : e.kind === 'REPORT' ? limits.report : limits.agent;
      let line = `${e.ref} ${e.kind} ${clip(e.text, max)}`;
      const { files = [], commits = [], confirmed } = e.shell || {};
      const effects = [files.length && `writes: ${files.join(', ')}`, commits.length && `${confirmed ? 'commits' : 'commit attempted'}: ${commits.join(' / ')}`].filter(Boolean);
      if (effects.length) line += ` [${clip(effects.join('; '), 500)}]`;
      if (e.result) line += ` → ${clip(e.result, limits.user)}`;
      if (e.output && limits.output) line += ` | ${e.kind === 'SUBAGENT' ? clip(e.output, limits.agent) : tail(e.output, limits.output)}`;
      lines.push(line);
      if (e.answer) lines.push(`${e.ref} ANSWER ${clip(e.answer, limits.user)}`);
    }
    flush();
  }
  return lines.join('\n');
}

function build({ session, branch, cwd, maxChars }) {
  const main = sessionFiles().find((s) => s.id === session);
  if (!main) throw Object.assign(new Error(`no log for session ${session} under ${configDir()}/projects`), { code: 3 });
  const files = branch ? [main, ...sessionsOnBranch(branch, cwd, new Set([session]))] : [main];

  const notes = [];
  const seen = new Set();
  let sessions = files.map((s) => {
    const { records, broken } = readRecords(s.file);
    const times = records.map((r) => r.row.timestamp).filter(Boolean).sort();
    if (broken > 1) notes.push(`${broken} unreadable lines in session ${s.id}`);
    return { ...s, ...toEvents(records, 'KEY', seen), from: times[0] || '', period: `${(times[0] || '?').slice(0, 16)} to ${(times.at(-1) || '?').slice(0, 16)}` };
  });
  sessions = sessions.filter((s) => s.typed > 0).sort((a, b) => a.from.localeCompare(b.from));
  if (!sessions.some((s) => s.id === session)) {
    throw Object.assign(new Error(`no user message recognised in session ${session}: the log format may have changed`), { code: 3 });
  }
  const parts = [];
  sessions.forEach((s, i) => {
    s.key = `s${i + 1}`;
    s.heading = `## ${s.key} — session ${s.id}, ${s.period}`;
    parts.push(s);
    subagentLogs(s.file).forEach((log, j) => {
      const key = `${s.key}a${j + 1}`;
      // What a subagent did, not what it said: its report is already in the session's SUBAGENT line.
      const events = toEvents(readRecords(log.file).records, key).events.filter((e) => e.kind === 'EDIT' || e.kind === 'RUN');
      if (events.length) parts.push({ key, file: log.file, events, heading: `### ${key} — subagent of ${s.key}, ${clip(log.name, 120)}` });
    });
    for (const e of s.events) e.ref = e.ref.replace('KEY', s.key);
    const unknown = Object.entries(s.unknown).map(([k, v]) => `${k} (${v})`);
    if (unknown.length) notes.push(`${s.key} has records of unknown types: ${unknown.join(', ')}`);
  });

  let body = '';
  let step = 0;
  for (; step < LIMITS.length; step += 1) {
    body = render(parts, LIMITS[step]);
    if (body.length <= maxChars) break;
  }
  if (step > 0) notes.push(`shortened (level ${Math.min(step, LIMITS.length - 1)} of ${LIMITS.length - 1}): long texts are cut and lookups left out`);
  if (body.length > maxChars) notes.push(`still over ${maxChars} characters after shortening`);

  const head = ['# Session digest', '', ...(notes.length ? notes.map((t) => `- Note: ${t}`) : ['- Complete: nothing was left out but the output of tools.'])];
  const plans = sessions
    .flatMap((s) => s.plans)
    .map((p) => ({ ref: p.event.ref, how: p.how.replaceAll('KEY:', `${p.event.ref.split(':')[0]}:`), text: p.text, editedAt: p.edits.map((e) => e.ref) }));
  return { sessions: sessions.length, digest: `${head.join('\n')}\n${body}\n`, plans, notes, sources: Object.fromEntries(parts.map((s) => [s.key, s.file])) };
}

function sourcesOf(digest) {
  return JSON.parse(fs.readFileSync(path.join(path.dirname(digest), 'sources.json'), 'utf8'));
}

const SHOW_LIMIT = 20000;

/** The content of a record, wherever the log keeps it. */
function contentOf(row) {
  if (row.type === 'attachment') return row.attachment && row.attachment.type === 'queued_command' ? row.attachment.prompt : '';
  return row.type === 'user' || row.type === 'assistant' ? (row.message && row.message.content) || '' : '';
}

/** A record's content as plain `key: value` texts, separated by \0: JSON escapes would hide what is in it. */
function plainText(value, key) {
  if (!value || typeof value !== 'object') return key ? `${key}: ${value}` : String(value);
  const list = Array.isArray(value);
  const inner = Object.entries(value).map(([k, v]) => plainText(v, list ? key : k));
  // A field name can be data itself (an address used as a key), so it stays when its value is nested or empty.
  return (key && (!list || !inner.length) ? [`${key}:`, ...inner] : inner).join('\0');
}

/**
 * A private key can span several values, so it is masked first, over all of them. The rest is masked value by
 * value, or an empty `password:` would take the name on the next line for its value.
 */
const searchText = (content) => plainText(content).replace(SECRETS[0], '[redacted]').split('\0').map(redact).join('\n');

function show(ref, digest) {
  const [key, n] = ref.split(':');
  const file = sourcesOf(digest)[key];
  const { records } = file ? readRecords(file) : { records: [] };
  const record = records.find((r) => r.n === Number(n));
  if (!record) throw new Error(`no record ${ref}`);
  const content = contentOf(record.row);
  const blocks = typeof content === 'string' ? [{ type: 'text', text: content }] : content;
  const parts = [];
  for (const b of blocks) {
    if (b.type === 'text') parts.push(b.text);
    else if (b.type === 'thinking') parts.push(b.thinking);
    else if (b.type === 'tool_result') parts.push(textOf(b.content));
    else if (b.type === 'tool_use') {
      parts.push(`${b.name} ${JSON.stringify(b.input, null, 1)}`);
      for (const { row } of records) {
        const results = row.type === 'user' && Array.isArray(contentOf(row)) ? contentOf(row) : [];
        for (const res of results) if (res.type === 'tool_result' && res.tool_use_id === b.id) parts.push(`RESULT${res.is_error ? ' (error)' : ''}\n${textOf(res.content)}`);
      }
    }
  }
  const text = redact(parts.filter(Boolean).join('\n\n'));
  return text.length > SHOW_LIMIT ? `${text.slice(0, SHOW_LIMIT)}\n(cut: ${text.length - SHOW_LIMIT} more characters, use --grep)` : text;
}

function grep(text, digest) {
  const unix = (s) => s.replace(/\r\n/g, '\n');
  const needle = unix(text).toLowerCase();
  const hits = [];
  let searched = 0;
  for (const [key, file] of Object.entries(sourcesOf(digest))) {
    for (const { n, row } of readRecords(file).records) {
      const raw = unix(searchText(contentOf(row)));
      if (!raw) continue;
      searched += 1;
      const at = raw.toLowerCase().indexOf(needle);
      if (at >= 0) hits.push(`${key}:${n} ${row.type} …${raw.slice(Math.max(0, at - 80), at + needle.length + 120).replace(/\s+/g, ' ')}…`);
    }
  }
  if (!hits.length) return `no match in ${searched} records`;
  return (hits.length > 40 ? [...hits.slice(0, 40), `(${hits.length - 40} more)`] : hits).join('\n');
}

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 2) {
    if (!argv[i].startsWith('--') || argv[i + 1] === undefined) throw new Error(`unexpected argument: ${argv[i]}`);
    args[argv[i].slice(2)] = argv[i + 1];
  }
  return args;
}

function main(argv) {
  const args = parseArgs(argv);
  if (args.show || args.grep) {
    if (!args.digest) throw new Error('--digest is required');
    console.log(args.show ? show(args.show, args.digest) : grep(args.grep, args.digest));
    return;
  }
  const session = args.session || process.env.CLAUDE_CODE_SESSION_ID;
  if (!session) throw Object.assign(new Error('no session: pass --session or set CLAUDE_CODE_SESSION_ID'), { code: 3 });
  const built = build({ session, branch: args.branch, cwd: process.cwd(), maxChars: Number(args['max-chars']) || MAX_CHARS });
  const out = args.out || fs.mkdtempSync(path.join(os.tmpdir(), 'frontend-harness-session-'));
  fs.mkdirSync(out, { recursive: true });
  const write = (name, text) => {
    const file = path.join(out, name);
    fs.writeFileSync(file, text, { mode: 0o600 });
    return file;
  };
  const digest = write('digest.md', built.digest);
  write('sources.json', JSON.stringify(built.sources, null, 2));
  const plans = built.plans.map(({ text, ...about }, i) => ({ file: write(`plan-${i + 1}.md`, redact(text)), ...about }));
  console.log(JSON.stringify({ digest, plans, sessions: built.sessions, characters: built.digest.length, notes: built.notes }, null, 2));
}

if (require.main === module) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(`session_digest: ${error.message}`);
    process.exit(error.code === 3 ? 3 : 1);
  }
}

module.exports = { build, redact, toEvents };
