import { approvedOnline } from './online-config.js';
import { createInitialTools, reconcileState, sameMatchValue } from './match-state.js';

export const DEMO_PROJECT = 'demo-tcg-recovery';
const ROOM_TTL_MS = 12 * 60 * 60 * 1000;
const INVITE_TTL = 30 * 60;
const ID = /^[0-9a-f]{32}$/;

export function randomId() {
    return Array.from(crypto.getRandomValues(new Uint8Array(16)), value =>
        value.toString(16).padStart(2, '0')).join('');
}

export function parseInvite(value) {
    const code = value.trim();
    if (!/^[0-9]{4}$/.test(code)) throw new Error('4桁のルームIDを確認してください');
    return code;
}

export function randomRoomCode() {
    const entropy = new Uint16Array(1);
    do { crypto.getRandomValues(entropy); } while (entropy[0] >= 60000);
    return String(entropy[0] % 10000).padStart(4, '0');
}

export function onlineMode(location) {
    return ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)
        && new URLSearchParams(location.search).get('emulator') === '1';
}

// A slow acknowledgement is still an in-flight write. Its caller keeps the
// lobby locked until the actual result arrives.
export async function awaitLobbyResult(operation, onSlow, warnAfterMs = 22000) {
    const timer = setTimeout(onSlow, warnAfterMs);
    try {
        return await operation();
    } finally {
        clearTimeout(timer);
    }
}

export function isCurrentMatch(previous, next) {
    return !previous || (next.revision >= previous.revision
        && Object.entries(previous.toolVersions).every(([title, version]) =>
            (next.toolVersions[title] ?? 0) >= version));
}

// A successful transaction can arrive before its listener update. Preserve any
// newer metadata or counters the listeners have already confirmed.
export function applyMatchAcknowledgement(current, acknowledged) {
    const metadata = acknowledged.revision > current.revision ? acknowledged : current;
    const tools = { ...current.state.tools };
    const toolVersions = { ...current.toolVersions };
    for (const [title, version] of Object.entries(acknowledged.toolVersions)) {
        if (version > (toolVersions[title] ?? 0)) {
            tools[title] = acknowledged.state.tools[title];
            toolVersions[title] = version;
        }
    }
    return { revision: metadata.revision, state: { ...metadata.state, tools }, toolVersions };
}

