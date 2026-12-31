import assert from 'node:assert/strict';
import test from 'node:test';
import { clockValues, registerResult, targetWins, timeoutResult } from '../clock.js';
import { createDefaultState, reconcileState } from '../match-state.js';
import { onlineMode, onlineTarget, parseInvite, randomId, randomRoomCode } from '../room.js';

test('demo access is explicitly opt-in on loopback', () => {
    for (const address of ['http://127.0.0.1:8000', 'https://example.org/?emulator=1']) {
        assert.equal(onlineMode(new URL(address)), false);
        assert.equal(onlineTarget(new URL(address)), null);
    }
    assert.equal(onlineMode(new URL('http://localhost:8000/?emulator=1')), true);
});

test('room codes preserve leading zeros and internal IDs remain independent', () => {
    assert.equal(parseInvite(' 0042 '), '0042');
    assert.match(randomRoomCode(), /^[0-9]{4}$/);
    assert.match(randomId(), /^[0-9a-f]{32}$/);
    for (const bad of ['42', '12345', '1x34', '１２３４']) assert.throws(() => parseInvite(bad));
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

test('Firestore map ordering preserves single-player setting, event and counter updates', () => {
    const before = createDefaultState();
    before.lastAction = { id: '1'.repeat(32), type: 'order', value: 'a' };
    const reversed = Object.fromEntries(Object.entries(before).reverse());
    reversed.lastAction = { value: 'a', type: 'order', id: before.lastAction.id };
    reversed.tools = { ...before.tools,
        yugioh: Object.fromEntries(Object.entries(before.tools.yugioh).reverse()) };
    const settings = { ...before, matchFormat: 'BO3' };
    assert.deepEqual(reconcileState(before, settings, reversed), settings);
    const counter = structuredClone(before);
    counter.tools.yugioh.countersA[0] = 1;
    assert.deepEqual(reconcileState(before, counter, reversed), counter);
    const disjoint = structuredClone(reversed);
    disjoint.tools.yugioh.countersA[1] = 1;
    assert.deepEqual(reconcileState(before, counter, disjoint).tools.yugioh.countersA, [1, 1, 0, 0, 0]);
    disjoint.tools.yugioh.countersA = [0, 1, 1, 0, 0];
    assert.throws(() => reconcileState(before, settings, disjoint), /同時操作/);
});

test('a delayed acknowledgement keeps newer metadata and unrelated counters from listeners', async () => {
    const { applyMatchAcknowledgement } = await import('../room.js');
    const current = { revision: 4, toolVersions: { yugioh: 4, mtg: 2 }, state: createDefaultState() };
    current.state.tools.yugioh.lpA = 7600;
    current.state.tools.mtg.lifeB = 13;
    const ack = { revision: 5, toolVersions: { yugioh: 5 }, state: createDefaultState() };
    ack.state.matchFormat = 'BO3';
    ack.state.tools.yugioh.lpA = 7500;
    const applied = applyMatchAcknowledgement(current, ack);
    assert.equal(applied.revision, 5);
    assert.equal(applied.state.matchFormat, 'BO3');
    assert.equal(applied.state.tools.yugioh.lpA, 7500);
    assert.equal(applied.state.tools.mtg.lifeB, 13);
    assert.deepEqual(applied.toolVersions, { yugioh: 5, mtg: 2 });

    const newer = structuredClone(applied);
    newer.revision = 6;
    newer.toolVersions.yugioh = 6;
    newer.state.matchFormat = 'BO5';
    newer.state.tools.yugioh.lpA = 7400;
    assert.deepEqual(applyMatchAcknowledgement(newer, ack), newer);
});

test('a reordered transaction map writes only the changed counter document', async () => {
    const { createRoomStore } = await import('../room.js');
    const state = createDefaultState();
    state.lastAction = { id: '1'.repeat(32), type: 'order', value: 'a' };
    const { tools, ...metadata } = state;
    const stored = Object.fromEntries(Object.entries(metadata).reverse());
    const writes = [];
    const sdk = {
        doc: (_db, ...path) => path,
        serverTimestamp: () => null,
        runTransaction: (_db, operation) => operation({
            get: async ref => ref.at(-1) === 'current'
                ? { exists: () => true, data: () => ({ revision: 7, state: stored }) }
                : { id: 'yugioh', exists: () => true, data: () => ({ version: 3, values: tools.yugioh }) },
            set: (ref, value) => writes.push([ref.at(-1), value.version]),
            update: () => assert.fail('Unchanged metadata must not be written')
        })
    };
    const proposed = structuredClone(state);
    proposed.tools.yugioh.lpA -= 100;
    const before = { revision: 7, state, toolVersions: { yugioh: 3 } };
    const result = await createRoomStore({}, sdk, 'fixture').update('isolated', before, proposed);
    assert.deepEqual(writes, [['yugioh', 4]]);
    assert.equal(result.revision, 7);
    assert.deepEqual(result.toolVersions, { yugioh: 4 });
});

test('a retried join never follows a recycled room number', async () => {
    const { createRoomStore } = await import('../room.js');
    let writes = 0;
    const ids = ['a'.repeat(32), 'b'.repeat(32)];
    const sdk = {
        doc: (_db, ...parts) => parts,
        runTransaction: async (_db, attempt) => {
            for (const room of ids) {
                await attempt({ get: async () => ({ data: () => ({
                    room, guest: null, createdAt: { seconds: Date.now() / 1000 }
                }) }), update: () => { writes++; } });
            }
        }
    };
    await assert.rejects(() => createRoomStore({}, sdk, 'fixture').join('0042'), /ルームIDは無効/);
    assert.equal(writes, 2);
});
