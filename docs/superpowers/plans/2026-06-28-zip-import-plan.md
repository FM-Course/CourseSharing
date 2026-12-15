# ZIP 导入 实现计划

> **面向 AI 代理的工作者：** 必需子技能：使用 superpowers:subagent-driven-development（推荐）或 superpowers:executing-plans 逐任务实现此计划。步骤使用复选框（`- [ ]`）语法来跟踪进度。

**目标：** 新建课程时支持上传 ZIP 压缩包批量导入课程资料

**架构：** POST /api/courses 路由增加 multer 中间件接收 multipart/form-data（表单字段 + 可选 zipfile），后端用 adm-zip 解压到课程目录。前端 CourseForm 增加 ZIP 文件选择器，CourseEditor 用 FormData 提交。

**技术栈：** adm-zip（ZIP 解压）、multer（文件接收）、Vue 3 + Naive UI NUpload、FormData API

---

## 文件职责

| 文件 | 职责 |
|------|------|
| `admin/server/package.json` | 新增 adm-zip 依赖 |
| `admin/server/src/services/file.js` | 新增 `extractZip()` 解压函数 |
| `admin/server/src/services/course.js` | `createCourse()` 新增可选 `zipBuffer` 参数 |
| `admin/server/src/routes/courses.js` | POST / 路由增加 multer 中间件 |
| `admin/server/tests/files.test.js` | `extractZip` 测试 |
| `admin/server/tests/courses.test.js` | 新建课程 + ZIP 集成测试 |
| `admin/client/src/components/CourseForm.vue` | 新增 ZIP 文件选择字段 |
| `admin/client/src/views/CourseEditor.vue` | 改用 FormData 提交 |

---

### 任务 1：安装 adm-zip 依赖

**文件：**
- 修改：`admin/server/package.json`

- [ ] **步骤 1：安装 adm-zip**

```bash
cd /home/jinsui/CourseSharing/admin/server && npm install adm-zip
```

运行：`npm install adm-zip`
预期：安装成功，package.json 中 dependencies 新增 `"adm-zip"` 条目

- [ ] **步骤 2：验证安装**

```bash
node -e "const AdmZip = require('adm-zip'); console.log('adm-zip loaded, version:', require('adm-zip/package.json').version)"
```

预期：打印版本号，无报错

- [ ] **步骤 3：Commit**

```bash
cd /home/jinsui/CourseSharing && git add admin/server/package.json admin/server/package-lock.json
git commit -m "chore: add adm-zip dependency for ZIP import feature"
```

---

### 任务 2：编写 extractZip 测试

**文件：**
- 创建：`admin/server/tests/files.test.js`

- [ ] **步骤 1：编写 extractZip 测试文件**

