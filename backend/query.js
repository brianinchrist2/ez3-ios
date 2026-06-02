#!/usr/bin/env node
/**
 * 通用 MongoDB 查询脚本
 * 使用: node query.js <collection> [filter] [projection]
 *
 * 示例:
 *   node query.js users '{"name":"joe"}' '{"name":1,"endDate":1}'
 *   node query.js quota_ledger '{"uid":"123"}'
 *   node query.js users 'count'
 */

const { MongoClient } = require('mongodb');
const path = require('path');
const fs = require('fs');

// 手动读取 .env.local（从项目根目录或当前目录查找）
let envPath;
const possiblePaths = [
  path.join(__dirname, '.env.local'),
  path.join(__dirname, '..', '..', '.env.local'),
  path.join(process.cwd(), '.env.local')
];

for (const p of possiblePaths) {
  if (fs.existsSync(p)) {
    envPath = p;
    break;
  }
}

if (envPath) {
  const envContent = fs.readFileSync(envPath, 'utf-8');
  envContent.split('\n').forEach(line => {
    const [key, ...valueParts] = line.split('=');
    if (key && !key.startsWith('#') && key.trim()) {
      process.env[key.trim()] = valueParts.join('=').trim();
    }
  });
} else {
  console.error('❌ 未找到 .env.local，搜索路径:');
  possiblePaths.forEach(p => console.error('  ', p));
}

const MONGO_URI = process.env.MONGODB_URI;

if (!MONGO_URI) {
  console.error('❌ 缺少 MONGODB_URI 环境变量');
  console.error('检查 .env.local: ', envPath);
  process.exit(1);
}

async function query() {
  const collection = process.argv[2];
  const filterStr = process.argv[3];
  const projectionStr = process.argv[4];

  if (!collection) {
    console.error('❌ 用法: node query.js <collection> [filter] [projection]');
    console.error('示例: node query.js users \'{"name":"joe"}\' \'{"name":1,"endDate":1}\'');
    console.error('特殊命令: node query.js --list (列出所有集合)');
    process.exit(1);
  }

  // 特殊命令：列出所有集合
  if (collection === '--list' || collection === 'list') {
    const client = new MongoClient(MONGO_URI);
    try {
      await client.connect();
      const db = client.db();
      const collections = await db.listCollections().toArray();
      console.log('📋 数据库集合:');
      collections.forEach(c => console.log('  -', c.name));
      return;
    } finally {
      await client.close();
    }
  }

  const client = new MongoClient(MONGO_URI);

  try {
    await client.connect();
    const db = client.db();
    const col = db.collection(collection);

    let filter = {};
    let projection = {};

    // 解析 filter（JSON 字符串或特殊命令）
    if (filterStr) {
      if (filterStr === 'count') {
        // 特殊命令：计数
        const count = await col.countDocuments();
        console.log(`📊 ${collection} 总数: ${count}`);
        return;
      }
      try {
        filter = JSON.parse(filterStr);
      } catch (e) {
        console.error(`❌ filter 必须是有效的 JSON: ${filterStr}`);
        process.exit(1);
      }
    }

    // 解析 projection
    if (projectionStr) {
      try {
        projection = JSON.parse(projectionStr);
      } catch (e) {
        console.error(`❌ projection 必须是有效的 JSON: ${projectionStr}`);
        process.exit(1);
      }
    }

    // 执行查询
    const query = col.find(filter);
    if (Object.keys(projection).length > 0) {
      query.project(projection);
    }

    const results = await query.toArray();

    if (results.length === 0) {
      console.log(`⚠️  未找到匹配的文档`);
      return;
    }

    // 显示结果
    console.log(`\n✅ 找到 ${results.length} 条记录:\n`);
    results.forEach((doc, idx) => {
      console.log(`[${idx + 1}]`);
      console.log(JSON.stringify(doc, null, 2));
      console.log('---');
    });

  } catch (error) {
    console.error('❌ 查询失败:', error.message);
    process.exit(1);
  } finally {
    await client.close();
  }
}

query();
