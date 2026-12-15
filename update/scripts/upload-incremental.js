#!/usr/bin/env node

/**
 * @DEPRECATED R2 存储已弃用，此脚本不再使用。
 * 增量上传文件到 R2 的功能已废弃，保留仅供历史参考。
 *
 * 增量上传脚本 - 基于本地记录的上传状态
 *
 * 功能特点：
 * 1. 维护本地已上传文件数据库
 * 2. 只扫描和上传新增或修改的文件
 * 3. 支持断点续传
 * 4. 记录详细的上传历史
 */

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { execSync } from 'child_process';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// 解析命令行参数，获取 DEBUG 模式
const DEBUG = process.argv.includes('--debug');

// 项目根目录（wrangler缓存目录）
const PROJECT_ROOT = path.join(__dirname, '..', '..');

// 配置
const CONFIG = {
  bucketName: 'fm-course-sharing',
  contentDir: path.join(PROJECT_ROOT, 'content'),
  // 数据库文件路径（debug模式使用独立的数据库）
  dbPath: path.join(__dirname, '..', 'data', DEBUG ? 'upload-db-local.json' : 'upload-db.json'),
  // manifest文件路径
  manifestPath: path.join(__dirname, '..', 'data', 'manifest.json'),
  // 临时文件路径（用于记录本次上传）
  tempLogPath: path.join(__dirname, '..', 'logs', DEBUG ? 'upload-incremental-log-local.json' : 'upload-incremental-log.json'),
  // 最大并发数
  maxConcurrency: 5,
  // 是否跳过README文件（现在由manifest生成时处理）
  skipReadme: true,
  // 是否强制重新计算哈希（如果文件修改时间没变，可以跳过）
  forceRecalcHash: false,
  // 是否使用本地R2
  useLocalR2: DEBUG
};

// 上传数据库类
class UploadDatabase {
  constructor(dbPath) {
    this.dbPath = dbPath;
    this.db = this.loadDatabase();
  }

  loadDatabase() {
    try {
      if (fs.existsSync(this.dbPath)) {
        const data = fs.readFileSync(this.dbPath, 'utf8');
        return JSON.parse(data);
      }
    } catch (error) {
      console.warn(`无法读取数据库文件: ${error.message}`);
    }

    // 默认数据库结构
    return {
      version: '1.0',
      createdAt: new Date().toISOString(),
      lastUpdated: null,
      totalFiles: 0,
      uploadedFiles: 0,
      files: {}
    };
  }

  saveDatabase() {
    try {
      this.db.lastUpdated = new Date().toISOString();
      fs.writeFileSync(this.dbPath, JSON.stringify(this.db, null, 2));
      return true;
    } catch (error) {
      console.error(`无法保存数据库文件: ${error.message}`);
      return false;
    }
  }

  // 检查文件是否已上传且未修改
  isFileUploaded(filePath, fileStats, manifestHash = null) {
    const relativePath = path.relative(CONFIG.contentDir, filePath);
    const fileInfo = this.db.files[relativePath];

    if (!fileInfo) {
      return false; // 文件不在数据库中
    }

    // 如果有manifest哈希值，检查哈希是否匹配
    if (manifestHash && fileInfo.sha256 !== manifestHash) {
      return false; // 哈希值不匹配，文件已修改
    }

    // 检查文件大小和修改时间
    if (fileInfo.size !== fileStats.size || fileInfo.mtime !== fileStats.mtime.toISOString()) {
      return false; // 文件已修改
    }

    return true; // 文件已上传且未修改
  }

  // 添加或更新文件记录
  updateFileRecord(filePath, fileStats, sha256, targetKey) {
    const relativePath = path.relative(CONFIG.contentDir, filePath);

    this.db.files[relativePath] = {
      sha256,
      targetKey,
      size: fileStats.size,
      mtime: fileStats.mtime.toISOString(),
      uploadedAt: new Date().toISOString(),
      path: relativePath
    };

    this.db.totalFiles = Object.keys(this.db.files).length;
  }

  // 获取需要上传的文件列表
  getFilesToUpload(allFiles, fileHashes = {}) {
    const toUpload = [];
    const skipped = [];

    for (const filePath of allFiles) {
      try {
        const stats = fs.statSync(filePath);
        const relativePath = path.relative(CONFIG.contentDir, filePath);
        const fileHash = fileHashes[filePath];

        if (this.isFileUploaded(filePath, stats, fileHash)) {
          skipped.push({
            path: relativePath,
            reason: 'already_uploaded',
            sha256: this.db.files[relativePath].sha256
          });
        } else {
          toUpload.push({
            path: filePath,
            relativePath,
            stats,
            fileHash // 从manifest获取的哈希值
          });
        }
      } catch (error) {
        console.warn(`无法获取文件状态: ${filePath}`, error.message);
      }
    }

    return { toUpload, skipped };
  }

  // 获取数据库统计信息
  getStats() {
    return {
      totalFiles: this.db.totalFiles,
      uploadedFiles: Object.values(this.db.files).filter(f => f.uploadedAt).length,
      lastUpdated: this.db.lastUpdated
    };
  }
}

