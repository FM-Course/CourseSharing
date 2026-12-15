#!/bin/bash

# 颜色定义
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
CYAN='\033[0;36m'
MAGENTA='\033[0;35m'
NC='\033[0m' # No Color

# 项目根目录
PROJECT_ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
cd "$PROJECT_ROOT"

# 询问运行模式
ask_mode() {
    echo -e "${CYAN}══════════════════════════════════════════════════════════════════${NC}"
    echo -e "${CYAN}           CourseSharing 课程资料一键更新脚本${NC}"
    echo -e "${CYAN}══════════════════════════════════════════════════════════════════${NC}"
    echo ""
    echo -e "${BLUE}[重要提示]${NC}"
    echo -e "  本脚本会先检测文件变化："
    echo -e "  ${CYAN}→${NC} 如果 manifest.json 没有变化，将提前退出，不执行后续步骤"
    echo -e "  ${CYAN}→${NC} 只有检测到文件变化时，才会继续执行更新"
    echo ""
    echo -e "${BLUE}请选择运行模式：${NC}"
    echo ""
    echo -e "  ${GREEN}[1] 本地调试模式${NC}"
    echo -e "     • 扫描课程目录生成 manifest"
    echo -e "     • 上传到本地 R2（--local）"
    echo -e "     • 不推送到 GitHub"
    echo -e "     ${CYAN}→ 适合本地调试 Worker${NC}"
    echo ""
    echo -e "  ${BLUE}[2] 完整发布模式${NC}"
    echo -e "     • 扫描课程目录生成 manifest"
    echo -e "     • 上传文件到远程 R2（manifest 由 Worker 自动写入）"
    echo -e "     • 推送到 GitHub"
    echo -e "     ${CYAN}→ 适合正式发布${NC}"
    echo ""
    echo -e "${CYAN}──────────────────────────────────────────────────────────────────────${NC}"
    echo ""

    while true; do
        read -p "$(echo -e "${YELLOW}请选择模式 [1=本地, 2=完整] ${NC}")" -n 1 -r
        echo ""
        case $REPLY in
            [1])
                MODE="local"
                echo -e "${GREEN}→ 已选择：本地调试模式${NC}"
                return 0
                ;;
            [2])
                MODE="full"
                echo -e "${GREEN}→ 已选择：完整发布模式${NC}"
                return 0
                ;;
            *)
                echo -e "${RED}无效输入，请输入 1 或 2${NC}"
                ;;
        esac
    done
}

