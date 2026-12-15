# Update 文件夹说明

> 说明：早期的 Cloudflare R2 / Worker 上传流程已弃用。当前项目采用本地服务器方案（Nginx + Node 下载服务器 + 管理后台），本目录只保留当前仍在使用的扫描/预打包/开发脚本，以及若干已标记 `@DEPRECATED` 的历史脚本。

## 文件夹结构

```
update/
├── scripts/
│   ├── update-frontend-info.js    # 扫描 content/，生成 manifest.json（文件树 + 课程元数据）
│   ├── prepackage-folders.js      # 预打包课程级与一级子目录 ZIP（系统 zip 命令）
│   ├── dev-all.sh                 # 一键启动前端 + 下载服务器（根目录 npm run dev）
│   ├── upload-incremental.js      # [已弃用] R2 增量上传
│   ├── upload-prepacked.js        # [已弃用] 预打包 ZIP 上传到 R2
│   ├── upload-manifest.js         # [已弃用] manifest 上传到 R2
│   ├── manage-db.js               # [已弃用] 旧上传数据库管理
│   ├── update-all.sh              # [已弃用] 旧一键更新脚本（依赖已移除的 update/package.json 与 R2 流程）
│   ├── update-all.py              # [已弃用] 旧一键更新脚本 Python 版本
│   └── INCREMENTAL-README.deprecated.md  # [已弃用] R2 增量上传说明
├── data/
│   ├── manifest.json              # --manifest-only 生成的清单副本
│   ├── prepacked/                 # 旧预打包目录残留（当前预打包输出到根目录 prepacked/）
│   └── *.deprecated.json          # 旧 R2 上传记录/配置（已弃用）
├── logs/                          # 旧上传日志（已弃用流程残留）
└── backups/                       # 备份文件
```

> 注意：`update/` 目录下没有 `package.json`，所有脚本请从项目根目录通过 `npm run ...` 或 `node update/scripts/...` 调用。

## 当前使用流程

### 1. 生成 manifest（文件树 + 课程元数据）

```bash
# 根目录执行
npm run content:scan
# 等价于
node update/scripts/update-frontend-info.js

# 仅生成 update/data/manifest.json（供变化检测，不更新前端数据）
npm run content:scan:manifest-only
# 等价于
node update/scripts/update-frontend-info.js --manifest-only

# 指定 content 目录
node update/scripts/update-frontend-info.js --content_dir ./content
```

输出：
- `build-data/state/index.json`、`build-data/state/courses/*.json`、`build-data/state/prepacked.json`（拆分后的构建状态；不进入 git）
- 仅 `--manifest-only` 时输出 `update/data/manifest.json`

不再生成 `course-info.json`。

### 2. 预打包 ZIP

```bash
npm run content:prepackage
# 等价于 node update/scripts/prepackage-folders.js
```

- 读取 `build-data/state/index.json` 与 `build-data/state/courses/*.json`（可用 `BUILD_DATA_DIR` 覆盖）
- 使用系统 `zip` 命令（需已安装）生成 `prepacked/<Course>.zip` 和 `prepacked/<Course>/<Sub>.zip`
- 回写 manifest 中的 `prepackage.size` 字段

### 3. 重新生成前端页面并构建

```bash
cd frontend && npm run deploy
```

### 4. 部署到生产服务器

```bash
# 项目根目录
bash deploy.sh content   # 扫描 + 预打包 + 同步 content/prepacked/manifest
bash deploy.sh frontend  # 构建并同步前端静态站点
bash deploy.sh           # 部署全部组件
```

也可以通过管理后台的「更新站点」按钮触发相同流程（`content:scan` → 变化检测 → `content:prepackage` → `frontend` 的 `npm run deploy`）。

## 已弃用脚本（不再使用）

以下脚本已弃用，保留仅供历史参考（`upload-*.js`、`manage-db.js` 文件头部标注 `@DEPRECATED R2 存储已弃用`），执行需要已废弃的 Cloudflare R2 / wrangler 环境：

- `upload-incremental.js`
- `upload-prepacked.js`
- `upload-manifest.js`
- `manage-db.js`
- `update-all.sh` / `update-all.py`
- `INCREMENTAL-README.deprecated.md`

根目录 `package.json` 中的 `content:upload:prepacked` / `content:upload:prepacked:local` 仍指向弃用脚本。
