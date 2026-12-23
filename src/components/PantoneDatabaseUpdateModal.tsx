import React, { useState, useMemo, useRef, useEffect } from 'react';
import * as XLSX from 'xlsx';
import {
  X,
  Database,
  Upload,
  FileSpreadsheet,
  ClipboardPaste,
  ListChecks,
  Download,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  Edit2,
  RotateCcw,
  Trash2,
  Search,
  ArrowRight,
  Cloud,
  Palette,
  Package,
  CheckSquare,
  Square,
} from 'lucide-react';
import {
  PantoneColor,
  PantoneUpsertInputRow,
  PantoneBulkPreviewResult,
  PANTONE_CATEGORIES,
  getCustomPantoneOverrides,
  previewPantoneBulkUpsert,
  applyPantoneBulkUpsert,
  removeCustomPantoneOverride,
  clearAllCustomPantoneOverrides,
  extractColorsFromExistingModels,
  isOfficialTCXCode,
} from '../utils/pantoneHelper';
import { ModelCatalogueItem, ProductionOrder } from '../types';
import { useEscapeKey } from '../hooks/useEscapeKey';

export type PantoneDbModalTab = 'import' | 'paste' | 'extract' | 'manage';

interface PantoneDatabaseUpdateModalProps {
  isOpen: boolean;
  onClose: () => void;
  onEditEntry?: (entry: PantoneColor) => void;
  onUpdated?: (message: string) => void;
  catalogue?: ModelCatalogueItem[];
  orders?: ProductionOrder[];
  initialTab?: PantoneDbModalTab;
}

type ModalTab = PantoneDbModalTab;

interface ExtractColorDraft {
  selected: boolean;
  name: string;
  hex: string;
  category: NonNullable<PantoneColor['category']>;
  code: string;
}

