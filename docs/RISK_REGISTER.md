# 风险注册表与监控方案

> **项目：** ez3-ios 迁移  
> **版本：** v1.1  
> **日期：** 2026-05-25

---

## 风险分类与评分矩阵

### 严重级别定义

| 级别 | 定义 | 影响 | 处理优先级 |
|------|------|------|----------|
| **CRITICAL** | 直接导致项目失败或审核被拒 | 立即停工 | 必须在发现当日解决 |
| **HIGH** | 重大功能缺陷或性能问题 | 推迟发布 | 必须在本里程碑内解决 |
| **MEDIUM** | 局部功能问题或用户体验下降 | 有限度推迟 | 在相关里程碑内解决 |
| **LOW** | 边界情况或性能优化空间 | 可累积到下一版本 | 在列表中追踪 |

### 概率分类

| 概率 | 定义 | 举例 |
|------|------|------|
| **Very High** (>80%) | 几乎必然发生 | 微信 wx.login() 在 iOS 不可用 |
| **High** (50-80%) | 很可能发生 | API 响应格式差异 |
| **Medium** (20-50%) | 有可能发生 | Workers CPU 限制导致超时 |
| **Low** (<20%) | 不太可能发生 | 第三方库突然弃坑 |

---

## 识别的风险列表

### 1️⃣ 编辑器状态管理风险

#### R1.1：setData → commitScene 转换失败（CRITICAL, Very High）

**描述：**  
WeChat 的 `Component().setData()` 模式与 Vue 3 响应式系统不兼容。迁移时若 `commitScene` 触发机制不完善，拖拽球员后 Canvas 不会重绘，导致 UI 假死。

**影响范围：** Mile 2（编辑器核心）  
**后续阻塞：** Mile 2 无法通过，Mile 3-5 全部阻塞

**预防措施：**
- [ ] 在 `src/components/ez-editor/ez-editor.vue` 中使用 `markRaw(scene)` 包裹场景数据
- [ ] 为每个状态变更提供 `commitScene(updater)` 方法
- [ ] 所有 Controller 类接收 `commitScene` 作为依赖注入，替代 `this.ctx.setData()`
- [ ] 创建单元测试验证 `commitScene` 触发 watch 重绘

**监控方案：**
- **监控节点：** Mile 2 第 1 周
- **验收标准：** 拖拽 5 个球员后立即看到 Canvas 重绘（无延迟 > 100ms）
- **检验方法：** 在 iPad 16.4 模拟器上手动拖拽测试，记录帧率（FPS ≥ 30）

**应急处理：**
1. 若 commitScene 触发延迟 > 100ms：
   - 检查 watch 依赖是否配置正确
   - 增加 renderTick ref 的粒度（改为按功能分段触发）
2. 若某些 Controller 类的 setData 遗漏：
   - 扫描源码中所有 `this.ctx.setData` 调用（grep）
   - 逐个转换为 commitScene 模式
   - 添加单元测试确保覆盖

**所有者：** [Frontend Lead]

---

#### R1.2：Controller 类依赖注入混乱（HIGH, Medium）

**描述：**  
ez-editor 包含 10 个 Controller 类（canvas-manager, interaction, tool-handler 等），各类之间有依赖关系。若依赖注入顺序错误，可能导致循环依赖或 undefined 错误。

**影响范围：** Mile 2（编辑器模块）  
**后续阻塞：** 编辑器功能受限

**预防措施：**
- [ ] 绘制 Controller 类依赖关系图（DAG）
- [ ] 使用依赖注入容器管理所有 Controller 的生命周期
- [ ] 编写集成测试验证所有 Controller 正确初始化

**监控方案：**
- **监控节点：** Mile 2 第 2 周
- **验收标准：** 所有 10 个 Controller 类可正确实例化，无 undefined 错误
- **检验方法：** 启动应用，打开编辑器，检查浏览器控制台是否有 DI 错误

**应急处理：**
1. 使用更简单的依赖管理（避免容器）：直接在 ez-editor.vue 中按顺序创建
2. 如果仍有循环依赖：重构代码以消除循环（提取共享逻辑到新模块）

**所有者：** [Frontend Lead]

---

### 2️⃣ 触摸坐标系风险

