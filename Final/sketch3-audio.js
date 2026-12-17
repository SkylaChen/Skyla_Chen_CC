// Sketch3 的界面适配层。其他项目直接导入 sound.js 即可。
import { createSound, microphones } from './sound.js';

const button = document.querySelector('#audio-toggle');
const status = document.querySelector('#status');
const roles = ['voice', 'guitar'];
const selectors = roles.map(role => document.querySelector('#' + role + '-device'));
const meters = roles.map(role => document.querySelector('#' + role + '-meter'));
let running = false, lastUiAt = 0, warningUntil = 0;
function showError(error) {
  status.textContent = error.message;
  warningUntil = performance.now() + 4000;
}
const sound = createSound({ onError: showError });

async function refresh() {
  const devices = await microphones();
  selectors.forEach((select, i) => {
    select.replaceChildren(new Option('Off', ''));
    devices.forEach((d, index) => {
      const option = new Option(d.label || 'Mic ' + (index + 1), d.deviceId);
      option.disabled = d.deviceId === sound.device(roles[1 - i]);
      select.add(option);
    });
    select.value = sound.device(roles[i]);
  });
}

selectors.forEach((select, i) => {
  select.addEventListener('change', async () => {
    if (!running) return;
    try { await sound.select(roles[i], select.value); warningUntil = 0; }
    catch (error) { showError(error); }
    await refresh().catch(showError);
  });
});

button.onclick = async () => {
  button.disabled = true;
  warningUntil = 0;
  try {
    if (running) {
      running = false;
      await sound.stop();
      selectors.forEach(s => s.replaceChildren(new Option('Start audio to select', '')));
      meters.forEach(m => { m.value = 0; });
      status.textContent = 'Audio off';
    } else {
      status.textContent = 'Starting audio…';
      await sound.start();
      running = true;
      await refresh();
    }
  } catch (error) { showError(error); }
  finally {
    button.textContent = running ? 'Stop audio' : 'Start audio';
    button.disabled = false;
  }
};
navigator.mediaDevices?.addEventListener('devicechange', () => {
  if (running) refresh().catch(showError);
});
window.addEventListener('pagehide', () => {
  running = false;
  button.textContent = 'Start audio';
  void sound.stop();
});

export function sampleAudio(dt, now) {
  const frame = sound.read(now);
  if (running && now - lastUiAt > 110) {
    lastUiAt = now;
    const { voiceLevel, guitarLevel } = frame;
    meters[0].value = voiceLevel;
    meters[1].value = guitarLevel;
    const raw = Math.round(frame.guitarInput * 10000) / 100;
    meters[1].title = 'Microphone RMS ' + raw + '%';
    const signal = frame.duet ? ' · Duet' : guitarLevel < 0.01 && frame.guitarInput > 0.0015 ? ' · Input detected' : '';
    if (now > warningUntil) {
      status.textContent = `Voice ${Math.round(voiceLevel * 100)}% · Guitar ${Math.round(guitarLevel * 100)}%${signal}`;
    }
  }
  return { ...frame, rings: frame.bands };
}
