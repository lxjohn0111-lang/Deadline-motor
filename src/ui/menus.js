// Post-match and pause menus (the game boots straight into gameplay; menus only appear after a match / on pause).
import { el, hexToCss } from '../core/utils.js';
import { PAINTS, BODIES, TRAILS, trailPreview } from '../game/catalog.js';
import { MAPS, THEMES } from '../world/maps.js';
import { xpForLevel } from '../game/progress.js';

export class Menus {
  constructor(root, game) {
    this.root = root;
    this.game = game;
    this.current = null;
    this.audio = game.audio;
    root.addEventListener('mouseover', (e) => {
      if (e.target.closest && e.target.closest('.btn,.item,.card')) this.audio.uiHover();
    });
  }

  _screen(cls, inner, side = false) {
    this.close();
    const s = el('div', `screen interactive${side ? ' side' : ''}`);
    const p = el('div', `panel ${cls}`, inner);
    s.appendChild(p);
    this.root.appendChild(s);
    requestAnimationFrame(() => s.classList.add('on'));
    this.current = s;
    this.panel = p;
    return p;
  }

  close() {
    if (this.countdownTimer) { clearInterval(this.countdownTimer); this.countdownTimer = null; }
    if (this.current) {
      const c = this.current;
      c.classList.remove('on');
      c.style.pointerEvents = 'none';
      c.querySelectorAll('*').forEach((n) => { n.style.pointerEvents = 'none'; });
      setTimeout(() => c.remove(), 350);
      this.current = null;
    }
  }

  get isOpen() { return !!this.current; }

  _btn(parent, sel, fn) {
    const b = parent.querySelector(sel);
    if (b) b.addEventListener('click', (e) => { e.stopPropagation(); this.audio.uiClick(); fn(e); });
    return b;
  }

