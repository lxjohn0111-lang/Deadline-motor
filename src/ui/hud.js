// In-game HUD built with DOM elements (crisp text at any resolution) + a canvas minimap.
import * as THREE from 'three';
import { el, hexToCss, fmtTime, clamp } from '../core/utils.js';
import { POWERUPS } from '../game/catalog.js';
import { PHYS } from '../entities/bike.js';

export class HUD {
  constructor(root, input) {
    this.input = input;
    this.root = el('div', 'hud hidden');
    root.appendChild(this.root);
    this.root.innerHTML = `
      <div class="vignette"></div>
      <div class="flashov"></div>
      <div class="nametags"></div>
      <div class="hud-top">
        <div class="round-box"><div class="lbl">ROUND<b class="rnum">1/5</b></div><div class="time">0:00</div></div>
        <div class="riders"></div>
      </div>
      <div class="autopilot">AUTOPILOT · STEER TO TAKE CONTROL</div>
      <div class="killfeed"></div>
      <div class="announce"></div>
      <div class="popups"></div>
      <div class="medals"></div>
      <div class="spectate"><div class="t">SPECTATING</div><div class="n"></div><div class="k"></div></div>
      <div class="hint"></div>
      <div class="hud-bottom">
        <div class="power"><span class="g"></span><span class="n"></span><span class="tb"><i></i></span></div>
        <div class="speedo"><span class="v">0</span><span class="u">KM/H</span></div>
        <div class="bars">
          <span class="boost-lbl">BOOST</span>
          <div class="boost"><div class="fill"></div><div class="seg"></div></div>
          <div class="jump"><div class="cd"></div><span>JUMP</span></div>
        </div>
      </div>
      <div class="minimap"><canvas width="344" height="344"></canvas></div>
      <div class="fps"></div>
      <div class="pausebtn interactive">❚❚</div>
    `;
    const q = (s) => this.root.querySelector(s);
    this.$ = {
      vignette: q('.vignette'), flash: q('.flashov'), tags: q('.nametags'), rnum: q('.rnum'), time: q('.time'),
      riders: q('.riders'), feed: q('.killfeed'), announce: q('.announce'), popups: q('.popups'), medals: q('.medals'),
      spectate: q('.spectate'), specName: q('.spectate .n'), specKeys: q('.spectate .k'), hint: q('.hint'),
      power: q('.power'), powerG: q('.power .g'), powerN: q('.power .n'), powerBar: q('.power .tb i'),
      speed: q('.speedo .v'), boost: q('.boost'), boostFill: q('.boost .fill'), jump: q('.jump'), jumpCd: q('.jump .cd'),
      minimap: q('.minimap canvas'), fps: q('.fps'), pause: q('.pausebtn'), autopilot: q('.autopilot'),
    };
    this.mm = this.$.minimap.getContext('2d');
    this.riderEls = new Map();
    this.tagEls = new Map();
    this.announceQueue = [];
    this.annTimer = 0;
    this.flashV = 0;
    this._v = new THREE.Vector3();
    this.mapCanvas = null;
    this.onPause = null;
    this.$.pause.addEventListener('click', () => this.onPause && this.onPause());
    this._buildTouch(root);
  }

  show(v) { this.root.classList.toggle('hidden', !v); if (this.touch) this.touch.classList.toggle('on', v && this.touchMode); }

  setTouchMode(on) {
    this.touchMode = on;
    this.root.classList.toggle('touch-on', on);
    this.$.pause.classList.toggle('show', true);
    this.$.feed.classList.add('shift');
  }

  setAccent(hex) {
    const c = new THREE.Color(hex);
    const hsl = {};
    c.getHSL(hsl);
    const c2 = new THREE.Color().setHSL((hsl.h + 0.06) % 1, Math.min(1, hsl.s), Math.min(0.75, hsl.l + 0.18));
    document.documentElement.style.setProperty('--accent', hexToCss(hex));
    document.documentElement.style.setProperty('--accent2', '#' + c2.getHexString());
  }

