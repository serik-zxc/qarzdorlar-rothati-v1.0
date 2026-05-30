/**
 * app.js — NasiyaPro Core Application v1.0 (Final)
 * Qarz ustiga qarz qo'shish, partial payments, statistics
 * Firebase Firestore bilan ma'lumotlar bulutda saqlanadi
 */

// ─── Firebase wrapper (firebase.js dan yuklanadi) ───
async function fbSave(key, data) {
  if (window._fbSave) return window._fbSave(key, data);
}
async function fbLoad(key) {
  if (window._fbLoad) return window._fbLoad(key);
  return null;
}

// ─── App State ───
let debtors   = [];
let history   = [];
let currentFilter      = 'all';
let deletingId = null;
let searchQuery = '';
let payingDebtor = null;
let addingDebtDebtor = null; // "Qarz qo'shish" uchun

// ─── Storage keys ───
const STORE_DEBTORS = 'np_debtors';
const STORE_HISTORY = 'np_history';
const STORE_BACKUP  = 'np_backup';

// ─── IndexedDB ───
let _idb = null;
const IDB_NAME = 'NasiyaProDB';
const IDB_VERSION = 1;

function openIDB() {
  return new Promise((resolve, reject) => {
    if (_idb) { resolve(_idb); return; }
    const req = indexedDB.open(IDB_NAME, IDB_VERSION);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains('store')) {
        db.createObjectStore('store');
      }
    };
    req.onsuccess = (e) => { _idb = e.target.result; resolve(_idb); };
    req.onerror   = (e) => reject(e.target.error);
  });
}

async function idbSet(key, value) {
  try {
    const db = await openIDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('store', 'readwrite');
      tx.objectStore('store').put(value, key);
      tx.oncomplete = resolve;
      tx.onerror = (e) => reject(e.target.error);
    });
  } catch(e) { /* localStorage fallback */ }
}

async function idbGet(key) {
  try {
    const db = await openIDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('store', 'readonly');
      const req = tx.objectStore('store').get(key);
      req.onsuccess = (e) => resolve(e.target.result);
      req.onerror = (e) => reject(e.target.error);
    });
  } catch(e) { return null; }
}

async function syncToIndexedDB() {
  await idbSet(STORE_DEBTORS, JSON.stringify(debtors));
  await idbSet(STORE_HISTORY, JSON.stringify(history));
}

async function loadFromIndexedDB() {
  try {
    const d = await idbGet(STORE_DEBTORS);
    const h = await idbGet(STORE_HISTORY);
    let changed = false;
    if (d) { const parsed = JSON.parse(d); if (Array.isArray(parsed) && parsed.length > debtors.length) { debtors = parsed; changed = true; } }
    if (h) { const parsed = JSON.parse(h); if (Array.isArray(parsed) && parsed.length > history.length) { history = parsed; changed = true; } }
    if (changed) renderAll();
  } catch(e) {}
}

// ─── Init ───
async function initApp() {
  loadData();
  setupSidebar();
  setupDataProtection();

  await loadFromIndexedDB();

  try {
    const fbDebtors = await fbLoad('debtors');
    const fbHistory = await fbLoad('history');
    let changed = false;
    if (fbDebtors && Array.isArray(fbDebtors) && fbDebtors.length >= debtors.length) {
      debtors = fbDebtors;
      localStorage.setItem(STORE_DEBTORS, JSON.stringify(debtors));
      changed = true;
    }
    if (fbHistory && Array.isArray(fbHistory) && fbHistory.length >= history.length) {
      history = fbHistory;
      localStorage.setItem(STORE_HISTORY, JSON.stringify(history));
      changed = true;
    }
  } catch(e) { console.warn('Firebase yuklash xatosi:', e); }

  if (debtors.length === 0) seedDemoData();

  renderAll();
  showPage('dashboard');
  updateNotifDot();
}

// ─── Data persistence ───
function loadData() {
  try { debtors = JSON.parse(localStorage.getItem(STORE_DEBTORS)) || []; } catch { debtors = []; }
  try { history  = JSON.parse(localStorage.getItem(STORE_HISTORY))  || []; } catch { history  = []; }
}

function saveDebtors() {
  const data = JSON.stringify(debtors);
  localStorage.setItem(STORE_DEBTORS, data);
  autoBackup();
  syncToIndexedDB();
  fbSave('debtors', debtors);
}

function saveHistory() {
  localStorage.setItem(STORE_HISTORY, JSON.stringify(history));
  idbSet(STORE_HISTORY, JSON.stringify(history));
  fbSave('history', history);
}

function autoBackup() {
  const lastBackup = parseInt(localStorage.getItem('np_last_backup') || '0');
  const now = Date.now();
  if (now - lastBackup > 5 * 60 * 1000) {
    const backup = { debtors, history, savedAt: new Date().toISOString() };
    localStorage.setItem(STORE_BACKUP, JSON.stringify(backup));
    localStorage.setItem('np_last_backup', String(now));
  }
}

function setupDataProtection() {
  window.addEventListener('beforeunload', (e) => {
    if (debtors.length > 0) {
      e.preventDefault();
      e.returnValue = '';
    }
  });
}

function restoreFromBackup() {
  try {
    const backup = JSON.parse(localStorage.getItem(STORE_BACKUP));
    if (!backup || !backup.debtors) { showToast('Zaxira nusxa topilmadi!', 'error'); return; }
    if (!confirm(`Zaxira nusxadan tiklash: ${formatDate(backup.savedAt)}. Davom etasizmi?`)) return;
    debtors = backup.debtors;
    history = backup.history || [];
    saveDebtors();
    saveHistory();
    renderAll();
    showToast(`Zaxira tiklandi! (${formatDate(backup.savedAt)})`, 'success');
  } catch (err) {
    showToast('Tiklashda xato: ' + err.message, 'error');
  }
}

