// ============================================
// BOX - Application principale
// ============================================

const App = {
  catalogue: null, filteredSets: [], currentSet: null,
  remaining: [], wrongCards: [],
  completed: 0, totalCards: 0, rightCount: 0, wrongCount: 0,
  startTime: null, isFlipped: false, timerInterval: null,
  chimney: null,
  activeFilters: { matiere: null, niveau: null, prof: null },

  getEncouragement(pct, total) {
    if (total === 0) return "C'est parti !";
    if (pct === 100) return 'Parfait !';
    if (pct >= 80) return 'Excellent !';
    if (pct >= 60) return 'Sur la bonne voie';
    if (pct >= 40) return 'Continue !';
    if (pct >= 20) return 'Tu progresses';
    return 'Courage !';
  },

  init() {
    const params = new URLSearchParams(window.location.search);
    // Mode Box-FONDA (T4) : uniquement si ?fonda=1, sinon ce "if" est le SEUL octet
    // de différence avec le comportement d'avant — aucun script FONDA n'est chargé,
    // rien d'autre n'est exécuté. Toute la logique réelle vit dans /fonda/.
    if (params.get('fonda') === '1') { this.initFonda(); return; }
    if (params.get('action') === 'delete') { this.showScreen('delete'); return; }
    this.initKeyboard();
    this.initTouch();
    const host = document.getElementById('chimneyHost');
    if (host && typeof ChimneyTetris !== 'undefined') {
      this.chimney = new ChimneyTetris(host, { logoSrc: 'img/logo-no-chimney.png' });
    }
    if (params.get('set')) { this.loadAndReview(params.get('set')); return; }
    this.loadCatalogue();
  },

  // Chargement conditionnel : zéro <script>/<link> statique pointant vers /fonda/
  // dans index.html, donc zéro requête réseau en plus quand le flag est absent.
  // Poppins (signature FONDA uniquement) injecté ici pour la même raison (relecture
  // Codex #7) : BOX clair n'a jamais eu besoin de cette police, le lien statique
  // dans <head> l'aurait chargée sur CHAQUE page BOX, flag absent ou pas.
  initFonda() {
    document.body.dataset.theme = 'fonda';
    const font = document.createElement('link');
    font.rel = 'stylesheet';
    font.href = 'https://fonts.googleapis.com/css2?family=Atkinson+Hyperlegible:wght@400;700&family=Poppins:wght@700;800&display=swap';
    document.head.appendChild(font);
    // État de chargement IMMÉDIAT (relecture Codex PR #2, #5 puis v2 #1) : jamais
    // d'écran vide entre le masquage de BOX et le premier rendu de bootstrap.js (qui
    // réutilise ce même #fondaRoot), et un retour BOX disponible DÈS l'attente. Le
    // délai vit ICI, en amont du script qui peut ne jamais arriver : bootstrap.js
    // signale sa prise en charge (window.FondaBootstrapActif, posé à la fin de son
    // évaluation) ; sans ce signal -> message d'indisponibilité, que ce soit par
    // erreur réseau (onerror), par erreur d'évaluation (onload sans signal) ou par
    // requête pendante (délai).
    const racine = document.createElement('div');
    racine.id = 'fondaRoot';
    const attente = document.createElement('p');
    attente.className = 'fonda-message';
    attente.textContent = 'Chargement…';
    const retour = document.createElement('a');
    retour.className = 'fonda-header__back';
    retour.href = window.location.pathname;
    retour.textContent = '← Retour à BOX';
    racine.appendChild(attente);
    racine.appendChild(retour);
    // Avant le pied de page : ordre du DOM = ordre visuel (lecteurs d'écran, tabulation).
    const pied = document.querySelector ? document.querySelector('body > .footer') : null;
    if (pied && document.body.insertBefore) document.body.insertBefore(racine, pied);
    else document.body.appendChild(racine);

    let echec = false;
    const indisponible = () => {
      if (echec || window.FondaBootstrapActif) return;
      echec = true;
      attente.textContent = 'Le mode FONDA est indisponible pour le moment — réessaie plus tard.';
    };
    const s = document.createElement('script');
    s.src = 'fonda/page/bootstrap.js?v=13';
    s.onerror = indisponible;
    s.onload = indisponible; // sans effet si bootstrap.js a bien pris la main
    setTimeout(indisponible, App.DELAI_BOOTSTRAP_MS);
    document.head.appendChild(s);
  },

  DELAI_BOOTSTRAP_MS: 20000,

  // Switch BOX -> FONDA (navbar, thème clair) : navigation plein-rechargement vers
  // l'accueil ?fonda=1 (« Notions de la semaine »), jamais un repaint de l'écran courant
  // (BOX reste 100% inchangé, cf. docs/box-fonda-design/BRIEF.md §1/§2). Réutilise le
  // dernier niveau choisi (localStorage, écrit par fonda/page/bootstrap.js) s'il existe,
  // sinon l'accueil affiche d'abord le sélecteur de niveau (zéro donnée inventée).
  goFonda() {
    let niveau = null;
    try { niveau = localStorage.getItem('box_fonda_niveau'); } catch { niveau = null; }
    const params = new URLSearchParams();
    params.set('fonda', '1');
    if (niveau) params.set('niveau', niveau);
    window.location.href = window.location.pathname + '?' + params.toString();
  },

  showScreen(name) {
    // Isolation BOX<->FONDA (durcissement, pas une sécurité : /box-delete est public,
    // seul le code de suppression protège) : en thème FONDA, l'écran BOX de
    // suppression n'est jamais affiché — couvre le lien « Administration » du footer
    // même si le CSS qui le masque ne charge pas, et un appel direct. BOX clair
    // (data-theme vide) : chemin inchangé.
    if (name === 'delete' && document.body.dataset.theme === 'fonda') return;
    ['Menu', 'Review', 'Done', 'Delete', 'Error'].forEach(s => {
      const el = document.getElementById('screen' + s);
      if (el) el.style.display = 'none';
    });
    const target = document.getElementById('screen' + name.charAt(0).toUpperCase() + name.slice(1));
    if (target) target.style.display = 'block';
  },

  showError(msg) { document.getElementById('errorMessage').textContent = msg; this.showScreen('error'); },

  goHome() {
    this.currentSet = null; this.isFlipped = false;
    if (this.timerInterval) { clearInterval(this.timerInterval); this.timerInterval = null; }
    // Isolation défensive FONDA -> BOX (relecture Codex #3) : la navbar BOX est
    // masquée en thème FONDA (css/style.css, body[data-theme="fonda"] .navbar), donc
    // ce chemin n'est normalement plus cliquable depuis la page FONDA — mais si on y
    // revient quand même (historique navigateur, futur appel direct), on nettoie le
    // thème et le #fondaRoot injecté plutôt que de laisser les deux rendus se
    // chevaucher.
    document.body.dataset.theme = '';
    const fondaRoot = document.getElementById('fondaRoot');
    if (fondaRoot) fondaRoot.remove();
    window.history.pushState({}, '', window.location.pathname);
    this.loadCatalogue();
  },

  toggleGuide() {
    const panel = document.getElementById('guidePanel');
    const btn = document.getElementById('guideToggle');
    if (panel.style.display === 'none') {
      panel.style.display = 'block';
      btn.classList.add('open');
    } else {
      panel.style.display = 'none';
      btn.classList.remove('open');
    }
  },

  // --- Catalogue ---
  async loadCatalogue() {
    this.showScreen('menu');
    const grid = document.getElementById('setsGrid');
    grid.innerHTML = '<div class="loading"><div class="loading__spinner"></div>Chargement...</div>';
    try {
      if (BOX_CONFIG.DEMO_MODE) { this.catalogue = DEMO_CATALOGUE; }
      else {
        const resp = await fetch(BOX_CONFIG.WEBHOOK_CATALOGUE);
        if (!resp.ok) throw new Error('Erreur');
        this.catalogue = await resp.json();
      }
      this.buildFilters(); this.applyFilters(); this.updateNavStats();
    } catch (e) {
      grid.innerHTML = '<div class="empty-state"><div class="empty-state__icon">&#128533;</div><p>Impossible de charger le catalogue.</p></div>';
    }
  },

  // --- Facettes des filtres (audit design 31/12/2026) ---
  // Les valeurs saisies par les profs varient (accents, casse, « 3ème » / « 3e »,
  // niveaux combinés, nom seul ou avec prénom). On les NORMALISE À L'AFFICHAGE
  // uniquement : les données du catalogue ne sont pas modifiées.
  _cle(v) {
    return String(v == null ? '' : v).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  },

  // Couleurs d'une matière, sans tenir compte des accents ni de la casse.
  couleurMatiere(matiere) {
    const k = this._cle(matiere);
    const nom = Object.keys(BOX_CONFIG.MATIERES).find(m => this._cle(m) === k);
    return BOX_CONFIG.MATIERES[nom] || BOX_CONFIG.MATIERES['Autre'];
  },

  // « 3ème, 4ème » -> ['3e', '4e'] ; une valeur non reconnue est gardée telle quelle.
  niveauxDe(niveau) {
    const liste = String(niveau == null ? '' : niveau).split(',').map(n => {
      const t = n.trim();
      const m = this._cle(t).match(/^([3-6])\s*(e|eme|ieme)$/);
      return m ? m[1] + 'e' : t;
    }).filter(Boolean);
    return [...new Set(liste)].sort((a, b) => this._rangNiveau(a) - this._rangNiveau(b));
  },

  _rangNiveau(n) {
    const i = BOX_CONFIG.NIVEAUX.indexOf(n);
    return i < 0 ? BOX_CONFIG.NIVEAUX.length : i;
  },

  // Regroupe les variantes d'une même valeur et choisit le libellé le plus fréquent.
  // Matière : même clé sans accents ni casse. Prof : deux noms partageant un mot
  // d'au moins 4 lettres (nom ou prénom, sans accents ni casse) sont un même prof
  // (« Liagre » / « Liagre Estelle », « DELVILLE F » / « delville »).
  _grouper(valeurs, memeGroupe) {
    const groupes = [];
    valeurs.forEach(v => {
      const touches = groupes.filter(g => g.membres.some(m => memeGroupe(m, v)));
      const g = { membres: [v] };
      touches.forEach(t => { g.membres.push(...t.membres); groupes.splice(groupes.indexOf(t), 1); });
      groupes.push(g);
    });
    const libelle = new Map();
    groupes.forEach(g => {
      const compte = {};
      g.membres.forEach(m => { compte[m] = (compte[m] || 0) + 1; });
      // À égalité : « Wattez » plutôt que « wattez », « Mathématiques » plutôt que « Mathematiques ».
      const majuscule = (v) => (/^[A-ZÀ-Ý]/.test(v) ? 1 : 0);
      const accents = (v) => v.normalize('NFD').length - v.length;
      const choix = Object.keys(compte).sort((a, b) => compte[b] - compte[a] || majuscule(b) - majuscule(a)
        || accents(b) - accents(a) || a.localeCompare(b, 'fr'))[0];
      g.membres.forEach(m => libelle.set(m, choix));
    });
    return libelle;
  },

  _motsProf(nom) {
    return this._cle(nom).split(/[^a-z0-9-]+/).filter(m => m.length >= 4);
  },

  _indexerFacettes() {
    const sets = this.catalogue.sets;
    const matieres = this._grouper(sets.map(s => s.matiere), (a, b) => this._cle(a) === this._cle(b));
    const profs = this._grouper(sets.map(s => s.prof_nom), (a, b) => {
      const ma = this._motsProf(a);
      return this._cle(a) === this._cle(b) || this._motsProf(b).some(m => ma.includes(m));
    });
    this._facettes = new Map(sets.map(s => [s, {
      matiere: matieres.get(s.matiere),
      niveaux: this.niveauxDe(s.niveau),
      prof: profs.get(s.prof_nom),
    }]));
  },

  facettesDe(s) {
    if (!this._facettes || !this._facettes.has(s)) this._indexerFacettes();
    return this._facettes.get(s);
  },

  buildFilters() {
    this._indexerFacettes();
    const f = this.catalogue.sets.map(s => this.facettesDe(s));
    const tri = (a, b) => a.localeCompare(b, 'fr', { sensitivity: 'base' });
    const matieres = [...new Set(f.map(x => x.matiere))].sort(tri);
    const niveaux = [...new Set(f.flatMap(x => x.niveaux))].sort((a, b) => this._rangNiveau(a) - this._rangNiveau(b) || tri(a, b));
    const profs = [...new Set(f.map(x => x.prof))].sort(tri);
    this._buildPillGroup('filterMatiereGroup', matieres, 'matiere');
    this._buildPillGroup('filterNiveauGroup', niveaux, 'niveau');
    this._buildPillGroup('filterProfGroup', profs, 'prof');
  },

  _buildPillGroup(containerId, values, filterKey) {
    const container = document.getElementById(containerId);
    if (!container) return;
    container.innerHTML = '';
    const row = document.getElementById(containerId.replace('Group', 'Row'));
    if (row) row.style.display = values.length < 2 ? 'none' : '';
    values.forEach(v => {
      const btn = document.createElement('button');
      btn.className = 'filter-pill';
      btn.textContent = v;
      btn.dataset.value = v;
      if (filterKey === 'matiere') {
        const c = this.couleurMatiere(v);
        btn.dataset.bg = c.bg; btn.dataset.color = c.color; btn.dataset.border = c.border;
      }
      btn.onclick = () => this.toggleFilter(filterKey, v, btn);
      container.appendChild(btn);
    });
  },

  toggleFilter(key, value, btn) {
    const group = btn.closest('.filter-pills');
    if (this.activeFilters[key] === value) {
      this.activeFilters[key] = null;
      btn.classList.remove('active');
      btn.style.background = ''; btn.style.color = ''; btn.style.borderColor = '';
    } else {
      if (group) group.querySelectorAll('.filter-pill').forEach(p => {
        p.classList.remove('active');
        p.style.background = ''; p.style.color = ''; p.style.borderColor = '';
      });
      this.activeFilters[key] = value;
      btn.classList.add('active');
      if (key === 'matiere') {
        btn.style.background = btn.dataset.bg;
        btn.style.color = btn.dataset.color;
        btn.style.borderColor = btn.dataset.border;
      }
    }
    this.applyFilters();
  },

  resetFilters() {
    this.activeFilters = { matiere: null, niveau: null, prof: null };
    document.querySelectorAll('.filter-pill.active').forEach(p => {
      p.classList.remove('active');
      p.style.background = ''; p.style.color = ''; p.style.borderColor = '';
    });
    this.applyFilters();
  },

  applyFilters() {
    const { matiere, niveau, prof } = this.activeFilters;
    // Du plus récent au plus ancien (date ISO AAAA-MM-JJ : l'ordre texte suffit).
    this.filteredSets = this.catalogue.sets.filter(s => {
      const f = this.facettesDe(s);
      return (!matiere || f.matiere === matiere) &&
        (!niveau || f.niveaux.includes(niveau)) &&
        (!prof || f.prof === prof);
    }).sort((a, b) => String(b.date_creation || '').localeCompare(String(a.date_creation || '')));
    this._updateFilterCount();
    this.renderGrid();
  },

  _updateFilterCount() {
    const count = document.getElementById('filterCount');
    const reset = document.getElementById('filterReset');
    const total = this.catalogue.sets.length;
    const filtered = this.filteredSets.length;
    if (count) count.textContent = filtered + ' / ' + total + ' jeu' + (total > 1 ? 'x' : '');
    if (reset) reset.style.display = Object.values(this.activeFilters).some(Boolean) ? '' : 'none';
  },

  renderGrid() {
    const grid = document.getElementById('setsGrid');
    if (!this.filteredSets.length) { grid.innerHTML = '<div class="empty-state"><div class="empty-state__icon">&#128218;</div><p>Aucune fiche disponible.</p></div>'; return; }
    grid.innerHTML = this.filteredSets.map(s => {
      const f = this.facettesDe(s);
      const c = this.couleurMatiere(s.matiere);
      const prog = this.getProgress(s.id);
      const pct = prog ? Math.round((1 - prog.remaining.length / s.nb_cartes) * 100) : 0;
      return `<div class="set-card" onclick="App.loadAndReview('${s.id}')" style="border-left-color:${c.border};--mat:${c.border}">
        <div class="set-card__header">
          <div class="set-card__notion">${this.esc(s.notion)}</div>
          <div class="set-card__count">${s.nb_cartes} cartes</div>
        </div>
        <div class="set-card__meta">
          <span class="badge-matiere" style="background:${c.bg};color:${c.color}">${this.esc(f.matiere)}</span>
          <span class="badge-matiere" style="background:var(--card);color:var(--text-secondary)">${this.esc(f.niveaux.join(', '))}</span>
          <span class="set-card__prof-inline">${this.esc(f.prof)}</span>
          <span class="set-card__date">${this.formatDate(s.date_creation)}</span>
        </div>
        ${prog ? `<div class="set-card__progress"><div class="set-card__progress-fill" style="width:${pct}%"></div></div>` : ''}
      </div>`;
    }).join('');
  },

  updateNavStats() {
    const el = document.getElementById('navStats');
    if (this.catalogue) el.textContent = this.catalogue.total_sets + ' jeux disponibles';
  },

  // --- Chrono ---
  startTimer() {
    if (this.timerInterval) clearInterval(this.timerInterval);
    this.timerInterval = setInterval(() => {
      const el = document.getElementById('reviewTimer');
      if (!el || !this.startTime) return;
      const sec = Math.round((Date.now() - this.startTime) / 1000);
      const m = Math.floor(sec / 60), s = sec % 60;
      el.textContent = m + ':' + (s < 10 ? '0' : '') + s;
    }, 1000);
  },

  // --- Fumee spectaculaire (ecran termine) ---
  createSmoke(containerId, count) {
    const container = document.getElementById(containerId);
    if (!container) return;
    container.innerHTML = '';
    container.classList.remove('active');

    const sizes = ['big', 'med', 'sm'];
    for (let i = 0; i < count; i++) {
      const p = document.createElement('div');
      const sz = sizes[i % 3];
      p.className = 'smoke-particle smoke-particle--' + sz;
      const dim = sz === 'big' ? 40 + Math.random() * 20 : sz === 'med' ? 28 + Math.random() * 12 : 18 + Math.random() * 10;
      p.style.width = dim + 'px';
      p.style.height = dim + 'px';
      p.style.left = (Math.random() * 80) + 'px';
      p.style.bottom = (Math.random() * 10) + 'px';
      p.style.animationDelay = (i * 0.4) + 's';
      container.appendChild(p);
    }

    setTimeout(() => container.classList.add('active'), 200);
  },

  // --- Revision ---
  async loadAndReview(setId) {
    this.showScreen('review');
    try {
      let setData;
      if (BOX_CONFIG.DEMO_MODE) { setData = DEMO_SETS[setId]; if (!setData) throw new Error(); }
      else {
        if (!this.catalogue) { this.catalogue = await (await fetch(BOX_CONFIG.WEBHOOK_CATALOGUE)).json(); }
        const info = this.catalogue.sets.find(s => s.id === setId);
        if (!info) throw new Error();
        this.currentDriveFileId = info.drive_file_id;
        const resp = await fetch(BOX_CONFIG.WEBHOOK_SET + '?file_id=' + encodeURIComponent(info.drive_file_id));
        if (!resp.ok) throw new Error();
        setData = await resp.json();
      }
      this.currentSet = setData;
      this.totalCards = setData.cartes.length;
      if (this.chimney) this.chimney.updateChimney(0, this.totalCards);

      const meta = document.getElementById('reviewMeta');
      if (meta) meta.textContent = (setData.matiere || '') + ' — ' + (setData.notion || '');

      const saved = this.getProgress(setId);
      if (saved && saved.remaining.length > 0 && saved.remaining.length < this.totalCards) {
        this.remaining = saved.remaining.map(i => setData.cartes.find(c => c.numero === i)).filter(Boolean);
        this.completed = this.totalCards - this.remaining.length;
        this.rightCount = saved.rightCount || 0; this.wrongCount = saved.wrongCount || 0;
        this.wrongCards = saved.wrongCards || []; this.startTime = saved.started;
      } else {
        this.remaining = this.shuffle([...setData.cartes]);
        this.completed = 0; this.rightCount = 0; this.wrongCount = 0;
        this.wrongCards = []; this.startTime = Date.now();
      }
      window.history.pushState({}, '', '?set=' + setId);
      this.startTimer();
      this.updateProgress();
      this.showCard();
    } catch (e) { this.showError('Impossible de charger ce jeu de fiches.'); }
  },

  showCard() {
    if (!this.remaining.length) { this.showDone(); return; }
    const card = this.remaining[0];
    document.getElementById('cardQuestion').textContent = card.question;
    document.getElementById('cardAnswer').textContent = card.reponse;
    const diffEl = document.getElementById('cardDifficulty');
    if (diffEl) {
      const d = (card.difficulte || '').toLowerCase();
      diffEl.textContent = d || '';
      diffEl.className = 'nlm-card__difficulty' + (d ? ' nlm-card__difficulty--' + d : '');
    }
    const cardEl = document.querySelector('.nlm-card');
    this.isFlipped = false;
    // Retour face question sans rotation visible (sinon la nouvelle réponse
    // apparaîtrait pendant le demi-tour), puis la fiche remonte de la pile.
    const inner = cardEl.querySelector && cardEl.querySelector('.nlm-card__inner');
    if (inner && inner.style) inner.style.transition = 'none';
    cardEl.classList.remove('flipped', 'nlm-card--flash-ok', 'nlm-card--flash-ko', 'nlm-card--arrive');
    if (inner && inner.style) { void inner.offsetWidth; inner.style.transition = ''; }
    if (cardEl.dataset) cardEl.dataset.pile = String(Math.min(this.remaining.length - 1, 2));
    if (this.completed + this.wrongCount > 0) { void cardEl.offsetWidth; cardEl.classList.add('nlm-card--arrive'); }
    document.getElementById('questionLink').style.display = 'block';
    document.getElementById('questionForm').style.display = 'none';
    if (this.completed >= 2) {
      const n = document.getElementById('nlmNotice'); if (n) n.style.opacity = '0';
    }
  },

  flipCard() {
    if (this.isFlipped) return;
    this.isFlipped = true;
    document.querySelector('.nlm-card').classList.add('flipped');
  },

  answer(knew) {
    if (!this.isFlipped) { this.flipCard(); return; }
    const cardEl = document.querySelector('.nlm-card');
    if (cardEl) this.lancerFiche(cardEl, knew);
    const card = this.remaining.shift();
    if (knew) { this.completed++; this.rightCount++; }
    else {
      this.wrongCount++;
      if (!this.wrongCards.includes(card.numero)) this.wrongCards.push(card.numero);
      const pos = Math.floor(this.remaining.length / 2) + Math.floor(Math.random() * Math.ceil(this.remaining.length / 2)) + 1;
      this.remaining.splice(Math.min(pos, this.remaining.length), 0, card);
    }
    try { this.saveProgress(); } catch (e) {}
    this.updateProgress();
    this.showCard();
  },

  // Refonte BOX 31/12/2026 : une copie visuelle de la fiche s'envole
  // (droite = je savais, gauche = je ne savais pas). Purement décoratif : la
  // logique de révision continue sans attendre la fin de l'animation.
  lancerFiche(cardEl, knew) {
    try {
      if (!cardEl.cloneNode || !cardEl.getBoundingClientRect || !document.body || !document.body.appendChild) return;
      if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      const r = cardEl.getBoundingClientRect();
      const ghost = cardEl.cloneNode(true);
      ghost.removeAttribute('onclick');
      ghost.removeAttribute('id');
      ghost.querySelectorAll('[id]').forEach(el => el.removeAttribute('id'));
      ghost.setAttribute('aria-hidden', 'true');
      ghost.classList.remove('nlm-card--arrive');
      ghost.classList.add('nlm-card--ghost');
      Object.assign(ghost.style, { position: 'fixed', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', margin: '0', zIndex: '50', pointerEvents: 'none' });
      document.body.appendChild(ghost);
      const sens = knew ? 1 : -1;
      const anim = ghost.animate([
        { transform: 'translate(0,0) rotate(0deg)', opacity: 1 },
        { transform: `translate(${sens * 48}vw, ${knew ? -40 : 60}px) rotate(${sens * 14}deg)`, opacity: 0 }
      ], { duration: 440, easing: 'cubic-bezier(0.23, 1, 0.32, 1)', fill: 'forwards' });
      anim.onfinish = () => ghost.remove();
      setTimeout(() => ghost.remove(), 900);
    } catch (e) {}
  },

  skipCard() {
    if (!this.remaining.length) return;
    this.remaining.push(this.remaining.shift());
    this.showCard();
  },

  // --- MAJ progression en temps reel ---
  updateProgress() {
    const total = this.rightCount + this.wrongCount;
    const accuracy = total > 0 ? Math.round((this.rightCount / total) * 100) : 0;
    const deckProgress = this.totalCards > 0 ? this.completed / this.totalCards : 0;
    const deckPct = Math.round(deckProgress * 100);

    const fill = document.getElementById('progressFill');
    if (fill) fill.style.width = deckPct + '%';
    // Barre découpée en une case par carte (jusqu'à 40 cartes), refonte BOX 31/12/2026.
    const barre = fill && fill.parentElement;
    if (barre && barre.style && barre.classList) {
      barre.style.setProperty('--n', this.totalCards || 1);
      barre.classList.toggle('progress-bar--cases', this.totalCards > 0 && this.totalCards <= 40);
    }

    const count = document.getElementById('progressCount');
    if (count) count.textContent = this.completed + ' / ' + this.totalCards;

    const ok = document.getElementById('liveScoreOk');
    if (ok) ok.textContent = this.rightCount;
    const ko = document.getElementById('liveScoreKo');
    if (ko) ko.textContent = this.wrongCount;

    const enc = document.getElementById('encourageText');
    if (enc) enc.textContent = this.getEncouragement(accuracy, total);

    if (this.chimney) this.chimney.updateChimney(this.completed, this.totalCards);
    const host = document.getElementById('chimneyHost');
    if (host) host.setAttribute('aria-valuenow', deckPct);
  },

  // --- Ecran termine ---
  // Fumee sur la page de revision pendant 5s, puis page des scores
  showDone() {
    if (this.timerInterval) { clearInterval(this.timerInterval); this.timerInterval = null; }
    this.clearProgress(this.currentSet.id);

    const total = this.rightCount + this.wrongCount;
    const pct = total > 0 ? Math.round((this.rightCount / total) * 100) : 0;
    const endTime = Date.now();

    // Compléter la cheminée à 100% et lancer le feu d'artifice
    if (this.chimney) this.chimney.updateChimney(this.totalCards, this.totalCards);
    setTimeout(() => { if (this.chimney) this.chimney.launchFireworks(5200); }, 600);

    // Masquer carte + boutons pendant le feu d'artifice
    const cardCol = document.querySelector('.review-card-col');
    if (cardCol) { cardCol.style.opacity = '0.3'; cardCol.style.pointerEvents = 'none'; }

    // Afficher "Bravo !" dans l'encouragement
    const enc = document.getElementById('encourageText');
    if (enc) enc.textContent = this.getEncouragement(pct, total);

    // Apres 5 secondes de fumee → page des scores
    setTimeout(() => {
      // Restaurer la colonne carte
      if (cardCol) { cardCol.style.opacity = '1'; cardCol.style.pointerEvents = ''; }

      this.showScreen('done');

      document.getElementById('doneTitle').textContent = this.getEncouragement(pct, total);
      document.getElementById('doneScore').textContent = this.rightCount + ' / ' + total;
      document.getElementById('donePct').textContent = pct + ' %';

      const elapsed = Math.round((endTime - this.startTime) / 1000);
      const min = Math.floor(elapsed / 60), sec = elapsed % 60;
      document.getElementById('doneTime').textContent = (min > 0 ? min + ' min ' : '') + sec + ' s';

      document.getElementById('statRight').textContent = this.rightCount;
      document.getElementById('statWrong').textContent = this.wrongCount;
      document.getElementById('retryMenu').style.display = 'none';

      // Fumee conditionnelle sur le logo de la page scores
      const doneSmoke = document.getElementById('doneSmoke');
      if (doneSmoke) {
        doneSmoke.innerHTML = '';
        doneSmoke.classList.remove('active');
        if (pct >= 100) {
          this.createSmoke('doneSmoke', 8);
        } else if (pct >= 80) {
          this.createSmoke('doneSmoke', 3);
        }
      }
    }, 5000);
  },

  toggleRetryMenu() {
    const m = document.getElementById('retryMenu');
    m.style.display = m.style.display === 'none' ? 'block' : 'none';
  },

  restart() {
    if (!this.currentSet) return;
    this.remaining = this.shuffle([...this.currentSet.cartes]);
    this.totalCards = this.currentSet.cartes.length;
    this.completed = 0; this.rightCount = 0; this.wrongCount = 0;
    this.wrongCards = []; this.startTime = Date.now();
    if (this.chimney) this.chimney.updateChimney(0, this.totalCards);
    this.showScreen('review');
    this.startTimer();
    this.updateProgress(); this.showCard();
    const n = document.getElementById('nlmNotice'); if (n) n.style.opacity = '1';
  },

  restartWrongOnly() {
    if (!this.currentSet || !this.wrongCards.length) { this.toast('Aucune carte mal repondue.', true); return; }
    this.remaining = this.shuffle(this.wrongCards.map(n => this.currentSet.cartes.find(c => c.numero === n)).filter(Boolean));
    this.totalCards = this.remaining.length;
    this.completed = 0; this.rightCount = 0; this.wrongCount = 0;
    this.wrongCards = []; this.startTime = Date.now();
    if (this.chimney) this.chimney.updateChimney(0, this.totalCards);
    this.showScreen('review');
    this.startTimer();
    this.updateProgress(); this.showCard();
    const notice = document.getElementById('nlmNotice'); if (notice) notice.style.opacity = '1';
  },

  // --- Sauvegarde ---
  saveProgress() {
    if (!this.currentSet) return;
    localStorage.setItem('box_progress_' + this.currentSet.id, JSON.stringify({
      remaining: this.remaining.map(c => c.numero), started: this.startTime,
      rightCount: this.rightCount, wrongCount: this.wrongCount, wrongCards: this.wrongCards
    }));
  },
  getProgress(id) { try { return JSON.parse(localStorage.getItem('box_progress_' + id)); } catch { return null; } },
  clearProgress(id) { localStorage.removeItem('box_progress_' + id); },

  // --- Question prof ---
  openQuestionForm() {
    if (!this.currentSet || !this.remaining.length) return;
    const key = 'box_asked_' + this.currentSet.id + '_' + this.remaining[0].numero;
    if (sessionStorage.getItem(key)) { this.toast('Deja envoyee.', true); return; }
    document.getElementById('questionForm').style.display = 'block';
    document.getElementById('questionLink').style.display = 'none';
    document.getElementById('questionText').value = '';
    document.getElementById('questionText').focus();
  },
  closeQuestionForm() {
    document.getElementById('questionForm').style.display = 'none';
    document.getElementById('questionLink').style.display = 'block';
  },
  async sendQuestion() {
    const text = document.getElementById('questionText').value.trim();
    if (!text) { this.toast('Ecris ta question.', true); return; }
    const card = this.remaining[0];
    try {
      if (!BOX_CONFIG.DEMO_MODE) {
        await fetch(BOX_CONFIG.WEBHOOK_QUESTION, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ set_id: this.currentSet.id, drive_file_id: this.currentDriveFileId || '',
            card_numero: card.numero, card_question: card.question, card_reponse: card.reponse,
            question_text: text, matiere: this.currentSet.matiere, notion: this.currentSet.notion })
        });
      }
      sessionStorage.setItem('box_asked_' + this.currentSet.id + '_' + card.numero, '1');
      this.closeQuestionForm(); this.toast('Question envoyee.');
    } catch (e) { this.toast('Erreur.', true); }
  },

  // --- Suppression ---
  async deleteSet() {
    const setId = document.getElementById('deleteId').value.trim();
    const code = document.getElementById('deleteCode').value.trim();
    const r = document.getElementById('deleteResult');
    if (!setId || !code) { r.innerHTML = '<div style="margin-top:12px;color:var(--danger)">Remplis les deux champs.</div>'; return; }
    try {
      if (BOX_CONFIG.DEMO_MODE) { r.innerHTML = '<div style="margin-top:12px;color:var(--text-secondary)">Mode demo.</div>'; return; }
      const resp = await fetch(BOX_CONFIG.WEBHOOK_DELETE, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ set_id: setId, code_suppression: code }) });
      if (resp.ok) { r.innerHTML = '<div style="margin-top:12px;color:var(--success)">Supprime.</div>'; this.clearProgress(setId); }
      else r.innerHTML = '<div style="margin-top:12px;color:var(--danger)">' + (resp.status === 403 ? 'Code incorrect.' : 'Erreur.') + '</div>';
    } catch (e) { r.innerHTML = '<div style="margin-top:12px;color:var(--danger)">Erreur connexion.</div>'; }
  },

  // --- Clavier ---
  initKeyboard() {
    document.addEventListener('keydown', (e) => {
      if (e.target.tagName === 'TEXTAREA' || e.target.tagName === 'INPUT' || !this.currentSet) return;
      switch (e.key) {
        case ' ': case 'Enter': e.preventDefault(); if (!this.isFlipped) this.flipCard(); break;
        case 'ArrowRight': case '1': e.preventDefault(); this.answer(true); break;
        case 'ArrowLeft': case '2': e.preventDefault(); this.answer(false); break;
        case 'ArrowDown': e.preventDefault(); this.skipCard(); break;
        case 'Escape': e.preventDefault(); this.goHome(); break;
      }
    });
  },

  // --- Swipe tactile ---
  initTouch() {
    const card = document.querySelector('.nlm-card');
    if (!card) return;
    let startX = 0;
    card.addEventListener('touchstart', e => { startX = e.changedTouches[0].clientX; }, { passive: true });
    card.addEventListener('touchend', e => {
      if (!this.currentSet) return;
      const dx = e.changedTouches[0].clientX - startX;
      if (Math.abs(dx) < 60) return;
      if (!this.isFlipped) { this.flipCard(); return; }
      this.answer(dx > 0);
    }, { passive: true });
  },

  toast(msg, err) {
    const c = document.getElementById('toastContainer');
    const d = document.createElement('div');
    d.className = 'toast' + (err ? ' toast--error' : '');
    d.textContent = msg; c.appendChild(d);
    setTimeout(() => d.remove(), 3500);
  },

  shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; },
  esc(s) { const d = document.createElement('div'); d.textContent = s; return d.innerHTML; },
  formatDate(s) { try { return new Date(s).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }); } catch { return s; } }
};

// Ajouté pour T4 (tests de non-régression en Node) : en <script> classique (navigateur,
// pas de `module`), cette ligne ne fait RIEN — `const App` reste visible via le script
// scope partagé du document, exactement comme avant (les onclick="App.xxx()" inline
// fonctionnaient déjà sans ça). Zéro changement de comportement en production.
if (typeof module !== 'undefined' && module.exports) { module.exports = App; }

document.addEventListener('DOMContentLoaded', () => App.init());
