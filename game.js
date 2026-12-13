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
  const soundToggle = document.querySelector('#runner-sound-toggle');
  const player = { x: 360, y: 385, width: 30, height: 28, speed: 6 };
  const keys = new Set();
  let drops = [], score = 0, running = false, frame = 0, raf = 0, touchX = null;
  let gameMode = 'dodge', lane = 1, obstacles = [], runnerFrame = 0, jump = 0, roadOffset = 0, runnerLanePosition = 1, runnerParticles = [];
  let memoryCards = [], memoryMoves = 0, memoryFirst = null, memorySecond = null, memoryLocked = false, memoryReady = false, memoryTimer = 0;

  function openGame(mode = 'dodge') {
    stopGame(); gameMode = mode;
    const runner = gameMode === 'runner', memory = gameMode === 'memory';
    modal.classList.toggle('runner-mode', runner);
    if (memory) { memoryCards = []; memoryReady = false; }
    document.querySelector('#modal-title').textContent = memory ? 'Flip & Find' : runner ? 'Road Run' : 'Neon Dodge';
    document.querySelector('.game-instructions').innerHTML = memory
      ? 'Flip two cards at a time and find all six matching pairs.'
      : runner ? 'Dodge colorful cars, jump clear of traffic and collect stars.'
      : 'Move with <b>← →</b> or <b>A / D</b> · On mobile, tap left or right side';
    if (soundToggle) {
      soundToggle.hidden = gameMode !== 'runner';
      soundToggle.textContent = runnerMuted ? '♫ Sound off' : '♫ Sound on';
      soundToggle.setAttribute('aria-pressed', String(runnerMuted));
    }
    scoreCaption.textContent = memory ? 'PAIRS' : 'SCORE';
    scoreLabel.textContent = memory ? '0/6' : '0';
    gameBottomHint.textContent = memory ? 'Tap or click two cards to find a match' : runner ? '← → or A/D: lanes · ↑ or Space: jump' : 'Use the arrow keys to move';
    canvas.setAttribute('aria-label', memory ? 'Flip and Find memory game' : runner ? 'Road Run game area' : 'Neon Dodge game area');
    overlay.querySelector('h3').textContent = memory ? 'Ready to match?' : 'Ready, player?';
    overlay.querySelector('p').textContent = memory ? 'Find all six pairs in as few moves as you can.' : runner ? 'Dodge colorful traffic, jump and collect stars along the sunset boulevard.' : 'Dodge the falling shapes and see how long you last.';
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
  let runnerAudio = null, runnerMaster = null, runnerNoiseBuffer = null, runnerMuted = false, musicTimer = 0, musicStep = 0, lastCarSoundAt = 0;
  function prepareRunnerAudio() {
    const AudioApi = window.AudioContext || window.webkitAudioContext;
    if (!AudioApi) return null;
    if (!runnerAudio) {
      runnerAudio = new AudioApi(); runnerMaster = runnerAudio.createGain();
      runnerMaster.gain.value = runnerMuted ? 0 : .7;
      const compressor = runnerAudio.createDynamicsCompressor();
      compressor.threshold.value = -20; compressor.knee.value = 18; compressor.ratio.value = 3.2;
      compressor.attack.value = .006; compressor.release.value = .18;
      runnerMaster.connect(compressor); compressor.connect(runnerAudio.destination);
      const delay = runnerAudio.createDelay(.5), feedback = runnerAudio.createGain(), wet = runnerAudio.createGain();
      delay.delayTime.value = .19; feedback.gain.value = .16; wet.gain.value = .1;
      runnerMaster.connect(delay); delay.connect(feedback); feedback.connect(delay); delay.connect(wet); wet.connect(compressor);
      runnerNoiseBuffer = runnerAudio.createBuffer(1, Math.floor(runnerAudio.sampleRate * .28), runnerAudio.sampleRate);
      const data = runnerNoiseBuffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
    }
    if (runnerAudio.state === 'suspended') runnerAudio.resume().catch(() => {});
    return runnerAudio;
  }
  function routeRunnerVoice(source, gain, pan = 0) {
    source.connect(gain);
    if (runnerAudio.createStereoPanner) {
      const panner = runnerAudio.createStereoPanner(); panner.pan.value = Math.max(-.75, Math.min(.75, pan));
      gain.connect(panner); panner.connect(runnerMaster);
    } else gain.connect(runnerMaster);
  }
  function playNoise(when, loudness, pan = 0, filterType = 'highpass') {
    if (!runnerNoiseBuffer || runnerMuted) return;
    const source = runnerAudio.createBufferSource(), filter = runnerAudio.createBiquadFilter(), gain = runnerAudio.createGain();
    source.buffer = runnerNoiseBuffer; filter.type = filterType; filter.frequency.value = filterType === 'lowpass' ? 750 : 3800;
    gain.gain.setValueAtTime(loudness, when); gain.gain.exponentialRampToValueAtTime(.0001, when + .11);
    source.connect(filter); routeRunnerVoice(filter, gain, pan); source.start(when); source.stop(when + .14);
  }
  function playRunnerSound(kind, pan = 0) {
    const audio = prepareRunnerAudio(); if (!audio || runnerMuted) return;
    const now = audio.currentTime;
    const sounds = {
      jump: { from: 260, to: 820, length: .28, shape: 'sine', gain: .11 },
      lane: { from: 460, to: 240, length: .16, shape: 'triangle', gain: .045 },
      star: { from: 760, to: 1320, length: .24, shape: 'sine', gain: .095 },
      car: { from: 145, to: 62, length: .62, shape: 'sawtooth', gain: .045 },
      lose: { from: 240, to: 48, length: .7, shape: 'triangle', gain: .14 }
    };
    const sound = sounds[kind]; if (!sound) return;
    const oscillator = audio.createOscillator(), volume = audio.createGain();
    oscillator.type = sound.shape; oscillator.frequency.setValueAtTime(sound.from, now);
    oscillator.frequency.exponentialRampToValueAtTime(sound.to, now + sound.length);
    volume.gain.setValueAtTime(.0001, now); volume.gain.exponentialRampToValueAtTime(sound.gain, now + .025);
    volume.gain.exponentialRampToValueAtTime(.0001, now + sound.length);
    routeRunnerVoice(oscillator, volume, pan); oscillator.start(now); oscillator.stop(now + sound.length + .02);
    if (kind === 'car') {
      const horn = audio.createOscillator(), hornGain = audio.createGain();
      horn.type = 'sine'; horn.frequency.setValueAtTime(510, now + .08); horn.frequency.exponentialRampToValueAtTime(360, now + .3);
      hornGain.gain.setValueAtTime(.0001, now + .08); hornGain.gain.exponentialRampToValueAtTime(.045, now + .11); hornGain.gain.exponentialRampToValueAtTime(.0001, now + .34);
      routeRunnerVoice(horn, hornGain, pan); horn.start(now + .08); horn.stop(now + .36);
    }
    if (kind === 'star') {
      const chime = audio.createOscillator(), chimeGain = audio.createGain();
      chime.type = 'triangle'; chime.frequency.setValueAtTime(1175, now + .065); chimeGain.gain.setValueAtTime(.0001, now + .065);
      chimeGain.gain.exponentialRampToValueAtTime(.055, now + .085); chimeGain.gain.exponentialRampToValueAtTime(.0001, now + .29);
      routeRunnerVoice(chime, chimeGain, pan); chime.start(now + .065); chime.stop(now + .31);
    }
    if (kind === 'lose') playNoise(now, .2, 0, 'lowpass');
    if (kind === 'lane' || kind === 'jump') playNoise(now, kind === 'jump' ? .025 : .012, pan);
  }
  function playMusicNote(frequency, when, length, type, loudness, pan = 0) {
    if (!runnerAudio || !runnerMaster || runnerMuted || !frequency) return;
    const oscillator = runnerAudio.createOscillator(), filter = runnerAudio.createBiquadFilter(), volume = runnerAudio.createGain();
    oscillator.type = type; oscillator.frequency.setValueAtTime(frequency, when);
    filter.type = 'lowpass'; filter.frequency.setValueAtTime(type === 'sine' ? 1500 : 3200, when); filter.frequency.exponentialRampToValueAtTime(type === 'sine' ? 950 : 1900, when + length);
    filter.Q.value = .45; oscillator.connect(filter);
    volume.gain.setValueAtTime(.0001, when); volume.gain.exponentialRampToValueAtTime(loudness, when + Math.min(.07, length * .2)); volume.gain.exponentialRampToValueAtTime(.0001, when + length);
    routeRunnerVoice(filter, volume, pan); oscillator.start(when); oscillator.stop(when + length + .03);
    if (type === 'triangle' && length < .3 && loudness > .025) {
      const sparkle = runnerAudio.createOscillator(), sparkleGain = runnerAudio.createGain();
      sparkle.type = 'sine'; sparkle.frequency.setValueAtTime(frequency * 2, when);
      sparkleGain.gain.setValueAtTime(.0001, when); sparkleGain.gain.exponentialRampToValueAtTime(loudness * .17, when + .04); sparkleGain.gain.exponentialRampToValueAtTime(.0001, when + length * .8);
      routeRunnerVoice(sparkle, sparkleGain, pan); sparkle.start(when); sparkle.stop(when + length);
    }
  }
  function playMusicPercussion(when) {
    if (!runnerAudio || runnerMuted) return;
    const source = runnerAudio.createBufferSource(), filter = runnerAudio.createBiquadFilter(), volume = runnerAudio.createGain();
    source.buffer = runnerNoiseBuffer; filter.type = 'highpass'; filter.frequency.value = 6800;
    volume.gain.setValueAtTime(.0001, when); volume.gain.exponentialRampToValueAtTime(.012, when + .004); volume.gain.exponentialRampToValueAtTime(.0001, when + .065);
    source.connect(filter); routeRunnerVoice(filter, volume); source.start(when); source.stop(when + .08);
  }
  function startRunnerMusic() {
    if (!prepareRunnerAudio()) return;
    clearInterval(musicTimer); musicStep = 0;
    const melody = [587, 0, 740, 880, 0, 740, 659, 587, 0, 659, 740, 0, 880, 0, 988, 880, 659, 0, 880, 988, 0, 880, 740, 659, 0, 740, 880, 0, 988, 0, 880, 740, 587, 0, 740, 988, 0, 880, 740, 587, 0, 659, 740, 0, 880, 740, 659, 0, 784, 0, 988, 1175, 0, 988, 880, 784, 0, 880, 988, 0, 1175, 0, 988, 880];
    const chords = [[146.8, 220, 370], [110, 164.8, 277.2], [123.5, 185, 293.7], [98, 146.8, 246.9]];
    const bass = [73.4, 55, 61.7, 49];
    musicTimer = setInterval(() => {
      if (!runnerAudio) return;
      const step = musicStep++ % melody.length, when = runnerAudio.currentTime + .04, bar = Math.floor(step / 16);
      if (melody[step]) playMusicNote(melody[step], when, .23, 'triangle', .043);
      if (step % 16 === 0) {
        playMusicNote(bass[bar], when, .72, 'sine', .09);
        chords[bar].forEach((note, index) => playMusicNote(note, when + index * .018, 1.2, 'sine', .026, (index - 1) * .48));
      }
      if (step % 4 === 0) playMusicNote(52, when, .13, 'sine', .045);
      if (step % 8 === 4) playMusicPercussion(when);
    }, 150);
  }
  function stopRunnerMusic() { clearInterval(musicTimer); musicTimer = 0; }
  function drawRunnerCharacter(x, feetY) {
    const stride = Math.sin(runnerFrame * .32), airborne = jump > 0;
    const legSwing = airborne ? .9 : stride * .72, armSwing = airborne ? -.85 : -stride * .68;
    const bob = airborne ? 0 : Math.abs(stride) * 1.6;
    ctx.save(); ctx.translate(x, feetY + bob); ctx.scale(1.24, 1.24);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';

    // Bright pack and athletic shoes give the runner a clear silhouette.
    ctx.fillStyle = '#ef744f'; ctx.beginPath(); ctx.roundRect(-15, -41, 9, 20, 4); ctx.fill();
    ctx.fillStyle = '#ffe680'; ctx.fillRect(-14, -36, 2, 9);
    ctx.strokeStyle = '#30425f'; ctx.lineWidth = 6.5;
    ctx.beginPath();
    ctx.moveTo(-4, -18); ctx.lineTo(-5 - legSwing * 6, -9); ctx.lineTo(-7 - legSwing * 9, -3);
    ctx.moveTo(4, -18); ctx.lineTo(5 + legSwing * 6, -9); ctx.lineTo(7 + legSwing * 9, -3); ctx.stroke();
    ctx.fillStyle = '#f4f1df';
    ctx.beginPath(); ctx.ellipse(-8 - legSwing * 9, -2, 7, 3.7, -.14, 0, Math.PI * 2); ctx.ellipse(6 + legSwing * 9, -2, 7, 3.7, -.14, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ff7951';
    ctx.beginPath(); ctx.ellipse(-8 - legSwing * 9, -4, 6.2, 3.4, -.14, 0, Math.PI * 2); ctx.ellipse(6 + legSwing * 9, -4, 6.2, 3.4, -.14, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#d3f36b'; ctx.fillRect(-12 - legSwing * 9, -5, 4, 1.5); ctx.fillRect(2 + legSwing * 9, -5, 4, 1.5);

    const sleeve = ctx.createLinearGradient(-12, -38, 12, -20); sleeve.addColorStop(0, '#55cbb8'); sleeve.addColorStop(1, '#247d88');
    const arm = (side, swing) => {
      const shoulder = side * 8, elbow = side * 12 + swing * 4, wrist = side * 9 + swing * 8;
      ctx.strokeStyle = sleeve; ctx.lineWidth = 8; ctx.beginPath(); ctx.moveTo(shoulder, -37); ctx.lineTo(elbow, -29); ctx.stroke();
      ctx.strokeStyle = '#efbd91'; ctx.lineWidth = 4.5; ctx.beginPath(); ctx.moveTo(elbow, -29); ctx.lineTo(wrist, -22); ctx.stroke();
      ctx.fillStyle = '#efbd91'; ctx.beginPath(); ctx.arc(wrist, -21, 3.2, 0, Math.PI * 2); ctx.fill();
    };
    arm(-1, armSwing); arm(1, -armSwing);

    const hoodie = ctx.createLinearGradient(-12, -42, 11, -14); hoodie.addColorStop(0, '#7be0ca'); hoodie.addColorStop(.56, '#35b7a8'); hoodie.addColorStop(1, '#217784');
    ctx.fillStyle = hoodie; ctx.beginPath(); ctx.roundRect(-11, -42, 22, 28, 8); ctx.fill();
    ctx.fillStyle = '#303858'; ctx.beginPath(); ctx.roundRect(-8, -21, 16, 8, 3); ctx.fill();
    ctx.fillStyle = '#d3f36b'; ctx.beginPath(); ctx.moveTo(-7, -35); ctx.lineTo(7, -35); ctx.lineTo(5, -22); ctx.lineTo(0, -19); ctx.lineTo(-5, -22); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#fff4c8'; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.moveTo(0, -34); ctx.lineTo(0, -23); ctx.stroke();
    ctx.fillStyle = '#fff4c8'; ctx.beginPath(); ctx.arc(-3, -27, 1, 0, Math.PI * 2); ctx.arc(3, -27, 1, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ff7951'; ctx.beginPath(); ctx.arc(0, -37, 3, 0, Math.PI * 2); ctx.fill();

    // Face, curls and a lime cap make this an original, recognizable character.
    ctx.fillStyle = '#efbd91'; ctx.beginPath(); ctx.arc(-9, -48, 2, 0, Math.PI * 2); ctx.arc(9, -48, 2, 0, Math.PI * 2); ctx.arc(0, -49, 9, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#303858'; ctx.beginPath(); ctx.arc(0, -52, 8.7, Math.PI, Math.PI * 2); ctx.quadraticCurveTo(8, -50, 6, -47); ctx.quadraticCurveTo(3, -51, 0, -48); ctx.quadraticCurveTo(-4, -51, -7, -47); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#d3f36b'; ctx.beginPath(); ctx.roundRect(-9, -58, 16, 5, 3); ctx.fill(); ctx.beginPath(); ctx.ellipse(3, -53, 7, 2.2, -.12, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#27344a'; ctx.beginPath(); ctx.arc(-3, -48, 1, 0, Math.PI * 2); ctx.arc(3, -48, 1, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#a45046'; ctx.lineWidth = 1.1; ctx.beginPath(); ctx.arc(0, -45, 2.2, .2, Math.PI - .2); ctx.stroke();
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
    cloud(110 + (runnerFrame * .08) % (w + 150), 76, .8); cloud(338 - (runnerFrame * .045) % (w + 150), 128, .58);
    ctx.fillStyle = '#81999a';
    for (let i = 0; i < 8; i++) {
      const bw = 18 + (i * 13 % 17), bh = 22 + (i * 19 % 38), bx = i < 4 ? 12 + i * 24 : 610 + (i - 4) * 25;
      ctx.fillRect(bx, 218 - bh, bw, bh);
      ctx.fillStyle = 'rgba(255,241,180,.48)';
      for (let wy = 226 - bh; wy < 214; wy += 10) for (let wx = bx + 5; wx < bx + bw - 3; wx += 9) ctx.fillRect(wx, wy, 3, 4);
      ctx.fillStyle = '#81999a';
    }
  }
  function drawTrafficCar(x, y, size, color) {
    const width = size * 1.52, height = size * 1.72;
    ctx.save(); ctx.translate(x, y);
    ctx.fillStyle = 'rgba(24,28,40,.3)'; ctx.beginPath(); ctx.ellipse(1, height * .44, width * .64, height * .13, 0, 0, Math.PI * 2); ctx.fill();
    // Deep wheels and the offset lower shell create a raised 3D silhouette.
    ctx.fillStyle = '#202637';
    for (const side of [-1, 1]) {
      ctx.beginPath(); ctx.roundRect(side * width * .38 - width * .09, -height * .2, width * .18, height * .32, size * .09); ctx.roundRect(side * width * .38 - width * .09, height * .16, width * .18, height * .29, size * .09); ctx.fill();
      ctx.fillStyle = '#8492a0'; ctx.beginPath(); ctx.ellipse(side * width * .38, -height * .07, width * .045, height * .075, 0, 0, Math.PI * 2); ctx.ellipse(side * width * .38, height * .29, width * .045, height * .065, 0, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = '#202637';
    }
    ctx.fillStyle = '#263145'; ctx.beginPath(); ctx.moveTo(-width * .3, -height * .49); ctx.lineTo(width * .3, -height * .49); ctx.lineTo(width * .49, -height * .16); ctx.lineTo(width * .44, height * .39); ctx.quadraticCurveTo(0, height * .54, -width * .44, height * .39); ctx.lineTo(-width * .49, -height * .16); ctx.closePath(); ctx.fill();
    const paint = ctx.createLinearGradient(-width * .45, -height * .3, width * .4, height * .35);
    paint.addColorStop(0, '#fff8e7'); paint.addColorStop(.14, color); paint.addColorStop(.58, color); paint.addColorStop(1, '#273145');
    ctx.fillStyle = paint; ctx.beginPath(); ctx.moveTo(-width * .31, -height * .48); ctx.quadraticCurveTo(0, -height * .54, width * .31, -height * .48); ctx.lineTo(width * .47, -height * .13); ctx.lineTo(width * .42, height * .34); ctx.quadraticCurveTo(0, height * .49, -width * .42, height * .34); ctx.lineTo(-width * .47, -height * .13); ctx.closePath(); ctx.fill();
    // Sloped glass, roof, and side windows catch the sunset light.
    const glass = ctx.createLinearGradient(0, -height * .36, 0, height * .04); glass.addColorStop(0, '#e4fbf6'); glass.addColorStop(.48, '#82b9c0'); glass.addColorStop(1, '#395d74');
    ctx.fillStyle = glass; ctx.beginPath(); ctx.moveTo(-width * .27, -height * .35); ctx.quadraticCurveTo(0, -height * .42, width * .27, -height * .35); ctx.lineTo(width * .36, -height * .06); ctx.quadraticCurveTo(0, height * .01, -width * .36, -height * .06); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.66)'; ctx.lineWidth = Math.max(1, size * .035); ctx.beginPath(); ctx.moveTo(0, -height * .39); ctx.lineTo(0, -height * .02); ctx.moveTo(-width * .3, -height * .28); ctx.lineTo(-width * .43, -height * .1); ctx.moveTo(width * .3, -height * .28); ctx.lineTo(width * .43, -height * .1); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,.17)'; ctx.beginPath(); ctx.moveTo(-width * .4, -height * .1); ctx.lineTo(-width * .31, -height * .43); ctx.lineTo(-width * .24, -height * .4); ctx.lineTo(-width * .31, -height * .08); ctx.closePath(); ctx.fill();
    const hood = ctx.createLinearGradient(0, 0, 0, height * .34); hood.addColorStop(0, color); hood.addColorStop(1, '#b84d45');
    ctx.fillStyle = hood; ctx.beginPath(); ctx.moveTo(-width * .37, height * .03); ctx.quadraticCurveTo(0, -height * .02, width * .37, height * .03); ctx.lineTo(width * .4, height * .29); ctx.quadraticCurveTo(0, height * .39, -width * .4, height * .29); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.24)'; ctx.lineWidth = Math.max(1, size * .025); ctx.beginPath(); ctx.moveTo(-width * .29, height * .1); ctx.quadraticCurveTo(0, height * .17, width * .29, height * .1); ctx.stroke();
    ctx.fillStyle = '#fff2bd'; ctx.shadowColor = '#fff2bd'; ctx.shadowBlur = size * .22;
    ctx.beginPath(); ctx.roundRect(-width * .39, height * .27, width * .2, height * .09, size * .04); ctx.roundRect(width * .19, height * .27, width * .2, height * .09, size * .04); ctx.fill(); ctx.shadowBlur = 0;
    ctx.fillStyle = '#364052'; ctx.beginPath(); ctx.roundRect(-width * .22, height * .33, width * .44, height * .08, size * .035); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.62)'; ctx.lineWidth = Math.max(1, size * .03); ctx.beginPath(); ctx.moveTo(-width * .34, height * .44); ctx.quadraticCurveTo(0, height * .51, width * .34, height * .44); ctx.stroke();
    // Sculpted flank, wheel arch shadows, and grille depth give the traffic a stronger 3D read.
    ctx.fillStyle='rgba(27,43,58,.68)';ctx.beginPath();ctx.moveTo(width*.31,-height*.48);ctx.lineTo(width*.47,-height*.13);ctx.lineTo(width*.42,height*.34);ctx.lineTo(width*.29,height*.39);ctx.lineTo(width*.32,-height*.06);ctx.closePath();ctx.fill();
    ctx.strokeStyle='rgba(255,255,255,.58)';ctx.lineWidth=Math.max(1,size*.025);ctx.beginPath();ctx.moveTo(width*.39,-height*.18);ctx.lineTo(width*.39,height*.13);ctx.moveTo(-width*.41,-height*.18);ctx.lineTo(-width*.41,height*.13);ctx.stroke();
    ctx.fillStyle='rgba(17,25,37,.86)';ctx.beginPath();ctx.roundRect(-width*.47,-height*.16,width*.13,height*.24,size*.04);ctx.roundRect(width*.34,-height*.16,width*.13,height*.24,size*.04);ctx.fill();
    ctx.fillStyle='#bac8cb';ctx.beginPath();ctx.ellipse(-width*.38,-height*.04,width*.028,height*.045,0,0,Math.PI*2);ctx.ellipse(width*.38,-height*.04,width*.028,height*.045,0,0,Math.PI*2);ctx.fill();
    ctx.fillStyle='#263447';ctx.beginPath();ctx.roundRect(-width*.22,height*.33,width*.44,height*.085,size*.025);ctx.fill();
    ctx.strokeStyle='rgba(224,239,240,.72)';ctx.lineWidth=Math.max(1,size*.012);for(let i=-2;i<=2;i++){ctx.beginPath();ctx.moveTo(i*width*.066,height*.34);ctx.lineTo(i*width*.066,height*.405);ctx.stroke();}
    ctx.fillStyle='#d4f078';ctx.beginPath();ctx.arc(0,height*.37,size*.025,0,Math.PI*2);ctx.fill();
    ctx.strokeStyle='rgba(255,255,255,.78)';ctx.lineWidth=Math.max(1,size*.025);ctx.beginPath();ctx.moveTo(-width*.34,height*.44);ctx.quadraticCurveTo(0,height*.51,width*.34,height*.44);ctx.stroke();    ctx.restore();
  }
  function burstRunnerStars(x, y) {
    for (let i = 0; i < 12; i++) {
      const angle = Math.PI * 2 * i / 12, speed = 1 + Math.random() * 2.2;
      runnerParticles.push({ x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - .7, life: 0, color: i % 3 === 0 ? '#fff5bf' : i % 2 ? '#d3f36b' : '#ffb96b' });
    }
  }
  function drawRunnerParticles() {
    ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = 'bold 13px sans-serif';
    runnerParticles.forEach(p => { ctx.globalAlpha = Math.max(0, 1 - p.life / 28); ctx.fillStyle = p.color; ctx.fillText('✦', p.x, p.y); });
    ctx.restore();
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
    ctx.strokeStyle = '#e98b69'; ctx.lineWidth = 10;
    ctx.beginPath(); ctx.moveTo(235, 112); ctx.lineTo(75, h); ctx.moveTo(485, 112); ctx.lineTo(645, h); ctx.stroke();
    ctx.strokeStyle = '#fff0b8'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(235, 112); ctx.lineTo(75, h); ctx.moveTo(485, 112); ctx.lineTo(645, h); ctx.stroke();
    for (let y = 118; y < h; y += 42) {
      const yy = 118 + ((y - 118 + roadOffset) % 322);
      const p = (yy - 112) / (h - 112), left = 235 - 158 * p, right = 485 + 158 * p;
      const dash = 4 + p * 15;
      for (const divider of [1, 2]) { const x = left + (right - left) * divider / 3; ctx.strokeStyle = '#f8f2df'; ctx.lineWidth = 2 + p * 2; ctx.beginPath(); ctx.moveTo(x, yy); ctx.lineTo(x, yy + dash); ctx.stroke(); }
    }
    obstacles.forEach(o => {
      const p = Math.max(.25, Math.min(1.3, .45 + o.y / 420));
      const x = laneX(o.lane, o.y), size = o.type === 'car' ? 12 + p * 34 : 15 + p * 20;
      if (o.type === 'star') {
        ctx.save(); ctx.translate(x, o.y); ctx.rotate(runnerFrame * .04); ctx.shadowColor = '#ffe77a'; ctx.shadowBlur = 12; ctx.fillStyle = '#ffe77a'; ctx.font = 'bold ' + Math.round(size) + 'px sans-serif'; ctx.textAlign = 'center'; ctx.fillText('✦', 0, 0); ctx.restore();
      } else drawTrafficCar(x, o.y, size, o.color);
    });
    const x = laneX(runnerLanePosition, 365), lift = jump > 0 ? Math.sin((40 - jump) / 40 * Math.PI) * 48 : 0, py = 365 - lift;
    drawRunnerParticles();
    ctx.fillStyle = 'rgba(24,29,43,.22)'; ctx.beginPath(); ctx.ellipse(x, 371, 16 + lift * .08, Math.max(2, 5 - lift * .04), 0, 0, Math.PI * 2); ctx.fill();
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
    if (gameMode === 'runner') { obstacles = []; lane = 1; runnerLanePosition = 1; runnerParticles = []; runnerFrame = 0; roadOffset = 0; jump = 0; startRunnerMusic(); }
    else { drops = []; frame = 0; player.x = canvas.width / 2; }
    tick();
  }
  function stopGame() { running = false; cancelAnimationFrame(raf); clearTimeout(memoryTimer); stopRunnerMusic(); }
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
    runnerLanePosition += (lane - runnerLanePosition) * .24;
    if (Math.abs(lane - runnerLanePosition) < .025) runnerLanePosition = lane;
    runnerParticles.forEach(p => { p.x += p.vx; p.y += p.vy; p.vy += .045; p.life++; });
    runnerParticles = runnerParticles.filter(p => p.life < 28);
    if (jump > 0) jump--;
    if (runnerFrame % Math.max(22, 52 - Math.floor(score / 10)) === 0) {
      const laneChoice = Math.floor(Math.random() * 3), roll = Math.random();
      const colors = ['#ff7951', '#47aaa0', '#7c79dc', '#f1b746'];
      obstacles.push({ lane: laneChoice, y: 116, type: roll < .24 ? 'star' : 'car', color: colors[Math.floor(Math.random() * colors.length)], soundPlayed: false });
    }
    const speed = 3.4 + Math.min(4, score * .008);
    obstacles.forEach(o => { o.y += speed; });
    const approachingCar = obstacles.find(o => o.type === 'car' && Math.abs(o.lane - runnerLanePosition) < .55 && o.y >= 280 && !o.soundPlayed);
    if (approachingCar) { approachingCar.soundPlayed = true; if (Date.now() - lastCarSoundAt > 900) { playRunnerSound('car', (runnerLanePosition - 1) * .55); lastCarSoundAt = Date.now(); } }
    const collision = obstacles.find(o => Math.abs(o.lane - runnerLanePosition) < .36 && o.y > 340 && o.y < 380);
    if (collision) {
      if (collision.type === 'star') { score += 10; burstRunnerStars(laneX(collision.lane, collision.y), collision.y); playRunnerSound('star', (runnerLanePosition - 1) * .4); obstacles = obstacles.filter(o => o !== collision); }
      else if (collision.type === 'car' && jump > 0) obstacles = obstacles.filter(o => o !== collision);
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
  if (soundToggle) soundToggle.addEventListener('click', () => {
    runnerMuted = !runnerMuted;
    if (runnerAudio && runnerMaster) runnerMaster.gain.setTargetAtTime(runnerMuted ? 0 : .7, runnerAudio.currentTime, .04);
    soundToggle.textContent = runnerMuted ? '♫ Sound off' : '♫ Sound on';
    soundToggle.setAttribute('aria-pressed', String(runnerMuted));
    soundToggle.setAttribute('aria-label', runnerMuted ? 'Turn game music and effects on' : 'Mute game music and effects');
  });
  document.querySelector('#start-game').addEventListener('click', startGame);
  document.querySelector('#restart-game').addEventListener('click', startGame);
  modal.addEventListener('click', e => { if (e.target === modal) closeGame(); });
  window.addEventListener('keydown', e => {
    if (!modal.classList.contains('open')) return;
    if (e.key === 'Escape') { closeGame(); return; }
    if (gameMode === 'runner') {
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', ' ', 'a', 'd', 'w'].includes(e.key)) e.preventDefault();
      if (!e.repeat && running) {
        if (e.key === 'ArrowLeft' || e.key.toLowerCase() === 'a') { const before = lane; lane = Math.max(0, lane - 1); if (lane !== before) playRunnerSound('lane', -.35); }
        if (e.key === 'ArrowRight' || e.key.toLowerCase() === 'd') { const before = lane; lane = Math.min(2, lane + 1); if (lane !== before) playRunnerSound('lane', .35); }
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
      if (x < canvas.width * .34) { const before = lane; lane = Math.max(0, lane - 1); if (lane !== before) playRunnerSound('lane', -.35); }
      else if (x > canvas.width * .66) { const before = lane; lane = Math.min(2, lane + 1); if (lane !== before) playRunnerSound('lane', .35); }
      else if (jump === 0) { jump = 40; playRunnerSound('jump'); }
    } else if (gameMode === 'memory') handleMemoryTap(e);
    else touchX = x;
  });
  canvas.addEventListener('pointermove', e => { if (e.buttons && gameMode === 'dodge') { const r = canvas.getBoundingClientRect(); touchX = (e.clientX - r.left) / r.width * canvas.width; } });
})();