function getDebtors() { return debtors; }

// ─── Navigation ───
function showPage(page) {
  document.querySelectorAll('.nav-item').forEach(el => {
    el.classList.toggle('active', el.dataset.page === page);
  });
  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
  const target = document.getElementById(page + 'Page');
  if (target) target.classList.add('active');

  const titles = {
    dashboard: 'Dashboard',
    debtors: 'Qarzdorlar',
    history: 'To\'langan tarix',
    statistics: 'Statistika',
    notifications: 'Xabar yuborish',
    settings: 'Sozlamalar',
  };
  document.getElementById('pageTitle').textContent = titles[page] || page;

  if (page === 'dashboard')     renderDashboard();
  if (page === 'debtors')       renderDebtorsList();
  if (page === 'history')       renderHistory();
  if (page === 'statistics')    renderStatistics();
  if (page === 'notifications') { updateGroupCounts(); resetNotifWizard(); }

  closeSidebarMobile();
}

document.querySelectorAll('.nav-item').forEach(el => {
  el.addEventListener('click', e => {
    e.preventDefault();
    showPage(el.dataset.page);
  });
});

// ─── Sidebar mobile ───
function setupSidebar() {
  document.getElementById('menuBtn').addEventListener('click', () => {
    document.getElementById('sidebar').classList.add('open');
    document.getElementById('sidebarOverlay').classList.add('open');
  });
  document.getElementById('sidebarClose').addEventListener('click', closeSidebarMobile);
  document.getElementById('sidebarOverlay').addEventListener('click', closeSidebarMobile);
}
function closeSidebarMobile() {
  document.getElementById('sidebar').classList.remove('open');
  document.getElementById('sidebarOverlay').classList.remove('open');
}

// ─── Search ───
function handleSearch(val) {
  searchQuery = val.toLowerCase().trim();
  document.getElementById('searchClear').classList.toggle('hidden', !searchQuery);
  renderDebtorsList();
}
function clearSearch() {
  document.getElementById('globalSearch').value = '';
  searchQuery = '';
  document.getElementById('searchClear').classList.add('hidden');
  renderDebtorsList();
}

// ─── Filter ───
function setFilter(btn, filter) {
  document.querySelectorAll('.filter-tab').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  currentFilter = filter;
  renderDebtorsList();
}

// ─── Status calculator ───
function getStatus(debtor) {
  if (debtor.paid) return 'paid';
  if (debtor.deadline) {
    const now  = new Date();
    const dead = new Date(debtor.deadline);
    const diff = (dead - now) / (1000 * 60 * 60 * 24);
    if (diff < 0)  return 'overdue';
    if (diff <= 7) return 'soon';
  }
  return 'active';
}
function getStatusLabel(status) {
  const map = { active: 'Aktiv', soon: 'Yaqinlashgan', overdue: 'O\'tib ketgan', paid: 'To\'langan' };
  return map[status] || status;
}
function getStatusDot(status) {
  const dots = { active: '🟢', soon: '🟡', overdue: '🔴', paid: '⚪' };
  return dots[status] || '';
}

// ─── Filter debtors ───
function filterDebtors(list) {
  let result = list;
  if (searchQuery) {
    result = result.filter(d =>
      `${d.firstName} ${d.lastName}`.toLowerCase().includes(searchQuery) ||
      d.phone.includes(searchQuery) ||
      (d.note || '').toLowerCase().includes(searchQuery)
    );
  }
  if (currentFilter !== 'all') {
    result = result.filter(d => {
      if (currentFilter === 'paid') return d.paid;
      return getStatus(d) === currentFilter && !d.paid;
    });
  } else {
    result = result.filter(d => !d.paid);
  }
  return result;
}

// ─── Render Dashboard ───
function renderDashboard() {
  const active   = debtors.filter(d => !d.paid);
  const overdued = [];
  const today    = active.filter(d => {
    const c = new Date(d.createdAt);
    const n = new Date();
    return c.toDateString() === n.toDateString();
  });
  const totalAmt = active.reduce((s, d) => s + getRemainingAmount(d), 0);

  animateCount('statTotalCount', active.length);
  document.getElementById('statTotalAmount').textContent = formatAmount(totalAmt);
  animateCount('statOverdueCount', overdued.length);
  animateCount('statTodayCount', today.length);

  document.getElementById('debtorsBadge').textContent  = active.length;

  const recent = [...active].sort((a,b) => new Date(b.createdAt) - new Date(a.createdAt)).slice(0, 6);
  const container = document.getElementById('recentDebtorsList');
  container.innerHTML = '';
  if (recent.length === 0) {
    container.innerHTML = '<p style="color:var(--text-muted); padding:20px 0;">Hali qarzdor yo\'q</p>';
  } else {
    recent.forEach((d, i) => {
      const card = buildDebtorCard(d);
      card.style.animationDelay = (i * 0.05) + 's';
      container.appendChild(card);
    });
  }

  const overdueCard = document.getElementById('statOverdue');
  if (overdued.length > 0) {
    overdueCard.style.boxShadow = '0 0 20px rgba(239,68,68,0.2)';
  } else {
    overdueCard.style.boxShadow = '';
  }
}

