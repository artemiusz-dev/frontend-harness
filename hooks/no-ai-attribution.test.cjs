// Checks for the no-ai-attribution PreToolUse hook. Run it directly (or via `npm test`):
//
//   node hooks/no-ai-attribution.test.cjs
//
// The value of this file is the edge cases below, several of which are bypasses that a plain
// substring match misses (bundled flags, heredocs, message files, `gh api` bodies).
//
// The attribution strings are assembled at runtime so this file's own text stays inert and the
// hook does not deny the commit that edits it.
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const HOOK = path.join(__dirname, 'no-ai-attribution.cjs');
const REPO = path.resolve(__dirname, '..');
const ENABLED = { ...process.env, FRONTEND_HARNESS_NO_AI_ATTRIBUTION: '1' };

const TRAILER =
  'Co-Authored' + '-By: Claude Opus 5 <noreply@' + 'anthropic.com>';
const HUMAN = 'Co-Authored' + '-By: Jane Doe <jane@example.com>';
const FOOTER =
  'Generated with ' + '[Claude Code](https://claude.com/claude-code)';
const ROBOT = String.fromCodePoint(0x1f916);

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'attr-hook-'));
const slash = (p) => p.split(path.sep).join('/');
const write = (name, body) => {
  const p = path.join(tmp, name);
  fs.writeFileSync(p, body);
  return slash(p);
};
const dirty = write('dirty.txt', 'feat: thing\n\n' + TRAILER + '\n');
const clean = write('clean.txt', 'feat: thing\n\n' + HUMAN + '\n');
const dirtyJson = write(
  'review.json',
  JSON.stringify({ body: 'ok\n\n' + FOOTER, event: 'COMMENT' }),
);

const cases = [
  // --- must DENY ---
  [
    'deny',
    'commit carrying the trailer',
    'git commit -m "fix: x\n\n' + TRAILER + '"',
  ],
  [
    'deny',
    'bundled short flags (-am)',
    'git commit -am "fix: x\n\n' + TRAILER + '"',
  ],
  [
    'deny',
    'gh pr create carrying the footer',
    'gh pr create --body "text\n\n' + FOOTER + '"',
  ],
  [
    'deny',
    'robot emoji in the message',
    'git commit -m "' + ROBOT + ' tidy up"',
  ],
  [
    'deny',
    'git merge carrying the trailer',
    'git merge --no-ff x -m "m\n\n' + TRAILER + '"',
  ],
  [
    // `-f` must not swallow the `-m` that follows it.
    'deny',
    'git tag -f -m carrying the trailer',
    'git tag -f -m "rel\n\n' + TRAILER + '" v1',
  ],
  [
    'deny',
    'gh pr comment carrying the footer',
    'gh pr comment 12 --body "review\n\n' + FOOTER + '"',
  ],
  [
    'deny',
    'gh api -f body= carrying the footer',
    'gh api repos/o/r/pulls/1/reviews -f body="ok\n\n' +
      FOOTER +
      '" -f event=COMMENT',
  ],
  [
    'deny',
    'gh api --input file',
    'gh api repos/o/r/pulls/1/reviews --input ' + dirtyJson,
  ],
  [
    'deny',
    'gh api -F body=@file',
    'gh api repos/o/r/issues/1/comments -F body=@' + dirty,
  ],
  ['deny', 'git -C dir commit', 'git -C . commit -m "x\n\n' + TRAILER + '"'],
  [
    'deny',
    'git --no-pager commit',
    'git --no-pager commit -m "x\n\n' + TRAILER + '"',
  ],
  [
    'deny',
    'message read via $(cat file)',
    'git commit -m "$(cat ' + dirty + ')"',
  ],
  ['deny', 'message via -F file', 'git commit -F ' + dirty],
  [
    'deny',
    'gh pr create via --body-file',
    'gh pr create --title t --body-file ' + dirty,
  ],
  [
    'deny',
    'gh issue create carrying the footer',
    'gh issue create --title t -b "x\n\n' + FOOTER + '"',
  ],
  [
    'deny',
    'bare heredoc into git commit -F -',
    "git commit -F - <<'EOF'\nfeat: thing\n\n" + TRAILER + '\nEOF',
  ],
  [
    'deny',
    'bare heredoc into gh pr create --body-file -',
    "gh pr create --title t --body-file - <<'EOF'\nbody\n\n" + FOOTER + '\nEOF',
  ],
  [
    'deny',
    'piped message into git commit -F -',
    'cat ' + dirty + ' | git commit -F -',
  ],
  [
    // Not `-` anywhere, so only heredocBodies() can reach this text.
    'deny',
    'heredoc into a named stdin path, no bare -',
    "git commit -F /dev/stdin <<'EOF'\nfeat: thing\n\n" + TRAILER + '\nEOF',
  ],
  [
    // `-t` is a title for gh, so its value is text rather than a path.
    'deny',
    'gh pr create -t carrying the emoji',
    'gh pr create -t "' + ROBOT + ' add the thing" --body ok',
  ],
  [
    // `--template` is a file for git, unlike gh's `-t`.
    'deny',
    'git commit --template pointing at a dirty file',
    'git commit --template ' + dirty,
  ],
  [
    // The hook parses the command text, not the tool name; this pins the
    // PowerShell here-string shape, not the settings matcher.
    'deny',
    'PowerShell here-string message text',
    "git commit -m @'\nfeat: thing\n\n" + TRAILER + "\n'@",
  ],

  // --- must ALLOW ---
  [
    'allow',
    'plain commit',
    'git commit -m "fix(location): scope the media read"',
  ],
  [
    'allow',
    'message naming a .claude/docs path',
    'git commit -m "docs: cite .claude/docs/known-issues.md"',
  ],
  [
    'allow',
    'human co-author trailer on a commit naming .claude/',
    'git commit -m "chore: update .claude/settings.json\n\n' + HUMAN + '"',
  ],
  [
    'allow',
    'human co-author trailer merging a claude-named branch',
    'git merge --no-ff feat/claude-hooks -m "merge\n\n' + HUMAN + '"',
  ],
  [
    // Only the regex's lookbehind saves this: a naive /Co-Authored-By:.*Claude/i
    // matches, because `.claude` sits on the trailer's own line.
    'allow',
    'human trailer whose own line also cites a .claude/ path',
    'git commit -m "chore: x\n\n' +
      HUMAN.replace('>', '> # see .claude/docs') +
      '"',
  ],
  [
    'allow',
    'commit then grep for the trailer text',
    'git commit -m "chore: x" && rg "' + TRAILER + '" .claude/docs',
  ],
  ['allow', 'commit via -F with a human trailer', 'git commit -F ' + clean],
  ['allow', 'gh pr view', 'gh pr view 140 --json body'],
  [
    'allow',
    'non-authoring command containing the trailer',
    'echo "' + TRAILER + '"',
  ],
  [
    'allow',
    'commit then grep -F needle',
    'git commit -m "chore: x" && grep -F needle ./somefile',
  ],
];

