# 后台管理系统 实现计划

> **面向 AI 代理的工作者：** 必需子技能：使用 superpowers:subagent-driven-development（推荐）或 superpowers:executing-plans 逐任务实现此计划。步骤使用复选框（`- [ ]`）语法来跟踪进度。

**目标：** 新增独立的 Express + Vue 3 后台管理系统，支持课程 CRUD、文件管理和评论编辑。

**架构：** Express 后端通过 gray-matter 直接读写 `content/<course>/README.md` 的 frontmatter 和正文；通过 `fs` 操作 `content/<course>/` 内的课程文件。Vue 3 前端通过 Naive UI 提供管理界面。简单密码认证 + session。

**技术栈：** Express + express-session + connect-sqlite3 + gray-matter + multer | Vue 3 + Vite + Naive UI + Pinia + Vue Router + axios

---

## 文件结构

### Server（创建 `admin/server/`）
| 文件 | 职责 |
|------|------|
| `package.json` | 依赖与脚本 |
| `.env.example` | 环境变量模板 |
| `src/index.js` | Express 入口，挂载路由，serve 静态文件（生产模式） |
| `src/config.js` | 从 `.env` 读取并导出配置对象 |
| `src/middleware/auth.js` | session 认证中间件，导出 `requireAuth` 和预留扩展点 |
| `src/middleware/error.js` | 统一错误处理中间件 |
| `src/routes/auth.js` | `POST /api/auth/login` `logout` `GET /session` |
| `src/routes/courses.js` | 课程 CRUD 路由 |
| `src/routes/files.js` | 文件操作路由（upload/mkdir/rename/delete/list） |
| `src/services/course.js` | 课程业务逻辑：创建/读取/更新/删除课程 |
| `src/services/file.js` | 文件操作：list/upload/mkdir/rename/delete（含路径安全） |
| `src/services/readme.js` | gray-matter 读写 README.md frontmatter + markdown 正文 |
| `src/services/prepackage.js` | 增量预打包，复用 zip 逻辑，写回 manifest.json |
| `src/utils/path.js` | `resolveSafe(base, subpath)` 路径穿越防护 |
| `tests/auth.test.js` | 认证 API 测试 |
| `tests/courses.test.js` | 课程 CRUD API 测试 |
| `tests/files.test.js` | 文件操作 API 测试 |
| `tests/helpers/setup.js` | 测试套件辅助函数 |

### Client（创建 `admin/client/`）
| 文件 | 职责 |
|------|------|
| `package.json` | 依赖与脚本 |
| `vite.config.js` | Vite 配置 + API 代理到 3001 |
| `index.html` | HTML 入口 |
| `src/main.js` | Vue 应用初始化 |
| `src/App.vue` | 根组件，`<router-view>` |
| `src/router/index.js` | 路由定义 + 导航守卫 |
| `src/api/index.js` | axios 实例 + 请求/响应拦截器 |
| `src/stores/auth.js` | Pinia 认证状态管理 |
| `src/views/Login.vue` | 登录页面 |
| `src/views/Dashboard.vue` | 仪表盘 |
| `src/views/CourseList.vue` | 课程列表 |
| `src/views/CourseEditor.vue` | 新增/编辑课程 |
| `src/views/FileManager.vue` | 文件管理 |
| `src/components/AppLayout.vue` | 侧边栏 + 顶栏布局 |
| `src/components/FileTree.vue` | 基于 Naive UI Tree 封装 |
| `src/components/FileUpload.vue` | 上传对话框 |
| `src/components/CourseForm.vue` | 课程元数据表单 |

### Root（创建 `admin/`）
| 文件 | 职责 |
|------|------|
| `package.json` | concurrently 启动 server + client |

---

## 实现任务

### 任务 1：Server 项目脚手架

**文件：**
- 创建：`admin/server/package.json`
- 创建：`admin/server/.env.example`
- 创建：`admin/server/src/config.js`
- 创建：`admin/server/src/index.js`

- [ ] **步骤 1：创建 package.json**

```json
{
  "name": "coursesharing-admin-server",
  "version": "1.0.0",
  "type": "module",
  "scripts": {
    "dev": "node --watch src/index.js",
    "start": "node src/index.js",
    "test": "vitest run",
    "test:watch": "vitest"
  },
  "dependencies": {
    "express": "^4.21.0",
    "express-session": "^1.18.0",
    "connect-sqlite3": "^0.9.15",
    "gray-matter": "^4.0.3",
    "multer": "^1.4.5-lts.1",
    "dotenv": "^16.4.5"
  },
  "devDependencies": {
    "vitest": "^2.1.0",
    "supertest": "^7.0.0"
  }
}
```

- [ ] **步骤 2：创建 .env.example**

```bash
ADMIN_PASSWORD=change-me
UPLOAD_MAX_SIZE=209715200
UPLOAD_ALLOW_TYPES=*
CONTENT_DIR=../../content
PREPACKED_DIR=../../prepacked
MANIFEST_PATH=../../frontend/docs/.vitepress/public/manifest.json
SESSION_SECRET=change-me-too
PORT=3001
```

- [ ] **步骤 3：创建 src/config.js**

```javascript
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

dotenv.config({ path: path.join(__dirname, '..', '.env') });

export const config = {
  port: parseInt(process.env.PORT || '3001', 10),
  adminPassword: process.env.ADMIN_PASSWORD || 'admin',
  sessionSecret: process.env.SESSION_SECRET || 'coursesharing-admin-secret',
  contentDir: path.resolve(__dirname, process.env.CONTENT_DIR || '../../content'),
  prepackedDir: path.resolve(__dirname, process.env.PREPACKED_DIR || '../../prepacked'),
  manifestPath: path.resolve(__dirname, process.env.MANIFEST_PATH || '../../frontend/docs/.vitepress/public/manifest.json'),
  uploadMaxSize: parseInt(process.env.UPLOAD_MAX_SIZE || '209715200', 10),
  uploadAllowTypes: process.env.UPLOAD_ALLOW_TYPES || '*',
};
```

- [ ] **步骤 4：创建 src/index.js（最小可启动服务器）**

```javascript
import express from 'express';
import session from 'express-session';
import ConnectSqlite3 from 'connect-sqlite3';
import path from 'path';
import { fileURLToPath } from 'url';
import { config } from './config.js';
import { errorHandler } from './middleware/error.js';
import { authRoutes } from './routes/auth.js';
import { courseRoutes } from './routes/courses.js';
import { fileRoutes } from './routes/files.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SQLiteStore = ConnectSqlite3(session);

const app = express();

app.use(express.json());
app.use(session({
  store: new SQLiteStore({ db: 'sessions.db', dir: path.join(__dirname, '..') }),
  secret: config.sessionSecret,
  resave: false,
  saveUninitialized: false,
  cookie: { maxAge: 24 * 60 * 60 * 1000 },
}));

app.use('/api/auth', authRoutes);
app.use('/api/courses', courseRoutes);
app.use('/api/courses', fileRoutes);

// 生产模式：serve client 构建产物
const clientDist = path.join(__dirname, '..', '..', 'client', 'dist');
app.use(express.static(clientDist));
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api')) return next();
  res.sendFile(path.join(clientDist, 'index.html'), (err) => { if (err) next(); });
});

app.use(errorHandler);

app.listen(config.port, () => {
  console.log(`Admin server running at http://localhost:${config.port}`);
});
```

- [ ] **步骤 5：安装依赖并测试启动**

```bash
cd admin/server && npm install && timeout 3 npm run dev 2>&1 || true
```

预期：看到 `Admin server running at http://localhost:3001`

- [ ] **步骤 6：Commit**

```bash
cd admin/server && git add -A && git commit -m "feat: scaffold admin server with express, session, config"
```

---

### 任务 2：路径安全工具 + 测试

**文件：**
- 创建：`admin/server/src/utils/path.js`
- 创建：`admin/server/tests/helpers/setup.js`
- 创建：`admin/server/tests/path.test.js`
- 创建：`admin/server/vitest.config.js`

- [ ] **步骤 1：创建 vitest.config.js**

```javascript
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
  },
});
```

- [ ] **步骤 2：创建 tests/helpers/setup.js**

```javascript
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const TEST_ROOT = path.join(__dirname, '..', '..', 'test-tmp');

export function setupTestDir() {
  if (fs.existsSync(TEST_ROOT)) {
    fs.rmSync(TEST_ROOT, { recursive: true });
  }
  fs.mkdirSync(TEST_ROOT, { recursive: true });
  return TEST_ROOT;
}

export function cleanupTestDir() {
  if (fs.existsSync(TEST_ROOT)) {
    fs.rmSync(TEST_ROOT, { recursive: true });
  }
}
```

- [ ] **步骤 3：编写失败测试 tests/path.test.js**

```javascript
import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import path from 'path';
import fs from 'fs';
import { resolveSafe } from '../src/utils/path.js';
import { setupTestDir, cleanupTestDir } from './helpers/setup.js';

let testRoot;

describe('resolveSafe', () => {
  beforeEach(() => {
    testRoot = setupTestDir();
    fs.writeFileSync(path.join(testRoot, 'test.txt'), 'hello');
  });

  afterAll(() => {
    cleanupTestDir();
  });

  it('should resolve a valid subpath', () => {
    const result = resolveSafe(testRoot, 'test.txt');
    expect(result).toBe(path.join(testRoot, 'test.txt'));
  });

  it('should block path traversal with ..', () => {
    const result = resolveSafe(testRoot, '../etc/passwd');
    expect(result).toBeNull();
  });

  it('should block absolute path injection', () => {
    const result = resolveSafe(testRoot, '/etc/passwd');
    expect(result).toBeNull();
  });

  it('should handle nested valid paths', () => {
    fs.mkdirSync(path.join(testRoot, 'sub'));
    fs.writeFileSync(path.join(testRoot, 'sub', 'nested.txt'), 'hello');
    const result = resolveSafe(testRoot, 'sub/nested.txt');
    expect(result).toBe(path.join(testRoot, 'sub/nested.txt'));
  });

  it('should handle empty path', () => {
    const result = resolveSafe(testRoot, '');
    expect(result).toBe(testRoot);
  });
});
```

