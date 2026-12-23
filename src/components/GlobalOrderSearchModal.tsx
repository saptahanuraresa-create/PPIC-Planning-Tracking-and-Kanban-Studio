import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useEscapeKey } from '../hooks/useEscapeKey';
import {
  Search,
  X,
  ArrowRight,
  AlertTriangle,
  CheckCircle2,
  Pencil,
  Palette,
  Package,
  Archive
} from 'lucide-react';
import { ProductionOrder, ModelCatalogueItem, ModelLeadTimesMap } from '../types';
import { formatLocalDate, isCantDeliver, isOrderDelivered } from '../utils/dateHelper';
import { getEffectiveOrderTags } from '../utils/modelHelper';

interface GlobalOrderSearchModalProps {
  isOpen: boolean;
  onClose: () => void;
  orders: ProductionOrder[];
  processes: string[];
  modelLeadTimes?: ModelLeadTimesMap;
  modelCatalogue?: ModelCatalogueItem[];
  isReadOnly?: boolean;
  onInspectOrder: (order: ProductionOrder) => void;
  onJumpToKanban: (order: ProductionOrder) => void;
  onEditOrder?: (order: ProductionOrder) => void;
}

type SearchScope = 'all' | 'active' | 'overdue' | 'done';

export default function GlobalOrderSearchModal({
  isOpen,
  onClose,
  orders,
  processes,
  modelLeadTimes = {},
  modelCatalogue = [],
  isReadOnly = false,
  onInspectOrder,
  onJumpToKanban,
  onEditOrder
}: GlobalOrderSearchModalProps) {
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<SearchScope>('all');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  const todayStr = useMemo(() => formatLocalDate(new Date()), []);
  const lastProcess = (processes && processes.length > 0 ? processes[processes.length - 1] : 'Finish Good')
    .trim()
    .toLowerCase();

  const isOrderDone = (o: ProductionOrder) => {
    const st = (o.status || '').trim().toLowerCase();
    const qty = Number(o.quantity) || 0;
    const compQty = Number(o.completedQty) || 0;
    return (
      st === lastProcess ||
      st.includes('finish') ||
      st.includes('selesai') ||
      st.includes('done') ||
      st.includes('complete') ||
      st === 'fg' ||
      (qty > 0 && compQty >= qty) ||
      isOrderDelivered(o)
    );
  };

  const isOrderOverdue = (o: ProductionOrder) => {
    if (o.isArchived || isCantDeliver(o) || isOrderDone(o)) return false;
    const target = o.fgEtaDate || o.dueDate;
    return Boolean(target && target < todayStr);
  };

  useEffect(() => {
    if (isOpen) {
      setActiveIndex(0);
      const timer = setTimeout(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      }, 30);
      return () => clearTimeout(timer);
    }
  }, [isOpen]);

  const scopeCounts = useMemo(() => {
    let active = 0;
    let overdue = 0;
    let done = 0;
    orders.forEach(o => {
      if (isOrderDone(o)) done += 1;
      else if (!o.isArchived && !isCantDeliver(o)) active += 1;
      if (isOrderOverdue(o)) overdue += 1;
    });
    return { all: orders.length, active, overdue, done };
  }, [orders, todayStr, lastProcess]);

  const results = useMemo(() => {
    const tokens = query
      .toLowerCase()
      .trim()
      .split(/\s+/)
      .filter(Boolean);

    const scoped = orders.filter(o => {
      if (scope === 'active') return !o.isArchived && !isCantDeliver(o) && !isOrderDone(o);
      if (scope === 'overdue') return isOrderOverdue(o);
      if (scope === 'done') return isOrderDone(o);
      return true;
    });

    const scored: Array<{ order: ProductionOrder; score: number }> = [];

    for (const o of scoped) {
      const poLower = (o.orderNumber || '').toLowerCase();
      const styleLower = (o.styleCode || '').toLowerCase();
      const colorLower = (o.color || '').toLowerCase();
      const custLower = (o.customer || '').toLowerCase();
      const lineLower = (o.line || 'Line 2').toLowerCase();
      const statusLower = (o.status || '').toLowerCase();
      const notesLower = (o.notes || '').toLowerCase();
      const tagsLower = getEffectiveOrderTags(o, modelLeadTimes, modelCatalogue).join(' ').toLowerCase();
      const dueLower = (o.dueDate || '').toLowerCase();
      const etaLower = (o.fgEtaDate || '').toLowerCase();

      const haystack = `${poLower} ${styleLower} ${colorLower} ${custLower} ${lineLower} ${statusLower} ${tagsLower} ${dueLower} ${etaLower} ${notesLower}`;

      if (tokens.length > 0 && !tokens.every(tok => haystack.includes(tok))) {
        continue;
      }

      let score = 0;
      if (tokens.length > 0) {
        const fullQ = tokens.join(' ');
        if (poLower === fullQ) score += 1000;
        else if (poLower.startsWith(fullQ)) score += 500;
        else if (poLower.includes(fullQ)) score += 250;
        if (styleLower === fullQ) score += 200;
        else if (styleLower.includes(fullQ)) score += 100;
        if (colorLower.includes(fullQ)) score += 80;
        if (custLower.includes(fullQ)) score += 60;
      } else {
        if (isOrderOverdue(o)) score += 300;
        else if (!isOrderDone(o) && !o.isArchived) score += 150;
        if ((o.dueDate || '').startsWith(todayStr.slice(0, 7))) score += 50;
      }

      if (!o.isArchived) score += 20;
      scored.push({ order: o, score });
    }

    scored.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return (a.order.dueDate || '9999-99-99').localeCompare(b.order.dueDate || '9999-99-99');
    });

    return scored.slice(0, 40).map(s => s.order);
  }, [orders, query, scope, modelLeadTimes, modelCatalogue, todayStr, lastProcess]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, scope]);

  useEffect(() => {
    if (!isOpen) return;
    const container = listRef.current;
    if (!container) return;
    const activeEl = container.querySelector(`[data-result-idx="${activeIndex}"]`) as HTMLElement | null;
    if (activeEl) {
      activeEl.scrollIntoView({ block: 'nearest' });
    }
  }, [activeIndex, isOpen]);

  useEscapeKey(onClose, isOpen);

  if (!isOpen) return null;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex(prev => (results.length === 0 ? 0 : (prev + 1) % results.length));
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex(prev => (results.length === 0 ? 0 : (prev - 1 + results.length) % results.length));
      return;
    }
    if (e.key === 'Enter' && results[activeIndex]) {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) {
        onJumpToKanban(results[activeIndex]);
        onClose();
      } else {
        onInspectOrder(results[activeIndex]);
        onClose();
      }
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-start justify-center pt-[8vh] px-4 animate-in fade-in duration-150"
      onClick={onClose}
      onKeyDown={handleKeyDown}
    >
      <div
        className="w-full max-w-2xl bg-white rounded-3xl border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[80vh]"
        onClick={e => e.stopPropagation()}
      >
        {/* Top Search Input */}
        <div className="p-4 border-b border-slate-100 flex items-center gap-3 bg-slate-50/70">
          <Search size={18} className="text-indigo-600 shrink-0 stroke-[2.5]" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Search any PO #, Style, Color, Customer, Line, or Tag..."
            className="flex-1 bg-transparent text-sm font-bold text-slate-900 placeholder:text-slate-400 outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 transition-colors cursor-pointer"
              title="Clear search"
            >
              <X size={15} />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="text-[10px] font-black uppercase px-2 py-1 rounded-lg bg-white border border-slate-200 text-slate-500 hover:text-slate-800 cursor-pointer shrink-0"
          >
            Esc
          </button>
        </div>

        {/* Scope Filter Bar */}
        <div className="px-4 py-2.5 border-b border-slate-100 flex items-center justify-between gap-2 flex-wrap bg-white">
          <div className="flex items-center gap-1.5 flex-wrap">
            {(
              [
                { id: 'all', label: 'All Orders', count: scopeCounts.all },
                { id: 'active', label: 'Active WIP', count: scopeCounts.active },
                { id: 'overdue', label: 'Overdue', count: scopeCounts.overdue },
                { id: 'done', label: 'Completed FG', count: scopeCounts.done }
              ] as { id: SearchScope; label: string; count: number }[]
            ).map(tab => {
              const isSelected = scope === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setScope(tab.id)}
                  className={`px-2.5 py-1 rounded-xl text-[10px] font-black uppercase tracking-wide border transition-all cursor-pointer flex items-center gap-1.5 ${
                    isSelected
                      ? tab.id === 'overdue'
                        ? 'bg-rose-600 text-white border-rose-700'
                        : 'bg-slate-900 text-white border-slate-950'
                      : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`px-1.5 py-0.2 rounded-md text-[9px] font-mono ${
                      isSelected ? 'bg-white/20 text-white' : 'bg-slate-200/80 text-slate-700'
                    }`}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>
          <span className="text-[10px] font-bold text-slate-400">
            Showing {results.length} {results.length === 40 ? '(top 40)' : 'matches'}
          </span>
        </div>

        {/* Matching Results */}
        <div ref={listRef} className="flex-1 overflow-y-auto p-2.5 space-y-1.5 bg-slate-50/40">
          {results.length === 0 ? (
            <div className="py-12 text-center space-y-2">
              <Package size={24} className="mx-auto text-slate-300" />
              <p className="text-xs font-black text-slate-700">No matching Purchase Orders found</p>
              <p className="text-[11px] font-semibold text-slate-400">
                Try searching a different PO number, style, color, or switch scope above.
              </p>
            </div>
          ) : (
            results.map((ord, idx) => {
              const isSelected = idx === activeIndex;
              const overdue = isOrderOverdue(ord);
              const done = isOrderDone(ord);
              const cantDeliver = isCantDeliver(ord);
              const targetDate = ord.fgEtaDate || ord.dueDate || '-';

              return (
                <div
                  key={ord.id}
                  data-result-idx={idx}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => {
                    onInspectOrder(ord);
                    onClose();
                  }}
                  className={`rounded-2xl border p-3 transition-all cursor-pointer flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 ${
                    isSelected
                      ? 'bg-indigo-50/75 border-indigo-300 shadow-xs'
                      : 'bg-white border-slate-200/90 hover:border-slate-300'
                  }`}
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs font-black text-slate-900 tracking-tight">
                        {ord.orderNumber || ord.id}
                      </span>
                      <span className="text-[10.5px] font-extrabold text-indigo-700 bg-indigo-50 border border-indigo-200/80 px-2 py-0.2 rounded-md">
                        {ord.styleCode || '-'}
                      </span>
                      {ord.color && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold text-slate-700 bg-slate-100 border border-slate-200 px-2 py-0.2 rounded-md">
                          <Palette size={10} className="text-slate-500" />
                          <span>{ord.color}</span>
                        </span>
                      )}
                      {ord.isArchived && (
                        <span className="inline-flex items-center gap-1 text-[9px] font-black uppercase text-slate-500 bg-slate-100 border border-slate-200 px-1.5 py-0.2 rounded-md">
                          <Archive size={9} />
                          <span>Archived</span>
                        </span>
                      )}
                      {overdue && (
                        <span className="inline-flex items-center gap-1 text-[9px] font-black uppercase text-rose-700 bg-rose-100 border border-rose-200 px-1.5 py-0.2 rounded-md">
                          <AlertTriangle size={9} />
                          <span>Overdue</span>
                        </span>
                      )}
                      {done && !overdue && (
                        <span className="inline-flex items-center gap-1 text-[9px] font-black uppercase text-emerald-700 bg-emerald-100 border border-emerald-200 px-1.5 py-0.2 rounded-md">
                          <CheckCircle2 size={9} />
                          <span>FG Done</span>
                        </span>
                      )}
                      {cantDeliver && (
                        <span className="text-[9px] font-black uppercase text-rose-700 bg-rose-50 border border-rose-200 px-1.5 py-0.2 rounded-md">
                          Can&apos;t Deliver
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-[10.5px] font-semibold text-slate-500 tabular-nums">
                      <span>{ord.customer || '-'}</span>
                      <span>·</span>
                      <span className="font-bold text-slate-700">{ord.line || 'Line 2'}</span>
                      <span>·</span>
                      <span className="font-bold text-slate-700">{ord.status}</span>
                      <span>·</span>
                      <span>
                        {(ord.completedQty || 0).toLocaleString()} / {(ord.quantity || 0).toLocaleString()} pcs
                      </span>
                      <span>·</span>
                      <span className={overdue ? 'text-rose-600 font-black' : 'text-slate-600 font-bold'}>
                        Due {targetDate}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0" onClick={e => e.stopPropagation()}>
                    {!isReadOnly && onEditOrder && (
                      <button
                        type="button"
                        onClick={() => {
                          onEditOrder(ord);
                          onClose();
                        }}
                        className="px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10px] font-extrabold flex items-center gap-1 cursor-pointer transition-colors"
                        title="Edit order"
                      >
                        <Pencil size={11} />
                        <span>Edit</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        onJumpToKanban(ord);
                        onClose();
                      }}
                      className="px-2.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-[10px] font-extrabold flex items-center gap-1 cursor-pointer transition-colors"
                      title="Open & filter on Kanban board"
                    >
                      <span>Kanban</span>
                      <ArrowRight size={11} />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer Hints */}
        <div className="px-4 py-2 border-t border-slate-100 bg-white flex items-center justify-between text-[10px] font-bold text-slate-400">
          <div className="flex items-center gap-3">
            <span>↑↓ Navigate</span>
            <span>↵ Inspect Detail</span>
            <span>Ctrl+↵ Jump to Kanban</span>
          </div>
          <span>Esc to close</span>
        </div>
      </div>
    </div>
  );
}
