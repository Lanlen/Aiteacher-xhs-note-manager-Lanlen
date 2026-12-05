const path = require('path');
const fs = require('fs');
const os = require('os');

const NAME = 'xhs-note-manager';

/**
 * 把技能安装到目标目录。
 * 默认安装到 ~/.xhs-note-manager/ ，不绑定任何特定平台；
 * 若检测到已存在的 Claude/WorkBuddy 技能目录，也可用 --dir 显式指定。
 */
function installSkill(targetRoot) {
  const src = path.join(__dirname);
  const dst = path.join(targetRoot, NAME);
  fs.mkdirSync(dst, { recursive: true });
  for (const item of ['SKILL.md', 'scripts', 'references']) {
    const from = path.join(src, item);
    if (!fs.existsSync(from)) continue;
    fs.cpSync(from, path.join(dst, item), { recursive: true });
  }
  return dst;
}

const argv = process.argv.slice(2);
const dIdx = argv.indexOf('--dir');
const target = dIdx !== -1 && argv[dIdx + 1]
  ? path.resolve(argv[dIdx + 1])
  : path.join(os.homedir(), '.xhs-note-manager', 'skills');

const out = installSkill(target);
console.log('技能已安装到：' + out);
console.log('使用方式：node "' + path.join(out, 'scripts', 'xhs_batch_permission.js') + '" --help');
