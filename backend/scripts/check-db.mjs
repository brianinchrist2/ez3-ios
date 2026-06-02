/**
 * check-db.mjs - one-off diagnostic: check what's in system_configs
 * Run: MONGO_URI="..." node scripts/check-db.mjs
 */
import { MongoClient } from 'mongodb';

const MONGO_URI = process.env.MONGO_URI;
const client = new MongoClient(MONGO_URI, { serverSelectionTimeoutMS: 15000 });

try {
  await client.connect();
  const db = client.db('endzone');

  // Check system_configs
  const configs = await db.collection('system_configs').find({}).toArray();
  console.log('\n=== system_configs IDs ===');
  configs.forEach(c => console.log(' -', c._id));

  // Check feature_registry specifically
  const featureReg = await db.collection('system_configs').findOne({ _id: 'feature_registry' });
  console.log('\n=== feature_registry ===');
  if (!featureReg) {
    console.log('NOT FOUND — this is why tactic.save fails!');
  } else {
    const features = featureReg.features || {};
    console.log('features keys:', Object.keys(features));
    if (features.FEAT_TACTIC) {
      console.log('FEAT_TACTIC:', JSON.stringify(features.FEAT_TACTIC, null, 2));
    } else {
      console.log('FEAT_TACTIC: NOT FOUND in features');
    }
  }

  // Check test user
  const testUser = await db.collection('users').findOne({ uid: 'test-ios-user-001' });
  console.log('\n=== test user ===');
  if (!testUser) {
    console.log('NOT FOUND');
  } else {
    console.log('uid:', testUser.uid, '| account_level:', testUser.account_level, '| end_date:', testUser.end_date);
  }
} catch (err) {
  console.error('Error:', err.message);
} finally {
  await client.close();
}
