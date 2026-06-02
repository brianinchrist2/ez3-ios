/**
 * Utility: Update TACTIC_IMPORT_PROMPT in system_configs directly
 * Run from: cloudfunctions/endzoneFunctions/
 *   node scripts/update-tactic-prompt.js [--prompt <path>] [--reset]
 *
 * Examples:
 *   # Update from file
 *   node scripts/update-tactic-prompt.js --prompt ./prompt.txt
 *
 *   # Reset to default (from TACTIC_SCAN_PROMPT_DEFAULT)
 *   node scripts/update-tactic-prompt.js --reset
 *
 *   # View current prompt in database
 *   node scripts/update-tactic-prompt.js --view
 */

try { require('dotenv').config(); } catch(e) {}

const fs = require('fs');
const path = require('path');
const { MongoClient } = require('mongodb');

const uri = process.env.MONGO_URI || "mongodb+srv://endzone_admin:BumbLolo781024==@cluster0.59etjxu.mongodb.net/?appName=Cluster0";
const client = new MongoClient(uri);

// Default prompt (same as in tactic.js)
const TACTIC_SCAN_PROMPT_DEFAULT = `You are analyzing a hand-drawn American football play diagram.
Output ONLY strict RFC 8259 JSON format. ALL property names MUST be double-quoted.
Do NOT use: single quotes, unquoted keys, JavaScript comments, trailing commas, or markdown fences.

COORDINATE SYSTEM:
- x: 0.0 = left image edge, 1.0 = right image edge
- y: 0.0 = top image edge, 1.0 = bottom image edge

REQUIRED FIELDS:
- los_y_normalized: y-coordinate of the line of scrimmage (horizontal line), 0.0-1.0
- attack_direction: direction offense attacks ("up" | "down" | "left" | "right")

PLAYER ID RULES FOR 5v5 — use POSITION, not the written label:

  o_qb (Quarterback):
    - The ONLY player whose y is significantly BELOW the line of scrimmage (in backfield)
    - Regardless of written label: "Q", "QB", "O", dot, or any symbol

  o_c (Center):
    - The player ON the line of scrimmage closest to the HORIZONTAL MIDPOINT of all LOS players
    - Look for the ball symbol (small oval/dot) at this player's position
    - isCenter: true must be set for this player

  o_x: Leftmost player on the line of scrimmage
  o_y: Second from left on the line of scrimmage
  o_z: Players to the RIGHT of center on the line

ROUTE SHAPES: go | out | in | curl | cross | slant | flat | screen

Example (STRICT JSON format - study this):
{"tacticType":"5v5","formation":"spread","attack_direction":"up","los_y_normalized":0.44,"players":[{"id":"o_x","label":"Y","x":0.28,"y":0.42,"isCenter":false,"route":{"shape":"curl","points":[{"x":0.28,"y":0.42},{"x":0.35,"y":0.30},{"x":0.24,"y":0.26}]}},{"id":"o_c","label":"C","x":0.50,"y":0.44,"isCenter":true,"route":null},{"id":"o_qb","label":"Q","x":0.48,"y":0.70,"isCenter":false,"route":null}],"pass":{"from":"o_qb","to":"o_x","points":[{"x":0.48,"y":0.70},{"x":0.24,"y":0.26}]},"notes":"flood concept left"}`;

const args = process.argv.slice(2);

async function run() {
  try {
    await client.connect();
    const col = client.db('endzone').collection('system_configs');

    const action = args[0];

    if (action === '--view') {
      // View current prompt
      const doc = await col.findOne({ _id: 'tactic_import_prompt' });
      if (doc && doc.value) {
        console.log('📋 Current TACTIC_IMPORT_PROMPT:');
        console.log('─'.repeat(80));
        console.log(doc.value);
        console.log('─'.repeat(80));
        console.log(`✅ Length: ${doc.value.length} chars`);
      } else {
        console.log('❌ tactic_import_prompt not found in system_configs');
      }
    } else if (action === '--reset') {
      // Reset to default
      const result = await col.replaceOne(
        { _id: 'tactic_import_prompt' },
        {
          _id: 'tactic_import_prompt',
          key: 'TACTIC_IMPORT_PROMPT',
          category: 'AI',
          description: 'Prompt for hand-drawn tactic recognition using Gemini models',
          type: 'string',
          value: TACTIC_SCAN_PROMPT_DEFAULT,
          remark: 'Reset to default via update-tactic-prompt.js',
          updateTime: new Date()
        },
        { upsert: true }
      );
      console.log(`✅ TACTIC_IMPORT_PROMPT reset to default`);
      console.log(`   Matched: ${result.matchedCount}, Upserted: ${result.upsertedId ? 'yes' : 'no'}`);
    } else if (action === '--prompt') {
      // Update from file
      const promptPath = args[1];
      if (!promptPath) {
        console.error('❌ --prompt requires a file path');
        process.exit(1);
      }

      const fullPath = path.resolve(promptPath);
      if (!fs.existsSync(fullPath)) {
        console.error(`❌ File not found: ${fullPath}`);
        process.exit(1);
      }

      const newPrompt = fs.readFileSync(fullPath, 'utf-8').trim();
      const result = await col.replaceOne(
        { _id: 'tactic_import_prompt' },
        {
          _id: 'tactic_import_prompt',
          key: 'TACTIC_IMPORT_PROMPT',
          category: 'AI',
          description: 'Prompt for hand-drawn tactic recognition using Gemini models',
          type: 'string',
          value: newPrompt,
          remark: `Updated from ${promptPath} via update-tactic-prompt.js`,
          updateTime: new Date()
        },
        { upsert: true }
      );
      console.log(`✅ TACTIC_IMPORT_PROMPT updated from ${promptPath}`);
      console.log(`   Length: ${newPrompt.length} chars`);
      console.log(`   Matched: ${result.matchedCount}, Upserted: ${result.upsertedId ? 'yes' : 'no'}`);
    } else {
      console.log('Usage:');
      console.log('  node scripts/update-tactic-prompt.js --view          View current prompt');
      console.log('  node scripts/update-tactic-prompt.js --reset         Reset to default');
      console.log('  node scripts/update-tactic-prompt.js --prompt <path> Update from file');
    }

  } catch (err) {
    console.error('❌ Error:', err.message);
    process.exit(1);
  } finally {
    await client.close();
  }
}

run();