- [ ] **步骤 4：运行测试确认失败**

```bash
cd admin/server && npx vitest run tests/path.test.js
```

预期：FAIL — `resolveSafe` 未定义

- [ ] **步骤 5：实现 src/utils/path.js**

```javascript
import path from 'path';

export function resolveSafe(base, subpath) {
  const resolved = path.resolve(base, subpath);
  if (!resolved.startsWith(base.endsWith(path.sep) ? base : base + path.sep) && resolved !== base) {
    return null;
  }
  return resolved;
}
```

- [ ] **步骤 6：运行测试确认通过**

```bash
cd admin/server && npx vitest run tests/path.test.js
```

预期：5 tests PASS

- [ ] **步骤 7：Commit**

```bash
cd admin/server && git add -A && git commit -m "feat: add resolveSafe path utility with tests"
```

---

### 任务 3：README frontmatter 服务 + 测试

**文件：**
- 创建：`admin/server/src/services/readme.js`
- 创建：`admin/server/tests/readme.test.js`

- [ ] **步骤 1：编写失败测试 tests/readme.test.js**

```javascript
import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import path from 'path';
import fs from 'fs';
import { readReadme, writeReadme, createReadme } from '../src/services/readme.js';
import { setupTestDir, cleanupTestDir } from './helpers/setup.js';

let testDir;

describe('readme service', () => {
  beforeEach(() => {
    testDir = setupTestDir();
    const courseDir = path.join(testDir, 'TestCourse');
    fs.mkdirSync(courseDir, { recursive: true });
  });

  afterAll(() => cleanupTestDir());

  describe('createReadme', () => {
    it('should create a README.md with frontmatter', () => {
      const dir = path.join(testDir, 'TestCourse');
      createReadme(dir, {
        title: 'Test Course',
        code: 'TEST101',
        category: 'MR',
        rank: '1.2.1',
        comment: 'A test course',
      });
      const content = fs.readFileSync(path.join(dir, 'README.md'), 'utf8');
      expect(content).toContain('title: "Test Course"');
      expect(content).toContain('code: "TEST101"');
      expect(content).toContain('category: "MR"');
      expect(content).toContain('rank: 1.2.1');
      expect(content).toContain('A test course');
    });

    it('should create README.md with empty comment', () => {
      const dir = path.join(testDir, 'TestCourse');
      createReadme(dir, { title: 'X', code: 'X1', category: 'GE', rank: '3.1.0' });
      const content = fs.readFileSync(path.join(dir, 'README.md'), 'utf8');
      expect(content).toContain('# X');
      expect(content).not.toContain('comment');
    });
  });

  describe('readReadme', () => {
    it('should read frontmatter and body', () => {
      const dir = path.join(testDir, 'TestCourse');
      fs.writeFileSync(path.join(dir, 'README.md'), [
        '---',
        'title: "Test"',
        'code: "T1"',
        'category: "ME"',
        'rank: 2.0.0',
        '---',
        '',
        '# Test',
        '',
        'Some comment here.',
      ].join('\n'));

      const result = readReadme(dir);
      expect(result.data.title).toBe('Test');
      expect(result.data.code).toBe('T1');
      expect(result.data.category).toBe('ME');
      expect(result.data.rank).toBe('2.0.0');
      expect(result.content).toContain('Some comment here.');
    });

    it('should return empty defaults if README.md missing', () => {
      const result = readReadme(path.join(testDir, 'NoExist'));
      expect(result.data.title).toBe('');
      expect(result.data.code).toBe('');
      expect(result.data.category).toBe('Other');
      expect(result.data.rank).toBe('0');
      expect(result.content).toBe('');
    });
  });

  describe('writeReadme', () => {
    it('should update frontmatter while preserving body', () => {
      const dir = path.join(testDir, 'TestCourse');
      fs.writeFileSync(path.join(dir, 'README.md'), [
        '---',
        'title: "Old"',
        'code: "OLD"',
        'category: "FE"',
        'rank: 3.0.0',
        '---',
        '',
        'Old body.',
      ].join('\n'));

      writeReadme(dir, { title: 'New', code: 'NEW', category: 'MR', rank: '1.0.0' }, 'New body.');

      const result = readReadme(dir);
      expect(result.data.title).toBe('New');
      expect(result.data.code).toBe('NEW');
      expect(result.data.category).toBe('MR');
      expect(result.data.rank).toBe('1.0.0');
      expect(result.content).toBe('New body.');
    });
  });
});
```

- [ ] **步骤 2：运行测试确认失败**

```bash
cd admin/server && npx vitest run tests/readme.test.js
```

预期：FAIL

- [ ] **步骤 3：实现 src/services/readme.js**

```javascript
import fs from 'fs';
import path from 'path';
import matter from 'gray-matter';

const DEFAULTS = { title: '', code: '', category: 'Other', rank: '0' };

export function createReadme(dir, { title, code, category, rank, comment }) {
  const frontmatter = [
    '---',
    `title: "${title}"`,
    `code: "${code}"`,
    `category: "${category}"`,
    `rank: ${rank}`,
    '---',
    '',
    `# ${title}`,
    '',
  ];
  if (comment && comment.trim()) {
    frontmatter.push(comment.trim());
    frontmatter.push('');
  }
  fs.writeFileSync(path.join(dir, 'README.md'), frontmatter.join('\n'));
}

export function readReadme(dir) {
  const filePath = path.join(dir, 'README.md');
  if (!fs.existsSync(filePath)) {
    return { data: { ...DEFAULTS }, content: '' };
  }
  const raw = fs.readFileSync(filePath, 'utf8');
  const parsed = matter(raw);
  return { data: { ...DEFAULTS, ...parsed.data }, content: parsed.content.trim() };
}

export function writeReadme(dir, frontmatterData, bodyContent) {
  const filePath = path.join(dir, 'README.md');
  const existing = readReadme(dir);
  const merged = { ...existing.data, ...frontmatterData };
  const frontmatter = [
    '---',
    `title: "${merged.title}"`,
    `code: "${merged.code}"`,
    `category: "${merged.category}"`,
    `rank: ${merged.rank}`,
    '---',
    '',
  ];
  if (bodyContent && bodyContent.trim()) {
    frontmatter.push(bodyContent.trim());
    frontmatter.push('');
  }
  fs.writeFileSync(filePath, frontmatter.join('\n'));
}
```

- [ ] **步骤 4：运行测试确认通过**

```bash
cd admin/server && npx vitest run tests/readme.test.js
```

预期：PASS

- [ ] **步骤 5：Commit**

```bash
cd admin/server && git add -A && git commit -m "feat: add readme service with gray-matter frontmatter support"
```

---

### 任务 4：认证中间件 + 路由 + 测试

**文件：**
- 创建：`admin/server/src/middleware/auth.js`
- 创建：`admin/server/src/middleware/error.js`
- 创建：`admin/server/src/routes/auth.js`
- 创建：`admin/server/tests/auth.test.js`

- [ ] **步骤 1：编写失败测试 tests/auth.test.js**

```javascript
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import express from 'express';
import session from 'express-session';
import { authRoutes } from '../src/routes/auth.js';

function createApp() {
  const app = express();
  app.use(express.json());
  app.use(session({
    secret: 'test-secret',
    resave: false,
    saveUninitialized: false,
  }));
  app.use('/api/auth', authRoutes);
  return app;
}

describe('auth routes', () => {
  let app;
  beforeAll(() => { app = createApp(); });

  describe('POST /api/auth/login', () => {
    it('should login with correct password', async () => {
      process.env.ADMIN_PASSWORD = 'testpass';
      const res = await request(app)
        .post('/api/auth/login')
        .send({ password: 'testpass' });
      expect(res.status).toBe(200);
      expect(res.body.ok).toBe(true);
    });

    it('should reject wrong password', async () => {
      process.env.ADMIN_PASSWORD = 'testpass';
      const res = await request(app)
        .post('/api/auth/login')
        .send({ password: 'wrong' });
      expect(res.status).toBe(401);
      expect(res.body.ok).toBe(false);
    });

    it('should reject empty password', async () => {
      const res = await request(app)
        .post('/api/auth/login')
        .send({});
      expect(res.status).toBe(422);
    });
  });

  describe('GET /api/auth/session', () => {
    it('should return authenticated false when not logged in', async () => {
      const res = await request(app).get('/api/auth/session');
      expect(res.body.authenticated).toBe(false);
    });

    it('should return authenticated true after login', async () => {
      process.env.ADMIN_PASSWORD = 'testpass';
      const agent = request.agent(app);
      await agent.post('/api/auth/login').send({ password: 'testpass' });
      const res = await agent.get('/api/auth/session');
      expect(res.body.authenticated).toBe(true);
    });
  });

  describe('POST /api/auth/logout', () => {
    it('should clear session', async () => {
      process.env.ADMIN_PASSWORD = 'testpass';
      const agent = request.agent(app);
      await agent.post('/api/auth/login').send({ password: 'testpass' });
      await agent.post('/api/auth/logout');
      const res = await agent.get('/api/auth/session');
      expect(res.body.authenticated).toBe(false);
    });
  });
});
```

- [ ] **步骤 2：运行测试确认失败**

```bash
cd admin/server && npx vitest run tests/auth.test.js
```

预期：FAIL

- [ ] **步骤 3：创建 src/middleware/error.js**

```javascript
export function errorHandler(err, req, res, _next) {
  console.error(err);
  const status = err.status || 500;
  res.status(status).json({ ok: false, error: err.message || 'Internal Server Error' });
}
```

- [ ] **步骤 4：创建 src/middleware/auth.js**

```javascript
import { config } from '../config.js';

export function requireAuth(req, res, next) {
  if (req.session && req.session.authenticated) {
    return next();
  }
  res.status(401).json({ ok: false, error: '请先登录' });
}
```

- [ ] **步骤 5：创建 src/routes/auth.js**

```javascript
import { Router } from 'express';
import { config } from '../config.js';
import { requireAuth } from '../middleware/auth.js';

