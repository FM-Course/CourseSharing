#!/usr/bin/env node

/**
 * @DEPRECATED R2 存储已弃用，此脚本不再使用。
 * 上传预打包 ZIP 到 R2 的功能已废弃，保留仅供历史参考。
 *
 * 预打包 ZIP 上传脚本
 *
 * 功能特点：
 * 1. 维护本地已上传文件数据库
 * 2. 增量上传：只上传新增或修改的预打包 ZIP
 * 3. 支持 --local 和 --remote 两种模式
 * 4. 最小化 R2 操作：依赖本地数据库，仅在必要时访问 R2
 */

import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// 解析命令行参数
const args = process.argv.slice(2);
const DEBUG = args.includes('--debug') || args.includes('--local');
const REMOTE = args.includes('--remote');

// 配置
const CONFIG = {
  bucketName: 'fm-course-sharing',
  contentDir: path.join(__dirname, '..', '..', 'content'),
  // 数据库文件路径（debug模式使用独立的数据库）
  dbPath: path.join(__dirname, '..', 'data', DEBUG ? 'prepacked-db-local.json' : 'prepacked-db.json'),
  // manifest文件路径
  manifestPath: path.join(__dirname, '..', '..', 'frontend', 'docs', '.vitepress', 'public', 'manifest.json'),
  // 预打包目录
  prepackedDir: path.join(__dirname, '..', 'data', 'prepacked'),
  // 最大并发数
  maxConcurrency: 3,
  // 是否使用本地R2
  useLocalR2: DEBUG && !REMOTE,
  // 项目根目录（wrangler缓存目录）
  projectRoot: path.join(__dirname, '..', '..'),
};

// 上传数据库类
class PrepackedDatabase {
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
      folders: {}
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

  // 检查文件夹是否已上传且未修改
  isFolderUploaded(folderPath, folderHash) {
    const folderInfo = this.db.folders[folderPath];
    if (!folderInfo) {
      return false;
    }
    return folderInfo.hash === folderHash;
  }

  // 添加或更新文件夹记录
  updateFolderRecord(folderPath, hash, zipKey, size) {
    this.db.folders[folderPath] = {
      hash,
      zipKey,
      size,
      uploadedAt: new Date().toISOString()
    };
  }

  // 删除文件夹记录
  deleteFolderRecord(folderPath) {
    delete this.db.folders[folderPath];
  }

  // 获取所有已记录的文件夹
  getAllFolders() {
    return { ...this.db.folders };
  }

  // 获取统计信息
  getStats() {
    return {
      totalFolders: Object.keys(this.db.folders).length,
      lastUpdated: this.db.lastUpdated
    };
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
    const command = `wrangler r2 object put ${CONFIG.bucketName}/${targetKey} --file "${filePath}" ${remoteFlag}`;
    console.log(`执行: \x1B[2m${command}\x1B[0m`);
    execSync(command, { stdio: 'pipe', cwd: CONFIG.projectRoot });
    return { success: true };
  } catch (error) {
    return { success: false, error: error.message };
  }
}

// 从R2删除文件
function deleteFileFromR2(targetKey) {
  try {
    const remoteFlag = CONFIG.useLocalR2 ? '--local' : '--remote';
    const command = `wrangler r2 object delete ${CONFIG.bucketName}/${targetKey} ${remoteFlag}`;
    console.log(`执行: \x1B[2m${command}\x1B[0m`);
    execSync(command, { stdio: 'pipe', cwd: CONFIG.projectRoot });
    return { success: true };
  } catch (error) {
    // 删除不存在的文件时，wrangler会报错，但我们可以忽略
    return { success: false, error: error.message };
  }
}

// 检查文件是否已存在于R2
function checkFileExists(targetKey) {
  try {
    const remoteFlag = CONFIG.useLocalR2 ? '--local' : '--remote';
    const command = `wrangler r2 object get ${CONFIG.bucketName}/${targetKey} --pipe ${remoteFlag}`;
    execSync(command, { stdio: 'pipe', cwd: CONFIG.projectRoot });
    return true;
  } catch (error) {
    return false;
  }
}

// 从 manifest 读取 prepackages
function getPrepackagesFromManifest() {
  console.log('📄 读取 manifest 文件...');

  if (!fs.existsSync(CONFIG.manifestPath)) {
    console.error(`错误: manifest文件不存在: ${CONFIG.manifestPath}`);
    process.exit(1);
  }

  try {
    const manifestData = fs.readFileSync(CONFIG.manifestPath, 'utf8');
    const manifest = JSON.parse(manifestData);
    return manifest.prepackages || {};
  } catch (error) {
    console.error(`读取 manifest 文件失败: ${error.message}`);
    process.exit(1);
  }
}

