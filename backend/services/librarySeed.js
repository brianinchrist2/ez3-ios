'use strict';

const { db, _ } = require('../utils/db');
const FolderModel = require('../models/FolderModel');
const TacticModel = require('../models/TacticModel');

const DEFAULT_FOLDER_IDS   = ['dedacaec69aacc52006d7ffd13bbfb28'];
const DEFAULT_TACTIC_IDS   = ['69e36c20ca4a6fb4a25b2896'];
const DEFAULT_FOLDER_NAME  = '基本战术/BASIC';

async function loadSeedConfig() {
  try {
    const res = await db.collection('system_configs')
      .where({ key: 'library.seed.v1' })
      .limit(1)
      .get();
    if (res.data && res.data.length > 0) {
      console.log('[librarySeed] loadSeedConfig source=db value=', JSON.stringify(res.data[0].value));
      return res.data[0].value;
    }
    console.log('[librarySeed] loadSeedConfig source=fallback (no db row for key=library.seed.v1)');
  } catch (e) {
    console.warn('[librarySeed] loadSeedConfig error, using fallback:', e.message);
  }
  return { enabled: true, folderIds: DEFAULT_FOLDER_IDS, tacticIds: DEFAULT_TACTIC_IDS };
}

/**
 * Idempotent seed: checks linkId existence before creating.
 * @param {{ uid: string, openId: string, rootFolderId: string, userDocId: string }} ctx
 * @returns {Promise<{ added: string[], skipped: string[], errors: string[] }>}
 */
