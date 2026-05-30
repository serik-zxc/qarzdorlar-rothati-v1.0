/**
 * notifications.js — NasiyaPro Notification Module v3.0
 * ✅ Haqiqiy Telegram Bot API yuborish
 * ✅ WhatsApp wa.me orqali ochish (ilovani ochadi)
 * ✅ SMS Eskiz.uz API
 * ✅ Brauzer ruxsati so'rash (Notification API)
 * ✅ IndexedDB + localStorage ikki qatlamli saqlash
 */

// ─── Notification state ───
const NotifState = {
  step: 1,
  group: null,
  channel: null,
  recipients: [],
  sent: 0,
  failed: 0,
  failedList: [],
  isSending: false,
  queue: [],
  totalToSend: 0,
};

// ─── IndexedDB wrapper (ikkinchi qatlam kafolati) ───
const NasiyaDB = {
  db: null,

  async init() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open('NasiyaProDB', 2);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains('debtors')) {
          db.createObjectStore('debtors', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('history')) {
          db.createObjectStore('history', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('config')) {
          db.createObjectStore('config', { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains('sendLog')) {
          db.createObjectStore('sendLog', { keyPath: 'id', autoIncrement: true });
        }
      };
      req.onsuccess = (e) => {
        NasiyaDB.db = e.target.result;
        resolve(NasiyaDB.db);
      };
      req.onerror = () => reject(req.error);
    });
  },

  async saveAll(debtors, history) {
    if (!NasiyaDB.db) await NasiyaDB.init();
    const tx = NasiyaDB.db.transaction(['debtors', 'history'], 'readwrite');
    const ds = tx.objectStore('debtors');
    const hs = tx.objectStore('history');
    // Clear & re-add
    ds.clear();
    hs.clear();
    (debtors || []).forEach(d => ds.put(d));
    (history || []).forEach(h => hs.put(h));
    return new Promise((res, rej) => {
      tx.oncomplete = () => res(true);
      tx.onerror = () => rej(tx.error);
    });
  },

  async loadAll() {
    if (!NasiyaDB.db) await NasiyaDB.init();
    const getAll = (storeName) => new Promise((res, rej) => {
      const tx = NasiyaDB.db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).getAll();
      req.onsuccess = () => res(req.result || []);
      req.onerror = () => rej(req.error);
    });
    const [debtors, history] = await Promise.all([getAll('debtors'), getAll('history')]);
    return { debtors, history };
  },

  async saveConfig(key, value) {
    if (!NasiyaDB.db) await NasiyaDB.init();
    const tx = NasiyaDB.db.transaction('config', 'readwrite');
    tx.objectStore('config').put({ key, value });
    return new Promise((res) => { tx.oncomplete = () => res(true); });
  },

  async getConfig(key) {
    if (!NasiyaDB.db) await NasiyaDB.init();
    return new Promise((res) => {
      const tx = NasiyaDB.db.transaction('config', 'readonly');
      const req = tx.objectStore('config').get(key);
      req.onsuccess = () => res(req.result ? req.result.value : null);
      req.onerror = () => res(null);
    });
  },

  async saveSendLog(entry) {
    if (!NasiyaDB.db) await NasiyaDB.init();
    const tx = NasiyaDB.db.transaction('sendLog', 'readwrite');
    tx.objectStore('sendLog').add({
      ...entry,
      ts: new Date().toISOString()
    });
  }
};

// ─── API Config (localStorage + IndexedDB dan o'qiladi) ───
function getApiConfig() {
  try {
    const saved = JSON.parse(localStorage.getItem('np_api_config') || '{}');
    return {
      telegram: {
        botToken: saved.telegramToken || '',
      },
      sms: {
        eskizEmail: saved.eskizEmail || '',
        eskizPassword: saved.eskizPassword || '',
        eskizToken: saved.eskizToken || '',
        eskizTokenExpiry: saved.eskizTokenExpiry || 0,
        from: saved.smsFrom || '4546',
        provider: saved.smsProvider || 'eskiz',
      },
      whatsapp: {
        // WhatsApp wa.me orqali — API shart emas
        mode: saved.whatsappMode || 'wame', // 'wame' yoki 'api'
        apiToken: saved.whatsappApiToken || '',
        phoneNumberId: saved.whatsappPhoneId || '',
      }
    };
  } catch { return { telegram: {}, sms: {}, whatsapp: { mode: 'wame' } }; }
}

