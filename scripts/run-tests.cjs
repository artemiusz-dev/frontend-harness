// Runs every *.test.cjs under hooks/, scripts/ and skills/ as its own process and fails if any of them does.
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

function collect(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return collect(full);
    return entry.name.endsWith('.test.cjs') ? [full] : [];
  });
}

const root = path.resolve(__dirname, '..');
let failed = 0;
const files = ['hooks', 'scripts', 'skills'].flatMap((dir) => collect(path.join(root, dir))).sort();
for (const file of files) {
  console.log(`\n# ${path.relative(root, file)}`);
  const result = spawnSync(process.execPath, [file], { stdio: 'inherit' });
  if (result.status !== 0) failed++;
}
console.log(failed ? `\n${failed} test file(s) FAILED` : '\nall test files passed');
process.exit(failed ? 1 : 0);