  // ---------------- Results ----------------
  results(r) {
    const prog = this.game.progress;
    const d = prog.data;
    const ord = ['1ST', '2ND', '3RD', '4TH', '5TH', '6TH'][r.place] || `${r.place + 1}TH`;
    const rows = r.standings.map((b, i) => `
      <div class="st${b.isPlayer ? ' me' : ''}" style="animation-delay:${i * 0.07}s">
        <span class="p">${i + 1}</span><i style="color:${hexToCss(b.paint.trail)}"></i>
        <span>${b.name}</span><span class="k">${b.match.kills} KO</span><span class="s">${b.match.score}</span>
      </div>`).join('');
    const lines = r.xpLines.map((l, i) => `<div style="animation-delay:${0.3 + i * 0.08}s"><span>${l[0]}</span><b>+${l[1]}</b></div>`).join('');
    const ch = d.daily.list.map((c) => `
      <div class="ch${c.done ? ' done' : ''}"><span>${c.done ? '✓ ' : ''}${c.text}</span><span class="xp">${c.done ? 'DONE' : `+${c.xp} XP`}</span>
      <div class="bar"><i style="width:${(c.progress / c.target) * 100}%"></i></div></div>`).join('');
    const nu = prog.nextUnlock();
    const p = this._screen('results', `
      <div class="head">
        <div>
          <h2>MATCH COMPLETE · ${r.mapName}</h2>
          <div class="place">${ord}<small> PLACE</small></div>
        </div>
        <div class="row" style="gap:18px; font-family: var(--font-display); letter-spacing:.12em">
          <div><h3>KILLS</h3><div style="font-size:26px;font-weight:800">${r.player.match.kills}</div></div>
          <div><h3>ROUNDS WON</h3><div style="font-size:26px;font-weight:800">${r.player.match.roundsWon}</div></div>
          <div><h3>NEAR MISSES</h3><div style="font-size:26px;font-weight:800">${r.player.match.nearMisses}</div></div>
        </div>
      </div>
      <div>
        <h3>STANDINGS</h3>
        <div class="standings">${rows}</div>
        <h3 style="margin-top:18px">DAILY CHALLENGES</h3>
        <div class="challenges">${ch}</div>
      </div>
      <div class="xpbox">
        <h3>EXPERIENCE</h3>
        <div class="lvl"><div class="badge lvnum">${r.startLevel}</div>
          <div><div class="rk">${prog.rank.name.toUpperCase()}</div><div class="xpnum"></div></div></div>
        <div class="xpbar"><i></i></div>
        <div class="xplines">${lines}<div class="tot" style="animation-delay:${0.3 + r.xpLines.length * 0.08}s"><span>TOTAL</span><b class="xptot">+${r.xpTotal} XP</b></div></div>
        ${nu ? `<div class="nextunlock">Next unlock at <b>LV ${nu.level}</b>: <b>${nu.item.name}</b> (${nu.kind})</div>` : ''}
        ${d.winStreak > 1 ? `<div class="nextunlock">🔥 Win streak <b>${d.winStreak}</b> · bonus XP active</div>` : ''}
      </div>
      <div id="cg-banner"></div>
      <div class="actions">
        <div class="row">
          <button class="btn primary b-next">NEXT MATCH <span class="cd"></span></button>
          <button class="btn reward b-double" ${r.canDouble ? '' : 'disabled'}>▶ 2× XP</button>
        </div>
        <div class="row">
          <button class="btn b-garage">GARAGE</button>
          <button class="btn b-arena">ARENA</button>
          <button class="btn b-settings">⚙</button>
        </div>
      </div>`);

    // XP bar animation (handles multiple level-ups)
    const bar = p.querySelector('.xpbar i');
    const badge = p.querySelector('.lvnum');
    const num = p.querySelector('.xpnum');
    let lvl = r.startLevel, xp = r.startXp;
    let remaining = r.xpTotal;
    const finalLevel = d.level;
    const setBar = () => {
      bar.style.width = `${(xp / xpForLevel(lvl)) * 100}%`;
      num.textContent = `${Math.floor(xp)} / ${xpForLevel(lvl)} XP`;
      badge.textContent = lvl;
    };
    setBar();
    const anim = () => {
      if (!this.current || remaining <= 0) return;
      const step = Math.max(4, r.xpTotal / 70);
      const need = xpForLevel(lvl) - xp;
      const add = Math.min(step, remaining, need);
      xp += add; remaining -= add;
      if (xp >= xpForLevel(lvl) - 0.001 && lvl < finalLevel) { lvl++; xp = 0; this.audio.levelUp(); }
      setBar();
      if (remaining > 0) requestAnimationFrame(anim);
    };
    setTimeout(() => requestAnimationFrame(anim), 600);

    const next = this._btn(p, '.b-next', () => this.game.nextMatch());
    this._btn(p, '.b-double', (e) => {
      const b = e.currentTarget;
      b.disabled = true;
      this.game.watchDoubleXp().then((ok) => {
        if (ok) {
          p.querySelector('.xptot').textContent = `+${r.xpTotal * 2} XP`;
          this.toast(`+${r.xpTotal} BONUS XP`);
          remaining += r.xpTotal;
          r.xpTotal *= 2;
          requestAnimationFrame(anim);
        } else { b.disabled = false; this.toast('Ad not available right now'); }
      });
    });
    this._btn(p, '.b-garage', () => this.garage());
    this._btn(p, '.b-arena', () => this.arenas());
    this._btn(p, '.b-settings', () => this.settings(() => this.reopenResults()));
    this.lastResults = r;

    // Auto-continue countdown keeps players in the flow
    let t = 20;
    const cd = next.querySelector('.cd');
    cd.textContent = `· ${t}`;
    this.countdownTimer = setInterval(() => {
      t--;
      cd.textContent = `· ${t}`;
      if (t <= 0) { clearInterval(this.countdownTimer); this.countdownTimer = null; this.game.nextMatch(); }
    }, 1000);
    const stopCd = () => { if (this.countdownTimer) { clearInterval(this.countdownTimer); this.countdownTimer = null; cd.textContent = ''; } };
    p.addEventListener('pointerdown', (e) => { if (!e.target.closest('.b-next')) stopCd(); });

    if (r.unlocks.length || r.levels.length) setTimeout(() => this.levelUp(r.levels, r.unlocks, stopCd), 1700);
    this.game.showBanner('cg-banner');
  }