function parsePastedLines(rawText: string): PantoneUpsertInputRow[] {
  const lines = rawText
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(Boolean);

  const rows: PantoneUpsertInputRow[] = [];

  lines.forEach((line, idx) => {
    const delimiter = line.includes('\t') ? '\t' : line.includes(';') ? ';' : ',';
    const parts = line.split(delimiter).map(p => p.trim().replace(/^["']|["']$/g, ''));

    // Skip obvious header line
    if (
      idx === 0 &&
      parts[0] &&
      /^(no\.?|color\s*name|pantone\s*color\s*name|name)$/i.test(parts[0])
    ) {
      return;
    }

    const name = parts[0] || '';
    const code = parts[1] || '';
    const hex = parts[2] || '';
    const category = parts[3] || '';
    const typeRaw = (parts[4] || '').toLowerCase();
    const isCustom =
      typeRaw.includes('custom')
        ? true
        : typeRaw.includes('standard') || typeRaw.includes('official') || typeRaw.includes('pantone')
          ? false
          : undefined;

    rows.push({
      rowNumber: idx + 1,
      name,
      code,
      hex,
      category,
      isCustom,
    });
  });

  return rows;
}

export default function PantoneDatabaseUpdateModal({
  isOpen,
  onClose,
  onEditEntry,
  onUpdated,
  catalogue = [],
  orders = [],
  initialTab = 'import',
}: PantoneDatabaseUpdateModalProps) {
  const [activeTab, setActiveTab] = useState<ModalTab>(initialTab);
  const [fileName, setFileName] = useState<string>('');
  const [parsedFileRows, setParsedFileRows] = useState<PantoneUpsertInputRow[]>([]);
  const [parseError, setParseError] = useState<string | null>(null);
  const [pasteText, setPasteText] = useState<string>('');
  const [manageSearch, setManageSearch] = useState<string>('');
  const [confirmClearAll, setConfirmClearAll] = useState<boolean>(false);
  const [refreshTick, setRefreshTick] = useState<number>(0);

  // Extract from existing models state
  const [extractFilter, setExtractFilter] = useState<'missing' | 'all'>('missing');
  const [extractSearch, setExtractSearch] = useState<string>('');
  const [extractDrafts, setExtractDrafts] = useState<Record<string, ExtractColorDraft>>({});

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEscapeKey(onClose, isOpen);

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
      setExtractSearch('');
    }
  }, [isOpen, initialTab]);

  useEffect(() => {
    if (!isOpen) return;
    const onDbUpdated = () => setRefreshTick(t => t + 1);
    window.addEventListener('pantone-db-updated', onDbUpdated);
    return () => window.removeEventListener('pantone-db-updated', onDbUpdated);
  }, [isOpen]);

  const extractedModelColors = useMemo(() => {
    if (!isOpen) return [];
    return extractColorsFromExistingModels(catalogue, orders);
  }, [isOpen, catalogue, orders, refreshTick]);

  const missingModelColors = useMemo(
    () => extractedModelColors.filter(c => !c.existsInPantone),
    [extractedModelColors]
  );

  // Sync drafts whenever extracted missing colors change
  useEffect(() => {
    if (!isOpen) return;
    setExtractDrafts(prev => {
      const next: Record<string, ExtractColorDraft> = {};
      missingModelColors.forEach(item => {
        next[item.cleanKey] = prev[item.cleanKey] || {
          selected: true,
          name: item.name,
          hex: item.suggestedHex,
          category: item.suggestedCategory,
          code: '',
        };
      });
      return next;
    });
  }, [isOpen, missingModelColors]);

  const storedOverrides = useMemo(() => {
    return Object.values(getCustomPantoneOverrides()).sort((a, b) =>
      (b.updatedAt || '').localeCompare(a.updatedAt || '') || a.name.localeCompare(b.name)
    );
  }, [refreshTick, isOpen]);

  const filteredManageList = useMemo(() => {
    const q = manageSearch.trim().toLowerCase();
    if (!q) return storedOverrides;
    return storedOverrides.filter(
      item =>
        item.name.toLowerCase().includes(q) ||
        (item.code || '').toLowerCase().includes(q) ||
        (item.hex || '').toLowerCase().includes(q) ||
        (item.category || '').toLowerCase().includes(q)
    );
  }, [storedOverrides, manageSearch]);

  const filePreview: PantoneBulkPreviewResult | null = useMemo(() => {
    if (parsedFileRows.length === 0) return null;
    return previewPantoneBulkUpsert(parsedFileRows);
  }, [parsedFileRows, refreshTick]);

  const pastedRows = useMemo(() => parsePastedLines(pasteText), [pasteText]);
  const pastePreview: PantoneBulkPreviewResult | null = useMemo(() => {
    if (pastedRows.length === 0) return null;
    return previewPantoneBulkUpsert(pastedRows);
  }, [pastedRows, refreshTick]);

  if (!isOpen) return null;

  const handleDownloadTemplate = () => {
    const wsData: (string | number)[][] = [
      ['Color Name', 'Pantone TCX Code', 'Hex Code', 'Category', 'Color Type'],
      ['Sepia Rose', '18-1512 TCX', '#9E6B6E', 'Pinks', 'Standard Pantone FHI'],
      ['Milo', '18-1230 TCX', '#6B4E3D', 'Browns', 'Standard Pantone FHI'],
      ['Broken White', '', '#FDFBF7', 'Neutrals', 'Custom Override'],
    ];

    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet(wsData);
    ws['!cols'] = [
      { wch: 24 },
      { wch: 18 },
      { wch: 12 },
      { wch: 14 },
      { wch: 22 },
    ];
    XLSX.utils.book_append_sheet(wb, ws, 'Pantone DB Update');
    XLSX.writeFile(wb, 'Pantone_Database_Update_Template.xlsx');
  };

  const handleFileUpload = async (file: File) => {
    setParseError(null);
    setFileName(file.name);
    try {
      const buffer = await file.arrayBuffer();
      const wb = XLSX.read(buffer, { type: 'array' });
      const firstSheetName = wb.SheetNames[0];
      if (!firstSheetName) {
        setParseError('The uploaded workbook does not contain any sheets.');
        setParsedFileRows([]);
        return;
      }

      const sheet = wb.Sheets[firstSheetName];
      const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' });

      // Locate header row (supports both template Row 1 and Export Excel Row 4)
      let headerIdx = -1;
      let colNameIdx = -1;
      let colCodeIdx = -1;
      let colHexIdx = -1;
      let colCategoryIdx = -1;
      let colTypeIdx = -1;

      for (let r = 0; r < Math.min(matrix.length, 15); r++) {
        const row = (matrix[r] || []).map(cell => String(cell || '').trim().toLowerCase());
        const nameCol = row.findIndex(
          h => h === 'pantone color name' || h === 'color name' || h === 'name' || h === 'warna'
        );
        if (nameCol !== -1) {
          headerIdx = r;
          colNameIdx = nameCol;
          colCodeIdx = row.findIndex(
            h => h.includes('tcx') || h === 'code' || h === 'pantone code' || h === 'kode'
          );
          colHexIdx = row.findIndex(h => h.includes('hex'));
          colCategoryIdx = row.findIndex(h => h.includes('category') || h.includes('kategori') || h.includes('palette'));
          colTypeIdx = row.findIndex(h => h === 'color type' || h === 'type' || h === 'status');
          break;
        }
      }

      if (headerIdx === -1 || colNameIdx === -1) {
        setParseError(
          'Could not find a "Color Name" or "Pantone Color Name" header column. Download the template or use an Export Excel file.'
        );
        setParsedFileRows([]);
        return;
      }

      const extracted: PantoneUpsertInputRow[] = [];
      for (let r = headerIdx + 1; r < matrix.length; r++) {
        const row = matrix[r] || [];
        const name = String(row[colNameIdx] ?? '').trim();
        const code = colCodeIdx >= 0 ? String(row[colCodeIdx] ?? '').trim() : '';
        const hex = colHexIdx >= 0 ? String(row[colHexIdx] ?? '').trim() : '';
        const category = colCategoryIdx >= 0 ? String(row[colCategoryIdx] ?? '').trim() : '';
        const typeStr = colTypeIdx >= 0 ? String(row[colTypeIdx] ?? '').trim().toLowerCase() : '';

        if (!name && !code && !hex) continue;

        const isCustom =
          typeStr.includes('custom')
            ? true
            : typeStr.includes('standard') || typeStr.includes('official') || typeStr.includes('pantone')
              ? false
              : undefined;

        extracted.push({
          rowNumber: r + 1,
          name,
          code,
          hex,
          category,
          isCustom,
        });
      }

      if (extracted.length === 0) {
        setParseError('No color rows found below the header.');
        setParsedFileRows([]);
        return;
      }

      setParsedFileRows(extracted);
    } catch (err) {
      console.error('Failed to parse Pantone spreadsheet:', err);
      setParseError('Unable to read this file. Please upload a valid .xlsx, .xls, or .csv file.');
      setParsedFileRows([]);
    }
  };

  const handleApplyRows = (rows: PantoneUpsertInputRow[], source: 'file' | 'paste') => {
    const res = applyPantoneBulkUpsert(rows);
    setRefreshTick(t => t + 1);
    if (source === 'file') {
      setParsedFileRows([]);
      setFileName('');
    } else {
      setPasteText('');
    }
    const msg = `Pantone DB updated & synced to cloud: ${res.added} added, ${res.updated} updated${
      res.skipped > 0 ? `, ${res.skipped} unchanged/skipped` : ''
    }.`;
    onUpdated?.(msg);
  };

  const handleRemoveSingle = (name: string) => {
    removeCustomPantoneOverride(name);
    setRefreshTick(t => t + 1);
    onUpdated?.(`Restored "${name}" and synced Pantone DB to cloud.`);
  };

  const handleResetAll = () => {
    clearAllCustomPantoneOverrides();
    setConfirmClearAll(false);
    setRefreshTick(t => t + 1);
    onUpdated?.('Reset all Pantone overrides to built-in FHI TCX defaults and synced to cloud.');
  };

  const selectedMissingKeys = missingModelColors
    .map(c => c.cleanKey)
    .filter(k => extractDrafts[k]?.selected);

  const filteredExtractedList = extractedModelColors.filter(item => {
    if (extractFilter === 'missing' && item.existsInPantone) return false;
    const q = extractSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      item.name.toLowerCase().includes(q) ||
      item.models.some(m => m.toLowerCase().includes(q)) ||
      (item.existingPantone?.name || '').toLowerCase().includes(q) ||
      (item.existingPantone?.code || '').toLowerCase().includes(q)
    );
  });

  const handleCreateCustomFromModels = () => {
    if (selectedMissingKeys.length === 0) return;
    const rowsToCreate: PantoneUpsertInputRow[] = selectedMissingKeys
      .map<PantoneUpsertInputRow | null>((key, idx) => {
        const draft = extractDrafts[key];
        if (!draft || !draft.name.trim()) return null;
        const hasValidTcx = isOfficialTCXCode(draft.code);
        return {
          rowNumber: idx + 1,
          name: draft.name.trim(),
          code: hasValidTcx ? draft.code.trim() : '',
          hex: draft.hex.trim() || '#94A3B8',
          category: draft.category || 'Custom',
          isCustom: !hasValidTcx,
        };
      })
      .filter((r): r is PantoneUpsertInputRow => r !== null);

    if (rowsToCreate.length === 0) return;

    const res = applyPantoneBulkUpsert(rowsToCreate);
    setRefreshTick(t => t + 1);
    onUpdated?.(
      `Extracted & created ${res.added + res.updated} custom Pantone color${
        res.added + res.updated === 1 ? '' : 's'
      } from models (Synced to Cloud).`
    );
  };

  const renderPreviewTable = (preview: PantoneBulkPreviewResult) => {
    const actionable = preview.items.filter(i => i.status === 'new' || i.status === 'update' || i.status === 'invalid');
    const displayRows = (actionable.length > 0 ? actionable : preview.items).slice(0, 120);

    return (
      <div className="space-y-3">
        {/* Summary KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2">
            <div className="text-[10px] font-bold uppercase text-emerald-700">New Colors</div>
            <div className="text-lg font-black text-emerald-900 font-mono">{preview.newCount}</div>
          </div>
          <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 px-3 py-2">
            <div className="text-[10px] font-bold uppercase text-indigo-700">Updated Colors</div>
            <div className="text-lg font-black text-indigo-900 font-mono">{preview.updateCount}</div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
            <div className="text-[10px] font-bold uppercase text-slate-500">Unchanged</div>
            <div className="text-lg font-black text-slate-700 font-mono">{preview.unchangedCount}</div>
          </div>
          <div className="rounded-xl border border-rose-200 bg-rose-50/70 px-3 py-2">
            <div className="text-[10px] font-bold uppercase text-rose-700">Invalid</div>
            <div className="text-lg font-black text-rose-900 font-mono">{preview.invalidCount}</div>
          </div>
        </div>

        {/* Preview Table */}
        <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
          <div className="max-h-60 overflow-y-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-[10px] font-black uppercase text-slate-500 sticky top-0 z-10">
                <tr>
                  <th className="py-2 px-3">Row</th>
                  <th className="py-2 px-3">Action</th>
                  <th className="py-2 px-3">Swatch</th>
                  <th className="py-2 px-3">Color Name</th>
                  <th className="py-2 px-3">TCX Code</th>
                  <th className="py-2 px-3">Hex</th>
                  <th className="py-2 px-3">Category</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {displayRows.map((item, idx) => (
                  <tr key={`${item.rowNumber}-${idx}`} className="hover:bg-slate-50/70">
                    <td className="py-2 px-3 font-mono text-[10px] text-slate-400">#{item.rowNumber}</td>
                    <td className="py-2 px-3">
                      {item.status === 'new' && (
                        <span className="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 text-[10px] font-black uppercase">
                          New
                        </span>
                      )}
                      {item.status === 'update' && (
                        <span className="px-2 py-0.5 rounded-md bg-indigo-100 text-indigo-800 text-[10px] font-black uppercase">
                          Update
                        </span>
                      )}
                      {item.status === 'unchanged' && (
                        <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-500 text-[10px] font-bold uppercase">
                          Same
                        </span>
                      )}
                      {item.status === 'invalid' && (
                        <span className="px-2 py-0.5 rounded-md bg-rose-100 text-rose-700 text-[10px] font-black uppercase" title={item.reason}>
                          Invalid
                        </span>
                      )}
                    </td>
                    <td className="py-2 px-3">
                      {item.status === 'update' && item.previous ? (
                        <div className="flex items-center space-x-1">
                          <span
                            className="w-5 h-5 rounded-md border border-black/15 inline-block"
                            style={{ backgroundColor: item.previous.hex }}
                            title={`Previous: ${item.previous.hex}`}
                          />
                          <ArrowRight size={10} className="text-slate-400" />
                          <span
                            className="w-5 h-5 rounded-md border border-black/15 inline-block"
                            style={{ backgroundColor: item.entry.hex }}
                            title={`New: ${item.entry.hex}`}
                          />
                        </div>
                      ) : (
                        <span
                          className="w-6 h-6 rounded-md border border-black/15 inline-block"
                          style={{ backgroundColor: item.entry.hex }}
                        />
                      )}
                    </td>
                    <td className="py-2 px-3 font-bold text-slate-800">
                      {item.entry.name || <span className="text-rose-500 italic">{item.reason}</span>}
                    </td>
                    <td className="py-2 px-3 font-mono font-bold text-slate-700">
                      {isOfficialTCXCode(item.entry.code) ? (
                        item.entry.code
                      ) : (
                        <span className="text-[10px] text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded">Custom</span>
                      )}
                    </td>
                    <td className="py-2 px-3 font-mono text-[11px] text-slate-600">{item.entry.hex}</td>
                    <td className="py-2 px-3 text-[11px] font-semibold text-slate-600">{item.entry.category}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {actionable.length > 120 && (
            <div className="px-3 py-1.5 bg-slate-50 border-t border-slate-100 text-[10px] text-slate-500 font-semibold">
              Showing first 120 pending changes out of {actionable.length}. All {actionable.length} changes will be applied.
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-3xl shadow-2xl border border-slate-200 w-full max-w-4xl overflow-hidden flex flex-col max-h-[92vh] animate-in zoom-in-95 duration-200"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="relative bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white p-5 border-b border-indigo-900/40 shrink-0">
          <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-indigo-400 via-purple-400 to-emerald-400" />
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center space-x-3">
              <div className="w-10 h-10 rounded-2xl bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center text-indigo-300">
                <Database size={20} className="stroke-[2.2]" />
              </div>
              <div>
                <div className="flex items-center space-x-2">
                  <span className="text-[10px] font-black uppercase tracking-widest bg-indigo-500/30 text-indigo-200 border border-indigo-400/30 px-2 py-0.5 rounded-md">
                    PANTONE DB MANAGER
                  </span>
                  <span className="inline-flex items-center space-x-1 text-[10px] font-bold text-emerald-300 bg-emerald-500/15 border border-emerald-400/30 px-2 py-0.5 rounded-md">
                    <Cloud size={10} />
                    <span>Cloud Firestore Synced</span>
                  </span>
                </div>
                <h3 className="text-base font-black text-white tracking-tight mt-0.5">
                  Update Pantone TCX Database
                </h3>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
              title="Close"
            >
              <X size={18} />
            </button>
          </div>

          {/* Modal Sub-Tabs */}
          <div className="flex flex-wrap items-center gap-1.5 mt-4">
            <button
              type="button"
              onClick={() => setActiveTab('extract')}
              className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                activeTab === 'extract'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'bg-white/10 text-slate-300 hover:bg-white/20'
              }`}
            >
              <Palette size={13} />
              <span>Extract from Models</span>
              {missingModelColors.length > 0 && (
                <span
                  className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono font-black ${
                    activeTab === 'extract' ? 'bg-amber-100 text-amber-800' : 'bg-amber-400 text-slate-900'
                  }`}
                >
                  {missingModelColors.length} new
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('import')}
              className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                activeTab === 'import'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'bg-white/10 text-slate-300 hover:bg-white/20'
              }`}
            >
              <FileSpreadsheet size={13} />
              <span>Import Excel / CSV</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('paste')}
              className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                activeTab === 'paste'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'bg-white/10 text-slate-300 hover:bg-white/20'
              }`}
            >
              <ClipboardPaste size={13} />
              <span>Quick Batch Paste</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('manage')}
              className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                activeTab === 'manage'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'bg-white/10 text-slate-300 hover:bg-white/20'
              }`}
            >
              <ListChecks size={13} />
              <span>Custom & Updated Entries</span>
              <span
                className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono font-black ${
                  activeTab === 'manage' ? 'bg-indigo-100 text-indigo-700' : 'bg-white/20 text-white'
                }`}
              >
                {storedOverrides.length}
              </span>
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto flex-1 min-h-0 bg-slate-50/60 space-y-4">
          {activeTab === 'import' && (
            <div className="space-y-4">
              <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <h4 className="text-xs font-black text-slate-800">
                    Bulk Add or Update from Excel / CSV
                  </h4>
                  <p className="text-[11px] text-slate-500">
                    Upload the <strong>Export Excel</strong> file after editing/adding rows, or use our template. Unchanged built-in Pantone rows are skipped automatically.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleDownloadTemplate}
                  className="inline-flex items-center space-x-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold border border-slate-200 shrink-0 cursor-pointer transition-colors"
                >
                  <Download size={13} />
                  <span>Download Template</span>
                </button>
              </div>

              {/* Dropzone */}
              <div
                onDragOver={e => e.preventDefault()}
                onDrop={e => {
                  e.preventDefault();
                  const f = e.dataTransfer.files?.[0];
                  if (f) handleFileUpload(f);
                }}
                onClick={() => fileInputRef.current?.click()}
                className="border-2 border-dashed border-indigo-200 hover:border-indigo-400 bg-white hover:bg-indigo-50/30 rounded-2xl p-6 text-center cursor-pointer transition-all"
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  className="hidden"
                  onChange={e => {
                    const f = e.target.files?.[0];
                    if (f) handleFileUpload(f);
                    e.target.value = '';
                  }}
                />
                <Upload size={26} className="mx-auto text-indigo-500 mb-2" />
                <div className="text-xs font-black text-slate-800">
                  {fileName ? `Loaded: ${fileName}` : 'Click to choose Excel / CSV file, or drag & drop here'}
                </div>
                <div className="text-[11px] text-slate-400 mt-1">
                  Supports .xlsx, .xls, .csv with columns: Color Name, Pantone TCX Code, Hex Code, Category
                </div>
              </div>

              {parseError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-700 flex items-center space-x-2">
                  <AlertTriangle size={15} className="shrink-0" />
                  <span>{parseError}</span>
                </div>
              )}

              {filePreview && renderPreviewTable(filePreview)}
            </div>
          )}

          {activeTab === 'paste' && (
            <div className="space-y-4">
              <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-black text-slate-800">
                    Paste Rows from Excel / Google Sheets / CSV
                  </h4>
                  <span className="text-[10px] font-mono text-slate-400">
                    Format: Color Name, TCX Code, Hex, Category
                  </span>
                </div>
                <textarea
                  value={pasteText}
                  onChange={e => setPasteText(e.target.value)}
                  rows={6}
                  placeholder={`Sepia Rose\t18-1512 TCX\t#9E6B6E\tPinks\nMilo\t18-1230 TCX\t#6B4E3D\tBrowns\nBroken White\t\t#FDFBF7\tNeutrals`}
                  className="w-full rounded-xl border border-slate-200 p-3 text-xs font-mono text-slate-800 focus:outline-hidden focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                />
                <p className="text-[11px] text-slate-500">
                  Supports Tab-separated (direct copy-paste from Excel), Comma-separated, or Semicolon-separated rows.
                </p>
              </div>

              {pastePreview && renderPreviewTable(pastePreview)}
            </div>
          )}

          {activeTab === 'extract' && (
            <div className="space-y-4">
              {/* Summary Strip */}
              <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center space-x-2">
                    <h4 className="text-xs font-black text-slate-800">
                      Extract Colors from Existing Models ({catalogue.length} Models Scanned)
                    </h4>
                    {missingModelColors.length > 0 ? (
                      <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-black">
                        {missingModelColors.length} Not in Pantone DB
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-black">
                        All Matched
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Scans colors assigned to your existing catalogue models and orders. Any color not found in the Pantone library can be created as a <strong>New Custom Color</strong> with an adjustable swatch.
                  </p>
                </div>

                {/* Filter Toggle */}
                <div className="flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200 text-xs font-bold shrink-0">
                  <button
                    type="button"
                    onClick={() => setExtractFilter('missing')}
                    className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
                      extractFilter === 'missing'
                        ? 'bg-amber-500 text-white shadow-3xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Missing Only ({missingModelColors.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setExtractFilter('all')}
                    className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
                      extractFilter === 'all'
                        ? 'bg-white text-slate-900 shadow-3xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    All Model Colors ({extractedModelColors.length})
                  </button>
                </div>
              </div>

              {/* Toolbar: Search + Select All Missing */}
              {extractedModelColors.length > 0 && (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="relative flex-1">
                    <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={extractSearch}
                      onChange={e => setExtractSearch(e.target.value)}
                      placeholder="Filter extracted colors or model names..."
                      className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 bg-white text-xs focus:outline-hidden focus:ring-2 focus:ring-indigo-500/20"
                    />
                  </div>

                  {missingModelColors.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        const allSelected = selectedMissingKeys.length === missingModelColors.length;
                        setExtractDrafts(prev => {
                          const next = { ...prev };
                          missingModelColors.forEach(item => {
                            if (next[item.cleanKey]) {
                              next[item.cleanKey] = { ...next[item.cleanKey], selected: !allSelected };
                            }
                          });
                          return next;
                        });
                      }}
                      className="inline-flex items-center space-x-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 cursor-pointer shrink-0"
                    >
                      {selectedMissingKeys.length === missingModelColors.length ? (
                        <CheckSquare size={14} className="text-indigo-600" />
                      ) : (
                        <Square size={14} className="text-slate-400" />
                      )}
                      <span>
                        {selectedMissingKeys.length === missingModelColors.length
                          ? 'Deselect All Missing'
                          : `Select All Missing (${missingModelColors.length})`}
                      </span>
                    </button>
                  )}
                </div>
              )}

              {/* Extracted Color List */}
              {filteredExtractedList.length === 0 ? (
                <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-2">
                  <CheckCircle2 size={28} className="mx-auto text-emerald-500" />
                  <p className="text-xs font-black text-slate-800">
                    {extractedModelColors.length === 0
                      ? 'No Colors Found on Existing Models'
                      : missingModelColors.length === 0 && extractFilter === 'missing'
                        ? 'Every Model Color Already Exists in Pantone DB!'
                        : 'No Matching Model Colors Found'}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {missingModelColors.length === 0 && extractedModelColors.length > 0
                      ? 'All colors assigned to your existing models are registered in the Pantone library. Switch to "All Model Colors" to inspect them.'
                      : 'Add colors to your models or extract models from orders to populate model colors here.'}
                  </p>
                </div>
              ) : (
                <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden divide-y divide-slate-100">
                  {filteredExtractedList.map(item => {
                    if (item.existsInPantone && item.existingPantone) {
                      return (
                        <div
                          key={item.cleanKey}
                          className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-slate-50/40"
                        >
                          <div className="flex items-center space-x-3 min-w-0">
                            <div
                              className="w-8 h-8 rounded-xl border border-black/15 shrink-0"
                              style={{ backgroundColor: item.existingPantone.hex }}
                            />
                            <div className="min-w-0">
                              <div className="flex items-center flex-wrap gap-1.5">
                                <span className="text-xs font-black text-slate-900">{item.name}</span>
                                <span className="px-1.5 py-0.2 rounded bg-emerald-100 text-emerald-800 text-[9px] font-black uppercase">
                                  In Pantone DB
                                </span>
                                {item.existingPantone.isCustom && (
                                  <span className="px-1.5 py-0.2 rounded bg-amber-100 text-amber-800 text-[9px] font-black uppercase">
                                    Custom
                                  </span>
                                )}
                              </div>
                              <div className="text-[10.5px] text-slate-500 flex items-center flex-wrap gap-1.5 mt-0.5">
                                <span className="font-mono font-bold text-slate-700">
                                  {isOfficialTCXCode(item.existingPantone.code)
                                    ? item.existingPantone.code
                                    : item.existingPantone.name}
                                </span>
                                <span>•</span>
                                <span className="inline-flex items-center space-x-1">
                                  <Package size={10} />
                                  <span>{item.models.join(', ')}</span>
                                </span>
                              </div>
                            </div>
                          </div>
                          <span className="text-[10px] font-mono text-slate-400 shrink-0">
                            {item.existingPantone.hex}
                          </span>
                        </div>
                      );
                    }

                    const draft = extractDrafts[item.cleanKey] || {
                      selected: true,
                      name: item.name,
                      hex: item.suggestedHex,
                      category: item.suggestedCategory,
                      code: '',
                    };

                    const updateDraft = (patch: Partial<ExtractColorDraft>) => {
                      setExtractDrafts(prev => ({
                        ...prev,
                        [item.cleanKey]: {
                          ...draft,
                          ...patch,
                        },
                      }));
                    };

                    return (
                      <div
                        key={item.cleanKey}
                        className={`p-3 transition-colors ${
                          draft.selected ? 'bg-amber-50/35' : 'bg-white opacity-70'
                        }`}
                      >
                        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                          {/* Left: Checkbox + Swatch Picker + Model Info */}
                          <div className="flex items-start space-x-3 min-w-0 flex-1">
                            <button
                              type="button"
                              onClick={() => updateDraft({ selected: !draft.selected })}
                              className="mt-1.5 text-slate-600 hover:text-indigo-600 cursor-pointer shrink-0"
                              title={draft.selected ? 'Deselect color' : 'Select color to create'}
                            >
                              {draft.selected ? (
                                <CheckSquare size={16} className="text-indigo-600" />
                              ) : (
                                <Square size={16} className="text-slate-400" />
                              )}
                            </button>

                            <label
                              className="relative w-9 h-9 rounded-xl border border-black/20 shrink-0 cursor-pointer overflow-hidden shadow-3xs"
                              style={{ backgroundColor: draft.hex }}
                              title="Pick swatch color"
                            >
                              <input
                                type="color"
                                value={draft.hex.startsWith('#') && draft.hex.length === 7 ? draft.hex : '#94A3B8'}
                                onChange={e => updateDraft({ hex: e.target.value.toUpperCase() })}
                                className="opacity-0 absolute inset-0 w-full h-full cursor-pointer"
                              />
                            </label>

                            <div className="min-w-0 flex-1">
                              <div className="flex items-center flex-wrap gap-1.5">
                                <input
                                  type="text"
                                  value={draft.name}
                                  onChange={e => updateDraft({ name: e.target.value })}
                                  className="px-2 py-0.5 rounded-lg border border-slate-200 bg-white text-xs font-black text-slate-900 focus:outline-hidden focus:border-indigo-500 w-40 sm:w-48"
                                />
                                <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-200 text-[9px] font-black uppercase">
                                  Missing → New Custom
                                </span>
                              </div>
                              <div className="text-[10.5px] text-slate-500 flex items-center flex-wrap gap-1 mt-1">
                                <Package size={10} className="text-slate-400 shrink-0" />
                                <span className="font-semibold text-slate-600">
                                  Used by {item.modelCount} model{item.modelCount === 1 ? '' : 's'}:
                                </span>
                                <span className="font-mono text-[10px] text-slate-500 truncate max-w-md">
                                  {item.models.join(', ')}
                                </span>
                              </div>
                            </div>
                          </div>

                          {/* Right: Hex, Category, Optional TCX */}
                          <div className="flex flex-wrap items-center gap-2 pl-7 lg:pl-0 shrink-0">
                            <input
                              type="text"
                              value={draft.hex}
                              onChange={e => updateDraft({ hex: e.target.value.toUpperCase() })}
                              placeholder="#HEX"
                              className="w-20 px-2 py-1 rounded-lg border border-slate-200 bg-white text-[11px] font-mono font-bold text-slate-700 focus:outline-hidden focus:border-indigo-500"
                              title="Hex swatch color"
                            />
                            <select
                              value={draft.category}
                              onChange={e =>
                                updateDraft({
                                  category: e.target.value as NonNullable<PantoneColor['category']>,
                                })
                              }
                              className="px-2 py-1 rounded-lg border border-slate-200 bg-white text-[11px] font-semibold text-slate-700 focus:outline-hidden focus:border-indigo-500"
                              title="Palette category"
                            >
                              {PANTONE_CATEGORIES.map(cat => (
                                <option key={cat} value={cat}>
                                  {cat}
                                </option>
                              ))}
                            </select>
                            <input
                              type="text"
                              value={draft.code}
                              onChange={e => updateDraft({ code: e.target.value })}
                              placeholder="Optional TCX"
                              className="w-28 px-2 py-1 rounded-lg border border-slate-200 bg-white text-[11px] font-mono text-slate-700 focus:outline-hidden focus:border-indigo-500"
                              title="Leave blank to create as a Custom Color, or enter NN-NNNN TCX"
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {activeTab === 'manage' && (
            <div className="space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="relative flex-1">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={manageSearch}
                    onChange={e => setManageSearch(e.target.value)}
                    placeholder="Filter custom & updated colors by name, TCX code, or hex..."
                    className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 bg-white text-xs focus:outline-hidden focus:ring-2 focus:ring-indigo-500/20"
                  />
                </div>

                {storedOverrides.length > 0 && (
                  confirmClearAll ? (
                    <div className="flex items-center space-x-1.5 bg-rose-50 border border-rose-200 rounded-xl px-2.5 py-1.5">
                      <span className="text-[11px] font-bold text-rose-800">Reset all {storedOverrides.length}?</span>
                      <button
                        type="button"
                        onClick={handleResetAll}
                        className="px-2 py-0.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[10px] font-black cursor-pointer"
                      >
                        Confirm
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmClearAll(false)}
                        className="px-2 py-0.5 rounded-lg bg-white text-slate-600 border border-slate-200 text-[10px] font-bold cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmClearAll(true)}
                      className="inline-flex items-center space-x-1.5 px-3 py-2 rounded-xl text-xs font-bold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 cursor-pointer shrink-0"
                    >
                      <Trash2 size={13} />
                      <span>Reset All Updates</span>
                    </button>
                  )
                )}
              </div>

              {filteredManageList.length === 0 ? (
                <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-2">
                  <CheckCircle2 size={28} className="mx-auto text-emerald-500" />
                  <p className="text-xs font-black text-slate-800">
                    {storedOverrides.length === 0
                      ? 'No Custom Overrides or Additions Stored Yet'
                      : 'No Matching Updated Entries Found'}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Use Extract from Models, Import Excel/CSV, or Quick Batch Paste tabs, or edit any swatch card to customize the Pantone database.
                  </p>
                </div>
              ) : (
                <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden divide-y divide-slate-100">
                  {filteredManageList.map((entry, idx) => (
                    <div
                      key={`${entry.name}-${entry.code}-${idx}`}
                      className="p-3 flex items-center justify-between gap-3 hover:bg-slate-50/70"
                    >
                      <div className="flex items-center space-x-3 min-w-0">
                        <div
                          className="w-9 h-9 rounded-xl border border-black/15 shrink-0 shadow-3xs"
                          style={{ backgroundColor: entry.hex }}
                        />
                        <div className="min-w-0">
                          <div className="flex items-center space-x-2">
                            <span className="text-xs font-black text-slate-900 truncate">{entry.name}</span>
                            {entry.isCustom ? (
                              <span className="px-1.5 py-0.2 rounded bg-amber-100 text-amber-800 text-[9px] font-black uppercase">
                                Custom
                              </span>
                            ) : (
                              <span className="px-1.5 py-0.2 rounded bg-indigo-100 text-indigo-800 text-[9px] font-black uppercase">
                                Standard TCX
                              </span>
                            )}
                          </div>
                          <div className="text-[10.5px] font-mono text-slate-500 flex items-center space-x-2 mt-0.5">
                            <span>{isOfficialTCXCode(entry.code) ? entry.code : 'No TCX'}</span>
                            <span>•</span>
                            <span>{entry.hex}</span>
                            <span>•</span>
                            <span className="font-sans font-semibold">{entry.category || 'Custom'}</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center space-x-1.5 shrink-0">
                        {onEditEntry && (
                          <button
                            type="button"
                            onClick={() => {
                              onEditEntry(entry);
                              onClose();
                            }}
                            className="inline-flex items-center space-x-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-slate-100 hover:bg-indigo-50 text-slate-700 hover:text-indigo-700 cursor-pointer"
                            title="Edit entry"
                          >
                            <Edit2 size={12} />
                            <span>Edit</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleRemoveSingle(entry.name)}
                          className="inline-flex items-center space-x-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-rose-50 hover:bg-rose-100 text-rose-700 cursor-pointer"
                          title="Remove update / restore default"
                        >
                          <RotateCcw size={12} />
                          <span>Remove</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 bg-white border-t border-slate-200 flex items-center justify-between gap-3 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
          >
            Close
          </button>

          {activeTab === 'extract' && selectedMissingKeys.length > 0 && (
            <button
              type="button"
              onClick={handleCreateCustomFromModels}
              className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-black shadow-md flex items-center space-x-2 cursor-pointer"
            >
              <Sparkles size={14} />
              <span>
                Create {selectedMissingKeys.length} New Custom Color{selectedMissingKeys.length === 1 ? '' : 's'}
              </span>
            </button>
          )}

          {activeTab === 'import' && filePreview && (filePreview.newCount + filePreview.updateCount > 0) && (
            <button
              type="button"
              onClick={() => handleApplyRows(parsedFileRows, 'file')}
              className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black shadow-md flex items-center space-x-2 cursor-pointer"
            >
              <Sparkles size={14} />
              <span>
                Apply {filePreview.newCount + filePreview.updateCount} Updates to Pantone DB
              </span>
            </button>
          )}

          {activeTab === 'paste' && pastePreview && (pastePreview.newCount + pastePreview.updateCount > 0) && (
            <button
              type="button"
              onClick={() => handleApplyRows(pastedRows, 'paste')}
              className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black shadow-md flex items-center space-x-2 cursor-pointer"
            >
              <Sparkles size={14} />
              <span>
                Apply {pastePreview.newCount + pastePreview.updateCount} Entries to Pantone DB
              </span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
