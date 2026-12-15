# 后台管理页面设计规格

## 概述

为 CourseSharing 课程分享平台新增一个独立的后台管理系统，支持课程的新增、课程资料文件的增删改、课程评论的修改。

## 架构决策

- **模式**：独立管理服务器 + 前端分离
- **后端**：Express.js + express-session + connect-sqlite3
- **前端**：Vue 3 + Vite + Naive UI + Pinia + Vue Router
- **部署**：支持远程访问，预留认证扩展接口
- **端口**：Server 3001，Client dev 5174；生产模式单一端口

## 项目结构

```
CourseSharing/
├── admin/
│   ├── server/               # Express 后端
│   │   ├── src/
│   │   │   ├── index.js           # 入口，启动服务器
│   │   │   ├── config.js          # 端口、content路径、密码等配置
│   │   │   ├── middleware/
│   │   │   │   ├── auth.js        # session 认证中间件（预留扩展点）
│   │   │   │   └── error.js       # 统一错误处理
│   │   │   ├── routes/
│   │   │   │   ├── auth.js        # POST /api/auth/*
│   │   │   │   ├── courses.js     # CRUD /api/courses/:name
│   │   │   │   └── files.js       # 文件操作 /api/courses/:name/files/*
│   │   │   └── services/
│   │   │       ├── course.js      # 课程业务逻辑
│   │   │       ├── file.js        # 文件系统操作（含路径安全校验）
│   │   │       ├── readme.js      # README.md frontmatter 读写 (gray-matter)
│   │   │       └── prepackage.js  # 增量预打包更新
│   │   └── .env.example
│   ├── client/               # Vue 3 前端
│   │   ├── src/
│   │   │   ├── App.vue
│   │   │   ├── router/index.js
│   │   │   ├── api/index.js       # axios 封装 + 401 拦截
│   │   │   ├── stores/auth.js     # Pinia 登录状态
│   │   │   ├── views/
│   │   │   │   ├── Login.vue
│   │   │   │   ├── Dashboard.vue
│   │   │   │   ├── CourseList.vue
│   │   │   │   ├── CourseEditor.vue   # 新增/编辑课程
│   │   │   │   └── FileManager.vue    # 文件管理
│   │   │   └── components/
│   │   │       ├── AppLayout.vue      # 侧边栏 + 顶栏布局
│   │   │       ├── FileTree.vue       # 基于 Naive UI Tree
│   │   │       ├── FileUpload.vue     # 上传对话框
│   │   │       └── CourseForm.vue     # 课程元数据表单
│   │   └── vite.config.js
│   └── package.json          # concurrently 启动前后端
```

## API 设计

### 统一响应格式

```json
{ "ok": true, "data": ... }
{ "ok": false, "error": "错误信息" }
```

### 认证

```
POST /api/auth/login     { password }            → { ok: true } + set-cookie
POST /api/auth/logout                             → clear session
GET  /api/auth/session                            → { authenticated: true/false }
```

认证方式：环境变量 `ADMIN_PASSWORD` → express-session → connect-sqlite3 存储。auth 中间件预留 `req.requireAuth()` 扩展点，后续替换为 OIDC/JWT 只需改一处。

### 课程 CRUD

```
GET    /api/courses                              → [{ name, title, code, category, rank, fileCount }]
GET    /api/courses/:name                        → { 元数据 + fileTree + readmeContent }
POST   /api/courses          { name, title, code, category, rank, comment }  → 创建目录+README
PUT    /api/courses/:name    { title, code, category, rank }                  → 更新 frontmatter
DELETE /api/courses/:name                                                     → 删除整个课程目录
```

课程元数据存储在 `content/<name>/README.md` 的 YAML frontmatter 中：
- `title`: 课程名称
- `code`: 课程代码
- `category`: MR | ME | FE | GE | UC | Other
- `rank`: 版本号（大版本=分类优先级，中版本=修读年级，小版本=排序）
- markdown 正文作为课程评论

### 文件操作

所有操作限定在 `content/<course>/` 目录内，通过 `path.resolve` + 前缀校验防止路径穿越。

