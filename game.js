(() => {
  const siteLoader = document.querySelector('#site-loader');
  const loaderStartedAt = performance.now();
  const dismissLoader = () => setTimeout(() => { siteLoader.classList.add('is-done'); siteLoader.setAttribute('aria-hidden', 'true'); }, Math.max(0, 4000 - (performance.now() - loaderStartedAt)));
  if (document.readyState === 'complete') dismissLoader();
  else window.addEventListener('load', dismissLoader, { once: true });
  const modal = document.querySelector('#game-modal');
  const canvas = document.querySelector('#game-canvas');
  const ctx = canvas.getContext('2d');
  const overlay = document.querySelector('#game-overlay');
  const siteAccess = document.querySelector('#site-access');
  const siteIdForm = document.querySelector('#site-id-form');
  const siteIdInput = document.querySelector('#site-game-id');
  const siteIdError = document.querySelector('#site-id-error');
  const VALID_GAME_IDS = new Set(['arsh-play-01']); // Add issued IDs here.

  const scoreLabel = document.querySelector('#score');
  const scoreCaption = document.querySelector('#score-caption');
  const gameBottomHint = document.querySelector('#game-bottom-hint');
  const player = { x: 360, y: 385, width: 30, height: 28, speed: 6 };
  const keys = new Set();
  let drops = [], score = 0, running = false, frame = 0, raf = 0, touchX = null;
  let gameMode = 'dodge', lane = 1, obstacles = [], runnerFrame = 0, jump = 0, roadOffset = 0;
  let memoryCards = [], memoryMoves = 0, memoryFirst = null, memorySecond = null, memoryLocked = false, memoryReady = false, memoryTimer = 0;

  function openGame(mode = 'dodge') {
    stopGame(); gameMode = mode;
    const runner = gameMode === 'runner', memory = gameMode === 'memory';
    if (memory) { memoryCards = []; memoryReady = false; }
    document.querySelector('#modal-title').textContent = memory ? 'Flip & Find' : runner ? 'Road Run' : 'Neon Dodge';
    document.querySelector('.game-instructions').innerHTML = memory
      ? 'Flip two cards at a time and find all six matching pairs.'
      : runner ? 'Switch lanes with <b>← →</b>, jump with <b>↑ / Space</b> · Tap the canvas to move'
      : 'Move with <b>← →</b> or <b>A / D</b> · On mobile, tap left or right side';
    scoreCaption.textContent = memory ? 'PAIRS' : 'SCORE';
    scoreLabel.textContent = memory ? '0/6' : '0';
    gameBottomHint.textContent = memory ? 'Tap or click two cards to find a match' : runner ? 'Use arrows or A/D; press Space or ↑ to jump' : 'Use the arrow keys to move';
    canvas.setAttribute('aria-label', memory ? 'Flip and Find memory game' : runner ? 'Road Run game area' : 'Neon Dodge game area');
    overlay.querySelector('h3').textContent = memory ? 'Ready to match?' : 'Ready, player?';
    overlay.querySelector('p').textContent = memory ? 'Find all six pairs in as few moves as you can.' : runner ? 'Switch lanes, jump over barriers, and collect stars.' : 'Dodge the falling shapes and see how long you last.';
    overlay.querySelector('#start-game').innerHTML = 'Start game <span>→</span>';
    overlay.classList.remove('hidden');
    modal.classList.add('open'); modal.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden'; drawScene(); document.querySelector('#start-game').focus();
  }
  function closeGame() {
    modal.classList.remove('open', 'game-playing'); modal.setAttribute('aria-hidden', 'true');
    if (document.fullscreenElement === modal) document.exitFullscreen().catch(() => {});
    document.body.style.overflow = ''; stopGame(); keys.clear(); memoryReady = false;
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
  let runnerAudio = null;
  function prepareRunnerAudio() {
    const AudioApi = window.AudioContext || window.webkitAudioContext;
    if (!AudioApi) return null;
    if (!runnerAudio) runnerAudio = new AudioApi();
    if (runnerAudio.state === 'suspended') runnerAudio.resume().catch(() => {});
    return runnerAudio;
  }
  function playRunnerSound(kind) {
    const audio = prepareRunnerAudio(); if (!audio) return;
    const now = audio.currentTime, oscillator = audio.createOscillator(), volume = audio.createGain();
    const isJump = kind === 'jump', duration = isJump ? .2 : .62;
    oscillator.type = isJump ? 'triangle' : 'sawtooth';
    oscillator.frequency.setValueAtTime(isJump ? 360 : 260, now);
    oscillator.frequency.exponentialRampToValueAtTime(isJump ? 760 : 72, now + duration);
    volume.gain.setValueAtTime(.0001, now); volume.gain.exponentialRampToValueAtTime(isJump ? .075 : .11, now + .025);
    volume.gain.exponentialRampToValueAtTime(.0001, now + duration);
    oscillator.connect(volume); volume.connect(audio.destination); oscillator.start(now); oscillator.stop(now + duration + .02);
  }
  function drawRunnerCharacter(x, feetY) {
    const stride = Math.sin(runnerFrame * .32), airborne = jump > 0;
    const legSwing = airborne ? .9 : stride * .72, armSwing = airborne ? -.8 : -stride * .62;
    ctx.save(); ctx.translate(x, feetY);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.fillStyle = '#514b7b'; ctx.beginPath(); ctx.roundRect(-15, -39, 8, 17, 4); ctx.fill();
    ctx.fillStyle = '#d3f36b'; ctx.fillRect(-14, -34, 2, 7);
    ctx.strokeStyle = '#33445f'; ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(-4, -17); ctx.lineTo(-5 - legSwing * 6, -8); ctx.lineTo(-7 - legSwing * 9, -1);
    ctx.moveTo(4, -17); ctx.lineTo(5 + legSwing * 6, -8); ctx.lineTo(7 + legSwing * 9, -1);
    ctx.stroke();
    ctx.fillStyle = '#ff7951';
    ctx.beginPath(); ctx.ellipse(-9 - legSwing * 9, -1, 6, 3, -.16, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(5 + legSwing * 9, -1, 6, 3, -.16, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#f2bd8f'; ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(-8, -36); ctx.lineTo(-12 - armSwing * 5, -28); ctx.lineTo(-9 - armSwing * 9, -22);
    ctx.moveTo(8, -36); ctx.lineTo(12 + armSwing * 5, -28); ctx.lineTo(9 + armSwing * 9, -22);
    ctx.stroke();
    const jacket = ctx.createLinearGradient(-10, -38, 10, -15);
    jacket.addColorStop(0, '#ff946d'); jacket.addColorStop(1, '#f05f4a');
    ctx.fillStyle = jacket; ctx.beginPath(); ctx.roundRect(-10, -40, 20, 25, 7); ctx.fill();
    ctx.fillStyle = '#ffe886'; ctx.fillRect(-1, -35, 2, 16);
    ctx.fillStyle = '#fff2c2'; ctx.beginPath(); ctx.arc(0, -18, 1.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#f2bd8f'; ctx.beginPath(); ctx.arc(0, -49, 9, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#38405c'; ctx.beginPath(); ctx.arc(0, -52, 8.5, Math.PI, Math.PI * 2); ctx.quadraticCurveTo(7, -51, 5, -48); ctx.quadraticCurveTo(1, -51, -5, -48); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#d3f36b'; ctx.beginPath(); ctx.roundRect(-9, -57, 16, 5, 3); ctx.fill();
    ctx.beginPath(); ctx.ellipse(3, -52, 7, 2, -.12, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#30364a'; ctx.beginPath(); ctx.arc(-3, -48, 1, 0, Math.PI * 2); ctx.arc(3, -48, 1, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
  function drawRoadScenery(w) {
    const sun = ctx.createRadialGradient(574, 112, 4, 574, 112, 58);
    sun.addColorStop(0, '#fff8cb'); sun.addColorStop(.72, '#ffe89a'); sun.addColorStop(1, '#ffe89a00');
    ctx.fillStyle = sun; ctx.beginPath(); ctx.arc(574, 112, 58, 0, Math.PI * 2); ctx.fill();
    const cloud = (x, y, scale) => {
      ctx.save(); ctx.translate(x, y); ctx.scale(scale, scale); ctx.fillStyle = 'rgba(255,255,255,.48)';
      ctx.beginPath(); ctx.arc(-18, 4, 12, 0, Math.PI * 2); ctx.arc(-4, -3, 17, 0, Math.PI * 2); ctx.arc(13, 3, 12, 0, Math.PI * 2); ctx.fill(); ctx.restore();
    };
    cloud(110 + (roadOffset * .18) % (w + 120), 76, .8); cloud(338 - (roadOffset * .12) % (w + 100), 128, .58);
    ctx.fillStyle = '#81999a';
    for (let i = 0; i < 8; i++) {
      const bw = 18 + (i * 13 % 17), bh = 22 + (i * 19 % 38), bx = i < 4 ? 12 + i * 24 : 610 + (i - 4) * 25;
      ctx.fillRect(bx, 218 - bh, bw, bh);
      ctx.fillStyle = 'rgba(255,241,180,.48)';
      for (let wy = 226 - bh; wy < 214; wy += 10) for (let wx = bx + 5; wx < bx + bw - 3; wx += 9) ctx.fillRect(wx, wy, 3, 4);
      ctx.fillStyle = '#81999a';
    }
  }
  function drawRoad() {
    const w = canvas.width, h = canvas.height;
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#99d7d7'); sky.addColorStop(.39, '#f2d9a0'); sky.addColorStop(.4, '#82ad7d'); sky.addColorStop(1, '#a8d7c2');
    ctx.fillStyle = sky; ctx.fillRect(0, 0, w, h);
    drawRoadScenery(w);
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
    ctx.fillStyle = 'rgba(24,29,43,.22)'; ctx.beginPath(); ctx.ellipse(x, 371, 16, 5, 0, 0, Math.PI * 2); ctx.fill();
    drawRunnerCharacter(x, py);
  }
function memoryCardRect(index) {
    const column = index % 4, row = Math.floor(index / 4), marginX = 38, top = 34, gapX = 12, gapY = 12;
    const cardWidth = (canvas.width - marginX * 2 - gapX * 3) / 4;
    const cardHeight = (canvas.height - top - 32 - gapY * 2) / 3;
    return { x: marginX + column * (cardWidth + gapX), y: top + row * (cardHeight + gapY), width: cardWidth, height: cardHeight };
  }
  function drawMemory() {
    const gradient = ctx.createLinearGradient(0, 0, 0, canvas.height);
    gradient.addColorStop(0, '#c8c0f5'); gradient.addColorStop(1, '#e3def8');
    ctx.fillStyle = gradient; ctx.fillRect(0, 0, canvas.width, canvas.height);
    for (let i = 0; i < 12; i++) {
      const rect = memoryCardRect(i), card = memoryCards[i], revealed = card && (card.flipped || card.matched);
      ctx.save(); ctx.shadowColor = 'rgba(44,35,91,.18)'; ctx.shadowBlur = 9; ctx.shadowOffsetY = 4;
      ctx.beginPath(); ctx.roundRect(rect.x, rect.y, rect.width, rect.height, 13);
      ctx.fillStyle = card && card.matched ? '#d3f36b' : revealed ? '#fffdf8' : '#40366e'; ctx.fill(); ctx.restore();
      ctx.lineWidth = 2; ctx.strokeStyle = card && card.matched ? '#a5c650' : revealed ? '#fff' : '#6b5aa7';
      ctx.beginPath(); ctx.roundRect(rect.x + 1, rect.y + 1, rect.width - 2, rect.height - 2, 12); ctx.stroke();
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      if (revealed) {
        ctx.fillStyle = card.matched ? '#42531d' : '#51448f'; ctx.font = '700 43px Arial, sans-serif'; ctx.fillText(card.symbol, rect.x + rect.width / 2, rect.y + rect.height / 2 + 1);
      } else {
        ctx.fillStyle = '#e4defe'; ctx.font = '700 43px Arial, sans-serif'; ctx.fillText('?', rect.x + rect.width / 2, rect.y + rect.height / 2);
        ctx.fillStyle = '#9c8ce8'; ctx.beginPath(); ctx.arc(rect.x + rect.width - 17, rect.y + 17, 3, 0, Math.PI * 2); ctx.fill();
      }
    }
  }
  function drawScene() {
    if (gameMode === 'runner') drawRoad(); else if (gameMode === 'memory') drawMemory(); else drawDodge();
    if (running) raf = requestAnimationFrame(tick);
  }
  function startMemoryGame() {
    const symbols = ['✦', '●', '▲', '◆', '☾', '♥'];
    memoryCards = [...symbols, ...symbols].sort(() => Math.random() - .5).map(symbol => ({ symbol, flipped: false, matched: false }));
    memoryMoves = 0; memoryFirst = null; memorySecond = null; memoryLocked = false; memoryReady = true;
    score = 0; scoreLabel.textContent = '0/6'; scoreCaption.textContent = 'PAIRS';
    gameBottomHint.textContent = 'Tap or click two cards to find a match';
    running = false; overlay.classList.add('hidden'); drawScene();
  }
  function handleMemoryTap(event) {
    if (!memoryReady || memoryLocked) return;
    const bounds = canvas.getBoundingClientRect(), scaleX = canvas.width / bounds.width, scaleY = canvas.height / bounds.height;
    const x = (event.clientX - bounds.left) * scaleX, y = (event.clientY - bounds.top) * scaleY;
    const index = Array.from({ length: 12 }, (_, i) => i).find(i => { const r = memoryCardRect(i); return x >= r.x && x <= r.x + r.width && y >= r.y && y <= r.y + r.height; });
    if (index === undefined || memoryCards[index].matched || memoryCards[index].flipped) return;
    memoryCards[index].flipped = true;
    if (memoryFirst === null) { memoryFirst = index; drawScene(); return; }
    memorySecond = index; memoryMoves++; memoryLocked = true; drawScene();
    const first = memoryCards[memoryFirst], second = memoryCards[memorySecond];
    memoryTimer = setTimeout(() => {
      if (first.symbol === second.symbol) {
        first.matched = true; second.matched = true; score++; scoreLabel.textContent = score + '/6';
      } else { first.flipped = false; second.flipped = false; }
      memoryFirst = null; memorySecond = null; memoryLocked = false;
      if (score === 6) finishMemoryGame(); else drawScene();
    }, first.symbol === second.symbol ? 420 : 850);
  }
  function finishMemoryGame() {
    memoryReady = false; running = false; overlay.classList.remove('hidden');
    overlay.querySelector('h3').textContent = 'All matched!';
    overlay.querySelector('p').textContent = 'You found all six pairs in ' + memoryMoves + ' moves.';
    overlay.querySelector('#start-game').innerHTML = 'Play again <span>→</span>';
  }
  function startGame() {
    modal.classList.add('game-playing');
    if (gameMode === 'runner') prepareRunnerAudio();
    if (modal.requestFullscreen && !document.fullscreenElement) modal.requestFullscreen().catch(() => {});
    cancelAnimationFrame(raf); clearTimeout(memoryTimer); score = 0;
    if (gameMode === 'memory') { startMemoryGame(); return; }
    scoreCaption.textContent = 'SCORE'; scoreLabel.textContent = '0'; overlay.classList.add('hidden'); running = true;
    if (gameMode === 'runner') { obstacles = []; lane = 1; runnerFrame = 0; roadOffset = 0; jump = 0; }
    else { drops = []; frame = 0; player.x = canvas.width / 2; }
    tick();
  }
  function stopGame() { running = false; cancelAnimationFrame(raf); clearTimeout(memoryTimer); }
  function endGame() {
    stopGame(); overlay.classList.remove('hidden');
    if (gameMode === 'runner') playRunnerSound('lose');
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
  document.querySelectorAll('.play-game').forEach(b => b.addEventListener('click', () => openGame(b.dataset.game === 'runner' || b.dataset.game === 'memory' ? b.dataset.game : 'dodge')));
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
        if (['ArrowUp', ' ', 'w'].includes(e.key) && jump === 0) { jump = 40; playRunnerSound('jump'); }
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
      else if (jump === 0) { jump = 40; playRunnerSound('jump'); }
    } else if (gameMode === 'memory') handleMemoryTap(e);
    else touchX = x;
  });
  canvas.addEventListener('pointermove', e => { if (e.buttons && gameMode === 'dodge') { const r = canvas.getBoundingClientRect(); touchX = (e.clientX - r.left) / r.width * canvas.width; } });
})();
