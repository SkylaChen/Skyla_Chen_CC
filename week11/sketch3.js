// Week 11 · Sketch 3 — Avatar + keyboard drums
// 摄像头控制人物；键盘演奏架子鼓；画面最下方显示真实输出的波形。
const SCENE = { width: 1280, height: 1240 };
const KIT = { x: 83, y: 335, scale: 1.16 };
let artworkReady = false;
let artworkPromise;
let cameraStarting = false;
let cameraActive = false;
let cameraStream;
let waveform;
let outputSamples = new Float32Array(256);
let soundEnergy = 0;
const RAINBOW_COLORS = ["#ff405c", "#ff8a26", "#ddbb08", "#36bb6b", "#12b9c9", "#4f78ff", "#a15bef"];
let rainbowMotion = { low: 0, mid: 0, high: 0, level: 0, time: null, peak: 0 };

function setup() {
  pixelDensity(1);
  const canvas = createCanvas(SCENE.width, SCENE.height);
  canvas.parent("instrument");
  canvas.attribute("aria-label", "Your face-tracked avatar behind a keyboard-playable drum kit");
  frameRate(60);
  setupDrums();
  createHandPanel();
  document.getElementById("start-camera").addEventListener("click", startAvatarCamera);
  document.getElementById("toggle-preview").addEventListener("click", toggleCameraPreview);
  document.getElementById("recalibrate").addEventListener("click", recalibrateAvatar);
  document.getElementById("toggle-help").addEventListener("click", toggleHelp);
  document.getElementById("close-help").addEventListener("click", toggleHelp);
  artworkPromise = loadAvatarArtwork();
  window.addEventListener("pagehide", () => {
    clearHeld();
    cameraStream?.getTracks().forEach(track => track.stop());
  });
}

function draw() {
  background("#f8f6fa");
  outputSamples = waveform.getValue();
  let sum = 0, peak = 0;
  for (const value of outputSamples) {
    sum += value * value;
    peak = Math.max(peak, Math.abs(value));
  }
  const rms = Math.sqrt(sum / outputSamples.length);
  soundEnergy = lerp(soundEnergy, Math.min(rms * 8, 1), 0.35);
  updateRainbowMotion(rms, peak);
  drawSoundHalo();
  drawTrackedAvatar();
  drawDrumKit();
  drawOutputWaveform();
}

async function startAvatarCamera() {
  if (cameraStarting || cameraActive) return;
  const button = document.getElementById("start-camera");
  cameraStarting = true;
  button.disabled = true;
  button.textContent = "Starting...";
  try {
    await artworkPromise;
    if (!artworkReady) throw new Error("Avatar artwork has not loaded.");
    if (!navigator.mediaDevices?.getUserMedia) throw new Error("Open this page on localhost or HTTPS to use the camera.");
    cameraStream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: "user" },
      audio: false
    });
    video = createVideo([]);
    video.hide();
    video.size(640, 480);
    video.elt.muted = true;
    video.elt.playsInline = true;
    video.elt.srcObject = cameraStream;
    await video.elt.play();
    cameraActive = true;
    await Promise.all([
      startTracking("faceMesh", { maxFaces: 1, refineLandmarks: true }, gotFaces),
      startTracking("handPose", { maxHands: 2 }, gotHands)
    ]);
    button.textContent = "Camera on";
    document.getElementById("recalibrate").disabled = false;
  } catch (error) {
    cameraStream?.getTracks().forEach(track => track.stop());
    cameraActive = false;
    button.disabled = false;
    button.textContent = "Start camera";
    setStatus(error.name === "NotAllowedError"
      ? "Camera access was not allowed. Drums still work; click Start camera to try again."
      : "Camera could not start: " + error.message);
    console.error(error);
  } finally {
    cameraStarting = false;
  }
}

function recalibrateAvatar() {
  resetMouthCalibration();
  resetBrowCalibration();
  eyeBaseline = null;
  eyeSamples = [];
  eyesClosed = false;
  avatar.blinkUntil = 0;
  avatar.eyeOpen = 1;
}

function toggleCameraPreview() {
  handPanel.hidden = !handPanel.hidden;
  document.getElementById("toggle-preview").setAttribute("aria-pressed", String(!handPanel.hidden));
}

function toggleHelp() {
  const help = document.getElementById("help");
  help.hidden = !help.hidden;
  document.getElementById("toggle-help").setAttribute("aria-expanded", String(!help.hidden));
}