// 计算文件SHA256（带缓存）
function calculateFileHash(filePath, stats, forceRecalc = false) {
  // 如果不需要强制重新计算，可以检查是否有缓存的哈希值
  // 这里简化处理，总是计算哈希
  const fileBuffer = fs.readFileSync(filePath);
  const hashSum = crypto.createHash('sha256');
  hashSum.update(fileBuffer);
  return hashSum.digest('hex');
}

// 从manifest.json读取文件列表
function getFilesFromManifest() {
  console.log('📄 读取manifest文件...');

  if (!fs.existsSync(CONFIG.manifestPath)) {
    console.error(`错误: manifest文件不存在: ${CONFIG.manifestPath}`);
    console.error('请先运行: npm run update-frontend:manifest-only');
    process.exit(1);
  }

  try {
    const manifestData = fs.readFileSync(CONFIG.manifestPath, 'utf8');
    const manifest = JSON.parse(manifestData);

    const files = [];
    const fileHashes = {};

    // 遍历manifest中的文件
    for (const [relativePath, fileHash] of Object.entries(manifest.files || {})) {
      const fullPath = path.join(CONFIG.contentDir, relativePath);
      files.push(fullPath);
      fileHashes[fullPath] = fileHash;
    }

    console.log(`从manifest读取 ${files.length} 个文件`);
    return { files, fileHashes };
  } catch (error) {
    console.error(`读取manifest文件失败: ${error.message}`);
    process.exit(1);
  }
}

// 检查wrangler
function checkWrangler() {
  try {
    execSync('wrangler --version', { stdio: 'pipe' });

    // 如果是本地模式，不需要登录
    if (CONFIG.useLocalR2) {
      return true;
    }

    try {
      execSync('wrangler whoami', { stdio: 'pipe' });
      return true;
    } catch (error) {
      console.error('错误: wrangler未登录。请运行: wrangler login');
      return false;
    }
  } catch (error) {
    console.error('错误: wrangler未安装。请运行: npm install -g wrangler');
    return false;
  }
}

// 上传文件到R2
function uploadFile(filePath, targetKey) {
  try {
    const remoteFlag = CONFIG.useLocalR2 ? '--local' : '--remote';
    // 使用项目根目录作为wrangler工作目录
    const command = `wrangler r2 object put ${CONFIG.bucketName}/${targetKey} --file "${filePath}" ${remoteFlag}`;
    console.log(`executing: \x1B[2m${command}\x1B[0m`);
    execSync(command, { stdio: 'pipe', cwd: PROJECT_ROOT });
    return { success: true };
  } catch (error) {
    return { success: false, error: error.message };
  }
}

// 检查文件是否已存在于R2
function checkFileExists(targetKey) {
  try {
    const remoteFlag = CONFIG.useLocalR2 ? '--local' : '--remote';
    const command = `wrangler r2 object get ${CONFIG.bucketName}/${targetKey} --pipe ${remoteFlag}`;
    console.log(`executing: \x1B[2m${command}\x1B[0m`);
    execSync(command, { stdio: 'pipe', cwd: PROJECT_ROOT });
    return true;
  } catch (error) {
    return false;
  }
}

// 并发处理函数
async function processConcurrently(items, processFn, maxConcurrency) {
  const results = [];
  let index = 0;

  async function processBatch() {
    const batch = [];

    while (batch.length < maxConcurrency && index < items.length) {
      batch.push(items[index]);
      index++;
    }

    if (batch.length === 0) {
      return;
    }

    const batchResults = await Promise.all(
      batch.map(item => processFn(item))
    );

    results.push(...batchResults);

    // 显示进度
    const progress = ((index / items.length) * 100).toFixed(1);
    console.log(`进度: ${index}/${items.length} (${progress}%)`);

    // 处理下一批
    await processBatch();
  }

  await processBatch();
  return results;
}

