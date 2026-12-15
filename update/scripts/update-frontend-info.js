#!/usr/bin/env node

/**
 * 更新前端信息脚本
 *
 * 功能：
 * 1. 生成合并的 manifest.json（包含文件树 + 课程元数据 + 预打包占位）
 * 2. 不再单独生成 course-info.json
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..', '..');
const DEFAULT_MANIFEST_OUTPUT = path.join(PROJECT_ROOT, 'build-data', 'manifest.json');

/**
 * 递归构建目录树节点
 * @param {string} dirPath - 目录路径
 * @returns {Object} children 对象
 */
function buildTree(dirPath) {
  const children = {};
  const items = fs.readdirSync(dirPath, { withFileTypes: true });

  // 文件夹优先排序
  items.sort((a, b) => {
    if (a.isDirectory() && !b.isDirectory()) return -1;
    if (!a.isDirectory() && b.isDirectory()) return 1;
    return a.name.localeCompare(b.name);
  });

  for (const item of items) {
    const fullPath = path.join(dirPath, item.name);

    if (item.isDirectory()) {
      const subChildren = buildTree(fullPath);
      const subStats = computeDirStats(subChildren);
      children[item.name] = {
        type: 'folder',
        files: subStats.fileCount,
        totalSize: subStats.totalSize,
        children: subChildren
      };
    } else if (item.isFile()) {
      if (item.name.toLowerCase().includes('readme')) {
        continue;
      }
      const stat = fs.statSync(fullPath);
      children[item.name] = {
        type: 'file',
        size: stat.size
      };
    }
  }

  return children;
}

/**
 * 计算 children 对象的文件统计
 */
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
 * 生成树形 manifest
 * @param {string} contentDir - content 目录路径
 * @returns {Object} 树形 manifest
 */
function generateTreeManifest(contentDir) {
  const courses = {};
  let totalFiles = 0;

  const courseDirs = fs.readdirSync(contentDir, { withFileTypes: true })
    .filter(d => d.isDirectory());

  for (const courseDir of courseDirs) {
    const coursePath = path.join(contentDir, courseDir.name);
    const readmePath = path.join(coursePath, 'README.md');

    // 提取课程元数据
    let name = courseDir.name.replace(/-/g, ' ');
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

    // 构建文件树
    const children = buildTree(coursePath);
    const stats = computeDirStats(children);
    totalFiles += stats.fileCount;

    // 添加课程级预打包占位
    const prepackage = {
      key: `${courseDir.name}.zip`,
      size: 0,
      fileCount: stats.fileCount
    };

    // 为每个一级子文件夹添加预打包占位
    for (const [childName, childNode] of Object.entries(children)) {
      if (childNode.type === 'folder') {
        childNode.prepackage = {
          key: `${courseDir.name}/${childName}.zip`,
          size: 0,
          fileCount: childNode.files
        };
      }
    }

    courses[courseDir.name] = {
      name,
      code,
      category,
      rank,
      comment,
      files: stats.fileCount,
      totalSize: stats.totalSize,
      prepackage,
      children
    };
  }

  return {
    version: new Date().toISOString(),
    totalFiles,
    courses
  };
}

/**
 * 从 README 内容中提取评论和 Front Matter
 */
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

/**
 * 解析 Front Matter YAML 内容
 */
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

/**
 * 确保目录存在
 */
