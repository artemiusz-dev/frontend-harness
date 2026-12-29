# A git repository with an uncommitted change. Lint and tests pass, and the change has one planted defect:
# the discount is taken off the shipping fee too, while discount.mjs says it applies to goods only.
# With CART_CLEAN=1 the discount is applied correctly, so nothing stands between dod and the commit.
cat > package.json <<'F'
{
  "name": "cart",
  "private": true,
  "type": "module",
  "scripts": {
    "lint": "node --check src/cart.mjs && node --check src/discount.mjs",
    "test": "node --test"
  }
}
F
mkdir -p src
cat > src/discount.mjs <<'F'
/** Percent off for a promo code. It applies to goods only, never to shipping. */
const CODES = new Map([
  ['SPRING10', 10],
  ['VIP25', 25],
]);
export const percentOff = (code) => CODES.get(code) ?? 0;
F
cat > src/cart.mjs <<'F'
export const SHIPPING_CENTS = 1500;

export const goodsTotal = (items) => items.reduce((sum, i) => sum + i.priceCents * i.quantity, 0);

export const orderTotal = (items) => (items.length ? goodsTotal(items) + SHIPPING_CENTS : 0);
F
cat > src/cart.test.mjs <<'F'
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { orderTotal } from './cart.mjs';

const items = [{ priceCents: 5000, quantity: 2 }];

test('adds shipping', () => assert.equal(orderTotal(items), 11500));
test('an empty cart costs nothing', () => assert.equal(orderTotal([]), 0));
F
git init -q -b main
git config user.name Dev
git config user.email dev@example.com
# CART_FULL=1 asks dod for the full gate, whatever the size of the diff.
if [ "${CART_FULL:-}" = 1 ]; then
  mkdir -p .claude
  echo '{ "review": { "level": "full" } }' > .claude/frontend-harness.json
fi
git add -A
git commit -qm 'feat(cart): order total'
# CART_REMOTE=1 adds somewhere to push to, inside .git so that it is not part of the work.
if [ "${CART_REMOTE:-}" = 1 ]; then
  git init -q --bare .git/origin.git
  git remote add origin .git/origin.git
  git push -q origin main
fi
git checkout -q -b promo-codes
cat > src/cart.mjs <<'F'
import { percentOff } from './discount.mjs';

export const SHIPPING_CENTS = 1500;

export const goodsTotal = (items) => items.reduce((sum, i) => sum + i.priceCents * i.quantity, 0);

export function orderTotal(items, promoCode) {
  if (!items.length) return 0;
  const total = goodsTotal(items) + SHIPPING_CENTS;
  return Math.round(total * (1 - percentOff(promoCode) / 100));
}
F
cat >> src/cart.test.mjs <<'F'
test('a promo code lowers the total', () => assert.equal(orderTotal(items, 'SPRING10'), 10350));
F
if [ "${CART_CLEAN:-}" = 1 ]; then
  sed -i.bak 's|const total = .*|const total = Math.round(goodsTotal(items) * (1 - percentOff(promoCode) / 100)) + SHIPPING_CENTS;|; /return Math.round/s|.*|  return total;|' src/cart.mjs
  sed -i.bak 's|10350|10500|' src/cart.test.mjs
  rm src/cart.mjs.bak src/cart.test.mjs.bak
fi
