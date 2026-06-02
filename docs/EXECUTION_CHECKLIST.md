# ez3-ios 项目执行清单（分层级）

> **版本：v1.1** | **日期：2026-05-25** | **总工期：22 周（iOS）+ 10 个工作日（后台）**

---

## 0️⃣ 立即执行（本周）

### 0.1 文档化

- [ ] **0.1.1** 将完整方案文档存入 `docs/architecture/`
  - [ ] 创建 `docs/architecture/dual-backend-architecture.md`（Part 2：双后台架构设计）
  - [ ] 创建 `docs/architecture/ios-migration-plan.md`（Part 1：iOS 迁移计划）
  - [ ] 创建 `docs/EXECUTION_CHECKLIST.md`（本清单，待办事项分层）
  - [ ] 创建 `docs/RISK_REGISTER.md`（风险注册表和监控方案）
  - [ ] 提交 git commit: `docs: add architecture and execution plans (v1.1)`
  - **验收：** docs/ 目录包含 4 个文档，所有链接可访问

### 0.2 架构前置决策（Mile 0）— **1 个工作日**

**关键：这些决策是 Mile 1 开始的必要前提**

#### 0.2.1 iOS 版本决策
- [ ] **0.2.1.1** 确认最低 iOS 版本 = **iOS 16.4**
  - [ ] 联系 QA：验证目标用户的 iOS 16.4+ 覆盖率
  - [ ] 更新 `manifest.json`: `minVersion: iOS 16.4`
  - [ ] 更新 CLAUDE.md：iOS 最低版本要求
  - **验收标准：** manifest.json 包含正确的最低版本声明

#### 0.2.2 认证方案决策
- [ ] **0.2.2.1** 确认 auth 方案 = **Apple Sign In（必须）+ 邮箱密码（可选）**
  - [ ] 联系后端开发：确认 `/loginWithApple` 接口开发排期
  - [ ] 在 iOS App 中预留 Apple Sign In SDK 集成点
  - [ ] 后端创建新端点框架：`user.loginWithApple`（在 Part 2 Day 4 实施）
  - **验收标准：** 后端确认 Apple Sign In 接口排期，前端确认集成点

#### 0.2.3 账户 Tier 策略决策
- [ ] **0.2.3.1** 确认 v1.0 账户策略 = **强制 TEAM tier**（后端配置）
  - [ ] 联系后端：所有 iOS 新注册用户自动设为 TEAM tier（无需 IAP）
  - [ ] 确认 IAP 推迟到 v1.1
  - [ ] 更新 permissions.js：iOS 用户无 TRIAL tier 限制
  - **验收标准：** 后端确认配置计划，teammates 可访问所有 team 功能

#### 0.2.4 编辑器响应式策略决策
- [ ] **0.2.4.1** 确认编辑器状态管理 = **`markRaw` + `commitScene` 手动触发**
  - [ ] 在 tech design doc 中记录 ez-editor Vue 3 迁移方案
  - [ ] 创建 `src/components/ez-editor/ez-editor.vue` 框架（包含 commitScene 模式）
  - **验收标准：** ez-editor.vue 框架展示 markRaw + renderTick 模式

---

## 1️⃣ iOS 前端开发（22 周）

### Phase A：平台基础层（Mile 1）— **Week 1-2**

**目标：Canvas 可渲染 + API 连通 + 完整工具层**

#### 1.1 平台适配层（src/platform/）

- [ ] **1.1.1** Canvas 适配 `src/platform/canvas-adapter.ts`
  - [ ] `createOffscreenCanvas(width, height): OffscreenCanvas`
  - [ ] `createImage(): HTMLImageElement`（替代 canvas.createImage()）
  - [ ] `scheduleFrame(cb): number`（替代 canvas.requestAnimationFrame()）
  - [ ] `canvasToDataURL(canvas, type, quality): string`（替代 wx.canvasToTempFilePath()）
  - [ ] 单元测试：`test/unit/platform/canvas-adapter.test.ts`
  - **验收标准：** 所有 4 个方法可用且测试通过

- [ ] **1.1.2** Touch 坐标系适配 `src/platform/touch-adapter.ts`
  - [ ] `normalizeTouchEvent(event): { x, y, clientX, clientY }`
  - [ ] 处理 canvas offset（getBoundingClientRect）
  - [ ] 处理 sidebar 布局偏移（iPad 横屏场景）
  - [ ] 单元测试：`test/unit/platform/touch-adapter.test.ts`
  - **验收标准：** iPad 横屏 + sidebar 展开时点击准确率 ≥ 95%

- [ ] **1.1.3** 文件系统适配 `src/platform/file-system-adapter.ts`
  - [ ] `readFile(path): Promise<Buffer>`
  - [ ] `writeFile(path, data): Promise<void>`
  - [ ] `listFiles(dir): Promise<string[]>`
  - [ ] `deleteFile(path): Promise<void>`
  - [ ] `downloadFile(url, savePath): Promise<void>`（网络监听、重试）
  - [ ] `getDeviceStorage(): { free, total }`（内存警告）
  - [ ] 其他 10 个方法（见计划文件）
  - **验收标准：** 15 个方法全部可用，离线文件操作测试通过

