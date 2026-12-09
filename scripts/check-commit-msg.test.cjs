// Checks for scripts/check-commit-msg.cjs. Run: node scripts/check-commit-msg.test.cjs
const { check } = require('./check-commit-msg.cjs');

let failed = 0;
function expect(label, ok, detail) {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok ? '' : `  got: ${JSON.stringify(detail)}`}`);
}
const passes = (msg) => check(msg).errors.length === 0;

expect('accepts type(scope): subject', passes('fix(hooks): ignore global eslint\n\nbody'));
expect('accepts a breaking-change marker', passes('feat(config)!: rename review.effort'));
expect('accepts a scope with / . _ -', passes('docs(templates/conventions): add react_query.md'));
expect('rejects a subject without scope', !passes('feat: add release script'));
expect('rejects an unknown type', !passes('feature(hooks): x'));
expect('rejects an uppercase scope', !passes('fix(Hooks): x'));
expect('rejects a subject over 72 characters', !passes(`fix(hooks): ${'x'.repeat(61)}`));
expect('accepts a subject of exactly 72 characters', passes(`fix(hooks): ${'x'.repeat(60)}`));
expect('rejects an empty message', !passes('\n# comment only\n'));
expect('ignores git comment lines before the subject', passes('# Please enter\nfix(hooks): x'));
for (const s of ['Merge branch main', 'Revert "fix(hooks): x"', 'fixup! fix(hooks): x', 'squash! x']) {
  expect(`exempts ${s.split(' ')[0]}`, passes(s));
}
{
  const r = check('fix(hooks): x.');
  expect('a trailing period is a note, not an error', r.errors.length === 0 && r.notes.length === 1, r);
}

console.log(failed ? `\n${failed} FAILED` : '\nall passing');
process.exit(failed ? 1 : 0);