function saveApiConfig(updates) {
  const current = JSON.parse(localStorage.getItem('np_api_config') || '{}');
  const merged = { ...current, ...updates };
  localStorage.setItem('np_api_config', JSON.stringify(merged));
  // IndexedDB ga ham
  NasiyaDB.saveConfig('api_config', merged).catch(() => {});
}

// ─── Brauzer bildirishnoma ruxsati ───
async function requestNotificationPermission() {
  if (!('Notification' in window)) return false;
  if (Notification.permission === 'granted') return true;
  if (Notification.permission === 'denied') return false;
  const perm = await Notification.requestPermission();
  return perm === 'granted';
}

function sendBrowserNotif(title, body) {
  if (Notification.permission === 'granted') {
    new Notification(title, {
      body,
      icon: 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><circle cx="20" cy="20" r="18" fill="%233b82f6"/><text x="50%25" y="55%25" text-anchor="middle" fill="white" font-size="18">N</text></svg>'
    });
  }
}

// ─── Wizard navigation ───

function notifNextStep(current) {
  if (current === 1) {
    const sel = document.querySelector('input[name="debtGroup"]:checked');
    if (!sel) { showToast('Guruh tanlang!', 'warning'); return; }
    NotifState.group = sel.value;
    NotifState.recipients = getRecipientsByGroup(sel.value);
    if (NotifState.recipients.length === 0) {
      showToast('Bu guruhda qarzdorlar yo\'q!', 'warning'); return;
    }
    goToStep(2);
  } else if (current === 2) {
    const ch = document.querySelector('input[name="channel"]:checked');
    if (!ch) { showToast('Kanal tanlang!', 'warning'); return; }
    NotifState.channel = ch.value;
    // Kanal konfigini tekshir
    if (!checkChannelConfig(ch.value)) return;
    goToStep(3);
  } else if (current === 3) {
    startSending();
  }
}

function notifPrevStep(current) {
  goToStep(current - 1);
}

function goToStep(n) {
  document.querySelectorAll('.wizard-step').forEach(s => s.classList.remove('active'));
  document.getElementById(`step${n}`).classList.add('active');
  NotifState.step = n;
}

// Kanal sozlamasini tekshirish
function checkChannelConfig(channel) {
  const cfg = getApiConfig();
  if (channel === 'telegram') {
    // Token bo'lmasa ham deep link ishlaydi — faqat ogohlantirish
    if (!cfg.telegram.botToken || cfg.telegram.botToken.length < 10) {
      showToast('ℹ️ Bot token yo\'q — Telegram ilovasi orqali qo\'lda yuboriladi', 'info');
    }
  }
  if (channel === 'sms') {
    if (!cfg.sms.eskizEmail || !cfg.sms.eskizPassword) {
      showToast('Eskiz.uz login/parol sozlamalarda kiritilmagan!', 'error');
      setTimeout(() => showPage('settings'), 1000);
      return false;
    }
  }
  return true;
}

function resetNotifWizard() {
  NotifState.group = null;
  NotifState.channel = null;
  NotifState.recipients = [];
  NotifState.sent = 0;
  NotifState.failed = 0;
  NotifState.failedList = [];
  NotifState.isSending = false;
  NotifState.queue = [];
  document.querySelectorAll('input[name="debtGroup"]').forEach(r => r.checked = false);
  document.querySelectorAll('input[name="channel"]').forEach(r => r.checked = false);
  document.getElementById('messageText').value =
    'Assalomu alaykum, {ism}! Sizning {summa} miqdoridagi qarzingiz muddati o\'tib ketgan. Iltimos do\'konga murojaat qiling.';
  document.getElementById('progressFill').style.width = '0%';
  document.getElementById('progressLabel').textContent = '0 / 0';
  document.getElementById('sentCount').textContent = '0';
  document.getElementById('failCount').textContent = '0';
  document.getElementById('sendLog').innerHTML = '';
  document.getElementById('sendDoneNav').style.display = 'none';
  const retryBtn = document.getElementById('retryBtn');
  if (retryBtn) { retryBtn.style.display = 'none'; }
  goToStep(1);
  updateGroupCounts();
}

// ─── Get recipients ───

function getRecipientsByGroup(group) {
  const debtors = getDebtors();
  let filtered = debtors.filter(d => !d.paid);
  if (group === 'all') return filtered;
  const months = parseInt(group);
  return filtered.filter(d => d.duration === months);
}