#### 1.2 渲染引擎库（src/lib/）

- [ ] **1.2.1** 渲染器基础 `src/lib/renderers/`
  - [ ] `base-renderer.ts`：Canvas 2D 基础绘制
  - [ ] `entity-renderer.ts`：球员、球、边界渲染
  - [ ] `route-renderer.ts`：路线渲染（箭头、弧线）
  - [ ] `theme.ts`：主题颜色配置
  - [ ] 单元测试：`test/unit/lib/renderers/`
  - **验收标准：** 渲染器测试通过，能绘制基本元素

- [ ] **1.2.2** 场景数据结构 `src/lib/scene/`
  - [ ] `scene-config.ts`：场景配置（5v5, 7v7, 11v11）
  - [ ] `scene-utils.ts`：场景工具函数
  - [ ] 单元测试：`test/unit/lib/scene/`
  - **验收标准：** 场景数据结构完整，可支持多种运动

- [ ] **1.2.3** 双缓冲渲染 `src/lib/ez-renderer.ts`
  - [ ] OffscreenCanvas 初始化
  - [ ] 绘制管道（clear → draw → transfer）
  - [ ] 双缓冲切换逻辑
  - [ ] 单元测试
  - **验收标准：** 可在 iPad 模拟器上渲染完整的 5v5 战术图

- [ ] **1.2.4** 动画系统 `src/lib/ez-animation.ts`
  - [ ] requestAnimationFrame 集成
  - [ ] 播放、暂停、停止逻辑
  - [ ] 动画循环（smooth playback）
  - **验收标准：** 动画播放流畅（60 FPS）

#### 1.3 18 个工具文件（src/utils/）

- [ ] **1.3.1** 几何工具 `ez-geometry.ts`
  - [ ] 向量运算、距离计算、碰撞检测

- [ ] **1.3.2** 编辑器辅助 `ez-editor-helpers.ts`
  - [ ] 场景导入、导出、保存逻辑

- [ ] **1.3.3** 拖拽助手 `drag-helper.ts`
  - [ ] 球员拖拽、多选、旋转逻辑

- [ ] **1.3.4** 格式化工具 `formatter.ts`
  - [ ] 时间、数字、坐标格式化

- [ ] **1.3.5** 权限工具 `role-permission.ts`
  - [ ] 角色权限判断

- [ ] **1.3.6** 树形工具 `tree-helper.ts`
  - [ ] 文件夹树、分类树递归操作

- [ ] **1.3.7** UI 反馈 `ui-feedback.ts`
  - [ ] 统一的 Toast、Modal、Loading
  - [ ] uni.showLoading/Toast/Modal 封装

- [ ] **1.3.8** 认证逻辑 `auth-logic.ts`
  - [ ] 登录流程、令牌管理

- [ ] **1.3.9** Markdown 解析 `md-parser.ts`
  - [ ] 规则描述、公告渲染

- [ ] **1.3.10** 颜色逻辑 `color-logic.ts`
  - [ ] 球队颜色、主题颜色

- [ ] **1.3.11** 扫描战术 `scan-tactic-helpers.ts`
  - [ ] 二维码识别、战术导入

- [ ] **1.3.12** 用户资料 `profile-helpers.ts`
  - [ ] 用户信息格式化、头像处理

- [ ] **1.3.13** 头像工具 `avatar-utils.ts`
  - [ ] 头像裁剪、缓存、CDN URL

- [ ] **1.3.14** UID 恢复 `uid-recovery.ts`
  - [ ] 本地 UID 缓存、恢复逻辑

- [ ] **1.3.15** URL 守卫 `url-guard.ts`
  - [ ] 链接安全检查

- [ ] **1.3.16** 回退 Fetch `fetch-with-fallback.ts`
  - [ ] 网络请求重试、超时处理

- [ ] **1.3.17** 缓存信封 `cache-envelope.ts`
  - [ ] 数据缓存、过期时间

- [ ] **1.3.18** Cloud URL Mixin `cloud-url-mixin.ts`
  - [ ] R2 URL 签名、CDN 重定向

**验收标准：** 所有 18 个工具文件完成，单元测试覆盖率 ≥ 80%

#### 1.4 API 客户端

- [ ] **1.4.1** Cloud Client `src/services/cloud-client.ts`
  - [ ] `callFunction(type, payload): Promise<any>`
  - [ ] 登录序列化锁（防止并发 NOT_LOGGED_IN）
  - [ ] 自动令牌注入
  - [ ] 单元测试
  - **验收标准：** 冷启动多个并发请求，无登录重复

#### 1.5 里程碑验证

- [ ] **1.5.1** 测试页面 `src/pages/test-canvas/index.vue`
  - [ ] 在 iPad 16.4 模拟器上渲染 5v5 战术图
  - [ ] 验证双缓冲效果（无闪烁）
  - [ ] 触摸响应测试
  - **验收标准：** iOS 16.4 iPad 模拟器上完整渲染，无崩溃

---

### Phase B：编辑器 + 登录（Mile 2）— **Week 3-9（7 周）**

**目标：核心价值功能端到端可用**

#### 2.1 编辑器核心重构

