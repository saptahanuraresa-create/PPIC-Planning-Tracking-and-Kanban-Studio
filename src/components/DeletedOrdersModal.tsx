import React, { useMemo, useState } from 'react';
import {
  X,
  Search,
  RotateCcw,
  Trash2,
  Download,
  History,
  Calendar,
  User,
  Package,
  CheckCircle2,
  AlertCircle,
  Filter
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { DeletedOrderRecord, ProductionOrder } from '../types';
import ConfirmDialog, { ConfirmDialogVariant } from './ConfirmDialog';
import { useEscapeKey } from '../hooks/useEscapeKey';

interface DeletedOrdersModalProps {
  isOpen: boolean;
  deletedOrders: DeletedOrderRecord[];
  currentOrders: ProductionOrder[];
  isReadOnly?: boolean;
  onRestoreOrder: (record: DeletedOrderRecord) => void;
  onRemoveLogEntry: (recordId: string) => void;
  onClearAllLogs: () => void;
  onClose: () => void;
}

const formatTimestamp = (iso?: string): string => {
  if (!iso) return '—';
  try {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return iso;
    return d.toLocaleString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch {
    return iso;
  }
};

const formatShortDate = (dateStr?: string): string => {
  if (!dateStr) return '—';
  const clean = dateStr.split('T')[0];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return clean;
  const [y, m, d] = clean.split('-');
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${parseInt(d, 10)} ${months[parseInt(m, 10) - 1] || m} ${y}`;
};

export default function DeletedOrdersModal({
  isOpen,
  deletedOrders,
  currentOrders,
  isReadOnly = false,
  onRestoreOrder,
  onRemoveLogEntry,
  onClearAllLogs,
  onClose
}: DeletedOrdersModalProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [lineFilter, setLineFilter] = useState<string>('All');
  const [statusFilter, setStatusFilter] = useState<'all' | 'deleted' | 'restored'>('all');
  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string;
    message: string;
    confirmLabel?: string;
    variant?: ConfirmDialogVariant;
    onConfirm: () => void;
  } | null>(null);

  useEscapeKey(onClose, isOpen && !pendingConfirm);

  const activeOrderKeys = useMemo(() => {
    const ids = new Set<string>();
    const numbers = new Set<string>();
    (currentOrders || []).forEach(o => {
      if (o.id) ids.add(o.id);
      if (o.orderNumber) numbers.add(o.orderNumber.trim().toUpperCase());
    });
    return { ids, numbers };
  }, [currentOrders]);

  const sortedRecords = useMemo(() => {
    return [...(deletedOrders || [])].sort(
      (a, b) => new Date(b.deletedAt).getTime() - new Date(a.deletedAt).getTime()
    );
  }, [deletedOrders]);

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sortedRecords.filter(rec => {
      const ord = rec.order;
      if (!ord) return false;

      if (lineFilter !== 'All') {
        const line = (ord.line || 'Line 2').trim();
        if (line.toLowerCase() !== lineFilter.toLowerCase()) return false;
      }

      const isRestored = Boolean(rec.restoredAt);
      if (statusFilter === 'deleted' && isRestored) return false;
      if (statusFilter === 'restored' && !isRestored) return false;

      if (!q) return true;
      const haystack = [
        ord.orderNumber,
        ord.id,
        ord.styleCode,
        ord.color,
        ord.customer,
        ord.status,
        ord.line,
        ord.notes,
        rec.deletedByName,
        rec.deletedByEmail
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [sortedRecords, searchQuery, lineFilter, statusFilter]);

  const summary = useMemo(() => {
    let activeDeletedCount = 0;
    let restoredCount = 0;
    let totalDeletedQty = 0;
    sortedRecords.forEach(rec => {
      if (rec.restoredAt) restoredCount++;
      else activeDeletedCount++;
      totalDeletedQty += Number(rec.order?.quantity || 0);
    });
    return {
      total: sortedRecords.length,
      activeDeletedCount,
      restoredCount,
      totalDeletedQty
    };
  }, [sortedRecords]);

  if (!isOpen) return null;

  const handleExportExcel = () => {
    const rows = filteredRecords.map((rec, idx) => {
      const o = rec.order;
      return {
        'No': idx + 1,
        'Deleted At': formatTimestamp(rec.deletedAt),
        'Deleted By': rec.deletedByName || rec.deletedByEmail || 'Unknown',
        'Delete Source': rec.source === 'bulk' ? 'Bulk Delete' : 'Single Delete',
        'Archive Status': rec.restoredAt ? `Restored (${formatTimestamp(rec.restoredAt)})` : 'Deleted',
        'PO Number': o.orderNumber || o.id,
        'Style / Model': o.styleCode || '',
        'Color': o.color || '',
        'Customer': o.customer || '',
        'Line': o.line || 'Line 2',
        'Stage at Deletion': o.status || '',
        'Quantity (pcs)': Number(o.quantity || 0),
        'Completed Qty (pcs)': Number(o.completedQty || 0),
        'FG Due Date': (o.dueDate || '').split('T')[0],
        'Cutting Plan': (o.cuttingDueDate || '').split('T')[0],
        'Cutting Actual': (o.actualCuttingStart || '').split('T')[0],
        'Sewing Plan': (o.sewingDueDate || '').split('T')[0],
        'Sewing Actual': (o.actualSewingStart || '').split('T')[0],
        'FG Actual': (o.actualFGFinishDate || '').split('T')[0],
        'Tags': Array.isArray(o.tags) ? o.tags.join(', ') : '',
        'Notes': o.notes || ''
      };
    });

    const ws = XLSX.utils.json_to_sheet(rows);
    ws['!cols'] = [
      { wch: 5 },
      { wch: 20 },
      { wch: 22 },
      { wch: 14 },
      { wch: 22 },
      { wch: 16 },
      { wch: 18 },
      { wch: 16 },
      { wch: 16 },
      { wch: 10 },
      { wch: 14 },
      { wch: 14 },
      { wch: 16 },
      { wch: 13 },
      { wch: 13 },
      { wch: 14 },
      { wch: 13 },
      { wch: 14 },
      { wch: 13 },
      { wch: 16 },
      { wch: 30 }
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Deleted Orders');
    const dateStamp = new Date().toISOString().split('T')[0];
    XLSX.writeFile(wb, `deleted_orders_record_${dateStamp}.xlsx`);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 animate-fade-in"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-3xl border border-slate-200 shadow-2xl w-full max-w-6xl max-h-[92vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-slate-900 text-white px-5 py-4 flex items-center justify-between border-b border-slate-800 shrink-0">
          <div className="flex items-center space-x-3">
            <div className="p-2.5 bg-rose-500/20 text-rose-300 rounded-xl border border-rose-500/30">
              <History size={20} className="stroke-[2.5]" />
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <h2 className="text-base sm:text-lg font-extrabold tracking-tight">Deleted Orders Record</h2>
                <span className="text-[10px] font-black uppercase tracking-wider bg-slate-800 text-slate-200 px-2.5 py-0.5 rounded-full border border-slate-700">
                  {summary.total} {summary.total === 1 ? 'record' : 'records'}
                </span>
              </div>
              <p className="text-[11px] text-slate-400 font-medium mt-0.5">
                Audit log of removed purchase orders (single &amp; bulk deletions) with full snapshot details and 1-click restore.
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-2 hover:bg-slate-800 text-slate-400 hover:text-white rounded-xl transition-all cursor-pointer"
            title="Close"
          >
            <X size={18} className="stroke-[2.5]" />
          </button>
        </div>

        {/* Summary KPI Strip & Toolbar */}
        <div className="bg-slate-50 border-b border-slate-200 px-5 py-3.5 space-y-3 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <div className="bg-white border border-slate-200 rounded-xl px-3 py-1.5 flex items-center space-x-2 shadow-3xs">
                <span className="text-[10px] font-black uppercase text-slate-400">Logged</span>
                <span className="font-mono font-black text-slate-900">{summary.total}</span>
              </div>
              <div className="bg-white border border-rose-200 rounded-xl px-3 py-1.5 flex items-center space-x-2 shadow-3xs">
                <span className="text-[10px] font-black uppercase text-rose-500">Not Restored</span>
                <span className="font-mono font-black text-rose-700">{summary.activeDeletedCount}</span>
              </div>
              <div className="bg-white border border-emerald-200 rounded-xl px-3 py-1.5 flex items-center space-x-2 shadow-3xs">
                <span className="text-[10px] font-black uppercase text-emerald-600">Restored</span>
                <span className="font-mono font-black text-emerald-700">{summary.restoredCount}</span>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl px-3 py-1.5 flex items-center space-x-2 shadow-3xs">
                <span className="text-[10px] font-black uppercase text-slate-400">Total Qty Logged</span>
                <span className="font-mono font-black text-indigo-700">{summary.totalDeletedQty.toLocaleString()} pcs</span>
              </div>
            </div>

            <div className="flex items-center space-x-2">
              <button
                type="button"
                onClick={handleExportExcel}
                disabled={filteredRecords.length === 0}
                className="flex items-center space-x-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white font-extrabold text-xs px-3.5 py-2 rounded-xl transition-all shadow-3xs cursor-pointer"
              >
                <Download size={13} className="stroke-[2.5]" />
                <span>Export Excel</span>
              </button>

              {!isReadOnly && sortedRecords.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setPendingConfirm({
                      title: 'Clear All Deleted Order Logs?',
                      message: `This will permanently clear all ${sortedRecords.length} audit record(s) from the Deleted Orders Record. Orders already restored to the board will stay on the board.`,
                      confirmLabel: 'Clear All Logs',
                      variant: 'danger',
                      onConfirm: () => {
                        setPendingConfirm(null);
                        onClearAllLogs();
                      }
                    });
                  }}
                  className="flex items-center space-x-1.5 bg-white hover:bg-rose-50 text-rose-600 font-extrabold text-xs px-3 py-2 rounded-xl border border-rose-200 transition-all shadow-3xs cursor-pointer"
                >
                  <Trash2 size={13} className="stroke-[2.5]" />
                  <span>Clear Log</span>
                </button>
              )}
            </div>
          </div>

          {/* Search & Filters */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[220px]">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search PO #, style, color, customer, or user who deleted..."
                className="w-full pl-8 pr-8 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-400"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X size={13} />
                </button>
              )}
            </div>

            <div className="flex items-center space-x-1 bg-white border border-slate-200 rounded-xl p-1 text-[11px] font-extrabold">
              <Filter size={12} className="text-slate-400 ml-1.5 mr-0.5" />
              {(['All', 'Line 1', 'Line 2', 'Line 3'] as const).map(lineOpt => (
                <button
                  key={lineOpt}
                  type="button"
                  onClick={() => setLineFilter(lineOpt)}
                  className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
                    lineFilter === lineOpt
                      ? 'bg-slate-900 text-white shadow-3xs'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {lineOpt}
                </button>
              ))}
            </div>

            <div className="flex items-center space-x-1 bg-white border border-slate-200 rounded-xl p-1 text-[11px] font-extrabold">
              {([
                { id: 'all', label: 'All' },
                { id: 'deleted', label: 'Deleted' },
                { id: 'restored', label: 'Restored' }
              ] as const).map(opt => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setStatusFilter(opt.id)}
                  className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
                    statusFilter === opt.id
                      ? 'bg-indigo-600 text-white shadow-3xs'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 bg-white">
          {filteredRecords.length === 0 ? (
            <div className="py-16 text-center space-y-2.5">
              <div className="mx-auto h-12 w-12 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center">
                <Package size={24} />
              </div>
              <p className="text-sm font-extrabold text-slate-700">
                {sortedRecords.length === 0
                  ? 'No deleted orders recorded yet'
                  : 'No deleted orders match your filter'}
              </p>
              <p className="text-xs text-slate-400 max-w-md mx-auto">
                {sortedRecords.length === 0
                  ? 'Whenever any purchase order is removed via single delete or bulk delete, a full record will automatically appear here.'
                  : 'Try clearing the search query or switching the Line / Status filter above.'}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto border border-slate-200 rounded-2xl">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-black uppercase tracking-wider text-slate-500">
                    <th className="py-3 px-3.5">PO &amp; Style</th>
                    <th className="py-3 px-3">Color &amp; Tags</th>
                    <th className="py-3 px-3">Line / Stage</th>
                    <th className="py-3 px-3 text-right">Qty</th>
                    <th className="py-3 px-3">Due / Dates</th>
                    <th className="py-3 px-3">Deleted Info</th>
                    <th className="py-3 px-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredRecords.map((rec) => {
                    const ord = rec.order;
                    const poNum = ord.orderNumber || ord.id;
                    const isAlreadyOnBoard =
                      activeOrderKeys.ids.has(ord.id) ||
                      (poNum ? activeOrderKeys.numbers.has(poNum.trim().toUpperCase()) : false);
                    const lineLabel = ord.line || 'Line 2';
                    const lineBadgeClass =
                      lineLabel === 'Line 1'
                        ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                        : lineLabel === 'Line 3'
                          ? 'bg-amber-50 text-amber-700 border-amber-200'
                          : 'bg-purple-50 text-purple-700 border-purple-200';

                    return (
                      <tr key={rec.recordId} className="hover:bg-slate-50/80 transition-colors align-top">
                        <td className="py-3 px-3.5">
                          <div className="flex items-center space-x-2">
                            <span className="font-mono font-black text-slate-900 text-xs">{poNum}</span>
                            {rec.restoredAt && (
                              <span className="inline-flex items-center space-x-1 px-1.5 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 text-[9px] font-black uppercase">
                                <CheckCircle2 size={10} />
                                <span>Restored</span>
                              </span>
                            )}
                          </div>
                          <div className="font-bold text-slate-700 mt-0.5">
                            {ord.styleCode || 'No Style'}
                          </div>
                          {ord.customer && (
                            <div className="text-[10px] text-slate-400 font-semibold mt-0.5">
                              {ord.customer}
                            </div>
                          )}
                          {ord.notes && (
                            <div className="text-[10px] text-slate-500 italic mt-1 max-w-[220px] line-clamp-2" title={ord.notes}>
                              "{ord.notes}"
                            </div>
                          )}
                        </td>

                        <td className="py-3 px-3">
                          <div className="font-semibold text-slate-700">{ord.color || '—'}</div>
                          {Array.isArray(ord.tags) && ord.tags.length > 0 && (
                            <div className="flex flex-wrap gap-1 mt-1">
                              {ord.tags.map(tag => (
                                <span
                                  key={tag}
                                  className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200 text-[9px] font-extrabold"
                                >
                                  {tag}
                                </span>
                              ))}
                            </div>
                          )}
                        </td>

                        <td className="py-3 px-3">
                          <span className={`inline-block px-2 py-0.5 rounded-md border text-[10px] font-black ${lineBadgeClass}`}>
                            {lineLabel}
                          </span>
                          <div className="text-[10px] font-bold text-slate-600 mt-1">
                            Stage: <span className="text-slate-900">{ord.status || '—'}</span>
                          </div>
                        </td>

                        <td className="py-3 px-3 text-right font-mono">
                          <div className="font-black text-slate-900">
                            {Number(ord.quantity || 0).toLocaleString()} <span className="text-[10px] font-normal text-slate-400">pcs</span>
                          </div>
                          {Number(ord.completedQty || 0) > 0 && (
                            <div className="text-[10px] text-emerald-700 font-bold mt-0.5">
                              {Number(ord.completedQty).toLocaleString()} done
                            </div>
                          )}
                        </td>

                        <td className="py-3 px-3">
                          <div className="flex items-center space-x-1 text-[10.5px] font-bold text-slate-800">
                            <Calendar size={11} className="text-slate-400 shrink-0" />
                            <span>Due: {formatShortDate(ord.dueDate)}</span>
                          </div>
                          {(ord.actualCuttingStart || ord.actualSewingStart || ord.actualFGFinishDate) && (
                            <div className="text-[9.5px] text-slate-500 mt-1 space-y-0.5 font-mono">
                              {ord.actualCuttingStart && <div>Cut Act: {ord.actualCuttingStart.split('T')[0]}</div>}
                              {ord.actualSewingStart && <div>Sew Act: {ord.actualSewingStart.split('T')[0]}</div>}
                              {ord.actualFGFinishDate && <div>FG Act: {ord.actualFGFinishDate.split('T')[0]}</div>}
                            </div>
                          )}
                        </td>

                        <td className="py-3 px-3">
                          <div className="text-[10.5px] font-extrabold text-slate-800">
                            {formatTimestamp(rec.deletedAt)}
                          </div>
                          <div className="flex items-center space-x-1 text-[10px] text-slate-500 font-semibold mt-0.5">
                            <User size={10} className="text-slate-400 shrink-0" />
                            <span className="truncate max-w-[160px]" title={rec.deletedByEmail || rec.deletedByName}>
                              {rec.deletedByName || rec.deletedByEmail || 'System'}
                            </span>
                          </div>
                          <div className="mt-1">
                            <span className={`inline-block text-[9px] font-black uppercase px-1.5 py-0.5 rounded border ${
                              rec.source === 'bulk'
                                ? 'bg-amber-50 text-amber-800 border-amber-200'
                                : 'bg-slate-100 text-slate-600 border-slate-200'
                            }`}>
                              {rec.source === 'bulk' ? 'Bulk Delete' : 'Single Delete'}
                            </span>
                          </div>
                        </td>

                        <td className="py-3 px-3 text-right">
                          {!isReadOnly ? (
                            <div className="flex items-center justify-end space-x-1.5">
                              {isAlreadyOnBoard ? (
                                <span
                                  className="inline-flex items-center space-x-1 px-2.5 py-1.5 rounded-xl bg-slate-100 text-slate-500 border border-slate-200 text-[10px] font-extrabold"
                                  title="This PO is already active on the board"
                                >
                                  <AlertCircle size={11} />
                                  <span>On Board</span>
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setPendingConfirm({
                                      title: `Restore PO ${poNum}?`,
                                      message: `Restore PO ${poNum} (${ord.styleCode || 'No Style'} • ${Number(ord.quantity || 0).toLocaleString()} pcs) back to ${lineLabel} in stage "${ord.status}"?`,
                                      confirmLabel: 'Restore Order',
                                      variant: 'info',
                                      onConfirm: () => {
                                        setPendingConfirm(null);
                                        onRestoreOrder(rec);
                                      }
                                    });
                                  }}
                                  className="inline-flex items-center space-x-1 px-2.5 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-600 text-indigo-700 hover:text-white border border-indigo-200 hover:border-indigo-600 text-[10.5px] font-extrabold transition-all cursor-pointer"
                                  title="Restore this PO back onto the board"
                                >
                                  <RotateCcw size={11} className="stroke-[2.5]" />
                                  <span>Restore</span>
                                </button>
                              )}

                              <button
                                type="button"
                                onClick={() => {
                                  setPendingConfirm({
                                    title: `Remove Log for PO ${poNum}?`,
                                    message: `Remove this deletion record for PO ${poNum} from the Deleted Orders log?`,
                                    confirmLabel: 'Remove Entry',
                                    variant: 'danger',
                                    onConfirm: () => {
                                      setPendingConfirm(null);
                                      onRemoveLogEntry(rec.recordId);
                                    }
                                  });
                                }}
                                className="p-1.5 rounded-xl bg-white hover:bg-rose-50 text-slate-400 hover:text-rose-600 border border-slate-200 hover:border-rose-200 transition-all cursor-pointer"
                                title="Remove this log entry"
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          ) : (
                            <span className="text-[10px] text-slate-400 font-bold">Read-Only</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {pendingConfirm && (
        <ConfirmDialog
          isOpen={Boolean(pendingConfirm)}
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