function animateCount(id, target) {
  const el = document.getElementById(id);
  if (!el) return;
  const start = parseInt(el.textContent) || 0;
  const duration = 500;
  const startTime = performance.now();
  const update = (now) => {
    const elapsed = now - startTime;
    const progress = Math.min(elapsed / duration, 1);
    const eased = 1 - Math.pow(1 - progress, 3);
    el.textContent = Math.round(start + (target - start) * eased);
    if (progress < 1) requestAnimationFrame(update);
  };
  requestAnimationFrame(update);
}

// ─── Get remaining amount ───
function getRemainingAmount(debtor) {
  const paid = (debtor.payments || []).reduce((s, p) => s + p.amount, 0);
  return Math.max(0, debtor.amount - paid);
}

function getTotalPaid(debtor) {
  return (debtor.payments || []).reduce((s, p) => s + p.amount, 0);
}

// ─── Build Debtor Card DOM ───
function buildDebtorCard(debtor) {
  const status = getStatus(debtor);
  const card   = document.createElement('div');
  card.className = `debtor-card status-${status}`;
  card.id = `card-${debtor.id}`;

  const createdDate = new Date(debtor.createdAt);
  const now2 = new Date();
  const daysPassed = Math.floor((now2 - createdDate) / (1000 * 60 * 60 * 24));
  let deadlineText = `⏰ ${daysPassed} kun o'tib ketdi`;

  const isPaid = debtor.paid;
  const remaining = getRemainingAmount(debtor);
  const paidAmt = getTotalPaid(debtor);
  const hasPartial = paidAmt > 0 && !isPaid;
  const progressPct = debtor.amount > 0 ? Math.min(100, Math.round((paidAmt / debtor.amount) * 100)) : 0;

  // Qo'shimcha qarzlar ro'yxati (debtAdditions)
  const additions = debtor.debtAdditions || [];
  const additionsHtml = additions.length > 0 ? `
    <div class="debt-additions-list">
      <div class="debt-additions-title">➕ Qo'shilgan qarzlar (${additions.length} ta):</div>
      ${additions.map(a => `
        <div class="debt-addition-item">
          <span>+${formatAmount(a.amount)}</span>
          <span style="color:var(--text-muted);font-size:11px">${formatDate(a.date)}${a.note ? ' · ' + escHtml(a.note) : ''}</span>
        </div>
      `).join('')}
    </div>
  ` : '';

  card.innerHTML = `
    <div class="card-top">
      <div>
        <div class="card-name">${escHtml(debtor.firstName)} ${escHtml(debtor.lastName)}</div>
        <div class="card-phone">📞 +998${escHtml(debtor.phone)}</div>
      </div>
      <div class="card-amounts">
        <div class="card-amount">${formatAmount(remaining)}</div>
        ${(hasPartial || additions.length > 0) ? `<div class="card-amount-sub">Jami: ${formatAmount(debtor.amount)}</div>` : ''}
      </div>
    </div>
    ${hasPartial ? `
    <div class="payment-progress">
      <div class="payment-progress-bar">
        <div class="payment-progress-fill" style="width:${progressPct}%"></div>
      </div>
      <div class="payment-progress-label">
        <span>✅ To'langan: ${formatAmount(paidAmt)}</span>
        <span>${progressPct}%</span>
      </div>
    </div>` : ''}
    ${additionsHtml}
    <div class="card-meta">
      <span class="card-status ${status}">${getStatusDot(status)} ${getStatusLabel(status)}</span>
      <span class="card-date">📆 ${formatDate(debtor.createdAt)}</span>
    </div>
    <div class="card-meta">
      <span class="card-deadline">${deadlineText}</span>
      <span class="card-date">📅 Berilgan: ${formatDate(debtor.createdAt)}</span>
    </div>
    ${debtor.note ? `<div class="card-note">💬 ${escHtml(debtor.note)}</div>` : ''}
    ${!isPaid ? `
    <div class="card-actions">
      <button class="action-btn edit" onclick="openEditModal('${debtor.id}')">
        <svg viewBox="0 0 20 20" fill="currentColor"><path d="M13.586 3.586a2 2 0 112.828 2.828l-.793.793-2.828-2.828.793-.793zM11.379 5.793L3 14.172V17h2.828l8.38-8.379-2.83-2.828z"/></svg>
        Tahrirlash
      </button>
      <button class="action-btn add-debt" onclick="openAddDebtModal('${debtor.id}')">
        <svg viewBox="0 0 20 20" fill="currentColor"><path fill-rule="evenodd" d="M10 3a1 1 0 011 1v5h5a1 1 0 110 2h-5v5a1 1 0 11-2 0v-5H4a1 1 0 110-2h5V4a1 1 0 011-1z" clip-rule="evenodd"/></svg>
        Qarz +
      </button>
      <button class="action-btn delete" onclick="openDeleteModal('${debtor.id}')">
        <svg viewBox="0 0 20 20" fill="currentColor"><path fill-rule="evenodd" d="M9 2a1 1 0 00-.894.553L7.382 4H4a1 1 0 000 2v10a2 2 0 002 2h8a2 2 0 002-2V6a1 1 0 100-2h-3.382l-.724-1.447A1 1 0 0011 2H9zM7 8a1 1 0 012 0v6a1 1 0 11-2 0V8zm5-1a1 1 0 00-1 1v6a1 1 0 102 0V8a1 1 0 00-1-1z" clip-rule="evenodd"/></svg>
        O'chirish
      </button>
      <button class="action-btn pay-partial" onclick="openPayModal('${debtor.id}')">
        <svg viewBox="0 0 20 20" fill="currentColor"><path d="M8.433 7.418c.155-.103.346-.196.567-.267v1.698a2.305 2.305 0 01-.567-.267C8.07 8.34 8 8.114 8 8c0-.114.07-.34.433-.582zM11 12.849v-1.698c.22.071.412.164.567.267.364.243.433.468.433.582 0 .114-.07.34-.433.582a2.305 2.305 0 01-.567.267z"/><path fill-rule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm1-13a1 1 0 10-2 0v.092a4.535 4.535 0 00-1.676.662C6.602 6.234 6 7.009 6 8c0 .99.602 1.765 1.324 2.246.48.32 1.054.545 1.676.662v1.941c-.391-.127-.68-.317-.843-.504a1 1 0 10-1.51 1.31c.562.649 1.413 1.076 2.353 1.253V15a1 1 0 102 0v-.092a4.535 4.535 0 001.676-.662C13.398 13.766 14 12.991 14 12c0-.99-.602-1.765-1.324-2.246A4.535 4.535 0 0011 9.092V7.151c.391.127.68.317.843.504a1 1 0 101.511-1.31c-.563-.649-1.413-1.076-2.354-1.253V5z" clip-rule="evenodd"/></svg>
        To'lash
      </button>
    </div>` : `<div class="card-actions"><span class="card-status paid">⚪ To'langan</span></div>`}
  `;

  return card;
}

// ─── Render Debtors List ───
function renderDebtorsList() {
  const filtered = filterDebtors(debtors);
  const container = document.getElementById('debtorsList');
  const empty     = document.getElementById('emptyState');
  container.innerHTML = '';

  if (filtered.length === 0) {
    empty.classList.remove('hidden');
  } else {
    empty.classList.add('hidden');
    filtered.forEach((d, i) => {
      const card = buildDebtorCard(d);
      card.style.animationDelay = (i * 0.04) + 's';
      container.appendChild(card);
    });
  }
}

// ─── ★ ADD DEBT MODAL (Qarz ustiga qarz) ───
function openAddDebtModal(id) {
  const debtor = debtors.find(d => d.id === id);
  if (!debtor) return;
  addingDebtDebtor = debtor;

  document.getElementById('addDebtModalName').textContent = `${debtor.firstName} ${debtor.lastName}`;
  document.getElementById('addDebtModalCurrent').textContent = formatAmount(getRemainingAmount(debtor));
  document.getElementById('addDebtAmount').value = '';
  document.getElementById('addDebtNote').value = '';

  // Avvalgi qarz qo'shimchalar tarixi
  renderAddDebtHistory(debtor);

  openModal('addDebtModal');
}

function renderAddDebtHistory(debtor) {
  const container = document.getElementById('addDebtHistoryList');
  const additions = debtor.debtAdditions || [];
  if (additions.length === 0) {
    container.innerHTML = '<p style="color:var(--text-muted);font-size:13px;padding:8px 0">Hali qo\'shimcha qarz yo\'q</p>';
    return;
  }
  container.innerHTML = additions.map(a => `
    <div class="pay-history-item">
      <span style="color:var(--warning,#f59e0b)">➕ ${formatAmount(a.amount)}</span>
      <span style="color:var(--text-muted);font-size:12px">${formatDate(a.date)}${a.note ? ' · ' + escHtml(a.note) : ''}</span>
    </div>
  `).join('');
}

function confirmAddDebt() {
  if (!addingDebtDebtor) return;
  const amount = parseFloat(document.getElementById('addDebtAmount').value);
  const note   = document.getElementById('addDebtNote').value.trim();

  if (!amount || amount <= 0) {
    showToast('Qarz summasi kiriting!', 'warning');
    return;
  }

  const idx = debtors.findIndex(d => d.id === addingDebtDebtor.id);
  if (idx === -1) return;

  // Yangi qarzni mavjud qarzga qo'shish
  const oldAmount = debtors[idx].amount;
  debtors[idx].amount += amount;

  // Qo'shimcha qarzlar tarixini saqlash
  if (!debtors[idx].debtAdditions) debtors[idx].debtAdditions = [];
  debtors[idx].debtAdditions.push({
    amount,
    note,
    date: new Date().toISOString(),
    prevAmount: oldAmount,
  });

  saveDebtors();
  closeModal('addDebtModal');
  renderAll();
  updateNotifDot();

  const name = `${addingDebtDebtor.firstName} ${addingDebtDebtor.lastName}`;
  showToast(`${name}ga +${formatAmount(amount)} qarz qo'shildi! Jami: ${formatAmount(debtors[idx].amount)}`, 'success');
  addingDebtDebtor = null;
}

