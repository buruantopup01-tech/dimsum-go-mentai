-- Skema Basis Data Relasional UMKM Dimsum Go! Mentai Bali (PostgreSQL / Supabase)
-- 10 Outlet Resmi Bali | Harga Menu Termasuk PB1 | Relasi 1:1 PO-Penerimaan-Faktur-Retur & PO Gantung

CREATE TABLE IF NOT EXISTS cabang (
  id_cabang TEXT PRIMARY KEY,
  nama_cabang TEXT NOT NULL,
  alamat_outlet TEXT NOT NULL
);

INSERT INTO cabang (id_cabang, nama_cabang, alamat_outlet) VALUES
  ('sumatera', 'Jl. Sumatera', 'Denpasar Barat'),
  ('batukaru', 'Jl. Gn. Batukaru', 'Denpasar Barat'),
  ('tukad-barito', 'Jl. Tukad Barito', 'Renon, Denpasar Selatan'),
  ('padang-luwih', 'Jl. Raya Padang Luwih', 'Dalung, Kuta Utara'),
  ('living-world', 'Living World Denpasar', 'Gatot Subroto Timur, Denpasar'),
  ('pemogan', 'Jl. Raya Pemogan', 'Denpasar Selatan'),
  ('akasia', 'Jl. Akasia', 'Denpasar Timur'),
  ('ayani', 'Jl. A. Yani', 'Denpasar Utara'),
  ('batubulan', 'Batubulan', 'Sukawati, Gianyar'),
  ('icon-mall', 'Icon Mall Sanur', 'Sanur, Denpasar Selatan')
ON CONFLICT (id_cabang) DO NOTHING;

