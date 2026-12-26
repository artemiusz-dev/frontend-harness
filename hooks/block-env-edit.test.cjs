// Checks for the block-env-edit PreToolUse hook. Run: node hooks/block-env-edit.test.cjs
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const HOOK = path.join(__dirname, 'block-env-edit.cjs');
const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'fh-env-'));
let failed = 0;

function run(filePath, { config, env = {} } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fh-env-proj-'));
  if (config) {
    fs.mkdirSync(path.join(dir, '.claude'));
    fs.writeFileSync(path.join(dir, '.claude', 'frontend-harness.json'), JSON.stringify(config));
  }
  const result = spawnSync('node', [HOOK], {
    input: JSON.stringify({ tool_input: { file_path: filePath } }),
    encoding: 'utf8',
    env: { ...process.env, CLAUDE_PROJECT_DIR: dir, ...env },
  });
  return result.stdout.includes('"deny"') ? 'deny' : result.stdout.trim() === '' && result.status === 0 ? 'allow' : 'other';
}

const cases = [
  ['deny', '.env', '/p/.env'],
  ['deny', '.env.local', '/p/.env.local'],
  ['deny', '.env.production', '/p/.env.production'],
  ['deny', 'upper-case name', '/p/.ENV'],
  ['deny', 'Windows path', 'C:\\p\\.env.local'],
  ['allow', '.env.example is allowed', '/p/.env.example'],
  ['allow', '.env.sample is allowed', '/p/.env.sample'],
  ['allow', '.env.template is allowed', '/p/.env.template'],
  ['allow', 'a file merely containing "env"', '/p/src/environment.ts'],
  ['allow', 'an unrelated file', '/p/src/app.ts'],
];
for (const [want, label, file] of cases) {
  const got = run(file);
  if (got !== want) failed++;
  console.log(`${got === want ? 'PASS' : 'FAIL'}  want=${want} got=${got}  ${label}`);
}

const custom = [
  ['disabled by config', run('/p/.env', { config: { hooks: { blockEnvEdit: false } } }), 'allow'],
  ['disabled by env var', run('/p/.env', { env: { FRONTEND_HARNESS_BLOCK_ENV_EDIT: '0' } }), 'allow'],
  ['custom pattern', run('/p/secrets.json', { config: { hooks: { envFilePatterns: ['^secrets\\.json$'] } } }), 'deny'],
  ['custom allow list', run('/p/.env.ci', { config: { hooks: { envFileAllow: ['.env.ci'] } } }), 'allow'],
  ['a broken pattern does not crash the hook', run('/p/.env', { config: { hooks: { envFilePatterns: ['('] } } }), 'allow'],
];
for (const [label, got, want] of custom) {
  if (got !== want) failed++;
  console.log(`${got === want ? 'PASS' : 'FAIL'}  want=${want} got=${got}  ${label}`);
}

for (const [label, input] of [['garbage stdin', 'nope'], ['no file_path', '{"tool_input":{}}']]) {
  const r = spawnSync('node', [HOOK], { input, encoding: 'utf8' });
  const ok = r.status === 0 && r.stdout.trim() === '';
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  want=allow  ${label}`);
}
fs.rmSync(empty, { recursive: true, force: true });
console.log(failed ? `\n${failed} FAILED` : '\nall passing');
process.exit(failed ? 1 : 0);