# 显示当前模式的执行计划
show_plan() {
    echo ""
    echo -e "${BLUE}[执行计划]${NC}"
    echo ""

    case $MODE in
        local)
            echo -e "  ${YELLOW}步骤 0${NC}: 检测文件变化（先执行）"
            echo -e "          ${CYAN}→${NC} 检查是否需要继续"
            echo -e "          ${GREEN}(本地操作)${NC}"
            echo ""
            echo -e "  ${YELLOW}步骤 1${NC}: 扫描课程目录，生成 manifest.json"
            echo -e "          ${CYAN}→${NC} 生成文件清单和课程信息"
            echo -e "          ${GREEN}(本地操作)${NC}"
            echo ""
            echo -e "  ${YELLOW}步骤 2${NC}: 预打包一级文件夹"
            echo -e "          ${CYAN}→${NC} 使用系统 zip 命令打包"
            echo -e "          ${GREEN}(本地操作)${NC}"
            echo ""
            echo -e "  ${YELLOW}步骤 3${NC}: 上传 manifest.json 到本地 R2"
            echo -e "          ${CYAN}→${NC} 使用 --local 模式"
            echo -e "          ${GREEN}(本地 R2)${NC}"
            echo ""
            echo -e "  ${YELLOW}步骤 4${NC}: 增量上传课程文件到本地 R2"
            echo -e "          ${CYAN}→${NC} 只上传新增或修改的文件"
            echo -e "          ${GREEN}(本地 R2)${NC}"
            echo ""
            echo -e "  ${YELLOW}步骤 5${NC}: 上传预打包 ZIP 到本地 R2"
            echo -e "          ${CYAN}→${NC} 增量上传，删除旧包"
            echo -e "          ${GREEN}(本地 R2)${NC}"
            ;;
        full)
            echo -e "  ${YELLOW}步骤 0${NC}: 检测文件变化（先执行）"
            echo -e "          ${CYAN}→${NC} 检查是否需要继续"
            echo -e "          ${GREEN}(本地操作)${NC}"
            echo ""
            echo -e "  ${YELLOW}步骤 1${NC}: 扫描课程目录，生成 manifest.json"
            echo -e "          ${CYAN}→${NC} 生成文件清单和课程信息"
            echo -e "          ${GREEN}(本地操作)${NC}"
            echo ""
            echo -e "  ${YELLOW}步骤 2${NC}: 预打包一级文件夹"
            echo -e "          ${CYAN}→${NC} 使用系统 zip 命令打包"
            echo -e "          ${GREEN}(本地操作)${NC}"
            echo ""
            echo -e "  ${YELLOW}步骤 3${NC}: 增量上传课程文件到 Cloudflare R2"
            echo -e "          ${CYAN}→${NC} 上传新增或修改的文件"
            echo -e "          ${MAGENTA}(远程 R2)${NC}"
            echo ""
            echo -e "  ${YELLOW}步骤 4${NC}: 上传预打包 ZIP 到 Cloudflare R2"
            echo -e "          ${CYAN}→${NC} 增量上传，删除旧包"
            echo -e "          ${MAGENTA}(远程 R2)${NC}"
            echo ""
            echo -e "  ${YELLOW}步骤 5${NC}: 提交前端项目到 GitHub"
            echo -e "          ${CYAN}→${NC} 触发 GitHub Actions 刷新 Worker 缓存"
            echo -e "          ${MAGENTA}(远程操作)${NC}"
            echo ""
            echo -e "${GREEN}为什么按这个顺序？${NC}"
            echo -e "  ${CYAN}→${NC} Worker 的 /refresh-manifest 端点会自动从 GitHub 获取 manifest 并写入 R2"
            echo -e "  ${CYAN}→${NC} 先上传所有文件，再触发 Worker 刷新，确保数据一致性"
            ;;
    esac
    echo ""
}

