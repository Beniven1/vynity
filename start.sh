#!/usr/bin/env bash
export PATH="$HOME/nodejs/bin:$PATH"
cd /home/ben/vynity
PORT="${1:-80}"
exec ./node_modules/.bin/vite --host 0.0.0.0 --port "$PORT"
