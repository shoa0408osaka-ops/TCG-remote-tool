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
    return phase % 2 === 1 ? (first === 'a' ? 'b' : 'a') : first;
}

const initialRoster = () => ['A', 'B', 'C', 'D'].map(name => ({
    name, initialLife: 110, awakenedLife: 140, initialAtk: 0, awakenedAtk: 0,
    color: 'blue', life: 110, awakened: false
}));
export const leaderColors = ['blue', 'red', 'yellow', 'green'];

export function validLeaderSetup(leader) {
    return typeof leader.name === 'string' && leader.name.trim().length > 0 && leader.name.length <= 40
        && leaderColors.includes(leader.color)
        && [leader.initialAtk, leader.awakenedAtk].every(atk => Number.isSafeInteger(atk) && atk >= 0)
        && [leader.initialLife, leader.awakenedLife].every(life => Number.isInteger(life) && life >= 1 && life <= 1000000);
}

export const maxLeaderLife = leader => leader.awakened ? leader.awakenedLife : leader.initialLife;
export const leaderAtk = leader => leader.awakened ? leader.awakenedAtk : leader.initialAtk;
export const maxPP = game => Math.min(2 + game, 5);

export function nextXrossGame(board, game, carryAwakening) {
    const restore = leaders => leaders.map(leader => {
        const awakened = carryAwakening && leader.awakened;
        return { ...leader, awakened, life: awakened ? leader.awakenedLife : leader.initialLife };
    });
    return { game, started: board.started, roundId: null,
        ppA: maxPP(game), ppB: maxPP(game), leadersA: restore(board.leadersA), leadersB: restore(board.leadersB) };
}

export function changeLeader(leader, operation) {
    if (!validLeaderSetup(leader)) return leader;
    const max = maxLeaderLife(leader);
    if (operation === 'awaken') {
        if (!leader.life || leader.awakened) return leader;
        return { ...leader, awakened: true, life: Math.max(0, leader.awakenedLife - (max - leader.life)) };
    }
    if (![-10, 10].includes(operation)) return leader;
    return { ...leader, life: Math.min(max, Math.max(0, leader.life + operation)) };
}

export const createInitialTools = () => ({
    yugioh: { lpA: 8000, lpB: 8000, countersA: [0,0,0,0,0], countersB: [0,0,0,0,0], phaseIndex: 0, chainCount: 1, noChainA: false, noChainB: false },
    dm: { shieldA: 5, shieldB: 5, manaMaxA: 0, manaAvailA: 0, manaMaxB: 0, manaAvailB: 0, countersA: [0,0,0], countersB: [0,0,0] },
    pokeca: { sideA: 6, sideB: 6 },
    digimon: { secA: 5, secB: 5, memory: 0 },
    loveca: { noteCountA: 0, noteCountB: 0, heartsA: [0,0,0,0,0,0], heartsB: [0,0,0,0,0,0], cyalumeA: 0, cyalumeB: 0, requiredA: Array(7).fill(0), requiredB: Array(7).fill(0), energyA: [3,3], energyB: [3,3], phaseIndex: 0 },
    mtg: { lifeA: 20, lifeB: 20, countersA: [0,0,0,0,0], countersB: [0,0,0,0,0], phaseIndex: 0 },
    holoca: { lifeA: 6, lifeB: 6, initialA: 6, initialB: 6, started: false },
    xross: { game: 1, started: false, roundId: null, ppA: 3, ppB: 3, leadersA: initialRoster(), leadersB: initialRoster() },
    union: { lifeA: 7, lifeB: 7, apA: [0,0], apB: [0,0], opener: 'a', phaseIndex: 0,
        colorsA: [0,0,0,0,0], colorsB: [0,0,0,0,0] },
    shadowverse: { lifeA: 20, lifeB: 20, ppA: [0,0], ppB: [0,0], sepA: true, sepB: true,
        epA: [], epB: [], classA: 0, classB: 0 },
    ws: { clockA: [0,0], clockB: [0,0], stockA: 0, stockB: 0, phaseIndex: 0 },
    nijisanji: { litA: Array(7).fill(0), litB: Array(7).fill(0), colorsA: fixedColors(), colorsB: fixedColors(), mode: 1, phaseIndex: 0, roundId: null }
});

