// Data Store Adapter: localStorage default + Supabase REST cloud sync opsional.
// shortcut: single JSONB row sync in dimsum_app_state avoids multi-table client transaction boilerplate; migrate to per-table PostgREST endpoints + Auth RLS before multi-kasir concurrency scale.

const STORAGE_KEY = 'dimsum_go_mentai_state_v4';
const CLOUD_CFG_KEY = 'dimsum_go_mentai_cloud_cfg_v1';

const OUTLETS = [
  { id: 'sumatera', name: 'Jl. Sumatera', area: 'Denpasar Barat' },
  { id: 'batukaru', name: 'Jl. Gn. Batukaru', area: 'Denpasar Barat' },
  { id: 'tukad-barito', name: 'Jl. Tukad Barito', area: 'Renon, Denpasar Selatan' },
  { id: 'padang-luwih', name: 'Jl. Raya Padang Luwih', area: 'Dalung, Kuta Utara' },
  { id: 'living-world', name: 'Living World Denpasar', area: 'Gatot Subroto Timur, Denpasar' },
  { id: 'pemogan', name: 'Jl. Raya Pemogan', area: 'Denpasar Selatan' },
  { id: 'akasia', name: 'Jl. Akasia', area: 'Denpasar Timur' },
  { id: 'ayani', name: 'Jl. A. Yani', area: 'Denpasar Utara' },
  { id: 'batubulan', name: 'Batubulan', area: 'Sukawati, Gianyar' },
  { id: 'icon-mall', name: 'Icon Mall Sanur', area: 'Sanur, Denpasar Selatan' }
];

const CATEGORIES = [
  { id: 'mentai-ori', name: 'Dimsum Mentai Ori', subtitle: 'Dimsum Original Mentai' },
  { id: 'mentai-topping', name: 'Dimsum Mentai Topping', subtitle: 'Mozza / Cheese Melt / Nori' },
  { id: 'keju-lumer', name: 'Dimsum Keju Lumer', subtitle: 'Dimsum Goreng Keju Lumer Free Sauce' },
  { id: 'big-party', name: 'Dimsum Big Party', subtitle: 'Dimsum Mentai 42pcs + Free 4pcs Chilli Oil Reguler' },
  { id: 'birthday', name: 'Birthday Package', subtitle: 'Include Lilin, Topper Happy Birthday, Chilli Oil Regular, Paper Bag, Chilli Flakes, Sumpit' },
  { id: 'addon', name: 'Add On', subtitle: 'Chilli Oil, Saos Bangkok & Perlengkapan' }
];

const CATEGORY_IMAGES = {
  'mentai-ori': './img/menu-mentai-ori.webp',
  'mentai-topping': './img/menu-mentai-topping.webp',
  'keju-lumer': './img/menu-keju-lumer.webp',
  'big-party': './img/menu-big-party.webp',
  'birthday': './img/menu-dimsum-tart.webp',
  'addon': './img/menu-addon.webp'
};

const BIRTHDAY_NOTE = 'Include Lilin, Topper Happy Birthday, Chilli Oil Regular, Paper Bag, Chilli Flakes, Sumpit';
const BIG_PARTY_NOTE = '42pcs + Free 4pcs Chilli Oil Reguler';
const TOPPING_VARIANTS = ['Mozza', 'Cheese Melt', 'Nori'];

