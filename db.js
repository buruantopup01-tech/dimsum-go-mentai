// Data Store Adapter: localStorage default + Supabase REST cloud sync opsional.
// shortcut: single JSONB row sync in dimsum_app_state avoids multi-table client transaction boilerplate; migrate to per-table PostgREST endpoints + Auth RLS before multi-kasir concurrency scale.

const STORAGE_KEY = 'dimsum_go_mentai_state_v5';
const CLOUD_CFG_KEY = 'dimsum_go_mentai_cloud_cfg_v1';
const DIRTY_OFFLINE_KEY = 'dimsum_go_mentai_dirty_offline_v1';
const LAST_CLOUD_AT_KEY = 'dimsum_go_mentai_cloud_updated_at_v1';

const VALID_QC = new Set(['Sangat Segar', 'Layak Pakai', 'Rusak / Reject']);
const VALID_ORDER_STATUS = new Set(['Diproses', 'Siap Diambil', 'Selesai', 'Batal']);

const OUTLETS = [
  { id: 'sumatera', name: 'Jl Sumatera', area: 'Denpasar Barat' },
  { id: 'batukaru', name: 'Jl Gn Batukaru', area: 'Denpasar Barat' },
  { id: 'tukad-barito', name: 'Jl Tukad Barito', area: 'Renon, Denpasar Selatan' },
  { id: 'padang-luwih', name: 'Jl Raya Padang Luwih', area: 'Dalung, Kuta Utara' },
  { id: 'living-world', name: 'Living World', area: 'Gatot Subroto Timur, Denpasar' },
  { id: 'pemogan', name: 'Jl Raya Pemogan', area: 'Denpasar Selatan' },
  { id: 'akasia', name: 'Jl Akasia', area: 'Denpasar Timur' },
  { id: 'ayani', name: 'Jl Ayani', area: 'Denpasar Utara' },
  { id: 'batubulan', name: 'Batubulan', area: 'Sukawati, Gianyar' },
  { id: 'icon-mall', name: 'Icon Mall', area: 'Sanur, Denpasar Selatan' }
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

const r = (code, qtyPerUnit) => ({ code, qtyPerUnit });

// Format: [id, category, name, tag, price, hpp, bomRecipe, desc, extra?]
const MENU_ROWS = [
  // Dimsum Mentai Ori
  [1, 'mentai-ori', 'Dimsum Mentai 4pcs', 'Favorit', 17000, 7200,
    [r('ayam', 0.06), r('udang', 0.02), r('kulit', 0.08), r('mentai', 0.03)],
    '4 pcs dimsum ayam udang kukus lembut dengan saus mentai aburi smokey.'],
  [2, 'mentai-ori', 'Dimsum Mentai 6pcs', 'Terlaris', 25000, 10800,
    [r('ayam', 0.09), r('udang', 0.03), r('kulit', 0.12), r('mentai', 0.04)],
    '6 pcs dimsum original mentai panggang, porsi pas untuk santai.'],
  [3, 'mentai-ori', 'Dimsum Mentai 8pcs', 'Hemat', 37000, 14400,
    [r('ayam', 0.12), r('udang', 0.04), r('kulit', 0.16), r('mentai', 0.05)],
    '8 pcs dimsum original mentai hangat dengan taburan nori flakes.'],
  [4, 'mentai-ori', 'Dimsum Mentai 20pcs', 'Sharing', 88000, 36000,
    [r('ayam', 0.3), r('udang', 0.1), r('kulit', 0.4), r('mentai', 0.12)],
    '20 pcs dimsum original mentai dalam loyang aluminium untuk keluarga.'],
  // Dimsum Mentai Topping
  [5, 'mentai-topping', 'Dimsum Mentai Topping 4pcs', 'Topping', 22000, 9500,
    [r('ayam', 0.06), r('udang', 0.02), r('keju', 0.03), r('kulit', 0.08), r('mentai', 0.03)],
    '4 pcs dimsum mentai dengan pilihan topping Mozza, Cheese Melt, atau Nori.', { variants: TOPPING_VARIANTS }],
  [6, 'mentai-topping', 'Dimsum Mentai Topping 6pcs', 'Terlaris', 33000, 14200,
    [r('ayam', 0.09), r('udang', 0.03), r('keju', 0.045), r('kulit', 0.12), r('mentai', 0.04)],
    '6 pcs dimsum mentai aburi dengan pilihan topping Mozza, Cheese Melt, atau Nori.', { variants: TOPPING_VARIANTS }],
  [7, 'mentai-topping', 'Dimsum Mentai Topping 8pcs', 'Favorit', 48000, 19000,
    [r('ayam', 0.12), r('udang', 0.04), r('keju', 0.06), r('kulit', 0.16), r('mentai', 0.05)],
    '8 pcs dimsum mentai dengan topping melimpah (Mozza / Cheese Melt / Nori).', { variants: TOPPING_VARIANTS }],
  [8, 'mentai-topping', 'Dimsum Mentai Topping 20pcs', 'Sharing', 115000, 48000,
    [r('ayam', 0.3), r('udang', 0.1), r('keju', 0.15), r('kulit', 0.4), r('mentai', 0.12)],
    '20 pcs dimsum mentai loyang besar dengan pilihan topping Mozza, Cheese Melt, atau Nori.', { variants: TOPPING_VARIANTS }],
  [9, 'mentai-topping', 'Dimsum Mentai 20pcs MIX', 'Best Mix', 127000, 52000,
    [r('ayam', 0.3), r('udang', 0.1), r('keju', 0.18), r('kulit', 0.4), r('mentai', 0.12)],
    '20 pcs dimsum mentai kombinasi lengkap topping Mozza, Cheese Melt, dan Nori.', { note: 'Mix Mozza, Cheese Melt & Nori' }],
  // Dimsum Keju Lumer
  [10, 'keju-lumer', 'Dimsum Keju Lumer 2pcs Ori', 'Crispy', 30000, 11500,
    [r('ayam', 0.04), r('keju', 0.04), r('kulit', 0.04)],
    '2 pcs dimsum goreng isi keju lumer gurih dengan kulit renyah.', { note: 'Free Sauce' }],
  [11, 'keju-lumer', 'Dimsum Keju Lumer 2pcs Mentai', 'Mentai', 30000, 12500,
    [r('ayam', 0.04), r('keju', 0.04), r('kulit', 0.04), r('mentai', 0.02)],
    '2 pcs dimsum goreng isi keju lumer berpadu saus mentai aburi.', { note: 'Free Sauce' }],
  [12, 'keju-lumer', 'Dimsum Keju Lumer 4pcs Ori', 'Sharing', 55000, 22000,
    [r('ayam', 0.08), r('keju', 0.08), r('kulit', 0.08)],
    '4 pcs dimsum goreng keju lumer original renyah untuk sharing.', { note: 'Free Sauce' }],
  [13, 'keju-lumer', 'Dimsum Keju Lumer 4pcs Mentai', 'Favorit', 55000, 24000,
    [r('ayam', 0.08), r('keju', 0.08), r('kulit', 0.08), r('mentai', 0.04)],
    '4 pcs dimsum goreng keju lumer siram saus mentai smokey.', { note: 'Free Sauce' }],
  [14, 'keju-lumer', 'Dimsum Keju Lumer 4pcs Frozen', 'Frozen', 50000, 21000,
    [r('ayam', 0.08), r('keju', 0.08), r('kulit', 0.08)],
    '4 pcs dimsum keju lumer kemasan frozen siap goreng di rumah.', { note: 'Free Sauce' }],
  // Dimsum Big Party (42 pcs)
  [15, 'big-party', 'Big Party Ori Mentai', '42pcs', 210000, 82000,
    [r('ayam', 0.63), r('udang', 0.21), r('kulit', 0.84), r('mentai', 0.3)],
    'Loyang jumbo 42 pcs dimsum original mentai untuk acara & kumpul bareng.', { note: BIG_PARTY_NOTE }],
  [16, 'big-party', 'Big Party Topping', '42pcs', 265000, 105000,
    [r('ayam', 0.63), r('udang', 0.21), r('keju', 0.32), r('kulit', 0.84), r('mentai', 0.3)],
    'Loyang jumbo 42 pcs dimsum mentai topping (Mozza / Cheese Melt / Nori).', { variants: TOPPING_VARIANTS, note: BIG_PARTY_NOTE }],
  [17, 'big-party', 'Big Party Mix', 'Jumbo Mix', 285000, 112000,
    [r('ayam', 0.63), r('udang', 0.21), r('keju', 0.36), r('kulit', 0.84), r('mentai', 0.3)],
    'Loyang jumbo 42 pcs dimsum mentai mix ori & aneka topping spesial.', { note: BIG_PARTY_NOTE }],
  // Birthday Package
  [18, 'birthday', 'Dimsum Tart Original Mentai 20pcs', 'Birthday', 149000, 54000,
    [r('ayam', 0.3), r('udang', 0.1), r('kulit', 0.4), r('mentai', 0.15)],
    'Dimsum Tart 20 pcs Original Mentai siap rayakan ulang tahun.', { image: './img/menu-dimsum-tart.webp', note: BIRTHDAY_NOTE }],
  [19, 'birthday', 'Dimsum Tart Mentai Mix 20pcs', 'Birthday', 176000, 64000,
    [r('ayam', 0.3), r('udang', 0.1), r('keju', 0.18), r('kulit', 0.4), r('mentai', 0.15)],
    'Dimsum Tart 20 pcs Mentai Mix aneka topping spesial ulang tahun.', { image: './img/menu-dimsum-tart.webp', note: BIRTHDAY_NOTE }],
  [20, 'birthday', 'Dimsum Tower Original Mentai 28pcs', 'Birthday', 204000, 74000,
    [r('ayam', 0.42), r('udang', 0.14), r('kulit', 0.56), r('mentai', 0.2)],
    'Dimsum Tower 2 tingkat (28 pcs Original Mentai) untuk perayaan meriah.', { image: './img/menu-dimsum-tower.webp', note: BIRTHDAY_NOTE }],
  [21, 'birthday', 'Dimsum Tower Mentai Mix 28pcs', 'Special', 248000, 90000,
    [r('ayam', 0.42), r('udang', 0.14), r('keju', 0.25), r('kulit', 0.56), r('mentai', 0.2)],
    'Dimsum Tower 2 tingkat (28 pcs Mentai Mix) lengkap perlengkapan pesta.', { image: './img/menu-dimsum-tower.webp', note: BIRTHDAY_NOTE }],
  // Add On (bebas bahan daging/udang/keju/kulit)
  [22, 'addon', 'Chilli Oil Small', 'Add On', 2000, 800,
    [r('mentai', 0.01)],
    'Tambahan sambal chilli oil porsi small pedas gurih.'],
  [23, 'addon', 'Chilli Oil Regular', 'Add On', 4000, 1500,
    [r('mentai', 0.02)],
    'Tambahan sambal chilli oil porsi reguler khas Dimsum Go! Mentai.'],
  [24, 'addon', 'Saos Bangkok', 'Add On', 4000, 1500,
    [r('mentai', 0.02)],
    'Tambahan saos bangkok asam manis pedas segar.'],
  [25, 'addon', 'Paper Bag', 'Add On', 5000, 2200,
    [],
    'Paper bag resmi Dimsum Go! Mentai untuk kemasan praktis.'],
  [26, 'addon', 'Lilin + Topper Birthday', 'Add On', 4000, 1800,
    [],
    'Lilin ulang tahun dan topper Happy Birthday tambahan.'],
  [27, 'addon', 'Kartu Ucapan', 'Add On', 2000, 700,
    [],
    'Kartu ucapan spesial untuk kado atau kejutan ulang tahun.']
];

const SUPPLIERS = [
  { id: 'SUP-01', name: 'PT Bali Unggas Segar', phone: '08113900101', defaultTerms: 'Net 14' },
  { id: 'SUP-02', name: 'CV Mina Jimbaran', phone: '08113900102', defaultTerms: 'Net 7' },
  { id: 'SUP-03', name: 'UD Dairy Dewata', phone: '08113900103', defaultTerms: 'Net 14' },
  { id: 'SUP-04', name: 'Sentra Pangsit Denpasar', phone: '08113900104', defaultTerms: 'COD' },
  { id: 'SUP-05', name: 'Dapur Pusat Dimsum Bali', phone: '08113900105', defaultTerms: 'Net 14' },
  { id: 'SUP-06', name: 'CV Prima Pangan Bali', phone: '08113900106', defaultTerms: 'Net 7' }
];

// SUPPLIER_BAHAN: composite key (supplierId, materialCode), >= 2 supplier per bahan baku
const SUPPLIER_MATERIALS = [
  { supplierId: 'SUP-01', materialCode: 'ayam', unit: 'Kg', unitPrice: 42000, isPrimary: true },
  { supplierId: 'SUP-06', materialCode: 'ayam', unit: 'Kg', unitPrice: 44000, isPrimary: false },
  { supplierId: 'SUP-02', materialCode: 'udang', unit: 'Kg', unitPrice: 85000, isPrimary: true },
  { supplierId: 'SUP-06', materialCode: 'udang', unit: 'Kg', unitPrice: 88000, isPrimary: false },
  { supplierId: 'SUP-03', materialCode: 'keju', unit: 'Kg', unitPrice: 95000, isPrimary: true },
  { supplierId: 'SUP-06', materialCode: 'keju', unit: 'Kg', unitPrice: 98000, isPrimary: false },
  { supplierId: 'SUP-04', materialCode: 'kulit', unit: 'Pack', unitPrice: 12000, isPrimary: true },
  { supplierId: 'SUP-06', materialCode: 'kulit', unit: 'Pack', unitPrice: 13000, isPrimary: false },
  { supplierId: 'SUP-05', materialCode: 'mentai', unit: 'Kg', unitPrice: 48000, isPrimary: true },
  { supplierId: 'SUP-03', materialCode: 'mentai', unit: 'Kg', unitPrice: 51000, isPrimary: false }
];

const INVENTORY_TEMPLATE = [
  { code: 'ayam', name: 'Fillet Dada Ayam Giling', qty: 14.0, safety: 10.0, unit: 'Kg', supplierId: 'SUP-01', supplier: 'PT Bali Unggas Segar', qc: 'Sangat Segar' },
  { code: 'udang', name: 'Udang Kupas Segar', qty: 12.0, safety: 8.0, unit: 'Kg', supplierId: 'SUP-02', supplier: 'CV Mina Jimbaran', qc: 'Sangat Segar' },
  { code: 'keju', name: 'Keju Mozzarella Batang', qty: 7.5, safety: 5.0, unit: 'Kg', supplierId: 'SUP-03', supplier: 'UD Dairy Dewata', qc: 'Sangat Segar' },
  { code: 'kulit', name: 'Kulit Pangsit Dimsum', qty: 24.0, safety: 15.0, unit: 'Pack', supplierId: 'SUP-04', supplier: 'Sentra Pangsit Denpasar', qc: 'Sangat Segar' },
  { code: 'mentai', name: 'Saus Mentai & Chilli Oil', qty: 9.0, safety: 5.0, unit: 'Kg', supplierId: 'SUP-05', supplier: 'Dapur Pusat Dimsum Bali', qc: 'Sangat Segar' }
];

const BRANCH_STOCK_OVERRIDES = {
  sumatera: { ayam: { qty: 4.5 }, keju: { qty: 3.0, qc: 'Layak Pakai' } },
  'padang-luwih': { ayam: { qty: 6.0 }, kulit: { qty: 12.0 } },
  'tukad-barito': { mentai: { qty: 3.5 } },
  'icon-mall': { udang: { qty: 6.5 } }
};

function buildProducts() {
  return MENU_ROWS.map(([id, category, name, tag, price, hpp, bomRecipe, desc, extra = {}]) => ({
    id,
    category,
    name,
    tag,
    price,
    hpp,
    bomRecipe: bomRecipe.map((item) => ({ ...item })),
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
          code: tpl.code,
          name: tpl.name,
          qty: tpl.qty,
          safety: tpl.safety,
          unit: tpl.unit,
          supplierId: tpl.supplierId,
          supplier: tpl.supplier,
          qc: tpl.qc,
          ...(overrides[tpl.code] || {})
        }))
      ];
    })
  );
}

