/*
 * Sagu -> GitHub-overblik (DESIGN.md §76). Én note pr. repo, og i en
 * script-samling én underside pr. script - med et resumé fra brugerens egen AI.
 *
 * Andreas, 2026-12-18: »et bedre overblik over mine scripts/koder som ligger paa
 * github og muligheden for at kunne faa lavet nogle gode beskrivelser til mine
 * scripts af claude«. Importen skal kunne koere én gang i doegnet eller hver 7. dag.
 *
 * ── Grænsen er `## Details` ────────────────────────────────────────────────
 *
 * Alt fra den foerste linje `## Details` og ned er SYNKENS og skrives om, naar
 * filen aendrer sig. Alt over den er brugerens. Resuméet staar over linjen, og
 * synken roerer det kun, hvis AI'en skrev det sidst (`summary_by = 'ai'` og
 * teksten har stadig den hash, AI'en efterlod).
 *
 * ── Kaldene ───────────────────────────────────────────────────────────────
 *
 * Én liste over repoer. Et repo, hvis `pushed_at` er uaendret, koster INTET
 * mere. Et aendret repo koster commit + trae, og kun aendrede filer hentes -
 * gennem `github.hent`, der samtidig fylder `github_cache` (frosne filer
 * caches for evigt, saa naeste optegning og naeste resumé er gratis).
 *
 * Kaster aldrig mod kalderen: resultatet er { ok, ... } eller { ok:false, fejl }.
 */

'use strict';

const crypto = require('node:crypto');
const ghShared = require('./shared/github.js');

/** Script-endelser. Alt andet er ikke et »script« i overblikket. */
const SCRIPT_ENDELSER = new Set([
  'ps1', 'psm1', 'py', 'sh', 'bash', 'zsh', 'bat', 'cmd', 'sql', 'vts', 'vbs',
  'js', 'mjs', 'cjs', 'ts', 'rb', 'pl', 'php', 'lua', 'ahk', 'reg', 'applescript',
]);

/** Mapper, hvis indhold aldrig er brugerens scripts. */
const SKIP_MAPPER = new Set([
  'node_modules', '.github', 'vendor', 'dist', 'build', '__pycache__', 'venv', '.venv',
  'test', 'tests', '.git', 'site-packages',
]);

/** Filer i roden, der goer et repo til en APP og ikke en script-samling. */
const APP_MARKOERER = new Set([
  'package.json', 'build_rune.py', 'pyproject.toml', 'setup.py', 'go.mod', 'cargo.toml', 'dockerfile',
]);

const MAKS_SCRIPTS = 60;        // flere end det = en app, ikke en samling
const MAKS_RESUMEER = 60;
const MAKS_AI_TEGN = 40000;      // af koden til ét resumé (~1.000-1.500 linjer)
const GAMMELT_LOFT = 400;        // linjer, AI'en saa foer v135       // pr. koersel - resten tages naeste gang
const MAKS_SIDER = 10;          // 1.000 repoer er nok for én person
const PLADSHOLDER = '_No summary yet._';
const MODES = ['auto', 'scripts', 'repo', 'skip'];

const SPROG_NAVN = {
  ps1: 'PowerShell', psm1: 'PowerShell', py: 'Python', sh: 'Shell', bash: 'Shell', zsh: 'Shell',
  bat: 'Batch', cmd: 'Batch', sql: 'SQL', vts: 'VTS', vbs: 'VBScript', js: 'JavaScript',
  mjs: 'JavaScript', cjs: 'JavaScript', ts: 'TypeScript', rb: 'Ruby', pl: 'Perl', php: 'PHP',
  lua: 'Lua', ahk: 'AutoHotkey', reg: 'Registry', applescript: 'AppleScript',
};

/* ------------------------------------------------------------ rene hjaelpere */

const endelse = (sti) => { const m = String(sti || '').match(/\.([A-Za-z0-9]+)$/); return m ? m[1].toLowerCase() : ''; };
const sprogNavn = (sti) => SPROG_NAVN[endelse(sti)] || (endelse(sti) ? endelse(sti).toUpperCase() : 'File');
const sha1 = (s) => crypto.createHash('sha1').update(String(s)).digest('hex');
const kort = (sha) => String(sha || '').slice(0, 7);

/** Er stien et script, overblikket skal have en side til? */
function erScript(sti) {
  const dele = String(sti || '').split('/');
  if (dele.some((d) => SKIP_MAPPER.has(d.toLowerCase()))) return false;
  if (dele.some((d) => d.startsWith('.') && d !== '.')) return false;
  return SCRIPT_ENDELSER.has(endelse(sti));
}

/**
 * Er repoet en script-SAMLING? Ren funktion af traeets stier.
 * @returns {'scripts'|'repo'}
 */
function gaetMode(stier) {
  const rod = stier.filter((s) => !s.includes('/')).map((s) => s.toLowerCase());
  if (rod.some((s) => APP_MARKOERER.has(s))) return 'repo';
  const n = stier.filter(erScript).length;
  return n >= 1 && n <= MAKS_SCRIPTS ? 'scripts' : 'repo';
}

/** `ejer/repo/sti` -> ext_id. En sti kan vaere laengere end kolonnens 64 tegn. */
const extId = (repo, sti) => `gh:${sha1(`${String(repo).toLowerCase()}/${sti || ''}`)}`;

/** Adressen paa én fil, frosset til en commit. Hvert led kodes (æøå, mellemrum). */
function filAdresse(repo, ref, sti) {
  return `https://github.com/${repo}/blob/${ref}/${String(sti).split('/').map(encodeURIComponent).join('/')}`;
}

/* --------------------------------------------------------- fakta af koden */