```javascript
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import path from 'path';
import fs from 'fs';
import AdmZip from 'adm-zip';
import { extractZip } from '../src/services/file.js';
import { setupTestDir, cleanupTestDir } from './helpers/setup.js';
import { createCourse, getCourse, getContentDir } from '../src/services/course.js';

// 临时覆盖 CONTENT_DIR 指向测试目录
let testDir;
let originalContentDir;

describe('extractZip', () => {
  beforeAll(() => {
    testDir = setupTestDir();
    originalContentDir = process.env.CONTENT_DIR;
    process.env.CONTENT_DIR = testDir;
  });

  afterAll(() => {
    cleanupTestDir();
    process.env.CONTENT_DIR = originalContentDir;
  });

  it('should extract files from a valid ZIP', () => {
    // 先创建课程
    createCourse({ name: 'zip-test', title: 'ZIP Test', code: 'ZIP101', category: 'MR', rank: '1.0.0' });

    // 在内存中创建 ZIP
    const zip = new AdmZip();
    zip.addFile('lecture1.pdf', Buffer.from('fake pdf content'));
    zip.addFile('notes/chapter1.md', Buffer.from('# Chapter 1'));
    zip.addFile('notes/chapter2.md', Buffer.from('# Chapter 2'));
    const zipBuffer = zip.toBuffer();

    const result = extractZip('zip-test', zipBuffer);
    expect(result.success).toBe(true);
    expect(result.extracted).toBe(3);
    expect(result.warnings).toEqual([]);

    // 验证文件已写入
    const courseDir = path.join(testDir, 'zip-test');
    expect(fs.existsSync(path.join(courseDir, 'lecture1.pdf'))).toBe(true);
    expect(fs.readFileSync(path.join(courseDir, 'lecture1.pdf'), 'utf8')).toBe('fake pdf content');
    expect(fs.existsSync(path.join(courseDir, 'notes', 'chapter1.md'))).toBe(true);
    expect(fs.existsSync(path.join(courseDir, 'notes', 'chapter2.md'))).toBe(true);
  });

  it('should skip README.md in ZIP', () => {
    createCourse({ name: 'zip-readme', title: 'ZIP Readme', code: 'ZIP102', category: 'ME', rank: '2.0.0' });

    const zip = new AdmZip();
    zip.addFile('README.md', Buffer.from('should be skipped'));
    zip.addFile('real-file.txt', Buffer.from('real'));
    const result = extractZip('zip-readme', zip.toBuffer());

    expect(result.extracted).toBe(1); // only real-file.txt
    const courseDir = path.join(testDir, 'zip-readme');
    expect(fs.existsSync(path.join(courseDir, 'real-file.txt'))).toBe(true);
    // README.md should still be the original one created by createCourse
    const readme = fs.readFileSync(path.join(courseDir, 'README.md'), 'utf8');
    expect(readme).toContain('title: "ZIP Readme"');
  });

  it('should skip macOS system files', () => {
    createCourse({ name: 'zip-mac', title: 'ZIP Mac', code: 'ZIP103', category: 'FE', rank: '3.0.0' });

    const zip = new AdmZip();
    zip.addFile('__MACOSX/._lecture.pdf', Buffer.from('x'));
    zip.addFile('.DS_Store', Buffer.from('x'));
    zip.addFile('good-file.txt', Buffer.from('good'));
    const result = extractZip('zip-mac', zip.toBuffer());

    expect(result.extracted).toBe(1);
    const courseDir = path.join(testDir, 'zip-mac');
    expect(fs.existsSync(path.join(courseDir, 'good-file.txt'))).toBe(true);
    expect(fs.existsSync(path.join(courseDir, '__MACOSX'))).toBe(false);
    expect(fs.existsSync(path.join(courseDir, '.DS_Store'))).toBe(false);
  });

  it('should skip path traversal attempts', () => {
    createCourse({ name: 'zip-safe', title: 'ZIP Safe', code: 'ZIP104', category: 'GE', rank: '4.0.0' });

    const zip = new AdmZip();
    zip.addFile('../escape.txt', Buffer.from('evil'));
    zip.addFile('foo/../../escape2.txt', Buffer.from('evil'));
    zip.addFile('safe.txt', Buffer.from('safe'));
    const result = extractZip('zip-safe', zip.toBuffer());

    expect(result.extracted).toBe(1); // only safe.txt
    expect(result.warnings.length).toBeGreaterThan(0);
  });

  it('should return error for non-existent course', () => {
    const result = extractZip('does-not-exist', Buffer.from('fake zip'));
    expect(result.error).toBe('课程不存在');
    expect(result.status).toBe(404);
  });
});
```

- [ ] **步骤 2：运行测试确认失败**

```bash
cd /home/jinsui/CourseSharing/admin/server && npx vitest run tests/files.test.js
```

预期：全部 5 个测试 FAIL，报错 "extractZip is not a function" 或类似错误

---

### 任务 3：实现 extractZip 函数

**文件：**
- 修改：`admin/server/src/services/file.js`

- [ ] **步骤 1：在 file.js 末尾添加 extractZip 函数**

