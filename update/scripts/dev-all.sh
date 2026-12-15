#!/bin/bash

# 一键启动本地开发环境
# 同时启动前端、下载服务器和管理后台

PROJECT_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$PROJECT_ROOT"

echo "========================================"
echo "启动本地开发环境"
echo "========================================"
echo ""

# 检查 Node.js 是否安装
if ! command -v node &> /dev/null; then
    echo "错误: node 未安装，请先安装 Node.js"
    exit 1
fi

# 检查前端依赖
if [ ! -d "frontend/node_modules" ]; then
    echo "安装前端依赖..."
    cd frontend
    npm install
    cd ..
fi

# 检查下载服务器依赖
if [ ! -d "server/node_modules" ]; then
    echo "安装下载服务器依赖..."
    cd server
    npm install
    cd ..
fi

# 检查管理后台依赖
if [ ! -d "admin/node_modules" ] || [ ! -d "admin/client/node_modules" ] || [ ! -d "admin/server/node_modules" ]; then
    echo "安装管理后台依赖..."
    cd admin
    [ -d node_modules ] || npm install
    cd client
    [ -d node_modules ] || npm install
    cd ../server
    [ -d node_modules ] || npm install
    cd "$PROJECT_ROOT"
fi

# 启动前端（后台运行）
echo "扫描课程目录生成构建数据..."
npm run content:scan

echo "启动前端预览 (端口 5173)..."
cd "$PROJECT_ROOT/frontend"
npm run dev &
FRONTEND_PID=$!
echo "Frontend PID: $FRONTEND_PID"

# 等待前端启动
sleep 5

# 启动下载服务器（后台运行）
echo "启动下载服务器 (端口 8787)..."
cd "$PROJECT_ROOT/server"
node download-server.js &
SERVER_PID=$!
echo "Server PID: $SERVER_PID"

# 启动管理后台（后端 3001 + 前端 5174）
echo "启动管理后台 (后端 3001 / 前端 5174)..."
cd "$PROJECT_ROOT/admin"
npm run dev &
ADMIN_PID=$!
echo "Admin PID: $ADMIN_PID"

echo ""
echo "========================================"
echo "开发环境已启动!"
echo "========================================"
echo "前端预览:     http://localhost:5173"
echo "下载服务器:   http://localhost:8787"
echo "管理后台:     http://localhost:5174 (API: http://localhost:3001)"
echo ""
echo "按 Ctrl+C 停止所有服务"
echo "========================================"

kill_tree() {
    local pid="$1"
    [ -z "$pid" ] && return
    if command -v pgrep >/dev/null 2>&1; then
        local children
        children=$(pgrep -P "$pid" 2>/dev/null)
        for child in $children; do
            kill_tree "$child"
        done
    fi
    kill "$pid" 2>/dev/null || true
}

cleanup() {
    echo "正在停止服务..."
    kill_tree "$ADMIN_PID"
    kill_tree "$FRONTEND_PID"
    kill_tree "$SERVER_PID"
    wait 2>/dev/null
    exit 0
}

# 等待中断信号
trap cleanup INT TERM

wait
