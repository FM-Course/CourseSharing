# BNBU-FM 课程资料共享平台

北京师范大学-香港浸会大学联合国际学院（BNBU）金融数学专业课程资料共享网站，支持课程资料浏览、下载和管理。

## 项目架构

```
CourseSharing/
├── content/              # 课程资料目录（每门课程一个文件夹）
├── prepacked/            # 预打包的 ZIP 文件，用于快速下载
├── frontend/             # VitePress 静态站点
├── server/               # 本地下载服务器（端口 8787）
├── admin/                # Web 管理后台（Vue 3 + Express.js）
├── update/               # 内容管理脚本（部分 R2 脚本已弃用）
├── deploy.sh             # 一键部署脚本（SSH + rsync 代码，服务器端基于服务器内容构建前端）
├── nginx.conf            # Nginx 反向代理配置
└── package.json          # 根目录统一管理脚本
```

## 技术栈

| 组件 | 技术 |
|------|------|
| 前端站点 | VitePress + Vue 3 |
| 下载服务 | Node.js HTTP Server + fflate 动态 ZIP 打包 |
| 管理后台 | Vue 3 + Naive UI（前端）+ Express.js（API） |
| Web 服务器 | Nginx 反向代理 + 静态文件服务 |
| 进程管理 | PM2（生产环境） |
| 远程存储（已弃用） | Cloudflare R2（仅保留历史脚本） |

## 请求流转（生产环境）

```
用户浏览器 → Nginx (:80)
  ├── /                  → VitePress 静态站点
  ├── /file/*, /folder/* → 下载服务器 (:8787)
  ├── /admin/            → 管理后台静态文件（admin/client/dist/，由 Nginx alias 提供）
  ├── /admin/api/        → 管理后台 API（Express :3001）
  ├── /log/*             → 下载服务器（前端页面访问日志）
  └── /health            → 下载服务器健康检查
```

## 下载工作流

用户点击下载按钮后的处理流程：

1. **前端发起请求** — `FileTree.vue` 组件通过 `fetch` 向 `/file/` 或 `/folder/` 发送请求
2. **Nginx 代理** — 将下载请求转发到本地下载服务器（`server/download-server.js`）
3. **下载服务器处理**：
   - **单文件**：直接从 `content/` 目录读取，流式返回
   - **课程/一级子文件夹**：从 `prepacked/` 目录读取预打包 ZIP，流式返回
   - **深层文件夹**：动态遍历文件，使用 fflate 在内存中打包 ZIP（store 模式，零压缩）

### 技术特点

| 特性 | 说明 |
|------|------|
| 流式传输 | 大文件通过 `fs.createReadStream` 直接管道输出，不占用内存 |
| 预打包 ZIP | 课程级和一级子文件夹提前打包，下载即时响应 |
| 动态打包 | 深层路径自动遍历打包，无需预先配置 |
| CORS 支持 | 所有端点均配置跨域头，支持前后端分离部署 |
| 下载日志 | 自动记录所有下载请求到 `server/logs/download.log` |
| 页面访问日志 | 前端 tracker 上报 `POST /log/pageview`，写入 `server/logs/access.log`，供管理后台统计 |

---

## 本地开发

### 环境要求

- Node.js >= 18.0.0
- npm

### 安装依赖

```bash
cd ~/CourseSharing

# 安装各模块依赖
cd frontend && npm install && cd ..
cd server && npm install && cd ..
cd admin && npm install && cd ..
cd admin/client && npm install && cd ../server && npm install && cd ../..
```

### 启动开发环境

```bash
# 一键启动前端 + 下载服务器
npm run dev

# 或者分别启动
npm run dev:frontend    # 前端开发服务器 (端口 5173)
npm run dev:server      # 下载服务器 (端口 8787)

# 启动管理后台（前端 5174 + 后端 3001）
cd admin && npm run dev
```

### 管理后台测试

```bash
cd admin/server
npm test                # 运行全部集成测试
npm run test:watch      # 监听模式
```

---

## 课程管理

### 新增课程

1. 在 `content/` 下创建课程文件夹（建议使用英文名）：
   ```bash
   mkdir content/New-Course
   ```

2. 放入课程资料，子文件夹命名建议包含资料类型和学期，如 `Slides-25spring`、`Assignments-24fall`

3. 创建 `README.md` 文件，包含课程元数据：
   ```markdown
   ---
   title: 课程中文名称
   code: COURSE101
   category: MR
   rank: 1.3.2
   ---

   课程介绍、主要内容、学习心得等...
   ```

   **分类（category）**：`MR` / `ME` / `FE` / `GE` / `UC` / `Other`

   **排名（rank）**：`x.x.x` 格式，第一位为分类序号（MR=1 > ME=2 > FE=3 > GE=4 > UC=5 > Other=6），第二位表示年级，第三位自定义

4. 执行更新：
   ```bash
   npm run content:scan          # 扫描生成 build-data/manifest.json（合并文件树与课程元数据，不再生成 course-info.json）
   npm run content:prepackage    # 使用系统 zip 命令生成预打包 ZIP
   cd frontend && npm run deploy # 生成课程页面并构建静态站点
   ```

### 修改/删除课程资料

