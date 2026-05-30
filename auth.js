/**
 * auth.js — NasiyaPro Authentication Module
 * Login, logout, session management, credential change
 */

// ─── Default credentials (overridable from settings) ───
const DEFAULT_CREDS = { login: 'admin', password: 'admin123' };

/**
 * Initialize auth on page load
 */
function initAuth() {
  const session = getSession();
  if (session) {
    // Already logged in — go straight to app
    showApp(session.login);
  } else {
    // Check remember-me
    const remembered = localStorage.getItem('np_remember');
    if (remembered) {
      try {
        const d = JSON.parse(remembered);
        document.getElementById('loginInput').value = d.login || '';
        document.getElementById('rememberMe').checked = true;
      } catch (e) { /* ignore */ }
    }
  }

  // Bind Enter key
  document.getElementById('loginInput').addEventListener('keydown', e => { if (e.key === 'Enter') document.getElementById('passwordInput').focus(); });
  document.getElementById('passwordInput').addEventListener('keydown', e => { if (e.key === 'Enter') handleLogin(); });

  // Toggle password visibility
  document.getElementById('togglePass').addEventListener('click', () => {
    const inp = document.getElementById('passwordInput');
    const isPass = inp.type === 'password';
    inp.type = isPass ? 'text' : 'password';
    document.getElementById('eyeOpen').classList.toggle('hidden', isPass);
    document.getElementById('eyeClosed').classList.toggle('hidden', !isPass);
  });
}

/**
 * Handle login form submission
 */
function handleLogin() {
  const loginVal = document.getElementById('loginInput').value.trim();
  const passVal  = document.getElementById('passwordInput').value;
  const remember = document.getElementById('rememberMe').checked;

  // Show loading
  const btn = document.getElementById('loginBtn');
  document.getElementById('loginBtnText').classList.add('hidden');
  document.getElementById('loginSpinner').classList.remove('hidden');
  btn.disabled = true;
  hideLoginError();

  // Simulate slight delay for UX
  setTimeout(() => {
    const creds = getCredentials();

    if (loginVal === creds.login && passVal === creds.password) {
      // Success
      if (remember) {
        localStorage.setItem('np_remember', JSON.stringify({ login: loginVal }));
      } else {
        localStorage.removeItem('np_remember');
      }
      setSession(loginVal);
      showApp(loginVal);
    } else {
      // Error
      document.getElementById('loginBtnText').classList.remove('hidden');
      document.getElementById('loginSpinner').classList.add('hidden');
      btn.disabled = false;
      showLoginError('Login yoki parol noto\'g\'ri!');
      document.getElementById('passwordInput').value = '';
      document.getElementById('passwordInput').focus();
    }
  }, 700);
}

/**
 * Logout
 */
function handleLogout() {
  if (!confirm('Tizimdan chiqishni xohlaysizmi?')) return;
  clearSession();
  // Animate out
  document.getElementById('app').classList.add('hidden');
  const lp = document.getElementById('loginPage');
  lp.classList.remove('hidden');
  lp.style.opacity = '0';
  requestAnimationFrame(() => {
    lp.style.transition = 'opacity 0.4s';
    lp.style.opacity = '1';
  });
  document.getElementById('loginInput').value = '';
  document.getElementById('passwordInput').value = '';
  hideLoginError();
}

/**
 * Show the main app
 */
function showApp(login) {
  document.getElementById('loginPage').classList.add('hidden');
  document.getElementById('app').classList.remove('hidden');

  // Update sidebar user info
  const name = login.charAt(0).toUpperCase() + login.slice(1);
  document.getElementById('sidebarAvatar').textContent = login.charAt(0).toUpperCase();
  document.getElementById('sidebarUsername').textContent = name;

  // Init app
  if (typeof initApp === 'function') initApp();
}

// ─── Session helpers ───
function setSession(login) {
  sessionStorage.setItem('np_session', JSON.stringify({ login, ts: Date.now() }));
}
function getSession() {
  try { return JSON.parse(sessionStorage.getItem('np_session')); } catch { return null; }
}
function clearSession() {
  sessionStorage.removeItem('np_session');
}

