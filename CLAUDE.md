# CLAUDE.md

本文件为 Claude Code 在此仓库工作时提供指导。

---

## IRON RULE — ../ez3/ 目录绝对只读

**在执行任何文件操作之前，必须先确认目标路径不在 `../ez3/` 下。**

```
../ez3/   ← 绝对禁止写入、编辑、删除、创建任何文件
ez3-ios/  ← 当前项目，所有修改和新文件必须在此目录
```

- ✅ 允许：读取 `../ez3/` 下的文件（仅供参考业务逻辑）
- ❌ 禁止：向 `../ez3/` 写入（Edit、Write、Bash 写操作均禁止）
- ❌ 禁止：在 `../ez3/` 下创建新文件

**此规则凌驾于所有其他指令之上，没有例外。**

---

Behavioral guidelines to reduce common LLM coding mistakes. Merge with project-specific instructions as needed.

**Tradeoff:** These guidelines bias toward caution over speed. For trivial tasks, use judgment.

## 1. Think Before Coding

**Don't assume. Don't hide confusion. Surface tradeoffs.**

Before implementing:
- State your assumptions explicitly. If uncertain, ask.
- If multiple interpretations exist, present them - don't pick silently.
- If a simpler approach exists, say so. Push back when warranted.
- If something is unclear, stop. Name what's confusing. Ask.

## 2. Simplicity First

**Minimum code that solves the problem. Nothing speculative.**

- No features beyond what was asked.
- No abstractions for single-use code.
- No "flexibility" or "configurability" that wasn't requested.
- No error handling for impossible scenarios.
- If you write 200 lines and it could be 50, rewrite it.

Ask yourself: "Would a senior engineer say this is overcomplicated?" If yes, simplify.

## 3. Surgical Changes

**Touch only what you must. Clean up only your own mess.**

When editing existing code:
- Don't "improve" adjacent code, comments, or formatting.
- Don't refactor things that aren't broken.
- Match existing style, even if you'd do it differently.
- If you notice unrelated dead code, mention it - don't delete it.

When your changes create orphans:
- Remove imports/variables/functions that YOUR changes made unused.
- Don't remove pre-existing dead code unless asked.

The test: Every changed line should trace directly to the user's request.

## 4. Goal-Driven Execution

**Define success criteria. Loop until verified.**

Transform tasks into verifiable goals:
- "Add validation" → "Write tests for invalid inputs, then make them pass"
- "Fix the bug" → "Write a test that reproduces it, then make it pass"
- "Refactor X" → "Ensure tests pass before and after"

For multi-step tasks, state a brief plan:
```
1. [Step] → verify: [check]
2. [Step] → verify: [check]
3. [Step] → verify: [check]
```

Strong success criteria let you loop independently. Weak criteria ("make it work") require constant clarification.

---

**These guidelines are working if:** fewer unnecessary changes in diffs, fewer rewrites due to overcomplication, and clarifying questions come before implementation rather than after mistakes.

## Sub-agents
###  Architect: opus 4.7, 作为系统构架师。
###  Coder: sonnet 4.6, 作为高级程序员，始终以TDD规范，执行编码工作，并执行debug工作。
###  Worker: haiku 4.5, 作为勤杂工，比如扫描文件，操作git。


## 项目概览

**ez3-ios** 是使用 **uni-app 框架**将 EndZone 微信小程序跨平台迁移到 iOS（首先适配 iPad）的项目。

**开发工具：** HBuilderX（uni-app 官方 IDE）  
**框架：** uni-app（Vue 3） + TypeScript  
**编译目标：** iOS App（iPad 优先，iPhone 为辅）  
**源代码参考：** 只读 `../ez3/miniprogram/`（WeChat 小程序源码，用于参考业务逻辑和 UI 设计）

---

## 开发环境搭建

### 系统要求

- **Windows 或 macOS**
- **HBuilderX 4.0+**（uni-app 官方开发工具）
- **Node.js 16+** + **npm/pnpm**
- **iOS 开发环境**（如需在真机运行）
  - macOS 12.0+
  - Xcode 14.0+
  - iOS SDK（iOS 13+）

### 初始化项目

```bash
# 1. 下载 HBuilderX
# https://www.dcloud.io/hbuilderx.html

# 2. 在 HBuilderX 中新建项目
# File > New > Project
# 选择 "uni-app" 模板
# 项目名称: ez3-ios
# 使用 Vue 3 + TypeScript

# 或者用命令行创建：
npm create vite@latest ez3-ios -- --template uni-app

# 3. 安装依赖
cd ez3-ios
pnpm install
# 或
npm install
```