export function generateUniqueId(prefix = 'ID') {
  const cleanPrefix = String(prefix || 'ID').trim().toUpperCase() || 'ID';
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    const token = crypto.randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase();
    return `${cleanPrefix}-${token}`;
  }
  const stamp = Date.now().toString(36).toUpperCase();
  const rand = Math.floor(Math.random() * 0x1000000).toString(36).toUpperCase().padStart(5, '0');
  return `${cleanPrefix}-${stamp}-${rand}`;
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
    suppliers: SUPPLIERS.map((s) => ({ ...s })),
    supplierMaterials: SUPPLIER_MATERIALS.map((sm) => ({ ...sm })),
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
        discountAmt: 10500,
        total: 59500,
        paymentMethod: 'QRIS Otomatis (Simulasi)',
        paymentStatus: 'Lunas',
        orderStatus: 'Selesai',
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
        discountAmt: 22350,
        total: 126650,
        paymentMethod: 'QRIS Otomatis (Simulasi)',
        paymentStatus: 'Lunas',
        orderStatus: 'Selesai',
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
        discountAmt: 22000,
        total: 88000,
        paymentMethod: 'QRIS Otomatis (Simulasi)',
        paymentStatus: 'Lunas',
        orderStatus: 'Diproses',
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
        discountAmt: 31500,
        total: 178500,
        paymentMethod: 'QRIS Otomatis (Simulasi)',
        paymentStatus: 'Lunas',
        orderStatus: 'Selesai',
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
        discountAmt: 7500,
        total: 67500,
        paymentMethod: 'QRIS Otomatis (Simulasi)',
        paymentStatus: 'Lunas',
        orderStatus: 'Diproses',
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
        receivedQty: 0,
        unit: 'Kg',
        supplierId: 'SUP-01',
        supplier: 'PT Bali Unggas Segar',
        unitPrice: 42000,
        totalAmount: 630000,
        status: 'Menunggu Penerimaan',
        createdAt: '2026-12-01T09:00:00+08:00'
      },
      {
        noPo: 'PO-20261201-02',
        branchId: 'padang-luwih',
        itemId: 'padang-luwih-kulit',
        itemName: 'Kulit Pangsit Dimsum',
        qty: 20,
        receivedQty: 0,
        unit: 'Pack',
        supplierId: 'SUP-04',
        supplier: 'Sentra Pangsit Denpasar',
        unitPrice: 12000,
        totalAmount: 240000,
        status: 'Menunggu Penerimaan',
        createdAt: '2026-12-01T10:30:00+08:00'
      }
    ],
    goodsReceipts: [],
    supplierInvoices: [],
    supplierReturns: [],
    bomDeductions: []
  };
}