// ─── Partial Payment Modal ───
function openPayModal(id) {
  const debtor = debtors.find(d => d.id === id);
  if (!debtor) return;
  payingDebtor = debtor;

  const remaining = getRemainingAmount(debtor);
  document.getElementById('payModalName').textContent = `${debtor.firstName} ${debtor.lastName}`;
  document.getElementById('payModalTotal').textContent = formatAmount(debtor.amount);
  document.getElementById('payModalPaid').textContent = formatAmount(getTotalPaid(debtor));
  document.getElementById('payModalRemaining').textContent = formatAmount(remaining);
  document.getElementById('payAmount').value = '';
  document.getElementById('payAmount').max = remaining;
  document.getElementById('payAmount').placeholder = `Max: ${formatAmount(remaining)}`;

  renderPayHistory(debtor);
  openModal('payModal');
}

function renderPayHistory(debtor) {
  const container = document.getElementById('payHistoryList');
  const payments = debtor.payments || [];
  if (payments.length === 0) {
    container.innerHTML = '<p style="color:var(--text-muted);font-size:13px;padding:8px 0">Hali to\'lov yo\'q</p>';
    return;
  }
  container.innerHTML = payments.map(p => `
    <div class="pay-history-item">
      <span>💰 ${formatAmount(p.amount)}</span>
      <span style="color:var(--text-muted);font-size:12px">${formatDate(p.date)}</span>
    </div>
  `).join('');
}

