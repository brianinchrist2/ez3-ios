/**
 * File Name: TeamModel.js
 * File Path: cloudfunctions/endzoneFunctions/models/TeamModel.js
 * Version: v 1.0.0
 * Version Notes:
 * 1. [Feature] Encapsulates repeated db.collection('teams') queries that were
 *    duplicated across 11 team controllers. Reduces boilerplate and centralizes
 *    team data access patterns.
 */
const { db, _ } = require('../utils/db');

class TeamModel {
  /**
   * Get a team document by its _id.
   * Replaces ~17 occurrences of db.collection('teams').doc(teamId).get()
   * @param {string} teamId
   * @returns {Object|null}
   */
  static async getById(teamId) {
    if (!teamId) return null;
    const res = await db.collection('teams').doc(teamId).get();
    return res.data || null;
  }

  /**
   * Get the role of a uid within a team.
   * Returns the role string or null if not a member.
   * Replaces repeated member role lookups across controllers.
   * @param {string} teamId
   * @param {string} uid
   * @returns {string|null}
   */
  static async getMemberRole(teamId, uid) {
    if (!teamId || !uid) return null;
    const res = await db.collection('team_members')
      .where({ teamId, uid })
      .limit(1)
      .get();
    return res.data && res.data[0] ? res.data[0].role : null;
  }

  /**
   * Check if uid has one of the allowed roles in the team.
   * @param {string} teamId
   * @param {string} uid
   * @param {string[]} allowedRoles
   * @returns {boolean}
   */
  static async hasRole(teamId, uid, allowedRoles = ['COMMANDER', 'COACH']) {
    if (!teamId || !uid) return false;
    const res = await db.collection('team_members')
      .where({ teamId, uid, role: _.in(allowedRoles) })
      .count();
    return res.total > 0;
  }

  /**
   * Get all members of a team.
   * @param {string} teamId
   * @returns {Array}
   */
  static async getMembers(teamId) {
    if (!teamId) return [];
    const res = await db.collection('team_members')
      .where({ teamId })
      .get();
    return res.data || [];
  }

  /**
   * Update team fields atomically.
   * @param {string} teamId
   * @param {Object} data - Fields to update (merged with existing)
   */
  static async update(teamId, data) {
    if (!teamId || !data) return;
    await db.collection('teams').doc(teamId).update({ data });
  }
}

module.exports = TeamModel;
