// Data Store Adapter: localStorage default + Supabase REST cloud sync opsional.
// shortcut: single JSONB row sync in dimsum_app_state avoids multi-table client transaction boilerplate; migrate to per-table PostgREST endpoints + Auth RLS before multi-kasir concurrency scale.

const STORAGE_KEY = 'dimsum_go_mentai_state_v3';
const CLOUD_CFG_KEY = 'dimsum_go_mentai_cloud_cfg_v1';

export function createInitialState() {
  return {
    branches: [
      { id: 'kuta', name: 'Cabang Kuta', area: 'Sunset Road, Badung' },
      { id: 'denpasar', name: 'Cabang Denpasar', area: 'Renon, Denpasar Timur' }
    ],
    campaigns: [
      { id: 1, code: 'IG-MENTAI15', platform: 'Instagram Reels', discountPct: 15, adSpend: 300000, active: true },
      { id: 2, code: 'TT-LUMER20', platform: 'TikTok Video', discountPct: 20, adSpend: 450000, active: true },
      { id: 3, code: 'WA-VIP10', platform: 'WhatsApp Broadcast', discountPct: 10, adSpend: 100000, active: true }
    ],
    products: [
      {
        id: 1,
        name: 'Dimsum Mentai Mozzarella',
        tag: 'Terlaris',
        price: 35000,
        desc: 'Dimsum ayam udang lembut dengan saus mentai aburi dan lelehan keju mozzarella.',
        bomHint: '50g Fillet Ayam, 10g Udang Kupas, 20g Keju Mozzarella, 0.1 Pack Kulit Pangsit'
      },
      {
        id: 2,
        name: 'Dimsum Goreng Keju Lumer',
        tag: 'Crispy',
        price: 30000,
        desc: 'Kulit pangsit renyah berisi ayam cincang gurih dan keju lumer.',
        bomHint: '45g Fillet Ayam, 20g Keju Mozzarella, 0.1 Pack Kulit Pangsit'
      },
      {
        id: 3,
        name: 'Dimsum Mentai Tart',
        tag: 'Special',
        price: 38000,
        desc: 'Sajian dimsum tart panggang saus mentai smokey porsi spesial.',
        bomHint: '70g Fillet Ayam, 20g Udang Kupas, 25g Keju Mozzarella, 0.2 Pack Kulit Pangsit'
      },
      {
        id: 4,
        name: 'Dimsum Nori',
        tag: 'Klasik',
        price: 28000,
        desc: 'Dimsum kukus balutan rumput laut nori gurih rendah lemak.',
        bomHint: '45g Fillet Ayam, 15g Udang Kupas, 0.1 Pack Kulit Pangsit'
      },
      {
        id: 5,
        name: 'Dimsum Cheese Melt',
        tag: 'Favorit',
        price: 33000,
        desc: 'Kombinasi daging ayam udang kukus dengan saus keju creamy hangat.',
        bomHint: '50g Fillet Ayam, 15g Udang Kupas, 25g Keju Mozzarella, 0.1 Pack Kulit Pangsit'
      }
    ],
    branchInventory: {
      kuta: [
        { id: 'k-ayam', name: 'Fillet Dada Ayam Giling', qty: 4.0, safety: 10.0, unit: 'Kg', supplier: 'PT Bali Unggas Segar', qc: 'Sangat Segar' },
        { id: 'k-udang', name: 'Udang Kupas Segar', qty: 12.0, safety: 8.0, unit: 'Kg', supplier: 'CV Mina Jimbaran', qc: 'Sangat Segar' },
        { id: 'k-keju', name: 'Keju Mozzarella Batang', qty: 3.0, safety: 5.0, unit: 'Kg', supplier: 'UD Dairy Dewata', qc: 'Layak Pakai' },
        { id: 'k-kulit', name: 'Kulit Pangsit Dimsum', qty: 25.0, safety: 15.0, unit: 'Pack', supplier: 'Sentra Pangsit Denpasar', qc: 'Sangat Segar' }
      ],
      denpasar: [
        { id: 'd-ayam', name: 'Fillet Dada Ayam Giling', qty: 3.5, safety: 10.0, unit: 'Kg', supplier: 'PT Bali Unggas Segar', qc: 'Sangat Segar' },
        { id: 'd-udang', name: 'Udang Kupas Segar', qty: 14.0, safety: 8.0, unit: 'Kg', supplier: 'CV Mina Jimbaran', qc: 'Sangat Segar' },
        { id: 'd-keju', name: 'Keju Mozzarella Batang', qty: 7.5, safety: 5.0, unit: 'Kg', supplier: 'UD Dairy Dewata', qc: 'Sangat Segar' },
        { id: 'd-kulit', name: 'Kulit Pangsit Dimsum', qty: 18.0, safety: 15.0, unit: 'Pack', supplier: 'Sentra Pangsit Denpasar', qc: 'Sangat Segar' }
      ]
    },
    orders: [
      {
        id: 'ORD-1001',
        createdAt: '2026-12-01T10:15:00+08:00',
        branchId: 'kuta',
        customerName: 'Putu Sari',
        whatsapp: '081238001122',
        promoCode: 'IG-MENTAI15',
        campaignId: 1,
        items: [{ productId: 1, name: 'Dimsum Mentai Mozzarella', qty: 4, price: 35000 }],
        subtotal: 140000,
        discountPct: 15,
        total: 119000,
        paymentMethod: 'QRIS Otomatis (Simulasi)',
        paymentStatus: 'Lunas',
        bomUpdated: true,
        rating: 5,
        review: 'Mentai hangat dan kejunya lumer.'
      },
      {
        id: 'ORD-1002',
        createdAt: '2026-12-01T14:20:00+08:00',
        branchId: 'denpasar',
        customerName: 'Made Aditya',
        whatsapp: '085739004455',
        promoCode: 'IG-MENTAI15',
        campaignId: 1,
        items: [{ productId: 3, name: 'Dimsum Mentai Tart', qty: 6, price: 38000 }],
        subtotal: 228000,
        discountPct: 15,
        total: 193800,
        paymentMethod: 'QRIS Otomatis (Simulasi)',
        paymentStatus: 'Lunas',
        bomUpdated: true,
        rating: 5,
        review: 'Porsi besar cocok buat acara kantor.'
      },
      {
        id: 'ORD-1003',
        createdAt: '2026-12-01T17:45:00+08:00',
        branchId: 'kuta',
        customerName: 'Komang Ayu',
        whatsapp: '087861009988',
        promoCode: 'TT-LUMER20',
        campaignId: 2,
        items: [{ productId: 2, name: 'Dimsum Goreng Keju Lumer', qty: 3, price: 30000 }],
        subtotal: 90000,
        discountPct: 20,
        total: 72000,
        paymentMethod: 'QRIS Otomatis (Simulasi)',
        paymentStatus: 'Lunas',
        bomUpdated: false,
        rating: 4,
        review: 'Enak dan renyah.'
      }
    ],
    purchaseOrders: [
      {
        noPo: 'PO-20261201-01',
        branchId: 'kuta',
        itemId: 'k-ayam',
        itemName: 'Fillet Dada Ayam Giling',
        qty: 15,
        unit: 'Kg',
        supplier: 'PT Bali Unggas Segar',
        status: 'Menunggu Penerimaan',
        createdAt: '2026-12-01T09:00:00+08:00'
      }
    ],
    goodsReceipts: [],
    supplierReturns: []
  };
}