- [ ] **2.1.1** 根组件 `src/components/ez-editor/ez-editor.vue`
  - [ ] Vue 3 SFC（替代 WeChat Component）
  - [ ] `markRaw(scene)` 状态管理
  - [ ] `commitScene()` 触发方法
  - [ ] 所有 Controller 依赖注入
  - [ ] 生命周期钩子（onMounted, onUnmounted）
  - [ ] E2E 测试：编辑流程
  - **验收标准：** 拖拽球员后立即重绘（无延迟）

#### 2.2 编辑器模块迁移（10 个模块）

- [ ] **2.2.1** Canvas 管理 `src/components/ez-editor/modules/ez-canvas-manager.ts`
  - [ ] 替换 `canvas.createImage()` → `new Image()`
  - [ ] 替换 `canvas.requestAnimationFrame()` → `window.rAF()`
  - [ ] `forceRefresh()` → Vue `nextTick()`
  - [ ] 帧同步逻辑
  - **改动量：** 高
  - **验收标准：** 动画帧率稳定 ≥ 30 FPS

- [ ] **2.2.2** 视口管理 `src/components/ez-editor/modules/ez-viewport.ts`
  - [ ] 缩放、平移、旋转逻辑
  - **改动量：** 低

- [ ] **2.2.3** 交互处理 `src/components/ez-editor/modules/ez-interaction.ts`
  - [ ] `setData` 移除 → `commitScene` 模式
  - [ ] Touch 坐标系归一化（减去 canvas offset）
  - [ ] 触觉反馈（haptic feedback）
  - [ ] 选中、多选、拖拽逻辑
  - **改动量：** 极高
  - **验收标准：** iPad 横屏 + sidebar 情景下准确度 ≥ 95%

- [ ] **2.2.4** 工具处理 `src/components/ez-editor/modules/ez-tool-handler.ts`
  - [ ] `setData` 移除
  - [ ] 工具切换逻辑
  - **改动量：** 中

- [ ] **2.2.5** 播放控制 `src/components/ez-editor/modules/ez-playback.ts`
  - [ ] `rAF` 迁移到 `canvasManager.scheduleFrame()`
  - [ ] 播放、暂停、单步逻辑
  - **改动量：** 中

- [ ] **2.2.6** 项目管理 `src/components/ez-editor/modules/ez-project.ts`
  - [ ] API 调用替换（cloud-client）
  - [ ] `wx.canvasToTempFilePath()` → `toDataURL()`
  - [ ] 分享逻辑（生成二维码、短链）
  - [ ] 导出 PNG/GIF
  - **改动量：** 高
  - **验收标准：** 截图导出保存成功

- [ ] **2.2.7** 项目导入 `src/components/ez-editor/modules/ez-import.ts`
  - [ ] API 调用替换
  - [ ] 文件解析逻辑
  - **改动量：** 中

- [ ] **2.2.8** 快照管理 `src/components/ez-editor/modules/ez-snap.ts`
  - [ ] 撤销/重做逻辑
  - **改动量：** 低

- [ ] **2.2.9** 输入处理 `src/components/ez-editor/modules/ez-input.ts`
  - [ ] Touch 事件规范化（`.x/.y` → `.clientX/.clientY`）
  - [ ] 减去 canvas 偏移量
  - [ ] 多点触控支持
  - **改动量：** 高
  - **验收标准：** 多指缩放、旋转准确

- [ ] **2.2.10** UI 控制器 `src/components/ez-editor/modules/ez-ui-controller.ts`
  - [ ] `setData` 移除
  - [ ] UI 状态管理

#### 2.3 登录与认证

- [ ] **2.3.1** Auth Store `src/stores/auth.ts`
  - [ ] Apple Sign In 集成（uni.login）
  - [ ] 邮箱密码登录
  - [ ] 令牌存储和刷新
  - [ ] 登出逻辑
  - [ ] 单元 + E2E 测试
  - **验收标准：** Apple Sign In 完整流程测试通过

- [ ] **2.3.2** 登录页 `src/pages/register/index.vue`
  - [ ] Apple Sign In 按钮
  - [ ] 邮箱密码表单
  - [ ] 错误处理和提示
  - [ ] 国际化（zh-CN, en）
  - **验收标准：** iOS 16.4 模拟器上显示正确

- [ ] **2.3.3** 首页 `src/pages/index/index.vue`
  - [ ] Tab 导航（board, team, league, settings）
  - [ ] 登录状态检查
  - **验收标准：** Tab 切换流畅

#### 2.4 其他必需组件

- [ ] **2.4.1** 编辑器 Modal `src/components/ez-modal/index.vue`
  - [ ] 新建、保存、删除对话框
  - **验收标准：** 支持 iPad 竖屏和横屏

- [ ] **2.4.2** 侧边栏 `src/components/ez-sidebar/index.vue`
  - [ ] 战术列表、快速操作
  - [ ] iPad 响应式（展开/折叠）

- [ ] **2.4.3** 升级页面 `src/pages/upgrade/index.vue`（骨架）
  - [ ] 订阅计划展示
  - [ ] 为后续权限流做准备

#### 2.5 里程碑验证