let failed = 0;
const run = (payload, env = ENABLED) => {
  try {
    return {
      out: execFileSync('node', [HOOK], { input: payload, encoding: 'utf8', env }),
      status: 0,
    };
  } catch (e) {
    return { out: String(e.stdout || ''), status: e.status };
  }
};

for (const [expected, label, command] of cases) {
  const { out, status } = run(
    JSON.stringify({ tool_name: 'Bash', cwd: REPO, tool_input: { command } }),
  );
  const actual = out.includes('"deny"')
    ? 'deny'
    : out.trim() === ''
      ? 'allow'
      : 'other';
  const ok = actual === expected && status === 0;
  if (!ok) failed++;
  console.log(
    `${ok ? 'PASS' : 'FAIL'}  want=${expected.padEnd(5)} got=${actual.padEnd(5)}  ${label}`,
  );
}

// Off by default: the same dirty commit is allowed when the hook is not enabled.
{
  const env = { ...process.env };
  delete env.FRONTEND_HARNESS_NO_AI_ATTRIBUTION;
  const { out, status } = run(
    JSON.stringify({
      tool_name: 'Bash',
      cwd: tmp,
      tool_input: { command: 'git commit -m "x\n\n' + TRAILER + '"' },
    }),
    { ...env, CLAUDE_PROJECT_DIR: tmp },
  );
  const ok = out.trim() === '' && status === 0;
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  want=allow got=${out.trim() ? 'deny' : 'allow'}  disabled by default`);
}

// A malformed payload must never throw and never deny.
for (const [label, payload] of [
  ['garbage stdin', 'not json'],
  ['missing tool_input', '{"tool_name":"Bash"}'],
  ['non-string command', '{"tool_input":{"command":42}}'],
]) {
  const { out, status } = run(payload);
  const ok = out.trim() === '' && status === 0;
  if (!ok) failed++;
  console.log(
    `${ok ? 'PASS' : 'FAIL'}  want=allow got=${out.trim() ? 'deny' : 'allow'}  ${label}`,
  );
}

fs.rmSync(tmp, { recursive: true, force: true });
console.log(
  failed === 0
    ? `\nall ${cases.length + 4} checks passed`
    : `\n${failed} FAILED`,
);
process.exit(failed === 0 ? 0 : 1);
