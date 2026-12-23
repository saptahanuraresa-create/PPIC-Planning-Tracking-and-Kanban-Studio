import * as XLSX from 'xlsx';
import { ProductionOrder, ProductionStatus, ModelCatalogueItem, ModelLeadTimesMap, OvertimeConfigsMap } from '../types';
import { calculateStageDueDates, parseLocalDate, formatLocalDate, calculateWorkingMs, getActualDateFromHistory, isPlannedBusinessDayForStage, getAdjustedDueDate } from './dateHelper';
import { toUpperCase } from './textHelper';
import { migrateNurrahOrder, isCmtOrder, findMatchingCatalogueModel, generateModelPONumber, getModelTags } from './modelHelper';

// Map file header names to internal field keys using fuzzy logical matching
const FIELD_MAPPINGS: Record<keyof Omit<ProductionOrder, 'id' | 'history' | 'actualCuttingStart' | 'actualSewingStart' | 'actualFGFinishDate' | 'originalDueDate' | 'isUnplanned' | 'isCarryover' | 'isMissed' | 'missedReason' | 'isDeliveredNextMonth' | 'isArchived'>, string[]> = {
  orderNumber: ['order number', 'order #', 'po', 'po number', 'po #', 'id', 'orderno', 'order_id', 'production order', 'order no', 'order_no'],
  styleCode: ['style code', 'style', 'sku', 'item', 'product', 'design code', 'stylecode', 'style_code'],
  color: ['color', 'colour', 'warna', 'shade', 'variant color', 'colorway'],
  customer: ['customer', 'client', 'buyer', 'brand', 'customer name', 'customer_name'],
  quantity: ['quantity', 'qty', 'order qty', 'order quantity', 'amount', 'total qty', 'target qty'],
  completedQty: ['completed qty', 'completed quantity', 'done qty', 'finished qty', 'completed_qty', 'actual qty'],
  status: ['status', 'stage', 'column', 'state', 'phase', 'production status'],
  priority: ['priority', 'urgency', 'level', 'priority level'],
  startDate: ['start date', 'creation date', 'date started', 'start_date', 'created date'],
  cuttingDueDate: ['cutting due date', 'cutting date', 'cutting deadline', 'cutting_due_date', 'cutting'],
  sewingDueDate: ['sewing due date', 'sewing date', 'sewing deadline', 'sewing_due_date', 'sewing'],
  dueDate: ['due date', 'delivery date', 'deadline', 'due_date', 'completion date', 'finish good due date', 'fg due date', 'fg date', 'finish good date'],
  fgEtaDate: ['fg eta', 'fg eta date', 'estimated fg', 'fg arrival', 'estimated arrival', 'eta fg', 'eta date'],
  notes: ['notes', 'comments', 'remarks', 'description', 'notes/instructions'],
  line: ['line', 'production line', 'section', 'production_line', 'line no', 'line #', 'machinery line'],
  price: ['price', 'unit price', 'harga', 'harga satuan', 'unit_price', 'selling price', 'rate'],
  tags: ['tags', 'tag', 'labels', 'label', 'tagging', 'kategori', 'tipe', 'proses khusus', 'special process']
};

/**
 * Safely format excel parsed value into YYYY-MM-DD
 */
export function formatExcelDate(val: any): string {
  if (val === undefined || val === null) return '';

  if (val instanceof Date) {
    // Excel dates are timezone-naive. When SheetJS parses them with cellDates: true, 
    // it can construct a Date object that is aligned either to local midnight or UTC midnight.
    // To handle both scenarios and prevent "1 day earlier" shifts in both positive and negative timezones:
    // We check whether the local time or the UTC time of this Date object is closer to midnight (00:00).
    const localHours = val.getHours();
    const utcHours = val.getUTCHours();
    
    // Calculate distance to midnight (0)
    const localDist = Math.min(localHours, 24 - localHours);
    const utcDist = Math.min(utcHours, 24 - utcHours);
    
    if (localDist <= utcDist) {
      // Local time is closer to midnight, so the local getters represent the intended Excel date
      const y = val.getFullYear();
      const m = String(val.getMonth() + 1).padStart(2, '0');
      const d = String(val.getDate()).padStart(2, '0');
      return `${y}-${m}-${d}`;
    } else {
      // UTC time is closer to midnight, so the UTC getters represent the intended Excel date
      const y = val.getUTCFullYear();
      const m = String(val.getUTCMonth() + 1).padStart(2, '0');
      const d = String(val.getUTCDate()).padStart(2, '0');
      return `${y}-${m}-${d}`;
    }
  }

  // If it's a number (Excel serial number)
  if (typeof val === 'number') {
    if (val > 20000 && val < 100000) {
      try {
        // Excel leap year bug: Excel thinks 1900 was a leap year, so it's off by 1 day for serials >= 60
        const date = new Date((val - (val >= 60 ? 25569 : 25568)) * 86400 * 1000);
        const y = date.getUTCFullYear();
        const m = String(date.getUTCMonth() + 1).padStart(2, '0');
        const d = String(date.getUTCDate()).padStart(2, '0');
        return `${y}-${m}-${d}`;
      } catch (e) {
        console.warn("Failed to parse Excel date serial:", val, e);
      }
    }
    return String(val);
  }

  // If it's a string
  if (typeof val === 'string') {
    const cleaned = val.trim();
    if (!cleaned) return '';

    // Handle standard YYYY-MM-DD
    if (/^\d{4}-\d{2}-\d{2}$/.test(cleaned)) {
      return cleaned;
    }

    // Handle common patterns like DD/MM/YYYY, DD-MM-YYYY, MM/DD/YYYY, MM-DD-YYYY
    const parts = cleaned.split(/[-/.]/); // match /, -, or . separators
    if (parts.length === 3) {
      if (parts[0].length === 4) {
        // YYYY-MM-DD or YYYY/MM/DD
        const y = parts[0];
        const m = parts[1].padStart(2, '0');
        const d = parts[2].padStart(2, '0');
        return `${y}-${m}-${d}`;
      }

      if (parts[2].length === 4) {
        // DD/MM/YYYY or MM/DD/YYYY
        const p1 = Number(parts[0]);
        const p2 = Number(parts[1]);
        const y = parts[2];

        if (isNaN(p1) || isNaN(p2)) return cleaned;

        let d = p1;
        let m = p2;
        if (p2 > 12 && p1 <= 12) {
          // Definitely MM/DD/YYYY because month cannot exceed 12
          m = p1;
          d = p2;
        } else {
          // Default to DD/MM/YYYY which is the standard format in Indonesia and internationally
          d = p1;
          m = p2;
        }

        return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      }
    }

    // General fallback
    const parsedDate = new Date(cleaned);
    if (!isNaN(parsedDate.getTime())) {
      const y = parsedDate.getFullYear();
      const m = String(parsedDate.getMonth() + 1).padStart(2, '0');
      const d = String(parsedDate.getDate()).padStart(2, '0');
      return `${y}-${m}-${d}`;
    }
  }

  return String(val);
}

/**
 * Finds which model property a sheet column header probably maps to.
 */
export function matchHeaderToField(header: string): keyof Omit<ProductionOrder, 'id' | 'history'> | null {
  const normalized = header.trim().toLowerCase().replace(/[\s_-]+/g, ' ');
  
  // 1. First Pass: Try to find an exact match within pattern lists
  for (const [field, patterns] of Object.entries(FIELD_MAPPINGS)) {
    if (patterns.includes(normalized)) {
      return field as keyof Omit<ProductionOrder, 'id' | 'history'>;
    }
  }

  // 2. Second Pass: Fallback to fuzzy/substring matching where the sheet header contains one of our patterns
  for (const [field, patterns] of Object.entries(FIELD_MAPPINGS)) {
    if (patterns.some(p => normalized.includes(p))) {
      return field as keyof Omit<ProductionOrder, 'id' | 'history'>;
    }
  }
  return null;
}

/**
 * Parse uploaded file (xlsx, xls, csv) and convert to production orders.
 */
export function parseExcelFile(file: File): Promise<{
  orders: Partial<ProductionOrder>[];
  unmappedColumns: string[];
  mappedFields: Record<string, string>;
  isSimpleWeeklyFormat?: boolean;
  simpleParsed?: {
    rows: SimplePlanRow[];
    mappedHeaders: Record<string, string>;
    unmappedColumns: string[];
    usedHeaderlessMode: boolean;
  };
}> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const data = e.target?.result;
        if (!data) {
          reject(new Error('No data could be read from this file.'));
          return;
        }

        const workbook = XLSX.read(data, { type: 'binary', cellDates: true });
        const firstSheetName = workbook.SheetNames[0];
        const worksheet = workbook.Sheets[firstSheetName];
        
        // Convert to array of arrays to inspect raw data and headers
        const rawRows = XLSX.utils.sheet_to_json<any[]>(worksheet, { header: 1 });
        if (rawRows.length === 0) {
          reject(new Error('The spreadsheet appears to be empty.'));
          return;
        }

        if (isSimpleWeeklyMatrix(rawRows)) {
          const simpleParsed = parseSimpleWeeklyMatrix(rawRows);
          resolve({
            orders: [],
            unmappedColumns: simpleParsed.unmappedColumns,
            mappedFields: simpleParsed.mappedHeaders,
            isSimpleWeeklyFormat: true,
            simpleParsed
          });
          return;
        }

        const headers = rawRows[0] as string[];
        const mappedFields: Record<string, string> = {};
        const unmappedColumns: string[] = [];
        
        headers.forEach((header, index) => {
          if (!header) return;
          const matchedField = matchHeaderToField(header);
          if (matchedField) {
            mappedFields[header] = matchedField;
          } else {
            unmappedColumns.push(header);
          }
        });

        const orders: Partial<ProductionOrder>[] = [];
        
        // Loop through data rows (skipping the header)
        for (let r = 1; r < rawRows.length; r++) {
          const row = rawRows[r];
          if (!row || row.length === 0) continue;
          
          const order: Partial<ProductionOrder> = {};
          
          headers.forEach((header, colIdx) => {
            if (!header) return;
            const field = mappedFields[header] as keyof Omit<ProductionOrder, 'id' | 'history' | 'isUnplanned' | 'isCarryover' | 'isMissed' | 'missedReason' | 'isDeliveredNextMonth'>;
            if (!field) return;
            
            let val = row[colIdx];
            if (val === undefined || val === null) return;
            
            // Format conversions
            if (field === 'quantity' || field === 'completedQty') {
              const num = Number(val);
              order[field] = isNaN(num) ? 0 : num;
            } else if (field === 'dueDate' || field === 'startDate' || field === 'cuttingDueDate' || field === 'sewingDueDate' || field === 'fgEtaDate') {
              order[field] = formatExcelDate(val);
            } else if (field === 'status') {
              let rawVal = String(val).trim();
              let trimmedVal = rawVal.toLowerCase();
              if (trimmedVal.includes('cut') || trimmedVal === 'cutting') {
                order.status = 'Cutting';
              } else if (trimmedVal.includes('sew') || trimmedVal === 'sewing') {
                order.status = 'Sewing';
              } else if (trimmedVal.includes('finish') || trimmedVal.includes('good') || trimmedVal === 'fg') {
                order.status = 'Finish Good';
              } else {
                // Preserve the raw value so custom processes/columns are imported correctly!
                order.status = rawVal;
              }
            } else if (field === 'tags') {
              const tagStr = String(val).trim();
              const detectedTags: string[] = [];
              if (/bordir|embroid/i.test(tagStr)) detectedTags.push('Bordir');
              if (/payet|bead|sequin/i.test(tagStr)) detectedTags.push('Payet');
              if (/50%|50\s*percent|fifty/i.test(tagStr)) detectedTags.push('50%');
              if (/\bcmt\b|pre[-\s]?cut|panel|sew\s*only/i.test(tagStr)) detectedTags.push('CMT');
              if (detectedTags.length === 0 && tagStr) {
                tagStr.split(/[,;|]/).map(t => t.trim()).filter(Boolean).forEach(t => {
                  if (!detectedTags.includes(t)) detectedTags.push(t);
                });
              }
              order.tags = detectedTags;
            } else if (field === 'priority') {
              const strVal = String(val).trim().toLowerCase();
              if (strVal.includes('high')) {
                order.priority = 'High';
              } else if (strVal.includes('low')) {
                order.priority = 'Low';
              } else {
                order.priority = 'Medium';
              }
            } else {
              // String fields
              let strVal = typeof val === 'string' ? val.trim() : String(val);
              if (field === 'orderNumber' || field === 'styleCode') {
                strVal = strVal.toUpperCase();
              }
              (order as any)[field] = strVal;
            }
          });
          
          // Only add objects that have at least some key identifying data (e.g. orderNumber or styleCode)
          if (order.orderNumber || order.styleCode) {
            orders.push(migrateNurrahOrder(order));
          }
        }

        resolve({ orders, unmappedColumns, mappedFields });
      } catch (err: any) {
        reject(new Error(`Failed to parse Excel: ${err.message || err}`));
      }
    };
    
    reader.onerror = () => reject(new Error('File reading error.'));
    reader.readAsBinaryString(file);
  });
}

/**
 * Downloads a template Excel sheet for production orders.
 */
