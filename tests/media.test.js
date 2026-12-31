import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import test from 'node:test';
import { createMediaLink } from '../media.js';

test('media waits for the registered slot and never restores tracks after the peer changes', async t => {
    const peers = [];
    class FakePeer extends EventTarget {
        iceGatheringState = 'complete';
        connectionState = 'new';
        tracks = [];

        constructor(configuration) {
            super();
            this.configuration = configuration;
            peers.push(this);
        }

        addTransceiver(kind) {
            this.tracks.push({ receiver: { track: { kind } },
                sender: { track: null, async replaceTrack(track) { this.track = track; } } });
        }
        getTransceivers() { return this.tracks; }
        async createOffer() { return { type: 'offer', sdp: 'test-offer\na=candidate:test-only 1 udp 1 192.0.2.1 9 typ srflx' }; }
        async setLocalDescription(description) { this.localDescription = description; }
        async setRemoteDescription(description) {
            this.remoteDescription = description;
            this.connectionState = 'connected';
        }
        close() { this.connectionState = 'closed'; }
    }
    const originalPeer = globalThis.RTCPeerConnection;
    const originalStream = globalThis.MediaStream;
    globalThis.RTCPeerConnection = FakePeer;
    globalThis.MediaStream = class { constructor(tracks) { this.tracks = tracks; } };
    t.after(() => {
        globalThis.RTCPeerConnection = originalPeer;
        globalThis.MediaStream = originalStream;
    });

    const sent = [], statuses = [];
    let receive, accessDenied;
    let captureStops = 0;
    const store = {
        async publish(id, side, signal) { sent.push({ id, side, signal }); },
        watchSignal(id, side, handler, onError) {
            assert.equal(side, 'b');
            receive = handler;
            accessDenied = onError;
            return () => { receive = null; };
        }
    };
    const link = createMediaLink({ store, id: 'isolated', side: 'a', onRemote() {},
        onStatus(message) { statuses.push(message); },
        iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'turn:example.invalid' }],
        onStop() { captureStops++; assert.equal(link.verified, false); } });
    t.after(() => link.stop());
    const tracks = [{ kind: 'audio' }, { kind: 'video' }];
    const stream = { getTracks: () => tracks };
    assert.equal(await link.send(stream, false), false);
    const snapshot = (signal, fromCache = false) => ({
        exists: () => true, metadata: { fromCache, hasPendingWrites: false }, data: () => signal
    });
    await setImmediate();
    const session = sent[0].signal.session;
    const guest = 'a'.repeat(32);
    receive(snapshot({ session: guest, target: null, sdp: null }, true));
    await setImmediate();
    assert.equal(peers.length, 0);
    receive(snapshot({ session: guest, target: null, sdp: null }));
    await setImmediate();
    assert.equal(peers.length, 1);
    assert.deepEqual(peers[0].configuration.iceServers, [{ urls: 'stun:stun.l.google.com:19302' }]);
    assert.ok(statuses.some(message => message.includes('STUN候補: 取得')));
    assert.ok(!statuses.some(message => message.includes('192.0.2.1') || message.includes('a=candidate')));

    assert.equal(await link.send(stream, false), false);
    receive(snapshot({ session: guest, target: 'c'.repeat(32), sdp: 'wrong-session' }));
    await setImmediate();
    assert.equal(link.verified, false);
    receive(snapshot({ session: guest, target: session, sdp: 'test-answer' }));
    await setImmediate();
    assert.equal(link.verified, true);
    assert.equal(await link.send(stream, true), true);
    assert.deepEqual(peers[0].tracks.map(track => track.sender.track?.kind ?? null), [null, 'video']);
    await link.send(null, true);
    assert.deepEqual(peers[0].tracks.map(track => track.sender.track), [null, null]);
    receive(snapshot({ session: 'b'.repeat(32), target: null, sdp: null }));
    await setImmediate();
    assert.equal(captureStops, 1);
    assert.equal(peers[0].connectionState, 'closed');
    assert.equal(await link.send(stream, false), false);
    assert.deepEqual(peers[1].tracks.map(track => track.sender.track), [null, null]);
    receive(snapshot({ session: 'b'.repeat(32), target: session, sdp: 'test-answer' }));
    await setImmediate();
    assert.equal(await link.send(stream, false), true);
    accessDenied({ code: 'permission-denied' });
    assert.equal(peers[1].connectionState, 'closed');
    assert.equal(captureStops, 2);
    assert.equal(await link.send(stream, false), false);

});