export function createRoomStore(db, sdk, uid, allocateCode = randomRoomCode) {
    const { doc, collection, getDocFromServer, getDocsFromServer, runTransaction, writeBatch, serverTimestamp,
        Timestamp, onSnapshot, onSnapshotsInSync } = sdk;
    const room = id => doc(db, 'expansion40Rooms', id);
    const invitation = secret => doc(db, 'expansion40Invites', secret);
    const match = id => doc(db, 'expansion40Rooms', id, 'match', 'current');
    const signal = (id, side) => doc(db, 'expansion40Rooms', id, 'media', side);
    const tool = (id, title) => doc(db, 'expansion40Rooms', id, 'tools', title);
    const titles = Object.keys(createInitialTools());

    function combineMatch(snapshot, toolDocuments) {
        const data = snapshot.data();
        if (!data) throw new Error('ルームに参加できません');
        const tools = createInitialTools();
        const toolVersions = {};
        for (const item of toolDocuments) {
            if (!titles.includes(item.id)) continue;
            const { values, version } = item.data();
            tools[item.id] = values;
            toolVersions[item.id] = version;
        }
        return { revision: data.revision, toolVersions, state: { ...data.state, tools } };
    }

    async function resume(id) {
        if (!ID.test(id)) throw new Error('ルームを確認してください');
        const snapshot = await getDocFromServer(room(id));
        if (!snapshot.exists()) throw new Error('ルームに参加できません');
        const data = snapshot.data();
        if (data.closed || data.expiresAt.toMillis() <= Date.now()) throw new Error('ルームは終了しました');
        const side = data.host === uid ? 'a' : data.guest === uid ? 'b' : null;
        if (!side) throw new Error('ルームに参加できません');
        const result = { id, side, code: '' };
        if (side === 'a' && !data.guest && /^[0-9]{4}$/.test(data.invite)) {
            try {
                const current = (await getDocFromServer(invitation(data.invite))).data();
                if (current?.room === id) {
                    result.code = data.invite;
                    result.codeExpiresAt = current.createdAt.toMillis() + INVITE_TTL * 1000;
                }
            } catch (error) {
                if (error.code !== 'permission-denied') throw error;
            }
        }
        return result;
    }

    async function readMatch(id) {
        const snap = await getDocFromServer(match(id));
        const tools = await getDocsFromServer(collection(db, 'expansion40Rooms', id, 'tools'));
        return combineMatch(snap, tools.docs);
    }

    return {
        uid,
        async create(state) {
            const id = randomId();
            const { tools, ...matchState } = state;
            for (let attempt = 0; attempt < 5; attempt++) {
                const code = allocateCode();
                const startedAt = Date.now();
                const tx = writeBatch(db);
                tx.set(room(id), { host: uid, guest: null, invite: code,
                    expiresAt: Timestamp.fromMillis(Date.now() + ROOM_TTL_MS), closed: false });
                tx.set(invitation(code), { room: id, createdAt: serverTimestamp(), guest: null });
                tx.set(match(id), { revision: 0, state: { ...matchState, clockAt: Date.now() }, changedAt: serverTimestamp() });
                try {
                    await tx.commit();
                    return { id, side: 'a', code, codeExpiresAt: startedAt + INVITE_TTL * 1000 };
                } catch (error) {
                    if (error.code !== 'permission-denied' || attempt === 4) throw error;
                }
            }
        },
        async join(input) {
            const code = parseInvite(input);
            let expectedRoom;
            await runTransaction(db, async tx => {
                const ref = invitation(code);
                const data = (await tx.get(ref)).data();
                if (!data || !ID.test(data.room) || data.guest !== null
                    || data.createdAt.seconds + INVITE_TTL <= Date.now() / 1000
                    || (expectedRoom && expectedRoom !== data.room)) {
                    throw new Error('ルームIDは無効、使用済み、または期限切れです');
                }
                expectedRoom = data.room;
                tx.update(room(expectedRoom), { guest: uid });
                tx.update(ref, { guest: uid });
            });
            return { id: expectedRoom, side: 'b', code: '' };
        },
        resume,
        // A fresh server check also covers a quiet room with no recent listener events.
        confirmAccess(id, peerSide) {
            return runTransaction(db, tx => tx.get(peerSide ? signal(id, peerSide) : room(id)), { maxAttempts: 1 });
        },
        async close(id) {
            await runTransaction(db, async tx => {
                tx.update(room(id), { closed: true });
            });
        },
        readMatch,
        async update(id, before, proposed) {
            const { tools, ...state } = proposed;
            const { tools: oldTools } = before.state;
            const action = state.lastAction;
            if (action?.type === 'match_start' && !sameMatchValue(action, before.state.lastAction)) {
                state.roundId = action.id;
                state.exResult = false;
            } else if (state.gameTitle !== before.state.gameTitle
                || action?.type === 'match_reset' && !sameMatchValue(action, before.state.lastAction)) {
                state.roundId = null;
                state.exResult = false;
            }
            proposed = { ...state, tools };
            const changed = titles.filter(title => !sameMatchValue(oldTools[title], tools[title]));
            try {
                return await runTransaction(db, async tx => {
                    const ref = match(id);
                    const snapshot = await tx.get(ref);
                    if (!snapshot.exists()) throw new Error('ルームに参加できません');
                    const current = snapshot.data();
                    if (current.revision !== before.revision) {
                        throw new Error('同時操作がありました。最新状態で再操作してください');
                    }
                    const documents = await Promise.all(changed.map(title => tx.get(tool(id, title))));
                    const currentTools = structuredClone(oldTools);
                    for (const doc of documents) {
                        if (doc.exists()) currentTools[doc.id] = doc.data().values;
                    }
                    const concurrent = { ...current.state, tools: currentTools };
                    const accepted = reconcileState(before.state, proposed, concurrent);
                    const metadataChanged = !sameMatchValue(current.state, state);
                    const revision = current.revision + (metadataChanged ? 1 : 0);
                    const toolVersions = {};
                    for (const [index, title] of changed.entries()) {
                        const version = (documents[index].data()?.version ?? 0) + 1;
                        toolVersions[title] = version;
                        tx.set(tool(id, title), { context: revision, version, values: accepted.tools[title] });
                    }
                    if (metadataChanged) tx.update(ref, { revision, state, changedAt: serverTimestamp() });
                    return { revision, state: accepted, toolVersions };
                });
            } catch (error) {
                // The version rule can reject a stale commit before the SDK
                // retries it as a transaction conflict. Classify only after an
                // authorized read shows the edit's baseline is actually stale.
                if (error.code === 'permission-denied') {
                    const fresh = await readMatch(id).catch(() => null);
                    if (fresh) {
                        if (fresh.revision !== before.revision) {
                            throw new Error('同時操作がありました。最新状態で再操作してください');
                        }
                        const relevantTools = { ...oldTools };
                        for (const title of changed) relevantTools[title] = fresh.state.tools[title];
                        reconcileState(before.state, proposed, { ...fresh.state, tools: relevantTools });
                    }
                }
                throw error;
            }
        },
        watchRoom(id, next, error) {
            return onSnapshot(room(id), { includeMetadataChanges: true }, next, error);
        },
        watchMatch(id, next, error) {
            const pending = snap => snap.metadata.hasPendingWrites && !snap.metadata.fromCache;
            let metadata, counters;
            function emit() {
                if (!metadata || !counters) {
                    next(null);
                    return;
                }
                if (counters.docs.some(doc => doc.data().context > metadata.data().revision)) return;
                next(combineMatch(metadata, counters.docs));
            }
            const stopMatch = onSnapshot(match(id), { includeMetadataChanges: true }, snap => {
                if (pending(snap)) return;
                metadata = !snap.metadata.fromCache && snap.exists() ? snap : null;
            }, error);
            const stopTools = onSnapshot(collection(db, 'expansion40Rooms', id, 'tools'),
                { includeMetadataChanges: true }, snap => {
                    if (pending(snap)) return;
                counters = !snap.metadata.fromCache ? snap : null;
                }, error);
            // Firestore calls this after the listeners affected by an event have
            // fired, so a transaction changing both documents is rendered once.
            const stopBarrier = onSnapshotsInSync(db, emit);
            return () => { stopBarrier(); stopMatch(); stopTools(); };
        },
        watchSignal(id, side, next, error) {
            return onSnapshot(signal(id, side), { includeMetadataChanges: true }, next, error);
        },
        publish(id, side, data) {
            return runTransaction(db, async tx => {
                tx.set(signal(id, side), { ...data, writtenAt: serverTimestamp() });
            });
        }
    };
}

