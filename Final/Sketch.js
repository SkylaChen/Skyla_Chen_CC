// Forked From: https://openprocessing.org/sketch/440556
// 吉他驱动星系呼吸和分裂，两路输入各自显示音量。
const iterationCount = 28000;
let center_X, center_Y;
const distantStars = [];
const galaxyStars = [];
const galaxyDust = [];
let starLayer, starLayerContext, starImage;
const GALAXY_ARM_COUNT = 4;
const CENTRAL_BAR_STARS = 2700;
const ARM_START = 0.145;
let soundExpansion = 0;
let audioContext, micButton, soundStatus, guitarStatus;
let lastMeterUpdate = -Infinity;
const audioInputs = {
  voice: { label: '人声', level: 0 },
  guitar: { label: '吉他', level: 0 }
};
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
let essentia, onsetMagnitudes, previousAttackDb;
let calibration, strumProfile, calibrationButton, calibrationStatus;
const CALIBRATION_MS = { voice: 4500, guitar: 5500 };
const SCATTER_MS = 1150;
const FORM_GALAXIES_MS = 2150;
const MERGE_MS = 6400;
const SPLIT_COLORS = [
  [160, 181, 220], [151, 190, 189], [223, 209, 176],
  [221, 180, 155], [212, 170, 189], [180, 169, 209]
];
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
  prepareStarLayer();
  for (let i = 0; i < 650; i++) {
    distantStars.push({ x: random(), y: random(), size: 0.8 + 2.1 * random() ** 6, alpha: random(28, 112) });
  }
  for (let i = 0; i < 125; i++) {
    quasarDisk.push({ angle: random(TWO_PI), radius: random(0.6, 3.5), size: 0.85 + random() ** 2 * 1.35 });
  }
  for (let i = 0; i < iterationCount; i++) {
    const inBar = i < CENTRAL_BAR_STARS;
    const arm = (i + GALAXY_ARM_COUNT - CENTRAL_BAR_STARS % GALAXY_ARM_COUNT) % GALAXY_ARM_COUNT;
    const majorArm = arm % 2 === 0;
    // The disc is populated at every azimuth; the arms add denser ridges within it.
    const diffuse = !inBar && random() < 0.38;
    const radius = inBar ? 0 : diffuse ? sampleDiscRadius()
      : lerp(ARM_START, majorArm ? 1.08 : 0.97, random() ** 0.92);
    const armWidth = (majorArm ? 0.16 : 0.14) * (0.7 + radius);
    const bend = (noise(arm * 4 + 10, radius * 3) - 0.5) * 0.42;
    const armOffset = diffuse ? random(TWO_PI) : arm * TWO_PI / GALAXY_ARM_COUNT
      + bend + randomGaussian(0, armWidth);
    const armClump = 0.74 + 0.26 * noise(radius * 15, arm * 2.5);
    const edgeFade = 1 - 0.68 * easeSplit((radius - 0.71) / 0.47);
    const knot = !inBar && !diffuse && radius > 0.25 && random() < 0.024;
    const color = inBar ? [255, 226, 181] : diffuse ? [234, 211, 184]
      : knot ? [251, 132, 178] : [random(167, 218), random(192, 228), 251];
    galaxyStars.push({
      radius,
      angle: armOffset,
      inBar,
      diffuse,
      barX: inBar ? constrain(randomGaussian(0, 0.068), -ARM_START, ARM_START) : 0,
      barY: inBar ? constrain(randomGaussian(0, 0.023), -0.06, 0.06) : 0,
      depth: random(),
      size: knot ? random(1.7, 2.9) : 0.75 + 2.3 * random() ** 6,
      brightness: edgeFade * (inBar ? random(32, 76) : diffuse ? random(24, 72)
        : knot ? random(105, 175) : random(48, 132) * armClump * (majorArm ? 1 : 0.91)),
      color,
      knot,
      phase: random(TWO_PI),
      flickerRate: random(0.35, 1.2)
    });
  }
  for (let i = 0; i < 6300; i++) {
    const radius = random(0.12, 0.99);
    const angle = (i % GALAXY_ARM_COUNT) * TWO_PI / GALAXY_ARM_COUNT
      + spiralWinding(radius) - 0.17 + randomGaussian(0, 0.17);
    galaxyDust.push({ x: cos(angle) * radius, y: sin(angle) * radius, shade: random(0.78, 0.94) });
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
  return 1.62 * Math.PI * Math.log1p(8 * radius) / Math.log(9);
}