function setFullPayment() {
  if (!payingDebtor) return;
  const remaining = getRemainingAmount(payingDebtor);
  document.getElementById('payAmount').value = remaining;
}

function confirmPayment() {
  if (!payingDebtor) return;
  const amount = parseFloat(document.getElementById('payAmount').value);
  const remaining = getRemainingAmount(payingDebtor);

  if (!amount || amount <= 0) { showToast('Summa kiriting!', 'warning'); return; }
  if (amount > remaining) { showToast(`Summa ${formatAmount(remaining)} dan oshmasin!`, 'warning'); return; }

  const idx = debtors.findIndex(d => d.id === payingDebtor.id);
  if (idx === -1) return;

  if (!debtors[idx].payments) debtors[idx].payments = [];
  debtors[idx].payments.push({ amount, date: new Date().toISOString() });

  const newRemaining = getRemainingAmount(debtors[idx]);
  const debtor = debtors[idx];

  history.unshift({
    ...debtor,
    paidAt: new Date().toISOString(),
    paymentType: newRemaining <= 0 ? 'full' : 'partial',
    lastPaymentAmount: amount,
    remainingAfter: newRemaining,
  });
  saveHistory();

  if (newRemaining <= 0) {
    debtors.splice(idx, 1);
    saveDebtors();
    closeModal('payModal');
    renderAll();
    updateNotifDot();
    showToast(`${payingDebtor.firstName} qarzini to'liq to'ladi! ✅`, 'success');
  } else {
    saveDebtors();
    closeModal('payModal');
    renderAll();
    updateNotifDot();
    showToast(`${formatAmount(amount)} qabul qilindi. Qoldi: ${formatAmount(newRemaining)}`, 'success');
  }

  payingDebtor = null;
}

// ─── Add/Edit Modal ───
function openAddModal() {
  document.getElementById('modalTitle').textContent = 'Yangi qarzdor';
  document.getElementById('editId').value = '';
  document.getElementById('fName').value = '';
  document.getElementById('lName').value = '';
  document.getElementById('phone').value = '';
  document.getElementById('amount').value = '';
  document.getElementById('note').value = '';
  setDebtDateToday();
  openModal('addModal');
}

function openEditModal(id) {
  const debtor = debtors.find(d => d.id === id);
  if (!debtor) return;
  document.getElementById('modalTitle').textContent = 'Tahrirlash';
  document.getElementById('editId').value  = id;
  document.getElementById('fName').value   = debtor.firstName;
  document.getElementById('lName').value   = debtor.lastName;
  document.getElementById('phone').value   = debtor.phone;
  document.getElementById('amount').value  = debtor.amount;
  document.getElementById('note').value    = debtor.note || '';
  const dateInput = document.getElementById('debtDate');
  if (debtor.createdAt) {
    dateInput.value = new Date(debtor.createdAt).toISOString().slice(0, 10);
  } else {
    setDebtDateToday();
  }
  openModal('addModal');
}

function saveDebtor() {
  const id        = document.getElementById('editId').value;
  const firstName = document.getElementById('fName').value.trim();
  const lastName  = document.getElementById('lName').value.trim();
  const phone     = document.getElementById('phone').value.replace(/\D/g, '').slice(0, 9);
  const amount    = parseFloat(document.getElementById('amount').value);
  const note      = document.getElementById('note').value.trim();
  const debtDateVal = document.getElementById('debtDate').value;

  if (!firstName)             { showToast('Ism kiriting!', 'warning'); return; }
  if (!lastName)              { showToast('Familiya kiriting!', 'warning'); return; }
  if (phone.length < 9)      { showToast('Telefon raqam noto\'g\'ri!', 'warning'); return; }
  if (!amount || amount <= 0) { showToast('Summa kiriting!', 'warning'); return; }
  if (!debtDateVal)           { showToast('Qarz olingan sanani kiriting!', 'warning'); return; }

  const debtDate = new Date(debtDateVal);
  debtDate.setHours(0, 0, 0, 0);

  if (id) {
    const idx = debtors.findIndex(d => d.id === id);
    if (idx !== -1) {
      const orig = debtors[idx];
      const newCreatedAt = debtDateVal !== new Date(orig.createdAt).toISOString().slice(0,10)
        ? debtDate.toISOString()
        : orig.createdAt;
      debtors[idx] = {
        ...orig,
        firstName, lastName, phone, amount, note,
        createdAt: newCreatedAt,
        // payments va debtAdditions o'ZGARMAYDI
      };
    }
    showToast('Qarzdor tahrirlandi! ✏️', 'info');
  } else {
    const newDebtor = {
      id: generateId(),
      firstName, lastName, phone, amount, note,
      createdAt: debtDate.toISOString(),
      paid: false,
      payments: [],
      debtAdditions: [],
    };
    debtors.unshift(newDebtor);
    showToast(`${firstName} ${lastName} qo'shildi! ✅`, 'success');
  }

  saveDebtors();
  closeModal('addModal');
  renderAll();
  updateNotifDot();
}

