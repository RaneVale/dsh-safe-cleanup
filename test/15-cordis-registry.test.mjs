import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Context } from '@deepseek-ai/cordis';

// Acceptance 15: the real Cordis registry used by DSH 0.4.0-rc.2 must accept
// the entry module and establish an active fiber. This is the exact contract
// that rejected the old {name, activate, deactivate} default export.
test('15 官方 Cordis registry 接受入口并建立活跃 fiber', async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-cordis-contract-'));
  try {
    fs.mkdirSync(path.join(base, 'profiles', 'web'), { recursive: true });
    fs.writeFileSync(path.join(base, 'profiles', 'web', 'package.json'),
      JSON.stringify({ name: 'web', dependencies: {}, devDependencies: {} }));

    const mod = await import('../src/index.mjs');
    const ctx = new Context();
    let fiber;
    assert.doesNotThrow(() => { fiber = ctx.plugin(mod, { home: base, locale: 'zh' }); });
    assert.equal(fiber.error, undefined, '插件激活不得报错');
    assert.equal(fiber.state, 1, 'fiber 应处于 active 状态');
    await fiber.dispose();
    assert.equal(fiber.state, 4, 'dispose 后 fiber 应释放');
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
    assert.equal(fs.existsSync(base), false);
  }
});
