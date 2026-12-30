#!/usr/bin/env bash
set -euo pipefail
export REVIEW_CASE=gate
export REVIEW_CLEAN=1
source "$(cd "$(dirname "${BASH_SOURCE[0]}")/../fixtures" && pwd)/review.sh"
