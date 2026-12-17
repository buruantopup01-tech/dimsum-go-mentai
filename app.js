import {
  loadState,
  saveState,
  resetState,
  getCloudConfig,
  saveCloudConfig,
  generateUniqueId
} from './db.js';

const ENTRY = document.body.dataset.entry || 'customer';
const STAFF_SESSION_KEY = 'dimsum_staff_session_v1';
const CUST_SESSION_KEY = 'dimsum_customer_session_v1';
const MY_ORDERS_KEY = 'dimsum_my_order_ids_v1';

let appState = null;
let currentRole = ENTRY === 'staff' ? 'locked' : 'customer';
let unlocked = { adminBranch: null, isOwner: false };
let activeAdminTab = 'orders';
let activeAdminOrdersFilter = 'all';
let activeAdminOrderSearch = '';
let activeAdminStockFilter = 'all';
let activeOwnerTab = 'overview';
let showAllOwnerReviews = false;
let activePromoCode = '';
let activeCustomerPage = 'katalog';
let activeCategory = 'all';
let selectedCustomerBranch = '';
const selectedVariants = {};
let pickupState = { mode: 'now', label: 'Diambil Sekarang' };
let cart = [];
let myOrderIds = new Set();
let showAllCustomerHistory = false;
let pendingOrderForRating = null;
let selectedRatingStars = 5;
let pendingBomOrderId = null;
let pendingPoTarget = null;
let pendingReceiptPoNo = null;
let pendingReturDraft = null;
let lastSyncState = { mode: 'local', syncError: null, conflict: false };
let toastTimer = null;
let toastHideTimer = null;
const modalCloseTimers = new Map();
const rollRafs = new WeakMap();
let starPopTimer = null;
let pickupHideTimer = null;
let lastFocusedBeforeModal = null;
let lastFocusedBeforeDrawer = null;

const $ = (id) => document.getElementById(id);

const prefersReducedMotion = () =>
  typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

function updateRollingNumber(el, nextStr) {
  if (!el) return;
  const val = String(nextStr ?? '');
  const prev = el.dataset.rollVal;

  const prevRaf = rollRafs.get(el);
  if (prevRaf) {
    cancelAnimationFrame(prevRaf);
    rollRafs.delete(el);
  }

  if (prev === undefined) {
    el.dataset.rollVal = val;
    el.textContent = val;
    el.removeAttribute('aria-label');
    return;
  }
  if (prev === val) return;

  el.dataset.rollVal = val;
  if (prefersReducedMotion() || !/\d/.test(val)) {
    el.textContent = val;
    el.removeAttribute('aria-label');
    return;
  }

  const prevDigits = [...prev].filter((c) => c >= '0' && c <= '9');
  const nextChars = [...val];
  const nextDigitCount = nextChars.filter((c) => c >= '0' && c <= '9').length;
  let digitIdx = 0;

  const wrap = document.createElement('span');
  wrap.className = 'roll-wrap';
  wrap.setAttribute('aria-hidden', 'true');

  const animTracks = [];
  for (const ch of nextChars) {
    if (ch >= '0' && ch <= '9') {
      const toDigit = Number(ch);
      const prevIdx = digitIdx - (nextDigitCount - prevDigits.length);
      const fromDigit = prevIdx >= 0 ? Number(prevDigits[prevIdx]) : 0;
      digitIdx += 1;

      const slot = document.createElement('span');
      slot.className = 'roll-slot';
      const track = document.createElement('span');
      track.className = 'roll-track';
      track.style.transition = 'none';
      track.style.transform = `translateY(-${fromDigit * 10}%)`;

      for (let d = 0; d <= 9; d++) {
        const digitEl = document.createElement('span');
        digitEl.className = 'roll-digit';
        digitEl.textContent = String(d);
        track.appendChild(digitEl);
      }
      slot.appendChild(track);
      wrap.appendChild(slot);
      if (fromDigit !== toDigit) {
        animTracks.push({ track, toDigit });
      }
    } else {
      const span = document.createElement('span');
      span.textContent = ch === ' ' ? '\u00A0' : ch;
      wrap.appendChild(span);
    }
  }

  el.setAttribute('aria-label', val);
  el.replaceChildren(wrap);

  if (animTracks.length > 0) {
    void wrap.offsetHeight;
    const rafId = requestAnimationFrame(() => {
      rollRafs.delete(el);
      for (const { track, toDigit } of animTracks) {
        track.style.transition = '';
        track.style.transform = `translateY(-${toDigit * 10}%)`;
      }
    });
    rollRafs.set(el, rafId);
  }
}

function updateRollingMoney(el, amount, prefix = '') {
  updateRollingNumber(el, `${prefix}${fmtRp(amount)}`);
}

function uid(prefix) {
  return generateUniqueId(prefix);
}

function discountedUnitPrice(price, discPct) {
  const p = Math.max(0, Number(price) || 0);
  const d = Math.min(90, Math.max(0, Number(discPct) || 0));
  return Math.round(p * (1 - d / 100));
}

function computeCartTotals(items, discPct) {
  const subtotal = items.reduce((s, c) => s + (Number(c.price) || 0) * (Number(c.qty) || 0), 0);
  const total = items.reduce((s, c) => s + discountedUnitPrice(c.price, discPct) * (Number(c.qty) || 0), 0);
  const itemCount = items.reduce((s, c) => s + (Number(c.qty) || 0), 0);
  return { subtotal, discountAmt: Math.max(0, subtotal - total), total, itemCount };
}

function stockStatusBadgeHtml(qty, safety) {
  return Number(qty) <= Number(safety)
    ? `<span class="badge badge-rose">Kritis (Order PO)</span>`
    : `<span class="badge badge-emerald">Aman</span>`;
}

function isValidWaNumber(raw) {
  const digits = String(raw || '').trim().replace(/[\s\-()+]/g, '');
  if (!/^(0|62)[0-9]{8,14}$/.test(digits)) return false;
  const body = digits.startsWith('62') ? digits.slice(2) : digits.slice(1);
  if (!body || /^0+$/.test(body) || /^(\d)\1+$/.test(body)) return false;
  return true;
}

function safeStorageGet(store, key) {
  try {
    return store.getItem(key);
  } catch (_) {
    return null;
  }
}

function safeStorageSet(store, key, val) {
  try {
    store.setItem(key, val);
  } catch (_) {}
}

function safeStorageRemove(store, key) {
  try {
    store.removeItem(key);
  } catch (_) {}
}

function saveStaffSession() {
  if (ENTRY !== 'staff') return;
  if (!unlocked.adminBranch && !unlocked.isOwner) {
    safeStorageRemove(sessionStorage, STAFF_SESSION_KEY);
    return;
  }
  safeStorageSet(sessionStorage, STAFF_SESSION_KEY, JSON.stringify({
    currentRole,
    adminBranch: unlocked.adminBranch,
    isOwner: Boolean(unlocked.isOwner)
  }));
}

function restoreStaffSession() {
  if (ENTRY !== 'staff') return;
  const raw = safeStorageGet(sessionStorage, STAFF_SESSION_KEY);
  if (!raw) return;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return;
    const isOwner = Boolean(parsed.isOwner);
    const adminBranch = parsed.adminBranch ? String(parsed.adminBranch) : null;
    if (!isOwner && !adminBranch) return;
    unlocked = { adminBranch, isOwner };
    ensureValidBranches();
    currentRole = (parsed.currentRole === 'owner' && isOwner) ? 'owner' : 'admin';
  } catch (_) {}
}

function saveCustomerSession() {
  if (ENTRY !== 'customer') return;
  safeStorageSet(localStorage, CUST_SESSION_KEY, JSON.stringify({
    activePromoCode,
    selectedCustomerBranch,
    pickupState,
    cart,
    selectedVariants,
    customerName: $('custNameInput')?.value || '',
    whatsapp: $('custWaInput')?.value || ''
  }));
}

function restoreCustomerSession() {
  if (ENTRY !== 'customer') return;
  try {
    const ids = JSON.parse(safeStorageGet(localStorage, MY_ORDERS_KEY) || '[]');
    if (Array.isArray(ids)) myOrderIds = new Set(ids.map(String));
  } catch (_) {}

  const raw = safeStorageGet(localStorage, CUST_SESSION_KEY);
  if (!raw) return;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return;
    if (typeof parsed.activePromoCode === 'string') activePromoCode = parsed.activePromoCode.trim().toUpperCase();
    if (typeof parsed.selectedCustomerBranch === 'string') selectedCustomerBranch = parsed.selectedCustomerBranch;
    if (parsed.pickupState && typeof parsed.pickupState === 'object' && parsed.pickupState.label) {
      pickupState = {
        mode: parsed.pickupState.mode === 'schedule' ? 'schedule' : 'now',
        label: String(parsed.pickupState.label)
      };
    }
    if (parsed.selectedVariants && typeof parsed.selectedVariants === 'object') {
      for (const [k, v] of Object.entries(parsed.selectedVariants)) {
        if (typeof v === 'string') selectedVariants[k] = v;
      }
    }
    if (Array.isArray(parsed.cart)) {
      const byId = new Map((appState?.products || []).map((p) => [p.id, p]));
      cart = parsed.cart
        .filter((c) => c && byId.has(Number(c.productId)) && Number(c.qty) > 0)
        .map((c) => {
          const prod = byId.get(Number(c.productId));
          const variant = typeof c.variant === 'string' ? c.variant : '';
          return {
            productId: prod.id,
            ...(variant ? { variant } : {}),
            name: variant ? `${prod.name} (${variant})` : prod.name,
            price: prod.price,
            qty: Math.max(1, Math.round(Number(c.qty)))
          };
        });
    }
    if ($('custNameInput') && typeof parsed.customerName === 'string') {
      $('custNameInput').value = parsed.customerName;
    }
    if ($('custWaInput') && typeof parsed.whatsapp === 'string') {
      $('custWaInput').value = parsed.whatsapp;
    }
  } catch (_) {}
}

function recordMyOrderId(orderId) {
  if (!orderId) return;
  myOrderIds.add(String(orderId));
  safeStorageSet(localStorage, MY_ORDERS_KEY, JSON.stringify([...myOrderIds].slice(-100)));
}

function esc(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function fmtRp(n) {
  return 'Rp ' + Math.round(Number(n) || 0).toLocaleString('id-ID');
}

function dismissToast(immediate = false) {
  const el = $('toast');
  if (!el) return;
  clearTimeout(toastTimer);
  clearTimeout(toastHideTimer);
  el.classList.remove('is-dragging');
  delete el.dataset.open;

  const finish = () => {
    clearTimeout(toastHideTimer);
    if (el.dataset.open === 'true') return;
    el.style.transform = '';
    el.style.opacity = '';
    el.classList.add('hidden');
  };

  if (immediate) {
    finish();
    return;
  }

  const onEnd = (e) => {
    if (e.target !== el) return;
    el.removeEventListener('transitionend', onEnd);
    finish();
  };
  el.addEventListener('transitionend', onEnd);
  toastHideTimer = setTimeout(() => {
    el.removeEventListener('transitionend', onEnd);
    finish();
  }, prefersReducedMotion() ? 150 : 320);
}

function scheduleToastDismiss() {
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => dismissToast(), 3600);
}

function showToast(msg) {
  const el = $('toast');
  if (!el) return;
  clearTimeout(toastTimer);
  clearTimeout(toastHideTimer);
  el.classList.remove('is-dragging');
  el.style.transform = '';
  el.style.opacity = '';
  el.textContent = msg;
  if (el.classList.contains('hidden')) {
    el.classList.remove('hidden');
    void el.offsetWidth;
  }
  el.dataset.open = 'true';
  scheduleToastDismiss();
}

function syncBackgroundInert() {
  const anyModalOpen = Boolean(document.querySelector('.modal-backdrop[data-open="true"]'));
  const drawerOpen = $('cartPanel')?.dataset.drawerOpen === 'true';
  const topbar = document.querySelector('header.topbar');
  const offlineBanner = $('offlineBanner');
  const main = $('mainContent');
  if (topbar) topbar.inert = anyModalOpen || drawerOpen;
  if (offlineBanner) offlineBanner.inert = anyModalOpen || drawerOpen;
  if (main) main.inert = anyModalOpen;
}

function restoreFocusAfterModals() {
  if (document.querySelector('.modal-backdrop[data-open="true"]')) return;
  if (lastFocusedBeforeModal?.isConnected && typeof lastFocusedBeforeModal.focus === 'function') {
    lastFocusedBeforeModal.focus({ preventScroll: true });
  } else if (lastFocusedBeforeModal) {
    $('mainContent')?.focus({ preventScroll: true });
  }
  lastFocusedBeforeModal = null;
}

function openModal(modalId, focusSelector) {
  const modal = $(modalId);
  if (!modal) return;
  clearTimeout(modalCloseTimers.get(modalId));

  // Finish any lingering closing modal cleanly so backdrops never stack blur
  document.querySelectorAll('.modal-backdrop[data-closing="true"]').forEach((other) => {
    if (other === modal) return;
    clearTimeout(modalCloseTimers.get(other.id));
    delete other.dataset.closing;
    other.classList.add('hidden');
  });

  if (!document.querySelector('.modal-backdrop[data-open="true"]') && !lastFocusedBeforeModal) {
    lastFocusedBeforeModal = document.activeElement;
  }

  delete modal.dataset.closing;
  const wasHidden = modal.classList.contains('hidden');
  if (wasHidden) {
    modal.classList.remove('hidden');
  }
  if (modal.dataset.open !== 'true') {
    if (wasHidden) void modal.offsetWidth;
    modal.dataset.open = 'true';
  }
  syncBackgroundInert();

  const target = focusSelector
    ? modal.querySelector(focusSelector)
    : modal.querySelector('input, select, button, textarea');
  if (target) setTimeout(() => target.focus({ preventScroll: true }), 16);
}

function closeModal(modalId, { immediate = false } = {}) {
  const modal = $(modalId);
  if (!modal) return;
  clearTimeout(modalCloseTimers.get(modalId));

  const isOpenOrClosing = modal.dataset.open === 'true' || modal.dataset.closing === 'true' || !modal.classList.contains('hidden');
  if (!isOpenOrClosing) return;

  delete modal.dataset.open;
  syncBackgroundInert();

  const finishClose = () => {
    clearTimeout(modalCloseTimers.get(modalId));
    modalCloseTimers.delete(modalId);
    if (modal.dataset.open === 'true') return;
    delete modal.dataset.closing;
    modal.classList.add('hidden');
    syncBackgroundInert();
    restoreFocusAfterModals();
  };

  if (immediate || document.body.classList.contains('modal-switching')) {
    finishClose();
    return;
  }

  modal.dataset.closing = 'true';
  const onEnd = (e) => {
    if (e.target !== modal && !e.target.classList.contains('modal-card')) return;
    modal.removeEventListener('transitionend', onEnd);
    finishClose();
  };
  modal.addEventListener('transitionend', onEnd);
  modalCloseTimers.set(modalId, setTimeout(() => {
    modal.removeEventListener('transitionend', onEnd);
    finishClose();
  }, prefersReducedMotion() ? 150 : 280));
}

function updateOfflineBanner() {
  const banner = $('offlineBanner');
  if (!banner) return;
  const isOffline = !navigator.onLine;
  const isCloudIssue = lastSyncState.mode === 'local-fallback' || Boolean(lastSyncState.conflict);
  banner.classList.toggle('hidden', !isOffline && !isCloudIssue);
  const textEl = banner.querySelector('.alert-box span');
  if (!textEl) return;
  if (isOffline) {
    textEl.innerHTML = ENTRY === 'customer'
      ? '<strong>Mode offline aktif:</strong> Katalog dapat dilihat, namun pengiriman pesanan membutuhkan koneksi internet.'
      : '<strong>Mode offline aktif:</strong> Perubahan lokal disimpan di perangkat ini.';
  } else if (lastSyncState.conflict) {
    textEl.innerHTML = `<strong>Konflik sinkronisasi cloud:</strong> ${esc(lastSyncState.syncError || 'Perubahan lokal dipertahankan agar tidak menimpa data perangkat lain.')}`;
  } else if (lastSyncState.mode === 'local-fallback') {
    textEl.innerHTML = `<strong>Sinkronisasi cloud gagal (${esc(lastSyncState.syncError || 'offline')}):</strong> Data sementara disimpan secara lokal.`;
  }
}

function updateSyncBadge(mode, syncError, conflict = false) {
  lastSyncState = { mode, syncError, conflict: Boolean(conflict) };
  const b = $('syncBadge');
  if (b) {
    b.className = 'meta-status';
    if (mode === 'cloud') {
      b.innerHTML = '<span class="status-dot ok" aria-hidden="true"></span>Cloud Sync Aktif';
      b.title = '';
    } else if (mode === 'local-fallback') {
      b.innerHTML = '<span class="status-dot warn" aria-hidden="true"></span>Mode Lokal (Cloud Gagal)';
      b.title = syncError || '';
    } else {
      b.innerHTML = '<span class="status-dot" aria-hidden="true"></span>Mode Lokal';
      b.title = '';
    }
  }
  updateOfflineBanner();
}