function safeSetItem(key, value) {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch (err) {
    console.warn('localStorage.setItem gagal:', err?.name || err);
    return false;
  }
}

function safeGetItem(key) {
  try {
    return localStorage.getItem(key);
  } catch (_) {
    return null;
  }
}

const numOr = (val, fallback = 0) => {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
};

export function validateAndMigrateState(raw) {
  const base = createInitialState();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base;

  const outletAreaMap = new Map(OUTLETS.map((o) => [o.id, o.area]));
  const branches = Array.isArray(raw.branches) && raw.branches.length > 0
    ? raw.branches
        .filter((b) => b && typeof b === 'object' && b.id && b.name)
        .map((b) => ({
          id: String(b.id),
          name: String(b.name),
          area: (!b.area || b.area === 'Bali')
            ? (outletAreaMap.get(String(b.id)) || 'Bali')
            : String(b.area)
        }))
    : base.branches;
  const safeBranches = branches.length > 0 ? branches : base.branches;

  const categories = Array.isArray(raw.categories) && raw.categories.length > 0
    ? raw.categories.filter((c) => c && typeof c === 'object' && c.id && c.name)
    : base.categories;

  const campaigns = Array.isArray(raw.campaigns)
    ? raw.campaigns
        .filter((c) => c && typeof c === 'object' && c.code)
        .map((c, idx) => ({
          id: c.id ?? idx + 1,
          code: String(c.code).trim().toUpperCase(),
          platform: String(c.platform || 'Media Sosial'),
          discountPct: Math.min(90, Math.max(0, Math.round(numOr(c.discountPct, 0)))),
          adSpend: Math.max(0, Math.round(numOr(c.adSpend, 0))),
          active: c.active !== false
        }))
    : base.campaigns;

  const baseProdById = new Map(base.products.map((p) => [p.id, p]));
  const baseProdByName = new Map(base.products.map((p) => [p.name, p]));
  const products = Array.isArray(raw.products) && raw.products.length > 0
    ? raw.products
        .filter((p) => p && typeof p === 'object' && p.name)
        .map((p) => {
          const tpl = baseProdById.get(p.id) || baseProdByName.get(p.name);
          const hasRecipe = Array.isArray(p.bomRecipe);
          return {
            ...(tpl || {}),
            ...p,
            id: p.id ?? tpl?.id,
            price: Math.max(0, Math.round(numOr(p.price, tpl?.price ?? 0))),
            hpp: Math.max(0, Math.round(numOr(p.hpp, tpl?.hpp ?? 0))),
            bomRecipe: hasRecipe
              ? p.bomRecipe
                  .filter((rItem) => rItem && rItem.code && numOr(rItem.qtyPerUnit, 0) > 0)
                  .map((rItem) => ({ code: String(rItem.code), qtyPerUnit: numOr(rItem.qtyPerUnit, 0) }))
              : (tpl?.bomRecipe ? tpl.bomRecipe.map((rItem) => ({ ...rItem })) : [])
          };
        })
    : base.products;

  const suppliers = Array.isArray(raw.suppliers) && raw.suppliers.length > 0
    ? raw.suppliers.filter((s) => s && typeof s === 'object' && s.id && s.name)
    : base.suppliers;

  const supplierMaterials = Array.isArray(raw.supplierMaterials) && raw.supplierMaterials.length > 0
    ? raw.supplierMaterials
        .filter((sm) => sm && typeof sm === 'object' && sm.supplierId && sm.materialCode)
        .map((sm) => ({
          supplierId: String(sm.supplierId),
          materialCode: String(sm.materialCode),
          unit: String(sm.unit || 'Kg'),
          unitPrice: Math.max(0, Math.round(numOr(sm.unitPrice, 0))),
          isPrimary: Boolean(sm.isPrimary)
        }))
    : base.supplierMaterials;

  const tplByCode = new Map(INVENTORY_TEMPLATE.map((t) => [t.code, t]));
  const tplByName = new Map(INVENTORY_TEMPLATE.map((t) => [t.name, t]));
  const rawInv = raw.branchInventory && typeof raw.branchInventory === 'object' ? raw.branchInventory : {};
  const branchInventory = {};
  for (const b of safeBranches) {
    const list = Array.isArray(rawInv[b.id]) ? rawInv[b.id] : null;
    if (!list || list.length === 0) {
      branchInventory[b.id] = buildBranchInventory([b])[b.id];
      continue;
    }
    branchInventory[b.id] = list
      .filter((m) => m && typeof m === 'object' && (m.id || m.name))
      .map((m) => {
        const suffix = typeof m.id === 'string' && m.id.includes('-') ? m.id.split('-').pop() : '';
        const tpl = tplByCode.get(m.code) || tplByCode.get(suffix) || tplByName.get(m.name);
        return {
          id: String(m.id || `${b.id}-${tpl?.code || 'item'}`),
          code: String(m.code || tpl?.code || ''),
          name: String(m.name || tpl?.name || 'Bahan Baku'),
          qty: Math.max(0, +numOr(m.qty, tpl?.qty ?? 0).toFixed(2)),
          safety: Math.max(0, +numOr(m.safety, tpl?.safety ?? 0).toFixed(2)),
          unit: String(m.unit || tpl?.unit || 'Kg'),
          supplierId: String(m.supplierId || tpl?.supplierId || 'SUP-01'),
          supplier: String(m.supplier || tpl?.supplier || ''),
          qc: VALID_QC.has(m.qc) ? m.qc : (tpl?.qc || 'Sangat Segar')
        };
      });
  }

  const orders = Array.isArray(raw.orders)
    ? raw.orders
        .filter((o) => o && typeof o === 'object' && o.id)
        .map((o) => {
          const items = Array.isArray(o.items)
            ? o.items.filter((it) => it && typeof it === 'object').map((it) => ({
                ...it,
                qty: Math.max(1, Math.round(numOr(it.qty, 1))),
                price: Math.max(0, Math.round(numOr(it.price, 0)))
              }))
            : [];
          const subtotal = Math.max(0, Math.round(numOr(o.subtotal, 0)));
          const total = Math.max(0, Math.round(numOr(o.total, subtotal)));
          const fallbackStatus = o.bomUpdated ? 'Selesai' : 'Diproses';
          return {
            ...o,
            id: String(o.id),
            branchId: String(o.branchId || safeBranches[0].id),
            customerName: String(o.customerName || 'Pelanggan'),
            whatsapp: String(o.whatsapp || ''),
            promoCode: String(o.promoCode || ''),
            items,
            subtotal,
            discountPct: Math.min(90, Math.max(0, Math.round(numOr(o.discountPct, 0)))),
            discountAmt: Math.max(0, Math.round(numOr(o.discountAmt, Math.max(0, subtotal - total)))),
            total,
            paymentStatus: String(o.paymentStatus || 'Lunas'),
            orderStatus: VALID_ORDER_STATUS.has(o.orderStatus) ? o.orderStatus : fallbackStatus,
            bomUpdated: Boolean(o.bomUpdated),
            rating: o.rating != null && numOr(o.rating, 0) >= 1 ? Math.min(5, Math.max(1, Math.round(numOr(o.rating, 5)))) : null,
            review: String(o.review || '')
          };
        })
    : base.orders;

  const priceLookup = new Map(supplierMaterials.map((sm) => [`${sm.supplierId}:${sm.materialCode}`, sm.unitPrice]));
  const supByName = new Map(suppliers.map((s) => [s.name, s.id]));
  const purchaseOrders = Array.isArray(raw.purchaseOrders)
    ? raw.purchaseOrders
        .filter((p) => p && typeof p === 'object' && p.noPo)
        .map((p) => {
          const qty = Math.max(0, numOr(p.qty, 0));
          const matCode = String(p.itemId || '').split('-').pop();
          const supplierId = String(p.supplierId || supByName.get(p.supplier) || tplByCode.get(matCode)?.supplierId || 'SUP-01');
          const unitPrice = Math.max(0, Math.round(numOr(p.unitPrice, priceLookup.get(`${supplierId}:${matCode}`) ?? 0)));
          const totalAmount = Math.max(0, Math.round(numOr(p.totalAmount, qty * unitPrice)));
          const defaultRec = p.status === 'Diterima' || p.status === 'Diterima - Rusak (Retur)' ? qty : 0;
          return {
            ...p,
            noPo: String(p.noPo),
            branchId: String(p.branchId || safeBranches[0].id),
            qty,
            receivedQty: Math.max(0, numOr(p.receivedQty, defaultRec)),
            supplierId,
            supplier: String(p.supplier || ''),
            unitPrice,
            totalAmount,
            status: String(p.status || 'Menunggu Penerimaan')
          };
        })
    : base.purchaseOrders;

  const goodsReceipts = Array.isArray(raw.goodsReceipts)
    ? raw.goodsReceipts.filter((rItem) => rItem && typeof rItem === 'object' && rItem.noTerima)
    : [];

  const supplierInvoices = Array.isArray(raw.supplierInvoices)
    ? raw.supplierInvoices.filter((inv) => inv && typeof inv === 'object' && inv.noFaktur).map((inv) => ({
        ...inv,
        grossAmount: Math.max(0, Math.round(numOr(inv.grossAmount, 0))),
        returnDeduction: Math.max(0, Math.round(numOr(inv.returnDeduction, 0))),
        netAmount: Math.max(0, Math.round(numOr(inv.netAmount, 0))),
        paymentTerms: String(inv.paymentTerms || 'Net 14'),
        status: inv.status === 'Lunas' ? 'Lunas' : 'Belum Lunas'
      }))
    : [];

  const supplierReturns = Array.isArray(raw.supplierReturns)
    ? raw.supplierReturns.filter((ret) => ret && typeof ret === 'object' && ret.noRetur)
    : [];

  const bomDeductions = Array.isArray(raw.bomDeductions)
    ? raw.bomDeductions.filter((d) => d && typeof d === 'object')
    : [];

  return {
    brand: raw.brand && typeof raw.brand === 'object' ? { ...base.brand, ...raw.brand } : base.brand,
    branches: safeBranches,
    categories: categories.length > 0 ? categories : base.categories,
    campaigns,
    products,
    suppliers,
    supplierMaterials,
    branchInventory,
    orders,
    purchaseOrders,
    goodsReceipts,
    supplierInvoices,
    supplierReturns,
    bomDeductions
  };
}