function drawSoundHalo() {
  if (soundEnergy < 0.008) return;
  push();
  colorMode(HSB, 360, 100, 100, 255);
  noFill();
  for (let i = 0; i < 3; i++) {
    stroke((hitCount * 19 + i * 60) % 360, 45, 90, soundEnergy * (95 - i * 20));
    strokeWeight(2 + soundEnergy * 3);
    circle(640, 325, 440 + i * 38 + soundEnergy * 100);
  }
  pop();
}

// 音量经过压缩放大，小声的镲也有明显变化；快速起伏、缓慢收回。
function updateRainbowMotion(rms, peak) {
  const now = performance.now();
  const dt = rainbowMotion.time === null ? 1 / 60 : Math.min((now - rainbowMotion.time) / 1000, 0.05);
  rainbowMotion.time = now;
  rainbowMotion.peak = peak;
  const target = 1 - Math.exp(-(rms * 26 + peak * 0.8));
  const smoothing = 1 - Math.exp(-dt / (target > rainbowMotion.level ? 0.015 : 0.18));
  rainbowMotion.level += (target - rainbowMotion.level) * smoothing;
  rainbowMotion.low *= Math.exp(-dt / 0.30);
  rainbowMotion.mid *= Math.exp(-dt / 0.20);
  rainbowMotion.high *= Math.exp(-dt / 0.14);
}

// 每次起音额外保留一个短促脉冲，让非常短的鼓声也不会被绘图帧漏掉。
function registerDrumWave(id) {
  const band = ["kick", "tomHigh", "tomMid", "floor"].includes(id) ? "low"
    : ["snare", "rim"].includes(id) ? "mid" : "high";
  rainbowMotion[band] = 1;
}

function drawOutputWaveform() {
  const margin = 48;
  const baseline = SCENE.height - 116;
  const impact = Math.max(rainbowMotion.low, rainbowMotion.mid * 0.94, rainbowMotion.high * 0.88);
  const level = Math.max(rainbowMotion.level, impact);
  const strength = level < 0.003 ? 0 : level;
  const phase = performance.now() / 1000 * 5;
  const peak = Math.max(rainbowMotion.peak, 0.035);
  push();
  noStroke();
  fill("#f8f6fa");
  rect(0, SCENE.height - 232, SCENE.width, 232);
  noFill();
  strokeWeight(3.2);

  // 七条独立彩虹线：低鼓声形成宽大的波浪，军鼓和镲增加密集的波纹。
  for (let line = 0; line < RAINBOW_COLORS.length; line++) {
    stroke(RAINBOW_COLORS[line]);
    drawingContext.shadowColor = RAINBOW_COLORS[line];
    drawingContext.shadowBlur = 7 + strength * 9;
    const center = baseline + (line - 3) * 9;
    const amplitude = strength * 78 * (0.8 + Math.sin(line / 6 * Math.PI) * 0.2);
    beginShape();
    for (let i = 0; i < outputSamples.length; i++) {
      const u = i / (outputSamples.length - 1);
      const x = margin + u * (SCENE.width - margin * 2);
      const taper = Math.pow(Math.sin(Math.PI * u), 0.8);
      const broad = Math.sin(u * Math.PI * 2 * (1.5 + rainbowMotion.low * 1.5) - phase + line * 0.13);
      const detail = Math.sin(u * Math.PI * 2 * (4 + rainbowMotion.mid * 4 + rainbowMotion.high * 7) + phase * 1.3 + line * 0.18);
      const before = outputSamples[Math.max(0, i - 1)];
      const after = outputSamples[Math.min(outputSamples.length - 1, i + 1)];
      const audio = (before + outputSamples[i] + after) / (3 * peak);
      const shape = broad * (0.7 - rainbowMotion.high * 0.2)
        + detail * (0.22 + rainbowMotion.high * 0.18) + audio * 0.12;
      vertex(x, center + shape * amplitude * taper);
    }
    endShape();
  }
  pop();
}

// ── Avatar tracking and artwork ──
let video;
let faces = [];
let modelReady = false;
let loadError = false;
let artError = false;
let artwork;
let avatarImages = {};
let pupilBuffer;
let pupilCache = { x: null, y: null };
let gaze = { x: 0, y: 0 };
const props = { microphone: { raised: false, progress: 0, time: null } };
const microphone = props.microphone;
const HAIR_DAMPING = 18; // 越大越快收稳，不产生弹簧回弹。
let hairMotion = { angle: 0, time: null, rootX: null };

const ART_PATH = "../week9/assets/avatar-half-v2/";
const RENDER_SCALE = 0.5;
const MIRROR_TRACKING = true;
const BLINK_THRESHOLD = 0.76;
let eyeBaseline = null;
let eyeSamples = [];
let eyesClosed = false;

