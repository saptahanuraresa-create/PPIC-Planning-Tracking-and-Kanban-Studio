import React from 'react';
import { Building2 } from 'lucide-react';
import { ProductionOrder } from '../types';

export const ALL_BUYERS_VALUE = 'All';
export const NO_BUYER_VALUE = '__none__';

/**
 * Extracts a sorted list of unique buyer names from orders (case-insensitive deduped).
 * Preserves the first non-empty casing encountered.
 */
export function getUniqueBuyers(orders: ProductionOrder[]): string[] {
  const seen = new Map<string, string>();
  for (const o of orders) {
    const raw = (o.customer || '').trim();
    if (!raw) continue;
    const key = raw.toLowerCase();
    if (!seen.has(key)) {
      seen.set(key, raw);
    }
  }
  return Array.from(seen.values()).sort((a, b) => a.localeCompare(b));
}

export function hasOrdersWithoutBuyer(orders: ProductionOrder[]): boolean {
  return orders.some(o => !(o.customer || '').trim());
}

/**
 * Checks whether an order matches the selected buyer filter value.
 */
export function matchesBuyerFilter(order: ProductionOrder, selectedBuyer: string): boolean {
  if (!selectedBuyer || selectedBuyer === ALL_BUYERS_VALUE) return true;
  const cust = (order.customer || '').trim();
  if (selectedBuyer === NO_BUYER_VALUE) return cust === '';
  return cust.toLowerCase() === selectedBuyer.trim().toLowerCase();
}

interface BuyerFilterSelectProps {
  value: string;
  onChange: (buyer: string) => void;
  buyers: string[];
  includeNoBuyer?: boolean;
  variant?: 'toolbar' | 'compact' | 'inline';
  className?: string;
  id?: string;
}

/**
 * Reusable buyer (order.customer) dropdown filter matching workspace filter bar styles.
 */
export default function BuyerFilterSelect({
  value,
  onChange,
  buyers,
  includeNoBuyer = false,
  variant = 'toolbar',
  className = '',
  id,
}: BuyerFilterSelectProps) {
  const isActive = value && value !== ALL_BUYERS_VALUE;

  if (variant === 'compact') {
    return (
      <div className={`space-y-1 ${className}`}>
        <div className="px-1 flex items-center justify-between">
          <span className="text-[8.5px] font-black uppercase text-slate-400 tracking-wider flex items-center gap-1">
            <Building2 size={10} className={isActive ? 'text-indigo-600' : 'text-slate-400'} />
            Buyer Filter
          </span>
          {isActive && (
            <button
              type="button"
              onClick={() => onChange(ALL_BUYERS_VALUE)}
              className="text-[8px] font-bold text-indigo-600 hover:text-indigo-800 cursor-pointer uppercase"
            >
              Reset
            </button>
          )}
        </div>
        <select
          id={id}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className={`w-full py-1 px-2 text-[10px] rounded-lg font-bold border outline-none cursor-pointer transition-colors ${
            isActive
              ? 'bg-indigo-50 border-indigo-300 text-indigo-800'
              : 'bg-slate-50 border-slate-200 text-slate-700 hover:border-slate-300'
          }`}
        >
          <option value={ALL_BUYERS_VALUE}>All Buyers</option>
          {buyers.map((buyer) => (
            <option key={buyer} value={buyer}>
              {buyer}
            </option>
          ))}
          {includeNoBuyer && <option value={NO_BUYER_VALUE}>(No Buyer)</option>}
        </select>
      </div>
    );
  }

  if (variant === 'inline') {
    return (
      <div
        className={`flex items-center gap-1.5 rounded-xl border px-2.5 h-[32px] shrink-0 transition-colors ${
          isActive
            ? 'bg-indigo-50 border-indigo-300 text-indigo-800'
            : 'bg-white border-slate-200 text-slate-700'
        } ${className}`}
      >
        <Building2 size={12} className={isActive ? 'text-indigo-600 shrink-0' : 'text-slate-400 shrink-0'} />
        <select
          id={id}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="bg-transparent text-[11px] font-bold outline-none cursor-pointer max-w-[140px]"
          title="Filter by buyer"
        >
          <option value={ALL_BUYERS_VALUE}>All Buyers</option>
          {buyers.map((buyer) => (
            <option key={buyer} value={buyer}>
              {buyer}
            </option>
          ))}
          {includeNoBuyer && <option value={NO_BUYER_VALUE}>(No Buyer)</option>}
        </select>
      </div>
    );
  }

  return (
    <div
      className={`flex items-center gap-1.5 rounded-xl border px-2.5 h-[34px] shrink-0 transition-colors ${
        isActive
          ? 'bg-indigo-50 border-indigo-300 text-indigo-800'
          : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100/70'
      } ${className}`}
    >
      <Building2 size={12} className={isActive ? 'text-indigo-600 shrink-0' : 'text-slate-400 shrink-0'} />
      <span className="text-[9px] font-black uppercase tracking-wider text-slate-400 whitespace-nowrap">
        Buyer:
      </span>
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="bg-transparent text-[10.5px] font-extrabold outline-none cursor-pointer max-w-[150px]"
        title="Filter orders by buyer"
      >
        <option value={ALL_BUYERS_VALUE}>All</option>
        {buyers.map((buyer) => (
          <option key={buyer} value={buyer}>
            {buyer}
          </option>
        ))}
        {includeNoBuyer && <option value={NO_BUYER_VALUE}>(No Buyer)</option>}
      </select>
    </div>
  );
}
