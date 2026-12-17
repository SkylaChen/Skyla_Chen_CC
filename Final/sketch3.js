import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.136.0/build/three.module.js';
import { sampleAudio } from './sketch3-audio.js';

// Sketch 3: guitar spins the galaxy; voice animates the accretion disk and jets.
const ARM_COUNT = 4;
const GALAXY_COUNT = 72000;
const CORE_SCALE = 0.65;
const HOLE_RADIUS = 0.39 * CORE_SCALE;
const MAX_DISK_PARTICLES = 7000;
const MAX_JET_PARTICLES = 9800;
const JET_POINT_SCALE = 1.2; // Overall size of the spray particles.
const JET_SPREAD_SCALE = 0.55; // Lower values keep the spray nearer the vertical axis.
// 声音映射到粒子颜色时使用的音高范围。
const COOL_PITCH_HZ = 95;
const WARM_PITCH_HZ = 500;

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setClearColor(0x000000, 1);
document.body.prepend(renderer.domElement);

// Isolate p5 and Tone from the Three.js canvas and the microphone graph.
const drums = document.createElement('iframe');
drums.title = 'Solar drum machine';
drums.src = new URL('./sketch2.html?mini', import.meta.url);
drums.style.cssText = 'position:fixed;top:8px;right:8px;width:min(255px,calc(100vw - 16px),max(194px,27vmin));height:min(298px,calc(27vmin + 43px),48vh);border:0;z-index:4;background:transparent';
document.body.append(drums);
let solarBeat = 0;
window.addEventListener('message', event => {
  if (event.source === drums.contentWindow && event.origin === location.origin &&
      event.data?.type === 'solar-beat') solarBeat = event.data.accent;
});

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(48, window.innerWidth / window.innerHeight, 0.1, 180);
camera.position.set(0, 6.8, 15.5);
camera.lookAt(0, 0, 0);

const galaxy = new THREE.Group();
scene.add(galaxy);

const echoStars = new THREE.BufferAttribute(new Float32Array(GALAXY_COUNT * 2), 2);
echoStars.setUsage(THREE.DynamicDrawUsage);
echoStars.array.fill(-10);