  // ---------- Touch controls ----------
  _buildTouch(root) {
    const t = el('div', 'touch');
    t.innerHTML = `
      <div class="tbtn left">◀</div><div class="tbtn right">▶</div>
      <div class="tbtn boostb">BOOST</div><div class="tbtn jumpb">JUMP</div><div class="tbtn brakeb">BRAKE</div>`;
    root.appendChild(t);
    this.touch = t;
    const bind = (sel, key, edge) => {
      const b = t.querySelector(sel);
      const on = (e) => {
        e.preventDefault();
        b.classList.add('down');
        if (edge) this.input.touchJumpEdge = true;
        else this.input.touch[key] = true;
        this.input.lastDevice = 'touch';
        this.input._interact();
      };
      const off = (e) => { e.preventDefault(); b.classList.remove('down'); if (!edge) this.input.touch[key] = false; };
      b.addEventListener('pointerdown', on);
      b.addEventListener('pointerup', off);
      b.addEventListener('pointercancel', off);
      b.addEventListener('pointerleave', off);
    };
    bind('.left', 'left');
    bind('.right', 'right');
    bind('.boostb', 'boost');
    bind('.brakeb', 'brake');
    bind('.jumpb', 'jump', true);
  }

  // ---------- Riders strip ----------
  setRiders(bikes, playerId) {
    this.$.riders.innerHTML = '';
    this.riderEls.clear();
    this.$.tags.innerHTML = '';
    this.tagEls.clear();
    for (const b of bikes) {
      const r = el('div', 'rider' + (b.id === playerId ? ' me' : ''), `<i></i><span class="nm">${b.name}</span><span class="sc">0</span>`);
      r.style.color = hexToCss(b.paint.trail);
      this.$.riders.appendChild(r);
      this.riderEls.set(b.id, { root: r, sc: r.querySelector('.sc') });
      if (b.id !== playerId) {
        const tg = el('div', 'tag', `<span>${b.name}</span><span class="d"></span><i></i>`);
        tg.style.color = hexToCss(b.paint.trail);
        this.$.tags.appendChild(tg);
        this.tagEls.set(b.id, { root: tg, d: tg.querySelector('.d') });
      }
    }
  }

  updateRiders(bikes) {
    for (const b of bikes) {
      const r = this.riderEls.get(b.id);
      if (!r) continue;
      r.root.classList.toggle('dead', !b.alive);
      const s = String(b.match.score);
      if (r.sc.textContent !== s) r.sc.textContent = s;
    }
  }

  setRound(n, total) { this.$.rnum.textContent = `${n}/${total}`; }

  setTime(t, zoneActive, zoneSoon) {
    const txt = zoneActive ? 'COLLAPSE' : fmtTime(t);
    if (this.$.time.textContent !== txt) this.$.time.textContent = txt;
    this.$.time.classList.toggle('zone', zoneActive || zoneSoon);
  }

  // ---------- Player gauges ----------
  updatePlayer(b, dt) {
    const kmh = Math.round(b.speed * 3.6);
    const s = String(kmh);
    if (this.$.speed.textContent !== s) this.$.speed.textContent = s;
    this.$.boostFill.style.width = `calc(${(b.overdrive > 0 ? 1 : b.boost) * 100}% - 4px)`;
    this.$.boost.classList.toggle('active', b.boosting);
    this.$.boost.classList.toggle('inf', b.overdrive > 0);
    const ready = b.jumpCd <= 0;
    this.$.jump.classList.toggle('ready', ready);
    this.$.jumpCd.style.width = ready ? '0' : `${(b.jumpCd / PHYS.jumpCooldown) * 100}%`;
    // active power-up (longest remaining)
    let p = null, rem = 0, dur = 1;
    for (const [k, v] of [['phase', b.phase], ['overdrive', b.overdrive], ['shield', b.shield], ['longline', b.longline]]) {
      if (v > rem) { rem = v; p = k; dur = POWERUPS[k].duration; }
    }
    if (p) {
      const def = POWERUPS[p];
      this.$.power.classList.add('on');
      this.$.power.style.color = hexToCss(def.color);
      if (this.$.powerN.textContent !== def.name) { this.$.powerN.textContent = def.name; this.$.powerG.textContent = def.glyph; }
      this.$.powerBar.style.width = `${clamp(rem / dur, 0, 1) * 100}%`;
    } else this.$.power.classList.remove('on');
    // danger vignette
    const danger = b.alive ? clamp(1 - (b.dangerDist ?? 99) / 16, 0, 1) : 0;
    this.$.vignette.style.opacity = (danger * 0.75).toFixed(2);
    this.flashV = Math.max(0, this.flashV - dt * 2.5);
    this.$.flash.style.opacity = (this.flashV * 0.55).toFixed(3);
  }

  flash(v = 1) { this.flashV = Math.max(this.flashV, v); }

  showAutopilot(v) { this.$.autopilot.classList.toggle('on', v); }

