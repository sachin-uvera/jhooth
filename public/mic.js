// Turns the microphone into 100 ms blocks of 16-bit mono PCM.
class Mic extends AudioWorkletProcessor {
  buf = new Int16Array(1600); n = 0; sum = 0;
  process([[ch]]) {
    if (ch) for (const x of ch) {
      this.buf[this.n++] = Math.max(-1, Math.min(1, x)) * 32767;
      this.sum += x * x;
      if (this.n === this.buf.length) {
        this.port.postMessage({ pcm: this.buf.slice().buffer, level: Math.sqrt(this.sum / this.n) });
        this.n = this.sum = 0;
      }
    }
    return true;
  }
}
registerProcessor('mic', Mic);
