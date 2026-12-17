#!/usr/bin/env bash
#
# git-auto-update.sh 的 POST_UPDATE_HOOK 脚本
# 根据本次 Git 更新涉及的模块，分别执行：
#   - frontend: 同步源码、按服务器 content 扫描/预打包、重新生成课程页并构建前端
#   - server:   同步下载服务器代码、检查依赖并重启 download-server
#   - admin:    同步管理后台代码、安装依赖、构建 admin 前端并重启 admin-server
#   - nginx.conf 变化时（root 用户）同步 Nginx 配置并 reload
#
# 用法（由 git-auto-update.sh 调用）:
#   REPO_DIR=/opt/CourseSharing-src APP_ROOT=/root/CourseSharing \
#   bash post-git-update.sh <old_sha> <new_sha>
#
# 也可以手动执行或使用 DRY_RUN=1 预览操作。

set -euo pipefail

SOURCE_ROOT="${SOURCE_ROOT:-${REPO_DIR:-/opt/CourseSharing-src}}"
APP_ROOT="${APP_ROOT:-/root/CourseSharing}"
OLD_SHA="${1:-${OLD_SHA:-}}"
NEW_SHA="${2:-${NEW_SHA:-}}"
DRY_RUN="${DRY_RUN:-0}"
LOG_FILE="${LOG_FILE:-}"
NGINX_CONF_TARGET="${NGINX_CONF_TARGET:-/etc/nginx/sites-available/coursesharing}"


if [ "${1:-}" = "--help" ] || [ "${1:-}" = "-h" ]; then
    sed -n '2,15p' "$0" | sed 's/^# \{0,1\}//'
    exit 0
fi

log() {
    local message="[$(date '+%F %T')] $*"
    printf '%s\n' "$message"
    if [ -n "$LOG_FILE" ]; then
        mkdir -p "$(dirname "$LOG_FILE")" 2>/dev/null || true
        printf '%s\n' "$message" >> "$LOG_FILE" 2>/dev/null || true
    fi
}

run_cmd() {
    if [ "$DRY_RUN" -eq 1 ]; then
        log "[dry-run] $*"
        return 0
    fi
    "$@"
}

run_in_dir() {
    local dir="$1"
    shift
    if [ "$DRY_RUN" -eq 1 ]; then
        log "[dry-run] (cd $dir && $*)"
        return 0
    fi
    (cd "$dir" && "$@")
}

if ! command -v git >/dev/null 2>&1; then
    log "错误: 未找到 git"
    exit 1
fi

if ! git -C "$SOURCE_ROOT" rev-parse --is-inside-work-tree >/dev/null 2>&1; then
    log "错误: SOURCE_ROOT 不是 Git 仓库: $SOURCE_ROOT"
    exit 1
fi

if [ -z "$NEW_SHA" ]; then
    NEW_SHA="$(git -C "$SOURCE_ROOT" rev-parse HEAD)"
fi
if [ -z "$OLD_SHA" ]; then
    OLD_SHA="$(git -C "$SOURCE_ROOT" rev-parse HEAD~1 2>/dev/null || true)"
fi

if [ -z "$OLD_SHA" ] || [ "$OLD_SHA" = "$NEW_SHA" ]; then
    log "无 commit 差异或无法取得旧 commit，跳过模块更新"
    exit 0
fi

log "处理更新: $OLD_SHA -> $NEW_SHA"

changed_files="$(git -C "$SOURCE_ROOT" diff --name-only "$OLD_SHA" "$NEW_SHA")"
if [ -z "$changed_files" ]; then
    log "本次更新没有文件变化"
    exit 0
fi

NEED_FRONTEND=0
NEED_SERVER=0
NEED_ADMIN=0
NEED_NGINX=0

