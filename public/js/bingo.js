/* ================================================
   BINGO DA LAURY — Public Display (Polling)
   ================================================ */

(function () {
  'use strict';

  // --- DOM ---
  var currentBall = document.getElementById('current-ball');
  var currentNumberText = document.getElementById('current-number-text');
  var drawCount = document.getElementById('draw-count');
  var historyGrid = document.getElementById('history-grid');
  var historyEmpty = document.getElementById('history-empty');
  var bgConfetti = document.getElementById('bg-confetti');
  var confettiOverlay = document.getElementById('confetti-overlay');

  // --- State ---
  var lastKnownDrawn = 0;
  var isFirstLoad = true;

  // --- Background Dots ---
  function createBgConfetti() {
    var colors = ['#FADADD', '#F48FB1', '#EC407A', '#D4AF37', '#FCE4EC'];
    for (var i = 0; i < 25; i++) {
      var dot = document.createElement('div');
      dot.className = 'bg-confetti-dot';
      var size = 6 + Math.random() * 16;
      dot.style.width = size + 'px';
      dot.style.height = size + 'px';
      dot.style.left = Math.random() * 100 + '%';
      dot.style.top = Math.random() * 100 + '%';
      dot.style.backgroundColor = colors[Math.floor(Math.random() * colors.length)];
      dot.style.animationDelay = Math.random() * 20 + 's';
      dot.style.animationDuration = 15 + Math.random() * 15 + 's';
      bgConfetti.appendChild(dot);
    }
  }

  // --- Confetti Burst ---
  function triggerConfetti() {
    confettiOverlay.replaceChildren();
    var colors = ['#EC407A', '#F48FB1', '#FADADD', '#D4AF37', '#F5D98C', '#FFFFFF'];
    for (var i = 0; i < 50; i++) {
      var piece = document.createElement('div');
      piece.className = 'confetti-piece';
      var color = colors[Math.floor(Math.random() * colors.length)];
      var size = 6 + Math.random() * 10;
      var isRect = Math.random() > 0.5;
      piece.style.width = size + 'px';
      piece.style.height = isRect ? size * 1.5 + 'px' : size + 'px';
      piece.style.backgroundColor = color;
      piece.style.borderRadius = isRect ? '3px' : '50%';
      piece.style.left = Math.random() * 100 + '%';
      piece.style.top = '-20px';
      piece.style.animationDuration = 2 + Math.random() * 2 + 's';
      piece.style.animationDelay = Math.random() * 0.5 + 's';
      confettiOverlay.appendChild(piece);
    }
    setTimeout(function () {
      confettiOverlay.replaceChildren();
    }, 4500);
  }

  // --- Sound ---
  function playDrawSound() {
    try {
      var ctx = new (window.AudioContext || window.webkitAudioContext)();
      var osc = ctx.createOscillator();
      var gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(1320, ctx.currentTime + 0.15);
      gain.gain.setValueAtTime(0.12, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.3);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime);
      osc.stop(ctx.currentTime + 0.3);
    } catch (_e) { /* skip */ }
  }

  // --- Show Number ---
  function showCurrentNumber(number, animate) {
    currentBall.classList.remove('waiting', 'new-draw');
    currentNumberText.textContent = String(number);
    if (animate) {
      void currentBall.offsetWidth;
      currentBall.classList.add('new-draw');
    }
  }

  // --- Render History ---
  function renderHistory(drawnNumbers) {
    var existing = historyGrid.children.length;
    if (drawnNumbers.length > existing) {
      for (var i = existing; i < drawnNumbers.length; i++) {
        var ball = document.createElement('div');
        ball.className = 'history-ball';
        ball.textContent = String(drawnNumbers[i]);
        historyGrid.appendChild(ball);
      }
    } else if (drawnNumbers.length === 0 && existing > 0) {
      historyGrid.replaceChildren();
    }
    if (drawnNumbers.length > 0) {
      historyEmpty.classList.add('hidden');
    } else {
      historyEmpty.classList.remove('hidden');
    }
  }

  // --- Polling ---
  var POLL_INTERVAL = 1500;

  async function pollState() {
    try {
      var res = await fetch('/api/public/state');
      if (!res.ok) return;
      var data = await res.json();

      if (isFirstLoad) {
        drawCount.textContent = data.totalDrawn + ' / 90';
        renderHistory(data.drawnNumbers);
        if (data.currentNumber !== null) {
          showCurrentNumber(data.currentNumber, false);
        }
        lastKnownDrawn = data.totalDrawn;
        isFirstLoad = false;
      } else if (data.totalDrawn > lastKnownDrawn) {
        // New number!
        drawCount.textContent = data.totalDrawn + ' / 90';
        renderHistory(data.drawnNumbers);
        showCurrentNumber(data.currentNumber, true);
        playDrawSound();
        triggerConfetti();
        lastKnownDrawn = data.totalDrawn;
      } else if (data.totalDrawn < lastKnownDrawn) {
        // Reset
        historyGrid.replaceChildren();
        currentBall.classList.add('waiting');
        currentNumberText.textContent = '?';
        drawCount.textContent = '0 / 90';
        historyEmpty.classList.remove('hidden');
        lastKnownDrawn = 0;
      }
    } catch (_e) { /* retry next poll */ }
  }

  // --- Init ---
  function init() {
    createBgConfetti();
    pollState();
    setInterval(pollState, POLL_INTERVAL);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
