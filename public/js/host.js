(async () => {
  const socket = io();
  const stage = $('#stage'), world = $('#world'), ui = $('#ui');
  const fit = () => { const s = Math.min(innerWidth / 1280, innerHeight / 720); stage.style.transform = `translate(${(innerWidth - 1280 * s) / 2}px,${(innerHeight - 720 * s) / 2}px) scale(${s})`; };
  addEventListener('resize', fit); fit();

  // ============ settings you may want to tweak ============
  const FPS = { idle: 4, answer: 8, yes: 8, no: 8, throw: 8, hit: 8 };   // frames per second of each character animation
  const RELEASE_FRAME = 11, RELEASE_PT = [40, 135];    // throw animation: frame where the snowball leaves the hand, and where (in the 360px frame)
  const HEAD_PT = [180, 100];                          // where a snowball aims, in the 360px frame
  const CHAR_SCALE = n => (n >= 6 ? 0.56 : 0.64);      // on-screen size of the 360px frames
  const FEET_Y = 600, PRES_Y = 645;

  const M = await (await fetch('img/manifest.json')).json();
  const frameUrl = (a, i) => `img/char/${a}/${String(i).padStart(2, '0')}.png`;
  const urls = Object.values(M.sprites).filter(s => !s.file.startsWith('buzzer')).map(s => 'img/' + s.file);
  for (const [a, c] of Object.entries(M.chars)) for (let i = 0; i < c.n; i++) urls.push(frameUrl(a, i));
  await Promise.all(urls.map(u => new Promise(r => { const i = new Image(); i.onload = i.onerror = r; i.src = u; })));

  const spr = (name, cls) => {
    const s = M.sprites[name], e = document.createElement('img');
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
  $('#layerBg').append(spr('bg2'), spr('bg4'));
  $('#layerFg').append(spr('bg5'));
  const qbox = h('div', 'abs'); qbox.style.cssText = 'left:0;top:0;width:1280px;height:720px;pointer-events:none';
  const qtext = h('div', 'abs qtext'); const qicon = h('img', 'abs qicon');
  const lon = spr('lights_on', 'lon');
  qbox.append(spr('box'), qtext, spr('decor'), spr('lights_off'), lon, qicon);
  world.append(qbox);
  function setBox(nodes) {
    qtext.textContent = '';
    const inner = h('div', 'inner'); inner.append(...nodes); qtext.append(inner);
    let s = 66; qtext.style.fontSize = s + 'px';
    while (s > 22 && inner.offsetHeight > qtext.clientHeight) { s -= 2; qtext.style.fontSize = s + 'px'; }
  }

  // snow: three layers, slow & small at the back, fast & big in front
  function snowLayer(cv, n, r0, r1, v0, v1, alpha) {
    const ctx = cv.getContext('2d');
    const f = Array.from({ length: n }, () => ({ x: Math.random() * 1280, y: Math.random() * 720, r: r0 + Math.random() * (r1 - r0), v: v0 + Math.random() * (v1 - v0), p: Math.random() * 6.28, d: 10 + Math.random() * 25 }));
    return dt => {
      ctx.clearRect(0, 0, 1280, 720);
      for (const s of f) {
        s.y += s.v * dt; s.p += dt * .9; s.x += Math.sin(s.p) * s.d * dt + 6 * dt;
        if (s.y > 735) { s.y = -15; s.x = Math.random() * 1280; } if (s.x > 1300) s.x = -20;
        ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, 6.283);
        ctx.fillStyle = `rgba(255,255,255,${alpha})`; ctx.fill();
        ctx.lineWidth = s.r > 6 ? 2.5 : 1.2; ctx.strokeStyle = 'rgba(130,195,230,.55)'; ctx.stroke();
      }
    };
  }
  const sb = snowLayer($('#snowBack'), 130, 1.5, 3.5, 20, 45, .75);
  const snowMid = (() => { const ctx = $('#snowBack').getContext('2d'); const f = Array.from({ length: 55 }, () => ({ x: Math.random() * 1280, y: Math.random() * 720, r: 3.5 + Math.random() * 2.5, v: 55 + Math.random() * 40, p: Math.random() * 6.28, d: 20 + Math.random() * 25 })); return dt => { for (const s of f) { s.y += s.v * dt; s.p += dt; s.x += Math.sin(s.p) * s.d * dt + 10 * dt; if (s.y > 735) { s.y = -15; s.x = Math.random() * 1280; } if (s.x > 1300) s.x = -20; ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, 6.283); ctx.fillStyle = 'rgba(255,255,255,.9)'; ctx.fill(); ctx.lineWidth = 1.8; ctx.strokeStyle = 'rgba(130,195,230,.6)'; ctx.stroke(); } }; })();
  const snowFront = snowLayer($('#snowFront'), 16, 7, 13, 230, 330, .92);

  // ============ teams ============
  const teams = new Map(); let colors = [], goal = 0, layoutKey = '', lastState = null;
  const tHeight = () => 360 * CHAR_SCALE(teams.size);
  function makeTeam(t) {
    const T = { id: t.id, color: t.color, shown: 0, slots: [], freeze: false, anim: null };
    T.root = h('div', 'abs team'); T.root.style.cssText = 'left:0;top:0;width:1280px;height:720px;pointer-events:none';
    T.ring = h('div', 'abs ring'); T.img = h('img', 'abs'); T.img.draggable = false;
    T.img.style.filter = colors[t.color] ? colors[t.color].filter : '';
    T.ring.style.setProperty('--c', colors[t.color].css);
    T.slotBox = h('div'); T.label = h('div', 'abs label'); T.label.style.setProperty('--c', colors[t.color].css);
    T.root.append(T.ring, T.img, T.slotBox, T.label);
    T.play = (name, o = {}) => {
      T.anim = { name, n: M.chars[name].n, fps: o.fps || FPS[name] || 8, t0: performance.now() - (o.offset || 0), loop: !!o.loop, hold: !!o.hold, marks: o.marks || {}, fired: {}, last: -1, onDone: o.onDone };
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
      Object.assign(T.img.style, { left: T.left + 'px', top: T.top + 'px', width: T.size + 'px', height: T.size + 'px' });
      place(T.ring, T.cx, FEET_Y - 4, 210 * f / .64, 44 * f / .64);
      Object.assign(T.label.style, { left: T.cx - 120 + 'px', top: PRES_Y + 42 + 'px', width: '240px' });
      // present slots
      const sw = Math.min(64, .92 * pitch / st.cfg.goal);
      if (T.goal !== st.cfg.goal || T.sw !== sw) {
        T.slotBox.textContent = ''; T.slots = []; T.shown = 0; T.goal = st.cfg.goal; T.sw = sw;
        for (let k = 0; k < st.cfg.goal; k++) {
          const dot = M.sprites['dot' + (k % 3 + 1)], e = h('img', 'abs'); e.src = 'img/dot' + (k % 3 + 1) + '.png';
          const sx = T.cx + (k - (st.cfg.goal - 1) / 2) * sw, d = sw / 64 * .9;
          place(e, sx, PRES_Y + 6, dot.w * d, dot.h * d); T.slotBox.append(e);
          T.slots.push({ sx, pres: null });
        }
      }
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
    const ph = T.sw * .95, pw = ph * 439 / 506;
    while (T.shown < count && T.slots[T.shown]) {
      const s = T.slots[T.shown], p = h('img', 'abs pres' + (silent ? '' : ' pop')); p.src = 'img/present.png'; place(p, s.sx, PRES_Y, pw, ph);
      T.slotBox.append(p); s.pres = p; T.shown++;
    }
    while (T.shown > count) {
      T.shown--; const s = T.slots[T.shown], p = s.pres; s.pres = null; if (!p) continue;
      if (silent) p.remove(); else { p.classList.remove('pop'); p.classList.add('lose'); setTimeout(() => p.remove(), 900); }
    }
  }

  // animation ticker
  let last = performance.now();
  function tick(now) {
    const dt = Math.min(.1, (now - last) / 1000); last = now;
    for (const T of teams.values()) {
      const a = T.anim; if (!a) continue;
      const fi = Math.floor((now - a.t0) / 1000 * a.fps); let fr;
      if (a.loop) fr = fi % a.n;
      else if (fi >= a.n) { if (a.hold) fr = a.n - 1; else { const cb = a.onDone; T.play('idle', { loop: true }); cb && cb(); continue; } }
      else fr = fi;
      if (fr !== a.last) {
        a.last = fr; T.img.src = frameUrl(a.name, fr);
        for (const k in a.marks) if (fr >= +k && !a.fired[k]) { a.fired[k] = 1; a.marks[k](); }
      }
    }
    sb(dt); snowMid(dt); snowFront(dt);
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
    stamp('mark_o'); sfx('correct');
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
      case 'open': sfx('open'); break;
      case 'buzz': sfx('buzz'); T && T.play('answer', { hold: true }); break;
      case 'correct': stamp('mark_o'); sfx('correct'); setTimeout(() => sfx('present'), 250); T && T.play('yes'); break;
      case 'wrong': stamp('mark_x'); sfx('wrong'); T && T.play('no'); break;
      case 'snowball': doSnowball(e.from, e.to); break;
      case 'roundWon': case 'final':
        setTimeout(() => {
          sfx('win');
          for (const X of teams.values()) e.winners.includes(X.id) ? X.play('yes', { loop: true }) : X.play('no');
        }, e.t === 'final' ? 300 : e.delay);
        break;
      case 'question': break;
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
    const key = st.phase + '|' + st.roundIdx + '|' + st.qNum;
    if (key !== render.key || st.phase === 'final') {
      render.key = key; clearTimeout(render.bt);
      if (st.phase === 'roundIntro') setBox([h('div', '', 'Round ' + (st.roundIdx + 1)), h('div', 'sub', st.roundName)]);
      else if (showQ && st.phase !== 'reveal') setBox([h('div', '', q.text)]);
      else if (st.phase === 'reveal') setBox([h('div', 'q2', q.text), h('div', 'ans', q.answer || '')]);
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
    const hint = h('div', 'abs', 'Space next · Y correct · N wrong · S skip · R remote'); hint.id = 'hint';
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
