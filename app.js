/**
 * DTMF 通信機 – Application controller
 */

(function () {
  'use strict';

  // ------------------------------------------------------------------ state
  const engine = new DTMFEngine();

  let rxDigits   = [];    // accumulated received digits
  let txLogDigits = [];   // digits sent in last TX session
  let isSending  = false;
  let sendAbort  = null;  // AbortController for ongoing sends

  // ------------------------------------------------------------------ DOM refs
  const $ = id => document.getElementById(id);

  const visualizerCanvas = $('visualizer');
  const rxDigitsEl       = $('rx-digits');
  const rxTextEl         = $('rx-text');
  const rxDot            = $('rx-dot');
  const listenBtn        = $('listen-btn');
  const listenLabel      = $('listen-label');
  const rxClearBtn       = $('rx-clear-btn');

  const txInput          = $('tx-input');
  const txSendBtn        = $('tx-send-btn');
  const txDot            = $('tx-dot');
  const txLogEl          = $('tx-log');
  const toneDurSlider    = $('tone-dur');
  const gapDurSlider     = $('gap-dur');
  const toneDurLabel     = $('tone-dur-label');
  const gapDurLabel      = $('gap-dur-label');

  const keyButtons = document.querySelectorAll('.key');

  // ---------------------------------------------------------------- visualizer
  const vCtx  = visualizerCanvas.getContext('2d');
  let vizBuf  = null;

  function resizeCanvas() {
    visualizerCanvas.width  = visualizerCanvas.clientWidth  * devicePixelRatio;
    visualizerCanvas.height = visualizerCanvas.clientHeight * devicePixelRatio;
  }
  resizeCanvas();
  window.addEventListener('resize', resizeCanvas);

  function drawViz(buf) {
    vizBuf = buf;
    const w = visualizerCanvas.width;
    const h = visualizerCanvas.height;
    const mid = h / 2;

    vCtx.clearRect(0, 0, w, h);
    vCtx.fillStyle = '#0d1117';
    vCtx.fillRect(0, 0, w, h);

    vCtx.beginPath();
    vCtx.strokeStyle = '#3fb950';
    vCtx.lineWidth = 1.5;

    const step = w / buf.length;
    for (let i = 0; i < buf.length; i++) {
      const x = i * step;
      const y = mid + buf[i] * mid * 0.9;
      i === 0 ? vCtx.moveTo(x, y) : vCtx.lineTo(x, y);
    }
    vCtx.stroke();

    // center line
    vCtx.beginPath();
    vCtx.strokeStyle = '#30363d';
    vCtx.lineWidth = 0.5;
    vCtx.moveTo(0, mid);
    vCtx.lineTo(w, mid);
    vCtx.stroke();
  }

  // draw empty visualizer on load
  drawViz(new Float32Array(512));

  // ------------------------------------------------------------------ RX
  function updateRxDisplay() {
    // digits
    if (rxDigits.length === 0) {
      rxDigitsEl.innerHTML = '<span class="placeholder">受信したコードがここに表示されます</span>';
    } else {
      rxDigitsEl.textContent = rxDigits.join('');
    }

    // text decode
    try {
      const txt = digitsToText(rxDigits);
      if (txt.length > 0) {
        rxTextEl.textContent = txt;
      } else {
        rxTextEl.innerHTML = '<span class="placeholder">テキストデコード結果がここに表示されます</span>';
      }
    } catch (_) {
      rxTextEl.innerHTML = '<span class="placeholder">テキストデコード結果がここに表示されます</span>';
    }
  }

  async function toggleListening() {
    if (engine.isListening) {
      engine.stopListening();
      listenBtn.classList.remove('active');
      listenLabel.textContent = '受信開始';
      rxDot.classList.remove('active');
      drawViz(new Float32Array(512));
    } else {
      try {
        engine.onDigitStart = digit => {
          rxDigits.push(digit);
          updateRxDisplay();
          flashKey(digit);
        };
        engine.onVizData = buf => drawViz(buf);

        await engine.startListening();

        listenBtn.classList.add('active');
        listenLabel.textContent = '受信停止';
        rxDot.classList.add('active');
      } catch (err) {
        alert('マイクのアクセスが拒否されました:\n' + err.message);
      }
    }
  }

  listenBtn.addEventListener('click', toggleListening);

  rxClearBtn.addEventListener('click', () => {
    rxDigits = [];
    updateRxDisplay();
  });

  // ------------------------------------------------------------------ TX keypad
  function playAndLog(digit) {
    if (isSending) return;
    engine.playTone(digit, Number(toneDurSlider.value));
    txLogDigits.push(digit);
    updateTxLog();
    flashKey(digit);
  }

  keyButtons.forEach(btn => {
    const digit = btn.dataset.digit;

    // mouse
    btn.addEventListener('mousedown', e => { e.preventDefault(); playAndLog(digit); });

    // touch (prevent double-fire on mobile)
    btn.addEventListener('touchstart', e => {
      e.preventDefault();
      playAndLog(digit);
    }, { passive: false });
  });

  // keyboard mapping
  const KEYBOARD_MAP = {
    '0':'0','1':'1','2':'2','3':'3','4':'4','5':'5','6':'6','7':'7','8':'8','9':'9',
    '*':'*','#':'#',
    'a':'A','b':'B','c':'C','d':'D',
  };

  document.addEventListener('keydown', e => {
    if (e.target === txInput) return; // don't intercept while typing
    const digit = KEYBOARD_MAP[e.key.toLowerCase()];
    if (digit) {
      playAndLog(digit);
      btn_press_anim(digit);
    }
  });

  function btn_press_anim(digit) {
    const btn = document.querySelector(`.key[data-digit="${digit}"]`);
    if (!btn) return;
    btn.classList.add('pressed');
    setTimeout(() => btn.classList.remove('pressed'), 150);
  }

  function flashKey(digit) {
    btn_press_anim(digit);
  }

  function updateTxLog() {
    if (txLogDigits.length === 0) {
      txLogEl.innerHTML = '<span class="placeholder">送信したコードがここに表示されます</span>';
    } else {
      txLogEl.textContent = txLogDigits.join('');
    }
  }

  // ------------------------------------------------------------------ TX text
  async function sendText() {
    const text = txInput.value.trim();
    if (!text || isSending) return;

    const digits = textToDigits(text);
    if (digits.length === 0) return;

    isSending = true;
    txSendBtn.disabled = true;
    txSendBtn.textContent = '送信中…';
    txDot.classList.add('sending');
    txLogDigits = [];

    const toneDur = Number(toneDurSlider.value);
    const gapDur  = Number(gapDurSlider.value);

    await engine.playSequence(digits, toneDur, gapDur, (d) => {
      txLogDigits.push(d);
      updateTxLog();
      flashKey(d);
    });

    isSending = false;
    txSendBtn.disabled = false;
    txSendBtn.textContent = '送信';
    txDot.classList.remove('sending');
  }

  txSendBtn.addEventListener('click', sendText);
  txInput.addEventListener('keydown', e => { if (e.key === 'Enter') sendText(); });

  // ------------------------------------------------------------------ sliders
  toneDurSlider.addEventListener('input', () => {
    toneDurLabel.textContent = toneDurSlider.value + 'ms';
  });
  gapDurSlider.addEventListener('input', () => {
    gapDurLabel.textContent = gapDurSlider.value + 'ms';
  });

  // ------------------------------------------------------------------ init
  updateRxDisplay();
  updateTxLog();
})();