/** Den indledende kommentarblok - efter shebang, encoding og tomme linjer. */
function indledendeKommentar(tekst, sti) {
  const e = endelse(sti);
  const linjer = String(tekst || '').split('\n');
  let i = 0;
  while (i < linjer.length && (/^#!/.test(linjer[i]) || /^\s*$/.test(linjer[i]) || /coding[:=]/.test(linjer[i]) && /^#/.test(linjer[i]))) i += 1;
  const rest = linjer.slice(i).join('\n');
  // Blokkommentar: /* */, <# #>, """ """
  const blok = rest.match(/^\s*(?:\/\*+([\s\S]*?)\*\/|<#([\s\S]*?)#>|("""|''')([\s\S]*?)\3)/);
  if (blok) return (blok[1] || blok[2] || blok[4] || '').split('\n').map((l) => l.replace(/^\s*\*\s?/, '')).join('\n');
  const praefiks = e === 'bat' || e === 'cmd' ? /^\s*(?:@?rem\b|::)\s?/i
    : e === 'sql' || e === 'lua' ? /^\s*--\s?/
      : e === 'js' || e === 'mjs' || e === 'cjs' || e === 'ts' || e === 'php' ? /^\s*\/\/\s?/
        : e === 'vbs' || e === 'vts' ? /^\s*(?:'|rem\b)\s?/i
          : e === 'reg' || e === 'ahk' ? /^\s*;\s?/
            : /^\s*#\s?/;
  const ud = [];
  for (const l of rest.split('\n')) {
    if (/^\s*@?echo\s+off\s*$/i.test(l) && !ud.length) continue;
    if (!praefiks.test(l)) break;
    if (/^\s*#requires\b/i.test(l)) continue;
    ud.push(l.replace(praefiks, ''));
  }
  return ud.join('\n');
}

/** Ét afsnit af PowerShells hjaelp: `.SYNOPSIS`, `.DESCRIPTION` ... */
function psHjaelp(tekst, noegle) {
  const blok = String(tekst || '').match(/<#([\s\S]*?)#>/);
  if (!blok) return '';
  const m = blok[1].match(new RegExp(`^\\s*\\.${noegle}\\b[^\\n]*\\n([\\s\\S]*?)(?=^\\s*\\.[A-Z]+\\b|$(?![\\s\\S]))`, 'mi'));
  return m ? m[1] : '';
}

/** Rydder en beskrivelse til hoejst ~700 tegn, linjeskift bevaret. */
function renBeskrivelse(raa) {
  const linjer = String(raa || '').replace(/\r/g, '').split('\n').map((l) => l.replace(/\s+$/, '').replace(/^\s+/, ''));
  while (linjer.length && !linjer[0]) linjer.shift();
  while (linjer.length && !linjer[linjer.length - 1]) linjer.pop();
  let ud = linjer.filter((l, i) => l || (linjer[i - 1] && linjer[i - 1] !== '')).join('\n');
  // En kommentarramme af ===== eller ----- er pynt, ikke en beskrivelse.
  ud = ud.split('\n').filter((l) => !/^[=\-*#_~]{4,}$/.test(l)).join('\n').trim();
  if (ud.length > 700) ud = `${ud.slice(0, 700).replace(/\s+\S*$/, '')} …`;
  return ud;
}

/** Klammerne efter `param(` - balanceret, ikke regex-graadig. */
function parenBlok(tekst, start) {
  let dybde = 0;
  for (let i = start; i < tekst.length; i += 1) {
    if (tekst[i] === '(') dybde += 1;
    else if (tekst[i] === ')') { dybde -= 1; if (!dybde) return tekst.slice(start + 1, i); }
  }
  return '';
}

const unik = (liste, max) => [...new Set(liste)].slice(0, max);

/**
 * Det, der kan laeses ud af koden uden at forstaa den: beskrivelse,
 * parametre og funktionsnavne. Ren funktion - testes i node.
 *
 * @returns {{beskrivelse:string, parametre:string[], funktioner:string[]}}
 */
function udtraekFakta(sti, tekst) {
  const t = String(tekst || '').replace(/\r\n?/g, '\n');
  const e = endelse(sti);
  let beskrivelse = '';
  let parametre = [];
  let funktioner = [];

  if (e === 'ps1' || e === 'psm1') {
    const syn = psHjaelp(t, 'SYNOPSIS');
    const besk = psHjaelp(t, 'DESCRIPTION');
    beskrivelse = [syn, besk].map((s) => renBeskrivelse(s)).filter(Boolean).join('\n\n')
      || renBeskrivelse(indledendeKommentar(t, sti));
    const p = t.search(/^\s*param\s*\(/im);
    if (p >= 0) {
      const blok = parenBlok(t, t.indexOf('(', p));
      // Variablen efter typen: `[string]$Server = 'x'`. `$env:` og `$true` er ikke parametre.
      parametre = unik((blok.match(/\$[A-Za-z_]\w*(?![\w:])/g) || [])
        .map((v) => v.slice(1))
        .filter((v) => !/^(true|false|null|env|PSScriptRoot|PSCommandPath|_)$/i.test(v))
        .map((v) => `-${v}`), 20);
    }
    funktioner = unik((t.match(/^\s*function\s+([\w-]+)/gmi) || []).map((l) => l.replace(/^\s*function\s+/i, '')), 20);
  } else if (e === 'py') {
    const doc = t.match(/^(?:\s*#[^\n]*\n|\s*\n)*\s*[rRuU]?("""|''')([\s\S]*?)\1/);
    beskrivelse = renBeskrivelse(doc ? doc[2] : indledendeKommentar(t, sti));
    parametre = unik((t.match(/add_argument\(\s*['"](-{1,2}[\w-]+)['"]/g) || [])
      .map((l) => l.replace(/^add_argument\(\s*['"]/, '').replace(/['"]$/, '')), 20);
    funktioner = unik((t.match(/^(?:async\s+)?def\s+(\w+)/gm) || []).map((l) => l.replace(/^(?:async\s+)?def\s+/, ''))
      .filter((f) => !f.startsWith('_')), 20);
  } else {
    beskrivelse = renBeskrivelse(indledendeKommentar(t, sti));
    if (e === 'sh' || e === 'bash' || e === 'zsh') {
      funktioner = unik((t.match(/^\s*(?:function\s+)?([A-Za-z_][\w-]*)\s*\(\)\s*\{/gm) || [])
        .map((l) => l.replace(/^\s*(?:function\s+)?/, '').replace(/\s*\(\)\s*\{$/, '')), 20);
    } else if (['js', 'mjs', 'cjs', 'ts'].includes(e)) {
      funktioner = unik((t.match(/^(?:export\s+)?(?:async\s+)?function\s+(\w+)/gm) || [])
        .map((l) => l.replace(/^(?:export\s+)?(?:async\s+)?function\s+/, '')), 20);
    } else if (e === 'vts' || e === 'vbs') {
      funktioner = unik((t.match(/^\s*(?:public\s+|private\s+)?(?:function|sub)\s+(\w+)/gmi) || [])
        .map((l) => l.replace(/^\s*(?:public\s+|private\s+)?(?:function|sub)\s+/i, '')), 20);
    } else if (e === 'bat' || e === 'cmd') {
      funktioner = unik((t.match(/^:([A-Za-z_]\w*)\s*$/gm) || []).map((l) => l.slice(1))
        .filter((f) => f.toLowerCase() !== 'eof'), 20);
    }
  }
  return { beskrivelse, parametre, funktioner };
}

/* ----------------------------------------------------------- notens tekst */

/** Teksten -> brugerens del (over `## Details`) og synkens. */
function delKrop(body) {
  const b = String(body || '');
  const m = b.match(/^## Details[ \t]*$/m);
  if (!m) return { bruger: b, maskine: null };
  return { bruger: b.slice(0, m.index), maskine: b.slice(m.index) };
}

/** Resuméet: teksten mellem `## Summary` og naeste `## `-overskrift. */
function findResume(bruger) {
  const b = String(bruger || '');
  const m = b.match(/^## Summary[ \t]*\n/m);
  if (!m) return null;
  const start = m.index + m[0].length;
  const naeste = b.slice(start).search(/^## /m);
  const slut = naeste < 0 ? b.length : start + naeste;
  return { start, slut, tekst: b.slice(start, slut).trim() };
}

function erstatResume(bruger, ny) {
  const r = findResume(bruger);
  if (!r) return `## Summary\n\n${ny}\n\n${String(bruger || '').replace(/^\s+/, '')}`;
  return `${bruger.slice(0, r.start)}\n${ny}\n\n${bruger.slice(r.slut).replace(/^\s+/, '')}`;
}

/** Hele noten: brugerens del + synkens. Én tom linje imellem. */
function samlKrop(bruger, maskine) {
  const b = String(bruger || '').replace(/\s+$/, '');
  return `${b ? `${b}\n\n` : ''}${maskine.replace(/\s+$/, '')}\n`;
}

const RESUME_HASH = (s) => sha1(String(s || '').trim());

/** En AI-tekst maa ikke kunne flytte graensen eller lave overskrifter. */
function renAiTekst(raa) {
  return String(raa || '').replace(/<think>[\s\S]*?<\/think>/g, '')
    .split('\n').map((l) => l.replace(/^#{1,6}\s+/, '')).join('\n').trim().slice(0, 4000);
}

const kodeListe = (liste) => liste.map((x) => `\`${x.replace(/`/g, '')}\``).join(' · ');

function citat(tekst) {
  return String(tekst || '').split('\n').map((l) => (l ? `> ${l}` : '>')).join('\n');
}

const FORAELDET = '> [!NOTE]\n> The code changed after this summary was written.';

function scriptDetaljer(o) {
  const ud = ['## Details', ''];
  ud.push(`- **Repository:** [${o.repoNavn}](https://github.com/${o.repo})${o.privat ? ' · private' : ''}`);
  const linjer = o.linjer ? ` · ${o.linjer} lines` : (o.fejl ? ` · ${o.fejl}` : '');
  ud.push(`- **File:** \`${o.sti.replace(/`/g, '')}\` · ${sprogNavn(o.sti)}${linjer}`);
  ud.push(`- **Commit:** \`${kort(o.ref)}\``);
  if (o.foraeldet) ud.push('', FORAELDET);
  if (o.fakta.beskrivelse) ud.push('', citat(o.fakta.beskrivelse));
  const ekstra = [];
  if (o.fakta.parametre.length) ekstra.push(`- **Parameters:** ${kodeListe(o.fakta.parametre)}`);
  if (o.fakta.funktioner.length) ekstra.push(`- **Functions:** ${kodeListe(o.fakta.funktioner)}`);
  if (ekstra.length) ud.push('', ...ekstra);
  ud.push('', '## Code', '', filAdresse(o.repo, o.ref, o.sti));
  return ud.join('\n');
}

function repoDetaljer(o) {
  const ud = ['## Details', ''];
  const sprog = o.sprog ? ` · ${o.sprog}` : '';
  ud.push(`- **Repository:** [${o.repoNavn}](https://github.com/${o.repo})${o.privat ? ' · private' : ''}${sprog}`);
  ud.push(`- **Branch:** \`${o.gren}\` at \`${kort(o.ref)}\``);
  ud.push(o.mode === 'scripts'
    ? `- **Scripts:** ${o.scripts} — one page each, below this one`
    : `- **Files:** ${o.filer}${o.scripts ? ` (${o.scripts} scripts)` : ''} — one page for the whole repository`);
  if (o.foraeldet) ud.push('', FORAELDET);
  if (o.beskrivelse) ud.push('', citat(renBeskrivelse(o.beskrivelse)));
  if (o.readme) ud.push('', '## README', '', filAdresse(o.repo, o.readme.ref, o.readme.sti));
  return ud.join('\n');
}

/* ------------------------------------------------------------------ jobbet */

function opret(srv) {
  /*
   * srv = { db, github, ai, getSetting, setSetting, opretNote, gemNote,
   *         opretNotesbog, nu, log, logError }
   */
  const { db } = srv;
  const job = new Map();   // userId -> { running, trin, done, total, startet }

  const json = (uid, k, fb) => { try { return JSON.parse(srv.getSetting(uid, k, '') || '') || fb; } catch { return fb; } };
  const gemJson = (uid, k, v) => srv.setSetting(uid, k, JSON.stringify(v));

  function indstillinger(uid) {
    const every = srv.getSetting(uid, 'gh_sync_every', 'off');
    return {
      every: ['off', '1', '7'].includes(every) ? every : 'off',
      summaries: srv.getSetting(uid, 'gh_sync_ai', '1') !== '0',
      language: srv.getSetting(uid, 'gh_sync_lang', 'Danish') || 'Danish',
      rules: json(uid, 'gh_sync_rules', {}),
    };
  }

  function gemIndstillinger(uid, f) {
    if (f.every !== undefined) {
      if (!['off', '1', '7'].includes(String(f.every))) return { fejl: ['bad_every', 'Pick off, every day or every 7 days.'] };
      srv.setSetting(uid, 'gh_sync_every', String(f.every));
    }
    if (f.summaries !== undefined) srv.setSetting(uid, 'gh_sync_ai', f.summaries ? '1' : '0');
    if (f.language !== undefined) {
      const l = String(f.language || '').trim().slice(0, 40);
      if (!/^[\p{L} ()-]+$/u.test(l)) return { fejl: ['bad_language', 'Write the language as a word, e.g. Danish or English.'] };
      srv.setSetting(uid, 'gh_sync_lang', l);
    }
    if (f.rules !== undefined) {
      if (!f.rules || typeof f.rules !== 'object' || Array.isArray(f.rules)) return { fejl: ['bad_rules', 'Rules must be an object of repository → mode.'] };
      const ny = {};
      for (const [k, v] of Object.entries(f.rules).slice(0, 2000)) {
        if (!/^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/.test(k)) continue;
        if (MODES.includes(v) && v !== 'auto') ny[k.toLowerCase()] = v;
      }
      gemJson(uid, 'gh_sync_rules', ny);
    }
    return { ok: true };
  }

  function status(uid) {
    const j = job.get(uid);
    const s = indstillinger(uid);
    const sidstOk = Number(srv.getSetting(uid, 'gh_sync_last_ok', '0')) || 0;
    return Object.assign(s, {
      connected: !!srv.getSetting(uid, 'github_token', ''),
      aiConnected: !!(srv.getSetting(uid, 'ai_provider', '') && srv.getSetting(uid, 'ai_key', '')),
      running: !!(j && j.running),
      progress: j && j.running ? { step: j.trin, done: j.done, total: j.total } : null,
      lastOk: sidstOk || null,
      next: s.every === 'off' ? null : (sidstOk ? sidstOk + Number(s.every) * 86400 : srv.nu()),
      result: json(uid, 'gh_sync_result', null),
      repos: json(uid, 'gh_sync_repos', []),
      notebookId: notesbog(uid, false),
    });
  }

  /** Notesbogen »GitHub« - den gemte, ellers en med det navn, ellers en ny. */
  function notesbog(uid, opretHvisMangler) {
    const gemt = srv.getSetting(uid, 'gh_sync_notebook', '');
    if (gemt && db.prepare('SELECT 1 FROM notebooks WHERE id = ? AND user_id = ? AND deleted_at IS NULL').get(gemt, uid)) return gemt;
    const navn = db.prepare("SELECT id FROM notebooks WHERE user_id = ? AND deleted_at IS NULL AND lower(name) = 'github' ORDER BY seq LIMIT 1").get(uid);
    if (navn) { srv.setSetting(uid, 'gh_sync_notebook', navn.id); return navn.id; }
    if (!opretHvisMangler) return null;
    const ny = srv.opretNotesbog(uid, 'GitHub', '');
    srv.setSetting(uid, 'gh_sync_notebook', ny.id);
    return ny.id;
  }

  /** Er noten (eller dens bog) synkens? Saa maa den ikke udgives (§76). */
  function erSynkens(uid, o) {
    const bog = srv.getSetting(uid, 'gh_sync_notebook', '');
    if (o.notebookId) return !!bog && o.notebookId === bog;
    if (!o.noteId) return false;
    if (db.prepare('SELECT 1 FROM gh_sync WHERE note_id = ?').get(o.noteId)) return true;
    const n = db.prepare('SELECT notebook_id FROM notes WHERE id = ?').get(o.noteId);
    return !!(n && bog && n.notebook_id === bog);
  }

  /* --- raekkerne ------------------------------------------------------- */

  function raekke(uid, repo, sti) {
    return db.prepare('SELECT * FROM gh_sync WHERE user_id = ? AND repo = ? AND path = ?').get(uid, repo, sti || '') || null;
  }

  function gemRaekke(uid, noteId, repo, sti, felter) {
    const nu = srv.nu();
    const f = Object.assign({ blob: '', ref: '', pushed: '', meta: '{}' }, felter);
    db.prepare('INSERT INTO gh_sync (note_id, user_id, repo, path, blob_sha, ref, pushed_at, meta, summary_of, summary_hash, summary_by, synced_at) '
      + "VALUES (?,?,?,?,?,?,?,?,'',?,'none',?) "
      + 'ON CONFLICT(note_id) DO UPDATE SET blob_sha = excluded.blob_sha, ref = excluded.ref, '
      + 'pushed_at = excluded.pushed_at, meta = excluded.meta, synced_at = excluded.synced_at')
      .run(noteId, uid, repo, sti || '', f.blob, f.ref, f.pushed, f.meta, RESUME_HASH(PLADSHOLDER), nu);
  }

  /**
   * Noten bag en noegle: raekken, ellers ext_id (efter en gendannelse).
   * @returns {{id, slettet, arkiveret}|null}
   */
  function findNote(uid, repo, sti) {
    const r = raekke(uid, repo, sti);
    const id = r ? r.note_id : null;
    const n = id
      ? db.prepare('SELECT id, deleted_at, archived_at FROM notes WHERE id = ?').get(id)
      : db.prepare('SELECT id, deleted_at, archived_at FROM notes WHERE user_id = ? AND ext_id = ? ORDER BY deleted_at IS NOT NULL, updated_at DESC LIMIT 1')
        .get(uid, extId(repo, sti));
    if (!n) return null;
    return { id: n.id, slettet: !!n.deleted_at, arkiveret: !!n.archived_at };
  }

  /** Opret eller find noten. `null` = brugeren har lagt den i papirkurven. */
  function sikrNote(uid, repo, sti, titel, foraelder, bog, krop, tael) {
    const fundet = findNote(uid, repo, sti);
    if (fundet && fundet.slettet) return null;
    if (fundet) {
      if (fundet.arkiveret) { srv.gemNote(uid, fundet.id, { archived: false }); tael.genfundet += 1; }
      return fundet.id;
    }
    const ny = srv.opretNote(uid, { notebookId: bog, parentId: foraelder || null, title: titel, body: krop, extId: extId(repo, sti) });
    tael.oprettet += 1;
    return ny.id;
  }

  /* --- GitHub ---------------------------------------------------------- */

  async function kald(uid, sti, tael) {
    tael.kald += 1;
    return srv.github.kald(uid, sti);
  }

  /** Fejl, der skal stoppe HELE koerslen - ikke bare ét repo. */
  const stopper = (f) => f && (f[0] === 'rate_limited' || f[0] === 'bad_token' || f[0] === 'unreachable');

  async function hentRepoer(uid, tael) {
    const alle = [];
    for (let side = 1; side <= MAKS_SIDER; side += 1) {
      const r = await kald(uid, `/user/repos?affiliation=owner&per_page=100&sort=full_name&page=${side}`, tael);
      if (r.fejl) return { fejl: r.fejl };
      const liste = Array.isArray(r.krop) ? r.krop : [];
      alle.push(...liste);
      if (liste.length < 100) break;
    }
    return { repoer: alle };
  }

  /** Én fils indhold gennem cachen (frosset = gratis anden gang). */
  async function filTekst(uid, repo, ref, sti, tael) {
    const [ejer, navn] = repo.split('/');
    // HELE filen (v135) - ikke de 400 linjer, en note viser. Ellers saa resumé
    // og »Functions« kun toppen af et langt script.
    const r = await srv.github.hent(uid, { slags: 'fil', ejer, repo: navn, ref, frossen: true, sti, fra: null, til: null }, { hel: true });
    if (r.fra === 'github') tael.kald += 1;
    if (r.fejl) return { fejl: r.fejl };
    return { data: r.data };
  }

  /* --- resuméer -------------------------------------------------------- */

  function systemTekst(sprog) {
    return [
      "You write short summaries of the user's own scripts and repositories for their personal note archive, so they can find the right one later.",
      `Write in ${sprog}. Plain markdown, no headings, no preamble, no code blocks.`,
      'First 2–4 sentences: what it does, when you would use it, and what it needs (parameters, servers, permissions, files).',
      'Then one line that starts with »Keywords:« followed by 3–8 search words, comma separated.',
      'Never repeat passwords, keys, tokens, customer names or IP addresses you see in the code.',
    ].join('\n');
  }

  async function skrivResume(uid, sprog, input) {
    const r = await srv.ai.skriv(uid, systemTekst(sprog), input, 700);
    if (!r.ok) return { fejl: r.kode || 'error' };
    const tekst = renAiTekst(r.tekst);
    return tekst ? { tekst } : { fejl: 'empty' };
  }

  /* --- selve koerslen -------------------------------------------------- */

  /**
   * Én koersel for én bruger. Opdaterer `job` undervejs, saa status kan
   * vise fremdrift, og skriver resultatet i `gh_sync_result`.
   */
  async function koer(uid) {
    if (job.get(uid) && job.get(uid).running) return { ok: false, fejl: ['busy', 'A sync is already running.'] };
    const j = { running: true, trin: 'repos', done: 0, total: 0, startet: Date.now() };
    job.set(uid, j);
    srv.setSetting(uid, 'gh_sync_last_try', String(srv.nu()));
    const tael = { kald: 0, repoer: 0, oprettet: 0, opdateret: 0, arkiveret: 0, genfundet: 0, resumeer: 0, venter: 0 };
    let fejl = null;
    let aiFejl = null;
    try {
      fejl = await koerIndre(uid, j, tael, (k) => { aiFejl = k; });
    } catch (err) {
      srv.logError(`github-synk (${uid}): ${err && err.stack ? err.stack : err}`);
      fejl = ['internal', 'The sync failed on the server. See the server log.'];
    } finally {
      j.running = false;
    }
    const resultat = Object.assign({ at: srv.nu(), ok: !fejl }, tael,
      fejl ? { error: fejl[1], code: fejl[0] } : {}, aiFejl ? { aiError: aiFejl } : {});
    gemJson(uid, 'gh_sync_result', resultat);
    if (!fejl) srv.setSetting(uid, 'gh_sync_last_ok', String(srv.nu()));
    srv.log(`github-synk: ${tael.repoer} repoer, ${tael.oprettet} nye, ${tael.opdateret} rettet, ${tael.resumeer} resumeer, ${tael.kald} kald${fejl ? ` - stoppet: ${fejl[0]}` : ''}`);
    return fejl ? { ok: false, fejl, resultat } : { ok: true, resultat };
  }

  async function koerIndre(uid, j, tael, saetAiFejl) {
    if (!srv.getSetting(uid, 'github_token', '')) return ['not_connected', 'Connect GitHub with a token first.'];
    const s = indstillinger(uid);

    const liste = await hentRepoer(uid, tael);
    if (liste.fejl) return liste.fejl;

    // Oversigten til indstillingerne: alle repoer, ogsaa dem der springes over.
    const oversigt = [];
    const iSpil = [];
    for (const r of liste.repoer) {
      const navn = String(r.full_name || '').toLowerCase();
      if (!/^[a-z0-9-]+\/[a-z0-9._-]+$/.test(navn)) continue;
      const regel = s.rules[navn] || 'auto';
      const forrige = raekke(uid, navn, '');
      const gaet = forrige ? (JSON.parse(forrige.meta || '{}').gaet || null) : null;
      const springOver = regel === 'skip' || (regel === 'auto' && r.fork);
      oversigt.push({ repo: navn, name: r.name, private: !!r.private, fork: !!r.fork, rule: regel, detected: gaet, skipped: springOver });
      if (!springOver) iSpil.push({ r, navn, regel });
    }

    const bog = notesbog(uid, true);
    j.trin = 'files';
    j.total = iSpil.length;

    const levende = new Set();
    for (const { r, navn, regel } of iSpil) {
      j.done += 1;
      const forrige = raekke(uid, navn, '');
      const forrigeMeta = forrige ? JSON.parse(forrige.meta || '{}') : {};
      // Intet nyt siden sidst - og samme regel: ikke ét kald mere.
      if (forrige && forrige.pushed_at === String(r.pushed_at || '') && forrigeMeta.regel === regel) {
        levende.add(navn);
        continue;
      }
      const gren = String(r.default_branch || 'main');
      const [ejer, rnavn] = navn.split('/');
      tael.kald += 1;
      const commit = await srv.github.sha(uid, { ejer, repo: rnavn, ref: gren, frossen: false });
      if (commit.fejl) {
        if (stopper(commit.fejl)) return commit.fejl;
        continue; // tomt repo (409) eller forsvundet: spring over
      }
      const trae = await kald(uid, `/repos/${ejer}/${rnavn}/git/trees/${commit.sha}?recursive=1`, tael);
      if (trae.fejl) { if (stopper(trae.fejl)) return trae.fejl; continue; }
      const blobs = (trae.krop && Array.isArray(trae.krop.tree) ? trae.krop.tree : []).filter((x) => x.type === 'blob');
      const stier = blobs.map((b) => String(b.path));
      const gaet = gaetMode(stier);
      const mode = regel === 'auto' ? gaet : regel;
      const scripts = blobs.filter((b) => erScript(b.path)).slice(0, 500);
      const readme = blobs.find((b) => /^readme(\.md|\.markdown|\.txt)?$/i.test(b.path));
      const forrigeReadme = forrigeMeta.readme || null;

      const meta = {
        regel, gaet, mode, gren, navn: r.name, privat: !!r.private, sprog: r.language || '',
        beskrivelse: String(r.description || '').slice(0, 500), filer: blobs.length, scripts: scripts.length,
        readme: readme ? (forrigeReadme && forrigeReadme.blob === readme.sha ? forrigeReadme
          : { sti: readme.path, blob: readme.sha, ref: commit.sha }) : null,
        trunkeret: !!(trae.krop && trae.krop.truncated),
      };
      // Repoets »blob« er det, et resumé af repoet bygger paa.
      const repoBlob = sha1(JSON.stringify([meta.beskrivelse, meta.readme && meta.readme.blob, mode,
        mode === 'scripts' ? scripts.map((b) => b.path) : meta.filer]));

      const repoNote = sikrNote(uid, navn, '', r.name, null, bog, `## Summary\n\n${PLADSHOLDER}\n`, tael);
      if (!repoNote) continue; // repo-siden ligger i papirkurven: brugeren vil ikke have den
      gemRaekke(uid, repoNote, navn, '', {
        blob: repoBlob, ref: commit.sha, pushed: String(r.pushed_at || ''), meta: JSON.stringify(meta),
      });
      levende.add(navn);
      tael.repoer += 1;

      // Script-siderne - kun i en samling.
      const nuvaerende = new Set();
      if (mode === 'scripts') {
        for (const b of scripts.slice(0, MAKS_SCRIPTS * 2)) {
          nuvaerende.add(b.path);
          const gl = raekke(uid, navn, b.path);
          // Adressen flytter kun, naar BLOB'en aendrer sig (§76).
          const ref = gl && gl.blob_sha === b.sha && gl.ref ? gl.ref : commit.sha;
          const id = sikrNote(uid, navn, b.path, b.path, repoNote, bog, `## Summary\n\n${PLADSHOLDER}\n`, tael);
          if (!id) continue;
          gemRaekke(uid, id, navn, b.path, { blob: b.sha, ref, meta: JSON.stringify({ stoerrelse: b.size || 0 }) });
        }
      }
      // Filer, der er vaek (eller et repo, der ikke laengere er en samling): arkivér.
      const gamle = db.prepare("SELECT note_id, path FROM gh_sync WHERE user_id = ? AND repo = ? AND path != ''").all(uid, navn);
      for (const g of gamle) {
        if (nuvaerende.has(g.path)) continue;
        const n = db.prepare('SELECT archived_at, deleted_at FROM notes WHERE id = ?').get(g.note_id);
        if (n && !n.archived_at && !n.deleted_at) { srv.gemNote(uid, g.note_id, { archived: true }); tael.arkiveret += 1; }
      }
    }

    // Repoer, der er vaek fra GitHub (eller nu springes over): arkivér repo-siden.
    const sete = new Set(oversigt.filter((o) => !o.skipped).map((o) => o.repo));
    for (const g of db.prepare("SELECT note_id, repo FROM gh_sync WHERE user_id = ? AND path = ''").all(uid)) {
      if (sete.has(g.repo)) continue;
      const n = db.prepare('SELECT archived_at, deleted_at FROM notes WHERE id = ?').get(g.note_id);
      if (n && !n.archived_at && !n.deleted_at) { srv.gemNote(uid, g.note_id, { archived: true }); tael.arkiveret += 1; }
    }
    // Oversigten faar det gaet, der blev lavet i denne koersel.
    for (const o of oversigt) {
      const rr = raekke(uid, o.repo, '');
      if (rr) { const m = JSON.parse(rr.meta || '{}'); o.detected = m.gaet || null; o.scripts = m.scripts || 0; o.mode = m.mode || null; }
    }
    gemJson(uid, 'gh_sync_repos', oversigt);

    /* --- tegn noterne, og skriv resuméer -------------------------------- */
    j.trin = 'notes';
    const aiKlar = s.summaries && !!(srv.getSetting(uid, 'ai_provider', '') && srv.getSetting(uid, 'ai_key', ''));
    const raekker = db.prepare('SELECT * FROM gh_sync WHERE user_id = ? ORDER BY repo, path').all(uid)
      .filter((x) => levende.has(x.repo));
    j.total = raekker.length;
    j.done = 0;
    let resumeerTilbage = MAKS_RESUMEER;

    /*
     * Engangs-omskrivningen (v135). Foer v135 saa AI'en kun de foerste 400
     * linjer af et script. De AI-resuméer, der fandtes ved opgraderingen,
     * skrives om én gang, HVIS scriptet er laengere end det. Listen gemmes,
     * saa det kan spredes over flere koersler (60 ad gangen), og den er
     * tom - ikke vaek - naar det er gjort, saa nye resuméer aldrig kommer med.
     */
    let igen = json(uid, 'gh_sync_full_redo', null);
    if (!Array.isArray(igen)) {
      igen = db.prepare("SELECT note_id FROM gh_sync WHERE user_id = ? AND path != '' AND summary_by = 'ai'").all(uid).map((g) => g.note_id);
    }
    const igenSaet = new Set(igen);

    for (const x of raekker) {
      j.done += 1;
      const note = db.prepare('SELECT id, body_md, archived_at, deleted_at FROM notes WHERE id = ?').get(x.note_id);
      if (!note || note.deleted_at || note.archived_at) continue;
      const repoMeta = JSON.parse((x.path ? (raekke(uid, x.repo, '') || {}).meta : x.meta) || '{}');

      // Kodens tekst (cache) - til fakta og til resuméet.
      let fakta = { beskrivelse: '', parametre: [], funktioner: [] };
      let kode = '';
      let linjer = 0;
      let filFejl = '';
      if (x.path) {
        const t = await filTekst(uid, x.repo, x.ref, x.path, tael);
        if (t.fejl) {
          if (stopper(t.fejl)) return t.fejl;
          filFejl = t.fejl[0] === 'too_large' ? 'too big to show' : t.fejl[0] === 'binary' ? 'not text' : 'could not be read';
        } else {
          fakta = udtraekFakta(x.path, t.data.tekst);
          kode = t.data.tekst;
          linjer = t.data.ialt;
        }
      } else if (repoMeta.readme && aiKlar) {
        const t = await filTekst(uid, x.repo, repoMeta.readme.ref, repoMeta.readme.sti, tael);
        if (t.fejl && stopper(t.fejl)) return t.fejl;
        if (!t.fejl) kode = t.data.tekst;
      }

      // Hvem ejer resuméet?
      let { bruger } = delKrop(note.body_md);
      const resume = findResume(bruger);
      const nuTekst = resume ? resume.tekst : '';
      let ejer = x.summary_by;
      let skrevetTil = x.summary_of;
      let hash = x.summary_hash;
      if (RESUME_HASH(nuTekst) !== hash) {
        // Brugeren har rettet (eller slettet) det. Det er brugerens nu - skrevet
        // til den blob, noten viste, da det skete.
        ejer = !nuTekst || nuTekst === PLADSHOLDER ? 'none' : 'user';
        hash = RESUME_HASH(nuTekst);
        skrevetTil = ejer === 'user' ? (skrevetTil || x.blob_sha) : '';
      } else if (nuTekst === PLADSHOLDER || !nuTekst) {
        ejer = 'none';
      }

      // Skrevet ud fra kun 400 linjer? Saa én gang til, nu med det hele.
      if (igenSaet.has(x.note_id)) {
        if (ejer !== 'ai' || linjer <= GAMMELT_LOFT) igenSaet.delete(x.note_id);
        else if (aiKlar && skrevetTil === x.blob_sha) skrevetTil = '';
      }

      // Et nyt resumé fra AI'en?
      if (aiKlar && ejer !== 'user' && skrevetTil !== x.blob_sha && (x.path ? kode : true)) {
        if (resumeerTilbage <= 0) {
          tael.venter += 1;
        } else {
          resumeerTilbage -= 1;
          const input = x.path
            ? [`Repository: ${x.repo}${repoMeta.beskrivelse ? ` — ${repoMeta.beskrivelse}` : ''}`,
              `File: ${x.path} (${sprogNavn(x.path)}, ${linjer} lines${kode.length > MAKS_AI_TEGN ? `, the first ${String(kode).slice(0, MAKS_AI_TEGN).split('\n').length} shown` : ''})`,
              '', String(kode).slice(0, MAKS_AI_TEGN)].join('\n')
            : [`Repository: ${x.repo} (${repoMeta.privat ? 'private' : 'public'}, ${repoMeta.sprog || 'unknown language'})`,
              repoMeta.beskrivelse ? `Description: ${repoMeta.beskrivelse}` : '',
              `Files: ${repoMeta.filer}, scripts: ${repoMeta.scripts}`,
              kode ? `\nREADME:\n${String(kode).slice(0, 30000)}` : '\n(no README)'].join('\n');
          const svar = await skrivResume(uid, s.language, input);
          if (svar.fejl) {
            saetAiFejl(svar.fejl);
            if (svar.fejl === 'bad_key' || svar.fejl === 'not_connected' || svar.fejl === 'rate') resumeerTilbage = 0;
          } else {
            bruger = erstatResume(bruger, svar.tekst);
            ejer = 'ai';
            hash = RESUME_HASH(svar.tekst);
            skrevetTil = x.blob_sha;
            tael.resumeer += 1;
            igenSaet.delete(x.note_id);
          }
        }
      }

      const foraeldet = ejer !== 'none' && skrevetTil !== x.blob_sha;
      const maskine = x.path
        ? scriptDetaljer({ repo: x.repo, repoNavn: repoMeta.navn || x.repo, privat: repoMeta.privat, sti: x.path, ref: x.ref, linjer, fejl: filFejl, fakta, foraeldet })
        : repoDetaljer({ repo: x.repo, repoNavn: repoMeta.navn || x.repo, privat: repoMeta.privat, sprog: repoMeta.sprog, gren: repoMeta.gren, ref: x.ref, mode: repoMeta.mode, scripts: repoMeta.scripts, filer: repoMeta.filer, beskrivelse: repoMeta.beskrivelse, readme: repoMeta.readme, foraeldet });
      if (!findResume(bruger)) bruger = `## Summary\n\n${PLADSHOLDER}\n\n${bruger.replace(/^\s+/, '')}`;
      const ny = samlKrop(bruger, maskine);
      if (ny !== note.body_md) {
        srv.gemNote(uid, note.id, { body: ny });
        tael.opdateret += 1;
      }
      db.prepare('UPDATE gh_sync SET summary_by = ?, summary_of = ?, summary_hash = ? WHERE note_id = ?')
        .run(ejer, skrevetTil || '', hash, x.note_id);
    }
    gemJson(uid, 'gh_sync_full_redo', [...igenSaet]);
    // Nyoprettede noter tælles ikke ogsaa som »rettet«.
    tael.opdateret = Math.max(0, tael.opdateret - tael.oprettet);
    return null;
  }

  /** Start i baggrunden. Svarer med det samme. */
  function start(uid) {
    if (job.get(uid) && job.get(uid).running) return { fejl: ['busy', 'A sync is already running.'] };
    koer(uid).catch((err) => srv.logError(`github-synk: ${err && err.message}`));
    return { ok: true };
  }

  /**
   * Timejobbet: hvem skal synkes nu? Sidste VELLYKKEDE koersel + intervallet,
   * og 6 timer efter en fejl (RUNE-ERFARINGER, Bogreolen v31).
   */
  async function tik() {
    const brugere = db.prepare("SELECT scope FROM settings WHERE key = 'gh_sync_every' AND value IN ('1','7')").all();
    for (const { scope: uid } of brugere) {
      if (!db.prepare('SELECT 1 FROM users WHERE id = ?').get(uid)) continue;
      if (!srv.getSetting(uid, 'github_token', '')) continue;
      const dage = Number(srv.getSetting(uid, 'gh_sync_every', '0'));
      const sidstOk = Number(srv.getSetting(uid, 'gh_sync_last_ok', '0')) || 0;
      const sidstForsoeg = Number(srv.getSetting(uid, 'gh_sync_last_try', '0')) || 0;
      const nu = srv.nu();
      if (nu - sidstOk < dage * 86400) continue;
      if (sidstForsoeg > sidstOk && nu - sidstForsoeg < 6 * 3600) continue;
      await koer(uid);
    }
  }

  return { status, gemIndstillinger, start, koer, tik, erSynkens, MODES };
}

module.exports = {
  opret,
  // Rene funktioner - proeves direkte i node (tests/github_synk.test.mjs).
  erScript, gaetMode, udtraekFakta, delKrop, findResume, erstatResume, samlKrop, extId, filAdresse,
  renAiTekst, PLADSHOLDER,
};