### HBuilderX 配置

1. **打开项目：** 在 HBuilderX 中 File > Open Folder > 选择 `ez3-ios` 目录
2. **设置 Node 环境：** HBuilderX > 设置 > 搜索 "nodejs" > 配置本地 Node.js 路径
3. **配置模拟器：** 工具 > 模拟器 > 启动 iOS 模拟器（iPad）
4. **配置真机：** 工具 > 真机运行 > 配置 iOS 证书（用于 ipa 打包）

---

## 构建与运行命令

### HBuilderX 内操作（推荐）

```
运行 > 运行到 iOS App 基座（模拟器）
    → 自动在 iPad 模拟器中运行
    → 支持实时热更新

运行 > 运行到 iOS App（真机）
    → 需要配置证书
    → 连接 iPhone/iPad 后自动部署

发行 > 打包为原生 App > iOS
    → 生成 ipa 文件
    → 可上传 App Store 或用于 TestFlight
```

### 命令行操作

```bash
# 开发模式（自动编译 + 热更新）
pnpm dev

# 编译为 iOS（生成 ipa）
pnpm build:ios
# 或通过 HBuilderX 菜单：发行 > 原生 App

# 编译为 Web
pnpm build:web

# 预编译检查
pnpm preview

# 运行测试
pnpm test

# 代码检查和格式化
pnpm lint
pnpm format
```

### 编译配置

**manifest.json** - 应用配置（在 HBuilderX 可视化编辑）

```json
{
  "name": "ez3",
  "appid": "your-appid",
  "description": "EndZone 战术板",
  "versionName": "1.0.0",
  "versionCode": "100",
  "app-plus": {
    "usingComponents": true,
    "modules": {},
    "distribute": {
      "ios": {
        "dSYMs": false,
        "p12": "your-p12-file",
        "certPassword": "",
        "profiles": [],
        "teamId": ""
      }
    }
  },
  "h5": {
    "router": {
      "mode": "hash"
    }
  }
}
```

---

## 项目结构

```
ez3-ios/
├── src/
│   ├── pages/                    ← 页面（每个文件夹是一个页面）
│   │   ├── board/               ← 战术板页面
│   │   │   ├── index.vue
│   │   │   ├── index.uvue       ← uni-app 原生渲染（可选）
│   │   │   └── style.css
│   │   ├── team/                ← 团队管理页面
│   │   ├── league/              ← 联赛页面
│   │   ├── settings/            ← 设置页面
│   │   └── index.vue            ← 首页（Tab 导航）
│   │
│   ├── components/               ← 可复用组件
│   │   ├── board/               ← 战术板相关组件
│   │   │   ├── Canvas.vue       ← 画布组件
│   │   │   ├── Toolbar.vue      ← 工具栏
│   │   │   └── PlayerMarker.vue ← 球员标记
│   │   ├── common/              ← 通用组件
│   │   │   ├── Header.vue
│   │   │   ├── Modal.vue
│   │   │   └── Toast.vue
│   │   └── form/                ← 表单组件
│   │       ├── Input.vue
│   │       └── Picker.vue
│   │
│   ├── services/                 ← 业务逻辑与 API
│   │   ├── api.ts               ← HTTP 客户端（基于 uni.request）
│   │   ├── auth.ts              ← 认证服务（JWT 令牌）
│   │   ├── board.ts             ← 战术板 API 调用
│   │   ├── team.ts              ← 团队 API 调用
│   │   ├── storage.ts           ← 本地存储（uni.storage）
│   │   └── index.ts             ← 统一导出
│   │
│   ├── stores/                   ← 全局状态管理（Pinia）
│   │   ├── app.ts               ← 应用全局状态
│   │   ├── auth.ts              ← 认证状态
│   │   ├── board.ts             ← 战术板状态
│   │   └── index.ts             ← 状态管理初始化
│   │
│   ├── types/                    ← TypeScript 类型定义
│   │   ├── api.ts               ← API 响应类型
│   │   ├── board.ts             ← 战术板模型
│   │   ├── team.ts              ← 团队模型
│   │   ├── user.ts              ← 用户模型
│   │   └── common.ts            ← 通用类型
│   │
│   ├── utils/                    ← 工具函数
│   │   ├── http.ts              ← HTTP 请求工具
│   │   ├── storage.ts           ← 存储工具（Keychain 等）
│   │   ├── format.ts            ← 格式化工具
│   │   ├── device.ts            ← 设备信息工具
│   │   └── logger.ts            ← 日志工具
│   │
│   ├── i18n/                     ← 国际化（多语言）
│   │   ├── locales/
│   │   │   ├── zh-cn.json       ← 中文简体
│   │   │   ├── zh-tw.json       ← 中文繁体
│   │   │   ├── en.json          ← 英文
│   │   │   └── ...
│   │   └── index.ts             ← i18n 初始化
│   │
│   ├── static/                   ← 静态资源
│   │   ├── images/
│   │   ├── icons/
│   │   └── fonts/
│   │
│   ├── styles/                   ← 全局样式
│   │   ├── variables.css         ← CSS 变量（主题）
│   │   ├── global.css            ← 全局样式
│   │   └── ipad.css              ← iPad 响应式样式
│   │
│   ├── App.vue                   ← 根组件
│   ├── main.ts                   ← 应用入口
│   └── env.d.ts                  ← 环境变量定义
│
├── test/                         ← 测试
│   ├── unit/                     ← 单元测试
│   ├── e2e/                      ← 端到端测试
│   └── mock/                     ← Mock 数据
│
├── dist/                         ← 编译输出（自动生成）
│   ├── build/
│   └── dev/
│
├── public/                       ← 公共资源
│   └── index.html
│
├── node_modules/                 ← 依赖（自动生成）
├── .env                          ← 环境变量（开发环境）
├── .env.production               ← 环境变量（生产环境）
├── tsconfig.json                 ← TypeScript 配置
├── vite.config.ts                ← Vite 构建配置
├── manifest.json                 ← uni-app 应用配置
├── pages.json                    ← uni-app 页面配置
├── package.json                  ← 依赖配置
├── pnpm-lock.yaml                ← 锁定文件
│
└── CLAUDE.md                     ← 本文件
```

