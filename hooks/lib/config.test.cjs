// Checks for the shared config loader. Run: node hooks/lib/config.test.cjs
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { loadConfig, detectCommands, merge } = require('./config.cjs');

let failed = 0;
const check = (name, ok, detail) => {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  got: ${JSON.stringify(detail)}`}`);
};

function project({ pkg, shared, local, raw = {} } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fh-config-'));
  fs.mkdirSync(path.join(dir, '.claude'));
  if (pkg) fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify(pkg));
  if (shared) fs.writeFileSync(path.join(dir, '.claude', 'frontend-harness.json'), JSON.stringify(shared));
  if (local) fs.writeFileSync(path.join(dir, '.claude', 'frontend-harness.local.json'), JSON.stringify(local));
  for (const [name, body] of Object.entries(raw)) fs.writeFileSync(path.join(dir, '.claude', name), body);
  return dir;
}

{
  const { config, warnings } = loadConfig(project(), {});
  check('defaults: attribution hook is off, env and lint hooks are on',
    config.hooks.noAiAttribution === false && config.hooks.blockEnvEdit && config.hooks.lintFix && warnings.length === 0, config.hooks);
}
{
  const dir = project({ pkg: { scripts: { lint: 'x', 'lint:fix': 'x', 'type-check': 'x', build: 'x', test: 'x' } } });
  const { config } = loadConfig(dir, {});
  check('detects commands from package.json scripts',
    config.commands.lint === 'npm run lint' && config.commands.typecheck === 'npm run type-check' &&
      config.commands.testFile === 'npm run test -- {path}', config.commands);
  check('does not invent commands the project lacks', !('typecheck' in detectCommands(project({ pkg: { scripts: { test: 'x' } } }))));
}
{
  const scripts = { lint: 'x', test: 'x' };
  const withLock = (file) => {
    const dir = project({ pkg: { scripts } });
    fs.writeFileSync(path.join(dir, file), '');
    return detectCommands(dir);
  };
  for (const [file, pm] of [['pnpm-lock.yaml', 'pnpm'], ['yarn.lock', 'yarn'], ['bun.lock', 'bun'], ['bun.lockb', 'bun']]) {
    const commands = withLock(file);
    check(`${file} means ${pm}, with no -- before the test path`,
      commands.lint === `${pm} run lint` && commands.testFile === `${pm} run test {path}`, commands);
  }
  check('package-lock.json means npm', withLock('package-lock.json').testFile === 'npm run test -- {path}');
  const declared = project({ pkg: { scripts, packageManager: 'pnpm@10.0.0' } });
  fs.writeFileSync(path.join(declared, 'package-lock.json'), '');
  check('packageManager beats a lockfile', detectCommands(declared).lint === 'pnpm run lint', detectCommands(declared));

  const root = project({ pkg: {} });
  fs.writeFileSync(path.join(root, 'pnpm-lock.yaml'), '');
  const app = path.join(root, 'packages', 'app');
  fs.mkdirSync(app, { recursive: true });
  fs.writeFileSync(path.join(app, 'package.json'), JSON.stringify({ scripts }));
  check('outside git, a lockfile above the project is ignored', detectCommands(app).lint === 'npm run lint', detectCommands(app));
  fs.mkdirSync(path.join(root, '.git'));
  check('in a repository, a workspace package uses the root lockfile', detectCommands(app).lint === 'pnpm run lint', detectCommands(app));
}
{
  const dir = project({
    pkg: { scripts: { test: 'x' } },
    shared: { commands: { test: 'pnpm test' }, hooks: { noAiAttribution: true }, devServerUrl: 'http://a' },
    local: { devServerUrl: 'http://b', hooks: { lintFix: false } },
  });
  const { config } = loadConfig(dir, {});
  check('shared file beats detection', config.commands.test === 'pnpm test', config.commands);
  check('local file beats shared file', config.devServerUrl === 'http://b', config.devServerUrl);
  check('objects merge key by key', config.hooks.noAiAttribution === true && config.hooks.lintFix === false && config.hooks.blockEnvEdit === true, config.hooks);
}
{
  const dir = project({ shared: { hooks: { noAiAttribution: false } } });
  const { config } = loadConfig(dir, { FRONTEND_HARNESS_NO_AI_ATTRIBUTION: '1', FRONTEND_HARNESS_LINT_FIX: 'off', FRONTEND_HARNESS_DEV_SERVER_URL: 'http://env' });
  check('env vars beat every file', config.hooks.noAiAttribution === true && config.hooks.lintFix === false && config.devServerUrl === 'http://env', config);
  const ignored = loadConfig(dir, { FRONTEND_HARNESS_NO_AI_ATTRIBUTION: 'maybe' }).config;
  check('an unrecognised env value is ignored', ignored.hooks.noAiAttribution === false, ignored.hooks);
}
{
  const dir = project({ raw: { 'frontend-harness.json': '{ not json' } });
  const { config, warnings } = loadConfig(dir, {});
  check('malformed JSON is skipped with a warning, not thrown', config.hooks.blockEnvEdit === true && warnings.length === 1, warnings);
  const arr = project({ raw: { 'frontend-harness.json': '[1,2]' } });
  check('a non-object file is skipped with a warning', loadConfig(arr, {}).warnings.length === 1);
}
{
  const merged = merge({ list: [1, 2], nested: { a: 1 } }, { list: [3], nested: { b: 2 } });
  check('arrays are replaced, objects merged', merged.list.length === 1 && merged.nested.a === 1 && merged.nested.b === 2, merged);
}
{
  const example = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'config', 'frontend-harness.example.json'), 'utf8'));
  const { config, warnings } = loadConfig(project({ shared: example }), {});
  check('the shipped example file loads cleanly', warnings.length === 0 && typeof config.commands === 'object', warnings);
}