export function getCloudConfig() {
  const globalCfg = window.DIMSUM_CONFIG || {};
  let localCfg = {};
  try {
    localCfg = JSON.parse(safeGetItem(CLOUD_CFG_KEY) || '{}');
  } catch (_) {}
  return {
    url: (localCfg.url || globalCfg.SUPABASE_URL || '').trim().replace(/\/$/, ''),
    anonKey: (localCfg.anonKey || globalCfg.SUPABASE_ANON_KEY || '').trim()
  };
}

export function saveCloudConfig(url, anonKey) {
  safeSetItem(CLOUD_CFG_KEY, JSON.stringify({ url: String(url || '').trim(), anonKey: String(anonKey || '').trim() }));
}

export function hasDirtyOfflineChanges() {
  return safeGetItem(DIRTY_OFFLINE_KEY) === '1';
}

function loadLocalOnly() {
  const raw = safeGetItem(STORAGE_KEY);
  if (raw) {
    try {
      return validateAndMigrateState(JSON.parse(raw));
    } catch (_) {
      safeSetItem(`${STORAGE_KEY}_corrupt_backup_${Date.now()}`, raw);
    }
  }
  const initial = createInitialState();
  safeSetItem(STORAGE_KEY, JSON.stringify(initial));
  return initial;
}

