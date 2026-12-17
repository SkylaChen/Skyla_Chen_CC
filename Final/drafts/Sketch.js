// Forked From: https://openprocessing.org/sketch/440556
// 人声驱动类星体喷流，吉他驱动旋臂和星系分裂。
const iterationCount = 8000
00;
let center_X, center_Y;
let time_t = 0;
const distantStars = [];
const galaxyStars = [];
const GALAXY_ARM_COUNT = 4;
const CENTRAL_BAR_STARS = 510;
const ARM_START = 0.145;
let soundExpansion = 0;
let audioContext, micButton, soundStatus, guitarStatus;
let voiceExpansion = 0;
let lastMeterUpdate = -Infinity;
const audioInputs = {
  voice: { label: '人声', level: 0 },
  guitar: { label: '吉他', level: 0 }
};
const jetParticles = [];
const quasarDisk = [];
const SOUND_SENSITIVITY = 10;
// 修改这两个频率，可以调整从冷色到暖色覆盖的音域。
const PITCH_MIN_HZ = 65;
const PITCH_MAX_HZ = 1000;
let pitchHz = null;
let pitchWarmth = 0;
let targetPitchWarmth = 0;
let lastPitchCheck = -Infinity;
let lastClearPitch = -Infinity;
let pitchDifferences;
let strumSpectrum, previousSpectrum;
const guitarBands = [
  { low: 75, high: 260, floorDb: -60, level: 0 },
  { low: 260, high: 950, floorDb: -63, level: 0 },
  { low: 950, high: 4200, floorDb: -69, level: 0 }
];
let strumLevel = 0;
let lastStrum = -Infinity;
let strumPrimed = false;
const SPLIT_STRUM_RMS = 0.065;
const SCATTER_MS = 1150;
const FORM_GALAXIES_MS = 2150;
const MERGE_MS = 6400;
const SPLIT_COLORS = [
  [160, 181, 220], [151, 190, 189], [223, 209, 176],
  [221, 180, 155], [212, 170, 189], [180, 169, 209]
];
const starPositions = new Float32Array(iterationCount * 2);
let galaxySplit = null;
const GUITAR_STRINGS = [{ number: 6, midi: 40 }, { number: 3, midi: 55 }, { number: 1, midi: 64 }];
const stringPulses = Object.fromEntries(GUITAR_STRINGS.map(({ number }) => [number, null]));
let capoFret = 0;
let pendingNote = null;
let activeNote = null;
let previousNoteLevel = 0;
// 蓝 → 青 → 浅金 → 橙红，保留星光的明亮感。
const PITCH_COLORS = [
  [90, 150, 255], [90, 220, 235],
  [255, 215, 145], [255, 95, 70]
];

function setup() {
  createCanvas(windowWidth, windowHeight);
  center_X = width / 2;
  center_Y = height / 2;
  for (let i = 0; i < 320; i++) {
    distantStars.push({ x: random(), y: random(), size: 1 + 2.0 * random() ** 3, alpha: random(45, 133) });
  }
  for (let i = 0; i < 160; i++) {
    jetParticles.push({
      phase: random(), scatter: random(-1, 1), size: random(0.6, 2.2),
      speed: random(0.28, 0.65), side: i % 2 ? 1 : -1
    });
  }
  for (let i = 0; i < 125; i++) {
    quasarDisk.push({ angle: random(TWO_PI), radius: random(0.6, 3.5), size: 0.85 + random() ** 2 * 1.35 });
  }
  for (let i = 0; i < iterationCount; i++) {
    const inBar = i < CENTRAL_BAR_STARS;
    const arm = (i + GALAXY_ARM_COUNT - CENTRAL_BAR_STARS % GALAXY_ARM_COUNT) % GALAXY_ARM_COUNT;
    const majorArm = arm % 2 === 0;
    // The disc is populated at every azimuth; the arms add denser ridges within it.
    const diffuse = !inBar && random() < 0.49;
    const radius = inBar ? 0 : diffuse ? sampleDiscRadius()
      : lerp(ARM_START, majorArm ? 1.08 : 0.97, random() ** 0.92);
    const armWidth = (majorArm ? 0.15 : 0.13) + radius * 0.11;
    const bend = (noise(arm * 4 + 10, radius * 3) - 0.5) * 0.42;
    const armOffset = diffuse ? random(TWO_PI) : arm * TWO_PI / GALAXY_ARM_COUNT
      + bend + randomGaussian(0, armWidth);
    const armClump = 0.74 + 0.26 * noise(radius * 15, arm * 2.5);
    const edgeFade = 1 - 0.68 * easeSplit((radius - 0.71) / 0.47);
    galaxyStars.push({
      radius,
      angle: armOffset,
      inBar,
      diffuse,
      barX: inBar ? constrain(randomGaussian(0, 0.068), -ARM_START, ARM_START) : 0,
      barY: inBar ? constrain(randomGaussian(0, 0.023), -0.06, 0.06) : 0,
      size: 1.15 + 3.65 * random() ** 3.5,
      brightness: random(185, 255) * edgeFade
        * (diffuse ? random(0.40, 0.79) : inBar ? 0.93 : armClump * (majorArm ? 1 : 0.91)),
      tint: noise(i * 0.19)
    });
  }
  paintSky();
  createSoundControls();
}