// ─── Delete ───
function openDeleteModal(id) {
  deletingId = id;
  const debtor = debtors.find(d => d.id === id);
  if (debtor) {
    document.getElementById('deleteMsg').textContent =
      `"${debtor.firstName} ${debtor.lastName}" ni o'chirishni xohlaysizmi? Bu amal qaytarib bo'lmaydi!`;
  }
  openModal('deleteModal');
}
function confirmDelete() {
  if (!deletingId) return;
  debtors = debtors.filter(d => d.id !== deletingId);
  saveDebtors();
  deletingId = null;
  closeModal('deleteModal');
  renderAll();
  updateNotifDot();
  showToast('Qarzdor o\'chirildi! 🗑️', 'info');
}

// ─── Render All ───
function renderAll() {
  renderDashboard();
  renderDebtorsList();
  renderHistory();
}

// ─── Notification dot ───
function updateNotifDot() {
  const dot = document.getElementById('notifDot');
  if (dot) dot.textContent = '';
}

// ─── Debt date helper ───
function setDebtDateToday() {
  const today = new Date();
  const yyyy = today.getFullYear();
  const mm   = String(today.getMonth() + 1).padStart(2, '0');
  const dd   = String(today.getDate()).padStart(2, '0');
  document.getElementById('debtDate').value = `${yyyy}-${mm}-${dd}`;
}

// ─── Phone input formatter ───
function formatPhone(input) {
  let val = input.value.replace(/\D/g, '').slice(0, 9);
  let formatted = val;
  if (val.length > 2) formatted = val.slice(0,2) + ' ' + val.slice(2);
  if (val.length > 5) formatted = val.slice(0,2) + ' ' + val.slice(2,5) + ' ' + val.slice(5);
  if (val.length > 7) formatted = val.slice(0,2) + ' ' + val.slice(2,5) + ' ' + val.slice(5,7) + ' ' + val.slice(7);
  input.value = formatted;
}

// ─── Statistics Page ───
function renderStatistics() {
  const active = debtors.filter(d => !d.paid);
  const allHistory = [...history];

  const totalDebt = active.reduce((s, d) => s + getRemainingAmount(d), 0);
  const totalCollected = allHistory.reduce((s, h) => s + (h.lastPaymentAmount || h.amount || 0), 0);
  const overdued = [];
  const avgDebt = active.length > 0 ? totalDebt / active.length : 0;

  setStatEl('statSummaryActive', active.length + ' ta');
  setStatEl('statSummaryDebt', formatAmount(totalDebt));
  setStatEl('statSummaryCollected', formatAmount(totalCollected));
  setStatEl('statSummaryOverdue', overdued.length + ' ta');
  setStatEl('statSummaryAvg', formatAmount(avgDebt));

  renderMonthlyChart(active, allHistory);
  renderStatusBreakdown(active);
  renderDurationBreakdown(active);
  renderTopDebtors(active);
  renderRecentPayments();
}

function setStatEl(id, val) {
  const el = document.getElementById(id);
  if (el) el.textContent = val;
}

function renderMonthlyChart(active, hist) {
  const canvas = document.getElementById('monthlyChart');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');

  const months = [];
  const newCounts = [];
  const paidCounts = [];
  const now = new Date();

  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const label = d.toLocaleDateString('uz-UZ', { month: 'short', year: '2-digit' });
    months.push(label);

    const newCount = [...active, ...hist].filter(d2 => {
      const c = new Date(d2.createdAt);
      return c.getMonth() === d.getMonth() && c.getFullYear() === d.getFullYear();
    }).length;
    newCounts.push(newCount);

    const paidCount = hist.filter(h => {
      const p = new Date(h.paidAt || h.createdAt);
      return p.getMonth() === d.getMonth() && p.getFullYear() === d.getFullYear();
    }).length;
    paidCounts.push(paidCount);
  }

  drawBarChart(ctx, canvas, months, newCounts, paidCounts);
}

function drawBarChart(ctx, canvas, labels, data1, data2) {
  const isDark = document.documentElement.getAttribute('data-theme') !== 'light';
  const W = canvas.width = canvas.offsetWidth;
  const H = canvas.height = 200;
  ctx.clearRect(0, 0, W, H);

  const pad = { top: 20, right: 20, bottom: 40, left: 40 };
  const chartW = W - pad.left - pad.right;
  const chartH = H - pad.top - pad.bottom;
  const maxVal = Math.max(...data1, ...data2, 1);
  const barW = chartW / (labels.length * 2.5);
  const gap = barW * 0.3;

  const textColor = isDark ? '#8896b3' : '#64748b';
  const gridColor = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)';

  for (let i = 0; i <= 4; i++) {
    const y = pad.top + chartH - (i / 4) * chartH;
    ctx.strokeStyle = gridColor;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(pad.left, y);
    ctx.lineTo(W - pad.right, y);
    ctx.stroke();
    ctx.fillStyle = textColor;
    ctx.font = '11px DM Sans, sans-serif';
    ctx.fillText(Math.round((i / 4) * maxVal), 2, y + 4);
  }

  labels.forEach((label, i) => {
    const groupW = chartW / labels.length;
    const groupX = pad.left + i * groupW + groupW / 2;

    const h1 = (data1[i] / maxVal) * chartH;
    const x1 = groupX - barW - gap / 2;
    ctx.fillStyle = '#3b82f6';
    ctx.beginPath();
    ctx.roundRect(x1, pad.top + chartH - h1, barW, h1, [4, 4, 0, 0]);
    ctx.fill();

    const h2 = (data2[i] / maxVal) * chartH;
    const x2 = groupX + gap / 2;
    ctx.fillStyle = '#10b981';
    ctx.beginPath();
    ctx.roundRect(x2, pad.top + chartH - h2, barW, h2, [4, 4, 0, 0]);
    ctx.fill();

    if (data1[i] > 0) {
      ctx.fillStyle = '#3b82f6';
      ctx.font = 'bold 11px DM Sans, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(data1[i], x1 + barW / 2, pad.top + chartH - h1 - 4);
    }
    if (data2[i] > 0) {
      ctx.fillStyle = '#10b981';
      ctx.font = 'bold 11px DM Sans, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(data2[i], x2 + barW / 2, pad.top + chartH - h2 - 4);
    }

    ctx.fillStyle = textColor;
    ctx.font = '11px DM Sans, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(label, groupX, H - 8);
  });
}

