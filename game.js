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
  let gameMode = 'dodge', lane = 1, obstacles = [], runnerFrame = 0, jump = 0, slide = 0, roadOffset = 0, runnerLanePosition = 1, runnerParticles = [], runnerPointerStart = null;
  let memoryCards = [], memoryMoves = 0, memoryFirst = null, memorySecond = null, memoryLocked = false, memoryReady = false, memoryTimer = 0;

  function openGame(mode = 'dodge') {
    stopGame(); gameMode = mode;
    const runner = gameMode === 'runner', memory = gameMode === 'memory';
    modal.classList.toggle('runner-mode', runner);
    if (memory) { memoryCards = []; memoryReady = false; }
    document.querySelector('#modal-title').textContent = memory ? 'Flip & Find' : runner ? 'Road Run' : 'Neon Dodge';
    document.querySelector('.game-instructions').innerHTML = memory
      ? 'Flip two cards at a time and find all six matching pairs.'
      : runner ? 'Avoid the cars, jump over red barriers, and collect stars.'
      : 'Move with <b>← →</b> or <b>A / D</b> · On mobile, tap left or right side';
    if (soundToggle) {
      soundToggle.hidden = gameMode !== 'runner';
      soundToggle.textContent = runnerMuted ? '♫ Music off' : '♫ Music on';
      soundToggle.setAttribute('aria-pressed', String(runnerMuted));
    }
    scoreCaption.textContent = memory ? 'PAIRS' : 'SCORE';
    scoreLabel.textContent = memory ? '0/6' : '0';
    gameBottomHint.textContent = memory ? 'Tap or click two cards to find a match' : runner ? '← → lanes · ↑ jump red barriers · ↓/S slide under metro gates (mobile: tap sides, swipe down to slide)' : 'Use the arrow keys to move';
    canvas.setAttribute('aria-label', memory ? 'Flip and Find memory game' : runner ? 'Road Run game area' : 'Neon Dodge game area');
    overlay.querySelector('h3').textContent = memory ? 'Ready to match?' : 'Ready, player?';
    overlay.querySelector('p').textContent = memory ? 'Find all six pairs in as few moves as you can.' : runner ? 'Dodge cars, jump red barriers, slide under metro gates, and collect stars.' : 'Dodge the falling shapes and see how long you last.';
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
  let runnerAudio = null, runnerMaster = null, runnerNoiseBuffer = null, runnerMuted = false, musicTimer = 0, musicStep = 0;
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
  function playMusicKick(when) {
    if(!runnerAudio||runnerMuted)return;
    const oscillator=runnerAudio.createOscillator(),volume=runnerAudio.createGain();oscillator.type='sine';oscillator.frequency.setValueAtTime(118,when);oscillator.frequency.exponentialRampToValueAtTime(42,when+.16);volume.gain.setValueAtTime(.0001,when);volume.gain.exponentialRampToValueAtTime(.11,when+.008);volume.gain.exponentialRampToValueAtTime(.0001,when+.19);routeRunnerVoice(oscillator,volume);oscillator.start(when);oscillator.stop(when+.2);
  }
  function startRunnerMusic() {
    if(!prepareRunnerAudio())return;clearInterval(musicTimer);musicStep=0;
    const melody=[659,0,784,0,880,784,659,587,659,0,784,880,988,0,880,784,587,0,659,0,784,659,587,523,587,0,659,784,880,0,784,659,784,0,880,0,988,880,784,659,784,0,880,988,1047,0,988,880,659,0,784,0,880,784,659,587,659,0,784,880,988,0,880,784];
    const chords=[[146.8,220,293.7,440],[110,164.8,220,329.6],[130.8,196,261.6,392],[123.5,185,246.9,370]];
    const bass=[73.4,55,65.4,61.7];
    musicTimer=setInterval(()=>{
      if(!runnerAudio)return;const step=musicStep++%melody.length,when=runnerAudio.currentTime+.035,bar=Math.floor(step/16)%4;
      if(melody[step]){playMusicNote(melody[step],when,.2,'triangle',.052,Math.sin(step*.48)*.22);if(step%4===2)playMusicNote(melody[step]*2,when,.11,'sine',.012,-Math.sin(step*.48)*.3);}
      if(step%16===0){playMusicKick(when);playMusicNote(bass[bar],when,.82,'sine',.074);chords[bar].forEach((note,index)=>playMusicNote(note,when+index*.025,1.7,'sine',index===0?.021:.014,(index-1.5)*.34));}
      else if(step%8===0)playMusicKick(when);
      if(step%4===2)playMusicPercussion(when);
      if(step%8===4)playMusicNote(196,when,.09,'triangle',.019,.12);
    },125);
  }  function stopRunnerMusic() { clearInterval(musicTimer); musicTimer = 0; }
  function drawRunnerCharacter(x, feetY) {
    const phase=Math.sin(runnerFrame*.32),airborne=jump>0,sliding=slide>0,stride=airborne?.9:phase*.8,bob=airborne?0:Math.abs(phase)*1.2;
    ctx.save();ctx.translate(x,feetY+bob);ctx.scale(1.32,sliding?.66:1.32);ctx.lineCap='round';ctx.lineJoin='round';
    // Symmetric front view: paired limbs and no backpack silhouette to imply a turned back.
    ctx.strokeStyle='#293750';ctx.lineWidth=7;ctx.beginPath();ctx.moveTo(-5,-18);ctx.lineTo(-7-stride*7,-10);ctx.lineTo(-8-stride*11,-3);ctx.moveTo(5,-18);ctx.lineTo(7+stride*7,-10);ctx.lineTo(8+stride*11,-3);ctx.stroke();
    ctx.fillStyle='#f4f2e8';ctx.beginPath();ctx.ellipse(-8-stride*11,-2,7,3.5,-.12,0,Math.PI*2);ctx.ellipse(8+stride*11,-2,7,3.5,-.12,0,Math.PI*2);ctx.fill();ctx.fillStyle='#ff7959';ctx.beginPath();ctx.ellipse(-8-stride*11,-3,5.3,2.4,-.12,0,Math.PI*2);ctx.ellipse(8+stride*11,-3,5.3,2.4,-.12,0,Math.PI*2);ctx.fill();
    ctx.strokeStyle='#34b7a8';ctx.lineWidth=7;ctx.beginPath();ctx.moveTo(-8,-37);ctx.lineTo(-13-stride*5,-30);ctx.lineTo(-9-stride*8,-23);ctx.moveTo(8,-37);ctx.lineTo(13+stride*5,-30);ctx.lineTo(9+stride*8,-23);ctx.stroke();ctx.strokeStyle='#efbd91';ctx.lineWidth=4;ctx.beginPath();ctx.moveTo(-9-stride*8,-23);ctx.lineTo(-11-stride*9,-21);ctx.moveTo(9+stride*8,-23);ctx.lineTo(11+stride*9,-21);ctx.stroke();
    const jacket=ctx.createLinearGradient(-12,-42,12,-14);jacket.addColorStop(0,'#83e7d1');jacket.addColorStop(.55,'#35b7a8');jacket.addColorStop(1,'#1e7784');ctx.fillStyle=jacket;ctx.beginPath();ctx.roundRect(-11,-41,22,27,8);ctx.fill();ctx.strokeStyle='rgba(236,255,241,.85)';ctx.lineWidth=1.5;ctx.beginPath();ctx.moveTo(0,-37);ctx.lineTo(0,-17);ctx.stroke();ctx.fillStyle='#d3f36b';ctx.beginPath();ctx.moveTo(-6,-33);ctx.lineTo(0,-37);ctx.lineTo(6,-33);ctx.lineTo(3,-27);ctx.lineTo(-3,-27);ctx.closePath();ctx.fill();
    // Use the same friendly front-facing face as the Road Run thumbnail.
    ctx.fillStyle='#efbd91';ctx.beginPath();ctx.roundRect(-4,-47,8,8,3);ctx.fill();
    ctx.fillStyle='#efbd91';ctx.beginPath();ctx.ellipse(0,-53,11.5,13,0,0,Math.PI*2);ctx.fill();ctx.beginPath();ctx.arc(-11,-52,2.2,0,Math.PI*2);ctx.arc(11,-52,2.2,0,Math.PI*2);ctx.fill();
    ctx.fillStyle='#28334f';ctx.beginPath();ctx.moveTo(-11,-57);ctx.quadraticCurveTo(-10,-68,0,-68);ctx.quadraticCurveTo(11,-68,11,-57);ctx.lineTo(7,-59);ctx.lineTo(4,-57);ctx.lineTo(0,-60);ctx.lineTo(-4,-57);ctx.closePath();ctx.fill();
    ctx.fillStyle='#d3f36b';ctx.beginPath();ctx.moveTo(-10,-63);ctx.quadraticCurveTo(-9,-73,0,-73);ctx.quadraticCurveTo(9,-73,10,-63);ctx.closePath();ctx.fill();ctx.beginPath();ctx.roundRect(-12,-64,24,3.5,2);ctx.fill();
    ctx.strokeStyle='#28334f';ctx.lineWidth=1.4;ctx.beginPath();ctx.moveTo(-7,-57);ctx.quadraticCurveTo(-4,-59,-1,-57);ctx.moveTo(1,-57);ctx.quadraticCurveTo(4,-59,7,-57);ctx.stroke();
    ctx.fillStyle='#fff8ea';ctx.beginPath();ctx.ellipse(-4,-53,2.8,3.5,0,0,Math.PI*2);ctx.ellipse(4,-53,2.8,3.5,0,0,Math.PI*2);ctx.fill();ctx.fillStyle='#26344d';ctx.beginPath();ctx.arc(-4,-52.8,1.6,0,Math.PI*2);ctx.arc(4,-52.8,1.6,0,Math.PI*2);ctx.fill();ctx.fillStyle='#fff';ctx.beginPath();ctx.arc(-4.5,-53.5,.6,0,Math.PI*2);ctx.arc(3.5,-53.5,.6,0,Math.PI*2);ctx.fill();
    ctx.fillStyle='rgba(239,126,111,.45)';ctx.beginPath();ctx.ellipse(-8,-47,2,1.2,0,0,Math.PI*2);ctx.ellipse(8,-47,2,1.2,0,0,Math.PI*2);ctx.fill();ctx.strokeStyle='#a65c50';ctx.lineWidth=1.1;ctx.beginPath();ctx.moveTo(0,-51);ctx.lineTo(-.7,-48.5);ctx.lineTo(1,-48);ctx.moveTo(-3,-44.5);ctx.quadraticCurveTo(0,-42,3,-44.5);ctx.stroke();    ctx.restore();
  }  function drawRoadScenery(w) {
    const sun=ctx.createRadialGradient(570,103,4,570,103,86);sun.addColorStop(0,'#fff7ce');sun.addColorStop(.38,'#ffc982');sun.addColorStop(1,'rgba(255,151,114,0)');ctx.fillStyle=sun;ctx.beginPath();ctx.arc(570,103,86,0,Math.PI*2);ctx.fill();
    const cloud=(x,y,scale)=>{ctx.save();ctx.translate(x,y);ctx.scale(scale,scale);ctx.fillStyle='rgba(248,249,255,.32)';ctx.beginPath();ctx.arc(-18,4,12,0,Math.PI*2);ctx.arc(-4,-3,17,0,Math.PI*2);ctx.arc(13,3,12,0,Math.PI*2);ctx.fill();ctx.restore();};
    cloud(90+(runnerFrame*.07)%(w+100),54,.72);cloud(410-(runnerFrame*.04)%(w+140),94,.52);
    // Layered skyline with small lit windows creates a deep evening city corridor.
    for(let side=0;side<2;side++){
      const base=side===0?0:720;
      for(let i=0;i<8;i++){
        const bw=20+(i*11%19),bh=38+(i*23%66),x=side===0?i*25:base-(i+1)*25;
        const wall=ctx.createLinearGradient(x,0,x+bw,0);wall.addColorStop(0,side===0?'#23364c':'#28334b');wall.addColorStop(.55,'#405267');wall.addColorStop(1,'#1e3047');ctx.fillStyle=wall;ctx.fillRect(x,184-bh,bw,bh+54);
        ctx.fillStyle='rgba(111,207,211,.45)';ctx.fillRect(x+2,184-bh,bw-4,2);
        for(let row=0;row<Math.floor(bh/12);row++)for(let col=0;col<2;col++){
          const lit=(row*5+col*3+i+Math.floor(runnerFrame/80))%6!==0;ctx.fillStyle=lit?(row%3===0?'rgba(255,197,119,.78)':'rgba(133,218,221,.6)'):'rgba(20,32,50,.7)';ctx.fillRect(x+5+col*8,190-bh+row*10,3,5);
        }
      }
    }
    // A distant metro train and elevated line silhouette establish the city-run setting.
    ctx.fillStyle='#17283d';ctx.fillRect(0,82,w,7);ctx.fillStyle='#91d4d2';ctx.fillRect(0,89,w,2);for(let x=20;x<w;x+=58){ctx.fillStyle='#263a50';ctx.fillRect(x,89,4,20);}
    ctx.fillStyle='#273b53';ctx.beginPath();ctx.roundRect(292,47,164,34,7);ctx.fill();ctx.fillStyle='#4e7184';ctx.fillRect(301,53,142,3);ctx.fillStyle='#b7eee5';for(let i=0;i<5;i++){ctx.beginPath();ctx.roundRect(303+i*27,58,19,13,3);ctx.fill();}ctx.fillStyle='#ff8065';ctx.fillRect(303,75,142,3);ctx.fillStyle='#ffd78b';ctx.beginPath();ctx.arc(299,70,2,0,Math.PI*2);ctx.arc(449,70,2,0,Math.PI*2);ctx.fill();
    // Street lamps sit on the outer shoulders and their glow falls toward the road.
    for(const side of [-1,1]){const x=side<0?205:515;ctx.strokeStyle='#263b51';ctx.lineWidth=5;ctx.beginPath();ctx.moveTo(x,188);ctx.lineTo(x+side*5,122);ctx.lineTo(x+side*24,122);ctx.stroke();ctx.fillStyle='#ffe9ac';ctx.shadowColor='#ffd38d';ctx.shadowBlur=14;ctx.beginPath();ctx.roundRect(x+side*20-2,119,12,5,3);ctx.fill();ctx.shadowBlur=0;ctx.fillStyle='rgba(255,215,151,.08)';ctx.beginPath();ctx.moveTo(x+side*20,124);ctx.lineTo(x+side*47,198);ctx.lineTo(x-side*34,198);ctx.closePath();ctx.fill();}
    // Neon station sign in the left-side city facade.
    ctx.fillStyle='#1c2c42';ctx.beginPath();ctx.roundRect(18,148,82,24,5);ctx.fill();ctx.strokeStyle='#77d8d0';ctx.lineWidth=1.5;ctx.stroke();ctx.fillStyle='#c2f3e8';ctx.font='bold 9px sans-serif';ctx.textAlign='center';ctx.fillText('CITY  •  LINE',59,164);
  }  function drawTrafficCar(x, y, size, color) {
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
    ctx.strokeStyle='rgba(255,255,255,.78)';ctx.lineWidth=Math.max(1,size*.025);ctx.beginPath();ctx.moveTo(-width*.34,height*.44);ctx.quadraticCurveTo(0,height*.51,width*.34,height*.44);ctx.stroke();        // Alloy hubs, tire grooves, side mirrors, and door seams add scale and depth.
    for(const side of [-1,1]){for(const yy of [-height*.07,height*.29]){ctx.strokeStyle='rgba(228,238,238,.72)';ctx.lineWidth=Math.max(1,size*.012);ctx.beginPath();ctx.ellipse(side*width*.38,yy,width*.052,height*.08,0,0,Math.PI*2);ctx.stroke();ctx.fillStyle='#dbe5e3';ctx.beginPath();ctx.arc(side*width*.38,yy,size*.027,0,Math.PI*2);ctx.fill();ctx.strokeStyle='#667685';ctx.lineWidth=Math.max(1,size*.012);for(let k=0;k<5;k++){const a=k*Math.PI*2/5;ctx.beginPath();ctx.moveTo(side*width*.38,yy);ctx.lineTo(side*width*.38+Math.cos(a)*width*.034,yy+Math.sin(a)*height*.05);ctx.stroke();}}
      ctx.fillStyle='#26364a';ctx.beginPath();ctx.moveTo(side*width*.32,-height*.2);ctx.lineTo(side*width*.48,-height*.24);ctx.lineTo(side*width*.52,-height*.16);ctx.lineTo(side*width*.4,-height*.1);ctx.closePath();ctx.fill();ctx.strokeStyle='rgba(255,255,255,.7)';ctx.lineWidth=Math.max(1,size*.018);ctx.beginPath();ctx.moveTo(side*width*.43,-height*.17);ctx.lineTo(side*width*.5,-height*.17);ctx.stroke();}
    ctx.strokeStyle='rgba(235,247,239,.48)';ctx.lineWidth=Math.max(1,size*.014);ctx.beginPath();ctx.moveTo(-width*.32,-height*.02);ctx.quadraticCurveTo(-width*.27,height*.12,-width*.3,height*.27);ctx.moveTo(width*.32,-height*.02);ctx.quadraticCurveTo(width*.27,height*.12,width*.3,height*.27);ctx.stroke();ctx.restore();
  }
  function drawSlideGate(x,y,size){
    const w=size*2.9;ctx.save();ctx.translate(x,y);ctx.fillStyle='rgba(12,20,33,.32)';ctx.beginPath();ctx.ellipse(0,size*.22,w*.58,size*.16,0,0,Math.PI*2);ctx.fill();
    ctx.fillStyle='#202b40';ctx.beginPath();ctx.roundRect(-w*.52,-size*1.75,w*.12,size*1.95,size*.06);ctx.roundRect(w*.4,-size*1.75,w*.12,size*1.95,size*.06);ctx.fill();
    ctx.fillStyle='#e7a944';ctx.beginPath();ctx.roundRect(-w*.57,-size*1.75,w*1.14,size*.34,size*.07);ctx.fill();ctx.fillStyle='#202b40';
    for(let i=-3;i<=3;i++){ctx.beginPath();ctx.moveTo(i*w*.13-size*.12,-size*1.73);ctx.lineTo(i*w*.13+size*.02,-size*1.73);ctx.lineTo(i*w*.13+size*.12,-size*1.43);ctx.lineTo(i*w*.13-size*.02,-size*1.43);ctx.closePath();ctx.fill();}
    ctx.fillStyle='#ff5e52';ctx.shadowColor='#ff5e52';ctx.shadowBlur=size*.18;ctx.beginPath();ctx.arc(-w*.42,-size*1.57,size*.055,0,Math.PI*2);ctx.arc(w*.42,-size*1.57,size*.055,0,Math.PI*2);ctx.fill();ctx.shadowBlur=0;
    ctx.fillStyle='#96a8ad';ctx.fillRect(-w*.56,-size*1.8,w*1.12,size*.07);ctx.restore();
  }  function drawJumpBarrier(x, y, size) {
    const w=size*2.75,h=size*.82;
    ctx.save();ctx.translate(x,y);
    ctx.fillStyle='rgba(18,24,34,.34)';ctx.beginPath();ctx.ellipse(0,h*.48,w*.62,h*.22,0,0,Math.PI*2);ctx.fill();
    // Rear feet and top bevel establish the barrier's depth on the road.
    ctx.fillStyle='#8f2634';ctx.beginPath();ctx.moveTo(-w*.48,h*.12);ctx.lineTo(-w*.35,h*.43);ctx.lineTo(-w*.22,h*.43);ctx.lineTo(-w*.2,h*.12);ctx.closePath();ctx.moveTo(w*.2,h*.12);ctx.lineTo(w*.22,h*.43);ctx.lineTo(w*.35,h*.43);ctx.lineTo(w*.48,h*.12);ctx.closePath();ctx.fill();
    ctx.fillStyle='#ce3340';ctx.beginPath();ctx.moveTo(-w*.52,-h*.28);ctx.lineTo(w*.52,-h*.28);ctx.lineTo(w*.47,h*.17);ctx.quadraticCurveTo(0,h*.3,-w*.47,h*.17);ctx.closePath();ctx.fill();
    ctx.fillStyle='#ffedf0';ctx.beginPath();ctx.moveTo(-w*.37,-h*.23);ctx.lineTo(-w*.19,-h*.25);ctx.lineTo(-w*.06,h*.2);ctx.lineTo(-w*.25,h*.19);ctx.closePath();ctx.moveTo(w*.09,-h*.25);ctx.lineTo(w*.27,-h*.23);ctx.lineTo(w*.4,h*.15);ctx.lineTo(w*.21,h*.19);ctx.closePath();ctx.fill();
    ctx.strokeStyle='rgba(255,255,255,.76)';ctx.lineWidth=Math.max(1,size*.045);ctx.beginPath();ctx.moveTo(-w*.48,-h*.27);ctx.quadraticCurveTo(0,-h*.38,w*.48,-h*.27);ctx.stroke();
    ctx.fillStyle='#fff4c8';ctx.shadowColor='#ff4857';ctx.shadowBlur=size*.22;ctx.beginPath();ctx.arc(-w*.41,-h*.06,size*.045,0,Math.PI*2);ctx.arc(w*.41,-h*.06,size*.045,0,Math.PI*2);ctx.fill();ctx.shadowBlur=0;
    ctx.restore();
  }  function burstRunnerStars(x, y) {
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
    const w=canvas.width,h=canvas.height;const sky=ctx.createLinearGradient(0,0,0,h);sky.addColorStop(0,'#1c2c49');sky.addColorStop(.25,'#52627c');sky.addColorStop(.48,'#df9c89');sky.addColorStop(.55,'#e8b18d');sky.addColorStop(1,'#26384b');ctx.fillStyle=sky;ctx.fillRect(0,0,w,h);drawRoadScenery(w);
    const shoulder=ctx.createLinearGradient(0,140,0,h);shoulder.addColorStop(0,'#61756f');shoulder.addColorStop(1,'#263d43');ctx.fillStyle=shoulder;
    ctx.beginPath();ctx.moveTo(0,192);ctx.lineTo(235,112);ctx.lineTo(75,h);ctx.lineTo(0,h);ctx.closePath();ctx.fill();ctx.beginPath();ctx.moveTo(720,192);ctx.lineTo(485,112);ctx.lineTo(645,h);ctx.lineTo(720,h);ctx.closePath();ctx.fill();
    // Sidewalk strips and perspective curb lights frame the three-lane asphalt.
    ctx.strokeStyle='#d8a47b';ctx.lineWidth=13;ctx.beginPath();ctx.moveTo(235,112);ctx.lineTo(75,h);ctx.moveTo(485,112);ctx.lineTo(645,h);ctx.stroke();
    ctx.strokeStyle='#7ee0d2';ctx.lineWidth=2.5;ctx.beginPath();ctx.moveTo(235,112);ctx.lineTo(75,h);ctx.moveTo(485,112);ctx.lineTo(645,h);ctx.stroke();
    const asphalt=ctx.createLinearGradient(75,180,645,400);asphalt.addColorStop(0,'#202b40');asphalt.addColorStop(.5,'#485064');asphalt.addColorStop(1,'#202b40');ctx.fillStyle=asphalt;ctx.beginPath();ctx.moveTo(235,112);ctx.lineTo(485,112);ctx.lineTo(645,h);ctx.lineTo(75,h);ctx.closePath();ctx.fill();
    const sheen=ctx.createLinearGradient(0,130,0,h);sheen.addColorStop(0,'rgba(180,224,220,.08)');sheen.addColorStop(.5,'rgba(205,223,223,.015)');sheen.addColorStop(1,'rgba(255,255,255,.08)');ctx.fillStyle=sheen;ctx.beginPath();ctx.moveTo(245,120);ctx.lineTo(475,120);ctx.lineTo(525,250);ctx.lineTo(195,250);ctx.closePath();ctx.fill();
    for(let y=118;y<h;y+=39){const yy=118+((y-118+roadOffset)%322),p=(yy-112)/(h-112),left=235-158*p,right=485+158*p,dash=4+p*16;
      for(const divider of [1,2]){const x=left+(right-left)*divider/3;ctx.strokeStyle='rgba(223,246,232,.9)';ctx.shadowColor='#b7eee5';ctx.shadowBlur=3;ctx.lineWidth=1.5+p*2.3;ctx.beginPath();ctx.moveTo(x,yy);ctx.lineTo(x,yy+dash);ctx.stroke();}ctx.shadowBlur=0;
    }
    // Tiny moving reflections reinforce speed without cluttering the play lanes.
    for(let i=0;i<7;i++){const yy=165+((i*51+roadOffset*2)%(h-150)),p=(yy-112)/(h-112),left=235-158*p,right=485+158*p;ctx.strokeStyle=i%2?'rgba(255,198,143,.2)':'rgba(132,232,221,.18)';ctx.lineWidth=1+p*2;ctx.beginPath();ctx.moveTo(left+12*p,yy);ctx.lineTo(left+26*p,yy);ctx.moveTo(right-26*p,yy+9);ctx.lineTo(right-12*p,yy+9);ctx.stroke();}
    obstacles.forEach(o=>{const p=Math.max(.25,Math.min(1.3,.45+o.y/420)),x=laneX(o.lane,o.y),size=o.type==='car'?12+p*34:15+p*20;
      if(o.type==='star'){ctx.save();ctx.translate(x,o.y);ctx.rotate(runnerFrame*.04);ctx.shadowColor='#ffe77a';ctx.shadowBlur=12;ctx.fillStyle='#ffe77a';ctx.font='bold '+Math.round(size)+'px sans-serif';ctx.textAlign='center';ctx.fillText('✦',0,0);ctx.restore();}
      else if(o.type==='barrier')drawJumpBarrier(x,o.y,size);else if(o.type==='gate')drawSlideGate(x,o.y,size);else drawTrafficCar(x,o.y,size,o.color);
    });
    const x=laneX(runnerLanePosition,365),lift=jump>0?Math.sin((40-jump)/40*Math.PI)*48:0,py=365-lift;drawRunnerParticles();ctx.fillStyle='rgba(10,18,32,.35)';ctx.beginPath();ctx.ellipse(x,371,16+lift*.08,Math.max(2,5-lift*.04),0,0,Math.PI*2);ctx.fill();drawRunnerCharacter(x,py);
  }function memoryCardRect(index) {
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
        ctx.save();ctx.beginPath();ctx.roundRect(rect.x+2,rect.y+2,rect.width-4,rect.height-4,11);ctx.clip();
        const back=ctx.createLinearGradient(rect.x,rect.y,rect.x+rect.width,rect.y+rect.height);back.addColorStop(0,'#233b57');back.addColorStop(.55,'#354b70');back.addColorStop(1,'#1d2c46');ctx.fillStyle=back;ctx.fillRect(rect.x,rect.y,rect.width,rect.height);
        ctx.strokeStyle='rgba(146,225,214,.18)';ctx.lineWidth=1;for(let line=-rect.height;line<rect.width;line+=18){ctx.beginPath();ctx.moveTo(rect.x+line,rect.y);ctx.lineTo(rect.x+line+rect.height,rect.y+rect.height);ctx.stroke();}
        const cx=rect.x+rect.width/2,cy=rect.y+rect.height/2;ctx.strokeStyle='rgba(211,243,107,.45)';ctx.lineWidth=1.5;ctx.beginPath();ctx.arc(cx,cy,21,0,Math.PI*2);ctx.stroke();ctx.fillStyle='#d3f36b';ctx.font='900 24px Arial Black,Arial,sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText('A',cx,cy+1);ctx.fillStyle='#ff7959';ctx.beginPath();ctx.arc(cx+9,cy-12,3,0,Math.PI*2);ctx.fill();
        ctx.restore();
      }
    }
  }
  function drawScene() {
    if (gameMode === 'runner') drawRoad(); else if (gameMode === 'memory') drawMemory(); else drawDodge();
    if (running) raf = requestAnimationFrame(tick);
  }
  function startMemoryGame() {
    const symbols = ['🚇', '🏙️', '🚦', '🌟', '🎧', '⚡'];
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
  function triggerRunnerJump(){if(jump===0&&slide===0)jump=40;}
  function triggerRunnerSlide(){if(jump===0&&slide===0)slide=38;}  function startGame() {
    modal.classList.add('game-playing');
    if (gameMode === 'runner') prepareRunnerAudio();
    if (modal.requestFullscreen && !document.fullscreenElement) modal.requestFullscreen().catch(() => {});
    cancelAnimationFrame(raf); clearTimeout(memoryTimer); score = 0;
    if (gameMode === 'memory') { startMemoryGame(); return; }
    scoreCaption.textContent = 'SCORE'; scoreLabel.textContent = '0'; overlay.classList.add('hidden'); running = true;
    if (gameMode === 'runner') { obstacles = []; lane = 1; runnerLanePosition = 1; runnerParticles = []; runnerFrame = 0; roadOffset = 0; jump = 0; slide = 0; runnerPointerStart = null; startRunnerMusic(); }
    else { drops = []; frame = 0; player.x = canvas.width / 2; }
    tick();
  }
  function stopGame() { running = false; cancelAnimationFrame(raf); clearTimeout(memoryTimer); stopRunnerMusic(); }
  function endGame() {
    stopGame(); overlay.classList.remove('hidden');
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
    if (jump > 0) jump--; if (slide > 0) slide--;
    if (runnerFrame % Math.max(22, 52 - Math.floor(score / 10)) === 0) {
      const laneChoice = Math.floor(Math.random() * 3), roll = Math.random();
      const colors = ['#ff7951', '#47aaa0', '#7c79dc', '#f1b746'];
      obstacles.push({ lane: laneChoice, y: 116, type: roll < .15 ? 'star' : roll < .48 ? 'barrier' : roll < .70 ? 'gate' : 'car', color: colors[Math.floor(Math.random() * colors.length)] });
    }
    const speed = 3.4 + Math.min(4, score * .008);
    obstacles.forEach(o => { o.y += speed; });
    const collision = obstacles.find(o => Math.abs(o.lane - runnerLanePosition) < .36 && o.y > 340 && o.y < 380);
    if (collision) {
      if (collision.type === 'star') { score += 10; burstRunnerStars(laneX(collision.lane, collision.y), collision.y);  obstacles = obstacles.filter(o => o !== collision); }
      else if (collision.type === 'barrier' && jump > 0) { score += 5; scoreLabel.textContent = score; burstRunnerStars(laneX(collision.lane, collision.y), collision.y); obstacles = obstacles.filter(o => o !== collision); }
      else if (collision.type === 'gate' && slide > 0) { score += 5; scoreLabel.textContent = score; burstRunnerStars(laneX(collision.lane, collision.y), collision.y); obstacles = obstacles.filter(o => o !== collision); }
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
    soundToggle.textContent = runnerMuted ? '♫ Music off' : '♫ Music on';
    soundToggle.setAttribute('aria-pressed', String(runnerMuted));
    soundToggle.setAttribute('aria-label', runnerMuted ? 'Turn background music on' : 'Mute background music');
  });
  document.querySelector('#start-game').addEventListener('click', startGame);
  document.querySelector('#restart-game').addEventListener('click', startGame);
  modal.addEventListener('click', e => { if (e.target === modal) closeGame(); });
  window.addEventListener('keydown', e => {
    if (!modal.classList.contains('open')) return;
    if (e.key === 'Escape') { closeGame(); return; }
    if (gameMode === 'runner') {
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', ' ', 'a', 'd', 'w', 's'].includes(e.key)) e.preventDefault();
      if (!e.repeat && running) {
        if (e.key === 'ArrowLeft' || e.key.toLowerCase() === 'a') lane = Math.max(0, lane - 1);
        if (e.key === 'ArrowRight' || e.key.toLowerCase() === 'd') lane = Math.min(2, lane + 1);
        if (['ArrowUp', ' ', 'w'].includes(e.key)) triggerRunnerJump();
        if (e.key === 'ArrowDown' || e.key.toLowerCase() === 's') triggerRunnerSlide();
      }
      return;
    }
    if (['ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
    keys.add(e.key.toLowerCase());
  });
  window.addEventListener('keyup', e => keys.delete(e.key.toLowerCase()));
  canvas.addEventListener('pointerdown', e => {
    const r=canvas.getBoundingClientRect(),x=(e.clientX-r.left)/r.width*canvas.width;
    if(gameMode==='runner'){runnerPointerStart={x:e.clientX,y:e.clientY,canvasX:x};return;}
    if(gameMode==='memory')handleMemoryTap(e);else touchX=x;
  });
  canvas.addEventListener('pointerup',e=>{
    if(gameMode!=='runner'||!runnerPointerStart)return;const start=runnerPointerStart;runnerPointerStart=null;const dx=e.clientX-start.x,dy=e.clientY-start.y;
    if(dy>26&&Math.abs(dy)>Math.abs(dx)*1.1){triggerRunnerSlide();return;}
    if(Math.abs(dx)>30){lane=Math.max(0,Math.min(2,lane+(dx>0?1:-1)));return;}
    if(start.canvasX<canvas.width*.34)lane=Math.max(0,lane-1);else if(start.canvasX>canvas.width*.66)lane=Math.min(2,lane+1);else triggerRunnerJump();
  });
  canvas.addEventListener('pointercancel',()=>{runnerPointerStart=null;});  canvas.addEventListener('pointermove', e => { if (e.buttons && gameMode === 'dodge') { const r = canvas.getBoundingClientRect(); touchX = (e.clientX - r.left) / r.width * canvas.width; } });
})();