function findCampaign(code) {
  const norm = (code || '').trim().toUpperCase();
  return appState.campaigns.find((c) => c.code.toUpperCase() === norm) || null;
}

function getActiveDiscountPct() {
  const camp = findCampaign(activePromoCode);
  return camp && camp.active ? Number(camp.discountPct) : 0;
}

function branchName(branchId) {
  const b = appState.branches.find((x) => x.id === branchId);
  return b ? b.name : branchId;
}

function getCartKey(productId, variant = '') {
  return variant ? `${productId}::${variant}` : String(productId);
}

function ensureValidBranches() {
  const firstId = appState.branches[0]?.id || '';
  if (!appState.branches.some((b) => b.id === selectedCustomerBranch)) {
    selectedCustomerBranch = firstId;
  }
  if (unlocked.adminBranch && !appState.branches.some((b) => b.id === unlocked.adminBranch)) {
    unlocked.adminBranch = firstId;
  }
}

// ==================== INITIALIZATION ====================
const ADMIN_TABS = new Set(['orders', 'stock', 'po', 'returns', 'invoices']);
const OWNER_TABS = new Set(['overview', 'smm', 'menu', 'branches']);

function applyHashFromLocation() {
  const raw = (location.hash || '').replace(/^#\/?/, '').trim();
  if (!raw) return;

  if (ENTRY === 'customer') {
    if (raw === 'riwayat' || raw === 'orderHistorySection') {
      activeCustomerPage = 'riwayat';
      return;
    }
    if (raw === 'outlet' || raw === 'outletFooter') {
      activeCustomerPage = 'outlet';
      return;
    }
    if (raw === 'katalog' || raw.startsWith('katalog/')) {
      activeCustomerPage = 'katalog';
      const cat = raw.slice('katalog/'.length);
      const validCats = new Set(['all', ...(appState?.categories || []).map((c) => c.id)]);
      if (cat && validCats.has(cat)) activeCategory = cat;
      else if (raw === 'katalog') activeCategory = 'all';
    }
    return;
  }

  if (raw.startsWith('admin')) {
    const sub = raw.split('/')[1] || '';
    if (ADMIN_TABS.has(sub)) activeAdminTab = sub;
    if (unlocked.adminBranch || unlocked.isOwner) currentRole = 'admin';
    return;
  }

  if (raw.startsWith('owner')) {
    const sub = raw.split('/')[1] || '';
    if (OWNER_TABS.has(sub)) activeOwnerTab = sub;
    if (unlocked.isOwner) currentRole = 'owner';
  }
}

function syncHash(push = false) {
  let targetHash = '';
  if (ENTRY === 'customer') {
    if (activeCustomerPage === 'katalog') {
      targetHash = activeCategory === 'all' ? '#katalog' : `#katalog/${activeCategory}`;
    } else {
      targetHash = `#${activeCustomerPage}`;
    }
  } else {
    if (currentRole === 'admin') targetHash = `#admin/${activeAdminTab}`;
    else if (currentRole === 'owner') targetHash = `#owner/${activeOwnerTab}`;
    else return;
  }
  if (location.hash === targetHash) return;
  try {
    if (push) history.pushState(null, '', targetHash);
    else history.replaceState(null, '', targetHash);
  } catch {
    // ignore restricted history environments
  }
}

async function initApp() {
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register(new URL('./sw.js', import.meta.url).href, {
      scope: new URL('./', import.meta.url).href
    }).catch((err) => {
      console.warn('Registrasi Service Worker gagal:', err?.message || err);
    });
  }
  window.addEventListener('online', updateOfflineBanner);
  window.addEventListener('offline', updateOfflineBanner);
  updateOfflineBanner();

  const loaded = await loadState();
  appState = loaded.state;
  if (ENTRY === 'customer') restoreCustomerSession();
  else restoreStaffSession();

  ensureValidBranches();
  applyHashFromLocation();
  updateSyncBadge(loaded.mode, loaded.syncError, loaded.conflict);

  bindEvents();
  window.addEventListener('hashchange', () => {
    applyHashFromLocation();
    renderAll();
  });
  populateBranchSelects();
  renderAll();

  if (ENTRY === 'staff' && currentRole === 'locked') {
    $('pinErrorText')?.classList.add('hidden');
    if ($('pinCodeInput')) $('pinCodeInput').value = '';
    openModal('pinModal', '#pinCodeInput');
  }
}

function populateBranchSelects() {
  const opts = appState.branches.map((b) => `<option value="${esc(b.id)}">${esc(b.name)}</option>`).join('');
  if ($('customerBranchSelect')) {
    $('customerBranchSelect').innerHTML = opts;
    $('customerBranchSelect').value = selectedCustomerBranch;
  }
  if ($('adminBranchSelect')) {
    $('adminBranchSelect').innerHTML = opts;
    $('adminBranchSelect').value = unlocked.adminBranch || appState.branches[0]?.id || '';
  }
}

async function persistAndRender() {
  const res = await saveState(appState);
  updateSyncBadge(res.mode, res.syncError, res.conflict);
  renderAll();
}

// ==================== ROLE NAVIGATION & PIN AUTH ====================
async function computeSha256Hex(str) {
  const staffCfg = window.DIMSUM_STAFF_CONFIG || {};
  if (typeof staffCfg.sha256Hex === 'function') {
    return staffCfg.sha256Hex(str);
  }
  if (typeof crypto !== 'undefined' && crypto.subtle && typeof crypto.subtle.digest === 'function') {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(str ?? '')));
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  }
  return '';
}

function requestRoleSwitch(targetRole) {
  if (targetRole === 'admin' && (unlocked.adminBranch || unlocked.isOwner)) {
    currentRole = 'admin';
    saveStaffSession();
    syncHash(true);
    renderAll();
    return;
  }
  if (targetRole === 'owner' && unlocked.isOwner) {
    currentRole = 'owner';
    saveStaffSession();
    syncHash(true);
    renderAll();
    return;
  }

  $('pinErrorText').classList.add('hidden');
  $('pinCodeInput').value = '';
  $('pinModalTitle').textContent = targetRole === 'owner' ? 'Login Owner Dimsum Mentai' : 'Login Admin Cabang';
  $('pinAccountSelect').value = targetRole === 'owner' ? 'owner' : (appState.branches[0]?.id || 'sumatera');
  $('pinModal').dataset.targetRole = targetRole;
  openModal('pinModal', '#pinCodeInput');
}

async function handlePinSubmit(e) {
  e.preventDefault();
  const account = $('pinAccountSelect').value;
  const pin = $('pinCodeInput').value.trim();
  const staffCfg = window.DIMSUM_STAFF_CONFIG || {};
  const pinHashes = staffCfg.ADMIN_PIN_HASHES || {};
  const scopes = staffCfg.ADMIN_SCOPES || {};

  const expectedHash = String(pinHashes[account] || '').toLowerCase();
  const actualHash = pin ? (await computeSha256Hex(pin)).toLowerCase() : '';

  if (!expectedHash || actualHash !== expectedHash) {
    $('pinErrorText').textContent = expectedHash
      ? 'PIN salah. Periksa kembali PIN akun yang dipilih.'
      : 'Konfigurasi hash PIN belum tersedia.';
    $('pinErrorText').classList.remove('hidden');
    $('pinCodeInput').focus();
    return;
  }

  const firstBranch = appState.branches[0]?.id || 'sumatera';
  const scopeDefault = scopes[account]?.defaultBranch || account;
  const defaultBranch = appState.branches.some((b) => b.id === scopeDefault) ? scopeDefault : firstBranch;

  if (account === 'owner') {
    unlocked.isOwner = true;
    const selVal = $('adminBranchSelect')?.value;
    unlocked.adminBranch = appState.branches.some((b) => b.id === selVal) ? selVal : defaultBranch;
    const modalTarget = $('pinModal').dataset.targetRole;
    const fromLock = $('pinModal').dataset.fromLock === 'true';
    delete $('pinModal').dataset.targetRole;
    delete $('pinModal').dataset.fromLock;
    if (modalTarget === 'admin' || (!modalTarget && !fromLock && location.hash.startsWith('#admin'))) {
      currentRole = 'admin';
    } else {
      currentRole = 'owner';
    }
  } else {
    delete $('pinModal').dataset.targetRole;
    delete $('pinModal').dataset.fromLock;
    unlocked.isOwner = false;
    unlocked.adminBranch = appState.branches.some((b) => b.id === account) ? account : defaultBranch;
    currentRole = 'admin';
  }
  if ($('adminBranchSelect') && unlocked.adminBranch) {
    $('adminBranchSelect').value = unlocked.adminBranch;
  }
  saveStaffSession();

  closeModal('pinModal');
  syncHash(false);
  showToast(account === 'owner'
    ? 'Akses Owner dibuka.'
    : `Akses ${scopes[account]?.label || branchName(unlocked.adminBranch)} dibuka.`);
  renderAll();
}

function lockAccess() {
  unlocked = { adminBranch: null, isOwner: false };
  currentRole = 'locked';
  safeStorageRemove(sessionStorage, STAFF_SESSION_KEY);
  showToast('Akses internal dikunci kembali.');
  renderAll();
  $('pinErrorText').classList.add('hidden');
  $('pinCodeInput').value = '';
  delete $('pinModal').dataset.targetRole;
  $('pinModal').dataset.fromLock = 'true';
  openModal('pinModal', '#pinCodeInput');
}

// ==================== RENDERING ====================
function renderAll() {
  if (ENTRY === 'customer') {
    renderCustomer();
    return;
  }

  const isStaffUnlocked = Boolean(unlocked.adminBranch || unlocked.isOwner);
  $('viewAdmin').classList.toggle('hidden', currentRole !== 'admin');
  $('viewOwner').classList.toggle('hidden', currentRole !== 'owner');
  $('staffLockedPlaceholder').classList.toggle('hidden', isStaffUnlocked && (currentRole === 'admin' || currentRole === 'owner'));
  $('lockRoleBtn').classList.toggle('hidden', !isStaffUnlocked);

  document.querySelectorAll('[data-role-tab]').forEach((btn) => {
    const r = btn.dataset.roleTab;
    const isActive = r === currentRole;
    btn.className = 'role-btn' + (isActive ? ` active-${r}` : '');
    btn.setAttribute('aria-selected', String(isActive));
  });

  if (currentRole === 'admin') renderAdmin();
  if (currentRole === 'owner') renderOwner();
}

// -------------------- CUSTOMER RENDER --------------------
function getProductAvailability(product, branchId) {
  const inv = appState.branchInventory[branchId] || [];
  const invByCode = new Map(inv.map((m) => [m.code || String(m.id || '').split('-').pop(), m]));
  for (const req of (product.bomRecipe || [])) {
    const mat = invByCode.get(req.code);
    if (!mat) continue;
    if (mat.qc === 'Rusak / Reject') {
      return { available: false, reason: 'Mutu Bahan Reject' };
    }
    if (Number(mat.qty) <= 0) {
      return { available: false, reason: 'Stok Habis' };
    }
  }
  return { available: true, reason: '' };
}

function getProductRatingMap(orders) {
  const stats = new Map();
  for (const o of orders) {
    const rVal = Number(o.rating);
    if (!(rVal > 0)) continue;
    const seen = new Set();
    for (const it of (o.items || [])) {
      const pid = Number(it.productId);
      if (!pid || seen.has(pid)) continue;
      seen.add(pid);
      const cur = stats.get(pid) || { sum: 0, count: 0 };
      cur.sum += rVal;
      cur.count += 1;
      stats.set(pid, cur);
    }
  }
  return stats;
}

function renderProductCard(p, idx, discPct, ratingStat, pb1Note, avail) {
  const finalPrice = discountedUnitPrice(p.price, discPct);
  const hasVariants = Array.isArray(p.variants) && p.variants.length > 0;
  const activeVariant = hasVariants ? (selectedVariants[p.id] || p.variants[0]) : '';
  const cartKey = getCartKey(p.id, activeVariant);
  const inCart = cart.find((c) => getCartKey(c.productId, c.variant) === cartKey);
  const qty = inCart ? inCart.qty : 0;
  const totalProductQty = hasVariants
    ? cart.filter((c) => c.productId === p.id).reduce((s, c) => s + Number(c.qty || 0), 0)
    : qty;
  const imgSrc = p.image || `./img/menu-${p.id}.webp`;
  const isBirthday = p.category === 'birthday';
  const ariaLabelName = activeVariant ? `${p.name} (${activeVariant})` : p.name;
  const ratingLabel = ratingStat ? `${(ratingStat.sum / ratingStat.count).toFixed(1)} (${ratingStat.count})` : 'Baru';

  return `
    <article class="product-card${isBirthday ? ' is-birthday' : ''}${avail.available ? '' : ' is-unavailable'}">
      <div>
        <img class="product-img" src="${esc(imgSrc)}" alt="${esc(p.name)}" width="640" height="400" ${idx > 1 ? 'loading="lazy"' : ''} decoding="async" onerror="this.style.display='none'" />
        <div class="product-head">
          <h3>${esc(p.name)}</h3>
          ${avail.available
            ? `<span class="badge badge-amber">${esc(p.tag)}</span>`
            : `<span class="product-unavailable-badge">${esc(avail.reason)}</span>`
          }
        </div>
        <p class="product-desc">${esc(p.desc)}</p>
        ${p.note ? `<p class="muted-note" style="margin:6px 0 0; font-size:0.78rem;"><strong>Info:</strong> ${esc(p.note)}</p>` : ''}
        ${hasVariants ? `
          <div class="product-variant-wrap">
            <label class="sr-only" for="variant-${esc(p.id)}">Pilih topping ${esc(p.name)}</label>
            <select id="variant-${esc(p.id)}" class="product-variant-select" data-variant-select="${esc(p.id)}">
              ${p.variants.map((v) => `<option value="${esc(v)}" ${v === activeVariant ? 'selected' : ''}>Topping: ${esc(v)}</option>`).join('')}
            </select>
            ${totalProductQty > qty
              ? `<div class="muted-note" style="font-size:0.74rem; margin-top:4px;">Total varian di keranjang: <strong class="num">${esc(totalProductQty)}</strong></div>`
              : ''
            }
          </div>
        ` : ''}
      </div>
      <div>
        <div class="row-between" style="font-size:0.76rem; color:var(--muted); margin-bottom:8px;">
          <span>Rating <span class="num" style="color:var(--text); font-weight:600;">${esc(ratingLabel)}</span></span>
          <span class="pb1-note">${esc(pb1Note)}</span>
        </div>
        <div class="price-row">
          <div>
            ${discPct > 0 ? `<span class="price-strike">${esc(fmtRp(p.price))}</span>` : ''}
            <span class="price-final">${esc(fmtRp(finalPrice))}</span>
          </div>
          ${qty === 0
            ? `<button type="button" class="btn btn-accent btn-sm" data-add-cart="${esc(cartKey)}" aria-label="Tambah ${esc(ariaLabelName)}" ${avail.available ? '' : 'disabled'}>${avail.available ? '+ Pesan' : 'Habis'}</button>`
            : `<div style="display:flex; align-items:center; gap:6px;">
                 <button type="button" class="btn btn-ghost btn-icon" data-dec-cart="${esc(cartKey)}" aria-label="Kurangi ${esc(ariaLabelName)}">−</button>
                 <strong class="num" style="min-width:20px; text-align:center;">${esc(qty)}</strong>
                 <button type="button" class="btn btn-accent btn-icon" data-inc-cart="${esc(cartKey)}" aria-label="Tambah ${esc(ariaLabelName)}" ${avail.available ? '' : 'disabled'}>+</button>
               </div>`
          }
        </div>
      </div>
    </article>
  `;
}

function captureProductGridFocus(grid) {
  const active = document.activeElement;
  if (!grid || !active || !grid.contains(active)) return null;
  if (active.dataset.variantSelect) return { attr: 'data-variant-select', val: active.dataset.variantSelect };
  if (active.dataset.addCart) return { attr: 'data-add-cart', val: active.dataset.addCart, altAttr: 'data-inc-cart' };
  if (active.dataset.incCart) return { attr: 'data-inc-cart', val: active.dataset.incCart, altAttr: 'data-add-cart' };
  if (active.dataset.decCart) return { attr: 'data-dec-cart', val: active.dataset.decCart, altAttr: 'data-add-cart' };
  return null;
}

