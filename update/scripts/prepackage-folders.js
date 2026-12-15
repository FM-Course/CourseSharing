#!/usr/bin/env node

/**
 * 预打包文件夹脚本
 *
 * 功能：
 * 1. 读取 build-data/state/index.json 与 courses/<slug>.json
 * 2. 两级预打包：课程级 + 课程内一级子文件夹
 * 3. 输出 ZIP 到项目根目录 prepacked/
 * 4. 更新 build-data/state/prepacked.json（sourceHash 基于文件路径+mtime+size 指纹）
 */

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { execSync } from 'child_process';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.join(__dirname, '..', '..');
const SCHEMA_VERSION = 2;

function getConfig() {
  const buildDataDir = path.resolve(
    process.env.BUILD_DATA_DIR || path.join(PROJECT_ROOT, 'build-data')
  );
  return {
    contentDir: path.join(PROJECT_ROOT, 'content'),
    prepackedDir: path.join(PROJECT_ROOT, 'prepacked'),
    stateDir: path.join(buildDataDir, 'state'),
    indexPath: path.join(buildDataDir, 'state', 'index.json'),
    coursesDir: path.join(buildDataDir, 'state', 'courses'),
    prepackedStatePath: path.join(buildDataDir, 'state', 'prepacked.json')
  };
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
  if (!fs.existsSync(filePath)) return fallback;
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (error) {
    console.error(`读取 JSON 失败: ${filePath}: ${error.message}`);
    return fallback;
  }
}

function checkZipCommand() {
  try {
    execSync('zip --version', { stdio: 'pipe' });
    return true;
  } catch {
    console.error('错误: 未找到 zip 命令。请安装 zip 工具。');
    return false;
  }
}

/**
 * 计算文件夹内容指纹（relPath + mtimeMs + size），用于判断 ZIP 是否需要重建。
 */
function computeFolderFingerprint(folderPath) {
  if (!fs.existsSync(folderPath)) return '';

  const entries = [];
  walkDir(folderPath, folderPath, entries);
  const parts = entries.map(e => `${e.relPath}:${e.mtimeMs}:${e.size}`);
  parts.sort();
  return crypto.createHash('sha256').update(parts.join('|')).digest('hex');
}

function walkDir(dirPath, basePath, result) {
  const items = fs.readdirSync(dirPath, { withFileTypes: true });
  for (const item of items) {
    const fullPath = path.join(dirPath, item.name);
    if (item.isDirectory()) {
      walkDir(fullPath, basePath, result);
    } else if (item.isFile()) {
      const stat = fs.statSync(fullPath);
      result.push({
        relPath: path.relative(basePath, fullPath).replace(/\\/g, '/'),
        mtimeMs: stat.mtimeMs,
        size: stat.size
      });
    }
  }
}

function zipFolder(sourceDir, folderName, outputPath) {
  try {
    // 先删除旧 ZIP，避免 zip -r 更新时保留已删除文件
    if (fs.existsSync(outputPath)) fs.unlinkSync(outputPath);
    const command = `cd "${sourceDir}" && zip -r "${outputPath}" "${folderName}/"`;
    console.log(`  执行: zip -r "${outputPath}" "${folderName}/"`);
    execSync(command, { stdio: 'pipe' });
    return true;
  } catch (error) {
    console.error(`  打包失败: ${folderName}`, error.message);
    return false;
  }
}

function formatSize(bytes) {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
}

function countCourseFiles(courseData, courseDir) {
  if (courseData && typeof courseData.files === 'number') return courseData.files;
  if (!fs.existsSync(courseDir)) return 0;
  let count = 0;
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) walk(path.join(dir, entry.name));
      else if (entry.isFile() && entry.name !== 'README.md') count++;
    }
  };
  walk(courseDir);
  return count;
}