export function getCloudConfig() {
  const globalCfg = window.DIMSUM_CONFIG || {};
  let localCfg = {};
  try {
    localCfg = JSON.parse(localStorage.getItem(CLOUD_CFG_KEY) || '{}');
  } catch (_) {}
  return {
    url: (localCfg.url || globalCfg.SUPABASE_URL || '').trim().replace(/\/$/, ''),
    anonKey: (localCfg.anonKey || globalCfg.SUPABASE_ANON_KEY || '').trim()
  };
}

export function saveCloudConfig(url, anonKey) {
  localStorage.setItem(CLOUD_CFG_KEY, JSON.stringify({ url: url.trim(), anonKey: anonKey.trim() }));
}

export async function loadState() {
  const cfg = getCloudConfig();
  if (cfg.url && cfg.anonKey) {
    try {
      const res = await fetch(`${cfg.url}/rest/v1/dimsum_app_state?id=eq.main&select=payload`, {
        headers: {
          apikey: cfg.anonKey,
          Authorization: `Bearer ${cfg.anonKey}`
        }
      });
      if (res.ok) {
        const rows = await res.json();
        if (rows.length > 0 && rows[0].payload) {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(rows[0].payload));
          return { state: rows[0].payload, mode: 'cloud', syncError: null };
        }
        const seed = loadLocalOnly();
        await syncToCloud(seed, cfg);
        return { state: seed, mode: 'cloud', syncError: null };
      }
      return { state: loadLocalOnly(), mode: 'local-fallback', syncError: `HTTP ${res.status} dari Supabase` };
    } catch (err) {
      return { state: loadLocalOnly(), mode: 'local-fallback', syncError: err.message };
    }
  }
  return { state: loadLocalOnly(), mode: 'local', syncError: null };
}

function loadLocalOnly() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch (_) {}
  const initial = createInitialState();
  localStorage.setItem(STORAGE_KEY, JSON.stringify(initial));
  return initial;
}

async function syncToCloud(state, cfg) {
  const res = await fetch(`${cfg.url}/rest/v1/dimsum_app_state?on_conflict=id`, {
    method: 'POST',
    headers: {
      apikey: cfg.anonKey,
      Authorization: `Bearer ${cfg.anonKey}`,
      'Content-Type': 'application/json',
      Prefer: 'resolution=merge-duplicates,return=minimal'
    },
    body: JSON.stringify({ id: 'main', payload: state, updated_at: new Date().toISOString() })
  });
  if (!res.ok) throw new Error(`Supabase HTTP ${res.status}`);
}

export async function saveState(state) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  const cfg = getCloudConfig();
  if (cfg.url && cfg.anonKey) {
    try {
      await syncToCloud(state, cfg);
      return { mode: 'cloud', syncError: null };
    } catch (err) {
      return { mode: 'local-fallback', syncError: err.message };
    }
  }
  return { mode: 'local', syncError: null };
}

export async function resetState() {
  const fresh = createInitialState();
  await saveState(fresh);
  return fresh;
}
