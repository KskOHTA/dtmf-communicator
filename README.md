# DTMF 通信機

Dual-Tone Multi-Frequency (DTMF) communicator implemented in HTML/JavaScript.
Runs entirely in the browser using the Web Audio API — no server required.

## Features

- **Keypad (TX)**: Click or tap 0–9, *, #, A–D to play DTMF tones
- **Keyboard input**: Press the corresponding keys on your keyboard
- **Text → DTMF**: Type text and send it as a DTMF digit sequence
- **Microphone decoder (RX)**: Detect incoming DTMF tones via microphone using the Goertzel algorithm
- **Waveform visualizer**: Real-time audio waveform display
- **Adjustable timing**: Control tone duration and inter-digit gap

## DTMF Frequency Table

|         | 1209 Hz | 1336 Hz | 1477 Hz | 1633 Hz |
|---------|---------|---------|---------|---------|
| 697 Hz  | 1       | 2       | 3       | A       |
| 770 Hz  | 4       | 5       | 6       | B       |
| 852 Hz  | 7       | 8       | 9       | C       |
| 941 Hz  | *       | 0       | #       | D       |

## Usage

Open `index.html` in a modern browser (Chrome / Firefox / Edge).

> **Note**: Microphone access requires HTTPS or `localhost`.

### Sending

- Click keypad buttons to play individual tones
- Enter text in the input field and click **送信** to encode as DTMF

### Receiving

- Click **受信開始** and allow microphone access
- Detected DTMF digits appear in the RX display
- Text encoding (ASCII via `#`-separated decimal codes) is decoded automatically

## Text Encoding

Each ASCII character is encoded as its decimal code followed by `#`:

```
'H' (72)  → "72#"
'i' (105) → "105#"
"Hi"      → "72#105#"
```

## Technical Notes

- **Tone generation**: Web Audio API `OscillatorNode` (two simultaneous sine waves)
- **Tone detection**: [Goertzel algorithm](https://en.wikipedia.org/wiki/Goertzel_algorithm) on 2048-sample PCM frames
- **Debounce**: 4 consecutive detections required before reporting a digit
- **Sample rate**: depends on browser / OS (typically 44100 or 48000 Hz)

## File Structure

```
dtmf-communicator/
├── index.html   – UI markup
├── style.css    – Dark-theme stylesheet
├── dtmf.js      – DTMF engine (DTMFEngine class, text codec)
└── app.js       – Application controller
```

## Browser Support

Requires Web Audio API and `getUserMedia` (microphone decode).
All modern browsers are supported.
