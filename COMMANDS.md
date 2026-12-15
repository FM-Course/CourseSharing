# 命令参考

## 项目结构

```
CourseSharing/
├── package.json              # 根目录 — 统一管理脚本
├── deploy.sh                 # 一键部署脚本（SSH + rsync + PM2）
├── server/package.json       # 下载服务器 — 文件下载 + ZIP 打包
├── frontend/package.json     # 前端 — VitePress 开发/构建
├── admin/package.json        # 管理后台 — 同时启动 Vue 3 客户端 + Express.js 服务端
└── update/scripts/           # 内容扫描与预打包脚本
```

---

## 根目录命令 (`~/CourseSharing/`)

### 开发环境

| 命令 | 说明 |
|------|------|
| `npm run dev` | 一键启动前端 (5173) + 下载服务器 (8787)（调用 `update/scripts/dev-all.sh`） |
| `npm run dev:frontend` | 仅启动前端开发服务器 |
| `npm run dev:server` | 仅启动下载服务器 |

### 内容管理

| 命令 | 说明 |
|------|------|
| `npm run content:scan` | 扫描 `content/`，生成 `build-data/state/`（索引、单课程 JSON、预打包状态） |
| `npm run content:scan:manifest-only` | 仅生成 `update/data/manifest.json`（用于变化检测，不更新前端数据；不进入 git） |
| `npm run content:prepackage` | 按 `state/prepacked.json` 指纹增量生成预打包 ZIP 到 `prepacked/`（需要系统 `zip` 命令） |

> 预打包目录结构：`prepacked/<Course>.zip`（课程级）与 `prepacked/<Course>/<Sub>.zip`（一级子目录）。

### 部署

| 命令 | 说明 |
|------|------|
| `bash deploy.sh` / `bash deploy.sh all` | 部署全部组件（content + frontend + server + admin + nginx）到生产服务器 |
| `bash deploy.sh content` | 在服务器上扫描/预打包服务器 `content/` 并重建前端页面（不覆盖服务器内容） |
| `bash deploy.sh frontend` | 同步前端源码到服务器，并在服务器上基于服务器课程内容构建 |
| `bash deploy.sh server` | 同步下载服务器并重启 PM2 服务 |
| `bash deploy.sh admin` | 构建并同步管理后台，重启 PM2 服务 |
| `bash deploy.sh nginx` | 同步 `nginx.conf` 并重载 Nginx |

### 已弃用的 R2 上传命令

`update/scripts/` 中的 R2 上传脚本已标记 `@DEPRECATED`，保留仅供历史参考：

- `npm run content:upload:prepacked` / `content:upload:prepacked:local`（调用 `upload-prepacked.js`）
- `update/scripts/upload-incremental.js`、`upload-manifest.js`、`manage-db.js`
- `update/scripts/update-all.sh`、`update-all.py`（依赖已移除的 `update/package.json` 和 R2 流程，当前不可用）

---

## 前端命令 (`~/CourseSharing/frontend/`)

| 命令 | 说明 |
|------|------|
| `npm run dev` | 生成课程页面 + 启动 VitePress 开发服务器 (5173) |
| `npm run build` | 从 `build-data/manifest.json` 生成课程页面并构建到 `docs/.vitepress/dist/` |
| `npm run preview` | 预览构建结果 |
| `npm run generate` | 仅生成课程页面（默认读取 `../build-data/state/index.json` 及对应课程 JSON） |
| `npm run deploy` | 生成页面 + 构建（等同于 generate + build） |

---

## 下载服务器命令 (`~/CourseSharing/server/`)

| 命令 | 说明 |
|------|------|
| `npm run dev` | 启动下载服务器 (端口 8787) |
| `npm start` | 同上（生产环境入口） |

### API 端点

| 端点 | 说明 |
|------|------|
| `GET /file/<Course/path>` | 下载单个文件 |
| `GET /folder/<Course>` | 下载课程级预打包 ZIP |
| `GET /folder/<Course/Sub>` | 下载一级子文件夹预打包 ZIP |
| `GET /folder/<Course/.../Deep>` | 动态打包深层文件夹（fflate，store 模式） |
| `HEAD /file/<Course/path>` | 获取文件元信息 |
| `POST /log/pageview` | 记录前端页面访问日志到 `server/logs/access.log` |
| `GET /health` | 健康检查 |
| `GET /` | 服务信息与端点列表 |

---

## 管理后台命令 (`~/CourseSharing/admin/`)

### 开发

| 命令 | 说明 |
|------|------|
| `npm run dev` | 同时启动 server (3001) + client (5174) |
| `npm run dev:server` | 仅启动后端（`cd server && npm run dev`，node --watch） |
| `npm run dev:client` | 仅启动前端（`cd client && npm run dev`） |

### 测试（`admin/server/`）

| 命令 | 说明 |
|------|------|
| `npm test` | 运行全部 API 集成测试（vitest + supertest） |
| `npm run test:watch` | 监听模式 |
| `npx vitest path/to/test.test.js` | 运行单个测试文件 |

### 构建与部署

| 命令 | 说明 |
|------|------|
| `npm run build` | 前端生产构建到 `client/dist/` |
| `npm start` | 生产启动后端（Express API，端口 3001） |

> 生产环境中 `/admin/` 静态页面由 Nginx 的 `alias` 提供（`admin/client/dist/`），Express 仅处理 `/admin/api/` 下的请求。

---

## 日常使用流程

### 新增/修改课程资料

```bash
# 1. 在 content/ 下添加或修改课程文件

# 2. 扫描生成 manifest
npm run content:scan

# 3. 重新生成预打包 ZIP（需要系统 zip 命令）
npm run content:prepackage

# 4. 重新生成课程页面并构建前端
cd frontend && npm run deploy

# 5. 部署到服务器（按需选择组件）
cd .. && bash deploy.sh all
```

### 使用管理后台（推荐）

```bash
cd admin && npm run dev
```

通过 Web UI 完成课程创建、文件上传、README 编辑、页面编辑、站点更新，后台会自动触发预打包和前端重建，无需手动执行命令行。

### 生产部署

```bash
bash deploy.sh
# 或仅部署变更的组件
bash deploy.sh frontend
bash deploy.sh content
```

---

## 兼容别名对照

部分旧命令已移除或更名，对应关系如下：

| 旧命令 | 当前等价操作 |
|--------|-------------|
| `npm run update-frontend` | `npm run content:scan` |
| `npm run dev:worker` | `npm run dev:server` |
| `npm run upload` / `npm run update-all` | 已弃用，R2 上传流程不再使用；部署请用 `bash deploy.sh` |
| `npm run release` | 不再提供，用 `content:scan` + `content:prepackage` + `frontend` 的 `npm run deploy` 替代 |
