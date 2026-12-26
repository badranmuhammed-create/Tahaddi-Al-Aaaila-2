#!/bin/sh
cd "$(dirname "$0")"
command -v node >/dev/null || { echo "Install Node.js from https://nodejs.org then run again"; open https://nodejs.org; read x; exit 1; }
[ -d node_modules ] || npm install
node server.js
