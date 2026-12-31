import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { clockValues } from '../clock.js';
import { createRequire } from 'node:module';
import test from 'node:test';
import { assertFails, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import * as sdk from 'firebase/firestore';
import { initializeApp, deleteApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, signInAnonymously } from 'firebase/auth';
import { createDefaultState } from '../match-state.js';
import { awaitLobbyResult, createRoomStore, DEMO_PROJECT } from '../room.js';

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
    await env.withSecurityRulesDisabled(context => sdk.setDoc(
        sdk.doc(context.firestore(), 'friendAccess', 'current'),
        { enabled: true, allowedUids: [a.uid, b.uid, c.uid] }));

    const first = await a.store.create(createDefaultState());
    const matchDoc = client => sdk.doc(client.db, 'expansion32Rooms', first.id, 'match', 'current');
    const roomDoc = client => sdk.doc(client.db, 'expansion32Rooms', first.id);
    const signal = (client, slot) => sdk.doc(client.db, 'expansion32Rooms', first.id, 'media', slot);
    await assertFails(sdk.getDocFromServer(roomDoc(c)));
    await assertFails(sdk.getDocFromServer(matchDoc({ db: env.unauthenticatedContext().firestore() })));
    await assertFails(sdk.getDocsFromServer(sdk.collection(a.db, 'expansion32Rooms')));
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
    await assertFails(a.store.update(first.id, next, { ...next.state, extra: true }));
    await assertFails(a.store.update(first.id, next, { ...next.state, timerASec: -1 }));
    await assertFails(a.store.update(first.id, next, { ...next.state,
        lastAction: { id: '1'.repeat(32), type: 'dice', value: 7 } }));
    const timeup = await a.store.update(first.id, next, { ...next.state, timerMode: 'countdown',
        timerSharedSec: 0, result: 'timeup', timerRunning: false, clockAt: Date.now(),
        lastAction: { id: '1'.repeat(32), type: 'timeup', msg: 'タイムアップ！', mode: 'phase' } });
    assert.equal((await b.store.readMatch(first.id)).state.result, 'timeup');
    const reset = await a.store.update(first.id, timeup, { ...timeup.state, result: null,
        lastAction: null, timerMode: 'countup', timerRunning: true, clockAt: Date.now() });
    t.diagnostic('Concurrent counters and shape validation passed');
    const configured = await a.store.update(first.id, reset, { ...reset.state, matchFormat: 'BO3' });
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

    let warn;
    const warning = new Promise(resolve => { warn = resolve; });
    await sdk.disableNetwork(a.db);
    let creates = 0;
    const late = awaitLobbyResult(() => { creates++; return a.store.create(createDefaultState()); }, warn, 5);
    await warning;
    await sdk.enableNetwork(a.db);
    const originalRoom = await late;
    assert.equal(creates, 1);
    assert.equal((await a.store.resume(originalRoom.id)).code, originalRoom.code);
    await a.store.close(originalRoom.id);
    t.diagnostic('Delayed create resumed the original room after network restoration');

    // Count calls observed at the SDK boundary. Subscription deliveries and
    // transaction retries are separate from backend RPCs and billable reads.
    const stats = { batches: 0, transactions: 0, attempts: 0, txReads: 0, requestedWrites: 0,
        directReads: 0, deliveries: 0, deliveredDocs: 0, writeJsonBytes: 0, deliveredJsonBytes: 0, signalingPayloadBytes: 0 };
    // Observe the Node SDK transport actually used by this demo run. Count
    // calls without logging document paths, auth tokens or payloads.
    const { Channel } = createRequire(import.meta.url)('@grpc/grpc-js');
    const createCall = Channel.prototype.createCall;
    stats.grpcCalls = 0;
    Channel.prototype.createCall = function (method, ...args) {
        if (method.startsWith('/google.firestore.v1.Firestore/')) stats.grpcCalls++;
        return createCall.call(this, method, ...args);
    };
    t.after(() => { Channel.prototype.createCall = createCall; });
    const instrumented = {
        ...sdk,
        getDocFromServer(ref) {
            stats.directReads++;
            return sdk.getDocFromServer(ref);
        },
        async getDocsFromServer(ref) {
            const result = await sdk.getDocsFromServer(ref);
            stats.directReads += result.size;
            return result;
        },
        writeBatch(db) {
            const batch = sdk.writeBatch(db);
            return {
                set(ref, value) { stats.requestedWrites++; stats.writeJsonBytes += Buffer.byteLength(JSON.stringify(value)); batch.set(ref, value); },
                commit() { stats.batches++; return batch.commit(); }
            };
        },
        runTransaction(db, operation) {
            stats.transactions++;
            return sdk.runTransaction(db, tx => {
                stats.attempts++;
                return operation({
                    get(ref) { stats.txReads++; return tx.get(ref); },
                    set(ref, value) { stats.requestedWrites++; stats.writeJsonBytes += Buffer.byteLength(JSON.stringify(value)); tx.set(ref, value); },
                    update(ref, value) { stats.requestedWrites++; stats.writeJsonBytes += Buffer.byteLength(JSON.stringify(value)); tx.update(ref, value); }
                });
            });
        },
        onSnapshot(ref, options, next, error) {
            return sdk.onSnapshot(ref, options, snap => {
                if (!snap.metadata.fromCache && !snap.metadata.hasPendingWrites) {
                    stats.deliveries++;
                    const docs = snap.docs ?? (snap.exists() ? [snap] : []);
                    stats.deliveredDocs += docs.length;
                    stats.deliveredJsonBytes += docs.reduce((total, doc) => total + Buffer.byteLength(JSON.stringify(doc.data())), 0);
                }
                next(snap);
            }, error);
        }
    };
    const measure = (label, baseline) => {
        const delta = Object.fromEntries(Object.entries(stats).map(([key, count]) => [key, count - (baseline[key] ?? 0)]));
        t.diagnostic(label + ' ' + JSON.stringify(delta));
        return { ...stats };
    };
    const host = createRoomStore(a.db, instrumented, a.uid);
    const guest = createRoomStore(b.db, instrumented, b.uid);
    const simulated = await host.create({ ...createDefaultState(), matchFormat: 'BO3' });
    await guest.join(simulated.code);
    let baseline = measure('representative setup', {});
    const observed = [];
    let observerError;
    const watch = () => guest.watchMatch(simulated.id, value => {
        if (value) observed.push(value);
    }, error => { observerError = error; });
    const waitFor = async predicate => {
        for (let attempt = 0; attempt < 100 && !predicate(); attempt++) {
            if (observerError) throw observerError;
            await new Promise(resolve => setTimeout(resolve, 40));
        }
        assert.ok(predicate(), 'Server snapshot did not reach the expected state');
    };
    let unsubscribe = watch();
    try {
        await waitFor(() => observed.length > 0);
        for (let index = 0; index < 6; index++) {
            const source = observed.at(-1);
            const updated = structuredClone(source.state);
            updated.tools.yugioh.lpB -= 100;
            await (index % 2 === 0 ? host : guest).update(simulated.id, source, updated);
            await waitFor(() => observed.at(-1).state.tools.yugioh.lpB === updated.tools.yugioh.lpB);
        }
        const current = observed.at(-1);
        const finished = structuredClone(current.state);
        finished.tools.yugioh.lpB = 0;
        finished.result = 'a';
        finished.matchWinsA = 1;
        finished.timerRunning = false;
        await host.update(simulated.id, current, finished);
        await waitFor(() => observed.at(-1).state.result === 'a');
        assert.ok(observed.filter(frame => frame.state.result === 'a')
            .every(frame => frame.state.tools.yugioh.lpB === 0));
        assert.deepEqual([...new Set(observed.map(frame => frame.toolVersions.yugioh ?? 0))],
            [0, 1, 2, 3, 4, 5, 6, 7]);
        baseline = measure('representative six counters and atomic victory', baseline);

        // Synthetic payload size is reported separately from WebRTC and wire size.
        for (const [store, side] of [[host, 'a'], [guest, 'b']]) {
            const message = { session: '2'.repeat(32), target: '3'.repeat(32), sdp: 'synthetic signaling fixture' };
            stats.signalingPayloadBytes += Buffer.byteLength(JSON.stringify(message));
            await store.publish(simulated.id, side, message);
        }
        baseline = measure('representative signaling', baseline);

        unsubscribe();
        await sdk.disableNetwork(b.db);
        await sdk.enableNetwork(b.db);
        await guest.resume(simulated.id);
        const oldCount = observed.length;
        unsubscribe = watch();
        await waitFor(() => observed.length > oldCount);
        assert.equal(observed.at(-1).state.tools.yugioh.lpB, 0);
        measure('representative reconnect', baseline);
    } finally {
        unsubscribe();
    }
    await guest.close(simulated.id);

    const seconds = Number(process.env.TCG_LONG_RUN_SECONDS ?? 0);
    if (seconds) {
        assert.ok(Number.isInteger(seconds) && seconds >= 60 && seconds <= 1800);
        const endurance = await host.create(createDefaultState());
        await guest.join(endurance.code);
        const latest = [null, null];
        const stop = [host, guest].map((participant, index) =>
            participant.watchMatch(endurance.id, value => { if (value) latest[index] = value; },
                error => { observerError = error; }));
        const count = Math.floor(seconds / 3);
        try {
            await waitFor(() => latest.every(Boolean));
            const measurement = { ...stats };
            const started = performance.now();
            for (let index = 0; index < count; index++) {
                const participant = index % 2;
                const source = latest[participant];
                const state = structuredClone(source.state);
                state.tools.yugioh.countersA[0]++;
                await [host, guest][participant].update(endurance.id, source, state);
                await waitFor(() => latest.every(frame => frame.state.tools.yugioh.countersA[0] === index + 1));
                // Simulate both displays ticking every 200 ms between operations.
                // Clock rendering itself must add no Firestore writes.
                const writes = stats.requestedWrites;
                const next = started + (index + 1) * 3000;
                while (performance.now() < next) {
                    for (const frame of latest) clockValues(frame.state);
                    await delay(Math.min(200, Math.max(1, next - performance.now())));
                }
                assert.equal(stats.requestedWrites, writes);
            }
            assert.ok((performance.now() - started) / 1000 >= count * 3 - 0.1);
            t.diagnostic('endurance elapsedSeconds=' + Math.round((performance.now() - started) / 1000)
                + ' alternatingOperations=' + count);
            measure('endurance two participants and local clock rendering', measurement);
        } finally {
            stop.forEach(unsubscribe => unsubscribe());
            await host.close(endurance.id);
        }
    }

    const expires = await a.store.create(createDefaultState());
    const { id, code: secret } = expires;
    await env.withSecurityRulesDisabled(async context => {
        const db = context.firestore();
        await sdk.updateDoc(sdk.doc(db, 'expansion32Invites', secret),
            { createdAt: sdk.Timestamp.fromMillis(Date.now() - 31 * 60000) });
    });
    await assert.rejects(() => b.store.join(expires.code));
    assert.equal((await a.store.resume(id)).code, '');
    await env.withSecurityRulesDisabled(async context => {
        await sdk.updateDoc(sdk.doc(context.firestore(), 'expansion32Rooms', id),
            { expiresAt: sdk.Timestamp.fromMillis(Date.now() - 1000) });
    });
    await assert.rejects(() => a.store.resume(id));
});