const MENU_ROWS = [
  // Dimsum Mentai Ori
  [1, 'mentai-ori', 'Dimsum Mentai 4pcs', 'Favorit', 17000, '4 pcs dimsum ayam udang kukus lembut dengan saus mentai aburi smokey.'],
  [2, 'mentai-ori', 'Dimsum Mentai 6pcs', 'Terlaris', 25000, '6 pcs dimsum original mentai panggang, porsi pas untuk santai.'],
  [3, 'mentai-ori', 'Dimsum Mentai 8pcs', 'Hemat', 37000, '8 pcs dimsum original mentai hangat dengan taburan nori flakes.'],
  [4, 'mentai-ori', 'Dimsum Mentai 20pcs', 'Sharing', 88000, '20 pcs dimsum original mentai dalam loyang aluminium untuk keluarga.'],
  // Dimsum Mentai Topping
  [5, 'mentai-topping', 'Dimsum Mentai Topping 4pcs', 'Topping', 22000, '4 pcs dimsum mentai dengan pilihan topping Mozza, Cheese Melt, atau Nori.', { variants: TOPPING_VARIANTS }],
  [6, 'mentai-topping', 'Dimsum Mentai Topping 6pcs', 'Terlaris', 33000, '6 pcs dimsum mentai aburi dengan pilihan topping Mozza, Cheese Melt, atau Nori.', { variants: TOPPING_VARIANTS }],
  [7, 'mentai-topping', 'Dimsum Mentai Topping 8pcs', 'Favorit', 48000, '8 pcs dimsum mentai dengan topping melimpah (Mozza / Cheese Melt / Nori).', { variants: TOPPING_VARIANTS }],
  [8, 'mentai-topping', 'Dimsum Mentai Topping 20pcs', 'Sharing', 115000, '20 pcs dimsum mentai loyang besar dengan pilihan topping Mozza, Cheese Melt, atau Nori.', { variants: TOPPING_VARIANTS }],
  [9, 'mentai-topping', 'Dimsum Mentai 20pcs MIX', 'Best Mix', 127000, '20 pcs dimsum mentai kombinasi lengkap topping Mozza, Cheese Melt, dan Nori.', { note: 'Mix Mozza, Cheese Melt & Nori' }],
  // Dimsum Keju Lumer
  [10, 'keju-lumer', 'Dimsum Keju Lumer 2pcs Ori', 'Crispy', 30000, '2 pcs dimsum goreng isi keju lumer gurih dengan kulit renyah.', { note: 'Free Sauce' }],
  [11, 'keju-lumer', 'Dimsum Keju Lumer 2pcs Mentai', 'Mentai', 30000, '2 pcs dimsum goreng isi keju lumer berpadu saus mentai aburi.', { note: 'Free Sauce' }],
  [12, 'keju-lumer', 'Dimsum Keju Lumer 4pcs Ori', 'Sharing', 55000, '4 pcs dimsum goreng keju lumer original renyah untuk sharing.', { note: 'Free Sauce' }],
  [13, 'keju-lumer', 'Dimsum Keju Lumer 4pcs Mentai', 'Favorit', 55000, '4 pcs dimsum goreng keju lumer siram saus mentai smokey.', { note: 'Free Sauce' }],
  [14, 'keju-lumer', 'Dimsum Keju Lumer 4pcs Frozen', 'Frozen', 50000, '4 pcs dimsum keju lumer kemasan frozen siap goreng di rumah.', { note: 'Free Sauce' }],
  // Dimsum Big Party
  [15, 'big-party', 'Big Party Ori Mentai', '42pcs', 210000, 'Loyang jumbo 42 pcs dimsum original mentai untuk acara & kumpul bareng.', { note: BIG_PARTY_NOTE }],
  [16, 'big-party', 'Big Party Topping', '42pcs', 265000, 'Loyang jumbo 42 pcs dimsum mentai topping (Mozza / Cheese Melt / Nori).', { variants: TOPPING_VARIANTS, note: BIG_PARTY_NOTE }],
  [17, 'big-party', 'Big Party Mix', 'Jumbo Mix', 285000, 'Loyang jumbo 42 pcs dimsum mentai mix ori & aneka topping spesial.', { note: BIG_PARTY_NOTE }],
  // Birthday Package
  [18, 'birthday', 'Dimsum Tart Original Mentai 20pcs', 'Birthday', 149000, 'Dimsum Tart 20 pcs Original Mentai siap rayakan ulang tahun.', { image: './img/menu-dimsum-tart.webp', note: BIRTHDAY_NOTE }],
  [19, 'birthday', 'Dimsum Tart Mentai Mix 20pcs', 'Birthday', 176000, 'Dimsum Tart 20 pcs Mentai Mix aneka topping spesial ulang tahun.', { image: './img/menu-dimsum-tart.webp', note: BIRTHDAY_NOTE }],
  [20, 'birthday', 'Dimsum Tower Original Mentai 28pcs', 'Birthday', 204000, 'Dimsum Tower 2 tingkat (28 pcs Original Mentai) untuk perayaan meriah.', { image: './img/menu-dimsum-tower.webp', note: BIRTHDAY_NOTE }],
  [21, 'birthday', 'Dimsum Tower Mentai Mix 28pcs', 'Special', 248000, 'Dimsum Tower 2 tingkat (28 pcs Mentai Mix) lengkap perlengkapan pesta.', { image: './img/menu-dimsum-tower.webp', note: BIRTHDAY_NOTE }],
  // Add On
  [22, 'addon', 'Chilli Oil Small', 'Add On', 2000, 'Tambahan sambal chilli oil porsi small pedas gurih.'],
  [23, 'addon', 'Chilli Oil Regular', 'Add On', 4000, 'Tambahan sambal chilli oil porsi reguler khas Dimsum Go! Mentai.'],
  [24, 'addon', 'Saos Bangkok', 'Add On', 4000, 'Tambahan saos bangkok asam manis pedas segar.'],
  [25, 'addon', 'Paper Bag', 'Add On', 5000, 'Paper bag resmi Dimsum Go! Mentai untuk kemasan praktis.'],
  [26, 'addon', 'Lilin + Topper Birthday', 'Add On', 4000, 'Lilin ulang tahun dan topper Happy Birthday tambahan.'],
  [27, 'addon', 'Kartu Ucapan', 'Add On', 2000, 'Kartu ucapan spesial untuk kado atau kejutan ulang tahun.']
];