// 主函数
async function main() {
  console.log('🚀 增量上传脚本启动');
  console.log(`模式: ${CONFIG.useLocalR2 ? 'DEBUG (本地R2)' : '生产 (云端R2)'}\n`);
  console.log(`存储桶: ${CONFIG.bucketName}`);
  console.log(`内容目录: ${CONFIG.contentDir}`);
  console.log(`数据库: ${CONFIG.dbPath}\n`);

  // 检查目录
  if (!fs.existsSync(CONFIG.contentDir)) {
    console.error(`错误: 内容目录不存在: ${CONFIG.contentDir}`);
    process.exit(1);
  }

  // 检查wrangler
  if (!checkWrangler()) {
    process.exit(1);
  }

  // 初始化数据库
  const db = new UploadDatabase(CONFIG.dbPath);
  const stats = db.getStats();
  console.log(`数据库状态: ${stats.totalFiles} 个文件记录, 最后更新: ${stats.lastUpdated || '从未'}\n`);

  // 从manifest.json获取文件列表
  const { files: allFiles, fileHashes } = getFilesFromManifest();
  console.log('');

  // 确定需要上传的文件
  console.log('🔍 对比数据库...');
  const { toUpload, skipped } = db.getFilesToUpload(allFiles, fileHashes);

  console.log(`需要上传: ${toUpload.length} 个文件`);
  console.log(`可以跳过: ${skipped.length} 个文件\n`);

  if (toUpload.length === 0) {
    console.log('🎉 所有文件都已是最新，无需上传！');

    // 显示跳过的文件统计
    if (skipped.length > 0) {
      console.log('\n跳过的文件:');
      const byReason = {};
      skipped.forEach(file => {
        byReason[file.reason] = (byReason[file.reason] || 0) + 1;
      });

      Object.entries(byReason).forEach(([reason, count]) => {
        console.log(`  ${reason}: ${count} 个文件`);
      });
    }

    return;
  }

  // 准备上传日志
  const uploadLog = {
    startedAt: new Date().toISOString(),
    totalFiles: allFiles.length,
    toUpload: toUpload.length,
    skipped: skipped.length,
    files: []
  };

  // 上传文件
  console.log('🔄 开始上传文件...\n');

  let uploaded = 0;
  let failed = 0;
  let alreadyInR2 = 0;

  // 处理每个需要上传的文件
  const uploadResults = await processConcurrently(
    toUpload,
    async (fileInfo) => {
      const { path: filePath, relativePath, stats, fileHash } = fileInfo;

      try {
        console.log(`处理: ${relativePath}`);

        // 使用manifest中的哈希值，如果没有则计算
        let sha256 = fileHash;
        if (!sha256 || CONFIG.forceRecalcHash) {
          sha256 = calculateFileHash(filePath, stats, CONFIG.forceRecalcHash);
        }

        const extension = path.extname(filePath) || '.bin';
        const targetKey = `${sha256}${extension}`;

        // 检查R2中是否已存在（相同哈希）
        const existsInR2 = checkFileExists(targetKey);

        if (existsInR2) {
          console.log(`  ✓ R2中已存在: ${targetKey}`);
          alreadyInR2++;

          // 更新数据库记录
          db.updateFileRecord(filePath, stats, sha256, targetKey);

          uploadLog.files.push({
            path: relativePath,
            action: 'skipped',
            reason: 'already_in_r2',
            sha256,
            targetKey
          });

          return { success: true, action: 'skipped' };
        }

        // 上传文件
        console.log(`  ⬆️  上传到: ${targetKey}`);
        const result = uploadFile(filePath, targetKey);

        if (result.success) {
          uploaded++;

          // 更新数据库记录
          db.updateFileRecord(filePath, stats, sha256, targetKey);

          uploadLog.files.push({
            path: relativePath,
            action: 'uploaded',
            sha256,
            targetKey
          });

          console.log(`  ✅ 上传成功`);
          return { success: true, action: 'uploaded' };
        } else {
          failed++;

          uploadLog.files.push({
            path: relativePath,
            action: 'failed',
            error: result.error,
            sha256,
            targetKey
          });

          console.log(`  ❌ 上传失败: ${result.error}`);
          return { success: false, action: 'failed', error: result.error };
        }
      } catch (error) {
        failed++;

        uploadLog.files.push({
          path: relativePath,
          action: 'error',
          error: error.message
        });

        console.log(`  💥 处理错误: ${error.message}`);
        return { success: false, action: 'error', error: error.message };
      }
    },
    CONFIG.maxConcurrency
  );

  // 保存数据库
  console.log('\n💾 保存数据库...');
  if (db.saveDatabase()) {
    console.log(`数据库已保存: ${CONFIG.dbPath}`);
  }

  // 保存上传日志
  uploadLog.completedAt = new Date().toISOString();
  uploadLog.summary = {
    uploaded,
    failed,
    alreadyInR2,
    skipped: skipped.length
  };

  try {
    fs.writeFileSync(CONFIG.tempLogPath, JSON.stringify(uploadLog, null, 2));
    console.log(`上传日志已保存: ${CONFIG.tempLogPath}`);
  } catch (error) {
    console.error(`无法保存上传日志: ${error.message}`);
  }

  // 输出统计信息
  console.log('\n' + '='.repeat(50));
  console.log('📊 上传完成！');
  console.log('='.repeat(50));
  console.log(`总文件数: ${allFiles.length}`);
  console.log(`需要上传: ${toUpload.length}`);
  console.log(`✅ 实际上传: ${uploaded}`);
  console.log(`⏭️  跳过（本地）: ${skipped.length}`);
  console.log(`⏭️  跳过（R2中已存在）: ${alreadyInR2}`);
  console.log(`❌ 失败: ${failed}`);
  console.log('='.repeat(50));

  // 显示数据库更新后的状态
  const newStats = db.getStats();
  console.log(`\n📋 数据库更新后:`);
  console.log(`  总记录: ${newStats.totalFiles} 个文件`);
  console.log(`  已上传: ${newStats.uploadedFiles} 个文件`);

  if (failed > 0) {
    console.log('\n⚠️  有文件上传失败，请检查日志文件');
    console.log(`日志文件: ${CONFIG.tempLogPath}`);
    process.exit(1);
  }

  console.log('\n🎉 增量上传完成！');
}

// 运行主函数
main().catch(error => {
  console.error('脚本执行失败:', error);
  process.exit(1);
});