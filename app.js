/* ==========================================================================
   app.js — PianoBuddy Controller: Staff Renderer, Falling-Notes Visualizer,
            Interactive Keyboard, Recording Session, & Sequence Alignment Grader
   ========================================================================== */

(function () {
  'use strict';

  const { PianoAudioEngine, midiToName } = window.PianoAudio;
  const { SAMPLE_SONGS, MIDI_TO_STEP, renderSampleSheetToCanvas, drawSourceToScanCanvas, scanSheetCanvas } = window.SheetOMR;

  const audio = new PianoAudioEngine();

  // 2-Octave Keyboard: C4 (60) to C6 (84) -> 15 white keys, 10 black keys
  const KEY_MIN_MIDI = 60;
  const KEY_MAX_MIDI = 84;
  const WHITE_KEY_NOTES = [0, 2, 4, 5, 7, 9, 11]; // C, D, E, F, G, A, B
  const DIATONIC_SCALE_MIDIS = [60, 62, 64, 65, 67, 69, 71, 72, 74, 76, 77, 79, 81, 83, 84];

  // Computer keyboard mapping for easy play without a piano nearby
  const KEYBOARD_MAP = {
    a: 60, w: 61, s: 62, e: 63, d: 64, f: 65, t: 66,
    g: 67, y: 68, h: 69, u: 70, j: 71, k: 72, o: 73,
    l: 74, p: 75, ';': 76,
  };

  // Application State
  const state = {
    activeStep: 'scan',
    songTitle: 'Twinkle Twinkle Little Star',
    notes: [], // [{ name, midi, beats }]
    bpm: 84,
    showNoteNames: true,
    metronomeOn: false,
    waitMode: false,

    // Watch & Learn playback
    isPlayingDemo: false,
    demoCurrentBeat: 0,
    demoLastTs: 0,
    demoTriggeredIdx: -1,
    demoLastBeatInt: -1,
    demoRaf: null,
    waitTargetIdx: 0,

    // Camera
    cameraStream: null,

    // Play & Grade recording
    isRecording: false,
    isCountingIn: false,
    recStartTimeMs: 0,
    recRaf: null,
    recCurrentIdx: -1,
    playedEvents: [], // [{ midi, name, timeSec }]
    lastGrades: null, // array matching notes: { status: 'perfect'|'close'|'miss', playedName, timingDeltaMs }
    recordedAudioUrl: null,
    playbackAudioEl: null,
  };

  // DOM References
  const dom = {
    stepBtns: document.querySelectorAll('.step-btn'),
    panels: {
      scan: document.getElementById('panel-scan'),
      learn: document.getElementById('panel-learn'),
      play: document.getElementById('panel-play'),
    },
    currentSongName: document.getElementById('current-song-name'),
    currentNoteCount: document.getElementById('current-note-count'),

    // Step 1
    btnOpenCamera: document.getElementById('btn-open-camera'),
    btnCloseCamera: document.getElementById('btn-close-camera'),
    btnSnapPhoto: document.getElementById('btn-snap-photo'),
    cameraContainer: document.getElementById('camera-container'),
    cameraVideo: document.getElementById('camera-video'),
    fileSheetUpload: document.getElementById('file-sheet-upload'),
    scanCanvas: document.getElementById('scan-canvas'),
    scanStatusText: document.getElementById('scan-status-text'),
    sampleChips: document.querySelectorAll('.sample-chip'),
    detectedNotesList: document.getElementById('detected-notes-list'),
    btnAddNote: document.getElementById('btn-add-note'),
    btnGoLearn: document.getElementById('btn-go-learn'),

    // Step 2
    btnPlayDemo: document.getElementById('btn-play-demo'),
    labelPlayDemo: document.getElementById('label-play-demo'),
    btnRestartDemo: document.getElementById('btn-restart-demo'),
    btnWaitMode: document.getElementById('btn-wait-mode'),
    waitModeState: document.getElementById('wait-mode-state'),
    tempoSlider: document.getElementById('tempo-slider'),
    tempoValue: document.getElementById('tempo-value'),
    tempoBadge: document.getElementById('tempo-badge'),
    toggleNoteNames: document.getElementById('toggle-note-names'),
    toggleMetronome: document.getElementById('toggle-metronome'),
    btnGoPlay: document.getElementById('btn-go-play'),
    learnHintBanner: document.getElementById('learn-hint-banner'),
    learnStaffSvg: document.getElementById('learn-staff-svg'),
    waterfallCanvas: document.getElementById('waterfall-canvas'),
    pianoLearn: document.getElementById('piano-keyboard-learn'),

    // Step 3
    btnStartRecord: document.getElementById('btn-start-record'),
    labelRecordBtn: document.getElementById('label-record-btn'),
    micDot: document.getElementById('mic-dot'),
    heardNoteReadout: document.getElementById('heard-note-readout'),
    countinOverlay: document.getElementById('countin-overlay'),
    countinText: document.getElementById('countin-text'),
    playStaffSvg: document.getElementById('play-staff-svg'),
    playStaffTitle: document.getElementById('play-staff-title'),
    gradeReport: document.getElementById('grade-report'),
    gradeStars: document.getElementById('grade-stars'),
    gradeHeadline: document.getElementById('grade-headline'),
    gradeEncouragement: document.getElementById('grade-encouragement'),
    metricOverall: document.getElementById('metric-overall'),
    metricPitch: document.getElementById('metric-pitch'),
    metricTiming: document.getElementById('metric-timing'),
    btnPlaybackRecording: document.getElementById('btn-playback-recording'),
    btnTryAgain: document.getElementById('btn-try-again'),
    btnBackToLearn: document.getElementById('btn-back-to-learn'),
    noteBreakdown: document.getElementById('note-breakdown'),
    pianoPlay: document.getElementById('piano-keyboard-play'),
  };

  /* ========================================================================
     1. Navigation & Global Song Sync
     ======================================================================== */

  function switchStep(stepName) {
    if (state.isPlayingDemo) stopDemoPlayback();
    if (state.isRecording || state.isCountingIn) stopRecordingSession(false);
    closeCamera();

    state.activeStep = stepName;
    dom.stepBtns.forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.step === stepName);
    });
    Object.keys(dom.panels).forEach((key) => {
      dom.panels[key].classList.toggle('active', key === stepName);
    });

    if (stepName === 'learn') {
      renderStaffSVG(dom.learnStaffSvg, state.notes, {
        activeIdx: state.waitMode ? state.waitTargetIdx : -1,
        showNames: state.showNoteNames,
      });
      drawWaterfall();
      highlightWaitTargetKey();
    } else if (stepName === 'play') {
      renderStaffSVG(dom.playStaffSvg, state.notes, {
        activeIdx: -1,
        grades: state.lastGrades,
        showNames: state.showNoteNames,
      });
    }
  }

  function updateSongHeader() {
    dom.currentSongName.textContent = state.songTitle;
    dom.currentNoteCount.textContent = `${state.notes.length} notes`;
  }

  function computeSongTimeline(notes) {
    let beatCursor = 0;
    return notes.map((n, idx) => {
      const startBeat = beatCursor;
      const beats = n.beats || 1;
      beatCursor += beats;
      return { ...n, idx, startBeat, endBeat: beatCursor };
    });
  }

  /* ========================================================================
     2. Step 1 — Sheet Music Scanning, Camera, Upload & Note Editor
     ======================================================================== */

  function loadAndScanSample(songKey) {
    dom.sampleChips.forEach((c) => c.classList.toggle('active', c.dataset.song === songKey));
    const song = renderSampleSheetToCanvas(dom.scanCanvas, songKey);
    const result = scanSheetCanvas(dom.scanCanvas);

    state.songTitle = song.title;
    // Use OMR detected notes (falls back cleanly if canvas was empty)
    if (result.notes.length >= 4) {
      state.notes = result.notes.map((n) => ({ name: n.name, midi: n.midi, beats: n.beats }));
      dom.scanStatusText.textContent = `Scanned "${song.title}" — found ${result.notes.length} notes on the treble staff!`;
    } else {
      state.notes = song.notes.map((n) => ({ ...n }));
      dom.scanStatusText.textContent = `Loaded "${song.title}" (${state.notes.length} notes).`;
    }
    state.lastGrades = null;
    dom.gradeReport.classList.add('hidden');
    updateSongHeader();
    renderDetectedNotesEditor();
  }

  function handleUploadedImage(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        drawSourceToScanCanvas(dom.scanCanvas, img);
        const result = scanSheetCanvas(dom.scanCanvas);
        dom.sampleChips.forEach((c) => c.classList.remove('active'));
        state.songTitle = file.name.replace(/\.[^.]+$/, '') || 'My Scanned Music';

        if (result.notes.length > 0) {
          state.notes = result.notes.map((n) => ({ name: n.name, midi: n.midi, beats: n.beats }));
          dom.scanStatusText.textContent = `Detected ${result.notes.length} notes! Tap any note on the right to hear or adjust it.`;
        } else {
          dom.scanStatusText.textContent = 'Could not spot clear dark noteheads on 5 staff lines. Try a brighter, closer photo or edit notes on the right!';
        }
        state.lastGrades = null;
        dom.gradeReport.classList.add('hidden');
        updateSongHeader();
        renderDetectedNotesEditor();
      };
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  }

  async function openCamera() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      dom.scanStatusText.textContent = 'Camera is not available here. Use "Upload Photo" or pick a starter sheet below!';
      return;
    }
    try {
      state.cameraStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
        audio: false,
      });
      dom.cameraVideo.srcObject = state.cameraStream;
      dom.cameraContainer.classList.remove('hidden');
      dom.scanStatusText.textContent = 'Line up the 5 music staff lines inside the frame, then tap Snap Picture!';
    } catch (err) {
      dom.scanStatusText.textContent = 'Camera permission denied. You can upload a photo instead!';
    }
  }

  function closeCamera() {
    if (state.cameraStream) {
      state.cameraStream.getTracks().forEach((t) => t.stop());
      state.cameraStream = null;
    }
    dom.cameraVideo.srcObject = null;
    dom.cameraContainer.classList.add('hidden');
  }

  function snapCameraPhoto() {
    if (!state.cameraStream) return;
    drawSourceToScanCanvas(dom.scanCanvas, dom.cameraVideo);
    closeCamera();
    const result = scanSheetCanvas(dom.scanCanvas);
    dom.sampleChips.forEach((c) => c.classList.remove('active'));
    state.songTitle = 'Camera Sheet Photo';
    if (result.notes.length > 0) {
      state.notes = result.notes.map((n) => ({ name: n.name, midi: n.midi, beats: n.beats }));
      dom.scanStatusText.textContent = `Photo scanned! Found ${result.notes.length} notes. Check or tweak them on the right.`;
    } else {
      dom.scanStatusText.textContent = 'No clear notes detected in that snapshot. Try closer lighting or add/adjust notes on the right!';
    }
    state.lastGrades = null;
    dom.gradeReport.classList.add('hidden');
    updateSongHeader();
    renderDetectedNotesEditor();
  }

  function renderDetectedNotesEditor() {
    dom.detectedNotesList.innerHTML = '';
    if (state.notes.length === 0) {
      dom.detectedNotesList.innerHTML = '<p class="card-sub">No notes yet — click "+ Add Note" or pick a starter song.</p>';
      return;
    }

    state.notes.forEach((note, idx) => {
      const pill = document.createElement('div');
      pill.className = 'note-pill';

      const nameEl = document.createElement('span');
      nameEl.className = 'note-pill-name';
      nameEl.textContent = note.name;
      nameEl.title = 'Click to hear note';
      nameEl.addEventListener('click', () => audio.playNote(note.midi, 0.55));

      const downBtn = document.createElement('button');
      downBtn.type = 'button';
      downBtn.className = 'note-mini-btn';
      downBtn.textContent = '↓';
      downBtn.title = 'Lower pitch one step';
      downBtn.addEventListener('click', () => nudgeNote(idx, -1));

      const upBtn = document.createElement('button');
      upBtn.type = 'button';
      upBtn.className = 'note-mini-btn';
      upBtn.textContent = '↑';
      upBtn.title = 'Raise pitch one step';
      upBtn.addEventListener('click', () => nudgeNote(idx, 1));

      const durBtn = document.createElement('button');
      durBtn.type = 'button';
      durBtn.className = 'note-dur-btn';
      durBtn.textContent = note.beats >= 2 ? 'Half' : note.beats <= 0.5 ? '8th' : '1 Beat';
      durBtn.title = 'Toggle note length';
      durBtn.addEventListener('click', () => {
        note.beats = note.beats === 1 ? 2 : note.beats === 2 ? 0.5 : 1;
        renderDetectedNotesEditor();
      });

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'note-mini-btn del';
      delBtn.textContent = '×';
      delBtn.title = 'Remove note';
      delBtn.addEventListener('click', () => {
        state.notes.splice(idx, 1);
        updateSongHeader();
        renderDetectedNotesEditor();
      });

      pill.append(nameEl, downBtn, upBtn, durBtn, delBtn);
      dom.detectedNotesList.appendChild(pill);
    });
  }

  function nudgeNote(idx, dir) {
    const note = state.notes[idx];
    let scaleIdx = DIATONIC_SCALE_MIDIS.indexOf(note.midi);
    if (scaleIdx === -1) {
      // Nearest diatonic step
      scaleIdx = DIATONIC_SCALE_MIDIS.findIndex((m) => m >= note.midi);
      if (scaleIdx === -1) scaleIdx = DIATONIC_SCALE_MIDIS.length - 1;
    }
    const nextIdx = Math.max(0, Math.min(DIATONIC_SCALE_MIDIS.length - 1, scaleIdx + dir));
    note.midi = DIATONIC_SCALE_MIDIS[nextIdx];
    note.name = midiToName(note.midi);
    audio.playNote(note.midi, 0.45);
    renderDetectedNotesEditor();
  }

  /* ========================================================================
     3. Interactive 2-Octave Piano Keyboard Builder
     ======================================================================== */

  function buildPianoKeyboard(container, mode) {
    container.innerHTML = '';
    const whiteMidis = [];
    for (let m = KEY_MIN_MIDI; m <= KEY_MAX_MIDI; m++) {
      if (WHITE_KEY_NOTES.includes(m % 12)) whiteMidis.push(m);
    }

    const totalWhite = whiteMidis.length; // 15 white keys

    whiteMidis.forEach((midi) => {
      const key = document.createElement('button');
      key.type = 'button';
      key.className = 'piano-key-white';
      key.dataset.midi = String(midi);
      key.setAttribute('aria-label', midiToName(midi));

      const lbl = document.createElement('span');
      lbl.className = 'key-label';
      lbl.textContent = midiToName(midi);
      key.appendChild(lbl);

      attachKeyEvents(key, midi, mode);
      container.appendChild(key);
    });

    // Position black keys cleanly between their adjacent white keys
    whiteMidis.forEach((midi, wIdx) => {
      const nextMidi = midi + 1;
      if (nextMidi <= KEY_MAX_MIDI && !WHITE_KEY_NOTES.includes(nextMidi % 12)) {
        const key = document.createElement('button');
        key.type = 'button';
        key.className = 'piano-key-black';
        key.dataset.midi = String(nextMidi);
        key.setAttribute('aria-label', midiToName(nextMidi));

        const leftPercent = ((wIdx + 1) / totalWhite) * 100 - 2.15;
        key.style.left = `${leftPercent}%`;

        const lbl = document.createElement('span');
        lbl.className = 'key-label';
        lbl.textContent = midiToName(nextMidi).replace(/\d/, '');
        key.appendChild(lbl);

        attachKeyEvents(key, nextMidi, mode);
        container.appendChild(key);
      }
    });
  }

  function attachKeyEvents(keyEl, midi, mode) {
    const press = (e) => {
      e.preventDefault();
      triggerUserPianoNote(midi, mode);
    };
    keyEl.addEventListener('pointerdown', press);
  }

  function flashPianoKey(container, midi, className = 'active', durationMs = 260) {
    const el = container.querySelector(`[data-midi="${midi}"]`);
    if (!el) return;
    el.classList.add(className);
    clearTimeout(el._flashTimer);
    el._flashTimer = setTimeout(() => el.classList.remove(className), durationMs);
  }

  function clearKeyHighlights(container, className) {
    container.querySelectorAll(`.${className}`).forEach((el) => el.classList.remove(className));
  }

  function triggerUserPianoNote(midi, sourceMode) {
    audio.playNote(midi, 0.65);
    const name = midiToName(midi);

    if (state.activeStep === 'learn') {
      flashPianoKey(dom.pianoLearn, midi, 'active', 240);
      if (state.waitMode && state.notes.length > 0) {
        const expected = state.notes[state.waitTargetIdx];
        if (expected && expected.midi === midi) {
          state.waitTargetIdx++;
          if (state.waitTargetIdx >= state.notes.length) {
            dom.learnHintBanner.innerHTML = '<strong>Hooray! You finished every single note!</strong> Press Restart to play again.';
            audio.playCelebrationChime();
            state.waitTargetIdx = 0;
          } else {
            dom.learnHintBanner.innerHTML = `Nice! Now play <strong>${state.notes[state.waitTargetIdx].name}</strong>!`;
          }
          renderStaffSVG(dom.learnStaffSvg, state.notes, {
            activeIdx: state.waitTargetIdx,
            showNames: state.showNoteNames,
          });
          highlightWaitTargetKey();
          drawWaterfall();
        } else if (expected) {
          dom.learnHintBanner.innerHTML = `You played <strong>${name}</strong> — try the blue key <strong>${expected.name}</strong>!`;
        }
      }
    } else if (state.activeStep === 'play') {
      flashPianoKey(dom.pianoPlay, midi, 'active', 240);
      dom.heardNoteReadout.textContent = name;
      if (state.isRecording) {
        recordPlayedNoteEvent(midi, name);
      }
    }
  }

  /* ========================================================================
     4. Crisp SVG Musical Staff Renderer
     ======================================================================== */

  function renderStaffSVG(svgEl, notes, options = {}) {
    const { activeIdx = -1, grades = null, showNames = true } = options;
    const ns = 'http://www.w3.org/2000/svg';
    const noteCount = Math.max(notes.length, 1);
    const width = Math.max(820, 120 + noteCount * 54);
    const height = 152;
    svgEl.setAttribute('viewBox', `0 0 ${width} ${height}`);
    svgEl.innerHTML = '';

    const staffTop = 36;
    const lineSpacing = 15;
    const bottomLineY = staffTop + 4 * lineSpacing; // E4 = 96

    // 5 Staff lines
    for (let i = 0; i < 5; i++) {
      const y = staffTop + i * lineSpacing;
      const line = document.createElementNS(ns, 'line');
      line.setAttribute('x1', '20');
      line.setAttribute('x2', String(width - 20));
      line.setAttribute('y1', String(y));
      line.setAttribute('y2', String(y));
      line.setAttribute('stroke', '#b5a898');
      line.setAttribute('stroke-width', '1.6');
      svgEl.appendChild(line);
    }

    // Treble Clef glyph
    const clef = document.createElementNS(ns, 'text');
    clef.setAttribute('x', '24');
    clef.setAttribute('y', String(bottomLineY + 1));
    clef.setAttribute('font-size', '64');
    clef.setAttribute('font-family', 'Georgia, serif');
    clef.setAttribute('fill', '#2d2620');
    clef.textContent = '𝄞';
    svgEl.appendChild(clef);

    const startX = 92;
    const usableW = width - startX - 38;
    const spacingX = noteCount > 1 ? usableW / (noteCount - 1) : 0;

    let beatAccum = 0;
    notes.forEach((note, idx) => {
      const x = noteCount === 1 ? startX + usableW / 2 : startX + idx * spacingX;
      const step = MIDI_TO_STEP[note.midi] !== undefined ? MIDI_TO_STEP[note.midi] : 0;
      const y = bottomLineY - step * (lineSpacing / 2);

      // Measure barline every 4 beats
      if (idx > 0 && beatAccum > 0 && beatAccum % 4 === 0) {
        const barX = x - spacingX / 2;
        const bar = document.createElementNS(ns, 'line');
        bar.setAttribute('x1', String(barX));
        bar.setAttribute('x2', String(barX));
        bar.setAttribute('y1', String(staffTop));
        bar.setAttribute('y2', String(bottomLineY));
        bar.setAttribute('stroke', '#cfc3b4');
        bar.setAttribute('stroke-width', '1.5');
        svgEl.appendChild(bar);
      }
      beatAccum += note.beats || 1;

      // Active highlight halo
      if (idx === activeIdx) {
        const halo = document.createElementNS(ns, 'rect');
        halo.setAttribute('x', String(x - 16));
        halo.setAttribute('y', String(staffTop - 16));
        halo.setAttribute('width', '32');
        halo.setAttribute('height', String(bottomLineY - staffTop + 44));
        halo.setAttribute('rx', '10');
        halo.setAttribute('fill', 'rgba(61, 90, 128, 0.14)');
        svgEl.appendChild(halo);
      }

      // Color by grade or active state
      let color = '#2d2620';
      if (grades && grades[idx]) {
        if (grades[idx].status === 'perfect') color = '#2a9d8f';
        else if (grades[idx].status === 'close') color = '#e9a035';
        else color = '#d9534f';
      } else if (idx === activeIdx) {
        color = '#e86f3c';
      }

      // Ledger line for C4 or high notes
      if (step <= -2) {
        const led = document.createElementNS(ns, 'line');
        led.setAttribute('x1', String(x - 12));
        led.setAttribute('x2', String(x + 12));
        led.setAttribute('y1', String(bottomLineY + lineSpacing));
        led.setAttribute('y2', String(bottomLineY + lineSpacing));
        led.setAttribute('stroke', color);
        led.setAttribute('stroke-width', '1.8');
        svgEl.appendChild(led);
      }

      // Notehead
      const head = document.createElementNS(ns, 'ellipse');
      head.setAttribute('cx', String(x));
      head.setAttribute('cy', String(y));
      head.setAttribute('rx', '7.2');
      head.setAttribute('ry', '5.4');
      head.setAttribute('transform', `rotate(-16 ${x} ${y})`);
      if ((note.beats || 1) >= 2) {
        head.setAttribute('fill', '#fffdf9');
        head.setAttribute('stroke', color);
        head.setAttribute('stroke-width', '2.5');
      } else {
        head.setAttribute('fill', color);
      }
      svgEl.appendChild(head);

      // Stem
      const stem = document.createElementNS(ns, 'line');
      if (step < 4) {
        stem.setAttribute('x1', String(x + 6.5));
        stem.setAttribute('x2', String(x + 6.5));
        stem.setAttribute('y1', String(y));
        stem.setAttribute('y2', String(y - 34));
      } else {
        stem.setAttribute('x1', String(x - 6.5));
        stem.setAttribute('x2', String(x - 6.5));
        stem.setAttribute('y1', String(y));
        stem.setAttribute('y2', String(y + 34));
      }
      stem.setAttribute('stroke', color);
      stem.setAttribute('stroke-width', '1.9');
      svgEl.appendChild(stem);

      // Optional Note Name Label underneath for 8-year-old learners
      if (showNames) {
        const lbl = document.createElementNS(ns, 'text');
        lbl.setAttribute('x', String(x));
        lbl.setAttribute('y', String(height - 10));
        lbl.setAttribute('text-anchor', 'middle');
        lbl.setAttribute('font-size', '12');
        lbl.setAttribute('font-weight', '800');
        lbl.setAttribute('font-family', 'Fredoka, Nunito, sans-serif');
        lbl.setAttribute('fill', color);
        lbl.textContent = note.name.replace(/\d/, '');
        svgEl.appendChild(lbl);
      }
    });
  }

  /* ========================================================================
     5. Step 2 — Watch & Learn (Falling Notes Waterfall + Guided Playback)
     ======================================================================== */

  function getKeyRectForMidi(midi, canvasWidth) {
    const whiteMidis = [];
    for (let m = KEY_MIN_MIDI; m <= KEY_MAX_MIDI; m++) {
      if (WHITE_KEY_NOTES.includes(m % 12)) whiteMidis.push(m);
    }
    const whiteW = canvasWidth / whiteMidis.length;
    const wIdx = whiteMidis.indexOf(midi);
    if (wIdx !== -1) {
      return { x: wIdx * whiteW + 3, w: whiteW - 6, isBlack: false };
    }
    // Black key sits between previous white key and next
    const prevWhiteIdx = whiteMidis.indexOf(midi - 1);
    const bw = whiteW * 0.62;
    const bx = (prevWhiteIdx + 1) * whiteW - bw / 2;
    return { x: bx, w: bw, isBlack: true };
  }

  function drawWaterfall() {
    const canvas = dom.waterfallCanvas;
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;

    ctx.fillStyle = '#221c18';
    ctx.fillRect(0, 0, w, h);

    // Subtle vertical lane dividers for C keys
    const whiteMidis = [];
    for (let m = KEY_MIN_MIDI; m <= KEY_MAX_MIDI; m++) {
      if (WHITE_KEY_NOTES.includes(m % 12)) whiteMidis.push(m);
    }
    const whiteW = w / whiteMidis.length;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
    ctx.lineWidth = 1;
    whiteMidis.forEach((m, i) => {
      if (m % 12 === 0 && i > 0) {
        ctx.beginPath();
        ctx.moveTo(i * whiteW, 0);
        ctx.lineTo(i * whiteW, h);
        ctx.stroke();
      }
    });

    // Hit line near bottom
    ctx.strokeStyle = 'rgba(232, 111, 60, 0.45)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, h - 6);
    ctx.lineTo(w, h - 6);
    ctx.stroke();

    const timeline = computeSongTimeline(state.notes);
    const pixelsPerBeat = 56;
    const currentBeat = state.waitMode
      ? (timeline[state.waitTargetIdx] ? timeline[state.waitTargetIdx].startBeat : 0)
      : state.demoCurrentBeat;

    timeline.forEach((n, idx) => {
      const rect = getKeyRectForMidi(n.midi, w);
      const beatsUntilHit = n.startBeat - currentBeat;
      const noteH = Math.max(18, n.beats * pixelsPerBeat - 6);
      const bottomY = h - 6 - beatsUntilHit * pixelsPerBeat;
      const topY = bottomY - noteH;

      if (bottomY < -10 || topY > h + 10) return;

      const isActive =
        (state.waitMode && idx === state.waitTargetIdx) ||
        (!state.waitMode && currentBeat >= n.startBeat && currentBeat < n.endBeat);

      ctx.fillStyle = isActive
        ? '#e86f3c'
        : rect.isBlack
        ? '#648dc2'
        : '#2a9d8f';

      roundRect(ctx, rect.x, topY, rect.w, noteH, 8);
      ctx.fill();

      if (state.showNoteNames && noteH >= 22) {
        ctx.fillStyle = '#fffdf9';
        ctx.font = 'bold 12px Fredoka, Nunito, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(n.name.replace(/\d/, ''), rect.x + rect.w / 2, topY + noteH / 2 + 4);
      }
    });
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  function startDemoPlayback() {
    if (state.notes.length === 0) return;
    if (state.waitMode) {
      toggleWaitMode(false);
    }
    audio.ensureContext();
    state.isPlayingDemo = true;
    state.demoLastTs = performance.now();
    dom.labelPlayDemo.textContent = 'Pause';
    dom.learnHintBanner.innerHTML = 'Watch the orange keys light up as the melody plays!';

    const timeline = computeSongTimeline(state.notes);
    const totalBeats = timeline.length > 0 ? timeline[timeline.length - 1].endBeat : 0;

    if (state.demoCurrentBeat >= totalBeats) {
      state.demoCurrentBeat = 0;
      state.demoTriggeredIdx = -1;
      state.demoLastBeatInt = -1;
    }

    const tick = (now) => {
      if (!state.isPlayingDemo) return;
      const dtSec = Math.min(0.08, (now - state.demoLastTs) / 1000);
      state.demoLastTs = now;
      state.demoCurrentBeat += dtSec * (state.bpm / 60);

      // Metronome click on whole beats
      const beatInt = Math.floor(state.demoCurrentBeat);
      if (state.metronomeOn && beatInt > state.demoLastBeatInt && state.demoCurrentBeat < totalBeats) {
        state.demoLastBeatInt = beatInt;
        audio.playMetronomeClick(beatInt % 4 === 0);
      }

      // Trigger notes as playhead crosses them
      for (let i = state.demoTriggeredIdx + 1; i < timeline.length; i++) {
        if (state.demoCurrentBeat >= timeline[i].startBeat) {
          state.demoTriggeredIdx = i;
          const n = timeline[i];
          const durSec = (n.beats * 60) / state.bpm;
          audio.playNote(n.midi, Math.max(0.28, durSec * 0.92), 0.78);
          flashPianoKey(dom.pianoLearn, n.midi, 'guide', Math.max(200, durSec * 850));
          renderStaffSVG(dom.learnStaffSvg, state.notes, {
            activeIdx: i,
            showNames: state.showNoteNames,
          });
        } else {
          break;
        }
      }

      drawWaterfall();

      if (state.demoCurrentBeat >= totalBeats + 0.4) {
        stopDemoPlayback();
        state.demoCurrentBeat = 0;
        state.demoTriggeredIdx = -1;
        drawWaterfall();
        renderStaffSVG(dom.learnStaffSvg, state.notes, { activeIdx: -1, showNames: state.showNoteNames });
        dom.learnHintBanner.innerHTML = 'Song finished! Try <strong>Step-by-Step Mode</strong> or head to <strong>Play &amp; Grade</strong>!';
        return;
      }

      state.demoRaf = requestAnimationFrame(tick);
    };

    state.demoRaf = requestAnimationFrame(tick);
  }

  function stopDemoPlayback() {
    state.isPlayingDemo = false;
    if (state.demoRaf) {
      cancelAnimationFrame(state.demoRaf);
      state.demoRaf = null;
    }
    dom.labelPlayDemo.textContent = 'Play Song';
  }

  function restartDemo() {
    stopDemoPlayback();
    state.demoCurrentBeat = 0;
    state.demoTriggeredIdx = -1;
    state.demoLastBeatInt = -1;
    state.waitTargetIdx = 0;
    renderStaffSVG(dom.learnStaffSvg, state.notes, {
      activeIdx: state.waitMode ? 0 : -1,
      showNames: state.showNoteNames,
    });
    highlightWaitTargetKey();
    drawWaterfall();
  }

  function toggleWaitMode(forceState) {
    state.waitMode = typeof forceState === 'boolean' ? forceState : !state.waitMode;
    if (state.waitMode && state.isPlayingDemo) stopDemoPlayback();
    state.waitTargetIdx = 0;
    dom.btnWaitMode.setAttribute('aria-pressed', String(state.waitMode));
    dom.waitModeState.textContent = state.waitMode ? 'On' : 'Off';

    if (state.waitMode && state.notes.length > 0) {
      dom.learnHintBanner.innerHTML = `Step-by-Step Mode: Play the blue key <strong>${state.notes[0].name}</strong> to begin!`;
    } else {
      dom.learnHintBanner.innerHTML = 'Press <strong>Play Song</strong> to watch the keys light up, or click any piano key to try it!';
    }
    renderStaffSVG(dom.learnStaffSvg, state.notes, {
      activeIdx: state.waitMode ? 0 : -1,
      showNames: state.showNoteNames,
    });
    highlightWaitTargetKey();
    drawWaterfall();
  }

  function highlightWaitTargetKey() {
    clearKeyHighlights(dom.pianoLearn, 'wait-target');
    if (state.waitMode && state.notes[state.waitTargetIdx]) {
      const midi = state.notes[state.waitTargetIdx].midi;
      const el = dom.pianoLearn.querySelector(`[data-midi="${midi}"]`);
      if (el) el.classList.add('wait-target');
    }
  }

  /* ========================================================================
     6. Step 3 — Record Actual Piano Play & Grade Accuracy
     ======================================================================== */

  async function startRecordingSession() {
    if (state.notes.length === 0) return;
    audio.ensureContext();

    state.lastGrades = null;
    state.playedEvents = [];
    dom.gradeReport.classList.add('hidden');
    dom.btnStartRecord.classList.add('recording');
    dom.labelRecordBtn.textContent = 'Stop & Grade Now';

    // Try opening microphone for real acoustic/digital piano pitch detection
    const micRes = await audio.startMicRecording((pitchInfo) => {
      if (!pitchInfo) {
        dom.heardNoteReadout.textContent = '—';
        return;
      }
      dom.heardNoteReadout.textContent = `${pitchInfo.name}`;
      if (pitchInfo.isOnset) {
        flashPianoKey(dom.pianoPlay, pitchInfo.midi, 'active', 220);
        if (state.isRecording) {
          recordPlayedNoteEvent(pitchInfo.midi, pitchInfo.name);
        }
      }
    });

    if (micRes.ok) {
      dom.micDot.classList.add('listening');
    } else {
      dom.micDot.classList.remove('listening');
      dom.heardNoteReadout.textContent = 'Keys Mode';
    }

    // 4-Beat Count-In before recording starts
    state.isCountingIn = true;
    dom.countinOverlay.classList.remove('hidden');
    const beatMs = (60 / state.bpm) * 1000;
    const words = ['1 — Get Ready', '2 — Hands on Keys', '3 — Almost...', 'GO! Play Now!'];

    for (let i = 0; i < 4; i++) {
      if (!state.isCountingIn) return;
      dom.countinText.textContent = words[i];
      audio.playMetronomeClick(i === 3);
      await new Promise((r) => setTimeout(r, beatMs));
    }

    if (!state.isCountingIn) return;
    state.isCountingIn = false;
    state.isRecording = true;
    state.recStartTimeMs = performance.now();
    state.recCurrentIdx = -1;
    dom.countinOverlay.classList.add('hidden');

    const timeline = computeSongTimeline(state.notes);
    const totalBeats = timeline[timeline.length - 1].endBeat;
    const totalDurationSec = (totalBeats * 60) / state.bpm + 1.4; // generous tail for kids

    let lastMetBeat = -1;
    const loop = (now) => {
      if (!state.isRecording) return;
      const elapsedSec = (now - state.recStartTimeMs) / 1000;
      const currentBeat = elapsedSec * (state.bpm / 60);

      const beatInt = Math.floor(currentBeat);
      if (state.metronomeOn && beatInt > lastMetBeat && currentBeat < totalBeats) {
        lastMetBeat = beatInt;
        audio.playMetronomeClick(beatInt % 4 === 0);
      }

      // Highlight current guide note on staff & keyboard
      let activeIdx = -1;
      for (let i = 0; i < timeline.length; i++) {
        if (currentBeat >= timeline[i].startBeat && currentBeat < timeline[i].endBeat) {
          activeIdx = i;
          break;
        }
      }

      if (activeIdx !== state.recCurrentIdx) {
        state.recCurrentIdx = activeIdx;
        renderStaffSVG(dom.playStaffSvg, state.notes, {
          activeIdx,
          showNames: state.showNoteNames,
        });
        clearKeyHighlights(dom.pianoPlay, 'guide');
        if (activeIdx >= 0) {
          const el = dom.pianoPlay.querySelector(`[data-midi="${state.notes[activeIdx].midi}"]`);
          if (el) el.classList.add('guide');
        }
      }

      if (elapsedSec >= totalDurationSec) {
        stopRecordingSession(true);
        return;
      }

      state.recRaf = requestAnimationFrame(loop);
    };

    state.recRaf = requestAnimationFrame(loop);
  }

  function recordPlayedNoteEvent(midi, name) {
    const timeSec = (performance.now() - state.recStartTimeMs) / 1000;
    state.playedEvents.push({ midi, name, timeSec });
  }

  async function stopRecordingSession(shouldGrade = true) {
    state.isCountingIn = false;
    state.isRecording = false;
    if (state.recRaf) {
      cancelAnimationFrame(state.recRaf);
      state.recRaf = null;
    }

    dom.countinOverlay.classList.add('hidden');
    dom.btnStartRecord.classList.remove('recording');
    dom.labelRecordBtn.textContent = 'Start Recording';
    dom.micDot.classList.remove('listening');
    clearKeyHighlights(dom.pianoPlay, 'guide');

    const audioUrl = await audio.stopMicRecording();
    state.recordedAudioUrl = audioUrl;

    if (shouldGrade) {
      gradePerformance();
    }
  }

  /**
   * Sequence Alignment Grader (Needleman-Wunsch style DP)
   * Aligns played notes to expected sheet notes so one missed note doesn't
   * cascade into false errors for the rest of the song.
   */
  function gradePerformance() {
    const timeline = computeSongTimeline(state.notes);
    const expected = timeline.map((n) => ({
      ...n,
      expectedSec: (n.startBeat * 60) / state.bpm,
    }));
    const played = state.playedEvents;

    const M = expected.length;
    const N = played.length;

    // DP alignment matrix
    const dp = Array.from({ length: M + 1 }, () => new Float32Array(N + 1));
    const back = Array.from({ length: M + 1 }, () => new Int8Array(N + 1));
    const GAP_EXP = -1.2; // missed expected note
    const GAP_PLAY = -0.6; // extra played note

    for (let i = 1; i <= M; i++) {
      dp[i][0] = i * GAP_EXP;
      back[i][0] = 1; // up (missed expected)
    }
    for (let j = 1; j <= N; j++) {
      dp[0][j] = j * GAP_PLAY;
      back[0][j] = 2; // left (extra played)
    }

    for (let i = 1; i <= M; i++) {
      for (let j = 1; j <= N; j++) {
        const pitchDiff = Math.abs(expected[i - 1].midi - played[j - 1].midi);
        const timeDiff = Math.abs(expected[i - 1].expectedSec - played[j - 1].timeSec);
        // Allow octave-tolerant bonus if same pitch class (some acoustic overtones jump an octave)
        const sameNote = pitchDiff === 0;
        const octaveMatch = pitchDiff === 12;

        let matchScore = -1.6;
        if (sameNote) {
          matchScore = 3.0 - Math.min(1.5, timeDiff * 0.65);
        } else if (octaveMatch) {
          matchScore = 1.8 - Math.min(1.0, timeDiff * 0.65);
        }

        const diag = dp[i - 1][j - 1] + matchScore;
        const up = dp[i - 1][j] + GAP_EXP;
        const left = dp[i][j - 1] + GAP_PLAY;

        if (diag >= up && diag >= left) {
          dp[i][j] = diag;
          back[i][j] = 0;
        } else if (up >= left) {
          dp[i][j] = up;
          back[i][j] = 1;
        } else {
          dp[i][j] = left;
          back[i][j] = 2;
        }
      }
    }

    // Backtrack matches for each expected note
    const matchedPlayed = new Array(M).fill(null);
    let i = M;
    let j = N;
    while (i > 0 && j > 0) {
      if (back[i][j] === 0) {
        matchedPlayed[i - 1] = played[j - 1];
        i--;
        j--;
      } else if (back[i][j] === 1) {
        i--;
      } else {
        j--;
      }
    }

    // Compute per-note grades
    const beatSec = 60 / state.bpm;
    const grades = expected.map((exp, idx) => {
      const p = matchedPlayed[idx];
      if (!p) {
        return { expected: exp.name, status: 'miss', playedName: 'Missed', timingDeltaMs: null };
      }
      const samePitch = p.midi === exp.midi || Math.abs(p.midi - exp.midi) === 12;
      const deltaSec = p.timeSec - exp.expectedSec;
      const absDelta = Math.abs(deltaSec);

      if (!samePitch) {
        return { expected: exp.name, status: 'miss', playedName: p.name, timingDeltaMs: Math.round(deltaSec * 1000) };
      }
      if (absDelta <= beatSec * 0.48) {
        return { expected: exp.name, status: 'perfect', playedName: p.name, timingDeltaMs: Math.round(deltaSec * 1000) };
      }
      return { expected: exp.name, status: 'close', playedName: p.name, timingDeltaMs: Math.round(deltaSec * 1000) };
    });

    state.lastGrades = grades;

    // Aggregate metrics
    const rightPitchCount = grades.filter((g) => g.status === 'perfect' || g.status === 'close').length;
    const perfectTimingCount = grades.filter((g) => g.status === 'perfect').length;
    const closeTimingCount = grades.filter((g) => g.status === 'close').length;

    const pitchPct = Math.round((rightPitchCount / M) * 100);
    const timingPct = Math.round(((perfectTimingCount + closeTimingCount * 0.55) / M) * 100);
    const overallPct = Math.round(pitchPct * 0.65 + timingPct * 0.35);

    // Star rating (1 to 5 stars)
    const stars = overallPct >= 92 ? 5 : overallPct >= 78 ? 4 : overallPct >= 60 ? 3 : overallPct >= 35 ? 2 : 1;

    const messages = {
      5: ['Superstar Pianist!', 'Wow! Almost every note was spot-on and right on the beat!'],
      4: ['Awesome Job!', 'You played the song really well! Just a tiny polish on a couple notes.'],
      3: ['Great Effort!', 'You are getting the hang of it! Check the amber and red notes below and try again.'],
      2: ['Good Start!', 'Every great pianist practices step by step. Try slowing down the speed and playing again!'],
      1: ['Let’s Warm Up Together!', 'Try Step-by-Step Mode in Watch & Learn first, then come right back!'],
    };

    dom.gradeStars.innerHTML = '★'.repeat(stars) + '<span style="opacity:0.22">' + '★'.repeat(5 - stars) + '</span>';
    dom.gradeStars.style.color = '#e9a035';
    dom.gradeHeadline.textContent = messages[stars][0];
    dom.gradeEncouragement.textContent = messages[stars][1];

    dom.metricOverall.textContent = `${overallPct}%`;
    dom.metricPitch.textContent = `${pitchPct}%`;
    dom.metricTiming.textContent = `${timingPct}%`;

    // Show Play My Recording button if mic captured audio
    dom.btnPlaybackRecording.classList.toggle('hidden', !state.recordedAudioUrl);

    // Note-by-note chips
    dom.noteBreakdown.innerHTML = '';
    grades.forEach((g, idx) => {
      const chip = document.createElement('span');
      chip.className = `grade-chip ${g.status}`;
      const icon = g.status === 'perfect' ? '✓' : g.status === 'close' ? '◔' : '✕';
      const detail =
        g.status === 'perfect'
          ? `${g.expected}`
          : g.status === 'close'
          ? `${g.expected} (${g.timingDeltaMs > 0 ? 'late' : 'early'})`
          : `${g.expected} → ${g.playedName}`;
      chip.textContent = `${idx + 1}. ${icon} ${detail}`;
      dom.noteBreakdown.appendChild(chip);
    });

    // Re-render graded staff
    renderStaffSVG(dom.playStaffSvg, state.notes, {
      activeIdx: -1,
      grades,
      showNames: state.showNoteNames,
    });

    dom.gradeReport.classList.remove('hidden');
    if (stars >= 4) {
      audio.playCelebrationChime();
    }
  }

  /* ========================================================================
     7. Event Listeners & Initialization
     ======================================================================== */

  function bindEvents() {
    dom.stepBtns.forEach((btn) => {
      btn.addEventListener('click', () => switchStep(btn.dataset.step));
    });

    // Step 1
    dom.btnOpenCamera.addEventListener('click', openCamera);
    dom.btnCloseCamera.addEventListener('click', closeCamera);
    dom.btnSnapPhoto.addEventListener('click', snapCameraPhoto);
    dom.fileSheetUpload.addEventListener('change', (e) => {
      if (e.target.files && e.target.files[0]) {
        handleUploadedImage(e.target.files[0]);
      }
    });

    dom.sampleChips.forEach((chip) => {
      chip.addEventListener('click', () => loadAndScanSample(chip.dataset.song));
    });

    dom.btnAddNote.addEventListener('click', () => {
      state.notes.push({ name: 'C4', midi: 60, beats: 1 });
      audio.playNote(60, 0.45);
      updateSongHeader();
      renderDetectedNotesEditor();
    });

    dom.btnGoLearn.addEventListener('click', () => switchStep('learn'));

    // Step 2
    dom.btnPlayDemo.addEventListener('click', () => {
      if (state.isPlayingDemo) stopDemoPlayback();
      else startDemoPlayback();
    });
    dom.btnRestartDemo.addEventListener('click', restartDemo);
    dom.btnWaitMode.addEventListener('click', () => toggleWaitMode());

    dom.tempoSlider.addEventListener('input', (e) => {
      state.bpm = parseInt(e.target.value, 10);
      dom.tempoValue.textContent = `${state.bpm} BPM`;
      dom.tempoBadge.textContent =
        state.bpm <= 64 ? '(Turtle · Slow)' : state.bpm <= 96 ? '(Steady)' : '(Rabbit · Fast)';
    });

    dom.toggleNoteNames.addEventListener('change', (e) => {
      state.showNoteNames = e.target.checked;
      dom.pianoLearn.classList.toggle('hide-labels', !state.showNoteNames);
      dom.pianoPlay.classList.toggle('hide-labels', !state.showNoteNames);
      renderStaffSVG(dom.learnStaffSvg, state.notes, {
        activeIdx: state.waitMode ? state.waitTargetIdx : -1,
        showNames: state.showNoteNames,
      });
      renderStaffSVG(dom.playStaffSvg, state.notes, {
        activeIdx: -1,
        grades: state.lastGrades,
        showNames: state.showNoteNames,
      });
      drawWaterfall();
    });

    dom.toggleMetronome.addEventListener('change', (e) => {
      state.metronomeOn = e.target.checked;
    });

    dom.btnGoPlay.addEventListener('click', () => switchStep('play'));

    // Step 3
    dom.btnStartRecord.addEventListener('click', () => {
      if (state.isRecording || state.isCountingIn) {
        stopRecordingSession(true);
      } else {
        startRecordingSession();
      }
    });

    dom.btnTryAgain.addEventListener('click', () => {
      dom.gradeReport.classList.add('hidden');
      startRecordingSession();
    });

    dom.btnBackToLearn.addEventListener('click', () => switchStep('learn'));

    dom.btnPlaybackRecording.addEventListener('click', () => {
      if (!state.recordedAudioUrl) return;
      if (state.playbackAudioEl) {
        state.playbackAudioEl.pause();
      }
      state.playbackAudioEl = new Audio(state.recordedAudioUrl);
      state.playbackAudioEl.play();
    });

    // Computer Keyboard Support
    window.addEventListener('keydown', (e) => {
      if (e.repeat || e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
      const midi = KEYBOARD_MAP[e.key.toLowerCase()];
      if (midi !== undefined && (state.activeStep === 'learn' || state.activeStep === 'play')) {
        triggerUserPianoNote(midi, state.activeStep);
      }
    });
  }

  function init() {
    buildPianoKeyboard(dom.pianoLearn, 'learn');
    buildPianoKeyboard(dom.pianoPlay, 'play');
    bindEvents();
    loadAndScanSample('twinkle');
  }

  init();
})();
