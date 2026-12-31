export function clockValues(state, now = Date.now()) {
    const elapsed = state.timerRunning && state.result === null
        ? Math.max(0, Math.floor((now - state.clockAt) / 1000)) : 0;
    let { timerSharedSec, timerASec, timerBSec } = state;
    if (state.timerMode === 'countup') timerSharedSec = (timerSharedSec + elapsed) % 6000;
    else if (state.timerMode === 'countdown') timerSharedSec = Math.max(0, timerSharedSec - elapsed);
    else if (state.currentTurn === 'a') timerASec = Math.max(0, timerASec - elapsed);
    else timerBSec = Math.max(0, timerBSec - elapsed);
    return { timerSharedSec, timerASec, timerBSec };
}

// Shared clocks keep the same anchor when the active player changes.
export function changeClockTurn(state, next, now = Date.now()) {
    const previous = state.currentTurn;
    if (next === previous) return;
    if (state.timerMode === 'stopwatch' || state.timerMode === 'chess') {
        Object.assign(state, clockValues(state, now), { clockAt: now });
        const outgoing = previous === 'a' ? 'timerASec' : 'timerBSec';
        const incoming = next === 'a' ? 'timerASec' : 'timerBSec';
        if (state.timerMode === 'stopwatch') {
            state[outgoing] = Math.ceil(state[outgoing] / 60) * 60;
        } else if (state[incoming] > 0 && state[incoming] < state.byoyomiSec) {
            state[incoming] = state.byoyomiSec;
        }
    }
    state.currentTurn = next;
}

export function timeoutResult(state, now = Date.now()) {
    if (!state.timerRunning || state.result !== null || state.timerMode === 'countup') return null;
    const values = clockValues(state, now);
    if (state.timerMode === 'countdown') return values.timerSharedSec === 0 ? 'timeup' : null;
    if (state.currentTurn === 'a') return values.timerASec === 0 ? 'b' : null;
    return values.timerBSec === 0 ? 'a' : null;
}

export function targetWins(format) {
    return format === 'BO5' ? 3 : format === 'BO3' ? 2 : 1;
}

export function registerResult(state, side) {
    if (state.result !== null) return false;
    state.result = side;
    if (state.matchFormat !== 'BO1' && (side === 'a' || side === 'b')) {
        state[side === 'a' ? 'matchWinsA' : 'matchWinsB']++;
    }
    state.timerRunning = false;
    return true;
}
