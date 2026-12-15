#!/usr/bin/env node

/**
 * @DEPRECATED R2 存储已弃用，此脚本不再使用。
 * R2 上传状态数据库管理工具已废弃，保留仅供历史参考。
 *
 * 上传数据库管理工具
 *
 * 功能：
 * 1. 查看数据库状态
 * 2. 清理无效记录
 * 3. 重建数据库
 * 4. 导出/导入数据库
 */

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// 配置
const CONFIG = {
  contentDir: path.join(__dirname, '..', '..', 'content'),
  dbPath: path.join(__dirname, '..', 'data', 'upload-db.json'),
  backupDir: path.join(__dirname, '..', 'backups')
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

  // 获取统计信息
  getStats() {
    const files = Object.values(this.db.files);
    return {
      totalRecords: files.length,
      uploadedFiles: files.filter(f => f.uploadedAt).length,
      totalSize: files.reduce((sum, f) => sum + (f.size || 0), 0),
      lastUpdated: this.db.lastUpdated,
      createdAt: this.db.createdAt
    };
  }

  // 清理无效记录（文件不存在的记录）
  cleanupInvalidRecords() {
    const originalCount = Object.keys(this.db.files).length;
    const invalidRecords = [];

    for (const [relativePath, fileInfo] of Object.entries(this.db.files)) {
      const fullPath = path.join(CONFIG.contentDir, relativePath);

      if (!fs.existsSync(fullPath)) {
        invalidRecords.push({
          path: relativePath,
          sha256: fileInfo.sha256,
          reason: 'file_not_found'
        });
        delete this.db.files[relativePath];
      }
    }

    this.db.totalFiles = Object.keys(this.db.files).length;

    return {
      originalCount,
      removedCount: invalidRecords.length,
      remainingCount: this.db.totalFiles,
      invalidRecords
    };
  }

  // 验证文件完整性（检查哈希是否匹配）
  verifyFileIntegrity() {
    const issues = [];
    const verified = [];

    for (const [relativePath, fileInfo] of Object.entries(this.db.files)) {
      const fullPath = path.join(CONFIG.contentDir, relativePath);

      if (!fs.existsSync(fullPath)) {
        issues.push({
          path: relativePath,
          issue: 'file_not_found',
          severity: 'high'
        });
        continue;
      }

      try {
        const stats = fs.statSync(fullPath);

        // 检查文件大小
        if (fileInfo.size !== stats.size) {
          issues.push({
            path: relativePath,
            issue: 'size_mismatch',
            expected: fileInfo.size,
            actual: stats.size,
            severity: 'medium'
          });
          continue;
        }

        // 检查修改时间（可选）
        if (fileInfo.mtime && new Date(fileInfo.mtime).getTime() !== stats.mtime.getTime()) {
          issues.push({
            path: relativePath,
            issue: 'modified',
            expected: fileInfo.mtime,
            actual: stats.mtime.toISOString(),
            severity: 'low'
          });
        }

        // 验证哈希（可选，计算量大）
        // const fileBuffer = fs.readFileSync(fullPath);
        // const hashSum = crypto.createHash('sha256');
        // hashSum.update(fileBuffer);
        // const currentHash = hashSum.digest('hex');
        //
        // if (fileInfo.sha256 !== currentHash) {
        //   issues.push({
        //     path: relativePath,
        //     issue: 'hash_mismatch',
        //     severity: 'high'
        //   });
        // }

        verified.push(relativePath);
      } catch (error) {
        issues.push({
          path: relativePath,
          issue: 'access_error',
          error: error.message,
          severity: 'high'
        });
      }
    }

    return { issues, verified: verified.length };
  }

  // 导出数据库
  exportDatabase(exportPath) {
    try {
      const exportData = {
        ...this.db,
        exportedAt: new Date().toISOString(),
        exportVersion: '1.0'
      };

      fs.writeFileSync(exportPath, JSON.stringify(exportData, null, 2));
      return { success: true, path: exportPath };
    } catch (error) {
      return { success: false, error: error.message };
    }
  }

  // 从备份恢复
  restoreFromBackup(backupPath) {
    try {
      const backupData = fs.readFileSync(backupPath, 'utf8');
      const backup = JSON.parse(backupData);

      // 创建当前数据库的备份
      const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
      const currentBackupPath = path.join(CONFIG.backupDir, `db-backup-${timestamp}.json`);

      // 确保备份目录存在
      if (!fs.existsSync(CONFIG.backupDir)) {
        fs.mkdirSync(CONFIG.backupDir, { recursive: true });
      }

      // 备份当前数据库
      fs.writeFileSync(currentBackupPath, JSON.stringify(this.db, null, 2));

      // 恢复备份
      this.db = backup;
      this.saveDatabase();

      return {
        success: true,
        backupCreated: currentBackupPath,
        restoredFrom: backupPath
      };
    } catch (error) {
      return { success: false, error: error.message };
    }
  }

  // 重建数据库（扫描所有文件）
  rebuildDatabase() {
    console.log('开始重建数据库...');

    // 备份当前数据库
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupPath = path.join(CONFIG.backupDir, `db-backup-before-rebuild-${timestamp}.json`);

    if (!fs.existsSync(CONFIG.backupDir)) {
      fs.mkdirSync(CONFIG.backupDir, { recursive: true });
    }

    fs.writeFileSync(backupPath, JSON.stringify(this.db, null, 2));
    console.log(`当前数据库已备份到: ${backupPath}`);

    // 清空数据库
    const oldCount = Object.keys(this.db.files).length;
    this.db.files = {};
    this.db.totalFiles = 0;
    this.db.uploadedFiles = 0;

    console.log(`已清空 ${oldCount} 条记录`);
    console.log('数据库重建完成（需要运行上传脚本重新扫描文件）');

    return {
      backupPath,
      oldCount,
      newCount: 0
    };
  }
}