async function syncToCloud(state, cfg) {
  const lastCloudAt = safeGetItem(LAST_CLOUD_AT_KEY) || '';
  const nextUpdatedAt = new Date().toISOString();
  const headers = {
    apikey: cfg.anonKey,
    Authorization: `Bearer ${cfg.anonKey}`,
    'Content-Type': 'application/json'
  };

  let res;
  if (lastCloudAt) {
    res = await fetch(
      `${cfg.url}/rest/v1/dimsum_app_state?id=eq.main&updated_at=eq.${encodeURIComponent(lastCloudAt)}`,
      {
        method: 'PATCH',
        headers: { ...headers, Prefer: 'return=representation' },
        body: JSON.stringify({ payload: state, updated_at: nextUpdatedAt })
      }
    );
  } else {
    res = await fetch(`${cfg.url}/rest/v1/dimsum_app_state?on_conflict=id`, {
      method: 'POST',
      headers: { ...headers, Prefer: 'resolution=merge-duplicates,return=representation' },
      body: JSON.stringify({ id: 'main', payload: state, updated_at: nextUpdatedAt })
    });
  }

  if (!res.ok) throw new Error(`Supabase HTTP ${res.status}`);
  const rows = await res.json().catch(() => []);
  if (lastCloudAt && Array.isArray(rows) && rows.length === 0) {
    const conflictErr = new Error('Konflik sinkronisasi: data cloud telah diubah perangkat lain.');
    conflictErr.conflict = true;
    throw conflictErr;
  }
  const savedAt = (Array.isArray(rows) && rows[0]?.updated_at) ? rows[0].updated_at : nextUpdatedAt;
  safeSetItem(LAST_CLOUD_AT_KEY, savedAt);
  safeSetItem(DIRTY_OFFLINE_KEY, '');
}

