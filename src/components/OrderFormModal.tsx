import React, { useState, useEffect, useMemo } from 'react';
import { ProductionOrder, ProductionStatus, ModelLeadTimesMap, ModelCatalogueItem } from '../types';
import { 
  X, Calendar, ClipboardList, CheckSquare, Layers, HelpCircle, Save, 
  Trash2, Clock, History, FileSpreadsheet, Copy, Sparkles, BookOpen, 
  RotateCw, GitCommit, Check, Plus, AlertCircle, ArrowRight, CheckCircle2,
  Tag, Sliders, ListFilter, FileText, Palette
} from 'lucide-react';
import { calculateStageDueDates, isCantDeliver, isDeliveredNextMonth as isOrderDeliveredNextMonth, getOrderDisplayReason } from '../utils/dateHelper';
import { generateModelPONumber, getLineSequenceSummary, getModelTags, getEffectiveOrderTags, isCmtTag, migrateNurrahOrder } from '../utils/modelHelper';
import { toUpperCase } from '../utils/textHelper';
import { getPantoneColor } from '../utils/pantoneHelper';
import ConfirmDialog, { ConfirmDialogVariant } from './ConfirmDialog';
import { useEscapeKey } from '../hooks/useEscapeKey';

const toDatetimeLocalString = (isoStr?: string): string => {
  if (!isoStr) return '';
  
  // If it's a simple date (YYYY-MM-DD), append default time T08:00
  if (/^\d{4}-\d{2}-\d{2}$/.test(isoStr)) {
    return `${isoStr}T08:00`;
  }

  const d = new Date(isoStr);
  if (isNaN(d.getTime())) return '';
  
  const pad = (n: number) => String(n).padStart(2, '0');
  const year = d.getFullYear();
  const month = pad(d.getMonth() + 1);
  const date = pad(d.getDate());
  const hours = pad(d.getHours());
  const minutes = pad(d.getMinutes());
  return `${year}-${month}-${date}T${hours}:${minutes}`;
};

const toISOStringFromLocal = (localStr?: string): string | undefined => {
  if (!localStr) return undefined;
  const d = new Date(localStr);
  return isNaN(d.getTime()) ? undefined : d.toISOString();
};

interface OrderFormModalProps {
  order?: ProductionOrder | null; // Null if creating new
  processes: string[];
  onSave: (order: ProductionOrder) => void;
  onDelete?: (orderId: string) => void;
  onDuplicate?: (order: ProductionOrder) => void;
  onClose: () => void;
  isReadOnly?: boolean;
  isAdmin?: boolean;
  onImportFromExcel?: () => void;
  offDays?: string[];
  ovtDays?: string[];
  modelLeadTimes?: ModelLeadTimesMap;
  modelCatalogue?: ModelCatalogueItem[];
  orders?: ProductionOrder[];
}

type TabType = 'all' | 'schedule' | 'status' | 'history';