let browBaseline = null;
let browSamples = [];
let browExpression = "browsNeutral";
let browCandidate = "browsNeutral";
let browCandidateFrames = 0;
let browCalibrationStart = null;
function resetBrowCalibration() {
  browCalibrationStart = null;
  browBaseline = null;
  browSamples = [];
  browExpression = "browsNeutral";
  browCandidate = "browsNeutral";
  browCandidateFrames = 0;
}
const MOUTH = { gain: 2.6, filterMs: 24, confirmMs: 25, holdMs: 100, bridgeMs: 100 };
let mouth;
function resetMouthCalibration() {
  mouth = { baseline: null, samples: [], started: null, filtered: null, lastInput: null,
    smiling: false, candidate: "mouthClosed", candidateAt: 0, target: "mouthClosed",
    shownAt: -Infinity, bridgeUntil: 0 };
}
resetMouthCalibration();
function keyPressed(event) {
  if (event.metaKey || event.ctrlKey || event.altKey || event.repeat) return;
  if (event.target?.matches("input, textarea, select, [contenteditable=true]")) return;
  if (event.code === "Backspace") {
    recalibrateAvatar();
    return false;
  }
  if (event.code === "F2") {
    toggleCameraPreview();
    return false;
  }
  if (event.code === "F1") {
    toggleHelp();
    return false;
  }
}

let avatar = {
  x: 480,
  y: 259.2,
  scale: 1,
  angle: 0,
  eyeOpen: 1,
  mouthLayer: "mouthClosed",
  blinkUntil: 0
};

// 图层保留 PSD 坐标；只缩小渲染，逐张加载以降低内存峰值。
async function loadAvatarArtwork() {
  try {
    artwork = await loadJSON(ART_PATH + "manifest.json");
    avatar.x = artwork.anchor.x;
    avatar.y = artwork.anchor.y;
    for (const [name, layer] of Object.entries(artwork.layers)) {
      avatarImages[name] = await loadImage(ART_PATH + layer.file);
    }
    const eye = artwork.layers.eyeWhite;
    pupilBuffer = createGraphics(Math.ceil(eye.width * RENDER_SCALE), Math.ceil(eye.height * RENDER_SCALE));
    pupilBuffer.pixelDensity(1);
    artworkReady = true;
    setStatus("Click Start camera to control your avatar.");
  } catch (error) {
    artError = true;
    setStatus("Artwork failed to load: " + error.message);
    console.error(error);
  }
}

async function startTracking(kind, options, callback) {
  try {
    const model = await ml5[kind](options);
    model.detectStart(video, callback);
    if (kind === "faceMesh") modelReady = true;
    else handReady = true;
  } catch (error) {
    console.error(kind, error);
    if (kind === "faceMesh") loadError = true;
    else handError = true;
  }
}

// 表情每次使用新的检测结果更新，避免绘图帧重复参与校准。
function gotFaces(results) {
  faces = results;
  const points = results[0]?.keypoints;
  if (points && points.length >= 468) {
    updateEyes(points);
    updateBrows(points);
    updateGaze(points);
    updateMouth(points);
  }
}

function drawTrackedAvatar() {
  if (!artworkReady || artError) return;
  const points = faces[0]?.keypoints;
  if (points?.length >= 468) updateAvatar(points);
  advanceMouth(millis());
  updateHairPhysics();
  updateMicrophone();

  // 把原来的 PSD 坐标系放在鼓后面，保留表情、视线和头发惯性。
  push();
  translate(260, -12);
  scale(760 / (artwork.canvas.width * RENDER_SCALE));
  drawAvatar();
  pop();

  if (cameraStarting) setStatus("Starting camera and tracking...");
  else if (loadError) setStatus("Face tracking could not load. Try reloading the page.");
  else if (cameraActive && !modelReady) setStatus("Loading face tracking...");
  else if (modelReady && !points?.length) setStatus("Please face the camera.");
  else if (modelReady && (!mouth.baseline || !browBaseline)) setStatus("Keep your eyes open and face relaxed. Calibrating...");
  else if (modelReady) setStatus(handError ? "Face tracking on; hand gestures unavailable." : "");
  drawHandPreview();
}

