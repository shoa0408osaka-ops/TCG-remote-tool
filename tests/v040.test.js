import assert from 'node:assert/strict';
import test from 'node:test';
import {
    adjustBudget, createDefaultState, createInitialTools, maxEnergy, moveWsClock,
    nextBudget, prepareTitleRound, reconcileState, replenishTurn, unionAp
} from '../match-state.js';

test('v0.4 title budget boundaries and round transitions', () => {
    assert.equal(Object.keys(createInitialTools()).length, 12);
    assert.deepEqual([1,2,3,4].map(turn => unionAp(turn, true)), [1,2,3,3]);
    assert.deepEqual([1,2,3,4].map(turn => unionAp(turn, false)), [2,2,3,3]);
    assert.deepEqual(adjustBudget([1,3], 1, true), [2,4]);
    assert.deepEqual(adjustBudget([3,3], -1, true), [2,2]);
    assert.deepEqual(adjustBudget([0,0], -1, true), [0,0]);
    assert.deepEqual(nextBudget([1,maxEnergy]), [maxEnergy,maxEnergy]);
    assert.deepEqual(nextBudget([0,10], 10), [10,10]);
    assert.deepEqual(moveWsClock([6,3], 1), [0,4]);
    assert.deepEqual(moveWsClock([0,2], -1), [0,2]);
    assert.deepEqual(moveWsClock([0,4], 1), [0,4]);
    const state = createDefaultState();
    state.gameTitle = 'shadowverse';
    state.firstPlayer = state.currentTurn = 'b';
    const previous = createInitialTools();
    previous.shadowverse.classB = 6;
    prepareTitleRound(state, previous);
    assert.deepEqual(state.tools.shadowverse.epA, [true,true,true]);
    assert.deepEqual(state.tools.shadowverse.epB, []);
    assert.deepEqual(state.tools.shadowverse.ppB, [1,1]);
    assert.equal(state.tools.shadowverse.classB, 6);
    state.tools.shadowverse.sepB = false;
    state.tools.shadowverse.epA[0] = false;
    replenishTurn(state);
    assert.equal(state.tools.shadowverse.sepB, false);
    assert.equal(state.tools.shadowverse.epA[0], false);
});

test('v0.4 prevents split merges of a clock/level or available/maximum pair', () => {
    const before = createDefaultState();
    before.tools.loveca.energyA = [2,3];
    const cost = structuredClone(before);
    cost.tools.loveca.energyA[0]--;
    const grant = structuredClone(before);
    grant.tools.loveca.energyA = [3,4];
    assert.throws(() => reconcileState(before, cost, grant), /同時操作/);
    grant.tools.loveca.energyA = [2,3];
    grant.tools.loveca.energyB = [4,4];
    assert.deepEqual(reconcileState(before, cost, grant).tools.loveca.energyA, [1,3]);
});
