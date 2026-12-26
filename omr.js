/* ==========================================================================
   omr.js — Client-Side Sheet Music Photo Scanner (Optical Music Recognition)
   Detects 5-line treble staves, isolates noteheads via blob analysis,
   maps vertical positions to pitches, and draws detection overlays.
   ========================================================================== */

(function (global) {
  'use strict';

  // Diatonic treble clef steps relative to bottom line E4 (step 0 = E4)
  // Step index: -2=C4, -1=D4, 0=E4, 1=F4, 2=G4, 3=A4, 4=B4, 5=C5, 6=D5, 7=E5, 8=F5, 9=G5, 10=A5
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

  const MIDI_TO_STEP = {};
  Object.keys(STEP_TO_NOTE).forEach((k) => {
    MIDI_TO_STEP[STEP_TO_NOTE[k].midi] = parseInt(k, 10);
  });

  // Starter songs (also rendered as crisp scannable sheet images so kids can test scanning immediately)
  const SAMPLE_SONGS = {
    twinkle: {
      title: 'Twinkle Twinkle Little Star',
      notes: [
        { name: 'C4', midi: 60, beats: 1 },
        { name: 'C4', midi: 60, beats: 1 },
        { name: 'G4', midi: 67, beats: 1 },
        { name: 'G4', midi: 67, beats: 1 },
        { name: 'A4', midi: 69, beats: 1 },
        { name: 'A4', midi: 69, beats: 1 },
        { name: 'G4', midi: 67, beats: 2 },
        { name: 'F4', midi: 65, beats: 1 },
        { name: 'F4', midi: 65, beats: 1 },
        { name: 'E4', midi: 64, beats: 1 },
        { name: 'E4', midi: 64, beats: 1 },
        { name: 'D4', midi: 62, beats: 1 },
        { name: 'D4', midi: 62, beats: 1 },
        { name: 'C4', midi: 60, beats: 2 },
      ],
    },
    mary: {
      title: 'Mary Had a Little Lamb',
      notes: [
        { name: 'E4', midi: 64, beats: 1 },
        { name: 'D4', midi: 62, beats: 1 },
        { name: 'C4', midi: 60, beats: 1 },
        { name: 'D4', midi: 62, beats: 1 },
        { name: 'E4', midi: 64, beats: 1 },
        { name: 'E4', midi: 64, beats: 1 },
        { name: 'E4', midi: 64, beats: 2 },
        { name: 'D4', midi: 62, beats: 1 },
        { name: 'D4', midi: 62, beats: 1 },
        { name: 'D4', midi: 62, beats: 2 },
        { name: 'E4', midi: 64, beats: 1 },
        { name: 'G4', midi: 67, beats: 1 },
        { name: 'G4', midi: 67, beats: 2 },
      ],
    },
    ode: {
      title: 'Ode to Joy',
      notes: [
        { name: 'E4', midi: 64, beats: 1 },
        { name: 'E4', midi: 64, beats: 1 },
        { name: 'F4', midi: 65, beats: 1 },
        { name: 'G4', midi: 67, beats: 1 },
        { name: 'G4', midi: 67, beats: 1 },
        { name: 'F4', midi: 65, beats: 1 },
        { name: 'E4', midi: 64, beats: 1 },
        { name: 'D4', midi: 62, beats: 1 },
        { name: 'C4', midi: 60, beats: 1 },
        { name: 'C4', midi: 60, beats: 1 },
        { name: 'D4', midi: 62, beats: 1 },
        { name: 'E4', midi: 64, beats: 1 },
        { name: 'E4', midi: 64, beats: 1.5 },
        { name: 'D4', midi: 62, beats: 0.5 },
        { name: 'D4', midi: 62, beats: 2 },
      ],
    },
    scale: {
      title: 'C Major Warmup',
      notes: [
        { name: 'C4', midi: 60, beats: 1 },
        { name: 'D4', midi: 62, beats: 1 },
        { name: 'E4', midi: 64, beats: 1 },
        { name: 'F4', midi: 65, beats: 1 },
        { name: 'G4', midi: 67, beats: 1 },
        { name: 'A4', midi: 69, beats: 1 },
        { name: 'B4', midi: 71, beats: 1 },
        { name: 'C5', midi: 72, beats: 2 },
      ],
    },
  };

  /**
   * Draw a clean sheet music image of a sample song onto a canvas
   * (so the real OMR scanner runs on actual pixels!)
   */
  function renderSampleSheetToCanvas(canvas, songKey) {
    const song = SAMPLE_SONGS[songKey] || SAMPLE_SONGS.twinkle;
    const w = canvas.width;
    const h = canvas.height;
    const ctx = canvas.getContext('2d');

    // Warm paper background
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);

    // Subtle page title
    ctx.fillStyle = '#333333';
    ctx.font = 'bold 16px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.fillText(song.title, w / 2, 30);

    const staffTop = 86;
    const lineSpacing = 18; // 5 lines: 86, 104, 122, 140, 158 (bottom = E4)
    const bottomLineY = staffTop + 4 * lineSpacing;

    // Draw 5 staff lines
    ctx.strokeStyle = '#1b1b1b';
    ctx.lineWidth = 2;
    for (let i = 0; i < 5; i++) {
      const y = staffTop + i * lineSpacing;
      ctx.beginPath();
      ctx.moveTo(40, y);
      ctx.lineTo(w - 40, y);
      ctx.stroke();
    }

    // Draw simple treble clef marker on the left
    ctx.fillStyle = '#1b1b1b';
    ctx.font = '72px Georgia, serif';
    ctx.textAlign = 'left';
    ctx.fillText('𝄞', 46, bottomLineY - 2);

    // Draw notes evenly spaced
    const startX = 118;
    const endX = w - 64;
    const stepX = (endX - startX) / Math.max(song.notes.length - 1, 1);

    song.notes.forEach((n, idx) => {
      const step = MIDI_TO_STEP[n.midi] !== undefined ? MIDI_TO_STEP[n.midi] : 0;
      const x = startX + idx * stepX;
      const y = bottomLineY - step * (lineSpacing / 2);

      // Ledger line for C4
      if (step <= -2) {
        ctx.strokeStyle = '#1b1b1b';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x - 14, bottomLineY + lineSpacing);
        ctx.lineTo(x + 14, bottomLineY + lineSpacing);
        ctx.stroke();
      }

      // Notehead
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(-0.24);
      ctx.beginPath();
      ctx.ellipse(0, 0, 8.8, 6.4, 0, 0, Math.PI * 2);
      if (n.beats >= 2) {
        ctx.fillStyle = '#ffffff';
        ctx.fill();
        ctx.lineWidth = 2.6;
        ctx.strokeStyle = '#111111';
        ctx.stroke();
      } else {
        ctx.fillStyle = '#111111';
        ctx.fill();
      }
      ctx.restore();

      // Stem
      ctx.strokeStyle = '#111111';
      ctx.lineWidth = 2;
      ctx.beginPath();
      if (step < 4) {
        ctx.moveTo(x + 7.5, y);
        ctx.lineTo(x + 7.5, y - 42);
      } else {
        ctx.moveTo(x - 7.5, y);
        ctx.lineTo(x - 7.5, y + 42);
      }
      ctx.stroke();
    });

    return song;
  }

  /**
   * Real Client-Side OMR Scanner:
   * 1. Grayscale & adaptive dark-pixel thresholding
   * 2. Horizontal projection to find the 5 periodic staff lines
   * 3. Staff line suppression + connected-component blob search for noteheads
   * 4. Map blob centroids to musical pitches & detect filled vs hollow (quarter vs half)
   */
  function scanSheetCanvas(canvas) {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const w = canvas.width;
    const h = canvas.height;
    const imgData = ctx.getImageData(0, 0, w, h);
    const data = imgData.data;

    // Step 1: Grayscale & Otsu-like dynamic threshold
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

    // Step 2: Detect 5 equally spaced staff lines via comb-filter scoring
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
          // Local 3-row peak around each staff line
          score += Math.max(rowProj[ly - 1] || 0, rowProj[ly] || 0, rowProj[ly + 1] || 0);
        }
        // Penalize mid-space rows so solid dark blocks don't win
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
    const staffConfidence = bestScore / (5 * w);

    // Step 3: Remove thin horizontal staff lines & vertical stems using morphological opening-like filter
    // A pixel belongs to a notehead if there is a dense dark neighborhood around it (~0.55 * spacing)
    const rY = Math.max(2, Math.round(bestSpacing * 0.28));
    const rX = Math.max(3, Math.round(bestSpacing * 0.36));
    const searchTop = Math.max(rY, bestTop - Math.round(bestSpacing * 2.5));
    const searchBottom = Math.min(h - rY - 1, bottomLineY + Math.round(bestSpacing * 2.5));

    // Build integral image of binary mask for O(1) density queries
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

    // Score candidate notehead centers (handles both filled and hollow noteheads)
    const candidates = [];
    const boxW = rX * 2 + 1;
    const boxH = rY * 2 + 1;
    const boxArea = boxW * boxH;
    const leftMargin = Math.round(w * 0.12); // skip treble clef area

    for (let y = searchTop; y <= searchBottom; y += 2) {
      for (let x = leftMargin; x < w - rX - 8; x += 2) {
        const darkCount = boxSum(x - rX, y - rY, x + rX, y + rY);
        const fillRatio = darkCount / boxArea;

        // Filled notehead: high solid density (> 0.56)
        // Hollow half note: ring density (outer box has ~0.34-0.55, inner center is bright)
        let isNote = false;
        let isHollow = false;

        if (fillRatio >= 0.56) {
          isNote = true;
        } else if (fillRatio >= 0.30 && fillRatio < 0.56) {
          const innerDark = boxSum(x - Math.max(1, Math.floor(rX * 0.45)), y - Math.max(1, Math.floor(rY * 0.45)), x + Math.max(1, Math.floor(rX * 0.45)), y + Math.max(1, Math.floor(rY * 0.45)));
          const innerArea = (Math.max(1, Math.floor(rX * 0.45)) * 2 + 1) * (Math.max(1, Math.floor(rY * 0.45)) * 2 + 1);
          const innerRatio = innerDark / innerArea;
          // Hollow ring: bright center + dark border
          if (innerRatio < 0.28) {
            isNote = true;
            isHollow = true;
          }
        }

        if (isNote) {
          candidates.push({ x, y, score: isHollow ? 0.55 - Math.abs(fillRatio - 0.42) : fillRatio, isHollow });
        }
      }
    }

    // Non-maximum suppression to cluster candidate pixels into distinct noteheads
    candidates.sort((a, b) => b.score - a.score);
    const minDistX = Math.max(14, bestSpacing * 1.15);
    const minDistY = Math.max(8, bestSpacing * 0.65);
    const kept = [];

    for (let i = 0; i < candidates.length; i++) {
      const c = candidates[i];
      let overlaps = false;
      for (let j = 0; j < kept.length; j++) {
        if (Math.abs(c.x - kept[j].x) < minDistX && Math.abs(c.y - kept[j].y) < minDistY * 2.4) {
          overlaps = true;
          break;
        }
      }
      if (!overlaps) {
        kept.push(c);
      }
    }

    // Sort left-to-right
    kept.sort((a, b) => a.x - b.x);

    // Map vertical center to treble clef step
    const detectedNotes = kept.slice(0, 32).map((k) => {
      const rawStep = (bottomLineY - k.y) / (bestSpacing / 2);
      const step = Math.max(-2, Math.min(12, Math.round(rawStep)));
      const mapped = STEP_TO_NOTE[String(step)] || STEP_TO_NOTE['0'];
      return {
        name: mapped.name,
        midi: mapped.midi,
        beats: k.isHollow ? 2 : 1,
        x: k.x,
        y: k.y,
        isHollow: k.isHollow,
      };
    });

    // Draw clean visual detection overlay directly onto canvas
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

      // Label badge above note
      ctx.fillStyle = n.beats >= 2 ? '#2a9d8f' : '#e86f3c';
      ctx.font = 'bold 12px Nunito, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(n.name, n.x, Math.max(14, n.y - bestSpacing * 0.85));
    });
    ctx.restore();

    return {
      staffLines,
      lineSpacing: bestSpacing,
      confidence: staffConfidence,
      notes: detectedNotes,
    };
  }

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

  global.SheetOMR = {
    SAMPLE_SONGS,
    STEP_TO_NOTE,
    MIDI_TO_STEP,
    renderSampleSheetToCanvas,
    drawSourceToScanCanvas,
    scanSheetCanvas,
  };
})(window);
