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
  const call = (tool_name, tool_input, { env = {}, cwd = dir, session_id = session } = {}) => {
    const out = execFileSync(process.execPath, [HOOK], {
      input: JSON.stringify({ session_id, cwd, tool_name, tool_input }),
      env: { ...process.env, TMPDIR: tmp, TEMP: tmp, TMP: tmp, CLAUDE_PROJECT_DIR: dir, ...env },
      encoding: 'utf8',
    });
    return out ? JSON.parse(out).hookSpecificOutput.permissionDecision : 'pass';
  };
  return {
    dir,
    git,
    write,
    bash: (command, options) => call('Bash', { command }, options),
    skill: (skill) => call('Skill', { skill }),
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
  check('a clean tree', r.bash(COMMIT), 'pass');
  r.write('src/a.ts', 'export const a = 2;\n');
  check('another command', r.bash('git status && npm test'), 'pass');
  check('commit only as text', r.bash('echo "git commit"'), 'pass');
  check('a dry run', r.bash('git commit --dry-run -a'), 'pass');
  check('the first commit', r.bash(COMMIT), 'deny');
  check('the same commit repeated', r.bash(COMMIT), 'pass');
  check('another session', r.bash(COMMIT, { session_id: 'other' }), 'deny');
  r.write('src/a.ts', 'export const a = 3;\n');
  check('a further edit', r.bash(COMMIT), 'deny');
}
{
  const r = repo();
  r.write('src/a.ts', 'export const a = 2;\n');
  r.write('src/new.tsx', 'export {};\n');
  check('starting dod', r.skill('frontend-harness:dod'), 'pass');
  check('part of the change after dod', r.bash('git commit -m x src/a.ts'), 'pass');
  r.git('commit', '-qm', 'x', 'src/a.ts');
  check('the rest of the change after dod', r.bash(COMMIT), 'pass');
  r.write('src/new.tsx', 'export const b = 1;\n');
  check('an edit after dod', r.bash(COMMIT), 'deny');
}
{
  const r = repo();
  r.write('src/a.ts', 'export const a = 2;\n');
  r.skill('other-plugin:dod');
  r.skill('dod-notes');
  check('other skills do not count', r.bash(COMMIT), 'deny');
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

fs.rmSync(tmp, { recursive: true, force: true });
if (failed) process.exit(1);
console.log('dod-before-commit: all checks passed');
