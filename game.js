(() => {
  const siteLoader = document.querySelector('#site-loader');
  const loaderStartedAt = performance.now();
  const dismissLoader = () => setTimeout(() => { siteLoader.classList.add('is-done'); siteLoader.setAttribute('aria-hidden', 'true'); }, Math.max(0, 4000 - (performance.now() - loaderStartedAt)));
  if (document.readyState === 'complete') dismissLoader();
  else window.addEventListener('load', dismissLoader, { once: true });  const modal = document.querySelector('#game-modal');
  const canvas = document.querySelector('#game-canvas');
  const ctx = canvas.getContext('2d');
  const overlay = document.querySelector('#game-overlay');
  const siteAccess = document.querySelector('#site-access');
  const siteIdForm = document.querySelector('#site-id-form');
  const siteIdInput = document.querySelector('#site-game-id');
  const siteIdError = document.querySelector('#site-id-error');
  const VALID_GAME_IDS = new Set(['arsh-play-01', 'arsh-play-035']); // Add issued IDs here.

  const scoreLabel = document.querySelector('#score');
  const player = { x: 360, y: 385, width: 30, height: 28, speed: 6 };
  const keys = new Set();
  let drops = [], score = 0, running = false, frame = 0, raf = 0, touchX = null;
  let gameMode = 'dodge', lane = 1, obstacles = [], runnerFrame = 0, jump = 0, roadOffset = 0;

  function openGame(mode = 'dodge') {
    stopGame(); gameMode = mode;
    const runner = gameMode === 'runner';
    document.querySelector('#modal-title').textContent = runner ? 'Road Run' : 'Neon Dodge';
    document.querySelector('.game-instructions').innerHTML = runner
      ? 'Switch lanes with <b>← →</b>, jump with <b>↑ / Space</b> · Tap the canvas to move'
      : 'Move with <b>← →</b> or <b>A / D</b> · On mobile, tap left or right side';
    canvas.setAttribute('aria-label', runner ? 'Road Run game area' : 'Neon Dodge game area');
    overlay.querySelector('h3').textContent = 'Ready, player?';
    overlay.querySelector('p').textContent = runner ? 'Switch lanes, jump over barriers, and collect stars.' : 'Dodge the falling shapes and see how long you last.';
    overlay.querySelector('#start-game').innerHTML = 'Start game <span>→</span>';
    overlay.classList.remove('hidden');
    modal.classList.add('open'); modal.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden'; drawScene(); document.querySelector('#start-game').focus();
  }
  function closeGame() {
    modal.classList.remove('open'); modal.setAttribute('aria-hidden', 'true');
    document.body.style.overflow = ''; stopGame(); keys.clear();
  }
  function drawDodge() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const grad = ctx.createLinearGradient(0, 0, 0, canvas.height);
    grad.addColorStop(0, '#b6aef5'); grad.addColorStop(1, '#d9d4f4');
    ctx.fillStyle = grad; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = 'rgba(255,255,255,.25)'; ctx.lineWidth = 1;
    for (let x = 0; x < canvas.width; x += 36) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, canvas.height); ctx.stroke(); }
    for (let y = 0; y < canvas.height; y += 36) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(canvas.width, y); ctx.stroke(); }
    ctx.fillStyle = '#e4f47d'; ctx.beginPath(); ctx.arc(560, 112, 88, 0, Math.PI * 2); ctx.fill();
    drops.forEach(d => { ctx.save(); ctx.translate(d.x, d.y); ctx.rotate(d.angle); ctx.fillStyle = d.color; ctx.beginPath(); ctx.roundRect(-d.size / 2, -d.size / 2, d.size, d.size, 5); ctx.fill(); ctx.restore(); });
    ctx.fillStyle = '#ff7951'; ctx.beginPath(); ctx.moveTo(player.x, player.y - 18); ctx.lineTo(player.x - 18, player.y + 13); ctx.lineTo(player.x + 18, player.y + 13); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#bd543b'; ctx.fillRect(player.x - 11, player.y + 10, 22, 4);
  }
  function laneX(which, y) {
    const p = Math.max(0, Math.min(1, (y - 112) / (canvas.height - 112)));
    const left = 235 - 158 * p, right = 485 + 158 * p;
    return left + (right - left) * (which + .5) / 3;
  }
  function drawRoad() {
    const w = canvas.width, h = canvas.height;
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#99d7d7'); sky.addColorStop(.39, '#f2d9a0'); sky.addColorStop(.4, '#82ad7d'); sky.addColorStop(1, '#a8d7c2');
    ctx.fillStyle = sky; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#779f79'; ctx.beginPath(); ctx.moveTo(0, 170); ctx.quadraticCurveTo(130, 75, 260, 170); ctx.lineTo(260, 230); ctx.lineTo(0, 230); ctx.fill();
    ctx.fillStyle = '#8bb58a'; ctx.beginPath(); ctx.moveTo(440, 180); ctx.quadraticCurveTo(560, 90, 720, 170); ctx.lineTo(720, 230); ctx.lineTo(440, 230); ctx.fill();
    ctx.fillStyle = '#4b4c5c'; ctx.beginPath(); ctx.moveTo(235, 112); ctx.lineTo(485, 112); ctx.lineTo(645, h); ctx.lineTo(75, h); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#fbf0c7'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(235, 112); ctx.lineTo(75, h); ctx.moveTo(485, 112); ctx.lineTo(645, h); ctx.stroke();
    for (let y = 118; y < h; y += 42) {
      const yy = 118 + ((y - 118 + roadOffset) % 322);
      const p = (yy - 112) / (h - 112), left = 235 - 158 * p, right = 485 + 158 * p;
      const dash = 4 + p * 15;
      for (const divider of [1, 2]) { const x = left + (right - left) * divider / 3; ctx.strokeStyle = '#f8f2df'; ctx.lineWidth = 2 + p * 2; ctx.beginPath(); ctx.moveTo(x, yy); ctx.lineTo(x, yy + dash); ctx.stroke(); }
    }
    obstacles.forEach(o => {
      const p = Math.max(.25, Math.min(1.3, .45 + o.y / 420));
      const x = laneX(o.lane, o.y), size = 15 + p * 20;
      if (o.type === 'star') {
        ctx.save(); ctx.translate(x, o.y); ctx.rotate(runnerFrame * .04); ctx.fillStyle = '#ffe77a'; ctx.font = 'bold ' + Math.round(size) + 'px sans-serif'; ctx.textAlign = 'center'; ctx.fillText('✦', 0, 0); ctx.restore();
      } else {
        ctx.fillStyle = o.type === 'barrier' ? '#ff835e' : '#7389dc';
        ctx.fillRect(x - size / 2, o.y - size * .55, size, size * .65);
        ctx.fillStyle = '#fff0c7'; ctx.fillRect(x - size / 2, o.y - size * .55, size, Math.max(3, size * .15));
        ctx.fillStyle = 'rgba(30,34,48,.25)'; ctx.fillRect(x - size * .45, o.y + size * .1, size * .9, size * .13);
      }
    });
    const x = laneX(lane, 365), lift = jump > 0 ? Math.sin((40 - jump) / 40 * Math.PI) * 48 : 0, py = 365 - lift;
    ctx.fillStyle = 'rgba(24,29,43,.2)'; ctx.beginPath(); ctx.ellipse(x, 371, 14, 5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffdb9b'; ctx.beginPath(); ctx.arc(x, py - 22, 8, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ff7951'; ctx.beginPath(); ctx.roundRect(x - 10, py - 13, 20, 19, 6); ctx.fill();
    ctx.strokeStyle = '#374b75'; ctx.lineWidth = 5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x - 5, py + 5); ctx.lineTo(x - 9, py + 15); ctx.moveTo(x + 5, py + 5); ctx.lineTo(x + 9, py + 15); ctx.stroke();
    ctx.lineCap = 'butt';
  }
  function drawScene() {
    if (gameMode === 'runner') drawRoad(); else drawDodge();
    if (running) raf = requestAnimationFrame(tick);
  }
  function startGame() {
    cancelAnimationFrame(raf); score = 0; scoreLabel.textContent = '0'; overlay.classList.add('hidden'); running = true;
    if (gameMode === 'runner') { obstacles = []; lane = 1; runnerFrame = 0; roadOffset = 0; jump = 0; }
    else { drops = []; frame = 0; player.x = canvas.width / 2; }
    tick();
  }
  function stopGame() { running = false; cancelAnimationFrame(raf); }
  function endGame() {
    stopGame(); overlay.classList.remove('hidden');
    overlay.querySelector('h3').textContent = gameMode === 'runner' ? 'Great run!' : 'Nice run!';
    overlay.querySelector('p').textContent = 'You scored ' + score + '. Want another go?';
    overlay.querySelector('#start-game').innerHTML = 'Play again <span>→</span>';
    drawScene();
  }
  function tickRunner() {
    runnerFrame++; roadOffset = (roadOffset + 5) % 42;
    if (jump > 0) jump--;
    if (runnerFrame % Math.max(22, 52 - Math.floor(score / 10)) === 0) {
      const laneChoice = Math.floor(Math.random() * 3), roll = Math.random();
      obstacles.push({ lane: laneChoice, y: 116, type: roll < .3 ? 'star' : roll < .67 ? 'barrier' : 'crate' });
    }
    const speed = 3.4 + Math.min(4, score * .008);
    obstacles.forEach(o => { o.y += speed; });
    const collision = obstacles.find(o => o.lane === lane && o.y > 340 && o.y < 380);
    if (collision) {
      if (collision.type === 'star') { score += 10; obstacles = obstacles.filter(o => o !== collision); }
      else if (collision.type === 'barrier' && jump > 0) obstacles = obstacles.filter(o => o !== collision);
      else return endGame();
    }
    obstacles = obstacles.filter(o => o.y < 445);
    if (runnerFrame % 8 === 0) { score++; scoreLabel.textContent = score; }
    drawScene();
  }
  function tick() {
    if (!running) return;
    if (gameMode === 'runner') return tickRunner();
    frame++;
    if (keys.has('arrowleft') || keys.has('a')) player.x -= player.speed;
    if (keys.has('arrowright') || keys.has('d')) player.x += player.speed;
    if (touchX !== null) { player.x += Math.sign(touchX - player.x) * player.speed * 1.4; if (Math.abs(touchX - player.x) < 8) touchX = null; }
    player.x = Math.max(20, Math.min(canvas.width - 20, player.x));
    if (frame % Math.max(16, 43 - Math.floor(score / 5)) === 0) {
      const size = 13 + Math.random() * 13;
      drops.push({ x: 16 + Math.random() * (canvas.width - 32), y: -20, size, speed: 2.5 + Math.random() * 2 + score * .035, angle: Math.random(), spin: (Math.random() - .5) * .08, color: Math.random() > .5 ? '#fff9ed' : '#ff855f' });
    }
    for (const d of drops) { d.y += d.speed; d.angle += d.spin; if (Math.abs(d.x - player.x) < d.size / 2 + 12 && Math.abs(d.y - player.y) < d.size / 2 + 12) return endGame(); }
    drops = drops.filter(d => d.y < canvas.height + 25);
    if (frame % 6 === 0) { score++; scoreLabel.textContent = score; }
    drawScene();
  }
  document.querySelectorAll('.play-game').forEach(b => b.addEventListener('click', () => openGame(b.dataset.game === 'runner' ? 'runner' : 'dodge')));
  siteIdForm.addEventListener('submit', e => {
    e.preventDefault();
    const enteredId = siteIdInput.value.trim();
    if (!VALID_GAME_IDS.has(enteredId)) { siteIdError.textContent = 'That ID did not match. Check it and try again.'; siteIdInput.focus(); return; }
    siteIdError.textContent = ''; document.body.classList.add('site-unlocked'); siteAccess.classList.add('hidden');
  });
  document.querySelector('.modal-close').addEventListener('click', closeGame);
  document.querySelector('#start-game').addEventListener('click', startGame);
  document.querySelector('#restart-game').addEventListener('click', startGame);
  modal.addEventListener('click', e => { if (e.target === modal) closeGame(); });
  window.addEventListener('keydown', e => {
    if (!modal.classList.contains('open')) return;
    if (e.key === 'Escape') { closeGame(); return; }
    if (gameMode === 'runner') {
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', ' ', 'a', 'd', 'w'].includes(e.key)) e.preventDefault();
      if (!e.repeat && running) {
        if (e.key === 'ArrowLeft' || e.key.toLowerCase() === 'a') lane = Math.max(0, lane - 1);
        if (e.key === 'ArrowRight' || e.key.toLowerCase() === 'd') lane = Math.min(2, lane + 1);
        if (['ArrowUp', ' ', 'w'].includes(e.key) && jump === 0) jump = 40;
      }
      return;
    }
    if (['ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
    keys.add(e.key.toLowerCase());
  });
  window.addEventListener('keyup', e => keys.delete(e.key.toLowerCase()));
  canvas.addEventListener('pointerdown', e => {
    const r = canvas.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * canvas.width;
    if (gameMode === 'runner') {
      if (x < canvas.width * .34) lane = Math.max(0, lane - 1);
      else if (x > canvas.width * .66) lane = Math.min(2, lane + 1);
      else if (jump === 0) jump = 40;
    } else touchX = x;
  });
  canvas.addEventListener('pointermove', e => { if (e.buttons && gameMode === 'dodge') { const r = canvas.getBoundingClientRect(); touchX = (e.clientX - r.left) / r.width * canvas.width; } });
})();