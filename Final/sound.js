import { createClassifier, listen } from './sketch3-yamnet.js';

const ANALYSER_FFT_SIZE = 2048;
const PITCH_LOW = 85;
const PITCH_HIGH = 900;
const pitchDifferences = new Float32Array(ANALYSER_FFT_SIZE / 2);

function smooth(current, target, rate, dt) { return current + (target - current) * (1 - Math.exp(-rate * dt)); }
function detectPitch(samples, sampleRate, low = PITCH_LOW) {
  const half = Math.floor(samples.length / 2);
  const minLag = Math.max(2, Math.floor(sampleRate / PITCH_HIGH));
  const maxLag = Math.min(half - 1, Math.ceil(sampleRate / low));
  // YIN uses the first clear period, so multiples of that period don't win.
  let cumulative = 0;
  for (let lag = 1; lag <= maxLag; lag++) {
    let difference = 0;
    for (let i = 0; i < half; i++) {
      const delta = samples[i] - samples[i + lag];
      difference += delta * delta;
    }
    cumulative += difference;
    pitchDifferences[lag] = cumulative > 0 ? difference * lag / cumulative : 1;
  }
  for (let lag = minLag; lag < maxLag; lag++) {
    if (pitchDifferences[lag] >= 0.16) continue;
    while (lag < maxLag && pitchDifferences[lag + 1] < pitchDifferences[lag]) lag++;
    const frequency = sampleRate / lag;
    return frequency >= low && frequency <= PITCH_HIGH ? frequency : null;
  }
  return null;
}


export async function microphones() {
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices.filter(d => d.kind === 'audioinput' && d.deviceId && d.deviceId !== 'communications');
}

