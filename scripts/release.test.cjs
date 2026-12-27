// Checks for scripts/release.cjs on throwaway git repositories. Run: node scripts/release.test.cjs
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { bumped, compare, isShipped } = require('./release.cjs');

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

// Pull-request flow: --prepare, --check-pr, --auto-tag, --notes.
function commitFile(dir, file, text, msg = 'feat(skills): change') {
  fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
  fs.writeFileSync(path.join(dir, file), text);
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', msg);
}
const head = (dir) => git(dir, 'rev-parse', 'HEAD').stdout.trim();

expect('shipped: skills, agents, hooks, templates, config, manifests',
  ['skills/dod/SKILL.md', 'agents/a.md', 'hooks/x.cjs', 'templates/t.md', 'config/s.json', '.claude-plugin/marketplace.json'].every(isShipped));
expect('not shipped: tests, fixtures, evals, CI, scripts, docs',
  !['hooks/x.test.cjs', 'skills/pr-review/scripts/test_gh.py', 'skills/pr-review/scripts/fixtures/a.json', 'evals/a/case.yaml',
    '.github/workflows/ci.yml', 'scripts/release.cjs', 'README.md', 'CHANGELOG.md'].some(isShipped));

{
  const dir = makeRepo({ tags: ['v0.3.0'] });
  git(dir, 'checkout', '-q', '-b', 'feature');
  const r = run(dir, '--prepare', 'minor');
  const changelog = fs.readFileSync(path.join(dir, 'CHANGELOG.md'), 'utf8');
  expect('--prepare works off main and writes both manifests', r.status === 0 &&
    version(dir, '.claude-plugin/plugin.json') === '0.4.0' && version(dir, 'package.json') === '0.4.0', r);
  expect('--prepare adds the CHANGELOG heading above the previous one',
    /^# Changelog\n\n## 0\.4\.0 - \d{4}-\d{2}-\d{2}\n[\s\S]*## 0\.3\.0/.test(changelog), changelog);
  expect('--prepare leaves commits to the author', git(dir, 'status', '--porcelain').stdout.trim() !== '');
  expect('--prepare refuses a version that is not greater', run(dir, '--prepare', '0.1.0').status === 1);
}
{
  const dir = makeRepo({ tags: ['v0.3.0'] });
  const base = head(dir);
  commitFile(dir, 'skills/x/SKILL.md', 'x');
  const r = run(dir, '--check-pr', base);
  expect('--check-pr fails a shipped change without a bump', r.status === 1 && /--prepare/.test(r.out) && /skills\/x\/SKILL\.md/.test(r.out), r);
  run(dir, '--prepare', 'patch');
  git(dir, 'commit', '-q', '-am', 'chore(release): bump');
  const ok = run(dir, '--check-pr', base);
  expect('--check-pr passes once the version and CHANGELOG are bumped', ok.status === 0 && /0\.3\.0 -> 0\.3\.1/.test(ok.out), ok);
}
{
  const dir = makeRepo({ tags: ['v0.3.0'] });
  const base = head(dir);
  commitFile(dir, 'README.md', 'docs', 'docs(readme): x');
  commitFile(dir, 'hooks/a.test.cjs', 'test', 'test(hooks): x');
  const r = run(dir, '--check-pr', base);
  expect('--check-pr passes docs and test changes without a bump', r.status === 0 && /no release/.test(r.out), r);
}
{
  const dir = makeRepo({ tags: ['v0.3.0'] });
  const base = head(dir);
  fs.writeFileSync(path.join(dir, '.claude-plugin', 'plugin.json'), '{\n  "version": "0.3.1"\n}\n');
  fs.writeFileSync(path.join(dir, 'package.json'), '{\n  "version": "0.3.1"\n}\n');
  git(dir, 'commit', '-q', '-am', 'chore(release): bump');
  const r = run(dir, '--check-pr', base);
  expect('--check-pr fails a bump without a CHANGELOG section', r.status === 1 && /CHANGELOG/.test(r.out), r);
}
{
  // Stacked PRs: the second PR is checked against the first one's branch, not main.
  const dir = makeRepo({ tags: ['v0.3.0'] });
  git(dir, 'checkout', '-q', '-b', 'first');
  commitFile(dir, 'skills/a/SKILL.md', 'a');
  run(dir, '--prepare', 'minor');
  git(dir, 'commit', '-q', '-am', 'chore(release): 0.4.0');
  const firstHead = head(dir);
  git(dir, 'checkout', '-q', '-b', 'second');
  commitFile(dir, 'skills/b/SKILL.md', 'b');
  expect('stacked: the second PR needs its own bump over the first', run(dir, '--check-pr', firstHead).status === 1);
  run(dir, '--prepare', 'patch');
  git(dir, 'commit', '-q', '-am', 'chore(release): 0.4.1');
  const r = run(dir, '--check-pr', firstHead);
  expect('stacked: 0.4.0 -> 0.4.1 passes against the first branch', r.status === 0 && /0\.4\.0 -> 0\.4\.1/.test(r.out), r);
}
{
  const dir = makeRepo({ tags: ['v0.3.0'] });
  run(dir, '--prepare', 'patch');
  git(dir, 'commit', '-q', '-am', 'chore(release): bump');
  const out = path.join(dir, '..', `gh-output-${path.basename(dir)}`);
  const r = run(dir, '--auto-tag', '--github-output', out);
  expect('--auto-tag tags a new version on HEAD', r.status === 0 && git(dir, 'rev-list', '-n1', 'v0.3.1').stdout.trim() === head(dir), r);
  expect('--auto-tag creates an annotated tag', git(dir, 'cat-file', '-t', 'v0.3.1').stdout.trim() === 'tag');
  expect('--auto-tag reports the tag to GitHub Actions', fs.readFileSync(out, 'utf8') === 'tag=v0.3.1\n');
  const again = run(dir, '--auto-tag');
  expect('--auto-tag does nothing when the tag exists', again.status === 0 && /already exists/.test(again.out), again);
  commitFile(dir, 'skills/x/SKILL.md', 'x');
  const warn = run(dir, '--auto-tag');
  expect('--auto-tag warns about shipped changes without a bump', warn.status === 0 && /::warning::/.test(warn.out), warn);
}
{
  const dir = makeRepo({ tags: ['v0.3.0'], pkgVersion: '0.2.0' });
  fs.writeFileSync(path.join(dir, '.claude-plugin', 'plugin.json'), '{\n  "version": "0.3.1"\n}\n');
  git(dir, 'commit', '-q', '-am', 'chore(release): bump');
  const r = run(dir, '--auto-tag');
  expect('--auto-tag refuses manifests that differ', r.status === 1 && !git(dir, 'tag', '-l', 'v0.3.1').stdout.trim(), r);
}
{
  const dir = makeRepo({ changelog: '## 0.3.0 - 2026-11-21\n\n- one\n- two\n\n## 0.2.0 - 2026-11-20\n\n- old\n' });
  const r = run(dir, '--notes', '0.3.0');
  expect('--notes prints only that section', r.status === 0 && r.out.trim() === '- one\n- two', r);
}

// This repository itself: the two manifests must agree.
expect('plugin.json and package.json of this repo carry the same version',
  version(ROOT, '.claude-plugin/plugin.json') === version(ROOT, 'package.json'));

console.log(failed ? `\n${failed} FAILED` : '\nall passing');
process.exit(failed ? 1 : 0);