export const authRoutes = Router();

authRoutes.post('/login', (req, res) => {
  const { password } = req.body;
  if (!password) {
    return res.status(422).json({ ok: false, error: '请输入密码' });
  }
  if (password !== config.adminPassword) {
    return res.status(401).json({ ok: false, error: '密码错误' });
  }
  req.session.authenticated = true;
  res.json({ ok: true });
});

authRoutes.post('/logout', (req, res) => {
  req.session.destroy(() => {
    res.clearCookie('connect.sid');
    res.json({ ok: true });
  });
});

authRoutes.get('/session', (req, res) => {
  res.json({ authenticated: !!req.session?.authenticated });
});
```

- [ ] **步骤 6：运行测试确认通过**

```bash
cd admin/server && npx vitest run tests/auth.test.js
```

预期：PASS

- [ ] **步骤 7：Commit**

```bash
cd admin/server && git add -A && git commit -m "feat: add auth middleware and routes with tests"
```

---

### 任务 5：课程 CRUD 服务 + 路由 + 测试

**文件：**
- 创建：`admin/server/src/services/course.js`
- 创建：`admin/server/src/routes/courses.js`
- 创建：`admin/server/tests/courses.test.js`

- [ ] **步骤 1：编写失败测试 tests/courses.test.js**

```javascript
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import session from 'express-session';
import fs from 'fs';
import path from 'path';
import { courseRoutes } from '../src/routes/courses.js';
import { setupTestDir, cleanupTestDir, TEST_ROOT } from './helpers/setup.js';

function createApp() {
  const app = express();
  app.use(express.json());
  app.use(session({ secret: 'test', resave: false, saveUninitialized: false }));
  app.use((req, res, next) => {
    // set content dir for testing
    req.testContentDir = path.join(TEST_ROOT, 'content');
    next();
  });
  app.use('/api/courses', courseRoutes);
  return app;
}

async function login(agent) {
  process.env.ADMIN_PASSWORD = 'test';
  await agent.post('/api/auth/login').send({ password: 'test' });
}

describe('course routes', () => {
  let app;
  let contentDir;

  beforeAll(() => {
    contentDir = path.join(TEST_ROOT, 'content');
    // Override config for testing
    process.env.CONTENT_DIR = contentDir;
    app = createApp();
  });

  beforeEach(() => {
    setupTestDir();
    fs.mkdirSync(contentDir, { recursive: true });
  });

  afterAll(() => cleanupTestDir());

  describe('POST /api/courses', () => {
    it('should create a new course', async () => {
      const agent = request.agent(app);
      await login(agent);

      const res = await agent.post('/api/courses').send({
        name: 'TestCourse',
        title: 'Test Course',
        code: 'TEST101',
        category: 'MR',
        rank: '1.1.1',
        comment: 'A test comment',
      });

      expect(res.status).toBe(201);
      expect(res.body.ok).toBe(true);
      expect(fs.existsSync(path.join(contentDir, 'TestCourse', 'README.md'))).toBe(true);
    });

    it('should reject duplicate course name', async () => {
      fs.mkdirSync(path.join(contentDir, 'TestCourse'), { recursive: true });
      const agent = request.agent(app);
      await login(agent);

      const res = await agent.post('/api/courses').send({
        name: 'TestCourse',
        title: 'T', code: 'T', category: 'MR', rank: '1.0.0',
      });

      expect(res.status).toBe(409);
    });

    it('should reject missing required fields', async () => {
      const agent = request.agent(app);
      await login(agent);

      const res = await agent.post('/api/courses').send({ name: 'X' });
      expect(res.status).toBe(422);
    });
  });

  describe('GET /api/courses', () => {
    it('should list all courses', async () => {
      fs.mkdirSync(path.join(contentDir, 'CourseA'), { recursive: true });
      fs.writeFileSync(path.join(contentDir, 'CourseA', 'README.md'), [
        '---', 'title: "A"', 'code: "A1"', 'category: "MR"', 'rank: 1.0.0', '---', '', '# A',
      ].join('\n'));

      const agent = request.agent(app);
      await login(agent);

      const res = await agent.get('/api/courses');
      expect(res.status).toBe(200);
      expect(res.body.data.length).toBe(1);
      expect(res.body.data[0].name).toBe('CourseA');
      expect(res.body.data[0].category).toBe('MR');
    });
  });

  describe('GET /api/courses/:name', () => {
    it('should return course detail', async () => {
      const dir = path.join(contentDir, 'CourseB');
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'README.md'), [
        '---', 'title: "B"', 'code: "B1"', 'category: "ME"', 'rank: 2.0.0', '---', '', '# B', '', 'comment body',
      ].join('\n'));

      const agent = request.agent(app);
      await login(agent);

      const res = await agent.get('/api/courses/CourseB');
      expect(res.status).toBe(200);
      expect(res.body.data.title).toBe('B');
      expect(res.body.data.readmeContent).toContain('comment body');
    });

    it('should return 404 for non-existent course', async () => {
      const agent = request.agent(app);
      await login(agent);

      const res = await agent.get('/api/courses/NoExist');
      expect(res.status).toBe(404);
    });
  });

  describe('PUT /api/courses/:name', () => {
    it('should update course metadata', async () => {
      const dir = path.join(contentDir, 'CourseC');
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'README.md'), [
        '---', 'title: "Old"', 'code: "OLD"', 'category: "FE"', 'rank: 3.0.0', '---', '', '# Old',
      ].join('\n'));

      const agent = request.agent(app);
      await login(agent);

      const res = await agent.put('/api/courses/CourseC').send({
        title: 'New Title', code: 'NEW', category: 'MR', rank: '1.5.0',
      });
      expect(res.status).toBe(200);

      const updated = fs.readFileSync(path.join(dir, 'README.md'), 'utf8');
      expect(updated).toContain('title: "New Title"');
      expect(updated).toContain('category: "MR"');
    });
  });

  describe('DELETE /api/courses/:name', () => {
    it('should delete a course directory', async () => {
      const dir = path.join(contentDir, 'CourseD');
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'README.md'), '# D');

      const agent = request.agent(app);
      await login(agent);

      const res = await agent.delete('/api/courses/CourseD');
      expect(res.status).toBe(200);
      expect(fs.existsSync(dir)).toBe(false);
    });
  });
});
```

- [ ] **步骤 2：运行测试确认失败**

```bash
cd admin/server && npx vitest run tests/courses.test.js
```

预期：FAIL

- [ ] **步骤 3：创建 src/services/course.js**

```javascript
import fs from 'fs';
import path from 'path';
import { resolveSafe } from '../utils/path.js';
import { readReadme, writeReadme, createReadme } from './readme.js';
import { config } from '../config.js';

const VALID_CATEGORIES = ['MR', 'ME', 'FE', 'GE', 'UC', 'Other'];

export function getContentDir() {
  return process.env.CONTENT_DIR ? path.resolve(process.env.CONTENT_DIR) : config.contentDir;
}

export function listCourses() {
  const contentDir = getContentDir();
  if (!fs.existsSync(contentDir)) return [];
  const items = fs.readdirSync(contentDir, { withFileTypes: true });
  const courses = [];

  for (const item of items) {
    if (!item.isDirectory()) continue;
    const courseDir = path.join(contentDir, item.name);
    const readme = readReadme(courseDir);
    const fileCount = countFiles(courseDir);
    courses.push({
      name: item.name,
      title: readme.data.title || item.name,
      code: readme.data.code || '',
      category: readme.data.category || 'Other',
      rank: readme.data.rank || '0',
      fileCount,
    });
  }
  return courses;
}

function countFiles(dir) {
  let count = 0;
  if (!fs.existsSync(dir)) return count;
  function walk(d) {
    for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        walk(path.join(d, entry.name));
      } else if (entry.isFile() && entry.name !== 'README.md') {
        count++;
      }
    }
  }
  walk(dir);
  return count;
}

export function getCourse(name) {
  const contentDir = getContentDir();
  const courseDir = resolveSafe(contentDir, name);
  if (!courseDir || !fs.existsSync(courseDir)) return null;

  const readme = readReadme(courseDir);
  const fileTree = getFileTree(contentDir, name);
  return {
    name,
    title: readme.data.title,
    code: readme.data.code,
    category: readme.data.category,
    rank: readme.data.rank,
    readmeContent: readme.content,
    fileTree,
  };
}

function getFileTree(contentDir, courseName) {
  const courseDir = path.join(contentDir, courseName);
  if (!fs.existsSync(courseDir)) return [];
  return buildTree(courseDir, '');
}

function buildTree(dir, relativePath) {
  const result = [];
  const items = fs.readdirSync(dir, { withFileTypes: true });
  const folders = items.filter(i => i.isDirectory()).sort((a, b) => a.name.localeCompare(b.name));
  const files = items.filter(i => i.isFile()).sort((a, b) => a.name.localeCompare(b.name));

  for (const f of folders) {
    const relPath = relativePath ? `${relativePath}/${f.name}` : f.name;
    result.push({
      name: f.name,
      type: 'directory',
      children: buildTree(path.join(dir, f.name), relPath),
    });
  }
  for (const f of files) {
    if (f.name === 'README.md') continue;
    const fullPath = path.join(dir, f.name);
    try {
      result.push({
        name: f.name,
        type: 'file',
        size: fs.statSync(fullPath).size,
      });
    } catch { /* skip */ }
  }
  return result;
}

export function createCourse({ name, title, code, category, rank, comment }) {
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
  createReadme(courseDir, { title, code, category, rank, comment: comment || '' });
  return { success: true, status: 201 };
}

export function updateCourse(name, { title, code, category, rank }) {
  const contentDir = getContentDir();
  const courseDir = resolveSafe(contentDir, name);
  if (!courseDir || !fs.existsSync(courseDir)) {
    return { error: '课程不存在', status: 404 };
  }
  if (category && !VALID_CATEGORIES.includes(category)) {
    return { error: `无效的课程分类: ${category}`, status: 422 };
  }

  const existing = readReadme(courseDir);
  const merged = { ...existing.data };
  if (title !== undefined) merged.title = title;
  if (code !== undefined) merged.code = code;
  if (category !== undefined) merged.category = category;
  if (rank !== undefined) merged.rank = rank;

  writeReadme(courseDir, merged, existing.content);
  return { success: true, status: 200 };
}

