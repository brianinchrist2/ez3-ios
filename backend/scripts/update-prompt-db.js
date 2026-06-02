/**
 * 更新 system_configs.tactic_import_prompt 为最新 enhanced-prompt.txt
 * 用法: node scripts/update-prompt-db.js
 */
require('dotenv').config({ path: require('path').join(__dirname, '../.env') });
const { MongoClient } = require('mongodb');
const fs = require('fs');
const path = require('path');

const uri = process.env.MONGO_URI || process.env.MONGODB_URI;
if (!uri) { console.error('MONGO_URI not set'); process.exit(1); }

const promptPath = path.join(__dirname, 'enhanced-prompt.txt');
const promptText = fs.readFileSync(promptPath, 'utf8');

const dbName = process.env.MONGODB_DB_NAME || 'endzone';

async function main() {
  const client = new MongoClient(uri);
  try {
    await client.connect();
    const col = client.db(dbName).collection('system_configs');

    const res = await col.updateOne(
      { _id: 'tactic_import_prompt' },
      { $set: { _id: 'tactic_import_prompt', value: promptText, updatedAt: new Date() } },
      { upsert: true }
    );

    console.log(`✅ system_configs.tactic_import_prompt updated (${promptText.length} chars)`);
    console.log(`   matched: ${res.matchedCount}, modified: ${res.modifiedCount}, upserted: ${res.upsertedCount}`);
  } finally {
    await client.close();
  }
}

main().catch(e => { console.error(e); process.exit(1); });
