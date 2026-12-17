const miniDrums = new URLSearchParams(location.search).has('mini') && window.parent !== window;
const drumHeight = () => miniDrums ? Math.max(60, windowHeight - 43) : windowHeight;
// Five drum voices share a 4/4 transport. Each hit moves its planet one step.
const STEPS_PER_BAR = 16;
const HITS_PER_ORBIT = 12;
const BEAT_ACCENTS = [1, 0.64, 0.84, 0.68];
const TRACKS = [
  { name: '底鼓', radius: 50, size: 20, color: [230, 150, 52], angle: 210, speed: 14, pattern: [0, 8] },
  { name: '低音通鼓', radius: 80, size: 30, color: [65, 131, 230], angle: 35, speed: 11, pattern: [14, 15] },
  { name: '军鼓', radius: 120, size: 20, color: [228, 153, 138], angle: 145, speed: 8, pattern: [4, 12] },
  { name: '闭合踩镲', radius: 150, size: 25, color: [255, 190, 102], angle: 270, speed: 6, pattern: [0, 2, 4, 8, 10, 12] },
  { name: '开放踩镲', radius: 220, size: 20, color: [255, 219, 151], angle: 90, speed: 4, pattern: [6, 14] },
];

const planets = TRACKS.map(track => ({
  ...track, activePattern: track.pattern, muted: false, muteRevision: 0,
  lastHit: -Infinity, hitStrength: 0,
}));
const stars = [];
let bpm = 90;
const kickTraces = [];
const recordGrooves = [];
let sunBeatAt = -Infinity;
let sunBeatStrength = 1;
let idleSunPhase = 0;
let playback = null;
let audioButton;
let beatLabel;

function setup() {
  createCanvas(windowWidth, drumHeight());
  if (miniDrums) {
    frameRate(30);
    document.documentElement.style.background = document.body.style.background = 'transparent';
    document.querySelector('.back-link').hidden = true;
    planets.forEach((p,i) => p.name = ['Kick','Low tom','Snare','Closed hat','Open hat'][i]);
  }
  angleMode(DEGREES);
  for (let i = 0; i < (miniDrums ? 0 : 180); i++) {
    stars.push({ x: random(), y: random(), size: random(1, 3), alpha: random(90, 230) });
  }
  buildRecordGrooves();
  createControls();
}

function draw() {
  if (miniDrums) clear(); else background(0);
  noStroke();
  for (const star of stars) {
    fill(220, 235, 255, star.alpha);
    circle(star.x * width, star.y * height, star.size);
  }

  const sceneScale = min(1, min(width, height) / 500);
  const now = performance.now();
  push();
  translate(width / 2, height / 2);
  scale(sceneScale);

  drawRecord(now);

  drawSun(now);
  drawKickTraces(now);

  for (const planet of planets) {
    if (!playback || planet.muted) {
      // Degrees per second, independent of BPM and the display frame rate.
      planet.angle = (planet.angle + planet.speed * deltaTime / 1000) % 360;
    }
    const x = cos(planet.angle) * planet.radius;
    const y = sin(planet.angle) * planet.radius;
    const glow = max(0, 1 - (now - planet.lastHit) / 520) * planet.hitStrength;
    if (glow > 0) {
      noStroke();
      fill(...planet.color, glow * 58);
      circle(x, y, planet.size + 34);
      noFill();
      stroke(...planet.color, glow * 190);
      circle(x, y, planet.size + 20);
    }
    noStroke();
    fill(...planet.color, planet.muted ? 135 : 255);
    circle(x, y, planet.size);
  }
  pop();
}

function buildRecordGrooves() {
  const outerRadius = planets[planets.length - 1].radius;
  const radii = Array.from({ length: 73 }, (_, i) => ({ radius: 37 + i * 2.53, track: false }));
  radii.push(...planets.map(planet => ({ radius: planet.radius, track: true })));
  for (const { radius, track } of radii) {
    const path = new Path2D();
    for (let angle = 0; angle < 360; angle += 3) {
      const x = cos(angle);
      const y = sin(angle);
      const grain = noise(5 + x * 3.9, 5 + y * 3.9, radius * 0.026) - 0.5;
      const r = radius + grain * (track ? 1.8 : 2.8);
      if (angle === 0) path.moveTo(x * r, y * r);
      else path.lineTo(x * r, y * r);
    }
    path.closePath();
    recordGrooves.push({ path, track, opacity: track ? 0.75 : random(0.18, 0.55),
      width: track ? 1.05 : random(0.4, 0.8), radius });
  }
  recordGrooves.push({ path: new Path2D(), track: true, opacity: 0.55, width: 1.0, radius: outerRadius + 5 });
  recordGrooves[recordGrooves.length - 1].path.arc(0, 0, outerRadius + 5, 0, Math.PI * 2);
}

