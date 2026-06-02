# 项目文档中心

> **ez3-ios 迁移项目** | **版本：v1.1** | **日期：2026-05-25**

---

## 📋 核心文档

### 1. **[EXECUTION_CHECKLIST.md](./EXECUTION_CHECKLIST.md)** — 分层级待办清单
- **目的：** 逐个里程碑和工作日的执行清单，包含具体任务和验收标准
- **适用人群：** 项目经理、开发者（日常参考）
- **更新频率：** 每周（每周一更新本周和下周任务）
- **内容结构：**
  - **L0：整体阶段** — 立即执行、iOS 前端（22 周）、后台迁移（10 天）、持续维护
  - **L1：工作流** — Mile 0-5、后台 Day 1-10
  - **L2：里程碑** — 每个里程碑的具体任务列表
  - **L3：子任务** — 文件、方法、测试要点
  - **L4：验收标准** — 可测试的通过/失败标准
- **使用方式：**
  1. 每天开始前扫描本周的 "L2" 部分
  2. 认领一个 "L3" 任务，标记为 "进行中"
  3. 完成后勾选所有 "L4" 验收标准
  4. 标记任务为 "完成"，移动到下一个

### 2. **[RISK_REGISTER.md](./RISK_REGISTER.md)** — 风险注册表与监控方案
- **目的：** 识别、评估、监控和应急处理项目风险
- **适用人群：** Tech Lead、项目经理、关键人物（周度风险评审）
- **更新频率：** 每周（周一风险评审会议后）
- **内容结构：**
  - **分类风险：** 编辑器状态管理、触摸坐标系、后端接口、基础设施、iOS 平台、业务、组织
  - **每个风险的信息：**
    - 描述、影响范围、后续阻塞
    - 预防措施（如何避免）
    - 监控方案（在哪里检查）
    - 应急处理（如果发生怎么办）
    - 责任人
  - **监控计划：** 实时仪表板、告警规则、评审会议
  - **风险生命周期：** 从识别到关闭
- **使用方式：**
  1. 每周一上午召开风险评审会议
  2. 检查高优先级风险（CRITICAL + HIGH）的最新状态
  3. 评估新识别的风险
  4. 更新 "风险生命周期" 表中的状态

### 3. **[architecture/dual-backend-architecture.md](./architecture/dual-backend-architecture.md)** — 双后台架构设计（待生成）
- **目的：** iOS App 和小程序共享数据层，但部署两个独立后台
- **适用人群：** 架构师、后端工程师、DevOps
- **内容：** 网络拓扑、API 契约、数据库 schema、部署规范、运维手册
- **参考：** `~/.claude/plans/call-architect-delegated-lantern.md` Part 2

### 4. **[architecture/ios-migration-plan.md](./architecture/ios-migration-plan.md)** — iOS 迁移完整计划（待生成）
- **目的：** 22 周的 iOS 应用开发路线图和技术决策
- **适用人群：** iOS 团队全体
- **内容：** 5 个里程碑、架构决策、文件迁移索引、验证方案、技术债务
- **参考：** `~/.claude/plans/call-architect-delegated-lantern.md` Part 1

---

## 📂 目录结构

```
docs/
├── README.md                          ← 你在这里
├── EXECUTION_CHECKLIST.md             ← 分层级待办清单
├── RISK_REGISTER.md                   ← 风险注册表
│
├── architecture/
│   ├── dual-backend-architecture.md   ← 双后台架构设计
│   └── ios-migration-plan.md          ← iOS 迁移计划
│
├── api/
│   ├── contracts.md                   ← API 契约规范（待编写）
│   ├── error-codes.md                 ← 错误码汇总（待编写）
│   └── examples.md                    ← API 调用示例（待编写）
│
├── operations/
│   ├── deployment-guide.md            ← 部署指南（待编写）
│   ├── runbook.md                     ← 运维手册（待编写）
│   └── monitoring.md                  ← 监控告警配置（待编写）
│
├── testing/
│   ├── test-plan.md                   ← 测试计划（待编写）
│   ├── test-cases.md                  ← 测试用例（待编写）
│   └── e2e-scripts.md                 ← E2E 测试脚本（待编写）
│
└── guides/
    ├── setup.md                       ← 环境搭建指南（待编写）
    ├── onboarding.md                  ← 新人入门指南（待编写）
    └── troubleshooting.md             ← 常见问题排查（待编写）
```

