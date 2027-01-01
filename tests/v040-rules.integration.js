import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import * as sdk from 'firebase/firestore';
import { createRoomStore, DEMO_PROJECT, randomId } from '../room.js';
import { createDefaultState, createInitialTools, moveWsClock, prepareTitleRound, replenishTurn } from '../match-state.js';
import { registerResult } from '../clock.js';

test('new titles: turns, atomic normal victory, EX WIN and legacy namespace denial', async t => {
    const env = await initializeTestEnvironment({
        projectId: DEMO_PROJECT, firestore: { rules: await readFile('firestore.rules','utf8') }
    });
    t.after(() => env.cleanup());
    await env.clearFirestore();
    await env.withSecurityRulesDisabled(ctx => sdk.setDoc(sdk.doc(ctx.firestore(), 'friendAccess','current'),
        { enabled: true, allowedUids: ['a','b'] }));
    const clients = ['a','b','c'].map(uid => env.authenticatedContext(uid, {
        firebase: { sign_in_provider: 'anonymous' }
    }).firestore());
    const [a,b,c] = clients.map((db,i) => createRoomStore(db,sdk,['a','b','c'][i]));
    for (const title of ['loveca','union','shadowverse','ws']) {
        const initial = { ...createDefaultState(), gameTitle: title, firstPlayer:'b', currentTurn:'b' };
        const room = await a.create(initial);
        await b.join(room.code);
        await assert.rejects(() => c.readMatch(room.id), { code:'permission-denied' });
        await assert.rejects(() => sdk.getDocFromServer(sdk.doc(clients[0],'expansion32Rooms',room.id)),
            { code:'permission-denied' });
        async function edit(actor, fn) {
            const before = await actor.readMatch(room.id);
            const state = structuredClone(before.state);
            fn(state);
            return (await actor.update(room.id,before,state)).state;
        }
        const start = state => {
            const previous = state.tools;
            state.tools = createInitialTools();
            Object.assign(state,{ roundId:randomId(), currentTurn:'b', turnCountA:title === 'loveca' ? 1 : 0,
                turnCountB:1, timerRunning:true, result:null, exResult:false });
            prepareTitleRound(state, previous);
            state.lastAction = { id:state.roundId, type:'match_start', turn:'b', turnCount:1 };
        };
        await edit(a,start);
        if (title !== 'loveca') {
            const ready = await b.readMatch(room.id);
            const book = structuredClone(ready.state);
            if (title === 'union') book.tools.union.apB = [3,3];
            if (title === 'shadowverse') book.tools.shadowverse.ppB = [10,10];
            if (title === 'ws') book.tools.ws.clockA = [0,3];
            await assert.rejects(() => b.update(room.id,ready,book), {code:'permission-denied'});
            for (let i = 0; i < 4; i++) {
                await edit(a,state => {
                    state.currentTurn = state.currentTurn === 'a' ? 'b' : 'a';
                    const count = ++state['turnCount' + state.currentTurn.toUpperCase()];
                    replenishTurn(state);
                    state.lastAction = { id:randomId(), type:'turn_count', turn:state.currentTurn, turnCount:count };
                });
            }
        }
        const finish = (state,type,winner) => {
            registerResult(state, winner);
            state.exResult = type === 'ex_win';
            state.lastAction = { id: randomId(), type, winner, msg:'検証' };
        };
        if (title === 'union' || title === 'shadowverse') {
            await edit(b,state => { state.tools[title].lifeB = 1; });
            await edit(a,state => { state.tools[title].lifeB = 0; finish(state,'victory','a'); });
        } else if (title === 'ws') {
            for (let i = 0; i < 28; i++) await edit(i % 2 ? a : b,state => {
                state.tools.ws.clockB = moveWsClock(state.tools.ws.clockB, 1);
                if (i === 27) finish(state,'victory','a');
            });
        } else await edit(a,state => {
            state.tools.loveca.noteCountA = 3;
            finish(state,'victory','a');
        });
        assert.equal((await b.readMatch(room.id)).state.result,'a');
        await edit(b,start);
        await edit(b,state => finish(state,'ex_win','b'));
        assert.equal((await a.readMatch(room.id)).state.result,'b');
        t.diagnostic(title + ': validated transactions and both outcomes');
    }
});