export async function loadState() {
  const cfg = getCloudConfig();
  const isDirty = hasDirtyOfflineChanges();
  const localState = loadLocalOnly();

  if (cfg.url && cfg.anonKey) {
    try {
      const res = await fetch(`${cfg.url}/rest/v1/dimsum_app_state?id=eq.main&select=payload,updated_at`, {
        headers: {
          apikey: cfg.anonKey,
          Authorization: `Bearer ${cfg.anonKey}`
        }
      });
      if (res.ok) {
        const rows = await res.json();
        if (rows.length > 0 && rows[0].payload) {
          const cloudUpdatedAt = rows[0].updated_at || '';
          const lastCloudAt = safeGetItem(LAST_CLOUD_AT_KEY) || '';

          if (isDirty) {
            // Jangan pernah menimpa perubahan lokal offline secara diam-diam saat reload.
            if (!lastCloudAt || cloudUpdatedAt === lastCloudAt) {
              if (cloudUpdatedAt) safeSetItem(LAST_CLOUD_AT_KEY, cloudUpdatedAt);
              try {
                await syncToCloud(localState, cfg);
                return { state: localState, mode: 'cloud', syncError: null, dirtyOffline: false, conflict: false };
              } catch (pushErr) {
                return {
                  state: localState,
                  mode: 'local-fallback',
                  syncError: pushErr.message,
                  dirtyOffline: true,
                  conflict: Boolean(pushErr.conflict)
                };
              }
            }
            return {
              state: localState,
              mode: 'local-fallback',
              syncError: 'Konflik offline: perubahan lokal dipertahankan karena cloud juga diperbarui.',
              dirtyOffline: true,
              conflict: true
            };
          }

          const cloudState = validateAndMigrateState(rows[0].payload);
          safeSetItem(STORAGE_KEY, JSON.stringify(cloudState));
          if (cloudUpdatedAt) safeSetItem(LAST_CLOUD_AT_KEY, cloudUpdatedAt);
          return { state: cloudState, mode: 'cloud', syncError: null, dirtyOffline: false, conflict: false };
        }

        await syncToCloud(localState, cfg);
        return { state: localState, mode: 'cloud', syncError: null, dirtyOffline: false, conflict: false };
      }
      return { state: localState, mode: 'local-fallback', syncError: `HTTP ${res.status} dari Supabase`, dirtyOffline: isDirty, conflict: false };
    } catch (err) {
      return { state: localState, mode: 'local-fallback', syncError: err.message, dirtyOffline: isDirty, conflict: false };
    }
  }
  return { state: localState, mode: 'local', syncError: null, dirtyOffline: isDirty, conflict: false };
}

export async function saveState(state) {
  safeSetItem(STORAGE_KEY, JSON.stringify(state));
  const cfg = getCloudConfig();
  if (cfg.url && cfg.anonKey) {
    try {
      await syncToCloud(state, cfg);
      return { mode: 'cloud', syncError: null, dirtyOffline: false, conflict: false };
    } catch (err) {
      safeSetItem(DIRTY_OFFLINE_KEY, '1');
      return {
        mode: 'local-fallback',
        syncError: err.message,
        dirtyOffline: true,
        conflict: Boolean(err.conflict)
      };
    }
  }
  safeSetItem(DIRTY_OFFLINE_KEY, '');
  return { mode: 'local', syncError: null, dirtyOffline: false, conflict: false };
}

export async function resetState() {
  const fresh = createInitialState();
  const res = await saveState(fresh);
  if (res.mode === 'cloud' || res.mode === 'local') {
    safeSetItem(DIRTY_OFFLINE_KEY, '');
  }
  return fresh;
}
