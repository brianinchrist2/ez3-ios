/**
 * Final Verification Script
 * Verifies that quota values match actual resource counts
 */
try { require('dotenv').config(); } catch(e) {}
const { MongoClient } = require('mongodb');

const uri = process.env.MONGO_URI || 'mongodb+srv://endzone_admin:BumbLolo781024==@cluster0.59etjxu.mongodb.net/?appName=Cluster0';
const client = new MongoClient(uri);

async function verify() {
  console.log('🔍 FINAL VERIFICATION REPORT');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log('');

  try {
    await client.connect();
    const db = client.db('endzone');

    // Check tactics count vs quota
    const totalTactics = await db.collection('tactics').countDocuments({ deletedAt: null });
    const userQuotaTactics = await db.collection('users').aggregate([
      { $match: { 'quota.FEAT_TACTIC': { $exists: true } } },
      { $group: { _id: null, total: { $sum: '$quota.FEAT_TACTIC' } } }
    ]).toArray();

    console.log('📊 FEAT_TACTIC Verification:');
    console.log('   Actual tactics count (deletedAt=null): ' + totalTactics);
    console.log('   Sum of user quotas: ' + (userQuotaTactics[0]?.total || 0));
    console.log('   Match: ' + (totalTactics === (userQuotaTactics[0]?.total || 0) ? '✅' : '❌'));
    console.log('');

    // Check status field
    const tacticsWithActiveStatus = await db.collection('tactics').countDocuments({
      deletedAt: null,
      status: 'ACTIVE'
    });
    const tacticsWithoutStatus = await db.collection('tactics').countDocuments({
      deletedAt: null,
      status: { $exists: false }
    });
    console.log('📊 Tactic Status Verification:');
    console.log('   Tactics with status=ACTIVE: ' + tacticsWithActiveStatus);
    console.log('   Active tactics without status: ' + tacticsWithoutStatus);
    console.log('   All migrated: ' + (tacticsWithoutStatus === 0 ? '✅' : '❌'));
    console.log('');

    // List all users with their quotas
    console.log('📋 All Users Quota Summary:');
    const users = await db.collection('users').find({
      'quota.FEAT_TACTIC': { $exists: true }
    }).toArray();
    
    let totalQuotaTactics = 0;
    let totalQuotaOfficial = 0;
    let totalQuotaTemp = 0;
    
    users.forEach(u => {
      const t = u.quota?.FEAT_TACTIC || 0;
      const o = u.quota?.FEAT_TEAM_OFFICIAL || 0;
      const tmp = u.quota?.FEAT_TEAM_TEMP || 0;
      totalQuotaTactics += t;
      totalQuotaOfficial += o;
      totalQuotaTemp += tmp;
      
      console.log('   ' + u.uid + ':');
      console.log('      TACTIC=' + t + ' OFFICIAL=' + o + ' TEMP=' + tmp);
    });
    
    console.log('');
    console.log('📊 Aggregate Verification:');
    console.log('   Total tactics across all users: ' + totalQuotaTactics);
    console.log('   Total official teams: ' + totalQuotaOfficial);
    console.log('   Total temp teams: ' + totalQuotaTemp);

    await client.close();
    console.log('');
    console.log('✅ Verification complete!');

  } catch (err) {
    console.error('❌ Verification failed:', err.message);
    process.exit(1);
  }
}

verify();