# 检测文件是否有变化
check_file_changes() {
    echo -e "${CYAN}══════════════════════════════════════════════════════════════════${NC}"
    if [ "$MODE" = "local" ]; then
        echo -e "${YELLOW}[步骤 0/6] 检测变化${NC}"
    else
        echo -e "${YELLOW}[步骤 0/5] 检测变化${NC}"
    fi
    echo -e "${CYAN}──────────────────────────────────────────────────────────────────────${NC}"
    echo ""

    # 备份当前的 manifest.json（如果存在）
    MANIFEST_PATH="$PROJECT_ROOT/frontend/docs/.vitepress/public/manifest.json"
    BACKUP_PATH="$PROJECT_ROOT/update/data/manifest.temp.backup.json"

    if [ -f "$MANIFEST_PATH" ]; then
        cp "$MANIFEST_PATH" "$BACKUP_PATH"
        echo -e "${BLUE}已备份当前 manifest.json${NC}"
    fi

    # 运行扫描（仅生成 manifest）
    echo -e "${BLUE}正在扫描文件以检测变化...${NC}"
    echo ""

    cd "$PROJECT_ROOT/update"
    npm run content:scan:manifest-only

    # 比较新旧 manifest
    echo ""
    echo -e "${BLUE}比较 manifest 变化...${NC}"

    # 将新生成的 manifest 复制到临时位置用于比较
    NEW_MANIFEST="$PROJECT_ROOT/update/data/manifest.json"

    if [ ! -f "$NEW_MANIFEST" ]; then
        echo -e "${RED}错误: 未能生成 manifest.json${NC}"
        return 1
    fi

    # 如果有备份，进行比较
    if [ -f "$BACKUP_PATH" ]; then
        # 提取 files 部分进行比较（忽略 version 时间戳）
        node -e "
            const fs = require('fs');
            const old_manifest = JSON.parse(fs.readFileSync('$BACKUP_PATH', 'utf8'));
            const new_manifest = JSON.parse(fs.readFileSync('$NEW_MANIFEST', 'utf8'));
            const oldFiles = JSON.stringify(old_manifest.files);
            const newFiles = JSON.stringify(new_manifest.files);

            // 第0步只检测课程文件变化
            // prepackages 是在步骤2才生成的，不在这里检测
            if (oldFiles === newFiles) {
                console.log('NO_CHANGE');
            } else {
                const oldCount = Object.keys(old_manifest.files || {}).length;
                const newCount = Object.keys(new_manifest.files || {}).length;
                console.log('CHANGED:' + oldCount + ':' + newCount);
            }
        " > "$PROJECT_ROOT/update/data/manifest-compare.txt"

        COMPARE_RESULT=$(cat "$PROJECT_ROOT/update/data/manifest-compare.txt")
        rm "$PROJECT_ROOT/update/data/manifest-compare.txt"

        if [[ "$COMPARE_RESULT" == "NO_CHANGE" ]]; then
            # 没有变化，恢复备份的 manifest
            mv "$BACKUP_PATH" "$MANIFEST_PATH"
            echo ""
            echo -e "${YELLOW}══════════════════════════════════════════════════════════════════${NC}"
            echo -e "${YELLOW}               ⚠️  课程文件没有变化${NC}"
            echo -e "${YELLOW}══════════════════════════════════════════════════════════════════${NC}"
            echo ""
            echo -e "${BLUE}检测结果:${NC}"
            echo -e "  ${CYAN}→${NC} manifest.json 中的文件清单完全相同"
            echo ""
            echo -e "${YELLOW}但是，可能需要生成/更新预打包 ZIP！${NC}"
            echo ""

            # 询问用户是否继续
            while true; do
                read -p "$(echo -e "${YELLOW}是否继续执行预打包和上传步骤？[Y/n] ${NC}")" -n 1 -r
                echo ""
                case $REPLY in
                    [Yy]|"")
                        echo -e "${GREEN}继续执行更新步骤...${NC}"
                        echo ""
                        return 0
                        ;;
                    [Nn])
                        echo ""
                        echo -e "${GREEN}项目已是最新状态！${NC}"
                        echo ""
                        return 2
                        ;;
                    *)
                        echo -e "${RED}无效输入，请输入 Y 或 N${NC}"
                        ;;
                esac
            done
        else
            # 有变化
            CHANGED_INFO=$(echo "$COMPARE_RESULT" | cut -d':' -f2-)
            OLD_COUNT=$(echo "$CHANGED_INFO" | cut -d':' -f1)
            NEW_COUNT=$(echo "$CHANGED_INFO" | cut -d':' -f2)
            echo -e "${YELLOW}检测到文件变化！${NC}"
            echo -e "  原文件数: ${OLD_COUNT}"
            echo -e "  新文件数: ${NEW_COUNT}"
            echo -e "  变化: $((NEW_COUNT - OLD_COUNT)) 个文件"
            echo ""
            echo -e "${GREEN}继续执行更新步骤...${NC}"
        fi
    else
        # 没有备份，说明是第一次运行
        echo -e "${YELLOW}未找到现有的 manifest.json，这是第一次运行${NC}"
        echo -e "${GREEN}继续执行更新步骤...${NC}"
    fi

    # 清理备份
    if [ -f "$BACKUP_PATH" ]; then
        rm "$BACKUP_PATH"
    fi

    echo ""
    return 0
}

# 询问 commit message
ask_commit_message() {
    local default_msg="Update frontend information and manifest.json"

    echo ""
    echo -e "${CYAN}──────────────────────────────────────────────────────────────────────${NC}"
    echo -e "${YELLOW}[Git Commit]${NC} 请选择提交信息"
    echo -e "${CYAN}──────────────────────────────────────────────────────────────────────${NC}"
    echo ""
    echo -e "  默认提交信息："
    echo -e "    ${BLUE}\"${default_msg}\"${NC}"
    echo ""

    while true; do
        echo ""
        read -p "$(echo -e "${YELLOW}请选择 [D=使用默认, C=自定义, Q=跳过提交] ${NC}")" -n 1 -r
        echo ""
        case $REPLY in
            [Dd])
                COMMIT_MSG="$default_msg"
                echo -e "${GREEN}→ 使用默认提交信息${NC}"
                return 0
                ;;
            [Cc])
                echo ""
                read -p "$(echo -e "${YELLOW}请输入提交信息：${NC}")" -r COMMIT_MSG
                if [ -z "$COMMIT_MSG" ]; then
                    echo -e "${RED}提交信息不能为空${NC}"
                    continue
                fi
                echo -e "${GREEN}→ 使用自定义提交信息：${BLUE}\"${COMMIT_MSG}\"${NC}"
                return 0
                ;;
            [Qq])
                COMMIT_MSG=""
                echo -e "${YELLOW}→ 跳过 Git 提交${NC}"
                return 1
                ;;
            *)
                echo -e "${RED}无效输入，请输入 D、C 或 Q${NC}"
                ;;
        esac
    done
}

