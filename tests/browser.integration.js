import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer, request as httpRequest } from 'node:http';
import test from 'node:test';
import { chromium } from 'playwright-core';

test('isolated Chromium local play, authenticated two-seat play, and fake media', { timeout: 90000 }, async t => {
    assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:8089');
    assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, '127.0.0.1:9099');
    const files = new Set(['/index.html', '/room.js', '/clock.js', '/match-state.js', '/media.js', '/online-config.js']);
    const server = createServer(async (request, response) => {
        const path = new URL(request.url, 'http://127.0.0.1').pathname;
        if (files.has(path)) {
            const mime = path.endsWith('.html') ? 'text/html; charset=utf-8' : 'text/javascript';
            response.writeHead(200, { 'Content-Type': mime }).end(await readFile('.' + path));
        } else {
            response.writeHead(404).end();
        }
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(() => server.close());
    const url = 'http://127.0.0.1:' + server.address().port;
    const browser = await chromium.launch({
        executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
        args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream']
    });
    t.after(() => browser.close());
    async function client() {
        const context = await browser.newContext({ permissions: ['camera', 'microphone'] });
        await context.route('**/*', async route => {
            const address = new URL(route.request().url());
            if (address.origin === 'http://127.0.0.1:8089') {
                const original = route.request();
                const data = original.postDataBuffer();
                const headers = await original.allHeaders();
                delete headers['accept-encoding'];
                delete headers['content-length'];
                const response = await new Promise((resolve, reject) => {
                    const outgoing = httpRequest(address, { method: original.method(), headers }, incoming => {
                        const parts = [];
                        incoming.on('data', part => parts.push(part));
                        incoming.on('end', () => resolve({ status: incoming.statusCode,
                            headers: { ...incoming.headers, 'access-control-allow-origin': url },
                            body: Buffer.concat(parts) }));
                        incoming.on('error', reject);
                    });
                    outgoing.setTimeout(20000, () => outgoing.destroy(new Error('emulator HTTP timeout')));
                    outgoing.on('error', reject);
                    outgoing.end(data);
                }).catch(() => null);
                if (!response) return route.abort('timedout').catch(() => {});
                delete response.headers['transfer-encoding'];
                return route.fulfill(response);
            }
            if (address.origin === url || address.origin === 'http://127.0.0.1:9099') {
                return route.continue();
            }
            const module = address.pathname.match(/^\/firebasejs\/11\.6\.1\/(firebase-(?:app|auth|firestore)\.js)$/);
            if (address.origin === 'https://www.gstatic.com' && module) {
                return route.fulfill({ contentType: 'text/javascript', headers: { 'Access-Control-Allow-Origin': '*' },
                    path: 'node_modules/firebase/' + module[1] });
            }
            if (address.hostname === 'cdn.tailwindcss.com') {
                return route.fulfill({ contentType: 'text/javascript',
                    body: "window.tailwind={};const style=document.createElement('style');style.textContent='.hidden{display:none!important}';document.head.append(style);" });
            }
            return route.abort();
        });
        await context.addInitScript(() => {
            window.mediaObservations = { audio: false, video: false, connected: false, captures: [] };
            const replace = RTCRtpSender.prototype.replaceTrack;
            RTCRtpSender.prototype.replaceTrack = async function(track) {
                const kind = track?.kind ?? this.track?.kind;
                if (kind) window.mediaObservations[kind] = Boolean(track);
                return replace.call(this, track);
            };
            const NativePeer = window.RTCPeerConnection;
            window.RTCPeerConnection = class extends NativePeer {
                constructor(...args) {
                    super(...args);
                    this.addEventListener('connectionstatechange', () => {
                        window.mediaObservations.connected = this.connectionState === 'connected';
                    });
                }
            };
            const acquire = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
            navigator.mediaDevices.getUserMedia = async constraints => {
                const stream = await acquire(constraints);
                window.mediaObservations.captures.push(...stream.getTracks());
                return stream;
            };
        });
        const page = await context.newPage();
        const errors = [];
        const traffic = [];
        page.on('pageerror', error => errors.push(error.message));
        page.on('request', request => {
            const address = new URL(request.url());
            if (!['9099', new URL(url).port].includes(address.port)) traffic.push([address.host, address.pathname, 'started']);
        });
        page.on('requestfinished', async request => {
            const address = new URL(request.url());
            if (['8089','9099'].includes(address.port)) {
                traffic.push([address.port, address.pathname, (await request.response())?.status()]);
            }
        });
        page.on('requestfailed', request => {
            const address = new URL(request.url());
            if (['8089','9099'].includes(address.port)) traffic.push([address.port, address.pathname, 'failed']);
        });
        return { page, context, errors, traffic };
    }
    function click(page, selector) {
        return page.locator(selector).click();
    }
    const local = await client();
    await local.page.goto(url + '/index.html');
    await click(local.page, '#btn-local-mode');
    await local.page.locator('#main-stage').waitFor();
    const localPage = local.page;
    async function choose(title, format, timerMode) {
        await click(localPage, '#btn-open-settings');
        await localPage.selectOption('#game-title-select', title);
        await click(localPage, '[data-match-format="' + format + '"]');
        await click(localPage, '[data-timer-mode="' + timerMode + '"]');
        await click(localPage, '#btn-apply-settings');
    }
    const fire = selector => localPage.locator(selector).first().dispatchEvent('click');
    const band = selector => localPage.locator(selector).innerText();
    const switches = ['yugioh', 'dm', 'pokeca', 'digimon', 'loveca', 'mtg', 'nijisanji'];
    const actions = ['toggleLpPopover', 'modDmShield', 'modPokecaSide', 'modDigimonSec',
        'modLovecaNotes', 'modMtgLife', 'toggleNijiSquare'];
    for (let i = 0; i < switches.length; i++) {
        await click(local.page, '#btn-open-settings');
        await local.page.selectOption('#game-title-select', switches[i]);
        await click(local.page, '#btn-apply-settings');
        await local.page.locator('#band-a button[onclick*="' + actions[i] + '"]').first().click();
    }
    await choose('yugioh', 'BO1', 'countup');
    await fire('#band-a [onclick*="toggleLpPopover"]');
    await fire('.lp-btn[data-lp-op="sub"][data-lp-val="100"]');
    assert.match(await band('#band-a'), /7900/);
    await fire('#lp-popover-close');
    assert.equal(await localPage.locator('#phase-strip button').count(), 6);
    await localPage.locator('body').click({ position: { x: 1, y: 1 } });
    await localPage.keyboard.press('Space');
    assert.match(await band('#banner-text'), /スタンバイ/);
    await localPage.keyboard.press('Enter');
    assert.match(await band('#banner-text'), /チェーン/);
    await localPage.keyboard.press('Shift');
    assert.match(await band('#band-a'), /チェーンなし/);

    await choose('dm', 'BO1', 'countup');
    await fire('#band-a [onclick*="modDmShield"]');
    assert.match(await band('#band-a'), /3/);
    assert.ok(await localPage.locator('.glass-shield-breaking').count());
    await fire('#dm-mana-row [onclick*="modDmManaMax"][onclick$=",1)"]');
    assert.match(await band('#dm-mana-row'), /MAXマナ\s*-1\+\s*使用可能\s*-1/);

    await choose('digimon', 'BO1', 'countup');
    await fire('#band-b [onclick="window.setDigimonMemory(-10)"]');
    assert.match(await band('#sub-tool-bar'), /MEM: -10/);

    await choose('loveca', 'BO3', 'countdown');
    assert.equal(await localPage.locator('#phase-strip button').count(), 4);
    await fire('#sub-tool-bar [onclick*="modLovecaHeart"]');
    await fire('#sub-tool-bar [onclick*="modLovecaCyalume"]');
    assert.match(await band('#sub-tool-bar'), /必要♥/);
    for (let i = 0; i < 3; i++) await fire('#band-a [onclick*="modLovecaNotes"][onclick$=", 1)"]');
    assert.match(await band('#persistent-text'), /1-0/);
    await fire('#persistent-overlay');
    await fire('#btn-reset-all');

    await choose('mtg', 'BO5', 'stopwatch');
    assert.equal(await localPage.locator('#phase-strip button').count(), 7);
    assert.equal(await localPage.locator('#dual-timer-box').isVisible(), true);
    await fire('#dual-timer-box');
    assert.equal(await localPage.locator('#dual-timer-box').getAttribute('aria-pressed'), 'true');
    await fire('#dual-timer-box');
    assert.equal(await localPage.locator('#dual-timer-box').getAttribute('aria-pressed'), 'false');
    for (let i = 0; i < 20; i++) await fire('#band-a [onclick*="modMtgLife"]');
    assert.match(await band('#persistent-text'), /0-1/);
    await fire('#persistent-overlay');
    await fire('#btn-reset-all');

    await choose('nijisanji', 'BO1', 'chess');
    assert.equal(await localPage.locator('#phase-strip button').count(), 5);
    assert.equal(await localPage.locator('#band-a .niji-square').count(), 7);
    await fire('#btn-roll-dice');
    await localPage.waitForFunction(() => document.querySelector('#anim-title').textContent.includes('サイコロ'));
    await localPage.keyboard.press('Escape');
    await fire('#btn-flip-coin');
    await localPage.waitForFunction(() => document.querySelector('#anim-title').textContent.includes('コイン'));
    await localPage.keyboard.press('Escape');
    await local.page.locator('#self-name-input').fill('<b>guest</b>');
    assert.equal(await local.page.locator('#band-a b').count(), 0);
    assert.match(await local.page.locator('#band-a').innerText(), /<b>guest<\/b>/);
    await local.page.keyboard.press('Escape');
    assert.deepEqual(local.errors, []);

    t.diagnostic('Local mode, seven title controls, clocks, shortcuts and overlays passed');
    const [a, b, c] = await Promise.all([client(), client(), client()]);
    const start = url + '/index.html?emulator=1';
    await Promise.all([a.page.goto(start), b.page.goto(start), c.page.goto(start)]);
    await a.page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: url });
    await click(a.page, '#btn-create-room');
    try {
        await a.page.locator('#room-modal').waitFor({ state: 'hidden', timeout: 26000 });
    } catch (error) {
        throw new Error('Create failed: ' + await a.page.locator('#modal-status').innerText()
            + ' / ' + a.errors.join(', ') + ' / ' + JSON.stringify(a.traffic), { cause: error });
    }
    await click(a.page, '#btn-copy-room');
    const code = await a.page.evaluate(() => navigator.clipboard.readText());
    assert.match(code, /^[0-9a-f]{32}\.[0-9a-f]{32}$/);
    await b.page.locator('#join-room-input').fill(code);
    await click(b.page, '#btn-join-room');
    await b.page.locator('#room-modal').waitFor({ state: 'hidden' });
    await c.page.locator('#join-room-input').fill(code);
    await click(c.page, '#btn-join-room');
    await c.page.waitForFunction(() => document.querySelector('#modal-status').textContent.includes('参加できません'));
    await Promise.all([a.page, b.page].map(page => page.waitForFunction(() => window.mediaObservations.connected)));
    await click(a.page, '#btn-cam-self');
    await a.page.waitForFunction(() => window.mediaObservations.video);
    assert.equal(await a.page.evaluate(() => window.mediaObservations.audio), false);
    await click(a.page, '#btn-mic-self');
    await a.page.waitForFunction(() => window.mediaObservations.audio);
    await click(a.page, '#btn-mic-self');
    await a.page.waitForFunction(() => !window.mediaObservations.audio);
    await b.page.waitForFunction(() => document.querySelector('#opponent-video-main').srcObject !== null);
    await click(a.page, '#btn-cam-self');
    await a.page.waitForFunction(() => !window.mediaObservations.video);
    await click(a.page, '#btn-cam-self');
    await a.page.waitForFunction(() => window.mediaObservations.video);
    assert.equal(await a.page.evaluate(() => window.mediaObservations.audio), false);

    await a.page.locator('#self-name-input').fill('<b>host</b>');
    await b.page.waitForFunction(() => document.querySelector('#band-a').innerText.includes('<b>host</b>'));
    assert.equal(await b.page.locator('#band-a b').count(), 0);
    await b.page.reload();
    await b.page.locator('#room-modal').waitFor({ state: 'hidden' });
    await Promise.all([a.page, b.page].map(page => page.waitForFunction(() => window.mediaObservations.connected)));
    await a.page.waitForFunction(() => window.mediaObservations.captures.every(track => track.readyState === 'ended'));
    await click(b.page, '#btn-leave-room');
    await a.page.locator('#room-modal').waitFor({ state: 'visible' });
    assert.deepEqual([...a.errors, ...b.errors, ...c.errors], []);
});
