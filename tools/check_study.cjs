#!/usr/bin/env node
// 先运行 python3 tools/build.py。此可选浏览器回归检查需要 Playwright 和 Chromium。
// 每次启动独立的离线浏览器，不连接用户配置文件，不发送发音或 OCR 请求。
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const { resolve } = require('node:path');
const { chromium } = require('playwright');
const base = require('../src/base.json');
const url = pathToFileURL(resolve(__dirname, '../index.html')).href;
const words = base.books[0].chapters[0].groups.flat().slice(0, 20);
const key = 'dazi-vocab-state-v1';

async function run(browser) {
  const p = await browser.newPage({ offline: true, viewport: { width: 1366, height: 768 } });
  const errors = [];
  p.on('pageerror', (error) => errors.push(error.message));
  p.setDefaultTimeout(4000);
  await p.route(/^https?:/, (route) => route.abort());
  await p.goto(url);
  const load = async (settings = {}, data = {}) => {
    const seed = { settings: { voice: 'off', heatmapOn: false, ...settings }, ...data };
    await p.evaluate(([k, v]) => localStorage.setItem(k, JSON.stringify(v)), [key, seed]);
    await p.reload({ waitUntil: 'domcontentloaded' });
  };
  const saved = () => p.evaluate((k) => JSON.parse(localStorage.getItem(k)), key);
  const day = async () => Object.values((await saved()).daily)[0];
  const type = (v) => p.keyboard.type(v);
  const press = (k) => p.keyboard.press(k);
  const click = (sel) => p.locator(sel).click();
  const text = (sel) => p.locator(sel).textContent();
  async function at(step, status = 'typing') {
    assert.deepEqual(await p.locator('#stage').evaluate((e) => [e.dataset.step, e.dataset.state]),
      [String(step), status]);
  }
  // 模拟快捷键被处理后，输入法仍补发 beforeinput 或绕过它直接写入 input。
  async function checkShortcutLeak(key) {
    const result = await p.locator('#ghost').evaluate((input, key) => {
      const keyEvent = (name) => new KeyboardEvent(name, { key, bubbles: true, cancelable: true });
      const inputEvent = (name) => new InputEvent(name, {
        data: key, inputType: 'insertText', bubbles: true, cancelable: name === 'beforeinput',
      });
      const handled = !input.dispatchEvent(keyEvent('keydown'));
      const blocked = !input.dispatchEvent(inputEvent('beforeinput'));
      input.value += key;
      input.dispatchEvent(inputEvent('input'));
      input.dispatchEvent(keyEvent('keyup'));
      const released = input.dispatchEvent(inputEvent('beforeinput'));
      return { handled, blocked, released, value: input.value };
    }, key);
    assert.deepEqual(result, { handled: true, blocked: true, released: true, value: '' });
  }
  async function checkLetterColors() {
    const colors = await p.locator('#slots').evaluate((slots) => {
      const color = (sel) => getComputedStyle(slots.querySelector(sel)).color;
      const probe = document.createElement('span');
      probe.style.color = 'var(--slot-todo)';
      slots.appendChild(probe);
      const todo = getComputedStyle(probe).color;
      probe.remove();
      return { given: color('.ch.given'), ok: color('.ch.ok'), todo };
    });
    assert.equal(colors.given, colors.todo);
    assert.notEqual(colors.given, colors.ok);
  }
  async function checkFullBrightness() {
    assert.ok(await p.locator('#slots').evaluate((slots) => {
      const given = slots.querySelector('.ch.given');
      return given && getComputedStyle(given).color === getComputedStyle(slots).color;
    }));
  }
  async function apply(word, meaning) {
    await at(5);
    if (await p.locator('[data-choice]').count()) {
      const options = await p.locator('[data-choice]').allTextContents();
      const option = options.findIndex((label) => label.slice(1) === meaning);
      assert.notEqual(option, -1);
      await press(String(option + 1));
    } else {
      assert.ok(await p.locator('.study-cloze .blank').count());
      await type(word);
    }
    await at(5, 'reveal');
    await press('Enter');
  }

  // 真实雅思章节，覆盖全部皮肤、词组、英美拼写，以及例句里只有变形的词。
  await load({ heatmapOn: true });
  await checkShortcutLeak(' ');
  await at(1);
  for (let i = 0; i < words.length; i++) {
    const [id, raw, , meaning] = words[i];
    const word = raw.split('/').pop();
    await at(1);
    if (i > 0 && i < 7) await click('#skinBtn');
    assert.equal(await text('#hProg'), (i + 1) + ' / 20');
    await checkFullBrightness();
    if (!i) await click('#btnStudyStart');
    else await press('Enter');
    await at(2);
    if (i < 7) {
      await type(word[0]);
      await checkLetterColors();
      if (await p.locator('html[data-skin="leica"]').count()) {
        await click('[data-skin-act="leica-safelight"]');
        await checkLetterColors();
        await press('Escape');
        await at(1);
        await checkFullBrightness();
        await press('Enter');
        await type(word[0]);
      }
      await type(word.slice(1));
    } else await type(word);
    await at(3);
    const prefix = await p.inputValue('#ghost');
    assert.ok(word.startsWith(prefix) && prefix.length < word.length);
    assert.equal(await p.locator('#prompt .prompt-ipa, #prompt .example').count(), 0);
    await type(word.slice(prefix.length));
    await at(4);
    assert.equal(await p.inputValue('#ghost'), '');
    assert.equal((await saved()).progress['b' + id], undefined);
    await type(word);
    assert.equal((await saved()).progress['b' + id], undefined);
    await apply(word, meaning);
    const record = (await saved()).progress['b' + id];
    assert.deepEqual([record.c, record.w, record.reps], [1, 0, 1]);
  }
  await at('', 'done');
  assert.equal((await day()).n, 20);
  assert.equal((await day()).ok, 20);
  assert.equal(await text('#wrongBadge'), '0');
  await click('#btnSumAgain');
  await at(''); // 已独立答对过，直接默写
  console.log('✓ 20 词五步全程、7 套皮肤、词组和拼写变体，每词仅计一次');

  // 连续两词失误，第一词在隔三个原题后复测，第二词在轮末复测。
  await load({ count: 5 });
  await type('atmosphere'); // 直接从认识开始敲
  await at(3);
  await press('Escape');
  await at(1);
  await click('#btnStudySkip');
  await type('x');
  await press('Enter');
  await at(4, 'rewrite');
  await type('atmosphere');
  await at(5);
  await press('Escape'); // 应用也错，不得重复计错
  await type('atmosphere');
  await at(1);
  const first = (await saved()).progress.b1;
  assert.deepEqual([first.c, first.w, first.corrected], [0, 1, 1]);
  await press('ArrowRight');
  await type('hydrosphere');
  await press('Tab');
  await type('ydrosphere');
  await at(5, 'rewrite');
  await type('hydrosphere');
  const second = (await saved()).progress.b2;
  for (const i of [2, 3]) {
    await at(1);
    await press('ArrowRight');
    await type(words[i][1]);
    await apply(words[i][1], words[i][3]);
  }
  await at('retest');
  assert.equal(await text('#hProg'), '4 / 5');
  assert.match(await text('#prompt'), /大气层/);
  assert.doesNotMatch(await text('#stageBody'), /atmosphere/i);
  await type('atmosphere');
  await at('retest', 'reveal');
  await press('4'); // 复测不能覆盖原来的评分
  await press('Enter');
  assert.equal(await text('#hProg'), '5 / 5');
  await press('ArrowRight');
  await type('oxide');
  await apply('oxide', words[4][3]);
  await at('retest');
  assert.match(await text('#prompt'), /水圈/);
  await press('Escape');
  await at('retest', 'rewrite');
  await type('hydrosphere');
  await at('', 'done');
  assert.deepEqual((await saved()).progress.b1, first);
  assert.deepEqual((await saved()).progress.b2, second);
  assert.equal((await day()).n, 5);
  assert.equal((await day()).ok, 3);
  assert.match(await text('.study-report'), /独立答对 1 词 · 仍需练习 1 词/);
  assert.match(await text('#summary'), /复测通过，按原计划复习 · atmosphere/);
  assert.match(await text('#summary'), /待巩固 · hydrosphere/);
  await click('#btnSumWrong');
  await at('');
  assert.match(await text('#prompt'), /水圈/);
  assert.equal(await text('#hProg'), '1 / 1');
  console.log('✓ 连续失误、跨三词复测、轮末补测和二次失误，不重复改写成绩与排期');

  const edit = (w, e) => ({ overrides: { b1: { w, p: 'n.', m: '绘画', e } } });
  await load({ count: 1, skin: 'kyoto' }, edit('art', 'We met at a party.'));
  await press('ArrowRight');
  await type('art');
  await at(5);
  assert.equal(await p.locator('[data-choice]').count(), 3);
  await checkFullBrightness();
  assert.doesNotMatch(await text('#skinAside'), /绘画/);
  const wrongIndex = await p.locator('[data-choice]').filter({ hasNotText: '绘画' }).first().getAttribute('data-choice');
  await checkShortcutLeak(String(Number(wrongIndex) + 1));
  await at(5, 'rewrite');
  await type('art');
  await at('retest');
  await type('art');
  await press('Enter');
  await at('', 'done');
  assert.equal((await day()).n, 1);
  assert.equal(await p.locator('#btnSumWrong').count(), 0);
  await load({ count: 1 }, edit('art', 'Art <tag> and ART are part of life.'));
  await press('ArrowRight');
  await type('art');
  assert.equal(await text('.study-cloze'), '_____ <tag> and _____ are part of life.');
  assert.equal(await p.locator('.study-cloze tag').count(), 0);
  await load({ count: 1 }, edit('art', ''));
  await press('ArrowRight');
  await type('art');
  await click('[data-choice]:has-text("绘画")');
  await press('Enter');
  await at('', 'done');
  assert.equal((await day()).ok, 1);
  console.log('✓ 无例句、子串误匹配、大小写、多个空、单词轮次、鼠标选义');
  console.log('✓ 词卡亮度、跟打颜色（含暗房红灯）、重播与选义快捷键防漏字');

  await load({ count: 1 });
  await click('[data-mode="copy"]');
  await at('');
  await press('Escape');
  await press('Enter');
  await at('', 'done');
  assert.deepEqual((await saved()).progress, {});
  await load({ count: 1 });
  await click('[data-pace="speed"]');
  await at('');
  await type('atmosphere');
  await at('', 'done');
  await load({ count: 1 });
  await click('[data-mode="listen"]');
  await at('');
  await press('Escape');
  await type('atmosphere');
  await at('retest');
  assert.doesNotMatch(await text('#prompt'), /大气层/);
  await type('atmosphere');
  await press('Enter');
  await at('', 'done');
  await load({ count: 1 }, { progress: { b1: { w: 1, due: 1 } } });
  await click('#btnDueReview');
  await at('');
  await load({ count: 1 });
  await click('#btnMoreSettings');
  await click('#setGuided');
  await click('#setRetest');
  await press('Escape');
  await at('');
  await p.reload();
  await at('');
  await press('Escape');
  await type('atmosphere');
  await at('', 'done');
  assert.equal(await p.locator('.study-report').count(), 0);
  assert.deepEqual(errors, []);
  console.log('✓ 跟打、速度、听写、到期复习、开关持久化及浏览器运行检查');
}

(async () => {
  const browser = await chromium.launch({ headless: true });
  try { await run(browser); } finally { await browser.close(); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
