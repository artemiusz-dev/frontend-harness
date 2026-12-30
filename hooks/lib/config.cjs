// Shared config loader for the frontend-harness hooks.
//
// Precedence, lowest to highest:
//   built-in defaults
//   -> commands detected from the project's package.json scripts
//   -> <project>/.claude/frontend-harness.json        (committed, shared by the team)
//   -> <project>/.claude/frontend-harness.local.json  (gitignored, personal)
//   -> FRONTEND_HARNESS_* environment variables
//
// Objects merge key by key; arrays and scalars are replaced. A file that is missing or is not valid
// JSON is skipped, and the problem is reported in `warnings` rather than thrown: a hook that crashes
// on a config typo would block every edit.
const fs = require('node:fs');
const path = require('node:path');

const DEFAULTS = {
  commands: {},
  devServerUrl: '',
  paths: {
    tempDir: '.claude/temp',
    knownIssues: '.claude/docs/known-issues.md',
    productDoc: 'docs/PRODUCT.md',
    designDoc: 'docs/DESIGN.md',
    securityDoc: 'docs/SECURITY.md',
    conventionsDoc: '.claude/docs/component-conventions.md', // pre-0.12 setups, read until moved
    relatedRepos: [],
  },
  hooks: {
    blockEnvEdit: true,
    noAiAttribution: false,
    dodBeforePush: true,
    lintFix: true,
    projectDocs: true,
    envFilePatterns: ['^\\.env(\\..+)?$'],
    envFileAllow: ['.env.example', '.env.sample', '.env.template'],
    verifyDocClaims: { enabled: false, indexes: [] },
  },
  review: {
    level: 'auto',
    fullPaths: [],
    effort: 'high',
    sessionReview: true,
    roleCheck: 'minimum, maximum and an intermediate role',
  },
  design: { tokenSources: [], componentLibrary: '', iconSet: '' },
  ticket: { pattern: '[A-Z]+-\\d+' },
  layers: [],
};

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

function merge(base, extra) {
  if (!isObject(base) || !isObject(extra)) return extra === undefined ? base : extra;
  const out = { ...base };
  for (const [key, value] of Object.entries(extra)) {
    out[key] = isObject(value) && isObject(base[key]) ? merge(base[key], value) : value;
  }
  return out;
}

function readJson(file, warnings) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
  try {
    const parsed = JSON.parse(text);
    if (isObject(parsed)) return parsed;
    warnings.push(`${file}: expected a JSON object, ignored.`);
  } catch (error) {
    warnings.push(`${file}: not valid JSON (${error.message}), ignored.`);
  }
  return null;
}

/** `start` and its parents, nearest first, up to the repository root (or `fallbackTop` outside git). */
function dirsUpToRepoRoot(start, fallbackTop = start) {
  const dirs = [];
  for (let dir = path.resolve(start); ; dir = path.dirname(dir)) {
    dirs.push(dir);
    // `.git` is a directory in a clone and a file in a worktree or submodule.
    if (fs.existsSync(path.join(dir, '.git'))) return dirs;
    if (path.dirname(dir) === dir) break;
  }
  // Not a git repository: never pick up files from above the project, such as one in $HOME.
  const top = dirs.indexOf(path.resolve(fallbackTop));
  return dirs.slice(0, top < 0 ? 1 : top + 1);
}

const LOCKFILES = [
  ['pnpm-lock.yaml', 'pnpm'],
  ['yarn.lock', 'yarn'],
  ['bun.lock', 'bun'],
  ['bun.lockb', 'bun'],
  ['package-lock.json', 'npm'],
  ['npm-shrinkwrap.json', 'npm'],
];

/** The nearest `packageManager` field or lockfile decides; workspace packages use the root's. */
function detectPackageManager(projectDir) {
  for (const dir of dirsUpToRepoRoot(projectDir)) {
    const pkg = readJson(path.join(dir, 'package.json'), []);
    const declared = /^(npm|pnpm|yarn|bun)@/.exec((pkg && pkg.packageManager) || '');
    if (declared) return declared[1];
    const lock = LOCKFILES.find(([file]) => fs.existsSync(path.join(dir, file)));
    if (lock) return lock[1];
  }
  return 'npm';
}