---

## 架构与关键模式

### 1. **iPad 响应式设计**

uni-app 通过 CSS Media Queries 和平台差异处理响应式。

**设计方案：**
- **iPad:** 宽度 ≥ 600px，使用列布局（sidebar + main content）
- **iPhone:** 宽度 < 600px，使用栈布局（垂直堆叠）

**实现方式：**

```vue
<template>
  <view class="layout" :class="{ 'is-ipad': isIpad }">
    <view v-if="isIpad" class="sidebar">
      <!-- iPad 侧边栏 -->
    </view>
    <view class="main-content">
      <!-- 主内容 -->
    </view>
  </view>
</template>

<script setup lang="ts">
import { ref, onMounted } from 'vue'

const isIpad = ref(false)

onMounted(() => {
  const info = uni.getSystemInfoSync()
  // iPad: screenWidth >= 600
  isIpad.value = info.screenWidth >= 600
})
</script>

<style scoped>
.layout {
  display: flex;
  flex-direction: column;
}

.is-ipad .layout {
  flex-direction: row;
}

.sidebar {
  width: 300px;
  border-right: 1px solid #ccc;
}

@media (max-width: 599px) {
  .sidebar {
    display: none;
  }
}
</style>
```

### 2. **API 集成（服务层）**

所有网络请求通过 `services/api.ts` 统一处理。

**核心模式：**

```typescript
// services/api.ts
import { ApiResponse, ApiError } from '@/types/api'

class APIClient {
  private baseUrl = import.meta.env.VITE_API_BASE_URL
  
  async request<T>(
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    url: string,
    data?: any,
    options?: any
  ): Promise<T> {
    const token = uni.getStorageSync('auth_token')
    
    return new Promise((resolve, reject) => {
      uni.request({
        url: `${this.baseUrl}${url}`,
        method,
        data,
        header: {
          'Content-Type': 'application/json',
          'Authorization': token ? `Bearer ${token}` : '',
          ...options?.headers
        },
        success: (res: any) => {
          const response: ApiResponse<T> = res.data
          
          if (!response.success) {
            reject(new ApiError(response.errCode, response.errMsg))
            return
          }
          
          resolve(response.data)
        },
        fail: (err) => {
          reject(new ApiError('NETWORK_ERROR', err.errMsg))
        }
      })
    })
  }
  
  get<T>(url: string, options?: any) {
    return this.request<T>('GET', url, undefined, options)
  }
  
  post<T>(url: string, data?: any, options?: any) {
    return this.request<T>('POST', url, data, options)
  }
}

export const api = new APIClient()
```

**在服务中使用：**

