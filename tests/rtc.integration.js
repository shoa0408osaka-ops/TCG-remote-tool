import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import test from 'node:test';
import { chromium } from 'playwright-core';

test('Chromium WebRTC connects two verified mock signaling slots and stops tracks on exit', { timeout: 40000 }, async t => {
    const modules = new Set(['/media.js', '/room.js', '/match-state.js', '/online-config.js']);
    const server = createServer(async (request, response) => {
        if (modules.has(request.url)) {
            response.writeHead(200, { 'Content-Type': 'text/javascript' }).end(await readFile('.' + request.url));
        } else {
            response.writeHead(200, { 'Content-Type': 'text/html' }).end('<!doctype html><title>Isolated RTC</title>');
        }
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(() => server.close());
    const browser = await chromium.launch({
        executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
        args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream']
    });
    t.after(() => browser.close());
    const context = await browser.newContext({ permissions: ['camera', 'microphone'] });
    const page = await context.newPage();
    await page.goto('http://127.0.0.1:' + server.address().port);
    const probe = await page.evaluate(async () => {
        // Raw browser SDP exchange without application code, Firestore, STUN or TURN.
        const a = new RTCPeerConnection();
        const b = new RTCPeerConnection();
        const channel = a.createDataChannel('loopback');
        const gather = async peer => {
            const deadline = performance.now() + 3500;
            while (peer.iceGatheringState !== 'complete' && performance.now() < deadline) {
                await new Promise(resolve => setTimeout(resolve, 30));
            }
            return peer.localDescription.sdp.match(/^a=candidate:/gm)?.length ?? 0;
        };
        try {
            await a.setLocalDescription(await a.createOffer());
            const offerCandidates = await gather(a);
            await b.setRemoteDescription(a.localDescription);
            await b.setLocalDescription(await b.createAnswer());
            const answerCandidates = await gather(b);
            await a.setRemoteDescription(b.localDescription);
            if (offerCandidates && answerCandidates) {
                const end = performance.now() + 3500;
                while (channel.readyState !== 'open' && performance.now() < end) {
                    await new Promise(resolve => setTimeout(resolve, 30));
                }
            }
            return { sdpExchanged: true, offerCandidates, answerCandidates,
                dataChannelOpen: channel.readyState === 'open' };
        } finally {
            a.close();
            b.close();
        }
    });
    t.diagnostic('Native loopback: ' + JSON.stringify(probe));
    assert.ok(probe.offerCandidates && probe.answerCandidates && probe.dataChannelOpen,
        'Native WebRTC transport unavailable; application media stage was not executed');
    const result = await page.evaluate(async () => {
        const { createMediaLink } = await import('/media.js');
        const realPeer = window.RTCPeerConnection;
        const peers = [];
        window.RTCPeerConnection = class extends realPeer {
            constructor(...args) { super(...args); peers.push(this); }
        };
        const slots = new Map();
        const listeners = new Map();
        const notify = (side, value) => {
            const snap = { exists: () => true, metadata: { fromCache: false, hasPendingWrites: false },
                data: () => value };
            queueMicrotask(() => listeners.get(side)?.(snap));
        };
        const store = allowed => ({
            async publish(id, side, value) {
                if (side !== allowed) throw new Error('Invalid signaling slot');
                slots.set(side, value);
                notify(side, value);
            },
            watchSignal(id, side, callback) {
                listeners.set(side, callback);
                if (slots.has(side)) notify(side, slots.get(side));
                return () => listeners.delete(side);
            }
        });
        let tracks, remote;
        const statuses = [];
        const a = createMediaLink({ store: store('a'), id: 'isolated', side: 'a', onRemote() {},
            onStop() { tracks?.forEach(track => track.stop()); },
            onStatus(status) { statuses.push(status); } });
        const b = createMediaLink({ store: store('b'), id: 'isolated', side: 'b',
            onRemote(stream) { remote = stream; }, onStop() {},
            onStatus(status) { statuses.push(status); } });
        const waitFor = async predicate => {
            const limit = performance.now() + 13000;
            while (!predicate() && performance.now() < limit) {
                await new Promise(resolve => setTimeout(resolve, 50));
            }
            if (!predicate()) {
                const summary = peers.map(peer => [peer.connectionState, peer.iceGatheringState,
                    peer.iceConnectionState, peer.localDescription?.sdp.match(/^a=candidate:/gm)?.length ?? 0]);
                throw new Error('RTC did not become ready: ' + statuses.join(', ') + ' ' + JSON.stringify(summary));
            }
        };
        try {
            const before = await a.send(null, false);
            await waitFor(() => a.verified && b.verified && statuses.filter(v => v.includes('接続済み')).length === 2);
            const capture = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
            tracks = capture.getTracks();
            const sent = await a.send(capture, true);
            await waitFor(() => remote?.getVideoTracks().some(track => !track.muted));
            const audioMuted = remote.getAudioTracks().every(track => track.muted);
            a.stop();
            return { before, sent, audioMuted, ended: tracks.every(track => track.readyState === 'ended'),
                refusesAfterStop: (await a.send(capture, false)) === false };
        } finally {
            a.stop();
            b.stop();
        }
    });
    assert.deepEqual(result, { before: false, sent: true, audioMuted: true, ended: true, refusesAfterStop: true });
});
