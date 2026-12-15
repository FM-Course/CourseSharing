#!/bin/bash
#
# CourseSharing 一键部署脚本
# 用法: bash deploy.sh [frontend|server|admin|nginx|content|all]
#
# 默认部署全部组件到 192.168.100.176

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

# --- 前端部署 ----------------------------------------------------
deploy_frontend() {
    if [ ! -f "$LOCAL_ROOT/build-data/state/index.json" ]; then
        info "构建数据不存在，先扫描课程目录..."
        cd "$LOCAL_ROOT"
        npm run content:scan
    fi

    info "构建前端..."
    cd "$LOCAL_ROOT/frontend"
    npm run build
    ok "前端构建完成"

    ensure_remote_dir "$NGINX_ROOT"

    info "同步前端静态文件..."
    rsync -avz --delete -e "ssh $SSH_OPTS" \
        "$LOCAL_ROOT/frontend/docs/.vitepress/dist/" \
        "$SERVER_USER@$SERVER_HOST:$NGINX_ROOT/"
    ok "前端同步完成"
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

    info "安装依赖并重启 PM2 服务..."
    ssh $SSH_OPTS "$SERVER_USER@$SERVER_HOST" \
        "cd $SERVER_BASE/server && pm2 restart download-server"
    ok "下载服务器部署完成"
}

# --- 管理后台部署 --------------------------------------------------
deploy_admin() {
    local CLIENT_DIR="$LOCAL_ROOT/admin/client"
    local VITE_DEV="$CLIENT_DIR/vite.config.js"
    local VITE_DEPLOY="$CLIENT_DIR/vite.config.js.deploy"

    info "构建管理后台前端（使用生产 base）..."
    cp "$VITE_DEV" "$VITE_DEV.dev.bak"
    cp "$VITE_DEPLOY" "$VITE_DEV"
    cd "$CLIENT_DIR"
    npm run build
    mv "$VITE_DEV.dev.bak" "$VITE_DEV"
    ok "管理后台前端构建完成"

    ensure_remote_dir "$SERVER_BASE/admin"

    info "同步管理后台..."
    rsync -avz --delete \
        --exclude='node_modules' \
        --exclude='client/node_modules' \
        --exclude='.env' \
        -e "ssh $SSH_OPTS" \
        "$LOCAL_ROOT/admin/" \
        "$SERVER_USER@$SERVER_HOST:$SERVER_BASE/admin/"

    info "安装依赖并重启 PM2 服务..."
    ssh $SSH_OPTS "$SERVER_USER@$SERVER_HOST" \
        "cd $SERVER_BASE/admin/server && pm2 restart admin-server"
    ok "管理后台部署完成"
}

# --- 内容同步（可选）----------------------------------------------
deploy_content() {
    info "扫描内容变更..."
    cd "$LOCAL_ROOT"
    npm run content:scan
    npm run content:prepackage
    ok "内容扫描和预打包完成"

    ensure_remote_dir "$SERVER_BASE/content"
    ensure_remote_dir "$SERVER_BASE/prepacked"

    info "同步课程内容..."
    rsync -avz -e "ssh $SSH_OPTS" \
        "$LOCAL_ROOT/content/" \
        "$SERVER_USER@$SERVER_HOST:$SERVER_BASE/content/"

    info "同步预打包文件..."
    rsync -avz -e "ssh $SSH_OPTS" \
        "$LOCAL_ROOT/prepacked/" \
        "$SERVER_USER@$SERVER_HOST:$SERVER_BASE/prepacked/"

    info "同步构建状态文件..."
    ensure_remote_dir "$SERVER_BASE/build-data/state"
    rsync -avz --delete -e "ssh $SSH_OPTS" \
        "$LOCAL_ROOT/build-data/state/" \
        "$SERVER_USER@$SERVER_HOST:$SERVER_BASE/build-data/state/"

    ok "内容同步完成"
}

# --- Nginx 部署 ----------------------------------------------------
deploy_nginx() {
    local NGINX_CONF="/etc/nginx/sites-available/coursesharing"
    local NGINX_ENABLED="/etc/nginx/sites-enabled/coursesharing"

    info "同步 Nginx 配置..."
    ssh $SSH_OPTS "$SERVER_USER@$SERVER_HOST" "cp $NGINX_CONF ${NGINX_CONF}.bak.\$(date +%Y%m%d%H%M%S)"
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
        deploy_content
        deploy_frontend
        deploy_server
        deploy_admin
        reload_nginx
        ;;
    *)
        echo "用法: bash deploy.sh [frontend|server|admin|nginx|content|all]"
        echo ""
        echo "  frontend  — 仅部署前端静态站点"
        echo "  server    — 仅部署下载服务器"
        echo "  admin     — 仅部署管理后台"
        echo "  nginx     — 仅同步 nginx.conf 并重载"
        echo "  content   — 仅同步课程内容和 manifest"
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
