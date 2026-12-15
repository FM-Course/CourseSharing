# 强制更新站点功能

## 需求

在 Admin 面板顶部栏"更新站点"按钮旁边，新增一个"强制更新"按钮，附带 Tooltip 悬浮提示，提醒用户仅在特定场景下使用。

## 动机

当前"更新站点"按钮通过比对文件 hash（manifest.json + pages）来决定是否执行更新，hash 无变化时跳过。但某些场景下（如构建缓存异常、前端显示异常），即使 hash 无变化也需要完整重新构建。强制更新跳过 hash 检查，始终执行完整流程。

## 设计

### UI 交互

- **位置**：顶部栏"更新站点"按钮右侧
- **按钮样式**：`n-button` 的 `warning` 类型（橙色/黄色），区别于普通更新的 `text` 类型
- **Tooltip**：使用 `n-tooltip` 包裹按钮，悬浮时显示："仅在前端页面与 Admin 面板显示不一致时使用此功能"
- **加载状态**：独立的 `forceUpdating` ref，与普通更新按钮的 `updating` 互不干扰
- **完成反馈**：成功/失败使用同样的 `message` 提示

### 前端变更

**`admin/client/src/components/AppLayout.vue`**

模板：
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

脚本新增：
```js
const forceUpdating = ref(false);

async function handleForceUpdate() {
  forceUpdating.value = true;
  try {
    const res = await api.post('/update', { force: true });
    // 强制更新始终执行，必定 changed: true
    message.success(res.data.message || '站点强制更新完成');
  } catch (e) {
    message.error(e.response?.data?.error || '强制更新失败');
  } finally {
    forceUpdating.value = false;
  }
}
```

导入新增：`NTooltip` 从 naive-ui。

### 后端变更

**`admin/server/src/routes/update.js`**

```js
updateRoutes.post('/', async (req, res) => {
  try {
    const { force } = req.body;
    const result = await runUpdate({ force });
    // ...
  }
});
```

**`admin/server/src/services/update.js`**

`runUpdate()` 签名改为 `runUpdate({ force = false } = {})`。

当 `force: true` 时，跳过 hash 比对逻辑（line 74-82），直接进入 prepackage → deploy 流程。

失败回滚：如果强制更新执行失败（如构建错误），通过 catch 捕获并返回错误响应，不做额外处理。

### 影响范围

| 文件 | 变更类型 |
|------|----------|
| `admin/client/src/components/AppLayout.vue` | 模板 +1 按钮（含 tooltip），脚本 +1 handler +1 ref，导入 +1 |
| `admin/server/src/routes/update.js` | 读取 `req.body.force`，传递给 `runUpdate` |
| `admin/server/src/services/update.js` | `runUpdate` 接受 `{ force }` 参数，force 模式跳过 hash 检查 |

### 非目标

- 不修改 `GET /api/update/status` 端点
- 不添加更新历史记录
- 不添加强制更新的独立日志
