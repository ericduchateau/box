// Captures pour la vidéo FONDA-FLEX (séquences 4 et 5). Lecture seule.
//   - 4 / 5 : captures RÉELLES du site (parcours élève, calendrier) ;
//   - T : temple en surimpression (S4), depuis ../prototype-temple/socle.html : temps simulé,
//         séquence pilotée, fond transparent -> captures/s4-temple.webm (VP9 + alpha) ;
//   - V : tableau à volets (S5), depuis ../prototype-temple/calendrier.html : état « avant »,
//         puis roll vers « après révision » -> captures/s5-volets.webm.
//
// Usage (depuis n'importe quel dossier où `playwright` est installé ; ffmpeg requis pour T) :
//   node capture-fonda.mjs                 # séquences 4, 5, temple et volets
//   SEQ=T node capture-fonda.mjs           # temple seul
//   SEQ=V node capture-fonda.mjs           # volets seuls
//   SEQ=T TEMPLE_SEQUENCE=VVVXV TEMPLE_MATIERE=maths TEMPLE_T0=1000 TEMPLE_INTERVALLE=2500 node capture-fonda.mjs
//       (V = bonne réponse, X = ratée ; temps en ms à caler sur la capture réelle s4-parcours.webm)
//   SEQ=4 node capture-fonda.mjs           # séquence 4 seule
//   SEQ=5 ETAT=apres node capture-fonda.mjs  # calendrier, suffixe « apres »
//   BASE_URL=http://localhost:8000/ node capture-fonda.mjs  # dépôt servi en local
//
// Sécurité :
// - parcours par les tuiles de l'accueil = ENTRAÎNEMENT LIBRE (?page=carte) : le front
//   n'émet aucun événement (bootstrap.js, G2/G3) ;
// - en plus, toute requête vers n8n est bloquée : rien ne peut partir vers la collecte ;
// - contexte de navigateur neuf (localStorage vide) : le sélecteur de niveau s'affiche ;
// - T et V sont des maquettes locales (file://) : aucune requête vers le site ni vers n8n.
import { chromium } from 'playwright';
import { mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ICI = path.dirname(fileURLToPath(import.meta.url));
const SORTIE = process.env.OUT || path.join(ICI, 'captures');
const BASE = (process.env.BASE_URL || 'https://ericduchateau.github.io/box/').replace(/\/?$/, '/');
const NIVEAU = process.env.NIVEAU || '5e';            // 5e ou 4e -> bande « 5e – 4e »
const SEQ = (process.env.SEQ || '45TV').toUpperCase();
const PROTO = process.env.PROTO || path.join(ICI, '..', 'prototype-temple');
const ETAT = process.env.ETAT || 'avant';
const TAILLE = { width: Number(process.env.LARGEUR || 1000), height: Number(process.env.HAUTEUR || 900) };
// 1000×900 : l'interface (≈ 680 px de large) remplit le cadre ; deviceScaleFactor 2 pour les PNG nets.
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

async function nouveauContexte(navigateur, nomVideo, taille = TAILLE, echelle = 2) {
  const contexte = await navigateur.newContext({
    viewport: taille,
    deviceScaleFactor: echelle,
    locale: 'fr-FR',
    timezoneId: 'Europe/Paris',
    reducedMotion: 'no-preference',                    // garder le bandeau à palettes
    recordVideo: nomVideo ? { dir: SORTIE, size: taille } : undefined,
  });
  await contexte.route(/n8n|hstgr\.cloud/, (route) => route.abort());
  return contexte;
}

async function finirVideo(contexte, page, nom) {
  const video = page.video();
  await contexte.close();
  if (video) await rename(await video.path(), path.join(SORTIE, nom));
}

// Réponse fausse plausible selon le profil (ne déclenche pas le message « saisis un nombre »).
function reponseFausse(carte) {
  return carte.profil_correction === 'numerique' ? '1000' : 'je ne sais pas';
}

async function repondre(page, texte) {
  const champ = page.locator('.fonda-reponse-input');
  await champ.click();
  await champ.pressSequentially(texte, { delay: 110 });
  await pause(500);
  await page.locator('.fonda-valider', { hasText: 'Valider' }).click();
  await page.locator('.fonda-feedback__verdict, .fonda-feedback[data-statut]').first().waitFor();
}

async function sequence4(navigateur) {
  const contexte = await nouveauContexte(navigateur, true);
  const page = await contexte.newPage();

  await page.goto(`${BASE}?fonda=1`, { waitUntil: 'networkidle' });
  await page.locator('.fonda-niveau-picker__bouton').first().waitFor();
  await pause(2000);
  await page.locator('.fonda-niveau-picker__bouton', { hasText: NIVEAU }).click();

  await page.getByRole('heading', { name: 'Notions de la semaine' }).waitFor();
  await pause(3500);                                    // laisser jouer les palettes
  await page.screenshot({ path: path.join(SORTIE, 's4-notions-semaine.png') });

  const tuile = page.locator('a.fonda-cal-tuile').first();
  if (await tuile.count() === 0) throw new Error('Aucune tuile publiée cette semaine pour ce niveau.');
  await tuile.hover();
  await pause(800);
  await tuile.click();

  // Réponses lues dans le lot publié (même origine), jamais inventées.
  const setId = new URL(page.url()).searchParams.get('set');
  const lot = await (await page.request.get(`${BASE}fonda/data/lots/${setId}.json`)).json();
  await page.locator('.fonda-reponse-input').waitFor();
  await pause(2000);

  // Carte 1 : bonne réponse -> ✓
  await repondre(page, lot.cartes[0].reponse);
  await pause(4000);
  await page.screenshot({ path: path.join(SORTIE, 's4-carte-juste.png') });

  // Carte 2 : réponse fausse -> ✗ (seconde chance éventuelle : on se trompe encore)
  const suivante = page.locator('.fonda-carte-suivante');
  await suivante.click();
  await pause(1500);
  const carte2 = lot.cartes[1];
  await repondre(page, reponseFausse(carte2));
  if (!(await suivante.isVisible())) { await pause(1500); await repondre(page, reponseFausse(carte2)); }
  await pause(4500);
  await page.screenshot({ path: path.join(SORTIE, 's4-carte-fausse.png') });

  await finirVideo(contexte, page, 's4-parcours.webm');
  console.log(`S4 OK : lot ${setId}`);
}

async function sequence5(navigateur) {
  const contexte = await nouveauContexte(navigateur, true);
  const page = await contexte.newPage();
  await page.goto(`${BASE}?fonda=1&page=calendrier&bande=c4-milieu`, { waitUntil: 'networkidle' });
  await page.getByRole('heading', { name: 'Calendrier des fondamentaux' }).waitFor();
  await pause(3500);                                    // palettes « En ce moment »
  await page.screenshot({ path: path.join(SORTIE, `s5-calendrier-${ETAT}.png`) });
  await page.screenshot({ path: path.join(SORTIE, `s5-calendrier-${ETAT}-pleine-page.png`), fullPage: true });
  // Défilement lent pour la vidéo.
  for (let i = 0; i < 12; i += 1) { await page.mouse.wheel(0, 120); await pause(350); }
  await pause(1500);
  await finirVideo(contexte, page, `s5-calendrier-${ETAT}.webm`);
  console.log(`S5 OK : état « ${ETAT} »`);
}

// S4 — temple en surimpression. Temps SIMULÉ : chaque image avance la physique de 2 pas fixes
// (30 i/s) -> rendu identique d'une prise à l'autre. PNG à alpha -> WebM VP9 yuva420p.
async function sequenceTemple(navigateur) {
  const fps = 30, taille = { width: 1440, height: 1080 };    // 4:3, celui du tableau
  const contexte = await nouveauContexte(navigateur, false, taille, 1);
  const page = await contexte.newPage();
  const q = new URLSearchParams({
    capture: '1',
    sequence: process.env.TEMPLE_SEQUENCE || 'VVVXV',
    matiere: process.env.TEMPLE_MATIERE || 'maths',
    t0: process.env.TEMPLE_T0 || '1000',
    intervalle: process.env.TEMPLE_INTERVALLE || '2500',
  });
  await page.goto(`${pathToFileURL(path.join(PROTO, 'socle.html')).href}?${q}`, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => window.TEMPLE && window.TEMPLE.pret());
  const dossier = await mkdtemp(path.join(os.tmpdir(), 'fonda-temple-'));
  try {
    let n = 0, apres = 0, dernier = null;
    while (n < 60 * fps) {                                  // garde-fou : 60 s
      dernier = await page.evaluate(() => window.TEMPLE.image());
      await writeFile(path.join(dossier, `${String(n).padStart(5, '0')}.png`), Buffer.from(dernier.split(',')[1], 'base64'));
      n += 1;
      if ((await page.evaluate(() => window.TEMPLE.etat())).fini && ++apres > 1.5 * fps) break; // 1,5 s de tenue
    }
    await writeFile(path.join(SORTIE, 's4-temple-fin.png'), Buffer.from(dernier.split(',')[1], 'base64'));
    const ff = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(fps), '-i', path.join(dossier, '%05d.png'),
      '-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p', '-b:v', '0', '-crf', '28', '-auto-alt-ref', '0', '-row-mt', '1',
      path.join(SORTIE, 's4-temple.webm')], { stdio: 'inherit' });
    if (ff.status !== 0) throw new Error('ffmpeg a échoué (s4-temple.webm)');
    // Repères de synchronisation pour le montage (ms depuis la 1re image).
    const plan = await page.evaluate(() => window.TEMPLE.plan());
    await writeFile(path.join(SORTIE, 's4-temple.json'), JSON.stringify({ fps, images: n, duree_ms: Math.round(n * 1000 / fps),
      sequence: q.get('sequence'), matiere: q.get('matiere'), plan }, null, 2) + '\n');
    console.log(`Temple OK : ${n} images (${(n / fps).toFixed(1)} s), séquence ${q.get('sequence')}`);
  } finally {
    await rm(dossier, { recursive: true, force: true });
    await contexte.close();
  }
}