export function downloadExcelTemplate() {
  const wsData = [
    [
      'Order Number', 
      'Style Code', 
      'Customer', 
      'Quantity', 
      'Completed Qty', 
      'Status', 
      'Priority', 
      'Start Date', 
      'Cutting Due Date',
      'Sewing Due Date',
      'Due Date', 
      'Line',
      'Notes'
    ],
    ['PO-301', 'SUMMER-JACKET-BLK', 'Nordstrom Inc.', 850, 0, 'Cutting', 'High', '2026-06-16', '2026-06-19', '2026-06-24', '2026-06-28', 'Line 1', 'Ensure matching waterproof zipper trim.'],
    ['PO-302', 'LACE-SKIRT-WT', 'Macy Logistics', 1200, 400, 'Sewing', 'Medium', '2026-06-14', '2026-06-18', '2026-06-23', '2026-06-25', 'Line 2', 'Requires delicate mesh inner lining.'],
    ['PO-303', 'CARGO-PANT-OLV', 'Target Corp.', 3000, 3000, 'Finish Good', 'Low', '2026-06-02', '2026-06-05', '2026-06-10', '2026-06-12', 'Line 1', 'Heavy duty double stitch on pocket seams. Packed.']
  ];

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(wsData);
  
  // Set sheet formatting columns width guidance
  ws['!cols'] = [
    { wch: 15 }, // PO
    { wch: 20 }, // Style
    { wch: 18 }, // Customer
    { wch: 10 }, // Qty
    { wch: 14 }, // Comp Qty
    { wch: 12 }, // Status
    { wch: 10 }, // Priority
    { wch: 12 }, // Start Date
    { wch: 16 }, // Cutting Due Date
    { wch: 16 }, // Sewing Due Date
    { wch: 12 }, // Due Date
    { wch: 10 }, // Line
    { wch: 35 }  // Notes
  ];

  XLSX.utils.book_append_sheet(wb, ws, 'Production Schedule');
  XLSX.writeFile(wb, 'Production_Orders_Template.xlsx');
}

// ==========================================
// SIMPLE WEEKLY MODEL PLAN IMPORT HELPERS
// ==========================================

export interface SimplePlanRow {
  modelName: string;
  targetCount: number; // Number of target batches/cards (e.g. 1 = 1 card, 2 = 2 cards, 0.5 = 50% card)
  pcsPerTargetOverride?: number; // Fallback qty per card if model is not in Catalogue
  line: string;
  week: number; // 1..5
  month?: string; // Optional YYYY-MM override
  customer?: string;
  color?: string;
  tags?: string[];
  notes?: string;
}

export interface SimpleResolvedOrder extends Partial<ProductionOrder> {
  _rowIndex: number;
  _sourceRowIndex: number;
  _cardNumberInRow: number;
  _cardsInRow: number;
  _cardFraction: number;
  _unitTargetQty: number;
  _week: number;
  _month: string;
  _isCmt: boolean;
  _matchedCatalogue: boolean;
  _hasCatalogueTarget: boolean;
  _autoLine: boolean;
}

const SIMPLE_HEADER_ALIASES: Record<keyof SimplePlanRow, string[]> = {
  modelName: ['model name', 'model', 'nama model', 'style code', 'style', 'sku', 'item', 'product', 'design', 'article', 'artikel'],
  targetCount: ['target', 'targets', 'target count', 'jumlah target', 'jml target', 'lot', 'lots', 'batch', 'po count', 'target qty', 'qty', 'quantity', 'jumlah'],
  pcsPerTargetOverride: ['pcs per target', 'unit qty', 'qty per card', 'pcs/target'],
  line: ['line', 'production line', 'lini', 'jalur', 'line no', 'line #', 'section'],
  week: ['week', 'week on month', 'week of month', 'minggu', 'minggu ke', 'pekan', 'pekan ke', 'wk', 'w'],
  month: ['month', 'bulan', 'target month', 'periode', 'period', 'bln'],
  customer: ['customer', 'buyer', 'client', 'brand', 'pelanggan'],
  color: ['color', 'colour', 'warna', 'shade', 'colorway'],
  tags: ['tags', 'tag', 'label', 'kategori', 'proses'],
  notes: ['notes', 'note', 'catatan', 'keterangan', 'remarks']
};

function matchSimpleHeader(header: string): keyof SimplePlanRow | null {
  const norm = String(header || '')
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, ' ');
  if (!norm) return null;

  for (const [key, aliases] of Object.entries(SIMPLE_HEADER_ALIASES)) {
    if (aliases.includes(norm)) return key as keyof SimplePlanRow;
  }
  for (const [key, aliases] of Object.entries(SIMPLE_HEADER_ALIASES)) {
    if (aliases.some(a => norm === a || (a.length > 2 && norm.includes(a)))) {
      return key as keyof SimplePlanRow;
    }
  }
  return null;
}

export function normalizeSimpleLine(raw: any, fallbackLine: string = ''): string {
  const str = String(raw ?? '').trim();
  if (!str) return fallbackLine;
  const lower = str.toLowerCase().replace(/\s+/g, ' ');
  if (
    lower === '-' ||
    lower === 'auto' ||
    lower === 'both' ||
    lower === 'any' ||
    lower === 'all' ||
    lower === 'flex' ||
    lower === 'bebas' ||
    lower === '1/2' ||
    lower === '1 & 2' ||
    lower === 'line 1/2' ||
    lower === 'line 1 & 2'
  ) {
    return '';
  }
  if (lower === '1' || lower === 'l1' || lower === 'line1' || lower === 'line 1' || lower === 'lini 1') {
    return 'Line 1';
  }
  if (lower === '2' || lower === 'l2' || lower === 'line2' || lower === 'line 2' || lower === 'lini 2') {
    return 'Line 2';
  }
  const numMatch = lower.match(/^(?:line|lini|l)?\s*(\d+)$/);
  if (numMatch) {
    return `Line ${numMatch[1]}`;
  }
  return str;
}

export function parseWeekOfMonth(raw: any): number | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw === 'number' && !isNaN(raw)) {
    const rounded = Math.round(raw);
    if (rounded >= 1 && rounded <= 6) return Math.min(5, rounded);
    return null;
  }
  const str = String(raw).trim();
  if (!str) return null;
  const match = str.match(/(?:week|minggu|pekan|mg|wk|w|m)?\s*[-#:]?\s*(\d{1,2})/i);
  if (!match) return null;
  const num = parseInt(match[1], 10);
  if (isNaN(num) || num < 1 || num > 6) return null;
  return Math.min(5, num);
}

function parseOptionalMonthString(raw: any, fallbackYearMonth: string): string | undefined {
  if (raw === undefined || raw === null) return undefined;
  const str = String(raw).trim();
  if (!str) return undefined;

  if (/^\d{4}-\d{2}$/.test(str)) return str;
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str.substring(0, 7);

  const fallbackYear = (fallbackYearMonth && /^\d{4}-\d{2}$/.test(fallbackYearMonth))
    ? fallbackYearMonth.substring(0, 4)
    : String(new Date().getFullYear());

  // Numeric month 1..12
  if (/^\d{1,2}$/.test(str)) {
    const m = parseInt(str, 10);
    if (m >= 1 && m <= 12) {
      return `${fallbackYear}-${String(m).padStart(2, '0')}`;
    }
  }

  // MM/YYYY or YYYY/MM
  const slashMatch = str.match(/^(\d{1,4})[-/](\d{1,4})$/);
  if (slashMatch) {
    const a = Number(slashMatch[1]);
    const b = Number(slashMatch[2]);
    if (slashMatch[1].length === 4 && b >= 1 && b <= 12) {
      return `${a}-${String(b).padStart(2, '0')}`;
    }
    if (slashMatch[2].length === 4 && a >= 1 && a <= 12) {
      return `${b}-${String(a).padStart(2, '0')}`;
    }
  }

  const monthNames: Record<string, string> = {
    jan: '01', january: '01', januari: '01',
    feb: '02', february: '02', februari: '02',
    mar: '03', march: '03', maret: '03',
    apr: '04', april: '04',
    may: '05', mei: '05',
    jun: '06', june: '06', juni: '06',
    jul: '07', july: '07', juli: '07',
    aug: '08', august: '08', agustus: '08', agu: '08',
    sep: '09', sept: '09', september: '09',
    oct: '10', october: '10', oktober: '10', okt: '10',
    nov: '11', november: '11', nopember: '11',
    dec: '12', december: '12', desember: '12', des: '12'
  };

  const tokens = str.toLowerCase().split(/[\s,-/]+/).filter(Boolean);
  let foundMonth: string | undefined;
  let foundYear: string | undefined;
  for (const tok of tokens) {
    if (monthNames[tok]) foundMonth = monthNames[tok];
    else if (/^\d{4}$/.test(tok)) foundYear = tok;
  }
  if (foundMonth) {
    return `${foundYear || fallbackYear}-${foundMonth}`;
  }
  return undefined;
}

function parseTargetCountValue(raw: any): number {
  if (typeof raw === 'number' && !isNaN(raw)) {
    return raw > 0 ? Math.min(30, Number(raw.toFixed(2))) : 1;
  }
  let str = String(raw ?? '').trim();
  if (!str) return 1;
  if (/^\d+,\d+$/.test(str)) {
    str = str.replace(',', '.');
  }
  const cleaned = str.replace(/[^0-9.]/g, '');
  const n = Number(cleaned);
  if (isNaN(n) || n <= 0) return 1;
  return Math.min(30, Number(n.toFixed(2)));
}

export function isSimpleWeeklyMatrix(rawRows: any[][]): boolean {
  if (!rawRows || rawRows.length === 0) return false;
  const firstRow = rawRows[0] || [];
  const mappedSimple = firstRow.map(h => matchSimpleHeader(String(h || '')));
  const hasModel = mappedSimple.includes('modelName');
  const hasWeek = mappedSimple.includes('week');

  const mappedStandard = firstRow.map(h => matchHeaderToField(String(h || '')));
  const hasOrderNum = mappedStandard.includes('orderNumber');
  const hasDueDate = mappedStandard.includes('dueDate');

  return hasModel && hasWeek && !hasOrderNum && !hasDueDate;
}

export function parseSimpleWeeklyMatrix(rawRows: any[][]): {
  rows: SimplePlanRow[];
  mappedHeaders: Record<string, string>;
  unmappedColumns: string[];
  usedHeaderlessMode: boolean;
} {
  const nonEmptyRows = rawRows.filter(
    row => Array.isArray(row) && row.some(cell => String(cell ?? '').trim() !== '')
  );
  if (nonEmptyRows.length === 0) {
    return { rows: [], mappedHeaders: {}, unmappedColumns: [], usedHeaderlessMode: false };
  }

  const firstRow = nonEmptyRows[0].map(c => String(c ?? '').trim());
  const firstRowSimpleMatches = firstRow.map(h => matchSimpleHeader(h));
  const recognizedCount = firstRowSimpleMatches.filter(Boolean).length;

  const hasExplicitHeaderRow =
    recognizedCount >= 2 &&
    (firstRowSimpleMatches.includes('modelName') || firstRowSimpleMatches.includes('week'));

  if (!hasExplicitHeaderRow) {
    // Headerless quick-paste mode:
    // Supports [Model Name, Target, Line, Week, (Buyer), (Month)]
    // as well as [Model Name, Buyer, Target, Line, Week, (Month)]
    const looksNumeric = (s: string) => /^\s*\d+(?:[.,]\d+)?\s*$/.test(s || '');
    const rows: SimplePlanRow[] = [];
    for (const rawRow of nonEmptyRows) {
      const cells = rawRow.map(c => String(c ?? '').trim());
      if (cells.length < 2) continue;
      const modelName = cells[0] || '';
      if (!modelName) continue;

      let customer: string | undefined;
      let targetCount = 1;
      let line = '';
      let week = 1;
      let month: string | undefined;

      if (cells.length >= 5 && !looksNumeric(cells[1]) && looksNumeric(cells[2])) {
        // Alternate order: [Model Name, Buyer, Target, Line, Week, (Month)]
        customer = cells[1] || undefined;
        targetCount = parseTargetCountValue(cells[2]);
        line = normalizeSimpleLine(cells[3], '');
        week = parseWeekOfMonth(cells[4]) ?? 1;
        month = cells[5] ? parseOptionalMonthString(cells[5], '') : undefined;
      } else {
        // Default order: [Model Name, Target, Line, Week, (Buyer), (Month)]
        targetCount = parseTargetCountValue(cells[1]);
        line = normalizeSimpleLine(cells[2], '');
        week = parseWeekOfMonth(cells[3]) ?? 1;
        if (cells[4]) {
          const maybeMonth = parseOptionalMonthString(cells[4], '');
          if (maybeMonth) {
            month = maybeMonth;
            customer = cells[5] || undefined;
          } else {
            customer = cells[4];
            month = cells[5] ? parseOptionalMonthString(cells[5], '') : undefined;
          }
        }
      }

      rows.push({
        modelName,
        targetCount,
        line,
        week,
        ...(customer ? { customer } : {}),
        ...(month ? { month } : {})
      });
    }

    return {
      rows,
      mappedHeaders: {
        'Column 1': 'Model Name',
        'Column 2': 'Target (Cards)',
        'Column 3': 'Line',
        'Column 4': 'Week',
        'Column 5': 'Buyer'
      },
      unmappedColumns: [],
      usedHeaderlessMode: true
    };
  }

  // Headered matrix mode
  const mappedHeaders: Record<string, string> = {};
  const unmappedColumns: string[] = [];
  const colToKey: Record<number, keyof SimplePlanRow> = {};

  firstRow.forEach((header, idx) => {
    if (!header) return;
    const matched = matchSimpleHeader(header);
    if (matched) {
      colToKey[idx] = matched;
      mappedHeaders[header] = matched;
    } else {
      unmappedColumns.push(header);
    }
  });

  const rows: SimplePlanRow[] = [];
  for (let r = 1; r < nonEmptyRows.length; r++) {
    const rawRow = nonEmptyRows[r];
    const rowObj: Partial<SimplePlanRow> = {};

    Object.entries(colToKey).forEach(([idxStr, key]) => {
      const idx = Number(idxStr);
      const val = rawRow[idx];
      if (val === undefined || val === null || String(val).trim() === '') return;

      if (key === 'targetCount') {
        rowObj.targetCount = parseTargetCountValue(val);
      } else if (key === 'pcsPerTargetOverride') {
        const cleaned = Number(String(val).replace(/[^0-9.]/g, ''));
        if (!isNaN(cleaned) && cleaned > 0) rowObj.pcsPerTargetOverride = Math.round(cleaned);
      } else if (key === 'line') {
        rowObj.line = normalizeSimpleLine(val);
      } else if (key === 'week') {
        const w = parseWeekOfMonth(val);
        if (w !== null) rowObj.week = w;
      } else if (key === 'month') {
        rowObj.month = parseOptionalMonthString(val, '');
      } else if (key === 'tags') {
        const tagStr = String(val).trim();
        const detected: string[] = [];
        if (/bordir|embroid/i.test(tagStr)) detected.push('Bordir');
        if (/payet|bead|sequin/i.test(tagStr)) detected.push('Payet');
        if (/\bcmt\b|pre[-\s]?cut|panel|sew\s*only/i.test(tagStr)) detected.push('CMT');
        if (detected.length === 0) {
          tagStr.split(/[,;|]/).map(t => t.trim()).filter(Boolean).forEach(t => {
            if (!detected.includes(t)) detected.push(t);
          });
        }
        rowObj.tags = detected;
      } else if (key === 'modelName') {
        rowObj.modelName = String(val).trim();
      } else if (key === 'customer') {
        rowObj.customer = String(val).trim();
      } else if (key === 'color') {
        rowObj.color = String(val).trim();
      } else if (key === 'notes') {
        rowObj.notes = String(val).trim();
      }
    });

    if (rowObj.modelName) {
      rows.push({
        modelName: rowObj.modelName,
        targetCount: rowObj.targetCount ?? 1,
        pcsPerTargetOverride: rowObj.pcsPerTargetOverride,
        line: rowObj.line ?? '',
        week: rowObj.week ?? 1,
        month: rowObj.month,
        customer: rowObj.customer,
        color: rowObj.color,
        tags: rowObj.tags,
        notes: rowObj.notes
      });
    }
  }

  return {
    rows,
    mappedHeaders,
    unmappedColumns,
    usedHeaderlessMode: false
  };
}

export async function parseSimpleWeeklyExcelFile(file: File): Promise<{
  rows: SimplePlanRow[];
  mappedHeaders: Record<string, string>;
  unmappedColumns: string[];
  usedHeaderlessMode: boolean;
}> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const data = e.target?.result;
        if (!data) {
          reject(new Error('No data could be read from this file.'));
          return;
        }
        const workbook = XLSX.read(data, { type: 'binary', cellDates: true });
        const firstSheetName = workbook.SheetNames[0];
        const worksheet = workbook.Sheets[firstSheetName];
        const rawRows = XLSX.utils.sheet_to_json<any[]>(worksheet, { header: 1 });
        resolve(parseSimpleWeeklyMatrix(rawRows));
      } catch (err: any) {
        reject(new Error(`Failed to parse spreadsheet: ${err?.message || err}`));
      }
    };
    reader.onerror = () => reject(new Error('File reading error.'));
    reader.readAsBinaryString(file);
  });
}

