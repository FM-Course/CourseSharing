# 管理后台内容更新触发机制 — 设计规格

> **目标**：管理后台修改课程内容后，提供手动和自动两种方式触发站点更新（manifest 生成、预打包、前端构建），并智能跳过无变化的更新。

**技术栈**：Express (Node.js)、Vue 3 + Naive UI、child_process、VitePress 构建

---

## 1. 更新流水线

当前流水线三步（无 Git/R2）：

| 步骤 | 命令 | 说明 |
|------|------|------|
| 1. 扫描 | `npm run content:scan:manifest-only` | 扫描 `content/` 生成 `manifest.json` |
| 2. 预打包 | `npm run content:prepackage` | 为课程和一级子文件夹生成 ZIP |
| 3. 构建 | `cd frontend && npm run deploy` | VitePress 构建静态站点 |

**跳过逻辑**：步骤 1 执行后，对比新旧 manifest 的 MD5 hash。hash 相同则跳过步骤 2 和 3。

### 触发流程

```
用户点击"更新站点" / 退出登录
        ↓
POST /api/update (阻塞等待完成，最多 5 分钟)
        ↓
  1. 备份当前 manifest MD5 hash
  2. npm run content:scan:manifest-only (生成新 manifest)
  3. 对比 hash → 无变化则跳过后续步骤
  4. 有变化 → npm run content:prepackage → npm run build
        ↓
返回 JSON: { changed, message }
```

---

## 2. 后端设计

### 2.1 新增 `admin/server/src/services/update.js`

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
  lastResult: null,   // { changed, message } 或 { changed, error }
  lastTime: null,     // ISO 时间字符串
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
    return { error: '更新正在进行中，请稍后重试', running: true };
  }

  updateState.running = true;
  updateState.lastResult = null;

  try {
    // 1. 备份当前 hash
    const oldHash = getManifestHash();

    // 2. 生成新 manifest
    await execAsync('npm run content:scan:manifest-only', PROJECT_ROOT);

    // 3. 对比
    const newHash = getManifestHash();
    if (oldHash && oldHash === newHash) {
      updateState.running = false;
      updateState.lastResult = { changed: false, message: '清单文件无变化，已跳过预打包和构建' };
      updateState.lastTime = new Date().toISOString();
      return updateState.lastResult;
    }

    // 4. 预打包
    await execAsync('npm run content:prepackage', PROJECT_ROOT);

    // 5. 生成课程页面 + 构建前端
    await execAsync('npm run deploy', path.join(PROJECT_ROOT, 'frontend'));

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

### 2.2 新增 `admin/server/src/routes/update.js`

```javascript
import { Router } from 'express';
import { runUpdate, getUpdateStatus } from '../services/update.js';

export const updateRoutes = Router();

// 需登录
updateRoutes.use((req, res, next) => {
  if (!req.session?.authenticated) {
    return res.status(401).json({ ok: false, error: '未登录' });
  }
  next();
});

// POST 阻塞等待更新完成，直接返回结果（单管理员，无需异步轮询）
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

// 查询当前状态（用于检查是否正在运行）
updateRoutes.get('/status', (req, res) => {
  res.json({ ok: true, ...getUpdateStatus() });
});
```

### 2.3 修改 `admin/server/src/index.js`

在现有路由注册后添加：

```javascript
import { updateRoutes } from './routes/update.js';
app.use('/api/update', updateRoutes);
```

---

## 3. 前端设计

### 3.1 修改 `AppLayout.vue`

顶部栏新增"更新站点"按钮：

```vue
<n-button text @click="handleUpdate">更新站点</n-button>
```

handleUpdate 逻辑：
1. 调用 `POST /api/update`
2. 如果返回 `changed: false`，弹出提示"无变化"
3. 如果返回 `changed: true`，弹出成功提示
4. 如果返回 error，弹出错误提示

退出登录时触发更新：

```javascript
async function handleLogout() {
  // 尝试触发更新
  try {
    await api.post('/update');  // api baseURL 已是 /api，实际请求 POST /api/update
  } catch (e) {
    // 更新失败不阻止退出
  }
  auth.logout();
}
```

### 3.2 修改 `auth.js` store

`logout()` 不需要改动——退出时页面跳转到 `/login`，更新调用在 AppLayout 的 handleLogout 中完成。

---

## 4. 错误处理

| 场景 | 处理 |
|------|------|
| 更新正在进行中 | 返回 409，前端提示"更新正在进行中" |
| scan 失败 | catch 错误，返回 `{ changed: false, error }` |
| prepackage 失败 | catch 错误，返回错误信息 |
| 构建失败 | catch 错误，返回 stderr 内容 |
| 目录不存在 | execAsync 中 stderr 捕获 |
| 超时（5分钟） | execAsync timeout 自动 reject |

---

## 5. 测试要点

- 无文件变化时，只执行 scan，跳过 prepackage 和 build
- 有文件变化时，完整执行三步
- 并发调用 POST /update 时，第二次返回 409
- GET /status 在更新过程中返回 `running: true`
- 退出登录时自动触发更新（不阻塞退出）
- 手动点击按钮触发更新，展示结果