function renderStatusBreakdown(active) {
  const counts = {
    active: active.filter(d => getStatus(d) === 'active').length,
    soon: active.filter(d => getStatus(d) === 'soon').length,
    overdue: active.filter(d => getStatus(d) === 'overdue').length,
  };
  const total = active.length || 1;
  const colors = { active: '#10b981', soon: '#f59e0b', overdue: '#ef4444' };
  const labels = { active: 'Aktiv', soon: 'Yaqinlashgan', overdue: 'O\'tib ketgan' };

  const container = document.getElementById('statusBreakdown');
  if (!container) return;
  container.innerHTML = Object.entries(counts).map(([key, val]) => `
    <div class="stat-breakdown-row">
      <div class="stat-breakdown-dot" style="background:${colors[key]}"></div>
      <span>${labels[key]}</span>
      <div class="stat-breakdown-bar-wrap">
        <div class="stat-breakdown-bar" style="width:${Math.round(val/total*100)}%;background:${colors[key]}"></div>
      </div>
      <strong>${val} ta (${Math.round(val/total*100)}%)</strong>
    </div>
  `).join('');
}

function renderDurationBreakdown(active) {
  const durations = [6, 9, 12];
  const container = document.getElementById('durationBreakdown');
  if (!container) return;
  const counts = durations.map(m => active.filter(d => d.duration === m).length);
  const maxC = Math.max(...counts, 1);
  container.innerHTML = durations.map((m, i) => `
    <div class="stat-breakdown-row">
      <span style="min-width:50px">${getDurationLabel(m)}</span>
      <div class="stat-breakdown-bar-wrap">
        <div class="stat-breakdown-bar" style="width:${Math.round(counts[i]/maxC*100)}%;background:var(--accent)"></div>
      </div>
      <strong>${counts[i]} ta</strong>
    </div>
  `).join('');
}

function renderTopDebtors(active) {
  const container = document.getElementById('topDebtors');
  if (!container) return;
  const sorted = [...active].sort((a, b) => getRemainingAmount(b) - getRemainingAmount(a)).slice(0, 5);
  if (sorted.length === 0) {
    container.innerHTML = '<p style="color:var(--text-muted)">Ma\'lumot yo\'q</p>';
    return;
  }
  container.innerHTML = sorted.map((d, i) => `
    <div class="top-debtor-row">
      <span class="top-debtor-rank">${i + 1}</span>
      <div class="top-debtor-info">
        <div>${escHtml(d.firstName)} ${escHtml(d.lastName)}</div>
        <div style="font-size:12px;color:var(--text-muted)">+998${escHtml(d.phone)}</div>
      </div>
      <span class="top-debtor-amount">${formatAmount(getRemainingAmount(d))}</span>
    </div>
  `).join('');
}

function renderRecentPayments() {
  const container = document.getElementById('recentPaymentsList');
  if (!container) return;

  const allPayments = [];
  debtors.forEach(d => {
    (d.payments || []).forEach(p => {
      allPayments.push({ ...p, debtorName: `${d.firstName} ${d.lastName}`, type: 'partial' });
    });
  });
  history.slice(0, 10).forEach(h => {
    allPayments.push({
      amount: h.lastPaymentAmount || h.amount,
      date: h.paidAt,
      debtorName: `${h.firstName} ${h.lastName}`,
      type: 'full'
    });
  });

  allPayments.sort((a, b) => new Date(b.date) - new Date(a.date));
  const recent = allPayments.slice(0, 8);

  if (recent.length === 0) {
    container.innerHTML = '<p style="color:var(--text-muted)">Hali to\'lov yo\'q</p>';
    return;
  }
  container.innerHTML = recent.map(p => `
    <div class="recent-pay-row">
      <div class="recent-pay-icon ${p.type === 'full' ? 'full' : 'partial'}">
        ${p.type === 'full' ? '✅' : '💰'}
      </div>
      <div>
        <div style="font-size:13px;font-weight:500">${escHtml(p.debtorName)}</div>
        <div style="font-size:12px;color:var(--text-muted)">${formatDate(p.date)} · ${p.type === 'full' ? 'To\'liq' : 'Qisman'}</div>
      </div>
      <span style="font-weight:700;color:var(--green)">${formatAmount(p.amount)}</span>
    </div>
  `).join('');
}