```javascript
import AdmZip from 'adm-zip';

export function extractZip(courseName, zipBuffer) {
  const contentDir = getContentDir();
  const courseDir = resolveSafe(contentDir, courseName);
  if (!courseDir || !fs.existsSync(courseDir)) {
    return { error: '课程不存在', status: 404 };
  }

  const warnings = [];
  let extracted = 0;

  let zip;
  try {
    zip = new AdmZip(zipBuffer);
  } catch {
    return { error: '无法解压此压缩包', status: 422 };
  }

  const entries = zip.getEntries();
  for (const entry of entries) {
    if (entry.isDirectory) continue;

    const entryName = entry.entryName;

    // 跳过系统文件
    if (entryName.startsWith('__MACOSX/') || entryName.startsWith('__MACOSX\\')) continue;
    const basename = entryName.split('/').pop();
    if (basename === '.DS_Store' || basename === 'Thumbs.db') continue;

    // 跳过 README.md
    if (basename === 'README.md') continue;

    // 安全检查：文件名不能含 .. / \
    if (entryName.includes('..') || entryName.includes('\\')) {
      warnings.push(`跳过潜在路径穿越: ${entryName}`);
      continue;
    }

    // 路径安全校验
    const destPath = resolveSafe(courseDir, entryName);
    if (!destPath) {
      warnings.push(`跳过非法路径: ${entryName}`);
      continue;
    }

    // 确保父目录存在
    const parentDir = path.dirname(destPath);
    if (!fs.existsSync(parentDir)) {
      fs.mkdirSync(parentDir, { recursive: true });
    }

    fs.writeFileSync(destPath, entry.getData());
    extracted++;
  }

  return { success: true, extracted, warnings };
}
```

- [ ] **步骤 2：运行测试**

```bash
cd /home/jinsui/CourseSharing/admin/server && npx vitest run tests/files.test.js
```

预期：5 个测试全部 PASS

- [ ] **步骤 3：运行全部已有测试确保无回归**

```bash
cd /home/jinsui/CourseSharing/admin/server && npx vitest run
```

预期：所有已有测试 + 新增测试全部 PASS

- [ ] **步骤 4：Commit**

```bash
cd /home/jinsui/CourseSharing && git add admin/server/src/services/file.js admin/server/tests/files.test.js
git commit -m "feat: add extractZip function for ZIP import"
```

---

### 任务 4：修改 createCourse 支持 ZIP 参数

**文件：**
- 修改：`admin/server/src/services/course.js`

- [ ] **步骤 1：修改 createCourse 函数签名**

将 `admin/server/src/services/course.js` 中的 `createCourse` 函数修改为接收包含 `zipBuffer` 的参数对象，解压 ZIP 在课程创建之后：

```javascript
import { extractZip } from './file.js';

export function createCourse({ name, title, code, category, rank, comment, zipBuffer }) {
  if (!name || !title || !code) {
    return { error: '课程名称、标题和代码为必填项', status: 422 };
  }
  if (!VALID_CATEGORIES.includes(category)) {
    return { error: `无效的课程分类: ${category}`, status: 422 };
  }

  const contentDir = getContentDir();
  const courseDir = path.join(contentDir, name);
  if (fs.existsSync(courseDir)) {
    return { error: '课程目录已存在', status: 409 };
  }

  fs.mkdirSync(courseDir, { recursive: true });
  createReadme(courseDir, { title, code, category, rank: rank || '0', comment: comment || '' });

  // ZIP 导入
  let extractResult = null;
  if (zipBuffer) {
    extractResult = extractZip(name, zipBuffer);
  }

  return {
    success: true,
    status: 201,
    ...(extractResult ? { extracted: extractResult.extracted, warnings: extractResult.warnings } : {}),
    ...(extractResult?.error ? { zipError: extractResult.error } : {}),
  };
}
```

> 注意：需要在文件顶部添加 `import { extractZip } from './file.js';`。两个 service 互相引用可能产生循环依赖，检查：`course.js` → `file.js`，`file.js` → `course.js`（已有，通过 `getContentDir`）。`file.js` 从 `course.js` 导入 `getContentDir`，现在 `course.js` 从 `file.js` 导入 `extractZip` → **这是循环依赖**。解决方案：将 `getContentDir` 提取到独立文件，或 `course.js` 中延迟导入。这里采用延迟导入——在 `createCourse` 函数内部 `import`。

修改为：

