// Picks how much of the Definition-of-Done gate a diff needs. Run it in the repository under review:
//
//   node dod-level.cjs [--base <ref>]
//
// Without --base the scope is the uncommitted work; with it, everything since the merge base with <ref>, plus
// uncommitted and untracked files. Prints the level, why, and whether the diff changes UI.
//
// `short` is for a small diff that touches nothing risky. Anything else is `full`: a new kind of risk is cheaper
// to over-check than to miss, so every doubt here (an unreadable file, a broken pattern) goes to `full` too.
// `review.level` in the harness config fixes the level; `review.fullPaths` adds path patterns that need `full`.
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { dirsUpToRepoRoot, loadConfig, projectDirOf } = require('../../../hooks/lib/config.cjs');

const MAX_LINES = 50;
const MAX_FILES = 4;

// Docs, data and assets. Every other file counts as source: an unknown kind is measured, not skipped.
const NOT_SOURCE = /\.(?:md|txt|json|ya?ml|toml|lock|snap|svg|png|jpe?g|gif|webp|avif|ico|woff2?|ttf|mp4|webm|pdf)$|(?:^|\/)(?:LICENSE|\.gitignore|\.gitattributes|\.editorconfig)$/i;
const UI = /\.(?:[jt]sx|mdx|vue|svelte|astro|css|scss|sass|less|html)$/i;
// A test folder counts only at the root of the repository or of a package: `features/tests/` may be product code.
const TEST = /(?:^|\/)__(?:tests|mocks)__\/|^(?:(?:apps|packages)\/[^/]+\/)?(?:tests?|e2e|cypress)\/|\.(?:test|spec|stories|cy)\.[^/]+$/i;
const TEST_CASE = /\b(?:it|test|expect|assert)\b\s*[.(]/;
// `role="button"` is accessibility, not access. Any other `role` or `roles` counts.
const ARIA_ROLE = /\brole=(["'])(?:alert|alertdialog|article|banner|button|cell|checkbox|columnheader|combobox|complementary|contentinfo|dialog|document|feed|figure|form|grid|gridcell|group|heading|img|link|list|listbox|listitem|log|main|menu|menubar|menuitem|meter|navigation|none|note|option|presentation|progressbar|radio|radiogroup|region|row|rowgroup|rowheader|search|separator|slider|spinbutton|status|switch|tab|table|tablist|tabpanel|textbox|timer|toolbar|tooltip|tree|treeitem)\1/g;

// Matched against the path, both as written and with camelCase split (`useAuth` reads as `use-Auth`).
const RISKY_PATHS = [
  ['authentication or access', /(?:^|[/._-])(?:o?auth(?:n|z|ent\w*|oriz\w*|\d)?|jwt|password|csrf|login|logout|sign-?(?:in|out|up)|sessions?|tokens?|permissions?|roles?|guards?|private|protected|acl|rbac)(?=[/._-]|$)/i],
  ['API client or middleware', /(?:^|[/._-])(?:interceptors?|middleware|api[/_-]?client|http[/_-]?client|axios|api\/http)(?=[/._-]|$)/i],
  // The request layer by its usual homes: an `api/` folder, `api.ts`, `services/`.
  ['API layer', /(?:^|\/)(?:api|services?)(?:\/|\.[cm]?[jt]s$)|[.-](?:api|service)\.[cm]?[jt]s$/i],
  ['security rules', /(?:^|\/)SECURITY\.md$/i],
  ['gate settings', /(?:^|\/)\.claude\/frontend-harness(?:\.local)?\.json$/],
  ['payment', /(?:^|[/._-])(?:payments?|billing|checkout)(?=[/._-]|$)/i],
  ['dependencies', /(?:^|\/)(?:package\.json|package-lock\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml|yarn\.lock|bun\.lockb?)$/],
  ['build or CI config', /(?:^|\/)(?:\.github\/workflows\/|\.gitlab-ci\.yml$|Dockerfile|[\w.-]+\.config\.[cm]?[jt]s$|tsconfig[\w.-]*\.json$|(?:angular|vercel|turbo|nx)\.json$|(?:jest|babel)\.config\.json$|\.husky\/|\.lintstagedrc[\w.]*$|\.stylelintrc[\w.]*$|\.eslintignore$|netlify\.toml$|\.babelrc|\.npmrc$|\.eslintrc[\w.]*$|\.env(?:\.[\w.-]+)?$)/],
];

// Read in the changed lines, added and removed: taking a check away is as risky as adding one. The list is a
// heuristic, not a proof: `dod` also raises the level for a risk it knows of and this script can't see.
const RISKY_CODE = [
  ['data write', /\bmethod\s*:\s*['"`](?:POST|PUT|PATCH|DELETE)\b|\b(?:axios|api|http|client|\$http)\w*\.(?:post|put|patch|delete)\b|\bsendBeacon\(/i],
  ['form', /<(?:[Ff]orm|Formik|[Ii]nput|[Ss]elect|[Tt]ext[Aa]rea)\b|\bregister\(['"]|\bonSubmit\b|\bhandleSubmit\b|\buse(?:Form|Controller|FieldArray|ActionState)\b|\bformAction\b|\bFormData\b|\bv-model\b|\bngModel\b|\bnew FormGroup\b|\bformBuilder\b|\bngSubmit\b/],
  ['cache or data write', /\b(?:staleTime|gcTime|cacheTime|queryKey|invalidateQueries|setQueryData|removeQueries|providesTags|invalidatesTags|refetchOn\w+|dedupingInterval|useMutation|useSWRMutation|revalidate(?:Path|Tag)?)\b|\benabled\s*:/],
  ['authentication or access', /\b(?:is(?:Admin|Owner|Authenticated|LoggedIn)|currentUser|use(?:Auth|Session)\w*|can(?:Access|Edit|View|Delete|Manage)\w*|has(?:Role|Permission|Access)\w*|authoriz\w*|authenticat\w*|accessToken|refreshToken|signOut|signIn|log(?:out|in))\b|\.admin\b|\bredirect\(/i],
  // Anywhere inside a name (`allowedRoles`, `userRole`, `ADMIN_ROLE`): words that merely contain them are rare.
  ['authentication or access', /role|permission/i],
  ['browser storage or cookies', /\b(?:localStorage|sessionStorage|document\.cookie|cookies?\()/],
  ['raw HTML or code execution', /dangerouslySetInnerHTML|\.innerHTML\b|\[innerHTML\]|\.outerHTML\s*=|insertAdjacentHTML|\bv-html\b|\{@html\b|\beval\(|\bnew Function\(/],
  ['switched-off check', /eslint-disable|@ts-(?:ignore|expect-error|nocheck)|\b(?:it|test|describe)\.(?:skip|skipIf|only|todo|fixme)\b|\b[xf](?:it|describe)\(/],
];

function readScope(cwd, base) {
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
  const from = base ? git('merge-base', base, 'HEAD').trim() : 'HEAD';
  const files = new Map();
  let current = null;
  let inHunk = false;
  const diff = git('-c', 'core.quotePath=false', 'diff', '--no-color', '--no-ext-diff', '--no-renames', '--no-relative', '--no-prefix', '--unified=0', from);
  for (const line of diff.split('\n')) {
    if (line.startsWith('diff --git ')) {
      // With --no-renames and --no-prefix both sides hold the same path.
      const names = line.slice('diff --git '.length);
      const name = names.slice(0, (names.length - 1) / 2);
      current = { added: [], removed: [], deleted: false };
      files.set(name, current);
      inHunk = false;
    } else if (line.startsWith('@@')) inHunk = true;
    else if (!inHunk && line.startsWith('deleted file')) current.deleted = true;
    else if (inHunk && line.startsWith('+')) current.added.push(line.slice(1));
    else if (inHunk && line.startsWith('-')) current.removed.push(line.slice(1));
  }
  const top = git('rev-parse', '--show-toplevel').trim();
  const untracked = execFileSync('git', ['ls-files', '--others', '--exclude-standard', '-z'], { cwd: top, encoding: 'utf8' });
  for (const name of untracked.split('\0').filter(Boolean)) {
    const text = !NOT_SOURCE.test(name) ? fs.readFileSync(path.join(top, name), 'utf8') : '';
    files.set(name, { added: text ? text.replace(/\n$/, '').split('\n') : [], removed: [], deleted: false });
  }
  return files;
}

const splitCase = (name) => name.replace(/([a-z0-9])(?=[A-Z])|([A-Z])(?=[A-Z][a-z])/g, '$1$2-');

function judge(files, review) {
  const reasons = files.size ? [] : ['nothing to measure in this scope (committed work needs --base)'];
  const code = [...files].filter(([name]) => !NOT_SOURCE.test(name));
  const product = code.filter(([name]) => !TEST.test(name));
  const lines = product.reduce((sum, [, f]) => sum + [...f.added, ...f.removed].filter((l) => l.trim()).length, 0);
  if (lines > MAX_LINES) reasons.push(`${lines} changed lines of code (over ${MAX_LINES})`);
  if (product.length > MAX_FILES) reasons.push(`${product.length} changed code files (over ${MAX_FILES})`);

  const own = [];
  for (const source of review.fullPaths || []) {
    try {
      own.push([`review.fullPaths ${source}`, new RegExp(source, 'i')]);
    } catch {
      reasons.push(`review.fullPaths has a broken pattern: ${source}`);
    }
  }
  for (const [name, f] of files) {
    const isTest = TEST.test(name);
    if (isTest && f.deleted) reasons.push(`deleted test: ${name}`);
    if (name === review.securityDoc) reasons.push(`security rules: ${name}`);
    if (!isTest) for (const [why, pattern] of RISKY_PATHS) if (pattern.test(name) || pattern.test(splitCase(name))) reasons.push(`${why}: ${name}`);
    for (const [why, pattern] of own) if (pattern.test(name)) reasons.push(`${why}: ${name}`);
    if (NOT_SOURCE.test(name)) continue;
    const cases = (list) => list.filter((l) => TEST_CASE.test(l)).length;
    if (isTest && !f.deleted && cases(f.removed) > cases(f.added)) reasons.push(`removed test cases or assertions: ${name}`);
    // A test may name roles and forms freely; only a check that was switched off counts there.
    const kinds = isTest ? RISKY_CODE.filter(([why]) => why === 'switched-off check') : RISKY_CODE;
    for (const [why, pattern] of kinds) if ([...f.added, ...f.removed].some((l) => pattern.test(l.replace(ARIA_ROLE, '')))) reasons.push(`${why}: ${name}`);
  }
  const ui = product.some(([name, f]) => UI.test(name) && !f.deleted);
  const measured = reasons.length ? 'full' : 'short';
  // A change to the harness config can't lower the gate that reviews it.
  const ownGate = reasons.some((r) => r.startsWith('gate settings'));
  const fixed = review.level === 'full' || (review.level === 'short' && !ownGate) ? review.level : null;
  return { level: fixed || measured, fixed: Boolean(fixed), reasons: [...new Set(reasons)], lines, files: product.length, ui };
}

/**
 * The config that governs the repository under review: the session's project folder when it lies inside it (a
 * package of a monorepo), else the nearest folder from `cwd` up to the repository root that has one.
 */
function configDir(cwd) {
  const dirs = dirsUpToRepoRoot(fs.realpathSync(cwd));
  const top = dirs[dirs.length - 1];
  const project = fs.realpathSync(projectDirOf());
  if (project === top || project.startsWith(top + path.sep)) dirs.unshift(project);
  const has = (dir) => ['frontend-harness.json', 'frontend-harness.local.json'].some((n) => fs.existsSync(path.join(dir, '.claude', n)));
  return dirs.find(has) || top;
}

function main(argv) {
  const at = argv.indexOf('--base');
  const base = at >= 0 ? argv[at + 1] : '';
  if ((at >= 0 && !base) || argv.length !== (at >= 0 ? 2 : 0)) {
    console.error('usage: dod-level.cjs [--base <ref>]');
    return 1;
  }
  let result;
  try {
    const { config, warnings } = loadConfig(configDir(process.cwd()));
    // A config that can't be read may have held `fullPaths` or `level`.
    result = judge(readScope(process.cwd(), base), { ...config.review, securityDoc: config.paths?.securityDoc });
    if (warnings.length) {
      result.level = 'full';
      result.fixed = false;
      result.reasons.push(...warnings);
    }
  } catch (error) {
    console.log(`level: full\nwhy: the diff could not be measured (${String(error.stderr || error.message).trim().split('\n')[0]})\nui: unknown`);
    return 0;
  }
  const { level, fixed, reasons, lines, files, ui } = result;
  console.log(`level: ${level}${fixed ? ' (set by review.level)' : ''}`);
  if (reasons.length) console.log(`why: ${reasons.slice(0, 8).join('; ')}${reasons.length > 8 ? `; and ${reasons.length - 8} more` : ''}`);
  else console.log(`why: small (${lines} lines in ${files} code files) and nothing risky in it`);
  console.log(`ui: ${ui ? 'yes' : 'no'}`);
  return 0;
}

if (require.main === module) process.exit(main(process.argv.slice(2)));

module.exports = { judge };
