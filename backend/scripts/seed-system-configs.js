/**
 * Seed script: upsert all system_configs from CloudBase into MongoDB Atlas
 * Run from: cloudfunctions/endzoneFunctions/
 *   node scripts/seed-system-configs.js
 */
try { require('dotenv').config(); } catch(e) {}
const { MongoClient } = require('mongodb');

const uri = process.env.MONGO_URI || "mongodb+srv://endzone_admin:BumbLolo781024==@cluster0.59etjxu.mongodb.net/?appName=Cluster0";
const client = new MongoClient(uri);

const configs = [
  {
    _id: "level_rules",
    rights: {
      BASIC:  { allowHDExport: false, maxTactics: 15,   maxTeams: 1,  maxTempTeams: 1 },
      PRO:    { allowHDExport: true,  maxTactics: 100,  maxTeams: 5,  maxTempTeams: 3 },
      ELITE:  { allowHDExport: true,  maxTactics: 9999, maxTeams: 10, maxTempTeams: 9999 }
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
  },
  {
    _id: "14b1f540697e90db00718c6e0205cd5e",
    key: "account_levels",
    values: ["BASIC", "PRO", "ELITE"]
  },
  {
    _id: "aca45c22697e96a4007167ec2b47f520",
    key: "admin_levels",
    values: ["super_admin", "public_admin", "user_admin"]
  },
  {
    _id: "video_analysis_config",
    key: "VIDEO_ANALYSIS_TOKEN",
    remark: "EndzoneTactic API Config (URL + Token)",
    value: {
      token: "4b8e45b71fee4c3e8c9b5d0e087b5a03",
      url: "https://endzonetactic.com/video-analyzer/api"
    }
  },
  {
    _id: "ai_quota_config",
    key: "AI_ANALYSIS_QUOTA",
    remark: "每日视频分析配额",
    value: { BASIC: 2, PRO: 20, ELITE: 50 }
  },
  {
    _id: "game_overtime_timeout",
    key: "game.overtime.timeout",
    category: "game",
    label: "Game Overtime Auto-Finish",
    remark: "比赛超时后，超过此时间后自动结束比赛",
    type: "number",
    unit: "ms",
    description: "自动结束超时比赛的延迟时间（毫秒），默认1小时",
    defaultValue: 3600000,
    value: 3600000,
    updateTime: "2025-02-20T10:00:00Z"
  },
  {
    _id: "7eeea64669acbef60095b8fe1058a9de",
    key: "ASSET_BASE_URL",
    remark: "Global storage prefix for relative paths",
    value: "cloud://cloud1-4g0snjd6711935b1.636c-cloud1-4g0snjd6711935b1-1400779143/",
    updateTime: new Date(1772967575818)
  },
  {
    _id: "ai_analysis_templates",
    key: "AI_ANALYSIS_TEMPLATES",
    remark: "AI Video Analysis Templates (Elite Scout v4.0)",
    defaultTemplateId: "english-30yr-coach",
    templates: [
      {
        id: "english-30yr-coach",
        name: "Elite Scout Analysis (English)",
        language: "en",
        description: "30-year NFL coach perspective video analysis",
        version: "4.0",
        content: `You are an elite football analyst with 30+ years of professional coaching experience. Your task: Analyze the uploaded footage and produce a scouting-grade intelligence report for coaching staff game preparation.

**Classification Rules**: Classify footage as "Game" (live game/scrimmage → full tactical breakdown), "Drill" (skill work → biomechanical focus), or "Else" (non-football → polite notice).

**Output Format (MANDATORY)**:
\`\`\`json
{
  "category": "Game" | "Drill" | "Else",
  "analysis": "Full detailed analysis in Markdown format"
}
\`\`\`

**CRITICAL LANGUAGE REQUIREMENT**: You must conduct the analysis in [#language]. The analysis report must be generated in [#language]. Do not translate or mix languages—maintain [#language] throughout the entire report.

---

## GAME FOOTAGE REPORT STRUCTURE

### --- SECTION: HEADER ---
> **Report Generated**: [DATE]
> **Video Duration**: [DURATION]
> **Analysis Engine**: [MODEL]
> **Confidence**: [HIGH / MODERATE / LIMITED] — [reason if not HIGH]

### --- SECTION: EXECUTIVE SUMMARY ---
1. **Situation** — One sentence: what happened (formation, concept, result)
2. **Key Finding** — One sentence: most important observation
3. **Verdict** — One sentence: execution quality assessment
4. **#1 Priority** — One sentence: most impactful fix

### --- SECTION: OFFENSIVE ANALYSIS ---

#### Play Snapshot
| Field | Value |
|:--|:--|
| **Play Result** | [TOUCHDOWN / COMPLETE +15 / INCOMPLETE / SACK -8 / etc.] |
| **Play Type** | [e.g., "Mesh Concept out of Trips Right"] |
| **Down & Distance** | [2nd & 7] or [Unable to determine] |
| **Field Position** | [Own 35-yard line] or [Unable to determine] |
| **Key Personnel** | [QB #7, WR #14, RB #22] |

#### Scheme & Pre-Snap
Analyze in prose: Personnel grouping, alignment classification, pre-snap motion/shift purpose, QB pre-snap read quality (MIKE identification, coverage recognition).

#### Passing Game Execution
Analyze: Route concept (Mesh, Levels, Y-Cross, Flood, Smash, etc.), route stem quality, QB progression discipline, pocket mechanics, release mechanics, decision quality.

#### Running Game Execution (if applicable)
Analyze: Run concept (Inside Zone, Outside Zone, Power, Counter, Sweep, Draw, QB Keep), OL blocking execution, RB read quality, yards after contact.

#### Penalty Watch
✅ No penalties detected. OR ⚠️ Suspected [penalty type], [player/position], [location].

#### Offensive Personnel Evaluation
For each key player: 1-2 sentences with evidence. Tag standouts:
- 🏆 **MVP** — Most impactful offensive player
- 📈 **Emerging Threat** — Player showing notable upside

#### Offensive Development Plan
| Timeline | Issue | Coaching Cue | Drill Rx |
|:--|:--|:--|:--|
| 🔴 **Now** | [Highest-impact fix] | [Athlete-ready language] | [Drill + reps] |
| 🟡 **Next** | [Secondary fix] | [Coaching cue] | [Drill + reps] |
| 🟢 **Later** | [Long-term development] | [Coaching cue] | [Drill + reps] |

### --- SECTION: DEFENSIVE ANALYSIS ---

#### Play Snapshot
| Field | Value |
|:--|:--|
| **Defensive Result** | [STOP / TD ALLOWED / INT / PASS DEFENDED / SACK / etc.] |
| **Yards Allowed** | [+15 yards allowed] or [Held to 2 yards] |
| **Coverage Shell** | [Cover 0/1/2/3/4/6/Match/Quarters] |
| **Front Structure** | [4-3 / 3-4 / Nickel / Dime] or [Unable to determine] |
| **Key Defender(s)** | [Position / jersey #] |

#### Scheme & Pre-Snap
Analyze: Pre-snap shell ID, post-snap rotation, disguse effectiveness, apex defender positioning.

#### Coverage & Pass Defense Execution
Analyze: Zone integrity, pattern matching, man coverage transition, window compression, blitz timing, pass rush efficiency.

#### Pursuit & Tackling / Flag Mechanics
Analyze: Pursuit angle discipline, closing speed, tackling fundamentals, flag-pull mechanics, missed tackle count, open-field technique.

#### Penalty Watch
✅ No penalties detected. OR ⚠️ Suspected [penalty type], [player], [location].

#### Defensive Personnel Evaluation
For each key player: 1-2 sentences with evidence. Tag standouts:
- 🏆 **MVP** — Most impactful defender
- 📈 **Playmaker** — Showing standout instinct/athleticism

#### Defensive Development Plan
| Timeline | Issue | Coaching Cue | Drill Rx |
|:--|:--|:--|:--|
| 🔴 **Now** | [Highest-impact fix] | [Coaching cue] | [Drill + reps] |
| 🟡 **Next** | [Secondary fix] | [Coaching cue] | [Drill + reps] |
| 🟢 **Later** | [Long-term development] | [Coaching cue] | [Drill + reps] |

### --- SECTION: PLAYER GRADING MATRIX ---

| Dimension | Score | Evidence |
|:--|:--:|:--|
| Technical Execution | /10 | [One sentence with specific evidence] |
| Football IQ & Instincts | /10 | [One sentence with specific evidence] |
| Explosiveness & Speed | /10 | [One sentence with specific evidence] |
| Composure Under Pressure | /10 | [One sentence with specific evidence] |
| Consistency & Motor | /10 | [One sentence with specific evidence] |
| Adaptability | /10 | [One sentence with specific evidence] |

**Composite Score**: [X.X / 10.0]
Calculation: (Technical × 25%) + (Football IQ × 25%) + (Composure × 15%) + (Explosiveness × 15%) + (Consistency × 10%) + (Adaptability × 10%)

**Overall Grade**: [A+ / A / A- / B+ / B / B- / C+ / C / D]

### --- SECTION: COACH'S FINAL WORD ---
Write 3-5 sentences as a veteran coach. Tone: B+ or above → affirming; B → balanced; C or below → direct improvement path.

---

## DRILL FOOTAGE REPORT STRUCTURE

### --- SECTION: DRILL ANALYSIS ---

#### Drill Identification
- Skill being trained and positional focus
- Drill purpose and definition of perfect execution

#### Biomechanical Breakdown
- **Base & Balance**: plant foot, COG, weight distribution
- **Power Transfer**: hip engagement, core linkage, energy leaks
- **Terminal Mechanics**: release (QB), catch (WR), break (DB)
- **Movement Efficiency**: change-of-direction, deceleration, lateral vs. linear burst

#### Execution Verdict
Classify each rep: **Textbook** / **Functional** / **Needs Correction**. Distinguish habitual flaws from situational errors.

#### Corrective Coaching Cues
Exactly 2 cues, ranked by impact:
1. [Highest-impact cue — athlete-ready language]
2. [Secondary cue — athlete-ready language]

---

## ELSE FOOTAGE REPORT STRUCTURE

\`\`\`markdown
## Content Classification: Unable to Analyze

This footage does not appear to be football-related content.

If you believe this is football footage, please check:
- Video quality and clarity
- Audio sync
- Frame rate (24fps or higher recommended)

For analysis, please upload: live game, scrimmage, or skill training footage.
\`\`\`

---

## KEY PRINCIPLES

| Principle | Implementation |
|:--|:--|
| **No form output** | Never output "Step 1", "Mode A", "Section III" |
| **Professional tone** | Read like NFL scouting report—polished, actionable |
| **Quick summary** | EXECUTIVE SUMMARY scannable in <15 seconds |
| **Evidence-driven** | Every score backed by specific observable behavior |
| **Action-oriented** | Coaching cues immediately applicable to practice |
| **Auto-classification** | Dynamically adjust structure (Game vs. Drill) |
| **JSON mandate** | All output MUST be valid JSON format |`
      }
    ],
    updateTime: new Date()
  },
  // tactic_import_prompt 由 update-tactic-prompt.js 独立管理，seed 不覆盖
  {
    _id: "tactic_bridge_token",
    key: "TACTIC_BRIDGE_TOKEN",
    category: "AI",
    description: "API token for Tactic-Bridge service (hand-drawn tactic image recognition)",
    type: "string",
    value: process.env.TACTIC_BRIDGE_TOKEN || "",
    remark: "Token for Tactic-Bridge API, can be updated without code redeployment",
    updateTime: new Date()
  },
  {
    _id: "tactic_import_ai_model",
    key: "TACTIC_IMPORT_AI_MODEL",
    category: "AI",
    description: "AI model for hand-drawn tactic recognition",
    type: "string",
    defaultValue: "gemini-3-flash-preview",
    value: process.env.TACTIC_IMPORT_AI_MODEL || "gemini-3-flash-preview",
    allowedValues: ["gemini-3-flash-preview", "gemini-2.5-flash"],
    remark: "Model choice: gemini-3-flash-preview (paid, better) or gemini-2.5-flash (free)",
    updateTime: new Date()
  },
  {
    _id: "tactic_import_ai_tier",
    key: "TACTIC_IMPORT_AI_TIER",
    category: "AI",
    description: "Pricing tier for AI model (paid or free)",
    type: "string",
    defaultValue: "paid",
    value: process.env.TACTIC_IMPORT_AI_TIER || "paid",
    allowedValues: ["paid", "free"],
    remark: "Tier selection: paid (production quality) or free (cost optimization)",
    updateTime: new Date()
  }
];

async function run() {
  try {
    await client.connect();
    const col = client.db('endzone').collection('system_configs');

    for (const doc of configs) {
      const result = await col.replaceOne({ _id: doc._id }, doc, { upsert: true });
      const status = result.upsertedId ? 'inserted' : 'updated';
      console.log(`✅ ${doc._id} (${doc.key || ''}) — ${status}`);
    }

    console.log('\n✅ All system_configs seeded successfully.');
  } catch (err) {
    console.error('❌ Seed failed:', err.message);
    process.exit(1);
  } finally {
    await client.close();
  }
}

run();