  reopenResults() {
    if (this.lastResults) {
      const r = { ...this.lastResults, xpLines: this.lastResults.xpLines, unlocks: [], levels: [] };
      r.startLevel = this.game.progress.data.level;
      r.startXp = this.game.progress.data.xp;
      r.xpTotal = 0;
      r.xpLines = [];
      this.results(r);
    } else this.game.nextMatch();
  }

  levelUp(levels, unlocks, onOpen) {
    if (onOpen) onOpen();
    const m = el('div', 'modal interactive');
    const lv = levels.length ? levels[levels.length - 1] : this.game.progress.data.level;
    m.innerHTML = `<div class="panel levelup">
      <h2>LEVEL UP</h2><div class="badge">${lv}</div>
      <h1>${this.game.progress.rank.name.toUpperCase()}</h1>
      ${unlocks.length ? `<h3>NEW UNLOCKS</h3><div class="unlocks">${unlocks.map((u) => `<div class="unl"><div class="k">${u.kind.toUpperCase()}</div><div class="n">${u.item.name.toUpperCase()}</div></div>`).join('')}</div>` : ''}
      <button class="btn primary">AWESOME</button></div>`;
    this.root.appendChild(m);
    requestAnimationFrame(() => m.classList.add('on'));
    this.audio.levelUp();
    this.game.celebrate();
    m.querySelector('.btn').addEventListener('click', () => { this.audio.uiClick(); m.classList.remove('on'); setTimeout(() => m.remove(), 300); });
  }

  toast(text) {
    const t = el('div', 'toast', text);
    this.root.appendChild(t);
    setTimeout(() => t.remove(), 2200);
  }

  // ---------------- Pause ----------------
  pause() {
    const p = this._screen('pause', `
      <h1>PAUSED</h1>
      <button class="btn primary b-resume">RESUME</button>
      <button class="btn b-settings">SETTINGS</button>
      <button class="btn b-restart">RESTART MATCH</button>
      <button class="btn b-quit">END MATCH</button>
      <div class="tips">
        <b>A/D · ←/→</b> steer &nbsp; <b>W/SHIFT</b> boost &nbsp; <b>S</b> brake (tight turns)<br>
        <b>SPACE</b> jump over trails &nbsp; <b>C</b> look back &nbsp; <b>ESC</b> pause<br>
        Riding close to enemy trails recharges boost. Cut riders off so they crash into your line.
      </div>`);
    this._btn(p, '.b-resume', () => this.game.resume());
    this._btn(p, '.b-settings', () => this.settings(() => this.pause()));
    this._btn(p, '.b-restart', () => this.game.restartMatch());
    this._btn(p, '.b-quit', () => this.game.quitMatch());
  }

