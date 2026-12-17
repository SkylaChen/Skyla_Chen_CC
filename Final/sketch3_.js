import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.136.0/build/three.module.js';
import { sampleAudio } from './sketch3-audio.js';

// Sketch 3: guitar spins and twists the galaxy; voice animates the accretion disk, jets and shockwaves.
const ARM_COUNT = 4;
const GALAXY_COUNT = 72000;
const MAX_DISK_PARTICLES = 7000;
const MAX_JET_PARTICLES = 9800;
const JET_POINT_SCALE = 1.2; // Overall size of the spray particles.
const JET_SPREAD_SCALE = 0.55; // Lower values keep the spray nearer the vertical axis.
// 声音映射到粒子颜色时使用的音高范围。
const COOL_PITCH_HZ = 95;
const WARM_PITCH_HZ = 500;


const WAVE_COUNT = 3; // 同时存在的冲击波环数量（需与着色器里的数组长度一致）
const VOICE_ONSET_THRESHOLD = 0.24; // 人声突然变响多少会触发一圈冲击波（越小越灵敏）
const PITCH_JUMP_OCTAVES = 0.25; // 音高变化超过这个八度数（0.25≈3个半音）也触发冲击波
const SUSTAIN_WAVE_MS = 1400; // 持续大声唱时，每隔多久自动再来一圈
const STRUM_WAVE_COOLDOWN_MS = 170; // 扫弦冲击波的最短间隔
const TWIST_SPRING = 16; // 星系旋臂扭转的弹簧硬度
const TWIST_DAMPING = 2.6; // 越小，扫弦后旋臂晃得越久
const CAMERA_SHAKE = 0.5; // 扫弦时镜头抖动强度，0 为关闭

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setClearColor(0x000000, 1);
document.body.prepend(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(48, window.innerWidth / window.innerHeight, 0.1, 180);
camera.position.set(0, 6.8, 15.5);
camera.lookAt(0, 0, 0);

const galaxy = new THREE.Group();
scene.add(galaxy);

// 音高色谱：低音蓝 → 青 → 金 → 红橙。每个喷流粒子出生时带上当时的颜色，旋律会在喷流里留下彩色轨迹。
const PITCH_STOPS = [
  new THREE.Color(0.30, 0.52, 1.0),
  new THREE.Color(0.18, 0.92, 0.86),
  new THREE.Color(1.0, 0.82, 0.42),
  new THREE.Color(1.0, 0.30, 0.34)
];
function pitchColor(warmth, target) {
  const position = Math.max(0, Math.min(1, warmth)) * (PITCH_STOPS.length - 1);
  const index = Math.min(PITCH_STOPS.length - 2, Math.floor(position));
  return target.copy(PITCH_STOPS[index]).lerp(PITCH_STOPS[index + 1], position - index);
}

const pointVertex = `
  attribute float aSize;
  varying vec3 vColor;
  varying float vFade;
  uniform float uSizeScale;
  uniform float uOuterWarmth;
  uniform float uStrum;
  uniform float uStrumPhase;
  uniform float uTwist;
  uniform float uPitchMix;
  uniform vec3 uPitchTint;
  uniform vec2 uWave[${WAVE_COUNT}];
  uniform vec3 uWaveColor[${WAVE_COUNT}];
  void main() {
    float radius = length(position.xz);
    float angle = atan(position.z, position.x);
    float outer = smoothstep(2.4, 6.7, radius);

    vec3 base = mix(color, color * vec3(1.85, 1.08, 0.5) + vec3(0.11, 0.025, 0.0), uOuterWarmth * outer);
    // 人声音高把整个星系染向当前音高的颜色，保持原有明暗层次。
    base = mix(base, base * uPitchTint * 1.6 + uPitchTint * dot(base, vec3(0.33)) * 0.6, uPitchMix);

    vec3 pointPosition = position;
    float twisted = angle;
    if (abs(uTwist) > 0.0001) {
      // 越靠外扭得越多，旋臂像被拧紧或松开。
      twisted = angle + uTwist * smoothstep(0.6, 7.0, radius);
      pointPosition.x = cos(twisted) * radius;
      pointPosition.z = sin(twisted) * radius;
    }
    pointPosition.y += uStrum * outer * 3.8 * sin(radius * 1.25 + twisted * 2.0 - uStrumPhase);

    float lift = 0.0;
    vec3 glow = vec3(0.0);
    for (int i = 0; i < ${WAVE_COUNT}; i++) {
      float d = radius - uWave[i].x;
      float band = exp(-d * d * 2.2) * uWave[i].y;
      lift += band;
      glow += uWaveColor[i] * band;
    }
    pointPosition.y += lift * (0.8 + 0.5 * sin(twisted * 3.0 + uStrumPhase));
    vColor = base + glow * 1.6;

    vec4 viewPosition = modelViewMatrix * vec4(pointPosition, 1.0);
    gl_Position = projectionMatrix * viewPosition;
    float boost = 1.0 + (glow.r + glow.g + glow.b) * 0.45;
    gl_PointSize = clamp(aSize * uSizeScale * boost * (27.0 / max(1.0, -viewPosition.z)), 1.0, 5.0);
    vFade = 1.0 - smoothstep(35.0, 95.0, -viewPosition.z);
  }
`;
const pointFragment = `
  varying vec3 vColor;
  varying float vFade;
  uniform float uOpacity;
  uniform vec3 uTint;
  void main() {
    float r = length(gl_PointCoord - vec2(0.5));
    float edge = 1.0 - smoothstep(0.22, 0.5, r);
    float alpha = edge * uOpacity * vFade;
    gl_FragColor = vec4(vColor * uTint, alpha);
  }
`;

// 星系主体和尘埃共用这组 uniform，所以扭转、染色和冲击波对两者一致。
const galaxyUniforms = {
  uOuterWarmth: { value: 0 },
  uStrum: { value: 0 },
  uStrumPhase: { value: 0 },
  uTwist: { value: 0 },
  uPitchMix: { value: 0 },
  uPitchTint: { value: new THREE.Color(1, 1, 1) },
  uWave: { value: Array.from({ length: WAVE_COUNT }, () => new THREE.Vector2(0, 0)) },
  uWaveColor: { value: Array.from({ length: WAVE_COUNT }, () => new THREE.Color(0, 0, 0)) }
};

function pointMaterial({ sizeScale = 1, opacity = 1, tint = new THREE.Color(1, 1, 1), depthTest = true, shared = {} } = {}) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uSizeScale: { value: sizeScale },
      uOuterWarmth: { value: 0 },
      uStrum: { value: 0 },
      uStrumPhase: { value: 0 },
      uTwist: { value: 0 },
      uPitchMix: { value: 0 },
      uPitchTint: { value: new THREE.Color(1, 1, 1) },
      uWave: { value: Array.from({ length: WAVE_COUNT }, () => new THREE.Vector2(0, 0)) },
      uWaveColor: { value: Array.from({ length: WAVE_COUNT }, () => new THREE.Color(0, 0, 0)) },
      uOpacity: { value: opacity },
      uTint: { value: tint },
      ...shared
    },
    vertexShader: pointVertex,
    fragmentShader: pointFragment,
    transparent: true,
    depthWrite: false,
    depthTest,
    blending: THREE.AdditiveBlending,
    vertexColors: true
  });
}

