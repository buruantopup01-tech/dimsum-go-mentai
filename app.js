import { loadState, saveState, resetState, getCloudConfig, saveCloudConfig } from './db.js';

const ENTRY = document.body.dataset.entry || 'customer';
let appState = null;
let currentRole = ENTRY === 'staff' ? 'locked' : 'customer';
let unlocked = { adminBranch: null, isOwner: false };
let activeAdminTab = 'orders';
let activeAdminOrdersFilter = 'all';
let activeAdminStockFilter = 'all';
let activeOwnerTab = 'overview';
let activePromoCode = '';
let activeCustomerPage = 'katalog';
let activeCategory = 'all';
let selectedCustomerBranch = '';
const selectedVariants = {};
let pickupState = { mode: 'now', label: 'Diambil Sekarang' };
let cart = [];
let pendingOrderForRating = null;
let selectedRatingStars = 5;
let pendingBomOrderId = null;
let pendingReceiptPoNo = null;
let pendingReturDraft = null;
let toastTimer = null;
let toastHideTimer = null;
const modalCloseTimers = new Map();
const rollRafs = new WeakMap();
let starPopTimer = null;
let pickupHideTimer = null;
let idSeq = 0;
let lastFocusedBeforeModal = null;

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
  idSeq = (idSeq + 1) % 100;
  const stamp = Date.now().toString(36).toUpperCase().slice(-5);
  return `${prefix}-${stamp}${String(idSeq).padStart(2, '0')}`;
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

  const finishClose = () => {
    clearTimeout(modalCloseTimers.get(modalId));
    modalCloseTimers.delete(modalId);
    if (modal.dataset.open === 'true') return;
    delete modal.dataset.closing;
    modal.classList.add('hidden');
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

function updateSyncBadge(mode, syncError) {
  const b = $('syncBadge');
  b.className = 'meta-status';
  if (mode === 'cloud') {
    b.innerHTML = '<span class="status-dot ok" aria-hidden="true"></span>Cloud Sync Aktif';
  } else if (mode === 'local-fallback') {
    b.innerHTML = '<span class="status-dot warn" aria-hidden="true"></span>Mode Lokal (Cloud Gagal)';
    b.title = syncError || '';
  } else {
    b.innerHTML = '<span class="status-dot" aria-hidden="true"></span>Mode Lokal';
  }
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
const ADMIN_TABS = new Set(['orders', 'stock', 'po', 'returns']);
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
    }).catch(() => {});
  }
  const updateOnlineStatus = () => {
    $('offlineBanner').classList.toggle('hidden', navigator.onLine);
  };
  window.addEventListener('online', updateOnlineStatus);
  window.addEventListener('offline', updateOnlineStatus);
  updateOnlineStatus();

  const loaded = await loadState();
  appState = loaded.state;
  ensureValidBranches();
  applyHashFromLocation();
  updateSyncBadge(loaded.mode, loaded.syncError);

  bindEvents();
  window.addEventListener('hashchange', () => {
    applyHashFromLocation();
    renderAll();
  });
  populateBranchSelects();
  renderAll();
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
  updateSyncBadge(res.mode, res.syncError);
  renderAll();
}