// ─── Render History ───
function renderHistory() {
  const container = document.getElementById('historyList');
  const empty     = document.getElementById('historyEmpty');
  container.innerHTML = '';
  document.getElementById('historyCount').textContent = history.length + ' ta';

  if (history.length === 0) {
    empty.classList.remove('hidden');
    return;
  }
  empty.classList.add('hidden');

  const sorted = [...history].sort((a,b) => new Date(b.paidAt) - new Date(a.paidAt));
  sorted.forEach((h, i) => {
    const item = document.createElement('div');
    item.className = 'history-item';
    item.style.animationDelay = (i * 0.04) + 's';
    const isPartial = h.paymentType === 'partial';
    const badge = isPartial
      ? `<span style="background:var(--warning,#f59e0b);color:#000;font-size:10px;padding:2px 7px;border-radius:10px;font-weight:700;">YARIM</span>`
      : `<span style="background:var(--success,#10b981);color:#fff;font-size:10px;padding:2px 7px;border-radius:10px;font-weight:700;">TO'LIQ</span>`;
    const dispAmt = isPartial ? (h.lastPaymentAmount || h.amount) : h.amount;
    const amountLine = isPartial
      ? `<span style="color:var(--warning,#f59e0b);font-weight:700;">+${formatAmount(dispAmt)}</span> <span style="color:var(--text-muted);font-size:12px;">/ Qoldi: ${formatAmount(h.remainingAfter)}</span>`
      : `<span style="color:var(--success,#10b981);font-weight:700;">${formatAmount(dispAmt)}</span>`;
    item.innerHTML = `
      <div class="history-avatar">${(h.firstName || '?').charAt(0).toUpperCase()}</div>
      <div class="history-info">
        <div class="history-name">${escHtml(h.firstName)} ${escHtml(h.lastName)} ${badge}</div>
        <div class="history-date">📞 +998${escHtml(h.phone)} &nbsp;|&nbsp; 📅 ${formatDate(h.paidAt)}</div>
        ${h.note ? `<div style="font-size:12px;color:var(--text-muted);margin-top:4px;">💬 ${escHtml(h.note)}</div>` : ''}
      </div>
      <div class="history-amount">${amountLine}</div>
    `;
    container.appendChild(item);
  });
}

// ─── Export / Import ───
function exportData() {
  const data = { debtors, history, exportedAt: new Date().toISOString(), version: '1.0' };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href = url;
  a.download = `nasiyapro_${formatDateFile(new Date())}.json`;
  a.click();
  URL.revokeObjectURL(url);
  showToast('Ma\'lumotlar eksport qilindi! 💾', 'success');
}
function importData(event) {
  const file = event.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = e => {
    try {
      const data = JSON.parse(e.target.result);
      if (!Array.isArray(data.debtors)) throw new Error('Noto\'g\'ri format');
      debtors = data.debtors;
      history = data.history || [];
      saveDebtors();
      saveHistory();
      renderAll();
      updateNotifDot();
      showToast('Ma\'lumotlar import qilindi! 📥', 'success');
    } catch (err) {
      showToast('Import xatosi: ' + err.message, 'error');
    }
  };
  reader.readAsText(file);
  event.target.value = '';
}
function clearAllData() {
  if (!confirm('DIQQAT! Barcha qarzdorlar va tarix o\'chiriladi. Davom etasizmi?')) return;
  if (!confirm('So\'nggi ogohlantirish! Bu amalni qaytarib bo\'lmaydi!')) return;
  debtors = []; history = [];
  saveDebtors(); saveHistory();
  renderAll(); updateNotifDot();
  showToast('Barcha ma\'lumotlar o\'chirildi!', 'warning');
}

// ─── Modal helpers ───
function openModal(id) {
  document.getElementById(id).classList.add('open');
  document.body.style.overflow = 'hidden';
}
function closeModal(id) {
  document.getElementById(id).classList.remove('open');
  document.body.style.overflow = '';
}
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    closeModal('addModal');
    closeModal('deleteModal');
    closeModal('payModal');
    closeModal('addDebtModal');
  }
});

// ─── Utilities ───
function generateId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}
function addMonths(date, months) {
  const d = new Date(date);
  d.setMonth(d.getMonth() + months);
  return d;
}
function formatDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  return d.toLocaleDateString('uz-UZ', { day: '2-digit', month: '2-digit', year: 'numeric' });
}
function formatDateFile(d) { return d.toISOString().slice(0,10); }
function formatAmount(amount) {
  return Number(amount).toLocaleString('uz-UZ') + ' so\'m';
}
function getDurationLabel(months) {
  const labels = { 6: '6 oy', 9: '9 oy', 12: '1 yil' };
  return labels[months] || months + ' oy';
}
function escHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// ─── Demo Data ───
function seedDemoData() {
  if (debtors.length > 0) return;
  const names = [
    ['Alisher', 'Karimov'], ['Malika', 'Rahimova'], ['Bobur', 'Toshmatov'],
    ['Zulfiya', 'Umarova'], ['Jahongir', 'Nazarov'], ['Nilufar', 'Xasanova'],
  ];
  const notes = ['1L sut oldi', 'Non va yog\' oldi', 'Guruch 5kg', 'Shakar 3kg va non', 'Qand, choy', 'Tuxum va non'];
  const durations = [6, 9, 12];
  names.forEach(([fn, ln], i) => {
    const duration = durations[i % durations.length];
    const offset = i < 2 ? -10 : i < 4 ? 5 : 20;
    const createdAt = new Date(Date.now() - (i * 5 + 1) * 24 * 60 * 60 * 1000).toISOString();
    const deadline = new Date(Date.now() + offset * 24 * 60 * 60 * 1000).toISOString();
    const amount = 50000 + i * 25000 + Math.floor(Math.random() * 30000);
    const payments = i === 0 ? [{ amount: Math.round(amount * 0.3), date: new Date(Date.now() - 2 * 86400000).toISOString() }] : [];
    debtors.push({
      id: generateId(), firstName: fn, lastName: ln,
      phone: `9${String(i+1).padStart(1,'0')} ${String(i*111+234).slice(0,3)} ${String(i*22+11)} ${String(i*7+33)}`,
      amount, duration, note: notes[i], deadline, createdAt, paid: false, payments, debtAdditions: [],
    });
  });
  saveDebtors();
}

// ─── Boot ─── initApp() auth.js showApp() dan chaqiriladi
