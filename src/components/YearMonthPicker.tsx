import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Calendar, ChevronDown, Check, X } from 'lucide-react';

export interface MonthBadgeInfo {
  liveCount?: number;
  archivedCount?: number;
  isFullyArchived?: boolean;
  showLiveCountBadge?: boolean;
  isCurrentMonth?: boolean;
}

export type MonthFormatMode = 'MMM YYYY' | 'MMM YY' | 'MM YY' | 'full';

export interface YearMonthPickerProps {
  value: string; // "YYYY-MM" or "All"
  onChange: (value: string) => void;
  availableMonths: string[]; // List of selectable "YYYY-MM" strings (or may contain "All")
  variant?: 'tabs' | 'dropdown' | 'split';
  className?: string;
  triggerClassName?: string;
  theme?: 'light' | 'dark-slate' | 'navy' | string;
  langMode?: 'en' | 'id';

  // Optional props for rich month indicators
  totalOrdersCount?: number;
  getMonthBadge?: (monthId: string) => MonthBadgeInfo;
  isReadOnly?: boolean;
  monthFormatMode?: MonthFormatMode;
}

// Local helper to format month labels
export const formatMonthLabel = (
  yearMonthStr: string,
  mode: MonthFormatMode | 'compact' | 'long' | 'short' = 'full',
  langMode: 'en' | 'id' = 'en'
): string => {
  if (!yearMonthStr || yearMonthStr === 'All') {
    return langMode === 'id' ? 'Semua Bulan' : 'All Months';
  }
  const parts = yearMonthStr.split('-');
  const year = parts[0];
  const month = parts[1];
  if (!year || !month) return yearMonthStr;

  const date = new Date(Number(year), Number(month) - 1, 1);
  const locale = langMode === 'id' ? 'id-ID' : 'en-US';
  const shortMonth = date.toLocaleDateString(locale, { month: 'short' });
  const fullMonth = date.toLocaleDateString(locale, { month: 'long' });
  const shortYear = year.slice(-2);
  const paddedMonth = month.padStart(2, '0');

  if (mode === 'MM YY') {
    return `${paddedMonth}/${shortYear}`;
  }
  if (mode === 'MMM YY') {
    return `${shortMonth} '${shortYear}`;
  }
  if (mode === 'MMM YYYY' || mode === 'compact' || mode === 'short') {
    return `${shortMonth} ${year}`;
  }
  return `${fullMonth} ${year}`;
};

