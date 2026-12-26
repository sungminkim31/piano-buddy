/* ==========================================================================
   audio.js — Warm Web Audio Piano Synthesizer + YIN Microphone Pitch Detector
   ========================================================================== */

(function (global) {
  'use strict';

  const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

  function midiToFreq(midi) {
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  function freqToMidi(freq) {
    return 69 + 12 * Math.log2(freq / 440);
  }

  function midiToName(midi) {
    const rounded = Math.round(midi);
    const name = NOTE_NAMES[((rounded % 12) + 12) % 12];
    const octave = Math.floor(rounded / 12) - 1;
    return name + octave;
  }

  function nameToMidi(name) {
    const m = /^([A-Ga-g])([#b]?)(-?\d)$/.exec(name.trim());
    if (!m) return 60;
    const base = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1].toUpperCase()];
    const acc = m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0;
    const oct = parseInt(m[3], 10);
    return (oct + 1) * 12 + base + acc;
  }

  class PianoAudioEngine {
    constructor() {
      this.ctx = null;
      this.masterGain = null;
      this.micStream = null;
      this.analyser = null;
      this.mediaRecorder = null;
      this.recordedChunks = [];
      this.recordedAudioUrl = null;
      this.isListening = false;
      this.listenRaf = null;
      this.onPitchCallback = null;
      this.lastDetectedMidi = null;
      this.lastOnsetTime = 0;
      this.stableCount = 0;
      this.candidateMidi = null;
    }

    ensureContext() {
      if (!this.ctx) {
        const AudioCtx = global.AudioContext || global.webkitAudioContext;
        this.ctx = new AudioCtx();
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = 0.72;
        this.masterGain.connect(this.ctx.destination);
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume();
      }
      return this.ctx;
    }

    /**
     * Warm felt/acoustic-inspired piano tone using layered harmonics + lowpass filter
     */
    playNote(midi, durationSec = 0.65, velocity = 0.8) {
      const ctx = this.ensureContext();
      const now = ctx.currentTime;
      const freq = midiToFreq(midi);

      const noteGain = ctx.createGain();
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(Math.min(freq * 6, 4800), now);
      filter.frequency.exponentialRampToValueAtTime(Math.max(freq * 1.8, 600), now + durationSec + 0.3);

      // Gentle hammer attack and warm natural decay
      const peak = 0.28 * velocity;
      noteGain.gain.setValueAtTime(0.0001, now);
      noteGain.gain.linearRampToValueAtTime(peak, now + 0.012);
      noteGain.gain.exponentialRampToValueAtTime(peak * 0.42, now + Math.min(0.22, durationSec * 0.5));
      noteGain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec + 0.35);

      filter.connect(noteGain);
      noteGain.connect(this.masterGain);

      // Fundamental + 2nd & 3rd harmonics for warm piano timber
      const partials = [
        { type: 'triangle', mult: 1, gain: 0.78 },
        { type: 'sine', mult: 2, gain: 0.24 },
        { type: 'sine', mult: 3, gain: 0.09 },
      ];

      partials.forEach((p) => {
        const osc = ctx.createOscillator();
        const pGain = ctx.createGain();
        osc.type = p.type;
        osc.frequency.setValueAtTime(freq * p.mult, now);
        pGain.gain.value = p.gain;
        osc.connect(pGain);
        pGain.connect(filter);
        osc.start(now);
        osc.stop(now + durationSec + 0.4);
      });
    }

    playMetronomeClick(accent = false) {
      const ctx = this.ensureContext();
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(accent ? 1180 : 820, now);
      gain.gain.setValueAtTime(accent ? 0.22 : 0.12, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.06);
    }

    playCelebrationChime() {
      const notes = [60, 64, 67, 72];
      notes.forEach((m, i) => {
        setTimeout(() => this.playNote(m, 0.45, 0.65), i * 95);
      });
    }

    /**
     * Start microphone listening + audio recording with YIN pitch detection
     */
    async startMicRecording(onPitch) {
      const ctx = this.ensureContext();
      this.onPitchCallback = onPitch;
      this.recordedChunks = [];
      if (this.recordedAudioUrl) {
        URL.revokeObjectURL(this.recordedAudioUrl);
        this.recordedAudioUrl = null;
      }

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        return { ok: false, reason: 'Microphone is not supported in this browser. You can still play using the on-screen piano keys!' };
      }

      try {
        this.micStream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false,
          },
        });
      } catch (err) {
        return { ok: false, reason: 'Microphone permission was not granted. You can still tap the on-screen piano keys to practice and get graded!' };
      }

      const source = ctx.createMediaStreamSource(this.micStream);
      this.analyser = ctx.createAnalyser();
      this.analyser.fftSize = 4096;
      this.analyser.smoothingTimeConstant = 0.0;
      source.connect(this.analyser);

      if (typeof MediaRecorder !== 'undefined') {
        try {
          this.mediaRecorder = new MediaRecorder(this.micStream);
          this.mediaRecorder.ondataavailable = (e) => {
            if (e.data && e.data.size > 0) this.recordedChunks.push(e.data);
          };
          this.mediaRecorder.start();
        } catch (_) {
          this.mediaRecorder = null;
        }
      }

      this.isListening = true;
      this.lastDetectedMidi = null;
      this.lastOnsetTime = 0;
      this.stableCount = 0;
      this.candidateMidi = null;

      const buffer = new Float32Array(this.analyser.fftSize);
      const loop = () => {
        if (!this.isListening) return;
        this.analyser.getFloatTimeDomainData(buffer);
        const result = detectPitchYIN(buffer, ctx.sampleRate);

        if (result && result.freq >= 110 && result.freq <= 1600) {
          const midiFloat = freqToMidi(result.freq);
          const midi = Math.round(midiFloat);
          const cents = Math.round((midiFloat - midi) * 100);
          const nowMs = performance.now();

          if (midi === this.candidateMidi) {
            this.stableCount += 1;
          } else {
            this.candidateMidi = midi;
            this.stableCount = 1;
          }

          // Require 2 consecutive frames (~32ms) of same pitch to avoid transient noise
          const isNewOnset =
            this.stableCount === 2 &&
            (midi !== this.lastDetectedMidi || nowMs - this.lastOnsetTime > 260);

          if (isNewOnset) {
            this.lastDetectedMidi = midi;
            this.lastOnsetTime = nowMs;
          }

          if (this.onPitchCallback) {
            this.onPitchCallback({
              midi,
              name: midiToName(midi),
              freq: Math.round(result.freq),
              cents,
              rms: result.rms,
              isOnset: isNewOnset,
            });
          }
        } else {
          this.candidateMidi = null;
          this.stableCount = 0;
          if (result && result.rms < 0.008) {
            this.lastDetectedMidi = null;
          }
          if (this.onPitchCallback) {
            this.onPitchCallback(null);
          }
        }

        this.listenRaf = requestAnimationFrame(loop);
      };

      this.listenRaf = requestAnimationFrame(loop);
      return { ok: true };
    }

    stopMicRecording() {
      this.isListening = false;
      if (this.listenRaf) {
        cancelAnimationFrame(this.listenRaf);
        this.listenRaf = null;
      }

      return new Promise((resolve) => {
        const finalize = () => {
          if (this.micStream) {
            this.micStream.getTracks().forEach((t) => t.stop());
            this.micStream = null;
          }
          this.analyser = null;
          resolve(this.recordedAudioUrl);
        };

        if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
          this.mediaRecorder.onstop = () => {
            if (this.recordedChunks.length > 0) {
              const blob = new Blob(this.recordedChunks, { type: this.mediaRecorder.mimeType || 'audio/webm' });
              this.recordedAudioUrl = URL.createObjectURL(blob);
            }
            this.mediaRecorder = null;
            finalize();
          };
          this.mediaRecorder.stop();
        } else {
          finalize();
        }
      });
    }
  }

  /**
   * YIN fundamental frequency estimator (de Cheveigne & Kawahara, 2002)
   * Much more reliable on acoustic piano harmonics than naive autocorrelation.
   */
  function detectPitchYIN(buffer, sampleRate) {
    const N = buffer.length;
    let rms = 0;
    for (let i = 0; i < N; i++) {
      rms += buffer[i] * buffer[i];
    }
    rms = Math.sqrt(rms / N);
    if (rms < 0.014) {
      return { freq: 0, rms };
    }

    const halfN = Math.floor(N / 2);
    const minLag = Math.floor(sampleRate / 1500);
    const maxLag = Math.min(halfN - 1, Math.floor(sampleRate / 110));
    const yin = new Float32Array(maxLag + 1);

    // Step 1 & 2: Difference function
    for (let tau = minLag; tau <= maxLag; tau++) {
      let sum = 0;
      for (let i = 0; i < halfN; i += 2) {
        const diff = buffer[i] - buffer[i + tau];
        sum += diff * diff;
      }
      yin[tau] = sum;
    }

    // Step 3: Cumulative mean normalized difference
    let runningSum = 0;
    yin[0] = 1;
    for (let tau = 1; tau <= maxLag; tau++) {
      runningSum += yin[tau];
      yin[tau] = runningSum > 0 ? (yin[tau] * tau) / runningSum : 1;
    }

    // Step 4: Absolute threshold
    const threshold = 0.14;
    let tauEstimate = -1;
    for (let tau = minLag; tau <= maxLag; tau++) {
      if (yin[tau] < threshold) {
        while (tau + 1 <= maxLag && yin[tau + 1] < yin[tau]) {
          tau++;
        }
        tauEstimate = tau;
        break;
      }
    }

    if (tauEstimate === -1) {
      return { freq: 0, rms };
    }

    // Step 5: Parabolic interpolation for sub-sample accuracy
    let betterTau = tauEstimate;
    if (tauEstimate > minLag && tauEstimate < maxLag) {
      const s0 = yin[tauEstimate - 1];
      const s1 = yin[tauEstimate];
      const s2 = yin[tauEstimate + 1];
      const denom = 2 * (2 * s1 - s2 - s0);
      if (Math.abs(denom) > 1e-6) {
        betterTau = tauEstimate + (s2 - s0) / denom;
      }
    }

    return {
      freq: sampleRate / betterTau,
      rms,
    };
  }

  global.PianoAudio = {
    PianoAudioEngine,
    midiToFreq,
    freqToMidi,
    midiToName,
    nameToMidi,
  };
})(window);
