import React, { useState, useEffect } from 'react';
import { Sparkles, History, X, Search, CheckCircle2, Zap, Bug, FileText, ArrowRight, ShieldCheck, Compass, ListChecks } from 'lucide-react';
import { useEscapeKey } from '../hooks/useEscapeKey';

export interface UpdateLogItem {
  id: string;
  version: string;
  dateEn: string;
  dateId: string;
  titleEn: string;
  titleId: string;
  category: 'Feature' | 'Enhancement' | 'Fix' | 'Reporting';
  isLatest?: boolean;
  locationEn: string;
  locationId: string;
  highlightsEn: string[];
  highlightsId: string[];
  minorFixesEn?: string[];
  minorFixesId?: string[];
  descriptionEn: string;
  descriptionId: string;
}

const UPDATE_LOGS: UpdateLogItem[] = [
  {
    id: 'v2.7.3',
    version: 'v2.7.3',
    dateEn: 'September 02, 2026',
    dateId: '02 September 2026',
    titleEn: 'Model-Level Tag Inheritance (Bordir, Payet, 50%) for Kanban Cards & Filters',
    titleId: 'Pewarisan Tag Tingkat Model (Bordir, Payet, 50%) untuk Kartu Kanban & Filter',
    category: 'Feature',
    isLatest: true,
    locationEn: 'Model Catalogue, Lead Time Settings, Kanban Cards, Tag Filters & Order Modal',
    locationId: 'Katalog Model, Pengaturan Lead Time, Kartu Kanban, Filter Tag & Modal Pesanan',
    highlightsEn: [
      'Model-Level Tag Configuration: Assign Bordir, Payet, and 50% tags directly to models in the Model Catalogue and Lead Time Exception settings',
      'Automatic Kanban Card Tag Inheritance: When a model has tags configured, all corresponding Kanban cards automatically display those tag badges in real-time',
      'Unified Tag Filter Matching: The Kanban tag filter bar (All, Bordir, Payet, 50%) seamlessly includes orders that inherit tags from their model',
      'Order Form Heritage Indicator: Order creation/editing forms clearly highlight inherited model tags alongside custom order-specific tag overrides',
      'Catalogue & Exception Sync: Changes made to tags in the Model Catalogue automatically synchronize to lead time exception settings and board cards'
    ],
    highlightsId: [
      'Konfigurasi Tag pada Model: Menetapkan tag Bordir, Payet, dan 50% langsung pada model di Katalog Model dan Pengaturan Pengecualian Lead Time',
      'Pewarisan Tag Otomatis ke Kartu Kanban: Setiap kartu PO di Kanban otomatis menampilkan badge tag yang telah dikonfigurasi pada modelnya secara real-time',
      'Pencocokan Filter Tag Terpadu: Filter tag di Kanban (Semua, Bordir, Payet, 50%) otomatis menyertakan pesanan yang mewarisi tag dari model',
      'Indikator Tag Model di Form: Modal pembuatan dan pengeditan pesanan menampilkan tag warisan model secara jelas di samping pilihan tag spesifik pesanan',
      'Sinkronisasi Katalog & Lead Time: Perubahan tag di Katalog Model otomatis tersinkronisasi ke pengaturan pengecualian lead time dan kartu papan'
    ],
    minorFixesEn: [
      'Enhanced tag resolution helper with case-insensitive and space-normalized model style code matching',
      'Ensured seamless deduplication of tags when both model and order define overlapping attributes'
    ],
    minorFixesId: [
      'Peningkatan helper resolusi tag dengan pencocokan kode model yang tahan terhadap variasi spasi dan huruf besar/kecil',
      'Memastikan deduplikasi tag yang rapi ketika model dan pesanan memiliki tag yang sama'
    ],
    descriptionEn: 'Configuring tags (Bordir, Payet, 50%) on a model now automatically applies those tags across all matching Kanban cards, filters, and forms.',
    descriptionId: 'Menetapkan tag (Bordir, Payet, 50%) pada model kini otomatis menerapkannya ke semua kartu Kanban, filter, dan formulir terkait.'
  },
  {
    id: 'v2.7.2',
    version: 'v2.7.2',
    dateEn: 'September 02, 2026',
    dateId: '02 September 2026',
    titleEn: 'New Production Tag System (Bordir, Payet, 50%) & Kanban Priority Replacement',
    titleId: 'Sistem Tag Produksi Baru (Bordir, Payet, 50%) & Penggantian Prioritas di Kanban',
    category: 'Feature',
    isLatest: false,
    locationEn: 'Main Kanban Board, Order Cards, Order Form Modal & Bulk Actions',
    locationId: 'Papan Kanban Utama, Kartu Pesanan, Modal Form Pesanan & Aksi Massal',
    highlightsEn: [
      'Dedicated Production Tag System: Replaced standard priority badges on Kanban cards with specialized production tags: Bordir (Violet), Payet (Amber), and 50% (Teal)',
      'Multi-Tag Toggle in Order Modal: Upgraded order creation and editing dialog with responsive, multi-select tag badges for granular production attribute assignment',
      'Instant Kanban Tag Filtering: Added quick-filter pill bar for All, Bordir, Payet, and 50% tags to instantly isolate specific order types across all columns',
      'Bulk Tag Operations: Introduced mass tag assignment and toggles (Add, Toggle, or Clear Tags) in the bulk selection toolbar',
      'Smart Excel Importer Integration: Enhanced Excel column parsing to automatically recognize and assign tags from uploaded files'
    ],
    highlightsId: [
      'Sistem Tag Khusus Produksi: Menggantikan badge prioritas lama dengan tag proses kerja spesifik: Bordir (Ungu), Payet (Kuning Emas), dan 50% (Teal)',
      'Pemilihan Multi-Tag di Form Pesanan: Memperbarui modal tambah dan edit pesanan dengan tombol tag multi-pilihan untuk menetapkan atribut produksi secara fleksibel',
      'Filter Tag Cepat di Kanban: Menambahkan bilah filter tag (Semua, Bordir, Payet, 50%) untuk memfilter kartu pesanan secara instan di papan kerja',
      'Aksi Massal Tag: Menambahkan dropdown tindakan tag (Tambah, Toggle, atau Hapus Tag) pada toolbar seleksi pesanan',
      'Integrasi Cerdas Impor Excel: Mengoptimalkan deteksi kolom Excel agar otomatis membaca dan memetakan tag pesanan'
    ],
    minorFixesEn: [
      'Updated calendar milestone cards to display active production tags',
      'Preserved backward compatibility for optional priority metadata across data pipelines'
    ],
    minorFixesId: [
      'Pembaruan kartu jadwal kalender agar menampilkan tag pesanan aktif',
      'Mempertahankan kompatibilitas data prioritas lama secara aman di sistem'
    ],
    descriptionEn: 'Replaced the priority badge on the Kanban board with a custom tag system featuring Bordir, Payet, and 50%, with multi-select support in order forms, instant tag filter pills, and bulk tag management.',
    descriptionId: 'Mengganti badge prioritas di papan Kanban dengan sistem tag khusus (Bordir, Payet, 50%) lengkap dengan form multi-pilihan, filter tag instan, dan aksi massal.'
  },
  {
    id: 'v2.7.1',
    version: 'v2.7.1',
    dateEn: 'September 02, 2026',
    dateId: '02 September 2026',
    titleEn: 'Kanban Performance Acceleration, UI Polish & Architecture Streamlining',
    titleId: 'Akselerasi Performa Kanban, Penyempurnaan UI & Optimalisasi Arsitektur',
    category: 'Enhancement',
    isLatest: false,
    locationEn: 'Main Kanban Board, Planned vs Actual Report & Header Utilities',
    locationId: 'Papan Kanban Utama, Laporan Rencana vs Aktual & Utilitas Header',
    highlightsEn: [
      'High-Scale Kanban Virtualization & Memoization: Implemented CSS content-visibility layout skipping and React.memo granular caching on OrderCard components to deliver silky-smooth 60 FPS scrolling and instantaneous drag-and-drop even with hundreds of historical orders',
      'Precomputed Column Pipeline: Grouped and sorted order lists in single-pass memoized collections to eliminate duplicate sort passes during board rendering',
      'Informational Summary Cards: Converted top metric cards in the Planned vs Actual Report into clean, non-clickable informative displays with standard cursor states to eliminate accidental clicks',
      'Feature Deprecation & Workspace Cleanup: Removed low-usage raw URL share generator and QR scanner features to minimize bundle footprint and declutter header utilities',
      'Production Sync & Auth Continuity: Confirmed seamless live collaboration for all team members via real-time Firebase Authentication and Firestore database synchronization'
    ],
    highlightsId: [
      'Virtualisasi & Memoization Kartu Kanban: Penambahan akselerasi peramban native (content-visibility) dan memoization pada komponen OrderCard guna menjamin kehalusan scrolling 60 FPS dan drag-and-drop instan bahkan dengan ratusan pesanan kerja',
      'Optimasi Pipeline Kolom: Pengelompokan dan pengurutan pesanan dalam satu siklus memori untuk meniadakan beban komputasi berulang saat render papan Kanban',
      'Penyempurnaan Kartu Ringkasan Metrik: Mengubah kartu ringkasan di Laporan Rencana vs Aktual menjadi tampilan informatif statis tanpa kursor pointer untuk mencegah klik yang tidak perlu',
      'Pembersihan Fitur & Optimalisasi Workspace: Penonaktifan generator tautan URL share dan pemindai QR yang jarang digunakan demi mempercepat beban aplikasi dan merapikan tampilan header',
      'Keandalan Sinkronisasi Tim: Memastikan seluruh rekan kerja tetap dapat mengakses, login, dan berkolaborasi secara real-time via Firebase Auth & Firestore'
    ],
    minorFixesEn: [
      'Streamlined active board state lifecycle by removing unused URL parameter decompression overhead',
      'Updated touch targets and active state styling across month filter navigation'
    ],
    minorFixesId: [
      'Penyederhanaan siklus hidup state papan aktif tanpa beban dekompresi parameter URL yang usang',
      'Peningkatan area klik dan konsistensi status aktif pada navigasi filter bulan'
    ],
    descriptionEn: 'Introduces browser-native virtualization and memoization for instant Kanban rendering across all months, refines summary cards to non-clickable informational status, cleans up deprecated URL sharing tools, and confirms reliable cloud sync.',
    descriptionId: 'Menghadirkan virtualisasi dan memoization native untuk render papan Kanban super cepat di semua bulan, menyempurnakan kartu ringkasan menjadi informatif murni, serta membersihkan utilitas lama demi performa optimal.'
  },
  {
    id: 'v2.7.0',
    version: 'v2.7.0',
    dateEn: 'September 02, 2026',
    dateId: '02 September 2026',
    titleEn: 'Stage Color-Coded PO Pills, Responsive Month Bar & Workspace Streamlining',
    titleId: 'Pewarnaan Tahap PO, Navigasi Bulan Responsif & Penyederhanaan Workspace',
    category: 'Enhancement',
    isLatest: false,
    locationEn: 'Planned vs Actual Report, Main Kanban Month Selector & Workspace Architecture',
    locationId: 'Laporan Rencana vs Aktual, Bilah Filter Bulan Kanban & Arsitektur Workspace',
    highlightsEn: [
      'Stage Color-Coded PO Pills: Added dynamic stage styling (Blue for Cutting, Amber for Sewing, Green for Finish Good, Rose for Can\'t Deliver) with live indicator dots and hover stage tooltips to Order ID badges in the Planned vs Actual Report',
      'Inline Stage Legend: Added a quick visual stage reference bar to the table header in the Planned vs Actual Report',
      'Responsive Month Filter Bar: Streamlined month pill navigation by grouping past/inactive months (>2 months prior) into a collapsible dropdown pill to the right of "All Months"',
      'Flexible Date Label Formatting: Added support for configurable month naming formats (MMM YYYY, MMM YY, MM YY, and Full Name) to maintain high density on all screen sizes',
      'High-Scale Kanban Virtualization & Memoization: Added CSS content-visibility auto-skipping and React.memo caching to OrderCard components to ensure silky-smooth 60 FPS scrolling and instantaneous drag-and-drop even with 500+ orders',
      'Precomputed Column Pipeline: Grouped and sorted order lists in single-pass memoized collections to eliminate duplicate sort passes during board rendering',
      'Feature Deprecation & Workspace Cleanup: Removed low-usage URL share generator and QR scanner features to minimize bundle footprint and declutter header utilities',
      'Build & Packaging Optimization: Configured explicit artifact output directories in Vite build to guarantee reliable production deployments and exports'
    ],
    highlightsId: [
      'Pewarnaan Tahap pada Label PO: Penambahan warna visual dinamis (Biru untuk Cutting, Amber untuk Sewing, Hijau untuk Finish Good, Merah/Rose untuk Can\'t Deliver) dengan titik indikator dan tooltip tahap di Laporan Rencana vs Aktual',
      'Legenda Tahap Inline: Penambahan bilah legenda warna tahap produksi pada header tabel untuk referensi cepat',
      'Bilah Filter Bulan Responsif: Pengelompokan bulan-bulan terdahulu (>2 bulan sebelumnya) ke dalam menu dropdown ringkas di sebelah kanan tombol "All Months" agar bilah tidak penuh',
      'Format Label Bulan Fleksibel: Dukungan format penamaan bulan (MMM YYYY, MMM YY, MM YY, dan Nama Lengkap) demi kerapian tampilan di berbagai ukuran layar',
      'Virtualisasi & Memoization Kartu Kanban: Penambahan akselerasi peramban native (content-visibility) dan memoization pada komponen OrderCard guna menjamin kehalusan drag-and-drop 60 FPS bahkan dengan ratusan PO',
      'Optimasi Pipeline Kolom: Pengelompokan dan pengurutan pesanan dalam satu siklus memori untuk meniadakan beban komputasi berulang saat render papan Kanban',
      'Pembersihan Fitur & Optimalisasi Workspace: Penonaktifan generator tautan URL share dan pemindai QR yang jarang digunakan demi mempercepat beban aplikasi dan merapikan tampilan header',
      'Optimasi Konfigurasi Build: Penyesuaian output bundling Vite guna memastikan keandalan rilis deployment dan ekspor aplikasi'
    ],
    minorFixesEn: [
      'Improved touch targets and spacing across month selector pills',
      'Synchronized color palettes across Kanban cards, Calendar reports, and Table views'
    ],
    minorFixesId: [
      'Peningkatan area klik dan jarak antar tombol filter bulan',
      'Sinkronisasi konsistensi palet warna di seluruh kartu Kanban, Kalender, dan Tabel'
    ],
    descriptionEn: 'Adds color-coded stage indicators to Order ID pills in the Planned vs Actual report, introduces a responsive collapsible past-month selector with flexible date formats, cleans up unused URL share and QR scanner utilities, and optimizes build packaging.',
    descriptionId: 'Menghadirkan indikator warna tahap produksi pada nomor PO, bilah filter bulan responsif dengan dropdown bulan terdahulu, pembersihan utilitas share URL dan QR scanner yang jarang digunakan, serta optimasi keandalan build deployment.'
  },
  {
    id: 'v2.6.0',
    version: 'v2.6.0',
    dateEn: 'August 03, 2026',
    dateId: '03 Agustus 2026',
    titleEn: 'Annual Schedule Accuracy & On-Time Performance Report Module',
    titleId: 'Modul Laporan Akurasi Jadwal & Ketepatan Waktu Produksi Tahunan',
    category: 'Reporting',
    isLatest: false,
    locationEn: 'Header Bar > Export / Print Reports Dropdown > "PDF & JPG Annual Production Report"',
    locationId: 'Bar Header > Menu Ekspor / Cetak Laporan > "Laporan Produksi Tahunan PDF & JPG"',
    highlightsEn: [
      'Comprehensive Annual Schedule Accuracy Report with dynamic year selection (2025, 2026, 2027)',
      '12-month schedule accuracy breakdown table & visual bar graph tracking Cutting, Sewing, and FG Delivery On-Time rates',
      'Annual factory KPI cards: Total Orders, Overall Schedule Accuracy %, Cutting On-Time %, Sewing On-Time %, and Avg Lead Time',
      'Line 1 vs Line 2 production line schedule compliance comparison and Top 5 garment styles schedule performance',
      'Multi-format executive exports: Excel workbook with schedule audit sheets, high-definition JPG image, and PDF print download',
      'Bilingual support (Bahasa Indonesia & English) and customizable visual themes (Executive Navy, Emerald Factory, Classic Slate)'
    ],
    highlightsId: [
      'Laporan Akurasi Jadwal Tahunan yang komprehensif dengan pilihan tahun dinamis (2025, 2026, 2027)',
      'Tabel rincian akurasi jadwal 12 bulan (Jan - Des) & grafik batang visual persentase ketepatan waktu Cutting, Sewing, dan FG Delivery',
      'Kartu KPI pabrik tahunan: Total PO, % Akurasi Jadwal Overall, % On-Time Cutting, % On-Time Sewing, dan Rata-rata Lead Time',
      'Komparasi kepatuhan jadwal jalur produksi (Line 1 vs Line 2) dan performa ketepatan waktu 5 model/style garmen utama',
      'Ekspor eksekutif multi-format: File Excel dengan lembar kerja audit jadwal, gambar JPG resolusi tinggi, dan dokumen cetak PDF',
      'Dukungan dua bahasa (Bahasa Indonesia & Bahasa Inggris) serta pilihan tema visual kustom (Executive Navy, Emerald Factory, Classic Slate)'
    ],
    minorFixesEn: [
      'Added Month Filter to Stylized Calendar Report side panel for instant single-month filtering',
      'Refined Indonesian translations in Update Log removing technical modal jargon for cleaner operational reading'
    ],
    minorFixesId: [
      'Penambahan Filter Bulan pada panel samping Laporan Kalender untuk penyaringan cepat per bulan',
      'Penyempurnaan bahasa Indonesia pada Catatan Pembaruan tanpa istilah teknis modal untuk kenyamanan membaca'
    ],
    descriptionEn: 'Introduces an executive Annual Schedule Accuracy Report module enabling year-over-year schedule auditing, 12-month milestone compliance trends, line accuracy comparisons, and executive exports.',
    descriptionId: 'Menghadirkan modul Laporan Akurasi Jadwal Tahunan untuk audit kepatuhan jadwal, tren milestone 12 bulan, komparasi ketepatan waktu line, serta fitur ekspor laporan eksekutif.'
  },
  {
    id: 'v2.5.0',
    version: 'v2.5.0',
    dateEn: 'July 29, 2026',
    dateId: '29 Juli 2026',
    titleEn: 'Simplified Status Wording & Centered Full-Canvas Report Capture',
    titleId: 'Penyederhanaan Label Status & Ekspor Laporan Lengkap (Full-Canvas)',
    category: 'Reporting',
    isLatest: false,
    locationEn: 'Daily Today Report Modal & Export Download Features (JPG / PNG / PDF)',
    locationId: 'Tampilan Laporan Harian (Daily Today Report) & Fitur Unduh Ekspor (JPG / PNG / PDF)',
    highlightsEn: [
      'Added Section 2: "Today\'s Actual Activity Table" displaying all POs in Cutting, Sewing, and Finish Good stages along with their plan and actual dates',
      'Renumbered Section 3: "Status PO Saat Ini (Real-Time Status per Process & Line)"',
      'Removed Manager Remarks / Catatan Operasional PPIC section as requested',
      'Simplified status badge labels: "DONE TODAY" changed to "ON TIME" and "DONE EARLY" changed to "EARLY"',
      'Full-canvas export layout fix: resolved JPEG, PNG, and PDF edge clipping for Daily Today Reports by dynamically sizing export canvases'
    ],
    highlightsId: [
      'Penambahan Seksi 2: "Tabel Realisasi Aktivitas Aktual Hari Ini" memuat semua PO yang masuk Cutting, Sewing, dan FG beserta tanggal rencana & realisasinya',
      'Pengubahan nomor seksi menjadi "3. Status PO Saat Ini (Real-Time Status per Process & Line)"',
      'Penghapusan kolom Catatan Operasional & Evaluasi PPIC (Remarks)',
      'Penyederhanaan penamaan label status: "DONE TODAY" diubah menjadi "ON TIME" dan "DONE EARLY" diubah menjadi "EARLY"',
      'Perbaikan hasil ekspor laporan full-canvas: mengatasi masalah elemen terpotong pada unduhan JPG, PNG, dan PDF dengan kalkulasi dimensi gambar yang dinamis'
    ],
    minorFixesEn: [
      'Updated html-to-image style overrides during export generation to enforce crisp full-element rendering',
      'Optimized container alignment and flex properties across desktop and tablet screen sizes'
    ],
    minorFixesId: [
      'Penyempurnaan atribut gaya tampilan saat proses pembuatan ekspor untuk hasil gambar yang tajam tanpa terpotong',
      'Optimasi perataan tata letak dan elemen kontainer pada berbagai ukuran layar desktop dan tablet'
    ],
    descriptionEn: 'Updates status badges to "On Time" and "Early" while enhancing Daily Today Report layout centering and full-canvas export downloading without clipping.',
    descriptionId: 'Memperbarui label status menjadi "On Time" dan "Early" serta menyempurnakan tampilan Laporan Harian di tengah layar dan ekspor gambar/PDF utuh tanpa terpotong.'
  },
  {
    id: 'v2.4.0',
    version: 'v2.4.0',
    dateEn: 'July 24, 2026',
    dateId: '24 Juli 2026',
    titleEn: 'Interactive Order Details & Stage-Based Color Indicators',
    titleId: 'Detail PO Interaktif & Indikator Warna Berbasis Tahapan',
    category: 'Feature',
    isLatest: false,
    locationEn: 'Dashboard Summary ("Active Cards by Stage") & Lead Time & Stay Reports Tab',
    locationId: 'Ringkasan Dashboard (Kartu "Kartu Aktif per Tahap") & Tab Laporan Lead Time & Stay',
    highlightsEn: [
      'Clickable "Active Cards by Stage" summary cards & status sub-badges (Unplanned, Early, On-Time, Late) to inspect filtered PO lists instantly in a pop-up modal',
      'Interactive PO Details pop-up directly accessible by clicking any PO number or longest stage card in Lead Time & Stay reports',
      'Stage-specific background colors for Unplanned PO tags (Cutting = Blue, Sewing = Orange, Finish Good = Green) while preserving the UNPLAN badge',
      'Strict Finished Goods (FG) target plan date filtering for Planned vs Actual Quantity Reports',
      'Automatic August 2026 schedule alignment for Corduroy Jacket orders (PO-210)'
    ],
    highlightsId: [
      'Kartu ringkasan "Kartu Aktif per Tahap" & label status (Unplanned, Early, On-Time, Late) kini bisa diklik untuk membuka ringkasan daftar PO terfilter secara langsung',
      'Tampilan Detail PO Interaktif yang dapat diakses langsung dengan mengklik nomor PO atau kartu tahapan terlama di Laporan Lead Time & Stay',
      'Indikator warna berbasis tahapan untuk PO Unplanned (Cutting = Biru, Sewing = Oranye, Finish Good = Hijau) dengan tetap mempertahankan label UNPLAN',
      'Filter tanggal target rencana Finished Goods (FG) yang presisi untuk Laporan Planned vs Actual Quantity',
      'Penyesuaian jadwal otomatis Agustus 2026 untuk pesanan Corduroy Jacket (PO-210)'
    ],
    minorFixesEn: [
      'Fixed Unplanned PO badge contrast when rendered on dark table rows',
      'Simplified update log text and report titles by removing technical jargon',
      'Optimized PO click handler responsiveness across stage cards and lead time tables',
      'Fixed date filter calculation edge-case for orders ending on month-end boundaries'
    ],
    minorFixesId: [
      'Perbaikan kontras warna label PO Unplanned saat ditampilkan pada baris tabel gelap',
      'Penyempurnaan teks catatan pembaruan dan laporan agar lebih jelas tanpa istilah teknis berlebihan',
      'Optimasi kecepatan respon klik nomor PO pada kartu ringkasan tahapan dan tabel lead time',
      'Perbaikan kalkulasi filter tanggal untuk pesanan dengan batas akhir bulan'
    ],
    descriptionEn: 'Provides instant order inspection from Dashboard Summary stage cards and Lead Time tables, maintaining intuitive visual stage colors for unplanned orders.',
    descriptionId: 'Memudahkan pemeriksaan detail PO secara langsung dari kartu tahapan Ringkasan Dashboard & tabel Lead Time, serta menjaga konsistensi warna visual tiap tahapan pada pesanan Unplanned.'
  },
  {
    id: 'v2.3.0',
    version: 'v2.3.0',
    dateEn: 'July 20, 2026',
    dateId: '20 Juli 2026',
    titleEn: 'Production Duration & Workstation Stay Analytics',
    titleId: 'Analisis Durasi Produksi & Waktu Inap Workstation',
    category: 'Reporting',
    locationEn: 'Main Navigation Bar > "Lead Time & Stay Reports" Tab',
    locationId: 'Bar Navigasi Utama > Tab "Laporan Lead Time & Inap Workstation"',
    highlightsEn: [
      'Dedicated "Lead Time & Stay Reports" tab with full cycle duration metrics',
      'Bottleneck detection highlighting longest Cutting and Sewing workstation stay times',
      'Interactive stage stay search & sort by order number, line, or duration',
      'Clean Finish Good history reset action with status safety protection'
    ],
    highlightsId: [
      'Tab khusus "Laporan Lead Time & Inap Workstation" dengan metrik durasi siklus produksi lengkap',
      'Deteksi hambatan (bottleneck) yang menyoroti waktu inap terlama di area Cutting dan Sewing',
      'Pencarian & pengurutan durasi per tahapan secara interaktif berdasarkan nomor PO, jalur produksi (line), atau durasi',
      'Aksi pemulihan riwayat Finish Good (FG) dengan proteksi pembalikan status yang aman'
    ],
    minorFixesEn: [
      'Corrected workstation stay duration calculation when order moves back a stage',
      'Fixed table horizontal scrollbar overflow on smaller screen sizes'
    ],
    minorFixesId: [
      'Perbaikan perhitungan durasi inap workstation saat PO berpindah kembali ke tahapan sebelumnya',
      'Perbaikan pergeseran bilah gulir (scrollbar) horizontal tabel pada ukuran layar yang lebih kecil'
    ],
    descriptionEn: 'Provides clear visibility into factory turnaround times, workstation delays, and step-by-step production durations.',
    descriptionId: 'Memberikan kejelasan mendalam terhadap durasi pemrosesan pabrik, potensi hambatan di workstation, serta durasi tiap tahapan produksi.'
  },
  {
    id: 'v2.2.0',
    version: 'v2.2.0',
    dateEn: 'July 15, 2026',
    dateId: '15 Juli 2026',
    titleEn: 'Stylized Production Calendar & Print-Ready Reports',
    titleId: 'Kalender Produksi & Laporan Siap Cetak',
    category: 'Enhancement',
    locationEn: 'Header Bar > "Calendar" Button & "Export / Print Reports" Options',
    locationId: 'Bar Header > Tombol "Kalender" & Opsi "Ekspor / Cetak Laporan"',
    highlightsEn: [
      'High-clarity Production Calendar view with custom line & stage filters',
      'Planned vs Actual Volume Audit report view with customizable visual themes',
      'One-click Export to Excel with complete sheets (Master List, Kanban Lanes, Duration Analytics)',
      'Clean Image / JPG / PDF print output generator for factory floor display'
    ],
    highlightsId: [
      'Tampilan Kalender Produksi berpresisi tinggi dengan filter jalur produksi (line) & tahapan kustom',
      'Laporan audit Volume Rencana vs Realisasi (Planned vs Actual) dengan pilihan tema warna aksen',
      'Ekspor ke Excel satu klik dengan lembar kerja lengkap (Master List, Jalur Kanban, Analisis Durasi)',
      'Pembuat dokumen cetak format Gambar / JPG / PDF untuk papan informasi di area produksi'
    ],
    minorFixesEn: [
      'Fixed PDF printing page breaks when printing long multi-page Kanban reports',
      'Corrected Excel export header alignment for numeric quantity columns'
    ],
    minorFixesId: [
      'Perbaikan pemotongan halaman saat cetak PDF untuk laporan Kanban yang panjang',
      'Penyempurnaan pemformatan tajuk (header) ekspor Excel untuk kolom jumlah kuantitas'
    ],
    descriptionEn: 'Upgrades reporting output to executive-ready presentation standards with customizable visual themes.',
    descriptionId: 'Meningkatkan standar laporan agar siap dipresentasikan kepada manajemen eksekutif dengan pilihan tema visual yang profesional.'
  },
  {
    id: 'v2.1.0',
    version: 'v2.1.0',
    dateEn: 'July 08, 2026',
    dateId: '08 Juli 2026',
    titleEn: 'Quick Barcode Scanner & Automated System Save Points',
    titleId: 'Pemindai Barcode Cepat & Titik Pemulihan Sistem',
    category: 'Feature',
    locationEn: 'Header Bar > "Scan QR/Barcode", "Restore Points", & "Schedule Settings"',
    locationId: 'Bar Header > "Scan QR/Barcode", "Titik Pemulihan", & "Pengaturan Jadwal"',
    highlightsEn: [
      'Integrated QR Code & Barcode camera scanner for fast order lookup & column updates',
      'System Save Points (instant data backup and quick restore capability)',
      'Custom working schedule settings for Sunday rest days and overtime shifts',
      'User access controls and Read-Only Safe View Mode'
    ],
    highlightsId: [
      'Kamera pemindai QR Code & Barcode terintegrasi untuk pencarian PO cepat & pembaruan status',
      'Sistem Titik Pemulihan Data (cadangan data instan dan pemulihan data cepat)',
      'Pengaturan jadwal kerja kustom untuk penanganan hari libur Minggu dan shift lembur',
      'Kontrol akses pengguna dan Mode Aman Hanya-Baca (Read-Only Safe Mode)'
    ],
    minorFixesEn: [
      'Fixed camera permission prompt on mobile web browsers for barcode scanning',
      'Resolved restore point snapshot timestamp display alignment'
    ],
    minorFixesId: [
      'Perbaikan izin akses kamera pada peramban HP saat melakukan pemindaian barcode',
      'Penyesuaian penulisan waktu pada catatan riwayat Titik Pemulihan (Restore Points)'
    ],
    descriptionEn: 'Streamlines floor tracking via mobile scanning while protecting production data with automatic save points.',
    descriptionId: 'Mempermudah pelacakan di area produksi melalui pemindaian seluler sekaligus mengamankan data produksi dengan titik pemulihan otomatis.'
  },
  {
    id: 'v2.0.0',
    version: 'v2.0.0',
    dateEn: 'June 28, 2026',
    dateId: '28 Juni 2026',
    titleEn: 'Production Board System Launch',
    titleId: 'Peluncuran Sistem Papan Produksi (Kanban)',
    category: 'Feature',
    locationEn: 'Main Navigation Bar > "Production Board / Kanban" View',
    locationId: 'Bar Navigasi Utama > Tampilan "Papan Produksi / Kanban"',
    highlightsEn: [
      'Multi-line workflow tracking Cutting, Sewing, and Finish Good stages',
      'Real-time metrics, delay warnings, and overdue delivery indicators',
      'Excel & CSV bulk import tool with automatic data checking',
      'Interactive Order Details editor with target batch quantity and customer tracking'
    ],
    highlightsId: [
      'Alur kerja multi-line dengan tahapan Cutting, Sewing, dan Finish Good (FG)',
      'Metrik pemantauan langsung, peringatan keterlambatan, dan indikator penyerahan yang lewat tenggat (overdue)',
      'Fitur impor massal Excel & CSV dengan pemeriksaan data otomatis',
      'Penyunting Detail PO Interaktif dengan kuantitas target batch dan pelacakan pelanggan'
    ],
    minorFixesEn: [
      'Fixed CSV import handling for files containing empty quantity fields or extra whitespace',
      'Adjusted drag-and-drop card position updates to prevent accidental double movements'
    ],
    minorFixesId: [
      'Perbaikan impor berkas CSV untuk data dengan kolom kuantitas kosong atau spasi ekstra',
      'Penyesuaian gerakan geser-dan-lepas (drag-and-drop) kartu untuk mencegah pergeseran ganda yang tidak disengaja'
    ],
    descriptionEn: 'Foundation release for high-efficiency garment manufacturing control and batch tracking.',
    descriptionId: 'Rilis perdana sistem kontrol manufaktur garmen berefisiensi tinggi dan pelacakan batch pesanan.'
  }
];

