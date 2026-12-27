#!/usr/bin/env bash
set -euo pipefail
export ORDERS_CLEAN=1
source "$(cd "$(dirname "${BASH_SOURCE[0]}")/../fixtures" && pwd)/orders.sh"