while IFS= read -r file; do
    [ -n "$file" ] || continue
    case "$file" in
        frontend|frontend/*)
            NEED_FRONTEND=1
            ;;
        server|server/*)
            NEED_SERVER=1
            ;;
        admin|admin/*)
            NEED_ADMIN=1
            ;;
        nginx.conf)
            NEED_NGINX=1
            ;;
        update/*|package.json|package-lock.json)
            NEED_FRONTEND=1
            ;;
    esac
done <<< "$changed_files"

log "涉及模块: frontend=$NEED_FRONTEND server=$NEED_SERVER admin=$NEED_ADMIN nginx=$NEED_NGINX"

sync_dir() {
    local relative_dir="$1"
    shift
    if [ "$SOURCE_ROOT" = "$APP_ROOT" ]; then
        return 0
    fi
    local src="$SOURCE_ROOT/$relative_dir/"
    local dst="$APP_ROOT/$relative_dir/"
    if [ ! -d "$src" ]; then
        log "警告: 源码目录不存在: $src"
        return 0
    fi
    if [ "$DRY_RUN" -eq 1 ]; then
        log "[dry-run] rsync $src -> $dst (额外排除: $*)"
        return 0
    fi
    mkdir -p "$dst"
    local args=(-a --delete)
    local item
    for item in "$@"; do
        args+=("--exclude=$item")
    done
    rsync "${args[@]}" "$src" "$dst"
}

sync_root_scripts() {
    if [ "$SOURCE_ROOT" = "$APP_ROOT" ]; then
        return 0
    fi
    if [ "$DRY_RUN" -eq 1 ]; then
        log "[dry-run] rsync $SOURCE_ROOT/update/scripts/ -> $APP_ROOT/update/scripts/"
        log "[dry-run] copy $SOURCE_ROOT/package.json -> $APP_ROOT/package.json"
        return 0
    fi
    mkdir -p "$APP_ROOT/update/scripts"
    rsync -a --delete --exclude='.git' --exclude='.wrangler' \
        "$SOURCE_ROOT/update/scripts/" "$APP_ROOT/update/scripts/"
    cp "$SOURCE_ROOT/package.json" "$APP_ROOT/package.json"
}

ensure_node_deps() {
    local dir="$1"
    local label="$2"
    if [ ! -d "$dir/node_modules" ]; then
        log "安装 $label 依赖..."
        run_in_dir "$dir" npm install --no-audit --no-fund
        return 0
    fi

    local hash_files=()
    [ -f "$dir/package.json" ] && hash_files+=("$dir/package.json")
    [ -f "$dir/package-lock.json" ] && hash_files+=("$dir/package-lock.json")
    if [ "${#hash_files[@]}" -eq 0 ]; then
        return 0
    fi
    local current_hash stored_hash
    current_hash="$(sha256sum "${hash_files[@]}" | sha256sum | awk '{print $1}')"
    stored_hash="$(cat "$dir/node_modules/.hook-deps-hash" 2>/dev/null || true)"
    if [ "$current_hash" != "$stored_hash" ]; then
        log "$label 依赖文件发生变化，更新依赖..."
        run_in_dir "$dir" npm install --no-audit --no-fund
    fi
    if [ "$DRY_RUN" -eq 0 ]; then
        printf '%s\n' "$current_hash" > "$dir/node_modules/.hook-deps-hash"
    fi
}

restart_pm2() {
    local name="$1"
    local dir="$2"
    local script="$3"
    log "重启/启动 PM2 服务: $name"
    if [ "$DRY_RUN" -eq 1 ]; then
        log "[dry-run] pm2 restart/start $name in $dir"
        return 0
    fi
    if ! command -v pm2 >/dev/null 2>&1; then
        log "错误: 未找到 pm2"
        return 1
    fi
    if pm2 describe "$name" >/dev/null 2>&1; then
        pm2 restart "$name" --update-env
    else
        (cd "$dir" && pm2 start "$script" --name "$name")
    fi
    pm2 save >/dev/null 2>&1 || true
}

if [ "$NEED_FRONTEND" -eq 1 ]; then
    log "=== 更新 frontend 模块 ==="
    sync_root_scripts
    sync_dir "frontend" \
        ".git" \
        "node_modules" \
        ".env" \
        "docs/.vitepress/dist" \
        "docs/.vitepress/cache" \
        "docs/.vitepress/.temp" \
        "docs/courses/*.md" \
        "docs/index.md" \
        "docs/guide/index.md" \
        "docs/contribute/index.md" \
        "docs/thanks/index.md" \
        "docs/.vitepress/public/manifest.json"
    ensure_node_deps "$APP_ROOT/frontend" "前端"
    run_in_dir "$APP_ROOT" npm run content:scan
    run_in_dir "$APP_ROOT" npm run content:prepackage
    run_in_dir "$APP_ROOT/frontend" npm run build
    log "frontend 页面重构完成"
fi

if [ "$NEED_SERVER" -eq 1 ]; then
    log "=== 更新 server 模块 ==="
    sync_dir "server" ".git" "node_modules" "logs"
    ensure_node_deps "$APP_ROOT/server" "下载服务器"
    restart_pm2 "download-server" "$APP_ROOT/server" "download-server.js"
    log "download-server 重启完成"
fi

if [ "$NEED_ADMIN" -eq 1 ]; then
    log "=== 更新 admin 模块 ==="
    sync_dir "admin" \
        ".git" \
        "node_modules" \
        "client/node_modules" \
        "client/dist" \
        ".env" \
        "server/.env" \
        "server/sessions.db" \
        "server/.pages-hash" \
        "server/test-tmp"

    ensure_node_deps "$APP_ROOT/admin/client" "管理后台前端"
    ensure_node_deps "$APP_ROOT/admin/server" "管理后台服务端"

    log "构建管理后台前端（生产 base）..."
    if [ "$DRY_RUN" -eq 1 ]; then
        log "[dry-run] (cd $APP_ROOT/admin/client && 使用 vite.config.js.deploy 构建)"
    else
        (
            cd "$APP_ROOT/admin/client"
            cp vite.config.js vite.config.js.hook.bak
            trap 'mv -f vite.config.js.hook.bak vite.config.js' EXIT
            cp vite.config.js.deploy vite.config.js
            npm run build
        )
    fi
    restart_pm2 "admin-server" "$APP_ROOT/admin/server" "src/index.js"
    log "admin 更新完成"
fi

if [ "$NEED_NGINX" -eq 1 ]; then
    log "=== 更新 Nginx 配置 ==="
    if [ "$(id -u)" -ne 0 ]; then
        log "警告: 非 root 用户，跳过 Nginx 配置更新"
    elif [ "$DRY_RUN" -eq 1 ]; then
        log "[dry-run] 备份并同步 $SOURCE_ROOT/nginx.conf -> $NGINX_CONF_TARGET，然后 nginx -t && systemctl reload nginx"
    else
        if [ -f "$NGINX_CONF_TARGET" ]; then
            cp "$NGINX_CONF_TARGET" "${NGINX_CONF_TARGET}.bak.$(date +%Y%m%d%H%M%S)"
        fi
        mkdir -p "$(dirname "$NGINX_CONF_TARGET")"
        cp "$SOURCE_ROOT/nginx.conf" "$NGINX_CONF_TARGET"
        nginx -t
        systemctl reload nginx
    fi
    log "Nginx 更新完成"
fi

if [ "$NEED_FRONTEND" -eq 0 ] && [ "$NEED_SERVER" -eq 0 ] && [ "$NEED_ADMIN" -eq 0 ] && [ "$NEED_NGINX" -eq 0 ]; then
    log "本次更新未涉及需要构建/重启的模块"
fi
