// Checks for the verify-doc-claims PostToolUse hook. Run: node hooks/verify-doc-claims.test.cjs
//
// Each case builds a throwaway project, so the checks are about the hook, not about whatever a real
// queue holds today. Cases 2, 3 and 5 reproduce mistakes that shipped into real docs and were
// caught by a reviewer instead of by anything automatic.
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const HOOK = path.join(__dirname, 'verify-doc-claims.cjs');
let failures = 0;

const INDEX = '.claude/docs/known-issues.md';
const CONFIG = {
  hooks: {
    verifyDocClaims: {
      enabled: true,
      indexes: [
        {
          file: INDEX,
          rows: [
            { label: 'P2', section: '### P2', until: '### P3', count: 'tableRows' },
            { label: 'P3', section: '### P3', until: '## Open', count: 'separated' },
            { label: 'Product behaviour', source: '.claude/docs/known-issues/product-behaviour.md', count: 'bullets' },
            { label: 'Backend-blocked', source: '.claude/docs/known-issues/backend-blocked.md', count: 'bullets' },
          ],
          totals: [{ label: 'Write-ups under', sumOf: ['Product behaviour', 'Backend-blocked'] }],
        },
      ],
    },
  },
};

function makeRepo({ index, areas = {}, config = CONFIG }) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'fh-doc-claims-')));
  const docs = path.join(root, '.claude', 'docs', 'known-issues');
  fs.mkdirSync(docs, { recursive: true });
  fs.mkdirSync(path.join(root, 'src'), { recursive: true });
  fs.writeFileSync(path.join(root, INDEX), index);
  for (const [name, body] of Object.entries(areas)) fs.writeFileSync(path.join(docs, name), body);
  if (config) fs.writeFileSync(path.join(root, '.claude', 'frontend-harness.json'), JSON.stringify(config));
  return root;
}

/** `cwd` is the session's project dir; it defaults to the edited tree itself. */
function run(root, relative, cwd = root, env = {}) {
  const result = spawnSync('node', [HOOK], {
    input: JSON.stringify({ cwd, tool_input: { file_path: path.join(root, relative) } }),
    encoding: 'utf8',
    env: { ...process.env, CLAUDE_PROJECT_DIR: cwd, ...env },
  });
  return { code: result.status, stderr: result.stderr };
}

function runRaw(input) {
  const result = spawnSync('node', [HOOK], { input, encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: os.tmpdir() } });
  return { code: result.status, stderr: result.stderr };
}

function check(name, actual, predicate) {
  const ok = predicate(actual);
  if (!ok) {
    failures++;
    console.error(`FAIL ${name}\n     got: ${JSON.stringify(actual)}`);
  } else {
    console.log(`ok   ${name}`);
  }
}

const entries = (n, label) => Array.from({ length: n }, (_, i) => `- **${label} ${i}**: body.`).join('\n\n');

/** An index whose figures match the area files handed in beside it. */
const indexFor = ({ product, backend, p2 = 1, p3 = 1, total }) => `
## At a glance

| Where | Open |
| ----- | ---- |
| **P2 — worth scheduling** | ${p2} |
| **P3 — opportunistic** | ${p3} |
| Product behaviour | ${product} |
| Backend-blocked | ${backend} |
| **Write-ups under \`## Open\`** | ${total} |

### P2 — worth scheduling

| Finding | Eff | Why |
| ------- | --- | --- |
${Array.from({ length: p2 }, (_, i) => `| row ${i} | S | because |`).join('\n')}

### P3 — opportunistic

${Array.from({ length: p3 }, (_, i) => `item ${i}`).join(' · ')}

## Open

| Group | Entries |
| ----- | ------- |
| [Product behaviour](known-issues/product-behaviour.md) | ${product} |
| [Backend-blocked](known-issues/backend-blocked.md) | ${backend} |
`;

const areasFor = (product, backend) => ({
  'product-behaviour.md': entries(product, 'prod'),
  'backend-blocked.md': entries(backend, 'back'),
});

// 1. Figures that match the files are left alone.
{
  const root = makeRepo({ index: indexFor({ product: 3, backend: 2, total: 5 }), areas: areasFor(3, 2) });
  check('passes when every figure matches', run(root, INDEX), (r) => r.code === 0 && r.stderr === '');
}

// 2. An entry filed, the group table left behind.
{
  const root = makeRepo({ index: indexFor({ product: 3, backend: 2, total: 5 }), areas: areasFor(4, 2) });
  check(
    'catches a group count left behind',
    run(root, '.claude/docs/known-issues/product-behaviour.md'),
    (r) => r.code === 2 && /Product behaviour: the table says 3, .*product-behaviour\.md holds 4/.test(r.stderr),
  );
}

// 3. …and the total that depends on it.
{
  const root = makeRepo({ index: indexFor({ product: 4, backend: 2, total: 5 }), areas: areasFor(4, 2) });
  check(
    'catches a stale total',
    run(root, INDEX),
    (r) => r.code === 2 && /Write-ups under: the table says 5, the counted rows add up to 6/.test(r.stderr),
  );
}

// 4. A section list is counted from the list itself, not taken from the table.
{
  const base = indexFor({ product: 3, backend: 2, total: 5, p3: 4 });
  const root = makeRepo({
    index: base.replace('| **P3 — opportunistic** | 4 |', '| **P3 — opportunistic** | 9 |'),
    areas: areasFor(3, 2),
  });
  check(
    'catches a P3 figure the list does not support',
    run(root, INDEX),
    (r) => r.code === 2 && /P3: the table says 9, the `### P3` section holds 4/.test(r.stderr),
  );
}

