#!/usr/bin/env node
// Versions and tags for this plugin (Node standard library only).
//
// Normal flow: a pull request that changes what the plugin ships bumps the version itself, and the
// tag follows on its own when it reaches main.
//
//   node scripts/release.cjs --prepare minor       on any branch: write the next patch/minor/major (or an
//                                                  explicit X.Y.Z) into plugin.json and package.json and
//                                                  add its `## X.Y.Z - YYYY-MM-DD` heading to CHANGELOG.md
//   node scripts/release.cjs --check-pr <base>     CI on a PR: a change to shipped files needs a greater
//                                                  version, synced manifests and a CHANGELOG section
//   node scripts/release.cjs --auto-tag --push     CI on main: tag the plugin.json version if it has no
//                                                  tag yet (annotated, on HEAD) and push the tag
//   node scripts/release.cjs --notes 0.4.0         print that version's CHANGELOG section (release notes)
//   node scripts/release.cjs --verify-tag v0.4.0   tag == plugin.json == package.json, CHANGELOG has it
//   node scripts/release.cjs --check-tag           every released version up to plugin.json's has a tag
//
// Manual fallback on main, without a pull request: `node scripts/release.cjs --bump patch [--push]`
// checks a clean tree, main, a new greater version and its CHANGELOG section, runs `npm test` (skip
// with --no-gates, for tests only), writes both manifests, commits `chore(release): vX.Y.Z` and tags.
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

// What the plugin installs for its users. Tests, fixtures, evals, CI and docs do not need a release.
const SHIPPED = /^(agents|skills|hooks|templates|config|\.claude-plugin)\//;
const NOT_SHIPPED = /(\.test\.cjs$|(^|\/)test_[^/]*\.py$|(^|\/)fixtures\/)/;
const isShipped = (file) => SHIPPED.test(file) && !NOT_SHIPPED.test(file);

function versionAt(repo, rev) {
  const r = git(repo, ['show', `${rev}:.claude-plugin/plugin.json`], { check: false });
  if (!r.ok) throw new ReleaseError(`cannot read plugin.json at ${rev}`);
  return JSON.parse(r.out).version;
}

function changelogSection(repo, version) {
  const text = fs.readFileSync(path.join(repo, 'CHANGELOG.md'), 'utf8');
  const lines = text.split('\n');
  const start = lines.findIndex((l) => new RegExp(`^## ${version.replace(/\./g, '\\.')} - `).test(l));
  if (start < 0) throw new ReleaseError(`CHANGELOG.md has no '## ${version} - YYYY-MM-DD' section`);
  let end = lines.findIndex((l, i) => i > start && l.startsWith('## '));
  if (end < 0) end = lines.length;
  return lines.slice(start + 1, end).join('\n').trim();
}

function today() {
  return new Date().toISOString().slice(0, 10);
}

function writeVersion(repo, version) {
  for (const file of manifests(repo)) {
    const text = fs.readFileSync(file, 'utf8');
    fs.writeFileSync(file, text.replace(VERSION_LINE, `$1${version}$3`));
  }
}

