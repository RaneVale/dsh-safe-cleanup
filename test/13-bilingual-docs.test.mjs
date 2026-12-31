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
  // Normalize CRLF so the contract holds on Windows checkouts (core.autocrlf=true).
  const zh = fs.readFileSync(zhPath, 'utf8').replace(/\r\n/g, '\n');
  const en = fs.readFileSync(enPath, 'utf8').replace(/\r\n/g, '\n');

  // 1) Compact switch at the top: only language names, no verbose annotations.
  const zhSwitch = '**简体中文** · [English](./README.en.md)';
  const enSwitch = '**English** · [简体中文](./README.md)';
  assert.ok(zh.startsWith(`# dsh-safe-cleanup\n\n${zhSwitch}\n`), '中文版顶部只显示简洁的语言切换');
  assert.ok(en.startsWith(`# dsh-safe-cleanup\n\n${enSwitch}\n`), '英文版顶部只显示简洁的语言切换');

  // 2) Clicking through really shows English only (the switch label excepted).
  assert.equal(CJK.test(en.replace(enSwitch, '')), false, '英文版正文不得混入中文');

  // 3) The hard condition is documented in the policy section, not cluttered at the top.
  assert.match(zh, /文档规范（硬性条件）/);
  assert.match(en, /Documentation policy \(hard requirement\)/);
  assert.match(zh, /主要语言/, '中文版须说明中文为主要语言');
  assert.match(en, /primary language/, '英文版须说明中文为主要语言');
  assert.match(zh, /13-bilingual-docs\.test\.mjs/);
  assert.match(en, /13-bilingual-docs\.test\.mjs/);
  assert.ok(!zh.includes('文档硬性条件：'), '中文版顶部不得堆砌说明块');
  assert.ok(!en.includes('Documentation policy (hard requirement): this repository'), '英文版顶部不得堆砌说明块');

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