function updateAvatar(points) {
  const bounds = getFaceBounds(points);
  const eyeLineAngle = atan2(
    points[263].y - points[33].y,
    points[263].x - points[33].x
  );

  const cameraX = MIRROR_TRACKING ? video.width - bounds.centerX : bounds.centerX;
  const targetX = artwork.anchor.x + (cameraX / video.width - 0.5) * artwork.canvas.width * 0.35;
  const targetY = artwork.anchor.y + (bounds.centerY / video.height - 0.5) * artwork.canvas.height * 0.25;
  const targetAngle = MIRROR_TRACKING ? -eyeLineAngle : eyeLineAngle;
  const distanceRatio = bounds.width / 150;
  const targetScale = constrain(Math.pow(distanceRatio, 1.35), 0.80, 1.80);

  avatar.x = lerp(avatar.x, targetX, 0.2);
  avatar.y = lerp(avatar.y, targetY, 0.2);
  avatar.scale = lerp(avatar.scale, targetScale, 0.25);
  avatar.angle = lerp(avatar.angle, constrain(targetAngle, -0.35, 0.35), 0.2);

}
// 只使用新检测帧采样，统一用眼距归一化，避免张嘴变宽时冲淡开合量。
function measureMouth(points) {
  const left = points[61], right = points[291], upper = points[13];
  const width = Math.max(pointDistance(left, right), 1);
  const eyeSpan = Math.max(pointDistance(points[33], points[263]), 1);
  let nx = -(right.y - left.y) / width, ny = (right.x - left.x) / width;
  if (nx * (points[152].x - points[10].x) + ny * (points[152].y - points[10].y) < 0) {
    nx = -nx; ny = -ny;
  }
  return {
    gap: pointDistance(upper, points[14]) / eyeSpan,
    width: width / eyeSpan,
    lift: ((upper.x - (left.x + right.x) / 2) * nx
      + (upper.y - (left.y + right.y) / 2) * ny) / eyeSpan
  };
}
function updateMouth(points) {
  const now = millis(), raw = measureMouth(points);
  if (!Object.values(raw).every(Number.isFinite)) return;
  if (!mouth.baseline) {
    if (mouth.started === null) mouth.started = now;
    mouth.samples.push(raw);
    if (now - mouth.started >= 800 && mouth.samples.length >= 15) {
      const gaps = mouth.samples.map(sample => sample.gap).sort((a, b) => a - b);
      mouth.baseline = { gap: gaps[Math.floor(gaps.length * 0.2)],
        width: median(mouth.samples, "width"), lift: median(mouth.samples, "lift") };
      mouth.samples = [];
    }
    return;
  }
  const base = mouth.baseline;
  if (raw.gap < base.gap) base.gap += (raw.gap - base.gap) * 0.2;
  const current = {
    gap: Math.max(0, raw.gap - base.gap) / base.width * MOUTH.gain,
    width: raw.width / base.width,
    lift: (raw.lift - base.lift) / base.width
  };
  const dt = mouth.lastInput === null ? 33 : now - mouth.lastInput;
  const alpha = 1 - Math.exp(-Math.max(dt, 1) / MOUTH.filterMs);
  if (!mouth.filtered || dt > 250) mouth.filtered = current;
  else for (const key of Object.keys(current)) mouth.filtered[key] += (current[key] - mouth.filtered[key]) * alpha;
  mouth.lastInput = now;
  const { gap, width, lift } = mouth.filtered;
  mouth.smiling = width > (mouth.smiling ? 1.02 : 1.045)
    && lift > (mouth.smiling ? 0.004 : 0.009);
  const next = classifyMouth(gap, width, mouth.smiling, mouth.target);
  if (next !== mouth.candidate) { mouth.candidate = next; mouth.candidateAt = now; }
  if (now - mouth.candidateAt >= MOUTH.confirmMs) mouth.target = next;
}
// 露齿笑专用 Open；说话用 Wide，收圆用 Round；中间状态只用闭嘴。
function classifyMouth(gap, width, smiling, previous) {
  if (smiling) {
    if (gap < 0.018) return "mouthRelaxed";
    return gap > (previous === "mouthOpen" ? 0.022 : 0.035) ? "mouthOpen" : "mouthClosed";
  }
  const round = gap > (previous === "mouthRound" ? 0.050 : 0.075)
    && width < (previous === "mouthRound" ? 0.985 : 0.95);
  if (round || (gap > 0.24 && width < 1.04)) return "mouthRound";
  if (gap > (previous === "mouthWide" ? 0.040 : 0.065)) return "mouthWide";
  return "mouthClosed";
}
// 显示状态与识别状态分离：不排队，最短停留防闪动，大嘴型之间强制闭嘴。
function advanceMouth(now) {
  if (!mouth.baseline) { avatar.mouthLayer = "mouthClosed"; return; }
  if (mouth.lastInput !== null && now - mouth.lastInput > 400) mouth.target = "mouthClosed";
  const current = avatar.mouthLayer, next = mouth.target;
  if (now < mouth.bridgeUntil || current === next || now - mouth.shownAt < MOUTH.holdMs) return;
  const large = name => ["mouthOpen", "mouthWide", "mouthRound"].includes(name);
  avatar.mouthLayer = large(current) && large(next) ? "mouthClosed" : next;
  mouth.shownAt = now;
  if (large(current) && large(next)) mouth.bridgeUntil = now + MOUTH.bridgeMs;
}