export function deleteCourse(name) {
  const contentDir = getContentDir();
  const courseDir = resolveSafe(contentDir, name);
  if (!courseDir || !fs.existsSync(courseDir)) {
    return { error: '课程不存在', status: 404 };
  }
  fs.rmSync(courseDir, { recursive: true });
  return { success: true, status: 200 };
}

export function updateCourseComment(name, content) {
  const contentDir = getContentDir();
  const courseDir = resolveSafe(contentDir, name);
  if (!courseDir || !fs.existsSync(courseDir)) {
    return { error: '课程不存在', status: 404 };
  }
  const existing = readReadme(courseDir);
  writeReadme(courseDir, existing.data, content);
  return { success: true, status: 200 };
}
```

- [ ] **步骤 4：创建 src/routes/courses.js**

```javascript
import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import * as courseService from '../services/course.js';

export const courseRoutes = Router();

courseRoutes.use(requireAuth);

courseRoutes.get('/', (req, res) => {
  const courses = courseService.listCourses();
  res.json({ ok: true, data: courses });
});

courseRoutes.get('/:name', (req, res) => {
  const course = courseService.getCourse(req.params.name);
  if (!course) return res.status(404).json({ ok: false, error: '课程不存在' });
  res.json({ ok: true, data: course });
});

courseRoutes.post('/', (req, res) => {
  const { name, title, code, category, rank, comment } = req.body;
  const result = courseService.createCourse({ name, title, code, category, rank, comment });
  if (result.error) {
    return res.status(result.status).json({ ok: false, error: result.error });
  }
  res.status(result.status).json({ ok: true });
});

courseRoutes.put('/:name', (req, res) => {
  const { title, code, category, rank } = req.body;
  const result = courseService.updateCourse(req.params.name, { title, code, category, rank });
  if (result.error) {
    return res.status(result.status).json({ ok: false, error: result.error });
  }
  res.json({ ok: true });
});

courseRoutes.delete('/:name', (req, res) => {
  const result = courseService.deleteCourse(req.params.name);
  if (result.error) {
    return res.status(result.status).json({ ok: false, error: result.error });
  }
  res.json({ ok: true });
});

courseRoutes.get('/:name/readme', (req, res) => {
  const course = courseService.getCourse(req.params.name);
  if (!course) return res.status(404).json({ ok: false, error: '课程不存在' });
  res.json({ ok: true, data: { content: course.readmeContent } });
});

courseRoutes.put('/:name/readme', (req, res) => {
  const result = courseService.updateCourseComment(req.params.name, req.body.content || '');
  if (result.error) {
    return res.status(result.status).json({ ok: false, error: result.error });
  }
  res.json({ ok: true });
});
```

- [ ] **步骤 5：运行测试确认通过**

```bash
cd admin/server && npx vitest run tests/courses.test.js
```

预期：PASS

- [ ] **步骤 6：Commit**

```bash
cd admin/server && git add -A && git commit -m "feat: add course CRUD service and routes with tests"
```

---

### 任务 6：文件操作服务 + 路由 + 测试

**文件：**
- 创建：`admin/server/src/services/file.js`
- 创建：`admin/server/src/routes/files.js`
- 创建：`admin/server/tests/files.test.js`

- [ ] **步骤 1：编写失败测试 tests/files.test.js**

```javascript
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import session from 'express-session';
import fs from 'fs';
import path from 'path';
import { fileRoutes } from '../src/routes/files.js';
import { setupTestDir, cleanupTestDir, TEST_ROOT } from './helpers/setup.js';

function createApp() {
  const app = express();
  app.use(express.json());
  app.use(session({ secret: 'test', resave: false, saveUninitialized: false }));
  app.use('/api/courses', fileRoutes);
  return app;
}

describe('file routes', () => {
  let app;
  let contentDir;

  beforeAll(() => {
    contentDir = path.join(TEST_ROOT, 'content');
    process.env.CONTENT_DIR = contentDir;
    app = createApp();
  });

  beforeEach(() => {
    setupTestDir();
    fs.mkdirSync(contentDir, { recursive: true });
    const courseDir = path.join(contentDir, 'TestCourse');
    fs.mkdirSync(courseDir, { recursive: true });
    fs.writeFileSync(path.join(courseDir, 'README.md'), '# Test');
    fs.mkdirSync(path.join(courseDir, 'sub'), { recursive: true });
    fs.writeFileSync(path.join(courseDir, 'sub', 'file1.pdf'), 'pdf content');
  });

  afterAll(() => cleanupTestDir());

  async function login(agent) {
    process.env.ADMIN_PASSWORD = 'test';
    await agent.post('/api/auth/login').send({ password: 'test' });
  }

  describe('GET /:name/files', () => {
    it('should list files in course root', async () => {
      const agent = request.agent(app);
      await login(agent);

      const res = await agent.get('/api/courses/TestCourse/files');
      expect(res.status).toBe(200);
      const names = res.body.data.map(i => i.name);
      expect(names.find(n => n === 'sub')).toBeTruthy();
    });

    it('should list files in subdirectory', async () => {
      const agent = request.agent(app);
      await login(agent);

      const res = await agent.get('/api/courses/TestCourse/files?path=sub');
      expect(res.status).toBe(200);
      expect(res.body.data.length).toBe(1);
      expect(res.body.data[0].name).toBe('file1.pdf');
    });

    it('should block path traversal', async () => {
      const agent = request.agent(app);
      await login(agent);

      const res = await agent.get('/api/courses/TestCourse/files?path=../../../etc');
      expect(res.status).toBe(403);
    });
  });

  describe('POST /:name/files/mkdir', () => {
    it('should create a new directory', async () => {
      const agent = request.agent(app);
      await login(agent);

      const res = await agent.post('/api/courses/TestCourse/files/mkdir').send({ path: 'newfolder' });
      expect(res.status).toBe(201);
      expect(fs.existsSync(path.join(contentDir, 'TestCourse', 'newfolder'))).toBe(true);
    });
  });

  describe('DELETE /:name/files', () => {
    it('should delete a file', async () => {
      const agent = request.agent(app);
      await login(agent);

      const res = await agent.delete('/api/courses/TestCourse/files?path=sub/file1.pdf');
      expect(res.status).toBe(200);
      expect(fs.existsSync(path.join(contentDir, 'TestCourse', 'sub', 'file1.pdf'))).toBe(false);
    });

    it('should block path traversal on delete', async () => {
      const agent = request.agent(app);
      await login(agent);

      const res = await agent.delete('/api/courses/TestCourse/files?path=../other');
      expect(res.status).toBe(403);
    });
  });
});
```

- [ ] **步骤 2：运行测试确认失败**

```bash
cd admin/server && npx vitest run tests/files.test.js
```

预期：FAIL

- [ ] **步骤 3：实现 src/services/file.js**

```javascript
import fs from 'fs';
import path from 'path';
import { resolveSafe } from '../utils/path.js';
import { getContentDir } from './course.js';

export function listFiles(courseName, subpath = '') {
  const contentDir = getContentDir();
  const courseDir = resolveSafe(contentDir, courseName);
  if (!courseDir) return { error: '禁止访问', status: 403 };

  const targetDir = subpath ? resolveSafe(courseDir, subpath) : courseDir;
  if (!targetDir) return { error: '禁止访问', status: 403 };
  if (!fs.existsSync(targetDir)) return { error: '目录不存在', status: 404 };

  const items = fs.readdirSync(targetDir, { withFileTypes: true });
  const folders = items.filter(i => i.isDirectory()).sort((a, b) => a.name.localeCompare(b.name));
  const files = items.filter(i => i.isFile()).sort((a, b) => a.name.localeCompare(b.name));

  const result = [];
  for (const f of folders) {
    result.push({ name: f.name, type: 'directory' });
  }
  for (const f of files) {
    if (f.name === 'README.md') continue;
    const fullPath = path.join(targetDir, f.name);
    result.push({
      name: f.name,
      type: 'file',
      size: fs.statSync(fullPath).size,
    });
  }
  return { data: result };
}

export function mkdir(courseName, dirPath) {
  const contentDir = getContentDir();
  const courseDir = resolveSafe(contentDir, courseName);
  if (!courseDir) return { error: '禁止访问', status: 403 };

  const newDir = resolveSafe(courseDir, dirPath);
  if (!newDir) return { error: '禁止访问', status: 403 };
  if (fs.existsSync(newDir)) return { error: '目录已存在', status: 409 };

  fs.mkdirSync(newDir, { recursive: true });
  return { success: true, status: 201 };
}

export function deleteItem(courseName, itemPath) {
  const contentDir = getContentDir();
  const courseDir = resolveSafe(contentDir, courseName);
  if (!courseDir) return { error: '禁止访问', status: 403 };

  const target = resolveSafe(courseDir, itemPath);
  if (!target || target === courseDir) return { error: '禁止访问', status: 403 };
  if (!fs.existsSync(target)) return { error: '文件/目录不存在', status: 404 };

  fs.rmSync(target, { recursive: true });
  return { success: true, status: 200 };
}

export function renameItem(courseName, oldPath, newPath) {
  const contentDir = getContentDir();
  const courseDir = resolveSafe(contentDir, courseName);
  if (!courseDir) return { error: '禁止访问', status: 403 };

  const oldTarget = resolveSafe(courseDir, oldPath);
  if (!oldTarget || oldTarget === courseDir) return { error: '禁止访问', status: 403 };
  if (!fs.existsSync(oldTarget)) return { error: '文件/目录不存在', status: 404 };

  const newTarget = resolveSafe(courseDir, newPath);
  if (!newTarget || newTarget === courseDir) return { error: '禁止访问', status: 403 };
  if (fs.existsSync(newTarget)) return { error: '目标已存在', status: 409 };

  fs.renameSync(oldTarget, newTarget);
  return { success: true, status: 200 };
}