// 显示帮助信息
function showHelp() {
  console.log(`
上传数据库管理工具

使用方法:
  node manage-db.js [命令] [选项]

命令:
  stats       显示数据库统计信息
  cleanup     清理无效记录（文件不存在的记录）
  verify      验证文件完整性
  export      导出数据库到文件
  restore     从备份恢复数据库
  rebuild     重建数据库（清空所有记录）
  help        显示此帮助信息

选项:
  --file=<路径>  用于export/restore命令的文件路径

示例:
  node manage-db.js stats
  node manage-db.js cleanup
  node manage-db.js verify
  node manage-db.js export --file=db-export.json
  node manage-db.js restore --file=backup.json
  node manage-db.js rebuild
  `);
}

// 主函数
async function main() {
  const args = process.argv.slice(2);
  const command = args[0] || 'help';

  // 初始化数据库
  const db = new UploadDatabase(CONFIG.dbPath);

  switch (command) {
    case 'stats':
      await handleStats(db);
      break;

    case 'cleanup':
      await handleCleanup(db);
      break;

    case 'verify':
      await handleVerify(db);
      break;

    case 'export':
      await handleExport(db, args);
      break;

    case 'restore':
      await handleRestore(db, args);
      break;

    case 'rebuild':
      await handleRebuild(db);
      break;

    case 'help':
    default:
      showHelp();
      break;
  }
}

// 处理统计命令
async function handleStats(db) {
  console.log('📊 数据库统计信息\n');

  const stats = db.getStats();

  console.log('基本信息:');
  console.log(`  创建时间: ${stats.createdAt}`);
  console.log(`  最后更新: ${stats.lastUpdated || '从未'}`);
  console.log(`  总记录数: ${stats.totalRecords}`);
  console.log(`  已上传文件: ${stats.uploadedFiles}`);
  console.log(`  总大小: ${formatBytes(stats.totalSize)}`);

  // 按扩展名统计
  const extStats = {};
  Object.values(db.db.files).forEach(file => {
    const ext = path.extname(file.path).toLowerCase() || '(无扩展名)';
    extStats[ext] = (extStats[ext] || 0) + 1;
  });

  console.log('\n文件类型分布:');
  Object.entries(extStats)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .forEach(([ext, count]) => {
      const percentage = ((count / stats.totalRecords) * 100).toFixed(1);
      console.log(`  ${ext}: ${count} (${percentage}%)`);
    });

  // 最近更新的文件
  const recentFiles = Object.values(db.db.files)
    .filter(f => f.uploadedAt)
    .sort((a, b) => new Date(b.uploadedAt) - new Date(a.uploadedAt))
    .slice(0, 5);

  if (recentFiles.length > 0) {
    console.log('\n最近上传的文件:');
    recentFiles.forEach((file, index) => {
      console.log(`  ${index + 1}. ${file.path}`);
      console.log(`     上传时间: ${file.uploadedAt}`);
      console.log(`     大小: ${formatBytes(file.size)}`);
    });
  }
}

// 处理清理命令
async function handleCleanup(db) {
  console.log('🧹 清理无效记录\n');

  const result = db.cleanupInvalidRecords();

  console.log(`清理前: ${result.originalCount} 条记录`);
  console.log(`清理后: ${result.remainingCount} 条记录`);
  console.log(`移除: ${result.removedCount} 条无效记录\n`);

  if (result.invalidRecords.length > 0) {
    console.log('移除的记录:');
    result.invalidRecords.slice(0, 10).forEach(record => {
      console.log(`  - ${record.path} (${record.reason})`);
    });

    if (result.invalidRecords.length > 10) {
      console.log(`  ... 还有 ${result.invalidRecords.length - 10} 条记录`);
    }
  }

  // 保存数据库
  if (db.saveDatabase()) {
    console.log('\n✅ 数据库已保存');
  } else {
    console.log('\n❌ 保存数据库失败');
  }
}