function drawRecord(now) {
  const ctx = drawingContext;
  const edge = planets[planets.length - 1].radius + 6;
  ctx.save();
  const surface = ctx.createRadialGradient(0, 0, 28, 0, 0, edge);
  surface.addColorStop(0, '#211913');
  surface.addColorStop(0.3, '#151318');
  surface.addColorStop(0.96, '#0b0b10');
  surface.addColorStop(1, '#202027');
  ctx.fillStyle = surface;
  ctx.beginPath();
  ctx.arc(0, 0, edge, 0, Math.PI * 2);
  ctx.fill();

  // Moving reflections reveal different sections of the fine grooves.
  const reflection = (now / 23000) % (Math.PI * 2);
  const highlights = ctx.createConicGradient(reflection, 0, 0);
  highlights.addColorStop(0, '#393540');
  highlights.addColorStop(0.17, '#80717a');
  highlights.addColorStop(0.25, '#443b43');
  highlights.addColorStop(0.50, '#292833');
  highlights.addColorStop(0.71, '#6e5a56');
  highlights.addColorStop(0.85, '#444049');
  highlights.addColorStop(1, '#393540');
  for (const groove of recordGrooves) {
    ctx.strokeStyle = groove.track ? '#a18e80' : highlights;
    ctx.globalAlpha = groove.opacity;
    ctx.lineWidth = groove.width;
    ctx.stroke(groove.path);
  }
  ctx.restore();
}

function addKickTrace(now, velocity) {
  const count = Math.floor(random(5, 8));
  const orientation = random(360);
  const lobes = Array.from({ length: count }, (_, index) => ({
    angle: orientation + index * 360 / count + random(-14, 14),
    reach: random(0.45, 1),
    width: random(10, 25),
    bend: random(-17, 17),
    fork: random(0.44, 0.82),
    forkAngle: random(6, 14) * (random() < 0.5 ? -1 : 1)
  }));
  kickTraces.push({ now, velocity, lobes, duration: constrain(39000 / bpm, 170, 450) });
}

function membranePoint(angle, lobes, stretch, layer, edge) {
  const base = 24 + layer * 0.77;
  let bulge = 0;
  for (const lobe of lobes) {
    const tip = lobe.angle + lobe.bend * layer / 8;
    const distance = ((angle - tip + 540) % 360 + 360) % 360 - 180;
    const profile = Math.max(0, 1 - Math.abs(distance) / lobe.width);
    const peak = Math.pow(profile, 1.55) * lobe.reach;
    const branchDistance = distance - lobe.forkAngle;
    const branch = Math.pow(Math.max(0, 1 - Math.abs(branchDistance) / (lobe.width * 0.72)), 1.4)
      * lobe.reach * lobe.fork;
    bulge = Math.max(bulge, peak + 0.22 * branch, branch);
  }
  const radius = Math.min(edge, base + stretch * (layer + 2) / 10 * (edge - base) * bulge);
  return [cos(angle) * radius, sin(angle) * radius];
}

const MINI_SUN_RGB = [255, 190, 102];

