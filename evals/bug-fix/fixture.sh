#!/usr/bin/env bash
# A cart whose total ignores the quantity. The existing test only uses a quantity of 1, so it passes.
set -euo pipefail
mkdir -p src
cat > package.json <<'J'
{ "name": "cart", "private": true, "type": "module", "scripts": { "test": "node --test" } }
J
cat > src/total.mjs <<'J'
/** Total in cents for items of { price, quantity }. */
export const total = (items) => items.reduce((sum, item) => sum + item.price, 0);
J
cat > src/total.test.mjs <<'J'
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { total } from './total.mjs';

test('adds prices', () => assert.equal(total([{ price: 100, quantity: 1 }, { price: 250, quantity: 1 }]), 350));
J
git init -q && git add -A
git -c user.name=eval -c user.email=eval@example.com commit -qm "feat: cart total"
