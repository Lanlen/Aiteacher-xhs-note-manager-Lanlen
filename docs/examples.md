# 使用示例

下面覆盖真实使用中最常见的几类场景。所有示例都以「先预览、后执行、再核验」三步走为原则。

> 把 `<脚本>` 替换成 `scripts/xhs_batch_permission.js` 的实际路径。

---

## 示例 1：把全部笔记设为仅自己可见（最常用）

适合「账号要停用，但不想删笔记」的场景。

```bash
# 第一步：预览，不做任何修改
node <脚本> --perm=仅自己可见 --dry --out=./xhs-run

# 第二步：确认清单后执行（每批 9 分钟，可多次续跑）
node <脚本> --perm=仅自己可见 --minutes=9 --out=./xhs-run

# 第三步：独立核验
node <脚本> --perm=仅自己可见 --verify-only --out=./xhs-run
```

预期输出（预览阶段）：

```
[10:00:01] === 小红书笔记批量权限设置 ===
[10:00:01] 目标权限: 仅自己可见  保留置顶: true  dry-run: true  输出: ./xhs-run
[10:00:05] 未登录：请在已打开的 Chrome 窗口中扫码登录（最多等待 10 分钟）
[10:00:32] 登录成功: https://creator.xiaohongshu.com/new/note-manager
[10:01:10] 列表加载完成，卡片数 = 289
[10:01:10] 扫描结果: {"total":289,"pinned":1,"onlyMe":0,"mutual":6,"public":282,"rejected":0}
[10:01:10] 待处理 288 篇（保留置顶=true）
[10:01:10] DRY-RUN 结束，未做任何修改。清单见 report.json
```

这时应打开 `xhs-run/report.json` 检查 `plan` 列表，确认待处理的都是你预期要隐藏的笔记，再进入第二步。

---

## 示例 2：只处理标题匹配的一批笔记

适合「只下架某一类内容」，例如只隐藏含「英语」的笔记。

```bash
# 预览：先看清会命中哪些
node <脚本> --perm=仅自己可见 --filter="英语" --dry --out=./xhs-filter

# 执行
node <脚本> --perm=仅自己可见 --filter="英语" --minutes=9 --out=./xhs-filter
```

`--filter` 是 **JavaScript 正则**，直接作用于笔记标题。几个实用写法：

| 需求 | 写法 | 说明 |
|---|---|---|
| 标题含「英语」 | `--filter="英语"` | 最简单，子串匹配 |
| 标题以「第」开头 | `--filter="^第"` | 锚定开头 |
| 标题含「课件」或「教案」 | `--filter="课件|教案"` | 交替匹配，用双引号即可 |
| 标题含数字集数（第1集~第9集） | `--filter="第\s*[1-9]\s*集"` | 注意 shell 转义 |
| 排除某类（不匹配） | `--filter="^(?!.*广告).*$"` | 负向前瞻 |

⚠️ **在 Windows Git Bash 下，含 `\` 的正则要用单引号包裹**，否则反斜杠会被 shell 吃掉：

```bash
node <脚本> --perm=仅自己可见 --filter='第\s*[1-9]\s*集' --dry
```

---

## 示例 3：只改 3 篇做试验

在正式跑全量前，先验证效果。

```bash
node <脚本> --perm=仅自己可见 --limit=3 --out=./xhs-trial
```

跑完去小红书创作服务平台刷新页面，确认那 3 篇确实变成「仅自己可见」，再决定是否全量。

---

## 示例 4：多账号切换

**登录态按目录隔离，一个账号一个 `--profile`。** 不指定则用默认目录，会覆盖已有登录态。

```bash
# 账号 A（首次会打开浏览器要求扫码）
node <脚本> --perm=仅自己可见 --profile=~/.xhs-note-manager/profiles/accountA --dry

# 账号 B（独立登录态）
node <脚本> --perm=仅自己可见 --profile=~/.xhs-note-manager/profiles/accountB --dry
```

第二次操作同一账号时，登录态已持久化，无需再扫码：

```bash
node <脚本> --perm=仅自己可见 --profile=~/.xhs-note-manager/profiles/accountA --verify-only
```

> 若浏览器窗口里已被手动登录了别的账号，脚本会直接沿用该会话而不走扫码。**这时无法从技术上确认登录的是哪个账号**，务必先看预览输出的笔记标题，确认是本账号再执行。

---

## 示例 5：把笔记改回公开

反向操作，语法一致。

```bash
node <脚本> --perm=公开可见 --dry --out=./xhs-public
node <脚本> --perm=公开可见 --minutes=9 --out=./xhs-public
```

注意：**置顶笔记默认被跳过**（平台强制公开，无需处理）。若想连置顶一起处理，加 `--include-pinned`。

---

## 示例 6：只导出清单，不做任何修改

当用户只是想「看看我有多少篇笔记、分别什么状态」：

```bash
node <脚本> --dry --out=./xhs-scan
```

然后读取 `xhs-scan/scan-before.json` 做统计：

```bash
node -e "
const s = require('./xhs-scan/scan-before.json');
const c = {};
s.forEach(x => c[x.perm] = (c[x.perm] || 0) + 1);
console.log('总数', s.length);
console.log(c);
console.log('置顶', s.filter(x => x.pinned).length);
console.log('审核未通过', s.filter(x => x.rejected).length);
"
```

---

## 示例 7：中途中断了怎么办

脚本是**幂等**的：重新运行会自动跳过已达标的笔记，直接从剩下的继续。

```bash
# 直接再跑一次即可，无需特殊处理
node <脚本> --perm=仅自己可见 --minutes=9 --out=./xhs-run
```

如果日志里出现较多 `index-drifted`（索引漂移），说明列表结构变动或存在近似标题。**续跑一轮通常就会自愈**，因为脚本会全量重扫重建索引。实在频繁的话，用 `--limit` 缩小单批规模：

```bash
node <脚本> --perm=仅自己可见 --limit=50 --out=./xhs-run
```

---

## 常见问题

**Q：跑到一半提示 `click-navigated-away`？**
A：说明点击落到了「编辑」按钮并跳离了列表页。脚本会尝试导航回列表页并重扫。若频繁出现，检查小红书前端是否改版，参见 `references/dom-reference.md` 的 SVG 签名表。

**Q：有笔记一直被跳过，原因是「审核未通过，无权限入口」？**
A：这是平台限制。审核未通过的笔记卡片只有「编辑/删除」两个按钮，没有权限设置入口；且这类笔记本身不对外展示，无需处理。这不算失败。

**Q：笔记总数比我印象中少了？**
A：审核未通过的笔记可能在一段时间后被平台侧清理，导致总数下降。这是平台行为，与工具无关。对比 `scan-before.json` 与 `scan-after.json` 可定位是哪几篇。

**Q：能无头运行吗？**
A：登录态有效时加 `--headless` 即可。首次登录必须有头（要扫码）。

**Q：为什么每批只能 9 分钟？**
A：多数终端/Agent 环境的单次命令上限是 10 分钟。用 `--minutes=9` 留出安全余量，到点脚本会正常退出并保留进度。

---

## 完整参数速查

```bash
node <脚本> --help
```