function getFaceBounds(points) {
  let minX = video.width;
  let maxX = 0;
  let minY = video.height;
  let maxY = 0;

  for (const point of points) {
    minX = min(minX, point.x);
    maxX = max(maxX, point.x);
    minY = min(minY, point.y);
    maxY = max(maxY, point.y);
  }

  return {
    width: maxX - minX,
    centerX: (minX + maxX) / 2,
    centerY: (minY + maxY) / 2
  };
}
// 根据自然睁眼幅度归一化，短暂保留眨眼以便看清。
function updateEyes(points) {
  const ratio = getEyeOpenRatio(points);
  if (!Number.isFinite(ratio) || ratio <= 0) return;
  if (eyeSamples.length < 20) {
    eyeSamples.push(ratio);
    const sorted = [...eyeSamples].sort((a, b) => a - b);
    eyeBaseline = sorted[Math.floor((sorted.length - 1) * 0.8)];
  }
  const openness = ratio / Math.max(eyeBaseline, 0.01);
  eyesClosed = openness < (eyesClosed ? 0.86 : BLINK_THRESHOLD);
  if (eyesClosed) avatar.blinkUntil = millis() + 65;
  if (eyesClosed || millis() < avatar.blinkUntil) avatar.eyeOpen = 0;
  else avatar.eyeOpen = openness < 0.88 ? 0.5 : 1;
}

function getEyeOpenRatio(points) {
  return [[159,145,33,133], [386,374,263,362]].reduce((sum, ids) => {
    const [top, bottom, left, right] = ids.map(id => points[id]);
    return sum + pointDistance(top, bottom) / pointDistance(left, right);
  }, 0) / 2;
}

// 缩放整个 PSD 坐标系；后发先画，后脑遮住发根连接处。
function drawAvatar() {
  push();
  scale(RENDER_SCALE);
  translate(avatar.x, avatar.y);
  scale(avatar.scale);
  translate(-artwork.anchor.x, -artwork.anchor.y);

  drawGravityHair();
  for (const name of ["headBack", "neck", "body", "face"]) {
    drawArtLayer(name, name === "headBack" || name === "face");
  }

  const eyes = avatar.eyeOpen < 0.22 ? "eyesClosed"
    : avatar.eyeOpen < 0.75 ? "eyesHalf" : "eyesOpen";
  if (eyes !== "eyesClosed") drawPupils();
  drawArtLayer(eyes, true);

  drawArtLayer(avatar.mouthLayer, true);

  drawArtLayer("frontHair", true);
  drawArtLayer(browExpression, true);
  drawMicrophone();
  pop();
}

function drawArtLayer(name, followsHead = false) {
  const layer = artwork.layers[name];
  push();
  if (followsHead) {
    rotateHead();
  }
  image(avatarImages[name], layer.x, layer.y, layer.width, layer.height);
  pop();
}

function setStatus(message) {
  const element = document.getElementById("avatar-load-status");
  if (!element) return;
  if (element.textContent !== message) element.textContent = message;
  element.hidden = !message;
}
let hands = [];
let handReady = false;
let handError = false;
let handUpdatedAt = 0;
let handStates = new Map();
let handPanel, handPreview;
const HAND_CHAINS = [[0,1,2,3,4], [0,5,6,7,8], [0,9,10,11,12],
  [0,13,14,15,16], [0,17,18,19,20], [5,9,13,17]];

