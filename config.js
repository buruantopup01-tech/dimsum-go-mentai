// Konfigurasi opsional Cloud Sync (Supabase Free Tier).
// Biarkan kosong jika ingin langsung berjalan dengan localStorage (gratis tanpa setup).
// Isi URL & Anon Key proyek Supabase Anda jika ingin sinkronisasi data antar HP & laptop.
window.DIMSUM_CONFIG = {
  SUPABASE_URL: '',
  SUPABASE_ANON_KEY: '',
  // PIN demo kuliah tetap kompatibel; Admin Cabang dapat beralih antar 10 outlet Bali.
  ADMIN_PINS: {
    kuta: '1111',
    denpasar: '2222',
    owner: '9999'
  },
  ADMIN_SCOPES: {
    kuta: {
      label: 'Admin Outlet Bali (Area Badung / Kuta Utara)',
      defaultBranch: 'padang-luwih'
    },
    denpasar: {
      label: 'Admin Outlet Denpasar & Gianyar',
      defaultBranch: 'sumatera'
    },
    owner: {
      label: 'Owner Dimsum Go! Mentai (10 Outlet)',
      defaultBranch: 'sumatera'
    }
  }
};