// Call start() from a click. No DOM, renderer or microphone access on import.
export function createSound({ songGate = 0.022, voiceGain = 2.2, guitarGate = 0.055, guitarGain = 2,
  strumGate = 0.11, loudRms = 0.023,
  onError = console.warn } = {}) {
  const inputs = { voice: { level: 0 }, guitar: { level: 0 } };
  let audioContext, model, lastRead, voicePitchHz = null, lastPitchAt = 0;
  let strumming = false, guitarPresence = 0;

  function yamnetScore(role, category, now) {
    const mic = inputs[role].capture;
    if (!mic || mic.track.muted || mic.track.readyState !== 'live' || now - mic.scoredAt > 1600) return 0;
    return mic.scores?.[category] ?? 0;
  }

  function readRms(capture) {
    if (!capture || !audioContext || audioContext.state !== 'running' || capture.track.muted) return 0;
    capture.analyser.getFloatTimeDomainData(capture.samples);
    let sum = 0;
    for (const sample of capture.samples) sum += sample * sample;
    return Math.sqrt(sum / capture.samples.length);
  }

  // Keep short events until the next YAMNet window confirms the instrument.
  function measureStrings(capture, rms, now) {
    const state = capture.notes ??= { checked: -Infinity, noteAt: -Infinity,
      chordAt: -Infinity, previous: null, loudFrames: 0, band: 0, strength: 0 };
    if (now - state.checked < 32) return state;
    if (now - state.checked > 120) {
      state.previous = null;
      state.loudFrames = 0;
    }
    state.checked = now;
    const hz = rms > 0.0015 ? detectPitch(capture.samples, audioContext.sampleRate, 75) : null;
    if (hz && state.previous && Math.abs(Math.log2(hz / state.previous)) < 0.065) {
      // Standard tuning, first three frets. Boundaries just below D3 and B3.
      state.band = hz < 142 ? 0 : hz < 240 ? 1 : 2;
      state.noteAt = now;
      state.strength = Math.min(1, 0.38 + rms * 16);
      // Cancel stale chord evidence once the pick attack settles into a note.
      state.chordAt = -Infinity;
    }
    // Never count the first pitched frame as evidence for a chord.
    state.loudFrames = !hz && rms >= loudRms ? state.loudFrames + 1 : 0;
    state.previous = hz;
    if (state.loudFrames >= 4) state.chordAt = now;
    return state;
  }


  // Compare normalized spectral peaks, not raw levels (mic gains differ).
  function distinctSources(voiceRms, guitarRms) {
    const v = inputs.voice.capture, g = inputs.guitar.capture;
    if (!v || !g || Math.min(voiceRms, guitarRms) < 0.0015) return false;
    const end = Math.min(256, Math.ceil(3200 * ANALYSER_FFT_SIZE / audioContext.sampleRate));
    for (const mic of [v, g]) {
      mic.analyser.getFloatFrequencyData(mic.spectrum);
      mic.peak = -100;
      for (let i = 3; i < end; i++) mic.peak = Math.max(mic.peak, mic.spectrum[i]);
    }
    function standsOut(a, b) {
      for (let i = 3; i < end; i++) {
        const local = a.spectrum[i] - a.peak;
        if (local < -16 || local < a.spectrum[i-1] - a.peak || local < a.spectrum[i+1] - a.peak) continue;
        const other = Math.max(b.spectrum[i-1], b.spectrum[i], b.spectrum[i+1]) - b.peak;
        if (local - other > 8) return true;
      }
      return false;
    }
    return standsOut(v, g) && standsOut(g, v);
  }

  function classifyPlaying(now, guitarRms, voiceRms, duet) {
    const track = inputs.guitar.capture?.track;
    const primary = track?.readyState === 'live' && !track.muted ? 'guitar' : 'voice';
    const score = category => yamnetScore(primary, category, now);
    const pick = score('strum');
    const strings = score('guitar');
    const singing = score('voice');
    const reference = primary === 'guitar' ? yamnetScore('voice', 'strum', now) : 0;
    // Penalize ambiguous vocal windows, but preserve mixed singing + guitar.
    const ambiguity = duet ? 0 : singing * Math.max(0, 1 - strings / 0.18);
    const threshold = 0.065 + 0.13 * ambiguity - 0.015 * Math.min(1, reference / 0.15);
    strumming = pick >= threshold * (strumming ? 0.65 : 1);
    let playing = false;
    const input = inputs[primary];
    const bands = [0, 0, 0];
    let strum = 0, guitarPitchHz = null;
    if (input.capture && audioContext) {
      const event = measureStrings(input.capture, primary === 'guitar' ? guitarRms : voiceRms, now);
      // Require instrument evidence even for a clean pitch: singing also has pitch.
      const stable = now - event.noteAt < 260;
      const noteGate = guitarGate * (duet ? 0.22 : stable ? 0.55 : 1);
      const confirmed = strumming || strings >= noteGate + 0.035 * ambiguity;
      if (confirmed) input.capture.guitarUntil = now + 780;
      const sustaining = now < input.capture.guitarUntil && strings >= (duet ? 0.005 : 0.012) && (duet || stable || singing < 0.35);
      playing = confirmed || sustaining;
      if (playing) guitarPitchHz = event.previous;
      const chordAge = now - event.chordAt;
      const noteAge = now - event.noteAt;
      if (strumming && pick >= strumGate + 0.18 * ambiguity && chordAge < 850) {
        strum = Math.min(1, 0.83 + pick);
      } else if (playing && noteAge < 650) {
        bands[event.band] = event.strength * Math.exp(-noteAge / 500);
      }
    }
    return { strum, bands, guitarPitchHz, playing, level: input.level };
  }

  // Singing can coexist with a high guitar score. Use confidence to detect
  // presence, then let the selected vocal mic control the jet dynamics.
  function vocalLevel(role, now, rms, dt, duet) {
    const input = inputs[role];
    if (!input.capture) return 0;
    const singing = yamnetScore(role, 'singing', now) || 0;
    const voice = yamnetScore(role, 'voice', now);
    const guitar = Math.max(yamnetScore(role, 'guitar', now), yamnetScore(role, 'strum', now));
    // Boost soft vocals only after classification. Keep guitar and raw meters independent.
    const mic = input.capture;
    const target = 1 - Math.exp(-voiceGain * Math.max(0, rms - 0.0015) / 0.018);
    const previous = mic.vocalEnvelope ?? 0;
    mic.vocalEnvelope = smooth(previous, target, target > previous ? 24 : 6, dt);
    const support = role === 'voice' && yamnetScore('guitar', 'singing', now) >= songGate;
    const gate = songGate * (duet ? 0.32 : support ? 0.5 : 1);
    const speechGate = duet ? 0.035 : 0.04 + 0.16 * guitar;
    const detected = singing >= gate || voice >= speechGate;
    if (detected) mic.vocalUntil = now + 950;
    const continuing = now < mic.vocalUntil && (singing >= gate * 0.32 || voice >= speechGate * 0.5);
    return detected || continuing ? mic.vocalEnvelope : 0;
  }

  // 电平范围 0–1，音高单位 Hz，无法判断时返回 null。
  function read(now = performance.now()) {
    const dt = lastRead == null ? 1 / 60 : Math.max(0, Math.min(0.1, (now - lastRead) / 1000));
    lastRead = now;
    const voiceRms = readRms(inputs.voice.capture);
    const guitarRms = readRms(inputs.guitar.capture);
    const voiceTarget = Math.pow(1 - Math.exp(-Math.max(0, voiceRms - 0.003) / 0.032), 0.74);
    const guitarTarget = Math.pow(1 - Math.exp(-Math.max(0, guitarRms - 0.0012) / 0.025), 0.74);
    inputs.voice.level = smooth(inputs.voice.level, voiceTarget, voiceTarget > inputs.voice.level ? 18 : 4.8, dt);
    inputs.guitar.level = smooth(inputs.guitar.level, guitarTarget, guitarTarget > inputs.guitar.level ? 11 : 3.8, dt);

    // With two inputs, guitar-mic bleed cannot independently activate the jets.
    const vocalTrack = inputs.voice.capture?.track;
    const role = vocalTrack?.readyState === 'live' && !vocalTrack.muted ? 'voice' : 'guitar';
    const mic = inputs.guitar.capture;
    const vocalEvidence = yamnetScore('voice', 'singing', now) >= songGate * 0.32 ||
      yamnetScore('voice', 'voice', now) >= 0.035;
    const guitarEvidence = Math.max(yamnetScore('guitar', 'guitar', now), yamnetScore('guitar', 'strum', now));
    if (mic && vocalEvidence && guitarEvidence >= guitarGate * 0.22 &&
        now - (mic.spectrumAt ?? -Infinity) >= 65) {
      mic.spectrumAt = now;
      if (distinctSources(voiceRms, guitarRms)) mic.duetUntil = now + 550;
    }
    const duet = role === 'voice' && now < mic?.duetUntil && !mic.track.muted && vocalEvidence;
    const voice = vocalLevel(role, now, role === 'voice' ? voiceRms : guitarRms, dt, duet);
    const { strum, bands, guitarPitchHz, playing, level } = classifyPlaying(now, guitarRms, voiceRms, duet);
    guitarPresence = smooth(guitarPresence, playing ? 1 : 0, playing ? 14 : 5, dt);
    const guitar = Math.min(1, guitarGain * level) * guitarPresence;
    const pitchInput = inputs[role].capture;
    if (voice <= 0.08) voicePitchHz = null;
    if (pitchInput && voice > 0.08 && now - lastPitchAt > 80) {
      lastPitchAt = now;
      const hz = detectPitch(pitchInput.samples, audioContext.sampleRate);
      voicePitchHz = hz;
    }


    return { level: Math.max(inputs.voice.level, inputs.guitar.level), voiceLevel: voice, guitarLevel: guitar, strumLevel: strum, bands,
      voicePitchHz, guitarPitchHz, voiceRms, guitarRms,
      duet, guitarInput: inputs.guitar.capture ? guitarRms : voiceRms,
      singing: yamnetScore(role, 'singing', now), speech: yamnetScore(role, 'speech', now) };
  }

  function release(role) {
    const input = inputs[role];
    const mic = input.capture;
    input.capture = null;
    input.level = 0;
    strumming = false;
    guitarPresence = 0;
    voicePitchHz = null;
    if (!mic) return;
    mic.detach();
    mic.source.disconnect();
    mic.track.stop();
  }

  async function select(role, id) {
    if (!['voice', 'guitar'].includes(role)) throw new Error('Unknown microphone role');
    const input = inputs[role];
    const request = input.request = Symbol();
    if (!id) return release(role);
    const context = audioContext;
    if (!context || !model) throw new Error('Start audio first.');
    const audio = { echoCancellation: false, noiseSuppression: false, autoGainControl: false,
      channelCount: 1, deviceId: { exact: id } };
    const stream = await navigator.mediaDevices.getUserMedia({ audio });
    const track = stream.getAudioTracks()[0];
    try {
      if (request !== input.request || context !== audioContext) return track.stop();
      const other = inputs[role === 'voice' ? 'guitar' : 'voice'].capture;
      const actualId = track.getSettings().deviceId || id;
      if (other?.actualId === actualId) throw new Error('Select different microphones.');
      const analyser = context.createAnalyser();
      analyser.fftSize = ANALYSER_FFT_SIZE;
      analyser.smoothingTimeConstant = 0.45;
      const source = context.createMediaStreamSource(stream);
      source.connect(analyser);
      const mic = { id, actualId, track, source, analyser, spectrum: new Float32Array(257), samples: new Float32Array(analyser.fftSize) };
      mic.detach = listen(context, model, mic, onError);
      release(role);
      input.capture = mic;
      track.addEventListener('ended', () => {
        if (input.capture !== mic) return;
        release(role);
        onError(new Error(role + ' microphone disconnected'));
      }, { once: true });
    } catch (error) { track?.stop(); throw error; }
  }

  async function stop() {
    const context = audioContext;
    audioContext = null;
    lastRead = null;
    release('voice');
    release('guitar');
    model?.close();
    model = null;
    if (context && context.state !== 'closed') await context.close();
  }

  async function start({ voice, guitar } = {}) {
    if (audioContext) throw new Error('Audio already started.');
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('Use localhost or HTTPS.');
    const context = audioContext = new AudioContext();
    try {
      await context.resume();
      let devices = await microphones();
      if (!devices.some(d => d.label)) {
        const permission = await navigator.mediaDevices.getUserMedia({ audio: true });
        permission.getTracks().forEach(t => t.stop());
        devices = await microphones();
      }
      const physical = devices.filter(d => d.deviceId !== 'default');
      const headset = physical.find(d => /headset|headphones?|earbuds?|earpods|airpods|beats|耳[机機麦麥]/i.test(d.label));
      const builtIn = physical.find(d => /macbook|imac|built[ -]?in|internal|内[建置]|內[建置]/i.test(d.label));
      voice ??= headset?.deviceId ?? devices[0]?.deviceId;
      guitar ??= builtIn?.deviceId !== voice ? builtIn?.deviceId : null;
      if (guitar == null) guitar = devices.find(d => d.deviceId !== voice && d.deviceId !== 'default')?.deviceId;
      if (!voice && !guitar) throw new Error('No microphone available.');
      const classifier = await createClassifier(context);
      if (context !== audioContext) { classifier.close(); return; }
      model = classifier;
      if (voice) await select('voice', voice);
      if (context !== audioContext) return;
      if (guitar) {
        try { await select('guitar', guitar); }
        catch (error) { if (!inputs.voice.capture) throw error; onError(error); }
      }
    } catch (error) {
      if (context === audioContext) await stop();
      throw error;
    }
  }

  return { start, read, stop, select, device: role => inputs[role].capture?.id ?? '' };
}
