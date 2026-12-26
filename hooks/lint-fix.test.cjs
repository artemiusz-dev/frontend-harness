// Checks for the lint-fix PostToolUse hook. Run: node hooks/lint-fix.test.cjs
//
// Uses a fake `eslint`/`stylelint` package whose bin only records that it ran, so the checks do not
// depend on a real linter being installed. The point is the decision logic: when the hook runs a
// linter and, above all, when it stays silent in a project that is not set up for it.
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const HOOK = path.join(__dirname, 'lint-fix.cjs');
let failed = 0;

function makeProject({ pkg = {}, files = [], linters = [], localConfig, noPackageJson = false } = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'fh-lint-')));
  if (!noPackageJson) fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'p', ...pkg }));
  for (const f of files) fs.writeFileSync(path.join(dir, f), '{}');
  for (const linter of linters) {
    const pkgDir = path.join(dir, 'node_modules', linter);
    fs.mkdirSync(path.join(pkgDir, 'bin'), { recursive: true });
    fs.writeFileSync(path.join(pkgDir, 'package.json'), JSON.stringify({ name: linter, version: '0.0.0', bin: { [linter]: 'bin/run.js' } }));
    fs.writeFileSync(
      path.join(pkgDir, 'bin', 'run.js'),
      `require('fs').writeFileSync(require('path').join(process.cwd(), 'ran-${linter}.txt'), process.argv.slice(2).join(' '));` +
        (process.env.FH_FAKE_LINT_FAIL ? 'process.stderr.write("1 problem");process.exit(1);' : ''),
    );
  }
  if (localConfig) {
    fs.mkdirSync(path.join(dir, '.claude'));
    fs.writeFileSync(path.join(dir, '.claude', 'frontend-harness.json'), JSON.stringify(localConfig));
  }
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  return dir;
}

function run(dir, file, env = {}) {
  const r = spawnSync('node', [HOOK], {
    input: JSON.stringify({ tool_input: { file_path: path.isAbsolute(file) ? file : path.join(dir, file) } }),
    encoding: 'utf8',
    env: { ...process.env, CLAUDE_PROJECT_DIR: dir, ...env },
  });
  return { status: r.status, out: r.stdout, ran: (name) => fs.existsSync(path.join(dir, `ran-${name}.txt`)) };
}

