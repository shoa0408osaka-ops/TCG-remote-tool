import assert from 'node:assert/strict';
import test from 'node:test';
import { changeClockTurn, clockValues } from '../clock.js';
import { createDefaultState, heartRequirements, lovecaTurn, shuffleColors, nextXrossGame, changeLeader, maxPP } from '../match-state.js';

test('ラブカは各色を先に満たし余剰だけをグレーに割り当てる', () => {
    const held = [3, 2, 1, 0, 0, 0];
    assert.deepEqual(heartRequirements(held, [2, 1, 1, 0, 0, 0, 2]), {
        fulfilled: Array(6).fill(true), surplus: 2, met: true
    });
    assert.equal(heartRequirements(held, [2, 1, 1, 0, 0, 0, 3]).met, false);
    assert.equal(heartRequirements(held, [1, 0, 0, 0, 0, 1, 1]).met, false);
    for (const first of ['a', 'b']) {
        const second = first === 'a' ? 'b' : 'a';
        assert.deepEqual(Array.from({ length: 8 }, (_, phase) => lovecaTurn(first, phase)),
            [first, second, first, second, first, second, first, second]);
    }
});

test('にじさんじの各配列は独立しシークレット配置に7色を一度ずつ含む', () => {
    const state = createDefaultState();
    assert.deepEqual(state.tools.nijisanji.colorsA, [0, 1, 2, 3, 4, 5, 6]);
    state.tools.nijisanji.litA[0] = 2;
    assert.equal(state.tools.nijisanji.litB[0], 0);
    assert.deepEqual(shuffleColors(() => 0), [1, 2, 3, 4, 5, 6, 0]);
});

test('クロスタの覚醒はダメージを維持し、次戦は最大ライフに回復する', () => {
    const board = createDefaultState().tools.xross;
    board.leadersA[0] = { name: 'Fixture', color: 'blue', initialLife: 100, awakenedLife: 150, initialAtk: 20, awakenedAtk: 35, life: 70, awakened: false };
    const row = board.leadersA;
    const down = { ...row[0], life: 0 };
    assert.equal(changeLeader(down, 'awaken').awakened, false);
    assert.equal(changeLeader(down, 10).life, 10);
    row[0] = changeLeader(row[0], 'awaken');
    assert.equal(row[0].life, 120);
    assert.equal(changeLeader(row[0], 'awaken'), row[0]);
    row[0].life = 0;
    const second = nextXrossGame(board, 2, true);
    assert.equal(second.leadersA[0].life, 150);
    assert.equal(second.leadersA[0].awakened, true);
    assert.equal(second.ppB, 4);
    const reset = nextXrossGame(second, 1, false);
    assert.equal(reset.leadersA[0].name, 'Fixture');
    assert.equal(reset.leadersA[0].life, 100);
    assert.equal(reset.leadersA[0].awakened, false);
    assert.deepEqual([1, 2, 3, 4, 5].map(maxPP), [3, 4, 5, 5, 5]);
});

for (const first of ['a', 'b']) {
    for (const mode of ['countup', 'countdown', 'stopwatch', 'chess']) {
        test(`ラブカ ${first}先攻・${mode}の同一手番、直接移動、途中の先攻切替`, () => {
            const second = first === 'a' ? 'b' : 'a';
            const outgoing = first === 'a' ? 'timerASec' : 'timerBSec';
            const incoming = first === 'a' ? 'timerBSec' : 'timerASec';
            const state = { ...createDefaultState(), firstPlayer: first, currentTurn: first,
                timerMode: mode, timerSharedSec: 100, byoyomiSec: 30, clockAt: 10000,
                [outgoing]: 125, [incoming]: 17 };
            const before = { ...state };
            changeClockTurn(state, lovecaTurn(first, 4), 15050); // setup -> first performance
            assert.deepEqual(state, before);
            changeClockTurn(state, lovecaTurn(first, 5), 16000); // direct jump to second performance
            assert.equal(state.currentTurn, second);
            if (mode === 'countup' || mode === 'countdown') {
                assert.equal(state.clockAt, 10000);
                assert.equal(clockValues(state, 16000).timerSharedSec, mode === 'countup' ? 106 : 94);
                assert.equal(state[outgoing], 125);
                assert.equal(state[incoming], 17);
            } else {
                assert.equal(state.clockAt, 16000);
                assert.equal(state[outgoing], mode === 'stopwatch' ? 120 : 119);
                assert.equal(state[incoming], mode === 'chess' ? 30 : 17);
            }
            state.firstPlayer = second; // retain phase 5 while swapping first player
            changeClockTurn(state, lovecaTurn(second, 5), 18000);
            assert.equal(state.currentTurn, first);
            if (mode === 'stopwatch') assert.equal(state[incoming], 60);
            if (mode === 'chess') assert.equal(state[incoming], 28);

            changeClockTurn(state, lovecaTurn(second, 7), 19000);
            const end = { ...state };
            changeClockTurn(state, lovecaTurn(second, 0), 21000);
            assert.equal(state.currentTurn, second);
            if (mode === 'countup' || mode === 'countdown') assert.equal(state.clockAt, end.clockAt);
            else assert.equal(state.clockAt, 21000);
        });
    }
}
