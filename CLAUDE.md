# GPA Work Order: panduan untuk Claude

Aplikasi Work Order (WO) untuk departemen agri (Upkeep & Manuring, Land Development, Planting, dll.) di PT Global Papua Abadi dan Murni Nusantara Mandiri. Isinya situs statis di GitHub Pages (siahaans.github.io) dengan Firebase Auth dan Firestore (project `gpa---work-order`).

## Cara bekerja dengan pemilik
- Jawab dalam **Bahasa Indonesia**, singkat dan langsung ke hasil.
- **Fitur besar dibahas dulu** (tawarkan pilihan, tunggu persetujuan) sebelum dibangun. Perbaikan kecil atau permintaan yang sudah jelas langsung dikerjakan.
- Jangan commit ke `main`. Buat branch `claude/<topik>` dari `origin/main`, satu PR per permintaan. Pemilik yang me-merge.
- Sertakan trailer atribusi commit/PR yang diminta sesi.
- Kalau hasilnya berupa tampilan, sertakan screenshot di laporan.

## Batasan teknis
- **Tanpa install dan tanpa build.** Hanya HTML dan modul ES biasa. Jangan menambah `package.json`, bundler, framework, atau library/CDN baru tanpa persetujuan.
- **Hemat Firestore.** Aplikasi memakai paket gratis: 50.000 read dan 20.000 write per hari.
  - Jangan pakai `onSnapshot`.
  - Daftar WO sudah di-cache di IndexedDB (`gpaWO`) dan disinkronkan per perubahan (`syncList`, dibatasi `SYNC_AGE`). Pakai `listDocs`, jangan query baru.
  - Setiap read atau write baru harus dijelaskan biayanya di PR.
- Kode ringkas dan tidak berulang. Pakai helper yang sudah ada: `util.js`, `csv.js`, `repofile.js`, `github.js`.

## Versi cache (wajib setiap ada perubahan file)
Browser menyimpan file lama di cache, jadi setiap file yang berubah harus dinaikkan angka versinya:
- `work-order.html` memuat `wo.js?v=N` dan `wo.css?v=N`.
- Modul yang dimuat belakangan lewat `mod()` memakai versi dari objek `MV` di `wo.js`: `bkm`, `laporan`, `nomor-wo`, `overhead`, `timesheet`, `sandbox`, `compile`, `impor-wo`, `export-excel`, `peta`, `timeline`, `costing`, `audit`.
- Impor lain juga berversi, misalnya `firebase.js?v=20`, `util.js?v=22`, `paddock.js?v=24`, `overhead.js?v=1`, dan `nomor-wo.js?v=3` di `setting-nomor-wo.html`. Cari semua tempat pemakaiannya dengan `grep -rn "nama.js?v="`.
- Sebagian halaman mengimpor `util.js` tanpa versi. Jangan mengandalkan export baru di file seperti itu; lebih aman membuat modul baru.

## Struktur
- `index.html`: Beranda, login, dan menu.
- `work-order.html` + `wo.js`/`wo.css`: Daftar WO, form WO, Laporan (`#laporan`), dan Sandbox (`#sandbox`, khusus admin).
- `multi-summary.html` + `msum.js`: See Multiple Summary (dari tombol Compile WO): rencana beberapa WO dalam timeline ke samping. Data dikirim Daftar WO lewat `sessionStorage` (`msumData`), 0 read. `msum.js` mengimpor `compile.js?v=N`: naikkan bersama `MV.compile`.
- `approval.html`: approval WO yang sudah di-close.
- `log.html`: Riwayat perubahan (`auditLogs`).
- Halaman master, yang menyimpan ke GitHub lewat token di browser:
  - `master-paddock.html` (`paddock.csv`, `paddock-master.csv`)
  - `master-operation.html` (`operation.csv`)
  - `master-unit.html` (`unit.csv`)
  - `setting-nomor-wo.html` (`nomor-wo.json`)
  - `setting-overhead.html` (`overhead.json`)