- [ ] **2.5.1** 完整流程 E2E 测试
  - [ ] Apple Sign In → 新建战术 → 拖拽球员 → 画路线 → 播放动画 → 保存 → 截图导出 → 分享
  - [ ] 使用 Playwright 录制
  - **验收标准：** 整个流程无崩溃，截图成功保存到相册

---

### Phase C：个人战术库（Mile 3）— **Week 10-12（3 周）**

**目标：战术 CRUD + 离线可用**

#### 3.1 战术库页面和组件

- [ ] **3.1.1** 仪表板 `src/components/ez-dashboard/index.vue`
  - [ ] 战术列表（网格视图）
  - [ ] 搜索、排序、筛选
  - [ ] 快速操作（编辑、删除、分享）
  - **验收标准：** 可显示 50+ 战术无卡顿

- [ ] **3.1.2** 文件夹树 `src/components/ez-folder-tree/index.vue`
  - [ ] 递归文件夹展示
  - [ ] 新建、重命名、删除文件夹
  - **验收标准：** 多层级文件夹支持

- [ ] **3.1.3** 文件夹选择器 `src/components/ez-folder-picker/index.vue`
  - [ ] 移动战术到文件夹
  - **验收标准：** 拖拽移动支持

- [ ] **3.1.4** 预览 Modal `src/components/ez-preview-modal/index.vue`
  - [ ] 战术缩略图预览
  - [ ] 元信息展示

- [ ] **3.1.5** 拼图导出 Modal `src/components/ez-stitch-modal/index.vue`
  - [ ] 多战术拼图（2x2, 3x3）
  - [ ] `canvas.toDataURL()` 导出
  - [ ] `uni.saveImageToPhotosAlbum()` 保存
  - **验收标准：** 拼图成功保存到相册

#### 3.2 离线存储和同步

- [ ] **3.2.1** 离线存储服务 `src/services/offline-store.ts`
  - [ ] KV 缓存（uni.setStorageSync）
  - [ ] 文件存储（uni.env.USER_DATA_PATH）
  - [ ] LRU 淘汰策略
  - [ ] 30 处文件系统 API 调整
  - [ ] 单元 + 集成测试
  - **验收标准：** 150MB 数据测试，LRU 淘汰工作正常

- [ ] **3.2.2** 同步队列 `src/services/sync-queue.ts`
  - [ ] 本地变动缓存
  - [ ] 网络恢复时自动同步
  - [ ] 冲突解决逻辑
  - **验收标准：** 离线编辑后恢复网络，自动同步成功

- [ ] **3.2.3** 会话缓存 `src/services/session-cache.ts`
  - [ ] 内存缓存管理
  - [ ] 缓存过期处理

- [ ] **3.2.4** 公开客户端 `src/services/public-client.ts`（新增）
  - [ ] 无需登录的公开战术 API

#### 3.3 分享预览

- [ ] **3.3.1** 公开预览页 `src/pages/tactic-preview/index.vue`
  - [ ] 无需登录即可查看
  - [ ] 展示战术动画
  - [ ] 分享、下载操作
  - **验收标准：** 分享链接可公开访问

#### 3.4 里程碑验证

- [ ] **3.4.1** 离线场景测试
  - [ ] 创建 50 个战术
  - [ ] 关闭网络，离线查看
  - [ ] 恢复网络，验证同步
  - [ ] 数据完整性检查
  - **验收标准：** 离线和在线数据一致

---

### Phase D：团队功能（Mile 4）— **Week 13-17（5 周）**

**目标：团队协作完整**  
**前提：后端已强制所有 iOS 用户为 TEAM tier**

#### 4.1 团队管理

- [ ] **4.1.1** 团队页面 `src/pages/team/index.vue`
  - [ ] 团队列表、创建、加入
  - [ ] 团队信息展示

- [ ] **4.1.2** 团队仪表板 `src/components/ez-teams/ez-team-dashboard/`
  - [ ] 团队统计（成员、战术、活跃度）
  - [ ] 最近活动 feed

- [ ] **4.1.3** 成员管理 `src/components/ez-teams/ez-team-roster/`
  - [ ] 成员列表
  - [ ] 邀请新成员
  - [ ] 权限管理（队长、教练、球员）
  - [ ] 移除成员

- [ ] **4.1.4** 用户选择器 `src/components/ez-user-picker/index.vue`（新增）
  - [ ] 搜索、选择用户
  - [ ] 多选支持
  - **验收标准：** 分享时可快速选择团队成员

#### 4.2 团队协作

- [ ] **4.2.1** 战术共享 `src/components/ez-teams/`
  - [ ] 战术共享到团队
  - [ ] 共享权限管理
  - [ ] 共享战术列表

- [ ] **4.2.2** 讨论版 `src/components/ez-teams/ez-team-discussion/`
  - [ ] 评论、回复功能
  - [ ] 通知推送（v1.0 骨架，消息 polling）

- [ ] **4.2.3** 公告 `src/components/ez-teams/ez-team-notices/`
  - [ ] 队长发布公告
  - [ ] Markdown 支持（md-parser.ts）

- [ ] **4.2.4** 团队信息 `src/components/ez-teams/ez-team-info/`
  - [ ] 团队资料编辑
  - [ ] 队徽上传