---

## 🚀 快速导航

### 我是……请看：

| 角色 | 应该看的文档 | 更新频率 |
|------|----------|---------|
| **项目经理** | EXECUTION_CHECKLIST.md, RISK_REGISTER.md | 每日 + 每周 |
| **iOS 开发者** | EXECUTION_CHECKLIST.md (Mile 1-5), ios-migration-plan.md | 每日 |
| **后端开发者** | EXECUTION_CHECKLIST.md (后台 Day 1-10), dual-backend-architecture.md | 每日 |
| **DevOps** | RISK_REGISTER.md (R4.1-4.3), deployment-guide.md, monitoring.md | 每周 + 持续监控 |
| **QA** | EXECUTION_CHECKLIST.md (验收标准), test-plan.md, e2e-scripts.md | 每日 |
| **Tech Lead** | 所有文档 | 每周 |
| **新人** | onboarding.md, setup.md, ios-migration-plan.md | 一次性 |

---

## 📊 项目全景

### 时间线

```
Week 0 (May 25-29)           Mile 0：架构决策 ✅
                              后台 Day 1：脚手架 ⏳
│
Week 1-2 (Jun 1-12)          Mile 1：平台基础 ⏳
                              后台 Day 2-5：MongoDB + API ⏳
│
Week 3-9 (Jun 15 - Aug 2)    Mile 2：编辑器 + 登录 ⏳
                              后台 Day 6-10：集成 + 上线 ⏳
│
Week 10-12 (Aug 5 - 23)      Mile 3：个人战术库 ⏳
│
Week 13-17 (Aug 26 - Sep 20) Mile 4：团队功能 ⏳
│
Week 18-22 (Sep 23 - Oct 18) Mile 5：App Store 准备 ⏳
                              TestFlight → 上架 ⏳
```

### 关键里程碑

| 里程碑 | 时间 | 关键交付物 | 验收标准 |
|--------|------|----------|---------|
| Mile 0 | W0（1天） | 架构决策文档、后端 API 排期 | iOS 16.4+、Apple Sign In、TEAM tier 确认 |
| Mile 1 | W1-2（2周） | 平台适配层 + 18 个工具文件 | Canvas 在 iPad 16.4 可渲染 5v5 战术图 |
| Mile 2 | W3-9（7周） | 完整编辑器 + 登录系统 | Apple Sign In → 编辑 → 保存 → 截图 → 分享全流程 |
| Mile 3 | W10-12（3周） | 战术库 + 离线存储 + 同步 | 50 个战术离线可用，网络恢复自动同步 |
| Mile 4 | W13-17（5周） | 团队协作系统 | 多账号团队创建、邀请、共享、HUD 实时更新 |
| Mile 5 | W18-22（5周） | App Store 合规、TestFlight、上架 | 上架 App Store，版本 1.0.0 |
| 后台 | 并行 10 天 | Cloudflare Workers 部署 | 生产稳定运行，错误率 < 0.1% |

---

## 🔄 协作流程

### 日常工作循环

```
Monday 早晨
  ↓
  Tech Lead 更新 EXECUTION_CHECKLIST（本周和下周任务）
  ↓
  各角色认领任务（L3 级别）
  ↓
Tuesday - Thursday
  ↓
  执行任务、记录进度、发现问题
  ↓
Thursday 下午
  ↓
  每日 Standup：5 分钟汇报进度和阻塞
  ↓
Friday 上午
  ↓
  周度 Code Review + 集成测试
  ↓
Friday 中午
  ↓
  风险评审会议（30 分钟）
  Tech Lead 更新 RISK_REGISTER 状态
  ↓
Friday 下午
  ↓
  提交 PR、merge（如果测试通过）
  ↓
下周 Monday
  ↓
  继续下一个周期
```