const pointVertex = `
  attribute float aSize;
  #ifdef VOCAL_STARS
    attribute vec2 aEcho;
    uniform float uEchoTime;
    uniform float uHeat;
    uniform float uVoiceLight;
  #endif
  varying vec3 vColor;
  varying float vFade;
  #ifdef VOCAL_STARS
    varying vec3 vFlare;
    varying vec3 vLight;
  #endif
  uniform float uSizeScale;
  uniform float uOuterWarmth;
  uniform vec3 uRings;
  uniform float uStrum;
  uniform float uStrumPhase;
  void main() {
    float radius = length(position.xz);
    float outer = smoothstep(2.4, 6.7, radius);
    vColor = mix(color, color * vec3(1.85, 1.08, 0.5) + vec3(0.11, 0.025, 0.0), uOuterWarmth * outer);
    vec3 pointPosition = position;
    float angle = atan(position.z, position.x);
    float middleEnd = smoothstep(4.45, 5.35, radius);
    float low = 0.58 * smoothstep(5.05, 5.85, radius) * (1.0 - smoothstep(6.75, 7.95, radius));
    float high = 1.0 - smoothstep(2.45, 3.25, radius);
    float wave = dot(uRings, vec3(low, 1.0 - middleEnd - high, high));
    pointPosition.y += wave * 1.65 * sin(radius * 3.2 + angle * 2.0 - uStrumPhase);
    vColor *= 1.0 + 0.65 * wave;
    // Fixed per-star variation keeps the expansion continuous across frames.
    float seed = fract(sin(dot(position.xz, vec2(12.9898, 78.233))) * 43758.5453);
    pointPosition.xz *= 1.0 + uStrum * (0.35 + 0.85 * seed);
    pointPosition.y += uStrum * (4.8 * sin(radius * 1.25 + angle * 2.0 - uStrumPhase)
                              + 2.2 * (seed - 0.5));
    vec4 viewPosition = modelViewMatrix * vec4(pointPosition, 1.0);
    gl_Position = projectionMatrix * viewPosition;
    gl_PointSize = clamp(aSize * uSizeScale * (27.0 / max(1.0, -viewPosition.z)), 1.0, 5.0);
    #ifdef VOCAL_STARS
      float t = uEchoTime - aEcho.x;
      vFlare = vec3(gl_PointSize, gl_PointSize, 0.0);
      vLight = vec3(0.);
      if (t > 0.0 && t < 2.95) {
        float flash = smoothstep(0.0, 0.062, t) * (1.0 - smoothstep(2.12, 2.95, t));
        float flicker = 0.82 + 0.18 * cos((11.0 + 14.0 * seed) * t + seed * 6.28);
        float energy = aEcho.y * uVoiceLight * flash * flicker * mix(0.48, 1.18, smoothstep(0.65, 2.7, radius));
        float heat = smoothstep(0.26, 0.76, uHeat + (seed - 0.5)*0.20);
        vec3 ice = vec3(0.035, 0.40, 1.0);
        vec3 amber = vec3(1.0, 0.205, 0.018);
        vec3 tint = mix(ice, amber, heat);
        tint += vec3(0.39,0.48,0.38) * (1.0-abs(2.0*heat-1.0));
        float base = gl_PointSize;
        gl_PointSize = base + min(88.0, 43.0 * pow(energy, 1.35));
        vFlare = vec3(base, gl_PointSize, energy);
        vLight = tint;
      }
    #endif
    vFade = 1.0 - smoothstep(35.0, 95.0, -viewPosition.z);
  }
`;
const pointFragment = `
  varying vec3 vColor;
  varying float vFade;
  #ifdef VOCAL_STARS
    varying vec3 vFlare;
    varying vec3 vLight;
  #endif
  uniform float uOpacity;
  uniform vec3 uTint;
  void main() {
    #ifdef VOCAL_STARS
      if (vFlare.z > 0.0) {
        // Telescope spikes stay aligned with the sensor as the galaxy rotates.
        vec2 p = abs(gl_PointCoord - 0.5) * vFlare.y;
        float d = length(p);
        float energy = vFlare.z;
        float axis = max(p.x,p.y);
        float width = 0.55 + 0.85 * exp(-axis * 0.19);
        float across = min(p.x,p.y) / width;
        float tip = max(0., 1. - 2.*axis/vFlare.y);
        float spikes = exp(-across*across) * tip * tip;
        float core = 1. - smoothstep(0.22, 0.5, d / vFlare.x);
        float hot = exp(-d*d / (2. + 2.8*energy));
        float haze = exp(-0.36*d) * tip;
        vec3 glow = mix(vLight,vec3(1.),0.38)*hot*2.2 + vLight*(2.35*spikes + 0.85*haze);
        gl_FragColor = vec4(vColor * core + energy * glow, 0.92 * vFade);
        return;
      }
    #endif
    float r = length(gl_PointCoord - vec2(0.5));
    float edge = 1.0 - smoothstep(0.22, 0.5, r);
    float alpha = edge * uOpacity * vFade;
    gl_FragColor = vec4(vColor * uTint, alpha);
  }
`;

function pointMaterial({ sizeScale = 1, opacity = 1, tint = new THREE.Color(1, 1, 1), depthTest = true } = {}) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uSizeScale: { value: sizeScale },
      uOuterWarmth: { value: 0 },
      uRings: { value: new THREE.Vector3() },
      uStrum: { value: 0 },
      uStrumPhase: { value: 0 },
      uOpacity: { value: opacity },
      uTint: { value: tint }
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
    // Concentrate extra stars along the inner arms, clear of the accretion ring.
    const baseRadius = Math.random() < 0.40
      ? 1.25 + 3.95 * Math.random() ** 1.55
      : 0.84 + Math.random() ** 1.21 * 6.36;
    // Compress the central stars smoothly, leaving the outer arms in place.
    const core = 1 - THREE.MathUtils.smoothstep(baseRadius, 1.35, 3.4);
    const radius = baseRadius * (1 - (1 - CORE_SCALE) * core);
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
    const centralFade = THREE.MathUtils.smoothstep(radius, 0.84 * CORE_SCALE, 2.45);
    const brightness = (0.48 + Math.random() * 0.82) * (0.42 + 0.58 * centralFade);
    colors[i3] = color.r * brightness;
    colors[i3 + 1] = color.g * brightness;
    colors[i3 + 2] = color.b * brightness;
    sizes[i] = (1.25 + Math.pow(Math.random(), 5) * 1.95) * (0.8 + 0.2 * centralFade) * (1 - 0.18 * core);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  const stars = new THREE.Points(geometry, pointMaterial({ opacity: 0.77 }));
  geometry.setAttribute('aEcho', echoStars);
  stars.material.defines = { VOCAL_STARS: 1 };
  stars.material.uniforms.uEchoTime = { value: 0 };
  stars.material.uniforms.uVoiceLight = { value: 0.16 };
  stars.material.uniforms.uHeat = { value: 0.3 };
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
  const dust = new THREE.Points(dustGeometry, pointMaterial({ sizeScale: 0.4, opacity: 0.55 }));
  for (const key of ['uRings', 'uStrum', 'uStrumPhase']) {
    dust.material.uniforms[key] = stars.material.uniforms[key];
  }
  dust.renderOrder = 1;
  galaxy.add(dust);
  return stars.material;
}