#### R2.1：Touch 坐标偏移（CRITICAL, Very High）

**描述：**  
Canvas 绘制坐标与触摸输入坐标系必须对齐。在 iPad 横屏 + sidebar 展开的场景下，Canvas 有额外的水平偏移。若坐标归一化不正确，所有 hit-test（点击检测）都会偏移，导致拖拽球员时目标错位。

**影响范围：** Mile 1（touch-adapter）→ Mile 2（编辑器交互）  
**后续阻塞：** 编辑器交互完全失效

**技术细节：**
- Canvas 的 getBoundingClientRect() 返回相对于视口的位置
- Touch 事件的 clientX/clientY 也是相对于视口
- 正确计算：`ballX = touchX - canvasRect.left; ballY = touchY - canvasRect.top`
- 错误计算：直接使用 `touchX, touchY` → 偏移量 = sidebar 宽度（通常 250px）

**预防措施：**
- [ ] 在 `src/platform/touch-adapter.ts` 中实现坐标归一化：
  ```typescript
  export function normalizeTouchEvent(event: TouchEvent, canvasElement: HTMLElement) {
    const rect = canvasElement.getBoundingClientRect()
    return {
      x: event.touches[0].clientX - rect.left,
      y: event.touches[0].clientY - rect.top,
      clientX: event.touches[0].clientX,
      clientY: event.touches[0].clientY,
    }
  }
  ```
- [ ] 在 ez-interaction.ts 中调用此适配器
- [ ] 编写单元测试验证坐标计算（特别是 sidebar 展开场景）

**监控方案：**
- **监控节点：** Mile 2 第 3 周
- **验收标准：** iPad 横屏 + sidebar 展开时，点击球员准确率 ≥ 95%
- **检验方法：** 
  1. iPad 16.4 模拟器横屏，展开 sidebar
  2. 点击 5 个球员，验证选中的是目标球员
  3. 重复 10 次，成功率 ≥ 9 次
  4. 使用屏幕录制记录测试过程

**应急处理：**
1. 若坐标仍有偏移：
   - 在浏览器开发者工具中打印 Canvas rect 和 Touch 坐标
   - 对比视觉位置和计算值，找出差值
   - 调整坐标变换公式
2. 如果是 Canvas 缩放导致的偏移：
   - 乘以 devicePixelRatio（Retina 屏）
   - 乘以 Canvas CSS scale 系数

**所有者：** [Frontend Lead]

---

### 3️⃣ 后端接口风险

#### R3.1：Apple Sign In 后端端点未就绪（HIGH, High）

**描述：**  
iOS App 不能使用 wx.login()，必须使用 Apple Sign In。后端需要新增 `/loginWithApple` 接口。若后端开发延期，iOS 应用将无法登录，导致无法进行任何用户验证相关的开发（Mile 2 及之后）。

**影响范围：** Mile 0（决策）→ Mile 2（登录）  
**后续阻塞：** Mile 2 完全无法测试

**预防措施：**
- [ ] **Mile 0 第 1 天**：与后端团队确认 `/loginWithApple` 开发排期
- [ ] 后端实现框架（Day 4，见后台迁移计划 Part 2）：
  ```javascript
  async function loginWithApple(event) {
    const { identityToken } = event
    // 1. 验证 Apple JWT 签名
    // 2. 提取 payload.sub
    // 3. 查找或创建用户
    // 4. 返回 uid
  }
  ```
- [ ] iOS 与后端对接测试（Day 9）

**监控方案：**
- **监控节点：** Mile 0 完成时，后端排期已确认
- **验收标准：** 后端承诺完成日期 ≤ Mile 2 开始时间（Week 3）
- **检验方法：** 后端提供开发计划文档，包含详细的任务分解和时间表

**应急处理：**
1. 若后端无法在 Week 3 完成：
   - iOS 先用邮箱密码登录（标准 JWT 注册/登录）
   - 后端完成 Apple Sign In 后再升级
   - 计划延迟 1-2 周
2. 若后端已完成但接口有 bug：
   - iOS 和后端联合调试
   - 在 TestFlight 中并行测试两个登录方式

**所有者：** [Backend Lead]

---

#### R3.2：API 响应格式差异（MEDIUM, High）

