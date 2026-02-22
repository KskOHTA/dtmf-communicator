/**
 * DTMF Engine
 * Dual-Tone Multi-Frequency signal generator and detector
 *
 * Standard DTMF frequencies:
 *        1209Hz  1336Hz  1477Hz  1633Hz
 * 697Hz    1       2       3       A
 * 770Hz    4       5       6       B
 * 852Hz    7       8       9       C
 * 941Hz    *       0       #       D
 */

const DTMF_MAP = {
  '1': [697, 1209], '2': [697, 1336], '3': [697, 1477], 'A': [697, 1633],
  '4': [770, 1209], '5': [770, 1336], '6': [770, 1477], 'B': [770, 1633],
  '7': [852, 1209], '8': [852, 1336], '9': [852, 1477], 'C': [852, 1633],
  '*': [941, 1209], '0': [941, 1336], '#': [941, 1477], 'D': [941, 1633],
};

const LOW_FREQS  = [697, 770, 852, 941];
const HIGH_FREQS = [1209, 1336, 1477, 1633];

// Minimum Goertzel power to consider a frequency "present"
const POWER_THRESHOLD = 5e6;

// How many consecutive detections needed before reporting a digit
const DETECT_DEBOUNCE = 4;

class DTMFEngine {
  constructor() {
    this.audioCtx     = null;
    this.analyser     = null;
    this.mediaStream  = null;
    this.rafId        = null;
    this.isListening  = false;

    // Debounce state
    this._lastDigit  = null;
    this._runLength  = 0;
    this._reported   = false;

    // Callbacks
    this.onDigitStart = null; // called when a new digit begins
    this.onDigitEnd   = null; // called when silence follows a digit
    this.onVizData    = null; // called with Float32Array for visualizer
  }

  // ------------------------------------------------------------------ context
  _ctx() {
    if (!this.audioCtx) {
      this.audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    }
    return this.audioCtx;
  }

  // ----------------------------------------------------------------- encoding
  /**
   * Play a single DTMF digit for `duration` milliseconds.
   * @param {string} digit  - one of 0-9 * # A B C D
   * @param {number} duration - tone length in ms (default 180)
   */
  playTone(digit, duration = 180) {
    const ctx   = this._ctx();
    const freqs = DTMF_MAP[digit.toUpperCase()];
    if (!freqs) return;

    const now  = ctx.currentTime;
    const end  = now + duration / 1000;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.4, now);
    gain.gain.setValueAtTime(0.4, end - 0.005);
    gain.gain.linearRampToValueAtTime(0, end);
    gain.connect(ctx.destination);

