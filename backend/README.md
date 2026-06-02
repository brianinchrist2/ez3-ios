# ez3-ios/backend — Cloudflare Workers 入口

## 目录用途

此目录包含 iOS App 所需的 **Cloudflare Workers 入口文件**。

**原则：** `../ez3/` 目录只读，绝不修改。本目录是所有 CF 相关改动的唯一归属。

## 目录结构

```
backend/
├── worker.js              ← Hono-based CF Workers 入口（新建）
├── wrangler.toml          ← CF 部署配置（新建）
├── package.json           ← CF 专属依赖
├── controllers/
│   └── user-apple.js      ← Apple Sign In 控制器（新建）
└── patches/               ← 需应用到 ez3 源码的补丁（记录改动）
    ├── tactic.js.patch    ← 移除 AJV，改用手写验证器
    ├── db.js.patch        ← MongoDB 连接池参数调整
    ├── wechat-api.js.patch ← 移除 https.Agent（CF 不支持）
    ├── index.js.patch     ← 添加 user.loginWithApple 路由
    └── package.json.patch  ← 添加 hono/jose/wrangler 依赖
```

## 部署方式

由于 `worker.js` 通过相对路径引用 `../ez3/cloudfunctions/endzoneFunctions/` 中的代码，
`wrangler deploy` 必须在 ez3 源目录中执行，并引用本目录的 `wrangler.toml`：

```bash
cd ../../ez3/cloudfunctions/endzoneFunctions
export CLOUDFLARE_API_TOKEN="..."
npx wrangler deploy --config ../../../ez3-ios/backend/wrangler.toml
```

## 补丁说明

`patches/` 目录中的 `.patch` 文件记录了 ez3 源码需要的修改。
这些修改应由开发者手动应用到 ez3 目录（需要 ez3 项目负责人授权）：

```bash
cd ../../ez3/cloudfunctions/endzoneFunctions
git apply ../../../ez3-ios/backend/patches/tactic.js.patch
```

## 当前部署状态

- **Worker URL:** https://endzone-api.brianinchrist2014.workers.dev
- **Version ID:** fc68276a-a393-42d4-ba8d-6f861c1cfe7f（含 AJV 手写验证器修复）
- **Health:** ✅ `/health` 正常
- **API:** ✅ `POST /api` 正常（Phase 1 门控全部通过）