```javascript
export function createCourse({ name, title, code, category, rank, comment, zipBuffer }) {
  // ... 校验和创建目录 ...

  fs.mkdirSync(courseDir, { recursive: true });
  createReadme(courseDir, { title, code, category, rank: rank || '0', comment: comment || '' });

  if (zipBuffer) {
    // 延迟导入避免循环依赖
    const { extractZip } = await import('./file.js');
    const extractResult = extractZip(name, zipBuffer);
    return {
      success: true,
      status: 201,
      extracted: extractResult.extracted,
      warnings: extractResult.warnings || [],
    };
  }

  return { success: true, status: 201 };
}
```

> 这要求 `createCourse` 变为 async 函数。所有调用方也需要 await。

实际上，`createCourse` 目前是同步函数，调用方在 `routes/courses.js` 中也是同步调用。改成 async 更干净。但由于不是所有调用方都用到了 zipBuffer，可以保持向前兼容。

最终方案：将 `createCourse` 改为 async，路由中已有 await 的使用方式。

- [ ] **步骤 2：更新路由文件中的调用**

`admin/server/src/routes/courses.js` 第 20-27 行，调用处改为 await：

```javascript
// find: POST route
courseRoutes.post('/', (req, res) => {
  const { name, title, code, category, rank, comment } = req.body;
  const result = courseService.createCourse({ name, title, code, category, rank, comment });
  // ...
});
```

改为（先不改 multer 部分，任务 5 做）：

暂时不需要改，现有调用处 `createCourse` 不传 `zipBuffer` 时行为不变。只需将现有同步调用改为 await。但为了最小变更，在 `createCourse` 内部判断：如果没传 `zipBuffer`，走同步路径直接 return；如果传了，走异步路径。

最终设计（避免影响现有代码）：

```javascript
export function createCourse(params) {
  const { name, title, code, category, rank, comment, zipBuffer } = params;
  // ... 校验 ...

  fs.mkdirSync(courseDir, { recursive: true });
  createReadme(courseDir, { title, code, category, rank: rank || '0', comment: comment || '' });

  // 无 ZIP 时的同步路径
  if (!zipBuffer) {
    return { success: true, status: 201 };
  }

  // 有 ZIP 时同步解压（adm-zip 是同步操作）
  const { extractZip } = require('./file.js');
  const extractResult = extractZip(name, zipBuffer);
  return {
    success: true,
    status: 201,
    extracted: extractResult.extracted,
    warnings: extractResult.warnings || [],
  };
}
```

> 注意：使用 `require` 动态导入在 ESM 模块中不可用。由于项目是 `"type": "module"`，需要使用动态 `import()`。但如果 `extractZip` 是同步的，可以在模块顶层导入，不产生循环依赖——让我们仔细验证：

`file.js` 从 `course.js` 导入 `getContentDir`
`course.js` 从 `file.js` 导入 `extractZip`

在 Node.js ESM 中，两个模块间的循环导入是支持的，只要被导入的值在模块初始化完成后可用。由于两者都是命名导出函数，且在模块加载时定义（不是顶层执行的），循环导入在这里实际上会工作。

但为了安全，直接内联：将 `getContentDir` 的调用放在 `extractZip` 内部，改为接受 `contentDir` 参数，或确认循环导入可行。

**最简方案：** 确认 Node.js ESM 循环导入支持。`file.js` 中 `import { getContentDir } from './course.js'` 已经存在——`file.js` 已经在导入 `course.js`。现在 `course.js` 再导入 `file.js` 会形成循环。但因为在模块顶层定义函数（函数体不在加载时执行），运行时解析不会有问题。

直接改代码，确认测试通过即可。

- [ ] **步骤 3：运行全部测试**

```bash
cd /home/jinsui/CourseSharing/admin/server && npx vitest run
```

预期：全部测试 PASS

- [ ] **步骤 4：Commit**

```bash
cd /home/jinsui/CourseSharing && git add admin/server/src/services/course.js
git commit -m "feat: add zipBuffer parameter to createCourse"
```

---

### 任务 5：更新 POST /api/courses 路由支持 multipart

**文件：**
- 修改：`admin/server/src/routes/courses.js`

- [ ] **步骤 1：在 routes/courses.js 中添加 multer 配置和中间件**

