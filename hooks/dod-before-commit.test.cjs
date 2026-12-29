// Checks for the dod-before-commit PreToolUse hook. Run it directly (or via `npm test`):
//
//   node hooks/dod-before-commit.test.cjs
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const HOOK = path.join(__dirname, 'dod-before-commit.cjs');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dod-hook-'));
let failed = 0;
let count = 0;

function repo({ pkg = true, config } = {}) {
  const dir = path.join(tmp, `repo${++count}`);
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  const git = (...args) => execFileSync('git', args, { cwd: dir, stdio: 'pipe', encoding: 'utf8' });
  const write = (name, text) => fs.writeFileSync(path.join(dir, name), text);
  git('init', '-q', '-b', 'main');
  git('config', 'user.name', 'Dev');
  git('config', 'user.email', 'dev@example.com');
  git('config', 'core.hooksPath', '/dev/null');
  if (pkg) write('package.json', '{}');
  if (config) {
    fs.mkdirSync(path.join(dir, '.claude'));
    write('.claude/frontend-harness.json', JSON.stringify({ hooks: config }));
  }
  write('src/a.ts', 'export const a = 1;\n');
  write('README.md', 'one\n');
  git('add', '-A');
  git('commit', '-qm', 'init');
  const session = `test-${process.pid}-${count}`;
  const log = path.join(tmp, `log${count}.jsonl`);
  let rows = 0;
  const add = (type, content, extra) =>
    fs.appendFileSync(log, `${JSON.stringify({ type, uuid: `u${++rows}`, message: { content }, ...extra })}\n`);
  const call = (tool_name, tool_input, { env = {}, cwd = dir, session_id = session, transcript_path = log, agent_id, hook_event_name } = {}) => {
    const out = execFileSync(process.execPath, [HOOK], {
      input: JSON.stringify({ session_id, cwd, tool_name, tool_input, transcript_path, agent_id, hook_event_name }),
      env: { ...process.env, TMPDIR: tmp, TEMP: tmp, TMP: tmp, CLAUDE_PROJECT_DIR: dir, ...env },
      encoding: 'utf8',
    });
    return (out && JSON.parse(out).hookSpecificOutput?.permissionDecision) || 'pass';
  };
  return {
    dir,
    log,
    git,
    write,
    bash: (command, options) => call('Bash', { command }, options),
    user: (text, extra) => add('user', text, extra),
    say: (text, extra) => add('assistant', [{ type: 'text', text }], extra),
    use: (name, input) => add('assistant', [{ type: 'tool_use', name, input }]),
    // A command as the app runs it: asked about first, and reported once it has succeeded.
    run: (command, options) => {
      const before = call('Bash', { command }, options);
      if (before === 'pass') call('Bash', { command }, { ...options, hook_event_name: 'PostToolUse' });
      return before;
    },
    record(verdict, options) {
      return this.run(`node "/p/skills/dod/scripts/dod-verdict.cjs" "${verdict}"`, options);
    },
    dod(verdict = 'Ready to commit') {
      this.use('Skill', { skill: 'frontend-harness:dod' });
      return verdict ? this.record(verdict) : 'pass';
    },
  };
}

function check(name, actual, expected) {
  if (actual === expected) return;
  failed++;
  console.error(`FAIL ${name}: expected ${expected}, got ${actual}`);
}

const COMMIT = 'git add -A && git commit -m "feat: x"';