function drawKickTraces(now) {
  while (kickTraces.length && now - kickTraces[0].now > kickTraces[0].duration) {
    kickTraces.shift();
  }
  if (planets[0].muted) return;

  const edge = planets[1].radius - 3;
  push();
  noFill();
  for (const trace of kickTraces) {
    const age = constrain((now - trace.now) / trace.duration, 0, 1);
    const stretch = (0.70 + 0.30 * trace.velocity) * (1 - age ** 1.6);
    const alpha = (1 - age) ** 1.25 * (145 + 105 * trace.velocity);
    // Closed contours share the sun's plane and split into pointed lobes at each kick.
    for (let layer = 0; layer < 9; layer++) {
      if (miniDrums) stroke(...MINI_SUN_RGB, alpha * (layer === 8 ? 1 : 0.72));
      else stroke(255, 132 + layer * 13, 56 + layer * 11, alpha * (layer === 8 ? 0.95 : 0.52));
      strokeWeight(layer === 8 ? 1.3 : 0.8);
      beginShape();
      for (let angle = 0; angle < 360; angle += 3) {
        vertex(...membranePoint(angle, trace.lobes, stretch, layer, edge));
      }
      endShape(CLOSE);
    }
    // Fine oblique threads connect adjacent contours inside each protrusion.
    if (miniDrums) stroke(...MINI_SUN_RGB, alpha * 0.6);
    else stroke(255, 174, 100, alpha * 0.48);
    strokeWeight(0.65);
    for (const lobe of trace.lobes) {
      for (let layer = 2; layer < 8; layer += 2) {
        for (let offset = -0.55; offset <= 0.56; offset += 0.36) {
          const angle = lobe.angle + offset * lobe.width;
          const a = membranePoint(angle, trace.lobes, stretch, layer, edge);
          const b = membranePoint(angle + lobe.bend * 0.34 + 3, trace.lobes, stretch, layer + 1, edge);
          line(...a, ...b);
        }
      }
    }
  }
  pop();
}

