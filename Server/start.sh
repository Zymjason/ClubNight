#!/usr/bin/env sh

set -eu

SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
PROJECT_ROOT=$(CDPATH= cd -- "$SCRIPT_DIR/.." && pwd)
SERVER_FILE="$PROJECT_ROOT/Server/server.js"
DATA_FILE="$PROJECT_ROOT/Data/data.json"
PORT="${PORT:-4000}"

if ! command -v node >/dev/null 2>&1; then
	printf '%s\n' '错误：未找到 Node.js，请先安装 Node.js 18 或更高版本。' >&2
	exit 1
fi

if [ ! -f "$SERVER_FILE" ]; then
	printf '错误：服务端文件不存在：%s\n' "$SERVER_FILE" >&2
	exit 1
fi

if [ ! -f "$DATA_FILE" ]; then
	printf '错误：数据文件不存在：%s\n' "$DATA_FILE" >&2
	exit 1
fi

case "$PORT" in
	''|*[!0-9]*)
		printf '错误：PORT 必须是数字，当前值：%s\n' "$PORT" >&2
		exit 1
		;;
esac

if [ "$PORT" -lt 1 ] || [ "$PORT" -gt 65535 ]; then
	printf '错误：PORT 必须在 1 到 65535 之间，当前值：%s\n' "$PORT" >&2
	exit 1
fi

cd "$PROJECT_ROOT"
printf 'Clubnight server starting on http://localhost:%s\n' "$PORT"
exec env PORT="$PORT" node "$SERVER_FILE"
