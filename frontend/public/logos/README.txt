Logo provider LLM (opsional)
============================

Taruh file logo platform di folder ini dengan nama sesuai id provider.
Komponen ProviderIcon mencoba memuat secara berurutan: .svg, lalu .png,
lalu .webp. Jika tidak ada satu pun, tampil slot kosong (placeholder)
yang rapi — aplikasi tetap berjalan normal.

Nama file yang didukung:

  ollama.svg      / ollama.png      / ollama.webp
  gemini.svg      / gemini.png      / gemini.webp
  openrouter.svg  / openrouter.png  / openrouter.webp
  groq.svg        / groq.png        / groq.webp
  nvidia.svg      / nvidia.png      / nvidia.webp
  custom.svg      / custom.png      / custom.webp

Catatan:
- SVG disarankan (tajam di semua ukuran, ukuran file kecil).
- Logo ditampilkan persegi (object-fit: contain), sudut membulat 4px.
- Folder ini disalin apa adanya ke dist/ saat `npm run build` (Vite public dir).
- Tidak perlu restart dev server: cukup taruh file, refresh browser.