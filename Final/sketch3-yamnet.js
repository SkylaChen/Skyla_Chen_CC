// Classify each microphone independently. No UI or audio playback.
const MEDIAPIPE_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-audio@1.4.0';
const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/audio_classifier/yamnet/float32/1/yamnet.tflite';
const LABELS = ['Singing', 'Speech', 'Guitar', 'Acoustic guitar', 'Strum'];

export async function loadModel() {
  const { AudioClassifier, FilesetResolver } = await import(`${MEDIAPIPE_URL}/audio_bundle.mjs`);
  const fileset = await FilesetResolver.forAudioTasks(`${MEDIAPIPE_URL}/wasm`);
  return AudioClassifier.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: MODEL_URL }, categoryAllowlist: LABELS
  });
}

// A classic worker also supports importScripts used by the WASM loader.
async function backgroundModel() {
  const worker = new Worker(new URL('./sound-worker.js', import.meta.url));
  let pending;
  worker.onmessage = ({ data }) => {
    const task = pending;
    pending = null;
    if (data.error) task.reject(new Error(data.error));
    else task.resolve(data.categories);
  };
  worker.onerror = e => pending?.reject(new Error(e.message || 'Audio worker failed'));
  function send(message, transfer = []) {
    return new Promise((resolve, reject) => {
      pending = { resolve, reject };
      worker.postMessage(message, transfer);
    });
  }
  try { await send({ init: true }); }
  catch (error) { worker.terminate(); throw error; }
  return {
    classify: (frame, rate) => send({ frame, rate }, [frame.buffer]),
    close: () => worker.terminate()
  };
}

export async function createClassifier(context) {
  await context.audioWorklet.addModule(new URL('./sketch3-pcm-worklet.js', import.meta.url));
  let engine;
  try { engine = await backgroundModel(); }
  catch (error) {
    console.warn('Using local classifier', error);
    const local = await loadModel();
    engine = {
      classify: (frame, rate) => local.classify(frame, rate)[0]?.classifications[0]?.categories ?? [],
      close: () => local.close()
    };
  }

  // One inference in flight; each microphone can replace its queued frame.
  const queue = new Map();
  let busy = false, closed = false;
  async function drain() {
    if (busy || closed || !queue.size) return;
    busy = true;
    const [channel, frame] = queue.entries().next().value;
    queue.delete(channel);
    try {
      const categories = await engine.classify(frame, context.sampleRate);
      if (!closed && channel.active) channel.receive(categories);
    } catch (error) {
      if (!closed && channel.active) channel.fail(error);
    } finally {
      busy = false;
      if (queue.size) setTimeout(drain, 0);
    }
  }
  return {
    submit(channel, frame) { if (!closed) { queue.set(channel, frame); drain(); } },
    remove(channel) { channel.active = false; queue.delete(channel); },
    close() { closed = true; queue.clear(); engine.close(); }
  };
}

export function listen(context, model, mic, onError) {
  const node = new AudioWorkletNode(context, 'sketch3-yamnet-pcm', {
    numberOfOutputs: 0, channelCount: 1, channelCountMode: 'explicit'
  });
  const channel = {
    active: true,
    receive(categories) {
      const scores = new Map(categories.map(c => [c.categoryName, c.score]));
      const singing = scores.get('Singing') ?? 0;
      const speech = scores.get('Speech') ?? 0;
      mic.scores = {
        singing, speech, voice: Math.max(singing, speech),
        guitar: Math.max(scores.get('Guitar') ?? 0, scores.get('Acoustic guitar') ?? 0),
        strum: scores.get('Strum') ?? 0
      };
      mic.scoredAt = performance.now();
    },
    fail(error) { mic.scores = null; onError(error); }
  };
  node.port.onmessage = ({ data }) => model.submit(channel, data);
  mic.source.connect(node);
  return () => { model.remove(channel); node.port.onmessage = null; node.port.close(); };
}
