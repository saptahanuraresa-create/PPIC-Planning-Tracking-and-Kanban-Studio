export type LanguageMode = 'id' | 'en';

export type CodexCategory = 'kpi' | 'stages' | 'status' | 'navigation' | 'actions' | 'jargon' | 'reports';

export interface CodexItem {
  key: string;
  label: string;
  category: CodexCategory;
  en: string;
  id: string;
}

export const DEFAULT_CODEX: CodexItem[] = [
  // KPI Cards & Metrics
  { key: 'total_orders', label: 'Total Orders Metric', category: 'kpi', en: 'Total Orders Processed', id: 'Total Order Diproses' },
  { key: 'total_batches', label: 'Total Batches / Orders', category: 'kpi', en: 'Total Batches / POs', id: 'Total Batch / Order' },
  { key: 'planned_target_qty', label: 'Planned Target Qty', category: 'kpi', en: 'Planned Target Qty', id: 'Target Rencana Qty' },
  { key: 'overall_completion_rate', label: 'Overall Completion Rate', category: 'kpi', en: 'Overall Completion Rate', id: 'Tingkat Penyelesaian Overall' },
  { key: 'overall_schedule_accuracy', label: 'Overall Schedule Accuracy Card', category: 'kpi', en: 'Overall Schedule Accuracy', id: 'Akurasi Jadwal Overall' },
  { key: 'fg_overall_accuracy', label: 'Overall Finish Good Accuracy', category: 'kpi', en: 'Overall FG Accuracy', id: 'Akurasi FG Overall' },
  { key: 'strict_accuracy', label: 'Strict Accuracy (Exact Date)', category: 'kpi', en: 'Strict Accuracy', id: 'Akurasi Ketat (Tepat Tanggal)' },
  { key: 'acceptable_accuracy', label: 'Acceptable Accuracy (Early or On-Time)', category: 'kpi', en: 'Acceptable Accuracy', id: 'Akurasi Dapat Diterima (Tepat/Awal)' },
  { key: 'late_rate', label: 'Late Rate Percentage', category: 'kpi', en: 'Late Rate', id: 'Tingkat Keterlambatan' },
  { key: 'on_time_rate', label: 'On-Time Completion Rate', category: 'kpi', en: 'On-Time Rate', id: 'Tingkat Ketepatan Waktu' },
  { key: 'avg_lead_time', label: 'Average Cycle Lead Time', category: 'kpi', en: 'Average Lead Time', id: 'Rata-rata Lead Time' },
  { key: 'delivered_rate', label: 'Delivered Completion Rate', category: 'kpi', en: 'Delivered Items Rate', id: 'Tingkat Selesai Terkirim' },
  { key: 'missed_rate', label: 'Missed / Unfulfilled Rate', category: 'kpi', en: 'Missed PO Rate', id: 'Tingkat PO Missed' },
  { key: 'overall_progress', label: 'Overall Progress Label', category: 'kpi', en: 'Overall Progress', id: 'Progres Keseluruhan' },
  { key: 'global_completion', label: 'Global Completion Metric', category: 'kpi', en: 'Global Completion', id: 'Penyelesaian Global' },
  { key: 'active_capacity', label: 'Active Capacity Metric', category: 'kpi', en: 'Active Capacity', id: 'Kapasitas Aktif' },
  { key: 'in_sewing_loop', label: 'In Sewing Process Metric', category: 'kpi', en: 'In Sewing Process', id: 'Proses Jahit' },
  { key: 'ready_stock', label: 'Ready Stock Metric', category: 'kpi', en: 'Ready Stock', id: 'Stok Siap' },
  { key: 'in_progress_stat', label: 'In Progress Stat Label', category: 'kpi', en: 'In Progress', id: 'Sedang Diproses' },

  // Manufacturing Stages
  { key: 'start_stage', label: 'Start Workflow Stage', category: 'stages', en: 'Start', id: 'Proses Awal (Start)' },
  { key: 'cutting', label: 'Cutting Process Stage', category: 'stages', en: 'Cutting', id: 'Pemotongan (Cutting)' },
  { key: 'sewing', label: 'Sewing Process Stage', category: 'stages', en: 'Sewing', id: 'Penjahitan (Sewing)' },
  { key: 'fg', label: 'Finish Good Stage', category: 'stages', en: 'Finish Good', id: 'Barang Jadi (Finish Good)' },
  { key: 'cutting_due_date', label: 'Cutting Target Deadline', category: 'stages', en: 'Cutting Due Date', id: 'Target Tanggal Cutting' },
  { key: 'sewing_due_date', label: 'Sewing Target Deadline', category: 'stages', en: 'Sewing Due Date', id: 'Target Tanggal Sewing' },
  { key: 'fg_due_date', label: 'FG Delivery Due Date', category: 'stages', en: 'FG Delivery Due Date', id: 'Target Tanggal FG' },
  { key: 'actual_cutting_start', label: 'Actual Cutting Start Date', category: 'stages', en: 'Actual Cutting Start', id: 'Realisasi Mulai Cutting' },
  { key: 'actual_sewing_start', label: 'Actual Sewing Start Date', category: 'stages', en: 'Actual Sewing Start', id: 'Realisasi Mulai Sewing' },
  { key: 'actual_fg_date', label: 'Actual FG Completion Date', category: 'stages', en: 'Actual FG Date', id: 'Realisasi Selesai FG' },

  // Statuses
  { key: 'created', label: 'Created Order Status', category: 'status', en: 'Created', id: 'Baru Dibuat' },
  { key: 'in_progress', label: 'In Progress Status', category: 'status', en: 'In Progress', id: 'Sedang Diproses' },
  { key: 'completed', label: 'Completed Status', category: 'status', en: 'Completed', id: 'Selesai' },
  { key: 'on_time', label: 'On-Time Compliance', category: 'status', en: 'On Time', id: 'Tepat Waktu' },
  { key: 'overdue', label: 'Overdue / Delayed Status', category: 'status', en: 'Overdue / Delayed', id: 'Terlambat / Overdue' },
  { key: 'missed', label: 'Missed Order', category: 'status', en: 'Missed Order', id: 'PO Missed' },
  { key: 'archived', label: 'Archived Order Status', category: 'status', en: 'Archived', id: 'Diarsipkan' },
  { key: 'priority_low', label: 'Low Priority Badge', category: 'status', en: 'Low Priority', id: 'Prioritas Rendah' },
  { key: 'priority_med', label: 'Medium Priority Badge', category: 'status', en: 'Medium Priority', id: 'Prioritas Sedang' },
  { key: 'priority_high', label: 'High Priority Badge', category: 'status', en: 'High Priority', id: 'Prioritas Tinggi' },
  { key: 'working_days', label: 'Working Days Calendar', category: 'status', en: 'Working Days', id: 'Hari Kerja' },
  { key: 'off_days', label: 'Off Days Calendar', category: 'status', en: 'Off Days', id: 'Hari Libur' },
  { key: 'overtime_days', label: 'Overtime Days Calendar', category: 'status', en: 'Overtime Days', id: 'Hari Lembur' },

  // Navigation & Modals
  { key: 'ops_dashboard', label: 'Operations Dashboard Tab', category: 'navigation', en: 'Operations Dashboard', id: 'Dashboard Operasional' },
  { key: 'kanban_workspace', label: 'Kanban Workspace Tab', category: 'navigation', en: 'Kanban Workspace', id: 'Papan Kerja Kanban' },
  { key: 'lead_time_reports', label: 'Lead Time Reports Tab', category: 'navigation', en: 'Lead Time & Stay Reports', id: 'Laporan Lead Time & Inap' },
  { key: 'workday_setting', label: 'Workday Setting Tab', category: 'navigation', en: 'Workday Setting', id: 'Pengaturan Hari Kerja' },
  { key: 'calendar_report', label: 'Calendar Report Tab', category: 'navigation', en: 'Calendar Report', id: 'Laporan Kalender' },
  { key: 'analysis_report', label: 'Analysis Report Tab', category: 'navigation', en: 'Analysis Report', id: 'Laporan Analisis KPI' },
  { key: 'plan_vs_actual_qty', label: 'Plan vs Actual Qty Tab', category: 'navigation', en: 'Plan vs Actual Qty', id: 'Laporan Target vs Realisasi Qty' },
  { key: 'model_catalogue', label: 'Model Catalogue Tab', category: 'navigation', en: 'Model Catalogue', id: 'Katalog Model' },
  { key: 'order_trend', label: 'Order Trend & BCG Matrix Tab', category: 'navigation', en: 'Order Trend & BCG Matrix', id: 'Tren Order & Matriks BCG' },
  { key: 'fg_eta', label: 'FG ETA Board Tab', category: 'navigation', en: 'FG ETA', id: 'Estimasi Kedatangan FG (FG ETA)' },
  { key: 'nav_board', label: 'Kanban Board Tab', category: 'navigation', en: 'Kanban Board', id: 'Papan Kanban' },
  { key: 'nav_calendar', label: 'Production Calendar Tab', category: 'navigation', en: 'Production Calendar', id: 'Kalender Produksi' },
  { key: 'nav_stats', label: 'Stats & Analysis Tab', category: 'navigation', en: 'Stats & Analysis', id: 'Statistik & Analisis' },
  { key: 'nav_qty_report', label: 'Planned vs Actual Qty Report', category: 'navigation', en: 'Planned vs Actual Qty', id: 'Laporan Target vs Realisasi Qty' },
  { key: 'nav_lifecycle', label: 'Lifecycle Report Tab', category: 'navigation', en: 'Lifecycle Report', id: 'Laporan Siklus Hidup PO' },
  { key: 'nav_daily_report', label: 'Daily Today Report', category: 'navigation', en: 'Daily Today Report', id: 'Laporan Harian Hari Ini' },
  { key: 'nav_annual_report', label: 'Annual Report Modal', category: 'navigation', en: 'Annual Report', id: 'Laporan Audit Tahunan' },

  // Jargon & General Terms
  { key: 'order_number', label: 'PO / Order Unique Key', category: 'jargon', en: 'PO / Order Number', id: 'Nomor PO / Order' },
  { key: 'style_code', label: 'Style Code / Model', category: 'jargon', en: 'Style Code', id: 'Kode Style / Model' },
  { key: 'customer', label: 'Buyer / Customer Name', category: 'jargon', en: 'Customer / Buyer', id: 'Pelanggan / Pemesan' },
  { key: 'quantity', label: 'Order Quantity Pcs', category: 'jargon', en: 'Quantity (Pcs)', id: 'Jumlah Order (Pcs)' },
  { key: 'completed_qty', label: 'Completed Output Quantity', category: 'jargon', en: 'Completed Qty', id: 'Jumlah Realisasi Selesai' },
  { key: 'production_line', label: 'Production Line / Assembly', category: 'jargon', en: 'Production Line', id: 'Jalur Produksi (Line)' },
  { key: 'line_1', label: 'Line 1 Identifier', category: 'jargon', en: 'Line 1', id: 'Line 1' },
  { key: 'line_2', label: 'Line 2 Identifier', category: 'jargon', en: 'Line 2', id: 'Line 2' },
  { key: 'line_3', label: 'Line 3 Identifier', category: 'jargon', en: 'Line 3', id: 'Line 3' },
  { key: 'carryover', label: 'Carryover Order Flag', category: 'jargon', en: 'Carryover Order', id: 'PO Lanjutan (Carryover)' },
  { key: 'unplanned', label: 'Unplanned Order Flag', category: 'jargon', en: 'Unplanned Order', id: 'PO Sisipan (Unplanned)' },
  { key: 'unplanned_orders', label: 'Unplanned Orders Card', category: 'jargon', en: 'Unplanned Orders', id: 'Order Sisipan (Unplanned)' },
  { key: 'master_schedule', label: 'Master Schedule Source', category: 'jargon', en: 'Master Schedule', id: 'Jadwal Induk Master' },

  // Dashboard Sections
  { key: 'ops_dashboard_summary', label: 'Dashboard Performance Summary Title', category: 'jargon', en: 'Operations Dashboard & Performance Summary', id: 'Ringkasan Kinerja & Dashboard Operasional' },
  { key: 'active_cards_by_stage', label: 'Active Cards by Stage Header', category: 'jargon', en: 'Active Cards by Stage', id: 'Kartu Aktif Per Tahap' },
  { key: 'active_cards_desc', label: 'Active Cards Subtitle', category: 'jargon', en: 'The total quantity of production cards currently residing in each workflow stage.', id: 'Jumlah total kartu produksi yang saat ini berada di setiap tahap alur kerja.' },
  { key: 'line_comparison', label: 'Production Line Comparison Header', category: 'jargon', en: 'Production Line Comparison', id: 'Perbandingan Jalur Produksi' },
  { key: 'schedule_alerts', label: 'Schedule Exceptions & Alerts Header', category: 'jargon', en: 'Schedule Exceptions & Alerts', id: 'Pengecualian & Peringatan Jadwal' },
  { key: 'top_styles_planned', label: 'Top Styles by Planned Qty Header', category: 'jargon', en: 'Top Styles by Planned Qty', id: 'Model Tertinggi Berdasarkan Rencana Qty' },
  { key: 'top_styles_completed', label: 'Top Styles by Completed Qty Header', category: 'jargon', en: 'Top Styles by Completed Qty', id: 'Model Tertinggi Berdasarkan Qty Selesai' },
  { key: 'executive_remarks', label: 'Executive Remarks Title', category: 'jargon', en: 'FSA PPIC Executive Remarks & Action Notes', id: 'Catatan Eksekutif & Tindakan FSA PPIC' },
  { key: 'live_milestone_tracker', label: 'Live Milestone Tracker Header', category: 'jargon', en: 'Live Milestone Tracker', id: 'Pelacak Milestone Real-Time' },
  { key: 'pipeline_milestones', label: 'Cutting & Sewing Active WIP Section', category: 'jargon', en: 'Cutting & Sewing Active WIP', id: 'WIP Aktif Cutting & Sewing' },
  { key: 'cutting_sewing_wip', label: 'Cutting & Sewing Active WIP', category: 'jargon', en: 'Cutting & Sewing Active WIP', id: 'WIP Aktif Cutting & Sewing' },
  { key: 'milestone_event_log', label: 'Milestone Event Log Section', category: 'jargon', en: 'Milestone Event Log', id: 'Log Aktivitas Milestone' },
  { key: 'cant_deliver', label: "Can't Deliver Status", category: 'status', en: "Can't Deliver", id: 'Tidak Dapat Dikirim' },
  { key: 'overdue_work', label: 'Overdue Work Banner', category: 'status', en: 'Overdue Work', id: 'Pekerjaan Terlambat' },

  // Actions & Header Buttons
  { key: 'export_reports', label: 'Export Reports Header Button', category: 'actions', en: 'Export Reports', id: 'Ekspor Laporan' },
  { key: 'restore_points', label: 'Restore Points Header Button', category: 'actions', en: 'Restore Points', id: 'Titik Pemulihan' },
  { key: 'update_log', label: 'Update Log Header Button', category: 'actions', en: 'Update Log', id: 'Log Pembaruan' },
  { key: 'add_order', label: 'Add New Order Button', category: 'actions', en: 'Add New Order', id: 'Tambah Order Baru' },
  { key: 'import_excel', label: 'Import Excel Button', category: 'actions', en: 'Import Excel', id: 'Impor dari Excel' },
  { key: 'export_excel', label: 'Export Excel Button', category: 'actions', en: 'Export Excel', id: 'Ekspor ke Excel' },
  { key: 'filter_month', label: 'Filter Month Dropdown', category: 'actions', en: 'Filter Month', id: 'Filter Bulan' },
  { key: 'search_placeholder', label: 'Search Input Placeholder', category: 'actions', en: 'Search PO, style, customer...', id: 'Cari PO, style, buyer...' },
  { key: 'prod_month_schedule', label: 'Production Month Schedule Header', category: 'navigation', en: 'Production Month Schedule', id: 'Jadwal Bulan Produksi' },
  { key: 'reset_all_months', label: 'Reset to All Months Button', category: 'actions', en: 'Reset to All Months', id: 'Reset ke Semua Bulan' },
  { key: 'past_months', label: 'Past Months Archive Dropdown', category: 'actions', en: 'Past Months', id: 'Bulan Sebelumnya' },
  { key: 'add_month', label: 'Add Month Button', category: 'actions', en: 'Add Month', id: 'Tambah Bulan' },
  { key: 'all_months', label: 'All Months Filter Pill', category: 'actions', en: 'All Months', id: 'Semua Bulan' },
  { key: 'check_all', label: 'Check All Checkbox Label', category: 'actions', en: 'Check All', id: 'Pilih Semua' },
  { key: 'sort_label', label: 'Sort Dropdown Prefix', category: 'actions', en: 'Sort:', id: 'Urutkan:' },
  { key: 'sort_actual_earliest', label: 'Sort Actual Stage Date Earliest', category: 'actions', en: 'Actual Stage Date (Earliest First)', id: 'Tanggal Realisasi Tahap (Awal Dulu)' },
  { key: 'sort_actual_latest', label: 'Sort Actual Stage Date Latest', category: 'actions', en: 'Actual Stage Date (Latest First)', id: 'Tanggal Realisasi Tahap (Akhir Dulu)' },
  { key: 'sort_due_soonest', label: 'Sort Due Date Soonest', category: 'actions', en: 'Due Date (Soonest)', id: 'Target Selesai (Terdekat)' },
  { key: 'sort_due_latest', label: 'Sort Due Date Latest', category: 'actions', en: 'Due Date (Latest)', id: 'Target Selesai (Terjauh)' },
  { key: 'sort_start_soonest', label: 'Sort Start Date Soonest', category: 'actions', en: 'Start Date (Soonest)', id: 'Mulai (Terdekat)' },
  { key: 'sort_start_latest', label: 'Sort Start Date Latest', category: 'actions', en: 'Start Date (Latest)', id: 'Mulai (Terjauh)' },
  { key: 'import_pos_excel', label: 'Import POs from Excel Button', category: 'actions', en: 'Import POs from Excel', id: 'Impor PO dari Excel' },
  { key: 'search_board_placeholder', label: 'Search Input Placeholder', category: 'actions', en: 'Search PO #, Style, Customer or Specifications...', id: 'Cari No PO, Model, Buyer atau Spesifikasi...' },
  { key: 'btn_new_order', label: 'New Order Button', category: 'actions', en: 'New order', id: 'Order Baru' },
  { key: 'toggle_swimlanes', label: 'Toggle Swimlanes View', category: 'actions', en: 'Swimlanes', id: 'Swimlanes' },
  { key: 'swimlanes_desc', label: 'Swimlanes Description', category: 'actions', en: 'Group orders by production line rows', id: 'Kelompokkan order berdasarkan baris jalur produksi' },
  { key: 'print_report', label: 'Print Report Action', category: 'actions', en: 'Print / Export PDF', id: 'Cetak / Ekspor PDF' },
  { key: 'download_png', label: 'Download Image Action', category: 'actions', en: 'Download PNG Image', id: 'Unduh Gambar PNG' },
  { key: 'save_changes', label: 'Save Changes Button', category: 'actions', en: 'Save Changes', id: 'Simpan Perubahan' },
  { key: 'reset_defaults', label: 'Reset Defaults Action', category: 'actions', en: 'Reset to Defaults', id: 'Kembalikan ke Default' },

  // Reports
  { key: 'annual_report_title', label: 'Annual Schedule Accuracy Report Title', category: 'reports', en: 'Annual Schedule Accuracy Report', id: 'Laporan Akurasi Jadwal Tahunan' },
  { key: 'monthly_breakdown', label: 'Monthly Accuracy Breakdown Header', category: 'reports', en: 'Monthly Schedule Accuracy Breakdown', id: 'Rincian Akurasi Jadwal Bulanan' },
  { key: 'line_comparison_title', label: 'Line 1, 2 & 3 Accuracy Title', category: 'reports', en: 'Line 1 vs Line 2 vs Line 3 Accuracy Metrics Comparison', id: 'Komparasi Metrik Akurasi Line 1, 2 & 3' },
];

const LOCAL_STORAGE_LANG_KEY = 'app_language_mode';

export function getStoredLangMode(): LanguageMode {
  try {
    const mode = localStorage.getItem(LOCAL_STORAGE_LANG_KEY);
    if (mode === 'id' || mode === 'en') return mode;
  } catch (err) {
    console.error('Failed to parse language mode from localStorage', err);
  }
  return 'en'; // Default to English
}

export function saveLangMode(mode: LanguageMode): void {
  try {
    localStorage.setItem(LOCAL_STORAGE_LANG_KEY, mode);
  } catch (err) {
    console.error('Failed to save language mode to localStorage', err);
  }
}

export function translate(
  key: string,
  langMode: LanguageMode = 'id'
): string {
  const found = DEFAULT_CODEX.find(item => item.key === key);

  if (langMode === 'en') {
    return found ? found.en : key;
  }

  if (found) {
    return found.id;
  }

  return key;
}
