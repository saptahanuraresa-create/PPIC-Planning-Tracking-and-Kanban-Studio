import React, { useState, useEffect, useMemo } from 'react';
import { 
  X, 
  Palette, 
  Copy, 
  Check, 
  ExternalLink, 
  Sparkles, 
  Layers, 
  Info, 
  Tag, 
  Maximize2,
  Package,
  ArrowUpRight
} from 'lucide-react';
import { getPantoneColor, hexToRgb, rgbToLab, isOfficialTCXCode, cleanColorStr, extractBareCode } from '../utils/pantoneHelper';
import { toUpperCase, toSentenceCase } from '../utils/textHelper';
import { ModelCatalogueItem, ProductionOrder } from '../types';
import { useEscapeKey } from '../hooks/useEscapeKey';

interface ColorDetailModalProps {
  colorName?: string;
  pantone?: any;
  order?: {
    id?: string;
    orderNumber?: string;
    styleCode?: string;
    customer?: string;
    quantity?: number;
    line?: string;
  };
  owningModels?: Array<{ id?: string; name: string; targetQty?: number }>;
  catalogue?: ModelCatalogueItem[];
  orders?: ProductionOrder[];
  onOpenModel?: (modelName: string) => void;
  onClose: () => void;
}

export default function ColorDetailModal({
  colorName = '',
  pantone: propPantone,
  order,
  owningModels,
  catalogue,
  orders,
  onOpenModel,
  onClose,
}: ColorDetailModalProps) {
  const [copiedType, setCopiedType] = useState<string | null>(null);

  // Close on Escape key
  useEscapeKey(onClose, true);

  const pantone = useMemo(() => {
    if (propPantone && propPantone.hex) return propPantone;
    if (!colorName) return null;
    return getPantoneColor(colorName);
  }, [propPantone, colorName]);

  const rawCode = pantone?.code || '';
  const hasOfficialTCX = isOfficialTCXCode(rawCode);
  // Custom colors that do not have an official TCX code are left as blank:
  const code = hasOfficialTCX ? (rawCode.includes('TCX') ? rawCode : `${rawCode} TCX`) : '';
  const isCustom = Boolean(pantone?.isCustom) || !hasOfficialTCX;
  const hex = pantone?.hex || '#FDFBF7';
  const nameToDisplay = pantone?.name || colorName || 'Custom Shade';
  const category = pantone?.category || (isCustom ? 'Custom' : 'TCX Standard');

  // RGB and Lab
  const [r, g, b] = useMemo(() => hexToRgb(hex), [hex]);
  const [labL, labA, labB] = useMemo(() => rgbToLab(r, g, b), [r, g, b]);

  // Perceived brightness (0 - 255)
  const brightness = useMemo(() => Math.round((r * 299 + g * 587 + b * 114) / 1000), [r, g, b]);
  const isDarkColor = brightness < 135;
  const contrastTextColor = isDarkColor ? '#FFFFFF' : '#0F172A';

  // Resolve models that own this color (preferring explicitly passed owningModels, falling back to catalogue/orders scan)
  const resolvedOwningModels = useMemo(() => {
    if (Array.isArray(owningModels)) {
      return [...owningModels].sort((a, b) => a.name.localeCompare(b.name));
    }
    if (Array.isArray(propPantone?.owningModels)) {
      return [...propPantone.owningModels].sort((a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name));
    }
    if (!Array.isArray(catalogue) || catalogue.length === 0) {
      return [];
    }

    const targetBare = extractBareCode(code || '');
    const targetCleanName = cleanColorStr(nameToDisplay);
    const targetCleanRaw = cleanColorStr(colorName);

    const doesColorMatch = (rawColor: string): boolean => {
      const cleanRaw = cleanColorStr(rawColor);
      if (!cleanRaw) return false;
      if ((targetCleanName && cleanRaw === targetCleanName) || (targetCleanRaw && cleanRaw === targetCleanRaw)) {
        return true;
      }
      const resolved = getPantoneColor(rawColor);
      if (!resolved) return false;
      const resBare = extractBareCode(resolved.code || '');
      const resClean = cleanColorStr(resolved.name);
      if (targetBare && resBare && resBare === targetBare) return true;
      if (targetCleanName && resClean === targetCleanName) return true;
      return false;
    };

    const matched: Array<{ id?: string; name: string; targetQty?: number }> = [];
    catalogue.forEach(model => {
      const modelUpper = model.name.trim().toUpperCase();
      const colorsSet = new Set<string>();
      if (Array.isArray(model.colors)) {
        model.colors.forEach(c => c && c.trim() && colorsSet.add(c.trim()));
      }
      if (Array.isArray(orders)) {
        orders.forEach(o => {
          if (o.styleCode && o.styleCode.trim().toUpperCase() === modelUpper && o.color) {
            o.color.split(/[,/]+/).forEach(c => c && c.trim() && colorsSet.add(c.trim()));
          }
        });
      }
      if (Array.from(colorsSet).some(doesColorMatch)) {
        matched.push({ id: model.id, name: model.name, targetQty: model.targetQty });
      }
    });

    return matched.sort((a, b) => a.name.localeCompare(b.name));
  }, [owningModels, propPantone, catalogue, orders, code, nameToDisplay, colorName]);

  const hasModelContext =
    Array.isArray(owningModels) ||
    Array.isArray(propPantone?.owningModels) ||
    Array.isArray(catalogue);

  const handleCopy = (text: string, type: string) => {
    navigator.clipboard.writeText(text);
    setCopiedType(type);
    setTimeout(() => setCopiedType(null), 2000);
  };

  return (
    <div 
      className="fixed inset-0 bg-slate-950/75 backdrop-blur-sm z-[200] flex items-center justify-center p-3 sm:p-5 animate-in fade-in duration-150"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div 
        className="bg-white rounded-3xl border border-slate-200/90 shadow-2xl max-w-3xl w-full max-h-[92vh] overflow-hidden flex flex-col relative animate-in zoom-in-95 duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header Bar */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-slate-50/70 shrink-0">
          <div className="flex items-center space-x-2.5">
            <div className="w-8 h-8 rounded-xl bg-purple-100 text-purple-700 flex items-center justify-center shadow-3xs">
              <Palette size={18} className="stroke-[2.5]" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-black text-slate-850 uppercase tracking-tight">
                  Color Details & Specification
                </h3>
                {isCustom ? (
                  <span className="px-1.5 py-0.2 rounded-md bg-amber-100 text-amber-800 text-[9px] font-black uppercase tracking-wider border border-amber-200">
                    Custom Spec
                  </span>
                ) : (
                  <span className="px-1.5 py-0.2 rounded-md bg-indigo-100 text-indigo-800 text-[9px] font-black uppercase tracking-wider border border-indigo-200">
                    Pantone TCX
                  </span>
                )}
              </div>
              <p className="text-[10px] text-slate-400 font-semibold">
                High-resolution textile swatch and formula inspection
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-400 hover:text-slate-700 transition-all cursor-pointer shadow-3xs"
            title="Close"
          >
            <X size={16} />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-5 sm:p-6 overflow-y-auto flex-1 min-h-0 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-stretch">
            {/* Left Column: Authentic Large Pantone Swatch Card */}
            <div className="md:col-span-6 bg-white rounded-2xl border-2 border-slate-200 shadow-md overflow-hidden flex flex-col">
              {/* Top Swatch Area */}
              <div 
                className="h-52 md:flex-1 md:min-h-[220px] w-full relative p-4 flex flex-col justify-between transition-colors shadow-inner"
                style={{ backgroundColor: hex }}
              >
                <div className="flex items-center justify-between w-full">
                  <span 
                    className="px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider font-mono shadow-sm backdrop-blur-md"
                    style={{
                      backgroundColor: isDarkColor ? 'rgba(0,0,0,0.45)' : 'rgba(255,255,255,0.75)',
                      color: contrastTextColor
                    }}
                  >
                    {category}
                  </span>

                  <span 
                    className="px-2.5 py-1 rounded-lg text-[10px] font-bold tracking-tight shadow-sm backdrop-blur-md flex items-center gap-1.5"
                    style={{
                      backgroundColor: isDarkColor ? 'rgba(0,0,0,0.45)' : 'rgba(255,255,255,0.75)',
                      color: contrastTextColor
                    }}
                  >
                    <Sparkles size={11} />
                    <span>{brightness > 170 ? 'Light Shade' : brightness > 90 ? 'Medium Shade' : 'Deep Shade'}</span>
                  </span>
                </div>

                <div className="flex items-end justify-between">
                  <div 
                    className="text-[11px] font-black uppercase tracking-widest opacity-85 select-none"
                    style={{ color: contrastTextColor }}
                  >
                    PREVIEW TEXTILE SHADE
                  </div>
                  
                  <span 
                    className="text-[11px] font-mono font-black px-2 py-0.5 rounded shadow-2xs backdrop-blur-xs"
                    style={{
                      backgroundColor: isDarkColor ? 'rgba(0,0,0,0.5)' : 'rgba(255,255,255,0.85)',
                      color: contrastTextColor
                    }}
                  >
                    {hex}
                  </span>
                </div>
              </div>

              {/* Bottom Swatch Card Label & Actions */}
              <div className="p-4 sm:p-5 bg-white border-t border-slate-100 space-y-3.5 shrink-0">
                <div>
                  <div className="text-[10px] font-black tracking-widest text-slate-900 uppercase flex items-center gap-1.5 whitespace-nowrap">
                    <span>PANTONE®</span>
                    <span className="text-slate-300">•</span>
                    <span className="text-slate-500 font-semibold normal-case text-[10px] tracking-normal">
                      {hasOfficialTCX ? 'FHI Cotton TCX' : 'Custom Textile Shade (No TCX)'}
                    </span>
                  </div>
                  {hasOfficialTCX && (
                    <div className="font-mono font-black text-xl text-slate-900 tracking-tight mt-1 whitespace-nowrap">
                      {code}
                    </div>
                  )}
                  <div className="text-sm font-extrabold text-slate-700 uppercase tracking-wide mt-0.5">
                    {nameToDisplay}
                  </div>
                </div>

                {/* Single-row non-wrapping Quick Actions */}
                <div className="flex items-center gap-2 pt-3 border-t border-slate-100">
                  {hasOfficialTCX && (
                    <button
                      type="button"
                      onClick={() => handleCopy(code, 'tcx')}
                      className="flex-1 inline-flex items-center justify-center space-x-1.5 px-2.5 py-2 rounded-xl text-[11px] font-bold bg-slate-100 hover:bg-slate-200 text-slate-850 border border-slate-200/80 transition-all cursor-pointer shadow-3xs whitespace-nowrap"
                      title="Copy TCX Code"
                    >
                      {copiedType === 'tcx' ? <Check size={13} className="text-emerald-600 stroke-[3]" /> : <Copy size={13} />}
                      <span>{copiedType === 'tcx' ? 'Copied!' : 'Copy TCX'}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => handleCopy(hex, 'hex')}
                    className="flex-1 inline-flex items-center justify-center space-x-1.5 px-2.5 py-2 rounded-xl text-[11px] font-bold bg-slate-100 hover:bg-slate-200 text-slate-850 border border-slate-200/80 transition-all cursor-pointer shadow-3xs whitespace-nowrap"
                    title="Copy Hex Code"
                  >
                    {copiedType === 'hex' ? <Check size={13} className="text-emerald-600 stroke-[3]" /> : <Copy size={13} />}
                    <span>{copiedType === 'hex' ? 'Copied!' : 'Copy Hex'}</span>
                  </button>

                  <a
                    href={`https://www.google.com/search?q=${encodeURIComponent(hasOfficialTCX ? `${nameToDisplay} ${code} Pantone TCX` : `${nameToDisplay} textile color`)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center space-x-1 px-3 py-2 rounded-xl text-[11px] font-bold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200/80 transition-all shadow-3xs whitespace-nowrap"
                    title="Look up color on Google"
                  >
                    <ExternalLink size={12} />
                    <span>Google</span>
                  </a>
                </div>
              </div>
            </div>

            {/* Right Column: Color Specs & Models Owning This Color */}
            <div className="md:col-span-6 flex flex-col gap-4">
              {/* Color Values & Technical Coordinates */}
              <div className="bg-white rounded-2xl border border-slate-200/90 p-4 space-y-2.5 shadow-3xs">
                <span className="text-[9.5px] font-black uppercase text-slate-400 tracking-wider block">
                  Color Value Specs &amp; Coordinates
                </span>

                <div className="grid grid-cols-2 gap-2.5">
                  {/* HEX */}
                  <div 
                    onClick={() => handleCopy(hex, 'hex-spec')}
                    className="bg-slate-50 hover:bg-slate-100/90 p-3 rounded-xl border border-slate-200 transition-colors cursor-pointer group"
                    title="Click to copy HEX"
                  >
                    <div className="flex items-center justify-between text-[9px] font-black uppercase text-slate-400 mb-1">
                      <span>HEX</span>
                      {copiedType === 'hex-spec' ? (
                        <Check size={11} className="text-emerald-600 stroke-[3]" />
                      ) : (
                        <Copy size={11} className="opacity-0 group-hover:opacity-100 transition-opacity" />
                      )}
                    </div>
                    <div className="font-mono font-black text-slate-800 text-xs whitespace-nowrap">
                      {hex}
                    </div>
                  </div>

                  {/* RGB */}
                  <div 
                    onClick={() => handleCopy(`rgb(${r}, ${g}, ${b})`, 'rgb-spec')}
                    className="bg-slate-50 hover:bg-slate-100/90 p-3 rounded-xl border border-slate-200 transition-colors cursor-pointer group"
                    title="Click to copy RGB"
                  >
                    <div className="flex items-center justify-between text-[9px] font-black uppercase text-slate-400 mb-1">
                      <span>RGB</span>
                      {copiedType === 'rgb-spec' ? (
                        <Check size={11} className="text-emerald-600 stroke-[3]" />
                      ) : (
                        <Copy size={11} className="opacity-0 group-hover:opacity-100 transition-opacity" />
                      )}
                    </div>
                    <div className="font-mono font-black text-slate-800 text-xs whitespace-nowrap">
                      {r}, {g}, {b}
                    </div>
                  </div>

                  {/* CIE-L*a*b* full row so coordinates never wrap */}
                  <div 
                    onClick={() => handleCopy(`L* ${labL.toFixed(1)}, a* ${labA.toFixed(1)}, b* ${labB.toFixed(1)}`, 'lab-spec')}
                    className="col-span-2 bg-slate-50 hover:bg-slate-100/90 p-3 rounded-xl border border-slate-200 transition-colors cursor-pointer group flex items-center justify-between"
                    title="Click to copy CIE-Lab"
                  >
                    <div>
                      <div className="text-[9px] font-black uppercase text-slate-400 mb-0.5">
                        CIE-LAB COORDINATES
                      </div>
                      <div className="font-mono font-black text-slate-800 text-xs whitespace-nowrap">
                        L {labL.toFixed(0)} &bull; a {labA.toFixed(0)} &bull; b {labB.toFixed(0)}
                      </div>
                    </div>
                    {copiedType === 'lab-spec' ? (
                      <Check size={12} className="text-emerald-600 stroke-[3]" />
                    ) : (
                      <Copy size={12} className="text-slate-400 opacity-0 group-hover:opacity-100 transition-opacity" />
                    )}
                  </div>
                </div>
              </div>

              {/* Models Owning This Color */}
              {hasModelContext && (
                <div className="bg-slate-50/80 rounded-2xl border border-slate-200/90 p-4 space-y-3 flex-1 flex flex-col">
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 text-[9.5px] font-black uppercase text-slate-500 tracking-wider">
                      <Package size={12} className="text-purple-600 stroke-[2.4]" />
                      <span>Owned By Models</span>
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-black border ${
                        resolvedOwningModels.length > 0
                          ? 'bg-purple-100 text-purple-800 border-purple-200'
                          : 'bg-slate-100 text-slate-500 border-slate-200'
                      }`}
                    >
                      {resolvedOwningModels.length} {resolvedOwningModels.length === 1 ? 'Model' : 'Models'}
                    </span>
                  </div>

                  {resolvedOwningModels.length === 0 ? (
                    <div className="flex-1 flex items-center justify-center py-4">
                      <p className="text-[11px] text-slate-400 italic text-center">
                        No models in the catalogue currently own this color.
                      </p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-1.5 max-h-48 overflow-y-auto pr-1 content-start">
                      {resolvedOwningModels.map((model, idx) =>
                        onOpenModel ? (
                          <button
                            key={model.id || `${model.name}-${idx}`}
                            type="button"
                            onClick={() => {
                              onClose();
                              onOpenModel(model.name);
                            }}
                            className="flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-xl bg-white hover:bg-purple-50 border border-slate-200 hover:border-purple-300 text-[11px] font-extrabold text-slate-800 hover:text-purple-800 shadow-3xs transition-all cursor-pointer min-w-0"
                            title={`Inspect model ${model.name}`}
                          >
                            <span className="flex items-center gap-1.5 min-w-0">
                              <Package size={11} className="text-purple-500 shrink-0" />
                              <span className="truncate">{model.name}</span>
                            </span>
                            <ArrowUpRight size={11} className="text-slate-400 shrink-0" />
                          </button>
                        ) : (
                          <span
                            key={model.id || `${model.name}-${idx}`}
                            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-[11px] font-extrabold text-slate-800 shadow-3xs min-w-0"
                          >
                            <Package size={11} className="text-purple-500 shrink-0" />
                            <span className="truncate">{model.name}</span>
                          </span>
                        )
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Production Order Context inline in right column when no catalogue list */}
              {!hasModelContext && order && (
                <div className="bg-purple-50/60 rounded-2xl border border-purple-200/80 p-4 space-y-2.5 flex-1 flex flex-col justify-center">
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 text-[9.5px] font-black uppercase text-purple-800 tracking-wider">
                      <Tag size={12} className="text-purple-600" />
                      <span>Production Order Context</span>
                    </span>
                    {(order.orderNumber || order.id) && (
                      <span className="font-mono text-[10px] font-black text-purple-900 bg-purple-100 px-2 py-0.5 rounded-md">
                        PO #{toUpperCase(order.orderNumber || order.id || '')}
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-2.5 pt-1 text-xs">
                    <div>
                      <span className="text-[8.5px] uppercase font-bold text-slate-400 block">Style / Model</span>
                      <span className="font-extrabold text-slate-800">{toUpperCase(order.styleCode || '-')}</span>
                    </div>
                    <div>
                      <span className="text-[8.5px] uppercase font-bold text-slate-400 block">Customer</span>
                      <span className="font-bold text-slate-700">{toSentenceCase(order.customer || '-')}</span>
                    </div>
                    <div className="col-span-2">
                      <span className="text-[8.5px] uppercase font-bold text-slate-400 block">Line / Run Qty</span>
                      <span className="font-bold text-slate-700">
                        {order.line || 'Line 1'} &bull; {(order.quantity || 0).toLocaleString()} pcs
                      </span>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Associated PO Context below when both Model Context and PO Context exist */}
          {hasModelContext && order && (order.orderNumber || order.customer || order.quantity) && (
            <div className="bg-purple-50/60 rounded-2xl border border-purple-200/80 p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-[9.5px] font-black uppercase text-purple-800 tracking-wider">
                  <Tag size={12} className="text-purple-600" />
                  <span>Production Order Context</span>
                </span>
                {(order.orderNumber || order.id) && (
                  <span className="font-mono text-[10px] font-black text-purple-900 bg-purple-100 px-2 py-0.5 rounded-md">
                    PO #{toUpperCase(order.orderNumber || order.id || '')}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-1 text-xs">
                <div>
                  <span className="text-[8.5px] uppercase font-bold text-slate-400 block">Style / Model</span>
                  <span className="font-extrabold text-slate-800">{toUpperCase(order.styleCode || '-')}</span>
                </div>
                <div>
                  <span className="text-[8.5px] uppercase font-bold text-slate-400 block">Customer</span>
                  <span className="font-bold text-slate-700">{toSentenceCase(order.customer || '-')}</span>
                </div>
                <div>
                  <span className="text-[8.5px] uppercase font-bold text-slate-400 block">Line / Run Qty</span>
                  <span className="font-bold text-slate-700">
                    {order.line || 'Line 1'} &bull; {(order.quantity || 0).toLocaleString()} pcs
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-100 flex items-center justify-between shrink-0">
          <div className="text-[10px] text-slate-400 font-semibold flex items-center gap-1.5">
            <Info size={12} />
            <span>Click any value to copy to clipboard</span>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold shadow-sm transition-all cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
