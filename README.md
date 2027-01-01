# dsh-safe-cleanup

**简体中文** · [English](./README.en.md)

「安全清理」—— DeepSeek Harness 通用清理插件。清理缓存与孤儿文件，自动保护我让 DSH 修改过的系统/配置文件及所有已装插件数据。

- 纯 Node ≥20（兼容 24）、ESM、**零运行时依赖**、零外部网络请求。
- Docker（绿联 NAS / Linux x64）与 Windows / macOS / Linux 桌面版共用同一套 `src/core/*`，仅 `env.mjs` 的能力探测结果不同。
- 支持 `web / desktop / cli / acp / headless` 全部 profile。
- 形态：DSH Host bundle，`dsh.bundle.patch` → `cordis.patch.yml` 注册 Loader 行；宿主入口导出 Cordis 标准 `apply(ctx, config)`，设置页由 `dsh.client` 浏览器模块注册到官方 `settings.section` slot，`dsh plugin add` 后自动注册并生效，**无需手动 insert**。

> Compatible with: dsh >=0.4.0-rc.2, Node.js >= 20
>
> Install: `dsh plugin --profile web add github:RaneVale/dsh-safe-cleanup`

## 安装

```bash
# 需求约定的包名形态（npm 源）
dsh plugin --profile web add dsh-safe-cleanup
dsh plugin --profile desktop add dsh-safe-cleanup

# 当前可直接使用的 GitHub 源
dsh plugin --profile <your-profile> add github:RaneVale/dsh-safe-cleanup
```

安装后在「设置」左侧栏出现「安全清理」设置页。`dsh plugin add` 会自动应用包内 `cordis.patch.yml`（插入 `id: dsh-safe-cleanup`、`name: 'dsh-safe-cleanup'` 一行）；宿主入口按 Cordis 协议导出 `apply(ctx, config)`，浏览器半侧由 `package.json` 的 `dsh.client`（`platform: web`）交给官方客户端模块系统，并注册到 `settings.section` slot，宿主提供同源的 `/dsh-safe-cleanup/api/*` 接口（自定义请求头 + 同源校验）。`dsh.bundle.patch` 声明使该包被 Harness 激活为一层、并被插件市场目录列为插件。

```bash
dsh --profile <your-profile> --dump-config   # 校验组合树
```

### 在 DSH 插件市场中搜索并安装

本仓库带有 GitHub topic `dsh-plugin` / `dsh-bundle`，并自带一份官方 format 1 索引（[`market/index.json`](./market/index.json)），因此各条市场路径都可直接搜到并一键安装。索引由 `@deepseek-ai/dsh-plugin-market-index` 官方校验器验证（`npm run validate:market`），版本来源为固定 commit 的 `git` 源。

**A. 官方「Custom plugin indexes」Discover（推荐）**

1. 打开 DSH Web UI → **Plugins** → 在 **Experimental plugins** 中开启 **Custom plugin indexes**（开启后 Plugins 页出现 **Discover** 标签）。
2. 进入 **Discover** → **Add index source**，填入本插件的索引地址：
   - `https://cdn.jsdelivr.net/gh/RaneVale/dsh-safe-cleanup@main/market/index.json`
3. 在 Discover 搜索 `安全清理`（或 `safe cleanup`、`cleanup`、`cache`），打开卡片 → **Install** → 确认版本与来源（Git 仓库 + 固定 commit）→ 自动完成 `dsh plugin add`。