export function parseSimpleWeeklyText(rawText: string): {
  rows: SimplePlanRow[];
  mappedHeaders: Record<string, string>;
  unmappedColumns: string[];
  usedHeaderlessMode: boolean;
} {
  const lines = rawText
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(Boolean);
  if (lines.length === 0) {
    return { rows: [], mappedHeaders: {}, unmappedColumns: [], usedHeaderlessMode: false };
  }

  const matrix = lines.map(line => {
    if (line.includes('\t')) return line.split('\t').map(c => c.trim());
    if (line.includes(';')) return line.split(';').map(c => c.trim());
    if (line.includes('|')) return line.split('|').map(c => c.trim());
    return line.split(',').map(c => c.trim());
  });

  return parseSimpleWeeklyMatrix(matrix);
}

function getWeekCandidateWorkingDays(
  yearMonth: string,
  week: number,
  offDays: string[] = [],
  ovtConfigs?: OvertimeConfigsMap
): {
  validYM: string;
  clampedWeek: number;
  startDay: number;
  endDay: number;
  candidateDays: string[];
} {
  const validYM = /^\d{4}-\d{2}$/.test(yearMonth)
    ? yearMonth
    : formatLocalDate(new Date()).substring(0, 7);
  const [year, monthNum] = validYM.split('-').map(Number);
  const daysInMonth = new Date(year, monthNum, 0).getDate();

  const allWorkingDaysInMonth: string[] = [];
  for (let d = 1; d <= daysInMonth; d++) {
    const dt = new Date(year, monthNum - 1, d);
    if (isPlannedBusinessDayForStage(dt, 'fg', offDays, ovtConfigs)) {
      allWorkingDaysInMonth.push(formatLocalDate(dt));
    }
  }

  const clampedWeek = Math.max(1, Math.min(5, Math.round(week || 1)));
  const startDay = (clampedWeek - 1) * 7 + 1;
  const endDay = clampedWeek === 5 ? daysInMonth : Math.min(daysInMonth, clampedWeek * 7);

  let candidateDays = allWorkingDaysInMonth.filter(ds => {
    const day = Number(ds.substring(8, 10));
    return day >= startDay && day <= endDay;
  });

  // Fallback if a week has 0 planned working days (e.g. Week 5 weekend-only or holiday week)
  if (candidateDays.length === 0) {
    if (clampedWeek === 5 && allWorkingDaysInMonth.length > 0) {
      candidateDays = [allWorkingDaysInMonth[allWorkingDaysInMonth.length - 1]];
    } else if (allWorkingDaysInMonth.length > 0) {
      const targetMidDay = Math.min(daysInMonth, Math.round((startDay + endDay) / 2));
      const nearest = [...allWorkingDaysInMonth].sort((a, b) => {
        const da = Math.abs(Number(a.substring(8, 10)) - targetMidDay);
        const db = Math.abs(Number(b.substring(8, 10)) - targetMidDay);
        return da - db;
      })[0];
      candidateDays = [nearest];
    } else {
      candidateDays = [`${validYM}-${String(Math.min(daysInMonth, endDay)).padStart(2, '0')}`];
    }
  }

  return { validYM, clampedWeek, startDay, endDay, candidateDays };
}

/**
 * Picks the optimal production line (Line 1, Line 2, or Line 3) when Line is omitted/empty,
 * evaluating open working days, PO count, and scheduled piece volume in that week.
 */
function chooseOptimalLineForWeek(
  yearMonth: string,
  week: number,
  cumulativeOrders: ProductionOrder[],
  occupiedByLine: Record<string, Set<string>>,
  offDays: string[] = [],
  ovtConfigs?: OvertimeConfigsMap
): string {
  const { validYM, startDay, endDay, candidateDays } = getWeekCandidateWorkingDays(
    yearMonth,
    week,
    offDays,
    ovtConfigs
  );

  const candidates = ['Line 1', 'Line 2', 'Line 3'].map((lineName, idx) => {
    const lk = lineName.toLowerCase();
    const occSet = occupiedByLine[lk] || new Set<string>();
    const openDaysCount = candidateDays.filter(ds => !occSet.has(ds)).length;

    let weekOrderCount = 0;
    let weekTotalPcs = 0;
    let monthTotalPcs = 0;

    cumulativeOrders.forEach(o => {
      const orderLine = (o.line || 'Line 2').trim().toLowerCase();
      if (orderLine !== lk) return;
      const ds = (o.dueDate || '').substring(0, 10);
      if (!ds.startsWith(validYM)) return;
      const qty = Number(o.quantity) || 0;
      monthTotalPcs += qty;
      const day = Number(ds.substring(8, 10));
      if (day >= startDay && day <= endDay) {
        weekOrderCount++;
        weekTotalPcs += qty;
      }
    });

    return {
      lineName,
      idx,
      hasOpenDay: openDaysCount > 0 ? 1 : 0,
      openDaysCount,
      weekOrderCount,
      weekTotalPcs,
      monthTotalPcs
    };
  });

  candidates.sort((a, b) => {
    if (a.hasOpenDay !== b.hasOpenDay) return b.hasOpenDay - a.hasOpenDay;
    if (a.weekOrderCount !== b.weekOrderCount) return a.weekOrderCount - b.weekOrderCount;
    if (a.weekTotalPcs !== b.weekTotalPcs) return a.weekTotalPcs - b.weekTotalPcs;
    if (a.openDaysCount !== b.openDaysCount) return b.openDaysCount - a.openDaysCount;
    if (a.monthTotalPcs !== b.monthTotalPcs) return a.monthTotalPcs - b.monthTotalPcs;
    return a.idx - b.idx;
  });

  return candidates[0].lineName;
}

/**
 * Picks a planned FG working date inside the requested (yearMonth, week 1..5)
 * for a given line, spreading multiple orders within the same week across open
 * working days on that line so capacity slots don't needlessly stack on one day.
 */
export function resolveWorkingDateForMonthWeek(
  yearMonth: string,
  week: number,
  line: string,
  occupiedByLine: Record<string, Set<string>>,
  weekSlotCounter: Record<string, number>,
  offDays: string[] = [],
  ovtConfigs?: OvertimeConfigsMap
): string {
  const { validYM, clampedWeek, candidateDays } = getWeekCandidateWorkingDays(
    yearMonth,
    week,
    offDays,
    ovtConfigs
  );

  const lineKey = (line || 'Line 1').trim().toLowerCase();
  if (!occupiedByLine[lineKey]) {
    occupiedByLine[lineKey] = new Set<string>();
  }

  const slotKey = `${lineKey}::${validYM}::W${clampedWeek}`;
  const usedInWeekCount = weekSlotCounter[slotKey] || 0;
  weekSlotCounter[slotKey] = usedInWeekCount + 1;

  // Prefer the first unoccupied working day within that week on that line
  const openDay = candidateDays.find(ds => !occupiedByLine[lineKey].has(ds));
  const chosenDate = openDay || candidateDays[usedInWeekCount % candidateDays.length];
  occupiedByLine[lineKey].add(chosenDate);

  return chosenDate;
}

export function resolveSimplePlanOrders(
  rows: SimplePlanRow[],
  options: {
    targetMonth: string;
    defaultStatus?: string;
    defaultLine?: string;
    existingOrders?: ProductionOrder[];
    offDays?: string[];
    ovtDays?: string[];
    ovtConfigs?: OvertimeConfigsMap;
    modelLeadTimes?: ModelLeadTimesMap;
    modelCatalogue?: ModelCatalogueItem[];
  }
): SimpleResolvedOrder[] {
  const {
    targetMonth,
    defaultStatus = 'Cutting',
    existingOrders = [],
    offDays = [],
    ovtDays = [],
    ovtConfigs,
    modelLeadTimes,
    modelCatalogue = []
  } = options;

  const todayStr = formatLocalDate(new Date());
  const occupiedByLine: Record<string, Set<string>> = {};

  existingOrders.forEach(o => {
    if (!o.dueDate) return;
    const lk = (o.line || 'Line 2').trim().toLowerCase();
    if (!occupiedByLine[lk]) occupiedByLine[lk] = new Set<string>();
    occupiedByLine[lk].add(o.dueDate.substring(0, 10));
  });

  const weekSlotCounter: Record<string, number> = {};
  const cumulativeOrders: ProductionOrder[] = [...existingOrders];
  const results: SimpleResolvedOrder[] = [];
  let globalCardIdx = 0;

  rows.forEach((row, sourceRowIdx) => {
    const explicitLine = normalizeSimpleLine(row.line, '');
    const isAutoLine = !explicitLine;
    const rowMonth = row.month && /^\d{4}-\d{2}$/.test(row.month) ? row.month : targetMonth;
    const matchedModel = findMatchingCatalogueModel(
      { styleCode: row.modelName, orderNumber: '' },
      modelCatalogue
    );

    const styleCode = matchedModel ? matchedModel.name : toUpperCase(row.modelName);
    const modelTags = getModelTags(styleCode, modelLeadTimes, modelCatalogue);
    const mergedTags = Array.from(new Set([...(row.tags || []), ...modelTags]));
    const isCmt = isCmtOrder(
      { styleCode, tags: mergedTags } as ProductionOrder,
      modelLeadTimes,
      modelCatalogue
    );

    const hasCatalogueTarget = Boolean(matchedModel?.targetQty && matchedModel.targetQty > 0);
    const unitTargetQty =
      row.pcsPerTargetOverride && row.pcsPerTargetOverride > 0
        ? row.pcsPerTargetOverride
        : hasCatalogueTarget
          ? matchedModel!.targetQty
          : 100;

    // Expand Target count into N individual PO cards (e.g. 2 -> [1, 1], 1.5 -> [1, 0.5])
    const rawCount = Math.max(0.1, Math.min(30, Number(row.targetCount) || 1));
    const wholeCards = Math.floor(rawCount);
    const remainder = Number((rawCount - wholeCards).toFixed(2));
    const cardFractions: number[] = [];
    for (let c = 0; c < wholeCards; c++) {
      cardFractions.push(1);
    }
    if (remainder >= 0.05) {
      cardFractions.push(remainder);
    }
    if (cardFractions.length === 0) {
      cardFractions.push(1);
    }

    const resolvedColor = row.color || (matchedModel?.colors?.length ? matchedModel.colors.join(', ') : undefined);
    const resolvedPrice = matchedModel?.price && matchedModel.price > 0 ? matchedModel.price : undefined;
    const resolvedStatus = isCmt ? 'Start' : defaultStatus;

    cardFractions.forEach((fraction, cardSubIdx) => {
      const assignedLine = isAutoLine
        ? chooseOptimalLineForWeek(
            rowMonth,
            row.week,
            cumulativeOrders,
            occupiedByLine,
            offDays,
            ovtConfigs
          )
        : explicitLine;

      const dueDate = resolveWorkingDateForMonthWeek(
        rowMonth,
        row.week,
        assignedLine,
        occupiedByLine,
        weekSlotCounter,
        offDays,
        ovtConfigs
      );

      const adjustedDue = getAdjustedDueDate(dueDate, offDays, ovtDays, ovtConfigs);
      const stageDates = calculateStageDueDates(
        adjustedDue,
        offDays,
        ovtDays,
        styleCode,
        modelLeadTimes,
        ovtConfigs
      );

      const orderNumber = toUpperCase(
        generateModelPONumber(styleCode, adjustedDue, cumulativeOrders, undefined, assignedLine)
      );

      const qty = Math.max(1, Math.round(unitTargetQty * fraction));

      const resolved: SimpleResolvedOrder = {
        orderNumber,
        styleCode,
        customer: row.customer !== undefined ? row.customer : '',
        quantity: qty,
        completedQty: 0,
        status: resolvedStatus,
        priority: 'Medium',
        tags: mergedTags,
        startDate: todayStr,
        originalDueDate: adjustedDue,
        dueDate: adjustedDue,
        cuttingDueDate: isCmt ? undefined : stageDates.cuttingDueDate,
        sewingDueDate: stageDates.sewingDueDate,
        line: assignedLine,
        ...(resolvedColor ? { color: resolvedColor } : {}),
        ...(resolvedPrice !== undefined ? { price: resolvedPrice } : {}),
        ...(row.notes ? { notes: row.notes } : {}),
        _rowIndex: globalCardIdx,
        _sourceRowIndex: sourceRowIdx,
        _cardNumberInRow: cardSubIdx + 1,
        _cardsInRow: cardFractions.length,
        _cardFraction: fraction,
        _unitTargetQty: unitTargetQty,
        _week: row.week,
        _month: rowMonth,
        _isCmt: isCmt,
        _matchedCatalogue: Boolean(matchedModel),
        _hasCatalogueTarget: hasCatalogueTarget,
        _autoLine: isAutoLine
      };

      cumulativeOrders.push({
        id: `preview-${globalCardIdx}-${orderNumber}`,
        orderNumber,
        styleCode,
        customer: resolved.customer || '',
        quantity: qty,
        completedQty: 0,
        status: resolvedStatus,
        dueDate: adjustedDue,
        startDate: todayStr,
        line: assignedLine,
        tags: mergedTags,
        history: []
      });

      results.push(resolved);
      globalCardIdx++;
    });
  });

  return results;
}

