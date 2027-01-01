import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

export async function verifyV040Online(t, a, b, ready) {
    const pages = [a.page, b.page];
    const step = async (page, selector) => {
        await ready(page);
        await page.locator(selector).click();
    };
    const text = async (selector, expected) => Promise.all(pages.map(page => page.waitForFunction(
        ({ selector, expected }) => document.querySelector(selector)?.textContent.replace(/\s/g,'') === expected,
        { selector, expected })));
    const select = async (title, label, memo) => {
        await step(a.page, '#btn-reset-all');
        await step(a.page, '#btn-open-settings');
        await a.page.selectOption('#game-title-select', title);
        await step(a.page, '#btn-apply-settings');
        await text('#band-center', label);
        await step(b.page, '#band-center');
        assert.match(await b.page.locator('#memo-body').textContent(), memo);
        await step(b.page, '#memo-close');
    };
    const start = async () => {
        await step(a.page, '#btn-start-match');
        try {
            await Promise.all(pages.map(page => page.locator('#ex-win-a:enabled').waitFor()));
        } catch (error) {
            const views = await Promise.all(pages.map(page => page.evaluate(() => ({
                title: document.querySelector('#band-center').textContent,
                status: document.querySelector('#ex-win-status').textContent,
                toast: document.querySelector('#toast').textContent
            }))));
            throw new Error(JSON.stringify(views), { cause: error });
        }
    };
    const shot = async name => {
        if (!process.env.TCG_SCREENSHOTS) return;
        await mkdir(process.env.TCG_SCREENSHOTS, { recursive: true });
        await a.page.screenshot({ path: join(process.env.TCG_SCREENSHOTS, name + '.png') });
    };
    const control = (side, field, delta = 1) =>
        `button[onclick="window.changeResource('${field}', '${side}', ${delta}, -1)"]`;
    const stepMarker = () => [
        document.querySelector('#turn-label').textContent,
        [...document.querySelectorAll('#phase-strip button')].findIndex(button =>
            button.getAttribute('aria-current') === 'step' || button.classList.contains('bg-indigo-500'))
    ].join('|');
    const turns = async (page, count) => {
        for (let i = 0; i < count; i++) {
            await ready(page);
            const before = await page.evaluate(stepMarker);
            await page.locator('#band-center').focus();
            await page.keyboard.press('Space');
            await page.waitForFunction(({ before }) => [
                document.querySelector('#turn-label').textContent,
                [...document.querySelectorAll('#phase-strip button')].findIndex(button =>
                    button.getAttribute('aria-current') === 'step' || button.classList.contains('bg-indigo-500'))
            ].join('|') !== before, { before });
        }
    };
    const outcome = async (winner, use = 'a') => {
        const page = use === 'a' ? a.page : b.page;
        const name = await page.locator('#badge-name-' + winner).textContent();
        await text('#persistent-text', name.replace(/\s/g,'') + 'の勝利');
        await Promise.all(pages.map(p => p.locator('#persistent-overlay').click()));
    };
    const exceptional = async () => {
        await start();
        await step(b.page, '#ex-win-a');
        await step(b.page, '#ex-win-confirm [value="win"]');
        await outcome('a');
    };

    await select('loveca', 'ラブカ', /初期手札/);
    await text('[data-resource="energy-a"]','3/3');
    await start();
    await text('[data-resource="energy-a"]','4/4');
    await step(b.page, control('a','energy',-1));
    await text('[data-resource="energy-a"]','3/4');
    await step(a.page, control('a','energyMax'));
    await text('[data-resource="energy-a"]','4/5');
    await turns(a.page, 8);
    await text('[data-resource="energy-a"]','6/6');
    await text('[data-resource="energy-b"]','5/5');
    t.diagnostic('Loveca: manual resources and one refill/increment across eight steps');

    await select('holoca','ホロカ',/Debutホロメン/);
    await select('xross','クロスタ',/初期手札4枚/);
    await select('union','ユニアリ',/マリガンあり/);
    // Deliberately use B as the first player so assignment cannot be hard-coded.
    if ((await a.page.locator('#self-cam-order').textContent()).trim() === '先攻') {
        await step(a.page, '#btn-manual-order');
    }
    await start();
    await text('[data-resource="ap-b"]','1/1');
    await step(b.page, `button[onclick="window.changeResource('colors', 'a', 1, 0)"]`);
    await text('[data-color="a0"]','1');
    await turns(a.page, 5);
    await text('[data-resource="ap-a"]','2/2');
    await step(b.page, control('a','ap',-1));
    await text('[data-resource="ap-a"]','1/2');
    await turns(a.page, 1);
    await text('[data-resource="ap-a"]','1/2');
    await turns(a.page, 4);
    await text('[data-resource="ap-b"]','2/2');
    await turns(a.page, 10);
    await text('[data-resource="ap-b"]','3/3');
    await shot('union');
    await a.page.locator('#band-center').focus();
    await a.page.keyboard.press('ArrowDown');
    await text('[data-resource="points-b"]','6');
    for (let i = 0; i < 6; i++) await step(b.page, control('b','life',-1));
    await outcome('a');
    await step(a.page, '#btn-reset-all');
    await exceptional();
    t.diagnostic('Union: both starting seats, AP progression, fixed phase movement, normal and EX victory');

    await select('shadowverse','シャドバEV',/初期手札4枚/);
    await a.page.selectOption('[data-shadow-class="a"]','3');
    await b.page.waitForFunction(() => document.querySelector('[data-shadow-class="a"]').value === '3');
    await start();
    const first = (await a.page.locator('#self-cam-order').textContent()).trim() === '先攻' ? 'a' : 'b';
    const second = first === 'a' ? 'b' : 'a';
    await text(`[data-resource="pp-${first}"]`,'1/1');
    await step(a.page, control(first,'sep'));
    const ep = `button[onclick="window.changeResource('ep', '${second}', 1, 0)"]`;
    await step(b.page, ep);
    await a.page.locator(ep + '[aria-pressed="false"]').waitFor();
    await turns(a.page, 20);
    await text(`[data-resource="pp-${first}"]`,'10/10');
    assert.equal(await b.page.locator(`button[onclick="window.changeResource('ep', '${second}', 1, 0)"]`).getAttribute('aria-pressed'),'false');
    await shot('shadowverse');
    for (let i = 0; i < 20; i++) {
        await step(i % 2 ? a.page : b.page, control('b','life',-1));
        await text('[data-resource="points-b"]', String(19 - i));
    }
    await outcome('a');
    await step(a.page, '#btn-reset-all');
    await exceptional();
    t.diagnostic('Shadowverse: 10 PP cap, SEP and EP persist, synchronized class, normal and EX victory');

    await select('ws','WS',/初期手札5枚/);
    await start();
    await step(a.page, control('a','stock'));
    await turns(a.page, 7);
    await text('[data-resource="stock-a"]','1');
    for (let i = 0; i < 7; i++) await step(a.page, control('b','clock'));
    await text('[data-level="b"]','1');
    await step(b.page, control('b','clock',-1));
    await text('[data-level="b"]','1');
    await shot('ws');
    for (let i = 0; i < 21; i++) {
        await step(i % 2 ? a.page : b.page, control('b','clock'));
        await text('[data-resource="points-b"]', String((i + 1) % 7));
        await text('[data-level="b"]', String(1 + Math.floor((i + 1) / 7)));
    }
    await text('[data-level="b"]','4');
    await text('[data-resource="points-b"]','0');
    await outcome('a');
    await step(a.page, '#btn-reset-all');
    await exceptional();
    await step(a.page, '#btn-reset-all');
    t.diagnostic('WS: seven phases, persistent stock, atomic clock rollover and final victory, EX WIN');
}