    freqs.forEach(f => {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = f;
      osc.connect(gain);
      osc.start(now);
      osc.stop(end + 0.01);
    });
  }

  /**
   * Play a sequence of digits with inter-digit gaps.
   * @param {string[]} digits
   * @param {number}   toneDuration - ms
   * @param {number}   gapDuration  - ms between tones
   * @param {Function} onEachDigit  - optional callback(digit, index)
   */
  async playSequence(digits, toneDuration = 180, gapDuration = 80, onEachDigit = null) {
    for (let i = 0; i < digits.length; i++) {
      this.playTone(digits[i], toneDuration);
      if (onEachDigit) onEachDigit(digits[i], i);
      await _sleep(toneDuration + gapDuration);
    }
  }

  // ----------------------------------------------------------------- decoding

  /**
   * Goertzel algorithm: returns the power of `targetFreq` in `samples`.
   */
  _goertzel(samples, sampleRate, targetFreq) {
    const N     = samples.length;
    const k     = Math.round(N * targetFreq / sampleRate);
    const coeff = 2 * Math.cos(2 * Math.PI * k / N);
    let s1 = 0, s2 = 0;
    for (let i = 0; i < N; i++) {
      const s0 = samples[i] + coeff * s1 - s2;
      s2 = s1;
      s1 = s0;
    }
    return s1 * s1 + s2 * s2 - coeff * s1 * s2;
  }

  /**
   * Detect a DTMF digit from a Float32Array of PCM samples.
   * Returns the digit string, or null if none detected.
   */
  detectDigit(samples, sampleRate) {
    const lowPow  = LOW_FREQS.map(f  => this._goertzel(samples, sampleRate, f));
    const highPow = HIGH_FREQS.map(f => this._goertzel(samples, sampleRate, f));

    const maxLow  = Math.max(...lowPow);
    const maxHigh = Math.max(...highPow);

    if (maxLow < POWER_THRESHOLD || maxHigh < POWER_THRESHOLD) return null;

    // Reject if second-strongest frequency is too close (ambiguous)
    const sortedLow  = [...lowPow].sort((a, b) => b - a);
    const sortedHigh = [...highPow].sort((a, b) => b - a);
    if (sortedLow[1]  / maxLow  > 0.4) return null;
    if (sortedHigh[1] / maxHigh > 0.4) return null;

    const li = lowPow.indexOf(maxLow);
    const hi = highPow.indexOf(maxHigh);

    for (const [digit, [lf, hf]] of Object.entries(DTMF_MAP)) {
      if (lf === LOW_FREQS[li] && hf === HIGH_FREQS[hi]) return digit;
    }
    return null;
  }

  // ---------------------------------------------------------------- listening

  async startListening() {
    if (this.isListening) return;

    const ctx    = this._ctx();
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    this.mediaStream = stream;

    const source = ctx.createMediaStreamSource(stream);

    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 2048;
    source.connect(this.analyser);

    this.isListening  = true;
    this._lastDigit   = null;
    this._runLength   = 0;
    this._reported    = false;

    const buf = new Float32Array(this.analyser.fftSize);

    const loop = () => {
      if (!this.isListening) return;
      this.rafId = requestAnimationFrame(loop);

      this.analyser.getFloatTimeDomainData(buf);

      if (this.onVizData) this.onVizData(buf);

      const digit = this.detectDigit(buf, ctx.sampleRate);

      if (digit === this._lastDigit) {
        this._runLength++;
        if (this._runLength === DETECT_DEBOUNCE && !this._reported) {
          this._reported = true;
          if (this.onDigitStart) this.onDigitStart(digit);
        }
      } else {
        if (this._reported && this._lastDigit !== null) {
          if (this.onDigitEnd) this.onDigitEnd(this._lastDigit);
        }
        this._lastDigit = digit;
        this._runLength = 1;
        this._reported  = false;
      }
    };

    loop();
  }

  stopListening() {
    this.isListening = false;
    if (this.rafId) { cancelAnimationFrame(this.rafId); this.rafId = null; }
    if (this.mediaStream) {
      this.mediaStream.getTracks().forEach(t => t.stop());
      this.mediaStream = null;
    }
    this.analyser = null;
  }
}

// -------------------------------------------------------------------- helpers
function _sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

/**
 * Encode a text string to a sequence of DTMF digit strings.
 * Uses a simple multi-tap phone encoding for printable ASCII.
 * Each character is represented as: CC...C# where C is digit repeated N times
 * and # is a separator.
 *
 * Encoding table (phone multi-tap style, extended to full ASCII via 3-digit codes):
 *   Use ITU E.161 digits 0-9 for base chars, extended with A-D as extra groups.
 */
const TEXT_ENCODE_TABLE = (() => {
  // Simple: encode each char as its ASCII value in base-10, digit by digit,
  // terminated by '#'. '0' and letters are distinguishable because '#' separates chars.
  // e.g. 'A'(65) => "65#", ' '(32) => "32#"
  const t = {};
  for (let c = 32; c < 127; c++) {
    t[String.fromCharCode(c)] = String(c) + '#';
  }
  return t;
})();

function textToDigits(text) {
  const digits = [];
  for (const ch of text) {
    const seq = TEXT_ENCODE_TABLE[ch];
    if (seq) digits.push(...seq.split(''));
  }
  return digits;
}

/**
 * Decode accumulated DTMF digits back to text.
 * Splits on '#', interprets each group as ASCII code.
 */
function digitsToText(digits) {
  const parts = digits.join('').split('#').filter(s => s.length > 0);
  return parts.map(p => {
    const code = parseInt(p, 10);
    if (code >= 32 && code < 127) return String.fromCharCode(code);
    return '?';
  }).join('');
}
