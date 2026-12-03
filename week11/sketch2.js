// Week 11 · Sketch 2：五鼓架子鼓，13 种鼓／镲奏法。
// 每个按键独立触发；同一批敲击使用同一个音频时间。
let output, audioReady, hitCount = 0;
let voices = {};
let pendingHits = [];
let flushTimer;
let lastBatchTime = 0;
let heldKeys = new Set();
let activePointers = new Map();
let padButtons = {};
let controlButtons = {};
let hitTimers = {};
let ripples = [];

// 鼓面的位置使用 960 × 590 的设计坐标，窗口变化时整体缩放。
let pads = [
  { id: "crashL", name: "CRASH L", label: "左吊镲", x: 180, y: 110, r: 81, color: "#cfad65", cymbal: true },
  { id: "crashR", name: "CRASH R", label: "右吊镲", x: 610, y: 105, r: 81, color: "#cfad65", cymbal: true },
  { id: "hat", name: "HI-HAT", label: "踩镲", x: 88, y: 300, r: 74, color: "#cfad65", cymbal: true },
  { id: "tomHigh", name: "HIGH TOM", label: "高音通鼓", x: 345, y: 212, r: 71, color: "#a69ac0" },
  { id: "tomMid", name: "MID TOM", label: "中音通鼓", x: 515, y: 215, r: 79, color: "#a69ac0" },
  { id: "ride", name: "RIDE", label: "叮叮镲", x: 800, y: 260, r: 94, color: "#cfad65", cymbal: true },
  { id: "snare", name: "SNARE", label: "军鼓", x: 230, y: 420, r: 90, color: "#8faaa2" },
  { id: "floor", name: "FLOOR TOM", label: "落地通鼓", x: 685, y: 430, r: 98, color: "#a69ac0" },
  { id: "kick", name: "KICK", label: "底鼓", x: 445, y: 440, r: 113, color: "#cf795f" }
];

let drums = [
  { id: "kick", label: "底鼓", key: "空格", code: "Space", pad: "kick" },
  { id: "snare", label: "军鼓", key: "S", code: "KeyS", pad: "snare" },
  { id: "closedHat", label: "闭镲", key: "D", code: "KeyD", pad: "hat" },
  { id: "openHat", label: "开镲", key: "E", code: "KeyE", pad: "hat" },
  { id: "pedalHat", label: "脚踩镲", key: "R", code: "KeyR", pad: "hat" },
  { id: "tomHigh", label: "高音通鼓", key: "F", code: "KeyF", pad: "tomHigh" },
  { id: "tomMid", label: "中音通鼓", key: "G", code: "KeyG", pad: "tomMid" },
  { id: "floor", label: "落地通鼓", key: "H", code: "KeyH", pad: "floor" },
  { id: "crashL", label: "左吊镲", key: "Q", code: "KeyQ", pad: "crashL" },
  { id: "crashR", label: "右吊镲", key: "U", code: "KeyU", pad: "crashR" },
  { id: "ride", label: "叮叮镲", key: "J", code: "KeyJ", pad: "ride" },
  { id: "bell", label: "镲帽", key: "K", code: "KeyK", pad: "ride" },
  { id: "rim", label: "鼓边敲击", key: "C", code: "KeyC", pad: "snare" }
];

function setup() {
  let w = min(windowWidth - 40, 1000);
  let canvas = createCanvas(w, w * 590 / 960);
  canvas.parent("instrument");
  canvas.attribute("aria-label", "五鼓架子鼓，支持组合按键和多点触控");
  textFont("Helvetica, Arial, sans-serif");
  Tone.getContext().lookAhead = 0.01;
  output = new Tone.Volume(-6).connect(new Tone.Limiter(-3).toDestination());
  buildSounds();

  // 透明按钮准确盖在鼓面上，浏览器的 pointer 事件支持多个手指。
  pads.forEach(pad => {
    let articulations = drums.filter(item => item.pad === pad.id);
    let drum = articulations[0];
    pad.key = articulations.map(item => item.key).join(" / ");
    let button = createButton("");
    button.parent("hit-areas");
    button.class("drum-hit-area");
    button.attribute("aria-label", pad.label + "，按键 " + pad.key);
    button.style("left", (pad.x - pad.r) / 960 * 100 + "%");
    button.style("top", (pad.y - pad.r) / 590 * 100 + "%");
    button.style("width", pad.r * 2 / 960 * 100 + "%");
    button.style("height", pad.r * 2 / 590 * 100 + "%");
    bindPointer(button.elt, drum.id);
    padButtons[pad.id] = button.elt;
  });

  drums.forEach(drum => {
    let button = createButton(drum.key + " · " + drum.label);
    button.parent("drum-controls");
    button.attribute("aria-label", drum.label + "，按键 " + drum.key);
    bindPointer(button.elt, drum.id);
    controlButtons[drum.id] = button.elt;
  });

  window.addEventListener("keydown", handleKeyDown);
  window.addEventListener("keyup", handleKeyUp);
  window.addEventListener("blur", clearHeld);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) clearHeld();
  });
  document.querySelector("#together").addEventListener("click", () => {
    queueHit("kick"); queueHit("snare"); queueHit("closedHat");
  });
  document.querySelector("#volume").addEventListener("input", event => {
    output.volume.rampTo(Number(event.target.value), 0.05);
  });
}