# ==========================================
# 主程序开始
# ==========================================

# 询问模式
ask_mode

# 显示执行计划
show_plan

# 确认开始
read -p "$(echo -e "${YELLOW}确认开始执行？[Y/n] ${NC}")" -n 1 -r
echo ""
echo ""
if [[ ! $REPLY =~ ^[Yy]$ ]] && [[ ! -z $REPLY ]]; then
    echo -e "${RED}操作已取消。${NC}"
    exit 0
fi

# 先检测文件变化
check_file_changes
CHANGE_RESULT=$?

if [ $CHANGE_RESULT -eq 2 ]; then
    # 没有变化，提前退出
    exit 0
elif [ $CHANGE_RESULT -ne 0 ]; then
    # 出错
    echo -e "${RED}检测文件变化时出错${NC}"
    exit 1
fi

# ==========================================
# 本地调试模式
# ==========================================
if [ "$MODE" = "local" ]; then
    # 步骤1：扫描课程目录
    echo -e "${CYAN}══════════════════════════════════════════════════════════════════${NC}"
    echo -e "${YELLOW}[步骤 1/6]${NC} 扫描课程目录，生成 manifest.json"
    echo -e "${CYAN}──────────────────────────────────────────────────────────────────────${NC}"
    echo -e "${BLUE}说明:${NC} 扫描 content/ 目录下的所有课程文件，生成文件清单"
    echo -e "        manifest.json，同时提取课程信息到 course-info.json"
    echo ""

    cd "$PROJECT_ROOT/update"
    npm run content:scan

    if [ $? -ne 0 ]; then
        echo -e "${RED}错误: 生成 manifest.json 失败${NC}"
        exit 1
    fi

    cp "$PROJECT_ROOT/frontend/docs/.vitepress/public/manifest.json" "$PROJECT_ROOT/update/data/manifest.json"
    echo -e "${GREEN}✓ manifest.json 和 course-info.json 已生成${NC}"
    echo ""

    # 步骤2：预打包一级文件夹
    echo -e "${CYAN}══════════════════════════════════════════════════════════════════${NC}"
    echo -e "${YELLOW}[步骤 2/6]${NC} 预打包一级文件夹"
    echo -e "${CYAN}──────────────────────────────────────────────────────────────────────${NC}"
    echo -e "${BLUE}说明:${NC} 使用系统 zip 命令预打包所有一级子文件夹"
    echo ""

    cd "$PROJECT_ROOT/update"
    node scripts/prepackage-folders.js

    if [ $? -ne 0 ]; then
        echo -e "${RED}错误: 预打包失败${NC}"
        exit 1
    fi

    echo -e "${GREEN}✓ 预打包完成${NC}"
    echo ""

    # 步骤3：上传 manifest 到本地 R2
    echo -e "${CYAN}══════════════════════════════════════════════════════════════════${NC}"
    echo -e "${YELLOW}[步骤 3/6]${NC} 上传 manifest.json 到本地 R2"
    echo -e "${CYAN}──────────────────────────────────────────────────────────────────────${NC}"
    echo -e "${BLUE}说明:${NC} 使用 --local 模式上传到本地 R2，供本地 Worker 调试使用"
    echo ""

    cd "$PROJECT_ROOT/update"
    node scripts/upload-manifest.js --debug

    if [ $? -ne 0 ]; then
        echo -e "${RED}错误: 上传 manifest.json 到本地 R2 失败${NC}"
        exit 1
    fi

    echo -e "${GREEN}✓ manifest.json 已成功上传到本地 R2${NC}"
    echo ""

    # 步骤4：增量上传文件到本地 R2
    echo -e "${CYAN}══════════════════════════════════════════════════════════════════${NC}"
    echo -e "${YELLOW}[步骤 4/6]${NC} 增量上传课程文件到本地 R2"
    echo -e "${CYAN}──────────────────────────────────────────────────────────────────────${NC}"
    echo -e "${BLUE}说明:${NC} 扫描 content/ 目录，只上传新增或修改的文件到本地 R2"
    echo ""

    cd "$PROJECT_ROOT/update"
    node scripts/upload-incremental.js --debug

    if [ $? -ne 0 ]; then
        echo -e "${RED}错误: 上传文件到本地 R2 失败${NC}"
        exit 1
    fi

    echo -e "${GREEN}✓ 课程文件已同步到本地 R2${NC}"
    echo ""

    # 步骤5：上传预打包 ZIP 到本地 R2
    echo -e "${CYAN}══════════════════════════════════════════════════════════════════${NC}"
    echo -e "${YELLOW}[步骤 5/6]${NC} 上传预打包 ZIP 到本地 R2"
    echo -e "${CYAN}──────────────────────────────────────────────────────────────────────${NC}"
    echo -e "${BLUE}说明:${NC} 增量上传预打包 ZIP，删除旧包"
    echo ""

    cd "$PROJECT_ROOT/update"
    node scripts/upload-prepacked.js --debug

    if [ $? -ne 0 ]; then
        echo -e "${RED}错误: 上传预打包 ZIP 到本地 R2 失败${NC}"
        exit 1
    fi

    echo -e "${GREEN}✓ 预打包 ZIP 已同步到本地 R2${NC}"
    echo ""

    # 完成
    echo -e "${CYAN}══════════════════════════════════════════════════════════════════${NC}"
    echo -e "${GREEN}                    ✅ 本地调试模式完成！${NC}"
    echo -e "${CYAN}══════════════════════════════════════════════════════════════════${NC}"
    echo ""
    echo -e "${BLUE}总结:${NC}"
    echo -e "  ✓ manifest.json 已生成"
    echo -e "  ✓ course-info.json 已生成"
    echo -e "  ✓ 一级文件夹已预打包"
    echo -e "  ✓ manifest.json 已上传到本地 R2"
    echo -e "  ✓ 课程文件已上传到本地 R2"
    echo -e "  ✓ 预打包 ZIP 已上传到本地 R2"
    echo ""
    echo -e "${YELLOW}现在可以启动本地 Worker 进行调试了。${NC}"
    echo -e "  cd worker && npm run dev"
    echo ""
    exit 0
