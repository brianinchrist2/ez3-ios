/**
 * Seed Script: clip-classification template
 * Inserts a minimal prompt into system_configs.AI_ANALYSIS_TEMPLATES.
 * Run once: node scripts/seed-clip-classification-template.js
 */
require('dotenv').config();
const { MongoClient } = require('mongodb');

const CLIP_TEMPLATE = {
  id: 'clip-classification',
  name: 'Clip Classification (Tournament HUD)',
  content: `You are a sports video classifier. Classify the provided video into exactly one of these categories:

- "Game": formal or scrimmage match footage — multiple players in opposition, scoreboard visible, or clear game-play context (including team drills with opposition)
- "Drill": training, practice, or skill demonstration with no meaningful opposition
- "Else": anything else — selfies, scenery, food, screenshots, static images, animations, unclear content, or non-sport footage

Output STRICT JSON only. No other text, no markdown, no explanation:
{ "category": "Game" | "Drill" | "Else" }

Rule: When in doubt, prefer "Else" over misclassifying non-sport content as "Game".`,
  language: 'en',
  createdAt: new Date().toISOString()
};

async function main() {
  const uri = process.env.MONGO_URI;
  if (!uri) {
    console.error('[seed] MONGO_URI not set in environment');
    process.exit(1);
  }

  const client = new MongoClient(uri);
  try {
    await client.connect();
    const db = client.db();
    const col = db.collection('system_configs');

    const existing = await col.findOne({ key: 'AI_ANALYSIS_TEMPLATES' });
    if (!existing) {
      console.error('[seed] AI_ANALYSIS_TEMPLATES config not found in system_configs');
      process.exit(1);
    }

    const templates = existing.templates || [];
    const alreadyExists = templates.some(t => t.id === 'clip-classification');

    if (alreadyExists) {
      await col.updateOne(
        { key: 'AI_ANALYSIS_TEMPLATES', 'templates.id': 'clip-classification' },
        { $set: { 'templates.$': CLIP_TEMPLATE } }
      );
      console.log('[seed] clip-classification template updated.');
    } else {
      await col.updateOne(
        { key: 'AI_ANALYSIS_TEMPLATES' },
        { $push: { templates: CLIP_TEMPLATE } }
      );
      console.log('[seed] clip-classification template inserted.');
    }

    const after = await col.findOne({ key: 'AI_ANALYSIS_TEMPLATES' });
    const inserted = after.templates?.find(t => t.id === 'clip-classification');
    if (inserted) {
      console.log('[seed] Verified — template present:', JSON.stringify(inserted, null, 2));
    } else {
      console.error('[seed] Verification failed — template not found after upsert');
      process.exit(1);
    }
  } finally {
    await client.close();
  }
}

main().catch(err => {
  console.error('[seed] Fatal error:', err.message);
  process.exit(1);
});
