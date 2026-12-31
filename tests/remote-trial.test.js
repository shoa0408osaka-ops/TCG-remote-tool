import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { stageTrial } from '../scripts/remote-trial.mjs';

test('remote staging is closed by default and publishes only the selected client', async t => {
    const root = await mkdtemp(join(tmpdir(), 'tcg-stage-test-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    const project = 'example-tcg-trial';
    const app = '1:123456789:web:abcdef';
    const site = project;
    const origin = 'https://' + site + '.web.app';
    const web = { projectId: project, authDomain: project + '.firebaseapp.com', appId: app,
        messagingSenderId: '123456789', apiKey: 'AIza' + 'a'.repeat(35), storageBucket: 'unneeded' };
    const expected = { project, app, site, origin, number: web.messagingSenderId, stun: 'none' };
    const output = join(root, 'stage');
    for (const [changes, options] of [
        [{ projectId: 'tcg-remote-tool' }, {}],
        [{ authDomain: 'tcg-remote-tool.firebaseapp.com' }, {}],
        [{ appId: '1:987654321:web:abcdef' }, {}],
        [{ apiKey: 'invalid' }, {}],
        [{}, { origin: 'https://example.invalid' }],
        [{}, { site: 'some-other-site' }],
        [{}, { stun: 'turn' }],
        ...['tcg-remote-tool', 'demo-tcg-trial'].map(id => [
            { projectId: id, authDomain: id + '.firebaseapp.com' },
            { project: id, site: id, origin: 'https://' + id + '.web.app' }
        ])
    ]) {
        await assert.rejects(() => stageTrial(output, { ...web, ...changes }, { ...expected, ...options }),
            /did not match/);
        assert.deepEqual(await readdir(root), []);
    }
    const audioPath = 'assets/idol_jackpot_3s.mp3';
    const audio = await readFile(audioPath).catch(error => {
        if (error.code !== 'ENOENT') throw error;
        return null;
    });
    for (const mode of ['none', 'google']) {
        const staged = join(root, mode);
        await stageTrial(staged, web, { ...expected, stun: mode });
        const read = path => readFile(join(staged, path), 'utf8');
        assert.deepEqual((await readdir(join(staged, 'public'))).sort(),
            ['app.css', ...(audio ? ['assets'] : []), 'clock.js', 'index.html', 'match-state.js', 'media.js', 'online-config.js', 'room.js']);
        if (audio) {
            assert.deepEqual(await readdir(join(staged, 'public/assets')), ['idol_jackpot_3s.mp3']);
            assert.deepEqual(await readFile(join(staged, 'public', audioPath)), audio);
        }
        assert.deepEqual(JSON.parse(await read('firebase.json')), { firestore: { rules: 'firestore.deny.rules' } });
        assert.match(await read('firestore.deny.rules'), /allow read, write: if false/);
        assert.deepEqual(JSON.parse(await read('firebase.trial.json')), { firestore: { rules: 'firestore.trial.rules' } });
        assert.deepEqual(JSON.parse(await read('firebase.hosting.json')), {
            hosting: { site, public: 'public', headers: [{ source: '**',
                headers: [{ key: 'Cache-Control', value: 'no-cache' }] }] }
        });
        const stagedJs = await read('public/online-config.js');
        const { approvedOnline } = await import('data:text/javascript;base64,' + Buffer.from(stagedJs).toString('base64'));
        assert.equal(approvedOnline.origin, origin);
        assert.equal(approvedOnline.firebase.appId, app);
        assert.equal(approvedOnline.firebase.projectId, project);
        assert.equal('storageBucket' in approvedOnline.firebase, false);
        assert.deepEqual(approvedOnline.iceServers,
            mode === 'google' ? [{ urls: 'stun:stun.l.google.com:19302' }] : []);
        await assert.rejects(() => stageTrial(staged, web, expected), { code: 'EEXIST' });
    }
    await assert.rejects(() => stageTrial(join(root, 'wrong'), web, { ...expected, friends: true }),
        /did not match/);
    const temporaryProject = 'tcg-remote-tool-test';
    const temporarySite = { ...expected, project: temporaryProject, site: temporaryProject,
        origin: 'https://' + temporaryProject + '.web.app', friends: true };
    const temporaryWeb = { ...web, projectId: temporaryProject, authDomain: temporaryProject + '.firebaseapp.com' };
    const googleStage = join(root, 'friends-stun');
    await stageTrial(googleStage, temporaryWeb, { ...temporarySite, stun: 'google' });
    assert.match(await readFile(join(googleStage, 'public/online-config.js'), 'utf8'), /stun\.l\.google\.com:19302/);
    const staging = join(root, 'friends');
    await stageTrial(staging, temporaryWeb, temporarySite);
    assert.deepEqual(JSON.parse(await readFile(join(staging, 'firebase.friends.json'), 'utf8')),
        { firestore: { rules: 'firestore.friends.rules' } });
    assert.equal(await readFile(join(staging, 'firestore.friends.rules'), 'utf8'),
        await readFile('firestore.rules', 'utf8'));
    assert.equal((await readdir(staging)).includes('firebase.trial.json'), false);
    assert.match(await readFile('online-config.js', 'utf8'), /export const approvedOnline = null;/);
});