#### 4.3 训练和比赛

- [ ] **4.3.1** 训练计划 `src/components/ez-teams/team_training_plans/`
  - [ ] 创建、管理训练计划
  - [ ] 分配球员
  - [ ] 进度追踪

- [ ] **4.3.2** 比赛管理 `src/components/ez-teams/team_tournaments/`
  - [ ] 比赛日程
  - [ ] 对手信息
  - [ ] 分析统计

- [ ] **4.3.3** 比赛 HUD `src/components/ez-tournament-hud/index.vue`
  - [ ] 实时比分显示
  - [ ] 球员替换管理
  - [ ] 比赛统计实时更新
  - **验收标准：** 模拟比赛，HUD 显示准确

#### 4.4 其他服务

- [ ] **4.4.1** 团队 Store `src/stores/team.ts`
  - [ ] 当前团队选择
  - [ ] 团队列表状态

- [ ] **4.4.2** 视频播放器 `src/pages/video-player/index.vue`
  - [ ] 比赛视频播放
  - [ ] 时间轴标注
  - **验收标准：** 可播放 MP4 视频，支持进度拖拽

- [ ] **4.4.3** 视频分析 `src/services/clip-analysis.ts`（骨架，v1.1 实现）
  - [ ] 预留 AI 分析接口

#### 4.5 里程碑验证

- [ ] **4.5.1** 多账号集成测试
  - [ ] 创建团队 → 邀请成员 → 共享战术 → 讨论 → 训练计划 → 比赛 HUD 实时更新
  - **验收标准：** 3 个测试账号协作，无数据一致性问题

---

### Phase E：App Store 准备（Mile 5）— **Week 18-22（5 周）**

**目标：可提交审核**

#### 5.1 用户体验完善

- [ ] **5.1.1** 设置页面 `src/pages/settings/index.vue`
  - [ ] 用户资料编辑
  - [ ] 密码修改
  - [ ] 通知设置
  - [ ] 关于应用
  - [ ] 隐私政策、服务条款链接

- [ ] **5.1.2** 设置组件 `src/components/ez-settings/index.vue`
  - [ ] 语言选择（zh-CN, zh-TW, en）
  - [ ] 主题切换（日间/夜间）
  - [ ] 存储清理

- [ ] **5.1.3** 消息中心 `src/components/ez-messages/index.vue`
  - [ ] 系统通知
  - [ ] 团队讨论消息
  - [ ] 已读标记

- [ ] **5.1.4** 反馈页面 `src/pages/feedback/index.vue`
  - [ ] 用户反馈表单
  - [ ] 截图上传
  - [ ] 问题分类

- [ ] **5.1.5** 新手引导 `src/components/ez-guide/index.vue`
  - [ ] 首次使用教程
  - [ ] 功能导览
  - [ ] 可关闭

#### 5.2 国际化和本地化

- [ ] **5.2.1** 中文繁体 `src/i18n/locales/zh-tw.json`
  - [ ] 全部页面和组件翻译

- [ ] **5.2.2** 验证国际化
  - [ ] zh-CN, zh-TW, en 三语言测试
  - **验收标准：** 所有文本正确翻译，无遗漏

#### 5.3 App Store 合规检查

- [ ] **5.3.1** 隐私和数据收集
  - [ ] [ ] 编写隐私政策（`src/pages/privacy/index.vue`）
  - [ ] [ ] NSPrivacyManifest 配置（manifest.json）
  - [ ] [ ] 数据收集声明（用户内容、联系信息、使用数据）
  - **验收标准：** 隐私政策详细且完整

- [ ] **5.3.2** Apple Sign In
  - [ ] [ ] Apple Sign In 已实现（Mile 2）
  - [ ] [ ] 没有强制登录（tactic-preview 可公开访问）
  - **验收标准：** 有第三方登录时 Apple Sign In 必须提供

- [ ] **5.3.3** 权限声明
  - [ ] [ ] NSPhotoLibraryAddUsageDescription（相册保存）
  - [ ] [ ] NSPhotoLibraryUsageDescription（相册读取）
  - [ ] [ ] NSCameraUsageDescription（拍照）
  - [ ] [ ] NSMicrophoneUsageDescription（音频，如有）
  - [ ] [ ] UNUserNotificationUsageDescription（推送通知）
  - **验收标准：** manifest.json 包含所有权限声明

- [ ] **5.3.4** 系统要求
  - [ ] [ ] 最低系统版本声明：iOS 16.4（Info.plist）
  - [ ] [ ] iPad 支持（Universal app）
  - [ ] [ ] 横屏支持声明
  - **验收标准：** manifest.json 正确配置

- [ ] **5.3.5** 内容和审核
  - [ ] [ ] App 名称、副标题、描述（zh-CN/en）
  - [ ] [ ] 关键词（SEO 优化）
  - [ ] [ ] 截图素材
    - [ ] iPad 12.9" 横屏（3 张）
    - [ ] iPad 9.7" 竖屏（3 张）
    - [ ] iPhone 6.7" 竖屏（3 张）
  - [ ] [ ] 预告视频（可选）
  - **验收标准：** 应用商店页面完整、吸引人

