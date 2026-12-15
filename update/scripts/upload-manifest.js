#!/usr/bin/env node

/**
 * @DEPRECATED R2 存储已弃用，此脚本不再使用。
 * 上传 manifest.json 到 R2 的功能已废弃，保留仅供历史参考。
 *
 * 上传manifest.json到R2存储桶和KV命名空间
 *
 * 用法:
 *   node upload-manifest.js          # 上传到远程（生产模式）
 *   node upload-manifest.js --debug  # 上传到本地（DEBUG模式）
 *
 * 前置条件:
 * 1. 已安装wrangler CLI: npm install -g wrangler
 * 2. 已登录Cloudflare: wrangler login
 * 3. 已生成manifest.json: npm run update-frontend
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const local_database_path = path.join(__dirname, '..', '..', '.wrangler', 'state');

// 解析命令行参数
const DEBUG = process.argv.includes('--debug');

// 项目根目录
const PROJECT_ROOT = path.join(__dirname, '..', '..');

const CONFIG = {
  bucketName: 'fm-course-sharing',
  kvKey: 'manifest',
  manifestPaths: [
    path.join(PROJECT_ROOT, 'update', 'data', 'manifest.json'),
    path.join(PROJECT_ROOT, 'frontend', 'docs', '.vitepress', 'public', 'manifest.json')
  ]
};

async function checkWrangler() {
  const { execSync } = await import('child_process');

  try {
    execSync('wrangler --version', { stdio: 'pipe', cwd: PROJECT_ROOT });
    console.log('✓ wrangler已安装');
  } catch (error) {
    console.error('错误: wrangler未安装，请运行: npm install -g wrangler');
    process.exit(1);
  }

  if (!DEBUG) {
    try {
      execSync('wrangler whoami', { stdio: 'pipe', cwd: PROJECT_ROOT });
      console.log('✓ wrangler已登录Cloudflare');
    } catch (error) {
      console.error('错误: wrangler未登录，请运行: wrangler login');
      process.exit(1);
    }
  }
}

function findManifestFile() {
  console.log('查找manifest.json文件...');

  for (const manifestPath of CONFIG.manifestPaths) {
    if (fs.existsSync(manifestPath)) {
      const stats = fs.statSync(manifestPath);
      console.log(`✓ 找到: ${manifestPath} (${stats.size} 字节)`);
      return manifestPath;
    }
  }

  console.error('错误: 找不到manifest.json，请先运行: npm run update-frontend');
  process.exit(1);
}

function validateManifest(manifestPath) {
  try {
    const content = fs.readFileSync(manifestPath, 'utf8');
    const manifest = JSON.parse(content);

    if (!manifest.files || typeof manifest.files !== 'object') {
      throw new Error('格式错误: 缺少files字段');
    }

    const fileCount = Object.keys(manifest.files).length;
    console.log(`✓ manifest验证成功, 文件数量: ${fileCount}`);
    return true;
  } catch (error) {
    console.error(`错误: ${error.message}`);
    process.exit(1);
  }
}

async function uploadToR2(manifestPath) {
  const { execSync } = await import('child_process');

  console.log(`\n上传manifest到R2存储桶...`);

  const mode = DEBUG ? `--local --persist-to ${local_database_path}` : '--remote';
  const command = `wrangler r2 object put ${CONFIG.bucketName}/manifest.json --file="${manifestPath}" ${mode} `;

  try {
    console.log(`executing: \x1B[2m${command}\x1B[0m`);
    execSync(command, { stdio: 'inherit', cwd: PROJECT_ROOT });
    console.log('✓ R2上传成功');
    return true;
  } catch (error) {
    console.error('错误: R2上传失败');
    return false;
  }
}


async function main() {
  console.log(`=== 上传manifest到R2和KV ===${DEBUG ? ' (DEBUG模式)' : ''}\n`);

  await checkWrangler();
  const manifestPath = findManifestFile();
  validateManifest(manifestPath);

  const r2Success = await uploadToR2(manifestPath);

  if (!r2Success) {
    console.error('\n❌ 上传失败');
    process.exit(1);
  }

  console.log(`\n✅ 上传完成!`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch(error => {
    console.error('脚本执行失败:', error);
    process.exit(1);
  });
}