/**
 * Downloads a simplified 5-column weekly planning template (Model Name, Target, Line, Week, Buyer).
 * Leave Line empty to auto-optimize across both Line 1 and Line 2.
 */
export function downloadSimpleWeeklyTemplate(
  targetMonth?: string,
  modelCatalogue: ModelCatalogueItem[] = []
) {
  const sample1 = modelCatalogue[0]?.name || 'ZAINAB';
  const sample2 = modelCatalogue[1]?.name || 'HAFSAH';
  const sample3 = modelCatalogue[2]?.name || 'XENA';

  const wsData = [
    ['Model Name', 'Target', 'Line', 'Week', 'Buyer'],
    [sample1, 2, 'Line 1', 1, 'LGI'],
    [sample2, 1, 'Line 2', 2, 'LGI'],
    [sample3, 2, '', 3, 'LGI']
  ];

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(wsData);
  ws['!cols'] = [
    { wch: 24 }, // Model Name
    { wch: 12 }, // Target (Cards)
    { wch: 14 }, // Line
    { wch: 12 }, // Week
    { wch: 18 }  // Buyer
  ];

  const sheetTitle = targetMonth && /^\d{4}-\d{2}$/.test(targetMonth)
    ? `Plan ${targetMonth}`
    : 'Simple Weekly Plan';
  XLSX.utils.book_append_sheet(wb, ws, sheetTitle);
  const fileSuffix = targetMonth && /^\d{4}-\d{2}$/.test(targetMonth) ? `_${targetMonth}` : '';
  XLSX.writeFile(wb, `Simple_Weekly_Model_Plan${fileSuffix}.xlsx`);
}

/**
 * Exports current orders to Excel with Master List, Kanban Board Lane View, and Lead Time duration analytics sheets.
 */
