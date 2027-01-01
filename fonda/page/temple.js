// Temple de FONDA-FLEX — repris de docs/box-fonda-design/prototype-temple/socle.html
// (maquette validée par Éric), sans son quiz de démonstration. Chaque carte réussie fait
// tomber une colonne dessinée à la craie ; à la fin du paquet, le fronton tombe et se pose
// (ou se cale de travers) selon les colonnes gagnées. Physique : matter.js 0.19
// (fonda/page/vendor/matter.min.js, copie locale). À chaque impact, toute la page tremble.
//
// Purement décoratif : aucune écriture, aucun événement, aucun lien avec la correction.
// S'il manque quoi que ce soit (canvas, matter.js), le défi continue sans temple.
//
// API : FondaTemple.creer(hote, { places, notionId, cibleSecousse }) ->
//   { colonne(), fronton(), colonnes(), detruire() }
// Fonctions pures (testées sous Node) : emplacements, ordreRemplissage, symbole, amplitude.
(function (racine, fabrique) {
  const api = fabrique(racine);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else racine.FondaTemple = api;
})(typeof window !== 'undefined' ? window : globalThis, function (racine) {
  'use strict';

  // ---------- Géométrie du monde (unités logiques) ----------
  const W = 800, H = 600;
  const SOL = 520;                         // dessus du stylobate
  const COL_W = 72, COL_H = 260;
  const PED_W = 580, ARCH_H = 44, TRI_H = 122;
  const PLACES_MIN = 3, PLACES_MAX = 6;
  const CHUTE = { y: -40, inclin: .015, alea: .01, air: .002, airContact: .04, rebond: .05, frotte: .85, decal: 6 };
  const ABAQUE = { biseau: 10 };           // colonne seule : abaque en pointe (degrés)
  const PAS = 1000 / 60;

  const C = {
    craie: '#FDFDFD',
    ligne: '#31496B',
    tableau: '#1D2F4A',
    accent: { maths: '#7BC4FF', francais: '#F2A7C3' },
  };

  // ---------- Fonctions pures ----------
  function bornerPlaces(n) {
    const v = Math.round(Number(n));
    if (!Number.isFinite(v)) return 5;
    return Math.min(PLACES_MAX, Math.max(PLACES_MIN, v));
  }

  // Abscisses des emplacements, centrées sur le stylobate (96 → 704).
  // 120 unités d'écart jusqu'à 5 places (comme la maquette), 100 pour 6.
  function emplacements(n) {
    const k = bornerPlaces(n);
    const ecart = k <= 5 ? 120 : 100;
    const debut = W / 2 - (ecart * (k - 1)) / 2;
    return Array.from({ length: k }, (_, i) => debut + i * ecart);
  }

  // Du centre vers l'extérieur ; à égalité, la gauche d'abord (5 places : 2, 1, 3, 0, 4).
  function ordreRemplissage(n) {
    const k = bornerPlaces(n);
    const milieu = (k - 1) / 2;
    return Array.from({ length: k }, (_, i) => i)
      .sort((a, b) => (Math.abs(a - milieu) - Math.abs(b - milieu)) || (a - b));
  }

  // Symbole du fronton, lu dans l'identifiant de notion (jamais dans un libellé).
  function symbole(notionId) {
    return typeof notionId === 'string' && notionId.startsWith('fr.')
      ? { texte: '!', matiere: 'francais' }
      : { texte: 'π', matiere: 'maths' };
  }

  // Amplitude du tremblement (px) selon la vitesse d'impact : léger pour une colonne,
  // franc pour le fronton. Toujours borné.
  function amplitude(vitesse, type) {
    const v = Number(vitesse);
    if (!Number.isFinite(v) || v <= 0) return 0;
    if (type === 'fronton') return Math.min(14, Math.max(5, v * 0.9));
    return Math.min(6, Math.max(2, v * 0.3));
  }

  function prng(seed) {
    return () => {
      seed |= 0; seed = seed + 0x6D2B79F5 | 0;
      let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  // ---------- Tracés à la craie ----------
  function trait(pts, r, { w = 2.6, color = C.craie, alpha = .9, j = 1.1 } = {}) {
    const dense = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const [x1, y1] = pts[i], [x2, y2] = pts[i + 1];
      const n = Math.max(1, Math.round(Math.hypot(x2 - x1, y2 - y1) / 9));
      for (let k = 0; k < n; k++) dense.push([x1 + (x2 - x1) * k / n, y1 + (y2 - y1) * k / n]);
    }
    dense.push(pts[pts.length - 1]);
    const bouge = () => dense.map(([x, y]) => [x + (r() - .5) * j, y + (r() - .5) * j]);
    return { a: bouge(), b: bouge(), w, color, alpha };
  }
  const ligne = (x1, y1, x2, y2, r, o) => trait([[x1, y1], [x2, y2]], r, o);
  const rect = (x1, y1, x2, y2, r, o) => trait([[x1, y1], [x2, y1], [x2, y2], [x1, y2], [x1, y1]], r, o);
  function quad(x1, y1, cx, cy, x2, y2, n = 8) {
    const p = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n, u = 1 - t;
      p.push([u * u * x1 + 2 * u * t * cx + t * t * x2, u * u * y1 + 2 * u * t * cy + t * t * y2]);
    }
    return p;
  }

  function vertsColonne(pointe) {
    const hw = COL_W / 2, hy = COL_H / 2;
    const d = pointe ? hw * Math.tan(ABAQUE.biseau * Math.PI / 180) : 0;
    if (pointe) return [{ x: -hw, y: hy }, { x: hw, y: hy }, { x: hw, y: -hy + d }, { x: 0, y: -hy }, { x: -hw, y: -hy + d }];
    return [{ x: -hw, y: hy }, { x: hw, y: hy }, { x: hw, y: -hy }, { x: -hw, y: -hy }];
  }

  function tracerColonne(seed, pointe = false) {
    const r = prng(seed), P = [];
    const hy = COL_H / 2;
    const yAb = -hy, yEch = -hy + 12, yCou = -hy + 28, yBase = hy - 13;
    if (pointe) {
      const d = 36 * Math.tan(ABAQUE.biseau * Math.PI / 180);
      P.push(trait([[-36, yEch], [-36, yAb + d], [0, yAb], [36, yAb + d], [36, yEch], [-36, yEch]], r, { w: 3 }));
    } else P.push(rect(-36, yAb, 36, yEch, r, { w: 3 }));
    P.push(trait(quad(-33, yEch, -31, yEch + 11, -22, yCou - 2), r, { w: 2.8 }));
    P.push(trait(quad(33, yEch, 31, yEch + 11, 22, yCou - 2), r, { w: 2.8 }));
    P.push(ligne(-22, yCou, 22, yCou, r, { w: 2 }));
    P.push(ligne(-21, yCou + 5, 21, yCou + 5, r, { w: 1.6, alpha: .7 }));
    const demi = (y) => { const t = (y - (yCou + 5)) / (yBase - (yCou + 5)); return 20 + 5 * t + 2 * Math.sin(Math.PI * t); };
    const bord = (s) => { const p = []; for (let y = yCou + 5; y <= yBase + .1; y += 18) p.push([s * demi(y), y]); p.push([s * demi(yBase), yBase]); return p; };
    P.push(trait(bord(-1), r, { w: 3 }));
    P.push(trait(bord(1), r, { w: 3 }));
    for (const f of [-.62, -.22, .22, .62]) {
      const p = []; for (let y = yCou + 9; y <= yBase - 3; y += 18) p.push([f * demi(y), y]);
      P.push(trait(p, r, { w: 1.6, alpha: .5, j: .9 }));
    }
    for (let y = yCou + 16; y < yBase - 6; y += 10) {
      const d = demi(y);
      P.push(ligne(d * .45, y + 6, d * .92, y - 2, r, { w: 1.3, alpha: .28, j: .6 }));
    }
    P.push(rect(-31, yBase, 31, hy, r, { w: 2.6 }));
    return P;
  }

  const PED_VERTS = [
    { x: -PED_W / 2, y: 0 }, { x: PED_W / 2, y: 0 }, { x: PED_W / 2, y: -ARCH_H },
    { x: 0, y: -ARCH_H - TRI_H }, { x: -PED_W / 2, y: -ARCH_H },
  ];
  function tracerFronton(seed) {
    const r = prng(seed), P = [], hw = PED_W / 2;
    P.push(trait([[-hw, 0], [hw, 0], [hw, -ARCH_H], [0, -ARCH_H - TRI_H], [-hw, -ARCH_H], [-hw, 0]], r, { w: 3.2 }));
    P.push(ligne(-hw, -20, hw, -20, r, { w: 2 }));
    for (let x = -hw + 30; x < hw - 10; x += 58) {
      P.push(ligne(x, -22, x, -42, r, { w: 1.8, alpha: .75 }));
      P.push(ligne(x + 7, -22, x + 7, -42, r, { w: 1.8, alpha: .75 }));
    }
    const yT = -ARCH_H - 9;
    P.push(trait([[-hw + 44, yT], [hw - 44, yT], [0, -ARCH_H - TRI_H + 18], [-hw + 44, yT]], r, { w: 2, alpha: .7 }));
    return P;
  }

  function tracerSocle(seed) {
    const r = prng(seed);
    return [
      rect(96, SOL, 704, SOL + 16, r, { w: 2.8 }),
      rect(78, SOL + 16, 722, SOL + 32, r, { w: 2.6 }),
      rect(60, SOL + 32, 740, SOL + 48, r, { w: 2.4 }),
    ];
  }

  // ---------- Tremblement de la page ----------
  // Décroissance rapide, directions pseudo-aléatoires ; un impact plus fort remplace un
  // tremblement en cours, un plus faible est ignoré. transform seulement (compositeur).
  function creerSecousse(cible, reduit) {
    let enCours = null, force = 0;
    return function secouer(amp) {
      if (!cible || typeof cible.animate !== 'function' || reduit() || !(amp > 0)) return;
      if (enCours && amp <= force) return;
      if (enCours) { try { enCours.cancel(); } catch { /* rien */ } }
      force = amp;
      const r = prng(Math.round(amp * 1000) + Date.now() % 997);
      const images = [{ transform: 'translate3d(0,0,0)' }];
      const n = 7;
      for (let i = 1; i <= n; i++) {
        const a = amp * Math.pow(1 - i / (n + 1), 1.6);
        const ang = r() * Math.PI * 2;
        images.push({ transform: `translate3d(${(Math.cos(ang) * a).toFixed(2)}px, ${(Math.sin(ang) * a * 0.8).toFixed(2)}px, 0)` });
      }
      images.push({ transform: 'translate3d(0,0,0)' });
      enCours = cible.animate(images, { duration: 260 + amp * 18, easing: 'linear' });
      const fin = () => { enCours = null; force = 0; };
      enCours.onfinish = fin;
      enCours.oncancel = fin;
      if (amp >= 5 && racine.navigator && typeof racine.navigator.vibrate === 'function') {
        try { racine.navigator.vibrate(Math.round(amp * 4)); } catch { /* rien */ }
      }
    };
  }

  // ---------- Scène ----------
  function creer(hote, options = {}) {
    const Matter = racine.Matter;
    const doc = racine.document;
    if (!hote || !doc || !Matter || typeof doc.createElement !== 'function') return null;

    const places = bornerPlaces(options.places);
    const SLOTS = emplacements(places);
    const ORDRE = ordreRemplissage(places);
    const sym = symbole(options.notionId);
    const mq = typeof racine.matchMedia === 'function' ? racine.matchMedia('(prefers-reduced-motion: reduce)') : null;
    const reduit = () => !!(mq && mq.matches);
    const secouer = creerSecousse(options.cibleSecousse || null, reduit);
    const seedPartie = (Date.now() & 0x7fffffff) || 1;
    const alea = Math.random;

    const canvas = doc.createElement('canvas');
    canvas.className = 'fonda-temple__scene';
    canvas.setAttribute('role', 'img');
    const ctx = canvas.getContext && canvas.getContext('2d');
    if (!ctx) return null;
    hote.appendChild(canvas);

    const calque = doc.createElement('canvas'), cctx = calque.getContext('2d');
    let grain = null, fond = null, echelle = 1;

    const S = { engine: null, sol: null, colonnes: [], fronton: null, particules: [], temps: 0, detruit: false };
    const pedCentre = Matter.Vertices.centre(PED_VERTS);
    const SOCLE = tracerSocle(7);
    const ESQUISSE_COL = SLOTS.map((x, k) => ({ x, paths: tracerColonne(100 + k) }));
    const ESQUISSE_PED = tracerFronton(200);

    function majLabel() {
      const n = S.colonnes.length;
      canvas.setAttribute('aria-label', n === 0
        ? 'Le temple : aucune colonne posée pour l\'instant.'
        : `Le temple : ${n} colonne${n > 1 ? 's' : ''} posée${n > 1 ? 's' : ''} sur ${places}.`
          + (S.fronton && S.fronton.fini ? ' Le fronton est posé.' : ''));
    }

    function poussiere(x, y, n, v) {
      if (reduit()) return;
      for (let k = 0; k < n; k++) {
        S.particules.push({
          x: x + (alea() - .5) * 14, y,
          vx: (alea() - .5) * (1 + v * .5), vy: -alea() * (.5 + v * .25),
          vie: 1, r: .8 + alea() * 1.8,
        });
      }
    }

    // Moteur physique
    const { Engine, Bodies, Body, Composite, Events, Vertices } = Matter;
    const e = Engine.create({ positionIterations: 12, velocityIterations: 10 });
    e.gravity.y = 1.35;
    S.sol = Bodies.rectangle(W / 2, SOL + 200, W * 3, 400, { isStatic: true, label: 'sol', friction: 1 });
    Composite.add(e.world, S.sol);
    Events.on(e, 'collisionStart', (ev) => {
      for (const pair of ev.pairs) {
        const a = pair.bodyA, b = pair.bodyB;
        const ped = S.fronton && (a === S.fronton.body || b === S.fronton.body);
        const col = S.colonnes.find((c) => c.body === a || c.body === b);
        if (ped) {
          const v = S.fronton.body.speed;
          if (!S.fronton.touche) secouer(amplitude(v, 'fronton'));
          S.fronton.touche = true;
          S.fronton.body.frictionAir = CHUTE.airContact;
          for (const sp of pair.collision.supports) poussiere(sp.x, sp.y, Math.min(26, Math.round(v * 3)), v);
        } else if (col && (a === S.sol || b === S.sol) && !col.poseeA) {
          col.poseeA = S.temps;
          const v = col.body.speed;
          secouer(amplitude(v, 'colonne'));
          poussiere(col.body.position.x - 30, SOL, Math.round(v * 1.6), v * .6);
          poussiere(col.body.position.x + 30, SOL, Math.round(v * 1.6), v * .6);
        }
      }
    });
    S.engine = e;

    function figerColonne(c) {
      if (!c.body || c.body.isStatic) return;
      Body.setStatic(c.body, true);
      Body.setPosition(c.body, { x: c.x, y: c.yFinal });
      Body.setAngle(c.body, 0);
    }

    function abaquePointe(c) {
      const verts = vertsColonne(true), off = Vertices.centre(verts).y;
      Composite.remove(S.engine.world, c.body);
      c.off = off; c.yFinal = SOL - COL_H / 2 + off;
      c.body = Bodies.fromVertices(c.x, c.yFinal, [verts], { label: 'colonne', friction: .9, isStatic: true });
      Composite.add(S.engine.world, c.body);
      c.paths = tracerColonne(seedPartie * 31 + 2, true);
    }

    function colonne() {
      if (S.detruit || S.fronton || S.colonnes.length >= places) return;
      const slot = ORDRE[S.colonnes.length];
      const x = SLOTS[slot];
      const verts = vertsColonne(false), off = Vertices.centre(verts).y;
      const yFinal = SOL - COL_H / 2 + off;
      const instant = reduit();
      const c = { x, yFinal, off, paths: tracerColonne(seedPartie * 31 + slot), poseeA: instant ? -1 : 0 };
      c.body = Bodies.fromVertices(x, instant ? yFinal : -COL_H / 2 - 12, [verts],
        { label: 'colonne', friction: .9, frictionAir: 0, restitution: .12, density: .004, isStatic: instant });
      if (!instant) Body.setInertia(c.body, Infinity);
      Composite.add(S.engine.world, c.body);
      S.colonnes.push(c);
      majLabel();
      reveiller();
    }

    function fronton() {
      if (S.detruit || S.fronton) return;
      S.colonnes.forEach(figerColonne);
      const n = S.colonnes.length;
      if (n === 1) abaquePointe(S.colonnes[0]);
      const bas = n ? SOL - COL_H : SOL;
      const f = { paths: tracerFronton(seedPartie * 7 + 3), bas, touche: false, calme: 0, debut: S.temps, fini: false };
      S.fronton = f;
      const r = prng(seedPartie * 13 + n);
      const sens = r() < .5 ? -1 : 1;
      f.body = Bodies.fromVertices(W / 2 + sens * (CHUTE.decal + r() * 3), CHUTE.y + pedCentre.y, [PED_VERTS], {
        label: 'fronton', friction: CHUTE.frotte, frictionStatic: 1.2, restitution: CHUTE.rebond, density: .003, frictionAir: CHUTE.air,
      });
      Body.setAngle(f.body, sens * (CHUTE.inclin + r() * CHUTE.alea));
      Composite.add(S.engine.world, f.body);
      // Mouvement réduit : même physique calculée hors écran, seul l'état final s'affiche.
      if (reduit()) { let i = 0; while (!f.fini && i++ < 900) pas(); }
      reveiller();
    }

    // ---------- Rendu ----------
    function redimensionner() {
      if (S.detruit) return;
      const box = canvas.getBoundingClientRect();
      const dpr = Math.min(2, racine.devicePixelRatio || 1);
      const pw = Math.max(1, Math.round(box.width * dpr)), ph = Math.max(1, Math.round(box.height * dpr));
      if (pw === canvas.width && ph === canvas.height && grain) return;
      canvas.width = calque.width = pw; canvas.height = calque.height = ph;
      echelle = pw / W;
      grain = doc.createElement('canvas'); grain.width = pw; grain.height = ph;
      const g = grain.getContext('2d'), img = g.createImageData(pw, ph), r = prng(42);
      for (let i = 0; i < img.data.length; i += 4) {
        const v = r();
        img.data[i + 3] = v < .3 ? 120 + v * 400 : v > .985 ? 255 : 0;
      }
      g.putImageData(img, 0, 0);
      fond = doc.createElement('canvas'); fond.width = pw; fond.height = ph;
      const f = fond.getContext('2d'), rf = prng(9);
      f.fillStyle = C.tableau; f.fillRect(0, 0, pw, ph);
      f.scale(echelle, echelle);
      for (let k = 0; k < 9; k++) {
        const y = 40 + rf() * 480, x = rf() * 500, l = 160 + rf() * 300;
        f.strokeStyle = `rgba(253,253,253,${.008 + rf() * .01})`;
        f.lineWidth = 30 + rf() * 40; f.lineCap = 'round';
        f.beginPath(); f.moveTo(x, y);
        f.bezierCurveTo(x + l * .3, y - 20 * rf(), x + l * .7, y + 20 * rf(), x + l, y + (rf() - .5) * 30);
        f.stroke();
      }
      dessiner();
    }

    function dessinerTraits(c, paths, mult = 1, couleur = null) {
      c.lineCap = 'round'; c.lineJoin = 'round';
      for (const p of paths) {
        c.strokeStyle = couleur || p.color;
        c.globalAlpha = p.alpha * mult; c.lineWidth = p.w;
        c.beginPath(); p.a.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.stroke();
        c.globalAlpha = p.alpha * mult * .45; c.lineWidth = p.w * .55;
        c.beginPath(); p.b.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.stroke();
      }
      c.globalAlpha = 1;
    }

    function dessinerSymbole(c, couleur) {
      c.fillStyle = couleur;
      c.font = '400 58px "Playwrite FR Moderne", cursive';
      c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText(sym.texte, 0, -ARCH_H - TRI_H * .36);
    }

    function dessiner() {
      if (!grain || S.detruit) return;
      const c = cctx;
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.globalCompositeOperation = 'source-over';
      c.clearRect(0, 0, calque.width, calque.height);
      c.setTransform(echelle, 0, 0, echelle, 0, 0);

      for (const e2 of ESQUISSE_COL) {
        c.save(); c.translate(e2.x, SOL - COL_H / 2); dessinerTraits(c, e2.paths, 1, C.ligne); c.restore();
      }
      c.save(); c.translate(W / 2, SOL - COL_H); dessinerTraits(c, ESQUISSE_PED, 1, C.ligne); dessinerSymbole(c, C.ligne); c.restore();

      dessinerTraits(c, SOCLE);

      for (const col of S.colonnes) {
        const x = col.body.position.x, y = col.body.position.y - col.off;
        c.save(); c.translate(x, y); c.rotate(col.body.angle);
        dessinerTraits(c, col.paths); c.restore();
      }

      const f = S.fronton;
      if (f) {
        c.save(); c.translate(f.body.position.x, f.body.position.y); c.rotate(f.body.angle); c.translate(-pedCentre.x, -pedCentre.y);
        dessinerTraits(c, f.paths); dessinerSymbole(c, C.accent[sym.matiere]); c.restore();
      }

      c.fillStyle = C.craie;
      for (const p of S.particules) {
        c.globalAlpha = Math.max(0, p.vie) * .8;
        c.beginPath(); c.arc(p.x, p.y, p.r, 0, Math.PI * 2); c.fill();
      }
      c.globalAlpha = 1;

      // la craie s'effrite : le grain du tableau gomme les tracés
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.globalCompositeOperation = 'destination-out';
      c.globalAlpha = .55; c.drawImage(grain, 0, 0); c.globalAlpha = 1;
      c.globalCompositeOperation = 'source-over';

      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(fond, 0, 0);
      ctx.drawImage(calque, 0, 0);
    }

    function pas() {
      S.temps += PAS;
      Engine.update(S.engine, PAS);
      for (const col of S.colonnes) if (col.poseeA > 0 && S.temps - col.poseeA > 350) figerColonne(col);
      const f = S.fronton;
      if (f && !f.fini) {
        const b = f.body;
        if (f.touche) f.calme = (b.speed < .02 && b.angularSpeed < .0004) ? f.calme + 1 : 0;
        if (f.calme > 80 || S.temps - f.debut > 12000) { f.fini = true; majLabel(); }
      }
      for (const p of S.particules) { p.vy += .025; p.vx *= .97; p.x += p.vx; p.y += p.vy; p.vie -= .012; }
      S.particules = S.particules.filter((p) => p.vie > 0);
    }

    // La boucle ne tourne que tant que quelque chose bouge (PC partagés de la salle DF).
    function enMouvement() {
      if (S.particules.length) return true;
      if (S.colonnes.some((c) => c.body && !c.body.isStatic)) return true;
      return !!(S.fronton && !S.fronton.fini);
    }
    let raf = 0, dernier = 0, cumul = 0;
    function boucle(t) {
      raf = 0;
      if (S.detruit) return;
      cumul += Math.min(100, t - dernier); dernier = t;
      while (cumul >= PAS) { pas(); cumul -= PAS; }
      dessiner();
      if (enMouvement()) raf = racine.requestAnimationFrame(boucle);
    }
    function reveiller() {
      if (raf || S.detruit || typeof racine.requestAnimationFrame !== 'function') { dessiner(); return; }
      dernier = performance.now(); cumul = 0;
      raf = racine.requestAnimationFrame(boucle);
    }

    let obs = null;
    if (typeof racine.ResizeObserver === 'function') { obs = new racine.ResizeObserver(redimensionner); obs.observe(canvas); }
    else redimensionner();
    // Symbole du fronton : redessiner une fois la police cursive chargée.
    if (doc.fonts && typeof doc.fonts.load === 'function') {
      doc.fonts.load('400 58px "Playwrite FR Moderne"').then(() => dessiner(), () => {});
    }
    majLabel();

    return {
      colonne,
      fronton,
      colonnes: () => S.colonnes.length,
      detruire() {
        S.detruit = true;
        if (raf && typeof racine.cancelAnimationFrame === 'function') racine.cancelAnimationFrame(raf);
        if (obs) obs.disconnect();
      },
    };
  }

  return Object.freeze({ creer, emplacements, ordreRemplissage, symbole, amplitude, PLACES_MIN, PLACES_MAX });
});