const INVENTORY_TEMPLATE = [
  { code: 'ayam', name: 'Fillet Dada Ayam Giling', qty: 14.0, safety: 10.0, unit: 'Kg', supplier: 'PT Bali Unggas Segar', qc: 'Sangat Segar' },
  { code: 'udang', name: 'Udang Kupas Segar', qty: 12.0, safety: 8.0, unit: 'Kg', supplier: 'CV Mina Jimbaran', qc: 'Sangat Segar' },
  { code: 'keju', name: 'Keju Mozzarella Batang', qty: 7.5, safety: 5.0, unit: 'Kg', supplier: 'UD Dairy Dewata', qc: 'Sangat Segar' },
  { code: 'kulit', name: 'Kulit Pangsit Dimsum', qty: 24.0, safety: 15.0, unit: 'Pack', supplier: 'Sentra Pangsit Denpasar', qc: 'Sangat Segar' },
  { code: 'mentai', name: 'Saus Mentai & Chilli Oil', qty: 9.0, safety: 5.0, unit: 'Kg', supplier: 'Dapur Pusat Dimsum Bali', qc: 'Sangat Segar' }
];

const BRANCH_STOCK_OVERRIDES = {
  sumatera: { ayam: { qty: 4.5 }, keju: { qty: 3.0, qc: 'Layak Pakai' } },
  'padang-luwih': { ayam: { qty: 6.0 }, kulit: { qty: 12.0 } },
  'tukad-barito': { mentai: { qty: 3.5 } },
  'icon-mall': { udang: { qty: 6.5 } }
};

function buildProducts() {
  return MENU_ROWS.map(([id, category, name, tag, price, desc, extra = {}]) => ({
    id,
    category,
    name,
    tag,
    price,
    image: extra.image || CATEGORY_IMAGES[category],
    desc,
    ...(extra.variants ? { variants: [...extra.variants] } : {}),
    ...(extra.note ? { note: extra.note } : {})
  }));
}

function buildBranchInventory(branches) {
  return Object.fromEntries(
    branches.map((b) => {
      const overrides = BRANCH_STOCK_OVERRIDES[b.id] || {};
      return [
        b.id,
        INVENTORY_TEMPLATE.map((tpl) => ({
          id: `${b.id}-${tpl.code}`,
          name: tpl.name,
          qty: tpl.qty,
          safety: tpl.safety,
          unit: tpl.unit,
          supplier: tpl.supplier,
          qc: tpl.qc,
          ...(overrides[tpl.code] || {})
        }))
      ];
    })
  );
}

