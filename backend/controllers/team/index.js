/**
 * File Name: index.js
 * File Path: cloudfunctions/endzoneFunctions/controllers/team/index.js
 * Version: v 2.4.0
 * Description: Team Controller Aggregator
 * Version Notes: 
 * 1. [Cleanup] 优化模块导出结构，确认各业务子模块（library, comment 等）职责单一。
 */

// 引入拆分后的业务模块
const core = require('./core');
const member = require('./member');
const social = require('./social');
const library = require('./library');
const comment = require('./comment');
const training = require('./training');
const tournament = require('./tournament');
const template = require('./template');
const maintenance = require('./maintenance');

// 统一导出所有方法
// 注意：通过 ... 展开导出，各子模块不应存在同名函数，否则会发生覆盖
module.exports = {
  ...core,
  ...member,
  ...social,
  ...library,
  ...comment,
  ...training,
  ...tournament,
  ...template,
  ...maintenance
};