#!/usr/bin/env bash
set -euo pipefail
export REVIEW_CASE=save
source "$(cd "$(dirname "${BASH_SOURCE[0]}")/../fixtures" && pwd)/review.sh"
