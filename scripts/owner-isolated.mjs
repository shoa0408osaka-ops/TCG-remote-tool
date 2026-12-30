import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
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

if (process.argv[2] === 'warmup') {
    const app = initializeApp({ projectId: DEMO_PROJECT, apiKey: 'demo-only' }, 'owner-warmup');
    try {
        const identity = auth.getAuth(app);
        const db = firestore.getFirestore(app);
        auth.connectAuthEmulator(identity, 'http://127.0.0.1:9099', { disableWarnings: true });
        firestore.connectFirestoreEmulator(db, '127.0.0.1', 8089);
        const { user } = await auth.signInAnonymously(identity);
        const store = createRoomStore(db, firestore, user.uid);
        const room = await store.create(createDefaultState());
        await store.readMatch(room.id);
        await store.close(room.id);
        const denied = await fetch(
            'http://127.0.0.1:8089/v1/projects/demo-tcg-recovery/databases/(default)/documents/recoveryRooms',
            { signal: AbortSignal.timeout(5000) });
        if (denied.status !== 403) throw Error('Unexpected response from the demo Firestore HTTP endpoint.');
        console.log('Demo Auth, Firestore and HTTP warmup passed.');
    } finally {
        await deleteApp(app);
    }
} else if (process.argv[2] === 'serve') {
    const assets = new Set(['index.html', 'room.js', 'match-state.js', 'online-config.js', 'media.js', 'clock.js']);
    const server = createServer(async (request, response) => {
        const asset = new URL(request.url, origin).pathname.slice(1);
        if (!assets.has(asset)) {
            response.writeHead(404).end();
            return;
        }
        try {
            const body = await readFile(new URL('../' + asset, import.meta.url));
            const type = asset.endsWith('.html') ? 'text/html; charset=utf-8' : 'text/javascript; charset=utf-8';
            response.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' }).end(body);
        } catch {
            response.writeHead(500).end();
        }
    });
    server.listen(8000, '127.0.0.1', () => console.log(emulatorUrl.href));
} else {
    throw Error('Use warmup or serve.');
}