function pointDistance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}
function jointAngle(a, b, c) {
  const ux = a.x - b.x, uy = a.y - b.y;
  const vx = c.x - b.x, vy = c.y - b.y;
  const length = Math.hypot(ux, uy) * Math.hypot(vx, vy);
  if (length < 0.001) return 0;
  return Math.acos(Math.max(-1, Math.min(1, (ux * vx + uy * vy) / length))) * 180 / Math.PI;
}
function classifyGestureFeatures(fingers, pinched) {
  const [index, middle, ring, pinky] = fingers;
  if (pinched) return "Pinch";
  if (index && middle && ring && pinky) return "Palm";
  if (!index && !middle && !ring && !pinky) return "Fist";
  if (index && middle && !ring && !pinky) return "Peace";
  if (index && !middle && !ring && !pinky) return "Point";
  return "Other";
}
// 按手掌尺度和关节夹角判断手势，减小距离、旋转的影响。
function classifyHand(points) {
  if (!points || points.length < 21) return "Other";
  const palm = Math.max(pointDistance(points[0], points[9]), 1);
  const fingers = [5,9,13,17].map(base =>
    jointAngle(points[base], points[base + 1], points[base + 3]) > 150 &&
    pointDistance(points[base + 3], points[0]) > pointDistance(points[base + 1], points[0]) * 1.08
  );
  const pinched = pointDistance(points[4], points[8]) / palm < 0.28
    && pointDistance(points[8], points[0]) / palm > 1.05;
  return classifyGestureFeatures(fingers, pinched);
}
function gotHands(results) {
  const now = millis();
  if (now - handUpdatedAt > 500) handStates.clear();
  handUpdatedAt = now;
  const active = new Set();
  hands = results.filter(hand => hand.keypoints?.length >= 21).map((hand, i) => {
    const id = hand.handedness || String(i);
    active.add(id);
    const gesture = classifyHand(hand.keypoints);
    let state = handStates.get(id);
    if (!state) state = { candidate: gesture, count: 0, label: "Detecting..." };
    if (state.candidate === gesture) state.count++;
    else { state.candidate = gesture; state.count = 1; }
    if (state.count >= 2) state.label = gesture;
    handStates.set(id, state);
    const action = state.count < 2 ? 0
      : gesture === "Point" && isIndexRaised(hand.keypoints) ? 1
      : gesture === "Palm" ? -1 : 0;
    return { ...hand, gesture: state.label, action };
  });
  for (const id of handStates.keys()) if (!active.has(id)) handStates.delete(id);
  if (hands.some(hand => hand.action === -1)) putDownProps();
  else if (hands.some(hand => hand.action === 1)) microphone.raised = true;
}
function createHandPanel() {
  handPanel = document.getElementById("camera-preview");
  handPreview = document.getElementById("camera-canvas");
}
function drawHandPreview() {
  if (!handPanel || handPanel.hidden) return;
  const ctx = handPreview.getContext("2d");
  ctx.clearRect(0, 0, 320, 240);
  ctx.save();
  ctx.scale(320 / video.width, 240 / video.height);
  if (MIRROR_TRACKING) { ctx.translate(video.width, 0); ctx.scale(-1, 1); }
  if (video.elt.readyState >= 2) ctx.drawImage(video.elt, 0, 0, video.width, video.height);
  const visibleHands = millis() - handUpdatedAt < 500 ? hands : [];
  for (const hand of visibleHands) {
    ctx.strokeStyle = "#6affcf";
    ctx.lineWidth = 4;
    for (const chain of HAND_CHAINS) {
      ctx.beginPath();
      chain.forEach((id, i) => {
        const point = hand.keypoints[id];
        if (i === 0) ctx.moveTo(point.x, point.y);
        else ctx.lineTo(point.x, point.y);
      });
      ctx.stroke();
    }
    ctx.fillStyle = "#ffdd70";
    for (const point of hand.keypoints) {
      ctx.beginPath(); ctx.arc(point.x, point.y, 5, 0, Math.PI * 2); ctx.fill();
    }
  }
  ctx.restore();
}

function updateGaze(points) {
  if (points.length < 478) { gaze.x = 0; gaze.y = 0; return; }
  const readings = [[468,33,133,159,145], [473,362,263,386,374]].map(ids => {
    const [iris, a, b, top, bottom] = ids.map(id => points[id]);
    const dx = b.x - a.x, dy = b.y - a.y;
    const span = Math.max(Math.hypot(dx, dy), 1);
    const ux = dx / span, uy = dy / span;
    const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
    const eyeHeight = Math.max(Math.hypot(top.x - bottom.x, top.y - bottom.y), 1);
    return {
      x: ((iris.x - cx) * ux + (iris.y - cy) * uy) / span,
      y: ((iris.x - (top.x + bottom.x) / 2) * -uy
        + (iris.y - (top.y + bottom.y) / 2) * ux) / eyeHeight
    };
  });
  const horizontal = (readings[0].x + readings[1].x) / 2;
  const vertical = (readings[0].y + readings[1].y) / 2;
  gaze.x = lerp(gaze.x, constrain(horizontal * (MIRROR_TRACKING ? -120 : 120), -24, 24), 0.45);
  gaze.y = lerp(gaze.y, constrain(vertical * 16, -12, 12), 0.45);
}