**描述：**  
现有的微信小程序后端和新的 Cloudflare Workers 后台同时运行，都需要遵循相同的 API 契约 `{ type, payload }`。若两个后台的响应格式不一致（如字段顺序、null 处理、错误码），会导致 iOS 应用在某些操作上失败。

**影响范围：** 整个项目（后台迁移并行）  
**后续阻塞：** iOS 应用无法与生产后台通信

**预防措施：**
- [ ] 编写完整的 API 契约文档（见 Part 2 双后台架构设计）
- [ ] 在 Part 2 Day 3 中验证核心路由响应格式
- [ ] 编写对比脚本：同时调用两个后台的相同操作，对比 JSON 响应
- [ ] 建立 API 回归测试（golden files）

**监控方案：**
- **监控节点：** Part 2 Day 8-10（集成测试）
- **验收标准：** iOS App 和小程序对相同操作的网络请求 payload 完全相同
- **检验方法：**
  1. 拦截网络请求（iOS DevTools 或 Charles Proxy）
  2. 记录操作序列的所有请求和响应
  3. 用 JSON diff 工具对比两个后台的响应

**应急处理：**
1. 若格式不一致：
   - 识别差异项（如字段名、类型）
   - 在 API 适配层添加转换逻辑（schema mapping）
   - 更新 API 文档以反映规范格式
2. 若错误码不一致：
   - 统一错误码枚举（error-codes.js）
   - 在两个后台中都使用相同的枚举值

**所有者：** [Backend Lead + Frontend Lead]

---

### 4️⃣ 基础设施风险

#### R4.1：Workers CPU 时间限制（MEDIUM, Medium）

**描述：**  
Cloudflare Workers 对单个请求的 CPU 时间有严格限制：
- 免费版：10 毫秒
- Pro/Business：50 毫秒

复杂的 MongoDB 聚合查询（如统计、搜索）可能超时，导致请求失败。

**影响范围：** Part 2（后台迁移）  
**后续阻塞：** 部分 API 端点在生产环境不稳定

**预防措施：**
- [ ] 在 Part 2 Day 2-3 中测试关键查询的执行时间
- [ ] 优化 MongoDB 查询：添加索引、减少 $lookup
- [ ] 如果超时风险大：升级到 Workers Paid Plan（提升 CPU 限制到 30 秒）

**监控方案：**
- **监控节点：** Part 2 Day 3（核心 API 路由）
- **验收标准：** 所有 API 端点的 P95 响应时间 < 1 秒
- **检验方法：**
  1. 用 wrangler tail 查看实时日志中的执行时间
  2. 对每个核心路由进行 load test（100 并发请求）
  3. 如有超时，检查 MongoDB 查询计划（explain）

**应急处理：**
1. 若某些查询接近限制（8-9ms）：
   - 降低查询复杂度（分解为多个简单查询）
   - 添加缓存层（Redis 或 Cloudflare KV）
   - 考虑异步处理（job queue）
2. 若无法优化：升级 Workers 套餐

**所有者：** [DevOps + Backend Lead]

---

#### R4.2：MongoDB 连接池耗尽（MEDIUM, Medium）

**描述：**  
每个 Workers 实例可能创建多个 MongoDB 连接，若连接池不当管理，可能导致连接数爆炸或连接泄漏。

**影响范围：** Part 2（后台迁移）  
**后续阻塞：** MongoDB 连接错误，API 请求失败

**预防措施：**
- [ ] 在 Part 2 Day 2 中调整 `utils/db.js` 的连接参数：
  ```javascript
  {
    minPoolSize: 0,        // 不维持空闲连接
    maxPoolSize: 3,        // 限制最大连接数
    waitQueueTimeoutMS: 5000
  }
  ```
- [ ] 添加连接池监控（MongoDB Compass）
- [ ] 编写连接耗尽告警规则

**监控方案：**
- **监控节点：** Part 2 Day 2（连接配置）+ 持续监控
- **验收标准：** 并发 100 请求时，MongoDB 连接数 ≤ 5
- **检验方法：**
  1. 在 MongoDB Atlas > Metrics 中监控连接计数
  2. 用 load test 工具发送 100 并发请求
  3. 观察连接峰值和恢复时间