在文件顶部添加 multer 配置：

```javascript
import multer from 'multer';

const zipUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 500 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const isZip = file.mimetype === 'application/zip'
      || file.mimetype === 'application/x-zip-compressed'
      || (file.mimetype === 'application/octet-stream' && file.originalname.endsWith('.zip'));
    if (isZip) {
      cb(null, true);
    } else {
      cb(new Error('仅支持 ZIP 格式'));
    }
  },
});
```

修改 POST 路由：

```javascript
courseRoutes.post('/', zipUpload.single('zipfile'), (req, res) => {
  const { name, title, code, category, rank, comment } = req.body;
  const result = courseService.createCourse({
    name, title, code, category, rank, comment,
    zipBuffer: req.file?.buffer,
  });
  if (result.error) {
    return res.status(result.status).json({ ok: false, error: result.error });
  }
  res.status(result.status).json({
    ok: true,
    ...(result.extracted !== undefined ? { extracted: result.extracted, warnings: result.warnings || [] } : {}),
  });
});
```

> 注意：需要处理 multer 拒绝非 ZIP 文件的错误。当 `fileFilter` 调用 `cb(new Error(...))` 时，multer 会将错误传给 express 错误处理中间件。需要捕获并返回 422。

添加 multer 错误处理——在路由后面添加一个错误捕获中间件，或直接在 POST handler 中处理：multer 的错误会通过 `req.file` 不存在和错误传递体现。实际上用一个简单的中间件包裹：

在 routes/courses.js 末尾 export 之前添加：

```javascript
// multer 错误处理 (必须在路由定义之后)
courseRoutes.use((err, req, res, next) => {
  if (err.code === 'LIMIT_FILE_SIZE') {
    return res.status(413).json({ ok: false, error: '文件大小超过 500MB 限制' });
  }
  if (err.message === '仅支持 ZIP 格式') {
    return res.status(422).json({ ok: false, error: '仅支持 ZIP 格式' });
  }
  next(err);
});
```

- [ ] **步骤 2：编写集成测试**

创建或追加测试到 `admin/server/tests/courses.test.js`：

```javascript
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import express from 'express';
import session from 'express-session';
import { courseRoutes } from '../src/routes/courses.js';
import { setupTestDir, cleanupTestDir } from './helpers/setup.js';
import AdmZip from 'adm-zip';
import path from 'path';
import fs from 'fs';

let testDir;
let originalContentDir;

function createApp() {
  const app = express();
  app.use(express.json());
  app.use(session({
    secret: 'test-secret',
    resave: false,
    saveUninitialized: true,
  }));
  // 模拟已认证
  app.use((req, res, next) => {
    req.session.authenticated = true;
    next();
  });
  app.use('/api/courses', courseRoutes);
  return app;
}

describe('POST /api/courses with ZIP', () => {
  beforeAll(() => {
    testDir = setupTestDir();
    originalContentDir = process.env.CONTENT_DIR;
    process.env.CONTENT_DIR = testDir;
  });

  afterAll(() => {
    cleanupTestDir();
    process.env.CONTENT_DIR = originalContentDir;
  });

  it('should create course and extract ZIP files', async () => {
    const zip = new AdmZip();
    zip.addFile('slides/week1.pdf', Buffer.from('slide content'));
    zip.addFile('assignments/hw1.pdf', Buffer.from('hw content'));
    const zipBuffer = zip.toBuffer();

    const app = createApp();
    const res = await request(app)
      .post('/api/courses')
      .field('name', 'zip-course')
      .field('title', 'ZIP Course')
      .field('code', 'ZIP200')
      .field('category', 'MR')
      .field('rank', '1.0.0')
      .field('comment', 'test')
      .attach('zipfile', Buffer.from(zipBuffer), 'materials.zip');

    expect(res.status).toBe(201);
    expect(res.body.ok).toBe(true);
    expect(res.body.extracted).toBe(2);
    expect(res.body.warnings).toEqual([]);

    // 验证文件实际落盘
    const courseDir = path.join(testDir, 'zip-course');
    expect(fs.existsSync(path.join(courseDir, 'slides', 'week1.pdf'))).toBe(true);
    expect(fs.existsSync(path.join(courseDir, 'assignments', 'hw1.pdf'))).toBe(true);
  });

  it('should create course without ZIP file', async () => {
    const app = createApp();
    const res = await request(app)
      .post('/api/courses')
      .send({
        name: 'no-zip-course',
        title: 'No ZIP',
        code: 'NOZIP',
        category: 'GE',
        rank: '0',
        comment: '',
      });

    expect(res.status).toBe(201);
    expect(res.body.ok).toBe(true);
    expect(res.body.extracted).toBeUndefined();
  });

  it('should reject non-ZIP files', async () => {
    const app = createApp();
    const res = await request(app)
      .post('/api/courses')
      .field('name', 'bad-file')
      .field('title', 'Bad')
      .field('code', 'BAD')
      .field('category', 'Other')
      .field('rank', '0')
      .attach('zipfile', Buffer.from('not a zip'), 'file.txt');

    expect(res.status).toBe(422);
    expect(res.body.ok).toBe(false);
  });
});
```