export const createDefaultState = () => ({
    nameA: 'プレイヤーA', nameB: 'プレイヤーB', colorA: 'sky', colorB: 'rose',
    deckA: '', deckB: '', effects: 'normal',
    firstPlayer: 'a', currentTurn: 'a', turnCountA: 0, turnCountB: 0,
    gameTitle: 'yugioh', matchFormat: 'BO1', matchWinsA: 0, matchWinsB: 0,
    timerMode: 'countup', timeLimitSec: 1200, byoyomiSec: 30,
    timerSharedSec: 0, timerASec: 1200, timerBSec: 1200, timerRunning: true,
    tools: createInitialTools(), lastAction: null, clockAt: Date.now(), result: null, roundId: null, exResult: false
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
    const merge = (old, changed, latest, field = '') => {
        if (equal(old, changed)) return latest;
        if (equal(old, latest)) return changed;
        if (old === null || typeof old !== 'object' || Object.hasOwn(old, 'awakenedLife')) return conflict();
        if (/^(?:energy|ap|pp|clock)[AB]$/.test(field)) return conflict();
        if (Array.isArray(old)) return old.map((value, i) => merge(value, changed[i], latest[i]));
        return Object.fromEntries(Object.keys(old).map(key =>
            [key, merge(old[key], changed[key], latest[key], key)]));
    };
    const tools = merge(before.tools, proposed.tools, current.tools);
    if (current.gameTitle === 'xross' && current.result === null && tools.xross?.started
        && [tools.xross.leadersA, tools.xross.leadersB].some(row => row.every(leader => leader.life === 0))) conflict();
    if (current.gameTitle === 'nijisanji' && current.result === null
        && [tools.nijisanji.litA, tools.nijisanji.litB].some(row => row.every(light => light === 2))) conflict();
    return { ...withoutTools(current), tools };
}

export const resourceTitles = ['union', 'shadowverse', 'ws'];
export const shadowClasses = ['未選択', 'エルフ', 'ロイヤル', 'ウィッチ', 'ドラゴン', 'ナイトメア', 'ビショップ'];
export const maxEnergy = Number.MAX_SAFE_INTEGER;

export function adjustBudget([available, maximum], delta, changeMaximum = false) {
    if (!changeMaximum) return [Math.min(maximum, Math.max(0, available + delta)), maximum];
    const nextMax = Math.min(maxEnergy, Math.max(0, maximum + delta));
    return [Math.min(nextMax, available + (nextMax > maximum ? 1 : 0)), nextMax];
}

export function nextBudget([, maximum], cap = maxEnergy) {
    const next = Math.min(cap, maximum + 1);
    return [next, next];
}

export function unionAp(turn, first) {
    return turn < 1 ? 0 : turn === 1 && first ? 1 : turn < 3 ? 2 : 3;
}

export function moveWsClock([clock, level], change) {
    if (level >= 4) return [clock, level];
    const next = Math.max(0, clock + change);
    return next === 7 ? [0, level + 1] : [next, level];
}

export function replenishTurn(state) {
    const title = state.gameTitle;
    const side = state.currentTurn.toUpperCase();
    const board = state.tools[title];
    if (title === 'union') {
        const limit = unionAp(state['turnCount' + side], state.currentTurn === board.opener);
        board['ap' + side] = [limit, limit];
    } else if (title === 'shadowverse') {
        board['pp' + side] = nextBudget(board['pp' + side], 10);
    } else if (title === 'loveca') {
        for (const player of ['A', 'B']) board['energy' + player] = nextBudget(board['energy' + player]);
    }
}

export function prepareTitleRound(state, previousTools) {
    if (state.gameTitle === 'shadowverse') {
        const board = state.tools.shadowverse;
        board.classA = previousTools.shadowverse.classA;
        board.classB = previousTools.shadowverse.classB;
        board['ep' + (state.firstPlayer === 'a' ? 'B' : 'A')] = [true, true, true];
    }
    if (state.gameTitle === 'union') state.tools.union.opener = state.firstPlayer;
    replenishTurn(state);
}