export function exportOrdersToExcel(
  orders: ProductionOrder[],
  processes: string[] = ['Cutting', 'Sewing', 'Finish Good'],
  offDays: string[] = [],
  ovtDays: string[] = []
) {
  // Define inner lifecycle calculator matching LifecycleReport.tsx perfectly
  const SIMULATED_TODAY = new Date();

  function calculateOrderLifecycle(order: ProductionOrder) {
    const sortedHistory = [...order.history].sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
    
    let createdDate: string | null = order.startDate ? new Date(order.startDate).toISOString() : null;
    let cuttingDate: string | null = null;
    let sewingDate: string | null = null;
    let finishGoodDate: string | null = null;
    
    const isCmt = isCmtOrder(order);

    sortedHistory.forEach(h => {
      const ts = h.timestamp;
      const toStatusNorm = h.toStatus.toLowerCase();
      
      if (!isCmt && toStatusNorm.includes('cut') && !cuttingDate) {
        cuttingDate = ts;
      }
      if (toStatusNorm.includes('sew') && !sewingDate) {
        sewingDate = ts;
      }
      if ((toStatusNorm.includes('finish') || toStatusNorm.includes('good') || toStatusNorm.includes('done') || toStatusNorm.includes('complete')) && !finishGoodDate) {
        finishGoodDate = ts;
      }
    });

    if (!isCmt && !cuttingDate && (order.status === 'Cutting' || order.status === 'Sewing' || order.status === 'Finish Good')) {
      cuttingDate = order.startDate ? new Date(order.startDate + 'T08:00:00.000Z').toISOString() : null;
    }
    if (!isCmt && cuttingDate && !sewingDate && (order.status === 'Sewing' || order.status === 'Finish Good')) {
      sewingDate = order.startDate ? new Date(new Date(order.startDate).getTime() + 2 * 24 * 60 * 60 * 1000).toISOString() : null;
    }
    if (isCmt && !sewingDate && (order.status === 'Sewing' || order.status === 'Finish Good')) {
      sewingDate = order.startDate ? new Date(order.startDate + 'T08:00:00.000Z').toISOString() : null;
    }
    if (sewingDate && !finishGoodDate && order.status === 'Finish Good') {
      finishGoodDate = order.dueDate ? new Date(order.dueDate + 'T17:00:00.000Z').toISOString() : new Date().toISOString();
    }

    // Explicit manual overrides
    if (!isCmt && order.actualCuttingStart) {
      cuttingDate = order.actualCuttingStart.includes('T')
        ? order.actualCuttingStart
        : new Date(order.actualCuttingStart + 'T08:00:00.000Z').toISOString();
    }
    if (order.actualSewingStart) {
      sewingDate = order.actualSewingStart.includes('T')
        ? order.actualSewingStart
        : new Date(order.actualSewingStart + 'T08:00:00.000Z').toISOString();
    }
    if (order.actualFGFinishDate) {
      finishGoodDate = order.actualFGFinishDate.includes('T')
        ? order.actualFGFinishDate
        : new Date(order.actualFGFinishDate + 'T17:00:00.000Z').toISOString();
    }

    if (!createdDate && cuttingDate) {
      createdDate = cuttingDate;
    }

    const nowTime = SIMULATED_TODAY.getTime();

    let cuttingDurationMs = 0;
    if (!isCmt && cuttingDate) {
      const start = new Date(cuttingDate).getTime();
      const end = sewingDate ? new Date(sewingDate).getTime() : nowTime;
      cuttingDurationMs = calculateWorkingMs(start, end, offDays, ovtDays);
    }

    let sewingDurationMs = 0;
    if (sewingDate) {
      const start = new Date(sewingDate).getTime();
      const end = finishGoodDate ? new Date(finishGoodDate).getTime() : nowTime;
      sewingDurationMs = calculateWorkingMs(start, end, offDays, ovtDays);
    }

    let totalLeadTimeMs = 0;
    const totalStartStr = isCmt ? (sewingDate || createdDate) : cuttingDate;
    if (totalStartStr) {
      const start = new Date(totalStartStr).getTime();
      const end = finishGoodDate ? new Date(finishGoodDate).getTime() : nowTime;
      totalLeadTimeMs = calculateWorkingMs(start, end, offDays, ovtDays);
    }

    return {
      orderNumber: toUpperCase(order.orderNumber),
      styleCode: toUpperCase(order.styleCode),
      customer: order.customer,
      quantity: order.quantity,
      completedQty: order.completedQty,
      status: order.status,
      priority: order.priority,
      line: order.line || 'Line 2',
      createdDate,
      cuttingDate,
      sewingDate,
      finishGoodDate,
      cuttingDurationMs,
      sewingDurationMs,
      totalLeadTimeMs
    };
  }

  function formatDurationHoursAndDays(ms: number): string {
    if (ms <= 0) return '0 hrs';
    const totalHours = ms / (1000 * 60 * 60);
    if (totalHours < 24) {
      return `${Math.round(totalHours)} hrs`;
    }
    const days = Math.floor(totalHours / 24);
    const remainingHours = Math.round(totalHours % 24);
    return remainingHours > 0 ? `${days}d ${remainingHours}h` : `${days}d`;
  }

  function formatDateTimeText(isoString: string | null): string {
    if (!isoString) return '--';
    const d = new Date(isoString);
    if (isNaN(d.getTime())) return '--';
    return d.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    });
  }

  const wb = XLSX.utils.book_new();

  // ==========================================
  // SHEET 1: Master List
  // ==========================================
  const wsData1 = [
    [
      'Order Number', 
      'Style Code', 
      'Customer', 
      'Quantity', 
      'Completed Qty', 
      'Status', 
      'Priority', 
      'Start Date', 
      'Cutting Due Date',
      'Sewing Due Date',
      'Due Date', 
      'Line',
      'Notes'
    ],
    ...orders.map(o => {
      const dates = calculateStageDueDates(o.dueDate);
      const isCmt = isCmtOrder(o);
      return [
        toUpperCase(o.orderNumber),
        toUpperCase(o.styleCode),
        o.customer,
        o.quantity,
        o.completedQty,
        o.status,
        o.priority,
        o.startDate,
        isCmt ? 'CMT (Skip)' : (o.cuttingDueDate || dates.cuttingDueDate),
        o.sewingDueDate || dates.sewingDueDate,
        o.dueDate,
        o.line || 'Line 2',
        o.notes || ''
      ];
    })
  ];

  const ws1 = XLSX.utils.aoa_to_sheet(wsData1);
  ws1['!cols'] = [
    { wch: 15 },
    { wch: 20 },
    { wch: 18 },
    { wch: 10 },
    { wch: 14 },
    { wch: 12 },
    { wch: 10 },
    { wch: 12 },
    { wch: 16 },
    { wch: 16 },
    { wch: 12 },
    { wch: 12 },
    { wch: 35 }
  ];
  XLSX.utils.book_append_sheet(wb, ws1, 'Orders Master List');


  // ==========================================
  // SHEET 2: Kanban Board Lane Layout
  // ==========================================
  const ordersByStatus: Record<string, ProductionOrder[]> = {};
  processes.forEach(p => {
    ordersByStatus[p] = orders.filter(o => o.status === p);
  });
  
  // Backwards-compatible custom-added process categories
  orders.forEach(o => {
    if (!processes.includes(o.status)) {
      if (!ordersByStatus[o.status]) ordersByStatus[o.status] = [];
      ordersByStatus[o.status].push(o);
    }
  });

  const activeStatuses = [...processes];
  Object.keys(ordersByStatus).forEach(status => {
    if (!activeStatuses.includes(status)) {
      activeStatuses.push(status);
    }
  });

  const rowData2: any[][] = [];
  rowData2[0] = ['PRODUCTION ORDER KANBAN BOARD'];
  rowData2[1] = [`Exported: ${new Date().toLocaleDateString()} at ${new Date().toLocaleTimeString('en-US', { hour12: false })}`];
  rowData2[2] = []; // blank spacer

  // Lane Headers in row index 3
  activeStatuses.forEach((status, sIdx) => {
    const colStart = sIdx * 3;
    rowData2[3] = rowData2[3] || [];
    rowData2[3][colStart] = `--- ${status.toUpperCase()} ---`;
    rowData2[3][colStart + 1] = `(${ordersByStatus[status]?.length || 0} Orders)`;
  });

  rowData2[4] = []; // Blank separator

  const maxOrdersInLane = Math.max(...activeStatuses.map(st => ordersByStatus[st]?.length || 0));
  const CARD_SPAN_HEIGHT = 6; // Rows per card

  for (let cardIdx = 0; cardIdx < maxOrdersInLane; cardIdx++) {
    // Scaffold row heights inside rowData2
    for (let r = 0; r < CARD_SPAN_HEIGHT; r++) {
      const targetRow = 5 + cardIdx * CARD_SPAN_HEIGHT + r;
      if (!rowData2[targetRow]) {
        rowData2[targetRow] = [];
      }
    }

    activeStatuses.forEach((status, sIdx) => {
      const colStart = sIdx * 3;
      const order = ordersByStatus[status]?.[cardIdx];
      if (order) {
        const rStart = 5 + cardIdx * CARD_SPAN_HEIGHT;
        rowData2[rStart][colStart] = `PO: ${toUpperCase(order.orderNumber)}`;
        rowData2[rStart][colStart + 1] = `Priority: ${order.priority}`;
        
        rowData2[rStart + 1][colStart] = `Style: ${toUpperCase(order.styleCode)}`;
        rowData2[rStart + 1][colStart + 1] = `Client: ${order.customer}`;

        rowData2[rStart + 2][colStart] = `Qty: ${order.completedQty} / ${order.quantity}`;
        const completionRate = order.quantity > 0 ? Math.round((order.completedQty / order.quantity) * 100) : 0;
        rowData2[rStart + 2][colStart + 1] = `Prog: ${completionRate}%`;

        rowData2[rStart + 3][colStart] = `Due: ${order.dueDate}`;
        rowData2[rStart + 3][colStart + 1] = `Start: ${order.startDate || '--'}`;

        rowData2[rStart + 4][colStart] = order.notes ? `Note: ${order.notes}` : '';
        rowData2[rStart + 4][colStart + 1] = '';

        rowData2[rStart + 5][colStart] = '==================================';
        rowData2[rStart + 5][colStart + 1] = '==================================';
      }
    });
  }

  const ws2 = XLSX.utils.aoa_to_sheet(rowData2);
  const colsWidths2: any[] = [];
  activeStatuses.forEach((_, sIdx) => {
    colsWidths2[sIdx * 3] = { wch: 20 };
    colsWidths2[sIdx * 3 + 1] = { wch: 20 };
    colsWidths2[sIdx * 3 + 2] = { wch: 4 }; // Lane spacer width
  });
  ws2['!cols'] = colsWidths2;
  XLSX.utils.book_append_sheet(wb, ws2, 'Kanban Board View');


  // ==========================================
  // SHEET 3: Lead Time & Workstation Report
  // ==========================================
  const lifecycles = orders.map(order => calculateOrderLifecycle(order));

  // Compute stat summaries similar to LifecycleReport component
  const cuttingTimes = lifecycles.filter(l => l.cuttingDate !== null).map(l => l.cuttingDurationMs);
  const sewingTimes = lifecycles.filter(l => l.sewingDate !== null).map(l => l.sewingDurationMs);
  const completedLeadTimes = lifecycles.filter(l => l.finishGoodDate !== null).map(l => l.totalLeadTimeMs);

  const avgCuttingMs = cuttingTimes.length ? cuttingTimes.reduce((a, b) => a + b, 0) / cuttingTimes.length : 0;
  const avgSewingMs = sewingTimes.length ? sewingTimes.reduce((a, b) => a + b, 0) / sewingTimes.length : 0;
  const avgTotalLeadTimeMs = completedLeadTimes.length ? completedLeadTimes.reduce((a, b) => a + b, 0) / completedLeadTimes.length : 0;

  // Fastest Style
  const uniqueStyles = Array.from(new Set(lifecycles.map(l => l.styleCode)));
  let fastestStyle = 'N/A';
  let minStyleLeadTime = Infinity;
  uniqueStyles.forEach(style => {
    const styleFinished = lifecycles.filter(l => l.styleCode === style && l.finishGoodDate !== null);
    if (styleFinished.length > 0) {
      const avgStyleTime = styleFinished.reduce((sum, item) => sum + item.totalLeadTimeMs, 0) / styleFinished.length;
      if (avgStyleTime < minStyleLeadTime) {
        minStyleLeadTime = avgStyleTime;
        fastestStyle = style;
      }
    }
  });
  const fastestStyleText = fastestStyle === 'N/A' ? 'N/A' : `${fastestStyle} (${formatDurationHoursAndDays(minStyleLeadTime)})`;

  const rowData3: any[][] = [];
  rowData3[0] = ['LEAD TIME & WORKSTATION ANALYSIS DASHBOARD'];
  rowData3[1] = [`Generated: ${new Date().toLocaleDateString()}`];
  rowData3[2] = [];

  // Summary Widgets Block
  rowData3[3] = ['KEY WORKSTATION PERFORMANCE SUMMARY', '', 'OVERVIEW FACTORY METRICS', ''];
  rowData3[4] = ['Avg Cutting Station Stay Duration', formatDurationHoursAndDays(avgCuttingMs), 'Total Tracked Lots', lifecycles.length];
  rowData3[5] = ['Avg Sewing Station Stay Duration', formatDurationHoursAndDays(avgSewingMs), 'Lots Fully Completed (FG)', completedLeadTimes.length];
  rowData3[6] = ['Avg End-to-End Factory Lead Time', formatDurationHoursAndDays(avgTotalLeadTimeMs), 'Fastest Turnaround Style Line', fastestStyleText];
  rowData3[7] = [];
  rowData3[8] = []; // Spacer row

  // Data Section Headers
  rowData3[9] = [
    'Order Number',
    'Style Code',
    'Customer',
    'Priority',
    'Line',
    'Quantity',
    'Current Status',
    'Production Start Time',
    'Cutting Departure Time',
    'Sewing Departure Time',
    'Completed (FG) Time',
    'Cutting Stay (Hours)',
    'Cutting Stay (Formatted)',
    'Sewing Stay (Hours)',
    'Sewing Stay (Formatted)',
    'Total Lead Time (Hours)',
    'Total Lead Time (Formatted)'
  ];

  lifecycles.forEach((l, idx) => {
    const cuttingHours = l.cuttingDate ? Number((l.cuttingDurationMs / (1000 * 60 * 60)).toFixed(1)) : 0;
    const sewingHours = l.sewingDate ? Number((l.sewingDurationMs / (1000 * 60 * 60)).toFixed(1)) : 0;
    const totalHours = (l.createdDate && l.finishGoodDate) ? Number((l.totalLeadTimeMs / (1000 * 60 * 60)).toFixed(1)) : 0;

    rowData3[10 + idx] = [
      l.orderNumber,
      l.styleCode,
      l.customer,
      l.priority,
      l.line || 'Line 2',
      l.quantity,
      l.status,
      formatDateTimeText(l.createdDate),
      l.cuttingDate ? formatDateTimeText(l.cuttingDate) : 'CMT / --',
      formatDateTimeText(l.sewingDate),
      formatDateTimeText(l.finishGoodDate),
      l.cuttingDate ? cuttingHours : 'N/A',
      l.cuttingDate ? formatDurationHoursAndDays(l.cuttingDurationMs) : 'N/A',
      l.sewingDate ? sewingHours : 'N/A',
      l.sewingDate ? formatDurationHoursAndDays(l.sewingDurationMs) : 'N/A',
      l.finishGoodDate ? totalHours : 'N/A',
      l.finishGoodDate ? formatDurationHoursAndDays(l.totalLeadTimeMs) : 'In-Progress'
    ];
  });

  const ws3 = XLSX.utils.aoa_to_sheet(rowData3);
  ws3['!cols'] = [
    { wch: 15 }, // PO
    { wch: 20 }, // Style Code
    { wch: 18 }, // Customer
    { wch: 10 }, // Priority
    { wch: 12 }, // Line
    { wch: 10 }, // Quantity
    { wch: 15 }, // Current Status
    { wch: 20 }, // Start Time
    { wch: 20 }, // Cutting Start
    { wch: 20 }, // Sewing Start
    { wch: 20 }, // Completion
    { wch: 20 }, // Cutting Stay Hours
    { wch: 22 }, // Cutting stay formated
    { wch: 20 }, // Sewing Stay Hours
    { wch: 22 }, // Sewing stay formated
    { wch: 22 }, // Total lead stay Hours
    { wch: 26 }  // Total lead formated
  ];
  XLSX.utils.book_append_sheet(wb, ws3, 'Lead Time Report');

  // ==========================================
  // SHEET 4: Early & Late Delivery Report
  // ==========================================
  const rowData4: any[][] = [];
  rowData4[0] = ['DELIVERY COMPLIANCE & SCHEDULE VARIANCE ANALYSIS'];
  rowData4[1] = [`Report Date: ${new Date().toLocaleDateString()} (System Today: ${formatLocalDate(new Date())})`];
  rowData4[2] = [];

  // Categorize compliance statuses and counts
  let completedEarlyCount = 0;
  let completedOnTimeCount = 0;
  let completedLateCount = 0;
  let activeOnTrackCount = 0;
  let activeOverdueCount = 0;
  let totalVarianceCompletedDays = 0;
  let maxCompletedDelay = 0;
  let maxActiveDelay = 0;

  const complianceDetails = orders.map(o => {
    const dates = calculateStageDueDates(o.dueDate);
    const lc = calculateOrderLifecycle(o);
    
    // Determine Actual/Simulated Compare Date
    const isCompleted = o.status === 'Finish Good';
    const compareDateStr = o.actualFGFinishDate || (isCompleted 
      ? (lc.finishGoodDate ? lc.finishGoodDate.split('T')[0] : o.dueDate) 
      : formatLocalDate(new Date())); // System Today
    
    let classification = '';
    let varianceDays = 0;
    
    if (o.dueDate) {
      const dueVal = parseLocalDate(o.dueDate);
      const compVal = parseLocalDate(compareDateStr);
      const diffMs = compVal.getTime() - dueVal.getTime();
      varianceDays = Math.round(diffMs / (1000 * 60 * 60 * 24));
      
      if (isCompleted) {
        if (varianceDays < 0) {
          classification = 'Completed Early';
          completedEarlyCount++;
          totalVarianceCompletedDays += varianceDays;
        } else if (varianceDays === 0) {
          classification = 'Completed On-Time';
          completedOnTimeCount++;
        } else {
          classification = 'Completed Late';
          completedLateCount++;
          totalVarianceCompletedDays += varianceDays;
          if (varianceDays > maxCompletedDelay) maxCompletedDelay = varianceDays;
        }
      } else {
        if (varianceDays > 0) {
          classification = 'In-Progress: Overdue';
          activeOverdueCount++;
          if (varianceDays > maxActiveDelay) maxActiveDelay = varianceDays;
        } else {
          classification = 'In-Progress: On Track';
          activeOnTrackCount++;
        }
      }
    } else {
      classification = 'No Due Date Configured';
    }

    return {
      orderNumber: toUpperCase(o.orderNumber),
      styleCode: toUpperCase(o.styleCode),
      customer: o.customer,
      priority: o.priority,
      status: o.status,
      dueDate: o.dueDate || 'N/A',
      compareDateStr,
      classification,
      varianceDays,
      isCompleted
    };
  });

  const completedCount = completedEarlyCount + completedOnTimeCount + completedLateCount;
  const avgCompletedVariance = completedCount > 0 ? (totalVarianceCompletedDays / completedCount).toFixed(1) : '0';

  // Summary KPI Cards for Sheet 4
  rowData4[3] = ['METRIC OVERVIEW', 'VALUE', 'CLASSIFICATION STATS', 'COUNT'];
  rowData4[4] = ['Total Completed Batches', completedCount, 'Completed Early', completedEarlyCount];
  rowData4[5] = ['Average Completed Variance (Days)', `${avgCompletedVariance} days`, 'Completed On-Time', completedOnTimeCount];
  rowData4[6] = ['Max Delay in Completed (Days)', `${maxCompletedDelay} days`, 'Completed Late (Delayed)', completedLateCount];
  rowData4[7] = ['Max Overdue Active (Days)', `${maxActiveDelay} days`, 'Active / In-Progress On-Track', activeOnTrackCount];
  rowData4[8] = ['Overall Schedule Compliance Rate', completedCount > 0 ? `${Math.round(((completedEarlyCount + completedOnTimeCount) / completedCount) * 100)}%` : '100%', 'Active / In-Progress Overdue', activeOverdueCount];
  rowData4[9] = [];
  rowData4[10] = [];

  // Table headers
  rowData4[11] = [
    'Order Number',
    'Style Code',
    'Customer',
    'Priority',
    'Current Stage',
    'Due Date',
    'Actual Finish or Current Date',
    'Schedule Status',
    'Variance (Days)',
    'Detailed Status Label'
  ];

  complianceDetails.forEach((cd, idx) => {
    let statusLabel = '';
    if (cd.isCompleted) {
      if (cd.varianceDays < 0) {
        statusLabel = `FINISHED EARLY BY ${Math.abs(cd.varianceDays)} DAYS`;
      } else if (cd.varianceDays === 0) {
        statusLabel = 'FINISHED EXACTLY ON-TIME';
      } else {
        statusLabel = `DELIVERED LATE BY ${cd.varianceDays} DAYS`;
      }
    } else {
      if (cd.varianceDays > 0) {
        statusLabel = `OVERDUE BY ${cd.varianceDays} DAYS`;
      } else {
        statusLabel = `${Math.abs(cd.varianceDays)} DAYS REMAINING UNTIL DEADLINE`;
      }
    }

    rowData4[12 + idx] = [
      cd.orderNumber,
      cd.styleCode,
      cd.customer,
      cd.priority,
      cd.status,
      cd.dueDate,
      cd.compareDateStr,
      cd.classification,
      cd.varianceDays,
      statusLabel
    ];
  });

  const ws4 = XLSX.utils.aoa_to_sheet(rowData4);
  ws4['!cols'] = [
    { wch: 15 }, // PO
    { wch: 20 }, // Style
    { wch: 18 }, // Customer
    { wch: 10 }, // Priority
    { wch: 15 }, // Stage
    { wch: 12 }, // Due Date
    { wch: 28 }, // Actual/Compare Date
    { wch: 25 }, // Classification
    { wch: 16 }, // Variance
    { wch: 45 }  // status text
  ];
  XLSX.utils.book_append_sheet(wb, ws4, 'Early vs Late Report');

  // ==========================================
  // SHEET 5: Plan vs Actual Progress (Cutting & Sewing)
  // ==========================================
  const rowData5: any[][] = [];
  rowData5[0] = ['PLANNED VS ACTUAL PROGRESS COMPARISON ANALYSIS (CUTTING & SEWING)'];
  rowData5[1] = [`Report Date: ${new Date().toLocaleDateString()} (System Today: ${formatLocalDate(new Date())})`];
  rowData5[2] = [];

  // Categorize cutting/sewing completion and delay stats
  let cuttingOnTime = 0;
  let cuttingLate = 0;
  let cuttingActiveOnTrack = 0;
  let cuttingActiveOverdue = 0;

  let sewingOnTime = 0;
  let sewingLate = 0;
  let sewingActiveOnTrack = 0;
  let sewingActiveOverdue = 0;
  let sewingNotStarted = 0;

  const progressDetails = orders.map(o => {
    const dates = calculateStageDueDates(o.dueDate);
    const l = calculateOrderLifecycle(o);
    const isCmt = isCmtOrder(o);

    const planCutFinishStr = isCmt ? 'CMT (Skip)' : (o.cuttingDueDate || dates.cuttingDueDate);
    const planSewFinishStr = o.sewingDueDate || dates.sewingDueDate;

    const hasStartedCutting = !isCmt && (!!o.actualCuttingStart || l.cuttingDate !== null);
    const hasFinishedCutting = !isCmt && (!!o.actualSewingStart || (l.sewingDate !== null)); // entered sewing means cutting is finished

    const hasStartedSewing = !!o.actualSewingStart || (l.sewingDate !== null);
    const hasFinishedSewing = !!o.actualFGFinishDate || (l.finishGoodDate !== null); // entered finish good means sewing is finished

    // --- Cutting Analysis ---
    let cutActualFinishStr = '';
    let cutStatus = '';
    let cutVarianceDays = 0;

    if (isCmt) {
      cutStatus = 'CMT (Buyer Cut - Skipped)';
      cutVarianceDays = 0;
    } else if (hasFinishedCutting && (o.actualSewingStart || l.sewingDate)) {
      cutActualFinishStr = o.actualSewingStart || l.sewingDate!.split('T')[0];
      const planVal = parseLocalDate(planCutFinishStr);
      const actVal = parseLocalDate(cutActualFinishStr);
      const diff = actVal.getTime() - planVal.getTime();
      cutVarianceDays = Math.round(diff / (1000 * 60 * 60 * 24));
      
      if (cutVarianceDays <= 0) {
        cutStatus = 'Cutting Completed: On Track/Early';
        cuttingOnTime++;
      } else {
        cutStatus = 'Cutting Completed: Delayed';
        cuttingLate++;
      }
    } else if (hasStartedCutting) {
      // Still in cutting
      cutActualFinishStr = formatLocalDate(new Date()); // System Today
      const planVal = parseLocalDate(planCutFinishStr);
      const actVal = parseLocalDate(cutActualFinishStr);
      const diff = actVal.getTime() - planVal.getTime();
      cutVarianceDays = Math.round(diff / (1000 * 60 * 60 * 24));

      if (cutVarianceDays <= 0) {
        cutStatus = 'Cutting In-Progress: On Track';
        cuttingActiveOnTrack++;
      } else {
        cutStatus = 'Cutting In-Progress: Overdue';
        cuttingActiveOverdue++;
      }
    } else {
      cutStatus = 'Cutting Not Started';
      cutVarianceDays = 0;
    }

    // --- Sewing Analysis ---
    let sewActualFinishStr = '';
    let sewStatus = '';
    let sewVarianceDays = 0;

    if (hasFinishedSewing && (o.actualFGFinishDate || l.finishGoodDate)) {
      sewActualFinishStr = o.actualFGFinishDate || l.finishGoodDate!.split('T')[0];
      const planVal = parseLocalDate(planSewFinishStr);
      const actVal = parseLocalDate(sewActualFinishStr);
      const diff = actVal.getTime() - planVal.getTime();
      sewVarianceDays = Math.round(diff / (1000 * 60 * 60 * 24));

      if (sewVarianceDays <= 0) {
        sewStatus = 'Sewing Completed: On Track/Early';
        sewingOnTime++;
      } else {
        sewStatus = 'Sewing Completed: Delayed';
        sewingLate++;
      }
    } else if (hasStartedSewing && (o.actualSewingStart || l.sewingDate)) {
      // In sewing
      sewActualFinishStr = formatLocalDate(new Date()); // System Today
      const planVal = parseLocalDate(planSewFinishStr);
      const actVal = parseLocalDate(sewActualFinishStr);
      const diff = actVal.getTime() - planVal.getTime();
      sewVarianceDays = Math.round(diff / (1000 * 60 * 60 * 24));

      if (sewVarianceDays <= 0) {
        sewStatus = 'Sewing In-Progress: On Track';
        sewingActiveOnTrack++;
      } else {
        sewStatus = 'Sewing In-Progress: Overdue';
        sewingActiveOverdue++;
      }
    } else {
      sewStatus = isCmt ? 'Sewing Pending (Waiting Panels)' : 'Sewing Pending (In Cutting)';
      sewingNotStarted++;
      sewVarianceDays = 0;
    }

    return {
      orderNumber: toUpperCase(o.orderNumber),
      styleCode: toUpperCase(o.styleCode),
      customer: o.customer,
      priority: o.priority,
      quantity: o.quantity,
      status: o.status,
      planStart: o.startDate || 'N/A',
      planCutFinish: planCutFinishStr,
      planSewFinish: planSewFinishStr,
      planFGFinish: o.dueDate,
      actualCutStart: isCmt ? 'CMT (Skip)' : (o.actualCuttingStart || (l.cuttingDate ? l.cuttingDate.split('T')[0] : 'N/A')),
      actualCutFinish: isCmt ? 'CMT (Skip)' : (o.actualSewingStart || (hasFinishedCutting && l.sewingDate ? l.sewingDate.split('T')[0] : (hasStartedCutting ? 'In-Progress' : 'N/A'))),
      cutStatus,
      cutVarianceDays,
      actualSewStart: o.actualSewingStart || (l.sewingDate ? l.sewingDate.split('T')[0] : 'N/A'),
      actualSewFinish: o.actualFGFinishDate || (hasFinishedSewing && l.finishGoodDate ? l.finishGoodDate.split('T')[0] : (hasStartedSewing ? 'In-Progress' : 'N/A')),
      sewStatus,
      sewVarianceDays
    };
  });

  const nonCmtCuttingTrackedCount = orders.filter(o => !isCmtOrder(o)).length;

  // KPI block summary cards layout
  rowData5[3] = ['CUTTING PROGRESS METRICS', 'COUNT', 'SEWING PROGRESS METRICS', 'COUNT'];
  rowData5[4] = ['Cutting On-Time / Early (Finished)', cuttingOnTime, 'Sewing On-Time / Early (Finished)', sewingOnTime];
  rowData5[5] = ['Cutting Delayed (Finished)', cuttingLate, 'Sewing Delayed (Finished)', sewingLate];
  rowData5[6] = ['Cutting Active (On Track)', cuttingActiveOnTrack, 'Sewing Active (On Track)', sewingActiveOnTrack];
  rowData5[7] = ['Cutting Active (Overdue)', cuttingActiveOverdue, 'Sewing Active (Overdue)', sewingActiveOverdue];
  rowData5[8] = ['Cutting Total Tracked (excl. CMT)', nonCmtCuttingTrackedCount, 'Sewing Pending / Not Started', sewingNotStarted];
  rowData5[9] = [];
  rowData5[10] = [];

  // Table header labels
  rowData5[11] = [
    'Order Number',
    'Style Code',
    'Customer',
    'Priority',
    'Quantity',
    'Current Stage',
    'Planned Start Date',
    'Planned Cutting End',
    'Actual Cutting Start',
    'Actual Cutting End',
    'Cutting Variance (Days)',
    'Cutting Stage Status',
    'Planned Sewing End',
    'Actual Sewing Start',
    'Actual Sewing End',
    'Sewing Variance (Days)',
    'Sewing Stage Status',
    'Final Due Date (FG)'
  ];

  progressDetails.forEach((pd, idx) => {
    let cutVarLabel = pd.cutVarianceDays === 0 ? '0' : (pd.cutVarianceDays > 0 ? `+${pd.cutVarianceDays}` : `${pd.cutVarianceDays}`);
    let sewVarLabel = pd.sewVarianceDays === 0 ? '0' : (pd.sewVarianceDays > 0 ? `+${pd.sewVarianceDays}` : `${pd.sewVarianceDays}`);

    rowData5[12 + idx] = [
      pd.orderNumber,
      pd.styleCode,
      pd.customer,
      pd.priority,
      pd.quantity,
      pd.status,
      pd.planStart,
      pd.planCutFinish,
      pd.actualCutStart,
      pd.actualCutFinish,
      pd.actualCutFinish === 'N/A' || pd.actualCutFinish === 'In-Progress' && !pd.actualCutStart ? 'N/A' : cutVarLabel,
      pd.cutStatus,
      pd.planSewFinish,
      pd.actualSewStart,
      pd.actualSewFinish,
      pd.actualSewFinish === 'N/A' || pd.actualSewFinish === 'In-Progress' && !pd.actualSewStart ? 'N/A' : sewVarLabel,
      pd.sewStatus,
      pd.planFGFinish
    ];
  });

  const ws5 = XLSX.utils.aoa_to_sheet(rowData5);
  ws5['!cols'] = [
    { wch: 15 }, // PO
    { wch: 18 }, // Style
    { wch: 18 }, // Customer
    { wch: 10 }, // Priority
    { wch: 10 }, // Qty
    { wch: 15 }, // Stage
    { wch: 18 }, // Plan Start
    { wch: 20 }, // Plan Cutting End
    { wch: 20 }, // Actual Cutting Start
    { wch: 20 }, // Actual Cutting End
    { wch: 22 }, // Cutting Variance (Days)
    { wch: 30 }, // Cutting Stage Status
    { wch: 20 }, // Plan Sewing End
    { wch: 20 }, // Actual Sewing Start
    { wch: 20 }, // Actual Sewing End
    { wch: 22 }, // Sewing Variance (Days)
    { wch: 30 }, // Sewing Stage Status
    { wch: 20 }  // Final Due Date
  ];
  XLSX.utils.book_append_sheet(wb, ws5, 'Plan vs Actual Progress');

  // Trigger spreadsheet file write/download
  const datestamp = new Date().toISOString().split('T')[0];
  XLSX.writeFile(wb, `Factory_Production_Schedule_Report_${datestamp}.xlsx`);
}