CREATE TABLE IF NOT EXISTS kampanye_smm (
  id_kampanye SERIAL PRIMARY KEY,
  kode_promo TEXT NOT NULL UNIQUE,
  platform TEXT NOT NULL,
  diskon_persen INTEGER NOT NULL DEFAULT 0 CHECK (diskon_persen BETWEEN 0 AND 90),
  biaya_iklan INTEGER NOT NULL DEFAULT 0,
  status_aktif BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS produk_dimsum (
  id_produk SERIAL PRIMARY KEY,
  kategori_menu TEXT NOT NULL DEFAULT 'mentai-ori',
  nama_menu TEXT NOT NULL,
  harga_jual INTEGER NOT NULL CHECK (harga_jual >= 0),
  hpp_satuan INTEGER NOT NULL DEFAULT 0 CHECK (hpp_satuan >= 0),
  kategori_rasa TEXT NOT NULL,
  opsi_varian TEXT,
  catatan_paket TEXT,
  harga_termasuk_pb1 BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS konsumen (
  id_konsumen SERIAL PRIMARY KEY,
  nama_pelanggan TEXT NOT NULL,
  no_whatsapp TEXT NOT NULL,
  rating_kepuasan INTEGER CHECK (rating_kepuasan BETWEEN 1 AND 5)
);

CREATE TABLE IF NOT EXISTS pesanan (
  no_pesanan TEXT PRIMARY KEY,
  id_konsumen INTEGER REFERENCES konsumen(id_konsumen),
  id_kampanye INTEGER REFERENCES kampanye_smm(id_kampanye),
  kode_promo_input TEXT NOT NULL,
  id_cabang TEXT NOT NULL REFERENCES cabang(id_cabang),
  total_bayar INTEGER NOT NULL CHECK (total_bayar >= 0),
  status_pesanan TEXT NOT NULL DEFAULT 'Diproses' CHECK (status_pesanan IN ('Diproses', 'Siap Diambil', 'Selesai', 'Batal')),
  status_qris TEXT NOT NULL DEFAULT 'Lunas (Simulasi QRIS)',
  status_bom TEXT NOT NULL DEFAULT 'Menunggu Update Admin Cabang',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS detail_pesanan (
  id_detail SERIAL PRIMARY KEY,
  no_pesanan TEXT NOT NULL REFERENCES pesanan(no_pesanan) ON DELETE CASCADE,
  id_produk INTEGER NOT NULL REFERENCES produk_dimsum(id_produk),
  varian_dipilih TEXT,
  qty_porsi INTEGER NOT NULL CHECK (qty_porsi > 0),
  subtotal INTEGER NOT NULL CHECK (subtotal >= 0)
);

CREATE TABLE IF NOT EXISTS bahan_baku (
  id_bahan TEXT PRIMARY KEY,
  nama_bahan TEXT NOT NULL,
  satuan TEXT NOT NULL
);

INSERT INTO bahan_baku (id_bahan, nama_bahan, satuan) VALUES
  ('ayam', 'Fillet Dada Ayam Giling', 'Kg'),
  ('udang', 'Udang Kupas Segar', 'Kg'),
  ('keju', 'Keju Mozzarella Batang', 'Kg'),
  ('kulit', 'Kulit Pangsit Dimsum', 'Pack'),
  ('mentai', 'Saus Mentai & Chilli Oil', 'Kg')
ON CONFLICT (id_bahan) DO NOTHING;

CREATE TABLE IF NOT EXISTS supplier (
  id_supplier TEXT PRIMARY KEY,
  nama_supplier TEXT NOT NULL
);

-- Multi-supplier & harga kontrak per bahan baku (composite PK id_supplier + id_bahan)
CREATE TABLE IF NOT EXISTS supplier_bahan (
  id_supplier TEXT NOT NULL REFERENCES supplier(id_supplier),
  id_bahan TEXT NOT NULL REFERENCES bahan_baku(id_bahan),
  harga_satuan INTEGER NOT NULL CHECK (harga_satuan >= 0),
  is_primary BOOLEAN NOT NULL DEFAULT FALSE,
  PRIMARY KEY (id_supplier, id_bahan)
);

CREATE TABLE IF NOT EXISTS stok_bahan_cabang (
  id_stok SERIAL PRIMARY KEY,
  id_cabang TEXT NOT NULL REFERENCES cabang(id_cabang),
  id_bahan TEXT REFERENCES bahan_baku(id_bahan),
  nama_bahan TEXT NOT NULL,
  satuan TEXT NOT NULL,
  qty_stok NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (qty_stok >= 0),
  safety_stock NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (safety_stock >= 0),
  id_supplier TEXT REFERENCES supplier(id_supplier),
  mutu_kualitatif TEXT NOT NULL CHECK (mutu_kualitatif IN ('Sangat Segar', 'Layak Pakai', 'Rusak / Reject'))
);

CREATE TABLE IF NOT EXISTS purchase_order (
  no_po TEXT PRIMARY KEY,
  id_cabang TEXT NOT NULL REFERENCES cabang(id_cabang),
  id_stok INTEGER NOT NULL REFERENCES stok_bahan_cabang(id_stok),
  id_supplier TEXT NOT NULL REFERENCES supplier(id_supplier),
  qty_order NUMERIC(10,2) NOT NULL CHECK (qty_order > 0),
  qty_diterima_total NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (qty_diterima_total >= 0),
  harga_satuan INTEGER NOT NULL DEFAULT 0 CHECK (harga_satuan >= 0),
  total_po INTEGER NOT NULL DEFAULT 0 CHECK (total_po >= 0),
  status_po TEXT NOT NULL DEFAULT 'Menunggu Penerimaan'
    CHECK (status_po IN ('Menunggu Penerimaan', 'Gantung (Parsial)', 'Diterima', 'Diterima - Rusak (Retur)')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Mendukung PO Gantung (partial delivery): 1 PO dapat memiliki >= 1 penerimaan bertahap (tanpa UNIQUE pada no_po).
CREATE TABLE IF NOT EXISTS penerimaan_barang (
  no_terima TEXT PRIMARY KEY,
  no_po TEXT NOT NULL REFERENCES purchase_order(no_po),
  id_cabang TEXT NOT NULL REFERENCES cabang(id_cabang),
  qty_diterima NUMERIC(10,2) NOT NULL CHECK (qty_diterima > 0),
  mutu_kualitatif TEXT NOT NULL CHECK (mutu_kualitatif IN ('Sangat Segar', 'Layak Pakai', 'Rusak / Reject')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_penerimaan_no_po ON penerimaan_barang(no_po);

-- Relasi ketat 1:1 penerimaan_barang <-> faktur_supplier (no_terima UNIQUE NOT NULL)
CREATE TABLE IF NOT EXISTS faktur_supplier (
  no_faktur TEXT PRIMARY KEY,
  no_terima TEXT NOT NULL UNIQUE REFERENCES penerimaan_barang(no_terima),
  no_po TEXT NOT NULL REFERENCES purchase_order(no_po),
  id_cabang TEXT NOT NULL REFERENCES cabang(id_cabang),
  id_supplier TEXT NOT NULL REFERENCES supplier(id_supplier),
  nominal_bruto INTEGER NOT NULL DEFAULT 0 CHECK (nominal_bruto >= 0),
  potongan_retur INTEGER NOT NULL DEFAULT 0 CHECK (potongan_retur >= 0),
  total_tagihan INTEGER NOT NULL CHECK (total_tagihan >= 0),
  termin_bayar TEXT NOT NULL DEFAULT 'Net 14' CHECK (termin_bayar IN ('COD', 'Net 7', 'Net 14')),
  status_bayar TEXT NOT NULL DEFAULT 'Belum Lunas' CHECK (status_bayar IN ('Belum Lunas', 'Lunas')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Relasi ketat 1:1 penerimaan_barang <-> retur_barang (no_terima UNIQUE NOT NULL)
CREATE TABLE IF NOT EXISTS retur_barang (
  no_retur TEXT PRIMARY KEY,
  no_terima TEXT NOT NULL UNIQUE REFERENCES penerimaan_barang(no_terima),
  id_stok INTEGER REFERENCES stok_bahan_cabang(id_stok),
  id_cabang TEXT NOT NULL REFERENCES cabang(id_cabang),
  qty_retur NUMERIC(10,2) NOT NULL CHECK (qty_retur > 0),
  alasan_retur TEXT NOT NULL,
  status_retur TEXT NOT NULL DEFAULT 'Menunggu Penggantian Supplier',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS evaluasi_qc_retur (
  id_evaluasi SERIAL PRIMARY KEY,
  id_stok INTEGER NOT NULL REFERENCES stok_bahan_cabang(id_stok),
  no_po_terkait TEXT,
  tgl_audit TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  mutu_kualitatif TEXT NOT NULL CHECK (mutu_kualitatif IN ('Sangat Segar', 'Layak Pakai', 'Rusak / Reject')),
  auto_retur_status TEXT NOT NULL DEFAULT 'Tidak Perlu',
  catatan_retur TEXT
);

-- ============================================================================
-- BATAS KEAMANAN AKADEMIK vs PRODUKSI (RLS BOUNDARY)
-- ============================================================================
-- 1. MODE AKADEMIK (GitHub Pages + PWA Statis):
--    Tabel `dimsum_app_state` di bawah menggunakan policy publik `"public_demo_rw"`
--    agar purwarupa tanpa backend Auth dapat membaca/menulis JSONB lintas perangkat.
--    Seluruh tabel relasional ternormalisasi di atas mengaktifkan RLS default-deny
--    (tidak bisa diakses langsung oleh role `anon` dari browser publik).
-- 2. MODE PRODUKSI MULTI-OUTLET:
--    - HAPUS policy `"public_demo_rw"` pada `dimsum_app_state` atau hentikan penggunaan
--      JSONB tunggal.
--    - Aktifkan Supabase Auth (JWT) dengan role/claim `branch_id` & `is_owner`.
--    - Tambahkan RLS policy berbasis `auth.role() = 'authenticated'` dan filter
--      `id_cabang = auth.jwt()->>'branch_id'` pada tabel `pesanan`, `stok_bahan_cabang`,
--      `purchase_order`, `penerimaan_barang`, `faktur_supplier`, dan `retur_barang`.
-- ============================================================================

ALTER TABLE cabang ENABLE ROW LEVEL SECURITY;
ALTER TABLE kampanye_smm ENABLE ROW LEVEL SECURITY;
ALTER TABLE produk_dimsum ENABLE ROW LEVEL SECURITY;
ALTER TABLE konsumen ENABLE ROW LEVEL SECURITY;
ALTER TABLE pesanan ENABLE ROW LEVEL SECURITY;
ALTER TABLE detail_pesanan ENABLE ROW LEVEL SECURITY;
ALTER TABLE bahan_baku ENABLE ROW LEVEL SECURITY;
ALTER TABLE supplier ENABLE ROW LEVEL SECURITY;
ALTER TABLE supplier_bahan ENABLE ROW LEVEL SECURITY;
ALTER TABLE stok_bahan_cabang ENABLE ROW LEVEL SECURITY;
ALTER TABLE purchase_order ENABLE ROW LEVEL SECURITY;
ALTER TABLE penerimaan_barang ENABLE ROW LEVEL SECURITY;
ALTER TABLE faktur_supplier ENABLE ROW LEVEL SECURITY;
ALTER TABLE retur_barang ENABLE ROW LEVEL SECURITY;
ALTER TABLE evaluasi_qc_retur ENABLE ROW LEVEL SECURITY;

-- Tabel state sinkronisasi cepat untuk antarmuka PWA statis (demo akademik)
CREATE TABLE IF NOT EXISTS dimsum_app_state (
  id TEXT PRIMARY KEY,
  payload JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE dimsum_app_state ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "public_demo_rw" ON dimsum_app_state;
CREATE POLICY "public_demo_rw" ON dimsum_app_state FOR ALL USING (true) WITH CHECK (true);