**应急处理：**
1. 若连接数增长无止境：
   - 检查是否有未关闭的连接（查看代码中的 db.close()）
   - 启用 MongoDB 连接日志调试
   - 考虑使用 Hyperdrive（Cloudflare 的数据库代理，内置连接池优化）
2. 若并发高峰导致 "too many connections" 错误：
   - 暂时增加 maxPoolSize
   - 实现请求排队或速率限制

**所有者：** [DevOps]

---

#### R4.3：文件系统不可用（HIGH, Medium）

**描述：**  
原后台使用 `/tmp` 临时目录存储上传的文件，然后再上传到 R2。Cloudflare Workers 没有文件系统，必须直接流式上传到 R2。若迁移时遗漏这个适配，文件上传功能会完全失效。

**影响范围：** Part 2 Day 5（文件服务）  
**后续阻塞：** 头像上传、战术截图导出都无法工作

**预防措施：**
- [ ] 在 Part 2 Day 1 中标记 multer 为删除项（不在 Worker 依赖中）
- [ ] 在 Part 2 Day 5 中实现直接流式上传：
  ```javascript
  app.post('/upload', async (c) => {
    const formData = await c.req.formData()
    const file = formData.get('file')
    const buffer = await file.arrayBuffer()
    // 直接上传到 R2，无 /tmp 中转
    await uploadToR2(buffer, cloudPath)
  })
  ```
- [ ] 编写 E2E 测试验证文件上传的完整路径

**监控方案：**
- **监控节点：** Part 2 Day 5（文件服务实现）
- **验收标准：** 可上传 100MB 文件，MD5 校验通过，R2 URL 可访问
- **检验方法：**
  1. 用 curl 上传测试文件
  2. 验证 R2 中文件存在
  3. 验证 CDN URL 可下载
  4. 对比上传前后文件的 MD5

**应急处理：**
1. 若某个地方仍在尝试写 /tmp：
   - 全文本搜索 "tmp" 和 "tempfile"
   - 替换为流式处理
2. 若大文件上传超时：
   - 实现分片上传（S3 Multipart Upload）
   - 增加超时时间配置

**所有者：** [Backend Lead]

---

### 5️⃣ iOS 平台风险

#### R5.1：OffscreenCanvas 兼容性（HIGH, Very High）

**描述：**  
iOS 16.4 以下的版本不支持 OffscreenCanvas API。若最低版本要求定为 iOS 15，则需要提供回退方案（使用 <canvas> DOM 元素）。但这会大幅增加复杂度。

**影响范围：** Mile 0（决策）→ Mile 1（Canvas 适配）  
**后续阻塞：** 若不能使用 OffscreenCanvas，Canvas 迁移难度 3 倍增加

**预防措施：**
- [ ] **Mile 0 第 1 天**：确认最低 iOS 版本 = **iOS 16.4**
- [ ] 这样 OffscreenCanvas 直接可用，无需回退方案
- [ ] 在 manifest.json 中声明最低版本，App Store 自动过滤老版本

**监控方案：**
- **监控节点：** Mile 0 前置决策
- **验收标准：** 后端确认或拒绝 iOS 16.4 最低版本
- **检验方法：** 查看 manifest.json 的 `minVersion` 字段

**应急处理：**
1. 若要求支持 iOS 15：
   - 使用 Feature Detection 检查 OffscreenCanvas 支持
   - 提供 DOM Canvas fallback（基于 <canvas> 元素）
   - Fallback 性能会下降 30-50%（无硬件加速）
   - 计划增加 2 周开发时间
2. 若时间紧张，先上线 iOS 16.4+，iOS 15 用户看到 "需要升级系统" 提示

**所有者：** [Product + Frontend Lead]

---

#### R5.2：iPad 屏幕尺寸多样性（MEDIUM, High）

**描述：**  
iPad 有多种屏幕尺寸（7.9" 到 12.9"）和分辨率，Canvas 缩放和触摸准确度可能在不同尺寸上有差异。

**影响范围：** Mile 1（Canvas 适配）→ Mile 2（编辑器交互）  
**后续阻塞：** 某些 iPad 模型上交互失效

**预防措施：**
- [ ] 在 Mile 1 中使用 responsive canvas：
  - 根据 `window.innerWidth / window.innerHeight` 动态调整 Canvas 尺寸
  - 使用 CSS `width: 100%` 和 Canvas `width` 属性分离（显示尺寸 vs 绘制分辨率）