function sampleDiscRadius() {
  // Area-weighted exponential disc: more stars toward the centre, without empty wedges.
  let radius;
  do {
    radius = -0.26 * Math.log(Math.max(random() * random(), 1e-8));
  } while (radius > 1.19);
  return radius;
}

function spiralWinding(radius) {
  return 1.62 * Math.log(Math.max(ARM_START, radius) / ARM_START);
}

function paintSky() {
  const ctx = drawingContext;
  ctx.save();
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, width, height);
  ctx.restore();
}

function draw() {
  updateSoundLevel();
  paintSky();
  for (const star of distantStars) {
    stroke(178, 196, 231, star.alpha);
    strokeWeight(star.size);
    point(star.x * width, star.y * height);
  }
  const colorRate = 1 - Math.exp(-5 * min(deltaTime, 100) / 1000);
  pitchWarmth = lerp(pitchWarmth, targetPitchWarmth, colorRate);
  const mainColor = pitchToColor(pitchWarmth);
  const burstAge = (performance.now() - lastStrum) / 560;
  const burst = burstAge < 1 ? (1 - burstAge) ** 2 : 0;
  const now = performance.now();
  const corePulse = stringPulse(6, now);
  const breath = galaxyBreath(now);
  const twist = stringPulse(3, now);
  const [bass, middle, treble] = guitarBands.map(band => band.level);
  const armSwing = twist * 1.85 + middle * 0.38;
  const galaxySize = min(width, height) * (0.41 + soundExpansion * 0.21 + burst * 0.10)
    * (1 + breath + bass * 0.2);
  time_t += min(deltaTime, 100) / 1000;
  const splitAge = galaxySplit ? performance.now() - galaxySplit.startedAt : 0;
  const scatterProgress = easeSplit(splitAge / SCATTER_MS);
  const formProgress = easeSplit((splitAge - SCATTER_MS) / FORM_GALAXIES_MS);
  if (galaxySplit && formProgress === 1) {
    // Let quieter playing bring the clusters home faster. Loud playing pauses the merge.
    const quiet = 1 - constrain((soundExpansion - 0.025) / 0.23, 0, 1);
    galaxySplit.merge += min(deltaTime, 100) * quiet / MERGE_MS;
    if (galaxySplit.merge >= 1) galaxySplit = null;
  }
  const mergeProgress = galaxySplit ? easeSplit(galaxySplit.merge) : 0;
  const rotation = time_t * 0.105 - 0.48;
  const barCos = cos(rotation);
  const barSin = sin(rotation);
  const splitLight = galaxySplit ? scatterProgress * (1 - mergeProgress) : 0;
  for (let i = 0; i < iterationCount; i++) {
    const particle = galaxyStars[i];
    const r = particle.radius * galaxySize;
    const a = particle.angle + spiralWinding(particle.radius) + rotation + armSwing * particle.radius ** 1.8;
    const diskX = particle.inBar ? (particle.barX * barCos - particle.barY * barSin) * galaxySize : cos(a) * r;
    const diskY = particle.inBar ? (particle.barX * barSin + particle.barY * barCos) * galaxySize : sin(a) * r;
    let x = center_X + diskX;
    let y = center_Y + diskY * 0.78;
    let tint = particle.inBar ? [235, 216, 185] : particle.diffuse ? [218, 205, 192] : mainColor;
    if (galaxySplit) {
      const star = galaxySplit.stars[i];
      const cluster = galaxySplit.clusters[star.cluster];
      const radius = cluster.size * min(width, height) * star.radius * (1 + soundExpansion * 0.3);
      const angle = star.angle + spiralWinding(star.radius) + splitAge * cluster.spin
        + 1.15 * mergeProgress;
      const targetX = cluster.x * width + cos(angle) * radius;
      const targetY = cluster.y * height + sin(angle) * radius * 0.65;
      const flight = 1 - (1 - constrain((splitAge - star.delay) / (SCATTER_MS - star.delay), 0, 1)) ** 2;
      const bend = sin(Math.PI * formProgress) * star.curve * min(width, height);
      const splitX = lerp(lerp(star.x * width, star.scatterX * width, flight), targetX, formProgress) + bend * star.normalX;
      const splitY = lerp(lerp(star.y * height, star.scatterY * height, flight), targetY, formProgress) + bend * star.normalY;
      x = lerp(splitX, x, mergeProgress);
      y = lerp(splitY, y, mergeProgress);
      const colorMix = scatterProgress * (1 - mergeProgress);
      tint = tint.map((channel, index) => lerp(channel, star.color[index], colorMix));
    }
    const whiteMix = 0.28 + particle.tint * 0.44 - splitLight * 0.19;
    const red = lerp(tint[0], 255, whiteMix);
    const green = lerp(tint[1], 244, whiteMix);
    const blue = lerp(tint[2], 250, whiteMix);
    const coreLight = corePulse * (1 - particle.radius) ** 2;
    const armWave = (0.5 + 0.5 * cos(particle.radius * 12 - time_t * 6)) ** 3;
    const bassGlow = bass * (1 - particle.radius) ** 2 * 72;
    const midGlow = middle * armWave * 98 * particle.radius;
    const trebleGlow = i % 11 === 0 ? treble * 126 : 0;
    const brightness = min(255, particle.brightness + 86 * splitLight + 105 * coreLight
      + bassGlow + midGlow * (particle.diffuse ? 0.37 : 1) + trebleGlow);
    stroke(red, green, blue, brightness);
    strokeWeight(particle.size * (1 + splitLight * 0.24 + trebleGlow / 200));
    starPositions[i * 2] = x / width;
    starPositions[i * 2 + 1] = y / height;
    point(x, y);
  }
  if (!galaxySplit && burstAge >= 1) drawQuasar(now);
  drawStarJet(now);
}

