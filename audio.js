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
        try {
          if (navigator.audioSession && navigator.audioSession.type !== 'playback') {
            navigator.audioSession.type = 'playback';
          }
        } catch (_) {
          // ignore if unsupported
        }
        const AudioCtx = global.AudioContext || global.webkitAudioContext;
        this.ctx = new AudioCtx();
        this.compressor = this.ctx.createDynamicsCompressor();
        this.compressor.threshold.value = -12;
        this.compressor.knee.value = 18;
        this.compressor.ratio.value = 4;
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = 0.95;
        this.masterGain.connect(this.compressor);
        this.compressor.connect(this.ctx.destination);
      }
      return this.ctx;
    }

    /**
     * Unlock Web Audio reliably inside a user gesture (required on Safari / iOS / Chrome)
     */
    async unlock() {
      const ctx = this.ensureContext();
      try {
        // Play a 1-sample silent buffer synchronously to unlock iOS WebKit
        const silentBuf = ctx.createBuffer(1, 1, ctx.sampleRate || 44100);
        const src = ctx.createBufferSource();
        src.buffer = silentBuf;
        src.connect(ctx.destination);
        src.start(0);
      } catch (_) {
        // ignore
      }
      if (ctx.state === 'suspended') {
        try {
          await ctx.resume();
        } catch (_) {
          // ignore
        }
      }
      return ctx;
    }

    /**
     * Warm felt/acoustic-inspired piano tone using layered harmonics + lowpass filter
     */
    playNote(midi, durationSec = 0.65, velocity = 0.85) {
      const ctx = this.ensureContext();
      if (ctx.state === 'suspended') {
        ctx.resume().then(() => this._scheduleNote(ctx, midi, durationSec, velocity)).catch(() => {});
        return;
      }
      this._scheduleNote(ctx, midi, durationSec, velocity);
    }

    _scheduleNote(ctx, midi, durationSec, velocity) {
      const t0 = ctx.currentTime + 0.006;
      const freq = midiToFreq(midi);
      const safeDur = Math.max(0.18, durationSec || 0.5);
      const attackEnd = t0 + 0.014;
      const decayMid = attackEnd + Math.max(0.06, Math.min(0.24, safeDur * 0.45));
      const releaseEnd = decayMid + Math.max(0.18, safeDur * 0.85);

      const noteGain = ctx.createGain();
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(Math.min(freq * 7, 5600), t0);
      filter.frequency.exponentialRampToValueAtTime(Math.max(freq * 2.2, 850), releaseEnd);

      const peak = 0.48 * velocity;
      noteGain.gain.setValueAtTime(0.0001, t0);
      noteGain.gain.linearRampToValueAtTime(peak, attackEnd);
      noteGain.gain.exponentialRampToValueAtTime(peak * 0.48, decayMid);
      noteGain.gain.exponentialRampToValueAtTime(0.0001, releaseEnd);

      filter.connect(noteGain);
      noteGain.connect(this.masterGain);

      const partials = [
        { type: 'triangle', mult: 1, gain: 0.82 },
        { type: 'sine', mult: 2, gain: 0.28 },
        { type: 'sine', mult: 3, gain: 0.11 },
      ];

      partials.forEach((p) => {
        const osc = ctx.createOscillator();
        const pGain = ctx.createGain();
        osc.type = p.type;
        osc.frequency.setValueAtTime(freq * p.mult, t0);
        pGain.gain.value = p.gain;
        osc.connect(pGain);
        pGain.connect(filter);
        osc.start(t0);
        osc.stop(releaseEnd + 0.05);
      });
    }

    playMetronomeClick(accent = false) {
      const ctx = this.ensureContext();
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      const now = ctx.currentTime + 0.005;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(accent ? 1180 : 820, now);
      gain.gain.setValueAtTime(accent ? 0.28 : 0.16, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.065);
    }

    playCelebrationChime() {
      const notes = [60, 64, 67, 72];
      notes.forEach((m, i) => {
        setTimeout(() => this.playNote(m, 0.45, 0.65), i * 95);
      });
    }

    /**
     * Start microphone listening + audio recording with YIN pitch detection.
     * Reuses the already-unlocked AudioContext (critical on iPadOS Chrome/Safari WKWebView
     * because creating a new AudioContext after await getUserMedia leaves it permanently suspended).
     */
    async startMicRecording(onPitch) {
      const ctx = this.ensureContext();
      // Unlock synchronously BEFORE any await so the user gesture token is still active on iPadOS
      try {
        const silentBuf = ctx.createBuffer(1, 1, ctx.sampleRate || 44100);
        const src = ctx.createBufferSource();
        src.buffer = silentBuf;
        src.connect(ctx.destination);
        src.start(0);
      } catch (_) {}
      const resumePromise = ctx.state === 'suspended' ? ctx.resume().catch(() => {}) : Promise.resolve();

      try {
        if (navigator.audioSession) {
          navigator.audioSession.type = 'play-and-record';
        }
      } catch (_) {}

      await resumePromise;

      this.onPitchCallback = onPitch;
      this.recordedChunks = [];
      this.pcmChunks = [];
      this.pcmSampleRate = ctx.sampleRate || 44100;
      if (this.recordedAudioUrl) {
        URL.revokeObjectURL(this.recordedAudioUrl);
        this.recordedAudioUrl = null;
      }

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        return {
          ok: false,
          reason: 'Microphone API is unavailable in this browser. On iPad, make sure you are on HTTPS and check iPad Settings → Chrome → Microphone.',
        };
      }

      const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
        (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

      try {
        this.micStream = await navigator.mediaDevices.getUserMedia(
          isIOS
            ? { audio: true }
            : {
                audio: {
                  echoCancellation: false,
                  noiseSuppression: false,
                  autoGainControl: false,
                },
              }
        );
      } catch (err1) {
        try {
          this.micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        } catch (err2) {
          const code = (err2 && err2.name) || (err1 && err1.name) || 'Blocked';
          return {
            ok: false,
            reason: `Microphone blocked (${code}). On iPad Chrome, enable iPad Settings → Chrome → Microphone, or tap the piano keys below to test grading!`,
          };
        }
      }

      if (ctx.state === 'suspended') {
        try {
          await ctx.resume();
        } catch (_) {}
      }
      this.pcmSampleRate = ctx.sampleRate || 44100;

      this.micSource = ctx.createMediaStreamSource(this.micStream);
      this.analyser = ctx.createAnalyser();
      this.analyser.fftSize = 4096;
      this.analyser.smoothingTimeConstant = 0.0;

      this.micZeroGain = ctx.createGain();
      this.micZeroGain.gain.value = 0;

      this.micSource.connect(this.analyser);
      this.analyser.connect(this.micZeroGain);
      this.micZeroGain.connect(ctx.destination);

      this.isListening = true;
      this.lastDetectedMidi = null;
      this.lastOnsetTime = 0;
      this.stableCount = 0;
      this.candidateMidi = null;
      this.prevRms = 0;
      this.processorActive = false;

      const processFrame = (samples) => {
        if (!this.isListening) return;
        const result = detectPitchYIN(samples, this.pcmSampleRate);
        const rms = result ? result.rms : 0;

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

          const isPitchChangeOnset =
            this.stableCount === 2 &&
            (midi !== this.lastDetectedMidi || nowMs - this.lastOnsetTime > 260);
          const isRepeatedStrike =
            this.stableCount > 2 &&
            midi === this.lastDetectedMidi &&
            nowMs - this.lastOnsetTime > 210 &&
            rms > Math.max(0.018, this.prevRms * 1.45);

          const isNewOnset = isPitchChangeOnset || isRepeatedStrike;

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
              rms,
              isOnset: isNewOnset,
            });
          }
        } else {
          this.candidateMidi = null;
          this.stableCount = 0;
          if (rms < 0.005) {
            this.lastDetectedMidi = null;
          }
          if (this.onPitchCallback) {
            this.onPitchCallback({ midi: null, name: null, rms, isOnset: false });
          }
        }

        this.prevRms = rms;
      };

      // Direct PCM processing + WAV capture on the already-unlocked AudioContext
      if (typeof ctx.createScriptProcessor === 'function') {
        try {
          this.micProcessor = ctx.createScriptProcessor(4096, 1, 1);
          this.micProcessor.onaudioprocess = (ev) => {
            if (!this.isListening) return;
            this.processorActive = true;
            const input = ev.inputBuffer.getChannelData(0);
            this.pcmChunks.push(new Float32Array(input));
            processFrame(input);
          };
          this.micSource.connect(this.micProcessor);
          this.micProcessor.connect(this.micZeroGain);
        } catch (_) {
          this.micProcessor = null;
        }
      }

      // Secondary MediaRecorder backup
      this.mediaRecorder = null;
      if (typeof MediaRecorder !== 'undefined') {
        try {
          const mimeCandidates = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg'];
          const supportedMime = mimeCandidates.find((m) => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(m));
          this.mediaRecorder = supportedMime
            ? new MediaRecorder(this.micStream, { mimeType: supportedMime })
            : new MediaRecorder(this.micStream);
          this.mediaRecorder.ondataavailable = (e) => {
            if (e.data && e.data.size > 0) this.recordedChunks.push(e.data);
          };
          this.mediaRecorder.start(250);
        } catch (_) {
          this.mediaRecorder = null;
        }
      }

      // Fallback AnalyserNode RAF loop (used only if ScriptProcessor isn't firing)
      const buffer = new Float32Array(this.analyser.fftSize);
      const loop = () => {
        if (!this.isListening || !this.analyser) return;
        if (!this.processorActive) {
          this.analyser.getFloatTimeDomainData(buffer);
          processFrame(buffer);
        }
        this.listenRaf = requestAnimationFrame(loop);
      };
      this.listenRaf = requestAnimationFrame(loop);

      const track = this.micStream.getAudioTracks()[0];
      const debug = `audio: ${ctx.state}, ${this.pcmSampleRate}Hz, mic: ${track ? track.readyState : 'none'}${track && track.muted ? ' (muted)' : ''}`;
      return { ok: true, debug };
    }

    stopMicRecording() {
      this.isListening = false;
      if (this.listenRaf) {
        cancelAnimationFrame(this.listenRaf);
        this.listenRaf = null;
      }

      return new Promise((resolve) => {
        const finalize = () => {
          if (this.pcmChunks && this.pcmChunks.length > 0) {
            const wavBlob = encodeWavBlob(this.pcmChunks, this.pcmSampleRate);
            this.recordedAudioUrl = URL.createObjectURL(wavBlob);
          } else if (this.recordedChunks.length > 0) {
            const blob = new Blob(this.recordedChunks, { type: (this.mediaRecorder && this.mediaRecorder.mimeType) || 'audio/mp4' });
            this.recordedAudioUrl = URL.createObjectURL(blob);
          }

          if (this.micProcessor) {
            try { this.micProcessor.disconnect(); } catch (_) {}
            this.micProcessor = null;
          }
          if (this.micSource) {
            try { this.micSource.disconnect(); } catch (_) {}
            this.micSource = null;
          }
          if (this.micZeroGain) {
            try { this.micZeroGain.disconnect(); } catch (_) {}
            this.micZeroGain = null;
          }
          if (this.micStream) {
            this.micStream.getTracks().forEach((t) => t.stop());
            this.micStream = null;
          }
          this.analyser = null;
          this.mediaRecorder = null;

          try {
            if (navigator.audioSession) {
              navigator.audioSession.type = 'playback';
            }
          } catch (_) {}

          resolve(this.recordedAudioUrl);
        };

        if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
          this.mediaRecorder.onstop = () => finalize();
          try {
            this.mediaRecorder.stop();
          } catch (_) {
            finalize();
          }
        } else {
          finalize();
        }
      });
    }
  }

  /**
   * Encode Float32 PCM chunks into a standard 16-bit mono WAV Blob
   */
  function encodeWavBlob(chunks, sampleRate) {
    let totalLen = 0;
    for (let i = 0; i < chunks.length; i++) totalLen += chunks[i].length;
    const buffer = new ArrayBuffer(44 + totalLen * 2);
    const view = new DataView(buffer);

    const writeStr = (offset, str) => {
      for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
    };

    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + totalLen * 2, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true); // PCM
    view.setUint16(22, 1, true); // mono
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, 'data');
    view.setUint32(40, totalLen * 2, true);

    let offset = 44;
    for (let c = 0; c < chunks.length; c++) {
      const ch = chunks[c];
      for (let i = 0; i < ch.length; i++) {
        const s = Math.max(-1, Math.min(1, ch[i]));
        view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
        offset += 2;
      }
    }
    return new Blob([buffer], { type: 'audio/wav' });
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
    if (rms < 0.008) {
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
