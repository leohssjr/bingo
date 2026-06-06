/* ================================================
   CHÁ DE CASA NOVA DA LAURY — BINGO
   Admin Panel JavaScript (Polling Version)
   ================================================ */

(function () {
  'use strict';

  // --- DOM References ---
  const loginSection = document.getElementById('login-section');
  const loginForm = document.getElementById('login-form');
  const loginError = document.getElementById('login-error');
  const usernameInput = document.getElementById('username');
  const passwordInput = document.getElementById('password');
  const loginBtn = document.getElementById('login-btn');

  const adminPanel = document.getElementById('admin-panel');
  const logoutBtn = document.getElementById('logout-btn');
  const drawBtn = document.getElementById('draw-btn');
  const resetBtn = document.getElementById('reset-btn');
  const lastDrawnSection = document.getElementById('last-drawn-section');
  const lastDrawnNumber = document.getElementById('last-drawn-number');
  const statDrawn = document.getElementById('stat-drawn');
  const statRemaining = document.getElementById('stat-remaining');
  const drawnList = document.getElementById('drawn-list');

  const modalOverlay = document.getElementById('modal-overlay');
  const modalCancel = document.getElementById('modal-cancel');
  const modalConfirm = document.getElementById('modal-confirm');

  const bgConfetti = document.getElementById('bg-confetti');

  // --- State ---
  let csrfToken = null;
  let isDrawing = false;
  let pollTimer = null;

  // --- Background Confetti Dots ---
  function createBgConfetti() {
    const colors = ['#FADADD', '#F48FB1', '#EC407A', '#D4AF37', '#FCE4EC'];
    for (let i = 0; i < 20; i++) {
      const dot = document.createElement('div');
      dot.className = 'bg-confetti-dot';
      const size = 6 + Math.random() * 14;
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

  // --- API Helpers ---
  async function apiPost(url, body) {
    const headers = { 'Content-Type': 'application/json' };
    if (csrfToken) {
      headers['X-CSRF-Token'] = csrfToken;
    }
    const res = await fetch(url, {
      method: 'POST',
      headers: headers,
      credentials: 'same-origin',
      body: JSON.stringify(body || {}),
    });
    return res;
  }

  async function apiGet(url) {
    const res = await fetch(url, {
      method: 'GET',
      credentials: 'same-origin',
    });
    return res;
  }

  // --- Show/Hide Login ---
  function showLogin() {
    loginSection.style.display = '';
    adminPanel.classList.add('hidden');
    csrfToken = null;
    stopPolling();
  }

  function showPanel() {
    loginSection.style.display = 'none';
    adminPanel.classList.remove('hidden');
    startPolling();
  }

  // --- Polling ---
  function startPolling() {
    stopPolling();
    pollTimer = setInterval(loadState, 3000);
  }

  function stopPolling() {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  }

  // --- Login ---
  loginForm.addEventListener('submit', async function (e) {
    e.preventDefault();
    loginError.classList.remove('visible');
    loginBtn.disabled = true;

    const username = usernameInput.value.trim();
    const password = passwordInput.value;

    if (!username || !password) {
      showError('Preencha todos os campos.');
      loginBtn.disabled = false;
      return;
    }

    try {
      const res = await apiPost('/api/login', { username: username, password: password });
      const data = await res.json();

      if (res.ok && data.success) {
        csrfToken = data.csrfToken;
        passwordInput.value = '';
        showPanel();
        loadState();
      } else {
        showError(data.error || 'Erro ao fazer login.');
      }
    } catch (_err) {
      showError('Erro de conexão. Tente novamente.');
    }

    loginBtn.disabled = false;
  });

  function showError(msg) {
    loginError.textContent = msg;
    loginError.classList.add('visible');
  }

  // --- Logout ---
  logoutBtn.addEventListener('click', async function () {
    try {
      await apiPost('/api/logout');
    } catch (_e) {
      // Continue with logout even if request fails
    }
    csrfToken = null;
    showLogin();
    usernameInput.value = '';
    passwordInput.value = '';
  });

  // --- Check Session on Load ---
  async function checkSession() {
    try {
      const res = await apiGet('/api/state');
      if (res.ok) {
        const csrfRes = await apiGet('/api/csrf');
        if (csrfRes.ok) {
          const csrfData = await csrfRes.json();
          csrfToken = csrfData.csrfToken;
        }
        showPanel();
        const data = await res.json();
        updateUI(data);
        return;
      }
    } catch (_e) {
      // Not authenticated
    }
    showLogin();
  }

  // --- Load State ---
  async function loadState() {
    try {
      const res = await apiGet('/api/state');
      if (res.ok) {
        const data = await res.json();
        updateUI(data);
      } else if (res.status === 401) {
        showLogin();
      }
    } catch (_e) {
      // Connection error
    }
  }

  // --- Update UI ---
  function updateUI(data) {
    statDrawn.textContent = String(data.totalDrawn);
    statRemaining.textContent = String(data.totalRemaining);

    if (data.currentNumber !== null) {
      lastDrawnSection.style.display = '';
      lastDrawnNumber.textContent = String(data.currentNumber);
    } else {
      lastDrawnSection.style.display = 'none';
    }

    drawnList.replaceChildren();
    for (let i = 0; i < data.drawnNumbers.length; i++) {
      const numEl = document.createElement('span');
      numEl.className = 'drawn-list-num';
      numEl.textContent = String(data.drawnNumbers[i]);
      drawnList.appendChild(numEl);
    }

    drawBtn.disabled = data.totalRemaining === 0;
    if (data.totalRemaining === 0) {
      drawBtn.textContent = '✅ Todos sorteados!';
    } else {
      drawBtn.textContent = '🎱 Sortear Número';
    }
  }

  // --- Draw Number ---
  drawBtn.addEventListener('click', async function () {
    if (isDrawing) return;
    isDrawing = true;
    drawBtn.disabled = true;

    try {
      const res = await apiPost('/api/draw');
      if (res.ok) {
        const data = await res.json();
        updateUI(data.state);
      } else if (res.status === 401) {
        showLogin();
      } else {
        const data = await res.json();
        lastDrawnSection.style.display = '';
        lastDrawnNumber.textContent = data.error || 'Erro';
      }
    } catch (_e) {
      lastDrawnSection.style.display = '';
      lastDrawnNumber.textContent = 'Erro de conexão';
    }

    isDrawing = false;
    const remaining = parseInt(statRemaining.textContent, 10);
    if (remaining > 0) {
      drawBtn.disabled = false;
    }
  });

  // --- Reset Modal ---
  resetBtn.addEventListener('click', function () {
    modalOverlay.classList.add('visible');
  });

  modalCancel.addEventListener('click', function () {
    modalOverlay.classList.remove('visible');
  });

  modalOverlay.addEventListener('click', function (e) {
    if (e.target === modalOverlay) {
      modalOverlay.classList.remove('visible');
    }
  });

  modalConfirm.addEventListener('click', async function () {
    modalOverlay.classList.remove('visible');

    try {
      const res = await apiPost('/api/reset');
      if (res.ok) {
        const data = await res.json();
        updateUI(data.state);
      } else if (res.status === 401) {
        showLogin();
      }
    } catch (_e) {
      // Connection error
    }
  });

  // --- Init ---
  function init() {
    createBgConfetti();
    checkSession();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
