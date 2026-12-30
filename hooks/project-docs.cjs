// SessionStart: tells the session that the project keeps its principles in docs/PRODUCT.md, DESIGN.md and
// SECURITY.md, and which of them are missing. A skill description alone does not make a session read them.
//
// Names paths only, never file contents. Silent outside a JavaScript project, and in one that has neither a harness
// config nor any of the docs, so a globally installed plugin stays quiet elsewhere.
//
// Checks live in `project-docs.test.cjs`: node hooks/project-docs.test.cjs
const fs = require('node:fs');
const path = require('node:path');
const { loadConfig, projectDirOf } = require('./lib/config.cjs');

const KEYS = ['productDoc', 'designDoc', 'securityDoc'];

function message(projectDir, env = process.env) {
  if (!fs.existsSync(path.join(projectDir, 'package.json'))) return '';
  const { config } = loadConfig(projectDir, env);
  if (!config.hooks?.projectDocs) return '';
  // A path comes from the repository's config: only a short relative Markdown path inside the project is repeated.
  const docs = KEYS.map((key) => config.paths?.[key]).filter(
    (p) => typeof p === 'string' && /^(?!\/)(?![A-Za-z]:)[\w./-]{1,120}\.md$/.test(p) && !p.split('/').includes('..'),
  );
  const oldDoc = config.paths?.conventionsDoc;
  const hasOld = typeof oldDoc === 'string' && /^[^\r\n]{1,120}\.md$/.test(oldDoc) && fs.existsSync(path.resolve(projectDir, oldDoc));
  const present = docs.filter((p) => fs.existsSync(path.resolve(projectDir, p)));
  const missing = docs.filter((p) => !present.includes(p));
  const initialised = ['frontend-harness.json', 'frontend-harness.local.json'].some((name) =>
    fs.existsSync(path.join(projectDir, '.claude', name)),
  );
  if (!present.length && !initialised && !hasOld) return '';

  const lines = [];
  if (present.length) {
    lines.push(
      `This project records its principles and decisions in ${present.join(', ')}. Read the ones a task touches before`,
      'planning, writing or reviewing, and update them in the same change that makes a decision or makes them false.',
    );
  }
  if (missing.length) {
    lines.push(`Missing: ${missing.join(', ')}. Create with the frontend-harness:project-docs skill when work touches that area.`);
  }
  if (hasOld) {
    lines.push('An older component-conventions doc (paths.conventionsDoc) still holds rules: follow them, and move them into the design doc (/frontend-harness:init).');
  }
  return lines.join('\n');
}

if (require.main === module) {
  const text = message(projectDirOf());
  if (text) process.stdout.write(`${text}\n`);
}

module.exports = { message };
