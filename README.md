# 金途工作台（dsh-finance-workbench）

通用求职工作台（DeepSeek Harness 插件）：投递看板、简历自检、面试题库、岗位难度自评、岗位检索快照、联网实时搜岗、JD 简历 AI 深度诊断，适用于金融及各类行业求职。

## 安装

从 npm / GitHub / tgz 安装（以 desktop profile 为例）：

```bash
dsh plugin --profile desktop add dsh-finance-workbench
# 或指定 release tgz
dsh plugin --profile desktop add https://github.com/snow-cht2026/dsh-finance-workbench/releases/download/v1.0.6/dsh-finance-workbench-1.0.6.tgz
```

安装后重启 DSH，通过会话头部「💼 金途工作台」按钮或右下角悬浮按钮打开工作台；也可访问 `http://<DSH 地址>/finance-workbench/`。

## 功能

- 看板 / 简历自检 / 面试题库 / 难度雷达 / 导出备份
- 岗位检索快照：插件提供 `/finance-workbench/` 路由，读取 `job-snapshot.js`
- AI 深度诊断：`POST /finance-workbench/api/diagnose`，用默认模型逐条对照 JD 与简历
- 实时岗位搜索：`POST /finance-workbench/api/search`。点击「🔎 搜索」后联网检索并由模型提取岗位，结果仅临时覆盖页面列表，不写入快照；空查询返回 `400 QUERY_REQUIRED`
- 自动刷新岗位快照：`POST /finance-workbench/api/refresh`，联网检索 + 模型提取，只收录有真实来源链接的岗位；按 `autoRefreshHours` 定时检查（默认 24 小时）
- 会话工具 `finance_workbench`：支持 status / refresh / diagnose
- Web 客户端入口：会话头部「💼 金途工作台」按钮，打开全屏工作台

## 配置

`cordis.patch.yml` 的 `config` 支持：

| 字段 | 默认 | 说明 |
| --- | --- | --- |
| `root` | 插件包根目录（内置 index.html） | 工作台目录（index.html / job-snapshot.js 所在处），也可用环境变量 `DSH_FINANCE_WORKBENCH_DIR` |
| `autoRefresh` | `true` | 是否启用定时自动刷新检查 |
| `autoRefreshHours` | `24` | 快照超过多少小时视为过期 |
| `queries` | `[]` | 固定检索词数组（覆盖快照 meta 推导的检索词） |
| `maxSources` | `30` | 每轮最多使用的检索来源数 |
| `maxJobs` | `30` | 快照最多保留岗位数 |

> 目录回退顺序：`config.root` / 环境变量 → 插件上级目录（若含 index.html）→ 插件包根目录 → `DSH_HOME/docs/finance-workbench`（默认 `~/.dsh/docs/finance-workbench`）。

## 说明

- 快照刷新与实时岗位搜索需要 `ctx.web` 已配置可用的联网检索提供者；AI 诊断/提取使用 DSH 默认模型。
- 实时搜索与快照刷新共用严格提取逻辑：每轮最多 4 条检索词、`maxSources` 个来源，只保留带真实来源链接且机构/岗位名称明确的条目；提取不到时返回错误并保留原列表/原快照。
- 刷新流程：先联网检索，再由模型按严格 JSON 提取岗位；提取不到合格岗位时保留原快照并返回错误，不会用空结果覆盖。
- 合并策略：新结果优先，旧快照中未被本轮命中的岗位原样保留；同链接或同机构+岗位的旧条目会被新条目替换；总数不超过 `maxJobs`。
- 每次刷新先写入 `job-snapshot.backup.js` 备份，再原子替换 `job-snapshot.js`。
- 定时自动刷新：启动约 15 秒后检查一次，此后每 30 分钟检查快照是否超过 `autoRefreshHours`；同一时间只允许一个刷新任务。
- 模型输出不合法时会自动做一次 JSON 修复重试；仍失败才报 `AI_BAD_JSON`。
- 直接以 `file://` 打开 `index.html` 时降级为纯静态模式；通过 DSH 桌面端（`dsh-app://`）或 HTTP 路由打开时正常连接插件 API。