> 已把本插件追加进 [`RaneVale/dsh-smart-memory-plus` 的官方索引](https://cdn.jsdelivr.net/gh/RaneVale/dsh-smart-memory-plus@main/market/index.json)，所以**已经配置过该索引源的环境无需任何改动**，刷新 Discover 即可搜到本插件。

**B. 社区插件市场插件（自动收录 `dsh-plugin` topic）**

安装任一带市场界面的插件后，在设置页的市场中搜索 `安全清理` 即可一键安装（CI 定时扫描 topic，新仓库最长约 2 小时进入索引）：

```bash
dsh plugin --profile web add github:bradeGithub/DSH-Plugins-Marketplace
dsh plugin --profile web add github:AwesomeHou/dsh-plugin-marketplace
```

**C. 目录站点**

- `cordis.run` / `dsh.fish`：收录声明 `dsh.bundle` 的候选插件；在 [dsh.fish 提交表单](https://dsh.fish/zh-CN/submit) 以类型 **Bundle**、来源 `github:RaneVale/dsh-safe-cleanup` 提交，注册表会重新读取真实 `package.json` 清单。用与仓库所有者相同的 GitHub 账号登录可立即通过。
- `deepseekplugin.org`、`dshbazaar.io` 等按 `dsh-plugin` topic 扫描的目录会在下一次扫描后收录。

> **npm 说明**：本项目默认不发布 npm 包，市场与目录统一使用 GitHub 源（索引中为固定 commit 的 `git` 源）。源码为自包含 ESM、无构建步骤，从 Git 源安装**不需要** `allowBuilds` 构建许可，装完即用。若后续需要 npm 安装形态，可直接以 `dsh-safe-cleanup` 发布，且须同步 `package.json` 的 `name` 与 `cordis.patch.yml` 的 `insert[].name`。

## 独立 CLI

```bash
# 扫描（默认 dry-run，只出清单，绝不删文件）
dsh-safe-cleanup --home /volume1/docker/deepseek-harness/data

# 两段式执行：先扫描拿 planId，再显式确认
dsh-safe-cleanup --home /volume1/docker/deepseek-harness/data --json          # 取 planId
dsh-safe-cleanup --home /volume1/docker/deepseek-harness/data --apply --plan-id <id> --confirm

# 其他
--include-ledger   显式开启默认关闭的可选清理对象（cost-meter ledger 明细/分片、系统/浏览器/工具链缓存）
--restore <batch>  按批次恢复
--list-batches     列出隔离区批次
--purge --confirm  清空隔离区（二次确认，禁止模型自动触发）
```

`--home` 未指定时依次使用 `$DSH_HOME` 环境变量与运行时探测。

## 安全模型

1. **删除范围结构性收敛**：候选只从 `$DSH_HOME` 内已探明的可再生派生数据根枚举；`DSH_HOME` 之外的路径永不进入候选集。
2. **受保护集合 P**（`protect.mjs`）由五路证据合并：工具流审计 / 动态插件引用锁定 / 用户显式登记 / 静态保护目录 / 存活引用。判定顺序硬编码为「先查 P 再判候选」。
3. **realpath 归一 + 父子前缀双向重叠**，拒绝符号链接/联接、路径穿越、盘符根、工作区文件；活跃状态不可确认时 fail-closed 按活跃处理。
4. **默认 dry-run**；执行必须带 `planId + confirm:true`，逐项复核指纹（size + mtime，可选 sha256），指纹变化即跳过并如实回报。
5. **删除 = 移动**到 `$DSH_HOME/trash/dsh-safe-cleanup/<timestamp>/`，保留相对路径、写 manifest 与 journal，支持按批次恢复。
6. 不向模型注册可任意删文件的工具；模型最多输出建议/评档。

## 界面

WiseCare365 / 360 风格：先扫描、再清理。风险档 `safe / caution / risk`，仅 safe 默认勾选；有风险项显著提示且不会静默勾选；「已保护」只读分区不可勾选。基础扫描纯静态、零模型调用。

界面由 `client/client.js` 通过官方 `settings.section` slot 挂载，分为「扫描结果」与「隔离区」两个页签：按分类筛选、搜索、一键全选无风险项、二次确认后清理、按批次恢复；清空隔离区需要两次独立确认。所有数据经宿主 `/dsh-safe-cleanup/api/*` 接口读写，接口强制要求 `x-dsh-safe-cleanup: 1` 请求头并校验同源，跨站页面无法调用。

## 测试与校验

```bash
npm test                 # 全部验收测试（含中英双版文档契约校验）
npm run check:client     # 浏览器半侧 bundle 冒烟校验
npm run validate:market  # 官方 format 1 索引校验器
```

测试全部在独立临时 `DSH_HOME` 实例中运行，不触碰真实 DSH 数据；结束后清理测试安装并核对卸载状态。

## 发布新版本

先提交代码拿到 commit SHA，再执行 `node scripts/update-market-index.mjs --commit <SHA>` 追加版本条目，运行 `npm run validate:market` 校验后提交 `market/index.json`，并打同名 tag（`Vx.x.x`）。同步更新 `package.json` 的 `version` 与 `cordis.patch.yml` 头部注释。

## 文档规范（硬性条件）

1. 插件说明必须同时维护中英文两版：`README.md`（中文）与 `README.en.md`（纯英文）。
2. 中文是主要语言，`README.md` 为仓库默认首先展示的版本。
3. 两版顶部必须提供互相切换的链接；进入 `README.en.md` 后只看到英文内容，不混入中文正文。
4. 两版章节结构、安装 / CLI 命令与校验脚本保持一致，不得只更新其中一版。
5. 以上由 `npm test` 中的 `test/13-bilingual-docs.test.mjs` 强制校验，违反任意一条即测试失败。