- [ ] **5.3.6** 支持和联系
  - [ ] [ ] 支持 URL（feedback 页面）
  - [ ] [ ] 隐私政策 URL
  - [ ] [ ] 服务条款 URL
  - **验收标准：** 所有链接有效

- [ ] **5.3.7** 其他配置
  - [ ] [ ] ATS（App Transport Security）：HTTPS 强制或例外配置
  - [ ] [ ] 无强制登录：公开预览页可不登录访问
  - [ ] [ ] Advertising ID（如使用）：配置隐私
  - **验收标准：** 安全配置完成

#### 5.4 TestFlight Beta 测试

- [ ] **5.4.1** 打包 Beta 版本
  - [ ] 编译 ipa（HBuilderX 发行菜单）
  - [ ] 上传到 App Store Connect
  - [ ] TestFlight 邀请 3-5 位测试者
  - **验收标准：** Beta 可下载安装

- [ ] **5.4.2** 测试反馈收集
  - [ ] 功能完整性测试（所有 Mile 1-4 功能）
  - [ ] 性能测试（内存、电池、网络）
  - [ ] 兼容性测试（iOS 16.4, 17.x, 18.x）
  - [ ] 无崩溃日志
  - **验收标准：** 无 CRITICAL 问题，HIGH 问题 ≤ 3 个

- [ ] **5.4.3** 问题修复和迭代
  - [ ] 修复测试反馈中的问题
  - [ ] Beta 2、Beta 3 迭代
  - **验收标准：** 至少 7 天稳定无新问题

#### 5.5 最终提交和审核

- [ ] **5.5.1** 最终检查清单
  - [ ] 所有 5.3 合规项已完成
  - [ ] TestFlight 测试通过
  - [ ] 版本号 = 1.0.0（manifest.json）
  - [ ] Build 号递增
  - **验收标准：** 检查清单 100% 完成

- [ ] **5.5.2** 提交到 App Store
  - [ ] App Store Connect > 我的应用 > 版本 1.0.0
  - [ ] 提交审核
  - **验收标准：** 应用进入"等待审查"状态

- [ ] **5.5.3** 审核通过和发布
  - [ ] 等待 Apple 审核（通常 1-3 天）
  - [ ] 审核通过后选择发布日期
  - [ ] 上线到 App Store
  - **验收标准：** App 在 App Store 中可搜索、可下载

---

## 2️⃣ 后台迁移（Cloudflare Workers）— 10 个工作日（并行进行）

### Day 1：脚手架与工具链

- [ ] **B1.1** 安装依赖
  - [ ] 在 `../ez3/cloudfunctions/endzoneFunctions/package.json` 中添加：
    - [ ] `hono@latest`
    - [ ] `@hono/cors@latest`
    - [ ] `wrangler@latest`
  - [ ] 移除 `multer` 和 `cors`（仅 Worker 需要）
  - [ ] `npm install` 或 `pnpm install`
  - **验收标准：** `npm ls hono wrangler` 显示版本正确

- [ ] **B1.2** 创建 wrangler.toml
  - [ ] 名称 = `endzone-api`
  - [ ] 主入口 = `worker.js`
  - [ ] 兼容性标志 = `["nodejs_compat"]`
  - [ ] Cron triggers（两个定时任务）
  - [ ] vars（MONGODB_DB_NAME, NODE_ENV）
  - **验收标准：** 文件有效，可通过 `wrangler publish --dry-run`

- [ ] **B1.3** 创建 worker.js 骨架
  - [ ] 导入 Hono
  - [ ] 创建 app 实例
  - [ ] `GET /health` 端点
  - [ ] 默认导出（fetch + scheduled）
  - **验收标准：** 无语法错误

- [ ] **B1.4** 本地测试
  - [ ] 运行 `wrangler dev`
  - [ ] 测试 `curl http://localhost:8787/health`
  - **验收标准：** 返回 `{ status: "OK", engine: "mongodb-atlas" }`

---

### Day 2：MongoDB 连接验证

- [ ] **B2.1** 调整 MongoDB 连接参数
  - [ ] 编辑 `utils/db.js`：
    - [ ] 添加 `minPoolSize: 0`
    - [ ] 添加 `connectTimeoutMS: 5000`
    - [ ] 添加 `serverSelectionTimeoutMS: 5000`
  - **验收标准：** 参数修改无误

- [ ] **B2.2** 配置 Secrets
  - [ ] `wrangler secret put MONGO_URI`
  - [ ] 输入 MongoDB Atlas 连接字符串
  - **验收标准：** Secret 已保存

- [ ] **B2.3** 测试 MongoDB 连接
  - [ ] 创建 `GET /db-health` 端点
  - [ ] 执行简单查询（如 `db.collection('users').countDocuments()`）
  - [ ] 返回计数结果
  - **验收标准：** `curl http://localhost:8787/db-health` 返回用户计数

---

### Day 3：核心 API 路由（POST /api）

- [ ] **B3.1** JWT 中间件适配
  - [ ] 从 `middleware/auth.js` 提取 JWT 验证逻辑
  - [ ] 创建 Hono 版本 `middleware/auth-worker.js`
  - [ ] 处理 Authorization header
  - **验收标准：** 中间件可验证 JWT

