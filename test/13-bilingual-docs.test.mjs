import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Hard requirement: the plugin docs exist in Chinese (primary, shown first)
// and English (English-only view, reachable by one click), kept in sync.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const zhPath = path.join(ROOT, 'README.md');
const enPath = path.join(ROOT, 'README.en.md');

const headings = (s, mark) => s.split(/\r?\n/).filter((l) => l.startsWith(mark));
const fences = (s) => (s.match(/^```/gm) || []).length;
const CJK = /[\u3400-\u9fff]/;

test('13 中英双版文档硬性契约', () => {
  assert.ok(fs.existsSync(zhPath), '中文主版本 README.md 必须存在');
  assert.ok(fs.existsSync(enPath), '纯英文版 README.en.md 必须存在');
  const zh = fs.readFileSync(zhPath, 'utf8');
  const en = fs.readFileSync(enPath, 'utf8');

  // 1) Chinese is primary and shown first; one click leads to the English-only view.
  assert.match(zh, /主要语言/, '中文版必须声明中文为主要语言');
  assert.match(zh, /\]\(\.\/README\.en\.md\)/, '中文版顶部必须提供英文版切换链接');
  assert.match(en, /\]\(\.\/README\.md\)/, '英文版顶部必须提供中文版切换链接');
  assert.match(en, /primary language/, '英文版必须标明中文为主要语言');
  assert.match(en, /English-only view/, '英文版必须声明为纯英文视图');

  // 2) Clicking through really shows English only: no Chinese body text.
  assert.equal(CJK.test(en), false, '英文版正文不得混入中文');

  // 3) The hard condition itself is documented and enforced in both versions.
  assert.match(zh, /硬性条件|文档规范/);
  assert.match(en, /hard requirement|Documentation policy/);
  assert.match(zh, /13-bilingual-docs\.test\.mjs/);
  assert.match(en, /13-bilingual-docs\.test\.mjs/);

  // 4) Structure and command parity: neither version may drift alone.
  assert.equal(headings(zh, '## ').length, headings(en, '## ').length, '两版二级章节数必须一致');
  assert.equal(headings(zh, '### ').length, headings(en, '### ').length, '两版三级章节数必须一致');
  assert.equal(fences(zh), fences(en), '两版代码块数量必须一致');

  const shared = [
    'dsh plugin --profile web add github:RaneVale/dsh-safe-cleanup',
    'dsh --profile <your-profile> --dump-config',
    'dsh-safe-cleanup --home',
    'node scripts/update-market-index.mjs --commit',
    'npm test',
    'npm run validate:market'
  ];
  for (const cmd of shared) {
    assert.ok(zh.includes(cmd), `中文版缺少命令：${cmd}`);
    assert.ok(en.includes(cmd), `英文版缺少命令：${cmd}`);
  }
});
