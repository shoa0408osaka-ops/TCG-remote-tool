import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import * as sdk from 'firebase/firestore';
import { trialRules } from '../scripts/remote-trial.mjs';
import { createRoomStore, DEMO_PROJECT, randomId } from '../room.js';
import { createDefaultState, createInitialTools } from '../match-state.js';

const firstLayout = [6, 5, 4, 3, 2, 1, 0];
const nextLayout = [1, 2, 3, 4, 5, 6, 0];
for (const trial of [false, true]) {
    test(`Loveca BO5 and Nijisanji starts and resets, ${trial ? 'trial' : 'persistent'} gate`, async t => {
        assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:8089');
        const env = await initializeTestEnvironment({ projectId: DEMO_PROJECT,
            firestore: { host: '127.0.0.1', port: 8089,
                rules: trial ? await trialRules() : await readFile('firestore.rules', 'utf8') } });
        t.after(() => env.cleanup());
        await env.clearFirestore();
        const allowedUids = ['fixtureA', 'fixtureB'];
        await env.withSecurityRulesDisabled(ctx => sdk.setDoc(
            sdk.doc(ctx.firestore(), ...(trial ? ['remoteTrial', 'window'] : ['friendAccess', 'current'])),
            trial ? { enabled: true, closesAt: sdk.Timestamp.fromMillis(Date.now() + 30 * 60000), allowedUids }
                : { enabled: true, allowedUids }));
        const [a,b] = allowedUids.map(uid => createRoomStore(env.authenticatedContext(uid, {
            firebase: { sign_in_provider: 'anonymous' }
        }).firestore(), sdk, uid));
        const room = await a.create(createDefaultState());
        await b.join(room.code);
        const edit = async (description, change) => {
            const previous = await a.readMatch(room.id);
            const next = structuredClone(previous.state);
            change(next);
            try { return await a.update(room.id, previous, next); }
            catch (error) { throw new Error(description + ': ' + error.message, { cause: error }); }
        };
        await edit('Loveca BO5 settings', s => { s.gameTitle = 'loveca'; s.matchFormat = 'BO5'; });
        await assert.rejects(() => edit('invalid Loveca shape', s => {
            s.tools.loveca.requiredA[0] = -1;
        }), error => error.cause?.code === 'permission-denied');
        for (const count of [1, 2, 3]) {
            await edit('Loveca point ' + count, s => {
                s.tools.loveca.noteCountA = count;
                if (count === 3) {
                    s.result = 'a';
                    s.matchWinsA = 1;
                    s.timerRunning = false;
                    s.clockAt = Date.now();
                    s.lastAction = { id: randomId(), type: 'victory', msg: 'A 1-0 B', winner: 'a' };
                }
            });
        }
        assert.equal((await b.readMatch(room.id)).state.matchWinsA, 1);
        await edit('Loveca next game with score retained', s => {
            s.result = null;
            s.timerRunning = true;
            s.clockAt = Date.now();
            s.turnCountA = 1;
            s.turnCountB = 1;
            s.lastAction = { id: randomId(), type: 'match_start', turn: 'a', turnCount: 1 };
            s.tools.loveca = createInitialTools().loveca;
        });
        const nextLoveca = (await b.readMatch(room.id)).state;
        assert.equal(nextLoveca.matchWinsA, 1);
        assert.equal(nextLoveca.tools.loveca.noteCountA, 0);
        await edit('clear Loveca match', s => {
            s.result = null;
            s.matchWinsA = 0;
            s.matchFormat = 'BO1';
            s.timerRunning = true;
            s.lastAction = { id: randomId(), type: 'match_reset' };
            s.tools.loveca = createInitialTools().loveca;
        });
        const seedCounters = async () => {
            await edit('yugioh', s => { s.tools.yugioh.countersA[0] = 1; });
            await edit('dm', s => { s.tools.dm.countersA[0] = 1; });
            await edit('pokeca', s => { s.tools.pokeca.sideA++; });
            await edit('digimon', s => { s.tools.digimon.secA++; });
            await edit('loveca', s => { s.tools.loveca.noteCountA++; });
            await edit('mtg', s => { s.tools.mtg.lifeA++; });
        };
        const start = (state, layout) => {
            const board = state.tools.nijisanji;
            state.tools = createInitialTools();
            state.turnCountA = 1;
            state.turnCountB = 0;
            state.result = null;
            state.timerSharedSec = 0;
            state.timerRunning = true;
            state.clockAt = Date.now();
            state.lastAction = { id: randomId(), type: 'match_start', turn: 'a', turnCount: 1 };
            Object.assign(state.tools.nijisanji, { mode: board.nextMode ?? board.mode, nextMode: board.nextMode, colorsA: layout,
                colorsB: layout, roundId: state.lastAction.id });
        };
        await seedCounters();
        await edit('choose secret', s => {
            s.gameTitle = 'nijisanji';
            s.tools.nijisanji.nextMode = 2;
            s.lastAction = { id: randomId(), type: 'niji_mode' };
        });
        await edit('initial game after six tools changed', s => start(s, firstLayout));
        await edit('partially lit', s => { s.tools.nijisanji.litA = [2,2,2,2,2,2,0]; });
        assert.deepEqual((await b.readMatch(room.id)).state.tools.nijisanji.colorsA, firstLayout);
        await edit('finish first game', s => {
            s.tools.nijisanji.litA[6] = 2;
            s.result = 'b';
            s.timerRunning = false;
            s.lastAction = { id: randomId(), type: 'victory', msg: 'B', winner: 'b' };
        });
        await assert.rejects(() => edit('invalid deck change during start', s => {
            start(s, nextLayout);
            s.deckB = '合成値';
        }), error => error.cause?.code === 'permission-denied');
        await edit('next game', s => start(s, nextLayout));
        await assert.rejects(() => edit('duplicate start', s => start(s, firstLayout)),
            error => error.cause?.code === 'permission-denied');
        await seedCounters();
        await edit('reset after seven tools changed', s => {
            const previous = s.tools.nijisanji;
            s.tools = createInitialTools();
            Object.assign(s.tools.nijisanji, { mode: previous.mode, colorsA: previous.colorsA, colorsB: previous.colorsB });
            s.turnCountA = 0;
            s.lastAction = { id: randomId(), type: 'match_reset' };
        });
        assert.deepEqual((await b.readMatch(room.id)).state.tools.nijisanji.colorsA, nextLayout);
    });
}
