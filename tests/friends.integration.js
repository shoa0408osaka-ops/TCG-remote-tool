import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import * as sdk from 'firebase/firestore';
import { createRoomStore, DEMO_PROJECT } from '../room.js';
import { createDefaultState } from '../match-state.js';

test('persistent gate enforces service eligibility, room boundaries and revocation', async t => {
    assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:8089');
    const env = await initializeTestEnvironment({ projectId: DEMO_PROJECT,
        firestore: { host: '127.0.0.1', port: 8089, rules: await readFile('firestore.rules', 'utf8') } });
    t.after(() => env.cleanup());
    await env.clearFirestore();
    const context = (uid, provider = 'anonymous') => env.authenticatedContext(uid, {
        firebase: { sign_in_provider: provider }
    }).firestore();
    const a = context('fixtureA'), b = context('fixtureB'), c = context('fixtureC'), d = context('fixtureD');
    const host = createRoomStore(a, sdk, 'fixtureA');
    const guest = createRoomStore(b, sdk, 'fixtureB');
    const friend = createRoomStore(c, sdk, 'fixtureC');
    const stranger = createRoomStore(d, sdk, 'fixtureD');
    const gatePath = db => sdk.doc(db, 'friendAccess', 'current');
    const valid = { enabled: true, allowedUids: ['fixtureA', 'fixtureB', 'fixtureC',
        ...Array.from({ length: 13 }, (_, i) => 'extraFixture' + i)] };
    const seed = value => env.withSecurityRulesDisabled(ctx => {
        const ref = gatePath(ctx.firestore());
        return value === null ? sdk.deleteDoc(ref) : sdk.setDoc(ref, value);
    });
    const denied = job => assert.rejects(job, { code: 'permission-denied' });
    await denied(() => host.create(createDefaultState()));
    await seed(valid);
    const numberedHost = createRoomStore(a, sdk, 'fixtureA', () => '0042');
    const codes = ['0042', '0318'];
    const numberedFriend = createRoomStore(c, sdk, 'fixtureC', () => codes.shift());
    const room = await numberedHost.create(createDefaultState());
    const alternative = await numberedFriend.create(createDefaultState());
    assert.equal(room.code, '0042');
    assert.equal(alternative.code, '0318');
    await denied(() => sdk.getDocsFromServer(sdk.collection(a, 'expansion40Invites')));

    const roster = db => sdk.doc(db, 'expansion40Rooms', room.id);
    const signal = { session: '1'.repeat(32), target: null, sdp: null };
    const media = db => sdk.doc(db, 'expansion40Rooms', room.id, 'media', 'a');
    const match = db => sdk.doc(db, 'expansion40Rooms', room.id, 'match', 'current');
    const outsiders = [d, context('fixtureA', 'password'), env.unauthenticatedContext().firestore()];
    for (const db of outsiders) {
        await denied(() => sdk.getDocFromServer(roster(db)));
        await denied(() => sdk.getDocFromServer(match(db)));
        await denied(() => sdk.getDocFromServer(media(db)));
    }
    await denied(() => stranger.join(room.code));
    await denied(() => stranger.create(createDefaultState()));
    await denied(() => stranger.publish(room.id, 'a', signal));
    await denied(() => sdk.updateDoc(roster(d), { closed: true }));
    await guest.join(room.code);
    await denied(() => friend.join(room.code));
    await denied(() => guest.join(room.code));
    await denied(() => friend.resume(room.id));
    await denied(() => friend.publish(room.id, 'a', signal));
    await denied(() => sdk.getDocFromServer(sdk.doc(a, 'legacyRooms', 'old')));
    const thirdRoom = await friend.create(createDefaultState());
    await denied(() => host.resume(thirdRoom.id));

    for (const db of [a, b, c, d]) {
        await denied(() => sdk.getDocFromServer(gatePath(db)));
        await denied(() => sdk.getDocsFromServer(sdk.collection(db, 'friendAccess')));
        await denied(() => sdk.setDoc(gatePath(db), valid));
        await denied(() => sdk.updateDoc(gatePath(db), { enabled: false }));
        await denied(() => sdk.deleteDoc(gatePath(db)));
    }

    const profiles = await host.readMatch(room.id);
    await denied(() => host.update(room.id, profiles, { ...profiles.state, deckB: 'not the host' }));
    await denied(() => guest.update(room.id, profiles, { ...profiles.state, deckA: 'not the guest' }));
    await denied(() => host.update(room.id, profiles, { ...profiles.state, deckA: 'x'.repeat(41) }));
    const profileUpdate = await host.update(room.id, profiles, { ...profiles.state, deckA: '<カード>', effects: 'deluxe' });
    assert.equal(profileUpdate.state.clockAt, profiles.state.clockAt);
    assert.equal((await guest.readMatch(room.id)).state.deckA, '<カード>');

    let series = await host.readMatch(room.id);
    series = await host.update(room.id, series, { ...series.state, matchFormat: 'BO3' });
    for (const score of [1, 2]) {
        const started = await host.update(room.id, series, { ...series.state, result: null, timerRunning: true,
            lastAction: { id: String(score + 4).repeat(32), type: 'match_start', turn: 'a', turnCount: 1 } });
        series = await host.update(room.id, started, { ...started.state,
            matchWinsA: score, result: 'a', timerRunning: false });
    }
    await denied(() => host.update(room.id, series, { ...series.state, result: null, timerRunning: true,
        lastAction: { id: '8'.repeat(32), type: 'match_start', turn: 'a', turnCount: 1 } }));
    await denied(() => host.update(room.id, series, { ...series.state, matchFormat: 'BO5' }));
    await host.update(room.id, series, { ...series.state, result: null, matchWinsA: 0, lastAction: null });

    const baseline = await host.readMatch(room.id);
    const change = structuredClone(baseline.state);
    change.tools.yugioh.lpA = 7300;
    change.tools.mtg.lifeB = 14;
    change.tools.loveca.noteCountA = 1;
    change.lastAction = { id: '2'.repeat(32), type: 'banner', msg: 'fixture', mode: 'phase' };
    await host.update(room.id, baseline, change);
    assert.equal((await guest.readMatch(room.id)).state.tools.mtg.lifeB, 14);
    await host.publish(room.id, 'a', signal);
    await guest.publish(room.id, 'b', signal);
    await sdk.getDocFromServer(media(b));

    let active, failure;
    const started = new Promise(resolve => { active = resolve; });
    const failed = new Promise(resolve => { failure = resolve; });
    const stop = guest.watchRoom(room.id, snapshot => {
        if (!snapshot.metadata.fromCache && snapshot.exists()) active();
    }, failure);
    t.after(stop);
    await started;
    await seed({ ...valid, allowedUids: valid.allowedUids.filter(uid => uid !== 'fixtureB') });
    await denied(() => guest.confirmAccess(room.id));
    await denied(() => host.confirmAccess(room.id, 'b'));
    await denied(() => host.publish(room.id, 'a', signal));
    await denied(() => guest.publish(room.id, 'b', signal));
    await denied(() => sdk.getDocFromServer(match(context('fixtureB'))));
    const listenerError = await Promise.race([failed, delay(2500)]);
    if (listenerError) assert.equal(listenerError.code, 'permission-denied');
    t.diagnostic(listenerError
        ? 'Open subscription delivered permission-denied after revocation'
        : 'Idle emulator subscription did not notify within 2.5s; server recheck and fresh subscription denied');
    stop();
    assert.equal((await host.resume(room.id)).side, 'a');

    for (const malformed of [null, {}, { ...valid, enabled: false }, { ...valid, enabled: 'true' },
        { ...valid, allowedUids: 'fixtureA' }, { ...valid, allowedUids: ['fixtureA', 123] },
        { ...valid, allowedUids: ['fixtureA', 'a,b'] }, { ...valid, allowedUids: ['fixtureA', ''] },
        { ...valid, allowedUids: [...valid.allowedUids, 'overLimit'] }, { ...valid, expiresAt: 1 }]) {
        await seed(malformed);
        await denied(() => host.confirmAccess(room.id));
        await denied(() => host.create(createDefaultState()));
        await denied(() => sdk.updateDoc(roster(a), { closed: true }));
    }
    await seed(valid);
    await guest.close(room.id);
    await denied(() => host.confirmAccess(room.id));
    await denied(() => guest.join(room.code));
    const reused = await numberedHost.create(createDefaultState());
    assert.equal(reused.code, room.code);
    assert.notEqual(reused.id, room.id);
    assert.equal((await friend.join(reused.code)).id, reused.id);
    await denied(() => guest.resume(room.id));
    await denied(() => guest.resume(reused.id));
    const left = ['6204', '6205'], right = ['6204', '6206'];
    const simultaneous = await Promise.all([
        createRoomStore(a, sdk, 'fixtureA', () => left.shift()).create(createDefaultState()),
        createRoomStore(c, sdk, 'fixtureC', () => right.shift()).create(createDefaultState())
    ]);
    assert.equal(simultaneous.filter(result => result.code === '6204').length, 1);
    assert.notEqual(simultaneous[0].code, simultaneous[1].code);
});
