#!/usr/bin/env node
/**
 * 仓库自检脚本 —— 与 .github/workflows/ci.yml 中的检查项保持一致，
 * 便于在本地提交前先跑一遍，避免推上去才发现失败。
 *
 * 用法：node scripts/self-check.js
 * 退出码 0 = 全部通过，1 = 有失败项。
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
process.chdir(ROOT);

const REQUIRED_FILES = [
  'SKILL.md',
  'scripts/xhs_batch_permission.js',
  'references/dom-reference.md',
  'README.md',
  'LICENSE',
  'package.json',
];

const SECRET_PATTERNS = [
  /ghp_[A-Za-z0-9]{20,}/,
  /github_pat_[A-Za-z0-9_]{20,}/,
  /sk-[A-Za-z0-9]{20,}/,
  /AKIA[0-9A-Z]{16}/,
];

let failures = 0;
const ok = (msg) => console.log('  \u2705 ' + msg);
const fail = (msg) => { console.log('  \u274c ' + msg); failures++; };
const section = (t) => console.log('\n' + t);

// 1) JS 语法
section('[1/6] JavaScript 语法');
for (const f of ['scripts/xhs_batch_permission.js', 'install.js', 'scripts/self-check.js']) {
  if (!fs.existsSync(f)) { fail('文件不存在: ' + f); continue; }
  try {
    execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' });
    ok(f);
  } catch (e) {
    fail(f + ' 语法错误: ' + String(e.stderr || e.message).split('\n')[0]);
  }
}

// 2) JSON 格式
section('[2/6] JSON 格式');
try {
  const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
  ok(`package.json (name=${pkg.name}, version=${pkg.version})`);
} catch (e) {
  fail('package.json 解析失败: ' + e.message);
}

// 3) 必需文件
section('[3/6] 必需文件');
for (const f of REQUIRED_FILES) {
  if (fs.existsSync(f)) ok(f); else fail('缺少 ' + f);
}

// 4) SKILL.md frontmatter
section('[4/6] SKILL.md frontmatter');
try {
  const t = fs.readFileSync('SKILL.md', 'utf8');
  if (!t.startsWith('---')) throw new Error('必须以 YAML frontmatter 开头');
  const end = t.indexOf('---', 3);
  if (end === -1) throw new Error('frontmatter 未闭合');
  const fm = t.slice(3, end);
  for (const k of ['name', 'description']) {
    if (!new RegExp('^' + k + ':', 'm').test(fm)) throw new Error('缺少字段 ' + k);
  }
  const m = fm.match(/^name:\s*(.+)$/m);
  const name = m ? m[1].trim() : '';
  if (!/^[a-z0-9][a-z0-9-]*$/.test(name)) throw new Error('name 必须是 kebab-case，当前: ' + name);
  ok(`name=${name}`);
} catch (e) {
  fail('frontmatter 不合规: ' + e.message);
}

// 5) 敏感信息扫描
section('[5/6] 敏感信息扫描');
{
  let hit = 0;
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name === 'node_modules' || e.name === '.git') continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { walk(p); continue; }
      if (!/\.(js|json|md|yml|yaml)$/.test(e.name)) continue;
      const txt = fs.readFileSync(p, 'utf8');
      for (const re of SECRET_PATTERNS) {
        if (re.test(txt)) { fail(`${path.relative(ROOT, p)} 命中疑似密钥 ${re}`); hit++; }
      }
    }
  };
  walk(ROOT);
  if (!hit) ok('未发现密钥');
}

// 6) CLI 可用性
section('[6/6] CLI 帮助输出');
try {
  const out = execFileSync(process.execPath, ['scripts/xhs_batch_permission.js', '--help'], { encoding: 'utf8' });
  if (!out.includes('仅自己可见')) throw new Error('帮助输出缺少权限项');
  ok('--help 正常，含权限选项');
} catch (e) {
  fail('--help 异常: ' + e.message);
}

console.log('\n' + '-'.repeat(48));
if (failures === 0) {
  console.log('全部检查通过 ✅');
  process.exit(0);
} else {
  console.log(`${failures} 项检查失败 ❌`);
  process.exit(1);
}
