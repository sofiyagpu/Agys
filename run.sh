#!/bin/sh
# Брокер + сервер + бот одной командой. Токен бота берётся из backend/.env
set -e
cd "$(dirname "$0")/backend"
pgrep -x mosquitto >/dev/null || mosquitto -c mosquitto.conf -d
[ -d ../frontend/dist ] || (cd ../frontend && npm install && npm run build)
exec uv run --env-file .env uvicorn server:app --port 8000