### 文档更新策略

- **EXECUTION_CHECKLIST：** 每周一早晨更新（标记完成、添加下周任务）
- **RISK_REGISTER：** 每周五风险评审后更新（状态、新识别的风险、解决的风险）
- **API 契约和架构文档：** 有变更时立即更新，每个 PR 需要检查关联的文档
- **运维和测试文档：** 在相应的里程碑完成时编写（e.g., deployment-guide.md 在 Mile 5 完成）

---

## 🛠 工具和系统

### 项目管理

- **任务追踪：** Jira / Linear（与 EXECUTION_CHECKLIST 同步）
- **代码托管：** GitHub（主分支 main，功能分支 feat/xxx）
- **代码审查：** GitHub PR + code-reviewer Agent

### 监控和告警

- **构建：** GitHub Actions（每个 PR）
- **测试：** Jest / Vitest（单元 + 集成测试）
- **性能：** Lighthouse（Web）+ Xcode Instruments（iOS）
- **错误追踪：** Sentry（v1.0 发布后）
- **API 监控：** Cloudflare Analytics（后台）

### 文档和知识库

- **本仓库：** `docs/` 目录（项目特定文档）
- **CLAUDE.md：** 项目开发规范
- **规则库：** `~/.claude/rules/` （全局编码标准）
- **Plan 文件：** `~/.claude/plans/call-architect-delegated-lantern.md`（完整方案）

---

## 📞 联系和支持

### 角色和联系方式

| 角色 | 责任 | 联系方式 |
|------|------|---------|
| **Product Lead** | 需求、优先级、发布决策 | TBD |
| **Tech Lead** | 架构、技术决策、文档 | TBD |
| **Frontend Lead** | iOS 应用开发、UI | TBD |
| **Backend Lead** | API 开发、数据库 | TBD |
| **DevOps** | 基础设施、部署、监控 | TBD |
| **QA Lead** | 测试计划、质量保证 | TBD |

### 支持资源

- **遇到问题？** 查看 troubleshooting.md 或在 Slack 提问 (#ez3-ios)
- **需要指导？** 参考 onboarding.md（新人）或 architecture/ios-migration-plan.md（完整背景）
- **想了解架构？** 读 dual-backend-architecture.md 或与 Tech Lead 同步

---

## 📝 版本历史

| 版本 | 日期 | 更新内容 | 作者 |
|------|------|---------|------|
| v1.0 | 2026-05-25 | 初版：Mile 0-5 + 后台迁移计划 | Architect (opus 4.7) |
| v1.1 | 2026-05-25 | 架构师审查修订：修复 5 个 CRITICAL、8 个 HIGH、9 个 MEDIUM 问题 | Architect |
| v1.2（待生成） | 待定 | 添加 API 契约、测试计划、运维手册 | Tech Lead |

---

## ✅ 最后检查清单

在项目启动前，确认以下已完成：

- [ ] 所有关键人员已阅读并理解 ios-migration-plan.md 和 dual-backend-architecture.md
- [ ] Mile 0 架构决策已得到 stakeholder 批准（Product, Tech Lead, Backend Lead）
- [ ] 后端团队确认 Apple Sign In 接口开发排期（≤ Week 3）
- [ ] iOS 和后端团队已同步 API 契约和错误码
- [ ] 环境搭建指南（setup.md）已编写并验证
- [ ] 第一周的任务（Mile 0 + 后台 Day 1）已由相关开发者认领
- [ ] 本文档已在团队内分享，所有人知道在哪里找文档

---

**创建日期：2026-05-25**  
**维护人：Tech Lead**  
**最后更新：2026-05-25**

*本文档为项目中心文档，其他所有文档都应在这里被链接或引用。*
