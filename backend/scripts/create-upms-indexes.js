/**
 * scripts/create-upms-indexes.js
 * Ensure necessary indexes for UPMS collections (especially quota_ledger).
 */
const { MongoClient } = require('mongodb');
require('dotenv').config();

const uri = process.env.MONGO_URI || process.env.MONGODB_URI;
const dbName = process.env.MONGODB_DB_NAME || 'endzone';

async function run() {
  if (!uri) {
    console.error('MONGO_URI missing');
    process.exit(1);
  }

  const client = new MongoClient(uri);
  try {
    await client.connect();
    const db = client.db(dbName);
    
    console.log(`>>> Creating indexes for database: ${dbName}`);

    // 1. quota_ledger indexes
    const ledger = db.collection('quota_ledger');
    
    console.log('- quota_ledger: { uid: 1, status: 1, createdAt: -1 }');
    await ledger.createIndex({ uid: 1, status: 1, createdAt: -1 });

    console.log('- quota_ledger: { featureId: 1, status: 1 }');
    await ledger.createIndex({ featureId: 1, status: 1 });

    console.log('- quota_ledger: { expireAt: 1 } (TTL)');
    await ledger.createIndex({ expireAt: 1 }, { expireAfterSeconds: 0 });

    // 2. users indexes (if not already there)
    // Skipped if conflict occurs, or handled gracefully
    try {
      const users = db.collection('users');
      console.log('- users: { uid: 1 } (Unique)');
      await users.createIndex({ uid: 1 }, { unique: true });
    } catch (e) {
      console.log('! users { uid: 1 } index already exists or conflict, skipping.');
    }

    console.log('>>> All indexes created successfully.');
  } catch (err) {
    console.error('Index creation failed:', err);
  } finally {
    await client.close();
  }
}

run();