fi

# ==========================================
# 完整发布模式
# ==========================================

# 步骤1：扫描课程目录
echo -e "${CYAN}══════════════════════════════════════════════════════════════════${NC}"
echo -e "${YELLOW}[步骤 1/5]${NC} 扫描课程目录，生成 manifest.json"
echo -e "${CYAN}──────────────────────────────────────────────────────────────────────${NC}"
echo -e "${BLUE}说明:${NC} 扫描 content/ 目录下的所有课程文件，生成文件清单"
echo -e "        manifest.json，同时提取课程信息到 course-info.json"
echo ""

cd "$PROJECT_ROOT/update"
npm run content:scan

if [ $? -ne 0 ]; then
    echo -e "${RED}错误: 生成 manifest.json 失败${NC}"
    exit 1
fi

cp "$PROJECT_ROOT/frontend/docs/.vitepress/public/manifest.json" "$PROJECT_ROOT/update/data/manifest.json"
echo -e "${GREEN}✓ manifest.json 和 course-info.json 已生成${NC}"
echo ""

# 步骤2：预打包一级文件夹
echo -e "${CYAN}══════════════════════════════════════════════════════════════════${NC}"
echo -e "${YELLOW}[步骤 2/5]${NC} 预打包一级文件夹"
echo -e "${CYAN}──────────────────────────────────────────────────────────────────────${NC}"
echo -e "${BLUE}说明:${NC} 使用系统 zip 命令预打包所有一级子文件夹"
echo ""

cd "$PROJECT_ROOT/update"
node scripts/prepackage-folders.js

if [ $? -ne 0 ]; then
    echo -e "${RED}错误: 预打包失败${NC}"
    exit 1
fi

echo -e "${GREEN}✓ 预打包完成${NC}"
echo ""

# 步骤3：增量上传课程文件到 R2
echo -e "${CYAN}══════════════════════════════════════════════════════════════════${NC}"
echo -e "${YELLOW}[步骤 3/5]${NC} 增量上传课程文件到 Cloudflare R2"
echo -e "${CYAN}──────────────────────────────────────────────────────────────────────${NC}"
echo -e "${BLUE}说明:${NC} 扫描 content/ 目录，只上传新增或修改的文件到远程 R2"
echo ""
echo -e "${GREEN}为什么这一步在 GitHub push 之前？${NC}"
echo -e "  ${CYAN}→${NC} 确保 manifest 中引用的所有文件都已存在于 R2"
echo -e "  ${CYAN}→${NC} 避免用户点击下载时出现 '文件不存在' 的错误"
echo ""

