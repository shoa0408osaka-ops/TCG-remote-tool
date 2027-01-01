import assert from 'node:assert/strict';

export async function verifyOnlineRegression(t, a, b, ready) {
    const pages = [a.page, b.page];
    const both = predicate => Promise.all(pages.map(page => page.waitForFunction(predicate)));
    const current = () => b.page.evaluate(() => window.regressionMatch?.state);
    const observe = page => page.evaluate(async () => {
        const { connectRoom } = await import('/room.js');
        const store = await connectRoom(location);
        const id = sessionStorage.getItem('tcg-expansion40-room');
        if (!id) throw Error('Expected an active isolated room');
        window.stopRegressionWatch = store.watchMatch(id, match => {
            if (match) window.regressionMatch = match;
        }, error => { throw error; });
    });
    await Promise.all(pages.map(observe));
    await both(() => window.regressionMatch);
    const wait = (predicate, arg) => b.page.waitForFunction(predicate, arg, { timeout: 10000 });
    const fire = (page, selector) => page.locator(selector).dispatchEvent('click');
    async function waitForActor() {
        // B may see the commit before A receives its own listener update.
        // Sequential actions start once the acting browser has caught up.
        const latest = await b.page.evaluate(() => {
            const { revision, toolVersions } = window.regressionMatch;
            return { revision, toolVersions };
        });
        await a.page.waitForFunction(({ revision, toolVersions }) => {
            const match = window.regressionMatch;
            return match.revision >= revision && Object.entries(toolVersions).every(([title, version]) =>
                (match.toolVersions[title] ?? 0) >= version);
        }, latest);
        await ready(a.page);
    }
    async function command(selector) {
        await waitForActor();
        await fire(a.page, selector);
    }
    async function settings(title, format, mode, duration = 1200) {
        await waitForActor();
        await fire(a.page, '#btn-open-settings');
        await a.page.selectOption('#game-title-select', title);
        await fire(a.page, '[data-match-format="' + format + '"]');
        await fire(a.page, '[data-timer-mode="' + mode + '"]');
        await a.page.locator('#setting-time-min').evaluate((el, value) => { el.value = value; }, Math.floor(duration / 60));
        await a.page.locator('#setting-time-sec').evaluate((el, value) => { el.value = value; }, duration % 60);
        if (mode === 'chess') await a.page.locator('#setting-byoyomi-sec').fill('2');
        await fire(a.page, '#btn-apply-settings');
        await wait(({ title, format, mode, duration }) => {
            const s = window.regressionMatch.state;
            return s.gameTitle === title && s.matchFormat === format && s.timerMode === mode && s.timeLimitSec === duration;
        }, { title, format, mode, duration });
        await ready(a.page);
    }

    // Hold only A's outgoing transaction commit until B has committed the same counter.
    await Promise.all(pages.map(async page => {
        await ready(page);
        await fire(page, '#band-a [onclick*="toggleLpPopover"]');
    }));
    const decrease = '.lp-btn[data-lp-op="sub"][data-lp-val="100"]';
    const commit = /:8089\/.*\/documents:commit(?:\?|$)/;
    let release, arrived;
    const held = new Promise(resolve => { release = resolve; });
    const intercepted = new Promise(resolve => { arrived = resolve; });
    await a.page.route(commit, async route => { arrived(); await held; await route.continue(); }, { times: 1 });
    try {
        const request = a.page.waitForRequest(commit, { timeout: 10000 });
        await fire(a.page, decrease);
        await request;
        await intercepted;
        await fire(b.page, decrease);
        await wait(() => window.regressionMatch.state.tools.yugioh.lpA === 7800);
    } finally {
        release();
    }
    await a.page.waitForFunction(() => {
        const toast = document.querySelector('#toast');
        return toast.classList.contains('opacity-100') && toast.textContent.includes('同時操作');
    });
    await command(decrease);
    await wait(() => window.regressionMatch.state.tools.yugioh.lpA === 7700);
    for (const page of pages) await fire(page, '#lp-popover-close');
    t.diagnostic('T05: same-field conflict displayed and retry applied once');

    const clockSamples = {};
    const readSeconds = (page, selector) => page.locator(selector).evaluate(el => el.textContent
        .trim().split(':').reduce((seconds, value) => seconds * 60 + Number(value), 0));
    for (const mode of ['countup', 'countdown', 'stopwatch', 'chess']) {
        const dual = mode === 'stopwatch' || mode === 'chess';
        await settings('pokeca', 'BO1', mode, 12);
        const button = dual ? '#dual-timer-box' : '#match-timer-btn';
        const previousTurn = (await current()).currentTurn;
        await command('#btn-switch-turn');
        await wait(side => window.regressionMatch.state.currentTurn !== side, previousTurn);
        await command(button);
        await wait(() => !window.regressionMatch.state.timerRunning);
        try {
            await Promise.all(pages.map(page => page.waitForFunction(dual => dual
                ? document.querySelector('#dual-timer-box').getAttribute('aria-pressed') === 'true'
                : document.querySelector('#match-timer-dot').classList.contains('bg-amber-400'), dual,
                { timeout: 10000 })));
        } catch (error) {
            const views = await Promise.all(pages.map(page => page.evaluate(() => ({
                status: document.querySelector('#sync-status-badge').textContent,
                lobby: !document.querySelector('#room-modal').classList.contains('hidden'),
                toast: document.querySelector('#toast').textContent,
                time: window.regressionMatch?.state.timerRunning,
                result: window.regressionMatch?.state.result
            }))));
            throw new Error(mode + ' pause display: ' + JSON.stringify(views), { cause: error });
        }
        const selector = dual ? '#timer-a-text' : '#match-timer-text';
        const [paused, counterpart] = await Promise.all(pages.map(page => page.locator(selector).innerText()));
        assert.equal(paused, counterpart, mode + ' paused clocks diverged');
        await command(button);
        await wait(() => window.regressionMatch.state.timerRunning);
        const [runningA, runningB] = await Promise.all(pages.map(page => readSeconds(page, selector)));
        clockSamples[mode] = Math.max(Math.abs(runningA - runningB),
            Math.abs(paused.split(':').reduce((n, x) => n * 60 + Number(x), 0)
                - counterpart.split(':').reduce((n, x) => n * 60 + Number(x), 0)));
        assert.ok(clockSamples[mode] <= 2, mode + ' exceeded the loopback clock tolerance');

        if (mode === 'countup') {
            await b.page.waitForFunction(selector => document.querySelector(selector).textContent !== '00:00', selector);
        } else {
            const outcome = mode === 'countdown' ? 'timeup' : previousTurn;
            try {
                await b.page.waitForFunction(result => window.regressionMatch.state.result === result, outcome,
                    { timeout: 20000 });
            } catch (error) {
                const s = await current();
                throw new Error(mode + ' timeout not applied: ' + JSON.stringify({
                    result: s.result, expected: outcome, turn: s.currentTurn, running: s.timerRunning,
                    shared: s.timerSharedSec, a: s.timerASec, b: s.timerBSec
                }), { cause: error });
            }
            await both(() => document.querySelector('#persistent-text').textContent.includes('タイムアップ'));
            await command('#btn-start-match');
            await wait(() => window.regressionMatch.state.result === null);
        }
    }
    await settings('pokeca', 'BO1', 'countup');
    t.diagnostic('T06: four online modes, turn, pause, resume, timeout and restart; max sampled delta (s) ' + JSON.stringify(clockSamples));

    for (const [format, wins] of [['BO1', 2], ['BO3', 2], ['BO5', 3]]) {
        await command('#btn-reset-all');
        await wait(() => window.regressionMatch.state.matchWinsA === 0 && window.regressionMatch.state.result === null);
        await settings('loveca', format, 'countup');
        for (let game = 1; game <= wins; game++) {
            const before = (await current()).lastAction?.id ?? null;
            await command('#btn-start-match');
            await wait(id => {
                const state = window.regressionMatch.state;
                return state.lastAction?.type === 'match_start' && state.lastAction.id !== id
                    && state.result === null && state.tools.loveca.noteCountA === 0;
            }, before);
            for (let points = 1; points <= 3; points++) {
                await command('#band-a [onclick*="modLovecaNotes"][onclick$=", 1)"]');
                try {
                    await wait(n => window.regressionMatch.state.tools.loveca.noteCountA === n, points);
                } catch (error) {
                    throw new Error(format + ' game ' + game + ' point ' + points + ': '
                        + await a.page.locator('#toast').textContent(), { cause: error });
                }
            }
            await wait(({ score }) => window.regressionMatch.state.result === 'a'
                && window.regressionMatch.state.matchWinsA === score, { score: format === 'BO1' ? 0 : game });
            await both(() => !document.querySelector('#persistent-overlay').classList.contains('hidden'));
            if (format === 'BO3' && game === 1) {
                await b.page.reload();
                await b.page.locator('#room-modal').waitFor({ state: 'hidden' });
                await observe(b.page);
                await wait(() => window.regressionMatch?.state.matchWinsA === 1
                    && window.regressionMatch.state.result === 'a');
                assert.equal(await b.page.locator('#score-win-a').innerText(), '1');
            }
        }
        if (format !== 'BO1') {
            await command('#btn-start-match');
            await a.page.waitForFunction(() => document.querySelector('#toast').textContent.includes('対戦終了済み'));
            assert.equal((await current()).matchWinsA, wins);
            assert.equal((await current()).result, 'a');
        }
    }
    await command('#btn-reset-all');
    await wait(() => {
        const state = window.regressionMatch.state;
        return state.result === null && state.matchWinsA === 0 && state.matchWinsB === 0
            && state.timerSharedSec === 0 && state.tools.loveca.noteCountA === 0;
    });
    t.diagnostic('T07: BO1/3/5, no duplicate or extra round, reload retains BO3 score, reset clears score, clock and counters');

    const repeat = (length, value) => Array(length).fill(value);
    const titles = [
        ['yugioh', [['modTitleCounter', 5]], { lpA: 8100, lpB: 8100, countersA: repeat(5, 1), countersB: repeat(5, 1) }],
        ['dm', [['modTitleCounter', 3], ['modDmShield'], ['modDmManaMax']],
            { shieldA: 6, shieldB: 6, manaMaxA: 1, manaMaxB: 1, manaAvailA: 1, manaAvailB: 1, countersA: repeat(3, 1), countersB: repeat(3, 1) }],
        ['pokeca', [['modPokecaSide']], { sideA: 7, sideB: 7 }],
        ['digimon', [['modDigimonSec'], ['setDigimonMemory', -2]], { secA: 6, secB: 6, memory: -2 }],
        ['loveca', [['modLovecaNotes'], ['modLovecaHeart', 6], ['modLovecaCyalume']],
            { noteCountA: 1, noteCountB: 1, heartsA: repeat(6, 1), heartsB: repeat(6, 1), cyalumeA: 1, cyalumeB: 1 }],
        ['mtg', [['modMtgLife'], ['modTitleCounter', 5]], { lifeA: 21, lifeB: 21, countersA: repeat(5, 1), countersB: repeat(5, 1) }],
        ['nijisanji', [['toggleNijiSquare', 7, 2]], { litA: repeat(6, 2).concat(0), litB: repeat(6, 2).concat(0) }]
    ];
    for (const [title, counters, expected] of titles) {
        await settings(title, 'BO1', 'countup');
        if (title === 'nijisanji') {
            await command('#btn-open-settings');
            await a.page.selectOption('#niji-mode', '2');
            await fire(a.page, '#btn-apply-settings');
            await wait(() => window.regressionMatch.state.tools.nijisanji.nextMode === 2);
            await command('#btn-start-match');
            await wait(() => Boolean(window.regressionMatch.state.tools.nijisanji.roundId));
        }
        if (title === 'yugioh') {
            for (const side of ['a', 'b']) {
                await command('#band-' + side + ' [onclick*="toggleLpPopover"]');
                await command('.lp-btn[data-lp-op="add"][data-lp-val="100"]');
                await wait(side => window.regressionMatch.state.tools.yugioh['lp' + side.toUpperCase()] === 8100, side);
                await fire(a.page, '#lp-popover-close');
            }
        }
        await waitForActor();
        await a.page.evaluate(actions => {
            // Run the actual counter handlers in one event turn, so one transaction
            // carries all changed slots. BO tests above exercise sequential clicks.
            for (const [action, arg, repetitions = 1] of actions) {
                if (action === 'setDigimonMemory') { window[action](arg); continue; }
                for (const side of ['a', 'b']) {
                    if (arg > 0) {
                        const size = action === 'toggleNijiSquare' ? arg - 1 : arg;
                        for (let i = 0; i < size; i++) {
                            for (let count = 0; count < repetitions; count++) window[action](side, i, 1);
                        }
                    } else window[action](side, arg ?? 1);
                }
            }
        }, counters);
        try {
            await wait(({ title, expected }) => Object.entries(expected).every(([key, value]) =>
                JSON.stringify(window.regressionMatch.state.tools[title][key]) === JSON.stringify(value)), { title, expected });
        } catch (error) {
            const actual = (await current()).tools[title];
            throw new Error(title + ' counters: ' + JSON.stringify(actual) +
                ' / ' + await a.page.locator('#toast').textContent(), { cause: error });
        }
        if (title === 'dm') {
            await waitForActor();
            await a.page.evaluate(() => {
                window.modDmManaAvail('a', -1);
                window.modDmManaAvail('b', -1);
            });
            await wait(() => window.regressionMatch.state.tools.dm.manaAvailA === 0
                && window.regressionMatch.state.tools.dm.manaAvailB === 0);
        }
    }
    const layout = (await current()).tools.nijisanji;
    await b.context.setOffline(true);
    await b.page.waitForFunction(() => document.querySelector('#sync-status-badge').textContent.includes('操作停止'));
    await b.context.setOffline(false);
    await ready(b.page);
    await b.page.reload();
    await b.page.locator('#room-modal').waitFor({ state: 'hidden' });
    await observe(b.page);
    await wait(layout => {
        const board = window.regressionMatch?.state.tools.nijisanji;
        return board?.roundId === layout.roundId && JSON.stringify(board.colorsA) === JSON.stringify(layout.colorsA)
            && JSON.stringify(board.colorsB) === JSON.stringify(layout.colorsB)
            && JSON.stringify(board.litA) === JSON.stringify(layout.litA)
            && JSON.stringify(board.litB) === JSON.stringify(layout.litB);
    }, layout);
    t.diagnostic('Nijisanji secret positions and lights survived offline reconnection and reload');

    // The last lamp ends the game. Exercise each player's final slot in a separate round.
    for (const side of ['a', 'b']) {
        if (side === 'b') {
            const previousId = (await current()).tools.nijisanji.roundId;
            await command('#btn-start-match');
            await wait(id => {
                const state = window.regressionMatch.state;
                return state.result === null && state.tools.nijisanji.roundId !== id
                    && state.tools.nijisanji.litB.every(light => light === 0);
            }, previousId);
        }
        await waitForActor();
        await a.page.evaluate(side => {
            const start = side === 'a' ? 6 : 0;
            for (let i = start; i < 7; i++) {
                window.toggleNijiSquare(side, i);
                window.toggleNijiSquare(side, i);
            }
        }, side);
        await wait(side => window.regressionMatch.state.tools.nijisanji['lit' + side.toUpperCase()].every(light => light === 2), side);
    }
    t.diagnostic('T09: all seven title counter families and both players’ indexed slots persisted online');

    await command('#btn-reset-all');
    await wait(() => window.regressionMatch.state.result === null);
    await settings('yugioh', 'BO1', 'countup');
    for (const [button, text] of [['#btn-roll-dice', 'サイコロ'], ['#btn-flip-coin', 'コイン'], ['#btn-auto-order', '先攻']]) {
        await command(button);
        await Promise.all(pages.map(page => page.waitForFunction(text =>
            !document.querySelector('#animation-overlay').classList.contains('hidden')
            && document.querySelector('#anim-title').textContent.includes(text), text)));
        await a.page.keyboard.press('Escape');
        await b.page.keyboard.press('Escape');
        await both(() => document.querySelector('#animation-overlay').classList.contains('hidden'));
    }
    const first = (await current()).firstPlayer;
    await command('#btn-manual-order');
    await wait(old => window.regressionMatch.state.firstPlayer !== old, first);
    await ready(a.page);
    await a.page.evaluate(() => document.activeElement.blur());
    await a.page.keyboard.press('Space');
    await wait(() => window.regressionMatch.state.tools.yugioh.phaseIndex === 1);
    await ready(a.page);
    await a.page.keyboard.press('Enter');
    await wait(() => window.regressionMatch.state.tools.yugioh.chainCount === 2);
    await ready(a.page);
    await a.page.keyboard.press('Shift');
    await wait(() => window.regressionMatch.state.tools.yugioh.noChainA);
    t.diagnostic('T11: online dice, coin, first-player animation, Space, Enter, Shift and Escape');
}
