-- Skema Basis Data Relasional UMKM Dimsum Go Mentai Bali (PostgreSQL / Supabase)
-- Jalankan file ini di Supabase SQL Editor untuk mengaktifkan penyimpanan cloud gratis lintas perangkat.

CREATE TABLE IF NOT EXISTS cabang (
  id_cabang TEXT PRIMARY KEY,
  nama_cabang TEXT NOT NULL,
  alamat_outlet TEXT NOT NULL
);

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
  nama_menu TEXT NOT NULL,
  harga_jual INTEGER NOT NULL,
  kategori_rasa TEXT NOT NULL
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
  total_bayar INTEGER NOT NULL,
  status_qris TEXT NOT NULL DEFAULT 'Lunas (Simulasi QRIS)',
  status_bom TEXT NOT NULL DEFAULT 'Menunggu Update Admin Cabang',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS detail_pesanan (
  id_detail SERIAL PRIMARY KEY,
  no_pesanan TEXT NOT NULL REFERENCES pesanan(no_pesanan) ON DELETE CASCADE,
  id_produk INTEGER NOT NULL REFERENCES produk_dimsum(id_produk),
  qty_porsi INTEGER NOT NULL CHECK (qty_porsi > 0),
  subtotal INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS stok_bahan_cabang (
  id_stok SERIAL PRIMARY KEY,
  id_cabang TEXT NOT NULL REFERENCES cabang(id_cabang),
  nama_bahan TEXT NOT NULL,
  satuan TEXT NOT NULL,
  qty_stok NUMERIC(10,2) NOT NULL DEFAULT 0,
  safety_stock NUMERIC(10,2) NOT NULL DEFAULT 0,
  mutu_kualitatif TEXT NOT NULL CHECK (mutu_kualitatif IN ('Sangat Segar', 'Layak Pakai', 'Rusak / Reject'))
);

CREATE TABLE IF NOT EXISTS evaluasi_qc_retur (
  id_evaluasi SERIAL PRIMARY KEY,
  id_stok INTEGER NOT NULL REFERENCES stok_bahan_cabang(id_stok),
  no_po_terkait TEXT UNIQUE,
  tgl_audit TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  mutu_kualitatif TEXT NOT NULL CHECK (mutu_kualitatif IN ('Sangat Segar', 'Layak Pakai', 'Rusak / Reject')),
  auto_retur_status TEXT NOT NULL DEFAULT 'Tidak Perlu',
  catatan_retur TEXT
);

-- Tabel state sinkronisasi cepat untuk antarmuka PWA statis
CREATE TABLE IF NOT EXISTS dimsum_app_state (
  id TEXT PRIMARY KEY,
  payload JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE dimsum_app_state ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "public_demo_rw" ON dimsum_app_state;
CREATE POLICY "public_demo_rw" ON dimsum_app_state FOR ALL USING (true) WITH CHECK (true);