// S5 — tableau à volets : état « avant », puis révision (roll des volets) vers « après ».
async function sequenceVolets(navigateur) {
  const taille = { width: 1100, height: 1000 };
  const contexte = await nouveauContexte(navigateur, true, taille);
  const page = await contexte.newPage();
  await page.goto(`${pathToFileURL(path.join(PROTO, 'calendrier.html')).href}?capture=1`, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => window.CALENDRIER && window.CALENDRIER.etat() === 'avant');
  await pause(2500);                                        // volets posés, état « avant »
  await page.screenshot({ path: path.join(SORTIE, 's5-volets-avant.png') });
  await page.evaluate(() => window.CALENDRIER.reviser());
  await pause(4000);                                        // roll des volets
  await page.screenshot({ path: path.join(SORTIE, 's5-volets-apres.png') });
  await pause(1500);
  await finirVideo(contexte, page, 's5-volets.webm');
  console.log('Volets OK : avant -> après révision');
}

await mkdir(SORTIE, { recursive: true });
// CHROMIUM=<chemin> : navigateur déjà installé si la version attendue par playwright manque.
const navigateur = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
try {
  if (SEQ.includes('4')) await sequence4(navigateur);
  if (SEQ.includes('5')) await sequence5(navigateur);
  if (SEQ.includes('T')) await sequenceTemple(navigateur);
  if (SEQ.includes('V')) await sequenceVolets(navigateur);
} finally {
  await navigateur.close();
}
