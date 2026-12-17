#!/usr/bin/env bash
#
# 每日检查 Git 仓库远端 commit，有更新则拉取（含子模块），失败最多重试 3 次，间隔 1 分钟
#
# 用法:
#   REPO_DIR=/opt/CourseSharing-src bash git-auto-update.sh
#
# 可配置环境变量:
#   REPO_DIR              Git 仓库目录（默认 /opt/CourseSharing-src）
#   REMOTE                远端名或 URL（默认 origin）
#   BRANCH                分支名（默认 main）
#   MAX_RETRIES           最大重试次数（默认 3）
#   RETRY_DELAY           重试间隔秒数（默认 60）
#   POST_UPDATE_HOOK      更新成功后的可选可执行脚本路径
#   LOG_FILE              可选日志文件路径
#
# 示例 crontab（每天 03:00 执行）:
#   0 3 * * * REPO_DIR=/opt/CourseSharing-src /usr/local/bin/git-auto-update.sh

set -euo pipefail

REPO_DIR="${REPO_DIR:-/opt/CourseSharing-src}"
REMOTE="${REMOTE:-origin}"
BRANCH="${BRANCH:-main}"
MAX_RETRIES="${MAX_RETRIES:-3}"
RETRY_DELAY="${RETRY_DELAY:-60}"
POST_UPDATE_HOOK="${POST_UPDATE_HOOK:-}"
LOG_FILE="${LOG_FILE:-}"


if [ "${1:-}" = "--help" ] || [ "${1:-}" = "-h" ]; then
    sed -n '2,25p' "$0" | sed 's/^# \{0,1\}//'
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

if ! command -v git >/dev/null 2>&1; then
    log "错误: 未找到 git 命令"
    exit 1
fi

if [ ! -d "$REPO_DIR/.git" ] && ! git -C "$REPO_DIR" rev-parse --is-inside-work-tree >/dev/null 2>&1; then
    log "错误: 不是 Git 工作目录: $REPO_DIR"
    exit 1
fi

cd "$REPO_DIR"

# 检查工作区是否有未提交的已跟踪文件改动，避免拉取冲突
if ! git diff --quiet || ! git diff --cached --quiet; then
    log "错误: 仓库存在未提交的本地修改，中止自动更新: $REPO_DIR"
    exit 1
fi

get_remote_sha() {
    git ls-remote "$REMOTE" "refs/heads/$BRANCH" 2>/dev/null | awk 'NR == 1 { print $1 }'
}

remote_sha=""
for attempt in $(seq 1 "$MAX_RETRIES"); do
    remote_sha="$(get_remote_sha || true)"
    if [ -n "$remote_sha" ]; then
        break
    fi
    log "获取远端 commit 失败 ($attempt/$MAX_RETRIES): $REMOTE/$BRANCH"
    if [ "$attempt" -lt "$MAX_RETRIES" ]; then
        log "等待 ${RETRY_DELAY} 秒后重试..."
        sleep "$RETRY_DELAY"
    fi
done

if [ -z "$remote_sha" ]; then
    log "错误: 连续 $MAX_RETRIES 次无法获取远端 commit，退出"
    exit 1
fi

local_sha="$(git rev-parse HEAD)"
if [ "$local_sha" = "$remote_sha" ]; then
    log "仓库已是最新 commit: $local_sha"
    exit 0
fi

log "检测到更新: $local_sha -> $remote_sha ($REMOTE/$BRANCH)"

success=0
for attempt in $(seq 1 "$MAX_RETRIES"); do
    log "开始拉取更新 ($attempt/$MAX_RETRIES)..."
    if git fetch "$REMOTE" "$BRANCH" && \
       git merge --ff-only FETCH_HEAD && \
       git submodule sync --recursive && \
       git submodule update --init --recursive; then
        success=1
        break
    fi

    log "第 $attempt 次拉取失败"
    if [ "$attempt" -lt "$MAX_RETRIES" ]; then
        log "等待 ${RETRY_DELAY} 秒后重试..."
        sleep "$RETRY_DELAY"
    fi
done

if [ "$success" -ne 1 ]; then
    log "错误: 连续 $MAX_RETRIES 次拉取失败，仓库仍停留在 $(git rev-parse HEAD)"
    exit 1
fi

new_sha="$(git rev-parse HEAD)"
log "拉取完成: $new_sha"

if [ -n "$POST_UPDATE_HOOK" ]; then
    if [ -x "$POST_UPDATE_HOOK" ]; then
        log "执行更新后钩子: $POST_UPDATE_HOOK ($local_sha -> $new_sha)"
        if ! REPO_DIR="$REPO_DIR" SOURCE_ROOT="$REPO_DIR" "$POST_UPDATE_HOOK" "$local_sha" "$new_sha"; then
            log "错误: 更新后钩子执行失败: $POST_UPDATE_HOOK"
            exit 1
        fi
    else
        log "警告: POST_UPDATE_HOOK 不可执行或不存在: $POST_UPDATE_HOOK"
    fi
fi
