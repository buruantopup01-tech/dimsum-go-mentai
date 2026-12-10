// Konfigurasi opsional Cloud Sync (Supabase Free Tier).
// Biarkan kosong jika ingin langsung berjalan dengan localStorage (gratis tanpa setup).
// Isi URL & Anon Key proyek Supabase Anda jika ingin sinkronisasi data antar HP & laptop.
window.DIMSUM_CONFIG = (() => {
  const outletAccounts = [
    ['sumatera', 'Jl Sumatera', '1001'],
    ['batukaru', 'Jl Gn Batukaru', '1002'],
    ['tukad-barito', 'Jl Tukad Barito', '1003'],
    ['padang-luwih', 'Jl Raya Padang Luwih', '1004'],
    ['living-world', 'Living World', '1005'],
    ['pemogan', 'Jl Raya Pemogan', '1006'],
    ['akasia', 'Jl Akasia', '1007'],
    ['ayani', 'Jl Ayani', '1008'],
    ['batubulan', 'Batubulan', '1009'],
    ['icon-mall', 'Icon Mall', '1010']
  ];

  const ADMIN_PINS = Object.fromEntries(outletAccounts.map(([id, , pin]) => [id, pin]));
  ADMIN_PINS.owner = '9999';

  const ADMIN_SCOPES = Object.fromEntries(
    outletAccounts.map(([id, name]) => [id, { label: `Admin Cabang ${name}`, defaultBranch: id }])
  );
  ADMIN_SCOPES.owner = {
    label: 'Owner Dimsum Go! Mentai (10 Outlet)',
    defaultBranch: 'sumatera'
  };

  return {
    SUPABASE_URL: '',
    SUPABASE_ANON_KEY: '',
    ADMIN_PINS,
    ADMIN_SCOPES
  };
})();