function prepare(repo, target) {
  checkSynced(repo);
  const current = currentVersion(repo);
  const version = SEMVER.test(target) ? target : bumped(current, target);
  if (compare(version, current) <= 0) {
    throw new ReleaseError(`${version} is not greater than the current version ${current}`);
  }
  writeVersion(repo, version);
  const file = path.join(repo, 'CHANGELOG.md');
  if (!changelogVersions(repo).includes(version)) {
    const text = fs.readFileSync(file, 'utf8');
    const heading = `## ${version} - ${today()}\n\n- \n\n`;
    const at = text.search(/^## /m);
    fs.writeFileSync(file, at < 0 ? `${text.trimEnd()}\n\n${heading}` : text.slice(0, at) + heading + text.slice(at));
    console.log(`release: ${current} -> ${version}; describe the change under '## ${version}' in CHANGELOG.md`);
  } else {
    console.log(`release: ${current} -> ${version}; CHANGELOG.md already has its section`);
  }
}

// Returns a one-line verdict; throws when the PR must not merge as it is.
function checkPr(repo, base) {
  checkSynced(repo);
  const before = versionAt(repo, base);
  const after = currentVersion(repo);
  const changed = git(repo, ['diff', '--name-only', `${base}...HEAD`]).out.split('\n').filter(Boolean);
  const shipped = changed.filter(isShipped);
  if (after === before) {
    if (shipped.length) {
      throw new ReleaseError(
        `shipped files changed but the version is still ${before}: ${shipped.slice(0, 5).join(', ')}` +
          `${shipped.length > 5 ? ', ...' : ''}. Run \`node scripts/release.cjs --prepare patch|minor|major\`, ` +
          `describe the change in CHANGELOG.md and commit both`,
      );
    }
    return `no shipped files changed; version stays ${before}, no release`;
  }
  if (compare(after, before) <= 0) throw new ReleaseError(`version ${after} is not greater than ${before} on the base`);
  if (tagExists(repo, `v${after}`)) {
    throw new ReleaseError(`tag v${after} already exists: another change released it. Bump again with --prepare`);
  }
  if (!changelogVersions(repo).includes(after)) {
    throw new ReleaseError(`CHANGELOG.md has no '## ${after} - YYYY-MM-DD' section`);
  }
  return `${before} -> ${after}; v${after} is tagged when this reaches main`;
}

// Tags HEAD with the plugin.json version unless that tag exists. Returns the new tag or null.
function autoTag(repo, { push }) {
  const version = currentVersion(repo);
  const tag = `v${version}`;
  if (tagExists(repo, tag)) {
    const shipped = git(repo, ['diff', '--name-only', tag, 'HEAD']).out.split('\n').filter(isShipped);
    if (shipped.length) {
      console.log(`::warning::shipped files changed since ${tag} without a version bump: ${shipped.slice(0, 5).join(', ')}`);
    }
    console.log(`release: ${tag} already exists, nothing to tag`);
    return null;
  }
  verifyTag(repo, tag);
  git(repo, ['tag', '-a', tag, '-m', `frontend-harness ${version}`]);
  console.log(`release: tagged HEAD as ${tag}`);
  if (push) {
    git(repo, ['push', 'origin', tag]);
    console.log(`release: pushed ${tag}`);
  }
  return tag;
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
  writeVersion(repo, version);
  for (const file of manifests(repo)) git(repo, ['add', path.relative(repo, file)]);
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
    if (['--bump', '--verify-tag', '--repo', '--prepare', '--check-pr', '--notes', '--github-output'].includes(arg)) {
      a[arg.slice(2)] = argv[++i];
    }
    else if (arg.startsWith('--')) a.flags.add(arg.slice(2));
    else a.positional.push(arg);
  }
  return a;
}

function main(argv) {
  const a = parseArgs(argv);
  const repo = path.resolve(a.repo || path.join(__dirname, '..'));
  const known = new Set(['push', 'no-gates', 'allow-branch', 'check-tag', 'auto-tag', 'help']);
  const unknown = [...a.flags].filter((f) => !known.has(f));
  try {
    if (a.flags.has('help')) {
      console.log(fs.readFileSync(__filename, 'utf8').split('\n').slice(1, 22).map((l) => l.replace(/^\/\/ ?/, '')).join('\n'));
      return 0;
    }
    if (unknown.length) throw new ReleaseError(`unknown option --${unknown[0]}`);
    if (a.prepare) {
      prepare(repo, a.prepare);
      return 0;
    }
    if (a['check-pr']) {
      console.log(`release: ${checkPr(repo, a['check-pr'])}`);
      return 0;
    }
    if (a.notes) {
      console.log(changelogSection(repo, a.notes));
      return 0;
    }
    if (a.flags.has('auto-tag')) {
      const tag = autoTag(repo, { push: a.flags.has('push') });
      if (a['github-output']) fs.appendFileSync(a['github-output'], `tag=${tag || ''}\n`);
      return 0;
    }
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

module.exports = { bumped, compare, isShipped, parse };
