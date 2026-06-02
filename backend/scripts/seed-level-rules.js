/**
 * Seed script: insert level_rules into MongoDB Atlas
 * Run from: cloudfunctions/endzoneFunctions/
 *   node scripts/seed-level-rules.js
 */
try { require('dotenv').config(); } catch(e) {}
const { MongoClient } = require('mongodb');

const uri = process.env.MONGO_URI || "mongodb+srv://endzone_admin:BumbLolo781024==@cluster0.59etjxu.mongodb.net/?appName=Cluster0";
const client = new MongoClient(uri);

const levelRules = {
  _id: "level_rules",
  rights: {
    BASIC: { allowHDExport: false, maxTactics: 15, maxTeams: 1, maxTempTeams: 1 },
    PRO:   { allowHDExport: true,  maxTactics: 100, maxTeams: 5, maxTempTeams: 3 },
    ELITE: { allowHDExport: true,  maxTactics: 9999, maxTeams: 10, maxTempTeams: 9999 }
  },
  team_rules: {
    basic_member_days: 30,
    kick_rejoin_days: 20,
    lock_penalty_days: 90,
    min_pros_for_official: 5,
    temp_team_days: 25,
    warning_days: 3
  },
  updateTime: new Date(1770470600000)
};

async function run() {
  try {
    await client.connect();
    const db = client.db('endzone');
    const col = db.collection('system_configs');

    // Upsert so it's safe to run multiple times
    const result = await col.replaceOne(
      { _id: "level_rules" },
      levelRules,
      { upsert: true }
    );

    console.log('✅ level_rules seeded:', result.upsertedId ? 'inserted' : 'updated');
  } catch (err) {
    console.error('❌ Seed failed:', err.message);
    process.exit(1);
  } finally {
    await client.close();
  }
}

run();