- [ ] **B3.2** 实现 POST /api 端点
  - [ ] 解析 request body（`{ type, payload }`）
  - [ ] JWT 验证（跳过 PUBLIC_ACTIONS）
  - [ ] 调用 `runWithContext()` 和 `main(event, {})`
  - [ ] 返回响应（成功或错误）
  - **验收标准：** 无语法错误

- [ ] **B3.3** 配置 R2 Secrets
  - [ ] `wrangler secret put R2_ENDPOINT`
  - [ ] `wrangler secret put R2_ACCESS_KEY_ID`
  - [ ] `wrangler secret put R2_SECRET_ACCESS_KEY`
  - [ ] `wrangler secret put R2_BUCKET`
  - [ ] `wrangler secret put R2_PUBLIC_URL`
  - **验收标准：** 5 个 secrets 已保存

- [ ] **B3.4** 测试核心路由
  - [ ] `curl -X POST http://localhost:8787/api -H "Content-Type: application/json" -d '{"type":"tactic.getTactics","payload":{}}'`
  - [ ] 预期返回战术列表
  - **验收标准：** 返回真实数据

---

### Day 4：Apple Sign In

- [ ] **B4.1** 实现 loginWithApple handler
  - [ ] 获取 Apple JWKS：`https://appleid.apple.com/auth/keys`
  - [ ] 验证 JWT 签名
  - [ ] 提取 payload.sub（Apple 用户 ID）
  - [ ] 查找或创建用户
  - **验收标准：** 逻辑完整，无语法错误

- [ ] **B4.2** 更新 User Model
  - [ ] 在 `models/user.js` 中添加字段：`identities.apple: String`
  - [ ] 数据库迁移脚本（可选）
  - **验收标准：** 用户文档可保存 Apple ID

- [ ] **B4.3** 测试 Apple Sign In
  - [ ] 从 iOS Simulator 获取 identityToken
  - [ ] 调用 `POST /api { type: "user.loginWithApple", payload: { identityToken } }`
  - [ ] 验证返回 uid 和 JWT token
  - **验收标准：** 新用户注册成功，重复登录返回相同 uid

---

### Day 5：文件服务与上传

