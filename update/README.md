# Update 文件夹说明

本目录包含内容扫描、预打包与本地开发脚本，所有命令均从项目根目录调用。

## 文件夹结构

```
update/
└── scripts/
    ├── update-frontend-info.js    # 扫描 content/，生成拆分后的构建状态
    ├── prepackage-folders.js      # 预打包课程级与一级子目录 ZIP（系统 zip 命令）
    └── dev-all.sh                 # 一键启动前端 + 下载服务器 + 管理后台（根目录 npm run dev）
```

> 注意：`update/` 目录下没有 `package.json`，所有脚本请从项目根目录通过 `npm run ...` 或 `node update/scripts/...` 调用。

## 使用流程

### 1. 生成构建状态

```bash
# 根目录执行
npm run content:scan
# 等价于
node update/scripts/update-frontend-info.js

# 指定 content 目录
node update/scripts/update-frontend-info.js --content_dir ./content

# 指定 build-data 目录
node update/scripts/update-frontend-info.js --data-dir ./build-data
```

输出（不进入 git）：

- `build-data/state/index.json`：课程索引与当前内容版本
- `build-data/state/courses/*.json`：单课程文件树，含文件 hash
- `build-data/state/prepacked.json`：预打包状态（不存在时初始化空结构）

### 2. 预打包 ZIP

```bash
npm run content:prepackage
# 等价于 node update/scripts/prepackage-folders.js
```

- 读取 `build-data/state/index.json` 与 `build-data/state/courses/*.json`（可用 `BUILD_DATA_DIR` 覆盖）
- 使用系统 `zip` 命令生成 `prepacked/<Course>.zip` 和 `prepacked/<Course>/<Sub>.zip`
- 按文件指纹判断是否需要重建，并更新 `build-data/state/prepacked.json`

### 3. 重新生成前端页面并构建

```bash
cd frontend && npm run deploy
```

### 4. 部署到生产服务器

```bash
# 项目根目录
bash deploy.sh content   # 在服务器上扫描/预打包服务器 content/ 并重建前端页面
bash deploy.sh frontend  # 同步前端源码并在服务器上基于服务器内容构建
bash deploy.sh           # 部署全部组件
```

也可以通过管理后台的「更新站点」按钮触发相同流程（`content:scan` → 变化检测 → `content:prepackage` → `frontend` 的 `npm run deploy`）。
