import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import * as sdk from 'firebase/firestore';
import { createRoomStore, DEMO_PROJECT, randomId } from '../room.js';
import { createDefaultState } from '../match-state.js';
import { registerResult } from '../clock.js';

test('EX WIN requires an active round, exactly one score, and no unrelated mutations', async t => {
    assert.match(process.env.FIRESTORE_EMULATOR_HOST, /^127\.0\.0\.1:\d+$/);
    const env = await initializeTestEnvironment({ projectId: DEMO_PROJECT, firestore: {
        rules: await readFile('firestore.rules', 'utf8')
    } });
    t.after(() => env.cleanup());
    const uids = ['exOwner', 'exGuest', 'exOther'];
    const databases = uids.map(uid => env.authenticatedContext(uid, {
        firebase: { sign_in_provider: 'anonymous' }
    }).firestore());
    const [a, b] = databases.map((db, index) => createRoomStore(db, sdk, uids[index]));
    await env.withSecurityRulesDisabled(ctx => sdk.setDoc(sdk.doc(ctx.firestore(), 'friendAccess', 'current'),
        { enabled: true, allowedUids: uids }));
    const room = await a.create({ ...createDefaultState(), matchFormat: 'BO3' });

    const finish = (state, winner = 'a') => {
        registerResult(state, winner);
        state.clockAt = Date.now();
        state.exResult = true;
        state.lastAction = { type: 'ex_win', id: randomId(), winner, msg: '合成試験' };
    };
    const update = async (actor, edit) => {
        const before = await actor.readMatch(room.id);
        const state = structuredClone(before.state);
        edit(state);
        return actor.update(room.id, before, state);
    };
    const start = state => {
        state.result = null;
        state.timerRunning = true;
        state.clockAt = Date.now();
        state.lastAction = { type: 'match_start', id: randomId(), turn: 'a', turnCount: 1 };
    };
    const denied = task => assert.rejects(task, { code: 'permission-denied' });
    const preRound = await a.readMatch(room.id);
    for (const [collection, path] of [['expansionRooms', room.id], ['expansionInvites', room.code]]) {
        await denied(() => sdk.getDocFromServer(sdk.doc(databases[0], collection, path)));
    }
    await denied(() => update(a, finish));
    await denied(() => update(a, state => { state.roundId = randomId(); }));
    await update(a, start);
    await denied(() => update(a, finish));
    await b.join(room.code);
    await denied(() => update(a, state => { finish(state); state.effects = 'deluxe'; }));
    await denied(() => update(a, state => { finish(state); state.matchWinsA++; }));
    await denied(() => update(a, state => { finish(state); state.lastAction.winner = 'b'; }));
    await denied(() => update(a, state => { finish(state); state.tools.yugioh.lpB--; }));
    const both = await a.readMatch(room.id);
    const attempt = (actor, winner) => {
        const state = structuredClone(both.state);
        finish(state, winner);
        return actor.update(room.id, both, state);
    };
    const results = await Promise.allSettled([attempt(a, 'a'), attempt(b, 'b')]);
    assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
    const actual = (await a.readMatch(room.id)).state;
    assert.equal(actual.matchWinsA + actual.matchWinsB, 1);
    assert.equal(actual.tools.yugioh.lpB, preRound.state.tools.yugioh.lpB);
    await denied(() => update(a, state => finish(state, 'a')));
    await update(b, start);
    await denied(() => update(a, start));
    await update(a, state => finish(state, actual.result));
    await denied(() => update(b, start));
    assert.equal((await b.readMatch(room.id)).state.exResult, true);
    const raw = sdk.doc(databases[2], 'expansion32Rooms', room.id, 'match', 'current');
    await denied(() => sdk.getDocFromServer(raw));
});
