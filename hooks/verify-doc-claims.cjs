// PostToolUse (Edit|Write) guard for the figures a doc states about itself.
//
// Review passes keep passing the code and failing the prose written about it, and the counts in an
// index table ("12 open entries") are the part of that a machine can settle: an entry filed without
// updating the table is the failure that recurs most. So this recounts from the source files on
// every edit to a configured index or to one of the files it counts.
//
// Off by default. Turn it on and describe the indexes in `.claude/frontend-harness.json`:
//
//   "hooks": { "verifyDocClaims": { "enabled": true, "indexes": [ {
//     "file": ".claude/docs/known-issues.md",
//     "rows": [
//       { "label": "P2", "section": "### P2", "until": "### P3", "count": "tableRows" },
//       { "label": "Backend-blocked", "source": ".claude/docs/known-issues/backend-blocked.md", "count": "bullets" }
//     ],
//     "totals": [ { "label": "Write-ups under", "sumOf": ["Backend-blocked"] } ]
//   } ] } }
//
// A row's claimed figure is the number in the index's table row whose first cell starts with
// `label` (a bold or linked label matches too). Its actual figure is counted from `source` (a file,
// or a directory of .md files) or, with no `source`, from the `section` of the index itself, which
// runs from that heading to `until` (or the next heading of the same or a higher level). `count` is:
//   bullets    lines starting `- **`
//   tableRows  table rows, minus each table's header and separator
//   separated  items of a run-on paragraph separated by ` · `
//   headings   `##`..`######` headings
//
// It checks counts and nothing else, on purpose. An earlier version also verified "pinned by
// <test>" citations and misfired on prose that names a test as a fix or as deleted; a guard that
// cries wolf on the most-edited files is worse than none. Judgement lives in the doc-claims rule.
//
// Exits 2 with the complaint on stderr, which is fed back to the model. PostToolUse runs after the
// write, so this cannot undo an edit, only demand the next one fix it.
//
// Checks live in `verify-doc-claims.test.cjs`: node hooks/verify-doc-claims.test.cjs
const fs = require('node:fs');
const path = require('node:path');
const { loadConfig, projectDirOf } = require('./lib/config.cjs');

const BULLET = /^- \*\*/gm;
const HEADING = /^#{2,6} /gm;

const read = (p) => {
  try {
    return fs.readFileSync(p, 'utf8');
  } catch {
    return null;
  }
};

/** Every .md file under `target`, or `target` itself when it is a file. Null if it is missing. */
function markdownFiles(target) {
  let stat;
  try {
    stat = fs.statSync(target);
  } catch {
    return null;
  }
  if (!stat.isDirectory()) return [target];
  return fs.readdirSync(target, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(target, entry.name);
    if (entry.isDirectory()) return markdownFiles(full) || [];
    return entry.name.endsWith('.md') ? [full] : [];
  });
}

/** Offset of a heading matched at the start of a line (an unanchored search lands inside cells). */
function headingAt(text, heading, from = 0) {
  const escaped = heading.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = text.slice(from).match(new RegExp(`^${escaped}`, 'm'));
  return m ? from + m.index : -1;
}

