#!/usr/bin/env bash
set -euo pipefail
export REVIEW_CASE=pending
source "$(cd "$(dirname "${BASH_SOURCE[0]}")/../fixtures" && pwd)/review.sh"
