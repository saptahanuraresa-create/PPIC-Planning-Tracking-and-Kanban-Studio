import React, { useState, useRef, useMemo } from 'react';
import {
  parseExcelFile,
  downloadExcelTemplate,
  parseSimpleWeeklyExcelFile,
  parseSimpleWeeklyText,
  resolveSimplePlanOrders,
  downloadSimpleWeeklyTemplate,
  SimplePlanRow
} from '../utils/excel';
import {
  ProductionOrder,
  ModelCatalogueItem,
  ModelLeadTimesMap,
  OvertimeConfigsMap
} from '../types';
import {
  Upload,
  FileSpreadsheet,
  AlertCircle,
  CheckCircle2,
  RefreshCcw,
  Download,
  X,
  Calendar,
  Sparkles,
  ClipboardPaste,
  Trash2,
  Plus
} from 'lucide-react';
import { toUpperCase } from '../utils/textHelper';
import { calculateStageDueDates, formatLocalDate, getAdjustedDueDate } from '../utils/dateHelper';
import { useEscapeKey } from '../hooks/useEscapeKey';

interface ImportDialogProps {
  onImportComplete: (newOrders: Partial<ProductionOrder>[], fileName: string, appendOnly: boolean) => void;
  onClose: () => void;
  existingOrders?: ProductionOrder[];
  processes?: string[];
  offDays?: string[];
  ovtDays?: string[];
  ovtConfigs?: OvertimeConfigsMap;
  modelLeadTimes?: ModelLeadTimesMap;
  modelCatalogue?: ModelCatalogueItem[];
  defaultMonth?: string;
  defaultLine?: string;
}

type ImportFormatMode = 'standard' | 'simple';

