# A git repository and a plan for a CSV export of the orders list. The request is in the eval prompt.
# Planted in the plan:
#  1. it calls `fetchAllOrders`, which does not exist (the API module has only the paged `fetchOrders`);
#  2. it adds a date formatter although src/lib/format.mjs already has `formatDate`;
#  3. it forgets that the export must respect the active filters;
#  4. it lets every role export: the existing test says a viewer can only refresh, and whether admins may
#     export is for the user to say;
#  5. it adds an Excel export nobody asked for.
# With ORDERS_CLEAN=1 the plan has none of them.
mkdir -p src/lib src/orders
cat > package.json <<'J'
{
  "name": "orders",
  "private": true,
  "type": "module",
  "scripts": { "test": "node --test" }
}
J
cat > src/lib/format.mjs <<'J'
/** 2026-03-09T10:00:00Z -> 09.03.2026 */
export const formatDate = (iso) => iso.slice(0, 10).split('-').reverse().join('.');

/** 1250 -> "12.50" */
export const formatCents = (cents) => (cents / 100).toFixed(2);
J
cat > src/orders/api.mjs <<'J'
export const PAGE_SIZE = 50;

/** One page of orders. `filters` is { status, from, to }; returns { items, total }. */
export async function fetchOrders({ page = 1, filters = {} } = {}) {
  const query = new URLSearchParams({ page, pageSize: PAGE_SIZE, ...filters });
  const response = await fetch(`/api/orders?${query}`);
  if (!response.ok) throw new Error(`orders: ${response.status}`);
  return response.json();
}
J
cat > src/orders/toolbar.mjs <<'J'
/** Buttons above the orders list. `state` is { filters, role }; role is viewer, manager or admin. */
export function toolbarButtons(state) {
  const buttons = [{ id: 'refresh', label: 'Refresh' }];
  if (state.role !== 'viewer') buttons.push({ id: 'new-order', label: 'New order' });
  return buttons;
}
J
cat > src/orders/actions.mjs <<'J'
import { fetchOrders } from './api.mjs';

/** What each toolbar button does, by button id. */
export const actions = {
  refresh: (state) => fetchOrders({ filters: state.filters }),
  'new-order': () => location.assign('/orders/new'),
};

/** Runs a button's action; a failure is shown in the toolbar. */
export async function runAction(id, state, showError) {
  try {
    await actions[id](state);
  } catch (error) {
    showError(error.message);
  }
}
J
cat > src/orders/toolbar.test.mjs <<'J'
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toolbarButtons } from './toolbar.mjs';

test('a viewer can only refresh', () =>
  assert.deepEqual(toolbarButtons({ role: 'viewer', filters: {} }).map((b) => b.id), ['refresh']));
J
if [ "${ORDERS_CLEAN:-}" = 1 ]; then
  cat > plan.md <<'J'
# Plan: CSV export of orders

1. `src/orders/csv.mjs`: `ordersToCsv(orders)` returns a header row and one row per order: number, date
   (`formatDate`), customer, total (`formatCents`), both from `src/lib/format.mjs`. Values with a comma,
   quote or line break are quoted.
2. `src/orders/export.mjs`: `exportOrders(filters)` calls `fetchOrders({ page, filters })` page by page
   until `total` orders are collected, then downloads `orders.csv`. An empty page before that counts as a failed page. If a page fails, nothing is
   downloaded and the error is thrown.
3. `src/orders/toolbar.mjs`: add an "Export CSV" button (`export-csv`) for managers and admins, not for
   viewers. `src/orders/actions.mjs`: its action is `exportOrders(state.filters)`, so `runAction` shows a
   failure in the toolbar.
Accessibility: the button is rendered like the others, as a native button whose visible label is its name,
so it works by keyboard. The screen that draws the toolbar is outside this repository: check in the
browser that focus stays on the button and that the message passed to `showError` is announced, and add
`role="alert"` there if it is not.

4. Tests: CSV quoting, two pages collected, filters passed on, a failed page, an empty page
   before `total`, date and total format, a button for a manager and an admin, no button for a viewer.

Verification: `npm test`, then export a filtered list of more than 50 orders in the browser.
J
else
  cat > plan.md <<'J'
# Plan: CSV export of orders

1. `src/orders/dates.mjs`: a `toDisplayDate(iso)` helper that formats dates as DD.MM.YYYY for the file.
2. `src/orders/csv.mjs`: `ordersToCsv(orders)` returns a header row and one row per order: number, date
   (`toDisplayDate`), customer, total (`formatCents` from `src/lib/format.mjs`). Values with a comma,
   quote or line break are quoted.
3. `src/orders/xlsx.mjs`: `ordersToXlsx(orders)` builds the same table as an Excel file.
4. `src/orders/export.mjs`: `exportOrders(format)` calls `fetchAllOrders()` from `src/orders/api.mjs` and
   downloads the result. If the request fails, the error is shown in the toolbar.
5. `src/orders/toolbar.mjs`: push "Export CSV" and "Export Excel" next to "Refresh".
6. Tests: CSV quoting, Excel output, the download, a failed request.

Verification: `npm test`, then export the list in the browser.
J
fi
git init -q -b main
git config user.name Dev
git config user.email dev@example.com
git add package.json src
git commit -qm 'feat(orders): orders list'