直接在 `content/` 目录下修改或删除文件，然后重新执行：
```bash
npm run content:scan
npm run content:prepackage
```

### 使用管理后台（推荐）

启动管理后台后，可通过 Web UI 进行课程创建、文件上传、README 编辑等操作，无需手动执行命令。管理后台会自动触发预打包和前端重建。

---

## 常用命令速查

| 命令 | 说明 |
|------|------|
| `npm run dev` | 启动前端 + 下载服务器 |
| `npm run dev:frontend` | 仅启动前端 |
| `npm run dev:server` | 仅启动下载服务器 |
| `npm run content:scan` | 扫描课程目录，生成 `build-data/manifest.json`（含课程元数据） |
| `npm run content:scan:manifest-only` | 仅生成 `update/data/manifest.json`（用于变化检测） |
| `npm run content:prepackage` | 使用系统 `zip` 命令生成预打包 ZIP 文件 |
| `cd admin && npm run dev` | 启动管理后台 |
| `cd admin/server && npm test` | 运行管理后台测试 |
| `bash deploy.sh [frontend\|server\|admin\|content\|nginx\|all]` | 部署到生产服务器 |

> 详细命令参考见 [COMMANDS.md](COMMANDS.md)

---

## 部署

### 生产环境（Nginx + PM2）

生产服务器为 `172.16.184.40`，项目部署在 `/root/CourseSharing`，由 Nginx 统一入口提供服务。

1. 一键部署（推荐）：
   ```bash
   bash deploy.sh              # 部署全部组件
   bash deploy.sh frontend     # 同步前端源码，在服务器上基于服务器课程内容构建
   bash deploy.sh server       # 仅同步下载服务器并重启 PM2
   bash deploy.sh admin        # 仅构建并同步管理后台，重启 PM2
   bash deploy.sh content      # 在服务器上重新扫描并预打包服务器 content/，然后重建前端页面
   bash deploy.sh nginx        # 仅同步 nginx.conf 并重载 Nginx
   ```

2. 手动部署步骤：
   ```bash
   # 构建前端
   cd frontend && npm run build

   # 构建管理后台
   cd admin && npm run build

   # 同步 nginx.conf
   sudo cp nginx.conf /etc/nginx/sites-available/coursesharing
   sudo ln -s /etc/nginx/sites-available/coursesharing /etc/nginx/sites-enabled/
   sudo nginx -t && sudo systemctl reload nginx

   # 后端服务由 PM2 托管（download-server、admin-server）
   pm2 restart download-server admin-server
   ```

> 生产环境中，管理后台页面由 Nginx 的 `location ^~ /admin/` 直接从 `admin/client/dist/` 提供，Express 服务 (:3001) 只处理 `/admin/api/` 请求（`/api/*`、`/health`）。

### Cloudflare R2（已弃用）

早期的 Cloudflare R2 / Worker 方案已弃用。`update/scripts/upload-{incremental,prepacked,manifest}.js`、`manage-db.js` 和 `update-all.sh` / `update-all.py` 仅作历史参考保留，当前请使用本地服务器方案（`deploy.sh` 或管理后台触发的更新）。

---

## 数据文件说明

| 文件 | 位置 | 说明 |
|------|------|------|
| `state/index.json` | `build-data/state/` | 课程索引 + 当前内容版本（自动生成，前端构建输入；不进入 git） |
| `state/courses/<Course>.json` | `build-data/state/courses/` | 单课程文件树 + 文件 hash（按课程增量更新） |
| `state/prepacked.json` | `build-data/state/` | 预打包 ZIP 状态（大小、指纹、构建时间） |
| `events/YYYY-MM.jsonl` | `build-data/events/` | 管理后台内容变更历史（只追加） |
| `manifest.json` | `update/data/` | 旧版 `--manifest-only` 输出（已弃用，供旧变化检测） |
| `prepacked/` | 根目录 | 预打包 ZIP（课程级 `<Course>.zip` 与一级子目录 `<Course>/<Sub>.zip`） |
| `sessions.db` | `admin/server/` | 管理后台 SQLite session 存储 |
| `download.log` / `access.log` | `server/logs/` | 下载日志 / 页面访问日志 |
| `upload-*.deprecated.json` | `update/data/` | 旧 R2 上传记录（已弃用） |

---

## 注意事项

1. **预打包**：文件变更后需重新运行 `content:prepackage`（需要系统 `zip` 命令）更新 ZIP 文件；管理后台在文件变更时会自动触发单课程预打包
2. **README 处理**：`content/` 下的 README.md 用于提取课程元数据，不会出现在文件清单和课程页面中
3. **路径安全**：所有涉及文件系统操作的接口均使用 `resolveSafe` 防止目录穿越攻击
4. **分类大小写**：`Other` 分类在部分内部处理中会转为小写 `other`，README frontmatter 中请保持首字母大写
5. **管理后台更新**：管理后台的「更新站点」会串行执行 `content:scan` → 变化检测 → `content:prepackage` → `frontend` 的 `npm run deploy`，并支持 `force` 强制重建
6. **日志统计**：管理后台 Dashboard 的访问/下载趋势读取 `server/logs/access.log` 与 `download.log`
