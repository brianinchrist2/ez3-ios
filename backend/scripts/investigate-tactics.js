/**
 * Investigate tactics count mismatch
 */
try { require('dotenv').config(); } catch(e) {}
const { MongoClient } = require('mongodb');

const uri = process.env.MONGO_URI || 'mongodb+srv://endzone_admin:BumbLolo781024==@cluster0.59etjxu.mongodb.net/?appName=Cluster0';
const client = new MongoClient(uri);

async function investigate() {
  try {
    await client.connect();
    const db = client.db('endzone');

    console.log('🔍 Tactics Investigation Report');
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    console.log('');

    // Total tactics without deletedAt
    const totalActive = await db.collection('tactics').countDocuments({ deletedAt: null });
    console.log('1. Total tactics with deletedAt=null: ' + totalActive);

    // Check how many have uid field
    const withUid = await db.collection('tactics').countDocuments({ deletedAt: null, uid: { $exists: true } });
    const withoutUid = await db.collection('tactics').countDocuments({ deletedAt: null, uid: { $exists: false } });
    console.log('2. With uid field: ' + withUid);
    console.log('3. Without uid field: ' + withoutUid);

    // Count by uid
    console.log('');
    console.log('4. Tactics grouped by uid:');
    const byUid = await db.collection('tactics').aggregate([
      { $match: { deletedAt: null } },
      { $group: { _id: '$uid', count: { $sum: 1 } } },
      { $sort: { count: -1 } }
    ]).toArray();
    byUid.forEach(g => {
      console.log('   uid=' + g._id + ': ' + g.count + ' tactics');
    });

    // Check if some tactics are linked/copied
    console.log('');
    console.log('5. Checking linked/copied tactics (sourceTacticId exists):');
    const linked = await db.collection('tactics').countDocuments({ 
      deletedAt: null, 
      sourceTacticId: { $exists: true } 
    });
    console.log('   Linked tactics: ' + linked);

    // Check user quota vs actual counts per user
    console.log('');
    console.log('6. Per-user verification:');
    const users = await db.collection('users').find({}).toArray();
    for (const user of users) {
      const uid = user.uid;
      const quotaTactic = user.quota?.FEAT_TACTIC || 0;
      const actualTactic = await db.collection('tactics').countDocuments({ uid, deletedAt: null });
      const match = quotaTactic === actualTactic ? '✅' : '❌';
      console.log('   ' + uid + ': quota=' + quotaTactic + ' actual=' + actualTactic + ' ' + match);
    }

    // Check all uids in tactics
    console.log('');
    console.log('7. All unique uids in tactics collection:');
    const allUids = await db.collection('tactics').distinct('uid', { deletedAt: null });
    console.log('   UIDs: ' + JSON.stringify(allUids));

    await client.close();
    console.log('');
    console.log('✅ Investigation complete!');

  } catch (err) {
    console.error('❌ Investigation failed:', err.message);
    process.exit(1);
  }
}

investigate();