export const YearMonthPicker: React.FC<YearMonthPickerProps> = ({
  value,
  onChange,
  availableMonths,
  variant = 'dropdown',
  className = '',
  triggerClassName = '',
  theme = 'light',
  langMode = 'en',
  totalOrdersCount,
  getMonthBadge,
  isReadOnly = false,
  monthFormatMode = 'MMM YYYY',
}) => {
  // Normalize & sanitize available months (filter out 'All' and non-YYYY-MM strings for year extraction)
  const validMonths = useMemo(() => {
    const set = new Set<string>();
    availableMonths.forEach((m) => {
      if (m && m !== 'All' && /^\d{4}-\d{2}$/.test(m)) {
        set.add(m);
      }
    });
    // Sort descending by default (newest first)
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [availableMonths]);

  // Extract distinct available years (sorted descending e.g. 2026, 2025)
  const availableYears = useMemo(() => {
    const years = new Set<string>();
    validMonths.forEach((m) => {
      years.add(m.substring(0, 4));
    });
    return Array.from(years).sort((a, b) => b.localeCompare(a));
  }, [validMonths]);

  // Active year filter for scoping the months selector
  const [selectedYearFilter, setSelectedYearFilter] = useState<string>(() => {
    if (value && value !== 'All' && /^\d{4}-\d{2}$/.test(value)) {
      return value.substring(0, 4);
    }
    return availableYears[0] || 'All';
  });

  // Determine current timeline reference month (YYYY-MM)
  const currentTimelineMonth = useMemo(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  }, []);

  const getMonthOffset = (monthId: string): number => {
    if (!/^\d{4}-\d{2}$/.test(monthId)) return 0;
    const [y1, m1] = monthId.split('-').map(Number);
    const [y2, m2] = currentTimelineMonth.split('-').map(Number);
    return (y1 - y2) * 12 + (m1 - m2);
  };

  // Helper to format display name reliably using standard calendar calculation
  const getMonthDisplayName = (monthId: string): string => {
    return formatMonthLabel(monthId, monthFormatMode, langMode);
  };

  // Filtered months for the selected year (used by dropdown variant)
  const monthsForSelectedYear = useMemo(() => {
    if (selectedYearFilter === 'All') return validMonths;
    return validMonths.filter((m) => m.startsWith(selectedYearFilter));
  }, [validMonths, selectedYearFilter]);

  // Dropdown open states
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const triggerBtnRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const [popoverPos, setPopoverPos] = useState<{
    top?: number;
    bottom?: number;
    left: number;
    width: number;
    maxHeight: number;
  } | null>(null);

  // Sync selected year if value changes externally to a month from another year
  useEffect(() => {
    if (value && value !== 'All' && /^\d{4}-\d{2}$/.test(value)) {
      const yearFromVal = value.substring(0, 4);
      setSelectedYearFilter(yearFromVal);
    }
  }, [value]);

  const updatePopoverPosition = useCallback(() => {
    const el = triggerBtnRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const panelWidth = Math.min(272, vw - 16);
    const left = Math.max(8, Math.min(rect.left, vw - panelWidth - 8));

    const spaceBelow = vh - rect.bottom - 12;
    const spaceAbove = rect.top - 12;

    if (spaceBelow >= 280 || spaceBelow >= spaceAbove) {
      setPopoverPos({
        top: rect.bottom + 6,
        left,
        width: panelWidth,
        maxHeight: Math.max(180, Math.min(390, spaceBelow))
      });
    } else {
      setPopoverPos({
        bottom: vh - rect.top + 6,
        left,
        width: panelWidth,
        maxHeight: Math.max(180, Math.min(390, spaceAbove))
      });
    }
  }, []);

  // Jump to month state for Kanban tabs variant
  const [isJumpOpen, setIsJumpOpen] = useState(false);
  const jumpRef = useRef<HTMLDivElement>(null);

  // Sync selected year when opening dropdown + keep popover anchored on scroll/resize
  useEffect(() => {
    if (!isDropdownOpen) return;
    if (value && value !== 'All' && /^\d{4}-\d{2}$/.test(value)) {
      setSelectedYearFilter(value.substring(0, 4));
    }
    updatePopoverPosition();

    const handleReposition = () => updatePopoverPosition();
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsDropdownOpen(false);
    };

    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isDropdownOpen, value, updatePopoverPosition]);

  // Close dropdown on click outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      const clickedInsideTrigger = dropdownRef.current?.contains(target);
      const clickedInsidePopover = popoverRef.current?.contains(target);
      if (!clickedInsideTrigger && !clickedInsidePopover) {
        setIsDropdownOpen(false);
      }
      if (jumpRef.current && !jumpRef.current.contains(target)) {
        setIsJumpOpen(false);
      }
    };
    if (isDropdownOpen || isJumpOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isDropdownOpen, isJumpOpen]);

  // Rolling 3-month display window (prev, current, next month relative to real date, recalculated on load)
  const rollingThreeMonths = useMemo(() => {
    const [y, m] = currentTimelineMonth.split('-').map(Number);
    // previous month (-1)
    const prevDate = new Date(y, m - 2, 1);
    const prevM = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, '0')}`;
    // current month (0)
    const currM = currentTimelineMonth;
    // next month (+1)
    const nextDate = new Date(y, m, 1);
    const nextM = `${nextDate.getFullYear()}-${String(nextDate.getMonth() + 1).padStart(2, '0')}`;
    return [prevM, currM, nextM];
  }, [currentTimelineMonth]);

  // =========================================================================
  // REUSABLE SPLIT YEAR + MONTH MECHANIC (Used by both Jump panel & Report Modals)
  // =========================================================================
  const splitYears = useMemo(() => {
    if (availableYears.length > 0) return availableYears;
    return [String(new Date().getFullYear())];
  }, [availableYears]);

  const [splitSelectedYear, setSplitSelectedYear] = useState<string>(() => {
    if (value && value !== 'All' && /^\d{4}-\d{2}$/.test(value)) {
      return value.substring(0, 4);
    }
    return availableYears[0] || String(new Date().getFullYear());
  });

  // Sync year state when value changes externally to another year
  useEffect(() => {
    if (value && value !== 'All' && /^\d{4}-\d{2}$/.test(value)) {
      const valYear = value.substring(0, 4);
      setSplitSelectedYear(prev => (prev !== valYear ? valYear : prev));
    }
  }, [value]);

  // If availableYears updates and current splitSelectedYear is not in it, fallback to newest year
  useEffect(() => {
    if (availableYears.length > 0 && !availableYears.includes(splitSelectedYear) && (!value || value === 'All')) {
      setSplitSelectedYear(availableYears[0]);
    }
  }, [availableYears, splitSelectedYear, value]);

  // Months scoped to whichever year is selected in the Year dropdown/selector
  const monthsForSplitYear = useMemo(() => {
    return validMonths.filter((m) => m.startsWith(splitSelectedYear));
  }, [validMonths, splitSelectedYear]);

  const handleSplitYearChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const newYear = e.target.value;
    setSplitSelectedYear(newYear);
    const monthsInNewYear = validMonths.filter((m) => m.startsWith(newYear));
    if (monthsInNewYear.length > 0) {
      onChange(monthsInNewYear[0]);
    } else {
      onChange('All');
    }
  };

  const handleSplitMonthChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    onChange(e.target.value);
  };

  // Helper for single month name only
  const getMonthNameOnly = (monthId: string): string => {
    if (!monthId || monthId === 'All') return langMode === 'id' ? 'Semua Bulan Produksi' : 'All Production Months';
    const parts = monthId.split('-');
    const year = parts[0];
    const month = parts[1];
    if (!year || !month) return monthId;
    const date = new Date(Number(year), Number(month) - 1, 1);
    const locale = langMode === 'id' ? 'id-ID' : 'en-US';
    return date.toLocaleDateString(locale, { month: 'long' });
  };

  const getSplitMonthOptionLabel = (monthId: string): string => {
    const monthName = getMonthNameOnly(monthId);
    const badge = getMonthBadge ? getMonthBadge(monthId) : undefined;
    const isFullyArchived = badge?.isFullyArchived;
    const archivedCount = badge?.archivedCount || 0;
    const showLiveCountBadge = badge?.showLiveCountBadge ?? (badge?.liveCount !== undefined);
    const countForMonth = badge?.liveCount ?? 0;

    let extra = '';
    if (isFullyArchived && archivedCount > 0) {
      extra = ` · ${archivedCount} ${langMode === 'id' ? 'diarsipkan' : 'archived'}`;
    } else if (!isFullyArchived && showLiveCountBadge && countForMonth > 0) {
      extra = ` (${countForMonth})`;
    }
    return `${monthName}${extra}`;
  };

  // =========================================================================
  // VARIANT: TABS (Kanban production month timeline strip with 3-month rolling window)
  // =========================================================================
  if (variant === 'tabs') {
    const isJumpedMonthActive = value !== 'All' && !rollingThreeMonths.includes(value);

    return (
      <div className={`space-y-2.5 ${className}`}>
        {/* Reset to All Months link (Kept exactly where it is today) */}
        {value !== 'All' && (
          <div className="flex items-center space-x-2.5">
            <button
              type="button"
              onClick={() => onChange('All')}
              className="text-[10px] font-bold text-indigo-600 hover:text-indigo-850 hover:underline cursor-pointer px-1"
            >
              {langMode === 'id' ? 'Riset ke Semua Bulan' : 'Reset to All Months'}
            </button>
          </div>
        )}

        {/* Month Buttons Strip: All Months + Rolling 3-Month Window + Jump to Month */}
        <div className="flex flex-wrap gap-2 items-center">
          {/* All Months button (always first, unaffected) */}
          <button
            type="button"
            onClick={() => onChange('All')}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer flex items-center space-x-2 border min-h-[38px] ${
              value === 'All'
                ? 'bg-slate-900 border-slate-900 text-white shadow-xs font-bold'
                : 'bg-slate-50 border-slate-200 text-slate-655 hover:bg-slate-100/80 hover:text-slate-900'
            }`}
          >
            <span>{langMode === 'id' ? 'Semua Bulan' : 'All Months'}</span>
            {typeof totalOrdersCount === 'number' && (
              <span
                className={`px-2 py-0.5 rounded-md text-[10px] font-mono font-bold ${
                  value === 'All' ? 'bg-slate-800 text-white' : 'bg-slate-200 text-slate-605'
                }`}
              >
                {totalOrdersCount}
              </span>
            )}
          </button>

          {/* Rolling 3-Month Window (Previous, Current, Next) */}
          {rollingThreeMonths.map((mId) => {
            const isSelected = value === mId;
            const badge = getMonthBadge ? getMonthBadge(mId) : undefined;
            const displayName = getMonthDisplayName(mId);
            const fullTooltip = formatMonthLabel(mId, 'full', langMode);
            const offset = getMonthOffset(mId);
            const isCurrentMonth = badge?.isCurrentMonth ?? (offset === 0 && /^\d{4}-\d{2}$/.test(mId));
            const isFullyArchived = badge?.isFullyArchived;
            const archivedCount = badge?.archivedCount || 0;
            const showLiveCountBadge = badge?.showLiveCountBadge ?? (badge?.liveCount !== undefined);
            const countForMonth = badge?.liveCount ?? 0;

            return (
              <div
                key={mId}
                className={`flex items-center rounded-xl border transition-all min-h-[38px] p-0.5 space-x-1 ${
                  isSelected
                    ? 'bg-slate-900 border-slate-900 text-white shadow-xs font-bold'
                    : isCurrentMonth
                    ? 'bg-indigo-50/70 border-indigo-200/80 text-indigo-900 hover:bg-indigo-100/70'
                    : 'bg-slate-50 border-slate-200 text-slate-655 hover:bg-slate-100/60'
                }`}
                title={`${fullTooltip}${isCurrentMonth ? ' (Current Month)' : ''}${
                  isFullyArchived ? ` · ${archivedCount} archived` : ''
                }`}
              >
                <button
                  type="button"
                  onClick={() => onChange(mId)}
                  className="px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer flex items-center space-x-2 text-left"
                >
                  <span className="whitespace-nowrap font-medium flex items-center space-x-1">
                    <span>{displayName}</span>
                    {isFullyArchived && (
                      <span
                        className={`text-[10.5px] font-normal ${
                          isSelected ? 'text-slate-300' : 'text-slate-500'
                        }`}
                      >
                        · {archivedCount} {langMode === 'id' ? 'arsip' : 'archived'}
                      </span>
                    )}
                    {isCurrentMonth && !isSelected && (
                      <span
                        className="h-1.5 w-1.5 rounded-full bg-indigo-500 inline-block"
                        title="Current Month"
                      />
                    )}
                  </span>
                  {showLiveCountBadge && countForMonth > 0 && (
                    <span
                      className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono font-bold ${
                        isSelected
                          ? 'bg-slate-800 text-white'
                          : isCurrentMonth
                          ? 'bg-indigo-100 text-indigo-800'
                          : 'bg-slate-200/80 text-slate-700'
                      }`}
                    >
                      {countForMonth}
                    </span>
                  )}
                </button>
              </div>
            );
          })}

          {/* Jump to Month Control (Custom-styled dark rounded-pill visual language) */}
          <div className="relative" ref={jumpRef}>
            <button
              type="button"
              onClick={() => setIsJumpOpen(!isJumpOpen)}
              className={`flex items-center rounded-xl border transition-all min-h-[38px] px-3.5 py-1.5 text-xs font-bold cursor-pointer space-x-2 ${
                isJumpedMonthActive
                  ? 'bg-slate-900 border-slate-900 text-white shadow-xs'
                  : isJumpOpen
                  ? 'bg-slate-200/90 border-slate-300 text-slate-900 font-semibold'
                  : 'bg-slate-50 border-slate-200 text-slate-655 hover:bg-slate-100/80 hover:text-slate-900 font-semibold'
              }`}
              title={
                isJumpedMonthActive
                  ? `${formatMonthLabel(value, 'full', langMode)} · Active Month`
                  : langMode === 'id' ? 'Lompat ke Bulan Lain' : 'Jump to Month'
              }
            >
              <Calendar size={13} className={isJumpedMonthActive ? 'text-indigo-400 stroke-[2.2]' : 'text-slate-500 stroke-[2.2]'} />
              <span className="flex items-center space-x-1.5">
                <span>
                  {isJumpedMonthActive
                    ? getMonthDisplayName(value)
                    : langMode === 'id' ? 'Lompat ke Bulan' : 'Jump to month'}
                </span>
                {isJumpedMonthActive && (
                  <>
                    {(() => {
                      const badge = getMonthBadge ? getMonthBadge(value) : undefined;
                      const isFullyArchived = badge?.isFullyArchived;
                      const archivedCount = badge?.archivedCount || 0;
                      const showLiveCountBadge = badge?.showLiveCountBadge ?? (badge?.liveCount !== undefined);
                      const countForMonth = badge?.liveCount ?? 0;
                      return (
                        <>
                          {isFullyArchived && (
                            <span className="text-[10px] font-normal text-slate-300">
                              · {archivedCount} {langMode === 'id' ? 'arsip' : 'archived'}
                            </span>
                          )}
                          {showLiveCountBadge && countForMonth > 0 && (
                            <span className="px-1.5 py-0.2 rounded-md text-[9.5px] font-mono font-bold bg-slate-800 text-white">
                              {countForMonth}
                            </span>
                          )}
                        </>
                      );
                    })()}
                  </>
                )}
              </span>
              <ChevronDown
                size={12}
                className={`transition-transform duration-200 ${
                  isJumpedMonthActive ? 'text-slate-300' : 'text-slate-450'
                } ${isJumpOpen ? 'rotate-180' : ''}`}
              />
            </button>

            {/* Jump Dropdown Panel */}
            {isJumpOpen && (
              <div
                className="absolute left-0 sm:left-auto sm:right-0 mt-2 w-72 sm:w-80 bg-white rounded-2xl border border-slate-200 shadow-xl py-2.5 z-50 animate-fade-in text-slate-700"
                onClick={(e) => e.stopPropagation()}
              >
                {/* Header */}
                <div className="px-3.5 pb-2 border-b border-slate-100 flex items-center justify-between">
                  <div className="flex items-center space-x-1.5">
                    <Calendar size={13} className="text-indigo-600 stroke-[2.5]" />
                    <span className="text-[10px] font-black uppercase text-slate-700 tracking-wider">
                      {langMode === 'id' ? 'Lompat ke Bulan' : 'Jump to Month'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsJumpOpen(false)}
                    className="text-slate-400 hover:text-slate-600 p-1 rounded-lg hover:bg-slate-100 transition-colors"
                  >
                    <X size={13} />
                  </button>
                </div>

                {/* Section 1: Split Year Selector */}
                <div className="px-3.5 py-2.5 border-b border-slate-100">
                  <span className="text-[9px] font-black uppercase text-slate-400 tracking-wider block mb-1.5">
                    {langMode === 'id' ? 'Pilih Tahun' : 'Select Year'}
                  </span>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {splitYears.map((yr) => {
                      const isYrActive = splitSelectedYear === yr;
                      return (
                        <button
                          key={yr}
                          type="button"
                          onClick={() => {
                            setSplitSelectedYear(yr);
                            const inNewYear = validMonths.filter((m) => m.startsWith(yr));
                            if (inNewYear.length > 0) {
                              onChange(inNewYear[0]);
                            } else {
                              onChange('All');
                            }
                          }}
                          className={`px-3 py-1.5 rounded-xl text-xs font-black transition-all cursor-pointer ${
                            isYrActive
                              ? 'bg-slate-900 text-white shadow-xs'
                              : 'bg-slate-100 text-slate-700 hover:bg-slate-200 hover:text-slate-900'
                          }`}
                        >
                          {yr}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Section 2: Month Options scoped to splitSelectedYear */}
                <div className="px-2 pt-2">
                  <span className="text-[9px] font-black uppercase text-slate-400 tracking-wider block px-1.5 mb-1.5">
                    {langMode === 'id' ? `Bulan pada Tahun ${splitSelectedYear}` : `Months in ${splitSelectedYear}`}
                  </span>

                  <div className="flex flex-col space-y-1 max-h-56 overflow-y-auto pr-0.5 custom-scrollbar">
                    {/* All Production Months option */}
                    <button
                      type="button"
                      onClick={() => {
                        onChange('All');
                        setIsJumpOpen(false);
                      }}
                      className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-left text-xs font-bold transition-all cursor-pointer ${
                        value === 'All'
                          ? 'bg-slate-900 text-white shadow-xs'
                          : 'bg-slate-50 text-slate-700 hover:bg-slate-100 hover:text-slate-900 border border-slate-200/60'
                      }`}
                    >
                      <span>{langMode === 'id' ? 'Semua Bulan Produksi' : 'All Production Months'}</span>
                      {value === 'All' && <Check size={13} className="stroke-[2.5]" />}
                    </button>

                    {monthsForSplitYear.map((mId) => {
                      const isSelected = value === mId;
                      const badge = getMonthBadge ? getMonthBadge(mId) : undefined;
                      const isFullyArchived = badge?.isFullyArchived;
                      const archivedCount = badge?.archivedCount || 0;
                      const showLiveCountBadge = badge?.showLiveCountBadge ?? (badge?.liveCount !== undefined);
                      const countForMonth = badge?.liveCount ?? 0;
                      const monthName = getMonthNameOnly(mId);

                      return (
                        <button
                          key={mId}
                          type="button"
                          onClick={() => {
                            onChange(mId);
                            setIsJumpOpen(false);
                          }}
                          className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-left text-xs font-bold transition-all cursor-pointer ${
                            isSelected
                              ? 'bg-slate-900 text-white shadow-xs'
                              : 'bg-slate-50 text-slate-700 hover:bg-slate-100 hover:text-slate-900 border border-slate-200/60'
                          }`}
                        >
                          <div className="flex items-center space-x-1.5 truncate mr-2">
                            <span className="truncate">{monthName}</span>
                            {isFullyArchived && (
                              <span
                                className={`text-[9.5px] font-normal shrink-0 ${
                                  isSelected ? 'text-slate-300' : 'text-slate-400'
                                }`}
                              >
                                · {archivedCount} {langMode === 'id' ? 'diarsipkan' : 'archived'}
                              </span>
                            )}
                          </div>
                          {isSelected ? (
                            <Check size={13} className="stroke-[2.5]" />
                          ) : showLiveCountBadge && countForMonth > 0 ? (
                            <span
                              className={`px-1.5 py-0.2 rounded-md text-[9px] font-mono font-bold shrink-0 ${
                                isSelected ? 'bg-slate-800 text-white' : 'bg-slate-200 text-slate-700'
                              }`}
                            >
                              {countForMonth}
                            </span>
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (variant === 'split') {
    const isDarkSplit = theme === 'dark-slate' || theme === 'navy';
    const selectBase = `w-full text-xs font-bold rounded-xl border transition-all cursor-pointer outline-none py-2 pl-3 pr-8 appearance-none ${
      isDarkSplit
        ? 'bg-slate-900 border-slate-700 text-slate-100 hover:border-slate-600 focus:border-indigo-500'
        : 'bg-white border-slate-200 text-slate-800 hover:border-slate-300 focus:border-indigo-500 shadow-3xs'
    }`;

    const monthValue = value === 'All'
      ? 'All'
      : (monthsForSplitYear.includes(value) ? value : (monthsForSplitYear[0] || 'All'));

    return (
      <div className={`flex flex-col space-y-1.5 w-full ${className}`}>
        {/* Year Dropdown */}
        <div className="relative w-full">
          <select
            value={splitSelectedYear}
            onChange={handleSplitYearChange}
            disabled={isReadOnly}
            aria-label={langMode === 'id' ? 'Pilih Tahun' : 'Select Year'}
            className={selectBase}
          >
            {splitYears.map((yr) => (
              <option key={yr} value={yr} className={isDarkSplit ? 'bg-slate-900 text-slate-100' : 'bg-white text-slate-800'}>
                {yr}
              </option>
            ))}
          </select>
          <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center pr-2.5">
            <ChevronDown size={13} className={isDarkSplit ? 'text-slate-400' : 'text-slate-500'} />
          </div>
        </div>

        {/* Month Dropdown */}
        <div className="relative w-full">
          <select
            value={monthValue}
            onChange={handleSplitMonthChange}
            disabled={isReadOnly}
            aria-label={langMode === 'id' ? 'Pilih Bulan' : 'Select Month'}
            className={selectBase}
          >
            <option value="All" className={isDarkSplit ? 'bg-slate-900 text-slate-100' : 'bg-white text-slate-800'}>
              {langMode === 'id' ? 'Semua Bulan Produksi' : 'All Production Months'}
            </option>
            {monthsForSplitYear.map((mId) => (
              <option key={mId} value={mId} className={isDarkSplit ? 'bg-slate-900 text-slate-100' : 'bg-white text-slate-800'}>
                {getSplitMonthOptionLabel(mId)}
              </option>
            ))}
          </select>
          <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center pr-2.5">
            <ChevronDown size={13} className={isDarkSplit ? 'text-slate-400' : 'text-slate-500'} />
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // VARIANT: DROPDOWN (Compact selector for Dashboards, Modals, Export panels)
  // =========================================================================
  const isDark = theme === 'dark-slate';

  const selectedDisplayLabel = useMemo(() => {
    if (value === 'All') {
      return langMode === 'id' ? 'Semua Bulan' : 'All Months';
    }
    return formatMonthLabel(value, 'long', langMode);
  }, [value, langMode]);

  const dropdownPopover =
    isDropdownOpen && popoverPos && typeof document !== 'undefined'
      ? createPortal(
          <div
            ref={popoverRef}
            onClick={(e) => e.stopPropagation()}
            style={{
              position: 'fixed',
              top: popoverPos.top,
              bottom: popoverPos.bottom,
              left: popoverPos.left,
              width: popoverPos.width,
              maxHeight: popoverPos.maxHeight
            }}
            className={`rounded-2xl border shadow-2xl p-2.5 z-[9999] flex flex-col overflow-hidden animate-fade-in ${
              isDark
                ? 'bg-slate-900 border-slate-700 text-slate-100'
                : 'bg-white border-slate-200/95 text-slate-800'
            }`}
          >
            {/* Top: "All Production Months" option */}
            <div className={`pb-2 border-b ${isDark ? 'border-slate-800' : 'border-slate-100'}`}>
              <button
                type="button"
                onClick={() => {
                  onChange('All');
                  setIsDropdownOpen(false);
                }}
                className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-xl text-[11px] font-bold transition-all cursor-pointer ${
                  value === 'All'
                    ? isDark
                      ? 'bg-indigo-600 text-white shadow-xs'
                      : 'bg-slate-900 text-white shadow-xs'
                    : isDark
                    ? 'bg-slate-800/80 text-slate-300 hover:bg-slate-800 hover:text-white'
                    : 'bg-slate-50 text-slate-700 hover:bg-slate-100 hover:text-slate-900 border border-slate-200/70'
                }`}
              >
                <span>{langMode === 'id' ? 'Semua Bulan Produksi' : 'All Production Months'}</span>
                {value === 'All' && <Check size={13} className="stroke-[2.5] shrink-0" />}
              </button>
            </div>

            {/* Year selector segmented bar */}
            {availableYears.length > 1 && (
              <div className="pt-2 pb-1.5">
                <div className="flex items-center justify-between text-[9px] font-black uppercase tracking-wider text-slate-400 mb-1 px-0.5">
                  <span>{langMode === 'id' ? 'Pilih Tahun' : 'Select Year'}</span>
                  <span className="text-[8.5px] font-mono">{availableYears.length} Yrs</span>
                </div>
                <div
                  className={`flex items-center flex-wrap gap-1 p-1 rounded-xl ${
                    isDark ? 'bg-slate-800/80' : 'bg-slate-100'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setSelectedYearFilter('All')}
                    className={`flex-1 min-w-[44px] py-1 px-2 rounded-lg text-[10.5px] font-bold transition-all cursor-pointer text-center ${
                      selectedYearFilter === 'All'
                        ? isDark
                          ? 'bg-slate-700 text-white shadow-2xs'
                          : 'bg-white text-slate-900 shadow-2xs font-extrabold'
                        : isDark
                        ? 'text-slate-400 hover:text-slate-200'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {langMode === 'id' ? 'Semua' : 'All'}
                  </button>
                  {availableYears.map((yr) => (
                    <button
                      type="button"
                      key={yr}
                      onClick={() => setSelectedYearFilter(yr)}
                      className={`flex-1 min-w-[52px] py-1 px-2 rounded-lg text-[10.5px] font-bold transition-all cursor-pointer text-center ${
                        selectedYearFilter === yr
                          ? isDark
                            ? 'bg-indigo-600 text-white shadow-2xs font-extrabold'
                            : 'bg-slate-900 text-white shadow-2xs font-extrabold'
                          : isDark
                          ? 'text-slate-400 hover:text-slate-200'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {yr}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Months 2-column grid scoped to selected year */}
            <div className="pt-1.5 flex-1 min-h-0 flex flex-col">
              <div className="flex items-center justify-between text-[9px] font-black uppercase tracking-wider text-slate-400 mb-1.5 px-0.5 shrink-0">
                <span>
                  {selectedYearFilter === 'All'
                    ? langMode === 'id' ? 'Semua Bulan' : 'All Months'
                    : `${langMode === 'id' ? 'Bulan' : 'Months'} · ${selectedYearFilter}`}
                </span>
                <span className="text-[8.5px] font-mono">
                  {monthsForSelectedYear.length} {langMode === 'id' ? 'bln' : 'mo'}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-1.5 overflow-y-auto pr-0.5 custom-scrollbar">
                {monthsForSelectedYear.map((mId) => {
                  const isSelected = value === mId;
                  const badge = getMonthBadge ? getMonthBadge(mId) : undefined;
                  const displayName = formatMonthLabel(mId, 'MMM YYYY', langMode);
                  const isFullyArchived = badge?.isFullyArchived;
                  const showLiveCountBadge = badge?.showLiveCountBadge ?? (badge?.liveCount !== undefined);
                  const countForMonth = badge?.liveCount ?? 0;
                  const isCurrentMonth = badge?.isCurrentMonth ?? (getMonthOffset(mId) === 0 && /^\d{4}-\d{2}$/.test(mId));

                  return (
                    <button
                      type="button"
                      key={mId}
                      onClick={() => {
                        onChange(mId);
                        setIsDropdownOpen(false);
                      }}
                      title={formatMonthLabel(mId, 'full', langMode)}
                      className={`flex items-center justify-between px-2.5 py-1.5 rounded-xl text-left text-[11px] font-bold transition-all cursor-pointer min-w-0 ${
                        isSelected
                          ? isDark
                            ? 'bg-indigo-600 text-white shadow-xs'
                            : 'bg-slate-900 text-white shadow-xs'
                          : isCurrentMonth
                          ? isDark
                            ? 'bg-indigo-950/60 text-indigo-200 border border-indigo-700/60 hover:bg-indigo-900/60'
                            : 'bg-indigo-50/70 text-indigo-900 border border-indigo-200/80 hover:bg-indigo-100/70'
                          : isDark
                          ? 'bg-slate-800/60 text-slate-200 hover:bg-slate-800 hover:text-white border border-slate-700/60'
                          : 'bg-slate-50 text-slate-700 hover:bg-slate-100 hover:text-slate-900 border border-slate-200/70'
                      }`}
                    >
                      <span className="truncate flex items-center gap-1.5 min-w-0">
                        {isCurrentMonth && !isSelected && (
                          <span className="h-1.5 w-1.5 rounded-full bg-indigo-500 shrink-0" />
                        )}
                        <span className="truncate">{displayName}</span>
                      </span>
                      {isSelected ? (
                        <Check size={12} className="shrink-0 stroke-[2.5] ml-1" />
                      ) : showLiveCountBadge && countForMonth > 0 ? (
                        <span
                          className={`px-1.5 py-0.2 rounded-md text-[9px] font-mono font-bold shrink-0 ml-1 ${
                            isDark ? 'bg-slate-700 text-slate-300' : 'bg-slate-200/80 text-slate-700'
                          }`}
                        >
                          {countForMonth}
                        </span>
                      ) : isFullyArchived ? (
                        <span
                          className={`text-[8.5px] font-medium shrink-0 ml-1 ${
                            isDark ? 'text-slate-400' : 'text-slate-400'
                          }`}
                        >
                          arc
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <div className={`relative inline-block text-left ${className}`} ref={dropdownRef}>
      {/* Trigger Button */}
      <button
        ref={triggerBtnRef}
        type="button"
        onClick={() => setIsDropdownOpen(!isDropdownOpen)}
        className={`flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl border text-xs font-bold transition-all cursor-pointer select-none outline-none ${
          isDark
            ? 'bg-slate-950 border-slate-800 text-slate-100 hover:border-slate-700 focus:border-indigo-500'
            : 'bg-white border-slate-200 text-slate-800 hover:border-slate-300 hover:bg-slate-50 focus:border-indigo-500 shadow-3xs'
        } ${triggerClassName}`}
      >
        <div className="flex items-center gap-1.5 truncate">
          <Calendar size={13} className={isDark ? 'text-indigo-400 shrink-0' : 'text-indigo-600 shrink-0'} />
          <span className="truncate">{selectedDisplayLabel}</span>
        </div>
        <ChevronDown
          size={13}
          className={`shrink-0 transition-transform duration-200 ${
            isDark ? 'text-slate-400' : 'text-slate-500'
          } ${isDropdownOpen ? 'rotate-180' : ''}`}
        />
      </button>

      {dropdownPopover}
    </div>
  );
};