```
GET    /api/courses/:name/files?path=sub/dir     → [{ name, type, size? }]
POST   /api/courses/:name/files/upload?path=     → multipart 上传
POST   /api/courses/:name/files/mkdir  { path }  → 创建文件夹
PUT    /api/courses/:name/files/rename { oldPath, newPath }  → 重命名
DELETE /api/courses/:name/files?path=            → 删除文件/文件夹
```

上传限制通过环境变量配置（`UPLOAD_MAX_SIZE`，`UPLOAD_ALLOW_TYPES`），默认为宽松策略，留出更改余地。

### 评论

```
GET    /api/courses/:name/readme                 → { content: "markdown..." }
PUT    /api/courses/:name/readme  { content }    → 更新 markdown 正文（保留 frontmatter）
```

## 预打包集成

文件操作完成后，自动增量更新预打包 ZIP：

| 操作 | 需要重新打包 |
|------|-------------|
| 上传/删除文件 | 课程级 ZIP + 所属一级子文件夹 ZIP |
| 新建/删除/重命名一级子文件夹 | 课程级 ZIP + 该子文件夹 ZIP |
| 仅修改 README.md | 无需重新打包 |

`services/prepackage.js` 复用现有 `update/scripts/prepackage-folders.js` 中的 `zipFolder` 逻辑，但仅处理被修改的课程，避免全量扫描。打包结果写入 `prepacked/` 目录，并更新 `manifest.json` 中对应 `prepackage.size` 字段。

## 页面结构

### 整体布局 (AppLayout)

侧边栏 + 顶栏布局。顶栏：标题/退出按钮。侧边栏：仪表盘、课程列表。

### 页面

1. **登录页** — 居中卡片，密码输入框 + 登录按钮，无侧边栏
2. **仪表盘** — 统计卡片（课程总数、分类分布、最近修改），快速入口
3. **课程列表** — Naive UI DataTable，列：名称/代码/分类/文件数/操作（编辑/文件管理/删除）；按分类筛选；「新增课程」按钮
4. **课程编辑器** — 元数据表单 + Markdown 评论编辑区；新建和编辑复用同一组件
5. **文件管理器** — 左侧 Naive UI Tree，右侧工具栏（上传/新建文件夹/重命名/删除）；右键菜单操作

### 操作确认

删除课程/文件时需要 Naive UI Modal 二次确认。

## 错误处理

### HTTP 状态码

| 状态码 | 场景 |
|--------|------|
| 401 | 未登录或 session 过期 |
| 403 | 路径穿越尝试 |
| 404 | 课程/文件/文件夹不存在 |
| 409 | 课程名/文件名已存在 |
| 413 | 上传文件超过大小限制 |
| 422 | 参数校验失败 |
| 500 | 文件系统操作失败 |

### 前端处理

- axios 响应拦截器：401 → 跳转登录页（保留当前 URL，登录后跳回）；500 → Message 提示
- 文件操作失败 → 保留当前状态，不刷新整个树
- 上传失败 → 显示失败文件名列表

### 边界情况

- 删除非空文件夹：递归删除，操作前二次确认
- 新建课程时目录已存在：返回 409
- README.md 不存在：新建时自动生成；读取时返回空 frontmatter + 空正文
- 文件名含特殊字符：前端校验禁止 `/ \ : * ? " < > |`
- session 过期：拦截 401，保留当前 URL，登录后跳回

## 技术依赖

### Server
- express, express-session, connect-sqlite3
- gray-matter (README.md frontmatter 解析)
- multer (文件上传)
- dotenv (环境变量)

### Client
- vue 3, vite, vue-router, pinia, axios
- naive-ui (UI 组件库)
- @vicons/ionicons5 (图标)

## 环境变量

```bash
ADMIN_PASSWORD=your-secret-key
UPLOAD_MAX_SIZE=200MB        # 可调整
UPLOAD_ALLOW_TYPES=*         # * 表示不限制，可配置为具体类型列表
CONTENT_DIR=../content       # content 目录相对路径
PREPACKED_DIR=../prepacked   # 预打包目录相对路径
SESSION_SECRET=random-string
```

## 部署命令

```bash
cd admin
npm run dev      # concurrently 启动 server:3001 + client:5174
npm run build    # 构建前端 → server 作为静态文件服务
npm start        # 生产模式：单一 Express 服务 (API + 静态前端)
```

生产模式下前端构建产物由 Express 直接 serve，Nginx 反代单一端口。