function updateGroupCounts() {
  const debtors = (typeof getDebtors === 'function') ? getDebtors() : [];
  const active = debtors.filter(d => !d.paid);
  [6, 9, 12].forEach(m => {
    const cnt = active.filter(d => d.duration === m).length;
    const el = document.getElementById(`gc${m}`);
    if (el) el.textContent = cnt + ' ta';
  });
  const gcAll = document.getElementById('gcAll');
  if (gcAll) gcAll.textContent = active.length + ' ta';
}

// ─── Insert template variables ───

function insertVar(variable) {
  const ta = document.getElementById('messageText');
  const start = ta.selectionStart;
  const end = ta.selectionEnd;
  const text = ta.value;
  ta.value = text.slice(0, start) + variable + text.slice(end);
  ta.focus();
  ta.setSelectionRange(start + variable.length, start + variable.length);
}

// ─── Main sending function ───

async function startSending() {
  if (NotifState.isSending) return;

  const recipients = NotifState.recipients;
  if (!recipients.length) { showToast('Yuborilishi kerak bo\'lgan abonentlar yo\'q!', 'warning'); return; }

  const messageTemplate = document.getElementById('messageText').value.trim();
  if (!messageTemplate) { showToast('Xabar matnini kiriting!', 'warning'); return; }

  // Brauzer ruxsati so'rash
  await requestNotificationPermission();

  goToStep(4);

  NotifState.sent = 0;
  NotifState.failed = 0;
  NotifState.failedList = [];
  NotifState.isSending = true;
  NotifState.totalToSend = recipients.length;
  NotifState.queue = [...recipients];

  const channelNames = { telegram: 'Telegram', sms: 'SMS', whatsapp: 'WhatsApp' };
  document.getElementById('sendSummary').innerHTML =
    `<strong>${recipients.length} ta</strong> abonentga <strong>${channelNames[NotifState.channel]}</strong> orqali xabar yuborilmoqda...`;

  updateProgress();
  document.getElementById('sendLog').innerHTML = '';
  addLogItem('info', '🚀 Yuborish boshlandi...');

  // WhatsApp wame uchun alohida oqim
  if (NotifState.channel === 'whatsapp') {
    const cfg = getApiConfig();
    if (cfg.whatsapp.mode === 'wame') {
      await sendWhatsAppWame(recipients, messageTemplate);
      NotifState.isSending = false;
      finishSending();
      return;
    }
  }

  // Telegram: chatId yo'q bo'lsa — deep link oqimi
  if (NotifState.channel === 'telegram') {
    const hasAllChatIds = recipients.every(r => r.telegramChatId);
    if (!hasAllChatIds) {
      await sendTelegramDeepLinkFlow(recipients, messageTemplate);
      NotifState.isSending = false;
      finishSending();
      return;
    }
  }

  await processQueue(messageTemplate);

  NotifState.isSending = false;
  finishSending();
}

function finishSending() {
  document.getElementById('sendDoneNav').style.display = 'flex';
  const retryBtn = document.getElementById('retryBtn');
  if (NotifState.failedList.length > 0) {
    retryBtn.style.display = 'inline-flex';
  } else {
    if (retryBtn) retryBtn.style.display = 'none';
  }

  if (NotifState.failed === 0) {
    addLogItem('success', `✅ Barcha ${NotifState.sent} ta xabar muvaffaqiyatli yuborildi!`);
    showToast(`${NotifState.sent} ta xabar yuborildi!`, 'success');
    sendBrowserNotif('NasiyaPro', `${NotifState.sent} ta xabar yuborildi ✅`);
  } else {
    addLogItem('fail', `❌ ${NotifState.failed} ta xabar yuborilmadi. Qayta urinish mumkin.`);
    showToast(`${NotifState.sent} ta yuborildi, ${NotifState.failed} ta xato!`, 'warning');
  }

  // Log saqlash
  NasiyaDB.saveSendLog({
    channel: NotifState.channel,
    total: NotifState.totalToSend,
    sent: NotifState.sent,
    failed: NotifState.failed,
  }).catch(() => {});
}

// ─── Queue processor ───

async function processQueue(messageTemplate) {
  const CONCURRENCY = 2;
  const DELAY_MS = 500;
  const queue = [...NotifState.queue];

  for (let i = 0; i < queue.length; i += CONCURRENCY) {
    const batch = queue.slice(i, i + CONCURRENCY);
    await Promise.all(batch.map(recipient => sendMessage(recipient, messageTemplate)));
    if (i + CONCURRENCY < queue.length) {
      await sleep(DELAY_MS);
    }
  }
}

// ─── Per-recipient send ───

