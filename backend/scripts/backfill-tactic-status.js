/**
 * Phase 0 Migration: Backfill tactic status field
 * 
 * Adds status: 'ACTIVE' to all tactics where:
 * - deletedAt === null (not soft-deleted)
 * - status field does not exist (not already set)
 * 
 * This ensures the UPMS status field migration is complete before
 * deploying the new permission system.
 * 
 * Run from: cloudfunctions/endzoneFunctions/
 *   node scripts/backfill-tactic-status.js
 * 
 * Idempotent: Safe to run multiple times (no-op if status already set)
 */
try { require('dotenv').config(); } catch(e) {}
const { MongoClient } = require('mongodb');

const uri = process.env.MONGO_URI || 'mongodb+srv://endzone_admin:BumbLolo781024==@cluster0.59etjxu.mongodb.net/?appName=Cluster0';
const client = new MongoClient(uri);

const DB_NAME = 'endzone';

async function backfillTacticStatus() {
  console.log('🚀 Starting tactic status backfill...');
  console.log(`   MongoDB: ${uri.substring(0, 50)}...`);
  console.log(`   Database: ${DB_NAME}`);
  console.log('');
  
  try {
    await client.connect();
    const db = client.db(DB_NAME);
    
    // Count tactics that need status backfill
    const tacticsNeedingStatus = await db.collection('tactics').countDocuments({
      deletedAt: null,
      status: { $exists: false }
    });
    
    const totalActiveTactics = await db.collection('tactics').countDocuments({
      deletedAt: null
    });
    
    const tacticsWithStatus = await db.collection('tactics').countDocuments({
      deletedAt: null,
      status: { $exists: true }
    });
    
    console.log(`📊 Tactic status summary (deletedAt === null):`);
    console.log(`   - Total active tactics: ${totalActiveTactics}`);
    console.log(`   - Already has status field: ${tacticsWithStatus}`);
    console.log(`   - Needs status backfill: ${tacticsNeedingStatus}`);
    console.log('');
    
    if (tacticsNeedingStatus === 0) {
      console.log('✅ No tactics need status backfill. Migration already complete.');
      await client.close();
      return;
    }
    
    // Perform the backfill update
    // Using updateMany with $set to add status: 'ACTIVE'
    // Only affects documents where deletedAt === null AND status doesn't exist
    const result = await db.collection('tactics').updateMany(
      {
        deletedAt: null,
        status: { $exists: false }
      },
      {
        $set: { status: 'ACTIVE' }
      }
    );
    
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    console.log('📈 Migration Result');
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    console.log(`   ✅ Matched: ${result.matchedCount}`);
    console.log(`   ✅ Modified: ${result.modifiedCount}`);
    console.log('');
    
    if (result.matchedCount !== result.modifiedCount) {
      console.log('⚠️  Warning: Some documents were matched but not modified.');
      console.log('   This may indicate concurrent modifications.');
    }
    
    // Verification query
    console.log('🔍 Running verification...');
    const verifyCount = await db.collection('tactics').countDocuments({
      deletedAt: null,
      status: 'ACTIVE'
    });
    
    console.log(`   Active tactics with status='ACTIVE': ${verifyCount}`);
    
    // Sample some updated tactics
    if (result.modifiedCount > 0) {
      const samples = await db.collection('tactics').find({
        deletedAt: null,
        status: 'ACTIVE'
      }).limit(3).toArray();
      
      console.log('');
      console.log('   Sample updated tactics (first 3):');
      samples.forEach(t => {
        console.log(`   - ${t._id}: status='${t.status}', name='${t.name || '(unnamed)'}'`);
      });
    }
    
    console.log('');
    console.log('✅ Tactic status backfill complete!');
    
  } catch (err) {
    console.error('❌ Migration failed:', err.message);
    process.exit(1);
  } finally {
    await client.close();
  }
}

backfillTacticStatus();