function prepareStarLayer() {
  if (!starLayer) starLayer = document.createElement('canvas');
  starLayer.width = width;
  starLayer.height = height;
  starLayerContext = starLayer.getContext('2d');
  starImage = starLayerContext.createImageData(width, height);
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
  const now = performance.now();
  starImage.data.fill(0);
  const corePulse = stringPulse(6, now);
  const [bass, middle, treble] = guitarBands.map(band => band.level);
  const galaxySize = min(width, height) * (0.31 + soundExpansion * 0.11);
  const splitAge = galaxySplit ? performance.now() - galaxySplit.startedAt : 0;
  const splitDuration = SCATTER_MS + FORM_GALAXIES_MS;
  const formProgress = easeSplit(splitAge / splitDuration);
  if (galaxySplit && formProgress === 1) {
    // Let quieter playing bring the clusters home faster. Loud playing pauses the merge.
    const quiet = 1 - constrain((soundExpansion - 0.025) / 0.23, 0, 1);
    galaxySplit.merge += min(deltaTime, 100) * quiet / MERGE_MS;
    if (galaxySplit.merge >= 1) galaxySplit = null;
  }
  const mergeProgress = galaxySplit ? easeSplit(galaxySplit.merge) : 0;
  const rotation = 0.34;
  const barCos = cos(rotation);
  const barSin = sin(rotation);
  const splitOpacity = galaxySplit ? formProgress * (1 - mergeProgress) : 0;
  for (let i = 0; i < iterationCount; i++) {
    const particle = galaxyStars[i];
    const r = particle.radius * galaxySize;
    const a = particle.angle + spiralWinding(particle.radius);
    const diskX = particle.inBar ? particle.barX * galaxySize : cos(a) * r;
    const diskY = (particle.inBar ? particle.barY * galaxySize : sin(a) * r) * 0.59;
    const x = center_X + diskX * barCos - diskY * barSin;
    const y = center_Y + diskX * barSin + diskY * barCos;
    const perspective = lerp(0.66, 1.53, particle.depth ** 1.25);
    const tint = particle.color;
    const colorResponse = particle.inBar || particle.diffuse || particle.knot ? 0 : 0.27;
    const coreLight = corePulse * (1 - particle.radius) ** 2;
    const bassLight = bass * (1 - particle.radius) ** 2 * 72;
    const midLight = middle * 45 * particle.radius * (particle.diffuse ? 0.37 : 1);
    const trebleLight = i % 11 === 0 ? treble * 78 : 0;
    const depthLight = lerp(0.62, 1, particle.depth);
    const twinkle = 0.91 + 0.09 * Math.sin(now / 1000 * particle.flickerRate + particle.phase);
    const brightness = min(255, (particle.brightness + 55 * coreLight
      + bassLight * 0.47 + midLight * 0.43 + trebleLight * 0.4) * depthLight * twinkle);
    const size = particle.size * perspective;
    drawGalaxyPoint(x, y, tint, mainColor, colorResponse, brightness * (1 - splitOpacity), size);
    // Both groups are drawn in place. A dissolve avoids any streaks or ejected stars.
    if (splitOpacity > 0) {
      const star = galaxySplit.stars[i];
      const cluster = galaxySplit.clusters[star.cluster];
      const radius = cluster.size * min(width, height) * star.radius;
      const angle = star.angle + spiralWinding(star.radius);
      const targetX = cluster.x * width + cos(angle) * radius;
      const targetY = cluster.y * height + sin(angle) * radius * 0.65;
      drawGalaxyPoint(targetX, targetY, star.color, star.color, 0,
        min(255, brightness + 23 * depthLight) * splitOpacity, size * 1.1);
    }
  }
  if (splitOpacity < 1) shadeDustLanes(galaxySize, barCos, barSin, 1 - splitOpacity);
  starLayerContext.putImageData(starImage, 0, 0);
  drawingContext.save();
  drawingContext.globalCompositeOperation = 'lighter';
  drawingContext.drawImage(starLayer, 0, 0);
  drawingContext.restore();
  if (!galaxySplit) drawQuasar();
}

function drawGalaxyPoint(x, y, tint, audioTint, mix, alpha, size) {
  if (alpha < 1 || x < 1 || x >= width - 1 || y < 1 || y >= height - 1) return;
  const scale = alpha / 255;
  const red = (tint[0] + (audioTint[0] - tint[0]) * mix) * scale;
  const green = (tint[1] + (audioTint[1] - tint[1]) * mix) * scale;
  const blue = (tint[2] + (audioTint[2] - tint[2]) * mix) * scale;
  const offset = ((y | 0) * width + (x | 0)) * 4;
  addStarPixel(offset, red, green, blue, Math.min(1, size));
  if (size > 1.55) {
    const extra = Math.min(0.58, (size - 1.55) * 0.38);
    addStarPixel(offset - 4, red, green, blue, extra);
    addStarPixel(offset + 4, red, green, blue, extra);
    addStarPixel(offset - width * 4, red, green, blue, extra);
    addStarPixel(offset + width * 4, red, green, blue, extra);
  }
}