async function ensureLibrarySeeded({ uid, openId, rootFolderId, userDocId }) {
  console.log('[librarySeed] ENTER uid=%s openId=%s rootFolderId=%s userDocId=%s',
    uid, openId, rootFolderId, userDocId);
  try {
    if (!uid) {
      console.warn('[librarySeed] SKIP reason=missing_uid');
      return { skipped: 'missing_uid', added: [], errors: [] };
    }
    if (!rootFolderId) {
      console.warn('[librarySeed] SKIP reason=missing_rootFolderId (caller should pass user root folder id)');
      return { skipped: 'missing_rootFolderId', added: [], errors: [] };
    }

    // Fast skip when already seeded
    if (userDocId) {
      const userRes = await db.collection('users').doc(userDocId).get();
      if (userRes.data && userRes.data.hasSeededLibrary === true) {
        console.log('[librarySeed] SKIP reason=already_seeded userDocId=%s', userDocId);
        return { skipped: 'already_seeded', added: [], errors: [] };
      }
    }

    const cfg = await loadSeedConfig();
    if (!cfg.enabled) {
      console.log('[librarySeed] SKIP reason=disabled (cfg.enabled=false)');
      return { skipped: 'disabled', added: [], errors: [] };
    }

    const folderIds = Array.isArray(cfg.folderIds) ? cfg.folderIds : DEFAULT_FOLDER_IDS;
    const tacticIds = Array.isArray(cfg.tacticIds) ? cfg.tacticIds : DEFAULT_TACTIC_IDS;
    console.log('[librarySeed] plan folderIds=%j tacticIds=%j', folderIds, tacticIds);

    let hasErrors = false;
    const added   = [];
    const skipped = [];

    // ── Process each configured public folder ────────────────────────────────
    for (const srcFolderId of folderIds) {
      try {
        console.log('[librarySeed] folder BEGIN srcFolderId=%s', srcFolderId);
        const entriesRes = await db.collection('public_library')
          .where({ folderId: srcFolderId, status: 'APPROVED' })
          .limit(100)
          .get();
        const entries = (entriesRes.data || []);
        console.log('[librarySeed] folder %s public_library entries=%d', srcFolderId, entries.length);
        if (entries.length === 0) {
          console.warn('[librarySeed] folder %s SKIP reason=no_entries (no APPROVED rows in public_library for this folderId)', srcFolderId);
          skipped.push(`folder:${srcFolderId}:no_entries`);
          continue;
        }
        const approvedIds = entries.map(e => e.tacticId);

        // Idempotency: if first approved tac already exists as linkId, skip folder
        const firstId = approvedIds[0];
        const existCheck = await db.collection('tactics')
          .where({ userId: uid, linkId: firstId, deletedAt: _.exists(false) })
          .limit(1)
          .get();
        if (existCheck.data && existCheck.data.length > 0) {
          console.log('[librarySeed] folder %s SKIP reason=already_exists (linkId=%s already present for uid=%s)', srcFolderId, firstId, uid);
          skipped.push(`folder:${srcFolderId}:exists`);
          continue;
        }

        // Resolve folder name
        const folderDocRes = await db.collection('public_folders').doc(srcFolderId).get();
        const folderName = (folderDocRes.data && folderDocRes.data.name) || DEFAULT_FOLDER_NAME;
        console.log('[librarySeed] folder %s resolved name="%s"', srcFolderId, folderName);

        // Create user-side subfolder
        const newFolderId = await FolderModel.create({
          uid,
          _openid: openId,
          userId: uid,
          name: folderName,
          parentId: rootFolderId,
        });
        await FolderModel.addChild(rootFolderId, newFolderId, 'folders');
        console.log('[librarySeed] folder %s created user subfolder id=%s under rootFolderId=%s', srcFolderId, newFolderId, rootFolderId);

        // Create linkId tactics for each approved source
        const sources = await TacticModel.getByIds(approvedIds);
        console.log('[librarySeed] folder %s resolved %d source tactics (requested %d)', srcFolderId, sources.length, approvedIds.length);
        let folderAddedCount = 0;
        for (const src of sources) {
          try {
            const { id } = await TacticModel.create({
              uid,
              userId: uid,
              title: src.title,
              type: src.type || '5v5',
              linkId: src._id,
              sceneData: null,
              previewColor: src.previewColor || '#00F5FF',
              thumbnailUrl: src.thumbnailUrl || '',
              folderId: newFolderId,
              allowCopy: false,
            });
            await FolderModel.addChild(newFolderId, id, 'tactics');
            added.push(id);
            folderAddedCount++;
          } catch (err) {
            console.warn('[librarySeed] folder %s tactic %s create failed: %s', srcFolderId, src._id, err.message);
            hasErrors = true;
          }
        }
        console.log('[librarySeed] folder %s DONE added=%d errors=%s', srcFolderId, folderAddedCount, hasErrors);
      } catch (err) {
        console.warn('[librarySeed] folder %s FAILED: %s', srcFolderId, err.message);
        hasErrors = true;
      }
    }

    // ── Process standalone tactics ────────────────────────────────────────────
    for (const srcTacticId of tacticIds) {
      try {
        console.log('[librarySeed] tactic BEGIN srcTacticId=%s', srcTacticId);
        const existCheck = await db.collection('tactics')
          .where({ userId: uid, linkId: srcTacticId, deletedAt: _.exists(false) })
          .limit(1)
          .get();
        if (existCheck.data && existCheck.data.length > 0) {
          console.log('[librarySeed] tactic %s SKIP reason=already_exists (linkId already present for uid=%s)', srcTacticId, uid);
          skipped.push(`tactic:${srcTacticId}:exists`);
          continue;
        }

        const srcs = await TacticModel.getByIds([srcTacticId]);
        const src = srcs && srcs[0];
        if (!src) {
          console.warn('[librarySeed] tactic %s SKIP reason=source_not_found (TacticModel.getByIds returned empty)', srcTacticId);
          skipped.push(`tactic:${srcTacticId}:not_found`);
          continue;
        }

        const { id } = await TacticModel.create({
          uid,
          userId: uid,
          title: src.title,
          type: src.type || '5v5',
          linkId: src._id,
          sceneData: null,
          previewColor: src.previewColor || '#00F5FF',
          thumbnailUrl: src.thumbnailUrl || '',
          folderId: rootFolderId,
          allowCopy: false,
        });
        await FolderModel.addChild(rootFolderId, id, 'tactics');
        added.push(id);
        console.log('[librarySeed] tactic %s CREATED linkId=%s newId=%s title="%s"', srcTacticId, src._id, id, src.title);
      } catch (err) {
        console.warn('[librarySeed] tactic %s FAILED: %s', srcTacticId, err.message);
        hasErrors = true;
      }
    }

    // Flip hasSeededLibrary only when zero errors occurred
    if (!hasErrors && userDocId) {
      await db.collection('users').doc(userDocId).update({ data: { hasSeededLibrary: true } });
      console.log('[librarySeed] flipped users.%s.hasSeededLibrary=true', userDocId);
    } else if (hasErrors) {
      console.warn('[librarySeed] NOT flipping hasSeededLibrary — errors occurred (will retry on next login)');
    }

    const result = { added, skipped, errors: hasErrors ? ['partial_failure'] : [] };
    console.log('[librarySeed] DONE uid=%s added=%d skipped=%j errors=%j',
      uid, added.length, skipped, result.errors);
    return result;
  } catch (err) {
    console.error('[librarySeed] FATAL uid=%s msg=%s stack=%s', uid, err.message, err.stack);
    return { added: [], skipped: [], errors: [err.message] };
  }
}

module.exports = { ensureLibrarySeeded, loadSeedConfig };