// 处理验证命令
async function handleVerify(db) {
  console.log('🔍 验证文件完整性\n');

  const { issues, verified } = db.verifyFileIntegrity();
  const stats = db.getStats();

  console.log(`验证结果:`);
  console.log(`  总记录数: ${stats.totalRecords}`);
  console.log(`  验证通过: ${verified}`);
  console.log(`  发现问题: ${issues.length}\n`);

  if (issues.length > 0) {
    console.log('发现的问题:');

    // 按严重程度分组
    const bySeverity = {
      high: [],
      medium: [],
      low: []
    };

    issues.forEach(issue => {
      bySeverity[issue.severity].push(issue);
    });

    ['high', 'medium', 'low'].forEach(severity => {
      const severityIssues = bySeverity[severity];
      if (severityIssues.length > 0) {
        console.log(`\n${severity.toUpperCase()} 严重程度 (${severityIssues.length}):`);
        severityIssues.slice(0, 5).forEach(issue => {
          console.log(`  - ${issue.path}: ${issue.issue}`);
          if (issue.error) console.log(`    错误: ${issue.error}`);
        });

        if (severityIssues.length > 5) {
          console.log(`    ... 还有 ${severityIssues.length - 5} 个问题`);
        }
      }
    });
  } else {
    console.log('✅ 所有文件验证通过！');
  }
}

// 处理导出命令
async function handleExport(db, args) {
  console.log('📤 导出数据库\n');

  // 查找--file参数
  let exportPath = args.find(arg => arg.startsWith('--file='));
  if (exportPath) {
    exportPath = exportPath.replace('--file=', '');
  } else {
    // 默认导出路径
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    exportPath = path.join(__dirname, `db-export-${timestamp}.json`);
  }

  const result = db.exportDatabase(exportPath);

  if (result.success) {
    console.log(`✅ 数据库已导出到: ${result.path}`);
    console.log(`   总记录数: ${db.getStats().totalRecords}`);
  } else {
    console.log(`❌ 导出失败: ${result.error}`);
  }
}

// 处理恢复命令
async function handleRestore(db, args) {
  console.log('📥 从备份恢复数据库\n');

  // 查找--file参数
  let backupPath = args.find(arg => arg.startsWith('--file='));
  if (backupPath) {
    backupPath = backupPath.replace('--file=', '');
  } else {
    console.log('❌ 请指定备份文件路径: --file=<路径>');
    return;
  }

  if (!fs.existsSync(backupPath)) {
    console.log(`❌ 备份文件不存在: ${backupPath}`);
    return;
  }

  console.log(`从备份恢复: ${backupPath}`);
  console.log('当前数据库将被备份，然后恢复指定备份。');

  // 确认
  const readline = (await import('readline')).default;
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
  });

  rl.question('是否继续？(y/N): ', (answer) => {
    rl.close();

    if (answer.toLowerCase() === 'y') {
      const result = db.restoreFromBackup(backupPath);

      if (result.success) {
        console.log(`✅ 数据库已恢复`);
        console.log(`   备份创建于: ${result.backupCreated}`);
        console.log(`   恢复自: ${result.restoredFrom}`);
      } else {
        console.log(`❌ 恢复失败: ${result.error}`);
      }
    } else {
      console.log('取消恢复操作');
    }
  });
}

// 处理重建命令
async function handleRebuild(db) {
  console.log('🔄 重建数据库\n');

  console.log('警告: 这将清空所有数据库记录！');
  console.log('重建后需要运行上传脚本重新扫描所有文件。');

  // 确认
  const readline = (await import('readline')).default;
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
  });

  rl.question('是否继续？(y/N): ', (answer) => {
    rl.close();

    if (answer.toLowerCase() === 'y') {
      const result = db.rebuildDatabase();

      if (db.saveDatabase()) {
        console.log(`✅ 数据库已重建`);
        console.log(`   备份保存于: ${result.backupPath}`);
        console.log(`   移除记录: ${result.oldCount}`);
      } else {
        console.log('❌ 保存数据库失败');
      }
    } else {
      console.log('取消重建操作');
    }
  });
}

// 格式化字节大小
function formatBytes(bytes) {
  if (bytes === 0) return '0 B';

  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));

  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}

// 运行主函数
main().catch(error => {
  console.error('脚本执行失败:', error);
  process.exit(1);
});