import assert from 'node:assert/strict';
import test from 'node:test';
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
        assert.deepEqual(Array.from({ length: 6 }, (_, phase) => lovecaTurn(first, phase)),
            [first, second, first, first, second, first]);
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
    board.leadersA[0] = { name: 'Fixture', color: 'blue', initialLife: 100, awakenedLife: 150, life: 70, awakened: false };
    const row = board.leadersA;
    assert.equal(changeLeader({ ...row[0], life: 0 }, 'awaken').awakened, false);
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