  // ---------------- Garage ----------------
  garage(tab = 'paint') {
    const prog = this.game.progress;
    const sel = prog.data.sel;
    const lists = {
      paint: PAINTS.map((x) => ({ ...x, kind: 'paint', sw: x.rainbow ? 'linear-gradient(90deg,#f0f,#0ff,#ff0,#f0f)' : `linear-gradient(90deg, ${hexToCss(x.paint)}, ${hexToCss(x.trail)})` })),
      body: BODIES.map((x) => ({ ...x, kind: 'body' })),
      trail: TRAILS.map((x) => {
        const c = hexToCss((PAINTS.find((p) => p.id === sel.paint) || PAINTS[0]).trail);
        return { ...x, kind: 'trail', sw: trailPreview(x.style, c) };
      }),
    };
    const items = lists[tab].map((it) => {
      const locked = !prog.isUnlocked(it);
      const selected = sel[it.kind] === it.id;
      return `<div class="item${locked ? ' locked' : ''}${selected ? ' sel' : ''}" data-id="${it.id}" data-kind="${it.kind}">
        ${it.sw ? `<div class="sw" style="background:${it.sw}"></div>` : ''}
        <div class="nm">${it.name.toUpperCase()}</div>
        ${it.desc ? `<div class="ds">${it.desc}</div>` : ''}
        ${locked ? `<div class="lock">🔒 LV ${it.level}</div>` : ''}
      </div>`;
    }).join('');
    const p = this._screen('garage', `
      <h1>GARAGE</h1>
      <h2>LEVEL ${prog.data.level} · ${prog.rank.name.toUpperCase()}</h2>
      <div class="tabs">
        <button class="btn small tab${tab === 'paint' ? ' on' : ''}" data-tab="paint">PAINT</button>
        <button class="btn small tab${tab === 'body' ? ' on' : ''}" data-tab="body">BIKE</button>
        <button class="btn small tab${tab === 'trail' ? ' on' : ''}" data-tab="trail">TRAIL</button>
      </div>
      <div class="items">${items}</div>
      <div class="gfoot"><button class="btn b-back">◀ BACK</button><button class="btn primary b-play">RACE</button></div>`, true);
    this.game.enterGarage();
    p.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => { this.audio.uiClick(); this.garage(t.dataset.tab); }));
    p.querySelectorAll('.item').forEach((it) => it.addEventListener('click', () => {
      if (it.classList.contains('locked')) { this.audio.uiHover(); return; }
      this.audio.uiClick();
      sel[it.dataset.kind] = it.dataset.id;
      prog.save();
      this.game.applyCustomization();
      p.querySelectorAll('.item').forEach((x) => x.classList.toggle('sel', x === it));
    }));
    this._btn(p, '.b-back', () => { this.game.exitGarage(); this.reopenResults(); });
    this._btn(p, '.b-play', () => { this.game.exitGarage(); this.game.nextMatch(); });
  }

  // ---------------- Arena select ----------------
  arenas() {
    const prog = this.game.progress;
    const sel = prog.data.sel.map;
    const cards = MAPS.map((m) => {
      const locked = !prog.isUnlocked(m);
      return `<div class="card${locked ? ' locked' : ''}${sel === m.id ? ' sel' : ''}" data-id="${m.id}">
        <canvas width="320" height="200" data-map="${m.id}"></canvas>
        <div class="nm">${m.name}</div><div class="ds">${m.desc}</div>
        ${locked ? `<div class="lock">🔒 LV ${m.level}</div>` : ''}</div>`;
    }).join('');
    const p = this._screen('arenas', `
      <div class="row" style="justify-content:space-between;align-items:center">
        <div><h1>ARENAS</h1><h2>PICK YOUR BATTLEGROUND</h2></div>
        <button class="btn small b-rot${sel === 'rotation' ? ' primary' : ''}">⟳ ROTATION ${sel === 'rotation' ? 'ON' : 'OFF'}</button>
      </div>
      <div class="cards">${cards}</div>
      <div class="row" style="justify-content:space-between"><button class="btn b-back">◀ BACK</button><button class="btn primary b-play">RACE</button></div>`);
    p.querySelectorAll('canvas[data-map]').forEach((c) => drawMapThumb(c, MAPS.find((m) => m.id === c.dataset.map)));
    p.querySelectorAll('.card').forEach((c) => c.addEventListener('click', () => {
      if (c.classList.contains('locked')) return;
      this.audio.uiClick();
      prog.data.sel.map = c.dataset.id;
      prog.save();
      this.arenas();
    }));
    this._btn(p, '.b-rot', () => { prog.data.sel.map = 'rotation'; prog.save(); this.arenas(); });
    this._btn(p, '.b-back', () => this.reopenResults());
    this._btn(p, '.b-play', () => this.game.nextMatch());
  }

  // ---------------- Settings ----------------
  settings(back) {
    const prog = this.game.progress;
    const s = prog.data.settings;
    const seg = (key, opts) => `<div class="seg" data-key="${key}">${opts.map(([v, l]) => `<button class="btn${String(s[key]) === String(v) ? ' on' : ''}" data-v="${v}">${l}</button>`).join('')}</div>`;
    const p = this._screen('settings', `
      <h1>SETTINGS</h1>
      <div class="set"><span>MASTER</span><input type="range" min="0" max="1" step="0.05" value="${s.master}" data-key="master"></div>
      <div class="set"><span>MUSIC</span><input type="range" min="0" max="1" step="0.05" value="${s.music}" data-key="music"></div>
      <div class="set"><span>EFFECTS</span><input type="range" min="0" max="1" step="0.05" value="${s.sfx}" data-key="sfx"></div>
      <div class="set"><span>GRAPHICS</span>${seg('quality', [['auto', 'AUTO'], ['low', 'LOW'], ['medium', 'MED'], ['high', 'HIGH'], ['ultra', 'ULTRA']])}</div>
      <div class="set"><span>DIFFICULTY</span>${seg('difficulty', [['adaptive', 'ADAPTIVE'], ['easy', 'EASY'], ['normal', 'NORMAL'], ['hard', 'HARD']])}</div>
      <div class="set"><span>RIVALS</span>${seg('bots', [[2, '2'], [3, '3'], [4, '4'], [5, '5']])}</div>
      <div class="set"><span>CAMERA SHAKE</span>${seg('shake', [[true, 'ON'], [false, 'OFF']])}</div>
      <div class="set"><span>FPS COUNTER</span>${seg('fps', [[true, 'ON'], [false, 'OFF']])}</div>
      <div class="controls-help">
        <b>Keyboard:</b> A/D or ←/→ steer · W/↑/Shift boost · S/↓ brake · Space jump · C look back · Esc pause<br>
        <b>Gamepad:</b> stick steer · RT boost · LT brake · A jump · B look back · Start pause<br>
        Graphics changes to reflections & lights apply from the next match.
      </div>
      <div class="row"><button class="btn primary b-back">◀ BACK</button></div>`);
    p.querySelectorAll('input[type=range]').forEach((r) => r.addEventListener('input', () => {
      s[r.dataset.key] = parseFloat(r.value);
      this.game.applySettings();
    }));
    p.querySelectorAll('.seg').forEach((sg) => sg.querySelectorAll('.btn').forEach((b) => b.addEventListener('click', () => {
      this.audio.uiClick();
      let v = b.dataset.v;
      if (v === 'true') v = true; else if (v === 'false') v = false; else if (!isNaN(Number(v))) v = Number(v);
      s[sg.dataset.key] = v;
      sg.querySelectorAll('.btn').forEach((x) => x.classList.toggle('on', x === b));
      this.game.applySettings();
    })));
    this._btn(p, '.b-back', () => { prog.save(); back(); });
  }
}

