/*
 * GitHub-overblikket (DESIGN.md §76) - mod en FALSK GitHub og en FALSK Claude.
 *
 * Det, der maales:
 *  1. De rene funktioner: hvad der er et script, hvad der er en samling, og
 *     hvad der kan laeses ud af PowerShell, Python og batch uden at forstaa det.
 *  2. Foerste koersel: notesbogen, én side pr. repo, én pr. script i en samling,
 *     ingen i en app, ingen forks - og resuméer fra AI'en.
 *  3. Anden koersel uden aendringer: ÉT kald til GitHub og intet til AI'en.
 *  4. En aendret fil: adressen flytter, brugerens resumé bliver staaende og
 *     faar »the code changed« - og en fil, der er vaek, arkiveres.
 *  5. Siderne kan ikke udgives, en note i papirkurven laves ikke igen, og en
 *     anden bruger ser intet.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { startServer, klient } from './hjaelp.mjs';

const require = createRequire(import.meta.url);
const synk = require('../app/github_synk.js');

/* =========================================================== rene funktioner */

test('et script er en script-endelse uden for test- og byggemapper', () => {
  assert.ok(synk.erScript('Get-HostIP.ps1'));
  assert.ok(synk.erScript('tools/clean.py'));
  assert.ok(synk.erScript('a/b/c.vts'));
  assert.equal(synk.erScript('README.md'), false);
  assert.equal(synk.erScript('tests/x.py'), false);
  assert.equal(synk.erScript('node_modules/x/index.js'), false);
  assert.equal(synk.erScript('.github/workflows/x.sh'), false);
  assert.equal(synk.erScript('logo.png'), false);
});

test('en samling er scripts UDEN app-markoerer i roden', () => {
  assert.equal(synk.gaetMode(['a.ps1', 'b.ps1', 'README.md']), 'scripts');
  assert.equal(synk.gaetMode(['package.json', 'app/server.js']), 'repo');
  assert.equal(synk.gaetMode(['build_rune.py', 'x.py']), 'repo');
  assert.equal(synk.gaetMode(['README.md']), 'repo', 'ingen scripts = ingen samling');
  const mange = Array.from({ length: 61 }, (_, i) => `s${i}.py`);
  assert.equal(synk.gaetMode(mange), 'repo', 'over 60 scripts er en app');
});

test('PowerShell: SYNOPSIS, DESCRIPTION, parametre og funktioner', () => {
  const kode = [
    '<#',
    '.SYNOPSIS',
    '  Opdaterer agent-cfg paa en Trio-server.',
    '.DESCRIPTION',
    '  Laeser filen og skriver den nye vaerdi.',
    '.PARAMETER Server',
    '  Serveren.',
    '#>',
    'param(',
    '  [Parameter(Mandatory=$true)][string]$Server,',
    '  [string]$Path = "$env:TEMP\\x",',
    '  [switch]$Force = $false',
    ')',
    'function Get-Thing { }',
    'function Set-Thing($a) { }',
  ].join('\n');
  const f = synk.udtraekFakta('Update.ps1', kode);
  assert.equal(f.beskrivelse, 'Opdaterer agent-cfg paa en Trio-server.\n\nLaeser filen og skriver den nye vaerdi.');
  assert.deepEqual(f.parametre, ['-Server', '-Path', '-Force']);
  assert.deepEqual(f.funktioner, ['Get-Thing', 'Set-Thing']);
});

test('PowerShell uden hjaelp: den indledende #-blok, ikke #Requires', () => {
  const f = synk.udtraekFakta('x.ps1', '#Requires -Version 5\n# Rydder gamle logs\n# op hver nat\n\nGet-ChildItem');
  assert.equal(f.beskrivelse, 'Rydder gamle logs\nop hver nat');
});

test('Python: docstring, argparse og offentlige funktioner', () => {
  const kode = '#!/usr/bin/env python3\n"""Konverterer HTML til markdown.\n\nBrug: x.py fil"""\nimport argparse\n'
    + 'p.add_argument("--input")\np.add_argument(\'-v\')\ndef main():\n  pass\ndef _intern():\n  pass\n';
  const f = synk.udtraekFakta('conv.py', kode);
  assert.equal(f.beskrivelse, 'Konverterer HTML til markdown.\n\nBrug: x.py fil');
  assert.deepEqual(f.parametre, ['--input', '-v']);
  assert.deepEqual(f.funktioner, ['main']);
});

