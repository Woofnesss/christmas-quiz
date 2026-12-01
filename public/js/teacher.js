(() => {
  const socket = io(); let colors = [], creds = JSON.parse(sessionStorage.getItem('quizRemote') || 'null'), st = null;
  const params = new URLSearchParams(location.search);
  if (params.get('room')) $('#code').value = params.get('room').toUpperCase();
  const connect = c => socket.emit('remote:join', c, r => {
    if (!r || !r.ok) { $('#err').textContent = 'Wrong room code or PIN'; sessionStorage.removeItem('quizRemote'); return; }
    colors = r.colors; creds = c; sessionStorage.setItem('quizRemote', JSON.stringify(c));
    $('#join').style.display = 'none'; $('#panel').style.display = 'flex';
  });
  $('#go').onclick = () => connect({ code: $('#code').value.trim().toUpperCase(), pin: $('#pin').value.trim() });
  socket.on('connect', () => creds && connect(creds));
  const act = t => socket.emit('act', t);
  $('#ok').onclick = () => act('correct'); $('#no').onclick = () => act('incorrect');
  $('#next').onclick = () => act('next'); $('#skip').onclick = () => act('skip');
  $('#lobby').onclick = () => confirm('Back to the lobby? Scores will reset.') && act('lobby');
  const LABEL = { lobby: 'Lobby', roundIntro: 'Round starting', reading: 'Question shown - buzzers not open yet', open: 'Buzzers open', buzzed: 'Someone buzzed!', wrong: 'Wrong answer', reveal: 'Answer shown', roundEnd: 'Round over', final: 'Game over' };
  socket.on('state', s => {
    st = s;
    $('#status').textContent = `${LABEL[s.phase] || s.phase}${s.q ? ' - ' + (s.q.type === 'snowball' ? 'snowball' : 'present') + ' question' : ''}`;
    $('#q').textContent = s.q ? s.q.text : (s.phase === 'roundIntro' ? 'Round ' + (s.roundIdx + 1) + ': ' + s.roundName : '');
    $('#a').textContent = s.q && s.q.answer ? s.q.answer : '';
    const b = s.teams.find(t => t.id === s.buzzedId), who = $('#who');
    who.textContent = b ? b.name : '-'; who.style.color = b ? colors[b.color].css : '';
    $('#ok').disabled = $('#no').disabled = s.phase !== 'buzzed';
    $('#next').textContent = s.phase === 'reading' ? 'Open buzzers' : s.phase === 'roundEnd' ? 'Next round' : 'Next question';
    $('#scores').textContent = s.teams.map(t => `${t.name}: ${t.presents} presents, ${t.roundWins} round wins${t.connected ? '' : ' (offline)'}`).join('\n');
    $('#scores').style.whiteSpace = 'pre-line';
  });
})();
