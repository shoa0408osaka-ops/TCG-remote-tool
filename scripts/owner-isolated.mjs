import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { initializeApp, deleteApp } from 'firebase/app';
import * as auth from 'firebase/auth';
import * as firestore from 'firebase/firestore';
import { approvedOnline } from '../online-config.js';
import { DEMO_PROJECT, createRoomStore, onlineTarget } from '../room.js';
import { createDefaultState } from '../match-state.js';

const origin = 'http://127.0.0.1:8000';
const emulatorUrl = new URL('/index.html?emulator=1', origin);
const config = JSON.parse(await readFile(new URL('../firebase.json', import.meta.url), 'utf8'));
if (DEMO_PROJECT !== 'demo-tcg-recovery' || approvedOnline !== null
    || onlineTarget(emulatorUrl) !== 'emulator'
    || onlineTarget(new URL('/index.html', origin)) !== null
    || config.emulators?.auth?.host !== '127.0.0.1' || config.emulators.auth.port !== 9099
    || config.emulators?.firestore?.host !== '127.0.0.1' || config.emulators.firestore.port !== 8089) {
    throw Error('The approved demo-only configuration is required.');
}

async function setDemoFriends(allowedUids) {
    const env = await initializeTestEnvironment({
        projectId: DEMO_PROJECT, firestore: { host: '127.0.0.1', port: 8089 }
    });
    try {
        await env.withSecurityRulesDisabled(context => firestore.setDoc(
            firestore.doc(context.firestore(), 'friendAccess', 'current'),
            { enabled: allowedUids.length > 0, allowedUids }));
    } finally {
        await env.cleanup();
    }
}

if (process.argv[2] === 'register') {
    process.stdin.setEncoding('utf8');
    let input = '';
    for await (const chunk of process.stdin) input += chunk;
    const UIDs = input.trim().split(/\s+/);
    if (UIDs.length !== 2 || new Set(UIDs).size !== 2 || UIDs.some(uid => !/^[A-Za-z0-9_-]{1,128}$/.test(uid))) {
        throw Error('Enter the two distinct local browser UIDs.');
    }
    await setDemoFriends(UIDs);
    console.log('Two demo browser profiles registered locally.');
} else if (process.argv[2] === 'warmup') {
    const app = initializeApp({ projectId: DEMO_PROJECT, apiKey: 'demo-only' }, 'owner-warmup');
    try {
        const identity = auth.getAuth(app);
        const db = firestore.getFirestore(app);
        auth.connectAuthEmulator(identity, 'http://127.0.0.1:9099', { disableWarnings: true });
        firestore.connectFirestoreEmulator(db, '127.0.0.1', 8089);
        const { user } = await auth.signInAnonymously(identity);
        await setDemoFriends([user.uid]);
        const store = createRoomStore(db, firestore, user.uid);
        const room = await store.create(createDefaultState());
        await store.readMatch(room.id);
        await store.close(room.id);
        const denied = await fetch(
            'http://127.0.0.1:8089/v1/projects/demo-tcg-recovery/databases/(default)/documents/expansion32Rooms',
            { signal: AbortSignal.timeout(5000) });
        if (denied.status !== 403) throw Error('Unexpected response from the demo Firestore HTTP endpoint.');
        console.log('Demo Auth, Firestore and HTTP warmup passed.');
    } finally {
        await setDemoFriends([]);
        await deleteApp(app);
    }
} else if (process.argv[2] === 'serve') {
    const assets = new Set(['index.html', 'room.js', 'match-state.js', 'online-config.js', 'media.js', 'clock.js', 'app.css', 'assets/idol_jackpot_3s.mp3']);
    const server = createServer(async (request, response) => {
        const asset = new URL(request.url, origin).pathname.slice(1);
        if (!assets.has(asset)) {
            response.writeHead(404).end();
            return;
        }
        try {
            const body = await readFile(new URL('../' + asset, import.meta.url));
            const type = asset.endsWith('.html') ? 'text/html; charset=utf-8'
                : asset.endsWith('.css') ? 'text/css; charset=utf-8'
                    : asset.endsWith('.mp3') ? 'audio/mpeg' : 'text/javascript; charset=utf-8';
            response.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' }).end(body);
        } catch {
            response.writeHead(500).end();
        }
    });
    server.listen(8000, '127.0.0.1', () => console.log(emulatorUrl.href));
} else {
    throw Error('Use warmup, register or serve.');
}
