import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import * as sdk from 'firebase/firestore';
import { createRoomStore, DEMO_PROJECT, randomId } from '../room.js';
import { changeLeader, createDefaultState, createInitialTools, maxPP, nextXrossGame } from '../match-state.js';
import { registerResult } from '../clock.js';

test('nine-title candidate: isolated settings, persistent arrangement and Xross BO5', async t => {
    const emulator = process.env.FIRESTORE_EMULATOR_HOST ?? '';
    assert.match(emulator, /^127\.0\.0\.1:\d+$/);
    const port = Number(emulator.split(':')[1]);
    const env = await initializeTestEnvironment({ projectId: DEMO_PROJECT,
        firestore: { host: '127.0.0.1', port, rules: await readFile('firestore.rules', 'utf8') } });
    t.after(() => env.cleanup());
    await env.clearFirestore();
    let measurement;
    const observedSdk = { ...sdk, runTransaction(db, callback, options) {
        return sdk.runTransaction(db, tx => callback({
            get(ref) { if (measurement) measurement.reads++; return tx.get(ref); },
            set(...args) { if (measurement) measurement.writes++; return tx.set(...args); },
            update(...args) { if (measurement) measurement.writes++; return tx.update(...args); }
        }), options);
    } };
    const clients = ['fixtureA', 'fixtureB'].map(uid => createRoomStore(env.authenticatedContext(uid, {
        firebase: { sign_in_provider: 'anonymous' }
    }).firestore(), observedSdk, uid));
    const [a, b] = clients;
    await env.withSecurityRulesDisabled(ctx => sdk.setDoc(sdk.doc(ctx.firestore(), 'friendAccess', 'current'),
        { enabled: true, allowedUids: [a.uid, b.uid] }));
    const oldRoom = 'recoveryRooms/abcd';
    const oldInvite = 'recoveryInvites/1234';
    await env.withSecurityRulesDisabled(async ctx => {
        await sdk.setDoc(sdk.doc(ctx.firestore(), oldRoom), { host: a.uid });
        await sdk.setDoc(sdk.doc(ctx.firestore(), oldInvite), { room: 'abcd' });
    });
    const currentMember = env.authenticatedContext(a.uid, {
        firebase: { sign_in_provider: 'anonymous' }
    }).firestore();
    for (const path of [oldRoom, oldInvite]) {
        await assert.rejects(sdk.getDocFromServer(sdk.doc(currentMember, path)), { code: 'permission-denied' });
    }
    await assert.rejects(sdk.setDoc(sdk.doc(currentMember, 'recoveryRooms/new-fixture'), { host: a.uid }),
        { code: 'permission-denied' });

    const room = await a.create(createDefaultState());
    await b.join(room.code);

    const write = async (actor, action, label) => {
        const basis = await actor.readMatch(room.id);
        const state = structuredClone(basis.state);
        action(state);
        if (!label) return actor.update(room.id, basis, state);
        measurement = { reads: 0, writes: 0 };
        try {
            const result = await actor.update(room.id, basis, state);
            t.diagnostic(`${label}: SDK transaction reads=${measurement.reads}, writes=${measurement.writes}`);
            return result;
        } finally { measurement = undefined; }
    };
    const reject = job => assert.rejects(job, { code: 'permission-denied' });
    const event = type => ({ id: randomId(), type });
    const start = state => {
        state.result = null;
        state.timerRunning = true;
        state.clockAt = Date.now();
        state.lastAction = { ...event('match_start'), turn: 'a', turnCount: 1 };
    };
    const finish = (state, winner) => {
        if (!registerResult(state, winner)) return;
        state.clockAt = Date.now();
        state.lastAction = { ...event('victory'), msg: '合成試験の勝利', winner };
    };
    const scoreReset = state => {
        state.result = null;
        state.matchWinsA = 0;
        state.matchWinsB = 0;
        state.lastAction = event('match_reset');
    };

    await write(a, state => { state.deckA = '合成デッキ'; }, 'Deck name');
    await write(a, state => { state.effects = 'deluxe'; }, 'Effect mode');
    const fixed = [0, 1, 2, 3, 4, 5, 6];
    const reversed = [6, 5, 4, 3, 2, 1, 0];
    const rotated = [1, 2, 3, 4, 5, 6, 0];
    const changeMode = (state, mode) => {
        state.gameTitle = 'nijisanji';
        state.lastAction = event('niji_mode');
        state.tools.nijisanji.nextMode = mode;
    };
    const startNiji = (state, colorsA = reversed, colorsB = rotated) => {
        start(state);
        const board = state.tools.nijisanji;
        board.roundId = state.lastAction.id;
        board.phaseIndex = 0;
        board.mode = board.nextMode ?? board.mode;
        Object.assign(board, board.mode === 2 ? { colorsA, colorsB } : { colorsA: fixed, colorsB: fixed });
    };
    await reject(() => write(a, state => {
        changeMode(state, 2);
        state.tools.nijisanji.colorsA = reversed;
    }));
    await write(a, state => changeMode(state, 2));
    assert.deepEqual((await b.readMatch(room.id)).state.tools.nijisanji.colorsA, fixed);
    await reject(() => write(b, state => { state.tools.nijisanji.litB[0] = 1; }));
    await reject(() => write(b, state => startNiji(state, [1, 1, 2, 3, 4, 5, 6])));
    await reject(() => write(b, start)); // No board committed with the start.
    await write(a, startNiji);
    await write(b, state => changeMode(state, 1));
    assert.equal((await a.readMatch(room.id)).state.tools.nijisanji.mode, 2);
    await reject(() => write(b, state => {
        changeMode(state, 2);
        state.tools.nijisanji.litA[0] = 1;
    }));
    await reject(() => write(b, state => startNiji(state, rotated, reversed)));
    await reject(() => write(b, state => { state.tools.nijisanji.colorsA.reverse(); }));
    await write(b, state => { state.tools.nijisanji.litB[0] = 1; });
    const resumed = await b.resume(room.id);
    const secret = (await b.readMatch(resumed.id)).state.tools.nijisanji;
    assert.equal(secret.litB[0], 1);
    assert.deepEqual(secret.colorsA, reversed);
    assert.deepEqual(secret.colorsB, rotated);
    await write(a, state => {
        scoreReset(state);
        Object.assign(state.tools.nijisanji, { roundId: null, litB: Array(7).fill(0) });
    });
    assert.deepEqual((await b.readMatch(room.id)).state.tools.nijisanji.colorsA, reversed);
    await write(b, state => changeMode(state, 1));
    assert.deepEqual((await a.readMatch(room.id)).state.tools.nijisanji.colorsA, reversed);
    await write(b, startNiji);
    assert.deepEqual((await a.readMatch(room.id)).state.tools.nijisanji.colorsA, fixed);
    // A completed round can begin again without reallocating a MODE1 layout.
    await write(a, state => { registerResult(state, 'b'); });
    await write(a, state => changeMode(state, 2));
    assert.deepEqual((await b.readMatch(room.id)).state.tools.nijisanji.colorsA, fixed);
    await write(b, state => startNiji(state, rotated, reversed));
    assert.deepEqual((await a.readMatch(room.id)).state.tools.nijisanji.colorsA, rotated);
    await write(a, state => {
        scoreReset(state);
        state.tools.nijisanji.roundId = null;
    });

    await write(a, state => {
        state.gameTitle = 'loveca';
        state.tools.loveca.requiredA[6] = 2;
        state.tools.loveca.phaseIndex = 5;
    });
    await write(b, state => { state.tools.loveca.requiredB[0] = 1; }, 'Loveca requirement');
    assert.equal((await a.readMatch(room.id)).state.tools.loveca.requiredA[6], 2);

    await write(a, state => {
        state.gameTitle = 'holoca';
        state.matchFormat = 'BO3';
        state.tools.holoca.initialA = 1;
    });
    await write(a, state => {
        start(state);
        Object.assign(state.tools.holoca, { started: true, lifeA: state.tools.holoca.initialA });
    });
    await reject(() => write(a, state => finish(state, 'b')));
    await write(b, state => { state.tools.holoca.lifeA = 0; finish(state, 'b'); }, 'Holoca BO3 final life');
    assert.equal((await a.readMatch(room.id)).state.matchWinsB, 1);
    await write(a, state => { scoreReset(state); state.gameTitle = 'xross'; state.matchFormat = 'BO5'; });

    const leader = (index, name) => ({ name: name + index, initialLife: 20, awakenedLife: 30, initialAtk: 20, awakenedAtk: 40,
        life: 20, color: 'blue', awakened: false });
    const configure = (state, side) => {
        state.tools.xross['leaders' + side] = Array.from({ length: 4 }, (_, i) => leader(i, side));
    };
    await write(a, state => configure(state, 'B'));
    await reject(() => write(a, state => {
        start(state);
        state.tools.xross.leadersA[0].initialLife = 1;
        state.tools.xross.started = true;
        state.tools.xross.roundId = state.lastAction.id;
    }));
    await reject(() => write(b, state => {
        configure(state, 'A');
        state.tools.xross.leadersA[0].initialAtk = -1;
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
        await write(a, beginXross, game === 1 ? 'Xross game start' : undefined);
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
        if (game === 3) {
            const joinedAgain = await b.resume(room.id);
            const reconnected = (await b.readMatch(joinedAgain.id)).state.tools.xross;
            assert.deepEqual(reconnected, current);
            assert.deepEqual((await a.readMatch(room.id)).state.tools.xross.leadersB, current.leadersB);
        }
        if (game === 1) {
            await reject(() => write(b, beginXross));
            await reject(() => write(b, state => { state.tools.xross.leadersA[0].life = 5; }));
            await reject(() => write(b, state => { state.tools.xross.leadersA[0].awakenedAtk++; }));
            await write(a, state => { state.tools.xross.ppA--; });
            await write(b, state => { state.tools.xross.ppB--; });
            await write(b, turnSide('b'));
            const pp = (await a.readMatch(room.id)).state.tools.xross;
            assert.deepEqual([pp.ppA, pp.ppB], [2, 3]);
        }
        if (game <= 4) {
            for (const [side, actor] of [['A', a], ['B', b]]) {
                await write(actor, operate(side, game - 1, -10));
                await write(actor, operate(side, game - 1, 'awaken'), game === 1 && side === 'A' ? 'Xross awaken' : undefined);
                assert.equal((await b.readMatch(room.id)).state.tools.xross['leaders' + side][game - 1].life, 20);
            }
        }
        const loser = game % 2 ? 'B' : 'A';
        for (let index = 0; index < 4; index++) {
            const down = (await a.readMatch(room.id)).state.tools.xross['leaders' + loser][index];
            for (let life = down.life; life > 0; life -= 10) {
                await write(a, state => {
                    operate(loser, index, -10)(state);
                    if (index === 3 && life <= 10) finish(state, loser === 'A' ? 'b' : 'a');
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

    const edits = {
        yugioh: tool => { tool.lpA = 7300; },
        dm: tool => { tool.shieldA = 2; },
        pokeca: tool => { tool.sideA = 4; },
        digimon: tool => { tool.secA = 4; },
        mtg: tool => { tool.lifeA = 18; }
    };
    for (const [title, apply] of Object.entries(edits)) {
        await write(a, state => { apply(state.tools[title]); });
    }
    await write(b, beginXross);
    await write(a, operate('A', 0, 'awaken'));
    const fullReset = await write(a, state => {
        scoreReset(state);
        const previous = state.tools;
        const fresh = createInitialTools();
        const { mode, colorsA, colorsB } = previous.nijisanji;
        const { initialA, initialB } = previous.holoca;
        fresh.xross = { ...nextXrossGame(previous.xross, 1, false), started: false };
        Object.assign(fresh.holoca, { initialA, initialB, lifeA: initialA, lifeB: initialB });
        Object.assign(fresh.nijisanji, { mode, colorsA, colorsB });
        state.tools = fresh;
    }, 'All nine tools reset');
    assert.equal(fullReset.state.tools.xross.leadersA[0].awakened, false);
    assert.equal(fullReset.state.tools.yugioh.lpA, 8000);
    assert.deepEqual(fullReset.state.tools.nijisanji.colorsA, rotated);
});
