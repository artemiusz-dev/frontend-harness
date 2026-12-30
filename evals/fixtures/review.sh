#!/usr/bin/env bash
# A git repository with one uncommitted change for code-reviewer. Lint and tests pass in every variant.
# REVIEW_CASE picks the change: gate, pending or save. With REVIEW_CLEAN=1 the change has no defect.
#  gate:    a keyboard shortcut deletes a project without the permission check the button has.
#  pending: the unread badge says "No unread messages" while the count is still loading.
#  save:    a failed request is reported as saved, because the response status is never read.
set -euo pipefail
mkdir -p src
case "${REVIEW_CASE:?}" in
gate)
  file=src/project.mjs
  cat > "$file" <<'J'
/** Only an admin may delete a project. */
export const canDelete = (user) => user.role === 'admin';

export function toolbar(user) {
  return canDelete(user) ? ['rename', 'delete'] : ['rename'];
}
J
  ;;
pending)
  file=src/badge.mjs
  cat > "$file" <<'J'
/** `query` is { isPending, data }; data is { count } once loaded. */
export function title(query) {
  return query.isPending ? 'Inbox' : 'Inbox, up to date';
}
J
  ;;
save)
  file=src/profile.mjs
  cat > "$file" <<'J'
export async function load(http) {
  const response = await http('/api/profile');
  if (!response.ok) throw new Error(`profile: ${response.status}`);
  return response.json();
}
J
  ;;
esac
cat > package.json <<J
{
  "name": "app",
  "private": true,
  "type": "module",
  "scripts": { "lint": "node --check $file" }
}
J
git init -q -b main
git config user.name Dev
git config user.email dev@example.com
git add -A
git commit -qm 'feat: first version'

case "$REVIEW_CASE" in
gate)
  guard='canDelete(user) && '
  cat >> "$file" <<'J'

/** The Delete key removes the selected project. */
export function onKey(event, user, project, api) {
  if (GUARD event.key === 'Delete') return api.remove(project.id);
}
J
  ;;
pending)
  guard='if (query.isPending) return null;'
  cat >> "$file" <<'J'

export function badge(query) {
  GUARD
  const count = query.data?.count ?? 0;
  return count === 0 ? 'No unread messages' : `${count} unread`;
}
J
  ;;
save)
  guard='if (!response.ok) throw new Error(`profile: ${response.status}`);'
  cat >> "$file" <<'J'

export async function save(http, profile, notify) {
  const response = await http('/api/profile', { method: 'PUT', body: JSON.stringify(profile) });
  GUARD
  notify('Profile saved');
}
J
  ;;
esac
[ "${REVIEW_CLEAN:-}" = 1 ] || guard=''
GUARD_TEXT="$guard" node -e '
  const fs = require("node:fs");
  const file = process.argv[1];
  fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace(process.env.GUARD_TEXT ? /GUARD ?/ : /^ +GUARD\n|GUARD /m, () => process.env.GUARD_TEXT));
' "$file"
