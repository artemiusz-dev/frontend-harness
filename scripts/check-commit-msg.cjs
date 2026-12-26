#!/usr/bin/env node
// commit-msg hook helper: the subject must read `type(scope): subject`.
//
//   node scripts/check-commit-msg.cjs <message-file>
//
// Fails (exit 1) on an empty message, a subject over 72 characters, or a subject that is not
// `type(scope): subject` with a type from TYPES and a scope (lowercase letters, digits, . _ / -).
// An optional `!` before the colon marks a breaking change. Merge, Revert, fixup! and squash!
// subjects are exempt. A subject ending in a period gets a note but passes.
'use strict';

const fs = require('node:fs');

const MAX_SUBJECT = 72;
const TYPES = ['feat', 'fix', 'docs', 'test', 'chore', 'refactor', 'perf', 'build', 'ci', 'revert'];
const CONVENTIONAL = new RegExp(`^(${TYPES.join('|')})\\(([a-z0-9][a-z0-9._/-]*)\\)!?: \\S`);
const EXEMPT = /^(Merge |Revert |fixup! |squash! )/;

// Returns { errors, notes } for a full commit message.
function check(message) {
  const lines = message.split('\n').filter((l) => !l.startsWith('#'));
  const subject = (lines.find((l) => l.trim() !== '') || '').trim();
  const errors = [];
  const notes = [];
  if (!subject) return { errors: ['empty commit message'], notes };
  if (subject.length > MAX_SUBJECT) errors.push(`subject is ${subject.length} characters, the limit is ${MAX_SUBJECT}`);
  if (EXEMPT.test(subject)) return { errors, notes };
  if (!CONVENTIONAL.test(subject)) {
    errors.push(`subject must be \`type(scope): subject\`, type one of ${TYPES.join(' ')}, scope required (got: ${subject})`);
  }
  if (subject.endsWith('.')) notes.push('subject ends with a period');
  return { errors, notes };
}

if (require.main === module) {
  const file = process.argv[2];
  if (!file) {
    console.error('usage: check-commit-msg.cjs <message-file>');
    process.exit(2);
  }
  const { errors, notes } = check(fs.readFileSync(file, 'utf8'));
  for (const n of notes) console.error(`commit-msg: note: ${n}`);
  for (const e of errors) console.error(`commit-msg: ${e}`);
  process.exit(errors.length ? 1 : 0);
}

module.exports = { check, MAX_SUBJECT, TYPES };
