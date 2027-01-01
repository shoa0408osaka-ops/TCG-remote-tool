import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';
import test from 'node:test';
import { chromium } from 'playwright-core';

test('Chromiumの9タイトル画面、豪華演出、ラブカ、にじなな、ホロカ、クロスタ', { timeout: 210000 }, async t => {
    const files = new Set(['index.html', 'room.js', 'clock.js', 'match-state.js', 'media.js', 'online-config.js', 'app.css']);
    const server = createServer(async (request, response) => {
        const path = new URL(request.url, 'http://127.0.0.1').pathname.slice(1) || 'index.html';
        if (!files.has(path)) { response.writeHead(404).end(); return; }
        const mime = path.endsWith('.html') ? 'text/html' : path.endsWith('.css') ? 'text/css' : 'text/javascript';
        response.writeHead(200, { 'Content-Type': mime + '; charset=utf-8' }).end(await readFile(path));
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(() => server.close());
    const url = 'http://127.0.0.1:' + server.address().port;
    const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
        args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
    t.after(() => browser.close());
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.setDefaultTimeout(12000);
    await page.route('**/*', route => route.request().url().startsWith(url + '/') ? route.continue() : route.abort());
    await page.addInitScript(() => {
        const nativeTimeout = window.setTimeout.bind(window);
        const held = new Map();
        window.holdEffectDelays = [];
        window.setTimeout = (callback, delay, ...args) => {
            if (!window.holdEffectDelays.includes(delay)) return nativeTimeout(callback, delay, ...args);
            const id = nativeTimeout(() => {}, 30000);
            held.set(delay, () => { clearTimeout(id); callback(...args); });
            return id;
        };
        window.releaseEffect = delay => {
            window.holdEffectDelays = window.holdEffectDelays.filter(item => item !== delay);
            const callback = held.get(delay);
            held.delete(delay);
            callback();
        };
        const contexts = AudioContext.prototype;
        const createBuffer = contexts.createBuffer;
        const createGain = contexts.createGain;
        window.shatterAudioGains = [];
        let expectShatterGain = false;
        contexts.createBuffer = function (...args) {
            expectShatterGain = true;
            return createBuffer.apply(this, args);
        };
        contexts.createGain = function () {
            const node = createGain.call(this);
            if (expectShatterGain) {
                expectShatterGain = false;
                window.shatterAudioGains.push(node);
            }
            return node;
        };
    });
    await page.goto(url);
    await page.locator('#btn-local-mode').click();
    await page.evaluate(() => {
        const capture = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
        window.cameraRequests = [];
        navigator.mediaDevices.getUserMedia = constraints => {
            window.cameraRequests.push(constraints);
            if (window.cameraRequests.length === 1) {
                throw new DOMException('fixture: camera size unsupported', 'OverconstrainedError');
            }
            return capture(constraints);
        };
    });
    await page.locator('#btn-cam-self').click();
    await page.waitForFunction(() => /取得 \d+×\d+/.test(document.querySelector('#camera-quality').textContent));
    assert.deepEqual(await page.evaluate(() => window.cameraRequests), [
        { video: { width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 15, max: 15 } }, audio: false },
        { video: { frameRate: { ideal: 15, max: 15 } }, audio: false }
    ]);
    await page.locator('#btn-cam-self').click();
    t.diagnostic('Camera requests 1080p/15 fps and retries without dimensions while preserving the 15 fps cap');
    const click = selector => page.locator(selector).click();
    const fire = selector => page.locator(selector).dispatchEvent('click');
    const text = selector => page.locator(selector).textContent();
    const select = async (title, options = {}) => {
        await click('#btn-open-settings');
        await page.selectOption('#game-title-select', title);
        if (options.effects) await page.selectOption('#effect-mode', options.effects);
        if (options.nijiMode) await page.selectOption('#niji-mode', options.nijiMode);
        if (options.format) await click('[data-match-format="' + options.format + '"]');
        await click('#btn-apply-settings');
    };
    const screenshot = async name => {
        const folder = process.env.TCG_SCREENSHOTS;
        if (!folder) return;
        await mkdir(folder, { recursive: true });
        await page.screenshot({ path: join(folder, name + '.png'), animations: 'allow' });
    };

    await page.locator('#self-deck-input').fill('<b>カード</b>');
    await page.locator('#self-deck-input').press('Tab');
    for (const title of ['yugioh','dm','pokeca','digimon','loveca','mtg','nijisanji','holoca','xross']) {
        await select(title);
        assert.equal(await text('#deck-caption-a'), 'プレイヤーA ［<b>カード</b>］');
        assert.equal(await page.locator('#deck-caption-a b').count(), 0);
    }

    await select('xross', { format: 'BO5' });
    await select('yugioh');
    assert.match(await text('#subtle-settings-info'), /^BO1/);
    await select('yugioh', { format: 'BO3' });
    await click('#btn-open-settings');
    assert.match(await page.locator('[data-match-format="BO3"]').getAttribute('class'), /bg-sky-600/);
    await click('#btn-close-settings');
    const arrows = [
        ['yugioh', '#band-b', 'ArrowDown', /7000/, 'ArrowUp', /8000/],
        ['dm', '#band-b', 'ArrowLeft', /シールド.*4/s, 'ArrowRight', /シールド.*5/s],
        ['pokeca', '#band-b', 'ArrowLeft', /サイド.*5/s, 'ArrowRight', /サイド.*6/s],
        ['digimon', '#band-b', 'ArrowUp', /Sec.*6/s, 'ArrowDown', /Sec.*5/s],
        ['digimon', '#sub-tool-bar', 'ArrowLeft', /MEM: 1/, 'ArrowRight', /MEM: 0/],
        ['loveca', '#band-a', 'ArrowRight', /♪ 1\/3/, 'ArrowLeft', /♪ 0\/3/],
        ['mtg', '#band-b', 'ArrowLeft', /19/, 'ArrowRight', /20/]
    ];
    for (const [title, band, first, changed, second, initial] of arrows) {
        await select(title);
        await page.keyboard.press(first);
        assert.match(await text(band), changed, title + ' ' + first);
        await page.evaluate(code => window.dispatchEvent(new KeyboardEvent('keydown', { code, repeat: true })), first);
        assert.match(await text(band), changed, title + ' repeat ignored');
        await page.keyboard.press(second);
        assert.match(await text(band), initial, title + ' ' + second);
    }
    t.diagnostic('Title defaults, settings reopen and local arrow shortcuts passed');
    t.diagnostic('Deck UI complete');
    await page.locator('#self-deck-input').fill('試作デッキ');
    await page.locator('#self-deck-input').press('Tab');
    await select('dm', { effects: 'deluxe' });
    await click('#btn-start-match');
    await fire('#band-a [onclick="window.modDmShield(\'a\',1)"]');
    assert.equal(await page.locator('#deluxe-overlay').isVisible(), false);
    const decrease = '#band-a [onclick="window.modDmShield(\'a\',-1)"]';
    await click('#btn-toggle-se');
    await fire(decrease);
    await page.locator('#deluxe-overlay').waitFor();
    await page.locator('#deluxe-overlay').waitFor({ state: 'hidden' });
    assert.equal(await page.evaluate(() => window.shatterAudioGains.length), 0);
    await click('#btn-toggle-se');
    await page.locator('#se-volume-slider').evaluate(input => {
        input.value = '0.2';
        input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await fire(decrease);
    await page.locator('#deluxe-overlay').waitFor();
    await fire(decrease);
    await page.locator('#deluxe-overlay').waitFor({ state: 'hidden' });
    await page.waitForFunction(() => Math.abs(window.shatterAudioGains.at(-1)?.gain.value - 0.13) < 0.00001);
    await page.evaluate(() => { window.holdEffectDelays = [2000]; });
    for (let index = 0; index < 4; index++) await fire(decrease);
    const whiteout = page.locator('#dm-whiteout');
    await whiteout.waitFor();
    assert.equal(await page.locator('#persistent-overlay').isVisible(), false);
    const coverage = await whiteout.evaluate(element => {
        const stage = document.getElementById('main-stage').getBoundingClientRect();
        const sidebar = document.querySelector('aside').getBoundingClientRect();
        const area = element.getBoundingClientRect();
        return {
            stage: area.x === stage.x && area.y === stage.y && area.width === stage.width && area.height === stage.height,
            sidebar: area.right > sidebar.left,
            duration: getComputedStyle(element).animationDuration
        };
    });
    assert.deepEqual(coverage, { stage: true, sidebar: false, duration: '2s' });
    await screenshot('11-duema-whiteout');
    await page.evaluate(() => { window.releaseEffect(2000); });
    await page.locator('#persistent-overlay').waitFor();
    assert.equal(await whiteout.isVisible(), false);
    await click('#persistent-overlay');
    await fire('#btn-reset-all');

    await select('dm', { format: 'BO3' });
    await click('#btn-start-match');
    await page.setViewportSize({ width: 1366, height: 550 });
    const controls = page.locator('#room-controls');
    const area = await controls.boundingBox();
    await page.mouse.move(area.x + 20, area.y + 20);
    await page.mouse.wheel(0, 500);
    await page.waitForFunction(() => {
        const button = document.getElementById('ex-win-a');
        const rect = button.getBoundingClientRect();
        return document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2) === button;
    });
    const button = await page.locator('#ex-win-a').boundingBox();
    await page.mouse.click(button.x + button.width / 2, button.y + button.height / 2);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.evaluate(() => { window.holdEffectDelays = [1000, 1050, 2000]; });
    await click('#ex-win-confirm [value="win"]');
    await page.locator('#banner-overlay').waitFor();
    // Reproduce the old stuck lock with a real shield-button click during the EX WIN banner.
    await click(decrease);
    await page.evaluate(() => { window.releaseEffect(1000); window.releaseEffect(1050); });
    await whiteout.waitFor();
    await page.evaluate(() => { window.releaseEffect(2000); });
    await page.locator('#persistent-overlay').waitFor();
    assert.equal(await text('#score-win-a'), '1');
    await page.locator('#ex-win-a:enabled').waitFor();
    await fire('#btn-reset-all');
    t.diagnostic('DM: camera-only 2 s whiteout, preserved shield effect and EX WIN advancement despite shield animation');
    await select('loveca', { format: 'BO1', effects: 'normal' });
    await click('#btn-start-match');
    assert.equal(await page.locator('#phase-strip button').count(), 4);
    await fire('#loveca-required [aria-label="グレーの必要数を増やす"]');
    assert.match(await text('#loveca-required'), /必要♡不足/);
    await screenshot('01-loveca-short');
    await fire('#sub-tool-bar button[aria-label="ピンクの所持数を増やす"] >> nth=0');
    assert.match(await text('#loveca-required'), /必要♡達成/);
    await screenshot('02-loveca-met');
    for (let i = 0; i < 8; i++) {
        await page.keyboard.press('Space');
        if (i < 7) assert.match(await text('#turn-label'), /T1/);
    }
    assert.match(await text('#turn-label'), /T2/);
    await fire('#phase-extra-actions button');
    assert.match(await text('#turn-label'), /プレイヤーB.*T2/);
    await page.waitForTimeout(140);
    await screenshot('03-loveca-phase');

    t.diagnostic('Loveca UI complete');
    await select('nijisanji', { nijiMode: '2', effects: 'deluxe' });
    const lamps = '#band-a .niji-square';
    for (const lamp of await page.locator(lamps).all()) assert.match(await lamp.getAttribute('aria-label'), /^\d番 シークレット$/);
    await screenshot('05-niji-secret');
    const a0 = page.locator(lamps).first();
    assert.equal(await a0.isDisabled(), true);
    await a0.dispatchEvent('click');
    assert.equal(await a0.getAttribute('data-light'), '0');
    await click('#btn-start-match');
    await page.waitForFunction(() => !document.querySelector('#band-a .niji-square').disabled);
    await click('#btn-open-settings');
    await page.selectOption('#niji-mode', '1');
    await click('#btn-apply-settings');
    assert.match(await text('#subtle-settings-info'), /MODE1 予約済み/);
    await a0.click();
    const label = await a0.getAttribute('aria-label');
    assert.match(label, /コール/);
    await a0.click();
    assert.match(await a0.getAttribute('aria-label'), /全灯/);
    await page.waitForTimeout(400);
    await screenshot('06-niji-call');
    await a0.click();
    assert.equal(await a0.getAttribute('aria-label'), '1番 シークレット');
    await a0.click();
    assert.equal(await a0.getAttribute('aria-label'), label);
    assert.equal(await page.locator('#persistent-overlay').isVisible(), false);
    await page.evaluate(() => { window.holdEffectDelays = [3000]; });
    for (const lamp of await page.locator(lamps).all()) {
        while (await lamp.getAttribute('data-light') !== '2') await lamp.dispatchEvent('click');
    }
    const rainbowScene = page.locator('#deluxe-scene.niji-win');
    await rainbowScene.waitFor();
    const freezeRainbow = time => rainbowScene.evaluate((scene, time) => {
        for (const animation of scene.getAnimations({ subtree: true })) {
            animation.pause();
            animation.currentTime = time;
        }
    }, time);
    await freezeRainbow(630);
    await screenshot('07a-niji-rainbow-growing');
    await freezeRainbow(2520);
    await screenshot('07-niji-rainbow');
    await page.evaluate(() => window.releaseEffect(3000));
    await page.locator('#persistent-overlay').waitFor();
    assert.match(await text('#persistent-text'), /プレイヤーBの勝利/);
    await click('#persistent-overlay');
    await fire('#btn-reset-all');
    assert.equal(await a0.isDisabled(), true);
    await select('nijisanji', { nijiMode: '1' });
    assert.match(await a0.getAttribute('aria-label'), /赤 消灯/);
    assert.equal(await a0.isDisabled(), true);
    await click('#btn-start-match');
    await page.waitForFunction(() => !document.querySelector('#band-a .niji-square').disabled);
    await a0.click();
    assert.match(await a0.getAttribute('aria-label'), /赤 コール/);
    await page.locator(lamps).nth(1).click();
    await page.locator(lamps).nth(1).click();
    await page.locator('#deluxe-overlay').waitFor({ state: 'hidden' });
    await screenshot('04-niji-fixed');
    await fire('#btn-reset-all');

    t.diagnostic('Niji UI complete');
    await select('holoca');
    assert.equal(await text('[data-holo-life="a"]'), '6');
    await fire('#band-a [onclick="window.modHolocaLife(\'a\',-1)"]');
    assert.equal(await text('[data-holo-life="a"]'), '6');
    await click('#btn-open-settings');
    await page.locator('#holoca-initial-a').fill('2');
    await click('#btn-apply-settings');
    await click('#btn-start-match');
    await fire('#band-b [onclick*="modHolocaLife"][onclick$=",-1)"]');
    await screenshot('08-holoca');
    await page.keyboard.press('ArrowRight');
    assert.equal(await text('[data-holo-life="b"]'), '6');
    await page.keyboard.press('ArrowLeft');
    assert.equal(await text('[data-holo-life="b"]'), '5');
    for (let index = 0; index < 2; index++) await fire('#band-a [onclick="window.modHolocaLife(\'a\',-1)"]');
    assert.match(await text('#persistent-text'), /プレイヤーBの勝利/);
    await click('#persistent-overlay');
    await fire('#btn-reset-all');

    t.diagnostic('Holoca UI complete');
    await select('xross');
    assert.match(await text('#subtle-settings-info'), /BO3/);
    await select('xross', { format: 'BO5' });
    await click('#btn-open-settings');
    assert.match(await page.locator('[data-match-format="BO5"]').getAttribute('class'), /bg-sky-600/);
    await click('#btn-close-settings');
    assert.equal(await page.locator('[data-leader]').count(), 8);
    for (const side of ['a', 'b']) {
        await click('#band-' + side + ' button[onclick*="openLeaders"]');
        for (const [index, row] of (await page.locator('#leader-fields fieldset').all()).entries()) {
            await row.locator('input[name="name"]').fill(side.toUpperCase() + ' リーダー ' + (index + 1));
            await row.locator('input[name="initialLife"]').fill('20');
            await row.locator('input[name="awakenedLife"]').fill('30');
        }
        if (side === 'a') await screenshot('10-xross-settings');
        await click('#leader-form button[type="submit"]');
    }
    await click('#btn-start-match');
    await page.keyboard.press('ArrowLeft');
    assert.equal(await text('[data-pp="a"]'), 'PP 2/3');
    await page.keyboard.press('ArrowRight');
    assert.equal(await text('[data-pp="a"]'), 'PP 3/3');
    const leader = '[data-leader="a0"]';
    await click(leader + ' button:text("−10")');
    await click(leader + ' button:text("覚醒")');
    assert.equal(await text(leader + ' [data-life]'), '20/30');
    assert.equal(await page.locator(leader + ' button:text("覚醒")').isDisabled(), true);
    for (const card of await page.locator('[data-leader^="b"]').all()) {
        await card.locator('button:text("−10")').click();
        await card.locator('button:text("−10")').click();
    }
    await click('#persistent-overlay');
    await click('#btn-start-match');
    assert.equal(await text(leader + ' [data-life]'), '30/30');
    assert.equal(await page.locator(leader).getAttribute('data-awakened'), 'true');
    assert.equal(await text('[data-pp="a"]'), 'PP 4/4');
    await click('[data-leader="b1"] button:text("−10")');
    await click('[data-leader="b1"] button:text("−10")');
    await screenshot('09-xross-board');
    await fire('#btn-reset-all');
    assert.equal(await text(leader + ' [data-life]'), '20/20');
    assert.equal(await page.locator(leader).getAttribute('data-awakened'), 'false');
    assert.equal(await text('[data-pp="a"]'), 'PP 3/3');
    await click('#btn-start-match');
    await page.evaluate(() => { window.holdEffectDelays = [1000, 1050]; });
    await click('#ex-win-a');
    await click('#ex-win-confirm [value="win"]');
    await page.waitForFunction(() => document.getElementById('banner-text').textContent === 'EX WIN');
    await page.locator('#banner-text').evaluate(label => {
        for (const animation of label.getAnimations()) {
            animation.pause();
            animation.currentTime = 430;
        }
    });
    await screenshot('v032-ex-win');
    await page.evaluate(() => { window.releaseEffect(1000); window.releaseEffect(1050); });
    await page.locator('#persistent-overlay').waitFor();
    assert.match(await text('#persistent-text'), /1-0/);
    await page.locator('#ex-win-a:enabled').waitFor();
    await fire('#btn-reset-all');
    await select('xross', { format: 'BO1', effects: 'normal' });
    await click('#btn-start-match');
    await click('#ex-win-a');
    await click('#ex-win-confirm [value="win"]');
    await page.locator('#persistent-overlay').waitFor();
    await page.locator('#btn-start-match:enabled').waitFor();
    assert.equal(await text('#btn-start-match'), '対戦開始');
    assert.equal(await page.locator('#ex-win-a').isDisabled(), true);
});