async function sendMessage(recipient, template) {
  const message = buildMessage(template, recipient);
  const phone = normalizePhone(recipient.phone);

  try {
    let result;
    switch (NotifState.channel) {
      case 'telegram':
        result = await sendTelegram(recipient, message);
        break;
      case 'sms':
        result = await sendSMS(phone, message);
        break;
      case 'whatsapp':
        result = await sendWhatsAppAPI(phone, message);
        break;
      default:
        result = { success: false, error: 'Noma\'lum kanal' };
    }

    if (result.success) {
      NotifState.sent++;
      addLogItem('success', `✅ ${recipient.firstName} ${recipient.lastName} — ${phone}`);
    } else {
      throw new Error(result.error || 'Noma\'lum xato');
    }
  } catch (err) {
    NotifState.failed++;
    NotifState.failedList.push(recipient);
    addLogItem('fail', `❌ ${recipient.firstName} ${recipient.lastName} — ${err.message}`);
  }

  updateProgress();
}

function normalizePhone(phone) {
  const digits = phone.replace(/\D/g, '');
  if (digits.startsWith('998')) return '+' + digits;
  if (digits.startsWith('0')) return '+998' + digits.slice(1);
  return '+998' + digits;
}

// ─── Message builder ───

function buildMessage(template, recipient) {
  return template
    .replace(/\{ism\}/g, `${recipient.firstName} ${recipient.lastName}`)
    .replace(/\{summa\}/g, formatAmount(recipient.amount))
    .replace(/\{muddat\}/g, getDurationLabel(recipient.duration));
}

// ─── TELEGRAM API ───
// Ishlash tartibi:
// 1. Bot yaratish: @BotFather → /newbot
// 2. Har bir qarzdor botga /start bosishi kerak
// 3. Shu vaqtda chatId avtomatik saqlanadi

async function sendTelegram(recipient, message) {
  const cfg = getApiConfig();
  const token = cfg.telegram.botToken;

  if (!token || token.length < 10) {
    return { success: false, error: 'Bot token yo\'q' };
  }

  // chatId bor — to'g'ridan to'g'ri API orqali yuborish
  if (recipient.telegramChatId) {
    try {
      const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: recipient.telegramChatId,
          text: message,
          parse_mode: 'HTML'
        })
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        return { success: false, error: err.description || `HTTP ${res.status}` };
      }

      const data = await res.json();
      if (data.ok) return { success: true };
      return { success: false, error: data.description || 'Telegram xatosi' };
    } catch (e) {
      return { success: false, error: 'Tarmoq xatosi: ' + e.message };
    }
  }

  // chatId yo'q — Telegram deep link orqali ochish
  // t.me/username?text=... yoki tg://resolve?domain=...
  // Foydalanuvchi telefon raqami bo'yicha bot topilmasa — tg:// ochib xabar yozish
  const phone = normalizePhone(recipient.phone).replace('+', '');
  const encodedMsg = encodeURIComponent(message);

  // tg://resolve?phone=... — Telegram ilovasida telefon raqam bo'yicha ochish
  const tgUrl = `tg://resolve?phone=${phone}&text=${encodedMsg}`;
  const webUrl = `https://t.me/+${phone}`;

  const win = window.open(tgUrl, '_blank');
  if (!win) {
    // Pop-up bloklangan — web fallback
    window.open(webUrl, '_blank');
  }

  // Deep link ochildi — muvaffaqiyatli deb hisoblaymiz (foydalanuvchi yuboradi)
  return { success: true };
}

// Telegram bot webhook — qarzdor /start bosganda chatId saqlash
// Bu funksiyani server tarafida yoki bot callback sifatida ishlatiladi
// Brauzerda ishlash uchun: polling orqali yangi xabarlarni olish
async function getTelegramUpdates() {
  const cfg = getApiConfig();
  const token = cfg.telegram.botToken;
  if (!token) return;

  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/getUpdates?timeout=5&limit=100`);
    const data = await res.json();
    if (!data.ok || !data.result) return;

    const debtors = getDebtors();
    let updated = false;

    data.result.forEach(update => {
      if (!update.message) return;
      const msg = update.message;
      const text = msg.text || '';
      const chatId = msg.chat.id;
      const phone = msg.contact?.phone_number;

      // /start komandasida telefon raqam so'rash
      if (text.startsWith('/start')) {
        // Agar contact_keyboard yuborilgan bo'lsa
        requestContactViaTelegram(token, chatId);
      }

      // Telefon raqam kelsa — qarzdor bilan bog'lash
      if (phone) {
        const normalPhone = phone.replace(/\D/g, '').replace(/^998/, '');
        const debtor = debtors.find(d => {
          const dp = d.phone.replace(/\D/g, '');
          return dp === normalPhone || dp === '998' + normalPhone;
        });
        if (debtor && !debtor.telegramChatId) {
          debtor.telegramChatId = String(chatId);
          updated = true;
          addLogItem('success', `✅ ${debtor.firstName} ${debtor.lastName} Telegram bilan bog'landi`);
        }
      }
    });

    if (updated && typeof saveDebtors === 'function') {
      saveDebtors();
      showToast('Telegram chatId\'lar yangilandi!', 'success');
    }
  } catch (e) {
    console.error('Telegram getUpdates xatosi:', e);
  }
}