// 主函数
async function main() {
  console.log('🚀 预打包 ZIP 上传脚本启动');
  console.log(`模式: ${CONFIG.useLocalR2 ? 'DEBUG (本地R2)' : '生产 (云端R2)'}\n`);
  console.log(`存储桶: ${CONFIG.bucketName}`);
  console.log(`数据库: ${CONFIG.dbPath}\n`);

  // 检查目录
  if (!fs.existsSync(CONFIG.prepackedDir)) {
    console.error(`错误: 预打包目录不存在: ${CONFIG.prepackedDir}`);
    console.error('请先运行: node prepackage-folders.js');
    process.exit(1);
  }

  // 检查wrangler
  if (!checkWrangler()) {
    process.exit(1);
  }

  // 初始化数据库
  const db = new PrepackedDatabase(CONFIG.dbPath);
  const stats = db.getStats();
  console.log(`数据库状态: ${stats.totalFolders} 个文件夹记录, 最后更新: ${stats.lastUpdated || '从未'}\n`);

  // 从 manifest 获取 prepackages
  const prepackages = getPrepackagesFromManifest();
  const dbFolders = db.getAllFolders();

  console.log(`\nManifest 中的预打包: ${Object.keys(prepackages).length} 个`);
  console.log(`数据库中的记录: ${Object.keys(dbFolders).length} 个\n`);

  // 分析差异
  const toUpload = [];
  const toDelete = [];
  const unchanged = [];

  // 检查新增和变化的文件夹
  for (const [folderPath, folderInfo] of Object.entries(prepackages)) {
    const dbInfo = dbFolders[folderPath];
    const zipPath = path.join(CONFIG.prepackedDir, folderInfo.zipKey);

    if (!fs.existsSync(zipPath)) {
      console.warn(`⚠️  预打包文件不存在，跳过: ${folderInfo.zipKey}`);
      continue;
    }

    if (!dbInfo) {
      // 新增文件夹
      toUpload.push({ folderPath, folderInfo, zipPath, isNew: true });
    } else if (dbInfo.hash !== folderInfo.hash) {
      // 变化文件夹
      toUpload.push({ folderPath, folderInfo, zipPath, oldZipKey: dbInfo.zipKey, isNew: false });
      toDelete.push({ folderPath, zipKey: dbInfo.zipKey });
    } else {
      // 未变化
      unchanged.push(folderPath);
    }
  }

  // 检查删除的文件夹
  for (const [folderPath, dbInfo] of Object.entries(dbFolders)) {
    if (!prepackages[folderPath]) {
      toDelete.push({ folderPath, zipKey: dbInfo.zipKey });
    }
  }

  console.log(`\n📊 差异分析:`);
  console.log(`  新增: ${toUpload.filter(i => i.isNew).length} 个`);
  console.log(`  变化: ${toUpload.filter(i => !i.isNew).length} 个`);
  console.log(`  删除: ${toDelete.length} 个`);
  console.log(`  未变化: ${unchanged.length} 个`);

  if (toUpload.length === 0 && toDelete.length === 0) {
    console.log('\n🎉 所有预打包 ZIP 已是最新！');
    return;
  }

  // 确认操作
  console.log('');
  // 执行删除操作
  let deleted = 0;
  let deleteFailed = 0;

  if (toDelete.length > 0) {
    console.log('\n🗑️  开始删除旧的预打包 ZIP...\n');
    for (const item of toDelete) {
      console.log(`删除: ${item.folderPath} -> ${item.zipKey}`);
      const result = deleteFileFromR2(item.zipKey);
      if (result.success) {
        console.log(`  ✓ 已从 R2 删除`);
        db.deleteFolderRecord(item.folderPath);
        deleted++;
      } else {
        console.log(`  ⚠️  删除失败（可能不存在）`);
        // 即使删除失败，也从数据库删除记录
        db.deleteFolderRecord(item.folderPath);
        deleteFailed++;
      }
    }
  }

  // 执行上传操作
  let uploaded = 0;
  let uploadFailed = 0;
  let skippedR2 = 0;

  if (toUpload.length > 0) {
    console.log('\n⬆️  开始上传预打包 ZIP...\n');

    for (const item of toUpload) {
      const { folderPath, folderInfo, zipPath } = item;

      console.log(`处理: ${folderPath}`);
      console.log(`  ZIP: ${folderInfo.zipKey} (${formatSize(folderInfo.size)})`);

      // 检查 R2 中是否已存在
      const existsInR2 = checkFileExists(folderInfo.zipKey);

      if (existsInR2) {
        console.log(`  ✓ R2 中已存在，跳过上传`);
        db.updateFolderRecord(folderPath, folderInfo.hash, folderInfo.zipKey, folderInfo.size);
        skippedR2++;
        continue;
      }

      // 上传文件
      console.log(`  上传中...`);
      const result = uploadFile(zipPath, folderInfo.zipKey);

      if (result.success) {
        console.log(`  ✅ 上传成功`);
        db.updateFolderRecord(folderPath, folderInfo.hash, folderInfo.zipKey, folderInfo.size);
        uploaded++;
      } else {
        console.log(`  ❌ 上传失败: ${result.error}`);
        uploadFailed++;
      }
    }
  }

  // 保存数据库
  console.log('\n💾 保存数据库...');
  if (db.saveDatabase()) {
    console.log(`数据库已保存: ${CONFIG.dbPath}`);
  }

  // 输出统计信息
  console.log('\n' + '='.repeat(50));
  console.log('📊 上传完成！');
  console.log('='.repeat(50));
  console.log(`总处理: ${toUpload.length + toDelete.length}`);
  if (deleted > 0) console.log(`🗑️  已删除: ${deleted}`);
  if (deleteFailed > 0) console.log(`⚠️  删除失败: ${deleteFailed}`);
  if (uploaded > 0) console.log(`✅ 已上传: ${uploaded}`);
  if (skippedR2 > 0) console.log(`⏭️  跳过 (R2已存在): ${skippedR2}`);
  if (uploadFailed > 0) console.log(`❌ 上传失败: ${uploadFailed}`);
  console.log('='.repeat(50));

  // 显示数据库更新后的状态
  const newStats = db.getStats();
  console.log(`\n📋 数据库更新后:`);
  console.log(`  总记录: ${newStats.totalFolders} 个文件夹`);

  if (uploadFailed > 0 || deleteFailed > 0) {
    console.log('\n⚠️  有操作失败，请检查日志');
    process.exit(1);
  }

  console.log('\n🎉 预打包 ZIP 上传完成！');
}

// 格式化文件大小
function formatSize(bytes) {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
}

// 运行主函数
main().catch(error => {
  console.error('脚本执行失败:', error);
  process.exit(1);
});