// 用独立的复音声部生成鼓声，余音不会被另一件乐器切断。
function membrane(note, volume, decay, octaves) {
  let synth = new Tone.PolySynth(Tone.MembraneSynth, {
    pitchDecay: 0.035, octaves: octaves, volume: volume,
    envelope: { attack: 0.001, decay: decay, sustain: 0, release: 0.1 }
  }).connect(output);
  return { play: (time, velocity) => synth.triggerAttackRelease(note, 0.08, time, velocity) };
}

// 噪声乐器轮流使用四个声部，同一面鼓快速连击时也可以重叠。
function noiseDrum(frequency, decay, volume, type = "highpass", noise = "white") {
  let filter = new Tone.Filter(frequency, type).connect(output);
  let pool = Array.from({ length: 4 }, () => new Tone.NoiseSynth({
    noise: { type: noise }, volume: volume,
    envelope: { attack: 0.001, decay: decay, sustain: 0, release: 0.025 }
  }).connect(filter));
  let next = 0;
  return {
    play(time, velocity) {
      pool[next].triggerAttackRelease(decay + 0.03, time, velocity);
      next = (next + 1) % pool.length;
    },
    choke(time) { pool.forEach(synth => synth.triggerRelease(time)); }
  };
}

function buildSounds() {
  voices.kick = membrane("C1", -7, 0.32, 6);
  voices.tomHigh = membrane("D3", -12, 0.2, 2.5);
  voices.tomMid = membrane("A2", -12, 0.27, 2.5);
  voices.floor = membrane("D2", -10, 0.4, 3);
  let snareNoise = noiseDrum(1100, 0.14, -13);
  let snareBody = membrane("D3", -19, 0.085, 0.5);
  voices.snare = { play(time, velocity) {
    snareNoise.play(time, velocity); snareBody.play(time, velocity);
  }};
  voices.closedHat = noiseDrum(6800, 0.035, -17);
  voices.openHat = noiseDrum(6500, 0.5, -17);
  voices.pedalHat = noiseDrum(5500, 0.065, -21);
  voices.crashL = noiseDrum(2000, 1.45, -18, "highpass", "pink");
  voices.crashR = noiseDrum(3000, 1.9, -18);

  let bell = new Tone.PolySynth(Tone.FMSynth, {
    harmonicity: 3.01, modulationIndex: 12, volume: -19,
    envelope: { attack: 0.001, decay: 0.65, sustain: 0, release: 0.1 },
    modulationEnvelope: { attack: 0.001, decay: 0.3, sustain: 0, release: 0.05 }
  }).connect(output);
  let rideNoise = noiseDrum(6000, 0.45, -24);
  voices.ride = { play(time, velocity) {
    bell.triggerAttackRelease("D5", 0.08, time, velocity * 0.55);
    rideNoise.play(time, velocity);
  }};
  voices.bell = { play: (time, velocity) => bell.triggerAttackRelease("A5", 0.08, time, velocity) };
  let rim = new Tone.PolySynth(Tone.Synth, {
    oscillator: { type: "triangle" }, volume: -15,
    envelope: { attack: 0.001, decay: 0.025, sustain: 0, release: 0.015 }
  }).connect(output);
  voices.rim = { play: (time, velocity) => rim.triggerAttackRelease("G4", 0.02, time, velocity) };
}

// 这里使用 event.code，分别跟踪每个键，不依赖 p5 的最后一个 key。
function handleKeyDown(event) {
  if (event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
  if (event.target.matches("input, select, textarea, [contenteditable=true]")) return;
  let id = drums.find(drum => drum.code === event.code)?.id;
  if (!id || heldKeys.has(event.code)) return;
  event.preventDefault();
  heldKeys.add(event.code);
  queueHit(id);
  refreshHeld();
}

function handleKeyUp(event) {
  heldKeys.delete(event.code);
  refreshHeld();
}

function bindPointer(button, id) {
  button.addEventListener("pointerdown", event => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    event.preventDefault();
    button.setPointerCapture(event.pointerId);
    activePointers.set(event.pointerId, id);
    queueHit(id);
    refreshHeld();
  });
  let release = event => {
    activePointers.delete(event.pointerId);
    refreshHeld();
  };
  button.addEventListener("pointerup", release);
  button.addEventListener("pointercancel", release);
  button.addEventListener("lostpointercapture", release);
  // Enter 或辅助技术触发的 click 仍然可以演奏。
  button.addEventListener("click", event => {
    if (event.detail === 0) queueHit(id);
  });
}