const galaxyMaterial = makeGalaxy();

// Distant pinprick stars add depth beyond the galaxy disk.
{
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
  scene.add(new THREE.Points(geometry, pointMaterial({ sizeScale: 1, opacity: 0.72 })));
}

const blackHole = new THREE.Mesh(
  new THREE.SphereGeometry(HOLE_RADIUS, 48, 32),
  new THREE.MeshBasicMaterial({ color: 0x000000 })
);
scene.add(blackHole);

const accretion = new THREE.Group();
accretion.rotation.x = 0.29;
accretion.scale.setScalar(CORE_SCALE);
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

// Project the disk axis into camera space. The curved secondary image is
// a stylized lensing approximation, independent of the particle disk.
const lensRing = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 3.2), new THREE.ShaderMaterial({
  uniforms: { flow: { value: 0 }, power: { value: 0 } },
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  vertexShader: `
    varying vec2 plane;
    varying vec3 axis;
    void main() {
      plane = position.xy;
      axis = normalize(mat3(modelViewMatrix) * vec3(0., 1., 0.));
      vec4 center = modelViewMatrix * vec4(0.,0.,0.,1.);
      gl_Position = projectionMatrix * (center + vec4(plane * length(modelViewMatrix[0].xyz),0.,0.));
    }`,
  fragmentShader: `
    varying vec2 plane;
    varying vec3 axis;
    uniform float flow, power;
    float band(float d, float w) { return exp(-d*d/(w*w)); }
    void main() {
      float r = length(plane);
      if (r < .389 || r > 1.45) discard;
      vec2 up = normalize(axis.xy + vec2(.00001,0.));
      vec2 p = vec2(dot(plane,vec2(up.y,-up.x)),dot(plane,up));
      float opening = abs(axis.z);
      float edge = 1. - smoothstep(.18,.92,opening);
      vec2 disk = vec2(p.x,p.y / sqrt(.004 + opening*opening));
      float d = length(disk);
      float a = atan(disk.y,disk.x);
      float filaments = .75 + .16*sin(62.*d + 3.*a - flow)
                              + .09*sin(115.*d - 5.*a + 1.6*flow);
      float ribbon = smoothstep(.43,.52,d)*(1.-smoothstep(.66,1.34,d))
                   * (.3 + .7*band(d-.60,.17))*filaments;
      float y = p.y/r;
      float bend = r - .414 - .13*(1.-abs(y))*(1.-abs(y));
      float arc = edge * (.65 + .32*y) * (band(bend,.024)
                  + .37*band(bend-.025,.068) + .25*band(bend-.061,.012));
      float rim = band(r-.405,.012) + .24*band(r-.413,.047);
      float light = (1. - .42*edge*p.x/r) * (.84 + .38*power);
      vec3 gold = vec3(1.,.54,.22);
      vec3 ivory = vec3(1.,.89,.69);
      vec3 col = ribbon*mix(ivory,gold,smoothstep(.5,.92,d))
               + arc*gold + .78*rim*ivory;
      gl_FragColor = vec4(col*light,1.);
    }`
}));
accretion.add(lensRing);

// Particles launch from both poles and fan outward as they rise and fall.
const jetPositions = new Float32Array(MAX_JET_PARTICLES * 3);
const jetColors = new Float32Array(MAX_JET_PARTICLES * 3);
const jetSizes = new Float32Array(MAX_JET_PARTICLES);
const jetParticles = Array.from({ length: MAX_JET_PARTICLES }, () => ({
  age: 0, life: 1, direction: 1, angle: 0, spread: 0, height: 0, size: 1, light: 1
}));
let activeJets = 0;
let jetEmission = 0;
let jetTime = 0;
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

