/**
 * seed-test-user.mjs
 * Inserts a test user into MongoDB Atlas so backend tests can pass.
 * Run: MONGO_URI="..." node scripts/seed-test-user.mjs
 */
import { MongoClient } from 'mongodb';

const MONGO_URI = process.env.MONGO_URI;
if (!MONGO_URI) {
  console.error('Error: MONGO_URI not set');
  process.exit(1);
}

const TEST_UID = 'test-ios-user-001';

const testUser = {
  _id: TEST_UID,
  uid: TEST_UID,
  account_level: 'TRIAL',
  end_date: '2027-12-31',
  profile: { nickName: 'iOS Test User' },
  identities: { apple: 'test-apple-sub-001' },
  invite_code: 'test01',
  createTime: new Date('2026-01-01T00:00:00Z'),
  updateTime: new Date('2026-01-01T00:00:00Z'),
};

const client = new MongoClient(MONGO_URI, { serverSelectionTimeoutMS: 15000 });

try {
  await client.connect();
  console.log('Connected to MongoDB Atlas');

  const db = client.db('endzone');
  const users = db.collection('users');

  const existing = await users.findOne({ uid: TEST_UID });
  if (existing) {
    console.log(`Test user already exists: uid=${TEST_UID}`);
  } else {
    await users.insertOne(testUser);
    console.log(`Test user inserted: uid=${TEST_UID}, account_level=TRIAL, end_date=2027-12-31`);
  }
} catch (err) {
  console.error('Error:', err.message);
  process.exit(1);
} finally {
  await client.close();
}