// ─── Credentials storage ───
function getCredentials() {
  try {
    const saved = JSON.parse(localStorage.getItem('np_creds'));
    return saved || DEFAULT_CREDS;
  } catch { return DEFAULT_CREDS; }
}
function saveCredentialsToDB(login, password) {
  localStorage.setItem('np_creds', JSON.stringify({ login, password }));
}

// ─── Settings: change credentials ───
function saveCredentials() {
  const newLogin   = document.getElementById('newLogin').value.trim();
  const currentPass = document.getElementById('currentPass').value;
  const newPass    = document.getElementById('newPass').value;
  const confirmPass = document.getElementById('confirmPass').value;

  const creds = getCredentials();

  // Validate current password
  if (currentPass !== creds.password) {
    showToast('Joriy parol noto\'g\'ri!', 'error');
    return;
  }

  // Check new password match
  if (newPass && newPass !== confirmPass) {
    showToast('Yangi parollar mos emas!', 'error');
    return;
  }

  const updatedLogin = newLogin || creds.login;
  const updatedPass  = newPass  || creds.password;

  if (updatedLogin.length < 3) {
    showToast('Login kamida 3 belgi bo\'lishi kerak!', 'error');
    return;
  }
  if (newPass && newPass.length < 6) {
    showToast('Parol kamida 6 belgi bo\'lishi kerak!', 'error');
    return;
  }

  saveCredentialsToDB(updatedLogin, updatedPass);

  // Update sidebar display
  document.getElementById('sidebarAvatar').textContent = updatedLogin.charAt(0).toUpperCase();
  document.getElementById('sidebarUsername').textContent = updatedLogin.charAt(0).toUpperCase() + updatedLogin.slice(1);

  // Clear fields
  document.getElementById('newLogin').value = '';
  document.getElementById('currentPass').value = '';
  document.getElementById('newPass').value = '';
  document.getElementById('confirmPass').value = '';

  showToast('Kirish ma\'lumotlari saqlandi! ✅', 'success');
}

// ─── Error helpers ───
function showLoginError(msg) {
  document.getElementById('loginErrorMsg').textContent = msg;
  document.getElementById('loginError').classList.remove('hidden');
}
function hideLoginError() {
  document.getElementById('loginError').classList.add('hidden');
}

// ─── Toast (shared) ───
function showToast(message, type = 'info', duration = 3500) {
  const icons = { success: '✅', error: '❌', info: 'ℹ️', warning: '⚠️' };
  const container = document.getElementById('toastContainer');
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.innerHTML = `<span class="toast-icon">${icons[type] || 'ℹ️'}</span><span>${message}</span>`;
  container.appendChild(toast);
  setTimeout(() => {
    toast.classList.add('toast-out');
    setTimeout(() => toast.remove(), 400);
  }, duration);
}

// ─── Theme ───
function toggleTheme() {
  const html = document.documentElement;
  const isDark = html.getAttribute('data-theme') === 'dark';
  setTheme(isDark ? 'light' : 'dark');
}

function setTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem('np_theme', theme);

  const sunIcon  = document.getElementById('sunIcon');
  const moonIcon = document.getElementById('moonIcon');
  if (sunIcon && moonIcon) {
    sunIcon.classList.toggle('hidden', theme === 'light');
    moonIcon.classList.toggle('hidden', theme === 'dark');
  }

  // Update settings buttons
  const themeDark  = document.getElementById('themeDark');
  const themeLight = document.getElementById('themeLight');
  if (themeDark && themeLight) {
    themeDark.classList.toggle('active', theme === 'dark');
    themeLight.classList.toggle('active', theme === 'light');
  }
}

