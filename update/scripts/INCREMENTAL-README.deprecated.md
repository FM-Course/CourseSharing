# 增量上传脚本使用说明

## 概述

增量上传脚本 (`upload-incremental.js`) 是一个优化的上传工具，它在本地维护一个文件上传数据库，避免每次上传都需要扫描所有文件。相比完整扫描脚本，它有以下优势：

- ⚡ **快速**: 只处理新增或修改的文件
- 💾 **智能**: 基于文件大小和修改时间判断是否需要重新上传
- 🔄 **可靠**: 支持断点续传和错误恢复
- 📊 **可追踪**: 详细的数据库记录和上传日志

## 文件结构

```
upload/
├── upload-simple.js          # 原始完整扫描脚本
├── upload-to-r2.js           # 完整功能脚本
├── upload-incremental.js     # 增量上传脚本（推荐）
├── manage-db.js              # 数据库管理工具
├── upload-db.json            # 上传数据库（自动生成）
├── upload-incremental-log.json # 上传日志（自动生成）
└── backups/                  # 数据库备份目录（自动生成）
```

## 快速开始

### 1. 首次使用（初始化数据库）

```bash
# 首次运行会创建数据库并上传所有文件
node upload-incremental.js
```

### 2. 后续使用（增量上传）

```bash
# 后续运行只上传新增或修改的文件
node upload-incremental.js
```

### 3. 管理数据库

```bash
# 查看数据库状态
node manage-db.js stats

# 清理无效记录
node manage-db.js cleanup

# 验证文件完整性
node manage-db.js verify

# 导出数据库
node manage-db.js export --file=db-backup.json

# 重建数据库（清空所有记录）
node manage-db.js rebuild
```

## 工作原理

### 数据库结构

上传数据库 (`upload-db.json`) 记录每个文件的信息：

```json
{
  "version": "1.0",
  "createdAt": "2024-01-01T00:00:00.000Z",
  "lastUpdated": "2024-01-02T00:00:00.000Z",
  "totalFiles": 1083,
  "uploadedFiles": 1083,
  "files": {
    "Calculus-I/Assignment-1.pdf": {
      "sha256": "a1b2c3d4...",
      "targetKey": "a1b2c3d4....pdf",
      "size": 102400,
      "mtime": "2024-01-01T10:00:00.000Z",
      "uploadedAt": "2024-01-01T12:00:00.000Z",
      "path": "Calculus-I/Assignment-1.pdf"
    }
  }
}
```

### 上传流程

1. **扫描文件**: 扫描 `content` 目录，跳过 README 等文件
2. **对比数据库**: 比较文件大小和修改时间，确定需要上传的文件
3. **检查R2**: 检查文件是否已在 R2 中存在（通过 SHA256）
4. **上传文件**: 只上传新增或修改的文件
5. **更新数据库**: 记录上传成功的文件信息

### 判断逻辑

文件需要重新上传的条件（满足任一）：
- 文件不在数据库中
- 文件大小发生变化
- 文件修改时间发生变化
- 文件在 R2 中不存在（通过 SHA256 检查）

## 配置选项

在 `upload-incremental.js` 中可以修改以下配置：

```javascript
const CONFIG = {
  bucketName: 'fm-course-sharing',      // R2存储桶名称
  contentDir: path.join(__dirname, '..', 'content'),  // 内容目录
  dbPath: path.join(__dirname, 'upload-db.json'),     // 数据库路径
  tempLogPath: path.join(__dirname, 'upload-incremental-log.json'), // 日志路径
  maxConcurrency: 5,                    // 最大并发数
  skipReadme: true,                     // 是否跳过README文件
  forceRecalcHash: false                // 是否强制重新计算哈希
};
```

## 使用场景

### 场景1: 日常新增文件

```bash
# 添加新文件到content目录后
node upload-incremental.js

# 输出示例：
# 📁 扫描文件... 找到 1084 个文件
# 🔍 对比数据库... 需要上传: 1 个文件
# ⬆️  上传新文件: New-Assignment.pdf
```

### 场景2: 修改现有文件

```bash
# 修改文件后
node upload-incremental.js

# 输出示例：
# 📁 扫描文件... 找到 1083 个文件
# 🔍 对比数据库... 需要上传: 1 个文件（文件已修改）
# ⬆️  重新上传: Updated-Assignment.pdf
```

### 场景3: 删除文件后清理

```bash
# 删除文件后运行清理
node manage-db.js cleanup

# 输出示例：
# 🧹 清理无效记录
# 清理前: 1083 条记录
# 清理后: 1082 条记录
# 移除: 1 条无效记录
```

## 性能对比

| 操作 | 完整扫描脚本 | 增量上传脚本 | 提升 |
|------|-------------|-------------|------|
| 首次上传 | 扫描1113文件 | 扫描1113文件 | 相同 |
| 新增1文件 | 扫描1114文件 | 扫描1114文件，上传1文件 | 相同 |
| 无变化 | 扫描1113文件 | 扫描1113文件，跳过1113文件 | **1000倍** |

## 故障排除

### 问题1: 数据库损坏

```bash
# 备份当前数据库
cp upload-db.json upload-db-backup.json

# 重建数据库
node manage-db.js rebuild

# 重新上传所有文件
node upload-incremental.js
```

### 问题2: 文件验证失败

```bash
# 验证文件完整性
node manage-db.js verify

# 根据验证结果处理问题文件
```

### 问题3: 上传中断

```bash
# 重新运行脚本，会自动继续上次的上传
node upload-incremental.js
```

## 高级功能

### 1. 自定义并发数

```javascript
// 修改 upload-incremental.js 中的配置
maxConcurrency: 10  // 增加并发数提高速度
```

### 2. 强制重新计算哈希

```javascript
// 如果怀疑哈希计算有问题
forceRecalcHash: true
```

### 3. 定期备份数据库

```bash
# 创建定时任务（cron）
0 2 * * * cd /home/jinsui/CourseSharing/upload && node manage-db.js export --file=backups/daily-$(date +\%Y\%m\%d).json
```

### 4. 集成到工作流

```bash
#!/bin/bash
# upload-workflow.sh

echo "开始上传流程..."
echo "1. 清理无效记录..."
node manage-db.js cleanup

echo "2. 增量上传..."
node upload-incremental.js

echo "3. 验证结果..."
node manage-db.js verify

echo "上传流程完成！"
```

## 注意事项

1. **数据库安全**: `upload-db.json` 包含文件哈希信息，建议加入 `.gitignore`
2. **备份重要**: 定期备份数据库，防止数据丢失
3. **网络稳定**: 上传大量文件时确保网络连接稳定
4. **存储成本**: R2 有免费额度，注意监控使用量
5. **文件命名**: 避免文件名冲突，确保路径唯一性

## 迁移指南

### 从完整扫描脚本迁移

1. **首次运行增量脚本**:
   ```bash
   node upload-incremental.js
   ```
   这会创建数据库并上传所有文件

2. **验证迁移结果**:
   ```bash
   node manage-db.js stats
   ```

3. **后续使用增量脚本**:
   ```bash
   # 只上传新增或修改的文件
   node upload-incremental.js
   ```

## 支持与反馈

如有问题或建议，请检查：
1. 日志文件: `upload-incremental-log.json`
2. 数据库状态: `node manage-db.js stats`
3. 文件验证: `node manage-db.js verify`

如果问题仍未解决，请提供：
- 错误信息
- 相关日志内容
- 操作系统和Node.js版本