function addStarPixel(index, red, green, blue, weight) {
  const pixels = starImage.data;
  pixels[index] += red * weight;
  pixels[index + 1] += green * weight;
  pixels[index + 2] += blue * weight;
  pixels[index + 3] = 255;
}

function shadeDustLanes(size, cosRotation, sinRotation, opacity) {
  const pixels = starImage.data;
  for (const grain of galaxyDust) {
    const gx = grain.x * size;
    const gy = grain.y * size * 0.59;
    const x = Math.floor(center_X + gx * cosRotation - gy * sinRotation);
    const y = Math.floor(center_Y + gx * sinRotation + gy * cosRotation);
    if (x < 0 || x >= width - 1 || y < 0 || y >= height - 1) continue;
    const index = 4 * (y * width + x);
    const shade = 1 - (1 - grain.shade) * opacity;
    for (let row = 0; row < 2; row++) {
      for (let column = 0; column < 2; column++) {
        const offset = index + 4 * (row * width + column);
        pixels[offset] *= shade;
        pixels[offset + 1] *= shade;
        pixels[offset + 2] *= shade;
      }
    }
  }
}

function drawQuasar() {
  const span = min(width, height);
  const coreRadius = constrain(span * 0.011, 4, 11);
  const ctx = drawingContext;
  ctx.save();
  ctx.translate(center_X, center_Y);
  ctx.rotate(-0.62);
  for (const grain of quasarDisk) {
    const angle = grain.angle;
    ctx.fillStyle = 'rgba(248, 232, 203,' + Math.min(1, 0.65 / grain.radius) + ')';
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
      size: random(0.10, 0.19)
    };
  });
  const colorSeed = random(100, 10000);
  const stars = Array.from({ length: iterationCount }, (_, i) => {
    const particle = galaxyStars[i];
    const azimuth = particle.inBar ? random(TWO_PI) : particle.angle + spiralWinding(particle.radius) + 0.34;
    const sector = Math.round((azimuth - spreadDirection) * count / TWO_PI);
    const index = ((sector % count) + count) % count;
    return {
      cluster: index,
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
  const guitarTarget = constrain((guitarRms - 0.008) * SOUND_SENSITIVITY, 0, 1);
  soundExpansion = smoothAudioLevel(soundExpansion, guitarTarget, 1.6, 0.85);

  if (guitar.capture && audioContext?.state === 'running') {
    const { analyser, samples } = guitar.capture;
    const hzPerBin = audioContext.sampleRate / analyser.fftSize;
    analyser.getFloatFrequencyData(strumSpectrum);
    updateGuitarBands(guitarRms, hzPerBin);
    updateStrum(guitarRms, voiceRms, now, hzPerBin);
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

function updateStrum(rms, voiceRms, now, hzPerBin) {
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
  const attackDb = essentia ? measureStrumAttack() : 0;
  updateCalibration(rms, voiceRms, attackDb, now);
  if (!calibration && strumPrimed && rms > Math.max(0.027, strumLevel * 1.5 + 0.009)
    && activeBands >= 3 && now - lastStrum > 210) {
    lastStrum = now;
  }
  if (!calibration && strumProfile && essentia && strumPrimed
    && now - strumProfile.lastSplit > 660
    && isCalibratedStrum(strumProfile, rms, voiceRms, attackDb, activeBands)
    && !galaxySplit) {
    splitGalaxy(now);
    strumProfile.lastSplit = now;
    lastStrum = now;
    clearStringEffects();
  }
  strumLevel = strumPrimed ? lerp(strumLevel, rms, 0.14) : rms;
  strumPrimed = true;
}

// HFC measures the bright attack of a pluck. Use the rise, not the sustained energy.
function measureStrumAttack() {
  if (onsetMagnitudes?.length !== strumSpectrum.length + 1) {
    onsetMagnitudes = new Float32Array(strumSpectrum.length + 1);
  }
  for (let i = 0; i < strumSpectrum.length; i++) {
    onsetMagnitudes[i] = strumSpectrum[i] > -95 ? 10 ** (strumSpectrum[i] / 20) : 0;
  }
  let spectrum;
  try {
    spectrum = essentia.arrayToVector(onsetMagnitudes);
    const { hfc } = essentia.HFC(spectrum, audioContext.sampleRate);
    if (!Number.isFinite(hfc)) throw new Error('Invalid HFC measurement');
    const db = 10 * Math.log10(Math.max(1e-9, hfc));
    const rise = previousAttackDb === undefined ? 0 : Math.max(0, db - previousAttackDb);
    previousAttackDb = db;
    return rise;
  } catch (error) {
    essentia = null;
    resetStrumCalibration('Essentia 起音检测不可用，分裂已暂停');
    console.error(error);
    return 0;
  } finally {
    spectrum?.delete();
  }
}

function percentile(values, fraction) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) * fraction)];
}

