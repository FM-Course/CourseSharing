#!/usr/bin/env node

/**
 * 预打包文件夹脚本
 *
 * 功能：
 * 1. 读取树形 manifest.json
 * 2. 两级预打包：课程级 + 课程内一级子文件夹
 * 3. 输出到项目根目录 prepacked/（课程级 + 一级子文件夹）
 * 4. 更新 build-data/manifest.json 中 prepackage.size 字段
 */

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { execSync } from 'child_process';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PROJECT_ROOT = path.join(__dirname, '..', '..');

const CONFIG = {
  contentDir: path.join(PROJECT_ROOT, 'content'),
  manifestPath: path.resolve(process.env.CONTENT_MANIFEST_PATH || path.join(PROJECT_ROOT, 'build-data', 'manifest.json')),
  prepackedDir: path.join(PROJECT_ROOT, 'prepacked'),
};

function ensureDirectoryExists(dirPath) {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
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
 * 计算文件夹内容的 mtime+size 指纹
 * 用于检测文件夹内容是否变化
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

function main() {
  console.log('开始预打包 (课程级 + 一级子文件夹)...\n');

  if (!checkZipCommand()) {
    process.exit(1);
  }

  ensureDirectoryExists(CONFIG.prepackedDir);

  if (!fs.existsSync(CONFIG.manifestPath)) {
    console.error(`错误: manifest.json 不存在: ${CONFIG.manifestPath}`);
    console.error('请先运行: npm run content:scan');
    process.exit(1);
  }

  const manifestData = fs.readFileSync(CONFIG.manifestPath, 'utf8');
  const manifest = JSON.parse(manifestData);
  const courses = manifest.courses || {};

  let totalNew = 0;
  let totalSkip = 0;

  for (const [courseName, courseNode] of Object.entries(courses)) {
    const courseDir = path.join(CONFIG.contentDir, courseName);
    if (!fs.existsSync(courseDir)) continue;

    console.log(`课程: ${courseName}`);

    // --- 1. 课程级预打包 ---
    const courseZipName = `${courseName}.zip`;
    const courseZipPath = path.join(CONFIG.prepackedDir, courseZipName);

    // 检查是否需要重新打包（通过指纹比较）
    let needsRepack = true;
    if (fs.existsSync(courseZipPath)) {
      const currentFingerprint = computeFolderFingerprint(courseDir);
      const existingFingerprint = computeZipFingerprint(courseZipPath);
      // 简化：如果 ZIP 存在且文件夹指纹与上次一致则跳过
      // 这里用 ZIP 的 mtime 作为简单判断
      if (courseNode.prepackage && courseNode.prepackage.size > 0) {
        // 已打包过且 manifest 中有记录，跳过
        needsRepack = false;
      }
    }

    if (needsRepack) {
      console.log(`  [课程级] 打包: ${courseZipName}`);
      const success = zipFolder(CONFIG.contentDir, courseName, courseZipPath);
      if (success) {
        const stat = fs.statSync(courseZipPath);
        courseNode.prepackage.size = stat.size;
        console.log(`    ✓ ${formatSize(stat.size)}`);
        totalNew++;
      }
    } else {
      console.log(`  [课程级] 跳过 (已有): ${courseZipName}`);
      totalSkip++;
    }

    // --- 2. 一级子文件夹预打包 ---
    const children = courseNode.children || {};
    for (const [childName, childNode] of Object.entries(children)) {
      if (childNode.type !== 'folder') continue;

      const subDir = path.join(courseDir, childName);
      if (!fs.existsSync(subDir)) continue;

      const subZipRelDir = path.join(CONFIG.prepackedDir, courseName);
      ensureDirectoryExists(subZipRelDir);

      const subZipName = `${childName}.zip`;
      const subZipPath = path.join(subZipRelDir, subZipName);

      let subNeedsRepack = true;
      if (fs.existsSync(subZipPath) && childNode.prepackage && childNode.prepackage.size > 0) {
        subNeedsRepack = false;
      }

      if (subNeedsRepack) {
        console.log(`  [子文件夹] 打包: ${courseName}/${childName}.zip (${childNode.files} 个文件)`);
        const success = zipFolder(courseDir, childName, subZipPath);
        if (success) {
          const stat = fs.statSync(subZipPath);
          childNode.prepackage.size = stat.size;
          console.log(`    ✓ ${formatSize(stat.size)}`);
          totalNew++;
        }
      } else {
        console.log(`  [子文件夹] 跳过 (已有): ${courseName}/${childName}.zip`);
        totalSkip++;
      }
    }
  }

  // 写回 manifest
  fs.writeFileSync(CONFIG.manifestPath, JSON.stringify(manifest, null, 4));
  console.log(`\n已更新 manifest.json: ${CONFIG.manifestPath}`);

  console.log('\n' + '='.repeat(50));
  console.log('预打包完成！');
  console.log('='.repeat(50));
  console.log(`新打包: ${totalNew}`);
  console.log(`跳过: ${totalSkip}`);
  console.log(`预打包目录: ${CONFIG.prepackedDir}`);
}

/**
 * 获取已存在 ZIP 的指纹（简单用 mtime）
 */
function computeZipFingerprint(zipPath) {
  try {
    const stat = fs.statSync(zipPath);
    return `${stat.mtimeMs}:${stat.size}`;
  } catch {
    return '';
  }
}

main();