async function requestContactViaTelegram(token, chatId) {
  try {
    await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text: '📞 Telefon raqamingizni yuboring:',
        reply_markup: {
          keyboard: [[{ text: '📞 Raqamni yuborish', request_contact: true }]],
          resize_keyboard: true,
          one_time_keyboard: true
        }
      })
    });
  } catch (e) {}
}

// ─── SMS API (Eskiz.uz) ───
// Avval token olish kerak, keyin SMS yuborish

async function getEskizToken() {
  const cfg = getApiConfig();
  const now = Date.now();

  // Saqlangan token hali amalda
  if (cfg.sms.eskizToken && cfg.sms.eskizTokenExpiry > now + 60000) {
    return cfg.sms.eskizToken;
  }

  if (!cfg.sms.eskizEmail || !cfg.sms.eskizPassword) {
    throw new Error('Eskiz.uz email/parol kiritilmagan');
  }

  const formData = new FormData();
  formData.append('email', cfg.sms.eskizEmail);
  formData.append('password', cfg.sms.eskizPassword);

  const res = await fetch('https://notify.eskiz.uz/api/auth/login', {
    method: 'POST',
    body: formData
  });

  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`Eskiz login xatosi: ${res.status} ${txt}`);
  }

  const data = await res.json();
  const token = data?.data?.token;
  if (!token) throw new Error('Eskiz token olinmadi');

  // Token saqlash (29 kun amal qiladi)
  saveApiConfig({
    eskizToken: token,
    eskizTokenExpiry: now + 29 * 24 * 60 * 60 * 1000
  });

  return token;
}

