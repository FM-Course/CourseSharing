# 强制更新站点 实现计划

> **面向 AI 代理的工作者：** 必需子技能：使用 superpowers:subagent-driven-development（推荐）或 superpowers:executing-plans 逐任务实现此计划。步骤使用复选框（`- [ ]`）语法来跟踪进度。

**目标：** 在 Admin 面板顶部栏新增"强制更新"按钮，跳过 hash 检查直接执行完整更新流程。

**架构：** 前端新增 `n-tooltip` + `n-button(warning)` 组件，调用 `POST /api/update` 时携带 `{ force: true }`；后端 `runUpdate` 新增 `force` 参数，跳过 hash 比对直接执行 scan → prepackage → deploy。

**技术栈：** Vue 3 + Naive UI + Express.js

---

### 任务 1：后端 service 支持 force 参数

**文件：**
- 修改：`admin/server/src/services/update.js:58-100`
- 创建：`admin/server/tests/update.test.js`

- [ ] **步骤 1：编写测试文件**

```js
import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import express from 'express';
import session from 'express-session';
import { updateRoutes } from '../src/routes/update.js';

function createApp() {
  const app = express();
  app.use(express.json());
  app.use(session({ secret: 'test-secret', resave: false, saveUninitialized: false }));
  app.use((req, res, next) => {
    req.session.authenticated = true;
    next();
  });
  app.use('/api/update', updateRoutes);
  return app;
}

describe('update routes', () => {
  let app;
  beforeAll(() => { app = createApp(); });

  describe('POST /api/update', () => {
    it('should accept force param and return ok', async () => {
      const res = await request(app)
        .post('/api/update')
        .send({ force: true });
      expect(res.status).toBe(200);
      expect(res.body.ok).toBe(true);
    });

    it('should return 409 when update is already running', async () => {
      const [res1, res2] = await Promise.all([
        request(app).post('/api/update').send({ force: true }),
        request(app).post('/api/update').send({ force: true }),
      ]);
      const conflict = [res1, res2].find(r => r.status === 409);
      expect(conflict).toBeDefined();
      expect(conflict.body.ok).toBe(false);
    });
  });

  describe('GET /api/update/status', () => {
    it('should return update status', async () => {
      const res = await request(app).get('/api/update/status');
      expect(res.status).toBe(200);
      expect(res.body.ok).toBe(true);
      expect(res.body).toHaveProperty('running');
    });
  });
});
```

- [ ] **步骤 2：运行测试确认失败（部分）**

```bash
cd /home/jinsui/CourseSharing/admin/server && npx vitest run tests/update.test.js
```

预期：第一个测试应通过（force 参数被忽略，后端已存在 route）；409 并发测试需确认行为。

- [ ] **步骤 3：修改 `runUpdate` 签名和逻辑**

```js
// 第 58 行，修改函数签名，将 !manifestChanged && !pagesChanged 的条件改为:
// if (!force && oldManifestHash && !manifestChanged && !pagesChanged)
export async function runUpdate({ force = false } = {}) {
  // ... 前面代码不变 ...

    // force 为 true 时跳过 hash 检查，始终执行完整流程
    if (!force && oldManifestHash && !manifestChanged && !pagesChanged) {
      // ... 跳过逻辑不变 ...
    }

    await execAsync('npm run content:prepackage', PROJECT_ROOT);
    // ... 后面代码不变 ...
}
```

- [ ] **步骤 4：运行全部测试确认通过**

```bash
cd /home/jinsui/CourseSharing/admin/server && npx vitest run tests/update.test.js
```

- [ ] **步骤 5：Commit**

```bash
git add admin/server/src/services/update.js admin/server/tests/update.test.js
git commit -m "feat(admin): runUpdate 支持 force 参数，跳过 hash 检查"
```

---

### 任务 2：后端 route 传递 force 参数

**文件：**
- 修改：`admin/server/src/routes/update.js:13-23`

- [ ] **步骤 1：修改 route 读取 req.body.force**

```js
updateRoutes.post('/', async (req, res) => {
  try {
    const { force } = req.body;
    const result = await runUpdate({ force });
    if (result.running) {
      return res.status(409).json({ ok: false, error: '更新正在进行中' });
    }
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});
```

- [ ] **步骤 2：运行测试确认通过**

```bash
cd /home/jinsui/CourseSharing/admin/server && npx vitest run tests/update.test.js
```

- [ ] **步骤 3：Commit**

```bash
git add admin/server/src/routes/update.js
git commit -m "feat(admin): update route 传递 force 参数给 runUpdate"
```

---

### 任务 3：前端添加强制更新按钮 + Tooltip

**文件：**
- 修改：`admin/client/src/components/AppLayout.vue`

- [ ] **步骤 1：模板新增 n-tooltip + n-button**

在第 14 行（现有 `n-button` 之后）插入：

```html
<n-tooltip>
  <template #trigger>
    <n-button text type="warning" :loading="forceUpdating" @click="handleForceUpdate">
      强制更新
    </n-button>
  </template>
  仅在前端页面与 Admin 面板显示不一致时使用此功能
</n-tooltip>
```

- [ ] **步骤 2：导入新增 NTooltip**

在 naive-ui 导入中添加 `NTooltip`：

```js
import { NLayout, NLayoutSider, NLayoutHeader, NLayoutContent, NMenu, NButton, NTooltip, useMessage } from 'naive-ui';
```

- [ ] **步骤 3：脚本新增 forceUpdating ref 和 handleForceUpdate 函数**

```js
const forceUpdating = ref(false);

async function handleForceUpdate() {
  forceUpdating.value = true;
  try {
    const res = await api.post('/update', { force: true });
    message.success(res.data.message || '站点强制更新完成');
  } catch (e) {
    message.error(e.response?.data?.error || '强制更新失败');
  } finally {
    forceUpdating.value = false;
  }
}
```

- [ ] **步骤 4：启动 dev server 验证 UI**

```bash
cd /home/jinsui/CourseSharing/admin && npm run dev
```

验证：
1. 顶部栏出现橙色"强制更新"按钮，位于"更新站点"右侧
2. 鼠标悬浮显示 Tooltip："仅在前端页面与 Admin 面板显示不一致时使用此功能"
3. 点击后按钮显示 loading 状态
4. 更新完成后显示 success message

- [ ] **步骤 5：Commit**

```bash
git add admin/client/src/components/AppLayout.vue
git commit -m "feat(admin): 新增强制更新按钮，附带 Tooltip 使用提示"
```
