# 🚀 快速开始指南

## 1️⃣ 安装 HBuilderX

访问 [https://www.dcloud.io/hbuilderx.html](https://www.dcloud.io/hbuilderx.html) 下载安装最新版本（4.0+）

## 2️⃣ 打开项目

```
在 HBuilderX 中：菜单 > 文件 > 打开文件夹 > 选择 ez3-ios 目录
```

## 3️⃣ 安装依赖

在 HBuilderX 内置终端或系统终端运行：

```bash
cd ez3-ios
pnpm install
```

如果没有 pnpm，先安装：

```bash
npm install -g pnpm
```

## 4️⃣ 运行到模拟器

### 启动 iPad 模拟器

```
菜单 > 运行 > 运行到 iOS App 基座（模拟器）
```

自动启动 iPad 模拟器，支持实时热更新。

### 或者用命令行

```bash
pnpm dev
```

然后在浏览器中打开 `http://localhost:5173`（H5 版本，仅用于快速原型）

## 5️⃣ 开发工作流

1. **编辑代码** - HBuilderX 会自动热更新到模拟器
2. **查看日志** - 菜单 > 调试 > 浏览器调试工具
3. **测试** - 在 iPad 和 iPhone 模拟器上都要测试

## 6️⃣ 常用命令

```bash
# 开发模式（热更新）
pnpm dev

# 运行测试
pnpm test

# 代码检查
pnpm lint

# 格式化代码
pnpm format

# 编译为 iOS（生成 ipa）
pnpm build:ios
# 或在 HBuilderX 中：发行 > 原生 App
```

## 7️⃣ 项目结构

```
src/
├── pages/         ← 页面（每个文件夹是一个页面）
├── components/    ← 可复用组件
├── services/      ← API 调用和业务逻辑
├── stores/        ← Pinia 状态管理
├── types/         ← TypeScript 类型
├── i18n/          ← 多语言
├── styles/        ← 全局样式
├── App.vue        ← 根组件
└── main.ts        ← 应用入口
```

## 8️⃣ 参考文档

- **完整开发指南：** [CLAUDE.md](./CLAUDE.md)
- **项目 README：** [README.md](./README.md)
- **uni-app 官方文档：** https://uniapp.dcloud.io/
- **源小程序参考：** `../ez3/miniprogram/`

## ✅ 测试清单

运行前确保：

- [ ] 已安装 HBuilderX 4.0+
- [ ] 已运行 `pnpm install` 安装依赖
- [ ] `.env` 文件配置正确（API_BASE_URL）
- [ ] 后端服务运行正常（`../ez3/cloudfunctions/endzoneFunctions/`）

## ❓ 常见问题

### Q: HBuilderX 找不到项目？

A: 菜单 > 文件 > 打开文件夹 > 重新选择 `ez3-ios` 目录

### Q: 依赖安装失败？

A: 清理后重试
```bash
rm -rf node_modules pnpm-lock.yaml
pnpm install
```

### Q: API 连接失败？

A: 检查 `.env` 文件中 `VITE_API_BASE_URL` 是否正确，后端是否运行

### Q: 模拟器无法启动？

A: 检查是否已安装 Xcode 和 iOS SDK，或清空 Xcode 缓存

---

**准备好开发了？** 👍

向 `src/pages/` 中添加新页面，或参考 `src/components/` 中的组件示例。

遇到问题？查看 [CLAUDE.md](./CLAUDE.md) 获取完整指南。