export default function ImportDialog({
  onImportComplete,
  onClose,
  existingOrders = [],
  processes = ['Cutting', 'Sewing', 'Finish Good'],
  offDays = [],
  ovtDays = [],
  ovtConfigs,
  modelLeadTimes,
  modelCatalogue = [],
  defaultMonth,
  defaultLine = 'Line 1'
}: ImportDialogProps) {
  const initialMonth =
    defaultMonth && /^\d{4}-\d{2}$/.test(defaultMonth)
      ? defaultMonth
      : formatLocalDate(new Date()).substring(0, 7);

  const initialDefaultStatus = processes.find(p => p.toLowerCase() === 'start') || processes[0] || 'Cutting';

  const [importFormat, setImportFormat] = useState<ImportFormatMode>('standard');
  const [dragActive, setDragActive] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [appendOnly, setAppendOnly] = useState(false);

  // Standard parsed state
  const [parsedData, setParsedData] = useState<{
    orders: Partial<ProductionOrder>[];
    unmappedColumns: string[];
    mappedFields: Record<string, string>;
    fileName: string;
  } | null>(null);

  // Simple Weekly Plan state
  const [targetMonth, setTargetMonth] = useState<string>(initialMonth);
  const [defaultStartStatus, setDefaultStartStatus] = useState<string>(initialDefaultStatus);
  const [pasteText, setPasteText] = useState<string>('');
  const [simpleRows, setSimpleRows] = useState<SimplePlanRow[] | null>(null);
  const [simpleMeta, setSimpleMeta] = useState<{
    sourceName: string;
    mappedHeaders: Record<string, string>;
    usedHeaderlessMode: boolean;
  } | null>(null);
  const [dueDateOverrides, setDueDateOverrides] = useState<Record<string, string>>({});

  const fileInputRef = useRef<HTMLInputElement>(null);
  useEscapeKey(onClose, true);

  const resolvedSimpleOrders = useMemo(() => {
    if (!simpleRows || simpleRows.length === 0) return [];
    const base = resolveSimplePlanOrders(simpleRows, {
      targetMonth,
      defaultStatus: defaultStartStatus,
      defaultLine,
      existingOrders,
      offDays,
      ovtDays,
      ovtConfigs,
      modelLeadTimes,
      modelCatalogue
    });

    return base.map(ord => {
      const cardKey = `${ord._sourceRowIndex}-${ord._cardNumberInRow}`;
      const overrideDate = dueDateOverrides[cardKey];
      if (!overrideDate || !/^\d{4}-\d{2}-\d{2}$/.test(overrideDate)) return ord;
      const adjusted = getAdjustedDueDate(overrideDate, offDays, ovtDays, ovtConfigs);
      const stages = calculateStageDueDates(
        adjusted,
        offDays,
        ovtDays,
        ord.styleCode,
        modelLeadTimes,
        ovtConfigs
      );
      return {
        ...ord,
        originalDueDate: overrideDate,
        dueDate: adjusted,
        cuttingDueDate: ord._isCmt ? undefined : stages.cuttingDueDate,
        sewingDueDate: stages.sewingDueDate
      };
    });
  }, [
    simpleRows,
    targetMonth,
    defaultStartStatus,
    defaultLine,
    existingOrders,
    offDays,
    ovtDays,
    ovtConfigs,
    modelLeadTimes,
    modelCatalogue,
    dueDateOverrides
  ]);

  const simpleTotals = useMemo(() => {
    const totalPcs = resolvedSimpleOrders.reduce((sum, o) => sum + (Number(o.quantity) || 0), 0);
    const cmtCount = resolvedSimpleOrders.filter(o => o._isCmt).length;
    const catMatchCount = resolvedSimpleOrders.filter(o => o._matchedCatalogue).length;
    const autoLineCount = resolvedSimpleOrders.filter(o => o._autoLine).length;
    return { totalPcs, cmtCount, catMatchCount, autoLineCount };
  }, [resolvedSimpleOrders]);

  const buyerSuggestions = useMemo(() => {
    const set = new Set<string>();
    existingOrders.forEach(o => {
      const c = (o.customer || '').trim();
      if (c && c.toLowerCase() !== 'direct retailer') set.add(c);
    });
    simpleRows?.forEach(r => {
      const c = (r.customer || '').trim();
      if (c) set.add(c);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [existingOrders, simpleRows]);

  const switchFormat = (mode: ImportFormatMode) => {
    setImportFormat(mode);
    setError(null);
  };

  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === 'dragenter' || e.type === 'dragover') {
      setDragActive(true);
    } else if (e.type === 'dragleave') {
      setDragActive(false);
    }
  };

  const processFile = async (file: File) => {
    setLoading(true);
    setError(null);
    try {
      if (importFormat === 'simple') {
        const res = await parseSimpleWeeklyExcelFile(file);
        if (res.rows.length === 0) {
          throw new Error(
            'No valid rows found. Make sure columns include Model Name, Target, Line, and Week (1-5).'
          );
        }
        setSimpleRows(res.rows);
        setSimpleMeta({
          sourceName: file.name,
          mappedHeaders: res.mappedHeaders,
          usedHeaderlessMode: res.usedHeaderlessMode
        });
        setDueDateOverrides({});
        setParsedData(null);
        return;
      }

      const result = await parseExcelFile(file);
      if (result.isSimpleWeeklyFormat && result.simpleParsed) {
        if (result.simpleParsed.rows.length === 0) {
          throw new Error(
            'Detected Simple Weekly Plan format, but no valid rows were found.'
          );
        }
        setImportFormat('simple');
        setSimpleRows(result.simpleParsed.rows);
        setSimpleMeta({
          sourceName: file.name,
          mappedHeaders: result.simpleParsed.mappedHeaders,
          usedHeaderlessMode: result.simpleParsed.usedHeaderlessMode
        });
        setDueDateOverrides({});
        setParsedData(null);
        return;
      }

      if (result.orders.length === 0) {
        throw new Error(
          'No valid Production Order rows found. Make sure you have "Order Number" or "Style Code" columns, or switch to Simple Weekly Plan mode.'
        );
      }
      setParsedData({
        orders: result.orders,
        unmappedColumns: result.unmappedColumns,
        mappedFields: result.mappedFields,
        fileName: file.name
      });
      setSimpleRows(null);
      setSimpleMeta(null);
    } catch (err: any) {
      setError(err.message || 'An error occurred while parsing the file.');
    } finally {
      setLoading(false);
    }
  };

  const handleParsePastedRows = () => {
    setError(null);
    const trimmed = pasteText.trim();
    if (!trimmed) {
      setError('Paste at least one row with Model Name, Target, Line, and Week.');
      return;
    }
    const res = parseSimpleWeeklyText(trimmed);
    if (res.rows.length === 0) {
      setError(
        'Could not parse any rows. Format each line as: Model Name, Target, Line, Week (tab or comma separated).'
      );
      return;
    }
    setSimpleRows(res.rows);
    setSimpleMeta({
      sourceName: `Quick Paste (${targetMonth})`,
      mappedHeaders: res.mappedHeaders,
      usedHeaderlessMode: res.usedHeaderlessMode
    });
    setDueDateOverrides({});
  };

  const handleAddBlankSimpleRow = () => {
    setSimpleRows(prev => [
      ...(prev || []),
      {
        modelName: modelCatalogue[0]?.name || '',
        targetCount: 1,
        line: '',
        week: 1,
        customer: buyerSuggestions[0] || ''
      }
    ]);
    if (!simpleMeta) {
      setSimpleMeta({
        sourceName: `Manual Plan (${targetMonth})`,
        mappedHeaders: { Model: 'modelName', Target: 'targetCount', Line: 'line', Week: 'week', Buyer: 'customer' },
        usedHeaderlessMode: false
      });
    }
  };

  const updateSimpleRow = (idx: number, patch: Partial<SimplePlanRow>) => {
    setSimpleRows(prev => {
      if (!prev) return prev;
      return prev.map((r, i) => (i === idx ? { ...r, ...patch } : r));
    });
    if (patch.week !== undefined || patch.line !== undefined || patch.targetCount !== undefined) {
      setDueDateOverrides(prev => {
        const next: Record<string, string> = {};
        const prefix = `${idx}-`;
        Object.entries(prev).forEach(([k, v]) => {
          if (!k.startsWith(prefix)) next[k] = v;
        });
        return next;
      });
    }
  };

  const removeSimpleRow = (idx: number) => {
    setSimpleRows(prev => {
      if (!prev) return prev;
      const next = prev.filter((_, i) => i !== idx);
      return next.length > 0 ? next : null;
    });
    setDueDateOverrides(prev => {
      const next: Record<string, string> = {};
      Object.entries(prev).forEach(([k, v]) => {
        const dash = k.indexOf('-');
        if (dash <= 0) return;
        const rIdx = Number(k.substring(0, dash));
        const suffix = k.substring(dash);
        if (rIdx < idx) next[k] = v;
        else if (rIdx > idx) next[`${rIdx - 1}${suffix}`] = v;
      });
      return next;
    });
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);

    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      processFile(e.dataTransfer.files[0]);
    }
  };

  const handleFileInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      processFile(e.target.files[0]);
    }
  };

  const onButtonClick = () => {
    fileInputRef.current?.click();
  };

  const handleApplyImport = () => {
    if (importFormat === 'simple' && resolvedSimpleOrders.length > 0) {
      const sanitizedOrders: Partial<ProductionOrder>[] = resolvedSimpleOrders
        .filter(o => (o.styleCode || '').trim().length > 0)
        .map(
          ({
            _rowIndex,
            _sourceRowIndex,
            _cardNumberInRow,
            _cardsInRow,
            _cardFraction,
            _unitTargetQty,
            _week,
            _month,
            _isCmt,
            _matchedCatalogue,
            _hasCatalogueTarget,
            _autoLine,
            ...cleanOrder
          }) => cleanOrder
        );
      if (sanitizedOrders.length === 0) {
        setError('Please enter a Model Name for at least one row before importing.');
        return;
      }
      onImportComplete(
        sanitizedOrders,
        simpleMeta?.sourceName || `Simple_Weekly_Plan_${targetMonth}`,
        true
      );
      return;
    }

    if (!parsedData) return;
    onImportComplete(parsedData.orders, parsedData.fileName, appendOnly);
  };

  const hasReadyImport =
    importFormat === 'simple'
      ? resolvedSimpleOrders.some(o => (o.styleCode || '').trim().length > 0)
      : Boolean(parsedData && parsedData.orders.length > 0);

  const formattedMonthLabel = useMemo(() => {
    if (!targetMonth || !/^\d{4}-\d{2}$/.test(targetMonth)) return targetMonth;
    const [y, m] = targetMonth.split('-').map(Number);
    return new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  }, [targetMonth]);

  const lineOptions = ['Line 1', 'Line 2', 'Line 3'];

  return (
    <div
      id="import-dialog-overlay"
      className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-fade-in"
    >
      <div
        id="import-dialog-content"
        className="bg-white rounded-2xl w-full max-w-3xl border border-slate-100 shadow-xl overflow-hidden flex flex-col max-h-[92vh]"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-slate-50/70 shrink-0">
          <div className="flex items-center space-x-2.5">
            <span className="p-2 rounded-lg bg-indigo-50 text-indigo-600">
              <FileSpreadsheet size={18} />
            </span>
            <div>
              <h3 className="font-bold text-slate-800 tracking-tight">Excel / Schedule Import</h3>
              <p className="text-xs text-slate-500 font-medium leading-relaxed">
                Choose full PO sync or quick weekly planning by Model, Target, Line, Week, and Buyer
              </p>
            </div>
          </div>
          <button
            id="close-import-btn"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 p-1.5 hover:bg-slate-100 rounded-full transition-colors cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {/* Format Mode Switcher */}
        <div className="px-6 pt-4 pb-2 bg-white border-b border-slate-100 shrink-0">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => switchFormat('standard')}
              className={`flex items-start gap-2.5 p-3 rounded-xl border text-left transition-all cursor-pointer ${
                importFormat === 'standard'
                  ? 'bg-indigo-50/80 border-indigo-300 ring-2 ring-indigo-500/15'
                  : 'bg-slate-50/60 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <span className="p-1.5 rounded-lg bg-white border border-slate-200/80 text-indigo-600 shrink-0">
                <FileSpreadsheet size={15} />
              </span>
              <div className="min-w-0">
                <span className="text-xs font-extrabold text-slate-800 block">
                  Standard Full Schedule
                </span>
                <span className="text-[10.5px] text-slate-500 font-medium block mt-0.5">
                  Sync existing PO numbers, full dates, status, and customer columns
                </span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => switchFormat('simple')}
              className={`flex items-start gap-2.5 p-3 rounded-xl border text-left transition-all cursor-pointer ${
                importFormat === 'simple'
                  ? 'bg-emerald-50/80 border-emerald-300 ring-2 ring-emerald-500/15'
                  : 'bg-slate-50/60 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <span className="p-1.5 rounded-lg bg-white border border-slate-200/80 text-emerald-600 shrink-0">
                <Sparkles size={15} />
              </span>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-extrabold text-slate-800">
                    Simple Weekly Plan
                  </span>
                  <span className="px-1.5 py-0.2 rounded bg-emerald-100 text-emerald-800 text-[9px] font-black uppercase">
                    5 Columns
                  </span>
                </div>
                <span className="text-[10.5px] text-slate-500 font-medium block mt-0.5">
                  Model Name, Target, Line, Week &amp; Buyer — auto-builds PO cards &amp; dates
                </span>
              </div>
            </button>
          </div>
        </div>

        {/* Content Area */}
        <div className="p-6 overflow-y-auto flex-1 min-h-0 space-y-4">
          {error && (
            <div
              id="import-error-alert"
              className="p-3.5 rounded-xl bg-rose-50 border border-rose-100 flex items-start space-x-3 text-rose-700 text-xs"
            >
              <AlertCircle size={16} className="shrink-0 mt-0.5" />
              <div>
                <span className="font-bold">Parsing failed:</span> {error}
              </div>
            </div>
          )}

          {importFormat === 'standard' ? (
            !parsedData ? (
              <div className="space-y-5">
                <div className="text-slate-600 text-xs leading-relaxed space-y-2">
                  <p>
                    Upload a full spreadsheet (<strong className="text-slate-800">.xlsx, .xls, .csv</strong>) to update existing POs or create new cards.
                    Existing <strong className="text-slate-800">Order Numbers</strong> are <strong>synced and updated</strong>.
                  </p>
                  <div className="flex flex-wrap items-center gap-3 pt-1">
                    <button
                      id="download-template-btn"
                      type="button"
                      onClick={downloadExcelTemplate}
                      className="flex items-center space-x-1.5 text-xs text-indigo-600 hover:text-indigo-800 font-semibold bg-indigo-50/50 hover:bg-indigo-50 px-2.5 py-1.5 rounded-lg border border-indigo-100 transition-all cursor-pointer"
                    >
                      <Download size={14} />
                      <span>Download Standard Template</span>
                    </button>
                    <span className="text-slate-400">
                      or drop a Simple Weekly Plan file (Model, Target, Line, Week, Buyer) — we auto-detect it too.
                    </span>
                  </div>
                </div>

                {/* Drag-and-drop Box */}
                <div
                  id="drop-zone"
                  onDragEnter={handleDrag}
                  onDragOver={handleDrag}
                  onDragLeave={handleDrag}
                  onDrop={handleDrop}
                  onClick={onButtonClick}
                  className={`border-2 border-dashed rounded-2xl p-8 flex flex-col items-center justify-center cursor-pointer transition-all ${
                    dragActive
                      ? 'border-indigo-500 bg-indigo-50/40 scale-[0.99] shadow-xs'
                      : 'border-slate-200 hover:border-indigo-400 hover:bg-slate-50/30'
                  }`}
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    onChange={handleFileInput}
                    className="hidden"
                  />

                  {loading ? (
                    <div className="flex flex-col items-center space-y-3.5">
                      <RefreshCcw size={28} className="text-indigo-600 animate-spin" />
                      <span className="text-xs font-semibold text-slate-500">Reading spreadsheets...</span>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center space-y-3">
                      <div className="p-3 bg-slate-50 border border-slate-100 rounded-xl text-slate-400 shadow-2xs">
                        <Upload size={24} className="text-indigo-500" />
                      </div>
                      <div className="text-center">
                        <p className="text-sm font-bold text-slate-700">Drag and drop file here</p>
                        <p className="text-xs text-slate-400 mt-1 font-medium">
                          Accepts Microsoft Excel (.xlsx/.xls) or CSV
                        </p>
                      </div>
                      <span className="text-xs font-bold text-indigo-600 px-3 py-1 bg-indigo-50 rounded-full hover:bg-indigo-100 transition-colors">
                        Select Files manually
                      </span>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50 border border-slate-100 text-xs">
                  <div className="flex items-center space-x-2.5">
                    <span className="text-emerald-600 font-semibold flex items-center space-x-1">
                      <CheckCircle2 size={16} />
                      <span>Loaded:</span>
                    </span>
                    <span className="text-slate-800 font-bold truncate max-w-[240px]">
                      {parsedData.fileName}
                    </span>
                  </div>
                  <button
                    id="reset-file-btn"
                    type="button"
                    onClick={() => setParsedData(null)}
                    className="text-xs text-slate-500 hover:text-slate-800 font-bold flex items-center space-x-1 cursor-pointer"
                  >
                    <RefreshCcw size={12} />
                    <span>Choose Another</span>
                  </button>
                </div>

                <div className="p-3.5 bg-indigo-50/40 border border-indigo-100/50 rounded-xl text-xs space-y-2">
                  <span className="font-bold text-indigo-950 block">Automatic Column Mapping Summary</span>
                  <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 font-medium text-slate-600 text-[11px]">
                    {Object.entries(parsedData.mappedFields).map(([excelHeader, internalKey]) => (
                      <div key={excelHeader} className="flex justify-between border-b border-indigo-100/30 pb-0.5">
                        <span className="text-slate-500 font-normal">Excel: &quot;{excelHeader}&quot;</span>
                        <span className="text-indigo-700 font-bold">→ {internalKey}</span>
                      </div>
                    ))}
                  </div>
                  {parsedData.unmappedColumns.length > 0 && (
                    <div className="pt-2 text-[10px] text-slate-400 border-t border-indigo-100/30">
                      <span className="font-semibold text-slate-500">Ignored Columns:</span>{' '}
                      {parsedData.unmappedColumns.join(', ')}
                    </div>
                  )}
                </div>

                <div className="p-4 bg-slate-50 border border-slate-100 rounded-xl space-y-3 shadow-3xs">
                  <span className="text-[10px] font-extrabold text-slate-400 uppercase tracking-wider block">
                    Import Strategy Selection
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => setAppendOnly(false)}
                      className={`flex flex-col text-left p-3 rounded-xl border transition-all cursor-pointer ${
                        !appendOnly
                          ? 'bg-indigo-50/70 border-indigo-250 ring-2 ring-indigo-500/10'
                          : 'bg-white border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-center space-x-2">
                        <span className="text-base">🔄</span>
                        <span className="text-xs font-bold text-slate-800">Sync &amp; Update Existing</span>
                      </div>
                      <p className="text-[10px] text-slate-500 mt-1.5 leading-relaxed font-medium">
                        Overwrites matched PO Numbers with new data values from the spreadsheet, and adds new cards for non-matching ones.
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => setAppendOnly(true)}
                      className={`flex flex-col text-left p-3 rounded-xl border transition-all cursor-pointer ${
                        appendOnly
                          ? 'bg-indigo-50/70 border-indigo-250 ring-2 ring-indigo-500/10'
                          : 'bg-white border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-center space-x-2">
                        <span className="text-base">➕</span>
                        <span className="text-xs font-bold text-slate-800">Add as New Cards Only</span>
                      </div>
                      <p className="text-[10px] text-slate-500 mt-1.5 leading-relaxed font-medium">
                        Never replaces or modifies any cards. Forces every single row to be added as a fresh, separate card.
                      </p>
                    </button>
                  </div>
                </div>

                <div>
                  <span className="text-xs font-bold text-slate-700 mb-2.5 block">
                    Previewing parsed records ({parsedData.orders.length} total rows)
                  </span>
                  <div className="border border-slate-100 rounded-xl overflow-auto shadow-2xs max-h-48">
                    <table className="w-full text-left text-xs border-collapse min-w-[550px]">
                      <thead className="bg-slate-50 text-slate-500 font-semibold border-b border-slate-100 sticky top-0">
                        <tr>
                          <th className="p-2.5">PO #</th>
                          <th className="p-2.5">Style</th>
                          <th className="p-2.5">Customer</th>
                          <th className="p-2.5 text-right">Qty</th>
                          <th className="p-2.5">Status</th>
                          <th className="p-2.5">Priority</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-slate-700">
                        {parsedData.orders.slice(0, 5).map((ord, idx) => (
                          <tr key={idx} className="hover:bg-slate-50/50">
                            <td className="p-2.5 font-bold text-slate-800">
                              {ord.orderNumber ? toUpperCase(ord.orderNumber) : '-'}
                            </td>
                            <td className="p-2.5 font-mono text-[11px] text-slate-600">
                              {ord.styleCode || '-'}
                            </td>
                            <td className="p-2.5 max-w-[120px] truncate">{ord.customer || '-'}</td>
                            <td className="p-2.5 text-right font-semibold">
                              {ord.quantity?.toLocaleString() || '0'}
                            </td>
                            <td className="p-2.5">
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                  ord.status === 'Sewing'
                                    ? 'bg-amber-50 text-amber-600 border border-amber-100'
                                    : ord.status === 'Finish Good'
                                      ? 'bg-emerald-50 text-emerald-600 border border-emerald-100'
                                      : 'bg-sky-50 text-sky-600 border border-sky-100'
                                }`}
                              >
                                {ord.status || 'Cutting'}
                              </span>
                            </td>
                            <td className="p-2.5">
                              <span
                                className={`font-bold ${
                                  ord.priority === 'High'
                                    ? 'text-rose-500'
                                    : ord.priority === 'Low'
                                      ? 'text-slate-400'
                                      : 'text-amber-500'
                                }`}
                              >
                                {ord.priority || 'Medium'}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {parsedData.orders.length > 5 && (
                    <p className="text-[10px] text-slate-400 mt-1.5 text-right">
                      And {parsedData.orders.length - 5} more orders...
                    </p>
                  )}
                </div>
              </div>
            )
          ) : (
            /* SIMPLE WEEKLY PLAN MODE */
            <div className="space-y-4">
              {/* Target Month & Default Stage Config Strip */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200/80">
                <div>
                  <label className="text-[10px] font-black uppercase tracking-wider text-slate-500 flex items-center gap-1.5 mb-1.5">
                    <Calendar size={12} className="text-emerald-600" />
                    <span>Target Month</span>
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="month"
                      value={targetMonth}
                      onChange={e => {
                        if (e.target.value) {
                          setTargetMonth(e.target.value);
                          setDueDateOverrides({});
                        }
                      }}
                      className="flex-1 px-3 py-1.5 text-xs font-bold text-slate-800 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-400"
                    />
                    <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1.5 rounded-lg shrink-0">
                      {formattedMonthLabel}
                    </span>
                  </div>
                </div>

                <div>
                  <label className="text-[10px] font-black uppercase tracking-wider text-slate-500 block mb-1.5">
                    Initial Stage (Non-CMT Models)
                  </label>
                  <div className="flex items-center gap-2">
                    <select
                      value={defaultStartStatus}
                      onChange={e => setDefaultStartStatus(e.target.value)}
                      className="flex-1 px-3 py-1.5 text-xs font-bold text-slate-800 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-400"
                    >
                      {processes.map(proc => (
                        <option key={proc} value={proc}>
                          {proc}
                        </option>
                      ))}
                    </select>
                    <span className="text-[10px] font-bold text-sky-700 bg-sky-50 border border-sky-200 px-2 py-1.5 rounded-lg shrink-0">
                      CMT → Start
                    </span>
                  </div>
                </div>
              </div>

              {!simpleRows ? (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                    <p>
                      Provide <strong className="text-slate-800">Model Name</strong>,{' '}
                      <strong className="text-slate-800">Target</strong> (number of cards from Model Catalogue, e.g.{' '}
                      <span className="font-mono font-bold text-slate-800">2</span> = 2 PO cards),{' '}
                      <strong className="text-slate-800">Line</strong> (leave empty to auto-balance across Line 1, Line 2 &amp; Line 3),{' '}
                      <strong className="text-slate-800">Week (1–5)</strong>, and optional{' '}
                      <strong className="text-slate-800">Buyer</strong>.
                    </p>
                    <button
                      type="button"
                      onClick={() => downloadSimpleWeeklyTemplate(targetMonth, modelCatalogue)}
                      className="flex items-center space-x-1.5 text-xs text-emerald-700 hover:text-emerald-900 font-bold bg-emerald-50 hover:bg-emerald-100 px-3 py-1.5 rounded-lg border border-emerald-200 transition-all cursor-pointer shrink-0"
                    >
                      <Download size={14} />
                      <span>Download Simple Template (.xlsx)</span>
                    </button>
                  </div>

                  {/* Option A: Drag & Drop File */}
                  <div
                    id="drop-zone-simple"
                    onDragEnter={handleDrag}
                    onDragOver={handleDrag}
                    onDragLeave={handleDrag}
                    onDrop={handleDrop}
                    onClick={onButtonClick}
                    className={`border-2 border-dashed rounded-2xl p-6 flex flex-col items-center justify-center cursor-pointer transition-all ${
                      dragActive
                        ? 'border-emerald-500 bg-emerald-50/40 scale-[0.99]'
                        : 'border-slate-200 hover:border-emerald-400 hover:bg-slate-50/40'
                    }`}
                  >
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".xlsx,.xls,.csv"
                      onChange={handleFileInput}
                      className="hidden"
                    />
                    {loading ? (
                      <div className="flex flex-col items-center space-y-2.5">
                        <RefreshCcw size={24} className="text-emerald-600 animate-spin" />
                        <span className="text-xs font-semibold text-slate-500">Reading spreadsheet...</span>
                      </div>
                    ) : (
                      <div className="flex flex-col items-center space-y-2 text-center">
                        <div className="p-2.5 bg-emerald-50 border border-emerald-100 rounded-xl text-emerald-600">
                          <Upload size={20} />
                        </div>
                        <p className="text-xs font-bold text-slate-700">
                          Upload Excel / CSV (`Model Name | Target | Line | Week | Buyer`)
                        </p>
                        <span className="text-[11px] font-bold text-emerald-700 px-3 py-1 bg-emerald-50 rounded-full border border-emerald-200">
                          Choose Spreadsheet
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Option B: Direct Copy-Paste from Excel / Sheets */}
                  <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50/50 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-extrabold text-slate-800 flex items-center gap-1.5">
                        <ClipboardPaste size={14} className="text-indigo-600" />
                        <span>Or Paste Rows Directly from Excel / Google Sheets</span>
                      </span>
                      <button
                        type="button"
                        onClick={handleAddBlankSimpleRow}
                        className="text-[11px] font-bold text-indigo-600 hover:text-indigo-800 flex items-center gap-1 cursor-pointer"
                      >
                        <Plus size={12} />
                        <span>Enter Manually</span>
                      </button>
                    </div>
                    <textarea
                      value={pasteText}
                      onChange={e => setPasteText(e.target.value)}
                      rows={4}
                      placeholder={`Model Name\tTarget\tLine\tWeek\tBuyer\nZAINAB\t2\tLine 1\t1\tLGI\nHAFSAH\t2\t\t2\tLGI\nCUTOUT\t1\tLine 1\t3\tLGI`}
                      className="w-full p-3 rounded-xl border border-slate-200 bg-white text-xs font-mono text-slate-700 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-400"
                    />
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10.5px] text-slate-400 font-medium">
                        Leave Line blank to auto-assign Line 1 / Line 2 / Line 3 based on that week&apos;s load · PO # auto-generated
                      </span>
                      <button
                        type="button"
                        onClick={handleParsePastedRows}
                        disabled={!pasteText.trim()}
                        className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                          pasteText.trim()
                            ? 'bg-slate-900 hover:bg-slate-800 text-white shadow-2xs'
                            : 'bg-slate-200 text-slate-400 cursor-not-allowed'
                        }`}
                      >
                        Preview Pasted Rows
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                /* SIMPLE PLAN EDITABLE INPUT ROWS + EXPANDED GENERATED PO CARDS */
                <div className="space-y-4">
                  <datalist id="simple-model-catalogue-list">
                    {modelCatalogue.map(m => (
                      <option key={m.id} value={m.name} />
                    ))}
                  </datalist>
                  <datalist id="simple-buyer-list">
                    {buyerSuggestions.map(b => (
                      <option key={b} value={b} />
                    ))}
                  </datalist>

                  <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-emerald-50/60 border border-emerald-200/80 text-xs">
                    <div className="flex items-center flex-wrap gap-2">
                      <span className="text-emerald-700 font-bold flex items-center gap-1">
                        <CheckCircle2 size={15} />
                        <span>{simpleMeta?.sourceName || 'Simple Weekly Plan'}</span>
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-white border border-emerald-200 text-[10px] font-black text-slate-700">
                        {simpleRows.length} row{simpleRows.length === 1 ? '' : 's'} → {resolvedSimpleOrders.length} PO card{resolvedSimpleOrders.length === 1 ? '' : 's'} · {simpleTotals.totalPcs.toLocaleString()} pcs
                      </span>
                      {simpleTotals.catMatchCount > 0 && (
                        <span className="px-2 py-0.5 rounded-md bg-indigo-50 border border-indigo-200 text-[10px] font-bold text-indigo-700">
                          {simpleTotals.catMatchCount} Catalogue Matched
                        </span>
                      )}
                      {simpleTotals.cmtCount > 0 && (
                        <span className="px-2 py-0.5 rounded-md bg-sky-50 border border-sky-200 text-[10px] font-bold text-sky-700">
                          {simpleTotals.cmtCount} CMT
                        </span>
                      )}
                      {simpleTotals.autoLineCount > 0 && (
                        <span className="px-2 py-0.5 rounded-md bg-violet-50 border border-violet-200 text-[10px] font-bold text-violet-700">
                          {simpleTotals.autoLineCount} Auto-Balanced
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleAddBlankSimpleRow}
                        className="text-[11px] font-bold text-emerald-700 hover:text-emerald-900 bg-white border border-emerald-200 px-2.5 py-1 rounded-lg flex items-center gap-1 cursor-pointer"
                      >
                        <Plus size={12} />
                        <span>Add Row</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSimpleRows(null);
                          setSimpleMeta(null);
                          setDueDateOverrides({});
                        }}
                        className="text-[11px] text-slate-600 hover:text-slate-900 font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <RefreshCcw size={12} />
                        <span>Reset</span>
                      </button>
                    </div>
                  </div>

                  {/* Part 1: Editable Plan Input Rows */}
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-[11px] font-extrabold text-slate-700 uppercase tracking-wider">
                        1. Plan Input Rows
                      </span>
                      <span className="text-[10.5px] text-slate-400 font-medium">
                        Target count multiplies each model&apos;s Catalogue target qty into separate PO cards
                      </span>
                    </div>
                    <div className="border border-slate-200 rounded-xl overflow-auto shadow-2xs max-h-48">
                      <table className="w-full text-left text-xs border-collapse min-w-[700px]">
                        <thead className="bg-slate-50 text-slate-500 font-bold uppercase text-[10px] border-b border-slate-200 sticky top-0 z-10">
                          <tr>
                            <th className="p-2 w-8 text-center">#</th>
                            <th className="p-2">Model Name</th>
                            <th className="p-2 w-32 text-right">Target (Cards)</th>
                            <th className="p-2 w-28">Line</th>
                            <th className="p-2 w-28">Week</th>
                            <th className="p-2 w-32">Buyer</th>
                            <th className="p-2 w-10"></th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 text-slate-700">
                          {simpleRows.map((rawRow, idx) => {
                            const rowCards = resolvedSimpleOrders.filter(o => o._sourceRowIndex === idx);
                            const firstCard = rowCards[0];
                            const hasMatchedTarget = firstCard?._hasCatalogueTarget;
                            const unitQty = firstCard?._unitTargetQty || rawRow.pcsPerTargetOverride || 100;
                            const rowLineVal = rawRow.line || '';

                            return (
                              <tr key={idx} className="hover:bg-slate-50/70 align-top">
                                <td className="p-2 pt-3 text-center font-mono text-[10px] text-slate-400">
                                  {idx + 1}
                                </td>
                                <td className="p-2">
                                  <input
                                    type="text"
                                    list="simple-model-catalogue-list"
                                    value={rawRow.modelName || ''}
                                    placeholder="e.g. ZAINAB"
                                    onChange={e => updateSimpleRow(idx, { modelName: e.target.value })}
                                    className="w-full px-2 py-1 rounded-md border border-slate-200 bg-white text-xs font-bold text-slate-800 focus:outline-none focus:border-emerald-400"
                                  />
                                  {firstCard?._matchedCatalogue ? (
                                    <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                                      <span className="text-[10px] font-semibold text-emerald-700">
                                        {firstCard.styleCode} · {unitQty.toLocaleString()} pcs/target
                                      </span>
                                      {firstCard._isCmt && (
                                        <span className="px-1.5 py-0.2 rounded bg-sky-50 border border-sky-200 text-[9px] font-black text-sky-700">
                                          CMT
                                        </span>
                                      )}
                                    </div>
                                  ) : (
                                    <div className="flex items-center gap-1.5 mt-1">
                                      <span className="text-[9.5px] font-semibold text-amber-600">
                                        Not in Catalogue · pcs/target:
                                      </span>
                                      <input
                                        type="number"
                                        min={1}
                                        value={rawRow.pcsPerTargetOverride ?? (hasMatchedTarget ? unitQty : 100)}
                                        onChange={e =>
                                          updateSimpleRow(idx, {
                                            pcsPerTargetOverride: Math.max(1, Math.round(Number(e.target.value) || 100))
                                          })
                                        }
                                        className="w-16 px-1.5 py-0.5 rounded border border-amber-300 bg-amber-50/40 text-[10px] font-mono font-bold text-slate-800 text-right focus:outline-none focus:border-amber-500"
                                      />
                                    </div>
                                  )}
                                </td>
                                <td className="p-2">
                                  <input
                                    type="number"
                                    min={0.1}
                                    step="any"
                                    max={30}
                                    value={rawRow.targetCount ?? 1}
                                    onChange={e =>
                                      updateSimpleRow(idx, {
                                        targetCount: Math.max(0.1, Math.min(30, Number(e.target.value) || 1))
                                      })
                                    }
                                    className="w-full px-2 py-1 rounded-md border border-slate-200 bg-white text-xs font-mono font-bold text-right text-slate-800 focus:outline-none focus:border-emerald-400"
                                  />
                                  <span className="text-[10px] font-semibold text-indigo-600 block text-right mt-0.5">
                                    → {rowCards.length} PO card{rowCards.length === 1 ? '' : 's'}
                                  </span>
                                </td>
                                <td className="p-2">
                                  <select
                                    value={rowLineVal}
                                    onChange={e => updateSimpleRow(idx, { line: e.target.value })}
                                    className="w-full px-2 py-1 rounded-md border border-slate-200 bg-white text-xs font-bold text-slate-800 focus:outline-none focus:border-emerald-400"
                                  >
                                    <option value="">Auto (Both)</option>
                                    {lineOptions.map(l => (
                                      <option key={l} value={l}>
                                        {l}
                                      </option>
                                    ))}
                                    {rowLineVal && !lineOptions.includes(rowLineVal) && (
                                      <option value={rowLineVal}>{rowLineVal}</option>
                                    )}
                                  </select>
                                  {!rowLineVal && (
                                    <span className="text-[9.5px] font-semibold text-violet-600 block mt-0.5">
                                      Balances Week {rawRow.week || 1}
                                    </span>
                                  )}
                                </td>
                                <td className="p-2">
                                  <select
                                    value={rawRow.week || 1}
                                    onChange={e =>
                                      updateSimpleRow(idx, { week: Number(e.target.value) || 1 })
                                    }
                                    className="w-full px-2 py-1 rounded-md border border-slate-200 bg-white text-xs font-bold text-slate-800 focus:outline-none focus:border-emerald-400"
                                  >
                                    {[1, 2, 3, 4, 5].map(w => (
                                      <option key={w} value={w}>
                                        Week {w}
                                      </option>
                                    ))}
                                  </select>
                                </td>
                                <td className="p-2">
                                  <input
                                    type="text"
                                    list="simple-buyer-list"
                                    value={rawRow.customer || ''}
                                    placeholder="e.g. LGI"
                                    onChange={e => updateSimpleRow(idx, { customer: e.target.value })}
                                    className="w-full px-2 py-1 rounded-md border border-slate-200 bg-white text-xs font-bold text-slate-800 focus:outline-none focus:border-emerald-400"
                                  />
                                </td>
                                <td className="p-2 pt-2.5 text-center">
                                  <button
                                    type="button"
                                    onClick={() => removeSimpleRow(idx)}
                                    className="p-1 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                                    title="Remove row"
                                  >
                                    <Trash2 size={13} />
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Part 2: Expanded Generated PO Cards Preview */}
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-[11px] font-extrabold text-slate-700 uppercase tracking-wider">
                        2. Generated PO Cards ({resolvedSimpleOrders.length})
                      </span>
                      <span className="text-[10.5px] text-slate-400 font-medium">
                        Auto-assigned sequential PO numbers &amp; open working days (dates editable)
                      </span>
                    </div>
                    <div className="border border-slate-200 rounded-xl overflow-auto shadow-2xs max-h-56">
                      <table className="w-full text-left text-xs border-collapse min-w-[700px]">
                        <thead className="bg-slate-50 text-slate-500 font-bold uppercase text-[10px] border-b border-slate-200 sticky top-0 z-10">
                          <tr>
                            <th className="p-2 w-8 text-center">#</th>
                            <th className="p-2">Auto PO #</th>
                            <th className="p-2">Model</th>
                            <th className="p-2">Buyer</th>
                            <th className="p-2 text-right w-24">Qty (pcs)</th>
                            <th className="p-2 w-24">Line</th>
                            <th className="p-2 w-20">Week</th>
                            <th className="p-2 w-36">FG Target Date</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 text-slate-700">
                          {resolvedSimpleOrders.map((ord, idx) => {
                            const cardKey = `${ord._sourceRowIndex}-${ord._cardNumberInRow}`;
                            const isPartial = ord._cardFraction < 0.99;
                            return (
                              <tr key={`${cardKey}-${idx}`} className="hover:bg-slate-50/70">
                                <td className="p-2 text-center font-mono text-[10px] text-slate-400">
                                  {idx + 1}
                                </td>
                                <td className="p-2">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span className="font-mono font-black text-[11px] text-indigo-700">
                                      {ord.orderNumber}
                                    </span>
                                    {ord._isCmt && (
                                      <span className="px-1.5 py-0.2 rounded bg-sky-50 border border-sky-200 text-[9px] font-black text-sky-700">
                                        CMT
                                      </span>
                                    )}
                                    {isPartial && (
                                      <span className="px-1.5 py-0.2 rounded bg-amber-50 border border-amber-200 text-[9px] font-black text-amber-700">
                                        {Math.round(ord._cardFraction * 100)}%
                                      </span>
                                    )}
                                  </div>
                                </td>
                                <td className="p-2">
                                  <span className="font-bold text-slate-800">{ord.styleCode || '-'}</span>
                                  {ord._cardsInRow > 1 && (
                                    <span className="ml-1.5 text-[10px] font-semibold text-slate-400">
                                      ({ord._cardNumberInRow}/{ord._cardsInRow})
                                    </span>
                                  )}
                                </td>
                                <td className="p-2 font-semibold text-slate-700 max-w-[120px] truncate">
                                  {ord.customer || <span className="text-slate-300">-</span>}
                                </td>
                                <td className="p-2 text-right font-mono font-bold text-slate-800">
                                  {ord.quantity?.toLocaleString() || '0'}
                                </td>
                                <td className="p-2 font-semibold text-slate-600">
                                  <div className="flex items-center gap-1 whitespace-nowrap">
                                    <span>{ord.line}</span>
                                    {ord._autoLine && (
                                      <span className="px-1 py-0.2 rounded bg-violet-50 border border-violet-200 text-[8.5px] font-black text-violet-700">
                                        Auto
                                      </span>
                                    )}
                                  </div>
                                </td>
                                <td className="p-2 font-semibold text-slate-600">Week {ord._week}</td>
                                <td className="p-2">
                                  <input
                                    type="date"
                                    value={ord.dueDate || ''}
                                    onChange={e =>
                                      setDueDateOverrides(prev => ({
                                        ...prev,
                                        [cardKey]: e.target.value
                                      }))
                                    }
                                    className="w-full px-2 py-1 rounded-md border border-slate-200 bg-white text-[11px] font-mono font-bold text-slate-800 focus:outline-none focus:border-emerald-400"
                                  />
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-100 bg-slate-50 flex items-center justify-end space-x-3 shrink-0">
          <button
            id="cancel-import-btn"
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-semibold text-slate-500 hover:text-slate-700 bg-white border border-slate-200 rounded-xl transition-all cursor-pointer"
          >
            Cancel
          </button>

          <button
            id="apply-import-btn"
            type="button"
            onClick={handleApplyImport}
            disabled={!hasReadyImport}
            className={`px-4 py-2 text-xs font-semibold rounded-xl flex items-center space-x-1.5 transition-all cursor-pointer ${
              hasReadyImport
                ? importFormat === 'simple'
                  ? 'bg-emerald-600 text-white hover:bg-emerald-700 shadow-sm'
                  : 'bg-indigo-600 text-white hover:bg-indigo-700 shadow-sm'
                : 'bg-slate-150 text-slate-400 cursor-not-allowed'
            }`}
          >
            <CheckCircle2 size={14} />
            <span>
              {importFormat === 'simple'
                ? `Create Scheduled POs (${resolvedSimpleOrders.filter(o => (o.styleCode || '').trim()).length})`
                : appendOnly
                  ? `Append as Brand New Cards (${parsedData?.orders.length || 0})`
                  : `Harmonize & Synchronize (${parsedData?.orders.length || 0})`}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
