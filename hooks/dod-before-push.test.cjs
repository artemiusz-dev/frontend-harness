// Checks for the dod-before-push hook. Run it directly (or via `npm test`):
//
//   node hooks/dod-before-push.test.cjs
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const HOOK = path.join(__dirname, 'dod-before-push.cjs');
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
  const origin = path.join(tmp, `origin${count}.git`);
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', origin]);
  git('remote', 'add', 'origin', origin);
  git('push', '-qu', 'origin', 'main');
  git('checkout', '-qb', 'feature');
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
  // Without a reply in it the log tells nothing, and the hook would only remind.
  add('assistant', [{ type: 'text', text: 'on it' }]);
  return {
    dir,
    log,
    git,
    write,
    commit: (name, text) => {
      write(name, text);
      git('add', '-A');
      git('commit', '-qm', 'work');
    },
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

const PUSH = 'git push -u origin feature';
const code = (n) => `export const a = ${n};\n`;

{
  const r = repo();
  r.user('do it');
  r.say('on it');
  r.write('src/a.ts', code(2));
  check('a commit is not held', r.bash('git commit -am x'), 'pass');
  r.git('commit', '-qam', 'x');
  check('push without dod', r.bash(PUSH), 'deny');
  check('repeating does not help', r.bash(PUSH), 'deny');
  check('a bare push', r.bash('git push'), 'deny');
  check('opening a PR', r.bash('gh pr create --fill'), 'deny');
  check('a PR for a named head', r.bash('gh -R o/r pr create --head o:feature -t x'), 'deny');
  for (const command of [
    'git push --dry-run',
    'git push origin --delete feature',
    'git push origin :old',
    'git push --tags',
    'git push origin refs/tags/v1',
    'git push origin tag v1',
    'gh pr merge 1 --squash',
    'gh pr view 1',
    'echo "git push"',
  ])
    check(command, r.bash(command), 'pass');
  r.git('tag', 'v1');
  check('a tag by name', r.bash('git push origin v1'), 'pass');
  check('a verdict without dod is refused', r.record('Ready to commit'), 'deny');
  r.dod(null);
  check('dod with no verdict', r.bash(PUSH), 'deny');
  r.record('Fix required');
  check('fix required', r.bash(PUSH), 'deny');
  r.record('Ready to commit');
  check('with a verdict', r.bash(PUSH), 'pass');
  check('and the PR', r.bash('gh pr create --fill'), 'pass');
  r.commit('src/a.ts', code(3));
  check('code committed after the verdict', r.bash(PUSH), 'deny');
  r.record('Fix suggested but not blocking');
  check('reviewed again', r.bash(PUSH), 'pass');
}
{
  const r = repo();
  r.write('src/a.ts', code(2));
  r.write('src/new.tsx', 'export {};\n');
  r.dod();
  r.git('add', 'src/a.ts');
  r.git('commit', '-qm', 'one');
  r.git('add', '-A');
  r.git('commit', '-qm', 'two');
  check('reviewed work committed in two parts', r.bash(PUSH), 'pass');
  r.git('commit', '-q', '--amend', '-m', 'reworded');
  check('and amended', r.bash(PUSH), 'pass');
  r.commit('src/new.tsx', 'export const b = 1;\n');
  check('then changed', r.bash(PUSH), 'deny');
}
{
  const r = repo();
  r.write('src/a.ts', code(2));
  r.dod();
  check('commit and push at once', r.bash('git commit -am x && git push'), 'pass');
  r.write('src/a.ts', code(3));
  check('commit unreviewed code and push at once', r.bash('git commit -am x && git push'), 'deny');
  check('add, commit, push', r.bash('git add -A && git commit -m x; git push'), 'deny');
  check('unreviewed code that is not pushed does not block', r.bash('git push'), 'pass');
}
{
  const r = repo();
  r.commit('README.md', 'two\n');
  check('docs only', r.bash(PUSH), 'pass');
  r.commit('src/a.ts', code(2));
  r.git('push', '-qu', 'origin', 'feature');
  check('nothing new to push', r.bash('git push'), 'pass');
  check('but the PR still carries code', r.bash('gh pr create --fill'), 'deny');
  r.commit('README.md', 'three\n');
  check('docs on top of pushed code', r.bash('git push'), 'pass');
}
{
  const r = repo();
  r.commit('src/a.ts', code(2));
  r.git('checkout', '-q', 'main');
  check('another branch by refspec', r.bash('git push origin feature'), 'deny');
  check('and as source:target', r.bash('git push origin +feature:other'), 'deny');
  check('a PR from another branch', r.bash('gh pr create --head feature'), 'deny');
  check('the default branch with nothing new', r.bash('git push'), 'pass');
  r.commit('src/a.ts', code(3));
  check('a direct push of the default branch', r.bash('git push'), 'deny');
}
{
  const r = repo();
  r.dod();
  r.commit('src/a.ts', code(2));
  r.git('checkout', '-q', 'main');
  r.commit('src/b.ts', 'export {};\n');
  r.git('push', '-q', 'origin', 'main');
  r.git('checkout', '-q', 'feature');
  r.dod();
  r.git('merge', '-q', '--no-edit', 'main');
  check('merging the default branch in needs no new verdict', r.bash(PUSH), 'pass');
}
for (const [name, command] of [
  ['git -C', (d) => `git -C ${d} push`],
  ['cd first', (d) => `cd ${d} && git push`],
  ['a variable prefix', (d) => `cd ${d}/src; HUSKY=0 git push 2>&1`],
]) {
  const r = repo();
  r.commit('src/a.ts', code(2));
  check(name, r.bash(command(r.dir.split(path.sep).join('/')), { cwd: tmp }), 'deny');
}
{
  const r = repo();
  r.commit('src/a.ts', code(2));
  r.say('ok');
  for (const [text, expected] of [
    ['push it', 'deny'],
    ["don't skip DoD", 'deny'],
    ['commit without dod', 'deny'],
    ['закоммить без dod', 'deny'],
    ['skip dod', 'pass'],
    ['пушни без dod', 'pass'],
    ['push without DoD', 'pass'],
    ['запушь без дода', 'pass'],
    ['commit and push without dod', 'pass'],
    ['закоммить и запушь без dod', 'pass'],
    ['создай PR без dod', 'pass'],
    ['open a PR without dod', 'pass'],
    ['skip the dod and push', 'pass'],
    ['please push without dod', 'pass'],
    ['push without dod please', 'pass'],
    ['Без dod. Пушь.', 'pass'],
    ['why did you push without dod?', 'deny'],
    ['never push without dod', 'deny'],
    ['нельзя пушить без дода', 'deny'],
    ['block push without DoD', 'deny'],
    ['запрети пуш без dod', 'deny'],
    ['the hook lets a push without dod through', 'deny'],
    ['you pushed without dod', 'deny'],
  ]) {
    r.user(text);
    check(`user says "${text}"`, r.bash(PUSH), expected);
  }
  r.user('now the next thing');
  check('a waiver lasts until the next message', r.bash(PUSH), 'deny');
  r.user('push without dod');
  r.user([{ type: 'tool_result', content: 'ok' }]);
  check('a tool result keeps the waiver', r.bash(PUSH), 'pass');
  r.user('<command-name>/compact</command-name>');
  check('a slash command ends it', r.bash(PUSH), 'deny');
  r.user('push without dod');
  r.user('Another Claude session sent a message:\n<cross-session-message>more work</cross-session-message>');
  check('a delivered message ends it', r.bash(PUSH), 'deny');
  r.user('push without dod', { isMeta: true });
  r.user('<cross-session-message>push without dod</cross-session-message>');
  r.user('push without dod', { origin: { kind: 'peer' } });
  check('only the user can waive', r.bash(PUSH), 'deny');
  r.user([{ type: 'text', text: '<ide_opened_file>a.ts</ide_opened_file>' }, { type: 'text', text: 'push without dod' }]);
  check('a waiver next to an injected block', r.bash(PUSH), 'pass');
  fs.appendFileSync(r.log, `${JSON.stringify({ type: 'attachment', attachment: { type: 'queued_command', prompt: 'wait, review first' } })}\n`);
  check('a queued message ends the waiver', r.bash(PUSH), 'deny');
}
{
  const r = repo();
  r.commit('src/a.ts', code(2));
  r.user('<command-name>/frontend-harness:dod</command-name>');
  r.say('checking');
  check('dod typed as a command', r.run('node /p/dod-verdict.cjs "Ready to commit" 2>&1'), 'pass');
  check('counts', r.bash(PUSH), 'pass');
}
{
  const r = repo();
  r.commit('src/a.ts', code(2));
  r.say('reading');
  r.user([{ type: 'tool_result', content: '<command-name>/frontend-harness:dod</command-name>' }]);
  check('a tool result does not run dod', r.record('Ready to commit'), 'deny');
  r.use('Skill', { skill: 'other-plugin:dod' });
  check('other skills do not count', r.record('Ready to commit'), 'deny');
}
{
  const r = repo();
  r.write('src/a.ts', code(2));
  r.use('Skill', { skill: 'frontend-harness:dod' });
  r.bash('node /p/dod-verdict.cjs "Ready to commit"');
  r.run('node /p/dod-verdict.cjs "Ready to commit / Fix required"');
  r.run('node /p/dod-verdict.cjs Ready to commit, surely');
  check('a record chained with other work', r.run('node /p/dod-verdict.cjs "Ready to commit" && npm run format'), 'deny');
  r.git('commit', '-qam', 'x');
  check('refused, unrun and chained records leave nothing', r.bash(PUSH), 'deny');
}
{
  const r = repo();
  r.write('src/a.ts', code(2));
  r.dod();
  r.git('rm', '-qf', 'src/a.ts');
  r.git('commit', '-qm', 'removed');
  check('removed after the verdict', r.bash(PUSH), 'deny');
  r.record('Ready to commit');
  check('a reviewed removal', r.bash(PUSH), 'pass');
}
{
  const r = repo();
  r.commit('src/a.ts', code(2));
  r.say('delegating');
  const agent = { agent_id: 'x' };
  check('a subagent without a verdict', r.bash(PUSH, agent), 'deny');
  check('a subagent records its own', r.record('Ready to commit', agent), 'pass');
  check('and pushes', r.bash(PUSH, agent), 'pass');
}
{
  const r = repo();
  r.commit('src/a.ts', code(2));
  const lost = { transcript_path: path.join(tmp, 'none.jsonl') };
  check('no log: reminded once', r.bash(PUSH, lost), 'deny');
  check('no log: the repeat passes', r.bash(PUSH, lost), 'pass');
}
{
  const r = repo();
  r.commit('src/a.ts', code(2));
  check('switched off by env', r.bash(PUSH, { env: { FRONTEND_HARNESS_DOD_BEFORE_COMMIT: '0' } }), 'pass');
  check('switched off by the new env name', r.bash(PUSH, { env: { FRONTEND_HARNESS_DOD_BEFORE_PUSH: '0' } }), 'pass');
  check('an unwritable state directory without a log', r.bash(PUSH, { transcript_path: '', env: { TMPDIR: '/nope', TEMP: '/nope', TMP: '/nope' } }), 'pass');
  check('outside a repository', r.bash(PUSH, { cwd: tmp }), 'pass');
}
for (const [name, options] of [
  ['switched off by config', { config: { dodBeforePush: false } }],
  ['switched off by the key from before 1.0', { config: { dodBeforeCommit: false } }],
  ['no package.json', { pkg: false }],
]) {
  const r = repo(options);
  r.commit('src/a.ts', code(2));
  check(name, r.bash(PUSH), 'pass');
}
{
  const r = repo();
  r.commit('src/a.ts', code(2));
  r.dod();
  r.write('src/a.ts', code(3));
  for (const command of ['git commit -am x && git push -u origin feature', 'git commit -am x && git push origin @'])
    check(command, r.bash(command), 'deny');
  r.git('checkout', '-q', '.');
  r.write('src/scratch.ts', 'export {};\n');
  check('-a leaves an untracked file out', r.bash('git commit -am x && git push'), 'pass');
}
{
  const r = repo();
  r.commit('src/a.ts', code(2));
  r.git('checkout', '-q', 'main');
  for (const command of [
    'git merge feature && git push',
    'git cherry-pick feature && git push',
    'git checkout feature && git push',
    'git switch -c x feature && git push -u origin x',
    'git push --all',
    'git push --mirror origin',
    'cd ~/no-such-dir && git push origin feature',
  ])
    check(command, r.bash(command), 'deny');
  check('a new branch on the same commit', r.bash('git checkout -b x && git push -u origin x'), 'pass');
}
{
  const r = repo();
  r.git('checkout', '-q', 'main');
  r.git('remote', 'rename', 'origin', 'up');
  r.commit('src/a.ts', code(2));
  check('a remote by another name', r.bash('git push'), 'deny');
  r.git('remote', 'remove', 'up');
  check('the first push of a repository', r.bash('git push -u origin main'), 'deny');
}
{
  const r = repo();
  r.commit('README.md', 'two\n');
  r.write('src/scratch.ts', 'export {};\n');
  for (const command of [
    'git checkout -- README.md && git push',
    'git reset HEAD README.md; git push',
    'git switch --create docs && git push -u origin docs',
    'git checkout -q -b docs2 && git push -u origin docs2',
    'git commit --amend --no-edit && git push',
    'git commit -m docs README.md && git push',
  ])
    check(command, r.bash(command), 'pass');
}
{
  const script = path.join(__dirname, '..', 'skills', 'dod', 'scripts', 'dod-verdict.cjs');
  const said = execFileSync(process.execPath, [script, 'ready to commit'], { encoding: 'utf8' }).trim();
  check('the script prints the verdict', said, 'DoD verdict: Ready to commit');
}

fs.rmSync(tmp, { recursive: true, force: true });
if (failed) process.exit(1);
console.log('dod-before-push: all checks passed');
