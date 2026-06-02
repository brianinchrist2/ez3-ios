# ez3-ios

使用 **uni-app 框架**（Vue 3 + TypeScript）在 **HBuilderX** 中开发编译的 EndZone 跨平台应用。

**目标平台：** iOS（首先适配 iPad）  
**源代码参考（只读）：** `../ez3/miniprogram/`（WeChat 小程序）

---

## 快速开始

### 环境要求

- **HBuilderX 4.0+**（uni-app 官方 IDE）
- **Node.js 16+** + **pnpm/npm**
- **macOS 12.0+**（用于 iOS 编译）
- **Xcode 14.0+**（iOS 开发）

### 安装与配置

#### 1. 安装 HBuilderX

访问 [https://www.dcloud.io/hbuilderx.html](https://www.dcloud.io/hbuilderx.html) 下载安装

#### 2. 在 HBuilderX 中打开项目

```
菜单 > 文件 > 打开文件夹 > 选择 ez3-ios 目录
```

#### 3. 安装依赖

在 HBuilderX 内置终端或系统终端运行：

```bash
cd ez3-ios
pnpm install
# 或
npm install
```

#### 4. 配置 Node 环境（HBuilderX）

```
菜单 > 工具 > 设置 > 搜索 "nodejs"
配置本地 Node.js 安装路径
```

### 运行与编译

#### 在模拟器中运行（推荐开发方式）

```
菜单 > 运行 > 运行到 iOS App 基座（模拟器）
```

自动启动 iPad 模拟器，支持实时热更新。

#### 在真机中运行

```
菜单 > 运行 > 运行到 iOS App（真机）
需要提前配置 iOS 证书
```

#### 编译为 ipa（发布版本）

```
菜单 > 发行 > 原生 App（云端打包）
或本地打包（需配置 Xcode）
```

#### 命令行操作

```bash
# 开发模式（启动热更新）
pnpm dev

# 编译为 iOS
pnpm build:ios

# 运行测试
pnpm test

# 代码检查
pnpm lint
pnpm format
```

---

## 项目结构

```
ez3-ios/
├── src/
│   ├── pages/                 ← 页面（每个文件夹一个页面）
│   │   ├── index.vue          ← 首页（Tab 导航）
│   │   ├── board/             ← 战术板
│   │   ├── team/              ← 团队管理
│   │   ├── league/            ← 联赛
│   │   └── settings/          ← 设置
│   ├── components/            ← 可复用组件
│   ├── services/              ← 业务逻辑与 API
│   ├── stores/                ← Pinia 状态管理
│   ├── types/                 ← TypeScript 类型
│   ├── utils/                 ← 工具函数
│   ├── i18n/                  ← 多语言（中文、英文等）
│   ├── styles/                ← 全局样式
│   ├── App.vue                ← 根组件
│   └── main.ts                ← 应用入口
├── test/                      ← 单元/E2E 测试
├── manifest.json              ← uni-app 应用配置
├── pages.json                 ← 页面导航配置
├── vite.config.ts             ← Vite 构建配置
├── tsconfig.json              ← TypeScript 配置
├── .env                       ← 开发环境变量
├── .env.production            ← 生产环境变量
├── package.json               ← 依赖配置
└── README.md                  ← 本文件
```

详见 [CLAUDE.md](./CLAUDE.md) 获取完整项目结构说明。

---

## 关键命令

| 任务 | 命令 |
|------|------|
| **安装依赖** | `pnpm install` |
| **开发运行** | 在 HBuilderX 中：运行 > 运行到 iOS App 基座 |
| **开发服务器** | `pnpm dev` |
| **编译 iOS** | 在 HBuilderX 中：发行 > 原生 App |
| **运行测试** | `pnpm test` |
| **代码检查** | `pnpm lint` |
| **格式化代码** | `pnpm format` |
| **构建 Web 版** | `pnpm build:web` |

---

## 开发工作流

### 1. 从最新代码开始

```bash
git checkout main
git pull origin main
git checkout -b feat/your-feature-name
```

### 2. 开启开发模式

在 HBuilderX 中：**运行 > 运行到 iOS App 基座**

代码修改会自动热更新到模拟器

### 3. 编写代码

- 新建页面：在 `src/pages/` 中创建文件夹 + `index.vue`
- 新建组件：在 `src/components/` 中创建 `.vue` 文件
- 新建服务：在 `src/services/` 中创建 `.ts` 文件
- 编写测试：在 `test/` 中创建对应测试

### 4. 更新国际化

任何新增文本**必须**更新所有语言文件：

- `src/i18n/locales/zh-cn.json` （中文简体）
- `src/i18n/locales/zh-tw.json` （中文繁体）
- `src/i18n/locales/en.json` （英文）

### 5. 测试

```bash
# iPad 和 iPhone 模拟器都要测试
# 至少覆盖 iPad 竖屏（600px+）和 iPhone 竖屏（<600px）

pnpm test
```

### 6. 提交代码

```bash
git add .
git commit -m "feat: 添加新功能"
git push origin feat/your-feature-name
```

### 7. 创建 PR 等待审核

用户确认完成后，合并到 main

---

## 架构概览

### 技术栈

- **框架：** uni-app（Vue 3）
- **语言：** TypeScript
- **状态管理：** Pinia
- **国际化：** vue-i18n
- **API 客户端：** uni.request（uni-app 内置）
- **本地存储：** uni.storage（uni-app 内置）

### API 集成

所有网络请求通过 `services/api.ts` 集中管理：

```typescript
// 示例：调用 API
import { boardService } from '@/services/board'

const board = await boardService.fetchBoard(id)
```

后端地址（根据环境自动切换）：

- **开发：** `http://localhost:3000` （.env）
- **生产：** `https://kytpldct.endzone-service.3x1qfux0.5jpc6lbr.com` （.env.production）

### 状态管理

使用 Pinia 管理全局状态：

```vue
<script setup lang="ts">
import { useAuthStore } from '@/stores/auth'

const auth = useAuthStore()
const { isAuthenticated, user } = auth
</script>
```

### iPad 响应式

- **iPad（≥600px）：** 列布局（sidebar + main）
- **iPhone（<600px）：** 栈布局（垂直）

```vue
<view class="layout" :class="{ 'is-ipad': isIpad }">
  <!-- iPad 侧边栏 -->
  <!-- iPhone 隐藏侧边栏 -->
</view>
```

---

## 环境配置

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

修改后无需重启，HBuilderX 会自动重新加载。

---

## 常见任务

### 添加新页面

```bash
# 1. 在 src/pages 中创建文件夹和 index.vue
mkdir src/pages/mypage
touch src/pages/mypage/index.vue

# 2. 在 pages.json 中注册页面
# pages.json:
{
  "pages": [
    { "path": "pages/mypage/index", "style": { "navigationBarTitleText": "我的页面" } }
  ]
}

# 3. 添加路由导航
router.push('/pages/mypage/index')
```

### 添加 API 端点

```typescript
// services/myfeature.ts
import { api } from './api'

export const myfeatureService = {
  async fetchData(id: string) {
    return api.get(`/api/v1/myfeature/${id}`)
  }
}
```

### 本地测试

```bash
# HBuilderX 菜单：运行 > 运行到浏览器
# 或命令行：
pnpm dev

# 然后在浏览器中打开本地地址（用于快速原型测试）
# 最终还是要在 iOS 模拟器中验证
```

---

## 故障排查

### HBuilderX 无法找到项目

```
菜单 > 文件 > 打开文件夹 > 再次选择 ez3-ios 目录
```

### npm 依赖安装失败

```bash
rm -rf node_modules pnpm-lock.yaml
pnpm install
```

### 后端 API 连接失败

1. 确认后端正在运行：
   ```bash
   cd ../ez3/cloudfunctions/endzoneFunctions
   npm run dev
   # 应该输出：Listening on port 3000
   ```

2. 检查 `.env` 文件中 `VITE_API_BASE_URL` 是否正确

3. 在浏览器中测试：`http://localhost:3000/health`

### 模拟器卡顿

```bash
# 重启模拟器
xcrun simctl shutdown all
xcrun simctl erase all delete
```

---

## 重要规则

### ✅ iPad 优先

- 所有功能**必须** iPad 适配（600px+ 宽度）
- 在 iPad 模拟器上充分测试
- 支持竖屏和横屏旋转

### ✅ 只读源代码

参考 `../ez3/miniprogram/` 学习设计和逻辑，**永远不修改**

### ✅ 环境变量管理

API 端点、密钥等必须在 `.env` 中配置，不硬编码

### ✅ 完整国际化

新增文本必须更新所有语言文件

---

## 有用的资源

- **uni-app 官方文档：** https://uniapp.dcloud.io/
- **HBuilderX 官方文档：** https://hbuilderx.dcloud.io/
- **Vue 3 文档：** https://vuejs.org/
- **Pinia 状态管理：** https://pinia.vuejs.org/
- **TypeScript 文档：** https://www.typescriptlang.org/

---

## 获取帮助

详细的开发指南见 **[CLAUDE.md](./CLAUDE.md)** — 包含完整的架构说明、API 模式、常见任务等。

---

**项目启动日期：** 2026-05-25  
**框架：** uni-app（Vue 3 + TypeScript）  
**开发工具：** HBuilderX  
**目标平台：** iOS（iPad 优先）  
**项目状态：** 架构完成，功能开发中 🚀
