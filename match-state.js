export const fixedColors = () => [0, 1, 2, 3, 4, 5, 6];

export function shuffleColors(random = Math.random) {
    const colors = fixedColors();
    for (let index = colors.length - 1; index > 0; index--) {
        const other = Math.floor(random() * (index + 1));
        [colors[index], colors[other]] = [colors[other], colors[index]];
    }
    return colors;
}

export function heartRequirements(held, required) {
    const fulfilled = held.map((count, color) => count >= required[color]);
    const surplus = held.reduce((total, count, color) => total + Math.max(0, count - required[color]), 0);
    return { fulfilled, surplus, met: fulfilled.every(Boolean) && surplus >= required[6] };
}

export function lovecaTurn(first, phase) {
    return phase === 1 || phase === 4 ? (first === 'a' ? 'b' : 'a') : first;
}

export const createInitialTools = () => ({
    yugioh: { lpA: 8000, lpB: 8000, countersA: [0,0,0,0,0], countersB: [0,0,0,0,0], phaseIndex: 0, chainCount: 1, noChainA: false, noChainB: false },
    dm: { shieldA: 5, shieldB: 5, manaMaxA: 0, manaAvailA: 0, manaMaxB: 0, manaAvailB: 0, countersA: [0,0,0], countersB: [0,0,0] },
    pokeca: { sideA: 6, sideB: 6 },
    digimon: { secA: 5, secB: 5, memory: 0 },
    loveca: { noteCountA: 0, noteCountB: 0, heartsA: [0,0,0,0,0,0], heartsB: [0,0,0,0,0,0], cyalumeA: 0, cyalumeB: 0, requiredA: Array(7).fill(0), requiredB: Array(7).fill(0), phaseIndex: 0 },
    mtg: { lifeA: 20, lifeB: 20, countersA: [0,0,0,0,0], countersB: [0,0,0,0,0], phaseIndex: 0 },
    nijisanji: { litA: Array(7).fill(0), litB: Array(7).fill(0), colorsA: fixedColors(), colorsB: fixedColors(), mode: 1, phaseIndex: 0 }
});

export const createDefaultState = () => ({
    nameA: 'プレイヤーA', nameB: 'プレイヤーB', colorA: 'sky', colorB: 'rose',
    deckA: '', deckB: '', effects: 'normal',
    firstPlayer: 'a', currentTurn: 'a', turnCountA: 0, turnCountB: 0,
    gameTitle: 'yugioh', matchFormat: 'BO1', matchWinsA: 0, matchWinsB: 0,
    timerMode: 'countup', timeLimitSec: 1200, byoyomiSec: 30,
    timerSharedSec: 0, timerASec: 1200, timerBSec: 1200, timerRunning: true,
    tools: createInitialTools(), lastAction: null, clockAt: Date.now(), result: null
});

// Firestore maps are unordered. Array positions, including counter slots, are significant.
export function sameMatchValue(left, right) {
    if (left === right) return true;
    if (left === null || right === null || typeof left !== 'object' || typeof right !== 'object') return false;
    if (Array.isArray(left) || Array.isArray(right)) {
        return Array.isArray(left) && Array.isArray(right) && left.length === right.length
            && left.every((value, index) => sameMatchValue(value, right[index]));
    }
    const keys = Object.keys(left);
    return keys.length === Object.keys(right).length
        && keys.every(key => Object.hasOwn(right, key) && sameMatchValue(left[key], right[key]));
}

// Merge only non-overlapping counter changes in the same game context.
// Turn, timer, outcome and reset operations must be retried on a fresh state.
export function reconcileState(before, proposed, current) {
    const equal = sameMatchValue;
    if (equal(before, current)) return proposed;
    const withoutTools = ({ tools, ...rest }) => rest;
    const conflict = () => { throw new Error('同時操作がありました。最新状態で再操作してください'); };
    const sameContext = (a, b) => Object.keys(a).every(key => key === 'tools' || equal(a[key], b[key]));
    if (!sameContext(before, proposed) || !sameContext(before, current)) conflict();
    const merge = (old, changed, latest) => {
        if (equal(old, changed)) return latest;
        if (equal(old, latest)) return changed;
        if (old === null || typeof old !== 'object') return conflict();
        if (Array.isArray(old)) return old.map((value, i) => merge(value, changed[i], latest[i]));
        return Object.fromEntries(Object.keys(old).map(key =>
            [key, merge(old[key], changed[key], latest[key])]));
    };
    return { ...withoutTools(current), tools: merge(before.tools, proposed.tools, current.tools) };
}
