import React, { useState, useEffect, useMemo } from 'react';
import { ProductionOrder, ProductionStatus, ModelLeadTimesMap, ModelCatalogueItem } from '../types';
import { User, CheckSquare, Edit, AlertCircle, Trash2, Copy, Lock } from 'lucide-react';
import { calculateStageDueDates, formatLocalDate, isDeliveredNextMonth, isCantDeliver, getOrderDisplayReason } from '../utils/dateHelper';
import { translate, LanguageMode } from '../utils/codex';
import { getEffectiveOrderTags, isCmtOrder, isCmtTag } from '../utils/modelHelper';
import { toUpperCase } from '../utils/textHelper';
import { getPantoneColor } from '../utils/pantoneHelper';
import ConfirmDialog from './ConfirmDialog';

// Helper to format ISO date (YYYY-MM-DD or YYYY-MM-DDTHH:mm:ss.sssZ) to displayable text
export const formatDateToDisplay = (isoString?: string): string => {
  if (!isoString) return 'N/A';

  if (isoString.includes('T')) {
    const parts = isoString.split('T');
    const datePart = parts[0];
    const timePart = parts[1].substring(0, 5);
    return `${datePart} ${timePart}`;
  }

  if (/^\d{4}-\d{2}-\d{2}$/.test(isoString)) return isoString;

  const partsDmy = isoString.split('/');
  if (partsDmy.length === 3) {
    const [day, month, year] = partsDmy;
    if (year.length === 4 && month.length === 2 && day.length === 2) {
      return `${year}-${month}-${day}`;
    }
  }

  return isoString;
};

// Helper to parse inputs to YYYY-MM-DD or full ISO string
export const parseDisplayToISO = (displayString: string): string | undefined => {
  const clean = displayString.trim();
  if (
    !clean ||
    clean.toLowerCase() === 'n/a' ||
    clean.toLowerCase() === 'na' ||
    clean.toLowerCase() === 'n.a.' ||
    clean === '—' ||
    clean === '-' ||
    clean.toLowerCase() === 'none'
  ) {
    return undefined;
  }

  const ymdHmRegex = /^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})[t ](\d{1,2}):(\d{2})/;
  const matchYmdHm = clean.match(ymdHmRegex);
  if (matchYmdHm) {
    let [_, y, m, d, hh, mm] = matchYmdHm;
    m = m.padStart(2, '0');
    d = d.padStart(2, '0');
    hh = hh.padStart(2, '0');
    mm = mm.padStart(2, '0');
    const dObj = new Date(`${y}-${m}-${d}T${hh}:${mm}:00`);
    return isNaN(dObj.getTime()) ? `${y}-${m}-${d}T${hh}:${mm}:00.000Z` : dObj.toISOString();
  }

  const dmyHmRegex = /^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})[t ](\d{1,2}):(\d{2})/;
  const matchDmyHm = clean.match(dmyHmRegex);
  if (matchDmyHm) {
    let [_, d, m, y, hh, mm] = matchDmyHm;
    d = d.padStart(2, '0');
    m = m.padStart(2, '0');
    hh = hh.padStart(2, '0');
    mm = mm.padStart(2, '0');
    const dObj = new Date(`${y}-${m}-${d}T${hh}:${mm}:00`);
    return isNaN(dObj.getTime()) ? `${y}-${m}-${d}T${hh}:${mm}:00.000Z` : dObj.toISOString();
  }

  const ymdRegex = /^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})$/;
  const matchYmd = clean.match(ymdRegex);
  if (matchYmd) {
    let [_, y, m, d] = matchYmd;
    m = m.padStart(2, '0');
    d = d.padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  const dmyRegex = /^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/;
  const matchDmy = clean.match(dmyRegex);
  if (matchDmy) {
    let [_, d, m, y] = matchDmy;
    d = d.padStart(2, '0');
    m = m.padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  const parsedDate = new Date(displayString);
  if (!isNaN(parsedDate.getTime())) {
    return parsedDate.toISOString();
  }

  return undefined;
};

interface ActualDateInputProps {
  value?: string;
  onChange: (newValue?: string) => void;
  className?: string;
}

function ActualDateInput({ value, onChange, className }: ActualDateInputProps) {
  const [tempValue, setTempValue] = useState<string>('');
  const [isFocused, setIsFocused] = useState(false);

  useEffect(() => {
    if (!isFocused) {
      setTempValue(formatDateToDisplay(value));
    }
  }, [value, isFocused]);

  const handleBlur = () => {
    setIsFocused(false);
    const parsed = parseDisplayToISO(tempValue);
    if (parsed !== value) {
      onChange(parsed);
    } else {
      setTempValue(formatDateToDisplay(value));
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.currentTarget.blur();
    } else if (e.key === 'Escape') {
      setTempValue(formatDateToDisplay(value));
      setIsFocused(false);
      e.currentTarget.blur();
    }
  };

  return (
    <input
      type="text"
      value={tempValue}
      onFocus={() => {
        setIsFocused(true);
        if (tempValue === 'N/A') {
          setTempValue('');
        }
      }}
      onChange={(e) => setTempValue(e.target.value)}
      onBlur={handleBlur}
      onKeyDown={handleKeyDown}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        (e.target as HTMLInputElement).select();
      }}
      placeholder="yyyy-mm-dd"
      className={className}
      title="Enter yyyy-mm-dd or N/A to clear"
    />
  );
}

