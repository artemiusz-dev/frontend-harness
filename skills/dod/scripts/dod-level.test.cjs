// Checks for dod-level.cjs. Run: node skills/dod/scripts/dod-level.test.cjs
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SCRIPT = path.join(__dirname, 'dod-level.cjs');
let failed = 0;
function check(name, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `\n      ${detail}`}`);
  if (!ok) failed++;
}

const repo = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'fh-level-')));
const git = (...args) => execFileSync('git', args, { cwd: repo, stdio: 'pipe' });
const write = (file, text) => {
  fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
  fs.writeFileSync(path.join(repo, file), text);
};
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(?:FRONTEND_HARNESS_|CLAUDE_PROJECT_DIR)/.test(k)));
const run = (...args) => spawnSync(process.execPath, [SCRIPT, ...args], { cwd: repo, encoding: 'utf8', env });
const reset = () => {
  git('checkout', '-q', '-f', 'main');
  git('clean', '-qfd');
};
/** Applies `files` to a clean tree and returns the script's output. */
function given(files, ...args) {
  reset();
  for (const [file, text] of Object.entries(files)) text === null ? fs.rmSync(path.join(repo, file)) : write(file, text);
  return run(...args).stdout;
}
const isFull = (out, why) => /^level: full/.test(out) && out.includes(why);
const isShort = (out) => /^level: short/.test(out);

git('init', '-q', '-b', 'main');
git('config', 'user.name', 'Dev');
git('config', 'user.email', 'dev@example.com');
write('package.json', '{ "name": "x" }\n');
write('src/price.ts', 'export const price = 1;\n');
write('src/Card.tsx', 'export const Card = () => <p>a</p>;\n');
write('src/gate.ts', 'export const show = hasPermission("edit");\n');
write('src/price.test.ts', 'test("price", () => {});\n');
write('README.md', 'x\n');
git('add', '-A');
git('commit', '-qm', 'init');

let out = given({ 'src/price.ts': 'export const price = 2;\n' });
check('a one-line change is short', isShort(out) && out.includes('ui: no'), out);
out = given({ 'src/Card.tsx': 'export const Card = () => <p>b</p>;\n' });
check('a one-line component change is short and marked as UI', isShort(out) && out.includes('ui: yes'), out);
out = given({ 'README.md': 'y\n'.repeat(500) });
check('docs do not count as code', isShort(out) && out.includes('0 lines'), out);
out = given({ 'src/price.ts': 'export const a = 1;\n'.repeat(60) });
check('a large diff is full', isFull(out, 'changed lines'), out);
out = given(Object.fromEntries([1, 2, 3, 4, 5].map((n) => [`src/n${n}.ts`, 'export {};\n'])));
check('many files are full, untracked ones included', isFull(out, '5 changed code files'), out);
out = given({ 'src/price.test.ts': 'test("price", () => {});\n'.repeat(80) });
check('a long test file alone stays short', isShort(out), out);

out = given({ 'src/auth/index.ts': 'export {};\n' });
check('a path about auth is full', isFull(out, 'authentication or access: src/auth/index.ts'), out);
out = given({ 'src/author-list.ts': 'export {};\nexport const payroll = 1;\n' });
check('words that only contain a risky one do not count', isShort(out), out);
out = given({ 'src/LoginForm.ts': 'export {};\n' });
check('camelCase names are read by word', isFull(out, 'authentication or access: src/LoginForm.ts'), out);
out = given({ 'src/Card.tsx': 'export const Card = () => <p role="note">a</p>;\n' });
check('an ARIA role is not an access role', isShort(out), out);
out = given({ 'src/useOrders.ts': 'export const q = { staleTime: 5 };\n' });
check('cache settings are full', isFull(out, 'cache or data write: src/useOrders.ts'), out);
out = given({ 'src/Card.tsx': 'export const Card = () => <form onSubmit={save} />;\n' });
check('a form is full', isFull(out, 'form: src/Card.tsx'), out);
out = given({ 'src/gate.ts': 'export const show = true;\n' });
check('a removed access check is full', isFull(out, 'authentication or access: src/gate.ts'), out);
out = given({ 'package.json': '{ "name": "x", "dependencies": {} }\n' });
check('a change to package.json is full', isFull(out, 'dependencies: package.json'), out);
out = given({ 'src/price.test.ts': 'test.skip("price", () => {});\n' });
check('a skipped test is full', isFull(out, 'switched-off check'), out);
out = given({ 'src/price.test.ts': 'test("roles", () => { expect(hasRole("admin")); });\n' });
check('a test may name roles', isShort(out), out);
out = given({ 'src/price.test.ts': null });
check('a deleted test is full', isFull(out, 'deleted test'), out);

const risky = {
  'src/api/client.ts': 'export {};\n',
  'src/PrivateRoute.tsx': 'export {};\n',
  'src/ACLGuard.ts': 'export {};\n',
  'src/billing/a.ts': 'export {};\n',
  'vite.config.ts': 'export default {};\n',
  '.env.production': 'A=1\n',
  'src/api/users.ts': 'export {};\n',
  'src/lib/api.ts': 'export {};\n',
  '.husky/pre-commit': 'true\n',
  '.claude/frontend-harness.local.json': '{}\n',
};
for (const [file, text] of Object.entries(risky)) {
  out = given({ [file]: text });
  check(`${file} is full`, isFull(out, file), out);
}
for (const line of [
  '<Form onFinish={save}>', '<input v-model="name">', 'useMutation(save)', 'if (user.isOwner) show()',
  'if (!user) redirect("/")', 'localStorage.setItem("a", b)', 'el.insertAdjacentHTML("beforeend", x)', 'xit("a", f)',
  'fetch("/x", { method: "POST" })', 'axios.post("/a", b)', '<Input {...register("a")} />', 'fdescribe("a", f)',
]) {
  out = given({ 'src/price.ts': `${line}\n` });
  check(`${line} is full`, /^level: full/.test(out), out);
}

for (const [file, text] of Object.entries({
  'src/users/usersApi.ts': 'export {};\n',
  'src/user.service.ts': 'export {};\n',
  'src/lib/jwt.ts': 'export {};\n',
  'src/features/tests/TestEditor.tsx': '<form onSubmit={save} />\n',
  'src/schema.graphql': 'type A { b: Int }\n'.repeat(60),
})) {
  out = given({ [file]: text });
  check(`${file} is full`, /^level: full/.test(out), out);
}
out = given({ 'src/Card.tsx': 'export const Card = () => <Can roles={["admin"]}><p>a</p></Can>;\n' });
check('a roles prop is access', isFull(out, 'authentication or access'), out);
out = given({ 'src/Card.tsx': '<RequireRole role="guest" />\n' });
check('a role that is not an ARIA role is access', isFull(out, 'authentication or access'), out);
for (const line of ['<Gate allowedRoles={list} />', '<Can requiredRole="viewer" />', 'if (userRole >= 1) show()', 'if (x === ROLE_ADMIN) show()', 'if (x === ADMIN_ROLE) show()', 'allow(REQUIRED_PERMISSIONS)', 'if (u.user_role === 1) show()']) {
  out = given({ 'src/price.ts': `${line}\n` });
  check(`${line} is full`, isFull(out, 'authentication or access'), out);
}
out = given({ 'src/price.ts': 'window.scroll(0, 0); const payroll = 1; el.scrollTop = 2;\n' });
check('scroll and payroll are not roles', isShort(out), out);
out = given({ 'src/price.test.ts': '// nothing left\n' });
check('removed test cases are full', isFull(out, 'removed test cases'), out);
out = given({ 'docs/SECURITY.md': '# Security\n' });
check('a change to the security rules is full', isFull(out, 'security rules'), out);

const CONFIG = '.claude/frontend-harness.json';
const small = { 'src/price.ts': 'export const price = 2;\n' };
out = given({ ...small, [CONFIG]: '{ "review": { "level": "full" } }' });
check('review.level full wins over a small diff', /^level: full \(set by review\.level\)/.test(out), out);
out = given({ 'src/auth/index.ts': 'export {};\n', [CONFIG]: '{ "review": { "level": "short" } }' });
check('a diff cannot lower its own gate', isFull(out, 'gate settings'), out);
reset();
write(CONFIG, '{ "review": { "level": "short" } }');
git('add', '-A');
git('commit', '-qm', 'config');
write('src/auth/index.ts', 'export {};\n');
out = run().stdout;
check('a committed review.level short is obeyed, and the risk is still named', /^level: short \(set/.test(out) && out.includes('src/auth/index.ts'), out);
git('reset', '-q', '--hard', 'HEAD~1');
out = given({ ...small, [CONFIG]: '{ "review": { "fullPaths": ["^src/price"] } }' });
check('review.fullPaths adds a path', isFull(out, 'review.fullPaths ^src/price'), out);
out = given({ ...small, [CONFIG]: '{ "review": { "fullPaths": ["("] } }' });
check('a broken pattern leads to full', isFull(out, 'broken pattern'), out);
out = given({ ...small, [CONFIG]: '{ broken' });
check('a config that is not JSON leads to full', isFull(out, 'not valid JSON'), out);
reset();
write('apps/web/.claude/frontend-harness.json', '{ "review": { "level": "full" } }');
write('src/price.ts', 'export const price = 2;\n');
out = spawnSync(process.execPath, [SCRIPT], { cwd: repo, encoding: 'utf8', env: { ...env, CLAUDE_PROJECT_DIR: path.join(repo, 'apps/web') } }).stdout;
check('the config of the session project inside a monorepo is read', /^level: full \(set/.test(out), out);

reset();
git('checkout', '-q', '-b', 'feat');
write('src/a b.ts', 'export const q = { queryKey: ["a"] };\n');
git('add', '-A');
git('commit', '-qm', 'feat');
check('without --base committed work is not measured, so full', isFull(run().stdout, 'nothing to measure'), run().stdout);
out = run('--base', 'main').stdout;
check('--base takes the commits of the branch, paths with spaces included', isFull(out, 'cache or data write: src/a b.ts'), out);
fs.mkdirSync(path.join(repo, 'sub'));
out = spawnSync(process.execPath, [SCRIPT, '--base', 'main'], { cwd: path.join(repo, 'sub'), encoding: 'utf8', env }).stdout;
check('it works from a subfolder', isFull(out, 'cache or data write: src/a b.ts'), out);
out = run('--base', 'nowhere').stdout;
check('an unknown base leads to full', isFull(out, 'could not be measured'), out);
check('a wrong argument is an error', run('--nope').status === 1);

fs.rmSync(repo, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