// ==================== ROLE NAVIGATION & PIN AUTH ====================
function requestRoleSwitch(targetRole) {
  if (targetRole === 'admin' && (unlocked.adminBranch || unlocked.isOwner)) {
    currentRole = 'admin';
    syncHash(true);
    renderAll();
    return;
  }
  if (targetRole === 'owner' && unlocked.isOwner) {
    currentRole = 'owner';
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

function handlePinSubmit(e) {
  e.preventDefault();
  const account = $('pinAccountSelect').value;
  const pin = $('pinCodeInput').value.trim();
  const cfg = window.DIMSUM_CONFIG || {};
  // shortcut: client-side academic demo PINs (no server auth on GitHub Pages); replace with Supabase Auth before real multi-outlet production.
  const pins = cfg.ADMIN_PINS || { sumatera: '1001', owner: '9999' };
  const scopes = cfg.ADMIN_SCOPES || {};

  if (pin !== pins[account]) {
    $('pinErrorText').textContent = 'PIN salah. Periksa kembali PIN akun yang dipilih.';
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
    if (modalTarget === 'admin' || (!modalTarget && location.hash.startsWith('#admin'))) {
      currentRole = 'admin';
    } else {
      currentRole = 'owner';
    }
  } else {
    unlocked.isOwner = false;
    unlocked.adminBranch = appState.branches.some((b) => b.id === account) ? account : defaultBranch;
    currentRole = 'admin';
  }
  if ($('adminBranchSelect') && unlocked.adminBranch) {
    $('adminBranchSelect').value = unlocked.adminBranch;
  }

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
  showToast('Akses internal dikunci kembali.');
  renderAll();
  $('pinErrorText').classList.add('hidden');
  $('pinCodeInput').value = '';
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
function renderProductCard(p, idx, discPct, avgAll, pb1Note) {
  const finalPrice = Math.round(p.price * (1 - discPct / 100));
  const hasVariants = Array.isArray(p.variants) && p.variants.length > 0;
  const activeVariant = hasVariants ? (selectedVariants[p.id] || p.variants[0]) : '';
  const cartKey = getCartKey(p.id, activeVariant);
  const inCart = cart.find((c) => getCartKey(c.productId, c.variant) === cartKey);
  const qty = inCart ? inCart.qty : 0;
  const imgSrc = p.image || `./img/menu-${p.id}.webp`;
  const isBirthday = p.category === 'birthday';
  const ariaLabelName = activeVariant ? `${p.name} (${activeVariant})` : p.name;

  return `
    <article class="product-card${isBirthday ? ' is-birthday' : ''}">
      <div>
        <img class="product-img" src="${esc(imgSrc)}" alt="${esc(p.name)}" width="640" height="400" ${idx > 1 ? 'loading="lazy"' : ''} decoding="async" onerror="this.style.display='none'" />
        <div class="product-head">
          <h3>${esc(p.name)}</h3>
          <span class="badge badge-amber">${esc(p.tag)}</span>
        </div>
        <p class="product-desc">${esc(p.desc)}</p>
        ${p.note ? `<p class="muted-note" style="margin:6px 0 0; font-size:0.78rem;"><strong>Info:</strong> ${esc(p.note)}</p>` : ''}
        ${hasVariants ? `
          <div class="product-variant-wrap">
            <label class="sr-only" for="variant-${p.id}">Pilih topping ${esc(p.name)}</label>
            <select id="variant-${p.id}" class="product-variant-select" data-variant-select="${p.id}">
              ${p.variants.map((v) => `<option value="${esc(v)}" ${v === activeVariant ? 'selected' : ''}>Topping: ${esc(v)}</option>`).join('')}
            </select>
          </div>
        ` : ''}
      </div>
      <div>
        <div class="row-between" style="font-size:0.76rem; color:var(--muted); margin-bottom:8px;">
          <span>Rating <span class="num" style="color:var(--text); font-weight:600;">${esc(avgAll)}</span></span>
          <span class="pb1-note">${esc(pb1Note)}</span>
        </div>
        <div class="price-row">
          <div>
            ${discPct > 0 ? `<span class="price-strike">${fmtRp(p.price)}</span>` : ''}
            <span class="price-final">${fmtRp(finalPrice)}</span>
          </div>
          ${qty === 0
            ? `<button type="button" class="btn btn-accent btn-sm" data-add-cart="${esc(cartKey)}" aria-label="Tambah ${esc(ariaLabelName)}">+ Pesan</button>`
            : `<div style="display:flex; align-items:center; gap:6px;">
                 <button type="button" class="btn btn-ghost btn-icon" data-dec-cart="${esc(cartKey)}" aria-label="Kurangi ${esc(ariaLabelName)}">−</button>
                 <strong class="num" style="min-width:20px; text-align:center;">${qty}</strong>
                 <button type="button" class="btn btn-accent btn-icon" data-inc-cart="${esc(cartKey)}" aria-label="Tambah ${esc(ariaLabelName)}">+</button>
               </div>`
          }
        </div>
      </div>
    </article>
  `;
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
  const promoModalOpen = !activePromoCode;
  if (promoModal) {
    if (promoModalOpen) {
      if (promoModal.dataset.open !== 'true' || promoModal.classList.contains('hidden')) {
        openModal('promoModal', '#promoInput');
      }
    } else if (promoModal.dataset.open === 'true') {
      closeModal('promoModal');
    }
  }
  if ($('cancelPromoBtn')) {
    $('cancelPromoBtn').classList.toggle('hidden', promoModalOpen);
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

  const ratedOrders = appState.orders.filter((o) => Number(o.rating) > 0);
  const avgAll = ratedOrders.length ? (ratedOrders.reduce((s, o) => s + Number(o.rating), 0) / ratedOrders.length).toFixed(1) : 'Baru';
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
      ${items.map((p) => renderProductCard(p, imgIdx++, discPct, avgAll, pb1Note)).join('')}
    `;
  }).join('');

  $('productGrid').innerHTML = sectionsHtml || `<p class="muted-note">Menu pada kategori ini belum tersedia.</p>`;

  if (cart.length === 0) {
    $('cartList').innerHTML = `<div class="empty-cart-box">Keranjang masih kosong. Pilih menu dimsum di samping.</div>`;
  } else {
    $('cartList').innerHTML = cart.map((item) => {
      const unitFinal = Math.round(item.price * (1 - discPct / 100));
      const cKey = getCartKey(item.productId, item.variant);
      return `
        <div class="cart-item">
          <div>
            <div style="font-weight:700; font-size:0.88rem;">${esc(item.name)}</div>
            <div class="num" style="font-size:0.78rem; color:var(--muted);">${item.qty} × ${fmtRp(unitFinal)}</div>
          </div>
          <div class="cart-item-actions">
            <strong class="num" style="font-size:0.88rem;">${fmtRp(unitFinal * item.qty)}</strong>
            <button type="button" class="btn btn-ghost btn-icon" data-rm-cart="${esc(cKey)}" aria-label="Hapus ${esc(item.name)}"><span aria-hidden="true">✕</span></button>
          </div>
        </div>
      `;
    }).join('');
  }

  const subtotal = cart.reduce((s, c) => s + c.price * c.qty, 0);
  const total = cart.reduce((s, c) => s + Math.round(c.price * (1 - discPct / 100)) * c.qty, 0);
  const discAmt = subtotal - total;
  const itemCount = cart.reduce((s, c) => s + c.qty, 0);

  updateRollingMoney($('cartSubtotal'), subtotal);
  $('cartDiscountPct').textContent = `${discPct}%`;
  updateRollingMoney($('cartDiscountAmt'), discAmt, '- ');
  updateRollingMoney($('cartTotal'), total);
  if ($('mobileCartCount')) $('mobileCartCount').textContent = `${itemCount} item`;
  if ($('mobileCartTotal')) $('mobileCartTotal').textContent = fmtRp(total);
  $('pickupSummaryText').textContent = pickupState.label;
  $('checkoutQrisBtn').disabled = cart.length === 0 || !activePromoCode;

  renderCustomerHistory();
}

function renderCustomerHistory() {
  const list = $('customerHistoryList');
  if (!list) return;
  if (appState.orders.length === 0) {
    list.innerHTML = `<p style="color:var(--muted); font-size:0.86rem; margin:0;">Belum ada riwayat pesanan.</p>`;
    return;
  }
  list.innerHTML = appState.orders.slice(0, 8).map((o) => {
    const pickup = o.pickupTime || 'Diambil Sekarang';
    const orderType = o.orderType || 'Ambil di Outlet';
    const hasRating = Number(o.rating) > 0;
    return `
      <article class="history-card">
        <div class="row-between">
          <strong>${esc(o.id)}</strong>
          <span class="badge badge-emerald">${esc(o.paymentStatus)}</span>
        </div>
        <div class="muted-note">${esc(branchName(o.branchId))} · ${esc(orderType)} · ${esc(pickup)}</div>
        <div style="font-size:0.84rem;">${o.items.map((it) => `${esc(it.name)} ×${it.qty}`).join(', ')}</div>
        <div class="row-between" style="border-top:1px solid var(--border); padding-top:8px;">
          <strong class="num">${fmtRp(o.total)}</strong>
          ${hasRating
            ? `<div style="display:flex; align-items:center; gap:8px;">
                 <span class="badge badge-amber num">Rating ${o.rating}/5</span>
                 <button type="button" class="btn btn-ghost btn-sm" data-rate-order="${esc(o.id)}">Ubah</button>
               </div>`
            : `<button type="button" class="btn btn-accent btn-sm" data-rate-order="${esc(o.id)}">Beri Rating</button>`
          }
        </div>
        ${o.review ? `<div class="muted-note">"${esc(o.review)}"</div>` : ''}
      </article>
    `;
  }).join('');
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
  $('adminPanelOrders').classList.toggle('hidden', activeAdminTab !== 'orders');
  $('adminPanelStock').classList.toggle('hidden', activeAdminTab !== 'stock');
  $('adminPanelPo').classList.toggle('hidden', activeAdminTab !== 'po');
  $('adminPanelReturns').classList.toggle('hidden', activeAdminTab !== 'returns');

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

  // Panel 1: Orders & Manual BOM Update
  const branchOrdersAll = appState.orders.filter((o) => o.branchId === bId);
  const branchOrders = branchOrdersAll.filter((o) => {
    if (activeAdminOrdersFilter === 'pending') return !o.bomUpdated;
    if (activeAdminOrdersFilter === 'done') return Boolean(o.bomUpdated);
    return true;
  });
  if (branchOrders.length === 0) {
    const emptyMsg = branchOrdersAll.length === 0
      ? 'Belum ada pesanan online masuk untuk cabang ini.'
      : 'Tidak ada pesanan pada filter status BOM ini.';
    $('adminOrdersList').innerHTML = `<p style="color:var(--muted); font-size:0.86rem;">${emptyMsg}</p>`;
  } else {
    $('adminOrdersList').innerHTML = `
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>No. Order</th>
              <th>Konsumen &amp; Promo</th>
              <th>Menu Dipesan</th>
              <th>Pembayaran</th>
              <th>Status Stok BOM</th>
              <th>Aksi Admin Cabang</th>
            </tr>
          </thead>
          <tbody>
            ${branchOrders.map((o) => `
              <tr>
                <td>
                  <strong>${esc(o.id)}</strong>
                  <div class="muted-note" style="font-size:0.75rem;">${esc(o.orderType || 'Ambil di Outlet')} · ${esc(o.pickupTime || 'Diambil Sekarang')}</div>
                </td>
                <td>
                  <div style="overflow-wrap:anywhere;">${esc(o.customerName)} (${esc(o.whatsapp)})</div>
                  <span class="badge badge-sky">${esc(o.promoCode)}</span>
                </td>
                <td>${o.items.map((it) => `${esc(it.name)} ×${it.qty}`).join('<br/>')}</td>
                <td><strong>${fmtRp(o.total)}</strong><br/><span class="badge badge-emerald">${esc(o.paymentStatus)}</span></td>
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
            `).join('')}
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
        const isCritical = Number(m.qty) <= Number(m.safety);
        statusCell.innerHTML = isCritical
          ? `<span class="badge badge-rose">Kritis (Order PO)</span>`
          : `<span class="badge badge-emerald">Aman</span>`;
      }
    }
  } else {
    stockBody.dataset.branchId = bId;
    stockBody.innerHTML = inv.map((m) => {
      const isCritical = Number(m.qty) <= Number(m.safety);
      const hiddenCls = matchesStockFilter(m) ? '' : ' class="hidden"';
      const qcOptions = ['Sangat Segar', 'Layak Pakai', 'Rusak / Reject'].map((opt) =>
        `<option value="${opt}" ${m.qc === opt ? 'selected' : ''}>${opt}</option>`
      ).join('');
      return `
        <tr data-stock-row="${esc(m.id)}"${hiddenCls}>
          <td><strong>${esc(m.name)}</strong><br/><span style="font-size:0.78rem; color:var(--muted);">Supplier: ${esc(m.supplier)}</span></td>
          <td>
            <div class="stock-qty-group">
              <input type="number" inputmode="decimal" step="0.1" min="0" value="${Number(m.qty)}" data-stock-qty="${esc(m.id)}" aria-label="Stok fisik ${esc(m.name)}" class="stock-qty-input" />
              <span style="font-size:0.82rem; color:var(--muted);">${esc(m.unit)}</span>
            </div>
          </td>
          <td>${Number(m.safety)} ${esc(m.unit)}</td>
          <td data-stock-status>${isCritical
            ? `<span class="badge badge-rose">Kritis (Order PO)</span>`
            : `<span class="badge badge-emerald">Aman</span>`
          }</td>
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

  // Panel 3: PO, 1:1 Goods Receipt & Panel 4: Retur
  const branchPos = appState.purchaseOrders.filter((p) => p.branchId === bId);
  $('adminPoList').innerHTML = branchPos.length === 0
    ? `<p style="color:var(--muted); font-size:0.85rem;">Belum ada Purchase Order di cabang ini.</p>`
    : branchPos.map((p) => {
      const hasReceipt = appState.goodsReceipts.some((r) => r.noPo === p.noPo);
      return `
        <div class="cart-item" style="align-items:flex-start;">
          <div>
            <strong>${esc(p.noPo)}</strong> — ${esc(p.itemName)} (<span class="num">${p.qty}</span> ${esc(p.unit)})
            <div style="font-size:0.78rem; color:var(--muted);">Supplier: ${esc(p.supplier)} | Status: ${esc(p.status)}</div>
          </div>
          <div style="flex-shrink:0;">
            ${hasReceipt
              ? `<span class="badge badge-emerald">Diterima (1:1)</span>`
              : `<button type="button" class="btn btn-emerald btn-sm" data-open-receipt="${esc(p.noPo)}">Terima (1:1)</button>`
            }
          </div>
        </div>
      `;
    }).join('');

  const branchReturns = appState.supplierReturns.filter((r) => r.branchId === bId);
  $('adminReturnsList').innerHTML = branchReturns.length === 0
    ? `<p style="color:var(--muted); font-size:0.85rem;">Belum ada dokumen retur bahan rusak di cabang ini.</p>`
    : branchReturns.map((ret) => `
        <div class="alert-box alert-danger" style="margin-bottom:8px;">
          <div>
            <strong>${esc(ret.noRetur)}</strong> — ${esc(ret.itemName)} (<span class="num">${ret.qty}</span> ${esc(ret.unit)})<br/>
            <span style="font-size:0.8rem;">Ref: ${esc(ret.refNo)} | Supplier: ${esc(ret.supplier)} | Alasan: ${esc(ret.reason)}</span>
          </div>
          <span class="badge badge-rose">${esc(ret.status)}</span>
        </div>
      `).join('');
}

// -------------------- OWNER DASHBOARD RENDER --------------------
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

  const alerts = [];
  for (const b of appState.branches) {
    const crits = (appState.branchInventory[b.id] || []).filter((i) => Number(i.qty) <= Number(i.safety));
    if (crits.length > 0) {
      alerts.push({
        type: 'danger',
        msg: `<strong>Stok Kritis (${esc(b.name)}):</strong> ${crits.map((c) => `${esc(c.name)} sisa ${c.qty} ${esc(c.unit)} (batas ${c.safety})`).join(', ')}`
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
    const rev = appState.orders
      .filter((o) => o.promoCode.toUpperCase() === camp.code.toUpperCase())
      .reduce((s, o) => s + Number(o.total), 0);
    if (camp.adSpend > rev) {
      alerts.push({
        type: 'danger',
        msg: `<strong>Kampanye SMM Merugi (${esc(camp.code)} — ${esc(camp.platform)}):</strong> Biaya iklan ${fmtRp(camp.adSpend)} melebihi omzet promo ${fmtRp(rev)} (defisit ${fmtRp(camp.adSpend - rev)}).`
      });
    }
  }

  $('ownerAlertsWrap').innerHTML = alerts.length === 0
    ? `<div class="alert-box alert-ok"><span><strong>Semua Indikator Aman:</strong> Tidak ada stok kritis maupun kampanye SMM yang merugi.</span></div>`
    : alerts.map((a) => `<div class="alert-box alert-${a.type}"><span>${a.msg}</span></div>`).join('');

  const totalRev = appState.orders.reduce((s, o) => s + Number(o.total), 0);
  const branchRevs = appState.branches
    .map((b) => ({
      name: b.name,
      rev: appState.orders.filter((o) => o.branchId === b.id).reduce((s, o) => s + Number(o.total), 0)
    }))
    .filter((x) => x.rev > 0)
    .sort((a, b) => b.rev - a.rev);
  const revSummary = branchRevs.length
    ? `${branchRevs.length}/${appState.branches.length} outlet bertransaksi · Teratas: ${branchRevs.slice(0, 2).map((x) => `${esc(x.name)} (${fmtRp(x.rev)})`).join(' | ')}`
    : `Belum ada transaksi di ${appState.branches.length} outlet`;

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

  kpiGrid.querySelector('[data-kpi-rev-title]').textContent = `Total Pendapatan (${appState.branches.length} Outlet Bali)`;
  updateRollingMoney(kpiGrid.querySelector('[data-kpi-rev]'), totalRev);
  kpiGrid.querySelector('[data-kpi-rev-sub]').textContent = revSummary;

  updateRollingNumber(kpiGrid.querySelector('[data-kpi-orders]'), String(appState.orders.length));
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
  kpiGrid.querySelector('[data-kpi-bom-sub]').textContent = `${appState.orders.filter((o) => !o.bomUpdated).length} pesanan menunggu update BOM`;

  const knownCodes = new Set(appState.campaigns.map((c) => c.code.toUpperCase()));
  const extraCodes = [...new Set(appState.orders.map((o) => o.promoCode.toUpperCase()))]
    .filter((code) => code && !knownCodes.has(code))
    .map((code) => ({ id: null, code, platform: 'Kode Bebas Konsumen', discountPct: 0, adSpend: 0, active: true }));

  const allPromoRows = [...appState.campaigns, ...extraCodes];
  $('ownerSmmBody').innerHTML = allPromoRows.map((c) => {
    const matching = appState.orders.filter((o) => o.promoCode.toUpperCase() === c.code.toUpperCase());
    const omzet = matching.reduce((s, o) => s + Number(o.total), 0);
    const net = omzet - Number(c.adSpend);
    const isLoss = Number(c.adSpend) > omzet;
    return `
      <tr>
        <td><strong>${esc(c.code)}</strong></td>
        <td>${esc(c.platform)}</td>
        <td>${c.discountPct}%</td>
        <td>${fmtRp(c.adSpend)}</td>
        <td><strong>${matching.length}×</strong> (${fmtRp(omzet)})</td>
        <td style="color:${isLoss ? 'var(--rose-bright)' : 'var(--emerald-bright)'}; font-weight:700;">
          ${net >= 0 ? '+' : ''}${fmtRp(net)}
        </td>
        <td>
          ${c.id !== null
            ? `<button type="button" class="btn btn-sm ${c.active ? 'btn-emerald' : 'btn-ghost'}" data-toggle-camp="${c.id}">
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
    for (const o of appState.orders) {
      const mult = 1 - (Number(o.discountPct) || 0) / 100;
      for (const it of o.items) {
        if (it.productId === p.id) {
          qty += Number(it.qty);
          rev += Math.round(it.price * mult) * Number(it.qty);
        }
      }
    }
    return { name: p.name, qty, rev };
  }).sort((a, b) => b.qty - a.qty);

  $('ownerMenuBody').innerHTML = menuStats.map((m) => `
    <tr>
      <td><strong>${esc(m.name)}</strong></td>
      <td>${m.qty} Porsi</td>
      <td style="color:var(--emerald-bright); font-weight:700;">${fmtRp(m.rev)}</td>
    </tr>
  `).join('');

  const recentReviews = [...rated].reverse().slice(0, 4);
  $('ownerReviewsList').innerHTML = recentReviews.length === 0
    ? `<p style="color:var(--muted); font-size:0.84rem;">Belum ada ulasan pelanggan.</p>`
    : recentReviews.map((r) => `
      <div class="cart-item" style="align-items:flex-start;">
        <div>
          <strong>${esc(r.customerName)}</strong> (${esc(branchName(r.branchId))}) — <span style="color:var(--amber-bright);">★ ${r.rating}/5</span>
          <div style="font-size:0.8rem; color:var(--muted);">${esc(r.review || 'Tanpa komentar tertulis')}</div>
        </div>
        <span class="badge badge-sky" style="flex-shrink:0;">${esc(r.promoCode)}</span>
      </div>
    `).join('');

  if ($('ownerBranchesBody')) {
    $('ownerBranchesBody').innerHTML = appState.branches.map((b) => {
      const bOrders = appState.orders.filter((o) => o.branchId === b.id);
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
          <td class="num">${bOrders.length}</td>
          <td class="num" style="color:var(--emerald-bright); font-weight:700;">${fmtRp(bRev)}</td>
          <td class="num">${critCount > 0 ? `<span class="badge badge-rose">${critCount} Kritis</span>` : `<span class="badge badge-emerald">Aman</span>`}</td>
          <td>${qcBadge}</td>
          <td><button type="button" class="btn btn-sky btn-sm" data-inspect-branch="${esc(b.id)}">Kelola Cabang</button></td>
        </tr>
      `;
    }).join('');
  }
}

// ==================== WORKFLOW ACTIONS ====================
function openBomModal(orderId) {
  const order = appState.orders.find((o) => o.id === orderId);
  if (!order) return;
  pendingBomOrderId = orderId;
  $('bomOrderId').textContent = order.id;
  $('bomOrderSummary').textContent = `${order.items.map((i) => `${i.name} (${i.qty}×)`).join(', ')} — ${branchName(order.branchId)}`;

  const totalPorsi = order.items.reduce((s, i) => s + Number(i.qty), 0);
  const suggestions = {
    'Fillet Dada Ayam Giling': +(totalPorsi * 0.05).toFixed(2),
    'Udang Kupas Segar': +(totalPorsi * 0.015).toFixed(2),
    'Keju Mozzarella Batang': +(totalPorsi * 0.02).toFixed(2),
    'Kulit Pangsit Dimsum': +(totalPorsi * 0.1).toFixed(1),
    'Saus Mentai & Chilli Oil': +(totalPorsi * 0.02).toFixed(2)
  };

  const inv = appState.branchInventory[order.branchId] || [];
  $('bomFieldsContainer').innerHTML = inv.map((m) => `
    <div class="bom-row">
      <div>
        <strong>${esc(m.name)}</strong>
        <div class="num" style="font-size:0.78rem; color:var(--muted);">Stok saat ini: ${m.qty} ${esc(m.unit)}</div>
      </div>
      <div>
        <input type="number" inputmode="decimal" step="0.01" min="0" data-bom-mat="${esc(m.id)}" aria-label="Pemakaian ${esc(m.name)} (${esc(m.unit)})" value="${suggestions[m.name] ?? 0}" />
      </div>
    </div>
  `).join('');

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
    let hitCritical = false;

    document.querySelectorAll('[data-bom-mat]').forEach((inp) => {
      const used = Math.max(0, Number(inp.value) || 0);
      const mat = inv.find((i) => i.id === inp.dataset.bomMat);
      if (mat && used > 0) {
        mat.qty = Math.max(0, +(Number(mat.qty) - used).toFixed(2));
        if (mat.qty <= mat.safety) hitCritical = true;
      }
    });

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

function buildPoRecord(branchId, mat) {
  const need = Math.max(10, Math.ceil(Number(mat.safety) * 2 - Number(mat.qty)));
  const po = {
    noPo: uid('PO'),
    branchId,
    itemId: mat.id,
    itemName: mat.name,
    qty: need,
    unit: mat.unit,
    supplier: mat.supplier,
    status: 'Menunggu Penerimaan',
    createdAt: new Date().toISOString()
  };
  appState.purchaseOrders.unshift(po);
  return po;
}

async function createPoForItem(branchId, mat) {
  const po = buildPoRecord(branchId, mat);
  await persistAndRender();
  showToast(`${po.noPo} dibuat ke ${mat.supplier} (${po.qty} ${mat.unit}).`);
}

function openReceiptModal(noPo) {
  const po = appState.purchaseOrders.find((p) => p.noPo === noPo);
  if (!po) return;
  if (appState.goodsReceipts.some((r) => r.noPo === noPo)) {
    showToast(`PO ${noPo} sudah pernah diterima (relasi 1:1).`);
    return;
  }
  pendingReceiptPoNo = noPo;
  $('receiptPoInfo').textContent = `${po.noPo} — ${po.itemName} (${po.qty} ${po.unit}) dari ${po.supplier}`;
  $('receiptQtyInput').value = po.qty;
  $('receiptQcSelect').value = 'Sangat Segar';
  openModal('receiptModal', '#receiptQtyInput');
}

async function handleReceiptSubmit(e) {
  e.preventDefault();
  const po = appState.purchaseOrders.find((p) => p.noPo === pendingReceiptPoNo);
  if (!po || appState.goodsReceipts.some((r) => r.noPo === po.noPo)) return;

  const submitBtn = e.target.querySelector('button[type="submit"]');
  if (submitBtn) submitBtn.disabled = true;

  try {
    const qtyRec = Math.max(0, Number($('receiptQtyInput').value) || 0);
    const qc = $('receiptQcSelect').value;
    const noTerima = uid('GRN');

    appState.goodsReceipts.unshift({
      noTerima,
      noPo: po.noPo,
      branchId: po.branchId,
      qty: qtyRec,
      qc,
      createdAt: new Date().toISOString()
    });
    po.status = qc === 'Rusak / Reject' ? 'Diterima - Rusak (Retur)' : 'Diterima';

    const inv = appState.branchInventory[po.branchId] || [];
    const mat = inv.find((m) => m.id === po.itemId);
    if (mat) {
      mat.qc = qc;
      if (qc !== 'Rusak / Reject') {
        mat.qty = +(Number(mat.qty) + qtyRec).toFixed(2);
      }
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
        supplier: po.supplier,
        qty: qtyRec || po.qty,
        refNo: noTerima,
        reason: 'Mutu PO dinilai Rusak / Reject saat penerimaan gudang'
      });
      requestAnimationFrame(() => document.body.classList.remove('modal-switching'));
    } else {
      showToast(`Penerimaan ${noTerima} tersimpan & stok ${po.itemName} bertambah.`);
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
  $('returSubtitle').textContent = `${branchName(draft.branchId)} — ${draft.itemName} (Ref: ${draft.refNo})`;
  $('returSupplierInput').value = draft.supplier;
  $('returQtyInput').value = draft.qty;
  $('returReasonInput').value = draft.reason;
  openModal('returModal', '#returReasonInput');
}

async function handleReturSubmit(e) {
  e.preventDefault();
  if (!pendingReturDraft) return;
  if (appState.supplierReturns.some((r) => r.refNo === pendingReturDraft.refNo)) {
    closeModal('returModal');
    showToast('Dokumen retur untuk referensi ini sudah tercatat (1:1).');
    return;
  }

  const submitBtn = e.target.querySelector('button[type="submit"]');
  if (submitBtn) submitBtn.disabled = true;

  try {
    const noRetur = uid('RET');
    appState.supplierReturns.unshift({
      noRetur,
      refNo: pendingReturDraft.refNo,
      branchId: pendingReturDraft.branchId,
      itemName: pendingReturDraft.itemName,
      unit: pendingReturDraft.unit,
      supplier: $('returSupplierInput').value.trim(),
      qty: Math.max(0.1, Number($('returQtyInput').value) || 0.1),
      reason: $('returReasonInput').value.trim(),
      status: 'Menunggu Penggantian Supplier',
      createdAt: new Date().toISOString()
    });

    closeModal('returModal');
    activeAdminTab = 'returns';
    syncHash(true);
    await persistAndRender();
    showToast(`Form Retur ${noRetur} tersimpan & dialihkan ke halaman Retur Supplier.`);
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
  if (open) {
    panel.dataset.drawerOpen = 'true';
    if (backdrop) backdrop.dataset.open = 'true';
    if (toggle) toggle.setAttribute('aria-expanded', 'true');
  } else {
    delete panel.dataset.drawerOpen;
    if (backdrop) delete backdrop.dataset.open;
    if (toggle) toggle.setAttribute('aria-expanded', 'false');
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
    if (e.key === 'Tab' && activeModal) {
      const focusables = [...activeModal.querySelectorAll('button:not(:disabled), input:not([type="hidden"]):not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href]')]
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
      if (isModalOpen('qrisModal')) {
        if (!$('confirmQrisBtn')?.disabled) closeModal('qrisModal');
      }
      else if (isModalOpen('pickupModal')) closeModal('pickupModal');
      else if (isModalOpen('ratingModal')) closeModal('ratingModal');
      else if (isModalOpen('promoModal') && activePromoCode) closeModal('promoModal');
      else if ($('cartPanel')?.dataset.drawerOpen === 'true') setCartDrawerOpen(false);
    } else {
      for (const id of ['bomModal', 'receiptModal', 'returModal', 'cloudModal']) {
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
}

function bindEvents() {
  bindGlobalModalKeys();
  bindToastSwipe();
  if (ENTRY === 'customer') bindCustomerEvents();
  else bindStaffEvents();
}

function populatePickupHours() {
  const dateSel = $('pickupDateSelect');
  const hourSel = $('pickupHourSelect');
  if (!dateSel || !hourSel) return;
  const isToday = dateSel.selectedIndex === 0;
  const nowHour = new Date().getHours();
  const minHour = isToday ? Math.max(8, nowHour + 1) : 8;
  const hours = [];
  for (let h = minHour; h <= 22; h++) {
    const hh = String(h).padStart(2, '0');
    hours.push(`<option value="${hh}">${hh}</option>`);
  }
  hourSel.innerHTML = hours.length ? hours.join('') : '<option value="22">22</option>';
}

function populatePickupOptions() {
  const dateSel = $('pickupDateSelect');
  const hourSel = $('pickupHourSelect');
  const minSel = $('pickupMinSelect');
  if (!dateSel || !hourSel || !minSel) return;

  const fmt = new Intl.DateTimeFormat('id-ID', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });
  const now = new Date();
  const startOffset = now.getHours() >= 22 ? 1 : 0;
  const days = [];
  for (let i = startOffset; i < startOffset + 4; i++) {
    const d = new Date(Date.now() + i * 86400000);
    const label = fmt.format(d);
    days.push(`<option value="${esc(label)}">${esc(label)}</option>`);
  }
  dateSel.innerHTML = days.join('');
  dateSel.addEventListener('change', populatePickupHours);
  populatePickupHours();

  minSel.innerHTML = ['00', '15', '30', '45'].map((m) => `<option value="${m}">${m}</option>`).join('');
}

function bindCustomerEvents() {
  populatePickupOptions();

  $('openPickupBtn').addEventListener('click', () => {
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
      const d = $('pickupDateSelect').value;
      const hh = $('pickupHourSelect').value;
      const mm = $('pickupMinSelect').value;
      pickupState = { mode: 'schedule', label: `${d}, ${hh}:${mm}` };
    } else {
      pickupState = { mode: 'now', label: 'Diambil Sekarang' };
    }
    closeModal('pickupModal');
    renderCustomer();
    showToast(`Waktu ambil diatur: ${pickupState.label}.`);
  });

  $('customerHistoryList').addEventListener('click', (e) => {
    const oid = e.target.closest('[data-rate-order]')?.dataset.rateOrder;
    if (!oid) return;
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
  document.querySelectorAll('[data-sample-code]').forEach((btn) => {
    btn.addEventListener('click', () => {
      $('promoInput').value = btn.dataset.sampleCode;
      $('promoInput').focus();
    });
  });

  $('promoForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const val = $('promoInput').value.trim().toUpperCase();
    if (!val) return;
    activePromoCode = val;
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
    $('promoInput').value = activePromoCode;
    openModal('promoModal', '#promoInput');
  });

  $('customerBranchSelect').addEventListener('change', (e) => {
    selectedCustomerBranch = e.target.value;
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
      renderCustomer();
    }
  });

  $('productGrid').addEventListener('click', (e) => {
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
    renderCustomer();
  });

  $('cartList').addEventListener('click', (e) => {
    const rmKey = e.target.closest('[data-rm-cart]')?.dataset.rmCart;
    if (!rmKey) return;
    cart = cart.filter((c) => getCartKey(c.productId, c.variant) !== rmKey);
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
  });
  $('custWaInput').addEventListener('input', () => {
    if ($('custWaInput').value.replace(/\D/g, '').length >= 8) setFieldErr('custWaInput', 'custWaErr', '');
  });

  $('checkoutQrisBtn').addEventListener('click', () => {
    const name = $('custNameInput').value.trim();
    const wa = $('custWaInput').value.trim();
    const waDigits = wa.replace(/\D/g, '');
    setFieldErr('custNameInput', 'custNameErr', '');
    setFieldErr('custWaInput', 'custWaErr', '');
    if (!name) {
      setFieldErr('custNameInput', 'custNameErr', 'Isi nama pemesan terlebih dahulu.');
      $('custNameInput').focus();
      return;
    }
    if (waDigits.length < 8) {
      setFieldErr('custWaInput', 'custWaErr', 'Isi nomor WhatsApp minimal 8 digit.');
      $('custWaInput').focus();
      return;
    }
    const discPct = getActiveDiscountPct();
    const total = cart.reduce((s, c) => s + Math.round(c.price * (1 - discPct / 100)) * c.qty, 0);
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
    btn.disabled = true;
    if (cancelBtn) cancelBtn.disabled = true;

    try {
      const discPct = getActiveDiscountPct();
      const subtotal = cart.reduce((s, c) => s + c.price * c.qty, 0);
      const total = cart.reduce((s, c) => s + Math.round(c.price * (1 - discPct / 100)) * c.qty, 0);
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
        total,
        paymentMethod: 'QRIS Otomatis (Simulasi)',
        paymentStatus: 'Lunas',
        bomUpdated: false,
        rating: null,
        review: ''
      };
      appState.orders.unshift(newOrder);
      cart = [];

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
      showToast(`Pesanan ${orderId} lunas. Anda dapat memberi rating kapan saja di Riwayat Pesanan.`);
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
    const btn = $('submitRatingBtn');
    btn.disabled = true;
    try {
      const o = appState.orders.find((x) => x.id === pendingOrderForRating);
      if (o) {
        o.rating = selectedRatingStars;
        o.review = $('ratingReviewInput').value.trim();
      }
      closeModal('ratingModal');
      await persistAndRender();
      showToast('Terima kasih. Ulasan dan pesanan tercatat untuk Admin Cabang & Owner.');
    } finally {
      btn.disabled = false;
    }
  });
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
    renderAdmin();
  });
  $('adminOrdersList').addEventListener('click', (e) => {
    const id = e.target.closest('[data-open-bom]')?.dataset.openBom;
    if (id) openBomModal(id);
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
      const isCritical = Number(m.qty) <= Number(m.safety);
      statusCell.innerHTML = isCritical
        ? `<span class="badge badge-rose">Kritis (Order PO)</span>`
        : `<span class="badge badge-emerald">Aman</span>`;
    }
    if (!$('viewOwner')?.classList.contains('hidden')) renderOwner();
    return m;
  };

  const persistStockOnly = async () => {
    const res = await saveState(appState);
    updateSyncBadge(res.mode, res.syncError);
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
      if (m) {
        m.qc = e.target.value;
        await persistStockOnly();
        if (!$('viewOwner')?.classList.contains('hidden')) renderOwner();
        if (m.qc === 'Rusak / Reject') {
          openReturModal({
            branchId: bId,
            itemId: m.id,
            itemName: m.name,
            unit: m.unit,
            supplier: m.supplier,
            qty: Math.max(1, Number(m.qty) || 1),
            refNo: uid(`QC-${m.id}`),
            reason: 'Teridentifikasi Rusak / Reject pada audit stok gudang'
          });
        }
      }
    }
  });

  $('adminStockBody').addEventListener('click', async (e) => {
    const poId = e.target.closest('[data-create-po]')?.dataset.createPo;
    if (!poId) return;
    const bId = getActiveAdminBranch();
    const m = (appState.branchInventory[bId] || []).find((x) => x.id === poId);
    if (m) {
      await createPoForItem(bId, m);
      activeAdminTab = 'po';
      syncHash(true);
      renderAdmin();
    }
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
    showToast(`${created.length} Purchase Order bahan kritis dibuat ke supplier.`);
  });

  $('adminPoList').addEventListener('click', (e) => {
    const noPo = e.target.closest('[data-open-receipt]')?.dataset.openReceipt;
    if (noPo) openReceiptModal(noPo);
  });
  $('receiptForm').addEventListener('submit', handleReceiptSubmit);
  $('cancelReceiptBtn').addEventListener('click', () => closeModal('receiptModal'));
  $('returForm').addEventListener('submit', handleReturSubmit);
  $('cancelReturBtn').addEventListener('click', () => closeModal('returModal'));

  $('addCampaignForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const code = $('newPromoCode').value.trim().toUpperCase();
    if (!code || findCampaign(code)) {
      showToast('Kode promo kosong atau sudah terdaftar (harus unik).');
      return;
    }
    appState.campaigns.push({
      id: Date.now(),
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
    const cid = Number(e.target.closest('[data-toggle-camp]')?.dataset.toggleCamp);
    if (!cid) return;
    const camp = appState.campaigns.find((c) => c.id === cid);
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
      appState = await resetState();
      cart = [];
      ensureValidBranches();
      populateBranchSelects();
      renderAll();
      showToast('Data demo dikembalikan ke kondisi awal.');
    };

    const startHold = () => {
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
    const cfg = getCloudConfig();
    $('cloudUrlInput').value = cfg.url;
    $('cloudKeyInput').value = cfg.anonKey;
    openModal('cloudModal', '#cloudUrlInput');
  });
  $('closeCloudBtn').addEventListener('click', () => closeModal('cloudModal'));
  $('clearCloudBtn').addEventListener('click', async () => {
    saveCloudConfig('', '');
    const loaded = await loadState();
    appState = loaded.state;
    ensureValidBranches();
    populateBranchSelects();
    updateSyncBadge(loaded.mode, loaded.syncError);
    closeModal('cloudModal');
    renderAll();
    showToast('Beralih ke mode penyimpanan lokal.');
  });
  $('cloudForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    saveCloudConfig($('cloudUrlInput').value, $('cloudKeyInput').value);
    const loaded = await loadState();
    appState = loaded.state;
    ensureValidBranches();
    populateBranchSelects();
    updateSyncBadge(loaded.mode, loaded.syncError);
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
