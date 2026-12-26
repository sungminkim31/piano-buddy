# PianoBuddy 🎹

A warm, kid-friendly interactive piano practice web app built for an 8-year-old learner.

## Features

1. **Scan Musical Notes**
   - Snap a photo of sheet music with your device camera or upload an image.
   - Runs a client-side Optical Music Recognition (OMR) scanner to detect the 5-line treble staff and noteheads, with a visual overlay and tap-to-edit note pills.
   - Includes 4 built-in starter songs (*Twinkle Twinkle Little Star*, *Mary Had a Little Lamb*, *Ode to Joy*, and *C Major Warmup*) rendered as scannable sheet cards.

2. **Watch & Learn Visualizer**
   - Crisp SVG musical staff with live playhead highlighting and toggleable note names.
   - Smooth falling-notes piano roll synced 1:1 with a tactile 2-octave piano keyboard (`C4`–`C6`) and a warm Web Audio API piano synthesizer.
   - Adjustable practice tempo (48–132 BPM), optional beat click, and **Step-by-Step Mode** that waits for the child to play each note before moving on.

3. **Record & Grade Accuracy**
   - Listens to real acoustic or digital piano playing via the microphone using a real-time **YIN pitch detection** algorithm (and also supports playing via the on-screen or computer keyboard).
   - 4-beat visual and audible count-in.
   - Uses sequence alignment to grade **Overall Score**, **Right Notes (Pitch Accuracy)**, and **Rhythm / Timing**, awarding 1–5 golden stars, a color-coded note-by-note staff review, and playback of the recorded audio.

## Running Locally

No build step required — pure HTML, CSS, and JavaScript. Serve the folder with any static server:

```bash
python3 -m http.server 8000
```

Then open `http://localhost:8000` in your browser.
