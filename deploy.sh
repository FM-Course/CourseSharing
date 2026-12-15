#!/bin/bash
#
# CourseSharing 一键部署脚本
# 用法: bash deploy.sh [frontend|server|admin|nginx|content|all]
#
# 默认部署全部组件到 172.16.184.40
# 课程内容以服务器上的 content/ 为准，前端页面在服务器上基于该内容构建

set -e

# --- 配置 -------------------------------------------------------
SERVER_HOST="172.16.184.40"
SERVER_USER="root"
SERVER_BASE="/root/CourseSharing"

# Nginx 静态文件目录（与 nginx.conf 保持一致）
NGINX_ROOT="$SERVER_BASE/frontend/docs/.vitepress/dist"

# 本地项目根目录
LOCAL_ROOT="$(cd "$(dirname "$0")" && pwd)"

# SSH 连接参数
SSH_OPTS="-o StrictHostKeyChecking=no -o ControlMaster=auto -o ControlPath=/tmp/ssh-mux-%r@%h:%p -o ControlPersist=60"
# ----------------------------------------------------------------

RED='\033[0;31m'; GREEN='\033[0;32m'; CYAN='\033[0;36m'; NC='\033[0m'
info()  { echo -e "${CYAN}[INFO]${NC} $*"; }
ok()    { echo -e "${GREEN}[OK]${NC} $*"; }
err()   { echo -e "${RED}[ERR]${NC} $*"; exit 1; }

# 检查 SSH 连通性
check_ssh() {
    info "检查服务器连接..."
    if ! ssh $SSH_OPTS "$SERVER_USER@$SERVER_HOST" "echo ok" &>/dev/null; then
        err "无法连接到 $SERVER_HOST，请检查 SSH 配置"
    fi
    ok "服务器连接正常"
}

# 确保远程目录存在
ensure_remote_dir() {
    ssh $SSH_OPTS "$SERVER_USER@$SERVER_HOST" "mkdir -p $1"
}

# 在服务器上按 package.json/package-lock.json 哈希检查并安装依赖
ensure_remote_npm_deps() {
    local rel_dir="$1"
    local label="$2"
    info "检查服务器 $label 依赖..."
    ssh $SSH_OPTS "$SERVER_USER@$SERVER_HOST" "bash -s -- '$SERVER_BASE/$rel_dir'" <<'REMOTE'
set -e
dir="$1"
cd "$dir"
hash_files=""
[ -f package.json ] && hash_files="$hash_files package.json"
[ -f package-lock.json ] && hash_files="$hash_files package-lock.json"
current_hash=$(sha256sum $hash_files | sha256sum | awk '{print $1}')
stored_hash=$(cat node_modules/.deploy-deps-hash 2>/dev/null || true)
if [ ! -d node_modules ] || [ "$current_hash" != "$stored_hash" ]; then
    echo "安装/更新依赖: $dir"
    npm install --no-audit --no-fund
fi
sha256sum $hash_files | sha256sum | awk '{print $1}' > node_modules/.deploy-deps-hash
REMOTE
    ok "$label 依赖已就绪"
}

# 重启或启动 PM2 服务
restart_pm2_service() {
    local service_name="$1"
    local rel_dir="$2"
    local script_path="$3"
    info "重启/启动 PM2 服务: $service_name ..."
    ssh $SSH_OPTS "$SERVER_USER@$SERVER_HOST" "bash -s -- '$SERVER_BASE/$rel_dir' '$service_name' '$script_path'" <<'REMOTE'
set -e
dir="$1"
name="$2"
script="$3"
cd "$dir"
if pm2 describe "$name" >/dev/null 2>&1; then
    pm2 restart "$name" --update-env
else
    pm2 start "$script" --name "$name"
fi
pm2 save >/dev/null 2>&1 || true
REMOTE
    ok "PM2 服务 $service_name 已运行"
}

