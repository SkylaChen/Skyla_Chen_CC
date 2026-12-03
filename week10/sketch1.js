let mySound;

function preload() {
  mySound = loadSound("assets/sound.mp3");
}

function setup() {
  createCanvas(400, 400);
}

function draw() {
  background(220);
  text("Click to play sound", 100, 100);
}

function mousePressed() {
  mySound.play();
}