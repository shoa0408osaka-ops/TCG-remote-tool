import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import * as sdk from 'firebase/firestore';
import { createRoomStore, DEMO_PROJECT, randomId } from '../room.js';
import { changeLeader, createDefaultState, maxPP, nextXrossGame } from '../match-state.js';
import { registerResult } from '../clock.js';

test('nine-title candidate: isolated settings, persistent arrangement and Xross BO5', async t => {
    assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:8089');
    const env = await initializeTestEnvironment({ projectId: DEMO_PROJECT,
        firestore: { host: '127.0.0.1', port: 8089, rules: await readFile('firestore.rules', 'utf8') } });
    t.after(() => env.cleanup());
    await env.clearFirestore();
    const clients = ['fixtureA', 'fixtureB'].map(uid => createRoomStore(env.authenticatedContext(uid, {
        firebase: { sign_in_provider: 'anonymous' }
    }).firestore(), sdk, uid));
    const [a, b] = clients;
    await env.withSecurityRulesDisabled(ctx => sdk.setDoc(sdk.doc(ctx.firestore(), 'friendAccess', 'current'),
        { enabled: true, allowedUids: [a.uid, b.uid] }));
    const room = await a.create(createDefaultState());
    await b.join(room.code);

    const write = async (actor, action) => {
        const basis = await actor.readMatch(room.id);
        const state = structuredClone(basis.state);
        action(state);
        return actor.update(room.id, basis, state);
    };
    const reject = job => assert.rejects(job, { code: 'permission-denied' });
    const event = type => ({ id: randomId(), type });
    const start = state => {
        state.result = null;
        state.timerRunning = true;
        state.lastAction = { ...event('match_start'), turn: 'a', turnCount: 1 };
    };
    const scoreReset = state => {
        state.result = null;
        state.matchWinsA = 0;
        state.matchWinsB = 0;
        state.lastAction = event('match_reset');
    };

    await write(a, state => {
        state.gameTitle = 'nijisanji';
        state.lastAction = event('niji_mode');
        Object.assign(state.tools.nijisanji, { mode: 2, colorsA: [6, 5, 4, 3, 2, 1, 0] });
    });
    await reject(() => write(b, state => { state.tools.nijisanji.colorsA.reverse(); }));
    await reject(() => write(b, state => {
        start(state);
        state.tools.nijisanji.colorsB[0] = 1;
    }));
    await write(b, state => { state.tools.nijisanji.litB[0] = 1; });
    assert.equal((await a.readMatch(room.id)).state.tools.nijisanji.litB[0], 1);

    await write(a, state => {
        state.gameTitle = 'loveca';
        state.tools.loveca.requiredA[6] = 2;
        state.tools.loveca.phaseIndex = 5;
    });
    await write(b, state => { state.tools.loveca.requiredB[0] = 1; });
    assert.equal((await a.readMatch(room.id)).state.tools.loveca.requiredA[6], 2);

    await write(a, state => { state.gameTitle = 'holoca'; state.tools.holoca.initialA = 1; });
    await write(a, state => {
        start(state);
        Object.assign(state.tools.holoca, { started: true, lifeA: state.tools.holoca.initialA });
    });
    await reject(() => write(a, state => { registerResult(state, 'b'); }));
    await write(b, state => { state.tools.holoca.lifeA = 0; registerResult(state, 'b'); });
    await write(a, state => { scoreReset(state); state.gameTitle = 'xross'; state.matchFormat = 'BO5'; });

    const leader = (index, name) => ({ name: name + index, initialLife: 20, awakenedLife: 30,
        life: 20, color: 'blue', awakened: false });
    const configure = (state, side) => {
        state.tools.xross['leaders' + side] = Array.from({ length: 4 }, (_, i) => leader(i, side));
    };
    await reject(() => write(a, state => configure(state, 'B')));
    await reject(() => write(a, state => {
        start(state);
        state.tools.xross.started = true;
        state.tools.xross.roundId = state.lastAction.id;
    }));
    await write(a, state => configure(state, 'A'));
    await write(b, state => configure(state, 'B'));

    const beginXross = state => {
        const game = state.matchWinsA + state.matchWinsB + 1;
        start(state);
        state.tools.xross = { ...nextXrossGame(state.tools.xross, game, game > 1),
            started: true, roundId: state.lastAction.id };
    };
    const turnSide = side => state => {
        state.currentTurn = side;
        state.lastAction = { ...event('turn_count'), turn: side, turnCount: 1 };
        state.tools.xross['pp' + side.toUpperCase()] = maxPP(state.tools.xross.game);
    };
    const operate = (side, index, action) => state => {
        const row = state.tools.xross['leaders' + side];
        row[index] = changeLeader(row[index], action);
    };
    for (let game = 1; game <= 5; game++) {
        await write(a, beginXross);
        const current = (await b.readMatch(room.id)).state.tools.xross;
        assert.equal(current.game, game);
        assert.equal(current.ppA, maxPP(game));
        assert.equal(current.ppB, maxPP(game));
        for (const side of ['A', 'B']) {
            for (const [index, card] of current['leaders' + side].entries()) {
                assert.equal(card.awakened, index < game - 1);
                assert.equal(card.life, card.awakened ? 30 : 20);
            }
        }
        if (game === 1) {
            await reject(() => write(b, beginXross));
            await reject(() => write(b, state => { state.tools.xross.leadersA[0].life = 5; }));
            await write(a, state => { state.tools.xross.ppA--; });
            await write(b, state => { state.tools.xross.ppB--; });
            await write(b, turnSide('b'));
            const pp = (await a.readMatch(room.id)).state.tools.xross;
            assert.deepEqual([pp.ppA, pp.ppB], [2, 3]);
        }
        if (game <= 4) {
            for (const [side, actor] of [['A', a], ['B', b]]) {
                await write(actor, operate(side, game - 1, -10));
                await write(actor, operate(side, game - 1, 'awaken'));
                assert.equal((await b.readMatch(room.id)).state.tools.xross['leaders' + side][game - 1].life, 20);
            }
        }
        const loser = game % 2 ? 'B' : 'A';
        for (let index = 0; index < 4; index++) {
            const down = (await a.readMatch(room.id)).state.tools.xross['leaders' + loser][index];
            for (let life = down.life; life > 0; life -= 10) {
                await write(a, state => {
                    operate(loser, index, -10)(state);
                    if (index === 3 && life <= 10) registerResult(state, loser === 'A' ? 'b' : 'a');
                });
            }
        }
        await reject(() => write(b, state => { state.tools.xross['leaders' + loser][0].life = 10; }));
    }
    const settled = (await a.readMatch(room.id)).state;
    assert.deepEqual([settled.matchWinsA, settled.matchWinsB], [3, 2]);
    await reject(() => write(a, beginXross));
    await write(b, state => {
        scoreReset(state);
        state.tools.xross = { ...nextXrossGame(state.tools.xross, 1, false), started: false };
    });
    const fresh = await a.readMatch((await a.resume(room.id)).id);
    assert.equal(fresh.state.tools.xross.game, 1);
    assert.equal(fresh.state.tools.xross.ppA, 3);
    assert.equal(fresh.state.tools.xross.ppB, 3);
    assert.ok([...fresh.state.tools.xross.leadersA, ...fresh.state.tools.xross.leadersB]
        .every(card => !card.awakened && card.life === 20 && card.name));
});
