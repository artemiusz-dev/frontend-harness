// Reads a shell command well enough for the hooks to see which programs it runs.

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

/** The subcommand of a `git` segment, the index of its first argument, and the `-C` directory if given. */
function gitSubcommand(tokens) {
  let i = 1;
  let dir = '';
  while (i < tokens.length && tokens[i].startsWith('-')) {
    if (GIT_GLOBAL_WITH_VALUE.has(tokens[i])) {
      if (tokens[i] === '-C') dir = tokens[i + 1] || '';
      i++;
    }
    i++;
  }
  return { name: tokens[i] || '', argsFrom: i + 1, dir };
}

module.exports = { gitSubcommand, toSegments, withoutPrefix };