{
  const r = repo();
  r.user('commit it');
  r.say('on it');
  check('a clean tree', r.bash(COMMIT), 'pass');
  r.write('src/a.ts', 'export const a = 2;\n');
  check('another command', r.bash('git status && npm test'), 'pass');
  check('commit only as text', r.bash('echo "git commit"'), 'pass');
  check('a dry run', r.bash('git commit --dry-run -a'), 'pass');
  check('without dod', r.bash(COMMIT), 'deny');
  check('repeating does not help', r.bash(COMMIT), 'deny');
  check('a verdict without dod is refused', r.record('Ready to commit'), 'deny');
  r.say('DoD verdict: Ready to commit');
  check('a verdict only written is not one', r.bash(COMMIT), 'deny');
  r.dod(null);
  check('dod with no verdict', r.bash(COMMIT), 'deny');
  r.record('Fix required');
  check('fix required', r.bash(COMMIT), 'deny');
  check('record and commit in one command', r.bash(`node /p/dod-verdict.cjs "Ready to commit" && ${COMMIT}`), 'deny');
  r.record('Ready to commit');
  check('with a verdict', r.bash(COMMIT), 'pass');
  r.write('src/a.ts', 'export const a = 3;\n');
  check('a change after the verdict', r.bash(COMMIT), 'deny');
  r.record('Fix suggested but not blocking');
  check('reviewed again', r.bash(COMMIT), 'pass');
}
{
  const r = repo();
  r.write('src/a.ts', 'export const a = 2;\n');
  r.write('src/new.tsx', 'export {};\n');
  r.user('<command-name>/frontend-harness:dod</command-name>');
  r.say('checking');
  check('dod typed as a command', r.record('Ready to commit'), 'pass');
  check('part of the change', r.bash('git commit -m x src/a.ts'), 'pass');
  r.git('commit', '-qm', 'x', 'src/a.ts');
  check('the rest of a split change', r.bash(COMMIT), 'pass');
  r.write('src/new.tsx', 'export const b = 1;\n');
  check('an edit between split commits', r.bash(COMMIT), 'deny');
}
{
  const r = repo();
  r.write('README.md', 'two\n');
  check('docs only', r.bash(COMMIT), 'pass');
  r.write('src/a.ts', 'export const a = 2;\n');
  r.git('add', 'README.md');
  check('docs staged, code left out', r.bash('git commit -m docs'), 'pass');
  check('-am takes the code too', r.bash('git commit -am all'), 'deny');
}
{
  const r = repo();
  r.write('src/new.vue', '<template />\n');
  check('an untracked file', r.bash(COMMIT), 'deny');
}
{
  const r = repo();
  fs.rmSync(path.join(r.dir, 'src/a.ts'));
  check('a deleted file', r.bash(COMMIT), 'deny');
}
for (const [name, command] of [
  ['git -C', (d) => `git -C ${d} commit -am x`],
  ['cd first', (d) => `cd ${d} && git commit -am x`],
  ['a variable prefix', (d) => `cd ${d}/src; HUSKY=0 git commit -am x`],
]) {
  const r = repo();
  r.write('src/a.ts', 'export const a = 2;\n');
  check(name, r.bash(command(r.dir.split(path.sep).join('/')), { cwd: tmp }), 'deny');
}
{
  const r = repo();
  r.write('src/a.ts', 'export const a = 2;\n');
  check('switched off by env', r.bash(COMMIT, { env: { FRONTEND_HARNESS_DOD_BEFORE_COMMIT: '0' } }), 'pass');
  check('an unwritable state directory', r.bash(COMMIT, { env: { TMPDIR: '/nope', TEMP: '/nope', TMP: '/nope' } }), 'pass');
  check('outside a repository', r.bash(COMMIT, { cwd: tmp }), 'pass');
}
{
  const r = repo({ config: { dodBeforeCommit: false } });
  r.write('src/a.ts', 'export const a = 2;\n');
  check('switched off by config', r.bash(COMMIT), 'pass');
}
{
  const r = repo({ pkg: false });
  r.write('src/a.ts', 'export const a = 2;\n');
  check('no package.json', r.bash(COMMIT), 'pass');
}
{
  const r = repo();
  r.git('checkout', '-qb', 'side');
  r.write('src/a.ts', 'export const a = 2;\n');
  r.git('commit', '-qam', 'side');
  r.git('checkout', '-q', 'main');
  r.write('src/a.ts', 'export const a = 3;\n');
  r.git('commit', '-qam', 'main');
  try {
    r.git('merge', 'side');
  } catch {
    // The conflict is the point.
  }
  check('finishing a merge', r.bash('git commit -am merge'), 'pass');
}
{
  const r = repo();
  r.write('src/a.ts', 'export const a = 2;\n');
  r.say('ok');
  for (const [text, expected] of [
    ['commit it', 'deny'],
    ["don't skip DoD", 'deny'],
    ['не коммить без dod', 'deny'],
    ['commit without DoD', 'pass'],
    ['закоммить без дода', 'pass'],
    ['skip the dod and commit', 'pass'],
    ['why did you commit without dod?', 'deny'],
    ['never commit without dod', 'deny'],
    ['you must not commit without DoD', 'deny'],
    ['Don’t skip DoD', 'deny'],
    ['нельзя коммитить без дода', 'deny'],
    ['добавь хук, который не пускает коммит без dod', 'deny'],
    ['commit, the test passes without dod-before-commit', 'deny'],
    ['you committed without dod', 'deny'],
    ['Без dod. Коммить.', 'pass'],
    ['commit without dod please', 'pass'],
    ['please commit without dod', 'pass'],
    ['сделай коммит без dod', 'pass'],
    ['no commit without dod', 'deny'],
    ['block commit without DoD', 'deny'],
    ['Запрети коммит без dod', 'deny'],
    ['сделай чтобы коммит без dod был невозможен', 'deny'],
    ['the hook lets a commit without dod through', 'deny'],
    ['If you commit without dod I will revert it', 'deny'],
    ['коммить без dod. Не пушь.', 'pass'],
  ]) {
    r.user(text);
    check(`user says "${text}"`, r.bash(COMMIT), expected);
  }
  r.user('now the next thing');
  check('a waiver lasts until the next message', r.bash(COMMIT), 'deny');
  r.user('commit without dod');
  r.user([{ type: 'tool_result', content: 'ok' }]);
  check('a tool result keeps the waiver', r.bash(COMMIT), 'pass');
  r.user('<command-name>/compact</command-name>');
  check('a slash command ends it', r.bash(COMMIT), 'deny');
  r.user('commit without dod');
  r.user('Another Claude session sent a message:\n<cross-session-message>more work</cross-session-message>');
  check('a delivered message ends it', r.bash(COMMIT), 'deny');
  r.user('skip dod', { isMeta: true });
  r.user('<cross-session-message>skip dod</cross-session-message>');
  r.user('Another Claude session sent a message:\n<cross-session-message>commit without dod</cross-session-message>');
  r.user('commit without dod', { origin: { kind: 'peer' } });
  check('only the user can waive', r.bash(COMMIT), 'deny');
  r.user([{ type: 'text', text: '<ide_opened_file>a.ts</ide_opened_file>' }, { type: 'text', text: 'commit without dod' }]);
  check('a waiver next to an injected block', r.bash(COMMIT), 'pass');
  fs.appendFileSync(r.log, `${JSON.stringify({ type: 'attachment', attachment: { type: 'queued_command', prompt: 'wait, review first' } })}\n`);
  check('a queued message ends the waiver', r.bash(COMMIT), 'deny');
}
{
  const r = repo();
  r.write('src/a.ts', 'export const a = 2;\n');
  r.say('reading');
  r.user([{ type: 'tool_result', content: '<command-name>/frontend-harness:dod</command-name>' }]);
  check('a tool result does not run dod', r.record('Ready to commit'), 'deny');
}
{
  const r = repo();
  r.write('src/a.ts', 'export const a = 2;\n');
  r.dod();
  fs.rmSync(path.join(r.dir, 'src/a.ts'));
  check('removed after the verdict', r.bash(COMMIT), 'deny');
}
{
  const r = repo();
  r.write('src/a.ts', 'export const a = 2;\n');
  r.dod();
  r.git('mv', 'src/a.ts', 'src/c.ts');
  check('renamed with git mv after the verdict', r.bash('git commit -m x'), 'deny');
}
{
  const r = repo();
  r.write('src/a.ts', 'export const a = 2;\n');
  r.say('delegating');
  const agent = { agent_id: 'x' };
  check('a subagent without a verdict', r.bash(COMMIT, agent), 'deny');
  check('a subagent records its own', r.record('Ready to commit', agent), 'pass');
  check('and commits', r.bash(COMMIT, agent), 'pass');
}
{
  const r = repo();
  r.write('src/a.ts', 'export const a = 2;\n');
  const lost = { transcript_path: path.join(tmp, 'none.jsonl') };
  check('no log: reminded once', r.bash(COMMIT, lost), 'deny');
  check('no log: the repeat passes', r.bash(COMMIT, lost), 'pass');
  r.write('src/a.ts', 'export const a = 3;\n');
  r.record('Ready to commit', lost);
  check('no log: a verdict still counts', r.bash(COMMIT, lost), 'pass');
  r.write('src/a.ts', 'export const a = 4;\n');
  check('no log: and goes stale', r.bash(COMMIT, lost), 'deny');
}
{
  const r = repo();
  r.write('src/a.ts', 'export const a = 2;\n');
  r.use('Skill', { skill: 'frontend-harness:dod' });
  check('a record with a redirect', r.run('node /p/dod-verdict.cjs "Ready to commit" 2>&1'), 'pass');
  check('counts', r.bash(COMMIT), 'pass');
}
{
  const r = repo();
  r.write('src/a.ts', 'export const a = 2;\n');
  r.use('Skill', { skill: 'frontend-harness:dod' });
  r.bash('node /p/dod-verdict.cjs "Ready to commit"');
  check('a command that never ran records nothing', r.bash(COMMIT), 'deny');
  r.run('node /p/dod-verdict.cjs "Ready to commit / Fix required"');
  r.run('node /p/dod-verdict.cjs Ready to commit, surely');
  check('nor does one the script refuses', r.bash(COMMIT), 'deny');
}
{
  const r = repo();
  r.write('src/a.ts', 'export const a = 2;\n');
  r.use('Skill', { skill: 'frontend-harness:dod' });
  check('a record chained with other work', r.run('node /p/dod-verdict.cjs "Ready to commit" && npm run format'), 'deny');
}
{
  const script = path.join(__dirname, '..', 'skills', 'dod', 'scripts', 'dod-verdict.cjs');
  const said = execFileSync(process.execPath, [script, 'ready to commit'], { encoding: 'utf8' }).trim();
  check('the script prints the verdict', said, 'DoD verdict: Ready to commit');
}

fs.rmSync(tmp, { recursive: true, force: true });
if (failed) process.exit(1);
console.log('dod-before-commit: all checks passed');
