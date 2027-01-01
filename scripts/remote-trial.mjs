import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const sourceRoot = fileURLToPath(new URL('../', import.meta.url));
const productionProject = 'tcg-remote-tool';
const denyAll = `rules_version = '2';
service cloud.firestore {
  match /databases/{db}/documents/{document=**} {
    allow read, write: if false;
  }
}
`;

export async function trialRules() {
    const [base, gate] = await Promise.all([
        readFile(join(sourceRoot, 'firestore.rules'), 'utf8'),
        readFile(join(sourceRoot, 'rules/remote-trial-gate.rules'), 'utf8')
    ]);
    const anchor = /    \/\/ BEGIN SERVICE GATE[\s\S]+?    \/\/ END SERVICE GATE/;
    if (base.split(anchor).length !== 2) throw new Error('Base auth rule changed. Review the trial overlay.');
    return '// Remote trial only. Generated from firestore.rules and rules/remote-trial-gate.rules.\n'
        + base.replace(anchor, () => gate.trimEnd());
}

export async function stageTrial(output, web, expected) {
    const { projectId, authDomain, appId, messagingSenderId, apiKey } = web;
    const { project, site, origin, app, number, stun, friends = false, sha } = expected;
    if (!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(project)
        || project === productionProject || project.startsWith('demo-')
        || projectId !== project || site !== project || origin !== `https://${site}.web.app`
        || authDomain !== `${project}.firebaseapp.com`
        || !/^\d+$/.test(number) || messagingSenderId !== number
        || appId !== app || !/^1:\d+:web:[a-f0-9]+$/.test(app) || !app.startsWith(`1:${number}:web:`)
        || typeof apiKey !== 'string' || !/^AIza[\w-]{35}$/.test(apiKey)
        || !['none', 'google'].includes(stun)
        || (sha !== undefined && !/^[0-9a-f]{40}$/.test(sha))
        || (friends && project !== 'tcg-remote-tool-test')) {
        throw new Error('Trial Console identity, web config or STUN selection did not match.');
    }

    const disabled = await readFile(join(sourceRoot, 'online-config.js'), 'utf8');
    if (!/^export const approvedOnline = null;\s*$/m.test(disabled)) {
        throw new Error('Source online configuration is not disabled.');
    }
    const rules = friends ? await readFile(join(sourceRoot, 'firestore.rules'), 'utf8') : await trialRules();
    const rulesFile = friends ? 'firestore.friends.rules' : 'firestore.trial.rules';
    const rulesConfig = friends ? 'firebase.friends.json' : 'firebase.trial.json';
    // mkdir without recursive mode prevents reuse of an existing staging directory.
    await mkdir(output);
    const publicDir = join(output, 'public');
    await mkdir(publicDir);
    const source = async name => (await readFile(join(sourceRoot, name), 'utf8')).replaceAll('\r\n', '\n');
    const sourceHtml = await source('index.html');
    const buildHtml = sha ? sourceHtml.replaceAll('data-build-version>v0.4.0 · 開発',
        `data-build-version="${sha}" title="${sha}">v0.4.0 · ${sha.slice(0, 8)}`) : sourceHtml;
    const settings = {
        origin, pathPrefix: '/', firebase: { projectId, authDomain, appId, apiKey },
        iceServers: stun === 'google' ? [{ urls: 'stun:stun.l.google.com:19302' }] : []
    };
    const json = data => JSON.stringify(data, null, 2) + '\n';
    const file = (name, data) => writeFile(join(output, name), data);
    await Promise.all([
        file('public/index.html', buildHtml),
        ...['room.js', 'clock.js', 'match-state.js', 'media.js', 'app.css'].map(async name =>
            file('public/' + name, await source(name))),
        file('public/online-config.js', 'export const approvedOnline = ' + json(settings).trimEnd() + ';\n'),
        file('firestore.deny.rules', denyAll),
        file(rulesFile, rules),
        file('firebase.json', json({ firestore: { rules: 'firestore.deny.rules' } })),
        file(rulesConfig, json({ firestore: { rules: rulesFile } })),
        file('firebase.hosting.json', json({ hosting: { site, public: 'public',
            headers: [{ source: '**', headers: [{ key: 'Cache-Control', value: 'no-store' }] }] } }))
    ]);
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
    const [output, config, project, site, origin, app, number, stun, mode, sha] = process.argv.slice(2);
    const web = JSON.parse((await readFile(config, 'utf8')).replace(/^\uFEFF/, ''));
    await stageTrial(output, web, { project, site, origin, app, number, stun, friends: mode === 'friends', sha });
}