// Mini preview of an arena layout.
export function drawMapThumb(canvas, m) {
  const g = canvas.getContext('2d');
  const W = canvas.width, H = canvas.height;
  const th = THEMES[m.theme];
  const grad = g.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, hexToCss(th.sky.top));
  grad.addColorStop(1, hexToCss(th.sky.horizon));
  g.fillStyle = grad;
  g.fillRect(0, 0, W, H);
  const s = (H * 0.85) / (m.size * 1.15);
  g.save();
  g.translate(W / 2, H / 2);
  const edge = hexToCss(th.edge);
  for (const surf of m.surfaces) {
    g.fillStyle = surf.type === 'ramp' || surf.type === 'mound' ? 'rgba(255,200,80,0.5)' : hexToCss(th.floor.base);
    g.globalAlpha = surf.type === 'ramp' || surf.type === 'mound' ? 0.8 : 0.75 + (surf.y || 0) * 0.02;
    g.strokeStyle = edge;
    g.lineWidth = 1.5;
    g.beginPath();
    if (surf.type === 'circle') g.arc(surf.cx * s, surf.cz * s, surf.r * s, 0, Math.PI * 2);
    else if (surf.type === 'ring') { g.arc(surf.cx * s, surf.cz * s, surf.r1 * s, 0, Math.PI * 2); g.arc(surf.cx * s, surf.cz * s, surf.r0 * s, 0, Math.PI * 2, true); }
    else {
      const w = surf.w, d = surf.type === 'rect' ? surf.d : surf.len;
      g.save(); g.translate(surf.cx * s, surf.cz * s); g.rotate(-(surf.rot || 0)); g.rect(-w / 2 * s, -d / 2 * s, w * s, d * s); g.restore();
    }
    g.fill('evenodd');
    g.globalAlpha = 1;
    g.shadowColor = edge; g.shadowBlur = 8;
    g.stroke();
    g.shadowBlur = 0;
  }
  g.fillStyle = edge;
  for (const o of m.obstacles) g.fillRect((o.x - o.w / 2) * s, (o.z - o.d / 2) * s, o.w * s, o.d * s);
  g.restore();
}
