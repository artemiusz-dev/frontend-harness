// PostToolUse (Edit|Write): runs `eslint --fix` on touched JS/TS files and `stylelint --fix` on
// touched CSS/SCSS files, using the project's own installed linter and config.
//
// The plugin is active in every project, so every "nothing to do" case exits silently: no
// package.json, no linter installed, no linter config, a file outside the project. It only speaks
// when a linter ran and could not fix everything. Turn it off with `hooks.lintFix: false`.
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { dirsUpToRepoRoot, loadConfig, projectDirOf } = require('./lib/config.cjs');

const ESLINT_FILES = [
  /^eslint\.config\.(js|mjs|cjs|ts|mts|cts)$/,
  /^\.eslintrc(\.(js|cjs|mjs|json|yaml|yml))?$/,
];
const STYLELINT_FILES = [
  /^\.stylelintrc(\.(js|cjs|mjs|json|yaml|yml))?$/,
  /^stylelint\.config\.(js|mjs|cjs)$/,
];

// The nearest directory at or above the file that has a package.json, or null.
function findPackageRoot(filePath) {
  let dir = path.dirname(filePath);
  while (!fs.existsSync(path.join(dir, 'package.json'))) {
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
  return dir;
}

function hasLinterConfig(root, linter) {
  let entries;
  try {
    entries = fs.readdirSync(root);
  } catch {
    return false;
  }
  const patterns = linter === 'eslint' ? ESLINT_FILES : STYLELINT_FILES;
  if (entries.some((name) => patterns.some((re) => re.test(name)))) return true;
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    return linter === 'eslint' ? Boolean(pkg.eslintConfig) : Boolean(pkg.stylelint);
  } catch {
    return false;
  }
}

// Finds <dir>/node_modules/<pkg> walking up from the package root, the way Node resolves a
// project dependency (hoisted workspace installs included), but without NODE_PATH or the global
// folders that require.resolve also consults: a globally installed linter is not the project's.
function resolveBin(pkg, root) {
  let dir = root;
  for (;;) {
    const pkgJsonPath = path.join(dir, 'node_modules', pkg, 'package.json');
    if (fs.existsSync(pkgJsonPath)) {
      const pkgJson = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8'));
      const binRelative =
        typeof pkgJson.bin === 'string' ? pkgJson.bin : pkgJson.bin[pkg];
      return path.join(path.dirname(pkgJsonPath), binRelative);
    }
    const parent = path.dirname(dir);
    if (parent === dir) throw new Error(`${pkg} is not installed`);
    dir = parent;
  }
}

function report(additionalContext) {
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext },
    }),
  );
}

let input = '';
process.stdin.on('data', (chunk) => (input += chunk));
process.stdin.on('end', () => {
  let filePath;
  try {
    filePath = JSON.parse(input).tool_input?.file_path;
  } catch {
    process.exit(0);
  }
  if (!filePath) process.exit(0);

  const isScript = /\.(ts|tsx|js|jsx|mjs|cjs|mts|cts)$/.test(filePath);
  const isStyle = /\.(css|scss)$/.test(filePath);
  if (!isScript && !isStyle) process.exit(0);

  const projectDir = projectDirOf();
  if (!loadConfig(projectDir).config.hooks.lintFix) process.exit(0);

  // Files outside this project have their own tooling.
  const absolute = path.resolve(filePath);
  const relative = path.relative(projectDir, absolute);
  if (relative.startsWith('..') || path.isAbsolute(relative)) process.exit(0);

  const root = findPackageRoot(absolute);
  if (!root) process.exit(0);

  const linter = isScript ? 'eslint' : 'stylelint';
  // A monorepo often keeps one config at its root. The linter runs from the config's directory, which
  // is what ESLint resolves a flat config's `files` and `ignores` against.
  const configDir = dirsUpToRepoRoot(root, projectDir).find((dir) => hasLinterConfig(dir, linter));
  if (!configDir) process.exit(0);

  let binPath;
  try {
    binPath = resolveBin(linter, root);
  } catch {
    process.exit(0); // linter not installed in this project
  }

  const result = spawnSync(
    process.execPath,
    [binPath, '--fix', '--', absolute],
    {
      cwd: configDir,
      encoding: 'utf-8',
      // Default is 1 MB; a lint run that exceeds it gets killed with status null
      // and would fall through the status check below with no diagnostic.
      maxBuffer: 10 * 1024 * 1024,
      timeout: 60_000,
    },
  );

  if (result.error) {
    report(`${linter} --fix failed to run on ${filePath}: ${result.error.message}`);
    process.exit(0);
  }

  if (result.status !== 0) {
    const output = [result.stdout, result.stderr].filter(Boolean).join('\n').trim();
    if (output) {
      report(`${linter} --fix could not auto-fix everything in ${filePath}:\n${output}`);
    }
  }
  process.exit(0);
});