  // ---------- Name tags ----------
  updateTags(bikes, camera, w, h, playerBike) {
    for (const b of bikes) {
      const t = this.tagEls.get(b.id);
      if (!t) continue;
      if (!b.alive) { t.root.style.display = 'none'; continue; }
      const v = this._v.set(b.x, b.y + 2.3, b.z).project(camera);
      if (v.z > 1 || v.x < -1.1 || v.x > 1.1 || v.y < -1.1 || v.y > 1.1) { t.root.style.display = 'none'; continue; }
      t.root.style.display = 'flex';
      const d = playerBike ? Math.hypot(b.x - playerBike.x, b.z - playerBike.z) : 0;
      const sc = clamp(1.25 - d / 160, 0.65, 1.1);
      t.root.style.transform = `translate(${((v.x + 1) / 2) * w}px, ${((1 - v.y) / 2) * h}px) translate(-50%, -100%) scale(${sc.toFixed(2)})`;
      t.root.style.left = '0px';
      t.root.style.top = '0px';
      t.root.style.opacity = d > 140 ? '0.5' : '1';
      const ds = `${Math.round(d)}m`;
      if (t.d.textContent !== ds) t.d.textContent = ds;
    }
  }

  // ---------- Feed / popups / announcements / medals ----------
  feed(html, color) {
    const k = el('div', 'kf', html);
    if (color) k.style.borderRightColor = color;
    this.$.feed.prepend(k);
    while (this.$.feed.children.length > 5) this.$.feed.lastChild.remove();
    setTimeout(() => k.classList.add('fade'), 4500);
    setTimeout(() => k.remove(), 5200);
  }

  popup(label, value) {
    const p = el('div', 'pop', value ? `<b>${value}</b>${label}` : label);
    this.$.popups.appendChild(p);
    while (this.$.popups.children.length > 4) this.$.popups.firstChild.remove();
    setTimeout(() => p.remove(), 1450);
  }

  medal(icon, title, sub) {
    const m = el('div', 'medal', `<div class="ico">${icon}</div><div><div class="t">${title}</div><div class="s">${sub || ''}</div></div>`);
    this.$.medals.appendChild(m);
    while (this.$.medals.children.length > 3) this.$.medals.firstChild.remove();
    setTimeout(() => m.classList.add('out'), 2600);
    setTimeout(() => m.remove(), 3000);
  }

  // Big centered text. opts: { sub, red, count, duration }
  announce(text, opts = {}) {
    const a = this.$.announce;
    a.innerHTML = '';
    const item = el('div', 'item', `<div class="big${opts.red ? ' red' : ''}${opts.count ? ' count' : ''}">${text}</div>${opts.sub ? `<div class="sub">${opts.sub}</div>` : ''}`);
    a.appendChild(item);
    clearTimeout(this._annT);
    clearTimeout(this._annT2);
    const dur = opts.duration ?? 1600;
    if (dur > 0) {
      this._annT = setTimeout(() => item.classList.add('out'), dur);
      this._annT2 = setTimeout(() => { if (item.parentNode) item.remove(); }, dur + 400);
    }
  }

  clearAnnounce() { this.$.announce.innerHTML = ''; }

  hint(html, pulse = false) {
    this.$.hint.innerHTML = html || '';
    this.$.hint.style.opacity = html ? '1' : '0';
    this.$.hint.classList.toggle('pulse', pulse);
  }

  spectate(name, color, keys) {
    if (!name) { this.$.spectate.classList.remove('on'); return; }
    this.$.spectate.classList.add('on');
    this.$.specName.textContent = name;
    this.$.specName.style.color = color;
    this.$.specKeys.innerHTML = keys;
  }

  setFps(on, fps) {
    this.$.fps.classList.toggle('on', on);
    if (on) this.$.fps.textContent = `${fps.toFixed(0)} FPS`;
  }

