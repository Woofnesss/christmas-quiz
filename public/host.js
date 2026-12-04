// Christmas Quiz host screen - version 4
(async () => {
  const VERSION = 'v4';
  const socket = io();
  const stage = $('#stage'), world = $('#world'), ui = $('#ui');
  let EX = 0, EY = 0, onFit = () => { };   // extra stage units visible beyond the artwork on wide / tall windows
  const fit = () => {
    const s = Math.min(innerWidth / 1280, innerHeight / 720);
    EX = Math.max(0, (innerWidth / s - 1280) / 2); EY = Math.max(0, (innerHeight / s - 720) / 2);
    stage.style.transform = `translate(${(innerWidth - 1280 * s) / 2}px,${(innerHeight - 720 * s) / 2}px) scale(${s})`;
    onFit();
  };
  addEventListener('resize', fit); fit();

  // ============ settings you may want to tweak ============
  const FPS = { idle: 4, answer: 8, yes: 8, no: 8, throw: 8, hit: 8 };   // frames per second of each character animation
  const RELEASE_FRAME = 11, RELEASE_PT = [40, 135];    // throw animation: frame where the snowball leaves the hand, and where (in the 360px frame)
  const HEAD_PT = [180, 100];                          // where a snowball aims, in the 360px frame
  const CHAR_SCALE = n => (n >= 6 ? 0.56 : 0.64);      // on-screen size of the 360px frames
  const FEET_Y = 600, PRES_Y = 645;

  const M = await (await fetch('img/manifest.json')).json();
  const urls = Object.values(M.sprites).filter(s => !s.file.startsWith('buzzer')).map(s => 'img/' + s.file);
  for (const c of Object.values(M.chars)) urls.push('img/' + c.file);
  const missing = [];
  for (const n of ['bg2', 'bg4', 'bg5', 'box', 'decor', 'lights_off', 'lights_on', 'present', 'mark_o', 'mark_x', 'snowball', 'title', 'dot1', 'dot2', 'dot3']) if (!M.sprites[n]) missing.push('manifest: ' + n);
  for (const n of Object.keys(FPS)) if (!M.chars[n]) missing.push('manifest: character ' + n);
  await Promise.all(urls.map(u => new Promise(r => { const i = new Image(); i.onload = r; i.onerror = () => { missing.push(u); r(); }; i.src = u; })));
  if (missing.length) {
    const b = h('div', 'abs'); b.style.cssText = 'left:0;top:0;width:1280px;z-index:50;background:#b3261e;color:#fff;font-size:20px;padding:4px 10px';
    b.textContent = 'Missing files (' + missing.length + '): ' + missing.slice(0, 4).join(', '); ui.append(b); console.warn('Missing files', missing);
  }

  const spr = (name, cls) => {
    const s = M.sprites[name] || { file: 'missing.png', x: 0, y: 0, w: 0, h: 0 }, e = document.createElement('img');
    e.src = 'img/' + s.file; e.draggable = false; e.className = 'abs ' + (cls || '');
    Object.assign(e.style, { left: s.x + 'px', top: s.y + 'px', width: s.w + 'px', height: s.h + 'px' });
    return e;
  };
  const place = (e, cx, cy, w, h) => Object.assign(e.style, { left: cx - w / 2 + 'px', top: cy - h / 2 + 'px', width: w + 'px', height: h + 'px' });

  // ============ sound (placeholder beeps unless you add files to public/audio) ============
  let AC = null; const buffers = {}; let music = null, musicName = '';
  const SFX = {
    open: [[784, .07], [1047, .14]], buzz: [[520, .05], [780, .05], [1040, .14]],
    correct: [[660, .08], [880, .08], [1320, .2]], wrong: [[220, .18, 'sawtooth'], [165, .32, 'sawtooth']],
    present: [[880, .05], [1100, .05], [1320, .08], [1760, .18]], throw: [[300, .05], [500, .05], [700, .09]],
    hit: [[140, .08, 'square'], [90, .18, 'square']], miss: [[400, .08, 'triangle'], [300, .12, 'triangle']],
    win: [[523, .12], [659, .12], [784, .12], [1047, .35]],
  };
  async function loadAudio() {
    for (const name of [...Object.keys(SFX), 'music_lobby', 'music_game']) {
      for (const ext of ['ogg', 'mp3']) {
        try { const r = await fetch(`audio/${name}.${ext}`); if (!r.ok) continue; buffers[name] = await AC.decodeAudioData(await r.arrayBuffer()); break; } catch (e) { }
      }
    }
  }
  function sfx(name) {
    if (!AC) return;
    if (buffers[name]) { const s = AC.createBufferSource(); s.buffer = buffers[name]; s.connect(AC.destination); s.start(); return; }
    let t = AC.currentTime;
    for (const [f, d, type] of SFX[name] || []) {
      const o = AC.createOscillator(), g = AC.createGain();
      o.type = type || 'square'; o.frequency.value = f; g.gain.setValueAtTime(.06, t); g.gain.exponentialRampToValueAtTime(.001, t + d);
      o.connect(g); g.connect(AC.destination); o.start(t); o.stop(t + d + .02); t += d * .9;
    }
  }
  function setMusic(name) {
    if (!AC || name === musicName) return; musicName = name;
    if (music) { try { music.stop(); } catch (e) { } music = null; }
    const b = buffers['music_' + name]; if (!b) return;
    music = AC.createBufferSource(); music.buffer = b; music.loop = true;
    const g = AC.createGain(); g.gain.value = .5; music.connect(g); g.connect(AC.destination); music.start();
  }
  addEventListener('pointerdown', () => AC && AC.state === 'suspended' && AC.resume());

  // ============ scene ============
  // backdrop: the hills stretch sideways and the trees stay at the window edges, so wide windows have no empty margins
  const bg2 = spr('bg2'), bg4 = spr('bg4'); let bg3 = null;
  const fillBot = h('div', 'abs'); fillBot.style.cssText = 'top:719px;background:#fff';
  $('#layerBg').append(bg2, bg4, fillBot);
  const treeL = h('div', 'abs'), treeR = h('div', 'abs');
  for (const t of [treeL, treeR]) t.style.cssText += ';top:0;width:640px;height:720px;overflow:hidden';
  const tl = spr('bg5'), tr = spr('bg5'); tr.style.left = (M.sprites.bg5 ? M.sprites.bg5.x - 640 : -640) + 'px';
  treeL.append(tl); treeR.append(tr); $('#layerFg').append(treeL, treeR);
  // optional extra layer: put Background_3.png (or the processed bg3.png) in public/img and it appears between the hills
  (function () {
    const cand = M.sprites.bg3 ? [{ src: 'img/' + M.sprites.bg3.file, ...M.sprites.bg3 }] : [];
    cand.push({ src: 'img/Background_3.png', x: 0, y: 0, w: 1280, h: 720 });
    (function next(i) {
      if (i >= cand.length) return;
      const c = cand[i], im = new Image(); im.draggable = false;
      im.onload = () => { im.className = 'abs'; im._x = c.x; im._w = c.w; Object.assign(im.style, { top: c.y + 'px', height: c.h + 'px' }); bg2.after(im); bg3 = im; onFit(); };
      im.onerror = () => next(i + 1); im.src = c.src + '?v=' + Date.now();
    })(0);
  })();
  if (M.sprites.bg2) { bg2._x = M.sprites.bg2.x; bg2._w = M.sprites.bg2.w; } if (M.sprites.bg4) { bg4._x = M.sprites.bg4.x; bg4._w = M.sprites.bg4.w; }
  const qbox = h('div', 'abs'); qbox.style.cssText = 'left:0;top:0;width:1280px;height:720px;pointer-events:none';
  const qtext = h('div', 'abs qtext'), qhint = h('div', 'abs qhint'), qicon = h('img', 'abs qicon');
  const lon = spr('lights_on', 'lon');
  qbox.append(spr('box'), qtext, spr('lights_off'), lon, spr('decor'), qhint, qicon);
  world.append(qbox);
  // The instruction at the start of a question ("Fill the gap:", "Put in order:" ...) becomes a small grey Japanese hint,
  // and the answer choices "(am / is / are)" move to their own line. Questions without a known prefix are shown as they are.
  const HINTS = [
    [/^Put in order:\s*/i, '正しい語順に並べかえよう'], [/^Say in English:\s*/i, '英語で言おう'],
    [/^Make a question:\s*/i, '疑問文にしよう'], [/^Make it negative:\s*/i, '否定文にしよう'],
    [/^Answer in English:\s*/i, '英語で答えよう'], [/^Answer:\s*/i, '英語で答えよう'], [/^Speak:\s*/i, '英語で話そう'],
    [/^Which is correct\?\s*/i, '正しいのはどっち？'], [/^Say the comparative:\s*/i, '比較級を言おう'],
    [/^Say the superlative:\s*/i, '最上級を言おう'], [/^Say the past participle:\s*/i, '過去分詞を言おう'],
    [/^Say the "s" form:\s*/i, '三単現の s の形を言おう'], [/^Plural:\s*/i, '複数形を言おう'],
    [/^Rewrite with "to":\s*/i, '"to" を使って書きかえよう'], [/^Take out the relative pronoun:\s*/i, '関係代名詞を省略しよう'],
    [/^Join the sentences:\s*/i, '1つの文にしよう'], [/^Ask politely:\s*/i, 'ていねいにたずねよう'],
  ];
  function splitPrompt(text) {
    let hint = '', main = String(text).trim(), m;
    if ((m = main.match(/^Say in English \(use '(\w+)'\):\s*/i))) { hint = `英語で言おう（${m[1]} を使う）`; main = main.slice(m[0].length); }
    else if ((m = main.match(/^Fill the gap:\s*/i))) { hint = '空所に入る言葉を答えよう'; main = main.slice(m[0].length); }
    else for (const [re, jp] of HINTS) { if ((m = main.match(re))) { hint = jp; main = main.slice(m[0].length); break; } }
    if (hint === '英語で話そう' && (m = main.match(/^Finish:\s*/i))) { hint = '続きを英語で話そう'; main = main.slice(m[0].length); }
    let choices = '';
    const c = main.match(/\s*\(([^()]*\s\/\s[^()]*)\)\s*$/);
    if (c) { choices = '(' + c[1] + ')'; main = main.slice(0, c.index).trim(); if (hint === '空所に入る言葉を答えよう') hint = '（　）に入る語を選ぼう'; }
    const ab = main.match(/^(A:\s.*?)\s+(B:\s.*)$/);
    return { hint, lines: ab ? [ab[1], ab[2]] : [main], choices };
  }
  function fitBox() {
    const inner = qtext.firstChild; if (!inner) return;
    let s = 66; qtext.style.fontSize = s + 'px';
    while (s > 22 && inner.offsetHeight > qtext.clientHeight) { s -= 2; qtext.style.fontSize = s + 'px'; }
  }
  function setBox(nodes) {
    qtext.textContent = '';
    const inner = h('div', 'inner'); inner.append(...nodes); qtext.append(inner); fitBox();
  }
  if (document.fonts) document.fonts.ready.then(fitBox);

  // snow: three layers, slow & small at the back, big & fast in front. Each one fills the whole window.
  function snowLayer(cv, n, r0, r1, v0, v1, alpha, clear) {
    const ctx = cv.getContext('2d'); let f = [];
    return {
      reset() {
        const W = cv.width, H = cv.height, k = Math.round(n * (W * H) / (1280 * 720));
        f = Array.from({ length: k }, () => ({ x: Math.random() * W, y: Math.random() * H, r: r0 + Math.random() * (r1 - r0), v: v0 + Math.random() * (v1 - v0), p: Math.random() * 6.28, d: 10 + Math.random() * 25 }));
      },
      draw(dt) {
        const W = cv.width, H = cv.height; if (clear) ctx.clearRect(0, 0, W, H);
        for (const s of f) {
          s.y += s.v * dt; s.p += dt * .9; s.x += Math.sin(s.p) * s.d * dt + 6 * dt;
          if (s.y > H + 15) { s.y = -15; s.x = Math.random() * W; } if (s.x > W + 20) s.x = -20;
          ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, 6.283); ctx.fillStyle = `rgba(255,255,255,${alpha})`; ctx.fill();
          ctx.lineWidth = s.r > 6 ? 2.5 : 1.4; ctx.strokeStyle = 'rgba(130,195,230,.55)'; ctx.stroke();
        }
      },
    };
  }
  const snowLayers = [snowLayer($('#snowBack'), 130, 1.5, 3.5, 20, 45, .75, true), snowLayer($('#snowBack'), 55, 3.5, 6, 55, 95, .9, false), snowLayer($('#snowFront'), 16, 7, 13, 230, 330, .92, true)];
  onFit = () => {
    for (const el of [bg2, bg3, bg4]) {
      if (!el) continue;
      if (el._x === 0 && el._w === 1280) { el.style.left = -EX + 'px'; el.style.width = 1280 + 2 * EX + 'px'; }
    }
    Object.assign(fillBot.style, { left: -EX + 'px', width: 1280 + 2 * EX + 'px', height: EY + 3 + 'px' });
    treeL.style.left = -EX + 'px'; treeR.style.left = 640 + EX + 'px';
    for (const id of ['#snowBack', '#snowFront']) {
      const cv = $(id); cv.width = Math.ceil(1280 + 2 * EX); cv.height = Math.ceil(720 + 2 * EY); cv.style.left = -EX + 'px'; cv.style.top = -EY + 'px';
    }
    snowLayers.forEach(L => L.reset());
  };
  onFit();

  // ============ teams ============
  const teams = new Map(); let colors = [], goal = 0, layoutKey = '', lastState = null;
  const tHeight = () => 360 * CHAR_SCALE(teams.size);
  function makeTeam(t) {
    const T = { id: t.id, color: t.color, shown: 0, slots: [], freeze: false, anim: null };
    T.root = h('div', 'abs team'); T.root.style.cssText = 'left:0;top:0;width:1280px;height:720px;pointer-events:none';
    T.ring = h('div', 'abs ring'); T.img = h('div', 'abs'); T.img.style.backgroundRepeat = 'no-repeat';
    T.img.style.filter = colors[t.color] ? colors[t.color].filter : '';
    T.ring.style.setProperty('--c', colors[t.color].css);
    T.slotBox = h('div'); T.label = h('div', 'abs label'); T.label.style.setProperty('--c', colors[t.color].css);
    T.root.append(T.ring, T.img, T.slotBox, T.label);
    T.paint = () => {                     // show one frame of an animation strip
      const f = T.frame; if (!f || !T.size) return; const c = M.chars[f.name] || M.chars.idle;
      Object.assign(T.img.style, { backgroundImage: `url(img/${c.file})`, backgroundSize: `${c.n * T.size}px ${T.size}px`, backgroundPosition: `${-f.fr * T.size}px 0` });
    };
    T.setFrame = (name, fr) => { T.frame = { name, fr }; T.paint(); };
    T.play = (name, o = {}) => {
      T.anim = { name, n: (M.chars[name] || M.chars.idle).n, fps: o.fps || FPS[name] || 8, t0: null, off: o.offset || 0, loop: !!o.loop, hold: !!o.hold, marks: o.marks || {}, fired: {}, last: -1, onDone: o.onDone };
      T.img.style.transform = o.flip ? 'scaleX(-1)' : '';
    };
    T.play('idle', { loop: true, offset: Math.random() * 4000 });
    world.append(T.root);
    return T;
  }
  function layout(st) {
    const list = st.teams, n = list.length, f = CHAR_SCALE(n), pitch = Math.min(240, 1100 / Math.max(n, 1));
    list.forEach((t, i) => {
      const T = teams.get(t.id); T.f = f; T.cx = 640 + (i - (n - 1) / 2) * pitch;
      T.left = T.cx - 180 * f; T.top = FEET_Y - 334 * f; T.size = 360 * f;
      Object.assign(T.img.style, { left: T.left + 'px', top: T.top + 'px', width: T.size + 'px', height: T.size + 'px' }); T.paint();
      place(T.ring, T.cx, FEET_Y - 4, 210 * f / .64, 44 * f / .64);
      Object.assign(T.label.style, { left: T.cx - 120 + 'px', top: PRES_Y + 42 + 'px', width: '240px' });
      // present slots: rebuilt when the goal changes, re-centred under the character whenever the layout changes
      const sw = Math.min(64, .92 * pitch / st.cfg.goal); T.sw = sw;
      if (T.goal !== st.cfg.goal) {
        T.slotBox.textContent = ''; T.slots = []; T.shown = 0; T.goal = st.cfg.goal;
        for (let k = 0; k < st.cfg.goal; k++) { const e = h('img', 'abs'); e.src = 'img/dot' + (k % 3 + 1) + '.png'; T.slotBox.append(e); T.slots.push({ dot: e, k, pres: null }); }
      }
      const d = sw / 64 * .9, ph = sw * .95, pw = ph * M.sprites.present.w / M.sprites.present.h;
      T.slots.forEach(sl => {
        sl.sx = T.cx + (sl.k - (st.cfg.goal - 1) / 2) * sw;
        const dot = M.sprites['dot' + (sl.k % 3 + 1)]; place(sl.dot, sl.sx, PRES_Y + 6, dot.w * d, dot.h * d);
        if (sl.pres) place(sl.pres, sl.sx, PRES_Y, pw, ph);
      });
    });
  }
  function ensureTeams(st) {
    colors = st.colors || colors;
    const ids = st.teams.map(t => t.id);
    for (const [id, T] of teams) if (!ids.includes(id)) { T.root.remove(); teams.delete(id); }
    for (const t of st.teams) if (!teams.has(t.id)) teams.set(t.id, makeTeam(t));
    layout(st);
  }
  function syncPresents(T, count, silent) {
    if (T.freeze) return;
    const ph = T.sw * .95, pw = ph * M.sprites.present.w / M.sprites.present.h;
    while (T.shown < count && T.slots[T.shown]) {
      const s = T.slots[T.shown], p = h('img', 'abs pres' + (silent ? '' : ' pop')); p.src = 'img/present.png'; place(p, s.sx, PRES_Y, pw, ph);
      T.slotBox.append(p); s.pres = p; T.shown++;
    }
    while (T.shown > count) {
      T.shown--; const s = T.slots[T.shown], p = s.pres; s.pres = null; if (!p) continue;
      if (silent) p.remove(); else { p.classList.remove('pop'); p.classList.add('lose'); setTimeout(() => p.remove(), 900); }
    }
  }

  // animation ticker: time based; an animation starts at its first drawn frame and pauses while the tab is hidden
  let last = performance.now();
  const run = f => { try { f(); } catch (e) { console.error(e); } };
  function tick(now) {
    const gap = now - last, dt = Math.min(.1, gap / 1000); last = now;
    for (const T of teams.values()) {
      const a = T.anim; if (!a) continue;
      if (a.t0 == null) a.t0 = now - a.off; else if (gap > 400) a.t0 += gap;
      const fi = Math.max(0, Math.floor((now - a.t0) / 1000 * a.fps)); let fr;
      if (a.loop) fr = fi % a.n;
      else if (fi >= a.n) {
        for (const k in a.marks) if (!a.fired[k]) { a.fired[k] = 1; run(a.marks[k]); }
        if (a.hold) fr = a.n - 1; else { const cb = a.onDone; T.play('idle', { loop: true }); cb && run(cb); continue; }
      } else fr = fi;
      if (fr !== a.last) {
        a.last = fr; T.setFrame(a.name, fr);
        for (const k in a.marks) if (fr >= +k && !a.fired[k]) { a.fired[k] = 1; run(a.marks[k]); }
      }
    }
    for (const L of snowLayers) L.draw(dt);
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);

  // ============ effects ============
  function stamp(name, scale = .55) {
    const s = M.sprites[name], e = spr(name, 'stamp');
    place(e, 630, 200, s.w * scale, s.h * scale); world.append(e); setTimeout(() => e.remove(), 1600);
  }
  function splat(x, y) {
    for (let i = 0; i < 12; i++) {
      const p = h('div', 'abs puff'), r = 6 + Math.random() * 9; place(p, x, y, r, r); world.append(p);
      const a = Math.random() * 6.28, d = 40 + Math.random() * 70;
      p.animate([{ transform: 'none', opacity: 1 }, { transform: `translate(${Math.cos(a) * d}px,${Math.sin(a) * d - 25}px)`, opacity: 0 }], { duration: 650, easing: 'ease-out' }).onfinish = () => p.remove();
    }
  }
  function flyBall(p0, p1, ms, done) {
    const ball = spr('snowball'), s = M.sprites.snowball, sc = .13;
    ball.style.width = s.w * sc + 'px'; ball.style.height = s.h * sc + 'px';
    const base = -26, ang = Math.atan2(p1[1] - p0[1], p1[0] - p0[0]) * 180 / Math.PI + 26;
    world.append(ball); const t0 = performance.now(), arc = Math.min(150, Math.abs(p1[0] - p0[0]) * .25 + 40);
    (function step(now) {
      const t = Math.min(1, (now - t0) / ms), x = p0[0] + (p1[0] - p0[0]) * t, y = p0[1] + (p1[1] - p0[1]) * t - arc * 4 * t * (1 - t);
      ball.style.left = x - s.w * sc * .65 + 'px'; ball.style.top = y - s.h * sc * .5 + 'px';
      ball.style.transform = `rotate(${ang}deg)`;
      if (t < 1) requestAnimationFrame(step); else { ball.remove(); done(); }
    })(t0);
  }
  function doSnowball(fromId, toId) {
    const A = teams.get(fromId), B = toId != null ? teams.get(toId) : null;
    if (!A) return;
    const flip = B ? B.cx > A.cx : A.cx < 640;               // the drawn throw goes to the left; flip it for throws to the right
    if (B) B.freeze = true;
    run(() => { stamp('mark_o'); sfx('correct'); });
    if (B) setTimeout(() => { if (B.freeze) { B.freeze = false; const cur = lastState.teams.find(t => t.id === B.id); if (cur) syncPresents(B, cur.presents); } }, 6000);
    A.play('throw', {
      flip, marks: {
        [RELEASE_FRAME]: () => {
          sfx('throw');
          const rx = flip ? 360 - RELEASE_PT[0] : RELEASE_PT[0];
          const p0 = [A.left + rx * A.f, A.top + RELEASE_PT[1] * A.f];
          const p1 = B ? [B.left + HEAD_PT[0] * B.f, B.top + HEAD_PT[1] * B.f] : [flip ? 1400 : -140, p0[1] - 170];
          flyBall(p0, p1, B ? 650 : 900, () => {
            if (!B) return sfx('miss');
            B.freeze = false; B.play('hit'); sfx('hit'); splat(p1[0], p1[1]);
            const cur = lastState.teams.find(t => t.id === B.id); if (cur) syncPresents(B, cur.presents);
          });
        }
      }
    });
  }

  socket.on('fx', e => {
    const T = teams.get(e.team);
    switch (e.t) {
      case 'open': run(() => sfx('open')); break;
      case 'buzz': T && T.play('answer', { hold: true }); run(() => sfx('buzz')); break;
      case 'correct': T && T.play('yes'); run(() => { stamp('mark_o'); sfx('correct'); setTimeout(() => run(() => sfx('present')), 250); }); break;
      case 'wrong': T && T.play('no'); run(() => { stamp('mark_x'); sfx('wrong'); }); break;
      case 'snowball': doSnowball(e.from, e.to); break;
      case 'roundWon': case 'final':
        setTimeout(() => {
          for (const X of teams.values()) e.winners.includes(X.id) ? X.play('yes', { loop: true }) : X.play('no');
          run(() => sfx('win'));
        }, e.t === 'final' ? 300 : e.delay);
        break;
    }
  });

  // ============ rendering ============
  function render(st) {
    const prev = lastState; lastState = st;
    ensureTeams(st);
    const lobby = st.phase === 'lobby';
    qbox.style.display = lobby ? 'none' : '';
    $('#lobby') && ($('#lobby').style.display = lobby ? '' : 'none');
    setMusic(lobby ? 'lobby' : 'game');
    const silent = !prev || prev.phase === 'lobby' || st.phase === 'roundIntro' || st.phase === 'lobby';
    for (const t of st.teams) {
      const T = teams.get(t.id);
      T.ring.classList.toggle('on', st.buzzedId === t.id);
      T.root.classList.toggle('off', !t.connected);
      T.label.textContent = t.name + (t.roundWins ? '  ' + '★'.repeat(t.roundWins) : '');
      syncPresents(T, st.phase === 'lobby' ? 0 : t.presents, silent);
      if (st.phase === 'roundIntro' && prev && prev.phase !== 'roundIntro') T.play('idle', { loop: true });
      if (st.phase === 'lobby' && prev && prev.phase !== 'lobby') T.play('idle', { loop: true });
    }
    lon.classList.toggle('on', st.phase === 'open');
    const q = st.q, showQ = ['reading', 'open', 'buzzed', 'wrong', 'reveal'].includes(st.phase) && q;
    qicon.style.display = showQ ? '' : 'none';
    if (showQ) qicon.src = q.type === 'snowball' ? 'img/snowball.png' : 'img/present.png';
    const parts = showQ ? splitPrompt(q.text) : { hint: '', lines: [], choices: '' };
    qhint.textContent = parts.hint;
    const key = st.phase + '|' + st.roundIdx + '|' + st.qNum;
    if (key !== render.key || st.phase === 'final') {
      render.key = key; clearTimeout(render.bt);
      if (st.phase === 'roundIntro') setBox([h('div', '', 'Round ' + (st.roundIdx + 1)), h('div', 'sub', st.roundName)]);
      else if (showQ && st.phase !== 'reveal') setBox([...parts.lines.map(l => h('div', '', l)), ...(parts.choices ? [h('div', 'choices', parts.choices)] : [])]);
      else if (st.phase === 'reveal') setBox([h('div', 'q2', parts.lines.join('  ')), h('div', 'ans', q.answer || '')]);
      else if (st.phase === 'roundEnd') render.bt = setTimeout(() => {
        const names = st.winners.map(id => (st.teams.find(t => t.id === id) || {}).name);
        setBox([h('div', '', !names.length ? 'No winner this round' : names.length > 1 ? names.join(' & ') + ' draw!' : names[0] + ' team wins!'), h('div', 'sub', 'Round ' + (st.roundIdx + 1) + ' of ' + st.roundCount)]);
      }, 1300);
      else if (st.phase === 'final') {
        const names = st.winners.map(id => (st.teams.find(t => t.id === id) || {}).name);
        setBox([h('div', '', !names.length ? 'Thanks for playing!' : names.join(' & ') + (names.length > 1 ? ' win!' : ' wins!')), h('div', 'sub', st.teams.map(t => t.name + ' ' + t.roundWins).join('   '))]);
      }
    }
  }

  // ============ lobby / setup ============
  let info = null;
  function buildLobby(ack) {
    info = ack; colors = ack.colors;
    const lobby = h('div', 'abs'); lobby.id = 'lobby';
    const title = spr('title'); const sc = .5, s = M.sprites.title;
    Object.assign(title.style, { left: '20px', top: '14px', width: s.w * sc + 'px', height: s.h * sc + 'px' });
    const panel = h('div', 'abs paper panel');
    panel.innerHTML = `<div class="left"><img id="qr" alt=""><div class="code" id="code"></div><div class="url" id="url"></div></div>
      <div class="right">
        <div class="row"><span>Presents to win</span><select id="goal"></select></div>
        <div class="row"><span>Buzzers open</span><select id="delay"><option value="0">right away</option><option value="2000">after 2 s</option><option value="4000">after 4 s</option><option value="-1">when I press Space</option></select></div>
        <div class="row"><span>Snowball questions</span><select id="snow"><option value="0">none</option><option value="0.2">a few</option><option value="0.3">some</option><option value="0.5">lots</option></select></div>
        <div style="margin-top:4px">Rounds</div><div class="rounds" id="rounds"></div>
        <div class="row"><button class="btn small ghost" id="addRound">+ round</button><button class="btn small ghost" id="upload">Upload CSV</button></div>
        <div class="foot"><span id="joined"></span><button class="btn" id="go" disabled>Start</button></div>
      </div>`;
    lobby.append(title, panel); ui.append(lobby);
    $('#qr').src = ack.qr; $('#code').textContent = ack.code; $('#url').textContent = ack.base.replace(/^https?:\/\//, '') + '/play';
    for (let i = 1; i <= 6; i++) $('#goal').append(new Option(i, i));
    const file = h('input'); file.type = 'file'; file.accept = '.csv,.txt,.tsv'; file.style.display = 'none'; panel.append(file);
    const send = p => socket.emit('host:config', p);
    $('#goal').onchange = e => send({ goal: +e.target.value });
    $('#delay').onchange = e => send({ openDelay: +e.target.value });
    $('#snow').onchange = e => send({ snowballChance: +e.target.value });
    $('#addRound').onclick = () => { const r = lastState.cfg.rounds.slice(); r.push(r[r.length - 1] || lastState.sets[0].id); send({ rounds: r }); };
    $('#go').onclick = () => socket.emit('host:start');
    $('#upload').onclick = () => file.click();
    file.onchange = async () => {
      const f = file.files[0]; if (!f) return; const csv = await f.text(); file.value = '';
      socket.emit('host:addSet', { name: f.name, csv }, r => { if (r && r.ok) send({ rounds: [...lastState.cfg.rounds, r.id] }); else alert('Could not read any questions from that file.'); });
    };
    const ri = h('div', 'abs'); ri.id = 'remoteInfo';
    ri.innerHTML = `Teacher remote: <b>${ack.base.replace(/^https?:\/\//, '')}/teacher</b> &nbsp; room <b>${ack.code}</b> &nbsp; PIN <b>${ack.pin}</b>`;
    const hint = h('div', 'abs', 'Space next · Y correct · N wrong · S skip · R remote · ' + VERSION); hint.id = 'hint';
    ui.append(ri, hint);
  }
  function renderLobby(st) {
    if (!$('#lobby')) return;
    const c = st.cfg;
    const set = (id, v) => { const e = $(id); if (e && document.activeElement !== e) e.value = v; };
    set('#goal', c.goal); set('#delay', c.openDelay); set('#snow', c.snowballChance);
    const rk = JSON.stringify([c.rounds, st.sets]);
    if (rk !== renderLobby.rk) {
      renderLobby.rk = rk; const box = $('#rounds'); box.textContent = '';
      c.rounds.forEach((id, i) => {
        const row = h('div', 'row'), sel = h('select');
        st.sets.forEach(s => sel.append(new Option(`${s.name} (${s.count})`, s.id)));
        sel.value = id; sel.onchange = () => { const r = c.rounds.slice(); r[i] = sel.value; socket.emit('host:config', { rounds: r }); };
        const x = h('button', 'btn small red', '×'); x.onclick = () => socket.emit('host:config', { rounds: c.rounds.filter((_, j) => j !== i) });
        row.append(h('span', '', (i + 1) + '.'), sel, x); box.append(row);
      });
    }
    const n = st.teams.length; $('#joined').textContent = n + (n === 1 ? ' team' : ' teams');
    $('#go').disabled = n < 2 || !c.rounds.length;
  }
  socket.on('state', st => { st.colors = colors; render(st); renderLobby(st); });

  // ============ controls ============
  const act = t => socket.emit('act', t);
  addEventListener('keydown', e => {
    if (/^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement.tagName) && e.key !== 'Escape') return;
    const k = e.key.toLowerCase();
    if (k === 'r') { const ri = $('#remoteInfo'); if (ri) ri.style.display = ri.style.display === 'block' ? 'none' : 'block'; return; }
    if (!lastState || lastState.phase === 'lobby') return;
    if (k === ' ' || k === 'enter' || k === 'arrowright') { e.preventDefault(); act('next'); }
    else if (k === 'y' || k === 'c') act('correct');
    else if (k === 'n' || k === 'x') act('incorrect');
    else if (k === 's') act('skip');
    else if (k === 'escape' && confirm('Back to the lobby? Scores will reset.')) act('lobby');
  });

  // ============ start screen ============
  const startScreen = h('div', 'abs'); startScreen.id = 'start';
  const big = spr('title'); const s0 = M.sprites.title;
  Object.assign(big.style, { left: '300px', top: '40px', width: s0.w * .55 + 'px', height: s0.h * .55 + 'px' });
  const go = h('button', 'btn', 'Create game'); startScreen.append(big, go); ui.append(startScreen);
  const saved = JSON.parse(sessionStorage.getItem('quizHost') || 'null');
  const begin = (ack) => {
    startScreen.remove(); buildLobby(ack);
    sessionStorage.setItem('quizHost', JSON.stringify({ code: ack.code, pin: ack.pin }));
    AC = AC || new (window.AudioContext || window.webkitAudioContext)(); loadAudio();
  };
  if (saved) {
    const b = h('button', 'btn ghost', 'Resume game ' + saved.code); b.style.cssText = 'position:absolute;left:500px;top:660px;font-size:26px';
    b.onclick = () => socket.emit('host:resume', saved, r => r && r.ok ? begin(r) : (sessionStorage.removeItem('quizHost'), b.remove()));
    startScreen.append(b);
  }
  go.onclick = () => socket.emit('host:create', null, begin);
})();
