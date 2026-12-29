// Records the verdict of the Definition-of-Done gate. The command itself is the record: the
// `dod-before-commit` hook reads it as it is made. Run it as a command of its own:
//
//   node dod-verdict.cjs "Ready to commit"
const RESULTS = ['Ready to commit', 'Fix suggested but not blocking', 'Fix required'];

const given = process.argv.slice(2).join(' ').trim();
const result = RESULTS.find((r) => r.toLowerCase() === given.toLowerCase());
if (!result) {
  console.error(`Give one of: ${RESULTS.map((r) => `"${r}"`).join(', ')}`);
  process.exit(1);
}
console.log(`DoD verdict: ${result}`);