export function onlineTarget(location) {
    const isLoopback = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
    if (isLoopback) return onlineMode(location) ? 'emulator' : null;
    if (new URLSearchParams(location.search).has('emulator')) return null;
    if (!approvedOnline || location.protocol !== 'https:') return null;
    return location.origin === approvedOnline.origin
        && approvedOnline.pathPrefix.endsWith('/')
        && location.pathname.startsWith(approvedOnline.pathPrefix)
        ? 'approved' : null;
}

export async function connectRoom(location) {
    const target = onlineTarget(location);
    if (!target) throw new Error('この環境ではオンライン利用は無効です');
    const version = 'https://www.gstatic.com/firebasejs/11.6.1/';
    const [apps, authentication, firestore] = await Promise.all([
        import(version + 'firebase-app.js'), import(version + 'firebase-auth.js'),
        import(version + 'firebase-firestore.js')
    ]);
    const isDemo = target === 'emulator';
    const name = isDemo ? DEMO_PROJECT : 'approved-tcg-recovery';
    const config = isDemo ? { projectId: DEMO_PROJECT, apiKey: 'demo-only' } : approvedOnline.firebase;
    const app = apps.getApps().find(item => item.name === name) ?? apps.initializeApp(config, name);
    const auth = authentication.getAuth(app);
    const db = isDemo && !demoDatabase
        ? firestore.initializeFirestore(app, { experimentalForceLongPolling: true,
            experimentalLongPollingOptions: { timeoutSeconds: 5 } })
        : firestore.getFirestore(app);
    if (isDemo) demoDatabase = db;
    if (isDemo && !auth.emulatorConfig) authentication.connectAuthEmulator(auth, 'http://127.0.0.1:9099');
    if (isDemo && !connectedDatabases.has(db)) {
        firestore.connectFirestoreEmulator(db, '127.0.0.1', 8089);
        connectedDatabases.add(db);
    }
    await auth.authStateReady();
    const user = auth.currentUser ?? (await authentication.signInAnonymously(auth)).user;
    const store = createRoomStore(db, firestore, user.uid);
    return { ...store, projectId: config.projectId, iceServers: isDemo ? [] : approvedOnline.iceServers ?? [] };
}

const connectedDatabases = new WeakSet();
let demoDatabase;
