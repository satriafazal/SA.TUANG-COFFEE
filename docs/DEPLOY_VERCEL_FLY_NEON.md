# Panduan Deploy Produksi SA.TUANG COFFEE (Neon + Fly.io + Vercel)

## 1. Siapkan Database Neon PostgreSQL
1. Buat project & database di Neon (region terdekat: Singapore `ap-southeast-1`).
2. Salin connection string (`DB_URL`, pastikan terdapat `?sslmode=require`). Disarankan memakai **direct connection string** apabila mengalami kendala migrasi, atau `-pooler` untuk trafik aplikasi.

---

## 2. Deploy Backend Laravel ke Fly.io
Jalankan perintah dari root repositori:

```bash
# 1. Buat app Fly.io (sesuaikan nama di fly.toml jika sudah terpakai)
fly apps create satuang-coffee-api

# 2. Buat persistent volume agar foto upload Admin tidak hilang saat redeploy
fly volumes create satuang_storage --region sin --size 1
```

Lalu aktifkan blok `[[mounts]]` di `fly.toml`:
```toml
[[mounts]]
  source = "satuang_storage"
  destination = "/var/www/html/storage/app/public"
```

Setel seluruh *secrets* produksi sebelum `fly deploy`:
```bash
# Generate APP_KEY lokal terlebih dahulu: cd backend && php artisan key:generate --show
fly secrets set \
  APP_KEY="base64:ISI_DARI_KEY_GENERATE" \
  APP_URL="https://satuang-coffee-api.fly.dev" \
  DB_URL="postgresql://USER:PASSWORD@HOST/DBNAME?sslmode=require" \
  CORS_ALLOWED_ORIGINS="https://DOMAIN-VERCEL-ANDA.vercel.app" \
  MIDTRANS_IS_PRODUCTION="false" \
  MIDTRANS_SERVER_KEY="ISI_SERVER_KEY_MIDTRANS" \
  MIDTRANS_CLIENT_KEY="ISI_CLIENT_KEY_MIDTRANS" \
  ADMIN_SEED_EMAIL="admin@satuang.coffee" \
  ADMIN_SEED_PASSWORD="GANTI_PASSWORD_KUAT_ADMIN" \
  CASHIER_SEED_EMAIL="kasir@satuang.coffee" \
  CASHIER_SEED_PASSWORD="GANTI_PASSWORD_KUAT_KASIR"
```

Deploy dan isi data katalog + akun staf awal ke Neon:
```bash
fly deploy
fly ssh console -C "php artisan db:seed --force"
```

Verifikasi health check backend:
- `https://satuang-coffee-api.fly.dev/up` → HTTP `200 OK`
- `https://satuang-coffee-api.fly.dev/api/v1/menu` → JSON daftar kategori & 58 menu

---

## 3. Deploy Frontend React/Vite ke Vercel
1. Hubungkan repositori GitHub (`main`) di Vercel.
2. Pada pengaturan project Vercel:
   - **Root Directory:** `frontend`
   - **Framework Preset:** `Vite` (konfigurasi rewrite & header otomatis dibaca dari `frontend/vercel.json`)
3. Tambahkan **Environment Variables** di Vercel:
   - `VITE_API_BASE_URL` = `https://satuang-coffee-api.fly.dev/api/v1`
   - `VITE_ASSET_BASE_URL` = `https://satuang-coffee-api.fly.dev`
   - `VITE_MIDTRANS_SNAP_URL` = `https://app.sandbox.midtrans.com/snap/snap.js` *(ganti ke `https://app.midtrans.com/snap/snap.js` saat mode live production)*
   - `VITE_MIDTRANS_CLIENT_KEY` = `ISI_CLIENT_KEY_MIDTRANS`
4. Trigger deploy (atau redeploy setelah env tersimpan).

---

## 4. Konfigurasi Webhook Midtrans (MAP Dashboard)
Masuk ke Midtrans Dashboard → **Settings → Payment → Notification URL**:
- Isi **Payment Notification URL** dengan:
  `https://satuang-coffee-api.fly.dev/api/v1/payments/midtrans-webhook`
- Jika beralih dari Sandbox ke Production, pastikan di Fly.io menyetel `MIDTRANS_IS_PRODUCTION="true"` serta memperbarui key production di Fly.io dan Vercel.