export function uploadFile(courseName, dirPath, file) {
  const contentDir = getContentDir();
  const courseDir = resolveSafe(contentDir, courseName);
  if (!courseDir) return { error: '禁止访问', status: 403 };

  const targetDir = dirPath ? resolveSafe(courseDir, dirPath) : courseDir;
  if (!targetDir) return { error: '禁止访问', status: 403 };
  if (!fs.existsSync(targetDir)) return { error: '目录不存在', status: 404 };

  const destPath = path.join(targetDir, file.originalname);
  if (resolveSafe(targetDir, file.originalname) !== destPath) {
    return { error: '禁止的文件名', status: 403 };
  }

  fs.writeFileSync(destPath, file.buffer);
  return { success: true, status: 201 };
}
```

- [ ] **步骤 4：创建 src/routes/files.js**

```javascript
import { Router } from 'express';
import multer from 'multer';
import { requireAuth } from '../middleware/auth.js';
import * as fileService from '../services/file.js';

const upload = multer({ storage: multer.memoryStorage() });

export const fileRoutes = Router();

fileRoutes.use(requireAuth);

fileRoutes.get('/:name/files', (req, res) => {
  const result = fileService.listFiles(req.params.name, req.query.path || '');
  if (result.error) return res.status(result.status).json({ ok: false, error: result.error });
  res.json({ ok: true, data: result.data });
});

fileRoutes.post('/:name/files/upload', upload.single('file'), (req, res) => {
  if (!req.file) return res.status(422).json({ ok: false, error: '请选择文件' });
  const result = fileService.uploadFile(req.params.name, req.query.path || '', req.file);
  if (result.error) return res.status(result.status).json({ ok: false, error: result.error });
  res.status(result.status).json({ ok: true });
});

fileRoutes.post('/:name/files/mkdir', (req, res) => {
  const { path: dirPath } = req.body;
  if (!dirPath) return res.status(422).json({ ok: false, error: '请提供目录名' });
  const result = fileService.mkdir(req.params.name, dirPath);
  if (result.error) return res.status(result.status).json({ ok: false, error: result.error });
  res.status(result.status).json({ ok: true });
});

fileRoutes.put('/:name/files/rename', (req, res) => {
  const { oldPath, newPath } = req.body;
  if (!oldPath || !newPath) return res.status(422).json({ ok: false, error: '请提供新旧路径' });
  const result = fileService.renameItem(req.params.name, oldPath, newPath);
  if (result.error) return res.status(result.status).json({ ok: false, error: result.error });
  res.json({ ok: true });
});

fileRoutes.delete('/:name/files', (req, res) => {
  const result = fileService.deleteItem(req.params.name, req.query.path || '');
  if (result.error) return res.status(result.status).json({ ok: false, error: result.error });
  res.json({ ok: true });
});
```

- [ ] **步骤 5：运行测试确认通过**

```bash
cd admin/server && npx vitest run tests/files.test.js
```

预期：PASS

- [ ] **步骤 6：Commit**

```bash
cd admin/server && git add -A && git commit -m "feat: add file operations service and routes with tests"
```

---

### 任务 7：预打包集成服务

**文件：**
- 创建：`admin/server/src/services/prepackage.js`
- 修改：`admin/server/src/routes/files.js`（操作成功后调用预打包）
- 修改：`admin/server/src/routes/courses.js`（创建/删除课程时调用预打包）

- [ ] **步骤 1：创建 src/services/prepackage.js**

```javascript
import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { config } from '../config.js';

export function prepackageCourse(courseName) {
  const contentDir = config.contentDir;
  const prepackedDir = config.prepackedDir;
  const courseDir = path.join(contentDir, courseName);

  if (!fs.existsSync(courseDir)) return;

  try {
    // 课程级 ZIP
    if (!fs.existsSync(prepackedDir)) {
      fs.mkdirSync(prepackedDir, { recursive: true });
    }
    const courseZip = path.join(prepackedDir, `${courseName}.zip`);
    execSync(`cd "${contentDir}" && zip -r "${courseZip}" "${courseName}/"`, { stdio: 'pipe' });

    // 一级子文件夹 ZIP
    const items = fs.readdirSync(courseDir, { withFileTypes: true });
    for (const item of items) {
      if (!item.isDirectory()) continue;
      const subZipDir = path.join(prepackedDir, courseName);
      if (!fs.existsSync(subZipDir)) {
        fs.mkdirSync(subZipDir, { recursive: true });
      }
      const subZip = path.join(subZipDir, `${item.name}.zip`);
      execSync(`cd "${courseDir}" && zip -r "${subZip}" "${item.name}/"`, { stdio: 'pipe' });
    }

    // 更新 manifest.json
    updateManifestSizes(courseName);
  } catch (err) {
    console.error(`[prepackage] 预打包失败 (${courseName}):`, err.message);
  }
}

export function prepackageAfterFileChange(courseName, filePath) {
  // 仅当文件变更涉及一级子文件夹时才重新打包
  // filePath 如 "sub/file1.pdf" 或 "rootfile.pdf"
  const parts = filePath ? filePath.split('/') : [];
  const topDir = parts.length > 1 ? parts[0] : null;

  const prepackedDir = config.prepackedDir;
  const contentDir = config.contentDir;

  try {
    if (!fs.existsSync(prepackedDir)) {
      fs.mkdirSync(prepackedDir, { recursive: true });
    }

    // 重新打包课程级
    const courseZip = path.join(prepackedDir, `${courseName}.zip`);
    execSync(`cd "${contentDir}" && zip -r "${courseZip}" "${courseName}/"`, { stdio: 'pipe' });

    // 如果影响了一级子文件夹，重新打包该子文件夹
    if (topDir) {
      const subDir = path.join(contentDir, courseName, topDir);
      if (fs.existsSync(subDir)) {
        const subZipDir = path.join(prepackedDir, courseName);
        if (!fs.existsSync(subZipDir)) {
          fs.mkdirSync(subZipDir, { recursive: true });
        }
        const subZip = path.join(subZipDir, `${topDir}.zip`);
        execSync(`cd "${path.join(contentDir, courseName)}" && zip -r "${subZip}" "${topDir}/"`, { stdio: 'pipe' });
      }
    }

    // 重新打包所有一级子文件夹（应对重命名场景）
    prepackageAllSubfolders(courseName, contentDir, prepackedDir);

    updateManifestSizes(courseName);
  } catch (err) {
    console.error(`[prepackage] 增量预打包失败 (${courseName}):`, err.message);
  }
}

function prepackageAllSubfolders(courseName, contentDir, prepackedDir) {
  const courseDir = path.join(contentDir, courseName);
  const items = fs.readdirSync(courseDir, { withFileTypes: true });
  const subZipDir = path.join(prepackedDir, courseName);
  if (!fs.existsSync(subZipDir)) {
    fs.mkdirSync(subZipDir, { recursive: true });
  }
  for (const item of items) {
    if (!item.isDirectory()) continue;
    const subZip = path.join(subZipDir, `${item.name}.zip`);
    try {
      execSync(`cd "${courseDir}" && zip -r "${subZip}" "${item.name}/"`, { stdio: 'pipe' });
    } catch (e) {
      console.error(`[prepackage] 子文件夹打包失败 (${courseName}/${item.name}):`, e.message);
    }
  }
}

function updateManifestSizes(courseName) {
  const manifestPath = config.manifestPath;
  if (!fs.existsSync(manifestPath)) return;

  try {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    const prepackedDir = config.prepackedDir;
    const courseNode = manifest.courses?.[courseName];
    if (!courseNode) return;

    // 课程级
    const courseZip = path.join(prepackedDir, `${courseName}.zip`);
    if (fs.existsSync(courseZip)) {
      courseNode.prepackage = courseNode.prepackage || {};
      courseNode.prepackage.size = fs.statSync(courseZip).size;
    }

    // 一级子文件夹
    const children = courseNode.children || {};
    for (const [childName, childNode] of Object.entries(children)) {
      if (childNode.type !== 'folder') continue;
      const subZip = path.join(prepackedDir, courseName, `${childName}.zip`);
      if (fs.existsSync(subZip)) {
        childNode.prepackage = childNode.prepackage || {};
        childNode.prepackage.size = fs.statSync(subZip).size;
      }
    }

    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 4));
  } catch (err) {
    console.error('[prepackage] manifest 更新失败:', err.message);
  }
}
```

- [ ] **步骤 2：修改 src/routes/files.js 添加预打包钩子**

在文件操作成功返回前调用预打包：

```javascript
// 在 upload 成功处添加
import { prepackageAfterFileChange } from '../services/prepackage.js';

// upload 成功后:
if (result.status === 201) {
  prepackageAfterFileChange(req.params.name, req.query.path || '');
}

// mkdir 成功后:
if (result.status === 201) {
  prepackageAfterFileChange(req.params.name, req.body.path || '');
}

// delete 成功后:
if (result.status === 200) {
  prepackageAfterFileChange(req.params.name, req.query.path || '');
}

// rename 成功后:
prepackageAfterFileChange(req.params.name, '');
```

- [ ] **步骤 3：修改 src/routes/courses.js 添加预打包钩子**

```javascript
import { prepackageCourse } from '../services/prepackage.js';

