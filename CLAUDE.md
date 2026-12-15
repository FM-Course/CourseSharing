# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

CourseSharing is a course material sharing platform for BNBU-FM students, deployed on a local server with Nginx as the front proxy:
- **Frontend**: VitePress + Vue 3 static site (served by Nginx)
- **Download Server**: Node.js HTTP server — direct filesystem reads, dynamic ZIP creation with `fflate`
- **Admin Panel**: Vue 3 + Naive UI SPA + Express.js API backend for course/content management
- **Content**: `content/` directory with course materials; `prepacked/` with pre-built ZIPs for fast downloads

## Project Structure

```
CourseSharing/
├── content/              # Course materials (each course has its own directory with a README.md)
├── prepacked/            # Pre-built ZIP files for course and first-level subfolder downloads
├── frontend/             # VitePress static site
├── server/               # Local download server (port 8787)
├── admin/                # Admin panel — Vue 3 client + Express.js server (port 3001)
├── update/               # Content scanning/prepacking scripts (R2 scripts deprecated)
├── deploy.sh             # One-command deploy (SSH + rsync + PM2)
├── nginx.conf            # Nginx reverse proxy configuration
├── COMMANDS.md           # Detailed command reference (authoritative for npm scripts)
└── package.json          # Root orchestration scripts
```

## Common Commands

### Root Directory
| Command | Description |
|---------|-------------|
| `npm run dev` | Start frontend (5173) + download server (8787) |
| `npm run dev:frontend` | Start VitePress dev server only |
| `npm run dev:server` | Start download server only |
| `npm run content:scan` | Scan `content/`, generate split state under `build-data/state/` (`index.json`, `courses/*.json`, `prepacked.json`) |
| `npm run content:scan:manifest-only` | Only generate `update/data/manifest.json` (for change detection) |
| `npm run content:prepackage` | Regenerate all prepacked ZIPs into `prepacked/` (requires system `zip`) |
| `npm run content:upload:prepacked` | Legacy R2 upload script (deprecated, kept for reference) |
| `bash deploy.sh [frontend\|server\|admin\|content\|nginx\|all]` | Deploy components to the production server |

### Frontend (`frontend/`)
| Command | Description |
|---------|-------------|
| `npm run dev` | Generate course pages + start VitePress dev server |
| `npm run build` | Build production static site to `docs/.vitepress/dist/` |
| `npm run generate` | Generate course pages from manifest |
| `npm run deploy` | Generate + build |

### Download Server (`server/`)
| Command | Description |
|---------|-------------|
| `npm run dev` / `npm start` | Start download server on port 8787 |

### Admin (`admin/`)
| Command | Description |
|---------|-------------|
| `npm run dev` | Start server (3001) + client (5174) concurrently |
| `npm run build` | Build client to `client/dist/` |
| `npm start` | Production: server serves built client + API |
| `cd server && npm test` | Run all API integration tests (vitest + supertest) |
| `cd server && npm run test:watch` | Watch mode |
| `npx vitest path/to/test.test.js` | Single test file |

## Architecture

### Request Flow (Production)

```
Browser → Nginx (:80)
  ├── /                  → Static files from frontend/docs/.vitepress/dist/
  ├── /file/*, /folder/* → proxy_pass download_server (:8787)
  ├── /log/*             → proxy_pass download_server (:8787)
  ├── /admin/            → Static files from admin/client/dist/ (Nginx alias)
  ├── /admin/api/*       → proxy_pass admin_server (:3001)/api/
  └── /health            → proxy_pass download_server (:8787)
```

### Download Server (`server/download-server.js`)

A standalone Node.js HTTP server (no Express, no Cloudflare dependencies):
- `GET /file/<CourseName>/path/to/file` — serves a single file from `content/`
- `GET /folder/<CourseName>` — serves prepacked course-level ZIP from `prepacked/`
- `GET /folder/<CourseName>/Subfolder` — serves prepacked first-level subfolder ZIP
- `GET /folder/<CourseName>/.../Deeper` — dynamically creates ZIP (store-only) for deeper paths
- `POST /log/pageview` — page view logging (frontend tracker, writes `server/logs/access.log`)
- `HEAD /file/<path>` — file metadata
- `GET /health` — health check with directory paths and timestamp
- CORS enabled, `Content-Disposition: attachment` for all file/folder responses
- Logs all downloads to `server/logs/download.log`

