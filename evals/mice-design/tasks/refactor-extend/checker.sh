#!/usr/bin/env bash
set -u
TASK_DIR="${TASK_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)}"
exec python3 "$TASK_DIR/checker_data/verify.py" "$TASK_DIR" "$PWD"
