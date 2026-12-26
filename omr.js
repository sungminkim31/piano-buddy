/* ==========================================================================
   omr.js — Alfred 1A Traditional Songs Library + Sheet Music OMR Scanner
   ========================================================================== */

(function (global) {
  'use strict';

  // Diatonic treble clef steps relative to bottom line E4 (step 0 = E4)
  const STEP_TO_NOTE = {
    '-4': { name: 'A3', midi: 57 },
    '-3': { name: 'B3', midi: 59 },
    '-2': { name: 'C4', midi: 60 },
    '-1': { name: 'D4', midi: 62 },
    '0': { name: 'E4', midi: 64 },
    '1': { name: 'F4', midi: 65 },
    '2': { name: 'G4', midi: 67 },
    '3': { name: 'A4', midi: 69 },
    '4': { name: 'B4', midi: 71 },
    '5': { name: 'C5', midi: 72 },
    '6': { name: 'D5', midi: 74 },
    '7': { name: 'E5', midi: 76 },
    '8': { name: 'F5', midi: 77 },
    '9': { name: 'G5', midi: 79 },
    '10': { name: 'A5', midi: 81 },
    '11': { name: 'B5', midi: 83 },
    '12': { name: 'C6', midi: 84 },
  };

  // Diatonic step relative to C4 (C4 = 0, D4 = 1, ..., B3 = -1, A3 = -2, G3 = -3, C3 = -7)
  // Used for both Treble and Bass Grand Staff placement!
  const LETTER_INDEX = { C: 0, D: 1, E: 2, F: 3, G: 4, A: 5, B: 6 };
  function noteNameToDiatonicFromC4(name) {
    const m = /^([A-Ga-g])([#b]?)(-?\d)$/.exec(name.trim());
    if (!m) return { stepFromC4: 0, accidental: '' };
    const letter = LETTER_INDEX[m[1].toUpperCase()];
    const oct = parseInt(m[3], 10);
    return {
      stepFromC4: (oct - 4) * 7 + letter,
      accidental: m[2] || '',
    };
  }

  const MIDI_TO_STEP = {};
  Object.keys(STEP_TO_NOTE).forEach((k) => {
    MIDI_TO_STEP[STEP_TO_NOTE[k].midi] = parseInt(k, 10);
  });

  // Helper to build note objects concisely from strings like "C4(1) G3(2)"
  function parseNoteString(str) {
    const tokens = str.trim().split(/[\s,|]+/).filter(Boolean);
    const notes = [];
    const NOTE_BASE = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

    for (const tok of tokens) {
      const m = /^([A-Ga-g])([#b]?)(-?\d)(?:\(([0-9.]+)\))?$/.exec(tok);
      if (!m) continue;
      const letter = m[1].toUpperCase();
      const acc = m[2] || '';
      const oct = parseInt(m[3], 10);
      const beats = m[4] ? Math.max(0.5, Math.min(4, parseFloat(m[4]))) : 1;
      const midi = (oct + 1) * 12 + NOTE_BASE[letter] + (acc === '#' ? 1 : acc === 'b' ? -1 : 0);
      // Normalize flat to sharp name for consistent keyboard matching
      const normName = window.PianoAudio ? window.PianoAudio.midiToName(midi) : (letter + acc + oct);
      notes.push({ name: normName, midi, beats });
    }
    return notes;
  }

  // Alfred's Basic Piano Library Level 1A — Public-Domain / Traditional Songs + Bonus Starters
  const SAMPLE_SONGS = {
    merrily: {
      title: 'Merrily We Roll Along',
      category: 'alfred',
      position: 'Black Keys (3-Key Group)',
      notes: parseNoteString(
        'A#4(1) G#4(1) F#4(1) G#4(1) A#4(1) A#4(1) A#4(2) G#4(1) G#4(1) G#4(2) A#4(1) A#4(1) A#4(2)'
      ),
    },
    jolly_st_nick: {
      title: 'Jolly Old Saint Nicholas',
      category: 'alfred',
      position: 'C Position · RH',
      notes: parseNoteString(
        'E4(1) E4(1) E4(1) E4(1) D4(1) D4(1) D4(2) C4(1) C4(1) C4(1) C4(1) E4(4) ' +
        'F4(1) F4(1) F4(1) F4(1) E4(1) E4(1) E4(2) D4(1) C4(1) D4(1) E4(1) D4(4)'
      ),
    },
    old_macdonald: {
      title: 'Old MacDonald Had a Farm',
      category: 'alfred',
      position: 'Middle C · Both Hands',
      notes: parseNoteString(
        'C4(1) C4(1) C4(1) G3(1) A3(1) A3(1) G3(2) E4(1) E4(1) D4(1) D4(1) C4(4)'
      ),
    },
    mexican_hat: {
      title: 'Mexican Hat Dance',
      category: 'alfred',
      position: 'C Position · RH',
      notes: parseNoteString(
        'G4(1) E4(1) G4(1) E4(1) G4(1) E4(1) C4(2) D4(1) E4(1) F4(1) D4(1) E4(1) C4(3)'
      ),
    },
    love_somebody: {
      title: 'Love Somebody',
      category: 'alfred',
      position: 'C Position · RH',
      notes: parseNoteString(
        'C4(1) E4(1) G4(1) G4(1) A4(1) G4(1) F4(1) E4(1) D4(1) F4(1) E4(1) C4(1) D4(2) G4(2)'
      ),
    },
    the_donkey: {
      title: 'The Donkey',
      category: 'alfred',
      position: 'C Position · RH',
      notes: parseNoteString(
        'C4(1) D4(1) E4(1) F4(1) G4(2) E4(2) F4(1) G4(1) A4(1) F4(1) G4(4)'
      ),
    },
    jingle_bells: {
      title: 'Jingle Bells!',
      category: 'alfred',
      position: 'C Position · RH',
      notes: parseNoteString(
        'E4(1) E4(1) E4(2) E4(1) E4(1) E4(2) E4(1) G4(1) C4(1) D4(1) E4(4) ' +
        'F4(1) F4(1) F4(1) F4(1) F4(1) E4(1) E4(1) E4(1) E4(1) D4(1) D4(1) E4(1) D4(2) G4(2)'
      ),
    },
    twinkle: {
      title: 'Twinkle Twinkle Little Star',
      category: 'bonus',
      position: 'C Position · Easy',
      notes: parseNoteString(
        'C4(1) C4(1) G4(1) G4(1) A4(1) A4(1) G4(2) F4(1) F4(1) E4(1) E4(1) D4(1) D4(1) C4(2)'
      ),
    },
    scale: {
      title: 'C Major Warmup (LH + RH)',
      category: 'bonus',
      position: 'C3 to C5 · Warmup',
      notes: parseNoteString(
        'C3(1) D3(1) E3(1) F3(1) G3(2) C4(1) D4(1) E4(1) F4(1) G4(2)'
      ),
    },
  };

  /**
   * Draw an uploaded Image or Video frame scaled nicely onto the scan canvas
   */
  function drawSourceToScanCanvas(canvas, source) {
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);

    const srcW = source.videoWidth || source.naturalWidth || source.width;
    const srcH = source.videoHeight || source.naturalHeight || source.height;
    if (!srcW || !srcH) return;

    const scale = Math.min(w / srcW, h / srcH);
    const drawW = srcW * scale;
    const drawH = srcH * scale;
    const dx = (w - drawW) / 2;
    const dy = (h - drawH) / 2;
    ctx.drawImage(source, dx, dy, drawW, drawH);
  }

  /**
   * Client-Side OMR Scanner for optional sheet photo uploads
   */
  function scanSheetCanvas(canvas) {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const w = canvas.width;
    const h = canvas.height;
    const imgData = ctx.getImageData(0, 0, w, h);
    const data = imgData.data;

    const gray = new Uint8Array(w * h);
    let sumLum = 0;
    for (let i = 0, p = 0; i < data.length; i += 4, p++) {
      const lum = (data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114) | 0;
      gray[p] = lum;
      sumLum += lum;
    }
    const meanLum = sumLum / (w * h);
    const thresh = Math.max(95, Math.min(185, meanLum - 38));

    const bin = new Uint8Array(w * h);
    const rowProj = new Int32Array(h);
    for (let y = 0; y < h; y++) {
      let rowDark = 0;
      const rowOff = y * w;
      for (let x = 0; x < w; x++) {
        if (gray[rowOff + x] < thresh) {
          bin[rowOff + x] = 1;
          rowDark++;
        }
      }
      rowProj[y] = rowDark;
    }

    let bestScore = -1;
    let bestTop = Math.floor(h * 0.3);
    let bestSpacing = 18;

    const minSpacing = Math.max(6, Math.floor(h * 0.035));
    const maxSpacing = Math.min(36, Math.floor(h * 0.15));

    for (let s = minSpacing; s <= maxSpacing; s++) {
      const maxTop = h - 4 * s - 4;
      for (let top = 10; top < maxTop; top++) {
        let score = 0;
        for (let line = 0; line < 5; line++) {
          const ly = top + line * s;
          score += Math.max(rowProj[ly - 1] || 0, rowProj[ly] || 0, rowProj[ly + 1] || 0);
        }
        let spacePenalty = 0;
        for (let line = 0; line < 4; line++) {
          const sy = top + Math.round((line + 0.5) * s);
          spacePenalty += rowProj[sy] || 0;
        }
        const net = score - spacePenalty * 0.55;
        if (net > bestScore) {
          bestScore = net;
          bestTop = top;
          bestSpacing = s;
        }
      }
    }

    const staffLines = [0, 1, 2, 3, 4].map((i) => bestTop + i * bestSpacing);
    const bottomLineY = staffLines[4];

    const integ = new Int32Array((w + 1) * (h + 1));
    for (let y = 1; y <= h; y++) {
      let rowSum = 0;
      for (let x = 1; x <= w; x++) {
        rowSum += bin[(y - 1) * w + (x - 1)];
        integ[y * (w + 1) + x] = integ[(y - 1) * (w + 1) + x] + rowSum;
      }
    }

    function boxSum(x0, y0, x1, y1) {
      x0 = Math.max(0, x0);
      y0 = Math.max(0, y0);
      x1 = Math.min(w - 1, x1);
      y1 = Math.min(h - 1, y1);
      return (
        integ[(y1 + 1) * (w + 1) + (x1 + 1)] -
        integ[y0 * (w + 1) + (x1 + 1)] -
        integ[(y1 + 1) * (w + 1) + x0] +
        integ[y0 * (w + 1) + x0]
      );
    }

    const rY = Math.max(2, Math.round(bestSpacing * 0.28));
    const rX = Math.max(3, Math.round(bestSpacing * 0.36));
    const searchTop = Math.max(rY, bestTop - Math.round(bestSpacing * 2.5));
    const searchBottom = Math.min(h - rY - 1, bottomLineY + Math.round(bestSpacing * 2.5));
    const boxArea = (rX * 2 + 1) * (rY * 2 + 1);
    const leftMargin = Math.round(w * 0.12);
    const candidates = [];

    for (let y = searchTop; y <= searchBottom; y += 2) {
      for (let x = leftMargin; x < w - rX - 8; x += 2) {
        const fillRatio = boxSum(x - rX, y - rY, x + rX, y + rY) / boxArea;
        if (fillRatio >= 0.56) {
          candidates.push({ x, y, score: fillRatio, isHollow: false });
        } else if (fillRatio >= 0.30) {
          const irx = Math.max(1, Math.floor(rX * 0.45));
          const iry = Math.max(1, Math.floor(rY * 0.45));
          const innerRatio = boxSum(x - irx, y - iry, x + irx, y + iry) / ((irx * 2 + 1) * (iry * 2 + 1));
          if (innerRatio < 0.28) {
            candidates.push({ x, y, score: 0.55 - Math.abs(fillRatio - 0.42), isHollow: true });
          }
        }
      }
    }

    candidates.sort((a, b) => b.score - a.score);
    const minDistX = Math.max(14, bestSpacing * 1.15);
    const minDistY = Math.max(8, bestSpacing * 0.65);
    const kept = [];

    for (const c of candidates) {
      if (!kept.some((k) => Math.abs(c.x - k.x) < minDistX && Math.abs(c.y - k.y) < minDistY * 2.4)) {
        kept.push(c);
      }
    }
    kept.sort((a, b) => a.x - b.x);

    const detectedNotes = kept.slice(0, 32).map((k) => {
      const step = Math.max(-2, Math.min(12, Math.round((bottomLineY - k.y) / (bestSpacing / 2))));
      const mapped = STEP_TO_NOTE[String(step)] || STEP_TO_NOTE['0'];
      return { name: mapped.name, midi: mapped.midi, beats: k.isHollow ? 2 : 1, x: k.x, y: k.y };
    });

    ctx.save();
    ctx.strokeStyle = 'rgba(61, 90, 128, 0.42)';
    ctx.lineWidth = 1.5;
    staffLines.forEach((ly) => {
      ctx.beginPath();
      ctx.moveTo(20, ly);
      ctx.lineTo(w - 20, ly);
      ctx.stroke();
    });
    detectedNotes.forEach((n) => {
      ctx.strokeStyle = n.beats >= 2 ? '#2a9d8f' : '#e86f3c';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(n.x, n.y, Math.max(10, bestSpacing * 0.62), 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = n.beats >= 2 ? '#2a9d8f' : '#e86f3c';
      ctx.font = 'bold 12px Nunito, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(n.name, n.x, Math.max(14, n.y - bestSpacing * 0.85));
    });
    ctx.restore();

    return { staffLines, lineSpacing: bestSpacing, notes: detectedNotes };
  }

  global.SheetOMR = {
    SAMPLE_SONGS,
    STEP_TO_NOTE,
    MIDI_TO_STEP,
    noteNameToDiatonicFromC4,
    parseNoteString,
    drawSourceToScanCanvas,
    scanSheetCanvas,
  };
})(window);