/**
 * Helper to generate an 8-column Plan vs Actual Worksheet for a specific month
 * Headers: HARI | TANGGAL | PLAN LINE 1 | AKTUAL [STAGE] | PLAN LINE 2 | AKTUAL [STAGE] | PLAN LINE 3 | AKTUAL [STAGE]
 */
export function generatePlanVsActualSheet(
  orders: ProductionOrder[],
  year: number,
  month: number, // 0-indexed: 0 = Jan, 1 = Feb, etc.
  stage: 'cutting' | 'sewing' | 'fg' = 'fg',
  offDays: string[] = [],
  ovtDays: string[] = [],
  occupancySummary?: any
): XLSX.WorkSheet {
  const monthNames = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ];

  const actualHeader = stage === 'cutting' 
    ? 'AKTUAL CUTTING' 
    : stage === 'sewing' 
    ? 'AKTUAL SEWING' 
    : 'AKTUAL FINISH GOODS';

  const aoa: any[][] = [];

  // Line Workdays Occupancy Summary Banner for Schedule Export Report
  if (occupancySummary && typeof occupancySummary.totalWorkingDays === 'number') {
    const l1Status = occupancySummary.line1Empty === 0 ? 'Full (0 open)' : `${occupancySummary.line1Empty} Days Open`;
    const l2Status = occupancySummary.line2Empty === 0 ? 'Full (0 open)' : `${occupancySummary.line2Empty} Days Open`;
    const l3Empty = typeof occupancySummary.line3Empty === 'number' ? occupancySummary.line3Empty : occupancySummary.totalWorkingDays;
    const l3Occupied = typeof occupancySummary.line3Occupied === 'number' ? occupancySummary.line3Occupied : 0;
    const l3LoadPct = typeof occupancySummary.line3LoadPct === 'number' ? occupancySummary.line3LoadPct : 0;
    const l3Status = l3Empty === 0 ? 'Full (0 open)' : `${l3Empty} Days Open`;
    const combStatus = occupancySummary.totalEmpty === 0 ? 'Full (0 open)' : `${occupancySummary.totalEmpty} Slots Open`;

    aoa.push(['LINE WORKDAYS OCCUPANCY SUMMARY', `${monthNames[month]} ${year}`, `Total Workdays: ${occupancySummary.totalWorkingDays} days`, '', 'BASIS: FG DUE DATE', '']);
    aoa.push([
      `Based on ${occupancySummary.totalWorkingDays} effective manufacturing workdays per line (Mon-Fri & planned overtime, holidays & off-days excluded) • Can't Deliver = 0, unless moved to next month = still occupies`,
      '', '', '', '', ''
    ]);
    aoa.push(['SECTION / LINE', 'STATUS', 'OCCUPIED DAYS', 'EMPTY DAYS', 'OCCUPANCY LOAD', 'CAPACITY (DAYS)']);
    aoa.push([
      'Line 1',
      l1Status,
      `${occupancySummary.line1Occupied} / ${occupancySummary.totalWorkingDays}`,
      `${occupancySummary.line1Empty} days left`,
      `${occupancySummary.line1LoadPct}%`,
      `${occupancySummary.totalWorkingDays} days`
    ]);
    aoa.push([
      'Line 2',
      l2Status,
      `${occupancySummary.line2Occupied} / ${occupancySummary.totalWorkingDays}`,
      `${occupancySummary.line2Empty} days left`,
      `${occupancySummary.line2LoadPct}%`,
      `${occupancySummary.totalWorkingDays} days`
    ]);
    aoa.push([
      'Line 3',
      l3Status,
      `${l3Occupied} / ${occupancySummary.totalWorkingDays}`,
      `${l3Empty} days left`,
      `${l3LoadPct}%`,
      `${occupancySummary.totalWorkingDays} days`
    ]);
    aoa.push([
      'Combined Factory Capacity',
      combStatus,
      `${occupancySummary.totalOccupied} / ${occupancySummary.totalSlots}`,
      `${occupancySummary.totalEmpty} open slots`,
      `${occupancySummary.totalLoadPct}%`,
      `${occupancySummary.totalSlots} line-days`
    ]);
    aoa.push([]); // blank separator row
    aoa.push(['CALENDAR PRODUCTION SCHEDULE', `STAGE: ${stage.toUpperCase()}`, '', '', '', '', '', '']);
  }

  const headers = ['HARI', 'TANGGAL', 'PLAN LINE 1', actualHeader, 'PLAN LINE 2', actualHeader, 'PLAN LINE 3', actualHeader];
  aoa.push(headers);

  const daysInMonth = new Date(year, month + 1, 0).getDate();

  const getIndonesianDayName = (date: Date): string => {
    const day = date.getDay();
    switch (day) {
      case 0: return 'Min';
      case 1: return 'Sen';
      case 2: return 'Sel';
      case 3: return 'Rab';
      case 4: return 'Kam';
      case 5: return 'Jum';
      case 6: return 'Sab';
      default: return '';
    }
  };

  for (let d = 1; d <= daysInMonth; d++) {
    const dateObj = new Date(year, month, d);
    const mStr = String(month + 1).padStart(2, '0');
    const dStr = String(d).padStart(2, '0');
    const dateStr = `${year}-${mStr}-${dStr}`;
    const dayName = getIndonesianDayName(dateObj);

    const p1Orders: string[] = [];
    const a1Orders: string[] = [];
    const p2Orders: string[] = [];
    const a2Orders: string[] = [];
    const p3Orders: string[] = [];
    const a3Orders: string[] = [];

    orders.forEach(order => {
      const orderLine = (order.line || 'Line 2').toLowerCase();
      const isLine1 = orderLine.includes('1');
      const isLine3 = orderLine.includes('3');

      const stages = calculateStageDueDates(order.dueDate, offDays, ovtDays);
      let planDate: string | null = null;
      let actualDate: string | null = null;

      if (stage === 'cutting') {
        if (isCmtOrder(order)) return;
        planDate = (order.cuttingDueDate || stages.cuttingDueDate)?.substring(0, 10) || null;
        const actRaw = order.actualCuttingStart || getActualDateFromHistory(order, 'cutting');
        actualDate = actRaw ? actRaw.substring(0, 10) : null;
      } else if (stage === 'sewing') {
        planDate = (order.sewingDueDate || stages.sewingDueDate)?.substring(0, 10) || null;
        const actRaw = order.actualSewingStart || getActualDateFromHistory(order, 'sewing');
        actualDate = actRaw ? actRaw.substring(0, 10) : null;
      } else {
        // Default to finish goods ('fg')
        planDate = order.dueDate ? order.dueDate.substring(0, 10) : null;
        const actRaw = order.actualFGFinishDate || getActualDateFromHistory(order, 'fg');
        actualDate = actRaw ? actRaw.substring(0, 10) : null;
      }

      const label = toUpperCase(order.orderNumber || order.id || order.styleCode);

      if (planDate === dateStr) {
        if (isLine1) {
          p1Orders.push(label);
        } else if (isLine3) {
          p3Orders.push(label);
        } else {
          p2Orders.push(label);
        }
      }

      if (actualDate === dateStr) {
        if (isLine1) {
          a1Orders.push(label);
        } else if (isLine3) {
          a3Orders.push(label);
        } else {
          a2Orders.push(label);
        }
      }
    });

    const p1Unique = Array.from(new Set(p1Orders));
    const a1Unique = Array.from(new Set(a1Orders));
    const p2Unique = Array.from(new Set(p2Orders));
    const a2Unique = Array.from(new Set(a2Orders));
    const p3Unique = Array.from(new Set(p3Orders));
    const a3Unique = Array.from(new Set(a3Orders));

    const p1Str = p1Unique.length > 0 ? p1Unique.join(', ') : '-';
    const a1Str = a1Unique.length > 0 ? a1Unique.join(', ') : '-';
    const p2Str = p2Unique.length > 0 ? p2Unique.join(', ') : '-';
    const a2Str = a2Unique.length > 0 ? a2Unique.join(', ') : '-';
    const p3Str = p3Unique.length > 0 ? p3Unique.join(', ') : '-';
    const a3Str = a3Unique.length > 0 ? a3Unique.join(', ') : '-';

    aoa.push([
      dayName,
      d,
      p1Str,
      a1Str,
      p2Str,
      a2Str,
      p3Str,
      a3Str
    ]);
  }

  const ws = XLSX.utils.aoa_to_sheet(aoa);

  ws['!cols'] = [
    { wch: 6 }, // HARI
    { wch: 10 }, // TANGGAL
    { wch: 28 }, // PLAN LINE 1
    { wch: 28 }, // AKTUAL FINISH GOODS (L1)
    { wch: 28 }, // PLAN LINE 2
    { wch: 28 }, // AKTUAL FINISH GOODS (L2)
    { wch: 28 }, // PLAN LINE 3
    { wch: 28 }  // AKTUAL FINISH GOODS (L3)
  ];

  return ws;
}

