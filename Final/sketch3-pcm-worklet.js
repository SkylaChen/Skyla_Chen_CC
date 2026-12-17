// Keep a rolling window per microphone. Post about three times a second.
class YamnetPcmProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.window = new Float32Array(Math.ceil(sampleRate * 0.975));
    this.writeIndex = 0;
    this.untilNextWindow = this.window.length;
    this.hop = Math.round(sampleRate * 0.32);
  }

  process(inputs) {
    const channel = inputs[0]?.[0];
    if (!channel) return true;
    for (const sample of channel) {
      this.window[this.writeIndex] = sample;
      this.writeIndex = (this.writeIndex + 1) % this.window.length;
      if (--this.untilNextWindow !== 0) continue;

      const frame = new Float32Array(this.window.length);
      frame.set(this.window.subarray(this.writeIndex));
      frame.set(this.window.subarray(0, this.writeIndex), this.window.length - this.writeIndex);
      this.port.postMessage(frame, [frame.buffer]);
      this.untilNextWindow = this.hop;
    }
    return true;
  }
}

registerProcessor('sketch3-yamnet-pcm', YamnetPcmProcessor);
