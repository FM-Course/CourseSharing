# 管理后台内容更新触发机制 — 实现计划

> **面向 AI 代理的工作者：** 必需子技能：使用 superpowers:subagent-driven-development（推荐）或 superpowers:executing-plans 逐任务实现此计划。步骤使用复选框（`- [ ]`）语法来跟踪进度。

**目标：** 管理后台新增"更新站点"按钮，退出登录时自动触发更新；后端编排 manifest 扫描 → 预打包 → 前端构建流水线，并智能跳过无变化更新。

**架构：** 新增 `update.js` 服务用 child_process 串行执行三条 npm scripts，通过 MD5 hash 对比跳过无变化场景。新增 `/api/update` 路由（需登录），前端 AppLayout 新增按钮并在退出登录时调用。

**技术栈：** Express、Node.js child_process、crypto (MD5)、Vue 3 + Naive UI、axios

---

## 文件清单

| 文件 | 操作 | 职责 |
|------|------|------|
| `admin/server/src/services/update.js` | 创建 | 更新编排：hash 对比、异步执行 npm scripts、状态管理 |
| `admin/server/src/routes/update.js` | 创建 | POST /api/update 和 GET /api/update/status 路由（需登录） |
| `admin/server/src/index.js` | 修改 | 注册 updateRoutes |
| `admin/client/src/components/AppLayout.vue` | 修改 | 新增"更新站点"按钮，退出登录时触发更新 |

---

### 任务 1：创建更新编排服务

**文件：**
- 创建：`admin/server/src/services/update.js`

- [ ] **步骤 1：编写 update.js 服务**

```javascript
import { exec } from 'child_process';
import fs from 'fs';
import crypto from 'crypto';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '../../../..');
const MANIFEST_PATH = path.join(PROJECT_ROOT, 'frontend/docs/.vitepress/public/manifest.json');

let updateState = {
  running: false,
  lastResult: null,
  lastTime: null,
};

function getManifestHash() {
  if (!fs.existsSync(MANIFEST_PATH)) return null;
  return crypto.createHash('md5').update(fs.readFileSync(MANIFEST_PATH)).digest('hex');
}

function execAsync(cmd, cwd) {
  return new Promise((resolve, reject) => {
    exec(cmd, { cwd, timeout: 5 * 60 * 1000 }, (err, stdout, stderr) => {
      if (err) return reject(new Error(stderr || err.message));
      resolve(stdout);
    });
  });
}

export function getUpdateStatus() {
  return { ...updateState };
}

export async function runUpdate() {
  if (updateState.running) {
    return { running: true };
  }

  updateState.running = true;
  updateState.lastResult = null;

  try {
    const oldHash = getManifestHash();

    await execAsync('npm run content:scan:manifest-only', PROJECT_ROOT);

    const newHash = getManifestHash();
    if (oldHash && oldHash === newHash) {
      updateState.running = false;
      updateState.lastResult = { changed: false, message: '清单文件无变化，已跳过预打包和构建' };
      updateState.lastTime = new Date().toISOString();
      return updateState.lastResult;
    }

    await execAsync('npm run content:prepackage', PROJECT_ROOT);

    await execAsync('npm run build', path.join(PROJECT_ROOT, 'frontend'));

    updateState.running = false;
    updateState.lastResult = { changed: true, message: '站点更新完成' };
    updateState.lastTime = new Date().toISOString();
    return updateState.lastResult;
  } catch (err) {
    updateState.running = false;
    updateState.lastResult = { changed: false, error: err.message };
    updateState.lastTime = new Date().toISOString();
    return updateState.lastResult;
  }
}
```

- [ ] **步骤 2：验证文件语法正确**

```bash
node -e "import('./admin/server/src/services/update.js').then(m => console.log(Object.keys(m)))"
```

预期输出：`[ 'getUpdateStatus', 'runUpdate' ]`

---

### 任务 2：创建更新路由

**文件：**
- 创建：`admin/server/src/routes/update.js`

- [ ] **步骤 1：编写 update.js 路由**

```javascript
import { Router } from 'express';
import { runUpdate, getUpdateStatus } from '../services/update.js';

export const updateRoutes = Router();

updateRoutes.use((req, res, next) => {
  if (!req.session?.authenticated) {
    return res.status(401).json({ ok: false, error: '未登录' });
  }
  next();
});

updateRoutes.post('/', async (req, res) => {
  try {
    const result = await runUpdate();
    if (result.running) {
      return res.status(409).json({ ok: false, error: '更新正在进行中' });
    }
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

updateRoutes.get('/status', (req, res) => {
  res.json({ ok: true, ...getUpdateStatus() });
});
```

- [ ] **步骤 2：验证路由模块可加载**

```bash
node -e "import('./admin/server/src/routes/update.js').then(m => console.log(Object.keys(m)))"
```