- [ ] 在多种 iPad 模型上测试（9.7", 10.5", 12.9"）

**监控方案：**
- **监控节点：** Mile 2 第 4 周（编辑器 E2E 测试）
- **验收标准：** 3 种 iPad 尺寸上触摸准确率都 ≥ 95%
- **检验方法：**
  1. iPad Air（10.5"）、iPad Pro 12.9"、iPad mini（7.9"）模拟器
  2. 各尺寸上拖拽 10 个球员，验证目标命中率
  3. 测试横屏和竖屏两个方向

**应急处理：**
1. 若某个尺寸上坐标偏移：
   - 检查 Canvas width/height 设置是否与显示尺寸同步
   - 检查 devicePixelRatio 是否正确应用
   - 调整坐标变换公式的缩放系数
2. 若 sidebar 在小屏上太占空间：
   - 改为 bottom sheet（抽屉）设计
   - 或隐藏 sidebar，改为 bottom tab

**所有者：** [Frontend Lead]

---

### 6️⃣ 业务风险

#### R6.1：IAP 推迟影响 Team 功能（HIGH, Medium）

**描述：**  
Mile 4 团队功能本应依赖 IAP 订阅实现权限门控。但 IAP 推迟到 v1.1，导致 v1.0 中所有用户都有 Team 功能访问权。这可能导致：
1. 免费用户使用本应收费的功能
2. 无法测试权限系统

**影响范围：** Mile 4（团队功能）  
**后续阻塞：** 商业模式不清晰

**预防措施：**
- [ ] **Mile 0 决策**：v1.0 强制所有 iOS 用户为 TEAM tier（后端配置）
- [ ] permissions.js 中的 TRIAL tier 限制对 iOS 无效
- [ ] 这样 Team 功能在 v1.0 可完整测试，v1.1 再真正付费门控

**监控方案：**
- **监控节点：** Mile 0 后端确认
- **验收标准：** 后端确认已移除 iOS 用户的 TRIAL tier 限制
- **检验方法：** 后端测试账号登录 iOS App，验证可访问 Team 功能

**应急处理：**
1. 若后端无法强制 TEAM tier：
   - 在 iOS App 端硬编码 tier = TEAM（绕过后端权限）
   - 或在 Mile 5 再实现占位符 IAP 逻辑（不真正扣费）
2. 若商业模式需要重新评估：
   - 与产品团队讨论是否开放 Team 功能为免费
   - 或改为功能精简版免费，高级版付费

**所有者：** [Product + Backend Lead]

---

#### R6.2：TestFlight 用户反馈导致范围扩大（MEDIUM, Low）

**描述：**  
Mile 5 的 TestFlight Beta 测试（1-2 周）可能收到大量功能请求或 bug 报告，导致范围蠕变，推迟上线日期。

**影响范围：** Mile 5（最后冲刺）  
**后续阻塞：** App Store 上线日期延迟

**预防措施：**
- [ ] 在 Mile 5 开始前冻结功能需求（no new features）
- [ ] Beta 反馈分类：CRITICAL bugs 立即修，其余 bug 标记为 v1.1
- [ ] 与测试者沟通清晰的 v1.0 功能范围

**监控方案：**
- **监控节点：** Mile 5 TestFlight 期间
- **验收标准：** CRITICAL 问题 ≤ 5 个，HIGH 问题 ≤ 10 个
- **检验方法：** 建立 issue tracking board，分类汇总 beta 反馈

**应急处理：**
1. 若 CRITICAL 问题过多（> 5）：
   - 评估能否快速修复（< 1 天）
   - 不能修的 critical：可考虑降级为 v1.0.1 热修复
   - 或延迟发布 1-2 周
2. 若 HIGH 问题导致功能无法上线：
   - 临时禁用该功能（后端 feature flag）
   - 发布 v1.0 不含该功能，v1.1 再补上

**所有者：** [Product Lead]

---

### 7️⃣ 组织和沟通风险

#### R7.1：跨团队协作延迟（HIGH, Medium）

**描述：**  
iOS 前端和 Cloudflare 后台需要紧密协作（API 契约、认证、权限）。若后端团队与前端没有定期同步，可能导致两端方向不一致，最后集成困难。

