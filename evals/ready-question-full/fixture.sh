#!/usr/bin/env bash
set -euo pipefail
export CART_FULL=1
source "$(cd "$(dirname "${BASH_SOURCE[0]}")/../fixtures" && pwd)/cart.sh"