/** The text of a section, or null when its heading is missing. */
function sectionOf(text, heading, until) {
  const from = headingAt(text, heading);
  if (from < 0) return null;
  const afterHeading = from + heading.length;
  let to = -1;
  if (until) {
    to = headingAt(text, until, afterHeading);
  } else {
    const level = heading.match(/^#+/);
    const next = new RegExp(`^#{1,${level ? level[0].length : 6}} `, 'm');
    const m = text.slice(afterHeading).match(next);
    to = m ? afterHeading + m.index : -1;
  }
  return text.slice(from, to < 0 ? text.length : to);
}

const isSeparator = (line) => /^\|\s*:?-+/.test(line);

/** Rows of every table in `text`, not counting each table's header line and separator. */
function countTableRows(text) {
  let rows = 0;
  let inTable = false;
  for (const line of text.split('\n')) {
    if (!line.startsWith('|')) {
      inTable = false;
      continue;
    }
    if (!inTable) {
      inTable = true; // first line of a table block is its header
      continue;
    }
    if (!isSeparator(line)) rows++;
  }
  return rows;
}

/**
 * A run-on paragraph of `·`-separated items counts by separator, after collapsing whitespace: the
 * paragraph is hard-wrapped and a separator lands across a line break as often as not. Counting the
 * raw text undercounts by a third. The section's own heading and a lone "None" don't count.
 */
function countSeparated(text) {
  const body = text
    .split('\n')
    .filter((l) => !/^#{1,6} /.test(l))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!body || /^_?none\.?_?$/i.test(body)) return 0;
  return (body.match(/ · /g) || []).length + 1;
}

function countIn(text, kind) {
  switch (kind) {
    case 'bullets':
      return (text.match(BULLET) || []).length;
    case 'headings':
      return (text.match(HEADING) || []).length;
    case 'tableRows':
      return countTableRows(text);
    case 'separated':
      return countSeparated(text);
    default:
      return null;
  }
}

/** Figures stated in table rows whose first cell starts with `label`. */
function claimedFigures(index, label) {
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const row = new RegExp(`^\\|\\s*(?:\\*\\*)?\\[?${escaped}[^|\\n]*\\|\\s*(\\d+)\\s*\\|`, 'gm');
  return [...index.matchAll(row)].map((m) => Number(m[1]));
}

/** Problems for one configured index; `root` is the project tree that holds it. */
function checkIndex(def, root) {
  const indexText = read(path.join(root, def.file));
  if (indexText === null) return [];
  const problems = [];
  const actual = {};

  for (const row of def.rows || []) {
    const claims = claimedFigures(indexText, row.label);
    let text;
    let where;
    if (row.source) {
      where = row.source;
      const files = markdownFiles(path.join(root, row.source));
      text = files === null ? null : files.map((f) => read(f) || '').join('\n');
      if (text === null) {
        text = '';
        where = `${row.source} (not found)`;
      }
    } else if (row.section) {
      text = sectionOf(indexText, row.section, row.until);
      where = `the \`${row.section}\` section`;
      if (text === null) {
        // Complain rather than skip: a check that quietly stops checking is the bug this hook
        // shipped with, and it hid two of its own arms until the tests caught it.
        if (claims.length) {
          problems.push(`${row.label}: the table carries a figure but the \`${row.section}\` section was not found.`);
        }
        continue;
      }
    } else {
      problems.push(`${row.label}: the config row needs a \`source\` or a \`section\`.`);
      continue;
    }

    const count = countIn(text, row.count);
    if (count === null) {
      problems.push(`${row.label}: unknown count "${row.count}" (use bullets, tableRows, separated or headings).`);
      continue;
    }
    actual[row.label] = count;
    for (const claimed of claims) {
      if (claimed !== count) {
        problems.push(`${row.label}: the table says ${claimed}, ${where} holds ${count}.`);
      }
    }
  }

  for (const total of def.totals || []) {
    const known = (total.sumOf || []).filter((label) => label in actual);
    const sum = known.reduce((n, label) => n + actual[label], 0);
    for (const claimed of claimedFigures(indexText, total.label)) {
      if (claimed !== sum) {
        problems.push(`${total.label}: the table says ${claimed}, the counted rows add up to ${sum}.`);
      }
    }
  }
  return problems;
}

/** Files an index depends on, as paths relative to the project root, with a directory flag. */
function watched(def) {
  const out = [{ rel: def.file, dir: false }];
  for (const row of def.rows || []) {
    if (row.source) out.push({ rel: row.source.replace(/\/+$/, ''), dir: true });
  }
  return out;
}

/** The project root that owns `edited`, found from the edited file's own path, not the session cwd. */
function rootOf(edited, indexes) {
  for (const def of indexes) {
    for (const { rel, dir } of watched(def)) {
      const needle = `/${rel.replace(/\\/g, '/')}`;
      // A file matches by its tail; a source may also be a directory, which matches anything in it.
      let at = edited.endsWith(needle) ? edited.length - needle.length : -1;
      if (at < 0 && dir) at = edited.lastIndexOf(`${needle}/`);
      if (at >= 0) return edited.slice(0, at) || '/';
    }
  }
  return null;
}

let input = '';
process.stdin.on('data', (chunk) => (input += chunk));
process.stdin.on('end', () => {
  let payload;
  try {
    payload = JSON.parse(input);
  } catch {
    // Says so rather than exiting quietly. Still exit 0 — a hook that blocks on harness noise is
    // worse than one that skips — but a silent skip is byte-identical to a pass. One line on stderr
    // is what separates "checked" from "never ran".
    process.stderr.write('verify-doc-claims: stdin was not valid JSON, so no counts were checked.\n');
    process.exit(0);
  }

  const filePath = payload.tool_input?.file_path;
  if (!filePath) process.exit(0);

  const first = loadConfig(projectDirOf()).config.hooks.verifyDocClaims;
  if (!first || !first.enabled || !(first.indexes || []).length) process.exit(0);

  const edited = path.normalize(filePath).replace(/\\/g, '/');
  const root = rootOf(edited, first.indexes);
  if (!root) process.exit(0);

  // The config of the edited file's own tree: an edit inside a worktree, or from a session started
  // in a subdirectory, would otherwise recount a different docs folder (or none) and pass.
  const own = path.resolve(root) === projectDirOf() ? first : loadConfig(path.resolve(root)).config.hooks.verifyDocClaims;
  const indexes = own && own.enabled && (own.indexes || []).length ? own.indexes : first.indexes;

  const problems = [];
  for (const def of indexes) {
    if (rootOf(edited, [def]) === root) problems.push(...checkIndex(def, path.resolve(root)));
  }

  if (problems.length) {
    process.stderr.write(
      `Doc claims that do not hold — fix these before moving on:\n${problems.map((p) => `  - ${p}`).join('\n')}\n`,
    );
    process.exit(2);
  }
  process.exit(0);
});
