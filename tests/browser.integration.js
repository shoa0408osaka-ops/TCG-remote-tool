import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import test from 'node:test';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, Timestamp } from 'firebase/firestore';
import { trialRules } from '../scripts/remote-trial.mjs';
import { DEMO_PROJECT } from '../room.js';
import { chromium } from 'playwright-core';
import { verifyV032Online } from './v032-online.js';
import { verifyV031Online } from './v031-online.js';
import { verifyOnlineRegression } from './online-regression.js';

test('isolated Chromium local play, authenticated two-seat play, and fake media', { timeout: 660000 }, async t => {
    assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:8089');
    assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, '127.0.0.1:9099');
    const files = new Set(['/index.html', '/app.css', '/room.js', '/clock.js', '/match-state.js', '/media.js', '/online-config.js', '/assets/idol_jackpot_3s.mp3']);
    const server = createServer(async (request, response) => {
        const path = new URL(request.url, 'http://127.0.0.1').pathname;
        if (files.has(path)) {
            const mime = path.endsWith('.html') ? 'text/html; charset=utf-8'
                : path.endsWith('.css') ? 'text/css; charset=utf-8'
                : path.endsWith('.mp3') ? 'audio/mpeg' : 'text/javascript';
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
        // Intercept only external assets. Auth and Firestore use direct loopback,
        // including WebChannel streaming responses and CORS preflights.
        await context.route('https://www.gstatic.com/firebasejs/**', route => {
            const module = new URL(route.request().url()).pathname.match(
                /^\/firebasejs\/11\.6\.1\/(firebase-(?:app|auth|firestore)\.js)$/);
            return module ? route.fulfill({ contentType: 'text/javascript',
                headers: { 'Access-Control-Allow-Origin': '*' }, path: 'node_modules/firebase/' + module[1] })
                : route.abort();
        });
        await context.route(url + '/room.js', async route => {
            const roomModule = await readFile('room.js', 'utf8');
            // Keep the real Firebase transactions and rules. Delay only delivery
            // of confirmed match snapshots to the acting page, and reverse map keys.
            const fixture = `
                function reverseMaps(value) {
                    if (Array.isArray(value)) return value.map(reverseMaps);
                    if (!value || typeof value !== 'object') return value;
                    return Object.fromEntries(Object.entries(value).reverse()
                        .map(([key, item]) => [key, reverseMaps(item)]));
                }
                export async function connectRoom(location) {
                    const store = await connectRoomImpl(location);
                    return {
                        ...store,
                        watchMatch(id, next, error) {
                            let subscribed = true;
                            const stop = store.watchMatch(id, data => {
                                if (data && window.heldMatchSnapshots) {
                                    window.heldMatchSnapshots.push(() => { if (subscribed) next(data); });
                                } else next(data);
                            }, error);
                            return () => { subscribed = false; stop(); };
                        },
                        update(id, before, proposed) {
                            if (['deckA', 'deckB'].some(field => before.state[field] !== proposed[field])) {
                                window.deckWriteAttempts = (window.deckWriteAttempts || 0) + 1;
                                if (window.failDeckWrite) {
                                    window.failDeckWrite = false;
                                    return Promise.reject(new Error('Fixture: deck write unavailable'));
                                }
                            }
                            if (window.heldMatchSnapshots) {
                                before = { ...before, state: reverseMaps(before.state) };
                                proposed = reverseMaps(proposed);
                            }
                            return store.update(id, before, proposed);
                        }
                    };
                }`;
            const source = roomModule.replace('export async function connectRoom(', 'async function connectRoomImpl(');
            await route.fulfill({ contentType: 'text/javascript', body: source + fixture });
        });
        await context.route(url + '/media.js', async route => {
            const source = (await readFile('media.js', 'utf8'))
                .replace('export function createMediaLink(', 'function nativeMediaLink(');
            await route.fulfill({ contentType: 'text/javascript', body: source + `
                export function createMediaLink(options) {
                    const fixture = window.testMediaTransport;
                    if (!fixture) return nativeMediaLink(options);
                    fixture.connect = () => {
                        fixture.verified = true;
                        options.onStatus('映像・音声接続済み');
                    };
                    fixture.disconnect = () => {
                        fixture.verified = false;
                        fixture.tracks = [];
                        options.onStop();
                        options.onStatus('映像・音声が切断されました。再接続してください');
                    };
                    options.onStatus('相手を確認中');
                    return {
                        get verified() { return fixture.verified; },
                        stop: fixture.disconnect,
                        async send(stream) {
                            if (!fixture.verified) throw new Error('Unverified media transport used');
                            fixture.tracks = stream.getTracks().map(track => track.kind);
                        }
                    };
                }` });
        });
        await context.route('https://cdn.tailwindcss.com/**', route => route.abort());
        await context.route('https://fonts.googleapis.com/**', route => route.abort());
        await context.route('https://fonts.gstatic.com/**', route => route.abort());
        await context.addInitScript(() => {
            const wallClock = Date.now;
            Date.now = () => wallClock() + (window.clockOffsetForTest ?? 0);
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
                if (window.captureErrorForTest) throw new DOMException('fixture', window.captureErrorForTest);
                const stream = await acquire(constraints);
                window.mediaObservations.captures.push(...stream.getTracks());
                if (constraints.video && window.holdCameraForTest) {
                    await new Promise(resolve => { window.releaseCameraForTest = resolve; });
                }
                return stream;
            };
        });
        const page = await context.newPage();
        const errors = [];
        const traffic = [];
        page.on('pageerror', error => errors.push(error.message));
        page.on('request', request => {
            const address = new URL(request.url());
            if (['9099', '8089'].includes(address.port)) traffic.push([address.host, address.pathname, 'started']);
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
    const focused032 = process.env.TCG_BROWSER_CASE === '032';
    if (!focused032) {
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
            const control = local.page.locator('#band-a button[onclick*="' + actions[i] + '"]').first();
            if (switches[i] === 'nijisanji') assert.equal(await control.isDisabled(), true);
            else await control.click();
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
        assert.match(await band('#dm-mana-row'), /MAXマナ\s*-\s*1\s*\+\s*使用可能\s*-\s*1/);

        await choose('digimon', 'BO1', 'countup');
        await fire('#band-b [onclick="window.setDigimonMemory(-10)"]');
        assert.match(await band('#sub-tool-bar'), /MEM: -10/);

        await choose('loveca', 'BO3', 'countdown');
        assert.equal(await localPage.locator('#phase-strip button').count(), 4);
        await fire('#sub-tool-bar [onclick*="modLovecaHeart"]');
        await fire('#sub-tool-bar [onclick*="modLovecaCyalume"]');
        assert.match(await band('#sub-tool-bar'), /所持♡/);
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
        await click(local.page, '#btn-start-match');
        await localPage.locator('#band-a .niji-square').first().click();
        assert.equal(await localPage.locator('#band-a .niji-square').first().getAttribute('data-light'), '1');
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
        for (const name of ['NotAllowedError', 'NotFoundError']) {
            await localPage.evaluate(name => { window.captureErrorForTest = name; }, name);
            await click(localPage, '#btn-cam-self');
            await localPage.waitForFunction(() => ['拒否','接続されていません'].some(text => document.querySelector('#toast').textContent.includes(text)));
            assert.equal(await localPage.locator('#video-self').evaluate(video => video.srcObject), null);
        }
        await localPage.evaluate(() => { window.captureErrorForTest = null; });
        await click(localPage, '#btn-cam-self');
        await localPage.waitForFunction(() => window.mediaObservations.captures.some(track => track.readyState === 'live'));
        await localPage.evaluate(() => window.mediaObservations.captures.find(track => track.kind === 'video')
            .dispatchEvent(new Event('ended')));
        await localPage.waitForFunction(() => window.mediaObservations.captures.every(track => track.readyState === 'ended'));
        await click(localPage, '#btn-cam-self');
        await localPage.waitForFunction(() => window.mediaObservations.captures.some(track => track.readyState === 'live'));
        assert.equal(await localPage.locator('#video-self').evaluate(video => video.srcObject.getAudioTracks().length), 0);
        await localPage.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
        await localPage.waitForFunction(() => window.mediaObservations.captures.every(track => track.readyState === 'ended'));
        await localPage.close();
        assert.deepEqual(local.errors, []);

        t.diagnostic('Local mode, seven title controls, clocks, shortcuts and overlays passed');
    }
    const [a, b, c] = await Promise.all([client(), client(), client()]);
    const start = url + '/index.html?emulator=1';
    await Promise.all([a.page.goto(start), b.page.goto(start), c.page.goto(start)]);
    const trial = process.env.TCG_TEST_TRIAL === '1';
    const env = await initializeTestEnvironment({
        projectId: DEMO_PROJECT,
        firestore: { host: '127.0.0.1', port: 8089,
            rules: trial ? await trialRules() : await readFile('firestore.rules', 'utf8') }
    });
    t.after(() => env.cleanup());
    const allowedUids = await Promise.all([a, b].map(({ page }) => page.evaluate(async () => {
        const { connectRoom } = await import('/room.js');
        return (await connectRoom(window.location)).uid;
    })));
    const gateState = trial
        ? { enabled: true, closesAt: Timestamp.fromMillis(Date.now() + 30 * 60_000), allowedUids }
        : { enabled: true, allowedUids };
    const setGate = data => env.withSecurityRulesDisabled(context =>
        setDoc(doc(context.firestore(), ...(trial ? ['remoteTrial', 'window'] : ['friendAccess', 'current'])), data));
    await setGate(gateState);
    await click(c.page, '#btn-friend-uid');
    await c.page.locator('#friend-uid').waitFor({ state: 'visible' });
    assert.match(await c.page.locator('#friend-uid').inputValue(), /^[A-Za-z0-9_-]+$/);
    assert.ok(!allowedUids.includes(await c.page.locator('#friend-uid').inputValue()));
    t.diagnostic(trial ? 'Trial time gate initialized' : 'Permanent friends gate initialized');
    await a.page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: url });
    // Diagnose the browser front half before starting a room write. Only fixed
    // emulator URLs and aggregate status are reported.
    const stages = await a.page.evaluate(async () => {
        const { connectRoom } = await import('/room.js');
        const store = await connectRoom(window.location);
        let firestoreHttp;
        try {
            const response = await fetch(
                'http://127.0.0.1:8089/v1/projects/demo-tcg-recovery/databases/(default)/documents/expansion32Rooms',
                { signal: AbortSignal.timeout(4000) });
            firestoreHttp = response.status;
        } catch (error) {
            firestoreHttp = error.name;
        }
        return { sdkLoaded: true, anonymousSignedIn: Boolean(store.uid), firestoreHttp };
    });
    t.diagnostic('Browser before create ' + JSON.stringify(stages));
    assert.equal(stages.anonymousSignedIn, true);
    await click(a.page, '#btn-create-room');
    try {
        await a.page.locator('#room-modal').waitFor({ state: 'hidden', timeout: 26000 });
    } catch (error) {
        throw new Error('Create failed: ' + await a.page.locator('#modal-status').innerText()
            + ' / ' + a.errors.join(', ') + ' / ' + JSON.stringify(a.traffic), { cause: error });
    }
    await click(a.page, '#btn-cam-self');
    await a.page.waitForFunction(() => document.querySelector('#video-self').srcObject !== null);
    assert.deepEqual(await a.page.evaluate(() => [window.mediaObservations.video, window.mediaObservations.audio]), [false, false]);
    assert.equal(await a.page.locator('#btn-send-video').isDisabled(), true);
    await click(a.page, '#btn-cam-self');
    await click(a.page, '#btn-copy-room');
    const code = await a.page.evaluate(() => navigator.clipboard.readText());
    assert.match(code, /^[0-9]{4}$/);
    await b.page.locator('#join-room-input').fill(code);
    await click(b.page, '#btn-join-room');
    await b.page.locator('#room-modal').waitFor({ state: 'hidden' });
    await c.page.locator('#join-room-input').fill(code);
    await click(c.page, '#btn-join-room');
    await c.page.waitForFunction(() => document.querySelector('#modal-status').textContent.includes('参加できません'));
    t.diagnostic('Direct browser online: room committed, invite issued, two participants subscribed and third denied');
    const ready = page => page.waitForFunction(() =>
        document.querySelector('#sync-status-badge').textContent.includes('同期済み'));
    await Promise.all([ready(a.page), ready(b.page)]);
    if (focused032) {
        for (const { page } of [a, b]) {
            const observe = () => {
                window.jackpotPlayback = [];
                const NativeAudio = window.Audio;
                window.Audio = function (...args) {
                    const element = new NativeAudio(...args);
                    // The app's Audio object is detached, so observe its own native events.
                    for (const event of ['playing', 'ended', 'error']) {
                        element.addEventListener(event, () => {
                            if (element.src.endsWith('/assets/idol_jackpot_3s.mp3')) {
                                window.jackpotPlayback.push({ event, volume: element.volume, time: element.currentTime });
                            }
                        });
                    }
                    return element;
                };
            };
            await page.addInitScript(observe);
            await page.reload();
            await page.locator('#room-modal').waitFor({ state: 'hidden' });
            await ready(page);
        }
        await verifyV032Online(t, a, b, ready);
        await a.page.locator('#self-name-input').fill('<b>host</b>');
        await b.page.waitForFunction(() => document.querySelector('#band-a').textContent.includes('<b>host</b>'));
    } else {
        await a.page.locator('#self-name-input').fill('<b>host</b>');
        await b.page.waitForFunction(() => document.querySelector('#band-a').innerText.includes('<b>host</b>'));
        assert.equal(await b.page.locator('#band-a b').count(), 0);
        await Promise.all([ready(a.page), ready(b.page)]);
        await Promise.all([
            click(a.page, '#band-a [onclick*="toggleLpPopover"]'),
            click(b.page, '#band-b [onclick*="toggleLpPopover"]')
        ]);
        const subtract = '.lp-btn[data-lp-op="sub"][data-lp-val="100"]';
        await Promise.all([click(a.page, subtract), click(b.page, subtract)]);
        const syncedCounters = page => page.waitForFunction(() => ['#band-a', '#band-b'].every(selector =>
            document.querySelector(selector).innerText.includes('7900')));
        await Promise.all([syncedCounters(a.page), syncedCounters(b.page)]);
        await b.context.setOffline(true);
        await b.page.waitForFunction(() => document.querySelector('#sync-status-badge').textContent.includes('操作停止'));
        const reconnectStart = performance.now();
        await b.context.setOffline(false);
        await ready(b.page);
        await syncedCounters(b.page);
        const reconnectMs = Math.round(performance.now() - reconnectStart);
        t.diagnostic('Loopback restoration from network re-enable to ready and current counters: ' + reconnectMs + ' ms');
        await b.page.reload();
        await b.page.locator('#room-modal').waitFor({ state: 'hidden' });
        await syncedCounters(b.page);
        const readClock = async page => (await page.locator('#match-timer-text').textContent())
            .split(':').reduce((total, part) => 60 * total + Number(part), 0);
        const [clockA, clockB] = await Promise.all([readClock(a.page), readClock(b.page)]);
        assert.ok(Math.abs(clockA - clockB) <= 2, 'Same-machine browser clock exceeds tolerance');
        t.diagnostic('Direct browser online: simultaneous LP changes, reconnect and reload converged; clock difference '
            + Math.abs(clockA - clockB) + ' s');

        async function withDelayedSnapshots(page, operation) {
            await page.evaluate(() => { window.heldMatchSnapshots = []; });
            try {
                await operation();
                await page.waitForFunction(() => window.heldMatchSnapshots.length > 0);
            } finally {
                await page.evaluate(() => {
                    const held = window.heldMatchSnapshots;
                    window.heldMatchSnapshots = null;
                    for (const deliver of held) deliver();
                });
            }
        }
        async function setFormat(page, format) {
            await click(page, '#btn-open-settings');
            await click(page, '[data-match-format="' + format + '"]');
            await click(page, '#btn-apply-settings');
            await ready(page);
        }
        async function changeLp(page, side, direction, expected) {
            await click(page, '#band-' + side + ' [onclick*="toggleLpPopover"]');
            await click(page, '.lp-btn[data-lp-op="' + direction + '"][data-lp-val="100"]');
            await page.waitForFunction(({ side, expected }) =>
                document.querySelector('#band-' + side).innerText.includes(expected), { side, expected });
            await ready(page);
            await page.locator('#lp-popover-close').dispatchEvent('click');
        }
        // Confirm the deck input with an unrelated counter commit still in flight.
        await click(a.page, '#band-a [onclick*="toggleLpPopover"]');
        const deckInput = a.page.locator('#self-deck-input');
        await deckInput.fill('送信待ちのデッキ');
        const commitPath = /:8089\/.*\/documents:commit(?:\?|$)/;
        let finishFirstCommit, commitArrived;
        const heldCommit = new Promise(resolve => { finishFirstCommit = resolve; });
        const inFlight = new Promise(resolve => { commitArrived = resolve; });
        await a.page.route(commitPath, async route => {
            commitArrived();
            await heldCommit;
            await route.continue();
        }, { times: 1 });
        try {
            await a.page.locator(subtract).dispatchEvent('click');
            await inFlight;
            await deckInput.press('Tab');
            assert.equal(await a.page.evaluate(() => Object.values(localStorage).includes('送信待ちのデッキ')), true);
            assert.equal(await b.page.locator('#deck-caption-a').textContent().then(value => value.includes('送信待ちのデッキ')), false);
        } finally {
            finishFirstCommit();
        }
        await b.page.waitForFunction(() => document.querySelector('#deck-caption-a').textContent.includes('送信待ちのデッキ'),
            null, { timeout: 12000 });
        await ready(a.page);
        await changeLp(a.page, 'a', 'add', '7900');
        assert.equal(await a.page.evaluate(() => window.deckWriteAttempts), 1);
        await deckInput.press('Enter');
        assert.equal(await a.page.evaluate(() => window.deckWriteAttempts), 1);
        await a.page.evaluate(() => { window.failDeckWrite = true; });
        await deckInput.fill('再送したデッキ');
        await deckInput.press('Enter');
        await a.page.waitForFunction(() => document.querySelector('#toast').textContent.includes('Enterを押して再送'));
        assert.equal(await deckInput.inputValue(), '再送したデッキ');
        assert.match(await b.page.locator('#deck-caption-a').textContent(), /送信待ちのデッキ/);
        await ready(a.page);
        await deckInput.press('Enter');
        await b.page.waitForFunction(() => document.querySelector('#deck-caption-a').textContent.includes('再送したデッキ'));
        assert.equal(await a.page.evaluate(() => window.deckWriteAttempts), 3);
        t.diagnostic('A deck confirmation during another write reached B once; a simulated failure required explicit retry');

        await withDelayedSnapshots(a.page, async () => {
            const endpoint = /:8089\/.*\/documents:commit(?:\?|$)/;
            let release, arrived;
            const held = new Promise(resolve => { release = resolve; });
            const request = new Promise(resolve => { arrived = resolve; });
            await a.page.route(endpoint, async route => { arrived(); await held; await route.continue(); }, { times: 1 });
            const commit = a.page.waitForRequest(endpoint, { timeout: 10000 });
            const write = changeLp(a.page, 'a', 'sub', '7800');
            try {
                await commit;
                await request;
                await a.page.waitForFunction(() => document.querySelector('#sync-status-badge').textContent.includes('同期中'));
                await a.page.locator(subtract).dispatchEvent('click');
            } finally {
                release();
            }
            await write;
            await changeLp(a.page, 'a', 'add', '7900');
            await setFormat(a.page, 'BO3');
            await a.page.locator('#match-score-window').waitFor({ state: 'visible' });
            await setFormat(a.page, 'BO1');
            await a.page.locator('#match-score-window').waitFor({ state: 'hidden' });
            await changeLp(a.page, 'a', 'sub', '7800');
            await changeLp(a.page, 'a', 'sub', '7700');
            await changeLp(a.page, 'a', 'add', '7800');
            await changeLp(a.page, 'a', 'add', '7900');
        });
        await syncedCounters(b.page);
        await ready(b.page);
        await withDelayedSnapshots(b.page, async () => {
            await changeLp(b.page, 'b', 'sub', '7800');
            await changeLp(b.page, 'b', 'sub', '7700');
            await changeLp(b.page, 'b', 'add', '7800');
            await changeLp(b.page, 'b', 'add', '7900');
        });
        await syncedCounters(a.page);
        await changeLp(a.page, 'a', 'sub', '7800');
        await b.page.waitForFunction(() => document.querySelector('#band-a').innerText.includes('7800'));
        await changeLp(b.page, 'b', 'sub', '7800');
        await a.page.waitForFunction(() => document.querySelector('#band-b').innerText.includes('7800'));
        await changeLp(a.page, 'a', 'add', '7900');
        await b.page.waitForFunction(() => document.querySelector('#band-a').innerText.includes('7900'));
        await changeLp(b.page, 'b', 'add', '7900');
        await Promise.all([syncedCounters(a.page), syncedCounters(b.page)]);
        t.diagnostic('A-only, B-only and alternating UI actions passed with reordered maps and delayed listener delivery');

        await b.page.evaluate(() => { window.clockOffsetForTest = 4000; });
        await b.page.waitForTimeout(1100);
        const skewed = await Promise.all([readClock(a.page), readClock(b.page)]);
        t.diagnostic('Injected B wall-clock offset +4 s, count-up shown difference ' + Math.abs(skewed[0] - skewed[1]) + ' s');
        await b.page.evaluate(() => { window.clockOffsetForTest = 0; });
        assert.equal(await a.page.locator('#action-log li').filter({ hasText: '友人が入室しました' }).count(), 1);
        assert.equal(await a.page.evaluate(() => Object.values(localStorage).includes('<b>host</b>')), true);
        await verifyOnlineRegression(t, a, b, ready);
        await Promise.all([a, b].map(({ page }) => page.evaluate(() => window.stopRegressionWatch())));
        if (!trial) {
            for (const { page } of [a, b]) {
                if (await page.locator('#persistent-overlay').isVisible()) await page.locator('#persistent-overlay').click();
            }
            await click(a.page, '#btn-reset-all');
            await Promise.all([ready(a.page), ready(b.page)]);
            await verifyV031Online(t, a, b, ready);
        }

    }

    await t.test('authenticated fake audio/video', { skip: process.env.TCG_TEST_MEDIA !== '1' }, async () => {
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

        await b.page.reload();
        await b.page.locator('#room-modal').waitFor({ state: 'hidden' });
        await Promise.all([a.page, b.page].map(page => page.waitForFunction(() => window.mediaObservations.connected)));
        await a.page.waitForFunction(() => !window.mediaObservations.audio && !window.mediaObservations.video);
    });
    await click(b.page, '#btn-leave-room');
    await a.page.locator('#room-modal').waitFor({ state: 'visible' });
    await b.page.locator('#room-modal').waitFor({ state: 'visible' });
    assert.ok(await a.page.locator('#ended-log li').count());

    await click(b.page, '#btn-create-room');
    await b.page.locator('#room-modal').waitFor({ state: 'hidden' });
    const nextCode = await b.page.locator('#room-id-display').innerText();
    await a.page.locator('#join-room-input').fill(nextCode);
    await click(a.page, '#btn-join-room');
    await a.page.locator('#room-modal').waitFor({ state: 'hidden' });
    await b.page.waitForFunction(() => document.querySelector('#band-b').textContent.includes('<b>host</b>'));
    assert.equal(await b.page.locator('#band-b b').count(), 0);
    await a.page.reload();
    await a.page.locator('#room-modal').waitFor({ state: 'hidden' });
    await a.page.waitForFunction(() => document.querySelector('#self-name-input').value === '<b>host</b>');

    await a.page.evaluate(() => { window.testMediaTransport = { verified: false, tracks: [] }; });
    await click(a.page, '#btn-reconnect-media');
    await click(a.page, '#btn-cam-self');
    await a.page.waitForFunction(() => document.querySelector('#video-self').srcObject !== null);
    await a.page.evaluate(() => window.testMediaTransport.connect());
    assert.deepEqual(await a.page.evaluate(() => window.testMediaTransport.tracks), []);
    await click(a.page, '#btn-send-video');
    await a.page.waitForFunction(() => window.testMediaTransport.tracks.includes('video'));
    await click(a.page, '#btn-mic-self');
    await a.page.waitForFunction(() => window.testMediaTransport.tracks.includes('audio'));
    await a.page.evaluate(() => window.testMediaTransport.disconnect());
    await click(a.page, '#btn-reconnect-media');
    await a.page.evaluate(() => window.testMediaTransport.connect());
    assert.deepEqual(await a.page.evaluate(() => window.testMediaTransport.tracks), []);
    assert.ok(await a.page.evaluate(() => document.querySelector('#video-self').srcObject !== null));

    await click(a.page, '#btn-cam-self');
    await a.page.evaluate(() => { window.holdCameraForTest = true; });
    await click(a.page, '#btn-cam-self');
    await a.page.waitForFunction(() => typeof window.releaseCameraForTest === 'function');
    await a.page.evaluate(() => {
        // Reconnect without creating a new link object, as on a peer-session replacement.
        window.testMediaTransport.disconnect();
        window.testMediaTransport.connect();
        window.holdCameraForTest = false;
        window.releaseCameraForTest();
    });
    await a.page.waitForFunction(() => document.querySelector('#video-self').srcObject !== null);
    assert.deepEqual(await a.page.evaluate(() => window.testMediaTransport.tracks), []);
    assert.equal(await a.page.locator('#btn-send-video').innerText(), '映像を送信');
    await click(a.page, '#btn-send-video');
    await a.page.waitForFunction(() => window.testMediaTransport.tracks.includes('video'));
    await click(a.page, '#btn-cam-self');
    await click(a.page, '#btn-cam-self');
    t.diagnostic('Delayed camera preview survived same-link reconnection without sending; a new explicit action sent video');
    await a.page.waitForFunction(() => window.testMediaTransport.tracks.includes('video'));
    if (!trial) {
        let pendingResult;
        if (focused032) {
            await ready(b.page);
            await click(b.page, '#btn-open-settings');
            await b.page.selectOption('#game-title-select', 'nijisanji');
            await click(b.page, '[data-match-format="BO3"]');
            await b.page.selectOption('#effect-mode', 'deluxe');
            await click(b.page, '#btn-apply-settings');
            await ready(b.page);
            await click(b.page, '#btn-start-match');
            await b.page.locator('#ex-win-a:enabled').click();
            await click(b.page, '#ex-win-confirm [value="win"]');
            await b.page.locator('#deluxe-scene.niji-win').waitFor();
            const room = await b.page.evaluate(() => sessionStorage.getItem('tcg-expansion32-room'));
            pendingResult = async () => {
                let result;
                await env.withSecurityRulesDisabled(async context => {
                    result = (await getDoc(doc(context.firestore(), 'expansion32Rooms', room, 'match', 'current'))).data();
                });
                return result;
            };
            assert.equal((await pendingResult()).state.exResult, true);
        }
        await setGate({ ...gateState, enabled: false });
        await a.page.locator('#room-modal').waitFor({ state: 'visible', timeout: 43000 });
        assert.ok(await a.page.evaluate(() => window.mediaObservations.captures.every(track => track.readyState === 'ended')));
        await b.page.locator('#room-modal').waitFor({ state: 'visible', timeout: 43000 });
        if (pendingResult) {
            const { state } = await pendingResult();
            assert.equal(state.exResult, true);
            assert.equal(state.matchWinsA, 1);
            assert.equal(state.lastAction.type, 'ex_win');
            t.diagnostic('Stopping service during EX WIN preserved the completed result and prevented a next game');
        }
        await setGate(gateState);
    }
    if (trial) await click(b.page, '#btn-leave-room');
    else await b.page.locator('#room-modal').waitFor({ state: 'visible', timeout: 43000 });
    await a.page.locator('#room-modal').waitFor({ state: 'visible' });
    t.diagnostic('Name restored when role changed and reloaded; explicit media send, resumption and stop verified using a mock transport');
    if (!trial) {
        await click(a.page, '#btn-create-room');
        await a.page.locator('#room-modal').waitFor({ state: 'hidden' });
        await ready(a.page);
        await setGate({ ...gateState, enabled: false });
        await a.page.locator('#room-modal').waitFor({ state: 'visible', timeout: 43000 });
        assert.match(await a.page.locator('#modal-status').innerText(), /終了|拒否/);
        t.diagnostic('Active page left the match on loss of service access');
    }
    assert.deepEqual([...a.errors, ...b.errors, ...c.errors], []);
});