function makeGalaxy() {
  const positions = new Float32Array(GALAXY_COUNT * 3);
  const colors = new Float32Array(GALAXY_COUNT * 3);
  const sizes = new Float32Array(GALAXY_COUNT);
  const inner = new THREE.Color('#ffb16f');
  const outer = new THREE.Color('#355bba');
  const blue = new THREE.Color('#a8d8ff');
  const blush = new THREE.Color('#ff9ab7');

  for (let i = 0; i < GALAXY_COUNT; i++) {
    const i3 = i * 3;
    const arm = i % ARM_COUNT;
    const radius = 0.84 + Math.pow(Math.random(), 1.21) * 6.36;
    const spin = radius * 0.72;
    const armAngle = arm / ARM_COUNT * Math.PI * 2;
    const randomness = 0.22 + radius * 0.055;
    const displacement = () => (Math.random() < 0.5 ? -1 : 1)
      * Math.pow(Math.random(), 3.2) * randomness * radius;
    const diffuseStar = Math.random() < 0.36;
    const angle = diffuseStar
      ? Math.random() * Math.PI * 2
      : armAngle + spin + displacement() / Math.max(1.1, radius);

    positions[i3] = Math.cos(angle) * radius + displacement();
    positions[i3 + 1] = displacement() * 0.13;
    positions[i3 + 2] = Math.sin(angle) * radius + displacement();

    const radial = THREE.MathUtils.clamp(radius / 7.2, 0, 1);
    const color = inner.clone().lerp(outer, Math.pow(radial, 0.78));
    if (Math.random() < (diffuseStar ? 0.06 : 0.13)) color.lerp(blue, Math.random() * 0.7);
    if (radius > 1.7 && Math.random() < 0.009) color.lerp(blush, 0.75);
    const centralFade = THREE.MathUtils.smoothstep(radius, 0.84, 2.45);
    const brightness = (0.48 + Math.random() * 0.82) * (0.42 + 0.58 * centralFade);
    colors[i3] = color.r * brightness;
    colors[i3 + 1] = color.g * brightness;
    colors[i3 + 2] = color.b * brightness;
    sizes[i] = (1.25 + Math.pow(Math.random(), 5) * 1.95) * (0.8 + 0.2 * centralFade);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  const stars = new THREE.Points(geometry, pointMaterial({ opacity: 0.77, shared: galaxyUniforms }));
  galaxy.add(stars);

  // Dim particles give the gaps between the brighter stars a little texture.
  const dustCount = 6200;
  const dustPositions = new Float32Array(dustCount * 3);
  const dustColors = new Float32Array(dustCount * 3);
  const dustSizes = new Float32Array(dustCount);
  for (let i = 0; i < dustCount; i++) {
    const i3 = i * 3;
    const radius = 1.1 + Math.random() * 5.8;
    const arm = Math.floor(Math.random() * ARM_COUNT);
    const angle = arm / ARM_COUNT * Math.PI * 2 + radius * 0.72 + (Math.random() - 0.5) * 0.2;
    dustPositions[i3] = Math.cos(angle) * radius;
    dustPositions[i3 + 1] = (Math.random() - 0.5) * 0.05;
    dustPositions[i3 + 2] = Math.sin(angle) * radius;
    const darkness = 0.012 + Math.random() * 0.035;
    dustColors[i3] = darkness;
    dustColors[i3 + 1] = darkness * 0.75;
    dustColors[i3 + 2] = darkness * 0.62;
    dustSizes[i] = 3.5 + Math.random() * 8;
  }
  const dustGeometry = new THREE.BufferGeometry();
  dustGeometry.setAttribute('position', new THREE.BufferAttribute(dustPositions, 3));
  dustGeometry.setAttribute('color', new THREE.BufferAttribute(dustColors, 3));
  dustGeometry.setAttribute('aSize', new THREE.BufferAttribute(dustSizes, 1));
  const dust = new THREE.Points(dustGeometry, pointMaterial({ sizeScale: 0.4, opacity: 0.55, shared: galaxyUniforms }));
  dust.renderOrder = 1;
  galaxy.add(dust);
  return stars.material;
}

const galaxyMaterial = makeGalaxy();

// Distant pinprick stars add depth beyond the galaxy disk. They now breathe and tint with the voice.
const backgroundMaterial = pointMaterial({ sizeScale: 1, opacity: 0.72 });
const backgroundStars = (() => {
  const count = 2400;
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const i3 = i * 3;
    const angle = Math.random() * Math.PI * 2;
    const radius = 14 + Math.random() * 70;
    positions[i3] = Math.cos(angle) * radius;
    positions[i3 + 1] = (Math.random() - 0.5) * 65;
    positions[i3 + 2] = Math.sin(angle) * radius;
    const light = 0.25 + Math.random() * 0.58;
    colors[i3] = light * 0.75;
    colors[i3 + 1] = light * 0.84;
    colors[i3 + 2] = light;
    sizes[i] = 0.7 + Math.random() * 1.2;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  const points = new THREE.Points(geometry, backgroundMaterial);
  scene.add(points);
  return points;
})();

const blackHole = new THREE.Mesh(
  new THREE.SphereGeometry(0.39, 48, 32),
  new THREE.MeshBasicMaterial({ color: 0x000000 })
);
scene.add(blackHole);

// 黑洞周围的光晕：随人声变大，颜色跟着音高走。
function makeGlowTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(0.18, 'rgba(255,255,255,0.55)');
  gradient.addColorStop(0.5, 'rgba(255,255,255,0.12)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(canvas);
}
const coreGlow = new THREE.Sprite(new THREE.SpriteMaterial({
  map: makeGlowTexture(), transparent: true, depthWrite: false,
  blending: THREE.AdditiveBlending, opacity: 0.1
}));
scene.add(coreGlow);

const accretion = new THREE.Group();
accretion.rotation.x = 0.29;
scene.add(accretion);
const diskPositions = new Float32Array(MAX_DISK_PARTICLES * 3);
const diskColors = new Float32Array(MAX_DISK_PARTICLES * 3);
const diskSizes = new Float32Array(MAX_DISK_PARTICLES);
for (let i = 0; i < MAX_DISK_PARTICLES; i++) {
  const i3 = i * 3;
  const radius = 0.43 + Math.random() * 0.8;
  const angle = Math.random() < 0.56
    ? (i % 3) * Math.PI * 2 / 3 + (radius - 0.43) * 5 + (Math.random() - 0.5) * 0.8
    : Math.random() * Math.PI * 2;
  diskPositions[i3] = Math.cos(angle) * radius;
  diskPositions[i3 + 1] = (Math.random() - 0.5) * 0.035;
  diskPositions[i3 + 2] = Math.sin(angle) * radius;
  const heat = 1 - (radius - 0.43) / 0.8;
  const light = 0.24 + heat * 0.68;
  diskColors.fill(light, i3, i3 + 3);
  diskSizes[i] = 0.75 + Math.pow(Math.random(), 3) * 1.65;
}
const diskGeometry = new THREE.BufferGeometry();
diskGeometry.setAttribute('position', new THREE.BufferAttribute(diskPositions, 3));
diskGeometry.setAttribute('color', new THREE.BufferAttribute(diskColors, 3));
diskGeometry.setAttribute('aSize', new THREE.BufferAttribute(diskSizes, 1));
const diskMaterial = pointMaterial({ opacity: 0.44 });
const diskPoints = new THREE.Points(diskGeometry, diskMaterial);
accretion.add(diskPoints);

// Particles launch from both poles and fan outward as they rise and fall.
const jetPositions = new Float32Array(MAX_JET_PARTICLES * 3);
const jetColors = new Float32Array(MAX_JET_PARTICLES * 3);
const jetSizes = new Float32Array(MAX_JET_PARTICLES);
const jetParticles = Array.from({ length: MAX_JET_PARTICLES }, () => ({
  age: 0, life: 1, direction: 1, angle: 0, spread: 0, height: 0, size: 1, light: 1, r: 1, g: 1, b: 1
}));
let activeJets = 0;
let jetEmission = 0;
let jetDirection = 1;
const jetGeometry = new THREE.BufferGeometry();
jetGeometry.setAttribute('position', new THREE.BufferAttribute(jetPositions, 3).setUsage(THREE.DynamicDrawUsage));
jetGeometry.setAttribute('color', new THREE.BufferAttribute(jetColors, 3).setUsage(THREE.DynamicDrawUsage));
jetGeometry.setAttribute('aSize', new THREE.BufferAttribute(jetSizes, 1).setUsage(THREE.DynamicDrawUsage));
jetGeometry.setDrawRange(0, 0);
const jetMaterial = pointMaterial({ sizeScale: JET_POINT_SCALE, opacity: 0.95 });
const jets = new THREE.Points(jetGeometry, jetMaterial);
jets.frustumCulled = false;
scene.add(jets);

// 冲击波环：从黑洞向外扩散，经过的星星被抬起并染色。
const waves = Array.from({ length: WAVE_COUNT }, () => ({ radius: 0, speed: 5, strength: 0, color: new THREE.Color() }));
let nextWave = 0;
function launchWave(strength, color, speed) {
  const wave = waves[nextWave];
  nextWave = (nextWave + 1) % WAVE_COUNT;
  wave.radius = 0.5;
  wave.speed = speed;
  wave.strength = strength;
  wave.color.copy(color);
}
function updateWaves(dt) {
  for (let i = 0; i < WAVE_COUNT; i++) {
    const wave = waves[i];
    if (wave.strength > 0.01) {
      wave.radius += wave.speed * dt;
      wave.strength *= Math.exp(-0.45 * dt);
      if (wave.radius > 9) wave.strength = 0;
    } else {
      wave.strength = 0;
    }
    const edgeFade = 1 - THREE.MathUtils.smoothstep(wave.radius, 5.5, 8.6);
    galaxyUniforms.uWave.value[i].set(wave.radius, wave.strength * edgeFade);
    galaxyUniforms.uWaveColor.value[i].copy(wave.color);
  }
}

let guitarSpin = 0;
let voiceMotion = 0;
let guitarMotion = 0;
let strumMotion = 0;
let jetHeight = 0;
let pitchWarmth = 0.3;
let clock = 0;
let voiceEnvelope = 0;
let voiceKick = 0;
let strumKick = 0;
let lastVoiceWave = -Infinity;
let lastStrumWave = -Infinity;
let lastWavePitch = null;
let twist = 0;
let twistVelocity = 0;
let cameraYaw = 0;
let cameraShake = 0;
const particleTint = new THREE.Color();
const strumWaveColor = new THREE.Color(1, 0.72, 0.38);

function clamp(value, min, max) { return Math.max(min, Math.min(max, value)); }
function smooth(current, target, rate, dt) { return current + (target - current) * (1 - Math.exp(-rate * dt)); }

function updateJets(voice, dt) {
  jetEmission += 6900 * Math.pow(voice, 1.12) * dt;
  const births = Math.floor(jetEmission);
  jetEmission -= births;
  // 低音喷得宽，高音喷得窄。
  const pitchSpread = 1.4 - 0.85 * pitchWarmth;
  for (let i = 0; i < births && activeJets < jetParticles.length; i++) {
    const particle = jetParticles[activeJets++];
    particle.age = Math.random() * dt;
    particle.life = 0.58 + Math.random() * 0.73 + 0.21 * voice;
    particle.direction = jetDirection;
    jetDirection = -jetDirection;
    particle.angle = Math.random() * Math.PI * 2;
    particle.spread = JET_SPREAD_SCALE * (0.32 + Math.sqrt(Math.random()) * 0.95) * (0.65 + 2.8 * voice) * pitchSpread;
    particle.height = 0.70 + Math.random() * 0.40;
    particle.size = 0.68 + Math.pow(Math.random(), 3) * 1.75;
    particle.light = 0.42 + Math.random() * 0.58;
    // 记住出生时的音高颜色，旋律会随粒子向外飘出一条彩色轨迹。
    particle.r = clamp(particleTint.r + (Math.random() - 0.5) * 0.14, 0, 1);
    particle.g = clamp(particleTint.g + (Math.random() - 0.5) * 0.14, 0, 1);
    particle.b = clamp(particleTint.b + (Math.random() - 0.5) * 0.14, 0, 1);
  }

  for (let i = 0; i < activeJets;) {
    const particle = jetParticles[i];
    particle.age += dt;
    const progress = particle.age / particle.life;
    if (progress >= 1) {
      // Keep the live particles packed so only those points are drawn.
      jetParticles[i] = jetParticles[--activeJets];
      jetParticles[activeJets] = particle;
      continue;
    }

    const radius = 0.035 + particle.spread * progress * (0.44 + 0.56 * progress);
    const angle = particle.angle + particle.direction * progress * 0.8;
    const height = particle.height * jetHeight * progress * (1.35 - 0.35 * progress);
    const offset = i * 3;
    jetPositions[offset] = Math.cos(angle) * radius;
    jetPositions[offset + 1] = particle.direction * (0.42 + height);
    jetPositions[offset + 2] = Math.sin(angle) * radius;

    const fadeIn = THREE.MathUtils.smoothstep(progress, 0, 0.11);
    const fadeOut = 1 - THREE.MathUtils.smoothstep(progress, 0.60, 1);
    const light = 2.1 * particle.light * fadeIn * fadeOut;
    // 刚喷出时偏白热，随后回到出生时的音高颜色。
    const heat = (1 - THREE.MathUtils.smoothstep(progress, 0, 0.28)) * 0.5;
    jetColors[offset] = (particle.r + (1 - particle.r) * heat) * light;
    jetColors[offset + 1] = (particle.g + (1 - particle.g) * heat) * light;
    jetColors[offset + 2] = (particle.b + (1 - particle.b) * heat) * light;
    jetSizes[i] = particle.size;
    i++;
  }

  jetGeometry.setDrawRange(0, activeJets);
  if (activeJets === 0) return;
  for (const attribute of [jetGeometry.attributes.position, jetGeometry.attributes.color, jetGeometry.attributes.aSize]) {
    attribute.updateRange.offset = 0;
    attribute.updateRange.count = activeJets * attribute.itemSize;
    attribute.needsUpdate = true;
  }
}

function updateCamera(dt, voice, guitar) {
  // 缓慢摇摆 + 音高偏移 + 人声推近 + 扫弦抖动。
  const yawTarget = Math.sin(clock * 0.11) * 0.28 + (pitchWarmth - 0.5) * 0.35 * voice;
  cameraYaw = smooth(cameraYaw, yawTarget, 1.2, dt);
  cameraShake *= Math.exp(-7 * dt);
  const distance = 15.5 - 2.2 * voiceKick - 1.2 * voice;
  const height = 6.8 + Math.sin(clock * 0.07) * 1.4 - 1.2 * guitar;
  const shake = cameraShake * CAMERA_SHAKE;
  camera.position.set(
    Math.sin(cameraYaw) * distance + (Math.random() - 0.5) * shake,
    height + (Math.random() - 0.5) * shake,
    Math.cos(cameraYaw) * distance + (Math.random() - 0.5) * shake
  );
  camera.lookAt(0, 0, 0);
}

// 在这里调整声音对颜色、吸积盘、喷流、冲击波和星系转速的影响。
function updateVisuals({ voiceLevel, guitarLevel, strumLevel, strumAttack, voicePitchHz }, dt, now) {
  clock += dt;
  voiceMotion = smooth(voiceMotion, voiceLevel, voiceLevel > voiceMotion ? 12 : 3.5, dt);
  guitarMotion = smooth(guitarMotion, guitarLevel, guitarLevel > guitarMotion ? 8 : 3, dt);
  const voice = voiceMotion;
  const guitar = guitarMotion;

  // ---- 音高颜色 ----
  const targetWarmth = voicePitchHz === null ? 0.3 : clamp(
    Math.log(voicePitchHz / COOL_PITCH_HZ) / Math.log(WARM_PITCH_HZ / COOL_PITCH_HZ), 0, 1
  );
  pitchWarmth = smooth(pitchWarmth, targetWarmth, 6.5, dt);
  pitchColor(pitchWarmth, particleTint);

  // ---- 人声：起音、音高跳变、持续大声都会发出一圈冲击波 ----
  voiceEnvelope = smooth(voiceEnvelope, voiceLevel, 1.8, dt);
  const onset = voiceLevel - voiceEnvelope;
  voiceKick *= Math.exp(-4.5 * dt);
  if (voicePitchHz !== null && lastWavePitch === null) lastWavePitch = voicePitchHz;
  const pitchJump = voicePitchHz !== null && lastWavePitch !== null
    ? Math.abs(Math.log2(voicePitchHz / lastWavePitch)) : 0;
  const sinceVoiceWave = now - lastVoiceWave;
  if (voiceLevel > 0.2 && sinceVoiceWave > 320
    && (onset > VOICE_ONSET_THRESHOLD || pitchJump > PITCH_JUMP_OCTAVES
      || (voice > 0.5 && sinceVoiceWave > SUSTAIN_WAVE_MS))) {
    launchWave(clamp(0.5 + voiceLevel * 0.7, 0.5, 1.2), particleTint, 4.4 + 1.6 * voiceLevel);
    voiceKick = Math.max(voiceKick, 0.55 + clamp(onset, 0, 0.5));
    jetEmission += 220 * voiceLevel;
    lastVoiceWave = now;
    if (voicePitchHz !== null) lastWavePitch = voicePitchHz;
  }

  // ---- 吉他：扫弦发出金色冲击波，让旋臂像弹簧一样扭动，并抖动镜头 ----
  strumKick *= Math.exp(-5 * dt);
  if (strumAttack > 0.3 && now - lastStrumWave > STRUM_WAVE_COOLDOWN_MS) {
    launchWave(0.7 + strumAttack * 0.5, strumWaveColor, 6.5);
    twistVelocity += 3.2 * strumAttack;
    cameraShake = Math.max(cameraShake, strumAttack);
    strumKick = 1;
    lastStrumWave = now;
  }
  twistVelocity += (-TWIST_SPRING * (twist - guitar * 0.55) - TWIST_DAMPING * twistVelocity) * dt;
  twist += twistVelocity * dt;
  updateWaves(dt);

  // ---- 星系本体 ----
  galaxyUniforms.uOuterWarmth.value = guitar;
  galaxyUniforms.uTwist.value = twist;
  const waveFloor = Math.max(0, strumLevel - 0.06) * 0.85;
  strumMotion = Math.max(waveFloor, strumAttack, strumMotion * Math.exp(-3.0 * dt));
  galaxyUniforms.uStrum.value = strumMotion;
  galaxyUniforms.uStrumPhase.value += dt * 7;
  galaxyUniforms.uPitchMix.value = smooth(galaxyUniforms.uPitchMix.value, voice * 0.75, 4, dt);
  galaxyUniforms.uPitchTint.value.copy(particleTint);
  galaxyMaterial.uniforms.uOpacity.value = Math.min(1, 0.77 + guitar * 0.21 + voiceKick * 0.1 + strumKick * 0.08);
  galaxy.scale.setScalar(1 + 0.05 * guitar + 0.07 * voiceKick);

  const desiredSpin = 0.028 + guitar * 1.62;
  guitarSpin = smooth(guitarSpin, desiredSpin, desiredSpin > guitarSpin ? 5.5 : 2.4, dt);
  galaxy.rotation.y += dt * guitarSpin;

  // ---- 吸积盘 ----
  diskGeometry.setDrawRange(0, Math.round(1900 + (MAX_DISK_PARTICLES - 1900) * voice));
  diskMaterial.uniforms.uOpacity.value = Math.min(1, 0.44 + voice * 0.46 + voiceKick * 0.15);
  diskMaterial.uniforms.uSizeScale.value = 1 + voiceKick * 0.8;
  diskMaterial.uniforms.uTint.value.copy(particleTint);
  diskPoints.rotation.y += dt * (0.16 + voice * 3.9);
  accretion.rotation.x = 0.29 + 0.1 * voiceKick;
  accretion.rotation.z = Math.sin(clock * 1.3) * 0.14 * voice;

  // ---- 喷流 ----
  jetHeight = smooth(jetHeight, (0.9 + 10.6 * voice) * (0.8 + 0.55 * pitchWarmth), 11, dt);
  updateJets(voice, dt);

  // ---- 黑洞光晕 ----
  const glowScale = 1.4 + voice * 3.2 + voiceKick * 1.6 + strumKick * 0.8;
  coreGlow.scale.set(glowScale, glowScale, 1);
  coreGlow.material.color.copy(particleTint);
  coreGlow.material.opacity = Math.min(1, 0.12 + voice * 0.5 + voiceKick * 0.3 + strumKick * 0.15);

  // ---- 背景星空 ----
  const energy = Math.max(voice, guitar);
  backgroundStars.rotation.y += dt * (0.006 + energy * 0.08);
  backgroundMaterial.uniforms.uOpacity.value = Math.min(1, 0.72 + voice * 0.22 + voiceKick * 0.15);
  backgroundMaterial.uniforms.uSizeScale.value = 1 + 0.6 * voiceKick + 0.3 * guitar;
  backgroundMaterial.uniforms.uTint.value.set(1, 1, 1).lerp(particleTint, voice * 0.7);

  updateCamera(dt, voice, guitar);
}

function render(now) {
  const dt = Math.min(0.05, Math.max(0, (now - (render.previous || now)) / 1000));
  render.previous = now;
  updateVisuals(sampleAudio(dt, now), dt, now);
  renderer.render(scene, camera);
  requestAnimationFrame(render);
}
requestAnimationFrame(render);

function resize() {
  const width = window.innerWidth;
  const height = window.innerHeight;
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  renderer.setSize(width, height);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
}
window.addEventListener('resize', resize);