import assert from 'node:assert/strict';
import test from 'node:test';
import { clockValues, registerResult, targetWins, timeoutResult } from '../clock.js';
import { createDefaultState, reconcileState } from '../match-state.js';
import { onlineMode, onlineTarget, parseInvite, randomId } from '../room.js';

test('demo access is explicitly opt-in on loopback', () => {
    for (const address of ['http://127.0.0.1:8000', 'https://example.org/?emulator=1']) {
        assert.equal(onlineMode(new URL(address)), false);
        assert.equal(onlineTarget(new URL(address)), null);
    }
    assert.equal(onlineMode(new URL('http://localhost:8000/?emulator=1')), true);
});

test('invites retain two 128-bit values and reject malformed input', () => {
    const roomId = randomId(), secret = randomId();
    assert.deepEqual(parseInvite(' ' + roomId + '.' + secret + ' '), { roomId, secret });
    assert.notEqual(roomId, secret);
    assert.throws(() => parseInvite(roomId + '.' + secret + '.extra'));
    assert.throws(() => parseInvite(roomId));
});

test('four clock modes project from a checkpoint without rewriting game state', () => {
    const initial = { ...createDefaultState(), clockAt: 1000, timerSharedSec: 20, timerASec: 5, timerBSec: 17 };
    for (const [mode, values, outcome] of [
        ['countup', [26, 5, 17], null],
        ['countdown', [14, 5, 17], null],
        ['stopwatch', [20, 0, 17], 'b'],
        ['chess', [20, 0, 17], 'b']
    ]) {
        const start = { ...initial, timerMode: mode };
        assert.deepEqual(Object.values(clockValues(start, 7000)), values);
        assert.equal(timeoutResult(start, 7000), outcome);
        assert.deepEqual(Object.values(clockValues({ ...start, timerRunning: false }, 7000)), [20, 5, 17]);
        assert.equal(start.timerSharedSec, 20);
    }
    assert.equal(timeoutResult({ ...initial, timerMode: 'countdown', timerSharedSec: 0 }, 1000), 'timeup');
});

test('BO1, BO3 and BO5 record only one result per game', () => {
    for (const [format, threshold] of [['BO1', 1], ['BO3', 2], ['BO5', 3]]) {
        const state = { ...createDefaultState(), matchFormat: format };
        assert.equal(targetWins(format), threshold);
        assert.equal(registerResult(state, 'a'), true);
        assert.equal(registerResult(state, 'a'), false);
        assert.equal(state.matchWinsA, format === 'BO1' ? 0 : 1);
        assert.equal(state.timerRunning, false);
    }
});

test('concurrent disjoint counter changes merge; same counters and changed game context require retry', () => {
    const old = createDefaultState();
    const a = structuredClone(old);
    const b = structuredClone(old);
    a.tools.yugioh.countersA[0]++;
    b.tools.yugioh.countersA[1]++;
    assert.deepEqual(reconcileState(old, a, b).tools.yugioh.countersA, [1, 1, 0, 0, 0]);
    assert.throws(() => reconcileState(old, a, a), /同時操作/);
    assert.throws(() => reconcileState(old, a, { ...b, currentTurn: 'b' }), /同時操作/);
});

test('a late lobby acknowledgement remains the result of the original operation', async () => {
    const { awaitLobbyResult } = await import('../room.js');
    let settle, warn;
    const warning = new Promise(resolve => { warn = resolve; });
    const write = new Promise(resolve => { settle = resolve; });
    let calls = 0;
    const result = awaitLobbyResult(() => { calls++; return write; }, warn, 1);
    await warning;
    settle({ id: 'original' });
    assert.deepEqual(await result, { id: 'original' });
    assert.equal(calls, 1);
});

test('a same-revision stale counter snapshot cannot replace newer state', async () => {
    const { isCurrentMatch } = await import('../room.js');
    const current = { revision: 2, toolVersions: { yugioh: 3 } };
    assert.equal(isCurrentMatch(current, { revision: 2, toolVersions: { yugioh: 2 } }), false);
    assert.equal(isCurrentMatch(current, { revision: 3, toolVersions: {} }), false);
    assert.equal(isCurrentMatch(current, { revision: 2, toolVersions: { yugioh: 4 } }), true);
});