function main() {
  console.log('开始预打包 (课程级 + 一级子文件夹)...\n');

  if (!checkZipCommand()) {
    process.exit(1);
  }

  const CONFIG = getConfig();
  ensureDirectoryExists(CONFIG.prepackedDir);
  ensureDirectoryExists(CONFIG.stateDir);

  if (!fs.existsSync(CONFIG.indexPath)) {
    console.error(`错误: 构建状态不存在: ${CONFIG.indexPath}`);
    console.error('请先运行: npm run content:scan');
    process.exit(1);
  }

  const index = readJson(CONFIG.indexPath);
  const prepackedState = readJson(CONFIG.prepackedStatePath, {
    schemaVersion: SCHEMA_VERSION,
    generatedAt: new Date().toISOString(),
    items: {}
  });
  prepackedState.schemaVersion = SCHEMA_VERSION;
  prepackedState.items = prepackedState.items || {};

  const courses = index?.courses || {};
  let totalNew = 0;
  let totalSkip = 0;
  let changed = false;

  for (const courseName of Object.keys(courses)) {
    const courseDir = path.join(CONFIG.contentDir, courseName);
    if (!fs.existsSync(courseDir)) continue;

    const courseDataPath = path.join(CONFIG.coursesDir, `${courseName}.json`);
    const courseData = readJson(courseDataPath, null);
    const courseItemKey = `${courseName}.zip`;

    console.log(`课程: ${courseName}`);

    // --- 1. 课程级预打包 ---
    const courseZipPath = path.join(CONFIG.prepackedDir, courseItemKey);
    const courseFingerprint = computeFolderFingerprint(courseDir);
    const existingCourseItem = prepackedState.items[courseItemKey];
    const courseNeedsRepack = !fs.existsSync(courseZipPath)
      || !existingCourseItem
      || existingCourseItem.sourceHash !== courseFingerprint;

    if (courseNeedsRepack) {
      console.log(`  [课程级] 打包: ${courseItemKey}`);
      const success = zipFolder(CONFIG.contentDir, courseName, courseZipPath);
      if (success) {
        const stat = fs.statSync(courseZipPath);
        prepackedState.items[courseItemKey] = {
          size: stat.size,
          fileCount: countCourseFiles(courseData, courseDir),
          sourceHash: courseFingerprint,
          builtAt: new Date().toISOString()
        };
        changed = true;
        console.log(`    ✓ ${formatSize(stat.size)}`);
        totalNew++;
      }
    } else {
      console.log(`  [课程级] 跳过 (未变化): ${courseItemKey}`);
      totalSkip++;
    }

    // --- 2. 一级子文件夹预打包 ---
    const children = courseData?.children || {};
    for (const [childName, childNode] of Object.entries(children)) {
      if (childNode.type !== 'folder') continue;

      const subDir = path.join(courseDir, childName);
      if (!fs.existsSync(subDir)) continue;

      const subZipRelDir = path.join(CONFIG.prepackedDir, courseName);
      ensureDirectoryExists(subZipRelDir);

      const subItemKey = `${courseName}/${childName}.zip`;
      const subZipPath = path.join(CONFIG.prepackedDir, subItemKey);
      const subFingerprint = computeFolderFingerprint(subDir);
      const existingSubItem = prepackedState.items[subItemKey];
      const subNeedsRepack = !fs.existsSync(subZipPath)
        || !existingSubItem
        || existingSubItem.sourceHash !== subFingerprint;

      if (subNeedsRepack) {
        console.log(`  [子文件夹] 打包: ${subItemKey} (${childNode.files || 0} 个文件)`);
        const success = zipFolder(courseDir, childName, subZipPath);
        if (success) {
          const stat = fs.statSync(subZipPath);
          prepackedState.items[subItemKey] = {
            size: stat.size,
            fileCount: childNode.files || 0,
            sourceHash: subFingerprint,
            builtAt: new Date().toISOString()
          };
          changed = true;
          console.log(`    ✓ ${formatSize(stat.size)}`);
          totalNew++;
        }
      } else {
        console.log(`  [子文件夹] 跳过 (未变化): ${subItemKey}`);
        totalSkip++;
      }
    }
  }

  for (const itemKey of Object.keys(prepackedState.items)) {
    if (!fs.existsSync(path.join(CONFIG.prepackedDir, itemKey))) {
      delete prepackedState.items[itemKey];
      changed = true;
    }
  }

  if (changed || !fs.existsSync(CONFIG.prepackedStatePath)) {
    prepackedState.generatedAt = new Date().toISOString();
    writeJsonAtomic(CONFIG.prepackedStatePath, prepackedState);
  }

  console.log(`\n已更新预打包状态: ${CONFIG.prepackedStatePath}`);
  console.log('\n' + '='.repeat(50));
  console.log('预打包完成！');
  console.log('='.repeat(50));
  console.log(`新打包: ${totalNew}`);
  console.log(`跳过: ${totalSkip}`);
  console.log(`预打包目录: ${CONFIG.prepackedDir}`);
}

main();