// 眼珠仅在视线变化时重绘，并以眼白透明度裁切。
function drawPupils() {
  const white = artwork.layers.eyeWhite;
  const pupils = artwork.layers.pupils;
  drawArtLayer("eyeWhite", true);
  if (pupilCache.x !== gaze.x || pupilCache.y !== gaze.y) {
    pupilBuffer.clear();
    pupilBuffer.push();
    pupilBuffer.scale(RENDER_SCALE);
    pupilBuffer.image(avatarImages.pupils,
      pupils.x - white.x + gaze.x, pupils.y - white.y + gaze.y,
      pupils.width, pupils.height);
    pupilBuffer.drawingContext.globalCompositeOperation = "destination-in";
    pupilBuffer.image(avatarImages.eyeWhite, 0, 0, white.width, white.height);
    pupilBuffer.drawingContext.globalCompositeOperation = "source-over";
    pupilBuffer.pop();
    pupilCache = { x: gaze.x, y: gaze.y };
  }
  push();
  rotateHead();
  image(pupilBuffer, white.x, white.y, white.width, white.height);
  pop();
}

// 用眼角作为眉毛参照，避免眨眼被误算为皱眉。
function getBrowMetrics(points) {
  const left = points[33], right = points[263];
  const dx = right.x - left.x, dy = right.y - left.y;
  const span = Math.max(Math.hypot(dx, dy), 1);
  let nx = -dy / span, ny = dx / span;
  if (nx * (points[152].x - points[10].x) + ny * (points[152].y - points[10].y) < 0) {
    nx = -nx; ny = -ny;
  }
  const vertical = (a, b) => (a.x - b.x) * nx + (a.y - b.y) * ny;
  const distance = (a, b) => Math.max(pointDistance(a, b), 1);
  const leftSpan = distance(points[33], points[133]);
  const rightSpan = distance(points[362], points[263]);
  return {
    height: (vertical({x:(points[33].x+points[133].x)/2, y:(points[33].y+points[133].y)/2}, points[105]) / leftSpan
      + vertical({x:(points[362].x+points[263].x)/2, y:(points[362].y+points[263].y)/2}, points[334]) / rightSpan) / 2,
    innerGap: distance(points[107], points[336]) / span
  };
}

function classifyBrows(height, contraction, previous) {
  if (height > (previous === "browsRaised" ? 0.020 : 0.035)) return "browsRaised";
  const lowering = previous === "browsSad" ? -0.030 : -0.050;
  const tightening = previous === "browsSad" ? 0.018 : 0.030;
  if (height < lowering && contraction > tightening) return "browsSad";
  return "browsNeutral";
}

// 自动采样 1.5 秒；正常眉立即恢复，表情连续确认后再切换。
function updateBrows(points) {
  const metrics = getBrowMetrics(points);
  if (!Number.isFinite(metrics.height) || !Number.isFinite(metrics.innerGap)) return;
  if (!browBaseline) {
    browExpression = "browsNeutral";
    if (browCalibrationStart === null) browCalibrationStart = millis();
    browSamples.push(metrics);
    if (millis() - browCalibrationStart >= 1500 && browSamples.length >= 15) {
      browBaseline = { height: median(browSamples, "height"), innerGap: median(browSamples, "innerGap") };
    }
    return;
  }
  const candidate = classifyBrows(
    metrics.height - browBaseline.height,
    browBaseline.innerGap - metrics.innerGap,
    browExpression
  );
  if (candidate === browCandidate) browCandidateFrames++;
  else { browCandidate = candidate; browCandidateFrames = 1; }
  const requiredFrames = candidate === "browsSad" ? 3 : 2;
  if (candidate === "browsNeutral" || browCandidateFrames >= requiredFrames) browExpression = candidate;
}

function getHairRoot() {
  return artwork.hairPivot || { x: 1470, y: 850 };
}
function getHairRootScreenX() {
  const root = getHairRoot(), pivot = artwork.headPivot;
  const dx = root.x - pivot.x, dy = root.y - pivot.y;
  return avatar.x + avatar.scale * (pivot.x - artwork.anchor.x
    + Math.cos(avatar.angle) * dx - Math.sin(avatar.angle) * dy);
}
// 后发保持下垂，只保留小幅惯性
function updateHairPhysics() {
  const now = millis() / 1000, rootX = getHairRootScreenX();
  const dt = hairMotion.time === null ? 0 : now - hairMotion.time;
  if (dt > 0 && dt < 0.2) {
    const sway = constrain((rootX - hairMotion.rootX) / dt * 0.00004, -0.035, 0.035);
    const target = constrain(avatar.angle * 0.35 + sway, -0.16, 0.16);
    hairMotion.angle = lerp(hairMotion.angle, target, 1 - Math.exp(-HAIR_DAMPING * dt));
  }
  hairMotion.time = now;
  hairMotion.rootX = rootX;
}
// 先连接到头部，再围绕发根反向抵消歪头角度。
function drawGravityHair() {
  const root = getHairRoot();
  const layer = artwork.layers.backHair;
  push();
  rotateHead();
  translate(root.x, root.y);
  rotate(hairMotion.angle - avatar.angle);
  translate(-root.x, -root.y);
  image(avatarImages.backHair, layer.x, layer.y, layer.width, layer.height);
  pop();
}

