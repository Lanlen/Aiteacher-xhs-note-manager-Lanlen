# xhs-note-manager

小红书创作服务平台的**笔记批量权限管理**工具。通过浏览器自动化，把数百篇笔记批量设为「仅自己可见」或其他可见性，支持 dry-run 预览、分批续跑与操作后全量核验。

> 适合「账号要下架/转私密，但笔记太多手动点不完」的场景。单篇约 3 秒，数百篇量级实测无验证码、无风控拦截。

## 特性

- **批量改权限**：`仅自己可见` / `仅互关可见` / `公开可见` / `部分人可见` / `部分人不可见`
- **先预览后执行**：`--dry` 只扫描出清单，确认后再动手，避免误操作
- **分批续跑**：`--minutes` 控制单批时长，脚本幂等，中断后重跑自动跳过已达标笔记
- **操作后核验**：结束自动全量终验，也可 `--verify-only` 独立复核
- **多账号隔离**：`--profile` 一个账号一个登录态目录，互不覆盖
- **跳过置顶**：置顶笔记平台强制公开，默认跳过
- **按标题筛选**：`--filter=<正则>` 只处理匹配的笔记

## 环境要求

- Node.js ≥ 18
- `playwright-core`（脚本会自动在 npm 全局、nvm/fnm、npx 缓存、pnpm 全局等位置查找）
- Chrome 或 Chromium

```bash
npm i -g playwright
# 若本机没有浏览器
npx playwright install chromium
```

## 快速开始

```bash
git clone <this-repo>.git
cd xhs-note-manager

# 1) 预览（强制先做，不修改任何内容）
node scripts/xhs_batch_permission.js --perm=仅自己可见 --dry --out=./xhs-run

# 2) 确认清单无误后分批执行
node scripts/xhs_batch_permission.js --perm=仅自己可见 --minutes=9 --out=./xhs-run

# 3) 核验
node scripts/xhs_batch_permission.js --perm=仅自己可见 --verify-only --out=./xhs-run
```

首次运行会打开浏览器登录页，用小红书 App 扫码即可。登录态会持久化，后续免登录。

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

## 多账号

登录态按目录隔离。**切换账号务必用不同的 `--profile`**，否则会覆盖已有登录态。

```bash
node scripts/xhs_batch_permission.js --profile=~/.xhs-note-manager/profiles/accountA
node scripts/xhs_batch_permission.js --profile=~/.xhs-note-manager/profiles/accountB
```

## 产物

写入 `--out` 目录：

| 文件 | 内容 |
|---|---|
| `run.log` | 逐条执行日志 |
| `scan-before.json` / `scan-after.json` | 全量笔记快照（索引、标题、时间、置顶、权限、是否未通过） |
| `report.json` | 执行前后权限分布、成功/跳过/失败/未达标清单 |

## 更多示例

`docs/examples.md` 里有 7 个可直接套用的场景，包括标题筛选的正则写法、多账号切换、中断后续跑、只导出清单等。

- [使用示例](docs/examples.md)

## 作为 AI Agent Skill 使用

本仓库同时是一个可被 AI Agent 加载的技能包，入口为 `SKILL.md`。

安装到本地技能目录：

```bash
node install.js                          # 默认装到 ~/.xhs-note-manager/skills/
node install.js --dir ~/.workbuddy/skills  # 或指定其他技能根目录
```

## 开发与自检

提交前先本地跑一遍自检，避免推到 GitHub 才发现 CI 失败：

```bash
node scripts/self-check.js
```

检查项：JS 语法、JSON 格式、必需文件、`SKILL.md` frontmatter 合规性、敏感信息（密钥/PAT）扫描、CLI `--help` 可用性。

CI 在 Node 18 / 20 / 22 三个版本上跑同一套检查，见 [`.github/workflows/ci.yml`](.github/workflows/ci.yml)。

## 已知限制

- **审核未通过的笔记无法处理**：平台不提供权限入口，且这类笔记本身不对外展示。脚本会记为 `skipped` 而非失败。
- **置顶笔记无法设为私密**：平台强制公开。
- **`部分人可见` / `部分人不可见` 未经完整写入验证**：选择后可能还需指定人群，校验不通过会计入 `failed`。
- **审核未通过的笔记可能在一段时间后从列表消失**：这是平台侧行为，会导致笔记总数变化，与本工具无关。
- **页面改版会导致选择器失效**：届时需更新 `references/dom-reference.md` 中的定位规则。

## 免责声明

本工具仅操作**你自己账号下**的笔记，需你本人扫码登录。请遵守小红书平台的服务条款，自行承担使用风险。作者不对因使用本工具造成的任何账号问题或数据损失负责。

## 许可证

[MIT](LICENSE)