export default function OrderFormModal({ 
  order, 
  processes, 
  onSave, 
  onDelete, 
  onDuplicate,
  onClose, 
  isReadOnly = false,
  isAdmin = false,
  onImportFromExcel,
  offDays,
  ovtDays,
  modelLeadTimes,
  modelCatalogue = [],
  orders = []
}: OrderFormModalProps) {
  const isEdit = !!order;
  const [activeTab, setActiveTab] = useState<TabType>('all');
  
  // State variables matching fields
  const [orderNumber, setOrderNumber] = useState('');
  const [styleCode, setStyleCode] = useState('');
  const [customer, setCustomer] = useState('');
  const [color, setColor] = useState('');
  const [quantity, setQuantity] = useState<number>(100);
  const [completedQty, setCompletedQty] = useState<number>(0);
  const [price, setPrice] = useState<number | ''>('');
  const [status, setStatus] = useState<ProductionStatus>('Cutting');
  const [priority, setPriority] = useState<'Low' | 'Medium' | 'High'>('Medium');
  const [tags, setTags] = useState<string[]>([]);
  const [startDate, setStartDate] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [fgEtaDate, setFgEtaDate] = useState(order?.fgEtaDate || '');
  const [notes, setNotes] = useState('');
  const [transitionNotes, setTransitionNotes] = useState('');
  const [actualCuttingStart, setActualCuttingStart] = useState('');
  const [actualSewingStart, setActualSewingStart] = useState('');
  const [actualFGFinishDate, setActualFGFinishDate] = useState('');
  const [historyState, setHistoryState] = useState<any[]>([]);
  const [line, setLine] = useState('Line 2');
  const [isUnplanned, setIsUnplanned] = useState(false);
  const [isCarryover, setIsCarryover] = useState(false);
  const [isMissed, setIsMissed] = useState(false);
  const [isDeliveredNextMonth, setIsDeliveredNextMonth] = useState(false);
  const [missedReason, setMissedReason] = useState('');
  const [selectedCatalogueModelId, setSelectedCatalogueModelId] = useState('');
  const prevModelInheritedRef = React.useRef<string[]>([]);
  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string;
    message: string;
    confirmLabel?: string;
    variant?: ConfirmDialogVariant;
    onConfirm: () => void;
  } | null>(null);
  
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEscapeKey(onClose, true);

  // Helper to apply model selection from catalogue
  const applyModelFromCatalogue = (modelItem: ModelCatalogueItem, currentDueDate?: string, currentStartDate?: string, currentLine?: string) => {
    setStyleCode(modelItem.name);
    if (modelItem.targetQty > 0) {
      setQuantity(modelItem.targetQty);
    }
    if ((!price || Number(price) === 0) && modelItem.price && modelItem.price > 0) {
      setPrice(modelItem.price);
    }
    const itemTags = (modelItem.tags && modelItem.tags.length > 0)
      ? modelItem.tags
      : getModelTags(modelItem.name, modelLeadTimes, modelCatalogue);
    if (itemTags.length > 0) {
      setTags(prev => Array.from(new Set([...prev, ...itemTags])));
    }
    if (!color && modelItem.colors && modelItem.colors.length > 0) {
      setColor(modelItem.colors.join(', '));
    }
    
    // Generate PO Number: modelName + YYMM + Sequence with Line-specific counter (e.g. HAFSAH270101)
    const targetDate = currentDueDate || dueDate || currentStartDate || startDate || new Date().toISOString().split('T')[0];
    const targetLine = currentLine || line || 'Line 2';
    const generatedPO = generateModelPONumber(modelItem.name, targetDate, orders, undefined, targetLine);
    if (generatedPO) {
      setOrderNumber(toUpperCase(generatedPO));
    }
  };

  const handleSelectCatalogueDropdown = (modelId: string) => {
    setSelectedCatalogueModelId(modelId);
    if (!modelId) return;
    const found = modelCatalogue.find(m => m.id === modelId);
    if (found) {
      applyModelFromCatalogue(found);
    }
  };

  const handleRegeneratePONumber = (targetLine?: string) => {
    if (!styleCode.trim()) return;
    const targetDate = dueDate || startDate || new Date().toISOString().split('T')[0];
    const selectedLine = targetLine || line || 'Line 2';
    const generated = generateModelPONumber(styleCode.trim(), targetDate, orders, undefined, selectedLine);
    if (generated) {
      setOrderNumber(toUpperCase(generated));
    }
  };

  const handleLineChange = (newLine: string) => {
    setLine(newLine);
    // If user is adding a new order and has a style entered, auto-refresh PO# to match that line's sequence
    if (!order && styleCode.trim()) {
      const targetDate = dueDate || startDate || new Date().toISOString().split('T')[0];
      const newPO = generateModelPONumber(styleCode.trim(), targetDate, orders, undefined, newLine);
      if (newPO) {
        setOrderNumber(toUpperCase(newPO));
      }
    }
  };

  // Line sequence summary for Line 1, Line 2, and Line 3
  const lineSeqInfo = useMemo(() => {
    if (!styleCode.trim()) return null;
    const targetDate = dueDate || startDate || new Date().toISOString().split('T')[0];
    return getLineSequenceSummary(styleCode.trim(), targetDate, orders);
  }, [styleCode, dueDate, startDate, orders]);

  // Model-level inherited tags - auto-detected from styleCode or orderNumber prefix
  const modelInheritedTags = useMemo(() => {
    const styleTags = styleCode.trim() ? getModelTags(styleCode.trim(), modelLeadTimes, modelCatalogue) : [];
    const poTags = orderNumber.trim() ? getModelTags(orderNumber.trim(), modelLeadTimes, modelCatalogue) : [];
    return Array.from(new Set([...styleTags, ...poTags]));
  }, [styleCode, orderNumber, modelLeadTimes, modelCatalogue]);

  // Automatically tag production tags based on tag on the model when model changes
  useEffect(() => {
    const inherited = modelInheritedTags;
    const prevInherited = prevModelInheritedRef.current;

    const prevKey = prevInherited.slice().sort().join('|');
    const currKey = inherited.slice().sort().join('|');

    if (prevKey !== currKey) {
      setTags(prev => {
        const filtered = prev.filter(t => !prevInherited.includes(t) || inherited.includes(t));
        return Array.from(new Set([...filtered, ...inherited]));
      });
      prevModelInheritedRef.current = inherited;
    }
  }, [modelInheritedTags]);

  useEffect(() => {
    if (order) {
      setOrderNumber(toUpperCase(order.orderNumber));
      setStyleCode(order.styleCode);
      setColor(order.color || '');
      setCustomer(order.customer);
      setQuantity(order.quantity);
      setCompletedQty(order.completedQty);
      setPrice(order.price && order.price > 0 ? order.price : '');
      setStatus(order.status);
      setPriority(order.priority || 'Medium');

      const effectiveOrderTags = getEffectiveOrderTags(order, modelLeadTimes, modelCatalogue);
      setTags(effectiveOrderTags);
      prevModelInheritedRef.current = getModelTags(order.styleCode || order.orderNumber, modelLeadTimes, modelCatalogue);
      setStartDate(order.startDate);
      setDueDate(order.dueDate);
      setFgEtaDate(order.fgEtaDate ? order.fgEtaDate.substring(0, 10) : '');
      setLine(order.line || 'Line 2');
      setIsUnplanned(!!order.isUnplanned);
      setIsCarryover(!!order.isCarryover);
      // Load STORED flags only. Auto-detected "delivered next month" (FG finished in a later month)
      // is derived at display time and must not be saved back as a manual Can't Deliver flag.
      const delivNext = !!order.isDeliveredNextMonth || order.missedReason === 'Delivered Next Month';
      const storedCantDeliver = !!order.isMissed || (isCantDeliver(order) && !isOrderDeliveredNextMonth(order)); // keeps legacy status/tag cases
      setIsDeliveredNextMonth(delivNext);
      setIsMissed(storedCantDeliver || delivNext);
      setMissedReason(order.missedReason || (delivNext ? 'Delivered Next Month' : (storedCantDeliver ? "Can't Deliver" : '')));
      let actCutting = order.actualCuttingStart;
      let actSewing = order.actualSewingStart;
      let actFG = order.actualFGFinishDate;

      // Fallback: auto-detect from audit log history if missing
      if (!actCutting && order.history) {
        const found = order.history.find(h => h.toStatus.toLowerCase().includes('cut'));
        if (found) actCutting = found.timestamp;
      }
      if (!actSewing && order.history) {
        const found = order.history.find(h => h.toStatus.toLowerCase().includes('sew'));
        if (found) actSewing = found.timestamp;
      }
      if (!actFG && order.history) {
        const found = order.history.find(h => {
          const s = h.toStatus.toLowerCase();
          return s.includes('finish') || s.includes('good') || s.includes('complete') || s.includes('done');
        });
        if (found) actFG = found.timestamp;
      }

      setActualCuttingStart(toDatetimeLocalString(actCutting));
      setActualSewingStart(toDatetimeLocalString(actSewing));
      setActualFGFinishDate(toDatetimeLocalString(actFG));
      setNotes(order.notes || '');
      // Only keep actual order movements (exclude Created and start-to-start events)
      const moveEventsOnly = (order.history || []).filter(h => 
        h && 
        h.fromStatus && 
        h.toStatus && 
        h.fromStatus !== 'Created' && 
        h.fromStatus !== h.toStatus
      );
      setHistoryState(moveEventsOnly);
    } else {
      const todayStr = new Date().toISOString().split('T')[0];
      const nextWeek = new Date();
      nextWeek.setDate(nextWeek.getDate() + 10);
      const nextWeekStr = nextWeek.toISOString().split('T')[0];
      
      setOrderNumber('');
      setStyleCode('');
      setColor('');
      setCustomer('');
      setQuantity(1000);
      setCompletedQty(0);
      setPrice('');
      setStatus(processes[0] || 'Cutting');
      setPriority('Medium');
      const currentModelTags = getModelTags(styleCode || orderNumber, modelLeadTimes, modelCatalogue);
      setTags(currentModelTags);
      prevModelInheritedRef.current = currentModelTags;
      setStartDate(todayStr);
      setDueDate(nextWeekStr);
      setActualCuttingStart('');
      setActualSewingStart('');
      setActualFGFinishDate('');
      setNotes('');
      setLine('Line 2');
      setIsUnplanned(false);
      setIsCarryover(false);
      setIsDeliveredNextMonth(false);
      setIsMissed(false);
      setMissedReason('');
      setHistoryState([]);
    }
    setTransitionNotes('');
    setErrors({});
  }, [order]);

  const handleDeleteHistoryLog = (indexToDelete: number) => {
    if (isReadOnly) return;
    setPendingConfirm({
      title: 'Delete Audit Log Entry',
      message: 'Are you sure you want to permanently delete this audit log entry from the history?',
      confirmLabel: 'Delete Entry',
      variant: 'danger',
      onConfirm: () => {
        setPendingConfirm(null);
        const entryToDelete = historyState[indexToDelete];
        const remainingHistory = historyState.filter((_, idx) => idx !== indexToDelete);
        setHistoryState(remainingHistory);

      const toStatusNorm = entryToDelete?.toStatus?.toLowerCase() || '';
      if (toStatusNorm.includes('cut')) {
        const cutFound = remainingHistory.find(h => h.toStatus.toLowerCase().includes('cut'));
        setActualCuttingStart(cutFound ? toDatetimeLocalString(cutFound.timestamp) : '');
      } else if (toStatusNorm.includes('sew')) {
        const sewFound = remainingHistory.find(h => h.toStatus.toLowerCase().includes('sew'));
        setActualSewingStart(sewFound ? toDatetimeLocalString(sewFound.timestamp) : '');
      } else if (toStatusNorm.includes('finish') || toStatusNorm.includes('good') || toStatusNorm.includes('done') || toStatusNorm.includes('complete')) {
        const fgFound = remainingHistory.find(h => {
          const s = h.toStatus.toLowerCase();
          return s.includes('finish') || s.includes('good') || s.includes('complete') || s.includes('done');
        });
        setActualFGFinishDate(fgFound ? toDatetimeLocalString(fgFound.timestamp) : '');
      }
      }
    });
  };

  const validate = (): boolean => {
    const newErrors: Record<string, string> = {};
    if (!orderNumber.trim()) newErrors.orderNumber = 'Order Number is required';
    if (!styleCode.trim()) newErrors.styleCode = 'Style/SKU Code is required';
    if (!customer.trim()) newErrors.customer = 'Customer / Brand is required';
    if (quantity <= 0) newErrors.quantity = 'Quantity must be greater than zero';
    if (completedQty < 0) newErrors.completedQty = 'Completed quantity cannot be negative';
    if (!dueDate) newErrors.dueDate = 'Due Date is required';
    if (!startDate) newErrors.startDate = 'Start date is required';
    
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnly) return;
    if (!validate()) return;

    const dueDateChanged = order ? (order.dueDate !== dueDate) : false;
    const computedDates = calculateStageDueDates(dueDate, offDays, ovtDays, styleCode, modelLeadTimes);
    const isCmtSelected = tags.some(isCmtTag);

    const updatedOrder: ProductionOrder = {
      id: order?.id || orderNumber.trim().toUpperCase(),
      orderNumber: orderNumber.trim().toUpperCase(),
      styleCode: styleCode.trim().toUpperCase(),
      color: color.trim() || undefined,
      customer: customer.trim(),
      quantity,
      completedQty,
      price: price !== '' && Number(price) > 0 ? Math.round(Number(price)) : undefined,
      status,
      priority,
      tags,
      startDate,
      dueDate,
      cuttingDueDate: isCmtSelected ? undefined : ((!order || dueDateChanged) ? computedDates.cuttingDueDate : (order.cuttingDueDate || computedDates.cuttingDueDate)),
      sewingDueDate: (!order || dueDateChanged) ? computedDates.sewingDueDate : (order.sewingDueDate || computedDates.sewingDueDate),
      actualCuttingStart: isCmtSelected ? undefined : toISOStringFromLocal(actualCuttingStart),
      actualSewingStart: toISOStringFromLocal(actualSewingStart),
      actualFGFinishDate: toISOStringFromLocal(actualFGFinishDate),
      fgEtaDate: fgEtaDate.trim() ? fgEtaDate.trim().substring(0, 10) : undefined,
      notes: notes.trim(),
      line,
      history: [...historyState],
      isUnplanned,
      isCarryover,
      isDeliveredNextMonth,
      isMissed: Boolean(isMissed || isDeliveredNextMonth),
      missedReason: (isMissed || isDeliveredNextMonth) ? (missedReason.trim() || (isDeliveredNextMonth ? 'Delivered Next Month' : "Can't Deliver")) : '',
      // Per-order edit timestamp so cloud sync can tell this edit is newer (see syncHelper)
      ...({ updatedAt: new Date().toISOString() } as any)
    };

    const originalStatus = order?.status;
    const flagsChanged = order && (
      Boolean(order.isMissed) !== Boolean(updatedOrder.isMissed) ||
      (order.missedReason || '') !== (updatedOrder.missedReason || '') ||
      Boolean(order.isDeliveredNextMonth) !== Boolean(updatedOrder.isDeliveredNextMonth) ||
      Boolean(order.isUnplanned) !== Boolean(updatedOrder.isUnplanned) ||
      Boolean(order.isCarryover) !== Boolean(updatedOrder.isCarryover)
    );

    // Log if status changed or flags changed so activity timestamps accurately reflect updates
    if (order && (originalStatus !== status || flagsChanged)) {
      const nowIso = new Date().toISOString();
      const missFlagsChanged =
        Boolean(order.isMissed) !== Boolean(updatedOrder.isMissed) ||
        Boolean(order.isDeliveredNextMonth) !== Boolean(updatedOrder.isDeliveredNextMonth) ||
        (order.missedReason || '') !== (updatedOrder.missedReason || '');
      const flagNote = !missFlagsChanged
        ? ''
        : updatedOrder.isDeliveredNextMonth
          ? 'Flagged as Delivered Next Month.'
          : updatedOrder.isMissed
            ? `Flagged as Can't Deliver (${updatedOrder.missedReason || 'Delay/Missed'}).`
            : "Removed Can't Deliver / Delivered Next Month flag.";
      const noteText = transitionNotes.trim() || 
        (originalStatus !== status 
          ? `Order moved from ${originalStatus} to ${status}.${flagNote ? ' ' + flagNote : ''}`
          : flagNote || 'Order details updated.');

      updatedOrder.history.push({
        timestamp: nowIso,
        fromStatus: (originalStatus || status) as ProductionStatus,
        toStatus: status,
        notes: noteText
      });
    }

    onSave(migrateNurrahOrder(updatedOrder));
    onClose();
  };

  // Completion calculation
  const completionPct = useMemo(() => {
    if (quantity <= 0) return 0;
    return Math.min(100, Math.round((completedQty / quantity) * 100));
  }, [completedQty, quantity]);

  // Stage pipeline computed dates
  const stageDueDates = useMemo(() => {
    if (!dueDate) return null;
    return calculateStageDueDates(dueDate, offDays, ovtDays, styleCode, modelLeadTimes);
  }, [dueDate, offDays, ovtDays, styleCode, modelLeadTimes]);

  return (
    <div id="order-modal-overlay" className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 z-50 animate-fade-in text-xs font-sans">
      <div 
        id="order-modal-content" 
        className="bg-white rounded-2xl w-full max-w-5xl border border-slate-200/90 shadow-2xl overflow-hidden flex flex-col max-h-[92vh] h-auto animate-slide-up"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-3.5 border-b border-slate-200/80 bg-slate-50/80 backdrop-blur-xs shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <span className="p-2.5 rounded-xl bg-indigo-600 text-white shadow-xs shrink-0">
              <ClipboardList size={18} />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="font-bold text-slate-900 tracking-tight text-base truncate">
                  {isEdit ? `Edit Order #${orderNumber || order?.orderNumber}` : 'Create New Production Order'}
                </h3>
                {isEdit && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-150">
                    <span className="w-1.5 h-1.5 rounded-full bg-indigo-500 animate-pulse" />
                    <span>{status}</span>
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-500 font-medium truncate">
                {isEdit 
                  ? `${styleCode || 'Unassigned Style'}${color ? ` (${color})` : ''} • ${line} • ${customer || 'No Customer Assigned'}` 
                  : 'Configure style specifications, target units, and delivery dates'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {isEdit && (
              <div className="hidden sm:flex items-center gap-2 bg-white px-3 py-1.5 rounded-xl border border-slate-200 shadow-3xs text-[11px]">
                <span className="text-slate-500 font-medium">Completion:</span>
                <span className="font-mono font-bold text-slate-900 tabular-nums">{completionPct}%</span>
                <span className="text-slate-400">({completedQty}/{quantity} pcs)</span>
              </div>
            )}
            <button 
              id="close-modal-btn"
              onClick={onClose} 
              aria-label="Close modal"
              className="text-slate-400 hover:text-slate-700 p-2 hover:bg-slate-200/60 rounded-xl transition-colors cursor-pointer"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Navigation Tabs Bar */}
        <div className="flex items-center justify-between px-6 py-2 border-b border-slate-200/60 bg-white shrink-0 gap-2 overflow-x-auto">
          <div className="flex items-center gap-1 bg-slate-100/80 p-1 rounded-xl">
            <button
              type="button"
              onClick={() => setActiveTab('all')}
              className={`px-3 py-1.5 rounded-lg font-bold text-xs transition-all cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
                activeTab === 'all'
                  ? 'bg-white text-indigo-900 shadow-3xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Sliders size={13} className="text-indigo-600" />
              <span>All Sections</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('schedule')}
              className={`px-3 py-1.5 rounded-lg font-bold text-xs transition-all cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
                activeTab === 'schedule'
                  ? 'bg-white text-indigo-900 shadow-3xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Calendar size={13} className="text-indigo-600" />
              <span>Details & Schedule</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('status')}
              className={`px-3 py-1.5 rounded-lg font-bold text-xs transition-all cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
                activeTab === 'status'
                  ? 'bg-white text-indigo-900 shadow-3xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Layers size={13} className="text-indigo-600" />
              <span>Status & Milestones</span>
            </button>
            {isEdit && (
              <button
                type="button"
                onClick={() => setActiveTab('history')}
                className={`px-3 py-1.5 rounded-lg font-bold text-xs transition-all cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
                  activeTab === 'history'
                    ? 'bg-white text-indigo-900 shadow-3xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <History size={13} className="text-indigo-600" />
                <span>Audit Log ({historyState.length})</span>
              </button>
            )}
          </div>

          {!isEdit && onImportFromExcel && (
            <button
              type="button"
              id="modal-import-shortcut-btn"
              onClick={onImportFromExcel}
              className="px-3 py-1.5 text-indigo-700 bg-indigo-50 hover:bg-indigo-100/80 border border-indigo-200/80 rounded-xl font-bold flex items-center gap-1.5 cursor-pointer transition-colors text-xs whitespace-nowrap shadow-3xs"
            >
              <FileSpreadsheet size={14} className="text-indigo-600" />
              <span>Import via Spreadsheet</span>
            </button>
          )}
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="flex-1 min-h-0 overflow-y-auto p-5 sm:p-6 bg-slate-50/50">
          <fieldset disabled={isReadOnly} className="border-none p-0 m-0 space-y-5">
            
            {/* Model Catalogue Quick Select (When creating new order) */}
            {!isEdit && modelCatalogue && modelCatalogue.length > 0 && (
              <div className="bg-purple-50/80 border border-purple-200 rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-3xs">
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-lg bg-purple-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                    <BookOpen size={16} />
                  </div>
                  <div>
                    <span className="text-xs font-bold text-purple-950 block">Load from Model Catalogue</span>
                    <span className="text-[11px] text-purple-700">Autofill style code, target units, tags, and line-specific PO number</span>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <select
                    id="modal-catalogue-select"
                    value={selectedCatalogueModelId}
                    onChange={(e) => handleSelectCatalogueDropdown(e.target.value)}
                    className="w-full sm:w-auto px-3.5 py-2 text-xs bg-white border border-purple-300 rounded-xl text-purple-950 font-bold focus:outline-hidden focus:ring-2 focus:ring-purple-500/25 focus:border-purple-500 shadow-3xs cursor-pointer min-w-[220px]"
                  >
                    <option value="">-- Choose Model from Catalogue --</option>
                    {modelCatalogue.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name} ({m.targetQty.toLocaleString()} pcs){m.price ? ` • Rp ${m.price.toLocaleString()}` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            {/* Main Layout Grid */}
            <div className={`grid grid-cols-1 ${activeTab === 'all' ? 'lg:grid-cols-12 gap-5' : 'gap-5'}`}>
              
              {/* LEFT COLUMN: Order Details, Volumes & Schedule */}
              {(activeTab === 'all' || activeTab === 'schedule') && (
                <div className={`${activeTab === 'all' ? 'lg:col-span-7' : 'w-full'} space-y-4`}>
                  
                  {/* Card 1: Core Order & Identification */}
                  <div className="bg-white rounded-xl border border-slate-200/80 p-4 shadow-3xs space-y-4">
                    <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                      <div className="flex items-center gap-2">
                        <span className="p-1 rounded-md bg-indigo-50 text-indigo-600">
                          <CheckSquare size={14} />
                        </span>
                        <h4 className="font-bold text-slate-800 text-xs">Order Identification & Line</h4>
                      </div>
                      <span className="text-[10px] text-slate-400 font-medium">Fields with * are mandatory</span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      {/* Style / Model Code */}
                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label className="text-[11px] font-bold text-slate-600">
                            Style / Model Code <span className="text-rose-500">*</span>
                          </label>
                          {modelCatalogue.length > 0 && (
                            <span className="text-[10px] font-semibold text-purple-600">
                              {modelCatalogue.length} in catalogue
                            </span>
                          )}
                        </div>
                        <input
                          id="modal-style-code"
                          type="text"
                          list="model-catalogue-suggestions"
                          value={styleCode}
                          onChange={(e) => {
                            const val = e.target.value;
                            setStyleCode(val);
                            if (!isEdit) {
                              const matched = modelCatalogue.find(m => m.name.toLowerCase().trim() === val.toLowerCase().trim());
                              if (matched) {
                                applyModelFromCatalogue(matched);
                              }
                            }
                          }}
                          placeholder="e.g. Hafsah, Cordelia, Xena"
                          className={`w-full px-3 py-2 text-xs rounded-xl border ${
                            errors.styleCode ? 'border-rose-300 bg-rose-50/15 focus:ring-rose-500' : 'border-slate-200 focus:border-indigo-500'
                          } focus:outline-hidden focus:ring-2 focus:ring-indigo-500/20 text-slate-800 font-bold transition-all`}
                        />
                        <datalist id="model-catalogue-suggestions">
                          {modelCatalogue.map(m => (
                            <option key={m.id} value={m.name}>
                              Target: {m.targetQty} pcs{m.price ? ` • Rp ${m.price.toLocaleString()}` : ''}
                            </option>
                          ))}
                        </datalist>
                        {errors.styleCode && <span className="text-[10.5px] font-semibold text-rose-500 mt-1 block">{errors.styleCode}</span>}
                      </div>

                      {/* Order Number / PO */}
                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label className="text-[11px] font-bold text-slate-600">
                            PO Number <span className="text-rose-500">*</span>
                          </label>
                          {styleCode && (
                            <button
                              type="button"
                              onClick={() => handleRegeneratePONumber()}
                              className="text-[10px] font-bold text-indigo-600 hover:text-indigo-800 flex items-center gap-1 cursor-pointer transition-colors"
                              title={`Auto-generate PO Number for ${line}`}
                            >
                              <RotateCw size={11} className="stroke-[2.5]" />
                              <span>Regenerate</span>
                            </button>
                          )}
                        </div>
                        <input
                          id="modal-order-number"
                          type="text"
                          value={orderNumber}
                          onChange={(e) => setOrderNumber(e.target.value.toUpperCase())}
                          placeholder="e.g. HAFSAH270101"
                          className={`w-full px-3 py-2 text-xs rounded-xl border font-mono uppercase ${
                            errors.orderNumber ? 'border-rose-300 bg-rose-50/15 focus:ring-rose-500' : 'border-slate-200 focus:border-indigo-500'
                          } focus:outline-hidden focus:ring-2 focus:ring-indigo-500/20 text-slate-900 font-bold transition-all`}
                        />
                        {errors.orderNumber && <span className="text-[10.5px] font-semibold text-rose-500 mt-1 block">{errors.orderNumber}</span>}
                      </div>
                    </div>

                    {/* Quick Line 1, Line 2 & Line 3 PO Selector (if style code available) */}
                    {lineSeqInfo && (
                      <div className="p-2.5 bg-slate-50 border border-slate-200/90 rounded-xl space-y-1.5">
                        <div className="flex items-center justify-between text-[10.5px] font-bold text-slate-600">
                          <span className="flex items-center gap-1">
                            <GitCommit size={12} className="text-indigo-600" />
                            <span>Line Sequence Counters:</span>
                          </span>
                          <span className="text-[10px] text-slate-400 font-normal">Click to apply sequence</span>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              handleLineChange('Line 1');
                              setOrderNumber(toUpperCase(lineSeqInfo.line1PO));
                            }}
                            className={`flex items-center justify-between px-2.5 py-1.5 rounded-lg border text-xs font-mono transition-all cursor-pointer ${
                              line === 'Line 1'
                                ? 'bg-sky-50 border-sky-300 text-sky-900 font-black shadow-3xs'
                                : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100'
                            }`}
                          >
                            <span className="font-sans font-bold text-[10.5px]">Line 1:</span>
                            <span>{toUpperCase(lineSeqInfo.line1PO)}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              handleLineChange('Line 2');
                              setOrderNumber(toUpperCase(lineSeqInfo.line2PO));
                            }}
                            className={`flex items-center justify-between px-2.5 py-1.5 rounded-lg border text-xs font-mono transition-all cursor-pointer ${
                              line === 'Line 2'
                                ? 'bg-purple-50 border-purple-300 text-purple-900 font-black shadow-3xs'
                                : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100'
                            }`}
                          >
                            <span className="font-sans font-bold text-[10.5px]">Line 2:</span>
                            <span>{toUpperCase(lineSeqInfo.line2PO)}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              handleLineChange('Line 3');
                              setOrderNumber(toUpperCase(lineSeqInfo.line3PO));
                            }}
                            className={`flex items-center justify-between px-2.5 py-1.5 rounded-lg border text-xs font-mono transition-all cursor-pointer ${
                              line === 'Line 3'
                                ? 'bg-amber-50 border-amber-300 text-amber-900 font-black shadow-3xs'
                                : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100'
                            }`}
                          >
                            <span className="font-sans font-bold text-[10.5px]">Line 3:</span>
                            <span>{toUpperCase(lineSeqInfo.line3PO)}</span>
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                      {/* Customer / Retailer */}
                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label className="text-[11px] font-bold text-slate-600">
                            Customer / Retailer <span className="text-rose-500">*</span>
                          </label>
                        </div>
                        <input
                          id="modal-customer"
                          type="text"
                          value={customer}
                          onChange={(e) => setCustomer(e.target.value)}
                          placeholder="e.g. Nordstrom, Zara, H&M"
                          className={`w-full px-3 py-2 text-xs rounded-xl border ${
                            errors.customer ? 'border-rose-300 bg-rose-50/15 focus:ring-rose-500' : 'border-slate-200 focus:border-indigo-500'
                          } focus:outline-hidden focus:ring-2 focus:ring-indigo-500/20 text-slate-800 font-medium transition-all`}
                        />
                        {errors.customer && <span className="text-[10.5px] font-semibold text-rose-500 mt-1 block">{errors.customer}</span>}
                      </div>

                      {/* Color */}
                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label className="text-[11px] font-bold text-slate-600 flex items-center gap-1">
                            <Palette size={12} className="text-indigo-600" />
                            <span>Color</span>
                          </label>
                        </div>
                        <input
                          id="modal-color"
                          type="text"
                          value={color}
                          onChange={(e) => setColor(e.target.value)}
                          placeholder="e.g. Black, Sage Green, Navy, Maroon"
                          className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:border-indigo-500 focus:outline-hidden focus:ring-2 focus:ring-indigo-500/20 text-slate-800 font-medium transition-all"
                        />
                        {/* Quick model color suggestion pills if model has catalogue colors */}
                        {(() => {
                          const matchedModel = modelCatalogue.find(
                            m => m.name.toLowerCase().trim() === styleCode.toLowerCase().trim()
                          );
                          if (!matchedModel?.colors || matchedModel.colors.length === 0) return null;
                          return (
                            <div className="flex flex-wrap items-center gap-1 mt-1.5">
                              <span className="text-[9.5px] font-bold text-slate-400">Catalogue colors:</span>
                              {matchedModel.colors.map(col => {
                                const isIncluded = (color || '').toLowerCase().includes(col.toLowerCase());
                                const pantone = getPantoneColor(col);
                                return (
                                  <button
                                    key={col}
                                    type="button"
                                    onClick={() => {
                                      if (!color) {
                                        setColor(col);
                                      } else if (!isIncluded) {
                                        setColor(`${color}, ${col}`);
                                      }
                                    }}
                                    className={`px-2 py-0.5 rounded-md text-[9px] font-mono font-bold border transition-all cursor-pointer flex items-center gap-1.5 shadow-3xs ${
                                      isIncluded
                                        ? 'bg-indigo-100 text-indigo-900 border-indigo-300'
                                        : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                                    }`}
                                    title={pantone ? `Pantone: ${pantone.code} (${pantone.name}) • Click to add` : `Click to add ${col}`}
                                  >
                                    <span 
                                      className="h-1.5 w-1.5 rounded-full border border-black/20 shrink-0"
                                      style={{ backgroundColor: pantone ? pantone.hex : '#94a3b8' }}
                                    />
                                    <span>+ {col}</span>
                                  </button>
                                );
                              })}
                            </div>
                          );
                        })()}
                      </div>

                      {/* Production Line Selection */}
                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label className="text-[11px] font-bold text-slate-600">
                            Production Line <span className="text-rose-500">*</span>
                          </label>
                        </div>
                        <select
                          id="modal-production-line"
                          value={line}
                          onChange={(e) => handleLineChange(e.target.value)}
                          className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:border-indigo-500 focus:outline-hidden focus:ring-2 focus:ring-indigo-500/20 text-slate-800 font-semibold bg-white cursor-pointer transition-all"
                        >
                          <option value="Line 1">Line 1 (Sequence 1)</option>
                          <option value="Line 2">Line 2 (Sequence 2)</option>
                          <option value="Line 3">Line 3 (Sequence 3)</option>
                          <option value="Line 4">Line 4</option>
                          <option value="Line 5">Line 5</option>
                        </select>
                      </div>
                    </div>

                    {/* Production Tags Selection */}
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="text-[11px] font-bold text-slate-600 flex items-center gap-1">
                          <Tag size={12} className="text-indigo-600" />
                          <span>Production Specifications & Tags</span>
                        </label>
                        <span className="text-[10px] text-slate-400">Toggle applicable requirements</span>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        {[
                          {
                            id: 'Bordir',
                            label: 'Bordir (Embroidery)',
                            activeClass: 'bg-violet-600 border-violet-600 text-white shadow-3xs',
                            inactiveClass: 'bg-violet-50/60 border-violet-200 text-violet-800 hover:bg-violet-100/70',
                            dot: 'bg-violet-400'
                          },
                          {
                            id: 'Payet',
                            label: 'Payet (Beading)',
                            activeClass: 'bg-amber-600 border-amber-600 text-white shadow-3xs',
                            inactiveClass: 'bg-amber-50/60 border-amber-200 text-amber-900 hover:bg-amber-100/70',
                            dot: 'bg-amber-400'
                          },
                          {
                            id: '50%',
                            label: '50% Target Pace',
                            activeClass: 'bg-teal-600 border-teal-600 text-white shadow-3xs',
                            inactiveClass: 'bg-teal-50/60 border-teal-200 text-teal-800 hover:bg-teal-100/70',
                            dot: 'bg-teal-400'
                          },
                          {
                            id: 'CMT',
                            label: 'CMT (Pre-Cut)',
                            activeClass: 'bg-sky-600 border-sky-600 text-white shadow-3xs',
                            inactiveClass: 'bg-sky-50/60 border-sky-200 text-sky-800 hover:bg-sky-100/70',
                            dot: 'bg-sky-400'
                          }
                        ].map((tItem) => {
                          const isTagActive = tags.includes(tItem.id);
                          return (
                            <button
                              key={tItem.id}
                              id={`tag-btn-${tItem.id.replace('%', 'pct').toLowerCase()}`}
                              type="button"
                              onClick={() => {
                                setTags(prev => 
                                  prev.includes(tItem.id) 
                                    ? prev.filter(t => t !== tItem.id) 
                                    : [...prev, tItem.id]
                                );
                              }}
                              className={`py-2 px-2.5 text-center rounded-xl font-bold text-xs border transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                                isTagActive ? tItem.activeClass : tItem.inactiveClass
                              }`}
                            >
                              <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${isTagActive ? 'bg-white' : tItem.dot}`} />
                              <span className="truncate">{tItem.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  {/* Card 2: Production Volume & Progress */}
                  <div className="bg-white rounded-xl border border-slate-200/80 p-4 shadow-3xs space-y-3.5">
                    <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                      <div className="flex items-center gap-2">
                        <span className="p-1 rounded-md bg-emerald-50 text-emerald-600">
                          <CheckCircle2 size={14} />
                        </span>
                        <h4 className="font-bold text-slate-800 text-xs">Production Volume & Target</h4>
                      </div>
                      <span className="text-[11px] font-mono font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md">
                        {completionPct}% Complete
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                      {/* Target Quantity */}
                      <div>
                        <label className="text-[11px] font-bold text-slate-600 block mb-1">
                          Target Quantity (pcs) <span className="text-rose-500">*</span>
                        </label>
                        <input
                          id="modal-quantity"
                          type="number"
                          min="1"
                          value={quantity}
                          onChange={(e) => setQuantity(Number(e.target.value))}
                          className={`w-full px-3 py-2 text-xs rounded-xl border font-mono tabular-nums font-bold ${
                            errors.quantity ? 'border-rose-300 bg-rose-50/15 focus:ring-rose-500' : 'border-slate-200 focus:border-indigo-500'
                          } focus:outline-hidden focus:ring-2 focus:ring-indigo-500/20 text-slate-900 transition-all`}
                        />
                        {errors.quantity && <span className="text-[10.5px] font-semibold text-rose-500 mt-1 block">{errors.quantity}</span>}
                      </div>

                      {/* Completed Quantity */}
                      <div>
                        <label className="text-[11px] font-bold text-slate-600 block mb-1">
                          Actual Completed (pcs)
                        </label>
                        <input
                          id="modal-completed-qty"
                          type="number"
                          min="0"
                          value={completedQty}
                          onChange={(e) => setCompletedQty(Number(e.target.value))}
                          className={`w-full px-3 py-2 text-xs rounded-xl border font-mono tabular-nums font-bold ${
                            errors.completedQty ? 'border-rose-300 bg-rose-50/15 focus:ring-rose-500' : 'border-slate-200 focus:border-indigo-500'
                          } focus:outline-hidden focus:ring-2 focus:ring-indigo-500/20 text-slate-900 transition-all`}
                        />
                        {errors.completedQty && <span className="text-[10.5px] font-semibold text-rose-500 mt-1 block">{errors.completedQty}</span>}
                      </div>

                      {/* Standard / PO Unit Price */}
                      <div>
                        <label className="text-[11px] font-bold text-slate-600 block mb-1">
                          Unit Price (Rp / pcs)
                        </label>
                        <div className="relative">
                          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[10px] font-bold text-amber-700 font-mono">
                            Rp
                          </span>
                          <input
                            id="modal-unit-price"
                            type="number"
                            min="0"
                            step="1000"
                            placeholder="Optional"
                            value={price}
                            onChange={(e) => setPrice(e.target.value === '' ? '' : Math.max(0, parseInt(e.target.value, 10) || 0))}
                            className="w-full pl-8 pr-3 py-2 text-xs rounded-xl border border-slate-200 focus:border-amber-500 focus:outline-hidden focus:ring-2 focus:ring-amber-500/20 text-slate-900 font-mono tabular-nums font-bold transition-all"
                          />
                        </div>
                      </div>
                    </div>

                    {/* Progress Bar & Summary */}
                    <div className="space-y-1.5 pt-1">
                      <div className="w-full bg-slate-100 rounded-full h-2.5 overflow-hidden p-0.5 border border-slate-200/60">
                        <div 
                          className="bg-emerald-500 h-full rounded-full transition-all duration-300"
                          style={{ width: `${completionPct}%` }}
                        />
                      </div>
                      <div className="flex flex-wrap justify-between items-center gap-2 text-[10.5px] text-slate-500 font-medium">
                        <span className="tabular-nums">Completed: {completedQty.toLocaleString()} / {quantity.toLocaleString()} pcs</span>
                        <div className="flex items-center gap-3 tabular-nums">
                          {Number(price) > 0 && quantity > 0 && (
                            <span className="font-mono font-bold text-amber-800">
                              Est. PO Value: Rp {(Number(price) * quantity).toLocaleString()}
                            </span>
                          )}
                          <span className="font-semibold text-slate-700">
                            {Math.max(0, quantity - completedQty).toLocaleString()} pcs remaining
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Card 3: Schedule & Pipeline Milestones */}
                  <div className="bg-white rounded-xl border border-slate-200/80 p-4 shadow-3xs space-y-3.5">
                    <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                      <div className="flex items-center gap-2">
                        <span className="p-1 rounded-md bg-indigo-50 text-indigo-600">
                          <Calendar size={14} />
                        </span>
                        <h4 className="font-bold text-slate-800 text-xs">Production Schedule & Pipeline</h4>
                      </div>
                      <span className="text-[10px] font-bold text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded-md">
                        Indonesian Working Days
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      {/* Start Date */}
                      <div>
                        <label className="text-[11px] font-bold text-slate-600 block mb-1">
                          Start Date <span className="text-rose-500">*</span>
                        </label>
                        <input
                          id="modal-start-date"
                          type="date"
                          value={startDate}
                          onChange={(e) => setStartDate(e.target.value)}
                          className={`w-full px-3 py-2 text-xs rounded-xl border ${
                            errors.startDate ? 'border-rose-300 focus:ring-rose-500' : 'border-slate-200 focus:border-indigo-500'
                          } focus:outline-hidden focus:ring-2 focus:ring-indigo-500/20 text-slate-800 font-medium transition-all`}
                        />
                        {errors.startDate && <span className="text-[10.5px] font-semibold text-rose-500 mt-1 block">{errors.startDate}</span>}
                      </div>

                      {/* Due Date */}
                      <div>
                        <label className="text-[11px] font-bold text-slate-600 block mb-1">
                          Due Date / Finish Good Deadline <span className="text-rose-500">*</span>
                        </label>
                        <input
                          id="modal-due-date"
                          type="date"
                          value={dueDate}
                          onChange={(e) => setDueDate(e.target.value)}
                          className={`w-full px-3 py-2 text-xs rounded-xl border ${
                            errors.dueDate ? 'border-rose-300 focus:ring-rose-500' : 'border-slate-200 focus:border-indigo-500'
                          } focus:outline-hidden focus:ring-2 focus:ring-indigo-500/20 text-slate-800 font-medium transition-all`}
                        />
                        {errors.dueDate && <span className="text-[10.5px] font-semibold text-rose-500 mt-1 block">{errors.dueDate}</span>}
                      </div>
                    </div>

                    {/* Calculated Stages Visual Pipeline */}
                    {stageDueDates && (
                      <div className="bg-indigo-50/50 border border-indigo-150/70 rounded-xl p-3 space-y-2">
                        <div className="text-[10px] font-bold text-indigo-950 uppercase tracking-wider">
                          Target Stage Pipeline Milestones:
                        </div>
                        <div className="grid grid-cols-3 gap-2">
                          {/* Cutting Milestone */}
                          {tags.some(isCmtTag) ? (
                            <div className="bg-sky-50/70 rounded-lg p-2 border border-sky-200 text-center shadow-3xs">
                              <span className="text-[10px] text-sky-700 font-bold block uppercase">Cutting (Buyer)</span>
                              <span className="font-mono text-[11px] font-bold text-sky-600 mt-0.5 block">Skipped (CMT)</span>
                            </div>
                          ) : (
                            <div className="bg-white rounded-lg p-2 border border-indigo-100 text-center shadow-3xs">
                              <span className="text-[10px] text-slate-500 font-bold block uppercase">Cutting (Day 1)</span>
                              <span className="font-mono text-xs font-bold text-slate-900 mt-0.5 block">{stageDueDates.cuttingDueDate}</span>
                            </div>
                          )}

                          {/* Sewing Milestone */}
                          <div className="bg-white rounded-lg p-2 border border-indigo-100 text-center shadow-3xs">
                            <span className="text-[10px] text-slate-500 font-bold block uppercase">Sewing (Day 4)</span>
                            <span className="font-mono text-xs font-bold text-slate-900 mt-0.5 block">{stageDueDates.sewingDueDate}</span>
                          </div>

                          {/* FG Milestone */}
                          <div className="bg-indigo-600 text-white rounded-lg p-2 text-center shadow-xs">
                            <span className="text-[10px] text-indigo-100 font-bold block uppercase">Finish Good (Day 6)</span>
                            <span className="font-mono text-xs font-bold mt-0.5 block">{dueDate}</span>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* FG ETA Field (Admin Editable) */}
                    <div className="pt-2.5 border-t border-slate-100 space-y-1.5">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center space-x-1.5">
                          <label className="text-[11px] font-black uppercase tracking-wider text-slate-700">
                            Finished Good Arrival ETA (FG ETA)
                          </label>
                          {isAdmin ? (
                            <span className="px-1.5 py-0.5 rounded text-[8.5px] font-black uppercase tracking-wider bg-amber-500 text-white">
                              Admin Editable
                            </span>
                          ) : (
                            <span className="px-1.5 py-0.5 rounded text-[8.5px] font-black uppercase tracking-wider bg-slate-100 text-slate-500 border border-slate-200">
                              Admin Only
                            </span>
                          )}
                        </div>
                        {isAdmin && fgEtaDate && (
                          <button
                            type="button"
                            onClick={() => setFgEtaDate('')}
                            className="text-[10px] font-bold text-rose-500 hover:text-rose-700 hover:underline cursor-pointer"
                          >
                            Reset to Auto
                          </button>
                        )}
                      </div>

                      {isAdmin ? (
                        <div className="space-y-1">
                          <input
                            type="date"
                            value={fgEtaDate}
                            onChange={(e) => setFgEtaDate(e.target.value)}
                            className="w-full px-3 py-2 text-xs font-mono font-bold rounded-xl border border-slate-200 focus:border-indigo-500 focus:outline-hidden focus:ring-2 focus:ring-indigo-500/20 text-slate-800 transition-all"
                          />
                          <div className="flex items-center justify-between text-[10px] text-slate-400">
                            <span>
                              {fgEtaDate ? 'Overrides standard sewing lead-time calculation on FG ETA Board.' : 'Leave empty to auto-calculate from sewing start date + lead time.'}
                            </span>
                            {dueDate && (
                              <button
                                type="button"
                                onClick={() => setFgEtaDate(dueDate)}
                                className="font-bold text-indigo-600 hover:text-indigo-800 hover:underline cursor-pointer shrink-0 ml-2"
                              >
                                Match Due Date
                              </button>
                            )}
                          </div>
                        </div>
                      ) : (
                        <div className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200/80 text-xs font-mono font-semibold text-slate-600 flex items-center justify-between">
                          <span>{fgEtaDate || (dueDate ? `${dueDate} (Auto-calculated)` : 'Auto-calculated')}</span>
                          <span className="text-[10px] text-slate-400 font-sans font-medium">(Locked - admin only)</span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Card 4: Specifications & Notes */}
                  <div className="bg-white rounded-xl border border-slate-200/80 p-4 shadow-3xs space-y-2">
                    <div className="flex items-center gap-2 pb-1.5 border-b border-slate-100">
                      <span className="p-1 rounded-md bg-slate-100 text-slate-600">
                        <FileText size={14} />
                      </span>
                      <h4 className="font-bold text-slate-800 text-xs">Special Instructions & Technical Notes</h4>
                    </div>
                    <textarea
                      id="modal-notes"
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="e.g. Fabric blend: 100% cotton combed 30s. Embroidery on left chest pocket. Extra buttons included."
                      rows={3}
                      className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:border-indigo-500 focus:outline-hidden focus:ring-2 focus:ring-indigo-500/20 text-slate-800 font-medium transition-all"
                    />
                  </div>

                </div>
              )}

              {/* RIGHT COLUMN: Stage Status, Classifications, Actual Timelines & Audit Log */}
              {(activeTab === 'all' || activeTab === 'status' || activeTab === 'history') && (
                <div className={`${activeTab === 'all' ? 'lg:col-span-5' : 'w-full'} space-y-4`}>
                  
                  {/* Card 5: Production Stage & Activity Event */}
                  {(activeTab === 'all' || activeTab === 'status') && (
                    <div className="bg-white rounded-xl border border-slate-200/80 p-4 shadow-3xs space-y-3.5">
                      <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                        <div className="flex items-center gap-2">
                          <span className="p-1 rounded-md bg-indigo-50 text-indigo-600">
                            <Layers size={14} />
                          </span>
                          <h4 className="font-bold text-slate-800 text-xs">Production Stage & Activity</h4>
                        </div>
                        <span className="text-[10.5px] font-bold text-slate-500">Live Kanban Column</span>
                      </div>

                      {/* Status Dropdown */}
                      <div>
                        <label className="text-[11px] font-bold text-slate-600 block mb-1">
                          Current Stage Status <span className="text-rose-500">*</span>
                        </label>
                        <select
                          id="modal-status"
                          value={status}
                          onChange={(e) => {
                            const newStatus = e.target.value as ProductionStatus;
                            setStatus(newStatus);
                            
                            const norm = newStatus.toLowerCase();
                            const idx = processes.indexOf(newStatus);
                            const cutIdx = processes.findIndex(p => p.toLowerCase().includes('cut'));
                            const sewIdx = processes.findIndex(p => p.toLowerCase().includes('sew'));
                            const fgIdx = processes.findIndex(p => {
                              const n = p.toLowerCase();
                              return n.includes('finish') || n.includes('good') || n.includes('complete') || n.includes('done');
                            });

                            if (cutIdx !== -1 && idx < cutIdx) {
                              setActualCuttingStart('');
                              setActualSewingStart('');
                              setActualFGFinishDate('');
                            } else if (sewIdx !== -1 && idx < sewIdx) {
                              setActualSewingStart('');
                              setActualFGFinishDate('');
                            } else if (fgIdx !== -1 && idx < fgIdx) {
                              setActualFGFinishDate('');
                            } else if (!norm.includes('cut') && !norm.includes('sew') && !norm.includes('finish') && !norm.includes('good') && !norm.includes('complete') && !norm.includes('done')) {
                              setActualCuttingStart('');
                              setActualSewingStart('');
                              setActualFGFinishDate('');
                            }
                          }}
                          className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:border-indigo-500 focus:outline-hidden focus:ring-2 focus:ring-indigo-500/20 text-slate-900 bg-white font-bold cursor-pointer transition-all"
                        >
                          {processes.map((p) => {
                            let emoji = '⚙️';
                            const norm = p.toLowerCase();
                            if (norm.includes('cut')) emoji = '✂️';
                            else if (norm.includes('sew')) emoji = '🧵';
                            else if (norm.includes('finish') || norm.includes('good') || norm.includes('complete')) emoji = '📦';
                            return (
                              <option key={p} value={p}>
                                {emoji} {p}
                              </option>
                            );
                          })}
                        </select>
                      </div>

                      {/* Transition Event Note Log */}
                      <div>
                        <label className="text-[11px] font-bold text-slate-600 block mb-1">
                          Audit Event Note (Optional)
                        </label>
                        <input
                          id="modal-transition-notes"
                          type="text"
                          value={transitionNotes}
                          onChange={(e) => setTransitionNotes(e.target.value)}
                          placeholder="e.g. Cutters set up complete, moving to sewing"
                          className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:border-indigo-500 focus:outline-hidden focus:ring-2 focus:ring-indigo-500/20 text-slate-800 transition-all font-medium"
                        />
                      </div>
                    </div>
                  )}

                  {/* Card 6: Order Classification & Delivery Flags */}
                  {(activeTab === 'all' || activeTab === 'status') && (
                    <div className="bg-white rounded-xl border border-slate-200/80 p-4 shadow-3xs space-y-3">
                      <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                        <div className="flex items-center gap-2">
                          <span className="p-1 rounded-md bg-purple-50 text-purple-600">
                            <ListFilter size={14} />
                          </span>
                          <h4 className="font-bold text-slate-800 text-xs">Order Classification & Flags</h4>
                        </div>
                        <span className="text-[10px] text-slate-400">Click to toggle</span>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        {/* Unplanned */}
                        <button
                          type="button"
                          id="toggle-unplanned-tag"
                          onClick={() => setIsUnplanned(!isUnplanned)}
                          className={`flex items-center gap-2 px-3 py-2 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                            isUnplanned
                              ? 'bg-purple-50 border-purple-300 text-purple-800 shadow-3xs'
                              : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          <span className={`h-2 w-2 rounded-full shrink-0 ${isUnplanned ? 'bg-purple-600 ring-2 ring-purple-300' : 'bg-slate-300'}`} />
                          <span className="truncate">Unplanned</span>
                        </button>
                        
                        {/* Carryover */}
                        <button
                          type="button"
                          id="toggle-carryover-tag"
                          onClick={() => setIsCarryover(!isCarryover)}
                          className={`flex items-center gap-2 px-3 py-2 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                            isCarryover
                              ? 'bg-fuchsia-50 border-fuchsia-300 text-fuchsia-800 shadow-3xs'
                              : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          <span className={`h-2 w-2 rounded-full shrink-0 ${isCarryover ? 'bg-fuchsia-600 ring-2 ring-fuchsia-300' : 'bg-slate-300'}`} />
                          <span className="truncate">Carryover</span>
                        </button>

                        {/* Delivered Next Month */}
                        <button
                          type="button"
                          id="toggle-delivered-next-month-tag"
                          onClick={() => {
                            const nextVal = !isDeliveredNextMonth;
                            setIsDeliveredNextMonth(nextVal);
                            setIsMissed(nextVal);
                            if (nextVal) {
                              const autoReason = getOrderDisplayReason({
                                ...(order || {}),
                                dueDate,
                                actualFGFinishDate,
                                isDeliveredNextMonth: true
                              } as ProductionOrder);
                              if (!missedReason.trim() || missedReason.toLowerCase().includes('next month') || missedReason.toLowerCase().includes('deliver')) {
                                setMissedReason(autoReason || 'Delivered Next Month');
                              }
                            } else if (missedReason.toLowerCase().includes('next month') || missedReason.toLowerCase().includes('deliver')) {
                              setMissedReason('');
                            }
                          }}
                          className={`flex items-center gap-2 px-3 py-2 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                            isDeliveredNextMonth
                              ? 'bg-amber-100 border-amber-300 text-amber-950 font-black shadow-3xs'
                              : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          <span className={`h-2 w-2 rounded-full shrink-0 ${isDeliveredNextMonth ? 'bg-amber-700 ring-2 ring-amber-400' : 'bg-slate-300'}`} />
                          <span className="truncate">Deliv Next Month</span>
                        </button>

                        {/* Can't Deliver / Missed */}
                        <button
                          type="button"
                          id="toggle-missed-tag"
                          onClick={() => {
                            const nextVal = !(isMissed && !isDeliveredNextMonth);
                            setIsDeliveredNextMonth(false);
                            setIsMissed(nextVal);
                            if (!nextVal || missedReason.toLowerCase().includes('next month')) setMissedReason('');
                          }}
                          className={`flex items-center gap-2 px-3 py-2 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                            isMissed && !isDeliveredNextMonth
                              ? 'bg-rose-50 border-rose-300 text-rose-800 shadow-3xs'
                              : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                          }`}
                          title="Mark order as Can't Deliver / Missed"
                        >
                          <span className={`h-2 w-2 rounded-full shrink-0 ${isMissed && !isDeliveredNextMonth ? 'bg-rose-600 ring-2 ring-rose-300' : 'bg-slate-300'}`} />
                          <span className="truncate">Can't Deliver</span>
                        </button>
                      </div>

                      {!isDeliveredNextMonth && actualFGFinishDate && dueDate && actualFGFinishDate.substring(0, 7) > dueDate.substring(0, 7) && (
                        <p className="text-[10px] font-semibold text-amber-700 pt-1">
                          Auto-detected: FG finished in a later month than the due date, so this order counts as Delivered Next Month. Change the actual FG date to remove it.
                        </p>
                      )}

                      {/* Reason input when Missed or Delivered Next Month is active */}
                      {isMissed && (
                        <div className="pt-2 animate-fade-in space-y-1">
                          <label className="text-[10.5px] font-bold text-rose-700 flex items-center gap-1">
                            <AlertCircle size={12} />
                            <span>Reason for Can't Deliver / Delay</span>
                          </label>
                          <input
                            type="text"
                            id="missed-reason-input"
                            value={missedReason}
                            onChange={(e) => setMissedReason(e.target.value)}
                            placeholder="e.g. Fabric supplier delay, sewing machine maintenance..."
                            className="w-full text-xs px-3 py-2 bg-rose-50/20 border border-rose-250 rounded-xl text-slate-800 font-semibold focus:border-rose-500 focus:outline-hidden focus:ring-2 focus:ring-rose-500/20 transition-all shadow-3xs"
                          />
                        </div>
                      )}
                    </div>
                  )}

                  {/* Card 7: Actual Milestone Timestamps (Live Overrides) */}
                  {(activeTab === 'all' || activeTab === 'status') && (
                    <div className="bg-white rounded-xl border border-slate-200/80 p-4 shadow-3xs space-y-3">
                      <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                        <div className="flex items-center gap-2">
                          <span className="p-1 rounded-md bg-amber-50 text-amber-600">
                            <Clock size={14} />
                          </span>
                          <h4 className="font-bold text-slate-800 text-xs">Actual Milestone Timelines</h4>
                        </div>
                        {historyState && historyState.length > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              let actCutting = '';
                              let actSewing = '';
                              let actFG = '';
                              
                              const cutFound = historyState.find(h => h.toStatus.toLowerCase().includes('cut'));
                              if (cutFound) actCutting = toDatetimeLocalString(cutFound.timestamp);
                              
                              const sewFound = historyState.find(h => h.toStatus.toLowerCase().includes('sew'));
                              if (sewFound) actSewing = toDatetimeLocalString(sewFound.timestamp);
                              
                              const fgFound = historyState.find(h => {
                                const s = h.toStatus.toLowerCase();
                                return s.includes('finish') || s.includes('good') || s.includes('complete') || s.includes('done');
                              });
                              if (fgFound) actFG = toDatetimeLocalString(fgFound.timestamp);
                              
                              if (actCutting) setActualCuttingStart(actCutting);
                              if (actSewing) setActualSewingStart(actSewing);
                              if (actFG) setActualFGFinishDate(actFG);
                            }}
                            className="flex items-center gap-1 px-2 py-1 rounded-lg bg-indigo-50 text-indigo-700 hover:bg-indigo-100 transition-colors border border-indigo-200 cursor-pointer text-[10.5px] font-bold"
                          >
                            <History size={11} className="text-indigo-600" />
                            <span>Auto-fill</span>
                          </button>
                        )}
                      </div>

                      <div className="space-y-2.5">
                        {/* Cutting Actual */}
                        {tags.some(isCmtTag) ? (
                          <div className="px-3 py-2 rounded-xl bg-sky-50/60 border border-sky-200/80 flex items-center justify-between text-[11px] text-sky-800 font-semibold">
                            <span>✂️ Cutting Actual Start</span>
                            <span className="text-[10px] font-bold uppercase tracking-wide text-sky-600">Skipped (Buyer Panel · CMT)</span>
                          </div>
                        ) : (
                          <div>
                            <div className="flex justify-between items-center mb-1">
                              <label className="text-[10.5px] font-bold text-slate-600">✂️ Cutting Actual Start</label>
                              {actualCuttingStart && (
                                <button
                                  type="button"
                                  onClick={() => setActualCuttingStart('')}
                                  className="text-[10px] font-bold text-rose-500 hover:text-rose-700 hover:underline cursor-pointer"
                                >
                                  Clear
                                </button>
                              )}
                            </div>
                            <input
                              type="datetime-local"
                              value={actualCuttingStart}
                              onChange={(e) => setActualCuttingStart(e.target.value)}
                              className="w-full px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-800 focus:border-indigo-500 focus:outline-hidden focus:ring-2 focus:ring-indigo-500/20"
                            />
                          </div>
                        )}

                        {/* Sewing Actual */}
                        <div>
                          <div className="flex justify-between items-center mb-1">
                            <label className="text-[10.5px] font-bold text-slate-600">🧵 Sewing Actual Start</label>
                            {actualSewingStart && (
                              <button
                                type="button"
                                onClick={() => setActualSewingStart('')}
                                className="text-[10px] font-bold text-rose-500 hover:text-rose-700 hover:underline cursor-pointer"
                              >
                                Clear
                              </button>
                            )}
                          </div>
                          <input
                            type="datetime-local"
                            value={actualSewingStart}
                            onChange={(e) => setActualSewingStart(e.target.value)}
                            className="w-full px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-800 focus:border-indigo-500 focus:outline-hidden focus:ring-2 focus:ring-indigo-500/20"
                          />
                        </div>

                        {/* FG Actual */}
                        <div>
                          <div className="flex justify-between items-center mb-1">
                            <label className="text-[10.5px] font-bold text-slate-600">📦 Finish Good Completion</label>
                            {actualFGFinishDate && (
                              <button
                                type="button"
                                onClick={() => setActualFGFinishDate('')}
                                className="text-[10px] font-bold text-rose-500 hover:text-rose-700 hover:underline cursor-pointer"
                              >
                                Clear
                              </button>
                            )}
                          </div>
                          <input
                            type="datetime-local"
                            value={actualFGFinishDate}
                            onChange={(e) => setActualFGFinishDate(e.target.value)}
                            className="w-full px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-800 focus:border-indigo-500 focus:outline-hidden focus:ring-2 focus:ring-indigo-500/20"
                          />
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Card 8: Audit Log History */}
                  {(activeTab === 'all' || activeTab === 'history') && isEdit && (
                    <div className="bg-white rounded-xl border border-slate-200/80 p-4 shadow-3xs space-y-3">
                      <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                        <div className="flex items-center gap-2">
                          <span className="p-1 rounded-md bg-slate-100 text-slate-600">
                            <History size={14} />
                          </span>
                          <h4 className="font-bold text-slate-800 text-xs">Production Order Movement Log</h4>
                        </div>
                        <span className="text-[10px] text-slate-500 font-bold bg-slate-100 px-2 py-0.5 rounded-md">
                          {historyState.length} move{historyState.length !== 1 ? 's' : ''}
                        </span>
                      </div>

                      {historyState.length === 0 ? (
                        <p className="text-slate-400 text-center py-4 italic text-xs">No order movements recorded yet.</p>
                      ) : (
                        <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                          {historyState.map((log, idx) => (
                            <div key={idx} className="p-2.5 bg-slate-50/80 rounded-xl border border-slate-150 text-[11px] space-y-1">
                              <div className="flex justify-between items-center text-slate-500 font-medium">
                                <span className="font-mono text-[10px]">{new Date(log.timestamp).toLocaleString('en-US', { hour12: false })}</span>
                                <div className="flex items-center gap-1.5">
                                  <span className="font-bold inline-flex items-center gap-1 text-[10.5px]">
                                    <span className="text-slate-500">{log.fromStatus}</span>
                                    <ArrowRight size={10} className="text-slate-400" />
                                    <span className="text-indigo-600 font-extrabold">{log.toStatus}</span>
                                  </span>
                                  {!isReadOnly && (
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteHistoryLog(idx)}
                                      className="p-1 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-md transition-all cursor-pointer ml-1"
                                      title="Delete history entry"
                                    >
                                      <Trash2 size={11} />
                                    </button>
                                  )}
                                </div>
                              </div>
                              {log.notes && (
                                <p className="text-slate-700 font-medium italic pl-1 border-l-2 border-indigo-200">
                                  "{log.notes}"
                                </p>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                </div>
              )}

            </div>
          </fieldset>
        </form>

        {/* Footer */}
        <div className="px-6 py-3.5 border-t border-slate-200/80 bg-slate-50 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            {!isReadOnly && isEdit && onDelete && (
              <button
                id="delete-order-btn"
                type="button"
                onClick={() => {
                  setPendingConfirm({
                    title: `Delete Order #${orderNumber}`,
                    message: `Are you sure you want to permanently delete Production Order #${orderNumber}?`,
                    confirmLabel: 'Delete Order',
                    variant: 'danger',
                    onConfirm: () => {
                      setPendingConfirm(null);
                      onDelete(order.id);
                      onClose();
                    }
                  });
                }}
                className="px-3 py-2 text-xs font-bold text-rose-600 hover:bg-rose-50 hover:text-rose-700 rounded-xl transition-all flex items-center gap-1.5 cursor-pointer border border-transparent hover:border-rose-200"
              >
                <Trash2 size={14} />
                <span>Delete</span>
              </button>
            )}

            {!isReadOnly && isEdit && onDuplicate && order && (
              <button
                id="duplicate-order-form-btn"
                type="button"
                onClick={() => {
                  onDuplicate(order);
                  onClose();
                }}
                className="px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-200/60 rounded-xl transition-all flex items-center gap-1.5 cursor-pointer border border-slate-200 shadow-3xs"
                title="Create a duplicate copy of this order"
              >
                <Copy size={14} />
                <span>Duplicate</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-2.5">
            {isReadOnly ? (
              <button
                id="close-modal-btn"
                type="button"
                onClick={onClose}
                className="px-5 py-2 text-xs font-bold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-xl transition-all cursor-pointer shadow-3xs"
              >
                Close View
              </button>
            ) : (
              <>
                <button
                  id="cancel-modal-btn"
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-xs font-bold text-slate-600 hover:text-slate-800 bg-white hover:bg-slate-100 border border-slate-200 rounded-xl transition-all cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  id="submit-modal-btn"
                  type="button"
                  onClick={handleSubmit}
                  className="px-5 py-2 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl transition-all flex items-center gap-1.5 shadow-sm cursor-pointer"
                >
                  <Save size={14} />
                  <span>{isEdit ? 'Save Changes' : 'Create Order'}</span>
                </button>
              </>
            )}
          </div>
        </div>
      </div>
      {pendingConfirm && (
        <ConfirmDialog
          isOpen={true}
          title={pendingConfirm.title}
          message={pendingConfirm.message}
          confirmLabel={pendingConfirm.confirmLabel}
          variant={pendingConfirm.variant}
          onConfirm={pendingConfirm.onConfirm}
          onCancel={() => setPendingConfirm(null)}
        />
      )}
    </div>
  );
}