function buildStrumProfile(voiceFrames, guitarFrames) {
  const sung = voiceFrames.filter(frame => frame.voice > 0.012);
  const attacks = guitarFrames.filter(frame => frame.guitar > 0.021 && frame.attack > 1.2);
  if (sung.length < 8 || attacks.length < 3) return null;
  const leak = percentile(sung.map(frame => frame.guitar / frame.voice), 0.90);
  const residual = frame => frame.guitar - leak * frame.voice;
  const voicePeak = percentile(voiceFrames.map(residual), 0.97);
  const guitarAttack = percentile(attacks.map(residual), 0.76);
  if (guitarAttack < Math.max(0.022, voicePeak * 1.6 + 0.009)) return null;
  return {
    leak,
    floor: Math.max(0.018, voicePeak * 1.3 + 0.006, guitarAttack * 0.44),
    attack: Math.max(1.8, percentile(attacks.map(frame => frame.attack), 0.35) * 0.65),
    lastSplit: -Infinity
  };
}

function isCalibratedStrum(profile, guitar, voice, attack, bands) {
  return guitar - profile.leak * voice >= profile.floor && attack >= profile.attack && bands >= 2;
}

async function calibrateStrum() {
  if (!audioInputs.voice.capture || !audioInputs.guitar.capture) {
    calibrationStatus.textContent = '请先连接人声和吉他两支麦克风';
    return;
  }
  if (calibration?.stage === 'wait') {
    beginCalibrationStage('guitar', calibration.voiceFrames);
    return;
  }
  resetStrumCalibration('正在加载 Essentia…');
  const loading = { stage: 'loading' };
  calibration = loading;
  calibrationButton.disabled = true;
  try {
    if (!essentia) {
      let wasm = globalThis.EssentiaWASM;
      if (typeof wasm === 'function') wasm = wasm();
      wasm = await (wasm?.ready ?? wasm);
      if (!wasm || typeof globalThis.Essentia !== 'function') throw new Error('Essentia unavailable');
      essentia = new globalThis.Essentia(wasm);
      // Check that the WASM bindings are initialized before starting the calibration clock.
      const probe = essentia.arrayToVector(new Float32Array(17));
      try { essentia.HFC(probe, audioContext?.sampleRate ?? 48000); }
      finally { probe.delete(); }
    }
    if (calibration === loading) beginCalibrationStage('voice');
  } catch (error) {
    essentia = null;
    if (calibration === loading) resetStrumCalibration('Essentia 未加载完成，稍后可重新校准');
    console.error(error);
  }
}

function beginCalibrationStage(stage, voiceFrames = []) {
  calibration = { stage, until: performance.now() + CALIBRATION_MS[stage], frames: [], voiceFrames };
  calibrationButton.disabled = true;
  calibrationStatus.textContent = stage === 'voice' ? '只唱，不弹琴（约 5 秒）' : '只弹，不唱，间隔扫弦几次（约 5 秒）';
}

function updateCalibration(guitar, voice, attack, now) {
  if (!calibration || !CALIBRATION_MS[calibration.stage]) return;
  const { stage, until, frames, voiceFrames } = calibration;
  frames.push({ guitar, voice, attack });
  if (now < until) return;
  if (stage === 'voice') {
    calibration = { stage: 'wait', voiceFrames: frames };
    calibrationButton.disabled = false;
    calibrationButton.textContent = '开始只弹校准';
    calibrationStatus.textContent = '人声已采样。准备好后，点击开始只弹校准';
    return;
  }
  const profile = buildStrumProfile(voiceFrames, frames);
  resetStrumCalibration(profile
    ? '已校准。试唱一句，再试边唱边重扫弦'
    : '两路差异不足，分裂保持关闭。调整麦克风位置后重试');
  strumProfile = profile;
  if (profile) calibrationButton.textContent = '重新校准';
}

function resetStrumCalibration(message = '先校准双麦，再启用重扫弦分裂') {
  calibration = strumProfile = null;
  previousAttackDb = undefined;
  if (!calibrationButton) return;
  calibrationButton.disabled = false;
  calibrationButton.textContent = '校准重扫弦';
  calibrationStatus.textContent = message;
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
  calibrationButton = document.createElement('button');
  calibrationButton.style.cssText = controlStyle;
  calibrationButton.textContent = '校准重扫弦';
  calibrationButton.onclick = calibrateStrum;
  toolbar.append(calibrationButton);
  calibrationStatus = document.createElement('span');
  calibrationStatus.setAttribute('role', 'status');
  calibrationStatus.textContent = '先校准双麦，再启用重扫弦分裂';
  panel.append(channels, soundStatus, calibrationStatus);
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
  if (capture) resetStrumCalibration();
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
  prepareStarLayer();
  center_X = width / 2;
  center_Y = height / 2;
  paintSky();
}
