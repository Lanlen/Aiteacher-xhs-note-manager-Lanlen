# 小红书创作服务平台 · 笔记管理页 DOM 与技术要点

页面：`https://creator.xiaohongshu.com/new/note-manager`
实测日期：2026-11（测试账号笔记规模数百篇）

## 1. 列表与卡片结构

```
.note-card
├── .note-card__cover
│   ├── .media-body.note-card__media       封面（视频含 .play_time 时长，如 00:29）
│   └── .note-card__cover-top-badge        置顶标记，仅置顶卡存在，文本「置顶」
└── .note-card__body
    ├── .note-card__row.note-card__row--header
    │   ├── .note-card__title-group > .note-card__title    标题
    │   └── .note-card__actions(.note-card__actions--visible)  操作按钮组（hover 才可见）
    └── ... 时间 / 浏览·点赞·收藏·评论 数据
```

- 权限标记：`.permission_msg`，文本为「仅自己可见」/「仅互关好友可见」。
  **无该元素 = 公开可见**（页面不给公开笔记加标签）。
- 时间：位于 `.note-card__body` 内，格式 `YYYY-MM-DD HH:mm`。从 `body.innerText` 正则提取即可：
  `/\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}/`
- 卡片状态：审核未通过时，卡内文本含「未通过」+「查看修改建议」。
- 列表容器的滚动元素：向上溯源找到 `overflow-y: auto|scroll` 且 `scrollHeight > clientHeight` 的祖先（实测 class 名为 `content`）。

## 2. 加载方式（重要）

**滚动追加式加载，非虚拟列表。**

- 首屏 DOM 只有约 10 张卡片。
- 反复「滚到底 + 等待」，约 40 秒后数百张卡片**全部进入 DOM**，此后数量稳定不再变化。
- 加载完整性以页面「全部 N」标签的数值为准做校验；读不到总数时退回「连续多次滚动数量不再增长」判据（注意该判据可能提前退出，实测曾漏掉末尾 2 张）。
- 一旦全部加载，**索引稳定**；保存权限后列表不重排、DOM 不重置（实测保存前后卡片数恒定）。

因此可以「先全量加载 → 按索引批处理」，不要在每次操作后重新滚动定位，那样会慢一个数量级。

## 3. 卡片操作按钮（关键坑）

按钮是 `<span class="note-card__action-btn">`，内部只有内联 SVG，**没有任何 `data-*`、`title`、`aria-label`**。唯一可靠识别方式是 **SVG path 的 `d` 属性签名**：

| 按钮 | 特征 | `d` 首段签名 |
|---|---|---|
| **权限设置** | 4 段 path（用户组图标） | `M10.0001 10.8337C7…` |
| 置顶 / 取消置顶 | 1 段 path | `M3.95825 1.66699C3…` |
| 查看数据 | `<img class="note-card__action-btn-icon">` | src 尾部 `…csoms68` |
| 编辑 | 1 段 path | `M16.1917 17.4916H3…` |
| 删除 | 1 段 path，带 `--del` 类 | `M7.91479 1.74951C7…` |

⚠️ **绝对不能按序号盲点 `nth(0)`**：不同状态的笔记按钮组数量不同（普通笔记 5 个、未通过笔记只有 2 个：编辑/删除）。盲点会点到「编辑」，直接把标签页导航到
`https://creator.xiaohongshu.com/publish/update?id=…`，**离开列表页**，后续所有操作都会「找不到卡片」。

判定方法（脚本内已实现）：取卡片内全部 `.note-card__action-btn`，找出「`svg path` 数量 ≥ 4 且存在 `d` 以 `M10.0001 10.83` 开头」的那个下标。

## 4. 权限设置弹窗

点击「权限设置」后出现模态框（标题「权限设置」，含笔记预览 + 权限下拉 + 取消/确定）：

| 元素 | 选择器 |
|---|---|
| 下拉触发器 | `.perm-select-wrapper`（内含 `.d-select`） |
| 选项 | `.custom-option` → `.group-info` → `.name` |
| 确定 | `.btn-confirm` |
| 取消 | `.btn-cancel`（或按 Esc） |

下拉的实际选项共 **5 项**（实测 2026-11-08，`.custom-option .name` 全量读取）：

```
["公开可见", "仅自己可见", "仅互关好友可见", "部分人可见", "部分人不可见"]
```

> ⚠️ 早期用正则 `^(公开可见|仅互关好友可见|仅自己可见)$` 过滤 DOM 时只看到 3 项，误以为只有 3 种。
> 枚举选项必须全量读取 `.custom-option .name`，不要用预设白名单反向过滤，否则会漏掉新选项。

「仅互关好友可见」在 CLI 参数中可简写为 `仅互关可见`；「部分人可见 / 部分人不可见」实测未经完整写入验证，
选择后可能还需指定具体人群，脚本会尝试直接点「确定」，若校验未通过则计入 `failed` 提示人工处理。

操作序列：

```js
await permBtn.click();
await page.waitForSelector('.perm-select-wrapper', { state: 'visible' });
await page.locator('.perm-select-wrapper').first().click();
await page.waitForSelector('.custom-option', { state: 'visible' });
await page.locator('.custom-option')
  .filter({ has: page.locator('.name', { hasText: /^仅自己可见$/ }) }).first().click();
await page.locator('.btn-confirm').first().click();
await page.waitForSelector('.perm-select-wrapper', { state: 'hidden' });
```

保存后同索引卡片的 `.permission_msg` 立即变为目标值，可作为逐条验证依据。

## 5. 无法处理的笔记

审核**未通过**的笔记（状态文本含「未通过」）只有「编辑/删除」两个按钮，**没有权限设置入口**。这类笔记本身不对外展示，无需也无法设为私密。脚本会记为 `skipped`，原因标注「审核未通过，无权限入口」，不算失败。

「审核中」的笔记同样可能缺少该按钮，按同样方式跳过。

## 6. 标题重复问题

实测数百篇规模的账号中存在多组重名，其中若干篇标题都是「无笔记标题」。**按标题定位会反复命中同一张卡片**，造成漏处理并误报成功。

处理策略：以**索引**为主键，配合「标题 + 发布时间」做漂移校验。索引与扫描时不一致则全量重扫。

## 7. 防漂移与自愈

| 风险 | 检测 | 处置 |
|---|---|---|
| 点击误触「编辑」导致离开列表页 | `page.url()` 不含 `/note-manager` | 导航回列表页 + 重新加载全部卡片 |
| 列表结构变化导致索引错位 | 操作前比对同索引卡片的标题/时间 | 全量重扫重建索引 |
| 弹窗残留阻塞后续操作 | 操作异常 | `Escape` + 点「取消」 |
| 长时间运行内存/状态污染 | 每 30 条 | 重新加载页面 |

## 8. 自动化可行性与限流

- 实测在多个数百篇规模的账号上连续批量处理（分 3 批，每批约 9 分钟），**无验证码、无风控拦截、0 失败**。
- 单篇耗时约 3 秒（含 hover 与弹窗动画等待）。
- 建议每批控制在 9 分钟内（多数环境单次命令上限 10 分钟），通过 `--minutes` 分段执行；脚本天然幂等，重复运行会自动跳过已达标的笔记。