function expect(label, ok, detail) {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok ? '' : `  got: ${JSON.stringify(detail)}`}`);
}

{
  const dir = makeProject({ files: ['eslint.config.js'], linters: ['eslint'] });
  const r = run(dir, 'src/a.ts');
  expect('runs eslint --fix on a .ts file when config and linter exist', r.ran('eslint') && r.status === 0, r);
  expect('passes --fix and the file path to the linter',
    /^--fix -- .*src[\\/]a\.ts$/.test(fs.readFileSync(path.join(dir, 'ran-eslint.txt'), 'utf8')));
}
for (const ext of ['js', 'jsx', 'tsx', 'mjs', 'cjs']) {
  const dir = makeProject({ files: ['eslint.config.js'], linters: ['eslint'] });
  expect(`covers .${ext}`, run(dir, `src/a.${ext}`).ran('eslint'));
}
for (const cfg of ['.eslintrc.json', '.eslintrc.cjs', '.eslintrc']) {
  const dir = makeProject({ files: [cfg], linters: ['eslint'] });
  expect(`detects legacy config ${cfg}`, run(dir, 'src/a.ts').ran('eslint'));
}
{
  const dir = makeProject({ pkg: { eslintConfig: { root: true } }, linters: ['eslint'] });
  expect('detects the eslintConfig key in package.json', run(dir, 'src/a.ts').ran('eslint'));
}
{
  const dir = makeProject({ files: ['.stylelintrc.json'], linters: ['stylelint'] });
  expect('runs stylelint --fix on .scss', run(dir, 'src/a.scss').ran('stylelint'));
  expect('and on .css', run(dir, 'src/a.css').ran('stylelint'));
}
{
  const dir = makeProject({ files: ['eslint.config.js'], linters: ['eslint'] });
  const r = run(dir, 'src/a.ts', { FRONTEND_HARNESS_LINT_FIX: '0' });
  expect('env var turns it off', !r.ran('eslint'), r);
}
{
  const dir = makeProject({ files: ['eslint.config.js'], linters: ['eslint'], localConfig: { hooks: { lintFix: false } } });
  expect('config turns it off', !run(dir, 'src/a.ts').ran('eslint'));
}

// Silent cases: the plugin runs in every project, so these must neither run nor print.
{
  const dir = makeProject({ noPackageJson: true, files: ['eslint.config.js'] });
  const r = run(dir, 'src/a.ts');
  expect('silent without package.json', r.status === 0 && r.out === '' && !r.ran('eslint'), r);
}
{
  const dir = makeProject({ linters: ['eslint'] });
  const r = run(dir, 'src/a.ts');
  expect('silent when the project has no eslint config', r.status === 0 && r.out === '' && !r.ran('eslint'), r);
}
{
  const dir = makeProject({ files: ['eslint.config.js'] });
  const r = run(dir, 'src/a.ts');
  expect('silent when the linter is not installed', r.status === 0 && r.out === '', r);
}
{
  // A linter reachable only through NODE_PATH (a global install) is not the project's own.
  const global = makeProject({ linters: ['eslint'] });
  const dir = makeProject({ files: ['eslint.config.js'] });
  const r = run(dir, 'src/a.ts', { NODE_PATH: path.join(global, 'node_modules') });
  expect('silent when eslint is only reachable via NODE_PATH', r.status === 0 && r.out === '' && !r.ran('eslint'), r);
}
{
  // Workspace install: the linter is hoisted to the monorepo root, the edited file is in a package.
  const dir = makeProject({ files: ['eslint.config.js'], linters: ['eslint'] });
  const pkgDir = path.join(dir, 'packages', 'app');
  fs.mkdirSync(path.join(pkgDir, 'src'), { recursive: true });
  fs.writeFileSync(path.join(pkgDir, 'package.json'), '{"name":"app"}');
  fs.writeFileSync(path.join(pkgDir, 'eslint.config.js'), '{}');
  const r = run(dir, 'packages/app/src/a.ts');
  expect('finds a linter hoisted to a parent node_modules', fs.existsSync(path.join(pkgDir, 'ran-eslint.txt')), r);
}
{
  // One config at the monorepo root, none in the package.
  const monorepo = (configs) => {
    const dir = makeProject({ files: configs, linters: ['eslint', 'stylelint'] });
    const app = path.join(dir, 'packages', 'app');
    fs.mkdirSync(path.join(app, 'src'), { recursive: true });
    fs.writeFileSync(path.join(app, 'package.json'), '{"name":"app"}');
    return { dir, app };
  };
  const a = monorepo(['eslint.config.js', '.stylelintrc.json']);
  expect('uses the root eslint config for a workspace package, from the root', run(a.dir, 'packages/app/src/a.ts').ran('eslint'));
  expect('and the root stylelint config', run(a.dir, 'packages/app/src/a.scss').ran('stylelint'));

  const b = monorepo(['eslint.config.js']);
  const target = path.join(b.app, 'src', 'a.ts');
  run(b.app, target);
  const ranAtRoot = () => fs.existsSync(path.join(b.dir, 'ran-eslint.txt'));
  expect('outside git, ignores a config above the project', !ranAtRoot());
  fs.mkdirSync(path.join(b.dir, '.git'));
  run(b.app, target);
  expect('session started in a package still finds the repository root config', ranAtRoot());
}
{
  const dir = makeProject({ files: ['eslint.config.js'], linters: ['eslint'] });
  expect('ignores file types it does not lint', !run(dir, 'README.md').ran('eslint') && !run(dir, 'src/a.json').ran('eslint'));
}
{
  const dir = makeProject({ files: ['eslint.config.js'], linters: ['eslint'] });
  const outside = path.join(os.tmpdir(), 'elsewhere', 'a.ts');
  expect('ignores files outside the project', !run(dir, outside).ran('eslint'));
}
{
  const dir = makeProject({ files: ['eslint.config.js'], linters: ['eslint'] });
  const r = spawnSync('node', [HOOK], { input: 'not json', encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: dir } });
  expect('garbage stdin exits quietly', r.status === 0 && r.stdout === '');
}

// A linter that exits non-zero with output is reported back to the model.
{
  process.env.FH_FAKE_LINT_FAIL = '1';
  const dir = makeProject({ files: ['eslint.config.js'], linters: ['eslint'] });
  delete process.env.FH_FAKE_LINT_FAIL;
  const r = run(dir, 'src/a.ts');
  expect('reports leftover problems as additionalContext', r.status === 0 && /could not auto-fix everything/.test(r.out) && /1 problem/.test(r.out), r);
}

console.log(failed ? `\n${failed} FAILED` : '\nall passing');
process.exit(failed ? 1 : 0);