cd "$PROJECT_ROOT/update"
node scripts/upload-incremental.js

if [ $? -ne 0 ]; then
    echo -e "${RED}错误: 上传文件到 R2 失败${NC}"
    exit 1
fi

echo -e "${GREEN}✓ 课程文件已同步到 R2${NC}"
echo ""

# 步骤4：上传预打包 ZIP 到 R2
echo -e "${CYAN}══════════════════════════════════════════════════════════════════${NC}"
echo -e "${YELLOW}[步骤 4/5]${NC} 上传预打包 ZIP 到 Cloudflare R2"
echo -e "${CYAN}──────────────────────────────────────────────────────────────────────${NC}"
echo -e "${BLUE}说明:${NC} 增量上传预打包 ZIP，删除旧包"
echo ""

cd "$PROJECT_ROOT/update"
node scripts/upload-prepacked.js --remote

if [ $? -ne 0 ]; then
    echo -e "${RED}错误: 上传预打包 ZIP 到 R2 失败${NC}"
    exit 1
fi

echo -e "${GREEN}✓ 预打包 ZIP 已同步到 R2${NC}"
echo ""

# 步骤5：提交前端项目到 GitHub
echo -e "${CYAN}══════════════════════════════════════════════════════════════════${NC}"
echo -e "${YELLOW}[步骤 5/5]${NC} 提交前端项目到 GitHub 仓库"
echo -e "${CYAN}──────────────────────────────────────────────────────────────────────${NC}"
echo -e "${BLUE}说明:${NC} 提交代码到 GitHub，触发 GitHub Actions 自动刷新 Worker 缓存"
echo ""
echo -e "${GREEN}为什么这是最后一步？${NC}"
echo -e "  ${CYAN}→${NC} GitHub push 会触发 Actions 调用 Worker 的 /refresh-manifest"
echo -e "  ${CYAN}→${NC} Worker 会从 GitHub raw 获取最新的 manifest 并写入 R2"
echo -e "  ${CYAN}→${NC} 此时 R2 中的文件都已准备就绪"
echo -e "  ${CYAN}→${NC} 用户下载时不会出现文件缺失的问题"
echo ""

cd "$PROJECT_ROOT/frontend"
git add .

if git diff --cached --quiet; then
    echo -e "${YELLOW}项目中没有任何变动，无需提交。${NC}"
else
    # 询问 commit message
    if ask_commit_message; then
        git commit -m "$COMMIT_MSG"
        git push origin main

        if [ $? -ne 0 ]; then
            echo -e "${RED}错误: Git push 失败${NC}"
            exit 1
        fi

        echo -e "${GREEN}✓ 前端项目已成功提交到 GitHub 仓库${NC}"
        echo ""
        echo -e "${BLUE}提示:${NC} GitHub Actions 会自动触发，刷新 Worker 缓存"
        echo -e "      可以在 GitHub 仓库的 Actions 页面查看执行状态"
    else
        echo -e "${YELLOW}已跳过 Git 提交。${NC}"
        echo ""
        echo -e "${BLUE}提示:${NC} 如需提交，请手动运行 git commit 和 git push"
    fi
fi

# 完成总结
echo ""
echo -e "${CYAN}══════════════════════════════════════════════════════════════════${NC}"
echo -e "${GREEN}                    ✅ 所有更新操作已完成！${NC}"
echo -e "${CYAN}══════════════════════════════════════════════════════════════════${NC}"
echo ""
echo -e "${BLUE}总结:${NC}"
echo -e "  ✓ manifest.json 已生成"
echo -e "  ✓ 课程文件已同步到 R2"
if [ -n "$COMMIT_MSG" ]; then
    echo -e "  ✓ 前端代码已推送到 GitHub"
    echo -e "  ✓ Worker 将从 GitHub 获取 manifest 并写入 R2"
fi
echo ""
if [ -n "$COMMIT_MSG" ]; then
    echo -e "${YELLOW}现在可以访问网站验证更新是否生效。${NC}"
else
    echo -e "${YELLOW}R2 文件已更新，但 GitHub 未推送。如需刷新 Worker，请手动 push。${NC}"
fi
echo ""