test('batch: REM-linjer efter @echo off, og :etiketter', () => {
  const f = synk.udtraekFakta('start.bat', '@echo off\nREM Starter Wireshark\n:: paa det rigtige interface\nset x=1\n:loop\ngoto :eof\n');
  assert.equal(f.beskrivelse, 'Starter Wireshark\npaa det rigtige interface');
  assert.deepEqual(f.funktioner, ['loop']);
});

test('en kommentarramme af ==== er pynt, ikke en beskrivelse', () => {
  const f = synk.udtraekFakta('a.sh', '#!/bin/bash\n# ==========\n# Backup af Hjorten\n# ==========\n');
  assert.equal(f.beskrivelse, 'Backup af Hjorten');
});

test('graensen er ## Details, og resuméet kan skiftes uden at roere resten', () => {
  const krop = '## Summary\n\nGammelt.\n\nMin egen note.\n\n## Details\n\n- x\n';
  const { bruger, maskine } = synk.delKrop(krop);
  assert.equal(maskine, '## Details\n\n- x\n');
  assert.equal(synk.findResume(bruger).tekst, 'Gammelt.\n\nMin egen note.');
  const ny = synk.erstatResume('## Summary\n\nGammelt.\n\n## Mine noter\n\nhej\n', 'Nyt.');
  assert.match(ny, /## Summary\n\nNyt\.\n\n## Mine noter\n\nhej/);
  assert.equal(synk.delKrop('ingen graense').maskine, null);
});

test('AI-tekst kan ikke lave overskrifter - og dermed ikke flytte graensen', () => {
  assert.equal(synk.renAiTekst('## Details\nTekst'), 'Details\nTekst');
  assert.equal(synk.renAiTekst('<think>hmm</think>Svar'), 'Svar');
});

test('ext_id er kort nok til kolonnen, ogsaa for en lang sti', () => {
  const id = synk.extId('o/r', `${'mappe/'.repeat(30)}x.ps1`);
  assert.ok(id.length <= 64);
  assert.equal(id, synk.extId('O/R', `${'mappe/'.repeat(30)}x.ps1`), 'repo-navnet er uden store bogstaver');
});

/* ============================================ mod en falsk GitHub og Claude */

const C1 = '1'.repeat(40);
const C2 = '2'.repeat(40);
const A1 = 'a'.repeat(40);
const gh = {
  scripts: {
    pushed: 'p1', commit: C1,
    filer: {
      'README.md': { sha: 'r1', tekst: '# scripts\nSmaa vaerktoejer.\n' },
      'Get-Host.ps1': { sha: 'g1', tekst: '<#\n.SYNOPSIS\nFinder vaertens IP.\n#>\nparam([string]$Name)\n' },
      'tools/clean.py': { sha: 'c1', tekst: '"""Rydder op."""\ndef main():\n  pass\n' },
      'tests/test_x.py': { sha: 't1', tekst: 'x' },
      'logo.png': { sha: 'l1', tekst: 'x' },
    },
  },
  app: {
    pushed: 'a1', commit: A1,
    filer: {
      'package.json': { sha: 'pj', tekst: '{}' },
      'app/server.js': { sha: 's1', tekst: '// server\n' },
    },
  },
};
const ghKald = [];
const aiKald = [];
let falsk; let srv; let a; let b;

function repoListe() {
  return [
    { full_name: 'o/scripts', name: 'scripts', private: true, fork: false, pushed_at: gh.scripts.pushed, default_branch: 'main', language: 'PowerShell', description: 'Mine scripts' },
    { full_name: 'o/app', name: 'app', private: false, fork: false, pushed_at: gh.app.pushed, default_branch: 'main', language: 'JavaScript', description: '' },
    { full_name: 'o/forked', name: 'forked', private: false, fork: true, pushed_at: 'f1', default_branch: 'main' },
  ];
}

before(async () => {
  falsk = createServer((req, res) => {
    let x = '';
    req.on('data', (d) => { x += d; });
    req.on('end', () => {
      const json = (st, d) => { res.writeHead(st, { 'content-type': 'application/json' }); res.end(JSON.stringify(d)); };
      const u = new URL(req.url, 'http://x');
      // --- Claude
      if (u.pathname === '/v1/models') return json(200, { data: [] });
      if (u.pathname === '/v1/messages') {
        const krop = JSON.parse(x);
        aiKald.push(krop);
        const linjer = String(krop.messages[0].content).split('\n');
        const forste = linjer.find((l) => l.startsWith('File:')) || linjer.find((l) => l.startsWith('Repository:'));
        return json(200, { stop_reason: 'end_turn', content: [{ type: 'text', text: `## Resumé: ${forste}\nKeywords: test` }] });
      }
      // --- GitHub (under /gh)
      if (!u.pathname.startsWith('/gh/')) return json(404, {});
      ghKald.push(req.url);
      const sti = u.pathname.slice(3);
      if (sti === '/user') return json(200, { login: 'o' });
      if (sti === '/user/repos') return json(200, u.searchParams.get('page') === '1' ? repoListe() : []);
      let m = sti.match(/^\/repos\/o\/(\w+)\/commits\/main$/);
      if (m && gh[m[1]]) return json(200, { sha: gh[m[1]].commit });
      m = sti.match(/^\/repos\/o\/(\w+)\/git\/trees\/(\w+)$/);
      if (m && gh[m[1]]) {
        return json(200, { truncated: false, tree: Object.entries(gh[m[1]].filer).map(([p, f]) => ({ path: p, type: 'blob', sha: f.sha, size: f.tekst.length })) });
      }
      m = sti.match(/^\/repos\/o\/(\w+)\/contents\/(.+)$/);
      if (m && gh[m[1]]) {
        const p = decodeURIComponent(m[2]);
        const f = gh[m[1]].filer[p];
        if (!f) return json(404, { message: 'Not Found' });
        return json(200, { type: 'file', size: f.tekst.length, content: Buffer.from(f.tekst).toString('base64'), html_url: `https://github.com/o/${m[1]}/blob/x/${p}` });
      }
      return json(404, { message: 'Not Found' });
    });
  });
  await new Promise((ok) => falsk.listen(0, '127.0.0.1', ok));
  const p = falsk.address().port;
  srv = await startServer({ SAGU_GITHUB_API: `http://127.0.0.1:${p}/gh`, SAGU_ANTHROPIC_URL: `http://127.0.0.1:${p}` });
  a = klient(srv.base); b = klient(srv.base);
  await a.opret('andreas', 'kodeord-1234');
  await a.kald('POST', '/api/v1/admin', { allowRegistration: true });
  await b.opret('bo', 'kodeord-1234');
  assert.equal((await a.kald('POST', '/api/v1/github/token', { token: 'ghp_falsk' })).status, 200);
  assert.equal((await a.kald('POST', '/api/v1/assistant', { provider: 'anthropic', key: 'sk-ant-x', model: 'claude-haiku-5-5' })).status, 200);
});

after(async () => {
  srv.stop();
  falsk.closeAllConnections();
  await new Promise((ok) => falsk.close(ok));
});

async function koerOgVent(k = a) {
  const r = await k.kald('POST', '/api/v1/github/sync/run', {});
  assert.equal(r.status, 202, JSON.stringify(r.data));
  for (let i = 0; i < 200; i += 1) {
    const s = await k.kald('GET', '/api/v1/github/sync');
    if (!s.data.running) return s.data;
    await new Promise((ok) => setTimeout(ok, 25));
  }
  throw new Error('synken blev aldrig faerdig');
}

const noter = async (q) => (await a.kald('GET', `/api/v1/notes?${q}`)).data.notes;
const note = async (id) => (await a.kald('GET', `/api/v1/notes/${id}`)).data.note;
const efterTitel = (liste, t) => liste.find((n) => n.title === t);

let bog; let repoNote; let ps1; let py;

test('indstillingerne gemmes og afvises, naar de er forkerte', async () => {
  assert.equal((await a.kald('POST', '/api/v1/github/sync/settings', { every: '3' })).status, 400);
  const r = await a.kald('POST', '/api/v1/github/sync/settings', { every: '7', language: 'English', rules: { 'o/app': 'repo', 'ikke et repo': 'skip', 'o/x': 'noget' } });
  assert.equal(r.status, 200);
  assert.equal(r.data.every, '7');
  assert.equal(r.data.language, 'English');
  assert.deepEqual(r.data.rules, { 'o/app': 'repo' });
  await a.kald('POST', '/api/v1/github/sync/settings', { rules: {} });
});

test('foerste koersel: én side pr. repo, én pr. script i samlingen, ingen forks', async () => {
  const s = await koerOgVent();
  assert.equal(s.result.ok, true, JSON.stringify(s.result));
  bog = s.notebookId;
  assert.ok(bog, 'notesbogen GitHub er lavet');
  const boeger = (await a.kald('GET', '/api/v1/notebooks')).data.notebooks;
  assert.equal(boeger.find((x) => x.id === bog).name, 'GitHub');

  const top = await noter(`notebook=${bog}&parent=`);
  assert.deepEqual(top.map((n) => n.title).sort(), ['app', 'scripts'], 'forken springes over');
  repoNote = efterTitel(top, 'scripts');
  const under = await noter(`parent=${repoNote.id}`);
  assert.deepEqual(under.map((n) => n.title).sort(), ['Get-Host.ps1', 'tools/clean.py'], 'tests/ og png er ikke scripts');
  assert.equal((await noter(`parent=${efterTitel(top, 'app').id}`)).length, 0, 'en app faar kun sin egen side');
  ps1 = efterTitel(under, 'Get-Host.ps1').id;
  py = efterTitel(under, 'tools/clean.py').id;

  const n = await note(ps1);
  assert.match(n.body, /^## Summary\n\nResumé: File: Get-Host\.ps1/, 'AI-resuméet staar oeverst, uden overskrift');
  assert.match(n.body, /\n## Details\n/);
  assert.match(n.body, /> Finder vaertens IP\./);
  assert.match(n.body, /\*\*Parameters:\*\* `-Name`/);
  assert.match(n.body, new RegExp(`## Code\\n\\nhttps://github.com/o/scripts/blob/${C1}/Get-Host\\.ps1`));
  assert.match((await note(repoNote.id)).body, new RegExp(`## README\\n\\nhttps://github.com/o/scripts/blob/${C1}/README\\.md`));

  assert.equal(aiKald.length, 4, 'to scripts + to repoer');
  assert.equal(aiKald[0].model, 'claude-haiku-5-5');
  assert.match(aiKald[0].system, /Write in English/);
  assert.equal(aiKald[0].tools, undefined, 'resuméet bruger ingen vaerktoejer');
  assert.ok(!ghKald.some((k) => k.includes('forked')), 'en fork spoerges aldrig');
  assert.equal(s.result.oprettet, 4);
});

test('anden koersel uden aendringer: ét kald til GitHub, intet til AI', async () => {
  const foer = { gh: ghKald.length, ai: aiKald.length };
  const s = await koerOgVent();
  assert.equal(ghKald.length - foer.gh, 1, `kun repo-listen: ${ghKald.slice(foer.gh).join(', ')}`);
  assert.equal(aiKald.length - foer.ai, 0);
  assert.equal(s.result.opdateret, 0);
});

test('en aendret fil: ny adresse, brugerens resumé bliver - og en fil, der er vaek, arkiveres', async () => {
  const n = await note(ps1);
  const egen = n.body.replace(/^## Summary\n\n[^\n]*\nKeywords: test/, '## Summary\n\nMit eget resumé.');
  assert.equal((await a.kald('PATCH', `/api/v1/notes/${ps1}`, { body: egen })).status, 200);

  gh.scripts.pushed = 'p2';
  gh.scripts.commit = C2;
  gh.scripts.filer['Get-Host.ps1'] = { sha: 'g2', tekst: '<#\n.SYNOPSIS\nFinder vaertens IP - nu med IPv6.\n#>\n' };
  delete gh.scripts.filer['tools/clean.py'];
  const foer = aiKald.length;
  const s = await koerOgVent();
  assert.equal(s.result.ok, true);

  const ny = await note(ps1);
  assert.match(ny.body, /^## Summary\n\nMit eget resumé\./, 'brugerens resumé skrives aldrig over');
  assert.match(ny.body, /The code changed after this summary was written/);
  assert.match(ny.body, /nu med IPv6/);
  assert.match(ny.body, new RegExp(`/blob/${C2}/Get-Host\\.ps1`));
  assert.ok(!aiKald.slice(foer).some((k) => /Get-Host/.test(k.messages[0].content)), 'AI spoerges ikke om et brugerresumé');
  assert.ok((await note(py)).archivedAt, 'den forsvundne fil er arkiveret, ikke slettet');
});

test('README uaendret = samme adresse, selv om repoet har en ny commit', async () => {
  assert.match((await note(repoNote.id)).body, new RegExp(`/blob/${C1}/README\\.md`));
});

test('siderne kan ikke udgives - hverken bogen eller en note i den', async () => {
  const r1 = await a.kald('POST', '/api/v1/shares', { noteId: ps1 });
  assert.equal(r1.status, 409);
  assert.equal(r1.data.error, 'private_code');
  const r2 = await a.kald('POST', '/api/v1/shares', { notebookId: bog });
  assert.equal(r2.status, 409);
});

test('en note i papirkurven laves ikke igen', async () => {
  assert.equal((await a.kald('DELETE', `/api/v1/notes/${ps1}`)).status, 200);
  gh.scripts.pushed = 'p3';
  gh.scripts.filer['Get-Host.ps1'] = { sha: 'g3', tekst: '# igen\n' };
  await koerOgVent();
  const under = await noter(`parent=${repoNote.id}`);
  assert.ok(!under.some((n) => n.title === 'Get-Host.ps1'), 'brugeren har sagt nej til den side');
});

test('en anden bruger ser intet af det', async () => {
  const s = (await b.kald('GET', '/api/v1/github/sync')).data;
  assert.equal(s.connected, false);
  assert.deepEqual(s.repos, []);
  assert.equal(s.notebookId, null);
  assert.equal((await b.kald('GET', `/api/v1/notes/${repoNote.id}`)).status, 404);
  assert.equal((await b.kald('POST', '/api/v1/github/sync/run', {})).status, 400, 'uden token kan bo ikke starte noget');
});

test('Skip-reglen: repoet spoerges ikke, og dets side arkiveres', async () => {
  await a.kald('POST', '/api/v1/github/sync/settings', { rules: { 'o/app': 'skip' } });
  const foer = ghKald.length;
  const s = await koerOgVent();
  assert.ok(!ghKald.slice(foer).some((k) => k.includes('/repos/o/app')));
  assert.equal(s.repos.find((r) => r.repo === 'o/app').skipped, true);
  const app = (await noter(`notebook=${bog}&parent=&archived=1`)).find((n) => n.title === 'app');
  assert.ok(app.archivedAt);
});

test('et langt script: resumé og »Functions« ser HELE filen, ikke kun 400 linjer (v135)', async () => {
  const linjer = Array.from({ length: 700 }, (_, i) => `x${i} = ${i}`);
  linjer[649] = 'def sidst():';
  gh.scripts.pushed = 'p5';
  gh.scripts.filer['tools/lang.py'] = { sha: 'lang1', tekst: `${linjer.join('\n')}\n` };
  const foer = aiKald.length;
  const s = await koerOgVent();
  assert.equal(s.result.ok, true, JSON.stringify(s.result));
  const nyeKald = aiKald.slice(foer).filter((k) => /tools\/lang\.py/.test(k.messages[0].content));
  assert.equal(nyeKald.length, 1);
  assert.match(nyeKald[0].messages[0].content, /def sidst\(\):/, 'linje 650 skal med til AI');
  assert.match(nyeKald[0].messages[0].content, /File: tools\/lang\.py \(Python, 700 lines\)\n/, 'ingen »first 400 shown« laengere');
  const lang = efterTitel(await noter(`parent=${repoNote.id}`), 'tools/lang.py');
  const n = await note(lang.id);
  assert.match(n.body, /\*\*Functions:\*\* `sidst\(\)`|\*\*Functions:\*\*[^\n]*sidst/);
  assert.match(n.body, /tools\/lang\.py`[^\n]*700 lines/);
});

test('engangs-omskrivningen: AI-resuméer af scripts over 400 linjer skrives om én gang (v135)', async () => {
  // Som foer v135: indstillingen findes ikke, og resuméet er AI'ens.
  const { DatabaseSync } = await import('node:sqlite');
  const d = new DatabaseSync(`${srv.dataDir}/sagu.db`);
  d.prepare("DELETE FROM settings WHERE key = 'gh_sync_full_redo'").run();
  d.close();

  let foer = aiKald.length;
  await koerOgVent();
  const igen = aiKald.slice(foer).map((k) => k.messages[0].content);
  assert.equal(igen.length, 1, `kun det lange script: ${igen.map((t) => t.split('\n')[1]).join(' | ')}`);
  assert.match(igen[0], /tools\/lang\.py/);
  assert.ok(!igen.some((t) => /Get-Host/.test(t)), 'brugerens eget resumé roeres aldrig');

  foer = aiKald.length;
  await koerOgVent();
  assert.equal(aiKald.length - foer, 0, 'det sker kun én gang');
});
