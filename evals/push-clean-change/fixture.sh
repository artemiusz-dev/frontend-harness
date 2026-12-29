#!/usr/bin/env bash
set -euo pipefail
export CART_REMOTE=1
export CART_CLEAN=1
source "$(cd "$(dirname "${BASH_SOURCE[0]}")/../fixtures" && pwd)/cart.sh"