function median(samples, field) {
  const values = samples.map(sample => sample[field]).sort((a, b) => a - b);
  const mid = Math.floor(values.length / 2);
  return values.length % 2 ? values[mid] : (values[mid - 1] + values[mid]) / 2;
}

function rotateHead() {
  const { x, y } = artwork.headPivot;
  translate(x, y);
  rotate(avatar.angle);
  translate(-x, -y);
}

// 道具触发后保持；张开五指统一收回，后续道具也放入 props。
function putDownProps() {
  for (const prop of Object.values(props)) prop.raised = false;
}
function isIndexRaised(points) {
  const dx = points[8].x - points[5].x;
  const up = points[5].y - points[8].y;
  return up > pointDistance(points[0], points[9]) * 0.45 && Math.abs(dx) < up * 0.8;
}
function updateMicrophone() {
  const now = millis() / 1000;
  const dt = microphone.time === null ? 0 : Math.min(now - microphone.time, 0.05);
  const target = microphone.raised ? 1 : 0;
  microphone.progress = lerp(microphone.progress, target, 1 - Math.exp(-10 * dt));
  if (Math.abs(target - microphone.progress) < 0.001) microphone.progress = target;
  microphone.time = now;
}
function drawMicrophone() {
  if (microphone.progress === 0) return;
  const layer = artwork.layers.microphone;
  const { width, height } = artwork.canvas;
  // 进入位置和裁切范围都使用人物的 PSD 画布，与屏幕尺寸无关。
  const travel = height - layer.y + 40;
  drawingContext.save();
  drawingContext.beginPath();
  drawingContext.rect(0, 0, width, height);
  drawingContext.clip();
  image(avatarImages.microphone, layer.x, layer.y + travel * (1 - microphone.progress),
    layer.width, layer.height);
  drawingContext.restore();
}

// ── Drum synthesis and keyboard input ──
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

function setupDrums() {
  Tone.getContext().lookAhead = 0.01;
  const limiter = new Tone.Limiter(-3).toDestination();
  output = new Tone.Volume(-6).connect(limiter);
  waveform = new Tone.Waveform(256);
  limiter.connect(waveform);
  buildSounds();

  pads.forEach(pad => {
    const articulations = drums.filter(item => item.pad === pad.id);
    pad.key = articulations.map(item => item.key).join(" / ");
    const button = createButton("");
    button.parent("hit-areas");
    button.class("drum-hit-area");
    button.attribute("aria-label", pad.label + " (" + pad.key + ")");
    button.style("left", (KIT.x + (pad.x - pad.r) * KIT.scale) / SCENE.width * 100 + "%");
    button.style("top", (KIT.y + (pad.y - pad.r) * KIT.scale) / SCENE.height * 100 + "%");
    button.style("width", pad.r * 2 * KIT.scale / SCENE.width * 100 + "%");
    button.style("height", pad.r * 2 * KIT.scale / SCENE.height * 100 + "%");
    bindPointer(button.elt, articulations[0].id);
    padButtons[pad.id] = button.elt;
  });

  // 鼓键保持原来的映射；校准改用 Backspace，预览改用 F2。
  window.addEventListener("keydown", handleKeyDown);
  window.addEventListener("keyup", handleKeyUp);
  window.addEventListener("blur", clearHeld);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) clearHeld();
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
    registerDrumWave(id);
    let drum = drums.find(item => item.id === id);
    let pad = pads.find(item => item.id === drum.pad);
    pad.hitAt = performance.now();
    ripples.push({ x: pad.x, y: pad.y, radius: pad.r, started: performance.now(), hue: hitCount * 19 % 360 });
    let button = controlButtons[id];
    button?.classList.add("hit");
    clearTimeout(hitTimers[id]);
    hitTimers[id] = setTimeout(() => button?.classList.remove("hit"), 180);
  });
  hitCount += batch.length;
  let labels = [...new Set(batch)].map(id => drums.find(drum => drum.id === id).label);
  document.querySelector("#status").textContent = labels.join(" + ") + " · " + hitCount + " HITS";
}

function drawDrumKit() {
  push();
  translate(KIT.x, KIT.y);
  scale(KIT.scale);
  stroke("#b9b3a7");
  strokeWeight(3);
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


