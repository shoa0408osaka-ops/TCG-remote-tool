import { randomId } from './room.js';

function gatherIce(peer) {
    if (peer.iceGatheringState === 'complete') return Promise.resolve();
    return new Promise(resolve => {
        const done = () => {
            clearTimeout(timer);
            peer.removeEventListener('icegatheringstatechange', changed);
            resolve();
        };
        const changed = () => { if (peer.iceGatheringState === 'complete') done(); };
        const timer = setTimeout(done, 4000);
        peer.addEventListener('icegatheringstatechange', changed);
    });
}

// The opposite slot is writable only by its registered UID. WebRTC verifies
// the DTLS fingerprint in that slot's SDP before establishing the transport.
export function createMediaLink({ store, id, side, onRemote, onStatus, onStop, onAccessDenied = () => {}, iceServers = [] }) {
    const session = randomId();
    const other = side === 'a' ? 'b' : 'a';
    let peer = null;
    let peerSession = null;
    let verified = false;
    let closed = false;
    let pending = Promise.resolve();
    let timeout;
    let unsubscribe;
    let phase = 'signal';
    function fail(error) {
        if (closed) return;
        stop(error?.code === 'permission-denied' ? 'シグナリングの権限を確認できません'
            : phase === 'signal' ? 'シグナリングに失敗しました。再接続してください'
                : '映像・音声の接続に失敗しました。再接続してください');
        if (error?.code === 'permission-denied') onAccessDenied();
    }
    function seeking() {
        phase = 'ice';
        onStatus('接続経路を探索中');
    }
    function reportCandidates(description) {
        const kinds = new Set(Array.from(description.sdp.matchAll(/^a=candidate:.* typ (host|srflx|prflx|relay)\b/gm), m => m[1]));
        onStatus('接続経路を確認中（STUN候補: ' + (kinds.has('srflx') ? '取得' : '未確認') + '）');
        return kinds.size > 0;
    }

    // A link can outlive its peer. Revoke sending before a replacement is created.
    function invalidatePeer() {
        verified = false;
        const previous = peer;
        peer = null;
        peerSession = null;
        previous?.close();
        onRemote(null);
        onStop();
    }

    function stop(message) {
        if (closed) return;
        closed = true;
        clearTimeout(timeout);
        unsubscribe?.();
        invalidatePeer();
        if (message) onStatus(message);
    }

    function makePeer() {
        const googleStun = 'stun:stun.l.google.com:19302';
        const servers = iceServers.some(server => server?.urls === googleStun) ? [{ urls: googleStun }] : [];
        const connection = new RTCPeerConnection({ iceServers: servers });
        connection.addEventListener('track', () => {
            if (verified && !closed && peer === connection) showRemote();
        });
        connection.addEventListener('iceconnectionstatechange', () => {
            if (!closed && peer === connection && connection.iceConnectionState === 'checking') {
                onStatus('ICE接続を確認中');
            }
        });
        connection.addEventListener('connectionstatechange', () => {
            if (closed || peer !== connection) return;
            if (connection.connectionState === 'connected') {
                clearTimeout(timeout);
                if (verified) onStatus('映像・音声接続済み');
            } else if (['failed', 'disconnected', 'closed'].includes(connection.connectionState)) {
                stop('映像・音声が切断されました。再接続してください');
            }
        });
        return connection;
    }

    function showRemote() {
        const tracks = peer.getTransceivers().map(item => item.receiver.track);
        onRemote(new MediaStream(tracks));
    }

    async function publish(target, description) {
        if (closed) return;
        await store.publish(id, side, { session, target, sdp: description?.sdp ?? null });
    }

    async function receive(snapshot) {
        if (closed || !snapshot.exists() || snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites) return;
        const data = snapshot.data();
        if (peerSession && peerSession !== data.session) {
            invalidatePeer();
            clearTimeout(timeout);
            timeout = setTimeout(() => stop('映像・音声の再接続を確認できません'), 25000);
            onStatus('相手の再接続を確認中。送信を停止しました');
        }
        if (side === 'a' && !peer) {
            peerSession = data.session;
            peer = makePeer();
            peer.addTransceiver('audio', { direction: 'sendrecv' });
            peer.addTransceiver('video', { direction: 'sendrecv' });
            await peer.setLocalDescription(await peer.createOffer());
            if (closed) return;
            seeking();
            await gatherIce(peer);
            if (closed) return;
            if (!reportCandidates(peer.localDescription)) {
                stop('映像・音声の接続候補が見つかりません');
                return;
            }
            phase = 'signal';
            await publish(peerSession, peer.localDescription);
            phase = 'ice';
        } else if (side === 'b' && !peer && data.target === session && data.sdp) {
            peerSession = data.session;
            peer = makePeer();
            await peer.setRemoteDescription({ type: 'offer', sdp: data.sdp });
            if (closed) return;
            peer.getTransceivers().forEach(item => { item.direction = 'sendrecv'; });
            await peer.setLocalDescription(await peer.createAnswer());
            if (closed) return;
            seeking();
            await gatherIce(peer);
            if (closed) return;
            if (!reportCandidates(peer.localDescription)) {
                stop('映像・音声の接続候補が見つかりません');
                return;
            }
            phase = 'signal';
            await publish(peerSession, peer.localDescription);
            phase = 'ice';
            if (closed) return;
            verified = true;
            showRemote();
            if (peer.connectionState === 'connected') onStatus('映像・音声接続済み');
        } else if (side === 'a' && peer && !verified && data.target === session && data.sdp) {
            await peer.setRemoteDescription({ type: 'answer', sdp: data.sdp });
            if (closed) return;
            verified = true;
            showRemote();
            if (peer.connectionState === 'connected') onStatus('映像・音声接続済み');
        }
    }

    timeout = setTimeout(() => stop(phase === 'signal' ? '相手のシグナリングを確認できません。再接続してください'
        : '通信経路が確立しませんでした。再接続してください'), 25000);
    onStatus('映像・音声の相手を確認中');
    // Announce our generation before listening, so it cannot overwrite an offer
    // or an answer created by the first remote snapshot.
    publish(null, null).then(() => {
        if (closed) return;
        unsubscribe = store.watchSignal(id, other, snapshot => {
            pending = pending.then(() => receive(snapshot))
                .catch(fail);
        }, fail);
    }).catch(fail);

    return {
        stop,
        get verified() { return verified && !closed && peer?.connectionState === 'connected'; },
        async send(stream, muted) {
            if (!this.verified) return false;
            try {
                await Promise.all(peer.getTransceivers().map(item => {
                    const kind = item.receiver.track.kind;
                    const track = kind === 'audio' && muted ? null
                        : stream?.getTracks().find(track => track.kind === kind) ?? null;
                    return item.sender.replaceTrack(track);
                }));
                return !closed;
            } catch {
                stop('カメラ・マイクの送信を開始できません');
                return false;
            }
        }
    };
}