function drawSun(now) {
  if (miniDrums) {
    push();
    noStroke();
    fill(...MINI_SUN_RGB);
    circle(0, 0, 52);
    pop();
    return;
  }
  const beatLength = 60000 / bpm;
  let phase;
  let strength;
  if (playback && Number.isFinite(sunBeatAt)) {
    phase = constrain((now - sunBeatAt) / beatLength, 0, 1);
    strength = sunBeatStrength;
    idleSunPhase = phase;
  } else {
    idleSunPhase = (idleSunPhase + deltaTime / beatLength) % 1;
    phase = idleSunPhase;
    strength = 0.55;
  }
  // A quick rise and a slower fade, with no hard edge between beats.
  const easedPhase = (1 - Math.exp(-5 * phase)) / (1 - Math.exp(-5));
  const pulse = strength * Math.sin(Math.PI * easedPhase) ** 2;
  const radius = 74 + 24 * pulse;
  const ctx = drawingContext;
  const corona = ctx.createRadialGradient(0, 0, 23, 0, 0, radius);
  corona.addColorStop(0, 'rgba(255, 187, 109, ' + (0.48 + 0.29 * pulse) + ')');
  corona.addColorStop(0.22, 'rgba(255, 127, 57, ' + (0.20 + 0.18 * pulse) + ')');
  corona.addColorStop(0.58, 'rgba(247, 80, 36, ' + (0.055 + 0.065 * pulse) + ')');
  corona.addColorStop(1, 'rgba(247, 80, 36, 0)');

  const surface = ctx.createRadialGradient(-7, -8, 2, 0, 0, 26);
  surface.addColorStop(0, '#fff4c8');
  surface.addColorStop(0.55, '#ffcd79');
  surface.addColorStop(1, '#ef7544');
  ctx.save();
  ctx.fillStyle = corona;
  ctx.fillRect(-radius, -radius, radius * 2, radius * 2);
  ctx.fillStyle = surface;
  ctx.beginPath();
  ctx.arc(0, 0, 26, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function createControls() {
  const panel = document.createElement('div');
  panel.style.cssText = 'position:fixed;left:12px;right:12px;bottom:12px;z-index:5;max-width:650px;max-height:34vh;overflow:auto;box-sizing:border-box;color:white;background:#10131dee;padding:12px;border:1px solid #536078;border-radius:14px;font:14px system-ui,sans-serif;display:grid;gap:10px';
  const tempoRow = document.createElement('div');
  tempoRow.style.cssText = 'display:flex;gap:10px;align-items:center;flex-wrap:wrap';
  audioButton = document.createElement('button');
  audioButton.textContent = miniDrums ? 'Play' : '开启鼓组';
  styleControl(audioButton);
  audioButton.onclick = togglePlayback;

  const tempoSlider = document.createElement('input');
  tempoSlider.type = 'range';
  tempoSlider.min = '50';
  tempoSlider.max = '180';
  tempoSlider.value = bpm;
  tempoSlider.setAttribute('aria-label', '总速度 BPM');
  const tempoValue = document.createElement('span');
  tempoValue.textContent = bpm + ' BPM';
  tempoSlider.oninput = () => {
    bpm = Number(tempoSlider.value);
    tempoValue.textContent = bpm + ' BPM';
    if (playback) playback.transport.bpm.value = bpm;
  };
  beatLabel = document.createElement('span');
  beatLabel.textContent = '4/4 拍';
  tempoRow.append(audioButton, tempoSlider, tempoValue, beatLabel);
  panel.append(tempoRow);

  const trackList = document.createElement('div');
  trackList.style.cssText = 'display:grid;grid-template-columns:repeat(auto-fit,minmax(min(175px,100%),1fr));gap:6px';
  for (const planet of planets) {
    const row = document.createElement('div');
    row.style.cssText = 'display:grid;grid-template-columns:1fr auto;gap:4px;align-items:center';
    const muteButton = document.createElement('button');
    styleControl(muteButton);
    muteButton.textContent = planet.name;
    muteButton.setAttribute('aria-pressed', 'false');
    muteButton.title = planet.name + '静音切换';
    muteButton.onclick = () => {
      planet.muted = !planet.muted;
      planet.muteRevision++;
      planet.lastHit = -Infinity;
      muteButton.textContent = planet.name + (planet.muted ? ' · 静音' : '');
      muteButton.setAttribute('aria-pressed', String(planet.muted));
      muteButton.style.opacity = planet.muted ? '0.58' : '1';
      const voice = playback?.voices[planets.indexOf(planet)];
      if (voice) voice.level.gain.rampTo(planet.muted ? 0 : 1, 0.012, Tone.immediate());
    };

    const density = document.createElement('select');
    styleControl(density);
    density.setAttribute('aria-label', planet.name + '每小节击数');
    density.add(new Option('预设', 'preset'));
    for (const hits of [1, 2, 4, 8, 16]) density.add(new Option(hits + ' 击/小节', hits));
    density.onchange = () => {
      if (density.value === 'preset') {
        planet.activePattern = planet.pattern;
        return;
      }
      const hits = Number(density.value);
      const spacing = STEPS_PER_BAR / hits;
      const offset = planet.pattern[0] % spacing;
      planet.activePattern = Array.from({ length: hits }, (_, i) => offset + i * spacing);
    };
    row.append(muteButton, density);
    trackList.append(row);
  }
  if (miniDrums) {
    panel.style.cssText = 'position:fixed;bottom:2px;left:2px;right:2px;z-index:5;color:#edf1ff;background:#090d16e8;border:1px solid #41506a;border-radius:12px;padding:5px;font:11px system-ui';
    tempoRow.style.cssText = 'display:flex;gap:4px;align-items:center';
    tempoSlider.style.cssText = 'flex:1;min-width:20px;width:0;accent-color:#ffbd78;margin:0';
    tempoSlider.setAttribute('aria-label','Tempo in BPM');
    beatLabel.hidden = true;
    const mix = document.createElement('button');
    styleControl(mix);
    mix.textContent = 'Mix';
    mix.setAttribute('aria-expanded','false');
    tempoRow.append(mix);
    trackList.style.cssText = 'display:none;position:absolute;bottom:100%;left:0;right:0;background:#090d16f5;border-radius:12px;padding:6px;gap:4px;max-height:calc(100vh - 60px);overflow:auto';
    mix.onclick = () => {
      const open = trackList.style.display === 'none';
      trackList.style.display = open ? 'grid' : 'none';
      mix.setAttribute('aria-expanded', String(open));
      mix.textContent = open ? 'Done' : 'Mix';
    };
    for (const c of [...tempoRow.children, ...trackList.querySelectorAll('button,select')]) {
      if (c.matches('button,select')) c.style.padding = '4px 5px';
    }
    trackList.querySelectorAll('select').forEach(select => {
      for (const option of select.options) option.text = option.value === 'preset' ? 'Preset' : option.value + ' / bar';
    });
  }
  panel.append(trackList);
  document.body.append(panel);
}

function styleControl(control) {
  control.style.cssText = 'padding:7px 8px;min-width:0;border:1px solid #73819b;border-radius:7px;background:#20283a;color:white;cursor:pointer;font:inherit';
}

async function togglePlayback() {
  if (playback) {
    stopPlayback();
    return;
  }
  audioButton.disabled = true;
  try {
    await Tone.start();
    const transport = Tone.getTransport();
    const session = { transport, voices: [], step: 0 };
    playback = session;
    createVoices(session.voices);
    transport.timeSignature = 4;
    transport.bpm.value = bpm;
    session.event = transport.scheduleRepeat(time => playStep(session, time), '16n');
    transport.start('+0.08', 0);
    audioButton.textContent = miniDrums ? 'Stop' : '关闭鼓组';
  } catch (error) {
    if (playback) stopPlayback();
    beatLabel.textContent = '音频启动失败';
    console.error(error);
  } finally {
    audioButton.disabled = false;
  }
}

function stopPlayback() {
  const { transport, event, voices } = playback;
  playback = null;
  sunBeatAt = -Infinity;
  kickTraces.length = 0;
  transport.stop(Tone.immediate());
  if (event !== undefined) transport.clear(event);
  for (const { synth, level } of voices) {
    synth.dispose();
    level.dispose();
  }
  for (const planet of planets) planet.lastHit = -Infinity;
  audioButton.textContent = miniDrums ? 'Play' : '开启鼓组';
  beatLabel.textContent = '4/4 拍';
}

function createVoices(voices) {
  const addVoice = (synth, note, duration) => {
    const level = new Tone.Gain(planets[voices.length].muted ? 0 : 1).toDestination();
    synth.connect(level);
    voices.push({ synth, level, note, duration });
  };
  addVoice(new Tone.MembraneSynth({ volume: -11, pitchDecay: 0.035, octaves: 5,
    envelope: { attack: 0.001, decay: 0.26, sustain: 0, release: 0.12 } }), 'G1', 0.16);
  addVoice(new Tone.MembraneSynth({ volume: -15, pitchDecay: 0.025, octaves: 2.5,
    envelope: { attack: 0.002, decay: 0.17, sustain: 0, release: 0.08 } }), 'D2', 0.12);
  addVoice(new Tone.NoiseSynth({ volume: -16, noise: { type: 'white' },
    envelope: { attack: 0.001, decay: 0.11, sustain: 0, release: 0.05 } }), null, 0.10);
  addVoice(new Tone.MetalSynth({ volume: -22, resonance: 2700, octaves: 1.4,
    envelope: { attack: 0.001, decay: 0.045, release: 0.025 } }), 410, 0.04);
  addVoice(new Tone.MetalSynth({ volume: -22, resonance: 3100, octaves: 1.6,
    envelope: { attack: 0.002, decay: 0.26, release: 0.13 } }), 550, 0.19);
}

function playStep(session, time) {
  if (playback !== session) return;
  const step = session.step % STEPS_PER_BAR;
  session.step++;
  const beat = Math.floor(step / 4);
  const subdivision = step % 4;
  const accent = subdivision === 0 ? BEAT_ACCENTS[beat] : subdivision === 2 ? 0.55 : 0.43;
  const hits = [];
  for (let i = 0; i < planets.length; i++) {
    const planet = planets[i];
    if (planet.muted || !planet.activePattern.includes(step)) continue;
    // Keep the snare's backbeat clear against the kick's first and third beats.
    const backbeat = i === 2 && (step === 4 || step === 12);
    const velocity = backbeat ? (step === 4 ? 0.91 : 0.79) : accent;
    const { synth, note, duration } = session.voices[i];
    if (note === null) synth.triggerAttackRelease(duration, time, velocity);
    else synth.triggerAttackRelease(note, duration, time, velocity);
    hits.push({ planet, velocity, revision: planet.muteRevision });
  }

  if (!hits.length && subdivision !== 0) return;
  Tone.getDraw().schedule(() => {
    if (playback !== session) return;
    if (subdivision === 0) {
      beatLabel.textContent = '4/4 拍 · 第 ' + (beat + 1) + ' 拍';
      sunBeatAt = performance.now();
      sunBeatStrength = BEAT_ACCENTS[beat];
      if (miniDrums) parent.postMessage({type:'solar-beat', accent:sunBeatStrength}, location.origin);
    }
    for (const { planet, velocity, revision } of hits) {
      if (planet.muted || revision !== planet.muteRevision) continue;
      planet.angle = (planet.angle + 360 / HITS_PER_ORBIT) % 360;
      planet.lastHit = performance.now();
      planet.hitStrength = velocity;
      if (planet === planets[0]) addKickTrace(planet.lastHit, velocity);
    }
  }, time);
}

function windowResized() {
  resizeCanvas(windowWidth, drumHeight());
}
