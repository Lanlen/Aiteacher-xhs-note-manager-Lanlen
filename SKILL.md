---
name: xhs-note-manager
description: 小红书创作服务平台的笔记批量权限管理工具。当用户要求把小红书笔记批量设为「仅自己可见」「仅互关好友可见」或「公开可见」、批量调整笔记可见性、或需要读取笔记管理页的全部笔记清单与权限状态（含排除置顶）时，应使用此技能。适用于数百篇笔记的批量操作、dry-run 预览与操作后的全量核验。
---

# 小红书笔记批量权限管理

通过浏览器自动化操作小红书创作服务平台（`creator.xiaohongshu.com/new/note-manager`），批量修改笔记可见权限，或读取全部笔记的权限清单。

## 用途与边界

**能做：** 批量修改笔记可见性、导出全量权限清单、操作后全量核验。

**不能做：** 绕过登录、处理审核未通过的笔记（平台无权限入口）、替代人工判断哪些笔记该隐藏。

页面权限下拉共 5 个选项：`公开可见` / `仅自己可见` / `仅互关可见`（页面文案「仅互关好友可见」）/ `部分人可见` / `部分人不可见`。

其中 `仅自己可见`、`仅互关可见`、`公开可见` 已完整实测可用；`部分人可见` / `部分人不可见` 选择后可能还需指定人群，脚本会尝试直接确定，校验不通过则计入 `failed` 提示人工处理。

默认排除置顶笔记（置顶笔记强制公开，无法私密）。

## 何时使用

- 「把小红书笔记全部设为仅自己可见」
- 「把这几篇笔记改成公开」「批量改笔记权限」
- 「看一下我小红书有多少篇笔记、分别是公开还是私密」
- 「除了置顶，其他笔记都不要对外展示」

## 前置条件

1. **Node.js ≥ 18**。
2. **`playwright-core` 可用**。脚本按以下顺序自动解析，通常无需手动干预：
   - `require('playwright-core')` / `require('playwright')`（npm 全局或本地安装）
   - 环境变量 `PLAYWRIGHT_MODULE` 指定的绝对路径
   - 当前 node 安装目录下的 `node_modules`
   - nvm / fnm / 一体化工具链的多版本 node 目录
   - npx 缓存（`~/.npm/_npx`、Windows 的 `%LOCALAPPDATA%\npm-cache\_npx`）
   - 常见包管理器全局目录（npm / pnpm / yarn）

   全部失败时脚本会给出三条修复建议。**推荐直接 `npm i -g playwright`。**
3. **首次运行需扫码登录。** 脚本会打开浏览器登录页，等待用小红书 App 扫码。登录态持久化在 `~/.xhs-note-manager/profiles/default`，后续免登录。
4. **需要 Chrome 或 Chromium。** 若未安装，执行 `npx playwright install chromium`。

## 多账号场景（重要）

登录态是**按目录隔离**的，一个账号一个目录。切换账号时**务必用 `--profile` 指向不同目录**，否则会覆盖已有账号的登录态。

```bash
# 账号 A
node xhs_batch_permission.js --profile=~/.xhs-note-manager/profiles/accountA

# 账号 B
node xhs_batch_permission.js --profile=~/.xhs-note-manager/profiles/accountB
```

注意：若浏览器窗口里已被手动登录了某个账号，脚本会直接沿用该会话而不走扫码流程。**这种情况无法从技术上确认登录的是哪个账号，执行批量修改前必须先让用户确认笔记内容特征。**

## 使用方法

脚本位置：`scripts/xhs_batch_permission.js`

### 第一步：dry-run 预览（强制，必须先做）

```bash
node "<skill-dir>/scripts/xhs_batch_permission.js" --perm=仅自己可见 --dry --out=./xhs-run
```

输出 `scan-before.json` 与 `report.json`，含笔记总数、各权限分布、待处理清单。**把统计结果和待处理数量报给用户，获得确认后再进入下一步。** 批量改可见性影响线上展示，未确认不得直接执行。

### 第二步：分批执行

单次命令通常有 10 分钟上限，用 `--minutes` 控制单批时长并分段续跑（脚本幂等，已达标笔记自动跳过）：

