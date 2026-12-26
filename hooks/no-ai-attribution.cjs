const fs = require('node:fs');
const path = require('node:path');
const { loadConfig } = require('./lib/config.cjs');

// PreToolUse (Bash): denies git/gh commands that author text carrying an AI attribution (a
// Co-Authored-By trailer naming an AI, a "Generated with/by" footer, a Claude session trailer or link,
// the robot emoji). Best effort: a message hidden in `bash -c "..."` or a script is not seen.
// Off by default; enable with `hooks.noAiAttribution: true` in .claude/frontend-harness.json or
// FRONTEND_HARNESS_NO_AI_ATTRIBUTION=1.

// Shell-aware enough to find the message: quotes are stripped, and `&&`, `||`, `;`, `|`, `&`,
// subshell parentheses and newlines end a segment. Scanning the raw command instead would deny
// `git commit -m x && rg "Co-Authored-By: Claude" docs/`, which carries no byline at all.
function toSegments(command) {
  const segments = [];
  let tokens = [];
  let cur = '';
  let started = false;
  let quote = null;
  let substitution = 0; // depth of unquoted `$(`, whose `)` does not end the segment

  const endToken = () => {
    if (started) tokens.push(cur);
    cur = '';
    started = false;
  };
  const endSegment = () => {
    endToken();
    if (tokens.length) segments.push(tokens);
    tokens = [];
  };

  for (let i = 0; i < command.length; i++) {
    const c = command[i];
    if (quote) {
      // Inside double quotes a backslash only escapes these; anywhere else it is literal,
      // which is what keeps a quoted "C:\Users\..." path intact.
      if (c === quote) quote = null;
      else if (
        quote === '"' &&
        c === '\\' &&
        /["$`\\\n]/.test(command[i + 1] || '')
      )
        cur += command[++i];
      else cur += c;
      started = true;
    } else if (c === '"' || c === "'") {
      quote = c;
      started = true;
    } else if (c === '\\' && i + 1 < command.length) {
      cur += command[++i];
      started = true;
    } else if (c === ' ' || c === '\t' || c === '\r') {
      endToken();
    } else if (c === '\n' || c === ';') {
      endSegment();
    } else if ((c === '&' || c === '|') && command[i + 1] === c) {
      i++;
      endSegment();
    } else if (c === '|') {
      endSegment();
    } else if (c === '&' && command[i - 1] !== '>' && command[i + 1] !== '>') {
      endSegment(); // a background `&`, not the `2>&1` or `&>` redirects
    } else if (c === '(' && (substitution || command[i - 1] === '$')) {
      substitution++;
      cur += c;
    } else if (c === ')' && substitution) {
      substitution--;
      cur += c;
    } else if ((c === '(' && !started) || c === ')') {
      endSegment();
    } else {
      cur += c;
      started = true;
    }
  }
  endSegment();
  return segments;
}

// A heredoc body is plain lines, so segment splitting scatters it into non-authoring
// segments. Pull the bodies straight out of the raw command instead.
function heredocBodies(command) {
  const bodies = [];
  const opener = /<<-?\s*(['"]?)([A-Za-z_][A-Za-z0-9_]*)\1/g;
  let m;
  while ((m = opener.exec(command)) !== null) {
    const rest = command.slice(opener.lastIndex);
    const end = rest.search(new RegExp('^[ \\t]*' + m[2] + '[ \\t]*$', 'm'));
    bodies.push(end === -1 ? rest : rest.slice(0, end));
  }
  return bodies;
}

// `-am` is `-a -m`, and the message follows it like any other `-m`. A value can also be glued to
// its flag: `-m"text"`, `-F"file"`.
function expandBundles(tokens, kind) {
  const glued =
    kind === 'git' ? /^-([aeinopqsvz]*)([mF])([^]+)$/ : /^-()([btFf])([^]+)$/;
  const out = [];
  for (const t of tokens) {
    const g = glued.exec(t);
    if (g) {
      for (const ch of g[1]) out.push('-' + ch);
      out.push('-' + g[2], g[3]);
    } else if (/^-[A-Za-z]{2,}$/.test(t))
      for (const ch of t.slice(1)) out.push('-' + ch);
    else out.push(t);
  }
  return out;
}

// `git -C dir --no-pager commit` is still a commit.
const GIT_GLOBAL_WITH_VALUE = new Set([
  '-C',
  '-c',
  '--git-dir',
  '--work-tree',
  '--namespace',
]);

// Words that can stand before the command itself: `VAR=x git …`, `command git …`, `then git …`.
const PREFIX =
  /^(?:[A-Za-z_]\w*=[^]*|command|env|exec|nohup|sudo|time|if|then|else|do|while|until|!|\{)$/;

function withoutPrefix(tokens) {
  const start = tokens.findIndex((t) => !PREFIX.test(t));
  return start === -1 ? [] : tokens.slice(start);
}

// `gh -R owner/repo pr create` and `gh pr -R owner/repo create` are both `gh pr create`.
function ghWords(tokens) {
  const words = [];
  for (let i = 1; i < tokens.length && words.length < 2; i++) {
    if (tokens[i] === '-R' || tokens[i] === '--repo') i++;
    else if (!tokens[i].startsWith('-')) words.push(tokens[i]);
  }
  return words;
}

function authoringKind(tokens) {
  const bin = path.basename(tokens[0] || '').replace(/\.(exe|cmd)$/i, '');
  if (bin === 'git') {
    let i = 1;
    while (i < tokens.length && tokens[i].startsWith('-')) {
      if (GIT_GLOBAL_WITH_VALUE.has(tokens[i]) && !tokens[i].includes('=')) i++;
      i++;
    }
    return /^(commit|merge|revert|cherry-pick|tag)$/.test(tokens[i] || '')
      ? 'git'
      : null;
  }
  if (bin === 'gh') {
    const [noun, verb] = ghWords(tokens);
    // `gh api` posts review and comment bodies — the path CLAUDE.md names for pr-review.
    if (noun === 'api') return 'gh';
    if (
      noun === 'pr' &&
      /^(create|edit|comment|review|merge)$/.test(verb || '')
    )
      return 'gh';
    if (noun === 'issue' && /^(create|edit|comment)$/.test(verb || ''))
      return 'gh';
    if (noun === 'release' && /^(create|edit)$/.test(verb || '')) return 'gh';
  }
  return null;
}

// Flags whose value is the text itself. `-t` is a title for gh but a template *file* for
// git commit, so it is resolved per tool rather than listed here.
const TEXT_FLAGS = new Set([
  '-m',
  '--message',
  '-b',
  '--body',
  '--title',
  '--trailer',
  '--subject',
  '--notes',
]);
// Flags whose value is `key=value` (gh api fields), `@path`/path to read, or `-` for stdin.
const FILE_OR_FIELD_FLAGS = new Set([
  '-F',
  '-f',
  '-t',
  '--file',
  '--body-file',
  '--notes-file',
  '--template',
  '--input',
  '--field',
  '--raw-field',
]);

function readIfPossible(value, baseDir) {
  for (const candidate of [path.resolve(baseDir, value), value]) {
    try {
      return fs.readFileSync(candidate, 'utf8');
    } catch {
      // Try the next shape; an unreadable path fails the command on its own anyway.
    }
  }
  return '';
}

function collectMessageText(tokens, baseDir, kind) {
  const parts = [];
  let needsRawScan = false;
  const textFlag = (flag) =>
    TEXT_FLAGS.has(flag) || (flag === '-t' && kind === 'gh');

  const take = (flag, value) => {
    if (value === undefined) return;
    if (textFlag(flag)) {
      parts.push(value);
      // `-m "$(cat msg.txt)"` keeps the message out of argv but names its source.
      for (const m of value.matchAll(/\$\(\s*cat\s+([^)\s]+)\s*\)/g)) {
        parts.push(readIfPossible(m[1].replace(/^["']|["']$/g, ''), baseDir));
      }
      return;
    }
    // `-f body=@file` is gh's file syntax; `-f body=text` is inline.
    const inline = value.includes('=')
      ? value.slice(value.indexOf('=') + 1)
      : value;
    if (value.includes('=') && !inline.startsWith('@')) parts.push(inline);
    else if (inline === '-') needsRawScan = true;
    else parts.push(readIfPossible(inline.replace(/^@/, ''), baseDir));
  };

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (!token.startsWith('-')) continue;
    const eq = token.indexOf('=');
    const flag = eq === -1 ? token : token.slice(0, eq);
    if (!textFlag(flag) && !FILE_OR_FIELD_FLAGS.has(flag)) continue;
    if (eq !== -1) take(flag, token.slice(eq + 1));
    // A flag never consumes the next token when that token is itself a flag — otherwise
    // `git tag -f -m "…"` would swallow the `-m` and miss the message. A bare `-` is a
    // value, not a flag: it means the message arrives over stdin.
    else {
      const next = tokens[i + 1] || '';
      if (next === '-' || !next.startsWith('-') || textFlag(flag))
        take(flag, tokens[++i]);
    }
  }

  return { text: parts.join('\n'), needsRawScan };
}

// Deliberately narrow. A bare "claude" must never match: commit messages cite `.claude/...` paths
// constantly. The trailer and the name have to sit on one line, and the name must not be the
// `.claude/` directory.
const ATTRIBUTION = [
  /^[^\S\n]*Co-Authored-By:.*(?:(?<![./\w-])(?:Claude|Copilot|ChatGPT|Codex|aider)\b|noreply@(?:anthropic|openai)\.com|cursoragent@cursor\.com|devin-ai-integration|gemini-code-assist)/im,
  /Generated (?:with|by) \[?Claude Code\b/i,
  /^[^\S\n]*Claude-Session:/im,
  // Links to a session, project or shared page; `claude.ai/code` on its own is a product mention.
  /\bclaude\.ai\/(?:code\/(?:session_|project\/|artifact\/)|(?:chat|project|share|artifact)\/)/i,
  /\u{1F916}/u,
];

let input = '';
process.stdin.on('data', (chunk) => (input += chunk));
process.stdin.on('end', () => {
  let payload;
  try {
    payload = JSON.parse(input);
  } catch {
    process.exit(0);
  }
  const command = payload?.tool_input?.command;
  if (typeof command !== 'string' || !command) process.exit(0);
  if (!loadConfig().config.hooks.noAiAttribution) process.exit(0);

  const baseDir =
    payload.cwd || process.env.CLAUDE_PROJECT_DIR || process.cwd();
  const bodies = heredocBodies(command);
  let text = '';
  let authoring = false;
  let rawScan = false;

  for (const raw of toSegments(command)) {
    const words = withoutPrefix(raw);
    const kind = authoringKind(words);
    if (!kind) continue;
    const tokens = expandBundles(words, kind);
    authoring = true;
    const collected = collectMessageText(tokens, baseDir, kind);
    text += '\n' + collected.text;
    if (collected.needsRawScan) rawScan = true;
  }

  if (authoring) {
    // The message came in over stdin — from a heredoc, or piped from a command in a
    // segment of its own. Either way the text is somewhere in the raw command.
    text += '\n' + bodies.join('\n');
    if (rawScan) {
      text += '\n' + command;
      for (const m of command.matchAll(/\bcat\s+([^|;&\s]+)/g)) {
        text +=
          '\n' + readIfPossible(m[1].replace(/^["']|["']$/g, ''), baseDir);
      }
    }
  }

  if (text.trim() && ATTRIBUTION.some((re) => re.test(text))) {
    process.stdout.write(
      JSON.stringify({
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: 'deny',
          permissionDecisionReason:
            'Blocked: AI attribution is disabled for this project — remove AI Co-Authored-By and Claude-Session trailers, "Generated with/by" footers, claude.ai links and the robot emoji from the message, then retry.',
        },
      }),
    );
  }
  process.exit(0);
});