function restoreProductGridFocus(grid, focusInfo) {
  if (!grid || !focusInfo) return;
  const valEsc = CSS?.escape ? CSS.escape(focusInfo.val) : focusInfo.val.replace(/"/g, '\\"');
  let target = grid.querySelector(`[${focusInfo.attr}="${valEsc}"]`);
  if (!target && focusInfo.altAttr) {
    target = grid.querySelector(`[${focusInfo.altAttr}="${valEsc}"]`);
  }
  if (target && !target.disabled) target.focus({ preventScroll: true });
}

function renderCustomer() {
  $('customerCatalogSection')?.classList.toggle('hidden', activeCustomerPage !== 'katalog');
  $('orderHistorySection')?.classList.toggle('hidden', activeCustomerPage !== 'riwayat');
  $('outletFooter')?.classList.toggle('hidden', activeCustomerPage !== 'outlet');
  $('mobileCartBar')?.classList.toggle('hidden', activeCustomerPage !== 'katalog');
  if (activeCustomerPage !== 'katalog') setCartDrawerOpen(false);

  document.querySelectorAll('[data-cust-page]').forEach((btn) => {
    const isActive = btn.dataset.custPage === activeCustomerPage;
    if (btn.classList.contains('role-btn')) {
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-selected', String(isActive));
    }
  });

  const promoModal = $('promoModal');
  const shouldShowPromoGate = activeCustomerPage === 'katalog' && !activePromoCode;
  if (promoModal) {
    if (shouldShowPromoGate) {
      if (promoModal.dataset.open !== 'true' || promoModal.classList.contains('hidden')) {
        openModal('promoModal', '#promoInput');
      }
    } else if (promoModal.dataset.open === 'true') {
      closeModal('promoModal', { immediate: true });
    }
  }
  if ($('cancelPromoBtn')) {
    $('cancelPromoBtn').classList.toggle('hidden', !activePromoCode);
  }

  const camp = findCampaign(activePromoCode);
  const discPct = getActiveDiscountPct();
  $('activePromoBadge').textContent = activePromoCode ? `Kode: ${activePromoCode}` : 'Kode Promo: Wajib Diisi';
  if (camp && camp.active) {
    $('activePromoInfo').textContent = `Diskon ${camp.discountPct}% (${camp.platform}) — berlaku berulang`;
  } else if (camp && !camp.active) {
    $('activePromoInfo').textContent = `Kampanye ${camp.code} nonaktif (diskon 0%)`;
  } else if (activePromoCode) {
    $('activePromoInfo').textContent = 'Kode bebas tercatat untuk pelacakan SMM (diskon 0%)';
  } else {
    $('activePromoInfo').textContent = '';
  }

  $('cartBranchLabel').textContent = branchName(selectedCustomerBranch);

  document.querySelectorAll('#categoryTabs [data-cat]').forEach((btn) => {
    const isActive = btn.dataset.cat === activeCategory;
    btn.classList.toggle('active', isActive);
    btn.setAttribute('aria-pressed', String(isActive));
  });

  const ratingMap = getProductRatingMap(appState.orders);
  const pb1Note = appState.brand?.pb1Note || '*Harga sudah termasuk PB1';
  const categories = Array.isArray(appState.categories) && appState.categories.length
    ? appState.categories
    : [{ id: 'all', name: 'Menu Dimsum Go! Mentai', subtitle: '' }];
  const visibleCats = activeCategory === 'all'
    ? categories
    : categories.filter((c) => c.id === activeCategory);

  let imgIdx = 0;
  const sectionsHtml = visibleCats.map((cat) => {
    const items = cat.id === 'all'
      ? appState.products
      : appState.products.filter((p) => p.category === cat.id);
    if (items.length === 0) return '';
    return `
      <div class="menu-section-header">
        <div>
          <h3 class="menu-section-title">${esc(cat.name)}</h3>
          ${cat.subtitle ? `<p class="menu-section-sub">${esc(cat.subtitle)}</p>` : ''}
        </div>
        <span class="pb1-note">${esc(pb1Note)}</span>
      </div>
      ${items.map((p) => renderProductCard(
        p,
        imgIdx++,
        discPct,
        ratingMap.get(Number(p.id)) || null,
        pb1Note,
        getProductAvailability(p, selectedCustomerBranch)
      )).join('')}
    `;
  }).join('');

  const productGrid = $('productGrid');
  const prevGridFocus = captureProductGridFocus(productGrid);
  productGrid.innerHTML = sectionsHtml || `
    <div style="grid-column: 1 / -1;">
      <p class="muted-note">Menu pada kategori ini belum tersedia.</p>
      <button type="button" class="btn btn-ghost btn-sm" data-cat-reset="all">Lihat Semua Menu</button>
    </div>
  `;
  restoreProductGridFocus(productGrid, prevGridFocus);

  if (cart.length === 0) {
    $('cartList').innerHTML = `<div class="empty-cart-box">Keranjang masih kosong. Pilih menu dimsum di samping.</div>`;
  } else {
    $('cartList').innerHTML = cart.map((item) => {
      const unitFinal = discountedUnitPrice(item.price, discPct);
      const cKey = getCartKey(item.productId, item.variant);
      return `
        <div class="cart-item">
          <div>
            <div style="font-weight:700; font-size:0.88rem;">${esc(item.name)}</div>
            <div class="num" style="font-size:0.78rem; color:var(--muted);">${esc(item.qty)} × ${esc(fmtRp(unitFinal))}</div>
          </div>
          <div class="cart-item-actions">
            <strong class="num" style="font-size:0.88rem;">${esc(fmtRp(unitFinal * item.qty))}</strong>
            <button type="button" class="btn btn-ghost btn-icon" data-rm-cart="${esc(cKey)}" aria-label="Hapus ${esc(item.name)}"><span aria-hidden="true">✕</span></button>
          </div>
        </div>
      `;
    }).join('');
  }

  const { subtotal, discountAmt, total, itemCount } = computeCartTotals(cart, discPct);

  updateRollingMoney($('cartSubtotal'), subtotal);
  $('cartDiscountPct').textContent = `${discPct}%`;
  updateRollingMoney($('cartDiscountAmt'), discountAmt, '- ');
  updateRollingMoney($('cartTotal'), total);
  if ($('mobileCartCount')) $('mobileCartCount').textContent = `${itemCount} item`;
  if ($('mobileCartTotal')) $('mobileCartTotal').textContent = fmtRp(total);
  $('pickupSummaryText').textContent = pickupState.label;
  $('checkoutQrisBtn').disabled = cart.length === 0 || !activePromoCode;

  const outletGrid = $('outletGrid');
  if (outletGrid) {
    outletGrid.innerHTML = appState.branches.map((b) =>
      `<div class="outlet-card"><strong>${esc(b.name)}</strong><span>${esc(b.area || 'Bali')}</span></div>`
    ).join('');
  }

  renderCustomerHistory();
}

function renderCustomerHistory() {
  const list = $('customerHistoryList');
  if (!list) return;
  if (appState.orders.length === 0) {
    list.innerHTML = `
      <div>
        <p style="color:var(--muted); font-size:0.86rem; margin:0 0 10px;">Belum ada riwayat pesanan.</p>
        <button type="button" class="btn btn-amber btn-sm" data-cust-page="katalog">Pesan Dimsum Sekarang</button>
      </div>
    `;
    return;
  }
  const visibleOrders = showAllCustomerHistory ? appState.orders : appState.orders.slice(0, 8);
  const cardsHtml = visibleOrders.map((o) => {
    const pickup = o.pickupTime || 'Diambil Sekarang';
    const orderType = o.orderType || 'Ambil di Outlet';
    const orderStatus = o.orderStatus || (o.bomUpdated ? 'Selesai' : 'Diproses');
    const hasRating = Number(o.rating) > 0;
    const isMine = myOrderIds.has(o.id);
    return `
      <article class="history-card">
        <div class="row-between">
          <strong>${esc(o.id)}</strong>
          <div style="display:flex; gap:6px; flex-wrap:wrap;">
            <span class="order-status-pill" data-status="${esc(orderStatus)}">${esc(orderStatus)}</span>
            <span class="badge badge-emerald">${esc(o.paymentStatus)}</span>
          </div>
        </div>
        <div class="muted-note">${esc(branchName(o.branchId))} · ${esc(orderType)} · ${esc(pickup)}</div>
        <div style="font-size:0.84rem;">${o.items.map((it) => `${esc(it.name)} ×${esc(it.qty)}`).join(', ')}</div>
        <div class="row-between" style="border-top:1px solid var(--border); padding-top:8px;">
          <strong class="num">${esc(fmtRp(o.total))}</strong>
          <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
            <button type="button" class="btn btn-ghost btn-sm" data-print-order="${esc(o.id)}">Struk</button>
            ${isMine
              ? (hasRating
                  ? `<span class="badge badge-amber num">Rating ${esc(o.rating)}/5</span>
                     <button type="button" class="btn btn-ghost btn-sm" data-rate-order="${esc(o.id)}">Ubah</button>`
                  : `<button type="button" class="btn btn-accent btn-sm" data-rate-order="${esc(o.id)}">Beri Rating</button>`)
              : (hasRating ? `<span class="badge badge-amber num">Rating ${esc(o.rating)}/5</span>` : '')
            }
          </div>
        </div>
        ${o.review ? `<div class="muted-note">"${esc(o.review)}"</div>` : ''}
      </article>
    `;
  }).join('');

  const toggleHtml = appState.orders.length > 8
    ? `<div style="grid-column: 1 / -1; text-align:center; padding-top:6px;">
         <button type="button" class="btn btn-ghost btn-sm" data-toggle-history-all="true">
           ${showAllCustomerHistory ? 'Tampilkan Ringkas (8 Terbaru)' : `Tampilkan Semua (${esc(appState.orders.length)})`}
         </button>
       </div>`
    : '';
  list.innerHTML = cardsHtml + toggleHtml;
}

function openReceiptPrintModal(orderId) {
  const o = appState.orders.find((x) => x.id === orderId);
  if (!o) return;
  const content = $('receiptPrintContent');
  if (!content) return;
  const createdStr = o.createdAt ? new Date(o.createdAt).toLocaleString('id-ID') : '-';
  const orderStatus = o.orderStatus || (o.bomUpdated ? 'Selesai' : 'Diproses');
  const discAmt = o.discountAmt != null ? Number(o.discountAmt) : Math.max(0, Number(o.subtotal || 0) - Number(o.total || 0));

  content.innerHTML = `
    <div class="receipt-head">
      <h3>${esc(appState.brand?.name || 'Dimsum Go! Mentai')}</h3>
      <div class="muted-note">${esc(branchName(o.branchId))} · HALAL</div>
      <div class="muted-note">${esc(o.id)} · ${esc(createdStr)}</div>
    </div>
    <div class="receipt-rows">
      <div class="receipt-row"><span>Pemesan</span><strong>${esc(o.customerName)}</strong></div>
      <div class="receipt-row"><span>Ambil / Jadwal</span><span>${esc(o.orderType || 'Ambil di Outlet')} · ${esc(o.pickupTime || 'Diambil Sekarang')}</span></div>
      <div class="receipt-row"><span>Status Pesanan</span><strong>${esc(orderStatus)} (${esc(o.paymentStatus)})</strong></div>
      <div class="receipt-row"><span>Kode Promo</span><span>${esc(o.promoCode || '-')}</span></div>
    </div>
    <div class="receipt-rows receipt-divider">
      ${(o.items || []).map((it) => `
        <div class="receipt-row">
          <span>${esc(it.name)} ×${esc(it.qty)}</span>
          <span class="num">${esc(fmtRp((Number(it.price) || 0) * (Number(it.qty) || 0)))}</span>
        </div>
      `).join('')}
    </div>
    <div class="receipt-rows receipt-divider">
      <div class="receipt-row"><span>Subtotal</span><span class="num">${esc(fmtRp(o.subtotal))}</span></div>
      <div class="receipt-row"><span>Diskon (${esc(o.discountPct || 0)}%)</span><span class="num">- ${esc(fmtRp(discAmt))}</span></div>
      <div class="receipt-row"><strong>Total Bayar (incl. PB1)</strong><strong class="num">${esc(fmtRp(o.total))}</strong></div>
    </div>
  `;
  openModal('receiptPrintModal', '#printReceiptBtn');
}

// -------------------- ADMIN CABANG RENDER --------------------
function renderAdmin() {
  const firstBranch = appState.branches[0]?.id || 'sumatera';
  const selected = unlocked.isOwner ? $('adminBranchSelect').value : unlocked.adminBranch;
  const bId = appState.branches.some((b) => b.id === selected)
    ? selected
    : (appState.branches.some((b) => b.id === unlocked.adminBranch) ? unlocked.adminBranch : firstBranch);
  unlocked.adminBranch = bId;
  $('adminBranchSwitchWrap').classList.toggle('hidden', !unlocked.isOwner);
  $('adminBranchSelect').value = bId;
  $('adminBranchTitle').textContent = `Operasional ${branchName(bId)}`;

  document.querySelectorAll('[data-admin-tab]').forEach((t) => {
    const isActive = t.dataset.adminTab === activeAdminTab;
    t.classList.toggle('active', isActive);
    t.setAttribute('aria-selected', String(isActive));
  });
  $('adminPanelOrders')?.classList.toggle('hidden', activeAdminTab !== 'orders');
  $('adminPanelStock')?.classList.toggle('hidden', activeAdminTab !== 'stock');
  $('adminPanelPo')?.classList.toggle('hidden', activeAdminTab !== 'po');
  $('adminPanelReturns')?.classList.toggle('hidden', activeAdminTab !== 'returns');
  $('adminPanelInvoices')?.classList.toggle('hidden', activeAdminTab !== 'invoices');

  document.querySelectorAll('[data-orders-filter]').forEach((btn) => {
    const isActive = btn.dataset.ordersFilter === activeAdminOrdersFilter;
    btn.classList.toggle('active', isActive);
    btn.setAttribute('aria-pressed', String(isActive));
  });
  document.querySelectorAll('[data-stock-filter]').forEach((btn) => {
    const isActive = btn.dataset.stockFilter === activeAdminStockFilter;
    btn.classList.toggle('active', isActive);
    btn.setAttribute('aria-pressed', String(isActive));
  });

  // Panel 1: Orders, Status Lifecycle & Manual BOM Update
  const branchOrdersAll = appState.orders.filter((o) => o.branchId === bId);
  const query = activeAdminOrderSearch.trim().toLowerCase();
  const branchOrders = branchOrdersAll.filter((o) => {
    if (activeAdminOrdersFilter === 'pending' && o.bomUpdated) return false;
    if (activeAdminOrdersFilter === 'done' && !o.bomUpdated) return false;
    if (query) {
      const hay = [
        o.id,
        o.customerName,
        o.whatsapp,
        o.promoCode,
        o.orderStatus,
        ...(o.items || []).map((i) => i.name)
      ].join(' ').toLowerCase();
      if (!hay.includes(query)) return false;
    }
    return true;
  });

  if (branchOrders.length === 0) {
    const emptyMsg = branchOrdersAll.length === 0
      ? 'Belum ada pesanan online masuk untuk cabang ini.'
      : 'Tidak ada pesanan yang cocok dengan filter atau pencarian ini.';
    $('adminOrdersList').innerHTML = `<p style="color:var(--muted); font-size:0.86rem;">${esc(emptyMsg)}</p>`;
  } else {
    const statusOpts = ['Diproses', 'Siap Diambil', 'Selesai', 'Batal'];
    $('adminOrdersList').innerHTML = `
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>No. Order</th>
              <th>Konsumen &amp; Promo</th>
              <th>Menu Dipesan</th>
              <th>Pembayaran</th>
              <th>Status Pesanan</th>
              <th>Status Stok BOM</th>
              <th>Aksi Admin Cabang</th>
            </tr>
          </thead>
          <tbody>
            ${branchOrders.map((o) => {
              const st = o.orderStatus || (o.bomUpdated ? 'Selesai' : 'Diproses');
              return `
                <tr>
                  <td>
                    <strong>${esc(o.id)}</strong>
                    <div class="muted-note" style="font-size:0.75rem;">${esc(o.orderType || 'Ambil di Outlet')} · ${esc(o.pickupTime || 'Diambil Sekarang')}</div>
                  </td>
                  <td>
                    <div style="overflow-wrap:anywhere;">${esc(o.customerName)} (${esc(o.whatsapp)})</div>
                    <span class="badge badge-sky">${esc(o.promoCode)}</span>
                  </td>
                  <td>${o.items.map((it) => `${esc(it.name)} ×${esc(it.qty)}`).join('<br/>')}</td>
                  <td><strong>${esc(fmtRp(o.total))}</strong><br/><span class="badge badge-emerald">${esc(o.paymentStatus)}</span></td>
                  <td>
                    <span class="order-status-pill" data-status="${esc(st)}" style="margin-bottom:4px;">${esc(st)}</span>
                    <select data-order-status="${esc(o.id)}" aria-label="Status pesanan ${esc(o.id)}" class="stock-qc-select">
                      ${statusOpts.map((opt) => `<option value="${esc(opt)}" ${st === opt ? 'selected' : ''}>${esc(opt)}</option>`).join('')}
                    </select>
                  </td>
                  <td>${o.bomUpdated
                    ? `<span class="badge badge-emerald">BOM Sudah Dipotong</span>`
                    : `<span class="badge badge-amber">Menunggu Potong Manual</span>`
                  }</td>
                  <td>
                    <button type="button" class="btn ${o.bomUpdated ? 'btn-ghost' : 'btn-amber'} btn-sm" data-open-bom="${esc(o.id)}">
                      ${o.bomUpdated ? 'Potong Lagi' : 'Update BOM Manual'}
                    </button>
                  </td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  // Panel 2: Branch Stock, Safety Stock & Qualitative QC
  const inv = appState.branchInventory[bId] || [];
  const stockBody = $('adminStockBody');
  const activeStockEl = stockBody.contains(document.activeElement) ? document.activeElement : null;
  const existingRows = new Map(
    [...stockBody.querySelectorAll('tr[data-stock-row]')].map((tr) => [tr.dataset.stockRow, tr])
  );
  const canPatchInPlace = stockBody.dataset.branchId === bId
    && existingRows.size === inv.length
    && inv.every((m) => existingRows.has(String(m.id)));

  const matchesStockFilter = (m) => {
    if (activeAdminStockFilter === 'critical') return Number(m.qty) <= Number(m.safety);
    if (activeAdminStockFilter === 'reject') return m.qc === 'Rusak / Reject';
    return true;
  };

  if (canPatchInPlace) {
    for (const m of inv) {
      const row = existingRows.get(String(m.id));
      row.classList.toggle('hidden', !matchesStockFilter(m));
      const qtyInp = row.querySelector('[data-stock-qty]');
      if (qtyInp && qtyInp !== activeStockEl) qtyInp.value = Number(m.qty);
      const qcSel = row.querySelector('[data-stock-qc]');
      if (qcSel && qcSel !== activeStockEl) qcSel.value = m.qc;
      const statusCell = row.querySelector('[data-stock-status]');
      if (statusCell) {
        statusCell.innerHTML = stockStatusBadgeHtml(m.qty, m.safety);
      }
    }
  } else {
    stockBody.dataset.branchId = bId;
    stockBody.innerHTML = inv.map((m) => {
      const hiddenCls = matchesStockFilter(m) ? '' : ' class="hidden"';
      const qcOptions = ['Sangat Segar', 'Layak Pakai', 'Rusak / Reject'].map((opt) =>
        `<option value="${esc(opt)}" ${m.qc === opt ? 'selected' : ''}>${esc(opt)}</option>`
      ).join('');
      return `
        <tr data-stock-row="${esc(m.id)}"${hiddenCls}>
          <td><strong>${esc(m.name)}</strong><br/><span style="font-size:0.78rem; color:var(--muted);">Supplier: ${esc(m.supplier)}</span></td>
          <td>
            <div class="stock-qty-group">
              <input type="number" inputmode="decimal" step="0.1" min="0" value="${esc(Number(m.qty))}" data-stock-qty="${esc(m.id)}" aria-label="Stok fisik ${esc(m.name)}" class="stock-qty-input" />
              <span style="font-size:0.82rem; color:var(--muted);">${esc(m.unit)}</span>
            </div>
          </td>
          <td>${esc(Number(m.safety))} ${esc(m.unit)}</td>
          <td data-stock-status>${stockStatusBadgeHtml(m.qty, m.safety)}</td>
          <td>
            <select data-stock-qc="${esc(m.id)}" aria-label="Mutu QC ${esc(m.name)}" class="stock-qc-select">
              ${qcOptions}
            </select>
          </td>
          <td>
            <button type="button" class="btn btn-sky btn-sm" data-create-po="${esc(m.id)}">Order PO</button>
          </td>
        </tr>
      `;
    }).join('');
  }

  const emptyRow = stockBody.querySelector('tr[data-stock-empty]');
  if (emptyRow) emptyRow.remove();
  if (inv.length > 0 && inv.every((m) => !matchesStockFilter(m))) {
    stockBody.insertAdjacentHTML('beforeend', `<tr data-stock-empty="true"><td colspan="6" style="color:var(--muted); text-align:center;">Tidak ada bahan baku pada filter ini.</td></tr>`);
  }

  // Panel 3: PO & Partial/1:1 Goods Receipt
  const branchPos = appState.purchaseOrders.filter((p) => p.branchId === bId);
  $('adminPoList').innerHTML = branchPos.length === 0
    ? `<p style="color:var(--muted); font-size:0.85rem;">Belum ada Purchase Order di cabang ini.</p>`
    : branchPos.map((p) => {
      const received = Number(p.receivedQty || 0);
      const remaining = Math.max(0, +(Number(p.qty) - received).toFixed(2));
      const receipts = appState.goodsReceipts.filter((r) => r.noPo === p.noPo);
      const canReceive = remaining > 0 && p.status !== 'Diterima' && p.status !== 'Diterima - Rusak (Retur)';
      const badgeCls = p.status === 'Gantung (Parsial)'
        ? 'badge-amber'
        : (p.status === 'Diterima - Rusak (Retur)' ? 'badge-rose' : 'badge-emerald');
      return `
        <div class="cart-item" style="align-items:flex-start;">
          <div>
            <strong>${esc(p.noPo)}</strong> — ${esc(p.itemName)} (<span class="num">${esc(received)} / ${esc(p.qty)}</span> ${esc(p.unit)})
            <div style="font-size:0.78rem; color:var(--muted);">Supplier: ${esc(p.supplier)} | Harga: ${esc(fmtRp(p.unitPrice || 0))}/${esc(p.unit)} | Total: ${esc(fmtRp(p.totalAmount || 0))}</div>
            <div style="font-size:0.78rem; color:var(--muted);">Status: <strong>${esc(p.status)}</strong>${receipts.length ? ` · GRN: ${receipts.map((r) => esc(r.noTerima)).join(', ')}` : ''}</div>
          </div>
          <div style="flex-shrink:0;">
            ${canReceive
              ? `<button type="button" class="btn btn-emerald btn-sm" data-open-receipt="${esc(p.noPo)}">${received > 0 ? 'Terima Sisa (Parsial)' : 'Terima (1:1)'}</button>`
              : `<span class="badge ${badgeCls}">${esc(p.status)}</span>`
            }
          </div>
        </div>
      `;
    }).join('');

  // Panel 4: Retur Supplier
  const branchReturns = appState.supplierReturns.filter((r) => r.branchId === bId);
  $('adminReturnsList').innerHTML = branchReturns.length === 0
    ? `<p style="color:var(--muted); font-size:0.85rem;">Belum ada dokumen retur bahan rusak di cabang ini.</p>`
    : branchReturns.map((ret) => `
        <div class="alert-box alert-danger" style="margin-bottom:8px;">
          <div>
            <strong>${esc(ret.noRetur)}</strong> — ${esc(ret.itemName)} (<span class="num">${esc(ret.qty)}</span> ${esc(ret.unit)})<br/>
            <span style="font-size:0.8rem;">Ref: ${esc(ret.refNo)} | Supplier: ${esc(ret.supplier)} | Alasan: ${esc(ret.reason)}</span>
          </div>
          <span class="badge badge-rose">${esc(ret.status)}</span>
        </div>
      `).join('');

  // Panel 5: Faktur Supplier (1:1 dengan GRN)
  const invListEl = $('adminInvoicesList');
  if (invListEl) {
    const branchInvoices = (appState.supplierInvoices || []).filter((inv) => inv.branchId === bId);
    invListEl.innerHTML = branchInvoices.length === 0
      ? `<p style="color:var(--muted); font-size:0.85rem;">Belum ada Faktur Supplier (otomatis terbit 1:1 saat Penerimaan Barang).</p>`
      : `
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>No. Faktur</th>
                <th>Ref GRN &amp; PO</th>
                <th>Supplier &amp; Termin</th>
                <th>Bruto</th>
                <th>Potongan Retur</th>
                <th>Neto Hutang</th>
                <th>Status</th>
                <th>Aksi</th>
              </tr>
            </thead>
            <tbody>
              ${branchInvoices.map((inv) => `
                <tr>
                  <td><strong>${esc(inv.noFaktur)}</strong></td>
                  <td><span class="num">${esc(inv.noTerima)}</span><br/><span class="muted-note" style="font-size:0.75rem;">${esc(inv.noPo)}</span></td>
                  <td>${esc(inv.supplier)}<br/><span class="badge badge-sky">${esc(inv.paymentTerms)}</span></td>
                  <td class="num">${esc(fmtRp(inv.grossAmount))}</td>
                  <td class="num" style="color:var(--rose-bright);">- ${esc(fmtRp(inv.returnDeduction))}</td>
                  <td class="num"><strong>${esc(fmtRp(inv.netAmount))}</strong></td>
                  <td><span class="badge ${inv.status === 'Lunas' ? 'badge-emerald' : 'badge-amber'}">${esc(inv.status)}</span></td>
                  <td>
                    <button type="button" class="btn btn-sm ${inv.status === 'Lunas' ? 'btn-ghost' : 'btn-emerald'}" data-toggle-invoice="${esc(inv.noFaktur)}">
                      ${inv.status === 'Lunas' ? 'Batalkan Lunas' : 'Tandai Lunas'}
                    </button>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `;
  }
}

// -------------------- OWNER DASHBOARD RENDER --------------------
function calcOrderHpp(order, prodById) {
  if (!order || order.orderStatus === 'Batal') return 0;
  return (order.items || []).reduce((s, it) => {
    const prod = prodById.get(Number(it.productId));
    return s + (Number(prod?.hpp) || 0) * (Number(it.qty) || 0);
  }, 0);
}

function renderOwner() {
  document.querySelectorAll('[data-owner-tab]').forEach((t) => {
    const isActive = t.dataset.ownerTab === activeOwnerTab;
    t.classList.toggle('active', isActive);
    t.setAttribute('aria-selected', String(isActive));
  });
  $('ownerPanelOverview')?.classList.toggle('hidden', activeOwnerTab !== 'overview');
  $('ownerPanelSmm')?.classList.toggle('hidden', activeOwnerTab !== 'smm');
  $('ownerPanelMenu')?.classList.toggle('hidden', activeOwnerTab !== 'menu');
  $('ownerPanelBranches')?.classList.toggle('hidden', activeOwnerTab !== 'branches');

  const prodById = new Map(appState.products.map((p) => [Number(p.id), p]));
  const activeOrders = appState.orders.filter((o) => o.orderStatus !== 'Batal');

  const alerts = [];
  for (const b of appState.branches) {
    const crits = (appState.branchInventory[b.id] || []).filter((i) => Number(i.qty) <= Number(i.safety));
    if (crits.length > 0) {
      alerts.push({
        type: 'danger',
        msg: `<strong>Stok Kritis (${esc(b.name)}):</strong> ${crits.map((c) => `${esc(c.name)} sisa ${esc(c.qty)} ${esc(c.unit)} (batas ${esc(c.safety)})`).join(', ')}`
      });
    }
    const rejects = (appState.branchInventory[b.id] || []).filter((i) => i.qc === 'Rusak / Reject');
    if (rejects.length > 0) {
      alerts.push({
        type: 'warn',
        msg: `<strong>Audit Mutu Reject (${esc(b.name)}):</strong> ${rejects.map((c) => esc(c.name)).join(', ')} — periksa Retur Supplier.`
      });
    }
  }

  for (const camp of appState.campaigns) {
    const matching = activeOrders.filter((o) => o.promoCode.toUpperCase() === camp.code.toUpperCase());
    const rev = matching.reduce((s, o) => s + Number(o.total), 0);
    const hpp = matching.reduce((s, o) => s + calcOrderHpp(o, prodById), 0);
    const net = rev - hpp - Number(camp.adSpend);
    if (net < 0) {
      alerts.push({
        type: 'danger',
        msg: `<strong>Kampanye SMM Merugi (${esc(camp.code)} — ${esc(camp.platform)}):</strong> Omzet ${esc(fmtRp(rev))} − HPP ${esc(fmtRp(hpp))} − Iklan ${esc(fmtRp(camp.adSpend))} = ${esc(fmtRp(net))}.`
      });
    }
  }

  $('ownerAlertsWrap').innerHTML = alerts.length === 0
    ? `<div class="alert-box alert-ok"><span><strong>Semua Indikator Aman:</strong> Tidak ada stok kritis maupun kampanye SMM yang merugi.</span></div>`
    : alerts.map((a) => `<div class="alert-box alert-${esc(a.type)}"><span>${a.msg}</span></div>`).join('');

  const totalRev = activeOrders.reduce((s, o) => s + Number(o.total), 0);
  const totalHpp = activeOrders.reduce((s, o) => s + calcOrderHpp(o, prodById), 0);
  const totalAdSpend = appState.campaigns.reduce((s, c) => s + Number(c.adSpend || 0), 0);
  const totalNetProfit = totalRev - totalHpp - totalAdSpend;

  const branchRevs = appState.branches
    .map((b) => ({
      name: b.name,
      rev: activeOrders.filter((o) => o.branchId === b.id).reduce((s, o) => s + Number(o.total), 0)
    }))
    .filter((x) => x.rev > 0)
    .sort((a, b) => b.rev - a.rev);
  const revSummary = `HPP: ${fmtRp(totalHpp)} · Iklan: ${fmtRp(totalAdSpend)} · Laba Bersih: ${fmtRp(totalNetProfit)}` +
    (branchRevs.length ? ` · Top: ${branchRevs.slice(0, 2).map((x) => `${x.name} (${fmtRp(x.rev)})`).join(' | ')}` : '');

  const rated = appState.orders.filter((o) => Number(o.rating) > 0);
  const avgRating = rated.length ? (rated.reduce((s, o) => s + Number(o.rating), 0) / rated.length).toFixed(1) : '-';

  const allQc = Object.values(appState.branchInventory).flat().map((i) => i.qc);
  const hasReject = allQc.includes('Rusak / Reject');
  const kitchenStatus = hasReject ? 'Perlu Tindakan (Ada Reject)' : (allQc.every((q) => q === 'Sangat Segar') ? 'Sangat Segar' : 'Layak Pakai');

  const kpiGrid = $('ownerKpiGrid');
  if (!kpiGrid.querySelector('[data-kpi-grid-ready]')) {
    kpiGrid.innerHTML = `
      <div class="card kpi-lead" data-kpi-grid-ready="true">
        <div class="kpi-sub" data-kpi-rev-title></div>
        <div class="kpi-val" style="color:var(--emerald-bright);" data-kpi-rev></div>
        <div class="kpi-sub num" data-kpi-rev-sub></div>
      </div>
      <div class="card">
        <div class="kpi-sub">Pesanan &amp; Kepuasan</div>
        <div class="kpi-val" style="color:var(--text);"><span data-kpi-orders></span> Order (<span data-kpi-rating></span>/5)</div>
        <div class="kpi-sub num" data-kpi-rating-sub></div>
      </div>
      <div class="card">
        <div class="kpi-sub">Status Mutu Dapur (Kualitatif)</div>
        <div class="kpi-val" style="font-size:1.18rem;" data-kpi-kitchen></div>
        <div class="kpi-sub">Evaluasi kualitatif tanpa skor numerik</div>
      </div>
      <div class="card">
        <div class="kpi-sub">PO &amp; Retur Supplier</div>
        <div class="kpi-val"><span data-kpi-po></span> PO / <span data-kpi-retur></span> Retur</div>
        <div class="kpi-sub num" data-kpi-bom-sub></div>
      </div>
    `;
  }

  kpiGrid.querySelector('[data-kpi-rev-title]').textContent = `Omzet & Laba Bersih (${appState.branches.length} Outlet Bali)`;
  updateRollingMoney(kpiGrid.querySelector('[data-kpi-rev]'), totalRev);
  kpiGrid.querySelector('[data-kpi-rev-sub]').textContent = revSummary;

  updateRollingNumber(kpiGrid.querySelector('[data-kpi-orders]'), String(activeOrders.length));
  const ratingEl = kpiGrid.querySelector('[data-kpi-rating]');
  if (avgRating === '-') {
    delete ratingEl.dataset.rollVal;
    ratingEl.textContent = '-';
  } else {
    updateRollingNumber(ratingEl, avgRating);
  }
  kpiGrid.querySelector('[data-kpi-rating-sub]').textContent = `Dari ${rated.length} ulasan pelanggan`;

  const kitchenEl = kpiGrid.querySelector('[data-kpi-kitchen]');
  kitchenEl.textContent = kitchenStatus;
  kitchenEl.style.color = hasReject ? 'var(--rose-bright)' : 'var(--amber-bright)';

  updateRollingNumber(kpiGrid.querySelector('[data-kpi-po]'), String(appState.purchaseOrders.length));
  updateRollingNumber(kpiGrid.querySelector('[data-kpi-retur]'), String(appState.supplierReturns.length));
  kpiGrid.querySelector('[data-kpi-bom-sub]').textContent = `${activeOrders.filter((o) => !o.bomUpdated).length} pesanan menunggu update BOM`;

  const knownCodes = new Set(appState.campaigns.map((c) => c.code.toUpperCase()));
  const extraCodes = [...new Set(activeOrders.map((o) => o.promoCode.toUpperCase()))]
    .filter((code) => code && !knownCodes.has(code))
    .map((code) => ({ id: null, code, platform: 'Kode Bebas Konsumen', discountPct: 0, adSpend: 0, active: true }));

  const allPromoRows = [...appState.campaigns, ...extraCodes];
  $('ownerSmmBody').innerHTML = allPromoRows.map((c) => {
    const matching = activeOrders.filter((o) => o.promoCode.toUpperCase() === c.code.toUpperCase());
    const omzet = matching.reduce((s, o) => s + Number(o.total), 0);
    const hpp = matching.reduce((s, o) => s + calcOrderHpp(o, prodById), 0);
    const net = omzet - hpp - Number(c.adSpend);
    const isLoss = net < 0;
    return `
      <tr>
        <td><strong>${esc(c.code)}</strong></td>
        <td>${esc(c.platform)}</td>
        <td>${esc(c.discountPct)}%</td>
        <td>${esc(fmtRp(c.adSpend))}</td>
        <td><strong>${esc(matching.length)}×</strong> (${esc(fmtRp(omzet))})<div class="muted-note" style="font-size:0.74rem;">HPP: ${esc(fmtRp(hpp))}</div></td>
        <td style="color:${isLoss ? 'var(--rose-bright)' : 'var(--emerald-bright)'}; font-weight:700;">
          ${net >= 0 ? '+' : ''}${esc(fmtRp(net))}
        </td>
        <td>
          ${c.id !== null
            ? `<button type="button" class="btn btn-sm ${c.active ? 'btn-emerald' : 'btn-ghost'}" data-toggle-camp="${esc(c.id)}">
                 ${c.active ? 'Aktif' : 'Nonaktif'}
               </button>`
            : `<span class="badge badge-sky">Organik</span>`
          }
        </td>
      </tr>
    `;
  }).join('');

  const menuStats = appState.products.map((p) => {
    let qty = 0;
    let rev = 0;
    let hppSum = 0;
    for (const o of activeOrders) {
      for (const it of o.items) {
        if (it.productId === p.id) {
          qty += Number(it.qty);
          rev += discountedUnitPrice(it.price, o.discountPct) * Number(it.qty);
          hppSum += (Number(p.hpp) || 0) * Number(it.qty);
        }
      }
    }
    return { name: p.name, qty, rev, net: rev - hppSum };
  }).sort((a, b) => b.qty - a.qty);

  $('ownerMenuBody').innerHTML = menuStats.map((m) => `
    <tr>
      <td><strong>${esc(m.name)}</strong></td>
      <td>${esc(m.qty)} Porsi</td>
      <td style="color:var(--emerald-bright); font-weight:700;">
        ${esc(fmtRp(m.rev))}
        <div class="muted-note" style="font-size:0.74rem; font-weight:400;">Laba Kotor: ${esc(fmtRp(m.net))}</div>
      </td>
    </tr>
  `).join('');

  const sortedReviews = [...rated].sort((a, b) => {
    const tb = new Date(b.ratedAt || b.createdAt || 0).getTime() || 0;
    const ta = new Date(a.ratedAt || a.createdAt || 0).getTime() || 0;
    return tb - ta;
  });
  const visibleReviews = showAllOwnerReviews ? sortedReviews : sortedReviews.slice(0, 4);
  const revToggleBtn = $('ownerReviewsToggleBtn');
  if (revToggleBtn) {
    revToggleBtn.classList.toggle('hidden', sortedReviews.length <= 4);
    revToggleBtn.textContent = showAllOwnerReviews ? 'Tampilkan 4 Terbaru' : `Lihat Semua Ulasan (${sortedReviews.length})`;
  }
  $('ownerReviewsList').innerHTML = visibleReviews.length === 0
    ? `<p style="color:var(--muted); font-size:0.84rem;">Belum ada ulasan pelanggan.</p>`
    : visibleReviews.map((r) => `
      <div class="cart-item" style="align-items:flex-start;">
        <div>
          <strong>${esc(r.customerName)}</strong> (${esc(branchName(r.branchId))}) — <span style="color:var(--amber-bright);">★ ${esc(r.rating)}/5</span>
          <div style="font-size:0.8rem; color:var(--muted);">${esc(r.review || 'Tanpa komentar tertulis')}</div>
        </div>
        <span class="badge badge-sky" style="flex-shrink:0;">${esc(r.promoCode)}</span>
      </div>
    `).join('');

  if ($('ownerBranchesBody')) {
    $('ownerBranchesBody').innerHTML = appState.branches.map((b) => {
      const bOrders = activeOrders.filter((o) => o.branchId === b.id);
      const bRev = bOrders.reduce((s, o) => s + Number(o.total), 0);
      const bInv = appState.branchInventory[b.id] || [];
      const critCount = bInv.filter((m) => Number(m.qty) <= Number(m.safety)).length;
      const hasBReject = bInv.some((m) => m.qc === 'Rusak / Reject');
      const qcBadge = hasBReject
        ? `<span class="badge badge-rose">Ada Reject</span>`
        : (bInv.every((m) => m.qc === 'Sangat Segar')
            ? `<span class="badge badge-emerald">Sangat Segar</span>`
            : `<span class="badge badge-amber">Layak Pakai</span>`);
      return `
        <tr>
          <td><strong>${esc(b.name)}</strong></td>
          <td class="num">${esc(bOrders.length)}</td>
          <td class="num" style="color:var(--emerald-bright); font-weight:700;">${esc(fmtRp(bRev))}</td>
          <td class="num">${critCount > 0 ? `<span class="badge badge-rose">${esc(critCount)} Kritis</span>` : `<span class="badge badge-emerald">Aman</span>`}</td>
          <td>${qcBadge}</td>
          <td><button type="button" class="btn btn-sky btn-sm" data-inspect-branch="${esc(b.id)}">Kelola Cabang</button></td>
        </tr>
      `;
    }).join('');
  }
}

// ==================== WORKFLOW ACTIONS ====================
function getMaterialCode(mat) {
  return mat?.code || String(mat?.id || '').split('-').pop();
}

function getSupplierOffersForMaterial(matCode) {
  const supMap = new Map((appState.suppliers || []).map((s) => [s.id, s]));
  return (appState.supplierMaterials || [])
    .filter((sm) => sm.materialCode === matCode)
    .map((sm) => ({
      ...sm,
      supplierName: supMap.get(sm.supplierId)?.name || sm.supplierId
    }))
    .sort((a, b) => Number(Boolean(b.isPrimary)) - Number(Boolean(a.isPrimary)));
}

function openBomModal(orderId) {
  const order = appState.orders.find((o) => o.id === orderId);
  if (!order) return;
  pendingBomOrderId = orderId;
  $('bomOrderId').textContent = order.id;

  const summaryText = `${order.items.map((i) => `${i.name} (${i.qty}×)`).join(', ')} — ${branchName(order.branchId)}`;
  $('bomOrderSummary').textContent = order.bomUpdated
    ? `⚠️ PERINGATAN: BOM pesanan ini sudah pernah dipotong sebelumnya. Isi > 0 hanya untuk koreksi tambahan. (${summaryText})`
    : summaryText;

  const prodById = new Map(appState.products.map((p) => [Number(p.id), p]));
  const suggestionsByCode = {};
  for (const it of order.items) {
    const prod = prodById.get(Number(it.productId)) || appState.products.find((p) => p.name === it.name);
    for (const req of (prod?.bomRecipe || [])) {
      const addQty = Number(req.qtyPerUnit || 0) * Number(it.qty || 0);
      suggestionsByCode[req.code] = (suggestionsByCode[req.code] || 0) + addQty;
    }
  }

  const inv = appState.branchInventory[order.branchId] || [];
  $('bomFieldsContainer').innerHTML = inv.map((m) => {
    const code = getMaterialCode(m);
    const recipeSug = +(suggestionsByCode[code] || 0).toFixed(3);
    const initialVal = order.bomUpdated ? 0 : recipeSug;
    return `
      <div class="bom-row">
        <div>
          <strong>${esc(m.name)}</strong>
          <div class="num" style="font-size:0.78rem; color:var(--muted);">
            Stok saat ini: ${esc(m.qty)} ${esc(m.unit)} · Saran resep SKU: ${esc(recipeSug)} ${esc(m.unit)}
          </div>
        </div>
        <div>
          <input type="number" inputmode="decimal" step="0.001" min="0" data-bom-mat="${esc(m.id)}" aria-label="Pemakaian ${esc(m.name)} (${esc(m.unit)})" value="${esc(initialVal)}" />
        </div>
      </div>
    `;
  }).join('');

  openModal('bomModal', '[data-bom-mat]');
}

async function handleBomSubmit(e) {
  e.preventDefault();
  const order = appState.orders.find((o) => o.id === pendingBomOrderId);
  if (!order) return;
  const submitBtn = e.target.querySelector('button[type="submit"]');
  if (submitBtn) submitBtn.disabled = true;

  try {
    const inv = appState.branchInventory[order.branchId] || [];
    const planned = [];
    for (const inp of document.querySelectorAll('[data-bom-mat]')) {
      const used = Math.max(0, Number(inp.value) || 0);
      const mat = inv.find((i) => i.id === inp.dataset.bomMat);
      if (mat && used > 0) {
        if (used > Number(mat.qty)) {
          showToast(`Stok ${mat.name} tidak mencukupi (tersedia ${mat.qty} ${mat.unit}).`);
          inp.focus();
          return;
        }
        planned.push({ mat, used });
      }
    }

    let hitCritical = false;
    for (const { mat, used } of planned) {
      mat.qty = Math.max(0, +(Number(mat.qty) - used).toFixed(3));
      if (mat.qty <= mat.safety) hitCritical = true;
    }

    if (planned.length > 0) {
      if (!Array.isArray(appState.bomDeductions)) appState.bomDeductions = [];
      appState.bomDeductions.unshift({
        id: uid('BOM'),
        orderId: order.id,
        branchId: order.branchId,
        items: planned.map(({ mat, used }) => ({
          itemId: mat.id,
          code: getMaterialCode(mat),
          name: mat.name,
          qty: used,
          unit: mat.unit
        })),
        createdAt: new Date().toISOString()
      });
    }

    order.bomUpdated = true;
    closeModal('bomModal');
    await persistAndRender();
    showToast(hitCritical
      ? `Stok BOM dipotong. Peringatan: ada bahan menyentuh Safety Stock di ${branchName(order.branchId)}.`
      : `Stok BOM untuk ${order.id} berhasil dipotong.`);
  } finally {
    if (submitBtn) submitBtn.disabled = false;
  }
}

function buildPoRecord(branchId, mat, override = null) {
  const code = getMaterialCode(mat);
  const offers = getSupplierOffersForMaterial(code);
  const defaultOffer = offers[0] || {
    supplierId: mat.supplierId || 'SUP-01',
    supplierName: mat.supplier,
    unitPrice: 0
  };
  const need = override?.qty != null
    ? Math.max(0.1, Number(override.qty))
    : Math.max(10, Math.ceil(Number(mat.safety) * 2 - Number(mat.qty)));
  const unitPrice = Math.max(0, Math.round(Number(override?.unitPrice ?? defaultOffer.unitPrice) || 0));
  const supplierId = String(override?.supplierId || defaultOffer.supplierId);
  const supplier = String(override?.supplier || defaultOffer.supplierName || mat.supplier);
  const po = {
    noPo: uid('PO'),
    branchId,
    itemId: mat.id,
    itemName: mat.name,
    qty: need,
    receivedQty: 0,
    unit: mat.unit,
    supplierId,
    supplier,
    unitPrice,
    totalAmount: Math.round(need * unitPrice),
    status: 'Menunggu Penerimaan',
    createdAt: new Date().toISOString()
  };
  appState.purchaseOrders.unshift(po);
  return po;
}

function updatePoPriceSummary() {
  const sel = $('poSupplierSelect');
  const qtyInp = $('poQtyInput');
  if (!sel || !qtyInp) return;
  const opt = sel.selectedOptions?.[0];
  const unitPrice = Number(opt?.dataset.price || 0);
  const qty = Math.max(0, Number(qtyInp.value) || 0);
  if ($('poUnitPriceText')) $('poUnitPriceText').textContent = fmtRp(unitPrice);
  if ($('poTotalText')) $('poTotalText').textContent = fmtRp(Math.round(unitPrice * qty));
}

function openPoModal(branchId, mat) {
  const code = getMaterialCode(mat);
  const offers = getSupplierOffersForMaterial(code);
  const fallbackOffer = offers.length ? offers : [{
    supplierId: mat.supplierId || 'SUP-01',
    supplierName: mat.supplier,
    unit: mat.unit,
    unitPrice: 0,
    isPrimary: true
  }];
  pendingPoTarget = { branchId, mat };
  $('poItemName').textContent = `${mat.name} — Cabang ${branchName(branchId)}`;
  $('poSupplierSelect').innerHTML = fallbackOffer.map((o) => `
    <option value="${esc(o.supplierId)}" data-price="${esc(o.unitPrice)}" data-sup-name="${esc(o.supplierName)}">
      ${esc(o.supplierName)} — ${esc(fmtRp(o.unitPrice))}/${esc(o.unit || mat.unit)}${o.isPrimary ? ' (Utama)' : ''}
    </option>
  `).join('');
  $('poQtyInput').value = String(Math.max(10, Math.ceil(Number(mat.safety) * 2 - Number(mat.qty))));
  updatePoPriceSummary();
  openModal('poModal', '#poSupplierSelect');
}

async function handlePoSubmit(e) {
  e.preventDefault();
  if (!pendingPoTarget) return;
  const { branchId, mat } = pendingPoTarget;
  const sel = $('poSupplierSelect');
  const opt = sel?.selectedOptions?.[0];
  const qty = Math.max(0.1, Number($('poQtyInput').value) || 0);
  if (!(qty > 0)) return;
  const unitPrice = Number(opt?.dataset.price || 0);
  const supplierId = sel.value;
  const supplier = opt?.dataset.supName || mat.supplier;

  const po = buildPoRecord(branchId, mat, { qty, unitPrice, supplierId, supplier });
  pendingPoTarget = null;
  closeModal('poModal');
  activeAdminTab = 'po';
  syncHash(true);
  await persistAndRender();
  showToast(`${po.noPo} dibuat ke ${po.supplier} (${po.qty} ${po.unit} · ${fmtRp(po.totalAmount)}).`);
}

function openReceiptModal(noPo) {
  const po = appState.purchaseOrders.find((p) => p.noPo === noPo);
  if (!po) return;
  const remaining = Math.max(0, +(Number(po.qty) - Number(po.receivedQty || 0)).toFixed(2));
  if (remaining <= 0 || po.status === 'Diterima' || po.status === 'Diterima - Rusak (Retur)') {
    showToast(`PO ${noPo} sudah diterima penuh.`);
    return;
  }
  pendingReceiptPoNo = noPo;
  $('receiptPoInfo').textContent = `${po.noPo} — ${po.itemName} (Sisa ${remaining} dari ${po.qty} ${po.unit}) dari ${po.supplier}`;
  $('receiptQtyInput').max = String(remaining);
  $('receiptQtyInput').value = String(remaining);
  $('receiptQcSelect').value = 'Sangat Segar';
  const sup = (appState.suppliers || []).find((s) => s.id === po.supplierId || s.name === po.supplier);
  if ($('poPayTermsSelect') && sup?.defaultTerms) {
    $('poPayTermsSelect').value = sup.defaultTerms;
  }
  openModal('receiptModal', '#receiptQtyInput');
}

async function handleReceiptSubmit(e) {
  e.preventDefault();
  const po = appState.purchaseOrders.find((p) => p.noPo === pendingReceiptPoNo);
  if (!po) return;
  const remaining = Math.max(0, +(Number(po.qty) - Number(po.receivedQty || 0)).toFixed(2));
  const qtyRec = +(Number($('receiptQtyInput').value) || 0).toFixed(2);
  if (qtyRec <= 0 || qtyRec > remaining) {
    showToast(`Jumlah diterima harus antara 0.1 hingga ${remaining} ${po.unit}.`);
    $('receiptQtyInput').focus();
    return;
  }

  const submitBtn = e.target.querySelector('button[type="submit"]');
  if (submitBtn) submitBtn.disabled = true;

  try {
    const qc = $('receiptQcSelect').value;
    const payTerms = $('poPayTermsSelect')?.value || 'Net 14';
    const noTerima = uid('GRN');
    const noFaktur = uid('FAK');

    appState.goodsReceipts.unshift({
      noTerima,
      noPo: po.noPo,
      branchId: po.branchId,
      qty: qtyRec,
      qc,
      createdAt: new Date().toISOString()
    });

    po.receivedQty = +(Number(po.receivedQty || 0) + qtyRec).toFixed(2);
    const isComplete = po.receivedQty >= Number(po.qty) - 0.001;
    if (qc === 'Rusak / Reject') {
      po.status = isComplete ? 'Diterima - Rusak (Retur)' : 'Gantung (Parsial)';
    } else {
      po.status = isComplete ? 'Diterima' : 'Gantung (Parsial)';
    }

    const grossAmount = Math.round(qtyRec * Number(po.unitPrice || 0));
    if (!Array.isArray(appState.supplierInvoices)) appState.supplierInvoices = [];
    appState.supplierInvoices.unshift({
      noFaktur,
      noTerima,
      noPo: po.noPo,
      branchId: po.branchId,
      supplier: po.supplier,
      grossAmount,
      returnDeduction: 0,
      netAmount: grossAmount,
      paymentTerms: payTerms,
      status: 'Belum Lunas',
      createdAt: new Date().toISOString()
    });

    const inv = appState.branchInventory[po.branchId] || [];
    const mat = inv.find((m) => m.id === po.itemId);
    if (mat && qc !== 'Rusak / Reject') {
      mat.qc = qc;
      mat.qty = +(Number(mat.qty) + qtyRec).toFixed(2);
    }

    const willRetur = qc === 'Rusak / Reject';
    if (willRetur) document.body.classList.add('modal-switching');
    closeModal('receiptModal');
    await persistAndRender();

    if (willRetur) {
      openReturModal({
        branchId: po.branchId,
        itemId: po.itemId,
        itemName: po.itemName,
        unit: po.unit,
        supplierId: po.supplierId,
        supplier: po.supplier,
        unitPrice: Number(po.unitPrice || 0),
        qty: qtyRec,
        maxQty: qtyRec,
        refNo: noTerima,
        noFaktur,
        fromReceipt: true,
        reason: 'Mutu PO dinilai Rusak / Reject saat penerimaan gudang'
      });
      requestAnimationFrame(() => document.body.classList.remove('modal-switching'));
    } else {
      const msgStatus = po.status === 'Gantung (Parsial)'
        ? `Penerimaan parsial ${noTerima} & Faktur ${noFaktur} tersimpan (PO Gantung).`
        : `Penerimaan ${noTerima} & Faktur ${noFaktur} tersimpan. Stok ${po.itemName} bertambah.`;
      showToast(msgStatus);
    }
  } finally {
    if (submitBtn) submitBtn.disabled = false;
    if (document.body.classList.contains('modal-switching')) {
      requestAnimationFrame(() => document.body.classList.remove('modal-switching'));
    }
  }
}

function openReturModal(draft) {
  pendingReturDraft = draft;
  const maxQty = Math.max(0.1, Number(draft.maxQty ?? draft.qty ?? 1));
  $('returSubtitle').textContent = `${branchName(draft.branchId)} — ${draft.itemName} (Ref: ${draft.refNo})`;
  $('returSupplierInput').value = draft.supplier;
  $('returQtyInput').max = String(maxQty);
  $('returQtyInput').value = String(Math.min(maxQty, Math.max(0.1, Number(draft.qty) || 0.1)));
  $('returReasonInput').value = draft.reason;
  openModal('returModal', '#returReasonInput');
}

function cancelReturModal() {
  if (pendingReturDraft?.fromStockQc) {
    const sel = [...($('adminStockBody')?.querySelectorAll('[data-stock-qc]') || [])]
      .find((el) => el.dataset.stockQc === pendingReturDraft.itemId);
    if (sel) sel.value = pendingReturDraft.prevQc || 'Sangat Segar';
  }
  pendingReturDraft = null;
  closeModal('returModal');
}

async function handleReturSubmit(e) {
  e.preventDefault();
  if (!pendingReturDraft) return;
  if (appState.supplierReturns.some((r) => r.refNo === pendingReturDraft.refNo)) {
    pendingReturDraft = null;
    closeModal('returModal');
    showToast('Dokumen retur untuk referensi ini sudah tercatat (1:1).');
    return;
  }

  const maxQty = Math.max(0.1, Number(pendingReturDraft.maxQty ?? pendingReturDraft.qty ?? 1));
  const retQty = +(Number($('returQtyInput').value) || 0).toFixed(2);
  if (retQty < 0.1 || retQty > maxQty) {
    showToast(`Jumlah retur harus antara 0.1 hingga ${maxQty} ${pendingReturDraft.unit}.`);
    $('returQtyInput').focus();
    return;
  }

  const submitBtn = e.target.querySelector('button[type="submit"]');
  if (submitBtn) submitBtn.disabled = true;

  try {
    const supplierVal = $('returSupplierInput').value.trim();
    const invList = appState.branchInventory[pendingReturDraft.branchId] || [];
    const mat = invList.find((m) => m.id === pendingReturDraft.itemId);
    if (pendingReturDraft.fromStockQc && mat) {
      mat.qc = 'Rusak / Reject';
      mat.qty = Math.max(0, +(Number(mat.qty) - retQty).toFixed(2));
    }

    const matCode = mat ? getMaterialCode(mat) : String(pendingReturDraft.itemId || '').split('-').pop();
    const unitPrice = Number(pendingReturDraft.unitPrice)
      || Number((appState.supplierMaterials || []).find((sm) =>
          sm.materialCode === matCode && (!pendingReturDraft.supplierId || sm.supplierId === pendingReturDraft.supplierId)
        )?.unitPrice || 0);
    const deductAmount = Math.round(retQty * unitPrice);

    const invoices = appState.supplierInvoices || [];
    const linkedInvoice = pendingReturDraft.noFaktur
      ? invoices.find((inv) => inv.noFaktur === pendingReturDraft.noFaktur)
      : invoices.find((inv) => inv.branchId === pendingReturDraft.branchId && inv.supplier === supplierVal && Number(inv.netAmount) > 0);
    if (linkedInvoice && deductAmount > 0) {
      linkedInvoice.returnDeduction = Math.min(linkedInvoice.grossAmount, Number(linkedInvoice.returnDeduction || 0) + deductAmount);
      linkedInvoice.netAmount = Math.max(0, Number(linkedInvoice.grossAmount) - linkedInvoice.returnDeduction);
    }

    const noRetur = uid('RET');
    appState.supplierReturns.unshift({
      noRetur,
      refNo: pendingReturDraft.refNo,
      noFaktur: linkedInvoice?.noFaktur || pendingReturDraft.noFaktur || null,
      branchId: pendingReturDraft.branchId,
      itemName: pendingReturDraft.itemName,
      unit: pendingReturDraft.unit,
      supplier: supplierVal,
      qty: retQty,
      returnValue: deductAmount,
      reason: $('returReasonInput').value.trim(),
      status: 'Menunggu Penggantian Supplier',
      createdAt: new Date().toISOString()
    });

    pendingReturDraft = null;
    closeModal('returModal');
    activeAdminTab = 'returns';
    syncHash(true);
    await persistAndRender();
    showToast(linkedInvoice
      ? `Retur ${noRetur} tersimpan & memotong Faktur ${linkedInvoice.noFaktur} (${fmtRp(deductAmount)}).`
      : `Form Retur ${noRetur} tersimpan & stok cabang disesuaikan.`);
  } finally {
    if (submitBtn) submitBtn.disabled = false;
  }
}

// ==================== EVENT BINDINGS ====================
function setCartDrawerOpen(open) {
  const panel = $('cartPanel');
  const backdrop = $('cartDrawerBackdrop');
  const toggle = $('mobileCartToggle');
  if (!panel) return;
  panel.classList.remove('is-dragging');
  panel.style.transform = '';
  if (backdrop) {
    backdrop.style.transition = '';
    backdrop.style.opacity = '';
  }
  const wasOpen = panel.dataset.drawerOpen === 'true';
  if (open) {
    if (!wasOpen) lastFocusedBeforeDrawer = document.activeElement;
    panel.dataset.drawerOpen = 'true';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    if (backdrop) backdrop.dataset.open = 'true';
    if (toggle) toggle.setAttribute('aria-expanded', 'true');
    document.body.style.overflow = 'hidden';
    syncBackgroundInert();
    const closeBtn = $('closeCartDrawerBtn') || panel.querySelector('button, input, select');
    if (closeBtn) setTimeout(() => closeBtn.focus({ preventScroll: true }), 16);
  } else {
    delete panel.dataset.drawerOpen;
    panel.removeAttribute('role');
    panel.removeAttribute('aria-modal');
    if (backdrop) delete backdrop.dataset.open;
    if (toggle) toggle.setAttribute('aria-expanded', 'false');
    document.body.style.overflow = '';
    syncBackgroundInert();
    if (wasOpen) {
      const target = toggle?.isConnected ? toggle : lastFocusedBeforeDrawer;
      if (target && typeof target.focus === 'function') {
        target.focus({ preventScroll: true });
      }
      lastFocusedBeforeDrawer = null;
    }
  }
}

function setPickupScheduleOpen(open, { immediate = false } = {}) {
  const el = $('pickupScheduleFields');
  if (!el) return;
  clearTimeout(pickupHideTimer);

  if (open) {
    const wasHidden = el.classList.contains('hidden');
    if (wasHidden) el.classList.remove('hidden');
    if (el.dataset.open !== 'true') {
      if (wasHidden) void el.offsetWidth;
      el.dataset.open = 'true';
    }
    return;
  }

  delete el.dataset.open;
  if (immediate) {
    el.classList.add('hidden');
    return;
  }
  if (el.classList.contains('hidden')) return;

  const finish = () => {
    clearTimeout(pickupHideTimer);
    if (el.dataset.open !== 'true') el.classList.add('hidden');
  };
  const onEnd = (e) => {
    if (e.target !== el) return;
    el.removeEventListener('transitionend', onEnd);
    finish();
  };
  el.addEventListener('transitionend', onEnd);
  pickupHideTimer = setTimeout(() => {
    el.removeEventListener('transitionend', onEnd);
    finish();
  }, prefersReducedMotion() ? 140 : 220);
}

function bindToastSwipe() {
  const el = $('toast');
  if (!el) return;
  const drag = { active: false, pointerId: null, startY: 0, startTime: 0, sampleY: 0, sampleTime: 0, dy: 0 };

  el.addEventListener('pointerdown', (e) => {
    if (e.button && e.button !== 0) return;
    if (el.dataset.open !== 'true') return;
    clearTimeout(toastTimer);
    el.setPointerCapture?.(e.pointerId);
    el.classList.add('is-dragging');
    const now = performance.now();
    drag.active = true;
    drag.pointerId = e.pointerId;
    drag.startY = e.clientY;
    drag.startTime = now;
    drag.sampleY = e.clientY;
    drag.sampleTime = now;
    drag.dy = 0;
  });

  el.addEventListener('pointermove', (e) => {
    if (!drag.active || e.pointerId !== drag.pointerId) return;
    const now = performance.now();
    if (now - drag.sampleTime > 48) {
      drag.sampleY = e.clientY;
      drag.sampleTime = now;
    }
    drag.dy = Math.max(0, e.clientY - drag.startY);
    el.style.transform = `translateY(${drag.dy}px)`;
  });

  const finishDrag = (e, cancelled) => {
    if (!drag.active || e.pointerId !== drag.pointerId) return;
    drag.active = false;
    el.releasePointerCapture?.(e.pointerId);
    el.classList.remove('is-dragging');

    const now = performance.now();
    const dt = Math.max(1, now - drag.sampleTime);
    const instantVel = (e.clientY - drag.sampleY) / dt;
    const avgVel = drag.dy / Math.max(1, now - drag.startTime);
    const velocity = Math.max(instantVel, avgVel);

    void el.offsetWidth;
    el.style.transform = '';

    if (!cancelled && (velocity > 0.11 || drag.dy > 36)) {
      dismissToast();
    } else {
      scheduleToastDismiss();
    }
  };

  el.addEventListener('pointerup', (e) => finishDrag(e, false));
  el.addEventListener('pointercancel', (e) => finishDrag(e, true));
}

function bindGlobalModalKeys() {
  const isModalOpen = (id) => $(id)?.dataset.open === 'true';

  document.addEventListener('keydown', (e) => {
    const activeModal = [...document.querySelectorAll('.modal-backdrop[data-open="true"]')].pop();
    const drawerPanel = $('cartPanel');
    const drawerOpen = drawerPanel?.dataset.drawerOpen === 'true';
    const trapContainer = activeModal || (drawerOpen ? drawerPanel : null);

    if (e.key === 'Tab' && trapContainer) {
      const focusables = [...trapContainer.querySelectorAll('button:not(:disabled), input:not([type="hidden"]):not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href]')]
        .filter((el) => el.offsetParent !== null);
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
      return;
    }
    if (e.key !== 'Escape') return;
    if (ENTRY === 'customer') {
      if (isModalOpen('receiptPrintModal')) closeModal('receiptPrintModal');
      else if (isModalOpen('qrisModal')) {
        if (!$('confirmQrisBtn')?.disabled) closeModal('qrisModal');
      }
      else if (isModalOpen('pickupModal')) closeModal('pickupModal');
      else if (isModalOpen('ratingModal')) closeModal('ratingModal');
      else if (isModalOpen('promoModal') && activePromoCode) closeModal('promoModal');
      else if (drawerOpen) setCartDrawerOpen(false);
    } else {
      if (isModalOpen('returModal')) {
        cancelReturModal();
        return;
      }
      for (const id of ['bomModal', 'poModal', 'receiptModal', 'cloudModal']) {
        if (isModalOpen(id)) {
          closeModal(id);
          return;
        }
      }
      if (isModalOpen('pinModal') && (unlocked.adminBranch || unlocked.isOwner)) {
        closeModal('pinModal');
      }
    }
  });

  // Backdrop click dismiss for non-mandatory modals
  if (ENTRY === 'customer') {
    $('qrisModal')?.addEventListener('click', (e) => {
      if (e.target === $('qrisModal') && !$('confirmQrisBtn')?.disabled) closeModal('qrisModal');
    });
    for (const id of ['pickupModal', 'ratingModal', 'receiptPrintModal']) {
      $(id)?.addEventListener('click', (e) => {
        if (e.target === $(id)) closeModal(id);
      });
    }
    $('promoModal')?.addEventListener('click', (e) => {
      if (e.target === $('promoModal') && activePromoCode) closeModal('promoModal');
    });
  } else {
    for (const id of ['bomModal', 'poModal', 'receiptModal', 'cloudModal']) {
      $(id)?.addEventListener('click', (e) => {
        if (e.target === $(id)) closeModal(id);
      });
    }
    $('returModal')?.addEventListener('click', (e) => {
      if (e.target === $('returModal')) cancelReturModal();
    });
    $('pinModal')?.addEventListener('click', (e) => {
      if (e.target === $('pinModal') && (unlocked.adminBranch || unlocked.isOwner)) closeModal('pinModal');
    });
  }
}

function bindEvents() {
  bindGlobalModalKeys();
  bindToastSwipe();
  if (ENTRY === 'customer') bindCustomerEvents();
  else bindStaffEvents();
}

function toLocalDateKey(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function populatePickupHours() {
  const dateSel = $('pickupDateSelect');
  const hourSel = $('pickupHourSelect');
  if (!dateSel || !hourSel) return;
  const prevHour = hourSel.value;
  const now = new Date();
  const todayKey = toLocalDateKey(now);
  const isToday = dateSel.value === todayKey;
  const minHour = isToday ? Math.max(8, now.getHours() + 1) : 8;
  const hours = [];
  for (let h = minHour; h <= 22; h++) {
    const hh = String(h).padStart(2, '0');
    hours.push(`<option value="${hh}">${hh}</option>`);
  }
  hourSel.innerHTML = hours.length ? hours.join('') : '<option value="22">22</option>';
  if (prevHour && [...hourSel.options].some((o) => o.value === prevHour)) {
    hourSel.value = prevHour;
  }
}

function populatePickupOptions() {
  const dateSel = $('pickupDateSelect');
  const hourSel = $('pickupHourSelect');
  const minSel = $('pickupMinSelect');
  if (!dateSel || !hourSel || !minSel) return;

  const prevDate = dateSel.value;
  const prevMin = minSel.value;
  const fmt = new Intl.DateTimeFormat('id-ID', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });
  const now = new Date();
  const startOffset = now.getHours() >= 22 ? 1 : 0;
  const days = [];
  for (let i = startOffset; i < startOffset + 4; i++) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
    const key = toLocalDateKey(d);
    const label = fmt.format(d);
    days.push(`<option value="${esc(key)}" data-label="${esc(label)}">${esc(label)}</option>`);
  }
  dateSel.innerHTML = days.join('');
  if (prevDate && [...dateSel.options].some((o) => o.value === prevDate)) {
    dateSel.value = prevDate;
  }
  populatePickupHours();

  minSel.innerHTML = ['00', '15', '30', '45'].map((m) => `<option value="${m}">${m}</option>`).join('');
  if (prevMin && [...minSel.options].some((o) => o.value === prevMin)) {
    minSel.value = prevMin;
  }
}

function bindCustomerEvents() {
  populatePickupOptions();
  $('pickupDateSelect')?.addEventListener('change', populatePickupHours);

  $('openPickupBtn').addEventListener('click', () => {
    populatePickupOptions();
    const radio = document.querySelector(`input[name="pickupMode"][value="${pickupState.mode}"]`);
    if (radio) radio.checked = true;
    setPickupScheduleOpen(pickupState.mode === 'schedule', { immediate: true });
    openModal('pickupModal');
  });
  $('cancelPickupBtn').addEventListener('click', () => closeModal('pickupModal'));
  document.querySelectorAll('input[name="pickupMode"]').forEach((r) => {
    r.addEventListener('change', () => {
      setPickupScheduleOpen(r.value === 'schedule' && r.checked);
    });
  });
  $('pickupForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const mode = document.querySelector('input[name="pickupMode"]:checked')?.value || 'now';
    if (mode === 'schedule') {
      const dateSel = $('pickupDateSelect');
      const d = dateSel.selectedOptions?.[0]?.dataset.label || dateSel.value;
      const hh = $('pickupHourSelect').value;
      const mm = $('pickupMinSelect').value;
      pickupState = { mode: 'schedule', label: `${d}, ${hh}:${mm}` };
    } else {
      pickupState = { mode: 'now', label: 'Diambil Sekarang' };
    }
    saveCustomerSession();
    closeModal('pickupModal');
    renderCustomer();
    showToast(`Waktu ambil diatur: ${pickupState.label}.`);
  });

  $('customerHistoryList').addEventListener('click', (e) => {
    const toggleAll = e.target.closest('[data-toggle-history-all]');
    if (toggleAll) {
      showAllCustomerHistory = !showAllCustomerHistory;
      renderCustomerHistory();
      return;
    }
    const pageBtn = e.target.closest('[data-cust-page]');
    if (pageBtn) {
      activeCustomerPage = pageBtn.dataset.custPage || 'katalog';
      syncHash(true);
      renderCustomer();
      return;
    }
    const printOid = e.target.closest('[data-print-order]')?.dataset.printOrder;
    if (printOid) {
      openReceiptPrintModal(printOid);
      return;
    }
    const oid = e.target.closest('[data-rate-order]')?.dataset.rateOrder;
    if (!oid) return;
    if (!myOrderIds.has(oid)) {
      showToast('Rating hanya dapat diubah untuk pesanan yang dibuat dari perangkat ini.');
      return;
    }
    const o = appState.orders.find((x) => x.id === oid);
    if (!o) return;
    pendingOrderForRating = oid;
    selectedRatingStars = Number(o.rating) || 5;
    updateStarButtons();
    $('ratingOrderTitle').textContent = `Beri Rating — ${oid}`;
    $('ratingReviewInput').value = o.review || '';
    openModal('ratingModal', '#submitRatingBtn');
  });
  $('cancelRatingBtn').addEventListener('click', () => closeModal('ratingModal'));
  $('closeReceiptPrintBtn')?.addEventListener('click', () => closeModal('receiptPrintModal'));
  $('closeReceiptPrintFooterBtn')?.addEventListener('click', () => closeModal('receiptPrintModal'));
  $('printReceiptBtn')?.addEventListener('click', () => window.print());

  const clearPromoErr = () => {
    const err = $('promoErrorText');
    if (err) {
      err.textContent = '';
      err.classList.add('hidden');
    }
    $('promoInput')?.removeAttribute('aria-invalid');
  };

  $('promoInput')?.addEventListener('input', clearPromoErr);
  document.querySelectorAll('[data-sample-code]').forEach((btn) => {
    btn.addEventListener('click', () => {
      clearPromoErr();
      $('promoInput').value = btn.dataset.sampleCode;
      $('promoInput').focus();
    });
  });

  $('promoForm').noValidate = true;
  $('promoForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const val = $('promoInput').value.trim().toUpperCase();
    if (!val) {
      const err = $('promoErrorText');
      if (err) {
        err.textContent = 'Kode promo tidak boleh kosong atau hanya spasi.';
        err.classList.remove('hidden');
      }
      $('promoInput')?.setAttribute('aria-invalid', 'true');
      $('promoInput')?.focus();
      return;
    }
    clearPromoErr();
    activePromoCode = val;
    saveCustomerSession();
    const camp = findCampaign(val);
    if (camp && camp.active) showToast(`Kode ${val} aktif. Diskon ${camp.discountPct}% diterapkan.`);
    else if (camp && !camp.active) showToast(`Kampanye ${val} nonaktif (diskon 0%).`);
    else showToast(`Kode promo ${val} tercatat (diskon 0%).`);
    closeModal('promoModal');
    renderCustomer();
  });

  $('cancelPromoBtn').addEventListener('click', () => {
    if (activePromoCode) closeModal('promoModal');
  });

  $('changePromoBtn').addEventListener('click', () => {
    clearPromoErr();
    $('promoInput').value = activePromoCode;
    openModal('promoModal', '#promoInput');
  });

  $('customerBranchSelect').addEventListener('change', (e) => {
    selectedCustomerBranch = e.target.value;
    saveCustomerSession();
    if (cart.length > 0) showToast(`Cabang pesanan diubah ke ${branchName(selectedCustomerBranch)}.`);
    renderCustomer();
  });

  document.querySelectorAll('[data-cust-page]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const page = btn.dataset.custPage;
      if (!page) return;
      activeCustomerPage = page;
      syncHash(true);
      renderCustomer();
      window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
    });
  });

  $('categoryTabs')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-cat]');
    if (!btn) return;
    activeCustomerPage = 'katalog';
    activeCategory = btn.dataset.cat || 'all';
    syncHash(true);
    renderCustomer();
  });

  $('jumpBirthdayBtn')?.addEventListener('click', () => {
    activeCustomerPage = 'katalog';
    activeCategory = $('jumpBirthdayBtn').dataset.jumpCat || 'birthday';
    syncHash(true);
    renderCustomer();
    $('categoryTabs')?.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' });
  });

  $('mobileCartToggle')?.addEventListener('click', () => {
    setCartDrawerOpen($('cartPanel')?.dataset.drawerOpen !== 'true');
  });
  $('closeCartDrawerBtn')?.addEventListener('click', () => setCartDrawerOpen(false));
  $('cartDrawerBackdrop')?.addEventListener('click', () => setCartDrawerOpen(false));

  const desktopMq = window.matchMedia?.('(min-width: 921px)');
  desktopMq?.addEventListener?.('change', (e) => {
    if (e.matches && $('cartPanel')?.dataset.drawerOpen === 'true') setCartDrawerOpen(false);
  });

  const cartPanel = $('cartPanel');
  const drawerHandle = cartPanel?.querySelector('.drawer-handle');
  const drawerBackdrop = $('cartDrawerBackdrop');
  if (cartPanel && drawerHandle) {
    const drag = { active: false, pointerId: null, startY: 0, startTime: 0, sampleY: 0, sampleTime: 0, dy: 0 };

    drawerHandle.addEventListener('pointerdown', (e) => {
      if (e.button && e.button !== 0) return;
      if (cartPanel.dataset.drawerOpen !== 'true') return;
      drawerHandle.setPointerCapture?.(e.pointerId);
      cartPanel.classList.add('is-dragging');
      if (drawerBackdrop) drawerBackdrop.style.transition = 'none';
      const now = performance.now();
      drag.active = true;
      drag.pointerId = e.pointerId;
      drag.startY = e.clientY;
      drag.startTime = now;
      drag.sampleY = e.clientY;
      drag.sampleTime = now;
      drag.dy = 0;
    });

    drawerHandle.addEventListener('pointermove', (e) => {
      if (!drag.active || e.pointerId !== drag.pointerId) return;
      const now = performance.now();
      if (now - drag.sampleTime > 48) {
        drag.sampleY = e.clientY;
        drag.sampleTime = now;
      }
      drag.dy = Math.max(0, e.clientY - drag.startY);
      cartPanel.style.transform = `translateY(${drag.dy}px)`;
      if (drawerBackdrop) {
        const ratio = Math.max(0, 1 - drag.dy / Math.max(240, cartPanel.offsetHeight || 360));
        drawerBackdrop.style.opacity = String(ratio);
      }
    });

    const finishDrawerDrag = (e, cancelled) => {
      if (!drag.active || e.pointerId !== drag.pointerId) return;
      drag.active = false;
      drawerHandle.releasePointerCapture?.(e.pointerId);
      cartPanel.classList.remove('is-dragging');

      const now = performance.now();
      const dt = Math.max(1, now - drag.sampleTime);
      const instantVel = (e.clientY - drag.sampleY) / dt;
      const avgVel = drag.dy / Math.max(1, now - drag.startTime);
      const velocity = Math.max(instantVel, avgVel);

      if (drawerBackdrop) drawerBackdrop.style.transition = '';
      void cartPanel.offsetWidth;
      cartPanel.style.transform = '';
      if (drawerBackdrop) drawerBackdrop.style.opacity = '';

      if (!cancelled && (velocity > 0.11 || drag.dy > 90)) {
        setCartDrawerOpen(false);
      }
    };

    drawerHandle.addEventListener('pointerup', (e) => finishDrawerDrag(e, false));
    drawerHandle.addEventListener('pointercancel', (e) => finishDrawerDrag(e, true));
  }

  $('productGrid').addEventListener('change', (e) => {
    const sel = e.target.closest('[data-variant-select]');
    if (!sel) return;
    const pid = Number(sel.dataset.variantSelect);
    if (pid) {
      selectedVariants[pid] = sel.value;
      saveCustomerSession();
      renderCustomer();
    }
  });

  $('productGrid').addEventListener('click', (e) => {
    const resetCat = e.target.closest('[data-cat-reset]')?.dataset.catReset;
    if (resetCat) {
      activeCategory = resetCat;
      syncHash(true);
      renderCustomer();
      return;
    }
    const addKey = e.target.closest('[data-add-cart]')?.dataset.addCart;
    const incKey = e.target.closest('[data-inc-cart]')?.dataset.incCart;
    const decKey = e.target.closest('[data-dec-cart]')?.dataset.decCart;
    const key = addKey || incKey || decKey;
    if (!key) return;
    const [pidStr, ...varParts] = key.split('::');
    const pid = Number(pidStr);
    const variant = varParts.join('::');
    const prod = appState.products.find((p) => p.id === pid);
    if (!prod) return;
    if (addKey || incKey) {
      const avail = getProductAvailability(prod, selectedCustomerBranch);
      if (!avail.available) {
        showToast(`${prod.name} sedang tidak tersedia di ${branchName(selectedCustomerBranch)} (${avail.reason}).`);
        return;
      }
    }
    const existing = cart.find((c) => getCartKey(c.productId, c.variant) === key);
    if (addKey || incKey) {
      if (existing) existing.qty += 1;
      else {
        cart.push({
          productId: prod.id,
          ...(variant ? { variant } : {}),
          name: variant ? `${prod.name} (${variant})` : prod.name,
          price: prod.price,
          qty: 1
        });
      }
    } else if (decKey && existing) {
      existing.qty -= 1;
      if (existing.qty <= 0) {
        cart = cart.filter((c) => getCartKey(c.productId, c.variant) !== key);
      }
    }
    saveCustomerSession();
    renderCustomer();
  });

  $('cartList').addEventListener('click', (e) => {
    const rmKey = e.target.closest('[data-rm-cart]')?.dataset.rmCart;
    if (!rmKey) return;
    cart = cart.filter((c) => getCartKey(c.productId, c.variant) !== rmKey);
    saveCustomerSession();
    renderCustomer();
  });

  const setFieldErr = (inputId, errId, msg) => {
    const inp = $(inputId);
    const err = $(errId);
    if (msg) {
      inp.setAttribute('aria-invalid', 'true');
      err.textContent = msg;
      err.classList.remove('hidden');
    } else {
      inp.removeAttribute('aria-invalid');
      err.textContent = '';
      err.classList.add('hidden');
    }
  };
  $('custNameInput').addEventListener('input', () => {
    if ($('custNameInput').value.trim()) setFieldErr('custNameInput', 'custNameErr', '');
    saveCustomerSession();
  });
  $('custWaInput').addEventListener('input', () => {
    if (isValidWaNumber($('custWaInput').value)) setFieldErr('custWaInput', 'custWaErr', '');
    saveCustomerSession();
  });

  $('checkoutQrisBtn').addEventListener('click', () => {
    const name = $('custNameInput').value.trim();
    const wa = $('custWaInput').value.trim();
    setFieldErr('custNameInput', 'custNameErr', '');
    setFieldErr('custWaInput', 'custWaErr', '');
    if (!name) {
      setFieldErr('custNameInput', 'custNameErr', 'Isi nama pemesan terlebih dahulu.');
      $('custNameInput').focus();
      return;
    }
    if (!isValidWaNumber(wa)) {
      setFieldErr('custWaInput', 'custWaErr', 'Isi nomor WhatsApp Indonesia yang valid (awal 0 atau 62, 9–15 digit).');
      $('custWaInput').focus();
      return;
    }
    const unavailableItem = cart.find((c) => {
      const prod = appState.products.find((p) => p.id === c.productId);
      return prod && !getProductAvailability(prod, selectedCustomerBranch).available;
    });
    if (unavailableItem) {
      showToast(`Hapus "${unavailableItem.name}" dulu karena bahan habis/reject di ${branchName(selectedCustomerBranch)}.`);
      return;
    }
    const discPct = getActiveDiscountPct();
    const { total } = computeCartTotals(cart, discPct);
    $('qrisBranchInfo').textContent = `${branchName(selectedCustomerBranch)} · Ambil di Outlet (${pickupState.label}) — ${name}`;
    $('qrisAmountText').textContent = fmtRp(total);
    const badge = $('qrisSuccessBadge');
    if (badge) {
      delete badge.dataset.open;
      badge.classList.add('hidden');
    }
    $('confirmQrisBtn').disabled = false;
    if ($('cancelQrisBtn')) $('cancelQrisBtn').disabled = false;
    openModal('qrisModal', '#confirmQrisBtn');
  });

  $('cancelQrisBtn').addEventListener('click', () => closeModal('qrisModal'));

  $('confirmQrisBtn').addEventListener('click', async () => {
    const btn = $('confirmQrisBtn');
    const cancelBtn = $('cancelQrisBtn');
    if (btn.disabled || cart.length === 0) return;
    if (!navigator.onLine) {
      showToast('Koneksi internet terputus. Pesanan tidak dapat dikirim saat mode offline.');
      return;
    }
    btn.disabled = true;
    if (cancelBtn) cancelBtn.disabled = true;

    try {
      const discPct = getActiveDiscountPct();
      const { subtotal, discountAmt, total } = computeCartTotals(cart, discPct);
      const camp = findCampaign(activePromoCode);
      const orderId = uid('ORD');

      const newOrder = {
        id: orderId,
        createdAt: new Date().toISOString(),
        branchId: selectedCustomerBranch,
        orderType: 'Ambil di Outlet',
        pickupTime: pickupState.label,
        customerName: $('custNameInput').value.trim(),
        whatsapp: $('custWaInput').value.trim(),
        promoCode: activePromoCode,
        campaignId: camp ? camp.id : null,
        items: cart.map((c) => ({ ...c })),
        subtotal,
        discountPct: discPct,
        discountAmt,
        total,
        paymentMethod: 'QRIS Otomatis (Simulasi)',
        paymentStatus: 'Lunas',
        orderStatus: 'Diproses',
        bomUpdated: false,
        rating: null,
        review: ''
      };
      appState.orders.unshift(newOrder);
      recordMyOrderId(orderId);
      cart = [];
      saveCustomerSession();

      const badge = $('qrisSuccessBadge');
      if (badge) {
        badge.classList.remove('hidden');
        void badge.offsetWidth;
        badge.dataset.open = 'true';
      }
      await new Promise((resolve) => setTimeout(resolve, prefersReducedMotion() ? 150 : 500));

      closeModal('qrisModal');
      if (badge) {
        delete badge.dataset.open;
        badge.classList.add('hidden');
      }
      setCartDrawerOpen(false);
      await persistAndRender();
      showToast(`Pesanan ${orderId} lunas. Anda dapat memberi rating & cetak struk di Riwayat Pesanan.`);
    } finally {
      btn.disabled = false;
      if (cancelBtn) cancelBtn.disabled = false;
    }
  });

  $('starPicker').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-star]');
    const star = Number(btn?.dataset.star);
    if (!star) return;
    selectedRatingStars = star;
    updateStarButtons(btn);
  });

  $('submitRatingBtn').addEventListener('click', async () => {
    if (!pendingOrderForRating || !myOrderIds.has(pendingOrderForRating)) {
      closeModal('ratingModal');
      return;
    }
    const btn = $('submitRatingBtn');
    btn.disabled = true;
    try {
      const o = appState.orders.find((x) => x.id === pendingOrderForRating);
      if (o) {
        o.rating = selectedRatingStars;
        o.review = $('ratingReviewInput').value.trim();
        o.ratedAt = new Date().toISOString();
      }
      closeModal('ratingModal');
      await persistAndRender();
      showToast('Terima kasih. Ulasan dan pesanan tercatat untuk Admin Cabang & Owner.');
    } finally {
      btn.disabled = false;
    }
  });
}

function exportOwnerCsv() {
  if (!unlocked.isOwner) return;
  const prodById = new Map(appState.products.map((p) => [Number(p.id), p]));
  const escCsv = (val) => `"${String(val ?? '').replace(/"/g, '""')}"`;
  const headers = ['No Order', 'Tanggal', 'Outlet', 'Pelanggan', 'Promo', 'Status Pesanan', 'Omzet', 'HPP', 'Laba Kotor', 'Rating'];
  const rows = appState.orders.map((o) => {
    const hpp = calcOrderHpp(o, prodById);
    const rev = o.orderStatus === 'Batal' ? 0 : Number(o.total || 0);
    return [
      o.id,
      o.createdAt,
      branchName(o.branchId),
      o.customerName,
      o.promoCode,
      o.orderStatus || (o.bomUpdated ? 'Selesai' : 'Diproses'),
      rev,
      hpp,
      rev - hpp,
      o.rating ?? ''
    ].map(escCsv).join(',');
  });
  const csv = '\uFEFF' + [headers.map(escCsv).join(','), ...rows].join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `dimsum-owner-report-${toLocalDateKey(new Date())}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast('Laporan CSV Owner berhasil diunduh.');
}

function bindStaffEvents() {
  document.querySelectorAll('[data-role-tab]').forEach((btn) => {
    btn.addEventListener('click', () => requestRoleSwitch(btn.dataset.roleTab));
  });
  $('lockRoleBtn').addEventListener('click', lockAccess);
  $('openPinAgainBtn').addEventListener('click', () => {
    $('pinErrorText').classList.add('hidden');
    $('pinCodeInput').value = '';
    openModal('pinModal', '#pinCodeInput');
  });

  $('pinForm').addEventListener('submit', handlePinSubmit);
  $('cancelPinBtn').addEventListener('click', () => closeModal('pinModal'));

  document.querySelectorAll('[data-admin-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeAdminTab = btn.dataset.adminTab;
      syncHash(true);
      renderAdmin();
    });
  });
  $('adminOrdersFilterBar')?.addEventListener('click', (e) => {
    const f = e.target.closest('[data-orders-filter]')?.dataset.ordersFilter;
    if (!f) return;
    activeAdminOrdersFilter = f;
    renderAdmin();
  });
  $('adminOrderSearch')?.addEventListener('input', (e) => {
    activeAdminOrderSearch = e.target.value || '';
    renderAdmin();
  });
  $('adminStockFilterBar')?.addEventListener('click', (e) => {
    const f = e.target.closest('[data-stock-filter]')?.dataset.stockFilter;
    if (!f) return;
    activeAdminStockFilter = f;
    renderAdmin();
  });
  document.querySelectorAll('[data-owner-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeOwnerTab = btn.dataset.ownerTab;
      syncHash(true);
      renderOwner();
    });
  });
  $('ownerBranchesBody')?.addEventListener('click', (e) => {
    const bId = e.target.closest('[data-inspect-branch]')?.dataset.inspectBranch;
    if (!bId || !unlocked.isOwner) return;
    unlocked.adminBranch = bId;
    if ($('adminBranchSelect')) $('adminBranchSelect').value = bId;
    currentRole = 'admin';
    activeAdminTab = 'orders';
    saveStaffSession();
    syncHash(true);
    renderAll();
  });
  const getActiveAdminBranch = () => (
    unlocked.isOwner
      ? ($('adminBranchSelect').value || unlocked.adminBranch || appState.branches[0]?.id)
      : unlocked.adminBranch
  );

  $('adminBranchSelect').addEventListener('change', () => {
    if (!unlocked.isOwner) return;
    unlocked.adminBranch = $('adminBranchSelect').value;
    saveStaffSession();
    renderAdmin();
  });
  $('adminOrdersList').addEventListener('click', (e) => {
    const id = e.target.closest('[data-open-bom]')?.dataset.openBom;
    if (id) openBomModal(id);
  });
  $('adminOrdersList').addEventListener('change', async (e) => {
    const sel = e.target.closest('[data-order-status]');
    if (!sel) return;
    const o = appState.orders.find((x) => x.id === sel.dataset.orderStatus);
    if (!o) return;
    o.orderStatus = sel.value;
    await persistAndRender();
    showToast(`Status pesanan ${o.id} diubah menjadi ${o.orderStatus}.`);
  });
  $('bomForm').addEventListener('submit', handleBomSubmit);
  $('cancelBomBtn').addEventListener('click', () => closeModal('bomModal'));

  let stockSaveTimer = null;
  const syncStockInPlace = (inputEl, commit) => {
    const bId = getActiveAdminBranch();
    const inv = appState.branchInventory[bId] || [];
    const qtyId = inputEl.dataset.stockQty;
    const m = inv.find((x) => x.id === qtyId);
    if (!m) return null;
    if (inputEl.value === '' && !commit) return null;
    m.qty = Math.max(0, Number(inputEl.value) || 0);
    if (commit) inputEl.value = String(m.qty);

    const statusCell = inputEl.closest('tr')?.querySelector('[data-stock-status]');
    if (statusCell) {
      statusCell.innerHTML = stockStatusBadgeHtml(m.qty, m.safety);
    }
    if (!$('viewOwner')?.classList.contains('hidden')) renderOwner();
    return m;
  };

  const persistStockOnly = async () => {
    const res = await saveState(appState);
    updateSyncBadge(res.mode, res.syncError, res.conflict);
  };

  $('adminStockBody').addEventListener('input', (e) => {
    if (!e.target.dataset.stockQty) return;
    if (!syncStockInPlace(e.target, false)) return;
    clearTimeout(stockSaveTimer);
    stockSaveTimer = setTimeout(() => { persistStockOnly(); }, 250);
  });

  $('adminStockBody').addEventListener('change', async (e) => {
    const bId = getActiveAdminBranch();
    const inv = appState.branchInventory[bId] || [];
    const qtyId = e.target.dataset.stockQty;
    const qcId = e.target.dataset.stockQc;
    if (qtyId) {
      clearTimeout(stockSaveTimer);
      if (syncStockInPlace(e.target, true)) await persistStockOnly();
    } else if (qcId) {
      const m = inv.find((x) => x.id === qcId);
      if (!m) return;
      const nextQc = e.target.value;
      if (nextQc === 'Rusak / Reject') {
        openReturModal({
          branchId: bId,
          itemId: m.id,
          itemName: m.name,
          unit: m.unit,
          supplierId: m.supplierId,
          supplier: m.supplier,
          qty: Math.max(0.1, Number(m.qty) || 1),
          maxQty: Math.max(0.1, Number(m.qty) || 1),
          refNo: uid('QC'),
          fromStockQc: true,
          prevQc: m.qc,
          reason: 'Teridentifikasi Rusak / Reject pada audit stok gudang'
        });
      } else {
        m.qc = nextQc;
        await persistStockOnly();
        if (!$('viewOwner')?.classList.contains('hidden')) renderOwner();
      }
    }
  });

  $('adminStockBody').addEventListener('click', (e) => {
    const poId = e.target.closest('[data-create-po]')?.dataset.createPo;
    if (!poId) return;
    const bId = getActiveAdminBranch();
    const m = (appState.branchInventory[bId] || []).find((x) => x.id === poId);
    if (m) openPoModal(bId, m);
  });

  $('poSupplierSelect')?.addEventListener('change', updatePoPriceSummary);
  $('poQtyInput')?.addEventListener('input', updatePoPriceSummary);
  $('poForm')?.addEventListener('submit', handlePoSubmit);
  $('cancelPoBtn')?.addEventListener('click', () => {
    pendingPoTarget = null;
    closeModal('poModal');
  });

  $('autoPoCriticalBtn').addEventListener('click', async () => {
    const bId = getActiveAdminBranch();
    const crits = (appState.branchInventory[bId] || []).filter((x) => Number(x.qty) <= Number(x.safety));
    if (crits.length === 0) {
      showToast('Semua stok bahan baku di cabang ini di atas batas Safety Stock.');
      return;
    }
    const created = crits.map((m) => buildPoRecord(bId, m));
    activeAdminTab = 'po';
    syncHash(true);
    await persistAndRender();
    showToast(`${created.length} Purchase Order bahan kritis dibuat ke supplier utama.`);
  });

  $('adminPoList').addEventListener('click', (e) => {
    const noPo = e.target.closest('[data-open-receipt]')?.dataset.openReceipt;
    if (noPo) openReceiptModal(noPo);
  });
  $('adminInvoicesList')?.addEventListener('click', async (e) => {
    const noFaktur = e.target.closest('[data-toggle-invoice]')?.dataset.toggleInvoice;
    if (!noFaktur) return;
    const inv = (appState.supplierInvoices || []).find((x) => x.noFaktur === noFaktur);
    if (!inv) return;
    inv.status = inv.status === 'Lunas' ? 'Belum Lunas' : 'Lunas';
    await persistAndRender();
    showToast(`Faktur ${inv.noFaktur} ditandai ${inv.status}.`);
  });
  $('receiptForm').addEventListener('submit', handleReceiptSubmit);
  $('cancelReceiptBtn').addEventListener('click', () => closeModal('receiptModal'));
  $('returForm').addEventListener('submit', handleReturSubmit);
  $('cancelReturBtn').addEventListener('click', cancelReturModal);

  $('ownerReviewsToggleBtn')?.addEventListener('click', () => {
    if (!unlocked.isOwner) return;
    showAllOwnerReviews = !showAllOwnerReviews;
    renderOwner();
  });
  $('exportOwnerCsvBtn')?.addEventListener('click', exportOwnerCsv);
  $('printOwnerBtn')?.addEventListener('click', () => {
    if (!unlocked.isOwner) return;
    window.print();
  });

  $('addCampaignForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!unlocked.isOwner) return;
    const code = $('newPromoCode').value.trim().toUpperCase();
    if (!code || findCampaign(code)) {
      showToast('Kode promo kosong atau sudah terdaftar (harus unik).');
      return;
    }
    appState.campaigns.push({
      id: uid('CMP'),
      code,
      platform: $('newPromoPlatform').value.trim(),
      discountPct: Math.min(90, Math.max(0, Number($('newPromoDiscount').value) || 0)),
      adSpend: Math.max(0, Number($('newPromoSpend').value) || 0),
      active: true
    });
    e.target.reset();
    await persistAndRender();
    showToast(`Kampanye promo ${code} ditambahkan.`);
  });

  $('ownerSmmBody').addEventListener('click', async (e) => {
    if (!unlocked.isOwner) return;
    const cid = e.target.closest('[data-toggle-camp]')?.dataset.toggleCamp;
    if (!cid) return;
    const camp = appState.campaigns.find((c) => String(c.id) === String(cid));
    if (camp) {
      camp.active = !camp.active;
      await persistAndRender();
    }
  });

  const resetBtn = $('resetDemoBtn');
  if (resetBtn) {
    const hold = { active: false, rafId: 0, startTime: 0, pointerId: null, viaKey: null, executing: false };
    const HOLD_MS = 2000;

    const executeResetDemo = async () => {
      if (!unlocked.isOwner) return;
      appState = await resetState();
      cart = [];
      ensureValidBranches();
      populateBranchSelects();
      renderAll();
      showToast('Data demo dikembalikan ke kondisi awal.');
    };

    const startHold = () => {
      if (!unlocked.isOwner) return;
      if (hold.active || hold.executing || resetBtn.disabled) return;
      hold.active = true;
      hold.startTime = performance.now();
      resetBtn.classList.add('is-holding');

      const step = (now) => {
        if (!hold.active) return;
        const pct = Math.min(100, ((now - hold.startTime) / HOLD_MS) * 100);
        resetBtn.style.setProperty('--hold-pct', `${pct.toFixed(1)}%`);
        if (pct >= 100) {
          hold.active = false;
          hold.rafId = 0;
          hold.executing = true;
          resetBtn.classList.remove('is-holding');
          resetBtn.style.setProperty('--hold-pct', '0%');
          executeResetDemo().finally(() => { hold.executing = false; });
          return;
        }
        hold.rafId = requestAnimationFrame(step);
      };
      hold.rafId = requestAnimationFrame(step);
    };

    const cancelHold = (showHint) => {
      if (!hold.active) return;
      hold.active = false;
      cancelAnimationFrame(hold.rafId);
      hold.rafId = 0;
      resetBtn.classList.remove('is-holding');
      resetBtn.style.setProperty('--hold-pct', '0%');
      if (showHint) showToast('Tahan tombol selama 2 detik untuk mereset data demo.');
    };

    resetBtn.addEventListener('pointerdown', (e) => {
      if (e.button && e.button !== 0) return;
      resetBtn.setPointerCapture?.(e.pointerId);
      hold.pointerId = e.pointerId;
      hold.viaKey = null;
      startHold();
    });
    resetBtn.addEventListener('pointerup', (e) => {
      if (e.pointerId !== hold.pointerId) return;
      resetBtn.releasePointerCapture?.(e.pointerId);
      cancelHold(true);
    });
    resetBtn.addEventListener('pointercancel', (e) => {
      if (e.pointerId !== hold.pointerId) return;
      resetBtn.releasePointerCapture?.(e.pointerId);
      cancelHold(false);
    });
    resetBtn.addEventListener('keydown', (e) => {
      if (e.key !== ' ' && e.key !== 'Enter') return;
      e.preventDefault();
      if (!e.repeat && !hold.active) {
        hold.viaKey = e.key;
        hold.pointerId = null;
        startHold();
      }
    });
    resetBtn.addEventListener('keyup', (e) => {
      if (e.key === hold.viaKey) cancelHold(true);
    });
    resetBtn.addEventListener('blur', () => cancelHold(false));
  }

  $('openCloudModalBtn').addEventListener('click', () => {
    if (!unlocked.isOwner) return;
    const cfg = getCloudConfig();
    $('cloudUrlInput').value = cfg.url;
    $('cloudKeyInput').value = cfg.anonKey;
    openModal('cloudModal', '#cloudUrlInput');
  });
  $('closeCloudBtn').addEventListener('click', () => closeModal('cloudModal'));
  $('clearCloudBtn').addEventListener('click', async () => {
    if (!unlocked.isOwner) return;
    saveCloudConfig('', '');
    const loaded = await loadState();
    appState = loaded.state;
    ensureValidBranches();
    populateBranchSelects();
    updateSyncBadge(loaded.mode, loaded.syncError, loaded.conflict);
    closeModal('cloudModal');
    renderAll();
    showToast('Beralih ke mode penyimpanan lokal.');
  });
  $('cloudForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!unlocked.isOwner) return;
    saveCloudConfig($('cloudUrlInput').value, $('cloudKeyInput').value);
    const loaded = await loadState();
    appState = loaded.state;
    ensureValidBranches();
    populateBranchSelects();
    updateSyncBadge(loaded.mode, loaded.syncError, loaded.conflict);
    closeModal('cloudModal');
    renderAll();
    showToast(loaded.mode === 'cloud'
      ? 'Terhubung ke Supabase Cloud. Data sinkron lintas perangkat.'
      : `Gagal terhubung ke cloud (${loaded.syncError || 'periksa URL/Key'}).`);
  });
}

function updateStarButtons(poppedBtn = null) {
  clearTimeout(starPopTimer);
  document.querySelectorAll('[data-star]').forEach((b) => {
    const lit = Number(b.dataset.star) <= selectedRatingStars;
    b.classList.toggle('lit', lit);
    b.classList.remove('is-popped');
    b.setAttribute('aria-pressed', String(lit));
  });
  if (poppedBtn && !prefersReducedMotion()) {
    void poppedBtn.offsetWidth;
    poppedBtn.classList.add('is-popped');
    starPopTimer = setTimeout(() => {
      poppedBtn.classList.remove('is-popped');
    }, 170);
  }
}

initApp();