function ensureDirectoryExists(dirPath) {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

/**
 * 主函数
 */
function main(contentDir, outputPath) {
  console.log('开始更新前端信息...');

  // 生成树形 manifest
  console.log('1. 生成文件清单和课程信息...');
  const manifest = generateTreeManifest(contentDir);

  const manifestOutput = path.resolve(
    outputPath || process.env.MANIFEST_OUTPUT || process.env.CONTENT_MANIFEST_PATH || DEFAULT_MANIFEST_OUTPUT
  );
  ensureDirectoryExists(path.dirname(manifestOutput));

  // 变化检测：与现有 manifest 比较 courses（忽略 version 和 prepackage.size）
  let changed = true;
  if (fs.existsSync(manifestOutput)) {
    try {
      const existingContent = fs.readFileSync(manifestOutput, 'utf8');
      const existing = JSON.parse(existingContent);

      // 深度比较 courses（排除 prepackage.size 因为还未预打包）
      const normalizedNew = normalizeForCompare(manifest.courses);
      const normalizedOld = normalizeForCompare(existing.courses || {});

      if (JSON.stringify(normalizedNew) === JSON.stringify(normalizedOld)) {
        console.log('\x1B[32m文件清单和课程信息未发生变化，跳过更新 manifest.json\x1B[0m');
        changed = false;
      }
    } catch (error) {
      console.warn('无法读取现有的 manifest.json:', error.message);
    }
  }

  if (changed) {
    // 对内容未变化的课程保留原有预打包大小，避免误判需要重新打包；
    // 内容有变化的课程保持 size=0，让 prepackage 脚本重新打包。
    if (fs.existsSync(manifestOutput)) {
      try {
        const existing = JSON.parse(fs.readFileSync(manifestOutput, 'utf8'));
        for (const [courseName, course] of Object.entries(manifest.courses || {})) {
          const oldCourse = existing.courses?.[courseName];
          if (!oldCourse) continue;
          const newNorm = normalizeForCompare({ [courseName]: course });
          const oldNorm = normalizeForCompare({ [courseName]: oldCourse });
          if (JSON.stringify(newNorm) !== JSON.stringify(oldNorm)) continue;
          if (oldCourse.prepackage?.size) {
            course.prepackage = { ...(course.prepackage || {}), size: oldCourse.prepackage.size };
          }
          for (const [childName, child] of Object.entries(course.children || {})) {
            const oldChild = oldCourse.children?.[childName];
            if (child.type === 'folder' && oldChild?.prepackage?.size) {
              child.prepackage = { ...(child.prepackage || {}), size: oldChild.prepackage.size };
            }
          }
        }
      } catch (error) {
        console.warn('无法读取现有 manifest 的预打包信息:', error.message);
      }
    }
    fs.writeFileSync(manifestOutput, JSON.stringify(manifest, null, 4));
    console.log(`\x1B[32mmanifest.json 已保存到: ${manifestOutput}\x1B[0m`);
  }

  console.log('\n更新完成!');
  console.log(`- 总课程数: ${Object.keys(manifest.courses).length}`);
  console.log(`- 总文件数: ${manifest.totalFiles}`);

  // 汇总分类统计
  const categoryCounts = {};
  for (const [, course] of Object.entries(manifest.courses)) {
    const cat = course.category || 'Other';
    categoryCounts[cat] = (categoryCounts[cat] || 0) + 1;
  }
  for (const [cat, count] of Object.entries(categoryCounts)) {
    console.log(`  ${cat}: ${count} 门课程`);
  }
}

/**
 * 标准化 courses 数据用于比较（移除 prepackage.size 因为预打包后才填充）
 */
function normalizeForCompare(courses) {
  const normalized = {};
  for (const [key, course] of Object.entries(courses)) {
    normalized[key] = {
      name: course.name,
      code: course.code,
      category: course.category,
      rank: course.rank,
      comment: course.comment,
      files: course.files,
      totalSize: course.totalSize,
      prepackage: course.prepackage ? { key: course.prepackage.key, fileCount: course.prepackage.fileCount } : undefined,
      children: normalizeChildren(course.children)
    };
  }
  return normalized;
}

function normalizeChildren(children) {
  const normalized = {};
  for (const [key, node] of Object.entries(children)) {
    if (node.type === 'file') {
      normalized[key] = { type: 'file', size: node.size };
    } else if (node.type === 'folder') {
      normalized[key] = {
        type: 'folder',
        files: node.files,
        totalSize: node.totalSize,
        prepackage: node.prepackage ? { key: node.prepackage.key, fileCount: node.prepackage.fileCount } : undefined,
        children: normalizeChildren(node.children)
      };
    }
  }
  return normalized;
}

/**
 * 仅生成清单模式
 */
function manifestOnly(contentDir) {
  console.log('仅生成文件清单...');
  const manifest = generateTreeManifest(contentDir);

  const manifestOutput = path.resolve(
    process.env.MANIFEST_ONLY_OUTPUT || path.join(__dirname, '..', 'data', 'manifest.json')
  );
  ensureDirectoryExists(path.dirname(manifestOutput));
  fs.writeFileSync(manifestOutput, JSON.stringify(manifest, null, 4));
  console.log(`清单保存到: ${manifestOutput}`);
}

// 命令行参数解析
function parseArguments() {
  const args = process.argv.slice(2);
  const options = {
    contentDir: path.join(PROJECT_ROOT, 'content'),
    manifestOnly: false,
    outputPath: null
  };

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];

    if (arg === '--content_dir' && i + 1 < args.length) {
      options.contentDir = args[++i];
    } else if (arg === '--output' && i + 1 < args.length) {
      options.outputPath = args[++i];
    } else if (arg === '--manifest-only') {
      options.manifestOnly = true;
    } else if (arg === '--help' || arg === '-h') {
      showHelp();
      process.exit(0);
    }
  }

  return options;
}

function showHelp() {
  console.log(`
更新前端信息脚本

使用方法:
  node update-frontend-info.js [选项]

选项:
  --content_dir <路径>    content目录路径 (默认: <项目根>/content)
  --output <路径>          manifest 输出路径 (默认: <项目根>/build-data/manifest.json)
  --manifest-only        仅生成文件清单到 update/data/ (用于变化检测)
  --help, -h            显示此帮助信息
`);
}

// 主程序入口
if (import.meta.url === `file://${process.argv[1]}`) {
  const options = parseArguments();

  if (options.manifestOnly) {
    manifestOnly(options.contentDir);
  } else {
    main(options.contentDir, options.outputPath);
  }
}

export {
  generateTreeManifest,
  buildTree,
  computeDirStats,
  main,
  manifestOnly
};
