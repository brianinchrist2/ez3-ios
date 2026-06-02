/**
 * Phase 0 Migration: Backfill user quota from existing resources
 * 
 * Calculates actual resource counts and backfills users.quota field:
 * - FEAT_TACTIC: count of active tactics per user (deletedAt === null)
 * - FEAT_AI_MONTHLY: count of AI analysis points used this month per user
 * - FEAT_TEAM_OFFICIAL: count of OFFICIAL teams per user
 * - FEAT_TEAM_TEMP: count of TEMPORARY (non-expired) teams per user
 * 
 * Run from: cloudfunctions/endzoneFunctions/
 *   node scripts/backfill-user-quota.js
 * 
 * Idempotent: Safe to run multiple times
 */
try { require('dotenv').config(); } catch(e) {}
const { MongoClient } = require('mongodb');

const uri = process.env.MONGO_URI || 'mongodb+srv://endzone_admin:BumbLolo781024==@cluster0.59etjxu.mongodb.net/?appName=Cluster0';
const client = new MongoClient(uri);

const DB_NAME = 'endzone';

function getMonthStartUTC8() {
  // UTC+8 timezone calculation
  const now = new Date(Date.now() + 8 * 3600 * 1000);
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  const day = now.getUTCDate();
  // If it's before 8 AM UTC+8, we're still in previous month's boundary
  const hour = now.getUTCHours();
  if (hour < 8) {
    const prevDate = new Date(Date.UTC(year, month - 1, 1));
    return prevDate;
  }
  return new Date(Date.UTC(year, month, 1));
}

function getMonthKey() {
  const now = new Date(Date.now() + 8 * 3600 * 1000);
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth() + 1;
  return `FEAT_AI_MONTHLY_${year}_${String(month).padStart(2, '0')}`;
}

async function countTactics(db, uid) {
  return db.collection('tactics').countDocuments({
    uid,
    deletedAt: null
  });
}

async function countOfficialTeams(db, uid) {
  return db.collection('teams').countDocuments({
    commanderUid: uid,
    teamType: 'official'
  });
}

async function countTempTeams(db, uid) {
  return db.collection('teams').countDocuments({
    commanderUid: uid,
    teamType: 'temp',
    expireAt: { $gt: new Date() }
  });
}

async function sumAiMonthlyPoints(db, uid, monthStart) {
  const result = await db.collection('ez_ai_analysis').aggregate([
    {
      $match: {
        uid,
        createdAt: { $gte: monthStart }
      }
    },
    {
      $group: {
        _id: null,
        total: { $sum: '$points' }
      }
    }
  ]).toArray();
  
  return result.length > 0 ? result[0].total : 0;
}

async function backfillUserQuota() {
  console.log('🚀 Starting user quota backfill...');
  console.log(`   MongoDB: ${uri.substring(0, 50)}...`);
  console.log(`   Database: ${DB_NAME}`);
  console.log('');
  
  try {
    await client.connect();
    const db = client.db(DB_NAME);
    
    // Get all users
    const users = await db.collection('users').find({}).toArray();
    console.log(`📊 Found ${users.length} users to process`);
    console.log('');
    
    const monthStart = getMonthStartUTC8();
    const monthKey = getMonthKey();
    console.log(`📅 AI Monthly period: ${monthKey} (from ${monthStart.toISOString()})`);
    console.log('');
    
    let processedCount = 0;
    let errorCount = 0;
    const errors = [];
    
    for (const user of users) {
      const uid = user.uid;
      process.stdout.write(`   Processing ${uid}... `);
      
      try {
        // Calculate actual resource counts
        const [
          tacticCount,
          officialTeamCount,
          tempTeamCount,
          aiPoints
        ] = await Promise.all([
          countTactics(db, uid),
          countOfficialTeams(db, uid),
          countTempTeams(db, uid),
          sumAiMonthlyPoints(db, uid, monthStart)
        ]);
        
        // Build quota object with calculated values
        const quotaUpdate = {};
        quotaUpdate['quota.FEAT_TACTIC'] = tacticCount;
        quotaUpdate['quota.FEAT_TEAM_OFFICIAL'] = officialTeamCount;
        quotaUpdate['quota.FEAT_TEAM_TEMP'] = tempTeamCount;
        quotaUpdate[`quota.${monthKey}`] = aiPoints;
        
        // Upsert user quota using $set with nested paths
        // This is idempotent - safe to run multiple times
        const result = await db.collection('users').updateOne(
          { uid },
          { $set: quotaUpdate }
        );
        
        processedCount++;
        console.log(`✓ T=${tacticCount}, OFF=${officialTeamCount}, TEMP=${tempTeamCount}, AI=${aiPoints}`);
        
      } catch (err) {
        errorCount++;
        errors.push({ uid, error: err.message });
        console.log(`✗ Error: ${err.message}`);
      }
    }
    
    console.log('');
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    console.log('📈 Migration Summary');
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    console.log(`   ✅ Users processed: ${processedCount}`);
    console.log(`   ❌ Errors: ${errorCount}`);
    console.log('');
    
    if (errors.length > 0) {
      console.log('⚠️  Errors detail:');
      errors.forEach(e => console.log(`   - ${e.uid}: ${e.error}`));
    }
    
    // Verification query
    console.log('');
    console.log('🔍 Running verification...');
    const verificationUsers = await db.collection('users').find({
      $or: [
        { 'quota.FEAT_TACTIC': { $exists: true } },
        { 'quota.FEAT_TEAM_OFFICIAL': { $exists: true } },
        { 'quota.FEAT_TEAM_TEMP': { $exists: true } }
      ]
    }).toArray();
    
    console.log(`   Verified users with quota fields: ${verificationUsers.length}`);
    
    // Sample verification
    if (verificationUsers.length > 0) {
      console.log('');
      console.log('   Sample (first 3 users with quota):');
      verificationUsers.slice(0, 3).forEach(u => {
        console.log(`   - ${u.uid}:`, JSON.stringify(u.quota));
      });
    }
    
    console.log('');
    console.log('✅ Backfill complete!');
    
  } catch (err) {
    console.error('❌ Migration failed:', err.message);
    process.exit(1);
  } finally {
    await client.close();
  }
}

backfillUserQuota();