预期输出：`[ 'updateRoutes' ]`

---

### 任务 3：注册更新路由到服务入口

**文件：**
- 修改：`admin/server/src/index.js`

- [ ] **步骤 1：在 index.js 中添加 import 和路由注册**

在 `import { fileRoutes } from './routes/files.js';` 之后添加：

```javascript
import { updateRoutes } from './routes/update.js';
```

在 `app.use('/api/courses', fileRoutes);` 之后添加：

```javascript
app.use('/api/update', updateRoutes);
```

- [ ] **步骤 2：验证服务启动正常**

```bash
cd admin/server && timeout 5 node src/index.js 2>&1 || true
```

预期输出：`Admin server running at http://localhost:3001`

- [ ] **步骤 3：验证路由已注册（需先启动服务）**

启动服务后在另一个终端：

```bash
curl -X POST http://localhost:3001/api/update
```

预期：返回 401 `{"ok":false,"error":"未登录"}`（无 session cookie）

```bash
curl http://localhost:3001/api/update/status
```

预期：返回 200 `{"ok":true,"running":false,"lastResult":null,"lastTime":null}`

---

### 任务 4：前端新增更新按钮和退出触发

**文件：**
- 修改：`admin/client/src/components/AppLayout.vue`

- [ ] **步骤 1：修改 AppLayout.vue**

在 `<script setup>` 顶部添加 api 导入：

```javascript
import api from '../api/index.js';
```

在 `handleMenu` 函数之后添加 `handleUpdate` 函数：

```javascript
const updating = ref(false);

async function handleUpdate() {
  updating.value = true;
  try {
    const res = await api.post('/update');
    if (res.data.changed) {
      window.$message?.success(res.data.message || '站点更新完成');
    } else {
      window.$message?.info(res.data.message || '无变化');
    }
  } catch (e) {
    window.$message?.error(e.response?.data?.error || '更新失败');
  } finally {
    updating.value = false;
  }
}
```

修改 `handleLogout` 函数，在退出前触发更新：

```javascript
async function handleLogout() {
  try {
    await api.post('/update');
  } catch (e) {
    // 更新失败不阻止退出
  }
  auth.logout();
}
```

在模板的顶部栏中，退出按钮前添加"更新站点"按钮：

```vue
<n-button text :loading="updating" @click="handleUpdate">更新站点</n-button>
```

- [ ] **步骤 2：构建前端验证**

```bash
cd admin/client && npm run deploy
```

预期：构建成功，无编译错误。

---

### 任务 5：端到端验证

- [ ] **步骤 1：启动完整服务**

```bash
cd admin && npm run dev
```

- [ ] **步骤 2：验证手动触发更新**

1. 登录管理后台
2. 点击顶部栏"更新站点"按钮
3. 观察返回消息（"站点更新完成" 或 "无变化"）

- [ ] **步骤 3：验证退出时自动触发更新**

1. 登录管理后台
2. 点击"退出登录"
3. 确认页面跳转到 `/login`
4. 检查服务日志确认更新被触发

- [ ] **步骤 4：验证无变化跳过逻辑**

1. 不修改任何课程内容，点击"更新站点"
2. 应返回"清单文件无变化，已跳过预打包和构建"

- [ ] **步骤 5：验证有变化完整执行**

1. 通过管理后台上传一个新文件到某课程
2. 点击"更新站点"
3. 应返回"站点更新完成"
4. 检查 `frontend/docs/.vitepress/public/manifest.json` 确认已更新

- [ ] **步骤 6：验证并发防护**

1. 快速连续点击两次"更新站点"
2. 第二次应提示"更新正在进行中"

---

## 自检

**1. 规格覆盖度：**
- 更新流水线三步（scan → prepackage → build）：任务 1 覆盖
- MD5 hash 跳过逻辑：任务 1 覆盖
- POST /api/update 阻塞等待：任务 2 覆盖
- GET /api/update/status：任务 2 覆盖
- 登录鉴权：任务 2 覆盖
- 路由注册：任务 3 覆盖
- "更新站点"按钮：任务 4 覆盖
- 退出登录触发更新：任务 4 覆盖
- 所有错误场景：任务 1 的 catch 覆盖，任务 4 的 catch 覆盖
- 并发防护：任务 5 步骤 6 验证

**2. 占位符扫描：** 无 TODO、待定、占位符。

**3. 类型一致性：**
- `runUpdate()` 返回 `{ changed, message }` 或 `{ changed, error }` 或 `{ running: true }`
- 路由 `res.json({ ok: true, ...result })` 中 result 字段与返回值一致
- 前端 `res.data.changed` / `res.data.message` / `res.data.error` 与后端一致
- updateState 字段命名一致：`running`, `lastResult`, `lastTime`