// ─── Load saved theme ───
(function loadTheme() {
  const saved = localStorage.getItem('np_theme') || 'dark';
  document.documentElement.setAttribute('data-theme', saved);
  if (saved === 'light') {
    const sunIcon  = document.getElementById('sunIcon');
    const moonIcon = document.getElementById('moonIcon');
    if (sunIcon)  sunIcon.classList.add('hidden');
    if (moonIcon) moonIcon.classList.remove('hidden');
  }
})();

// ─── Init on DOM ready ───
document.addEventListener('DOMContentLoaded', initAuth);

// ─── Telegram kod orqali parol yangilash ───
let _otpCode = null;
let _otpExpiry = null;

async function sendOtpViaTelegram() {
  // Token - np_api_config dan olish (notifications.js bilan mos)
  let token = '', chatId = '';
  try {
    const cfg = JSON.parse(localStorage.getItem('np_api_config') || '{}');
    token = cfg.telegramToken || '';
    // Admin chatId - debtorlar chatId laridan birinchisi yoki alohida saqlangan
    chatId = localStorage.getItem('np_admin_chat_id') || '';
  } catch(e) {}

  if (!token) {
    showToast('Avval Sozlamalar > API da Telegram Bot tokenini kiriting!', 'error');
    if (typeof showPage === 'function') showPage('settings');
    return;
  }
  if (!chatId) {
    showToast('Admin Telegram Chat ID topilmadi! Botga /start yuboring.', 'error');
    return;
  }

  _otpCode = String(Math.floor(100000 + Math.random() * 900000));
  _otpExpiry = Date.now() + 5 * 60 * 1000; // 5 daqiqa

  const message = `🔐 NasiyaPro — Parol yangilash kodi:\n\n*${_otpCode}*\n\n⏱ 5 daqiqa ichida kiriting.`;

  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text: message, parse_mode: 'Markdown' })
    });
    const data = await res.json();
    if (data.ok) {
      showToast('Telegramga 6 xonali kod yuborildi! ✅', 'success');
      document.getElementById('otpSection').classList.remove('hidden');
      document.getElementById('sendOtpBtn').classList.add('hidden');
    } else {
      showToast('Telegram xatosi: ' + (data.description || ''), 'error');
    }
  } catch(e) {
    showToast('Internet xatosi!', 'error');
  }
}

function verifyOtpAndSave() {
  const enteredCode = document.getElementById('otpInput').value.trim();

  if (!_otpCode || !_otpExpiry) {
    showToast('Avval kod yuboring!', 'warning');
    return;
  }
  if (Date.now() > _otpExpiry) {
    showToast('Kod muddati tugadi! Qayta yuboring.', 'error');
    _otpCode = null;
    return;
  }
  if (enteredCode !== _otpCode) {
    showToast('Kod noto\'g\'ri!', 'error');
    return;
  }

  // Kod to'g'ri — yangi parolni saqlash
  const newPass = document.getElementById('newPass').value;
  const confirmPass = document.getElementById('confirmPass').value;
  const newLogin = document.getElementById('newLogin').value.trim();
  const creds = getCredentials();

  if (newPass && newPass !== confirmPass) {
    showToast('Yangi parollar mos emas!', 'error');
    return;
  }
  if (newPass && newPass.length < 6) {
    showToast('Parol kamida 6 belgi!', 'error');
    return;
  }

  const updatedLogin = newLogin || creds.login;
  const updatedPass = newPass || creds.password;
  saveCredentialsToDB(updatedLogin, updatedPass);

  // Reset
  _otpCode = null;
  _otpExpiry = null;
  document.getElementById('otpSection').classList.add('hidden');
  document.getElementById('sendOtpBtn').classList.remove('hidden');
  document.getElementById('otpInput').value = '';
  document.getElementById('newLogin').value = '';
  document.getElementById('newPass').value = '';
  document.getElementById('confirmPass').value = '';

  document.getElementById('sidebarAvatar').textContent = updatedLogin.charAt(0).toUpperCase();
  document.getElementById('sidebarUsername').textContent = updatedLogin.charAt(0).toUpperCase() + updatedLogin.slice(1);

  showToast('Parol muvaffaqiyatli yangilandi! ✅', 'success');
}