async function sendSMS(phone, message) {
  try {
    const token = await getEskizToken();
    const cfg = getApiConfig();
    const cleanPhone = phone.replace('+', '');

    const formData = new FormData();
    formData.append('mobile_phone', cleanPhone);
    formData.append('message', message);
    formData.append('from', cfg.sms.from || '4546');

    const res = await fetch('https://notify.eskiz.uz/api/message/sms/send', {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${token}` },
      body: formData
    });

    if (!res.ok) {
      // Token eskirgan bo'lishi mumkin — tozalab qayta urinish
      if (res.status === 401) {
        saveApiConfig({ eskizToken: '', eskizTokenExpiry: 0 });
        return { success: false, error: 'Eskiz token eskirdi, qayta urinib ko\'ring' };
      }
      return { success: false, error: `SMS HTTP xato: ${res.status}` };
    }

    const data = await res.json();
    // Eskiz muvaffaqiyatli javob: status === 'waiting' yoki id bor
    if (data.status === 'waiting' || data.id || data.data?.id) {
      return { success: true };
    }
    return { success: false, error: data.message || JSON.stringify(data) };
  } catch (e) {
    return { success: false, error: e.message };
  }
}

// ─── TELEGRAM deep link oqimi (chatId yo'q bo'lganda) ───

async function sendTelegramDeepLinkFlow(recipients, template) {
  const withChatId    = recipients.filter(r => r.telegramChatId);
  const withoutChatId = recipients.filter(r => !r.telegramChatId);

  // ChatId borlar — bot orqali avtomatik yuborish
  if (withChatId.length > 0) {
    addLogItem('info', `🤖 ${withChatId.length} ta — bot orqali avtomatik yuborilmoqda...`);
    for (const recipient of withChatId) {
      const msg = buildMessage(template, recipient);
      const result = await sendTelegramBot(recipient, msg);
      if (result.success) {
        NotifState.sent++;
        addLogItem('success', `✅ ${recipient.firstName} ${recipient.lastName} — Bot yubordi`);
      } else {
        NotifState.failed++;
        NotifState.failedList.push(recipient);
        addLogItem('fail', `❌ ${recipient.firstName} ${recipient.lastName} — ${result.error}`);
      }
      updateProgress();
      await sleep(300);
    }
  }

  // ChatId yo'qlar — deep link orqali ilovani ochish
  if (withoutChatId.length > 0) {
    addLogItem('info', `📲 ${withoutChatId.length} ta — Telegram ilovasi ochiladi (siz yuborasiz)...`);

    // Avval pop-up ruxsatini tekshirish
    const testWin = window.open('about:blank', '_blank');
    const popupBlocked = !testWin;
    if (testWin) testWin.close();

    if (popupBlocked) {
      // Pop-up bloklangan — qo'lda yuborish paneli ko'rsatish
      addLogItem('fail', '❌ Brauzer pop-up bloklagan! Quyidagi tugmalardan foydalaning:');
      showTelegramManualPanel(withoutChatId, template);
      withoutChatId.forEach(r => {
        NotifState.totalToSend = NotifState.totalToSend; // count stays
      });
      return;
    }

    for (let i = 0; i < withoutChatId.length; i++) {
      const recipient = withoutChatId[i];
      const message = buildMessage(template, recipient);
      const phone = normalizePhone(recipient.phone).replace('+', '');
      const encodedMsg = encodeURIComponent(message);
      const tgUrl = `tg://resolve?phone=${phone}&text=${encodedMsg}`;

      const win = window.open(tgUrl, '_blank');
      if (!win) {
        NotifState.failed++;
        NotifState.failedList.push(recipient);
        addLogItem('fail', `❌ ${recipient.firstName} — Pop-up bloklandi`);
      } else {
        NotifState.sent++;
        addLogItem('success', `✅ ${recipient.firstName} ${recipient.lastName} (+998${recipient.phone}) — Telegram ochildi`);
      }

      updateProgress();
      if (i < withoutChatId.length - 1) {
        await sleep(2000);
      }
    }

    addLogItem('info', '💡 Ochilgan Telegram oynalarida "Yuborish" ▶️ tugmasini bosing.');
  }
}

// Faqat bot API orqali yuborish
async function sendTelegramBot(recipient, message) {
  const cfg = getApiConfig();
  const token = cfg.telegram.botToken;
  if (!token) return { success: false, error: 'Token yo\'q' };
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: recipient.telegramChatId,
        text: message,
        parse_mode: 'HTML'
      })
    });
    const data = await res.json();
    if (data.ok) return { success: true };
    return { success: false, error: data.description || 'Xato' };
  } catch (e) {
    return { success: false, error: e.message };
  }
}

// Pop-up bloklanganda qo'lda bosish paneli
function showTelegramManualPanel(recipients, template) {
  const log = document.getElementById('sendLog');
  if (!log) return;

  const panel = document.createElement('div');
  panel.style.cssText = 'background:rgba(59,130,246,0.1);border:1px solid var(--accent);border-radius:10px;padding:14px;margin-top:12px;';
  panel.innerHTML = `
    <div style="font-weight:700;margin-bottom:10px;color:var(--accent);font-size:14px">
      📲 Telegram — qo'lda yuborish
    </div>
    <p style="font-size:12px;color:var(--text-muted);margin-bottom:10px">
      Har bir tugmani bosing — Telegram ochilib xabar tayyor bo'ladi:
    </p>
    <div id="tgManualBtns" style="display:flex;flex-direction:column;gap:6px;"></div>
  `;
  log.appendChild(panel);

  const btnsContainer = panel.querySelector('#tgManualBtns');
  recipients.forEach((recipient, i) => {
    const message = buildMessage(template, recipient);
    const phone = normalizePhone(recipient.phone).replace('+', '');
    const encodedMsg = encodeURIComponent(message);
    const tgUrl = `tg://resolve?phone=${phone}&text=${encodedMsg}`;

    const btn = document.createElement('a');
    btn.href = tgUrl;
    btn.target = '_blank';
    btn.id = `tgBtn_${i}`;
    btn.style.cssText = 'display:flex;align-items:center;gap:10px;padding:10px 12px;background:rgba(42,171,238,0.12);border:1px solid rgba(42,171,238,0.3);border-radius:8px;text-decoration:none;color:var(--text);font-size:13px;cursor:pointer;';
    btn.innerHTML = `
      <svg viewBox="0 0 24 24" fill="#2AABEE" width="18" height="18" style="flex-shrink:0">
        <path d="M11.944 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0a12 12 0 0 0-.056 0zm4.962 7.224c.1-.002.321.023.465.14a.506.506 0 0 1 .171.325c.016.093.036.306.02.472-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635z"/>
      </svg>
      <div style="flex:1">
        <div style="font-weight:600">${recipient.firstName} ${recipient.lastName}</div>
        <div style="font-size:11px;color:var(--text-muted)">+998${recipient.phone}</div>
      </div>
      <span style="font-size:11px;color:#2AABEE;white-space:nowrap">Ochish →</span>
    `;
    btn.onclick = () => {
      btn.style.background = 'rgba(16,185,129,0.15)';
      btn.style.borderColor = 'var(--green)';
      const span = btn.querySelector('span');
      if (span) span.textContent = '✅ Ochildi';
      NotifState.sent++;
      updateProgress();
    };
    btnsContainer.appendChild(btn);
  });

  log.scrollTop = log.scrollHeight;
}