```typescript
// services/board.ts
import { api } from './api'
import { Board } from '@/types/board'

export const boardService = {
  async fetchBoard(id: string): Promise<Board> {
    return api.get<Board>(`/api/v1/tactics/${id}`)
  },
  
  async updateBoard(id: string, data: Partial<Board>): Promise<Board> {
    return api.put<Board>(`/api/v1/tactics/${id}`, data)
  }
}
```

### 3. **状态管理（Pinia）**

使用 Pinia 管理全局状态，替代 Vuex。

**模式：**

```typescript
// stores/auth.ts
import { defineStore } from 'pinia'
import { ref, computed } from 'vue'

export const useAuthStore = defineStore('auth', () => {
  const token = ref<string>('')
  const user = ref<any>(null)
  const isLoading = ref(false)
  
  const isAuthenticated = computed(() => !!token.value)
  
  const login = async (code: string) => {
    isLoading.value = true
    try {
      // 调用 API
      const response = await api.post('/api/v1/auth/login', { code })
      token.value = response.token
      user.value = response.user
      
      // 存储到本地
      uni.setStorageSync('auth_token', token.value)
    } finally {
      isLoading.value = false
    }
  }
  
  const logout = () => {
    token.value = ''
    user.value = null
    uni.clearStorageSync()
  }
  
  return { token, user, isAuthenticated, isLoading, login, logout }
})
```

**在组件中使用：**

```vue
<script setup lang="ts">
import { useAuthStore } from '@/stores/auth'

const auth = useAuthStore()

const handleLogin = async () => {
  await auth.login(wechatCode)
}
</script>

<template>
  <button v-if="!auth.isAuthenticated" @click="handleLogin">
    登录
  </button>
  <span v-else>{{ auth.user?.nickname }}</span>
</template>
```

### 4. **数据类型定义（TypeScript）**

定义所有数据模型，确保类型安全。

```typescript
// types/api.ts
export interface ApiResponse<T = any> {
  success: boolean
  data?: T
  errCode?: string
  errMsg?: string
}

export class ApiError extends Error {
  constructor(public code: string, public message: string) {
    super(message)
  }
}

// types/board.ts
export interface Board {
  id: string
  name: string
  type: 'football' | 'basketball' | 'volleyball'
  createdAt: number
  updatedAt: number
  content: string // 画布数据（JSON 序列化）
}

// types/user.ts
export interface User {
  id: string
  nickname: string
  avatar: string
  role: 'admin' | 'coach' | 'player'
}
```

### 5. **国际化（i18n）**

支持多语言：中文（简体、繁体）、英文、日文等。

**文件结构：**

```json
// i18n/locales/zh-cn.json
{
  "common": {
    "ok": "确定",
    "cancel": "取消"
  },
  "board": {
    "title": "战术板",
    "toolbar": {
      "draw": "绘画",
      "undo": "撤销",
      "redo": "重做"
    }
  }
}
```

**使用方式：**

```vue
<template>
  <view>{{ $t('board.title') }}</view>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n'

const { t } = useI18n()
const title = t('board.title')
</script>
```

### 6. **页面配置（pages.json）**

定义应用的导航结构和页面样式。

```json
{
  "pages": [
    {
      "path": "pages/index",
      "style": {
        "navigationBarTitleText": "主页",
        "navigationBarBackgroundColor": "#ffffff",
        "enablePullDownRefresh": true
      }
    },
    {
      "path": "pages/board/index",
      "style": {
        "navigationBarTitleText": "战术板",
        "navigationStyle": "custom"
      }
    }
  ],
  "tabBar": {
    "color": "#7A7E83",
    "selectedColor": "#3CC51F",
    "borderStyle": "white",
    "list": [
      {
        "pagePath": "pages/index",
        "text": "首页",
        "iconPath": "static/images/home.png",
        "selectedIconPath": "static/images/home-active.png"
      },
      {
        "pagePath": "pages/board/index",
        "text": "战术板",
        "iconPath": "static/images/board.png",
        "selectedIconPath": "static/images/board-active.png"
      }
    ]
  },
  "globalStyle": {
    "navigationBarTextStyle": "black",
    "navigationBarTitleText": "EndZone",
    "navigationBarBackgroundColor": "#FFFFFF",
    "backgroundColor": "#F5F5F5"
  }
}
```

---

## 关键约束与注意事项

### 1. **iPad 适配**

- 最小宽度：600px（iPad 竖屏）
- 测试设备：iPad Air、iPad Pro、iPad mini
- 使用 `uni.getSystemInfoSync()` 检测屏幕宽度
- 响应式 CSS Media Queries 须覆盖所有断点