  // ---------- Minimap ----------
  buildMinimap(arena) {
    const size = 344;
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const g = c.getContext('2d');
    const R = arena.radius * 1.05;
    const s = size / (2 * R);
    this.mmScale = s;
    this.mmR = R;
    g.translate(size / 2, size / 2);
    for (const surf of arena.surfaces) {
      const shade = surf.type === 'ramp' || surf.type === 'mound' ? 'rgba(255,200,80,0.35)' : `rgba(160,180,230,${0.16 + Math.min(0.2, (surf.y || 0) * 0.02)})`;
      g.fillStyle = shade;
      g.strokeStyle = 'rgba(200,220,255,0.35)';
      g.lineWidth = 2;
      g.beginPath();
      if (surf.type === 'circle') g.arc(surf.cx * s, surf.cz * s, surf.r * s, 0, Math.PI * 2);
      else if (surf.type === 'ring') { g.arc(surf.cx * s, surf.cz * s, surf.r1 * s, 0, Math.PI * 2); g.arc(surf.cx * s, surf.cz * s, surf.r0 * s, 0, Math.PI * 2, true); }
      else {
        const w = surf.w, d = surf.type === 'rect' ? surf.d : surf.len;
        g.save();
        g.translate(surf.cx * s, surf.cz * s);
        g.rotate(-(surf.rot || 0));
        g.rect(-w / 2 * s, -d / 2 * s, w * s, d * s);
        g.restore();
      }
      g.fill('evenodd');
      g.stroke();
    }
    g.fillStyle = 'rgba(255,255,255,0.5)';
    for (const o of arena.obstacles) g.fillRect((o.x - o.w / 2) * s, (o.z - o.d / 2) * s, o.w * s, o.d * s);
    // walls (barriers bright, low walls amber)
    for (const w of arena.walls.segs) {
      if (w.kind === 'cliff' || w.kind === 'obstacle') continue;
      g.strokeStyle = w.kind === 'low' ? 'rgba(255,190,90,0.85)' : 'rgba(230,240,255,0.75)';
      g.lineWidth = w.kind === 'low' ? 3 : 2.5;
      g.beginPath();
      g.moveTo(w.ax * s, w.az * s);
      g.lineTo(w.bx * s, w.bz * s);
      g.stroke();
    }
    for (const p of arena.pads) {
      g.fillStyle = p.type === 'jump' ? 'rgba(255,150,40,0.9)' : 'rgba(40,255,200,0.85)';
      g.beginPath();
      g.arc(p.x * s, p.z * s, 4, 0, Math.PI * 2);
      g.fill();
    }
    this.mapCanvas = c;
  }

  drawMinimap(bikes, pickups, zone, player) {
    if (!this.mapCanvas) return;
    const g = this.mm;
    const size = 344;
    const s = this.mmScale;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, size, size);
    g.save();
    // rotate so the player's heading points up
    g.translate(size / 2, size / 2);
    const zoom = 1.25;
    if (player) {
      g.rotate(Math.PI + player.h);
      g.scale(zoom, zoom);
      g.translate(-player.x * s, -player.z * s);
    }
    g.drawImage(this.mapCanvas, -size / 2, -size / 2);
    // zone
    if (zone.active || zone.warned) {
      g.strokeStyle = 'rgba(255,40,60,0.9)';
      g.lineWidth = 3 / zoom;
      g.beginPath();
      g.arc(zone.cx * s, zone.cz * s, zone.r * s, 0, Math.PI * 2);
      g.stroke();
    }
    // trails
    g.lineCap = 'round';
    for (const b of bikes) {
      const tr = b.trail;
      if (tr.count < 2 || tr.fade < 0.3) continue;
      g.strokeStyle = hexToCss(b.paint.trail);
      g.globalAlpha = tr.fade;
      g.lineWidth = 2.6 / zoom;
      g.beginPath();
      let pen = false;
      for (let i = tr.start; i < tr.pts.length; i += 2) {
        const p = tr.pts[i];
        if (p.gap || !pen) { g.moveTo(p.x * s, p.z * s); pen = true; } else g.lineTo(p.x * s, p.z * s);
      }
      const h = tr.head;
      g.lineTo(h.x * s, h.z * s);
      g.stroke();
    }
    g.globalAlpha = 1;
    // pickups
    for (const it of pickups) {
      g.fillStyle = hexToCss(POWERUPS[it.type].color);
      g.beginPath();
      g.arc(it.x * s, it.z * s, 4 / zoom, 0, Math.PI * 2);
      g.fill();
    }
    // bikes
    for (const b of bikes) {
      if (!b.alive) continue;
      g.save();
      g.translate(b.x * s, b.z * s);
      g.rotate(-b.h);
      g.fillStyle = hexToCss(b.paint.trail);
      g.strokeStyle = b === player ? '#fff' : 'rgba(0,0,0,0.8)';
      g.lineWidth = 1.5 / zoom;
      const k = (b === player ? 8 : 6.5) / zoom;
      g.beginPath();
      g.moveTo(0, k * 1.3);
      g.lineTo(k * 0.8, -k);
      g.lineTo(-k * 0.8, -k);
      g.closePath();
      g.fill();
      g.stroke();
      g.restore();
    }
    g.restore();
  }
}
