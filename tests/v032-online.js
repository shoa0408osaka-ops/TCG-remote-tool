import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

const titleLabels = {
    yugioh: '遊戯王', dm: 'デュエマ', pokeca: 'ポケカ', digimon: 'デジカ', loveca: 'ラブカ',
    mtg: 'MTG', nijisanji: 'にじさんじ', holoca: 'ホロカ', xross: 'クロスタ'
};
const titles = Object.keys(titleLabels);

export async function verifyV032Online(t, a, b, ready) {
    const pages = [a.page, b.page];
    const step = async (page, selector) => {
        await ready(page);
        await page.locator(selector).click({ timeout: 12000 });
    };
    const allText = (selector, needle) => Promise.all(pages.map(page => page.waitForFunction(
        ({ selector, needle }) => {
            const text = document.querySelector(selector)?.textContent;
            return selector.endsWith('[data-life]') ? text === needle : text?.includes(needle);
        },
        { selector, needle }, { timeout: 12000 })));
    async function shot(page, name) {
        if (!process.env.TCG_SCREENSHOTS) return;
        await mkdir(process.env.TCG_SCREENSHOTS, { recursive: true });
        await page.screenshot({ path: join(process.env.TCG_SCREENSHOTS, 'v032-' + name + '.png') });
    }
    async function dismiss() {
        await Promise.all(pages.map(async page => {
            const result = page.locator('#persistent-overlay');
            await result.waitFor();
            // The series may advance between visibility and a pointer action.
            await result.evaluate(el => { if (!el.classList.contains('hidden')) el.click(); });
        }));
    }
    async function reset() {
        await step(a.page, '#btn-reset-all');
        await allText('#badge-turns-a', '(T0)');
    }
    async function select(title, format, effects = 'normal') {
        await step(a.page, '#btn-open-settings');
        await a.page.selectOption('#game-title-select', title);
        await step(a.page, '[data-match-format="' + format + '"]');
        await a.page.selectOption('#effect-mode', effects);
        if (title === 'holoca') await a.page.locator('#holoca-initial-a').fill('1');
        await step(a.page, '#btn-apply-settings');
        await allText('#subtle-settings-info', format);
        await allText('#band-center', titleLabels[title]);
        await ready(a.page);
    }
    async function waitRound() {
        try {
            await Promise.all(pages.map(p => p.locator('#ex-win-a:enabled').waitFor({ timeout: 12000 })));
        } catch (error) {
            const views = await Promise.all(pages.map(p => p.evaluate(() => ({
                settings: document.getElementById('subtle-settings-info').textContent,
                toast: document.getElementById('toast').textContent,
                lock: document.getElementById('ex-win-a').title
            }))));
            throw new Error('Start did not reach both browsers: ' + JSON.stringify(views), { cause: error });
        }
    }
    async function start(page) {
        await step(page, '#btn-start-match');
        await waitRound();
    }
    async function ex(actor, side, cancel = false) {
        await step(actor.page, '#ex-win-' + side);
        const dialog = actor.page.locator('#ex-win-confirm');
        assert.match(await dialog.textContent(), /EX WIN/);
        await dialog.locator('button[value="' + (cancel ? 'cancel' : 'win') + '"]').click();
    }
    async function configure(actor, side, life, awakenedLife, name = '') {
        await step(actor.page, '#band-' + side + ' .leader-gear');
        const rows = await actor.page.locator('#leader-fields fieldset').all();
        for (const [index, row] of rows.entries()) {
            await row.locator('[name="initialLife"]').fill(String(life));
            await row.locator('[name="awakenedLife"]').fill(String(awakenedLife));
            await row.locator('[name="initialAtk"]').fill('20');
            await row.locator('[name="awakenedAtk"]').fill('40');
            await row.getByRole('radio', { name: '赤' }).check();
            if (name) await row.locator('[name="name"]').fill(name + index);
        }
        if (name) await shot(actor.page, 'leader-settings');
        await step(actor.page, '#leader-form button[type="submit"]');
        await allText('[data-leader="' + side + '0"] [data-life]', life + '/' + life);
    }
    const xrossOp = (side, index, op) => '[data-leader="' + side + index + '"] button:text-is("' + op + '")';

    await reset();
    await select('xross', 'BO5');
    await allText('[data-leader="a0"] [data-life]', '110/110');
    assert.equal(await a.page.locator(xrossOp('a', 0, '−10')).isDisabled(), true);
    await start(a.page);
    for (const [index, side] of ['a', 'b'].entries()) {
        for (let card = 0; card < 4; card++) {
            const actor = [a, b][(card + index) % 2];
            const life = '[data-leader="' + side + card + '"] [data-life]';
            await step(actor.page, xrossOp(side, card, '−10'));
            await allText(life, '100/110');
            await step(actor.page, xrossOp(side, card, '＋10'));
            await allText(life, '110/110');
            await step(actor.page, xrossOp(side, card, '覚醒'));
            await allText(life, '140/140');
            assert.equal(await actor.page.locator(xrossOp(side, card, '覚醒')).isDisabled(), true);
        }
    }
    await shot(a.page, 'xross-awakened');
    await ex(b, 'a', true);
    assert.equal(await b.page.locator('#persistent-overlay').isVisible(), false);
    await ex(b, 'a');
    await allText('#banner-text', 'EX WIN');
    await shot(a.page, 'ex-win');
    await allText('#score-win-a', '1');
    await waitRound();
    await allText('[data-pp="a"]', 'PP 4/4');
    await allText('[data-leader="a0"] [data-life]', '140/140');
    await reset();
    await configure(a, 'b', 10, 20, 'B');
    await configure(b, 'a', 10, 20);
    await start(a.page);
    await step(b.page, xrossOp('a', 0, '−10'));
    await allText('[data-leader="a0"] [data-life]', '0/10');
    assert.equal(await a.page.locator(xrossOp('a', 0, '覚醒')).isDisabled(), true);
    await step(a.page, xrossOp('a', 0, '＋10'));
    await allText('[data-leader="a0"] [data-life]', '10/10');
    await step(a.page, xrossOp('a', 0, '覚醒'));
    await allText('[data-leader="a0"] [data-atk]', '40');
    for (const [index, side] of ['b', 'a', 'b', 'a', 'b'].entries()) {
        const score = index + 1;
        await ex(side === 'a' ? b : a, side);
        await allText('#score-win-' + side, String(Math.ceil(score / 2)));
        if (score === 5) {
            await dismiss();
            break;
        }
        await waitRound();
        await allText('[data-leader="a0"] [data-atk]', '40');
        await allText('[data-pp="b"]', score === 1 ? 'PP 4/4' : 'PP 5/5');
    }
    await allText('#score-win-b', '3');
    await step(a.page, '#btn-start-match');
    await a.page.waitForFunction(() => document.querySelector('#toast').textContent.includes('対戦終了済み'));
    await reset();
    await allText('[data-leader="a0"] [data-atk]', '20');
    t.diagnostic('Xross: unconfigured start, both browsers operate all eight cards, cross-side editing, BO5 EX WIN and ATK carry');

    for (const [index, title] of titles.entries()) {
        await select(title, 'BO3', ['dm', 'nijisanji'].includes(title) ? 'deluxe' : 'normal');
        await allText('#ex-win-status', '「対戦開始」');
        for (const page of pages) assert.equal(await page.locator('#ex-win-a').isDisabled(), true);
        await start(index % 2 ? b.page : a.page);
        // Each connected player can mouse-click either side, and Cancel never awards a win.
        for (const side of ['a', 'b']) {
            await Promise.all([ex(a, side, true), ex(b, side, true)]);
        }
        for (const selector of ['#score-win-a', '#score-win-b']) await allText(selector, '0');
        if (title === 'loveca') {
            await step(a.page, '#loveca-required [aria-label="グレーの必要数を増やす"]');
            await allText('#loveca-required', '必要♡不足');
            await shot(a.page, 'loveca-short');
            await step(b.page, '#sub-tool-bar [aria-label="ピンクの所持数を増やす"] >> nth=0');
            await allText('#loveca-required', '必要♡達成');
            await shot(b.page, 'loveca-met');
        }
        if (title === 'pokeca') {
            await Promise.all(pages.map(async (page, i) => {
                await step(page, i === 0 ? '#ex-win-a' : '#ex-win-b');
            }));
            await Promise.all(pages.map(page => page.locator('#ex-win-confirm [value="win"]').click()));
        } else await ex(index % 2 ? a : b, index % 2 ? 'b' : 'a');
        if (title === 'dm') {
            await b.page.locator('#banner-overlay').waitFor();
            await step(b.page, '#band-b [onclick*="modDmShield"][onclick$=",-1)"]');
            await allText('#band-b', '4');
            await Promise.all(pages.map(page => page.locator('#dm-whiteout').waitFor()));
            await shot(a.page, 'dm-whiteout');
        }
        if (title === 'nijisanji') {
            await Promise.all(pages.map(page => page.locator('#deluxe-scene.niji-win .rainbow-arc').waitFor()));
            await b.page.waitForTimeout(2100);
            await shot(b.page, 'niji-rainbow');
        }
        await Promise.all(pages.map(page => page.locator('#persistent-overlay').waitFor()));
        assert.equal(await a.page.locator('#persistent-text').textContent(), await b.page.locator('#persistent-text').textContent());
        await waitRound();
        if (title === 'loveca' || title === 'dm') {
            await ex(b, index % 2 ? 'b' : 'a');
            await dismiss();
            await allText('#score-win-' + (index % 2 ? 'b' : 'a'), '2');

        }
        await reset();
        await allText('#ex-win-status', '「対戦開始」');
        t.diagnostic(title + ': both buttons from both browsers, cancel, automatic start and reset');
    }
    await select('xross', 'BO1');
    await start(a.page);
    const winner = (await b.page.locator('#ex-win-b').textContent()).replace(/ EX WIN$/, '');
    await ex(b, 'b');
    await dismiss();
    await allText('#persistent-text', winner + 'の勝利');
    assert.equal(await b.page.locator('#score-win-b').textContent(), '0');
    await step(a.page, '#btn-start-match');
    await a.page.waitForFunction(() => document.querySelector('#toast').textContent.includes('対戦終了済み'));
    assert.equal(await b.page.locator('#ex-win-b').isDisabled(), true);
    await reset();
    t.diagnostic('EX WIN: all nine titles, BO1/3/5, race from both seats, both effects, score and automatic next game');

    await verifyV032Replay(t, a, b, ready);

    const losses = {
        dm: ['modDmShield', 6], pokeca: ['modPokecaSide', 6],
        digimon: ['modDigimonSec', 6], mtg: ['modMtgLife', 20],
        holoca: ['modHolocaLife', 1]
    };
    for (const [index, title] of titles.entries()) {
        const page = index % 2 ? b.page : a.page;
        const hint = title === 'loveca' || title === 'pokeca' ? 'a' : 'b';
        await select(title, 'BO1', title === 'dm' ? 'deluxe' : 'normal');
        if (title === 'xross') {
            assert.equal(await a.page.locator('#lp-popover').isVisible(), false);
            assert.equal(await b.page.locator('#lp-popover').isVisible(), false);
            await configure(a, 'b', 10, 20);
            await configure(b, 'a', 10, 20);
        }
        await start(page);
        if (title === 'yugioh') {
            await step(b.page, '#band-a [onclick*="toggleLpPopover"]');
            await step(page, '#band-a [onclick*="toggleLpPopover"]');
            for (let count = 0; count < 8; count++) await step(page, '.lp-btn[data-lp-op="sub"][data-lp-val="1000"]');
        } else if (title === 'loveca') {
            for (let count = 0; count < 3; count++) await step(page, '#band-a [onclick*="modLovecaNotes"][onclick$=", 1)"]');
        } else if (title === 'nijisanji') {
            for (let i = 0; i < 7; i++) {
                const lamp = '#band-a .niji-square:nth-child(' + (i + 1) + ')';
                await step(page, lamp + '[data-light="0"]');
                await step(page, lamp + '[data-light="1"]');
            }
        } else if (title === 'xross') {
            for (let i = 0; i < 4; i++) await step(page, xrossOp('a', i, '−10'));
        } else {
            const [operation, count] = losses[title];
            for (let i = 0; i < count; i++) await step(page, '#band-a [onclick*="' + operation + '"][onclick$=",-1)"]');
        }
        if (title === 'dm') await Promise.all(pages.map(page => page.locator('#dm-whiteout').waitFor()));
        const winner = await page.locator('#badge-name-' + hint).textContent();
        await allText('#persistent-text', winner + 'の勝利');
        await dismiss();
        await reset();
    }
    t.diagnostic('Normal victory: all nine titles through screen controls, both browsers acting');
}