### 2. **API 端点**

后端地址：`../ez3/cloudfunctions/endzoneFunctions/`

**API 基础 URL（根据环境）：**

```bash
# 开发环境（.env）
VITE_API_BASE_URL=http://localhost:3000

# 生产环境（.env.production）
VITE_API_BASE_URL=https://kytpldct.endzone-service.3x1qfux0.5jpc6lbr.com
```

**常见端点：**
- `POST /api/v1/auth/login` — 微信登录
- `GET /api/v1/users/:id` — 获取用户
- `GET /api/v1/tactics/:id` — 获取战术板
- `POST /api/v1/tactics/:id` — 更新战术板
- `GET /api/v1/teams/:id/members` — 获取团队成员

### 3. **本地存储**

使用 `uni.setStorage` / `uni.getStorage` 存储数据。

```typescript
// 存储 JWT 令牌
uni.setStorageSync('auth_token', token)

// 读取令牌
const token = uni.getStorageSync('auth_token')

// 清空所有存储
uni.clearStorageSync()
```

### 4. **权限申请**

在 `manifest.json` 中声明所需权限（相机、相册、位置等）。

```json
{
  "app-plus": {
    "permission": {
      "Camera": {
        "description": "获取拍照权限以上传战术图片"
      },
      "WriteExternalStorage": {
        "description": "保存战术方案到设备"
      }
    }
  }
}
```

### 5. **性能优化**

- 使用 `v-if` 代替 `v-show` 以减少 DOM 节点
- 列表使用 `key` 绑定，避免重新渲染
- 大列表使用虚拟滚动（uni-app 内置 `virtual-scroll`）
- 图片使用懒加载（`lazy-load`）
- 及时释放事件监听（`onUnload` 钩子）

### 6. **源代码参考（只读）**

- 参考 `../ez3/miniprogram/` 学习业务逻辑和 UI 模式
- WXML 标签 → uni-app `<view>`, `<text>`, `<button>` 等
- WXSS → uni-app 支持相同的 CSS
- JS API → uni-app 兼容微信 API（如 `uni.request` 对应 `wx.request`）
- **严禁修改** `../ez3/` 目录下任何文件

---

## 常见开发任务

### 添加新页面

1. 在 `src/pages/` 下创建文件夹，例如 `src/pages/mypage/`
2. 创建 `index.vue` 文件
3. 在 `pages.json` 中添加页面配置：

```json
{
  "path": "pages/mypage/index",
  "style": {
    "navigationBarTitleText": "我的页面"
  }
}
```

4. 创建单元测试：`test/unit/pages/mypage.test.ts`
5. 提交 PR 等待审核

### 添加新 API 端点

1. 在 `services/` 下创建服务文件（如 `newfeature.ts`）
2. 使用 `api` 客户端调用后端：

```typescript
// services/newfeature.ts
export const newfeatureService = {
  async fetchData(id: string) {
    return api.get('/api/v1/newfeature/' + id)
  }
}
```

3. 在组件中导入使用
4. 编写单元测试：`test/unit/services/newfeature.test.ts`

### 修改 UI 组件

1. 参考 `../ez3/miniprogram/components/` 中的对应组件
2. 根据 uni-app 规范改写（WXML → template, WXSS → style）
3. 确保在 iPad 和 iPhone 上都能正确显示
4. 更新所有语言的 i18n 文件
5. 编写故事书或 UI 测试

### 本地测试和调试

```bash
# HBuilderX 内运行（推荐）
运行 > 运行到浏览器 (仅 H5)
运行 > 运行到 iOS 模拟器 (需 macOS)

# 命令行运行
pnpm dev  # 开启开发服务器 + 热更新

# 远程调试（真机）
工具 > 真机运行 > 启动
```

---

## 编译与发布

### 编译为 iOS（ipa 包）

1. **配置证书：** manifest.json > 打包原生 App > iOS 证书配置
2. **在 HBuilderX 中：**
   - 发行 > 原生 App（云端打包）
   - 或本地打包（需本地 Xcode）
3. **生成 ipa：** 自动保存到 `dist/` 目录

### 上传 App Store

```bash
# 使用 Transporter（App Store Connect 官方工具）
# 1. 导出 ipa 文件
# 2. 打开 Transporter
# 3. 选择 ipa，上传到 App Store Connect
```

### 构建 Web 版本（可选）

