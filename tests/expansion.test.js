import assert from 'node:assert/strict';
import test from 'node:test';
import { createDefaultState, heartRequirements, lovecaTurn, shuffleColors } from '../match-state.js';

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
