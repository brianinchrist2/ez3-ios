/**
 * Utility: Manage AI configuration in system_configs
 * Run from: cloudfunctions/endzoneFunctions/
 *
 *   node scripts/manage-ai-config.js --view
 *   node scripts/manage-ai-config.js --set-model <model-name>
 *   node scripts/manage-ai-config.js --set-tier <paid|free>
 *   node scripts/manage-ai-config.js --set-token <token-value>
 *   node scripts/manage-ai-config.js --reset
 *
 * Examples:
 *   node scripts/manage-ai-config.js --view
 *   node scripts/manage-ai-config.js --set-model gemini-2.5-flash
 *   node scripts/manage-ai-config.js --set-tier free
 *   node scripts/manage-ai-config.js --set-token abc123xyz
 *   node scripts/manage-ai-config.js --reset
 */

try { require('dotenv').config(); } catch(e) {}

const { MongoClient } = require('mongodb');

const uri = process.env.MONGO_URI || "mongodb+srv://endzone_admin:BumbLolo781024==@cluster0.59etjxu.mongodb.net/?appName=Cluster0";
const client = new MongoClient(uri);

const DEFAULT_CONFIG = {
  model: 'gemini-3-flash-preview',
  tier: 'paid',
  token: process.env.TACTIC_BRIDGE_TOKEN || 'placeholder'
};

async function run() {
  try {
    await client.connect();
    const col = client.db('endzone').collection('system_configs');

    const action = process.argv[2];
    const value = process.argv[3];

    if (action === '--view') {
      // View all three configs
      const [modelRes, tierRes, tokenRes] = await Promise.all([
        col.findOne({ _id: 'tactic_import_ai_model' }),
        col.findOne({ _id: 'tactic_import_ai_tier' }),
        col.findOne({ _id: 'tactic_bridge_token' })
      ]);

      console.log('📋 Current AI Configuration:');
      console.log('─'.repeat(80));
      console.log(`  Model: ${modelRes?.value || 'NOT SET'}`);
      console.log(`  Tier:  ${tierRes?.value || 'NOT SET'}`);
      console.log(`  Token: ${tokenRes?.value ? '***' + tokenRes.value.slice(-4) : 'NOT SET'}`);
      console.log('─'.repeat(80));

    } else if (action === '--set-model') {
      if (!value) {
        console.error('❌ --set-model requires a model name');
        process.exit(1);
      }
      const allowed = ['gemini-3-flash-preview', 'gemini-2.5-flash'];
      if (!allowed.includes(value)) {
        console.error(`❌ Model must be one of: ${allowed.join(', ')}`);
        process.exit(1);
      }
      await col.updateOne(
        { _id: 'tactic_import_ai_model' },
        { $set: { value, updateTime: new Date() } }
      );
      console.log(`✅ AI model set to: ${value}`);

    } else if (action === '--set-tier') {
      if (!value) {
        console.error('❌ --set-tier requires a tier (paid or free)');
        process.exit(1);
      }
      if (!['paid', 'free'].includes(value)) {
        console.error('❌ Tier must be either "paid" or "free"');
        process.exit(1);
      }
      await col.updateOne(
        { _id: 'tactic_import_ai_tier' },
        { $set: { value, updateTime: new Date() } }
      );
      console.log(`✅ AI tier set to: ${value}`);

    } else if (action === '--set-token') {
      if (!value) {
        console.error('❌ --set-token requires a token value');
        process.exit(1);
      }
      await col.updateOne(
        { _id: 'tactic_bridge_token' },
        { $set: { value, updateTime: new Date() } }
      );
      console.log(`✅ Tactic-Bridge token updated (length: ${value.length})`);

    } else if (action === '--reset') {
      // Reset all three to defaults
      await Promise.all([
        col.updateOne(
          { _id: 'tactic_import_ai_model' },
          { $set: { value: DEFAULT_CONFIG.model, updateTime: new Date() } }
        ),
        col.updateOne(
          { _id: 'tactic_import_ai_tier' },
          { $set: { value: DEFAULT_CONFIG.tier, updateTime: new Date() } }
        ),
        col.updateOne(
          { _id: 'tactic_bridge_token' },
          { $set: { value: DEFAULT_CONFIG.token, updateTime: new Date() } }
        )
      ]);
      console.log(`✅ All AI configs reset to defaults`);

    } else {
      console.log('Usage:');
      console.log('  node scripts/manage-ai-config.js --view                  View all AI configs');
      console.log('  node scripts/manage-ai-config.js --set-model <name>      Set AI model');
      console.log('  node scripts/manage-ai-config.js --set-tier <paid|free>  Set pricing tier');
      console.log('  node scripts/manage-ai-config.js --set-token <token>     Set Tactic-Bridge token');
      console.log('  node scripts/manage-ai-config.js --reset                 Reset to defaults');
      console.log('');
      console.log('Allowed models: gemini-3-flash-preview, gemini-2.5-flash');
    }

  } catch (err) {
    console.error('❌ Error:', err.message);
    process.exit(1);
  } finally {
    await client.close();
  }
}

run();
