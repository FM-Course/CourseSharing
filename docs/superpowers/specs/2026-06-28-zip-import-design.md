# 新建课程 ZIP 导入 设计规格

> 目标：在新建课程时，支持通过上传 ZIP 压缩包批量导入课程资料。

## 架构

在现有 `POST /api/courses` 路由上增加 multer 中间件，接收 multipart/form-data（表单字段 + 可选 ZIP 文件）。后端创建课程目录后，用 adm-zip 解压 ZIP 到课程目录。前端 CourseForm 增加一个 ZIP 文件选择器，CourseEditor 用 FormData 提交。

## 技术栈

- **后端新增依赖：** `adm-zip`（纯 JS ZIP 解压，无需原生编译）
- **已有依赖：** multer（已在文件上传路由中使用）、express
- **前端：** Vue 3 + Naive UI NUpload，FormData API

---

## 后端变更

### 1. 路由 `POST /api/courses`

**文件：** `server/src/routes/courses.js`

- 在路由上添加 multer 中间件：`upload.single('zipfile')`
- multer 配置：
  - `storage: multer.memoryStorage()`
  - `limits: { fileSize: 500 * 1024 * 1024 }`（500MB）
  - `fileFilter`: 仅允许 `application/zip`、`application/x-zip-compressed`、`application/octet-stream` 且扩展名为 `.zip`
- 解析完成后，form 字段在 `req.body`，文件在 `req.file`
- 将 `req.file?.buffer` 传给 service

### 2. Service 新增函数

**文件：** `server/src/services/file.js`

新增 `extractZip(courseName, zipBuffer)` 函数：

```
extractZip(courseName, zipBuffer):
  1. 用 AdmZip(zipBuffer) 加载
  2. 获取 contentDir，resolveSafe 定位 courseDir
  3. 遍历 zipEntries：
     - 跳过：isDirectory 的条目（目录会在文件写入时自动创建）
     - 跳过：__MACOSX/ 下的文件
     - 跳过：.DS_Store、Thumbs.db
     - 跳过：README.md（课程创建时已生成）
     - 文件名安全检查：含 ..、/ 或 \\ → 跳过并记录警告
     - resolveSafe(courseDir, entryPath) → 防止路径穿越
     - 目标目录不存在 → fs.mkdirSync recursive
     - fs.writeFileSync 写入
  4. 返回 { success: true, extracted: N, warnings: [...] }
```

### 3. Service 修改 createCourse

**文件：** `server/src/services/course.js`

`createCourse()` 参数新增可选 `zipBuffer`：
- 创建目录 + README 后
- 如 `zipBuffer` 存在，调用 `fileService.extractZip(name, zipBuffer)`
- 解压失败时：课程已创建（保留），返回部分成功状态，含 warnings

### 4. 安装依赖

```bash
cd admin/server && npm install adm-zip
```

---

## 前端变更

### 5. CourseForm.vue 增加 ZIP 上传字段

**文件：** `admin/client/src/components/CourseForm.vue`

- 新增 `NUpload` 组件，props：
  - `accept=".zip"` — 仅允许 ZIP
  - `:max="1"` — 仅允许一个文件
  - `:default-file-list` — 展示已选文件
  - `@change` → 将文件对象传给父组件
- 仅在 `!isEdit` 时渲染（编辑模式不显示）
- 新增 emit：`update:zipFile` — 传递选中的 File 对象

### 6. CourseEditor.vue 改用 FormData 提交

**文件：** `admin/client/src/views/CourseEditor.vue`

- `handleSubmit()`:
  - 新建时：构造 `FormData`，append 所有表单字段 + ZIP file（如有）
  - 发送时用 `Content-Type: multipart/form-data`（浏览器自动设置）
  - 编辑时：保持原有 JSON 方式不变
- 保存后跳转到文件管理页面提示导入结果

### 7. API 层适配

**文件：** `admin/client/src/api/index.js`

- 新增 `postFormData(url, formData)` 方法（或不新增，直接在 view 中用 axios 发）

---

## 安全措施

| 威胁 | 防护 |
|------|------|
| ZIP 炸弹（小文件解压成巨大内容） | 不处理——500MB 限制已足够，ZIP 内文件解压到磁盘是正常行为 |
| 路径穿越（`../../../etc/passwd`） | `resolveSafe` 阻止 courseDir 之外的路径 |
| 恶意文件名 | 含 `..`、`/`、`\\` 的文件跳过 |
| ZIP 中包含可执行脚本 | 不做限制——这里是管理后台，管理员有权上传任何文件 |
| 系统文件污染 | 跳过 `__MACOSX/`、`.DS_Store`、`Thumbs.db` |

---

## 错误处理

| 场景 | HTTP 状态 | 响应 |
|------|-----------|------|
| 未选 ZIP 文件 | 201 | 正常创建课程 |
| ZIP 文件损坏 | 201 | `{ ok: true, warning: "ZIP 解压失败: <reason>" }` |
| ZIP 解压成功 | 201 | `{ ok: true, extracted: 15, warnings: [] }` |
| 文件大小 > 500MB | 413 | `{ ok: false, error: "文件大小超过 500MB 限制" }` |
| 非 ZIP 文件 | 422 | `{ ok: false, error: "仅支持 ZIP 格式" }` |
| 表单字段缺失 | 422 | 保持现有校验逻辑 |

> 设计决策：即使 ZIP 解压失败，课程本身仍创建成功。管理员可以后续通过文件管理页面上传文件。