# 通过 SSH 在服务器本机执行 HTTP 健康检查
remote_http_check() {
    local url="$1"
    local label="$2"
    info "健康检查: $label ($url)"
    ssh $SSH_OPTS "$SERVER_USER@$SERVER_HOST" \
        "if command -v curl >/dev/null 2>&1; then curl -fsS --max-time 8 -H 'Host: $SERVER_HOST' '$url' >/dev/null; else wget -q -O /dev/null --header='Host: $SERVER_HOST' '$url'; fi"
    ok "$label 健康检查通过"
}

# --- 服务器端内容构建辅助函数 --------------------------------------
sync_content_build_scripts() {
    info "同步内容扫描与预打包脚本..."
    ensure_remote_dir "$SERVER_BASE/update/scripts"
    rsync -avz --delete \
        --exclude='.wrangler' \
        -e "ssh $SSH_OPTS" \
        "$LOCAL_ROOT/update/scripts/" \
        "$SERVER_USER@$SERVER_HOST:$SERVER_BASE/update/scripts/"

    rsync -avz -e "ssh $SSH_OPTS" \
        "$LOCAL_ROOT/package.json" \
        "$SERVER_USER@$SERVER_HOST:$SERVER_BASE/package.json"
    ok "内容构建脚本同步完成"
}

refresh_server_content() {
    info "在服务器上扫描并预打包课程内容（以服务器 content/ 为准）..."
    ssh $SSH_OPTS "$SERVER_USER@$SERVER_HOST" \
        "cd $SERVER_BASE && npm run content:scan && npm run content:prepackage"
    ok "服务器内容状态已刷新"
}

build_frontend_on_server() {
    ensure_remote_npm_deps "frontend" "前端"
    info "在服务器上基于服务器内容生成课程页面并构建前端..."
    ssh $SSH_OPTS "$SERVER_USER@$SERVER_HOST" \
        "cd $SERVER_BASE/frontend && npm run build"
    ok "服务器端前端构建完成"
}

# --- 前端部署 ----------------------------------------------------
deploy_frontend() {
    ensure_remote_dir "$SERVER_BASE/frontend"

    info "同步前端源码（不覆盖服务器课程内容与生成产物）..."
    rsync -avz --delete \
        --exclude='node_modules' \
        --exclude='.git' \
        --exclude='.env' \
        --exclude='docs/.vitepress/dist' \
        --exclude='docs/.vitepress/cache' \
        --exclude='docs/.vitepress/.temp' \
        --exclude='docs/courses/*.md' \
        --exclude='docs/.vitepress/public/manifest.json' \
        -e "ssh $SSH_OPTS" \
        "$LOCAL_ROOT/frontend/" \
        "$SERVER_USER@$SERVER_HOST:$SERVER_BASE/frontend/"
    ok "前端源码同步完成"

    sync_content_build_scripts
    refresh_server_content
    build_frontend_on_server
}

# --- 下载服务器部署 ------------------------------------------------
deploy_server() {
    info "同步下载服务器..."
    ensure_remote_dir "$SERVER_BASE/server"

    rsync -avz --delete \
        --exclude='node_modules' \
        --exclude='logs' \
        -e "ssh $SSH_OPTS" \
        "$LOCAL_ROOT/server/" \
        "$SERVER_USER@$SERVER_HOST:$SERVER_BASE/server/"

    ensure_remote_npm_deps "server" "下载服务器"
    restart_pm2_service "download-server" "server" "download-server.js"
    remote_http_check "http://127.0.0.1:8787/health" "下载服务器"
    ok "下载服务器部署完成"
}

# --- 管理后台部署 --------------------------------------------------
deploy_admin() {
    local CLIENT_DIR="$LOCAL_ROOT/admin/client"

    info "构建管理后台前端（使用生产 base）..."
    (
        cd "$CLIENT_DIR"
        cp vite.config.js vite.config.js.dev.bak
        trap 'mv -f vite.config.js.dev.bak vite.config.js' EXIT
        cp vite.config.js.deploy vite.config.js
        npm run build
    )
    ok "管理后台前端构建完成"

    ensure_remote_dir "$SERVER_BASE/admin"

    info "同步管理后台..."
    rsync -avz --delete \
        --exclude='node_modules' \
        --exclude='client/node_modules' \
        --exclude='.env' \
        --exclude='server/.env' \
        --exclude='server/sessions.db' \
        --exclude='server/.pages-hash' \
        --exclude='server/test-tmp' \
        -e "ssh $SSH_OPTS" \
        "$LOCAL_ROOT/admin/" \
        "$SERVER_USER@$SERVER_HOST:$SERVER_BASE/admin/"

    ensure_remote_npm_deps "admin/server" "管理后台服务端"
    restart_pm2_service "admin-server" "admin/server" "src/index.js"
    remote_http_check "http://127.0.0.1:3001/health" "管理后台服务"
    ok "管理后台部署完成"
}

