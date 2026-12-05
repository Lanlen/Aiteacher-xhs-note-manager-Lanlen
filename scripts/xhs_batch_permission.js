#!/usr/bin/env node
/**
 * xhs_batch_permission.js
 * 小红书创作服务平台 · 笔记批量权限设置
 *
 * 用法示例：
 *   node xhs_batch_permission.js --perm=仅自己可见 --dry
 *   node xhs_batch_permission.js --perm=仅自己可见 --limit=50
 *   node xhs_batch_permission.js --perm=仅自己可见 --minutes=9
 *   node xhs_batch_permission.js --verify-only
 *
 * 设计要点（均为实测沉淀，改动前请先读 references/dom-reference.md）：
 *  - 操作按钮无 data/title/aria，唯一可靠识别方式是 SVG path 签名
 *  - 绝不按序号盲点第一个按钮（会点到「编辑」跳转离开列表页）
 *  - 「未通过」审核的笔记没有权限入口，需跳过而非报错
 *  - 标题可能重复（如多篇「无笔记标题」），按索引定位 + 标题校验
 *  - 列表滚动追加式加载，加载满后索引稳定；保存后不重排、DOM 不重置
 */

'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');

// ---------------------------------------------------------------- 参数解析
const argv = process.argv.slice(2);
const hasFlag = (k) => argv.includes('--' + k);
const opt = (k, dflt) => {
  const hit = argv.find((a) => a.startsWith('--' + k + '='));
  return hit ? hit.slice(k.length + 3) : dflt;
};

/**
 * 登录态目录的默认位置。
 * 优先通用目录 ~/.xhs-note-manager/profiles/default；
 * 若它不存在但旧版一体化工具链目录存在，则沿用后者，避免老用户登录态失效。
 */
function defaultProfileDir() {
  const generic = path.join(os.homedir(), '.xhs-note-manager', 'profiles', 'default');
  const legacy = path.join(os.homedir(), '.workbuddy', 'browser-profiles', 'xhs');
  try {
    if (!fs.existsSync(generic) && fs.existsSync(legacy)) return legacy;
  } catch (_) {}
  return generic;
}

const CFG = {
  perm: opt('perm', '仅自己可见'),
  keepPinned: !hasFlag('include-pinned'),
  dry: hasFlag('dry'),
  verifyOnly: hasFlag('verify-only'),
  limit: parseInt(opt('limit', '100000'), 10),
  minutes: parseFloat(opt('minutes', '9999')),
  loginTimeout: parseFloat(opt('login-timeout', '10')),
  outDir: path.resolve(opt('out', path.join(process.cwd(), 'xhs-run'))),
  profileDir: path.resolve(opt('profile', defaultProfileDir())),
  filter: opt('filter', ''),
  headless: hasFlag('headless'),
  retries: parseInt(opt('retries', '3'), 10),
};

// 页面权限下拉的真实选项（实测 5 项）
const VALID_PERMS = ['公开可见', '仅自己可见', '仅互关可见', '部分人可见', '部分人不可见'];
// 参数简写 → 页面选项文案
const PERM_OPTION_LABEL = {
  '公开可见': '公开可见',
  '仅自己可见': '仅自己可见',
  '仅互关可见': '仅互关好友可见',
  '部分人可见': '部分人可见',
  '部分人不可见': '部分人不可见',
};

const MANAGER_URL = 'https://creator.xiaohongshu.com/new/note-manager';
const PERM_SIG = 'M10.0001 10.83'; // 「权限设置」按钮首段 path 前缀

if (argv.includes('--help') || argv.includes('--h') || argv.includes('-h')) {
  console.log(`小红书笔记批量权限设置

用法:
  node xhs_batch_permission.js --perm=<权限> [选项]

权限值 (--perm):
  仅自己可见 | 仅互关可见 | 公开可见 | 部分人可见 | 部分人不可见

选项:
  --dry                 只扫描不修改，输出计划清单（首次务必先跑）
  --verify-only         只核验当前状态
  --include-pinned      连置顶笔记一起处理（默认跳过置顶）
  --limit=N             本次最多修改 N 篇
  --minutes=N           时间预算（分钟），到点安全退出，可续跑
  --filter=<正则>       只处理标题匹配的笔记
  --out=<目录>          产物目录，默认 ./xhs-run
  --profile=<目录>      登录态目录，默认 ~/.xhs-note-manager/profiles/default（一账号一目录）
  --headless            无头模式
  --retries=N           单篇重试次数，默认 3
  --login-timeout=N     等待扫码登录分钟数，默认 10
  -h, --help            显示本帮助

示例:
  node xhs_batch_permission.js --perm=仅自己可见 --dry
  node xhs_batch_permission.js --perm=仅自己可见 --minutes=9
  node xhs_batch_permission.js --perm=仅自己可见 --verify-only
`);
  process.exit(0);
}

