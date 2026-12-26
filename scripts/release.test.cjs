// Checks for scripts/release.cjs on throwaway git repositories. Run: node scripts/release.test.cjs
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { bumped, compare } = require('./release.cjs');

const SCRIPT = path.join(__dirname, 'release.cjs');
const ROOT = path.resolve(__dirname, '..');
let failed = 0;

function expect(label, ok, detail) {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok ? '' : `  got: ${JSON.stringify(detail)}`}`);
}

const git = (dir, ...args) => spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8' });

function makeRepo({ version = '0.3.0', changelog = '## 0.3.0 - 2026-11-21\n- x\n', tags = [], pkgVersion = version } = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'fh-release-')));
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'config', 'user.email', 'test@example.com');
  git(dir, 'config', 'user.name', 'Test');
  git(dir, 'config', 'commit.gpgsign', 'false');
  git(dir, 'config', 'tag.gpgsign', 'false');
  fs.mkdirSync(path.join(dir, '.claude-plugin'));
  fs.writeFileSync(path.join(dir, '.claude-plugin', 'plugin.json'), `{\n  "name": "x",\n  "version": "${version}"\n}\n`);
  fs.writeFileSync(path.join(dir, 'package.json'), `{\n  "name": "x",\n  "version": "${pkgVersion}"\n}\n`);
  fs.writeFileSync(path.join(dir, 'CHANGELOG.md'), `# Changelog\n\n${changelog}`);
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'chore(init): start');
  for (const t of tags) git(dir, 'tag', '-a', t, '-m', t);
  return dir;
}

function run(dir, ...args) {
  const r = spawnSync(process.execPath, [SCRIPT, '--repo', dir, ...args], { encoding: 'utf8' });
  return { status: r.status, out: r.stdout + r.stderr };
}

function addSection(dir, section) {
  const file = path.join(dir, 'CHANGELOG.md');
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('# Changelog\n\n', `# Changelog\n\n${section}\n`));
  git(dir, 'commit', '-q', '-am', 'docs(changelog): add section');
}

const version = (dir, file) => JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')).version;

expect('bumps patch, minor, major', bumped('0.3.0', 'patch') === '0.3.1' && bumped('0.3.4', 'minor') === '0.4.0' && bumped('0.3.4', 'major') === '1.0.0');
expect('compares numerically, not as text', compare('0.10.0', '0.9.0') > 0);

{
  const dir = makeRepo({ tags: ['v0.3.0'] });
  addSection(dir, '## 0.3.1 - 2026-12-09\n- fix');
  const r = run(dir, '--bump', 'patch', '--no-gates');
  expect('releases: exit 0', r.status === 0, r);
  expect('writes the version into plugin.json and package.json',
    version(dir, '.claude-plugin/plugin.json') === '0.3.1' && version(dir, 'package.json') === '0.3.1');
  expect('commits chore(release): v0.3.1', git(dir, 'log', '-1', '--format=%s').stdout.trim() === 'chore(release): v0.3.1');
  expect('creates an annotated tag', git(dir, 'cat-file', '-t', 'v0.3.1').stdout.trim() === 'tag');
  expect('the tag passes --check-tag', run(dir, '--check-tag').status === 0);
  expect('the tag passes --verify-tag', run(dir, '--verify-tag', 'v0.3.1').status === 0);
  expect('--verify-tag rejects another tag', run(dir, '--verify-tag', 'v0.3.0').status === 1);
}
{
  const dir = makeRepo({ tags: ['v0.3.0'] });
  const r = run(dir, '0.3.1', '--no-gates');
  expect('refuses without a CHANGELOG section', r.status === 1 && /CHANGELOG\.md needs/.test(r.out), r);
}
{
  const dir = makeRepo({ tags: ['v0.3.0'] });
  addSection(dir, '## 0.2.9 - 2026-12-09');
  const r = run(dir, '0.2.9', '--no-gates');
  expect('refuses a version that is not greater', r.status === 1 && /not greater/.test(r.out), r);
}
{
  const dir = makeRepo({ tags: ['v0.3.0'] });
  addSection(dir, '## 0.3.1 - 2026-12-09');
  fs.writeFileSync(path.join(dir, 'stray.txt'), 'x');
  const r = run(dir, '0.3.1', '--no-gates');
  expect('refuses a dirty tree', r.status === 1 && /not clean/.test(r.out), r);
}
{
  const dir = makeRepo({ tags: ['v0.3.0'] });
  addSection(dir, '## 0.3.1 - 2026-12-09');
  git(dir, 'checkout', '-q', '-b', 'feature');
  const r = run(dir, '0.3.1', '--no-gates');
  expect('refuses a branch other than main', r.status === 1 && /release from main/.test(r.out), r);
}
{
  const dir = makeRepo({ tags: ['v0.3.0'] });
  const r = run(dir, '0.3.1', '--bump', 'patch', '--no-gates');
  expect('refuses a version and --bump together', r.status === 1, r);
}
{
  const dir = makeRepo({ tags: ['v0.3.0'], pkgVersion: '0.2.0' });
  addSection(dir, '## 0.3.1 - 2026-12-09');
  const r = run(dir, '0.3.1', '--no-gates');
  expect('refuses when plugin.json and package.json differ', r.status === 1 && /differ/.test(r.out), r);
}
{
  const dir = makeRepo({ changelog: '## 0.3.0 - 2026-11-21\n\n## 0.2.0 - 2026-11-21\n\n## 0.1.0 - 2026-11-20\n', tags: ['v0.1.0', 'v0.3.0'] });
  const r = run(dir, '--check-tag');
  expect('--check-tag names an earlier version that has no tag', r.status === 1 && /v0\.2\.0/.test(r.out), r);
}
{
  const dir = makeRepo({ changelog: '## 0.4.0 - 2026-12-09\n\n## 0.3.0 - 2026-11-21\n', tags: ['v0.3.0'] });
  expect('--check-tag ignores a CHANGELOG section not released yet', run(dir, '--check-tag').status === 0);
}
{
  const dir = makeRepo();
  expect('--check-tag fails when the current version has no tag', run(dir, '--check-tag').status === 1);
}

// This repository itself: the two manifests must agree.
expect('plugin.json and package.json of this repo carry the same version',
  version(ROOT, '.claude-plugin/plugin.json') === version(ROOT, 'package.json'));

console.log(failed ? `\n${failed} FAILED` : '\nall passing');
process.exit(failed ? 1 : 0);