/**
 * Exports actual and planned production schedules to an Excel Calendar Format Report.
 * Automatically generates clean monthly sheets with exact columns:
 * HARI | TANGGAL | PLAN LINE 1 | AKTUAL FINISH GOODS | PLAN LINE 2 | AKTUAL FINISH GOODS
 */
export function exportCalendarToExcel(
  orders: ProductionOrder[], 
  targetYear?: number, 
  targetMonth?: number,
  stage: 'cutting' | 'sewing' | 'fg' = 'fg',
  offDays: string[] = [],
  ovtDays: string[] = [],
  occupancySummary?: any
) {
  const monthNames = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ];

  const wb = XLSX.utils.book_new();

  if (targetYear !== undefined && targetMonth !== undefined) {
    const ws = generatePlanVsActualSheet(orders, targetYear, targetMonth, stage, offDays, ovtDays, occupancySummary);
    const tabName = `${monthNames[targetMonth].substring(0, 3)} ${targetYear}`;
    XLSX.utils.book_append_sheet(wb, ws, tabName);
  } else {
    // Collect all active year-months from the data
    const activeMonthsSet = new Set<string>();
    orders.forEach(order => {
      if (order.dueDate && order.dueDate.length >= 7) {
        activeMonthsSet.add(order.dueDate.substring(0, 7));
      }
      if (order.actualFGFinishDate && order.actualFGFinishDate.length >= 7) {
        activeMonthsSet.add(order.actualFGFinishDate.substring(0, 7));
      }
      if (!isCmtOrder(order) && order.cuttingDueDate && order.cuttingDueDate.length >= 7) {
        activeMonthsSet.add(order.cuttingDueDate.substring(0, 7));
      }
      if (order.sewingDueDate && order.sewingDueDate.length >= 7) {
        activeMonthsSet.add(order.sewingDueDate.substring(0, 7));
      }
    });

    const activeMonthsList = Array.from(activeMonthsSet).sort();
    if (activeMonthsList.length === 0) {
      const now = new Date();
      activeMonthsList.push(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`);
    }

    activeMonthsList.forEach(yearMonthStr => {
      const [yStr, mStr] = yearMonthStr.split('-');
      const year = parseInt(yStr, 10);
      const month = parseInt(mStr, 10) - 1;
      const ws = generatePlanVsActualSheet(orders, year, month, stage, offDays, ovtDays);
      const tabName = `${monthNames[month].substring(0, 3)} ${year}`;
      XLSX.utils.book_append_sheet(wb, ws, tabName);
    });
  }

  const datestamp = new Date().toISOString().split('T')[0];
  XLSX.writeFile(wb, `Plan_vs_Actual_Report_${datestamp}.xlsx`);
}

/**
 * Exports a Plan vs Actual report for Finish Goods only, matching the exact columns:
 * HARI | TANGGAL | PLAN LINE 1 | AKTUAL FINISH GOODS | PLAN LINE 2 | AKTUAL FINISH GOODS
 */
export function exportPlanVsActualFGReport(
  orders: ProductionOrder[],
  targetYear?: number,
  targetMonth?: number,
  offDays: string[] = [],
  ovtDays: string[] = []
) {
  exportCalendarToExcel(orders, targetYear, targetMonth, 'fg', offDays, ovtDays);
}

/**
 * Exports a comprehensive Plan vs Actual report with 3 separate sheets for:
 * 1. Cutting Phase
 * 2. Sewing Phase
 * 3. Finish Good Phase
 * All using the exact 6-column format requested.
 */
export function exportPlanVsActualComprehensiveReport(
  orders: ProductionOrder[],
  targetYear?: number,
  targetMonth?: number,
  offDays: string[] = [],
  ovtDays: string[] = []
) {
  const wb = XLSX.utils.book_new();
  const monthNames = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ];

  let y = targetYear;
  let m = targetMonth;

  if (y === undefined || m === undefined) {
    // Pick the most common or earliest active month
    const activeMonthsSet = new Set<string>();
    orders.forEach(o => {
      if (o.dueDate && o.dueDate.length >= 7) activeMonthsSet.add(o.dueDate.substring(0, 7));
    });
    const sorted = Array.from(activeMonthsSet).sort();
    if (sorted.length > 0) {
      const [yStr, mStr] = sorted[0].split('-');
      y = parseInt(yStr, 10);
      m = parseInt(mStr, 10) - 1;
    } else {
      const now = new Date();
      y = now.getFullYear();
      m = now.getMonth();
    }
  }

  // 1. Cutting Sheet
  const wsCutting = generatePlanVsActualSheet(orders, y, m, 'cutting', offDays, ovtDays);
  XLSX.utils.book_append_sheet(wb, wsCutting, 'PVA Cutting');

  // 2. Sewing Sheet
  const wsSewing = generatePlanVsActualSheet(orders, y, m, 'sewing', offDays, ovtDays);
  XLSX.utils.book_append_sheet(wb, wsSewing, 'PVA Sewing');

  // 3. Finish Goods Sheet
  const wsFG = generatePlanVsActualSheet(orders, y, m, 'fg', offDays, ovtDays);
  XLSX.utils.book_append_sheet(wb, wsFG, 'PVA Finish Good');

  const datestamp = new Date().toISOString().split('T')[0];
  XLSX.writeFile(wb, `Plan_Vs_Actual_Comprehensive_Report_${monthNames[m]}_${y}_${datestamp}.xlsx`);
}

export interface CascadingLeadTimeExportRow {
  orderNumber: string;
  styleCode: string;
  line: string;
  quantity: number;
  cutActualDate: string;
  sewTargetDate: string;
  sewActualDate?: string | null;
  sewStatusText: string;
  fgTargetDate: string;
  fgActualDate?: string | null;
  fgStatusText: string;
  totalFlowDays?: number | null;
}

/**
 * Exports Cascading Lead Time Matrix with split sheets for Sewing and Finish Goods
 */
export function exportCascadingLeadTimeReport(
  rows: CascadingLeadTimeExportRow[],
  monthStr: string = 'All',
  lineStr: string = 'All',
  viewStage: 'all' | 'sewing' | 'fg' = 'sewing'
) {
  const wb = XLSX.utils.book_new();

  // 1. Dedicated Sewing Phase Sheet (+2 Workdays)
  const sewingRows = rows.map(r => ({
    'PO Number': r.orderNumber,
    'Style / Model': r.styleCode,
    'Line': r.line,
    'Quantity': r.quantity,
    'Cutting Actual Date (Origin)': r.cutActualDate,
    'Sewing Target (+2 Workdays)': r.sewTargetDate,
    'Sewing Actual Date': r.sewActualDate || 'Pending / In Progress',
    'Sewing Compliance': r.sewStatusText
  }));
  const wsSewing = XLSX.utils.json_to_sheet(sewingRows);
  XLSX.utils.book_append_sheet(wb, wsSewing, 'Sewing Flow (+2d)');

  // 2. Dedicated Finish Goods Phase Sheet (+3 Workdays)
  const fgRows = rows.map(r => ({
    'PO Number': r.orderNumber,
    'Style / Model': r.styleCode,
    'Line': r.line,
    'Quantity': r.quantity,
    'Sewing Completed Date': r.sewActualDate || 'Pending',
    'FG Target (+3 Workdays)': r.fgTargetDate,
    'FG Actual Delivery Date': r.fgActualDate || 'Pending / In Progress',
    'FG Compliance': r.fgStatusText
  }));
  const wsFG = XLSX.utils.json_to_sheet(fgRows);
  XLSX.utils.book_append_sheet(wb, wsFG, 'Finish Goods Flow (+3d)');

  // 3. Master Pipeline Sheet (End-to-End)
  const masterRows = rows.map(r => ({
    'PO Number': r.orderNumber,
    'Style / Model': r.styleCode,
    'Production Line': r.line,
    'Quantity': r.quantity,
    'Cutting Actual Date': r.cutActualDate,
    'Sewing Target (+2 Workdays)': r.sewTargetDate,
    'Sewing Actual Date': r.sewActualDate || 'Pending / In Progress',
    'Sewing Compliance': r.sewStatusText,
    'FG Target (+3 Workdays)': r.fgTargetDate,
    'FG Actual Delivery Date': r.fgActualDate || 'Pending / In Progress',
    'FG Compliance': r.fgStatusText,
    'Total Flow Working Days': r.totalFlowDays !== null && r.totalFlowDays !== undefined ? `${r.totalFlowDays} workdays (Target: ≤5)` : 'In Progress'
  }));
  const wsMaster = XLSX.utils.json_to_sheet(masterRows);
  XLSX.utils.book_append_sheet(wb, wsMaster, 'Master Pipeline (E2E)');

  const datestamp = new Date().toISOString().split('T')[0];
  const stagePrefix = viewStage === 'sewing' ? 'Sewing_Phase_' : viewStage === 'fg' ? 'FG_Phase_' : '';
  XLSX.writeFile(wb, `Cascading_${stagePrefix}Lead_Time_${monthStr}_${lineStr}_${datestamp}.xlsx`);
}

export interface AnalysisDailyTrackingExportRow {
  dateStr: string;
  dayName: string;
  plannedLabels: string[];
  actualItems: {
    label: string;
    planQty: number;
    actualQty: number;
    targetDateLabel: string;
    statusText: string;
    isExtra?: boolean;
  }[];
}

export interface AnalysisReportExcelPayload {
  boardName: string;
  monthFilter: string;
  lineFilter: string;
  stageFilter: 'cutting' | 'sewing' | 'fg';
  calendarRangeMode: string;
  actualScope: string;
  overallRemarks?: string;
  dailyRows: AnalysisDailyTrackingExportRow[];
  metrics: {
    workingDays: number;
    strictOnTimeDays: number;
    acceptableOnTimeDays: number;
    lateDays: number;
    deliveredCount: number;
    plannedCount: number;
    missedCount: number;
    daysWithDelivery: number;
    strictAccuracy: string;
    acceptableAccuracy: string;
    lateRate: string;
    deliveredRate: string;
    missedRate: string;
    daysWithDeliveryRate: string;
    strictCalcText: string;
    acceptableCalcText: string;
    lateCalcText: string;
    deliveredCalcText: string;
    missedCalcText: string;
    daysWithDeliveryCalcText: string;
  };
  lineComparison: {
    lineName: string;
    plannedCount: number;
    strictCount: number;
    earlyCount: number;
    acceptableCount: number;
    lateCount: number;
    deliveredCount: number;
    missedCount: number;
    strictAccuracy: number;
    acceptableAccuracy: number;
    lateRate: number;
    deliveredRate: number;
    missedRate: number;
  }[];
  fgQtyStats?: {
    totalPlanQty: number;
    totalActQty: number;
    gap: number;
    fulfillmentRate: number;
    line1Plan: number;
    line1Act: number;
    line1Gap: number;
    line2Plan: number;
    line2Act: number;
    line2Gap: number;
    line3Plan: number;
    line3Act: number;
    line3Gap: number;
    totalOrders: number;
  } | null;
  missedModels: {
    model: string;
    styleCode: string;
    line: string;
    plannedDate: string;
    reason: string;
  }[];
  unplannedModels: {
    model: string;
    styleCode: string;
    line: string;
    actualDate: string;
    note: string;
  }[];
  orderDetails: {
    orderNumber: string;
    styleCode: string;
    line: string;
    quantity: number;
    completedQty: number;
    planDate: string;
    actualDate: string;
    status: string;
    scopeType: string;
  }[];
}

/**
 * Exports a dedicated multi-sheet Production Analysis Report workbook (.xlsx)
 * reflecting the current Analysis stage, month, line, range mode, actual scope,
 * Daily Stage Tracking Log, KPI & Line Comparison, Missed/Unplanned Models, and Order Breakdown.
 */
export function exportAnalysisReportToExcel(payload: AnalysisReportExcelPayload) {
  const wb = XLSX.utils.book_new();
  const stageLabel =
    payload.stageFilter === 'cutting'
      ? 'Cutting'
      : payload.stageFilter === 'sewing'
      ? 'Sewing'
      : 'Finish Goods (FG)';
  const rangeLabel =
    payload.calendarRangeMode === 'until-last-po'
      ? 'Until Last PO'
      : payload.calendarRangeMode === 'strict-month'
      ? 'Strict Month'
      : 'Full Month Extended';
  const scopeLabel =
    payload.actualScope === 'all-actuals' ? 'All Actuals (Prev/Next)' : 'Scheduled Month Only';

  // 1. Sheet 1: Daily Stage Tracking Log
  const trackingAoa: any[][] = [
    [`PRODUCTION ANALYSIS REPORT — DAILY STAGE TRACKING LOG (${stageLabel.toUpperCase()})`],
    [
      `Workspace: ${payload.boardName}`,
      `Period: ${payload.monthFilter}`,
      `Line: ${payload.lineFilter}`,
      `Range: ${rangeLabel}`,
      `Actuals: ${scopeLabel}`,
    ],
    [],
  ];

  const isFg = payload.stageFilter === 'fg';
  const trackingHeaders = isFg
    ? ['DATE', 'DAY', 'PLANNED MODELS', 'ACTUAL OUTPUT', 'QUANTITY (PLAN / ACTUAL)', 'TARGET DATE', 'STATUS']
    : ['DATE', 'DAY', 'PLANNED MODELS', 'ACTUAL OUTPUT', 'TARGET DATE', 'STATUS'];
  trackingAoa.push(trackingHeaders);

  payload.dailyRows.forEach(row => {
    const plannedStr = row.plannedLabels.length > 0 ? row.plannedLabels.join(', ') : '-';
    const hasActual = row.actualItems.length > 0;
    const actualStr = hasActual ? row.actualItems.map(a => a.label).join('\n') : '-';
    const qtyStr = hasActual
      ? row.actualItems.map(a => `${a.planQty.toLocaleString()} / ${a.actualQty.toLocaleString()}`).join('\n')
      : '-';
    const targetStr = hasActual ? row.actualItems.map(a => a.targetDateLabel || '-').join('\n') : '-';
    const statusStr = hasActual
      ? row.actualItems.map(a => a.statusText).join('\n')
      : row.plannedLabels.length > 0
      ? 'NO INPUT'
      : 'NO ACTIVITY';

    if (isFg) {
      trackingAoa.push([row.dateStr, row.dayName, plannedStr, actualStr, qtyStr, targetStr, statusStr]);
    } else {
      trackingAoa.push([row.dateStr, row.dayName, plannedStr, actualStr, targetStr, statusStr]);
    }
  });

  const wsTracking = XLSX.utils.aoa_to_sheet(trackingAoa);
  wsTracking['!cols'] = isFg
    ? [
        { wch: 13 }, // DATE
        { wch: 11 }, // DAY
        { wch: 32 }, // PLANNED MODELS
        { wch: 34 }, // ACTUAL OUTPUT
        { wch: 22 }, // QUANTITY
        { wch: 16 }, // TARGET DATE
        { wch: 20 }, // STATUS
      ]
    : [
        { wch: 13 }, // DATE
        { wch: 11 }, // DAY
        { wch: 34 }, // PLANNED MODELS
        { wch: 36 }, // ACTUAL OUTPUT
        { wch: 16 }, // TARGET DATE
        { wch: 20 }, // STATUS
      ];
  XLSX.utils.book_append_sheet(wb, wsTracking, 'Daily Stage Tracking');

  // 2. Sheet 2: KPI & Line Comparison
  const kpiAoa: any[][] = [
    [`ACCURACY METRICS & LINE COMPARISON (${stageLabel.toUpperCase()} — ${payload.monthFilter})`],
    [`Workspace: ${payload.boardName}`, `Line Filter: ${payload.lineFilter}`, `Working Days Evaluated: ${payload.metrics.workingDays}`],
    [],
    ['METRIC', 'DESCRIPTION', 'CALCULATION FORMULA', 'RESULT'],
    ['Strict Accuracy', 'On-time over total planned', `ON TIME ÷ Planned × 100 (${payload.metrics.strictCalcText})`, payload.metrics.strictAccuracy],
    ['Acceptable Accuracy', '(On-time + Early) lots ratio', `(OT + ERL) ÷ Planned × 100 (${payload.metrics.acceptableCalcText})`, payload.metrics.acceptableAccuracy],
    ['Late Rate', 'Delayed delivery ratio', `LATE ÷ Planned × 100 (${payload.metrics.lateCalcText})`, payload.metrics.lateRate],
    ['Items Delivered Rate', 'Models completion rate', `Delivered ÷ Planned × 100 (${payload.metrics.deliveredCalcText})`, payload.metrics.deliveredRate],
    ['Items Missed Rate', 'Missed / pending ratio', `Missed ÷ Planned × 100 (${payload.metrics.missedCalcText})`, payload.metrics.missedRate],
    ['Days with Output Rate', 'Working days with stage output', `Active Days ÷ Working Days × 100 (${payload.metrics.daysWithDeliveryCalcText})`, payload.metrics.daysWithDeliveryRate],
    [],
    ['LINE COMPARISON', 'PLANNED LOTS', 'STRICT ON-TIME', 'EARLY', 'ACCEPTABLE (OT+ERL)', 'LATE', 'DELIVERED', 'MISSED', 'STRICT ACC %', 'ACCEPTABLE ACC %', 'LATE RATE %'],
    ...payload.lineComparison.map(lc => [
      lc.lineName,
      lc.plannedCount,
      lc.strictCount,
      lc.earlyCount,
      lc.acceptableCount,
      lc.lateCount,
      lc.deliveredCount,
      lc.missedCount,
      `${lc.strictAccuracy}%`,
      `${lc.acceptableAccuracy}%`,
      `${lc.lateRate}%`,
    ]),
  ];

  if (payload.stageFilter === 'fg' && payload.fgQtyStats) {
    const q = payload.fgQtyStats;
    kpiAoa.push([]);
    kpiAoa.push(['FG QUANTITY FULFILLMENT SUMMARY', 'PLANNED QTY (PCS)', 'ACTUAL QTY (PCS)', 'GAP (PCS)', 'FULFILLMENT RATE']);
    kpiAoa.push(['All Lines Combined', q.totalPlanQty, q.totalActQty, q.gap, `${q.fulfillmentRate}%`]);
    kpiAoa.push(['Line 1', q.line1Plan, q.line1Act, q.line1Gap, q.line1Plan > 0 ? `${Math.round((q.line1Act / q.line1Plan) * 100)}%` : '0%']);
    kpiAoa.push(['Line 2', q.line2Plan, q.line2Act, q.line2Gap, q.line2Plan > 0 ? `${Math.round((q.line2Act / q.line2Plan) * 100)}%` : '0%']);
    kpiAoa.push(['Line 3', q.line3Plan, q.line3Act, q.line3Gap, q.line3Plan > 0 ? `${Math.round((q.line3Act / q.line3Plan) * 100)}%` : '0%']);
  }

  if (payload.overallRemarks && payload.overallRemarks.trim()) {
    kpiAoa.push([]);
    kpiAoa.push(['OVERALL REMARKS', payload.overallRemarks.trim()]);
  }

  const wsKpi = XLSX.utils.aoa_to_sheet(kpiAoa);
  wsKpi['!cols'] = [
    { wch: 24 },
    { wch: 28 },
    { wch: 36 },
    { wch: 16 },
    { wch: 20 },
    { wch: 12 },
    { wch: 12 },
    { wch: 12 },
    { wch: 14 },
    { wch: 16 },
    { wch: 14 },
  ];
  XLSX.utils.book_append_sheet(wb, wsKpi, 'KPI & Line Comparison');

  // 3. Sheet 3: Missed & Unplanned Models
  const exceptionAoa: any[][] = [
    [`MISSED MODELS (${stageLabel.toUpperCase()} — ${payload.monthFilter})`],
    ['ORDER NO', 'STYLE', 'LINE', 'PLANNED DATE', 'REASON'],
  ];
  if (payload.missedModels.length > 0) {
    payload.missedModels.forEach(m => {
      exceptionAoa.push([m.model, m.styleCode, m.line, m.plannedDate, m.reason]);
    });
  } else {
    exceptionAoa.push(['No missed models in this period', '', '', '', '']);
  }

  exceptionAoa.push([]);
  exceptionAoa.push([`UNPLANNED / CARRYOVER MODELS (${stageLabel.toUpperCase()} — ${payload.monthFilter})`]);
  exceptionAoa.push(['ORDER NO', 'STYLE', 'LINE', 'ACTUAL / WORK DATE', 'NOTE']);
  if (payload.unplannedModels.length > 0) {
    payload.unplannedModels.forEach(u => {
      exceptionAoa.push([u.model, u.styleCode, u.line, u.actualDate, u.note]);
    });
  } else {
    exceptionAoa.push(['No unplanned or carryover models in this period', '', '', '', '']);
  }

  const wsExceptions = XLSX.utils.aoa_to_sheet(exceptionAoa);
  wsExceptions['!cols'] = [
    { wch: 20 },
    { wch: 20 },
    { wch: 12 },
    { wch: 18 },
    { wch: 38 },
  ];
  XLSX.utils.book_append_sheet(wb, wsExceptions, 'Missed & Unplanned');

  // 4. Sheet 4: Order Breakdown
  const detailRows = payload.orderDetails.map(d => ({
    'PO Number': d.orderNumber,
    'Style Code': d.styleCode,
    'Line': d.line,
    'Plan Qty': d.quantity,
    'Completed Qty': d.completedQty,
    'Planned Date': d.planDate || '-',
    'Actual Date': d.actualDate || '-',
    'Status': d.status,
    'Scope': d.scopeType,
  }));
  const wsDetails = XLSX.utils.json_to_sheet(
    detailRows.length > 0
      ? detailRows
      : [{ 'PO Number': 'No orders in scope', 'Style Code': '', 'Line': '', 'Plan Qty': '', 'Completed Qty': '', 'Planned Date': '', 'Actual Date': '', 'Status': '', 'Scope': '' }]
  );
  wsDetails['!cols'] = [
    { wch: 18 },
    { wch: 18 },
    { wch: 12 },
    { wch: 12 },
    { wch: 14 },
    { wch: 14 },
    { wch: 14 },
    { wch: 22 },
    { wch: 22 },
  ];
  XLSX.utils.book_append_sheet(wb, wsDetails, 'Order Breakdown');

  const datestamp = new Date().toISOString().split('T')[0];
  const safeMonth = (payload.monthFilter || 'All').replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeLine = (payload.lineFilter || 'All').replace(/[^a-zA-Z0-9_-]/g, '_');
  const stageFile = payload.stageFilter === 'fg' ? 'FG' : payload.stageFilter === 'cutting' ? 'Cutting' : 'Sewing';
  XLSX.writeFile(wb, `Analysis_Report_${stageFile}_${safeMonth}_${safeLine}_${datestamp}.xlsx`);
}


