import assert from 'node:assert/strict';

export async function verifyV040Release(t, which, a, b, ready) {
    const pages = [a.page, b.page];
    const sync = () => Promise.all(pages.map(ready));
    // Wait for the expected field on both clients, not just the writer's sync badge.
    async function check(expectations) {
        try {
            await Promise.all(pages.map(page => page.waitForFunction(expectations =>
                Object.entries(expectations).every(([selector, expected]) => {
                    const element = document.querySelector(selector);
                    const value = element?.matches('select,input') ? element.value : element?.textContent;
                    return value?.replace(/\s/g, '') === expected;
                }), expectations, { timeout: 12000 })));
            await sync();
        } catch (error) {
            const observed = await Promise.all(pages.map(page => page.evaluate(selectors => ({
                actual: Object.fromEntries(selectors.map(selector => {
                    const element = document.querySelector(selector);
                    return [selector, element?.matches('select,input') ? element.value : element?.textContent];
                })),
                sync: document.querySelector('#sync-status-badge')?.textContent,
                toast: document.querySelector('#toast')?.textContent
            }), Object.keys(expectations))));
            throw new Error(`Expected ${JSON.stringify(expectations)}. Browsers ${JSON.stringify(observed)}`, { cause: error });
        }
    }
    const click = async (page, selector) => {
        await sync();
        await page.locator(selector).click();
    };
    const resource = (field, side, delta, index = -1) =>
        `button[onclick="window.changeResource('${field}', '${side}', ${delta}, ${index})"]`;
    const point = side => `[data-resource="points-${side}"]`;
    const pp = side => `[data-resource="pp-${side}"]`;
    const stock = side => `[data-resource="stock-${side}"]`;
    const level = side => `[data-level="${side}"]`;
    const turn = side => `#badge-turns-${side}`;
    const klass = side => `[data-shadow-class="${side}"]`;
    const sep = side => resource('sep', side, 1);
    const ep = side => `[onclick^="window.changeResource('ep', '${side}',"]`;
    const dm = side => `#band-${side} [onclick="window.modDmShield('${side}',-1)"]`;
    const sh = side => `#band-${side} [onclick="window.modDmShield('${side}',-1)"] + span`;

    async function select(title, label, format = 'BO3', effects = 'normal') {
        await click(a.page, '#btn-open-settings');
        await a.page.selectOption('#game-title-select', title);
        await a.page.locator(`[data-match-format="${format}"]`).click();
        await a.page.selectOption('#effect-mode', effects);
        await click(a.page, '#btn-apply-settings');
        await check({ '#band-center': label });
    }
    async function start(first) {
        await click(a.page, '#btn-start-match');
        await check({ [turn(first)]: '(T1)', [turn(first === 'a' ? 'b' : 'a')]: '(T0)' });
        await Promise.all(pages.map(page => page.locator('#ex-win-a:enabled').waitFor()));
    }
    async function finish(aWins, bWins) {
        await check({ '#score-win-a': String(aWins), '#score-win-b': String(bWins) });
        await Promise.all(pages.map(page => page.locator('#persistent-overlay').waitFor()));
        await Promise.all(pages.map(page => page.locator('#persistent-overlay').evaluate(element => {
            if (!element.classList.contains('hidden')) element.click();
        })));
    }
    async function exceptional(side) {
        await click(b.page, '#ex-win-' + side);
        await click(b.page, '#ex-win-confirm [value="win"]');
    }
    async function reconnect(expectations) {
        await b.context.setOffline(true);
        try {
            await b.page.waitForFunction(() => document.querySelector('#sync-status-badge').textContent.includes('操作停止'));
        } finally {
            await b.context.setOffline(false);
        }
        await ready(b.page);
        await b.page.reload();
        await b.page.locator('#room-modal').waitFor({ state: 'hidden' });
        await check(expectations);
    }
    async function tokens(first, sepA, sepB, epStates) {
        const second = first === 'a' ? 'b' : 'a';
        await Promise.all(pages.map(page => page.waitForFunction(({ first, second, sepA, sepB, epStates }) => {
            const get = (field, side) => [...document.querySelectorAll(`[onclick^="window.changeResource('${field}', '${side}',"]`)]
                .map(element => element.getAttribute('aria-pressed') === 'true');
            return get('sep','a')[0] === sepA && get('sep','b')[0] === sepB
                && get('ep',first).length === 0 && JSON.stringify(get('ep',second)) === JSON.stringify(epStates);
        }, { first, second, sepA, sepB, epStates })));
        await sync();
    }

    if (which === 'shadowverse') {
        await select('shadowverse', 'シャドバEV');
        await click(a.page, '#btn-manual-order');
        await check({ '#badge-order-a':'後攻', '#badge-order-b':'先攻' });
        await a.page.selectOption(klass('a'), '3');
        await check({ [klass('a')]: '3' });
        await b.page.selectOption(klass('b'), '5');
        await check({ [klass('b')]: '5' });
        await start('b');
        await check({ [pp('b')]:'1/1', [pp('a')]:'0/0', [point('a')]:'20', [point('b')]:'20' });
        await tokens('b', true, true, [true,true,true]);
        await click(a.page, sep('a'));
        await tokens('b', false, true, [true,true,true]);
        await click(b.page, sep('a'));
        await tokens('b', true, true, [true,true,true]);
        await click(b.page, sep('b'));
        await tokens('b', true, false, [true,true,true]);
        await click(a.page, ep('a') + '[aria-label="EP 2"]');
        await tokens('b', true, false, [true,false,true]);
        await click(b.page, resource('pp','b',-1));
        await check({ [pp('b')]:'0/1' });
        for (let i = 0; i < 21; i++) {
            const side = i % 2 ? 'b' : 'a';
            const count = Math.floor(i / 2) + (side === 'b' ? 2 : 1);
            await click(i % 2 ? b.page : a.page, '#btn-switch-turn');
            const capped = Math.min(10, count);
            await check({ [turn(side)]: `(T${count})`, [pp(side)]: `${capped}/${capped}` });
        }
        await tokens('b', true, false, [true,false,true]);
        await click(a.page, resource('life','b',-1));
        await check({ [point('b')]:'19' });
        await click(b.page, resource('life','b',1));
        await check({ [point('b')]:'20' });
        await reconnect({ [pp('a')]:'10/10', [pp('b')]:'10/10', [klass('a')]:'3', [klass('b')]:'5' });
        await tokens('b', true, false, [true,false,true]);
        for (let life = 19; life >= 0; life--) {
            await click(life % 2 ? a.page : b.page, resource('life','b',-1));
            await check({ [point('b')]: String(life) });
        }
        await finish(1,0);
        await click(a.page, '#btn-manual-order');
        await check({ '#badge-order-a':'先攻' });
        await start('a');
        await check({ [pp('a')]:'1/1', [pp('b')]:'0/0', [point('a')]:'20', [point('b')]:'20', [klass('a')]:'3', [klass('b')]:'5' });
        await tokens('a', true, true, [true,true,true]);
        await exceptional('b');
        await check({ '#score-win-a':'1', '#score-win-b':'1' });
        await Promise.all(pages.map(page => page.locator('#ex-win-a:enabled').waitFor()));
        await check({ [pp('a')]:'1/1', [pp('b')]:'0/0', [klass('a')]:'3', [klass('b')]:'5' });
        await tokens('a', true, true, [true,true,true]);
        await exceptional('a');
        await finish(2,1);
        await check({ '#ex-win-status':'このゲームは終了しています' });
        t.diagnostic('Shadowverse BO3 from normal room: both orders, PP cap and refill, SEP/EP, class carry, reconnect, normal and EX WIN');
        return;
    }

    if (which === 'ws') {
        await select('ws', 'WS');
        await start('a');
        await check({ [point('b')]:'0', [level('b')]:'0', [stock('a')]:'0' });
        await click(b.page, resource('stock','a',1));
        await check({ [stock('a')]:'1' });
        await click(a.page, resource('stock','a',-1));
        await check({ [stock('a')]:'0' });
        await click(a.page, resource('stock','a',1));
        await check({ [stock('a')]:'1' });
        const phase = '#phase-strip button.bg-indigo-500';
        const phases = ['スタンド','ドロー','クロック','メイン','クライマックス','アタック','エンド'];
        for (const [index, name] of phases.entries()) {
            if (index) {
                await a.page.locator('#band-center').focus();
                await a.page.keyboard.press('Space');
            }
            await check({ [phase]: name + 'フェイズ' });
        }
        await a.page.keyboard.press('Space');
        await check({ [phase]:'スタンドフェイズ', [turn('b')]:'(T1)', [stock('a')]:'1' });
        await a.page.keyboard.press('ArrowUp');
        await check({ [point('b')]:'1' });
        await a.page.keyboard.press('ArrowDown');
        await check({ [point('b')]:'0' });
        for (let total = 1; total <= 28; total++) {
            await click(total % 2 ? a.page : b.page, resource('clock','b',1));
            await check({ [point('b')]:String(total % 7), [level('b')]:String(Math.floor(total / 7)) });
            if (total === 15) await reconnect({ [point('b')]:'1', [level('b')]:'2', [stock('a')]:'1' });
        }
        await finish(1,0);
        await start('a');
        await check({ [point('b')]:'0', [level('b')]:'0', [stock('a')]:'0', [phase]:'スタンドフェイズ' });
        await exceptional('b');
        await check({ '#score-win-a':'1', '#score-win-b':'1' });
        await Promise.all(pages.map(page => page.locator('#ex-win-a:enabled').waitFor()));
        await check({ [point('b')]:'0', [level('b')]:'0', [stock('a')]:'0', [phase]:'スタンドフェイズ' });
        await exceptional('a');
        await finish(2,1);
        await check({ '#ex-win-status':'このゲームは終了しています' });
        t.diagnostic('WS BO3 from level zero: stock, seven phases and arrows, 28 confirmed clocks, level 4, reconnect, normal and EX WIN');
        return;
    }

    await select('dm','デュエマ','BO1','deluxe');
    await start('a');
    for (const page of pages) {
        await page.evaluate(() => {
            window.dmEffects = [];
            const old = '.dm-jolt,.dm-close,.dm-flame,.dm-flame-edge,#dm-screen';
            const whiteout = document.getElementById('dm-whiteout');
            const main = document.getElementById('main-stage');
            let wasWhite = false;
            const inspect = () => {
                const isWhite = !whiteout.classList.contains('hidden');
                if (isWhite && !wasWhite) {
                    const area = whiteout.getBoundingClientRect();
                    const stage = main.getBoundingClientRect();
                    window.dmEffects.push(area.x === stage.x && area.y === stage.y &&
                        area.width === stage.width && area.height === stage.height &&
                        getComputedStyle(whiteout).animationDuration === '2s' ? 'whiteout' : 'wrong-whiteout');
                }
                wasWhite = isWhite;
                if (!document.getElementById('deluxe-overlay').classList.contains('hidden')) window.dmEffects.push('shatter');
                if (document.querySelector(old)) window.dmEffects.push('legacy');
            };
            new MutationObserver(inspect).observe(document.getElementById('main-stage'),
                { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
        });
    }
    for (let shields = 4; shields >= 0; shields--) {
        await click(a.page, dm('b'));
        await check({ [sh('b')]:String(shields) });
    }
    await click(b.page, dm('b'));
    await finish(0,0);
    await click(a.page, '#btn-reset-all');
    await check({ '#ex-win-status':'「対戦開始」を押すと使用できます' });
    await start('a');
    await exceptional('a');
    await finish(0,0);
    for (const page of pages) {
        const effects = await page.evaluate(() => window.dmEffects);
        assert.ok(effects.includes('shatter'), JSON.stringify(effects));
        assert.equal(effects.filter(effect => effect === 'whiteout').length, 2, JSON.stringify(effects));
        assert.ok(!effects.includes('legacy') && !effects.includes('wrong-whiteout'), JSON.stringify(effects));
    }
    t.diagnostic('Duel Masters: full-size camera-only 2s whiteout for both endings, shield shatter preserved, no CRT/flames');
}