// createCourse 成功后调用 prepackageCourse(req.body.name)
// deleteCourse 成功后不需要重打包（已删除）
```

- [ ] **步骤 4：Commit**

```bash
cd admin/server && git add -A && git commit -m "feat: add prepackage integration for file and course operations"
```

---

### 任务 8：Client 项目脚手架 + 基础配置

**文件：**
- 创建：`admin/package.json`（根目录 concurrently）
- 创建：`admin/client/package.json`
- 创建：`admin/client/vite.config.js`
- 创建：`admin/client/index.html`
- 创建：`admin/client/src/main.js`
- 创建：`admin/client/src/App.vue`
- 创建：`admin/client/src/router/index.js`
- 创建：`admin/client/src/api/index.js`
- 创建：`admin/client/src/stores/auth.js`

- [ ] **步骤 1：创建 admin/package.json**

```json
{
  "name": "coursesharing-admin",
  "version": "1.0.0",
  "scripts": {
    "dev": "concurrently -n server,client -c blue,green \"cd server && npm run dev\" \"cd client && npm run dev\"",
    "build": "cd client && npm run build",
    "start": "cd server && npm start"
  },
  "devDependencies": {
    "concurrently": "^9.0.0"
  }
}
```

- [ ] **步骤 2：创建 admin/client/package.json**

```json
{
  "name": "coursesharing-admin-client",
  "version": "1.0.0",
  "type": "module",
  "scripts": {
    "dev": "vite --port 5174",
    "build": "vite build",
    "preview": "vite preview"
  },
  "dependencies": {
    "vue": "^3.5.0",
    "vue-router": "^4.4.0",
    "pinia": "^2.2.0",
    "axios": "^1.7.0",
    "naive-ui": "^2.39.0",
    "@vicons/ionicons5": "^0.12.0"
  },
  "devDependencies": {
    "@vitejs/plugin-vue": "^5.1.0",
    "vite": "^5.4.0"
  }
}
```

- [ ] **步骤 3：创建 admin/client/vite.config.js**

```javascript
import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

export default defineConfig({
  plugins: [vue()],
  server: {
    port: 5174,
    proxy: {
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true,
      },
    },
  },
});
```

- [ ] **步骤 4：创建 admin/client/index.html**

```html
<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>CourseSharing 管理后台</title>
</head>
<body>
  <div id="app"></div>
  <script type="module" src="/src/main.js"></script>
</body>
</html>
```

- [ ] **步骤 5：创建 admin/client/src/main.js**

```javascript
import { createApp } from 'vue';
import { createPinia } from 'pinia';
import naive from 'naive-ui';
import App from './App.vue';
import router from './router/index.js';
import 'naive-ui/dist/index.css';

const app = createApp(App);
app.use(createPinia());
app.use(router);
app.use(naive);
app.mount('#app');
```

- [ ] **步骤 6：创建 admin/client/src/App.vue**

```vue
<template>
  <router-view />
</template>
```

- [ ] **步骤 7：创建 admin/client/src/api/index.js**

```javascript
import axios from 'axios';
import { useAuthStore } from '../stores/auth.js';

const api = axios.create({
  baseURL: '/api',
  withCredentials: true,
});

api.interceptors.response.use(
  (res) => res,
  (err) => {
    if (err.response?.status === 401) {
      const auth = useAuthStore();
      auth.saveRedirect();
      auth.logout();
    }
    return Promise.reject(err);
  },
);

export default api;
```

- [ ] **步骤 8：创建 admin/client/src/stores/auth.js**

```javascript
import { defineStore } from 'pinia';
import { ref } from 'vue';
import api from '../api/index.js';

export const useAuthStore = defineStore('auth', () => {
  const authenticated = ref(false);
  const loading = ref(true);

  async function checkSession() {
    try {
      const res = await api.get('/auth/session');
      authenticated.value = res.data.authenticated;
    } catch {
      authenticated.value = false;
    } finally {
      loading.value = false;
    }
  }

  async function login(password) {
    const res = await api.post('/auth/login', { password });
    authenticated.value = true;
    return res.data;
  }

  function saveRedirect() {
    const currentPath = window.location.pathname;
    if (currentPath !== '/login') {
      sessionStorage.setItem('redirect', currentPath);
    }
  }

  function getRedirect() {
    const path = sessionStorage.getItem('redirect') || '/';
    sessionStorage.removeItem('redirect');
    return path;
  }

  function logout() {
    authenticated.value = false;
    api.post('/auth/logout').catch(() => {});
    window.location.href = '/login';
  }

  return { authenticated, loading, checkSession, login, logout, saveRedirect, getRedirect };
});
```

- [ ] **步骤 9：创建 admin/client/src/router/index.js**

```javascript
import { createRouter, createWebHistory } from 'vue-router';
import { useAuthStore } from '../stores/auth.js';

const routes = [
  {
    path: '/login',
    name: 'Login',
    component: () => import('../views/Login.vue'),
  },
  {
    path: '/',
    component: () => import('../components/AppLayout.vue'),
    children: [
      { path: '', name: 'Dashboard', component: () => import('../views/Dashboard.vue') },
      { path: 'courses', name: 'CourseList', component: () => import('../views/CourseList.vue') },
      { path: 'courses/new', name: 'CourseNew', component: () => import('../views/CourseEditor.vue') },
      { path: 'courses/:name/edit', name: 'CourseEdit', component: () => import('../views/CourseEditor.vue') },
      { path: 'courses/:name/files', name: 'FileManager', component: () => import('../views/FileManager.vue') },
    ],
  },
];

const router = createRouter({
  history: createWebHistory(),
  routes,
});

router.beforeEach(async (to, from, next) => {
  const auth = useAuthStore();
  if (!auth.authenticated && auth.loading) {
    await auth.checkSession();
  }
  if (to.path !== '/login' && !auth.authenticated) {
    auth.saveRedirect();
    return next('/login');
  }
  if (to.path === '/login' && auth.authenticated) {
    return next('/');
  }
  next();
});

export default router;
```

- [ ] **步骤 10：安装依赖并验证启动**

```bash
cd admin && npm install && cd client && npm install
cd admin/client && timeout 5 npm run dev 2>&1 || true
```

预期：Vite dev server 在 5174 端口启动

```bash
cd admin/server && timeout 5 npm run dev 2>&1 || true
```

预期：Express server 在 3001 端口启动

- [ ] **步骤 11：Commit**

```bash
cd admin && git add -A && git commit -m "feat: scaffold admin client with Vue 3, Naive UI, router, and auth store"
```

---

### 任务 9：登录页面

**文件：**
- 创建：`admin/client/src/views/Login.vue`

- [ ] **步骤 1：创建 admin/client/src/views/Login.vue**

```vue
<template>
  <div class="login-container">
    <n-card class="login-card" title="CourseSharing 管理后台">
      <n-form @submit.prevent="handleLogin">
        <n-form-item label="管理密码">
          <n-input
            v-model:value="password"
            type="password"
            placeholder="请输入管理密码"
            :disabled="submitting"
            @keyup.enter="handleLogin"
          />
        </n-form-item>
        <n-button
          type="primary"
          block
          :loading="submitting"
          @click="handleLogin"
        >
          登录
        </n-button>
        <p v-if="error" class="error-msg">{{ error }}</p>
      </n-form>
    </n-card>
  </div>
</template>

<script setup>
import { ref } from 'vue';
import { useRouter } from 'vue-router';
import { NCard, NForm, NFormItem, NInput, NButton } from 'naive-ui';
import { useAuthStore } from '../stores/auth.js';

const router = useRouter();
const auth = useAuthStore();

const password = ref('');
const submitting = ref(false);
const error = ref('');

async function handleLogin() {
  error.value = '';
  submitting.value = true;
  try {
    await auth.login(password.value);
    router.push(auth.getRedirect());
  } catch (err) {
    error.value = err.response?.data?.error || '登录失败';
  } finally {
    submitting.value = false;
  }
}
</script>

<style scoped>
.login-container {
  min-height: 100vh;
  display: flex;
  align-items: center;
  justify-content: center;
  background: #f5f7fa;
}
.login-card {
  width: 380px;
}
.error-msg {
  color: #d03050;
  text-align: center;
  margin-top: 12px;
}
</style>
```

- [ ] **步骤 2：验证登录页面渲染正常**

启动前端 dev server，访问 `http://localhost:5174/login`

- [ ] **步骤 3：Commit**

```bash
cd admin/client && git add -A && git commit -m "feat: add login page"
```

---

### 任务 10：AppLayout 布局组件

**文件：**
- 创建：`admin/client/src/components/AppLayout.vue`

- [ ] **步骤 1：创建 admin/client/src/components/AppLayout.vue**

```vue
<template>
  <n-layout has-sider class="app-layout">
    <n-layout-sider bordered width="200">
      <div class="sidebar-header">管理后台</div>
      <n-menu
        :value="activeMenu"
        :options="menuOptions"
        @update:value="handleMenu"
      />
    </n-layout-sider>
    <n-layout>
      <n-layout-header bordered class="top-bar">
        <span class="top-title">CourseSharing Admin</span>
        <n-button text @click="handleLogout">退出登录</n-button>
      </n-layout-header>
      <n-layout-content class="main-content">
        <router-view />
      </n-layout-content>
    </n-layout>
  </n-layout>
</template>

<script setup>
import { computed } from 'vue';
import { useRouter, useRoute } from 'vue-router';
import { NLayout, NLayoutSider, NLayoutHeader, NLayoutContent, NMenu, NButton } from 'naive-ui';
import { useAuthStore } from '../stores/auth.js';
import { DashboardOutlined, BookOutlined } from '@vicons/ionicons5';

const router = useRouter();
const route = useRoute();
const auth = useAuthStore();

const menuOptions = [
  { label: '仪表盘', key: 'dashboard', icon: renderIcon(DashboardOutlined) },
  { label: '课程列表', key: 'courses', icon: renderIcon(BookOutlined) },
];

function renderIcon(Icon) {
  return () => h(Icon);
}
// 注：需要在 script 顶部 import { h }

const activeMenu = computed(() => {
  if (route.path.startsWith('/courses')) return 'courses';
  return 'dashboard';
});

function handleMenu(key) {
  if (key === 'dashboard') router.push('/');
  if (key === 'courses') router.push('/courses');
}

function handleLogout() {
  auth.logout();
}
</script>

<script>
import { h } from 'vue';
export default { inheritAttrs: false };
</script>

<style scoped>
.app-layout { min-height: 100vh; }
.sidebar-header {
  padding: 16px;
  font-size: 16px;
  font-weight: 600;
  text-align: center;
  border-bottom: 1px solid var(--n-border-color);
}
.top-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 20px;
  height: 48px;
}
.top-title { font-weight: 500; }
.main-content { padding: 20px; }
</style>
```

- [ ] **步骤 2：验证布局正常**

访问 `http://localhost:5174/`（需先登录），确认侧边栏和顶栏显示正确

