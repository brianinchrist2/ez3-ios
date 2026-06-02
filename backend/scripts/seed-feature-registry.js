/**
 * scripts/seed-feature-registry.js
 * Seeding script for UPMS Phase 2 Feature Registry
 */
const { MongoClient } = require('mongodb');
require('dotenv').config();

const uri = process.env.MONGO_URI || process.env.MONGODB_URI;
const dbName = process.env.MONGODB_DB_NAME || 'endzone';

const registry = {
  _id: 'feature_registry',
  metadata: {
    version: '1.0.0',
    updatedAt: new Date()
  },
  team_rules: {
    lock_penalty_days: 90
  },
  features: {
    'FEAT_TACTIC': {
      name: '战术存储',
      type: 'QUOTA',
      levels: {
        'BASIC': 15,
        'TRIAL': 100,
        'TEAM': 999,
        'CLUB': 9999
      },
      period: null
    },
    'FEAT_AI_MONTHLY': {
      name: 'AI 月度分析点数',
      type: 'QUOTA',
      levels: {
        'BASIC': 2,
        'TRIAL': 20,
        'TEAM': 100,
        'CLUB': 500
      },
      period: 'monthly'
    },
    'FEAT_TEAM_OFFICIAL': {
      name: '正式球队',
      type: 'QUOTA',
      levels: {
        'BASIC': 0,
        'TRIAL': 0,
        'TEAM': 5,
        'CLUB': 10
      },
      period: null
    },
    'FEAT_TEAM_TEMP': {
      name: '临时球队',
      type: 'QUOTA',
      levels: {
        'BASIC': 1,
        'TRIAL': 3,
        'TEAM': 9999,
        'CLUB': 9999
      },
      period: null
    }
  }
};

async function seed() {
  if (!uri) {
    console.error('MONGO_URI missing');
    return;
  }
  const client = new MongoClient(uri);
  try {
    await client.connect();
    const db = client.db(dbName);
    const col = db.collection('system_configs');
    
    await col.updateOne(
      { _id: 'feature_registry' },
      { $set: registry },
      { upsert: true }
    );
    console.log('Successfully seeded feature_registry');
    
    // Also ensure level_rules is consistent if needed, 
    // though design says feature_registry is the new source of truth.
  } catch (err) {
    console.error('Seed failed:', err);
  } finally {
    await client.close();
  }
}

seed();
