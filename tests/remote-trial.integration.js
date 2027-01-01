import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import * as sdk from 'firebase/firestore';
import { createRoomStore, DEMO_PROJECT } from '../room.js';
import { createDefaultState } from '../match-state.js';
import { trialRules } from '../scripts/remote-trial.mjs';

test('remote trial allows only the two registered anonymous users while the gate is open', async t => {
    assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:8089');
    const env = await initializeTestEnvironment({
        projectId: DEMO_PROJECT,
        firestore: { host: '127.0.0.1', port: 8089, rules: await trialRules() }
    });
    t.after(() => env.cleanup());
    await env.clearFirestore();
    const client = (uid, provider = 'anonymous') => env.authenticatedContext(uid, {
        firebase: { sign_in_provider: provider }
    }).firestore();
    const [a, b, c, nonAnonymous, unauth] = [client('a'), client('b'), client('c'),
        client('a', 'password'), env.unauthenticatedContext().firestore()];
    const host = createRoomStore(a, sdk, 'a');
    const guest = createRoomStore(b, sdk, 'b');
    const stranger = createRoomStore(c, sdk, 'c');
    const gate = db => sdk.doc(db, 'remoteTrial', 'window');
    const expires = sdk.Timestamp.fromMillis(Date.now() + 30 * 60_000);
    const allowed = { enabled: true, closesAt: expires, allowedUids: ['a', 'b'] };
    const seed = value => env.withSecurityRulesDisabled(context =>
        value === null ? sdk.deleteDoc(gate(context.firestore())) : sdk.setDoc(gate(context.firestore()), value));
    const denied = action => assert.rejects(action, { code: 'permission-denied' });
    await denied(() => host.create(createDefaultState()));
    await seed(allowed);

    const room = await host.create(createDefaultState());
    const invite = db => sdk.doc(db, 'expansion40Invites', room.code);
    const match = db => sdk.doc(db, 'expansion40Rooms', room.id, 'match', 'current');
    const roster = db => sdk.doc(db, 'expansion40Rooms', room.id);
    for (const outsider of [c, nonAnonymous, unauth]) {
        await denied(() => sdk.getDocFromServer(invite(outsider)));
        await denied(() => sdk.getDocFromServer(match(outsider)));
        await denied(() => sdk.updateDoc(roster(outsider), { guest: 'c' }));
    }
    await denied(() => stranger.create(createDefaultState()));
    await denied(() => stranger.join(room.code));
    await denied(() => sdk.getDocFromServer(roster(b)));
    await guest.join(room.code);
    assert.equal((await guest.resume(room.id)).side, 'b');
    await denied(() => sdk.updateDoc(roster(b), { host: 'b' }));
    await denied(() => guest.join(room.code));
    const state = await host.readMatch(room.id);
    const both = structuredClone(state.state);
    both.nameA = 'A';
    both.tools.yugioh.lpA = 7000;
    both.tools.yugioh.lpB = 6000;
    await host.update(room.id, state, both);
    const guestView = await guest.readMatch(room.id);
    assert.equal(guestView.state.tools.yugioh.lpA, 7000);
    assert.equal(guestView.state.tools.yugioh.lpB, 6000);
    await guest.update(room.id, guestView, { ...guestView.state, nameB: 'B' });
    assert.equal((await host.readMatch(room.id)).state.nameB, 'B');

    // Match start immediately followed by a counter + shared event transaction.
    // Use a fresh baseline to distinguish rule-budget failures from client races.
    const config = await host.readMatch(room.id);
    const start = await host.update(room.id, config, {
        ...config.state, gameTitle: 'loveca', matchFormat: 'BO3', turnCountA: 1, clockAt: Date.now(),
        lastAction: { id: '2'.repeat(32), type: 'match_start', turn: 'a', turnCount: 1 }
    });
    const scoring = structuredClone(start.state);
    scoring.tools.loveca.noteCountA = 1;
    scoring.lastAction = { id: '3'.repeat(32), type: 'banner', msg: 'A 1 ー 0 B', mode: 'phase' };
    await host.update(room.id, start, scoring);
    const scored = await guest.readMatch(room.id);
    assert.equal(scored.state.tools.loveca.noteCountA, 1);
    assert.equal(scored.state.lastAction.type, 'banner');
    const signal = { session: '1'.repeat(32), target: null, sdp: null };
    await host.publish(room.id, 'a', signal);
    await guest.publish(room.id, 'b', signal);
    await sdk.getDocFromServer(sdk.doc(b, 'expansion40Rooms', room.id, 'media', 'a'));
    await denied(() => guest.publish(room.id, 'a', signal));

    for (const db of [a, b, c, nonAnonymous, unauth]) {
        await denied(() => sdk.getDocFromServer(gate(db)));
        await denied(() => sdk.getDocsFromServer(sdk.collection(db, 'remoteTrial')));
        await denied(() => sdk.setDoc(gate(db), allowed));
        await denied(() => sdk.updateDoc(gate(db), { enabled: false }));
        await denied(() => sdk.deleteDoc(gate(db)));
    }
    for (const closed of [
        { ...allowed, enabled: false }, { ...allowed, closesAt: sdk.Timestamp.fromMillis(Date.now() - 60_000) },
        null, {}, { ...allowed, enabled: 'true' }, { ...allowed, closesAt: 'later' },
        { ...allowed, allowedUids: 'a,b' }, { ...allowed, allowedUids: ['a'] },
        { ...allowed, allowedUids: ['a', 2] }, { ...allowed, allowedUids: ['a', 'a'] },
        { ...allowed, allowedUids: ['a', 'b', 'c'] }, { ...allowed, allowedUids: ['a', ''] },
        { ...allowed, extra: true }, { ...allowed, allowedUids: ['c', 'another'] }
    ]) {
        await seed(closed);
        await denied(() => sdk.getDocFromServer(match(a)));
        await denied(() => sdk.getDocsFromServer(sdk.collection(a, 'expansion40Rooms', room.id, 'tools')));
        await denied(() => sdk.updateDoc(roster(b), { closed: true }));
        await denied(() => guest.publish(room.id, 'b', signal));
    }
    const deadline = Date.now() + 6000;
    await seed({ ...allowed, closesAt: sdk.Timestamp.fromMillis(deadline) });
    await sdk.getDocFromServer(match(a));
    await delay(Math.max(0, deadline - Date.now()) + 500);
    await denied(() => guest.publish(room.id, 'b', signal));
    await denied(() => sdk.getDocFromServer(match(client('a'))));

    await seed(allowed);
    await guest.close(room.id);
    await denied(() => sdk.getDocFromServer(match(a)));
});