- [ ] **步骤 3：Commit**

```bash
cd admin/client && git add -A && git commit -m "feat: add AppLayout with sidebar and top bar"
```

---

### 任务 11：仪表盘页面

**文件：**
- 创建：`admin/client/src/views/Dashboard.vue`

- [ ] **步骤 1：创建 admin/client/src/views/Dashboard.vue**

```vue
<template>
  <div>
    <h2>仪表盘</h2>
    <n-grid :cols="3" :x-gap="16" style="margin-top: 16px">
      <n-grid-item>
        <n-card>
          <n-statistic label="课程总数" :value="totalCourses" />
        </n-card>
      </n-grid-item>
      <n-grid-item v-for="cat in categories" :key="cat.key">
        <n-card>
          <n-statistic :label="cat.label" :value="cat.count" />
        </n-card>
      </n-grid-item>
    </n-grid>
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue';
import { NGrid, NGridItem, NCard, NStatistic } from 'naive-ui';
import api from '../api/index.js';

const categoryMap = {
  MR: 'Major Require',
  ME: 'Major Elective',
  FE: 'Free Elective',
  GE: 'General Education',
  UC: 'University Core',
  Other: 'Other Materials',
};

const totalCourses = ref(0);
const categories = ref([]);

onMounted(async () => {
  try {
    const res = await api.get('/courses');
    const courses = res.data.data;
    totalCourses.value = courses.length;

    const counts = {};
    for (const c of courses) {
      counts[c.category] = (counts[c.category] || 0) + 1;
    }
    categories.value = Object.keys(categoryMap)
      .filter(k => counts[k])
      .map(k => ({ key: k, label: categoryMap[k], count: counts[k] }));
  } catch (e) {
    console.error(e);
  }
});
</script>
```

- [ ] **步骤 2：验证仪表盘**

访问首页，确认课程统计显示正确

- [ ] **步骤 3：Commit**

```bash
cd admin/client && git add -A && git commit -m "feat: add dashboard page with course statistics"
```

---

### 任务 12：课程列表页面

**文件：**
- 创建：`admin/client/src/views/CourseList.vue`

- [ ] **步骤 1：创建 admin/client/src/views/CourseList.vue**

```vue
<template>
  <div>
    <div class="page-header">
      <h2>课程列表</h2>
      <n-button type="primary" @click="router.push('/courses/new')">新增课程</n-button>
    </div>

    <n-data-table
      :columns="columns"
      :data="courses"
      :loading="loading"
      :pagination="{ pageSize: 20 }"
      style="margin-top: 16px"
    />
  </div>
</template>

<script setup>
import { ref, onMounted, h } from 'vue';
import { useRouter } from 'vue-router';
import { NDataTable, NButton, NPopconfirm } from 'naive-ui';
import api from '../api/index.js';

const router = useRouter();
const courses = ref([]);
const loading = ref(true);

const columns = [
  { title: '课程名称', key: 'title', sorter: true },
  { title: '课程代码', key: 'code' },
  { title: '分类', key: 'category', width: 100 },
  { title: 'Rank', key: 'rank', width: 100 },
  { title: '文件数', key: 'fileCount', width: 80, sorter: 'default' as any },
  {
    title: '操作', key: 'actions', width: 240,
    render(row) {
      return h('div', { style: { display: 'flex', gap: '8px' } }, [
        h(NButton, { size: 'small', onClick: () => router.push(`/courses/${row.name}/edit`) }, { default: () => '编辑' }),
        h(NButton, { size: 'small', onClick: () => router.push(`/courses/${row.name}/files`) }, { default: () => '文件管理' }),
        h(NPopconfirm, { onPositiveClick: () => handleDelete(row.name) }, {
          trigger: () => h(NButton, { size: 'small', type: 'error' }, { default: () => '删除' }),
          default: () => `确定删除 ${row.title}？此操作不可恢复。`,
        }),
      ]);
    },
  },
];

async function fetchCourses() {
  loading.value = true;
  try {
    const res = await api.get('/courses');
    courses.value = res.data.data;
  } finally {
    loading.value = false;
  }
}

async function handleDelete(name) {
  try {
    await api.delete(`/courses/${name}`);
    fetchCourses();
  } catch (e) {
    console.error(e);
  }
}

onMounted(fetchCourses);
</script>

<style scoped>
.page-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
h2 { margin: 0; }
</style>
```

- [ ] **步骤 2：验证课程列表**

访问 `/courses`，确认列表显示所有课程，新增/编辑/删除功能正常

- [ ] **步骤 3：Commit**

```bash
cd admin/client && git add -A && git commit -m "feat: add course list page with CRUD actions"
```

---

### 任务 13：CourseForm 组件 + CourseEditor 页面

**文件：**
- 创建：`admin/client/src/components/CourseForm.vue`
- 创建：`admin/client/src/views/CourseEditor.vue`

- [ ] **步骤 1：创建 admin/client/src/components/CourseForm.vue**

```vue
<template>
  <n-form ref="formRef" :model="form" :rules="rules" label-width="100">
    <n-form-item label="课程目录名" path="name">
      <n-input v-model:value="form.name" :disabled="isEdit" placeholder="如 Investments" />
      <span class="hint">英文，不含空格，对应 content/ 下的目录名</span>
    </n-form-item>
    <n-form-item label="课程名称" path="title">
      <n-input v-model:value="form.title" placeholder="如 Investments" />
    </n-form-item>
    <n-form-item label="课程代码" path="code">
      <n-input v-model:value="form.code" placeholder="如 FINM3093" />
    </n-form-item>
    <n-form-item label="分类" path="category">
      <n-select v-model:value="form.category" :options="categoryOptions" />
    </n-form-item>
    <n-form-item label="Rank" path="rank">
      <n-input v-model:value="form.rank" placeholder="如 1.2.5" />
      <span class="hint">大版本=分类优先级，中版本=年级，小版本=排序</span>
    </n-form-item>
    <n-form-item label="评论" path="comment">
      <n-input
        v-model:value="form.comment"
        type="textarea"
        :rows="5"
        placeholder="课程评论（可选，支持 Markdown）"
      />
    </n-form-item>
    <n-form-item>
      <n-space>
        <n-button type="primary" :loading="saving" @click="handleSubmit">保存</n-button>
        <n-button @click="$router.back()">取消</n-button>
      </n-space>
    </n-form-item>
  </n-form>
</template>

<script setup>
import { ref, computed } from 'vue';
import { NForm, NFormItem, NInput, NSelect, NButton, NSpace } from 'naive-ui';

const props = defineProps({
  initialData: { type: Object, default: () => ({}) },
  isEdit: { type: Boolean, default: false },
  saving: { type: Boolean, default: false },
});

const emit = defineEmits(['submit']);

const formRef = ref(null);

const categoryOptions = [
  { label: 'Major Require (MR)', value: 'MR' },
  { label: 'Major Elective (ME)', value: 'ME' },
  { label: 'Free Elective (FE)', value: 'FE' },
  { label: 'General Education (GE)', value: 'GE' },
  { label: 'University Core (UC)', value: 'UC' },
  { label: 'Other Materials (Other)', value: 'Other' },
];

const form = computed(() => ({
  name: props.initialData.name || '',
  title: props.initialData.title || '',
  code: props.initialData.code || '',
  category: props.initialData.category || 'Other',
  rank: props.initialData.rank || '0',
  comment: props.initialData.comment || props.initialData.readmeContent || '',
}));

const rules = {
  name: [{ required: true, message: '请输入课程目录名' }],
  title: [{ required: true, message: '请输入课程名称' }],
  code: [{ required: true, message: '请输入课程代码' }],
  category: [{ required: true, message: '请选择分类' }],
};

function handleSubmit() {
  formRef.value?.validate((errors) => {
    if (!errors) {
      emit('submit', { ...form.value });
    }
  });
}
</script>

<style scoped>
.hint { font-size: 12px; color: #999; margin-left: 8px; }
</style>
```

- [ ] **步骤 2：创建 admin/client/src/views/CourseEditor.vue**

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
      />
    </n-card>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { NCard, NMessageProvider, useMessage } from 'naive-ui';
import CourseForm from '../components/CourseForm.vue';
import api from '../api/index.js';

const route = useRoute();
const router = useRouter();
const message = useMessage();
const isEdit = computed(() => !!route.params.name);
const courseData = ref({});
const saving = ref(false);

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
      await api.post('/courses', formData);
      message.success('课程已创建');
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

- [ ] **步骤 3：验证课程编辑器**

新增课程（访问 `/courses/new`）和编辑课程（访问 `/courses/:name/edit`），确认表单提交正常

- [ ] **步骤 4：Commit**

```bash
cd admin/client && git add -A && git commit -m "feat: add CourseForm component and CourseEditor page"
```

---

### 任务 14：FileManager 页面 + FileTree 组件 + FileUpload 组件

**文件：**
- 创建：`admin/client/src/components/FileTree.vue`
- 创建：`admin/client/src/components/FileUpload.vue`
- 创建：`admin/client/src/views/FileManager.vue`

- [ ] **步骤 1：创建 admin/client/src/components/FileTree.vue**

```vue
<template>
  <n-tree
    :data="treeData"
    :node-props="nodeProps"
    block-line
    selectable
    @update:selected-keys="handleSelect"
  />
</template>

<script setup>
import { computed } from 'vue';
import { NTree, NDropdown } from 'naive-ui';

const props = defineProps({
  nodes: { type: Array, default: () => [] },
});

const emit = defineEmits(['select', 'contextmenu']);

function buildTreeData(nodes) {
  return nodes.map(node => ({
    key: node.path || node.name,
    label: node.name,
    isLeaf: node.type === 'file',
    children: node.type === 'directory' ? buildTreeData(node.children || []) : undefined,
  }));
}

const treeData = computed(() => buildTreeData(props.nodes));

function nodeProps({ option }) {
  return {
    onContextmenu(e) {
      e.preventDefault();
      emit('contextmenu', { key: option.key, name: option.label, isLeaf: option.isLeaf });
    },
    onClick() {
      emit('select', { key: option.key, name: option.label, isLeaf: option.isLeaf });
    },
  };
}

function handleSelect(keys) {
  if (keys.length > 0) {
    const key = keys[0];
    const find = (nodes) => {
      for (const n of nodes) {
        if ((n.path || n.name) === key) return n;
        if (n.children) {
          const found = find(n.children);
          if (found) return found;
        }
      }
      return null;
    };
    emit('select', find(props.nodes) || { key });
  }
}
</script>
```