// One pixel in screen space. The opaque black hole occludes the middle.
const spineGeometry = new THREE.BufferGeometry();
spineGeometry.setAttribute('position', new THREE.Float32BufferAttribute([
  0,-5.6,0, 0,-2.1,0, 0,0,0, 0,2.1,0, 0,5.6,0
], 3));
spineGeometry.setAttribute('color', new THREE.Float32BufferAttribute([
  0,0,0, 0.40,0.56,0.88, 1,0.93,0.81, 0.40,0.56,0.88, 0,0,0
], 3));
const jetSpine = new THREE.Line(spineGeometry, new THREE.LineBasicMaterial({
  vertexColors: true, transparent: true, opacity: 0.85, depthWrite: false,
  blending: THREE.AdditiveBlending
}));
scene.add(jetSpine);

// Light echoes reuse existing stars. Only update their start times on each vocal pulse.
let echoTime = 0, nextEcho = 0, lastVoice = 0;
function updateEchoes(level, dt) {
  echoTime += dt;
  galaxyMaterial.uniforms.uEchoTime.value = echoTime;
  galaxyMaterial.uniforms.uHeat.value = pitchWarmth;
  // All active stars follow the smoothed voice, including stars lit on prior notes.
  galaxyMaterial.uniforms.uVoiceLight.value = 0.16 + 1.45 * voiceMotion;
  const onset = level >= 0.10 && lastVoice < 0.10;
  lastVoice = level;
  const stars = echoStars.array;
  if (level >= 0.10 && (onset || echoTime >= nextEcho)) {
    nextEcho = echoTime + 0.48 - 0.19 * level;
    const positions = galaxy.children[0].geometry.attributes.position.array;
    const count = Math.round(2 + 4 * level);
    for (let i = 0; i < count; i++) {
      const index = Math.floor(Math.random() * GALAXY_COUNT);
      const k = index * 2;
      if (echoTime - stars[k] < 3.5) continue;
      const radius = Math.hypot(positions[index * 3], positions[index * 3 + 2]);
      stars[k] = echoTime + Math.random() ** 2 * 0.34 + Math.min(radius, 8) * 0.064;
      stars[k + 1] = i === 0 ? 1.85 : 0.62 + Math.random() ** 2 * 0.94;
    }
    echoStars.needsUpdate = true;
  }
}

let guitarSpin = 0;
let voiceMotion = 0;
let guitarMotion = 0;
let strumMotion = 0;
let strumHold = 0;
let jetHeight = 0;
let pitchWarmth = 0.3;
const coolParticles = new THREE.Color(0.36, 0.68, 1);
const warmParticles = new THREE.Color(1, 0.48, 0.16);
const particleTint = new THREE.Color();

function clamp(value, min, max) { return Math.max(min, Math.min(max, value)); }
function smooth(current, target, rate, dt) { return current + (target - current) * (1 - Math.exp(-rate * dt)); }