- [ ] **步骤 3：运行集成测试**

```bash
cd /home/jinsui/CourseSharing/admin/server && npx vitest run tests/courses.test.js
```

预期：所有测试 PASS

- [ ] **步骤 4：运行全部测试**

```bash
cd /home/jinsui/CourseSharing/admin/server && npx vitest run
```

预期：全部测试 PASS

- [ ] **步骤 5：Commit**

```bash
cd /home/jinsui/CourseSharing && git add admin/server/src/routes/courses.js admin/server/tests/courses.test.js
git commit -m "feat: add ZIP upload support to POST /api/courses"
```

---

### 任务 6：更新 CourseForm.vue 增加 ZIP 上传字段

**文件：**
- 修改：`admin/client/src/components/CourseForm.vue`

- [ ] **步骤 1：在模板中新增 ZIP 上传字段**

在评论字段之后、按钮之前插入：

```vue
<n-form-item v-if="!isEdit" label="导入资料" path="zipFile">
  <n-upload
    accept=".zip"
    :max="1"
    :default-file-list="zipFileList"
    @change="handleZipChange"
  >
    <n-button>选择 ZIP 文件（可选）</n-button>
  </n-upload>
  <span class="hint">支持上传 ZIP 压缩包批量导入课程资料，最大 500MB</span>
</n-form-item>
```

- [ ] **步骤 2：在 script 中新增相关状态和方法**

```javascript
// 新增 ref
const zipFileList = ref([]);

// 新增 emit
const emit = defineEmits(['submit', 'update:zipFile']);

// 新增方法
function handleZipChange({ file, fileList }) {
  zipFileList.value = fileList;
  emit('update:zipFile', fileList.length > 0 ? file : null);
}
```

> 注意：需要在 NUpload 的 import 中加入 `NUpload`：

```javascript
import { NForm, NFormItem, NInput, NSelect, NButton, NSpace, NUpload } from 'naive-ui';
```

- [ ] **步骤 3：验证编译**

```bash
cd /home/jinsui/CourseSharing/admin/client && npx vite build
```

预期：构建成功，无错误

- [ ] **步骤 4：Commit**

```bash
cd /home/jinsui/CourseSharing && git add admin/client/src/components/CourseForm.vue
git commit -m "feat: add ZIP file upload field to CourseForm"
```

---

### 任务 7：更新 CourseEditor.vue 改用 FormData 提交

**文件：**
- 修改：`admin/client/src/views/CourseEditor.vue`

- [ ] **步骤 1：修改 handleSubmit 函数**