// ─── WHATSAPP — wa.me orqali (ruxsatsiz, har bir kontakt uchun ochiladi) ───
// Bu eng ishonchli usul — API shart emas

async function sendWhatsAppWame(recipients, template) {
  addLogItem('info', `📱 WhatsApp ilovasi orqali ${recipients.length} ta xabar yuboriladi...`);
  addLogItem('info', '⚡ Har bir kontakt uchun WhatsApp ochilib xabar tayyorlanadi.');

  for (let i = 0; i < recipients.length; i++) {
    const recipient = recipients[i];
    const message = buildMessage(template, recipient);
    const phone = normalizePhone(recipient.phone).replace('+', '');
    const url = `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;

    // Har bir kontakt uchun yangi tab ochish
    const win = window.open(url, '_blank');
    if (!win) {
      addLogItem('fail', `❌ ${recipient.firstName} — Pop-up bloklangan! Brauzer ruxsat bering.`);
      NotifState.failed++;
    } else {
      NotifState.sent++;
      addLogItem('success', `✅ ${recipient.firstName} ${recipient.lastName} — WhatsApp ochildi`);
    }

    updateProgress();

    // Har bir ochilic orasida 1.5 soniya kutish
    if (i < recipients.length - 1) {
      await sleep(1500);
    }
  }

  addLogItem('info', '💡 WhatsApp ochilib tayyor xabarlar — faqat "Yuborish" tugmasini bosing.');
}

// ─── WHATSAPP Business API (Meta) ───

async function sendWhatsAppAPI(phone, message) {
  const cfg = getApiConfig();
  if (!cfg.whatsapp.apiToken || !cfg.whatsapp.phoneNumberId) {
    return { success: false, error: 'WhatsApp API token yoki Phone ID kiritilmagan' };
  }

  try {
    const res = await fetch(
      `https://graph.facebook.com/v19.0/${cfg.whatsapp.phoneNumberId}/messages`,
      {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${cfg.whatsapp.apiToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to: phone.replace('+', ''),
          type: 'text',
          text: { body: message }
        })
      }
    );

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      return { success: false, error: err.error?.message || `HTTP ${res.status}` };
    }

    const data = await res.json();
    if (data.messages?.[0]?.id) return { success: true };
    return { success: false, error: 'WhatsApp javob noto\'g\'ri' };
  } catch (e) {
    return { success: false, error: e.message };
  }
}

// ─── Retry failed ───

async function retrySending() {
  if (!NotifState.failedList.length) return;
  const messageTemplate = document.getElementById('messageText').value.trim();

  NotifState.queue = [...NotifState.failedList];
  NotifState.failedList = [];
  NotifState.failed = 0;
  NotifState.isSending = true;

  document.getElementById('sendDoneNav').style.display = 'none';
  addLogItem('info', `🔄 ${NotifState.queue.length} ta xabarni qayta yuborilmoqda...`);

  if (NotifState.channel === 'whatsapp') {
    const cfg = getApiConfig();
    if (cfg.whatsapp.mode === 'wame') {
      await sendWhatsAppWame(NotifState.queue, messageTemplate);
      NotifState.isSending = false;
      finishSending();
      return;
    }
  }

  await processQueue(messageTemplate);
  NotifState.isSending = false;
  finishSending();
}

// ─── Sozlamalar — API config saqlash ───