interface OrderCardProps {
  order: ProductionOrder;
  processes: string[];
  isSelected: boolean;
  onSelectToggle: (orderId: string) => void;
  onEditClick: (order: ProductionOrder) => void;
  onStatusChange: (orderId: string, nextStatus: ProductionStatus) => void;
  onDelete: (orderId: string) => void;
  onDuplicate?: (order: ProductionOrder) => void;
  isReadOnly?: boolean;
  isArchived?: boolean;
  onOrderUpdate?: (order: ProductionOrder) => void;
  onCleanProcess?: (orderId: string, field: 'actualCuttingStart' | 'actualSewingStart' | 'actualFGFinishDate') => void;
  selectedMonthFilter?: string;
  offDays?: string[];
  ovtDays?: string[];
  modelLeadTimes?: ModelLeadTimesMap;
  modelCatalogue?: ModelCatalogueItem[];
  langMode?: LanguageMode;
}

function OrderCardComponent({
  order,
  processes,
  isSelected,
  onSelectToggle,
  onEditClick,
  onStatusChange,
  onDelete,
  onDuplicate,
  isReadOnly = false,
  isArchived: isArchivedProp,
  onOrderUpdate,
  onCleanProcess,
  selectedMonthFilter = 'All',
  offDays,
  ovtDays,
  modelLeadTimes,
  modelCatalogue,
  langMode = 'en',
}: OrderCardProps) {
  const isArchived = isArchivedProp ?? !!order.isArchived;
  const [showAllColors, setShowAllColors] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  const colorList = useMemo(() => {
    if (!order.color || !order.color.trim()) return [];
    return order.color
      .split(/[,/]/)
      .map(c => c.trim())
      .filter(Boolean);
  }, [order.color]);

  const t = (key: string, defaultText?: string) => {
    const res = translate(key, langMode);
    return res !== key ? res : (defaultText || key);
  };

  const isUnplanned = !!order.isUnplanned;
  const isCarryover = !!order.isCarryover;
  const isDelivNextMonth = isDeliveredNextMonth(order);
  const isMissed = !!order.isMissed || isDelivNextMonth || isCantDeliver(order);

  const simulatedToday = new Date();
  const dueDateObj = new Date(order.dueDate);
  const finalStatus = processes[processes.length - 1] || 'Finish Good';
  const isOverdue = dueDateObj < simulatedToday && order.status !== finalStatus;

  const computedStages = calculateStageDueDates(order.dueDate, offDays, ovtDays, order.styleCode, modelLeadTimes);
  const targetCuttingStr = order.cuttingDueDate || computedStages.cuttingDueDate;
  const targetSewingStr = order.sewingDueDate || computedStages.sewingDueDate;

  const getDateStatus = (inputStr?: string, targetStr?: string): 'Early' | 'On Time' | 'Late' | 'Pending' => {
    if (!inputStr) return 'Pending';
    const inputDate = inputStr.substring(0, 10);
    const targetDate = targetStr ? targetStr.substring(0, 10) : '';
    if (!targetDate) return 'On Time';
    if (inputDate < targetDate) return 'Early';
    if (inputDate > targetDate) return 'Late';
    return 'On Time';
  };

  const isCmt = useMemo(
    () => isCmtOrder(order, modelLeadTimes, modelCatalogue),
    [order, modelLeadTimes, modelCatalogue]
  );

  const cutStatus = getDateStatus(order.actualCuttingStart, targetCuttingStr);
  const sewStatus = getDateStatus(order.actualSewingStart, targetSewingStr);
  const fgStatus = getDateStatus(order.actualFGFinishDate, order.dueDate);

  const getOverallPVAStatus = (): 'Early' | 'On Time' | 'Late' => {
    const simulatedTodayStr = formatLocalDate(new Date());

    if (fgStatus !== 'Pending') {
      return fgStatus;
    }

    if (sewStatus !== 'Pending') {
      if (simulatedTodayStr > order.dueDate) {
        return 'Late';
      }
      return sewStatus === 'On Time' || sewStatus === 'Early' || sewStatus === 'Late' ? sewStatus : 'On Time';
    }

    if (isCmt) {
      // Pure CMT (buyer-cut panel): skips Cutting, so Start -> Sewing checks Sewing deadline
      if (simulatedTodayStr > targetSewingStr) {
        return 'Late';
      }
      return 'On Time';
    }

    if (cutStatus !== 'Pending') {
      if (simulatedTodayStr > targetSewingStr) {
        return 'Late';
      }
      return cutStatus === 'On Time' || cutStatus === 'Early' || cutStatus === 'Late' ? cutStatus : 'On Time';
    }

    if (simulatedTodayStr > targetCuttingStr) {
      return 'Late';
    }

    return 'On Time';
  };

  const overallPVA = getOverallPVAStatus();

  const overallPVAStyle = {
    Early: {
      borderL: 'border-l-4 border-l-indigo-500',
      border: 'border-indigo-100/80',
      bg: 'bg-indigo-50/15 hover:bg-indigo-50/25',
    },
    'On Time': {
      borderL: 'border-l-4 border-l-emerald-500',
      border: 'border-emerald-100/80',
      bg: 'bg-emerald-50/15 hover:bg-emerald-50/25',
    },
    Late: {
      borderL: 'border-l-4 border-l-rose-500',
      border: 'border-rose-100/80',
      bg: 'bg-rose-50/15 hover:bg-rose-50/25',
    }
  };

  let pvaStyle = overallPVAStyle[overallPVA];

  if (isUnplanned) {
    pvaStyle = {
      borderL: 'border-l-4 border-l-purple-500',
      border: 'border-purple-200/85',
      bg: 'bg-purple-50/15 hover:bg-purple-50/25',
    };
  } else if (isMissed) {
    pvaStyle = {
      borderL: 'border-l-4 border-l-slate-950',
      border: 'border-slate-300',
      bg: 'bg-slate-50/50 hover:bg-slate-100/50',
    };
  }

  const handleDragStart = (e: React.DragEvent) => {
    if (isReadOnly) {
      e.preventDefault();
      return;
    }
    e.dataTransfer.setData('text/plain', order.id);
    e.dataTransfer.effectAllowed = 'move';
  };

  const effectiveTags = React.useMemo(() => {
    return getEffectiveOrderTags(order, modelLeadTimes, modelCatalogue);
  }, [order, modelLeadTimes, modelCatalogue]);

  const getTagStyle = (tag: string) => {
    const tLower = tag.trim().toLowerCase();
    if (tLower === 'bordir' || tLower.includes('bordir')) {
      return {
        bg: 'bg-violet-50 text-violet-700 border-violet-200/80',
        dot: 'bg-violet-500',
        label: 'Bordir'
      };
    }
    if (tLower === 'payet' || tLower.includes('payet')) {
      return {
        bg: 'bg-amber-50 text-amber-700 border-amber-200/80',
        dot: 'bg-amber-500',
        label: 'Payet'
      };
    }
    if (tLower === '50%' || tLower.includes('50%') || tLower.includes('50')) {
      return {
        bg: 'bg-teal-50 text-teal-700 border-teal-200/80 font-mono',
        dot: 'bg-teal-500',
        label: '50%'
      };
    }
    if (isCmtTag(tag)) {
      return {
        bg: 'bg-sky-50 text-sky-700 border-sky-200/80',
        dot: 'bg-sky-500',
        label: 'CMT'
      };
    }
    return {
      bg: 'bg-slate-100 text-slate-700 border-slate-200',
      dot: 'bg-slate-400',
      label: tag
    };
  };

  return (
    <div
      id={`order-card-${order.id}`}
      {...((!isReadOnly && !isArchived) ? { draggable: true, onDragStart: handleDragStart } : {})}
      onClick={() => onEditClick(order)}
      className={`rounded-2xl border transition-all duration-200 group px-3 py-2.5 flex flex-col gap-1.5 relative h-auto self-start w-full bg-white select-none cursor-pointer ${
        isArchived
          ? 'border-l-4 border-l-slate-400 border-slate-300/80 bg-slate-100/90 text-slate-700 shadow-2xs'
          : `${pvaStyle.borderL} ${pvaStyle.border}`
      } ${
        isReadOnly || isArchived ? 'shadow-xs' : 'hover:border-slate-350 hover:shadow-md hover:-translate-y-0.5'
      } ${
        isOverdue && !isArchived ? 'border-rose-400 ring-1 ring-rose-300' : 'shadow-2xs'
      } ${
        isSelected && !isArchived ? 'border-indigo-500! ring-2 ring-indigo-500/20' : ''
      }`}
    >
      {isOverdue && !isArchived && (
        <div
          id={`overdue-banner-${order.id}`}
          className="bg-rose-500 text-white text-[9px] uppercase font-black text-center py-0.5 px-2 tracking-wider flex items-center justify-center space-x-1 rounded-t-xl -mt-2.5 -mx-3 mb-1 shadow-2xs"
        >
          <AlertCircle size={10} className="stroke-[2.5]" />
          <span>{t('overdue_work', 'OVERDUE WORK')}</span>
        </div>
      )}

      <div className="flex items-center justify-between gap-1.5 min-w-0">
        <div className="flex items-center space-x-1.5 min-w-0 truncate">
          {!isReadOnly && !isArchived && (
            <input
              type="checkbox"
              id={`checkbox-select-${order.id}`}
              checked={isSelected}
              onChange={(e) => {
                e.stopPropagation();
                onSelectToggle(order.id);
              }}
              onClick={(e) => e.stopPropagation()}
              className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer accent-indigo-600 shrink-0"
              title="Select Order"
            />
          )}

          <span
            className="text-[11px] font-bold text-indigo-600 font-mono tracking-tight truncate select-all"
            title={`PO #${toUpperCase(order.orderNumber)}`}
          >
            #{toUpperCase(order.orderNumber)}
          </span>

          {isArchived && (
            <span
              id={`archived-badge-${order.id}`}
              className="px-1.5 py-0.5 rounded-full text-[8.5px] font-black uppercase tracking-wider bg-slate-200 text-slate-700 border border-slate-300 flex items-center space-x-0.5 shrink-0 font-mono"
              title="Archived Order"
            >
              <Lock size={9} className="text-slate-600" />
              <span>{t('archived', 'Archived')}</span>
            </span>
          )}

          {order.line && effectiveTags.length === 0 && !order.color && !isUnplanned && (
            <span className="px-1.5 py-0.5 rounded-full text-[9px] font-extrabold bg-slate-100 text-slate-600 border border-slate-200/80 font-mono shrink-0">
              {order.line.replace(/Line\s*/i, '')}
            </span>
          )}
        </div>

        <div className="flex items-center space-x-0.5 shrink-0 text-slate-350">
          {!isReadOnly && !isArchived && onDuplicate && (
            <button
              type="button"
              id={`duplicate-order-card-btn-${order.id}`}
              onClick={(e) => {
                e.stopPropagation();
                onDuplicate(order);
              }}
              className="p-0.5 rounded text-slate-350 hover:text-indigo-600 hover:bg-slate-100 transition-colors cursor-pointer"
              title="Duplicate Order / PO"
            >
              <Copy size={12} className="stroke-[2]" />
            </button>
          )}

          {!isArchived && (
            <button
              type="button"
              id={`edit-order-btn-${order.id}`}
              onClick={(e) => {
                e.stopPropagation();
                onEditClick(order);
              }}
              className="p-0.5 rounded text-slate-350 hover:text-indigo-600 hover:bg-slate-100 transition-colors cursor-pointer"
              title={isReadOnly ? 'View Details' : 'Edit Order'}
            >
              <Edit size={12} className="stroke-[2]" />
            </button>
          )}

          {!isReadOnly && !isArchived && (
            <button
              type="button"
              id={`delete-order-card-btn-${order.id}`}
              onClick={(e) => {
                e.stopPropagation();
                setShowDeleteConfirm(true);
              }}
              className="p-0.5 rounded text-slate-350 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
              title="Delete Order"
            >
              <Trash2 size={12} className="stroke-[2]" />
            </button>
          )}
        </div>
      </div>

      {(effectiveTags.length > 0 ||
        order.color ||
        isUnplanned ||
        isCarryover ||
        isDelivNextMonth ||
        isMissed ||
        (order.line && (effectiveTags.length > 0 || order.color || isUnplanned))) && (
        <div className="flex flex-wrap items-center gap-1 pt-0.5 max-w-full">
          {effectiveTags.map((tagItem) => {
            const tagStyle = getTagStyle(tagItem);
            return (
              <span
                key={tagItem}
                id={`tag-badge-${order.id}-${tagStyle.label.replace('%', 'pct').toLowerCase()}`}
                className={`px-2 py-0.5 rounded-full text-[9px] font-extrabold uppercase tracking-wide border flex items-center space-x-1 shrink-0 ${tagStyle.bg}`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${tagStyle.dot}`} />
                <span>{tagStyle.label}</span>
              </span>
            );
          })}

          {colorList.length > 0 && (
            showAllColors ? (
              <div
                className="w-full flex flex-wrap gap-1 items-center p-1.5 rounded-lg bg-slate-50 border border-slate-200/90 text-[8.5px] font-mono text-slate-700 animate-fadeIn"
                onClick={(e) => {
                  e.stopPropagation();
                  setShowAllColors(false);
                }}
                title="Click to collapse color list"
              >
                <span className="text-[8px] font-black uppercase text-slate-400 mr-0.5">Colors ({colorList.length}):</span>
                {colorList.map((col, idx) => {
                  const pantone = getPantoneColor(col);
                  return (
                    <span
                      key={idx}
                      className="px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-700 font-extrabold text-[8px] shadow-3xs flex items-center space-x-1 select-none"
                    >
                      <span 
                        className="h-1.5 w-1.5 rounded-full shrink-0 border border-black/15 shadow-3xs" 
                        style={{ backgroundColor: pantone ? pantone.hex : '#64748b' }}
                      />
                      <span>{col}</span>
                    </span>
                  );
                })}
                <span className="text-[8px] text-indigo-600 hover:text-indigo-800 font-black underline cursor-pointer ml-auto">
                  less
                </span>
              </div>
            ) : (() => {
              const firstPantone = colorList.length > 0 ? getPantoneColor(colorList[0]) : null;
              return (
                <div className="inline-flex items-center gap-1 max-w-full">
                  <span
                    id={`card-color-${order.id}`}
                    className="px-2 py-0.5 rounded-full text-[9px] font-extrabold uppercase tracking-wide bg-slate-100 text-slate-700 border border-slate-200/80 inline-flex items-center space-x-1.5 max-w-full font-mono shadow-3xs select-none"
                    title={`Color: ${colorList.join(', ')}`}
                  >
                    <span 
                      className="h-2 w-2 rounded-full shrink-0 border border-black/15 shadow-3xs" 
                      style={{ backgroundColor: firstPantone ? firstPantone.hex : '#64748b' }}
                    />
                    <span className="truncate max-w-[130px]">
                      {colorList.length <= 2 ? colorList.join(', ') : colorList.slice(0, 2).join(', ')}
                    </span>
                  </span>
                  {colorList.length > 2 && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setShowAllColors(true);
                      }}
                      className="px-1.5 py-0.2 rounded-full bg-indigo-50 hover:bg-indigo-100 border border-indigo-200/80 text-indigo-700 font-black text-[8px] shrink-0 cursor-pointer transition-colors"
                      title="Click to view all colors"
                    >
                      +{colorList.length - 2}
                    </button>
                  )}
                </div>
              );
            })()
          )}

          {isUnplanned && (
            <span
              id={`unplanned-tag-${order.id}`}
              className="px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wide bg-purple-50 text-purple-700 border border-purple-200 flex items-center space-x-1 shrink-0"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-purple-500 animate-pulse" />
              <span>UNPLANNED ORDER</span>
            </span>
          )}

          {isCarryover && (
            <span
              id={`carryover-tag-${order.id}`}
              className="px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wide bg-fuchsia-50 text-fuchsia-700 border border-fuchsia-200 flex items-center space-x-1 shrink-0"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-fuchsia-500" />
              <span>Carryover</span>
            </span>
          )}

          {isDelivNextMonth && (
            <span
              id={`delivered-next-month-tag-${order.id}`}
              className="px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wide bg-amber-400 text-amber-950 border border-amber-500 flex items-center space-x-1 shrink-0 font-mono"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-amber-950" />
              <span>{getOrderDisplayReason(order, langMode) || 'Delivered Next Month'}</span>
            </span>
          )}

          {isMissed && !isDelivNextMonth && (
            <span
              id={`missed-tag-${order.id}`}
              title={order.missedReason ? `Reason: ${order.missedReason}` : "Can't Deliver"}
              className="px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wide bg-rose-600 text-white border border-rose-700 flex items-center space-x-1 shrink-0 font-mono shadow-3xs"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-white" />
              <span>Can't Deliver</span>
            </span>
          )}

          {order.line && (effectiveTags.length > 0 || order.color || isUnplanned) && (
            <span className="px-1.5 py-0.5 rounded-full text-[9px] font-extrabold bg-slate-100 text-slate-600 border border-slate-200/80 font-mono shrink-0">
              {order.line.replace(/Line\s*/i, '')}
            </span>
          )}
        </div>
      )}

      {order.styleCode && order.styleCode.trim() !== '' && (
        <h4 className="font-extrabold text-slate-900 tracking-tight text-[11px] uppercase select-all leading-tight">
          {toUpperCase(order.styleCode)}
        </h4>
      )}

      {(order.customer || (order.quantity && order.quantity > 0)) && (
        <div className="flex items-center justify-between text-[10.5px] text-slate-600">
          <div className="flex items-center space-x-1 text-slate-500 font-medium truncate max-w-[130px]" title={order.customer}>
            <User size={12} className="text-slate-400 shrink-0" />
            <span className="truncate">{order.customer || '—'}</span>
          </div>

          <div className="flex items-center space-x-1 text-slate-800 font-extrabold justify-end shrink-0">
            <CheckSquare size={12} className="text-indigo-600" />
            <span className="font-mono text-[10px]">
              {order.completedQty || 0}/{order.quantity || 0}{' '}
              <span className="text-[9px] text-slate-400 font-medium">pcs</span>
            </span>
          </div>
        </div>
      )}

      {showDeleteConfirm && (
        <ConfirmDialog
          isOpen={true}
          title={`Delete Order #${order.orderNumber}`}
          message={`Are you sure you want to permanently delete Production Order #${order.orderNumber}?`}
          confirmLabel="Delete Order"
          variant="danger"
          onConfirm={() => {
            setShowDeleteConfirm(false);
            onDelete(order.id);
          }}
          onCancel={() => setShowDeleteConfirm(false)}
        />
      )}
    </div>
  );
}

const OrderCard = React.memo(OrderCardComponent, (prev, next) => {
  if (prev.order !== next.order) {
    if (
      prev.order.id !== next.order.id ||
      prev.order.status !== next.order.status ||
      prev.order.completedQty !== next.order.completedQty ||
      prev.order.quantity !== next.order.quantity ||
      prev.order.dueDate !== next.order.dueDate ||
      prev.order.cuttingDueDate !== next.order.cuttingDueDate ||
      prev.order.sewingDueDate !== next.order.sewingDueDate ||
      prev.order.actualCuttingStart !== next.order.actualCuttingStart ||
      prev.order.actualSewingStart !== next.order.actualSewingStart ||
      prev.order.actualFGFinishDate !== next.order.actualFGFinishDate ||
      (prev.order.tags || []).join(',') !== (next.order.tags || []).join(',') ||
      prev.order.notes !== next.order.notes ||
      prev.order.color !== next.order.color ||
      prev.order.isMissed !== next.order.isMissed ||
      prev.order.isDeliveredNextMonth !== next.order.isDeliveredNextMonth ||
      prev.order.missedReason !== next.order.missedReason ||
      prev.order.isUnplanned !== next.order.isUnplanned ||
      prev.order.isCarryover !== next.order.isCarryover ||
      prev.order.isArchived !== next.order.isArchived
    ) {
      return false;
    }
  }

  return (
    prev.isSelected === next.isSelected &&
    prev.isReadOnly === next.isReadOnly &&
    prev.isArchived === next.isArchived &&
    prev.selectedMonthFilter === next.selectedMonthFilter &&
    prev.langMode === next.langMode &&
    prev.processes === next.processes &&
    prev.offDays === next.offDays &&
    prev.ovtDays === next.ovtDays &&
    prev.modelLeadTimes === next.modelLeadTimes &&
    prev.modelCatalogue === next.modelCatalogue
  );
});

export default OrderCard;