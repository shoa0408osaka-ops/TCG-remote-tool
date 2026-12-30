import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { assertFails, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import * as sdk from 'firebase/firestore';
import { initializeApp, deleteApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, signInAnonymously } from 'firebase/auth';
import { createDefaultState } from '../match-state.js';
import { createRoomStore, DEMO_PROJECT } from '../room.js';

test('isolated Auth and Firestore enforce room, seat, state and media permissions', async t => {
    assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:8089');
    assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, '127.0.0.1:9099');
    const env = await initializeTestEnvironment({
        projectId: DEMO_PROJECT,
        firestore: { host: '127.0.0.1', port: 8089, rules: await readFile('firestore.rules', 'utf8') }
    });
    const apps = [];
    t.after(async () => { await Promise.all(apps.map(deleteApp)); await env.cleanup(); });
    async function client(name) {
        const app = initializeApp({ projectId: DEMO_PROJECT, apiKey: 'demo-only' }, name);
        apps.push(app);
        const auth = getAuth(app);
        connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
        const { user } = await signInAnonymously(auth);
        const db = sdk.getFirestore(app);
        sdk.connectFirestoreEmulator(db, '127.0.0.1', 8089);
        return { uid: user.uid, db, store: createRoomStore(db, sdk, user.uid) };
    }
    const [a, b, c] = await Promise.all(['a', 'b', 'c'].map(client));
    const first = await a.store.create(createDefaultState());
    const matchDoc = client => sdk.doc(client.db, 'recoveryRooms', first.id, 'match', 'current');
    const roomDoc = client => sdk.doc(client.db, 'recoveryRooms', first.id);
    const signal = (client, slot) => sdk.doc(client.db, 'recoveryRooms', first.id, 'media', slot);
    await assertFails(sdk.getDocFromServer(roomDoc(c)));
    await assertFails(sdk.getDocFromServer(matchDoc({ db: env.unauthenticatedContext().firestore() })));
    await assertFails(sdk.getDocsFromServer(sdk.collection(a.db, 'recoveryRooms')));
    await assertFails(sdk.getDocFromServer(sdk.doc(c.db, 'legacyRooms', 'other')));
    await assert.rejects(() => c.store.join('0'.repeat(32) + '.' + '1'.repeat(32)));
    assert.equal((await b.store.join(first.code)).side, 'b');
    assert.equal((await b.store.resume(first.id)).side, 'b');
    await assert.rejects(() => c.store.join(first.code));
    await assert.rejects(() => b.store.join(first.code));
    await assertFails(sdk.getDocFromServer(matchDoc(c)));
    await assertFails(sdk.updateDoc(roomDoc(b), { host: b.uid }));
    await assertFails(sdk.updateDoc(roomDoc(b), { expiresAt: sdk.Timestamp.fromMillis(Date.now() + 3600000) }));
    const race = await a.store.create(createDefaultState());
    const joining = await Promise.allSettled([b.store.join(race.code), c.store.join(race.code)]);
    assert.equal(joining.filter(value => value.status === 'fulfilled').length, 1);
    const third = await c.store.create(createDefaultState());
    await assert.rejects(() => b.store.resume(third.id));

    t.diagnostic('Seat, cross-room and authorization checks passed');
    const before = await a.store.readMatch(first.id);
    const nextA = structuredClone(before.state), nextB = structuredClone(before.state);
    nextA.tools.yugioh.lpB = 7500;
    nextB.tools.yugioh.lpA = 7600;
    await Promise.all([a.store.update(first.id, before, nextA), b.store.update(first.id, before, nextB)]);
    const next = await a.store.readMatch(first.id);
    assert.equal(next.revision, 0);
    assert.equal(next.state.tools.yugioh.lpA, 7600);
    assert.equal(next.state.tools.yugioh.lpB, 7500);
    await assert.rejects(() => a.store.update(first.id, before, nextA));
    await assertFails(a.store.update(first.id, next, { ...next.state, nameA: 'x'.repeat(100) }));
    const badCounter = structuredClone(next.state);
    badCounter.tools.loveca.heartsA = [0, 0, 0, 0, 0, 'text'];
    await assertFails(b.store.update(first.id, next, badCounter));
    t.diagnostic('Concurrent counters and shape validation passed');
    const configured = await a.store.update(first.id, next, { ...next.state, matchFormat: 'BO3' });
    const victory = { ...configured.state, result: 'a', matchWinsA: 1, timerRunning: false };
    const results = await Promise.allSettled([a.store.update(first.id, configured, victory), b.store.update(first.id, configured, victory)]);
    assert.equal(results.filter(value => value.status === 'fulfilled').length, 1);

    const ready = { session: '1'.repeat(32), target: null, sdp: null };
    await a.store.publish(first.id, 'a', ready);
    await b.store.publish(first.id, 'b', ready);
    await sdk.getDocFromServer(signal(b, 'a'));
    await assertFails(sdk.getDocFromServer(signal(c, 'a')));
    await assertFails(b.store.publish(first.id, 'a', ready));
    await assertFails(c.store.publish(first.id, 'b', ready));
    await b.store.close(first.id);
    await assertFails(sdk.getDocFromServer(matchDoc(a)));
    await assertFails(sdk.getDocFromServer(signal(a, 'b')));

    const expires = await a.store.create(createDefaultState());
    const [id, secret] = expires.code.split('.');
    await env.withSecurityRulesDisabled(async context => {
        const db = context.firestore();
        await sdk.updateDoc(sdk.doc(db, 'recoveryInvites', secret),
            { createdAt: sdk.Timestamp.fromMillis(Date.now() - 31 * 60000) });
    });
    await assert.rejects(() => b.store.join(expires.code));
    await env.withSecurityRulesDisabled(async context => {
        await sdk.updateDoc(sdk.doc(context.firestore(), 'recoveryRooms', id),
            { expiresAt: sdk.Timestamp.fromMillis(Date.now() - 1000) });
    });
    await assert.rejects(() => a.store.resume(id));
});
