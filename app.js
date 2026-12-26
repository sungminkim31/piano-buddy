/* ==========================================================================
   app.js — PianoBuddy Controller: Alfred 1A Library, My Book Song Builder,
            Grand Staff Renderer, Falling-Notes Visualizer, & Alignment Grader
   ========================================================================== */

(function () {
  'use strict';

  const { PianoAudioEngine, midiToName } = window.PianoAudio;
  const {
    SAMPLE_SONGS,
    noteNameToDiatonicFromC4,
    parseNoteString,
    drawSourceToScanCanvas,
    scanSheetCanvas,
  } = window.SheetOMR;

  const audio = new PianoAudioEngine();

  // Keyboard Range: C3 (48) to E5 (76) -> 17 white keys, 12 black keys
  // Covers Alfred Level 1A: LH C Position (C3-G3), Middle C (F3-G4), C Position (C4-G4), G Position (G3-D5)
  const KEY_MIN_MIDI = 48;
  const KEY_MAX_MIDI = 76;
  const WHITE_KEY_NOTES = [0, 2, 4, 5, 7, 9, 11];
  const CHROMATIC_RANGE = Array.from({ length: KEY_MAX_MIDI - KEY_MIN_MIDI + 1 }, (_, i) => KEY_MIN_MIDI + i);

  const STORAGE_KEY = 'pianobuddy_custom_songs_v1';

  // Computer keyboard mapping (C4-E5)
  const KEYBOARD_MAP = {
    a: 60, w: 61, s: 62, e: 63, d: 64, f: 65, t: 66,
    g: 67, y: 68, h: 69, u: 70, j: 71, k: 72, o: 73,
    l: 74, p: 75, ';': 76,
  };

  const state = {
    activeStep: 'scan',
    activeSourceTab: 'library',
    activeSongKey: 'jingle_bells',
    songTitle: 'Jingle Bells!',
    notes: [], // [{ name, midi, beats }]
    customSongs: [], // [{ id, title, notes }]
    builderBeats: 1,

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
    playedEvents: [],
    lastGrades: null,
    recordedAudioUrl: null,
    playbackAudioEl: null,
  };

  const dom = {
    stepBtns: document.querySelectorAll('.step-btn'),
    panels: {
      scan: document.getElementById('panel-scan'),
      learn: document.getElementById('panel-learn'),
      play: document.getElementById('panel-play'),
    },
    currentSongName: document.getElementById('current-song-name'),
    currentNoteCount: document.getElementById('current-note-count'),
    editorSongHeading: document.getElementById('editor-song-heading'),

    // Source tabs
    sourceTabs: document.querySelectorAll('.source-tab'),
    sourcePanels: {
      library: document.getElementById('src-panel-library'),
      builder: document.getElementById('src-panel-builder'),
      photo: document.getElementById('src-panel-photo'),
    },
    alfredGrid: document.getElementById('alfred-songs-grid'),
    customGrid: document.getElementById('custom-songs-grid'),
    bonusGrid: document.getElementById('bonus-songs-grid'),
    btnExportSongs: document.getElementById('btn-export-songs'),
    fileImportSongs: document.getElementById('file-import-songs'),

    // Builder
    builderTitle: document.getElementById('builder-song-title'),
    beatPills: document.querySelectorAll('.beat-pill'),
    pianoBuilder: document.getElementById('piano-keyboard-builder'),
    builderTextNotes: document.getElementById('builder-text-notes'),
    btnParseNotes: document.getElementById('btn-parse-notes'),
    btnSaveCustom: document.getElementById('btn-save-custom-song'),
    btnClearNotes: document.getElementById('btn-clear-notes'),
    builderFeedback: document.getElementById('builder-feedback'),

    // Photo Scan
    btnOpenCamera: document.getElementById('btn-open-camera'),
    btnCloseCamera: document.getElementById('btn-close-camera'),
    btnSnapPhoto: document.getElementById('btn-snap-photo'),
    cameraContainer: document.getElementById('camera-container'),
    cameraVideo: document.getElementById('camera-video'),
    fileSheetUpload: document.getElementById('file-sheet-upload'),
    scanCanvas: document.getElementById('scan-canvas'),
    scanStatusText: document.getElementById('scan-status-text'),

    // Notes editor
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
     1. Navigation, Storage & Song Selection
     ======================================================================== */

  function loadCustomSongsFromStorage() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      state.customSongs = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(state.customSongs)) state.customSongs = [];
    } catch (_) {
      state.customSongs = [];
    }
  }

  function saveCustomSongsToStorage() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state.customSongs));
    } catch (_) {
      // ignore storage quota errors
    }
  }

  function switchStep(stepName) {
    if (state.isPlayingDemo) stopDemoPlayback();
    if (state.isRecording || state.isCountingIn) stopRecordingSession(false);
    closeCamera();

    state.activeStep = stepName;
    dom.stepBtns.forEach((btn) => btn.classList.toggle('active', btn.dataset.step === stepName));
    Object.keys(dom.panels).forEach((key) => dom.panels[key].classList.toggle('active', key === stepName));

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

  function switchSourceTab(srcName) {
    state.activeSourceTab = srcName;
    dom.sourceTabs.forEach((t) => {
      const active = t.dataset.src === srcName;
      t.classList.toggle('active', active);
      t.setAttribute('aria-selected', String(active));
    });
    Object.keys(dom.sourcePanels).forEach((k) => {
      dom.sourcePanels[k].classList.toggle('active', k === srcName);
    });
    if (srcName !== 'photo') closeCamera();
  }

  function updateSongHeader() {
    dom.currentSongName.textContent = state.songTitle;
    dom.currentNoteCount.textContent = `${state.notes.length} notes`;
    dom.editorSongHeading.textContent = state.songTitle || 'Song Notes';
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

  function renderLibraryGrids() {
    dom.alfredGrid.innerHTML = '';
    dom.bonusGrid.innerHTML = '';
    dom.customGrid.innerHTML = '';

    Object.entries(SAMPLE_SONGS).forEach(([key, song]) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'sample-chip' + (state.activeSongKey === key ? ' active' : '');
      btn.innerHTML = `<strong>${song.title}</strong><span>${song.position} · ${song.notes.length} notes</span>`;
      btn.addEventListener('click', () => selectSong(key, song.title, song.notes));
      if (song.category === 'alfred') dom.alfredGrid.appendChild(btn);
      else dom.bonusGrid.appendChild(btn);
    });

    if (state.customSongs.length === 0) {
      dom.customGrid.innerHTML =
        '<p class="empty-custom-msg">No saved book songs yet. Click <strong>+ My Book Song Builder</strong> above to tap in any song from your physical Alfred 1A book!</p>';
    } else {
      state.customSongs.forEach((song) => {
        const wrap = document.createElement('div');
        wrap.className = 'sample-chip-wrap';

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'sample-chip' + (state.activeSongKey === song.id ? ' active' : '');
        btn.innerHTML = `<strong>${song.title}</strong><span>My Book · ${song.notes.length} notes</span>`;
        btn.addEventListener('click', () => {
          selectSong(song.id, song.title, song.notes);
          dom.builderTitle.value = song.title;
        });

        const del = document.createElement('button');
        del.type = 'button';
        del.className = 'custom-del-btn';
        del.textContent = '×';
        del.title = 'Delete saved song';
        del.addEventListener('click', (e) => {
          e.stopPropagation();
          state.customSongs = state.customSongs.filter((s) => s.id !== song.id);
          saveCustomSongsToStorage();
          renderLibraryGrids();
        });

        wrap.append(btn, del);
        dom.customGrid.appendChild(wrap);
      });
    }
  }

  function selectSong(key, title, notes) {
    state.activeSongKey = key;
    state.songTitle = title;
    state.notes = notes.map((n) => ({ ...n }));
    state.lastGrades = null;
    state.demoCurrentBeat = 0;
    state.demoTriggeredIdx = -1;
    state.waitTargetIdx = 0;
    dom.gradeReport.classList.add('hidden');
    updateSongHeader();
    renderLibraryGrids();
    renderDetectedNotesEditor();
  }

  /* ========================================================================
     2. Quick Book Song Builder & Photo Scanner
     ======================================================================== */

  function saveCurrentAsCustomSong() {
    const title = dom.builderTitle.value.trim() || state.songTitle || 'My Book Song';
    if (state.notes.length === 0) {
      dom.builderFeedback.textContent = 'Add at least 1 note first!';
      return;
    }

    const existingIdx = state.customSongs.findIndex((s) => s.title.toLowerCase() === title.toLowerCase());
    const id = existingIdx >= 0 ? state.customSongs[existingIdx].id : 'custom_' + Date.now();
    const record = { id, title, notes: state.notes.map((n) => ({ ...n })) };

    if (existingIdx >= 0) state.customSongs[existingIdx] = record;
    else state.customSongs.unshift(record);

    saveCustomSongsToStorage();
    state.activeSongKey = id;
    state.songTitle = title;
    updateSongHeader();
    renderLibraryGrids();
    dom.builderFeedback.textContent = `Saved "${title}" (${state.notes.length} notes)!`;
    setTimeout(() => {
      if (dom.builderFeedback.textContent.startsWith('Saved')) dom.builderFeedback.textContent = '';
    }, 3200);
  }

  function exportCustomSongs() {
    const blob = new Blob([JSON.stringify(state.customSongs, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'pianobuddy-my-book-songs.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function importCustomSongs(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const parsed = JSON.parse(e.target.result);
        if (!Array.isArray(parsed)) return;
        let added = 0;
        parsed.forEach((s) => {
          if (s && s.title && Array.isArray(s.notes) && s.notes.length > 0) {
            const id = s.id || 'custom_' + Date.now() + '_' + added;
            if (!state.customSongs.some((ex) => ex.id === id)) {
              state.customSongs.push({ id, title: String(s.title), notes: s.notes });
              added++;
            }
          }
        });
        saveCustomSongsToStorage();
        renderLibraryGrids();
        if (added > 0) {
          const first = state.customSongs[state.customSongs.length - 1];
          selectSong(first.id, first.title, first.notes);
        }
      } catch (_) {
        // invalid json
      }
    };
    reader.readAsText(file);
  }

  function handleUploadedImage(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        drawSourceToScanCanvas(dom.scanCanvas, img);
        const result = scanSheetCanvas(dom.scanCanvas);
        state.activeSongKey = '';
        state.songTitle = file.name.replace(/\.[^.]+$/, '') || 'My Scanned Music';

        if (result.notes.length > 0) {
          state.notes = result.notes.map((n) => ({ name: n.name, midi: n.midi, beats: n.beats }));
          dom.scanStatusText.textContent = `Detected ${result.notes.length} notes! Tap any note on the right to hear or adjust it.`;
        } else {
          dom.scanStatusText.textContent = 'Could not spot clear dark noteheads on 5 staff lines. Try "My Book Song Builder" to tap them in fast!';
        }
        state.lastGrades = null;
        dom.gradeReport.classList.add('hidden');
        updateSongHeader();
        renderLibraryGrids();
        renderDetectedNotesEditor();
      };
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  }

  async function openCamera() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      dom.scanStatusText.textContent = 'Camera is not available here. Use "Upload Photo" or "My Book Song Builder"!';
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
    } catch (_) {
      dom.scanStatusText.textContent = 'Camera permission denied. You can upload a photo or tap notes in the Builder!';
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
    state.activeSongKey = '';
    state.songTitle = 'Camera Sheet Photo';
    if (result.notes.length > 0) {
      state.notes = result.notes.map((n) => ({ name: n.name, midi: n.midi, beats: n.beats }));
      dom.scanStatusText.textContent = `Photo scanned! Found ${result.notes.length} notes. Check or tweak them on the right.`;
    } else {
      dom.scanStatusText.textContent = 'No clear notes detected. Try "My Book Song Builder" for 100% accuracy!';
    }
    state.lastGrades = null;
    dom.gradeReport.classList.add('hidden');
    updateSongHeader();
    renderLibraryGrids();
    renderDetectedNotesEditor();
  }

  function renderDetectedNotesEditor() {
    dom.detectedNotesList.innerHTML = '';
    if (state.notes.length === 0) {
      dom.detectedNotesList.innerHTML = '<p class="card-sub">No notes yet — pick a song on the left or tap keys in the Builder!</p>';
      return;
    }

    const durLabel = (b) => (b >= 4 ? 'Whole' : b >= 3 ? '3 Beats' : b >= 2 ? 'Half' : b <= 0.5 ? '8th' : '1 Beat');
    const nextDur = (b) => (b === 1 ? 2 : b === 2 ? 3 : b === 3 ? 4 : b === 4 ? 0.5 : 1);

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
      downBtn.title = 'Lower pitch one half-step';
      downBtn.addEventListener('click', () => nudgeNote(idx, -1));

      const upBtn = document.createElement('button');
      upBtn.type = 'button';
      upBtn.className = 'note-mini-btn';
      upBtn.textContent = '↑';
      upBtn.title = 'Raise pitch one half-step';
      upBtn.addEventListener('click', () => nudgeNote(idx, 1));

      const durBtn = document.createElement('button');
      durBtn.type = 'button';
      durBtn.className = 'note-dur-btn';
      durBtn.textContent = durLabel(note.beats || 1);
      durBtn.title = 'Cycle note length';
      durBtn.addEventListener('click', () => {
        note.beats = nextDur(note.beats || 1);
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
    const nextMidi = Math.max(KEY_MIN_MIDI, Math.min(KEY_MAX_MIDI, note.midi + dir));
    note.midi = nextMidi;
    note.name = midiToName(nextMidi);
    audio.playNote(note.midi, 0.45);
    renderDetectedNotesEditor();
  }

  /* ========================================================================
     3. Interactive Piano Keyboard Builder (C3 to E5 with Middle C Dot)
     ======================================================================== */

  function buildPianoKeyboard(container, mode) {
    container.innerHTML = '';
    const whiteMidis = [];
    for (let m = KEY_MIN_MIDI; m <= KEY_MAX_MIDI; m++) {
      if (WHITE_KEY_NOTES.includes(m % 12)) whiteMidis.push(m);
    }

    const totalWhite = whiteMidis.length; // 17 white keys
    const blackWidthPct = (100 / totalWhite) * 0.66;

    whiteMidis.forEach((midi) => {
      const key = document.createElement('button');
      key.type = 'button';
      key.className = 'piano-key-white';
      key.dataset.midi = String(midi);
      key.setAttribute('aria-label', midiToName(midi));

      if (midi === 60) {
        const dot = document.createElement('span');
        dot.className = 'middle-c-dot';
        dot.title = 'Middle C (C4)';
        key.appendChild(dot);
      }

      const lbl = document.createElement('span');
      lbl.className = 'key-label';
      lbl.textContent = midiToName(midi);
      key.appendChild(lbl);

      key.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        if (mode === 'builder') {
          audio.playNote(midi, 0.45);
          flashPianoKey(container, midi, 'active', 180);
          state.notes.push({ name: midiToName(midi), midi, beats: state.builderBeats });
          updateSongHeader();
          renderDetectedNotesEditor();
          dom.detectedNotesList.scrollTop = dom.detectedNotesList.scrollHeight;
        } else {
          triggerUserPianoNote(midi, mode);
        }
      });
      container.appendChild(key);
    });

    whiteMidis.forEach((midi, wIdx) => {
      const nextMidi = midi + 1;
      if (nextMidi <= KEY_MAX_MIDI && !WHITE_KEY_NOTES.includes(nextMidi % 12)) {
        const key = document.createElement('button');
        key.type = 'button';
        key.className = 'piano-key-black';
        key.dataset.midi = String(nextMidi);
        key.setAttribute('aria-label', midiToName(nextMidi));

        key.style.width = `${blackWidthPct.toFixed(2)}%`;
        const leftPercent = ((wIdx + 1) / totalWhite) * 100 - blackWidthPct / 2;
        key.style.left = `${leftPercent.toFixed(2)}%`;

        const lbl = document.createElement('span');
        lbl.className = 'key-label';
        lbl.textContent = midiToName(nextMidi).replace(/\d/, '');
        key.appendChild(lbl);

        key.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          if (mode === 'builder') {
            audio.playNote(nextMidi, 0.45);
            flashPianoKey(container, nextMidi, 'active', 180);
            state.notes.push({ name: midiToName(nextMidi), midi: nextMidi, beats: state.builderBeats });
            updateSongHeader();
            renderDetectedNotesEditor();
            dom.detectedNotesList.scrollTop = dom.detectedNotesList.scrollHeight;
          } else {
            triggerUserPianoNote(nextMidi, mode);
          }
        });
        container.appendChild(key);
      }
    });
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

  function triggerUserPianoNote(midi) {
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
     4. Crisp SVG Musical Staff Renderer (Auto Grand Staff for Bass + Treble!)
     ======================================================================== */

  function renderStaffSVG(svgEl, notes, options = {}) {
    const { activeIdx = -1, grades = null, showNames = true } = options;
    const ns = 'http://www.w3.org/2000/svg';
    const noteCount = Math.max(notes.length, 1);
    const hasBass = notes.some((n) => n.midi < 60);

    const width = Math.max(820, 120 + noteCount * 52);
    const lineSpacing = 14;
    const trebleTop = 34;
    const trebleBottom = trebleTop + 4 * lineSpacing; // E4 = 90
    const bassTop = trebleBottom + 44; // A3 = 134
    const bassBottom = bassTop + 4 * lineSpacing; // G2 = 190
    const height = hasBass ? bassBottom + 42 : trebleBottom + 56;

    svgEl.setAttribute('viewBox', `0 0 ${width} ${height}`);
    svgEl.innerHTML = '';

    function drawStaffLines(topY) {
      for (let i = 0; i < 5; i++) {
        const y = topY + i * lineSpacing;
        const line = document.createElementNS(ns, 'line');
        line.setAttribute('x1', '22');
        line.setAttribute('x2', String(width - 20));
        line.setAttribute('y1', String(y));
        line.setAttribute('y2', String(y));
        line.setAttribute('stroke', '#b5a898');
        line.setAttribute('stroke-width', '1.5');
        svgEl.appendChild(line);
      }
    }

    drawStaffLines(trebleTop);
    if (hasBass) {
      drawStaffLines(bassTop);
      // Left grand-staff connector bar
      const brace = document.createElementNS(ns, 'line');
      brace.setAttribute('x1', '22');
      brace.setAttribute('x2', '22');
      brace.setAttribute('y1', String(trebleTop));
      brace.setAttribute('y2', String(bassBottom));
      brace.setAttribute('stroke', '#2d2620');
      brace.setAttribute('stroke-width', '3');
      svgEl.appendChild(brace);
    }

    // Treble Clef
    const trebleClef = document.createElementNS(ns, 'text');
    trebleClef.setAttribute('x', '28');
    trebleClef.setAttribute('y', String(trebleBottom + 1));
    trebleClef.setAttribute('font-size', '58');
    trebleClef.setAttribute('font-family', 'Georgia, serif');
    trebleClef.setAttribute('fill', '#2d2620');
    trebleClef.textContent = '𝄞';
    svgEl.appendChild(trebleClef);

    // Bass Clef
    if (hasBass) {
      const bassClef = document.createElementNS(ns, 'text');
      bassClef.setAttribute('x', '29');
      bassClef.setAttribute('y', String(bassTop + 42));
      bassClef.setAttribute('font-size', '44');
      bassClef.setAttribute('font-family', 'Georgia, serif');
      bassClef.setAttribute('fill', '#2d2620');
      bassClef.textContent = '𝄢';
      svgEl.appendChild(bassClef);
    }

    const startX = 92;
    const usableW = width - startX - 36;
    const spacingX = noteCount > 1 ? usableW / (noteCount - 1) : 0;

    let beatAccum = 0;
    notes.forEach((note, idx) => {
      const x = noteCount === 1 ? startX + usableW / 2 : startX + idx * spacingX;
      const { stepFromC4, accidental } = noteNameToDiatonicFromC4(note.name);
      const isBassNote = hasBass && note.midi < 60;

      // Vertical position:
      // Treble: E4 is stepFromC4 = 2 at trebleBottom -> y = trebleBottom - (stepFromC4 - 2) * (lineSpacing / 2)
      // Bass: A3 is stepFromC4 = -2 at bassTop -> y = bassTop - (stepFromC4 - (-2)) * (lineSpacing / 2)
      const y = isBassNote
        ? bassTop - (stepFromC4 + 2) * (lineSpacing / 2)
        : trebleBottom - (stepFromC4 - 2) * (lineSpacing / 2);

      // Measure barline every 4 beats
      if (idx > 0 && beatAccum > 0 && Math.abs(beatAccum % 4) < 0.01) {
        const barX = x - spacingX / 2;
        const bar = document.createElementNS(ns, 'line');
        bar.setAttribute('x1', String(barX));
        bar.setAttribute('x2', String(barX));
        bar.setAttribute('y1', String(trebleTop));
        bar.setAttribute('y2', String(hasBass ? bassBottom : trebleBottom));
        bar.setAttribute('stroke', '#cfc3b4');
        bar.setAttribute('stroke-width', '1.4');
        svgEl.appendChild(bar);
      }
      beatAccum += note.beats || 1;

      // Active highlight halo
      if (idx === activeIdx) {
        const halo = document.createElementNS(ns, 'rect');
        halo.setAttribute('x', String(x - 16));
        halo.setAttribute('y', String(trebleTop - 14));
        halo.setAttribute('width', '32');
        halo.setAttribute('height', String((hasBass ? bassBottom : trebleBottom) - trebleTop + 34));
        halo.setAttribute('rx', '10');
        halo.setAttribute('fill', 'rgba(61, 90, 128, 0.14)');
        svgEl.appendChild(halo);
      }

      let color = '#2d2620';
      if (grades && grades[idx]) {
        if (grades[idx].status === 'perfect') color = '#2a9d8f';
        else if (grades[idx].status === 'close') color = '#e9a035';
        else color = '#d9534f';
      } else if (idx === activeIdx) {
        color = '#e86f3c';
      }

      // Middle C ledger line on treble staff
      if (!isBassNote && stepFromC4 <= 0) {
        const led = document.createElementNS(ns, 'line');
        led.setAttribute('x1', String(x - 12));
        led.setAttribute('x2', String(x + 12));
        led.setAttribute('y1', String(trebleBottom + lineSpacing));
        led.setAttribute('y2', String(trebleBottom + lineSpacing));
        led.setAttribute('stroke', color);
        led.setAttribute('stroke-width', '1.8');
        svgEl.appendChild(led);
      }

      // Accidental (#) if sharp
      if (accidental === '#') {
        const sh = document.createElementNS(ns, 'text');
        sh.setAttribute('x', String(x - 17));
        sh.setAttribute('y', String(y + 5));
        sh.setAttribute('font-size', '15');
        sh.setAttribute('font-weight', '800');
        sh.setAttribute('fill', color);
        sh.textContent = '♯';
        svgEl.appendChild(sh);
      }

      // Notehead
      const beats = note.beats || 1;
      const head = document.createElementNS(ns, 'ellipse');
      head.setAttribute('cx', String(x));
      head.setAttribute('cy', String(y));
      head.setAttribute('rx', '7');
      head.setAttribute('ry', '5.2');
      head.setAttribute('transform', `rotate(-16 ${x} ${y})`);
      if (beats >= 2) {
        head.setAttribute('fill', '#fffdf9');
        head.setAttribute('stroke', color);
        head.setAttribute('stroke-width', '2.4');
      } else {
        head.setAttribute('fill', color);
      }
      svgEl.appendChild(head);

      // Dotted half dot (3 beats)
      if (beats === 3 || beats === 1.5) {
        const dot = document.createElementNS(ns, 'circle');
        dot.setAttribute('cx', String(x + 12));
        dot.setAttribute('cy', String(y));
        dot.setAttribute('r', '2.3');
        dot.setAttribute('fill', color);
        svgEl.appendChild(dot);
      }

      // Stem (no stem for whole notes >= 4 beats)
      if (beats < 4) {
        const stem = document.createElementNS(ns, 'line');
        const stemUp = isBassNote ? stepFromC4 < -6 : stepFromC4 < 6;
        if (stemUp) {
          stem.setAttribute('x1', String(x + 6.2));
          stem.setAttribute('x2', String(x + 6.2));
          stem.setAttribute('y1', String(y));
          stem.setAttribute('y2', String(y - 32));
        } else {
          stem.setAttribute('x1', String(x - 6.2));
          stem.setAttribute('x2', String(x - 6.2));
          stem.setAttribute('y1', String(y));
          stem.setAttribute('y2', String(y + 32));
        }
        stem.setAttribute('stroke', color);
        stem.setAttribute('stroke-width', '1.8');
        svgEl.appendChild(stem);
      }

      // Note Name Label underneath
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
      return { x: wIdx * whiteW + 2, w: whiteW - 4, isBlack: false };
    }
    const prevWhiteIdx = whiteMidis.indexOf(midi - 1);
    const bw = whiteW * 0.64;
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

    const whiteMidis = [];
    for (let m = KEY_MIN_MIDI; m <= KEY_MAX_MIDI; m++) {
      if (WHITE_KEY_NOTES.includes(m % 12)) whiteMidis.push(m);
    }
    const whiteW = w / whiteMidis.length;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.07)';
    ctx.lineWidth = 1;
    whiteMidis.forEach((m, i) => {
      if (m % 12 === 0 && i > 0) {
        ctx.beginPath();
        ctx.moveTo(i * whiteW, 0);
        ctx.lineTo(i * whiteW, h);
        ctx.stroke();
      }
    });

    ctx.strokeStyle = 'rgba(232, 111, 60, 0.45)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, h - 6);
    ctx.lineTo(w, h - 6);
    ctx.stroke();

    const timeline = computeSongTimeline(state.notes);
    const pixelsPerBeat = 54;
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

      // Left-hand (< C4) in warm blue, Right-hand (>= C4) in teal, active in orange
      ctx.fillStyle = isActive
        ? '#e86f3c'
        : n.midi < 60
        ? '#4c77ad'
        : rect.isBlack
        ? '#8b6ec4'
        : '#2a9d8f';

      roundRect(ctx, rect.x, topY, rect.w, noteH, 7);
      ctx.fill();

      if (state.showNoteNames && noteH >= 22) {
        ctx.fillStyle = '#fffdf9';
        ctx.font = 'bold 11px Fredoka, Nunito, sans-serif';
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

  async function startDemoPlayback() {
    if (state.notes.length === 0) return;
    if (state.waitMode) toggleWaitMode(false);
    await audio.unlock();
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

      const beatInt = Math.floor(state.demoCurrentBeat);
      if (state.metronomeOn && beatInt > state.demoLastBeatInt && state.demoCurrentBeat < totalBeats) {
        state.demoLastBeatInt = beatInt;
        audio.playMetronomeClick(beatInt % 4 === 0);
      }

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
    await audio.unlock();

    state.lastGrades = null;
    state.playedEvents = [];
    dom.gradeReport.classList.add('hidden');
    dom.btnStartRecord.classList.add('recording');
    dom.labelRecordBtn.textContent = 'Stop & Grade Now';

    const recInst = document.getElementById('record-instructions');
    const levelFill = document.getElementById('mic-level-fill');
    const micRes = await audio.startMicRecording((pitchInfo) => {
      if (!pitchInfo) {
        dom.heardNoteReadout.textContent = '—';
        if (levelFill) levelFill.style.width = '0%';
        return;
      }
      if (levelFill) {
        const pct = Math.min(100, Math.round((pitchInfo.rms || 0) * 900));
        levelFill.style.width = `${pct}%`;
      }
      if (!pitchInfo.name) {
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
      if (recInst) {
        recInst.innerHTML = `<strong>Microphone is listening!</strong> (${micRes.debug || 'live'}) Play on your real piano after the count-in.`;
      }
    } else {
      dom.micDot.classList.remove('listening');
      dom.heardNoteReadout.textContent = 'Keys Mode';
      if (recInst) recInst.textContent = micRes.reason || 'Microphone unavailable — tap the on-screen piano keys to practice and get graded!';
    }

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
    const totalDurationSec = (totalBeats * 60) / state.bpm + 1.4;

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

    if (shouldGrade) gradePerformance();
  }

  function gradePerformance() {
    const timeline = computeSongTimeline(state.notes);
    const expected = timeline.map((n) => ({
      ...n,
      expectedSec: (n.startBeat * 60) / state.bpm,
    }));
    const played = state.playedEvents;

    const M = expected.length;
    const N = played.length;

    const dp = Array.from({ length: M + 1 }, () => new Float32Array(N + 1));
    const back = Array.from({ length: M + 1 }, () => new Int8Array(N + 1));
    const GAP_EXP = -1.2;
    const GAP_PLAY = -0.6;

    for (let i = 1; i <= M; i++) { dp[i][0] = i * GAP_EXP; back[i][0] = 1; }
    for (let j = 1; j <= N; j++) { dp[0][j] = j * GAP_PLAY; back[0][j] = 2; }

    for (let i = 1; i <= M; i++) {
      for (let j = 1; j <= N; j++) {
        const pitchDiff = Math.abs(expected[i - 1].midi - played[j - 1].midi);
        const timeDiff = Math.abs(expected[i - 1].expectedSec - played[j - 1].timeSec);
        const sameNote = pitchDiff === 0;
        const octaveMatch = pitchDiff === 12;

        let matchScore = -1.6;
        if (sameNote) matchScore = 3.0 - Math.min(1.5, timeDiff * 0.65);
        else if (octaveMatch) matchScore = 1.8 - Math.min(1.0, timeDiff * 0.65);

        const diag = dp[i - 1][j - 1] + matchScore;
        const up = dp[i - 1][j] + GAP_EXP;
        const left = dp[i][j - 1] + GAP_PLAY;

        if (diag >= up && diag >= left) { dp[i][j] = diag; back[i][j] = 0; }
        else if (up >= left) { dp[i][j] = up; back[i][j] = 1; }
        else { dp[i][j] = left; back[i][j] = 2; }
      }
    }

    const matchedPlayed = new Array(M).fill(null);
    let i = M;
    let j = N;
    while (i > 0 && j > 0) {
      if (back[i][j] === 0) { matchedPlayed[i - 1] = played[j - 1]; i--; j--; }
      else if (back[i][j] === 1) i--;
      else j--;
    }

    const beatSec = 60 / state.bpm;
    const grades = expected.map((exp, idx) => {
      const p = matchedPlayed[idx];
      if (!p) return { expected: exp.name, status: 'miss', playedName: 'Missed', timingDeltaMs: null };
      const samePitch = p.midi === exp.midi || Math.abs(p.midi - exp.midi) === 12;
      const deltaSec = p.timeSec - exp.expectedSec;
      if (!samePitch) return { expected: exp.name, status: 'miss', playedName: p.name, timingDeltaMs: Math.round(deltaSec * 1000) };
      if (Math.abs(deltaSec) <= beatSec * 0.48) return { expected: exp.name, status: 'perfect', playedName: p.name, timingDeltaMs: Math.round(deltaSec * 1000) };
      return { expected: exp.name, status: 'close', playedName: p.name, timingDeltaMs: Math.round(deltaSec * 1000) };
    });

    state.lastGrades = grades;

    const rightPitchCount = grades.filter((g) => g.status === 'perfect' || g.status === 'close').length;
    const perfectTimingCount = grades.filter((g) => g.status === 'perfect').length;
    const closeTimingCount = grades.filter((g) => g.status === 'close').length;

    const pitchPct = Math.round((rightPitchCount / M) * 100);
    const timingPct = Math.round(((perfectTimingCount + closeTimingCount * 0.55) / M) * 100);
    const overallPct = Math.round(pitchPct * 0.65 + timingPct * 0.35);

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

    dom.btnPlaybackRecording.classList.toggle('hidden', !state.recordedAudioUrl);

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

    renderStaffSVG(dom.playStaffSvg, state.notes, {
      activeIdx: -1,
      grades,
      showNames: state.showNoteNames,
    });

    dom.gradeReport.classList.remove('hidden');
    if (stars >= 4) audio.playCelebrationChime();
  }

  /* ========================================================================
     7. Event Listeners & Initialization
     ======================================================================== */

  function bindEvents() {
    dom.stepBtns.forEach((btn) => btn.addEventListener('click', () => switchStep(btn.dataset.step)));
    dom.sourceTabs.forEach((t) => t.addEventListener('click', () => switchSourceTab(t.dataset.src)));

    // Builder
    dom.beatPills.forEach((pill) => {
      pill.addEventListener('click', () => {
        state.builderBeats = parseFloat(pill.dataset.beats);
        dom.beatPills.forEach((p) => p.classList.toggle('active', p === pill));
      });
    });

    dom.btnParseNotes.addEventListener('click', () => {
      const parsed = parseNoteString(dom.builderTextNotes.value);
      if (parsed.length === 0) {
        dom.builderFeedback.textContent = 'Use note names like C4 D4 E4 G4(2)';
        return;
      }
      state.notes.push(...parsed);
      dom.builderTextNotes.value = '';
      updateSongHeader();
      renderDetectedNotesEditor();
      dom.builderFeedback.textContent = `Added ${parsed.length} notes!`;
    });

    dom.btnSaveCustom.addEventListener('click', saveCurrentAsCustomSong);

    dom.builderTitle.addEventListener('input', () => {
      const val = dom.builderTitle.value.trim();
      if (val) {
        state.songTitle = val;
        updateSongHeader();
      }
    });

    dom.btnClearNotes.addEventListener('click', () => {
      state.notes = [];
      state.activeSongKey = '';
      state.songTitle = dom.builderTitle.value.trim() || 'New Book Song';
      updateSongHeader();
      renderLibraryGrids();
      renderDetectedNotesEditor();
    });

    dom.btnExportSongs.addEventListener('click', exportCustomSongs);
    dom.fileImportSongs.addEventListener('change', (e) => {
      if (e.target.files && e.target.files[0]) importCustomSongs(e.target.files[0]);
      e.target.value = '';
    });

    // Photo Scan
    dom.btnOpenCamera.addEventListener('click', openCamera);
    dom.btnCloseCamera.addEventListener('click', closeCamera);
    dom.btnSnapPhoto.addEventListener('click', snapCameraPhoto);
    dom.fileSheetUpload.addEventListener('change', (e) => {
      if (e.target.files && e.target.files[0]) handleUploadedImage(e.target.files[0]);
    });

    dom.btnAddNote.addEventListener('click', () => {
      state.notes.push({ name: 'C4', midi: 60, beats: state.builderBeats || 1 });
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

    dom.toggleMetronome.addEventListener('change', (e) => { state.metronomeOn = e.target.checked; });
    dom.btnGoPlay.addEventListener('click', () => switchStep('play'));

    // Step 3
    dom.btnStartRecord.addEventListener('click', () => {
      if (state.isRecording || state.isCountingIn) stopRecordingSession(true);
      else startRecordingSession();
    });

    dom.btnTryAgain.addEventListener('click', () => {
      dom.gradeReport.classList.add('hidden');
      startRecordingSession();
    });

    dom.btnBackToLearn.addEventListener('click', () => switchStep('learn'));

    dom.btnPlaybackRecording.addEventListener('click', () => {
      if (!state.recordedAudioUrl) return;
      if (state.playbackAudioEl) state.playbackAudioEl.pause();
      state.playbackAudioEl = new Audio(state.recordedAudioUrl);
      state.playbackAudioEl.play();
    });

    const unlockOnce = () => {
      audio.unlock();
      window.removeEventListener('pointerdown', unlockOnce, true);
      window.removeEventListener('touchstart', unlockOnce, true);
      window.removeEventListener('click', unlockOnce, true);
    };
    window.addEventListener('pointerdown', unlockOnce, true);
    window.addEventListener('touchstart', unlockOnce, true);
    window.addEventListener('click', unlockOnce, true);

    window.addEventListener('keydown', (e) => {
      if (e.repeat || e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
      const midi = KEYBOARD_MAP[e.key.toLowerCase()];
      if (midi !== undefined && (state.activeStep === 'learn' || state.activeStep === 'play')) {
        triggerUserPianoNote(midi);
      }
    });
  }

  function init() {
    loadCustomSongsFromStorage();
    buildPianoKeyboard(dom.pianoBuilder, 'builder');
    buildPianoKeyboard(dom.pianoLearn, 'learn');
    buildPianoKeyboard(dom.pianoPlay, 'play');
    bindEvents();
    const initial = SAMPLE_SONGS.jingle_bells;
    selectSong('jingle_bells', initial.title, initial.notes);
  }

  init();
})();