function refreshHeld() {
  let ids = new Set(activePointers.values());
  heldKeys.forEach(code => {
    let drum = drums.find(item => item.code === code);
    if (drum) ids.add(drum.id);
  });
  drums.forEach(drum => controlButtons[drum.id]?.classList.toggle("held", ids.has(drum.id)));
  pads.forEach(pad => {
    pad.held = drums.some(drum => drum.pad === pad.id && ids.has(drum.id));
    padButtons[pad.id]?.classList.toggle("held", pad.held);
  });
}

function clearHeld() {
  heldKeys.clear(); activePointers.clear(); refreshHeld();
}

function queueHit(id) {
  // 在真实的按键／触摸事件里解锁音频；后续按键不会互相等待。
  if (!audioReady) audioReady = Tone.start().catch(error => {
    audioReady = null;
    document.querySelector("#status").textContent = "音频未启动，请再敲一次";
    throw error;
  });
  pendingHits.push(id);
  if (!flushTimer) flushTimer = setTimeout(flushHits, 8);
}

async function flushHits() {
  flushTimer = null;
  let batch = pendingHits.splice(0);
  try { await audioReady; } catch { return; }
  // 同一批按键共享时间，底鼓、军鼓和镲可以真正同时起音。
  let time = Math.max(Tone.immediate() + 0.012, lastBatchTime + 0.001);
  lastBatchTime = time;
  batch.forEach(id => {
    if (id === "closedHat" || id === "pedalHat") voices.openHat.choke(time);
    voices[id].play(time, 0.9);
    let drum = drums.find(item => item.id === id);
    let pad = pads.find(item => item.id === drum.pad);
    pad.hitAt = performance.now();
    ripples.push({ x: pad.x, y: pad.y, radius: pad.r, started: performance.now(), hue: hitCount * 19 % 360 });
    let button = controlButtons[id];
    button.classList.add("hit");
    clearTimeout(hitTimers[id]);
    hitTimers[id] = setTimeout(() => button.classList.remove("hit"), 180);
  });
  hitCount += batch.length;
  let labels = [...new Set(batch)].map(id => drums.find(drum => drum.id === id).label);
  document.querySelector("#status").textContent = labels.join(" + ") + " · " + hitCount + " HITS";
}

function draw() {
  background("#f4f0e7");
  push();
  scale(width / 960);
  stroke("#b9b3a7"); strokeWeight(3);
  pads.filter(pad => pad.cymbal || pad.id === "floor" || pad.id === "snare").forEach(pad => {
    line(pad.x, pad.y, pad.x, 570);
    line(pad.x, 545, pad.x - 36, 575);
    line(pad.x, 545, pad.x + 36, 575);
  });
  pads.forEach(drawDrum);
  drawWaves();
  pop();
}

function drawDrum(pad) {
  let flash = max(0, 1 - (performance.now() - (pad.hitAt || -1000)) / 210);
  let glow = max(flash, pad.held ? 0.3 : 0);
  let size = pad.r * 2 - flash * 7;
  if (flash > 0) {
    noFill(); let ring = color(pad.color); ring.setAlpha(flash * 150);
    stroke(ring); strokeWeight(3);
    circle(pad.x, pad.y, pad.r * 2 + (1 - flash) * 40);
  }
  noStroke(); fill("#d9d1c3"); circle(pad.x, pad.y + 7, size + 10);
  fill(pad.color); circle(pad.x, pad.y, size + 10);
  let base = pad.cymbal ? "#e0c98e" : "#fffcf6";
  let highlight = pad.cymbal ? "#fff0bd" : pad.color;
  fill(lerpColor(color(base), color(highlight), glow * 0.65));
  circle(pad.x, pad.y, size - 2);
  noFill(); stroke(pad.color); strokeWeight(1);
  circle(pad.x, pad.y, size - 15);
  if (pad.cymbal) {
    circle(pad.x, pad.y, size - 30); circle(pad.x, pad.y, size - 45);
  }
  // 只绘制鼓面和支架，画布上不显示文字。
}

function drawWaves() {
  let now = performance.now();
  let lifetime = 900;
  ripples = ripples.filter(ripple => now - ripple.started < lifetime);

  push();
  colorMode(HSB, 360, 100, 100, 255);
  noFill();
  ripples.forEach(ripple => {
    let age = now - ripple.started;
    for (let i = 0; i < 7; i++) {
      let delay = i * 42;
      if (age < delay) continue;
      let progress = constrain((age - delay) / (lifetime - delay), 0, 1);
      let radius = ripple.radius * 0.48 + progress * (150 + ripple.radius * 1.35);
      let alpha = 220 * (1 - progress);
      stroke((ripple.hue + i * 360 / 7) % 360, 88, 100, alpha);
      strokeWeight(3);
      circle(ripple.x, ripple.y, radius * 2);
    }
  });
  pop();
}

function windowResized() {
  let w = min(windowWidth - 40, 1000);
  resizeCanvas(w, w * 590 / 960);
}