interface UpdateLogModalProps {
  isOpen: boolean;
  onClose: () => void;
  language?: 'en' | 'id';
  onLanguageChange?: (lang: 'en' | 'id') => void;
}

export default function UpdateLogModal({
  isOpen,
  onClose,
  language: externalLanguage = 'en',
  onLanguageChange
}: UpdateLogModalProps) {
  const [internalLanguage, setInternalLanguage] = useState<'en' | 'id'>(externalLanguage);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('All');

  useEffect(() => {
    setInternalLanguage(externalLanguage);
  }, [externalLanguage]);

  const lang = internalLanguage;

  const handleSetLang = (newLang: 'en' | 'id') => {
    setInternalLanguage(newLang);
    if (onLanguageChange) {
      onLanguageChange(newLang);
    }
  };

  useEscapeKey(onClose, isOpen);

  if (!isOpen) return null;

  const categories = ['All', 'Feature', 'Enhancement', 'Fix', 'Reporting'];

  const filteredLogs = UPDATE_LOGS.filter(log => {
    const matchesCategory = selectedCategory === 'All' || log.category === selectedCategory;
    const title = lang === 'id' ? log.titleId : log.titleEn;
    const desc = lang === 'id' ? log.descriptionId : log.descriptionEn;
    const location = lang === 'id' ? log.locationId : log.locationEn;
    const highlights = lang === 'id' ? log.highlightsId : log.highlightsEn;
    const minorFixes = lang === 'id' ? (log.minorFixesId || []) : (log.minorFixesEn || []);

    const matchesSearch = 
      title.toLowerCase().includes(searchTerm.toLowerCase()) ||
      desc.toLowerCase().includes(searchTerm.toLowerCase()) ||
      location.toLowerCase().includes(searchTerm.toLowerCase()) ||
      highlights.some(h => h.toLowerCase().includes(searchTerm.toLowerCase())) ||
      minorFixes.some(f => f.toLowerCase().includes(searchTerm.toLowerCase())) ||
      log.version.toLowerCase().includes(searchTerm.toLowerCase());
    return matchesCategory && matchesSearch;
  });

  const getCategoryBadge = (category: string) => {
    switch (category) {
      case 'Feature':
        return (
          <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider bg-indigo-50 text-indigo-700 border border-indigo-150">
            <Sparkles size={10} className="text-indigo-500" />
            <span>{lang === 'id' ? 'Fitur Baru' : 'New Feature'}</span>
          </span>
        );
      case 'Enhancement':
        return (
          <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider bg-emerald-50 text-emerald-700 border border-emerald-150">
            <Zap size={10} className="text-emerald-500" />
            <span>{lang === 'id' ? 'Peningkatan' : 'Enhancement'}</span>
          </span>
        );
      case 'Reporting':
        return (
          <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider bg-purple-50 text-purple-700 border border-purple-150">
            <FileText size={10} className="text-purple-500" />
            <span>{lang === 'id' ? 'Pelaporan' : 'Reporting'}</span>
          </span>
        );
      case 'Fix':
        return (
          <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider bg-amber-50 text-amber-700 border border-amber-150">
            <Bug size={10} className="text-amber-500" />
            <span>{lang === 'id' ? 'Perbaikan' : 'Fix'}</span>
          </span>
        );
      default:
        return null;
    }
  };

  const getCategoryLabel = (cat: string) => {
    if (cat === 'All') return lang === 'id' ? 'Semua Pembaruan' : 'All Updates';
    if (lang === 'id') {
      switch (cat) {
        case 'Feature': return 'Fitur Baru';
        case 'Enhancement': return 'Peningkatan';
        case 'Reporting': return 'Pelaporan';
        case 'Fix': return 'Perbaikan';
      }
    }
    return cat;
  };

  return (
    <div
      className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs z-[160] flex items-center justify-center p-4 sm:p-6 animate-fade-in"
      onClick={onClose}
    >
      <div
        className="bg-white border border-slate-200 shadow-2xl rounded-2xl max-w-3xl w-full max-h-[88vh] flex flex-col overflow-hidden relative animate-scale-up text-slate-800"
        onClick={(e) => e.stopPropagation()}
      >
        
        {/* Top Accent Gradient Bar */}
        <div className="h-1.5 w-full bg-gradient-to-r from-indigo-500 via-purple-500 to-pink-500 shrink-0" />

        {/* Modal Header */}
        <div className="p-5 sm:p-6 border-b border-slate-150 flex items-start justify-between gap-4 bg-slate-50/50 shrink-0">
          <div className="flex items-start space-x-3.5">
            <div className="p-2.5 bg-indigo-600 text-white rounded-xl shadow-md shadow-indigo-200 shrink-0 mt-0.5">
              <History size={22} className="stroke-[2.5]" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[10px] font-black uppercase tracking-widest text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded-md border border-indigo-100">
                  {lang === 'id' ? 'Catatan Rilis' : 'Release Notes'}
                </span>
                <span className="text-[10px] font-bold text-slate-400">
                  {lang === 'id' ? 'Versi Saat Ini' : 'Current Build'}: v2.4.0
                </span>
              </div>
              <h2 className="text-lg font-black text-slate-900 mt-1 leading-tight">
                {lang === 'id' ? 'Log Pembaruan & Fitur Sistem' : 'System Updates & Feature Log'}
              </h2>
              <p className="text-xs font-medium text-slate-500 mt-0.5">
                {lang === 'id'
                  ? 'Tetap diperbarui dengan fitur baru, peningkatan performa, dan pembaruan sistem.'
                  : 'Stay up to date with new features, performance enhancements, and system improvements.'}
              </p>
            </div>
          </div>

          <div className="flex items-center space-x-2 shrink-0">
            {/* Modal-level Language Switcher */}
            <div className="flex items-center bg-slate-200/80 p-0.5 rounded-xl border border-slate-300/80 shadow-3xs">
              <button
                type="button"
                onClick={() => handleSetLang('en')}
                className={`flex items-center space-x-1 px-2 py-1 rounded-lg text-[10px] font-black uppercase tracking-wide transition-all cursor-pointer ${
                  lang === 'en'
                    ? 'bg-white text-indigo-700 shadow-3xs border border-indigo-150'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
                title="English"
              >
                <span>🇺🇸 EN</span>
              </button>
              <button
                type="button"
                onClick={() => handleSetLang('id')}
                className={`flex items-center space-x-1 px-2 py-1 rounded-lg text-[10px] font-black uppercase tracking-wide transition-all cursor-pointer ${
                  lang === 'id'
                    ? 'bg-white text-indigo-700 shadow-3xs border border-indigo-150'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
                title="Bahasa Indonesia"
              >
                <span>🇮🇩 ID</span>
              </button>
            </div>

            <button
              onClick={onClose}
              className="p-2 rounded-xl border border-slate-200 hover:bg-slate-100 text-slate-400 hover:text-slate-700 transition-all cursor-pointer shrink-0"
              title={lang === 'id' ? 'Tutup Catatan Pembaruan' : 'Close Update Log'}
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Filter & Search Bar */}
        <div className="px-5 sm:px-6 py-3 border-b border-slate-150 bg-white flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          {/* Categories */}
          <div className="flex items-center space-x-1 overflow-x-auto pb-1 sm:pb-0 no-scrollbar">
            {categories.map(cat => (
              <button
                key={cat}
                onClick={() => setSelectedCategory(cat)}
                className={`px-3 py-1 rounded-xl text-[11px] font-black uppercase tracking-wider transition-all cursor-pointer whitespace-nowrap ${
                  selectedCategory === cat
                    ? 'bg-slate-900 text-white shadow-3xs'
                    : 'bg-slate-100 hover:bg-slate-200 text-slate-600'
                }`}
              >
                {getCategoryLabel(cat)}
              </button>
            ))}
          </div>

          {/* Search Input */}
          <div className="relative shrink-0 sm:w-64">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder={lang === 'id' ? 'Cari pembaruan...' : 'Search updates...'}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:bg-white transition-all placeholder:text-slate-400"
            />
            {searchTerm && (
              <button
                onClick={() => setSearchTerm('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
              >
                <X size={12} />
              </button>
            )}
          </div>
        </div>

        {/* Update Entries List */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-6 bg-slate-50/30">
          {filteredLogs.length === 0 ? (
            <div className="py-12 text-center text-slate-400">
              <Search size={32} className="mx-auto mb-2 opacity-40" />
              <p className="text-sm font-bold text-slate-600">
                {lang === 'id' ? 'Pembaruan tidak ditemukan' : 'No updates found'}
              </p>
              <p className="text-xs mt-1">
                {lang === 'id' ? 'Coba sesuaikan kata kunci pencarian atau filter Anda.' : 'Try adjusting your search query or filter settings.'}
              </p>
            </div>
          ) : (
            filteredLogs.map((log) => {
              const title = lang === 'id' ? log.titleId : log.titleEn;
              const date = lang === 'id' ? log.dateId : log.dateEn;
              const desc = lang === 'id' ? log.descriptionId : log.descriptionEn;
              const location = lang === 'id' ? log.locationId : log.locationEn;
              const highlights = lang === 'id' ? log.highlightsId : log.highlightsEn;
              const minorFixes = lang === 'id' ? (log.minorFixesId || []) : (log.minorFixesEn || []);

              return (
                <div
                  key={log.id}
                  className={`relative bg-white border rounded-2xl p-5 shadow-3xs transition-all ${
                    log.isLatest
                      ? 'border-indigo-300 ring-2 ring-indigo-500/10'
                      : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  {log.isLatest && (
                    <div className="absolute -top-3 right-5 bg-gradient-to-r from-indigo-600 to-purple-600 text-white text-[9px] font-black uppercase tracking-widest px-3 py-0.5 rounded-full shadow-md flex items-center space-x-1">
                      <Sparkles size={10} />
                      <span>{lang === 'id' ? 'Pembaruan Terbaru' : 'Latest Update'}</span>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                    <div className="flex items-center space-x-2.5">
                      <span className="font-mono text-xs font-black text-slate-900 bg-slate-100 px-2 py-0.5 rounded-lg border border-slate-200">
                        {log.version}
                      </span>
                      {getCategoryBadge(log.category)}
                    </div>
                    <span className="text-[11px] font-bold text-slate-400 font-mono">
                      {date}
                    </span>
                  </div>

                  <div className="mt-3">
                    <h3 className="text-sm font-extrabold text-slate-900 leading-snug">
                      {title}
                    </h3>
                    <p className="text-xs text-slate-500 mt-1 font-medium leading-relaxed">
                      {desc}
                    </p>
                  </div>

                  {/* Menu Location / Access Badge */}
                  <div className="mt-3.5 flex items-start space-x-2 bg-indigo-50/70 border border-indigo-100 rounded-xl p-2.5 text-xs text-indigo-900">
                    <Compass size={15} className="text-indigo-600 mt-0.5 shrink-0" />
                    <div>
                      <span className="text-[10px] font-black uppercase tracking-wider text-indigo-600 block leading-tight mb-0.5">
                        {lang === 'id' ? 'Akses Menu / Lokasi' : 'Where to Access'}
                      </span>
                      <span className="font-semibold text-slate-800">{location}</span>
                    </div>
                  </div>

                  {/* Changes & Additions List */}
                  <div className="mt-3 bg-slate-50/80 rounded-xl p-3 border border-slate-150/80 space-y-2">
                    <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 flex items-center space-x-1 mb-1">
                      <ListChecks size={12} className="text-slate-400" />
                      <span>{lang === 'id' ? 'Perubahan & Fitur Utama' : 'What Changed & Added'}</span>
                    </span>
                    {highlights.map((highlight, idx) => (
                      <div key={idx} className="flex items-start space-x-2 text-xs font-medium text-slate-700">
                        <CheckCircle2 size={13} className="text-emerald-500 mt-0.5 shrink-0 stroke-[2.5]" />
                        <span className="leading-snug">{highlight}</span>
                      </div>
                    ))}
                  </div>

                  {/* Small Changes & Bug Fixes Section */}
                  {minorFixes.length > 0 && (
                    <div className="mt-2.5 bg-amber-50/50 rounded-xl p-3 border border-amber-200/60 space-y-2">
                      <span className="text-[10px] font-black uppercase tracking-wider text-amber-800 flex items-center space-x-1 mb-1">
                        <Bug size={12} className="text-amber-600" />
                        <span>{lang === 'id' ? 'Perbaikan Kecil & Bug Fix' : 'Small Changes & Bug Fixes'}</span>
                      </span>
                      {minorFixes.map((fix, idx) => (
                        <div key={idx} className="flex items-start space-x-2 text-xs font-medium text-slate-700">
                          <Zap size={12} className="text-amber-500 mt-0.5 shrink-0" />
                          <span className="leading-snug">{fix}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Modal Footer */}
        <div className="p-4 border-t border-slate-150 bg-white flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center space-x-1.5 text-xs text-slate-500 font-medium">
            <ShieldCheck size={14} className="text-emerald-500" />
            <span>{lang === 'id' ? 'Semua sistem beroperasi & tersinkronisasi' : 'All systems operational & synchronized'}</span>
          </div>

          <button
            onClick={onClose}
            className="px-5 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-extrabold transition-all shadow-md cursor-pointer flex items-center space-x-1.5"
          >
            <span>{lang === 'id' ? 'Mengerti, Terima Kasih!' : 'Got it, Thanks!'}</span>
            <ArrowRight size={13} />
          </button>
        </div>

      </div>
    </div>
  );
}