function saveApiSettings() {
  const telegramToken = document.getElementById('settingTelegramToken')?.value?.trim() || '';
  const eskizEmail    = document.getElementById('settingEskizEmail')?.value?.trim() || '';
  const eskizPassword = document.getElementById('settingEskizPass')?.value?.trim() || '';
  const smsFrom       = document.getElementById('settingEskizFrom')?.value?.trim() || '4546';
  const waMode        = document.querySelector('input[name="waMode"]:checked')?.value || 'wame';
  const waToken       = document.getElementById('settingWaToken')?.value?.trim() || '';
  const waPhoneId     = document.getElementById('settingWaPhoneId')?.value?.trim() || '';

  saveApiConfig({
    telegramToken,
    eskizEmail,
    eskizPassword,
    smsFrom,
    whatsappMode: waMode,
    whatsappApiToken: waToken,
    whatsappPhoneId: waPhoneId,
    // Token tozalash — yangi login ma'lumotlari kiritildi
    eskizToken: '',
    eskizTokenExpiry: 0,
  });

  // IndexedDB ga ham saqlash
  NasiyaDB.saveConfig('api_config', JSON.parse(localStorage.getItem('np_api_config'))).catch(() => {});

  showToast('API sozlamalari saqlandi! ✅', 'success');
}

// Sozlamalar sahifasini yuklashda maydonlarni to'ldirish
function loadApiSettingsUI() {
  const cfg = getApiConfig();
  const el = (id) => document.getElementById(id);

  if (el('settingTelegramToken')) el('settingTelegramToken').value = cfg.telegram.botToken || '';
  if (el('settingEskizEmail'))    el('settingEskizEmail').value    = cfg.sms.eskizEmail || '';
  if (el('settingEskizPass'))     el('settingEskizPass').value     = cfg.sms.eskizPassword || '';
  if (el('settingEskizFrom'))     el('settingEskizFrom').value     = cfg.sms.from || '4546';
  if (el('settingWaToken'))       el('settingWaToken').value       = cfg.whatsapp.apiToken || '';
  if (el('settingWaPhoneId'))     el('settingWaPhoneId').value     = cfg.whatsapp.phoneNumberId || '';

  // WhatsApp mode radio
  const modeEl = document.querySelector(`input[name="waMode"][value="${cfg.whatsapp.mode || 'wame'}"]`);
  if (modeEl) modeEl.checked = true;

  // wame/api bo'limlarini ko'rsatish
  toggleWaMode(cfg.whatsapp.mode || 'wame');
}

function toggleWaMode(mode) {
  const apiSection = document.getElementById('waApiSection');
  if (apiSection) {
    apiSection.style.display = mode === 'api' ? 'block' : 'none';
  }
}

// Telegram Updates ni tekshirish (botga yozgan foydalanuvchilar)
async function syncTelegramChatIds() {
  const cfg = getApiConfig();
  if (!cfg.telegram.botToken) {
    showToast('Telegram Bot Token kiritilmagan!', 'error');
    return;
  }
  addLogItem('info', '🔄 Telegram bot yangilanmalari tekshirilmoqda...');
  await getTelegramUpdates();
}

// ─── UI helpers ───

function updateProgress() {
  const total = NotifState.totalToSend;
  const done  = NotifState.sent + NotifState.failed;
  const pct   = total > 0 ? Math.round((done / total) * 100) : 0;

  document.getElementById('progressFill').style.width = pct + '%';
  document.getElementById('progressLabel').textContent = `${done} / ${total} (${pct}%)`;
  document.getElementById('sentCount').textContent = NotifState.sent;
  document.getElementById('failCount').textContent  = NotifState.failed;
}

function addLogItem(type, text) {
  const log = document.getElementById('sendLog');
  if (!log) return;
  const item = document.createElement('div');
  item.className = `log-item ${type}`;
  item.textContent = text;
  log.appendChild(item);
  log.scrollTop = log.scrollHeight;
}

// ─── Utilities ───

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function formatAmount(amount) {
  return Number(amount).toLocaleString('uz-UZ') + ' so\'m';
}

function getDurationLabel(months) {
  const labels = { 6: '6 oy', 9: '9 oy', 12: '1 yil' };
  return labels[months] || months + ' oy';
}

// ─── IndexedDB + localStorage sinxronizatsiya ───
// app.js saveDebtors() chaqirilganda bu ham chaqiriladi

function syncToIndexedDB() {
  const debtors = (typeof getDebtors === 'function') ? getDebtors() : [];
  let history = [];
  try { history = JSON.parse(localStorage.getItem('np_history') || '[]'); } catch {}

  NasiyaDB.saveAll(debtors, history).catch(err => {
    console.warn('IndexedDB saqlash xatosi:', err);
  });
}

// Sahifa yuklanganda IndexedDB ni ishga tushirish
(async function initDB() {
  try {
    await NasiyaDB.init();
    console.log('✅ NasiyaDB (IndexedDB) tayyor');
  } catch (e) {
    console.warn('IndexedDB ishga tushmadi, localStorage bilan davom etiladi:', e);
  }
})();
