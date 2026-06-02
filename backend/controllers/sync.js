/**
 * File Name: sync.js
 * File Path: cloudfunctions/endzoneFunctions/controllers/sync.js
 * Description: 增量同步控制器。提供 sync.pull 接口，
 *              返回指定时间戳之后变更的文档（元数据级别，不含 sceneData）。
 */
const { cloud, db, _ } = require('../utils/db');
const { getUid } = require('../utils/helpers');
const TacticModel = require('../models/TacticModel');

const MAX_TEAM_IDS = 20; // _.in() / _.or() 安全上限

/**
 * sync.pull 增量拉取
 * 入参: { collections: string[], since: number }
 * 出参: { success, changes, cursor: null, serverTime }
 */
const pull = async (event) => {
  const wxContext = cloud.getWXContext();
  try {
    const uid = getUid();
    const { collections = [], since = 0 } = event;
    const sinceDate = since ? new Date(since) : new Date(0);

    const result = {};

    // ── tactics ──────────────────────────────────────────
    if (collections.includes('tactics')) {
      const rows = await TacticModel.listChangedSince(uid, sinceDate);
      result.tactics = rows.map(r => {
        const doc = { ...r };
        delete doc.sceneData; // 不返回大字段，按需由 tactic.getDetail 拉取
        doc._changeType = r.deletedAt ? 'delete' : 'upsert';
        return doc;
      });
    }

    // ── folders ───────────────────────────────────────────
    if (collections.includes('folders')) {
      const res = await db.collection('folders')
        .where({ userId: uid, updateTime: _.gt(sinceDate) })
        .get();
      result.folders = res.data.map(r => ({
        ...r,
        _changeType: r.deletedAt ? 'delete' : 'upsert'
      }));
    }

    // ── 获取用户球队 ID（teams / team_members / team_library 公用）
    let teamIds = [];
    if (
      collections.includes('teams') ||
      collections.includes('team_members') ||
      collections.includes('team_library')
    ) {
      const memberRes = await db.collection('team_members')
        .where({ uid, deletedAt: _.exists(false) })
        .field({ teamId: true })
        .get();
      // 截断到安全上限，防止 _.in() 溢出
      teamIds = memberRes.data
        .map(m => m.teamId)
        .filter(Boolean)
        .slice(0, MAX_TEAM_IDS);
    }

    // ── teams ─────────────────────────────────────────────
    if (collections.includes('teams') && teamIds.length > 0) {
      const teamRes = await db.collection('teams')
        .where({ _id: _.in(teamIds), updateTime: _.gt(sinceDate) })
        .get();
      result.teams = teamRes.data.map(r => ({
        ...r,
        _changeType: r.deletedAt ? 'delete' : 'upsert'
      }));
    } else if (collections.includes('teams')) {
      result.teams = [];
    }

    // ── team_members ──────────────────────────────────────
    if (collections.includes('team_members')) {
      const res = await db.collection('team_members')
        .where({ uid, updateTime: _.gt(sinceDate) })
        .get();
      result.team_members = res.data.map(r => ({
        ...r,
        _changeType: r.deletedAt ? 'delete' : 'upsert'
      }));
    }

    // ── team_library ──────────────────────────────────────
    if (collections.includes('team_library') && teamIds.length > 0) {
      const libRes = await db.collection('team_library')
        .where({ teamId: _.in(teamIds), updateTime: _.gt(sinceDate) })
        .get();
      result.team_library = libRes.data.map(r => {
        const doc = { ...r };
        delete doc.sceneData;
        doc._changeType = r.deletedAt ? 'delete' : 'upsert';
        return doc;
      });
    } else if (collections.includes('team_library')) {
      result.team_library = [];
    }

    return {
      success: true,
      changes: result,
      cursor: null, // 本版本不分页，预留字段
      serverTime: Date.now()
    };

  } catch (e) {
    console.error('[sync.pull] Error:', e);
    return { success: false, errMsg: e.message };
  }
};

module.exports = { pull };