```bash
node "<skill-dir>/scripts/xhs_batch_permission.js" --perm=仅自己可见 --minutes=9 --out=./xhs-run
```

长任务应后台运行，再等待任务输出，不要在前台阻塞。按每批约 150 篇估算批次数。

### 第三步：核验

```bash
node "<skill-dir>/scripts/xhs_batch_permission.js" --perm=仅自己可见 --verify-only --out=./xhs-run
```

列出仍未达标的笔记及原因。正常执行结束时脚本也会自动做一次全量终验，并写入 `report.json`。建议再用独立的一次 `--verify-only` 复核，与自动终验互为对照。

## 参数

| 参数 | 说明 | 默认 |
|---|---|---|
| `--perm=` | 目标权限：`仅自己可见` / `仅互关可见` / `公开可见` / `部分人可见` / `部分人不可见` | `仅自己可见` |
| `--dry` | 只扫描不修改，输出计划清单 | 关 |
| `--verify-only` | 只核验当前状态，不做修改 | 关 |
| `--include-pinned` | 连置顶笔记一起处理 | 跳过置顶 |
| `--limit=N` | 本次最多修改 N 篇 | 不限 |
| `--minutes=N` | 时间预算（分钟），到点安全退出 | 不限 |
| `--filter=<正则>` | 只处理标题匹配的笔记 | 全部 |
| `--out=<目录>` | 产物目录（日志、快照、报告） | `./xhs-run` |
| `--profile=<目录>` | 浏览器登录态目录 | `~/.xhs-note-manager/profiles/default` |
| `--headless` | 无头模式（登录态有效时可用） | 有头 |
| `--retries=N` | 单篇重试次数 | 3 |
| `--login-timeout=N` | 等待扫码登录的分钟数 | 10 |

## 产物

写入 `--out` 目录：

- `run.log` — 逐条执行日志
- `scan-before.json` / `scan-after.json` — 全量笔记快照（索引、标题、时间、置顶、权限、是否未通过、是否有权限入口）
- `report.json` — 汇总报告：执行前后权限分布、成功/跳过/失败/仍未达标清单

## 向用户汇报时

1. 给出执行前后的权限分布对比（表格）。
2. 说明成功数、跳过数及跳过原因。
3. 审核**未通过**的笔记会被跳过：它们没有权限设置入口，且本身不对外展示。这是平台限制，须明确告知用户，不要报成失败。
4. 如仍有未达标项，列出标题与原因。
5. 若笔记总数在操作前后发生变化，如实说明差异与可能的平台侧原因，不要默认归因于本工具。

## 故障排查

| 现象 | 原因 | 处理 |
|---|---|---|
| `找不到 playwright-core` | 依赖缺失 | 脚本已内置多层兜底。仍失败则 `npm i -g playwright`，或设 `PLAYWRIGHT_MODULE=<playwright-core 绝对路径>`（Windows 下必须用反斜杠绝对路径，正斜杠 `require` 会失败） |
| `登录超时` | 未扫码或窗口被遮挡 | 让用户在前台完成扫码；截图见 `login-timeout.png` |
| 大量 `index-drifted` | 列表结构变化或存在近似标题 | 脚本自动全量重扫；**续跑一轮通常即可自愈**，不必人工介入；频发则用 `--limit` 缩小批次 |
| `click-navigated-away` | 误点到「编辑」 | 脚本已按 SVG 签名识别按钮，正常不会发生；若出现，检查 `references/dom-reference.md` 签名表是否过期 |
| 页面改版导致选择器失效 | 小红书前端更新 | 读 `references/dom-reference.md` 重新定位并更新该文档 |

## 已知的平台侧行为

- **审核未通过的笔记会在某个时点从列表消失**（多次实测，总笔记数因此减少）。这在技能之外发生，不应归因于本工具。
- 置顶笔记无法设为私密，平台对其强制公开。

## 参考文档

- `references/dom-reference.md` — 完整 DOM 结构、操作按钮 SVG 签名对照表、弹窗选择器、标题重复与防漂移策略、限流实测数据。**改动脚本逻辑前必读。**
