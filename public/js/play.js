(() => {
  const socket = io();
  const ART = { off: 'img/buzzer_off.jpg', ready: 'img/buzzer_ready.jpg', pressed: 'img/buzzer_pressed.jpg' };
  Object.values(ART).forEach(u => { const i = new Image(); i.src = u; });
  const params = new URLSearchParams(location.search);
  let saved = JSON.parse(localStorage.getItem('quizTeam') || 'null');
  let colors = [], code = (params.get('room') || '').toUpperCase(), me = null, st = null, lockTimer = null, joined = false;
  const codeEl = $('#code'), msg = $('#msg');
  codeEl.value = code;

  const say = t => { msg.textContent = t || ''; };
  function showPick(taken) {
    $('#pick').style.display = '';
    const box = $('#colors'); box.textContent = '';
    colors.forEach((c, i) => {
      const b = h('button'); b.style.setProperty('--c', c.css); b.disabled = taken.includes(i);
      const img = h('div'); img.style.cssText = 'width:100px;height:100px;margin:0 auto;background:url(img/char_idle.png) 0 0 / auto 100% no-repeat'; img.style.filter = c.filter;
      b.append(img, h('div', '', c.name)); b.onclick = () => join(i); box.append(b);
    });
  }
  function lookup() {
    code = codeEl.value.trim().toUpperCase();
    if (code.length !== 4) { $('#pick').style.display = 'none'; return; }
    socket.emit('player:colors', { code }, r => {
      if (!r || !r.ok) { say('Room not found'); $('#pick').style.display = 'none'; return; }
      colors = r.colors; say(r.phase === 'lobby' ? '' : 'The game has started'); showPick(r.taken);
      if (r.phase !== 'lobby') $('#colors').querySelectorAll('button').forEach(b => b.disabled = true);
    });
  }
  function join(color, token) {
    socket.emit('player:join', { code, color, token }, r => {
      if (!r || !r.ok) {
        if (token) { localStorage.removeItem('quizTeam'); saved = null; return lookup(); }
        say(r && r.error === 'taken' ? 'That team is taken' : r && r.error === 'started' ? 'The game has started' : 'Room not found'); return lookup();
      }
      colors = r.colors; me = r; joined = true; localStorage.setItem('quizTeam', JSON.stringify({ code, token: r.token }));
      $('#join').style.display = 'none'; const b = $('#buzzer'); b.style.display = 'block';
      b.style.setProperty('--c', colors[r.color].css); $('#badge').textContent = colors[r.color].name;
      if (st) draw();
    });
  }
  codeEl.addEventListener('input', lookup);

  function draw() {
    if (!st || !joined) return;
    clearTimeout(lockTimer);
    const mine = st.buzzedId === st.me.id;
    const key = mine ? 'pressed' : st.canBuzz ? 'ready' : 'off';
    $('#art').src = ART[key];
    if (st.lockMs > 0) lockTimer = setTimeout(() => { st.lockMs = 0; st.canBuzz = st.phase === 'open' && !st.me.tried; draw(); }, st.lockMs + 30);
  }
  socket.on('state', s => { st = s; draw(); });
  $('#buzzer').addEventListener('pointerdown', e => {
    e.preventDefault();
    if (!st || !st.canBuzz) return;
    socket.emit('player:buzz');
    st.canBuzz = false; $('#art').src = ART.pressed;          // instant feedback; the server confirms who was first
    if (navigator.vibrate) navigator.vibrate(40);
  });
  socket.on('kicked', () => { localStorage.removeItem('quizTeam'); location.href = '/play'; });
  socket.on('connect', () => {
    if (joined && me) join(me.color, me.token);                 // reconnect after wifi drop
    else if (saved && (!code || saved.code === code)) { code = saved.code; join(undefined, saved.token); }
    else if (code) lookup();
  });
})();
