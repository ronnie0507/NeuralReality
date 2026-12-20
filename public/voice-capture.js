// AudioWorklet runs on the audio thread. Send mono blocks, never echo the mic.
class VoiceCapture extends AudioWorkletProcessor {
  constructor() {
    super()
    this.buffer = new Float32Array(1600)
    this.offset = 0
  }
  process(inputs) {
    const mono = inputs[0]?.[0]
    if (!mono) return true
    let i = 0
    while (i < mono.length) {
      const n = Math.min(mono.length - i, this.buffer.length - this.offset)
      this.buffer.set(mono.subarray(i, i + n), this.offset)
      i += n
      this.offset += n
      if (this.offset === this.buffer.length) {
        this.port.postMessage(this.buffer, [this.buffer.buffer])
        this.buffer = new Float32Array(1600)
        this.offset = 0
      }
    }
    return true
  }
}
registerProcessor('voice-capture', VoiceCapture)