function drawQuasar(now) {
  const span = min(width, height);
  const coreRadius = constrain(span * 0.011, 4, 11);
  const jetLength = span * (0.13 + voiceExpansion * 0.40);
  const pulse = 0.16 + 0.84 * voiceExpansion ** 0.75;
  const ctx = drawingContext;
  ctx.save();
  ctx.translate(center_X, center_Y);
  ctx.rotate(-0.62);
  // 3C 273 inspires the bright, knotted main jet and much fainter counterjet.
  for (const star of jetParticles) {
    const progress = (star.phase + now * 0.00066 * star.speed) % 1;
    const visibility = star.side === 1 ? 1 : 0.19;
    const length = jetLength * (star.side === 1 ? 1 : 0.57);
    const x = jetCenter(progress, coreRadius) + star.scatter * coreRadius * (0.18 + 0.55 * progress);
    const y = star.side * (coreRadius + length * progress);
    const knot = 0.35 + 0.65 * Math.sin(progress * 14 - now * 0.0008) ** 6;
    const opacity = pulse * visibility * knot * easeSplit(progress / 0.09) * (1 - progress) ** 1.35;
    ctx.fillStyle = 'rgba(230, 235, 245,' + opacity + ')';
    ctx.beginPath();
    ctx.arc(x, y, star.size * 0.62, 0, Math.PI * 2);
    ctx.fill();
  }
  for (const grain of quasarDisk) {
    const angle = grain.angle + now * 0.0005 / grain.radius;
    ctx.fillStyle = 'rgba(248, 232, 203,' + (0.58 + 0.25 * pulse) / grain.radius + ')';
    ctx.beginPath();
    ctx.arc(cos(angle) * grain.radius * coreRadius, sin(angle) * grain.radius * coreRadius * 0.29,
      grain.size * 0.5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#fff6e8';
  ctx.beginPath();
  ctx.ellipse(0, 0, coreRadius * 0.46, coreRadius * 0.21, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function jetCenter(progress, coreRadius) {
  return Math.sin(progress * 6.2) * coreRadius * progress * 0.42;
}

function galaxyBreath(now) {
  const pulse = stringPulses[6];
  if (!pulse) return 0;
  const age = constrain((now - pulse.startedAt) / pulse.duration, 0, 1);
  if (age < 0.19) return -0.33 * pulse.strength * easeSplit(age / 0.19);
  if (age < 0.44) return pulse.strength * lerp(-0.33, 0.49, easeSplit((age - 0.19) / 0.25));
  return 0.49 * pulse.strength * (1 - easeSplit((age - 0.44) / 0.56));
}

function drawStarJet(now) {
  const pulse = stringPulses[1];
  if (!pulse?.jet) return;
  const age = (now - pulse.startedAt) / pulse.duration;
  if (age >= 1) return;
  const span = min(width, height);
  for (const star of pulse.jet.stars) {
    const progress = (age - star.delay) / (1 - star.delay);
    if (progress <= 0) continue;
    const distance = span * (0.16 + star.speed * (0.16 + pulse.strength * 0.17) * progress);
    const angle = pulse.jet.angle + star.offset * (0.25 + progress * 0.75);
    const alpha = 255 * min(1, progress * 12) * (1 - progress ** 2);
    const x = center_X + cos(angle) * distance;
    const y = center_Y + sin(angle) * distance;
    stroke(224, 244, 255, alpha);
    strokeWeight(star.size);
    point(x, y);
  }
}

function stringPulse(number, now) {
  const pulse = stringPulses[number];
  if (!pulse) return 0;
  const age = constrain((now - pulse.startedAt) / pulse.duration, 0, 1);
  return pulse.strength * Math.sin(Math.PI * age ** 0.56) ** 2;
}

function matchGuitarNote(hz) {
  if (!hz) return null;
  const midi = 69 + 12 * Math.log2(hz / 440);
  const nearest = Math.round(midi);
  if (Math.abs(nearest - midi) > 0.4) return null;
  for (const string of GUITAR_STRINGS) {
    const fret = nearest - capoFret - string.midi;
    if (fret >= 0 && fret <= 3) return { number: string.number, fret, midi: nearest };
  }
  return null;
}

function updateStringEffect(hz, rms, now) {
  const note = now - lastStrum > 230 ? matchGuitarNote(hz) : null;
  const freshAttack = rms > previousNoteLevel * 1.55 + 0.009;
  previousNoteLevel = rms;
  if (!note) {
    pendingNote = activeNote = null;
    return;
  }
  if (pendingNote?.midi !== note.midi) {
    pendingNote = { ...note, peak: rms };
    return;
  }
  if (activeNote?.midi === note.midi && !freshAttack) return;
  const previousPulse = stringPulses[note.number];
  if (previousPulse && now - previousPulse.startedAt < 180) return;
  activeNote = note;
  stringPulses[note.number] = {
    startedAt: now,
    duration: 720 + note.fret * 155,
    strength: constrain(0.36 + Math.max(rms, pendingNote.peak) * 8, 0.36, 1)
  };
  if (note.number === 1) {
    stringPulses[1].jet = {
      angle: random(TWO_PI),
      stars: Array.from({ length: 34 }, () => ({
        delay: random(0, 0.26),
        offset: constrain(randomGaussian(0, 0.085), -0.22, 0.22),
        speed: random(0.58, 1),
        size: random(1.35, 3.1)
      }))
    };
  }
}

function clearStringEffects() {
  pendingNote = activeNote = null;
  previousNoteLevel = 0;
  for (const { number } of GUITAR_STRINGS) stringPulses[number] = null;
}

function easeSplit(progress) {
  const t = constrain(progress, 0, 1);
  return t * t * (3 - 2 * t);
}

function splitGalaxy(now) {
  const count = floor(random(3, 7));
  const spreadDirection = random(TWO_PI);
  // Coordinates extend past the viewport. The canvas crops the scene as a camera would.
  const clusters = Array.from({ length: count }, (_, i) => {
    const angle = spreadDirection + (i + random(-0.22, 0.22)) * TWO_PI / count;
    const distance = i === count - 1 ? random(0.60, 0.79) : random(0.17, 0.51);
    return {
      x: 0.5 + cos(angle) * distance,
      y: 0.5 + sin(angle) * distance,
      size: random(0.10, 0.19),
      spin: random(0.00014, 0.00036) * (random() < 0.5 ? -1 : 1)
    };
  });
  const colorSeed = random(100, 10000);
  const span = min(width, height);
  const stars = Array.from({ length: iterationCount }, (_, i) => {
    const x = starPositions[i * 2];
    const y = starPositions[i * 2 + 1];
    const dx = (x - 0.5) * width;
    const dy = (y - 0.5) * height;
    const direction = Math.hypot(dx, dy) > 1
      ? Math.atan2(dy, dx) + randomGaussian(0, 0.56) : random(TWO_PI);
    const distance = span * (0.13 + random() ** 1.4 * 1.04);
    return {
      x, y,
      scatterX: x + cos(direction) * distance / width,
      scatterY: y + sin(direction) * distance / height,
      normalX: -sin(direction),
      normalY: cos(direction),
      curve: random(-0.37, 0.37),
      delay: random(0, 270),
      cluster: floor(random(count)),
      radius: lerp(0.08, 1, random() ** 1.28),
      angle: random() < 0.11 ? random(TWO_PI)
        : (i % GALAXY_ARM_COUNT) * TWO_PI / GALAXY_ARM_COUNT + randomGaussian(0, 0.16),
      color: SPLIT_COLORS[min(SPLIT_COLORS.length - 1,
        floor(constrain((noise(colorSeed + i * 0.87) - 0.2) / 0.6, 0, 1) * SPLIT_COLORS.length))]
    };
  });
  galaxySplit = { startedAt: now, clusters, stars, merge: 0 };
}

function updateSoundLevel() {
  const now = performance.now();
  const { voice, guitar } = audioInputs;
  const voiceRms = measureInput(voice.capture);
  const guitarRms = measureInput(guitar.capture);
  const voiceTarget = constrain((voiceRms - 0.009) * 11, 0, 1);
  const guitarTarget = constrain((guitarRms - 0.008) * SOUND_SENSITIVITY, 0, 1);
  voiceExpansion = smoothAudioLevel(voiceExpansion, voiceTarget, 11, 3.2);
  soundExpansion = smoothAudioLevel(soundExpansion, guitarTarget, 10, 3);

  if (guitar.capture && audioContext?.state === 'running') {
    const { analyser, samples } = guitar.capture;
    const hzPerBin = audioContext.sampleRate / analyser.fftSize;
    analyser.getFloatFrequencyData(strumSpectrum);
    updateGuitarBands(guitarRms, hzPerBin);
    updateStrum(guitarRms, now, hzPerBin);
    updatePitch(guitarRms, samples);
  }
  voice.level = smoothAudioLevel(voice.level, meterLevel(voiceRms), 24, 8);
  guitar.level = smoothAudioLevel(guitar.level, meterLevel(guitarRms), 24, 8);
  if (now - lastMeterUpdate >= 80) {
    lastMeterUpdate = now;
    voice.meter.value = voice.level;
    guitar.meter.value = guitar.level;
    guitarStatus.textContent = activeNote
      ? '第 ' + activeNote.number + ' 弦 · ' + (activeNote.fret ? '夹后 ' + activeNote.fret + ' 品' : '空弦')
      : pitchHz ? Math.round(pitchHz) + ' Hz' : '';
    if (galaxySplit && now - galaxySplit.startedAt < SCATTER_MS + FORM_GALAXIES_MS) {
      guitarStatus.textContent = '星系分裂';
    }
  }
}

function measureInput(capture) {
  if (!capture || audioContext?.state !== 'running' || capture.track.muted) return 0;
  const { analyser, samples } = capture;
  analyser.getFloatTimeDomainData(samples);
  let energy = 0;
  for (const sample of samples) energy += sample * sample;
  return Math.sqrt(energy / samples.length);
}

function meterLevel(rms) {
  return rms > 0 ? constrain((20 * Math.log10(rms) + 60) / 60, 0, 1) : 0;
}

function smoothAudioLevel(current, target, attack, release) {
  const rate = target > current ? attack : release;
  return lerp(current, target, 1 - Math.exp(-rate * min(deltaTime, 100) / 1000));
}

function updateGuitarBands(rms, hzPerBin) {
  const gate = constrain((rms - 0.005) / 0.018, 0, 1);
  for (const band of guitarBands) {
    const start = Math.ceil(band.low / hzPerBin);
    const end = Math.min(strumSpectrum.length, Math.ceil(band.high / hzPerBin));
    let peakDb = -Infinity;
    for (let bin = start; bin < end; bin++) peakDb = Math.max(peakDb, strumSpectrum[bin]);
    const target = gate * constrain((peakDb - band.floorDb) / 31, 0, 1);
    band.level = smoothAudioLevel(band.level, target, 12, 4);
  }
}

function updateStrum(rms, now, hzPerBin) {
  // Require a sudden rise in level and new energy across multiple bands.
  const bandEdges = [85, 250, 650, 1500, 3200, 6200];
  let activeBands = 0;
  for (let band = 0; band < bandEdges.length - 1; band++) {
    const start = Math.ceil(bandEdges[band] / hzPerBin);
    const end = Math.min(strumSpectrum.length, Math.ceil(bandEdges[band + 1] / hzPerBin));
    let strongestRise = 0;
    for (let bin = start; bin < end; bin++) {
      const level = Math.max(-85, strumSpectrum[bin]);
      if (level > -64) strongestRise = Math.max(strongestRise, level - previousSpectrum[bin]);
      previousSpectrum[bin] = level;
    }
    if (strongestRise >= 8) activeBands++;
  }
  if (strumPrimed && rms > Math.max(0.027, strumLevel * 1.5 + 0.009)
    && activeBands >= 3 && now - lastStrum > 210) {
    lastStrum = now;
  }
  if (strumPrimed && rms > Math.max(SPLIT_STRUM_RMS, strumLevel * 1.65 + 0.012)
    && activeBands >= 4
    && (!galaxySplit || now - galaxySplit.startedAt > SCATTER_MS + FORM_GALAXIES_MS)) {
    splitGalaxy(now);
    lastStrum = now;
    clearStringEffects();
  }
  strumLevel = strumPrimed ? lerp(strumLevel, rms, 0.14) : rms;
  strumPrimed = true;
}

// YIN：寻找波形重复的周期，估计单个音的基频，不需要额外模型或库。
function detectPitch(samples, sampleRate, differences) {
  const half = Math.floor(samples.length / 2);
  const maxLag = Math.min(half - 1, Math.ceil(sampleRate / PITCH_MIN_HZ));
  const minLag = Math.max(2, Math.floor(sampleRate / PITCH_MAX_HZ));
  if (maxLag <= minLag) return null;
  differences[0] = 1;
  let cumulative = 0;
  for (let lag = 1; lag <= maxLag; lag++) {
    let sum = 0;
    for (let i = 0; i < half; i++) {
      const difference = samples[i] - samples[i + lag];
      sum += difference * difference;
    }
    cumulative += sum;
    differences[lag] = cumulative > 0 ? sum * lag / cumulative : 1;
  }
  for (let lag = minLag; lag < maxLag; lag++) {
    if (differences[lag] >= 0.15) continue;
    // 取第一个足够清晰的谷底，减少误认成低八度的情况。
    while (lag + 1 <= maxLag && differences[lag + 1] < differences[lag]) lag++;
    let period = lag;
    if (lag > 1 && lag < maxLag) {
      const left = differences[lag - 1];
      const middle = differences[lag];
      const right = differences[lag + 1];
      const denominator = 2 * (left - 2 * middle + right);
      if (Math.abs(denominator) > 1e-9) period += (left - right) / denominator;
    }
    const hz = sampleRate / period;
    return hz >= PITCH_MIN_HZ && hz <= PITCH_MAX_HZ ? hz : null;
  }
  return null;
}

function updatePitch(rms, samples) {
  const now = performance.now();
  // 每 80 毫秒检测一次，给星系绘制留出时间。
  if (now - lastPitchCheck < 80) return;
  lastPitchCheck = now;
  const detected = rms > 0.01
    ? detectPitch(samples, audioContext.sampleRate, pitchDifferences)
    : null;
  updateStringEffect(detected, rms, now);
  if (detected !== null) {
    pitchHz = detected;
    lastClearPitch = now;
    // 按对数映射：同样的音程，对应同样幅度的颜色变化。
    targetPitchWarmth = constrain(
      Math.log(detected / PITCH_MIN_HZ) / Math.log(PITCH_MAX_HZ / PITCH_MIN_HZ), 0, 1
    );
  } else if (now - lastClearPitch > 600) {
    pitchHz = null;
    // 安静或识别不清时，保留上次颜色，避免闪烁。
  }
}

function pitchToColor(warmth) {
  const position = Math.max(0, Math.min(1, warmth)) * (PITCH_COLORS.length - 1);
  const index = Math.min(PITCH_COLORS.length - 2, Math.floor(position));
  const blend = position - index;
  return PITCH_COLORS[index].map((channel, i) =>
    channel + (PITCH_COLORS[index + 1][i] - channel) * blend
  );
}

function createSoundControls() {
  const panel = document.createElement('div');
  panel.style.cssText = 'position:fixed;bottom:12px;left:12px;right:12px;z-index:2;box-sizing:border-box;max-width:650px;max-height:42vh;overflow:auto;padding:12px;border:1px solid #536078;border-radius:14px;background:#101624e8;color:white;font:14px system-ui,sans-serif;display:grid;gap:9px';
  const toolbar = document.createElement('div');
  toolbar.style.cssText = 'display:flex;gap:12px;align-items:center;flex-wrap:wrap';
  const controlStyle = 'max-width:100%;background:#182235;color:white;border:1px solid #79849c;border-radius:8px;padding:7px;font:inherit';
  micButton = document.createElement('button');
  micButton.textContent = '开启音频输入';
  micButton.style.cssText = controlStyle;
  micButton.onclick = toggleMicrophone;
  const capoLabel = document.createElement('label');
  capoLabel.textContent = '变调夹 ';
  const capoSelect = document.createElement('select');
  capoSelect.style.cssText = controlStyle;
  for (let fret = 0; fret <= 4; fret++) {
    capoSelect.add(new Option(fret === 0 ? '无' : fret + ' 品', fret));
  }
  capoSelect.onchange = () => {
    capoFret = Number(capoSelect.value);
    clearStringEffects();
  };
  capoLabel.append(capoSelect);
  toolbar.append(micButton, capoLabel);
  panel.append(toolbar);

  const channels = document.createElement('div');
  channels.style.cssText = 'display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr));gap:8px 16px';
  for (const [role, input] of Object.entries(audioInputs)) {
    const row = document.createElement('div');
    row.style.cssText = 'display:grid;gap:5px;min-width:0';
    const label = document.createElement('label');
    label.textContent = input.label + '输入';
    input.select = document.createElement('select');
    input.select.id = role + '-input';
    input.select.style.cssText = controlStyle + ';min-width:0;width:100%';
    input.select.add(new Option('开启后选择设备', ''));
    input.select.onchange = () => changeAudioInput(role);
    label.htmlFor = input.select.id;
    input.meter = document.createElement('meter');
    input.meter.min = 0;
    input.meter.max = 1;
    input.meter.high = 0.95;
    input.meter.optimum = 0.75;
    input.meter.value = 0;
    input.meter.style.cssText = 'width:100%;height:14px';
    input.meter.setAttribute('aria-label', input.label + '音量');
    row.append(label, input.select, input.meter);
    channels.append(row);
  }
  guitarStatus = document.createElement('span');
  guitarStatus.style.color = '#b9d4fc';
  toolbar.append(guitarStatus);
  soundStatus = document.createElement('span');
  soundStatus.textContent = '耳机麦收人声 · Mac 内建麦收吉他';
  soundStatus.setAttribute('role', 'status');
  panel.append(channels, soundStatus);
  document.body.append(panel);
  refreshInputChoices();
  navigator.mediaDevices?.addEventListener('devicechange', refreshInputChoices);
}

function usableAudioDevices(devices) {
  const inputs = devices.filter(device => device.kind === 'audioinput' && device.deviceId);
  const physical = inputs.filter(device => device.deviceId !== 'default' && device.deviceId !== 'communications');
  return physical.length ? physical : inputs.filter(device => device.deviceId !== 'communications');
}

function renderInputChoices(devices) {
  const inputs = usableAudioDevices(devices);
  const labeled = inputs.some(device => device.label);
  const { voice, guitar } = audioInputs;
  const builtIn = inputs.find(device => /macbook|imac|built[ -]?in|internal|内[建置]|內[建置]/i.test(device.label));
  const headset = inputs.find(device => /headset|headphones?|earbuds?|airpods|beats|耳[机機麦麥]/i.test(device.label));
  const defaults = {
    voice: headset?.deviceId ?? '',
    guitar: builtIn?.deviceId ?? (labeled && inputs.length === 1 && !headset ? inputs[0].deviceId : '')
  };
  for (const [role, input] of Object.entries(audioInputs)) {
    const selected = input.capture?.id ?? input.preferredId ?? defaults[role];
    input.select.replaceChildren(new Option(labeled ? '关闭此路' : '开启后选择设备', ''));
    if (labeled) {
      inputs.forEach((device, index) => {
        input.select.add(new Option(device.label || '麦克风 ' + (index + 1), device.deviceId));
      });
      if (selected && !inputs.some(device => device.deviceId === selected)) {
        input.select.add(new Option('所选设备不可用', selected));
      }
      input.select.value = selected;
    }
  }
  if (voice.select.value && voice.select.value === guitar.select.value) {
    // Keep the microphone already in use, or reserve the selected headset for vocals.
    if (guitar.capture) voice.select.value = '';
    else guitar.select.value = '';
  }
  updateBlockedOptions();
}

function updateBlockedOptions() {
  const { voice, guitar } = audioInputs;
  for (const [input, other] of [[voice, guitar], [guitar, voice]]) {
    for (const option of input.select.options) {
      option.disabled = Boolean(option.value && option.value === other.select.value);
    }
  }
}

async function refreshInputChoices() {
  if (!navigator.mediaDevices || micButton.disabled) return;
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    if (!micButton.disabled) renderInputChoices(devices);
  } catch (error) {
    console.error(error);
  }
}

function setAudioBusy(busy) {
  micButton.disabled = busy;
  for (const input of Object.values(audioInputs)) input.select.disabled = busy;
}

async function toggleMicrophone() {
  if (audioContext) {
    stopMicrophone();
    soundStatus.textContent = '音频输入已关闭';
    return;
  }
  setAudioBusy(true);
  let context;
  let permissionStream;
  try {
    const AudioEngine = window.AudioContext || window.webkitAudioContext;
    if (!navigator.mediaDevices?.getUserMedia || !AudioEngine) {
      soundStatus.textContent = '麦克风需要浏览器的 localhost 或 HTTPS 页面';
      return;
    }
    context = new AudioEngine();
    audioContext = context;
    soundStatus.textContent = '正在连接麦克风，请允许访问';
    await context.resume();
    let devices = await navigator.mediaDevices.enumerateDevices();
    if (!usableAudioDevices(devices).some(device => device.label)) {
      // Browsers can hide device names until the first permission grant.
      permissionStream = await requestStream(context);
      devices = await navigator.mediaDevices.enumerateDevices();
      permissionStream.getTracks().forEach(track => track.stop());
      permissionStream = null;
    }
    if (audioContext !== context) return;
    renderInputChoices(devices);
    const errors = [];
    for (const role of ['voice', 'guitar']) {
      const input = audioInputs[role];
      if (!input.select.value) continue;
      try {
        await connectAudioInput(role, input.select.value, context);
      } catch (error) {
        errors.push(input.label + '：' + audioInputError(error));
      }
      if (audioContext !== context) return;
    }
    micButton.textContent = '关闭音频输入';
    soundStatus.textContent = errors.length ? errors.join(' · ') : inputSummary();
  } catch (error) {
    if (audioContext === context) stopMicrophone();
    if (error.name !== 'AbortError') soundStatus.textContent = audioInputError(error);
  } finally {
    permissionStream?.getTracks().forEach(track => track.stop());
    setAudioBusy(false);
  }
}

async function requestStream(context, id) {
  if (audioContext !== context) throw new DOMException('Audio session ended', 'AbortError');
  const audio = { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 };
  if (id) audio.deviceId = { exact: id };
  const stream = await navigator.mediaDevices.getUserMedia({ audio });
  if (audioContext === context) return stream;
  stream.getTracks().forEach(track => track.stop());
  throw new DOMException('Audio session ended', 'AbortError');
}

async function connectAudioInput(role, id, context) {
  const input = audioInputs[role];
  const other = audioInputs[role === 'voice' ? 'guitar' : 'voice'];
  const stream = await requestStream(context, id);
  let source;
  try {
    const track = stream.getAudioTracks()[0];
    const actualId = track?.getSettings().deviceId || id;
    if (!track || track.readyState === 'ended') throw new DOMException('No live input', 'NotFoundError');
    if (other.capture && (other.capture.id === id || other.capture.actualId === actualId)) {
      throw new DOMException('Duplicate input', 'InvalidStateError');
    }
    const analyser = context.createAnalyser();
    analyser.fftSize = role === 'guitar' ? 4096 : 1024;
    analyser.smoothingTimeConstant = 0.25;
    source = context.createMediaStreamSource(stream);
    source.connect(analyser);
    const capture = { id, actualId, stream, track, source, analyser, samples: new Float32Array(analyser.fftSize) };
    disconnectAudioInput(role);
    input.capture = capture;
    if (role === 'guitar') {
      strumSpectrum = new Float32Array(analyser.frequencyBinCount);
      previousSpectrum = new Float32Array(analyser.frequencyBinCount).fill(-85);
      pitchDifferences = new Float32Array(analyser.fftSize / 2);
    }
    track.addEventListener('ended', () => {
      if (input.capture !== capture) return;
      disconnectAudioInput(role);
      soundStatus.textContent = input.label + '设备已断开，可换一支麦克风或重新开启输入';
    }, { once: true });
  } catch (error) {
    source?.disconnect();
    stream.getTracks().forEach(track => track.stop());
    throw error;
  }
}

async function changeAudioInput(role) {
  const input = audioInputs[role];
  const id = input.select.value;
  updateBlockedOptions();
  if (!audioContext) {
    input.preferredId = id;
    return;
  }
  const context = audioContext;
  setAudioBusy(true);
  try {
    if (id) await connectAudioInput(role, id, context);
    else disconnectAudioInput(role);
    if (audioContext !== context) return;
    input.preferredId = id;
    soundStatus.textContent = inputSummary();
  } catch (error) {
    if (audioContext !== context) return;
    input.select.value = input.capture?.id ?? '';
    soundStatus.textContent = input.label + '：' + audioInputError(error);
  } finally {
    updateBlockedOptions();
    setAudioBusy(false);
  }
}

function inputSummary() {
  const connected = Object.values(audioInputs).filter(input => input.capture).length;
  if (connected === 2) return '双路已连接 · 分别试唱和扫弦，比较两条音量表';
  if (connected === 1) return '已连接一路 · 可从另一栏选择第二支麦克风';
  return '请选择输入设备';
}

function audioInputError(error) {
  if (error.name === 'NotAllowedError') return '麦克风未获授权，请允许后重试';
  if (error.name === 'InvalidStateError') return '两路请选择不同的麦克风';
  if (error.name === 'NotReadableError') return '无法连接这支麦克风，请检查设备后重试';
  if (error.name === 'NotFoundError' || error.name === 'OverconstrainedError') return '找不到这支麦克风，请重新选择';
  return '无法开启麦克风，请在普通浏览器的 localhost 页面重试';
}

function disconnectAudioInput(role) {
  const input = audioInputs[role];
  const capture = input.capture;
  input.capture = null;
  capture?.source.disconnect();
  capture?.stream.getTracks().forEach(track => track.stop());
  input.level = 0;
  if (input.meter) input.meter.value = 0;
  if (role === 'voice') return;

  pitchDifferences = null;
  strumSpectrum = previousSpectrum = null;
  for (const band of guitarBands) band.level = 0;
  strumPrimed = false;
  strumLevel = 0;
  lastStrum = -Infinity;
  clearStringEffects();
  pitchHz = null;
  lastPitchCheck = lastClearPitch = -Infinity;
}

function stopMicrophone() {
  const context = audioContext;
  audioContext = null;
  for (const role of Object.keys(audioInputs)) disconnectAudioInput(role);
  if (context && context.state !== 'closed') context.close().catch(() => {});
  if (micButton) micButton.textContent = '开启音频输入';
}

window.addEventListener('pagehide', stopMicrophone);

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
  center_X = width / 2;
  center_Y = height / 2;
  paintSky();
}