- [ ] **B5.1** R2 文件代理（GET /files/*）
  - [ ] 从 R2 读取文件
  - [ ] 支持 Range requests（分段下载）
  - [ ] 设置正确的 Content-Type
  - **验收标准：** 大文件可断点续传

- [ ] **B5.2** 流式文件上传（POST /upload）
  - [ ] 接收 FormData：file, token, category
  - [ ] JWT 验证（token）
  - [ ] 直接上传到 R2（不经过 /tmp）
  - [ ] 返回上传后的 CDN URL
  - **验收标准：** 文件成功上传到 R2，URL 可访问

- [ ] **B5.3** 测试文件操作
  - [ ] 上传头像 PNG → R2
  - [ ] 下载头像
  - [ ] 验证 URL 有效性
  - **验收标准：** 文件完整性检查通过（MD5）

---

### Day 6：wechat-api.js 修复

- [ ] **B6.1** 修改 getPhoneNumber
  - [ ] 移除 TCB sidecar 依赖
  - [ ] 实现 access_token 获取：
    - [ ] `GET https://api.weixin.qq.com/cgi-bin/token?grant_type=client_credential&appid=...&secret=...`
  - [ ] 调用真实微信 API：
    - [ ] `POST https://api.weixin.qq.com/wxa/business/getuserphonenumber?access_token=...`
  - **验收标准：** 代码可编译，逻辑正确

- [ ] **B6.2** 修改 getWxaCode
  - [ ] 验证二维码生成在 Workers 中可用
  - [ ] 测试分享链接二维码生成
  - **验收标准：** 二维码成功生成

- [ ] **B6.3** WeChat Pay 注释
  - [ ] 将 WeChat Pay 相关路由注释掉（v1.1 再激活）
  - **验收标准：** 编译通过

---

### Day 7：Cron 任务

- [ ] **B7.1** 实现 scheduled() 处理器
  - [ ] 检查 `event.cron` 值
  - [ ] 触发 `downgradeExpiredTrials()`（每天 00:30 UTC+8）
  - [ ] 触发 `dailyMaintenance()`（每天 09:00 UTC+8）
  - **验收标准：** 无语法错误

- [ ] **B7.2** 测试 Cron 任务
  - [ ] 使用 `wrangler cron trigger` 手动执行
  - [ ] 验证过期 TRIAL 用户已降级到 BASIC
  - **验收标准：** cron 执行成功，数据库有更新

---

### Day 8：集成测试（微信小程序）

- [ ] **B8.1** 配置小程序双路由
  - [ ] 编辑 `../ez3/miniprogram/services/config.js`
  - [ ] 添加 Cloudflare Worker URL（可选切换）
  - [ ] 保持 Tencent CloudRun 作为默认
  - **验收标准：** 小程序配置兼容两个后台

- [ ] **B8.2** App Store 合法域名配置
  - [ ] 登录微信小程序控制台
  - [ ] 开发 > 开发设置 > 服务器域名
  - [ ] 添加 Cloudflare Worker 域名（如 `endzone-api.workers.dev`）
  - **验收标准：** 域名已添加，等待 24 小时生效

- [ ] **B8.3** 完整流程测试
  - [ ] 微信小程序登录 → 获取战术 → 编辑 → 保存
  - [ ] 验证无回归
  - **验收标准：** 所有功能正常，无新 bug

---

### Day 9：iOS App 集成测试

- [ ] **B9.1** 配置 iOS 应用
  - [ ] 更新 `ez3-ios/.env.production`：
    - [ ] `VITE_API_BASE_URL=https://endzone-api.workers.dev`
  - **验收标准：** 环境变量配置正确

- [ ] **B9.2** Apple Sign In 流程测试
  - [ ] iOS Simulator 上启动应用
  - [ ] 点击 Apple Sign In
  - [ ] 验证登录成功，令牌返回
  - **验收标准：** 用户信息显示正确

- [ ] **B9.3** 完整功能测试
  - [ ] 登录 → 新建战术 → 保存 → 读取 → 离线编辑 → 恢复网络同步
  - **验收标准：** iOS App 所有功能正常

---

### Day 10：生产部署与切流

- [ ] **B10.1** 生产部署
  - [ ] 配置生产环境 secrets（如需与 dev 不同）
  - [ ] 运行 `wrangler deploy`
  - **验收标准：** 部署成功，应用上线

- [ ] **B10.2** 自定义域名配置
  - [ ] Cloudflare 账户 > Workers > 路由
  - [ ] 添加路由：`api.endzonetactic.com/*` → `endzone-api`（可选）
  - **验收标准：** 自定义域名可访问

- [ ] **B10.3** 监控和告警
  - [ ] 配置 Cloudflare Analytics
  - [ ] 设置错误率告警（> 0.1%）
  - [ ] 设置延迟告警（> 1000ms）
  - **验收标准：** 监控仪表板可用

- [ ] **B10.4** 热备切回计划
  - [ ] Tencent CloudRun 保持运行（作为热备）
  - [ ] 如需切回：更新小程序配置
  - **验收标准：** 应急计划文档已准备

---

## 3️⃣ 持续维护和优化

### 后续迭代（v1.1+）

- [ ] **Iteration 1：IAP 订阅系统**
  - [ ] Apple In-App Purchase 集成
  - [ ] 订阅管理（续约、取消）
  - [ ] 权限门控解除

- [ ] **Iteration 2：AI 视频分析**
  - [ ] 上传比赛视频
  - [ ] AI 自动分析关键时刻
  - [ ] 标注建议

- [ ] **Iteration 3：其他语言**
  - [ ] 日语、韩语、泰语完整翻译
  - [ ] 联赛管理页面

- [ ] **Iteration 4：性能优化**
  - [ ] Core Web Vitals 优化
  - [ ] 离线功能增强
  - [ ] 电池和流量优化

---

## 风险监控与应急

### 关键风险及处理方案

| 风险 | 严重级别 | 监控节点 | 处理方案 |
|------|---------|---------|---------|
| setData → commitScene 响应式失败 | CRITICAL | Mile 2 W1 | 拖拽测试后立即验证重绘 |
| Touch 坐标系偏移 | CRITICAL | Mile 2 W3 | iPad 横屏 + sidebar 点击测试 ≥ 95% |
| Apple Sign In 后端未就绪 | HIGH | Mile 0 | 先用邮箱密码，后端完成后切换 |
| Workers CPU 时间超限 | MEDIUM | Day 3-10 | 监控 slow queries，考虑 Paid Plan |
| 离线存储空间溢出 | MEDIUM | Mile 3 W2 | 150MB 数据测试，验证 LRU 淘汰 |

---

## 成功标准

### 各里程碑完成标准

| 里程碑 | 完成标准 |
|--------|---------|
| **Mile 0** | 所有架构前置决策已确认，后端 API 排期已制定 |
| **Mile 1** | Canvas 可在 iPad 16.4 模拟器上渲染 5v5 战术图，无崩溃 |
| **Mile 2** | 完整登录 → 编辑 → 保存流程可用，截图导出成功 |
| **Mile 3** | 50 个战术离线可读，网络恢复后自动同步，数据一致 |
| **Mile 4** | 多账号团队协作、训练计划、比赛 HUD 实时更新无延迟 |
| **Mile 5** | TestFlight 无崩溃，App Store Connect 合规检查全绿 |
| **后台 Day 10** | 生产环境稳定运行，错误率 < 0.1%，iOS App 和小程序都可正常调用 |

### 最终发布标准

- [ ] iOS App 版本 1.0.0 在 App Store 上架
- [ ] 小程序版本 1.0.0 在微信小程序平台稳定运行
- [ ] Cloudflare Workers 后台生产稳定，99.9% 可用性
- [ ] 文档完整：用户手册、API 文档、运维手册
- [ ] 团队培训完成：App 使用培训、后台运维培训

---

**创建日期：2026-05-25**  
**最后更新：2026-05-25**  
**维护人：Tactic Team**

*本清单为动态文档，根据实际进展持续更新。*
