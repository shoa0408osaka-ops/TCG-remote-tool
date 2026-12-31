import assert from 'node:assert/strict';

export async function verifyV031Online(t, a, b, ready) {
    const both = async (selector, value) => {
        try {
            await Promise.all([a, b].map(({ page }) => page.waitForFunction(
                ({ selector, value }) => document.querySelector(selector)?.textContent.replace(/\s+/g, ' ').trim() === value,
                { selector, value }, { timeout: 12000 })));
        } catch (error) {
            const details = await Promise.all([a, b].map(async ({ page }) => ({
                expected: [selector, value], actual: await page.locator(selector).first().textContent({ timeout: 1000 }).catch(() => null),
                toast: await page.locator('#toast').textContent(),
                settings: await page.locator('#subtle-settings-info').textContent(),
                sync: await page.locator('#sync-status-badge').textContent()
            })));
            throw new Error(JSON.stringify(details), { cause: error });
        }
    };
    const run = async (actor, selector) => {
        await ready(actor.page);
        await actor.page.locator(selector).click();
    };
    const settings = async (title, format) => {
        await run(a, '#btn-open-settings');
        await a.page.selectOption('#game-title-select', title);
        await run(a, '[data-match-format="' + format + '"]');
        if (title === 'holoca') {
            await a.page.locator('#holoca-initial-a').fill('1');
            await a.page.locator('#holoca-initial-b').fill('1');
        }
        await run(a, '#btn-apply-settings');
        await ready(a.page);
    };
    const clearResult = async () => {
        for (const { page } of [a, b]) {
            const overlay = page.locator('#persistent-overlay');
            if (await overlay.isVisible()) await overlay.click();
        }
    };
    await settings('yugioh', 'BO1');
    for (const [actor, target] of [[a, 'b'], [b, 'a']]) {
        await ready(actor.page);
        await actor.page.keyboard.press('ArrowDown');
        await Promise.all([a, b].map(({ page }) => page.waitForFunction(side =>
            document.querySelector('#band-' + side).textContent.includes('7000'), target)));
        await ready(actor.page);
        const input = actor.page.locator('#self-deck-input');
        await input.focus();
        await actor.page.keyboard.press('ArrowUp');
        assert.match(await actor.page.locator('#band-' + target).textContent(), /7000/);
        await input.blur();
        await actor.page.keyboard.press('ArrowUp');
        await Promise.all([a, b].map(({ page }) => page.waitForFunction(side =>
            document.querySelector('#band-' + side).textContent.includes('8000'), target)));
    }
    t.diagnostic('Arrow shortcuts target the correct opponent from both independent browser roles');
    await settings('loveca', 'BO1');
    await both('#band-center', 'ラブカ');
    if (await a.page.locator('#badge-order-a').textContent() !== '先攻') {
        await run(a, '#phase-extra-actions button');
        await both('#badge-order-a', '先攻');
    }
    const turn = async (name, count, phase) => {
        for (const { page } of [a, b]) {
            await page.waitForFunction(({ name, count, phase }) =>
                document.querySelector('#turn-label').textContent.includes(name)
                && document.querySelector('#turn-label').textContent.includes('(T' + count + ')')
                && document.querySelector('#phase-strip [aria-current]').textContent.trim() === phase,
            { name, count, phase });
        }
    };
    const labels = ['メインフェイズ', 'セットフェイズ', 'パフォーマンスフェイズ', '判定フェイズ'];
    await run(a, '#btn-start-match');
    const nameA = await a.page.locator('#badge-name-a').textContent();
    const nameB = await a.page.locator('#badge-name-b').textContent();
    await turn(nameA, 1, labels[0]);
    for (let stage = 1; stage <= 8; stage++) {
        const actor = stage % 2 ? b : a;
        await ready(actor.page);
        await actor.page.keyboard.press('Space');
        await turn(stage % 2 ? nameB : nameA, stage === 8 ? 2 : 1, labels[Math.floor(stage / 2) % 4]);
    }
    await run(b, '#phase-extra-actions button');
    await turn(nameB, 2, labels[0]);
    await run(a, '#phase-strip button:nth-of-type(3)');
    await turn(nameB, 2, labels[2]);
    await run(a, '#btn-reset-all');
    await both('#badge-turns-a', '(T0)');
    await run(a, '#btn-manual-order');
    await both('#badge-order-a', '先攻');
    t.diagnostic('Loveca: all eight alternating stages from both browsers, direct jump and manual order change');

    await settings('nijisanji', 'BO1');
    await both('#band-center', 'にじさんじ');
    await run(a, '#btn-open-settings');
    await a.page.selectOption('#niji-mode', '2');
    await a.page.selectOption('#effect-mode', 'deluxe');
    await run(a, '#btn-apply-settings');
    const slot = '#band-a .niji-square:first-child';
    const lamp = ({ page }, attribute) => page.locator(slot).getAttribute(attribute);
    await a.page.waitForFunction(selector =>
        document.querySelector(selector)?.getAttribute('aria-label').includes('シークレット'), slot);
    assert.equal(await a.page.locator(slot).isDisabled(), true);
    await run(b, '#btn-start-match');
    await a.page.locator(slot + ':enabled').waitFor();
    await run(a, slot);
    await b.page.locator(slot + '[data-light="1"]').waitFor();
    const call = await lamp(b, 'aria-label');
    await run(b, '#btn-open-settings');
    await b.page.selectOption('#niji-mode', '1');
    await run(b, '#btn-apply-settings');
    assert.equal(await lamp(a, 'aria-label'), call);
    await run(b, slot);
    await Promise.all([a, b].map(({ page }) => page.locator('#deluxe-scene.niji-call').waitFor()));
    await a.page.reload();
    await a.page.locator('#room-modal').waitFor({ state: 'hidden' });
    await a.page.locator(slot + '[data-light="2"]').waitFor();
    assert.equal(await a.page.locator('#deluxe-scene').isVisible(), false);
    assert.equal(await lamp(a, 'aria-label'), await lamp(b, 'aria-label'));
    await run(a, '#btn-reset-all');
    await a.page.locator(slot + ':disabled').waitFor();
    assert.match(await lamp(a, 'aria-label'), /赤 消灯/);
    await run(b, '#btn-start-match');
    await b.page.locator(slot + ':enabled').waitFor();
    await run(a, '#btn-reset-all');
    await a.page.locator(slot + ':disabled').waitFor();
    t.diagnostic('Nijisanji: two-browser secret layout, next-round mode reservation, synchronized call, reload without replay');

    for (const format of ['BO1', 'BO3', 'BO5']) {
        await settings('holoca', format);
        for (let game = 1; game <= (format === 'BO5' ? 3 : format === 'BO3' ? 2 : 1); game++) {
            await run(game % 2 ? a : b, '#btn-start-match');
            await both('[data-holo-life="a"]', '1');
            if (game === 1) await both('#badge-turns-a', '(T1)');
            await run(game % 2 ? b : a, '#band-a [onclick*="modHolocaLife"][onclick$=",-1)"]');
            await both('[data-holo-life="a"]', '0');
            if (format !== 'BO1') await both('#score-win-b', String(game));
            await clearResult();
        }
        await run(a, '#btn-reset-all');
        await both('#score-win-b', '0');
        await both('[data-holo-life="a"]', '1');
        await both('#badge-turns-a', '(T0)');
    }
    t.diagnostic('Holoca: life 1→0 and series score through BO1, BO3 and BO5, alternating the acting browser');

    await settings('xross', 'BO5');
    await both('#band-center', 'クロスタ');
    for (const [actor, side] of [[a, 'a'], [b, 'b']]) {
        await run(actor, '#band-' + side + ' button[onclick*="openLeaders"]');
        const rows = await actor.page.locator('#leader-fields fieldset').all();
        for (const [index, row] of rows.entries()) {
            await row.locator('[name="name"]').fill('Leader ' + side + index);
            await row.locator('[name="initialLife"]').fill('10');
            await row.locator('[name="awakenedLife"]').fill('20');
        }
        await run(actor, '#leader-form button[type="submit"]');
        await both('[data-leader="' + side + '0"] [data-life]', '10/10');
    }
    await run(a, '#band-b button[onclick*="openLeaders"]');
    assert.equal(await a.page.locator('#leader-fields fieldset:disabled').count(), 4);
    await run(a, '#leader-cancel');
    const card = (side, index) => '[data-leader="' + side + index + '"]';
    const dec = (side, index) => card(side, index) + ' button:text("−10")';
    const awaken = async (actor, side, index) => {
        await run(actor, card(side, index) + ' button:text("覚醒")');
        await both(card(side, index) + ' [data-life]', '20/20');
    };
    for (let game = 1; game <= 5; game++) {
        await run(game % 2 ? a : b, '#btn-start-match');
        const max = Math.min(game + 2, 5);
        await both('[data-pp="a"]', 'PP ' + max + '/' + max);
        await both('[data-pp="b"]', 'PP ' + max + '/' + max);
        if (game > 1) {
            await both(card('a', 0) + ' [data-life]', '20/20');
            await both(card('b', 3) + ' [data-life]', '10/10');
        }
        if (game === 1) await awaken(a, 'a', 0);
        if (game === 2) await awaken(b, 'b', 1);
        if (game > 2) await both(card('b', 1) + ' [data-life]', '20/20');
        if (game === 4) {
            await b.page.reload();
            await b.page.locator('#room-modal').waitFor({ state: 'hidden' });
            await both(card('a', 0) + ' [data-life]', '20/20');
        }
        if (game === 1) {
            for (const [actor, side] of [[a, 'a'], [b, 'b']]) {
                await run(actor, '#band-' + side + ' [aria-label="PPを減らす"]');
                await both('[data-pp="' + side + '"]', 'PP 2/3');
            }
            await run(a, '#btn-switch-turn');
            await both('[data-pp="a"]', 'PP 2/3');
            await both('[data-pp="b"]', 'PP 3/3');
        }
        const loser = game % 2 ? 'a' : 'b';
        for (let index = 0; index < 4; index++) {
            const wasAwakened = loser === 'a' ? index === 0 : index === 1;
            const actor = game % 2 ? b : a;
            await run(actor, dec(loser, index));
            if (wasAwakened) {
                await both(card(loser, index) + ' [data-life]', '10/20');
                await run(actor, dec(loser, index));
            }
            await both(card(loser, index) + ' [data-life]', wasAwakened ? '0/20' : '0/10');
        }
        await both(game % 2 ? '#score-win-b' : '#score-win-a', String(Math.ceil(game / 2)));
        await clearResult();
    }
    await run(a, '#btn-reset-all');
    await both(card('a', 0) + ' [data-life]', '10/10');
    await both(card('b', 1) + ' [data-life]', '10/10');
    await both('[data-pp="a"]', 'PP 3/3');
    t.diagnostic('Xross: real UI BO5, both seats, awakening/down restoration, next-player PP and reload');
}
