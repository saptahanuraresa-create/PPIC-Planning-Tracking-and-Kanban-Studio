import React, { useMemo } from 'react';
import { ProductionOrder, ModelLeadTimesMap, ModelCatalogueItem, OvertimeConfigsMap } from '../types';
import { 
  TrainFront, 
  ArrowRight, 
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Sparkles
} from 'lucide-react';
import { 
  formatLocalDate, 
  getBusinessDaysAfter, 
  countWorkingDaysDifference 
} from '../utils/dateHelper';
import { LanguageMode } from '../utils/codex';
import { computeFGETAItems, FGETAItem } from './FGETABoard';

interface FGETARunningTickerProps {
  orders: ProductionOrder[];
  onNavigateToFGETA: () => void;
  langMode?: LanguageMode;
  offDays?: string[];
  ovtDays?: string[];
  ovtConfigs?: OvertimeConfigsMap;
  modelLeadTimes?: ModelLeadTimesMap;
  modelCatalogue?: ModelCatalogueItem[];
  isAdmin?: boolean;
}

interface TickerItem {
  id: string;
  type: 'overdue' | 'today' | 'tomorrow' | 'upcoming';
  typeLabel: string;
  modelName: string;
  poNumber: string;
  line: string;
  quantity: number;
  badgeText: string;
  badgeVariant: 'rose' | 'emerald' | 'indigo' | 'amber' | 'slate';
  etaDate: string;
  isDelivered?: boolean;
  isDeliveredToday?: boolean;
  color?: string;
  isCuttingEstimate?: boolean;
}

function formatFGDate(dateStr?: string): string {
  if (!dateStr || dateStr === 'N/A' || dateStr === '-') return '-';
  const clean = dateStr.substring(0, 10);
  const parts = clean.split('-');
  if (parts.length === 3) {
    const year = parts[0];
    const month = parseInt(parts[1], 10);
    const day = parseInt(parts[2], 10);
    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    if (!isNaN(month) && !isNaN(day) && month >= 1 && month <= 12) {
      return `${day} ${monthNames[month - 1]} ${year}`;
    }
  }
  return dateStr;
}

function getRelativeETATerm(dateStr?: string, todayStr?: string, lang: LanguageMode = 'en'): string {
  if (!dateStr || dateStr === 'N/A' || dateStr === '-') return '-';
  const clean = dateStr.substring(0, 10);
  if (!todayStr) return formatFGDate(clean);

  if (clean === todayStr) {
    return lang === 'id' ? 'Hari Ini' : 'Today';
  }

  const tParts = todayStr.split('-').map(Number);
  const eParts = clean.split('-').map(Number);
  if (tParts.length !== 3 || eParts.length !== 3) return formatFGDate(clean);

  const tDate = new Date(tParts[0], tParts[1] - 1, tParts[2]);
  const eDate = new Date(eParts[0], eParts[1] - 1, eParts[2]);
  const diffDays = Math.round((eDate.getTime() - tDate.getTime()) / (1000 * 60 * 60 * 24));

  if (diffDays === 1) {
    return lang === 'id' ? 'Besok' : 'Tomorrow';
  }
  if (diffDays === 2) {
    return lang === 'id' ? '2 Hari Lagi' : 'In 2 Days';
  }
  if (diffDays > 2) {
    return lang === 'id' ? `${diffDays} Hari Lagi` : `In ${diffDays} Days`;
  }
  if (diffDays === -1) {
    return lang === 'id' ? 'Terlambat 1 Hari' : '1D Overdue';
  }
  if (diffDays < -1) {
    const overdueDays = Math.abs(diffDays);
    return lang === 'id' ? `Terlambat ${overdueDays} Hari` : `${overdueDays}D Overdue`;
  }

  return formatFGDate(clean);
}