// ---------------------------------------------------------------- 工具函数
fs.mkdirSync(CFG.outDir, { recursive: true });
const LOG_FILE = path.join(CFG.outDir, 'run.log');
const log = (...a) => {
  const line = `[${new Date().toISOString().slice(11, 19)}] ${a.join(' ')}`;
  console.log(line);
  try { fs.appendFileSync(LOG_FILE, line + '\n'); } catch (_) {}
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const writeJson = (name, obj) => {
  const p = path.join(CFG.outDir, name);
  fs.writeFileSync(p, JSON.stringify(obj, null, 1), 'utf8');
  return p;
};

function resolvePlaywright() {
  const tries = [];
  const push = (p) => { if (p && !tries.includes(p)) tries.push(p); };

  // 1) 常规解析（npm 全局安装 / 项目本地安装）
  push('playwright-core');
  push('playwright');
  if (process.env.PLAYWRIGHT_MODULE) push(process.env.PLAYWRIGHT_MODULE);

  // 2) 同进程 node 安装目录下的依赖
  const nodeDir = path.dirname(process.execPath);
  push(path.join(nodeDir, 'node_modules', 'playwright-core'));
  push(path.join(nodeDir, 'node_modules', 'playwright', 'node_modules', 'playwright-core'));
  push(path.join(nodeDir, 'node_modules', '@playwright', 'cli', 'node_modules', 'playwright-core'));

  // 3) 各版本 node 目录（部分一体化运行时会在升级后保留多版本）
  const versionBases = [
    path.join(os.homedir(), '.workbuddy', 'binaries', 'node', 'versions'), // 一体化工具链
    path.join(os.homedir(), '.nvm', 'versions', 'node'),                    // nvm
    path.join(os.homedir(), '.local', 'share', 'fnm', 'node-versions'),     // fnm
  ];
  for (const base of versionBases) {
    try {
      for (const v of fs.readdirSync(base)) {
        push(path.join(base, v, 'node_modules', 'playwright-core'));
        push(path.join(base, v, 'node_modules', 'playwright', 'node_modules', 'playwright-core'));
        push(path.join(base, v, 'install', 'node_modules', 'playwright-core')); // fnm 布局
        push(path.join(base, v, 'node_modules', '@playwright', 'cli', 'node_modules', 'playwright-core'));
      }
    } catch (_) {}
  }

  // 4) npx / pnpm dlx 缓存（跑过一次 npx playwright 就会留下，且不受 node 升级影响）
  const npxRoots = [
    path.join(os.homedir(), 'AppData', 'Local', 'npm-cache', '_npx'), // Windows
    path.join(os.homedir(), '.npm', '_npx'),                           // Linux / macOS
  ];
  for (const root of npxRoots) {
    try {
      for (const d of fs.readdirSync(root)) {
        push(path.join(root, d, 'node_modules', 'playwright-core'));
        push(path.join(root, d, 'node_modules', 'playwright', 'node_modules', 'playwright-core'));
      }
    } catch (_) {}
  }

  // 5) 常见包管理器全局目录（白名单，避免遍历整个家目录）
  const H = os.homedir();
  for (const rel of [
    ['node_modules', 'playwright-core'],
    ['npm', 'node_modules', 'playwright-core'],
    ['.npm-global', 'lib', 'node_modules', 'playwright-core'],
    ['AppData', 'Roaming', 'npm', 'node_modules', 'playwright-core'],
    ['.local', 'lib', 'node_modules', 'playwright-core'],
    ['.local', 'share', 'pnpm', 'global', '5', 'node_modules', 'playwright-core'],
    ['Library', 'pnpm', 'global', '5', 'node_modules', 'playwright-core'],
  ]) push(path.join(H, ...rel));

  for (const t of tries) {
    try { return require(t); } catch (_) {}
  }
  throw new Error(
    '找不到 playwright-core。请任选一种方式修复：\n' +
    '  1) npm i -g playwright\n' +
    '  2) 设置环境变量 PLAYWRIGHT_MODULE=<playwright-core 绝对路径>\n' +
    '  3) 在本技能目录执行 npm i playwright'
  );
}

// ---------------------------------------------------------------- 主流程
(async () => {
  const startedAt = new Date();
  const { chromium } = resolvePlaywright();
  log('=== 小红书笔记批量权限设置 ===');
  log(`目标权限: ${CFG.perm}  保留置顶: ${CFG.keepPinned}  dry-run: ${CFG.dry}  输出: ${CFG.outDir}`);
  if (!VALID_PERMS.includes(CFG.perm)) {
    throw new Error(`--perm 取值必须是 ${VALID_PERMS.join(' / ')} 之一`);
  }

  // ---- 启动浏览器 ----
  const launchOpts = {
    headless: CFG.headless,
    viewport: { width: 1600, height: 950 },
    locale: 'zh-CN',
    acceptDownloads: false,
    args: ['--disable-blink-features=AutomationControlled'],
  };
  let ctx;
  try {
    ctx = await chromium.launchPersistentContext(CFG.profileDir, { ...launchOpts, channel: 'chrome' });
  } catch (e) {
    log('系统 Chrome 不可用，回退内置 Chromium: ' + String(e.message).split('\n')[0]);
    ctx = await chromium.launchPersistentContext(CFG.profileDir, launchOpts);
  }
  const page = ctx.pages()[0] || (await ctx.newPage());
  page.setDefaultTimeout(15000);

  // ---- 页面操作封装 ----
  const scrollToEnd = async () => {
    await page.evaluate(() => {
      let el = document.querySelector('.note-card');
      while (el) {
        const cs = getComputedStyle(el);
        if (/(auto|scroll)/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 100) {
          el.scrollTop = el.scrollHeight;
          return;
        }
        el = el.parentElement;
      }
      window.scrollTo(0, document.documentElement.scrollHeight);
    });
    await page.mouse.wheel(0, 2500).catch(() => {});
  };

  /** 读取页面「全部 N」tab 上的笔记总数，作为加载完整性基准 */
  const readExpectedTotal = async () => page.evaluate(() => {
    const m = (document.body.innerText || '').match(/全部\s*(\d+)/);
    return m ? parseInt(m[1], 10) : 0;
  }).catch(() => 0);

  /**
   * 循环滚动加载直到卡片数达到页面标注的总数。
   * 注意：仅靠「连续 N 次不再增长」会提前退出（实测会漏掉末尾 2 张），
   * 因此以「全部 N」为硬指标，达不到时继续重试滚动。
   */
  const loadAllCards = async () => {
    const expected = await readExpectedTotal();
    let prev = -1, stable = 0;
    for (let i = 0; i < 200; i++) {
      const n = await page.locator('.note-card').count();
      if (n === prev) stable++; else stable = 0;
      prev = n;
      // 有总数则按总数判定；读不到总数时退回「连续 N 次不再增长」判据
      const enough = expected > 0 ? n >= expected : stable >= 6;
      if (enough) break;
      if (stable >= 15) break; // 兜底：长时间不增长则放弃，避免空转
      await scrollToEnd();
      await sleep(800);
    }
    if (expected > 0 && prev < expected) {
      log(`⚠ 加载不完整：页面标注 ${expected} 篇，实际加载 ${prev} 篇（末尾可能有未加载项，建议加 --limit 分批重跑）`);
    }
    return prev;
  };

  const isLoginWall = async () => {
    const u = page.url();
    if (/login|passport/i.test(u)) return true;
    const hasCards = (await page.locator('.note-card').count().catch(() => 0)) > 0;
    return !hasCards;
  };

  const ensureManagerPage = async ({ reload = false } = {}) => {
    const onManager = page.url().includes('/note-manager');
    if (onManager && !reload) return false;
    if (!onManager) log('检测到页面已离开笔记管理 → 导航回列表页: ' + page.url().slice(0, 90));
    await page.goto(MANAGER_URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForSelector('.note-card', { timeout: 60000 });
    await sleep(2000);
    await loadAllCards();
    return true;
  };

  /** 全量扫描：返回每张卡片的索引、标题、置顶/权限状态 */
  const scanCards = async () => page.evaluate(() => {
    const grabTime = (el) => {
      const body = el.querySelector('.note-card__body');
      const t = (body ? body.innerText : el.innerText) || '';
      const m = t.match(/\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}/);
      return m ? m[0] : '';
    };
    const hasPermButton = (el) => {
      const btns = el.querySelectorAll('.note-card__action-btn');
      for (const b of btns) {
        const paths = b.querySelectorAll('svg path');
        if (paths.length >= 4) {
          for (const p of paths) if ((p.getAttribute('d') || '').startsWith('M10.0001 10.83')) return true;
        }
      }
      return false;
    };
    return [...document.querySelectorAll('.note-card')].map((c, i) => {
      const txt = c.innerText || '';
      return {
        index: i,
        title: (c.querySelector('.note-card__title')?.innerText || '').trim(),
        time: grabTime(c),
        pinned: (c.querySelector('.note-card__cover-top-badge')?.innerText || '').trim(),
        perm: (c.querySelector('.permission_msg')?.innerText || '').trim() || '公开',
        rejected: txt.includes('未通过'),
        btnCount: c.querySelectorAll('.note-card__action-btn').length,
        hasPermBtn: hasPermButton(c),
      };
    });
  });

  const summarize = (cards) => {
    const out = { total: cards.length, pinned: 0, onlyMe: 0, mutual: 0, public: 0, rejected: 0 };
    for (const c of cards) {
      if (c.pinned) out.pinned++;
      if (c.rejected) out.rejected++;
      if (c.perm === '仅自己可见') out.onlyMe++;
      else if (c.perm.includes('互关')) out.mutual++;
      else out.public++;
    }
    return out;
  };

  /** 判断某张卡是否还需要处理 */
  const needsChange = (c) => {
    if (CFG.keepPinned && c.pinned) return false;
    if (c.perm === CFG.perm) return false;
    if (CFG.filter && !new RegExp(CFG.filter).test(c.title)) return false;
    return true;
  };

  // ---- 登录 ----
  await page.goto(MANAGER_URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await sleep(3000);

  if (await isLoginWall()) {
    log('未登录：请在已打开的 Chrome 窗口中扫码登录（最多等待 ' + CFG.loginTimeout + ' 分钟）');
    const deadline = Date.now() + CFG.loginTimeout * 60 * 1000;
    let logged = false;
    while (Date.now() < deadline) {
      if (!page.url().includes('/login')) {
        const n = await page.locator('.note-card').count().catch(() => 0);
        if (n > 0) { logged = true; break; }
      }
      await sleep(3000);
    }
    if (!logged) {
      await page.screenshot({ path: path.join(CFG.outDir, 'login-timeout.png') }).catch(() => {});
      throw new Error('登录超时，未检测到笔记列表。截图：login-timeout.png');
    }
    log('登录成功: ' + page.url());
    await page.goto(MANAGER_URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForSelector('.note-card', { timeout: 60000 });
    await sleep(2000);
  } else {
    log('登录态有效（复用 profile: ' + CFG.profileDir + '）');
  }

  let loaded = await loadAllCards();
  log('列表加载完成，卡片数 = ' + loaded);

  let cards = await scanCards();
  const before = summarize(cards);
  writeJson('scan-before.json', cards);
  log('扫描结果: ' + JSON.stringify(before));

  // ---- 仅核验模式 ----
  if (CFG.verifyOnly) {
    const notDone = cards.filter((c) => !c.pinned && c.perm !== CFG.perm);
    writeJson('report.json', {
      mode: 'verify-only', targetPermission: CFG.perm, before,
      remaining: notDone.map((c) => ({ index: c.index, title: c.title, perm: c.perm, rejected: c.rejected })),
      finishedAt: new Date().toISOString(),
    });
    log(`核验完成：未达标 ${notDone.length} 篇`);
    notDone.forEach((c) => log(`  #${c.index} [${c.perm}]${c.rejected ? '[未通过]' : ''} ${c.title.slice(0, 30)}`));
    await ctx.close();
    log('DONE');
    return;
  }

  // ---- 制定计划 ----
  const targetLabel = PERM_OPTION_LABEL[CFG.perm];
  const skipped = [];   // 无法处理（无权限入口等）
  const failed = [];
  let changed = 0, attempted = 0;

  const planCount = cards.filter(needsChange).length;
  log(`待处理 ${planCount} 篇（保留置顶=${CFG.keepPinned}）`);
  if (CFG.dry) {
    writeJson('report.json', {
      mode: 'dry-run', targetPermission: CFG.perm, before,
      plan: cards.filter(needsChange).map((c) => ({ index: c.index, title: c.title, perm: c.perm })),
      finishedAt: new Date().toISOString(),
    });
    log('DRY-RUN 结束，未做任何修改。清单见 report.json');
    await ctx.close();
    log('DONE');
    return;
  }

  /** 对单张卡执行权限修改 */
  const applyOne = async (target) => {
    await ensureManagerPage();
    // 按索引定位，并校验标题+时间与扫描时一致（防漂移）
    const cur = await page.evaluate((i) => {
      const c = document.querySelectorAll('.note-card')[i];
      if (!c) return null;
      const body = c.querySelector('.note-card__body');
      const t = (body ? body.innerText : c.innerText) || '';
      const m = t.match(/\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}/);
      return {
        title: (c.querySelector('.note-card__title')?.innerText || '').trim(),
        time: m ? m[0] : '',
        perm: (c.querySelector('.permission_msg')?.innerText || '').trim() || '公开',
      };
    }, target.index);
    if (!cur) throw new Error('card-missing');
    if (cur.title !== target.title || (target.time && cur.time !== target.time)) {
      throw new Error(`index-drifted (期望「${target.title.slice(0, 14)}」实际「${cur.title.slice(0, 14)}」)`);
    }
    if (cur.perm === CFG.perm) return 'already';

    const card = page.locator('.note-card').nth(target.index);
    await card.scrollIntoViewIfNeeded();
    await sleep(180);
    await card.hover();
    await sleep(280);

    // 用 SVG 签名精确定位「权限设置」按钮
    const permBtnIdx = await card.evaluate((root) => {
      const btns = [...root.querySelectorAll('.note-card__action-btn')];
      for (let k = 0; k < btns.length; k++) {
        const paths = [...btns[k].querySelectorAll('svg path')];
        if (paths.length >= 4 && paths.some((p) => (p.getAttribute('d') || '').startsWith('M10.0001 10.83'))) return k;
      }
      return -1;
    });
    if (permBtnIdx < 0) return 'no-permission-entry';

    await card.locator('.note-card__action-btn').nth(permBtnIdx).click({ timeout: 6000 });
    await sleep(500);
    if (!page.url().includes('/note-manager')) throw new Error('click-navigated-away');

    await page.waitForSelector('.perm-select-wrapper', { state: 'visible', timeout: 10000 });
    await page.locator('.perm-select-wrapper').first().click();
    await page.waitForSelector('.custom-option', { state: 'visible', timeout: 8000 });
    await page.locator('.custom-option')
      .filter({ has: page.locator('.name', { hasText: new RegExp('^' + targetLabel + '$') }) })
      .first()
      .click();
    await sleep(200);
    await page.locator('.btn-confirm').first().click();
    await page.waitForSelector('.perm-select-wrapper', { state: 'hidden', timeout: 10000 }).catch(() => {});
    await sleep(750);

    const permNow = await page.evaluate((i) => {
      const c = document.querySelectorAll('.note-card')[i];
      return c ? (c.querySelector('.permission_msg')?.innerText || '').trim() : 'CARD_NOT_FOUND';
    }, target.index);
    if (permNow !== CFG.perm) throw new Error('verify-failed(perm=' + (permNow || '空') + ')');
    return 'ok';
  };

  // ---- 主循环 ----
  const t0 = Date.now();
  let consecutiveFail = 0;
  let round = 0;

  while (changed < CFG.limit) {
    if ((Date.now() - t0) / 60000 > CFG.minutes) { log('达到时间预算 --minutes，安全退出（可再次运行续跑）'); break; }

    const pending = cards.filter((c) => needsChange(c) && !skipped.some((s) => s.index === c.index && s.time === c.time))
      .filter((c) => !failed.some((f) => f.index === c.index && f.time === c.time));
    if (!pending.length) break;

    const target = pending[0];
    round++;
    const tag = `#${target.index} ${target.title.slice(0, 22) || '(无标题)'} [${target.perm}]`;
    let result = null;

    for (let attempt = 1; attempt <= CFG.retries; attempt++) {
      try {
        attempted++;
        result = await applyOne(target);
        break;
      } catch (e) {
        const msg = String(e.message).split('\n')[0];
        log(`${tag} 第${attempt}次失败: ${msg}`);
        await page.keyboard.press('Escape').catch(() => {});
        const cancelBtn = page.getByText('取消', { exact: true }).first();
        if (await cancelBtn.count().catch(() => 0)) await cancelBtn.click({ timeout: 2500 }).catch(() => {});
        await sleep(600);
        if (/index-drifted|card-missing/.test(msg)) {
          // 列表结构变化 → 全量重扫
          log('列表结构变化，重新扫描');
          await ensureManagerPage({ reload: true });
          cards = await scanCards();
        }
      }
    }

    if (result === 'ok') {
      changed++; consecutiveFail = 0;
      cards = cards.map((c) => (c.index === target.index ? { ...c, perm: CFG.perm } : c));
      log(`${tag} OK (${changed}/${planCount})`);
    } else if (result === 'already') {
      cards = cards.map((c) => (c.index === target.index ? { ...c, perm: CFG.perm } : c));
      log(`${tag} 已是目标权限，跳过`);
    } else if (result === 'no-permission-entry') {
      consecutiveFail = 0;
      skipped.push({ index: target.index, title: target.title, time: target.time, perm: target.perm, reason: target.rejected ? '审核未通过，无权限入口' : '无权限设置按钮' });
      log(`${tag} 跳过：${skipped[skipped.length - 1].reason}`);
    } else {
      consecutiveFail++;
      failed.push({ index: target.index, title: target.title, time: target.time, perm: target.perm });
      log(`${tag} 失败（已重试 ${CFG.retries} 次）`);
      if (consecutiveFail >= 4) { log('连续 4 条失败，判定环境异常，中止'); break; }
    }

    // 每 30 条刷新页面，清掉残留弹层与内存
    if (round > 0 && round % 30 === 0) {
      log('周期性刷新页面');
      await ensureManagerPage({ reload: true });
    }
    await sleep(200 + Math.random() * 200);
  }

  // ---- 终验 ----
  log('执行结束，开始终验');
  await ensureManagerPage({ reload: true });
  const afterCards = await scanCards();
  const after = summarize(afterCards);
  writeJson('scan-after.json', afterCards);
  const remaining = afterCards.filter((c) => !c.pinned && c.perm !== CFG.perm);

  const report = {
    targetPermission: CFG.perm,
    keepPinned: CFG.keepPinned,
    startedAt: startedAt.toISOString(),
    finishedAt: new Date().toISOString(),
    before,
    after,
    changed,
    skipped,
    failed,
    remaining: remaining.map((c) => ({ index: c.index, title: c.title, perm: c.perm, rejected: c.rejected })),
  };
  writeJson('report.json', report);

  log('===== 终验结果 =====');
  log(`执行前: ${JSON.stringify(before)}`);
  log(`执行后: ${JSON.stringify(after)}`);
  log(`本次修改成功: ${changed} 篇；跳过: ${skipped.length} 篇；失败: ${failed.length} 篇`);
  if (remaining.length) {
    log(`仍未达标 ${remaining.length} 篇：`);
    remaining.forEach((c) => log(`  #${c.index} [${c.perm}]${c.rejected ? '[未通过]' : ''} ${c.title.slice(0, 30) || '(无标题)'}`));
  }
  log('报告: ' + path.join(CFG.outDir, 'report.json'));

  await ctx.close();
  log('DONE');
})().catch((e) => {
  log('FATAL ' + (e && e.stack ? e.stack : e));
  process.exit(1);
});