/** Fills `commands` from package.json scripts, only for names the project actually defines. */
function detectCommands(projectDir) {
  const pkg = readJson(path.join(projectDir, 'package.json'), []);
  const scripts = (pkg && pkg.scripts) || {};
  const pm = detectPackageManager(projectDir);
  const run = (name) => (scripts[name] ? `${pm} run ${name}` : undefined);
  const first = (...names) => names.map(run).find(Boolean);
  const commands = {
    lint: first('lint'),
    lintFix: first('lint:fix'),
    typecheck: first('typecheck', 'type-check', 'tsc'),
    build: first('build'),
    test: first('test'),
  };
  // Only npm needs `--`; pnpm and Yarn Berry would hand it to the script as an argument.
  if (commands.test) commands.testFile = `${commands.test} ${pm === 'npm' ? '-- ' : ''}{path}`;
  return Object.fromEntries(Object.entries(commands).filter(([, v]) => v));
}

const truthy = (v) => /^(1|true|yes|on)$/i.test(String(v).trim());
const falsy = (v) => /^(0|false|no|off)$/i.test(String(v).trim());

function fromEnv(env) {
  const out = {};
  const flag = (name, assign) => {
    const raw = env[name];
    if (raw === undefined || raw === '') return;
    if (truthy(raw)) assign(true);
    else if (falsy(raw)) assign(false);
  };
  const hooks = {};
  flag('FRONTEND_HARNESS_BLOCK_ENV_EDIT', (v) => (hooks.blockEnvEdit = v));
  flag('FRONTEND_HARNESS_NO_AI_ATTRIBUTION', (v) => (hooks.noAiAttribution = v));
  flag('FRONTEND_HARNESS_DOD_BEFORE_PUSH', (v) => (hooks.dodBeforePush = v));
  flag('FRONTEND_HARNESS_DOD_BEFORE_COMMIT', (v) => (hooks.dodBeforeCommit = v));
  flag('FRONTEND_HARNESS_LINT_FIX', (v) => (hooks.lintFix = v));
  flag('FRONTEND_HARNESS_PROJECT_DOCS', (v) => (hooks.projectDocs = v));
  flag('FRONTEND_HARNESS_VERIFY_DOC_CLAIMS', (v) => (hooks.verifyDocClaims = { enabled: v }));
  if (Object.keys(hooks).length) out.hooks = hooks;
  if (env.FRONTEND_HARNESS_DEV_SERVER_URL) out.devServerUrl = env.FRONTEND_HARNESS_DEV_SERVER_URL;
  if (env.FRONTEND_HARNESS_TEMP_DIR) out.paths = { tempDir: env.FRONTEND_HARNESS_TEMP_DIR };
  return out;
}

function projectDirOf(env = process.env, cwd = process.cwd()) {
  return path.resolve(env.CLAUDE_PROJECT_DIR || cwd);
}

// `hooks.dodBeforeCommit` is the name of `dodBeforePush` before 1.0. It is translated layer by layer, so that
// the higher layer wins whichever name it uses; inside one layer the new name wins.
function renamed(layer) {
  if (!isObject(layer.hooks) || !('dodBeforeCommit' in layer.hooks)) return layer;
  const { dodBeforeCommit, ...hooks } = layer.hooks;
  return { ...layer, hooks: { dodBeforePush: dodBeforeCommit, ...hooks } };
}

function loadConfig(projectDir = projectDirOf(), env = process.env) {
  const warnings = [];
  const dir = path.join(projectDir, '.claude');
  let config = merge(DEFAULTS, { commands: detectCommands(projectDir) });
  for (const name of ['frontend-harness.json', 'frontend-harness.local.json']) {
    const layer = readJson(path.join(dir, name), warnings);
    if (layer) config = merge(config, renamed(layer));
  }
  config = merge(config, renamed(fromEnv(env)));
  return { config, warnings };
}

module.exports = {
  DEFAULTS,
  loadConfig,
  detectCommands,
  detectPackageManager,
  dirsUpToRepoRoot,
  merge,
  projectDirOf,
};