export async function verifyV032Replay(t, a, b, ready) {
    await ready(a.page);
    await a.page.locator('#btn-open-settings').click();
    await a.page.selectOption('#game-title-select', 'nijisanji');
    await a.page.locator('[data-match-format="BO3"]').click();
    await a.page.selectOption('#effect-mode', 'deluxe');
    await a.page.locator('#btn-apply-settings').click();
    await ready(a.page);
    await a.page.locator('#btn-start-match').click();
    await a.page.locator('#ex-win-b:enabled').click();
    await a.page.locator('#ex-win-confirm [value="win"]').click();
    await b.page.locator('#deluxe-scene.niji-win').waitFor();
    await b.page.reload();
    await b.page.locator('#room-modal').waitFor({ state: 'hidden' });
    await ready(b.page);
    assert.equal(await b.page.locator('#score-win-b').textContent(), '1');
    assert.equal(await b.page.locator('#deluxe-scene').isVisible(), false);
    assert.equal(await b.page.locator('#banner-overlay').isVisible(), false);
    await a.context.setOffline(true);
    try {
        await b.page.locator('#ex-win-a:enabled').waitFor({ timeout: 15000 });
    } finally {
        await a.context.setOffline(false);
    }
    for (const { page } of [a, b]) {
        await page.locator('#ex-win-a:enabled').waitFor();
        assert.equal(await page.locator('#persistent-overlay').isVisible(), false);
        assert.equal(await page.locator('#score-win-b').textContent(), '1');
        await page.locator('#ex-win-b').click();
        await page.locator('#ex-win-confirm [value="cancel"]').click();
    }
    await b.page.locator('#ex-win-a').click();
    await b.context.setOffline(true);
    try {
        await b.page.locator('#ex-win-confirm [value="cancel"]').click();
        await b.page.locator('#ex-win-confirm').waitFor({ state: 'hidden' });
        assert.match(await b.page.locator('#ex-win-status').textContent(), /切断/);
    } finally {
        await b.context.setOffline(false);
    }
    await b.page.locator('#ex-win-a:enabled').waitFor();
    await a.page.locator('#btn-reset-all').click();
    await ready(a.page);
    await ready(b.page);
    t.diagnostic('EX WIN reloading a participant does not replay the effect; guest started the next game once while the host was offline, retaining the score');
}
