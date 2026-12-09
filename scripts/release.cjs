#!/usr/bin/env node
// Cut a release: version bump, release commit and annotated tag (Node standard library only).
//
//   node scripts/release.cjs 0.4.0                 release this version
//   node scripts/release.cjs --bump patch          next patch/minor/major from plugin.json
//   node scripts/release.cjs 0.4.0 --push          also push main and the tag to origin
//   node scripts/release.cjs --check-tag           every released version up to plugin.json's has a tag,
//                                                  and the current one is an ancestor of HEAD
//   node scripts/release.cjs --verify-tag v0.4.0   CI: tag == plugin.json == package.json, CHANGELOG has it
//
// Flow: write the `## X.Y.Z - YYYY-MM-DD` section in CHANGELOG.md and commit it with the work. This
// script refuses to run unless the tree is clean, the branch is main, the tag does not exist yet, the
// version is greater than the current one and the CHANGELOG section exists. It runs `npm test`
// (skip with --no-gates, for tests only), writes the version into .claude-plugin/plugin.json and
// package.json, commits `chore(release): vX.Y.Z` and creates an annotated tag. Nothing is pushed
// unless --push is given; --push sends main and the tag in one command so a tag is never left behind.
'use strict';

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const SEMVER = /^(\d+)\.(\d+)\.(\d+)$/;
const VERSION_LINE = /("version"\s*:\s*")([^"]+)(")/;
const SECTION = /^## (\d+\.\d+\.\d+) - \d{4}-\d{2}-\d{2}\s*$/gm;

class ReleaseError extends Error {}

function git(repo, args, { check = true } = {}) {
  const r = spawnSync('git', ['-C', repo, ...args], { encoding: 'utf8' });
  if (check && r.status !== 0) {
    throw new ReleaseError(`git ${args.join(' ')} failed: ${(r.stderr || '').trim()}`);
  }
  return { ok: r.status === 0, out: (r.stdout || '').trim() };
}

const manifests = (repo) => [
  path.join(repo, '.claude-plugin', 'plugin.json'),
  path.join(repo, 'package.json'),
];

function versionOf(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8')).version;
}

function currentVersion(repo) {
  return versionOf(manifests(repo)[0]);
}

function parse(version) {
  const m = SEMVER.exec(version || '');
  if (!m) throw new ReleaseError(`version must look like 1.2.3 (got ${JSON.stringify(version)})`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

function compare(a, b) {
  const [x, y] = [parse(a), parse(b)];
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
}

function bumped(version, part) {
  const [a, b, c] = parse(version);
  const next = { major: `${a + 1}.0.0`, minor: `${a}.${b + 1}.0`, patch: `${a}.${b}.${c + 1}` }[part];
  if (!next) throw new ReleaseError(`--bump takes patch, minor or major (got ${JSON.stringify(part)})`);
  return next;
}

function changelogVersions(repo) {
  const text = fs.readFileSync(path.join(repo, 'CHANGELOG.md'), 'utf8');
  return [...text.matchAll(SECTION)].map((m) => m[1]);
}

const tagExists = (repo, tag) => git(repo, ['tag', '-l', tag], { check: false }).out !== '';

function checkSynced(repo) {
  const [plugin, pkg] = manifests(repo).map(versionOf);
  if (plugin !== pkg) {
    throw new ReleaseError(`plugin.json (${plugin}) and package.json (${pkg}) versions differ`);
  }
}

function checkTag(repo) {
  const version = currentVersion(repo);
  const missing = changelogVersions(repo)
    .filter((v) => compare(v, version) <= 0)
    .filter((v) => !tagExists(repo, `v${v}`));
  if (!tagExists(repo, `v${version}`) && !missing.includes(version)) missing.unshift(version);
  if (missing.length) {
    throw new ReleaseError(
      `no tag for ${missing.map((v) => `v${v}`).join(', ')}. Run \`git fetch --tags\`, ` +
        `or release with scripts/release.cjs`,
    );
  }
  if (!git(repo, ['merge-base', '--is-ancestor', `v${version}`, 'HEAD'], { check: false }).ok) {
    throw new ReleaseError(`tag v${version} is not an ancestor of HEAD`);
  }
}

function verifyTag(repo, tag) {
  checkSynced(repo);
  const version = currentVersion(repo);
  if (tag !== `v${version}`) throw new ReleaseError(`tag ${tag} does not match plugin.json version ${version}`);
  if (!changelogVersions(repo).includes(version)) {
    throw new ReleaseError(`CHANGELOG.md has no '## ${version} - YYYY-MM-DD' section`);
  }
}

function gates(repo) {
  console.log('release: running npm test');
  const r = spawnSync(process.execPath, [path.join(repo, 'scripts', 'run-tests.cjs')], { cwd: repo, stdio: 'inherit' });
  if (r.status !== 0) throw new ReleaseError('gate failed: npm test');
}

function release(repo, version, { runGates, push, allowBranch }) {
  const current = currentVersion(repo);
  if (compare(version, current) <= 0) {
    throw new ReleaseError(`${version} is not greater than the current version ${current}`);
  }
  const tag = `v${version}`;
  if (tagExists(repo, tag)) throw new ReleaseError(`tag ${tag} already exists`);
  if (git(repo, ['status', '--porcelain']).out) throw new ReleaseError('working tree is not clean: commit or stash first');
  const branch = git(repo, ['rev-parse', '--abbrev-ref', 'HEAD']).out;
  if (branch !== 'main' && !allowBranch) {
    throw new ReleaseError(`release from main (on ${branch}); use --allow-branch to override`);
  }
  if (!changelogVersions(repo).includes(version)) {
    throw new ReleaseError(`CHANGELOG.md needs a '## ${version} - YYYY-MM-DD' section first`);
  }
  if (runGates) gates(repo);
  for (const file of manifests(repo)) {
    const text = fs.readFileSync(file, 'utf8');
    fs.writeFileSync(file, text.replace(VERSION_LINE, `$1${version}$3`));
    git(repo, ['add', path.relative(repo, file)]);
  }
  git(repo, ['commit', '-q', '-m', `chore(release): ${tag}`]);
  git(repo, ['tag', '-a', tag, '-m', `frontend-harness ${version}`]);
  console.log(`release: committed and tagged ${tag} (not pushed)`);
  if (push) {
    git(repo, ['push', 'origin', branch, tag]);
    console.log(`release: pushed ${branch} and ${tag} to origin`);
  } else {
    console.log(`release: push when ready:  git push origin ${branch} ${tag}`);
  }
}

function parseArgs(argv) {
  const a = { flags: new Set(), positional: [] };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--bump' || arg === '--verify-tag' || arg === '--repo') a[arg.slice(2)] = argv[++i];
    else if (arg.startsWith('--')) a.flags.add(arg.slice(2));
    else a.positional.push(arg);
  }
  return a;
}

function main(argv) {
  const a = parseArgs(argv);
  const repo = path.resolve(a.repo || path.join(__dirname, '..'));
  const known = new Set(['push', 'no-gates', 'allow-branch', 'check-tag', 'help']);
  const unknown = [...a.flags].filter((f) => !known.has(f));
  try {
    if (a.flags.has('help')) {
      console.log(fs.readFileSync(__filename, 'utf8').split('\n').slice(1, 17).map((l) => l.replace(/^\/\/ ?/, '')).join('\n'));
      return 0;
    }
    if (unknown.length) throw new ReleaseError(`unknown option --${unknown[0]}`);
    if (a.flags.has('check-tag')) {
      checkTag(repo);
      console.log(`release: v${currentVersion(repo)} and every earlier released version are tagged`);
      return 0;
    }
    if (a['verify-tag']) {
      verifyTag(repo, a['verify-tag']);
      console.log(`release: ${a['verify-tag']} matches plugin.json, package.json and CHANGELOG`);
      return 0;
    }
    const [version] = a.positional;
    if (Boolean(version) === Boolean(a.bump)) throw new ReleaseError('give a version or --bump, not both');
    checkSynced(repo);
    release(repo, version || bumped(currentVersion(repo), a.bump), {
      runGates: !a.flags.has('no-gates'),
      push: a.flags.has('push'),
      allowBranch: a.flags.has('allow-branch'),
    });
  } catch (err) {
    if (!(err instanceof ReleaseError)) throw err;
    console.error(`release: ${err.message}`);
    return 1;
  }
  return 0;
}

if (require.main === module) process.exit(main(process.argv.slice(2)));

module.exports = { bumped, compare, parse };