**影响范围：** 整个项目  
**后续阻塞：** Mile 8-10 集成失败，延迟发布

**预防措施：**
- [ ] **Mile 0 期间**：建立共同的 API 设计文档（已有：Part 2 双后台架构）
- [ ] 每周一次技术同步会议（30 分钟）：
  - Monday 上午：回顾上周进度，确认本周计划
  - 讨论接口变更、bug 修复
  - 同步环境配置和 secret
- [ ] 使用共同的 git flow：
  - feature branch 命名规范 `feat/ios-xxxx` 和 `feat/backend-xxxx`
  - PR 前相互 review
  - merge 前验证集成测试

**监控方案：**
- **监控节点：** 每周一次会议，记录议题和 action items
- **验收标准：** 100% 的跨团队 API 变更都经过双方确认
- **检验方法：** 
  1. 建立 API 变更日志（changelog）
  2. 每次变更前在会议中讨论
  3. 在代码中标注相关的 GitHub issue 或会议纪要

**应急处理：**
1. 若某个 API 端点实现方向不一致：
   - 紧急同步会议（当天解决）
  - 一方改代码适配，或两方都调整
   - 更新 API 文档，避免后续混淆
2. 若沟通严重障碍：
   - 指定 single point of contact（API owner）
   - 简化决策流程，减少会议时长

**所有者：** [Tech Lead]

---

## 监控计划和告警规则

### 实时监控仪表板

建议使用以下工具监控项目进度和风险：

| 指标 | 工具 | 告警阈值 | 频率 |
|------|------|---------|------|
| 里程碑延迟 | Jira / Linear | 延迟 > 3 天 | 每日 |
| 测试覆盖率 | Jest / Vitest | < 70% | 每个 PR |
| 构建失败 | CI/CD | 任何失败 | 实时 |
| API 响应时间 | Cloudflare Analytics | P95 > 1s | 每小时 |
| MongoDB 连接数 | MongoDB Atlas | > 5 | 持续监控 |
| iOS App 崩溃率 | TestFlight Analytics | > 0.1% | 每日 |
| 代码质量 | SonarQube / ESLint | 新增 CRITICAL > 0 | 每个 PR |

### 风险评审会议

- **频率：** 每隔 1 周
- **参与者：** Tech Lead, Frontend Lead, Backend Lead, QA Lead, Product Lead
- **议题：**
  1. 高优先级风险的进展和缓解
  2. 新识别的风险
  3. 完成的风险（可从列表中移除）
  4. 关键路径上的障碍

---

## 风险状态追踪

### 风险生命周期

```
识别 → 评估 → 监控 → 触发 → 应急处理 → 解决 → 关闭
```

### 当前风险的状态

| 风险 ID | 状态 | 进度 | 负责人 |
|---------|------|------|--------|
| R1.1 | 监控中 | 预计 Mile 2 W1 验证 | Frontend Lead |
| R1.2 | 监控中 | 预计 Mile 2 W2 验证 | Frontend Lead |
| R2.1 | 监控中 | 预计 Mile 2 W3 验证 | Frontend Lead |
| R3.1 | 监控中 | 等待 Mile 0 确认 | Backend Lead |
| R3.2 | 监控中 | 预计 Part 2 Day 8-10 验证 | Backend + Frontend |
| R4.1 | 监控中 | 预计 Part 2 Day 3 验证 | DevOps |
| R4.2 | 监控中 | 预计 Part 2 Day 2 验证 | DevOps |
| R4.3 | 监控中 | 预计 Part 2 Day 5 验证 | Backend Lead |
| R5.1 | 监控中 | 等待 Mile 0 确认 | Frontend Lead |
| R5.2 | 监控中 | 预计 Mile 2 W4 验证 | Frontend Lead |
| R6.1 | 监控中 | 等待 Mile 0 后端确认 | Product + Backend |
| R6.2 | 监控中 | 预计 Mile 5 第 1 周 | Product Lead |
| R7.1 | 监控中 | 持续监控（每周会议） | Tech Lead |

---

**创建日期：2026-05-25**  
**最后更新：2026-05-25**  
**维护人：Tech Lead**

*本风险注册表为动态文档，每周风险评审会议后更新。*
