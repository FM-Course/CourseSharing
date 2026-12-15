#!/usr/bin/env node

/**
 * 扫描 content/，生成拆分后的构建状态：
 *   build-data/state/index.json         课程索引 + 当前版本
 *   build-data/state/courses/<slug>.json 单课程文件树（含文件 hash）
 *   build-data/state/prepacked.json     预打包状态（不存在时创建空结构）
 *
 * 不再生成单体 build-data/manifest.json。
 */

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..', '..');
const DEFAULT_BUILD_DATA_DIR = path.join(PROJECT_ROOT, 'build-data');
const SCHEMA_VERSION = 2;

function sha256(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function hashFile(filePath) {
  return sha256(fs.readFileSync(filePath));
}

/**
 * 快速内容指纹：只读取路径、大小和 mtime，不读取/哈希文件内容。
 * 用于判断 content/ 是否可能发生变化。
 */
function computeContentMetaFingerprint(contentDir) {
  const entries = [];
  const walk = (dirPath, relativePath = '') => {
    const items = fs.readdirSync(dirPath, { withFileTypes: true })
      .sort((a, b) => a.name.localeCompare(b.name));
    for (const item of items) {
      const fullPath = path.join(dirPath, item.name);
      const relPath = relativePath ? `${relativePath}/${item.name}` : item.name;
      if (item.isDirectory()) {
        entries.push(`d:${relPath}`);
        walk(fullPath, relPath);
      } else if (item.isFile()) {
        const stat = fs.statSync(fullPath);
        entries.push(`f:${relPath}:${stat.size}:${stat.mtimeMs}`);
      }
    }
  };
  walk(contentDir);
  return sha256(entries.join('|'));
}

function ensureDirectoryExists(dirPath) {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

function writeJsonAtomic(filePath, data) {
  ensureDirectoryExists(path.dirname(filePath));
  const tmpPath = `${filePath}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 4));
  fs.renameSync(tmpPath, filePath);
}

function readJson(filePath, fallback = null) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (error) {
    console.warn(`无法读取 JSON: ${filePath}: ${error.message}`);
    return fallback;
  }
}

/**
 * 递归构建目录树节点；文件节点增加 mtimeMs/hash，hash 可复用旧课程状态缓存。
 */
function buildTree(dirPath, cache = {}, baseDir = dirPath) {
  const children = {};
  const items = fs.readdirSync(dirPath, { withFileTypes: true });

  items.sort((a, b) => {
    if (a.isDirectory() && !b.isDirectory()) return -1;
    if (!a.isDirectory() && b.isDirectory()) return 1;
    return a.name.localeCompare(b.name);
  });

  for (const item of items) {
    const fullPath = path.join(dirPath, item.name);

    if (item.isDirectory()) {
      const subChildren = buildTree(fullPath, cache, baseDir);
      const subStats = computeDirStats(subChildren);
      children[item.name] = {
        type: 'folder',
        files: subStats.fileCount,
        totalSize: subStats.totalSize,
        children: subChildren
      };
    } else if (item.isFile()) {
      if (item.name.toLowerCase().includes('readme')) continue;
      const stat = fs.statSync(fullPath);
      const relPath = path.relative(baseDir, fullPath).replace(/\\/g, '/');
      const cached = cache[relPath];
      let hash;
      if (cached && cached.size === stat.size && cached.mtimeMs === stat.mtimeMs && cached.hash) {
        hash = cached.hash;
      } else {
        hash = hashFile(fullPath);
      }
      children[item.name] = {
        type: 'file',
        size: stat.size,
        mtimeMs: stat.mtimeMs,
        hash
      };
    }
  }

  return children;
}

function computeDirStats(children) {
  let fileCount = 0;
  let totalSize = 0;

  for (const [, value] of Object.entries(children)) {
    if (value.type === 'file') {
      fileCount++;
      totalSize += value.size;
    } else if (value.type === 'folder') {
      fileCount += value.files;
      totalSize += value.totalSize;
    }
  }

  return { fileCount, totalSize };
}

/**
 * 剥离 mtimeMs 等不影响内容语义的字段，用于计算稳定的课程 hash。
 */
function stripChildrenForHash(children) {
  const result = {};
  for (const [name, node] of Object.entries(children || {})) {
    if (node.type === 'file') {
      result[name] = { type: 'file', size: node.size, hash: node.hash };
    } else if (node.type === 'folder') {
      result[name] = {
        type: 'folder',
        files: node.files,
        totalSize: node.totalSize,
        children: stripChildrenForHash(node.children)
      };
    }
  }
  return result;
}

function computeCourseHash(course) {
  return sha256(JSON.stringify({
    name: course.name,
    code: course.code,
    category: course.category,
    rank: course.rank,
    comment: course.comment,
    children: stripChildrenForHash(course.children)
  }));
}

function collectFileCache(children, prefix = '', cache = {}) {
  for (const [name, node] of Object.entries(children || {})) {
    const relPath = prefix ? `${prefix}/${name}` : name;
    if (node.type === 'file') {
      cache[relPath] = { size: node.size, mtimeMs: node.mtimeMs, hash: node.hash };
    } else if (node.type === 'folder') {
      collectFileCache(node.children, relPath, cache);
    }
  }
  return cache;
}

function extractCommentAndFrontMatter(content) {
  const lines = content.split('\n');
  let inFrontMatter = false;
  let frontMatterLines = [];
  let commentFound = false;
  const commentLines = [];
  let frontMatter = null;

  for (const line of lines) {
    if (line.trim() === '---') {
      if (!inFrontMatter) {
        inFrontMatter = true;
      } else {
        inFrontMatter = false;
        frontMatter = parseFrontMatter(frontMatterLines.join('\n'));
      }
      continue;
    }

    if (inFrontMatter) {
      frontMatterLines.push(line);
    } else if (line.startsWith('#') && !commentFound) {
      commentFound = true;
      continue;
    } else if (commentFound) {
      commentLines.push(line);
    }
  }

  return {
    comment: commentLines.join('\n').trim(),
    frontMatter
  };
}

function parseFrontMatter(yamlContent) {
  try {
    const frontMatter = {};
    const lines = yamlContent.split('\n');

    for (const line of lines) {
      const trimmedLine = line.trim();
      if (trimmedLine && trimmedLine.includes(':')) {
        const [key, ...valueParts] = trimmedLine.split(':');
        const value = valueParts.join(':').trim();

        let cleanedValue = value;
        if ((value.startsWith('"') && value.endsWith('"')) ||
            (value.startsWith("'") && value.endsWith("'"))) {
          cleanedValue = value.substring(1, value.length - 1);
        }

        frontMatter[key.trim()] = cleanedValue;
      }
    }

    return frontMatter;
  } catch (error) {
    console.warn('解析 Front Matter 失败:', error.message);
    return null;
  }
}

function readCourseMetadata(coursePath, courseName) {
  const readmePath = path.join(coursePath, 'README.md');
  let name = courseName.replace(/-/g, ' ');
  let code = '';
  let category = 'Other';
  let rank = '';
  let comment = '';

  if (fs.existsSync(readmePath)) {
    try {
      const readmeContent = fs.readFileSync(readmePath, 'utf8');
      const { comment: extractedComment, frontMatter } = extractCommentAndFrontMatter(readmeContent);
      if (frontMatter) {
        name = frontMatter.title || name;
        code = frontMatter.code || '';
        category = frontMatter.category || 'Other';
        rank = frontMatter.rank || '';
      }
      comment = extractedComment;
    } catch (error) {
      console.warn(`无法读取 README: ${readmePath}`, error.message);
    }
  }

  return { name, code, category, rank, comment };
}

/**
 * 生成单门课程的当前状态。
 */
function buildCourseRecord(contentDir, courseName, existingCourse) {
  const coursePath = path.join(contentDir, courseName);
  const metadata = readCourseMetadata(coursePath, courseName);
  const cache = collectFileCache(existingCourse?.children || {});
  const children = buildTree(coursePath, cache, coursePath);
  const stats = computeDirStats(children);
  const hash = computeCourseHash({ ...metadata, children });
  const updatedAt = existingCourse?.hash === hash && existingCourse.updatedAt
    ? existingCourse.updatedAt
    : new Date().toISOString();

  return {
    schemaVersion: SCHEMA_VERSION,
    slug: courseName,
    ...metadata,
    files: stats.fileCount,
    totalSize: stats.totalSize,
    hash,
    updatedAt,
    children
  };
}

function readExistingCourses(coursesDir) {
  const courses = {};
  if (!fs.existsSync(coursesDir)) return courses;
  for (const file of fs.readdirSync(coursesDir)) {
    if (!file.endsWith('.json')) continue;
    const course = readJson(path.join(coursesDir, file));
    if (course && course.slug) {
      courses[course.slug] = course;
    } else {
      courses[path.basename(file, '.json')] = course;
    }
  }
  return courses;
}

function main(contentDir, dataDirOption) {
  console.log('开始更新内容构建状态...');

  const dataDir = path.resolve(
    dataDirOption || process.env.BUILD_DATA_DIR || DEFAULT_BUILD_DATA_DIR
  );
  const stateDir = path.join(dataDir, 'state');
  const coursesDir = path.join(stateDir, 'courses');
  const indexPath = path.join(stateDir, 'index.json');
  const prepackedPath = path.join(stateDir, 'prepacked.json');

  ensureDirectoryExists(coursesDir);

  const oldIndex = readJson(indexPath, null);
  const oldCourses = readExistingCourses(coursesDir);
  const oldCourseMetas = oldIndex?.courses || {};
  const contentFingerprint = computeContentMetaFingerprint(contentDir);

  const courseDirs = fs.readdirSync(contentDir, { withFileTypes: true })
    .filter(d => d.isDirectory())
    .map(d => d.name)
    .sort((a, b) => a.localeCompare(b));

  const newCourses = {};
  const changedSlugs = [];

  for (const courseName of courseDirs) {
    const record = buildCourseRecord(contentDir, courseName, oldCourses[courseName]);
    newCourses[courseName] = record;
    if (!oldCourses[courseName] || oldCourses[courseName].hash !== record.hash) {
      changedSlugs.push(courseName);
    }
  }

  const removedSlugs = Object.keys(oldCourses).filter(slug => !newCourses[slug]);

  // 写入有变化的课程文件
  for (const slug of changedSlugs) {
    writeJsonAtomic(path.join(coursesDir, `${slug}.json`), newCourses[slug]);
  }
  for (const slug of removedSlugs) {
    const stalePath = path.join(coursesDir, `${slug}.json`);
    if (fs.existsSync(stalePath)) fs.unlinkSync(stalePath);
  }

  let totalFiles = 0;
  let totalSize = 0;
  const indexCourses = {};

  for (const [slug, course] of Object.entries(newCourses)) {
    totalFiles += course.files;
    totalSize += course.totalSize;
    const oldMeta = oldCourseMetas[slug] || {};
    indexCourses[slug] = {
      name: course.name,
      code: course.code,
      category: course.category,
      rank: course.rank,
      comment: course.comment,
      files: course.files,
      totalSize: course.totalSize,
      hash: course.hash,
      updatedAt: course.updatedAt,
      lastChangeId: oldMeta.lastChangeId || null,
      dataFile: `courses/${slug}.json`
    };
  }

  const hasAnyChange = !oldIndex || changedSlugs.length > 0 || removedSlugs.length > 0;
  const contentVersion = oldIndex
    ? (hasAnyChange ? (oldIndex.contentVersion || 0) + 1 : (oldIndex.contentVersion || 1))
    : 1;

  const index = {
    schemaVersion: SCHEMA_VERSION,
    contentVersion,
    contentFingerprint,
    generatedAt: hasAnyChange ? new Date().toISOString() : (oldIndex?.generatedAt || new Date().toISOString()),
    lastChangeId: oldIndex?.lastChangeId || null,
    totalFiles,
    totalSize,
    courses: indexCourses
  };

  const indexNeedsWrite = hasAnyChange || !fs.existsSync(indexPath) || oldIndex?.contentFingerprint !== contentFingerprint;
  if (indexNeedsWrite) {
    writeJsonAtomic(indexPath, index);
  }

  if (!fs.existsSync(prepackedPath)) {
    writeJsonAtomic(prepackedPath, {
      schemaVersion: SCHEMA_VERSION,
      generatedAt: new Date().toISOString(),
      items: {}
    });
  }

  if (hasAnyChange) {
    console.log(`已更新构建状态: ${indexPath}`);
    if (changedSlugs.length > 0) {
      console.log(`- 变化课程 (${changedSlugs.length}): ${changedSlugs.join(', ')}`);
    }
    if (removedSlugs.length > 0) {
      console.log(`- 删除课程 (${removedSlugs.length}): ${removedSlugs.join(', ')}`);
    }
  } else {
    console.log('内容未发生变化，跳过更新 state JSON');
  }

  const categoryCounts = {};
  for (const course of Object.values(newCourses)) {
    const cat = course.category || 'Other';
    categoryCounts[cat] = (categoryCounts[cat] || 0) + 1;
  }

  console.log('\n更新完成!');
  console.log(`- 总课程数: ${Object.keys(newCourses).length}`);
  console.log(`- 总文件数: ${totalFiles}`);
  for (const [cat, count] of Object.entries(categoryCounts)) {
    console.log(`  ${cat}: ${count} 门课程`);
  }

  return { index, courses: newCourses, changedSlugs, removedSlugs };
}

function parseArguments() {
  const args = process.argv.slice(2);
  const options = {
    contentDir: path.join(PROJECT_ROOT, 'content'),
    dataDir: null
  };

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];

    if (arg === '--content_dir' && i + 1 < args.length) {
      options.contentDir = args[++i];
    } else if ((arg === '--data-dir' || arg === '--output') && i + 1 < args.length) {
      options.dataDir = args[++i];
    } else if (arg === '--help' || arg === '-h') {
      showHelp();
      process.exit(0);
    }
  }

  return options;
}

function showHelp() {
  console.log(`
更新内容构建状态脚本

使用方法:
  node update-frontend-info.js [选项]

选项:
  --content_dir <路径>    content目录路径 (默认: <项目根>/content)
  --data-dir <路径>       build-data 目录路径 (默认: <项目根>/build-data)
  --output <路径>         --data-dir 的别名
  --help, -h             显示此帮助信息
`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const options = parseArguments();
  main(options.contentDir, options.dataDir);
}

export {
  buildTree,
  computeDirStats,
  buildCourseRecord,
  computeCourseHash,
  computeContentMetaFingerprint,
  stripChildrenForHash,
  main
};
