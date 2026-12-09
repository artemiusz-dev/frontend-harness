#!/usr/bin/env node
// Enables the git hooks in .githooks for this clone only:  node scripts/dev-setup.cjs
// --check reports the state without changing anything.
'use strict';

const { spawnSync } = require('node:child_process');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const git = (...args) => spawnSync('git', ['-C', root, ...args], { encoding: 'utf8' });

const current = (git('config', '--local', 'core.hooksPath').stdout || '').trim();
if (process.argv.includes('--check')) {
  const ok = current === '.githooks';
  console.log(ok ? 'dev-setup: hooks enabled (.githooks)' : `dev-setup: hooks not enabled (core.hooksPath=${current || 'unset'})`);
  process.exit(ok ? 0 : 1);
}
const r = git('config', '--local', 'core.hooksPath', '.githooks');
if (r.status !== 0) {
  console.error(`dev-setup: ${r.stderr.trim()}`);
  process.exit(1);
}
console.log('dev-setup: git hooks enabled from .githooks (commit-msg, pre-push)');