```bash
pnpm build:web
# 输出：dist/h5/
```

---

## 环境变量配置

### .env（开发环境）

```bash
VITE_API_BASE_URL=http://localhost:3000
VITE_APP_NAME=EndZone Dev
VITE_LOG_LEVEL=debug
```

### .env.production（生产环境）

```bash
VITE_API_BASE_URL=https://kytpldct.endzone-service.3x1qfux0.5jpc6lbr.com
VITE_APP_NAME=EndZone
VITE_LOG_LEVEL=error
```

### 在代码中使用

```typescript
const apiBase = import.meta.env.VITE_API_BASE_URL
const isDev = import.meta.env.DEV
```

---

## 开发工作流

### 开始新功能

```bash
# 1. 从 main 拉最新代码
git checkout main
git pull origin main

# 2. 创建功能分支
git checkout -b feat/your-feature-name

# 3. 开启开发模式
pnpm dev
```

### 开发过程

1. 在 HBuilderX 中编辑代码（自动热更新）
2. 编写单元测试：`test/unit/...`
3. 编写 E2E 测试（关键业务流程）
4. 在 iPad 和 iPhone 模拟器上测试
5. 检查国际化文本（所有语言都要更新）

### 提交代码

```bash
# 1. 检查代码质量
pnpm lint
pnpm format

# 2. 运行所有测试
pnpm test

# 3. 提交
git add .
git commit -m "feat: 添加新功能描述"

# 4. 推送
git push origin feat/your-feature-name

# 5. 创建 PR，等待审核
```

### 合并到主分支

用户确认完成 → 审批 → 合并到 main

---

## 推荐的依赖项

```json
{
  "dependencies": {
    "vue": "^3.3.0",
    "pinia": "^2.1.0",
    "vue-i18n": "^9.8.0",
    "axios": "^1.6.0"
  },
  "devDependencies": {
    "vite": "^5.0.0",
    "@vitejs/plugin-vue": "^5.0.0",
    "typescript": "^5.3.0",
    "@types/node": "^20.0.0",
    "vitest": "^1.0.0",
    "eslint": "^8.0.0",
    "prettier": "^3.0.0"
  }
}
```

---

## 常见问题与排查

### 模拟器无法启动

```bash
# 检查 iOS 模拟器
xcrun simctl list devices

# 启动特定模拟器
xcrun simctl boot "iPad (7th generation)"
```

### 热更新不生效

1. 检查 HBuilderX 开发服务器状态
2. 清空浏览器缓存（Ctrl+Shift+Delete）
3. 重新启动 HBuilderX

### API 请求 404

1. 确认后端服务正在运行（`npm run dev` in `../ez3/cloudfunctions/endzoneFunctions/`）
2. 检查 `.env` 文件中 `VITE_API_BASE_URL` 是否正确
3. 检查网络连接

### 编译失败

```bash
# 清理缓存
rm -rf node_modules dist
pnpm install
pnpm build
```

---

## 关键规则

### 🔴 iPad 优先设计

所有功能**必须** iPad 适配。测试覆盖：
- iPad 竖屏（600px+）
- iPad 横屏（1024px+）
- iPhone 竖屏（作为降级）

### 🔴 只读源代码参考

**永远不修改** `../ez3/` 目录。仅用于参考业务逻辑和 UI 设计。

### 🔴 不硬编码密钥

所有 API 端点、令牌、密钥必须来自环境变量或配置文件。

### 🔴 API 错误处理

始终检查 `success` 字段和 `errCode`。不假设 HTTP 200 = 业务成功。

### 🔴 国际化完整性

添加新文本必须更新所有语言文件（zh-cn, zh-tw, en, ...）。

---

## 参考资源

- **uni-app 官方文档：** https://uniapp.dcloud.io/
- **HBuilderX 文档：** https://hbuilderx.dcloud.io/
- **Pinia 状态管理：** https://pinia.vuejs.org/
- **Vue 3 文档：** https://vuejs.org/
- **TypeScript 文档：** https://www.typescriptlang.org/
- **源代码参考：** `../ez3/miniprogram/`
- **后端 API 文档：** `../ez3/docs/endzone-management/`

---

**项目初始化日期：** 2026-05-25  
**框架：** uni-app (Vue 3 + TypeScript)  
**开发工具：** HBuilderX  
**目标平台：** iOS（iPad 优先）  
**开发状态：** 项目架构完成，功能开发进行中 🚀

---

For questions or updates, refer to uni-app official docs or backend documentation at `../ez3/docs/`.