{
  // Every key in the example must be one the schema declares (the schema forbids extras).
  const schema = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'config', 'frontend-harness.schema.json'), 'utf8'));
  const example = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'config', 'frontend-harness.example.json'), 'utf8'));
  const unknown = [];
  (function walk(value, node, trail) {
    if (!node.properties || typeof value !== 'object' || Array.isArray(value)) return;
    for (const [key, child] of Object.entries(value)) {
      if (!node.properties[key]) unknown.push(trail + key);
      else walk(child, node.properties[key], trail + key + '.');
    }
  })(example, schema, '');
  check('the example uses only keys the schema declares', unknown.length === 0, unknown);
  const defaultsOutside = [];
  (function walk(defaults, node, trail) {
    for (const [key, child] of Object.entries(defaults)) {
      if (!node.properties || !node.properties[key]) defaultsOutside.push(trail + key);
      else if (child && typeof child === 'object' && !Array.isArray(child)) walk(child, node.properties[key], trail + key + '.');
    }
  })(require('./config.cjs').DEFAULTS, schema, '');
  check('every built-in default is declared in the schema', defaultsOutside.length === 0, defaultsOutside);
}

for (const [name, options, env, expected] of [
  ['the old key still switches the push hook off', { shared: { hooks: { dodBeforeCommit: false } } }, {}, false],
  ['a local new key beats a shared old one', { shared: { hooks: { dodBeforeCommit: false } }, local: { hooks: { dodBeforePush: true } } }, {}, true],
  ['a local old key beats a shared new one', { shared: { hooks: { dodBeforePush: true } }, local: { hooks: { dodBeforeCommit: false } } }, {}, false],
  ['the old env var beats a shared new key', { shared: { hooks: { dodBeforePush: false } } }, { FRONTEND_HARNESS_DOD_BEFORE_COMMIT: '1' }, true],
  ['the new env var beats the old one', {}, { FRONTEND_HARNESS_DOD_BEFORE_PUSH: '1', FRONTEND_HARNESS_DOD_BEFORE_COMMIT: '0' }, true],
]) {
  const { dodBeforePush } = loadConfig(project(options), env).config.hooks;
  check(name, dodBeforePush === expected, dodBeforePush);
}

console.log(failed ? `\n${failed} FAILED` : '\nall passing');
process.exit(failed ? 1 : 0);