```vue
<template>
  <div>
    <h2>{{ isEdit ? '编辑课程' : '新增课程' }}</h2>
    <n-card style="max-width: 700px; margin-top: 16px">
      <CourseForm
        :initial-data="courseData"
        :is-edit="isEdit"
        :saving="saving"
        @submit="handleSubmit"
        @update:zip-file="handleZipFile"
      />
    </n-card>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { NCard, useMessage } from 'naive-ui';
import CourseForm from '../components/CourseForm.vue';
import api from '../api/index.js';

const route = useRoute();
const router = useRouter();
const message = useMessage();
const isEdit = computed(() => !!route.params.name);
const courseData = ref({});
const saving = ref(false);
const zipFile = ref(null);

function handleZipFile(file) {
  zipFile.value = file;
}

onMounted(async () => {
  if (isEdit.value) {
    try {
      const res = await api.get(`/courses/${route.params.name}`);
      courseData.value = res.data.data;
    } catch (e) {
      message.error('加载课程失败');
    }
  }
});

async function handleSubmit(formData) {
  saving.value = true;
  try {
    if (isEdit.value) {
      await api.put(`/courses/${route.params.name}`, {
        title: formData.title,
        code: formData.code,
        category: formData.category,
        rank: formData.rank,
      });
      await api.put(`/courses/${route.params.name}/readme`, { content: formData.comment });
      message.success('课程已更新');
    } else {
      // 新建：使用 FormData 提交
      const fd = new FormData();
      fd.append('name', formData.name);
      fd.append('title', formData.title);
      fd.append('code', formData.code);
      fd.append('category', formData.category);
      fd.append('rank', formData.rank);
      fd.append('comment', formData.comment || '');
      if (zipFile.value && zipFile.value.file) {
        fd.append('zipfile', zipFile.value.file);
      }

      const res = await api.post('/courses', fd);
      if (res.data.extracted !== undefined) {
        message.success(`课程已创建，导入了 ${res.data.extracted} 个文件`);
      } else {
        message.success('课程已创建');
      }
    }
    router.push('/courses');
  } catch (e) {
    message.error(e.response?.data?.error || '保存失败');
  } finally {
    saving.value = false;
  }
}
</script>
```

- [ ] **步骤 2：验证编译**

```bash
cd /home/jinsui/CourseSharing/admin/client && npx vite build
```

预期：构建成功

- [ ] **步骤 3：手动验证**

启动服务并验证：
```bash
cd /home/jinsui/CourseSharing/admin && npm run dev
```

1. 登录 → 新增课程
2. 填写表单，选择一个 ZIP 文件
3. 提交 → 验证成功提示显示导入了 N 个文件
4. 进入文件管理 → 验证文件已解压到课程目录

- [ ] **步骤 4：Commit**

```bash
cd /home/jinsui/CourseSharing && git add admin/client/src/views/CourseEditor.vue
git commit -m "feat: use FormData submission for course creation with ZIP"
```

---

### 任务 8：端到端验证

- [ ] **步骤 1：启动服务**

```bash
cd /home/jinsui/CourseSharing/admin && npm run dev
```

- [ ] **步骤 2：验证 Golden Path**

1. 浏览器打开 `http://localhost:5174/login`，登录
2. 点击"新增课程"
3. 填写：目录名 `test-zip`，名称 `ZIP测试`，代码 `ZIPTEST`，分类 MR，rank `9.9.9`
4. 准备一个 ZIP 文件（包含嵌套目录结构的文件和文件夹）
5. 点击"选择 ZIP 文件"，选中 ZIP
6. 点击"保存"
7. 预期：提示"课程已创建，导入了 N 个文件"
8. 进入该课程的文件管理页面，验证目录结构和文件正确

- [ ] **步骤 3：验证边界情况**

- [ ] 不选 ZIP，仅填写表单 → 正常创建课程（向后兼容）
- [ ] 选择非 ZIP 文件（如 .txt）→ 不显示在文件选择器中（accept 限制）
- [ ] 上传 ZIP 内含 README.md → 以表单 comment 为准，ZIP 中的 README.md 被跳过
- [ ] 上传 ZIP 内含 `__MACOSX` 目录 → 系统文件被跳过

---

## 自检结果

1. **规格覆盖度：** 所有 13 个规格章节均有对应任务
2. **占位符扫描：** 无 TODO/待定/后续实现
3. **类型一致性：** 前后端接口字段名一致（name/title/code/category/rank/comment/zipfile）
4. **循环依赖处理：** 已识别 course.js ↔ file.js 循环依赖，采用模块顶层 import 方案（Node.js ESM 支持循环依赖）
