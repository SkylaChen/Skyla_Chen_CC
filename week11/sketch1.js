// Week 11 · Tone.js：点击琴键，播放音符

let synth;
let notes = ["C4", "D4", "E4", "F4", "G4", "A4", "B4", "C5"];
let shortcuts = ["a", "s", "d", "f", "g", "h", "j", "k"];
let keyColors = ["#ee9477", "#e6b16b", "#d8c571", "#a8bf8b",
                 "#87b7b3。 "#8caac8", "#a698c3", "#c695b1"];
let activeKey = -1;
let lastPlayed = 0;
let keyWidth;
let gap = 8;
let margin = 20;

function setup() {
  let canvas = createCanvas(min(windowWidth - 40, 800), 280);
  canvas.parent("instrument");
  textFont("Helvetica, Arial, sans-serif");

  // 创建合成器，并连接到扬声器。
  synth = new Tone.Synth({
    oscillator: { type: "triangle" }
  }).toDestination();
  synth.volume.value = -12;
}

function draw() {
  background("#f4f0e7");
  keyWidth = (width - margin * 2 - gap * 7) / 8;

  for (let i = 0; i < notes.length; i++) {
    let x = margin + i * (keyWidth + gap);
    let isPlaying = i === activeKey && millis() - lastPlayed < 250;
    let isHovered = mouseX >= x && mouseX <= x + keyWidth &&
                    mouseY >= 16 && mouseY <= 226;

    // 琴键发声时向下移动一点，并改变颜色。
    noStroke();
    fill("#dcd5c8");
    rect(x, 22, keyWidth, 210, 12);
    fill(isPlaying || isHovered ? keyColors[i] : "#fffcf6");
    rect(x, isPlaying ? 21 : 16, keyWidth, 210, 12);

    fill("#333c3b");
    textAlign(CENTER, CENTER);
    textSize(min(20, keyWidth * 0.4));
    text(notes[i], x + keyWidth / 2, 166);
    fill("#807c73");
    textSize(12);
    text(shortcuts[i].toUpperCase(), x + keyWidth / 2, 202);
  }
}

function mousePressed() {
  if (mouseY < 16 || mouseY > 226) return;

  for (let i = 0; i < notes.length; i++) {
    let x = margin + i * (keyWidth + gap);
    if (mouseX >= x && mouseX <= x + keyWidth) {
      playNote(i);
      return;
    }
  }
}

function keyPressed(event) {
  if (event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
  let index = shortcuts.indexOf(key.toLowerCase());
  if (index !== -1) playNote(index);
}

async function playNote(index) {
  // 浏览器需要用户先点击或按键，才允许启动声音。
  await Tone.start();

  // 第一个参数是音高，第二个参数是按住音符的时长。
  synth.triggerAttackRelease(notes[index], "8n");
  activeKey = index;
  lastPlayed = millis();
  select("#status").html("正在演奏 " + notes[index]);
}

function windowResized() {
  resizeCanvas(min(windowWidth - 40, 800), 280);
}