### Admin Panel (`admin/`)

```
admin/
├── client/                # Vue 3 + Vite SPA
│   └── src/
│       ├── api/index.js   # axios instance, baseURL=/admin/api, 401 auto-redirect
│       ├── stores/auth.js # Pinia auth state, session check
│       ├── router/        # Login guard
│       ├── components/    # AppLayout, CourseForm, FileTree, FileUpload
│       └── views/         # Dashboard, CourseList, CourseEditor, FileManager, Login, PageEditor, PageList
├── server/                # Express.js API
│   ├── src/
│   │   ├── index.js       # Express config, session (SQLite), route mounting, SPA fallback
│   │   ├── config.js      # .env config (port, password, paths, upload limits)
│   │   ├── routes/        # auth, courses, files, pages, update
│   │   ├── services/      # Business logic — filesystem ops on content/, frontend/, prepacked/
│   │   ├── middleware/     # requireAuth, errorHandler
│   │   └── utils/path.js  # resolveSafe — path traversal protection
│   └── tests/             # vitest + supertest integration tests
```

### Frontend (`frontend/`)

- **`docs/.vitepress/config.js`**: Nav, sidebar (auto-generated from manifest.json by category/rank)
- **`docs/.vitepress/theme/components/FileTree.vue`**: Recursive file tree with folder-first sorting, collapse/expand, streaming download with progress, ZIP folder downloads
- **`docs/.vitepress/theme/tracker.js`**: Reports page views to `POST /log/pageview`
- **`scripts/generate-structure.js`**: Generates course pages, `courses/index.md`, and `courses/categories.md` from manifest.json

## Data Flow

### Course Metadata

Course metadata is stored in `content/<CourseName>/README.md` as YAML frontmatter:
```yaml
---
title: 课程名称
code: COURSE101
category: MR
rank: 1.3.2
---
```

### Rank Format

`<大类序号>.<年级>.<序号>` — sorted by: MR=1 > ME=2 > FE=3 > GE=4 > UC=5 > Other=6

### Content Update Pipeline

```
content/ changes → content:scan → build-data/state/index.json + courses/*.json + prepacked.json
                  → content:prepackage → prepacked/*.zip
                  → frontend/deploy (generate + build) → static site
                  → bash deploy.sh (sync code to server, build frontend from server content)
```

Two ways to trigger it:
- **Admin panel**: `POST /api/update` (optional `force: true`) runs `content:scan` → change detection (manifest + edited pages) → `content:prepackage` → `frontend` `npm run deploy` serially with an in-process lock.
- **Manual / production**: deploy syncs code to the server; course content, state, and frontend pages are built on the server from the server's own `content/` via `bash deploy.sh frontend` or `bash deploy.sh content`.

Legacy Cloudflare R2/Worker scripts in `update/scripts/` (`upload-*.js`, `manage-db.js`, `update-all.sh/.py`) are deprecated and no longer used.

### Category Constants

`MR` / `ME` / `FE` / `GE` / `UC` / `Other` — case-sensitive. "Other" is normalized to "other" in some internal paths.

## Key Technical Notes

1. **Path Safety**: All filesystem operations in admin server must use `resolveSafe(base, subpath)` to prevent directory traversal. Filenames containing `..`, `/`, `\` are rejected.
2. **Folder Sorting**: Folders always appear before files, sorted alphabetically at all nesting levels (FileTree.vue, download server)
3. **Prepacked ZIPs**: Course-level and first-level subfolder ZIPs are pre-built. Deeper paths are dynamically zipped with store-only compression (`level: 0`).
4. **ZIP Downloads**: Uses `fflate` for in-memory ZIP creation. Prepacked ZIPs are served directly via `fs.createReadStream` for zero-copy streaming.
5. **Admin Auth**: Password-based login with express-session + SQLite session store (`admin/server/sessions.db`). 401 responses trigger auto-redirect to `/login` on the client.
6. **Admin Static Serving**: Nginx serves `admin/client/dist/` at `/admin/` with SPA fallback (`try_files ... /admin/index.html`); the Express server only handles `/admin/api/*` and its own `/health`.
7. **Stats**: `GET /api/stats/daily?days=30` reads `server/logs/download.log` and `server/logs/access.log` for the admin dashboard charts.