export default function FGETARunningTicker({
  orders,
  onNavigateToFGETA,
  langMode = 'en',
  offDays = [],
  ovtDays = [],
  ovtConfigs = {},
  modelLeadTimes = {},
  modelCatalogue = [],
  isAdmin = false,
}: FGETARunningTickerProps) {
  const today = useMemo(() => new Date(), []);
  const todayStr = useMemo(() => formatLocalDate(today), [today]);

  const tomorrowDate = useMemo(() => {
    const d = new Date(today);
    d.setDate(d.getDate() + 1);
    return d;
  }, [today]);
  const tomorrowStr = useMemo(() => formatLocalDate(tomorrowDate), [tomorrowDate]);

  // Next business day in case tomorrow is weekend/holiday
  const nextBizDayStr = useMemo(() => {
    return getBusinessDaysAfter(todayStr, 1, offDays, ovtDays, 'sewing', ovtConfigs);
  }, [todayStr, offDays, ovtDays, ovtConfigs]);

  // Calculate ETA items: strictly ONLY sewing stage orders appear in running text ticker
  const etaItems = useMemo<FGETAItem[]>(() => {
    const raw = computeFGETAItems(
      orders,
      offDays,
      ovtDays,
      ovtConfigs,
      modelLeadTimes,
      modelCatalogue,
      todayStr
    );
    // Running text ticker: strictly ONLY sewing stage orders appear
    return raw.filter(item => !item.isCuttingEstimate);
  }, [orders, offDays, ovtDays, ovtConfigs, modelLeadTimes, modelCatalogue, todayStr]);

  // Build structured ticker items (Overdue, Today, Tomorrow, and upcoming if empty)
  const tickerItems = useMemo<TickerItem[]>(() => {
    const list: TickerItem[] = [];

    // Helper: prioritize sewing stage over cutting estimate
    const stageComparator = (a: FGETAItem, b: FGETAItem) => {
      const rankA = !a.isCuttingEstimate ? 0 : 1;
      const rankB = !b.isCuttingEstimate ? 0 : 1;
      if (rankA !== rankB) return rankA - rankB;
      return a.fgEtaDate.localeCompare(b.fgEtaDate);
    };

    // 1. Overdue models: active in sewing or cutting with projected FG ETA before today (sewing first)
    const overdue = etaItems
      .filter(item => !item.isArrivedFG && item.fgEtaDate < todayStr)
      .sort(stageComparator);

    overdue.forEach(item => {
      // Normal calendar days difference for countdown
      const [y1, m1, d1] = item.fgEtaDate.split('-').map(Number);
      const [y2, m2, d2] = todayStr.split('-').map(Number);
      const normalDiff = Math.round((Date.UTC(y1, m1 - 1, d1) - Date.UTC(y2, m2 - 1, d2)) / (1000 * 60 * 60 * 24));
      const overdueNormalDays = Math.max(1, Math.abs(normalDiff));
      const modelName = item.order.styleCode || item.order.orderNumber;
      
      list.push({
        id: `overdue-${item.order.id || item.order.orderNumber}`,
        type: 'overdue',
        typeLabel: langMode === 'id' ? 'TERLAMBAT' : 'OVERDUE',
        modelName,
        poNumber: item.order.orderNumber,
        line: item.order.line || 'Line 2',
        quantity: item.order.quantity || 0,
        badgeText: `${overdueNormalDays}D Overdue`,
        badgeVariant: 'rose',
        etaDate: item.fgEtaDate,
        isDelivered: false,
        color: item.order.color || undefined,
        isCuttingEstimate: item.isCuttingEstimate
      });
    });

    // 2. Today's models: active in sewing or cutting with FG ETA today, plus orders delivered today (sew stage first)
    const todayList = etaItems
      .filter(item => item.isDeliveredToday || (!item.isArrivedFG && item.fgEtaDate === todayStr))
      .sort((a, b) => {
        // Delivered today items first
        if (a.isDeliveredToday && !b.isDeliveredToday) return -1;
        if (!a.isDeliveredToday && b.isDeliveredToday) return 1;
        // All sew stage first, cutting second
        const rankA = !a.isCuttingEstimate ? 0 : 1;
        const rankB = !b.isCuttingEstimate ? 0 : 1;
        if (rankA !== rankB) return rankA - rankB;
        return (b.order.quantity || 0) - (a.order.quantity || 0);
      });

    todayList.forEach(item => {
      const modelName = item.order.styleCode || item.order.orderNumber;
      const isDelivered = Boolean(item.isDeliveredToday);
      const isDelayed = item.delayDays > 0;

      list.push({
        id: `today-${item.order.id || item.order.orderNumber}`,
        type: 'today',
        typeLabel: isDelivered 
          ? (langMode === 'id' ? 'TERKIRIM' : 'DELIVERED') 
          : (langMode === 'id' ? 'HARI INI' : 'TODAY'),
        modelName,
        poNumber: item.order.orderNumber,
        line: item.order.line || 'Line 2',
        quantity: item.order.quantity || 0,
        badgeText: isDelivered 
          ? (langMode === 'id' ? 'TERKIRIM HARI INI' : 'DELIVERED TODAY') 
          : isDelayed 
            ? `DELAYED +${item.delayDays}D` 
            : (langMode === 'id' ? 'Hari Ini' : 'Today'),
        badgeVariant: isDelivered ? 'emerald' : isDelayed ? 'amber' : 'emerald',
        etaDate: item.fgEtaDate,
        isDelivered: isDelivered,
        isDeliveredToday: isDelivered,
        color: item.order.color || undefined,
        isCuttingEstimate: item.isCuttingEstimate
      });
    });

    // 3. Tomorrow's models (sew stage first)
    let tomorrowList = etaItems.filter(item => !item.isArrivedFG && item.fgEtaDate === tomorrowStr);
    if (tomorrowList.length === 0 && nextBizDayStr !== tomorrowStr) {
      tomorrowList = etaItems.filter(item => !item.isArrivedFG && item.fgEtaDate === nextBizDayStr);
    }
    tomorrowList.sort(stageComparator);

    tomorrowList.forEach(item => {
      const modelName = item.order.styleCode || item.order.orderNumber;
      const isDelayed = item.delayDays > 0;

      list.push({
        id: `tomorrow-${item.order.id || item.order.orderNumber}`,
        type: 'tomorrow',
        typeLabel: langMode === 'id' ? 'BESOK' : 'TOMORROW',
        modelName,
        poNumber: item.order.orderNumber,
        line: item.order.line || 'Line 2',
        quantity: item.order.quantity || 0,
        badgeText: isDelayed 
          ? `DELAYED +${item.delayDays}D` 
          : (langMode === 'id' ? 'Besok' : 'Tomorrow'),
        badgeVariant: isDelayed ? 'amber' : 'indigo',
        etaDate: item.fgEtaDate,
        isDelivered: false,
        color: item.order.color || undefined,
        isCuttingEstimate: item.isCuttingEstimate
      });
    });

    // 4. If fewer than 3 items, also include upcoming active pipeline (sew stage first)
    if (list.length < 3) {
      const upcoming = etaItems
        .filter(item => !item.isArrivedFG && item.fgEtaDate > tomorrowStr && item.fgEtaDate !== nextBizDayStr)
        .sort(stageComparator)
        .slice(0, 3);

      upcoming.forEach(item => {
        const modelName = item.order.styleCode || item.order.orderNumber;
        list.push({
          id: `upcoming-${item.order.id || item.order.orderNumber}`,
          type: 'upcoming',
          typeLabel: langMode === 'id' ? 'SELANJUTNYA' : 'UPCOMING',
          modelName,
          poNumber: item.order.orderNumber,
          line: item.order.line || 'Line 2',
          quantity: item.order.quantity || 0,
          badgeText: item.fgEtaDate.slice(5),
          badgeVariant: 'slate',
          etaDate: item.fgEtaDate,
          isDelivered: false,
          color: item.order.color || undefined,
          isCuttingEstimate: item.isCuttingEstimate
        });
      });
    }

    return list;
  }, [etaItems, todayStr, tomorrowStr, nextBizDayStr, langMode]);

  // Duplicate list to achieve continuous seamless marquee loop
  const marqueeItems = useMemo(() => {
    if (tickerItems.length === 0) return [];
    if (tickerItems.length === 1) return [...tickerItems, ...tickerItems, ...tickerItems, ...tickerItems];
    if (tickerItems.length === 2) return [...tickerItems, ...tickerItems, ...tickerItems];
    return [...tickerItems, ...tickerItems];
  }, [tickerItems]);

  // Calm, steady scroll speed (~6s per unique item, min 45s) so ticker doesn't race across the screen
  const marqueeDuration = useMemo(() => {
    if (marqueeItems.length === 0) return '45s';
    const seconds = Math.max(45, marqueeItems.length * 6);
    return `${Math.round(seconds)}s`;
  }, [marqueeItems.length]);

  const overdueCount = etaItems.filter(i => !i.isArrivedFG && i.fgEtaDate < todayStr).length;

  return (
    <div 
      onClick={onNavigateToFGETA}
      className="w-full bg-white/95 backdrop-blur-xs rounded-2xl border border-slate-200/90 shadow-3xs hover:border-indigo-300 hover:shadow-xs transition-all overflow-hidden cursor-pointer group select-none"
      title={langMode === 'id' ? 'Klik untuk membuka papan jadwal FG ETA lengkap' : 'Click to open full FG ETA Board'}
    >
      <div className="flex items-center h-10 sm:h-11 px-3 sm:px-4">
        
        {/* Left Fixed Badge / Anchor */}
        <div className="flex items-center space-x-2 shrink-0 pr-3 border-r border-slate-200/80 z-10 bg-white">
          <div className="h-6 w-6 rounded-lg bg-indigo-600 text-white flex items-center justify-center shrink-0 shadow-3xs">
            <TrainFront size={13} className="stroke-[2.5]" />
          </div>
          <div className="flex items-center space-x-1.5">
            <span className="text-[11px] font-black uppercase tracking-tight text-slate-900 whitespace-nowrap">
              FG ETA
            </span>
            {overdueCount > 0 ? (
              <span className="flex items-center space-x-1 px-1.5 py-0.5 rounded-full text-[9px] font-black bg-rose-100 text-rose-700 border border-rose-200 animate-pulse whitespace-nowrap">
                <AlertTriangle size={10} className="text-rose-600 shrink-0" />
                <span>{overdueCount} {langMode === 'id' ? 'Terlambat' : 'Overdue'}</span>
              </span>
            ) : (
              <span className="hidden sm:inline-flex items-center space-x-1 px-1.5 py-0.5 rounded-full text-[9px] font-extrabold bg-emerald-50 text-emerald-700 border border-emerald-200 whitespace-nowrap">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                <span>Live</span>
              </span>
            )}
          </div>
        </div>

        {/* Center Running Text (Marquee Ticker) */}
        <div className="relative flex-1 overflow-hidden h-full flex items-center mx-2 min-w-0">
          
          {/* Subtle Left & Right edge fade gradients */}
          <div className="pointer-events-none absolute left-0 top-0 bottom-0 w-6 bg-gradient-to-r from-white to-transparent z-10" />
          <div className="pointer-events-none absolute right-0 top-0 bottom-0 w-6 bg-gradient-to-l from-white to-transparent z-10" />

          {marqueeItems.length > 0 ? (
            <div 
              className="animate-marquee items-center space-x-6 whitespace-nowrap py-1"
              style={{ animationDuration: marqueeDuration }}
            >
              {marqueeItems.map((item, idx) => (
                <div 
                  key={`${item.id}-${idx}`}
                  className="inline-flex items-center space-x-2 text-xs transition-transform group-hover:scale-[1.01]"
                >
                  {/* 1. Model */}
                  <span className="font-black text-xs tracking-tight text-slate-900">
                    {item.modelName}
                  </span>

                  {/* 2. Line & 3. Qty */}
                  <span className="text-[10px] sm:text-[10.5px] font-medium text-slate-500">
                    ({item.line} • {item.quantity.toLocaleString()} pcs)
                  </span>

                  {/* 4. Status / Timing / Delivered Stamp */}
                  {item.isDelivered ? (
                    <span 
                      title={item.isDeliveredToday ? 'Delivered Today' : `Delivered on ${formatFGDate(item.etaDate)}`}
                      className="inline-flex items-center space-x-1 px-1.5 py-0.5 rounded border-2 border-emerald-600 bg-emerald-50 text-emerald-800 text-[8.5px] sm:text-[9px] font-black uppercase tracking-wider shadow-2xs rotate-[-2deg] select-none hover:rotate-0 transition-transform"
                      style={{
                        letterSpacing: '0.06em'
                      }}
                    >
                      <CheckCircle2 size={10} className="stroke-[3] text-emerald-600 shrink-0" />
                      <span>{item.isDeliveredToday ? (langMode === 'id' ? 'TERKIRIM HARI INI' : 'DELIVERED TODAY') : (langMode === 'id' ? 'DELIVERED' : 'DELIVERED')}</span>
                    </span>
                  ) : (
                    <span 
                      title={`Projected Arrival: ${formatFGDate(item.etaDate)}`}
                      className={`inline-flex items-center space-x-1 px-1.5 py-0.5 rounded text-[9px] sm:text-[9.5px] font-bold border shadow-3xs ${
                        item.type === 'overdue'
                          ? 'bg-rose-50 text-rose-700 border-rose-200'
                          : item.type === 'today'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-indigo-50 text-indigo-700 border-indigo-200'
                      }`}
                    >
                      <span className="font-mono font-black">
                        {getRelativeETATerm(item.etaDate, todayStr, langMode)}
                      </span>
                    </span>
                  )}

                  {/* Dot separator */}
                  <span className="text-slate-300 font-bold px-1">•</span>
                </div>
              ))}
            </div>
          ) : (
            <div className="flex items-center space-x-2 text-xs text-slate-500 px-3">
              <CheckCircle2 size={13} className="text-emerald-600 shrink-0" />
              <span className="font-semibold">
                {langMode === 'id' 
                  ? 'Semua proses Sewing berjalan sesuai jadwal • Tidak ada pesanan FG terlambat' 
                  : 'All Sewing lines on schedule • No overdue FG arrivals'}
              </span>
            </div>
          )}
        </div>

        {/* Right Action Button */}
        <div className="shrink-0 pl-3 border-l border-slate-200/80 z-10 bg-white hidden sm:flex items-center text-[10.5px] font-black text-indigo-600 group-hover:text-indigo-800 transition-colors whitespace-nowrap">
          <span>{langMode === 'id' ? 'Buka FG ETA' : 'Open FG ETA'}</span>
          <ArrowRight size={12} className="ml-1 group-hover:translate-x-0.5 transition-transform" />
        </div>

      </div>
    </div>
  );
}