- Modul penting:
  - `laporan.js`: Rencana vs Realisasi dan Alokasi Overhead.
  - `bkm.js`: Cek BKM, Olah, dan Incursion.
  - `timesheet.js`: Cek Timesheet.
  - `nomor-wo.js`: nomor WO otomatis.
  - `impor-wo.js` + `template-wo.xlsx`: Impor Excel (tombol di form, mode rencana) untuk mengisi baris Operation, unit, dan material dari template.
  - `export-excel.js`, `compile.js`, `costing.js`, `timeline.js` (juga dipakai Export Excel), `peta.js`, `audit.js`.
  - `summary.js` sudah tidak dipakai (tab Summary dihapus; Summary Rencana/Realisasi ada di dalam form WO).

## Data
- **Firestore:**
  - `workOrders`
  - `users/{uid}`, dengan `role` seperti `admin` atau `mandor`
  - `trash`
  - `auditLogs`
  - `config/costing`
- **Dokumen WO:** `v:3`.
  - Header ada di array `s`: `s[0]` No WO, `s[1]` PT, `s[2]` Department, `s[3]` Front, `s[4]` Mandor, `s[5]` Forecast Start, `s[6]` Forecast End.
  - `rows` berisi baris operasi, masing-masing dengan `units` (rencana/realisasi unit) dan `mats` (material).
- **File data di repo** (`*.csv`, `nomor-wo.json`, `overhead.json`) diubah admin lewat halaman web kapan saja. Jangan diubah kecuali diminta. Sebelum mengubah, ambil versi terbaru dan cek `git log` file itu.
- **Lokasi Overhead** (`overhead.json`) dianggap paddock yang sah. Di Laporan, HK dan HM-nya dibagi ke paddock sebanding luas realisasi Upkeep di hari yang sama.
- **Sandbox hanya membaca file Excel** dan tidak menulis ke Firestore. Pengecualiannya tombol **Kirim** di Incursion, yang menyimpan ke WO lewat form (divalidasi dan tercatat di Riwayat).

## UI dan CSS
- Semua teks antarmuka memakai Bahasa Indonesia.
- CSS global berlaku di banyak tempat: `table{table-layout:fixed}` dan kelas generik seperti `.ft`, `td.n`, `.t`. Untuk komponen baru, pakai kelas berprefix (mis. `bk-`, `rp-`, `bi-`) supaya tidak bertabrakan.
- Fitur **Cetak / PDF** dipakai. Cek juga tampilan `@media print`.

## Otomasi Claude Code (`.claude/`)
- **Hook cek versi** (`hooks/cek-versi.sh`, dijalankan saat Stop): kalau ada file JS/CSS yang berubah dibanding `origin/main` tapi angka `?v=` atau `MV`-nya belum naik, Claude ditahan satu kali dengan daftar yang harus dinaikkan.
- **Hook pelindung data** (`hooks/lindungi-data.sh`, dijalankan saat PreToolUse Edit/Write): sebelum `*.csv`, `nomor-wo.json`, atau `overhead.json` di root repo diedit, pemilik diminta konfirmasi dulu.
- **Subagent `pemeriksa-firestore`** (`agents/pemeriksa-firestore.md`): panggil subagent ini sebelum membuka PR yang menambah atau mengubah baca/tulis Firestore. Hasil hitungannya dimasukkan ke deskripsi PR.

## Uji
- Jalankan `node --check` untuk setiap file JS yang diubah.
- Belum ada folder uji di repo. Cara yang selama ini dipakai:
  - Playwright dengan server lokal kecil yang mengganti `firebase.js` dengan stub: pengguna admin, dan `workOrders` diisi dari `localStorage`.
  - Buka `work-order.html`, lalu cek DOM dan screenshot.
- Untuk perubahan tampilan, lihat screenshot-nya sendiri sebelum melapor.
