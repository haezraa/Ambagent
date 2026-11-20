# Catatan Singkat — dummy-project

**Lokasi:** `C:\Project\Ambagent\backend\dummy-project`  
**Tanggal:** 20 Nov 2026

## Struktur Folder

```
dummy-project/
├── logs/
│   └── error.log
└── src/
    ├── app.js
    ├── utils.js
    ├── config/
    │   └── settings.js
    └── src/          (kosong)
```

## Ringkasan Isi

| File | Deskripsi |
|------|-----------|
| `src/app.js` | Entry point Express server. Endpoint: `GET /health`, `POST /api/process`, `GET /api/users/:id`. |
| `src/utils.js` | Utilitas: `processData`, `formatResponse`, `sanitizeString`, `paginate`, `deepClone`. |
| `src/config/settings.js` | Konfigurasi aplikasi (versi, port, CORS, logging, dsb). |
| `logs/error.log` | Log error runtime dari server. |

## Masalah yang Diketahui (Known Bugs)

1. **Cannot find module `./config/database`** — `app.js` mengimpor modul yang tidak ada, server crash saat startup.
2. **TypeError pada `processData`** — `.map()` dipanggil pada `req.body.items` yang bisa `undefined`, menghasilkan HTTP 500 pada `POST /api/process` dengan body kosong.
3. **`err.statusCodes` (plural) tidak valid** — error handler selalu fallback ke HTTP 500 meskipun seharusnya 400/404.
4. **`db` tidak terdefinisi** — `GET /api/users/:id` gagal karena `db` belum diinisialisasi.

## Saran Perbaikan

- Buat file `src/config/database.js` atau hapus impornya dari `app.js`.
- Tambahkan null-check di awal `processData()` (mis. `if (!Array.isArray(data)) return []`).
- Ganti `err.statusCodes` menjadi `err.statusCode`.
- Inisialisasi koneksi database sebelum digunakan di route handler.

---

*Catatan ini dibuat secara otomatis setelah pemindaian isi folder.*