function updateJets(voiceLevel, dt) {
  jetTime += dt;
  // Use the same rounded percent as the Voice readout, before visual damping.
  const percent = Math.round(voiceLevel * 100);
  const intensity = percent > 40 ? 0.22 + 0.78 * Math.pow((percent - 40) / 60, 0.74) : 0;
  if (!intensity) jetEmission = 0;
  jetEmission += 8800 * intensity * dt;
  const births = Math.floor(jetEmission);
  jetEmission -= births;
  for (let i = 0; i < births && activeJets < jetParticles.length; i++) {
    const particle = jetParticles[activeJets++];
    particle.age = Math.random() * dt;
    particle.life = 0.58 + Math.random() * 0.73 + 0.21 * voiceLevel;
    particle.direction = jetDirection;
    jetDirection = -jetDirection;
    particle.angle = Math.random() * Math.PI * 2;
    // Concentrate stars along a bright spine with a diffuse outer sheath.
    particle.spread = JET_SPREAD_SCALE * (0.08 + Math.pow(Math.random(), 2.4) * 1.55);
    particle.height = jetHeight * (0.79 + Math.random() * 0.35);
    particle.size = 0.58 + Math.pow(Math.random(), 3) * 1.55;
    particle.light = 0.54 + Math.random() * 0.46;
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

    // Each star retains its launch energy through the end of a sung phrase.
    const height = particle.height * progress * (1.40 - 0.40 * progress);
    const radius = particle.spread * 0.24;
    const angle = particle.angle;
    const offset = i * 3;
    jetPositions[offset] = Math.cos(angle) * radius;
    jetPositions[offset + 1] = particle.direction * (HOLE_RADIUS + height);
    jetPositions[offset + 2] = Math.sin(angle) * radius;

    const fadeIn = THREE.MathUtils.smoothstep(progress, 0, 0.052);
    const fadeOut = 1 - THREE.MathUtils.smoothstep(progress, 0.50, 1);
    const core = Math.exp(-particle.spread * 7);
    const pulse = 0.78 + 0.45 * Math.pow(0.5 + 0.5 * Math.cos(height * 2.7 - jetTime * 6), 3);
    const light = (1.65 + core * 1.45) * pulse * particle.light * fadeIn * fadeOut;
    const white = core * 0.72 * (1 - progress);
    jetColors[offset] = (particleTint.r + (1 - particleTint.r) * white) * light;
    jetColors[offset + 1] = (particleTint.g + (1 - particleTint.g) * white) * light;
    jetColors[offset + 2] = (particleTint.b + (1 - particleTint.b) * white) * light;
    jetSizes[i] = particle.size * (0.75 + 0.48 * Math.sqrt(fadeOut));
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

// 在这里调整声音对颜色、吸积盘、喷流和星系转速的影响。
function updateVisuals({ voiceLevel, guitarLevel, strumLevel, rings, voicePitchHz }, dt) {
  voiceMotion = smooth(voiceMotion, voiceLevel, voiceLevel > voiceMotion ? 12 : 3.5, dt);
  guitarMotion = smooth(guitarMotion, guitarLevel, guitarLevel > guitarMotion ? 8 : 3, dt);
  const voice = voiceMotion;
  const guitar = guitarMotion;

  const uniforms = galaxyMaterial.uniforms;
  uniforms.uOuterWarmth.value = guitar;
  const bands = uniforms.uRings.value;
  rings.forEach((target, i) => {
    const current = bands.getComponent(i);
    bands.setComponent(i, smooth(current, target, target > current ? 22 : 7, dt));
  });
  // Renew the peak on each sweep, then let the disk settle over ~2 seconds.
  if (strumLevel > 0) strumHold = 0.55;
  else strumHold = Math.max(0, strumHold - dt);
  if (strumLevel > strumMotion || strumHold === 0) {
    strumMotion = smooth(strumMotion, strumLevel, strumLevel > strumMotion ? 20 : 1.45, dt);
  }
  uniforms.uStrum.value = strumMotion;
  uniforms.uStrumPhase.value += dt * 7;
  const targetWarmth = voicePitchHz === null ? 0.3 : clamp(
    Math.log(voicePitchHz / COOL_PITCH_HZ) / Math.log(WARM_PITCH_HZ / COOL_PITCH_HZ), 0, 1
  );
  pitchWarmth = smooth(pitchWarmth, targetWarmth, 6.5, dt);
  particleTint.copy(coolParticles).lerp(warmParticles, pitchWarmth);
  diskGeometry.setDrawRange(0, Math.round(1900 + (MAX_DISK_PARTICLES - 1900) * voice));
  diskMaterial.uniforms.uOpacity.value = 0.44 + voice * 0.46;
  diskMaterial.uniforms.uTint.value.copy(particleTint);
  lensRing.material.uniforms.flow.value += dt * (1.2 + 2.4 * voice);
  solarBeat *= Math.exp(-7 * dt);
  lensRing.material.uniforms.power.value = voice + 0.85 * solarBeat;
  diskPoints.rotation.y += dt * (0.16 + voice * 3.9);
  jetHeight = smooth(jetHeight, 1.1 + 10.4 * Math.pow(voice, 0.72), 14, dt);
  updateJets(voiceLevel, dt);

  galaxyMaterial.uniforms.uOpacity.value = 0.77 + guitar * 0.21;
  const desiredSpin = 0.028 + guitar * 1.62;
  guitarSpin = smooth(guitarSpin, desiredSpin, desiredSpin > guitarSpin ? 5.5 : 2.4, dt);
  galaxy.rotation.y += dt * guitarSpin;
  updateEchoes(voiceLevel, dt);
}

// Follow musical phrases rather than every note. Keep the black hole centered.
const homeDistance = Math.hypot(6.8, 15.5);
const homeElevation = Math.atan2(6.8, 15.5);
const shot = { hold: 0, vocalHold: 0, drive: 0, push: 0, tilt: 0, phase: 0, yaw: 0,
  energy: 0, steering: 0, direction: -1, velocity: 0, pitch: 0 };

// Pick a new framing once per phrase. Two easing stages soften direction changes.
const framing = { remaining: 0, target: homeDistance, eased: homeDistance, distance: homeDistance };
function cameraDistance(moving, dt) {
  framing.remaining -= dt;
  if (!moving) {
    framing.remaining = 0;
    framing.target = homeDistance;
  } else if (framing.remaining <= 0) {
    const close = framing.target === homeDistance ? Math.random() < 0.65 : framing.target > homeDistance;
    framing.target = close ? 9.5 + Math.random() * 3.5 : 19 + Math.random() * 4;
    framing.remaining = 5 + Math.random() * 4;
  }
  framing.eased = smooth(framing.eased, framing.target, 0.86, dt);
  framing.distance = smooth(framing.distance, framing.eased, 0.86, dt);
  return framing.distance;
}

function updateCamera({ guitarLevel, voiceLevel, voicePitchHz, rings, strumLevel }, dt) {
  const vocal = voiceLevel > 0.065;
  const active = guitarLevel > 0.045 || vocal || strumLevel > 0;
  shot.hold = active ? 2.2 : Math.max(0, shot.hold - dt);
  shot.vocalHold = vocal ? 2.6 : Math.max(0, shot.vocalHold - dt);

  const moving = shot.hold > 0;
  shot.drive = smooth(shot.drive, moving ? 1 : 0, moving ? 3.6 : 1.3, dt);
  shot.push = smooth(shot.push, shot.drive, moving ? 0.95 : 0.55, dt);
  const singing = shot.vocalHold > 0 && moving;
  // Pitch lifts or lowers the orbit. Keep the last pitch through short breaths.
  if (vocal && voicePitchHz) {
    shot.pitch = Math.max(-1, Math.min(1, Math.log2(voicePitchHz / 240)));
  } else if (!singing) shot.pitch = 0;
  shot.tilt = smooth(shot.tilt, singing ? 0.40 * shot.pitch - 0.08 : 0, 1.45, dt);

  // Low and high notes steer in opposite directions. Middle notes keep the course.
  const [low, , high] = rings;
  shot.steering = smooth(shot.steering, high - low, 2.6, dt);
  if (Math.abs(shot.steering) > 0.24) shot.direction = Math.sign(shot.steering);
  const strength = Math.min(1, 0.70 * guitarLevel + 0.30 * voiceLevel + 0.45 * strumLevel);
  shot.energy = smooth(shot.energy, strength, strength > shot.energy ? 3.2 : 1.4, dt);
  const speed = shot.drive * (0.11 + 0.49 * shot.energy);
  shot.velocity = smooth(shot.velocity, shot.direction * speed, 1.85, dt);
  shot.phase += dt * (0.12 * shot.drive + 0.62 * speed);
  if (moving) {
    shot.yaw += dt * shot.velocity;
  } else {
    const offset = Math.atan2(Math.sin(shot.yaw), Math.cos(shot.yaw));
    const limit = 0.45 * dt * (1 - shot.drive);
    shot.yaw -= Math.max(-limit, Math.min(limit, offset * (1 - Math.exp(-dt))));
  }
  const azimuth = shot.yaw;
  // Cross the disk twice per revolution, staying clear of the camera poles.
  const orbitTilt = 0.77 * Math.cos(shot.phase + 0.65) + shot.tilt;
  const elevation = homeElevation + (orbitTilt - homeElevation) * shot.push;
  const distance = cameraDistance(moving, dt);
  const horizontal = distance * Math.cos(elevation);
  camera.position.set(horizontal * Math.sin(azimuth), distance * Math.sin(elevation),
    horizontal * Math.cos(azimuth));
  camera.lookAt(0, 0, 0);
  if (!moving && shot.push < 0.001) shot.phase = 0;
}

function render(now) {
  const dt = Math.min(0.05, Math.max(0, (now - (render.previous || now)) / 1000));
  render.previous = now;
  const audio = sampleAudio(dt, now);
  updateVisuals(audio, dt);
  updateCamera(audio, dt);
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
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
}
window.addEventListener('resize', resize);