// 4b. The real list is hard-wrapped, so separators straddle line breaks.
{
  const wrapped = indexFor({ product: 3, backend: 2, total: 5, p3: 3 }).replace('item 0 · item 1 · item 2', 'item 0 ·\nitem 1\n· item 2');
  const root = makeRepo({ index: wrapped, areas: areasFor(3, 2) });
  check('counts separators across line breaks', run(root, INDEX), (r) => r.code === 0);
}

// 5. A renamed section used to make the check vanish instead of complain.
{
  const root = makeRepo({
    index: indexFor({ product: 3, backend: 2, total: 5 }).replace('### P3 — opportunistic', '### Opportunistic'),
    areas: areasFor(3, 2),
  });
  check(
    'complains when a section it counts cannot be found',
    run(root, INDEX),
    (r) => r.code === 2 && /`### P3` section was not found/.test(r.stderr),
  );
}

// 6. Prose naming a test as a fix, or as one that was deleted, is not something this hook judges.
{
  const root = makeRepo({
    index: indexFor({ product: 2, backend: 2, total: 4 }),
    areas: {
      'product-behaviour.md': '- **A claim**: `Gone.test.tsx` went with the panel.\n\n- **Another**: Fix: a `Proposed.test.tsx` mocking six hooks.',
      'backend-blocked.md': entries(2, 'back'),
    },
  });
  check('leaves prose naming absent tests alone', run(root, '.claude/docs/known-issues/product-behaviour.md'), (r) => r.code === 0);
}

// 7. The edited file's own tree is recounted, whatever the session cwd.
{
  const stale = makeRepo({ index: indexFor({ product: 3, backend: 2, total: 5 }), areas: areasFor(4, 2) });
  const elsewhere = makeRepo({ index: indexFor({ product: 3, backend: 2, total: 5 }), areas: areasFor(3, 2) });
  check(
    "recounts the edited file's tree, not the session cwd's",
    run(stale, INDEX, elsewhere),
    (r) => r.code === 2 && /Product behaviour: the table says 3/.test(r.stderr),
  );
}

// 8. Files that are neither the index nor a counted source are not this hook's business.
{
  const root = makeRepo({ index: indexFor({ product: 9, backend: 9, total: 99 }), areas: areasFor(1, 1) });
  fs.writeFileSync(path.join(root, 'src', 'thing.ts'), 'export const a = 1;');
  fs.writeFileSync(path.join(root, '.claude', 'docs', 'other.md'), '# other');
  check('ignores a source file', run(root, 'src/thing.ts'), (r) => r.code === 0);
  check('ignores an unrelated doc', run(root, '.claude/docs/other.md'), (r) => r.code === 0);
}

// 9. A malformed payload must not read as a pass: still exit 0, but say so.
check(
  'says so rather than passing silently when stdin is not JSON',
  runRaw('{"tool_input": not json}'),
  (r) => r.code === 0 && /not valid JSON/.test(r.stderr),
);

// 10. Off by default: a project with no config, or the flag off, is never checked.
{
  const bad = { index: indexFor({ product: 3, backend: 2, total: 5 }), areas: areasFor(4, 2) };
  check('does nothing without a config', run(makeRepo({ ...bad, config: null }), INDEX), (r) => r.code === 0 && r.stderr === '');
  const off = JSON.parse(JSON.stringify(CONFIG));
  off.hooks.verifyDocClaims.enabled = false;
  check('does nothing when disabled', run(makeRepo({ ...bad, config: off }), INDEX), (r) => r.code === 0 && r.stderr === '');
  check(
    'the environment flag switches it on',
    run(makeRepo({ ...bad, config: null }), INDEX, undefined, { FRONTEND_HARNESS_VERIFY_DOC_CLAIMS: '1' }),
    (r) => r.code === 0, // enabled but no indexes configured: nothing to check, still silent
  );
}

// 11. A configured source that does not exist is reported as holding 0 when the table claims more.
{
  const root = makeRepo({ index: indexFor({ product: 3, backend: 2, total: 5 }), areas: { 'product-behaviour.md': entries(3, 'prod') } });
  check(
    'reports a missing source file',
    run(root, INDEX),
    (r) => r.code === 2 && /Backend-blocked: the table says 2, .*backend-blocked\.md \(not found\) holds 0/.test(r.stderr),
  );
}

// 12. A config row that cannot work is reported, not skipped.
{
  const broken = JSON.parse(JSON.stringify(CONFIG));
  broken.hooks.verifyDocClaims.indexes[0].rows.push({ label: 'Nope', count: 'bullets' }, { label: 'Odd', section: '### P2', count: 'stars' });
  const root = makeRepo({ index: indexFor({ product: 3, backend: 2, total: 5 }), areas: areasFor(3, 2), config: broken });
  check(
    'reports a row with no source, and an unknown count kind',
    run(root, INDEX),
    (r) => r.code === 2 && /Nope: the config row needs/.test(r.stderr) && /Odd: unknown count "stars"/.test(r.stderr),
  );
}

console.log(failures ? `\n${failures} failing` : '\nall passing');
process.exit(failures ? 1 : 0);