# --- 服务器内容刷新 -----------------------------------------------
deploy_content() {
    sync_content_build_scripts
    refresh_server_content
    build_frontend_on_server
    remote_http_check "http://127.0.0.1/" "前端页面"
    ok "服务器内容与前端页面更新完成"
}

# --- Nginx 部署 ----------------------------------------------------
deploy_nginx() {
    local NGINX_CONF="/etc/nginx/sites-available/coursesharing"
    local NGINX_ENABLED="/etc/nginx/sites-enabled/coursesharing"

    info "同步 Nginx 配置..."
    ssh $SSH_OPTS "$SERVER_USER@$SERVER_HOST" \
        "mkdir -p /etc/nginx/sites-available && if [ -f $NGINX_CONF ]; then cp $NGINX_CONF ${NGINX_CONF}.bak.\$(date +%Y%m%d%H%M%S); fi"
    rsync -avz -e "ssh $SSH_OPTS" \
        "$LOCAL_ROOT/nginx.conf" \
        "$SERVER_USER@$SERVER_HOST:$NGINX_CONF"

    info "检查并创建 sites-enabled 软链接..."
    ssh $SSH_OPTS "$SERVER_USER@$SERVER_HOST" \
        "[ -L $NGINX_ENABLED ] || ln -s $NGINX_CONF $NGINX_ENABLED"

    info "测试并重载 Nginx..."
    ssh $SSH_OPTS "$SERVER_USER@$SERVER_HOST" "nginx -t && systemctl reload nginx"
    ok "Nginx 配置已同步并重载"
}

# --- 主入口 -------------------------------------------------------
COMPONENT="${1:-all}"

check_ssh

case "$COMPONENT" in
    frontend)
        deploy_frontend
        ssh $SSH_OPTS "$SERVER_USER@$SERVER_HOST" "nginx -t && systemctl reload nginx"
        remote_http_check "http://127.0.0.1/" "前端页面"
        ;;
    server|download)
        deploy_server
        ;;
    admin)
        deploy_admin
        ;;
    content)
        deploy_content
        ;;
    nginx)
        deploy_nginx
        ;;
    all|full)
        deploy_frontend
        deploy_server
        deploy_admin
        deploy_nginx
        remote_http_check "http://127.0.0.1/" "前端页面"
        remote_http_check "http://127.0.0.1/admin/" "管理后台界面"
        remote_http_check "http://127.0.0.1:8787/health" "下载服务器"
        remote_http_check "http://127.0.0.1:3001/health" "管理后台服务"
        ;;
    *)
        echo "用法: bash deploy.sh [frontend|server|admin|nginx|content|all]"
        echo ""
        echo "  frontend  — 同步前端源码并在服务器上基于服务器内容构建"
        echo "  server    — 仅部署下载服务器"
        echo "  admin     — 仅部署管理后台"
        echo "  nginx     — 仅同步 nginx.conf 并重载"
        echo "  content   — 在服务器上重新扫描内容、预打包并重建前端页面"
        echo "  all       — 部署全部组件（默认）"
        exit 1
        ;;
esac

echo ""
echo -e "${GREEN}============================================${NC}"
echo -e "${GREEN}  部署完成!${NC}"
echo -e "${GREEN}============================================${NC}"
echo "  前端:       http://$SERVER_HOST"
echo "  管理后台:   http://$SERVER_HOST/admin"
echo "  健康检查:   http://$SERVER_HOST/health"
