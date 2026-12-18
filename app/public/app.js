/* ---- shared/github.js ---- */
/*
 * Sagu - ÉN regel for hvad en GitHub-adresse er. To køresteder.
 *
 * ── Hvorfor delt ──────────────────────────────────────────────────────────
 *
 * Tre steder skal kende formen, og de skal kende den ENS:
 *
 *   - **browseren**, for at se at det, man lige har indsat, er en GitHub-fil
 *     og bede serveren om at fryse den,
 *   - **rendereren**, for at vide at linjen er en indlejring og ikke et link,
 *   - **serveren**, for at oversaette adressen til et API-kald - og for at
 *     wikien kan tegne det samme uden app-JS (F6).
 *
 * Tre kopier ville betyde tre lidt forskellige regler, og forskellen ville
 * vise sig som »indlejringen virker i appen, men ikke paa wikien«.
 *
 * ── Reglen ────────────────────────────────────────────────────────────────
 *
 * Kun tre former genkendes, og de skal fylde **hele linjen**:
 *
 *     .../blob/<ref>/<sti>          en fil, valgfrit #L10 eller #L10-L20
 *     .../issues/<nummer>           en sag
 *     .../pull/<nummer>             en aendringsanmodning
 *
 * Alt andet - repo-roden, `/tree/` (en mappe), gists, en release - er et
 * almindeligt link. **En indlejring, der ikke kan vise noget nyttigt, skal
 * ikke se ud som en indlejring**, og et halvtomt kort er vaerre end et link,
 * der bare virker.
 */

(function (root, fabrik) {
  if (typeof module === 'object' && module.exports) module.exports = fabrik();
  else root.saguGithub = fabrik();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /** En 40-tegns sha. Det er DEN, der gør en indlejring frossen. */
  const ER_SHA = /^[0-9a-f]{40}$/;

  const ejerNavn = (s) => /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(s);
  const repoNavn = (s) => /^[A-Za-z0-9._-]{1,100}$/.test(s);

  /**
   * Adressen -> hvad den peger paa. Ren funktion, intet net.
   *
   * @returns {null|{slags:'fil', ejer, repo, ref, frossen, sti, fra, til}
   *              |{slags:'issue'|'pr', ejer, repo, nummer}}
   */
  function tolk(raa) {
    const s = String(raa || '').trim();
    if (!s) return null;
    let u;
    try { u = new URL(s); } catch { return null; }
    // Kun github.com selv. En GitHub Enterprise-vaert har sit eget API og
    // sin egen godkendelse, og at gaette paa den ville sende et token et
    // sted hen, ingen har peget paa.
    if (u.protocol !== 'https:' || u.hostname.toLowerCase() !== 'github.com') return null;

    const dele = u.pathname.split('/').filter(Boolean).map(decodeURIComponent);
    if (dele.length < 3) return null;
    const [ejer, repo, art] = dele;
    if (!ejerNavn(ejer) || !repoNavn(repo)) return null;

    if ((art === 'issues' || art === 'pull') && dele.length === 4) {
      const nummer = Number(dele[3]);
      if (!Number.isInteger(nummer) || nummer < 1 || nummer > 9_999_999) return null;
      return { slags: art === 'pull' ? 'pr' : 'issue', ejer, repo, nummer };
    }

    if (art === 'blob' && dele.length >= 5) {
      const ref = dele[3];
      const sti = dele.slice(4).join('/');
      if (!ref || !sti) return null;
      /*
       * Der staar IKKE en `..`-vagt her, og det er malt frem.
       *
       * `new URL()` normaliserer stien FOER vi ser den - ogsaa den kodede
       * form: `/blob/main/a/%2e%2e/b.js` bliver til `/blob/main/b.js`, og
       * `/blob/main/%2e%2e/etc/passwd` bliver til `/o/r/etc/passwd`, som
       * falder paa `art !== 'blob'`. En vagt her ville altsaa aldrig kunne
       * fyre - og en vagt, der ikke kan fyre, er vaerre end ingen: den naeste,
       * der laeser, tror der er noget at bekymre sig om, og bygger videre paa
       * en spaerring, der ikke findes (samme laerdom som m12's kolonne).
       *
       * Stien naar i oevrigt aldrig vores egen disk. Den bliver til et
       * GitHub-API-kald og intet andet.
       */
      const { fra, til } = linjer(u.hash);
      return { slags: 'fil', ejer, repo, ref, frossen: ER_SHA.test(ref), sti, fra, til };
    }

    return null;
  }

  /**
   * `#L10` og `#L10-L20`.
   *
   * `#L20-L10` vendes om frem for at blive afvist: det er en fumlet
   * markering, ikke et forsoeg paa noget - og en indlejring, der forsvinder,
   * fordi man tog linjerne i den forkerte raekkefoelge, ligner en fejl.
   */
  function linjer(hash) {
    const m = String(hash || '').match(/^#L(\d+)(?:-L(\d+))?$/);
    if (!m) return { fra: null, til: null };
    let fra = Number(m[1]);
    let til = m[2] ? Number(m[2]) : fra;
    if (!fra) return { fra: null, til: null };
    if (til < fra) { const x = fra; fra = til; til = x; }
    return { fra, til };
  }

  /** Er HELE linjen én GitHub-adresse? Det er dét, der gør den til en blok. */
  function linjeAdresse(linje) {
    const s = String(linje || '').trim();
    if (/\s/.test(s)) return null;
    return tolk(s);
  }

  /** Adressen igen - med en bestemt ref. Bruges til at fryse og til at opfriske. */
  function medRef(info, ref) {
    const sti = info.sti.split('/').map(encodeURIComponent).join('/');
    const anker = info.fra ? `#L${info.fra}${info.til && info.til !== info.fra ? `-L${info.til}` : ''}` : '';
    return `https://github.com/${info.ejer}/${info.repo}/blob/${ref}/${sti}${anker}`;
  }

  /** Adressen, som den skal VISES: ejer/repo, sti og eventuelt linjeinterval. */
  function navn(info) {
    if (info.slags !== 'fil') return `${info.ejer}/${info.repo}#${info.nummer}`;
    const l = info.fra ? `:${info.fra}${info.til !== info.fra ? `-${info.til}` : ''}` : '';
    return `${info.ejer}/${info.repo} · ${info.sti}${l}`;
  }

  /**
   * Noeglen, et svar caches under.
   *
   * En FROSSEN fil har en sha i noeglen, saa svaret kan gemmes for evigt: det
   * kan ikke laves om. En sag eller en gren kan aendre sig, og deres noegle
   * er derfor uden sha - de skal have et udloeb.
   */
  function cacheNoegle(info) {
    if (info.slags === 'fil') {
      return `fil:${info.ejer}/${info.repo}@${info.ref}:${info.sti}`;
    }
    return `${info.slags}:${info.ejer}/${info.repo}#${info.nummer}`;
  }

  /** Endelsen -> sproget, kodeblokken maerkes med. Kun til fremhaevning. */
  function sprogFor(sti) {
    const m = String(sti || '').match(/\.([A-Za-z0-9]+)$/);
    if (!m) return '';
    const e = m[1].toLowerCase();
    const KENDTE = {
      js: 'javascript', mjs: 'javascript', cjs: 'javascript', jsx: 'javascript',
      ts: 'typescript', tsx: 'typescript', py: 'python', rb: 'ruby', go: 'go',
      rs: 'rust', java: 'java', kt: 'kotlin', swift: 'swift', c: 'c', h: 'c',
      cpp: 'cpp', cc: 'cpp', hpp: 'cpp', cs: 'csharp', php: 'php',
      sh: 'bash', bash: 'bash', zsh: 'bash', ps1: 'powershell',
      sql: 'sql', json: 'json', yml: 'yaml', yaml: 'yaml', toml: 'toml',
      md: 'markdown', html: 'html', css: 'css', scss: 'scss', xml: 'xml',
      dockerfile: 'dockerfile', ini: 'ini', conf: 'ini',
    };
    return KENDTE[e] || '';
  }

  /*
   * De adresser, indlejringen forstaar - som HJAELPEN viser dem.
   *
   * De bor her hos `tolk()`, ikke i fladen, og `tests/github.test.mjs`
   * koerer hver eneste af dem gennem `tolk()`. Falder én, kan hjaelpen ikke
   * blive ved med at love den. Samme regel som `SYNTAKS` i markdown-modulet.
   */
  const ADRESSER = [
    { navn: 'A whole file', kode: 'https://github.com/owner/repo/blob/main/README.md' },
    { navn: 'One line', kode: 'https://github.com/owner/repo/blob/main/src/app.js#L42' },
    { navn: 'A range of lines', kode: 'https://github.com/owner/repo/blob/main/src/app.js#L10-L20' },
    { navn: 'A frozen version', kode: 'https://github.com/owner/repo/blob/a1b2c3d4e5f60718293a4b5c6d7e8f9012345678/README.md' },
    { navn: 'An issue', kode: 'https://github.com/owner/repo/issues/12' },
    { navn: 'A pull request', kode: 'https://github.com/owner/repo/pull/34' },
  ];

  return { tolk, linjeAdresse, medRef, navn, cacheNoegle, sprogFor, ER_SHA, ADRESSER };
}));

/* ---- shared/maerker.js ---- */
/*
 * Sagu - én regel for `#maerke` i en tekst. To koersteder.
 *
 * Reglen laa i frontenden, indtil API'et (F9) fik brug for den samme: en
 * genvej paa en telefon skriver `Ny router #drift`, og maerket skal blive et
 * rigtigt maerke - praecis som naar man skriver det i titelfeltet. Der maa
 * ikke findes en saerlig API-vej ind i dataene (RUNE-ERFARINGER §9a), saa
 * reglen er flyttet hertil frem for kopieret.
 *
 * To ting er begge noedvendige, og begge er dyrt laert:
 *
 *  - **Markoeren skal staa ved linjestart eller efter et MELLEMRUM.** Ellers
 *    bliver `https://dr.dk/nyheder#sport` til et maerke (doda F1).
 *  - **Maerket skal klaebe direkte til tegnet** (`#drift`, ikke `# drift`).
 *    Saa er der intet at trimme - og det var netop dér, den gamle fejl kom
 *    fra: man trimmede vaerdien og maalte laengden paa den utrimmede.
 */

(function (root, fabrik) {
  if (typeof module === 'object' && module.exports) module.exports = fabrik();
  else root.saguMaerker = fabrik();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /** Ét maerkes tegn. Bogstav eller tal foerst, derefter ogsaa _ og -. */
  const ORD = '[\\p{L}\\p{N}][\\p{L}\\p{N}_-]{0,59}';

  /*
   * `#drift,net,backup` er TRE maerker.
   *
   * Kommaet skal klaebe til begge sider - `#drift,net`, aldrig `#drift, net`.
   * Med mellemrum efter kommaet er det en saetning: »husk #drift, og ring til
   * Bo« maa ikke give et maerke der hedder »og«. Det er samme slags regel som
   * markoerens egen (den skal staa ved linjestart eller efter et mellemrum) -
   * **et maerke klaeber til det, det hoerer til.**
   */
  const MOENSTER = new RegExp(`(^|\\s)#(${ORD}(?:,${ORD})*)`, 'gu');

  function pluk(raa) {
    const maerker = [];
    const tekst = String(raa || '')
      .replace(MOENSTER, (helt, foer, navne) => {
        for (const n of navne.split(',')) if (n) maerker.push(n);
        return foer;
      })
      .replace(/\s+/g, ' ')
      .trim();
    return { tekst, maerker };
  }

  /**
   * Det, en bruger taster i et maerke-FELT.
   *
   * Samme komma-regel, men uden `#`-markoeren: i et felt, der kun kan
   * indeholde maerker, er havelaagen stoej. Mellemrum om kommaerne er derimod
   * tilladt her - man er i et felt og ikke midt i en saetning, saa der er
   * ingen »og« at forveksle noget med.
   */
  function fraFelt(raa) {
    const ud = [];
    for (const del of String(raa || '').split(',')) {
      const n = del.trim().replace(/^#/, '').replace(/\s+/g, '-');
      if (!n) continue;
      if (!ud.some((x) => x.toLowerCase() === n.toLowerCase())) ud.push(n);
    }
    return ud;
  }

  return { pluk, fraFelt };
}));

/* ---- shared/markdown.js ---- */
/*
 * Sagu - markdown-renderer. ÉN renderer, tre koersteder.
 *
 * Browseren bruger den til den live-renderede visning (F1), serveren bruger
 * den til wikiens offentlige sider (F6, som er SERVER-renderet og ikke maa
 * hente app-koden), og MCP/API'et laener sig op ad den samme forstaaelse af,
 * hvad en note indeholder.
 *
 * Derfor er den UMD-pakket og kender hverken DOM, database eller http.
 * Flytningen laves FOERST, ikke naar F6 opdager, at den mangler
 * (RUNE-ERFARINGER §9a).
 *
 * ── Sikkerhedsmodellen, som er hele pointen ───────────────────────────────
 *
 * Sagu renderer FREMMED markdown paa et OFFENTLIGT domaene (risiko R4):
 * indhold fra en Notion-import, fra et API-kald, fra en MCP-klient, og senere
 * fra »foreslaa en rettelse« i wikien. Derfor:
 *
 *   1. **Teksten escapes FOERST, og der matches bagefter.** Naar `<`, `>`, `&`
 *      og `"` allerede er entiteter, kan hverken et tag eller en
 *      attribut-udbrydning opstaa af noget, brugeren skrev. Det er dodas
 *      gennemproevede greb, og det er grunden til, at der ikke er brug for en
 *      sanitizer bagefter.
 *   2. **Ingen raa HTML slipper igennem. Nogensinde.** Der er ingen
 *      »tillad-liste« af tags, for der er ingen vej ind: alt kommer fra vores
 *      egne skabeloner.
 *   3. **Kun http(s) i links.** `javascript:`, `data:` og `vbscript:` kan ikke
 *      blive til et href, fordi der matches paa protokollen og ikke paa
 *      fravaeret af noget farligt.
 *   4. **At escape mellem tags og at escape inde i en ATTRIBUT er to
 *      forskellige opgaver.** En escaper skrevet til tekst mellem to tags tager
 *      `&`, `<` og `>` - men ikke anfoerselstegn, for mellem tags er de
 *      harmloese. Inde i en attribut lukker de den. `attr()` findes derfor ved
 *      siden af `esc()`, og URL'er gaar ALTID gennem den.
 */

(function (root, fabrik) {
  if (typeof module === 'object' && module.exports) module.exports = fabrik();
  else root.saguMarkdown = fabrik();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /** Tekst mellem to tags. */
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  /**
   * Tekst inde i en attribut. Anfoerselstegn SKAL med her - de er harmloese
   * mellem tags og lukker attributten herinde. `![" onerror="alert(1)](x)` er
   * hele angrebet, og det er den forskel, der stopper det.
   */
  function attr(s) {
    return esc(s).replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  /**
   * Fra `esc()`'et tekst tilbage til den raa streng.
   *
   * ── Den fejl, den findes for ──────────────────────────────────────────
   *
   * `inline()` escaper HELE teksten foerst, saa alt herefter er ufarligt.
   * Men det betyder ogsaa, at en adresse, der fanges af en af reglerne
   * nedenfor, ALLEREDE baerer `&amp;` - og et `attr()` ovenpaa gjorde den til
   * `&amp;amp;`. Browseren afkoder ét lag, saa
   *
   *     https://a.dk/?x=1&y=2   ->   href="...?x=1&amp;amp;y=2"
   *
   * og linket peger paa `?x=1&amp;y=2`. Hver eneste adresse med en query
   * var i stykker - YouTube med `&t=`, Amazon, alt med mere end én parameter.
   * Fundet 2026-09-05, da rundturen HTML -> markdown (F30) sammenlignede
   * hrefs med kilden.
   *
   * Adressen afkodes derfor STRAKS efter, den er fanget. Saa ser
   * `sikkerUrl()` den rigtige adresse, vaertens kroge (`billedUrl`,
   * `linkUrl`) faar den rigtige adresse, og `attr()` undslipper én gang.
   *
   * Raekkefoelgen er ikke tilfaeldig: `&amp;` skal vaere SIDST, ellers ville
   * `&amp;lt;` blive til `<` i stedet for `&lt;`.
   */
  function afEsc(s) {
    return String(s == null ? '' : s)
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  }

  /**
   * En adresse, der er sikker at saette i et href.
   *
   * Der matches paa det, der ER tilladt, ikke paa det, der er farligt. En
   * sortliste kan altid omgaas (`java\tscript:`, `JaVaScRiPt:`, en NUL-byte);
   * en hvidliste paa `https?://` kan ikke.
   */
  function sikkerUrl(raa) {
    const s = String(raa || '').trim();
    return /^https?:\/\/[^\s<>"']+$/i.test(s) ? s : null;
  }

  /** Overskrift -> id, saa hver overskrift kan deep-linkes (krav 8, F6). */
  function slug(tekst) {
    const s = String(tekst || '').toLowerCase()
      .replace(/[æ]/g, 'ae').replace(/[ø]/g, 'oe').replace(/[å]/g, 'aa')
      .replace(/[^\p{L}\p{N}]+/gu, '-')
      .replace(/^-+|-+$/g, '');
    return s || 'afsnit';
  }

  /* ------------------------------------------------------------- inline */

  /**
   * Inline-formatering paa ÉN linje.
   *
   * `kode` tages ud foerst og lægges tilbage til sidst: indholdet af en
   * kodestump maa ikke formateres videre, ellers bliver `**ikke fed**` fed
   * inde i en kodestump, og det er ikke hvad nogen skrev.
   */
  function inline(raa, opt) {
    const o = opt || {};
    /*
     * `noFoelg` er til FREMMED indhold (kommentarer paa en offentlig side).
     *
     * `ugc` og `nofollow` siger til soegemaskiner, at linket er skrevet af en
     * besoegende og ikke af den, der ejer siden - saa en kommentar kan ikke
     * bruges til at give en fremmed adresse vaegt. Attributterne staar ÉT
     * sted, saa de to link-grene nedenfor ikke kan komme til at sige hver
     * sit.
     */
    const eksternRel = o.noFoelg ? 'noopener noreferrer nofollow ugc' : 'noopener noreferrer';
    const gemt = [];
    /*
     * Et FAERDIGT tag laegges til side bag en pladsholder.
     *
     * Reglerne nedenfor koerer paa én lang streng, og uden det her ser de
     * ogsaa ind i de tags, de tidligere regler lige har udsendt. En adresse
     * med `__` i - fx et sporingslink `.../v3/__https://...` - fik derfor et
     * `<strong>` injiceret midt i sit href, og linket var i stykker. Fundet
     * 2026-09-05 (F30). Kodestumper har brugt teknikken siden F1; nu bruger
     * alle tag-udsendende regler den.
     */
    const gem = (html) => {
      gemt.push(html);
      return `\x00${gemt.length - 1}\x00`;
    };
    // NUL bruges som pladsholder for kodestumper nedenfor. Kommer der et
    // NUL med i brugerens egen tekst (JSON kan skrive \u0000), ville det
    // kunne ligne en pladsholder - saa det ryger ud foerst.
    // Escapes FOERST. Alt herefter arbejder paa ufarlig tekst.
    let s = esc(String(raa == null ? '' : raa).replace(/\x00/g, ''));

    // 1. kodestumper ud
    s = s.replace(/`([^`\n]+)`/g, (_, k) => gem(`<code>${k}</code>`));

    // 2. [[note-titel]] - wiki-link. Maalet slaas op af vaerten; her bliver
    //    det til et link med titlen i et data-attribut, saa baade appen og
    //    den server-renderede wiki kan afgoere, hvor det peger hen.
    s = s.replace(/\[\[([^\]\n]{1,200})\]\]/g, (_, navn) => {
      const rent = navn.trim();
      const kendt = o.slaaOpNote ? o.slaaOpNote(rent) : null;
      if (kendt) return gem(`<a class="notelink" href="${attr(kendt.href)}">${rent}</a>`);
      // En doed henvisning skal SES som doed, ikke forsvinde. Det er en
      // kendsgerning om noten, ikke en fejl (Verdandes spec, og den er rigtig).
      return gem(`<span class="notelink dead" title="No note with that title yet">${rent}</span>`);
    });

    // 3. ![alt](adresse) - FOER links, ellers spiser link-reglen udraabstegnet.
    //
    //    Her er `attr()` ikke valgfri: alt-teksten havner i en ATTRIBUT, og
    //    en escaper skrevet til tekst mellem tags tager ikke anfoerselstegn.
    //    `![" onerror="alert(1)](x.png)` er hele angrebet.
    s = s.replace(/!\[([^\]\n]{0,200})\]\(([^)\s]{1,2000})\)/g, (helt, alt, raaUrl) => {
      const url = afEsc(raaUrl);
      const sikker = o.billedUrl ? o.billedUrl(url) : sikkerUrl(url);
      if (sikker) {
        /*
         * `data-md` er den adresse, der STAAR i noten. `sagu:<id>` oversaettes
         * af vaerten til en api-adresse, og uden sporet her kunne vejen
         * tilbage til markdown ikke skrive `sagu:`-adressen igen - noten ville
         * holde op med at pege paa sin egen vedhaeftning (F30).
         */
        const spor = sikker === url ? '' : ` data-md="${attr(url)}"`;
        return gem(`<img src="${attr(sikker)}"${spor} alt="${attr(alt)}" loading="lazy" class="note-img">`);
      }
      /*
       * Vaerten ville ikke vise billedet - men adressen kan stadig vaere en
       * gyldig http(s)-adresse, som CSP'en bare naegter at hente.
       *
       * Sagus CSP er `img-src 'self' data: blob:`, og det er MED VILJE: en
       * note maa ikke kunne faa browseren til at hente fra en fremmed vaert.
       * Paa den offentlige wiki (F6) ville det lade en forfatter spore sine
       * laesere. Men et oedelagt billedikon forklarer ingenting - saa
       * adressen bliver et LINK, der siger hvad der skete. Indholdet gaar
       * ikke tabt, og aarsagen er synlig.
       */
      const udefra = sikkerUrl(url);
      if (udefra) {
        /*
         * Det her ER et billede - CSP'en naegter bare at hente det fra en
         * fremmed vaert. `data-billede` siger det, saa vejen tilbage til
         * markdown skriver `![]()` og ikke `[]()`; `data-tom` daekker den
         * tomme alt-tekst, som rendereren erstatter med adressen, for at der
         * er noget at klikke paa (F30).
         */
        return gem(`<a href="${attr(udefra)}" class="ekstern-billede" data-billede="1"${
          alt ? '' : ' data-tom="1"'} target="_blank"
          rel="noopener noreferrer" title="External images are not loaded">${alt || attr(udefra)}</a>`);
      }
      return helt;
    });

    // 4. [tekst](adresse)
    s = s.replace(/\[([^\]\n]{0,200})\]\(([^)\s]{1,2000})\)/g, (helt, tekst, raaUrl) => {
      const url = afEsc(raaUrl);
      // `linkUrl` er vaertens krog - praecis som `billedUrl`. Uden den kunne
      // en vedhaeftning, der ikke er et billede, ikke haentes: `sagu:<id>` er
      // ikke http(s), saa sikkerUrl afviser den med rette, og linket blev til
      // doed TEKST. Det var en rigtig fejl i F3, og den er derfor en KROG og
      // ikke en undtagelse i sikkerUrl: rendereren maa stadig ikke selv kende
      // Sagus adresser.
      const oversat = o.linkUrl ? o.linkUrl(url) : null;
      /*
       * `false` betyder noget ANDET end `null`.
       *
       * `null` = »ikke min adresse«, og saa proever `sikkerUrl` bagefter.
       * `false` = »det ER min adresse, men den kan ikke naas herfra« - fx et
       * link til en note, der ikke er med i den offentlige udgivelse. Saa skal
       * TEKSTEN staa, ikke den raa markdown med et id i: en doed henvisning
       * skal LAESES som doed frem for at forsvinde - og et id, laeseren ikke
       * maa naa, skal slet ikke staa der.
       */
      if (oversat === false) {
        return gem(`<span class="notelink dead" title="This page is not part of this site">${
          tekst || 'note'}</span>`);
      }
      const sikker = oversat || sikkerUrl(url);
      // Alt andet staar som den tekst, der blev skrevet - saa forsvinder
      // indholdet ikke, og der opstaar intet href.
      if (!sikker) return helt;
      // `#` er lige saa intern som `/`: appen aabner `#note-<id>` selv.
      const intern = oversat && (oversat[0] === '/' || oversat[0] === '#');
      /*
       * `data-tom` er det tredje spor (F30): skrev man `[](adresse)` uden
       * tekst, saetter rendereren adressen ind, saa linket kan ses og klikkes.
       * Men saa ligner det `[adressen](adressen)`, og vejen tilbage til
       * markdown ville skrive en tekst, ingen har skrevet.
       */
      /*
       * `data-md` paa et OVERSAT link: adressen, som den stod (`sagu:…`,
       * `sagu-note:…`). Uden den skrev vejen tilbage `#note-<id>` - den
       * adresse, appen viser - og ikke den, noten gemmer. Saa kunne et afsnit
       * med et link til en anden note aldrig redigeres renderet (v85).
       *
       * KUN for editoren (`blokAttribut`). Den offentlige wiki maa ikke baere
       * notens interne adresser - et `sagu-note:<id>` i en udgivet side er et
       * id, laeseren ikke skal se (tests/wiki.test.mjs).
       */
      const spor = o.blokAttribut && oversat && oversat !== url ? ` data-md="${attr(url)}"` : '';
      return gem(`<a href="${attr(sikker)}"${spor}${tekst ? '' : ' data-tom="1"'}${intern ? ' class="vedhaeft"'
        : ` target="_blank" rel="${eksternRel}"`}>${tekst || attr(sikker)}</a>`);
    });

    // 5. naegen adresse
    s = s.replace(/(^|[\s(])((?:https?:\/\/)[^\s<]{1,2000})/g, (helt, foer, raaUrl) => {
      const url = afEsc(raaUrl);
      // Slutpunktum og lukkeparentes hoerer til saetningen, ikke til adressen.
      const hale = url.match(/[.,;:!?)]+$/);
      const ren = hale ? url.slice(0, -hale[0].length) : url;
      const sikker = sikkerUrl(ren);
      if (!sikker) return helt;
      const vis = esc(sikker.replace(/^https?:\/\//, ''));
      /*
       * `data-auto` siger, at rendereren SELV fandt linket i teksten.
       *
       * Uden det er `[bar.dk](https://bar.dk)` og en bar `https://bar.dk`
       * det SAMME `<a>`, og vejen tilbage til markdown maa gaette. Den gaettede
       * forkert 240 gange i Andreas' arkiv (F30). Et program, der har udledt
       * noget, skal skrive det ned - ikke lade den naeste regne baglaens.
       */
      return `${foer}${gem(`<a href="${attr(sikker)}" data-auto="1" target="_blank" rel="${
        eksternRel}">${vis}</a>`)}${hale ? hale[0] : ''}`;
    });

    // 6. eftertryk. ** foer *, ellers spiser den enkelte stjerne den dobbelte.
    /*
     * `_kursiv_` og `*kursiv*` er det SAMME tag, og `__fed__` og `**fed**`
     * ogsaa. Uden et spor kan vejen tilbage til markdown ikke vide, hvad der
     * stod - og en note, man kun har klikket i, ville faa sin tekst skrevet om
     * (F30). Understregen er den sjaeldne, saa den er den, der maerkes.
     */
    s = s.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/__([^_\n]+)__/g, '<strong data-md="_">$1</strong>');
    s = s.replace(/(^|[^*\w])\*([^*\n]+)\*(?![*\w])/g, '$1<em>$2</em>');
    s = s.replace(/(^|[^_\w])_([^_\n]+)_(?![_\w])/g, '$1<em data-md="_">$2</em>');
    s = s.replace(/~~([^~\n]+)~~/g, '<del>$1</del>');

    // 7. kodestumperne tilbage
    return s.replace(/\x00(\d+)\x00/g, (_, i) => gemt[Number(i)]);
  }

  /* -------------------------------------------------------------- blokke */

  const ER_FENCE = /^\s{0,3}(?:```|~~~)\s*([\w+-]{0,20})\s*$/;
  const ER_OVERSKRIFT = /^\s{0,3}(#{1,6})\s+(.*)$/;
  const ER_HR = /^\s{0,3}(?:-{3,}|\*{3,}|_{3,})\s*$/;
  const ER_CITAT = /^\s{0,3}>\s?(.*)$/;
  const ER_PUNKT = /^(\s*)([-*+])\s+(.*)$/;
  const ER_NUMMER = /^(\s*)(\d{1,9})[.)]\s+(.*)$/;
  // `- [ ]` og `- [x]`. Skal proeves FOER ER_PUNKT, ellers bliver
  // afkrydsningsfeltet bare til tekst i et almindeligt punkt.
  //
  // Et TOMT punkt kan staa uden noget efter `]` - et mellemrum i linjens
  // slutning overlever ikke altid en gemning. Uden `(?:...|$)` blev `- [ ]`
  // et almindeligt punkt, listen delt i tre, og teksten, man skrev i det,
  // forsvandt (Andreas, 2026-10-07).
  const ER_TJEK = /^(\s*)[-*+]\s+\[([ xX])\](?:\s+(.*)|\s*)$/;
  // GitHub-stilens callout. Notion har farvede bokse; det her er den
  // markdown-native skrivemaade, og den overlever en rundtur ud og ind.
  const ER_CALLOUT = /^\s{0,3}>\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*(.*)$/i;
  // En tabelrække: mindst ét indre roer. Skillelinjen er |---|---|.
  const ER_TABEL = /^\s{0,3}\|(.+)\|\s*$/;
  const ER_TABELSKEL = /^\s{0,3}\|[\s:|-]+\|\s*$/;

  /**
   * Deler teksten i blokke. Hver blok kender sin RAA kilde og sine linjenumre.
   *
   * Linjenumrene er ikke pynt: den hybride editor skal kunne aabne PRAECIS det
   * afsnit, man klikkede i, som raa markdown - og saa skrive det tilbage paa
   * samme plads uden at roere resten af noten.
   */
  function blokke(md) {
    const linjer = String(md == null ? '' : md).replace(/\r\n?/g, '\n').split('\n');
    const ud = [];
    let i = 0;

    while (i < linjer.length) {
      const linje = linjer[i];

      if (!linje.trim()) { i++; continue; }

      const fence = linje.match(ER_FENCE);
      if (fence) {
        const start = i;
        const sprog = fence[1] || '';
        const krop = [];
        i++;
        while (i < linjer.length && !ER_FENCE.test(linjer[i])) { krop.push(linjer[i]); i++; }
        // En uafsluttet fence er ikke en fejl - noten er bare midt i at blive
        // skrevet. Den loeber til slutningen frem for at vaelte optegningen.
        if (i < linjer.length) i++;
        ud.push({ slags: 'kode', sprog, tekst: krop.join('\n'), fra: start, til: i - 1 });
        continue;
      }

      const h = linje.match(ER_OVERSKRIFT);
      if (h) {
        ud.push({ slags: 'overskrift', niveau: h[1].length, tekst: h[2].trim(), fra: i, til: i });
        i++;
        continue;
      }

      if (ER_HR.test(linje)) { ud.push({ slags: 'hr', fra: i, til: i }); i++; continue; }

      // Tabel: en raekke efterfulgt af en skillelinje. Uden skillelinjen er
      // det bare tekst med roer i - og det skal det blive ved med at vaere.
      if (ER_TABEL.test(linje) && i + 1 < linjer.length && ER_TABELSKEL.test(linjer[i + 1])) {
        const start = i;
        /*
         * `\|` er et roer I cellen, ikke en kant - som i GitHubs markdown.
         * Uden det kunne en celle aldrig indeholde »a|b«, og tabel-editoren
         * (v122) skriver netop `\|`, naar man taster et roer i en celle.
         */
        const celler = (l) => l.trim().replace(/^\|/, '').replace(/(^|[^\\])\|$/, '$1')
          .split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
        const hoved = celler(linje);
        const just = celler(linjer[i + 1]).map((c) => {
          if (/^:.*:$/.test(c)) return 'center';
          if (/:$/.test(c)) return 'right';
          return 'left';
        });
        i += 2;
        const raekker = [];
        while (i < linjer.length && ER_TABEL.test(linjer[i])) { raekker.push(celler(linjer[i])); i++; }
        ud.push({ slags: 'tabel', hoved, just, raekker, fra: start, til: i - 1 });
        continue;
      }

      const callout = linje.match(ER_CALLOUT);
      if (callout) {
        const start = i;
        const krop = callout[2] ? [callout[2]] : [];
        i++;
        while (i < linjer.length && ER_CITAT.test(linjer[i]) && !ER_CALLOUT.test(linjer[i])) {
          krop.push(linjer[i].match(ER_CITAT)[1]);
          i++;
        }
        ud.push({ slags: 'callout', art: callout[1].toUpperCase(), tekst: krop.join('\n'), fra: start, til: i - 1 });
        continue;
      }

      if (ER_CITAT.test(linje)) {
        const start = i;
        const krop = [];
        while (i < linjer.length && ER_CITAT.test(linjer[i])) {
          krop.push(linjer[i].match(ER_CITAT)[1]);
          i++;
        }
        ud.push({ slags: 'citat', tekst: krop.join('\n'), fra: start, til: i - 1 });
        continue;
      }

      // Tjekliste: en egen blok, saa afkrydsningsfelterne kan KLIKKES og
      // skrives tilbage i markdown'en uden at aabne blokken raat.
      if (ER_TJEK.test(linje)) {
        const start = i;
        const punkter = [];
        while (i < linjer.length && ER_TJEK.test(linjer[i])) {
          const m = linjer[i].match(ER_TJEK);
          if (m[3] === undefined) m[3] = '';
          punkter.push({
            dybde: Math.min(Math.floor(m[1].replace(/\t/g, '  ').length / 2), 6),
            tjekket: m[2].toLowerCase() === 'x',
            // Det RAA tegn: `[X]` og `[x]` betyder det samme, men kun det
            // ene stod der. Uden det ville et klik i listen rette dem alle.
            maerke: m[2],
            tekst: m[3],
            /*
             * Det RAA praefiks - indrykning og punkttegn, som det stod.
             *
             * `dybde` normaliserer til trin af to mellemrum, og `- ` og `* `
             * bliver til det samme. Skal en liste kunne redigeres renderet og
             * skrives tilbage UAENDRET, maa den viden ikke smides vaek: en
             * note med tabulatorer eller `*` ville ellers faa hele sin liste
             * skrevet om, fordi man klikkede i den (F30).
             */
            praefiks: m[0].slice(0, m[0].indexOf('[')),   // uden [ ] - boksen skrives af serialiseringen
            // Mellemrummene MELLEM ] og teksten. Andreas skriver `- [x]  ` med
            // to; skrev vi ét tilbage, ville hele hans indkoebsliste blive
            // rettet, fordi han klikkede i den (F30).
            mellem: m[0].slice(m[0].indexOf(']') + 1, m[0].length - m[3].length),
            linje: i,
          });
          i++;
        }
        ud.push({ slags: 'tjekliste', punkter, fra: start, til: i - 1 });
        continue;
      }

      if (ER_PUNKT.test(linje) || ER_NUMMER.test(linje)) {
        const start = i;
        const punkter = [];
        while (i < linjer.length) {
          if (ER_TJEK.test(linjer[i])) break;      // en tjekliste er sin egen blok
          const p = linjer[i].match(ER_PUNKT);
          const n = linjer[i].match(ER_NUMMER);
          if (!p && !n) break;
          const m = p || n;
          punkter.push({
            // Indrykning i TRIN af to mellemrum; en tabulator taeller som et
            // trin. Uden loftet kan en dybt indrykket linje lave hundredvis
            // af indlejrede lister.
            dybde: Math.min(Math.floor(m[1].replace(/\t/g, '  ').length / 2), 6),
            nummer: !!n,
            tekst: m[3],
            /*
             * Det RAA praefiks - indrykning og punkttegn, som det stod.
             *
             * `dybde` normaliserer til trin af to mellemrum, og `- ` og `* `
             * bliver til det samme. Skal en liste kunne redigeres renderet og
             * skrives tilbage UAENDRET, maa den viden ikke smides vaek: en
             * note med tabulatorer eller `*` ville ellers faa hele sin liste
             * skrevet om, fordi man klikkede i den (F30).
             */
            praefiks: m[0].slice(0, m[0].length - m[3].length),
          });
          i++;
        }
        ud.push({ slags: 'liste', punkter, fra: start, til: i - 1 });
        continue;
      }

      // Afsnit: loeber til naeste tomme linje eller naeste blok-begyndelse.
      const start = i;
      const krop = [];
      while (i < linjer.length && linjer[i].trim()
        && !ER_FENCE.test(linjer[i]) && !ER_OVERSKRIFT.test(linjer[i])
        && !ER_HR.test(linjer[i]) && !ER_CITAT.test(linjer[i])
        && !ER_PUNKT.test(linjer[i]) && !ER_NUMMER.test(linjer[i])
        && !ER_TJEK.test(linjer[i])
        && !(ER_TABEL.test(linjer[i]) && i + 1 < linjer.length && ER_TABELSKEL.test(linjer[i + 1]))) {
        krop.push(linjer[i]);
        i++;
      }
      ud.push({ slags: 'afsnit', tekst: krop.join('\n'), fra: start, til: i - 1 });
    }
    return ud;
  }

  /** Lister er flade i `blokke`; her foldes de til den dybde, de blev skrevet i. */
  function listeHtml(punkter, opt) {
    let ud = '';
    const stak = [];
    for (const p of punkter) {
      while (stak.length > p.dybde + 1) ud += `</li></${stak.pop()}>`;
      if (stak.length === p.dybde + 1) ud += '</li>';
      while (stak.length < p.dybde + 1) {
        const tag = p.nummer ? 'ol' : 'ul';
        ud += `<${tag}>`;
        stak.push(tag);
      }
      ud += `<li${p.praefiks ? ` data-md="${attr(p.praefiks)}"` : ''}>${inline(p.tekst, opt)}`;
    }
    while (stak.length) ud += `</li></${stak.pop()}>`;
    return ud;
  }

  /**
   * Renderer en note.
   *
   * @param {string} md
   * @param {object} [opt]
   *   `slaaOpNote(titel)` -> {href} | null, saa [[link]] kan blive levende.
   *   `blokAttribut` -> saet data-blok="<fra>" paa hver blok, saa den hybride
   *   editor ved, hvilket afsnit der blev klikket i.
   * @returns {{html: string, overskrifter: Array<{niveau, tekst, id}>}}
   */
  /*
   * »Hele afsnittet er ÉN adresse.«
   *
   * Bevidst snaever: `https://` og ingen mellemrum. En linje med tekst
   * omkring adressen er en saetning, ikke en indlejring - og et afsnit paa
   * to linjer, hvor den ene er en adresse, er heller ikke.
   */
  const ER_BAR_URL = /^https:\/\/[^\s<>"']+$/;

  function render(md, opt) {
    const o = opt || {};
    const stykker = blokke(md);
    const overskrifter = [];
    const brugteId = new Set();
    let html = '';

    for (const b of stykker) {
      const mrk = o.blokAttribut ? ` data-blok="${b.fra}" data-til="${b.til}"` : '';
      if (b.slags === 'overskrift') {
        // Id'er skal vaere UNIKKE - to afsnit kan hedde det samme, og et
        // deep-link skal pege ét sted hen.
        let id = slug(b.tekst);
        let n = 2;
        while (brugteId.has(id)) { id = `${slug(b.tekst)}-${n}`; n++; }
        brugteId.add(id);
        overskrifter.push({ niveau: b.niveau, tekst: b.tekst, id });
        html += `<h${b.niveau} id="${attr(id)}"${mrk}>${inline(b.tekst, o)}</h${b.niveau}>`;
      } else if (b.slags === 'kode') {
        // Sproget staar som en KLASSE, ikke som tekst i blokken - F3 haenger
        // sprogmaerket og kopier-knappen paa den, uden at roere indholdet.
        const klasse = b.sprog ? ` class="language-${attr(b.sprog)}"` : '';
        html += `<pre${mrk}><code${klasse}>${esc(b.tekst)}</code></pre>`;
      } else if (b.slags === 'hr') {
        html += `<hr${mrk}>`;
      } else if (b.slags === 'citat') {
        html += `<blockquote${mrk}>${afsnitHtml(b.tekst, o)}</blockquote>`;
      } else if (b.slags === 'liste') {
        html += `<div class="liste"${mrk}>${listeHtml(b.punkter, o)}</div>`;
      } else if (b.slags === 'tjekliste') {
        // Afkrydsningsfelterne kan KLIKKES: `data-tjek` er linjenummeret i
        // kilden, saa et klik kan skrive `[ ]` om til `[x]` uden at aabne
        // blokken raat. Feltet er `disabled` og styres af en handler paa
        // raekken - et rigtigt checkbox ville sende en formular ingen steder.
        html += `<div class="tjekliste"${mrk}>${b.punkter.map((p) => `
          <div class="tjek${p.tjekket ? ' er-tjekket' : ''}"${
  p.praefiks ? ` data-md="${attr(p.praefiks)}"` : ''}${
  p.mellem !== undefined && p.mellem !== ' ' ? ` data-mellem="${attr(p.mellem)}"` : ''} style="margin-left:${p.dybde * 22}px">
            <button class="tjek-boks" data-tjek="${p.linje}" role="checkbox"
              aria-checked="${p.tjekket ? 'true' : 'false'}"${
  p.tjekket && p.maerke !== 'x' ? ` data-x="${attr(p.maerke)}"` : ''}>${p.tjekket ? '✓' : ''}</button>
            <span class="tjek-tekst">${inline(p.tekst, o)}</span>
          </div>`).join('')}</div>`;
      } else if (b.slags === 'callout') {
        const navne = { NOTE: 'Note', TIP: 'Tip', IMPORTANT: 'Important',
          WARNING: 'Warning', CAUTION: 'Caution' };
        const tegn = { NOTE: 'ℹ', TIP: '✦', IMPORTANT: '❗', WARNING: '⚠', CAUTION: '⛔' };
        html += `<div class="callout ${attr(b.art.toLowerCase())}"${mrk}>
            <div class="callout-hoved"><span class="callout-tegn">${tegn[b.art] || 'ℹ'}</span>
              ${esc(navne[b.art] || b.art)}</div>
            <div class="callout-krop">${afsnitHtml(b.tekst, o)}</div>
          </div>`;
      } else if (b.slags === 'tabel') {
        // Wrapperen er ikke pynt: en bred tabel skal rulle i sin EGEN ramme
        // frem for at skubbe siden (RUNE-ERFARINGER, Tilmeld + tovo v13).
        const celle = (c, i, tag) => {
          const j = b.just[i] || 'left';
          return `<${tag}${j === 'left' ? '' : ` class="${j}"`}>${inline(c, o)}</${tag}>`;
        };
        html += `<div class="tabelwrap"${mrk}><table class="md-tabel">
            <thead><tr>${b.hoved.map((c, i) => celle(c, i, 'th')).join('')}</tr></thead>
            <tbody>${b.raekker.map((r) => `<tr>${r.map((c, i) => celle(c, i, 'td')).join('')}</tr>`).join('')}</tbody>
          </table></div>`;
      } else if (b.slags === 'afsnit' && o.bartLink && ER_BAR_URL.test(b.tekst.trim())) {
        /*
         * Et afsnit, der ER én bar adresse, kan blive til noget andet.
         *
         * Krogen hedder `bartLink` og ikke `github`, fordi **rendereren maa
         * ikke kende domaenet**. Den ved kun, at linjen er én adresse og
         * intet andet - hvad den saa skal blive til, bestemmer vaerten
         * (F12: en kode-indlejring eller en sags-chip). Samme snit som
         * `linkUrl` og `billedUrl`.
         *
         * Svarer krogen null, er det et helt almindeligt afsnit. En
         * indlejring, der ikke kan vises, skal falde tilbage til det link,
         * der stod der - ikke til ingenting.
         */
        const saerlig = o.bartLink(b.tekst.trim(), b);
        html += saerlig || `<p${mrk}>${afsnitHtml(b.tekst, o)}</p>`;
      } else {
        html += `<p${mrk}>${afsnitHtml(b.tekst, o)}</p>`;
      }
    }
    return { html, overskrifter };
  }

  /**
   * Et afsnits linjer.
   *
   * **Hver linje bliver praecis én linje.** Almindelig markdown slaar
   * fortloebende linjer sammen til ét afsnit; det maa den ikke her. Personen
   * skrev en linje og forventer at faa den tilbage, og en editor, der
   * stiltiende ombryder det, nogen har skrevet, er en editor man holder op med
   * at stole paa (Verdandes spec).
   */
  function afsnitHtml(tekst, opt) {
    return String(tekst).split('\n').map((l) => inline(l, opt)).join('<br>');
  }

  /** Ren tekst - til soegeuddrag, iCal-beskrivelser og AI-kontekst. */
  /**
   * Notens rene tekst - til uddrag, `<meta description>` og soegning.
   *
   * ADRESSEN skal ud, ikke bare markoererne. En naiv strip af `[ ] ( )` lod
   * `[Se her](sagu-note:7ffd…)` blive til »Se her(sagu-note:7ffd…)«: baade
   * ulaeseligt og - paa en offentlig side - et id paa en note, der ikke er
   * udgivet. Linkets TEKST er det, der betyder noget; adressen er maskineri.
   */
  function tilTekst(md) {
    return blokke(md).map((b) => {
      if (b.slags === 'liste' || b.slags === 'tjekliste') return b.punkter.map((p) => p.tekst).join('\n');
      if (b.slags === 'tabel') {
        return b.hoved.join(' ') + '\n' + b.raekker.map((r) => r.join(' ')).join('\n');
      }
      if (b.slags === 'hr') return '';
      return b.tekst || '';
    }).join('\n')
      // Billeder forsvinder helt (alt-teksten er ikke prosa); links beholder
      // deres tekst og mister deres adresse.
      .replace(/!\[[^\]\n]*\]\([^)\s]{1,2000}\)/g, '')
      .replace(/\[([^\]\n]{0,200})\]\([^)\s]{1,2000}\)/g, '$1')
      .replace(/[*_`~#>\[\]|]/g, '')
      .replace(/[ \t]{2,}/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  /** Notens titel, hvis man vil udlede den. Sagu har sin egen kolonne. */
  function foersteOverskrift(md) {
    const b = blokke(md);
    for (const x of b) {
      if (x.slags === 'overskrift') return x.tekst;
      if (x.slags === 'afsnit') return x.tekst.split('\n')[0].slice(0, 200);
    }
    return '';
  }

  /** De titler, noten henviser til med [[...]] - bagsiden er backlinks (F3). */
  function wikiLinks(md) {
    const ud = [];
    const re = /\[\[([^\]\n]{1,200})\]\]/g;
    let m;
    while ((m = re.exec(String(md || '')))) {
      const t = m[1].trim();
      if (t && !ud.includes(t)) ud.push(t);
    }
    return ud;
  }

  /**
   * Saetter et afkrydsningsfelt i markdown-kilden.
   *
   * Tager LINJENUMMERET frem for at soege efter teksten: to punkter kan hedde
   * det samme, og en tekstsoegning ville tikke det forkerte af.
   */
  function saetTjek(md, linjeNr, tjekket) {
    const linjer = String(md || '').split('\n');
    const l = linjer[linjeNr];
    if (l === undefined) return md;
    const m = l.match(ER_TJEK);
    if (!m) return md;
    linjer[linjeNr] = l.replace(/\[[ xX]\]/, tjekket ? '[x]' : '[ ]');
    return linjer.join('\n');
  }

  /**
   * Flytter en blok hen foran en anden. Ren tekst ind, ren tekst ud.
   *
   * Den bor HER og ikke i editoren af samme grund som `saetTjek`: det er en
   * operation paa markdown, og markdown er sandheden. Saa kan den proeves
   * uden en browser - og traek-og-slip i fladen bliver et spoergsmaal om
   * hvilke to tal, den skal kaldes med.
   *
   * **Linjerne SPLEJSES, de sammensaettes ikke.** Et alternativ var at dele
   * teksten op i blokke og saette dem sammen igen med tomme linjer imellem -
   * men saa ville to tomme linjer blive til én, og en overskydende
   * indrykning forsvinde. En editor, der stiltiende skriver om paa det, nogen
   * har skrevet, er en editor man holder op med at stole paa (Verdandes spec).
   *
   * @param {number} fra  blokkens nummer i `blokke()`
   * @param {number} til  nummeret paa den blok, den skal ligge FORAN.
   *                      `blokke().length` betyder »nederst«.
   */
  function flytBlok(md, fra, til) {
    const tekst = String(md == null ? '' : md);
    const b = blokke(tekst);
    if (!b[fra] || fra === til || til < 0 || til > b.length) return tekst;
    // At flytte en blok hen foran sig selv er ingen flytning.
    if (til === fra + 1) return tekst;

    const linjer = tekst.split('\n');
    const kilde = b[fra];
    const stykke = linjer.slice(kilde.fra, kilde.til + 1);

    /*
     * **Separatoren foelger med blokken.**
     *
     * Fjerner man kun selve blokkens linjer, bliver den tomme linje, der
     * skilte den fra den naeste, tilbage - og saa hober tomme linjer sig op
     * ét sted, mens der mangler én et andet. Det saa man foerst efter tre-fire
     * flytninger, hvor noten stille blev luftigere.
     *
     * Den tomme linje EFTER blokken hoerer til den; er der ingen (blokken er
     * den sidste), tages den foran i stedet.
     */
    let start = kilde.fra;
    let antal = kilde.til - kilde.fra + 1;
    if (kilde.til + 1 < linjer.length && !String(linjer[kilde.til + 1]).trim()) {
      antal += 1;                                   // den tomme linje efter
    } else if (kilde.fra > 0 && !String(linjer[kilde.fra - 1]).trim()) {
      start -= 1;                                   // ... ellers den foran
      antal += 1;
    }

    // Indsaettelsespunktet regnes i den OPRINDELIGE nummerering og rettes
    // bagefter for de linjer, der forsvandt. Regner man det efter fjernelsen,
    // peger tallene paa noget andet, end man valgte.
    let indsaet = til >= b.length ? linjer.length : b[til].fra;
    linjer.splice(start, antal);
    if (indsaet > start) indsaet -= antal;
    if (indsaet > linjer.length) indsaet = linjer.length;

    // ... og saettes ind igen MED sin separator, saa to blokke ikke smelter
    // sammen til én.
    const med = stykke.slice();
    if (indsaet >= linjer.length) {
      /*
       * Nederst betyder »efter sidste blok« - ikke »efter sidste LINJE«.
       *
       * En markdownfil slutter paa et linjeskift, og `split('\n')` goer det
       * til en tom linje til sidst. Satte man blokken efter DEN, forsvandt
       * filens afsluttende linjeskift ved hver tur nederst - saa en blok,
       * der blev trukket ned og op igen, kom tilbage med en tekst, der ikke
       * var helt den samme (maalt i browseren, 2026-08-21).
       *
       * Vi gaar derfor tilbage forbi de tomme linjer og saetter blokken ind
       * DÉR. Halen faar lov at blive, hvor den er.
       */
      while (indsaet > 0 && !String(linjer[indsaet - 1]).trim()) indsaet -= 1;
      if (indsaet > 0) med.unshift('');   // en tom linje foran, hvis der staar noget over
    } else {
      med.push('');
    }
    linjer.splice(indsaet, 0, ...med);
    return linjer.join('\n');
  }

  /**
   * Et brugernavn, som det skal SES.
   *
   * Kun det foerste tegn, og resten roeres ikke: »andreasD« bliver
   * »AndreasD«, ikke »Andreasd«. Det er et navn, ikke en saetning.
   *
   * **Kun til visning.** Den gemte vaerdi og alt, der SAMMENLIGNES eller
   * sendes til serveren, skal blive ved med at vaere det, brugeren tastede -
   * ellers holder login op med at virke, og en deling til »Bo« finder ikke
   * kontoen »bo«.
   *
   * `Array.from` frem for `[0]`: et navn kan begynde med et tegn, der fylder
   * to kodeenheder, og saa ville en indeksering skaere det midt over.
   */
  function pentBrugernavn(navn) {
    const s = String(navn == null ? '' : navn);
    if (!s) return '';
    const tegn = Array.from(s);
    return tegn[0].toUpperCase() + tegn.slice(1).join('');
  }

  /**
   * En kendt vaert faar et paent navn, naar en adresse bliver til et link.
   *
   * »github.com/andreasdinesen/sagu« er bedre end den raa adresse i en
   * saetning, og det er ét opslag frem for en integration.
   */
  function pentNavn(url) {
    const m = String(url || '').match(/^https?:\/\/([^/]+)(\/.*)?$/i);
    if (!m) return url;
    const vaert = m[1].replace(/^www\./, '');
    const sti = (m[2] || '').replace(/\/$/, '');
    const KENDTE = {
      'github.com': (p) => `GitHub: ${p.split('/').slice(1, 3).join('/')}`,
      'notion.so': () => 'Notion page',
      'dr.dk': () => 'dr.dk',
      'stackoverflow.com': () => 'Stack Overflow',
      'developer.mozilla.org': () => 'MDN',
    };
    if (KENDTE[vaert]) { try { return KENDTE[vaert](sti); } catch { return vaert; } }
    // Hvert Notion-arbejdsrum har sit EGET vaertsnavn. En liste over kendte
    // vaerter kan derfor kun daekke dem, nogen har skrevet ned - og et
    // personligt arbejdsrum hoerer ikke hjemme i en app, andre installerer.
    // Endelsen er reglen (RUNE-ERFARINGER, tools v1: skriv kuren som en REGEL,
    // ikke som en liste).
    if (/(^|\.)notion\.site$/.test(vaert)) return 'Notion page';
    return sti ? `${vaert}${sti.length > 40 ? `${sti.slice(0, 37)}…` : sti}` : vaert;
  }

  /**
   * En blok som ÉN linje, uden markdown'ens markoerer.
   *
   * Bruges, naar en blok skal vaere noget ANDET end markdown - en opgave i
   * doda, for eksempel. En opgave er en titel, ikke et stykke kildekode: uden
   * strimlingen ville den hedde »- [ ] ring til Bo«.
   *
   * Den bor her sammen med `flytBlok` og `saetTjek` af samme grund - det er
   * en ren tekstoperation paa markdown, og saa kan den proeves uden browser.
   *
   * Kun linjens FOERSTE markoer ryger. `- - a` er en liste med et
   * bindestregs-punkt, og punktet er en del af teksten.
   *
   * @param {number} fra blokkens foerste linje (`blokke()[i].fra`)
   */
  function blokSomLinje(md, fra) {
    const tekst = String(md == null ? '' : md);
    const b = blokke(tekst).find((x) => x.fra === fra);
    if (!b) return '';
    /*
     * En STREG har ingen tekst.
     *
     * Markoerererne nedenfor fjerner overskriftens `#`, citatets `>` og
     * punktets `-`, men `---` er ikke en markoer foran noget - det ER
     * blokken. Uden den her linje blev en streg til en opgave, der hed
     * »---« (maalt, da F36 sendte tre markerede blokke til doda,
     * 2026-09-20). Fejlen fandtes ogsaa for én blok ad gangen: menuens
     * »Send to doda« stod frem paa en streg, fordi `---` er tre tegn.
     */
    if (b.slags === 'hr') return '';
    return tekst.split('\n').slice(b.fra, b.til + 1)
      .map((l) => String(l)
        .replace(/^\s*#{1,6}\s+/, '')                              // overskrift
        .replace(/^\s*>\s?/, '')                                   // citat
        .replace(/^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s*)?/, '')   // punkt, evt. med tjekboks
        .replace(/^\s*```.*$/, ''))                                // kodehegn
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  /*
   * ── Det, hjaelpen har lov at love ─────────────────────────────────────
   *
   * Listen bor HER, ved siden af de regexp'er, den beskriver - ikke i
   * fladen. »En hjaelpetekst er en kravspecifikation« staar fem gange i
   * loggen nu (doda v9/v35/v38, Sagu F9), og kuren er hver gang den samme:
   * ikke mere omhu, men ÉT sted.
   *
   * Hver `kode` herunder er en levende proeve: `tests/markdown.test.mjs`
   * render'er dem alle og faelder, hvis én af dem kommer ud som almindelig
   * tekst. Holder rendereren op med at kunne tabeller, kan hjaelpen ikke
   * blive ved med at sige, at den kan.
   *
   * `vis` er kun til, naar eksemplet fylder for meget i en snaever rude.
   */
  const SYNTAKS = [
    { navn: 'Heading', kode: '## A heading' },
    { navn: 'Bold', kode: '**bold**' },
    { navn: 'Italic', kode: '*italic*' },
    { navn: 'Strikethrough', kode: '~~struck out~~' },
    { navn: 'Code', kode: '`inline code`' },
    { navn: 'Code block', kode: '```js\nconst a = 1;\n```' },
    { navn: 'Bullets', kode: '- one\n- two' },
    { navn: 'Numbered', kode: '1. first\n2. second' },
    { navn: 'Checklist', kode: '- [ ] to do\n- [x] done' },
    { navn: 'Quote', kode: '> someone said this' },
    { navn: 'Callout', kode: '> [!WARNING]\n> Read this twice.' },
    { navn: 'Table', kode: '| Name | Port |\n| --- | --- |\n| web | 443 |' },
    { navn: 'Divider', kode: '---' },
    { navn: 'Link', kode: '[the docs](https://example.com)' },
    { navn: 'Image', kode: '![a caption](https://example.com/a.png)' },
    { navn: 'Another note', kode: '[[Title of the note]]' },
  ];

  /**
   * Fjerner én blok. Ren tekst ind, ren tekst ud.
   *
   * ── Separatoren foelger med, praecis som i `flytBlok` ─────────────────
   *
   * Fjernede man kun blokkens egne linjer, blev den tomme linje, der skilte
   * den fra den naeste, staaende - og saa hober tomme linjer sig op ét sted.
   * Reglen er den samme: den tomme linje EFTER blokken hoerer til den; er der
   * ingen (blokken er den sidste), tages den foran i stedet.
   *
   * Der splejses, der sammensaettes ikke. En sletning maa ikke skrive om paa
   * de blokke, der bliver staaende - en editor, der stiltiende retter i det,
   * nogen har skrevet, er en editor man holder op med at stole paa.
   *
   * @param {number} fra blokkens foerste linje (`blokke()[i].fra`)
   */
  function sletBlok(md, fra) {
    const tekst = String(md == null ? '' : md);
    const b = blokke(tekst).find((x) => x.fra === fra);
    if (!b) return tekst;

    const linjer = tekst.split('\n');
    let start = b.fra;
    let antal = b.til - b.fra + 1;
    if (b.til + 1 < linjer.length && !String(linjer[b.til + 1]).trim()) {
      antal += 1;                                   // den tomme linje efter
    } else if (b.fra > 0 && !String(linjer[b.fra - 1]).trim()) {
      start -= 1;                                   // ... ellers den foran
      antal += 1;
    }
    linjer.splice(start, antal);
    return linjer.join('\n');
  }

  /**
   * Fjerner FLERE blokke paa én gang (F36).
   *
   * ── Hvorfor den findes, naar `sletBlok` allerede er der ───────────────
   *
   * Fordi rækkefølgen ikke er ligegyldig, og det er den slags, der ser ud
   * til at virke. `sletBlok` slaar blokken op paa dens FOERSTE LINJENUMMER i
   * den tekst, den faar - og saa snart én blok er fjernet, er hvert eneste
   * linjenummer UNDER den rykket op. Sletter man oppefra og ned, peger det
   * naeste tal derfor paa noget andet, end brugeren markerede: enten en
   * nabo-blok, eller ingenting.
   *
   * Nedefra og op roerer hver sletning kun linjer EFTER de numre, der er
   * tilbage. Derfor sorteres der faldende, og derfor er den her funktion et
   * sted og ikke en `for`-loekke i fladen.
   *
   * Dubletter fjernes: de samme to tal ville ellers slette to forskellige
   * blokke, fordi den anden omgang rammer den, der rykkede op i stedet.
   *
   * @param {number[]} fraListe blokkenes foerste linjer (`blokke()[i].fra`)
   */
  function sletBlokke(md, fraListe) {
    const numre = [...new Set((fraListe || []).map(Number))]
      .filter((n) => Number.isInteger(n) && n >= 0)
      .sort((a, b) => b - a);
    let ud = String(md == null ? '' : md);
    for (const fra of numre) ud = sletBlok(ud, fra);
    return ud;
  }

  /**
   * De valgte blokke som en markdown-tekst for sig (F36).
   *
   * Raekkefoelgen er NOTENS, ikke den, man klikkede i: markerer man foerst
   * det nederste afsnit og saa det oeverste, vil man have dem i den orden,
   * de staar paa skaermen - alt andet ville vaere en tekst, ingen har set.
   *
   * Blokkene skilles af en tom linje, praecis som markdown selv goer. Uden
   * den ville to afsnit smelte sammen til ét, naar teksten saettes ind igen.
   *
   * @param {number[]} fraListe blokkenes foerste linjer (`blokke()[i].fra`)
   */
  function blokkeSomMarkdown(md, fraListe) {
    const tekst = String(md == null ? '' : md);
    const vil = new Set((fraListe || []).map(Number));
    // Samme normalisering som `blokke()` selv laver - ellers passer
    // linjenumrene ikke paa en tekst med CRLF.
    const linjer = tekst.replace(/\r\n?/g, '\n').split('\n');
    return blokke(tekst)
      .filter((b) => vil.has(b.fra))
      .map((b) => linjer.slice(b.fra, b.til + 1).join('\n'))
      .join('\n\n');
  }

  /**
   * De billeder, noten faktisk viser.
   *
   * Bruges naar en note skal kopieres UD af Sagu: hver `sagu:`-adresse skal
   * skiftes ud med billedet selv, for udenfor Sagu betyder adressen intet.
   *
   * Kodeblokke springes over. Skriver man et eksempel paa billedsyntaksen i
   * en \`\`\`-blok, er det tekst, ikke et billede - byttede vi det ud, ville
   * eksemplet blive oedelagt af en flere megabyte lang data:-adresse.
   * Bagslag: billedsyntaks i kort kode midt i en linje slipper igennem. Det
   * kraever hele inline-tolkningen at fange, og en fuld 32-tegns adresse
   * skrevet som eksempel midt i en saetning findes ikke i praksis.
   */
  function billederIMarkdown(md) {
    const tekst = String(md == null ? '' : md);
    const kode = new Set();
    for (const b of blokke(tekst)) {
      if (b.slags !== 'kode') continue;
      for (let i = b.fra; i <= b.til; i += 1) kode.add(i);
    }
    const fundne = [];
    tekst.split('\n').forEach((linje, nr) => {
      if (kode.has(nr)) return;
      for (const m of linje.matchAll(/!\[([^\]\n]*)\]\((sagu:[a-f0-9]{32})\)/g)) {
        fundne.push({ helt: m[0], alt: m[1], sagu: m[2] });
      }
    });
    return fundne;
  }

  return { render, blokke, inline, tilTekst, foersteOverskrift, wikiLinks,
    slug, esc, attr, sikkerUrl, saetTjek, flytBlok, sletBlok, sletBlokke,
    blokkeSomMarkdown, blokSomLinje,
    billederIMarkdown, pentNavn, pentBrugernavn, SYNTAKS };
}));

/* ---- shared/notion.js ---- */
/*
 * Sagu - Notions eksportformat.
 *
 * Alt her er REN databehandling: filnavne ind, struktur ud. Ingen zip, ingen
 * database, ingen http. Det er med vilje - risikoen i en import ligger i
 * tolkningen (hvilken fil hoerer til hvilken side, hvad er en database, hvor
 * peger et link hen), ikke i at pakke arkivet ud. Ligger tolkningen i et
 * modul, kan hele risikoen testes uden en browser og uden en rigtig zip
 * (RUNE-ERFARINGER, tovo F5).
 *
 * ── Formatet, som det FAKTISK ser ud ─────────────────────────────────────
 *
 * Maalt paa Andreas' eksport (234 MB, 558 filer, 278 sider, 31 CSV'er):
 *
 *   Side.md               "Titel <32 hex>.md"
 *   Undersider OG filer   en mappe "Titel" UDEN hex, AFKORTET til ~48 tegn
 *                         (maalt: 0 af 97 mapper har et hex i navnet)
 *   Database              "Navn <hex>.csv"  +  "Navn <hex>_all.csv"  +  mappe
 *   Interne links         URL-kodede RELATIVE stier: Foo%20Bar%20<hex>.md
 *
 * Fem ting, der maa gaa galt, hvis man ikke ved det paa forhaand:
 *
 *  1. **`_all.csv` er den autoritative.** Den blotte CSV er den AKTUELLE
 *     VISNING - filtreret og sorteret, og med faerre kolonner. Maalt paa
 *     »Must-read«: visningen har 5 kolonner, `_all` har 9. Laeser man
 *     visningen, taber man egenskaber uden at opdage det.
 *  2. **Titler er IKKE unikke.** 12 dubletter i eksporten, én titel 6 gange.
 *     Hex-id'et er noeglen - baade til at samle links og til at kunne
 *     genimportere uden dubletter.
 *  3. **`Untitled <hex>.csv` inde i en side er en LINKET VISNING** af en
 *     database, der bor et andet sted. Importeres den som en notesbog, faar
 *     man det samme indhold to gange.
 *  4. **Egenskabsblokken staar lige under titlen** som `Noegle: vaerdi` uden
 *     tom linje imellem. 269 af 278 sider har en.
 *  5. **`<aside>` er Notions callout.** Rendereren escaper HTML (med rette),
 *     saa uden en omsaetning staar der literal `<aside>` i noten.
 */

(function (root, fabrik) {
  if (typeof module === 'object' && module.exports) module.exports = fabrik();
  else root.saguNotion = fabrik();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const HEX = /^(.*?)[ _]([0-9a-f]{32})(_all)?$/;

  /** Deler et filnavn i titel og Notion-id. */
  function delNavn(filnavn) {
    const punkt = filnavn.lastIndexOf('.');
    const endelse = punkt > 0 ? filnavn.slice(punkt + 1).toLowerCase() : '';
    const stamme = punkt > 0 ? filnavn.slice(0, punkt) : filnavn;
    const m = stamme.match(HEX);
    if (!m) return { titel: stamme, id: null, endelse, alle: false };
    return { titel: m[1].trim(), id: m[2], endelse, alle: !!m[3] };
  }

  /** NFC + URL-afkodning. macOS gemmer NFD; Notions links er NFC og %-kodede. */
  function normSti(s) {
    let ud = String(s || '');
    try { ud = decodeURIComponent(ud); } catch { /* en raa % er ikke en kodning */ }
    return ud.normalize('NFC').replace(/\\/g, '/').replace(/^\.\//, '');
  }

  /** Opløser en relativ sti fra en fil. Uden `..` ud af arkivet. */
  function opløs(fraSti, relativ) {
    const dele = normSti(fraSti).split('/').slice(0, -1);
    for (const d of normSti(relativ).split('/')) {
      if (d === '' || d === '.') continue;
      if (d === '..') { dele.pop(); continue; }
      dele.push(d);
    }
    return dele.join('/');
  }

  /* ------------------------------------------------------- datoerne */

  const MAANEDER = {
    january: 0, february: 1, march: 2, april: 3, may: 4, june: 5,
    july: 6, august: 7, september: 8, october: 9, november: 10, december: 11,
  };

  /**
   * Notions datoer -> sekunder siden epoken.
   *
   * Tre former i Andreas' eksport (490 + 15 + 6 forekomster):
   *   "March 23, 2023 2:03 AM"      engelsk, med og uden klokkeslæt
   *   "01/10/2020"                  DANSK d/m/y - ikke amerikansk m/d/y
   *   "12/10/2020 → 23/10/2020"     et interval; vi tager begyndelsen
   * Plus én med "(GMT+2)" haengende bagpaa.
   *
   * **Uden de datoer er 278 importerede noter en bunke, der alle blev
   * skrevet samme aften - og raekkefoelgen de blev skrevet i er halvdelen af,
   * hvad et arkiv er** (Verdandes spec).
   */
  function tolkDato(raa) {
    let s = String(raa || '').trim();
    if (!s) return null;
    // Interval: begyndelsen er den, der betyder noget.
    s = s.split('→')[0].trim();
    // Tidszone-halen. Vi kan ikke gøre noget fornuftigt med den uden en
    // tidszonedatabase, og noten er importeret - ikke planlagt.
    s = s.replace(/\s*\((GMT|UTC)[^)]*\)\s*$/i, '').trim();

    const eng = s.match(/^([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})(?:\s+(\d{1,2}):(\d{2})\s*([AP]M))?$/);
    if (eng) {
      const m = MAANEDER[eng[1].toLowerCase()];
      if (m === undefined) return null;
      let time = eng[4] ? Number(eng[4]) % 12 : 0;
      if (eng[6] && eng[6].toUpperCase() === 'PM') time += 12;
      // Lokal tid: datoen kom fra en menneskelig visning, ikke fra UTC.
      return Math.floor(new Date(Number(eng[3]), m, Number(eng[2]), time,
        eng[5] ? Number(eng[5]) : 0).getTime() / 1000);
    }

    // dd/mm/yyyy. DANSK raekkefoelge - Notion foelger arbejdsområdets
    // lokalitet, og Andreas' er dansk. En amerikansk laesning ville goere
    // 01/10 til 10. januar i stedet for 1. oktober, og det er den slags,
    // ingen opdager foer et aar senere.
    const dk = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2}))?$/);
    if (dk) {
      return Math.floor(new Date(Number(dk[3]), Number(dk[2]) - 1, Number(dk[1]),
        dk[4] ? Number(dk[4]) : 0, dk[5] ? Number(dk[5]) : 0).getTime() / 1000);
    }

    const iso = Date.parse(s);
    return Number.isNaN(iso) ? null : Math.floor(iso / 1000);
  }

  /* ------------------------------------------------- sidens indhold */

  /**
   * Skiller titel, egenskaber og krop.
   *
   * Egenskabsblokken staar LIGE under titlen uden en tom linje imellem, og
   * slutter ved den foerste tomme linje. En linje som »URL: https://…« i
   * broedteksten kan derfor ikke forveksles med en egenskab - den staar
   * efter en tom linje.
   */
  function laesSide(tekst) {
    const linjer = String(tekst || '').replace(/\r\n?/g, '\n').split('\n');
    let i = 0;
    let titel = '';
    if (linjer[0] && linjer[0].startsWith('# ')) { titel = linjer[0].slice(2).trim(); i = 1; }
    if (linjer[i] !== undefined && !linjer[i].trim()) i++;

    const props = [];
    while (i < linjer.length && linjer[i].trim()) {
      const m = linjer[i].match(/^([^:\n]{1,80}): ?(.*)$/);
      if (!m) break;
      const noegle = m[1].trim();
      // En markdown-overskrift eller et punkt er ikke en egenskab.
      if (/^[#>\-*|]/.test(noegle) || !noegle) break;
      props.push({ key: noegle, value: m[2].trim() });
      i++;
    }
    while (i < linjer.length && !linjer[i].trim()) i++;
    return { titel, props, krop: linjer.slice(i).join('\n').trim() };
  }

  /** `Tags: hus, nilex` -> ['hus', 'nilex'] */
  function tolkTags(vaerdi) {
    return String(vaerdi || '').split(',').map((t) => t.trim()).filter(Boolean).slice(0, 20);
  }

  /**
   * Notions `<aside>` er en callout. Rendereren escaper HTML - med rette -
   * saa uden det her staar der literal `<aside>` i noten.
   */
  function asideTilCallout(md) {
    return String(md || '').replace(/<aside>\s*([\s\S]*?)\s*<\/aside>/g, (_, indhold) => {
      const linjer = indhold.trim().split('\n').map((l) => l.trim()).filter(Boolean);
      // Notion begynder ofte med et emoji, der er selve »ikonet«.
      let art = 'NOTE';
      if (linjer[0] && /^(⚠|❗|🚨)/.test(linjer[0])) art = 'WARNING';
      else if (linjer[0] && /^(💡|✨)/.test(linjer[0])) art = 'TIP';
      return `> [!${art}]\n${linjer.map((l) => `> ${l}`).join('\n')}`;
    });
  }

  /* --------------------------------------------------------- CSV */

  /** Lille CSV-laeser. Citerede felter, dobbelt-anfoerselstegn, linjeskift i felter. */
  function laesCsv(tekst) {
    const s = String(tekst || '').replace(/^﻿/, '').replace(/\r\n?/g, '\n');
    const raekker = [];
    let felt = '';
    let raekke = [];
    let iCitat = false;
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (iCitat) {
        if (c === '"') {
          if (s[i + 1] === '"') { felt += '"'; i++; } else iCitat = false;
        } else felt += c;
        continue;
      }
      if (c === '"') { iCitat = true; continue; }
      if (c === ',') { raekke.push(felt); felt = ''; continue; }
      if (c === '\n') { raekke.push(felt); raekker.push(raekke); raekke = []; felt = ''; continue; }
      felt += c;
    }
    if (felt || raekke.length) { raekke.push(felt); raekker.push(raekke); }
    return raekker.filter((r) => r.some((f) => f !== ''));
  }

  /* -------------------------------------------------- hele arkivet */

  /**
   * Bygger arkivets struktur ud af en liste af stier.
   *
   * @param {string[]} stier  alle filer i arkivet, med '/' som skilletegn
   * @returns {{sider, databaser, filer, springer}}
   */
  /**
   * Skrald fra det filsystem, arkivet blev pakket paa - ikke fra Notion.
   *
   * Pakker man eksporten om paa en Mac (fx fordi man har pakket den ud og
   * zippet mappen igen), foelger AppleDouble-filerne med: for hver
   * `Titel <hex>.md` ligger der en `._Titel <hex>.md` med samme navn og
   * **samme id**. Uden dette filter er den ikke bare stoej - den VINDER:
   * `sider` er en Map paa id'et, saa tvillingen overskriver den rigtige side,
   * og resultatet er et arkiv af TOMME noter. Maalt paa Andreas' egen zip:
   * 297 tomme noter og 13 tomme notesboeger, hvor de rigtige skulle have
   * vaeret.
   *
   * Windows' `Thumbs.db` og `desktop.ini` er samme slags: filsystemets
   * efterladenskaber, som aldrig var indhold.
   */
  function erFilsystemSkrald(kort) {
    const navn = kort.split('/').pop();
    return kort.startsWith('__MACOSX/') || kort.includes('/__MACOSX/')
      || navn.startsWith('._') || navn === '.DS_Store'
      || navn === 'Thumbs.db' || navn === 'desktop.ini';
  }

  function laesStruktur(stier) {
    const alle = stier.map(normSti).filter(Boolean);
    /*
     * Skraldet skal vaek FOER den faelles rod findes.
     *
     * `__MACOSX/` ligger ved siden af eksportmappen, ikke inde i den. Er den
     * med i beregningen, er der ingen faelles rod laengere, og saa forskydes
     * ALLE relative stier ét led - links, mapper og ejerskab. Maalt paa
     * Andreas' eksport: 217 genoprettede links i stedet for 241, uden at
     * noget fejlede. Det var kun synligt, fordi tallet blev sammenlignet med
     * den samme eksport uden skrald.
     */
    const rene = alle.filter((sti) => !erFilsystemSkrald(sti));
    const skrald = alle.length - rene.length;
    // Notion pakker alt i én rodmappe. Den skal vaek, ellers bliver hele
    // arkivet til én notesbog med ét barn.
    const rod = faellesRod(rene);

    const sider = new Map();      // id -> {sti, titel, id, foraelderSti}
    const databaser = new Map();  // id -> {sti, alleSti, titel, id, mappe}
    const filer = [];
    const springer = [];

    for (const sti of rene) {
      const kort = rod ? sti.slice(rod.length + 1) : sti;
      if (!kort) continue;
      const navn = kort.split('/').pop();
      const { titel, id, endelse, alle } = delNavn(navn);

      if (endelse === 'md') {
        if (!id) { springer.push({ sti: kort, hvorfor: 'no Notion id in the filename' }); continue; }
        sider.set(id, { sti, kort, titel, id, mappe: null });
        continue;
      }
      if (endelse === 'csv') {
        if (!id) { springer.push({ sti: kort, hvorfor: 'no Notion id in the filename' }); continue; }
        const d = databaser.get(id) || { id, titel, mappe: null };
        // `_all` er den AUTORITATIVE: den blotte CSV er den aktuelle visning,
        // filtreret og med faerre kolonner.
        if (alle) d.alleSti = sti; else d.sti = sti;
        d.titel = titel;
        databaser.set(id, d);
        continue;
      }
      filer.push({ sti, kort, navn });
    }

    /*
     * Hvilken mappe baerer en sides undersider og filer?
     *
     * IKKE `Titel <hex>/`, som man skulle tro: Notion navngiver mappen efter
     * TITLEN ALENE, uden id'et, og afkorter den til ~48 tegn. Maalt paa
     * Andreas' eksport: **0 af 97 mapper har et hex i navnet.**
     *
     * Gaettede man mappenavnet ud af filnavnet, ville hver databaseraekke
     * havne i den forkerte notesbog, og forsidens tabel ville ikke kunne
     * linke til sine egne raekker. Derfor UDLEDES det af de mapper, der
     * faktisk findes: for hver mappe ledes efter den side eller database,
     * der ligger ved siden af den, og hvis titel mappen er en forkortelse af.
     */
    const mapper = new Set();
    for (const sti of rene) {
      const kort = rod ? sti.slice(rod.length + 1) : sti;
      const dele = kort.split('/');
      for (let i = 1; i < dele.length; i++) mapper.add(dele.slice(0, i).join('/'));
    }
    const ejere = [...sider.values(), ...databaser.values()];
    for (const mappe of mapper) {
      const foraelder = mappe.split('/').slice(0, -1).join('/');
      const navn = mappe.split('/').pop();
      /*
       * Mappen kan hedde to ting. Notion skriver som regel »Titel <32 hex>«,
       * men i Andreas' egen eksport (97 mapper) gjorde den det i NUL af dem -
       * der er mappen titlen alene, afkortet til omkring 48 tegn. Vi tager
       * derfor id'et, naar det staar der, og ellers et praefiks-match paa
       * titlen i filnavnsform. Lighed duer ikke: titlen er baade renset for
       * tegn, filsystemet ikke tillader, og klippet af.
       */
      const medId = /^(.*) ([0-9a-f]{32})$/.exec(navn);
      let ramt = null;
      if (medId) ramt = ejere.find((e) => e.id === medId[2]);
      if (!ramt) {
        const bar = medId ? medId[1] : navn;
        ramt = ejere.find((e) => {
          const eKort = e.kort || (rod ? (e.alleSti || e.sti).slice(rod.length + 1) : (e.alleSti || e.sti));
          if (eKort.split('/').slice(0, -1).join('/') !== foraelder) return false;
          return filnavnsform(e.titel).startsWith(bar);
        });
      }
      if (ramt) ramt.mappe = mappe;
    }
    /*
     * TAEL det, du springer over, og sig det hoejt.
     *
     * Én linje frem for 297 - listen ville drukne alt andet - men tavshed er
     * ikke en mulighed: en note, der forsvandt uden en linje, opdages kun ved
     * at taelle i begge ender (Verdandes spec).
     */
    if (skrald) {
      springer.push({
        sti: `${skrald} files`,
        hvorfor: 'left over from the file system (._ resource forks, __MACOSX, .DS_Store) '
          + 'and not part of the export — they carry the same ids as the real pages',
      });
    }
    return { rod, sider, databaser, filer, springer, skrald };
  }

  /**
   * Titlen, som den ser ud som et MAPPENAVN.
   *
   * Notion erstatter de tegn, et filsystem ikke tillader. Uden den samme
   * rensning her matcher en titel med en skraastreg aldrig sin egen mappe.
   */
  function filnavnsform(titel) {
    return String(titel || '').replace(/[/\\:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim();
  }

  /** Den mappe, ALLE stier begynder med. Notion pakker eksporten i én. */
  function faellesRod(stier) {
    if (!stier.length) return '';
    const foerste = stier[0].split('/');
    if (foerste.length < 2) return '';
    const kandidat = foerste[0];
    return stier.every((s) => s.startsWith(`${kandidat}/`)) ? kandidat : '';
  }

  /**
   * Er denne database en LINKET VISNING?
   *
   * Notion eksporterer en linket database - en visning af en database, der
   * bor et andet sted - som `Untitled <hex>.csv` inde i den side, den vises
   * paa. Importeres den som en notesbog, staar det samme indhold to gange.
   *
   * Kendetegnet er baade navnet OG at den ligger inde i en sides mappe.
   */
  function erLinketVisning(db) {
    // Det RENE kendetegn er, at der ikke findes en `_all.csv`: Notion skriver
    // altid en for en aegte database, men en linket visning er kun en
    // visning - der er ingen »alle raekker« at eksportere.
    //
    // Maalt paa Andreas' eksport: 12 aegte databaser, alle med `_all`;
    // 7 linkede visninger, ingen med. Navnet »Untitled« og at ligge inde i en
    // side er samstemmende, men ikke i sig selv nok - »Opgaveliste for
    // Renovering« er en AEGTE database, der ligger inde i en side.
    if (db.alleSti) return false;
    return !db.titel || db.titel.toLowerCase() === 'untitled';
  }

  /**
   * Skriver Notions relative links om til Sagus egne.
   *
   * @param {function} slaaOp  (opløstSti) -> {slags:'note'|'fil', id} | null
   */
  function omskrivLinks(md, fraSti, slaaOp) {
    return String(md || '').replace(
      /(!?)\[([^\]\n]*)\]\(([^)\s]+)\)/g,
      (helt, udraab, tekst, url) => {
        if (/^(https?:|mailto:|#)/i.test(url)) return helt;
        const maal = slaaOp(opløs(fraSti, url));
        if (!maal) return helt;          // en doed henvisning bliver staaende
        if (maal.slags === 'note') return `${udraab}[${tekst || maal.titel || 'note'}](sagu-note:${maal.id})`;
        return `${udraab}[${tekst}](sagu:${maal.id})`;
      },
    );
  }

  return {
    delNavn, normSti, opløs, tolkDato, laesSide, tolkTags, asideTilCallout,
    laesCsv, laesStruktur, faellesRod, erLinketVisning, omskrivLinks, filnavnsform,
  };
}));

/* ---- shared/redigering.js ---- */
/*
 * Sagu - fra HTML tilbage til markdown (F30).
 *
 * `markdown.render()` gaar den ene vej. Det her modul gaar den anden, og det
 * er forudsaetningen for at kunne skrive i noten, mens den ser ud, som naar
 * man laeser den: et `contenteditable` giver HTML tilbage, og databasen skal
 * have markdown.
 *
 * ── Hvorfor den er REN (streng ind, streng ud) ────────────────────────────
 *
 * Den kunne have gaaet gennem browserens DOM - det er der, den skal bruges.
 * Men proeverne koerer i node, hvor der ingen DOM er, og den vigtigste proeve
 * er rundturen over Andreas' 9.233 rigtige afsnit:
 *
 *     tilMarkdown(render(md)) === md
 *
 * En DOM-drevet udgave kunne ikke koere den. To udgaver - én til browseren og
 * én til proeverne - ville drive fra hinanden. Altsaa: en lille HTML-laeser
 * her, og browseren giver bare sin `innerHTML` videre.
 *
 * ── Hvad den IKKE goer ────────────────────────────────────────────────────
 *
 * Den gaetter aldrig. Kan et element ikke oversaettes, foldes dets TEKST ud i
 * stedet for at blive tabt. Et ukendt tag maa koste sin formatering; det maa
 * aldrig koste ordene.
 */
(function (global) {
  'use strict';

  /*
   * Tags UDEN indhold. De kan aldrig faa boern, og et af dem paa stakken er
   * et element, der aldrig lukker igen.
   *
   * Her stod fire: `br`, `img`, `hr`, `wbr` - dem rendereren selv udsender.
   * Det raekker til vores egen HTML og slet ikke til UDKLIPSHOLDEREN. Baade
   * Chrome og Safari laegger `<meta charset='utf-8'>` foerst i `text/html`,
   * hver eneste gang der kopieres i en browser. Uden `meta` paa listen blev
   * den lagt paa stakken - og da `meta` OGSAA staar i SLUGES (dens indhold
   * skal vaek), blev alt det, man havde kopieret, kastet vaek sammen med den.
   *
   *   tilMarkdown("<meta charset='utf-8'>afsnit 1")  ->  ""
   *
   * Symptomet var, at ⌘V ikke gjorde noget som helst: »Jeg kan ikke markere
   * en tekst og lave command+c og command+v« (Andreas, 2026-09-07).
   *
   * Listen er derfor HTML's egne tomme elementer - ikke dem, vi lige kom i
   * tanke om. Det er den slags liste, der skal vaere fuldstaendig, fordi
   * manglen aldrig ligner sig selv: den ser ud som tabt tekst.
   */
  const TOM = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img',
    'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);

  /*
   * Tags, hvis INDHOLD skal vaek - ikke bare deres formatering.
   *
   * Reglen »et ukendt tag koster sin formatering, aldrig sine ord« er rigtig
   * for tekst. Men et `<style>`-blok fra et Word-indsaet er ikke ord: dets
   * indhold er CSS, og foldet ud ville et indsaet fra Word dumpe hundredvis
   * af linjer stilark ind i noten. Maalt 2026-09-05 med et rigtigt indsaet.
   */
  const SLUGES = new Set(['style', 'script', 'head', 'meta', 'title', 'link', 'noscript']);

  const ENTITETER = {
    amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'",
  };

  function afkod(s) {
    return String(s).replace(/&(#\d{1,6}|#x[0-9a-f]{1,5}|[a-z]+);/gi, (helt, navn) => {
      const n = navn.toLowerCase();
      if (n[0] === '#') {
        const kode = n[1] === 'x' ? parseInt(n.slice(2), 16) : parseInt(n.slice(1), 10);
        return Number.isFinite(kode) && kode > 0 && kode < 0x110000
          ? String.fromCodePoint(kode) : helt;
      }
      return Object.prototype.hasOwnProperty.call(ENTITETER, n) ? ENTITETER[n] : helt;
    });
  }

  /** Attributterne paa ét starttag. Vaerdier maa staa i ', " eller bart. */
  function attributter(raa) {
    const ud = {};
    const re = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
    let m = re.exec(raa);
    while (m) {
      ud[m[1].toLowerCase()] = afkod(m[2] !== undefined ? m[2]
        : (m[3] !== undefined ? m[3] : (m[4] !== undefined ? m[4] : '')));
      m = re.exec(raa);
    }
    return ud;
  }

  /**
   * HTML -> et traes af { tag, attr, boern } og { tekst }.
   *
   * Ubalancerede tags lukkes af sig selv ved enden. En note midt i at blive
   * skrevet er ikke velformet HTML, og et kast her ville vaere et tab af
   * tekst - ikke en fejlmeddelelse, nogen kan bruge.
   */
  function laes(html) {
    const rod = { tag: null, attr: {}, boern: [] };
    const stak = [rod];
    /*
     * Kolon SKAL med i tagnavnet. Word skriver `<o:p>`, `<w:sdt>`, `<m:oMath>`
     * med navnerum, og uden kolonet er `<o:p>` ikke et tag - saa slap
     * `</o:p>` igennem som synlig TEKST i noten. Maalt med et rigtigt
     * Word-indsaet 2026-09-05.
     */
    const re = /<!--[\s\S]*?-->|<\/([a-zA-Z][-a-zA-Z0-9:]*)\s*>|<([a-zA-Z][-a-zA-Z0-9:]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g;
    let sidst = 0;
    let m = re.exec(html);
    const tekstUd = (s) => {
      if (s) stak[stak.length - 1].boern.push({ tekst: afkod(s) });
    };
    while (m) {
      tekstUd(html.slice(sidst, m.index));
      sidst = m.index + m[0].length;
      if (m[1]) {
        const navn = m[1].toLowerCase();
        // Luk til og med det naermeste aabne tag af samme navn. Et
        // </em> uden et <em> er stoej og springes over.
        for (let i = stak.length - 1; i > 0; i -= 1) {
          if (stak[i].tag === navn) { stak.length = i; break; }
        }
      } else if (m[2]) {
        const navn = m[2].toLowerCase();
        const knude = { tag: navn, attr: attributter(m[3] || ''), boern: [] };
        stak[stak.length - 1].boern.push(knude);
        if (!TOM.has(navn) && !/\/\s*$/.test(m[3] || '')) stak.push(knude);
      }
      m = re.exec(html);
    }
    tekstUd(html.slice(sidst));
    return rod;
  }

  /* ------------------------------------------------------- oversaettelsen */

  const OVERSKRIFT = { h1: '#', h2: '##', h3: '###', h4: '####', h5: '#####', h6: '######' };

  /** Alle efterkommere med et bestemt tag/klasse - laeseren har ingen DOM. */
  function find(knude, passer, ud2) {
    const svar = ud2 || [];
    for (const b of knude.boern || []) {
      if (passer(b)) svar.push(b);
      find(b, passer, svar);
    }
    return svar;
  }

  /*
   * Klassen skal matches som et HELT token.
   *
   * `\b` matchede ogsaa midt i et bindestregs-navn: `callout-krop` opfyldte
   * `\bcallout\b`, saa kroppen blev laest som endnu en callout, og resultatet
   * blev `> [!NOTE]\n> > [!CALLOUT-KROP]`. Klasser er en LISTE af ord - de
   * skal slaas op som ord.
   */
  const klasser = (k) => String((k.attr || {}).class || '').split(/\s+/).filter(Boolean);
  const harKlasse = (k, navn) => klasser(k).includes(navn);

  /**
   * `<div class="tjekliste">` -> `- [ ] tekst`.
   *
   * Indrykningen staar som `margin-left:Npx` med 22 px pr. niveau - det er
   * rendererens eget tal, og `blokke()` laeser to mellemrum tilbage som ét
   * niveau. Tilstanden staar i `aria-checked`, ikke i tegnet inde i knappen:
   * det UAFKRYDSEDE flueben er en tom knap (RUNE-ERFARINGER, klip).
   */
  function tjeklisteUd(knude, opt) {
    return (knude.boern || []).filter((k) => harKlasse(k, 'tjek')).map((raekke) => {
      const boks = find(raekke, (k) => harKlasse(k, 'tjek-boks'))[0];
      const tekst = find(raekke, (k) => harKlasse(k, 'tjek-tekst'))[0];
      const tjekket = boks && (boks.attr || {})['aria-checked'] === 'true';
      const x = (boks && (boks.attr || {})['data-x']) || 'x';
      const raa = (raekke.attr || {})['data-md'];
      /*
       * Et tomt punkt kan staa som `- [ ]` uden mellemrum (`data-mellem=""`)
       * og skal skrives tilbage saadan - ellers er det »aendret«, og
       * dokumentet nægter at redigere noten. Faar punktet tekst, skal der
       * et mellemrum ind igen, ellers bliver det `- [ ]tekst`.
       */
      // Et tomt punkt baerer en <br>, saa markoeren har en linje at staa paa.
      // Den er ikke indhold: blev den til et linjeskift, fik punktet en tom
      // linje efter sig, og listen blev delt.
      const indhold = tekst ? ud(tekst, opt).replace(/\n+$/, '') : '';
      const maerket = (raekke.attr || {})['data-mellem'];
      const mellem = maerket === undefined ? ' ' : (maerket === '' && indhold ? ' ' : maerket);
      if (raa) return `${raa}[${tjekket ? x : ' '}]${mellem}${indhold}`;
      const m = /margin-left:\s*(\d+)px/.exec(String((raekke.attr || {}).style || ''));
      const dybde = m ? Math.round(Number(m[1]) / 22) : 0;
      return `${'  '.repeat(dybde)}- [${tjekket ? x : ' '}] ${indhold}`;
    }).join('\n');
  }

  /** `<div class="callout note">` -> `> [!NOTE]` og kroppen med `> ` foran. */
  function calloutUd(knude, opt) {
    const art = (klasser(knude).find((x) => x !== 'callout') || 'note').toUpperCase();
    const krop = find(knude, (k) => harKlasse(k, 'callout-krop'))[0];
    const linjer = krop ? ud(krop, opt).split('\n') : [''];
    return [`> [!${art}]`, ...linjer.map((l) => (l ? `> ${l}` : '>'))].join('\n');
  }

  /*
   * Elementer, der er en LINJE for sig - ikke noget midt i en linje.
   *
   * Trykker man Enter i et `contenteditable`, laver browseren et nyt
   * blok-element: Chrome deler `<p>`'et i to, Safari laegger et `<div>` efter.
   * Uden en adskillelse her blev `<p>a</p><p>b</p>` til »ab«, og to linjer,
   * man lige havde skrevet, stod samlet paa én, saa snart man forlod feltet
   * (meldt af Andreas 2026-09-05).
   *
   * `<br>` - altsaa Shift+Enter - er noget andet: ét linjeskift inde i samme
   * afsnit. Det er derfor ikke med her.
   */
  const BLOK_TAGS = new Set(['p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
    'blockquote', 'ul', 'ol', 'table', 'pre', 'section', 'article', 'figure']);

  function ud(knude, opt) {
    if (knude.tekst !== undefined) return knude.tekst;
    /*
     * To blok-soeskende skilles af en TOM linje - det er dét, markdown
     * bruger mellem afsnit. Naar blokken skrives tilbage og noten laeses
     * igen, bliver de to afsnit, praecis som man mente med sit Enter.
     *
     * Et tomt blok-element (`<p><br></p>` fra to tryk paa Enter) bidrager
     * ingenting: den tomme linje ligger allerede i adskillelsen.
     */
    const boern = () => {
      const dele = [];
      let sidsteVarBlok = false;
      for (const k of knude.boern) {
        const erBlok = !!k.tag && BLOK_TAGS.has(k.tag);
        const t = ud(k, opt);
        if (erBlok && !t.trim()) { sidsteVarBlok = true; continue; }
        if (dele.length && (erBlok || sidsteVarBlok)) dele.push('\n\n');
        dele.push(t);
        sidsteVarBlok = erBlok;
      }
      return dele.join('');
    };
    const a = knude.attr || {};

    if (SLUGES.has(knude.tag)) return '';

    switch (knude.tag) {
      case null: return boern();
      case 'br': return '\n';
      /*
       * `data-md` er rendererens spor: `_kursiv_` og `*kursiv*` bliver til det
       * samme tag, og uden sporet ville en note, man kun har klikket i, faa
       * sin tekst skrevet om. Vi gaetter ikke - vi laeser, hvad der stod.
       */
      case 'strong': case 'b': {
        const t = a['data-md'] === '_' ? '__' : '**';
        return `${t}${boern()}${t}`;
      }
      case 'em': case 'i': {
        const t = a['data-md'] === '_' ? '_' : '*';
        return `${t}${boern()}${t}`;
      }
      case 'del': case 's': return `~~${boern()}~~`;
      case 'u': return `__${boern()}__`;
      case 'code': return `\`${boern()}\``;
      case 'img': {
        /*
         * `data-md` er DEN oprindelige adresse. Uden den ville et
         * `sagu:`-billede komme tilbage som sin oversatte api-adresse, og
         * noten ville holde op med at pege paa sin egen vedhaeftning.
         */
        const kilde = a['data-md'] || a.src || '';
        return `![${a.alt || ''}](${kilde})`;
      }
      case 'a': {
        // `[[note]]`, der FANDT sin note, er et link med klassen - samme spor
        // som den doede, der er et <span> (v85).
        if (harKlasse(knude, 'notelink')) return `[[${boern()}]]`;
        const href = a['data-md'] || a.href || '';
        const tekst = boern();
        /*
         * `data-auto` betyder, at rendereren SELV fandt adressen i teksten -
         * saa skal den tilbage som en bar adresse. Uden sporet maatte vi
         * gaette ud fra, om teksten ligner adressen, og det gaettede forkert
         * 240 gange i Andreas' arkiv: `[megaphone.fm/x](https://megaphone.fm/x)`
         * er skrevet af et menneske og ser ud som et autolink.
         */
        if (a['data-auto'] === '1') return href;
        // `data-billede`: det VAR et billede - CSP'en naegtede bare at hente
        // det fra en fremmed vaert, saa rendereren viste et link i stedet.
        const bang = a['data-billede'] === '1' ? '!' : '';
        // `data-tom`: kilden havde ingen tekst - rendereren satte adressen ind,
        // saa linket kunne ses. Den tekst er ikke brugerens og skal ikke gemmes.
        return `${bang}[${a['data-tom'] === '1' ? '' : tekst}](${href})`;
      }
      /* ------------------------------------------------- blok-niveau */

      case 'ul': case 'ol': {
        /*
         * Punkterne er FLADE, ikke noestede.
         *
         * Rendereren bygger dybden med `<ul><ul><li>` - uden et `<li>`
         * imellem - og hvert `<li>` baerer sit EGET absolutte praefiks i
         * `data-md`: indrykning og punkttegn, som de stod i noten. Saa er der
         * ingen grund til at regne nogen dybde ud her; listen er en raekke
         * linjer, og hver linje ved selv, hvor den hoerer hjemme.
         *
         * Uden `data-md` (aeldre HTML, eller noget indsat udefra) regnes en
         * dybde ud af, hvor dybt `<ul>`'erne ligger.
         */
        const linjer = [];
        const gaa = (liste, dybde) => {
          let nr = Number((liste.attr || {}).start || 1);
          for (const barn of liste.boern || []) {
            if (barn.tag === 'ul' || barn.tag === 'ol') { gaa(barn, dybde + 1); continue; }
            if (barn.tag !== 'li') continue;
            const under = (barn.boern || []).filter((k) => k.tag === 'ul' || k.tag === 'ol');
            const egen = { ...barn, boern: (barn.boern || []).filter((k) => !under.includes(k)) };
            const tekst = ud(egen, opt);
            if (tekst !== '' || !under.length) {
              const inde = (barn.attr || {})['data-md']
                || `${'  '.repeat(dybde)}${liste.tag === 'ol' ? `${nr}. ` : '- '}`;
              linjer.push(inde + tekst);
              nr += 1;
            }
            for (const u of under) gaa(u, dybde + 1);
          }
        };
        gaa(knude, 0);
        return linjer.join('\n');
      }
      case 'li': return boern();

      case 'blockquote':
        // `> ` foran hver linje. En TOM linje faar kun `>` - et efterladt
        // mellemrum ville aendre kilden.
        return boern().split('\n').map((l) => (l ? `> ${l}` : '>')).join('\n');

      case 'span': {
        // `[[en anden note]]` bliver til en chip. Klassen er det eneste spor.
        if (harKlasse(knude, 'notelink')) return `[[${boern()}]]`;
        return boern();
      }

      case 'table': {
        /*
         * Skillelinjen baerer justeringen, og den staar i cellernes KLASSE:
         * `left` skrives uden tegn, som markdown goer det. `data-md` paa
         * tabellen er skillelinjen, som den STOD - `|---|` og `| --- |` og
         * `|:--:|` betyder det samme, men kun det ene stod der.
         */
        const raekker = find(knude, (k) => k.tag === 'tr');
        if (!raekker.length) return boern();
        const celler = (tr) => (tr.boern || []).filter((k) => k.tag === 'th' || k.tag === 'td');
        // Et roer i en celle skrives `\|` - ellers ville det blive en kant.
        const linje = (tr) => `| ${celler(tr).map((c) => ud(c, opt).trim().replace(/\n+/g, ' ')
          .replace(/(?<!\\)\|/g, '\\|')).join(' | ')} |`;
        const just = celler(raekker[0]).map((c) => {
          const kl = klasser(c);
          if (kl.includes('center')) return ':-:';
          if (kl.includes('right')) return '--:';
          return '---';
        });
        const skil = a['data-md'] || `|${just.join('|')}|`;
        return [linje(raekker[0]), skil, ...raekker.slice(1).map(linje)].join('\n');
      }
      case 'th': case 'td': return boern();

      case 'div': {
        if (harKlasse(knude, 'tjekliste')) return tjeklisteUd(knude, opt);
        if (harKlasse(knude, 'callout')) return calloutUd(knude, opt);
        return boern();
      }
      default: {
        const h = OVERSKRIFT[knude.tag];
        if (h) return `${h} ${boern()}`;
        // p og alt ukendt: teksten foldes ud. Et tag, vi ikke kender, maa
        // koste sin formatering - aldrig sine ord.
        return boern();
      }
    }
  }

  /** HTML fra én blok -> den markdown, blokken kom af. */
  function tilMarkdown(html, opt) {
    return ud(laes(String(html == null ? '' : html)), opt || {});
  }

  /**
   * Hele noten igen, af dokument-editorens blokke (v85).
   *
   * Editoren er ét `contenteditable`, men noten skrives aldrig om i ét hug:
   * en blok, man ikke har roert, giver sin OPRINDELIGE markdown tilbage,
   * tegn for tegn, og kun de roerte oversaettes (`tilMarkdown`). Det her er
   * limen imellem dem - og det er dén, der skal kunne proeves uden en DOM.
   *
   * Hver del er `{ md, gap, foerst, sidst }`:
   *   `md`      blokkens markdown (den gamle, eller den oversatte),
   *   `gap`     linjerne FOER blokken, som de stod - eller null for en ny
   *             blok eller en, der har faaet en ny nabo. null giver én tom
   *             linje, som markdown skiller afsnit med.
   *   `foerst`  blokken var den foerste i noten: saa staar `ramme.foran` foran.
   *   `sidst`   blokken var den sidste: saa kommer `ramme.bagved` efter.
   *
   * Returnerer `{ body, pladser }`, hvor `pladser[i] = { fra, til, gap }` er
   * de linjer, del i FIK - saa editoren kan skrive sine `data-blok` om uden
   * at gaette, og naeste sammensaetning giver det samme igen.
   */
  function sammensaet(dele, ramme) {
    const r = ramme || {};
    const linjer = [];
    const pladser = [];
    let sidsteVarSidst = false;
    for (const d of dele) {
      const md = String(d.md == null ? '' : d.md);
      let gap;
      if (!pladser.length) gap = d.foerst ? (r.foran || []) : [];
      else gap = Array.isArray(d.gap) ? d.gap : [''];
      linjer.push(...gap);
      const fra = linjer.length;
      linjer.push(...md.split('\n'));
      pladser.push({ fra, til: linjer.length - 1, gap });
      sidsteVarSidst = !!d.sidst;
    }
    if (!pladser.length) return { body: (r.tom != null ? r.tom : ''), pladser };
    if (sidsteVarSidst) linjer.push(...(r.bagved || []));
    return { body: linjer.join('\n'), pladser };
  }

  /**
   * Et indsaets tomme linjer FOER og EFTER teksten skaeres vaek.
   *
   * »Naar jeg paster tekst ind paa min windows maskine via ctrl+v, saa
   * bliver det sat ind paa en ny linje istedet for den samme linje jeg
   * staar paa ... det virker paa min mac« (Andreas, 2026-11-12).
   *
   * Windows' udklipsholder (CF_HTML) pakker ALT, der kopieres i Chrome og
   * Edge, ind i
   *
   *   <html>\r\n<body>\r\n<!--StartFragment-->tekst<!--EndFragment-->\r\n</body>\r\n</html>
   *
   * og linjeskiftene mellem indpakningens tags er tekst for oversaetteren:
   * `tilMarkdown` gav »\r\n\r\ntekst\r\n\r\n«, og saa landede teksten paa sin
   * egen linje. macOS har ingen indpakning - derfor saas fejlen kun paa pc.
   * Excel og Notepad giver desuden et afsluttende \r\n i den rene tekst.
   *
   * Vi skaerer IKKE efter StartFragment-markoererne: Chrome og Excel lader
   * fragmentets omgivende tags (`<ul>`, `<table>`) staa UDEN for dem, og saa
   * ville en liste eller tabel miste sin form.
   *
   * Kun HELE tomme linjer i kanterne ryger. Indrykningen paa foerste linje
   * og mellemrum sidst paa sidste linje bliver staaende - de kan vaere ment.
   */
  function rydKanter(s) {
    return String(s == null ? '' : s)
      .replace(/\r\n?/g, '\n')
      .replace(/^(?:[ \t ]*\n)+/, '')
      .replace(/(?:\n[ \t ]*)+$/, '');
  }

  /*
   * Tabel-editoren (v122): cellerne redigeres som celler, og kun de RAEKKER,
   * der er aendret, skrives om. De tre her er den rene del - de kan proeves
   * uden en DOM.
   */

  /** Én celle som markdown paa én linje: roer bliver `\|`, linjeskift mellemrum. */
  function tabelCelle(md) {
    return String(md == null ? '' : md).replace(/\s*\n+\s*/g, ' ').trim()
      .replace(/(?<!\\)\|/g, '\\|');
  }

  /** En hel raekke: `| a | b |`. */
  function tabelRaekke(celler) {
    return `| ${celler.map(tabelCelle).join(' | ')} |`;
  }

  /** Skillelinjen af justeringen - `left` uden tegn, som markdown goer det. */
  function tabelSkil(just) {
    return `| ${just.map((j) => (j === 'center' ? ':-:' : j === 'right' ? '--:' : '---')).join(' | ')} |`;
  }

  /** Antal kolonner i en raekke eller skillelinje. */
  function tabelKolonner(linje) {
    return String(linje || '').trim().replace(/^\|/, '').replace(/(^|[^\\])\|$/, '$1')
      .split(/(?<!\\)\|/).length;
  }

  const api = {
    tilMarkdown, laes, afkod, sammensaet, rydKanter, tabelCelle, tabelRaekke, tabelSkil, tabelKolonner,
  };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else global.saguRedigering = api;
}(typeof globalThis !== 'undefined' ? globalThis : this));

/* ---- shared/soeg.js ---- */
/*
 * Sagu - soegesyntaksen. ÉN parser, tre koersteder.
 *
 * Browseren tegner chips ud fra den ved hvert tastetryk (uden netvaerkskald),
 * serveren soeger med den, og wikiens offentlige soegning (F6) skal forstaa
 * praecis det samme. Ligger tolkningen to steder, driver de fra hinanden, og
 * feltet begynder at love noget, resultatet ikke holder.
 *
 * Syntaksen (docs/regler/wiki.md):
 *
 *   tag:drift          kun noter med maerket
 *   in:Hjorten         kun i den notesbog eller under den side
 *   updated:<30d       aendret inden for 30 dage   (ogsaa >, og d/w/m/y)
 *   has:code           indeholder en kodeblok      (ogsaa image, link, todo)
 *   "en hel frase"     ordene i den raekkefoelge
 *   -ord               uden det ord
 *
 * Alt andet er soegeord.
 */

(function (root, fabrik) {
  if (typeof module === 'object' && module.exports) module.exports = fabrik();
  else root.saguSoeg = fabrik();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const FILTRE = ['tag', 'in', 'updated', 'has', 'is'];
  const HAS = ['code', 'image', 'link', 'todo', 'table'];

  /**
   * `updated:<30d` -> {retning:'<', sekunder:2592000}
   *
   * Dage, uger, maaneder og aar - IKKE en dato. En dato i et soegefelt er en
   * datoparser mere at holde rigtig, og »inden for 30 dage« er det, folk
   * faktisk skriver.
   */
  function tolkAlder(raa) {
    const m = String(raa || '').match(/^([<>]?)(\d{1,4})([dwmy])$/i);
    if (!m) return null;
    const enhed = { d: 86400, w: 604800, m: 2592000, y: 31536000 }[m[3].toLowerCase()];
    return { retning: m[1] || '<', sekunder: Number(m[2]) * enhed };
  }

  /**
   * Deler linjen i filtre og soegeord.
   *
   * Et filter skal staa ved linjestart eller efter et mellemrum - ellers
   * ville `mailto:navn@eksempel.dk` blive til et `mailto`-filter, og en
   * URL med `https://` ville blive delt midt over.
   */
  function tolk(raa) {
    const ud = { termer: [], fraser: [], uden: [], tags: [], i: null, alder: null, has: [], raa: String(raa || '') };
    const s = ud.raa;
    let i = 0;

    while (i < s.length) {
      if (/\s/.test(s[i])) { i++; continue; }

      // "en hel frase"
      if (s[i] === '"') {
        const slut = s.indexOf('"', i + 1);
        const tekst = (slut < 0 ? s.slice(i + 1) : s.slice(i + 1, slut)).trim();
        if (tekst) ud.fraser.push(tekst);
        i = slut < 0 ? s.length : slut + 1;
        continue;
      }

      // Et ord frem til naeste mellemrum (men en citeret filterværdi maa
      // gerne indeholde mellemrum: in:"Min notesbog").
      let j = i;
      let ord = '';
      let iCitat = false;
      while (j < s.length && (iCitat || !/\s/.test(s[j]))) {
        if (s[j] === '"') { iCitat = !iCitat; j++; continue; }
        ord += s[j];
        j++;
      }
      i = j;
      if (!ord) continue;

      const f = ord.match(/^(\w+):(.*)$/);
      if (f && FILTRE.includes(f[1].toLowerCase()) && f[2]) {
        const navn = f[1].toLowerCase();
        const vaerdi = f[2];
        if (navn === 'tag') ud.tags.push(vaerdi.toLowerCase());
        else if (navn === 'in') ud.i = vaerdi;
        else if (navn === 'updated') { const a = tolkAlder(vaerdi); if (a) ud.alder = a; else ud.termer.push(ord); }
        else if (navn === 'has' || navn === 'is') {
          if (HAS.includes(vaerdi.toLowerCase())) ud.has.push(vaerdi.toLowerCase());
          else ud.termer.push(ord);
        }
        continue;
      }

      // -ord: uden. Et enligt bindestreg-tegn er ikke et filter.
      if (ord[0] === '-' && ord.length > 1) { ud.uden.push(ord.slice(1)); continue; }

      ud.termer.push(ord);
    }

    // Det, der skal SOEGES efter - uden filtrene. Fodrer man soegningen med
    // den raa linje, doer resultatet i det oejeblik brugeren skriver en
    // markoer (RUNE-ERFARINGER, doda v30).
    ud.tekst = ud.termer.concat(ud.fraser).join(' ').trim();
    ud.harFiltre = !!(ud.tags.length || ud.i || ud.alder || ud.has.length || ud.uden.length);
    return ud;
  }

  /**
   * Danske tegn, som FTS5's `remove_diacritics 2` IKKE folder.
   *
   * Skal matche `foldDansk` i server.js - se DESIGN.md, maaling 2. Her bruges
   * den til LIKE-faldet tilbage, saa »gron« ogsaa finder »grøn« dér.
   */
  function fold(s) {
    return String(s || '').toLowerCase()
      .replace(/ø/g, 'o').replace(/æ/g, 'a').replace(/å/g, 'a');
  }

  /** En kort, laesbar gengivelse af filtrene - til chips under feltet. */
  function beskriv(t) {
    const ud = [];
    for (const x of t.tags) ud.push(`#${x}`);
    if (t.i) ud.push(`in ${t.i}`);
    if (t.alder) {
      const dage = Math.round(t.alder.sekunder / 86400);
      ud.push(t.alder.retning === '<' ? `changed in the last ${dage} days` : `older than ${dage} days`);
    }
    for (const h of t.has) ud.push(`has ${h}`);
    for (const u of t.uden) ud.push(`without "${u}"`);
    return ud;
  }

  return { tolk, tolkAlder, fold, beskriv, FILTRE, HAS };
}));

/* ---- p10_deling.js ---- */
'use strict';
/*
 * Sagu - deling mellem konti (F11).
 *
 * ── Hvor beslutningen tages ───────────────────────────────────────────────
 *
 * Ruden hoerer paa noteskaermen, ved siden af udgivelsen, fordi de to er den
 * samme slags valg med to forskellige raekkevidder: »kollegaerne paa nettet«
 * og »Bo, med sin egen konto«. Listen over det, ANDRE har delt med mig, staar
 * for sig - den er ikke mit arkiv, og den skal ikke blandes ind i det.
 *
 * ── Det, ruden skal sige HOEJT ────────────────────────────────────────────
 *
 * At dele er at give noget fra sig, saa der maa ikke vaere tvivl om hvad. Tre
 * ting staar derfor skrevet i selve ruden og ikke kun i koden:
 *
 *   - at undersiderne foelger med,
 *   - at `write` betyder »skriv i den«, ikke »bestem over den«,
 *   - og at »giv videre« flytter ejerskabet, ikke bare adgangen.
 *
 * En rude, der bare siger »Share«, faar folk til at gaette - og et gaet om
 * hvem der kan se hvad er den slags fejl, man opdager for sent.
 */

/**
 * Maa jeg rette i den her note?
 *
 * ÉT sted, brugt af de tre steder en redigering kan BEGYNDE: titelfeltet,
 * det at aabne en blok, og tjekbokse. Spredt ud ville den ene blive glemt -
 * og en flade, der lader dig skrive og foerst afviser ved gemningen, ligner
 * en fejl i appen, ikke en spaerring (RUNE-ERFARINGER, tovo v8).
 *
 * Serveren afviser uanset hvad; det her er, for at man ikke skal proeve.
 */
function maaRette(n) {
  return !n || n.mine !== false || n.level === 'write';
}

/**
 * Knappen i notens vaerktoejsraekke. Kun paa MINE noter - kun ejeren deler.
 *
 * Og kun paa en server, hvor der ER nogen at dele med. Paa en énbrugerserver
 * aabnede knappen en rude, hvor den eneste mulige modtager var én selv - den
 * lovede noget, appen ikke kunne holde (Andreas, 2026-08-21).
 *
 * Er noten ALLEREDE delt, bliver knappen staaende, uanset hvad. Ellers ville
 * en deling, man har lavet, blive usynlig i samme oejeblik den anden konto
 * slettes - og saa kunne den hverken ses eller trakkes tilbage.
 */
function delKnapHtml(n) {
  if (!n || n.mine === false) return '';
  const paa = !!n.sharedWith;
  if (!paa && !state.flereBrugere) return '';
  return `<button class="iconbtn${paa ? ' paa' : ''}" id="delBtn"
    aria-pressed="${paa ? 'true' : 'false'}"
    title="${paa ? 'Shared with other accounts' : 'Share with another account'}">${icon('shared', 16)}</button>`;
}

/**
 * Baandet over en note, der ikke er min.
 *
 * En redigeringsflade, der ser ud som ens egen og saa afviser gemningen, er
 * vaerre end en, der siger det paa forhaand (RUNE-ERFARINGER, tovo v8: en
 * spaerring, man foerst moeder NAAR man har skrevet, ligner en fejl i appen).
 */
function delingsBaandHtml(n) {
  if (!n || n.mine !== false) return '';
  const skriv = n.level === 'write';
  return `<div class="delt-baand${skriv ? ' kan-skrive' : ''}">
    ${icon('shared', 16)}
    <div>
      <strong>${esc(pentBruger(n.owner) || 'Someone')} shared this page with you.</strong>
      <div class="meta saetning">${skriv
    ? 'You can edit it and add subpages. Deleting, publishing and sharing it on stay with '
      + `${esc(pentBruger(n.owner) || 'the owner')}.`
    : 'You can read it. Nothing you type here would be saved.'}</div>
    </div>
  </div>`;
}

/* ------------------------------------------------------------------ ruden */

async function visDelPanel() {
  const n = editor.note;
  if (!n || n.mine === false) return;
  const gammel = document.getElementById('delPanel');
  if (gammel) { gammel.remove(); return; }

  const host = document.createElement('div');
  host.className = 'modal';
  host.id = 'delPanel';
  host.innerHTML = `<div class="modal-kort">
      <div class="modal-top">
        <h2>Share “${esc(n.title || 'Untitled')}”</h2>
        <button class="iconbtn" id="delLuk" aria-label="Close">${icon('luk', 16)}</button>
      </div>
      <div class="modal-krop" id="delKrop"><p class="meta saetning">Loading…</p></div>
    </div>`;
  document.body.appendChild(host);

  const luk = () => { host.remove(); document.removeEventListener('keydown', paaTast); };
  const paaTast = (e) => { if (e.key === 'Escape') { e.preventDefault(); luk(); } };
  document.addEventListener('keydown', paaTast);
  host.querySelector('#delLuk').addEventListener('click', luk);
  host.addEventListener('click', (e) => { if (e.target === host) luk(); });

  const krop = host.querySelector('#delKrop');
  let adgang = null;
  let folk = [];
  try {
    adgang = (await api('GET', `/api/v1/notes/${n.id}/access`));
    folk = (await api('GET', '/api/v1/people')).people;
  } catch (ex) {
    krop.innerHTML = `<p class="meta saetning">${esc(ex.message)}</p>`;
    return;
  }

  function tegn() {
    krop.innerHTML = delKropHtml(adgang, folk);
    bind();
    // Knappen skal foelge med med det samme - ellers ser man ikke, at noget
    // skete, foer siden tegnes forfra.
    n.sharedWith = adgang.people.length;
    const knap = document.getElementById('delBtn');
    if (knap) {
      knap.classList.toggle('paa', !!adgang.people.length);
      knap.setAttribute('aria-pressed', adgang.people.length ? 'true' : 'false');
    }
  }

  function fejl(besked) {
    const el = krop.querySelector('#delFejl');
    if (el) { el.textContent = besked; el.hidden = false; }
  }

  function bind() {
    const q = (id) => krop.querySelector(`#${id}`);

    const giv = q('delGiv');
    if (giv) {
      giv.addEventListener('click', async () => {
        const navn = q('delHvem').value;
        if (!navn) { fejl('Pick who it is for.'); return; }
        giv.disabled = true;
        try {
          await api('POST', `/api/v1/notes/${n.id}/access`, {
            username: navn,
            level: q('delNiveau').value,
            tree: q('delTrae').checked,
          });
          adgang = await api('GET', `/api/v1/notes/${n.id}/access`);
          toast(`Shared with ${pentBruger(navn)}.`);
          tegn();
        } catch (ex) { fejl(ex.message); giv.disabled = false; }
      });
    }

    krop.querySelectorAll('[data-fjern]').forEach((el) => {
      el.addEventListener('click', async () => {
        try {
          await api('DELETE', `/api/v1/notes/${n.id}/access/${el.dataset.fjern}`);
          adgang = await api('GET', `/api/v1/notes/${n.id}/access`);
          toast('Access removed. It stops working right away.');
          tegn();
        } catch (ex) { fejl(ex.message); }
      });
    });

    const over = q('delOverdrag');
    if (over) {
      over.addEventListener('click', async () => {
        const navn = q('delNyEjer').value;
        if (!navn) { fejl('Pick who should have it.'); return; }
        /*
         * Ejerskifte er den ene handling her, der ikke kan fortrydes fra MIN
         * side bagefter - den nye ejer kan tage min adgang. Derfor et
         * spoergsmaal, og et der siger hvad der sker.
         */
        if (!confirm(`Hand “${n.title || 'Untitled'}” and everything under it to ${navn}?\n\n`
          + 'They become the owner. You keep write access until they remove it.')) return;
        over.disabled = true;
        try {
          const d = await api('POST', `/api/v1/notes/${n.id}/owner`, { username: navn });
          toast(`${pentBruger(d.newOwner.username)} owns it now — ${d.antal} page${d.antal === 1 ? '' : 's'}.`);
          luk();
          await hentTrae();
          tegnTrae();
          await aabnNote(n.id);
        } catch (ex) { fejl(ex.message); over.disabled = false; }
      });
    }
  }

  tegn();
}

function delKropHtml(adgang, folk) {
  const brugt = new Set(adgang.people.map((p) => p.username));
  const ledige = folk.filter((p) => !brugt.has(p.username));
  return `
    <p class="delFejl gate-error" id="delFejl" hidden></p>

    ${adgang.people.length ? `<div class="tablewrap"><table class="data">
      <thead><tr><th>Account</th><th>Can</th><th></th></tr></thead>
      <tbody>${adgang.people.map((p) => `<tr>
        <td>${esc(pentBruger(p.username))}</td>
        <td>${p.level === 'write' ? 'Read and write' : 'Read'}${p.tree ? '' : ' — this page only'}</td>
        <td style="text-align:right"><button class="btn ghost danger"
          data-fjern="${esc(p.userId)}">Remove</button></td>
      </tr>`).join('')}</tbody></table></div>`
    : '<p class="meta saetning">Nobody else can see this page yet.</p>'}

    ${ledige.length ? `
      <div class="btnrow" style="margin-top:14px">
        <select class="input" id="delHvem" style="max-width:180px">
          ${ledige.map((p) => `<option value="${esc(p.username)}">${esc(pentBruger(p.username))}</option>`).join('')}
        </select>
        <select class="input" id="delNiveau" style="max-width:160px">
          <option value="read">Can read</option>
          <option value="write">Can write</option>
        </select>
        <button class="btn" id="delGiv">Share</button>
      </div>
      <label class="switch"><input type="checkbox" id="delTrae" checked>
        <span>Include the subpages — pages added later come along too</span></label>
      <p class="meta saetning"><strong>Can write</strong> means they can edit the text and add
      subpages. Deleting, publishing on the web, sharing it on and handing it over stay
      with you — those are not things someone should be able to do to your archive by
      accident.</p>`
    : `<p class="meta saetning">${folk.length
      ? 'Everyone with an account already has access.'
      : 'There are no other accounts yet. An administrator can open sign-up in Settings.'}</p>`}

    ${folk.length ? `
      <h3 style="margin-top:22px">Hand it over</h3>
      <p class="meta saetning">Gives this page <em>and everything under it</em> to someone
      else. It leaves your notebooks and lands in theirs; you keep write access until they
      remove it.</p>
      <div class="btnrow">
        <select class="input" id="delNyEjer" style="max-width:180px">
          ${folk.map((p) => `<option value="${esc(p.username)}">${esc(pentBruger(p.username))}</option>`).join('')}
        </select>
        <button class="btn ghost danger" id="delOverdrag">Hand over</button>
      </div>` : ''}`;
}

/* ------------------------------------------------------- delt med mig */

async function sideDelt() {
  let noter = [];
  try { noter = (await api('GET', '/api/v1/shared')).notes; } catch (ex) {
    return `<div class="card"><p class="lead">${esc(ex.message)}</p></div>`;
  }
  if (!noter.length) {
    return `<div class="card empty">
      <h2>Nothing yet</h2>
      <p class="meta saetning">When somebody with an account here shares a page with you,
      it shows up in this list — with the pages under it.</p>
    </div>`;
  }
  return `<div class="card">
    <div class="tablewrap"><table class="data">
      <thead><tr><th>Page</th><th>From</th><th>You can</th><th class="num">Changed</th></tr></thead>
      <tbody>${noter.map((n) => `<tr>
        <td><button class="linkbtn" data-aabn="${esc(n.id)}">${n.icon ? `${esc(n.icon)} ` : ''}${
  esc(n.title || 'Untitled')}</button></td>
        <td>${esc(pentBruger(n.owner))}</td>
        <td>${n.level === 'write' ? 'read and write' : 'read'}</td>
        <td class="num">${esc(visTid(n.updatedAt))}</td>
      </tr>`).join('')}</tbody></table></div>
    <p class="meta saetning">Only the top of each shared tree is listed — the pages under it
    open from there, the same way your own do.</p>
  </div>`;
}

function bindDelt() {
  document.querySelectorAll('[data-aabn]').forEach((el) => {
    el.addEventListener('click', () => aabnNote(el.dataset.aabn));
  });
}

/* ---- p11_github.js ---- */
'use strict';
/*
 * Sagu - GitHub i noter (F12).
 *
 * ── To ting, og de er ikke ens ────────────────────────────────────────────
 *
 * En **fil** er noget, man skriver en note OM: den skal stå stille. Adressen
 * fryses til en commit-sha ved indsættelsen, og der er en opdatér-knap, hvis
 * man vil have det nye. Ellers ville noten forklare en kode, der ikke findes
 * mere, uden at noget fejlede.
 *
 * En **sag** eller en **PR** er det modsatte: den skal netop vise, hvordan
 * det står NU. En note, der siger »afventer #42«, skal kunne fortælle, at
 * #42 blev lukket i mandags.
 *
 * ── Hvorfor der er en pladsholder ─────────────────────────────────────────
 *
 * Rendereren kender ikke GitHub — den ved kun, at afsnittet er én bar adresse
 * (`bartLink`-krogen). Kortet tegnes derfor som en tom ramme, og indholdet
 * hentes bagefter. Det er med vilje: **optegningen må aldrig vente på et
 * netværkskald**, og en note med fem indlejringer skal tegne lige så hurtigt
 * som en uden (samme regel som doda-broen, DESIGN.md §16).
 */

/**
 * Rendererens krog. Ren HTML, ingen hentning - den sker bagefter.
 *
 * Svarer null, når linjen ikke er en GitHub-adresse, vi kan vise noget om.
 * Så bliver den et helt almindeligt afsnit med et link, præcis som før.
 */
function ghKrog(url, blok) {
  const info = saguGithub.linjeAdresse(url);
  if (!info) return null;
  const mrk = blok ? ` data-blok="${blok.fra}" data-til="${blok.til}"` : '';
  return `<div class="gh-kort gh-venter" data-gh="${esc(url)}"${mrk}>
      <div class="gh-hoved">
        <span class="gh-mark">${icon('github', 15)}</span>
        <span class="gh-navn">${esc(saguGithub.navn(info))}</span>
      </div>
      <div class="gh-krop"><p class="meta saetning">Loading from GitHub…</p></div>
    </div>`;
}

/**
 * Fylder de tomme rammer. Kaldes EFTER optegningen.
 *
 * Én ad gangen med vilje: fem parallelle kald til GitHub ville ramme
 * kvotegrænsen hurtigere, og der er ingen, der kan læse fem kodeblokke på én
 * gang alligevel.
 */
async function fyldGhIndlejringer(host) {
  const rammer = [...(host || document).querySelectorAll('.gh-kort.gh-venter')];
  for (const ramme of rammer) {
    ramme.classList.remove('gh-venter');
    await fyldEn(ramme);
  }
}

async function fyldEn(ramme) {
  const url = ramme.dataset.gh;
  const krop = ramme.querySelector('.gh-krop');
  try {
    const d = await api('GET', `/api/v1/github?url=${encodeURIComponent(url)}`);
    ramme.innerHTML = ghKortHtml(d.embed, url, d.warning);
    bindGhKort(ramme);
  } catch (ex) {
    /*
     * En fejl må ikke tage linket med sig.
     *
     * Man skal kunne komme til adressen ALLIGEVEL - det var trods alt den,
     * der stod der. Et kort, der bliver til en fejlbesked og ikke andet,
     * har taget noget fra noten.
     */
    krop.innerHTML = `<p class="gh-fejl">${esc(ex.message)}</p>
      <p class="meta saetning"><a href="${attrEsc(url)}" target="_blank" rel="noopener noreferrer">Open on GitHub</a></p>`;
    ramme.classList.add('gh-daarlig');
  }
}

const attrEsc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g,
  (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/* ------------------------------------------------------------- kortene */

function ghKortHtml(e, url, advarsel) {
  return e.slags === 'fil' ? ghFilHtml(e, url, advarsel) : ghSagHtml(e, url, advarsel);
}

function ghFilHtml(e, url, advarsel) {
  const linjer = e.tekst.split('\n');
  /*
   * Chippen skal sige SANDHEDEN om, hvad man kigger paa.
   *
   * En note skrevet gennem API'et eller MCP'en er aldrig kommet forbi
   * editoren, saa dens adresse kan stadig pege paa en gren. Foer stod der en
   * chip med »frozen at this commit« og et grennavn i - altsaa en paastand om
   * det stik modsatte af det, der var tilfaeldet. Nu staar der, hvad der ER,
   * og knappen tilbyder det, der mangler.
   */
  const frossen = saguGithub.ER_SHA.test(String(e.sha || ''));
  return `<div class="gh-hoved">
      <span class="gh-mark">${icon('github', 15)}</span>
      <a class="gh-navn" href="${attrEsc(e.url)}" target="_blank" rel="noopener noreferrer"
        >${esc(e.ejer)}/${esc(e.repo)} · ${esc(e.sti)}</a>
      <span class="gh-sha${frossen ? '' : ' gh-levende'}"
        title="${frossen ? 'Frozen at this commit' : 'Still points at a branch — it can change under you'}"
        >${frossen ? esc(e.sha.slice(0, 7)) : esc(e.sha)}</span>
      <span class="gh-tools">
        <button class="iconbtn" data-gh-kopi title="Copy the code">${icon('copy', 15)}</button>
        <button class="iconbtn" data-gh-frisk
          title="${frossen ? 'Fetch the newest version' : 'Freeze it at the commit it points to now'}"
          >${icon(frossen ? 'opfrisk' : 'laas', 15)}</button>
      </span>
    </div>
    ${advarsel ? `<p class="gh-fejl">${esc(advarsel)} Showing what was cached.</p>` : ''}
    <div class="gh-kode"><table><tbody>${linjer.map((l, i) => `<tr>
      <td class="gh-nr">${e.foersteLinje + i}</td><td class="gh-l">${esc(l) || '&nbsp;'}</td>
    </tr>`).join('')}</tbody></table></div>
    <div class="gh-fod meta">
      ${e.linjer} of ${e.ialt} line${e.ialt === 1 ? '' : 's'}${e.afkortet
        ? ` — <button class="linkbtn" data-gh-alle>Show all ${e.valgt || e.ialt} lines</button>` : ''}
    </div>`;
}

function ghSagHtml(e, url, advarsel) {
  const TILSTAND = {
    open: ['Open', 'gh-open'],
    closed: ['Closed', 'gh-closed'],
    merged: ['Merged', 'gh-merged'],
  };
  const [ord, klasse] = TILSTAND[e.tilstand] || TILSTAND.open;
  return `<div class="gh-hoved">
      <span class="gh-mark">${icon('github', 15)}</span>
      <a class="gh-navn" href="${attrEsc(e.url)}" target="_blank" rel="noopener noreferrer"
        >${esc(e.titel || 'Untitled')}</a>
      <span class="gh-status ${klasse}">${e.udkast && e.tilstand === 'open' ? 'Draft' : ord}</span>
    </div>
    ${advarsel ? `<p class="gh-fejl">${esc(advarsel)} Showing what was cached.</p>` : ''}
    <div class="gh-fod meta">
      ${esc(e.ejer)}/${esc(e.repo)}#${e.nummer}${e.forfatter ? ` · ${esc(e.forfatter)}` : ''}${
  e.kommentarer ? ` · ${e.kommentarer} comment${e.kommentarer === 1 ? '' : 's'}` : ''}
      ${e.maerker.length ? e.maerker.map((m) => `<span class="gh-maerke">${esc(m)}</span>`).join('') : ''}
    </div>`;
}

function bindGhKort(ramme) {
  /*
   * Et klik i kortet maa ikke aabne redigeringsfeltet.
   *
   * Kroppen har ÉN delegeret klik-handler, der aabner den raa blok - det er
   * dét, den hybride editor er. Uden den her linje gjorde et tryk paa
   * »kopiér« begge dele: koden blev kopieret, OG teksten blev til et
   * tekstfelt, saa kortet forsvandt under fingeren. Samme vagt som
   * tjekboksene har (`bindTjek`).
   */
  ramme.addEventListener('click', (e) => {
    if (e.target.closest('button, a')) e.stopPropagation();
  });

  /*
   * »Show all« (v135): noten viser 400 linjer, saa den er let at aabne. Resten
   * ligger allerede i serverens cache - det koster intet kald til GitHub.
   * Foldes ud paa stedet og bliver ved at vaere det, til noten tegnes igen.
   */
  const alle = ramme.querySelector('[data-gh-alle]');
  if (alle) {
    alle.addEventListener('click', async () => {
      alle.disabled = true;
      try {
        const d = await api('GET', `/api/v1/github?url=${encodeURIComponent(ramme.dataset.gh)}&all=1`);
        ramme.innerHTML = ghKortHtml(d.embed, ramme.dataset.gh, d.warning);
        bindGhKort(ramme);
      } catch (ex) { alle.disabled = false; toast(ex.message); }
    });
  }

  const kopi = ramme.querySelector('[data-gh-kopi]');
  if (kopi) {
    kopi.addEventListener('click', async () => {
      const tekst = [...ramme.querySelectorAll('.gh-l')].map((td) => td.textContent).join('\n');
      try {
        await navigator.clipboard.writeText(tekst);
        toast('Code copied.');
      } catch { toast('The browser would not let me copy.'); }
    });
  }

  const frisk = ramme.querySelector('[data-gh-frisk]');
  if (frisk) {
    frisk.addEventListener('click', async () => {
      /*
       * »Opdatér« er et VALG, og det skriver i noten.
       *
       * Den nye sha skal stå i teksten - ellers ville kortet vise noget
       * andet end den adresse, der er skrevet ned, og næste optegning ville
       * falde tilbage til den gamle. Markdown er sandheden.
       */
      const gammel = ramme.dataset.gh;
      const info = saguGithub.linjeAdresse(gammel);
      if (!info || !maaRette(editor.note)) { toast('Only the owner can update this.'); return; }
      frisk.disabled = true;
      try {
        // Peger den stadig paa en gren, er handlingen »frys den« - og saa er
        // det GRENEN, der skal slaas op, ikke HEAD.
        if (!info.frossen) {
          const d0 = await api('POST', '/api/v1/github/freeze', { url: gammel });
          editor.note.body = editor.note.body.split('\n')
            .map((l) => (l.trim() === gammel ? d0.url : l)).join('\n');
          markerBeskidt();
          await gemNu();
          tegnKrop();
          toast('Frozen at the current commit.');
          return;
        }
        /*
         * `HEAD` er repoets EGEN standardgren, hvad den saa end hedder.
         *
         * Adressen i noten er frossen, saa grennavnet staar der ikke laengere.
         * At gaette paa `main` ville fejle paa alt aeldre, og at gemme
         * grennavnet ved siden af ville vaere en tabel, der kan komme i
         * utakt med teksten.
         */
        const d = await api('POST', '/api/v1/github/freeze', { url: saguGithub.medRef(info, 'HEAD') });
        if (d.url === gammel) { toast('Already the newest version.'); frisk.disabled = false; return; }
        editor.note.body = editor.note.body.split('\n')
          .map((l) => (l.trim() === gammel ? d.url : l)).join('\n');
        markerBeskidt();
        await gemNu();
        tegnKrop();
      } catch (ex) { toast(ex.message); frisk.disabled = false; }
    });
  }
}

/* --------------------------------------------------------- indsættelse */

/**
 * Fryser de GitHub-adresser, der lige er skrevet ind.
 *
 * Kaldes når en blok lukkes — ét sted, så det virker uanset om linjen blev
 * skrevet, indsat eller sat ind med genvejen. Adressen skrives om i noten,
 * så **teksten** bærer sha'en; ingen tabel ved siden af, og indlejringen
 * overlever både en eksport og en note kopieret over i en anden app.
 *
 * Fejler opslaget, sker der INGENTING. Linjen bliver stående som den er, og
 * kortet viser fejlen bagefter — en gemning må ikke kunne mislykkes, fordi
 * GitHub har en dårlig dag.
 */
async function frysGhAdresser() {
  const n = editor.note;
  if (!n || !maaRette(n)) return false;
  const linjer = n.body.split('\n');
  let aendret = false;

  for (let i = 0; i < linjer.length; i++) {
    const raa = linjer[i].trim();
    const info = saguGithub.linjeAdresse(raa);
    // Kun filer på en GREN. En sag skal netop ikke fryses, og en fil, der
    // allerede har sin sha, er der ikke noget at gøre ved.
    if (!info || info.slags !== 'fil' || info.frossen) continue;
    try {
      const d = await api('POST', '/api/v1/github/freeze', { url: raa });
      if (d.frozen && d.url !== raa) { linjer[i] = d.url; aendret = true; }
    } catch { /* linjen bliver staaende - kortet siger hvorfor */ }
  }

  if (!aendret) return false;
  n.body = linjer.join('\n');
  markerBeskidt();
  await gemNu();
  return true;
}

/* ------------------------------------------------ GitHub-overblikket (§76) */

/*
 * Kortet i Settings → GitHub: hvor tit, resuméer, sproget, »Sync now« og
 * en regel pr. repo. Mens et job koerer, spoerges der hvert 3. sekund - jobbet
 * bor paa serveren og overlever, at siden lukkes (RUNE-ERFARINGER §6c).
 */
let ghSynkPoll = null;
/* Om listen over repoer er foldet ud. Kortet tegnes forfra, naar en koersel
   slutter, og et <details> starter lukket - uden den her lukkede listen sig
   under fingrene paa én, mens man rullede i den (Andreas, 2026-12-18). */
let ghReposAaben = false;

const GH_MODE_TEKST = {
  auto: 'Auto', scripts: 'One note per script', repo: 'Repository only', skip: 'Skip',
};

function ghTid(s) {
  if (!s) return '—';
  return new Date(s * 1000).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

function ghResultatTekst(r) {
  if (!r) return 'Not run yet.';
  const dele = [`${r.repoer} repositories`, `${r.oprettet} new`, `${r.opdateret} updated`];
  if (r.arkiveret) dele.push(`${r.arkiveret} archived`);
  if (r.resumeer) dele.push(`${r.resumeer} summaries written`);
  if (r.venter) dele.push(`${r.venter} summaries left for the next run`);
  dele.push(`${r.kald} GitHub requests`);
  let t = `${ghTid(r.at)}: ${dele.join(' · ')}.`;
  if (!r.ok) t += ` Stopped: ${r.error}`;
  if (r.aiError) {
    const ai = { bad_key: 'the AI key was rejected', rate: 'the AI provider said »too many requests«',
      not_connected: 'no AI is connected', unreachable: 'the AI provider could not be reached' };
    t += ` Summaries: ${ai[r.aiError] || `the AI answered ${r.aiError}`}.`;
  }
  return t;
}

function ghStatusTekst(s) {
  return (s.running && s.progress
    ? `Syncing — ${s.progress.step === 'notes' ? 'writing pages' : 'reading repositories'} ${s.progress.done} of ${s.progress.total}…`
    : esc(ghResultatTekst(s.result))) + (!s.running && s.next ? ` Next run: ${esc(ghTid(s.next))}.` : '');
}

/*
 * Mens et job koerer, roeres KUN statuslinjen. At tegne hele kortet hvert 3.
 * sekund lukkede repo-listen og kunne smide et valg i en regel-menu vaek midt
 * i et klik. Kortet tegnes forfra én gang, naar jobbet er faerdigt.
 */
function ghPollSenere() {
  clearTimeout(ghSynkPoll);
  ghSynkPoll = setTimeout(async () => {
    const linje = document.getElementById('ghSynkStatus');
    if (!linje) return;
    let s;
    try { s = await api('GET', '/api/v1/github/sync'); } catch { ghPollSenere(); return; }
    if (s.running) { linje.innerHTML = ghStatusTekst(s); ghPollSenere(); return; }
    /*
     * Faerdig: sidebaren skal SE det, synken lavede. Foerste koersel opretter
     * notesbogen »GitHub«, og sidebaren hentede kun boegerne ved indlaesningen -
     * bogen dukkede foerst op efter ⌘R (Andreas, 2026-12-18).
     */
    try { await hentTrae(); tegnTrae(); opdaterNav(); } catch { /* sidebaren er ikke vigtigere end kortet */ }
    tegnGhSynk();
  }, 3000);
}

async function tegnGhSynk() {
  const host = document.getElementById('ghSynkHost');
  if (!host) return;
  let s;
  try { s = await api('GET', '/api/v1/github/sync'); } catch { host.innerHTML = ''; return; }

  const valg = (v, t) => `<option value="${v}"${s.every === v ? ' selected' : ''}>${t}</option>`;
  const sprog = ['Danish', 'English'].includes(s.language) ? ['Danish', 'English'] : [s.language, 'Danish', 'English'];
  const reposHtml = (s.repos || []).length ? `
    <details class="gh-repos" style="margin-top:12px"${ghReposAaben ? ' open' : ''}>
      <summary>Repositories (${s.repos.length})</summary>
      <div class="tablewrap" style="margin-top:8px"><table class="data">
        <thead><tr><th>Repository</th><th>Found</th><th>Rule</th></tr></thead>
        <tbody>${s.repos.map((r) => `<tr>
          <td>${esc(r.name)}${r.private ? ' <span class="meta">private</span>' : ''}${r.fork ? ' <span class="meta">fork</span>' : ''}</td>
          <td>${r.skipped ? 'skipped' : r.detected === 'scripts' ? `${r.scripts} scripts` : r.detected === 'repo' ? 'application' : '—'}</td>
          <td><select class="input" data-ghregel="${esc(r.repo)}">${Object.keys(GH_MODE_TEKST).map((m) =>
            `<option value="${m}"${(r.rule || 'auto') === m ? ' selected' : ''}>${GH_MODE_TEKST[m]}</option>`).join('')}</select></td>
        </tr>`).join('')}</tbody>
      </table></div>
    </details>` : '';

  host.innerHTML = `
  <h2>GitHub overview</h2>
  <div class="card">
    <p class="meta saetning">Keeps a notebook called <strong>GitHub</strong> with a page for
    each of your repositories and — in a collection of scripts — a page for each script: what
    it says about itself, its parameters and functions, and the code. Everything above
    <code>## Details</code> on a page is yours; the rest is rewritten when the file changes.
    These pages cannot be published.</p>
    <label class="field"><span>Sync</span>
      <select class="input" id="ghSynkHvor">${valg('off', 'Off — only when I press Sync now')}${valg('1', 'Every day')}${valg('7', 'Every 7 days')}</select></label>
    <label class="switch" style="margin-top:10px"><input type="checkbox" id="ghSynkAi"${s.summaries ? ' checked' : ''}>
      <span>Write a summary of each new or changed script with my AI
      ${s.aiConnected ? '' : '<strong>(connect an AI under »Ask« first)</strong>'}</span></label>
    <p class="meta saetning">The code is sent to your AI provider, with your own key. A summary
    you have edited yourself is never written over.</p>
    <label class="field"><span>Language of the summaries</span>
      <select class="input" id="ghSynkSprog">${sprog.map((l) => `<option${l === s.language ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
    <div class="btnrow" style="margin-top:12px">
      <button class="btn primary" id="ghSynkKoer"${s.running ? ' disabled' : ''}>${s.running ? 'Syncing…' : 'Sync now'}</button>
      ${s.notebookId ? `<a class="btn" href="#notebook-${esc(s.notebookId)}">Open the notebook</a>` : ''}
    </div>
    <p class="meta saetning" id="ghSynkStatus">${ghStatusTekst(s)}</p>
    ${reposHtml}
  </div>`;

  const gem = async (felter) => {
    try { await api('POST', '/api/v1/github/sync/settings', felter); toast('Saved.'); } catch (ex) { toast(ex.message); }
  };
  const liste = host.querySelector('.gh-repos');
  if (liste) liste.addEventListener('toggle', () => { ghReposAaben = liste.open; });
  document.getElementById('ghSynkHvor').addEventListener('change', (e) => gem({ every: e.target.value }));
  document.getElementById('ghSynkAi').addEventListener('change', (e) => gem({ summaries: e.target.checked }));
  document.getElementById('ghSynkSprog').addEventListener('change', (e) => gem({ language: e.target.value }));
  host.querySelectorAll('[data-ghregel]').forEach((el) => el.addEventListener('change', async () => {
    const regler = {};
    host.querySelectorAll('[data-ghregel]').forEach((x) => { regler[x.dataset.ghregel] = x.value; });
    await gem({ rules: regler });
  }));
  document.getElementById('ghSynkKoer').addEventListener('click', async (e) => {
    e.currentTarget.disabled = true;
    try { await api('POST', '/api/v1/github/sync/run', {}); } catch (ex) { toast(ex.message); }
    tegnGhSynk();
  });

  clearTimeout(ghSynkPoll);
  if (s.running) ghPollSenere();
}

/* ---- p12_polering.js ---- */
'use strict';
/*
 * Sagu - genveje, favoritter og spor (F13).
 *
 * ── Genvejene står ÉT sted, og oversigten er GENERERET ────────────────────
 *
 * `GENVEJE` er både det, tastaturet gør, og det, hjælpen viser. Det er ikke
 * bekvemmelighed: en genvejsoversigt, der er skrevet af, er en liste over
 * hvad appen plejede at kunne. Loggen har »en hjælpetekst er en
 * kravspecifikation« stående fire gange (doda v9/v35/v38, Sagu F9), og kuren
 * er hver gang den samme — ikke mere omhu, men ét sted.
 *
 * Her kan de ikke drive fra hinanden, fordi de ER det samme bord.
 *
 * ── Favoritter og spor er MINE ────────────────────────────────────────────
 *
 * Begge hænger på brugeren, ikke på noten. Sagu er flerbruger, og en note kan
 * være delt: et flag på noten ville betyde, at min stjerne dukkede op hos
 * kollegaen, og at hans besøg skubbede rundt på min egen liste.
 */

/**
 * Tasten -> hvad den gør, og hvad der står om den.
 *
 * `naar` afgør, om genvejen overhovedet gælder lige nu — så oversigten kan
 * vise, hvad der virker HER, og ikke en liste, hvor halvdelen ikke gør noget.
 *
 * `gruppe` er den overskrift, linjen står under i oversigten (se
 * `GENVEJSGRUPPER` lige under bordet). Grupperne er de samme i doda, tovo,
 * qlk og Sagu (2026-10-10) - »Anywhere«, »In the search field« og så appens
 * egen; Sagu har ingen tastaturliste, så »In a list« findes ikke her.
 */
/**
 * Hedder tasten Cmd eller Ctrl paa DEN her maskine?
 *
 * Oversigten skal vise det, der staar paa brugerens eget tastatur. Skriver
 * den »Ctrl« til en Mac, leder man efter en tast, der ikke er der.
 */
function modTast() {
  const nav = window.navigator || {};
  const kilde = String((nav.userAgentData && nav.userAgentData.platform) || nav.platform || '');
  return /mac|iphone|ipad|ipod/i.test(kilde) ? '\u2318' : 'Ctrl+';
}

const GENVEJE = [
  {
    tast: '?', vis: '?', gruppe: 'overalt', hvad: 'Show this list',
    gør: () => visGenvejsPanel(),
  },
  {
    tast: '/', vis: '/', gruppe: 'overalt', hvad: 'Jump to the search field',
    gør: () => { const o = omniEl(); if (o) { o.focus(); o.select(); } },
  },
  {
    /*
     * Den FOERSTE genvej med modifikator - og den er en bevidst undtagelse
     * fra reglen tre skaerme laengere nede. Quicknoten herunder er den anden.
     *
     * `Cmd`/`Ctrl+K` er blevet den maade, man aabner soegningen paa (Notion,
     * Linear, Slack, GitHub), og en app, der ikke svarer paa den, foeles
     * gaaet i staa. Prisen er aerlig: i Chrome staar `Ctrl/Cmd+K` for
     * adressefeltets soegning, saa vi TAGER noget, browseren havde. Det er
     * vurderingen vaerd, fordi den, der taster den her, mener sin egen app -
     * men det er en undtagelse, ikke en aabning for flere.
     *
     * Den virker OGSAA midt i en note. Netop dér er den mest vaerd: man er
     * ved at skrive, skal slaa noget op, og skal ikke foerst finde musen.
     */
    tast: 'k', modifikator: true, vis: modTast() + 'K', gruppe: 'overalt',
    hvad: 'Search — from anywhere, even mid-sentence',
    gør: () => { const o = omniEl(); if (o) { o.focus(); o.select(); } },
  },
  {
    /*
     * Quicknote - genvej nummer to MED modifikator (Andreas, 2026-10-01).
     *
     * `N` herunder goer det samme, men kun naar man IKKE skriver. En
     * quicknote skal kunne tages midt i en saetning i en anden note, og det
     * kraever en modifikator. Prisen fra `Cmd/Ctrl+K` er laest:
     *
     * - `Ctrl/Cmd+N` og `Ctrl/Cmd+Shift+N` er nyt vindue og inkognito. Chrome
     *   giver dem ALDRIG til en side i en fane, saa de ville kun virke i den
     *   installerede app - og Andreas bruger Sagu som begge dele.
     * - `Cmd+Option+N` (Mac) / `Ctrl+Alt+N` (Windows) er fri i Chrome, Edge,
     *   Safari og Firefox. Den matches paa `e.code`, fordi Option aendrer
     *   `e.key` paa en Mac (`Option+N` er doed-tasten for ˜).
     * - Paa en Mac kraeves Cmd, ikke Ctrl: `Ctrl+Option` er VoiceOvers tast.
     * - Paa Windows er `Ctrl+Alt` det samme som AltGr. `AltGr+N` skriver
     *   intet paa et dansk tastatur, saa der aedes ikke et bogstav her.
     */
    tast: 'n', kode: 'KeyN', modifikator: 'alt', gruppe: 'overalt',
    vis: modTast() === '⌘' ? '⌘⌥N' : 'Ctrl+Alt+N',
    /*
     * Beskrivelsen siger, hvad der SKER - ikke bare hvad den hedder. »Hvordan
     * er det nu, jeg aabner en hurtig note?« (Andreas, 2026-10-06): en linje,
     * der kun sagde »Quick note«, svarede ikke paa, hvor den lander, og hvad
     * den hedder.
     */
    hvad: 'Quick note — a new note titled with today’s date and time, in the Quicknotes '
      + 'notebook (made for you if it is missing), with the cursor ready in the text. '
      + 'Works from anywhere, even while you are writing in another note.',
    gør: () => opretQuicknote(),
  },
  {
    /*
     * AI-assistenten - genvej nummer tre MED modifikator (Andreas, 2026-10-09).
     * Samme moenster og samme begrundelse som quicknoten lige ovenfor: man skal
     * kunne spoerge midt i en saetning. `Cmd+Option+A` / `Ctrl+Alt+A` er fri i
     * Chrome, Edge, Safari og Firefox (J og I er udviklervaerktoejerne - derfor
     * ikke dem), matches paa `e.code`, og `AltGr+A` skriver intet paa et dansk
     * tastatur. Samme genvej i qlk.
     */
    tast: 'a', kode: 'KeyA', modifikator: 'alt', gruppe: 'overalt',
    vis: modTast() === '⌘' ? '⌘⌥A' : 'Ctrl+Alt+A',
    hvad: 'Ask the assistant — opens and closes the AI panel from anywhere, even while you are writing. '
      + 'Only when an assistant is connected (Settings → Connections).',
    gør: () => skiftAi(),
  },
  {
    tast: 'a', vis: 'A', gruppe: 'overalt', hvad: 'Ask the assistant (when you are not writing)',
    gør: () => skiftAi(),
  },
  {
    tast: 'n', vis: 'N', gruppe: 'overalt', hvad: 'New note',
    gør: () => opretOgAaben({}),
  },
  {
    /*
     * T er en quicknote nu - ikke dagens note (Andreas, 2026-10-06: »kan du
     * goere saa quicknote overtager, naar der trykkes t eller man trykker paa
     * Today's note i menuen?«). Samme handling som ⌘⌥N; T er bare den, man
     * naar, naar man ikke staar i et skrivefelt.
     */
    tast: 't', vis: 'T', gruppe: 'overalt',
    hvad: `Quick note — the same as ${modTast() === '⌘' ? '⌘⌥N' : 'Ctrl+Alt+N'}, when you are not typing`,
    gør: () => opretQuicknote(),
  },
  {
    tast: 'g', vis: 'G', gruppe: 'overalt', hvad: 'Back to all notes',
    gør: () => gaaTil('notes'),
  },
  {
    tast: 'Escape', vis: 'Esc', gruppe: 'overalt', hvad: 'Close what is open',
    // Escape håndteres af den enkelte rude, som skal lukkes — hver rude
    // kender sin egen lukning. Den står her, fordi den skal STÅ i
    // oversigten: en genvej, folk bruger hele tiden, må ikke mangle på
    // listen, bare fordi den er implementeret et andet sted.
    kunVist: true,
  },
  /*
   * Soegefeltet (2026-10-10, ensretningen af de fire apps). Feltet har sine
   * EGNE taster, og de haandteres af feltet selv i p5 (`bindOmni` og
   * `OMNI_MODER`) - her staar de kun, saa oversigten viser dem. Derfor
   * `kunVist` og tom `tast`: en tom tast kan aldrig matche en tastetryk, og
   * `/` her maa ikke skygge for `/` i »Anywhere«.
   */
  {
    tast: '', vis: '*', gruppe: 'soeg', kunVist: true,
    hvad: 'First in the field: create a new note — the rest is its title '
      + '(#tag and /notebook in the text work too)',
  },
  {
    tast: '', vis: '/', gruppe: 'soeg', kunVist: true,
    hvad: 'First in the field: find a notebook (or create one)',
  },
  {
    tast: '', vis: '#', gruppe: 'soeg', kunVist: true,
    hvad: 'First in the field: find a tag and filter by it (or create one)',
  },
  {
    tast: '', vis: '+', gruppe: 'soeg', kunVist: true,
    hvad: 'First in the field: send a new task to doda (linked to the open note, if any)',
  },
  {
    tast: '', vis: '↑ ↓', gruppe: 'soeg', kunVist: true,
    hvad: 'Move between results',
  },
  {
    tast: '', vis: 'Enter', gruppe: 'soeg', kunVist: true,
    hvad: 'Open the highlighted result — or create, when the field starts with * or +',
  },
  {
    tast: '', vis: modTast() === '\u2318' ? '\u2318\u21b5' : 'Ctrl+Enter', gruppe: 'soeg', kunVist: true,
    hvad: 'Open the highlighted result in a new tab — '
      + `or ${modTast() === '\u2318' ? '\u2318' : 'Ctrl'}-click the result`,
  },
  {
    tast: '', vis: 'Tab', gruppe: 'soeg', kunVist: true,
    hvad: 'Change where you search: all notes → this notebook → this note',
  },
  {
    tast: '', vis: '?', gruppe: 'soeg', kunVist: true,
    hvad: 'Alone in the field: open this list',
  },
  {
    tast: '', vis: 'Esc', gruppe: 'soeg', kunVist: true,
    hvad: 'Clear the field and leave it',
  },
  {
    tast: 'e', vis: 'E', gruppe: 'note', hvad: 'Edit the last paragraph',
    naar: () => state.view === 'note' && maaRette(editor.note),
    gør: () => aabnSidste(),
  },
  {
    tast: 'f', vis: 'F', gruppe: 'note', hvad: 'Focus mode — just the note',
    naar: () => state.view === 'note',
    gør: () => saetFokus(!erIFokus()),
  },
  {
    tast: 's', vis: 'S', gruppe: 'note', hvad: 'Star this note',
    naar: () => state.view === 'note' && !!editor.note,
    gør: () => skiftFavorit(),
  },
  /*
   * Fanerne (F35). Enkelttaster, som resten - `Ctrl+W`, `Ctrl+Tab` og
   * `Ctrl+1-9` hoerer browseren til paa Windows, hvor Sagu koerer som
   * webside, og kan ikke engang stoppes dér. `,` og `.` er valgt, fordi de
   * ligger uden Alt paa et dansk tastatur - `[` og `]` goer ikke, og
   * genvejene afviser Alt med vilje.
   */
  {
    tast: 'w', vis: 'W', gruppe: 'note', hvad: 'Close this tab',
    naar: () => noteFanerAktive() && state.view === 'note'
      && noteFaner.liste.some((t) => t.id === state.openNote),
    gør: () => lukNoteFane(state.openNote),
  },
  {
    tast: ',', vis: ',', gruppe: 'note', hvad: 'Previous tab',
    naar: () => noteFanerAktive() && noteFaner.liste.length > 0,
    gør: () => skiftNoteFane(-1),
  },
  {
    tast: '.', vis: '.', gruppe: 'note', hvad: 'Next tab',
    naar: () => noteFanerAktive() && noteFaner.liste.length > 0,
    gør: () => skiftNoteFane(1),
  },
  /*
   * Klik, ikke taster - men de skal STAA paa listen, ellers findes fanerne
   * kun for den, der har laest koden. »Hvordan aabner jeg flere noter oppe i
   * notebaren?« (Andreas, 2026-10-06): én linje, der sagde »⌘-click, men i
   * traeet ⌥-click«, var for tæt at finde svaret i. Nu én linje pr. sted.
   * Det hele haandteres af ÉN lytter i p15 (`noteMaalFraKlik`).
   */
  {
    tast: '', vis: `${modTast() === '\u2318' ? '\u2325' : 'Alt'}-click`, gruppe: 'note',
    hvad: 'In the sidebar: open the note in a new tab (middle-click does the same). '
      + `${modTast() === '\u2318' ? '\u2318' : 'Ctrl'}-click there selects several notes instead`,
    kunVist: true,
  },
  {
    tast: '', vis: `${modTast() === '\u2318' ? '\u2318' : 'Ctrl'}-click`, gruppe: 'note',
    hvad: 'On a link to another note, a favourite or a recent note: open it in a new tab '
      + '(middle-click does the same). A plain click opens it in the tab you are in',
    kunVist: true,
  },
  {
    tast: '', vis: 'Right-click', gruppe: 'note',
    hvad: 'On a tab in the bar above the search field: open the note in its own window, '
      + 'close the tab or close the other tabs',
    kunVist: true,
  },
];

/*
 * Overskrifterne i oversigten, i den rækkefølge de står. Hver post i
 * `GENVEJE` peger på én af dem med `gruppe` - der er ingen anden kopi.
 */
const GENVEJSGRUPPER = [
  ['overalt', 'Anywhere'],
  ['soeg', 'In the search field'],
  ['note', 'On a note'],
];

/**
 * Hele oversigten som HTML: én overskrift og én tabel pr. gruppe.
 *
 * Bruges af `?`-ruden her og af »How to write« (p6), så de to ikke kan
 * blive uenige. `tekst` lader kalderen omformulere en linje, og `doed`
 * slår gråtoningen (`genvej-doed`) til - den giver kun mening i `?`-ruden,
 * der åbnes oven på den skærm, man står på.
 */
function genvejGrupperHtml({ tekst = (g) => g.hvad, doed = false } = {}) {
  return GENVEJSGRUPPER.map(([id, navn]) => {
    const linjer = GENVEJE.filter((g) => g.gruppe === id);
    if (!linjer.length) return '';
    return `<h4 class="genvejgruppe">${esc(navn)}</h4>
      <div class="tablewrap"><table class="data genvejtabel"><tbody>
        ${linjer.map((g) => `<tr class="${!doed || g.kunVist || genvejGaelder(g) ? '' : 'genvej-doed'}">
          <td style="width:1%"><kbd>${esc(g.vis)}</kbd></td>
          <td>${esc(tekst(g))}</td>
        </tr>`).join('')}
      </tbody></table></div>`;
  }).join('');
}

/*
 * Quicknoten (v94): titel med dato og klokkeslaet, i notesbogen »Quicknotes«,
 * og markoeren nede i teksten - titlen er der jo allerede.
 *
 * Bogen findes paa NAVNET, ikke paa et gemt id. Slettes den, kommer den igen
 * ved naeste quicknote; omdoebes den, er det en anden bog, og der laves en ny.
 * Det er det, man ser i traeet, og intet skjult id kan pege forkert.
 */
const QUICKNOTE_BOG = 'Quicknotes';
let quicknoteIGang = null;

function quicknoteTitel(nu) {
  const to = (x) => String(x).padStart(2, '0');
  return `Quicknote - ${nu.getFullYear()}-${to(nu.getMonth() + 1)}-${to(nu.getDate())} `
    + `${to(nu.getHours())}:${to(nu.getMinutes())}`;
}

async function quicknoteBog() {
  const find = () => (state.notebooks || [])
    .find((b) => String(b.name || '').trim().toLowerCase() === QUICKNOTE_BOG.toLowerCase());
  const fundet = find();
  if (fundet) return fundet.id;
  const d = await api('POST', '/api/v1/notebooks', { name: QUICKNOTE_BOG });
  return d && d.notebook ? d.notebook.id : null;
}

function opretQuicknote() {
  // To hurtige tryk maa ikke lave to boeger: det andet venter paa det foerste.
  if (quicknoteIGang) return quicknoteIGang;
  quicknoteIGang = (async () => {
    try {
      const bog = await quicknoteBog();
      await opretOgAaben(Object.assign({ title: quicknoteTitel(new Date()) },
        bog ? { notebookId: bog } : {}), { iTeksten: true });
    } catch (ex) { toast(ex.message); }
  })().finally(() => { quicknoteIGang = null; });
  return quicknoteIGang;
}

/** Gælder genvejen lige nu? */
const genvejGaelder = (g) => !g.kunVist && (!g.naar || g.naar());

/*
 * Én global tastehåndtering, og den er bevidst forsigtig.
 *
 * Vagten spørger om BÅDE `activeElement` og hændelsens `target`: en
 * optimistisk opdatering kan nå at fjerne det fokuserede element, og så ser
 * et værn, der kun kigger på `activeElement`, ingenting (doda v29).
 *
 * Og genvejene er enkelttaster UDEN modifikator med vilje — `Cmd`/`Ctrl`
 * hører browseren til, og at stjæle dem er at ødelægge noget, der virkede.
 * Undtagelserne er `Cmd/Ctrl+K` og quicknoten; begrundelsen står ved
 * genvejene selv, så den, der får lyst til at tilføje nummer tre, læser
 * prisen først.
 */
document.addEventListener('keydown', (e) => {
  if (!state.user) return;
  /*
   * Escape rydder en markering i traeet.
   *
   * Vejen UD af en tilstand, man kan komme i ved et uheld. Naar der er noget
   * markeret, vaelger et almindeligt klik til og fra i stedet for at aabne -
   * det er oensket (se `bindTrae`), men saa skal der ogsaa vaere en tast, der
   * slipper én fri uden at lede efter en knap.
   *
   * FOER alt andet, og uden at spoerge om skrivefelter: staar man i
   * soegefeltet med tre noter markeret, er Escape stadig det, man trykker.
   */
  if (e.key === 'Escape' && !document.querySelector('.modal')) {
    /*
     * Blokmarkeringen i noten (F36) ryddes FOER traeets.
     *
     * Er begge i gang, er det den, man staar i, man mener - og det er
     * blokkene: traeets markering bliver siddende, mens man arbejder i en
     * note, netop fordi den skal overleve en optegning.
     */
    if (typeof harBlokValg === 'function' && harBlokValg()) {
      e.preventDefault();
      ryddBlokValg();
      return;
    }
    if (typeof harValgte === 'function' && harValgte()) {
      e.preventDefault();
      ryddValgte();
      return;
    }
  }
  const passer = (x) => x.tast === e.key || (x.tast.length === 1 && x.tast === e.key.toLowerCase());

  /*
   * Genveje MED modifikator afgoeres foerst, og de spoerger hverken om
   * skrivefelter eller om noget andet: de er netop lavet til at kunne bruges
   * midt i en saetning. `altKey` er ikke med - `Alt+K` skriver et tegn paa
   * flere tastaturer, og en genvej maa ikke aede et bogstav.
   */
  /*
   * Quicknote: Cmd+Option (Mac) / Ctrl+Alt (Windows). Begrundelsen staar
   * ved genvejen. Kun `e.code` - `e.key` er et andet tegn med Option nede.
   */
  const macMod = modTast() === '⌘';
  if (e.altKey && (macMod ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey) && !e.shiftKey) {
    const m = GENVEJE.find((x) => x.modifikator === 'alt' && x.kode === e.code);
    if (!m || !genvejGaelder(m)) return;
    e.preventDefault();
    try { m.gør(); } catch (ex) { if (window.console) console.error('genvej fejlede', ex); }
    return;
  }

  if ((e.metaKey || e.ctrlKey) && !e.altKey) {
    const m = GENVEJE.find((x) => x.modifikator === true && passer(x));
    if (!m || !genvejGaelder(m)) return;
    e.preventDefault();
    try { m.gør(); } catch (ex) { if (window.console) console.error('genvej fejlede', ex); }
    return;
  }

  const iFelt = (el) => el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
  if (iFelt(e.target) || iFelt(document.activeElement)) return;
  if (e.metaKey || e.ctrlKey || e.altKey) return;

  const g = GENVEJE.find((x) => !x.modifikator && passer(x));
  if (!g || !genvejGaelder(g)) return;
  e.preventDefault();
  try { g.gør(); } catch (ex) { if (window.console) console.error('genvej fejlede', ex); }
});

/* ------------------------------------------------------- oversigten */

function visGenvejsPanel() {
  const gammel = document.getElementById('genvejPanel');
  if (gammel) { gammel.remove(); return; }

  const host = document.createElement('div');
  host.className = 'modal';
  host.id = 'genvejPanel';
  host.innerHTML = `<div class="modal-kort">
      <div class="modal-top">
        <h2>Keyboard shortcuts</h2>
        <button class="iconbtn" id="genvejLuk" aria-label="Close">${icon('luk', 16)}</button>
      </div>
      <div class="modal-krop">
        ${genvejGrupperHtml({ doed: true })}
        <p class="meta saetning">Greyed-out shortcuts do something on other screens.
        Apart from ${esc(modTast())}K, the quick note and the assistant, no key uses ⌘ or Ctrl — those belong to the browser.</p>
      </div>
    </div>`;
  document.body.appendChild(host);

  const luk = () => { host.remove(); document.removeEventListener('keydown', paaTast); };
  const paaTast = (e) => { if (e.key === 'Escape') { e.preventDefault(); luk(); } };
  document.addEventListener('keydown', paaTast);
  host.querySelector('#genvejLuk').addEventListener('click', luk);
  host.addEventListener('click', (e) => { if (e.target === host) luk(); });
}

/* -------------------------------------------------------- favoritter */

function favoritKnapHtml(n) {
  if (!n) return '';
  const paa = !!n.favorite;
  return `<button class="iconbtn${paa ? ' paa' : ''}" id="favBtn"
    aria-pressed="${paa ? 'true' : 'false'}"
    title="${paa ? 'Remove from favourites (S)' : 'Add to favourites (S)'}">${icon(paa ? 'stjerneFuld' : 'stjerne', 16)}</button>`;
}

async function skiftFavorit() {
  const n = editor.note;
  if (!n) return;
  const nyt = !n.favorite;
  try {
    await api(nyt ? 'PUT' : 'DELETE', `/api/v1/notes/${n.id}/favorite`);
    n.favorite = nyt;
    const knap = document.getElementById('favBtn');
    if (knap) {
      knap.classList.toggle('paa', nyt);
      knap.setAttribute('aria-pressed', nyt ? 'true' : 'false');
      knap.innerHTML = icon(nyt ? 'stjerneFuld' : 'stjerne', 16);
      knap.title = nyt ? 'Remove from favourites (S)' : 'Add to favourites (S)';
    }
    toast(nyt ? 'Starred.' : 'Removed from favourites.');
    await hentGenveje();
    tegnGenveje();
  } catch (ex) { toast(ex.message); }
}

/* ------------------------------------- favoritter og spor i sidebaren */

const sidebarListe = { favoritter: [], seneste: [] };

/**
 * Hentes ÉN gang ved opstart og efter en ændring - ikke ved hver optegning.
 *
 * To lister mere pr. sidevisning ville være to blokerende rundture mere, og
 * de er ingen af dem det, man kom efter (RUNE-ERFARINGER, doda v27).
 */
async function hentGenveje() {
  try {
    const [f, s] = await Promise.all([
      api('GET', '/api/v1/favorites'),
      api('GET', '/api/v1/recent?limit=6'),
    ]);
    sidebarListe.favoritter = f.notes;
    // Den note, jeg står på LIGE NU, hører ikke til på »senest besøgte«.
    // Den er ikke et sted, jeg var - den er der, jeg er.
    sidebarListe.seneste = s.notes.filter((n) => !editor.note || n.id !== editor.note.id);
  } catch { /* listerne er en tilgift, ikke en forudsaetning */ }
}

/*
 * Begge lister kan foldes sammen.
 *
 * De ligger over notesbøgerne i sidebaren, og på en telefon skubber de træet
 * ned under skærmkanten. Valget hører til kontoen, ikke til maskinen — men
 * det gemmes samme sted som bøgernes egen foldning (`editor.foldede`), for
 * **to måder at folde på i samme app er to steder at rette**, næste gang en
 * af dem skal ændres (RUNE-ERFARINGER, tovo v11).
 */
const SEKTION_FAV = 'sektion:favourites';
const SEKTION_SENESTE = 'sektion:recent';

function genvejeHtml() {
  const liste = (titel, noegle, noter) => {
    if (!noter.length) return '';
    const foldet = editor.foldede.has(noegle);
    return `
    <nav class="nav genvejsliste">
      <button class="nav-titel nav-fold" data-foldsektion="${esc(noegle)}"
        aria-expanded="${foldet ? 'false' : 'true'}">
        <span class="fold-pil${foldet ? ' er-foldet' : ''}">${icon('udfold', 12)}</span>
        <span>${esc(titel)}</span>
        ${foldet ? `<span class="nav-count">${noter.length}</span>` : ''}
      </button>
      ${foldet ? '' : noter.map((n) => `<button class="nav-item" data-genvej="${esc(n.id)}"
        ${editor.note && editor.note.id === n.id ? 'aria-current="page"' : ''}>
        ${n.icon ? `<span class="nav-emoji">${esc(n.icon)}</span>` : icon('notes')}
        <span>${esc(n.title || 'Untitled')}</span>
      </button>`).join('')}
    </nav>`;
  };

  return liste('Favourites', SEKTION_FAV, sidebarListe.favoritter)
    + liste('Recent', SEKTION_SENESTE, sidebarListe.seneste);
}

/*
 * Papirkurven staar NEDERST - under notesboegerne, i sit eget element
 * (`#navBund`). Foerst stod den i toppen, saa under favoritterne
 * (2026-09-15); nu skal baade »Recent« og notesboegerne over den (Andreas,
 * 2026-09-16). Den tegnes og bindes stadig af `tegnGenveje()`, saa den
 * foelger med, hver gang listerne tegnes om.
 */
function bundHtml() {
  const nederst = VIEWS.filter((v) => v.underFavoritter);
  return nederst.length ? `<nav class="nav navnederst">${nederst.map(navPunktHtml).join('')}</nav>` : '';
}

function bindGenveje() {
  document.querySelectorAll('[data-genvej]').forEach((el) => {
    el.addEventListener('click', () => aabnNote(el.dataset.genvej));
  });
  document.querySelectorAll('#navBund .nav-item[data-view]').forEach((el) => {
    el.addEventListener('click', () => gaaTil(el.dataset.view));
  });
  document.querySelectorAll('[data-foldsektion]').forEach((el) => {
    el.addEventListener('click', () => {
      const n = el.dataset.foldsektion;
      if (editor.foldede.has(n)) editor.foldede.delete(n); else editor.foldede.add(n);
      gemFoldede();
      // Tegner KUN sit eget element - en fuld optegning ville lukke en aaben
      // blok og flytte rullepositionen.
      tegnGenveje();
    });
  });
}

/** Tegner KUN sit eget element. En fuld optegning ville lukke en åben blok. */
function tegnGenveje() {
  const host = document.getElementById('navGenveje');
  if (!host) return;
  host.innerHTML = genvejeHtml();
  const bund = document.getElementById('navBund');
  if (bund) bund.innerHTML = bundHtml();
  bindGenveje();
}

/* ==================== træk ned for at opfriske (mobil) ==================
 *
 * »Kan du lave så man kan trække ned for at refreshe når man er på
 * mobilen?« (Andreas, 2026-08-21).
 *
 * ── Hvorfor appen har brug for den ────────────────────────────────────────
 *
 * Sagu kører som en installeret app på telefonen, og dér findes browserens
 * egen »træk ned«-opfriskning ikke — der er ingen adresselinje og ingen
 * genindlæs-knap. Kommer der en note ind fra en anden enhed, en genvej eller
 * MCP, stod skærmen med gårsdagens indhold, indtil man lukkede og åbnede
 * appen igen.
 *
 * ── Hvad den opfrisker, og hvad den IKKE rører ────────────────────────────
 *
 * Den henter DATA, ikke siden. En `location.reload()` ville smide den åbne
 * note, rullepositionen og en kø af ikke-sendte rettelser væk — og det er
 * netop dét, man ikke vil, når man står med telefonen i hånden.
 *
 * En ventende gemning sendes FØRST. Rækkefølgen er ikke til forhandling:
 * hentede vi noten før vi gemte, ville serverens ældre udgave overskrive det,
 * man lige har skrevet — man ville trække ned for at opdatere og få sin egen
 * tekst slettet.
 *
 * Og har noten stadig ugemte rettelser bagefter (offline, en gemning der
 * fejlede), hentes dens tekst IKKE. Resten opfriskes.
 *
 * ── Hvorfor pointer-events ikke duer her ──────────────────────────────────
 *
 * Alle andre steder i Sagu er svaret `pointerdown`/`pointermove` — men her
 * skal rulningen kunne AFLYSES, og det kræver `preventDefault()` på en
 * `touchmove`-lytter, der ikke er passiv. En pointer-hændelse kan ikke stoppe
 * browserens rulning.
 *
 * `preventDefault()` kaldes først, når trækket er GENKENDT: mere lodret end
 * vandret, nedad, og fra en side, der allerede står i toppen. Ellers havde vi
 * brudt almindelig rulning for at vinde en gestus.
 */

// `nedtraek`, ikke `traek`: traeet i sidebaren har sin egen `traek`, og alle
// dele samles til ÉN fil med ét globalt rum. Navnesammenstoed her viser sig
// som en SyntaxError et helt andet sted (det er sket foer, med `maal`).
const NEDTRAEK_GRAENSE = 72;      // px, man skal trække, før den udløser
const NEDTRAEK_VAAGN = 10;        // px, før vi overhovedet griber ind
const NEDTRAEK_MAX = 110;         // så elastikken har en ende

const nedtraek = { yStart: 0, xStart: 0, aktiv: false, laast: false, dy: 0, koerer: false };
let traekEl = null;

function traekIndikator() {
  if (!traekEl) {
    traekEl = document.createElement('div');
    traekEl.className = 'traekopfrisk';
    /*
     * Maerket SIGER, hvad der sker.
     *
     * Foerste udgave var kun et ikon, der skiftede farve ved graensen - og en
     * farve er et gaet, foerste gang man moeder gestussen. doda skriver
     * »Pull to refresh« / »Release to refresh« / »Refreshing…«, og det er
     * hele forskellen paa at vide og at prøve sig frem.
     */
    traekEl.innerHTML = `<div class="traekopfrisk-ring">${icon('opfrisk', 18)}</div>`
      + '<div class="traekopfrisk-tekst"></div>';
    document.body.appendChild(traekEl);
  }
  return traekEl;
}

function saetTraekTekst(el, tekst) {
  const t = el.querySelector('.traekopfrisk-tekst');
  if (t && t.textContent !== tekst) t.textContent = tekst;
}

function skjulTraek() {
  if (!traekEl) return;
  traekEl.classList.remove('paa', 'klar', 'koerer');
  traekEl.style.transform = '';
}

/**
 * Står ALT, fingeren rører, allerede i toppen?
 *
 * `window.scrollY` var ikke nok, og det er ikke en detalje: paa en telefon er
 * det `body`, der ruller, saa `window.scrollY` er ALTID 0 dér.
 *
 * Aarsagen er `html, body { height: 100% }` sammen med
 * `@media (max-width: 900px) { html, body { overflow-x: hidden } }`: naar den
 * ene akse ikke er `visible`, beregnes den anden til `auto`, og saa er body
 * rulleboksen. Paa en bred skaerm er det stadig dokumentet. (Her stod
 * tidligere `height: 100dvh; overflow-y: auto` - det er SIDEBARENS regel, og
 * den, der ledte efter den paa html/body, ledte forgaeves.) Værnet greb dermed aldrig, og et træk nedad
 * midt i en lang note ville opfriske i stedet for at rulle - stik imod det,
 * fingeren bad om (målt i browseren, 2026-08-21).
 *
 * Derfor spørges der tre steder: vinduet, de to mulige sidescrollere, og hver
 * eneste forælder op gennem træet. Det sidste dækker de indre ruder, der har
 * deres egen rulning - en lang kodeblok, sidebaren, en åben rude.
 */
function heltOppe(maal) {
  if (window.scrollY > 0) return false;
  if (document.documentElement.scrollTop > 0 || document.body.scrollTop > 0) return false;
  for (let el = maal; el && el !== document.body; el = el.parentElement) {
    if (el.scrollTop > 0) return false;
  }
  return true;
}

/** Må der overhovedet trækkes lige nu? */
function maaTraekke(e) {
  if (!state.user) return false;
  // Kun berøring. En mus har hjul, og en pegefelt-rulning må ikke fange en
  // gestus, der er tænkt til en finger.
  if (e.touches && e.touches.length !== 1) return false;
  if (!heltOppe(e.target)) return false;
  // En rude, der ligger over siden, har sin egen rulning og sin egen lukning.
  if (document.querySelector('.modal, .blok-menu')) return false;
  /*
   * Spørgsmålet er, hvor FINGEREN lander - ikke hvad der har fokus.
   *
   * Første udgave spurgte om `document.activeElement`, og så virkede
   * gestussen aldrig på en telefon: søgefeltet tager fokus, når appen åbner,
   * og beholder det, selv om tastaturet er væk. Værnet ramte dermed hver
   * eneste gang - en funktion, der er umulig at nå i praksis, findes ikke
   * (samme fælde som markeringsknappen i F16).
   *
   * Inde i et skrivefelt er et træk noget andet: dér panorerer og markerer
   * man. På almindelig tekst gør man ikke - en markering på touch begynder
   * med et langt tryk, ikke med et træk.
   */
  const m = e.target;
  if (m && m.closest && m.closest('input, textarea, [contenteditable="true"]')) return false;
  // Er man i gang med at trække i en blok, hører fingeren til dét.
  if (document.body.querySelector('.greb-aktiv')) return false;
  return true;
}

document.addEventListener('touchstart', (e) => {
  nedtraek.aktiv = false; nedtraek.laast = false; nedtraek.dy = 0;
  if (nedtraek.koerer || !maaTraekke(e)) return;
  nedtraek.yStart = e.touches[0].clientY;
  nedtraek.xStart = e.touches[0].clientX;
  nedtraek.aktiv = true;
}, { passive: true });

document.addEventListener('touchmove', (e) => {
  if (!nedtraek.aktiv || nedtraek.koerer) return;
  const dy = e.touches[0].clientY - nedtraek.yStart;
  const dx = Math.abs(e.touches[0].clientX - nedtraek.xStart);

  if (!nedtraek.laast) {
    // Opad, sidelæns eller for lidt: det er ikke vores gestus. Slip den helt,
    // saa resten af traekket forbliver almindelig rulning.
    if (dy <= 0 || dy < NEDTRAEK_VAAGN) { if (dy < 0) nedtraek.aktiv = false; return; }
    if (dx > dy) { nedtraek.aktiv = false; return; }
    // Naaede siden at rulle, mens fingeren var paa vej? Saa er det rulning.
    if (!heltOppe(e.target)) { nedtraek.aktiv = false; return; }
    nedtraek.laast = true;
    traekIndikator().classList.add('paa');
  }

  // Fra her ER det vores - saa maa siden ikke ogsaa rulle.
  e.preventDefault();
  // Elastik: jo laengere man traekker, jo mindre giver den efter. Uden den
  // foelger maerket fingeren ud af skaermen.
  nedtraek.dy = Math.min(NEDTRAEK_MAX, dy * 0.55);
  const el = traekIndikator();
  el.style.transform = `translate(-50%, ${Math.round(nedtraek.dy)}px)`;
  const ring = el.querySelector('.traekopfrisk-ring');
  if (ring) ring.style.transform = `rotate(${Math.round(nedtraek.dy * 3)}deg)`;
  const klar = nedtraek.dy >= NEDTRAEK_GRAENSE * 0.55;
  el.classList.toggle('klar', klar);
  saetTraekTekst(el, klar ? 'Release to refresh' : 'Pull to refresh');
}, { passive: false });

document.addEventListener('touchend', () => {
  if (!nedtraek.laast) { nedtraek.aktiv = false; return; }
  const naaede = nedtraek.dy >= NEDTRAEK_GRAENSE * 0.55;
  nedtraek.aktiv = false; nedtraek.laast = false;
  if (!naaede) { skjulTraek(); return; }
  opfriskAlt();
}, { passive: true });

// En afbrudt beroering (et opkald, en systemgestus) maa ikke efterlade
// maerket haengende paa skaermen.
document.addEventListener('touchcancel', () => {
  nedtraek.aktiv = false; nedtraek.laast = false; skjulTraek();
}, { passive: true });

/**
 * Henter alt det, skærmen viser, forfra.
 *
 * Ligger for sig selv, fordi den ikke har noget med berøringer at gøre - og
 * fordi den så kan kaldes fra andet end en finger, hvis der senere bliver
 * brug for det.
 */
async function opfriskAlt(stille) {
  if (nedtraek.koerer) return;
  nedtraek.koerer = true;
  sidstOpfrisket = Date.now();
  tegnSynkMaerke();
  const el = traekIndikator();
  // En AUTOMATISK opfriskning skal vaere lydloes. Ellers popper der et maerke
  // op, hver gang telefonen laases op (doda §v26 - samme regel dér).
  if (!stille) {
    el.classList.add('paa', 'koerer');
    el.style.transform = 'translate(-50%, 64px)';
    saetTraekTekst(el, 'Refreshing…');
  }
  try {
    // 1. Det, jeg har skrevet, foerst - se forklaringen i toppen.
    if (typeof gemNu === 'function') await gemNu();
    // 2. Ikke-sendte rettelser afsted, mens vi alligevel har fat i nettet.
    if (typeof synkKoe === 'function' && !state.offline) await synkKoe(true);
    // 3. Notesboeger, maerker, taellere, traeet, favoritter og spor.
    await hentState();
    await hentGenveje();
    tegnTrae();
    // Tallene i toppen laeser `state.counts`, men de tegner sig ikke selv.
    // Uden den her stod der stadig »1 note«, efter at den anden var hentet -
    // og et tal, der ikke foelger med, er vaerre end intet tal.
    opdaterNav();
    // 4. Og selve skaermen.
    // Staar man i dokumentet, tegnes det ikke om under markoeren - heller ikke
    // naar alt er gemt. Man er midt i noget.
    if (state.view === 'note' && editor.note && !editor.beskidt
        && !(typeof dokHarFokus === 'function' && dokHarFokus())) {
      await aabnNote(editor.note.id, true);
    } else if (state.view === 'note' && editor.note) {
      // Ugemte rettelser: teksten er MIN, og den hentes ikke over.
      if (!stille) toast('Refreshed everything except this note — it has unsaved changes.');
    } else {
      await tegnSide();
    }
  } catch (ex) {
    if (!stille) toast(ex && ex.message ? ex.message : 'Could not refresh.');
  } finally {
    nedtraek.koerer = false;
    skjulTraek();
    tegnSynkMaerke();
  }
}

/* ------------------------------------------- naar appen kommer frem igen
 *
 * En app paa hjemmeskaermen bliver ALDRIG genindlaest - den lukkes ikke, den
 * skjules. Vender man tilbage, staar der praecis det, der stod, da man gik -
 * ogsaa selv om man har fanget noget med bogmaerket eller rettet noget paa en
 * anden enhed imens. En app, der viser gamle tal uden at sige det, er en app,
 * man holder op med at stole paa (doda §v26, som allerede havde det her).
 *
 * Sagu spurgte kun om VERSIONEN paa dette tidspunkt (`tjekVersion`), ikke om
 * dataene. Traekket ned var eneste vej til friske noter - og den gestus
 * findes ikke paa en computer.
 *
 * `pageshow` er med, fordi en tilbage-navigation kan komme fra bfcache, hvor
 * hverken `visibilitychange` eller en genindlaesning fyrer.
 *
 * Gulvet paa 30 s er ikke sparsommelighed: uden det henter appen forfra, hver
 * gang man skifter mellem to vinduer paa en computer - og en optegning midt i
 * en saetning er vaerre end lidt gamle tal.
 */
let sidstOpfrisket = Date.now();

/* --------------------------------------------------- »hvor gammelt er det?«
 *
 * Maerket ved siden af tallene i toppen. Det svarer paa ét spoergsmaal, som
 * ellers ikke kan besvares: **sker der ingenting, eller har appen bare ikke
 * spurgt?** Uden det ved man ikke, om de nul nye noter er sandheden eller
 * bare det, appen sidst saa (doda §v26, som havde det foerst).
 *
 * Det er samtidig en KNAP. Traekket ned findes ikke paa en computer, og en
 * automatik uden en manuel vej er en automatik, man ikke kan stole paa, naar
 * den svigter.
 *
 * Ingen falsk praecision: »3 min ago«, ikke »3 min 12 s«.
 */
function opfriskAlder() {
  const sek = Math.round((Date.now() - sidstOpfrisket) / 1000);
  if (sek < 45) return 'just now';
  const min = Math.round(sek / 60);
  if (min < 60) return `${min} min ago`;
  const timer = Math.round(min / 60);
  return timer < 24 ? `${timer} h ago` : 'a while ago';
}

function tegnSynkMaerke() {
  const el = document.getElementById('synkLabel');
  if (!el) return;
  el.textContent = nedtraek.koerer ? 'fetching…' : opfriskAlder();
  const knap = document.getElementById('synkBtn');
  if (knap) knap.classList.toggle('koerer', nedtraek.koerer);
}

/*
 * Hvert halve minut. Tallet skal ikke vaere praecist - det skal bare ikke
 * staa og lyve om, at det var »just now« for ti minutter siden.
 */
setInterval(tegnSynkMaerke, 30000);

function opfriskHvisFremme() {
  if (!state.user || document.visibilityState !== 'visible') return;
  if (state.offline) return;
  if (Date.now() - sidstOpfrisket < 30000) return;
  // Skriver man lige nu, roeres skaermen ikke. `opfriskAlt` passer paa selve
  // teksten, men en optegning under haenderne er stadig en afbrydelse.
  if (typeof editor === 'object' && editor.aabenBlok !== null) return;
  if (typeof dokHarFokus === 'function' && dokHarFokus()) return;
  opfriskAlt(true);
}

document.addEventListener('visibilitychange', opfriskHvisFremme);
window.addEventListener('pageshow', (e) => { if (e.persisted) opfriskHvisFremme(); });

/* ------------------------------------------- rulning efter genindlæsning */

/*
 * En genindlæsning (⌘R/F5) skal lande, hvor man var - ikke i toppen
 * (Andreas, 2026-12-01).
 *
 * Browserens egen genskabelse kan ikke klare det: den prøver, mens siden
 * endnu er tom (noten hentes bagefter), og opgiver. Vi gemmer derfor selv
 * positionen i `sessionStorage` - pr. browserfane, så to faner med Sagu ikke
 * tager hinandens - og genskaber den, når indholdet er høj nok.
 *
 *  - KUN ved en genindlæsning (`navigation.type === 'reload'`). Et link eller
 *    en ny fane begynder i toppen som altid.
 *  - KUN på den samme adresse. Gemt på #note-12, genindlæst på #note-12.
 *  - Der prøves igen i op til seks sekunder, mens noten og billederne kommer
 *    ind, og topbjælken folder sig sammen (den flytter positionen ~96 px, se
 *    `noteFaneEfterIndlaesning`). Ruller, klikker eller taster man selv, er
 *    det slut med det samme - så bestemmer brugeren.
 *
 * NB: delene samles alfabetisk, og `p12_` kører før `p1_core`. Derfor bruges
 * kun funktioner (de er hejst) og ingen `const` fra kernen her på toppen -
 * selve genskabelsen startes i en `setTimeout`.
 */
const RUL_NOEGLE = 'sagu:rul-genindlaes';
function rulAdresse() {
  return typeof location === 'undefined' ? '' : location.pathname + location.search + location.hash;
}
// Testene koerer delene i en sandkasse uden `location` - derfor funktionen.
const RUL_ADRESSE_VED_START = rulAdresse();

function gemRulTilGenindlaesning() {
  try {
    sessionStorage.setItem(RUL_NOEGLE, JSON.stringify({
      adr: rulAdresse(),
      y: Math.round(rulletNed()),
    }));
  } catch { /* privat tilstand uden lager - så begynder man i toppen */ }
}

window.addEventListener('pagehide', gemRulTilGenindlaesning);
window.addEventListener('beforeunload', gemRulTilGenindlaesning);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') gemRulTilGenindlaesning();
});

function erGenindlaesning() {
  try {
    const n = performance.getEntriesByType('navigation')[0];
    return !!n && n.type === 'reload';
  } catch { return false; }
}

setTimeout(() => {
  if (typeof sessionStorage === 'undefined' || typeof history === 'undefined') return;
  let gemt = null;
  try { gemt = JSON.parse(sessionStorage.getItem(RUL_NOEGLE) || 'null'); } catch { /* intet */ }
  if (!gemt || !(gemt.y > 0) || gemt.adr !== RUL_ADRESSE_VED_START || !erGenindlaesning()) return;
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';

  const y = gemt.y;
  const slut = Date.now() + 6000;
  let stop = false;
  const brugeren = () => { stop = true; };
  const haendelser = ['wheel', 'touchstart', 'mousedown', 'keydown'];
  haendelser.forEach((h) => window.addEventListener(h, brugeren, { capture: true, passive: true, once: true }));

  const timer = setInterval(() => {
    const adr = rulAdresse();
    if (stop || Date.now() > slut || adr !== gemt.adr) {
      clearInterval(timer);
      haendelser.forEach((h) => window.removeEventListener(h, brugeren, { capture: true }));
      return;
    }
    // Er siden endnu ikke høj nok, ventes der - en halv rulning er værre end ingen.
    if (rullePlads() + 2 < y) return;
    if (Math.abs(rulletNed() - y) > 2) rulTil(y);
  }, 100);
}, 0);

/* ---- p13_koe.js ---- */
'use strict';
/*
 * Sagu - rettelser skrevet uden net (F15).
 *
 * ── Hvad køen ER ──────────────────────────────────────────────────────────
 *
 * Én række pr. NOTE, ikke én pr. tastetryk. Retter man den samme note tre
 * gange offline, er det den sidste tekst, der er meningen — en logbog ville
 * afspille tre gemninger oven i hinanden og kunne genopvække en halvfærdig
 * mellemtilstand. Samme regel som `note_visits` i F13.
 *
 * ── Konflikten er den svære del, ikke køen ────────────────────────────────
 *
 * Sagu har allerede en konfliktvagt: hver gemning sender `ifUpdatedAt`, og
 * serveren afviser med 409, hvis noten er ændret et andet sted. Køen bruger
 * **den samme** vagt frem for at opfinde en ny — og den gemmer det stempel,
 * man startede fra, ikke det nyeste. Ellers ville en rettelse, der har ligget
 * i lommen en dag, overskrive alt, hvad der er sket i mellemtiden, uden at
 * nogen fik det at vide.
 *
 * Går en synkronisering i konflikt, bliver rækken liggende og bliver **vist**.
 * Den må aldrig kastes væk: det er det eneste sted, den tekst findes.
 *
 * ── Det, køen IKKE gør ────────────────────────────────────────────────────
 *
 * Den opretter ikke noter. En ny note offline ville skulle have et midlertidigt
 * id, som derefter skulle skiftes ud overalt — i træet, i favoritterne, i
 * `[[links]]`, i adresselinjen. Det er en fase for sig, og at bygge halvdelen
 * ville betyde noter, der peger på et id, som ikke findes.
 */

const KOE_NOEGLE = 'sagu_koe';

/** Køen i hukommelsen. Læses ÉN gang og skrives ved hver ændring. */
let koen = [];

function laesKoe() {
  try {
    const raa = localStorage.getItem(KOE_NOEGLE);
    koen = raa ? JSON.parse(raa) : [];
    if (!Array.isArray(koen)) koen = [];
  } catch { koen = []; }
  return koen;
}

/**
 * Skriver køen til disken.
 *
 * `localStorage` har et loft på nogle få MB, og en note kan være stor. Kan
 * rettelsen ikke parkeres, skal det siges **med det samme** — ikke opdages
 * ved synkroniseringen, hvor teksten for længst er væk fra skærmen.
 */
function skrivKoe() {
  try {
    localStorage.setItem(KOE_NOEGLE, JSON.stringify(koen));
    return true;
  } catch {
    return false;
  }
}

/** Kun MINE rækker. En kø må ikke kunne afspilles ind i en anden konto. */
function minKoe() {
  const mig = state.user && state.user.id;
  return koen.filter((k) => k.bruger === mig);
}

const antalIKoe = () => minKoe().length;
const antalKonflikter = () => minKoe().filter((k) => k.konflikt).length;

/**
 * Parkér en rettelse.
 *
 * `ifUpdatedAt` sættes KUN første gang. Det stempel er »den udgave, jeg
 * skrev ovenpå«, og det er dét, konfliktvagten skal måle imod — bliver det
 * skubbet frem ved hver ny rettelse, ender vagten med at sammenligne med sig
 * selv og siger god for alt.
 */
function parkér(note) {
  const mig = state.user && state.user.id;
  const gammel = koen.find((k) => k.id === note.id && k.bruger === mig);
  if (gammel) {
    gammel.title = note.title;
    gammel.body = note.body;
    gammel.at = Date.now();
    gammel.konflikt = false;
  } else {
    koen.push({
      id: note.id,
      bruger: mig,
      title: note.title,
      body: note.body,
      fra: note.updatedAt,
      at: Date.now(),
      konflikt: false,
    });
  }
  if (!skrivKoe()) {
    // Rul tilbage: en kø, der siger den har gemt noget, den ikke har, er
    // værre end ingen kø.
    if (!gammel) koen.pop();
    toast('There is no room to park this change on the device. Copy the text somewhere safe.');
    return false;
  }
  visKoeBaand();
  return true;
}

function fjernFraKoe(id) {
  const mig = state.user && state.user.id;
  koen = koen.filter((k) => !(k.id === id && k.bruger === mig));
  skrivKoe();
  visKoeBaand();
}

/** Køen tømmes ved log ud - som cachen. Den hører til den, der skrev den. */
function ryddKoe() {
  koen = [];
  try { localStorage.removeItem(KOE_NOEGLE); } catch { /* ingenting at rydde */ }
}

/* ------------------------------------------------------ synkronisering */

let synkroniserer = false;

/**
 * Sender det, der venter. Kaldes ved opstart og når nettet kommer igen.
 *
 * Én ad gangen med vilje: rækkefølgen er brugerens egen, og et parallelt
 * bundt ville ramme serveren i tilfældig orden — hvilket betyder noget, hvis
 * to af rettelserne hører til den samme side og dens underside.
 */
async function synkKoe(stille) {
  if (synkroniserer || !state.user) return { sendt: 0, konflikter: 0 };
  const venter = minKoe().filter((k) => !k.konflikt);
  if (!venter.length) return { sendt: 0, konflikter: 0 };

  synkroniserer = true;
  let sendt = 0;
  let konflikter = 0;
  try {
    for (const k of venter) {
      try {
        await api('PATCH', `/api/v1/notes/${k.id}`, {
          title: k.title, body: k.body, ifUpdatedAt: k.fra,
        });
        fjernFraKoe(k.id);
        sendt++;
      } catch (ex) {
        if (ex.offline) break;              // stadig uden net - proev senere
        if (ex.status === 409) {
          k.konflikt = true;
          skrivKoe();
          konflikter++;
          continue;
        }
        if (ex.status === 404) {
          /*
           * Noten findes ikke mere - slettet et andet sted, mens rettelsen
           * laa i lommen. Raekken bliver LIGGENDE og markeret: teksten er
           * det eneste, der er tilbage af den, og at kaste den vaek ville
           * vaere at slette noget, brugeren har skrevet.
           */
          k.konflikt = true;
          k.vaek = true;
          skrivKoe();
          konflikter++;
          continue;
        }
        break;                               // noget andet er galt - stop
      }
    }
  } finally {
    synkroniserer = false;
  }

  visKoeBaand();
  if (sendt && !stille) {
    toast(sendt === 1 ? 'Your change from offline was saved.'
      : `${sendt} changes from offline were saved.`);
  }
  if (konflikter) {
    toast(konflikter === 1 ? 'One change could not be saved — open it to decide.'
      : `${konflikter} changes could not be saved — open them to decide.`,
    { label: 'Show', run: () => visKoePanel() });
  }
  // Er der stadig noget, og er vi online, saa proev igen om lidt.
  if (antalIKoe() > antalKonflikter() && navigator.onLine) setTimeout(() => synkKoe(true), 15000);
  return { sendt, konflikter };
}

/* ------------------------------------------------------------- båndet */

/**
 * Ét bånd, to tilstande.
 *
 * Offline-båndet fandtes i forvejen (F14); det her lægger tallet til, så man
 * kan se, at der ER noget at vente på. En prik, der bare siger »offline«,
 * fortæller ikke, om det man skrev, er i sikkerhed.
 */
function visKoeBaand() {
  const b = document.getElementById('offlineBaand');
  if (!b) return;
  const venter = antalIKoe();
  const strid = antalKonflikter();
  const tekst = b.querySelector('.baand-tekst');
  if (!tekst) return;

  if (strid) {
    b.hidden = false;
    b.classList.add('har-strid');
    tekst.innerHTML = `${strid} change${strid === 1 ? '' : 's'} could not be saved — `
      + 'the page was changed somewhere else. '
      + '<button class="linkbtn" id="koeVis">Decide what to keep</button>';
    const knap = document.getElementById('koeVis');
    if (knap) knap.addEventListener('click', () => visKoePanel());
    return;
  }
  b.classList.remove('har-strid');
  if (venter) {
    b.hidden = false;
    tekst.textContent = state.offline
      ? `Offline — ${venter} change${venter === 1 ? '' : 's'} waiting. They are saved on this device and sent when you are back.`
      : `Sending ${venter} change${venter === 1 ? '' : 's'}…`;
    return;
  }
  if (state.offline) {
    b.hidden = false;
    tekst.textContent = 'Offline — showing what was loaded last.';
    return;
  }
  b.hidden = true;
}

/* ------------------------------------------------------------- panelet */

/**
 * Konflikterne, én ad gangen, med begge tekster.
 *
 * **Begge udgaver skal kunne SES**, før man vælger. Et valg mellem »min« og
 * »deres« uden at kunne læse dem er ikke et valg — og det er den eneste
 * skærm i appen, hvor et forkert klik koster noget, der ikke kan hentes
 * tilbage.
 */
async function visKoePanel() {
  const gammel = document.getElementById('koePanel');
  if (gammel) { gammel.remove(); return; }
  const strid = minKoe().filter((k) => k.konflikt);
  if (!strid.length) return;

  const host = document.createElement('div');
  host.className = 'modal';
  host.id = 'koePanel';
  host.innerHTML = `<div class="modal-kort">
      <div class="modal-top">
        <h2>Changes that could not be saved</h2>
        <button class="iconbtn" id="koeLuk" aria-label="Close">${icon('luk', 16)}</button>
      </div>
      <div class="modal-krop" id="koeKrop"><p class="meta saetning">Loading…</p></div>
    </div>`;
  document.body.appendChild(host);

  const luk = () => { host.remove(); document.removeEventListener('keydown', paaTast); };
  const paaTast = (e) => { if (e.key === 'Escape') { e.preventDefault(); luk(); } };
  document.addEventListener('keydown', paaTast);
  host.querySelector('#koeLuk').addEventListener('click', luk);
  host.addEventListener('click', (e) => { if (e.target === host) luk(); });

  const krop = host.querySelector('#koeKrop');

  async function tegn() {
    const liste = minKoe().filter((k) => k.konflikt);
    if (!liste.length) { luk(); return; }

    const dele = [];
    for (const k of liste) {
      let deres = null;
      if (!k.vaek) {
        try { deres = (await api('GET', `/api/v1/notes/${k.id}`)).note; } catch { deres = null; }
      }
      dele.push(`<div class="strid" data-strid="${esc(k.id)}">
        <h3>${esc((deres && deres.title) || k.title || 'Untitled')}</h3>
        ${k.vaek ? `<p class="meta saetning"><strong>That page has been deleted</strong> since you
          wrote this. Your text is below — copy what you need before you discard it.</p>` : `
          <p class="meta saetning">Changed somewhere else while your version waited on this
          device. Written offline ${esc(visTid(Math.floor(k.at / 1000)))}.</p>`}
        <div class="strid-side">
          <h4>Yours, from this device</h4>
          <pre>${esc((k.body || '').slice(0, 4000))}</pre>
        </div>
        ${deres ? `<div class="strid-side">
          <h4>What is on the server now</h4>
          <pre>${esc((deres.body || '').slice(0, 4000))}</pre>
        </div>` : ''}
        <div class="btnrow">
          ${k.vaek ? '' : `<button class="btn primary" data-behold="${esc(k.id)}">Keep mine</button>
          <button class="btn" data-aabn="${esc(k.id)}">Open the page</button>`}
          <button class="btn ghost danger" data-kassér="${esc(k.id)}">Discard mine</button>
        </div>
      </div>`);
    }
    krop.innerHTML = dele.join('');

    krop.querySelectorAll('[data-behold]').forEach((el) => {
      el.addEventListener('click', async () => {
        const k = koen.find((x) => x.id === el.dataset.behold);
        if (!k) return;
        el.disabled = true;
        try {
          // UDEN `ifUpdatedAt`: det er præcis dét, »behold min« betyder, og
          // brugeren har set den anden tekst, før han valgte.
          await api('PATCH', `/api/v1/notes/${k.id}`, { title: k.title, body: k.body });
          fjernFraKoe(k.id);
          toast('Your version was saved.');
          if (editor.note && editor.note.id === k.id) await aabnNote(k.id);
          await tegn();
        } catch (ex) { toast(ex.message); el.disabled = false; }
      });
    });
    krop.querySelectorAll('[data-kassér]').forEach((el) => {
      el.addEventListener('click', () => {
        if (!confirm('Discard your offline version?\n\nThe text is only on this device — '
          + 'it cannot be brought back.')) return;
        fjernFraKoe(el.dataset.kassér);
        tegn();
      });
    });
    krop.querySelectorAll('[data-aabn]').forEach((el) => {
      el.addEventListener('click', () => { luk(); aabnNote(el.dataset.aabn); });
    });
  }

  await tegn();
}

/* ---- p14_klip.js ---- */
/*
 * F18 - »Save to Sagu«: bogmærket, der gemmer en side som en note.
 *
 * ── Hvad Andreas bad om ───────────────────────────────────────────────────
 *
 * »Kan du lave et javascript som jeg kan gemme direkte i sagu på samme måde
 * som ServiceNowMarkdown. Det skal lægges som et punkt under indstillinger så
 * det er let at finde. man skal også kunne vælge projekt og evt tag«
 * (2026-08-21). »Projekt« er en **notesbog** i Sagu.
 *
 * ── Bogmærket er skrevet som en RIGTIG funktion ───────────────────────────
 *
 * `klipFunktion` herunder er almindelig, læsbar kode, og bogmærket bygges af
 * dens egen `toString()`. Alternativet - en streng med kode i - kan ikke
 * læses, ikke `node --check`'es og ikke rettes uden at tælle
 * anførselstegn. Build'et minificerer ikke, så det, man læser her, er præcis
 * det, der havner i bogmærket.
 *
 * ── Nøglen er `capture`, og det er ikke en detalje ────────────────────────
 *
 * Et bogmærke ligger i klartekst i browserens bogmærkeliste og bliver
 * synkroniseret rundt. Nøglen i det skal derfor være den svageste, der kan
 * gøre arbejdet: `capture` kan lægge noget NYT ind og læse **ingenting**.
 * Mister man maskinen, kan bogmærket ikke bruges til at hente arkivet ud.
 * Derfor laver ruden altid en `capture`-nøgle - man kan ikke vælge en bredere.
 *
 * ── Og hvorfor det er ét kald til `/api/v1/capture` ───────────────────────
 *
 * Ingen ny rute, intet nyt format. Bogmærket er bare endnu en klient til det
 * API, iPhone-genvejene allerede bruger (F9) - så er der ét sted, der tager
 * imod tekst, og én scope-tabel, der afgør hvad den må.
 */

/**
 * Selve bogmærket. Kører på en FREMMED side og må ikke antage noget om den.
 *
 * Alt, den har brug for, kommer i `k`: adressen, nøglen, notesbogen og
 * mærket. Ingen globale variabler fra Sagu findes derovre.
 */
function klipFunktion(k) {
  var d = document;

  /* Markeringen, hvis der er en - ellers sidens hovedindhold. Det man har
     streget under, er det man mente. */
  var valg = window.getSelection();
  var rod = null;
  if (valg && !valg.isCollapsed && String(valg).trim().length > 2) {
    rod = d.createElement('div');
    for (var i = 0; i < valg.rangeCount; i++) rod.appendChild(valg.getRangeAt(i).cloneContents());
  } else {
    rod = d.querySelector('article') || d.querySelector('main') || d.body;
  }

  var UD = { SCRIPT: 1, STYLE: 1, NOSCRIPT: 1, IFRAME: 1, SVG: 1, NAV: 1, FOOTER: 1, FORM: 1 };
  var linjer = [];

  function tekst(n) {
    var s = '';
    for (var i = 0; i < n.childNodes.length; i++) {
      var b = n.childNodes[i];
      if (b.nodeType === 3) s += b.nodeValue;
      else if (b.nodeType === 1 && !UD[b.tagName]) {
        var t = b.tagName;
        if (t === 'BR') s += ' ';
        else if (t === 'CODE') s += '`' + tekst(b) + '`';
        else if (t === 'STRONG' || t === 'B') s += '**' + tekst(b) + '**';
        else if (t === 'EM' || t === 'I') s += '*' + tekst(b) + '*';
        else if (t === 'A' && b.getAttribute('href')) {
          var h = b.href || b.getAttribute('href');
          var inde = tekst(b).trim();
          s += inde ? '[' + inde + '](' + h + ')' : h;
        } else s += tekst(b);
      }
    }
    return s.replace(/[ \t ]+/g, ' ');
  }

  function skriv(s) {
    s = String(s || '').replace(/\s+/g, ' ').trim();
    if (s) linjer.push(s);
  }

  function gaa(n, dybde) {
    if (dybde > 40) return;
    for (var i = 0; i < n.childNodes.length; i++) {
      var b = n.childNodes[i];
      if (b.nodeType === 3) { skriv(b.nodeValue); continue; }
      if (b.nodeType !== 1 || UD[b.tagName]) continue;
      var t = b.tagName;
      if (/^H[1-6]$/.test(t)) skriv(new Array(Number(t[1]) + 1).join('#') + ' ' + tekst(b));
      else if (t === 'P') skriv(tekst(b));
      /* En LISTE er ÉN blok. Skrev man hvert punkt for sig med en tom linje
         imellem, blev en nummereret liste til fem lister, der hver begyndte
         paa 1 - maalt paa en rigtig side. */
      else if (t === 'UL' || t === 'OL') linjer.push(liste(b, t === 'OL', ''));
      else if (t === 'BLOCKQUOTE') skriv('> ' + tekst(b));
      else if (t === 'PRE') linjer.push('```\n' + (b.textContent || '').trim() + '\n```');
      else if (t === 'HR') linjer.push('---');
      /* Og en TABEL er ÉN blok med en skillelinje under foerste raekke -
         ellers er det slet ikke en tabel, men en raekke loese streger. */
      else if (t === 'TABLE') { var tb = tabel(b); if (tb) linjer.push(tb); }
      else gaa(b, dybde + 1);
    }
  }

  function liste(n, nummereret, indryk) {
    var ud = [];
    var nr = 1;
    for (var i = 0; i < n.children.length; i++) {
      var li = n.children[i];
      if (li.tagName !== 'LI') continue;
      /* Underlister tages for sig og rykkes ind - saa overlever et
         hierarki turen, i stedet for at blive fladet ud. */
      var under = [];
      for (var j = 0; j < li.children.length; j++) {
        var u = li.children[j];
        if (u.tagName === 'UL' || u.tagName === 'OL') { under.push(u); u.remove(); }
      }
      var linje = indryk + (nummereret ? (nr++) + '. ' : '- ') + tekst(li).trim();
      if (linje.trim() !== indryk.trim() + (nummereret ? '.' : '-')) ud.push(linje);
      for (var m = 0; m < under.length; m++) {
        ud.push(liste(under[m], under[m].tagName === 'OL', indryk + '  '));
      }
    }
    return ud.join('\n');
  }

  function tabel(n) {
    var raekker = n.querySelectorAll('tr');
    if (!raekker.length) return '';
    var ud = [];
    for (var i = 0; i < raekker.length; i++) {
      var celler = [];
      var c = raekker[i].children;
      for (var j = 0; j < c.length; j++) celler.push(tekst(c[j]).replace(/\|/g, '\\|').trim());
      if (!celler.length) continue;
      ud.push('| ' + celler.join(' | ') + ' |');
      if (ud.length === 1) ud.push('|' + new Array(celler.length + 1).join(' --- |'));
    }
    return ud.length > 1 ? ud.join('\n') : '';
  }

  gaa(rod, 0);

  var titel = (d.title || location.hostname).replace(/\s+/g, ' ').trim().slice(0, 180);
  /* Mærket skal stå i FØRSTE linje - det er dér, capture læser det (F9). */
  var foerste = titel + (k.tag ? ' #' + k.tag : '');
  var krop = linjer.join('\n\n').slice(0, 100000);
  var tekstUd = foerste + '\n\n[' + titel + '](' + location.href + ')\n\n' + krop;

  var adr = k.base + '/api/v1/capture';
  if (k.notesbog) adr += '?notebook=' + encodeURIComponent(k.notesbog);

  /* Sidens adresse sendes OGSAA for sig (`source`): er qlk forbundet, renser
     Sagu den for sporing (utm_ og venner) - kun den, og kun hvor den staar
     ordret i teksten (v98). Svarer qlk ikke, gemmes den uaendret. */
  fetch(adr, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + k.noegle },
    body: JSON.stringify({ text: tekstUd, source: location.href }),
  }).then(function (r) {
    return r.json().catch(function () { return {}; });
  }).then(function (svar) {
    if (svar && svar.note) sig('Saved to Sagu');
    else sig((svar && svar.message) || 'Sagu said no — check the key');
  }).catch(function () {
    sig('Could not reach Sagu');
  });

  /* Et svar man kan SE. En knap, der gør noget usynligt, prøver man igen. */
  function sig(besked) {
    var e = d.createElement('div');
    e.textContent = besked;
    e.style.cssText = 'position:fixed;z-index:2147483647;top:16px;right:16px;padding:10px 14px;'
      + 'border-radius:8px;background:#1c1a17;color:#e8e2d8;font:14px/1.3 system-ui,sans-serif;'
      + 'box-shadow:0 8px 24px rgba(0,0,0,.4)';
    d.body.appendChild(e);
    setTimeout(function () { e.remove(); }, 2600);
  }
}

/**
 * Bogmærkets adresse, bygget af funktionen selv.
 *
 * `encodeURIComponent` om det hele: en bogmærke-URL må ikke indeholde `"`
 * eller mellemrum i visse browsere, og koden her er fuld af begge dele.
 */
function byggKlip(konfig) {
  const kode = `(${klipFunktion.toString()})(${JSON.stringify(konfig)})`;
  return `javascript:${encodeURIComponent(kode)}`;
}

/* ---- p15_faner.js ---- */
'use strict';
/*
 * Sagu - noter i faner (F35).
 *
 * »er det muligt at lave i sagu at man kan have flere noter åbne i tabs som
 * det fx er muligt at gøre i notion« (Andreas, 2026-09-15). Og bagefter:
 * »en fane skal bare kunne indeholde noter. ja fanerne må gerne blive husket
 * og det skal kun være på computeren. det er for småt på telefonen«.
 *
 * ── Hvorfor faner INDE i appen og ikke browserens ─────────────────────────
 *
 * På Mac'en kører Sagu som installeret app, og dér er der ingen fanelinje:
 * `⌘↵` sendte noten ud i browseren. Og hver browserfane er hele appen én gang
 * til - eget opslag, egen opfriskning, og en offline-kø i localStorage, som to
 * kopier kan skrive oven i hinanden.
 *
 * ── Én editor, ikke én pr. fane ───────────────────────────────────────────
 *
 * En fane er et NOTE-ID, en titel og en rulleposition. At skifte fane er
 * `aabnNote()`, præcis som at klikke i træet - og den gemmer i forvejen den
 * ventende rettelse, før den går videre. Så skal gemningen, konfliktvagten og
 * offline-køen ikke kende til faner, og der kan aldrig stå to editorer på den
 * samme tekst.
 *
 * ── Hvad et klik gør ──────────────────────────────────────────────────────
 *
 *  - Et almindeligt klik på en note skifter indholdet i DEN AKTIVE fane - som
 *    i Notion. Står noten allerede i en fane, skiftes der til den i stedet.
 *  - ⌘/Ctrl-klik og midterklik lægger noten i en ny fane I BAGGRUNDEN, som
 *    browseren gør med et link. Man bliver, hvor man er.
 *  - **I træet er ⌘/Ctrl-klik »vælg flere«** - det har Andreas selv bedt om
 *    (se `bindTrae`). Dér er det ⌥/Alt-klik eller midterklik. ⌥ virker
 *    overalt, for på en Mac-trackpad findes der ingen midterknap, og træet
 *    har ingen menu at lægge punktet i.
 *  - Adressen (`#note-<id>` fra et link eller en genindlæsning) åbner i en NY
 *    fane: den må ikke skifte en fane ud, man ikke kan se, man står i.
 *
 * ── Kun på computeren, og kun i hovedvinduet ──────────────────────────────
 *
 * Under 900 px er der ikke plads, og et poppet-ud vindue (`?solo=1`) ER én
 * note. Dér opfører alt sig som før - også ⌘↵, der stadig åbner en
 * browserfane.
 *
 * ── Husket pr. ENHED og pr. bruger ────────────────────────────────────────
 *
 * Hvad man har åbent, hører til skærmen foran én, ligesom de foldede
 * notesbøger (`editor.foldede`). Nøglen bærer bruger-id'et: to konti i samme
 * browser må ikke se hinandens fanetitler - en titel er tit hele indholdet.
 *
 * Ved opstart er INGEN fane aktiv. Ellers ville det første klik efter en
 * genstart skifte en fane ud, som man ikke engang har set, at man »stod i«.
 */

const NOTE_ID_RE = /^[a-f0-9]{32}$/;

const noteFaner = {
  liste: [],        // [{ id, titel, ikon, mine, rul }]
  aktiv: null,      // id'et, et almindeligt klik skifter ud
  bruger: null,     // hvis faner der er læst ind
  rulTil: null,     // rullepositionen, der skal genskabes efter indlæsningen
  maade: null,      // engangsflag til den næste `aabnNote` ('ny')
  lytter: false,    // er vinduesbredde-lytteren sat?
};

/** Er der faner i DET HER vindue lige nu? */
function noteFanerAktive() {
  return !!state.user && !soloVindue() && !smalSkaerm();
}

function noteFaneNoegle() {
  return `sagu_faner:${state.user.id}`;
}

/* ------------------------------------------------------------ ren logik */

/*
 * De tre funktioner herunder rører hverken DOM, `state` eller localStorage -
 * de får fanerne ind og retter i dem. Så kan prøven køre den kode, der
 * udgives (tests/faner.test.mjs).
 *
 * maade: 'her'      skift den aktive fane ud (eller lav den første)
 *        'ny'       en ny fane, og gå til den
 *        'baggrund' en ny fane, men bliv hvor du er
 */
function placerNoteFane(f, id, maade, info) {
  const i = info || {};
  const findes = f.liste.find((t) => t.id === id);
  if (findes) {
    if (i.titel !== undefined) findes.titel = i.titel;
    if (i.ikon !== undefined) findes.ikon = i.ikon;
    if (i.mine) findes.mine = true;
    if (maade !== 'baggrund') f.aktiv = id;
    return findes;
  }
  const post = { id, titel: i.titel || '', ikon: i.ikon || null, mine: !!i.mine, rul: 0 };
  const aktivPlads = f.liste.findIndex((t) => t.id === f.aktiv);
  if (maade === 'her' && aktivPlads > -1) {
    f.liste[aktivPlads] = post;
    f.aktiv = id;
    return post;
  }
  // En ny fane lægger sig SIDST. Lagde den sig lige efter den aktive, ville
  // tre noter ⌘-klikket i træk stå i omvendt rækkefølge.
  f.liste.push(post);
  if (maade !== 'baggrund') f.aktiv = id;
  return post;
}

/** Fanen, der tager over, når `id` lukkes: den til højre, ellers til venstre. */
function naboNoteFane(f, id) {
  const i = f.liste.findIndex((t) => t.id === id);
  if (i < 0) return null;
  return f.liste[i + 1] || f.liste[i - 1] || null;
}

function fjernNoteFane(f, id) {
  const nabo = naboNoteFane(f, id);
  f.liste = f.liste.filter((t) => t.id !== id);
  if (f.aktiv === id) f.aktiv = nabo ? nabo.id : null;
  return nabo;
}

/* ------------------------------------------------------------- lagring */

function laesNoteFaner() {
  noteFaner.bruger = state.user.id;
  noteFaner.liste = [];
  noteFaner.aktiv = null;
  try {
    const raa = JSON.parse(localStorage.getItem(noteFaneNoegle()) || '[]');
    if (Array.isArray(raa)) {
      const set = new Set();
      for (const t of raa) {
        // Det, der står i lageret, er ikke til at stole på: en gammel udgave,
        // en hånd i DevTools. Et id, der ikke ligner et id, kommer aldrig i
        // en adresse.
        if (!t || !NOTE_ID_RE.test(t.id) || set.has(t.id)) continue;
        set.add(t.id);
        noteFaner.liste.push({
          id: t.id,
          titel: String(t.titel || ''),
          ikon: t.ikon ? String(t.ikon) : null,
          mine: !!t.mine,
          rul: Number(t.rul) || 0,
        });
      }
    }
  } catch { /* privat tilstand eller rod i lageret - så begynder vi forfra */ }
}

function gemNoteFaner() {
  if (!state.user || noteFaner.bruger !== state.user.id) return;
  try {
    localStorage.setItem(noteFaneNoegle(), JSON.stringify(noteFaner.liste));
  } catch { /* privat tilstand */ }
}

/** Kaldes, når skallen tegnes - efter et login, og ved opstart. */
function klargoerNoteFaner() {
  if (!state.user) return;
  if (noteFaner.bruger !== state.user.id) laesNoteFaner();
  /*
   * Et vindue, der bliver smallere end 900 px, skal miste bjælken med det
   * samme. Lytteren sættes HER og ikke øverst i filen: delene samles
   * alfabetisk, og `p15_` kommer FØR `p1_core` - `SMAL_SKAERM` findes ikke
   * endnu, når filens egen top køres (appen startede sort første gang).
   */
  if (!noteFaner.lytter) {
    noteFaner.lytter = true;
    window.matchMedia(`(max-width: ${SMAL_SKAERM}px)`).addEventListener('change', () => tegnNoteFaner(null));
  }
  tegnNoteFaner();
}

/* ----------------------------------------------------- når noter åbnes */

/** Rullepositionen for den note, man er ved at forlade. */
function gemNoteFaneRul() {
  if (state.view !== 'note' || !state.openNote) return;
  const t = noteFaner.liste.find((x) => x.id === state.openNote);
  // `rulletNed()`, ikke `window.scrollY`: under 900 px er det body, der ruller.
  if (t) t.rul = Math.round(rulletNed());
}

function infoFraTrae(id) {
  const n = (state.tree || []).find((x) => x.id === id);
  return n ? { titel: n.title, ikon: n.icon, mine: true } : {};
}

/**
 * Kaldes af `aabnNote()` - FØR hentningen. Den eneste vej ind i en fane for
 * alt, der åbner noten i det vindue, man står i.
 */
function noteFaneVedAabning(id) {
  const maade = noteFaner.maade || 'her';
  noteFaner.maade = null;
  if (!noteFanerAktive()) return;
  gemNoteFaneRul();
  const fandtes = noteFaner.liste.find((t) => t.id === id);
  noteFaner.rulTil = fandtes ? fandtes.rul : null;
  placerNoteFane(noteFaner, id, maade, infoFraTrae(id));
  gemNoteFaner();
  tegnNoteFaner(id);
}

/** Kaldes, når noten ER hentet og tegnet. */
function noteFaneEfterIndlaesning(note) {
  if (!noteFanerAktive() || !note) return;
  const t = noteFaner.liste.find((x) => x.id === note.id);
  if (t) {
    t.titel = note.title || '';
    t.ikon = note.icon || null;
    t.mine = !!note.mine;
    gemNoteFaner();
  }
  tegnNoteFaner();
  const rul = noteFaner.rulTil;
  noteFaner.rulTil = null;
  // Kun når man vender TILBAGE til en fane. En note, man lige har åbnet,
  // begynder, hvor den altid har gjort.
  if (!rul) return;
  /*
   * Noten er allerede tegnet (`tegnSide()` er synkron for en note), så der
   * rulles med det samme. IKKE i en `requestAnimationFrame`: den kører
   * slet ikke i et vindue, der ikke vises, og så landede man i toppen.
   *
   * Og to gange, hvilket ikke er nervøsitet. Den første rulning folder
   * tællerne i topbaren sammen (`body.rullet`), bjælken bliver 96 px
   * lavere, og browseren flytter rullepositionen med - man landede præcis
   * så meget for højt oppe. Målt: gemt 1200, genskabt 1104. Anden gang står
   * bjælken, som den stod, da positionen blev gemt.
   */
  rulTil(rul);
  setTimeout(() => {
    if (state.openNote !== note.id) return;
    if (Math.abs(rulletNed() - rul) > 2) rulTil(rul);
  }, 60);
}

/** Hentningen fejlede. En note, der er væk, skal ikke blive stående i en fane. */
function noteFaneFejl(id, ex) {
  // KUN 404. Uden net er noten ikke væk - den kan bare ikke nås lige nu.
  if (!ex || ex.status !== 404) return;
  if (!noteFaner.liste.some((t) => t.id === id)) return;
  fjernNoteFane(noteFaner, id);
  gemNoteFaner();
  tegnNoteFaner();
}

/**
 * ⌘/Ctrl-klik, ⌥-klik, midterklik og ⌘↵ i søgefeltet: en ny fane i baggrunden.
 *
 * Uden faner (telefon, sidevindue) gør den det, ⌘↵ altid har gjort.
 */
function aabnIBaggrunden(id, titel) {
  if (!NOTE_ID_RE.test(String(id))) return;
  if (!noteFanerAktive()) { window.open(`#note-${id}`, '_blank'); return; }
  // Står man i en note, der endnu ikke er en fane (vinduet var smalt, da den
  // blev åbnet), skal den med først - ellers forsvinder den, man står i.
  if (state.view === 'note' && state.openNote
      && !noteFaner.liste.some((t) => t.id === state.openNote)) {
    placerNoteFane(noteFaner, state.openNote, 'ny', editor.note
      ? { titel: editor.note.title, ikon: editor.note.icon, mine: editor.note.mine }
      : infoFraTrae(state.openNote));
  }
  const info = infoFraTrae(id);
  if (info.titel === undefined && titel) info.titel = titel;
  const fandtes = noteFaner.liste.some((t) => t.id === id);
  placerNoteFane(noteFaner, id, 'baggrund', info);
  gemNoteFaner();
  tegnNoteFaner();
  // En ny fane ER sit eget spor - den dukker op i bjælken. Stod noten der i
  // forvejen, sker der intet at se, og så skal det siges.
  if (fandtes) toast('Already open in a tab.');
}

/** Adressen åbner i en NY fane - se toppen af filen. */
function aabnNoteFraAdresseIFane(id) {
  if (noteFanerAktive()) noteFaner.maade = 'ny';
  aabnNote(id);
}

/* ------------------------------------------------------ lukke og skifte */

function lukNoteFane(id) {
  const vises = state.view === 'note' && state.openNote === id;
  const nabo = fjernNoteFane(noteFaner, id);
  gemNoteFaner();
  if (!vises) { tegnNoteFaner(); return; }
  if (nabo) aabnNote(nabo.id);
  else gaaTil('search');
}

/** `,` og `.` - forrige og næste fane, rundt i ring. */
function skiftNoteFane(retning) {
  const l = noteFaner.liste;
  if (!l.length) return;
  const nu = state.view === 'note' ? state.openNote : noteFaner.aktiv;
  const i = l.findIndex((t) => t.id === nu);
  const naeste = i < 0 ? l[0] : l[(i + retning + l.length) % l.length];
  if (naeste && naeste.id !== (state.view === 'note' ? state.openNote : null)) aabnNote(naeste.id);
}

/**
 * Titlen i fanen følger titelfeltet, mens man skriver - uden at tegne
 * bjælken om for hvert tastetryk.
 */
function opdaterNoteFaneTitel(id, titel) {
  const t = noteFaner.liste.find((x) => x.id === id);
  if (!t) return;
  t.titel = titel;
  gemNoteFaner();
  const el = document.querySelector(`#noteFaner [data-fane="${id}"] .notefane-titel`);
  if (el) el.textContent = titel.trim() || 'Untitled';
}

/**
 * Træet er hentet: titler og ikoner opfriskes, og MINE noter, der ikke står
 * der længere, er slettet et sted - i menuen, med notesbogen, i en markering.
 *
 * Kun efter en hentning, der LYKKEDES, og ikke offline: træet fra cachen er
 * gammelt, og en tom liste efter en fejl ville lukke alle faner på én gang.
 * En note, der er delt med én, står aldrig i træet; den fanges af 404'eren i
 * `noteFaneFejl`.
 */
function ryddNoteFaner() {
  if (!state.user || noteFaner.bruger !== state.user.id || !noteFaner.liste.length) return;
  if (state.offline) return;
  const kendte = new Map((state.tree || []).map((n) => [n.id, n]));
  let aendret = false;
  noteFaner.liste = noteFaner.liste.filter((t) => {
    const n = kendte.get(t.id);
    if (n) {
      if (t.titel !== n.title || t.ikon !== (n.icon || null) || !t.mine) {
        t.titel = n.title;
        t.ikon = n.icon || null;
        t.mine = true;
        aendret = true;
      }
      return true;
    }
    if (!t.mine) return true;
    aendret = true;
    if (noteFaner.aktiv === t.id) noteFaner.aktiv = null;
    return false;
  });
  if (!aendret) return;
  gemNoteFaner();
  tegnNoteFaner();
}

/* ------------------------------------------------------------- bjælken */

function noteFaneTitel(t) {
  const n = (typeof editor === 'object' && editor.note && editor.note.id === t.id) ? editor.note.title : t.titel;
  return String(n || '').trim() || 'Untitled';
}

/**
 * Tegner OG binder sit eget element - aldrig `shellHtml()` (docs/regler/flade.md).
 *
 * `visesId` er noten, der er PAA VEJ ind: `aabnNote()` tegner bjaelken, foer
 * `state.openNote` er skiftet, og uden den lyste den forrige fane, mens den
 * nye hentede.
 */
function tegnNoteFaner(visesId) {
  const host = document.getElementById('noteFaner');
  if (!host) return;
  if (!noteFanerAktive() || !noteFaner.liste.length) {
    host.hidden = true;
    host.innerHTML = '';
    return;
  }
  const vises = visesId || (state.view === 'note' ? state.openNote : null);
  host.hidden = false;
  host.innerHTML = noteFaner.liste.map((t) => {
    const titel = noteFaneTitel(t);
    const klasser = ['notefane'];
    if (t.id === vises) klasser.push('vises');
    else if (t.id === noteFaner.aktiv) klasser.push('aktiv');
    return `<div class="${klasser.join(' ')}" data-fane="${esc(t.id)}" role="tab"
        aria-selected="${t.id === vises ? 'true' : 'false'}">
      <button class="notefane-knap" data-faneaabn="${esc(t.id)}" title="${esc(titel)}">
        ${t.ikon ? `<span class="notefane-ikon">${esc(t.ikon)}</span>` : icon('notes', 14)}
        <span class="notefane-titel">${esc(titel)}</span>
      </button>
      <button class="notefane-luk" data-faneluk="${esc(t.id)}" aria-label="Close ${esc(titel)}"
        title="Close tab (W)">${icon('luk', 12)}</button>
    </div>`;
  }).join('');

  host.querySelectorAll('[data-faneaabn]').forEach((el) => {
    el.addEventListener('click', () => aabnNote(el.dataset.faneaabn));
  });
  host.querySelectorAll('[data-faneluk]').forEach((el) => {
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      lukNoteFane(el.dataset.faneluk);
    });
  });
  host.querySelectorAll('.notefane').forEach((el) => {
    // Midterklik lukker - som i browseren. `mousedown` skal stoppes, ellers
    // slår Windows sin rulle-cirkel til.
    el.addEventListener('mousedown', (e) => { if (e.button === 1) e.preventDefault(); });
    el.addEventListener('auxclick', (e) => {
      if (e.button !== 1) return;
      e.preventDefault();
      lukNoteFane(el.dataset.fane);
    });
    el.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      visNoteFaneMenu(el.dataset.fane, e.clientX, e.clientY);
    });
  });

  // Den fane, man står i, skal kunne ses, også når bjælken er rullet.
  const valgt = host.querySelector('.notefane.vises');
  if (valgt) {
    const venstre = valgt.offsetLeft;
    const hoejre = venstre + valgt.offsetWidth;
    if (venstre < host.scrollLeft) host.scrollLeft = venstre;
    else if (hoejre > host.scrollLeft + host.clientWidth) host.scrollLeft = hoejre - host.clientWidth;
  }
}

/* ----------------------------------------------- højreklik på en fane */

/*
 * »kan du gøre så man kan højre klikke på en note i top notemenuen og poppe
 * den ud i nyt vindue?« (Andreas, 2026-10-06).
 *
 * Menuen hænger i <body> med `position: fixed` ved musen - en fane sidder i
 * en bjælke med `overflow-x: auto`, og en menu INDE i den ville blive skåret
 * af. Koordinaterne er klikkets egne, ikke et getBoundingClientRect() på en
 * flade, der glider (Beanledger v29); bagefter klemmes den ind i vinduet.
 *
 * »Open in its own window« er `popUdNote` - den samme som knappen i notens
 * hoved, med vinduesnavnet pr. note, så en note kun findes i ét sidevindue.
 * Fanen bliver stående: den er et bogmærke, ikke en editor, og to vinduer på
 * én note er allerede aftalen med knappen.
 */
function visNoteFaneMenu(id, x, y) {
  lukNoteFaneMenu();
  const t = noteFaner.liste.find((f) => f.id === id);
  if (!t) return;
  const andre = noteFaner.liste.length > 1;
  const host = document.createElement('div');
  host.className = 'usermenu fanemenu';
  host.id = 'noteFaneMenu';
  host.setAttribute('role', 'menu');
  host.innerHTML = `
    <button class="usermenu-item" data-fanegoer="vindue" role="menuitem">${icon('vindue', 16)}<span>Open in its own window</span></button>
    <button class="usermenu-item" data-fanegoer="luk" role="menuitem">${icon('luk', 16)}<span>Close tab</span></button>
    ${andre ? `<button class="usermenu-item" data-fanegoer="andre" role="menuitem">${icon('luk', 16)}<span>Close other tabs</span></button>` : ''}`;
  document.body.appendChild(host);

  // Klemmes ind i vinduet: højreklikker man på fanen yderst til højre, ville
  // menuen ellers stikke ud over kanten.
  const r = host.getBoundingClientRect();
  host.style.left = `${Math.max(8, Math.min(x, window.innerWidth - r.width - 8))}px`;
  host.style.top = `${Math.max(8, Math.min(y, window.innerHeight - r.height - 8))}px`;

  host.querySelectorAll('[data-fanegoer]').forEach((el) => {
    // SYNKRON: `window.open` skal køre i samme hop som klikket (se popUdNote).
    el.addEventListener('click', () => {
      const hvad = el.dataset.fanegoer;
      lukNoteFaneMenu();
      if (hvad === 'vindue') popUdNote({ id });
      else if (hvad === 'luk') lukNoteFane(id);
      else if (hvad === 'andre') lukAndreNoteFaner(id);
    });
  });
  const f = host.querySelector('button');
  if (f) f.focus({ preventScroll: true });

  const udenfor = (e) => { if (!host.contains(e.target)) lukNoteFaneMenu(); };
  const tast = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); lukNoteFaneMenu(); } };
  const vaek = () => lukNoteFaneMenu();
  // setTimeout, så det højreklik, der ÅBNEDE menuen, ikke lukker den igen.
  setTimeout(() => {
    if (!host.isConnected) return;
    document.addEventListener('mousedown', udenfor, true);
    document.addEventListener('contextmenu', udenfor, true);
  }, 0);
  document.addEventListener('keydown', tast, true);
  window.addEventListener('blur', vaek);
  window.addEventListener('resize', vaek);
  window.addEventListener('scroll', vaek, true);
  host._ryd = () => {
    document.removeEventListener('mousedown', udenfor, true);
    document.removeEventListener('contextmenu', udenfor, true);
    document.removeEventListener('keydown', tast, true);
    window.removeEventListener('blur', vaek);
    window.removeEventListener('resize', vaek);
    window.removeEventListener('scroll', vaek, true);
  };
}

function lukNoteFaneMenu() {
  const m = document.getElementById('noteFaneMenu');
  if (!m) return;
  if (m._ryd) m._ryd();
  m.remove();
}

/** Luk alle faner undtagen `id` - og gå til den, hvis man stod i en anden. */
function lukAndreNoteFaner(id) {
  noteFaner.liste = noteFaner.liste.filter((t) => t.id === id);
  if (noteFaner.aktiv !== id) noteFaner.aktiv = noteFaner.aktiv ? id : null;
  gemNoteFaner();
  if (state.view === 'note' && state.openNote !== id) aabnNote(id);
  else tegnNoteFaner();
}

/* ------------------------------------------- ⌘-klik og midterklik overalt */

/*
 * Hvilken note peger elementet på?
 *
 * Én lytter på hele dokumentet frem for en gren i hver af de ti handlere, der
 * åbner en note: favoritterne, sporet, listerne, søgningen, baglinks,
 * `[[links]]`, kommentarerne ... Den ellevte ville ellers mangle.
 *
 * Træet (`data-note`) er med for ⌥-klik og midterklik - ⌘-klik vælger dér.
 */
function noteMaalFraKlik(el, medTrae) {
  if (!el || !el.closest) return null;
  const vaelger = '[data-genvej],[data-aabn],[data-krumme],[data-udgivnote],a[href^="#note-"]'
    + (medTrae ? ',[data-note]' : '');
  const kilde = el.closest(vaelger);
  if (!kilde) return null;
  const d = kilde.dataset;
  const id = d.genvej || d.aabn || d.krumme || d.udgivnote || d.note
    || String(kilde.getAttribute('href') || '').replace(/^#note-/, '');
  if (!NOTE_ID_RE.test(id)) return null;
  const titelEl = kilde.querySelector('.omni-row-titel');
  const titel = (titelEl ? titelEl.textContent : (kilde.getAttribute('title') || kilde.textContent)) || '';
  return { id, titel: titel.trim().split('\n')[0].trim() };
}

document.addEventListener('click', (e) => {
  if (e.button !== 0 || e.shiftKey || !noteFanerAktive()) return;
  // ⌥ alene tager træet med; ⌘/Ctrl gør ikke - dér betyder det »vælg«.
  const alt = e.altKey && !e.metaKey && !e.ctrlKey;
  const mod = (e.metaKey || e.ctrlKey) && !e.altKey;
  if (!alt && !mod) return;
  const maal = noteMaalFraKlik(e.target, alt);
  if (!maal) return;
  // I fangst-fasen, så hverken linkets egen handler eller browserens nye
  // fane når at køre.
  e.preventDefault();
  e.stopPropagation();
  aabnIBaggrunden(maal.id, maal.titel);
}, true);

document.addEventListener('mousedown', (e) => {
  if (e.button === 1 && noteFanerAktive() && noteMaalFraKlik(e.target, true)) e.preventDefault();
}, true);

document.addEventListener('auxclick', (e) => {
  if (e.button !== 1 || !noteFanerAktive()) return;
  if (e.target.closest && e.target.closest('#noteFaner')) return;   // bjælken lukker selv
  const maal = noteMaalFraKlik(e.target, true);
  if (!maal) return;
  e.preventDefault();
  e.stopPropagation();
  aabnIBaggrunden(maal.id, maal.titel);
}, true);

/* ---- p16_dokument.js ---- */
'use strict';
/* Sagu - noten som ÉT dokument (v85).
 *
 * »I stedet for en masse elementer, saa skal den se alt tekst som et samlet
 * element, saa naar man klikker ind i en note, saa kan man bruge pilene til
 * at komme ned igennem hele noten og man kan vaelge hele noten« (Andreas,
 * 2026-09-24).
 *
 * ── Hvad der er det samme som foer ───────────────────────────────────────
 *
 * `body_md` er stadig sandheden, og noten tegnes af den samme `render()`.
 * Forskellen er, at HELE kroppen nu er ét `contenteditable` (`#dok`) i stedet
 * for et afsnit ad gangen. Piletaster, ⌘A, en markering over fem afsnit og
 * browserens egen fortryd (⌘Z) virker derfor, som man kender dem.
 *
 * ── Hvorfor en fejl stadig kun kan ramme den blok, man skriver i ──────────
 *
 * DESIGN.md sagde nej til ét `contenteditable` med den begrundelse, at hvert
 * tastetryk saa ville oversaette HELE noten tilbage. Det goer det ikke her:
 *
 *  - Hvert barn af `#dok` husker den markdown, det kom af (`dok.urort`).
 *  - En `MutationObserver` noterer, hvilke boern der er ROERT.
 *  - Ved sammensaetningen giver et uroert barn sin gamle markdown tilbage
 *    tegn for tegn; kun de roerte gaar gennem `tilMarkdown`.
 *
 * Og en blok, der ikke kan skrives tilbage til noejagtig sig selv (porten fra
 * F30, `kanRedigereRigt`), bliver en ØE: `contenteditable="false"`. Kode,
 * tabeller, streger og GitHub-kort er oeer. Et klik aabner dem raat som
 * foer - den gamle vej, `aabnBlok()`.
 *
 * ── Sikkerhedsnettet ──────────────────────────────────────────────────────
 *
 * Foer dokumentet gives fri, sammensaettes det én gang uden aendringer. Giver
 * det ikke praecis `body` tilbage, tegnes noten med blok-editoren i stedet,
 * og der skrives ikke et tegn (`dok.afvist`). Hellere den gamle editor end en
 * note, der aendrer sig af at blive aabnet.
 */

const DOK_MARKOER = '\uE002';

const dok = {
  el: null,           // #dok
  urort: new WeakMap(), // barn -> { md, gap, foerst, sidst, forrige }
  orig: new WeakMap(),  // barn -> { forrige, gap, foerst, sidst } fra optegningen - aendres aldrig
  roert: new Set(),   // boern, der er aendret siden sidste sammensaetning
  ramme: { foran: [], bagved: [], tom: '' },
  obs: null,
  grebTimer: null,
  afvist: null,       // note-id, dokumentet ikke kunne rundture
  udenfor: null,      // formaterings-element, hoejre pil lige er gaaet ud af
};

/* Elementer, der er en blok for sig. Alt andet paa oeverste niveau er tekst,
   som browseren har lagt dér (typisk efter man har slettet alt). */
const DOK_BLOKKE = new Set(['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6',
  'BLOCKQUOTE', 'UL', 'OL', 'PRE', 'TABLE', 'HR', 'SECTION', 'ARTICLE', 'FIGURE']);

/* Pynt, der aldrig maa skrives med tilbage som tekst. */
const DOK_PYNT = '.inlinekode-kopi, .kodeblok-top, .blok-greb, .blok-indsaet, .wikiforslag, .linkboble, .upload-venter';

/** Skal noten redigeres som ét dokument? */
function brugDokument(n) {
  if (!n || !maaRette(n)) return false;
  if (typeof saguRedigering === 'undefined' || !saguRedigering.sammensaet) return false;
  const p = state.prefs || {};
  if (p.classicEditor || p.editWhole) return false;
  if (editor.raaNote) return false;
  return dok.afvist !== n.id;
}

/** Staar dokumentet fremme lige nu? */
function dokAktiv() {
  return !!(dok.el && dok.el.isConnected);
}

function dokHarFokus() {
  return dokAktiv() && (document.activeElement === dok.el || dok.el.contains(document.activeElement));
}

/* --------------------------------------------------------- optegningen */

/*
 * Porten, husket. `kanRedigereRigt` renderer blokken og oversaetter den
 * tilbage - pr. blok og pr. optegning. En note paa tusind afsnit maa ikke
 * koste tusind renderinger hver gang et flueben saettes.
 */
const dokPortHukommelse = new Map();
function dokKanSkrives(raa, b) {
  const noegle = `${b.slags}\u0000${raa}`;
  if (dokPortHukommelse.has(noegle)) return dokPortHukommelse.get(noegle);
  const ok = kanRedigereRigt(raa, b);
  if (dokPortHukommelse.size > 4000) dokPortHukommelse.clear();
  dokPortHukommelse.set(noegle, ok);
  return ok;
}

/** Blokkens foerste linje - paa barnet selv, eller paa det, det pakker ind. */
function dokFra(barn) {
  if (!barn || barn.nodeType !== 1) return null;
  const el = barn.dataset.blok !== undefined ? barn : barn.querySelector('[data-blok]');
  return el ? Number(el.dataset.blok) : null;
}

/**
 * Tegner noten som ét dokument.
 *
 * @param {object} [opt] `markoer`: {fra, pos} eller 'tegn' - hvor markoeren
 *   skal staa bagefter (se `dokTegnOm`).
 * @returns {boolean} falsk, hvis dokumentet ikke kunne bruges - saa tegner
 *   kalderen den gamle vej.
 */
function tegnDokument(host, n, opt) {
  dokStop();
  const body = String(n.body || '');
  let html;
  let stykker;
  try {
    html = saguMarkdown.render(body, renderValg()).html;
    stykker = saguMarkdown.blokke(body);
  } catch (ex) {
    if (window.console) console.error('dokument: render fejlede', ex);
    return false;
  }

  host.innerHTML = `<div class="dok" id="dok" contenteditable="true" spellcheck="true"
    role="textbox" aria-multiline="true" aria-label="Note text">${html || '<p><br></p>'}</div>`;
  const el = host.querySelector('#dok');

  // Pynt og binding FOER hukommelsen bygges: `pyntKodeblokke` pakker <pre> ind
  // i en ramme, og det er rammen, der er barnet.
  pyntKodeblokke(el);
  pyntInlineKode(el);
  bindBilleder(host);
  fyldGhIndlejringer(host);
  /*
   * Det, der ikke er brugerens tekst, kan ikke rettes: kopiknapper,
   * fluebenene og en callouts overskrift (»Note«). Overskriften kommer af
   * klassen, ikke af teksten - rettede man den, forsvandt rettelsen i
   * tavshed ved naeste optegning.
   */
  el.querySelectorAll('.inlinekode-kopi, .kodeblok-top, .tjek-boks, .callout-hoved')
    .forEach((x) => x.setAttribute('contenteditable', 'false'));
  /*
   * Et tomt tjekpunkt faar en <br>, som raekken Enter laver.
   *
   * Uden den er `.tjek-tekst` et tomt span uden hoejde, og browseren kan ikke
   * saette markoeren derind - den landede i raekken FORAN fluebenet, og det,
   * man skrev, kom til at staa foran boksen (Andreas, 2026-10-07: »jeg kan
   * kun skrive foran dem og ikke bagved«).
   */
  el.querySelectorAll('.tjek-tekst').forEach((t) => {
    if (!t.firstChild) t.appendChild(document.createElement('br'));
  });

  const linjer = body.split('\n');
  const efterFra = new Map(stykker.map((b) => [b.fra, b]));
  const boern = [...el.children];
  dok.urort = new WeakMap();
  dok.orig = new WeakMap();
  dok.roert = new Set();
  let forrige = null;
  let forrigeTil = -1;
  boern.forEach((barn, i) => {
    const fra = dokFra(barn);
    const b = fra === null ? null : efterFra.get(fra);
    if (!b) return;
    const raa = linjer.slice(b.fra, b.til + 1).join('\n');
    if (!dokKanSkrives(raa, b)) {
      barn.setAttribute('contenteditable', 'false');
      barn.classList.add('dok-oe');
    }
    const gap = forrige ? linjer.slice(forrigeTil + 1, b.fra) : null;
    dok.urort.set(barn, {
      md: raa, gap, foerst: i === 0, sidst: i === boern.length - 1, forrige,
    });
    dok.orig.set(barn, { forrige, gap, foerst: i === 0, sidst: i === boern.length - 1 });
    forrige = barn;
    forrigeTil = b.til;
  });
  // Tabellerne er oeer, men deres CELLER kan skrives i (v122, p18_tabel.js).
  dokTabeller(el);
  const foerste = stykker[0];
  const sidste = stykker[stykker.length - 1];
  dok.ramme = {
    foran: foerste ? linjer.slice(0, foerste.fra) : [],
    bagved: sidste ? linjer.slice(sidste.til + 1) : [],
    tom: stykker.length ? '' : body,
  };
  dok.el = el;

  /*
   * Sikkerhedsnettet: uroert skal give praecis det, der stod. Goer det ikke
   * det, bliver noten i blok-editoren - uden at der er skrevet et tegn.
   */
  const proeve = dokSammensaet();
  if (proeve.body !== body) {
    if (window.console) {
      console.warn('dokument: noten kan ikke skrives uaendret tilbage - blok-editoren bruges',
        { forventet: body.length, fik: proeve.body.length });
    }
    dok.el = null;
    dok.afvist = n.id;
    return false;
  }

  bindDokument(el, host);
  tegnGreb(host);
  byggToc();
  /*
   * Observatoeren FOER markoeren. Markoeren kan vaere et tegn i teksten, der
   * fjernes igen (`'tegn'`) - og den fjernelse er en aendring af blokken.
   * Kom den foer observatoeren, stod tegnet stadig i blokkens hukommelse og
   * kom tilbage i noten ved naeste gemning.
   */
  dokStart();
  if (opt && opt.markoer) dokSaetMarkoer(opt.markoer);
  return true;
}

/* ---------------------------------------------------- sammensaetningen */

/** Barnets markdown, som det staar nu. Pynten fjernes paa en KOPI. */
function dokOversaet(barn) {
  if (barn.nodeType === 3) return barn.data;
  const kopi = barn.cloneNode(true);
  kopi.querySelectorAll(DOK_PYNT).forEach((x) => x.remove());
  return saguRedigering.tilMarkdown(kopi.outerHTML);
}

/**
 * Deler `#dok` op i det, der skal sammensaettes: hvert blok-element for sig,
 * og loes tekst paa oeverste niveau samlet til ét afsnit.
 */
function dokDele() {
  const dele = [];
  let loes = null;
  const slutLoes = () => {
    if (!loes) return;
    const md = loes.map((x) => (x.nodeType === 3 ? x.data : dokOversaet(x))).join('');
    if (md.trim()) dele.push({ barn: null, md, ny: true });
    loes = null;
  };
  for (const barn of [...dok.el.childNodes]) {
    const erBlok = barn.nodeType === 1 && DOK_BLOKKE.has(barn.tagName);
    if (!erBlok) {
      if (barn.nodeType === 1 && barn.tagName === 'BR') continue;
      if (barn.nodeType !== 1 && barn.nodeType !== 3) continue;
      (loes = loes || []).push(barn);
      continue;
    }
    slutLoes();
    const info = dok.urort.get(barn);
    // En oe er aldrig roert: den kan kun forsvinde og (med ⌘Z) komme igen.
    const ren = info && (!dok.roert.has(barn) || dokErOe(barn));
    const md = ren ? info.md : dokOversaet(barn);
    /*
     * Et tomt element er ikke en blok - hverken et tomt afsnit (to tryk paa
     * ⌘Enter) eller den tomme overskrift, browseren lader staa, naar man har
     * valgt alt og slettet. Det er TEKSTEN, der afgoer det, ikke markdownen:
     * en tom overskrift giver »# «, og det er ikke tomt.
     */
    if (!ren && (!md.trim() || (!barn.textContent.trim() && !barn.querySelector('img, hr')))) continue;
    dele.push({ barn, md, info, ny: !info });
  }
  slutLoes();
  return dele;
}

function dokSammensaet() {
  const dele = dokDele();
  let forrige = null;
  const input = dele.map((d) => {
    const i = d.info;
    const o = d.barn ? dok.orig.get(d.barn) : null;
    /*
     * Afstanden foran blokken:
     *  - den, den havde sidst, hvis naboen er den samme som dengang,
     *  - ellers den fra OPTEGNINGEN, hvis naboen er den, den havde dér -
     *    det er dét, der goer, at ⌘Z efter en sletning giver praecis den
     *    gamle note, og ikke en med en tom linje mere,
     *  - ellers et nyt naboskab: én tom linje, som markdown vil have.
     */
    let gap = null;
    if (i && i.forrige && i.forrige === forrige) gap = i.gap;
    else if (o && o.forrige && o.forrige === forrige) gap = o.gap;
    const ud = {
      md: d.md,
      gap,
      // Rammen (tomme linjer foran og bagved) hoerer til den OPRINDELIGE
      // foerste og sidste blok - og kommer med, naar de staar der.
      foerst: !!(o && o.foerst),
      sidst: !!(o && o.sidst),
    };
    forrige = d.barn;
    return ud;
  });
  const r = saguRedigering.sammensaet(input, dok.ramme);
  return { body: r.body, dele, pladser: r.pladser };
}

/**
 * Dokumentet -> `editor.note.body`. Kaldes efter hver aendring.
 *
 * Bagefter faar hvert barn sine NYE linjer (`data-blok`) og sin nye markdown
 * i hukommelsen - saa traekhaandtag, blokmenu og flueben peger rigtigt, og
 * naeste tastetryk kun oversaetter det, der er roert SIDEN.
 */
function dokSkriv() {
  if (!dokAktiv() || !editor.note) return;
  const { body, dele, pladser } = dokSammensaet();
  let flyttet = false;
  dele.forEach((d, i) => {
    const p = pladser[i];
    if (!d.barn) return;
    const tidl = d.info;
    dok.urort.set(d.barn, {
      md: d.md,
      gap: i ? p.gap : null,
      // (Rammens foerste og sidste laeses af `dok.orig`, ikke herfra.)
      foerst: false,
      sidst: false,
      forrige: i ? dele[i - 1].barn : null,
    });
    const blokEl = d.barn.dataset.blok !== undefined ? d.barn
      : (d.barn.querySelector('[data-blok]') || d.barn);
    if (String(blokEl.dataset.blok) !== String(p.fra) || !tidl) flyttet = true;
    blokEl.dataset.blok = p.fra;
    blokEl.dataset.til = p.til;
    // Fluebenene baerer deres linje - én raekke, én linje.
    d.barn.querySelectorAll('.tjek-boks').forEach((k, j) => { k.dataset.tjek = p.fra + j; });
  });
  // Rammen (tomme linjer foran og bagved) roeres ikke: den hoerer til den
  // oprindelige foerste og sidste blok og kommer med, naar de er der.
  dok.ramme.tom = '';
  dok.roert.clear();

  if (body !== editor.note.body) {
    editor.note.body = body;
    markerBeskidt();
  }
  if (flyttet) planlaegGreb();
}

function planlaegGreb() {
  clearTimeout(dok.grebTimer);
  dok.grebTimer = setTimeout(() => {
    const host = document.getElementById('noteBody');
    if (host && dokAktiv()) tegnGreb(host);
  }, 250);
}

/* ------------------------------------------------ hvad er roert? */

/** Det barn af `#dok`, knuden ligger i - eller null. */
function dokBarn(knude) {
  let k = knude;
  while (k && k.parentNode !== dok.el) k = k.parentNode;
  return k && k.parentNode === dok.el ? k : null;
}

/** En oe: den redigeres raat ved et klik og har ALTID sin egen markdown. */
function dokErOe(x) {
  return !!x && x.nodeType === 1 && x.getAttribute('contenteditable') === 'false';
}

/**
 * Noterer, hvilke boern en raekke aendringer har roert.
 * ÉT sted - observatoeren, `dokStop` og `dokTvingSkriv` laeser dem ens.
 * @returns {boolean} om der var noget, der kan have aendret noten.
 */
function dokNoter(poster) {
  let noget = false;
  for (const m of poster) {
    if (m.target === dok.el) {
      /*
       * Boern tilfoejet eller fjernet. Et TILFOEJET barn er roert - ogsaa
       * naar det er et, vi kender: ⌘Z saetter de blokke, en sletning tog,
       * tilbage som de samme elementer, og deres hukommelse er fra FOER
       * sletningen. De oversaettes forfra; porten har sikret, at det giver
       * det samme.
       */
      m.addedNodes.forEach((x) => { if (x.nodeType === 1 && !dokErOe(x)) dok.roert.add(x); });
      noget = true;
      continue;
    }
    const barn = dokBarn(m.target);
    if (!barn) continue;
    /*
     * En oe roeres aldrig af brugeren - men dens PYNT kan skifte: »Copy«
     * bliver til »Copied«, et GitHub-kort fyldes. Det er ikke en aendring
     * af noten, og en oe gennem oversaetteren ville koste den sin form.
     */
    if (dokErOe(barn)) continue;
    if (m.type === 'attributes' && m.attributeName !== 'aria-checked') continue;
    dok.roert.add(barn);
    noget = true;
  }
  return noget;
}

function dokStart() {
  if (!dokAktiv() || !window.MutationObserver) return;
  dok.obs = new MutationObserver((poster) => { if (dokNoter(poster)) dokSkriv(); });
  dok.obs.observe(dok.el, {
    subtree: true, childList: true, characterData: true,
    attributes: true, attributeFilter: ['aria-checked'],
  });
}

function dokStop() {
  if (!dok.obs) return;
  // Det, der stod i koeen, skal med - ellers kunne det sidste tastetryk foer
  // en optegning gaa tabt.
  const rest = dok.obs.takeRecords();
  dok.obs.disconnect();
  dok.obs = null;
  if (rest.length && dokAktiv() && dokNoter(rest)) dokSkriv();
}

/** Faa det, der ligger i koeen, skrevet NU - foer noget laeser `body`. */
function dokTvingSkriv() {
  if (!dok.obs) { if (dok.roert.size) dokSkriv(); return; }
  const rest = dok.obs.takeRecords();
  if (dokNoter(rest) || dok.roert.size) dokSkriv();
}

/* ------------------------------------------------------------- markoeren */

/** Hvor staar markoeren - som blokkens foerste linje og et tegn-tal i den. */
function dokMarkoer() {
  const sel = window.getSelection();
  if (!dokAktiv() || !sel || !sel.rangeCount) return null;
  const r = sel.getRangeAt(0);
  if (!dok.el.contains(r.startContainer)) return null;
  const barn = dokBarn(r.startContainer);
  if (!barn || barn.nodeType !== 1) return null;
  const foer = document.createRange();
  foer.selectNodeContents(barn);
  foer.setEnd(r.startContainer, r.startOffset);
  return { fra: dokFra(barn), pos: foer.toString().length };
}

/** Saetter markoeren ved {fra, pos}, 'start', 'slut' eller 'tegn'. */
function dokSaetMarkoer(hvor) {
  if (!dokAktiv()) return;
  const sel = window.getSelection();
  const r = document.createRange();
  dok.el.focus({ preventScroll: true });

  if (hvor === 'tegn') {
    // Markoeren staar dér, hvor tegnet `DOK_MARKOER` staar. Det fjernes fra
    // BAADE teksten og noten - det har aldrig vaeret brugerens.
    const gaa = document.createTreeWalker(dok.el, NodeFilter.SHOW_TEXT);
    let t = gaa.nextNode();
    while (t && !t.data.includes(DOK_MARKOER)) t = gaa.nextNode();
    if (!t) return;
    const i = t.data.indexOf(DOK_MARKOER);
    t.data = t.data.slice(0, i) + t.data.slice(i + 1);
    // Ogsaa uden observatoer: blokken ER roert, og en tom rest (tegnet stod
    // alene) skal ikke blive et tomt afsnit.
    const barn = dokBarn(t);
    if (barn) {
      dok.roert.add(barn);
      /*
       * Kun et afsnit, der er HELT tomt. Et afsnit med ét billede har heller
       * ingen tekst - og her stod `textContent` alene, saa hvert billede, der
       * blev sat ind paa en tom linje, blev fjernet igen i samme hug (Andreas,
       * 2026-09-25: »kunne ikke paste billede ind fra Windows«).
       */
      if (!barn.textContent.trim() && !barn.querySelector('img, hr, iframe, video')
          && barn.tagName === 'P' && dok.el.children.length > 1) {
        const foer = barn.previousElementSibling;
        const nabo = foer || barn.nextElementSibling;
        barn.remove();
        if (nabo) { r.selectNodeContents(nabo); r.collapse(!foer); }
        sel.removeAllRanges();
        sel.addRange(r);
        return;
      }
    }
    /*
     * Stod tegnet ALENE (en ny, tom overskrift eller et tjekpunkt fra `[] `),
     * er tekstknuden tom nu - og i en tom knude kan markoeren ikke staa:
     * browseren lagde det, man skrev, uden for tjekpunktets tekst. Et <br>
     * giver elementet en linje at staa paa.
     */
    if (!t.data && t.parentNode) {
      const p = t.parentNode;
      const plads = [...p.childNodes].indexOf(t);
      t.remove();
      if (!p.firstChild) p.appendChild(document.createElement('br'));
      r.setStart(p, p.childNodes.length === 1 && p.firstChild.nodeName === 'BR' ? 0 : plads);
    } else {
      r.setStart(t, i);
    }
    r.collapse(true);
    sel.removeAllRanges();
    sel.addRange(r);
    return;
  }
  if (hvor === 'start' || hvor === 'slut') {
    r.selectNodeContents(dok.el);
    r.collapse(hvor === 'start');
    sel.removeAllRanges();
    sel.addRange(r);
    return;
  }
  // {fra, pos}: barnet med den linje - eller det naermeste foer den.
  let barn = null;
  for (const b of dok.el.children) {
    const f = dokFra(b);
    if (f !== null && f <= hvor.fra) barn = b;
  }
  if (!barn) barn = dok.el.firstElementChild;
  if (!barn) return;
  const gaa = document.createTreeWalker(barn, NodeFilter.SHOW_TEXT);
  let rest = hvor.pos;
  let t = gaa.nextNode();
  let sidste = null;
  while (t) {
    if (rest <= t.data.length) { r.setStart(t, rest); break; }
    rest -= t.data.length;
    sidste = t;
    t = gaa.nextNode();
  }
  if (!t) {
    if (sidste) r.setStart(sidste, sidste.data.length);
    else { r.selectNodeContents(barn); r.collapse(false); }
  }
  r.collapse(true);
  sel.removeAllRanges();
  sel.addRange(r);
}

/**
 * Tegn dokumentet om af `body` - og behold markoeren.
 *
 * Til det, der har aendret `body` UDEN om dokumentet: et flueben via
 * markdownen, en tjekliste-knap, en blok, der blev flyttet.
 */
function dokTegnOm() {
  const host = document.getElementById('noteBody');
  if (!host || !editor.note) return;
  const hvor = dokHarFokus() ? dokMarkoer() : null;
  if (!tegnDokument(host, editor.note, hvor ? { markoer: hvor } : null)) tegnKrop();
}

/**
 * Tegn om efter noget, der er skrevet IND i dokumentet som markdown - et
 * indsaet, en fil. Markoeren saettes som et usynligt tegn i teksten, foer
 * noten skrives, og findes igen efter optegningen. Det er den eneste maade
 * at lande praecis efter det indsatte paa, naar det er blevet til tre
 * afsnit og et billede.
 */
function dokTegnOmVedMarkoer() {
  if (!dokAktiv()) { tegnKrop(); return; }
  const sel = window.getSelection();
  if (sel && sel.rangeCount && dok.el.contains(sel.getRangeAt(0).startContainer)) {
    const r = sel.getRangeAt(0).cloneRange();
    r.collapse(false);
    r.insertNode(document.createTextNode(DOK_MARKOER));
  }
  dokTvingSkriv();
  dokTegnMedTegn();
}

/** Tegn dokumentet af `body` og saet markoeren dér, hvor `DOK_MARKOER` staar. */
function dokTegnMedTegn() {
  const host = document.getElementById('noteBody');
  const n = editor.note;
  const medTegn = n.body.includes(DOK_MARKOER);
  if (!tegnDokument(host, n, medTegn ? { markoer: 'tegn' } : null)) {
    n.body = n.body.split(DOK_MARKOER).join('');
    tegnKrop();
    return;
  }
  if (medTegn) {
    // Tegnet er ude af DOM'en nu (se `dokSaetMarkoer`); ud af noten ogsaa.
    dokTvingSkriv();
    if (editor.note.body.includes(DOK_MARKOER)) {
      editor.note.body = editor.note.body.split(DOK_MARKOER).join('');
    }
  }
}

/*
 * ── Som i Notion (2026-10-13) ─────────────────────────────────────────────
 *
 * »jeg ville gerne have det til at virke mere som notion goer i web
 * versionen« (Andreas). Tre ting, han ramte:
 *
 *  1. `# ` blev staaende som tekst, til siden blev genindlaest. Nu bliver
 *     afsnittet en overskrift i samme oejeblik, mellemrummet tastes - og det
 *     samme for `- `, `1. `, `[] `, `> `, ``` og `---`.
 *  2. Efter en linje var lavet om til `kode`, blev alt det, man skrev
 *     bagefter, ogsaa kode. Hoejre pil ved enden af kode (eller fed, kursiv
 *     ...) fører nu UD af den, og Enter tager ikke formateringen med.
 *  3. »Turn into« i vaerktoejslinjen: tekst eller overskrift 1-3, uden at
 *     skulle kunne markdown.
 *
 * Alle tre skriver MARKDOWN og tegner om af den (`dokSkiftLinjer`), saa der
 * stadig kun er én vej fra tekst til noten.
 */

/** Genvejene i starten af et afsnit. Udloeses af det mellemrum, der slutter dem. */
const DOK_BLOKGENVEJE = [
  { re: /^(#{1,6})[  ]$/, md: (m) => `${m[1]} ` },
  { re: /^[-*+][  ]$/, md: () => '- ' },
  { re: /^(\d{1,3})[.)][  ]$/, md: (m) => `${m[1]}. ` },
  { re: /^\[[ xX]?\][  ]$/, md: () => '- [ ] ' },
  { re: /^>[  ]$/, md: () => '> ' },
];

/**
 * Saet `DOK_MARKOER` ved markoeren, skriv noten - og lad `lav` bytte den
 * blok, tegnet staar i, ud med nye linjer. `lav(linjer, blok)` faar blokkens
 * linjer MED tegnet og giver de nye tilbage. Returnerer blokkens foerste
 * linje, eller null.
 */
function dokSkiftLinjer(lav) {
  const sel = window.getSelection();
  if (!dokAktiv() || !sel || !sel.rangeCount || !editor.note) return null;
  const r = sel.getRangeAt(0).cloneRange();
  if (!dok.el.contains(r.startContainer)) return null;
  r.collapse(true);
  r.insertNode(document.createTextNode(DOK_MARKOER));
  dokTvingSkriv();
  const linjer = editor.note.body.split('\n');
  const i = linjer.findIndex((l) => l.includes(DOK_MARKOER));
  if (i < 0) return null;
  const b = saguMarkdown.blokke(editor.note.body).find((x) => x.fra <= i && i <= x.til)
    || { fra: i, til: i, slags: 'afsnit' };
  const nye = lav(linjer.slice(b.fra, b.til + 1), b);
  if (!nye) {
    editor.note.body = editor.note.body.split(DOK_MARKOER).join('');
    dokTegnMedTegn();
    return null;
  }
  linjer.splice(b.fra, b.til - b.fra + 1, ...nye);
  editor.note.body = linjer.join('\n');
  markerBeskidt();
  return b.fra;
}

/** Teksten fra afsnittets start hen til markoeren - og afsnittet. */
function dokFoerMarkoer() {
  const sel = window.getSelection();
  if (!dokAktiv() || !sel || !sel.rangeCount || !sel.isCollapsed) return null;
  const r = sel.getRangeAt(0);
  const barn = dokBarn(r.startContainer);
  if (!barn || barn.nodeType !== 1) return null;
  const foer = document.createRange();
  foer.selectNodeContents(barn);
  foer.setEnd(r.startContainer, r.startOffset);
  const efter = document.createRange();
  efter.selectNodeContents(barn);
  efter.setStart(r.startContainer, r.startOffset);
  return { barn, foer, tekst: foer.toString(), rest: efter.toString() };
}

/** `# ` og venner: kaldes ved hvert tastetryk i dokumentet. */
function dokBlokGenvej(e) {
  if (!e || e.inputType !== 'insertText') return false;
  const h = dokFoerMarkoer();
  if (!h || h.barn.tagName !== 'P') return false;

  // ``` -> en kodeblok, aabnet med markoeren i koden.
  if (/^(```|~~~)$/.test(h.tekst)) {
    h.foer.deleteContents();
    const fra = dokSkiftLinjer((l) => {
      const [foerste, ...resten] = l;
      return ['```', foerste.split(DOK_MARKOER).join(''), '```', ...(resten.length ? ['', ...resten] : [])];
    });
    if (fra === null) return true;
    editor.raaBlok = false;
    editor.markoerTil = 'start';
    editor.aabenBlok = fra;
    tegnKrop();
    return true;
  }

  // --- -> en streg, og et nyt afsnit under den.
  if (h.tekst === '---' && !h.rest.trim()) {
    h.foer.deleteContents();
    const fra = dokSkiftLinjer(() => ['---']);
    if (fra === null) return true;
    nyAfsnitEfter({ fra });
    return true;
  }

  for (const g of DOK_BLOKGENVEJE) {
    const m = g.re.exec(h.tekst);
    if (!m) continue;
    h.foer.deleteContents();
    const fra = dokSkiftLinjer((l) => [g.md(m) + l[0], ...l.slice(1)]);
    if (fra !== null) dokTegnMedTegn();
    return true;
  }
  return false;
}

/*
 * En TOM raekke + Enter forlader en punktliste - som tjeklisten
 * (`dokNyTjekRaekke`). Browserens egen udgave lagde afsnittet INDE i
 * listens ramme (`div.liste`), saa det blev ved med at hoere til listen, og
 * `[] ` i det kunne ikke blive til noget.
 */
function dokForladListe(li) {
  const liste = li.parentElement;
  const ramme = liste && dokBarn(liste);
  if (!ramme || !liste.matches('ul, ol')) return false;
  if (li.textContent.trim() || li.querySelector('img')) return false;
  const p = document.createElement('p');
  p.appendChild(document.createElement('br'));
  const efter = [];
  for (let k = li.nextElementSibling; k; k = k.nextElementSibling) efter.push(k);
  li.remove();
  ramme.after(p);
  if (efter.length) {
    const resten = ramme.cloneNode(false);
    const ny = liste.cloneNode(false);
    efter.forEach((x) => ny.appendChild(x));
    resten.appendChild(ny);
    p.after(resten);
  }
  if (!liste.querySelector('li')) ramme.remove();
  const sel = window.getSelection();
  const r = document.createRange();
  r.setStart(p, 0);
  r.collapse(true);
  sel.removeAllRanges();
  sel.addRange(r);
  return true;
}

/*
 * Backspace i starten af en overskrift eller et citat goer det til tekst
 * igen - som i Notion. Saa kan en `# `, man ikke mente, fortrydes, hvor man
 * staar.
 */
function dokTilbageTilTekst() {
  const h = dokFoerMarkoer();
  if (!h || h.tekst.length) return false;
  if (!/^(H[1-6]|BLOCKQUOTE)$/.test(h.barn.tagName)) return false;
  const fra = dokSkiftLinjer((l, b) => {
    if (b.slags === 'overskrift') return [l[0].replace(/^(\s{0,3})#{1,6}\s*/, '$1')];
    if (b.slags === 'citat') return l.map((x) => x.replace(/^(\s{0,3})>\s?/, '$1'));
    return null;
  });
  if (fra !== null) dokTegnMedTegn();
  return fra !== null;
}

/** Et tomt tekstafsnit efter blokken, markoeren staar i slutningen af. */
function dokNytTekstafsnit(medListe) {
  const h = dokFoerMarkoer();
  if (!h || h.rest.replace(/\u00a0/g, ' ').trim()) return false;
  const ok = /^(H[1-6]|BLOCKQUOTE)$/.test(h.barn.tagName)
    || (medListe && h.barn.classList.contains('liste'));
  if (!ok) return false;
  const p = document.createElement('p');
  p.appendChild(document.createElement('br'));
  h.barn.after(p);
  const sel = window.getSelection();
  const r = document.createRange();
  r.setStart(p, 0);
  r.collapse(true);
  sel.removeAllRanges();
  sel.addRange(r);
  return true;
}

/* Formatering i linjen, man kan gaa UD af. Ikke i en kodeblok. */
const DOK_INLINE = 'code, strong, em, b, i, u, del, s';

/** Det yderste formaterings-element, markoeren staar i SLUTNINGEN af. */
function dokInlineVedSlut(punkt) {
  const sel = window.getSelection();
  if (!dokAktiv() || !sel || !sel.rangeCount) return null;
  const r = sel.getRangeAt(0);
  const knude = punkt ? punkt.knude : r.endContainer;
  const pos = punkt ? punkt.pos : r.endOffset;
  let el = knude.nodeType === 1 ? knude : knude.parentElement;
  let fundet = null;
  while (el && el !== dok.el && dok.el.contains(el)) {
    if (el.matches(DOK_INLINE) && !el.closest('pre')) {
      const rest = document.createRange();
      rest.setStart(knude, pos);
      rest.setEnd(el, el.childNodes.length);
      if (rest.toString().length) break;
      fundet = el;
    }
    el = el.parentElement;
  }
  // Inline-kode er pakket ind med sin kopiknap; det er pakken, man gaar ud af.
  if (fundet && fundet.parentElement && fundet.parentElement.classList.contains('inlinekode')) {
    fundet = fundet.parentElement;
  }
  return fundet;
}

/** Markoeren lige EFTER `el` - og det, der skrives dér, er ikke formateret. */
function dokSaetEfter(el) {
  const sel = window.getSelection();
  const r = document.createRange();
  r.setStartAfter(el);
  r.collapse(true);
  sel.removeAllRanges();
  sel.addRange(r);
  dok.udenfor = el;
}

/*
 * Browseren lægger et bogstav, der tastes lige efter `</code>`, INDE i
 * koden - for den er markoerens position den samme. Saa skriver vi selv
 * bogstavet uden for, saa laenge markoeren staar dér, pilen satte den.
 */
function dokSkrivUdenfor(e) {
  if (tabelCelle(e.target)) return;
  const el = dok.udenfor;
  if (!el) return;
  if (!el.isConnected || e.inputType !== 'insertText' || !e.data) { dok.udenfor = null; return; }
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount || !sel.isCollapsed) { dok.udenfor = null; return; }
  const r = sel.getRangeAt(0);
  const efter = document.createRange();
  efter.setStartAfter(el);
  const v = dokInlineVedSlut();
  const ved = v === el || (v && v.contains(el))
    || (r.startContainer === efter.startContainer && r.startOffset === efter.startOffset);
  dok.udenfor = null;
  if (!ved) return;
  e.preventDefault();
  let t = el.nextSibling;
  /*
   * Et mellemrum sidst i en linje er usynligt, og saa traekker browseren
   * markoeren tilbage ind i koden og sluger det. Den bruger selv et haardt
   * mellemrum dér; oversaetteren goer det til et almindeligt igen.
   */
  const foelger = t && t.nodeType === 3 && t.data.length && !/^[ \u00a0]/.test(t.data);
  const data = foelger ? e.data : e.data.replace(/ /g, '\u00a0');
  if (t && t.nodeType === 3) {
    t.insertData(0, data);
  } else {
    t = document.createTextNode(data);
    el.after(t);
  }
  const m = document.createRange();
  m.setStart(t, data.length);
  m.collapse(true);
  sel.removeAllRanges();
  sel.addRange(m);
}

/**
 * »Turn into«: afsnittet ved markoeren som tekst (0) eller overskrift 1-6.
 * En overskrift er én linje, saa et afsnit paa flere linjer samles.
 */
function dokSkiftForm(niveau) {
  const fra = dokSkiftLinjer((l, b) => {
    if (b.slags !== 'afsnit' && b.slags !== 'overskrift') return null;
    const tekst = l.map((x) => x.trim()).filter(Boolean).join(' ')
      .replace(/^#{1,6}\s+/, '').replace(/\s+#+\s*$/, '');
    return [niveau ? `${'#'.repeat(niveau)} ${tekst}` : tekst];
  });
  if (fra === null) {
    toast('Only a paragraph or a heading can be turned into this.');
    return;
  }
  dokTegnMedTegn();
}

/*
 * Hele afsnittet (eller overskriften) bliver en kodeblok - via markdown, saa
 * en overskrifts `#` og en inline-kodes backticks ikke kommer med som tekst.
 * `lavKodeblok` lod `#` blive staaende som et afsnit over blokken.
 */
function dokLinjeTilKodeblok() {
  if (dokFormVedMarkoer() === null) return false;
  const fra = dokSkiftLinjer((l, b) => {
    if (b.slags !== 'afsnit' && b.slags !== 'overskrift') return null;
    return ['```', linjerTilKode(l.map((x) => x.split(DOK_MARKOER).join(''))), '```'];
  });
  if (fra === null) return true;
  editor.raaBlok = false;
  editor.markoerTil = null;
  editor.aabenBlok = fra;
  tegnKrop();
  return true;
}

/** Formen paa den blok, markoeren staar i: 0 tekst, 1-6 overskrift, null andet. */
function dokFormVedMarkoer() {
  const sel = window.getSelection();
  if (!dokAktiv() || !sel || !sel.rangeCount) return null;
  const barn = dokBarn(sel.getRangeAt(0).startContainer);
  if (!barn || barn.nodeType !== 1) return null;
  if (barn.tagName === 'P') return 0;
  const h = /^H([1-6])$/.exec(barn.tagName);
  return h ? Number(h[1]) : null;
}

const DOK_FORMER = [
  { niveau: 0, navn: 'Text', vis: 'Aa' },
  { niveau: 1, navn: 'Heading 1', vis: 'H1' },
  { niveau: 2, navn: 'Heading 2', vis: 'H2' },
  { niveau: 3, navn: 'Heading 3', vis: 'H3' },
];

function lukFormMenu() {
  const m = document.getElementById('dokFormMenu');
  if (m) m.remove();
}

function visFormMenu(knap) {
  if (document.getElementById('dokFormMenu')) { lukFormMenu(); return; }
  const linje = knap.closest('#blokVaerktoej');
  if (!linje) return;
  const nu = dokFormVedMarkoer();
  const m = document.createElement('div');
  m.id = 'dokFormMenu';
  m.className = 'dok-form-menu';
  m.setAttribute('role', 'menu');
  m.innerHTML = DOK_FORMER.map((f) => `<button type="button" class="dok-form-punkt" role="menuitemradio"
      tabindex="-1" data-niveau="${f.niveau}" aria-checked="${nu === f.niveau}">
      <span class="dok-form-vis">${f.vis}</span><span>${f.navn}</span></button>`).join('');
  // I `body`, ikke i linjen: paa en telefon kan linjen rulle sidelaens og
  // ville skaere menuen af.
  document.body.appendChild(m);
  const k = knap.getBoundingClientRect();
  const mr = m.getBoundingClientRect();
  m.style.left = `${Math.round(Math.max(8, Math.min(k.left, window.innerWidth - mr.width - 8)))}px`;
  // Under knappen - eller over, naar linjen staar i bunden over tastaturet.
  const under = k.bottom + 4;
  m.style.top = `${Math.round(linje.classList.contains('bund') || under + mr.height > window.innerHeight - 8
    ? k.top - mr.height - 4 : under)}px`;
  m.querySelectorAll('[data-niveau]').forEach((k) => {
    k.addEventListener('mousedown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      lukFormMenu();
      dokSkiftForm(Number(k.dataset.niveau));
    });
  });
}

/** Den blok, markoeren staar i - som linjer i noten. */
function dokBlokVedMarkoer() {
  dokTvingSkriv();
  const sel = window.getSelection();
  if (!dokAktiv() || !sel || !sel.rangeCount) return null;
  const barn = dokBarn(sel.getRangeAt(0).startContainer);
  if (!barn || barn.nodeType !== 1) return null;
  const el = barn.dataset.blok !== undefined ? barn : barn.querySelector('[data-blok]');
  if (!el) return null;
  return { fra: Number(el.dataset.blok), til: Number(el.dataset.til), slags: 'afsnit' };
}

/** Den blok, et bestemt tegn staar i (lavKodeblok's maerker). */
function dokBlokMed(tegnStart, tegnSlut) {
  const linjer = editor.note.body.split('\n');
  const i = linjer.findIndex((l) => l.includes(tegnStart));
  let j = linjer.findIndex((l) => l.includes(tegnSlut || tegnStart));
  if (i < 0) return null;
  if (j < 0) j = i;
  // Hele blokkene, maerkerne staar i - saa teksten foer og efter kommer med.
  const b = saguMarkdown.blokke(editor.note.body);
  const a = b.find((x) => x.fra <= i && i <= x.til) || { fra: i };
  const z = b.find((x) => x.fra <= j && j <= x.til) || { til: j };
  return { fra: a.fra, til: z.til, slags: 'afsnit' };
}

/* ----------------------------------------------------------- tasterne */

/*
 * Enter i en tjekliste giver et nyt PUNKT - med en boks.
 *
 * Browserens eget »nyt afsnit« deler raekken, men kopien har ingen boks
 * (knappen staar foer teksten, ikke i den), saa raekken kom til at se ud som
 * almindelig tekst, til noten blev tegnet om. Vi bygger raekken selv.
 *
 * En TOM raekke + Enter forlader listen: den bliver til et afsnit efter den.
 */
function dokNyTjekRaekke(raekke) {
  const sel = window.getSelection();
  const tekstEl = raekke.querySelector('.tjek-tekst');
  if (!sel || !sel.rangeCount || !tekstEl) return false;
  const r = sel.getRangeAt(0);
  r.deleteContents();

  if (!tekstEl.textContent.trim()) {
    const liste = raekke.parentNode;
    const p = document.createElement('p');
    p.appendChild(document.createElement('br'));
    // Raekkerne EFTER den tomme - midt i en liste deles den i to, med
    // afsnittet imellem.
    const efterRaekker = [];
    for (let k = raekke.nextElementSibling; k; k = k.nextElementSibling) efterRaekker.push(k);
    raekke.remove();
    liste.after(p);
    if (efterRaekker.length) {
      const resten = document.createElement('div');
      resten.className = liste.className;
      efterRaekker.forEach((x) => resten.appendChild(x));
      p.after(resten);
    }
    // En liste uden raekker er ingen liste.
    if (!liste.querySelector('.tjek')) liste.remove();
    const ny = document.createRange();
    ny.setStart(p, 0);
    ny.collapse(true);
    sel.removeAllRanges();
    sel.addRange(ny);
    return true;
  }

  const efter = document.createRange();
  efter.setStart(r.endContainer, r.endOffset);
  efter.setEnd(tekstEl, tekstEl.childNodes.length);
  const stump = efter.extractContents();

  const ny = document.createElement('div');
  ny.className = 'tjek';
  if (raekke.getAttribute('style')) ny.setAttribute('style', raekke.getAttribute('style'));
  if (raekke.dataset.md) ny.dataset.md = raekke.dataset.md;
  ny.innerHTML = '<button class="tjek-boks" role="checkbox" aria-checked="false" contenteditable="false"></button>'
    + '<span class="tjek-tekst"></span>';
  const nyTekst = ny.querySelector('.tjek-tekst');
  nyTekst.appendChild(stump);
  if (!nyTekst.textContent) nyTekst.appendChild(document.createElement('br'));
  raekke.after(ny);

  const m = document.createRange();
  m.setStart(nyTekst, 0);
  m.collapse(true);
  sel.removeAllRanges();
  sel.addRange(m);
  return true;
}

/*
 * Markoeren hoerer til i et tjekpunkts TEKST, aldrig ved siden af boksen.
 *
 * Et klik ud for et kort punkt eller en piletast kan stadig lande i selve
 * raekken - foran eller efter fluebenet. Saa flyttes den ind i teksten:
 * foran boksen -> tekstens start, ellers -> dens slutning.
 *
 * Venstre pil fra tekstens start lander ogsaa foran boksen. Det er et
 * oenske om at gaa VIDERE til linjen foer, ikke om at blive staaende - saa
 * husker vi, at markoeren stod dér, og tager ét skridt mere tilbage.
 */
let dokTjekStart = null;

function dokRetTjekMarkoer() {
  if (!dokHarFokus()) { dokTjekStart = null; return; }
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount || !sel.isCollapsed) { dokTjekStart = null; return; }
  const n = sel.anchorNode;
  const nEl = n && (n.nodeType === 1 ? n : n.parentElement);
  const iTekst = nEl && nEl.closest('.tjek-tekst');
  if (iTekst) {
    const foer = document.createRange();
    foer.setStart(iTekst, 0);
    foer.setEnd(n, sel.anchorOffset);
    dokTjekStart = foer.toString() === '' ? iTekst : null;
    return;
  }
  const raekke = nEl && nEl.closest('.tjek');
  const tekst = raekke && dok.el.contains(raekke) && raekke.querySelector('.tjek-tekst');
  if (!tekst) { dokTjekStart = null; return; }
  if (dokTjekStart === tekst && sel.modify) {
    dokTjekStart = null;
    sel.modify('move', 'backward', 'character');
    return;
  }
  dokTjekStart = null;
  if (!tekst.firstChild) tekst.appendChild(document.createElement('br'));
  const her = sel.getRangeAt(0);
  const foran = her.comparePoint(tekst, 0) > 0;
  const r = document.createRange();
  if (foran || !tekst.textContent) r.setStart(tekst, 0);
  else r.setStart(tekst, tekst.childNodes.length);
  r.collapse(true);
  sel.removeAllRanges();
  sel.addRange(r);
}
document.addEventListener('selectionchange', dokRetTjekMarkoer);

function dokTast(e) {
  const el = dok.el;
  // En tast i en tabelcelle er tabellens (p18_tabel.js).
  if (tabelTast(e)) return;
  if (wikiTast(e)) return;
  if (e.key === 'Escape') {
    e.preventDefault();
    if (document.getElementById('dokFormMenu')) { lukFormMenu(); return; }
    lukWikiForslag();
    el.blur();
    return;
  }

  /*
   * Hoejre pil i slutningen af `kode`, fed eller kursiv: UD af den. For
   * browseren er »sidst i koden« og »lige efter koden« det samme sted, saa
   * uden det her blev alt, man skrev bagefter, en del af koden.
   */
  if (e.key === 'ArrowRight' && !e.shiftKey && !e.metaKey && !e.altKey && !e.ctrlKey) {
    const inl = dokInlineVedSlut();
    if (inl && dok.udenfor !== inl) {
      e.preventDefault();
      dokSaetEfter(inl);
      return;
    }
  }
  if (/^(Arrow|Home|End|Page|Backspace|Delete)/.test(e.key)) dok.udenfor = null;

  if (e.key === 'Enter') {
    const sel = window.getSelection();
    const hvor = sel && sel.rangeCount ? sel.getRangeAt(0).startContainer : null;
    const hvorEl = hvor && (hvor.nodeType === 1 ? hvor : hvor.parentElement);
    const raekke = hvorEl && hvorEl.closest('.tjek');
    const punkt = hvorEl && hvorEl.closest('li');
    /*
     * Enter bliver i afsnittet; ⌘/Ctrl+Enter laver et nyt (F32 - Andreas'
     * egen regel, uaendret). I en LISTE er et nyt punkt det almindelige,
     * saa dér giver Enter et punkt og Shift+Enter en linje i punktet.
     */
    if (raekke && !e.shiftKey) {
      e.preventDefault();
      dokNyTjekRaekke(raekke);
      return;
    }
    // Et linjeskift i slutningen af `kode` eller fed tager ikke
    // formateringen med ned paa naeste linje.
    const inl = dokInlineVedSlut();
    if (inl && sel.isCollapsed) {
      const r = document.createRange();
      r.setStartAfter(inl);
      r.collapse(true);
      sel.removeAllRanges();
      sel.addRange(r);
    }
    // Et nyt afsnit i SLUTNINGEN af en overskrift, et citat - eller med
    // ⌘Enter en liste - er tekst, som i Notion. Browserens eget gav et nyt
    // citat og et afsnit inde i listens ramme.
    const cmd = e.metaKey || e.ctrlKey;
    if (!e.shiftKey && (cmd || !punkt) && dokNytTekstafsnit(cmd)) {
      e.preventDefault();
      return;
    }
    // En overskrift er én linje. Enter i den giver et afsnit - ellers ville
    // naeste linje blive en del af overskriften i noten.
    const overskrift = hvorEl && hvorEl.closest('h1, h2, h3, h4, h5, h6');
    if ((punkt || overskrift) && !e.shiftKey) {
      e.preventDefault();
      if (punkt && dokForladListe(punkt)) return;
      nytLinjeskift(el, true);
      return;
    }
    e.preventDefault();
    nytLinjeskift(el, !e.shiftKey && (e.metaKey || e.ctrlKey));
    return;
  }

  /*
   * Backspace i starten af en blok, der staar lige efter en oe (en kodeblok,
   * en tabel) - og Delete i slutningen af en blok lige foer én - ville slette
   * HELE oeen i ét tryk: browseren ser den som ét tegn. Det er for meget for
   * en tast, man trykker for at fjerne et bogstav. Oeen slettes ved at
   * markere den eller fra dens egen menu.
   */
  if (e.key === 'Backspace' && !e.metaKey && !e.altKey && !e.ctrlKey && !e.shiftKey
      && dokTilbageTilTekst()) {
    e.preventDefault();
    return;
  }

  if ((e.key === 'Backspace' || e.key === 'Delete') && !e.metaKey && !e.altKey && !e.ctrlKey) {
    const sel = window.getSelection();
    if (sel && sel.rangeCount && sel.isCollapsed) {
      const r = sel.getRangeAt(0);
      const barn = dokBarn(r.startContainer);
      if (barn && barn.nodeType === 1) {
        const kant = document.createRange();
        kant.selectNodeContents(barn);
        if (e.key === 'Backspace') kant.setEnd(r.startContainer, r.startOffset);
        else kant.setStart(r.startContainer, r.startOffset);
        const nabo = e.key === 'Backspace' ? barn.previousElementSibling : barn.nextElementSibling;
        if (!kant.toString().length && dokErOe(nabo)) {
          e.preventDefault();
          // Er afsnittet selv TOMT, er det dét, man vil af med - ikke oeen.
          if (!barn.textContent.trim() && !barn.querySelector('img')) {
            const videre = e.key === 'Backspace' ? barn.nextElementSibling : barn.previousElementSibling;
            barn.remove();
            if (videre && !dokErOe(videre)) {
              const m = document.createRange();
              m.selectNodeContents(videre);
              m.collapse(e.key === 'Backspace');
              sel.removeAllRanges();
              sel.addRange(m);
            }
          }
          return;
        }
      }
    }
  }

  if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey) {
    if (e.key.toLowerCase() === 'k') { e.preventDefault(); e.stopPropagation(); dokLinkGenvej(); return; }
    const t = { b: 'strong', i: 'em', u: 'u' }[e.key.toLowerCase()];
    if (t) { e.preventDefault(); omslut(el, t); }
  }
}

/* ------------------------------------------------------------ bindingen */

function bindDokument(el, host) {
  // Et nyt afsnit er et <p>, ikke et <div> - saa oversaetteren og CSS'en
  // kender det, det ser ud som.
  try { document.execCommand('defaultParagraphSeparator', false, 'p'); } catch { /* aeldre browser */ }

  el.addEventListener('keydown', dokTast);
  el.addEventListener('beforeinput', dokSkrivUdenfor);
  el.addEventListener('input', (e) => {
    // En celle skriver sin tabel - ingen genveje, ingen oversaetter.
    const celle = tabelCelle(e.target);
    if (celle) { tabelSkriv(dokBarn(celle)); return; }
    // `# `, `- `, ``` ... i starten af et afsnit tegner blokken om.
    if (dokBlokGenvej(e)) { lukWikiForslag(); return; }
    // Genvejene foerst - samme raekkefoelge som den rige blok.
    rigTekstgenvej(el);
    liveFormatering(el);
    const a = dokWikiAdapter();
    if (a) { opdaterWikiForslag(a); placerDokWiki(); } else lukWikiForslag();
  });
  el.addEventListener('paste', (e) => {
    /*
     * I en celle: kun ren tekst, paa én linje. En celle i markdown kan
     * hverken rumme et afsnit eller et billede - og HTML fra et regneark
     * ville komme med sin egen tabel inden i cellen.
     */
    if (tabelCelle(e.target)) {
      e.preventDefault();
      const t = (e.clipboardData && e.clipboardData.getData('text/plain')) || '';
      document.execCommand('insertText', false, t.replace(/\s*[\r\n\t]+\s*/g, ' ').trim());
      return;
    }
    indsaetRent(e, el, null);
  });
  /*
   * ⌘C/⌘X paa en markering med billeder: browserens egen kopi FOERST (saa
   * noget altid naar frem), og straks efter billederne oven i - se
   * `kopierMedBilleder`. Tasten er brugerhandlingen, der tillader det.
   */
  el.addEventListener('copy', dokKopiMedBilleder);
  el.addEventListener('cut', dokKopiMedBilleder);
  el.addEventListener('dragover', (e) => {
    if (e.dataTransfer && [...(e.dataTransfer.types || [])].includes('Files')) {
      e.preventDefault();
      el.classList.add('traekker');
    }
  });
  el.addEventListener('dragleave', () => el.classList.remove('traekker'));
  el.addEventListener('drop', (e) => {
    if (!e.dataTransfer || !e.dataTransfer.files || !e.dataTransfer.files.length) return;
    e.preventDefault();
    el.classList.remove('traekker');
    if (tabelCelle(e.target)) { toast('Drop files outside the table.'); return; }
    indsaetRent(e, el, null);
  });
  el.addEventListener('focus', () => { visDokVaerktoej(); });
  el.addEventListener('blur', () => {
    setTimeout(() => {
      const a = document.activeElement;
      if (a && a.closest && a.closest('#blokVaerktoej, #tabelBar, #wikiforslag, #linkBoble')) return;
      if (dokHarFokus()) return;
      lukWikiForslag();
      skjulDokVaerktoej();
    }, 0);
  });

  /*
   * Fluebenene - delegeret, saa ogsaa en raekke, man lige har lavet med
   * Enter, virker. Klikket aendrer kun `aria-checked`; observatoeren ser det
   * og skriver noten, som ved alle andre aendringer.
   */
  el.addEventListener('mousedown', (e) => {
    dok.udenfor = null;
    lukFormMenu();
    if (e.target.closest('.tjek-boks')) e.preventDefault();
  });
  el.addEventListener('click', (e) => {
    const boks = e.target.closest('.tjek-boks');
    if (!boks || !el.contains(boks)) return;
    e.preventDefault();
    e.stopPropagation();
    const nu = boks.getAttribute('aria-checked') === 'true';
    boks.setAttribute('aria-checked', String(!nu));
    boks.textContent = !nu ? '✓' : '';
    if (boks.parentElement) boks.parentElement.classList.toggle('er-tjekket', !nu);
  });

}

/* --------------------------------------------------------- vaerktoejet */

/*
 * Vaerktoejslinjen svaever over den blok, markoeren staar i - til hoejre,
 * saa den daekker mindst muligt. Samme knapper som den rige blok havde; de
 * arbejder paa `#dok` i stedet for et enkelt afsnit.
 */
function visDokVaerktoej() {
  const host = document.getElementById('noteBody');
  if (!host || !dokAktiv()) return;
  // I en tabelcelle staar tabellens egen linje i stedet (p18_tabel.js).
  if (tabelCelleVedMarkoer()) { visTabelBar(); return; }
  let linje = document.getElementById('blokVaerktoej');
  if (linje && !linje.classList.contains('dok-vaerktoej')) return;
  if (!linje) {
    const ramme = document.createElement('div');
    ramme.innerHTML = vaerktoejslinjeHtml(true, true);
    linje = ramme.firstElementChild;
    linje.classList.add('dok-vaerktoej');
    const hj = document.createElement('button');
    hj.className = 'vt-knap vt-tekst';
    hj.type = 'button';
    hj.tabIndex = -1;
    hj.id = 'dokHjaelp';
    hj.title = 'How to write this';
    hj.setAttribute('aria-label', 'How to write this');
    hj.textContent = '?';
    // Link-knappen - ⌘K's knap, saa den ogsaa findes paa en telefon.
    const lk = document.createElement('button');
    lk.className = 'vt-knap vt-tekst';
    lk.type = 'button';
    lk.tabIndex = -1;
    lk.dataset.link = '1';
    lk.title = 'Link (⌘K)';
    lk.setAttribute('aria-label', 'Link');
    lk.textContent = 'Link';
    const md = linje.querySelector('[data-raa]');
    linje.insertBefore(lk, md || null);
    // »Turn into« - tekst eller overskrift, uden at kunne markdown.
    const fm = document.createElement('button');
    fm.className = 'vt-knap vt-tekst';
    fm.type = 'button';
    fm.tabIndex = -1;
    fm.dataset.form = '1';
    fm.title = 'Turn into text or a heading';
    fm.setAttribute('aria-label', 'Turn into text or a heading');
    fm.setAttribute('aria-haspopup', 'menu');
    fm.innerHTML = 'H<span class="vt-pil" aria-hidden="true">▾</span>';
    linje.insertBefore(fm, linje.querySelector('[data-goer]'));
    // »Table« - en ny tabel, der redigeres som tabel (v122).
    const tb = document.createElement('button');
    tb.className = 'vt-knap vt-tekst';
    tb.type = 'button';
    tb.tabIndex = -1;
    tb.dataset.nytabel = '1';
    tb.title = 'Insert a table';
    tb.setAttribute('aria-label', 'Insert a table');
    tb.textContent = 'Table';
    linje.insertBefore(tb, lk);
    linje.appendChild(hj);
    host.appendChild(linje);
    bindDokVaerktoej(linje);
  }
  placerDokVaerktoejVedMarkoer();
}

function skjulDokVaerktoej() {
  lukFormMenu();
  const linje = document.getElementById('blokVaerktoej');
  if (linje && linje.classList.contains('dok-vaerktoej')) linje.remove();
  document.body.classList.remove('dok-skriver');
}

function placerDokVaerktoejVedMarkoer() {
  let linje = document.getElementById('blokVaerktoej');
  // `focus` kommer ikke altid (et vindue uden fokus, et programmatisk
  // fokus) - men markoeren flytter sig altid. Saa ogsaa herfra.
  if (tabelCelleVedMarkoer()) return;
  if (!linje && dokHarFokus()) { visDokVaerktoej(); return; }
  if (!linje || !linje.classList.contains('dok-vaerktoej') || !dokHarFokus()) return;
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount) return;
  /*
   * Paa en telefon staar linjen i BUNDEN, lige over tastaturet - som i
   * Noter. Over blokken daekkede den teksten over det afsnit, man skrev i,
   * og der er ingen plads i siden af paa 375 px. `visualViewport` er den
   * del af skaermen, tastaturet ikke daekker.
   */
  if (smalSkaerm()) {
    const vv = window.visualViewport;
    const under = vv ? Math.max(0, window.innerHeight - (vv.height + vv.offsetTop)) : 0;
    linje.classList.add('bund');
    linje.style.top = '';
    linje.style.bottom = `${under}px`;
    document.body.classList.add('dok-skriver');
    return;
  }
  linje.classList.remove('bund');
  linje.style.bottom = '';
  const barn = dokBarn(sel.getRangeAt(0).startContainer);
  const host = document.getElementById('noteBody');
  if (!barn || barn.nodeType !== 1 || !host) return;
  /*
   * Over den LINJE, markoeren staar paa - ikke over blokken. I et langt
   * afsnit stod linjen ellers en skaermhoejde over det, man skrev i, og var
   * afsnittet rullet op under topbjaelken, lagde den sig oven paa soegefeltet
   * (Andreas' skaermbillede, 2026-09-25). Ville den havne under bjaelken,
   * staar den UNDER markoerens linje i stedet.
   */
  const hr = host.getBoundingClientRect();
  let r = sel.getRangeAt(0).getBoundingClientRect();
  if (!r || (!r.height && !r.width)) r = barn.getBoundingClientRect();
  const bjaelke = document.querySelector('.topbar');
  const loft = bjaelke ? bjaelke.getBoundingClientRect().bottom : 0;
  const h = linje.offsetHeight;
  const over = r.top - h - 6;
  const y = over >= loft + 4 ? over : r.bottom + 6;
  linje.style.top = `${Math.round(y - hr.top)}px`;
}

function bindDokVaerktoej(linje) {
  const el = dok.el;
  const stop = (e) => { e.preventDefault(); e.stopPropagation(); };

  const filKnap = linje.querySelector('[data-fil]');
  if (filKnap) {
    filKnap.addEventListener('mousedown', stop);
    filKnap.addEventListener('click', (e) => {
      stop(e);
      const inp = document.createElement('input');
      inp.type = 'file';
      inp.multiple = true;
      inp.style.display = 'none';
      document.body.appendChild(inp);
      inp.addEventListener('change', async () => {
        const valgte = [...inp.files];
        inp.remove();
        if (valgte.length) await indsaetFilerIBlok(valgte, el, null);
      });
      inp.click();
    });
  }
  linje.querySelectorAll('[data-genvej]').forEach((k) => {
    k.addEventListener('mousedown', (e) => {
      stop(e);
      const g = TEKSTGENVEJE.find((x) => x.ord === k.dataset.genvej);
      if (g) indsaetVedMarkoer(el, g.lav(new Date()));
    });
  });
  const tjekKnap = linje.querySelector('[data-blokform="tjekliste"]');
  if (tjekKnap) tjekKnap.addEventListener('mousedown', (e) => { stop(e); skiftTjekliste(el, null); });
  linje.querySelectorAll('[data-goer]').forEach((k) => {
    k.addEventListener('mousedown', (e) => {
      stop(e);
      if (k.dataset.goer === 'code' && kodeKnapGiverBlok(el)) {
        if (markeringOverFlereLinjer() || !dokLinjeTilKodeblok()) lavKodeblok(el, null);
        return;
      }
      omslut(el, k.dataset.goer);
    });
  });
  // MD: hele noten som markdown - dokumentet ER hele noten, saa det er det
  // omfang, knappen betyder her.
  const md = linje.querySelector('[data-raa]');
  if (md) {
    md.addEventListener('mousedown', (e) => {
      stop(e);
      const b = dokBlokVedMarkoer();
      editor.raaBlok = false;
      editor.raaNote = true;
      editor.aabenBlok = b ? b.fra : 0;
      tegnKrop();
    });
  }
  const hj = linje.querySelector('#dokHjaelp');
  if (hj) hj.addEventListener('mousedown', (e) => { stop(e); visSyntaksPanel(); });
  const lk = linje.querySelector('[data-link]');
  if (lk) lk.addEventListener('mousedown', (e) => { stop(e); dokLinkGenvej(); });
  const fm = linje.querySelector('[data-form]');
  if (fm) fm.addEventListener('mousedown', (e) => { stop(e); visFormMenu(fm); });
  const tb = linje.querySelector('[data-nytabel]');
  if (tb) tb.addEventListener('mousedown', (e) => { stop(e); dokNyTabel(); });
}

/* ----------------------------------------------------- [[forslag]] */

/*
 * `[[note]]`-forslagene. Samme adapter som den rige blok - men panelet
 * laegges UDEN FOR dokumentet og placeres ved markoeren. Inde i dokumentet
 * ville det blive en del af teksten.
 */
function dokWikiAdapter() {
  const a = wikiAdapter(dok.el, null);
  if (!a) return null;
  const host = document.getElementById('noteBody');
  Object.defineProperty(a, 'parentNode', { get: () => host });
  Object.defineProperty(a, 'nextSibling', { get: () => null });
  /*
   * Naar et forslag er valgt, staar `[[Titel]]` som raa tekst. Tegn om, saa
   * det bliver det link, det er - med markoeren lige efter det. Foer stod
   * de firkantede parenteser der, til noten blev aabnet igen.
   */
  a.dispatchEvent = () => { dokTegnOmVedMarkoer(); };
  return a;
}

function placerDokWiki() {
  const panel = document.getElementById('wikiforslag');
  const host = document.getElementById('noteBody');
  const sel = window.getSelection();
  if (!panel || !host || !sel || !sel.rangeCount) return;
  const r = sel.getRangeAt(0).getBoundingClientRect();
  const h = host.getBoundingClientRect();
  panel.classList.add('dok-wiki');
  panel.style.top = `${r.bottom - h.top + 6}px`;
  panel.style.left = `${Math.max(0, Math.min(r.left - h.left, h.width - 280))}px`;
}

/* --------------------------------------------------------------- klik */

/**
 * Et klik i dokumentet. Teksten er browserens - vi tager kun det, der ikke er
 * tekst: links, oeerne og det tomme areal under noten.
 *
 * @returns {boolean} sandt, hvis klikket er haandteret her.
 */
function dokKlik(e) {
  if (!dokAktiv()) return false;
  const host = document.getElementById('noteBody');
  if (e.target.closest('.blok-greb, .blok-menu, .blok-indsaet, #blokVaerktoej, #tabelBar, #wikiforslag, #linkBoble')) return true;

  const a = e.target.closest('a');
  if (a && dok.el.contains(a)) {
    /*
     * Et klik saetter markoeren i linket, og boblen under det viser adressen
     * med »Open« og »Edit« (se link-boblen nederst). ⌘/Ctrl-klik foelger
     * linket direkte, som i de fleste editorer.
     *
     * Foer (v85's foerste udgave) fulgte et klik ALTID linket - saa kunne man
     * hverken komme ind i teksten eller naa adressen (Andreas, 2026-09-24).
     */
    e.preventDefault();
    if (e.metaKey || e.ctrlKey) foelgLink(a);
    return true;
  }

  const oe = e.target.closest('.dok-oe');
  /*
   * En tabel aabner IKKE som markdown ved et klik (v122): cellerne kan
   * skrives i, og teksten kan markeres og kopieres, som den ser ud. Et klik
   * paa en kant eller i rammen ved siden af saetter markoeren i naermeste celle.
   */
  if (oe && dok.el.contains(oe) && oe.classList.contains('dok-tabel')) {
    // Klikket efter et traek hen over cellerne: markeringen bliver (v125).
    if (tabel.felt) return true;
    if (!tabelCelle(e.target)) {
      const c = e.target.closest('th, td') || oe.querySelector('th, td');
      if (c) tabelFokus(c, false);
    }
    return true;
  }
  if (oe && dok.el.contains(oe)) {
    // Knapperne paa en oe (Copy, GitHub-opdatering) klarer sig selv.
    if (e.target.closest('button, img')) return true;
    const fra = dokFra(oe);
    // Et klik paa sprog-maerket (»TEXT«, »SQL«) aabner med markoeren i sproget.
    if (e.target.closest('.kodeblok-sprog')) editor.markoerTil = 'sprog';
    if (fra !== null) { dokTvingSkriv(); aabnBlok(fra); }
    return true;
  }

  // Under det sidste afsnit: markoeren til sidst i noten.
  if (e.target === host) { dokSaetMarkoer('slut'); return true; }
  return dok.el.contains(e.target);
}

/**
 * Paa en telefon: markoerens linje skal staa FRI af bundlinjen - med en
 * linje luft under (Andreas, 2026-12-08: »den nederste linje bliver skjult
 * af menuen«). Linjen ligger over tastaturet, og browseren ruller kun
 * markoeren fri af TASTATURET, ikke af en linje, vi selv har lagt der.
 *
 * Kaldes kun, naar markoeren flytter sig, eller tastaturet kommer op - IKKE
 * naar man selv ruller (`visualViewport` scroll): saa ville man blive hevet
 * tilbage til markoeren, hver gang man kiggede et andet sted hen.
 */
function holdMarkoerFriAfBundlinje() {
  if (!smalSkaerm() || !dokAktiv() || !dokHarFokus()) return;
  const linje = document.querySelector('#tabelBar.bund, #blokVaerktoej.bund');
  const sel = window.getSelection();
  if (!linje || !sel || !sel.rangeCount) return;
  const range = sel.getRangeAt(0).cloneRange();
  range.collapse(false);
  let r = range.getBoundingClientRect();
  if (!r || (!r.height && !r.top)) {
    // En tom linje har intet rektangel - saa afsnittet, markoeren staar i.
    const n = range.endContainer;
    const el = n && (n.nodeType === 1 ? n : n.parentElement);
    if (!el || !dok.el.contains(el)) return;
    r = el.getBoundingClientRect();
  }
  // En hel linje luft: markoerens hoejde er kun skriftens (~19 px), en
  // linje i noten med linjeafstand er ~30. Maalt i 375 px: 19 px gav 28 px
  // luft - mindre end en linje.
  const luft = Math.max(36, (r.height || 20) * 2);
  const graense = linje.getBoundingClientRect().top - luft - 8;
  const for_langt = r.bottom - graense;
  if (for_langt > 1) rulTil(rulletNed() + Math.ceil(for_langt));
}

let holdMarkoerTimer = null;
function holdMarkoerFriSnart() {
  clearTimeout(holdMarkoerTimer);
  // Efter placeringen af linjen (samme haendelse) og efter browserens egen
  // rulning til markoeren - ellers maales mod en linje, der stadig flytter sig.
  holdMarkoerTimer = setTimeout(holdMarkoerFriAfBundlinje, 60);
}

// ÉN lytter for hele appen - ikke én pr. optegning.
document.addEventListener('selectionchange', placerDokVaerktoejVedMarkoer);
document.addEventListener('selectionchange', holdMarkoerFriSnart);
if (window.visualViewport) window.visualViewport.addEventListener('resize', holdMarkoerFriSnart);
// Tastaturet paa en telefon aendrer den synlige del - linjen foelger med.
if (window.visualViewport) {
  window.visualViewport.addEventListener('resize', placerDokVaerktoejVedMarkoer);
  window.visualViewport.addEventListener('scroll', placerDokVaerktoejVedMarkoer);
}

/* ============================================================ link-boblen */

/*
 * »Hvordan kan jeg rette et link?« (Andreas, 2026-09-24).
 *
 * I dokumentet FULGTE et klik linket - saa man kunne hverken komme ind i
 * teksten eller naa adressen, uden at gaa over i markdown. Nu som i Google
 * Docs: et klik saetter markoeren i linket, og en boble under det viser
 * adressen med »Open«, »Edit« og »Remove link«. ⌘/Ctrl-klik foelger linket
 * direkte, og ⌘K laver et nyt af den markerede tekst.
 *
 * Boblen rører kun DOM'en (linkets tekst, `data-md`, eller pakker det ud).
 * Observatoeren ser aendringen og skriver noten - samme vej som alt andet.
 */
const linkBoble = { el: null, a: null, redigerer: false, omraade: null };

/** Det link, markoeren staar i - eller null. `[[doede]]` er et <span> og taeller ikke. */
function dokLinkVedMarkoer() {
  const sel = window.getSelection();
  if (!dokAktiv() || !sel || !sel.rangeCount) return null;
  const n = sel.getRangeAt(0).startContainer;
  const el = n.nodeType === 1 ? n : n.parentElement;
  const a = el && el.closest('a');
  return a && dok.el.contains(a) ? a : null;
}

/** Adressen, som den staar i NOTEN - ikke den, appen viser. */
function linkAdresse(a) {
  if (a.classList.contains('notelink')) return '';
  return a.getAttribute('data-md') || a.getAttribute('href') || '';
}

/** Hvad adressen er, sagt til et menneske. */
function linkVisning(a) {
  if (a.classList.contains('notelink')) return `Note: ${a.textContent}`;
  const adr = linkAdresse(a);
  const note = /^sagu-note:([a-f0-9]{32})$/.exec(adr) || /^#note-([a-f0-9]{32})$/.exec(adr);
  if (note) {
    const t = (state.tree || []).find((x) => x.id === note[1]);
    return `Note: ${t ? (t.title || 'Untitled') : 'a note'}`;
  }
  if (/^sagu:/.test(adr)) return 'Attached file';
  return adr.replace(/^https?:\/\//, '');
}

/** Foelg linket - kun til adresser, der maa foelges herfra. */
function foelgLink(a) {
  const href = a.getAttribute('href') || '';
  if (href.startsWith('#note-')) { aabnNote(href.slice(6)); return; }
  if (/^(https?:|mailto:)/i.test(href) || href.startsWith('/api/v1/files/')) {
    window.open(a.href, '_blank', 'noopener');
  }
}

/*
 * »Download« i boblen (Andreas, 2026-10-02).
 *
 * Et `<a download>` paa Sagus EGEN adresse: browseren gemmer filen i stedet
 * for at vise den, ogsaa naar serveren svarer `inline` (billeder, PDF). Uden
 * en vaerdi i `download` tager browseren navnet fra serverens
 * `Content-Disposition`, saa filen hedder det, den hed, da den blev lagt op.
 * Kun `/api/v1/files/` - en fremmed adresse ignorerer `download` alligevel,
 * og et billede, der stadig uploades, har endnu ingen fil at hente.
 */
function kanHentes(adr) {
  return String(adr || '').startsWith('/api/v1/files/');
}

function hentFilNed(adr) {
  if (!kanHentes(adr)) return;
  const a = document.createElement('a');
  a.href = adr;
  a.setAttribute('download', '');
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

function lukLinkBoble() {
  if (linkBoble.el) linkBoble.el.remove();
  linkBoble.el = null;
  linkBoble.a = null;
  linkBoble.redigerer = false;
  linkBoble.omraade = null;
}

function placerLinkBoble() {
  const b = linkBoble.el;
  const host = document.getElementById('noteBody');
  if (!b || !host) return;
  const hr = host.getBoundingClientRect();
  let r = null;
  if (linkBoble.a && linkBoble.a.isConnected) r = linkBoble.a.getBoundingClientRect();
  else if (linkBoble.omraade) r = linkBoble.omraade.getBoundingClientRect();
  if (!r) return;
  b.style.top = `${r.bottom - hr.top + 6}px`;
  b.style.left = `${Math.max(0, Math.min(r.left - hr.left, hr.width - b.offsetWidth))}px`;
}

/** Visningen: adressen og tre knapper. */
function visLinkBoble(a) {
  const host = document.getElementById('noteBody');
  if (!host) return;
  if (linkBoble.el && linkBoble.a === a && !linkBoble.redigerer) { placerLinkBoble(); return; }
  lukLinkBoble();
  const b = document.createElement('div');
  b.className = 'linkboble';
  b.id = 'linkBoble';
  const kanFoelges = !a.classList.contains('notelink') || (a.getAttribute('href') || '').startsWith('#note-');
  b.innerHTML = `
    <button type="button" class="linkboble-adr" data-lb="aabn" title="Open">${esc(linkVisning(a))}</button>
    ${kanFoelges ? '<button type="button" class="linkboble-knap" data-lb="aabn">Open</button>' : ''}
    ${kanHentes(a.getAttribute('href')) ? '<button type="button" class="linkboble-knap" data-lb="hent">Download</button>' : ''}
    <button type="button" class="linkboble-knap" data-lb="ret">Edit</button>
    <button type="button" class="linkboble-knap" data-lb="fjern">Remove link</button>`;
  host.appendChild(b);
  linkBoble.el = b;
  linkBoble.a = a;
  // `mousedown` + preventDefault: markoeren bliver i linket, mens man trykker.
  b.addEventListener('mousedown', (e) => { if (!e.target.closest('input')) e.preventDefault(); });
  b.querySelectorAll('[data-lb]').forEach((k) => {
    k.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const hvad = k.dataset.lb;
      if (hvad === 'aabn') { foelgLink(a); return; }
      if (hvad === 'hent') { hentFilNed(a.getAttribute('href')); return; }
      if (hvad === 'ret') { visLinkRet(a, null); return; }
      if (hvad === 'fjern') {
        lukLinkBoble();
        pakUd(a);       // teksten bliver staaende; observatoeren skriver noten
      }
    });
  });
  placerLinkBoble();
}

/**
 * Redigeringen: tekst og adresse. `a` er et eksisterende link - eller null
 * for et NYT, og saa er `omraade` den markering, det skal laegges om.
 */
function visLinkRet(a, omraade) {
  const host = document.getElementById('noteBody');
  if (!host) return;
  lukLinkBoble();
  const notelink = !!(a && a.classList.contains('notelink'));
  const b = document.createElement('div');
  b.className = 'linkboble ret';
  b.id = 'linkBoble';
  const tekst = a ? a.textContent : (omraade ? omraade.toString() : '');
  const adr = a ? linkAdresse(a) : '';
  b.innerHTML = `
    <label class="linkboble-felt"><span>${notelink ? 'Note title' : 'Text'}</span>
      <input type="text" id="lbTekst" value="${esc(tekst)}" autocomplete="off"></label>
    ${notelink ? '' : `<label class="linkboble-felt"><span>Link</span>
      <input type="text" id="lbAdr" value="${esc(adr)}" placeholder="https://…" autocomplete="off"
        spellcheck="false"></label>`}
    <div class="linkboble-knapper">
      <button type="button" class="btn ghost" data-lb="annuller">Cancel</button>
      <button type="button" class="btn primary" data-lb="gem">${a ? 'Save' : 'Add link'}</button>
    </div>`;
  host.appendChild(b);
  linkBoble.el = b;
  linkBoble.a = a;
  linkBoble.redigerer = true;
  linkBoble.omraade = omraade;
  placerLinkBoble();

  const tekstFelt = b.querySelector('#lbTekst');
  const adrFelt = b.querySelector('#lbAdr');
  (a || tekst ? (adrFelt || tekstFelt) : tekstFelt).focus();
  (adrFelt || tekstFelt).select();

  const tilbage = () => {
    // Markoeren tilbage i noten - efter linket, eller hvor man stod.
    dok.el.focus({ preventScroll: true });
    const sel = window.getSelection();
    const r = document.createRange();
    if (linkBoble.a && linkBoble.a.isConnected) { r.setStartAfter(linkBoble.a); r.collapse(true); }
    else if (omraade) { r.setStart(omraade.endContainer, omraade.endOffset); r.collapse(true); }
    else return;
    sel.removeAllRanges();
    sel.addRange(r);
  };

  const gem = () => {
    const nyTekst = tekstFelt.value.trim();
    const nyAdr = adrFelt ? adrFelt.value.trim() : '';
    if (!notelink && !nyAdr) {
      // Uden adresse er det ikke et link. Et eksisterende pakkes ud.
      if (a) { const x = a; lukLinkBoble(); pakUd(x); } else lukLinkBoble();
      dok.el.focus({ preventScroll: true });
      return;
    }
    let el = a;
    if (!el) {
      el = document.createElement('a');
      if (omraade) { omraade.deleteContents(); omraade.insertNode(el); } else return;
    }
    el.textContent = nyTekst || (notelink ? el.textContent : nyAdr);
    if (!notelink) {
      /*
       * Adressen staar i `data-md` - det er den, oversaetteren skriver. `href`
       * er kun til at foelge linket herfra, og kun til det, der MAA foelges:
       * en `javascript:`-adresse bliver aldrig et href (se `sikkerUrl`).
       */
      el.setAttribute('data-md', nyAdr);
      el.removeAttribute('data-auto');
      el.removeAttribute('data-tom');
      el.removeAttribute('data-billede');
      const note = /^sagu-note:([a-f0-9]{32})$/.exec(nyAdr);
      if (note) el.setAttribute('href', `#note-${note[1]}`);
      else if (/^(https?:\/\/|mailto:)/i.test(nyAdr)) el.setAttribute('href', nyAdr);
      else el.setAttribute('href', '#');
      if (/^https?:/i.test(nyAdr)) { el.target = '_blank'; el.rel = 'noopener noreferrer'; }
    }
    linkBoble.a = el;
    tilbage();
    lukLinkBoble();
  };

  b.querySelector('[data-lb="gem"]').addEventListener('click', (e) => { e.preventDefault(); gem(); });
  b.querySelector('[data-lb="annuller"]').addEventListener('click', (e) => {
    e.preventDefault();
    tilbage();
    lukLinkBoble();
  });
  b.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); gem(); }
    if (e.key === 'Escape') { e.preventDefault(); tilbage(); lukLinkBoble(); }
  });
}

/** ⌘K: ret linket, markoeren staar i - eller lav et af det markerede. */
function dokLinkGenvej() {
  const a = dokLinkVedMarkoer();
  if (a) { visLinkRet(a, null); return; }
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount) return;
  const r = sel.getRangeAt(0);
  // Et link ligger INDE i ét afsnit - en markering over to afsnit kan ikke
  // blive ét link. Saa markeres kun det, der staar i det foerste.
  if (dokBarn(r.startContainer) !== dokBarn(r.endContainer)) {
    const barn = dokBarn(r.startContainer);
    if (barn) r.setEnd(barn, barn.childNodes.length);
  }
  visLinkRet(null, r.cloneRange());
}

/* Boblen foelger markoeren: i et link vises den, ude af det lukker den. */
document.addEventListener('selectionchange', () => {
  if (linkBoble.redigerer) return;
  if (!dokHarFokus()) {
    const a = document.activeElement;
    if (!(a && a.closest && a.closest('#linkBoble'))) lukLinkBoble();
    return;
  }
  // Et markeret billede har sin egen boble (se billederne nedenfor).
  if (dokValgtBillede()) return;
  const a = dokLinkVedMarkoer();
  if (a) visLinkBoble(a); else lukLinkBoble();
});

/* ============================================================== billeder */

/*
 * »Hvordan sletter jeg billeder eller markerer dem, saa jeg kan kopiere og
 * flytte dem rundt?« (Andreas, 2026-09-24).
 *
 * Et klik paa et billede aabnede det stort, og saa var der ingen vej til at
 * markere det. Nu er billedet en MARKERING som alt andet: et klik lægger
 * markeringen om billedet, og saa virker Backspace, ⌘C, ⌘X og ⌘V, som de
 * goer paa tekst. Et billede kan ogsaa traekkes et andet sted hen i noten -
 * det er browserens eget traek, og observatoeren ser begge afsnit aendre sig.
 *
 * Kopien bevarer billedet: det markerede har `data-md` (`sagu:<id>`), og
 * indsaet laeser HTML'en gennem `tilMarkdown`, som skriver den adresse.
 */
function dokMarkerBillede(img) {
  if (!dokAktiv()) return;
  dok.el.focus({ preventScroll: true });
  const r = document.createRange();
  r.selectNode(img);
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(r);
  visBilledBoble(img);
}

/**
 * En markering med billeder paa udklipsholderen - saa andre programmer faar
 * BILLEDERNE og ikke en adresse.
 *
 * Browserens egen kopi af et <img> er HTML med Sagus adresse, og den ligger
 * bag login. Claude-appen fik derfor »image.png« (v88 rettede det med en
 * PNG), og OneNote paa Windows fik »Fra <https://sagu.dk/#note-…>« og intet
 * billede (Andreas, 2026-09-25): OneNote tager HTML'en frem for PNG'en og
 * kan ikke hente adressen.
 *
 * Derfor som hele-noten-kopien, der er maalt i OneNote (p6, `skrivToFlavours`):
 * billederne lagt IND i HTML'en som `data:`-adresser. Og er markeringen ét
 * billede, kommer det ogsaa med som ren `image/png` til de programmer, der
 * kun tager et billede. `data-md` (`sagu:<id>`) bliver paa hvert <img>, saa
 * et indsaet i Sagu er det SAMME billede og ikke en ny fil (`indsaetRent`).
 *
 * Loefterne gives til `ClipboardItem` MED DET SAMME, inde i klikket/tasten -
 * Safari naegter en skrivning, der foerst kommer efter et `await`.
 */
function tilDataUrl(src) {
  return fetch(src).then((svar) => {
    if (!svar.ok) throw new Error('Could not read the image.');
    return svar.blob();
  }).then((blob) => new Promise((ok, nej) => {
    const l = new FileReader();
    l.onload = () => ok(l.result);
    l.onerror = () => nej(new Error('kunne ikke laese'));
    l.readAsDataURL(blob);
  }));
}

async function kopierMedBilleder(fragment, ren, eneste) {
  if (!navigator.clipboard || !window.ClipboardItem) return false;
  const ramme = document.createElement('div');
  ramme.appendChild(fragment);
  ramme.querySelectorAll(DOK_PYNT).forEach((x) => x.remove());
  ramme.querySelectorAll('img').forEach((x) => x.classList.remove('valgt'));
  const html = Promise.all([...ramme.querySelectorAll('img')].map(async (img) => {
    try { img.setAttribute('src', await tilDataUrl(img.getAttribute('src'))); } catch { /* adressen bliver */ }
    img.removeAttribute('loading');
  })).then(() => new Blob([ramme.innerHTML], { type: 'text/html' }));

  const typer = { 'text/html': html };
  if (ren) typer['text/plain'] = new Blob([ren], { type: 'text/plain' });
  if (eneste) typer['image/png'] = tilPngBlob(eneste.getAttribute('src'));
  try {
    await navigator.clipboard.write([new ClipboardItem(typer)]);
    return true;
  } catch (ex1) {
    // Nogle browsere tager ikke alle formater paa én gang - saa det vigtigste.
    try {
      const enkelt = eneste ? { 'image/png': tilPngBlob(eneste.getAttribute('src')) } : { 'text/html': html };
      await navigator.clipboard.write([new ClipboardItem(enkelt)]);
      return true;
    } catch (ex2) {
      // Hvad browseren sagde, staar i konsollen - »kunne ikke« alene er svaert
      // at fejlsoege paa en maskine, man ikke sidder ved.
      if (window.console) console.warn('billedkopi afvist', ex1 && ex1.message, ex2 && ex2.message);
      return false;
    }
  }
}

/** Ét billede - Copy-knappen i billedets boble. */
function kopierBilledeUdklip(img) {
  const r = document.createRange();
  r.selectNode(img);
  return kopierMedBilleder(r.cloneContents(), '', img);
}

/**
 * ⌘C/Ctrl+C og ⌘X i dokumentet: er der billeder i markeringen, dem med.
 *
 * Er det ren tekst, skriver vi SELV HTML'en - browserens egen kopi var ikke
 * den rigtige. Chrome og Edge lægger de BEREGNEDE stilarter ind i
 * `text/html` (`style="background-color: …; color: …; font-family: …"`),
 * også notens baggrundsfarve. Teams paa Windows viste den som en farvet
 * baggrund bag den indsatte tekst (Andreas, 2026-11-27). Vores egen kopi er
 * markeringens DOM uden `style` - overskrifter, fed, lister og links kommer
 * med, farverne bliver hjemme.
 */
function dokKopiMedBilleder(e) {
  const sel = window.getSelection();
  if (!dokAktiv() || !sel || !sel.rangeCount || sel.isCollapsed) return;
  const r = sel.getRangeAt(0);
  const fragment = r.cloneContents();
  if (!fragment.querySelector || !fragment.querySelector('img')) {
    renTekstKopi(e, fragment, String(sel));
    return;
  }
  kopierMedBilleder(fragment, String(sel).trim(), dokValgtBillede());
}

/** Markeringens HTML uden Sagus pynt og uden indlejrede stilarter. */
function renKopiHtml(fragment) {
  const ramme = document.createElement('div');
  ramme.appendChild(fragment);
  ramme.querySelectorAll(DOK_PYNT).forEach((x) => x.remove());
  ramme.querySelectorAll('*').forEach((x) => {
    x.removeAttribute('style');
    x.removeAttribute('contenteditable');
    x.removeAttribute('spellcheck');
  });
  return ramme.innerHTML;
}

/**
 * Laeg ren tekst + ren HTML paa udklipsholderen gennem selve haendelsen
 * (synkront, ingen tilladelse). Ved ⌘X slettes markeringen bagefter med
 * browserens egen sletning, saa ⌘Z bringer den tilbage.
 */
function renTekstKopi(e, fragment, ren) {
  if (!e || !e.clipboardData) return;
  try {
    e.clipboardData.setData('text/plain', ren);
    e.clipboardData.setData('text/html', renKopiHtml(fragment));
  } catch { return; } // browserens egen kopi er bedre end ingen
  e.preventDefault();
  if (e.type === 'cut') document.execCommand('delete');
}

/** Det billede, markeringen er - praecis ét, og intet andet. */
function dokValgtBillede() {
  const sel = window.getSelection();
  if (!dokAktiv() || !sel || !sel.rangeCount || sel.isCollapsed) return null;
  const r = sel.getRangeAt(0);
  if (r.startContainer !== r.endContainer || r.endOffset - r.startOffset !== 1) return null;
  const n = r.startContainer.childNodes[r.startOffset];
  return n && n.nodeName === 'IMG' && dok.el.contains(n) ? n : null;
}

function visBilledBoble(img) {
  const host = document.getElementById('noteBody');
  if (!host) return;
  if (linkBoble.el && linkBoble.a === img) { placerLinkBoble(); return; }
  lukLinkBoble();
  dok.el.querySelectorAll('img.valgt').forEach((x) => x.classList.remove('valgt'));
  img.classList.add('valgt');
  const b = document.createElement('div');
  b.className = 'linkboble';
  b.id = 'linkBoble';
  b.innerHTML = `
    <button type="button" class="linkboble-knap" data-bb="vis">View</button>
    <button type="button" class="linkboble-knap" data-bb="kopi">Copy</button>
    ${kanHentes(img.getAttribute('src')) ? '<button type="button" class="linkboble-knap" data-bb="hent">Download</button>' : ''}
    <button type="button" class="linkboble-knap farlig" data-bb="slet">Delete</button>
    <span class="linkboble-hint meta">Drag to move · ⌘X ⌘V</span>`;
  host.appendChild(b);
  linkBoble.el = b;
  linkBoble.a = img;
  b.addEventListener('mousedown', (e) => e.preventDefault());
  b.querySelectorAll('[data-bb]').forEach((k) => {
    k.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const hvad = k.dataset.bb;
      if (hvad === 'vis') { visLightbox(img.getAttribute('src'), img.getAttribute('alt')); return; }
      if (hvad === 'hent') { hentFilNed(img.getAttribute('src')); return; }
      if (hvad === 'kopi') {
        kopierBilledeUdklip(img).then((ok) => {
          toast(ok ? 'Image copied — paste it here or in any other app.'
            : 'Could not copy the image here — use View, then Copy image.');
        });
        return;
      }
      if (hvad === 'slet') {
        lukLinkBoble();
        dokMarkerBillede(img);
        // Gennem browserens egen sletning, saa ⌘Z bringer billedet tilbage.
        if (!document.execCommand('delete')) img.remove();
        lukLinkBoble();
        toast('Image removed. ⌘Z brings it back.');
      }
    });
  });
  placerLinkBoble();
}

/* Markeringen af et billede kan ses - og boblen gaar, naar markeringen gaar. */
document.addEventListener('selectionchange', () => {
  if (!dokAktiv()) return;
  const img = dokValgtBillede();
  dok.el.querySelectorAll('img.valgt').forEach((x) => { if (x !== img) x.classList.remove('valgt'); });
  if (img) { img.classList.add('valgt'); visBilledBoble(img); return; }
  if (linkBoble.a && linkBoble.a.nodeName === 'IMG' && !linkBoble.redigerer) lukLinkBoble();
});

/* ========================================================= filer ind (v91) */

/*
 * »Nu virker det, men den tager lidt tid, foer den saetter billedet ind«
 * (Andreas, 2026-09-25).
 *
 * Tiden er uploaden: billedet skaleres (op til 1.600 px) og sendes hele vejen
 * til serveren, og et skaermbillede fra Windows er stort. Det kan ikke goeres
 * meget hurtigere - men det behoever ikke at SES. Billedet staar i noten med
 * det samme, vist fra ens egen maskine (`URL.createObjectURL`) med en
 * diskret »Uploading…«, og man kan skrive videre imens. Naar uploaden er
 * faerdig, bliver pladsholderen til billedets markdown, og noten tegnes om -
 * markoeren staar, hvor man selv har sat den.
 *
 * Pladsholderen er PYNT (`.upload-venter` i `DOK_PYNT`): den skrives aldrig
 * med i noten, heller ikke hvis noten gemmes, mens uploaden stadig koerer.
 */
function lavUploadVenter(fil) {
  const v = document.createElement('span');
  v.className = 'upload-venter';
  v.setAttribute('contenteditable', 'false');
  if (/^image\//.test(fil.type || '')) {
    const img = document.createElement('img');
    img.src = URL.createObjectURL(fil);
    img.alt = '';
    img.addEventListener('load', () => URL.revokeObjectURL(img.src), { once: true });
    v.appendChild(img);
  }
  const tekst = document.createElement('span');
  tekst.className = 'upload-venter-tekst meta';
  tekst.textContent = `Uploading ${fil.name || 'file'}…`;
  v.appendChild(tekst);
  return v;
}

async function dokIndsaetFiler(filer) {
  if (!dokAktiv()) return;
  const liste = filer.slice(0, 20);
  // Pladsholderne ind MED DET SAMME, dér hvor markoeren staar.
  const ventere = liste.map((f) => {
    const v = lavUploadVenter(f);
    const sel = window.getSelection();
    if (sel && sel.rangeCount && dok.el.contains(sel.getRangeAt(0).startContainer)) {
      const r = sel.getRangeAt(0);
      r.deleteContents();
      if (r.startContainer === dok.el) {
        const p = document.createElement('p');
        r.insertNode(p);
        p.appendChild(v);
      } else r.insertNode(v);
      const efter = document.createRange();
      efter.setStartAfter(v);
      efter.collapse(true);
      sel.removeAllRanges();
      sel.addRange(efter);
    } else {
      const p = document.createElement('p');
      p.appendChild(v);
      dok.el.appendChild(p);
    }
    return v;
  });

  let lagt = 0;
  for (let i = 0; i < liste.length; i += 1) {
    const fil = await indsaetFil(liste[i], null);
    const v = ventere[i];
    // Er pladsholderen slettet imens, har man fortrudt - saa laegges intet ind.
    if (!v.isConnected) continue;
    if (fil && fil.markdown) {
      v.replaceWith(document.createTextNode(fil.markdown));
      lagt += 1;
    } else v.remove();
  }
  if (!lagt) return;
  // Tegn om, saa markdownen bliver til billeder - markoeren bliver, hvor den er.
  if (dokHarFokus()) dokTegnOmVedMarkoer();
  else { dokTvingSkriv(); tegnKrop(); }
}

/* ---- p17_assistent.js ---- */
/* ------------------------------------------------------------ AI-assistenten (»Ask«) */

/*
 * Andreas, 2026-10-08: »en AI assistant som kan hjælpe med at finde ting i
 * noterne m.m. Den skal kunne give direkte links«. Portet fra qlk.
 *
 * Et panel i hoejre side, hvor man taler med sin egen Claude, ChatGPT eller
 * DeepSeek (noeglen staar paa serveren, app/assistent.js). Assistenten soeger og
 * laeser selv; alt, der AENDRER noget, vises som et kort, man godkender eller
 * afviser. Noter i svaret er links (`#note-<id>`) og aabner med ét klik - samme
 * vej som et link i en note (⌘-klik = ny fane). Samtalen bor paa serveren.
 */
const ai = { log: [], travl: false, venter: null, forbundet: null };

/* Det, vaerktoejskaldene hedder i panelet. */
const AI_VAERKTOEJ = {
  search_notes: 'Searched', get_note: 'Read', list_notebooks: 'Listed notebooks', list_tags: 'Listed tags',
  create_note: 'Create note', append_note: 'Add to note', update_note: 'Change note',
  add_comment: 'Comment', publish_note: 'Publish',
};
const AI_EKSEMPLER = [
  'What did I write about VPN?',
  'Find my notes tagged #meeting from this month',
  'Which notes link to GitHub?',
  'Summarise my newest note',
];

function aiKnapHtml() {
  return `<button class="temabtn ai-knap" id="aiBtn" type="button" aria-label="Ask the assistant"
    title="Ask the assistant (${modTast() === '⌘' ? '⌘⌥A' : 'Ctrl+Alt+A'})">${icon('gnist', 16)}<span>Ask</span></button>`;
}

function aiPanel() {
  let p = document.getElementById('aiPanel');
  if (p) return p;
  document.body.insertAdjacentHTML('beforeend', `<aside class="ai-panel" id="aiPanel" role="dialog" aria-labelledby="aiTitel" hidden>
    <div class="ai-hoved">
      <h2 id="aiTitel">${icon('gnist', 18)} Ask</h2>
      <button class="pinbtn" id="aiNy" type="button" title="New conversation" aria-label="New conversation">${icon('plus', 16)}</button>
      <button class="pinbtn" id="aiLuk" type="button" title="Close" aria-label="Close">${icon('luk', 16)}</button>
    </div>
    <div class="ai-log" id="aiLog" aria-live="polite"></div>
    <form class="ai-form" id="aiForm">
      <textarea class="input" id="aiInput" rows="2" placeholder="Ask about your notes…"></textarea>
      <button class="btn primary" type="submit" id="aiSend">Send</button>
    </form>
  </aside>`);
  p = document.getElementById('aiPanel');
  p.querySelector('#aiLuk').addEventListener('click', () => visAi(false));
  p.querySelector('#aiNy').addEventListener('click', async () => {
    ai.log = []; ai.venter = null;
    try { await api('POST', '/api/v1/assistant/reset', {}); } catch { /* ligegyldigt */ }
    tegnAi();
    p.querySelector('#aiInput').focus();
  });
  const felt = p.querySelector('#aiInput');
  felt.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); p.querySelector('#aiForm').requestSubmit(); }
    if (e.key === 'Escape') { e.preventDefault(); visAi(false); }
  });
  p.querySelector('#aiForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const v = felt.value.trim();
    if (v && !ai.travl) { felt.value = ''; aiSpoerg(v); }
  });
  p.addEventListener('click', (e) => {
    // Et link til en note: samme vej som et link i en note - ⌘/Ctrl-klik giver en ny fane.
    const a = e.target.closest('a[href^="#note-"]');
    if (a) {
      e.preventDefault();
      const id = a.getAttribute('href').slice(6);
      if (e.metaKey || e.ctrlKey) { aabnIBaggrunden(id, a.textContent); return; }
      if (window.innerWidth < 900) visAi(false);
      aabnNote(id);
      return;
    }
    if (e.target.closest('[data-ai-forbind]')) { visAi(false); gemFane('broer'); gaaTil('settings'); }
  });
  return p;
}

/*
 * Genvejen (Andreas, 2026-10-09): ⌘⌥A / Ctrl+Alt+A - og A, naar man ikke skriver -
 * aabner panelet og lukker det igen. Kun naar en assistent ER forbundet; ellers en
 * besked om, hvor den sættes op (knappen oeverst viser stadig vejen derhen).
 */
async function skiftAi() {
  const p = document.getElementById('aiPanel');
  if (p && !p.hidden) { visAi(false); return; }
  if (ai.forbundet === null) {
    try { ai.forbundet = (await api('GET', '/api/v1/assistant')).assistant.connected; } catch { ai.forbundet = false; }
  }
  if (!ai.forbundet) { toast('No assistant is connected yet — set one up under Settings → Connections.'); return; }
  visAi(true);
}

async function visAi(vis) {
  const p = aiPanel();
  // Lukkes panelet, maa fokus ikke blive i det skjulte chatfelt - saa troede genvejene, man skrev.
  if (!vis && p.contains(document.activeElement)) document.activeElement.blur();
  p.hidden = !vis;
  document.body.classList.toggle('ai-aaben', vis);
  if (!vis) return;
  if (ai.forbundet === null) {
    try { ai.forbundet = (await api('GET', '/api/v1/assistant')).assistant.connected; } catch { ai.forbundet = false; }
  }
  tegnAi();
  p.querySelector('#aiInput').focus();
}

/*
 * Modellens tekst: escapet, saa lidt markdown (fed, kode, punkter, overskrifter),
 * [titel](#note-id) som et link til noten og adresser som links ud.
 */
function aiTekst(s) {
  let h = esc(s);
  h = h.replace(/`([^`\n]+)`/g, '<code>$1</code>');
  h = h.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
  h = h.replace(/\[([^\]\n]+)\]\(#note-([a-f0-9]{32})\)/g, '<a class="ai-notelink" href="#note-$2">$1</a>');
  h = h.replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  h = h.replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, '$1<a href="$2" target="_blank" rel="noopener noreferrer">$2</a>');
  // Et id, modellen skrev uden link (»id: …«), bliver ogsaa klikbart.
  h = h.replace(/(\bid:?\s*)([a-f0-9]{32})\b/g, '$1<a class="ai-notelink" href="#note-$2">$2</a>');
  h = h.replace(/^#{1,4} (.+)$/gm, '<strong>$1</strong>');
  h = h.replace(/(?:^|\n)((?:[-*] .+(?:\n|$))+)/g, (m, liste) => `\n<ul>${liste.trim().split('\n').map((l) => `<li>${l.replace(/^[-*] /, '')}</li>`).join('')}</ul>\n`);
  return h.trim().replace(/\n{2,}/g, '<br><br>').replace(/\n/g, '<br>').replace(/<br>(<ul>)|(<\/ul>)<br>/g, '$1$2');
}

/* Et vaerktoejskald i én linje: hvad, og det vigtigste argument. */
function aiKald(navn, input) {
  const x = input || {};
  const del = x.query || x.title || x.notebook || (x.text ? String(x.text).split('\n')[0].slice(0, 80) : '')
    || (x.id ? `#note-${x.id}` : '');
  const tekst = /^#note-[a-f0-9]{32}$/.test(del) ? `<a class="ai-notelink" href="${esc(del)}">${esc(del.slice(6, 14))}…</a>` : esc(del);
  return `<span class="ai-vaerktoej-navn">${esc(AI_VAERKTOEJ[navn] || navn)}</span> ${tekst}`;
}

function tegnAi() {
  const p = document.getElementById('aiPanel');
  if (!p || p.hidden) return;
  const log = p.querySelector('#aiLog');
  if (!ai.forbundet) {
    log.innerHTML = `<div class="ai-tom"><p>Connect Claude, ChatGPT or DeepSeek with your own API key, and ask about
      your notes here. The assistant searches and reads for you, and answers with links straight to the notes.</p>
      <button class="btn" type="button" data-ai-forbind>${icon('settings', 16)} Settings → Connections</button></div>`;
    p.querySelector('#aiForm').hidden = true;
    return;
  }
  p.querySelector('#aiForm').hidden = false;
  const linjer = ai.log.map((m) => {
    if (m.rolle === 'bruger') return `<div class="ai-msg bruger">${esc(m.tekst).replace(/\n/g, '<br>')}</div>`;
    if (m.rolle === 'svar') return `<div class="ai-msg svar">${aiTekst(m.tekst)}</div>`;
    if (m.rolle === 'afvist') return '<div class="ai-msg svar meta">The model declined to answer that.</div>';
    if (m.rolle === 'fejl') return `<div class="ai-msg fejl">${esc(m.tekst)}</div>`;
    if (m.rolle === 'kald') {
      const mark = m.declined ? 'declined' : m.error ? 'failed' : m.done ? 'done' : '';
      return `<div class="ai-trin${m.error || m.declined ? ' daarlig' : ''}">${icon(m.declined ? 'luk' : 'caret', 12)} ${aiKald(m.name, m.input)}${mark ? ` <span class="meta">· ${mark}</span>` : ''}</div>`;
    }
    return '';
  });
  if (!ai.log.length) {
    linjer.push(`<div class="ai-tom"><p>Ask about anything in your notes. Links in the answer open the note.</p>
      <div class="ai-eksempler">${AI_EKSEMPLER.map((k) => `<button class="ai-eks" type="button">${esc(k)}</button>`).join('')}</div></div>`);
  }
  if (ai.venter) {
    linjer.push(`<div class="ai-godkend"><p><strong>The assistant wants to:</strong></p>
      ${ai.venter.map((v) => `<label class="ai-handling"><input type="checkbox" checked data-id="${esc(v.id)}"> <span>${aiKald(v.name, v.input)}</span></label>`).join('')}
      <div class="btnrow"><button class="btn primary" id="aiJa" type="button">${ai.venter.length > 1 ? 'Do the checked' : 'Do it'}</button>
        <button class="btn" id="aiNej" type="button">No</button></div></div>`);
  }
  if (ai.travl) linjer.push('<div class="ai-trin meta"><span class="ai-prik"></span> Thinking…</div>');
  log.innerHTML = linjer.join('');
  // Panelets egen log ruller - siden selv roeres aldrig herfra.
  log.scrollTop = log.scrollHeight;
  log.querySelectorAll('.ai-eks').forEach((b) => b.addEventListener('click', () => aiSpoerg(b.textContent)));
  const ja = log.querySelector('#aiJa');
  if (ja) {
    ja.addEventListener('click', () => aiGodkend([...log.querySelectorAll('.ai-handling input:checked')].map((i) => i.dataset.id)));
    log.querySelector('#aiNej').addEventListener('click', () => aiGodkend([]));
  }
  p.querySelector('#aiSend').disabled = ai.travl;
}

function aiModtag(r) {
  let aendret = false;
  for (const d of r.parts || []) {
    if (d.type === 'text') ai.log.push({ rolle: 'svar', tekst: d.text });
    else if (d.type === 'refusal') ai.log.push({ rolle: 'afvist' });
    else if (d.type === 'tool') { ai.log.push(Object.assign({ rolle: 'kald' }, d)); if (d.done && !d.error) aendret = true; }
  }
  ai.venter = r.pending && r.pending.length ? r.pending : null;
  // Noget er aendret: hent noterne igen, saa traeet og den aabne note passer.
  if (aendret && typeof opfriskAlt === 'function') opfriskAlt();
}

async function aiKoer(fn) {
  ai.travl = true; tegnAi();
  try { aiModtag(await fn()); } catch (err) {
    ai.log.push({ rolle: 'fejl', tekst: err.message });
    if (err.status === 400 && /Connect an AI/.test(err.message)) ai.forbundet = false;
  }
  ai.travl = false; tegnAi();
}
function aiSpoerg(tekst) {
  if (ai.venter) { ai.venter.forEach((v) => ai.log.push({ rolle: 'kald', name: v.name, input: v.input, declined: true })); ai.venter = null; }
  ai.log.push({ rolle: 'bruger', tekst });
  return aiKoer(() => api('POST', '/api/v1/assistant/chat', { message: tekst }));
}
function aiGodkend(ids) {
  ai.venter = null;
  return aiKoer(() => api('POST', '/api/v1/assistant/approve', { approve: ids }));
}

function bindAiKnap() {
  const b = document.getElementById('aiBtn');
  if (b) b.addEventListener('click', () => visAi(aiPanel().hidden));
}

/* ---------------------------------------- Settings → Connections */

const AI_NAVNE = { anthropic: 'Claude', openai: 'ChatGPT', deepseek: 'DeepSeek', compatible: 'Compatible server' };
const AI_HINT = {
  anthropic: 'From console.anthropic.com → API keys.',
  openai: 'From platform.openai.com → API keys.',
  deepseek: 'From platform.deepseek.com → API keys. The model is deepseek-chat (or deepseek-reasoner).',
  compatible: 'Only if the server wants one.',
};

async function aiDelHtml() {
  let d;
  try { d = (await api('GET', '/api/v1/assistant')).assistant; } catch { return ''; }
  ai.forbundet = !!d.connected;
  return `
  <h2>AI assistant</h2>
  <div class="card" id="aiKort">
    <p class="meta saetning">Ask about your notes in plain words — the <strong>Ask</strong> button at the top.
    The assistant searches and reads your notes with your own Claude, ChatGPT or DeepSeek key, and answers
    with links straight to the notes. Anything that would change a note waits for your OK.</p>
    ${d.connected ? `<p class="doda-forbundet">Connected to <strong>${esc(AI_NAVNE[d.provider] || d.provider)}</strong> · ${esc(d.model)}${d.base ? ` · ${esc(d.base)}` : ''}</p>
    <p class="gemt-noegle">${icon('laas', 14)}
      <span><strong>An API key is saved</strong> on the server. It never leaves it again.</span></p>
    <div class="btnrow" style="margin-top:10px">
      <button class="btn primary" id="aiAabn" type="button">${icon('gnist', 16)} Ask</button>
      <button class="btn" id="aiAfbryd" type="button">Disconnect</button>
    </div>` : `
    <label class="field"><span>Service</span><select class="input" id="aiUdbyder">
      <option value="anthropic">Claude (Anthropic)</option><option value="openai">ChatGPT (OpenAI)</option><option value="deepseek">DeepSeek</option>
      ${state.user && state.user.isAdmin ? '<option value="compatible">Compatible server (LM Studio, Ollama …)</option>' : ''}</select></label>
    <label class="field" id="aiBaseFelt" style="margin-top:10px" hidden><span>Server address</span>
      <input class="input" id="aiBase" placeholder="http://192.168.1.10:1234/v1" autocomplete="off" spellcheck="false"></label>
    <label class="field" style="margin-top:10px"><span>API key</span>
      <input class="input" id="aiNoegle" type="password" autocomplete="off"></label>
    <p class="meta saetning" id="aiNoegleHint"></p>
    <label class="field" style="margin-top:10px"><span>Model</span>
      <input class="input" id="aiModel" autocomplete="off" spellcheck="false"></label>
    <p class="meta saetning">Leave it empty for the standard model. The key is tested before it is saved.</p>
    <div class="btnrow" style="margin-top:10px"><button class="btn primary" id="aiForbind" type="button">Connect</button></div>`}
  </div>`;
}

function bindAiDel() {
  const udb = document.getElementById('aiUdbyder');
  if (udb) {
    const skift = () => {
      const v = udb.value;
      document.getElementById('aiBaseFelt').hidden = v !== 'compatible';
      document.getElementById('aiModel').placeholder = { anthropic: 'claude-opus-5-5', openai: 'gpt-5', deepseek: 'deepseek-chat', compatible: 'qwen3-30b' }[v];
      document.getElementById('aiNoegleHint').textContent = AI_HINT[v];
    };
    udb.addEventListener('change', skift);
    skift();
    const knap = document.getElementById('aiForbind');
    knap.addEventListener('click', async () => {
      knap.disabled = true;
      knap.textContent = 'Testing…';
      try {
        await api('POST', '/api/v1/assistant', { provider: udb.value, key: document.getElementById('aiNoegle').value,
          model: document.getElementById('aiModel').value, base: document.getElementById('aiBase').value });
        ai.forbundet = true; ai.log = []; ai.venter = null;
        toast('Connected. Ask away — the button is at the top.');
        await tegnSide();
      } catch (ex) { toast(ex.message); knap.disabled = false; knap.textContent = 'Connect'; }
    });
  }
  const af = document.getElementById('aiAfbryd');
  if (af) {
    af.addEventListener('click', async () => {
      if (!window.confirm('Disconnect the AI assistant? The key is deleted from the server.')) return;
      try { await api('DELETE', '/api/v1/assistant'); ai.forbundet = false; ai.log = []; ai.venter = null; toast('Assistant disconnected.'); await tegnSide(); } catch (ex) { toast(ex.message); }
    });
  }
  const aa = document.getElementById('aiAabn');
  if (aa) aa.addEventListener('click', () => visAi(true));
}

/* ---- p18_tabel.js ---- */
'use strict';
/* Sagu - tabeller, der redigeres som tabeller (v122).
 *
 * »Naar jeg klikker ind i en tabel, saa bliver den lavet om til markdown, og
 * det er lidt svaert at overskue, naar man skal kopiere noget ud fra den«
 * (Andreas, 2026-11-23).
 *
 * ── Hvordan ───────────────────────────────────────────────────────────────
 *
 * Tabellen er stadig en ØE i dokumentet (`contenteditable="false"`, se
 * p16_dokument.js) - den gaar aldrig gennem dokumentets oversaetter. Men hver
 * CELLE er sit eget lille `contenteditable`. Man klikker, markerer og
 * kopierer i tabellen, som man ser den, og skriver direkte i cellen.
 *
 * Markdown'en skrives HER, ikke af oversaetteren: oeens hukommelse
 * (`dok.urort`) faar den nye markdown, og `dokSkriv()` saetter noten sammen
 * som altid. Kun de raekker, man har roert, skrives om - resten staar tegn
 * for tegn, som de stod, med deres egen afstand og skillelinje.
 *
 * Den raa vej findes stadig: »MD« i tabellens linje aabner den som markdown.
 */

const tabel = {
  start: new WeakMap(), // celle -> innerHTML ved sidste skrivning
  celle: null,          // cellen, markoeren staar i
  felt: null,           // cellemarkeringen (v125): { oe, r0, k0, r1, k1 } - anker og hjoerne
  traek: null,          // { oe, c, r, k } mens musen er nede i en celle
};

/** Cellen, en knude ligger i - kun i en tabel i dokumentet. */
function tabelCelle(x) {
  const el = x && (x.nodeType === 1 ? x : x.parentElement);
  const c = el && el.closest ? el.closest('.dok-tabel th, .dok-tabel td') : null;
  return c && dok.el && dok.el.contains(c) ? c : null;
}

function tabelCelleVedMarkoer() {
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount) return null;
  return tabelCelle(sel.getRangeAt(0).startContainer);
}

/** Kaldes af `tegnDokument`, naar oeerne er markeret. */
function dokTabeller(el) {
  el.querySelectorAll(':scope > .dok-oe').forEach((oe) => {
    if (!oe.querySelector(':scope > table.md-tabel')) return;
    oe.classList.add('dok-tabel');
    oe.querySelectorAll('th, td').forEach((c) => {
      c.setAttribute('contenteditable', 'true');
      c.spellcheck = true;
      tabel.start.set(c, c.innerHTML);
    });
  });
}

const tabelCeller = (tr) => [...tr.children].filter((c) => c.tagName === 'TH' || c.tagName === 'TD');

/** Cellens markdown - uden kopiknapper og andet pynt. */
function tabelCelleMd(c) {
  const kopi = c.cloneNode(true);
  kopi.querySelectorAll(DOK_PYNT).forEach((x) => x.remove());
  return saguRedigering.tilMarkdown(kopi.innerHTML);
}

/**
 * Tabellens markdown, som den staar nu.
 *
 * `hele` = strukturen er aendret (raekke/kolonne ind eller ud): alt skrives
 * forfra. Ellers beholder hver uroert raekke sin gamle linje.
 */
function tabelMd(oe, hele) {
  const info = dok.urort.get(oe);
  if (!info) return null;
  const gl = info.md.split('\n');
  const raekker = [...oe.querySelectorAll('tr')];
  if (!raekker.length) return null;
  const antal = tabelCeller(raekker[0]).length;
  const r = saguRedigering;
  if (hele || gl.length !== raekker.length + 1) {
    const just = tabelCeller(raekker[0]).map((c) => {
      if (c.classList.contains('center')) return 'center';
      if (c.classList.contains('right')) return 'right';
      return 'left';
    });
    const skil = r.tabelKolonner(gl[1]) === antal ? gl[1] : r.tabelSkil(just);
    return [r.tabelRaekke(tabelCeller(raekker[0]).map(tabelCelleMd)), skil,
      ...raekker.slice(1).map((tr) => r.tabelRaekke(tabelCeller(tr).map(tabelCelleMd)))].join('\n');
  }
  const ud = gl.slice();
  raekker.forEach((tr, i) => {
    const cs = tabelCeller(tr);
    if (!cs.some((c) => tabel.start.get(c) !== c.innerHTML)) return;
    ud[i === 0 ? 0 : i + 1] = r.tabelRaekke(cs.map(tabelCelleMd));
  });
  return ud.join('\n');
}

/** Skriv tabellen ind i noten - via oeens hukommelse og `dokSkriv`. */
function tabelSkriv(oe, hele) {
  const md = tabelMd(oe, hele);
  const info = dok.urort.get(oe);
  if (md === null || !info) return;
  oe.querySelectorAll('th, td').forEach((c) => tabel.start.set(c, c.innerHTML));
  if (md === info.md) return;
  info.md = md;
  dokSkriv();
}

/* ------------------------------------------------------------ tasterne */

/** Fra `dokTast`: sandt, hvis tasten er trykket i en celle (saa er den vores). */
function tabelTast(e) {
  const c = tabelCelle(e.target);
  if (!c) return false;
  const oe = dokBarn(c);
  const tr = c.parentElement;
  const raekker = [...oe.querySelectorAll('tr')];
  const r = raekker.indexOf(tr);
  const k = tabelCeller(tr).indexOf(c);
  const mod = e.metaKey || e.ctrlKey;

  if (e.key === 'Tab') {
    e.preventDefault();
    const alle = raekker.flatMap(tabelCeller);
    const i = alle.indexOf(c) + (e.shiftKey ? -1 : 1);
    if (i >= alle.length) { tabelNyRaekke(oe, raekker.length - 1, 0); return true; }
    if (i >= 0) tabelFokus(alle[i], true);
    return true;
  }
  if (e.key === 'Enter') {
    e.preventDefault();
    // Shift+Enter: en celle har ingen linjeskift i markdown - saa intet.
    if (e.shiftKey) return true;
    if (r === raekker.length - 1) { tabelNyRaekke(oe, r, k); return true; }
    tabelFokus(tabelCeller(raekker[r + 1])[k] || tabelCeller(raekker[r + 1])[0], false);
    return true;
  }
  if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !e.shiftKey && !mod) {
    e.preventDefault();
    const til = r + (e.key === 'ArrowUp' ? -1 : 1);
    if (til >= 0 && til < raekker.length) {
      tabelFokus(tabelCeller(raekker[til])[k] || tabelCeller(raekker[til])[0], false);
    } else tabelUd(oe, e.key === 'ArrowDown');
    return true;
  }
  if (e.key === 'Escape') { e.preventDefault(); tabelUd(oe, true); return true; }
  /*
   * ⌘A: foerst cellens tekst, anden gang - eller i en tom
   * celle - hele tabellen som cellemarkering (v125).
   */
  if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'a') {
    e.preventDefault();
    if (String(window.getSelection()).trim() === c.innerText.trim()) tabelMarkerAlt(oe);
    else tabelFokus(c, true);
    return true;
  }
  if (mod && !e.shiftKey && !e.altKey) {
    const kmd = { b: 'bold', i: 'italic', u: 'underline' }[e.key.toLowerCase()];
    if (kmd) { e.preventDefault(); document.execCommand(kmd); return true; }
  }
  return true;
}

/** Markoeren i en celle: hele teksten markeret (Tab) eller sidst (Enter/pile). */
function tabelFokus(c, marker) {
  if (!c) return;
  c.focus();
  const sel = window.getSelection();
  const rng = document.createRange();
  rng.selectNodeContents(c);
  if (!marker) rng.collapse(false);
  sel.removeAllRanges();
  sel.addRange(rng);
  visTabelBar();
}

/** Ud af tabellen - til blokken efter (eller foer). Er der ingen, laves et afsnit. */
function tabelUd(oe, ned) {
  let naboer = ned ? oe.nextElementSibling : oe.previousElementSibling;
  while (naboer && dokErOe(naboer)) naboer = ned ? naboer.nextElementSibling : naboer.previousElementSibling;
  if (!naboer && ned) {
    naboer = document.createElement('p');
    naboer.appendChild(document.createElement('br'));
    oe.after(naboer);
  }
  if (!naboer) return;
  dok.el.focus();
  const sel = window.getSelection();
  const rng = document.createRange();
  rng.selectNodeContents(naboer);
  rng.collapse(ned);
  sel.removeAllRanges();
  sel.addRange(rng);
  skjulTabelBar();
}

/* --------------------------------------------------- raekker og kolonner */

function tabelTomCelle(tag, klasse) {
  const c = document.createElement(tag);
  if (klasse) c.className = klasse;
  c.setAttribute('contenteditable', 'true');
  c.spellcheck = true;
  c.appendChild(document.createElement('br'));
  return c;
}

/** Ny raekke under raekke nr. `efter` - og markoeren i dens kolonne `k`. */
function tabelNyRaekke(oe, efter, k) {
  const raekker = [...oe.querySelectorAll('tr')];
  const mal = raekker[Math.max(1, efter)] || raekker[0];
  const ny = document.createElement('tr');
  tabelCeller(mal).forEach((c) => ny.appendChild(tabelTomCelle('td', c.className)));
  if (efter === 0) {
    const tb = oe.querySelector('tbody') || oe.querySelector('table').appendChild(document.createElement('tbody'));
    tb.prepend(ny);
  } else raekker[efter].after(ny);
  tabelSkriv(oe, true);
  tabelFokus(tabelCeller(ny)[k] || tabelCeller(ny)[0], false);
}

function tabelNyKolonne(oe, efter) {
  const raekker = [...oe.querySelectorAll('tr')];
  raekker.forEach((tr, i) => {
    const ny = tabelTomCelle(i === 0 ? 'th' : 'td', '');
    const cs = tabelCeller(tr);
    if (cs[efter]) cs[efter].after(ny); else tr.appendChild(ny);
  });
  tabelSkriv(oe, true);
  tabelFokus(tabelCeller(raekker[0])[efter + 1], false);
}

function tabelSletRaekke(oe, c) {
  const tr = c.parentElement;
  if (c.tagName === 'TH') { toast('The header row stays - delete the table as markdown (MD).'); return; }
  const raekker = [...oe.querySelectorAll('tr')];
  const i = raekker.indexOf(tr);
  const k = tabelCeller(tr).indexOf(c);
  tr.remove();
  tabelSkriv(oe, true);
  const tilbage = [...oe.querySelectorAll('tr')];
  const naeste = tilbage[Math.min(i, tilbage.length - 1)];
  tabelFokus(tabelCeller(naeste)[k] || tabelCeller(naeste)[0], false);
}

function tabelSletKolonne(oe, c) {
  const k = tabelCeller(c.parentElement).indexOf(c);
  const raekker = [...oe.querySelectorAll('tr')];
  if (tabelCeller(raekker[0]).length <= 1) { toast('A table needs at least one column.'); return; }
  raekker.forEach((tr) => { const x = tabelCeller(tr)[k]; if (x) x.remove(); });
  tabelSkriv(oe, true);
  const cs = tabelCeller(c.parentElement && c.parentElement.isConnected ? c.parentElement : raekker[0]);
  tabelFokus(tabelCeller(raekker[0])[Math.min(k, tabelCeller(raekker[0]).length - 1)] || cs[0], false);
}

/**
 * Kopiér tabellen - som TSV OG HTML, saa den lander i celler i Excel,
 * Word og Teams, og som tekst alle andre steder. Med `felt` kun de
 * markerede celler (v125); uden hele tabellen.
 */
async function tabelKopier(oe, felt) {
  const alle = !felt || tabelFeltErAlt(felt);
  const blok = felt ? tabelFeltCeller(felt) : [...oe.querySelectorAll('tr')].map(tabelCeller);
  const tekst = blok.map((cs) => cs.map((c) => c.innerText.replace(/\s+/g, ' ').trim()).join('\t')).join('\n');
  const ren = (c) => {
    const x = c.cloneNode(true);
    x.removeAttribute('contenteditable');
    x.removeAttribute('spellcheck');
    x.classList.remove('tabel-valgt');
    if (!x.classList.length) x.removeAttribute('class');
    x.querySelectorAll(DOK_PYNT).forEach((y) => y.remove());
    x.querySelectorAll('[style]').forEach((y) => y.removeAttribute('style'));
    return x.outerHTML;
  };
  const html = `<table>${blok.map((cs) => `<tr>${cs.map(ren).join('')}</tr>`).join('')}</table>`;
  try {
    if (window.ClipboardItem && navigator.clipboard && navigator.clipboard.write) {
      await navigator.clipboard.write([new ClipboardItem({
        'text/plain': new Blob([tekst], { type: 'text/plain' }),
        'text/html': new Blob([html], { type: 'text/html' }),
      })]);
    } else await navigator.clipboard.writeText(tekst);
    toast(alle ? 'Table copied.' : 'Cells copied.');
  } catch { toast('Could not copy the table.'); }
}

/* ------------------------------------------- flere celler markeret (v125) */

/*
 * »Kan det laves så man kan markere hele en tabel og kopiere den?« (Andreas,
 * 2026-12-06). Hver celle er sit eget contenteditable, saa browserens egen
 * markering kan aldrig forlade den celle, den startede i. Derfor en
 * CELLEMARKERING som i Notion og et regneark:
 *
 *  - traek fra én celle til en anden, Shift+klik, Shift+pil, eller ⌘A to
 *    gange (foerst cellens tekst, saa hele tabellen);
 *  - ⌘C kopierer cellerne som TSV + HTML, ⌘X kopierer og toemmer dem,
 *    Delete/Backspace toemmer dem;
 *  - Esc, et klik eller en anden tast slipper markeringen.
 *
 * Den naturlige markering er vaek imens (`removeAllRanges`), men fokus
 * bliver i cellen - saa tasterne kommer stadig, og de fanges her, foer
 * dokumentet ser dem.
 */

function tabelPos(c) {
  const oe = dokBarn(c);
  return { oe, r: [...oe.querySelectorAll('tr')].indexOf(c.parentElement), k: tabelCeller(c.parentElement).indexOf(c) };
}

/** Feltets celler, raekke for raekke. */
function tabelFeltCeller(f) {
  const r0 = Math.min(f.r0, f.r1);
  const r1 = Math.max(f.r0, f.r1);
  const k0 = Math.min(f.k0, f.k1);
  const k1 = Math.max(f.k0, f.k1);
  return [...f.oe.querySelectorAll('tr')].slice(r0, r1 + 1).map((tr) => tabelCeller(tr).slice(k0, k1 + 1));
}

function tabelFeltErAlt(f) {
  const raekker = [...f.oe.querySelectorAll('tr')];
  const n = Math.max(...raekker.map((tr) => tabelCeller(tr).length));
  return Math.min(f.r0, f.r1) === 0 && Math.max(f.r0, f.r1) === raekker.length - 1
    && Math.min(f.k0, f.k1) === 0 && Math.max(f.k0, f.k1) >= n - 1;
}

function tabelMarker(oe, fra, til) {
  tabelSlip();
  tabel.felt = { oe, r0: fra.r, k0: fra.k, r1: til.r, k1: til.k };
  tabelFeltCeller(tabel.felt).flat().forEach((c) => c.classList.add('tabel-valgt'));
  oe.classList.add('tabel-markerer');
  const sel = window.getSelection();
  if (sel) sel.removeAllRanges();
  skjulTabelBar();
}

function tabelMarkerAlt(oe) {
  const raekker = [...oe.querySelectorAll('tr')];
  const n = Math.max(...raekker.map((tr) => tabelCeller(tr).length));
  tabelMarker(oe, { r: 0, k: 0 }, { r: raekker.length - 1, k: n - 1 });
}

function tabelSlip() {
  const f = tabel.felt;
  if (!f) return;
  tabel.felt = null;
  f.oe.querySelectorAll('.tabel-valgt').forEach((c) => c.classList.remove('tabel-valgt'));
  f.oe.classList.remove('tabel-markerer');
}

/** Toem de markerede celler - kun de roerte raekker skrives om. */
function tabelToem(f) {
  tabelFeltCeller(f).flat().forEach((c) => { c.innerHTML = '<br>'; });
  tabelSkriv(f.oe);
}

document.addEventListener('mousedown', (e) => {
  const c = e.button === 0 ? tabelCelle(e.target) : null;
  // Shift+klik: fra cellen med markoeren (eller feltets anker) til denne.
  if (c && e.shiftKey) {
    const her = tabelCelleVedMarkoer();
    const fra = tabel.felt ? { oe: tabel.felt.oe, r: tabel.felt.r0, k: tabel.felt.k0 } : her && tabelPos(her);
    const til = tabelPos(c);
    if (fra && fra.oe === til.oe) {
      e.preventDefault();
      tabelMarker(til.oe, fra, til);
      return;
    }
  }
  if (tabel.felt) tabelSlip();
  tabel.traek = c ? { c, ...tabelPos(c) } : null;
}, true);

document.addEventListener('mousemove', (e) => {
  const t0 = tabel.traek;
  if (!t0) return;
  if (!(e.buttons & 1)) { tabel.traek = null; return; }
  const under = document.elementFromPoint(e.clientX, e.clientY);
  const c = under && under.closest ? under.closest('th, td') : null;
  // Uden for tabellen beholdes det sidste felt.
  if (!c || !t0.oe.contains(c)) return;
  // Stadig i den celle, traekket startede i: almindelig tekstmarkering.
  if (c === t0.c && !tabel.felt) return;
  const til = tabelPos(c);
  const f = tabel.felt;
  if (f && f.r1 === til.r && f.k1 === til.k) {
    // Browseren bliver ved med at udvide sin egen markering under traekket.
    const sel = window.getSelection();
    if (sel && sel.rangeCount) sel.removeAllRanges();
    return;
  }
  tabelMarker(t0.oe, t0, til);
});

document.addEventListener('mouseup', () => { tabel.traek = null; }, true);

document.addEventListener('keydown', (e) => {
  const f = tabel.felt;
  if (!f) return;
  if (!f.oe.isConnected) { tabelSlip(); return; }
  if (['Shift', 'Meta', 'Control', 'Alt'].includes(e.key)) return;
  const mod = e.metaKey || e.ctrlKey;
  const k = e.key.toLowerCase();
  const stop = () => { e.preventDefault(); e.stopPropagation(); };
  if (mod && (k === 'c' || k === 'x') && !e.altKey) {
    stop();
    tabelKopier(f.oe, f);
    if (k === 'x') tabelToem(f);
    return;
  }
  if (mod && k === 'a') { stop(); tabelMarkerAlt(f.oe); return; }
  if (e.key === 'Delete' || e.key === 'Backspace') { stop(); tabelToem(f); return; }
  if (e.shiftKey && !mod && /^Arrow/.test(e.key)) {
    stop();
    const raekker = [...f.oe.querySelectorAll('tr')];
    const n = Math.max(...raekker.map((tr) => tabelCeller(tr).length));
    const r = Math.max(0, Math.min(raekker.length - 1, f.r1 + (e.key === 'ArrowDown') - (e.key === 'ArrowUp')));
    const kk = Math.max(0, Math.min(n - 1, f.k1 + (e.key === 'ArrowRight') - (e.key === 'ArrowLeft')));
    tabelMarker(f.oe, { r: f.r0, k: f.k0 }, { r, k: kk });
    return;
  }
  // Alt andet slipper markeringen; markoeren staar i den celle, den startede i.
  const anker = tabelCeller([...f.oe.querySelectorAll('tr')][f.r0] || f.oe.querySelector('tr'))[f.k0];
  tabelSlip();
  if (e.key === 'Escape') { stop(); tabelFokus(anker, false); return; }
  if (anker) tabelFokus(anker, false);
}, true);

/* ------------------------------------------------------------ linjen */

/*
 * Tabellens egen linje - i stedet for dokumentets, mens markoeren staar i en
 * celle. Dokumentets knapper (fed, overskrift, kodeblok) virker paa
 * dokumentet og ville goere noget forkert i en celle.
 */
function visTabelBar() {
  const c = tabelCelleVedMarkoer();
  const host = document.getElementById('noteBody');
  // Mens flere celler er markeret, er tasterne linjen (v125).
  if (!c || !host || tabel.felt) { skjulTabelBar(); return; }
  tabel.celle = c;
  const linje = document.getElementById('blokVaerktoej');
  if (linje && linje.classList.contains('dok-vaerktoej')) linje.remove();
  let bar = document.getElementById('tabelBar');
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'tabelBar';
    bar.className = 'blok-vaerktoej dok-vaerktoej tabel-bar';
    const knap = (goer, vis, navn) => `<button type="button" class="vt-knap vt-tekst" data-tabel="${goer}"
      tabindex="-1" title="${esc(navn)}" aria-label="${esc(navn)}">${vis}</button>`;
    bar.innerHTML = knap('raekke', '+ Row', 'Add a row below')
      + knap('kolonne', '+ Column', 'Add a column to the right')
      + '<span class="vt-skel" aria-hidden="true"></span>'
      + knap('sletraekke', '− Row', 'Delete this row')
      + knap('sletkolonne', '− Column', 'Delete this column')
      + '<span class="vt-skel" aria-hidden="true"></span>'
      + knap('kopier', 'Copy', 'Copy the table (pastes as cells in Excel)')
      + knap('md', 'MD', 'Edit the table as markdown');
    bar.addEventListener('mousedown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const k = e.target.closest('[data-tabel]');
      const celle = tabel.celle;
      if (!k || !celle || !celle.isConnected) return;
      const oe = dokBarn(celle);
      const tr = celle.parentElement;
      const raekker = [...oe.querySelectorAll('tr')];
      const goer = k.dataset.tabel;
      if (goer === 'raekke') tabelNyRaekke(oe, raekker.indexOf(tr), tabelCeller(tr).indexOf(celle));
      else if (goer === 'kolonne') tabelNyKolonne(oe, tabelCeller(tr).indexOf(celle));
      else if (goer === 'sletraekke') tabelSletRaekke(oe, celle);
      else if (goer === 'sletkolonne') tabelSletKolonne(oe, celle);
      else if (goer === 'kopier') tabelKopier(oe);
      else if (goer === 'md') {
        const fra = dokFra(oe);
        skjulTabelBar();
        if (fra !== null) { dokTvingSkriv(); aabnBlok(fra); }
      }
    });
    host.appendChild(bar);
  }
  // Over tabellen, i hoejre side - eller i bunden paa en telefon.
  if (smalSkaerm()) {
    const vv = window.visualViewport;
    const under = vv ? Math.max(0, window.innerHeight - (vv.height + vv.offsetTop)) : 0;
    bar.classList.add('bund');
    bar.style.top = '';
    bar.style.bottom = `${under}px`;
    return;
  }
  bar.classList.remove('bund');
  const oe = dokBarn(c);
  const hr = host.getBoundingClientRect();
  const tr = oe.getBoundingClientRect();
  const bjaelke = document.querySelector('.topbar');
  const loft = bjaelke ? bjaelke.getBoundingClientRect().bottom : 0;
  const h = bar.offsetHeight;
  const cr = c.getBoundingClientRect();
  // Over tabellen; er toppen rullet op under bjaelken, saa over cellen.
  let y = tr.top - h - 6;
  if (y < loft + 4) y = cr.top - h - 6;
  if (y < loft + 4) y = cr.bottom + 6;
  bar.style.top = `${Math.round(y - hr.top)}px`;
}

function skjulTabelBar() {
  const bar = document.getElementById('tabelBar');
  if (bar) bar.remove();
  tabel.celle = null;
}

document.addEventListener('selectionchange', () => {
  if (!dokAktiv()) { if (document.getElementById('tabelBar')) skjulTabelBar(); return; }
  if (tabelCelleVedMarkoer()) visTabelBar();
  else if (document.getElementById('tabelBar')) skjulTabelBar();
});

/* ------------------------------------------------------- ny tabel */

const NY_TABEL = ['| Column 1 | Column 2 | Column 3 |', '| --- | --- | --- |', '|  |  |  |', '|  |  |  |'];

/**
 * »Table« i dokumentets linje: en ny 3×2-tabel efter den blok, markoeren
 * staar i - eller I STEDET for den, hvis det er et tomt afsnit.
 *
 * Et usynligt tegn saettes ved markoeren, foer noten skrives, saa ogsaa et
 * helt nyt, tomt afsnit kan findes i markdown'en bagefter.
 */
function dokNyTabel() {
  if (!dokAktiv() || !editor.note) return;
  const sel = window.getSelection();
  if (sel && sel.rangeCount && dok.el.contains(sel.getRangeAt(0).startContainer)) {
    const r = sel.getRangeAt(0).cloneRange();
    r.collapse(false);
    r.insertNode(document.createTextNode(DOK_MARKOER));
  }
  dokTvingSkriv();
  const linjer = editor.note.body.split('\n');
  const i = linjer.findIndex((l) => l.includes(DOK_MARKOER));
  let at = linjer.length;
  if (i >= 0) {
    const b = saguMarkdown.blokke(editor.note.body).find((x) => x.fra <= i && i <= x.til) || { fra: i, til: i };
    for (let j = b.fra; j <= b.til; j++) linjer[j] = linjer[j].split(DOK_MARKOER).join('');
    const tom = !linjer.slice(b.fra, b.til + 1).join('').trim();
    if (tom) { linjer.splice(b.fra, b.til - b.fra + 1); at = b.fra; } else at = b.til + 1;
  }
  while (at > linjer.length) at--;
  const ind = [];
  if (at > 0 && linjer[at - 1].trim()) ind.push('');
  const start = at + ind.length;
  ind.push(...NY_TABEL);
  if (at < linjer.length && linjer[at].trim()) ind.push('');
  linjer.splice(at, 0, ...ind);
  editor.note.body = linjer.join('\n');
  markerBeskidt();
  dokTegnOm();
  const ny = dok.el && dok.el.querySelector(`:scope > .dok-tabel[data-blok="${start}"]`);
  const foerste = ny && ny.querySelector('th');
  if (foerste) tabelFokus(foerste, true);
}

/* ---- p1_core.js ---- */
'use strict';
/* Sagu - kerne: opstart, tema, login, app-skal.
   Denne fil samles til public/app.js af build_rune.py. Redigér aldrig app.js.

   NB: interfacet er ENGELSK - som doda, og ogsaa den ramme, kollegaerne ser
   i wikien. Koden, kommentarerne og dokumenterne er dansk. */

const APP_VERSION = 135;

/* Mobilgraensen bor to steder: her og i style.css. Holdes de ikke i trit,
   folder menuknappen sidebaren sammen paa en iPad, hvor CSS'en tror, den er
   en overlay (RUNE-ERFARINGER §4). */
const SMAL_SKAERM = 900;
const smalSkaerm = () => window.matchMedia(`(max-width: ${SMAL_SKAERM}px)`).matches;

const state = {
  user: null,
  config: { appName: 'Sagu', needsSetup: false, allowRegistration: false, secureContext: false },
  // Appen starter i soegefeltet. Det er dét, man vil, naar man aabner et
  // arkiv: finde noget. Andreas' oenske, 2026-08-20.
  view: 'search',
  notebooks: [],
  tree: [],
  tags: [],
  counts: {},
  notes: [],
  publicUrl: '',
  // v98: qlk-forbindelsen - om den findes, og kortlinkenes vaert. Aldrig noeglen.
  qlk: { connected: false, shortBase: '' },
  today: '',
  prefs: {},
  // F14: viser vi noget, der kom fra offline-cachen?
  offline: false,
  // Login-skaermen kan staa i to tilstande: log ind eller opret konto.
  gateMode: 'login',
};

/* ------------------------------------------------------------ hjaelpere */

// crypto.randomUUID() findes KUN i secure contexts. Panelet tilgaas paa
// IP:port over http, hvor alt der opretter id'er ellers doer stille
// (RUNE-ERFARINGER §4).
function nyId() {
  if (window.crypto && crypto.randomUUID && window.isSecureContext) return crypto.randomUUID();
  const b = new Uint8Array(16);
  if (window.crypto && crypto.getRandomValues) crypto.getRandomValues(b);
  else for (let i = 0; i < 16; i++) b[i] = Math.random() * 256 | 0;
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/**
 * Plukker `#maerke` ud af en tekst, man er ved at SKRIVE.
 *
 * Familiens vane: i doda og tovo saetter man et maerke ved at skrive `#navn`
 * dér, hvor man skriver. ÉN definition, brugt af baade notens titel og
 * soegefeltets oprettelse - to steder med hver sin regel ville betyde, at
 * feltet lover noget, den anden vej ikke holder (RUNE-ERFARINGER, doda F1).
 *
 * To regler, som begge er noedvendige:
 *  - Markoeren skal staa ved linjestart eller efter et MELLEMRUM, ellers
 *    bliver `https://dr.dk/nyheder#sport` til et maerke.
 *  - Maerket skal klaebe direkte til tegnet (`#drift`, ikke `# drift`), og saa
 *    er der intet at trimme - det var dér, den gamle fejl kom fra: man
 *    trimmede vaerdien og maalte laengden paa den utrimmede.
 */
function plukMaerker(raa) {
  // Reglen bor i `app/shared/maerker.js`, saa serveren og browseren tolker
  // `#maerke` ENS. Wrapperen bliver staaende, saa kaldstederne er uroerte.
  return saguMaerker.pluk(raa);
}

/**
 * Brugernavnet, som det skal SES - med stort begyndelsesbogstav.
 *
 * Reglen bor i det delte modul, fordi den ogsaa skal gaelde de sider,
 * SERVEREN tegner (samtykkesiden og wikiens kommentarer). Kun til visning:
 * den gemte vaerdi, alt der sammenlignes, og alt der sendes til serveren
 * skal blive ved med at vaere det, brugeren tastede.
 */
function pentBruger(navn) {
  return saguMarkdown.pentBrugernavn(navn);
}

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/**
 * Goer URL'er og [tekst](url) klikbare.
 *
 * Teksten escapes FOERST, og der matches derefter kun paa http(s). Det er med
 * vilje: `javascript:` og `data:` maa aldrig kunne slippe igennem fra en
 * Notion-import, et API-kald eller en MCP-klient. Den rigtige markdown-
 * renderer i F1 bygger ovenpaa netop denne funktion - saa der findes ingen vej
 * fra brugerens tekst til et tag, vi ikke selv har skrevet.
 */
function linkify(tekst) {
  let ud = esc(tekst);
  ud = ud.replace(/\[([^\]\n]{1,120})\]\((https?:\/\/[^)\s]{1,500})\)/g,
    (_, navn, url) => `<a href="${url}" target="_blank" rel="noopener noreferrer">${navn}</a>`);
  ud = ud.replace(/(^|[\s(])(https?:\/\/[^\s<]{1,500})/g, (helt, foer, url) => {
    // Slutpunktum og lukkeparentes hoerer til saetningen, ikke til adressen.
    const hale = url.match(/[.,;:!?)]+$/);
    const ren = hale ? url.slice(0, -hale[0].length) : url;
    const vis = ren.replace(/^https?:\/\//, '').slice(0, 60);
    return `${foer}<a href="${ren}" target="_blank" rel="noopener noreferrer">${vis}</a>${hale ? hale[0] : ''}`;
  });
  return ud;
}

async function api(method, path, body) {
  const opts = { method, credentials: 'same-origin' };
  if (body !== undefined) {
    opts.body = JSON.stringify(body);
    // Saet headers EFTER en evt. merge - en shallow merge har foer slettet
    // Authorization, fordi hele header-objektet blev erstattet.
    opts.headers = { 'Content-Type': 'application/json' };
  }
  let res;
  try {
    res = await fetch(path, opts);
  } catch {
    // Browserens egen tekst er ubrugelig for et menneske: Safari siger
    // "Load failed", Chrome "Failed to fetch". Oversaettelsen hoerer hjemme
    // HER - ét sted - og ikke i hvert kaldssted.
    //
    // Ingen `status`: koden andetsteds skelner netvaerksbrud fra afslag
    // netop paa den.
    /*
     * Et fejlet kald ER offline, set fra appen.
     *
     * `navigator.onLine` kender kun netkortet - den er sand, naar man haenger
     * paa et wifi uden internet, eller naar serveren er nede. Baandet sagde
     * derfor »Sending 1 change…«, mens ingenting blev sendt. **Det, der
     * afgoer, om vi er offline, er om vi kan naa serveren** - ikke hvad
     * browseren mener om ledningen (F15).
     */
    saetOffline(true);
    throw Object.assign(
      new Error('No connection — this needs the network. Try again when you are back.'),
      { offline: true });
  }
  /*
   * Kom svaret fra offline-cachen, skal det SIGES.
   *
   * Service workeren saetter headeren, naar den serverer noget gammelt, fordi
   * netvaerket ikke svarede. En app, der viser gamle tal uden at sige det, er
   * vaerre end en, der siger »her er intet«: man traeffer beslutninger paa
   * noget, man tror er nyt (F14).
   */
  /*
   * Kom svaret fra serveren, er vi online igen - ogsaa selv om ingen
   * `online`-haendelse er kommet. Kom det fra cachen, er vi ikke.
   */
  saetOffline(res.headers.get('X-Sagu-Offline') === '1');

  let data = {};
  try { data = await res.json(); } catch { /* tomt svar er i orden */ }
  // API'et svarer {error: kode, message: laesbar tekst}. Mennesket skal se
  // beskeden; koden er til klienter.
  if (!res.ok) {
    /*
     * `needsCode` foelger MED fejlen.
     *
     * Fladen skal kunne skelne to 401'ere fra hinanden: et forkert kodeord
     * (fold kodefeltet vaek) og en forkert engangskode (lad det staa). Uden
     * feltet her ville et fejltastet ciffer se ud som et forkert kodeord, og
     * man ville taste det hele forfra (RUNE-ERFARINGER §9d).
     */
    throw Object.assign(new Error(data.message || data.error || `Error ${res.status}`),
      { status: res.status, code: data.error, needsCode: !!data.needsCode });
  }
  return data;
}

function toast(besked, handling) {
  const host = document.getElementById('toasts');
  const el = document.createElement('div');
  el.className = 'toast';
  el.innerHTML = `<span>${esc(besked)}</span>`;
  if (handling) {
    const knap = document.createElement('button');
    knap.className = 'toast-action';
    knap.textContent = handling.label;
    knap.addEventListener('click', () => { el.remove(); handling.run(); });
    el.appendChild(knap);
  }
  host.appendChild(el);
  setTimeout(() => el.remove(), handling ? 8000 : 3200);
}

/* --------------------------------------------------------------- tema */

function anvendTema(valg) {
  if (valg === 'light' || valg === 'dark') document.documentElement.setAttribute('data-theme', valg);
  else document.documentElement.removeAttribute('data-theme');
  try { localStorage.setItem('sagu_theme', valg); } catch { /* privat tilstand */ }
}

function nuvaerendeTema() {
  try { return localStorage.getItem('sagu_theme') || 'auto'; } catch { return 'auto'; }
}

/* Det tema, man rent faktisk SER. "Follow system" er ikke en tredje farve -
   den er lys eller moerk, afhaengigt af maskinen, og knappen i sidebaren skal
   vise vejen til den modsatte af det, oejet ser.

   Temaet bliver med vilje i localStorage og ikke i settings: det skal laeses
   FOER foerste paint, og der er intet netvaerk. Lyst/moerkt er desuden et valg
   pr. skaerm (RUNE-ERFARINGER, tovo v11). */
function visuelTema() {
  const valg = nuvaerendeTema();
  if (valg === 'light' || valg === 'dark') return valg;
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

/* -------------------------------------------------------------- ikoner */

const ICONS = {
  logo: '<path d="M6 4.5h8.5L19 9v10.5H6z"/><path d="M14 4.5V9h5"/><path d="M9 12.5h7M9 15.5h4"/>',
  notes: '<path d="M6 4.5h8.5L19 9v10.5H6z"/><path d="M14 4.5V9h5"/><path d="M9 12.5h7M9 15.5h4"/>',
  book: '<path d="M5 5.5A1.5 1.5 0 016.5 4H18v16H6.5A1.5 1.5 0 015 18.5z"/><path d="M9 4v16"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4 4"/>',
  tag: '<path d="M4 11.5V5a1 1 0 011-1h6.5l8 8-7.5 7.5z"/><circle cx="8" cy="8" r="1.2"/>',
  shared: '<circle cx="9" cy="8.5" r="3"/><path d="M3.5 19c.6-3 2.8-4.5 5.5-4.5s4.9 1.5 5.5 4.5"/><path d="M16 6.5a3 3 0 010 6M17.5 19c-.3-1.8-1-3.2-2-4.2"/>',
  trash: '<path d="M5 7h14"/><path d="M9 7V5.5A1.5 1.5 0 0110.5 4h3A1.5 1.5 0 0115 5.5V7"/><path d="M6.5 7l.8 11.6A1.5 1.5 0 008.8 20h6.4a1.5 1.5 0 001.5-1.4L17.5 7"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 3.5v2M12 18.5v2M20.5 12h-2M5.5 12h-2M18 6l-1.4 1.4M7.4 16.6L6 18M18 18l-1.4-1.4M7.4 7.4L6 6"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  plus: '<path d="M12 5.5v13M5.5 12h13"/>',
  // F16: markér en linje -> en opgave i doda.
  tjek: '<path d="M20 6.5L9.5 17 4 11.5"/>',
  // F33: gør blokken til en tjekliste. Boksen ER ikonet - et flueben alene
  // siger »færdig«, og knappen laver netop en TOM boks.
  tjekboks: '<rect x="4" y="4" width="16" height="16" rx="3.5"/><path d="M8.5 12.2l2.4 2.4 4.6-5"/>',
  pin: '<path d="M9 3.5h6l-1 5 3 3.5H7l3-3.5z"/><path d="M12 12v8.5"/>',
  out: '<path d="M14.5 4.5H18a1.5 1.5 0 011.5 1.5v12a1.5 1.5 0 01-1.5 1.5h-3.5"/><path d="M4.5 12h10M11 8.5l3.5 3.5-3.5 3.5"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 3.5v2M12 18.5v2M20.5 12h-2M5.5 12h-2M17.8 6.2l-1.4 1.4M7.6 16.4l-1.4 1.4M17.8 17.8l-1.4-1.4M7.6 7.6L6.2 6.2"/>',
  moon: '<path d="M20 14.6A8.6 8.6 0 019.4 4 8.6 8.6 0 1020 14.6z"/>',
  key: '<circle cx="8" cy="12" r="3.5"/><path d="M11.5 12H20M17 12v3M20 12v2.5"/>',
  caret: '<path d="M9 6l6 6-6 6"/>',
  // Tilbage. En venstre-pil med skaft - `ind` er et INDRYKNINGS-ikon og siger
  // »goer til underside«, ikke »tilbage«.
  tilbage: '<path d="M10.5 5.5L4 12l6.5 6.5"/><path d="M4 12h15"/>',
  focus: '<path d="M4 9V5.5A1.5 1.5 0 015.5 4H9"/><path d="M15 4h3.5A1.5 1.5 0 0120 5.5V9"/><path d="M20 15v3.5a1.5 1.5 0 01-1.5 1.5H15"/><path d="M9 20H5.5A1.5 1.5 0 014 18.5V15"/>',
  dots: '<circle cx="6" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="18" cy="12" r="1.4"/>',
  comment: '<path d="M20 12.5a6.5 6.5 0 01-6.5 6.5H9l-4 2.5v-4A6.5 6.5 0 016.5 6h7A6.5 6.5 0 0120 12.5z"/>',
  copy: '<path d="M9 9h10v10a1.5 1.5 0 01-1.5 1.5H9z"/><path d="M15 9V4.5A1.5 1.5 0 0013.5 3H5.5A1.5 1.5 0 004 4.5v9A1.5 1.5 0 005.5 15H9"/>',
  luk: '<path d="M6 6l12 12M18 6L6 18"/>',
  // AI-assistenten (»Ask«): en gnist, som i qlk.
  gnist: '<path d="M12 3.5l1.9 5.2 5.1 1.8-5.1 1.8L12 17.5l-1.9-5.2L5 10.5l5.1-1.8z"/><path d="M18.5 15.5l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z"/>',
  // Pil med skaft til rulleknappen - ned, og op er den samme drejet i CSS.
  pilNed: '<path d="M12 4.5v14.5"/><path d="M6.5 13.5L12 19l5.5-5.5"/>',
  kalender: '<path d="M4.5 6.5h15v13h-15z"/><path d="M4.5 10h15M9 4.5v3M15 4.5v3"/>',
  skabelon: '<path d="M4.5 5.5h15v13h-15z"/><path d="M4.5 9.5h15M9.5 9.5v9"/>',
  klips: '<path d="M17 8.5l-6.6 6.6a2.5 2.5 0 003.5 3.5l6.6-6.6a4.5 4.5 0 00-6.4-6.4l-6.6 6.6a6.5 6.5 0 009.2 9.2l5.8-5.8"/>',
  // F12. Tegnet er GitHubs kat, forenklet til den samme stregtykkelse som
  // resten - et fremmed logo hentet fra et CDN ville baade bryde CSP'en og
  // se ud som et fremmedlegeme.
  github: '<path d="M9.5 20.5c-4 1.2-4-2.2-5.5-2.7m11 5.2v-3.4c0-1 .1-1.4-.5-2 2.6-.3 5-1.3 5-5.6a4.3 4.3 0 00-1.2-3 4 4 0 00-.1-3s-1-.3-3.2 1.2a11 11 0 00-5.8 0C7 5.7 6 6 6 6a4 4 0 00-.1 3 4.3 4.3 0 00-1.2 3c0 4.3 2.4 5.3 5 5.6-.6.6-.6 1.2-.5 2v3.4"/>',
  opfrisk: '<path d="M20 12a8 8 0 11-2.3-5.7"/><path d="M20 4v4.5h-4.5"/>',
  laas: '<rect x="5" y="10.5" width="14" height="9.5" rx="2"/><path d="M8.5 10.5V8a3.5 3.5 0 017 0v2.5"/>',
  stjerne: '<path d="M12 3.8l2.5 5.1 5.6.8-4 4 .9 5.6-5-2.6-5 2.6.9-5.6-4-4 5.6-.8z"/>',
  tastatur: '<rect x="3" y="6.5" width="18" height="11" rx="2"/><path d="M7 10h.01M11 10h.01M15 10h.01M17 10h.01M7 14h10"/>',
  offline: '<path d="M3 3l18 18"/><path d="M8.5 16.5a5 5 0 017 0"/><path d="M5 13a10 10 0 013.5-2.3M19 13a10 10 0 00-6.5-2.9"/><path d="M2 9.5A15 15 0 016 7M22 9.5a15 15 0 00-8.5-3.4"/>',
  stjerneFuld: '<path fill="currentColor" d="M12 3.8l2.5 5.1 5.6.8-4 4 .9 5.6-5-2.6-5 2.6.9-5.6-4-4 5.6-.8z"/>',
  import: '<path d="M12 3.5v11M8.5 11L12 14.5 15.5 11"/><path d="M4.5 15.5v3a1.5 1.5 0 001.5 1.5h12a1.5 1.5 0 001.5-1.5v-3"/>',
  ind: '<path d="M4 6.5h16M9 12h11M9 17.5h11"/><path d="M4 10l2.5 2L4 14"/>',
  fold: '<path d="M8 9l4-4 4 4"/><path d="M8 15l4 4 4-4"/>',
  udfold: '<path d="M8 5l4 4 4-4"/><path d="M8 19l4-4 4 4"/>',
  globe: '<circle cx="12" cy="12" r="8"/><path d="M4 12h16"/><path d="M12 4a12 12 0 010 16 12 12 0 010-16z"/>',
  // Et vindue med en pil, der forlader det - ikke `out`, som allerede
  // betyder »flyt ud« i den samme menu. To punkter med samme ikon i én
  // menu er to punkter, man skal laese for at skelne.
  vindue: '<path d="M13 4.5H6A1.5 1.5 0 004.5 6v12A1.5 1.5 0 006 19.5h12a1.5 1.5 0 001.5-1.5v-7"/><path d="M13.5 10.5l6-6"/><path d="M15 4.5h4.5V9"/>',
};

function icon(name, size = 18) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;
}

/* ------------------------------------------------------------- sider */

/* Raekkefoelgen her er ogsaa sidebarens. group: 0 = staar IKKE i navigationen;
   Settings naas fra menuen paa brugerknappen, hvor kontoen i forvejen bor. */
const VIEWS = [
  { id: 'notes', label: 'All Notes', icon: 'notes', group: 1, tael: 'notes' },
  { id: 'search', label: 'Search', icon: 'search', group: 1 },
  { id: 'tags', label: 'Tags', icon: 'tag', group: 2 },
  { id: 'comments', label: 'Comments', icon: 'comment', group: 2, tael: 'pendingComments' },
  // skjulTom: punktet staar kun i navigationen, naar nogen har delt noget med
  // en. Et tomt »Shared with me« er stoej for den, der bruger Sagu alene
  // (Andreas, 2026-09-16).
  { id: 'shared', label: 'Shared with me', icon: 'shared', group: 2, tael: 'shared', skjulTom: true },
  // underFavoritter: tegnes af `tegnGenveje()` i `#navBund` under
  // notesboegerne, ikke her i toppen. Papirkurven er noget, man sjaeldent gaar i, og den
  // skubbede favoritterne ned (Andreas, 2026-09-15).
  { id: 'trash', label: 'Trash', icon: 'trash', group: 3, tael: 'trash', underFavoritter: true },
  // group: 0 = staar IKKE i navigationen. Import og eksport er noget, man goer
  // et par gange i en apps levetid - den hoerer i brugermenuen ved siden af
  // Settings, ikke i den daglige liste (Andreas, 2026-08-21).
  { id: 'import', label: 'Import & export', icon: 'import', group: 0 },
  { id: 'settings', label: 'Settings', icon: 'settings', group: 0 },
  // group: 0 - naas fra Settings, hvor noeglerne bor. En opskrift hoerer
  // ved siden af det, den handler om.
  { id: 'api', label: 'API & Shortcuts', icon: 'settings', group: 0 },
  // group: 0 = staar IKKE i navigationen. En note naas fra traeet; uden en
  // valgt note er der ingenting at gaa ind til.
  { id: 'note', label: 'Note', icon: 'notes', group: 0 },
];

const viewById = (id) => VIEWS.find((v) => v.id === id) || VIEWS[0];

/*
 * Skaermene, der bor bag BRUGERKNAPPEN.
 *
 * De staar ikke i navigationen, saa brugerknappen skal markeres, mens man er
 * paa dem - ellers lyser INTET i menuen, og man kan ikke se, hvor man er
 * (RUNE-ERFARINGER §9c).
 */
const BAG_BRUGEREN = new Set(['settings', 'import', 'api']);

const BESKRIVELSER = {
  notes: 'Everything you have written, newest first.',
  search: 'Search titles, headings, body text, tags and properties.',
  tags: 'Your tags, and what is filed under each.',
  comments: 'What people wrote on your notes — and what is waiting to be read.',
  shared: 'Notes other people have shared with you.',
  trash: 'Deleted notes. They are removed for good after 30 days.',
  import: 'Bring your Notion archive in, and take everything out again whenever you like.',
  settings: 'Appearance, account and access.',
  api: 'How to reach Sagu from an iPhone shortcut, or from another program.',
};

/* ------------------------------------------------------------ optegning */

/** Fuld optegning. Kun ved login/logout - ellers mister felter fokus. */
function render() {
  const root = document.getElementById('root');
  if (!state.user) { root.innerHTML = gateHtml(); bindGate(); return; }
  root.innerHTML = shellHtml();
  bindShell();
  tegnSide();
}

/* --------------------------------------------------------------- gate */

/* Hvad navnet betyder - samme forklaring som afsnittet Navnet i README'en, kort og
   paa engelsk, fordi interfacet er engelsk. */
function navnHtml() {
  return `
      <details class="gate-name">
        <summary>Why “Sagu”?</summary>
        <p><b>Sagu</b> is where things get written down, so they are not lost.</p>
        <ul>
        <li><b>saga</b>: Old Norse for “what is told”, from <i>segja</i>, to say.</li>
        <li><b>Sága</b>: the Norse goddess who drinks with Odin every day at Sökkvabekkr, often linked with storytelling. Fitting for an app that runs as a rune on Yggdrasil.</li>
        <li><b>sag</b>: Danish for a matter or a case. Each one gets its note.</li>
        </ul>
        <p>Its siblings are doda and tovo: four letters each, easy to type on a phone, no æ, ø or å.</p>
      </details>`;
}

function gateHtml() {
  const setup = state.config.needsSetup;
  const opretter = setup || state.gateMode === 'register';
  return `
  <div class="gate">
    <div class="card">
      <div class="brand">${icon('logo', 26)} ${esc(state.config.appName || 'Sagu')}</div>
      <p class="lead" style="text-align:center;margin-bottom:22px">
        ${setup ? 'Pick a username and a password, and you are in.'
    : opretter ? 'Create your account.' : 'Sign in to continue.'}
      </p>
      <p class="gate-error" id="gateError" hidden></p>
      <form id="gateForm">
        <label class="field"><span>Username</span>
          <input class="input" id="gateUser" autocomplete="username" autocapitalize="none" required></label>
        <label class="field"><span>Password</span>
          <input class="input" id="gatePass" type="password"
            autocomplete="${opretter ? 'new-password' : 'current-password'}" required></label>
        <label class="field" id="gateKodeFelt" ${state.gateKode ? '' : 'hidden'}>
          <span>Code from your authenticator app</span>
          <input class="input" id="gateKode" inputmode="numeric" autocomplete="one-time-code"
            autocapitalize="characters" placeholder="123456" spellcheck="false"></label>
        <button class="btn primary" type="submit" style="width:100%">
          ${opretter ? 'Create account' : 'Sign in'}</button>
      </form>
      ${!opretter && state.config.passkeys && state.config.hasPasskeys ? `
        <div class="gate-or"><span>or</span></div>
        <button class="btn" id="gatePasskey" style="width:100%">Sign in with a passkey</button>` : ''}
      ${setup ? '<p class="gate-note">The first account is the administrator. It decides whether anyone else may sign up.</p>' : ''}
      ${!setup && state.config.allowRegistration ? `
        <p class="gate-switch">${opretter ? 'Already have an account?' : 'No account yet?'}
          <button type="button" id="gateSwitch">${opretter ? 'Sign in' : 'Create one'}</button></p>` : ''}
      ${navnHtml()}
    </div>
  </div>`;
}

function bindGate() {
  const form = document.getElementById('gateForm');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = document.getElementById('gateError');
    err.hidden = true;
    const opretter = state.config.needsSetup || state.gateMode === 'register';
    try {
      const krop = {
        username: document.getElementById('gateUser').value,
        password: document.getElementById('gatePass').value,
      };
      // Feltet sendes kun med, naar det ER fremme. Ellers ville en tom kode
      // blive et forsoeg, og serveren braendte et vindue for ingenting.
      const kodeFelt = document.getElementById('gateKode');
      if (state.gateKode && kodeFelt && kodeFelt.value.trim()) krop.code = kodeFelt.value.trim();
      const data = await api('POST', opretter ? '/api/register' : '/api/login', krop);

      /*
       * Kodeordet passede, men vi er kun halvvejs.
       *
       * Svaret er 200 og BAERER INGEN cookie - der staar bare, at der mangler
       * et led. Feltet foldes ud, og der staar en besked; en tom formular,
       * der bare ikke gjorde noget, ville se ud som en fejl.
       */
      if (data && data.needsCode) {
        /*
         * Feltet VISES - formularen tegnes ikke om.
         *
         * Foerste udgave kaldte `render()`, og saa blev baade brugernavn og
         * kodeord ryddet i samme oejeblik: man tastede sin kode og sendte en
         * TOM formular, hvorpaa serveren svarede »Wrong username or
         * password«. Det saa ud, som om kodeordet var forkert - og det var
         * det, man lige havde skrevet rigtigt (maalt i browseren,
         * 2026-08-24).
         *
         * Feltet staar der i forvejen, bare skjult. Der er intet at tegne.
         */
        state.gateKode = true;
        const boks = document.getElementById('gateKodeFelt');
        if (boks) boks.hidden = false;
        const felt = document.getElementById('gateKode');
        if (felt) felt.focus();
        const besked = document.getElementById('gateError');
        besked.textContent = 'Enter the six-digit code from your authenticator app '
          + '— or one of your recovery codes.';
        besked.hidden = false;
        besked.classList.add('gate-info');
        return;
      }
      state.gateKode = false;
      state.user = data.user;
      state.config.needsSetup = false;
      if (fortsaetTilConnector()) return;
      await hentState();
      render();
    } catch (ex) {
      /*
       * Kodefeltet bliver staaende ved en forkert ENGANGSKODE og foldes vaek
       * ved et forkert kodeord. Det er hele grunden til, at serveren svarer
       * forskelligt paa de to.
       */
      // Samme grund: fold feltet vaek uden at roere det, der er tastet.
      if (state.gateKode && !ex.needsCode) {
        state.gateKode = false;
        const boks = document.getElementById('gateKodeFelt');
        if (boks) boks.hidden = true;
      }
      const boks = document.getElementById('gateError');
      boks.textContent = ex.message;
      boks.classList.remove('gate-info');
      boks.hidden = false;
      const felt = document.getElementById('gateKode');
      if (felt && ex.needsCode) { felt.value = ''; felt.focus(); }
    }
  });

  const skift = document.getElementById('gateSwitch');
  if (skift) {
    skift.addEventListener('click', () => {
      state.gateMode = state.gateMode === 'register' ? 'login' : 'register';
      render();
    });
  }

  const pkBtn = document.getElementById('gatePasskey');
  if (pkBtn) {
    pkBtn.addEventListener('click', async () => {
      const err = document.getElementById('gateError');
      err.hidden = true;
      try {
        const d = await loginMedPasskey();
        state.user = d.user;
        // Ogsaa her: begge veje ind skal kunne fortsaette til samtykkesiden,
        // ellers virker connectoren kun for den, der taster sit kodeord.
        if (fortsaetTilConnector()) return;
        await hentState();
        render();
      } catch (ex) {
        // Brugeren afbroed selv - det er ikke en fejl, der skal vises.
        if (ex.name === 'NotAllowedError') return;
        err.textContent = ex.message || 'The passkey did not work';
        err.hidden = false;
      }
    });
  }

  document.getElementById('gateUser').focus();
}

/* --------------------------------------------------------------- skal */

function navPunktHtml(v) {
  const antal = v.tael ? (state.counts[v.tael] || 0) : 0;
  return `<button class="nav-item" data-view="${v.id}" ${v.id === state.view ? 'aria-current="page"' : ''}>
      ${icon(v.icon)}<span>${esc(v.label)}</span>
      ${antal ? `<span class="nav-count">${antal}</span>` : ''}
    </button>`;
}

function navHtml() {
  // Staar man PAA siden, bliver punktet - ellers forsvinder markeringen under en.
  const iNav = VIEWS.filter((v) => v.group > 0 && !v.underFavoritter
    && !(v.skjulTom && !state.counts[v.tael] && state.view !== v.id));
  const grupper = [...new Set(iNav.map((v) => v.group))];
  return grupper.map((g) => `<nav class="nav">${iNav.filter((v) => v.group === g)
    .map(navPunktHtml).join('')}</nav>`).join('');
}

/*
 * ── Menuknappen staar i BJAELKEN, ikke i skaermens hjoerne ────────────────
 *
 * Den var `position: fixed` med et hoejere lag end topbjaelken. Da bjaelken
 * blev klaebende (v23), laa knappen dermed OVEN PAA soegefeltet, saa snart man
 * rullede - to ting, der begge vil vaere oeverst, og kun den ene kan vinde
 * (Andreas, 2026-08-24).
 *
 * Inde i raekken er der ingen strid om pladsen: bjaelken er ét element, der
 * klaeber, og knappen foelger med af sig selv. Samme sted som i doda.
 *
 * Derfor kan `body.navskjult .main { padding-left: 64px }` ogsaa forsvinde -
 * den fandtes kun for at holde plads fri til en knap, der svaevede.
 *
 * ── Og hvorfor feltet har sin egen indpakning ─────────────────────────────
 *
 * `omniHtml()` giver BAADE soegekortet og maerke-chipsene, og chipsene hoerer
 * UNDER kortet - ikke ved siden af det. Uden `.topraekke-felt` blev de et
 * flex-element nummer to i raekken, raekkens `gap` slog til, og soegefeltet
 * blev ti pixel smallere end indholdet nedenunder. Maalt, da Andreas spurgte
 * hvorfor bredderne ikke passede (2026-08-25).
 */
function shellHtml() {
  return `
  <div class="backdrop" id="backdrop"></div>
  <div class="app">
    <aside class="sidebar">
      <div class="brand">${icon('logo', 24)} <span style="flex:1;min-width:0">${esc(state.config.appName || 'Sagu')}</span>
        <button class="pinbtn" id="pinBtn" aria-label="Hide the menu"
          title="Hide the menu">${icon('pin', 16)}</button></div>
      <div id="navHost">${navHtml()}</div>
      <!-- Fyldes af tegnGenveje() i bindShell, praecis som traeet nedenfor. -->
      <div id="navGenveje"></div>
      <div id="treeHost" class="treehost"></div>
      <!-- Papirkurven, under notesboegerne. Fyldes ogsaa af tegnGenveje(). -->
      <div id="navBund" class="navbund"></div>
      <div class="sidebar-foot">
        <button class="nav-item" id="userBtn"
          ${BAG_BRUGEREN.has(state.view) ? 'aria-current="page"' : ''}>${icon('settings')}<span>${esc(pentBruger(state.user.username))}</span></button>
        <div class="foot-row" id="footRow">${versionHtml()}</div>
      </div>
    </aside>
    <main class="main">
      <div class="opdater-baand" id="opdaterBaand" hidden>
        ${icon('opfrisk', 15)}
        <span class="baand-tekst"></span>
        <button class="btn" id="opdaterNu">Update</button>
      </div>
      <div class="offline-baand" id="offlineBaand" hidden>
        ${icon('offline', 15)}
        <span class="baand-tekst">Offline — showing what was loaded last.</span>
      </div>
      <div class="topbar">
        <div class="toprow">
          <button class="synkbtn meta" id="synkBtn" title="Fetch new notes now"
            aria-label="Fetch new notes now">${icon('opfrisk', 14)}<span id="synkLabel">just now</span></button>
          <div class="stats meta" id="statsHost">${statsHtml()}</div>
          ${aiKnapHtml()}
          ${genvejKnapHtml()}
          ${temaKnapHtml()}
        </div>
        <!-- Fyldes af tegnNoteFaner() (F35). Staar under taellerne, saa den
             bliver, naar de folder sig vaek ved rulning. -->
        <div class="notefaner" id="noteFaner" role="tablist" aria-label="Open notes" hidden></div>
        <div class="topraekke">
          <button class="btn navtoggle" id="navToggle" aria-label="Menu">${icon('menu')}</button>
          <div class="topraekke-felt">${omniHtml()}</div>
        </div>
      </div>
      <div id="pageHost"></div>
    </main>
  </div>
  <nav class="toc" id="tocRail" aria-label="On this page" hidden></nav>
  <button class="rulleknap" id="rulleKnap" type="button" hidden>${icon('pilNed', 18)}</button>`;
}

/*
 * Versionen, altid synlig. Det er SAMME tal som runens version: i panelet -
 * build_rune.py stempler APP_VERSION i index.html og i runen paa én gang.
 *
 * Serveren melder sit eget tal i /api/public-config. Er de to forskellige, er
 * app.js i browserens cache aeldre end den, serveren udleverer - og saa er det
 * DET, brugeren skal vide, ikke versionsnummeret alene.
 */
/* En rolig linje over feltet: hvor meget staar der egentlig. */
function statsHtml() {
  const c = state.counts || {};
  const dele = [];
  // »1 notes« stod der foer. Et tal og et ord, der ikke passer sammen, er
  // smaat - men det er ogsaa det foerste, oejet falder paa i toppen.
  const stk = (n, ental, flertal) => `${n} ${n === 1 ? ental : flertal}`;
  if (c.notes) dele.push(stk(c.notes, 'note', 'notes'));
  if ((state.notebooks || []).length) {
    dele.push(stk(state.notebooks.length, 'notebook', 'notebooks'));
  }
  if (c.archived) dele.push(`${c.archived} archived`);
  if (c.trash) dele.push(`${c.trash} in trash`);
  return dele.map((d) => `<span>${esc(d)}</span>`).join('');
}

/*
 * Kun NYERE taeller som en opdatering.
 *
 * Sammenligningen var `!==`, og den er forkert i den ene retning: er
 * serverens tal LAVERE end det, browseren koerer - en rullet udgivelse, eller
 * en serverproces, der ikke er genstartet - saa staar der »v5 is ready, you
 * are running v6«, og det er noget vaas. Maalt i udvikling, hvor netop det
 * skete (2026-08-21).
 */
function versionHtml() {
  const server = state.config.version;
  const gammel = server && server > APP_VERSION;
  if (gammel) {
    return `<button class="version-line meta version-old" id="versionBtn"
      title="Your browser is running v${APP_VERSION}, but the server has v${server}. Click to reload.">
      v${APP_VERSION} · v${server} available — reload</button>`;
  }
  return `<div class="version-line meta">v${esc(String(APP_VERSION))}</div>`;
}

/* Ét klik mellem lyst og moerkt. Knappen viser det tema, man skifter TIL -
   ikke det, man er i. Alle tre valg bliver staaende under Settings. */
/*
 * Genvejslisten som en KNAP i topbjaelken (v100).
 *
 * »Det ? kan jeg ikke se« (Andreas, 2026-10-06). Listen aabnede med tasten
 * `?` og fra brugermenuen nederst - ingen af delene er noget, man ser. En
 * rute uden en knap er ikke en funktion (flade.md). Samme form som
 * temaknappen ved siden af, saa den ikke fylder mere end den skal.
 */
function genvejKnapHtml() {
  return `<button class="temabtn" id="genvejBtn" type="button"
    aria-label="Keyboard shortcuts (?)" title="Keyboard shortcuts (?)">${icon('tastatur', 16)}</button>`;
}

function temaKnapHtml() {
  const naeste = visuelTema() === 'dark' ? 'light' : 'dark';
  return `<button class="temabtn" id="temaBtn" data-naeste="${naeste}"
    aria-label="Switch to ${naeste} theme" title="Switch to ${naeste} theme">
    ${icon(naeste === 'dark' ? 'moon' : 'sun', 16)}</button>`;
}

function opdaterTemaKnap() {
  const gammel = document.getElementById('temaBtn');
  if (!gammel) return;
  gammel.outerHTML = temaKnapHtml();
  bindTemaKnap();
  // Er man PAA indstillingssiden, skal de tre knapper der ogsaa foelge med.
  if (state.view === 'settings') tegnSide();
}

function bindTemaKnap() {
  const el = document.getElementById('temaBtn');
  if (!el) return;
  el.addEventListener('click', () => { anvendTema(el.dataset.naeste); opdaterTemaKnap(); });
}

/*
 * Binder KUN `#navHost`. Trash staar i `#navBund` og bindes af
 * `bindGenveje()` - en vaelger over hele dokumentet ville give den en handler
 * mere, hver gang navigationen blev tegnet om.
 */
function bindNav() {
  document.querySelectorAll('#navHost .nav-item[data-view]').forEach((el) => {
    el.addEventListener('click', () => gaaTil(el.dataset.view));
  });
}

function bindShell() {
  bindNav();
  const genvejKnap = document.getElementById('genvejBtn');
  if (genvejKnap) genvejKnap.addEventListener('click', () => visGenvejsPanel());
  bindAiKnap();
  registrerRullevagt();
  const rulleKnap = document.getElementById('rulleKnap');
  if (rulleKnap) rulleKnap.addEventListener('click', rulMedKnap);
  bindTemaKnap();
  const synk = document.getElementById('synkBtn');
  if (synk) synk.addEventListener('click', () => opfriskAlt());

  bindOmni();
  tegnLegend();
  /*
   * Favoritter og spor tegnes HER - ikke i `shellHtml()`.
   *
   * De stod som markup inde i skallen, men blev kun BUNDET af
   * `tegnGenveje()`. Efter en fuld optegning - altsaa hver sideindlaesning -
   * havde punkterne under »Recent« og »Favourites« derfor ingen klik-handler:
   * de saa rigtige ud og gjorde ingenting, indtil noget andet tilfaeldigvis
   * kaldte `tegnGenveje()` (Andreas, 2026-08-21).
   *
   * Kuren er ikke et kald mere ved siden af det foerste - det ville vaere
   * det samme problem én linje senere. **Ét sted tegner OG binder**, praecis
   * som `tegnTrae()` under her. Saa kan de to ikke skilles ad igen.
   */
  tegnGenveje();
  tegnTrae();
  // Traek en fil ind -> en ny note (paa en aaben note: vedhaeft den).
  bindDropZone(document.querySelector('.main'));
  bindTraeFilDrop(document.getElementById('treeHost'));
  klargoerNoteFaner();
  document.getElementById('userBtn').addEventListener('click', visBrugerMenu);
  saetNavSkjult(navErSkjult());

  document.getElementById('pinBtn').addEventListener('click', () => {
    const skjul = !document.body.classList.contains('navskjult');
    saetNavSkjult(skjul);
    // Foldes den vaek, mens man staar i den, skal overlayet ogsaa lukke.
    if (skjul) document.body.classList.remove('navopen');
  });

  // Er serverens version nyere end den indlaeste, sidder der en gammel app.js
  // i cachen. Ryd den FOER genindlaesningen - ellers serveres den samme fil.
  const vBtn = document.getElementById('versionBtn');
  if (vBtn) vBtn.addEventListener('click', () => hentNyVersion());
  const opdKnap = document.getElementById('opdaterNu');
  if (opdKnap) opdKnap.addEventListener('click', () => hentNyVersion());
  visOpdaterBaand();

  document.getElementById('navToggle').addEventListener('click',
    () => document.body.classList.toggle('navopen'));
  document.getElementById('backdrop').addEventListener('click',
    () => document.body.classList.remove('navopen'));
}

/*
 * At gaa til en skaerm betyder at se den REN.
 *
 * Laa nulstillingen bag `if (state.view !== view)`, ville en aaben note goere
 * skaermen til en blindgyde: man staar allerede paa 'notes', saa hverken
 * sidebaren eller en tilbage-knap gjorde noget (RUNE-ERFARINGER, doda v32).
 * Et filter er noget, man VAELGER - ikke noget, man arver.
 */
/* ------------------------------------------------------ tilbage (F26)
 *
 * »Kan du lave en back knap. hvis man fx klikker paa et link i en note som
 * goer at man bliver sendt til en anden note, men gerne vil retur igen?«
 * (Andreas, 2026-09-01).
 *
 * ── Hvorfor et EGET spor og ikke browserens historik ──────────────────────
 *
 * v42 valgte med vilje `replaceState` frem for `pushState`, saa browserens
 * tilbage-knap ikke gaar gennem hver eneste note, man har kigget paa - en
 * note aabnes ad mindst seks veje, og flere af dem taenker man ikke paa som
 * en navigation.
 *
 * Det valg staar ved magt. Men et eget spor kan noget, browserens ikke kan:
 * det ved, HVAD man gaar tilbage til, og kan skrive det paa knappen. »Back to
 * Pakke stoerrelser« er et loefte; en pil er et gaet.
 *
 * ── Naar der IKKE huskes ─────────────────────────────────────────────────
 *
 * Ved en opfriskning af den note, man allerede staar paa (`tving`), og ved en
 * tilbage-tur selv. Uden det ville sporet vokse ved hver
 * traek-ned-for-at-opfriske, og tilbage-knappen ville vippe mellem to noter i
 * stedet for at gaa hjem.
 */
const tilbagespor = [];
const TILBAGE_LOFT = 50;
let gaarTilbage = false;

/** Navnet paa det, man ville komme tilbage TIL. */
function sporNavn(post) {
  if (post.note) return post.titel || 'the note';
  const v = (typeof VIEWS !== 'undefined' ? VIEWS : []).find((x) => x.id === post.view);
  return (v && v.label) || 'back';
}

/**
 * Laeg det, man staar paa NU, i sporet.
 *
 * Kaldes FOER `state` aendres - ellers husker den det sted, man er paa vej
 * hen, og knappen bliver en genindlaesning.
 */
function husk() {
  if (gaarTilbage || !state.user) return;
  const post = {
    view: state.view,
    note: state.openNote || null,
    tag: state.filterTag || null,
    notebook: state.openNotebook || null,
    titel: (typeof editor === 'object' && editor.note && editor.note.id === state.openNote)
      ? editor.note.title : '',
  };
  const sidste = tilbagespor[tilbagespor.length - 1];
  // Samme sted to gange i traek er ikke to skridt.
  if (sidste && sidste.view === post.view && sidste.note === post.note
      && sidste.tag === post.tag && sidste.notebook === post.notebook) return;
  tilbagespor.push(post);
  if (tilbagespor.length > TILBAGE_LOFT) tilbagespor.shift();
}

function kanGaaTilbage() {
  return tilbagespor.length > 0;
}

/**
 * Ét skridt tilbage.
 *
 * `gaarTilbage` er den vagt, der goer det til et SKRIDT og ikke en vippen:
 * uden den ville turen tilbage selv blive husket, og knappen ville sende én
 * frem igen.
 */
function gaaTilbage() {
  const post = tilbagespor.pop();
  if (!post) return;
  gaarTilbage = true;
  try {
    if (post.note) {
      aabnNote(post.note);
    } else {
      gaaTil(post.view, { tag: post.tag, notebook: post.notebook });
    }
  } finally {
    /*
     * Vagten slaas fra i naeste tur om loekken, ikke med det samme.
     *
     * `aabnNote` er asynkron: den saetter `state` med det samme, men naar
     * foerst frem til optegningen bagefter. Ryddede vi flaget her, ville den
     * optegning kunne naa at huske det sted, vi lige forlod.
     */
    setTimeout(() => { gaarTilbage = false; }, 0);
  }
}

function gaaTil(view, opt) {
  // En ventende gemning maa ikke gaa tabt, fordi man klikker i sidebaren.
  if (typeof gemNu === 'function') gemNu();
  const skifter = state.view !== view;
  // Husk hvor vi stod - FOER `state` aendres.
  if (skifter || state.openNote) husk();
  const havdeFilter = !!(state.openNote || state.filterTag || state.openNotebook);
  state.view = view;
  state.openNote = null;
  state.filterTag = null;
  state.openNotebook = null;
  if (typeof editor === 'object') { editor.note = null; editor.aabenBlok = null; }
  document.body.classList.remove('fokus');
  if (opt && opt.tag !== undefined) state.filterTag = opt.tag;
  if (opt && opt.notebook !== undefined) state.openNotebook = opt.notebook;
  document.body.classList.remove('navopen');
  /*
   * Adressen ryddes, naar man forlader noten.
   *
   * Ellers ville »gaa til Search og opfrisk« kaste én tilbage til den note,
   * man lige forlod - altsaa den samme fejl som foer, bare med modsat
   * fortegn. Adressen skal sige, hvad man ser.
   */
  if (typeof saetAdresse === 'function') saetAdresse(null);
  opdaterNav();
  tegnSide();
  // Scroll kun til toppen ved reelt sideskift - ellers kastes brugeren op,
  // hver gang en inline-redigering gentegner (RUNE-ERFARINGER §4).
  if (skifter || havdeFilter) tilToppen();
}

/**
 * Til toppen - uanset HVEM der ruller.
 *
 * ── Hvorfor der staar tre linjer og ikke én ───────────────────────────────
 *
 * Her stod `window.scrollTo(0, 0)`, og paa en telefon gjorde den INGENTING.
 * Maalt paa 375 px: rullet til 800, `window.scrollTo(0, 0)`, og
 * `document.body.scrollTop` staar stadig paa 800. Skiftede man side, landede
 * man midt i den nye.
 *
 * Grunden er `@media (max-width: 900px) { html, body { overflow-x: hidden } }`
 * sammen med `html, body { height: 100% }`: naar den ene akse ikke er
 * `visible`, beregnes den anden til `auto`, og saa er det BODY, der er
 * rulleboksen. Paa en bred skaerm er det stadig dokumentet. Maalt:
 * `getComputedStyle(document.body).overflowY === 'auto'` under 900 px.
 *
 * Vi saetter derfor alle tre i stedet for at gaette. Det er samme greb som
 * `heltOppe()` i F19 - bare den anden vej.
 *
 * ── Og hvorfor den staar her, ikke inde i `gaaTil` ────────────────────────
 *
 * En kollega-session fandt fejlen ved at lede efter faelden ét sted mere, end
 * jeg selv gjorde: jeg skrev erkendelsen ned i en kommentar i F19 og rettede
 * kun dét ene sted. **En erkendelse, der kun bliver til en kommentar, er ikke
 * en rettelse.** Naeste gang nogen skal rulle et sted hen, findes funktionen
 * nu - saa der ikke er noget at gaette om.
 */
function tilToppen() {
  window.scrollTo(0, 0);
  document.body.scrollTop = 0;
  document.documentElement.scrollTop = 0;
}

function opdaterNav() {
  const host = document.getElementById('navHost');
  if (host) { host.innerHTML = navHtml(); bindNav(); }
  // Trash bor under notesboegerne og skal have sin taeller og markering med.
  if (typeof tegnGenveje === 'function') tegnGenveje();
  // Fanen, man staar i, skal lyse - og slukke, naar man gaar til en liste.
  if (typeof tegnNoteFaner === 'function') tegnNoteFaner();
  const stats = document.getElementById('statsHost');
  if (stats) stats.innerHTML = statsHtml();
  // Settings staar ikke i navigationen - brugerknappen er indgangen, og saa
  // skal den ogsaa vise, naar man er der. Ellers er INTET markeret.
  const bruger = document.getElementById('userBtn');
  if (bruger) {
    if (BAG_BRUGEREN.has(state.view)) bruger.setAttribute('aria-current', 'page');
    else bruger.removeAttribute('aria-current');
  }
}

/** Henter state og gentegner NAV og SIDE, men aldrig hele skallen. */
async function genindlaes() {
  await hentState();
  if (typeof foelgImport === 'function') foelgImport();
  opdaterNav();
  await tegnSide();
}

async function hentState() {
  try {
    const d = await api('GET', '/api/v1/state');
    state.notebooks = d.notebooks || [];
    // Traeet hentes i sit EGET kald, saa en note-optegning kan opfriske det
    // uden ogsaa at hente taellere og maerker.
    await hentTrae();
    await hentSeneste();
    state.tags = d.tags || [];
    state.storage = d.storage || {};
    state.counts = d.counts || {};
    state.today = d.today || '';
    // Personlige valg om, hvordan fladen opfoerer sig. De skal vaere kendt
    // FOER foerste optegning - ellers tegnes den foerste note med den ene
    // editor og hopper til den anden et oejeblik efter.
    state.prefs = d.prefs || {};
    // Tom betyder "brug den vaert, browseren staar paa" - se offentligBase().
    state.publicUrl = d.publicUrl || '';
    state.qlk = d.qlk || { connected: false, shortBase: '' };
  } catch (ex) {
    if (ex.status !== 401) toast(ex.message);
  }
}

/* ------------------------------------------------------ sidebaren */

/*
 * Sidebaren kan foldes helt vaek, saa der kun staar en hamburger tilbage.
 * Skjult ligger den som et OVERLAY over indholdet i stedet for at skubbe det -
 * ellers hopper hele siden, hver gang man kigger i menuen (§9c).
 *
 * Valget bliver i localStorage med vilje: det afhaenger af skaermens bredde og
 * hoerer derfor til ENHEDEN, ikke til brugeren (RUNE-ERFARINGER, tovo v11).
 */
function navErSkjult() {
  try { return localStorage.getItem('sagu_nav_skjult') === '1'; } catch { return false; }
}

function saetNavSkjult(skjult) {
  try { localStorage.setItem('sagu_nav_skjult', skjult ? '1' : '0'); } catch { /* privat */ }
  document.body.classList.toggle('navskjult', skjult);
  if (!skjult) document.body.classList.remove('navopen');
  // Brugermenuen haenger i sidebarens fod. Foldes sidebaren vaek, mens menuen
  // staar aaben, ville den blive svaevende tilbage over ingenting.
  const menu = document.getElementById('userMenu');
  if (menu) menu.remove();
  const knap = document.getElementById('pinBtn');
  if (knap) {
    const tekst = skjult ? 'Keep the menu open' : 'Hide the menu';
    knap.setAttribute('aria-label', tekst);
    knap.title = tekst;
    knap.classList.toggle('off', skjult);
  }
}

/* --------------------------------------------------- brugermenuen */

/*
 * Menuen HAENGER i sidebarens fod og placeres af CSS (position:absolute i en
 * position:relative fod). Ikke af et getBoundingClientRect() paa
 * klik-tidspunktet: paa mobil glider sidebaren stadig ind, naar man maaler,
 * og menuen lander uden for skaermen (RUNE-ERFARINGER, Beanledger v29).
 *
 * Arver du komponenten, saa arv BEGGE halvdele - CSS'en alene giver en menu,
 * der ser rigtig ud i kilden og er usynlig paa skaermen (tools v2).
 */
function visBrugerMenu() {
  const gammel = document.getElementById('userMenu');
  if (gammel) { gammel.remove(); return; }
  const fod = document.querySelector('.sidebar-foot');
  const anker = document.getElementById('userBtn');
  if (!fod || !anker) return;

  const host = document.createElement('div');
  host.className = 'usermenu';
  host.id = 'userMenu';
  /*
   * Genvejsoversigten staar HER, fordi en genvej, man ikke kan FINDE, ikke
   * findes (RUNE-ERFARINGER, tovo v8). Spoergsmaalstegnet er den eneste vej
   * ind i listen, og det kan man kun taste, hvis man ved, det er der.
   */
  host.innerHTML = `
    <div class="usermenu-head">
      <div class="usermenu-name">${esc(pentBruger(state.user.username))}</div>
      <div class="meta">${state.user.isAdmin ? 'Administrator' : 'Signed in'}${state.config.secureContext ? '' : ' · plain http'}</div>
    </div>
    <button class="usermenu-item" data-go="import">${icon('import', 17)}<span>Import &amp; export</span></button>
    <button class="usermenu-item" data-go="settings">${icon('settings', 17)}<span>Settings</span></button>
    <button class="usermenu-item" data-go="genveje">${icon('tastatur', 17)}<span>Keyboard shortcuts</span>
      <kbd style="margin-left:auto">?</kbd></button>
    <button class="usermenu-item danger" data-go="logout">${icon('out', 17)}<span>Log out</span></button>`;
  fod.appendChild(host);

  const luk = () => host.remove();
  host.querySelectorAll('[data-go]').forEach((el) => {
    el.addEventListener('click', async () => {
      const hvad = el.dataset.go;
      luk();
      if (hvad === 'genveje') { visGenvejsPanel(); return; }
      if (hvad === 'settings' || hvad === 'import') { gaaTil(hvad); return; }
      /*
       * Ryd offline-cachen FOER logout-kaldet.
       *
       * En cache overlever en session. Uden det her ville en telefon, man
       * har logget ud af, stadig kunne vise noterne fra sidste gang - og det
       * er en helt anden aftale end den, »log ud« giver indtryk af (F14).
       */
      ryddOffline();
      ryddKoe();
      await api('POST', '/api/logout', {});
      state.user = null;
      state.gateMode = 'login';
      render();
    });
  });
  // Ét klik udenfor lukker igen. setTimeout, saa klikket der AABNEDE menuen
  // ikke lukker den med det samme.
  setTimeout(() => {
    document.addEventListener('click', function udenfor(e) {
      if (host.isConnected && !host.contains(e.target) && e.target !== anker && !anker.contains(e.target)) {
        luk();
        document.removeEventListener('click', udenfor);
      }
    });
  }, 0);
}

/* --------------------------------------------------- sideoversigten */

/*
 * §9b fra RUNE-ERFARINGER, ordret. En stak streger i hoejre kant, én pr.
 * afsnit, som folder sig ud paa hover. Det er praecis den funktion, Andreas
 * bad om (krav 8), og den koster ingenting, fordi opskriften allerede findes.
 *
 * Den bor i <body>, ikke i #pageHost: alt derinde skiftes ud ved hver
 * optegning, og saa ville oversigten forsvinde.
 */
const tocState = { punkter: [], aktiv: -1 };

function byggToc() {
  const rail = document.getElementById('tocRail');
  if (!rail) return;
  const host = document.getElementById('pageHost');
  // I en note er det notens egne overskrifter, oversigten skal vise - h1, h2
  // og h3, saa et langt dokument kan navigeres. h1 skal med: `# ` er det,
  // man skriver, og en note bygget af lutter h1 fik ellers ingen oversigt.
  // Titlen er et tekstfelt uden for .note-body og taeller ikke med.
  const vaelger = state.view === 'note' ? '.note-body h1, .note-body h2, .note-body h3' : 'h2';
  const fundne = host ? [...host.querySelectorAll(vaelger)] : [];

  // Under to afsnit er der ingen oversigt at lave, og paa en telefon ville en
  // fast stribe i hoejre side ligge oven i indholdet.
  if (fundne.length < 2 || smalSkaerm()) {
    rail.hidden = true;
    rail.innerHTML = '';
    tocState.punkter = [];
    return;
  }

  tocState.punkter = fundne.map((el, i) => {
    if (!el.id) el.id = `afsnit-${i}`;
    const taeller = el.querySelector('.group-count');
    const navn = (taeller ? el.textContent.replace(taeller.textContent, '') : el.textContent).trim();
    return { el, navn: navn || `Section ${i + 1}` };
  });
  tocState.aktiv = -1;

  rail.innerHTML = tocState.punkter.map((p, i) => `
    <button class="toc-item" data-toc="${i}" title="${esc(p.navn)}">
      <span class="toc-dash"></span><span class="toc-tekst">${esc(p.navn)}</span>
    </button>`).join('');
  rail.hidden = false;

  rail.querySelectorAll('[data-toc]').forEach((el) => {
    el.addEventListener('click', () => {
      const p = tocState.punkter[Number(el.dataset.toc)];
      if (p) p.el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  });
  markerToc();
}

/** Afsnittet, der lige er rullet forbi toppen, er det man er i. */
function markerToc() {
  if (!tocState.punkter.length) return;
  let i = 0;
  for (let n = 0; n < tocState.punkter.length; n++) {
    if (tocState.punkter[n].el.getBoundingClientRect().top <= 140) i = n;
  }
  if (i === tocState.aktiv) return;
  tocState.aktiv = i;
  const rail = document.getElementById('tocRail');
  if (!rail) return;
  rail.querySelectorAll('[data-toc]').forEach((el) => {
    el.classList.toggle('on', Number(el.dataset.toc) === i);
  });
}

// Én rAF pr. rulning: ellers laeses layout hundredvis af gange i sekundet.
let tocVenter = false;
window.addEventListener('scroll', () => {
  if (tocVenter || !tocState.punkter.length) return;
  tocVenter = true;
  requestAnimationFrame(() => { tocVenter = false; markerToc(); });
}, { passive: true });

window.addEventListener('resize', () => { byggToc(); });

/* --------------------------------------------- ny version (F17) */

/*
 * »Der er kommet en ny version.«
 *
 * Versionslinjen i sidebarens fod har kunnet sige det siden F0 - men paa en
 * telefon staar foden BAG hamburgeren, saa man ser den aldrig. Beskeden hoerer
 * dér, hvor man er.
 *
 * Tallet kommer fra serveren (`/api/public-config`), og `APP_VERSION` er
 * bagt ind i den app.js, browseren koerer. Er de forskellige, sidder der en
 * gammel fil i cachen - og saa er DET, brugeren skal vide, ikke
 * versionsnummeret alene.
 */
function visOpdaterBaand() {
  const b = document.getElementById('opdaterBaand');
  if (!b) return;
  const server = state.config.version;
  // Kun NYERE - se versionHtml(). En aeldre server er ikke en opdatering.
  const ny = server && server > APP_VERSION;
  b.hidden = !ny;
  if (!ny) return;
  const t = b.querySelector('.baand-tekst');
  if (t) {
    t.innerHTML = `<strong>Sagu v${esc(String(server))} is ready.</strong> `
      + `You are running v${esc(String(APP_VERSION))}. Updating reloads the app and `
      + 'fetches your notes again.';
  }
}

/**
 * Spoerger serveren, om der er kommet noget nyt.
 *
 * Kaldes naar fanen kommer FREM igen - det er dét oejeblik, en telefon vender
 * tilbage til appen efter en opdatering paa serveren. Uden det ville beskeden
 * foerst dukke op ved naeste genindlaesning, og saa er den overfloedig.
 *
 * Fejler kaldet, sker der ingenting: man er formentlig offline, og saa er en
 * ny version det mindste af det.
 */
async function tjekVersion() {
  try {
    const c = await api('GET', '/api/public-config');
    state.config.version = c.version;
    visOpdaterBaand();
  } catch { /* offline - se F14's eget baand */ }
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && state.user) tjekVersion();
});

/*
 * `body.rullet` - er siden rullet ned fra toppen?
 *
 * Den klaebende topbjaelke bruger den til at folde tallene og legenden
 * sammen, saa kun soegefeltet bliver staaende (F20).
 *
 * ── Den fejl, ÉN taerskel gav ─────────────────────────────────────────────
 *
 * Meldt fra doda-sessionen (2026-08-25): bjaelken flimrede ved rulning, »som
 * om den gaar i hak«. Aarsagen er, at sammenfoldningen SELV goer dokumentet
 * kortere. Er der mindre tilbage at rulle i end den hoejde, bjaelken giver
 * slip paa, klipper browseren rullepositionen til det, der er plads til -
 * toppen kommer i syne, klassen ryger af, bjaelken vokser, dokumentet bliver
 * laengere, man kan rulle igen. Frem og tilbage, mange gange i sekundet.
 *
 *     (dokumenthoejde - skaermhoejde) < det, bjaelken krymper
 *
 * MAALT i Sagu paa 1280x800: bjaelken krymper **70 px**, og en note paa fire
 * til seks korte afsnit har 0-56 px at rulle i, naar den er foldet.
 * Betingelsen holder altsaa. Den rammer KUN korte sider, og det er praecis
 * derfor den kan have staaet laenge uden at blive fanget.
 *
 * `rootMargin: -8px` var taenkt som hysterese, og det ER det - men 8 px er
 * langt mindre end de 70, bjaelken giver tilbage. Justeringen springer let
 * hen over dem.
 *
 * ── Kuren: to taerskler og et gulv ────────────────────────────────────────
 *
 * Afstanden mellem taersklerne skal vaere STOERRE end det, bjaelken krymper -
 * ellers kan justeringen naa ned under den nedre, og loekken er der igen.
 * 120 - 8 = 112 > 70.
 *
 * Og `RULLET_PLADS`: uden det ville bjaelken aldrig folde sig paa en kort
 * side, fordi man ikke KAN naa 120 px. Doda-sessionen faldt selv i den -
 * maalingen sagde »0 skift, ingen flimmer«, hvilket saa ud som en sejr, men
 * fejlen var fjernet ved at fjerne funktionen. Gulvet siger i stedet: fold
 * kun sammen, hvis der er rigeligt at rulle i.
 *
 * ── Hvorfor en scroll-lytter nu, naar v23 valgte den fra ──────────────────
 *
 * v23 skrev: »hvem ruller?« er en faelde, og en programmatisk rulning giver
 * NUL scroll-haendelser. Begge dele staar ved magt - jeg har maalt dem igen i
 * dag. Men de rammer PROEVEN, ikke brugeren: med et rigtigt hjul-scroll kom
 * der baade scroll-haendelser og observer-fyringer i den samme rude. Og »hvem
 * ruller« har vi siden faaet et svar paa i `heltOppe()`, som `rulletNed()`
 * genbruger.
 *
 * En `IntersectionObserver` paa en vagtpost kan kun ÉT skifte, og det er dét,
 * der ikke raekker: to taerskler kraever to tal at sammenligne med.
 *
 * Selve beslutningen ligger derfor i `skalVaereRullet()` - en REN funktion.
 * Hverken observeren eller lytteren kan drives programmatisk i et testmiljoe,
 * saa regnestykket er det eneste sted, fejlen kan fanges uden en finger paa
 * et hjul.
 */
const RULLET_TIL = 120;      // folder sammen her
const RULLET_FRA = 8;        // folder foerst ud igen her
const RULLET_PLADS = 200;    // og kun hvis der er saa meget at rulle i

/**
 * Hvor langt er der rullet? Max af de tre, der kan vaere rulleboksen.
 *
 * `window.scrollY` er ALTID 0, naar body er rulleboksen - og det er den under
 * 900 px, fordi `overflow-x: hidden` faar den anden akse til at blive `auto`.
 * Den fejl har kostet tre gange (traek-ned, op-til-toppen, og her).
 */
function rulletNed() {
  return Math.max(window.scrollY || 0,
    document.body.scrollTop || 0,
    document.documentElement.scrollTop || 0);
}

/**
 * Den boks, der FAKTISK ruller: dokumentet, eller body under 900 px.
 *
 * `document.scrollingElement` alene er den forkerte probe - under 900 px
 * peger den paa `documentElement`, som IKKE ruller (scrollHeight =
 * clientHeight), mens body gør (RUNE-ERFARINGER §4).
 */
function rulleBoks() {
  const d = document.scrollingElement || document.documentElement;
  return d.scrollHeight > d.clientHeight ? d : document.body;
}

/**
 * Rul til en vilkaarlig y.
 *
 * Til NUL kan man bare saette alle tre (`tilToppen()`), men ikke til 700:
 * saa ruller den forkerte boks med. Derfor peges der paa ÉN. Ruller
 * dokumentet, er det `window.scrollTo` som hidtil - desktop er uaendret.
 */
function rulTil(y) {
  const boks = rulleBoks();
  if (boks === document.body) boks.scrollTop = y;
  else window.scrollTo(0, y);
}

/** Hvor meget er der overhovedet at rulle i? */
function rullePlads() {
  return Math.max(document.body.scrollHeight, document.documentElement.scrollHeight)
    - window.innerHeight;
}

/**
 * Skal bjaelken vaere foldet sammen?
 *
 * @param {boolean} rullet  staar den foldet lige nu?
 * @param {number} y        hvor langt der er rullet
 * @param {number} plads    hvor meget der er at rulle i
 */
function skalVaereRullet(rullet, y, plads) {
  if (!rullet) return y > RULLET_TIL && plads > RULLET_PLADS;
  return y >= RULLET_FRA;
}

/*
 * Til bunden / til toppen - ÉN knap, der vender efter hvor man staar
 * (Andreas, 2026-09-23).
 *
 * I den oeverste halvdel peger den NED, i den nederste OP. To knapper ville
 * altid have én, der pegede den vej, man ikke skulle - og paa en telefon er
 * der ikke plads til to i hjoernet.
 *
 * Den vises kun, naar der er mere end en skaermhoejde at rulle i. En knap
 * paa en side, man kan se hele, er en knap uden noget at goere.
 *
 * Rulningen gaar gennem `rulleBoks()`: under 900 px er det BODY, der ruller,
 * og `window.scrollTo` goer ingenting dér (se `tilToppen`).
 */
function rulleKnapRetning() {
  const plads = rullePlads();
  if (plads < window.innerHeight) return null;
  return rulletNed() < plads / 2 ? 'ned' : 'op';
}

function opdaterRulleKnap() {
  const knap = document.getElementById('rulleKnap');
  if (!knap) return;
  const retning = rulleKnapRetning();
  knap.hidden = !retning;
  if (!retning) return;
  const op = retning === 'op';
  knap.classList.toggle('op', op);
  const tekst = op ? 'Go to the top' : 'Go to the bottom';
  knap.title = tekst;
  knap.setAttribute('aria-label', tekst);
}

function rulMedKnap() {
  const retning = rulleKnapRetning();
  if (!retning) return;
  const y = retning === 'op' ? 0 : rullePlads() + 1;
  const boks = rulleBoks();
  const maal = boks === document.body ? boks : window;
  const fra = rulletNed();
  const roligt = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  maal.scrollTo({ top: y, behavior: roligt ? 'auto' : 'smooth' });
  /*
   * Den bloede rulning er et oenske, ikke et loefte.
   *
   * Maalt paa 375 px, hvor BODY er rulleboksen: `body.scrollTo({ behavior:
   * 'smooth' })` flyttede sig ikke en pixel, mens det samme kald uden
   * `smooth` virkede med det samme. Har vi ikke rokket os efter et kort
   * oejeblik, hoppes der direkte - en knap, der nogle gange ikke goer noget,
   * er vaerre end en, der ikke glider.
   */
  setTimeout(() => {
    if (Math.abs(rulletNed() - fra) < 2) rulTil(y);
    opdaterRulleKnap();
  }, 350);
}

function registrerRullevagt() {
  let rullet = document.body.classList.contains('rullet');
  const tjek = () => {
    opdaterRulleKnap();
    const nu = skalVaereRullet(rullet, rulletNed(), rullePlads());
    if (nu === rullet) return;
    rullet = nu;
    document.body.classList.toggle('rullet', nu);
  };
  // Begge mulige rullebokse. Hvilken der er den rigtige, afhaenger af
  // skaermbredden, og det maa den her ikke skulle vide.
  window.addEventListener('scroll', tjek, { passive: true });
  document.body.addEventListener('scroll', tjek, { passive: true });
  /*
   * Ogsaa ved `resize`: `rullePlads()` afhaenger af skaermhoejden. Drejer man
   * en telefon, kan en side, der havde rigeligt at rulle i, pludselig ikke
   * have det - og saa skal bjaelken ud igen, uden at nogen har rullet.
   */
  window.addEventListener('resize', tjek, { passive: true });
  tjek();
}

/**
 * Henter den nye app.
 *
 * Cachen ryddes FOER genindlaesningen - baade fra siden og gennem service
 * workeren. Uden det serverer workeren bare den samme gamle `app.js` igen, og
 * knappen ville se ud, som om den ikke gjorde noget (RUNE-ERFARINGER §5).
 */
async function hentNyVersion() {
  try {
    if (navigator.serviceWorker && navigator.serviceWorker.controller) {
      navigator.serviceWorker.controller.postMessage('ryd');
    }
    if (window.caches) await Promise.all((await caches.keys()).map((n) => caches.delete(n)));
    // Workeren selv skal ogsaa afloeses - ellers styrer den gamle stadig.
    if (navigator.serviceWorker) {
      for (const r of await navigator.serviceWorker.getRegistrations()) await r.update();
    }
  } catch { /* uden cache-api er der ikke noget at rydde */ }
  location.reload();
}

/* ------------------------------------------------------ offline (F14) */

/*
 * Service workeren registreres, saa noterne kan LAESES uden net.
 *
 * `./sw.js` uden en `?v=` med vilje: browseren sammenligner selve FILEN byte
 * for byte og opdaterer workeren, naar den er aendret. Et versionsnummer i
 * adressen ville lave en ny worker pr. udgivelse i stedet for at afloese den
 * gamle - og saa ville to workere slaas om den samme cache.
 *
 * Fejler registreringen, sker der ingenting. Offline er en TILGIFT; appen
 * skal virke praecis som foer uden den.
 */
function registrerOffline() {
  if (!('serviceWorker' in navigator)) return;
  // Kun over https (eller localhost). Panelet naas paa ren http, hvor en
  // service worker slet ikke findes - og en fejl i konsollen dér ville se ud
  // som om noget var i stykker.
  if (location.protocol !== 'https:' && location.hostname !== 'localhost'
      && location.hostname !== '127.0.0.1') return;
  navigator.serviceWorker.register('./sw.js').catch(() => { /* en tilgift */ });
}

/** Alt cachet indhold vaek. Kaldes ved log ud. */
function ryddOffline() {
  try {
    if (navigator.serviceWorker && navigator.serviceWorker.controller) {
      navigator.serviceWorker.controller.postMessage('ryd');
    }
    if (window.caches) caches.keys().then((n) => n.forEach((x) => caches.delete(x)));
  } catch { /* ingen cache at rydde */ }
}

/**
 * Baandet, der siger det HOEJT.
 *
 * En app, der viser gamle tal uden at sige det, er vaerre end en, der siger
 * »her er intet«: man traeffer beslutninger paa noget, man tror er nyt. Derfor
 * saetter service workeren `X-Sagu-Offline` paa et svar fra cachen, og
 * `api()` taender baandet.
 */
function saetOffline(gammelt) {
  const nu = !!gammelt;
  if (state.offline === nu) return;
  const varOffline = state.offline;
  state.offline = nu;
  // Kommer vi tilbage, saa send det, der venter - uden at vente paa
  // browserens `online`-haendelse, som maaske aldrig kommer.
  if (varOffline && !nu && typeof synkKoe === 'function') synkKoe();
  // Baandets TEKST skrives ét sted (`visKoeBaand`), fordi den skal kunne sige
  // baade »offline« og »der venter tre rettelser« - og de to er den samme
  // besked set fra hver sin side.
  visKoeBaand();
}

window.addEventListener('online', () => {
  saetOffline(false);
  // Send det, der venter, FOER vi henter: ellers henter vi den gamle udgave
  // ned oven i den rettelse, der stod i koen (F15).
  synkKoe().then(() => {
    if (state.user) return hentState().then(() => tegnSide());
    return null;
  }).catch(() => {});
});
window.addEventListener('offline', () => saetOffline(true));

/* --------------------------------------------------------------- start */

/**
 * Adressen at vende tilbage til, naar man er logget ind.
 *
 * Serveren sender `?next=/oauth/authorize?...` hertil, naar en connector beder
 * om samtykke og der ingen session er. **KUN den ene sti accepteres** - alt
 * andet ville vaere en aaben viderestilling, og en connector-godkendelse er
 * praecis det sted, hvor man ikke skal kunne lokkes videre.
 */
function oauthNaeste() {
  try {
    const n = new URLSearchParams(location.search).get('next') || '';
    return n.startsWith('/oauth/authorize?') ? n : null;
  } catch { return null; }
}

/** Kaldes efter login. Returnerer true, hvis siden er paa vej et andet sted hen. */
function fortsaetTilConnector() {
  const n = oauthNaeste();
  if (!n) return false;
  location.replace(n);
  return true;
}

(async function start() {
  /*
   * FOER alt andet, og synkront: scriptet ligger sidst i `<body>`, saa
   * klassen naar at staa der, foer der tegnes noget. Saettes den foerst efter
   * `await api(...)`, naar sidebaren at blive vist og forsvinde igen.
   */
  if (soloVindue()) document.body.classList.add('solo');
  anvendTema(nuvaerendeTema());
  registrerOffline();
  try {
    state.config = await api('GET', '/api/public-config');
    document.title = state.config.appName || 'Sagu';
    const me = await api('GET', '/api/me');
    state.user = me.user;
    state.flereBrugere = !!me.flereBrugere;
    // Var jeg allerede logget ind, da connectoren sendte mig herhen, skal jeg
    // slet ikke se appen - kun samtykkesiden.
    if (state.user && fortsaetTilConnector()) return;
    if (state.user) await hentState();
    // Favoritter og spor hentes ÉN gang her - ikke ved hver optegning.
    if (state.user) await hentGenveje();
    /*
     * Koen laeses FOER foerste optegning, saa baandet kan sige det med det
     * samme - og sendes bagefter. Browseren kan vaere lukket, mens den var
     * offline, saa `online`-haendelsen kommer aldrig (F15).
     */
    if (state.user) { laesKoe(); }
  } catch (ex) {
    document.getElementById('root').innerHTML =
      `<div class="gate"><div class="card"><div class="brand">${icon('logo', 26)} Sagu</div>
       <p class="lead" style="text-align:center">Could not reach the server.<br>${esc(ex.message)}</p></div></div>`;
    return;
  }
  render();
  visKoeBaand();
  if (state.user && navigator.onLine) synkKoe(true);
  aabnFraAdressen();
  // Feltet skal have fokus ved opstart - man aabner et arkiv for at finde
  // noget. Ikke paa mobil: dér ville tastaturet daekke halve skaermen. Og
  // uden listen: den daekkede hele forsiden (se fokusVedOpstart).
  if (state.user && state.view === 'search' && !smalSkaerm()) fokusVedOpstart();
})();

/**
 * `#note-<id>` i adressen aabner den note.
 *
 * Saa kan et soegeresultat deles som et link, og en genindlaesning lander
 * samme sted i stedet for paa forsiden.
 *
 * `#notebook-<id>` (v98) viser notesbogen: foldet ud og fremhaevet i
 * sidebaren - Sagu har ingen side for en bog (se `visBogITraeet`). Det er den
 * interne adresse, et kortlink fra qlk peger paa, naar bogen ikke er udgivet.
 */
function aabnFraAdressen() {
  if (!state.user) return;
  const h = String(location.hash || '');
  const m = h.match(/^#note-([a-f0-9]{32})$/);
  // I en NY fane: et link udefra maa ikke skifte en fane ud (F35).
  if (m) { aabnNoteFraAdresseIFane(m[1]); return; }
  const b = h.match(/^#notebook-([a-f0-9]{32})$/);
  if (b && (state.notebooks || []).some((x) => x.id === b[1])) {
    // Adressen ryddes bagefter: den er en indgang, ikke en tilstand, og en
    // opfriskning skal ikke folde bogen ud igen og igen.
    try { history.replaceState(null, '', `${location.pathname}${location.search}`); } catch { /* ligegyldigt */ }
    visBogITraeet(b[1]);
  }
}

window.addEventListener('hashchange', aabnFraAdressen);

/**
 * Er DET HER vindue en note, der er poppet ud i sit eget vindue? (F29)
 *
 * »Kan du lave en knap saa man kan poppe en note ud i sit eget vindue, saa
 * den er til at have ved siden af?« (Andreas, 2026-09-05).
 *
 * Flaget staar i `?solo=1` og ikke i fragmentet, af to grunde. Fragmentet er
 * NOTENS adresse (`#note-<id>`), og de to ting hoerer ikke sammen: vinduet
 * bliver ved med at vaere et sidevindue, ogsaa naar man foelger et link til
 * en anden note. Og `saetAdresse()` skriver `pathname + search + hash`, saa
 * en query overlever hver eneste adresseskrivning uden en linje ekstra.
 *
 * Service workeren gemmer skallen under './', naar `pathname` er '/' - og
 * det er den ogsaa her, for `?solo=1` ligger i `search`. Sidevinduet virker
 * derfor uden net paa noejagtig samme vilkaar som appen selv.
 */
function soloVindue() {
  try { return new URLSearchParams(location.search).get('solo') === '1'; }
  catch { return false; }
}

/**
 * Vinduets titel.
 *
 * I et almindeligt vindue er den appens navn. I et sidevindue er den NOTENS
 * navn - og det er ikke pynt: har man tre noter poppet ud, staar de i
 * operativsystemets vinduesliste og paa proceslinjen med hver sin titel, og
 * hedder de alle sammen »Sagu«, kan man ikke vaelge imellem dem. En funktion,
 * hvis formaal er at have noter ved siden af hinanden, skal kunne navngive
 * dem.
 */
function vinduestitel() {
  const app = state.config.appName || 'Sagu';
  const n = (typeof editor === 'object' && editor.note) ? String(editor.note.title || '').trim() : '';
  document.title = (soloVindue() && n) ? `${n} - ${app}` : app;
}

/**
 * Skriver adressen, saa den passer til det, man ser.
 *
 * »Er det muligt at lave at naar man laver en refresh paa en note at den saa
 * bliver paa noten i stedet for at hoppe til forsiden?« (Andreas,
 * 2026-09-01).
 *
 * Mekanikken til at LAESE `#note-<id>` har vaeret der siden F13, og
 * kommentaren ovenfor lovede endda, at »en genindlaesning lander samme sted«.
 * Den gjorde den bare aldrig: ingen skrev adressen, naar man aabnede en note
 * ved at KLIKKE. Adressen blev kun sat, hvis man kom udefra med et link.
 *
 * ── `replaceState` og ikke `location.hash = …` ────────────────────────────
 *
 * At saette `location.hash` fyrer `hashchange`, som kalder
 * `aabnFraAdressen()`, som kalder `aabnNote()` igen. Vagten mod »samme note«
 * fanger det som regel - men netop som regel: mens noten stadig HENTES, er
 * `editor.note` den forrige, og saa slipper kaldet igennem. En adresselinje
 * maa ikke kunne saette en hentning i gang.
 *
 * ── `replaceState` og ikke `pushState` ────────────────────────────────────
 *
 * `pushState` ville lade browserens tilbage-knap gaa gennem de noter, man har
 * kigget paa. Det lyder bedre end det er: en note aabnes ad mindst seks veje,
 * og flere af dem sker uden at man taenker paa det som en navigation. Her er
 * kun bedt om, at en OPFRISKNING lander samme sted - og det er `replaceState`
 * praecis.
 */
function saetAdresse(noteId) {
  const oensket = noteId ? `#note-${noteId}` : '';
  // Ingen skrivning, hvis den allerede staar rigtigt: en tom `replaceState`
  // pr. optegning er stoej i browserens historik-log.
  const nu = String(location.hash || '');
  if (nu === oensket) return;
  try {
    /*
     * `location.pathname + location.search` skal MED.
     *
     * Uden dem kaster Safari paa en `file:`- eller sandkasse-oprindelse, og
     * en tom streng ville i oevrigt rydde stien. Det er kun fragmentet, der
     * skal skiftes.
     */
    history.replaceState(null, '', `${location.pathname}${location.search}${oensket}`);
  } catch { /* uden history-api staar adressen bare stille */ }
}

/* ---- p2_pages.js ---- */
'use strict';
/* Sagu - siderne.
 *
 * Note-siden selv bor i p4_editor.js; her er listerne, soegningen,
 * papirkurven og indstillingerne.
 *
 * En skaerm, der endnu ikke er bygget, siger det AERLIGT med sit fasenummer
 * frem for at staa tom - en tom side ligner en fejl, ikke en plan. */

/** Kaldes ét sted, saa sideoversigten aldrig kan glemmes i en af grenene. */
async function tegnSide() {
  await tegnSideIndhold();
  byggToc();
  // En ny side har en ny hoejde - knappen skal ikke vente paa, at man ruller.
  opdaterRulleKnap();
  // Titlen hoerer til her af samme grund som sideoversigten: ét sted, saa den
  // ikke kan glemmes i en af de mange grene, der aabner en note (F29).
  vinduestitel();
}

/*
 * Spaltens bredde er den SAMME overalt (se style.css).
 *
 * Her stod `BREDE_SIDER` - en liste over de skaerme, der maatte vaere brede.
 * Den er vaek, fordi den var selve problemet: indholdet skiftede bredde fra
 * skaerm til skaerm, mens soegefeltet stod stille.
 *
 * Tilbage staar ét flag: en NOTE er prosa, og dens tekst holder sig i
 * laesebredden inde i den faelles spalte.
 */
async function tegnSideIndhold() {
  const host = document.getElementById('pageHost');
  if (!host) return;
  host.classList.toggle('note', state.view === 'note');
  // Soegefeltets »In <bog>«-knap foelger den note, man staar i.
  if (typeof opfriskSoegeBog === 'function') opfriskSoegeBog();
  const v = viewById(state.view);
  /*
   * »All Notes« skriver sin egen undertekst.
   *
   * `BESKRIVELSER` siger »newest first«, og det er sandt lige indtil man
   * sorterer paa en overskrift. En undertekst, der bliver staaende og lyve,
   * er vaerre end ingen undertekst - saa hellere lade siden sige, hvad den
   * FAKTISK viser.
   */
  const beskrivelse = state.view === 'notes' ? noteListeUndertekst()
    : state.view === 'trash' ? trashUndertekst() : (BESKRIVELSER[v.id] || '');
  const hoved = `<h1>${esc(v.label)}</h1><p class="lead">${esc(beskrivelse)}</p>`;

  try {
    if (state.view === 'note') {
      // Noten har sin egen overskrift (titelfeltet) - ingen h1 ovenover.
      host.innerHTML = sideNote();
      bindNoteSide();
      return;
    }
    if (state.view === 'settings') { host.innerHTML = hoved + await sideSettings(); bindSettings(); return; }
    // Soegesiden har sin EGEN overskrift; den generiske ville staa oven i den.
    if (state.view === 'search') { host.innerHTML = sideSoeg(); bindSoeg(); return; }
    if (state.view === 'trash') { host.innerHTML = hoved + await sideTrash(); bindTrash(); return; }
    if (state.view === 'shared') {
      host.innerHTML = hoved + await sideDelt();
      bindDelt();
      return;
    }
    if (state.view === 'tags') { host.innerHTML = hoved + sideTags(); bindTags(); return; }
    if (state.view === 'comments') {
      host.innerHTML = hoved + await sideKommentarer();
      bindKommentarSide();
      return;
    }
    if (state.view === 'import') { host.innerHTML = hoved + sideImport(); bindImport(); return; }
    if (state.view === 'api') { host.innerHTML = hoved + sideApi(); return; }
    host.innerHTML = hoved + await sideNoter({});
    bindNoteliste();
  } catch (ex) {
    host.innerHTML = `${hoved}<div class="card"><p class="lead">${esc(ex.message)}</p></div>`;
  }
}

/**
 * En skaerm, der endnu ikke er bygget, skal sige HVAD den bliver og HVORNAAR.
 *
 * En hjaelpetekst er en kravspecifikation (RUNE-ERFARINGER, doda v9/v38): den
 * maa ikke love noget, koden ikke kan. Derfor staar fasenummeret der - saa
 * ingen tror, de bruger appen forkert.
 */
function sideKommer(hvad, fase) {
  return `<div class="card empty">
    <h2>${esc(hvad)}</h2>
    <p class="meta saetning">Not built yet — this arrives in ${esc(fase)}.
    Nothing is hidden here; the screen simply does not exist yet.</p>
  </div>`;
}

/* ------------------------------------------------------------- noter */

/* ------------------------------------------------------------- sortering
 *
 * »Kan du gøre så man kan sortere på overskrifterne under All Notes«
 * (Andreas, 2026-08-22).
 *
 * ── Den sker HER, ikke på serveren ────────────────────────────────────────
 *
 * Listen er allerede hentet og ligger i `state.notes`. En omsortering er en
 * måde at se på det samme på — ikke en ny forespørgsel — og et kald pr. klik
 * på en overskrift ville koste en rundtur gennem tunnelen for at bytte om på
 * noget, browseren allerede har.
 *
 * ── Valget holder sessionen ud, men gemmes ikke ───────────────────────────
 *
 * Det ligger i `state`, så det overlever, at man går ind i en note og tilbage
 * igen. Det bliver IKKE gemt: standarden er »nyeste først«, og det er dét,
 * siden lover i sin egen undertekst. En sortering, der overlever en
 * genindlæsning uden at stå nogen steder, er en indstilling, man ikke ved man
 * har.
 *
 * Underteksten skifter med valget, så den aldrig kommer til at love noget
 * andet end det, listen viser.
 */
const SORTERINGER = {
  titel: {
    navn: 'Title',
    // `localeCompare` med dansk: æ, ø og å hører sidst, ikke midt i alfabetet.
    sammenlign: (a, b) => String(a.title || '').localeCompare(String(b.title || ''), 'da',
      { sensitivity: 'base', numeric: true }),
    stigendeFoerst: true,
    tekst: (ned) => (ned ? 'by title, Z first.' : 'by title, A first.'),
  },
  maerker: {
    navn: 'Tags',
    /*
     * Sorteret paa det FOERSTE maerke. En note uden maerker ligger sidst,
     * uanset retning: »ingen maerker« er ikke en vaerdi, der hoerer i den ene
     * eller den anden ende - det er fravaeret af en, og det skal ikke skubbe
     * det, man leder efter, ned i bunden, naar man vender listen.
     */
    sammenlign: (a, b) => {
      const x = (a.tags || [])[0] || '';
      const y = (b.tags || [])[0] || '';
      if (!x && !y) return 0;
      if (!x) return 1;
      if (!y) return -1;
      return x.localeCompare(y, 'da', { sensitivity: 'base' });
    },
    tomSidst: true,
    stigendeFoerst: true,
    tekst: (ned) => (ned ? 'by tag, Z first — untagged last.' : 'by tag, A first — untagged last.'),
  },
  aendret: {
    navn: 'Updated',
    sammenlign: (a, b) => (a.updatedAt || 0) - (b.updatedAt || 0),
    stigendeFoerst: false,
    tekst: (ned) => (ned ? 'newest first.' : 'oldest first.'),
  },
};

const sortering = { felt: 'aendret', ned: true };

/*
 * Papirkurven har sin EGEN sortering.
 *
 * »Lav det muligt at sortere på slette dato under trash« (Andreas,
 * 2026-09-15). Den deler maskineriet med All Notes, men ikke valget: der er
 * ingen »Updated« i papirkurven, og at sortere den paa titel skal ikke vende
 * ens egen noteliste om. Standarden er den senest slettede oeverst - den, man
 * fortryder, er naesten altid den, man lige har slettet.
 */
const TRASH_SORTERINGER = {
  titel: SORTERINGER.titel,
  slettet: {
    navn: 'Deleted',
    sammenlign: (a, b) => (a.deletedAt || 0) - (b.deletedAt || 0),
    stigendeFoerst: false,
    tekst: (ned) => (ned ? 'most recently deleted first.' : 'oldest deletions first.'),
  },
};

const trashSortering = { felt: 'slettet', ned: true };

/** Hvilke overskrifter en liste har, og hvad der er valgt i den. */
const SORTERLISTER = {
  noter: { sorteringer: SORTERINGER, valg: sortering },
  trash: { sorteringer: TRASH_SORTERINGER, valg: trashSortering },
};

function sorterNoter(liste, hvilken = 'noter') {
  const { sorteringer, valg } = SORTERLISTER[hvilken];
  const s = sorteringer[valg.felt];
  if (!s) return liste;
  const ud = liste.slice().sort((a, b) => {
    const r = s.sammenlign(a, b);
    if (r !== 0) return valg.ned ? -r : r;
    // Uafgjort brydes ALTID paa samme maade, ellers hopper raekker rundt
    // mellem to optegninger af den samme liste.
    return String(a.id).localeCompare(String(b.id));
  });
  if (!s.tomSidst) return ud;
  // Notene UDEN vaerdi laegges bagest, uanset retning - se forklaringen ovenfor.
  const med = ud.filter((n) => (n.tags || []).length);
  const uden = ud.filter((n) => !(n.tags || []).length);
  return med.concat(uden);
}

/** Overskriften som en knap, med pilen der viser hvad der sker. */
function sorterTh(felt, ekstra, hvilken = 'noter') {
  const { sorteringer, valg } = SORTERLISTER[hvilken];
  const s = sorteringer[felt];
  const paa = valg.felt === felt;
  const pil = paa ? (valg.ned ? '↓' : '↑') : '';
  return `<th${ekstra || ''}><button class="sorterknap${paa ? ' paa' : ''}" data-sorter="${felt}"
    data-sorterliste="${hvilken}" aria-label="Sort by ${esc(s.navn)}">${esc(s.navn)}<span class="sorterpil">${pil}</span></button></th>`;
}

/** Underteksten skal sige, hvad listen FAKTISK viser. */
function noteListeUndertekst() {
  const s = SORTERINGER[sortering.felt];
  return `Everything you have written, ${s.tekst(sortering.ned)}`;
}

function trashUndertekst() {
  const s = TRASH_SORTERINGER[trashSortering.felt];
  return `Deleted notes, ${s.tekst(trashSortering.ned)} They are removed for good after 30 days.`;
}

/*
 * Et klik paa en overskrift. Samme overskrift igen vender listen. En NY
 * overskrift begynder med den retning, folk mener med netop den: titler fra
 * A, datoer fra nyeste. Alt andet foeles som om knappen gjorde noget
 * tilfaeldigt.
 */
function bindSorter() {
  document.querySelectorAll('[data-sorter]').forEach((el) => {
    el.addEventListener('click', () => {
      const { sorteringer, valg } = SORTERLISTER[el.dataset.sorterliste || 'noter'];
      const felt = el.dataset.sorter;
      if (valg.felt === felt) valg.ned = !valg.ned;
      else { valg.felt = felt; valg.ned = !sorteringer[felt].stigendeFoerst; }
      tegnSide();
    });
  });
}

async function sideNoter(opt) {
  // Hele arkivet: listen sorteres her, og et loft ville klippe tilfaeldige
  // noter bort (se `alle` i hentNoter).
  const q = opt.trash ? '?trash=1' : '?all=1&sort=updated';
  const d = await api('GET', `/api/v1/notes${q}`);
  state.notes = d.notes;

  if (!d.notes.length) {
    return `<div class="card empty">
      <h2>${opt.trash ? 'The trash is empty' : 'No notes yet'}</h2>
      <p class="meta saetning">${opt.trash
    ? 'Deleted notes land here and are removed for good after 30 days.'
    : 'Notebooks and pages live in the sidebar. The Notion import arrives in F5.'}</p>
      ${opt.trash ? '' : '<div class="btnrow" style="justify-content:center;margin-top:16px">'
      + `<button class="btn primary" id="nyNote">${icon('plus', 16)} New note</button></div>`}
    </div>`;
  }

  return `${opt.trash ? '' : `<div class="btnrow" style="margin-bottom:16px">
      <button class="btn primary" id="nyNote">${icon('plus', 16)} New note</button>
    </div>`}
    <div class="card"><div class="tablewrap"><table class="data notetabel">
      <thead><tr>${sorterTh('titel')}${sorterTh('maerker')}${sorterTh('aendret', ' class="num"')}<th></th></tr></thead>
      <tbody>${sorterNoter(d.notes).map((n) => `<tr>
        <td><button class="linkknap" data-aabn="${esc(n.id)}">${esc(n.title || 'Untitled')}</button></td>
        <td><span class="chips">${n.tags.map((t) => `<span class="chip">${esc(t)}</span>`).join('')}</span></td>
        <td class="num">${esc(visTid(n.updatedAt))}</td>
        <td style="text-align:right;white-space:nowrap">
          ${opt.trash ? '' : `<button class="btn ghost" data-slet="${esc(n.id)}">Delete</button>`}</td>
      </tr>`).join('')}</tbody>
    </table></div></div>`;
}

function bindNoteliste() {
  bindSorter();
  const ny = document.getElementById('nyNote');
  if (ny) ny.addEventListener('click', () => opretOgAaben({}));
  document.querySelectorAll('[data-aabn]').forEach((el) => {
    el.addEventListener('click', () => aabnNote(el.dataset.aabn));
  });
  document.querySelectorAll('[data-slet]').forEach((el) => {
    el.addEventListener('click', async () => {
      try {
        await api('DELETE', `/api/v1/notes/${el.dataset.slet}`);
        toast('Moved to trash.');
        await genindlaes();
      } catch (ex) { toast(ex.message); }
    });
  });
}

function visTid(sek) {
  if (!sek) return '';
  const d = new Date(sek * 1000);
  const dage = Math.floor((Date.now() - sek * 1000) / 86400000);
  if (dage === 0) return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  if (dage === 1) return 'yesterday';
  if (dage < 7) return `${dage} days ago`;
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

/* ---------------------------------------------------------- papirkurv */

async function sideTrash() {
  const d = await api('GET', '/api/v1/notes?trash=1');
  state.notes = d.notes;
  if (!d.notes.length) {
    return `<div class="card empty"><h2>The trash is empty</h2>
      <p class="meta saetning">Deleted notes land here and are removed for good after 30 days.</p></div>`;
  }
  return `<div class="card"><div class="tablewrap"><table class="data">
      <thead><tr>${sorterTh('titel', '', 'trash')}${sorterTh('slettet', ' class="num"', 'trash')}<th></th></tr></thead>
      <tbody>${sorterNoter(d.notes, 'trash').map((n) => `<tr>
        <td>${esc(n.title || 'Untitled')}</td>
        <td class="num">${esc(visTid(n.deletedAt || n.updatedAt))}</td>
        <td style="text-align:right;white-space:nowrap">
          <button class="btn ghost" data-gendan="${esc(n.id)}">Restore</button></td>
      </tr>`).join('')}</tbody>
    </table></div></div>
    <p class="meta saetning" style="margin-top:12px">Restoring a page brings back exactly the
    subpages that were deleted with it — not ones you deleted on their own.</p>`;
}

function bindTrash() {
  bindSorter();
  document.querySelectorAll('[data-gendan]').forEach((el) => {
    el.addEventListener('click', async () => {
      try {
        const d = await api('POST', `/api/v1/notes/${el.dataset.gendan}/restore`, {});
        toast(d.restored > 1 ? `Restored with ${d.restored - 1} subpages.` : 'Restored.');
        await genindlaes();
        tegnTrae();
      } catch (ex) { toast(ex.message); }
    });
  });
}

/* ------------------------------------------------------------ soegning */

function sideSoeg() {
  const seneste = (omni.seneste || []).slice(0, ANTAL_SENESTE);
  return `
    <div class="hjem">
      <h1>${esc(state.config.appName || 'Sagu')}</h1>
      <p class="lead">Search titles, headings, body text, tags and properties —
      or start a new note. Press <kbd>/</kbd> from anywhere.</p>
    </div>
    ${seneste.length ? `<h2>Recently changed</h2>
      <div class="card">${seneste.map((n) => `
        <button class="senest" data-aabn="${esc(n.id)}">
          <span>${esc(n.title || 'Untitled')}</span>
          <span class="meta">${esc(visTid(n.updatedAt))}</span></button>`).join('')}</div>` : ''}
    <h2>What the field understands</h2>
    <div class="card">
      <table class="data syntax">
        <tr><td><code>drif</code></td><td>partial words match — <code>drif</code> finds <em>drift</em></td></tr>
        <tr><td><code>gron</code></td><td>ø, æ and å fold — <code>gron</code> finds <em>grøn</em></td></tr>
        <tr><td><code>"two words"</code></td><td>that phrase, in that order</td></tr>
        <tr><td><code>-word</code></td><td>notes without it</td></tr>
        <tr><td><code>tag:drift</code></td><td>only notes with that tag</td></tr>
        <tr><td><code>in:Hjorten</code></td><td>only in that notebook, or under that page</td></tr>
        <tr><td><code>word /Drift</code></td><td>only in that notebook —
          <code>/"two words"</code> for a longer name</td></tr>
        <tr><td><code>updated:&lt;30d</code></td><td>changed within 30 days (also <code>w</code>, <code>m</code>, <code>y</code>)</td></tr>
        <tr><td><code>has:code</code></td><td>also <code>image</code>, <code>link</code>, <code>todo</code>, <code>table</code></td></tr>
        <tr><td><code>* title</code></td><td>create a note with that title</td></tr>
        <tr><td><code>/ name</code></td><td>jump to a notebook</td></tr>
        <tr><td><code># name</code></td><td>filter by a tag</td></tr>
        ${/*
          * De to sidste er ikke tilstande, men markoerer INDE i en titel, man
          * opretter. Tabellen er en kravspecifikation, saa de skal staa her -
          * og de skal staa som det, man faktisk taster, med citaterne paa det
          * navn, der har mellemrum.
          */ ''}
        <tr><td><code>* title /Drift</code></td><td>the new note goes in that notebook —
          <code>/"two words"</code> for a longer name</td></tr>
        <tr><td><code>* title #drift</code></td><td>the new note gets that tag</td></tr>
      </table>
      <p class="meta saetning" style="margin-top:12px">A word inside a word is found too:
      searching <code>inventory</code> finds a note that only says <code>keepInventory</code>.
      The index cannot see it, so the text is read instead — and the results are then
      unranked, which the field says out loud.</p>
    </div>`;
}

function bindSoeg() {
  // Selve feltet bor i topbaren og bindes af skallen. Her er kun listen over
  // de senest aendrede.
  document.querySelectorAll('.senest[data-aabn]').forEach((el) => {
    el.addEventListener('click', () => aabnNote(el.dataset.aabn));
  });
}

/**
 * FTS5's snippet() markerer traefferne med << og >>.
 *
 * Uddraget escapes FOERST og faar derefter sine markoerer byttet til <mark> -
 * samme raekkefoelge som linkify. Indholdet kan komme fra en Notion-import,
 * saa der maa ikke findes en vej fra notens tekst til et tag, vi ikke selv
 * har skrevet.
 */
function uddrag(raa) {
  return esc(raa || '').replace(/&lt;&lt;/g, '<mark>').replace(/&gt;&gt;/g, '</mark>');
}

/* --------------------------------------------------------------- tags */

/*
 * Maerkerne, og hvad der er filet under hvert.
 *
 * Den tomme tilstand SAGDE »Tags arrive in F3« længe efter, F3 var bygget -
 * og der fandtes ingen vej til at saette et maerke nogen steder. En
 * hjaelpetekst, der beskriver noget, appen ikke kan, er den dyreste slags
 * fejl: brugeren tror, han bruger appen forkert (RUNE-ERFARINGER, doda v38).
 * Nu siger den, HVOR man goer det.
 */
function sideTags() {
  const nyt = `<div class="btnrow" style="margin-top:14px">
      <input class="input" id="nytMaerke" placeholder="New tag name" style="max-width:220px"
        autocomplete="off" spellcheck="false">
      <button class="btn" id="opretMaerke">Create tag</button>
    </div>
    <p class="meta saetning" style="margin-top:10px">Three ways in, and they all end up the same
    place: here, <strong>+ tag</strong> under a note's title, or writing <code>#drift</code> in
    the title. A tag stays until you delete it, so you can lay out your structure first.</p>`;

  if (!state.tags.length) {
    return `<div class="card empty"><h2>No tags yet</h2>${nyt}</div>`;
  }
  return `<div class="card">
    <div class="chips">${state.tags.map((t) =>
    `<span class="chip maerke"><button class="chip-navn" data-maerke="${esc(t.name)}"
      >${esc(t.name)}</button><button class="chip-x" data-sletmaerke="${esc(t.id)}"
      data-navn="${esc(t.name)}" aria-label="Delete ${esc(t.name)}" title="Delete this tag">×</button></span>`).join('')}</div>
    <p class="meta saetning" style="margin-top:12px">Click a tag to see what is filed under it.</p>
    ${nyt}
  </div>`;
}

function bindTags() {
  document.querySelectorAll('[data-maerke]').forEach((el) => {
    // Feltet tolker `tag:navn` som et filter (F2), saa der er ÉN vej til det
    // samme resultat - klikket skriver bare linjen for brugeren.
    el.addEventListener('click', () => soegFra(`tag:${el.dataset.maerke}`));
  });

  const felt = document.getElementById('nytMaerke');
  const knap = document.getElementById('opretMaerke');
  const opret = async () => {
    const navn = (felt.value || '').trim().replace(/^#/, '');
    if (!navn) { felt.focus(); return; }
    try {
      await api('POST', '/api/v1/tags', { name: navn });
      state.tags = (await api('GET', '/api/v1/state')).tags || state.tags;
      felt.value = '';
      tegnSide();
    } catch (ex) { toast(ex.message); }
  };
  if (knap) knap.addEventListener('click', opret);
  if (felt) {
    felt.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); opret(); }
    });
  }

  document.querySelectorAll('[data-sletmaerke]').forEach((el) => {
    el.addEventListener('click', async () => {
      // Bekraeftelsen siger, hvad der SKER - ikke bare "er du sikker".
      // Noterne roeres ikke; kun koblingen forsvinder.
      if (!confirm(`Delete the tag "${el.dataset.navn}"? The notes stay — they just lose the tag.`)) return;
      try {
        const d = await api('DELETE', `/api/v1/tags/${el.dataset.sletmaerke}`);
        state.tags = (await api('GET', '/api/v1/state')).tags || state.tags;
        toast(d.notes ? `Tag removed from ${d.notes} note${d.notes === 1 ? '' : 's'}.` : 'Tag deleted.');
        tegnSide();
      } catch (ex) { toast(ex.message); }
    });
  });
}

/* ------------------------------------------------------------- filer */

/**
 * Alle brugerens filer, paa tvaers af noter.
 *
 * Hentes for sig, ikke som en del af indstillingerne: listen kan vaere lang,
 * og resten af siden skal kunne tegnes uden at vente paa den.
 */
async function tegnFilListe() {
  const host = document.getElementById('filListe');
  if (!host) return;
  try {
    const d = await api('GET', '/api/v1/files');
    if (!d.files.length) {
      host.innerHTML = '<p class="meta saetning">No files yet. Drag one onto a note, or paste an image.</p>';
      return;
    }
    /*
     * Listen er FOLDET som udgangspunkt.
     *
     * »Listen er allerede nu meget lang og fylder« (Andreas, 2026-08-21) - med
     * et par hundrede vedhaeftninger er den en mur, man skal forbi for at naa
     * resten af indstillingerne. Pladsmaaleren staar tilbage: den er ét blik,
     * og det er som regel dét, man kom efter.
     *
     * `<details>` frem for vores egen foldning: browseren goer det selv, det
     * virker uden JavaScript, og teksten paa knappen kan sige HVOR mange der
     * er - saa man ved, hvad man folder ud, foer man goer det (samme grund
     * som wikiens navigation).
     */
    host.innerHTML = `<details class="filfold">
      <summary>${d.files.length} file${d.files.length === 1 ? '' : 's'}</summary>
      <div class="tablewrap"><table class="data">
        <thead><tr><th>Name</th><th>Type</th><th class="num">Size</th><th></th></tr></thead>
        <tbody>${d.files.map((f) => `<tr>
          <td><a href="${esc(f.url)}" ${f.inline ? '' : 'download'}>${esc(f.name)}</a></td>
          <td class="meta saetning">${esc(f.inline ? 'image' : f.mime)}</td>
          <td class="num">${esc(visStoerrelse(f.size))}</td>
          <td style="text-align:right;white-space:nowrap"><a class="btn ghost" href="${esc(f.url)}"
            download>Download</a> <button class="btn ghost danger"
            data-filslet2="${esc(f.id)}">Remove</button></td>
        </tr>`).join('')}</tbody>
      </table></div></details>`;
    host.querySelectorAll('[data-filslet2]').forEach((el) => {
      el.addEventListener('click', async () => {
        try {
          await api('DELETE', `/api/v1/files/${el.dataset.filslet2}`);
          toast('Removed.');
          await genindlaes();
        } catch (ex) { toast(ex.message); }
      });
    });
  } catch (ex) {
    host.innerHTML = `<p class="meta saetning">${esc(ex.message)}</p>`;
  }
}

/* ---------------------------------------------------------- settings */

/* ------------------------------------------------ faner i indstillingerne
 *
 * »Jeg vil gerne have lavet sub menuer under indstillinger« (Andreas,
 * 2026-09-02), med verdande som forbillede.
 *
 * Siden var vokset til sytten afsnit i én lang stribe: udseende, konto,
 * passkeys, filer, bogmaerke, udgivelser, om, redigering, versionshistorik,
 * totrin, noegler, forbundne apps, doda, GitHub og to admin-afsnit. Man
 * rullede forbi ti ting for at naa den ellevte.
 *
 * ── ALT tegnes, ét vises ─────────────────────────────────────────────────
 *
 * Fanerne skjuler med `hidden`; de fjerner ikke noget fra dokumentet.
 * `bindSettings()` binder tredive elementer op paa deres id, og tegnede vi
 * kun den aabne fane, ville halvdelen af dem ikke findes - hver eneste
 * binding skulle saa laves om til noget, der koerer igen ved hvert faneskift.
 * Det er den slags omskrivning, der taber en knap undervejs uden at noget
 * fejler.
 *
 * Prisen er, at de skjulte afsnit stadig hentes og tegnes. De er der i
 * forvejen i dag, saa det koster ingenting nyt.
 *
 * ── Valget huskes ────────────────────────────────────────────────────────
 *
 * I `localStorage` og ikke i `state`: det afhaenger af, hvad man sidst var i
 * gang med paa DENNE maskine, ikke af kontoen - samme begrundelse som temaet
 * og den skjulte sidemenu.
 */
const FANER = [
  { id: 'konto', navn: 'Account' },
  { id: 'skrivning', navn: 'Editing' },
  { id: 'filer', navn: 'Files' },
  { id: 'broer', navn: 'Connections' },
  { id: 'noegler', navn: 'Keys' },
  { id: 'server', navn: 'Server', kunAdmin: true },
];

function laesFane() {
  try {
    const g = localStorage.getItem('sagu_fane');
    return FANER.some((f) => f.id === g) ? g : 'konto';
  } catch { return 'konto'; }
}

function gemFane(id) {
  try { localStorage.setItem('sagu_fane', id); } catch { /* privat tilstand */ }
}

/**
 * Hvilken fane staar aaben?
 *
 * Er den gemte fane ikke synlig for den her bruger - »Server« for en, der
 * ikke er administrator - falder den tilbage til den foerste. Ellers ville
 * man aabne indstillingerne og se en tom side.
 */
function aktivFane() {
  const g = laesFane();
  const f = FANER.find((x) => x.id === g);
  if (f && (!f.kunAdmin || state.user.isAdmin)) return g;
  return 'konto';
}

function fanebarHtml() {
  const nu = aktivFane();
  const synlige = FANER.filter((f) => !f.kunAdmin || state.user.isAdmin);
  return `<nav class="faner" role="tablist">${synlige.map((f) => `
    <button class="fane-knap${f.id === nu ? ' paa' : ''}" data-fane-knap="${f.id}"
      role="tab" aria-selected="${f.id === nu ? 'true' : 'false'}">${esc(f.navn)}</button>`).join('')}
  </nav>`;
}

/** Viser én fane og skjuler resten. */
function visFane(id) {
  for (const el of document.querySelectorAll('.fane')) el.hidden = el.dataset.fane !== id;
  for (const k of document.querySelectorAll('[data-fane-knap]')) {
    const paa = k.dataset.faneKnap === id;
    k.classList.toggle('paa', paa);
    k.setAttribute('aria-selected', paa ? 'true' : 'false');
  }
}

function bindFaner() {
  for (const k of document.querySelectorAll('[data-fane-knap]')) {
    k.addEventListener('click', () => {
      gemFane(k.dataset.faneKnap);
      visFane(k.dataset.faneKnap);
      // Til toppen: en fane, man skifter til, skal begynde ved sin foerste
      // overskrift - ikke midt i, fordi den forrige var laengere.
      tilToppen();
    });
  }
  visFane(aktivFane());
}

async function sideSettings() {
  const valgt = nuvaerendeTema();
  const knap = (id, tekst) => `<button class="btn${valgt === id ? ' primary' : ''}" data-tema="${id}">${tekst}</button>`;

  let noegler = [];
  let passkeys = [];
  try { noegler = (await api('GET', '/api/v1/keys')).keys; } catch { /* vist som tom */ }
  try { passkeys = (await api('GET', '/api/v1/passkeys')).passkeys; } catch { /* vist som tom */ }

  let adminDel = '';
  if (state.user.isAdmin) {
    let a = null;
    try { a = await api('GET', '/api/v1/admin'); } catch { /* vist som tom */ }
    if (a) {
      /*
       * To afsnit, ikke ét.
       *
       * »Public address« er et valg om, hvad LINKS skrives med - den handler
       * om det, kollegaerne faar at se. »Server« handler om, hvem der maa
       * logge ind. De to laa i samme kort med adressen klemt inde mellem et
       * flueben og en kontoliste, og saa laeses den som en detalje ved
       * kontostyringen (Andreas, 2026-08-21).
       */
      adminDel = `
      <h2>Public address</h2>
      <div class="card">
        <label class="field"><span>The address links are written with</span>
          <input class="input" id="offentligUrl" value="${esc(state.publicUrl || '')}"
            placeholder="${esc(location.origin)}" autocomplete="off" autocapitalize="none"
            autocorrect="off" inputmode="url" spellcheck="false"></label>
        <div class="btnrow" style="margin-top:8px">
          <button class="btn primary" id="offentligGem">Save address</button>
          ${state.publicUrl ? `<button class="btn" id="offentligRyd">Clear it</button>` : ''}
        </div>
        <p class="meta saetning">Sagu can be reached on more than one address. This is the one
        published links are written with, and the one search engines are told is the real one.
        <strong>Clear it</strong> removes the fixed address again, so links use whichever
        address you happen to be on.</p>
      </div>

      <h2>Server</h2>
      <div class="card">
        <label class="switch">
          <input type="checkbox" id="tilladReg" ${a.allowRegistration ? 'checked' : ''}>
          <span>Let anyone create an account on this server</span></label>
        <p class="meta saetning">Off means only you can sign in. Your colleagues do not need accounts —
        a published wiki is read without one.</p>
        <div class="tablewrap" style="margin-top:14px"><table class="data">
          <thead><tr><th>Account</th><th>Role</th><th class="num">Created</th><th></th></tr></thead>
          <tbody>${a.users.map((u) => `<tr><td>${esc(pentBruger(u.username))}</td>
            <td>${u.isAdmin ? 'Administrator' : 'Member'}</td>
            <td class="num">${esc(visTid(u.createdAt))}</td>
            <td style="text-align:right">${u.id === state.user.id
    ? '<span class="meta">that is you</span>'
    : `<button class="btn ghost" data-nulstil="${esc(u.id)}"
        data-navn="${esc(u.username)}">Set a password</button>`}</td>
          </tr>`).join('')}</tbody>
        </table></div>
        <label class="field" style="margin-top:16px"><span>File storage per account</span>
          <div class="btnrow">
            <input class="input" id="kvoteFelt" type="number" min="0.1" step="0.1"
              style="max-width:130px" value="${esc(String(Math.round((a.storageQuota / 1024 / 1024 / 1024) * 10) / 10))}">
            <span class="meta" style="align-self:center">GB</span>
            <button class="btn" id="kvoteGem">Save</button>
          </div></label>
        <p class="meta saetning">The same limit for every account. Sagu cannot make room:
        is the number bigger than the disk, it is a promise the machine cannot keep.
        Lowering it deletes nothing — it only stops new uploads, so it cannot be set below
        what an account already uses${a.storageMest
    ? ` (right now that is ${esc(visStoerrelse(a.storageMest))})` : ''}.</p>

        <p class="meta saetning">Setting a password signs that account out everywhere at once.
        Its <strong>API keys keep working</strong> — a forgotten password is no reason to kill
        someone's phone shortcuts; remove the key itself if that is what you mean.
        Your own password is changed under <strong>Your account</strong>, where the current
        one is asked for.</p>
      </div>`;
    }
  }

  let dodaDel = '';
  try {
    const d = await api('GET', '/api/v1/doda');
    dodaDel = `
  <h2>doda</h2>
  <div class="card">
    <p class="meta saetning">Sagu and doda are two apps, not one. They are tied together with
    <strong>links</strong> — a note can send a task, and the task carries a link back.
    Nothing is synchronised, so neither can quietly overwrite the other.</p>
    ${d.connected ? `<p class="doda-forbundet">Connected to <strong>${esc(d.url)}</strong>${
  d.tasks ? ` · ${d.tasks} task${d.tasks === 1 ? '' : 's'} sent from your notes` : ''}</p>` : ''}
    <label class="field"><span>doda address</span>
      <input class="input" id="dodaUrl" value="${esc(d.url || '')}"
        placeholder="https://doda.example.com" autocomplete="off" spellcheck="false"></label>
    <label class="field" style="margin-top:10px"><span>API key from doda</span>
      <input class="input" id="dodaKey" type="password" autocomplete="off"
        placeholder="${d.connected ? 'Leave empty to keep the saved key' : 'doda_…'}"></label>
    ${d.connected ? `<p class="gemt-noegle">${icon('laas', 14)}
      <span><strong>An API key is saved</strong> on the server. It never leaves it again —
      not even to this page, which is why the field looks empty. Paste a new one only if
      you want to replace it.</span></p>` : ''}
    <div class="btnrow" style="margin-top:10px">
      <button class="btn primary" id="dodaGem">${d.connected ? 'Save and test' : 'Connect'}</button>
      ${d.connected ? '<button class="btn" id="dodaFjern">Disconnect</button>' : ''}
    </div>
    <p class="meta saetning">In doda: Settings → API keys → create a <strong>full</strong> key.
    A <strong>capture</strong> key also works, but then doda cannot tell Sagu what happened
    to a task, so status will not be shown. The key is tested before it is saved, and it never
    leaves this server again.</p>
  </div>`;
  } catch { /* vist som tom */ }

  /*
   * qlk (v98) - kortlinks og QR-koder. Samme kort som doda: adresse, noegle,
   * proev foer gem, og noeglen forlader aldrig serveren.
   */
  let qlkDel = '';
  try {
    const k = await api('GET', '/api/v1/qlk');
    state.qlk = { connected: !!k.connected, shortBase: k.connected ? (k.shortBase || '') : '' };
    qlkDel = `
  <h2>qlk</h2>
  <div class="card">
    <p class="meta saetning">qlk makes short links and QR codes. Connected, a note or notebook
    can get a short link from its <strong>Publish</strong> window — to the published page, or to
    the page inside Sagu if it is not published. Withdraw a page, and its short link leads inside
    Sagu again; publish it again, and the same link and QR code lead to the published page.
    A printed code keeps working.</p>
    ${k.connected ? `<p class="doda-forbundet">Connected to <strong>${esc(k.url)}</strong>${
  k.links ? ` · ${k.links} short link${k.links === 1 ? '' : 's'} made from Sagu` : ''}</p>` : ''}
    <label class="field"><span>qlk address</span>
      <input class="input" id="qlkUrlFelt" value="${esc(k.url || '')}"
        placeholder="https://qlk.example.com" autocomplete="off" spellcheck="false"></label>
    <label class="field" style="margin-top:10px"><span>API key from qlk</span>
      <input class="input" id="qlkKey" type="password" autocomplete="off"
        placeholder="${k.connected ? 'Leave empty to keep the saved key' : 'qlk_…'}"></label>
    ${k.connected ? `<p class="gemt-noegle">${icon('laas', 14)}
      <span><strong>An API key is saved</strong> on the server. It never leaves it again —
      not even to this page, which is why the field looks empty.</span></p>` : ''}
    <div class="btnrow" style="margin-top:10px">
      <button class="btn primary" id="qlkGem">${k.connected ? 'Save and test' : 'Connect'}</button>
      ${k.connected ? '<button class="btn" id="qlkFjern">Disconnect</button>' : ''}
    </div>
    <p class="meta saetning">In qlk: Settings → Tools → API keys → create a <strong>link</strong>
    key (it can make links and read their numbers, but never change or delete one). The key is
    tested before it is saved. A page you save with »Save to Sagu« also has its address cleaned
    of tracking (<code>utm_…</code> and friends) by qlk — if qlk does not answer, it is saved
    as it was.</p>
  </div>`;
  } catch { /* vist som tom */ }

  // AI-assistenten (»Ask«, 2026-10-08) - app/parts/p17_assistent.js.
  const aiDel = await aiDelHtml();

  let ghDel = '';
  try {
    const g = await api('GET', '/api/v1/github/status');
    ghDel = `
  <h2>GitHub</h2>
  <div class="card">
    <p class="meta saetning">Paste a GitHub file address on its own line in a note, and it
    becomes the code — <strong>frozen at the commit it pointed to</strong>, so the note keeps
    explaining the code it was written about. Issue and pull request addresses become a chip
    with the title and whether it is still open.</p>
    ${g.connected ? `<p class="doda-forbundet">Connected as <strong>${esc(g.login || 'GitHub')}</strong></p>` : ''}
    <label class="field"><span>Personal access token</span>
      <input class="input" id="ghToken" type="password" autocomplete="off"
        placeholder="${g.connected ? 'Leave empty to keep the saved token' : 'github_pat_… or ghp_…'}"></label>
    ${g.connected ? `<p class="gemt-noegle">${icon('laas', 14)}
      <span><strong>A token is saved</strong> on the server. It never leaves it again —
      not even to this page, which is why the field looks empty.</span></p>` : ''}
    <div class="btnrow" style="margin-top:10px">
      <button class="btn primary" id="ghGem">${g.connected ? 'Save and test' : 'Connect'}</button>
      ${g.connected ? '<button class="btn" id="ghFjern">Disconnect</button>' : ''}
    </div>
    <p class="meta saetning">Without a token GitHub allows <strong>60 requests an hour</strong>
    and answers <strong>404</strong> for anything private — the same answer as »does not
    exist«, which is why a missing token looks like a missing file. With a token: 5.000 an
    hour, and your private repositories. A token with <em>read-only</em> access to contents
    is enough; it is tested before it is saved, and it never leaves this server again.</p>
  </div>
  ${g.connected ? '<div id="ghSynkHost"></div>' : ''}`;
  } catch { /* vist som tom */ }

  return fanebarHtml() + `
  <section class="fane" data-fane="konto">

  <h2>Appearance</h2>
  <div class="card">
    <div class="btnrow">${knap('auto', 'Follow system')}${knap('light', 'Light')}${knap('dark', 'Dark')}</div>
  </div>


  <h2>Account</h2>
  <div class="card">
    <p class="meta saetning">Signed in as <strong>${esc(pentBruger(state.user.username))}</strong>${state.user.isAdmin ? ' (administrator)' : ''}.</p>
    <form id="kodeordForm" style="margin-top:14px">
      <label class="field"><span>Current password</span>
        <input class="input" type="password" id="kodeNu" autocomplete="current-password"></label>
      <label class="field"><span>New password</span>
        <input class="input" type="password" id="kodeNy" autocomplete="new-password"></label>
      <button class="btn" type="submit">Change password</button>
    </form>
  </div>


  <h2>Passkeys</h2>
  <div class="card">
    ${state.config.passkeys ? '' : `<p class="meta saetning">Passkeys need https.
      On the panel address (plain http) the password is the only way in — and it stays that way,
      so a passkey can never lock you out of your own server.</p>`}
    ${passkeys.length ? `<div class="tablewrap"><table class="data">
      <thead><tr><th>Name</th><th class="num">Added</th><th class="num">Last used</th><th></th></tr></thead>
      <tbody>${passkeys.map((p) => `<tr><td>${esc(p.name)}</td>
        <td class="num">${esc(visTid(p.created_at))}</td>
        <td class="num">${esc(p.last_used_at ? visTid(p.last_used_at) : 'never')}</td>
        <td style="text-align:right"><button class="btn ghost danger" data-pkslet="${esc(p.id)}">Remove</button></td>
      </tr>`).join('')}</tbody></table></div>`
    : '<p class="meta saetning">No passkeys yet.</p>'}
    ${state.config.passkeys ? '<div class="btnrow" style="margin-top:14px">'
      + '<button class="btn" id="pkTilfoej">Add a passkey</button></div>' : ''}
  </div>


  <h2>Two-step verification</h2>
  <div class="card" id="totpKort">
    <p class="meta saetning">Loading…</p>
  </div>


  <h2>About</h2>
  <div class="card">
    <p class="lead" style="margin-top:6px">Sagu version ${esc(String(APP_VERSION))}${
  state.config.version && state.config.version > APP_VERSION
    ? ` — the server has v${esc(String(state.config.version))}` : ''}.</p>
    <p class="meta saetning">${state.config.secureContext
    ? 'Secure connection (https), so passkeys work here.'
    : 'Plain http — passkeys are unavailable on this address. Your password always keeps working.'}
    ${state.publicUrl ? `Links are written with <code>${esc(state.publicUrl)}</code>.` : ''}</p>
    ${state.config.version && state.config.version > APP_VERSION
    ? '<div class="btnrow" style="margin-top:10px"><button class="btn primary" id="omOpdater">Update the app</button></div>'
    : ''}
  </div>
  </section>

  <section class="fane" data-fane="skrivning">

  <h2>Editing</h2>
  <div class="card">
    <label class="switch">
      <input type="checkbox" id="prefKlassisk" ${state.prefs && state.prefs.classicEditor ? 'checked' : ''}>
      <span>Use the classic block editor</span></label>
    <p class="meta saetning">A note is normally <strong>one document</strong>: click anywhere and
    write, use the arrow keys all the way through, and select across paragraphs — or the whole
    note with <strong>⌘A</strong>. Code blocks, tables and GitHub cards open as markdown when you
    click them. Turn this on to go back to the editor that opens one paragraph at a time.</p>
  </div>
  <div class="card">
    <label class="switch">
      <input type="checkbox" id="prefHel" ${state.prefs && state.prefs.editWhole ? 'checked' : ''}>
      <span>Click a line to edit the whole note as markdown</span></label>
    <p class="meta saetning">Normally a click opens just the paragraph you clicked, and it stays
    <strong>rendered while you write in it</strong> — images, bold text and links keep looking
    like themselves, with a small toolbar above. With this on, a click opens the
    <strong>whole</strong> note as raw markdown instead, with the cursor at the line you clicked.
    Better for moving things around, fixing a table, or cutting across paragraphs — but you give
    up the rendered editor while it is on. <strong>Esc</strong> closes either way.</p>
  </div>


  <h2>Version history</h2>
  <div class="card" id="versionKort">
    <p class="meta saetning">Loading…</p>
  </div>
  </section>

  <section class="fane" data-fane="filer">

  <h2>Files</h2>
  <div class="card">
    ${(() => {
    const st = state.storage || {};
    const brugt = st.used || 0;
    const kvote = st.quota || 1;
    const pct = Math.min(100, Math.round((brugt / kvote) * 1000) / 10);
    return `<div class="plads">
        <div class="plads-bar"><div class="plads-fyld${pct > 90 ? ' fuld' : ''}"
          style="width:${Math.max(pct, brugt ? 1 : 0)}%"></div></div>
        <p class="meta saetning">${visStoerrelse(brugt)} of ${visStoerrelse(kvote)} used${
  st.maxFile ? ` · one file can be at most ${visStoerrelse(st.maxFile)}` : ''}.</p>
      </div>`;
  })()}
    <div id="filListe"><p class="meta saetning">Loading…</p></div>
  </div>


  <h2>Published pages</h2>
  <div class="card">
    <p class="meta saetning">Pages your colleagues can read without an account.
    A published page always shows what it says right now — there is nothing to re-publish.</p>
    <div id="udgivListe" style="margin-top:12px"><p class="meta saetning">Loading…</p></div>
  </div>
  </section>

  <section class="fane" data-fane="broer">
  ${dodaDel}

  ${qlkDel}

  ${aiDel}

  ${ghDel}


  <h2>Save to Sagu</h2>
  <div class="card">
    <p class="meta saetning">A bookmark you press on any page — a ticket, an article, a wiki —
    and it lands in Sagu as a note. Select something first and only the selection is saved;
    otherwise the page's main text is.</p>
    <div class="klip-valg">
      <label class="field"><span>Notebook</span>
        <select class="input" id="klipBog">
          <option value="">Not in a notebook</option>
          ${(state.notebooks || []).map((b) => `<option value="${esc(b.name)}">${esc(b.name)}</option>`).join('')}
        </select></label>
      <label class="field"><span>Tag (optional)</span>
        <input class="input" id="klipMaerke" placeholder="clip" autocomplete="off"
          autocapitalize="none" autocorrect="off" spellcheck="false"></label>
    </div>
    <div class="btnrow" style="margin-top:10px">
      <button class="btn primary" id="klipLav">Make the bookmark</button>
    </div>
    <div id="klipUd"></div>
    <p class="meta saetning" style="margin-top:12px">It gets a <strong>capture</strong> key of its
    own — a key that can put something new in and <strong>read nothing at all</strong>. A bookmark
    sits in plain text in your browser and syncs between machines, so it must not be able to pull
    your archive back out. Revoke it under <strong>Access keys</strong> whenever you like.</p>
  </div>
  </section>

  <section class="fane" data-fane="noegler">

  <h2>Access keys</h2>
  <div class="card">
    <p class="meta saetning">For iPhone shortcuts, Siri and anything else that talks to Sagu
    from outside. One key per device or purpose, so you can revoke a single one without
    touching the rest. The value is shown once.</p>
    ${noegler.length ? `<div class="tablewrap"><table class="data">
      <thead><tr><th>Name</th><th>What it may do</th><th class="num">Last used</th><th></th></tr></thead>
      <tbody>${noegler.map((k) => `<tr><td>${esc(k.name)}</td>
        <td>${esc(scopeNavn(k.scope))}</td>
        <td class="num">${esc(k.last_used_at ? visTid(k.last_used_at) : 'never')}</td>
        <td style="text-align:right"><button class="btn ghost danger" data-noegleslet="${esc(k.id)}">Revoke</button></td>
      </tr>`).join('')}</tbody></table></div>` : ''}
    <div class="btnrow" style="margin-top:14px">
      <input class="input" id="noegleNavn" placeholder="What is it for?" style="max-width:220px">
      <select class="input" id="noegleScope" style="max-width:280px">
        ${SCOPES.map((s) => `<option value="${esc(s.id)}">${esc(s.etiket)}</option>`).join('')}
      </select>
      <button class="btn" id="noegleNy">Create key</button>
    </div>
    <p class="meta saetning" id="scopeHvornaar" style="margin-top:8px"></p>
    <div class="btnrow" style="margin-top:12px">
      <button class="btn" id="tilApi">How to use these →</button>
    </div>
    <div class="tablewrap" style="margin-top:12px"><table class="data">
      <tbody>${SCOPES.map((s) => `<tr>
        <th style="white-space:nowrap">${esc(s.etiket)}</th>
        <td class="meta saetning">${s.hvornaar}</td></tr>`).join('')}</tbody></table></div>
  </div>


  <h2>Connected apps</h2>
  <div class="card">
    <p class="meta saetning">Claude and other MCP clients you have allowed. They asked
    through a consent page and got a key of their own — you did not have to paste one.
    Add Sagu in Claude as a custom connector with the address
    <code>${esc(offentligBase())}/mcp</code>.</p>
    <div id="forbListe"><p class="meta saetning">Loading…</p></div>
    <p class="meta saetning">Revoking cuts it off at once: both the key it holds and the
    one it could have renewed with. It never had permission to change your password,
    create keys, or revoke connections — those need this browser.</p>
  </div>
  </section>

  <section class="fane" data-fane="server">
  ${adminDel}
  </section>`;
}

/** Forbundne apps - hentes bagefter, som udgivelseslisten. */
async function forbindelsesListeHtml() {
  let liste = [];
  try { liste = (await api('GET', '/api/v1/connections')).connections; } catch { return ''; }
  if (!liste.length) return '<p class="meta saetning">Nothing is connected yet.</p>';
  return `<div class="tablewrap"><table class="data">
    <thead><tr><th>App</th><th>Scope</th><th class="num">Last used</th><th></th></tr></thead>
    <tbody>${liste.map((c) => `<tr><td>${esc(c.name)}</td><td>${esc(c.scope || '')}</td>
      <td class="num">${esc(c.last_used_at ? visTid(c.last_used_at) : 'never')}</td>
      <td style="text-align:right"><button class="btn ghost danger"
        data-forbslet="${esc(c.id)}">Revoke</button></td>
    </tr>`).join('')}</tbody></table></div>`;
}

function bindForbindelsesListe() {
  document.querySelectorAll('[data-forbslet]').forEach((el) => {
    el.addEventListener('click', async () => {
      if (!confirm('Cut this app off? It will have to ask again.')) return;
      try {
        await api('DELETE', `/api/v1/connections/${encodeURIComponent(el.dataset.forbslet)}`);
        toast('Connection revoked.');
        const host = document.getElementById('forbListe');
        if (host) { host.innerHTML = await forbindelsesListeHtml(); bindForbindelsesListe(); }
      } catch (ex) { toast(ex.message); }
    });
  });
}

/**
 * Den nye noegle - i en rude, man skal lukke selv.
 *
 * `navigator.clipboard` findes kun i et secure context, og panelet naas over
 * ren http. Derfor BAADE en kopiér-knap og en vaerdi, der kan markeres med
 * fingeren: knappen forsvinder, hvis den ikke kan virke, frem for at fejle
 * naar man trykker (RUNE-ERFARINGER, tools v1).
 */
function visNoeglePanel(noegle, scope) {
  const gammel = document.getElementById('noeglePanel');
  if (gammel) gammel.remove();

  const host = document.createElement('div');
  host.className = 'modal';
  host.id = 'noeglePanel';
  host.innerHTML = `<div class="modal-kort">
      <div class="modal-top">
        <h2>Your new key</h2>
        <button class="iconbtn" id="noegleLuk" aria-label="Close">${icon('luk', 16)}</button>
      </div>
      <div class="modal-krop">
        <p class="lead">Copy it now — <strong>it is never shown again.</strong>
        Sagu keeps only a hash of it, so there is no way to look it up later.</p>
        <p class="meta saetning">It may: <strong>${esc(scopeNavn(scope))}</strong>.</p>
        <p class="noegle-vaerdi"><code id="noegleTekst">${esc(noegle)}</code></p>
        <div class="btnrow">
          ${navigator.clipboard ? '<button class="btn primary" id="noegleKopi">Copy</button>' : ''}
          <button class="btn" id="noegleFaerdig">Done</button>
        </div>
        <p class="meta saetning">Lost it? Revoke it in the list and make a new one —
        that is quicker than looking for it.</p>
      </div>
    </div>`;
  document.body.appendChild(host);

  const luk = () => { host.remove(); document.removeEventListener('keydown', paaTast); };
  const paaTast = (e) => { if (e.key === 'Escape') { e.preventDefault(); luk(); } };
  document.addEventListener('keydown', paaTast);
  host.querySelector('#noegleLuk').addEventListener('click', luk);
  host.querySelector('#noegleFaerdig').addEventListener('click', luk);
  /*
   * Et klik ved siden af lukker IKKE.
   *
   * Alle andre ruder i appen lukker paa baggrunden, og det er rigtigt for
   * dem: man kan aabne dem igen. Den her kan man ikke - et fejlklik ville
   * koste noeglen. Reglen boejes netop dér, hvor den ellers ville gøre skade.
   */

  const kopi = host.querySelector('#noegleKopi');
  if (kopi) {
    kopi.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(noegle);
        kopi.textContent = 'Copied';
        toast('Key copied. Paste it where it belongs before you close this.');
      } catch { toast('The browser would not let me copy — select the text instead.'); }
    });
  }
  // Markér hele vaerdien, saa den kan tages med ét greb paa en telefon.
  const tekst = host.querySelector('#noegleTekst');
  if (tekst) {
    tekst.addEventListener('click', () => {
      const r = document.createRange();
      r.selectNodeContents(tekst);
      const s = window.getSelection();
      s.removeAllRanges();
      s.addRange(r);
    });
  }
}

function bindSettings() {
  bindFaner();
  // Listerne hentes bagefter og erstatter kun deres eget element: en side, der
  // venter paa alle sine kald, foeles langsom, og listen er ikke det, man kom
  // efter (RUNE-ERFARINGER, doda v27).
  (async () => {
    const host = document.getElementById('udgivListe');
    if (!host) return;
    host.innerHTML = await udgivelsesListeHtml();
    bindUdgivelsesListe();
  })();

  const ghGem = document.getElementById('ghGem');
  if (ghGem) {
    ghGem.addEventListener('click', async () => {
      const felt = document.getElementById('ghToken');
      ghGem.disabled = true;
      try {
        const d = await api('POST', '/api/v1/github/token', { token: felt.value.trim() });
        toast(d.connected ? `Connected to GitHub as ${d.login}.` : 'Disconnected.');
        tegnSide();
      } catch (ex) { toast(ex.message); ghGem.disabled = false; }
    });
  }

  if (document.getElementById('ghSynkHost')) tegnGhSynk();

  const ghFjern = document.getElementById('ghFjern');
  if (ghFjern) {
    ghFjern.addEventListener('click', async () => {
      // Tom streng = kobl fra. Cachen bliver staaende: den er ikke hemmelig,
      // og et uddrag, man allerede har set, skal ikke forsvinde.
      try {
        await api('POST', '/api/v1/github/token', { token: '' });
        toast('Disconnected from GitHub.');
        tegnSide();
      } catch (ex) { toast(ex.message); }
    });
  }

  (async () => {
    const host = document.getElementById('forbListe');
    if (!host) return;
    host.innerHTML = await forbindelsesListeHtml();
    bindForbindelsesListe();
  })();

  document.querySelectorAll('[data-tema]').forEach((el) => {
    el.addEventListener('click', () => { anvendTema(el.dataset.tema); opdaterTemaKnap(); });
  });

  const form = document.getElementById('kodeordForm');
  if (form) {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await api('POST', '/api/password', {
          current: document.getElementById('kodeNu').value,
          next: document.getElementById('kodeNy').value,
        });
        toast('Password changed. Other sessions were signed out.');
        form.reset();
      } catch (ex) { toast(ex.message); }
    });
  }

  const reg = document.getElementById('tilladReg');
  if (reg) {
    reg.addEventListener('change', async () => {
      try {
        await api('POST', '/api/v1/admin', { allowRegistration: reg.checked });
        toast(reg.checked ? 'Anyone can now sign up.' : 'Sign-up is closed.');
      } catch (ex) { toast(ex.message); reg.checked = !reg.checked; }
    });
  }

  /*
   * Linjen under rullelisten skifter med valget.
   *
   * Tabellen nedenunder siger det hele, men den, der staar med musen paa
   * rullelisten, skal ikke skulle kigge et andet sted hen for at finde ud af,
   * hvad han lige har valgt.
   */
  const scopeValg = document.getElementById('noegleScope');
  const scopeTekst = document.getElementById('scopeHvornaar');
  if (scopeValg && scopeTekst) {
    const vis = () => {
      const s = SCOPES.find((x) => x.id === scopeValg.value);
      scopeTekst.innerHTML = s ? s.hvornaar : '';
    };
    scopeValg.addEventListener('change', vis);
    vis();
  }

  const prefKlassisk = document.getElementById('prefKlassisk');
  if (prefKlassisk) {
    prefKlassisk.addEventListener('change', async () => {
      try {
        const r = await api('POST', '/api/v1/prefs', { classicEditor: prefKlassisk.checked });
        state.prefs = Object.assign({}, state.prefs, { classicEditor: r.classicEditor });
        toast(r.classicEditor ? 'Notes now open one paragraph at a time.' : 'Notes are now one document.');
      } catch (ex) { toast(ex.message); prefKlassisk.checked = !prefKlassisk.checked; }
    });
  }

  const prefHel = document.getElementById('prefHel');
  if (prefHel) {
    prefHel.addEventListener('change', async () => {
      try {
        const r = await api('POST', '/api/v1/prefs', { editWhole: prefHel.checked });
        state.prefs = Object.assign({}, state.prefs, { editWhole: r.editWhole, classicEditor: r.classicEditor });
        toast(r.editWhole ? 'A click now opens the whole note.' : 'A click now opens one paragraph.');
      } catch (ex) { toast(ex.message); prefHel.checked = !prefHel.checked; }
    });
  }

  tegnVersioner();
  tegnTotp();

  const kvoteGem = document.getElementById('kvoteGem');
  if (kvoteGem) {
    kvoteGem.addEventListener('click', async () => {
      const gb = Number(document.getElementById('kvoteFelt').value);
      if (!Number.isFinite(gb) || gb <= 0) { toast('Give it a number of gigabytes.'); return; }
      kvoteGem.disabled = true;
      try {
        await api('POST', '/api/v1/admin', { storageQuota: Math.round(gb * 1024 * 1024 * 1024) });
        toast('Storage limit saved.');
        await genindlaes();
      } catch (ex) { toast(ex.message); }
      kvoteGem.disabled = false;
    });
  }

  const omOpdater = document.getElementById('omOpdater');
  if (omOpdater) omOpdater.addEventListener('click', () => hentNyVersion());

  const klipLav = document.getElementById('klipLav');
  if (klipLav) {
    klipLav.addEventListener('click', async () => {
      const bog = document.getElementById('klipBog').value;
      const maerke = document.getElementById('klipMaerke').value.trim().replace(/^#/, '').replace(/\s+/g, '-');
      klipLav.disabled = true;
      try {
        /*
         * Noeglen laves HER og vises kun én gang - som alle andre noegler.
         *
         * Derfor bygges bogmaerket i samme aandedrag: bagefter findes den raa
         * noegle ikke laengere nogen steder, og en »byg den igen«-knap ville
         * kraeve en ny noegle. Navnet siger hvad den er til, saa den kan
         * genkendes paa noeglelisten, naar den skal trakkes tilbage.
         */
        const navn = `Bookmark${bog ? ` — ${bog}` : ''}`;
        const d = await api('POST', '/api/v1/keys', { name: navn, scope: 'capture' });
        /*
         * Og saa tegnes siden IKKE om.
         *
         * Foerste udgave kaldte `genindlaes()` bagefter, for at den nye
         * noegle kunne dukke op paa noeglelisten. Det slettede bogmaerket
         * igen i samme oejeblik, det var lavet - og noeglen vises kun én
         * gang, saa den var vaek for altid. Det er samme fejl som »jeg kan
         * ikke nå at se Access key når jeg opretter en ny« (Andreas), og
         * den er vaerre her, fordi der ikke engang staar noget at kopiere.
         *
         * Noeglelisten er ajour naeste gang siden tegnes. Bogmaerket bliver
         * staaende, til man selv gaar videre.
         */
        visKlip(byggKlip({ base: offentligBase(), noegle: d.key, notesbog: bog, tag: maerke }), bog, maerke);
      } catch (ex) { toast(ex.message); }
      klipLav.disabled = false;
    });
  }

  document.querySelectorAll('[data-nulstil]').forEach((el) => {
    el.addEventListener('click', () => visNulstilPanel(el.dataset.nulstil, el.dataset.navn));
  });

  const dodaGem = document.getElementById('dodaGem');
  if (dodaGem) {
    dodaGem.addEventListener('click', async () => {
      const url = document.getElementById('dodaUrl').value.trim();
      const key = document.getElementById('dodaKey').value.trim();
      dodaGem.disabled = true;
      dodaGem.textContent = 'Testing…';
      try {
        // Serveren proever forbindelsen FOER den gemmer, og ruller tilbage
        // ved fejl - saa der aldrig ligger et token og LIGNER en virkende
        // forbindelse (RUNE-ERFARINGER, doda v16).
        const r = await api('POST', '/api/v1/doda', { url, key });
        toast(r.message || 'Connected to doda.');
        await tegnSide();
      } catch (ex) {
        toast(ex.message);
        dodaGem.disabled = false;
        dodaGem.textContent = 'Connect';
      }
    });
  }
  const dodaFjern = document.getElementById('dodaFjern');
  if (dodaFjern) {
    dodaFjern.addEventListener('click', async () => {
      // Sig hvad der SKER med det, der allerede findes - ellers toer man ikke
      // trykke (RUNE-ERFARINGER, doda v35).
      if (!window.confirm('Disconnect doda? The tasks your notes have already sent stay '
        + 'where they are, in doda and on the notes.')) return;
      try {
        await api('DELETE', '/api/v1/doda');
        toast('doda disconnected.');
        await tegnSide();
      } catch (ex) { toast(ex.message); }
    });
  }

  bindAiDel();

  const qlkGem = document.getElementById('qlkGem');
  if (qlkGem) {
    qlkGem.addEventListener('click', async () => {
      const url = document.getElementById('qlkUrlFelt').value.trim();
      const key = document.getElementById('qlkKey').value.trim();
      qlkGem.disabled = true;
      qlkGem.textContent = 'Testing…';
      try {
        // Proevet FOER det gemmes, og rullet tilbage ved fejl - som doda.
        const r = await api('POST', '/api/v1/qlk', { url, key });
        state.qlk = { connected: true, shortBase: r.shortBase || '' };
        toast(r.message || 'Connected to qlk.');
        await tegnSide();
      } catch (ex) {
        toast(ex.message);
        qlkGem.disabled = false;
        qlkGem.textContent = 'Connect';
      }
    });
  }
  const qlkFjern = document.getElementById('qlkFjern');
  if (qlkFjern) {
    qlkFjern.addEventListener('click', async () => {
      if (!window.confirm('Disconnect qlk? The short links you have made stay in qlk and keep '
        + 'working — they just stop following your pages until you connect again.')) return;
      try {
        await api('DELETE', '/api/v1/qlk');
        state.qlk = { connected: false, shortBase: '' };
        toast('qlk disconnected.');
        await tegnSide();
      } catch (ex) { toast(ex.message); }
    });
  }

  // En noegle er ubrugelig uden en opskrift. Herfra er der ét klik til dem.
  const tilApi = document.getElementById('tilApi');
  if (tilApi) tilApi.addEventListener('click', () => gaaTil('api'));

  const gemUrl = document.getElementById('offentligGem');
  if (gemUrl) {
    const felt = document.getElementById('offentligUrl');
    const saet = async (v) => {
      try {
        const r = await api('POST', '/api/v1/admin', { publicUrl: v });
        state.publicUrl = r.publicUrl || '';
        toast(state.publicUrl
          ? `Published links now start with ${state.publicUrl}`
          : 'Published links now use the address you are on.');
        await tegnSide();
      } catch (ex) { toast(ex.message); }
    };
    gemUrl.addEventListener('click', () => saet(felt.value));
    const ryd = document.getElementById('offentligRyd');
    /*
     * Knappen hed »Use this address«, og den RYDDER feltet.
     *
     * Meningen var »brug den adresse, du staar paa« - men ved siden af et
     * felt, man lige har skrevet en adresse i, laeses den som »brug DEN her
     * adresse«. Andreas trykkede paa den efter at have rettet adressen og
     * fik den gamle tilbage; knappen gjorde noejagtig det, den skulle, og
     * stik imod det, den sagde (2026-08-21).
     *
     * **En knap skal hedde det, den goer** - og naar den goer noget, man ikke
     * kan fortryde med det samme, skal den spoerge.
     */
    if (ryd) {
      ryd.addEventListener('click', () => {
        if (!confirm('Remove the fixed public address?\n\n'
          + 'Published links will then use whichever address you open Sagu on.')) return;
        saet('');
      });
    }
  }

  const nyNoegle = document.getElementById('noegleNy');
  if (nyNoegle) {
    nyNoegle.addEventListener('click', async () => {
      try {
        const d = await api('POST', '/api/v1/keys', {
          name: document.getElementById('noegleNavn').value,
          scope: document.getElementById('noegleScope').value,
        });
        /*
         * Vaerdien vises ÉN gang - og skal derfor overleve optegningen.
         *
         * Foer stod den i et `<p>` paa siden, og saa blev `tegnSide()` kaldt
         * med det samme for at faa den nye noegle med i listen. Noeglen
         * blinkede og var vaek, foer man kunne naa at laese den (Andreas,
         * 2026-08-21) - og den kan ikke hentes frem igen.
         *
         * En rude staar uden for siden og roeres ikke af en optegning. Den
         * er samtidig den aerlige form for noget, man kun faar at se én
         * gang: man skal lukke den selv.
         */
        await tegnSide();
        visNoeglePanel(d.key, d.scope);
      } catch (ex) { toast(ex.message); }
    });
  }

  document.querySelectorAll('[data-noegleslet]').forEach((el) => {
    el.addEventListener('click', async () => {
      try {
        await api('DELETE', `/api/v1/keys/${el.dataset.noegleslet}`);
        toast('Key revoked.');
        await tegnSide();
      } catch (ex) { toast(ex.message); }
    });
  });

  tegnFilListe();

  const pkAdd = document.getElementById('pkTilfoej');
  if (pkAdd) {
    pkAdd.addEventListener('click', async () => {
      try {
        await tilfoejPasskey();
        toast('Passkey added.');
        await tegnSide();
      } catch (ex) {
        if (ex.name !== 'NotAllowedError') toast(ex.message || 'The passkey did not work');
      }
    });
  }

  document.querySelectorAll('[data-pkslet]').forEach((el) => {
    el.addEventListener('click', async () => {
      try {
        await api('DELETE', `/api/v1/passkeys/${encodeURIComponent(el.dataset.pkslet)}`);
        toast('Passkey removed.');
        await tegnSide();
      } catch (ex) { toast(ex.message); }
    });
  });
}

/* ================================================ import og eksport (F5) = */

/*
 * Importen koerer som et BAGGRUNDSJOB paa serveren. Frontenden poller og viser
 * et baand - saa kan Andreas lukke browseren, mens 234 MB gaar ind
 * (RUNE-ERFARINGER §6c). En loekke her ville doe med fanen.
 */
const importUI = {
  uploadId: null,
  forhaand: null,
  poller: null,
  /*
   * Har vi allerede ryddet op efter DENNE import?
   *
   * `foelgImport()` kaldte `genindlaes()`, naar en import var faerdig - og
   * `genindlaes()` kalder `foelgImport()`. To funktioner, der kalder hinanden,
   * og en tilstand (`done`), der ikke aendrer sig: løkken koerte i det
   * uendelige, hentede hele state'en og gentegnede siden hver gang. Det saa
   * ud som om siden »hoppede«, og kvitteringen - med listen over det, der
   * blev sprunget over - forsvandt, foer man kunne laese den (Andreas,
   * 2026-08-21).
   *
   * Stemplet er importens starttidspunkt: en NY import har et nyt, saa den
   * bliver ryddet op efter, mens den samme aldrig bliver det to gange.
   */
  ryddetEfter: null,
};

function sideImport() {
  return `
    <h2>Import from Notion</h2>
    <div class="card">
      <p class="meta saetning">In Notion: <strong>Settings → Export all workspace content</strong>,
      format <strong>Markdown &amp; CSV</strong>, include subpages. You get a zip — drop it here.</p>
      <div class="dropzone" id="importDrop">
        <input type="file" id="importFil" accept=".zip" hidden>
        <button class="btn" id="importVaelg">Choose a zip…</button>
        <p class="meta saetning" style="margin-top:8px">or drag it onto this box</p>
      </div>
      <div id="importSvar"></div>
      <p class="meta saetning"><strong>Is the archive bigger than 100 MB?</strong>
      Then send it straight to the server instead of through your tunnel.
      Cloudflare's free plan refuses request bodies over 100 MB, and a big Notion export
      is well past that — the upload climbs and then stops. Open Sagu on the server's own
      address on your network (something like <code>http://192.168.1.50:8080</code>) and
      import there. It is also many times faster, because nothing leaves the house.</p>
    </div>

    <h2>Export</h2>
    <div class="card">
      <p class="meta saetning">Markdown is the format your notes are already stored in, so an
      export loses nothing. The JSON file is the one to keep for a full restore.</p>
      <div class="btnrow" style="margin-top:12px">
        <a class="btn" href="/api/v1/export?format=md" download>Markdown + files (.zip)</a>
        <a class="btn" href="/api/v1/export?format=json" download>Everything (.json)</a>
        <a class="btn ghost" href="/api/v1/export?format=json&files=0" download>Notes only (.json)</a>
      </div>
      <p class="meta saetning" style="margin-top:12px">For a full server backup — including
      settings and keys — use the panel's own backup. It already covers <code>/data</code>.</p>
    </div>`;
}

function bindImport() {
  const felt = document.getElementById('importFil');
  const vaelg = document.getElementById('importVaelg');
  const zone = document.getElementById('importDrop');
  if (!felt || !zone) return;

  vaelg.addEventListener('click', () => felt.click());
  felt.addEventListener('change', () => { if (felt.files[0]) sendArkiv(felt.files[0]); });

  let dybde = 0;
  zone.addEventListener('dragenter', (e) => { e.preventDefault(); dybde++; zone.classList.add('over'); });
  zone.addEventListener('dragover', (e) => e.preventDefault());
  zone.addEventListener('dragleave', () => { dybde = Math.max(0, dybde - 1); if (!dybde) zone.classList.remove('over'); });
  zone.addEventListener('drop', (e) => {
    e.preventDefault();
    dybde = 0;
    zone.classList.remove('over');
    if (e.dataTransfer.files[0]) sendArkiv(e.dataTransfer.files[0]);
  });

  // Koerer der allerede en import, skal siden vise den - ogsaa efter en
  // genindlaesning. Det er hele pointen med et baggrundsjob.
  foelgImport();
}

/**
 * Et arbejdsfelt, der SIGER hvad der sker.
 *
 * `pct: null` giver en ubestemt, vandrende bjaelke. Den bruges, hvor serveren
 * er optaget og ikke KAN svare paa, hvor langt den er - og en opdigtet
 * procent, der staar stille, er vaerre end en, der aabenlyst bare arbejder.
 */
function arbejdeHtml(overskrift, linje, pct) {
  return `<div class="forhaand">
      <h3>${esc(overskrift)}</h3>
      <div class="plads-bar${pct === null ? ' ubestemt' : ''}">
        <div class="plads-fyld" style="${pct === null ? '' : `width:${pct}%`}"></div></div>
      <p class="meta saetning" style="margin-top:8px">${esc(linje)}</p>
    </div>`;
}

async function sendArkiv(fil) {
  const svar = document.getElementById('importSvar');
  svar.innerHTML = arbejdeHtml('Uploading…', `0 of ${visStoerrelse(fil.size)}`, 0);
  try {
    /*
     * XHR og ikke fetch - ene og alene for `upload.onprogress`.
     *
     * En Notion-eksport er hundredvis af MB, og `fetch` kan ikke fortaelle,
     * hvor langt afsendelsen er naaet. Uden det staar der »Uploading…« i et
     * minut, og brugeren kan ikke se forskel paa »i gang« og »gaaet i staa«.
     */
    const d = await new Promise((ok, nej) => {
      const x = new XMLHttpRequest();
      x.open('POST', `/api/v1/upload?name=${encodeURIComponent(fil.name)}`);
      x.withCredentials = true;
      x.setRequestHeader('X-Sagu-Upload', '1');
      x.setRequestHeader('Content-Type', 'application/zip');
      x.upload.addEventListener('progress', (e) => {
        if (!e.lengthComputable) return;
        svar.innerHTML = arbejdeHtml('Uploading…',
          `${visStoerrelse(e.loaded)} of ${visStoerrelse(e.total)}`,
          Math.round((e.loaded / e.total) * 100));
      });
      x.addEventListener('load', () => {
        let krop = {};
        try { krop = JSON.parse(x.responseText); } catch { /* serveren svarede ikke JSON */ }
        if (x.status >= 200 && x.status < 300) ok(krop);
        else nej(new Error(krop.message || `Upload failed (${x.status})`));
      });
      // En fetch, der kaster, har ingen status - browserens egen ordlyd
      // (»Load failed«) siger brugeren intet (RUNE-ERFARINGER, doda v11).
      x.addEventListener('error', () => nej(new Error('The upload did not get through. Is the server still running?')));
      x.addEventListener('abort', () => nej(new Error('The upload was stopped.')));
      x.send(fil);
    });
    importUI.uploadId = d.id;

    // Serveren laeser hele zip'ens indhold her og kan ikke svare imens.
    // Derfor en ubestemt bjaelke - og en linje, der siger, at det tager tid.
    svar.innerHTML = arbejdeHtml('Looking inside the archive…',
      'Reading the file list. A large export takes a few seconds.', null);
    const f = await api('POST', '/api/v1/import/preview', { uploadId: d.id });
    importUI.forhaand = f;
    visForhaand(f);
  } catch (ex) {
    svar.innerHTML = `<p class="meta saetning" style="color:var(--danger)">${esc(ex.message)}</p>`;
  }
}

/*
 * Vis hvad der VILLE ske, foer det sker.
 *
 * Det er den eneste maade at opdage, at man har valgt den forkerte zip, foer
 * 278 noter ligger i arkivet - og den eneste maade at se, at en genkoersel
 * ikke laver dubletter.
 */
function visForhaand(f) {
  const svar = document.getElementById('importSvar');
  svar.innerHTML = `
    <div class="forhaand">
      <h3>What this archive holds</h3>
      <table class="data">
        <tr><td>Pages</td><td class="num">${f.pages}</td>
          <td class="meta saetning">${f.newPages} new · ${f.existingPages} already imported</td></tr>
        <tr><td>Databases → notebooks</td><td class="num">${f.databases}</td>
          <td class="meta saetning">${f.notebooks.slice(0, 6).map(esc).join(', ')}${f.notebooks.length > 6 ? '…' : ''}</td></tr>
        <tr><td>Files</td><td class="num">${f.files}</td>
          <td class="meta saetning">${esc(visStoerrelse(f.unpacked))} unpacked</td></tr>
        ${f.linkedViews ? `<tr><td>Linked views</td><td class="num">${f.linkedViews}</td>
          <td class="meta saetning">skipped — they are views of databases that live elsewhere,
          and importing them would duplicate the rows</td></tr>` : ''}
      </table>
      ${f.existingPages ? `<p class="meta saetning" style="margin-top:10px">
        ${f.existingPages} pages are already here and will be <strong>updated</strong>, not duplicated —
        the import matches on Notion's own id.</p>` : ''}
      <p class="meta saetning" style="margin-top:10px">Notion does <strong>not</strong> export comments,
      page history, synced blocks or database relations. Those cannot come along.</p>
      <div class="btnrow" style="margin-top:14px">
        <button class="btn primary" id="importStart">Import ${f.pages} pages</button>
        <button class="btn ghost" id="importFortryd">Cancel</button>
      </div>
    </div>`;

  document.getElementById('importStart').addEventListener('click', async () => {
    try {
      await api('POST', '/api/v1/import', { uploadId: importUI.uploadId });
      foelgImport();
    } catch (ex) { toast(ex.message); }
  });
  document.getElementById('importFortryd').addEventListener('click', () => {
    importUI.uploadId = null;
    document.getElementById('importSvar').innerHTML = '';
  });
}

/** Poller status. Baandet staar, ogsaa naar man skifter skaerm. */
async function foelgImport() {
  clearTimeout(importUI.poller);
  let st;
  try { st = await api('GET', '/api/v1/import'); } catch { return; }
  tegnImportBaand(st);
  const svar = document.getElementById('importSvar');
  if (svar && (st.running || st.phase)) svar.innerHTML = importStatusHtml(st);
  if (st.running) {
    importUI.poller = setTimeout(foelgImport, 700);
    return;
  }
  if (st.phase === 'done' && importUI.ryddetEfter !== st.startedAt) {
    importUI.ryddetEfter = st.startedAt;
    // Traeet og taellerne skal opdateres - men KUN én gang. Se kommentaren
    // ved `ryddetEfter`.
    await hentState();
    opdaterNav();
    tegnTrae();
    // Kvitteringen tegnes IKKE om: den staar allerede, og den er det eneste
    // sted, man kan se hvad der blev sprunget over. En gentegning ville
    // rulle siden og lukke »2 skipped - see why« igen.
  }
}

function importStatusHtml(st) {
  const pct = st.total ? Math.min(100, Math.round((st.done / st.total) * 100)) : 0;
  const c = st.counts || {};
  if (st.running) {
    return `<div class="forhaand">
        <h3>${esc(st.phase)}…</h3>
        <div class="plads-bar${st.total ? '' : ' ubestemt'}">
          <div class="plads-fyld" style="${st.total ? `width:${pct}%` : ''}"></div></div>
        <p class="meta saetning" style="margin-top:8px">${st.total
    ? `${st.done} of ${st.total} · ${pct} %` : 'Getting started…'}</p>
        <div class="btnrow" style="margin-top:10px">
          <button class="btn ghost" id="importStop">Stop</button></div>
      </div>`;
  }
  if (st.error) {
    return `<div class="forhaand"><h3 style="color:var(--danger)">The import failed</h3>
      <p class="meta saetning">${esc(st.error)}</p></div>`;
  }
  // Kvitteringen. Den skal ogsaa sige, hvad der blev SPRUNGET OVER - en note,
  // der forsvandt tavst, opdages kun ved at taelle i begge ender.
  return `<div class="forhaand">
      <h3>Done</h3>
      <p class="meta saetning">${c.pages} pages · ${c.notebooks} notebooks · ${c.files} files ·
      ${c.links} internal links rewritten · ${c.tags} tags${c.updated ? ` · ${c.updated} updated` : ''}</p>
      ${c.moved ? `<p class="meta saetning">${c.moved} page${c.moved > 1 ? 's were' : ' was'} moved back
      into the structure the export describes — they had ended up somewhere else.</p>` : ''}
      ${st.skippedTotal ? `<details style="margin-top:10px">
        <summary class="meta saetning">${st.skippedTotal} skipped — see why</summary>
        <ul class="meta saetning">${st.skipped.map((s) =>
    `<li><code>${esc((s.sti || '').slice(-50))}</code> — ${esc(s.hvorfor)}</li>`).join('')}</ul>
      </details>` : ''}
    </div>`;
}

/**
 * Baandet i toppen. Det staar paa ENHVER skaerm, mens importen koerer -
 * ellers ser man ikke, at der sker noget, naar man klikker videre.
 */
function tegnImportBaand(st) {
  let host = document.getElementById('importBaand');
  if (!st || !st.running) { if (host) host.remove(); return; }
  if (!host) {
    host = document.createElement('div');
    host.id = 'importBaand';
    host.className = 'nudge';
    const main = document.querySelector('.main');
    if (!main) return;
    main.insertBefore(host, main.firstChild);
  }
  const pct = st.total ? Math.round((st.done / st.total) * 100) : 0;
  host.innerHTML = `<span>Importing from Notion — ${esc(st.phase)} (${pct}%)</span>
    <button class="btn ghost" id="baandGa">Show</button>`;
  const knap = host.querySelector('#baandGa');
  if (knap) knap.addEventListener('click', () => gaaTil('import'));
}

/* ------------------------------- administratorens kodeordsnulstilling */

/*
 * Ruden, en administrator sætter et nyt kodeord i.
 *
 * ── Hvorfor kodeordet er SYNLIGT her ──────────────────────────────────────
 *
 * Et `type="password"` ville skjule det for den, der skal VIDEREGIVE det.
 * Admin sætter ikke kodeordet for sin egen skyld — han skal sige det til en
 * kollega bagefter, og en prik-række kan man ikke læse op. Modsat sit eget
 * kodeord, hvor felterne netop skal være skjulte, fordi ingen skal aflæse
 * dem over skulderen.
 *
 * ── Og hvorfor der er en »foreslå ét«-knap ────────────────────────────────
 *
 * Alternativet er, at der bliver skrevet »Sommer2026« ind, hver eneste gang.
 * Forslaget kommer fra `crypto.getRandomValues` — ikke fra `Math.random()`,
 * som hverken er tilfældig nok eller ment til det.
 */
function foreslaaKodeord() {
  // Ingen l/I/0/O: et kodeord, der skal læses op eller skrives af, må ikke
  // have tegn, man kan tage fejl af.
  const TEGN = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const tal = new Uint32Array(20);
  crypto.getRandomValues(tal);
  return [...tal].map((n) => TEGN[n % TEGN.length]).join('').replace(/(.{5})(?=.)/g, '$1-');
}

function visNulstilPanel(id, navn) {
  const gammel = document.getElementById('nulstilPanel');
  if (gammel) gammel.remove();

  const host = document.createElement('div');
  host.className = 'modal';
  host.id = 'nulstilPanel';
  host.innerHTML = `<div class="modal-kort">
      <div class="modal-top">
        <h2>Set a password for ${esc(pentBruger(navn))}</h2>
        <button class="iconbtn" id="nulstilLuk" aria-label="Close">${icon('luk', 16)}</button>
      </div>
      <div class="modal-krop">
        <label class="field"><span>New password</span>
          <input class="input" id="nulstilFelt" type="text" autocomplete="off"
            autocapitalize="none" autocorrect="off" spellcheck="false"
            placeholder="At least 8 characters"></label>
        <div class="btnrow" style="margin-top:10px">
          <button class="btn primary" id="nulstilGem">Set password</button>
          <button class="btn" id="nulstilForslag">Suggest one</button>
        </div>
        <p class="meta saetning" style="margin-top:12px">It is shown in full so you can pass it
        on. ${esc(pentBruger(navn))} is signed out everywhere the moment you set it, and should
        change it again under <strong>Your account</strong>. API keys are not touched.</p>
      </div>
    </div>`;
  document.body.appendChild(host);

  const luk = () => { host.remove(); document.removeEventListener('keydown', paaTast); };
  const paaTast = (e) => { if (e.key === 'Escape') { e.preventDefault(); luk(); } };
  document.addEventListener('keydown', paaTast);
  host.querySelector('#nulstilLuk').addEventListener('click', luk);
  host.addEventListener('click', (e) => { if (e.target === host) luk(); });

  const felt = host.querySelector('#nulstilFelt');
  felt.focus();
  host.querySelector('#nulstilForslag').addEventListener('click', () => {
    felt.value = foreslaaKodeord();
    felt.focus();
    felt.select();
  });

  const gem = host.querySelector('#nulstilGem');
  const gaa = async () => {
    const ny = felt.value.trim();
    // Serveren afviser uanset hvad; det her er, for at man ikke skal proeve.
    if (ny.length < 8) { toast('The password must be at least 8 characters.'); felt.focus(); return; }
    gem.disabled = true;
    try {
      const r = await api('POST', `/api/v1/admin/users/${id}/password`, { next: ny });
      luk();
      toast(`${pentBruger(r.username || navn)} has a new password and is signed out everywhere.`);
    } catch (ex) {
      toast(ex.message);
      gem.disabled = false;
    }
  };
  gem.addEventListener('click', gaa);
  felt.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); gaa(); }
    e.stopPropagation();
  });
}

/*
 * Det færdige bogmærke.
 *
 * Linket er ægte og trækbart: at trække det op i bogmærkelinjen er den måde,
 * et bogmærke installeres på, og en instruktion uden noget at trække i er
 * ingen instruktion. Kopier-knappen er til dem, der hellere vil indsætte det
 * i »nyt bogmærke«-dialogen — og til telefoner, hvor der ikke er en
 * bogmærkelinje at trække til.
 *
 * `onclick` returnerer false og gør ingenting: klikker man på linket HER,
 * ville browseren køre klippet på Sagus egen side. Det er ikke farligt, men
 * det ser ud som om knappen er i stykker.
 */
function visKlip(adresse, bog, maerke) {
  const ud = document.getElementById('klipUd');
  if (!ud) return;
  ud.innerHTML = `<div class="klip-faerdig">
      <p class="meta saetning"><strong>Drag this up to your bookmarks bar:</strong></p>
      <p style="margin:8px 0 12px"><a class="btn klip-link" id="klipLink">Save to Sagu</a></p>
      <div class="btnrow">
        <button class="btn" id="klipKopi">Copy the address</button>
      </div>
      <p class="meta saetning" style="margin-top:10px">Saves to
      <strong>${esc(bog || 'no notebook')}</strong>${maerke ? ` with <code>#${esc(maerke)}</code>` : ''}.
      Want it somewhere else too? Make a second one — each carries its own key.</p>
    </div>`;

  const link = ud.querySelector('#klipLink');
  link.href = adresse;
  link.addEventListener('click', (e) => { e.preventDefault(); toast('Drag it to your bookmarks bar instead.'); });

  ud.querySelector('#klipKopi').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(adresse);
      toast('Copied. Make a new bookmark and paste it as the address.');
    } catch {
      // Uden udklipsholder: vis den, saa den kan markeres i haanden.
      const felt = document.createElement('textarea');
      felt.className = 'input';
      felt.rows = 4;
      felt.value = adresse;
      felt.readOnly = true;
      ud.appendChild(felt);
      felt.select();
    }
  });
}

/* ------------------------------------------------------- nøglernes navne
 *
 * »Kan jeg ikke få samme navne som i doda under API adgange? Jeg kan godt se
 * at sagu har en link, men kan den ikke få en bedre beskrivelse så jeg kan se
 * hvornår jeg skal bruge den?« (Andreas, 2026-08-21).
 *
 * De hed `read`, `capture`, `link`, `full` — de rå ord fra `SCOPE_TILLADER`.
 * Et databasefelt er ikke en etiket: »link« siger ingenting om, hvad den kan
 * eller hvornår man vil have den, og man skulle læse et helt afsnit under
 * listen for at finde ud af det.
 *
 * De tre, doda også har, hedder nu **præcis det samme dér** — en familie af
 * apps, hvor det samme begreb hedder to ting, tvinger folk til at oversætte i
 * hovedet hver gang.
 *
 * `link` er Sagus egen, og den er den, der havde brug for forklaringen: den
 * kan læse OG lægge nyt ind, men aldrig ændre eller slette.
 *
 * ── Rækkefølgen er ikke tilfældig ─────────────────────────────────────────
 *
 * Den smalleste står øverst og er derfor forvalgt — samme som i doda. Den,
 * der ikke tager stilling, får den nøgle, der kan mindst.
 */
const SCOPES = [
  {
    id: 'capture',
    etiket: 'Capture only — can add, cannot read',
    hvornaar: 'An iPhone shortcut, a Siri command, the <strong>Save to Sagu</strong> bookmark — '
      + 'anything that only sends something in. Lose the phone and it cannot pull your archive out.',
  },
  {
    id: 'read',
    etiket: 'Read only',
    hvornaar: 'Something that looks but must never write: a script that searches your notes, '
      + 'a dashboard, a backup that mirrors the archive.',
  },
  {
    id: 'link',
    etiket: 'Read and add — cannot change or delete',
    hvornaar: 'Both of the above and nothing more — it can find the right note and add to it, '
      + 'but never rewrite or remove what is already there. Pick this when another program '
      + 'should be able to write <em>alongside</em> you rather than over you.',
  },
  {
    id: 'full',
    etiket: 'Full access',
    hvornaar: 'Everything above, and changing and deleting. Claude and other MCP clients need '
      + 'this to edit. No key can make another key or change your password — not even this one.',
  },
];

/** Ét sted at slå etiketten op, så tabellen og rullelisten ikke kan drive fra hinanden. */
function scopeNavn(id) {
  const s = SCOPES.find((x) => x.id === id);
  return s ? s.etiket : id;
}

/* ================================ totrinsbekræftelse (F21) ==============
 *
 * »doda har fået tilføjet 2FA kan du også tilføje det« (Andreas, 2026-08-22).
 *
 * ── Hvorfor den findes ved siden af passkeys ──────────────────────────────
 *
 * Passkeys er stærkere — de kan ikke phishes — men de kræver https, og Sagu
 * nås også på `IP:port` over ren http fra panelet, hvor `navigator.credentials`
 * slet ikke findes. Kodeordet skal derfor altid virke, og så er kodeordet
 * *alene* det svageste led. TOTP lukker netop dét hul, dér hvor en passkey
 * ikke kan (RUNE-ERFARINGER §9d).
 *
 * ── De to ting fladen skal gøre rigtigt ───────────────────────────────────
 *
 *  1. **Nødkoderne vises ÉN gang.** De hashes på serveren, præcis som et
 *     kodeord, så de kan ikke hentes frem igen. Ruden bliver derfor stående,
 *     til man selv lukker den — den må ikke forsvinde i en gentegning, sådan
 *     som bogmærket gjorde, før `genindlaes()` blev fjernet derfra.
 *  2. **Der står, hvad man mister.** At slå det fra kræver kodeordet, og det
 *     står skrevet, før man trykker — ikke i en fejlbesked bagefter.
 */
async function tegnTotp() {
  const host = document.getElementById('totpKort');
  if (!host) return;
  let st;
  try { st = await api('GET', '/api/v1/totp'); } catch { host.innerHTML = ''; return; }

  if (st.enabled) {
    host.innerHTML = `<p class="lead" style="margin-top:0">
        <strong>On.</strong> Signing in needs a code from your authenticator app.</p>
      <p class="meta saetning">${st.recoveryLeft} recovery code${st.recoveryLeft === 1 ? '' : 's'} left.
      They are the way back in if you lose the phone — there is no support desk on your own server.</p>
      <div class="btnrow" style="margin-top:12px">
        <button class="btn" id="totpNyeKoder">New recovery codes</button>
        <button class="btn ghost danger" id="totpFra">Turn off</button>
      </div>`;
    host.querySelector('#totpNyeKoder').addEventListener('click', () => spoergKodeord({
      titel: 'New recovery codes',
      forklaring: 'The ten you have now stop working the moment the new ones appear.',
      knap: 'Make new codes',
      sti: '/api/v1/totp/recovery',
      efter: (d) => visNoedkoder(d.recovery),
    }));
    host.querySelector('#totpFra').addEventListener('click', () => spoergKodeord({
      titel: 'Turn off two-step verification',
      forklaring: 'Your password alone will be enough to sign in again. '
        + 'The secret and every recovery code are deleted.',
      knap: 'Turn it off',
      sti: '/api/v1/totp/disable',
      efter: () => { toast('Two-step verification is off.'); tegnTotp(); },
    }));
    return;
  }

  host.innerHTML = `<p class="meta saetning">A code from an authenticator app as the second step,
    on top of your password. Passkeys are stronger, but they need https — this works on
    <code>IP:port</code> over plain http too, which is exactly where the password stands alone.</p>
    ${st.pending ? '<p class="meta saetning">A setup was started but never finished. '
    + 'Starting again gives you a new QR code.</p>' : ''}
    <div class="btnrow" style="margin-top:12px">
      <button class="btn primary" id="totpStart">${st.pending ? 'Start over' : 'Set it up'}</button>
    </div>
    <div id="totpOpsaet"></div>`;
  host.querySelector('#totpStart').addEventListener('click', () => startTotp());
}

async function startTotp() {
  const ud = document.getElementById('totpOpsaet');
  if (!ud) return;
  ud.innerHTML = '<p class="meta saetning">Making a secret…</p>';
  let d;
  try { d = await api('POST', '/api/v1/totp/setup', {}); } catch (ex) { toast(ex.message); ud.innerHTML = ''; return; }

  ud.innerHTML = `<div class="totp-opsaet">
      <div class="totp-qr">${d.svg}</div>
      <div class="totp-trin">
        <p class="meta saetning"><strong>1.</strong> Scan this with Google Authenticator,
        1Password, Aegis — any authenticator app.</p>
        <p class="meta saetning"><strong>Cannot scan?</strong> Type the secret by hand:<br>
          <code class="totp-hem">${esc(d.secret)}</code></p>
        <label class="field" style="margin-top:12px"><span><strong>2.</strong> The code it shows</span>
          <input class="input" id="totpKode" inputmode="numeric" autocomplete="one-time-code"
            placeholder="123456" spellcheck="false" style="max-width:150px"></label>
        <div class="btnrow" style="margin-top:10px">
          <button class="btn primary" id="totpBekraeft">Turn it on</button>
        </div>
        <p class="meta saetning" style="margin-top:10px">Nothing is switched on until that code
        fits. A mis-scan cannot lock you out of your own server. Turning it on signs you
        out on your other devices.</p>
      </div>
    </div>`;

  const felt = ud.querySelector('#totpKode');
  const knap = ud.querySelector('#totpBekraeft');
  felt.focus();
  const gaa = async () => {
    const kode = felt.value.trim();
    if (kode.length < 6) { toast('Six digits from the app.'); felt.focus(); return; }
    knap.disabled = true;
    try {
      const r = await api('POST', '/api/v1/totp/enable', { code: kode });
      visNoedkoder(r.recovery);
      await tegnTotp();
    } catch (ex) { toast(ex.message); felt.value = ''; felt.focus(); knap.disabled = false; }
  };
  knap.addEventListener('click', gaa);
  felt.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); gaa(); } });
}

/*
 * Koderne vises ÉN gang.
 *
 * Serveren gemmer kun en hash af dem, præcis som et kodeord, så der er ingen
 * vej til at få dem at se igen. Ruden lukker derfor ikke af sig selv, og
 * teksten siger det højt — det er billigere end at forklare bagefter.
 */
function visNoedkoder(koder) {
  const gammel = document.getElementById('noedPanel');
  if (gammel) gammel.remove();
  const host = document.createElement('div');
  host.className = 'modal';
  host.id = 'noedPanel';
  host.innerHTML = `<div class="modal-kort">
      <div class="modal-top">
        <h2>Your recovery codes</h2>
        <button class="iconbtn" id="noedLuk" aria-label="Close">${icon('luk', 16)}</button>
      </div>
      <div class="modal-krop">
        <p class="lead">Save them now — <strong>they are never shown again.</strong>
        Each one works once, and they are the way back in if you lose the phone.</p>
        <div class="noedkoder">${koder.map((k) => `<code>${esc(k)}</code>`).join('')}</div>
        <div class="btnrow" style="margin-top:14px">
          ${navigator.clipboard ? '<button class="btn primary" id="noedKopi">Copy all</button>' : ''}
          <button class="btn" id="noedFaerdig">I have saved them</button>
        </div>
      </div>
    </div>`;
  document.body.appendChild(host);
  const luk = () => { host.remove(); document.removeEventListener('keydown', paaTast); };
  const paaTast = (e) => { if (e.key === 'Escape') { e.preventDefault(); luk(); } };
  document.addEventListener('keydown', paaTast);
  host.querySelector('#noedLuk').addEventListener('click', luk);
  host.querySelector('#noedFaerdig').addEventListener('click', luk);
  const kopi = host.querySelector('#noedKopi');
  if (kopi) {
    kopi.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(koder.join('\n')); toast('Copied.'); }
      catch { toast('Could not copy — select them by hand.'); }
    });
  }
  // Ingen lukning ved klik udenfor: det er for let at ramme ved siden af og
  // miste ti koder, man ikke kan faa igen.
}

/** Ruden, der beder om kodeordet, før noget farligt sker. */
function spoergKodeord(o) {
  const gammel = document.getElementById('kodeordPanel');
  if (gammel) gammel.remove();
  const host = document.createElement('div');
  host.className = 'modal';
  host.id = 'kodeordPanel';
  host.innerHTML = `<div class="modal-kort">
      <div class="modal-top">
        <h2>${esc(o.titel)}</h2>
        <button class="iconbtn" id="kpLuk" aria-label="Close">${icon('luk', 16)}</button>
      </div>
      <div class="modal-krop">
        <p class="meta saetning">${esc(o.forklaring)}</p>
        <label class="field" style="margin-top:12px"><span>Your password</span>
          <input class="input" id="kpFelt" type="password" autocomplete="current-password"></label>
        <div class="btnrow" style="margin-top:12px">
          <button class="btn primary" id="kpGem">${esc(o.knap)}</button>
        </div>
      </div>
    </div>`;
  document.body.appendChild(host);
  const luk = () => { host.remove(); document.removeEventListener('keydown', paaTast); };
  const paaTast = (e) => { if (e.key === 'Escape') { e.preventDefault(); luk(); } };
  document.addEventListener('keydown', paaTast);
  host.querySelector('#kpLuk').addEventListener('click', luk);
  host.addEventListener('click', (e) => { if (e.target === host) luk(); });
  const felt = host.querySelector('#kpFelt');
  const knap = host.querySelector('#kpGem');
  felt.focus();
  const gaa = async () => {
    knap.disabled = true;
    try {
      const d = await api('POST', o.sti, { password: felt.value });
      luk();
      o.efter(d);
    } catch (ex) { toast(ex.message); felt.value = ''; felt.focus(); knap.disabled = false; }
  };
  knap.addEventListener('click', gaa);
  felt.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); gaa(); } });
}

/* ============================ versionshistorik (F22) ====================
 *
 * »Denne funktion skal kunne slås fra inde i indstillinger og det skal også
 * være muligt at sætte antallet af versioner den gemmer« (Andreas,
 * 2026-08-25).
 *
 * ── Indstillingen er PERSONLIG ────────────────────────────────────────────
 *
 * Sagu er flerbruger. Ville alice have historik og bob ikke, ville en
 * serverindstilling tvinge dem til at blive enige om noget, der kun handler
 * om deres egne noter.
 */
async function tegnVersioner() {
  const host = document.getElementById('versionKort');
  if (!host) return;
  let d;
  // Opsaetningen ligger paa versions-endepunktet, som kraever en NOTE. Har man
  // ingen, er der heller ingen historik at indstille - men kortet skal stadig
  // kunne vise kontakten, saa vi spoerger gennem den billigste vej der findes.
  try { d = await api('POST', '/api/v1/versions', {}); } catch { host.innerHTML = ''; return; }

  host.innerHTML = `<label class="switch">
      <input type="checkbox" id="verTil" ${d.enabled ? 'checked' : ''}>
      <span>Keep earlier versions of my notes</span></label>
    <p class="meta saetning">A version is kept each time you come back and change something.
    Edits within the same sitting count as one, so the ${esc(String(d.keep))} you keep cover
    ${esc(String(d.keep))} separate times you worked on the note — not the last few minutes.</p>
    <label class="field" style="margin-top:14px"><span>Versions to keep per note</span>
      <div class="btnrow">
        <input class="input" id="verAntal" type="number" min="1" max="200" step="1"
          style="max-width:110px" value="${esc(String(d.keep))}" ${d.enabled ? '' : 'disabled'}>
        <button class="btn" id="verGem" ${d.enabled ? '' : 'disabled'}>Save</button>
      </div></label>
    <p class="meta saetning">Turning it off stops new versions from being kept.
    <strong>What is already saved stays</strong> — it is a fact about the note, and throwing it
    away because you changed a setting would be rewriting history. Open a note's
    <strong>…</strong> menu to see and restore them.</p>`;

  host.querySelector('#verTil').addEventListener('change', async (e) => {
    try {
      await api('POST', '/api/v1/versions', { enabled: e.target.checked });
      toast(e.target.checked ? 'Versions are kept again.' : 'No new versions will be kept.');
      tegnVersioner();
    } catch (ex) { toast(ex.message); e.target.checked = !e.target.checked; }
  });
  const gem = host.querySelector('#verGem');
  if (gem) {
    gem.addEventListener('click', async () => {
      const antal = Number(host.querySelector('#verAntal').value);
      gem.disabled = true;
      try {
        await api('POST', '/api/v1/versions', { keep: antal });
        toast('Saved.');
        tegnVersioner();
      } catch (ex) { toast(ex.message); gem.disabled = false; }
    });
  }
}

/* ---- p3_passkey.js ---- */
'use strict';
/* Sagu - passkeys i browseren.
 *
 * Selve verifikationen ligger i app/webauthn.js paa serveren; her er kun
 * base64url-oversaettelsen og de to kald til navigator.credentials.
 *
 * Passkeys er et TILLAEG, aldrig en erstatning: panelet tilgaas paa IP:port
 * over ren http, hvor WebAuthn slet ikke findes. Et passkey-only login ville
 * laase Andreas ude af sin egen server (RUNE-ERFARINGER, Tilmeld). */

const kanPasskeys = () => !!(window.PublicKeyCredential && window.isSecureContext);

const fraB64u = (s) => Uint8Array.from(atob(String(s).replace(/-/g, '+').replace(/_/g, '/')
  .padEnd(Math.ceil(String(s).length / 4) * 4, '=')), (c) => c.charCodeAt(0));

const tilB64u = (b) => btoa(String.fromCharCode(...new Uint8Array(b)))
  .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** Opretter en passkey paa denne enhed. */
async function tilfoejPasskey() {
  if (!kanPasskeys()) throw new Error('This browser cannot use passkeys, or the page is not on https.');
  const o = await api('POST', '/api/passkey/register-options', {});
  const pk = o.publicKey;
  pk.challenge = fraB64u(pk.challenge);
  pk.user.id = fraB64u(pk.user.id);
  pk.excludeCredentials = (pk.excludeCredentials || [])
    .map((c) => ({ type: 'public-key', id: fraB64u(c.id) }));
  const cred = await navigator.credentials.create({ publicKey: pk });
  return api('POST', '/api/passkey/register', {
    challengeId: o.challengeId,
    name: String(navigator.platform || 'This device').slice(0, 60),
    attestationObject: tilB64u(cred.response.attestationObject),
    clientDataJSON: tilB64u(cred.response.clientDataJSON),
  });
}

/** Logger ind UDEN brugernavn - noeglen ved selv, hvem den hoerer til, og
    login-siden roeber dermed ikke, hvilke konti der findes. */
async function loginMedPasskey() {
  if (!kanPasskeys()) throw new Error('This browser cannot use passkeys, or the page is not on https.');
  const o = await api('POST', '/api/passkey/login-options', {});
  const pk = o.publicKey;
  pk.challenge = fraB64u(pk.challenge);
  pk.allowCredentials = [];
  const cred = await navigator.credentials.get({ publicKey: pk });
  return api('POST', '/api/passkey/login', {
    challengeId: o.challengeId,
    id: tilB64u(cred.rawId),
    authenticatorData: tilB64u(cred.response.authenticatorData),
    clientDataJSON: tilB64u(cred.response.clientDataJSON),
    signature: tilB64u(cred.response.signature),
  });
}

/* ---- p4_editor.js ---- */
'use strict';
/* Sagu - traeet i sidebaren og den hybride editor.
 *
 * Editorens model, som er hele F1:
 *
 *   Markdown ER noten. Visningen er renderet; klikker man i et afsnit, bliver
 *   PRAECIS det afsnit til et raat markdown-felt, og resten af noten bliver
 *   staaende renderet. Der er ingen konvertering nogen steder - feltet
 *   indeholder de linjer, der staar i databasen, og de skrives tilbage paa
 *   samme plads.
 *
 * Det er derfor `saguMarkdown.blokke()` giver linjenumre: uden dem ville man
 * skulle gaette, hvor et afsnit begynder, og et gem ville roere hele noten. */

const editor = {
  // Den note, der er INDLAEST. Ikke den, der er markeret i traeet - det er to
  // forskellige tilstande, og at blande dem er den klassiske fejl: markerer
  // man en raekke og giver editoren det lette listeobjekt, ser den samme id
  // og tegner aldrig den fulde note (Verdandes spec).
  note: null,
  indlaeser: null,        // id'et, der er paa vej ind
  aabenBlok: null,        // linjenummeret paa den blok, der redigeres raat
  gemTimer: null,
  gemmer: false,
  // F15: rettelsen ligger i koen og venter paa net.
  parkeret: false,
  // Hvor markoeren skal staa, naar naeste blok aabnes ('start' | null).
  markoerTil: null,
  // F33: har man selv bedt om at se blokken som markdown? Gaelder KUN den
  // blok, der staar aaben - se `aabnBlok`.
  raaBlok: false,
  /*
   * F34: har man bedt om at se HELE noten som markdown?
   *
   * »Mulighed for at lave hele noten til Markdown og ikke kun sektionen naar
   * MD knappen benyttes« (Andreas, 2026-09-10).
   *
   * Den staar ved siden af `raaBlok` og ikke i stedet for: der er to
   * spoergsmaal, ikke ét. `raaBlok` er FORMEN (markdown eller ej), den her er
   * OMFANGET (denne blok eller hele noten) - og de kan slaas til og fra hver
   * for sig. Begge doer, naar noten lukkes: det er et valg for lige nu, ikke
   * en indstilling. Indstillingen findes allerede og hedder `editWhole`.
   */
  raaNote: false,
  beskidt: false,
  sidstGemt: 0,
  konflikt: null,
  /*
   * Foldningen LAESES her, ikke bare skrives.
   *
   * `laesFoldede()` fandtes, men blev aldrig kaldt: hver eneste foldning blev
   * skrevet trofast i localStorage og aldrig hentet frem igen. Det saa
   * rigtigt ud, saa laenge man blev paa siden, og var vaek ved naeste
   * genindlaesning - en indstilling, appen lod som om den huskede.
   *
   * Fundet, fordi de nyfoldede notesboeger stod aabne igen efter en
   * genindlaesning (Andreas, 2026-08-21).
   */
  foldede: laesFoldede(),
};

/* ------------------------------------------------------------- foldning */

/*
 * Foldede grene bliver i localStorage med vilje: hvor meget af traeet man vil
 * se ad gangen afhaenger af skaermens stoerrelse, saa det hoerer til ENHEDEN
 * og ikke til brugeren. Sorterings- og visningsvalg hoerer derimod til
 * kontoen (RUNE-ERFARINGER, tovo v11) - saa spoerg for hvert af dem.
 */
function laesFoldede() {
  try {
    const raa = localStorage.getItem('sagu_foldede');
    return new Set(raa ? JSON.parse(raa) : []);
  } catch { return new Set(); }
}

/*
 * Noeglen til hele notesbogs-sektionens foldning.
 *
 * Den ligger i det SAMME saet som de enkelte boeger (`editor.foldede`), saa
 * der kun er én mekanik og ét sted, valget gemmes - to maader at folde paa i
 * samme app er to steder at rette, naeste gang en af dem skal aendres
 * (RUNE-ERFARINGER, tovo v11).
 *
 * Sektionen husker desuden bøgernes egen foldning: den, der har foldet et
 * undertrae ud inde i en bog, skal have det, som han forlod det.
 */
const SEKTION_BOEGER = 'sektion:notebooks';

/** Samme mekanik for de loese noter - ét saet, ét sted det gemmes. */
const SEKTION_LOESE = 'sektion:loose';

/*
 * Grenens navn ÉT sted. Det staar baade i traeets raekke og i broedkrummen
 * over en note uden bog, og to afskrifter er to navne at laere den dag, den
 * ene bliver rettet.
 */
const LOESE_NAVN = 'Not in a notebook';

/*
 * Notens to bilag - vedhaeftninger og kommentarer - i det SAMME saet.
 *
 * »Kan du lave saa Attachments og comments kan foldes sammen. Men skal vise
 * hvor mange der er« (Andreas, 2026-08-25). De ligger under noten og skubber
 * hinanden ned; med tre skaermbilleder paa er kommentarfeltet ude af syne.
 *
 * De starter FOLDET UD - som i dag. Andreas bad om at kunne folde dem, ikke
 * om at faa dem gemt vaek, og at skjule hans kommentarer uden at spoerge er
 * ikke en foldeknap, det er en aendring han ikke bad om. Folder han dem
 * sammen én gang, bliver de det.
 *
 * Det giver samtidig ÉN betydning i saettet: at staa i `editor.foldede`
 * betyder foldet - praecis som for notesboegerne. Skulle de starte foldet,
 * skulle noeglen betyde det modsatte, og saa var der to konventioner i samme
 * saet at tage fejl af.
 *
 * Antallet staar paa knappen, saa man ved, hvad man folder ud - samme grund
 * som fillisten i indstillingerne (v15) og wikiens navigation.
 *
 * Valget er GLOBALT og ikke pr. note. Den, der aldrig kigger paa
 * vedhaeftninger, skal ikke folde dem sammen én gang pr. note; og den, der
 * altid vil se dem, skal ikke folde dem ud igen hver gang. Samtidig loeser
 * det, at begge afsnit tegnes om under brug - en ny kommentar tegner
 * afsnittet forfra, og uden en husket tilstand ville det klappe i, hver gang
 * man skrev noget.
 */
const BILAG_FILER = 'bilag:files';
const BILAG_KOM = 'bilag:comments';
const BILAG_DODA = 'bilag:doda';

/** Er bilaget foldet ud? */
function bilagAabent(noegle) {
  return !editor.foldede.has(noegle);
}

/**
 * Bind et `<details>` op, saa dets tilstand overlever en optegning.
 *
 * `toggle` og ikke et klik paa `summary`: browseren aabner ogsaa med
 * mellemrum og Enter, og et klik-lytter ville gaa glip af dem.
 */
function bindBilagsfold(host, noegle) {
  const d = host && host.querySelector('details.bilagfold');
  if (!d) return;
  d.addEventListener('toggle', () => {
    if (d.open) editor.foldede.delete(noegle);
    else editor.foldede.add(noegle);
    gemFoldede();
  });
}

/**
 * Er ALLE notesboeger foldet sammen?
 *
 * Knappen skal sige, hvad den GOER - ikke hvad tilstanden er. To modsatte
 * konventioner side om side er det, der goer en omskifter uforstaaelig
 * (RUNE-ERFARINGER, tovo v9).
 */
function altFoldet(boeger) {
  return boeger.length > 0 && boeger.every((b) => editor.foldede.has(b.id));
}

/**
 * Folder alle notesboeger sammen - eller ud igen.
 *
 * To forskellige oensker, to forskellige knapper: sektionens overskrift
 * gemmer HELE listen vaek, mens denne beholder bognavnene og lukker deres
 * sider. Kun BOEGERNE roeres; den, der har foldet et undertrae ud inde i en
 * bog, skal have det, som han forlod det.
 */
function saetAlleFoldede(fold) {
  for (const b of state.notebooks || []) {
    if (fold) editor.foldede.add(b.id);
    else editor.foldede.delete(b.id);
  }
  gemFoldede();
  tegnTrae();
}

function gemFoldede() {
  try { localStorage.setItem('sagu_foldede', JSON.stringify([...editor.foldede])); } catch { /* privat */ }
}

/*
 * ── En notesbog, man ikke har set foer, starter FOLDET ─────────────────────
 *
 * Med syv boeger og tredive importerede sider er sidebaren en mur, foerste
 * gang man aabner appen paa en ny skaerm. Andreas bad om det modsatte
 * udgangspunkt: alt lukket, saa man selv folder ud, hvad man skal bruge
 * (2026-08-21).
 *
 * Det naive var at folde alle boeger ved hver indlaesning. Men saettet
 * husker de FOLDEDE, saa en bog, man har aabnet med vilje, ville blive
 * lukket igen ved naeste besoeg - appen ville glemme et valg, brugeren har
 * truffet, og det er vaerre end en lang liste.
 *
 * Derfor huskes ogsaa, hvilke boeger vi har SET. Er en bog kendt, staar
 * brugerens valg; er den ny, folder vi den. Saa gaelder reglen ogsaa den
 * bog, en import lige har lagt ind.
 */
const SETE_NOEGLE = 'sagu_sete_boeger';

function laesSete() {
  try { return new Set(JSON.parse(localStorage.getItem(SETE_NOEGLE) || '[]')); } catch { return new Set(); }
}

/**
 * Folder de notesboeger sammen, vi ikke har moedt foer.
 *
 * @returns {boolean} true, hvis noget blev foldet - saa kalderen ved, om
 *                    traeet skal tegnes om.
 */
function foldNyeBoeger() {
  const sete = laesSete();
  let aendret = false;
  for (const b of state.notebooks || []) {
    if (sete.has(b.id)) continue;
    sete.add(b.id);
    editor.foldede.add(b.id);
    aendret = true;
  }
  if (aendret) {
    try { localStorage.setItem(SETE_NOEGLE, JSON.stringify([...sete])); } catch { /* privat */ }
    gemFoldede();
  }
  return aendret;
}

/** En bog, brugeren selv har lavet, skal staa aaben - han skal jo bruge den. */
function markerSetOgAaben(id) {
  const sete = laesSete();
  sete.add(id);
  try { localStorage.setItem(SETE_NOEGLE, JSON.stringify([...sete])); } catch { /* privat */ }
  editor.foldede.delete(id);
  gemFoldede();
}

/* --------------------------------------------------------------- traeet */

async function hentTrae() {
  try {
    const d = await api('GET', '/api/v1/tree');
    state.notebooks = d.notebooks;
    state.tree = d.notes;
    foldNyeBoeger();
    // Kun her, hvor hentningen LYKKEDES - se ryddNoteFaner().
    ryddNoteFaner();
  } catch (ex) {
    if (ex.status !== 401) toast(ex.message);
    state.tree = state.tree || [];
  }
}

/**
 * Vis en notesbog i sidebaren: fold den ud, og rul den frem.
 *
 * Bogens egen foldning er ikke nok - er HELE sektionen foldet sammen
 * (`SEKTION_BOEGER`), er bogen der stadig ikke. To foldninger, ét ønske.
 *
 * `bogId` kan også være `SEKTION_LOESE` - »Not in a notebook« er den gren,
 * en note uden bog hører til.
 *
 * Der rulles KUN i sidebaren, som har sin egen rullekasse. `scrollIntoView()`
 * ville tage vinduet med og kaste én ned i noten, man netop står i.
 */
function visBogITraeet(bogId) {
  // Den loese gren er ikke en bog og ligger UDEN for notesbogs-sektionen -
  // dens fold er derfor den eneste, der skal aabnes.
  const loes = bogId === SEKTION_LOESE;
  const varFoldet = editor.foldede.has(bogId) || (!loes && editor.foldede.has(SEKTION_BOEGER));
  if (!loes) editor.foldede.delete(SEKTION_BOEGER);
  editor.foldede.delete(bogId);
  if (varFoldet) gemFoldede();
  tegnTrae();
  // Paa en telefon ligger sidebaren bag menuknappen - ellers aabner man en
  // bog, man ikke kan se. Det samme gaelder en sidebar, der er foldet vaek
  // paa en stor skaerm: dér er den ogsaa et overlay.
  if (smalSkaerm() || document.body.classList.contains('navskjult')) {
    document.body.classList.add('navopen');
  }
  const raekke = document.querySelector(loes
    ? '.tree-row.book[data-loeseraekke]' : `.tree-row.book[data-bograekke="${bogId}"]`);
  const skaerm = document.querySelector('.sidebar');
  if (!raekke || !skaerm) return;
  const r = raekke.getBoundingClientRect();
  const s = skaerm.getBoundingClientRect();
  if (r.top < s.top + 8) skaerm.scrollTop += r.top - s.top - 8;
  else if (r.bottom > s.bottom - 8) skaerm.scrollTop += r.bottom - s.bottom + 8;
  // Et kort glimt, saa oejet finder raekken. Var bogen allerede foldet ud og
  // synlig, er glimtet det eneste, der sker - uden det ligner knappen doed.
  raekke.classList.add('fremhaevet');
  setTimeout(() => raekke.classList.remove('fremhaevet'), 1200);
}

/** Boern af én foraelder, i den raekkefoelge brugeren har sat. */
function boernAf(foraelderId, notesbogId) {
  return (state.tree || []).filter((n) => n.parentId === foraelderId
    && (foraelderId !== null || n.notebookId === notesbogId));
}

function traeHtml() {
  const boeger = state.notebooks || [];
  const loese = boernAf(null, null);

  const gren = (note, dybde) => {
    const boern = boernAf(note.id, null);
    const foldet = editor.foldede.has(note.id);
    const aktiv = editor.note && editor.note.id === note.id;
    const markeret = valgte.has(note.id);
    return `<div class="tree-row${aktiv ? ' on' : ''}${markeret ? ' valgt' : ''}" data-raekke="${esc(note.id)}"
        style="padding-left:${8 + dybde * 14}px">
        ${boern.length
    ? `<button class="tree-fold${foldet ? '' : ' open'}" data-fold="${esc(note.id)}"
           aria-label="${foldet ? 'Expand' : 'Collapse'}">${icon('caret', 12)}</button>`
    : '<span class="tree-fold empty"></span>'}
        <button class="tree-name" data-note="${esc(note.id)}" title="${esc(note.title || 'Untitled')}">
          ${note.icon ? `<span class="tree-icon">${esc(note.icon)}</span>` : ''}
          <span>${esc(note.title || 'Untitled')}</span></button>
        <button class="tree-add" data-sub="${esc(note.id)}" aria-label="New subpage"
          title="New subpage">${icon('plus', 13)}</button>
      </div>
      ${foldet ? '' : boern.map((b) => gren(b, dybde + 1)).join('')}`;
  };

  const bogHtml = (b) => {
    const foldet = editor.foldede.has(b.id);
    const boern = boernAf(null, b.id);
    return `<div class="tree-book${foldet ? '' : ' open'}">
        <div class="tree-row book" data-bograekke="${esc(b.id)}">
          <button class="tree-fold${foldet ? '' : ' open'}" data-fold="${esc(b.id)}"
            aria-label="${foldet ? 'Expand' : 'Collapse'}">${icon('caret', 12)}</button>
          <button class="tree-ikonknap" data-bogikon="${esc(b.id)}"
            aria-label="Pick an icon">${esc(b.icon || '📓')}</button>
          <button class="tree-name" data-book="${esc(b.id)}" title="${esc(b.name)}">
            <span>${esc(b.name)}</span></button>
          ${b.starred ? `<span class="tree-stjerne" title="Starred">${icon('stjerneFuld', 12)}</span>` : ''}
          <button class="tree-del${b.published ? ' paa' : ''}" data-udgivbog="${esc(b.id)}"
            data-navn="${esc(b.name)}"
            aria-label="${b.published ? 'Published on the web' : 'Publish this notebook'}"
            title="${b.published ? 'Published on the web — open the settings' : 'Publish this notebook'}"
            >${icon('globe', 13)}</button>
          <button class="tree-add" data-in="${esc(b.id)}" aria-label="New note here"
            title="New note here">${icon('plus', 13)}</button>
          <button class="tree-add" data-bogmenu="${esc(b.id)}" data-navn="${esc(b.name)}"
            aria-label="More" title="Star, rename or delete">${icon('dots', 13)}</button>
        </div>
        ${foldet ? '' : boern.map((x) => gren(x, 1)).join('')}
      </div>`;
  };

  /*
   * Sektionens egen overskrift med en fold.
   *
   * Med tredive importerede notesboeger er sidebaren en mur, og der er ingen
   * vej til at lukke den samlet. Overskriften folder HELE sektionen - det er
   * ét klik i stedet for tredive, og det er den vane, resten af familien har
   * (Andreas, 2026-08-21).
   */
  const sektionFoldet = editor.foldede.has(SEKTION_BOEGER);
  return `<div class="tree">
      <div class="tree-sektion">
        <button class="tree-sektion-navn" data-fold="${SEKTION_BOEGER}"
          aria-expanded="${sektionFoldet ? 'false' : 'true'}"
          title="${sektionFoldet ? 'Show the notebooks' : 'Fold the notebooks away'}">
          <span class="tree-fold${sektionFoldet ? '' : ' open'}">${icon('caret', 12)}</span>
          <span>Notebooks</span>
          ${boeger.length ? `<span class="tree-sektion-tal">${boeger.length}</span>` : ''}
        </button>
        ${boeger.length > 1 && !sektionFoldet ? `<button class="tree-sektion-add" id="foldAlle"
          aria-label="${altFoldet(boeger) ? 'Open every notebook' : 'Fold every notebook'}"
          title="${altFoldet(boeger) ? 'Open every notebook' : 'Fold every notebook'}">${
  icon(altFoldet(boeger) ? 'udfold' : 'fold', 13)}</button>` : ''}
        <button class="tree-sektion-add" id="nyBogHer" aria-label="New notebook"
          title="New notebook">${icon('plus', 13)}</button>
      </div>
      ${sektionFoldet ? '' : boeger.map(bogHtml).join('')}
      ${sektionFoldet || !loese.length ? '' : (() => {
    /*
     * »Not in a notebook« kan foldes som alt andet i traeet.
     *
     * Den var den ENESTE raekke uden en fold, og med tredive loese noter er
     * den en mur under boegerne. Valget gemmes samme sted som alle de andre
     * foldninger - to maader at folde paa i samme app er to steder at rette
     * (RUNE-ERFARINGER, tovo v11).
     */
    const foldet = editor.foldede.has(SEKTION_LOESE);
    /*
     * `data-loeseraekke` og IKKE `data-bograekke`: krummen skal kunne finde
     * raekken, men et traek, der slippes her, ville ellers forsoege at flytte
     * noten ned i en notesbog, der hedder »sektion:loose« (se bindTraeTraek).
     */
    return `<div class="tree-book${foldet ? '' : ' open'}">
        <div class="tree-row book" data-loeseraekke="1">
          <button class="tree-fold${foldet ? '' : ' open'}" data-fold="${SEKTION_LOESE}"
            aria-label="${foldet ? 'Expand' : 'Collapse'}">${icon('caret', 12)}</button>
          <button class="tree-name meta" data-fold="${SEKTION_LOESE}"
            title="${LOESE_NAVN}"><span>${LOESE_NAVN}</span></button>
          ${foldet ? `<span class="tree-antal">${loese.length}</span>` : ''}
        </div>
        ${foldet ? '' : loese.map((x) => gren(x, 1)).join('')}</div>`;
  })()}
      <div class="tree-actions">
        <button class="btn ghost" id="nyNoteTop">${icon('plus', 14)} New note</button>
        <button class="btn ghost" id="dagensNote" title="A new quick note in Quicknotes (T)">${icon('kalender', 14)} Quick note</button>
        <button class="btn ghost" id="fraSkabelon">${icon('skabelon', 14)} From template</button>
        <button class="btn ghost" id="nyBogTop">${icon('book', 14)} New notebook</button>
      </div>
    </div>`;
}

/*
 * Notesbogens menu: stjerne, omdoeb og slet.
 *
 * Stjernen bor HER og ikke som en knap i raekken (Andreas, 2026-09-13):
 * raekken har allerede globus, plus og prikker, og en bog stjernes én gang -
 * den skal ikke fylde i sidebaren hver dag. En stjernet bog laegger sig
 * oeverst i listen; det goer serveren (`hentNotesboeger`).
 *
 * Serveren har kunnet begge dele siden F1 (`PATCH` og `DELETE` paa
 * `/api/v1/notebooks/:id`) - der var bare ingen vej derhen i fladen. Andreas
 * spurgte, hvordan man sletter en notesbog, og det korte svar var »det kan du
 * ikke« (2026-08-21). **En rute uden en knap er ikke en funktion.**
 */
function visBogMenu(anker, id, navn) {
  const gammel = document.getElementById('bogMenu');
  if (gammel) { gammel.remove(); return; }
  const raekke = anker.closest('.tree-row');
  if (!raekke) return;

  const host = document.createElement('div');
  host.className = 'usermenu notemenu';
  host.id = 'bogMenu';
  const stjernet = !!((state.notebooks || []).find((b) => b.id === id) || {}).starred;
  host.innerHTML = `
    <button class="usermenu-item" data-do="stjerne">${icon(stjernet ? 'stjerneFuld' : 'stjerne', 16)}<span>${
  stjernet ? 'Remove star' : 'Star this notebook'}</span></button>
    <button class="usermenu-item" data-do="navn">${icon('notes', 16)}<span>Rename…</span></button>
    <button class="usermenu-item" data-do="bog-udgiv">${icon('globe', 16)}<span>Publish this notebook</span></button>
    <button class="usermenu-item" data-do="flet">${icon('ind', 16)}<span>Merge into another…</span></button>
    <button class="usermenu-item danger" data-do="slet">${icon('trash', 16)}<span>Move to trash</span></button>`;
  raekke.appendChild(host);

  const luk = () => host.remove();
  host.querySelectorAll('[data-do]').forEach((el) => {
    el.addEventListener('click', async (e) => {
      e.stopPropagation();
      const hvad = el.dataset.do;
      luk();
      try {
        if (hvad === 'stjerne') {
          await api('PATCH', `/api/v1/notebooks/${id}`, { starred: !stjernet });
        } else if (hvad === 'navn') {
          const nyt = prompt('Name of the notebook', navn);
          if (nyt === null || !nyt.trim()) return;
          await api('PATCH', `/api/v1/notebooks/${id}`, { name: nyt.trim() });
        } else if (hvad === 'bog-udgiv') {
          visUdgivPanel({ slags: 'bog', id, titel: navn });
          return;
        } else if (hvad === 'flet') {
          visFletRude(id, navn);
          return;
        } else if (hvad === 'slet') {
          /*
           * Sig HVOR MANGE noter der foelger med.
           *
           * En notesbog er ikke tom, og »slet notesbogen?« lyder som om det
           * kun er selve bogen. Noterne gaar i papirkurven SAMMEN med den og
           * kan gendannes sammen med den - men det skal staa der, foer man
           * trykker, ikke bagefter.
           */
          const antal = (state.tree || []).filter((n) => n.notebookId === id).length;
          const spoergsmaal = antal
            ? `Move “${navn}” and its ${antal} note${antal === 1 ? '' : 's'} to the trash?\n\n`
              + 'They can be restored together from the trash.'
            : `Move “${navn}” to the trash?`;
          if (!confirm(spoergsmaal)) return;
          const d = await api('DELETE', `/api/v1/notebooks/${id}`);
          toast(d.notes
            ? `Notebook and ${d.notes} note${d.notes === 1 ? '' : 's'} moved to the trash.`
            : 'Notebook moved to the trash.');
          // Stod man i en note fra bogen, er den vaek nu.
          if (editor.note && editor.note.notebookId === id) gaaTil('notes');
        }
        await hentTrae();
        await hentState();
        tegnTrae();
        opdaterNav();
      } catch (ex) { toast(ex.message); }
    });
  });

  setTimeout(() => {
    document.addEventListener('click', function udenfor(e) {
      if (host.isConnected && !host.contains(e.target) && e.target !== anker) {
        luk();
        document.removeEventListener('click', udenfor);
      }
    });
  }, 0);
}

/* ------------------------------------------- markering af flere noter (F26)
 *
 * »kan du lave saa man kan markere flere noter i venstre side. saa man fx kan
 * flytte flere noter paa en gang?« (Andreas, 2026-09-01).
 *
 * ── Hvorfor ⌘/Ctrl-klik og ikke afkrydsningsfelter ────────────────────────
 *
 * Et felt pr. raekke ville staa fremme i sidebaren hele tiden - i en liste med
 * 945 noter er det 945 felter, man ikke bruger. ⌘-klik er den gestus, enhver
 * filliste bruger, og den koster ingen pixels, foer man tager den i brug.
 *
 * Prisen er, at den ikke findes paa touch. Derfor: **det foerste ⌘-klik
 * taender en markerings-tilstand**, og saa vaelger et almindeligt klik til og
 * fra, saa laenge der er noget markeret. Paa en telefon kan man ikke starte
 * den - og dét er en aaben ende, ikke en loesning. Den staar skrevet ned.
 *
 * ── Hvorfor markeringen ikke overlever en optegning af traeet ─────────────
 *
 * Den goer den. `valgte` er et Set uden for optegningen, og hver raekke faar
 * sin klasse ved tegningen. Ellers ville en flytning - som netop tegner
 * traeet om - rydde markeringen midt i, at man arbejdede med den.
 */
const valgte = new Set();

/** Er der en markering i gang? */
function harValgte() { return valgte.size > 0; }

function ryddValgte() {
  if (!valgte.size) return;
  valgte.clear();
  tegnTrae();
}

/**
 * Skifter markeringen paa én note.
 *
 * `shift` tager spannet fra den sidst markerede - som i enhver anden liste.
 * Raekkefoelgen er den, TRAEET viser, ikke den, noterne blev lavet i: man
 * peger paa to raekker paa skaermen og mener alt imellem dem.
 */
let sidstValgt = null;
function skiftValgt(id, medShift) {
  const raekker = [...document.querySelectorAll('#treeHost [data-note]')]
    .map((el) => el.dataset.note);
  if (medShift && sidstValgt && raekker.includes(sidstValgt) && raekker.includes(id)) {
    const a = raekker.indexOf(sidstValgt);
    const b = raekker.indexOf(id);
    for (const n of raekker.slice(Math.min(a, b), Math.max(a, b) + 1)) valgte.add(n);
  } else if (valgte.has(id)) {
    valgte.delete(id);
  } else {
    valgte.add(id);
  }
  sidstValgt = id;
  tegnTrae();
}

/**
 * Baandet over traeet: hvor mange, og hvad man kan goere.
 *
 * Det staar OVER listen og ikke som en svaevende bjaelke: sidebaren er smal,
 * og en bjaelke hen over den ville daekke netop de raekker, man er ved at
 * vaelge.
 */
function valgtBaandHtml() {
  if (!harValgte()) return '';
  return `<div class="valgtbaand">
      <span class="valgtbaand-tal">${valgte.size} selected</span>
      <button class="btn ghost" id="valgtFlyt">Move…</button>
      <button class="linkbtn" id="valgtRyd">Clear</button>
    </div>`;
}

function bindValgtBaand(host) {
  const flyt = host.querySelector('#valgtFlyt');
  if (flyt) flyt.addEventListener('click', () => visFlytMangeRude());
  const ryd = host.querySelector('#valgtRyd');
  if (ryd) ryd.addEventListener('click', () => ryddValgte());
}

/** Ruden: hvor skal de hen? */
function visFlytMangeRude() {
  const ider = [...valgte];
  if (!ider.length) return;
  const boeger = state.notebooks || [];
  const host = document.createElement('div');
  host.className = 'modal';
  host.id = 'flytMangeRude';
  host.innerHTML = `<div class="modal-kort">
      <div class="modal-top">
        <h2>Move ${ider.length} note${ider.length === 1 ? '' : 's'}</h2>
        <button class="iconbtn" id="fmLuk" aria-label="Close">${icon('luk', 16)}</button>
      </div>
      <div class="modal-krop">
        <p class="meta saetning">Subpages come along. Is a page and its own subpage both
        selected, only the page moves — the subpage follows it, so the branch stays whole.</p>
        <label class="field"><span>Notebook</span>
          <select class="input" id="fmBog">
            <option value="">No notebook</option>
            ${boeger.map((b) => `<option value="${esc(b.id)}">${esc(b.name)}</option>`).join('')}
          </select></label>
        <div class="btnrow" style="margin-top:16px">
          <button class="btn primary" id="fmGem">Move</button>
        </div>
      </div>
    </div>`;
  document.body.appendChild(host);

  const luk = () => { host.remove(); document.removeEventListener('keydown', paaTast); };
  const paaTast = (e) => { if (e.key === 'Escape') { e.preventDefault(); luk(); } };
  document.addEventListener('keydown', paaTast);
  host.querySelector('#fmLuk').addEventListener('click', luk);
  host.addEventListener('click', (e) => { if (e.target === host) luk(); });

  host.querySelector('#fmGem').addEventListener('click', async () => {
    const bog = host.querySelector('#fmBog').value || null;
    const navn = bog ? (boeger.find((b) => b.id === bog) || {}).name : 'no notebook';
    try {
      const r = await api('POST', '/api/v1/notes/move', { ids: ider, notebookId: bog });
      luk();
      valgte.clear();
      toast(r.skipped
        ? `${r.moved} moved to “${navn}” — ${r.skipped} came along as `
          + `${r.skipped === 1 ? 'a subpage' : 'subpages'}.`
        : `${r.moved} note${r.moved === 1 ? '' : 's'} moved to “${navn}”.`);
      await hentTrae();
      await hentState();
      tegnTrae();
      opdaterNav();
      // Stod man i en af dem, skal broedkrummerne vise den nye bog.
      if (editor.note && ider.includes(editor.note.id)) await aabnNote(editor.note.id, true);
    } catch (ex) { toast(ex.message); }
  });
}

/* ---------------------------------------- dato- og tidsgenveje (F27)
 *
 * »Jeg vil gerne have en shortcut til at kunne skrive dd-mm-yyyy og hh:mm«
 * (Andreas, 2026-09-02). Han valgte praefiks-formen frem for bare ord.
 *
 * ── Hvorfor et praefiks og ikke bare »dmy« ───────────────────────────────
 *
 * Fordi `dmy` og `hhmm` ogsaa er noget, man kan komme til at skrive - i en
 * note om datoformater, i et kodeeksempel, midt i et ord. En erstatning, der
 * slaar til uden at man bad om det, er vaerre end ingen genvej: man opdager
 * den foerst, naar teksten er forkert.
 *
 * `/` kan ikke rammes ved et uheld midt i et ord, fordi den kun taeller ved
 * starten af en linje eller efter et mellemrum.
 *
 * ── Hvorfor den udloeser med det samme ───────────────────────────────────
 *
 * Alternativet var at vente paa mellemrum eller Enter. Men det, Andreas
 * skriver, er linjer som »01.09.2026, 08.21 : Colestyramin 4g« - dato,
 * komma, tid. Skulle hver genvej afsluttes med et mellemrum, ville han faa et
 * mellemrum, han ikke bad om, lige dér hvor kommaet skal staa.
 *
 * Prisen er, at man ikke kan skrive `/dmy` bogstaveligt i en note. Det er en
 * pris, der er vaerd at betale for to tegn faerre pr. linje, og der er en vej
 * udenom: skriv det i en kodestump.
 */
const TEKSTGENVEJE = [
  {
    ord: '/dmy',
    navn: 'Today’s date',
    eksempel: '02-09-2026',
    lav: (d) => `${String(d.getDate()).padStart(2, '0')}-${
      String(d.getMonth() + 1).padStart(2, '0')}-${d.getFullYear()}`,
  },
  {
    ord: '/hhmm',
    navn: 'The time now',
    eksempel: '14:32',
    lav: (d) => `${String(d.getHours()).padStart(2, '0')}:${
      String(d.getMinutes()).padStart(2, '0')}`,
  },
  /*
   * Begge dele paa én gang.
   *
   * Formen er den, registreringslinjerne faktisk har: dato, komma, tid -
   * »02-09-2026, 07:18 : Colestyramin 4g«. To genveje pr. linje bliver til én.
   *
   * Den hedder `/now` og ikke `/nu`: interfacet er engelsk (CLAUDE.md), og
   * `/nu` var mit danske ord i et tilbud, ikke et oenske. `/dmy` og `/hhmm`
   * er engelske forkortelser, og den tredje skal laeses i samme sprog.
   *
   * Den bygges af de TO ovenfor frem for at formatere forfra - saa kan de tre
   * ikke komme til at vise forskellige datoer, den dag formatet aendres.
   */
  {
    ord: '/now',
    navn: 'Date and time',
    eksempel: '02-09-2026, 14:32',
    lav: (d) => `${TEKSTGENVEJE[0].lav(d)}, ${TEKSTGENVEJE[1].lav(d)}`,
  },
];

/**
 * Bytter en genvej ud, hvis markoeren staar lige efter én.
 *
 * Returnerer sandt, hvis der blev byttet - saa kalderen ved, at feltet har
 * aendret sig og skal skrives tilbage.
 *
 * Erstatningen sker med `setRangeText`, ikke ved at saette `value`: den
 * bevarer browserens EGEN fortrydelseshistorik, saa ⌘Z tager genvejen tilbage
 * i stedet for at rulle hele afsnittet tilbage.
 */
function byttedeTekstgenvej(felt) {
  const pos = felt.selectionStart;
  if (pos !== felt.selectionEnd) return false;
  const foer = felt.value.slice(0, pos);
  for (const g of TEKSTGENVEJE) {
    if (!foer.endsWith(g.ord)) continue;
    // Kun ved linjestart eller efter et mellemrum - ellers rammer den midt i
    // et ord som `og/dmy`.
    const tegnFoer = foer[foer.length - g.ord.length - 1];
    if (tegnFoer !== undefined && !/\s/.test(tegnFoer)) continue;
    const start = pos - g.ord.length;
    try {
      felt.setRangeText(g.lav(new Date()), start, pos, 'end');
    } catch {
      // Uden setRangeText: bytt i strengen. Fortrydelsen bliver grovere.
      const ny = felt.value.slice(0, start) + g.lav(new Date()) + felt.value.slice(pos);
      const nyPos = start + g.lav(new Date()).length;
      felt.value = ny;
      felt.setSelectionRange(nyPos, nyPos);
    }
    return true;
  }
  return false;
}

function bindTrae() {
  const host = document.getElementById('treeHost');
  if (!host) return;
  bindTraeTraek(host);

  host.querySelectorAll('[data-udgivbog]').forEach((el) => {
    el.addEventListener('click', (e) => {
      // Raekken aabner bogen ved klik; knappen goer noget andet.
      e.stopPropagation();
      visUdgivPanel({ slags: 'bog', id: el.dataset.udgivbog, titel: el.dataset.navn });
    });
  });

  const foldKnap = document.getElementById('foldAlle');
  if (foldKnap) {
    foldKnap.addEventListener('click', (e) => {
      // Knappen ligger inde i sektionsoverskriften, som selv folder ved klik.
      e.stopPropagation();
      saetAlleFoldede(!altFoldet(state.notebooks || []));
    });
  }

  host.querySelectorAll('[data-fold]').forEach((el) => {
    el.addEventListener('click', () => {
      const id = el.dataset.fold;
      if (editor.foldede.has(id)) editor.foldede.delete(id);
      else editor.foldede.add(id);
      gemFoldede();
      tegnTrae();
    });
  });

  host.querySelectorAll('[data-note]').forEach((el) => {
    el.addEventListener('click', (e) => {
      /*
       * ⌘/Ctrl vaelger, shift tager spannet - og naar der ALLEREDE er en
       * markering i gang, vaelger et almindeligt klik ogsaa til og fra.
       *
       * Den sidste del er udtrykkeligt oensket: »det kraever ikke at jeg
       * benytter command ... hvilket ogsaa er det jeg oensker« (Andreas,
       * 2026-09-01). Jeg havde lige fjernet den med den begrundelse, at ét
       * fejlramt ⌘-klik saa laaser den primaere handling - at aabne en note.
       * Den indvending var teoretisk; hans brug er det ikke.
       *
       * Men laasen SKAL kunne aabnes uden at lede: derfor rydder **Escape**
       * markeringen, og »Clear« staar i baandet. Uden en vej ud ville et
       * uheld koste én en rundtur gennem sidebaren for at finde knappen.
       */
      if (e.metaKey || e.ctrlKey || e.shiftKey || harValgte()) {
        e.preventDefault();
        skiftValgt(el.dataset.note, e.shiftKey);
        return;
      }
      aabnNote(el.dataset.note);
    });
  });
  bindValgtBaand(host);

  host.querySelectorAll('[data-sub]').forEach((el) => {
    el.addEventListener('click', async (e) => {
      e.stopPropagation();
      await opretOgAaben({ parentId: el.dataset.sub });
    });
  });

  host.querySelectorAll('[data-in]').forEach((el) => {
    el.addEventListener('click', async (e) => {
      e.stopPropagation();
      await opretOgAaben({ notebookId: el.dataset.in });
    });
  });

  host.querySelectorAll('[data-book]').forEach((el) => {
    el.addEventListener('click', () => {
      const id = el.dataset.book;
      // Klikket folder bogen OG goer den til den, Tab i soegefeltet soeger i.
      if (typeof klikPaaBog === 'function') klikPaaBog(id);
      if (editor.foldede.has(id)) editor.foldede.delete(id);
      else editor.foldede.add(id);
      gemFoldede();
      tegnTrae();
    });
  });

  host.querySelectorAll('[data-bogmenu]').forEach((el) => {
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      visBogMenu(el, el.dataset.bogmenu, el.dataset.navn);
    });
  });

  host.querySelectorAll('[data-bogikon]').forEach((el) => {
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      const b = (state.notebooks || []).find((x) => x.id === el.dataset.bogikon);
      visIkonVaelger(el, b && b.icon, async (valgt) => {
        try {
          await api('PATCH', `/api/v1/notebooks/${el.dataset.bogikon}`, { icon: valgt });
          await hentTrae();
          tegnTrae();
        } catch (ex) { toast(ex.message); }
      });
    });
  });

  const nyN = document.getElementById('nyNoteTop');
  if (nyN) nyN.addEventListener('click', () => opretOgAaben({}));
  const dagens = document.getElementById('dagensNote');
  // »Today's note« er blevet til en quicknote (v102) - samme som T og ⌘⌥N.
  if (dagens) dagens.addEventListener('click', () => opretQuicknote());

  const skab = document.getElementById('fraSkabelon');
  if (skab) {
    skab.addEventListener('click', () => {
      const gammel = document.getElementById('skabelonMenu');
      if (gammel) { gammel.remove(); return; }
      const m = document.createElement('div');
      m.className = 'usermenu skabelonmenu';
      m.id = 'skabelonMenu';
      m.innerHTML = SKABELONER.map((x) =>
        `<button class="usermenu-item" data-skab="${esc(x.id)}">${esc(x.navn)}</button>`).join('');
      skab.parentElement.appendChild(m);
      m.querySelectorAll('[data-skab]').forEach((el) => {
        el.addEventListener('click', async () => { m.remove(); await opretFraSkabelon(el.dataset.skab); });
      });
      setTimeout(() => {
        document.addEventListener('click', function udenfor(e) {
          if (m.isConnected && !m.contains(e.target) && !skab.contains(e.target)) {
            m.remove();
            document.removeEventListener('click', udenfor);
          }
        });
      }, 0);
    });
  }

  // To knapper, ÉN handler: plusset i sektionsoverskriften og linjen nederst
  // goer det samme, og skal derfor ikke kunne komme til at goere hver sit.
  [document.getElementById('nyBogTop'), document.getElementById('nyBogHer')].forEach((nyB) => {
    if (!nyB) return;
    nyB.addEventListener('click', async () => {
      const navn = prompt('Name of the notebook');
      if (!navn) return;
      try {
        const d = await api('POST', '/api/v1/notebooks', { name: navn });
        await hentTrae();
        // En bog, man lige har bedt om, skal staa aaben - ellers ser det ud,
        // som om der ikke skete noget.
        if (d && d.notebook) markerSetOgAaben(d.notebook.id);
        tegnTrae();
      } catch (ex) { toast(ex.message); }
    });
  });
}

/* ============================================ traek i traeet (Andreas' oenske)

   »Man skal kunne flytte rundt paa raekkefoelgen af noter med musen.«

   POINTER-events, ikke HTML5 drag & drop: DnD virker ikke paa touch, og
   `pointerdown/move/up` + `setPointerCapture` er de samme paa mus, pen og
   finger (RUNE-ERFARINGER §4, tovo v3).

   Traekket er alligevel kun for MUS og PEN. Paa en telefon ejer fingeren
   rulningen af sidebaren, og et traek, der stjaeler den, goer listen ubrugelig
   - derfor har note-menuen »Move up«/»Move down«, som virker med mus,
   tastatur og tommelfinger (doda F3's regel om at knapper er den ENE loesning,
   der virker alle tre steder). To veje til det samme, ikke to halve.

   Det, der falder, er en SOESKENDE til den raekke, man slipper paa - foer
   eller efter, afgjort af midten. Saa er der ét at forstaa: linjen viser,
   hvor den lander. Slipper man paa en NOTESBOG, flytter noten ind i den. */

const traek = { id: null, fra: null, aktiv: false, x: 0, y: 0, linje: null };

/**
 * Synker den AABNE note med traeet efter en flytning.
 *
 * Traeet hentes friskt, men `editor.note` er et objekt fra et tidligere kald -
 * og broedkrummerne, menuen og »Move to top level« laeser den. Uden det her
 * staar de og siger, hvad der var sandt foer flytningen: menuen tilboed
 * »Make it a subpage of X« igen paa en note, der lige var blevet én.
 */
function synkAabenNote() {
  if (!editor.note) return;
  const frisk = (state.tree || []).find((n) => n.id === editor.note.id);
  if (!frisk) return;
  editor.note.parentId = frisk.parentId;
  editor.note.notebookId = frisk.notebookId;
  tegnSide();
}

/** Noten som `state.tree` kender den. */
function traeNote(id) {
  return (state.tree || []).find((n) => n.id === id) || null;
}

/** Er `maal` en efterkommer af `id`? Man maa ikke slippe en note inde i sig selv. */
function erEfterkommer(id, maal) {
  let p = traeNote(maal);
  for (let i = 0; i < 64 && p; i++) {
    if (p.id === id) return true;
    p = p.parentId ? traeNote(p.parentId) : null;
  }
  return false;
}

function ryddLinje() {
  if (traek.linje) { traek.linje.remove(); traek.linje = null; }
  document.querySelectorAll('.tree-row.drop-i').forEach((el) => el.classList.remove('drop-i'));
}

function visLinje(raekke, efter) {
  ryddLinje();
  const r = raekke.getBoundingClientRect();
  const el = document.createElement('div');
  el.className = 'tree-indsaet';
  el.style.top = `${(efter ? r.bottom : r.top) - 1}px`;
  el.style.left = `${r.left}px`;
  el.style.width = `${r.width}px`;
  document.body.appendChild(el);
  traek.linje = el;
}

/**
 * Skriver den nye raekkefoelge.
 *
 * Foerst en flytning, hvis noten skifter foraelder eller notesbog - ellers
 * ville `reorder` skrive et loebenummer i en gruppe, noten slet ikke er i.
 * Derefter ét `reorder`-kald med HELE soeskendegruppen, saa numrene er
 * 0,1,2,… og ikke et gaet.
 */
async function slipTraek(noteId, maalId, efter) {
  const maal = traeNote(maalId);
  if (!maal) return;
  /*
   * Traekker man en MARKERET note, foelger hele markeringen med - ogsaa her,
   * og ikke kun ved slip paa en notesbog. To slipsteder med hver sin regel er
   * to regler at tage fejl af.
   *
   * De laegges ind i den raekkefoelge, TRAEET viser dem - man har peget paa
   * en stribe raekker og mener den stribe, ikke den, de blev lavet i.
   */
  const flok = traekkerHeleMarkeringen(noteId)
    ? valgteITraeorden().filter((id) => id !== maal.id)
    : [noteId];
  const noter = flok.map(traeNote).filter(Boolean);
  if (!noter.length || noter.some((n) => n.id === maal.id)) return;

  const nyFar = maal.parentId || null;
  const nyBog = maal.notebookId || null;
  const flere = noter.length > 1;
  try {
    for (const note of noter) {
      if ((note.parentId || null) !== nyFar || (note.notebookId || null) !== nyBog) {
        await api('POST', `/api/v1/notes/${note.id}/move`,
          nyFar ? { parentId: nyFar } : { parentId: null, notebookId: nyBog });
      }
    }
    const flytted = new Set(noter.map((n) => n.id));
    const gruppe = (state.tree || [])
      .filter((n) => (n.parentId || null) === nyFar
        && (nyFar !== null || (n.notebookId || null) === nyBog)
        && !flytted.has(n.id));
    let i = gruppe.findIndex((n) => n.id === maal.id);
    if (i < 0) i = gruppe.length - 1;
    gruppe.splice(efter ? i + 1 : i, 0, ...noter);
    await api('POST', '/api/v1/reorder', { kind: 'note', ids: gruppe.map((n) => n.id) });
    if (flere) { valgte.clear(); toast(`${noter.length} notes moved.`); }
    await hentTrae();
    tegnTrae();
    synkAabenNote();
  } catch (ex) { toast(ex.message); }
}

/** Slip paa en notesbog: ind i den, oeverst i traeet. */
/**
 * De markerede noter, i den raekkefoelge TRAEET viser dem - og uden dem, hvis
 * forfader ogsaa er markeret.
 *
 * Den sidste del er den samme regel som paa serveren: `flytNote` tager hele
 * undertraeet med, saa flytter man baade en side og dens underside hver for
 * sig, bliver grenen revet fra hinanden. Her SKAL den ogsaa staa, fordi
 * `slipTraek` ikke gaar gennem bulk-ruten - den bygger sin egen sortering.
 */
function valgteITraeorden() {
  const raekkefoelge = [...document.querySelectorAll('#treeHost [data-note]')]
    .map((el) => el.dataset.note)
    .filter((id) => valgte.has(id));
  const harValgtForfader = (id) => {
    let n = traeNote(id);
    for (let dybde = 0; n && n.parentId && dybde < 64; dybde++) {
      if (valgte.has(n.parentId)) return true;
      n = traeNote(n.parentId);
    }
    return false;
  };
  return raekkefoelge.filter((id) => !harValgtForfader(id));
}

/**
 * Traekker man en MARKERET note, foelger hele markeringen med.
 *
 * Meldt fra brug: »hvis jeg marker flere noter med command og proever at
 * flytte dem ned i en anden notebook, saa flytter den kun en ad gangen«
 * (Andreas, 2026-09-01).
 *
 * v43 gav markeringen en »Move…«-knap og glemte trækket. Det er den samme
 * handling set fra brugerens side - han har markeret tre noter og taget fat i
 * en af dem - saa de to veje skal goere det samme. En markering, der kun
 * gaelder den ene af to veje, er vaerre end ingen markering: man kan ikke se
 * paa skaermen, hvilken vej der taeller.
 */
function traekkerHeleMarkeringen(noteId) {
  return valgte.has(noteId) && valgte.size > 1;
}

async function slipIBog(noteId, bogId) {
  if (traekkerHeleMarkeringen(noteId)) {
    const ider = valgteITraeorden();
    try {
      const r = await api('POST', '/api/v1/notes/move', { ids: ider, notebookId: bogId });
      valgte.clear();
      toast(r.skipped
        ? `${r.moved} moved — ${r.skipped} came along as `
          + `${r.skipped === 1 ? 'a subpage' : 'subpages'}.`
        : `${r.moved} note${r.moved === 1 ? '' : 's'} moved.`);
      await hentTrae();
      tegnTrae();
      synkAabenNote();
    } catch (ex) { toast(ex.message); }
    return;
  }
  const note = traeNote(noteId);
  if (!note || ((note.notebookId || null) === bogId && !note.parentId)) return;
  try {
    await api('POST', `/api/v1/notes/${note.id}/move`, { parentId: null, notebookId: bogId });
    await hentTrae();
    tegnTrae();
    synkAabenNote();
    toast('Moved.');
  } catch (ex) { toast(ex.message); }
}

/** Alle raekker, der ser trukket ud, faar deres udseende tilbage. */
function ryddTraekkes() {
  for (const el of document.querySelectorAll('.tree-row.traekkes')) el.classList.remove('traekkes');
}

function bindTraeTraek(host) {
  host.addEventListener('pointerdown', (e) => {
    // Mus og pen. Fingeren ejer rulningen - se kommentaren oeverst.
    if (e.pointerType === 'touch' || e.button !== 0) return;
    // Knapper i raekken (fold, plus, globus) goer deres eget.
    if (e.target.closest('button') && !e.target.closest('.tree-name')) return;
    const raekke = e.target.closest('.tree-row[data-raekke]');
    if (!raekke) return;
    traek.id = raekke.dataset.raekke;
    traek.fra = raekke;
    traek.aktiv = false;
    traek.x = e.clientX;
    traek.y = e.clientY;
  });

  host.addEventListener('pointermove', (e) => {
    if (!traek.id) return;
    if (!traek.aktiv) {
      // 5 px, saa et almindeligt klik ikke bliver til et traek.
      if (Math.abs(e.clientX - traek.x) + Math.abs(e.clientY - traek.y) < 5) return;
      traek.aktiv = true;
      /*
       * Traekker man en markeret note, skal ALLE de markerede se traukket ud.
       * Ellers ligner det, at man flytter én - og saa er man overrasket, naar
       * tre lander.
       */
      if (traekkerHeleMarkeringen(traek.id)) {
        for (const el of host.querySelectorAll('.tree-row.valgt')) el.classList.add('traekkes');
      } else {
        traek.fra.classList.add('traekkes');
      }
      document.body.classList.add('traekker');
      try { e.target.setPointerCapture(e.pointerId); } catch { /* ligegyldigt */ }
    }
    // elementFromPoint frem for e.target: med pointer capture er target laast
    // til det element, traekket begyndte paa.
    const under = document.elementFromPoint(e.clientX, e.clientY);
    const bog = under && under.closest('.tree-row.book[data-bograekke]');
    if (bog) {
      ryddLinje();
      bog.classList.add('drop-i');
      return;
    }
    const maal = under && under.closest('.tree-row[data-raekke]');
    if (!maal || maal.dataset.raekke === traek.id
      || erEfterkommer(traek.id, maal.dataset.raekke)) { ryddLinje(); return; }
    const r = maal.getBoundingClientRect();
    visLinje(maal, e.clientY > r.top + r.height / 2);
  });

  const slut = async (e) => {
    if (!traek.id) return;
    const varAktiv = traek.aktiv;
    const noteId = traek.id;
    ryddTraekkes();
    document.body.classList.remove('traekker');
    traek.id = null;
    traek.fra = null;
    traek.aktiv = false;
    if (!varAktiv) { ryddLinje(); return; }

    const under = document.elementFromPoint(e.clientX, e.clientY);
    const bog = under && under.closest('.tree-row.book[data-bograekke]');
    const maal = under && under.closest('.tree-row[data-raekke]');
    ryddLinje();
    if (bog) { await slipIBog(noteId, bog.dataset.bograekke); return; }
    if (!maal || maal.dataset.raekke === noteId || erEfterkommer(noteId, maal.dataset.raekke)) return;
    const r = maal.getBoundingClientRect();
    await slipTraek(noteId, maal.dataset.raekke, e.clientY > r.top + r.height / 2);
  };

  host.addEventListener('pointerup', slut);
  host.addEventListener('pointercancel', () => {
    ryddTraekkes();
    document.body.classList.remove('traekker');
    traek.id = null; traek.fra = null; traek.aktiv = false;
    ryddLinje();
  });
}

/**
 * Flytter en note ét trin op eller ned blandt sine soeskende.
 *
 * Den vej, der virker med mus, tastatur OG tommelfinger - traekket er kun for
 * mus og pen (doda F3).
 */
async function flytNoteISort(note, retning) {
  const gruppe = (state.tree || []).filter((n) => (n.parentId || null) === (note.parentId || null)
    && (note.parentId || (n.notebookId || null) === (note.notebookId || null)));
  const i = gruppe.findIndex((n) => n.id === note.id);
  const j = i + retning;
  if (i < 0 || j < 0 || j >= gruppe.length) return;
  const ny = gruppe.slice();
  ny.splice(j, 0, ny.splice(i, 1)[0]);
  try {
    await api('POST', '/api/v1/reorder', { kind: 'note', ids: ny.map((n) => n.id) });
    await hentTrae();
    tegnTrae();
    synkAabenNote();
  } catch (ex) { toast(ex.message); }
}

/** Den soeskende, der staar LIGE FOER noten - den, en indrykning lander under. */
function soeskendeFoer(note) {
  const gruppe = (state.tree || []).filter((n) => (n.parentId || null) === (note.parentId || null)
    && (note.parentId || (n.notebookId || null) === (note.notebookId || null)));
  const i = gruppe.findIndex((n) => n.id === note.id);
  return i > 0 ? gruppe[i - 1] : null;
}

/** Kun traeet gentegnes - ikke skallen, ikke editoren. */
function tegnTrae() {
  const host = document.getElementById('treeHost');
  if (!host) return;
  // Baandet foerst: det siger, hvor mange der er markeret, og staar OVER
  // listen frem for hen over den.
  host.innerHTML = valgtBaandHtml() + traeHtml();
  bindTrae();
}

async function opretOgAaben(felter, valg) {
  try {
    // Svaret INDEHOLDER elementet. At kalde "hent alt igen" bagefter er en
    // ekstra rundtur for noget, man har i haanden (RUNE-ERFARINGER, doda v27).
    const d = await api('POST', '/api/v1/notes', Object.assign({ title: 'Untitled', body: '' }, felter));
    if (felter.parentId) { editor.foldede.delete(felter.parentId); gemFoldede(); }
    // Er der lavet et NYT maerke undervejs, skal listen med - ellers mangler
    // det i »Tags«-skaermen og i autoudfyldningen, til man genindlaeser.
    if (felter.tags && felter.tags.length) {
      try { state.tags = (await api('GET', '/api/v1/state')).tags || state.tags; } catch { /* ligegyldigt */ }
    }
    await hentTrae();
    tegnTrae();
    await aabnNote(d.note.id);
    // En quicknote har allerede sin titel - dér skal man skrive i teksten.
    if (valg && valg.iTeksten) { aabnSidste(); return; }
    const t = document.getElementById('noteTitle');
    if (t) { t.focus(); t.select(); }
  } catch (ex) { toast(ex.message); }
}

/* -------------------------------------------------------------- editoren */

/**
 * Aabner en note.
 *
 * `indlaeser` findes, fordi markeringen og indlaesningen er to forskellige
 * tilstande: klikker man hurtigt paa to noter, maa det foerste svar ikke
 * overskrive det andet.
 */
async function aabnNote(id, tving) {
  /*
   * Luk sidemenuen. HER, og ikke i hvert kaldssted - og FOER den tidlige
   * returnering nedenfor.
   *
   * `gaaTil()` gjorde det allerede for skaermene, men en note aabnes ad
   * mindst seks veje - traeet, favoritterne, sporet, et soegeresultat, et
   * baglaens link og et `[[link]]` i teksten. Paa en telefon ligger menuen
   * hen over noten, saa man valgte en note og saa ... menuen (Andreas,
   * 2026-08-21).
   *
   * Klassen fjernes ubetinget: paa en bred skaerm betyder den ingenting.
   *
   * Og den fjernes FOER vagten mod »samme note igen«. Trykker man paa den
   * note, man allerede staar paa, er oensket stadig at SE den - saa en tidlig
   * returnering, der springer lukningen over, efterlader menuen hen over
   * netop det, man bad om.
   */
  document.body.classList.remove('navopen');
  /*
   * Fanen afgoeres HER, foer vagten (F35): et klik paa den note, man allerede
   * staar i, skal stadig goere dens fane til den aktive. En opfriskning
   * (`tving`) er ikke et skridt og roerer ikke fanerne.
   */
  if (!tving) noteFaneVedAabning(id);
  /*
   * `tving` springer vagten over - og den findes, fordi vagten ellers goer en
   * OPFRISKNING til ingenting.
   *
   * Vagten er rigtig for et klik: trykker man paa den note, man allerede
   * staar paa, skal siden ikke blinke. Men »hent den her note forfra« er
   * netop en anmodning om at gaa udenom, og uden `tving` hentede
   * traek-ned-for-at-opfriske (F19) alt ANDET end den note, man stod og
   * kiggede paa. Den fejl overlevede v14, fordi proeven havde en
   * genindlaesning imellem - saa den nye titel kom derfra og ikke fra
   * trakket (fundet 2026-08-22 ved at sammenligne med doda).
   */
  if (!tving && editor.note && editor.note.id === id && !editor.indlaeser) return;
  /*
   * Husk hvor vi stod - FOER `state` aendres, og kun naar vi faktisk gaar et
   * andet sted hen. En opfriskning af den note, man staar paa, er ikke et
   * skridt.
   */
  if (state.openNote !== id) husk();
  await gemNu();
  editor.indlaeser = id;
  state.view = 'note';
  state.openNote = id;
  /*
   * Adressen skrives HER - foer hentningen, ikke efter.
   *
   * Skete det foerst, naar noten var hentet, ville en opfriskning midt i
   * hentningen lande paa forsiden. Og skrivningen er `replaceState`, saa den
   * ikke selv sender en `hashchange` retur (se `saetAdresse`).
   */
  saetAdresse(id);
  editor.aabenBlok = null;
  editor.konflikt = null;
  tegnSide();
  try {
    const d = await api('GET', `/api/v1/notes/${id}`);
    if (editor.indlaeser !== id) return;      // en anden note vandt kapløbet
    editor.indlaeser = null;
    editor.note = d.note;
    editor.beskidt = false;
    editor.parkeret = false;
    editor.sidstGemt = Date.now();
    kom.svarPaa = null;
    kom.redigerer = null;
    // Kommentarerne hentes SAMMEN med noten, saa afsnittet staar der ved
    // foerste optegning i stedet for at hoppe ind bagefter. En fejl her maa
    // ikke tage noten med sig - den er det, brugeren kom efter.
    try { await hentKommentarer(id); } catch { kom.liste = []; kom.noteId = id; }
    // Opgaverne hentes SAMMEN med noten - ét kald, ikke ét pr. optegning.
    // En fejl her maa ikke tage noten med sig.
    try { await hentDodaOpgaver(id); } catch { dodaState.opgaver = []; dodaState.noteId = id; }
    // Kortlinkene i teksten (qlk, v98) - kun naar teksten naevner dem.
    try { await hentKortlinksINoten(d.note); } catch { qlkNote.links = []; qlkNote.noteId = id; }
    if (editor.note && editor.note.id !== id) return;
    opdaterNav();
    tegnTrae();
    tegnSide();
    noteFaneEfterIndlaesning(editor.note);
    /*
     * Sporet opfriskes EFTER optegningen, ikke foer (F13).
     *
     * Serveren har allerede noteret besoeget - det skete i selve
     * note-opslaget, hvor alle veje ind moedes. Det her er kun sidebarens
     * liste, og den maa ikke koste en ventetid paa den note, man kom efter.
     */
    hentGenveje().then(tegnGenveje);
  } catch (ex) {
    editor.indlaeser = null;
    noteFaneFejl(id, ex);
    toast(ex.message);
    gaaTil('notes');
  }
}

/**
 * Tilbage-knappen. Kun naar der ER noget at gaa tilbage til.
 *
 * »Den kunne evt. blive synlig til venstre for Save« (Andreas, 2026-09-01) -
 * og dér staar den, forrest i vaerktoejsraekken.
 *
 * Den siger HVOR den foerer hen. En pil alene er et gaet, og man skal kunne
 * vide, om man lander paa den forrige note eller helt tilbage i soegningen,
 * FOER man trykker.
 *
 * Skjult frem for slaaet fra: en knap, der aldrig kan bruges paa den foerste
 * note, man aabner, er stoej i vaerktoejsraekken.
 */
function tilbageKnapHtml() {
  if (!kanGaaTilbage()) return '';
  const post = tilbagespor[tilbagespor.length - 1];
  const navn = sporNavn(post);
  return `<button class="iconbtn" id="tilbageBtn"
    title="Back to “${esc(navn)}”" aria-label="Back to ${esc(navn)}">${icon('tilbage', 16)}</button>`;
}

function notesbog(id) {
  return (state.notebooks || []).find((x) => x.id === id) || null;
}

function notesbogNavn(id) {
  const b = notesbog(id);
  return b ? b.name : null;
}

/*
 * Broedkrummer: hvor i traeet er jeg?
 *
 * »jeg vil gerne have tilfoejet at naar jeg staar i en note at den saa viser
 * lige ved navnet hvilke notebook den ligger under og navnet skal man kunne
 * klikke paa for at aabne den notebook i venstre menuen« (Andreas,
 * 2026-09-16). Bogen STOD der - som doed tekst. Nu er den en knap, der
 * folder bogen ud i sidebaren og ruller den frem.
 *
 * Den foerer ikke til en LISTE over bogens noter: kravet er »aabne den
 * notebook i venstre menuen«, og sidebaren er i forvejen det sted, man
 * bladrer i en bog. En knap, der ogsaa skiftede side, ville flytte én vaek
 * fra den note, man staar i.
 */
function broedkrummer(note) {
  const kort = new Map((state.tree || []).map((n) => [n.id, n]));
  const sti = [];
  let cur = kort.get(note.parentId);
  for (let i = 0; i < 32 && cur; i++) { sti.unshift(cur); cur = kort.get(cur.parentId); }
  const bog = notesbog(note.notebookId);
  const dele = [];
  if (bog) {
    dele.push(`<button class="krumme-bog" data-bogkrumme="${esc(bog.id)}"
      title="Show “${esc(bog.name)}” in the sidebar">${bog.icon
  ? `<span class="krumme-ikon">${esc(bog.icon)}</span>` : icon('book', 13)}${esc(bog.name)}</button>`);
  } else if (!note.notebookId && note.mine !== false) {
    /*
     * »Den maa gerne sige naar noten ligger i not in a notebook« (Andreas,
     * 2026-09-16). Ordene er sidebarens egne - to navne til den samme gren
     * ville vaere to ting at laere.
     *
     * KUN mine egne noter. En note, en anden har delt, ligger i EJERENS bog,
     * som ikke staar i mine `notebooks` - og saa ville »Not in a notebook«
     * vaere et svar, der er direkte forkert. Dér staar der ingenting, som
     * hidtil.
     */
    dele.push(`<button class="krumme-bog" data-bogkrumme="${SEKTION_LOESE}"
      title="Show the loose notes in the sidebar">${LOESE_NAVN}</button>`);
  }
  for (const s of sti) dele.push(`<button data-krumme="${esc(s.id)}">${esc(s.title || 'Untitled')}</button>`);
  return dele.length ? `<nav class="krummer meta saetning">${dele.join('<span class="sep">/</span>')}</nav>` : '';
}

/*
 * Notens maerker - SYNLIGE paa noten.
 *
 * De laa i datamodellen fra F0 og blev sat af Notion-importen, men der fandtes
 * ingen vej til at saette et selv, og »Tags«-skaermen sagde »arrives in F3«.
 * En hjaelpetekst, der beskriver noget, appen ikke kan, er den dyreste slags
 * fejl: brugeren tror, han bruger appen forkert (RUNE-ERFARINGER, doda v38).
 *
 * Raekken staar dér, hvor handlingen sker - ikke i en menu og ikke kun i en
 * toast. En handling, der aendrer noget, skal efterlade et spor paa stedet
 * (tovo v8).
 */
function maerkerHtml(n) {
  const maerker = n.tags || [];
  // Paa en note, jeg kun maa laese, staar maerkerne som TEKST: intet kryds og
  // ingen tilfoej-knap. Fjerde sted, en redigering kunne begynde (F11).
  const kanRette = maaRette(n);
  return `<div class="note-maerker" id="noteMaerker">
      ${maerker.map((t) => `<span class="chip maerke">${esc(t)}${kanRette ? `<button class="chip-x"
        data-fjernmaerke="${esc(t)}" aria-label="Remove ${esc(t)}" title="Remove">×</button>` : ''}</span>`).join('')}
      ${kanRette ? `<button class="chip tilfoej" id="tilfoejMaerke">${maerker.length ? '+ tag' : '+ Add a tag'}</button>
      <span class="maerke-felt-hylster">
        <input class="chip-felt" id="maerkeFelt" placeholder="tag, or tag,tag,tag"
          autocomplete="off" autocapitalize="none" spellcheck="false" hidden>
        <span class="maerke-forslag" id="maerkeForslag" hidden></span>
      </span>` : ''}
    </div>`;
}

async function saetNoteMaerker(navne) {
  const n = editor.note;
  try {
    const d = await api('PATCH', `/api/v1/notes/${n.id}`, { tags: navne });
    n.tags = d.note.tags;
    n.updatedAt = d.note.updatedAt;
    tegnOpdateret();
    // Listen over ALLE maerker skal med, ellers mangler det nye i
    // autoudfyldningen og i »Tags«-skaermen, til man genindlaeser.
    try { state.tags = (await api('GET', '/api/v1/state')).tags || state.tags; } catch { /* ligegyldigt */ }
    tegnMaerker();
  } catch (ex) { toast(ex.message); }
}

/** Kun maerke-raekken tegnes om - ikke hele noten, som ville lukke en aaben blok. */
function tegnMaerker() {
  const host = document.getElementById('noteMaerker');
  if (!host || !editor.note) return;
  host.outerHTML = maerkerHtml(editor.note);
  bindMaerker();
}

/*
 * Maerkefeltet med FORSLAG.
 *
 * Her stod `<datalist>` foer, altsaa browserens egen liste. Den virker paa en
 * computer og **slet ikke paa iOS** - Safari viser ingenting - saa forslagene
 * fandtes kun for halvdelen af brugerne, og den halvdel, der sad med
 * telefonen, kunne ikke se, at de var der (Andreas, 2026-08-21).
 *
 * Listen tegnes derfor selv, praecis som omni-feltets. Til gengaeld skal den
 * saa ogsaa selv kunne det, browseren gjorde: piletaster, Enter og et klik.
 */
const maerkeValg = { traef: [], valgt: 0 };

function bindMaerker() {
  const felt = document.getElementById('maerkeFelt');
  const knap = document.getElementById('tilfoejMaerke');
  const forslag = document.getElementById('maerkeForslag');
  if (!felt || !knap) return;

  knap.addEventListener('click', () => {
    knap.hidden = true;
    felt.hidden = false;
    felt.value = '';
    felt.focus();
    tegnForslag();
  });

  const luk = () => { felt.hidden = true; knap.hidden = false; skjulForslag(); };
  const skjulForslag = () => {
    maerkeValg.traef = [];
    if (forslag) { forslag.hidden = true; forslag.innerHTML = ''; }
  };

  /** Det, der staar EFTER sidste komma - det er dét, man er i gang med. */
  const sidsteDel = () => (felt.value.split(',').pop() || '').trim().replace(/^#/, '');

  function tegnForslag() {
    if (!forslag) return;
    const soeg = sidsteDel().toLowerCase();
    const alt = editor.note.tags || [];
    // Allerede paa noten, eller allerede skrevet i feltet: ikke et forslag.
    const brugt = new Set(alt.concat(saguMaerker.fraFelt(felt.value)).map((t) => t.toLowerCase()));
    const traef = (state.tags || [])
      .map((t) => t.name)
      .filter((n) => !brugt.has(n.toLowerCase()))
      // Det, der BEGYNDER med det skrevne, staar oeverst - som i omni-feltet.
      .filter((n) => !soeg || n.toLowerCase().includes(soeg))
      .sort((a, b) => {
        const ai = a.toLowerCase().startsWith(soeg) ? 0 : 1;
        const bi = b.toLowerCase().startsWith(soeg) ? 0 : 1;
        return ai - bi || a.localeCompare(b, 'da');
      })
      .slice(0, 8);

    maerkeValg.traef = traef;
    maerkeValg.valgt = 0;
    if (!traef.length) { forslag.hidden = true; forslag.innerHTML = ''; return; }
    forslag.hidden = false;
    forslag.innerHTML = traef.map((n, i) => `<button class="maerke-forslag-punkt${
      i === 0 ? ' valgt' : ''}" data-forslag="${esc(n)}">${esc(n)}</button>`).join('');
    forslag.querySelectorAll('[data-forslag]').forEach((el) => {
      // `mousedown`, ikke `click`: feltets blur naar ellers at lukke listen,
      // foer klikket bliver til noget (samme faelde som doda v30).
      el.addEventListener('mousedown', (e) => { e.preventDefault(); vaelg(el.dataset.forslag); });
    });
  }

  function markerValgt() {
    if (!forslag) return;
    forslag.querySelectorAll('[data-forslag]').forEach((el, i) => {
      el.classList.toggle('valgt', i === maerkeValg.valgt);
    });
  }

  /** Saetter et forslag ind i stedet for det halvskrevne ord. */
  function vaelg(navn) {
    const dele = felt.value.split(',');
    dele[dele.length - 1] = navn;
    // Et komma bagefter, saa man kan skrive det naeste med det samme.
    felt.value = `${dele.join(',')},`;
    felt.focus();
    tegnForslag();
  }

  function gem() {
    const nye = saguMaerker.fraFelt(felt.value);
    if (!nye.length) { luk(); return; }
    const nuvaerende = editor.note.tags || [];
    const tilfoej = nye.filter((n) => !nuvaerende.some((t) => t.toLowerCase() === n.toLowerCase()));
    if (!tilfoej.length) { luk(); return; }
    saetNoteMaerker(nuvaerende.concat(tilfoej));
  }

  felt.addEventListener('input', tegnForslag);
  felt.addEventListener('keydown', (e) => {
    // Feltet ejer sine taster: uden stopPropagation gemmer notens egen
    // ⌘+Enter-genvej samtidig, og »f« ville slaa fokus-tilstand til
    // (RUNE-ERFARINGER, doda v29/v31/v34).
    e.stopPropagation();
    if (e.key === 'Escape') { e.preventDefault(); luk(); return; }
    if (maerkeValg.traef.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      const n = maerkeValg.traef.length;
      maerkeValg.valgt = (maerkeValg.valgt + (e.key === 'ArrowDown' ? 1 : n - 1)) % n;
      markerValgt();
      return;
    }
    if (e.key === 'Tab' && maerkeValg.traef.length) {
      e.preventDefault();
      vaelg(maerkeValg.traef[maerkeValg.valgt]);
      return;
    }
    if (e.key !== 'Enter') return;
    e.preventDefault();
    /*
     * Enter paa et fremhaevet forslag SAETTER det ind; Enter paa noget, man
     * selv har skrevet til ende, gemmer. Forskellen er, om det skrevne ord
     * allerede ER forslaget - ellers ville man ikke kunne lave et nyt maerke,
     * der ligner et gammelt.
     */
    const halvt = sidsteDel();
    const oeverst = maerkeValg.traef[maerkeValg.valgt];
    if (halvt && oeverst && oeverst.toLowerCase() !== halvt.toLowerCase()) {
      vaelg(oeverst);
      return;
    }
    gem();
  });
  felt.addEventListener('blur', () => setTimeout(() => { gem(); }, 120));

  document.querySelectorAll('[data-fjernmaerke]').forEach((el) => {
    el.addEventListener('click', () => {
      const vaek = el.dataset.fjernmaerke.toLowerCase();
      saetNoteMaerker((editor.note.tags || []).filter((t) => t.toLowerCase() !== vaek));
    });
  });
}

function gemMaerke() {
  /*
   * »Saved« paa en side, man ikke KAN gemme, er en usandhed.
   *
   * Maerket svarer paa »naaede mit arbejde frem?« - og paa en note, jeg kun
   * maa laese, er der intet arbejde. Baandet ovenover siger allerede hvorfor
   * (F11).
   */
  if (!maaRette(editor.note)) return '<span class="gem">Read only</span>';
  if (editor.konflikt) return '<span class="gem konflikt">Not saved — conflict</span>';
  // Parkeret er hverken »gemt« eller »ikke gemt«: det ligger sikkert paa
  // telefonen og venter paa net. Maerket skal sige praecis dét (F15).
  if (editor.parkeret && !editor.beskidt) return '<span class="gem">Waiting for network</span>';
  if (editor.gemmer) return '<span class="gem">Saving…</span>';
  if (editor.beskidt) return '<span class="gem">Unsaved</span>';
  return '<span class="gem ok">Saved</span>';
}

/*
 * »Hvornaar blev noten sidst opdateret?« (Andreas, 2026-09-23).
 *
 * Staar i linjen over titlen, til hoejre for broedkrummen - den er noten
 * OM noten, og dér er der plads. Relativ tid, saa laenge den er det, man
 * taenker i (»12 min ago«, »yesterday at 14:02«), og derefter en dato.
 * Det praecise tidspunkt ligger i `title`, for den, der har brug for det.
 *
 * Tiden er serverens `updatedAt`, ikke »Saved«-maerkets: en rettelse i et
 * maerke eller fra en anden enhed taeller ogsaa som en opdatering.
 */
function opdateretTekst(sek) {
  if (!sek) return '';
  const d = new Date(sek * 1000);
  const sekSiden = Math.round(Date.now() / 1000 - sek);
  if (sekSiden < 45) return 'just now';
  const min = Math.round(sekSiden / 60);
  if (min < 60) return `${min} min ago`;
  const kl = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const idag = new Date(); idag.setHours(0, 0, 0, 0);
  const dagen = new Date(d); dagen.setHours(0, 0, 0, 0);
  const dage = Math.round((idag - dagen) / 86400000);
  if (dage === 0) return `today at ${kl}`;
  if (dage === 1) return `yesterday at ${kl}`;
  if (dage < 7) return `${dage} days ago`;
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

function opdateretHtml(n) {
  if (!n || !n.updatedAt) return '';
  const praecis = new Date(n.updatedAt * 1000).toLocaleString('en-GB', {
    day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });
  return `<span class="note-opdateret meta" id="noteOpdateret"
    title="Last updated ${esc(praecis)}">Updated ${esc(opdateretTekst(n.updatedAt))}</span>`;
}

/** Skriver tidspunktet om uden at tegne siden - efter en gemning og hvert halve minut. */
function tegnOpdateret() {
  const el = document.getElementById('noteOpdateret');
  if (!el || !editor.note) return;
  el.outerHTML = opdateretHtml(editor.note);
}
// »3 min ago« maa ikke staa og vaere »just now« i en time.
setInterval(tegnOpdateret, 30000);

function sideNote() {
  const n = editor.note;
  if (editor.indlaeser || !n) {
    return '<div class="card empty"><p class="meta saetning">Opening…</p></div>';
  }

  return `
    <div class="note-over">${broedkrummer(n)}${opdateretHtml(n)}</div>
    <div class="note-head">
      <button class="note-ikon" id="noteIkon" title="Pick an icon"
        aria-label="Pick an icon">${n.icon ? esc(n.icon) : icon('notes', 20)}</button>
      <textarea class="note-title" id="noteTitle" rows="1"
        placeholder="Untitled" autocomplete="off" spellcheck="false"
        ${maaRette(n) ? '' : 'readonly'}>${esc(n.title)}</textarea>
      <div class="note-tools">
        ${tilbageKnapHtml()}
        <span id="gemMaerke">${gemMaerke()}</span>
        <button class="iconbtn" id="kopiNote"
          title="Copy the whole note — with the images">${icon('copy', 15)}</button>
        <button class="iconbtn" id="fokusBtn" title="Focus mode (F) — just the note">${icon('focus', 16)}</button>
        ${soloVindue() ? '' : `<button class="iconbtn" id="popUdBtn"
          title="Open in its own window">${icon('vindue', 16)}</button>`}
        ${favoritKnapHtml(n)}
        ${delKnapHtml(n)}
        ${n.mine === false ? '' : udgivKnapHtml(n.published)}
        <button class="iconbtn" id="menuBtn" title="More">${icon('dots', 16)}</button>
      </div>
    </div>
    ${delingsBaandHtml(n)}
    ${maerkerHtml(n)}
    ${editor.konflikt ? konfliktHtml() : ''}
    <div class="note-body" id="noteBody"></div>
    ${filerHtml(n)}
    ${n.backlinks && n.backlinks.length ? `
      <div class="backlinks">
        <h2>Linked from</h2>
        ${n.backlinks.map((b) => `<button class="backlink" data-krumme="${esc(b.id)}">
          ${esc(b.title || 'Untitled')}</button>`).join('')}
      </div>` : ''}
    ${dodaState.noteId === n.id ? dodaOpgaverHtml() : ''}
    ${qlkNote.noteId === n.id ? kortlinksINotenHtml() : ''}
    ${kom.noteId === n.id ? kommentarerHtml() : ''}`;
}

/*
 * Konflikten er et VALG, ikke en tavs overskrivning.
 *
 * Noten blev gemt et andet sted, mens den stod aaben her. Begge udgaver
 * findes stadig - brugeren skal kunne se hvad han selv skrev, og bestemme.
 */
function konfliktHtml() {
  return `<div class="konflikt-baand">
      <div>
        <strong>Someone saved this note while you were editing.</strong>
        <div class="meta saetning">Nothing was overwritten. Your version is still on screen.</div>
      </div>
      <div class="btnrow">
        <button class="btn" id="konfliktHent">Load theirs</button>
        <button class="btn primary" id="konfliktGem">Keep mine</button>
      </div>
    </div>`;
}

/* ------------------------------------------------- den hybride optegning */

/**
 * Tegner notens krop.
 *
 * Én optegningsfejl maa IKKE tage hele ruden med sig: én note i en uventet
 * form kastede i Verdande inde i en reaktiv effekt, og derefter kunne INGEN
 * note aabnes - den forrige blev bare staaende. Derfor guarden og faldet
 * tilbage til raa tekst (Verdandes spec, punkt 8 i deres faeldeliste).
 */
/*
 * Feltet under noten, hvor man tilfoejer en blok (F31).
 *
 * Det skal KUNNE SES. Reglen »et tryk i noten begynder at skrive« har vaeret
 * der siden F13, men den aabner den SIDSTE blok - og en regel, man ikke kan
 * se, findes ikke for den, der leder efter en maade at skrive videre paa.
 * Feltet siger derfor, hvad det goer, naar man er i naerheden af det.
 *
 * Det staar ikke, naar en blok er aaben: saa er man allerede ved at skrive,
 * og Enter laver den naeste blok.
 */
function nyBlokFeltHtml() {
  return `<button type="button" class="ny-blok" id="nyBlok" tabindex="-1"
    aria-label="Add a block at the end">${icon('plus', 15)}<span>Add a block</span></button>`;
}

function bindNyBlokFelt(host) {
  const k = host.querySelector('#nyBlok');
  if (k) k.addEventListener('click', (e) => { e.stopPropagation(); nyBlokTilSidst(); });
}

function tegnKrop() {
  const host = document.getElementById('noteBody');
  const n = editor.note;
  if (!host || !n) return;

  if (editor.aabenBlok !== null) {
    // To editorer, ét valg. Se `heleNoten()`.
    if (heleNoten()) tegnHeleNoten(host, n);
    else tegnMedAabenBlok(host, n);
    // Et aabent felt og en markering kan ikke staa samtidig (F36), men
    // baandet skal tegnes VAEK, naar man gaar fra det ene til det andet.
    tegnBlokValgBaand();
    return;
  }

  /*
   * Noten som ÉT dokument (v85) - se p16_dokument.js. Falder den igennem
   * (en note, der ikke kan skrives uaendret tilbage), tegnes den som foer.
   */
  if (brugDokument(n)) {
    const hvor = dokHarFokus() ? dokMarkoer() : null;
    if (tegnDokument(host, n, hvor ? { markoer: hvor } : null)) {
      // Kroppens ene klik-handler - oeerne, links og arealet under noten.
      bindKrop();
      tegnBlokValgBaand();
      return;
    }
  }
  dok.el = null;

  try {
    const { html } = saguMarkdown.render(n.body, renderValg());
    host.innerHTML = (html || '<p class="tom-note meta saetning">Click here to start writing.</p>')
      + (maaRette(n) ? nyBlokFeltHtml() : '');
    bindNyBlokFelt(host);
    pyntKodeblokke(host);
    pyntInlineKode(host);
    bindTjek(host);
    bindBilleder(host);
    // Indlejringerne fyldes BAGEFTER: optegningen maa aldrig vente paa et
    // netvaerkskald (F12).
    fyldGhIndlejringer(host);
  } catch (ex) {
    host.innerHTML = `<div class="render-fejl"><p class="meta saetning">
      This note could not be rendered, so here it is as plain text.</p>
      <pre>${esc(n.body)}</pre></div>`;
    if (window.console) console.error('render fejlede', ex);
  }
  bindKrop();
  tegnGreb(host);
  // Markeringen lever uden for optegningen, saa den skal farves paa igen -
  // ellers ville en optegning (et flueben, et billede der lander) se ud, som
  // om markeringen var forsvundet (F36).
  markerValgteBlokke(host);
  tegnBlokValgBaand();
  byggToc();
}

/**
 * De valg, rendereren skal have - ét sted, saa den aabne blok og resten af
 * noten aldrig kan tegnes med forskellige regler.
 *
 * `sagu:<id>` frem for en absolut adresse: en note skal kunne flyttes med til
 * wikien eller en eksport uden at billederne doer. Vaerten oversaetter.
 */
/** `sagu:<id>` -> den interne filadresse. Alt andet er vaertens sag. */
function saguUrl(u) {
  return /^sagu:[a-f0-9]{32}$/.test(u) ? `/api/v1/files/${u.slice(5)}` : null;
}

/**
 * `sagu-note:<id>` -> den note.
 *
 * Notion-importen skriver den for HVERT internt link mellem to importerede
 * sider (241 af dem i Andreas' arkiv). Uden oversaettelsen afviste `sikkerUrl`
 * dem med rette - de er ikke http(s) - og hele krydsreferencenettet stod som
 * raa markdown med et hex-id i. Kvitteringen sagde »241 internal links
 * rewritten«, og ikke ét af dem virkede (Andreas, 2026-08-21).
 *
 * Samme greb som §F4's `linkUrl`-krog: rendereren maa ikke kende Sagus
 * adresser, vaerten oversaetter.
 */
function noteUrl(u) {
  const m = /^sagu-note:([a-f0-9]{32})$/.exec(String(u || ''));
  if (!m) return null;
  // `#note-<id>` er den adresse, appen ALLEREDE aabner paa - baade fra
  // [[henvisninger]] og fra adresselinjen. Ét maal, én handler.
  return `#note-${m[1]}`;
}

function renderValg() {
  return {
    blokAttribut: true,
    slaaOpNote: (titel) => {
      const t = (state.tree || []).find((x) => (x.title || '').toLowerCase() === titel.toLowerCase());
      return t ? { href: `#note-${t.id}` } : null;
    },
    // Kun VORES egne filer vises som billeder. Et billede udefra bliver et
    // link med en forklaring - CSP'en henter det alligevel ikke, og et
    // oedelagt ikon forklarer ingenting. F5's import henter dem ned.
    billedUrl: (u) => saguUrl(u),
    // Et LINK kan pege paa baade en fil og en anden note.
    linkUrl: (u) => saguUrl(u) || noteUrl(u),
    // Et afsnit, der ER én bar adresse, kan blive til en indlejring (F12).
    // Rendereren kender ikke GitHub - den spoerger bare, om nogen vil have
    // linjen.
    bartLink: (u, b) => ghKrog(u, b),
  };
}

function bindKrop() {
  const host = document.getElementById('noteBody');
  if (!host) return;

  /*
   * ÉN delegeret handler paa kroppen - og kun én. Ikke `{once:true}`: den
   * ville fjerne sig selv efter foerste klik, saa man kunne aabne én blok pr.
   * optegning og derefter ingenting, og fejlen ville ligne »editoren gaar i
   * staa«.
   *
   * ── Hvorfor der staar et maerke paa vaerten ──────────────────────────────
   *
   * `tegnKrop()` skriver kroppens `innerHTML` om, men `#noteBody` SELV
   * overlever - kun dens boern skiftes ud. Handleren blev derfor lagt paa
   * igen ved hver optegning, og efter n optegninger koerte den n gange paa ét
   * klik. `stopPropagation()` hjaelper ikke: den standser andre ELEMENTER,
   * ikke andre handlere paa det samme.
   *
   * Det var usynligt, saa laenge et klik betoed »aabn den her blok« - at
   * aabne den samme blok fem gange er det samme som at aabne den én gang.
   * F36's markering er et SKIFT, og to kald i traek ophaever hinanden: anden
   * gang man ⌘-klikkede, skete der ingenting (maalt i browseren,
   * 2026-09-20). **En handler, der ikke kan taale at blive kaldt to gange,
   * afsloerer en binding, der er lagt paa to gange.**
   *
   * Vaerten er ny for hver note (`sideNote()` skriver hele kortet), saa
   * maerket foelger med i faldet af sig selv.
   */
  if (host.dataset.bundet) return;
  host.dataset.bundet = '1';

  host.addEventListener('click', (e) => {
    // Dokumentet (v85) har sine egne regler for klik - teksten er browserens.
    if (dokKlik(e)) return;
    /*
     * **Markeringen af flere blokke spoerges FOERST** (F36).
     *
     * Foer tekstmarkeringen nedenfor, med vilje: et ⌘-klik i et afsnit, hvor
     * der ogsaa stod noget markeret tekst, ville ellers falde paa den vagt og
     * ikke markere noget. Vagten mod betjeningselementerne staar inde i
     * `blokValgKlik` selv, saa haandtaget og menuen er upaavirkede.
     */
    if (blokValgKlik(e)) return;

    /*
     * **Har man MARKERET noget, aabner klikket ikke redigeringen.**
     *
     * Et traek hen over teksten ender med et `click` paa afsnittet, og saa
     * gjorde den hybride editor det, den plejer: aabnede afsnittet raat. Det
     * ryddede markeringen i samme oejeblik, den var faerdig.
     *
     * To ting var i stykker af det, og den foerste er den vigtigste:
     *  - **man kunne ikke markere tekst for at KOPIERE den** - fladen hoppede
     *    i redigering, hver gang man proevede,
     *  - og F16's »Send to doda«-knap kunne aldrig naa at komme frem, fordi
     *    den netop naegter at vise sig, mens en blok er aaben.
     *
     * Et markeret stykke tekst er en handling i sig selv. Klikket, der
     * afslutter den, er ikke en anmodning om at redigere.
     */
    const valg = window.getSelection();
    if (valg && !valg.isCollapsed && String(valg).trim().length > 1
        && host.contains(valg.getRangeAt(0).commonAncestorContainer)) return;

    /*
     * Traekhaandtaget er en BETJENING, ikke tekst.
     *
     * Reglen nedenfor - »alt andet i kroppen aabner ogsaa redigeringen« - er
     * rigtig for tekst og pladsholdere, men haandtaget ligger inde i kroppen
     * uden at vaere en blok, saa et klik paa prikkerne aabnede den sidste
     * blok BAG menuen. To rigtige regler, der stoedte sammen; den her
     * undtagelse er graensen mellem dem (maalt i browseren, 2026-08-21).
     */
    if (e.target.closest('.blok-greb, .blok-menu, .blok-indsaet')) return;

    /*
     * **Klikker man i det felt, man allerede skriver i, sker der ingenting.**
     *
     * Uden den her linje faldt et klik i `<textarea>`'et igennem til reglen
     * nederst - »alt andet i kroppen aabner ogsaa redigeringen« - og saa blev
     * blokken tegnet om med markoeren sat til SLUTNINGEN. Symptomet: man
     * satte markoeren i linje 1, og den hoppede ned i linje 2 (Andreas,
     * 2026-08-21).
     *
     * Feltet har ingen `data-blok` - det er netop det, der goer det til den
     * aabne blok - saa det slap forbi begge de foregaaende vagter. Reglen
     * nederst er rigtig for TEKST; den maa bare ikke gaelde det sted, man
     * skriver.
     */
    if (e.target.closest('.blok-redigering')) return;

    // Et klik paa et link skal FOELGE linket, ikke aabne redigeringen -
    // ellers har man byttet én irritation for en vaerre (doda v37).
    const a = e.target.closest('a');
    if (a) {
      const intern = a.getAttribute('href') || '';
      if (intern.startsWith('#note-')) { e.preventDefault(); aabnNote(intern.slice(6)); }
      return;
    }
    const blok = e.target.closest('[data-blok]');
    if (blok) { aabnBlok(Number(blok.dataset.blok)); return; }
    /*
     * Alt ANDET i kroppen aabner ogsaa redigeringen.
     *
     * Her stod `if (e.target === host)`, altsaa »kun det tomme areal under
     * indholdet«. Paa en TOM note findes det areal ikke: pladsholderen
     * »Click here to start writing« er et `<p>` uden `data-blok`, og den
     * fylder kroppen helt ud. Maalt paa en telefonskaerm: kroppen er 22 px
     * hoej, pladsholderen 22 px - **nul pixels tilbage at ramme.**
     *
     * Paa en computer kunne man komme udenom (opret en note, og feltet er
     * allerede aabent; ellers `E`), saa fejlen viste sig foerst paa en
     * telefon, hvor man kommer tilbage til en tom note og trykker paa den
     * eneste tekst, der staar - den, der bogstaveligt siger »klik her«.
     *
     * Reglen er nu den, teksten lover: **et tryk i noten begynder at
     * skrive.** Links, tjekbokse, billeder og GitHub-knapper standser selv
     * deres haendelse, saa de er upaavirkede.
     */
    aabnSidste();
  });
}

/** Erstatter ÉN blok med et raat markdown-felt. Resten bliver staaende. */
function tegnMedAabenBlok(host, n) {
  const linjer = n.body.split('\n');
  const blokke = saguMarkdown.blokke(n.body);
  /*
   * En HELT TOM note har ingen blokke - og det er netop dér, man skal kunne
   * begynde at skrive.
   *
   * `aabnSidste()` laegger en tom linje ind og beder om blok 0. Men
   * `blokke('\n')` giver **ingen** blokke: en tom linje er ikke en blok, den
   * springes over af opdeleren. Saa faldt vi i `!b` nedenfor, satte
   * `aabenBlok` tilbage til null og tegnede pladsholderen igen - **paa
   * samme tick**, saa der aldrig kom et felt at skrive i.
   *
   * Fejlen var usynlig paa en computer, fordi en NY note aabner sit felt ad
   * en anden vej. Den ramte kun den, der kom tilbage til en note, han havde
   * ladet staa tom - og trykkede paa den tekst, der siger »klik her«.
   *
   * En tom foerste blok er derfor et gyldigt maal, ikke et fravaer.
   */
  /*
   * En TOM linje, man har bedt om at aabne, er en tom blok.
   *
   * Her stod kun undtagelsen for en tom note (`aabenBlok === 0`). Men fra
   * F31 kan man ogsaa tilfoeje en blok til SIDST, og den nye linje er
   * netop tom - `blokke()` springer tomme linjer over, saa den findes ikke
   * i listen. Uden den her gren lukkede feltet med det samme, og »tilfoej en
   * blok« gjorde ingenting.
   */
  const b = blokke.find((x) => x.fra === editor.aabenBlok)
    || (editor.aabenBlok !== null && editor.aabenBlok < linjer.length
      && !String(linjer[editor.aabenBlok] || '').trim()
      ? { fra: editor.aabenBlok, til: editor.aabenBlok, slags: 'afsnit' } : null);
  if (!b) { editor.aabenBlok = null; tegnKrop(); return; }

  const foer = linjer.slice(0, b.fra).join('\n');
  const efter = linjer.slice(b.til + 1).join('\n');
  const raa = linjer.slice(b.fra, b.til + 1).join('\n');

  const del = (md) => {
    if (!md.trim()) return '';
    try { return saguMarkdown.render(md, renderValg()).html; } catch { return ''; }
  };

  /*
   * Hjaelpeknappen staar ved FELTET, ikke i vaerktoejsraekken.
   *
   * »En lille knap man kan trykke på når man er ved at skrive en note«
   * (Andreas, 2026-08-21). Vaerktoejsraekken staar i toppen af noten, og paa
   * en telefon er den rullet vaek, netop naar man skriver - saa dér ville
   * knappen vaere usynlig praecis i det oejeblik, den skal bruges.
   *
   * Den er `tabindex="-1"`: Tab fra skrivefeltet skal foere videre i teksten,
   * ikke ind i en hjaelpeknap.
   */
  /*
   * Rig eller raa? (F30)
   *
   * `kanRedigereRigt()` er porten: kun en blok, der kan skrives tilbage til
   * NOEJAGTIG den markdown, den kom af, redigeres renderet. Alt andet - kode,
   * tabeller, en blok med raa HTML - aabner raat som altid. Saa kan en fejl i
   * oversaettelsen aldrig omskrive tekst i tavshed.
   */
  /*
   * `editor.raaBlok` er den, der har TRYKKET paa MD-knappen.
   *
   * Der er to grunde til, at en blok staar raa, og de skal ikke blandes:
   * porten kan have sagt nej (en tabel, en kodeblok - dér er markdown den
   * rigtige flade), eller man kan have bedt om det selv. Kun den anden kan
   * fortrydes, og derfor faar kun den en MD-knap med vejen tilbage.
   *
   * »Hele noten« staar der til gengaeld BEGGE steder (F34). Den er ikke en
   * vej tilbage, men et omfang - og netop i en tabel er det ofte hele noten,
   * man er ude efter. Havde raekken vaeret helt vaek her, ville et klik i en
   * tabel vaere den ene blok, man ikke kunne komme videre fra.
   */
  if (b.slags === 'kode' && !editor.raaBlok && !editor.raaNote) {
    tegnKodeRedigering(host, b, raa, del(foer), del(efter));
    return;
  }
  const rigt = !editor.raaBlok && kanRedigereRigt(raa, b);
  host.innerHTML = `${del(foer)}
    <div class="blok-redigering${rigt ? ' rig' : ''}">
      ${vaerktoejslinjeHtml(rigt, rigt || editor.raaBlok)}
      ${rigt
    ? '<div class="blok-felt rig-felt" id="blokRigt"></div>'
    : `<textarea class="blok-felt" id="blokFelt" spellcheck="false"
        rows="${Math.max(1, raa.split('\n').length)}">${esc(raa)}</textarea>`}
      <button class="blok-hjaelp" id="blokHjaelp" type="button" tabindex="-1"
        aria-label="How to write this" title="How to write this">?</button>
    </div>
    ${del(efter)}`;

  // De renderede dele skal ogsaa have knapper, lightbox og indlejringer.
  // **Begge optegningsveje** - den her og `tegnKrop()` - skal goere det samme;
  // glemmer den ene noget, virker funktionen kun, naar ingen blok er aaben,
  // og fejlen ligner »kortet forsvandt, da jeg klikkede« (F12).
  pyntKodeblokke(host);
  pyntInlineKode(host);
  bindTjek(host);
  bindBilleder(host);
  fyldGhIndlejringer(host);
  // Den AABNE blok har ingen `data-blok` og faar derfor intet haandtag - man
  // kan ikke traekke i det, man staar midt i at skrive. Resten kan.
  tegnGreb(host);
  // ÉT kaldested, foer feltet fyldes: begge veje - rig og raa - skal holdes
  // i syne, og den ene maa ikke kunne glemme det. Det samme gaelder
  // MD-knappen: den findes i BEGGE tilstande og bindes derfor ikke inde i
  // den ene af dem.
  holdBlokISyne(host);
  bindMdKnap();

  const hj = document.getElementById('blokHjaelp');
  // `mousedown` med preventDefault, ikke `click`: et klik ville tage fokus
  // fra feltet, og `blur` lukker blokken - saa var man ude af det, man var
  // ved at skrive, for at kigge i hjaelpen.
  if (hj) {
    hj.addEventListener('mousedown', (e) => { e.preventDefault(); e.stopPropagation(); visSyntaksPanel(); });
    hj.addEventListener('touchstart', (e) => { e.preventDefault(); e.stopPropagation(); visSyntaksPanel(); },
      { passive: false });
  }

  /*
   * Den rige blok fyldes FOERST HER - efter `pynt*` og `bind*` ovenfor.
   *
   * De pynter alt, hvad de finder i `host`: kopiknapper paa kodestumper,
   * greb i margenen, tjekbokse. Inde i noget, man REDIGERER, hoerer de ikke
   * til - en kopiknap ville staa i teksten og blive skrevet med tilbage som
   * ord. At fylde feltet bagefter er billigere end en undtagelse i fem
   * funktioner, og det kan ikke glemmes i den ene.
   */
  if (rigt) {
    const vaert = document.getElementById('blokRigt');
    if (!vaert) return;
    // En TOM blok skal have et afsnit at skrive i - et helt tomt
    // `contenteditable` giver markoeren ingen plads at staa.
    vaert.innerHTML = del(raa) || '<p></p>';
    vaert.setAttribute('contenteditable', 'true');
    vaert.setAttribute('spellcheck', 'true');
    maerkTomt(vaert);
    bindRigBlok(vaert, b);
    return;
  }

  const felt = document.getElementById('blokFelt');
  if (!felt) return;
  bindRaaVaerktoej(felt);
  autoHoejde(felt);
  felt.focus();
  /*
   * Markoeren i slutningen - saa man kan skrive videre med det samme.
   *
   * Undtagelsen er, naar man er kommet hertil med pil NED: saa skal den staa
   * i begyndelsen, dér hvor bevaegelsen pegede hen. Hintet bruges ÉN gang og
   * ryddes, ellers ville det ogsaa gaelde det naeste klik.
   */
  const tilStart = editor.markoerTil === 'start';
  editor.markoerTil = null;
  const pos = tilStart ? 0 : felt.value.length;
  felt.setSelectionRange(pos, pos);

  felt.addEventListener('input', () => {
    byttedeTekstgenvej(felt);
    autoHoejde(felt);
    skrivBlokTilbage(felt.value, b);
    opdaterWikiForslag(felt);
  });

  felt.addEventListener('paste', (e) => { haandterIndsaet(e, felt); });
  felt.addEventListener('dragover', (e) => { e.preventDefault(); felt.classList.add('traekker'); });
  felt.addEventListener('dragleave', () => felt.classList.remove('traekker'));
  felt.addEventListener('drop', (e) => {
    e.preventDefault();
    felt.classList.remove('traekker');
    haandterIndsaet(e, felt);
  });

  felt.addEventListener('keydown', (e) => {
    // Forslagslisten faar tasterne FOERST, naar den er aaben - ellers lukker
    // Escape hele blokken i stedet for kun listen.
    if (wikiTast(e)) return;
    if (e.key === 'Escape') { e.preventDefault(); lukBlok(); return; }

    /*
     * Piletasterne skal kunne KRYDSE blokgraensen.
     *
     * Editoren aabner ét afsnit ad gangen som raa markdown; resten af noten
     * staar renderet omkring det. Naar man stod paa den sidste linje i
     * feltet, gjorde en piletast derfor ingenting - der var ikke nogen naeste
     * linje INDE i feltet, og den naeste linje i NOTEN var et andet element.
     * For den, der skriver, ser det ud som om piletasterne ikke virker
     * (Andreas, 2026-08-21).
     *
     * **Browseren faar lov at proeve foerst.** Kunne den flytte markoeren -
     * fordi afsnittet har flere linjer, eller fordi en lang linje er ombrudt
     * over flere - saa er det dét, brugeren mente, og vi roerer ingenting.
     * Er markoeren IKKE flyttet bagefter, var der ingen vej inde i feltet, og
     * saa springer vi til naboblokken.
     *
     * Den maalemetode er valgt frem for at regne paa linjer i teksten: et
     * OMBRUDT afsnit har flere visuelle linjer end `\n`-tegn, og en regel,
     * der taeller `\n`, ville springe ud af feltet midt i et afsnit.
     */
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      const foer = felt.selectionStart;
      const ned = e.key === 'ArrowDown';
      const vaerdi = felt.value;
      // Kun fra den yderste LOGISKE linje - ellers er der helt sikkert en vej
      // inde i feltet, og saa er der ingen grund til at maale noget.
      const yderst = ned
        ? !vaerdi.slice(foer).includes('\n')
        : !vaerdi.slice(0, foer).includes('\n');
      if (!yderst || e.shiftKey || e.altKey || e.metaKey || e.ctrlKey) return;
      setTimeout(() => {
        if (!document.getElementById('blokFelt')) return;
        if (felt.selectionStart !== foer) return;   // browseren flyttede den
        springTilNaboBlok(ned);
      }, 0);
      return;
    }
    // ⌘/Ctrl+Enter gemmer og lukker blokken. Feltet stopper tasten selv, saa
    // en container-genvej ikke ogsaa fyrer (doda v29/v31/v34).
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      e.stopPropagation();
      lukBlok();
    }
  });

  felt.addEventListener('blur', () => {
    // Kun hvis fokus forlod selve noten - ellers lukker et klik i en anden
    // blok feltet, foer den nye blok naar at aabne. Vaerktoejslinjen taeller
    // MED til feltet: fra F33 staar MD-knappen dér, ogsaa i markdown.
    setTimeout(() => {
      if (fokusErIBlokken()) return;
      lukWikiForslag();
      lukBlok();
    }, 0);
  });

  // De blokke, der stadig er renderet, skal kunne klikkes.
  host.querySelectorAll('[data-blok]').forEach((el) => {
    el.addEventListener('click', (e) => {
      if (e.target.closest('a')) return;
      const nr = Number(el.dataset.blok);
      if (nr !== editor.aabenBlok) aabnBlok(nr);
    });
  });
}

/*
 * En kodeblok redigeres SOM kode - ikke som markdown (2026-10-13).
 *
 * »naar man proever at lave en tekst om til kode, saa bliver den automatisk
 * lavet om til markdown naar man klikker ind i den« (Andreas). Kodeblokken
 * aabnede som det raa felt med ``` over og under; nu er den den samme ramme,
 * man ser i noten - sprog foroven, koden nedenunder - og man skriver KUN
 * koden. Hegnene laeses af den oprindelige blok og saettes paa igen ved hvert
 * tastetryk (`kodeSaml`), saa ~~~ og et sprog overlever. MD-knappen viser
 * stadig hegnene frem, som Notions »Edit as Markdown«.
 */

/** Ren: en kodebloks raa markdown -> hegn, sprog og selve koden. */
function kodeDele(raa) {
  const linjer = String(raa).split('\n');
  const hegn = /^(\s{0,3})(`{3,}|~{3,})\s*([\w+-]{0,20})\s*$/;
  const m = hegn.exec(linjer[0] || '') || ['', '', '```', ''];
  const tegn = m[2];
  // Den sidste linje er kun et hegn, hvis den ER et hegn - en uafsluttet
  // blok loeber til slutningen af noten.
  const sidst = linjer.length > 1 && /^\s{0,3}(?:`{3,}|~{3,})\s*$/.test(linjer[linjer.length - 1]);
  return {
    ind: m[1],
    tegn,
    sprog: m[3] || '',
    kode: linjer.slice(1, sidst ? -1 : undefined).join('\n'),
  };
}

/** Ren: hegn, sprog og kode -> markdown. Altid med et afsluttende hegn. */
function kodeSaml(d, kode, sprog) {
  const s = String(sprog == null ? d.sprog : sprog).replace(/[^\w+-]/g, '').slice(0, 20);
  return `${d.ind}${d.tegn}${s}\n${String(kode).replace(/\r\n?/g, '\n')}\n${d.ind}${d.tegn}`;
}

function tegnKodeRedigering(host, b, raa, foerHtml, efterHtml) {
  const d = kodeDele(raa);
  host.innerHTML = `${foerHtml}
    <div class="blok-redigering kode-redigering">
      <div class="blok-vaerktoej" id="blokVaerktoej">${mdKnapHtml(true)}</div>
      <div class="kodeblok">
        <div class="kodeblok-top">
          <input class="kode-sprog" id="kodeSprog" type="text" spellcheck="false" autocomplete="off"
            maxlength="20" placeholder="Language — e.g. sql, powershell" aria-label="Language"
            title="The kind of code: sql, powershell, bash, js …" value="${esc(d.sprog)}">
        </div>
        <textarea class="blok-felt kode-felt" id="blokFelt" spellcheck="false" autocapitalize="off"
          aria-label="Code" rows="${Math.max(1, d.kode.split('\n').length)}">${esc(d.kode)}</textarea>
      </div>
    </div>
    ${efterHtml}`;

  pyntKodeblokke(host);
  pyntInlineKode(host);
  bindTjek(host);
  bindBilleder(host);
  fyldGhIndlejringer(host);
  tegnGreb(host);
  holdBlokISyne(host);
  bindMdKnap();

  const felt = document.getElementById('blokFelt');
  const sprog = document.getElementById('kodeSprog');
  if (!felt || !sprog) return;
  autoHoejde(felt);
  const hvor = editor.markoerTil;
  editor.markoerTil = null;
  if (hvor === 'sprog') {
    sprog.focus();
    sprog.select();
  } else {
    felt.focus();
    const pos = hvor === 'start' ? 0 : felt.value.length;
    felt.setSelectionRange(pos, pos);
  }

  const skriv = () => skrivBlokTilbage(kodeSaml(d, felt.value, sprog.value), b);
  felt.addEventListener('input', () => { autoHoejde(felt); skriv(); });
  sprog.addEventListener('input', skriv);

  // Sproget hoerer til blokken (se `fokusErIBlokken`).
  [felt, sprog].forEach((x) => x.addEventListener('blur', () => {
    setTimeout(() => {
      if (fokusErIBlokken()) return;
      lukBlok();
    }, 0);
  }));
  sprog.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === 'ArrowDown') { e.preventDefault(); felt.focus(); }
    if (e.key === 'Escape') { e.preventDefault(); lukBlok(); }
  });

  felt.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); lukBlok(); return; }
    // ⌘/Ctrl+Enter: faerdig med koden - som i alle andre blokke.
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      e.stopPropagation();
      lukBlok();
      return;
    }
    // Tab rykker ind i kode, som i Notion. `insertText`, saa ⌘Z virker.
    if (e.key === 'Tab' && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      const a = felt.selectionStart;
      if (e.shiftKey) {
        const start = felt.value.lastIndexOf('\n', a - 1) + 1;
        const n = (felt.value.slice(start).match(/^ {1,2}/) || [''])[0].length;
        if (n) {
          felt.setSelectionRange(start, start + n);
          document.execCommand('delete');
          felt.setSelectionRange(Math.max(start, a - n), Math.max(start, a - n));
        }
      } else {
        document.execCommand('insertText', false, '  ');
      }
      return;
    }
    if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !e.shiftKey && !e.altKey && !e.metaKey && !e.ctrlKey) {
      const foer = felt.selectionStart;
      const ned = e.key === 'ArrowDown';
      const yderst = ned ? !felt.value.slice(foer).includes('\n') : !felt.value.slice(0, foer).includes('\n');
      if (!yderst) return;
      setTimeout(() => {
        if (document.getElementById('blokFelt') !== felt || felt.selectionStart !== foer) return;
        // Op fra foerste linje: sproget, som i rammen. Ned fra sidste linje
        // i notens SIDSTE blok: et nyt afsnit - ellers var der ingen vej ud
        // under en kodeblok, man lige havde lavet.
        const blokke = saguMarkdown.blokke(editor.note.body);
        if (ned && blokke[blokke.length - 1] && blokke[blokke.length - 1].fra === b.fra) {
          nyAfsnitEfter(b);
          return;
        }
        kodeUdTilNabo(b, ned);
      }, 0);
    }
  });

  host.querySelectorAll('[data-blok]').forEach((el) => {
    el.addEventListener('click', (e) => {
      if (e.target.closest('a')) return;
      const nr = Number(el.dataset.blok);
      if (nr !== editor.aabenBlok) aabnBlok(nr);
    });
  });
}

/**
 * Ud af kodeblokken til naboen - i dokumentet, hvis noten bruger det, saa
 * man er tilbage i ét stykke tekst og ikke i en enkelt blok.
 */
function kodeUdTilNabo(b, ned) {
  const blokke = saguMarkdown.blokke(editor.note.body);
  const i = blokke.findIndex((x) => x.fra === b.fra);
  const maal = blokke[i + (ned ? 1 : -1)];
  if (!maal) return;
  if (!brugDokument(editor.note)) { springTilNaboBlok(ned); return; }
  editor.aabenBlok = null;
  editor.raaBlok = false;
  tegnKrop();
  planlaegGem();
  if (!dokAktiv()) return;
  const naboEl = dok.el.querySelector(`[data-blok="${maal.fra}"]`);
  if (naboEl && dokErOe(dokBarn(naboEl))) {
    editor.markoerTil = ned ? 'start' : 'slut';
    aabnBlok(maal.fra);
    return;
  }
  dokSaetMarkoer({ fra: maal.fra, pos: ned ? 0 : Infinity });
}

/** Et tomt afsnit under blokken (en kodeblok, en streg), med markoeren i. */
function nyAfsnitEfter(b) {
  editor.aabenBlok = null;
  editor.raaBlok = false;
  tegnKrop();
  if (dokAktiv()) {
    // Et tomt <p> er ingen markdown, saa noten aendrer sig foerst, naar man
    // skriver i det - og forlader man det tomt, er det vaek igen.
    const oe = dok.el.querySelector(`[data-blok="${b.fra}"]`);
    const barn = oe ? dokBarn(oe) : null;
    if (!barn) return;
    const p = document.createElement('p');
    p.appendChild(document.createElement('br'));
    barn.after(p);
    dok.el.focus({ preventScroll: true });
    const r = document.createRange();
    r.setStart(p, 0);
    r.collapse(true);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(r);
    p.scrollIntoView({ block: 'nearest' });
    return;
  }
  nyBlokTilSidst();
}

/**
 * Titlen faar sin hoejde - og hele bredden, hvis den ikke kan staa paa én linje.
 *
 * Med knapperne til hoejre blev en lang titel en hoej, smal soejle. Kan den
 * ikke staa paa én linje ved siden af knapperne, flytter knapperne op over
 * den (`lang-titel`). Afgoerelsen tages altid UDEN klassen - ellers ville
 * den bredere titel passe, klassen ryge af, og titlen hoppe frem og tilbage.
 * Det sker i ét hug, saa browseren kun tegner resultatet.
 */
function tilpasTitel(titel) {
  const hoved = titel.closest('.note-head');
  if (hoved) hoved.classList.remove('lang-titel');
  autoHoejde(titel);
  const linje = parseFloat(getComputedStyle(titel).lineHeight) || 40;
  if (hoved && titel.scrollHeight > linje * 1.5) {
    hoved.classList.add('lang-titel');
    autoHoejde(titel);
  }
}

/*
 * Feltet vokser med teksten.
 *
 * `height: auto` et ojeblik er den eneste maade at maale, hvor hoejt det
 * SKAL vaere - men i det ojeblik er siden kortere, og browseren klemmer
 * rulningen. Paa en telefon hoppede siden derfor ved hvert tastetryk i en
 * lang note, og man mistede den linje, man skrev i (Andreas, 2026-09-25:
 * »kunne ikke rette i noget paa mobil« i hele noten som markdown).
 * Rulningen gemmes og saettes tilbage i samme hug.
 */
function autoHoejde(felt) {
  const y = typeof rulletNed === 'function' ? rulletNed() : 0;
  felt.style.height = 'auto';
  felt.style.height = `${felt.scrollHeight}px`;
  if (typeof rulTil === 'function' && Math.abs(rulletNed() - y) > 1) rulTil(y);
}

/* ==================================================================== F30
 * Rig redigering: noten ser ud, som naar man laeser den - ogsaa mens man
 * skriver i den.
 *
 * »Jeg vil gerne have et interface som viser det paa samme maade som naar man
 * bare kigger paa vores noter. bare ogsaa naar man skriver i den. Det goer at
 * billeder m.m. forbliver synlige« (Andreas, 2026-09-05).
 *
 * ── Porten ───────────────────────────────────────────────────────────────
 *
 * En blok redigeres kun renderet, hvis den kan skrives TILBAGE til noejagtig
 * den markdown, den kom af. Ellers aabner den raat, som altid. Maalt mod
 * Andreas' 9.233 rigtige afsnit og overskrifter: 99,99 % bestaar
 * (DESIGN.md §38). Sikkerhedsnettet er billigere end tilliden.
 *
 * ── Pr. BLOK, ikke pr. note ──────────────────────────────────────────────
 *
 * Hele noten som ét `contenteditable` ville betyde, at hvert tastetryk
 * oversatte HELE noten tilbage - og en fejl dér omskriver tekst, man ikke har
 * roert. Her kan en fejl kun ramme den blok, man staar i; resten beholder sin
 * markdown byte for byte.
 */

/*
 * De slags, hvor rundturen er MAALT mod Andreas' rigtige arkiv (DESIGN.md
 * §38). Tallene er pr. bloktype, ikke et gennemsnit:
 *
 *   afsnit 100,0 %   overskrift 99,9 %   callout 100,0 %
 *   liste   92,8 %   citat      98,4 %   tjekliste 100 % (lokalt)
 *
 * Kode staar med VILJE udenfor: kode SKAL vaere raa, ellers formaterer en
 * kodeblok sit eget indhold, mens man skriver i den. Tabeller og `hr` er
 * ikke lavet endnu - de aabner raat, og porten sikrer, at det ogsaa er dét,
 * der sker, hvis en af de andre alligevel ikke kan skrives tilbage.
 */
const RIGE_BLOKKE = new Set(['afsnit', 'overskrift', 'liste', 'tjekliste', 'citat', 'callout']);

function kanRedigereRigt(raa, b) {
  if (!b || !RIGE_BLOKKE.has(b.slags)) return false;
  if (typeof saguRedigering === 'undefined') return false;
  try {
    const html = saguMarkdown.render(raa, renderValg()).html.trim();
    return saguRedigering.tilMarkdown(html) === raa;
  } catch { return false; }
}

/*
 * Vaerktoejslinjen staar ved BLOKKEN, ikke i notens vaerktoejsraekke.
 *
 * Samme begrundelse som hjaelpeknappen ved siden af: raekken i toppen er
 * rullet vaek paa en telefon, netop naar man skriver. En knap skal vaere dér,
 * hvor handlingen er.
 *
 * Ingen gennemstregning: Andreas bad udtrykkeligt om at lade den ud
 * (2026-09-05), og en knap, ingen har bedt om, er en knap, der skal
 * vedligeholdes.
 */
/* Knapperne i den RAA tekst - de skriver markdown (se `raaOmslut`). */
const RAA_VAERKTOEJER = [
  { goer: 'fed', navn: 'Bold', vis: '<b>B</b>' },
  { goer: 'kursiv', navn: 'Italic', vis: '<i>I</i>' },
  { goer: 'kode', navn: 'Code', vis: '&lt;/&gt;' },
  { goer: 'link', navn: 'Link', vis: 'Link', tekst: true },
  { goer: 'tjek', navn: 'Checklist', vis: icon('tjekboks', 15) },
];

/**
 * Markdown om det markerede i et tekstfelt. REN: tekst og markering ind,
 * erstatning ud - saa den kan proeves uden en DOM.
 *
 * @returns {{fra, til, ny, selA, selB}} erstat `fra..til` med `ny`, og
 *   markér `selA..selB` bagefter (absolutte positioner i den NYE tekst).
 */
function raaOmslut(vaerdi, a, b, hvad) {
  const v = String(vaerdi);
  if (hvad === 'tjek') {
    // Hele linjerne i markeringen - samme regel som knappen i den rige blok.
    const fra = v.lastIndexOf('\n', a - 1) + 1;
    let til = v.indexOf('\n', b > a && v[b - 1] === '\n' ? b - 1 : b);
    if (til < 0) til = v.length;
    const linjer = v.slice(fra, til).split('\n');
    const fyldte = linjer.filter((l) => l.trim());
    const alle = fyldte.length > 0 && fyldte.every((l) => TJEK_LINJE.test(l));
    const ny = linjer.map((l) => {
      if (!l.trim()) return l;
      if (alle) return l.replace(TJEK_LINJE, '$1');
      const uden = TJEK_LINJE.test(l) ? l.replace(TJEK_LINJE, '$1') : l.replace(BLOKMAERKE, '$1');
      const ind = (uden.match(/^\s*/) || [''])[0];
      return `${ind}- [ ] ${uden.slice(ind.length)}`;
    }).join('\n');
    return { fra, til, ny, selA: fra + ny.length, selB: fra + ny.length };
  }
  if (hvad === 'link') {
    const tekst = v.slice(a, b);
    const erAdr = /^https?:\/\/\S+$/.test(tekst);
    // En markeret ADRESSE bliver maalet; en markeret tekst bliver teksten, og
    // adressen er det, man skriver bagefter - den staar markeret.
    const ny = erAdr ? `[](${tekst})` : `[${tekst}](https://)`;
    const selA = erAdr ? a + 1 : a + tekst.length + 3;
    return { fra: a, til: b, ny, selA, selB: erAdr ? a + 1 : selA + 8 };
  }
  const mk = { fed: '**', kursiv: '*', kode: '`' }[hvad];
  if (!mk) return null;
  // Staar markeringen allerede i maerkerne, tages de af igen.
  if (v.slice(a - mk.length, a) === mk && v.slice(b, b + mk.length) === mk
      && !(mk === '*' && (v[a - 2] === '*' || v[b + 1] === '*'))) {
    return { fra: a - mk.length, til: b + mk.length, ny: v.slice(a, b),
      selA: a - mk.length, selB: b - mk.length };
  }
  return { fra: a, til: b, ny: `${mk}${v.slice(a, b)}${mk}`, selA: a + mk.length, selB: b + mk.length };
}

/** Udfoer `raaOmslut` i feltet - gennem browserens indsaet, saa ⌘Z virker. */
function raaFormat(felt, hvad) {
  const r = raaOmslut(felt.value, felt.selectionStart, felt.selectionEnd, hvad);
  if (!r) return;
  felt.focus();
  felt.setSelectionRange(r.fra, r.til);
  let ok = false;
  try { ok = document.execCommand('insertText', false, r.ny); } catch { ok = false; }
  if (!ok) {
    felt.setRangeText(r.ny, r.fra, r.til, 'end');
    felt.dispatchEvent(new Event('input', { bubbles: true }));
  }
  felt.setSelectionRange(r.selA, r.selB);
}

/** Knapperne over et RAA felt: fil, markdown-knapperne og datoerne. */
function bindRaaVaerktoej(felt) {
  const linje = document.getElementById('blokVaerktoej');
  if (!linje || !felt) return;
  const stop = (e) => { e.preventDefault(); e.stopPropagation(); };
  linje.querySelectorAll('[data-raagoer]').forEach((k) => {
    k.addEventListener('mousedown', (e) => { stop(e); raaFormat(felt, k.dataset.raagoer); });
  });
  linje.querySelectorAll('[data-genvej]').forEach((k) => {
    k.addEventListener('mousedown', (e) => {
      stop(e);
      const g = TEKSTGENVEJE.find((x) => x.ord === k.dataset.genvej);
      if (!g) return;
      felt.focus();
      let ok = false;
      try { ok = document.execCommand('insertText', false, g.lav(new Date())); } catch { ok = false; }
      if (!ok) indsaetITekst(felt, g.lav(new Date()));
    });
  });
  const fil = linje.querySelector('[data-fil]');
  if (fil) {
    fil.addEventListener('mousedown', stop);
    fil.addEventListener('click', (e) => {
      stop(e);
      const inp = document.createElement('input');
      inp.type = 'file';
      inp.multiple = true;
      inp.style.display = 'none';
      document.body.appendChild(inp);
      inp.addEventListener('change', async () => {
        const valgte = [...inp.files];
        inp.remove();
        for (const f of valgte.slice(0, 20)) await indsaetFil(f, felt);
        // Filvaelgeren tog fokus, og feltet lukkede imens. Filen ER lagt i
        // noten (feltets `input` skriver den) - nu skal den ogsaa kunne ses.
        if (!felt.isConnected) tegnKrop();
      });
      inp.click();
    });
  }
}

const VAERKTOEJER = [
  { goer: 'strong', navn: 'Bold', tast: '⌘B', vis: '<b>B</b>' },
  { goer: 'em', navn: 'Italic', tast: '⌘I', vis: '<i>I</i>' },
  { goer: 'u', navn: 'Underline', tast: '⌘U', vis: '<u>U</u>' },
  { goer: 'code', navn: 'Code', tast: '', vis: '&lt;/&gt;' },
];

/*
 * Dato og tid som KNAPPER (Andreas bad om det 2026-09-05).
 *
 * De samme tre, som `/dmy`, `/hhmm` og `/now` skriver - og de tegnes af
 * SAMME bord, saa en knap aldrig kan indsaette noget andet end genvejen.
 * Genvejene virker stadig; knapperne er for dem, der ikke husker ordene.
 */
const DATOKNAPPER = [
  { ord: '/dmy', vis: 'Date' },
  { ord: '/hhmm', vis: 'Time' },
  { ord: '/now', vis: 'Now' },
];

/*
 * MD-knappen: den samme blok, vist som markdown (F33).
 *
 * »kan du efter Now tilfoeje en knap som skifter visningen til markdown, saa
 * man fx kan rette overskriften i et URL link« (Andreas, 2026-09-07).
 *
 * Den rige blok viser `[the docs](https://…)` som ordene »the docs«, og saa
 * er der ikke noget at saette markoeren i, hvis det er NAVNET, man vil rette.
 * Kilden er stadig markdown - den er bare gemt bag visningen - saa knappen
 * viser den frem igen. Det er den samme raa blok, som en tabel eller en
 * kodeblok altid har aabnet i; den er nu ogsaa noget, man kan VAELGE.
 *
 * Den staar sidst, efter Now, som han bad om - og den er den ENESTE knap i
 * raekken, naar man staar i markdown, for B/I/U kan ikke noget dér.
 */
/*
 * Markdown-maerket (en ramme med M og en pil ned) i stedet for bogstaverne »MD«
 * (Andreas, 2026-10-07). Tegnet som de andre ikoner: streger i `currentColor`,
 * saa det foelger temaet og den trykkede tilstand. Navnet staar stadig i
 * title/aria-label, saa en skaermlaeser og et tooltip siger, hvad den goer.
 */
const MD_MAERKE = '<svg class="md-maerke" width="24" height="16" viewBox="0 0 24 16" fill="none" stroke="currentColor"'
  + ' stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
  + '<rect x="1" y="1" width="22" height="14" rx="2.6"/>'
  + '<path d="M5 11.2V4.8l3 3.6 3-3.6v6.4"/><path d="M17.4 4.8v6.2M14.9 8.7l2.5 2.5 2.5-2.5"/></svg>';

function mdKnapHtml(rigt) {
  const navn = rigt ? 'Edit as Markdown' : 'Back to formatted text';
  return `<button type="button" class="vt-knap vt-md" data-raa="1" tabindex="-1"
      aria-pressed="${rigt ? 'false' : 'true'}"
      title="${navn}" aria-label="${navn}">${MD_MAERKE}</button>`;
}

/*
 * »Hele noten« - MD-knappens omfang (F34).
 *
 * MD viser den blok, man staar i. Naar man skal flytte et afsnit op over et
 * andet, rette en tabel eller klippe paa tvaers, er det ikke blokken, der er
 * arbejdsemnet - det er noten. Den knap staar derfor KUN i markdown-raekken:
 * »hele noten som markdown« giver kun mening, naar man allerede har sagt
 * markdown, og i den rige raekke ville den vaere en tredje ting at forstaa.
 *
 * Den samme flade findes i forvejen som en indstilling (`editWhole`, »et
 * klik aabner hele noten«). Forskellen er varigheden: indstillingen gaelder
 * hver note, hver dag - knappen gaelder den note, man staar i nu.
 */
function helNoteKnapHtml() {
  const hel = !!editor.raaNote;
  const navn = hel ? 'Back to this paragraph' : 'Edit the whole note as Markdown';
  return `<button type="button" class="vt-knap vt-tekst vt-hel" data-helnote="1" tabindex="-1"
      aria-pressed="${hel}" title="${navn}" aria-label="${navn}">Whole note</button>`;
}

/**
 * Raekken over blokken. `rigt` er visningen; `medMd` er, om der ER en vej
 * tilbage til den formaterede tekst - en tabel har ingen.
 */
function vaerktoejslinjeHtml(rigt, medMd = true) {
  // I markdown er der kun vejen tilbage og omfanget. En fed-knap, der ikke
  // kunne goere noget, ville vaere en knap, der loej.
  /*
   * I markdown staar de SAMME knapper - de skriver bare markdown om det
   * markerede (`raaOmslut`). Foer stod her kun MD og »Whole note« med
   * begrundelsen, at en fed-knap ingenting kunne i raa tekst. Paa en telefon
   * er det forkert: `**` er langt vaek paa tastaturet, og en tabel, en
   * kodeblok og hele noten som markdown er alle raa (Andreas, 2026-09-25:
   * »hjaelpemenuen dukker ikke altid op paa mobil, saa man kan lave tekst
   * fed«).
   */
  if (!rigt) {
    return `<div class="blok-vaerktoej" id="blokVaerktoej">
    <button type="button" class="vt-knap" data-fil="1" tabindex="-1"
      title="Add an image or a file" aria-label="Add an image or a file">${icon('klips', 15)}</button>
    <span class="vt-skel" aria-hidden="true"></span>
    ${RAA_VAERKTOEJER.map((v) => `
    <button type="button" class="vt-knap${v.tekst ? ' vt-tekst' : ''}" data-raagoer="${v.goer}" tabindex="-1"
      title="${esc(v.navn)}" aria-label="${esc(v.navn)}">${v.vis}</button>`).join('')}
    <span class="vt-skel" aria-hidden="true"></span>
    ${DATOKNAPPER.map((o) => {
    const g = TEKSTGENVEJE.find((x) => x.ord === o.ord);
    return g ? `<button type="button" class="vt-knap vt-tekst" data-genvej="${g.ord}" tabindex="-1"
      title="${esc(g.navn)} (${esc(g.ord)})" aria-label="${esc(g.navn)}">${o.vis}</button>` : '';
  }).join('')}
    ${medMd ? mdKnapHtml(false) : ''}${helNoteKnapHtml()}</div>`;
  }
  const genvej = (o) => {
    const g = TEKSTGENVEJE.find((x) => x.ord === o.ord);
    return g ? `<button type="button" class="vt-knap vt-tekst" data-genvej="${g.ord}"
      tabindex="-1" title="${esc(g.navn)} (${esc(g.ord)}) — ${esc(g.eksempel)}"
      aria-label="${esc(g.navn)}">${o.vis}</button>` : '';
  };
  /*
   * Vedhaeft staar FOERST.
   *
   * Paa en telefon er det den vigtigste knap i raekken - og stod den sidst,
   * lagde den sig ind under hjaelpeknappen, som ligger absolut i hoejre
   * hjoerne (maalt paa 420 px: to px overlap, selv med margen). Den vigtigste
   * knap skal ikke vaere den, der bliver klemt.
   */
  return `<div class="blok-vaerktoej" id="blokVaerktoej">
    <button type="button" class="vt-knap" data-fil="1" tabindex="-1"
      title="Add an image or a file" aria-label="Add an image or a file">${icon('klips', 15)}</button>
    <span class="vt-skel" aria-hidden="true"></span>
    ${VAERKTOEJER.map((v) => `
    <button type="button" class="vt-knap" data-goer="${v.goer}" tabindex="-1"
      title="${esc(v.navn)}${v.tast ? ` (${v.tast})` : ''}"
      aria-label="${esc(v.navn)}">${v.vis}</button>`).join('')}
    <button type="button" class="vt-knap" data-blokform="tjekliste" tabindex="-1"
      title="Checklist" aria-label="Checklist">${icon('tjekboks', 15)}</button>
    <span class="vt-skel" aria-hidden="true"></span>
    ${DATOKNAPPER.map(genvej).join('')}
    ${mdKnapHtml(true)}</div>`;
}

/**
 * Er markoeren allerede inde i `tag` - og hvor?
 *
 * Bruges baade til at slaa fra igen og til at vise knappen som trykket ned.
 */
/**
 * Er HELE markeringen inde i `tag`?
 *
 * `commonAncestorContainer` og ikke `startContainer`: med `startContainer`
 * spurgte vi kun, om markeringen BEGYNDTE inde i tag'et. En markering fra
 * »alfa« ind i et fedt »beta« svarede derfor nej og blev pakket ind én gang
 * til - resultatet var `**alfa **beta******** gamma`, som hverken kunne
 * laeses eller fortrydes (meldt af Andreas 2026-09-05).
 */
function omsluttendeTag(vaert, tag) {
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount) return null;
  let n = sel.getRangeAt(0).commonAncestorContainer;
  while (n && n !== vaert) {
    if (n.nodeType === 1 && n.tagName.toLowerCase() === tag) return n;
    n = n.parentNode;
  }
  return null;
}

/** Elementet vaek, indholdet bliver staaende paa dets plads. */
function pakUd(el) {
  const foraeldre = el.parentNode;
  if (!foraeldre) return;
  while (el.firstChild) foraeldre.insertBefore(el.firstChild, el);
  foraeldre.removeChild(el);
}

/** Pak markeringen ind i `tag` - eller pak den ud igen, hvis den allerede er det. */
function omslut(vaert, tag) {
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount) return;
  const alt = omsluttendeTag(vaert, tag);
  if (alt) { pakUd(alt); return; }

  const r = sel.getRangeAt(0);
  const el = document.createElement(tag);
  /*
   * Intet markeret: knappen gaelder det, man skriver HEREFTER.
   *
   * Foer gjorde den ingenting, og saa kunne man vaelge fed, skrive - og faa
   * almindelig tekst (meldt af Andreas 2026-09-05). Men det er netop den vej,
   * man bruger en vaerktoejslinje: vaelg fed, skriv ordet. Et tomt element med
   * markoeren indeni giver praecis det. Tomme rester ryddes i `gemRigBlok()`.
   */
  if (r.collapsed) {
    r.insertNode(el);
    const inde = document.createRange();
    inde.setStart(el, 0);
    inde.collapse(true);
    sel.removeAllRanges();
    sel.addRange(inde);
    return;
  }

  el.appendChild(r.extractContents());
  // Det SAMME tag inde i det nye ville give `**alfa **beta****`. Markeringen
  // kan sagtens have taget et fedt stykke med; det skal bare vaere ÉT lag.
  el.querySelectorAll(tag).forEach(pakUd);
  r.insertNode(el);
  // Markeringen skal blive staaende paa det, man lige formaterede.
  const ny = document.createRange();
  ny.selectNodeContents(el);
  sel.removeAllRanges();
  sel.addRange(ny);
}

/*
 * Live-formatering: taster man det tegn, der LUKKER en konstruktion, bliver
 * den til formatering med det samme.
 *
 * Det sker som en maalrettet erstatning ved markoeren - ikke som en
 * gentegning af blokken. En gentegning ville flytte markoeren, og saa kunne
 * man ikke skrive videre.
 *
 * `md`-feltet er det tegn, kilden brugte: `_kursiv_` skal komme tilbage som
 * `_kursiv_`, ikke som `*kursiv*` (§38).
 */
const LIVE = [
  { re: /\*\*([^*\n]+)\*\*$/, tag: 'strong', foran: '*' },
  { re: /__([^_\n]+)__$/, tag: 'strong', foran: '_', md: '_' },
  { re: /\*([^*\n]+)\*$/, tag: 'em', foran: '*' },
  { re: /_([^_\n]+)_$/, tag: 'em', foran: '_', md: '_' },
  { re: /`([^`\n]+)`$/, tag: 'code', foran: '`' },
];

/** Erstat teksten lige foer markoeren med noget andet. Markoeren ender efter. */
function byttVedMarkoer(knude, start, slut, tekst) {
  const sel = window.getSelection();
  const r = document.createRange();
  r.setStart(knude, start);
  r.setEnd(knude, slut);
  r.deleteContents();
  const t = document.createTextNode(tekst);
  r.insertNode(t);
  const efter = document.createRange();
  efter.setStartAfter(t);
  efter.collapse(true);
  sel.removeAllRanges();
  sel.addRange(efter);
  return t;
}

/*
 * Skriv tekst ind, hvor markoeren staar - uanset HVAD den staar i.
 *
 * `markoerTekst()` nedenfor kraever en tekstknude, fordi den skal laese
 * BAGLAENS efter en genvej. En knap skal ikke: den skal virke, ogsaa naar
 * markoeren staar paa en elementgraense - fx lige efter et fedt ord, hvor
 * `anchorNode` er `<p>`'et og ikke tekst. Foerste udgave brugte
 * `markoerTekst()` til begge, og saa gjorde dato-knapperne ingenting dér.
 */
function indsaetVedMarkoer(vaert, tekst) {
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount || !vaert.contains(sel.anchorNode)) return false;
  const r = sel.getRangeAt(0);
  /*
   * Staar markoeren paa SELVE feltet - altsaa uden for afsnittet - ville et
   * indsat tekstnode blive en blok for sig, og knappen lavede et nyt afsnit
   * i stedet for at skrive datoen dér, hvor man stod. Flyt ind i det sidste
   * element i stedet.
   */
  if (r.startContainer === vaert) {
    const sidste = vaert.lastElementChild;
    if (sidste) {
      r.selectNodeContents(sidste);
      r.collapse(false);
    }
  }
  r.deleteContents();
  const t = document.createTextNode(tekst);
  r.insertNode(t);
  const efter = document.createRange();
  efter.setStartAfter(t);
  efter.collapse(true);
  sel.removeAllRanges();
  sel.addRange(efter);
  return true;
}

/** Tekstknuden og forskydningen ved markoeren - eller null. */
function markoerTekst(vaert) {
  const sel = window.getSelection();
  if (!sel || !sel.isCollapsed || !sel.rangeCount) return null;
  const knude = sel.anchorNode;
  if (!knude || knude.nodeType !== 3 || !vaert.contains(knude)) return null;
  return { knude, pos: sel.anchorOffset };
}

/*
 * `/dmy`, `/hhmm` og `/now` i den RIGE blok (F31).
 *
 * De har virket i det raa felt siden F27, men `byttedeTekstgenvej()` er
 * skrevet til et `<textarea>` (`setRangeText`), og den rige blok fik den
 * aldrig. »Nu hvor min /now m.m. ikke virker« - Andreas, 2026-09-05. Samme
 * bord, samme regler; kun udskiftningen er en anden.
 */
function rigTekstgenvej(vaert) {
  const m = markoerTekst(vaert);
  if (!m) return false;
  const foer = m.knude.data.slice(0, m.pos);
  for (const g of TEKSTGENVEJE) {
    if (!foer.endsWith(g.ord)) continue;
    // Kun ved linjestart eller efter et mellemrum - ellers rammer den midt i
    // et ord som `og/dmy`. Samme regel som i det raa felt.
    const tegnFoer = foer[foer.length - g.ord.length - 1];
    if (tegnFoer !== undefined && !/\s/.test(tegnFoer)) continue;
    byttVedMarkoer(m.knude, m.pos - g.ord.length, m.pos, g.lav(new Date()));
    return true;
  }
  return false;
}

/*
 * `[[note-titel]]`-forslagene i den rige blok (F31).
 *
 * Panelet, soegningen og tasterne findes allerede (p6_blokke) - de er bare
 * skrevet til et `<textarea>`. I stedet for en kopi faar de en ADAPTER, der
 * ser ud som et felt, men arbejder paa tekstknuden ved markoeren. Saa er der
 * ét sted, der bestemmer, hvordan forslagene opfoerer sig - og den dag nogen
 * retter dem, gaelder rettelsen begge editorer.
 */
function wikiAdapter(vaert, b) {
  const m = markoerTekst(vaert);
  if (!m) return null;
  const knude = m.knude;
  return {
    get value() { return knude.data; },
    set value(v) { knude.data = v; },
    selectionStart: m.pos,
    setSelectionRange(pos) {
      const sel = window.getSelection();
      const r = document.createRange();
      r.setStart(knude, Math.min(pos, knude.data.length));
      r.collapse(true);
      sel.removeAllRanges();
      sel.addRange(r);
    },
    // Panelet indsaettes ved SIDEN AF feltet - ikke inde i det. Ellers ville
    // forslagene blive en del af den tekst, man er ved at skrive.
    get parentNode() { return vaert.parentNode; },
    get nextSibling() { return vaert.nextSibling; },
    dispatchEvent() { gemRigBlok(vaert, b); },
    focus() { vaert.focus(); },
  };
}

function liveFormatering(vaert) {
  const sel = window.getSelection();
  if (!sel || !sel.isCollapsed || !sel.rangeCount) return false;
  const knude = sel.anchorNode;
  // Kun i ren tekst. Staar markoeren i et element, er der ikke en tekst at
  // laese baglaens i - og saa er der heller ikke tastet et lukketegn.
  if (!knude || knude.nodeType !== 3 || !vaert.contains(knude)) return false;
  const foer = knude.data.slice(0, sel.anchorOffset);

  for (const m of LIVE) {
    const t = m.re.exec(foer);
    if (!t || !t[1].trim()) continue;
    const start = sel.anchorOffset - t[0].length;
    /*
     * Tegnet FOER maa ikke vaere det samme.
     *
     * Ellers spiser den enkelte stjerne den dobbelte: `**fed**` ville blive
     * fanget af `*...*`-reglen med `*fed*` som indhold. Det er samme regel,
     * rendereren har (»** foer *«), bare set fra den anden side.
     */
    if (start > 0 && knude.data[start - 1] === m.foran) continue;

    const r = document.createRange();
    r.setStart(knude, start);
    r.setEnd(knude, sel.anchorOffset);
    r.deleteContents();
    const el = document.createElement(m.tag);
    if (m.md) el.setAttribute('data-md', m.md);
    el.textContent = t[1];
    r.insertNode(el);

    // Markoeren UD paa den anden side af det nye element - man er faerdig med
    // at skrive fed, naar man har tastet den sidste stjerne.
    const efter = document.createRange();
    efter.setStartAfter(el);
    efter.collapse(true);
    sel.removeAllRanges();
    sel.addRange(efter);
    /*
     * For browseren er »lige efter </code>« det samme sted som »sidst i
     * koden«, og det naeste bogstav landede INDE i den (Andreas, 2026-10-13:
     * »svaert at komme videre«). I dokumentet skriver `dokSkrivUdenfor` det
     * derfor selv uden for.
     */
    if (typeof dok !== 'undefined' && vaert === dok.el) {
      dok.udenfor = el.parentElement && el.parentElement.classList.contains('inlinekode') ? el.parentElement : el;
    }
    return true;
  }
  return false;
}

/**
 * Indsaet: fremmed HTML renses gennem den SAMME vej tilbage til markdown.
 *
 * Andreas bad om rensning (2026-09-05). Den behoever ingen egen sanitizer:
 * `tilMarkdown()` kender de tags, Sagu selv udsender, og folder alt andet ud
 * som ren tekst - saa et Word-indsaet bliver til markdown i stedet for
 * `<span style>`-suppe. Én mekanisme, to formaal; to ville kunne drive fra
 * hinanden.
 */
/*
 * Filer ind i den AABNE blok - fra indsaet, fra et traek, eller fra
 * vedhaeft-knappen. Ét sted, saa de tre veje ikke kan komme til at goere
 * hver sit.
 */
async function indsaetFilerIBlok(filer, vaert, b) {
  if (vaert && vaert === dok.el) { await dokIndsaetFiler(filer); return; }
  let lagt = 0;
  for (const f of filer.slice(0, 20)) {
    const fil = await indsaetFil(f, null);
    if (!fil || !fil.markdown) continue;
    indsaetVedMarkoer(vaert, fil.markdown);
    lagt += 1;
  }
  if (!lagt) return;
  if (vaert && vaert === dok.el) { dokTegnOmVedMarkoer(); return; }
  gemRigBlok(vaert, b);
  /*
   * Gentegn, saa billedet kan SES.
   *
   * Uden det stod der `![foto.png](sagu:...)` som raa tekst i en blok, hvis
   * hele pointe er, at man ser noten, mens man skriver i den. Markoeren ryger
   * til slutningen - det er prisen, og den er lille, naar man lige har lagt
   * et billede ind.
   */
  tegnKrop();
}

/*
 * Hvad et indsaet skal skrive: HTML'en oversat - eller den bare tekst.
 *
 * Reglen i oversaetteren er, at et ukendt tag koster sin formatering, aldrig
 * sine ord. Den kan kun holde, saa laenge oversaetteren forstaar formen -
 * gjorde den ikke det, faldt HELE indsaettet paa gulvet i tavshed, og det
 * saa ud, som om ⌘V ikke virkede (Andreas, 2026-09-07: »kun et problem paa
 * min mac, paa pc virker det fint« - se `TOM` i redigering.js).
 *
 * Den fejl er rettet dér, hvor den var. Det her er vaernet mod den naeste,
 * for udklipsholderens HTML kommer fra fremmede programmer og har ingen
 * ende: en ren tekst i noten er et lille tab, et tomt indsaet er et helt.
 */
function indsatMarkdown(html, flad) {
  const ren = html ? saguRedigering.tilMarkdown(html) : flad;
  // Tomme linjer i kanterne er Windows' indpakning, ikke indhold - se
  // `rydKanter` i redigering.js (Andreas, 2026-11-12).
  return saguRedigering.rydKanter(String(ren || '').trim() ? ren : (flad || ''));
}

async function indsaetRent(e, vaert, b) {
  const dt = e.clipboardData || e.dataTransfer;
  if (!dt) return;

  /*
   * FILER foerst - billeder, der indsaettes eller traekkes ind (F32).
   *
   * Det raa felt har kunnet det siden F4; den rige blok fik det aldrig, saa
   * »jeg kan ikke tilfoeje et billede via min iPhone« (Andreas, 2026-09-06).
   * Paa en telefon er indsaet den ENESTE vej - man kan ikke traekke en fil,
   * og en menu er langt vaek, naar tastaturet fylder halvdelen af skaermen.
   *
   * `indsaetFil()` bygger markdownen; vi laeser den bare tilbage. To steder
   * at bygge `![...]` mod `[...]` ville kunne drive fra hinanden.
   */
  logIndsaet(dt, 'dokument');
  const filer = [...(dt.files || [])];
  /*
   * Et billede kopieret FRA Sagu har baade selve billedet og HTML'en med
   * `data-md="sagu:<id>"` (se `kopierBilledeUdklip`). Saa er det HTML'en,
   * der gaelder: det samme billede, ikke en ny fil med en kopi af det.
   */
  const egetBillede = /data-md="sagu:[a-f0-9]{32}"/.test(dt.getData('text/html') || '');
  if (filer.length && !egetBillede) {
    e.preventDefault();
    await indsaetFilerIBlok(filer, vaert, b);
    return;
  }

  e.preventDefault();
  // Alt laeses FOER det foerste `await`: udklipsholderen kan kun laeses,
  // mens haendelsen staar paa - bagefter giver `getData` tomme strenge.
  const raaHtml = dt.getData('text/html');
  const flad = dt.getData('text/plain');
  // `data:`-billeder (OneNote, Word, Sagus egen kopi uden en fil ved siden
  // af) bliver til rigtige filer, foer HTML'en oversaettes - se p6.
  const html = await dataBillederTilSagu(raaHtml);
  const ren = indsatMarkdown(html, flad);
  // Markdown indsaettes som TEKST og formateres af live-reglerne bagefter -
  // saa er der kun ét sted, der laver formatering.
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount) return;
  const r = sel.getRangeAt(0);
  r.deleteContents();
  const t = document.createTextNode(String(ren || '').replace(/\r\n?/g, '\n'));
  r.insertNode(t);
  const efter = document.createRange();
  efter.setStartAfter(t);
  efter.collapse(true);
  sel.removeAllRanges();
  sel.addRange(efter);
  /*
   * I dokumentet tegnes det indsatte, saa det ser ud som det, det er: tre
   * afsnit og en liste, ikke én linje med stjerner og havelaager. Ren tekst
   * paa én linje lades i fred - saa virker ⌘Z paa den som paa alt andet.
   */
  if (vaert && vaert === dok.el) {
    if (/\n|[*_`#[\]!>~|]/.test(String(ren || ''))) dokTegnOmVedMarkoer();
    else dokTvingSkriv();
    return;
  }
  gemRigBlok(vaert, b);
}

/*
 * Tomme formaterings-elementer ryddes, FOER blokken skrives tilbage.
 *
 * `omslut()` laegger et tomt `<strong>` ved markoeren, naar man vaelger fed
 * uden at have markeret noget. Skriver man, fyldes det. Klikker man i stedet
 * et andet sted hen, ville resten blive til `****` i noten - fire stjerner,
 * ingen har skrevet. Browseren efterlader desuden selv tomme elementer, naar
 * man sletter hen over dem.
 *
 * Elementet med MARKOEREN i fredes: det er ikke en rest, det er dér, man er
 * ved at skrive.
 */
const TOMME_RYDDES = 'strong, em, u, code, del';

function rydTomme(vaert) {
  const sel = window.getSelection();
  const hvor = sel && sel.rangeCount ? sel.getRangeAt(0).commonAncestorContainer : null;
  vaert.querySelectorAll(TOMME_RYDDES).forEach((el) => {
    if (el.textContent !== '' || el.querySelector('img')) return;
    if (hvor && (el === hvor || el.contains(hvor))) return;
    el.remove();
  });
}

/*
 * Enter og ⌘/Ctrl+Enter i den rige blok (F32).
 *
 * »Kan du lave saa den kun laver et nyt afsnit hvis man benytter command +
 * enter? Hvis man bare bruger enter saa bliver det i samme afsnit?«
 * (Andreas, 2026-09-05).
 *
 * Browserens egen opfoersel er den modsatte: Enter laver et nyt afsnit,
 * Shift+Enter et blødt linjeskift. Vi vender den om, saa den mest brugte
 * tast goer det mest almindelige - at skrive videre paa naeste linje i det
 * samme afsnit.
 *
 * `execCommand` er markeret som udgaaet, men er stadig den eneste vej til
 * browserens EGEN haandtering af de to slags linjeskift - inklusive dens
 * fortrydelseshistorik. En haandlavet udgave ville skulle vedligeholde den
 * selv. Derfor bruges den, og derfor er der en reserve nedenunder.
 */
function nytLinjeskift(vaert, nytAfsnit) {
  const kommando = nytAfsnit ? 'insertParagraph' : 'insertLineBreak';
  try {
    if (document.execCommand(kommando)) return true;
  } catch { /* faldet igennem - se reserven */ }
  /*
   * Reserven daekker kun det bloede linjeskift; et nyt afsnit uden
   * `execCommand` ville kraeve, at vi selv delte elementet, og et halvt delt
   * afsnit er vaerre end ingenting. Kan browseren ikke kommandoen, faar man
   * et linjeskift - og markdown gør resten, naar blokken skrives tilbage.
   */
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount) return false;
  const r = sel.getRangeAt(0);
  r.deleteContents();
  const br = document.createElement('br');
  r.insertNode(br);
  const efter = document.createRange();
  efter.setStartAfter(br);
  efter.collapse(true);
  sel.removeAllRanges();
  sel.addRange(efter);
  return true;
}

/*
 * Er feltet tomt? Klassen styrer pladsholderen.
 *
 * CSS kan ikke spoerge, om et element har tekst i sig - se `.rig-felt.tom` i
 * style.css for hele historien. `textContent` kan, og den ser hverken `<br>`
 * eller tomme elementer som indhold.
 */
function maerkTomt(vaert) {
  vaert.classList.toggle('tom', !vaert.textContent.trim());
}

/** Blokkens HTML tilbage til markdown og ind i noten. */
function gemRigBlok(vaert, b) {
  // I dokumentet (v85) er det observatoeren, der ved, hvad der er roert.
  if (vaert && vaert === dok.el) { rydTomme(vaert); dokTvingSkriv(); return; }
  rydTomme(vaert);
  maerkTomt(vaert);
  const md = saguRedigering.tilMarkdown(vaert.innerHTML);
  skrivBlokTilbage(md, b);
}

/*
 * Feltet bliver staaende i syne, mens siden faar sin endelige hoejde.
 *
 * Billedernes plads er sat af paa forhaand for alt, vi har set foer
 * (`billedMaal` i p6) - men et billede, man ALDRIG har rullet ned til, er
 * ikke hentet endnu, og med `loading="lazy"` bliver det foerst hentet nu.
 * Naar det saa lander, vokser alt over feltet, og feltet skubbes ud under
 * kanten, mens man skriver i det.
 *
 * Derfor: hver gang et billede, der ikke var inde, bliver faerdigt, hentes
 * feltet tilbage i syne. `block: 'nearest'` goer INTET, naar det allerede
 * staar der - saa den, der ikke havde problemet, maerker ikke noget.
 *
 * To ting stopper den, og begge er den samme regel: den maa aldrig tage
 * roret fra brugeren.
 *
 *   - Ruller man selv, har man taget over. Saa holder vi op.
 *   - Er feltet ikke laengere det, man staar i, er der intet at foelge.
 */
function holdBlokISyne(host) {
  const felt = host.querySelector('.blok-felt');
  if (!felt) return;
  const venter = [...host.querySelectorAll('img')].filter((b) => !b.complete);
  if (!venter.length) return;

  let egenRulning = false;
  const stop = () => { egenRulning = true; };
  window.addEventListener('wheel', stop, { once: true, passive: true });
  window.addEventListener('touchmove', stop, { once: true, passive: true });

  const hentTilbage = () => {
    if (egenRulning || !felt.isConnected || document.activeElement !== felt) return;
    felt.scrollIntoView({ block: 'nearest' });
  };
  for (const b of venter) {
    b.addEventListener('load', hentTilbage, { once: true });
    b.addEventListener('error', hentTilbage, { once: true });
  }
}

/*
 * Blokken bliver en tjekliste - eller holder op med at vaere det (F33).
 *
 * »Kan du tilfoeje checklist til skrive menuen foer Date?« (Andreas,
 * 2026-09-07).
 *
 * Knappen arbejder paa MARKDOWNEN, ikke paa den viste HTML. Den kunne have
 * pakket linjerne ind i `<li class="tjek">` og ladet oversaetteren om
 * resten, men saa ville der vaere to steder, der bestemte, hvordan en
 * tjekliste ser ud - og de to ville drive fra hinanden. Markdown er
 * sandheden i databasen; saa er markdown ogsaa dét, knappen skriver.
 *
 * ── Én linje, ét punkt ────────────────────────────────────────────────────
 *
 * Alle linjer i blokken bliver til punkter, og en linje, der allerede baerer
 * et maerke - et bullet, et nummer, en overskrift, et citattegn - lægger det
 * fra sig foerst. Ellers ville et punkt hedde »## Onsdag« med to synlige
 * havelaager, fordi en overskrift inde i et listepunkt ikke er en
 * overskrift.
 *
 * Er ALLE linjer allerede tjekpunkter, tager knappen dem af igen. En knap,
 * der kun kan én vej, er en knap, man ikke toer trykke paa.
 */
const TJEK_LINJE = /^(\s*)[-*+]\s+\[[ xX]\](?:\s+|$)/;
const BLOKMAERKE = /^(\s*)(?:#{1,6}\s+|>\s?|[-*+]\s+|\d+[.)]\s+)?/;

function skiftTjekliste(vaert, b) {
  // Skriv blokken tilbage foerst: saa passer `b.til`, og der er kun ét sted,
  // der oversaetter HTML til markdown.
  gemRigBlok(vaert, b);
  // I dokumentet er blokken den, markoeren staar i.
  if (vaert && vaert === dok.el) b = dokBlokVedMarkoer();
  if (!b) return;
  const linjer = editor.note.body.split('\n').slice(b.fra, b.til + 1);
  const fyldte = linjer.filter((l) => l.trim());
  const alle = fyldte.length > 0 && fyldte.every((l) => TJEK_LINJE.test(l));

  const ny = linjer.map((l) => {
    if (!l.trim()) return l;
    if (alle) return l.replace(TJEK_LINJE, '$1');
    /*
     * Et punkt, der ALLEREDE er et tjekpunkt, maa ikke faa en boks til.
     *
     * `BLOKMAERKE` tager bullet'et og efterlader `[ ]` som almindelige tegn,
     * og linjen blev til »- [ ] [ ] en«. Det sker kun, naar nogle af
     * linjerne er punkter og andre ikke er - altsaa netop i den blok, man er
     * midt i at lave om. Fundet af proeven, ikke af et oeje.
     */
    const uden = TJEK_LINJE.test(l) ? l.replace(TJEK_LINJE, '$1') : l.replace(BLOKMAERKE, '$1');
    const indryk = (uden.match(/^\s*/) || [''])[0];
    return `${indryk}- [ ] ${uden.slice(indryk.length)}`;
  });

  skrivBlokTilbage(ny.join('\n'), b);
  // Blokken skifter SLAGS, og det kan kun ses ved at tegne den igen.
  tegnKrop();
}

/*
 * Code over flere linjer bliver en KODEBLOK, ikke inline-kode.
 *
 * »jeg proevede at lave noget tekst ind og lave det til en kode. men det
 * virkede ikke rigtigt« (Andreas, 2026-09-14). Et PowerShell-script paa
 * tolv linjer blev pakket i ét par backticks. Inline-kode kan ikke gaa over
 * en linje - hverken i markdown eller i `inline()`, der kun finder
 * `[^`\n]+` - saa backtickerne stod der bare som tegn, og scriptet blev
 * vist som almindelig tekst med `__` og `*` klar til at blive formatering.
 *
 * Knappen svarer derfor paa det, man markerede: inden for én linje er det
 * et ord eller en kommando (inline), over flere linjer er det et stykke kode
 * (en blok). Én knap, der goer det rigtige, frem for en knap mere, man skal
 * vide at vaelge.
 *
 * ── Koden er KILDEN - ikke det, den rige blok viste ──────────────────────
 *
 * Foerste udgave tog markeringens tekst (`Selection.toString()`), og i
 * browseren mistede scriptet sin indrykning: HTML viser ikke mellemrum i
 * starten af en linje, saa markeringen har dem heller ikke. `**fed**` blev
 * til »fed«. I kode er begge dele en del af koden. Markdownen er det, man
 * skrev eller indsatte - tegn for tegn - og det er dén, blokken skal have.
 *
 * Den findes ved at saette to maerker i DOM'en, lade den ene oversaetter
 * (`gemRigBlok`) skrive blokken, og skaere ved maerkerne: foer, kode, efter.
 */
const KODE_START = '\uE000';
const KODE_SLUT = '\uE001';

function markeringOverFlereLinjer() {
  const sel = window.getSelection();
  return !!(sel && sel.rangeCount && !sel.isCollapsed && sel.toString().replace(/\n+$/, '').includes('\n'));
}

/** Ren tekst ind, ren tekst ud: blokkens nye markdown. */
function kodeblokMarkdown(foer, kode, efter) {
  // Tomme linjer i kanterne vaek, men ikke mellemrummene foran foerste
  // linje: de er indrykning.
  const krop = String(kode).replace(/\r\n?/g, '\n').replace(/^[ \t]*\n+/, '').replace(/\s+$/, '');
  const dele = [];
  if (String(foer).trim()) dele.push(String(foer).replace(/\s+$/, ''));
  dele.push(`\`\`\`\n${krop}\n\`\`\``);
  if (String(efter).trim()) dele.push(String(efter).replace(/^\s+/, ''));
  // Tomme linjer omkring: kodeblokken er sin egen blok, og teksten omkring
  // den bliver de afsnit, den var.
  return dele.join('\n\n');
}

function lavKodeblok(vaert, b) {
  const sel = window.getSelection();
  const r = sel.getRangeAt(0);
  const slut = r.cloneRange();
  slut.collapse(false);
  slut.insertNode(document.createTextNode(KODE_SLUT));
  r.insertNode(document.createTextNode(KODE_START));

  gemRigBlok(vaert, b);
  // I dokumentet kan markeringen gaa over flere blokke: dem alle.
  if (vaert && vaert === dok.el) b = dokBlokMed(KODE_START, KODE_SLUT);
  if (!b) return;
  const md = editor.note.body.split('\n').slice(b.fra, b.til + 1).join('\n');
  const i = md.indexOf(KODE_START);
  const j = md.indexOf(KODE_SLUT);
  const rens = (s) => s.split(KODE_START).join('').split(KODE_SLUT).join('');
  if (i < 0 || j < i) {
    // Maerkerne kom ikke igennem oversaetteren. Saa hellere intet end en
    // halv blok: tag dem ud igen og lad teksten staa, som den stod.
    skrivBlokTilbage(rens(md), b);
    lukBlok();
    return;
  }
  const ny = kodeblokMarkdown(rens(md.slice(0, i)), rens(md.slice(i + 1, j)), rens(md.slice(j + 1)));
  skrivBlokTilbage(ny, b);
  /*
   * Og kodeblokken AABNES, med markoeren i koden - som i Notion. Foer blev
   * den bare tegnet, og man skulle klikke i den for at skrive videre.
   * Blokken skifter SLAGS og bliver til flere; aabningen tegner noten af den
   * nye markdown, saa maerkerne kan ikke komme med ud.
   */
  const hegn = ny.split('\n').findIndex((l) => /^```/.test(l));
  editor.raaBlok = false;
  editor.raaNote = false;
  editor.aabenBlok = b.fra + Math.max(0, hegn);
  tegnKrop();
}

/*
 * Kode-knappen: hvornaar er det en KODEBLOK og ikke `kode` i linjen?
 *
 * »kan du lave saa 1 linje kode, bliver vist paa samme maade som en multi
 * linje kode blok?« (Andreas, 2026-10-13). En markering over flere linjer,
 * en HEL linje (afsnittets tekst, intet andet) eller en tom linje giver en
 * kodeblok. Kun et stykke af en linje bliver inline-kode.
 */
function kodeKnapGiverBlok(vaert) {
  if (markeringOverFlereLinjer()) return true;
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount) return false;
  const r = sel.getRangeAt(0);
  if (!vaert.contains(r.startContainer)) return false;
  const start = r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentElement;
  const blok = start && start.closest('p, h1, h2, h3, h4, h5, h6');
  if (!blok || !vaert.contains(blok) || !r.intersectsNode(blok)) return false;
  const ren = (x) => String(x).replace(/\s+/g, ' ').trim();
  const hele = ren(blok.textContent);
  if (!hele) return r.collapsed;
  /*
   * En linje, der i forvejen ER kode i linjen fra ende til anden (den gule
   * markering - typisk importeret fra Notion): knappen goer den til en
   * kodeblok i stedet for at tage koden af (Andreas, 2026-10-13).
   */
  const koder = blok.querySelectorAll('code');
  if (koder.length === 1 && ren(koder[0].textContent) === hele) return true;
  if (r.collapsed) return false;
  return ren(sel.toString()) === hele;
}

/**
 * Ren: et afsnits eller en overskrifts linjer -> koden i en kodeblok.
 * `#`, `>` og ét par backticks om det hele tages af - de er formen, ikke koden.
 */
function linjerTilKode(linjer) {
  let kode = linjer.map((x) => x.replace(/^\s{0,3}(#{1,6}\s+|#{1,6}$|>\s?)/, '')).join('\n').trim();
  const m = /^(`+)([\s\S]+?)\1$/.exec(kode);
  if (m && !m[2].includes(m[1])) kode = m[2].trim();
  return kode;
}

/*
 * MD-knappen. Ét sted, fordi den findes baade i den rige og i den raa blok.
 *
 * `mousedown` med preventDefault og ikke `click`: et klik ville tage fokus
 * fra feltet, og `blur` lukker blokken - saa var man ude af det, man skrev
 * i, i stedet for at se det som markdown. Samme greb som resten af raekken.
 */
/*
 * Er fokus stadig INDE i den blok, man skriver i?
 *
 * ÉT sted, fordi der er tre ting at staa i: det rige felt, det raa felt og
 * vaerktoejslinjen. Reglen stod to steder - én gang ved hvert felt - og hver
 * af dem kendte kun sit eget: den rige blok regnede `blokFelt` for »uden
 * for noten«.
 *
 * Det gik godt, saa laenge man ikke kunne skifte felt uden at lukke
 * blokken. Fra F33 kan man - MD-knappen goer netop det - og saa lukkede
 * blokken i stedet for at skifte visning (maalt i browseren, 2026-09-07).
 * To rigtige regler, der ikke vidste om hinanden; nu er der én.
 */
function fokusErIBlokken() {
  const a = document.activeElement;
  if (!a) return false;
  return a.id === 'blokRigt' || a.id === 'blokFelt' || a.id === 'kodeSprog'
    || (typeof a.closest === 'function' && !!a.closest('#blokVaerktoej'));
}

/**
 * Hvilken blok staar markoeren i - i det RAA felt?
 *
 * Bruges, naar man forlader hele-noten-visningen: man skal lande i det
 * afsnit, man stod i, ikke i toppen af en note paa hundrede afsnit. Det er
 * samme regel som den anden vej (`tegnHeleNoten` saetter markoeren ved
 * `aabenBlok`), og uden den ville de to knapper vaere en rundtur, hvor man
 * mister sin plads hver gang.
 */
function blokVedMarkoer(felt) {
  if (!felt || typeof felt.selectionStart !== 'number') return editor.aabenBlok;
  const foer = felt.value.slice(0, felt.selectionStart);
  const linje = foer.split('\n').length - 1;
  const b = saguMarkdown.blokke(felt.value).find((x) => x.fra <= linje && x.til >= linje);
  // Ingen blok: markoeren staar paa en tom linje. DEN linje er saa maalet -
  // `tegnMedAabenBlok` tager en tom linje som en tom blok.
  return b ? b.fra : linje;
}

/*
 * De to knapper i markdown-raekken - og hvorfor de er to.
 *
 * MD er FORMEN: markdown eller den formaterede tekst. »Whole note« er
 * OMFANGET: denne blok eller hele noten. De to spoergsmaal er uafhaengige,
 * saa de faar hver sin knap frem for tre tilstande paa én - en knap, der
 * skifter mellem tre ting, kan man ikke se sig til.
 *
 * MD slukker BEGGE: vejen ud af markdown er ud, uanset hvor meget af noten
 * man havde fremme. Ellers ville man skulle trykke to gange for at komme
 * tilbage til det, man saa foer.
 */
/**
 * Hvilken visning giver et tryk paa `knap` - regnet ud, ikke gættet.
 *
 * De to knapper er to spoergsmaal: MD er FORMEN (markdown eller den
 * formaterede tekst), »Whole note« er OMFANGET (denne blok eller hele
 * noten). Skiftene er den eneste rigtige logik i F34, saa de bor i en ren
 * funktion, der kan proeves - resten er DOM.
 *
 * MD slukker BEGGE: vejen ud af markdown er ud, uanset hvor meget af noten
 * man havde fremme. Ellers skulle man trykke to gange for at komme tilbage
 * til det, man saa foer.
 */
function naesteVisning(nu, knap) {
  if (knap === 'md') {
    const iMarkdown = !!(nu.raaBlok || nu.raaNote);
    return { raaBlok: !iMarkdown, raaNote: false };
  }
  const raaNote = !nu.raaNote;
  // Slaar man hele noten FRA, er man stadig i markdown - bare paa blokken.
  return { raaBlok: !raaNote, raaNote };
}

function bindMdKnap() {
  const rk = document.querySelector('#blokVaerktoej [data-raa]');
  const hk = document.querySelector('#blokVaerktoej [data-helnote]');
  const felt = () => document.getElementById('blokFelt');
  /*
   * Der er intet at gemme foerst. Den rige blok skriver sig tilbage til
   * noten ved hvert eneste tastetryk (`gemRigBlok` paa `input`), og det raa
   * felt goer det samme - saa `editor.note.body` ER det, der staar paa
   * skaermen, og optegningen kan ske paa stedet.
   */
  const bind = (k, goer) => {
    if (!k) return;
    k.addEventListener('mousedown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      // Hvor man STOD, laeses foer optegningen - bagefter findes feltet ikke.
      const staaende = editor.raaNote ? blokVedMarkoer(felt()) : editor.aabenBlok;
      goer();
      editor.aabenBlok = staaende;
      tegnKrop();
    });
  };
  bind(rk, () => Object.assign(editor, naesteVisning(editor, 'md')));
  bind(hk, () => Object.assign(editor, naesteVisning(editor, 'helnote')));
}

function bindRigBlok(vaert, b) {
  vaert.focus();
  // Markoeren i slutningen - eller i begyndelsen, hvis man kom hertil med
  // pil ned. Samme regel som det raa felt.
  const sel = window.getSelection();
  const r = document.createRange();
  r.selectNodeContents(vaert);
  r.collapse(editor.markoerTil !== 'start' ? false : true);
  editor.markoerTil = null;
  sel.removeAllRanges();
  sel.addRange(r);

  vaert.addEventListener('input', () => {
    // Genvejene FOERST: `/now` skal blive til en dato, foer live-reglerne
    // kigger paa den, ellers kunne et `*` i formatet blive til kursiv.
    rigTekstgenvej(vaert);
    liveFormatering(vaert);
    gemRigBlok(vaert, b);
    const a = wikiAdapter(vaert, b);
    if (a) opdaterWikiForslag(a); else lukWikiForslag();
  });

  vaert.addEventListener('paste', (e) => indsaetRent(e, vaert, b));
  // Traek-og-slip af en fil ind i blokken - samme vej som indsaet.
  vaert.addEventListener('dragover', (e) => { e.preventDefault(); vaert.classList.add('traekker'); });
  vaert.addEventListener('dragleave', () => vaert.classList.remove('traekker'));
  vaert.addEventListener('drop', (e) => {
    e.preventDefault();
    vaert.classList.remove('traekker');
    indsaetRent(e, vaert, b);
  });

  vaert.addEventListener('keydown', (e) => {
    // Forslagslisten faar tasterne FOERST, naar den er aaben - ellers lukker
    // Escape hele blokken i stedet for kun listen.
    if (wikiTast(e)) return;
    if (e.key === 'Escape') { e.preventDefault(); lukBlok(); return; }
    /*
     * Enter bliver i afsnittet; ⌘/Ctrl+Enter laver et nyt.
     *
     * ⌘+Enter LUKKEDE blokken foer. Den vej er ikke vaek - Escape lukker, og
     * det goer et klik uden for feltet ogsaa - men det er en vane, der
     * skifter, og derfor staar den skrevet her og i »How to write«.
     */
    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      if (nytLinjeskift(vaert, e.metaKey || e.ctrlKey)) gemRigBlok(vaert, b);
      maerkTomt(vaert);
      return;
    }
    if ((e.metaKey || e.ctrlKey) && !e.altKey) {
      const t = { b: 'strong', i: 'em', u: 'u' }[e.key.toLowerCase()];
      if (t) {
        e.preventDefault();
        omslut(vaert, t);
        gemRigBlok(vaert, b);
      }
    }
  });

  vaert.addEventListener('blur', () => {
    setTimeout(() => {
      if (fokusErIBlokken()) return;
      lukWikiForslag();
      lukBlok();
    }, 0);
  });

  const linje = document.getElementById('blokVaerktoej');
  if (linje) {
    /*
     * Vedhaeft-knappen ved BLOKKEN.
     *
     * »Jeg kan ikke tilfoeje et billede via min iPhone« (Andreas, 2026-09-06).
     * Indsaet virker nu - men paa en telefon har man sjaeldent billedet paa
     * udklipsholderen; man vil VAELGE det. Punktet i `...`-menuen kan det, men
     * det laegger filen nederst i noten, og menuen er rullet vaek, naar
     * tastaturet fylder halvdelen af skaermen. Her lander filen dér, hvor
     * markoeren staar.
     */
    const filKnap = linje.querySelector('[data-fil]');
    if (filKnap) {
      filKnap.addEventListener('mousedown', (e) => { e.preventDefault(); e.stopPropagation(); });
      filKnap.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const inp = document.createElement('input');
        inp.type = 'file';
        inp.multiple = true;
        inp.style.display = 'none';
        document.body.appendChild(inp);
        inp.addEventListener('change', async () => {
          const valgte = [...inp.files];
          inp.remove();
          if (valgte.length) await indsaetFilerIBlok(valgte, vaert, b);
        });
        inp.click();
      });
    }
    linje.querySelectorAll('[data-genvej]').forEach((k) => {
      k.addEventListener('mousedown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const g = TEKSTGENVEJE.find((x) => x.ord === k.dataset.genvej);
        if (!g) return;
        if (indsaetVedMarkoer(vaert, g.lav(new Date()))) gemRigBlok(vaert, b);
      });
    });
    const tjekKnap = linje.querySelector('[data-blokform="tjekliste"]');
    if (tjekKnap) {
      tjekKnap.addEventListener('mousedown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        skiftTjekliste(vaert, b);
      });
    }
    linje.querySelectorAll('[data-goer]').forEach((k) => {
      // `mousedown` + preventDefault, ikke `click`: et klik ville tage fokus
      // fra teksten, og `blur` lukker blokken - saa var markeringen vaek,
      // foer knappen naaede at virke. Samme greb som hjaelpeknappen.
      k.addEventListener('mousedown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (k.dataset.goer === 'code' && kodeKnapGiverBlok(vaert)) {
          lavKodeblok(vaert, b);
          return;
        }
        omslut(vaert, k.dataset.goer);
        gemRigBlok(vaert, b);
      });
    });
  }
}

function aabnBlok(fra) {
  // En delt note, jeg kun maa laese, aabner ikke en raa markdown-blok. Uden
  // vagten ville teksten se ud til at kunne rettes (F11).
  if (!maaRette(editor.note)) return;
  // »Vis mig markdown« gjaldt DEN blok, man stod i. En ny blok aabner, som
  // noten ser ud - ellers ville ét tryk paa MD gøre resten af noten raa,
  // uden at nogen bad om det.
  if (fra !== editor.aabenBlok) editor.raaBlok = false;
  // Hele noten er ikke en tilstand, man klikker sig ind i en enkelt blok fra
  // - naar en blok aabnes ved et klik, er omfanget blokken.
  editor.raaNote = false;
  // At begynde at skrive slutter en markering (F36). De to tilstande kan ikke
  // staa sammen: det aabne felt har intet `data-blok` og kan hverken markeres
  // eller slettes af baandet.
  nulstilBlokValg();
  editor.aabenBlok = fra;
  tegnKrop();
}

function aabnSidste() {
  /*
   * Vagten skal ogsaa staa HER, ikke kun i `aabnBlok`.
   *
   * Den tomme gren nedenfor aendrer `body` og saetter `aabenBlok` selv - den
   * gaar altsaa udenom `aabnBlok()` og dens `maaRette`-tjek. Med den nye
   * regel (et tryk hvor som helst i kroppen aabner redigeringen) ville en
   * kollega med LAESE-adgang til en tom delt note faa et skrivefelt (F11).
   */
  if (!maaRette(editor.note)) return;
  // I dokumentet er »begynd at skrive« bare markoeren til sidst.
  if (dokAktiv()) {
    dokSaetMarkoer('slut');
    /*
     * Og rul derned. `dokSaetMarkoer` fokuserer med `preventScroll`, saa i
     * en lang note stod markoeren i sidste afsnit, mens man kiggede paa
     * toppen (Andreas, 2026-10-07: »hvis jeg trykker E saa scroller den ikke
     * automatisk ned til den sidste paragraf«). Et kort afsnit midt paa
     * skaermen, saa man ser det foregaaende; et langt med enden i bunden,
     * for det er dér, markoeren staar.
     */
    const sidste = dok.el.lastElementChild;
    if (sidste) {
      sidste.scrollIntoView({ block: sidste.offsetHeight < window.innerHeight / 2 ? 'center' : 'end' });
    }
    return;
  }
  const b = saguMarkdown.blokke(editor.note.body);
  if (!b.length) {
    // Tom note: laeg en tom linje ind, saa der er en blok at aabne.
    editor.note.body = '\n';
    nulstilBlokValg();
    editor.aabenBlok = 0;
    tegnKrop();
    return;
  }
  aabnBlok(b[b.length - 1].fra);
}

/*
 * Tilfoej en blok til sidst i noten (F31).
 *
 * »Hvordan tilfoejer jeg en ny block, naar jeg kun kan klikke ind i en
 * allerede eksisterende tekstblok?« (Andreas, 2026-09-05).
 *
 * Det var et rigtigt hul. Man kunne aabne det, der VAR, og trykke Enter inde
 * i det - men sluttede noten med en kodeblok eller en tabel, blev man
 * afleveret i raa markdown i stedet, og der var ingen vej til en ny linje
 * efter den.
 *
 * Er den sidste blok allerede tom, aabnes DEN frem for at stable tomme
 * afsnit oven paa hinanden: to tryk maa ikke give to tomme afsnit.
 */
function nyBlokTilSidst() {
  if (!maaRette(editor.note)) return;
  const krop = String(editor.note.body || '');
  const linjer = krop.replace(/\s+$/, '').split('\n');
  const tom = linjer.length === 1 && !linjer[0].trim();
  if (tom) {
    editor.note.body = '\n';
    editor.aabenBlok = 0;
    tegnKrop();
    return;
  }
  editor.note.body = `${linjer.join('\n')}\n\n`;
  editor.aabenBlok = linjer.length + 1;
  markerBeskidt();
  tegnKrop();
}

/**
 * Aabner blokken foer eller efter den, der staar aaben.
 *
 * Markoeren laegges dér, man kom fra: gaar man NEDAD, skal den staa i
 * begyndelsen af den naeste blok - ikke i slutningen, hvor man saa skulle
 * taste sig tilbage. Det er den eneste rigtige plads, og den er let at
 * glemme, fordi feltet ellers altid aabner med markoeren til sidst.
 */
function springTilNaboBlok(ned) {
  const n = editor.note;
  if (!n) return;
  const b = saguMarkdown.blokke(n.body);
  const i = b.findIndex((x) => x.fra === editor.aabenBlok);
  if (i === -1) return;
  const maal = b[i + (ned ? 1 : -1)];
  // Ingen nabo: bliv staaende. At lukke blokken, fordi man trykkede pil op i
  // den foerste linje, ville vaere at straffe en helt almindelig bevaegelse.
  if (!maal) return;
  editor.markoerTil = ned ? 'start' : 'slut';
  aabnBlok(maal.fra);
}

/**
 * Noten som PDF.
 *
 * »Kan du lave en funktion saa man kan lave en pdf af en sagu note. den skal
 * ligge under ... menuen« (Andreas, 2026-08-25).
 *
 * Der er ingen PDF-motor, og der kommer ingen: Sagu har nul pakker, og at
 * skrive en PDF i haanden er skrifttyper, indlejring og sideombrydning - et
 * projekt for sig, som ville kunne mindre end det, browseren allerede kan.
 * Der ER browserens egen »Gem som PDF«, og saa er hele opgaven at give den et
 * ark, der er NOTEN og ikke appen. Det staar i `@media print`.
 *
 * ── De to ting, der skal ske FOER udskriften ──────────────────────────────
 *
 * 1. **Den aabne blok lukkes.** Den er et `<textarea>`, og et tekstfelt
 *    printer som en formular-kasse med rullebjaelke - ikke som den saetning,
 *    der stod der. Man ville faa en PDF med et hul praecis dér, hvor man sidst
 *    havde markoeren.
 *
 * 2. **`document.title` bliver notens navn.** Browseren bruger titlen som
 *    forslag til filnavnet, og »Sagu« paa tolv PDF'er i en mappe er tolv
 *    filer, man skal aabne for at se hvad er hvad (RUNE-ERFARINGER §4,
 *    Beanledger v19). Den gendannes paa `afterprint` - ellers hedder fanen
 *    noten for evigt.
 *
 * `afterprint` fyrer ogsaa, naar man FORTRYDER i dialogen, og det er netop
 * derfor gendannelsen ligger dér og ikke efter `print()`.
 */
function gemSomPdf(n) {
  lukBlok();
  const foer = document.title;
  const navn = (n && n.title ? n.title : 'Untitled').replace(/[\\/:*?"<>|]/g, '-').slice(0, 90);
  document.title = navn;
  const tilbage = () => {
    document.title = foer;
    window.removeEventListener('afterprint', tilbage);
  };
  window.addEventListener('afterprint', tilbage);
  /*
   * Et hak, foer der printes.
   *
   * `lukBlok()` tegner kroppen om, og udskriften skal se den FAERDIGE side -
   * ikke den, der stod der et oejeblik foer. `print()` er synkron og ville
   * ellers naa at fange den halve optegning.
   */
  setTimeout(() => {
    try { window.print(); } catch { toast('The browser would not open the print dialog.'); tilbage(); }
  }, 50);
}

function lukBlok() {
  if (editor.aabenBlok === null) return;
  editor.aabenBlok = null;
  editor.raaBlok = false;
  editor.raaNote = false;
  tegnKrop();
  planlaegGem();
  /*
   * ÉT sted til at fryse GitHub-adresser (F12).
   *
   * Her - og ikke i indsaettelses-haendelsen - fordi linjen kan vaere skrevet,
   * indsat eller kommet med en hel blok, man har klistret ind. Alle veje ind
   * ender med at blokken lukkes.
   *
   * Ingen `await`: gemningen er allerede planlagt, og en fejl hos GitHub maa
   * ikke kunne haenge editoren. Lykkes det, tegnes kroppen igen med den
   * frosne adresse.
   */
  frysGhAdresser().then((aendret) => { if (aendret) tegnKrop(); })
    .catch(() => { /* linjen bliver staaende; kortet siger hvorfor */ });
}

/** Skriver feltets linjer tilbage paa deres plads i noten. */
function skrivBlokTilbage(nyTekst, b) {
  const linjer = editor.note.body.split('\n');
  const nye = nyTekst.split('\n');
  linjer.splice(b.fra, b.til - b.fra + 1, ...nye);
  editor.note.body = linjer.join('\n');
  // Blokkens slutlinje flytter sig, mens man skriver; `fra` gør ikke.
  b.til = b.fra + nye.length - 1;
  markerBeskidt();
}

/* ------------------------------------------------------------ gemningen */

function markerBeskidt() {
  editor.beskidt = true;
  const m = document.getElementById('gemMaerke');
  if (m) m.innerHTML = gemMaerke();
  planlaegGem();
}

function planlaegGem() {
  clearTimeout(editor.gemTimer);
  editor.gemTimer = setTimeout(gemNu, 900);
}

async function gemNu() {
  clearTimeout(editor.gemTimer);
  if (!editor.note || !editor.beskidt || editor.gemmer || editor.konflikt) return;
  const n = editor.note;
  editor.gemmer = true;
  const m = document.getElementById('gemMaerke');
  if (m) m.innerHTML = gemMaerke();
  try {
    const d = await api('PATCH', `/api/v1/notes/${n.id}`, {
      title: n.title,
      body: n.body,
      // Konfliktvagten: serveren afviser, hvis noten er aendret et andet sted.
      ifUpdatedAt: n.updatedAt,
    });
    // Kun stemplet og de afledte felter opdateres. Kroppen er brugerens -
    // at skrive serverens svar tilbage ville kaste det, han skrev, mens
    // kaldet var undervejs.
    n.updatedAt = d.note.updatedAt;
    n.backlinks = d.note.backlinks;
    editor.beskidt = false;
    editor.sidstGemt = Date.now();
    flytTilSeneste(n);
    // Titlen kan vaere aendret - traeet skal foelge med.
    const t = (state.tree || []).find((x) => x.id === n.id);
    if (t && t.title !== n.title) { t.title = n.title; tegnTrae(); }
  } catch (ex) {
    if (ex.status === 409) {
      editor.konflikt = true;
      tegnSide();
      return;
    }
    /*
     * Uden net: PARKÉR rettelsen frem for bare at klage (F15).
     *
     * `ex.offline` saettes af `api()`, naar selve forbindelsen fejlede - ikke
     * naar serveren afviste. Forskellen er hele pointen: et afslag skal man
     * se, et netvaerksbrud skal man ikke straffes for.
     *
     * `beskidt` ryddes, naar det er parkeret. Ellers ville den planlagte
     * gemning proeve igen hvert sekund og lave en ny fejlbesked hver gang -
     * og den tekst, man skrev, ER i sikkerhed nu.
     */
    if (ex.offline) {
      if (parkér(n)) {
        editor.beskidt = false;
        editor.parkeret = true;
      }
      return;
    }
    toast(ex.message);
  } finally {
    editor.gemmer = false;
    const m2 = document.getElementById('gemMaerke');
    if (m2) m2.innerHTML = gemMaerke();
    tegnOpdateret();
  }
}

/* ------------------------------------------------------------ fuldskaerm */

/*
 * »Fuld skaerm« var tre forskellige oensker. Det er nu to:
 *
 *  1. **Fokus** - alt andet end noten forsvinder: sidebar, broedkrummer,
 *     vaerktoejer. Det er en tilstand ved SKAERMEN, ikke ved noten, saa den
 *     gemmes ikke. Esc gaar tilbage.
 *  2. **Browserens fuldskaerm** - ogsaa uden faner og adressefelt. Kraever en
 *     brugerhandling, saa den kan kun taendes fra en knap, og den fejler
 *     stille i en iframe. Derfor er den et TILVALG oven paa fokus og ikke
 *     det, F-tasten goer.
 *
 * ── Den tredje er fjernet ─────────────────────────────────────────────────
 *
 * **Fuld bredde** gav notens tekstspalte hele siden i stedet for
 * laesebredden paa 820 px. »Denne funktion kan fjernes, da jeg ikke kommer
 * til at bruge den« (Andreas, 2026-08-21), og en knap, ingen troer paa, er
 * stoej i en vaerktoejsraekke, hvor hver plads skal fortjenes.
 *
 * Kolonnen `full_width` BLIVER i databasen, og eksport/gendannelse baerer den
 * fortsat. To grunde: migreringer er historie og skrives ikke om, og en
 * sikkerhedskopi fra i gaar skal stadig kunne laeses i morgen. Vaerdien
 * bliver bare ikke laest af fladen laengere - `bred-note` saettes ingen
 * steder, saa en note, der ALLEREDE stod gemt som bred, ikke haenger fast i
 * en visning, der ikke har nogen knap at slaa fra.
 */
function saetFokus(til) {
  document.body.classList.toggle('fokus', til);
  const b = document.getElementById('fokusBtn');
  if (b) {
    b.setAttribute('aria-pressed', til ? 'true' : 'false');
    b.title = til ? 'Leave focus mode (Esc)' : 'Focus mode (F) — just the note';
  }
  // Sideoversigten skal med ud og ind: i fokus er der plads til den, men
  // dens plads flytter sig, saa den skal maales igen.
  byggToc();
}

function erIFokus() { return document.body.classList.contains('fokus'); }

async function slaaBrowserFuldskaerm() {
  try {
    if (document.fullscreenElement) { await document.exitFullscreen(); return; }
    await document.documentElement.requestFullscreen();
  } catch {
    // Fejler i en iframe og naar tilladelsen mangler. Sig det frem for at
    // lade knappen se doed ud.
    toast('The browser would not go fullscreen here. Focus mode still works.');
  }
}

/* -------------------------------------------------------------- binding */

function bindNoteSide() {
  const n = editor.note;
  if (!n) return;
  bindKommentarer();
  bindDodaOpgaver();
  bindKortlinksINoten();

  const titel = document.getElementById('noteTitle');
  if (titel) {
    /*
     * Titlen er et `<textarea>`, der vokser - ikke et `<input>`.
     *
     * Et input er én linje, og en lang titel (»Demoplan: Genesys Admin Tool
     * (v6.1)«) blev skaaret af ved vaerktoejsknapperne, saa man ikke kunne
     * se, hvad noten hed (Andreas, 2026-09-24). Nu bryder den om og skubber
     * teksten ned. Den er stadig ÉN linje i noten: Enter gaar ned i teksten,
     * og et linjeskift i et indsaet bliver et mellemrum.
     */
    tilpasTitel(titel);
    if (window.ResizeObserver) new ResizeObserver(() => tilpasTitel(titel)).observe(titel.parentElement);
    titel.addEventListener('input', () => {
      if (/[\r\n]/.test(titel.value)) {
        const pos = titel.selectionStart;
        titel.value = titel.value.replace(/\s*[\r\n]+\s*/g, ' ');
        titel.setSelectionRange(pos, pos);
      }
      tilpasTitel(titel);
      // En note maa ALDRIG staa uden en titel: den hedder sin titel i traeet,
      // i wikiens adresse og i [[henvisninger]]. Tomt felt = "Untitled",
      // men foerst naar man forlader feltet, saa man kan slette og skrive om.
      n.title = titel.value;
      markerBeskidt();
      opdaterNoteFaneTitel(n.id, titel.value);
    });
    titel.addEventListener('blur', () => {
      /*
       * `#maerke` i titlen bliver til et rigtigt maerke - se plukMaerker().
       *
       * Det sker, naar man FORLADER feltet, ikke ved hvert tastetryk: ellers
       * ville `#` blive spist, mens man stadig er i gang med at skrive ordet.
       */
      const { tekst: uden, maerker: fundne } = plukMaerker(titel.value);

      if (fundne.length) {
        titel.value = uden;
        n.title = uden;
        markerBeskidt();
        const nu = n.tags || [];
        const nye = fundne.filter((f) => !nu.some((t) => t.toLowerCase() === f.toLowerCase()));
        // Gem titlen FOERST og maerkerne bagefter: det mest specifikke skriver
        // sidst, ellers overskriver den ene gemning den anden (tovo v7).
        if (nye.length) { gemNu().then(() => saetNoteMaerker(nu.concat(nye))); }
      }
      if (!titel.value.trim()) { titel.value = 'Untitled'; n.title = 'Untitled'; markerBeskidt(); }
    });
    titel.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        // Enter i titlen gaar ned i teksten - det er den vane, alle har.
        aabnSidste();
      }
    });
  }

  const fokus = document.getElementById('fokusBtn');
  if (fokus) fokus.addEventListener('click', () => saetFokus(!erIFokus()));

  /*
   * Pop-ud flyttet op i vaerktoejsraekken (Andreas, 2026-09-05): »saa det er
   * let at trykke paa«. Den staar derfor IKKE laengere i `...`-menuen - to
   * steder til den samme handling er ét for meget, og menuen er i forvejen
   * lang.
   *
   * Handleren skal blive ved med at vaere SYNKRON: `window.open` maa koere i
   * samme hop som klikket, ellers er brugerhandlingen brugt op, og browseren
   * blokerer vinduet.
   */
  const popUd = document.getElementById('popUdBtn');
  if (popUd) popUd.addEventListener('click', () => { if (editor.note) popUdNote(editor.note); });

  const ikonKnap = document.getElementById('noteIkon');
  if (ikonKnap) {
    ikonKnap.addEventListener('click', () => visIkonVaelger(ikonKnap, n.icon, async (e) => {
      n.icon = e;
      ikonKnap.innerHTML = e ? esc(e) : icon('notes', 20);
      try {
        await api('PATCH', `/api/v1/notes/${n.id}`, { icon: e });
        const t = (state.tree || []).find((x) => x.id === n.id);
        if (t) { t.icon = e; tegnTrae(); }
      } catch (ex) { toast(ex.message); }
    }));
  }

  const menu = document.getElementById('menuBtn');
  if (menu) menu.addEventListener('click', visNoteMenu);

  const udgiv = document.getElementById('udgivBtn');
  // IKKE `addEventListener('click', visUdgivPanel)`: saa bliver klik-haendelsen
  // til funktionens foerste argument, og ruden tror, den har faaet et maal.
  // Symptomet var en overskrift uden titel - og, vaerre, at ruden aldrig kunne
  // finde notens EKSISTERENDE udgivelse, fordi opslaget skete paa `undefined`.
  if (udgiv) udgiv.addEventListener('click', () => visUdgivPanel());
  // Samme regel som ovenfor: en pil, ikke funktionen selv - ellers bliver
  // klik-haendelsen til funktionens foerste parameter.
  const delKnap = document.getElementById('delBtn');
  if (delKnap) delKnap.addEventListener('click', () => visDelPanel());
  const favKnap = document.getElementById('favBtn');
  if (favKnap) favKnap.addEventListener('click', () => skiftFavorit());

  /*
   * Hele noten i udklipsholderen - MED billederne.
   *
   * Knappen kopierede foer ren markdown. »Kan du lave saa den ny copy
   * funktion bliver lagt ved siden af saved i stedet for den nuvaerende...
   * Copy i markdown findes alligevel under show as markdown« (Andreas,
   * 2026-08-25). Den, man som regel vil have, staar nu forrest, og den anden
   * er ikke vaek - den ligger, hvor man ser PAA markdown'en.
   *
   * Menupunktet bag »...« er fjernet i samme omgang. Det stod to centimeter
   * fra ikonet og gjorde det samme.
   *
   * Titlen kommer med som en overskrift, hvis teksten ikke selv har en: en
   * note indsat i en mail uden sit navn er svaer at forstaa. Det goer
   * `noteSomMarkdown()`, som begge veje deler.
   */
  const tilbageKnap = document.getElementById('tilbageBtn');
  if (tilbageKnap) tilbageKnap.addEventListener('click', () => gaaTilbage());

  const kopiKnap = document.getElementById('kopiNote');
  if (kopiKnap) {
    /*
     * Ingen `await` foran `kopierNoten()`. Den opretter sit `ClipboardItem`
     * synkront, fordi Safari kraever det inde i klikket.
     */
    kopiKnap.addEventListener('click', () => {
      if (editor.note) kopierNoten(editor.note);
    });
  }

  document.querySelectorAll('[data-krumme]').forEach((el) => {
    el.addEventListener('click', () => aabnNote(el.dataset.krumme));
  });
  document.querySelectorAll('[data-bogkrumme]').forEach((el) => {
    el.addEventListener('click', () => visBogITraeet(el.dataset.bogkrumme));
  });

  if (editor.konflikt) {
    const hent = document.getElementById('konfliktHent');
    if (hent) {
      hent.addEventListener('click', async () => {
        editor.konflikt = null;
        editor.beskidt = false;
        editor.note = null;
        await aabnNote(n.id);
      });
    }
    const gem = document.getElementById('konfliktGem');
    if (gem) {
      gem.addEventListener('click', async () => {
        // "Behold min" = gem UDEN vagten. Den anden udgave staar i
        // historikken, saa intet er tabt.
        editor.konflikt = null;
        try {
          const d = await api('PATCH', `/api/v1/notes/${n.id}`, { title: n.title, body: n.body });
          n.updatedAt = d.note.updatedAt;
          editor.beskidt = false;
          toast('Saved. The other version is in the history.');
          tegnSide();
        } catch (ex) { toast(ex.message); }
      });
    }
  }

  bindMaerker();
  bindFiler();
  bindDropZone(document.querySelector('.main'));
  tegnKrop();
}

/**
 * Flyt en note til en anden notesbog.
 *
 * Ruten fandtes fra F1 (`POST /notes/:id/move`), men der var ingen vej til den
 * i UI'et - og en funktion, man ikke kan naa, findes ikke for brugeren
 * (RUNE-ERFARINGER, tovo v8). Undersiderne foelger med: et undertrae ligger i
 * ÉN notesbog, ellers kan sidebaren ikke tegne det ét sted.
 */
/**
 * Ruden: slaa den her notesbog sammen med en anden.
 *
 * »Det skal vaere muligt at kunne slaa 2 notebooks sammen« (Andreas,
 * 2026-08-25), paa to maader.
 *
 * ── Hvorfor de to valg staar med en saetning hver ─────────────────────────
 *
 * »Move the notes« og »Make it a page« siger ikke, hvad forskellen bliver til
 * paa skaermen bagefter - og det her er en handling, man ikke kan fortryde
 * med et klik. Hver mulighed siger derfor, hvad man FAAR: noter side om side,
 * eller et niveau der husker, hvor de kom fra.
 *
 * Antallet staar der ogsaa. »Slaa sammen« lyder som noget, der handler om to
 * bøger; det handler om alle noterne i dem.
 */
function visFletRude(id, navn) {
  const andre = (state.notebooks || []).filter((b) => b.id !== id);
  if (!andre.length) {
    toast('There is no other notebook to merge into.');
    return;
  }
  const antal = (state.tree || []).filter((n) => n.notebookId === id).length;

  const host = document.createElement('div');
  host.className = 'modal';
  host.id = 'fletRude';
  host.innerHTML = `<div class="modal-kort">
      <div class="modal-top">
        <h2>Merge “${esc(navn)}”</h2>
        <button class="iconbtn" id="fletLuk" aria-label="Close">${icon('luk', 16)}</button>
      </div>
      <div class="modal-krop">
        <p class="meta saetning">“${esc(navn)}” goes to the trash and its ${antal
  } note${antal === 1 ? '' : 's'} move to the notebook you pick. Subpages come along.</p>
        <label class="field"><span>Merge into</span>
          <select class="input" id="fletMaal">
            ${andre.map((b) => `<option value="${esc(b.id)}">${esc(b.name)}</option>`).join('')}
          </select></label>
        <fieldset class="fletvalg">
          <legend class="meta">How</legend>
          <label class="fletvalg-en">
            <input type="radio" name="flettilstand" value="noter" checked>
            <span><strong>Move the notes in</strong>
              <span class="meta saetning">They end up side by side with the notes already
              there, and where they came from is forgotten.</span></span>
          </label>
          <label class="fletvalg-en">
            <input type="radio" name="flettilstand" value="side">
            <span><strong>Make it a page under the other</strong>
              <span class="meta saetning">A page called “${esc(navn)}” is created, and the
              notes become subpages of it. The old grouping is kept as a level.</span></span>
          </label>
        </fieldset>
        <div class="btnrow" style="margin-top:16px">
          <button class="btn primary" id="fletGem">Merge</button>
        </div>
      </div>
    </div>`;
  document.body.appendChild(host);

  const luk = () => { host.remove(); document.removeEventListener('keydown', paaTast); };
  const paaTast = (e) => { if (e.key === 'Escape') { e.preventDefault(); luk(); } };
  document.addEventListener('keydown', paaTast);
  host.querySelector('#fletLuk').addEventListener('click', luk);
  host.addEventListener('click', (e) => { if (e.target === host) luk(); });

  host.querySelector('#fletGem').addEventListener('click', async () => {
    const maal = host.querySelector('#fletMaal').value;
    const tilstand = host.querySelector('input[name="flettilstand"]:checked').value;
    const maalNavn = (andre.find((b) => b.id === maal) || {}).name || 'the notebook';
    try {
      const r = await api('POST', `/api/v1/notebooks/${id}/merge`,
        { into: maal, mode: tilstand });
      luk();
      toast(tilstand === 'side'
        ? `“${navn}” is now a page in “${maalNavn}” with ${r.top} subpage${
          r.top === 1 ? '' : 's'}.`
        : `${r.notes} note${r.notes === 1 ? '' : 's'} moved to “${maalNavn}”.`);
      // Stod man i en note fra bogen, findes noten stadig - men traeet og
      // brødkrummerne skal tegnes om, saa den staar det rigtige sted.
      await hentTrae();
      await hentState();
      tegnTrae();
      opdaterNav();
      if (editor.note) await aabnNote(editor.note.id, true);
    } catch (ex) { toast(ex.message); }
  });
}

function visFlytRude(n) {
  const boeger = state.notebooks || [];
  const host = document.createElement('div');
  host.className = 'modal';
  host.id = 'flytRude';
  host.innerHTML = `<div class="modal-kort">
      <div class="modal-top">
        <h2>Move “${esc(n.title || 'Untitled')}”</h2>
        <button class="iconbtn" id="flytLuk" aria-label="Close">${icon('luk', 16)}</button>
      </div>
      <div class="modal-krop">
        <p class="meta saetning">Subpages come along — a page and everything under it
        lives in one notebook.</p>
        <label class="field"><span>Notebook</span>
          <select class="input" id="flytBog">
            <option value="">No notebook</option>
            ${boeger.map((b) => `<option value="${esc(b.id)}"${
  b.id === n.notebookId ? ' selected' : ''}>${esc(b.name)}</option>`).join('')}
          </select></label>
        <div class="btnrow" style="margin-top:16px">
          <button class="btn primary" id="flytGem">Move</button>
        </div>
      </div>
    </div>`;
  document.body.appendChild(host);

  const luk = () => { host.remove(); document.removeEventListener('keydown', paaTast); };
  const paaTast = (e) => { if (e.key === 'Escape') { e.preventDefault(); luk(); } };
  document.addEventListener('keydown', paaTast);
  host.querySelector('#flytLuk').addEventListener('click', luk);
  host.addEventListener('click', (e) => { if (e.target === host) luk(); });

  host.querySelector('#flytGem').addEventListener('click', async () => {
    const bog = host.querySelector('#flytBog').value || null;
    try {
      // parentId: null, fordi en note, der flytter notesbog, ikke laengere kan
      // haenge under en side i den gamle. Serveren ville ellers rette
      // notesbogen tilbage til foraelderens (flytNote).
      await api('POST', `/api/v1/notes/${n.id}/move`, { parentId: null, notebookId: bog });
      luk();
      await hentTrae();
      tegnTrae();
      // `aabnNote` paa den note, der ALLEREDE er aaben, gaar tilbage med det
      // samme - den henter ikke forfra. Derfor synkes felterne fra traeet.
      synkAabenNote();
      toast(bog ? 'Moved.' : 'Moved out of its notebook.');
    } catch (ex) { toast(ex.message); }
  });
}

/**
 * Aabn noten i sit eget vindue (F29).
 *
 * »Kan du lave en knap saa man kan poppe en note ud i sit eget vindue, saa
 * den er til at have ved siden af?« (Andreas, 2026-09-05).
 *
 * ── Vinduet faar NOTENS navn ──────────────────────────────────────────────
 *
 * `window.open`s andet argument er vinduets navn, og det er ikke pynt her:
 * aabner man den SAMME note ud igen, henter browseren det vindue frem, der
 * allerede staar - i stedet for at lave nummer to af den samme note. To
 * vinduer paa én note ville vaere to editorer paa én tekst.
 *
 * ── `gemNu()` FOER, og uden await ─────────────────────────────────────────
 *
 * Har man skrevet i noten, ligger rettelsen i en debounce, og det nye vindue
 * henter noten fra serveren. Derfor sendes PATCH'en af sted foerst.
 *
 * Uden `await`, med vilje: `window.open` skal koere i SAMME hop som klikket,
 * ellers er brugerhandlingen brugt op, og browseren blokerer vinduet. Vi
 * sender altsaa gemningen af sted og aabner straks efter. Naar den sidste
 * rettelse i sjaeldne tilfaelde ikke naar med, er det ikke et tab: serverens
 * `ifUpdatedAt`-vagt afviser den, der skriver ovenpaa, saa det bliver en
 * konflikt man kan se - ikke en tekst, der forsvinder.
 */
function popUdNote(n) {
  if (typeof gemNu === 'function') gemNu();
  /*
   * `location.pathname`, ikke `offentligBase()`. Linket i menuen skal pege
   * paa den adresse, man DELER; det her vindue skal aabne paa den samme
   * oprindelse, man allerede sidder paa - ellers foelger sessionen ikke med.
   */
  const adr = `${location.pathname}?solo=1#note-${n.id}`;
  const v = window.open(adr, `sagu-note-${n.id}`, 'popup,width=560,height=800');
  if (!v) { toast('The browser blocked the window. Allow pop-ups for Sagu.'); return; }
  try { v.focus(); } catch { /* et vindue, der ikke vil frem, er stadig aabent */ }
}

function visNoteMenu() {
  const gammel = document.getElementById('noteMenu');
  if (gammel) { gammel.remove(); return; }
  const anker = document.getElementById('menuBtn');
  const vaert = document.querySelector('.note-tools');
  if (!anker || !vaert) return;
  const n = editor.note;
  // Den soeskende, der staar lige FOER - det er den, en indrykning lander
  // under. Findes den ikke, er der intet at rykke ind under, og punktet
  // staar der ikke: en knap, der ikke kan goere noget, er ikke en knap.
  const foer = soeskendeFoer(n);

  /*
   * Menuen viser kun det, man faktisk kan.
   *
   * `mit` = jeg ejer siden; `ret` = jeg maa skrive i den. En knap, der
   * afviser, naar man trykker paa den, er ikke en knap - det er en faelde, og
   * paa en delt side ville halvdelen af menuen vaere det (F11). Serveren
   * afviser uanset hvad; det her er, for at man ikke skal proeve.
   */
  const mit = n.mine !== false;
  const ret = maaRette(n);

  const host = document.createElement('div');
  host.className = 'usermenu notemenu';
  host.id = 'noteMenu';
  host.innerHTML = `
    ${ret ? `<button class="usermenu-item" data-do="sub">${icon('plus', 16)}<span>New subpage</span></button>
    <button class="usermenu-item" data-do="fil">${icon('klips', 16)}<span>Attach a file…</span></button>` : ''}
    <button class="usermenu-item" data-do="md">${icon('notes', 16)}<span>Show as markdown</span></button>
    <button class="usermenu-item" data-do="pdf">${icon('import', 16)}<span>Save as PDF…</span></button>
    <button class="usermenu-item" data-do="id">${icon('key', 16)}<span>Copy the note ID</span></button>
    <button class="usermenu-item" data-do="link">${icon('globe', 16)}<span>Copy the link to this note</span></button>
    <button class="usermenu-item" data-do="historik">${icon('kalender', 16)}<span>Version history</span></button>
    ${mit ? `<button class="usermenu-item" data-do="dup">${icon('copy', 16)}<span>Duplicate</span></button>
    <button class="usermenu-item" data-do="dupall">${icon('copy', 16)}<span>Duplicate with subpages</span></button>
    ${foer ? `<button class="usermenu-item" data-do="ind">${icon('ind', 16)}<span>Make it a subpage of “${
  esc((foer.title || 'Untitled').slice(0, 24))}”</span></button>` : ''}
    <button class="usermenu-item" data-do="op">${icon('fold', 16)}<span>Move up</span></button>
    <button class="usermenu-item" data-do="ned">${icon('udfold', 16)}<span>Move down</span></button>
    <button class="usermenu-item" data-do="flyt">${icon('book', 16)}<span>Move to notebook…</span></button>
    ${n.parentId ? `<button class="usermenu-item" data-do="root">${icon('out', 16)}<span>Move to top level</span></button>` : ''}` : ''}
    <button class="usermenu-item" data-do="fs">${icon('focus', 16)}<span>Browser fullscreen</span></button>
    ${mit ? `<button class="usermenu-item danger" data-do="del">${icon('trash', 16)}<span>Move to trash</span></button>` : ''}`;
  vaert.appendChild(host);

  host.querySelectorAll('[data-do]').forEach((el) => {
    el.addEventListener('click', async () => {
      const hvad = el.dataset.do;
      host.remove();
      try {
        if (hvad === 'fil') { vaelgFiler(); return; }
        if (hvad === 'md') { visMarkdownPanel(); return; }
        if (hvad === 'pdf') { gemSomPdf(n); return; }
        /*
         * Note-id'et er det, API'et kalder `?to=NOTE_ID` (F9).
         *
         * Det stod KUN i adressefeltet, og en browser viser ikke altid
         * fragmentet - Chrome forkorter til vaertsnavnet, saa der bogstavelig
         * talt ikke var noget at laese af (Andreas, 2026-08-21, med et
         * skaermbillede hvor der staar »sagu.dk« og intet andet).
         *
         * En vaerdi, opskrifterne beder om, skal kunne HENTES i appen. Ellers
         * er hjaelpesiden en anvisning paa noget, man ikke kan skaffe.
         */
        /*
         * Det direkte link - Sagus egen adresse til noten.
         *
         * `offentligBase()` og ikke `location.origin`: Sagu kan naas paa flere
         * adresser (panelets IP:port, tunnelen, det rigtige domaene), og et
         * link, man sender videre, skal pege paa DEN, der er meningen - den
         * samme, udgivelserne og API-opskrifterne skrives med (DESIGN.md §15).
         * Ellers deler man en adresse, kun man selv kan naa.
         */
        if (hvad === 'link') {
          const adr = `${offentligBase()}/#note-${n.id}`;
          try {
            await navigator.clipboard.writeText(adr);
            toast('Link copied.');
          } catch {
            visIdPanel(adr, 'Link to this note');
          }
          return;
        }
        if (hvad === 'historik') { visHistorikPanel(n); return; }
        if (hvad === 'id') {
          try {
            await navigator.clipboard.writeText(n.id);
            toast('Note ID copied.');
          } catch {
            // Uden udklipsholder (http, aeldre browser): vis det, saa det kan
            // markeres i haanden. En besked om at det ikke lykkedes hjaelper
            // ingen, der bare skal bruge de 32 tegn.
            visIdPanel(n.id);
          }
          return;
        }
        if (hvad === 'sub') { await opretOgAaben({ parentId: n.id }); return; }
        if (hvad === 'fs') { saetFokus(true); await slaaBrowserFuldskaerm(); return; }
        if (hvad === 'dup' || hvad === 'dupall') {
          const d = await api('POST', `/api/v1/notes/${n.id}/duplicate`, { withChildren: hvad === 'dupall' });
          await hentTrae();
          tegnTrae();
          await aabnNote(d.note.id);
          return;
        }
        if (hvad === 'op' || hvad === 'ned') { await flytNoteISort(n, hvad === 'op' ? -1 : 1); return; }
        if (hvad === 'ind') {
          // Indrykning: noten bliver en underside af den, der stod lige foer.
          // Serveren flytter hele undertraeet med og synker notesbogen.
          await api('POST', `/api/v1/notes/${n.id}/move`, { parentId: foer.id });
          editor.foldede.delete(foer.id);
          gemFoldede();
          await hentTrae();
          tegnTrae();
          synkAabenNote();
          return;
        }
        if (hvad === 'flyt') { visFlytRude(n); return; }
        if (hvad === 'root') {
          await api('POST', `/api/v1/notes/${n.id}/move`, { parentId: null });
          await hentTrae();
          tegnTrae();
          synkAabenNote();
          return;
        }
        if (hvad === 'del') {
          const svar = await api('DELETE', `/api/v1/notes/${n.id}`);
          // Sig hvor mange der fulgte med - ellers opdager man foerst
          // bagefter, at undersiderne ogsaa er vaek.
          toast(svar.deleted > 1
            ? `Moved to trash with ${svar.deleted - 1} subpage${svar.deleted > 2 ? 's' : ''}.`
            : 'Moved to trash.', {
            label: 'Undo',
            run: async () => {
              try {
                await api('POST', `/api/v1/notes/${n.id}/restore`, {});
                await hentTrae();
                tegnTrae();
                await aabnNote(n.id);
              } catch (ex) { toast(ex.message); }
            },
          });
          editor.note = null;
          await hentTrae();
          tegnTrae();
          gaaTil('notes');
        }
      } catch (ex) { toast(ex.message); }
    });
  });

  setTimeout(() => {
    document.addEventListener('click', function udenfor(e) {
      if (host.isConnected && !host.contains(e.target) && !anker.contains(e.target)) {
        host.remove();
        document.removeEventListener('click', udenfor);
      }
    });
  }, 0);
}

/* ------------------------------------------------------------- genveje */

/*
 * Kun det, der IKKE staar i genvejsbordet.
 *
 * Selve genvejene bor i `GENVEJE` i p12 - ét sted, saa hjaelpeoversigten er
 * genereret og ikke skrevet af (F13). Tilbage her er den ene ting, bordet
 * ikke kan udtrykke: **Escape ud af fokustilstand, ogsaa mens man staar i et
 * felt.** Alle andre genveje skal netop IKKE fyre, mens man skriver - den her
 * skal, fordi fokustilstand er noget, man vil ud af, uden foerst at skulle
 * finde ud af, hvor markoeren er.
 */
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || !erIFokus()) return;
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  // ... men ikke, mens en raa blok er aaben: dér lukker Escape blokken.
  if (document.getElementById('blokFelt')) return;
  saetFokus(false);
});

// Forlader man browserens fuldskaerm med Esc, skal vores egen tilstand foelge
// med - ellers staar appen i fokus uden at nogen bad om det.
document.addEventListener('fullscreenchange', () => {
  if (!document.fullscreenElement && erIFokus() && state.view !== 'note') saetFokus(false);
});

// En ventende gemning maa ikke gaa tabt, fordi fanen lukkes.
window.addEventListener('beforeunload', (e) => {
  if (editor.beskidt) { gemNu(); e.preventDefault(); e.returnValue = ''; }
});

/*
 * Note-id'et vist, når udklipsholderen ikke kan bruges.
 *
 * `navigator.clipboard` findes kun i et sikkert kontekst - Sagu nås også på
 * `IP:port` over ren http fra panelet, og dér findes den ikke. En besked om
 * at kopieringen mislykkedes hjælper ingen, der bare skal bruge de 32 tegn:
 * så er det bedre at vise dem markeret, klar til ⌘C.
 */
function visIdPanel(id, overskrift) {
  // `esc`, ikke `attr`: fladens egen `esc` escaper OGSAA anfoerselstegn og er
  // dermed attributsikker - `attr` findes kun i det delte markdown-modul og er
  // ikke global her. Det saas foerst, da reserveveien faktisk blev gaaet.
  const gammel = document.getElementById('idPanel');
  if (gammel) gammel.remove();

  const host = document.createElement('div');
  host.className = 'modal';
  host.id = 'idPanel';
  host.innerHTML = `<div class="modal-kort">
      <div class="modal-top">
        <h2>${esc(overskrift || 'Note ID')}</h2>
        <button class="iconbtn" id="idLuk" aria-label="Close">${icon('luk', 16)}</button>
      </div>
      <div class="modal-krop">
        <input class="input" id="idFelt" value="${esc(id)}" readonly
          autocomplete="off" spellcheck="false">
        <p class="meta saetning" style="margin-top:10px">${overskrift
    ? 'Anyone with an account on this server can open it. It is not a published page — '
      + 'use <strong>Publish</strong> for that.'
    : 'This is what the API calls <code>NOTE_ID</code> — the address a shortcut adds to with '
      + '<code>?to=…</code>. See <strong>API &amp; shortcuts</strong> for the recipes.'}</p>
      </div>
    </div>`;
  document.body.appendChild(host);

  const luk = () => { host.remove(); document.removeEventListener('keydown', paaTast); };
  const paaTast = (e) => { if (e.key === 'Escape') { e.preventDefault(); luk(); } };
  document.addEventListener('keydown', paaTast);
  host.querySelector('#idLuk').addEventListener('click', luk);
  host.addEventListener('click', (e) => { if (e.target === host) luk(); });
  const felt = host.querySelector('#idFelt');
  felt.focus();
  felt.select();
}

/* ============================ versionshistorik (F22) ====================
 *
 * »Det skal være muligt at gå 30 versioner tilbage af en note« (Andreas,
 * 2026-08-25).
 *
 * ── Hvad ruden skal kunne, og hvad den ikke skal ──────────────────────────
 *
 * Den skal vise HVORNÅR, og hvad der stod. Den skal ikke være en
 * forskelsvisning: at se to tekster side om side med farvede linjer er en
 * anden funktion, og den, der leder efter »hvad stod der i tirsdags«, er
 * hjulpet af at læse det — ikke af at se hvad der blev ændret.
 *
 * ── Gendannelsen sker ét sted ─────────────────────────────────────────────
 *
 * Serveren gemmer den nuværende tekst som en version, FØR den skriver den
 * gamle tilbage. Fladen behøver derfor ikke passe på noget: en gendannelse er
 * en rettelse som alle andre, og vejen tilbage findes i den samme liste.
 */
async function visHistorikPanel(note) {
  const gammel = document.getElementById('historikPanel');
  if (gammel) gammel.remove();

  const host = document.createElement('div');
  host.className = 'modal';
  host.id = 'historikPanel';
  host.innerHTML = `<div class="modal-kort bred">
      <div class="modal-top">
        <h2>Version history</h2>
        <button class="iconbtn" id="hisLuk" aria-label="Close">${icon('luk', 16)}</button>
      </div>
      <div class="modal-krop" id="hisKrop"><p class="meta saetning">Loading…</p></div>
    </div>`;
  document.body.appendChild(host);

  const luk = () => { host.remove(); document.removeEventListener('keydown', paaTast); };
  const paaTast = (e) => { if (e.key === 'Escape') { e.preventDefault(); luk(); } };
  document.addEventListener('keydown', paaTast);
  host.querySelector('#hisLuk').addEventListener('click', luk);
  host.addEventListener('click', (e) => { if (e.target === host) luk(); });

  const krop = host.querySelector('#hisKrop');
  let d;
  try { d = await api('GET', `/api/v1/notes/${note.id}/versions`); }
  catch (ex) { krop.innerHTML = `<p class="lead">${esc(ex.message)}</p>`; return; }

  if (!d.versions.length) {
    /*
     * Tom af to grunde, og de betyder ikke det samme.
     *
     * »Slået fra« skal ikke se ud som »der er ikke sket noget endnu« - i det
     * ene tilfælde er der en knap at trykke på, i det andet er der ingenting
     * at gøre.
     */
    krop.innerHTML = d.enabled
      ? '<p class="lead">Nothing yet. A version is kept each time you come back and change '
        + 'something — edits within the same sitting count as one.</p>'
      : '<p class="lead">Version history is switched off.</p>'
        + '<div class="btnrow" style="margin-top:12px">'
        + '<button class="btn" id="hisTilIndst">Open settings</button></div>';
    const knap = krop.querySelector('#hisTilIndst');
    if (knap) knap.addEventListener('click', () => { luk(); gaaTil('settings'); });
    return;
  }

  /*
   * Overskriften skal passe til KONTAKTEN, ikke bare til listen.
   *
   * Her stod »Keeping the last 30 versions« uanset hvad - ogsaa naar
   * historikken var slaaet fra og der altsaa ikke bliver gemt flere. Den
   * tomme rude sagde det rigtige; den fyldte sagde noget andet. En
   * hjaelpetekst er en kravspecifikation, ogsaa naar den staar over en liste,
   * der ser rigtig ud.
   */
  krop.innerHTML = `<p class="meta saetning">${d.enabled
    ? `Keeping the last ${esc(String(d.keep))} versions of each note. `
      + 'Edits within the same sitting count as one.'
    : '<strong>Switched off.</strong> These were kept earlier — no new ones are being added.'}</p>
    <div class="historik">
      <ul class="historik-liste">${d.versions.map((v, i) => `
        <li><button class="historik-rk${i === 0 ? ' paa' : ''}" data-v="${esc(v.id)}">
          <span class="historik-tid">${esc(visTid(v.at))}</span>
          <span class="historik-titel">${esc(v.title || 'Untitled')}</span>
          <span class="meta">${esc(visStoerrelse(v.size))}</span>
        </button></li>`).join('')}</ul>
      <div class="historik-vis" id="hisVis"><p class="meta saetning">Pick a version.</p></div>
    </div>`;

  const vis = krop.querySelector('#hisVis');
  let valgt = null;
  const hent = async (id) => {
    valgt = id;
    krop.querySelectorAll('.historik-rk').forEach((b) => b.classList.toggle('paa', b.dataset.v === id));
    vis.innerHTML = '<p class="meta saetning">Loading…</p>';
    try {
      const r = await api('GET', `/api/v1/notes/${note.id}/versions/${id}`);
      // Teksten vises som MARKDOWN, ikke renderet: det er den, der bliver
      // skrevet tilbage, og så skal det være den, man ser.
      vis.innerHTML = `<div class="btnrow" style="margin-bottom:10px">
          <button class="btn primary" id="hisGendan">Restore this version</button>
        </div>
        <pre class="historik-tekst">${esc(r.version.body)}</pre>`;
      vis.querySelector('#hisGendan').addEventListener('click', async () => {
        try {
          const svar = await api('POST', `/api/v1/notes/${note.id}/versions/${id}`);
          luk();
          editor.note = svar.note;
          editor.beskidt = false;
          editor.aabenBlok = null;
          tegnSide();
          toast('Restored. The version you left is in the history too.');
        } catch (ex) { toast(ex.message); }
      });
    } catch (ex) { vis.innerHTML = `<p class="meta saetning">${esc(ex.message)}</p>`; }
  };
  krop.querySelectorAll('.historik-rk').forEach((b) => {
    b.addEventListener('click', () => { if (b.dataset.v !== valgt) hent(b.dataset.v); });
  });
  hent(d.versions[0].id);
}

/* ==================== hele noten som markdown (F23) ====================
 *
 * »Tilføj en mulighed under settings som hvis slået til så når man klikker på
 * en linje i en note gør hele noten til markdown og ikke kun det element som
 * man har klikket på« (Andreas, 2026-08-25).
 *
 * ── Hvorfor det er et VALG og ikke en erstatning ──────────────────────────
 *
 * Den hybride editor — ét afsnit råt, resten renderet — er god, når man retter
 * en sætning i en lang note: man ser stadig, hvad noten er. Den er i vejen,
 * når man skal flytte rundt på det hele, rette en tabel eller klippe og
 * klistre på tværs af afsnit. Det er to måder at arbejde på, ikke en rigtig og
 * en forkert.
 *
 * ── Klikket lander samme sted ─────────────────────────────────────────────
 *
 * Markøren sættes ved den blok, man klikkede på — ikke i toppen. Ellers skal
 * man lede efter sin egen linje i en note på hundrede afsnit, og så var det
 * hurtigere at lade være med at klikke.
 */
function heleNoten() {
  return !!(editor.raaNote || (state.prefs && state.prefs.editWhole));
}

/** Erstatter HELE noten med ét råt markdown-felt. */
function tegnHeleNoten(host, n) {
  /*
   * Raekken staar her KUN, naar man selv har trykket sig hertil (F34).
   *
   * Er det indstillingen `editWhole`, der aabner hele noten raat, er der
   * ingen vej tilbage at tilbyde: den formaterede visning findes ikke i den
   * tilstand. En knap, der ikke kan det, den viser, er vaerre end ingen knap
   * - samme regel som den, der holder MD ude af en tabel.
   */
  host.innerHTML = `<div class="blok-redigering hel">
      ${editor.raaNote ? vaerktoejslinjeHtml(false) : ''}
      <textarea class="blok-felt hel-felt" id="blokFelt" spellcheck="false"></textarea>
      <button class="blok-hjaelp" id="blokHjaelp" type="button" tabindex="-1"
        aria-label="How to write this" title="How to write this">?</button>
    </div>`;

  const felt = document.getElementById('blokFelt');
  felt.value = n.body;
  autoHoejde(felt);
  bindMdKnap();
  bindRaaVaerktoej(felt);

  const hj = document.getElementById('blokHjaelp');
  // `mousedown`, ikke `click`: et klik ville tage fokus fra feltet, og `blur`
  // lukker editoren - saa var man ude af det, man skrev, for at se hjaelpen.
  hj.addEventListener('mousedown', (e) => { e.preventDefault(); e.stopPropagation(); visSyntaksPanel(); });
  hj.addEventListener('touchstart', (e) => { e.preventDefault(); e.stopPropagation(); visSyntaksPanel(); },
    { passive: false });

  felt.focus();
  /*
   * Markoeren ved den blok, man klikkede paa.
   *
   * `editor.aabenBlok` er blokkens FOERSTE linje i markdown'en, saa
   * tegnpositionen er summen af linjerne foer den. Findes linjen ikke
   * (noten er aendret imens), lander vi i toppen frem for at gaette.
   */
  const linjer = n.body.split('\n');
  const nr = Math.min(Math.max(0, editor.aabenBlok || 0), linjer.length);
  const pos = linjer.slice(0, nr).reduce((sum, l) => sum + l.length + 1, 0);
  felt.setSelectionRange(pos, pos);
  // Rul feltet, saa markoeren er synlig. Uden det staar man paa linje 200 i
  // et felt, der viser linje 1.
  felt.blur();
  felt.focus();

  felt.addEventListener('input', () => {
    byttedeTekstgenvej(felt);
    autoHoejde(felt);
    n.body = felt.value;
    markerBeskidt();
    opdaterWikiForslag(felt);
  });

  felt.addEventListener('paste', (e) => { haandterIndsaet(e, felt); });
  felt.addEventListener('dragover', (e) => { e.preventDefault(); felt.classList.add('traekker'); });
  felt.addEventListener('dragleave', () => felt.classList.remove('traekker'));
  felt.addEventListener('drop', (e) => {
    e.preventDefault();
    felt.classList.remove('traekker');
    haandterIndsaet(e, felt);
  });

  felt.addEventListener('keydown', (e) => {
    if (wikiTast(e)) return;
    if (e.key === 'Escape') { e.preventDefault(); lukBlok(); return; }
    /*
     * Piletasterne skal IKKE krydse nogen graense her.
     *
     * Den hybride editor springer til nabo-blokken, naar man staar yderst -
     * fordi resten af noten er andre elementer. Her ER hele noten i feltet,
     * saa browserens egen opfoersel er den rigtige. Springer man alligevel,
     * lukker man editoren, hver gang man rammer foerste eller sidste linje.
     */
    e.stopPropagation();
  });

  felt.addEventListener('blur', () => {
    /*
     * Kun hvis fokus forlod BLOKKEN - et klik paa hjaelpeknappen eller i
     * vaerktoejsraekken holder den aaben.
     *
     * Her stod `activeElement.id === 'blokFelt'`, altsaa en TREDJE kopi af
     * den regel, F33 samlede to andre af. Den var rigtig, saa laenge hele
     * noten ikke havde en vaerktoejsraekke - og forkert i samme sekund, den
     * fik én: MD-knappen ville lukke editoren i stedet for at skifte
     * visning. Det er noejagtig den faelde, F33 skrev ned, og den laa ét sted
     * mere end jeg ledte.
     */
    setTimeout(() => {
      if (fokusErIBlokken()) return;
      lukWikiForslag();
      lukBlok();
    }, 0);
  });

  byggToc();
}

/* ---- p5_omni.js ---- */
'use strict';
/* Sagu - omni-feltet. Ét felt der baade soeger, opretter og navigerer.
 *
 * Samme foelelse som dodas, men med byttet raekkefoelge, og det er et bevidst
 * valg: i doda skal ét Enter ALTID fange, fordi appen findes for at fange.
 * Sagu er et arkiv - man leder langt oftere, end man opretter, og med tusind
 * importerede noter ville en oprettelse paa foerstepladsen betyde, at Enter
 * laver en ny note, hver gang man ledte efter en gammel.
 *
 * Derfor: **traefferne staar oeverst, og »New note« er den sidste raekke.**
 * Den er altid der, altid naaelig, og `*` foran teksten flytter den op paa
 * foerstepladsen for den, der ved, hvad han vil. Er der ingen traeffere, er
 * den den eneste raekke - og saa er Enter en oprettelse igen. */

/* Foerste tegn vaelger en TILSTAND. Pillen i feltet og legenden i bunden viser
   hvilken, saa man aldrig er i tvivl om, hvad Enter kommer til at goere. */
const OMNI_MODER = {
  '*': {
    id: 'note',
    pil: '* New note',
    ph: 'Title of the new note…',
    // Legenden er en KRAVSPECIFIKATION: naevner den noget, skal det findes
    // (RUNE-ERFARINGER, doda v9). Derfor bygges den af tilstanden.
    legend: ['↵ create'],
    enter: 'Create',
  },
  '/': { id: 'notebook', pil: '/ Notebooks', ph: 'Find a notebook…', legend: [], enter: 'Open' },
  '#': { id: 'tag', pil: '# Tags', ph: 'Find a tag…', legend: [], enter: 'Filter' },
  '+': {
    id: 'task',
    pil: '+ New task in doda',
    ph: 'Task title… — it goes to doda',
    legend: [],
    enter: 'Create',
  },
};

const OMNI_LEGEND = ['* new note', '/ notebooks', '# tags', 'tag: in: updated: has:', '? help'];

/*
 * `/notesbog` INDE i en tekst, man opretter en note ud fra.
 *
 * ── Hvorfor den ikke ligger i `app/shared/` ───────────────────────────────
 *
 * `#maerke` bor i det delte modul, fordi SERVEREN ogsaa skal tolke det: en
 * genvej paa en telefon sender ren tekst til API'et, og maerket skal blive et
 * rigtigt maerke. Notesbogen har derimod sit eget felt i API'et
 * (`notebookId`), saa der er ingen anden koereplads at holde i trit med. En
 * regel i `shared/` med ét koerested ville se ud, som om serveren ogsaa
 * tolkede den - og det goer den ikke.
 *
 * ── Formen er maerkets ────────────────────────────────────────────────────
 *
 * Markoeren skal staa ved start eller efter et MELLEMRUM, og navnet skal
 * klaebe til skraastregen. Det er de samme to regler som `#`, og de er der af
 * samme grund: ellers bliver »https://dr.dk/nyheder« til en notesbog.
 *
 * ── Uden en modtager bliver teksten staaende ──────────────────────────────
 *
 * Rammer `/xyz` ingen notesbog, fjernes den IKKE fra titlen. En markoer, der
 * forsvinder uden at have gjort noget, er den slags, man opdager en uge
 * senere. Fladen siger det desuden med en chip, mens man skriver.
 *
 * Der oprettes heller ingen notesbog af en tastefejl: med 32 boeger er en
 * 33. ved navn »dirft« en stille oprydningsopgave, ikke en hjaelp. Vil man
 * have en ny, er `/` som FOERSTE tegn stadig vejen - den tilbyder det
 * ligeud.
 */
/*
 * Formen: `/Drift` eller `/"TDCE noter"`.
 *
 * Anfoerselstegnene er der, fordi mange notesboeger har et navn med
 * MELLEMRUM, og uden dem ville `/TDCE noter` kun ramme »TDCE«. Det er samme
 * greb, soegefeltet allerede bruger til en fraselookup - og dodas
 * `/"two words"`.
 *
 * Moensteret slutter IKKE med `$`. Foerste udgave gjorde, og det var forkert:
 * naar et forslag udfylder feltet, kommer der et mellemrum efter navnet, saa
 * man kan skrive videre - og saa holdt markoeren op med at blive genkendt.
 * Noten landede i ingen notesbog, selv om baade raekken og chippen sagde det
 * modsatte. »Staar den til sidst?« er et spoergsmaal om FORSLAG, ikke om
 * tolkning; det maales for sig i `erSidst()`.
 */
const BOG_MOENSTER = /(^|\s)\/(?:"([^"]{1,60})"|([\p{L}\p{N}][\p{L}\p{N}_-]{0,59}))/u;

/** Skriver navnet, som det skal tastes - med anfoerselstegn, hvis det har mellemrum. */
function bogMarkoer(navn) {
  return /\s/.test(navn) ? `/"${navn}"` : `/${navn}`;
}

/**
 * Finder den notesbog, `/navn` peger paa.
 *
 * Praecist navn slaar alt. Ellers skal praefikset passe paa PRAECIS ÉN bog -
 * to kandidater er ikke et valg, appen maa traeffe for brugeren.
 */
function findBog(navn, boeger) {
  const q = String(navn || '').trim().toLowerCase();
  if (!q) return null;
  const alle = boeger || [];
  const praecis = alle.find((b) => String(b.name || '').toLowerCase() === q);
  if (praecis) return praecis;
  const starter = alle.filter((b) => String(b.name || '').toLowerCase().startsWith(q));
  if (starter.length === 1) return starter[0];
  return null;
}

/**
 * Deler en fangst-tekst i titel og notesbog.
 *
 * @returns {{tekst, bog, soegt}} `soegt` er det, der stod efter skraastregen -
 *   ogsaa naar den ikke ramte noget. Den er det, chippen og forslagene viser.
 */
function plukBog(raa, boeger) {
  const tekst = String(raa || '');
  const m = BOG_MOENSTER.exec(tekst);
  if (!m) return { tekst: tekst.trim(), bog: null, soegt: '', erSidst: false };
  const soegt = String(m[2] != null ? m[2] : m[3]).trim();
  const bog = findBog(soegt, boeger);
  // Staar markoeren sidst, er man stadig i gang med at skrive navnet - og saa
  // er det dét, forslagene handler om.
  const erSidst = m.index + m[0].length === tekst.length;
  // Ingen modtager: teksten bliver, som den blev skrevet.
  if (!bog) return { tekst: tekst.trim(), bog: null, soegt, erSidst };
  return {
    tekst: (tekst.slice(0, m.index) + m[1] + tekst.slice(m.index + m[0].length)).replace(/\s+/g, ' ').trim(),
    bog,
    soegt,
    erSidst,
  };
}

/** Etiketten paa oprettelses-raekken - den skal sige, HVOR noten lander. */
function opretEtiket(titel, bog) {
  const navn = titel ? `Create “${titel}”` : 'Create a note';
  return bog ? `${navn} in ${bog.name}` : navn;
}

/* `#maerke`, mens det skrives. Samme form som bogens, men uden citater:
   et maerke kan ikke indeholde mellemrum (`shared/maerker.js`). */
const MAERKE_SIDST = /(^|\s)#([\p{L}\p{N}][\p{L}\p{N}_-]{0,59})$/u;

/*
 * Forslag, mens man skriver en markoer.
 *
 * ── Kun naar markoeren staar SIDST ────────────────────────────────────────
 *
 * Det er dét, der betyder »jeg er i gang med at skrive navnet«. Er den
 * faerdig og fulgt af mere tekst, er valget truffet, og forslagene ville
 * staa i vejen for Enter.
 *
 * Og fordi kun ÉN markoer kan staa sidst, kan de to lister aldrig optraede
 * samtidig. Det er ikke et tilfaelde, det er grunden til, at de to ligger i
 * den SAMME funktion: to uafhaengige lister ville kunne komme til at gore det.
 *
 * ── Et forslag UDFYLDER, det aabner ikke ──────────────────────────────────
 *
 * Det er forskellen paa de her raekker og `/`- og `#`-tilstandenes: dér leder
 * man EFTER en bog eller et maerke, her er man i gang med at lave en note et
 * bestemt sted eller med et bestemt maerke.
 *
 * ── Rammer navnet praecist, foreslaas der ikke mere ───────────────────────
 *
 * Saa er der ikke noget at vaelge imellem.
 *
 * ── Hvorfor `#` ogsaa har brug for det ────────────────────────────────────
 *
 * Et maerke, der ikke findes, bliver LAVET - der er ingen fejl at opdage.
 * Derfor er det netop her, en tastefejl bliver til en dublet: `#drift` og
 * `#dirft` ved siden af hinanden, og den ene har én note i sig. Antallet
 * staar paa hvert forslag, saa det er til at se, hvilket der er det rigtige.
 */
function markoerForslag(raa) {
  const tekst = String(raa || '');

  const mm = MAERKE_SIDST.exec(tekst);
  if (mm) {
    const q = mm[2].toLowerCase();
    const traef = (state.tags || [])
      .filter((t) => String(t.name || '').toLowerCase().includes(q))
      .slice(0, 6);
    if (traef.length === 1 && String(traef[0].name || '').toLowerCase() === q) return [];
    return traef.map((t) => ({
      slags: 'udfyld',
      markoer: '#',
      navn: t.name,
      etiket: `#${t.name}`,
      antal: t.notes,
      under: 'tag the new note with this',
    }));
  }

  const b = plukBog(tekst, state.notebooks);
  if (!b.soegt || !b.erSidst) return [];
  const q = b.soegt.toLowerCase();
  const traef = (state.notebooks || [])
    .filter((x) => String(x.name || '').toLowerCase().includes(q))
    .slice(0, 6);
  if (traef.length === 1 && String(traef[0].name || '').toLowerCase() === q) return [];
  return traef.map((x) => ({
    slags: 'udfyld',
    markoer: '/',
    id: x.id,
    navn: x.name,
    ikon: x.icon || '📓',
    etiket: x.name,
    under: omni.mode === '*' ? 'put the new note here' : 'search only here',
  }));
}

const omni = {
  mode: null,
  raekker: [],
  valgt: 0,
  timer: null,
  token: 0,
  soeger: false,
  fallback: false,
  seneste: [],
  stilleFokus: false,
  // Id paa den bog, man har valgt at soege i - eller null for alle noter.
  // Det er et ID og ikke et flueben: valget gaelder kun, saa laenge den aabne
  // note ligger i netop den bog (se `soegeBog`).
  kunBog: null,
  // Den notesbog, man sidst klikkede paa i traeet: { id, note }. `note` er
  // den note, der var aaben ved klikket - aabner man en anden, gaelder
  // klikket ikke laengere (se `aktuelBog`).
  klikketBog: null,
  // Id paa den note, man har valgt at soege i (»In this note«) - eller null.
  // Samme regel som `kunBog`: det gaelder kun, saa laenge netop den note er
  // aaben. Er den sat, er `kunBog` det ikke - de to er trin i samme skift.
  kunNote: null,
};

/**
 * Den notesbog, man »staar i«.
 *
 * Det seneste af to ting vinder: et klik paa bogens navn i traeet, eller den
 * aabne note (Andreas, 2026-10-07: »hvis jeg klikker paa en notebook ... saa
 * skal det vaere muligt at trykke tab i feltet«). Klikket husker den note,
 * der var aaben, saa naar man aabner en anden note, er det dens bog igen -
 * uden at noget skal ryddes op i `aabnNote`.
 *
 * En delt note fra en anden ligger i HANS bog, og den er ikke i
 * `state.notebooks` - saa er der ingen bog at tilbyde.
 */
function aktuelBog() {
  const note = state.view === 'note' && typeof editor === 'object' ? editor.note : null;
  const k = omni.klikketBog;
  if (k && k.note === (note ? note.id : null)) {
    const bog = (state.notebooks || []).find((b) => b.id === k.id);
    if (bog) return bog;
  }
  if (!note || !note.notebookId) return null;
  return (state.notebooks || []).find((b) => b.id === note.notebookId) || null;
}

/** Et klik paa en bogs navn i traeet: den bog staar man i nu. */
function klikPaaBog(id) {
  const note = state.view === 'note' && typeof editor === 'object' ? editor.note : null;
  omni.klikketBog = { id, note: note ? note.id : null };
  opfriskSoegeBog();
}

/**
 * Den bog, man har SKREVET i soegningen: `EMC /TrioWiki` - eller null.
 *
 * Foer gik `/TrioWiki` med til serveren som et almindeligt ord, saa kun noter,
 * der selv NAEVNTE bogen, blev fundet (Andreas, 2026-12-16). Den skrevne bog
 * vinder over Tab-valget: den staar i feltet, saa det er den, man mener.
 */
function skrevetBog() {
  const el = omniEl();
  if (!el || omni.mode) return null;
  return plukBog(el.value, state.notebooks).bog;
}

/** Den bog, soegningen er afgraenset til lige nu - eller null. */
function soegeBog() {
  const skrevet = skrevetBog();
  if (skrevet) return skrevet;
  const bog = aktuelBog();
  return bog && omni.kunBog === bog.id ? bog : null;
}

/** Den aabne note - ogsaa en delt, man kun maa laese. */
function aktuelNote() {
  return state.view === 'note' && typeof editor === 'object' && editor.note ? editor.note : null;
}

/** Den note, soegningen er afgraenset til lige nu - eller null. */
function soegeNote() {
  if (skrevetBog()) return null;
  const n = aktuelNote();
  return n && omni.kunNote === n.id ? n : null;
}

/*
 * Tab gaar rundt: alle noter -> bogen -> denne note -> alle noter.
 *
 * »Kan det laves saa naar man staar paa en note at man ogsaa kan goere saa
 * man kun soeger i den?« (Andreas, 2026-10-07). Et trin, der ikke findes
 * (ingen bog, ingen aaben note), springes over - saa er det bare to trin,
 * som foer. Har man SKREVET en bog, er valget truffet, og der er intet at
 * skifte til.
 */
function omfangTrin() {
  if (skrevetBog()) return [null];
  const trin = [null];
  if (aktuelBog()) trin.push('bog');
  if (aktuelNote()) trin.push('note');
  return trin;
}

function aktueltOmfang() {
  return soegeNote() ? 'note' : soegeBog() ? 'bog' : null;
}

function naesteOmfang() {
  const trin = omfangTrin();
  return trin[(trin.indexOf(aktueltOmfang()) + 1) % trin.length];
}

/** Hvad et omfang hedder paa knappen og i legenden. */
function omfangNavn(o) {
  if (o === 'note') return 'this note';
  if (o === 'bog') return aktuelBog().name;
  return 'all notes';
}

/** Tager naeste trin i runden og soeger igen. */
function skiftSoegeBog() {
  if (omfangTrin().length < 2) return;
  const naeste = naesteOmfang();
  const bog = aktuelBog();
  const note = aktuelNote();
  omni.kunBog = naeste === 'bog' ? bog.id : null;
  omni.kunNote = naeste === 'note' ? note.id : null;
  omni.valgt = 0;
  opdaterOmni();
}

/**
 * Knap og legende efter et skift af note.
 *
 * Feltet tegnes ikke forfra, naar man aabner en note, saa uden det her ville
 * knappen blive staaende med den FORRIGE notes bog, til man skrev noget.
 */
function opfriskSoegeBog() {
  tegnSoegeBog();
  tegnLegend();
}

/** Knappen i feltet. Kun i den almindelige soegning, og kun med en bog. */
function tegnSoegeBog() {
  const knap = document.getElementById('omniScope');
  if (!knap) return;
  knap.hidden = omfangTrin().length < 2 || !!omni.mode;
  if (knap.hidden) return;
  const nu = aktueltOmfang();
  knap.classList.toggle('on', !!nu);
  knap.textContent = nu === 'note' ? 'In this note' : nu === 'bog' ? `In ${aktuelBog().name}` : 'All notes';
  const naeste = naesteOmfang();
  knap.title = `Searching ${nu ? omfangNavn(nu) : 'all notes'} — Tab for `
    + (naeste ? `“${omfangNavn(naeste)}” only` : 'all notes');
  knap.setAttribute('aria-pressed', nu ? 'true' : 'false');
}

const omniEl = () => document.getElementById('omni');

/* --------------------------------------------------------------- feltet */

function omniHtml() {
  return `
    <div class="omni-card" id="omniCard">
      <div class="omni-field">
        <span class="omni-icon">${icon('search', 21)}</span>
        <span class="omni-mode" id="omniMode" hidden></span>
        <input class="omni-input" id="omni" autocomplete="off" spellcheck="false"
          placeholder="Search your notes, or start a new one">
        <button class="omni-scope" id="omniScope" type="button" hidden></button>
        <button class="omni-clear" id="omniClear" aria-label="Clear" hidden>${icon('luk', 15)}</button>
      </div>
      <div class="omni-panel" id="omniPanel" hidden></div>
      <div class="omni-legend meta" id="omniLegend"></div>
    </div>
    <div class="omni-chips" id="omniChips"></div>`;
}

function saetMode(tegn) {
  omni.mode = tegn;
  const el = omniEl();
  const pil = document.getElementById('omniMode');
  if (!el || !pil) return;
  const m = tegn ? OMNI_MODER[tegn] : null;
  pil.hidden = !m;
  pil.textContent = m ? m.pil : '';
  el.placeholder = m ? m.ph : 'Search your notes, or start a new one';
  const kort = document.getElementById('omniCard');
  if (kort) kort.classList.toggle('moded', !!m);
}

function tegnLegend() {
  const host = document.getElementById('omniLegend');
  if (!host) return;
  const m = omni.mode ? OMNI_MODER[omni.mode] : null;
  // Legenden lover kun Tab, naar der ER noget at skifte til.
  const tab = !m && omfangTrin().length > 1;
  const naeste = tab ? naesteOmfang() : null;
  const dele = m ? m.legend
    : OMNI_LEGEND.concat(tab ? [naeste ? `⇥ only ${omfangNavn(naeste)}` : '⇥ all notes'] : []);
  const enter = m ? m.enter : 'Open';
  host.innerHTML = `
    <span class="legend-keys">${dele.map((d) => {
    const mellemrum = d.indexOf(' ');
    return `<span class="legend-item"><kbd>${esc(d.slice(0, mellemrum))}</kbd>${esc(d.slice(mellemrum + 1))}</span>`;
  }).join('<span class="legend-dot">·</span>')}</span>
    <span class="legend-nav"><span class="legend-item">↑ ↓ Navigate</span>
      <span class="legend-item">↵ ${esc(enter)}</span>
      <span class="legend-item">⌘↵ New tab</span></span>`;
}

/** Chips under feltet: hvad filtrene BETYDER, mens man skriver dem. */
function tegnOmniChips(tolket, bog) {
  const host = document.getElementById('omniChips');
  if (!host) return;
  const dele = tolket ? saguSoeg.beskriv(tolket) : [];
  const bogSoeg = soegeBog();
  if (tolket && bogSoeg) dele.unshift(`in ${bogSoeg.name}`);
  if (tolket && soegeNote()) dele.unshift('in this note');
  if (omni.fallback) dele.push('no index match — read the text');
  /*
   * `/navn`, der ikke rammer noget, skal SIGES.
   *
   * Markoeren bliver staaende i titlen, og uden chippen ville man foerst
   * opdage det, naar noten var lavet og hed »Ny router /dirft«.
   */
  if (bog && bog.soegt && !bog.bog) dele.push(`no notebook called “${bog.soegt}”`);
  host.innerHTML = dele.map((d) => `<span class="chip${d.startsWith('no index') ? ' neutral' : ''}">${esc(d)}</span>`).join('');
}

/* ------------------------------------------------------------- raekkerne */

async function opdaterOmni() {
  const el = omniEl();
  if (!el) return;
  const raa = el.value;
  /*
   * `?` alene i feltet aabner hjaelpen (Andreas, 2026-10-16) - samme tegn som
   * udenfor feltet, men dér naas det ikke, naar man staar i soegningen. Kun
   * naar `?` er HELE feltet: »?« midt i en soegning er bare et tegn, og ingen
   * note begynder med et enligt spoergsmaalstegn. Samme regel i doda.
   */
  if (raa === '?') { ryd(); visGenvejsPanel(); return; }
  const tegn = raa[0];
  saetMode(OMNI_MODER[tegn] ? tegn : null);
  const tekst = omni.mode ? raa.slice(1).trim() : raa.trim();
  tegnLegend();
  tegnSoegeBog();

  if (omni.mode === '*') {
    const b = plukBog(tekst, state.notebooks);
    const p = plukMaerker(b.tekst);
    // Skriver man stadig paa navnet, staar forslagene OEVERST - det er dem,
    // man kigger efter i det oejeblik.
    omni.raekker = markoerForslag(tekst);
    omni.raekker.push({
      slags: 'ny',
      tekst: p.tekst,
      maerker: p.maerker,
      bogId: b.bog ? b.bog.id : null,
      etiket: opretEtiket(p.tekst, b.bog),
      meta: p.maerker.length ? p.maerker.map((m) => `#${m}`).join(' ') : '',
    });
    tegnOmniChips(null, b);
    tegnPanel();
    return;
  }
  if (omni.mode === '+') {
    // Er en note aaben, faar opgaven et link tilbage til den - saa siger
    // raekken det HOEJT, i stedet for at det sker bag ryggen paa nogen
    // (RUNE-ERFARINGER, doda v28: vis det, FOER handlingen sker).
    const paaNote = state.view === 'note' && editor.note ? editor.note.title || 'Untitled' : null;
    omni.raekker = [{
      slags: 'doda',
      tekst,
      etiket: tekst ? `Send "${tekst}" to doda` : 'Send a task to doda',
      under: paaNote ? `linked to “${paaNote}”` : null,
    }];
    tegnOmniChips(null);
    tegnPanel();
    return;
  }
  if (omni.mode === '/') {
    const q = tekst.toLowerCase();
    omni.raekker = (state.notebooks || [])
      .filter((b) => !q || b.name.toLowerCase().includes(q))
      .slice(0, 8)
      .map((b) => ({ slags: 'bog', id: b.id, etiket: b.name, ikon: b.icon || '📓' }));
    if (!omni.raekker.length && tekst) {
      omni.raekker = [{ slags: 'nybog', tekst, etiket: `Create notebook "${tekst}"` }];
    }
    tegnOmniChips(null);
    tegnPanel();
    return;
  }
  if (omni.mode === '#') {
    const q = tekst.toLowerCase();
    omni.raekker = (state.tags || [])
      .filter((t) => !q || t.name.toLowerCase().includes(q))
      .slice(0, 10)
      .map((t) => ({ slags: 'tag', id: t.id, etiket: `#${t.name}`, antal: t.notes }));
    /*
     * Findes maerket ikke, saa tilbyd at lave MAERKET.
     *
     * Foerste udgave tilboed at lave en NOTE med maerket paa - og det er en
     * anden handling end den, man bad om. Andreas skrev `#tags`, trykkede
     * Enter og fik en tom note. Det, `#` handler om, er maerket selv; en note
     * med et maerke laver man med `*` eller ved at skrive `#navn` i titlen.
     * Raekken er den SIDSTE, som alle andre oprettelser i feltet.
     */
    const navn = plukMaerker(`#${tekst}`).maerker[0];
    if (navn && !(state.tags || []).some((t) => t.name.toLowerCase() === navn.toLowerCase())) {
      omni.raekker.push({ slags: 'nytag', tekst: navn, etiket: `Create tag #${navn}` });
    }
    tegnOmniChips(null);
    tegnPanel();
    return;
  }

  // Almindelig soegning.
  const tolket = saguSoeg.tolk(raa);
  tegnOmniChips(tolket);
  if (!raa.trim()) {
    omni.raekker = omni.seneste.map((n) => ({ slags: 'note', id: n.id, etiket: n.title || 'Untitled', meta: 'recent' }));
    tegnPanel();
    return;
  }

  // I én note soeges der i browseren - teksten ER her, og et svar fra
  // serveren ville kun kunne sige »ja, den note«.
  const iNote = soegeNote();
  if (iNote) {
    clearTimeout(omni.timer);
    ++omni.token;
    omni.fallback = false;
    omni.raekker = soegINote(raa, iNote);
    if (!omni.raekker.length) omni.raekker = [{ slags: 'fejl', etiket: 'Nothing in this note matches.' }];
    omni.valgt = 0;
    tegnPanel();
    return;
  }

  clearTimeout(omni.timer);
  omni.timer = setTimeout(async () => {
    const mit = ++omni.token;
    try {
      const bog = soegeBog();
      // `/bog` er en afgraensning, ikke et ord at lede efter. Rammer den ingen
      // bog, lader `plukBog` teksten staa - `/etc/hosts` skal kunne findes.
      const q = plukBog(raa, state.notebooks).tekst;
      const d = await api('GET', `/api/v1/search?q=${encodeURIComponent(q)}&preview=1`
        + (bog ? `&notebook=${encodeURIComponent(bog.id)}` : ''));
      // Et AELDRE svar maa aldrig overskrive et nyere.
      if (mit !== omni.token) return;
      omni.fallback = !!d.fallback;
      omni.raekker = d.results.map((r) => ({
        slags: 'note',
        id: r.id,
        etiket: r.title || 'Untitled',
        uddrag: r.excerpt,
        forsmag: r.preview,
        afsnit: r.section,
        afsnitTitel: r.sectionTitle,
        meta: r.notebook,
      }));
      // Oprettelse er den SIDSTE raekke - altid der, aldrig i vejen.
      /*
       * Notesbogen plukkes af den RAA tekst - ikke af `tolket.tekst`.
       *
       * Soegetolken laeser `"to ord"` som en FRASE og fjerner citaterne. Kom
       * `plukBog` bagefter, saa den `/"TDCE noter"` som `/TDCE noter`, ramte
       * kun »TDCE« med sit navne-moenster, og ordet »noter« blev staaende i
       * titlen: `Create "mine noter noter og mere tekst"`. Maalt, ikke
       * gaettet - `plukBog` alene gav det rigtige svar hele tiden.
       *
       * Raekkefoelgen er derfor: markoer foerst, saa soegesyntaks, saa maerker.
       */
      const b = plukBog(raa.trim(), state.notebooks);
      const udenSyntaks = saguSoeg.tolk(b.tekst);
      const p = plukMaerker(udenSyntaks.tekst || b.tekst);
      // Har man ledt i én bog uden at skrive `/bog`, er det dér, noten skal ligge.
      const nyBog = b.bog || bog;
      omni.raekker.push({
        slags: 'ny',
        tekst: p.tekst,
        // Baade det, man skrev som `#drift`, og et `tag:drift`-filter: har man
        // ledt efter noget under et maerke og ikke fundet det, er det dér, den
        // nye note hoerer hjemme.
        maerker: p.maerker.concat(tolket.tags || []),
        bogId: nyBog ? nyBog.id : null,
        etiket: opretEtiket(p.tekst, nyBog),
      });
      /*
       * Notesbogs-forslagene staar OEVERST - foran traefferne.
       *
       * Skriver man `/dri`, leder man ikke laengere efter en note; man er i
       * gang med at vaelge en bog. Stod de nederst, skulle man forbi ti
       * soegetraeffere for at naa det, man var i gang med.
       */
      omni.raekker = markoerForslag(raa).concat(omni.raekker);
      omni.valgt = 0;
      tegnOmniChips(tolket, b);
      tegnPanel();
    } catch (ex) {
      if (mit !== omni.token) return;
      omni.raekker = [{ slags: 'fejl', etiket: ex.message }];
      tegnPanel();
    }
  }, 140);
}

/**
 * Uddraget under en note-raekke - eller forsmagen, naar raekken er VALGT.
 *
 * Man koerer ned over traefferne med piletasterne for at finde den rigtige,
 * og én linje er sjaeldent nok til at afgoere det (Andreas, 2026-09-23). Kun
 * den valgte folder ud: stod alle raekker med seks linjer, var der plads til
 * tre traeffere i panelet, og listen var ikke til at overskue.
 */
function forsmagHtml(r, valgt) {
  if (valgt && r.forsmag) return `<span class="omni-row-forsmag">${uddrag(r.forsmag)}</span>`;
  return r.uddrag ? `<span class="omni-row-uddrag">${uddrag(r.uddrag)}</span>` : '';
}

function tegnPanel() {
  const host = document.getElementById('omniPanel');
  if (!host) return;
  if (!omni.raekker.length) { host.hidden = true; host.innerHTML = ''; return; }
  if (omni.valgt >= omni.raekker.length) omni.valgt = omni.raekker.length - 1;
  if (omni.valgt < 0) omni.valgt = 0;

  host.innerHTML = omni.raekker.map((r, i) => {
    const paa = i === omni.valgt ? ' on' : '';
    if (r.slags === 'note') {
      /*
       * En note-raekke er et RIGTIGT link.
       *
       * Den var en `<button>`, og saa kan browserens egen »aabn i ny fane«
       * ikke bruges: ⌘-klik, midterklik og »Aabn link i ny fane« gjorde
       * ingenting. Man maatte forlade sin soegning for at se et resultat og
       * begynde forfra bagefter (Andreas, 2026-08-21).
       *
       * `tabindex="-1"`, fordi listen styres med piletasterne - et link i
       * tabuleringsraekkefoelgen ville lave en anden slags navigation ved
       * siden af den, der allerede er.
       */
      return `<a class="omni-row${paa}" data-row="${i}" tabindex="-1"
          href="#note-${esc(r.id)}">
          <span class="omni-row-ikon">${icon('notes', 16)}</span>
          <span class="omni-row-tekst">
            <span class="omni-row-titel">${esc(r.etiket)}</span>
            ${forsmagHtml(r, !!paa)}
          </span>
          <span class="omni-row-meta meta">${r.afsnitTitel ? esc(r.afsnitTitel)
    : (r.meta ? esc(r.meta) : '')}</span>
        </a>`;
    }
    if (r.slags === 'linje') {
      return `<button class="omni-row${paa}" data-row="${i}">
          <span class="omni-row-ikon">${icon('notes', 16)}</span>
          <span class="omni-row-tekst"><span class="omni-row-titel">${uddrag(r.tekst)}</span></span>
          <span class="omni-row-meta meta">${esc(r.afsnitTitel || '')}</span>
        </button>`;
    }
    const ikon = { ny: 'plus', nybog: 'book', bog: null, udfyld: null, tag: 'tag', doda: 'plus', fejl: 'notes' }[r.slags];
    return `<button class="omni-row${paa}${r.slags === 'fejl' ? ' fejl' : ''}" data-row="${i}">
        <span class="omni-row-ikon">${r.ikon ? esc(r.ikon) : icon(ikon || 'book', 16)}</span>
        <span class="omni-row-tekst"><span class="omni-row-titel">${esc(r.etiket)}</span>
          ${r.under ? `<span class="omni-row-uddrag">${esc(r.under)}</span>` : ''}</span>
        ${typeof r.antal === 'number'
    ? `<span class="omni-row-antal">${r.antal} note${r.antal === 1 ? '' : 's'}</span>` : ''}
      </button>`;
  }).join('');
  host.hidden = false;
  /*
   * Den valgte raekke skal kunne ses. Med forsmagen er den flere linjer hoej,
   * saa to tryk paa pil ned kan skubbe den ud under panelets kant.
   * `nearest` ruller kun, naar den ikke allerede staar der.
   */
  const valgtEl = host.querySelector('.omni-row.on');
  if (valgtEl && valgtEl.scrollIntoView) valgtEl.scrollIntoView({ block: 'nearest' });

  host.querySelectorAll('[data-row]').forEach((el) => {
    el.addEventListener('mousedown', (e) => e.preventDefault());   // behold fokus i feltet
    el.addEventListener('click', (e) => {
      /*
       * ⌘/Ctrl-klik, midterklik og shift-klik er browserens egne. Kalder vi
       * `preventDefault()` paa dem, aabner den nye fane aldrig - og saa har
       * linket kun set ud som et link.
       *
       * Med Sagus egne faner (F35) naar ⌘-klik og midterklik aldrig hertil:
       * lytteren i p15_faner.js tager dem i fangst-fasen. Grenen her er
       * derfor telefonens og sidevinduets.
       */
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1) return;
      e.preventDefault();
      vaelgRaekke(Number(el.dataset.row));
    });
  });
}

/* ------------------------------------------------------ soeg i én note */

/** En markdown-linje som laesbar tekst - det, man ser, ikke det, der staar. */
function rensLinje(l) {
  if (/^\s*(```|~~~)/.test(l)) return '';
  return l
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s*(#{1,6}\s+|>\s*(\[![a-z]+\]\s*)?|[-*+]\s+\[[ xX]\]\s+|[-*+]\s+|\d+[.)]\s+)/i, '')
    .replace(/\|/g, ' ')
    .replace(/[*_`~]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Traefferne i én note: én raekke pr. blok, hvor ALLE ordene staar.
 *
 * Samme foldning som serverens (`gron` finder »grøn«), og `-ord` udelukker.
 * Filtre som `tag:` giver ingen mening inde i én note og ignoreres. Raekken
 * viser linjen med traefferen - klippet omkring den, hvis den er lang - og
 * overskriften, den staar under.
 */
function soegINote(raa, note) {
  const t = saguSoeg.tolk(raa);
  const ord = t.termer.concat(t.fraser).map((x) => saguSoeg.fold(x)).filter(Boolean);
  const uden = t.uden.map((x) => saguSoeg.fold(x)).filter(Boolean);
  if (!ord.length) return [];
  const linjer = String(note.body || '').replace(/\r\n?/g, '\n').split('\n');
  const ud = [];
  let overskrift = '';
  for (const b of saguMarkdown.blokke(note.body)) {
    const vis = linjer.slice(b.fra, b.til + 1).map(rensLinje).filter(Boolean);
    const samlet = saguSoeg.fold(vis.join(' '));
    if (ord.every((o) => samlet.includes(o)) && !uden.some((u) => samlet.includes(u))) {
      const linje = vis.find((l) => ord.some((o) => saguSoeg.fold(l).includes(o))) || vis[0];
      ud.push({
        slags: 'linje',
        fra: b.fra,
        tekst: markerOrd(klipOmkring(linje, ord), ord),
        afsnitTitel: b.slags === 'overskrift' ? '' : overskrift,
      });
      if (ud.length >= 50) break;
    }
    if (b.slags === 'overskrift') overskrift = rensLinje(b.tekst);
  }
  return ud;
}

/** En lang linje klippes, saa traefferen staar i det, man kan se. */
function klipOmkring(linje, ord) {
  if (linje.length <= 140) return linje;
  const f = saguSoeg.fold(linje);
  const i = Math.max(0, Math.min(...ord.map((o) => { const x = f.indexOf(o); return x < 0 ? Infinity : x; })));
  const start = i === Infinity ? 0 : Math.max(0, i - 50);
  const stykke = linje.slice(start, start + 140);
  return (start > 0 ? '…' : '') + stykke + (start + 140 < linje.length ? '…' : '');
}

/**
 * Saetter `<<` og `>>` om ordene - samme markoerer som serverens uddrag, saa
 * `uddrag()` escaper og laver <mark> af dem. Foldningen bevarer laengden
 * (ø -> o), saa positionerne i den foldede tekst passer i den rigtige.
 */
function markerOrd(linje, ord) {
  const f = saguSoeg.fold(linje);
  if (f.length !== linje.length) return linje;
  const paa = new Array(linje.length).fill(false);
  for (const o of ord) {
    for (let i = f.indexOf(o); i >= 0; i = f.indexOf(o, i + o.length)) {
      for (let k = i; k < i + o.length; k++) paa[k] = true;
    }
  }
  let ud = '';
  for (let i = 0; i < linje.length; i++) {
    if (paa[i] && (i === 0 || !paa[i - 1])) ud += '<<';
    ud += linje[i];
    if (paa[i] && (i === linje.length - 1 || !paa[i + 1])) ud += '>>';
  }
  return ud;
}

/** Ruller til blokken, der begynder ved linje `fra`, og lader den gloede. */
function hopTilLinje(fra) {
  const host = document.getElementById('noteBody');
  if (!host) return;
  let maal = null;
  for (const el of host.querySelectorAll('[data-blok]')) {
    const f = Number(el.dataset.blok);
    if (f <= fra && (!maal || f > Number(maal.dataset.blok))) maal = el;
  }
  if (!maal) return;
  maal.scrollIntoView({ behavior: 'smooth', block: 'center' });
  maal.classList.add('soege-glimt');
  setTimeout(() => maal.classList.remove('soege-glimt'), 1800);
}

async function vaelgRaekke(i) {
  const r = omni.raekker[i];
  if (!r) return;
  const el = omniEl();

  if (r.slags === 'note') {
    ryd();
    await aabnNote(r.id);
    // Hop til det AFSNIT, traefferen staar i - ikke til toppen af en lang
    // side. Det alene er forskellen paa Notions wiki-soegning (docs/regler/wiki.md).
    if (r.afsnit) {
      setTimeout(() => {
        const h = document.getElementById(r.afsnit);
        if (h) h.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 120);
    }
    return;
  }
  if (r.slags === 'linje') {
    ryd();
    hopTilLinje(r.fra);
    return;
  }
  if (r.slags === 'ny') {
    ryd();
    await opretOgAaben(Object.assign(
      { title: r.tekst || 'Untitled', tags: r.maerker || [] },
      r.bogId ? { notebookId: r.bogId } : {},
    ));
    return;
  }
  /*
   * Et forslag UDFYLDER feltet med bogens fulde navn og bliver staaende.
   *
   * Feltet ryddes ikke, og der oprettes ingenting: man har valgt en bog, ikke
   * afsluttet en handling. Markoeren erstattes praecis dér, hvor den stod, saa
   * resten af titlen er uroert - og markoeren kommer til sidst, saa det, man
   * skriver videre, IKKE havner i navnet paa bogen.
   */
  if (r.slags === 'udfyld') {
    if (!el) return;
    /*
     * Markoeren erstattes DÉR, hvor den stod - resten af titlen er uroert -
     * og der saettes et mellemrum efter, saa det, man skriver videre, ikke
     * havner inde i navnet.
     *
     * Feltet ryddes ikke, og der oprettes ingenting: man har valgt en bog
     * eller et maerke, ikke afsluttet en handling.
     */
    el.value = r.markoer === '#'
      ? `${el.value.replace(MAERKE_SIDST, `$1#${r.navn}`)} `
      : `${el.value.replace(BOG_MOENSTER, `$1${bogMarkoer(r.navn)}`)} `;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
    opdaterOmni();
    return;
  }
  if (r.slags === 'nybog') {
    try {
      const d = await api('POST', '/api/v1/notebooks', { name: r.tekst });
      await hentTrae();
      if (d && d.notebook) markerSetOgAaben(d.notebook.id);
      tegnTrae();
      ryd();
      toast(`Notebook "${r.tekst}" created.`);
    } catch (ex) { toast(ex.message); }
    return;
  }
  /*
   * En notesbog »aabnes« ved at folde den ud i sidebaren - som broedkrummen
   * goer. Sagu har ingen side for en bog; `gaaTil('notes', { notebook })`
   * landede derfor bare paa All Notes, og Enter lignede en doed tast
   * (Andreas, 2026-09-16).
   */
  if (r.slags === 'bog') {
    ryd();
    visBogITraeet(r.id);
    return;
  }
  if (r.slags === 'nytag') {
    try {
      await api('POST', '/api/v1/tags', { name: r.tekst });
      state.tags = (await api('GET', '/api/v1/state')).tags || state.tags;
      toast(`Tag #${r.tekst} created. Put it on a note with + tag, or write #${r.tekst} in a title.`);
      // Bliv i feltet med maerket som FILTER: man har lige lavet det, og det
      // naeste, man vil, er at se hvad der ligger under det.
      if (el) { el.value = `tag:${r.tekst} `; opdaterOmni(); el.focus(); }
    } catch (ex) { toast(ex.message); }
    return;
  }
  if (r.slags === 'tag') {
    if (el) { el.value = `tag:${r.etiket.slice(1)} `; opdaterOmni(); el.focus(); }
    return;
  }
  if (r.slags === 'doda') {
    if (!r.tekst) { toast('Write what the task should say.'); return; }
    sendOpgaveTilDoda(r.tekst);
  }
}

/**
 * Sender en opgave til doda.
 *
 * ÉT sted, saa `+`-markoeren og opgaveruden paa noten giver samme besked og
 * samme fejl. Er en note aaben, faar opgaven et link tilbage til den; ellers
 * er det en fritstaaende opgave, og det er ogsaa i orden - man staar ikke
 * altid i en note, naar noget falder én ind.
 *
 * `stille` slaar KVITTERINGEN fra, ikke fejlen. Den bruges, naar flere
 * blokke sendes i traek (F36): fem beskeder oven i hinanden er ikke fem
 * kvitteringer, det er stoej, og afsenderen siger selv hvor mange der naaede
 * frem. Gaar noget galt, skal beskeden derimod frem med det samme.
 *
 * @returns {Promise<boolean>} sandt, hvis opgaven naaede frem
 */
async function sendOpgaveTilDoda(tekst, stille) {
  const note = state.view === 'note' && editor.note ? editor.note : null;
  try {
    if (!note) {
      // Uden en note er der ingen note-rute at gaa igennem. Broen har en
      // fritstaaende doer, saa markoeren virker fra enhver skaerm.
      const r = await api('POST', '/api/v1/doda/tasks', { text: tekst });
      if (!stille) toast(r.message || 'Sent to doda.');
      return true;
    }
    const r = await api('POST', `/api/v1/notes/${note.id}/tasks`, { text: tekst });
    dodaState.opgaver = r.tasks || [];
    dodaState.noteId = note.id;
    tegnDodaOpgaver();
    if (!stille) toast(r.message || 'Sent to doda.');
    return true;
  } catch (ex) {
    /*
     * En fejlet forbindelse er ikke en fejlet gemning.
     *
     * `not_connected` er ikke en fejl, brugeren har lavet - det er en
     * indstilling, han ikke har sat endnu. Sig hvad han skal goere, og gaa
     * derhen (en knap, der bare ikke virker, er det vaerste svar).
     */
    if (ex && ex.code === 'not_connected') {
      toast('doda is not connected yet.', { label: 'Connect', run: () => gaaTil('settings') });
      return false;
    }
    toast(ex && ex.message ? ex.message : 'Could not reach doda.');
    return false;
  }
}

/**
 * Skriver en linje i feltet og soeger med det samme.
 *
 * Findes for at der er ÉN vej til et resultat: et klik paa et maerke skriver
 * bare den linje, brugeren selv kunne have skrevet. Ellers ville der vaere to
 * maader at filtrere paa, som kan naa hver sit svar.
 */
function soegFra(linje) {
  const el = omniEl();
  if (!el) return;
  el.value = linje;
  el.focus();
  opdaterOmni();
}

function ryd() {
  const el = omniEl();
  if (el) { el.value = ''; el.blur(); }
  omni.raekker = [];
  omni.mode = null;
  omni.fallback = false;
  // Et tomt felt er en ny soegning, og en ny soegning er i alle noter.
  omni.kunBog = null;
  omni.kunNote = null;
  saetMode(null);
  tegnLegend();
  tegnSoegeBog();
  tegnOmniChips(null);
  tegnPanel();
}

/**
 * Fokus ved opstart - UDEN listen.
 *
 * »Kan du lave saa naar man starter Sagu, saa skal den ikke vise listen fra
 * soegefeltet, da det fylder det hele?« (Andreas, 2026-09-14). Tomt felt og
 * fokus gav »senest aendrede« som en rullegardin-liste, der daekkede hele
 * forsiden - og forsiden viser i forvejen de samme noter under »Recently
 * changed«. Fokus bliver, for man aabner et arkiv for at finde noget: der
 * kan skrives med det samme, og det foerste tegn aabner listen.
 */
function fokusVedOpstart() {
  const el = omniEl();
  if (!el) return;
  /*
   * Flaget nulstilles IKKE lige efter `focus()`.
   *
   * Aabnes Sagu i en baggrundsfane, har dokumentet ikke fokus, og feltets
   * `focus`-haendelse kommer foerst, naar man skifter til fanen - og saa
   * ville listen alligevel staa der. Flaget lever derfor, til brugeren selv
   * goer noget - en tast eller et tryk HVOR SOM HELST. Ikke kun i feltet:
   * `/`, Esc og genvejene naar feltet ad andre veje, og de skal alle vise
   * listen som foer.
   */
  omni.stilleFokus = true;
  el.focus();
}

/* -------------------------------------------------------------- binding */

function bindOmni() {
  const el = omniEl();
  if (!el) return;

  el.addEventListener('input', () => { omni.valgt = 0; opdaterOmni(); });
  el.addEventListener('focus', () => {
    opfriskSoegeBog();
    if (!omni.raekker.length && !omni.stilleFokus) opdaterOmni();
  });
  /*
   * Et klik i feltet, der ALLEREDE har fokus, aabner listen.
   *
   * Opstarten giver feltet fokus uden at aabne den (`fokusVedOpstart`), og
   * saa kommer der ingen `focus`-haendelse, naar man klikker i det bagefter.
   * Uden det her ville »klik i feltet« vise listen hver gang - undtagen den
   * allerfoerste, og det er netop dén, man proever.
   */
  el.addEventListener('click', () => {
    const p = document.getElementById('omniPanel');
    if (p && p.hidden) opdaterOmni();
  });

  el.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); omni.valgt++; tegnPanel(); return; }
    if (e.key === 'ArrowUp') { e.preventDefault(); omni.valgt--; tegnPanel(); return; }
    if (e.key === 'Enter') {
      e.preventDefault();
      /*
       * ⌘/Ctrl+Enter aabner i en ny fane og lader soegningen staa. Det er
       * tastaturets udgave af ⌘-klik, og linjen under feltet lover det.
       *
       * Fanen er Sagus EGEN (F35) - i den installerede app paa Mac'en er der
       * ingen browserfaner at aabne i. Uden faner (telefon, sidevindue) er
       * det stadig browserens.
       */
      if (e.metaKey || e.ctrlKey) {
        const r = omni.raekker[omni.valgt];
        if (r && r.slags === 'note' && r.id) { aabnIBaggrunden(r.id, r.etiket); return; }
      }
      vaelgRaekke(omni.valgt);
      return;
    }
    if (e.key === 'Escape') { e.preventDefault(); ryd(); }
    /*
     * Tab skifter mellem alle noter og den aabne notes bog.
     *
     * Kun i den almindelige soegning og kun naar der er en bog - ellers er
     * Tab browserens, og fokus flytter videre som altid.
     */
    if (e.key === 'Tab' && !e.shiftKey && !omni.mode && omfangTrin().length > 1) {
      e.preventDefault();
      skiftSoegeBog();
    }
  });

  const scope = document.getElementById('omniScope');
  if (scope) {
    scope.addEventListener('click', () => { skiftSoegeBog(); el.focus(); });
    tegnSoegeBog();
  }

  const luk = document.getElementById('omniClear');
  if (luk) luk.addEventListener('click', () => { ryd(); el.focus(); });

  el.addEventListener('input', () => {
    const k = document.getElementById('omniClear');
    if (k) k.hidden = !el.value;
  });

  // Klik uden for feltet lukker panelet, men beholder teksten - man kan vaere
  // paa vej hen for at laese noget og komme tilbage.
  document.addEventListener('click', (e) => {
    const kort = document.getElementById('omniCard');
    if (!kort || kort.contains(e.target)) return;
    const p = document.getElementById('omniPanel');
    if (p) p.hidden = true;
  });
}

/*
 * Brugeren har gjort noget - saa er opstartens stille fokus forbi.
 *
 * Paa topniveau og ikke i `bindOmni()`, som koeres ved hver optegning af
 * skallen. I opfangningsfasen, saa flaget er vaek, FOER `/`-genvejen
 * nedenfor giver feltet fokus.
 */
const slutStilleFokus = () => { omni.stilleFokus = false; };
document.addEventListener('keydown', slutStilleFokus, true);
document.addEventListener('pointerdown', slutStilleFokus, true);

/*
 * `/` giver feltet fokus fra hvor som helst.
 *
 * IKKE »skriv bare« som i doda: dér er fangst appens hele formaal, mens Sagu
 * har enkeltbogstavs-genveje paa noteskaermen (F for fokus). To funktioner om
 * de samme bogstaver er den fejl, tovo F1 beskriver - en arvet tastaturregel
 * kan vaere forkert i den nye app.
 */
document.addEventListener('keydown', (e) => {
  const iFelt = (el) => el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
  if (iFelt(e.target) || iFelt(document.activeElement)) return;
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key !== '/') return;
  const el = omniEl();
  if (!el) return;
  e.preventDefault();
  el.focus();
  el.select();
});

/*
 * Hvor mange »Recent« der vises - i soegefeltet og under »Recently changed«.
 * Fem, ikke otte: listen skal kunne overskues med et blik (Andreas,
 * 2026-09-16). Ét tal, saa de to steder ikke kan komme ud af trit.
 */
const ANTAL_SENESTE = 5;

/** De senest aendrede noter - svaret paa et tomt felt. */
async function hentSeneste() {
  try {
    // Serveren sorterer FOER den klipper - at sortere de fem bagefter
    // giver bare de forkerte otte i den rigtige orden.
    const d = await api('GET', `/api/v1/notes?limit=${ANTAL_SENESTE}&sort=updated`);
    omni.seneste = d.notes;
  } catch { omni.seneste = []; }
}

/*
 * En gemt note lægges øverst i »Recent« uden en rundtur: gemningen sker
 * hvert sekund, man skriver, og listen er kun en tilgift. Titlen følger med,
 * så en omdøbt note ikke står under sit gamle navn.
 */
function flytTilSeneste(note) {
  // Listen er MINE noter, som serverens - en delt side hører ikke til dér.
  if (note.mine === false) return;
  const gammel = omni.seneste.find((n) => n.id === note.id);
  const ny = { ...(gammel || note), title: note.title, updatedAt: note.updatedAt };
  omni.seneste = [ny, ...omni.seneste.filter((n) => n.id !== note.id)].slice(0, ANTAL_SENESTE);
}

/* ---- p6_blokke.js ---- */
'use strict';
/* Sagu - Notion-foelelsen oven paa den hybride editor (F3).
 *
 * Alt herinde arbejder paa MARKDOWN-kilden. Der findes ingen anden
 * repraesentation: en kopier-knap laeser blokkens kilde, et afkrydsningsfelt
 * skriver `[ ]` om til `[x]` paa sit linjenummer, og et indsat billede bliver
 * til `![navn](sagu:<id>)`. Alt hvad editoren kan, overlever derfor en rundtur
 * gennem markdown - og hvad markdown ikke kan sige, tilbyder editoren ikke. */

/* ------------------------------------------------ kodeblokkenes knapper */

/*
 * ÉN definition af, hvad en kodeblok INDEHOLDER.
 *
 * Verdandes dyreste fejl her: en kopier-knap inde i `<pre>` og en
 * syntaksfarver, der laeser `textContent`, blev uenige - et klik paa »Copy«
 * skrev ordet *Copied* ind i koden, og naeste gem lagde det paa disken.
 * Derfor ligger knappen UDEN FOR `<pre>`, og indholdet laeses ét sted.
 */
function kodeIndhold(pre) {
  const kode = pre.querySelector('code');
  return kode ? kode.textContent : pre.textContent;
}

/**
 * Kopiknap paa `inline kode`, som paa en kodeblok.
 *
 * »Jeg vil gerne have en copi knap ved `inline code` som ved Code block«
 * (Andreas, 2026-08-25).
 *
 * ── Tre ting, den ikke maa oedelaegge ─────────────────────────────────────
 *
 * 1. **Teksten maa ikke flytte sig.** Knappen ligger `position: absolute` ved
 *    kodens hoejre kant og fylder derfor ingenting i linjen. Reserverede vi
 *    plads i stedet, ville hver eneste kodestump i hver eneste note blive
 *    bredere - en fast afgift for noget, man goer sjaeldent.
 *
 * 2. **Man skal stadig kunne klikke paa koden for at rette den.** Derfor er
 *    det en KNAP ved siden af og ikke selve `<code>`, der kopierer. Gjorde
 *    koden det, ville et afsnit, der KUN bestaar af en kodestump, ikke kunne
 *    aabnes med et klik overhovedet.
 *
 * 3. **Klikket maa ikke aabne blokken.** `stopPropagation` - samme greb som
 *    kodeblokkens knap og fluebenene.
 *
 * Paa touch findes hover ikke, og knappen vises derfor ikke. Det er ikke en
 * mangel, det er den samme vej som hidtil: et tryk aabner blokken som raa
 * markdown, og dér kan man markere. En knap, der stod fremme paa hver eneste
 * kodestump paa en telefon, ville vaere stoej i hver eneste saetning.
 */
function pyntInlineKode(host) {
  for (const kode of host.querySelectorAll('code')) {
    if (kode.closest('pre')) continue;                    // kodeblokken har sin egen
    if (kode.parentElement && kode.parentElement.classList.contains('inlinekode')) continue;

    const ramme = document.createElement('span');
    ramme.className = 'inlinekode';
    kode.parentNode.insertBefore(ramme, kode);
    ramme.appendChild(kode);

    const knap = document.createElement('button');
    knap.className = 'inlinekode-kopi';
    knap.type = 'button';
    knap.tabIndex = -1;             // ikke i tabuleringen: der kan vaere mange
    knap.title = 'Copy';
    knap.setAttribute('aria-label', `Copy ${kode.textContent}`);
    knap.innerHTML = icon('copy', 12);
    knap.addEventListener('click', async (e) => {
      e.stopPropagation();
      e.preventDefault();
      const ok = await kopier(kode.textContent);
      knap.classList.add('kopieret');
      knap.title = ok ? 'Copied' : 'Press ⌘C';
      setTimeout(() => { knap.classList.remove('kopieret'); knap.title = 'Copy'; }, 1400);
    });
    ramme.appendChild(knap);
  }
}

function pyntKodeblokke(host) {
  for (const pre of host.querySelectorAll('pre')) {
    if (pre.parentElement && pre.parentElement.classList.contains('kodeblok')) continue;
    const kode = pre.querySelector('code');
    const sprog = (kode && (kode.className.match(/language-([\w+-]+)/) || [])[1]) || '';

    const ramme = document.createElement('div');
    ramme.className = 'kodeblok';
    // Blok-attributten flyttes UD paa rammen, saa et klik paa knapraekken
    // ikke aabner blokken raat.
    if (pre.dataset.blok !== undefined) {
      ramme.dataset.blok = pre.dataset.blok;
      ramme.dataset.til = pre.dataset.til || pre.dataset.blok;
      delete pre.dataset.blok;
      delete pre.dataset.til;
    }
    pre.parentNode.insertBefore(ramme, pre);
    ramme.appendChild(pre);

    const linje = document.createElement('div');
    linje.className = 'kodeblok-top';
    linje.innerHTML = `<span class="kodeblok-sprog meta">${esc(sprog || 'text')}</span>`;
    const knap = document.createElement('button');
    knap.className = 'kodeblok-kopi';
    knap.type = 'button';
    knap.textContent = 'Copy';
    knap.addEventListener('click', async (e) => {
      e.stopPropagation();
      const ok = await kopier(kodeIndhold(pre));
      knap.textContent = ok ? 'Copied' : 'Press ⌘C';
      setTimeout(() => { knap.textContent = 'Copy'; }, 1600);
    });
    linje.appendChild(knap);
    ramme.insertBefore(linje, pre);
  }
}

/**
 * Kopierer til udklipsholderen - med en vej ud, naar det ikke kan lade sig goere.
 *
 * `navigator.clipboard` kraever et secure context, og panelet tilgaas paa
 * IP:port over http. En kopi-knap, der melder »kunne ikke kopiere« og saa
 * ikke goer mere, er en blindgyde: fallbacken MARKERER teksten, saa brugeren
 * selv kan trykke ⌘C (RUNE-ERFARINGER, tools v1).
 */
async function kopier(tekst) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(tekst);
      return true;
    }
  } catch { /* falder igennem */ }
  try {
    const felt = document.createElement('textarea');
    felt.value = tekst;
    felt.style.cssText = 'position:fixed;top:-1000px';
    document.body.appendChild(felt);
    felt.select();
    const ok = document.execCommand('copy');
    felt.remove();
    if (ok) return true;
  } catch { /* falder igennem */ }
  return false;
}

/** Markerer et element, saa brugeren kan trykke ⌘C selv. */
function markerTekst(el) {
  try {
    const r = document.createRange();
    r.selectNodeContents(el);
    const s = window.getSelection();
    s.removeAllRanges();
    s.addRange(r);
    return String(s).length > 0;
  } catch { return false; }
}

/* ------------------------------------------------------ afkrydsningsfelter */

function bindTjek(host) {
  // Tredje sted, en redigering kan begynde - se maaRette() (F11).
  if (!maaRette(editor.note)) return;
  host.querySelectorAll('[data-tjek]').forEach((el) => {
    // I dokumentet (v85) er fluebenene delegeret - se bindDokument().
    if (el.closest('#dok')) return;
    el.addEventListener('click', (e) => {
      // Tjekboksen standser sin egen haendelse, saa den naar aldrig kroppens
      // handler. Markeringen (F36) skal derfor spoerges HER - ellers kunne en
      // tjekliste ikke markeres, og et ⌘-klik ville saette et flueben i stedet.
      if (blokValgKlik(e)) return;
      e.stopPropagation();       // maa ikke ogsaa aabne blokken raat
      const linje = Number(el.dataset.tjek);
      const nu = el.getAttribute('aria-checked') === 'true';
      editor.note.body = saguMarkdown.saetTjek(editor.note.body, linje, !nu);
      // Tegn KUN raekken om, ikke hele noten: en fuld optegning ville flytte
      // rullepositionen og lukke en aaben blok.
      el.setAttribute('aria-checked', String(!nu));
      el.textContent = !nu ? '✓' : '';
      el.parentElement.classList.toggle('er-tjekket', !nu);
      markerBeskidt();
    });
  });
}

/* --------------------------------------------------------------- lightbox */

/*
 * Klik paa et billede aabner det stort (krav 7).
 *
 * Esc og swipe lukker (F3's accept). Swipe hoerer med, fordi en telefon ikke
 * har en Esc-tast - og et billede i fuld skaerm uden en synlig vej ud er en
 * blindgyde. Derfor er der ogsaa en lukkeknap.
 */
function visLightbox(src, alt) {
  const gammel = document.getElementById('lightbox');
  if (gammel) gammel.remove();

  const boks = document.createElement('div');
  boks.className = 'lightbox';
  boks.id = 'lightbox';
  boks.innerHTML = `
    <div class="lightbox-vaerktoej">
      <button class="lightbox-knap" id="lbKopi">${icon('copy', 16)}<span>Copy image</span></button>
      <a class="lightbox-knap" id="lbAaben" href="${esc(src)}" target="_blank"
         rel="noopener">${icon('out', 16)}<span>Open</span></a>
      <button class="lightbox-luk" aria-label="Close">${icon('luk', 20)}</button>
    </div>
    <img src="${esc(src)}" alt="${esc(alt || '')}">
    ${alt ? `<div class="lightbox-tekst meta saetning">${esc(alt)}</div>` : ''}`;
  document.body.appendChild(boks);

  const luk = () => {
    boks.remove();
    document.removeEventListener('keydown', paaTast);
  };
  const paaTast = (e) => { if (e.key === 'Escape') { e.preventDefault(); luk(); } };
  document.addEventListener('keydown', paaTast);

  boks.querySelector('.lightbox-luk').addEventListener('click', luk);
  const kopiKnap = boks.querySelector('#lbKopi');
  kopiKnap.addEventListener('click', (e) => { e.stopPropagation(); kopierBillede(src, kopiKnap); });
  // Et klik paa »Open« maa ikke ogsaa lukke ruden bagved.
  boks.querySelector('#lbAaben').addEventListener('click', (e) => e.stopPropagation());
  // Klik paa baggrunden lukker; klik paa selve billedet goer ikke.
  boks.addEventListener('click', (e) => { if (e.target === boks) luk(); });

  // Swipe. pointer-events virker ens paa mus, pen og finger - HTML5 drag
  // findes ikke paa touch (RUNE-ERFARINGER §4).
  let start = null;
  boks.addEventListener('pointerdown', (e) => { start = { x: e.clientX, y: e.clientY }; });
  boks.addEventListener('pointerup', (e) => {
    if (!start) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    start = null;
    if (Math.hypot(dx, dy) > 80) luk();
  });
  return boks;
}

/*
 * Billedernes maal huskes paa tvaers af en gentegning.
 *
 * ── Fejlen ────────────────────────────────────────────────────────────────
 *
 * »hvis jeg klikker add a block. saa hopper den til toppen af noten, istedet
 * for at blive der hvor jeg skal skrive« (Andreas, 2026-09-06).
 *
 * Det var ikke rulningen, der var forkert - det var HOEJDEN. Hver optegning
 * saetter `host.innerHTML`, og saa er billederne nye elementer, der ikke er
 * hentet endnu. Et `<img>` uden `width`/`height` fylder NUL, indtil filen er
 * inde, og med `loading="lazy"` bliver den, der staar under kanten, slet
 * ikke hentet. Dokumentet skrumper altsaa i samme oejeblik, det bliver
 * tegnet, og browseren klemmer rullepositionen ned i den nye, lavere
 * hoejde. Maalt paa noten med ét billede: 2011 px foer klikket, 888 px
 * bagefter - og rulningen fulgte med fra 1291 til 168. Det er »toppen«.
 *
 * ── Hvorfor det skal loeses HER og ikke med en rulning ─────────────────────
 *
 * Man kunne rulle tilbage bagefter, men saa retter man et sammenbrud, man
 * selv har lavet, og det ville flimre. Pladsen skal bare aldrig forsvinde.
 *
 * Vi har allerede set billedet én gang - saa kender vi dets maal. Dem
 * gemmer vi, og naeste gang det samme billede bliver tegnet, faar det
 * pladsen sat af paa forhaand: `width` er dets egen bredde (og
 * `max-width: 100%` klemmer den ned i en smal spalte praecis som foer),
 * `aspect-ratio` giver hoejden. Layoutet bliver dermed det samme foer og
 * efter hentningen, og der er intet at rulle tilbage til.
 *
 * Stempler ryddes, saa snart billedet ER inde: fra da af er billedets egne
 * maal sandheden, og et gemt maal, der viste sig at vaere forkert (en fil,
 * der er skiftet ud bag samme adresse), maa ikke blive staaende og trykke
 * det skaevt.
 */
const billedMaal = new Map();

/** Maalene fra et faerdighentet billede - dem husker vi. */
function gemBilledMaal(el) {
  el.style.width = '';
  el.style.aspectRatio = '';
  if (!el.naturalWidth || !el.naturalHeight) return false;
  billedMaal.set(el.src, { w: el.naturalWidth, h: el.naturalHeight });
  return true;
}

/** Pladsen sat af paa forhaand - kun for et billede, vi har set foer. */
function saetBilledMaal(el) {
  if (el.complete) return false;
  const m = billedMaal.get(el.src);
  if (!m) return false;
  el.style.width = `${m.w}px`;
  el.style.aspectRatio = `${m.w} / ${m.h}`;
  return true;
}

function bindBilleder(host) {
  host.querySelectorAll('img.note-img').forEach((el) => {
    // Maalene FOERST: sker det efter, at browseren har regnet layoutet,
    // er hoejden allerede faldet sammen, og rulningen er allerede klemt.
    saetBilledMaal(el);
    if (el.complete) gemBilledMaal(el);
    else el.addEventListener('load', () => gemBilledMaal(el), { once: true });
    el.addEventListener('click', (e) => {
      /*
       * I dokumentet (v85) MARKERER et klik billedet - saa kan det slettes,
       * kopieres og flyttes som al anden tekst, og boblen under det har
       * »View« til det store billede. Dobbeltklik aabner det ogsaa.
       */
      if (el.closest('#dok')) { e.stopPropagation(); e.preventDefault(); dokMarkerBillede(el); return; }
      // Samme grund som tjekboksen: billedet standser sin egen haendelse, saa
      // uden det her kunne en blok, der KUN er et billede, ikke markeres.
      if (blokValgKlik(e)) return;
      e.stopPropagation();
      visLightbox(el.getAttribute('src'), el.getAttribute('alt'));
    });
    el.addEventListener('dblclick', (e) => {
      if (!el.closest('#dok')) return;
      e.preventDefault();
      visLightbox(el.getAttribute('src'), el.getAttribute('alt'));
    });
  });
}

/* ------------------------------------------------------------- indsaetning */

/*
 * Hvad der sker, naar man indsaetter i en aaben blok.
 *
 * Raekkefoelgen er ikke tilfaeldig - den gaar fra mest specifikt til mindst:
 *
 *   1. **Filer** (et billede fra udklipsholderen eller et traek) -> upload.
 *   2. **En adresse over MARKERET tekst** -> `[markeringen](adressen)`.
 *      Det er den eneste maade at faa et link uden at skrive parenteser.
 *   3. **En bar adresse** -> `[pent navn](adressen)`, saa en 200 tegn lang
 *      Notion-adresse ikke fylder en hel linje.
 *   4. **HTML fra en browser** -> markdown. Browseren laegger BAADE `text/html`
 *      og `text/plain` i udklipsholderen; den rene tekst har tabt
 *      overskrifter og links, saa HTML'en er den rigtige kilde, naar den er der.
 *   5. **Ren tekst** -> ordret. Markdown er allerede vores format, saa der er
 *      intet at konvertere - det er hele pointen med at gemme markdown.
 */
/**
 * `data:`-billeder i indsat HTML bliver til RIGTIGE filer i Sagu.
 *
 * OneNote, Word og Sagus egen kopi (v89) laegger billederne IND i HTML'en som
 * `data:`-adresser. Kommer der ingen fil med ved siden af, var HTML'en det
 * eneste - og oversaetteren kasserer `data:` (det er ikke en adresse, noten
 * maa gemme), saa billedet forsvandt i tavshed (Andreas, 2026-09-25, Windows).
 *
 * Hvert billede uploades, og `<img>` faar `data-md="sagu:<id>"`, saa den
 * almindelige vej tilbage til markdown skriver henvisningen. Teksten omkring
 * bliver staaende. Et billede, der ALLEREDE er Sagus (`data-md`), roeres ikke.
 */
async function dataBillederTilSagu(html) {
  if (!/src\s*=\s*["']?data:image\//i.test(html || '')) return html;
  const doc = new DOMParser().parseFromString(html, 'text/html');
  for (const img of doc.querySelectorAll('img')) {
    const src = img.getAttribute('src') || '';
    if (/^sagu:[a-f0-9]{32}$/.test(img.getAttribute('data-md') || '')) continue;
    if (!/^data:image\//i.test(src)) continue;
    try {
      const blob = dataUrlTilBlob(src);
      if (!blob) { img.remove(); continue; }
      const endelse = (blob.type.split('/')[1] || 'png').replace('jpeg', 'jpg');
      const fil = await indsaetFil(new File([blob], `image.${endelse}`, { type: blob.type }), null);
      const m = fil && fil.markdown ? /\((sagu:[a-f0-9]{32})\)/.exec(fil.markdown) : null;
      if (m) img.setAttribute('data-md', m[1]);
      else img.remove();
    } catch { img.remove(); }
  }
  return doc.body.innerHTML;
}

/*
 * `data:` -> Blob UDEN `fetch`.
 *
 * Sagus egen CSP (`connect-src 'self'`) forbyder `fetch('data:…')` - maalt:
 * »Refused to connect because it violates the document's Content Security
 * Policy«. Afkodningen er ren streng-arbejde, saa den kan ikke blokeres.
 */
function dataUrlTilBlob(src) {
  const m = /^data:([^;,]+)?((?:;[^;,]+)*?)(;base64)?,(.*)$/is.exec(String(src || ''));
  if (!m) return null;
  const type = m[1] || 'application/octet-stream';
  try {
    if (m[3]) {
      const bin = atob(m[4].replace(/\s+/g, ''));
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
      return new Blob([bytes], { type });
    }
    return new Blob([decodeURIComponent(m[4])], { type });
  } catch { return null; }
}

/** Hvad der laa paa udklipsholderen - til konsollen, naar et indsaet driller. */
function logIndsaet(dt, hvor) {
  if (!window.console) return;
  const html = dt.getData('text/html') || '';
  console.info(`indsaet (${hvor}):`, [...(dt.types || [])].join(', '),
    `filer=${(dt.files || []).length}`, `html=${html.length}`,
    `img=${(html.match(/<img/gi) || []).length}`,
    `data:=${(html.match(/src\s*=\s*["']?data:image/gi) || []).length}`,
    `sagu=${/data-md="sagu:/.test(html)}`);
}

async function haandterIndsaet(e, felt) {
  const dt = e.clipboardData || e.dataTransfer;
  if (!dt) return false;

  logIndsaet(dt, 'markdown');
  const filer = [...(dt.files || [])];
  // Et billede kopieret FRA Sagu: HTML'en (samme billede), ikke filen (en
  // kopi). Se `kopierBilledeUdklip` og samme regel i `indsaetRent`.
  const egetBillede = /data-md="sagu:[a-f0-9]{32}"/.test(dt.getData('text/html') || '');
  if (filer.length && !egetBillede) {
    e.preventDefault();
    for (const f of filer) await indsaetFil(f, felt);
    return true;
  }

  const html = dt.getData('text/html');
  const tekst = dt.getData('text/plain');
  const markeret = felt.value.slice(felt.selectionStart, felt.selectionEnd);
  const url = saguMarkdown.sikkerUrl((tekst || '').trim());

  if (url && markeret) {
    e.preventDefault();
    indsaetITekst(felt, `[${markeret}](${url})`);
    return true;
  }
  if (url && !markeret) {
    e.preventDefault();
    /*
     * En adresse ALENE paa en linje bliver staaende bar.
     *
     * To af Sagus egne funktioner arbejdede mod hinanden: F3 goer en indsat
     * adresse til et paent link (`[navn](url)`), og F12 goer en BAR
     * GitHub-adresse paa sin egen linje til selve koden. Saa snart man
     * indsatte et GitHub-link, lavede F3 det om - og indlejringen kunne
     * aldrig ske. »Hvad goer jeg forkert?« var det rigtige spoergsmaal, og
     * svaret var: ingenting (Andreas, 2026-08-21).
     *
     * Reglen er den samme, som indlejringen selv bruger: et link INDE i en
     * saetning skal have et navn, en adresse alene paa en linje skal ikke.
     */
    const foer = felt.value.slice(0, felt.selectionStart);
    const efter = felt.value.slice(felt.selectionEnd);
    const alenePaaLinjen = !/[^\n]$/.test(foer) && !/^[^\n]/.test(efter);
    if (alenePaaLinjen && saguGithub.tolk(url)) {
      indsaetITekst(felt, url);
      return true;
    }
    indsaetITekst(felt, `[${saguMarkdown.pentNavn(url)}](${url})`);
    return true;
  }
  if (html && html.trim()) {
    // `data:`-billeder uploades foerst - ellers kasseres de (se ovenfor).
    // `preventDefault` FOER det foerste `await`: bagefter er det for sent.
    if (/src\s*=\s*["']?data:image\//i.test(html)) {
      e.preventDefault();
      const md = htmlTilMarkdown(await dataBillederTilSagu(html));
      if (md && md.trim()) indsaetITekst(felt, md);
      return true;
    }
    const md = htmlTilMarkdown(html);
    // Kun hvis omsaetningen faktisk gav noget MERE end den rene tekst -
    // ellers er den rene tekst det aerligste valg.
    if (md && md.trim() && md.trim() !== (tekst || '').trim()) {
      e.preventDefault();
      indsaetITekst(felt, md);
      return true;
    }
  }
  return false;      // lad browseren indsaette den rene tekst
}

function indsaetITekst(felt, tekst) {
  const a = felt.selectionStart;
  const b = felt.selectionEnd;
  felt.value = felt.value.slice(0, a) + tekst + felt.value.slice(b);
  const pos = a + tekst.length;
  felt.setSelectionRange(pos, pos);
  felt.dispatchEvent(new Event('input', { bubbles: true }));
}

/**
 * HTML fra en browser -> markdown.
 *
 * Bevidst lille: den daekker de blokke, editoren selv kan (samme regel som
 * Verdandes spec - hvad markdown ikke kan sige, maa der ikke findes en vej
 * til). Alt andet bliver til den tekst, det indeholdt.
 *
 * Der parses med `DOMParser` i et INERT dokument: scripts koerer ikke, og
 * billeder hentes ikke. Vi laeser kun struktur og tekst, og resultatet er
 * markdown - som derefter gaar gennem vores egen renderer med hvidliste.
 */
function htmlTilMarkdown(html) {
  let dok;
  try { dok = new DOMParser().parseFromString(html, 'text/html'); } catch { return ''; }
  if (!dok || !dok.body) return '';

  const inline = (el) => {
    let ud = '';
    for (const n of el.childNodes) {
      if (n.nodeType === 3) { ud += n.nodeValue.replace(/\s+/g, ' '); continue; }
      if (n.nodeType !== 1) continue;
      const t = n.tagName.toLowerCase();
      const indre = inline(n);
      if (t === 'strong' || t === 'b') ud += indre.trim() ? `**${indre.trim()}**` : '';
      else if (t === 'em' || t === 'i') ud += indre.trim() ? `*${indre.trim()}*` : '';
      else if (t === 'del' || t === 's' || t === 'strike') ud += indre.trim() ? `~~${indre.trim()}~~` : '';
      else if (t === 'code') ud += indre.trim() ? `\`${indre.trim()}\`` : '';
      else if (t === 'br') ud += '\n';
      else if (t === 'a') {
        const href = saguMarkdown.sikkerUrl(n.getAttribute('href') || '');
        ud += href ? `[${indre.trim() || saguMarkdown.pentNavn(href)}](${href})` : indre;
      } else if (t === 'img') {
        // Et billede fra Sagu selv baerer sin egen adresse (`sagu:<id>`) - den,
        // ikke den oversatte api-adresse, der kun virker bag login.
        const eget = /^sagu:[a-f0-9]{32}$/.test(n.getAttribute('data-md') || '') ? n.getAttribute('data-md') : '';
        const src = eget || saguMarkdown.sikkerUrl(n.getAttribute('src') || '');
        if (src) ud += `![${(n.getAttribute('alt') || '').replace(/[[\]]/g, '')}](${src})`;
      } else ud += indre;
    }
    return ud;
  };

  const blokke = [];
  const gaa = (el, dybde) => {
    for (const n of el.children) {
      const t = n.tagName.toLowerCase();
      if (/^h[1-6]$/.test(t)) { blokke.push(`${'#'.repeat(Number(t[1]))} ${inline(n).trim()}`); continue; }
      if (t === 'pre') {
        const sprog = (n.querySelector('code')?.className.match(/language-([\w+-]+)/) || [])[1] || '';
        blokke.push(`\`\`\`${sprog}\n${n.textContent.replace(/\n+$/, '')}\n\`\`\``);
        continue;
      }
      if (t === 'blockquote') { blokke.push(inline(n).trim().split('\n').map((l) => `> ${l}`).join('\n')); continue; }
      if (t === 'ul' || t === 'ol') {
        const punkter = [];
        let nr = 1;
        for (const li of n.children) {
          if (li.tagName.toLowerCase() !== 'li') continue;
          const maerke = t === 'ol' ? `${nr}. ` : '- ';
          nr++;
          punkter.push('  '.repeat(dybde) + maerke + inline(li).trim());
          const under = li.querySelector(':scope > ul, :scope > ol');
          if (under) { gaa(li, dybde + 1); }
        }
        if (punkter.length) blokke.push(punkter.join('\n'));
        continue;
      }
      if (t === 'table') {
        const raekker = [...n.querySelectorAll('tr')].map((tr) =>
          [...tr.children].map((c) => inline(c).trim().replace(/\|/g, '\\|')));
        if (raekker.length) {
          const bredde = Math.max(...raekker.map((r) => r.length));
          const linjer = [`| ${raekker[0].join(' | ')} |`, `|${' --- |'.repeat(bredde)}`];
          for (const r of raekker.slice(1)) linjer.push(`| ${r.join(' | ')} |`);
          blokke.push(linjer.join('\n'));
        }
        continue;
      }
      if (t === 'hr') { blokke.push('---'); continue; }
      if (['div', 'section', 'article', 'main', 'body'].includes(t)) { gaa(n, dybde); continue; }
      // Et <img> ALENE paa oeverste niveau (OneNote, Word, Sagus egen kopi):
      // `inline` laeser et elements BOERN, og et billede har ingen - saa det
      // blev til ingenting. Det gives som sit eget barn.
      const tekst = (t === 'img' ? inline({ childNodes: [n] }) : inline(n)).trim();
      if (tekst) blokke.push(tekst);
    }
  };
  gaa(dok.body, 0);
  return blokke.filter(Boolean).join('\n\n');
}

/* ---------------------------------------------------------- billed-upload */

/**
 * Skalerer og uploader et billede.
 *
 * **Skaleringen sker i BROWSEREN** - Node kan ikke skalere uden pakker
 * (RUNE-ERFARINGER §6c). Og PNG bliver PNG: en JPEG-fallback goer transparens
 * SORT, saa output-typen vaelges efter input-typen.
 */
/**
 * Markdownen for en vedhaeftning.
 *
 * Et BILLEDE vises (`![...]`), alt andet linkes (`[...]`). Valget stod tre
 * steder - i uploaden, i »tilfoej filer« og paa »Insert« i vedhaeftnings-
 * listen - og skulle vaere det samme alle tre. Nu er det ét sted (F32).
 *
 * `alt` er navnet paa den fil, man valgte; `fil.name` er det, serveren har
 * gemt. De er som regel ens, men ikke altid, og alt-teksten hoerer til det,
 * brugeren genkender.
 */
function filMarkdown(fil, alt) {
  const navn = String(alt || fil.name || 'image').replace(/[[\]]/g, '');
  return fil.inline ? `![${navn}](sagu:${fil.id})` : `[${fil.name}](sagu:${fil.id})`;
}

async function indsaetFil(fil, felt, noteId) {
  const erBillede = /^image\/(png|jpeg|gif|webp|avif)$/.test(fil.type);
  try {
    let krop = fil;
    let type = fil.type || 'application/octet-stream';
    let maal = { w: 0, h: 0 };
    if (erBillede && fil.type !== 'image/gif') {
      const skaleret = await skalerBillede(fil);
      if (skaleret) { krop = skaleret.blob; type = skaleret.type; maal = skaleret; }
    }
    const q = new URLSearchParams({ name: fil.name || 'image.png' });
    // `noteId` naar filen skal paa en note, der ikke er den aabne - en ny
    // note lavet af et traek (filSomNote).
    if (noteId) q.set('note', noteId);
    else if (editor.note) q.set('note', editor.note.id);
    if (maal.w) { q.set('w', maal.w); q.set('h', maal.h); }

    const res = await fetch(`/api/v1/files?${q}`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'X-Sagu-Upload': '1', 'Content-Type': type },
      body: krop,
    });
    const d = await res.json();
    if (!res.ok) throw new Error(d.message || 'Upload failed');

    // `sagu:<id>` frem for en absolut adresse: noten skal kunne flyttes med
    // til et andet domaene (wikien, en eksport) uden at billederne doer.
    const md = filMarkdown(d.file, fil.name);
    if (felt) indsaetITekst(felt, md);
    /*
     * Markdownen foelger med tilbage.
     *
     * Den rige blok (F30) kan ikke bruge `indsaetITekst`, som skriver i et
     * `<textarea>`s `value` - men den skal indsaette PRAECIS den samme
     * markdown. At bygge den ét sted mere ville betyde, at valget mellem
     * `![...]` og `[...]` kunne komme til at staa to steder og drive fra
     * hinanden.
     */
    d.file.markdown = md;
    return d.file;
  } catch (ex) {
    toast(ex.message);
    return null;
  }
}

/** Skalerer til hoejst 1600 px paa den laengste led. Returnerer null hvis unoedvendigt. */
function skalerBillede(fil) {
  const MAX = 1600;
  return new Promise((ok) => {
    const url = URL.createObjectURL(fil);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const skala = Math.min(1, MAX / Math.max(img.width, img.height));
      // Et lille billede skal IKKE gennem canvas: en rundtur ville
      // rekomprimere det uden gevinst.
      if (skala === 1 && fil.size < 900 * 1024) { ok(null); return; }
      const w = Math.round(img.width * skala);
      const h = Math.round(img.height * skala);
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      c.getContext('2d').drawImage(img, 0, 0, w, h);
      // PNG bliver PNG. En JPEG-fallback goer transparens sort (§4).
      const type = fil.type === 'image/png' ? 'image/png' : 'image/jpeg';
      c.toBlob((blob) => ok(blob ? { blob, type, w, h } : null), type,
        type === 'image/jpeg' ? 0.86 : undefined);
    };
    img.onerror = () => { URL.revokeObjectURL(url); ok(null); };
    img.src = url;
  });
}

/* ------------------------------------------------- [[ ]]-autoudfyldning */

const wiki = { host: null, valgt: 0, traef: [], felt: null, start: -1 };

/** Staar markoeren inde i et uafsluttet `[[`? */
function wikiVedCaret(felt) {
  const foer = felt.value.slice(0, felt.selectionStart);
  const i = foer.lastIndexOf('[[');
  if (i < 0) return null;
  // Er der lukket efter, er vi ikke inde i den laengere.
  if (foer.slice(i).includes(']]')) return null;
  const delvist = foer.slice(i + 2);
  if (delvist.includes('\n')) return null;
  return { start: i, delvist };
}

function opdaterWikiForslag(felt) {
  const t = wikiVedCaret(felt);
  lukWikiForslag();
  if (!t) return;
  const q = t.delvist.toLowerCase();
  // Det, der BEGYNDER med det skrevne, foerst. Til FULDFOERELSE er
  // »indeholder« en faelde, fordi man skriver forfra (doda v30).
  wiki.traef = (state.tree || [])
    .filter((n) => !q || (n.title || '').toLowerCase().includes(q))
    .sort((a, b) => {
      const aa = (a.title || '').toLowerCase().startsWith(q) ? 0 : 1;
      const bb = (b.title || '').toLowerCase().startsWith(q) ? 0 : 1;
      return aa - bb || (a.title || '').localeCompare(b.title || '');
    })
    .slice(0, 6);
  if (!wiki.traef.length) return;

  wiki.felt = felt;
  wiki.start = t.start;
  wiki.valgt = 0;
  const host = document.createElement('div');
  host.className = 'wikiforslag';
  host.id = 'wikiforslag';
  tegnWikiForslag(host);
  felt.parentNode.insertBefore(host, felt.nextSibling);
  wiki.host = host;
}

function tegnWikiForslag(host) {
  (host || wiki.host).innerHTML = wiki.traef.map((n, i) => `
    <button class="wikiforslag-row${i === wiki.valgt ? ' on' : ''}" data-wiki="${i}">
      ${esc(n.title || 'Untitled')}</button>`).join('');
  (host || wiki.host).querySelectorAll('[data-wiki]').forEach((el) => {
    el.addEventListener('mousedown', (e) => e.preventDefault());
    el.addEventListener('click', () => vaelgWiki(Number(el.dataset.wiki)));
  });
}

function vaelgWiki(i) {
  const n = wiki.traef[i];
  const felt = wiki.felt;
  if (!n || !felt) return;
  const ind = `[[${n.title}]]`;
  felt.value = felt.value.slice(0, wiki.start) + ind + felt.value.slice(felt.selectionStart);
  const pos = wiki.start + ind.length;
  felt.setSelectionRange(pos, pos);
  lukWikiForslag();
  felt.dispatchEvent(new Event('input', { bubbles: true }));
  felt.focus();
}

function lukWikiForslag() {
  if (wiki.host) { wiki.host.remove(); wiki.host = null; }
  wiki.traef = [];
}

function wikiTast(e) {
  if (!wiki.host || !wiki.traef.length) return false;
  if (e.key === 'ArrowDown') { e.preventDefault(); wiki.valgt = (wiki.valgt + 1) % wiki.traef.length; tegnWikiForslag(); return true; }
  if (e.key === 'ArrowUp') { e.preventDefault(); wiki.valgt = (wiki.valgt - 1 + wiki.traef.length) % wiki.traef.length; tegnWikiForslag(); return true; }
  if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); vaelgWiki(wiki.valgt); return true; }
  if (e.key === 'Escape') { e.preventDefault(); lukWikiForslag(); return true; }
  return false;
}

/* ------------------------------------------------------------ skabeloner */

/*
 * Skabelonerne er ren markdown. Det er hele pointen: de kan rettes af
 * brugeren bagefter, de overlever en eksport, og de kraever ingen kode.
 */
const SKABELONER = [
  {
    id: 'meeting',
    navn: 'Meeting notes',
    titel: () => `Meeting ${new Date().toISOString().slice(0, 10)}`,
    krop: () => ['## Present', '', '- ', '', '## Agenda', '', '1. ', '',
      '## Decisions', '', '- ', '', '## Actions', '', '- [ ] ', ''].join('\n'),
  },
  {
    id: 'weekly',
    navn: 'Weekly log',
    titel: () => {
      const d = new Date();
      const start = new Date(d.getFullYear(), 0, 1);
      const uge = Math.ceil(((d - start) / 86400000 + start.getDay() + 1) / 7);
      return `Week ${uge}, ${d.getFullYear()}`;
    },
    krop: () => ['## Done', '', '- ', '', '## In progress', '', '- ', '',
      '## Next week', '', '- [ ] ', '', '## Notes', '', ''].join('\n'),
  },
  {
    id: 'project',
    navn: 'Project note',
    titel: () => 'New project',
    krop: () => ['> [!NOTE]', '> One sentence on what "done" looks like.', '',
      '## Background', '', '', '## Open questions', '', '- ', '',
      '## Decisions', '', '| Date | Decision | Why |', '|---|---|---|', '|  |  |  |', '',
      '## Tasks', '', '- [ ] ', ''].join('\n'),
  },
];

async function opretFraSkabelon(id) {
  const s = SKABELONER.find((x) => x.id === id);
  if (!s) return;
  await opretOgAaben({ title: s.titel(), body: s.krop() });
}

/* --------------------------------------------------------- emoji-ikoner */

/*
 * Et lille, fast udvalg frem for en fuld emoji-vaelger.
 *
 * En rigtig vaelger er en liste paa tusindvis af tegn med soegning paa flere
 * sprog - og et ikon paa en note skal vaelges paa to sekunder. Feltet tager
 * desuden hvad som helst, saa den, der vil have et andet, kan indsaette det.
 */
const IKONER = ['📄', '📓', '🔧', '🖥', '🌐', '🔐', '📊', '📌', '💡', '⚠️', '✅', '🗂',
  '📅', '☕', '🌱', '🚀', '🐛', '📞', '💬', '🏠', '🔍', '⭐', '🧪', '📦'];

function visIkonVaelger(anker, nuvaerende, gem) {
  const gammel = document.getElementById('ikonvaelger');
  if (gammel) { gammel.remove(); return; }
  const host = document.createElement('div');
  host.className = 'usermenu ikonvaelger';
  host.id = 'ikonvaelger';
  host.innerHTML = `
    <div class="ikongrid">${IKONER.map((e) => `
      <button class="ikonknap${e === nuvaerende ? ' on' : ''}" data-ikon="${esc(e)}">${e}</button>`).join('')}</div>
    <div class="btnrow" style="margin-top:8px">
      <input class="input" id="ikonFrit" maxlength="4" placeholder="or paste one"
        value="${esc(nuvaerende || '')}" style="max-width:110px">
      <button class="btn ghost" data-ikon="">None</button>
    </div>`;
  (anker.parentElement || document.body).appendChild(host);

  const vaelg = async (e) => { host.remove(); await gem(e); };
  host.querySelectorAll('[data-ikon]').forEach((el) => {
    el.addEventListener('click', () => vaelg(el.dataset.ikon));
  });
  const frit = host.querySelector('#ikonFrit');
  frit.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); vaelg(frit.value.trim()); }
  });
  setTimeout(() => {
    document.addEventListener('click', function udenfor(e) {
      if (host.isConnected && !host.contains(e.target) && !anker.contains(e.target)) {
        host.remove();
        document.removeEventListener('click', udenfor);
      }
    });
  }, 0);
}

/* ------------------------------------------------- »vis som markdown« */

/**
 * Hele noten som markdown - ÉT sted.
 *
 * Markdown ER det, der ligger i databasen (DESIGN.md §2), saa der er intet at
 * konvertere og derfor heller intet at tabe. Titlen kommer med som en
 * overskrift, hvis teksten ikke selv har en: en note indsat i en mail uden
 * sit navn er svaer at forstaa.
 *
 * Baade kopiér-knappen og »Show as markdown« bruger den, saa de to ikke kan
 * give hver sit svar paa »hvad ER noten«.
 */
function noteSomMarkdown(n) {
  const krop = String((n && n.body) || '');
  if (/^#\s+/.test(krop.trimStart())) return krop;
  return `# ${(n && n.title) || 'Untitled'}\n\n${krop}`;
}

function visMarkdownPanel() {
  const n = editor.note;
  if (!n) return;
  const md = noteSomMarkdown(n);
  const gammel = document.getElementById('mdpanel');
  if (gammel) { gammel.remove(); return; }

  const host = document.createElement('div');
  host.className = 'modal';
  host.id = 'mdpanel';
  host.innerHTML = `
    <div class="modal-kort">
      <div class="modal-top">
        <h2>${esc(n.title || 'Untitled')} — as markdown</h2>
        <button class="iconbtn" id="mdLuk" aria-label="Close">${icon('luk', 16)}</button>
      </div>
      <pre class="mdkilde" id="mdKilde">${esc(md)}</pre>
      <div class="modal-fod btnrow">
        <span class="meta saetning" id="mdSvar">${md.length.toLocaleString('en-GB')} characters</span>
        <span style="flex:1"></span>
        <button class="btn" id="mdMarker">Select all</button>
        ${saguMarkdown.billederIMarkdown(md).length
    ? `<button class="btn" id="mdKopiBilleder">Copy with images</button>` : ''}
        <button class="btn primary" id="mdKopi">Copy</button>
      </div>
    </div>`;
  document.body.appendChild(host);

  const luk = () => { host.remove(); document.removeEventListener('keydown', paaTast); };
  const paaTast = (e) => { if (e.key === 'Escape') { e.preventDefault(); luk(); } };
  document.addEventListener('keydown', paaTast);
  host.querySelector('#mdLuk').addEventListener('click', luk);
  host.addEventListener('click', (e) => { if (e.target === host) luk(); });

  const kilde = host.querySelector('#mdKilde');
  const svar = host.querySelector('#mdSvar');
  host.querySelector('#mdMarker').addEventListener('click', () => {
    svar.textContent = markerTekst(kilde) ? 'Selected — press ⌘C' : 'Could not select';
  });
  host.querySelector('#mdKopi').addEventListener('click', async () => {
    if (await kopier(md)) { svar.textContent = 'Copied.'; return; }
    // Ingen blindgyde: markér, saa brugeren selv kan trykke ⌘C.
    svar.textContent = markerTekst(kilde) ? 'Selected — press ⌘C' : 'Could not copy.';
  });

  const medBilleder = host.querySelector('#mdKopiBilleder');
  if (medBilleder) {
    medBilleder.addEventListener('click', async () => {
      if (!navigator.clipboard || !window.ClipboardItem) {
        svar.textContent = 'This browser cannot carry images on the clipboard.';
        return;
      }
      medBilleder.disabled = true;
      svar.textContent = 'Fetching the images…';
      try {
        const r = await medIndlejredeBilleder(md);
        /*
         * Samme vej som menuens knap. Her er `text/plain` den SELVBAERENDE
         * markdown med billeddata i - man staar og ser paa markdown'en og kan
         * have brug for netop den. Menuens knap goer det modsat.
         */
        if (!skrivToFlavours(r.markdown, r.html)) throw new Error('afvist');
        /*
         * Beskeden siger hvad man FIK, ikke bare at det lykkedes.
         *
         * Blev et billede sprunget over for loftets skyld, skal man vide det
         * nu - ikke opdage det i det dokument, man har indsat i.
         */
        const med = r.ialt - r.sprunget;
        svar.textContent = r.sprunget
          ? `Copied with ${med} of ${r.ialt} images — the rest were too large to carry. `
            + 'Open a large one in the note and use Copy image to move it on its own.'
          : `Copied with ${med} image${med === 1 ? '' : 's'}.`;
      } catch (ex) {
        svar.textContent = udklipsFejl(ex);
      }
      medBilleder.disabled = false;
    });
  }
}

/* ==================================================== vedhaeftninger (F4) == */

/** Menneskeligt filnavn-format. En byte-vaerdi er ikke et svar til nogen. */
function visStoerrelse(b) {
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${Math.round(b / 1024)} KB`;
  if (b < 1024 * 1024 * 1024) return `${(b / 1024 / 1024).toFixed(1)} MB`;
  return `${(b / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

/**
 * Ruden med notens filer.
 *
 * Den viser KUN det, `hentNote` sendte med. Listerne baerer bevidst kun et
 * antal, saa den her kan ikke bygges af listeobjektet - det er praecis den
 * fejl, dodas F7 beskriver (RUNE-ERFARINGER).
 */
/**
 * Hvor laenge en forladt vedhaeftning har igen.
 *
 * Beskeden skal sige, hvad der SKER - ikke hvornaar den blev forladt. »forladt
 * i gaar« er en oplysning, man skal regne paa; »removed in 5 hours« er en, man
 * kan handle paa.
 */
function restTid(siden) {
  const tilbage = (Number(siden) + 24 * 3600) - Math.floor(Date.now() / 1000);
  if (tilbage <= 0) return 'removed shortly';
  const timer = Math.round(tilbage / 3600);
  if (timer >= 2) return `removed in ${timer} hours`;
  const min = Math.max(1, Math.round(tilbage / 60));
  return `removed in ${min} minute${min === 1 ? '' : 's'}`;
}

function filerHtml(n) {
  const filer = n.files || [];
  if (!filer.length) return '';
  return `<div class="filer">
      <details class="bilagfold"${bilagAabent(BILAG_FILER) ? ' open' : ''}>
        <summary><span class="bilag-navn">Attachments</span>
          <span class="group-count">${filer.length}</span></summary>
      ${filer.map((f) => `
        <div class="fil${f.orphan_since ? ' fil-forladt' : ''}">
          <span class="fil-ikon">${f.inline ? '🖼' : '📎'}</span>
          <a class="fil-navn" href="${esc(f.url)}"
             ${f.inline ? '' : 'download'} title="${esc(f.name)}">${esc(f.name)}</a>
          ${f.orphan_since ? `<span class="fil-forladt-maerke"
            title="The note no longer links to this file. Press Insert to keep it."
            >not in the note — ${esc(restTid(f.orphan_since))}</span>` : ''}
          <span class="fil-stoerrelse meta">${esc(visStoerrelse(f.size))}</span>
          <button class="btn ghost fil-ind" data-filind="${esc(f.id)}"
            title="${f.orphan_since ? 'Put it back in the note and keep it'
    : 'Insert a link to this file in the note'}">Insert</button>
          <a class="btn ghost fil-hent" href="${esc(f.url)}" download
            title="Save ${esc(f.name)} to this computer">Download</a>
          <button class="btn ghost danger" data-filslet="${esc(f.id)}">Remove</button>
        </div>`).join('')}
      </details>
    </div>`;
}

function bindFiler() {
  bindBilagsfold(document.querySelector('.filer'), BILAG_FILER);

  document.querySelectorAll('[data-filslet]').forEach((el) => {
    el.addEventListener('click', async () => {
      const n = editor.note;
      const f = (n.files || []).find((x) => x.id === el.dataset.filslet);
      try {
        await api('DELETE', `/api/v1/files/${el.dataset.filslet}`);
        n.files = (n.files || []).filter((x) => x.id !== el.dataset.filslet);
        // Teksten roeres IKKE. En henvisning til en fjernet fil er en
        // kendsgerning om noten - og at redigere brugerens tekst bag hans ryg
        // er vaerre end et doedt link, han selv kan se og fjerne.
        const stadigNaevnt = n.body.includes(`sagu:${el.dataset.filslet}`);
        toast(stadigNaevnt
          ? `Removed "${f ? f.name : 'the file'}" — the note still links to it.`
          : 'Removed.');
        tegnSide();
      } catch (ex) { toast(ex.message); }
    });
  });

  document.querySelectorAll('[data-filind]').forEach((el) => {
    el.addEventListener('click', async () => {
      const n = editor.note;
      const f = (n.files || []).find((x) => x.id === el.dataset.filind);
      if (!f) return;
      const forladt = !!f.orphan_since;
      const md = filMarkdown(f);
      // Laeg den sidst i noten - dér, hvor man kan se den lande.
      n.body = `${n.body.replace(/\s*$/, '')}\n\n${md}\n`;
      markerBeskidt();
      tegnKrop();
      toast(forladt ? 'Back in the note — it stays.' : 'Inserted at the end of the note.');

      /*
       * Gem NU og hent filerne igen.
       *
       * Uden det bliver »not in the note«-maerket staaende, til man aabner
       * noten forfra: serveren rydder stemplet ved gemningen, men fladen
       * spoerger den aldrig igen. Maalt - serveren sagde `orphan=null`, mens
       * skaermen stadig sagde, at filen forsvandt om et doegn.
       *
       * Det er ikke en skoenhedsfejl. Maerket er det eneste svar paa »virkede
       * det?«, og et maerke, der bliver haengende, siger nej.
       */
      if (!forladt) return;
      try {
        await gemNu();
        const d = await api('GET', `/api/v1/notes/${n.id}`);
        editor.note.files = d.note.files;
        tegnSide();
      } catch { /* maerket forsvinder saa foerst ved naeste aabning */ }
    });
  });
}

/* ------------------------------------------------------------ drop-zone */

/*
 * Traek en fil ind hvor som helst paa noten.
 *
 * Inde i en aaben blok haandteres traekket af feltet selv (F3), saa markoeren
 * bestemmer hvor linket lander. Her udenfor er der ingen markoer - filen
 * laegges sidst i noten, hvor man kan SE den lande.
 */
function bindDropZone(host) {
  if (!host || host.dataset.dropbundet) return;
  host.dataset.dropbundet = '1';
  let dybde = 0;

  // Importen og indstillingerne har deres egne felter - dér ingen ramme.
  const egenSide = () => state.view === 'import' || state.view === 'settings';
  host.addEventListener('dragenter', (e) => {
    if (!e.dataTransfer || ![...e.dataTransfer.types].includes('Files')) return;
    if (egenSide()) return;
    e.preventDefault();
    dybde++;
    document.body.classList.add('traekker-fil');
  });
  host.addEventListener('dragover', (e) => {
    if (!e.dataTransfer || ![...e.dataTransfer.types].includes('Files')) return;
    e.preventDefault();
  });
  host.addEventListener('dragleave', () => {
    // Taeller op og ned: `dragleave` fyrer ogsaa, naar markoeren gaar fra et
    // barn til et andet, og uden taelleren ville rammen blinke.
    dybde = Math.max(0, dybde - 1);
    if (!dybde) document.body.classList.remove('traekker-fil');
  });
  host.addEventListener('drop', async (e) => {
    if (!e.dataTransfer || !e.dataTransfer.files.length) return;
    // Et felt inde paa siden har allerede taget det (importens zone, en
    // aaben blok) - saa er traekket deres, ikke vores.
    if (e.defaultPrevented) return;
    e.preventDefault();
    dybde = 0;
    document.body.classList.remove('traekker-fil');
    const filer = [...e.dataTransfer.files];
    /*
     * Ingen aaben note = en NY note pr. fil (Andreas, 2026-11-23).
     *
     * Paa en aaben note betyder et traek stadig »laeg den her ind« - det er
     * dér, man kan se, hvor den lander. Alle andre steder var traekket et
     * slag i luften, og nu bliver det en note.
     */
    if (state.view !== 'note' || !editor.note) {
      if (egenSide()) return;
      await filerSomNoter(filer, null);
      return;
    }
    // Er en blok aaben, hoerer traekket til den - feltet har sin egen handler.
    if (document.getElementById('blokFelt')) return;
    await tilfoejFiler(filer);
  });
}

/*
 * Sidemenuen: en fil trukket ind dér bliver ALTID en ny note - ogsaa naar en
 * note staar aaben, for menuen er listen over noter, ikke en note.
 *
 * Slippes den paa en notesbog (eller en side i den), lander noten i bogen.
 * Ellers blandt de loese.
 */
function bindTraeFilDrop(host) {
  if (!host || host.dataset.fildropbundet) return;
  host.dataset.fildropbundet = '1';
  const erFil = (e) => e.dataTransfer && [...e.dataTransfer.types].includes('Files');
  const ryd = () => host.querySelectorAll('.tree-row.drop-i').forEach((el) => el.classList.remove('drop-i'));
  const bogUnder = (el) => {
    const bog = el && el.closest && el.closest('.tree-row.book[data-bograekke]');
    if (bog) return { id: bog.dataset.bograekke, raekke: bog };
    const side = el && el.closest && el.closest('[data-raekke]');
    const n = side && traeNote(side.dataset.raekke);
    if (!n || !n.notebookId) return null;
    return { id: n.notebookId, raekke: host.querySelector(`.tree-row.book[data-bograekke="${n.notebookId}"]`) };
  };
  host.addEventListener('dragover', (e) => {
    if (!erFil(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    ryd();
    const bog = bogUnder(e.target);
    if (bog && bog.raekke) bog.raekke.classList.add('drop-i');
  });
  host.addEventListener('dragleave', (e) => {
    if (!host.contains(e.relatedTarget)) ryd();
  });
  host.addEventListener('drop', async (e) => {
    if (!erFil(e) || !e.dataTransfer.files.length) return;
    e.preventDefault();
    ryd();
    const bog = bogUnder(e.target);
    await filerSomNoter([...e.dataTransfer.files], bog ? bog.id : null);
  });
}

/*
 * Hvilke filer er TEKST, der skal ind i noten - og ikke haenge paa den.
 *
 * Endelsen afgoer det, ikke kun MIME-typen: Windows giver en .md-fil en tom
 * type, og en .txt fra et andet program kan hedde hvad som helst.
 */
const TEKSTFIL = /\.(txt|text|md|markdown)$/i;
// Stoerre end det er en log, ikke en note - den haenges paa som fil.
const TEKSTFIL_MAX = 2 * 1024 * 1024;

function erTekstfil(f) {
  if (f.size > TEKSTFIL_MAX) return false;
  return TEKSTFIL.test(f.name || '') || f.type === 'text/plain' || f.type === 'text/markdown';
}

/*
 * Laeser teksten - og gaetter tegnsaettet, for en .txt fra Windows er ofte
 * hverken UTF-8 eller ens.
 *
 * BOM'en afgoer UTF-16. Ellers proeves UTF-8 STRENGT, og fejler det, er det
 * Windows-1252 (Notepads gamle »ANSI«) - saa æøå ikke bliver til �.
 */
async function laesTekstfil(f) {
  const b = new Uint8Array(await f.arrayBuffer());
  let tekst;
  if (b[0] === 0xFF && b[1] === 0xFE) tekst = new TextDecoder('utf-16le').decode(b);
  else if (b[0] === 0xFE && b[1] === 0xFF) tekst = new TextDecoder('utf-16be').decode(b);
  else {
    try { tekst = new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { tekst = new TextDecoder('windows-1252').decode(b); }
  }
  return tekst.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
}

/** Navnet uden endelse - »rapport.pdf« bliver til noten »rapport«. */
function filTitel(f) {
  const navn = String(f.name || '').trim();
  return navn.replace(/\.[^./\\]{1,10}$/, '').trim() || navn || 'Untitled';
}

/*
 * Én ny note pr. fil.
 *
 * Tekst (.txt, .md) bliver noten; alt andet - billeder, PDF'er, resten -
 * haenges paa en note med filens navn, praecis som et traek ind paa en aaben
 * note ville have gjort.
 *
 * Noten oprettes FOERST og filen sendes bagefter med dens id, saa
 * vedhaeftningen aldrig staar uden ejer et oejeblik.
 */
async function filerSomNoter(filer, notebookId) {
  let sidste = null;
  let lavet = 0;
  for (const f of filer.slice(0, 20)) {
    try {
      const title = filTitel(f);
      const tekst = erTekstfil(f) ? await laesTekstfil(f) : null;
      const felter = { title, body: tekst || '' };
      if (notebookId) felter.notebookId = notebookId;
      const d = await api('POST', '/api/v1/notes', felter);
      if (tekst === null) {
        const fil = await indsaetFil(f, null, d.note.id);
        if (!fil || !fil.markdown) {
          // Filen kom ikke op (indsaetFil har sagt hvorfor) - en tom note med
          // dens navn er bare stoej i traeet.
          try { await api('DELETE', `/api/v1/notes/${d.note.id}`); } catch { /* saa staar den der */ }
          continue;
        }
        await api('PATCH', `/api/v1/notes/${d.note.id}`, { title, body: `${fil.markdown}\n` });
      }
      sidste = d.note.id;
      lavet++;
    } catch (ex) { toast(ex.message); }
  }
  if (!lavet) return;
  await hentTrae();
  tegnTrae();
  // Én fil: aabn den, saa man ser den lande. Flere: bliv hvor man er.
  if (lavet === 1) { await aabnNote(sidste); toast('Note created.'); return; }
  if (state.view === 'notes') tegnSide();
  toast(`Created ${lavet} notes.`);
}

/** Uploader og laegger markdown'en sidst i noten. */
async function tilfoejFiler(filer) {
  const n = editor.note;
  if (!n) return;
  let lagt = 0;
  for (const f of filer.slice(0, 20)) {
    const uploadet = await indsaetFil(f, null);
    if (!uploadet || !uploadet.markdown) continue;
    // Markdownen kommer FRA `indsaetFil`. Den blev bygget her ogsaa, og saa
    // stod valget mellem `![...]` og `[...]` to steder (F32).
    n.body = `${n.body.replace(/\s*$/, '')}\n\n${uploadet.markdown}\n`;
    lagt++;
  }
  if (!lagt) return;
  markerBeskidt();
  await gemNu();
  // Hent noten igen: filernes metadata kommer KUN med paa den enkelte note,
  // saa ruden kan ikke tegnes af det, vi allerede har.
  try {
    const d = await api('GET', `/api/v1/notes/${n.id}`);
    editor.note.files = d.note.files;
  } catch { /* ruden staar bare tom indtil naeste aabning */ }
  tegnSide();
  toast(lagt === 1 ? 'Attached.' : `Attached ${lagt} files.`);
}

/** Knappen: en skjult filvaelger, saa man ikke SKAL kunne traekke. */
function vaelgFiler() {
  const felt = document.createElement('input');
  felt.type = 'file';
  felt.multiple = true;
  felt.style.display = 'none';
  document.body.appendChild(felt);
  felt.addEventListener('change', async () => {
    const filer = [...felt.files];
    felt.remove();
    if (filer.length) await tilfoejFiler(filer);
  });
  felt.click();
}

/* ============================================================ trækhåndtag
 *
 * »Fx i notion der kommer der ud for hvert element 6 prikker som man kan
 * bruge til at trække rundt i noten med« (Andreas, 2026-08-21).
 *
 * ── Hvorfor det ligger her og ikke i editoren ─────────────────────────────
 *
 * Selve flytningen er `saguMarkdown.flytBlok()` - en ren tekstoperation i det
 * delte modul, hvor den kan prøves uden en browser. Det her er kun fladen:
 * hvor håndtaget står, og hvilke to tal trækket ender med at kalde den med.
 *
 * ── POINTER-events, ikke HTML5 drag & drop ────────────────────────────────
 *
 * Samme valg som træet og lightboxen: HTML5-træk findes ikke på touch. Med
 * `pointerdown` + `setPointerCapture` er mus, pen og finger den samme kode -
 * og `touch-action: none` på håndtaget (og kun dér) betyder, at man stadig
 * kan rulle noten alle andre steder.
 *
 * ── Håndtagene tegnes UDEN OM markdown'en ─────────────────────────────────
 *
 * Rendereren kunne have skrevet dem ud, men den er delt med serveren og med
 * de udgivne sider - en offentlig side skal ikke have knapper, ingen kan
 * bruge. De lægges derfor ovenpå, ud fra `offsetTop` på de blokke, der ER
 * tegnet. En `ResizeObserver` flytter dem igen, når et billede lander eller
 * vinduet skifter bredde; uden den ville håndtagene stå ét sted og teksten
 * et andet, så snart noten voksede.
 */

const greb = { fra: null, til: null, aktiv: false };
let grebObs = null;

/*
 * Haandtaget -> dets blok, som en REFERENCE.
 *
 * Foer slog `placerGreb` blokken op med `querySelector('[data-blok="…"]')`
 * for hvert haandtag og skiftede mellem at laese `offsetTop` og skrive
 * `style.top` - to gange n arbejde, og hver skrivning tvang browseren til at
 * regne layoutet forfra foer naeste laesning. Maalt paa en note med 900
 * blokke: **2,3 sekunder** for at tegne haandtagene (v85). Med referencen og
 * alle laesninger foer alle skrivninger er det én layoutberegning.
 *
 * Referencen holder ogsaa, naar dokument-editoren (v85) skriver blokkens
 * linjer om: `grebLinje()` laeser den AKTUELLE `data-blok`, ikke den, der
 * stod, da haandtaget blev lavet.
 */
const grebBlok = new WeakMap();

function grebLinje(g) {
  const el = grebBlok.get(g);
  return el && el.dataset.blok !== undefined ? el.dataset.blok : g.dataset.greb;
}

/** Blokkens nummer i `blokke()` ud fra dens FØRSTE linje (`data-blok`). */
function blokNrForLinje(linje) {
  return saguMarkdown.blokke(editor.note.body).findIndex((b) => b.fra === linje);
}

function ryddGreb(host) {
  host.querySelectorAll('.blok-greb, .blok-indsaet').forEach((el) => el.remove());
  if (grebObs) { grebObs.disconnect(); grebObs = null; }
}

/** Sætter et håndtag ud for hver tegnet blok. */
function tegnGreb(host) {
  ryddGreb(host);
  // Ingen håndtag på en note, man kun må læse: en knap, der ikke kan gøre
  // noget, er et løfte, appen ikke holder (F11).
  if (!editor.note || !maaRette(editor.note)) return;

  const blokke = [...host.querySelectorAll('[data-blok]')];
  if (!blokke.length) return;

  /*
   * **Ét element faar OGSAA et haandtag** (Andreas, 18-09-2026).
   *
   * Her stod `if (blokke.length < 2) return` med begrundelsen »ét element kan
   * ikke flyttes nogen steder«. Det var rigtigt, dengang haandtaget kun betoed
   * TRAEK. Siden fik klikket en menu - og i den staar »Delete this block«.
   *
   * Vagten fjernede dermed den eneste vej til at slette den sidste blok i en
   * note: man kunne skrive noget vroevl, opdage det, og ikke kunne komme af
   * med det igen. Praecis samme fejl som den, `visBlokMenu` allerede har
   * rettet én gang - dens vagt mod »doda ikke forbundet« fjernede sletningen
   * for alle, der ikke havde koblet de to apps sammen.
   *
   * Laeren staar to steder nu: **en vagt, der er skrevet for én betydning,
   * skal ses efter, naar knappen faar en betydning mere.**
   */
  const kanFlyttes = blokke.length > 1;
  // Alle haandtag i ét hug - ikke ét indsaet (og én optegning) pr. blok.
  const samlet = document.createDocumentFragment();

  for (const el of blokke) {
    const g = document.createElement('button');
    g.className = 'blok-greb';
    g.type = 'button';
    g.dataset.greb = el.dataset.blok;
    /*
     * Navnet skal sige, hvad haandtaget KAN - og kun det.
     *
     * Menuen aabner ALTID (se `visBlokMenu`), saa »click for options« er
     * sandt uanset doda. Her stod en `dodaState.connected`-gren, som sagde
     * bare »Drag to move«, naar doda ikke var forbundet - og den var blevet
     * forkert samme dag, menuen fik sit slette-punkt.
     *
     * Er der kun ÉN blok, er der ingen steder at flytte den hen, og saa maa
     * navnet ikke love et traek.
     */
    g.setAttribute('aria-label', kanFlyttes
      ? 'Move this block, or click for options' : 'Options for this block');
    g.title = kanFlyttes ? 'Drag to move — click for options' : 'Click for options';
    g.innerHTML = '<span></span><span></span><span></span>'
      + '<span></span><span></span><span></span>';
    grebBlok.set(g, el);
    samlet.appendChild(g);
    g.addEventListener('pointerdown', (e) => startTraek(e, host, g));
    // Klikket haandteres af `startTraek`s afslutning. Det maa ikke ogsaa naa
    // notens egen klikhaandtering - to svar paa ét tryk.
    g.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); });
  }
  host.appendChild(samlet);
  placerGreb(host);

  if (window.ResizeObserver) {
    grebObs = new ResizeObserver(() => placerGreb(host));
    grebObs.observe(host);
    blokke.forEach((b) => grebObs.observe(b));
  }
}

/** Håndtaget følger sin blok - også når noten vokser under den. */
function placerGreb(host) {
  const alle = [...host.querySelectorAll('.blok-greb')];
  // Først ALLE læsninger, så alle skrivninger - se `grebBlok`.
  const pladser = alle.map((g) => {
    const el = grebBlok.get(g);
    return el && el.isConnected ? el.offsetTop + 1 : null;
  });
  alle.forEach((g, i) => {
    if (pladser[i] === null) { g.style.display = 'none'; return; }
    g.style.display = '';
    // Første tekstlinje frem for blokkens midte: ud for en lang liste skal
    // håndtaget stå ØVERST, dér hvor listen begynder.
    g.style.top = `${pladser[i]}px`;
  });
}

/* ------------------------------------------------------------ selve trækket */

function startTraek(e, host, g) {
  if (e.button != null && e.button > 0) return;   // kun venstre knap
  e.preventDefault();
  e.stopPropagation();
  /*
   * ⌘/Ctrl (og shift) paa selve haandtaget MARKERER blokken (F36).
   *
   * De seks prikker ER blokken som ting - det er dér, oejet leder efter
   * »denne her«. Og det er `pointerdown` og ikke klikket, fordi haandtaget
   * aldrig faar et almindeligt klik: trykket ender enten i et traek eller i
   * menuen, og begge dele afgoeres nedenfor.
   */
  if ((e.metaKey || e.ctrlKey || e.shiftKey) && !e.altKey) {
    skiftBlokValgt(Number(grebLinje(g)), e.shiftKey);
    return;
  }
  greb.fra = Number(grebLinje(g));
  greb.til = null;
  greb.aktiv = false;
  g.setPointerCapture(e.pointerId);

  const startY = e.clientY;
  /*
   * Er der kun én blok, er der ingen flytning at lave. Traekket springes helt
   * over - ellers ville indsaetningslinjen blinke frem ved en bevaegelse, der
   * med sikkerhed ender med at aendre ingenting (`flytBlok` afviser baade
   * `fra === til` og `til === fra + 1`, som er de eneste to, der kan opstaa).
   *
   * Tryk og slip bliver dermed altid til et KLIK, og klikket aabner menuen -
   * som er hele grunden til, at en enlig blok har et haandtag.
   */
  const kanFlyttes = host.querySelectorAll('[data-blok]').length > 1;

  const linje = document.createElement('div');
  linje.className = 'blok-indsaet';

  const flyt = (ev) => {
    if (!kanFlyttes) return;
    /*
     * Et træk begynder først efter 4 px.
     *
     * Uden tærsklen bliver hvert eneste KLIK på håndtaget til et træk på nul
     * pixel, og så blinker indsætningslinjen ved hver berøring. Det er den
     * samme grænse, træet i sidebaren bruger.
     */
    if (!greb.aktiv) {
      if (Math.abs(ev.clientY - startY) < 4) return;
      greb.aktiv = true;
      host.classList.add('traekker-blok');
      g.classList.add('greb-aktiv');
      host.appendChild(linje);
    }
    greb.til = maalFor(host, ev.clientY);
    visLinje(host, linje, greb.til);
  };

  const slut = () => {
    g.releasePointerCapture(e.pointerId);
    g.removeEventListener('pointermove', flyt);
    g.removeEventListener('pointerup', slut);
    g.removeEventListener('pointercancel', slut);
    linje.remove();
    host.classList.remove('traekker-blok');
    g.classList.remove('greb-aktiv');
    if (greb.aktiv && greb.til !== null) fuldfoerTraek();
    // Ingen bevaegelse betyder, at det var et KLIK og ikke et traek. Saa er
    // det menuen, der skal frem.
    else if (!greb.aktiv) visBlokMenu(g);
    greb.fra = null; greb.til = null; greb.aktiv = false;
  };

  g.addEventListener('pointermove', flyt);
  g.addEventListener('pointerup', slut);
  g.addEventListener('pointercancel', slut);
}

/**
 * Hvilken blok skal den lægges FORAN?
 *
 * Grænsen går ved hver bloks midte, ikke ved dens kant: så svarer fladen på
 * det, øjet ser - er markøren i den øverste halvdel af en blok, lander
 * teksten over den.
 *
 * @returns {number} et linjenummer (`data-blok`) eller `Infinity` for »nederst«.
 */
function maalFor(host, y) {
  const blokke = [...host.querySelectorAll('[data-blok]')];
  for (const el of blokke) {
    const r = el.getBoundingClientRect();
    if (y < r.top + r.height / 2) return Number(el.dataset.blok);
  }
  return Infinity;
}

function visLinje(host, linje, maalLinje) {
  const el = maalLinje === Infinity ? null : host.querySelector(`[data-blok="${maalLinje}"]`);
  const sidste = [...host.querySelectorAll('[data-blok]')].pop();
  linje.style.top = el
    ? `${el.offsetTop - 5}px`
    : `${sidste.offsetTop + sidste.offsetHeight + 3}px`;
}

function fuldfoerTraek() {
  const n = editor.note;
  if (!n) return;
  const fraNr = blokNrForLinje(greb.fra);
  const alle = saguMarkdown.blokke(n.body);
  const tilNr = greb.til === Infinity ? alle.length : blokNrForLinje(greb.til);
  if (fraNr < 0 || tilNr < 0) return;

  const ny = saguMarkdown.flytBlok(n.body, fraNr, tilNr);
  if (ny === n.body) return;            // trækket var ingen flytning
  n.body = ny;
  // Markeringen er linjenumre, og de er flyttet af netop den her operation.
  nulstilBlokValg();
  markerBeskidt();
  /*
   * Hele noten tegnes om, og det er med vilje.
   *
   * Blokkenes linjenumre er FLYTTET af operationen, så hvert eneste
   * `data-blok` er forældet i samme øjeblik. Et forsøg på kun at flytte ét
   * element ville lade resten pege på linjer, der nu hører til noget andet.
   */
  editor.aabenBlok = null;
  tegnKrop();
}

/* ------------------------------------------------- menuen på håndtaget
 *
 * »Kan det laves så man kan klikke på de 6 prikker og så få en mulighed for
 * at lave den til en opgave i doda?« (Andreas, 2026-08-21).
 *
 * Klikket var ledigt: et træk begynder først efter 4 px, så et tryk UDEN
 * bevægelse gjorde ingenting. Nu åbner det menuen — samme håndtag, to
 * betydninger, og ingen af dem stjæler den anden.
 *
 * ── Hvorfor menuen kun har ét punkt, og hvorfor den forsvinder helt ───────
 *
 * Punktet vises kun, når doda ER forbundet. En menu med en knap, der ikke
 * kan gøre noget, er et løfte, appen ikke holder (samme regel som
 * dele-ikonet og `maaRette`), og et gråt punkt med en forklaring ville lære
 * folk at menuen som regel er tom. Uden doda opfører håndtaget sig, som det
 * gjorde før: det trækker, og et klik gør ingenting.
 *
 * Kommer der flere punkter, er det HER, de hører til.
 */

let blokMenu = null;

function lukBlokMenu() {
  if (blokMenu) { blokMenu.remove(); blokMenu = null; }
  document.removeEventListener('keydown', blokMenuTast, true);
  document.removeEventListener('pointerdown', blokMenuUdenfor, true);
}

function blokMenuTast(e) {
  if (e.key === 'Escape') { e.stopPropagation(); lukBlokMenu(); }
}

function blokMenuUdenfor(e) {
  if (blokMenu && !blokMenu.contains(e.target)) lukBlokMenu();
}

/** Blokkens tekst som ÉN linje. Selve strimlingen er `blokSomLinje()`. */
function blokSomOpgave(linjeNr) {
  return editor.note ? saguMarkdown.blokSomLinje(editor.note.body, linjeNr) : '';
}

function visBlokMenu(g) {
  lukBlokMenu();
  /*
   * Menuen aabner nu ALTID - foer kraevede den, at doda var forbundet.
   *
   * Dengang var »Send to doda« det eneste punkt, saa en menu uden doda var en
   * tom menu. Nu kan man ogsaa slette blokken, og DEN mulighed har intet med
   * doda at goere. Havde vagten faaet lov at blive staaende, ville sletningen
   * vaere usynlig for enhver, der ikke har koblet de to apps sammen.
   */
  const linje = Number(grebLinje(g));
  const tekst = blokSomOpgave(linje);
  // Uden en tekst er der intet at sende og intet at vise - men blokken kan
  // stadig slettes, saa menuen aabner alligevel.
  const tilDoda = dodaState.connected && tekst.length >= 2;

  blokMenu = document.createElement('div');
  blokMenu.className = 'blok-menu';
  blokMenu.innerHTML = `<button type="button" class="blok-menu-punkt" id="blokVaelg">
      ${icon('tjekboks', 15)}<span>Select this block</span></button>
    ${tilDoda
    ? `<button type="button" class="blok-menu-punkt" id="blokTilDoda">
        ${icon('tjek', 15)}<span>Send to doda</span></button>` : ''}
    <button type="button" class="blok-menu-punkt farlig" id="blokSlet">
      ${icon('trash', 15)}<span>Delete this block</span></button>
    ${tekst ? `<div class="blok-menu-uddrag">${esc(tekst.slice(0, 90))}${
  tekst.length > 90 ? '…' : ''}</div>` : ''}`;
  document.body.appendChild(blokMenu);

  const r = g.getBoundingClientRect();
  const m = blokMenu.getBoundingClientRect();
  // Til højre for håndtaget, og aldrig ud over skærmkanten.
  blokMenu.style.left = `${Math.round(Math.min(r.left, window.innerWidth - m.width - 8))}px`;
  blokMenu.style.top = `${Math.round(Math.min(r.bottom + 4, window.innerHeight - m.height - 8))}px`;

  /*
   * Markeringens doer paa en TELEFON (F36).
   *
   * ⌘-klik findes ikke paa touch, saa uden det her punkt kunne halvdelen af
   * brugerne slet ikke STARTE en markering - F26's aabne ende, gentaget.
   * Menuen ligger her i forvejen, og prikkerne staar fremme hele tiden paa en
   * skaerm uden hover, saa doeren koster ingenting.
   */
  blokMenu.querySelector('#blokVaelg').addEventListener('click', () => {
    lukBlokMenu();
    /*
     * I dokumentet (v85) er en markering en RIGTIG markering: blokkens tekst
     * markeres, og saa virker ⌘C, slet, skriv-hen-over og »Send to doda«,
     * som de goer paa al anden markeret tekst.
     */
    if (dokAktiv()) {
      const el = dok.el.querySelector(`[data-blok="${linje}"]`);
      const barn = el ? dokBarn(el) : null;
      if (barn) {
        dok.el.focus({ preventScroll: true });
        const r = document.createRange();
        r.selectNodeContents(barn);
        const s = window.getSelection();
        s.removeAllRanges();
        s.addRange(r);
        return;
      }
    }
    skiftBlokValgt(linje, false);
  });

  const dodaKnap = blokMenu.querySelector('#blokTilDoda');
  if (dodaKnap) {
    dodaKnap.addEventListener('click', async () => {
      lukBlokMenu();
      if (tekst.length > 500) toast('That was long — the first 500 characters became the task.');
      await sendOpgaveTilDoda(tekst.slice(0, 500));
    });
  }

  blokMenu.querySelector('#blokSlet').addEventListener('click', () => {
    lukBlokMenu();
    sletBlokFraMenu(linje);
  });

  document.addEventListener('keydown', blokMenuTast, true);
  document.addEventListener('pointerdown', blokMenuUdenfor, true);
  blokMenu.querySelector('#blokVaelg').focus();
}

/**
 * Fjerner blokken - og tilbyder at fortryde.
 *
 * ── Hvorfor der ikke spoerges foerst ──────────────────────────────────────
 *
 * En »er du sikker?«-rude for hver eneste sletning er en afgift, man betaler
 * hver gang for at daekke den ene gang, man rammer forkert. Fortrydelsen er
 * den bedre handel: handlingen sker med det samme, og vejen tilbage staar
 * fremme, saa laenge det er relevant.
 *
 * Den gamle tekst gemmes FOER der roeres ved noget. Havde vi bygget den op
 * igen af de blokke, der blev tilbage, ville »fortryd« give en tekst, der
 * lignede den gamle - ikke den gamle.
 */
function sletBlokFraMenu(linje) {
  const n = editor.note;
  if (!n || !maaRette(n)) return;
  const foer = n.body;
  const ny = saguMarkdown.sletBlok(foer, linje);
  if (ny === foer) return;

  n.body = ny;
  editor.aabenBlok = null;
  nulstilBlokValg();
  markerBeskidt();
  tegnKrop();
  toast('Block deleted.', {
    label: 'Undo',
    run: () => {
      if (!editor.note || editor.note.id !== n.id) return;
      editor.note.body = foer;
      editor.aabenBlok = null;
      nulstilBlokValg();
      markerBeskidt();
      tegnKrop();
    },
  });
}

// Ruller siden, står menuen det forkerte sted - så er det bedre, den går væk.
// Samme valg som markeringsknappen (F16).
window.addEventListener('scroll', lukBlokMenu, { passive: true });

/* ==================================== flere blokke ad gangen (F36) ======
 *
 * »Kan du lave saa man kan markere flere elementer i en note via ctrl+klik
 * saa man fx kan kopier flere elementer paa en gang? Man maa gerne kunne
 * bruge delete og send to doda funktionen« (Andreas, 2026-09-20).
 *
 * ── Samme gestus som traeet, og det er ikke pynt ─────────────────────────
 *
 * F26 gav sidebaren ⌘/Ctrl-klik, og reglen staar i `docs/regler/flade.md`:
 * **⌘-klik VAELGER.** Den regel maa ikke betyde noget andet 30 px laengere
 * inde i vinduet, saa markeringen her er bygget over F26's: et Set uden for
 * optegningen, shift for et spaend, et baand der siger hvor mange og hvad man
 * kan goere - og Escape som vejen ud.
 *
 * Prisen er ogsaa den samme: naar foerst noget er markeret, VAELGER et
 * almindeligt klik til og fra i stedet for at aabne blokken. Det er
 * bevidst - ellers kunne man kun tilfoeje med to haender - og det er derfor,
 * baandet har et »Clear«, og Escape virker uanset hvor man staar.
 *
 * ── Markeringen er LINJENUMRE, og derfor doer den ved hver aendring ──────
 *
 * En blok kendes paa `data-blok`: linjenummeret paa dens foerste linje. I
 * samme oejeblik teksten flytter sig, er hvert eneste af de numre foraeldet -
 * det er praecis den grund, `fuldfoerTraek` tegner HELE noten om. Markeringen
 * ryddes derfor, saa snart noget er slettet, flyttet eller skrevet. Der er
 * ingen halv tilstand at komme galt afsted med.
 *
 * Og den hoerer til ÉN note: `blokValg.noteId` gaelder kun, saa laenge den
 * note staar aaben, saa et fane- eller noteskift behoever ikke at rydde
 * noget. En markering, der overlevede et noteskift, ville pege paa linjer i
 * en helt anden tekst.
 *
 * ── Touch har faaet en doer, og det er nyt ──────────────────────────────
 *
 * F26's aabne ende var, at en telefon ikke har en ⌘-tast, saa markeringen
 * slet ikke kunne STARTES dér. Her var der allerede en menu paa haandtaget,
 * og den har faaet »Select this block«. Bagefter vaelger et almindeligt tryk
 * til og fra, praecis som i traeet. **En rute uden en knap er ikke en
 * funktion.**
 */

const blokValg = { noteId: null, linjer: new Set(), sidst: null };

/** Er der en blokmarkering i gang i DEN note, der staar aaben? */
function harBlokValg() {
  return !!(editor.note && blokValg.noteId === editor.note.id && blokValg.linjer.size);
}

/**
 * Rydder markeringen UDEN at tegne noget.
 *
 * Findes for sig, fordi den kaldes fra steder, der tegner alligevel
 * (`aabnBlok`, en sletning, et traek). Tegnede den selv, ville noten blive
 * tegnet to gange - og i `aabnBlok`s tilfaelde gennem `tegnKrop` igen.
 *
 * @returns {boolean} sandt, hvis der faktisk stod noget markeret
 */
function nulstilBlokValg() {
  const havde = blokValg.linjer.size > 0;
  blokValg.linjer.clear();
  blokValg.sidst = null;
  blokValg.noteId = null;
  return havde;
}

/** Rydder markeringen OG tegner noten, saa baand og farver forsvinder. */
function ryddBlokValg() {
  if (nulstilBlokValg()) tegnKrop();
}

/** Blokkenes foerste linjer i notens egen raekkefoelge - markeringens akse. */
function blokLinjer() {
  return editor.note ? saguMarkdown.blokke(editor.note.body).map((b) => b.fra) : [];
}

/**
 * Slaar én blok til eller fra.
 *
 * `medShift` tager spaendet fra den sidst markerede, som i enhver anden
 * liste. Raekkefoelgen er NOTENS - `blokke()` og ikke DOM'en - saa et spaend
 * betyder det samme, uanset om noten er tegnet om siden sidst.
 */
function skiftBlokValgt(fra, medShift) {
  if (!editor.note) return;
  // Et skift af note nulstiller: numrene herunder er linjer i DEN tekst.
  if (blokValg.noteId !== editor.note.id) nulstilBlokValg();
  blokValg.noteId = editor.note.id;

  const alle = blokLinjer();
  if (medShift && blokValg.sidst !== null
      && alle.includes(blokValg.sidst) && alle.includes(fra)) {
    const a = alle.indexOf(blokValg.sidst);
    const b = alle.indexOf(fra);
    for (const l of alle.slice(Math.min(a, b), Math.max(a, b) + 1)) blokValg.linjer.add(l);
  } else if (blokValg.linjer.has(fra)) {
    blokValg.linjer.delete(fra);
  } else {
    blokValg.linjer.add(fra);
  }
  blokValg.sidst = fra;

  /*
   * En aaben blok og en markering kan ikke staa samtidig.
   *
   * Feltet har intet `data-blok` - det er netop det, der goer det til den
   * aabne blok - saa det kan hverken markeres eller faa en farve. Stod de to
   * tilstande sammen, ville baandets »Delete« slette blokke under et felt,
   * man stod og skrev i.
   */
  editor.aabenBlok = null;
  tegnKrop();
}

/**
 * Klikket, der markerer - hvis det da er ét.
 *
 * Kaldes fra tre steder, fordi tre ting i noten standser deres egen
 * haendelse, foer den naar kroppen: billedet (lightboxen), tjekboksen og
 * kroppens egen delegerede handler. Vagten mod betjeningselementerne staar
 * HER og ikke ved kaldstederne, saa der er ét svar paa »er det her et
 * markerings-klik« - ellers ville et tryk paa traekhaandtaget rydde
 * markeringen fra det ene kaldsted og ikke fra det andet.
 *
 * @returns {boolean} sandt, hvis klikket blev brugt (og altsaa er opbrugt)
 */
function blokValgKlik(e) {
  if (!editor.note) return false;
  // Betjening er ikke tekst: haandtaget, dets menu, indsaetningslinjen, det
  // aabne felt, »Add a block« og ethvert link passer sig selv.
  if (e.target.closest
      && e.target.closest('.blok-greb, .blok-menu, .blok-indsaet, .blok-redigering, .ny-blok, a')) {
    return false;
  }

  const el = e.target.closest('[data-blok]');
  const mod = (e.metaKey || e.ctrlKey || e.shiftKey) && !e.altKey;
  const brug = () => { e.preventDefault(); e.stopPropagation(); };

  if (mod && el) {
    brug();
    skiftBlokValgt(Number(el.dataset.blok), e.shiftKey);
    return true;
  }
  if (!harBlokValg()) return false;

  // Markeringen er i gang: et almindeligt klik vaelger til og fra ...
  if (el) {
    brug();
    skiftBlokValgt(Number(el.dataset.blok), false);
    return true;
  }
  // ... og et klik ved siden af slipper én fri. Samme svar som Escape, for
  // den, der ikke ved, at Escape er svaret.
  brug();
  ryddBlokValg();
  return true;
}

/**
 * Farver de markerede blokke. Kaldes efter hver optegning af kroppen.
 *
 * Haandtaget faar sin egen klasse og ikke bare en CSS-selektor paa naboen:
 * de seks prikker ligger som soeskende til blokkene og ikke inde i dem (de
 * tegnes UDEN OM markdown'en, se `tegnGreb`), saa CSS kan ikke spoerge om
 * blokkens tilstand derfra.
 */
function markerValgteBlokke(host) {
  if (!host) return;
  const paa = harBlokValg();
  const valgt = (nr) => paa && blokValg.linjer.has(Number(nr));
  host.querySelectorAll('[data-blok]').forEach((el) => {
    el.classList.toggle('blok-valgt', valgt(el.dataset.blok));
  });
  host.querySelectorAll('.blok-greb').forEach((g) => {
    g.classList.toggle('greb-valgt', valgt(grebLinje(g)));
  });
}

/* ------------------------------------------------------- baandet over noten
 *
 * Det staar OVER kroppen og ikke som en svaevende bjaelke: en bjaelke hen over
 * noten ville daekke netop de blokke, man er ved at vaelge. Samme valg som
 * traeets baand (F26), og den samme `.valgtbaand` tegner dem begge.
 *
 * Ét sted tegner OG binder - reglen fra `docs/regler/flade.md`. Baandet
 * findes ikke i `sideNote()`s markup, saa der er ingen kopi, der kan komme
 * til at staa uden klik-handlere efter en optegning.
 */
function tegnBlokValgBaand() {
  const gammel = document.getElementById('blokValgBaand');
  if (gammel) gammel.remove();
  const krop = document.getElementById('noteBody');
  if (!krop || !krop.parentNode || !harBlokValg()) return;

  const n = editor.note;
  const antal = blokValg.linjer.size;
  // Et punkt, der ikke kan goere noget, er et loefte, appen ikke holder -
  // samme regel som blokmenuens »Send to doda« og `maaRette` (F11).
  const kanRette = maaRette(n);
  const tilDoda = dodaState.connected;

  const baand = document.createElement('div');
  baand.className = 'valgtbaand blokvalg-baand';
  baand.id = 'blokValgBaand';
  baand.innerHTML = `
    <span class="valgtbaand-tal">${antal} block${antal === 1 ? '' : 's'} selected</span>
    <button class="btn ghost" id="bvKopi">${icon('copy', 14)}<span>Copy</span></button>
    ${tilDoda ? `<button class="btn ghost" id="bvDoda">${icon('tjek', 14)}
      <span>Send to doda</span></button>` : ''}
    ${kanRette ? `<button class="btn ghost danger" id="bvSlet">${icon('trash', 14)}
      <span>Delete</span></button>` : ''}
    <button class="linkbtn" id="bvRyd">Clear</button>`;
  krop.parentNode.insertBefore(baand, krop);

  baand.querySelector('#bvKopi').addEventListener('click', () => kopierValgteBlokke());
  const doda = baand.querySelector('#bvDoda');
  if (doda) doda.addEventListener('click', () => sendValgteBlokkeTilDoda());
  const slet = baand.querySelector('#bvSlet');
  if (slet) slet.addEventListener('click', () => sletValgteBlokke());
  baand.querySelector('#bvRyd').addEventListener('click', () => ryddBlokValg());
}

/* ------------------------------------------------------------ handlingerne */

/** De markerede blokke som markdown - i notens raekkefoelge, ikke klikkenes. */
function valgteBlokkeSomMarkdown() {
  return harBlokValg()
    ? saguMarkdown.blokkeSomMarkdown(editor.note.body, [...blokValg.linjer]) : '';
}

/**
 * Kopierer de markerede blokke - MED billederne, som hele noten kan det.
 *
 * Det er den samme `kopierMarkdown()`, knappen i vaerktoejsraekken bruger, saa
 * to blokke og en hel note ikke kan lande forskelligt paa udklipsholderen.
 */
function kopierValgteBlokke() {
  const md = valgteBlokkeSomMarkdown();
  if (!md.trim()) { toast('Nothing to copy.'); return; }
  const antal = blokValg.linjer.size;
  kopierMarkdown(md, `${antal} block${antal === 1 ? '' : 's'}`);
}

/**
 * Sletter dem alle - og tilbyder at fortryde.
 *
 * Rækkefølgen ligger i `saguMarkdown.sletBlokke()`: nedefra og op, fordi
 * hvert linjenummer under en sletning rykker sig. Den gamle tekst gemmes FOER
 * der roeres ved noget, praecis som `sletBlokFraMenu` - bygger man den op
 * igen bagefter, faar »fortryd« en tekst, der LIGNER den gamle.
 */
function sletValgteBlokke() {
  const n = editor.note;
  if (!n || !maaRette(n) || !harBlokValg()) return;
  const antal = blokValg.linjer.size;
  const foer = n.body;
  const ny = saguMarkdown.sletBlokke(foer, [...blokValg.linjer]);
  if (ny === foer) return;

  n.body = ny;
  nulstilBlokValg();
  editor.aabenBlok = null;
  markerBeskidt();
  tegnKrop();
  toast(`${antal} block${antal === 1 ? '' : 's'} deleted.`, {
    label: 'Undo',
    run: () => {
      if (!editor.note || editor.note.id !== n.id) return;
      editor.note.body = foer;
      nulstilBlokValg();
      editor.aabenBlok = null;
      markerBeskidt();
      tegnKrop();
    },
  });
}

/**
 * Hver markeret blok bliver til sin egen opgave i doda.
 *
 * Blokkene sendes ÉN ad gangen gennem `sendOpgaveTilDoda()` - der er ingen
 * bulk-rute, og en ville betyde to steder, der kan svare forskelligt paa
 * »hvad er en opgave«. Til gengaeld sendes de TAVST, saa fem blokke ikke
 * bliver til fem beskeder oven i hinanden; kvitteringen kommer til sidst og
 * siger, hvor mange der naaede frem.
 *
 * En blok uden tekst springes over. `blokSomLinje` giver tom streng for en
 * streg og for et billede alene, og en opgave, der hedder ingenting, er ikke
 * en opgave.
 */
async function sendValgteBlokkeTilDoda() {
  const n = editor.note;
  if (!n || !harBlokValg()) return;
  const tekster = saguMarkdown.blokke(n.body)
    .filter((b) => blokValg.linjer.has(b.fra))
    .map((b) => saguMarkdown.blokSomLinje(n.body, b.fra))
    .filter((t) => t.length >= 2);
  if (!tekster.length) {
    toast('None of the selected blocks have any text to send.');
    return;
  }
  const sprunget = blokValg.linjer.size - tekster.length;
  if (tekster.some((t) => t.length > 500)) {
    toast('Some were long — the first 500 characters became the task.');
  }

  let sendt = 0;
  for (const t of tekster) {
    // Sekventielt med vilje: falder den tredje, skal de to foerste stadig
    // vaere sendt, og brugeren skal have at vide hvor langt det naaede.
    // eslint-disable-next-line no-await-in-loop
    if (!await sendOpgaveTilDoda(t.slice(0, 500), true)) break;
    sendt += 1;
  }
  if (!sendt) return;                       // fejlen er allerede sagt
  toast(`${sendt} task${sendt === 1 ? '' : 's'} sent to doda.`
    + (sprunget ? ` ${sprunget} had no text.` : ''));
}

/* ============================== hjælp til at skrive =====================
 *
 * Ruden bag »?«-knappen ved skrivefeltet.
 *
 * ── Hvorfor listerne ikke står her ────────────────────────────────────────
 *
 * Både `saguMarkdown.SYNTAKS` og `saguGithub.ADRESSER` bor i de delte
 * moduler, ved siden af de regexp'er og den tolk, de beskriver — og
 * testpakken kører hver eneste linje igennem. Holder rendereren op med at
 * kunne tabeller, falder prøven, og hjælpen kan ikke blive ved med at love
 * dem.
 *
 * Fladen her gør derfor ét: viser dem. Den kender ikke selv en eneste
 * markdown-regel, og der er intet at holde i sync.
 *
 * ── Eksemplerne vises BÅDE som kode og som resultat ───────────────────────
 *
 * »`**bold**`« alene fortæller ikke en, der aldrig har set markdown, hvad
 * der sker. To spalter — det man skriver, og det man får — er hele
 * forklaringen uden en eneste sætning.
 */
/*
 * Genvejene i »How to write« (v100).
 *
 * »Jeg kan ikke finde den« (Andreas, 2026-10-06, om quicknoten): genvejene
 * stod kun i oversigten bag TASTEN `?` - men `?`-KNAPPEN ved teksten aabner
 * denne rude. To vinduer bag samme tegn, og man finder det, man ikke ledte i.
 * Nu staar de begge steder, og begge tegnes af `GENVEJE` (p12) - ét bord, saa
 * de to lister ikke kan blive uenige.
 *
 * Oeverst kun de genveje, der virker MIDT i en saetning (med modifikator):
 * det er dem, man har brug for, mens hjaelpen staar aaben over en note.
 */
function genvejeOeverstHtml() {
  if (typeof GENVEJE === 'undefined') return '';
  const med = GENVEJE.filter((g) => g.modifikator && !g.kunVist);
  if (!med.length) return '';
  const kort = (g) => String(g.hvad).split(' — ')[0];
  return `<p class="syntaks-taster saetning">${med.map((g) =>
    `<kbd>${esc(g.vis)}</kbd> ${esc(kort(g))}`).join(' · ')}
    · <a href="#syntaksTaster" class="syntaks-alle">All keyboard shortcuts</a></p>`;
}

function visSyntaksPanel() {
  const gammel = document.getElementById('syntaksPanel');
  if (gammel) { gammel.remove(); return; }

  /*
   * Eksemplerne render'es UDEN `blokAttribut`.
   *
   * `data-blok` er editorens haandtag paa noten - dét, klik, traekhaandtag og
   * blokmenu finder hinanden med. I en hjaelperude peger de ingen steder hen,
   * og markup, der ligner en blok uden at vaere det, er en faelde for den
   * naeste, der spoerger dokumentet om alle `[data-blok]`.
   */
  const valg = { ...renderValg(), blokAttribut: false };
  const raekke = (s) => {
    let ud = '';
    try { ud = saguMarkdown.render(s.kode, valg).html; } catch { ud = ''; }
    return `<tr>
      <th>${esc(s.navn)}</th>
      <td><code class="syntaks-kode">${esc(s.kode)}</code></td>
      <td class="syntaks-ud">${ud}</td>
    </tr>`;
  };

  const host = document.createElement('div');
  host.className = 'modal';
  host.id = 'syntaksPanel';
  host.innerHTML = `<div class="modal-kort bred">
      <div class="modal-top">
        <h2>How to write</h2>
        <button class="iconbtn" id="syntaksLuk" aria-label="Close">${icon('luk', 16)}</button>
      </div>
      <div class="modal-krop">
        <p class="meta saetning">Sagu keeps your notes as plain markdown — what you type
        <em>is</em> the note. Nothing here is required; a note written as ordinary prose
        stays ordinary prose.</p>
        ${genvejeOeverstHtml()}

        <div class="tablewrap"><table class="data syntaks">
          <thead><tr><th>What</th><th>You write</th><th>You get</th></tr></thead>
          <tbody>${saguMarkdown.SYNTAKS.map(raekke).join('')}</tbody>
        </table></div>

        <h3 style="margin-top:22px">Shortcuts while you type</h3>
        <p class="meta saetning">Type one of these and it turns into the value at once. They only
        count at the start of a line or after a space, so they cannot fire inside a word.</p>
        <div class="tablewrap"><table class="data">
          <tbody>${TEKSTGENVEJE.map((g) => `<tr>
            <th>${esc(g.navn)}</th>
            <td><code class="syntaks-kode">${esc(g.ord)}</code></td>
            <td class="meta">${esc(g.lav(new Date()))}</td>
          </tr>`).join('')}</tbody>
        </table></div>

        <h3 style="margin-top:22px">Tags</h3>
        <p class="meta saetning">A <code>#tag</code> in the <strong>title</strong> becomes a real
        tag. Several at once: <code>#drift,net,backup</code> — no space after the comma, or the
        rest is read as an ordinary sentence.</p>

        <h3 style="margin-top:22px">GitHub</h3>
        <p class="meta saetning">Put a GitHub address <strong>alone on its own line</strong> and
        Sagu shows the thing itself — the file with its lines, or the issue with its state.
        Inside a sentence it stays an ordinary link. Only <code>github.com</code>, and a private
        repository needs a token under <strong>Settings → GitHub</strong>.</p>
        <div class="tablewrap"><table class="data">
          <tbody>${saguGithub.ADRESSER.map((a) => `<tr>
            <th>${esc(a.navn)}</th>
            <td><code class="syntaks-kode">${esc(a.kode)}</code></td>
          </tr>`).join('')}</tbody>
        </table></div>

        <h3 style="margin-top:22px" id="syntaksTaster">Keyboard shortcuts</h3>
        <p class="meta saetning">The same list opens with <kbd>?</kbd> anywhere in Sagu, as long
        as you are not typing in a field.</p>
        ${typeof genvejGrupperHtml === 'function' ? genvejGrupperHtml({
          tekst: (g) => (g.tast === '?' ? 'Show the keyboard shortcuts' : g.hvad),
        }) : ''}
      </div>
    </div>`;
  document.body.appendChild(host);
  // »All keyboard shortcuts« ruller i ruden - et `#`-link ville aendre
  // adressen, og den bruger appen selv til at vide, hvilken note der er aaben.
  const alle = host.querySelector('.syntaks-alle');
  if (alle) {
    alle.addEventListener('click', (e) => {
      e.preventDefault();
      const maal = host.querySelector('#syntaksTaster');
      if (maal) maal.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  const luk = () => { host.remove(); document.removeEventListener('keydown', paaTast); };
  const paaTast = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); luk(); } };
  document.addEventListener('keydown', paaTast);
  host.querySelector('#syntaksLuk').addEventListener('click', luk);
  host.addEventListener('click', (e) => { if (e.target === host) luk(); });
  host.querySelector('#syntaksLuk').focus();
}

/* ======================== kopiér et billede fra en note ==================
 *
 * »sagu skal have en let måde at kunne kopiere et billede fra en note som så
 * kan bruges et andet sted på computeren eller telefonen« (Andreas,
 * 2026-08-24).
 *
 * ── Billedet selv, ikke en adresse ────────────────────────────────────────
 *
 * Det nemme ville være at lægge `/api/v1/files/<id>` på udklipsholderen. Men
 * en adresse kan ikke sættes ind i et dokument, en mail eller en besked — og
 * den kræver oven i købet, at modtageren er logget ind i Sagu. Det, man vil,
 * er at have billedet.
 *
 * ── PNG, uanset hvad filen er ─────────────────────────────────────────────
 *
 * Browserne tager kun `image/png` i udklipsholderen. En JPEG skal derfor
 * tegnes om på et lærred først. Det er samme oprindelse (`/api/v1/files/…`),
 * så lærredet bliver ikke plettet, og `toBlob` virker.
 *
 * ── Løftet skal laves FØR await ───────────────────────────────────────────
 *
 * Safari kræver, at `ClipboardItem` oprettes i selve klik-hændelsen. Venter
 * man på hentningen først, er brugerhandlingen udløbet, og skrivningen
 * afvises — uden at noget ser i stykker ud. Derfor får `ClipboardItem` et
 * LØFTE, ikke en færdig blob.
 *
 * ── Og en ærlig vej ud ────────────────────────────────────────────────────
 *
 * `navigator.clipboard.write` findes ikke over ren http, og panelet nås på
 * `IP:port`. Dér siger knappen det og peger på »Open«, hvor telefonens og
 * computerens egen »kopiér billede« virker som altid.
 */
async function tilPngBlob(src) {
  const svar = await fetch(src);
  if (!svar.ok) throw new Error('Could not read the image.');
  const blob = await svar.blob();
  if (blob.type === 'image/png') return blob;

  const bitmap = await createImageBitmap(blob);
  const lærred = document.createElement('canvas');
  lærred.width = bitmap.width;
  lærred.height = bitmap.height;
  lærred.getContext('2d').drawImage(bitmap, 0, 0);
  bitmap.close();
  return new Promise((ok, nej) => {
    lærred.toBlob((b) => (b ? ok(b) : nej(new Error('Could not convert the image.'))), 'image/png');
  });
}

async function kopierBillede(src, knap) {
  if (!navigator.clipboard || !window.ClipboardItem) {
    toast('This browser cannot copy images here — use Open, then copy it from there.');
    return;
  }
  const foer = knap.innerHTML;
  knap.disabled = true;
  try {
    // Loeftet laves NU, inde i klikket - se forklaringen ovenfor.
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': tilPngBlob(src) })]);
    knap.innerHTML = `${icon('tjek', 16)}<span>Copied</span>`;
    toast('Image copied — paste it wherever you need it.');
  } catch {
    /*
     * Nogle browsere afviser et loefte og vil have en faerdig blob. Proev
     * ÉN gang mere med den hentede blob, foer vi giver op - forskellen er
     * usynlig for den, der bare vil have sit billede.
     */
    try {
      const blob = await tilPngBlob(src);
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      knap.innerHTML = `${icon('tjek', 16)}<span>Copied</span>`;
      toast('Image copied — paste it wherever you need it.');
    } catch {
      toast('Could not copy it here — use Open, then copy it from there.');
      knap.innerHTML = foer;
    }
  }
  knap.disabled = false;
  setTimeout(() => { if (document.getElementById('lightbox')) knap.innerHTML = foer; }, 2500);
}

/**
 * Skriv BEGGE flavours til udklipsholderen. Sandt, hvis det lykkedes.
 *
 * ── Graensen: Apple Notes tager ikke `data:`-billeder ─────────────────────
 *
 * Maalt (Andreas, 2026-08-25, med skaermbilleder fra begge apps): den samme
 * kopi giver billederne i OneNote paa web - og i Apple Notes et blaat »?«,
 * macOS' ikon for »et billede jeg ikke kan hente«. HTML'en og `<img>`-taggene
 * naar altsaa frem begge steder; Apple Notes naegter bare kilden.
 *
 * Den rigtige vej ville vaere RTF med billedet som `\pngblip` - macOS' eget
 * rige tekstformat, og det Apple Notes helst tager. Det kan vi ikke:
 *
 *   - `e.clipboardData.setData('text/rtf', …)` bliver TAVST kasseret.
 *     Proevet med en gyldig RTF paa 22 KB: bagefter laa der kun
 *     `«class utf8», 10` paa udklipsholderen - den rene tekst og intet andet.
 *   - macOS konverterer ikke selv HTML til RTF undervejs. Der var slet ingen
 *     RTF-flavor at hente (`osascript -e 'the clipboard as «class RTF »'`).
 *   - `ClipboardItem` tager kun de rensede typer; et egetdefineret format
 *     faar praefikset `web ` og kan kun laeses af andre websider.
 *
 * Saa langt raekker en browser. Det, der virker i dag:
 *
 *     OneNote, Word, Mail, Pages   billederne kommer med
 *     Apple Notes                  tekst og formatering kommer med;
 *                                  billederne tages ét ad gangen med
 *                                  »Copy image« i lightboxen
 *
 * Vil man laengere, skal man uden om udklipsholderen: en .html-fil man
 * traekker ind, eller en Apple Genvej der bygger noten gennem AppleScript.
 * Begge dele er stoerre end den her knap, og Andreas valgte dem fra
 * (2026-08-25).
 *
 * ── En rettelse af min egen rettelse ─────────────────────────────────────
 *
 * v33 byttede `navigator.clipboard.write()` ud med `copy`-haendelsen, fordi
 * en note indsat i Apple Notes kom ind som raa markdown, og jeg sluttede, at
 * `text/html` aldrig naaede frem. Det var forkert. Overskrifterne i den
 * indsatte note VAR blevet til Apple Notes' egne typografier - havde ren
 * tekst vundet, havde der staaet `#` foran dem. HTML'en naaede frem hele
 * tiden; den indeholdt bare billedet som tekst, fordi rendererens
 * adresse-loft paa 2.000 tegn ikke kan rumme en `data:`-adresse
 * (se `medIndlejredeBilleder`).
 *
 * `navigator.clipboard.write` er derfor hovedvejen igen: den moderne, den
 * sanktionerede, og den der virkede.
 *
 * `copy`-haendelsen bliver staaende som RESERVE. Den er ikke spildt: den
 * kraever ingen tilladelse, kun at brugeren har trykket paa noget, saa den
 * baerer de tilfaelde, hvor udklipsholder-tilladelsen er naegtet. Maalt paa
 * macOS' egen udklipsholder gennem `osascript` lander den «class HTML».
 */
function skrivToFlavours(ren, html) {
  if (navigator.clipboard && window.ClipboardItem) {
    try {
      navigator.clipboard.write([new ClipboardItem({
        'text/plain': new Blob([ren], { type: 'text/plain' }),
        'text/html': new Blob([html || ''], { type: 'text/html' }),
      })]);
      return true;
    } catch { /* falder igennem til reserven */ }
  }

  let lykkedes = false;
  const paa = (e) => {
    e.clipboardData.setData('text/plain', ren);
    if (html) e.clipboardData.setData('text/html', html);
    e.preventDefault();
    lykkedes = true;
  };
  document.addEventListener('copy', paa, true);
  try {
    // Uden en markering har nogle browsere ingenting at kopiere, og saa
    // fyrer haendelsen aldrig. Et tomt, skjult felt er nok til at give den en.
    const felt = document.createElement('textarea');
    felt.value = ' ';
    felt.setAttribute('aria-hidden', 'true');
    felt.style.cssText = 'position:fixed;top:-9999px;opacity:0';
    document.body.appendChild(felt);
    felt.select();
    document.execCommand('copy');
    felt.remove();
  } catch { /* lykkedes bliver staaende falsk */ }
  document.removeEventListener('copy', paa, true);
  return lykkedes;
}

/**
 * Hele noten paa udklipsholderen, klar til at saette ind et andet sted.
 *
 * »Kan du lave en knap under ...-menuen hvor man kan lave en kopi af hele
 * noten med billeder saa det fx kan pastes ind i apple notes« (Andreas,
 * 2026-08-25). F24 kunne det allerede, men kun efter at man foerst havde
 * aabnet markdown-ruden. Det her er ét klik.
 *
 * ── De to flavours er IKKE det samme ──────────────────────────────────────
 *
 * `text/html` baerer billederne som `data:`-adresser. Det er den, Apple
 * Notes, Mail, Word og Pages tager, og det er hele pointen med knappen.
 *
 * `text/plain` er den RENE markdown med `sagu:`-adresserne i behold - ikke
 * den med billeddata i. Saetter man ind i et tekstfelt, vil man have noget,
 * man kan laese; en halv megabyte base64 er ikke en tekst, det er en mur.
 * (Ruden »Show as markdown« goer det modsat med vilje: dér ser man PAA
 * markdown'en og kan have brug for den selvbaerende udgave.)
 *
 * ── Hvorfor loeftet laves foer der ventes ─────────────────────────────────
 *
 * Safari kraever, at `ClipboardItem` oprettes i selve klik-haendelsen. Ventede
 * vi paa billederne foerst, ville tilladelsen vaere brugt op, naar vi endelig
 * skrev - samme regel som `kopierBillede()`.
 */
function kopierNoten(n) {
  kopierMarkdown(noteSomMarkdown(n), 'Note');
}

/**
 * Markdown paa udklipsholderen, med billederne baaret med. ÉT sted.
 *
 * Hele noten (knappen ovenfor) og et udvalg af blokke (F36) gaar gennem den
 * samme funktion, saa de to aldrig kan lande forskelligt paa
 * udklipsholderen - eller sige hver sin ting, naar et billede var for stort.
 *
 * @param {string} hvad hvad der blev kopieret, som det staar i kvitteringen
 *   (»Note«, »3 blocks«). Det er en BESKED til brugeren, saa den er engelsk.
 */
function kopierMarkdown(md, hvad) {
  const antal = saguMarkdown.billederIMarkdown(md).length;
  if (antal) toast(`Fetching ${antal} image${antal === 1 ? '' : 's'}…`);

  medIndlejredeBilleder(md).then((r) => {
    if (!skrivToFlavours(md, r.html)) {
      toast(`Could not copy ${hvad.toLowerCase()} here. `
        + 'Use “Show as markdown” and Select all.');
      return;
    }
    if (r.sprunget) {
      toast(`${hvad} copied with ${r.ialt - r.sprunget} of ${r.ialt} images — `
        + 'the rest were too large to carry.');
    } else {
      const med = antal - r.sprunget;
      toast(antal ? `${hvad} copied with ${med} image${med === 1 ? '' : 's'}.`
        : `${hvad} copied.`);
    }
  }).catch((ex) => toast(udklipsFejl(ex)));
}

/* ================= kopier en note MED billederne (F24) ==================
 *
 * »Er der nogen måde hvor på jeg kan få billeder med hvis jeg fx laver en
 * kopi af en note i markdown for at paste den over i noget andet?«
 * (Andreas, 2026-08-25).
 *
 * ── Hvorfor `sagu:<id>` ikke duer udenfor ─────────────────────────────────
 *
 * Et billede står i noten som `![navn](sagu:<id>)`. Den form er med vilje:
 * en note skal kunne flyttes til wikien eller en eksport uden at billederne
 * dør, så værten oversætter. Men uden for Sagu betyder `sagu:` ingenting, og
 * en absolut adresse ville kræve, at modtageren er logget ind i Sagu.
 *
 * ── Derfor bæres billedet MED ─────────────────────────────────────────────
 *
 * Filerne hentes og lægges i selve teksten som `data:`-adresser. Så er det,
 * man indsætter, selvbærende: det virker i en mail, et dokument eller en
 * anden app, også for en, der aldrig har hørt om Sagu.
 *
 * ── To formater på udklipsholderen, ikke ét ───────────────────────────────
 *
 * `text/html` med rigtige `<img>` for de steder, der tager imod formatering
 * (Word, Mail, Notion), og `text/plain` med markdown for de steder, der ikke
 * gør. Modtageren vælger selv; vi gætter ikke.
 *
 * ── Og et loft ────────────────────────────────────────────────────────────
 *
 * `data:` er base64, og det er en tredjedel større end filen. En note med
 * feriebilleder bliver til mange megabyte, og en udklipsholder, der bliver
 * bedt om det, kan gå i stå uden at sige noget. Derfor et loft — og en
 * besked, der siger HVAD man så kan gøre, ikke bare at det ikke gik.
 */
const BILLED_LOFT = 8 * 1024 * 1024;

/**
 * Browserens egen fejl oversat til noget, man kan handle paa.
 *
 * »Failed to execute 'write' on 'Clipboard': Document is not focused« er
 * sandt og ubrugeligt. Den, der laeser det, ved ikke, at kuren er at klikke i
 * vinduet foerst. Oversaettelsen hoerer ÉT sted (RUNE-ERFARINGER, doda v11 -
 * samme regel som doda-broens netvaerksbeskeder).
 */
function udklipsFejl(ex) {
  const m = String((ex && ex.message) || '');
  if (/not focused/i.test(m)) {
    return 'The browser would not hand over the clipboard — click inside the window, then try again.';
  }
  if (/NotAllowedError|denied|permission/i.test(m)) {
    return 'The browser refused access to the clipboard. Allow it for this site, or use Select all.';
  }
  return 'Could not copy. Use Select all and press ⌘C — the images will not come along that way.';
}

/** `![alt](sagu:<id>)` i teksten. Ét sted, så de to formater ser det samme. */
/**
 * Henter notens billeder og giver teksten tilbage med dem indlejret.
 *
 * @returns {{markdown: string, html: string, bytes: number, sprunget: number}}
 */
/**
 * Appens HTML gjort STATISK, saa den kan leve et andet sted.
 *
 * Rendereren skriver til Sagu: et flueben er en `<button role="checkbox">`,
 * fordi man skal kunne trykke paa det. Uden for Sagu er der ingen, der
 * lytter - og maalt paa den rigtige markup var tabet ikke bare en knap, det
 * var ASYMMETRISK:
 *
 *     - [x] afsluttet   ->  »✓ afsluttet«      (tegnet staar i knappen)
 *     - [ ] uafsluttet  ->  »uafsluttet«       (knappen er TOM)
 *
 * Sat ind i Apple Notes ville en tjekliste altsaa tabe præcis de punkter, man
 * ikke er faerdig med - de ville se ud som almindelig tekst. Begge dele
 * skrives derfor om til et tegn, der overlever enhver app.
 *
 * DOM og ikke regexp: markup'en er husets egen, og at laese den med den
 * parser, browseren allerede har, kan ikke komme til at ramme ved siden af et
 * attributnavn eller et linjeskift inde i et tag.
 */
function tilFremmedHtml(html) {
  if (!html) return '';
  const d = document.createElement('div');
  d.innerHTML = html;
  d.querySelectorAll('.tjek-boks').forEach((b) => {
    const tegn = b.getAttribute('aria-checked') === 'true' ? '\u2611 ' : '\u2610 ';
    b.replaceWith(document.createTextNode(tegn));
  });
  return d.innerHTML;
}

async function medIndlejredeBilleder(md) {
  const fundne = saguMarkdown.billederIMarkdown(md);
  const kort = new Map();
  let bytes = 0;
  let sprunget = 0;

  for (const b of fundne) {
    if (kort.has(b.sagu)) continue;
    const url = saguUrl(b.sagu);
    if (!url) { sprunget += 1; continue; }
    try {
      const svar = await fetch(url);
      if (!svar.ok) { sprunget += 1; continue; }
      const blob = await svar.blob();
      // Loftet maales paa det, der ER hentet - ikke paa et gaet. Springes et
      // billede over, bliver dets `sagu:`-adresse staaende, saa noten stadig
      // giver mening for den, der har Sagu.
      if (bytes + blob.size * 1.37 > BILLED_LOFT) { sprunget += 1; continue; }
      const data = await new Promise((ok, nej) => {
        const l = new FileReader();
        l.onload = () => ok(l.result);
        l.onerror = () => nej(new Error('kunne ikke laese'));
        l.readAsDataURL(blob);
      });
      bytes += String(data).length;
      kort.set(b.sagu, data);
    } catch { sprunget += 1; }
  }

  let markdown = md;
  for (const [sagu, data] of kort) {
    // `split`/`join` og ikke `replace` med et moenster: en `data:`-adresse
    // indeholder `$`-tegn, og de ville blive tolket som erstatningsgrupper.
    markdown = markdown.split(sagu).join(data);
  }

  // HTML'en laves af DEN SAMME tekst gennem husets egen renderer, saa de to
  // formater aldrig kan vise noget forskelligt.
  /*
   * HTML'en laves af den OPRINDELIGE markdown - den med `sagu:` i - og
   * billeddataen kommer ind gennem `billedUrl`. Ikke af `markdown` ovenfor.
   *
   * Meldt fra brug to gange (Andreas, 2026-08-25). Rendererens inline-regexp
   * har et loft paa adressen:
   *
   *     /!\[([^\]\n]{0,200})\]\(([^)\s]{1,2000})\)/g
   *
   * 2.000 tegn er rigeligt til en adresse og et fornuftigt vaern mod en
   * regexp, der loeber loebsk. Men et base64-billede paa 252 KB fylder
   * 337.000 tegn, og saa matcher moensteret slet ikke: `![x](data:…)` blev
   * staaende som REN TEKST i HTML'en. Det var praecis det, der kom ud i
   * Apple Notes - ikke fordi udklipsholderen tabte noget, men fordi det, vi
   * lagde paa den, indeholdt markdown'en som tekst.
   *
   * `sagu:<32 hex>` er 37 tegn og gaar aldrig i klemme. Den lange adresse
   * skrives kun UD, som en attribut, og dér er der ingen graense.
   *
   * Bagslag, der staar tilbage: skriver man selv en lang `data:`-adresse i en
   * note, vises den stadig som tekst. Det gaelder ogsaa, hvis man saetter den
   * selvbaerende markdown fra »Show as markdown« ind i Sagu igen.
   */
  let html = '';
  try {
    html = saguMarkdown.render(md, {
      billedUrl: (u) => {
        const data = kort.get(u);
        if (data) return data;
        /*
         * Et billede, loftet sprang over, beholder sin adresse - men den skal
         * vaere ABSOLUT. `saguUrl()` giver `/api/v1/files/<id>`, og en relativ
         * sti betyder ingenting i Apple Notes eller en mail.
         */
        const sti = saguUrl(u);
        return sti ? offentligBase() + sti : null;
      },
      linkUrl: (u) => saguUrl(u) || noteUrl(u),
    }).html;
  } catch { html = ''; }

  return { markdown, html: tilFremmedHtml(html), bytes, sprunget, ialt: kort.size + sprunget };
}

/* ---- p7_udgiv.js ---- */
'use strict';
/* Sagu - at udgive en note som wiki (F6).
 *
 * Ruden er noteskaermens, fordi det er DÉR beslutningen tages: »denne side og
 * dens undersider skal kollegaerne kunne laese«. Listen over alt, der er
 * udgivet, staar i Settings - man skal kunne se hele fladen ét sted uden at
 * gaa gennem alle sine noter.
 *
 * Knappen i vaerktoejsraekken skifter udseende, naar noten ER udgivet. En
 * handling, der aendrer noget, skal efterlade et spor dér, hvor den blev
 * udfoert (RUNE-ERFARINGER, tovo v8) - ellers bliver funktionen meldt som
 * manglende, selv om den virker.
 */

/**
 * Den adresse, et link skal SKRIVES med.
 *
 * `location.origin` er den, browseren tilfaeldigvis staar paa - og Sagu kan
 * naas paa flere paa én gang. Uden valget ville et link, man kopierer fra den
 * ene adresse, sende kollegaen et andet sted hen end et kopieret fra den
 * anden. Tom indstilling = praecis som foer: browserens egen vaert.
 */
function offentligBase() {
  return (state.publicUrl || '').replace(/\/+$/, '') || location.origin;
}

/** Hele adressen. Vaerten er den offentlige; serveren gemmer kun stien. */
function udgivelsesLink(share) {
  return offentligBase() + share.path;
}

/**
 * Udgivelsen for ét maal - eller null. Ét kald, ikke en liste.
 *
 * @param {{slags:'note'|'bog', id:string, titel:string}} maal
 */
async function hentUdgivelse(maal) {
  const felt = maal.slags === 'bog' ? 'notebook' : 'note';
  try {
    const d = await api('GET', `/api/v1/shares?${felt}=${encodeURIComponent(maal.id)}`);
    return (d.shares && d.shares[0]) || null;
  } catch { return null; }
}

function udgivKnapHtml(share) {
  const paa = !!share;
  return `<button class="iconbtn${paa ? ' paa' : ''}" id="udgivBtn"
    aria-pressed="${paa ? 'true' : 'false'}"
    title="${paa ? 'Published on the web — open the settings' : 'Publish on the web'}">${icon('globe', 16)}</button>`;
}

/* ------------------------------------------------------------------ ruden */

/**
 * Udgivelsesruden.
 *
 * @param {{slags:'note'|'bog', id, titel}} [maal] - standard er den aabne note.
 *   En NOTESBOG kan udgives ligesaa vel som en side: et importeret arkiv ER en
 *   bog med sider i, og at kraeve en kunstig forside for at dele den ville
 *   vaere at bede brugeren om at lave om paa sit indhold for appens skyld
 *   (Andreas, 2026-08-21).
 */
async function visUdgivPanel(maal) {
  // `maal && maal.slags`, ikke bare `maal`: bindes funktionen ved et uheld
  // direkte som klik-handler, er argumentet en MouseEvent - den er sand, og
  // saa ville ruden arbejde videre paa et maal uden id. Vagten koster én
  // betingelse og lukker hele fejlklassen.
  const m = (maal && maal.slags) ? maal : (editor.note
    ? { slags: 'note', id: editor.note.id, titel: editor.note.title || 'Untitled' }
    : null);
  if (!m) return;
  const n = m.slags === 'note' && editor.note && editor.note.id === m.id ? editor.note : null;
  const gammel = document.getElementById('udgivPanel');
  if (gammel) { gammel.remove(); return; }

  const host = document.createElement('div');
  host.className = 'modal';
  host.id = 'udgivPanel';
  host.innerHTML = `<div class="modal-kort">
      <div class="modal-top">
        <h2>Publish “${esc(m.titel)}”</h2>
        <button class="iconbtn" id="udgivLuk" aria-label="Close">${icon('luk', 16)}</button>
      </div>
      <div class="modal-krop" id="udgivKrop"><p class="meta saetning">Loading…</p></div>
    </div>`;
  document.body.appendChild(host);

  const luk = () => { host.remove(); document.removeEventListener('keydown', paaTast); };
  const paaTast = (e) => { if (e.key === 'Escape') { e.preventDefault(); luk(); } };
  document.addEventListener('keydown', paaTast);
  host.querySelector('#udgivLuk').addEventListener('click', luk);
  host.addEventListener('click', (e) => { if (e.target === host) luk(); });

  const krop = host.querySelector('#udgivKrop');
  let share = await hentUdgivelse(m);
  // Kortlinket fra qlk (v98) - ét kald, og kun naar qlk er forbundet.
  let kortlink = await hentKortlink(m);
  /*
   * Hvad laeserne ledte efter uden at finde noget.
   *
   * Loggen har ligget der siden F2, men kunne ikke SES nogen steder - og en
   * funktion, man ikke kan se, bliver meldt som manglende (tovo v8). Det er
   * samtidig den bedste indholdsplan en wiki kan faa (docs/regler/wiki.md): listen
   * siger, hvilke sider der mangler.
   */
  let forgaeves = [];
  if (share) {
    try {
      forgaeves = (await api('GET', `/api/v1/search-misses?scope=${share.id}`)).misses || [];
    } catch { /* listen er en tilgift, ikke en forudsaetning */ }
  }

  /** Tegner ruden om ud fra tilstanden. Ét sted, saa de to tilstande ikke driver. */
  function tegn() {
    const qlkHtml = kortlinkHtml(kortlink, share);
    krop.innerHTML = share ? udgivetHtml(share, m, { forgaeves, qlkHtml }) : ikkeUdgivetHtml(m, qlkHtml);
    bind();
    // Knappen i vaerktoejsraekken skal foelge med med det samme - ellers ser
    // man ikke, at noget skete, foer siden tegnes forfra. Og notens eget felt
    // skal rettes med, ellers lyver knappen ved naeste optegning.
    // Kun en NOTE baerer sin udgivelse i sit eget objekt; en bogs staar i
    // traeet og hentes derfra.
    if (n) n.published = share ? { id: share.id, path: share.path, hasPassword: share.hasPassword } : null;
    const knap = document.getElementById('udgivBtn');
    if (knap) {
      knap.classList.toggle('paa', !!share);
      knap.setAttribute('aria-pressed', share ? 'true' : 'false');
    }
  }

  function bind() {
    const q = (id) => krop.querySelector(`#${id}`);

    const udgiv = q('udgivNu');
    if (udgiv) {
      udgiv.addEventListener('click', async () => {
        udgiv.disabled = true;
        try {
          const d = await api('POST', '/api/v1/shares', Object.assign(
            m.slags === 'bog' ? { notebookId: m.id } : { noteId: m.id },
            {
            mode: m.slags === 'bog' ? 'tree' : q('udgivMode').value,
            slug: q('udgivSlug').value.trim() || null,
            password: q('udgivKode').value || null,
            allowSearch: true,
            }));
          share = d.share;
          toast('Published. Anyone with the link can read it.');
          // Et kortlink peger nu paa den offentlige adresse - vis det.
          if (kortlink && kortlink.link) kortlink = await hentKortlink(m);
          tegn();
          // Traeet viser, hvilke boeger der er udgivet - det skal med samme.
          if (m.slags === 'bog') { await hentTrae(); tegnTrae(); }
        } catch (ex) { fejl(ex.message); udgiv.disabled = false; }
      });
    }

    const kopi = q('udgivKopi');
    if (kopi) {
      kopi.addEventListener('click', async () => {
        const felt = q('udgivUrl');
        // Ingen blindgyde: kan udklipsholderen ikke bruges (den kraever et
        // secure context, og panelet naas over http), saa MARKÉR i stedet.
        if (await kopier(udgivelsesLink(share))) { kopi.textContent = 'Copied'; } else if (markerTekst(felt)) {
          kopi.textContent = 'Press ⌘C';
        } else kopi.textContent = 'Could not copy';
        setTimeout(() => { kopi.textContent = 'Copy link'; }, 1600);
      });
    }

    const gemAdresse = q('udgivGemSlug');
    if (gemAdresse) {
      gemAdresse.addEventListener('click', () => saet({ slug: q('udgivSlug2').value.trim() || null }));
    }

    const kodeTil = q('udgivKodeTil');
    if (kodeTil) {
      kodeTil.addEventListener('click', () => {
        const v = q('udgivKodeNy').value;
        if (v.length < 6) { fejl('A wiki password must be at least 6 characters.'); return; }
        saet({ password: v });
      });
    }
    const kodeFra = q('udgivKodeFra');
    if (kodeFra) kodeFra.addEventListener('click', () => saet({ password: null }));

    krop.querySelectorAll('[data-flag]').forEach((el) => {
      el.addEventListener('change', () => saet({ [el.dataset.flag]: el.checked }));
    });

    // v111: den note, en udgivet notesbog starter paa ('' = den genererede oversigt).
    const startside = q('udgivStart');
    if (startside) startside.addEventListener('change', () => saet({ startNoteId: startside.value || null }));

    const mode = q('udgivModeSkift');
    if (mode) mode.addEventListener('change', () => saet({ mode: mode.value }));

    // En koe, man skal lede efter, bliver aldrig toemt. Herfra er der ÉT klik
    // til den (RUNE-ERFARINGER, tovo v8).
    const tilKoe = q('udgivTilKoe');
    if (tilKoe) {
      tilKoe.addEventListener('click', () => {
        luk();
        gaaTil('comments');
      });
    }

    /*
     * En egen knap til at fjerne datoen.
     *
     * `<input type="date">` kan ikke ryddes i Safari - der er ingen kryds, og
     * feltet nulstiller ikke af sig selv. Uden knappen kunne en udgivelse med
     * en udloebsdato aldrig gøres permanent igen (Andreas, 2026-08-21).
     * Browserens egen kontrol er ikke altid en hel kontrol.
     */
    const intet = q('udgivIntetUdloeb');
    if (intet) intet.addEventListener('click', () => saet({ expiresAt: null }));

    const udloeb = q('udgivUdloeb');
    if (udloeb) {
      udloeb.addEventListener('change', () => {
        // Datoen laeses i LOKAL tid paa (aar, maaned, dag) og sendes som
        // sekunder. Aldrig en dato-streng: serveren skal ikke tolke tekst.
        if (!udloeb.value) { saet({ expiresAt: null }); return; }
        const [aa, mm, dd] = udloeb.value.split('-').map(Number);
        saet({ expiresAt: Math.floor(new Date(aa, mm - 1, dd, 23, 59, 59).getTime() / 1000) });
      });
    }

    bindKortlink(krop, m, (ny) => { kortlink = ny; tegn(); });

    const stop = q('udgivStop');
    if (stop) {
      stop.addEventListener('click', async () => {
        if (!confirm('Withdraw this link? Anyone who has it will get "Not found" on their next click.')) return;
        try {
          await api('DELETE', `/api/v1/shares/${share.id}`);
          share = null;
          toast(kortlink && kortlink.link
            ? 'Withdrawn. The short link now leads to the page inside Sagu.'
            : 'Withdrawn. The link is dead from the next click.');
          if (kortlink && kortlink.link) kortlink = await hentKortlink(m);
          tegn();
          if (m.slags === 'bog') { await hentTrae(); tegnTrae(); }
        } catch (ex) { fejl(ex.message); }
      });
    }
  }

  function fejl(besked) {
    const el = krop.querySelector('#udgivFejl');
    if (el) { el.textContent = besked; el.hidden = false; } else toast(besked);
  }

  async function saet(felter) {
    try {
      const d = await api('PATCH', `/api/v1/shares/${share.id}`, felter);
      share = d.share;
      // En ny adresse eller udloebsdato flytter kortlinkets maal.
      if (kortlink && kortlink.link && (felter.slug !== undefined || felter.expiresAt !== undefined)) {
        kortlink = await hentKortlink(m);
      }
      tegn();
    } catch (ex) { fejl(ex.message); }
  }

  tegn();
}

/* ------------------------------------------------------------ de to sider */

function ikkeUdgivetHtml(m, qlkHtml) {
  const erBog = m.slags === 'bog';
  const forslag = (m.titel || 'wiki').toLowerCase()
    .replace(/[æ]/g, 'ae').replace(/[ø]/g, 'oe').replace(/[å]/g, 'aa')
    .replace(/[^a-z0-9-]+/g, '-').replace(/-+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
  return `
    <p class="lead">Put ${erBog ? 'this notebook' : 'this page'} on the web so people without
    an account can read it — the replacement for a Notion site.</p>
    ${erBog
    ? `<p class="meta saetning">Every page in the notebook is published, and the front page
       is a list of what is inside. Pages you add later come along by themselves.</p>`
    : `<label class="field"><span>What to publish</span>
      <select class="input" id="udgivMode">
        <option value="tree">This page and everything under it</option>
        <option value="single">Only this page</option>
      </select></label>`}
    <label class="field"><span>Web address</span>
      <div class="udgiv-adresse"><span class="adressepraefiks">${esc(offentligBase())}/w/</span>
        <input class="input" id="udgivSlug" value="${esc(forslag)}" placeholder="handbook"
          autocomplete="off" spellcheck="false"></div></label>
    <p class="meta saetning">Leave it empty for a long, unguessable address instead.</p>
    <label class="field"><span>Password (optional)</span>
      <input class="input" type="password" id="udgivKode" autocomplete="new-password"
        placeholder="No password — anyone with the link can read"></label>
    <p class="meta saetning">You can add or remove the password later, and the link stays
    the same either way.</p>
    <p class="wfejl" id="udgivFejl" hidden></p>
    <div class="btnrow" style="margin-top:16px">
      <button class="btn primary" id="udgivNu">Publish</button>
    </div>
    ${qlkHtml || ''}`;
}

/*
 * Startsiden for en udgivet notesbog (v111, Andreas 2026-10-08: »nogle gange vil man
 * gerne have den til at starte paa en bestemt note«). Bogens noter i traeets
 * raekkefoelge, indrykket som i sidebaren. En startside, der ikke findes i bogen
 * laengere (flyttet eller slettet), staar som et valg for sig, saa den kan ses og
 * skiftes - wikien selv viser saa oversigten.
 */
function startsideValg(share) {
  const ud = [`<option value="">Overview — search and recent changes</option>`];
  let fundet = false;
  const gren = (note, dybde) => {
    if (note.id === share.startNoteId) fundet = true;
    ud.push(`<option value="${esc(note.id)}"${note.id === share.startNoteId ? ' selected' : ''}>${'\u00a0\u00a0'.repeat(dybde)}${esc(note.title || 'Untitled')}</option>`);
    for (const b of boernAf(note.id, null)) gren(b, dybde + 1);
  };
  for (const n of boernAf(null, share.notebookId)) gren(n, 0);
  if (share.startNoteId && !fundet) ud.push(`<option value="${esc(share.startNoteId)}" selected>(a page that is no longer in this notebook)</option>`);
  return ud.join('');
}

function udgivetHtml(share, m, opt) {
  const o = opt || {};
  const erBog = share.kind === 'notebook';
  const url = udgivelsesLink(share);
  const dato = share.expiresAt
    ? new Date(share.expiresAt * 1000).toISOString().slice(0, 10) : '';
  return `
    <div class="udgiv-link">
      <input class="input" id="udgivUrl" value="${esc(url)}" readonly>
      <button class="btn" id="udgivKopi">Copy link</button>
      <a class="btn" href="${esc(share.path)}/" target="_blank" rel="noopener">Open</a>
    </div>
    <p class="meta saetning">${share.hasPassword
    ? 'Password protected. Visitors are asked for it before they see anything.'
    : 'Open — anyone with the link can read it. No account needed.'}
      ${share.views ? ` · read ${share.views} time${share.views === 1 ? '' : 's'}` : ' · not read yet'}</p>
    ${o.qlkHtml || ''}

    <h3 class="udgiv-hoved">What is published</h3>
    ${erBog
    ? `<p class="meta saetning">The whole notebook — every page in it, including ones you add later.</p>
      <label class="field"><span>Start page</span>
        <select class="input" id="udgivStart">${startsideValg(share)}</select></label>
      <p class="meta saetning">What readers see when they open the wiki's address. The overview is
      the search and what changed lately; pick a page to start on that instead — the search and
      the list of changes are still at the bottom of every page.</p>`
    : `<label class="field"><span>Scope</span>
      <select class="input" id="udgivModeSkift">
        <option value="tree"${share.mode === 'tree' ? ' selected' : ''}>This page and everything under it</option>
        <option value="single"${share.mode === 'single' ? ' selected' : ''}>Only this page</option>
      </select></label>`}
    <label class="switch"><input type="checkbox" data-flag="allowSearch"
      ${share.allowSearch ? 'checked' : ''}><span>Let readers search the wiki</span></label>
    ${share.allowSearch ? `
      <label class="switch"><input type="checkbox" data-flag="showTags"
        ${share.showTags ? 'checked' : ''}><span>Show the tags readers can click</span></label>
      <p class="meta saetning">A list of the tags used on the published pages, under
      »On this page«. A click — or <code>#tag</code> in the search field — shows the pages
      with that tag.</p>` : ''}
    <label class="switch"><input type="checkbox" data-flag="allowIndex"
      ${share.allowIndex ? 'checked' : ''}><span>Let search engines find it</span></label>
    <p class="meta saetning">Off means the page asks not to be indexed. A password-protected
    page is never indexed, whatever this says.</p>

    <h3 class="udgiv-hoved">Comments</h3>
    <label class="switch"><input type="checkbox" data-flag="allowComments"
      ${share.allowComments ? 'checked' : ''}><span>Let readers comment and suggest edits</span></label>
    ${share.allowComments ? `
      <label class="switch"><input type="checkbox" data-flag="moderateComments"
        ${share.moderateComments ? 'checked' : ''}><span>Read them before they appear</span></label>
      <p class="meta saetning">Readers have no account, so comments wait in your queue by default.
      Anything with a link waits either way.</p>
      ${share.pendingComments
    ? `<p class="udgiv-venter"><button class="linkbtn" id="udgivTilKoe">${share.pendingComments}
        ${share.pendingComments === 1 ? 'comment is' : 'comments are'} waiting to be read</button></p>`
    : '<p class="meta saetning">Nothing is waiting right now.</p>'}` : ''}

    <h3 class="udgiv-hoved">Address</h3>
    <div class="udgiv-adresse">
      <span class="adressepraefiks">${esc(offentligBase())}/w/</span>
      <input class="input" id="udgivSlug2" value="${esc(share.slug || '')}"
        placeholder="unguessable address in use" autocomplete="off" spellcheck="false">
      <button class="btn" id="udgivGemSlug">Save</button>
    </div>
    <p class="meta saetning">Changing this breaks links your colleagues already have.
    Turning the password on or off does not.</p>

    <h3 class="udgiv-hoved">Password</h3>
    ${share.hasPassword
    ? `<div class="btnrow">
         <input class="input" type="password" id="udgivKodeNy" placeholder="New password" autocomplete="new-password">
         <button class="btn" id="udgivKodeTil">Change</button>
         <button class="btn ghost" id="udgivKodeFra">Remove password</button>
       </div>
       <p class="meta saetning">Changing it signs out everyone who typed the old one.</p>`
    : `<div class="btnrow">
         <input class="input" type="password" id="udgivKodeNy" placeholder="At least 6 characters" autocomplete="new-password">
         <button class="btn" id="udgivKodeTil">Add a password</button>
       </div>
       <p class="meta saetning">The link stays exactly the same — bookmarks keep working.</p>`}

    <h3 class="udgiv-hoved">Expiry</h3>
    <div class="btnrow">
      <input class="input" type="date" id="udgivUdloeb" value="${esc(dato)}"
        aria-label="Stops working after" style="max-width:200px">
      ${dato ? '<button class="btn ghost" id="udgivIntetUdloeb">Never expire</button>' : ''}
    </div>
    <p class="meta saetning">${dato
    ? 'It stops working on that day. »Never expire« removes the date again.'
    : 'No expiry — it keeps working until you withdraw it.'}</p>

    ${o.forgaeves && o.forgaeves.length ? `<h3 class="udgiv-hoved">Looked for, not found</h3>
      <ul class="meta saetning" style="margin:0;padding-left:18px">
        ${o.forgaeves.slice(0, 8).map((m) => `<li>“${esc(m.term)}”${m.n > 1 ? ` — ${m.n} times` : ''}</li>`).join('')}
      </ul>
      <p class="meta saetning">What readers searched for here and got nothing. It is the
      shortest list of pages your wiki is missing.</p>` : ''}

    ${share.topPages && share.topPages.length ? `<h3 class="udgiv-hoved">Most read</h3>
      <ul class="meta saetning" style="margin:0;padding-left:18px">
        ${share.topPages.map((s) => `<li>${esc(s.title || 'Untitled')} — ${s.views}</li>`).join('')}
      </ul>
      <p class="meta saetning">Counts only. Sagu does not record who read what.</p>` : ''}

    <p class="wfejl" id="udgivFejl" hidden></p>
    <div class="btnrow" style="margin-top:18px">
      <button class="btn ghost danger" id="udgivStop">Withdraw this link</button>
    </div>`;
}

/* ------------------------------------------- kortlink og QR (v98) ------ */

/*
 * Kortlinket fra qlk - til en udgivet side ELLER en, der ikke er det.
 *
 * Er siden udgivet, peger kortlinket paa den offentlige adresse; ellers paa
 * den interne (`#note-<id>`), som kun ejeren kan aabne. Stoppes udgivelsen,
 * peger det SAMME kortlink paa den interne igen - en trykt QR-kode doer
 * aldrig (kontrakten qlk-sagu, beslutning 3). Koden staar i qlk; Sagu
 * gemmer kun, hvilken kode der hoerer til hvilken side.
 *
 * Noeglen til qlk forlader aldrig serveren. Billedet hentes gennem Sagu
 * (`/api/v1/qlk/qr/<kode>.svg`), saa PNG'en kan tegnes af et billede fra
 * SAMME oprindelse - et fremmed billede goer et canvas ulaeseligt.
 */

/** `{link, connected}` - eller null, naar qlk ikke er forbundet. */
async function hentKortlink(maal) {
  if (!state.qlk || !state.qlk.connected) return null;
  const kind = maal.slags === 'bog' ? 'notebook' : 'note';
  try {
    return await api('GET', `/api/v1/qlk/link?kind=${kind}&id=${encodeURIComponent(maal.id)}`);
  } catch (ex) {
    return { link: null, connected: true, staleReason: ex.message };
  }
}

/** Adressen uden `https://` - det er den, man laeser hoejt eller skriver af. */
function kortVist(url) {
  return String(url || '').replace(/^https?:\/\//, '');
}

function kortlinkTal(l) {
  if (l.clicks === null && l.scans === null) return '';
  const k = l.clicks || 0;
  const sk = l.scans || 0;
  return `${k} click${k === 1 ? '' : 's'} · ${sk} scan${sk === 1 ? '' : 's'}`;
}

function kortlinkHtml(d, share) {
  if (!d) return '';
  const l = d.link;
  const hoved = '<h3 class="udgiv-hoved">Short link &amp; QR code</h3>';
  if (!l) {
    return `${hoved}
    <p class="meta saetning">${share
    ? 'A short link to the published page, and a QR code for it — made in qlk.'
    : 'The page is not published, so the short link opens it inside Sagu, where only you can '
      + 'read it. Publish it later, and the same link and QR code lead to the published page.'}</p>
    <div class="udgiv-adresse">
      <input class="input" id="qlkKode" placeholder="Short code — empty picks one"
        autocomplete="off" spellcheck="false" style="max-width:240px">
      <button class="btn" id="qlkLav">Make a short link</button>
    </div>
    <p class="wfejl" id="qlkFejl"${d.staleReason ? '' : ' hidden'}>${esc(d.staleReason || '')}</p>`;
  }
  const tal = kortlinkTal(l);
  const filnavn = `${l.code}.svg`;
  return `${hoved}
    <div class="udgiv-link">
      <input class="input" id="qlkUrl" value="${esc(l.shortUrl)}" readonly>
      <button class="btn" id="qlkKopi">Copy</button>
    </div>
    <p class="meta saetning">${l.public
    ? 'Leads to the published page.'
    : 'Leads to the page inside Sagu — only you can open it. Publish the page, and the same '
      + 'link leads to the published one.'}${tal ? ` · ${esc(tal)}` : ''}${l.pending
    ? ' · qlk is being updated' : ''}</p>
    <div class="qlk-qr">
      <img src="${esc(l.qrUrl)}" alt="QR code for ${esc(kortVist(l.shortUrl))}" width="148">
      <div class="btnrow">
        <a class="btn" href="${esc(l.qrUrl)}" download="${esc(filnavn)}">Download SVG</a>
        <button class="btn" id="qlkPng" data-kode="${esc(l.code)}">Download PNG</button>
        ${l.editUrl ? `<a class="btn" href="${esc(saguMarkdown.sikkerUrl(l.editUrl) || '')}"
          target="_blank" rel="noopener">Customize in qlk</a>` : ''}
      </div>
    </div>
    <p class="wfejl" id="qlkFejl"${d.staleReason ? '' : ' hidden'}>${esc(d.staleReason
    ? `Showing what qlk last said — ${d.staleReason}` : '')}</p>`;
}

/**
 * PNG'en tegnes i browseren af SVG'en - ingen rute mere paa serveren, og
 * intet kald til qlk. 1024 px er nok til et tryk; hvid baggrund, fordi en
 * gennemsigtig QR-kode paa en moerk flade ikke kan scannes.
 */
async function hentKortlinkPng(e) {
  const knap = e.currentTarget;
  const kode = knap.dataset.kode;
  const img = new Image();
  img.src = `/api/v1/qlk/qr/${encodeURIComponent(kode)}.svg`;
  try {
    await img.decode();
    const b = 1024;
    const h = img.naturalWidth && img.naturalHeight
      ? Math.round(b * (img.naturalHeight / img.naturalWidth)) : b;
    const c = document.createElement('canvas');
    c.width = b;
    c.height = h;
    const g = c.getContext('2d');
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, b, h);
    g.drawImage(img, 0, 0, b, h);
    const blob = await new Promise((ok) => c.toBlob(ok, 'image/png'));
    if (!blob) throw new Error('The browser could not make the PNG.');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${kode}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  } catch (ex) {
    toast(ex && ex.message ? ex.message : 'Could not make the PNG.');
  }
}

function bindKortlink(krop, maal, nyTilstand) {
  const q = (id) => krop.querySelector(`#${id}`);
  const lav = q('qlkLav');
  if (lav) {
    lav.addEventListener('click', async () => {
      lav.disabled = true;
      lav.textContent = 'Making…';
      const fejlEl = q('qlkFejl');
      try {
        const kode = q('qlkKode').value.trim();
        const d = await api('POST', '/api/v1/qlk/link', Object.assign(
          { kind: maal.slags === 'bog' ? 'notebook' : 'note', id: maal.id },
          kode ? { code: kode } : {}));
        toast(d.created ? 'Short link made in qlk.' : 'Found the short link qlk already had.');
        nyTilstand({ link: d, connected: true });
      } catch (ex) {
        if (fejlEl) { fejlEl.textContent = ex.message; fejlEl.hidden = false; } else toast(ex.message);
        lav.disabled = false;
        lav.textContent = 'Make a short link';
      }
    });
  }
  const kopi = q('qlkKopi');
  if (kopi) {
    kopi.addEventListener('click', async () => {
      const felt = q('qlkUrl');
      if (await kopier(felt.value)) kopi.textContent = 'Copied';
      else if (markerTekst(felt)) kopi.textContent = 'Press ⌘C';
      else kopi.textContent = 'Could not copy';
      setTimeout(() => { kopi.textContent = 'Copy'; }, 1600);
    });
  }
  const png = q('qlkPng');
  if (png) png.addEventListener('click', hentKortlinkPng);
}

/* ------------------------------------------------- listen i Settings ----- */

async function udgivelsesListeHtml() {
  let shares = [];
  try { shares = (await api('GET', '/api/v1/shares')).shares; } catch { /* vist som tom */ }
  /*
   * Kortlinkene med klik og scanninger - ÉT kald for hele listen, ikke ét pr.
   * raekke (v98). Kolonnen findes kun, naar qlk er forbundet.
   */
  let kort = null;
  if (shares.length && state.qlk && state.qlk.connected) {
    try {
      kort = new Map(((await api('GET', '/api/v1/qlk/links')).links || [])
        .map((l) => [`${l.kind}:${l.id}`, l]));
    } catch { kort = new Map(); }
  }
  if (!shares.length) {
    return `<p class="meta saetning">Nothing is published yet. Open a note and use the
      globe in its toolbar — the page and everything under it becomes a wiki
      your colleagues can read without an account.</p>`;
  }
  return `<div class="tablewrap"><table class="data">
    <thead><tr><th>Page</th><th>Address</th>${kort ? '<th>Short link</th>' : ''}<th>Access</th><th class="num">Reads</th><th></th></tr></thead>
    <tbody>${shares.map((s) => `<tr>
      <td><button class="linkknap" data-udgivnote="${esc(s.noteId)}">${esc(s.noteTitle || 'Untitled')}</button>
        ${s.mode === 'single' ? '<span class="meta"> · single page</span>' : ''}</td>
      <td><a href="${esc(s.path)}/" target="_blank" rel="noopener">${esc(s.path)}</a></td>
      ${kort ? `<td>${kortlinkCelle(kort.get(`${s.kind}:${s.kind === 'notebook' ? s.notebookId : s.noteId}`))}</td>` : ''}
      <td>${s.hasPassword ? 'Password' : 'Open'}${s.expiresAt
    ? ` · until ${esc(new Date(s.expiresAt * 1000).toISOString().slice(0, 10))}` : ''}</td>
      <td class="num">${s.views}</td>
      <td style="text-align:right"><button class="btn ghost danger"
        data-udgivstop="${esc(s.id)}">Withdraw</button></td>
    </tr>`).join('')}</tbody></table></div>`;
}

/** Kortlink og tal i én celle. Ingen raekke i qlk = en streg. */
function kortlinkCelle(l) {
  if (!l) return '<span class="adressepraefiks">—</span>';
  const tal = kortlinkTal(l);
  return `<a href="${esc(saguMarkdown.sikkerUrl(l.shortUrl) || '')}" target="_blank"
    rel="noopener">${esc(kortVist(l.shortUrl))}</a>${tal ? `<div class="meta">${esc(tal)}</div>` : ''}`;
}

function bindUdgivelsesListe() {
  document.querySelectorAll('[data-udgivnote]').forEach((el) => {
    el.addEventListener('click', () => aabnNote(el.dataset.udgivnote));
  });
  document.querySelectorAll('[data-udgivstop]').forEach((el) => {
    el.addEventListener('click', async () => {
      if (!confirm('Withdraw this link? Anyone who has it will get "Not found" on their next click.')) return;
      try {
        await api('DELETE', `/api/v1/shares/${el.dataset.udgivstop}`);
        toast('Withdrawn.');
        const host = document.getElementById('udgivListe');
        if (host) { host.innerHTML = await udgivelsesListeHtml(); bindUdgivelsesListe(); }
      } catch (ex) { toast(ex.message); }
    });
  });
}

/* ---- p8_kommentar.js ---- */
/*
 * F7 - kommentarer i appen.
 *
 * To flader, og de svarer paa hver sit spoergsmaal:
 *
 *  - **Under noten:** samtalen om DENNE side. Traade i ét niveau, som i
 *    Notion.
 *  - **Skaermen »Comments«:** alt, der venter paa mig, paa tvaers af noter.
 *    Det er F7's »notifikation« - et tal i navigationen og en liste, man kan
 *    gaa til. En funktion, man ikke kan SE, findes ikke for brugeren
 *    (RUNE-ERFARINGER, tovo v8), og en moderationskoe, man skal lede efter,
 *    er en koe, der aldrig bliver tømt.
 *
 * Kommentarteksten renderes med den SAMME markdown-renderer som noterne, men
 * med krogene slaaet fra: en kommentar maa ikke kunne pege paa en
 * vedhaeftning eller en anden note med en `sagu:`-adresse. Og `noFoelg`
 * saetter `nofollow ugc` paa links - en kommentar er fremmed indhold, ogsaa
 * naar den staar i ens egen app.
 */

const kom = {
  noteId: null,
  liste: [],
  svarPaa: null,
  redigerer: null,
  henter: false,
};

/** Hentes kun, naar en note er aaben. Kommentarer er ikke en del af noten. */
async function hentKommentarer(noteId) {
  kom.henter = true;
  try {
    const r = await api('GET', `/api/v1/notes/${noteId}/comments`);
    kom.noteId = noteId;
    kom.liste = r.comments || [];
  } catch (ex) {
    kom.liste = [];
    throw ex;
  } finally {
    kom.henter = false;
  }
}

function kommentarTekst(raa) {
  return saguMarkdown.render(String(raa || ''), {
    billedUrl: () => null,
    linkUrl: () => null,
    noFoelg: true,
  }).html;
}

function komDato(sek) {
  const d = new Date(sek * 1000);
  const i_dag = new Date();
  const samme = d.toDateString() === i_dag.toDateString();
  return samme
    ? d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
    : d.toISOString().slice(0, 10);
}

function komStatusMaerke(c) {
  if (c.status === 'pending') return '<span class="kom-maerke venter">waiting</span>';
  if (c.status === 'rejected') return '<span class="kom-maerke afvist">rejected</span>';
  return '';
}

/**
 * »fra tovo« - hvor kommentaren kom ind ad.
 *
 * Uden det staar der bare "Andreas" paa baade det, Andreas selv skrev i
 * Sagu, og det en anden app skrev gennem hans noegle: samme navn, to helt
 * forskellige situationer. Navnet er noeglens eget, saa Sagu behoever ikke
 * at kende de apps, der taler med den.
 *
 * Ét sted, fordi to visninger tegner en kommentar (traaden og
 * moderationskoeen) - og to kopier ville drive fra hinanden.
 */
function komKilde(c) {
  return c.via ? `<span class="kom-maerke kilde">from ${esc(c.via)}</span>` : '';
}

function komHtml(c, svarene) {
  const svar = (svarene || []).filter((x) => x.parentId === c.id);
  const egen = !c.guest && state.user && c.author === state.user.username;
  const redigerer = kom.redigerer === c.id;
  return `<li class="kom${c.status === 'published' ? '' : ' daempet'}" data-kom="${esc(c.id)}">
    <div class="kom-top">
      <span class="kom-navn">${esc(pentBruger(c.author))}</span>
      ${c.guest ? '<span class="kom-maerke gaest">guest</span>' : ''}
      ${komKilde(c)}
      ${c.kind === 'suggestion' ? '<span class="kom-maerke forslag">suggested edit</span>' : ''}
      ${komStatusMaerke(c)}
      <time>${esc(komDato(c.createdAt))}</time>
      ${c.edited ? '<span class="meta">· edited</span>' : ''}
    </div>
    ${redigerer
    ? `<div class="kom-ret">
         <textarea class="kom-felt" data-ret="${esc(c.id)}" rows="3">${esc(c.body)}</textarea>
         <div class="kom-knapper">
           <button class="btn primary" data-gemret="${esc(c.id)}">Save</button>
           <button class="btn" data-afbrydret="1">Cancel</button>
         </div>
       </div>`
    : `<div class="note-body kom-krop">${kommentarTekst(c.body)}</div>`}
    <div class="kom-handlinger">
      ${c.parentId ? '' : `<button class="linkbtn" data-svar="${esc(c.id)}">Reply</button>`}
      ${egen && !redigerer ? `<button class="linkbtn" data-ret="${esc(c.id)}">Edit</button>` : ''}
      ${c.status === 'pending' ? `<button class="linkbtn" data-godkend="${esc(c.id)}">Approve</button>
        <button class="linkbtn" data-afvis="${esc(c.id)}">Reject</button>` : ''}
      ${c.status === 'rejected' ? `<button class="linkbtn" data-godkend="${esc(c.id)}">Publish anyway</button>` : ''}
      <button class="linkbtn fare" data-slet="${esc(c.id)}">Delete</button>
    </div>
    ${kom.svarPaa === c.id ? komSkrivHtml(c.id) : ''}
    ${svar.length ? `<ul class="kom-svar">${svar.map((x) => komHtml(x, [])).join('')}</ul>` : ''}
  </li>`;
}

function komSkrivHtml(svarPaa) {
  return `<div class="kom-skriv">
    <textarea class="kom-felt" id="komFelt" rows="${svarPaa ? 2 : 3}"
      placeholder="${svarPaa ? 'Your reply…' : 'Add a comment. Markdown works here.'}"></textarea>
    <div class="kom-knapper">
      <button class="btn primary" id="komSend">${svarPaa ? 'Reply' : 'Comment'}</button>
      ${svarPaa ? '<button class="btn" data-afbrydsvar="1">Cancel</button>' : ''}
      <span class="meta saetning">⌘↵ sends</span>
    </div>
  </div>`;
}

/** Afsnittet under noten. */
function kommentarerHtml() {
  const top = kom.liste.filter((c) => !c.parentId);
  const venter = kom.liste.filter((c) => c.status === 'pending').length;
  /*
   * »N waiting« staar paa SELVE knappen, ikke inde i det foldede.
   *
   * En kommentar, der venter paa moderering, er det eneste her, man skal
   * REAGERE paa. Laa maerket bag foldningen, ville et foldet afsnit skjule
   * netop den oplysning, foldningen ellers er harmloes for.
   */
  return `<section class="kommentarer" id="kommentarer">
    <details class="bilagfold"${bilagAabent(BILAG_KOM) ? ' open' : ''}>
      <summary><span class="bilag-navn">Comments</span>
        ${kom.liste.length ? `<span class="group-count">${kom.liste.length}</span>` : ''}
        ${venter ? `<span class="kom-maerke venter">${venter} waiting</span>` : ''}</summary>
      ${top.length
    ? `<ul class="kom-liste">${top.map((c) => komHtml(c, kom.liste)).join('')}</ul>`
    : '<p class="meta saetning">No comments yet.</p>'}
      ${kom.svarPaa ? '' : komSkrivHtml(null)}
    </details>
  </section>`;
}

/**
 * Tegner KUN kommentarafsnittet om.
 *
 * En fuld optegning af noten ville lukke en aaben blok i editoren og flytte
 * rullepositionen - altsaa straffe brugeren for at have skrevet en kommentar
 * (samme regel som afkrydsningsfelterne i F3).
 */
function tegnKommentarer() {
  const host = document.getElementById('kommentarer');
  if (!host) return;
  host.outerHTML = kommentarerHtml();
  bindKommentarer();
}

async function sendKommentar(tekst, svarPaa) {
  const body = String(tekst || '').trim();
  if (!body) return;
  const r = await api('POST', `/api/v1/notes/${kom.noteId}/comments`,
    { body, parentId: svarPaa || undefined });
  kom.liste = r.comments || [];
  kom.svarPaa = null;
  tegnKommentarer();
  genindlaesTaellere();
}

function bindKommentarer() {
  const host = document.getElementById('kommentarer');
  if (!host) return;
  bindBilagsfold(host, BILAG_KOM);

  const felt = host.querySelector('#komFelt');
  const send = host.querySelector('#komSend');
  if (send && felt) {
    send.addEventListener('click', () => sendKommentar(felt.value, kom.svarPaa).catch(visFejl));
    // ⌘↵ paa FELTET selv, ikke paa "den primaere knap i det aabne vindue":
    // en genvej, der leder efter den vigtigste knap, kan ikke se forskel paa
    // at gemme og at svare (RUNE-ERFARINGER, doda v31).
    felt.addEventListener('keydown', (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        sendKommentar(felt.value, kom.svarPaa).catch(visFejl);
      }
      // Uden den her boblede hvert tastetryk op til notens egne genveje.
      e.stopPropagation();
    });
  }

  host.querySelectorAll('[data-svar]').forEach((el) => el.addEventListener('click', () => {
    kom.svarPaa = el.dataset.svar;
    kom.redigerer = null;
    tegnKommentarer();
    const f = document.getElementById('komFelt');
    if (f) f.focus();
  }));
  host.querySelectorAll('[data-afbrydsvar]').forEach((el) => el.addEventListener('click', () => {
    kom.svarPaa = null;
    tegnKommentarer();
  }));
  host.querySelectorAll('[data-ret]').forEach((el) => {
    if (el.tagName === 'TEXTAREA') return;
    el.addEventListener('click', () => { kom.redigerer = el.dataset.ret; kom.svarPaa = null; tegnKommentarer(); });
  });
  host.querySelectorAll('[data-afbrydret]').forEach((el) => el.addEventListener('click', () => {
    kom.redigerer = null;
    tegnKommentarer();
  }));
  host.querySelectorAll('[data-gemret]').forEach((el) => el.addEventListener('click', async () => {
    const id = el.dataset.gemret;
    const f = host.querySelector(`textarea[data-ret="${id}"]`);
    try {
      const r = await api('PATCH', `/api/v1/comments/${id}`, { body: f.value });
      kom.liste = r.comments || [];
      kom.redigerer = null;
      tegnKommentarer();
    } catch (ex) { visFejl(ex); }
  }));
  host.querySelectorAll('[data-godkend]').forEach((el) => el.addEventListener('click',
    () => saetKomStatus(el.dataset.godkend, 'published')));
  host.querySelectorAll('[data-afvis]').forEach((el) => el.addEventListener('click',
    () => saetKomStatus(el.dataset.afvis, 'rejected')));
  host.querySelectorAll('[data-slet]').forEach((el) => el.addEventListener('click', async () => {
    // En sletning tager svarene med - sig det, foer den sker.
    const c = kom.liste.find((x) => x.id === el.dataset.slet);
    const svar = kom.liste.filter((x) => x.parentId === el.dataset.slet).length;
    if (!window.confirm(svar
      ? `Delete this comment and its ${svar} ${svar === 1 ? 'reply' : 'replies'}?`
      : `Delete ${c && c.guest ? `the comment from ${c.author}` : 'your comment'}?`)) return;
    try {
      const r = await api('DELETE', `/api/v1/comments/${el.dataset.slet}`);
      kom.liste = r.comments || [];
      tegnKommentarer();
      genindlaesTaellere();
    } catch (ex) { visFejl(ex); }
  }));
}

async function saetKomStatus(id, status) {
  try {
    const r = await api('PATCH', `/api/v1/comments/${id}`, { status });
    kom.liste = r.comments || [];
    tegnKommentarer();
    genindlaesTaellere();
  } catch (ex) { visFejl(ex); }
}

function visFejl(ex) {
  toast(ex && ex.message ? ex.message : 'Something went wrong.');
}

/* ------------------------------------------------ skaermen »Comments« */

const komKoe = { status: 'pending', liste: [] };

async function sideKommentarer() {
  const r = await api('GET', `/api/v1/comments?status=${komKoe.status}`);
  komKoe.liste = r.comments || [];
  const FANER = [
    ['pending', 'Waiting'],
    ['published', 'Published'],
    ['rejected', 'Rejected'],
  ];
  return `<div class="card">
    <div class="fanerakke">${FANER.map(([id, navn]) => `
      <button class="btn${komKoe.status === id ? ' primary' : ''}" data-fane="${id}">${navn}${
  id === 'pending' && r.pending ? ` (${r.pending})` : ''}</button>`).join('')}</div>
    ${komKoe.liste.length ? `<ul class="kom-liste koe">${komKoe.liste.map((c) => `
      <li class="kom" data-kom="${esc(c.id)}">
        <div class="kom-top">
          <span class="kom-navn">${esc(pentBruger(c.author))}</span>
          ${c.guest ? '<span class="kom-maerke gaest">guest</span>' : ''}
      ${komKilde(c)}
          ${c.kind === 'suggestion' ? '<span class="kom-maerke forslag">suggested edit</span>' : ''}
          <time>${esc(komDato(c.createdAt))}</time>
          <button class="linkbtn" data-aabn="${esc(c.noteId)}">on “${esc(c.noteTitle)}”</button>
        </div>
        <div class="note-body kom-krop">${kommentarTekst(c.body)}</div>
        <div class="kom-handlinger">
          ${c.status !== 'published' ? `<button class="linkbtn" data-godkendkoe="${esc(c.id)}">Approve</button>` : ''}
          ${c.status !== 'rejected' ? `<button class="linkbtn" data-afviskoe="${esc(c.id)}">Reject</button>` : ''}
          <button class="linkbtn fare" data-sletkoe="${esc(c.id)}">Delete</button>
        </div>
      </li>`).join('')}</ul>`
    : `<p class="meta saetning">${komKoe.status === 'pending'
      ? 'Nothing is waiting. Comments from your published pages land here first.'
      : 'Nothing here.'}</p>`}
  </div>`;
}

function bindKommentarSide() {
  document.querySelectorAll('[data-fane]').forEach((el) => el.addEventListener('click', async () => {
    komKoe.status = el.dataset.fane;
    await tegnSide();
  }));
  // At gaa til noten er hele pointen med koeen: man skal kunne se, hvad
  // kommentaren staar TIL, foer man godkender den.
  document.querySelectorAll('[data-aabn]').forEach((el) => el.addEventListener('click',
    () => aabnNote(el.dataset.aabn)));
  const opdater = async (id, felter) => {
    try {
      await api('PATCH', `/api/v1/comments/${id}`, felter);
      await tegnSide();
      genindlaesTaellere();
    } catch (ex) { visFejl(ex); }
  };
  document.querySelectorAll('[data-godkendkoe]').forEach((el) => el.addEventListener('click',
    () => opdater(el.dataset.godkendkoe, { status: 'published' })));
  document.querySelectorAll('[data-afviskoe]').forEach((el) => el.addEventListener('click',
    () => opdater(el.dataset.afviskoe, { status: 'rejected' })));
  document.querySelectorAll('[data-sletkoe]').forEach((el) => el.addEventListener('click', async () => {
    if (!window.confirm('Delete this comment for good?')) return;
    try {
      await api('DELETE', `/api/v1/comments/${el.dataset.sletkoe}`);
      await tegnSide();
      genindlaesTaellere();
    } catch (ex) { visFejl(ex); }
  }));
}

/**
 * Opdaterer tallet i navigationen uden at tegne hele siden om.
 *
 * Uden det staar »3 waiting« i sidebaren, efter man har godkendt dem alle -
 * og et tal, der lyver, er vaerre end intet tal (RUNE-ERFARINGER, Sagu).
 */
async function genindlaesTaellere() {
  try {
    const st = await api('GET', '/api/v1/state');
    state.counts = st.counts || state.counts;
    const nav = document.querySelector('.nav-item[data-view="comments"]');
    if (!nav) return;
    const antal = state.counts.pendingComments || 0;
    const gammel = nav.querySelector('.nav-count');
    if (gammel) gammel.remove();
    if (antal) nav.insertAdjacentHTML('beforeend', `<span class="nav-count">${antal}</span>`);
  } catch { /* et tal, der ikke kunne opdateres, er ikke vaerd at raabe op om */ }
}

/* ==================================================== doda (F8) ========= */

/*
 * Opgaverne, en note har sendt til doda.
 *
 * Ruden bor sammen med kommentarerne, fordi de to svarer paa det samme
 * spoergsmaal: hvad er der SKET omkring den her side. Og ligesom dem hentes
 * de, naar noten aabnes - aldrig pr. optegning. Rundturen gennem tunnelen er
 * ~150 ms, og en note med fem opgaver ville vaere naesten et sekund, hvor der
 * ikke sker noget (RUNE-ERFARINGER, doda v27).
 */

const dodaState = { noteId: null, opgaver: [], connected: false, gammel: null };

async function hentDodaOpgaver(noteId, tving) {
  const r = await api('GET', `/api/v1/notes/${noteId}/tasks${tving ? '?refresh=1' : ''}`);
  dodaState.noteId = noteId;
  dodaState.opgaver = r.tasks || [];
  dodaState.connected = !!r.connected;
  dodaState.gammel = r.staleReason || null;
}

/** dodas statusord, som de skal LAESES. */
function dodaStatusTekst(s) {
  return {
    inbox: 'in the inbox', next: 'next action', waiting: 'waiting for', someday: 'someday',
    done: 'done', dropped: 'dropped', deleted: 'deleted in doda',
  }[s] || s;
}

function dodaOpgaverHtml() {
  if (!dodaState.connected && !dodaState.opgaver.length) return '';
  const aabne = dodaState.opgaver.filter((t) => t.status !== 'done' && t.status !== 'dropped'
    && t.status !== 'deleted');
  /*
   * Tallet paa knappen kan vaere GAMMELT, og saa skal knappen sige det.
   *
   * Er broen nede, staar listen stille - det er med vilje (en bro, der bliver
   * tom, naar den anden ende er nede, ligner en bro, der har mistet noget).
   * Men foldes afsnittet sammen, er tallet det eneste, man ser, og et tal
   * uden forbehold er et tal, man tror paa. Maerket foelger derfor MED op paa
   * `summary`, praecis som »N waiting« goer ved kommentarerne.
   */
  return `<section class="dodaopgaver" id="dodaOpgaver">
    <details class="bilagfold"${bilagAabent(BILAG_DODA) ? ' open' : ''}>
      <summary><span class="bilag-navn">Tasks in doda</span>
        ${dodaState.opgaver.length
    ? `<span class="group-count">${aabne.length}/${dodaState.opgaver.length}</span>` : ''}
        ${dodaState.gammel ? '<span class="kom-maerke venter">not fresh</span>' : ''}</summary>
    ${dodaState.gammel
    ? `<p class="meta saetning">Showing what doda last said — ${esc(dodaState.gammel)}</p>` : ''}
    ${dodaState.opgaver.length
    ? `<ul class="doda-liste">${dodaState.opgaver.map((t) => `
      <li class="doda-opgave${t.status === 'done' || t.status === 'dropped' ? ' udfoert' : ''}">
        ${t.status === 'deleted' || t.status === 'dropped'
    /*
     * Slettet eller droppet i doda: intet flueben.
     *
     * En afkrydsning ville love, at man kan hente den tilbage herfra, og det
     * kan man ikke - `uncomplete` giver en slettet opgave tilbage til doda,
     * ikke til papirkurven. En knap, der ikke kan holde sit loefte, er vaerre
     * end ingen knap.
     */
    ? '<span class="doda-tjek tom"></span>'
    : `<button class="doda-tjek" data-doda="${esc(t.dodaId)}"
        aria-pressed="${t.status === 'done' ? 'true' : 'false'}"
        title="${t.status === 'done' ? 'Put it back in doda' : 'Mark it done in doda'}"
        aria-label="${t.status === 'done' ? 'Put it back in doda' : 'Mark it done in doda'}"
        >${t.status === 'done' ? icon('tjek', 14) : ''}</button>`}
        ${t.url
    /*
     * Titlen er et LINK til opgaven i doda - i en ny fane.
     *
     * Uden `_blank` ville man forlade noten for at kigge paa opgaven, og saa
     * skulle man finde tilbage. De to apps er to steder, man arbejder
     * samtidig; det ene maa ikke koste det andet.
     *
     * Er der ingen forbindelse, er der ingen adresse - og saa staar titlen
     * som ren tekst i stedet for som et link, der ikke fører nogen steder hen.
     */
    /*
     * `sikkerUrl` OGSAA her, selv om serveren allerede har renset.
     *
     * `doda_url` kan kun saettes til en http(s)-oprindelse (`rensOffentligUrl`),
     * saa adressen ER sikker naar den kommer. Men en href, der skrives ud af
     * data, skal gaa gennem husets hvidliste dér, hvor den skrives - ellers
     * afhaenger sikkerheden af, at man husker den anden ende. Reglen skal
     * kunne SES paa stedet.
     */
    ? `<a class="doda-titel doda-link" href="${esc(saguMarkdown.sikkerUrl(t.url) || '')}"
        target="_blank" rel="noopener" title="Open in doda">${esc(t.title)}</a>`
    : `<span class="doda-titel">${esc(t.title)}</span>`}
        <span class="kom-maerke doda-status ${esc(t.status)}">${esc(dodaStatusTekst(t.status))}</span>
      </li>`).join('')}</ul>`
    : '<p class="meta saetning">Nothing sent yet.</p>'}
    <div class="kom-skriv">
      <input class="input" id="dodaFelt" placeholder="Send a task to doda — #context @project !tomorrow"
        autocomplete="off">
      <div class="kom-knapper">
        <button class="btn" id="dodaSend">Send to doda</button>
        ${dodaState.opgaver.length
    ? '<button class="linkbtn" id="dodaOpfrisk">Check doda now</button>' : ''}
      </div>
    </div>
    </details>
  </section>`;
}

function tegnDodaOpgaver() {
  const host = document.getElementById('dodaOpgaver');
  if (!host) return;
  host.outerHTML = dodaOpgaverHtml();
  bindDodaOpgaver();
}

function bindDodaOpgaver() {
  const host = document.getElementById('dodaOpgaver');
  if (!host) return;
  bindBilagsfold(host, BILAG_DODA);
  const felt = host.querySelector('#dodaFelt');
  const send = host.querySelector('#dodaSend');
  if (send && felt) {
    const gaa = async () => {
      const t = felt.value.trim();
      if (!t) { toast('Write what the task should say.'); return; }
      felt.value = '';
      await sendOpgaveTilDoda(t);
    };
    send.addEventListener('click', gaa);
    felt.addEventListener('keydown', (e) => {
      // Enter sender. Feltet er ét felt med ét formaal - og tastetrykket maa
      // ikke boble op til notens egne genveje.
      if (e.key === 'Enter') { e.preventDefault(); gaa(); }
      e.stopPropagation();
    });
  }
  /*
   * Fluebenet skifter opgavens tilstand i DODA - ikke bare her.
   *
   * Knappen laases, mens kaldet er undervejs. Uden det kan man naa at trykke
   * to gange, og saa staar der »done« ét sted og »next« et andet, indtil
   * naeste opfriskning retter det - og imens tror man, at appen tog fejl.
   */
  host.querySelectorAll('[data-doda]').forEach((el) => {
    el.addEventListener('click', async () => {
      if (el.disabled) return;
      el.disabled = true;
      const faerdig = el.getAttribute('aria-pressed') === 'true';
      try {
        const r = await api('POST', `/api/v1/notes/${dodaState.noteId}/tasks/${el.dataset.doda}`,
          { done: !faerdig });
        dodaState.opgaver = r.tasks || dodaState.opgaver;
        tegnDodaOpgaver();
        toast(r.message || 'Done.');
      } catch (ex) {
        toast(ex.message);
        el.disabled = false;
      }
    });
  });

  const opfrisk = host.querySelector('#dodaOpfrisk');
  if (opfrisk) {
    opfrisk.addEventListener('click', async () => {
      opfrisk.textContent = 'Checking…';
      try {
        await hentDodaOpgaver(dodaState.noteId, true);
        tegnDodaOpgaver();
      } catch (ex) { toast(ex.message); }
    });
  }
}

/*
 * Kig efter, naar man KOMMER TILBAGE til Sagu.
 *
 * Den almindelige gang er: send en opgave, skift til doda, luk den, skift
 * tilbage. Uden det her skulle man vente paa det naeste opfrisknings-vindue
 * eller finde »Check doda now« - og indtil da staar opgaven som aaben, hvilket
 * ligner en bro, der ikke virker.
 *
 * Der er en bund paa 10 sekunder: springer man frem og tilbage mellem to
 * faner, skal det ikke blive til et kald hver gang.
 */
let sidsteDodaKig = 0;
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState !== 'visible') return;
  if (!state.user || state.view !== 'note' || !editor.note) return;
  if (!dodaState.connected || dodaState.noteId !== editor.note.id) return;
  if (Date.now() - sidsteDodaKig < 10000) return;
  sidsteDodaKig = Date.now();
  try {
    await hentDodaOpgaver(editor.note.id, true);
    tegnDodaOpgaver();
  } catch { /* doda kan vaere nede - raekkerne staar der stadig */ }
});

/* ============================== kortlinks i noten (qlk, v98) ============ */

/*
 * »Short links in this note«: klik og scanninger for de qlk-kortlinks, der
 * STAAR i notens tekst.
 *
 * Hentes, naar noten aabnes - aldrig pr. optegning - og kun, naar teksten
 * overhovedet naevner kortlinkenes vaert. Serveren cacher tallene et minut,
 * saa et hurtigt spring frem og tilbage ikke bliver til et kald til qlk hver
 * gang. Afsnittet staar ikke der, hvis noten ingen kortlinks har.
 */
const BILAG_QLK = 'bilag:qlk';
const qlkNote = { noteId: null, links: [], gammel: null };

/** Naevner teksten kortlinkenes vaert? Afgjort i browseren - intet kald. */
function harKortlinks(tekst) {
  const b = state.qlk && state.qlk.connected ? String(state.qlk.shortBase || '') : '';
  return !!b && String(tekst || '').includes(`${b}/`);
}

async function hentKortlinksINoten(note) {
  qlkNote.noteId = note.id;
  qlkNote.links = [];
  qlkNote.gammel = null;
  if (!harKortlinks(note.body)) return;
  const r = await api('GET', `/api/v1/notes/${note.id}/qlk`);
  if (qlkNote.noteId !== note.id) return;
  qlkNote.links = r.links || [];
  qlkNote.gammel = r.staleReason || null;
}

function kortlinksINotenHtml() {
  if (!qlkNote.links.length && !qlkNote.gammel) return '';
  return `<section class="dodaopgaver" id="qlkINoten">
    <details class="bilagfold"${bilagAabent(BILAG_QLK) ? ' open' : ''}>
      <summary><span class="bilag-navn">Short links in this note</span>
        ${qlkNote.links.length ? `<span class="group-count">${qlkNote.links.length}</span>` : ''}
        ${qlkNote.gammel ? '<span class="kom-maerke venter">not fresh</span>' : ''}</summary>
    ${qlkNote.gammel ? `<p class="meta saetning">qlk did not answer — ${esc(qlkNote.gammel)}</p>` : ''}
    <ul class="doda-liste">${qlkNote.links.map((l) => `
      <li class="doda-opgave">
        <a class="doda-titel doda-link" href="${esc(saguMarkdown.sikkerUrl(l.shortUrl) || '')}"
          target="_blank" rel="noopener" title="${esc(l.url)}">${esc(kortVist(l.shortUrl))}${
  l.title ? ` — ${esc(l.title)}` : ''}</a>
        <span class="kom-maerke qlk-tal">${esc(kortlinkTal(l))}</span>
      </li>`).join('')}</ul>
    </details>
  </section>`;
}

function bindKortlinksINoten() {
  const host = document.getElementById('qlkINoten');
  if (host) bindBilagsfold(host, BILAG_QLK);
}

/* ==================== markér en linje -> en opgave i doda (F16) ========= */

/*
 * Markeringen er allerede en beslutning.
 *
 * Man streger den linje under, der er noget, der skal GØRES — og så er
 * afstanden til en opgave ét tryk. Alternativet er at markere, kopiere, rulle
 * ned til feltet og sætte ind, og den vej tager man ikke, når man har travlt.
 *
 * ── Det, der gør det svært på en telefon ──────────────────────────────────
 *
 * iOS viser sin egen menu (Kopiér, Slå op…) oven på markeringen, og en tap et
 * hvilket som helst sted RYDDER markeringen. Derfor to ting:
 *
 *  - knappen lægger sig OVER markeringen, ikke under, hvor systemets egen
 *    menu står,
 *  - og den lytter på `mousedown`/`touchstart` med `preventDefault`, så
 *    markeringen stadig er der, når vi skal læse den. Bruger man `click`,
 *    er teksten væk, inden handleren kører.
 */

let dodaMarkKnap = null;

function skjulDodaMark() {
  if (dodaMarkKnap) { dodaMarkKnap.remove(); dodaMarkKnap = null; }
  document.querySelectorAll('.vt-doda').forEach((x) => x.remove());
}

/** Markeringen som ÉN linje. En opgave er en linje, ikke et afsnit. */
function markeringSomOpgave() {
  /*
   * **Det åbne redigeringsfelt tæller MED.**
   *
   * Første udgave sprang over, når et afsnit stod som rå markdown, med
   * begrundelsen »dér markerer man for at rette«. Det var forkert: at klikke
   * ind i teksten og trække hen over en linje er den mest almindelige måde at
   * markere noget i en note — og så var knappen umulig at få frem i praksis
   * (Andreas, 2026-08-21, anden gang på samme funktion).
   *
   * Og `window.getSelection()` kan ikke se en markering inde i et
   * `<textarea>`: den har sin egen `selectionStart`/`selectionEnd`. Uden det
   * her ville teksten være tom, selv om man kunne se den markeret.
   */
  const felt = document.getElementById('blokFelt');
  if (felt && felt.selectionStart !== felt.selectionEnd) {
    const raa = felt.value.slice(felt.selectionStart, felt.selectionEnd);
    const tekst = raa.replace(/\s+/g, ' ').trim();
    if (tekst.length < 2) return null;
    const r = felt.getBoundingClientRect();
    /*
     * Placeringen er et SKØN, ikke en måling: linjenummeret gange
     * linjehøjden. Et ombrudt afsnit rykker den lidt, men knappen skal bare
     * være i nærheden af det, man markerede - og alternativet (rigtige
     * markørkoordinater i et textarea) kræver en skyggekopi af hele feltet.
     */
    const linje = felt.value.slice(0, felt.selectionStart).split('\n').length - 1;
    const lh = parseFloat(getComputedStyle(felt).lineHeight) || 22;
    const top = r.top + (linje * lh) - felt.scrollTop;
    /*
     * `bottom` skal MED. Knappen placeres under markeringen, og et
     * skoennet rect uden en underkant ville give `undefined` - og en knap,
     * der lander i skaermens hjoerne. Linjehoejden ER underkanten her:
     * skoennet er én linje, ikke et omraade.
     */
    return {
      tekst: tekst.slice(0, 500),
      afkortet: tekst.length > 500,
      iFelt: true,
      rect: { left: r.left, width: r.width, top, bottom: top + lh },
    };
  }

  const s = window.getSelection();
  if (!s || s.isCollapsed || !s.rangeCount) return null;
  const tekst = String(s.toString() || '').replace(/\s+/g, ' ').trim();
  if (tekst.length < 2) return null;

  // Markeringen skal ligge inde i NOTEN. En markering i en kommentar eller i
  // sidebaren er ikke det, knappen handler om.
  const krop = document.getElementById('noteBody');
  if (!krop) return null;
  const r = s.getRangeAt(0);
  if (!krop.contains(r.commonAncestorContainer)) return null;

  return { tekst: tekst.slice(0, 500), afkortet: tekst.length > 500, rect: r.getBoundingClientRect() };
}

/** Markeringen -> en doda-opgave. Fælles for den svævende knap og linjens. */
async function sendMarkeringTilDoda(e) {
  e.preventDefault();
  e.stopPropagation();
  const nu = markeringSomOpgave();
  skjulDodaMark();
  if (!nu) return;
  if (nu.afkortet) toast('That was long — the first 500 characters became the task.');
  await sendOpgaveTilDoda(nu.tekst);
  // Ryd markeringen, saa knappen ikke straks melder sig igen. I et
  // tekstfelt betyder det at laegge markoeren ved markeringens slutning -
  // `removeAllRanges` roerer ikke et textarea.
  const felt2 = document.getElementById('blokFelt');
  if (nu.iFelt && felt2) {
    felt2.setSelectionRange(felt2.selectionEnd, felt2.selectionEnd);
  } else {
    const s = window.getSelection();
    if (s) s.removeAllRanges();
  }
}

function visDodaMark() {
  // Der stod en vagt her mod det åbne redigeringsfelt. Den er væk med vilje -
  // se markeringSomOpgave(): det er netop dér, man markerer.
  if (!dodaState.connected) { skjulDodaMark(); return; }

  const m = markeringSomOpgave();
  if (!m) { skjulDodaMark(); return; }

  /*
   * Paa en telefon: IND i vaerktoejslinjen i bunden, ikke svaevende
   * (Andreas, 2026-12-08, skaermbillede fra iPhone).
   *
   * Med tastaturet oppe staar linjen lige over det, og iOS lægger sin egen
   * Klip/Kopier-menu over markeringen og haandtagene under den. Der er ikke
   * en plads tilbage til en svaevende knap, der ikke daekker enten
   * markeringen, et haandtag eller linjen - den landede oven paa ordet, man
   * havde markeret. Som foerste knap i linjen daekker den ingenting.
   */
  /*
   * Og paa en computer: OGSAA ind i vaerktoejslinjen, naar der staar en
   * (Andreas, 2026-12-10, skaermbillede). Den svaevende knap stod for sig
   * selv lige under markeringen og daekkede linkboblen og teksten under -
   * mens linjen lige over havde plads til én knap mere. Den svaevende knap
   * er nu kun noedudgangen, naar ingen linje er fremme.
   */
  const vtLinje = [...document.querySelectorAll('#blokVaerktoej, #tabelBar')]
    .find((el) => { const r = el.getBoundingClientRect(); return r.width && r.height; });
  if (vtLinje) {
    if (dodaMarkKnap) { dodaMarkKnap.remove(); dodaMarkKnap = null; }
    if (!vtLinje.querySelector('.vt-doda')) {
      document.querySelectorAll('.vt-doda').forEach((x) => x.remove());
      const k = document.createElement('button');
      k.type = 'button';
      k.tabIndex = -1;
      k.className = 'vt-knap vt-tekst vt-doda';
      k.title = 'Send the selection to doda as a task';
      k.innerHTML = `${icon('tjek', 14)}<span>doda</span>`;
      k.addEventListener('mousedown', sendMarkeringTilDoda);
      k.addEventListener('touchstart', sendMarkeringTilDoda, { passive: false });
      const skel = document.createElement('span');
      skel.className = 'vt-skel vt-doda-skel vt-doda';
      skel.setAttribute('aria-hidden', 'true');
      vtLinje.insertBefore(skel, vtLinje.firstChild);
      vtLinje.insertBefore(k, skel);
      vtLinje.scrollLeft = 0;
      // Linjen blev bredere - staar den svaevende ved markoeren, skal den
      // maales og placeres igen, saa den ikke stikker ud over kanten.
      if (vtLinje.classList.contains('dok-vaerktoej') && !vtLinje.classList.contains('bund')
        && typeof placerDokVaerktoejVedMarkoer === 'function') placerDokVaerktoejVedMarkoer();
    }
    return;
  }
  document.querySelectorAll('.vt-doda').forEach((x) => x.remove());

  if (!dodaMarkKnap) {
    dodaMarkKnap = document.createElement('button');
    dodaMarkKnap.className = 'mark-knap';
    dodaMarkKnap.type = 'button';
    dodaMarkKnap.innerHTML = `${icon('tjek', 15)}<span>Send to doda</span>`;
    // `mousedown`/`touchstart` og ikke `click`: et klik ville rydde
    // markeringen, FØR vi når at læse den.
    dodaMarkKnap.addEventListener('mousedown', sendMarkeringTilDoda);
    dodaMarkKnap.addEventListener('touchstart', sendMarkeringTilDoda, { passive: false });
    document.body.appendChild(dodaMarkKnap);
  }

  /*
   * UNDER markeringen (Andreas, 18-09-2026).
   *
   * Den laa over, og det var forkert ét bestemt sted: markerer man i et
   * AABENT redigeringsfelt, staar formateringslinjen lige over feltet - og
   * knappen lagde sig oven paa den. Man kunne altsaa ikke goere det, man
   * lige havde markeret, til kodetekst, fed eller et link, fordi knappen,
   * der tilbyder at sende det til doda, daekkede knapperne der gor det.
   *
   * Under markeringen daekker den hoejst den naeste linje TEKST, og den kan
   * man rulle eller klikke sig fri af. En daekket vaerktoejslinje er derimod
   * en funktion, der ikke findes, saa laenge markeringen staar.
   *
   * Er der ikke plads under - markerer man nederst i vinduet - laegger den
   * sig over i stedet. Formateringslinjen er langt vaek der, saa den gamle
   * placering er stadig den rigtige noedudgang.
   */
  const b = dodaMarkKnap.getBoundingClientRect();
  const bredde = b.width || 150;
  const hoejde = b.height || 36;
  const luft = 8;
  const x = Math.min(Math.max(luft, m.rect.left + (m.rect.width - bredde) / 2),
    window.innerWidth - bredde - luft);

  const under = m.rect.bottom + luft;
  const erPlads = under + hoejde <= window.innerHeight - luft;
  /*
   * Til sidst klemmes den ind i vinduet UANSET hvad.
   *
   * Uden det kunne knappen lande uden for skaermen, naar markeringen selv er
   * rullet ud af syne - og en knap, man ikke kan se, er den samme fejl som en
   * knap, der daekker noget. Den gamle placering havde et `Math.max(8, …)`,
   * der gjorde det samme; det maatte ikke forsvinde med omlaegningen.
   */
  const klem = (v) => Math.min(Math.max(luft, v), Math.max(luft, window.innerHeight - hoejde - luft));
  let y = klem(erPlads ? under : m.rect.top - hoejde - luft);
  let xx = x;

  /*
   * Noedudgangen »over markeringen« ramte ALLIGEVEL vaerktoejslinjen
   * (Andreas, 2026-12-01): en lang markering, der fortsaetter ned under
   * vinduet, har ingen plads under sig - og lige over dens foerste linje
   * staar dokumentets vaerktoejslinje. Saa kontrollerer vi til sidst mod
   * linjen selv (og tabellens): rammer knappen den, flyttes den ind UNDER
   * linjen - oven paa det markerede, som man kan se forbi - eller til
   * hoejre for den, hvis der ikke er plads under.
   */
  const linje = [...document.querySelectorAll('#blokVaerktoej, #tabelBar')]
    .map((el) => el.getBoundingClientRect())
    .find((l) => l.width && l.height);
  const rammer = (px, py) => linje && px < linje.right + luft && px + bredde > linje.left - luft
    && py < linje.bottom + luft && py + hoejde > linje.top - luft;
  if (rammer(xx, y)) {
    const nedenunder = linje.bottom + luft;
    if (nedenunder + hoejde <= window.innerHeight - luft) y = nedenunder;
    else if (linje.right + luft + bredde <= window.innerWidth - luft) xx = linje.right + luft;
    else y = klem(linje.top - hoejde - luft);
  }

  dodaMarkKnap.style.left = `${Math.round(xx)}px`;
  dodaMarkKnap.style.top = `${Math.round(y)}px`;
}

/*
 * `selectionchange` er den ENESTE hændelse, der fyrer for alle måderne at
 * markere på: mus, tastatur, langt tryk på en telefon og systemets egne
 * håndtag. `mouseup` alene ville virke på en computer og ingen andre steder.
 *
 * Den fyrer til gengæld under hele trækket, så den skal forsinkes — ellers
 * hopper knappen rundt, mens man stadig markerer.
 */
let dodaMarkTimer = null;
document.addEventListener('selectionchange', () => {
  clearTimeout(dodaMarkTimer);
  dodaMarkTimer = setTimeout(() => {
    if (state.view !== 'note') { skjulDodaMark(); return; }
    visDodaMark();
  }, 220);
});
// Ruller siden, står knappen det forkerte sted. Så er det bedre, den går væk.
// Kun den SVAEVENDE knap: den i bundlinjen staar, hvor den staar, og paa en
// telefon ruller siden af sig selv, naar tastaturet kommer op.
window.addEventListener('scroll', () => {
  if (dodaMarkKnap) { dodaMarkKnap.remove(); dodaMarkKnap = null; }
}, { passive: true });

/* ---- p9_guide.js ---- */
/*
 * F9 - siden om API'et og iPhone-genvejene.
 *
 * ── Hvorfor den findes ────────────────────────────────────────────────────
 *
 * En noegle er ubrugelig uden en opskrift. Man kan se, at der ER et API, men
 * ikke hvad man skriver i Shortcuts' »Get Contents of URL« - og saa bliver
 * funktionen meldt som manglende, selv om den virker (RUNE-ERFARINGER,
 * tovo v8: en funktion, man ikke kan SE, findes ikke for brugeren).
 *
 * ── Reglen, siden er skrevet efter ────────────────────────────────────────
 *
 * **En hjaelpetekst er en kravspecifikation** (doda v9/v35/v38). Hver eneste
 * linje herunder svarer til noget, der er DAEKKET AF EN TEST i
 * `tests/api.test.mjs` - de fire veje ind, `to=today`, `?date=`,
 * `notebook=<navn>`, `#maerke`, `?format=md`, `changes` med slettede id'er, og
 * hele scope-matricen. Bliver et endepunkt lavet om, skal linjen her med i
 * samme ombaering; ellers staar der en funktion, appen ikke har.
 *
 * Adressen skrives med `offentligBase()` - den samme, udgivelsesruden bruger.
 * Ellers ville en opskrift, man kopierer fra én adresse, pege et andet sted
 * hen end en, man kopierer fra en anden (DESIGN.md §15).
 */

/** Ét sted: adressen, opskrifterne skrives med. */
function apiBase() {
  return offentligBase();
}

/**
 * En opskrift.
 *
 * `felter` er præcis dét, der skal staa i Shortcuts' »Get Contents of URL« -
 * i den raekkefoelge, felterne staar dér. Alt andet er stoej for den, der
 * sidder med telefonen i haanden.
 */
function opskriftHtml(o) {
  return `<div class="opskrift">
    <h3>${esc(o.navn)}</h3>
    <p class="lead">${o.hvorfor}</p>
    <table class="data opskrift-felter"><tbody>
      ${o.felter.map(([navn, vaerdi]) => `<tr>
        <th>${esc(navn)}</th>
        <td><code>${esc(vaerdi)}</code></td></tr>`).join('')}
    </tbody></table>
    ${o.noter ? `<p class="meta saetning">${o.noter}</p>` : ''}
  </div>`;
}

function sideApi() {
  const b = apiBase();
  const OPSKRIFTER = [
    {
      navn: 'Send text to Sagu',
      hvorfor: 'One field and a button. The first line becomes the title, the rest becomes the note.',
      felter: [
        ['URL', `${b}/api/v1/capture`],
        ['Method', 'POST'],
        ['Headers', 'Authorization: Bearer sagu_…'],
        ['Request Body', 'JSON — one key, <code>text</code>, with the Shortcut Input as its value'],
      ],
      noter: 'A <strong>capture</strong> key is enough: it can put something new in and '
        + 'read nothing at all. Lose the phone, and it cannot be used to pull your archive. '
        + 'The answer carries a <code>message</code> field you can show as it is.',
    },
    {
      navn: 'Put it in today\'s note',
      hvorfor: 'Gathers the day\'s small things in one place, instead of a note per thought.',
      felter: [
        ['URL', `${b}/api/v1/capture?to=today`],
        ['Method', 'POST'],
        ['Headers', 'Authorization: Bearer sagu_…'],
        ['Request Body', 'JSON — one key, <code>text</code>, with the Shortcut Input as its value'],
      ],
      noter: 'The note is named after the date (<code>2026-08-21</code>) and is made the '
        + 'first time you send something. In a different time zone than the server? Send your '
        + 'own day: <code>?to=today&amp;date=</code> with the date from <em>Current Date</em>.',
    },
    {
      navn: 'Add to a note you already have',
      hvorfor: 'A running page — a project, a shopping list, a log — that you add to from '
        + 'your phone during the day.',
      felter: [
        ['URL', `${b}/api/v1/capture?to=NOTE_ID`],
        ['Method', 'POST'],
        ['Headers', 'Authorization: Bearer sagu_…'],
        ['Request Body', 'JSON — one key, <code>text</code>, with the Shortcut Input as its value'],
      ],
      noter: 'The text lands at the <em>bottom</em>; nothing already there is touched. A '
        + '<code>#tag</code> is <strong>added</strong> to the note\'s tags — it does not replace '
        + 'them. The id is the 32 characters at the end of the note\'s address in Sagu. '
        + 'You need a key that may write in that note; a note shared with you for reading '
        + 'answers 404, the same as one that does not exist.',
    },
    {
      navn: 'Add a photo to a note you already have',
      hvorfor: 'A picture of the cabinet straight into the page about the cabinet.',
      felter: [
        ['URL', `${b}/api/v1/capture?to=NOTE_ID&name=foto.jpg`],
        ['Method', 'POST'],
        ['Headers', 'Authorization: Bearer sagu_…'],
        ['Request Body', 'File (Danish: <em>Arkiv</em>) — the Shortcut Input'],
      ],
      noter: 'A picture is the one case where <em>Request Body</em> must be <strong>File</strong> (<em>Arkiv</em>) and not JSON. The image is '
        + 'written in at the bottom and attached to the note. Add <code>&amp;text=</code> if it '
        + 'needs a line above it; without one the picture stands on its own.',
    },
    {
      navn: 'Share an image from the share sheet',
      hvorfor: 'A photo of the cabinet, a whiteboard, a receipt — as a note with the image in it.',
      felter: [
        ['URL', `${b}/api/v1/capture?name=foto.jpg&text=Skabet%20i%20kaelderen`],
        ['Method', 'POST'],
        ['Headers', 'Authorization: Bearer sagu_…'],
        ['Request Body', 'File (Danish: <em>Arkiv</em>) — the Shortcut Input'],
      ],
      noter: 'Again <strong>File</strong> (<em>Arkiv</em>), not JSON. The image becomes '
        + 'an attachment and is written into the note. Add <code>&amp;to=today</code> to put it '
        + 'in today\'s note instead.',
    },
    {
      navn: 'Save a link from the share sheet',
      hvorfor: 'A page worth keeping — press Share, pick the shortcut, and it is a note. '
        + 'The title becomes the note\'s title, the address its first line.',
      felter: [
        ['URL', `${b}/api/v1/capture?notebook=Reading`],
        ['Method', 'POST'],
        ['Headers', 'Authorization: Bearer sagu_…'],
        ['Request Body', 'JSON — one key, <code>text</code>, with the Text action as its value'],
      ],
      noter: 'Two actions. First a <strong>Text</strong> action holding the page name on line one '
        + 'and the address on line two — from Safari, <em>Get Details of Safari Web Page</em> gives '
        + 'you the name; from anywhere else the Shortcut Input is the address, and that becomes the '
        + 'title. Then <em>Get Contents of URL</em> with the fields above. In the shortcut\'s '
        + 'settings, turn on <strong>Show in Share Sheet</strong> and let it accept '
        + '<em>URLs</em> and <em>Safari web pages</em>. '
        + 'Drop <code>?notebook=</code> to leave it outside a notebook, or add a '
        + '<code>#tag</code> to the end of the first line.',
    },
    {
      navn: 'Add a link to one running list',
      hvorfor: 'A reading list, a list of tickets — one note that grows, instead of a note per link.',
      felter: [
        ['URL', `${b}/api/v1/capture?to=NOTE_ID`],
        ['Method', 'POST'],
        ['Headers', 'Authorization: Bearer sagu_…'],
        ['Request Body', 'JSON — <code>text</code> = <code>- [name](address)</code>'],
      ],
      noter: 'Send it as a <strong>list item</strong> and Sagu continues the list instead of '
        + 'starting a new one, so the note stays one growing list however many you add. '
        + 'Anything that is not a list item is added as its own paragraph, as before. '
        + 'The id is under the note\'s <strong>…</strong> menu → <em>Copy the note ID</em>.',
    },
    {
      navn: 'Save the page itself, not just the link',
      hvorfor: 'The text as well, so it is still readable when the page is gone or behind a login.',
      felter: [
        ['URL', `${b}/api/v1/capture?notebook=Reading`],
        ['Method', 'POST'],
        ['Headers', 'Authorization: Bearer sagu_…'],
        ['Request Body', 'JSON — <code>text</code> = the article text'],
      ],
      noter: 'Put <em>Get Article from Web Page</em> before the call and feed its text into a '
        + '<strong>Text</strong> action: page name, then the address, then the article. '
        + 'It is plain text, not markdown — headings and lists do not survive the trip. '
        + 'For a proper conversion use <strong>Save to Sagu</strong> under Settings; that is the '
        + 'same job done in a browser, where the page structure is still there to read.',
    },
    {
      navn: 'Get a note as markdown',
      hvorfor: 'To paste into an email, a message, or another program.',
      felter: [
        ['URL', `${b}/api/v1/notes/NOTE_ID?format=md`],
        ['Method', 'GET'],
        ['Headers', 'Authorization: Bearer sagu_…'],
      ],
      noter: 'The answer is plain text — not JSON to dig through. Needs a '
        + '<strong>read</strong> key; a capture key gets a 403.',
    },
    {
      navn: 'Search your notes',
      hvorfor: 'The same search as in the app — filters and all.',
      felter: [
        ['URL', `${b}/api/v1/search?q=vpn+tag:drift`],
        ['Method', 'GET'],
        ['Headers', 'Authorization: Bearer sagu_…'],
      ],
      noter: 'The filters work as they do in the field: <code>tag:</code>, <code>in:</code>, '
        + '<code>updated:&lt;30d</code>, <code>has:code</code>, <code>"a phrase"</code> '
        + 'and <code>-without</code>.',
    },
    {
      navn: 'Keep a copy up to date',
      hvorfor: 'For a program mirroring the archive — it is told what was deleted, too.',
      felter: [
        ['URL', `${b}/api/v1/changes?since=0`],
        ['Method', 'GET'],
        ['Headers', 'Authorization: Bearer sagu_…'],
      ],
      noter: 'The answer has a <code>now</code> field. Keep it, and send it as <code>since</code> '
        + 'next time. <code>deleted</code> holds the ids of what is gone — without them a copy '
        + 'collects ghosts.',
    },
  ];

  return `
  <h2>What a key may do</h2>
  <div class="card">
    <div class="tablewrap"><table class="data">
      <thead><tr><th>Scope</th><th>Can</th><th>Cannot</th></tr></thead>
      <tbody>
        <tr><td><code>capture</code></td><td>Add new notes, images and <strong>comments</strong></td>
          <td><strong>Read nothing at all</strong></td></tr>
        <tr><td><code>read</code></td><td>Read and search</td><td>Write anything</td></tr>
        <tr><td><code>link</code></td><td>Read, search and add</td><td>Change or delete</td></tr>
        <tr><td><code>full</code></td><td>Everything above, and change and delete</td>
          <td>Make keys, change your password, or touch server settings</td></tr>
      </tbody>
    </table></div>
    <p class="meta saetning">A <strong>comment</strong> counts as capture, not as writing:
    it is something new beside the note, not a change to it — the same distinction the app
    itself makes, where a page shared with you for reading can still be commented on.
    Adding to the note's own text is different and needs a key that may write in it.
    A capture key gets no reply beyond »done«: a write-only door must not become a way to
    read.</p>
    <p class="meta saetning">No key can make another key or change your password — not even
    <code>full</code>. Otherwise one leaked key would be enough to give itself permanent
    access, or to lock you out of your own app. A key is revoked the moment you remove it
    in Settings; there is no cache to clear.</p>
  </div>

  <h2>The four ways to send text</h2>
  <div class="card">
    <p class="lead">A shortcut has one text field and no patience. <code>/api/v1/capture</code>
    therefore takes the text however it arrives:</p>
    <div class="tablewrap"><table class="data">
      <tbody>
        <tr><th>JSON</th><td><code>{"text": "Ny router i skabet"}</code></td></tr>
        <tr><th>Form</th><td><code>text=Ny+router+i+skabet</code></td></tr>
        <tr><th>Plain text</th><td>the body, with no Content-Type at all</td></tr>
        <tr><th>In the address</th><td><code>?text=Ny%20router</code></td></tr>
      </tbody>
    </table></div>
    <p class="meta saetning"><code>?to=</code> decides <em>where</em> it lands: nothing at all
    makes a new note, <code>today</code> uses today's note, and a <strong>note id</strong>
    adds to that page. The same three work for an image.</p>
    <div class="tablewrap"><table class="data">
      <tbody>
      </tbody>
    </table></div>
    <p class="meta saetning">A <code>#tag</code> in the first line becomes a real tag, exactly
    as it does in the title field — and a web address with a <code>#fragment</code> does not.
    Add <code>?notebook=Drift</code> to file it somewhere; the name works, so a shortcut does
    not have to look up an id.</p>
    <p class="meta saetning"><strong>A web address</strong> is cleaned of tracking
    (<code>utm_…</code>, <code>fbclid</code> and friends) when qlk is connected under
    Settings → Connections: either the whole text is one address, or you send the page's
    address on its own as <code>source</code> — <code>{"text": "…", "source": "https://…"}</code>
    — and only that address is cleaned, wherever it stands in the text. If qlk does not
    answer within a few seconds, it is saved as it was.</p>
  </div>

  <h2>Recipes</h2>
  <div class="card">
    <p class="lead">In Shortcuts: <em>Get Contents of URL</em>. These are the fields, in the
    order they appear there.</p>
    <p class="meta saetning"><strong>Which »Request Body«?</strong> The menu offers exactly three:
    <code>JSON</code>, <code>Form</code> and <code>File</code> — on a Danish iPhone
    <code>JSON</code>, <code>Formular</code> and <code>Arkiv</code>. There is no »Text« entry,
    so pick <strong>JSON</strong> and give it one key called <code>text</code> with your
    Shortcut Input as the value. Do <strong>not</strong> set a Content-Type; Sagu takes the text
    as a JSON field, as form data, as a plain body or as <code>?text=</code> in the address —
    a shortcut with one field just has to work.</p>
    ${OPSKRIFTER.map(opskriftHtml).join('')}
  </div>

  <h2>Connect Claude</h2>
  <div class="card">
    <p class="lead">Sagu speaks <strong>MCP</strong>, so Claude can search your archive and
    write in it — without you pasting a key anywhere.</p>
    <div class="tablewrap"><table class="data">
      <tbody>
        <tr><th>Address</th><td><code>${b}/mcp</code></td></tr>
        <tr><th>In Claude</th><td>Settings → Connectors → Add custom connector</td></tr>
        <tr><th>In Claude Code</th><td><code>claude mcp add --transport http sagu ${b}/mcp</code></td></tr>
      </tbody>
    </table></div>
    <p class="meta saetning">The web client sends you through a consent page here and gets a
    key of its own; Claude Code and Desktop can also just carry a <strong>full</strong> key
    in an <code>Authorization</code> header. Either way the connection shows up under
    Settings → Connected apps, and revoking it cuts the app off at once.</p>
    <p class="meta saetning">Claude sees ten tools, and no more than the key allows: a
    <strong>read</strong> connection cannot even see the ones that write. Publishing a page
    is one of them — it puts the page on the <em>open web</em>, so Claude is told to ask
    first.</p>
    <p class="meta saetning"><strong>Images and files:</strong> Claude asks for an upload
    link to one note and sends the file with <code>curl</code>. The link works once, for 15
    minutes, and the image lands at the end of the note. It needs a Claude that can run
    commands, such as Claude Code — an image pasted into a chat cannot be passed on this
    way.</p>
  </div>

  <h2>When something goes wrong</h2>
  <div class="card">
    <div class="tablewrap"><table class="data">
      <tbody>
        <tr><th>401</th><td>The key is wrong or revoked. Nine times out of ten the
          <code>Authorization</code> value says only <code>Bearer</code> and the key itself
          never made it in — it has to read <code>Bearer sagu_…</code> in full. A key cannot
          be looked up again either: if the list only shows it shortened, make a new one.</td></tr>
        <tr><th>403</th><td>The key is <em>fine</em> — it is just too narrow.
          The message says which scope it has.</td></tr>
        <tr><th>404</th><td>No such note — or it is not yours. The two answer the same,
          so nobody can guess which ids exist.</td></tr>
        <tr><th>413</th><td>Too large, or your file storage is full. The message says which.</td></tr>
        <tr><th>429</th><td>Too many calls with that key. Wait a moment.</td></tr>
      </tbody>
    </table></div>
    <p class="meta saetning">Every error has a machine code and a sentence. A shortcut can show
    the sentence as it is; a program can branch on the code.</p>
  </div>`;
}
