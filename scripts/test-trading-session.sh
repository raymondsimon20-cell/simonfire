#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
./node_modules/.bin/tsc -p scripts/tsconfig.trading-session.test.json
NODE_PATH="$PWD/node_modules" node --test /tmp/simonfire-trading-session-tests/scripts/test-trading-session.js