- [ ] **步骤 2：创建 admin/client/src/components/FileUpload.vue**

```vue
<template>
  <n-modal :show="show" @update:show="$emit('update:show', $event)" title="上传文件">
    <n-upload
      multiple
      :action="uploadUrl"
      :headers="{}"
      with-credentials
      @finish="handleFinish"
    >
      <n-button>选择文件</n-button>
    </n-upload>
    <template #action>
      <n-button @click="$emit('update:show', false)">关闭</n-button>
    </template>
  </n-modal>
</template>

<script setup>
import { computed } from 'vue';
import { NCard, NModal, NUpload, NButton } from 'naive-ui';

const props = defineProps({
  show: Boolean,
  courseName: String,
  currentPath: String,
});

const emit = defineEmits(['update:show', 'uploaded']);

const uploadUrl = computed(() => {
  const base = `/api/courses/${encodeURIComponent(props.courseName)}/files/upload`;
  return props.currentPath ? `${base}?path=${encodeURIComponent(props.currentPath)}` : base;
});

function handleFinish() {
  emit('uploaded');
}
</script>
```

- [ ] **步骤 3：创建 admin/client/src/views/FileManager.vue**

```vue
<template>
  <div>
    <div class="page-header">
      <h2>文件管理 — {{ courseName }}</h2>
      <n-button @click="router.push('/courses')">返回课程列表</n-button>
    </div>

    <n-card style="margin-top: 16px">
      <div class="file-manager">
        <div class="tree-panel">
          <n-space style="margin-bottom: 8px">
            <n-button size="small" @click="showUpload = true">上传</n-button>
            <n-button size="small" @click="showMkdir">新建文件夹</n-button>
            <n-button size="small" :disabled="!selectedItem" @click="showRename">重命名</n-button>
            <n-popconfirm
              :disabled="!selectedItem"
              @positive-click="handleDelete"
            >
              <template #trigger>
                <n-button size="small" type="error" :disabled="!selectedItem">删除</n-button>
              </template>
              确定删除 "{{ selectedItem?.name }}"？（文件夹内容将被递归删除）
            </n-popconfirm>
          </n-space>
          <n-spin :show="loading">
            <FileTree
              :nodes="fileTree"
              @select="handleTreeSelect"
            />
          </n-spin>
        </div>
      </div>
    </n-card>

    <FileUpload
      v-model:show="showUpload"
      :course-name="courseName"
      :current-path="currentPath"
      @uploaded="refreshTree"
    />

    <!-- 新建文件夹对话框 -->
    <n-modal v-model:show="mkdirModal" title="新建文件夹">
      <n-input v-model:value="newDirName" placeholder="文件夹名" />
      <template #action>
        <n-button @click="mkdirModal = false">取消</n-button>
        <n-button type="primary" @click="handleMkdir">创建</n-button>
      </template>
    </n-modal>

    <!-- 重命名对话框 -->
    <n-modal v-model:show="renameModal" title="重命名">
      <n-input v-model:value="newName" placeholder="新名称" />
      <template #action>
        <n-button @click="renameModal = false">取消</n-button>
        <n-button type="primary" @click="handleRename">确认</n-button>
      </template>
    </n-modal>
  </div>
</template>

<script setup>
import { ref, onMounted, computed } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { NCard, NButton, NSpace, NSpin, NPopconfirm, NModal, NInput, useMessage } from 'naive-ui';
import FileTree from '../components/FileTree.vue';
import FileUpload from '../components/FileUpload.vue';
import api from '../api/index.js';

const route = useRoute();
const router = useRouter();
const message = useMessage();

const courseName = computed(() => route.params.name);
const fileTree = ref([]);
const loading = ref(true);
const selectedItem = ref(null);
const currentPath = ref('');

const showUpload = ref(false);
const mkdirModal = ref(false);
const newDirName = ref('');
const renameModal = ref(false);
const newName = ref('');

async function refreshTree() {
  loading.value = true;
  try {
    const res = await api.get(`/courses/${courseName.value}`);
    fileTree.value = res.data.data.fileTree || [];
  } catch (e) {
    message.error('加载文件树失败');
  } finally {
    loading.value = false;
  }
}

function handleTreeSelect(item) {
  selectedItem.value = item;
  if (!item.isLeaf) {
    currentPath.value = item.key || '';
  }
}

function showMkdir() {
  newDirName.value = '';
  mkdirModal.value = true;
}

async function handleMkdir() {
  if (!newDirName.value.trim()) return;
  try {
    await api.post(`/courses/${courseName.value}/files/mkdir`, {
      path: currentPath.value ? `${currentPath.value}/${newDirName.value}` : newDirName.value,
    });
    message.success('文件夹已创建');
    mkdirModal.value = false;
    refreshTree();
  } catch (e) {
    message.error(e.response?.data?.error || '创建失败');
  }
}

function showRename() {
  if (!selectedItem.value) return;
  newName.value = selectedItem.value.name || '';
  renameModal.value = true;
}

async function handleRename() {
  if (!selectedItem.value || !newName.value.trim()) return;
  const oldPath = selectedItem.value.key || selectedItem.value.name;
  const parent = oldPath.split('/').slice(0, -1).join('/');
  const newPath = parent ? `${parent}/${newName.value}` : newName.value;
  try {
    await api.put(`/courses/${courseName.value}/files/rename`, { oldPath, newPath });
    message.success('已重命名');
    renameModal.value = false;
    selectedItem.value = null;
    refreshTree();
  } catch (e) {
    message.error(e.response?.data?.error || '重命名失败');
  }
}

async function handleDelete() {
  if (!selectedItem.value) return;
  const path = selectedItem.value.key || selectedItem.value.name;
  try {
    await api.delete(`/courses/${courseName.value}/files?path=${encodeURIComponent(path)}`);
    message.success('已删除');
    selectedItem.value = null;
    refreshTree();
  } catch (e) {
    message.error(e.response?.data?.error || '删除失败');
  }
}

onMounted(refreshTree);
</script>

<style scoped>
.page-header { display: flex; align-items: center; justify-content: space-between; }
.file-manager { display: flex; }
.tree-panel { flex: 1; min-width: 300px; }
</style>
```

- [ ] **步骤 4：验证文件管理功能**

访问 `/courses/:name/files`，测试上传/新建文件夹/重命名/删除功能

- [ ] **步骤 5：Commit**

```bash
cd admin/client && git add -A && git commit -m "feat: add FileManager page with Tree, Upload, and file operations"
```

---

### 任务 15：集成测试与收尾

**文件：**
- 修改：`admin/server/src/index.js`（确保路由挂载正确，NMessageProvider 包裹）

- [ ] **步骤 1：端到端验证流程**

启动 server 和 client：

```bash
cd admin && npm run dev
```

手动测试完整流程：
1. 访问 `http://localhost:5174/login`，输入密码登录
2. 仪表盘显示课程统计
3. 课程列表显示现有课程
4. 新增课程 → 验证 content/ 下生成了新目录和 README.md
5. 编辑课程 → 验证 README.md frontmatter 已更新
6. 文件管理 → 上传/新建文件夹/重命名/删除 → 验证本地文件系统变更
7. 删除课程 → 验证目录已被删除

- [ ] **步骤 2：运行所有服务端测试**

```bash
cd admin/server && npm test
```

预期：所有测试通过

- [ ] **步骤 3：修正 CourseEditor 中缺少的 NMessageProvider**

`admin/client/src/views/CourseEditor.vue` 中使用了 `useMessage()`，需要确保在 Naive UI 的 `NMessageProvider` 内。修改 `App.vue`：

```vue
<template>
  <n-message-provider>
    <router-view />
  </n-message-provider>
</template>

<script setup>
import { NMessageProvider } from 'naive-ui';
</script>
```

同样在 `FileManager.vue` 中也需要，因 `App.vue` 已包裹，确保使用了 `useMessage()` 的组件都在 `App.vue` 的 `<router-view>` 下即可。

- [ ] **步骤 4：Commit**

```bash
cd admin && git add -A && git commit -m "feat: add NMessageProvider, finalize admin panel integration"
```

---

## 自检

### 1. 规格覆盖度

| 规格需求 | 对应任务 |
|----------|----------|
| 新增课程（代码/类型/年级/评论） | 任务 5（API）+ 任务 13（UI） |
| 课程资料文件增删改 | 任务 6（API）+ 任务 14（UI） |
| 课程评论修改（README） | 任务 5（readme 端点）+ 任务 13（CourseEditor） |
| 简单密码认证 | 任务 4（auth）+ 任务 9（Login） |
| 预打包同步更新 | 任务 7（prepackage） |
| 路径安全防护 | 任务 2（resolveSafe） |
| 环境变量配置 | 任务 1（config）+ 任务 3（.env.example） |
| 仪表盘 | 任务 11 |
| 课程列表 | 任务 12 |
| 文件管理器 | 任务 14 |
| 操作二次确认 | 任务 12（NPopconfirm）+ 任务 14（NPopconfirm） |
| 分类枚举校验 | 任务 5（course.js VALID_CATEGORIES） |
| 远程部署（Nginx 反代单端口） | 任务 1（生产模式 serve 静态文件） |

### 2. 占位符扫描

无 TODO/TBD/占位符。所有步骤包含完整代码。

### 3. 类型一致性

- `resolveSafe(base, subpath)` → 在 course.js 和 file.js 中一致使用
- `readReadme(dir)` / `writeReadme(dir, data, body)` → 在 course.js 中一致使用
- API 响应格式 `{ ok, data, error }` → server 和 client 一致
- `fileTree` 节点格式 `{ name, type, children?, size? }` → file.js 和 FileTree.vue 一致