export function createInitialState() {
  const branches = OUTLETS.map((o) => ({ ...o }));
  return {
    brand: {
      name: 'Dimsum Go! Mentai',
      instagram: '@dimsumgo.mentai',
      linktree: 'https://linktr.ee/Dimsumgomentai',
      established: 2024,
      halal: true,
      pb1Included: true,
      pb1Note: '*Harga sudah termasuk PB1'
    },
    branches,
    categories: CATEGORIES.map((c) => ({ ...c })),
    campaigns: [
      { id: 1, code: 'IG-MENTAI15', platform: 'Instagram Reels', discountPct: 15, adSpend: 300000, active: true },
      { id: 2, code: 'TT-LUMER20', platform: 'TikTok Video', discountPct: 20, adSpend: 450000, active: true },
      { id: 3, code: 'WA-VIP10', platform: 'WhatsApp Broadcast', discountPct: 10, adSpend: 100000, active: true }
    ],
    products: buildProducts(),
    branchInventory: buildBranchInventory(branches),
    orders: [
      {
        id: 'ORD-1001',
        createdAt: '2026-12-01T10:15:00+08:00',
        branchId: 'sumatera',
        customerName: 'Putu Sari',
        whatsapp: '081238001122',
        promoCode: 'IG-MENTAI15',
        campaignId: 1,
        items: [
          { productId: 6, name: 'Dimsum Mentai Topping 6pcs (Mozza)', variant: 'Mozza', qty: 2, price: 33000 },
          { productId: 23, name: 'Chilli Oil Regular', qty: 1, price: 4000 }
        ],
        subtotal: 70000,
        discountPct: 15,
        total: 59500,
        paymentMethod: 'QRIS Otomatis (Simulasi)',
        paymentStatus: 'Lunas',
        bomUpdated: true,
        rating: 5,
        review: 'Mentai hangat dan kejunya lumer, chilli oil-nya mantap.'
      },
      {
        id: 'ORD-1002',
        createdAt: '2026-12-01T14:20:00+08:00',
        branchId: 'living-world',
        customerName: 'Made Aditya',
        whatsapp: '085739004455',
        promoCode: 'IG-MENTAI15',
        campaignId: 1,
        items: [{ productId: 18, name: 'Dimsum Tart Original Mentai 20pcs', qty: 1, price: 149000 }],
        subtotal: 149000,
        discountPct: 15,
        total: 126650,
        paymentMethod: 'QRIS Otomatis (Simulasi)',
        paymentStatus: 'Lunas',
        bomUpdated: true,
        rating: 5,
        review: 'Birthday package lengkap dengan lilin dan topper, praktis!'
      },
      {
        id: 'ORD-1003',
        createdAt: '2026-12-01T17:45:00+08:00',
        branchId: 'padang-luwih',
        customerName: 'Komang Ayu',
        whatsapp: '087861009988',
        promoCode: 'TT-LUMER20',
        campaignId: 2,
        items: [{ productId: 13, name: 'Dimsum Keju Lumer 4pcs Mentai', qty: 2, price: 55000 }],
        subtotal: 110000,
        discountPct: 20,
        total: 88000,
        paymentMethod: 'QRIS Otomatis (Simulasi)',
        paymentStatus: 'Lunas',
        bomUpdated: false,
        rating: 4,
        review: 'Kulit renyah dan keju lumernya tebal.'
      },
      {
        id: 'ORD-1004',
        createdAt: '2026-12-02T11:30:00+08:00',
        branchId: 'tukad-barito',
        customerName: 'Bagus Mahendra',
        whatsapp: '081337008811',
        promoCode: 'IG-MENTAI15',
        campaignId: 1,
        items: [{ productId: 15, name: 'Big Party Ori Mentai', qty: 1, price: 210000 }],
        subtotal: 210000,
        discountPct: 15,
        total: 178500,
        paymentMethod: 'QRIS Otomatis (Simulasi)',
        paymentStatus: 'Lunas',
        bomUpdated: true,
        rating: 5,
        review: 'Cocok buat acara kantor, dapat free 4 chilli oil reguler.'
      },
      {
        id: 'ORD-1005',
        createdAt: '2026-12-02T16:10:00+08:00',
        branchId: 'icon-mall',
        customerName: 'Ni Luh Devi',
        whatsapp: '082144556677',
        promoCode: 'WA-VIP10',
        campaignId: 3,
        items: [{ productId: 2, name: 'Dimsum Mentai 6pcs', qty: 3, price: 25000 }],
        subtotal: 75000,
        discountPct: 10,
        total: 67500,
        paymentMethod: 'QRIS Otomatis (Simulasi)',
        paymentStatus: 'Lunas',
        bomUpdated: false,
        rating: null,
        review: ''
      }
    ],
    purchaseOrders: [
      {
        noPo: 'PO-20261201-01',
        branchId: 'sumatera',
        itemId: 'sumatera-ayam',
        itemName: 'Fillet Dada Ayam Giling',
        qty: 15,
        unit: 'Kg',
        supplier: 'PT Bali Unggas Segar',
        status: 'Menunggu Penerimaan',
        createdAt: '2026-12-01T09:00:00+08:00'
      },
      {
        noPo: 'PO-20261201-02',
        branchId: 'padang-luwih',
        itemId: 'padang-luwih-kulit',
        itemName: 'Kulit Pangsit Dimsum',
        qty: 20,
        unit: 'Pack',
        supplier: 'Sentra Pangsit Denpasar',
        status: 'Menunggu Penerimaan',
        createdAt: '2026-12-01T10:30:00+08:00'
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
