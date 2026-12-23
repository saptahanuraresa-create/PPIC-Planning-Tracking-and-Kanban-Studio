import React, { useState, useMemo } from 'react';
import { ModelCatalogueItem, ProductionOrder } from '../types';
import {
  X,
  Palette,
  Copy,
  Check,
  Search,
  Sparkles,
  Layers,
  ExternalLink,
  Info,
  Edit2,
  RotateCcw,
  Eye,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import {
  getPantoneColor,
  searchPantoneColors,
  saveCustomPantoneOverride,
  removeCustomPantoneOverride,
  isOfficialTCXCode,
  hexToRgb,
  PantoneColor,
} from '../utils/pantoneHelper';
import PantoneMatchModal from './PantoneMatchModal';
import ColorDetailModal from './ColorDetailModal';
import { useEscapeKey } from '../hooks/useEscapeKey';

interface PantoneColorSpecModalProps {
  model: ModelCatalogueItem;
  catalogue?: ModelCatalogueItem[];
  orders?: ProductionOrder[];
  onOpenModel?: (modelName: string) => void;
  onClose: () => void;
  onOpenFullMap?: () => void;
}

const QUICK_SEARCH_SAMPLES = [
  'Sepia Rose',
  'Aloe Wash',
  'Butter Yellow',
  'Paper Corn',
  'Broken White',
  'Hitam',
  '14-1803',
];

export default function PantoneColorSpecModal({
  model,
  catalogue,
  orders,
  onOpenModel,
  onClose,
  onOpenFullMap,
}: PantoneColorSpecModalProps) {
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [editingColorName, setEditingColorName] = useState<string | null>(null);
  const [matchingColor, setMatchingColor] = useState<PantoneColor | null>(null);
  const [selectedDetailColor, setSelectedDetailColor] = useState<string | null>(null);

  // Custom edit form state
  const [editCode, setEditCode] = useState('');
  const [editHex, setEditHex] = useState('#94A3B8');
  const [editCategory, setEditCategory] = useState<PantoneColor['category']>('Custom');

  // Revision counter to force re-render when custom override is saved
  const [updateTick, setUpdateTick] = useState(0);

  useEscapeKey(onClose, true);

  const handleCopy = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedCode(id);
    setTimeout(() => {
      setCopiedCode(null);
    }, 2000);
  };

  const modelColors = useMemo(() => {
    return model.colors && model.colors.length > 0 ? model.colors : [];
  }, [model.colors]);

  const resolvedSwatches = useMemo(() => {
    return modelColors.map((colName) => {
      const pantone = getPantoneColor(colName);
      const swatchHex = pantone ? pantone.hex : '#FDFBF7';
      const hasOfficialTCX = isOfficialTCXCode(pantone?.code);
      const codeDisplay = hasOfficialTCX ? pantone!.code : '';
      const displayName = pantone ? pantone.name : colName;
      const isMatched = Boolean(pantone);
      const isCustom = Boolean(pantone?.isCustom) || (isMatched && !hasOfficialTCX);
      const [r, g, b] = hexToRgb(swatchHex);
      const brightness = Math.round((r * 299 + g * 587 + b * 114) / 1000);
      const isDarkSwatch = brightness < 145;

      return {
        colName,
        pantone,
        swatchHex,
        hasOfficialTCX,
        codeDisplay,
        displayName,
        isMatched,
        isCustom,
        isDarkSwatch,
      };
    });
  }, [modelColors, updateTick]);

  const specSummary = useMemo(() => {
    let official = 0;
    let custom = 0;
    let unmatched = 0;
    resolvedSwatches.forEach((item) => {
      if (!item.isMatched) {
        unmatched += 1;
      } else if (item.isCustom) {
        custom += 1;
      } else {
        official += 1;
      }
    });
    return { official, custom, unmatched };
  }, [resolvedSwatches]);

  const swatchGridColsClass = useMemo(() => {
    const count = resolvedSwatches.length;
    if (count === 1) return 'grid-cols-1 max-w-xs';
    if (count === 2) return 'grid-cols-1 sm:grid-cols-2';
    if (count === 3) return 'grid-cols-1 sm:grid-cols-3';
    return 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4';
  }, [resolvedSwatches.length]);

  const testSearchResults = useMemo(() => {
    if (!searchQuery.trim()) return [];
    return searchPantoneColors(searchQuery, 8);
  }, [searchQuery, updateTick]);

  const handleStartEdit = (colName: string, currentPantone: PantoneColor | null) => {
    setEditingColorName(colName);
    setEditCode(currentPantone?.code && isOfficialTCXCode(currentPantone.code) ? currentPantone.code : '');
    setEditHex(currentPantone?.hex || '#FDFBF7');
    setEditCategory(currentPantone?.category || 'Custom');
  };

  const handleSaveEdit = (colName: string) => {
    let formattedCode = '';
    if (editCode.trim()) {
      formattedCode = editCode.toUpperCase().includes('TCX')
        ? editCode.toUpperCase().trim()
        : `${editCode.trim()} TCX`;
      if (!isOfficialTCXCode(formattedCode)) {
        formattedCode = '';
      }
    }

    saveCustomPantoneOverride(colName, {
      name: colName,
      code: formattedCode,
      hex: editHex.startsWith('#') ? editHex : `#${editHex}`,
      category: editCategory,
      isCustom: true,
    });

    setEditingColorName(null);
    setUpdateTick((prev) => prev + 1);
  };

  const handleResetOverride = (colName: string) => {
    removeCustomPantoneOverride(colName);
    setEditingColorName(null);
    setUpdateTick((prev) => prev + 1);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-3xl shadow-2xl border border-slate-200 w-full max-w-4xl overflow-hidden flex flex-col max-h-[92vh] animate-in zoom-in-95 duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header - Pantone Authentic Style */}
        <div className="relative bg-gradient-to-r from-slate-900 via-slate-800 to-slate-900 text-white px-5 py-4 border-b border-slate-800 shrink-0">
          <div className="absolute top-0 left-0 right-0 h-1.5 bg-gradient-to-r from-pink-500 via-purple-500 via-blue-500 via-emerald-400 to-amber-400" />

          <div className="flex flex-wrap items-center justify-between gap-3 pt-0.5">
            <div className="flex items-center space-x-3 min-w-0">
              <div className="w-10 h-10 rounded-2xl bg-white/10 backdrop-blur-md border border-white/20 flex items-center justify-center text-pink-400 shadow-inner shrink-0">
                <Palette size={20} className="stroke-[2.4]" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[10px] font-black uppercase tracking-widest bg-pink-500/20 text-pink-300 border border-pink-500/30 px-2 py-0.5 rounded-md whitespace-nowrap">
                    PANTONE® FHI TEXTILE
                  </span>
                  <span className="text-[11px] font-mono font-bold text-slate-400 whitespace-nowrap">
                    Cotton TCX Standard
                  </span>
                </div>
                <h3 className="text-lg font-black tracking-tight text-white mt-0.5 flex flex-wrap items-baseline gap-x-2">
                  <span className="truncate">{model.name}</span>
                  <span className="text-xs font-semibold text-slate-400 font-sans">Color Specifications</span>
                </h3>
              </div>
            </div>

            <div className="flex items-center space-x-2 shrink-0">
              {onOpenFullMap && (
                <button
                  type="button"
                  onClick={onOpenFullMap}
                  className="flex items-center space-x-1.5 px-3.5 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold transition-all cursor-pointer shadow-3xs whitespace-nowrap"
                  title="Open Master Pantone Color Map"
                >
                  <Palette size={14} />
                  <span>Full Color Map</span>
                </button>
              )}

              <button
                type="button"
                onClick={onClose}
                className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-slate-300 hover:text-white transition-colors cursor-pointer"
                title="Close"
              >
                <X size={18} />
              </button>
            </div>
          </div>
        </div>

        {/* Modal Scrollable Body */}
        <div className="p-5 overflow-y-auto space-y-5 flex-1 min-h-0 bg-slate-50/70">
          {/* Section 1: Model's Colors as Pantone Swatch Cards */}
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div className="flex items-center space-x-2">
                <Layers size={15} className="text-purple-600" />
                <h4 className="text-xs font-black uppercase tracking-wider text-slate-700">
                  Model Color Swatches ({modelColors.length})
                </h4>
              </div>

              {modelColors.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
                  {specSummary.official > 0 && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200">
                      <CheckCircle2 size={11} />
                      <span>
                        {specSummary.official} Official TCX
                      </span>
                    </span>
                  )}
                  {specSummary.custom > 0 && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-purple-50 text-purple-700 border border-purple-200">
                      <Sparkles size={11} />
                      <span>{specSummary.custom} Custom</span>
                    </span>
                  )}
                  {specSummary.unmatched > 0 && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 text-amber-700 border border-amber-200">
                      <AlertCircle size={11} />
                      <span>{specSummary.unmatched} Unmatched</span>
                    </span>
                  )}
                </div>
              )}
            </div>

            {resolvedSwatches.length === 0 ? (
              <div className="p-8 text-center bg-white rounded-2xl border border-dashed border-slate-300">
                <Palette className="mx-auto text-slate-300 mb-2" size={28} />
                <p className="text-sm font-bold text-slate-600">No specific colors catalogued for this model yet</p>
                <p className="text-xs text-slate-400 mt-1">
                  You can edit the model to add comma-separated color names (e.g. Black, Sepia Rose, Aloe Wash, Butter Yellow, Paper Corn).
                </p>
              </div>
            ) : (
              <div className={`grid ${swatchGridColsClass} gap-3.5`}>
                {resolvedSwatches.map((swatch, index) => {
                  const {
                    colName,
                    pantone,
                    swatchHex,
                    hasOfficialTCX,
                    codeDisplay,
                    displayName,
                    isMatched,
                    isCustom,
                    isDarkSwatch,
                  } = swatch;
                  const isEditingThis = editingColorName === colName;

                  return (
                    <div
                      key={`${colName}-${index}`}
                      onClick={() => !isEditingThis && setSelectedDetailColor(colName)}
                      className={`bg-white rounded-2xl border border-slate-200/90 shadow-2xs transition-all overflow-hidden flex flex-col group relative ${
                        !isEditingThis
                          ? 'cursor-pointer hover:shadow-md hover:border-purple-400 hover:ring-2 hover:ring-purple-200/70 hover:-translate-y-0.5'
                          : 'ring-2 ring-purple-300 border-purple-400'
                      }`}
                      title={!isEditingThis ? `Click to view large display and details for "${colName}"` : undefined}
                    >
                      {/* Swatch Top Block - Authentic Pantone Proportions */}
                      <div
                        className="h-24 w-full relative flex items-end justify-between p-2.5 border-b border-slate-200/70 transition-transform duration-300"
                        style={{ backgroundColor: swatchHex }}
                      >
                        {/* Subtle border hint for light shades */}
                        {!isDarkSwatch && (
                          <div className="absolute inset-0 shadow-[inset_0_0_0_1px_rgba(15,23,42,0.05)] pointer-events-none" />
                        )}

                        {/* Hover overlay hint */}
                        {!isEditingThis && (
                          <div className="absolute inset-0 bg-slate-900/20 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center pointer-events-none z-0">
                            <span className="px-2.5 py-1 rounded-xl bg-slate-900/80 text-white text-[10px] font-bold backdrop-blur-xs shadow-md flex items-center gap-1.5">
                              <Eye size={12} />
                              <span>Inspect</span>
                            </span>
                          </div>
                        )}

                        {/* Quick Action: Search Google */}
                        <a
                          href={`https://www.google.com/search?q=${encodeURIComponent(colName + ' Pantone TCX color')}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          className={`relative z-10 px-1.5 py-0.5 rounded-md text-[9px] font-bold backdrop-blur-xs flex items-center gap-1 transition-all ${
                            isDarkSwatch
                              ? 'bg-white/85 hover:bg-white text-slate-800 shadow-2xs'
                              : 'bg-slate-900/10 hover:bg-slate-900/20 text-slate-800 border border-slate-900/10'
                          }`}
                          title={`Look up "${colName}" on Google`}
                        >
                          <span>Google</span>
                          <ExternalLink size={8} />
                        </a>

                        {/* Category Badge */}
                        <span
                          className={`relative z-10 px-1.5 py-0.5 rounded-md text-[8.5px] font-black uppercase tracking-wider backdrop-blur-xs font-mono ${
                            isDarkSwatch
                              ? 'bg-black/45 text-white border border-white/15'
                              : 'bg-slate-900/70 text-white'
                          }`}
                        >
                          {pantone?.category || (isCustom ? 'Custom' : 'TCX')}
                        </span>
                      </div>

                      {/* Swatch Bottom Card (Pantone White Footer) */}
                      <div className="p-3 bg-white flex flex-col justify-between flex-1">
                        {!isEditingThis ? (
                          <>
                            <div>
                              {/* Brand + Card Icon Actions */}
                              <div className="flex items-center justify-between mb-1">
                                <span className="text-[8.5px] font-black tracking-widest text-slate-900 uppercase">
                                  PANTONE<span className="text-[7px]">®</span>
                                </span>

                                <div className="flex items-center space-x-0.5">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleStartEdit(colName, pantone);
                                    }}
                                    className="text-slate-400 hover:text-purple-600 transition-colors p-1 rounded-md hover:bg-purple-50 cursor-pointer"
                                    title="Edit or Custom Assign Pantone TCX"
                                  >
                                    <Edit2 size={11} />
                                  </button>
                                  {hasOfficialTCX && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleCopy(codeDisplay, `model-col-${index}`);
                                      }}
                                      className="text-slate-400 hover:text-purple-600 transition-colors p-1 rounded-md hover:bg-purple-50 cursor-pointer"
                                      title="Copy Pantone Code"
                                    >
                                      {copiedCode === `model-col-${index}` ? (
                                        <Check size={12} className="text-emerald-600 stroke-[3]" />
                                      ) : (
                                        <Copy size={12} />
                                      )}
                                    </button>
                                  )}
                                </div>
                              </div>

                              {/* Code or Custom Shade Sub-line (consistent baseline) */}
                              <div className="min-h-[18px] flex items-center">
                                {hasOfficialTCX ? (
                                  <span className="font-mono font-black text-xs text-slate-900 tracking-tight">
                                    {codeDisplay}
                                  </span>
                                ) : (
                                  <span className="font-mono font-bold text-[10px] text-slate-400 uppercase tracking-wide">
                                    {isMatched ? 'Custom Shade' : 'No TCX Assigned'}
                                  </span>
                                )}
                              </div>

                              {/* Primary Color Name */}
                              <div className="text-xs font-extrabold text-slate-800 truncate mt-0.5" title={displayName}>
                                {displayName}
                              </div>

                              {/* Original PO Color Mapping */}
                              {colName.toLowerCase() !== displayName.toLowerCase() && (
                                <div
                                  className="text-[10px] font-medium text-slate-400 truncate mt-0.5"
                                  title={`Original PO color: ${colName}`}
                                >
                                  Original: {colName}
                                </div>
                              )}
                            </div>

                            {/* Clean Footer: Hex + Concise Status + Optional Match Action */}
                            <div className="pt-2.5 mt-2.5 border-t border-slate-100 space-y-2">
                              <div className="flex items-center justify-between gap-2 text-[10px] font-mono">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleCopy(swatchHex.toUpperCase(), `hex-${index}`);
                                  }}
                                  className="text-slate-500 hover:text-purple-700 font-bold flex items-center gap-1 transition-colors cursor-pointer"
                                  title="Copy Hex value"
                                >
                                  <span>{swatchHex.toUpperCase()}</span>
                                  {copiedCode === `hex-${index}` && (
                                    <Check size={10} className="text-emerald-600 stroke-[3]" />
                                  )}
                                </button>

                                {pantone?.isCustom || !hasOfficialTCX && isMatched ? (
                                  <span className="text-[9px] font-bold text-purple-700 bg-purple-50 px-1.5 py-0.5 rounded-md border border-purple-200 whitespace-nowrap">
                                    Custom
                                  </span>
                                ) : isMatched ? (
                                  <span className="text-[9px] font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded-md border border-emerald-200 whitespace-nowrap">
                                    Matched
                                  </span>
                                ) : (
                                  <span className="text-[9px] font-bold text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded-md border border-amber-200 whitespace-nowrap">
                                    Unmatched
                                  </span>
                                )}
                              </div>

                              {(pantone?.isCustom || !isMatched || !hasOfficialTCX) && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setMatchingColor(
                                      pantone || {
                                        name: colName,
                                        code: 'XX-XXXX TCX',
                                        hex: swatchHex,
                                        category: 'Custom',
                                        isCustom: true,
                                      }
                                    );
                                  }}
                                  className={`w-full py-1 px-2 rounded-lg text-[10px] font-bold flex items-center justify-center gap-1 border transition-colors cursor-pointer ${
                                    isMatched
                                      ? 'text-purple-700 bg-purple-50/80 hover:bg-purple-100 border-purple-200'
                                      : 'text-amber-700 bg-amber-50/90 hover:bg-amber-100 border-amber-200'
                                  }`}
                                  title="Match with official Pantone Cotton TCX database"
                                >
                                  <Sparkles size={10} />
                                  <span>Match with TCX DB</span>
                                </button>
                              )}
                            </div>
                          </>
                        ) : (
                          /* Quick Inline Editor for Custom TCX Assignment */
                          <div
                            className="space-y-2 text-left animate-in fade-in duration-150"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="text-[10px] font-black text-purple-900 uppercase truncate">
                              Edit &ldquo;{colName}&rdquo;
                            </div>

                            <div>
                              <label className="block text-[8.5px] font-bold text-slate-400 uppercase mb-0.5">
                                Pantone TCX Code
                              </label>
                              <input
                                type="text"
                                value={editCode}
                                onChange={(e) => setEditCode(e.target.value)}
                                placeholder="e.g. 14-1803 TCX"
                                className="w-full px-2 py-1 text-xs font-mono font-bold border border-slate-200 rounded-md focus:border-purple-500 focus:outline-hidden"
                              />
                            </div>

                            <div>
                              <label className="block text-[8.5px] font-bold text-slate-400 uppercase mb-0.5">
                                Swatch Hex
                              </label>
                              <div className="flex items-center space-x-1.5">
                                <input
                                  type="color"
                                  value={editHex}
                                  onChange={(e) => setEditHex(e.target.value)}
                                  className="w-6 h-6 p-0 border border-slate-200 rounded cursor-pointer shrink-0"
                                />
                                <input
                                  type="text"
                                  value={editHex}
                                  onChange={(e) => setEditHex(e.target.value)}
                                  className="w-full px-1.5 py-1 text-xs font-mono border border-slate-200 rounded-md focus:border-purple-500 focus:outline-hidden"
                                />
                              </div>
                            </div>

                            <div className="flex items-center justify-between pt-1">
                              {pantone?.isCustom && (
                                <button
                                  type="button"
                                  onClick={() => handleResetOverride(colName)}
                                  className="text-[9.5px] text-rose-600 hover:text-rose-800 font-bold flex items-center gap-0.5 cursor-pointer"
                                  title="Reset to default"
                                >
                                  <RotateCcw size={9} />
                                  <span>Reset</span>
                                </button>
                              )}

                              <div className="flex items-center space-x-1 ml-auto">
                                <button
                                  type="button"
                                  onClick={() => setEditingColorName(null)}
                                  className="px-2 py-1 text-[9.5px] font-bold text-slate-500 hover:bg-slate-100 rounded-md cursor-pointer"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleSaveEdit(colName)}
                                  className="px-2.5 py-1 text-[9.5px] font-black bg-purple-600 hover:bg-purple-700 text-white rounded-md cursor-pointer shadow-3xs"
                                >
                                  Save
                                </button>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Section 2: Interactive Pantone Test / Lookup Box */}
          <div className="bg-white rounded-2xl border border-purple-100 p-4 shadow-3xs space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center space-x-2">
                <Sparkles size={14} className="text-pink-500" />
                <h4 className="text-xs font-black uppercase tracking-wider text-purple-950">
                  Pantone FHI Textile Quick Lookup
                </h4>
              </div>
              <span className="text-[10px] font-bold text-purple-700 bg-purple-50 px-2.5 py-0.5 rounded-full border border-purple-200">
                Expanded Cotton TCX Database
              </span>
            </div>

            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={14} />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search Pantone database by name, custom shade, or TCX code..."
                className="w-full pl-9 pr-8 py-2 rounded-xl border border-slate-200 focus:outline-hidden focus:ring-2 focus:ring-purple-500/20 focus:border-purple-500 text-xs text-slate-800 placeholder-slate-400 transition-all"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1 cursor-pointer"
                >
                  <X size={12} />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] text-slate-500">
              <span className="font-semibold text-slate-400 mr-0.5">Try:</span>
              {QUICK_SEARCH_SAMPLES.map((sample) => (
                <button
                  key={sample}
                  type="button"
                  onClick={() => setSearchQuery(sample)}
                  className={`px-2 py-0.5 rounded-md font-mono font-bold whitespace-nowrap transition-colors cursor-pointer border ${
                    searchQuery.toLowerCase() === sample.toLowerCase()
                      ? 'bg-purple-600 text-white border-purple-600'
                      : 'bg-purple-50/70 hover:bg-purple-100 text-purple-700 border-purple-200/70'
                  }`}
                >
                  {sample}
                </button>
              ))}
            </div>

            {searchQuery.trim() && testSearchResults.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1 animate-in fade-in duration-150">
                {testSearchResults.map((res, idx) => (
                  <div
                    key={idx}
                    onClick={() => setSelectedDetailColor(res.name)}
                    className="flex flex-col p-2.5 rounded-xl bg-slate-50 hover:bg-purple-50/70 border border-slate-200/80 hover:border-purple-300 hover:ring-2 hover:ring-purple-100 transition-all text-left cursor-pointer group"
                    title={`Click to view large display and details for "${res.name}"`}
                  >
                    <div
                      className="w-full h-12 rounded-lg shadow-3xs border border-black/10 shrink-0 mb-2 relative group-hover:scale-102 transition-transform"
                      style={{ backgroundColor: res.hex }}
                    >
                      <span className="absolute bottom-1 right-1 text-[7.5px] font-mono font-bold bg-black/50 text-white px-1.5 py-0.2 rounded">
                        {res.category || 'TCX'}
                      </span>
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-[11px] font-bold text-slate-800 truncate" title={res.name}>
                        {res.name}
                      </div>
                      <div className="text-[9.5px] font-mono text-purple-700 font-bold truncate">
                        {res.code || 'Custom Shade'}
                      </div>
                    </div>
                    <div className="flex items-center justify-between mt-2 pt-1.5 border-t border-slate-200/60 text-[9px] font-mono text-slate-400">
                      <span>{res.hex}</span>
                      {res.code && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleCopy(res.code, `test-${idx}`);
                          }}
                          className="p-1 text-slate-400 hover:text-purple-700 transition-colors cursor-pointer"
                          title="Copy Code"
                        >
                          {copiedCode === `test-${idx}` ? (
                            <Check size={11} className="text-emerald-600 stroke-[3]" />
                          ) : (
                            <Copy size={11} />
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {searchQuery.trim() && testSearchResults.length === 0 && (
              <div className="text-center py-4 text-xs text-slate-400 flex flex-col items-center gap-1.5">
                <p>No matching Pantone colors found for &ldquo;{searchQuery}&rdquo; in local database.</p>
                <a
                  href={`https://www.google.com/search?q=${encodeURIComponent(searchQuery + ' Pantone TCX color')}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center space-x-1 text-purple-600 hover:text-purple-800 font-bold text-[11px] underline"
                >
                  <span>Search &ldquo;{searchQuery}&rdquo; on Google</span>
                  <ExternalLink size={10} />
                </a>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-white border-t border-slate-200 flex items-center justify-between gap-3 text-xs shrink-0">
          <div className="flex items-center space-x-1.5 text-slate-500 text-[11px]">
            <Info size={13} className="text-slate-400 shrink-0" />
            <span>FHI (Fashion, Home + Interiors) Cotton TCX standard for garment & textile execution.</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 bg-slate-800 hover:bg-slate-900 text-white font-bold rounded-xl text-xs transition-colors cursor-pointer shadow-3xs shrink-0"
          >
            Close
          </button>
        </div>
      </div>

      {/* Database Match Modal */}
      <PantoneMatchModal
        isOpen={Boolean(matchingColor)}
        customColor={matchingColor}
        onClose={() => setMatchingColor(null)}
        onMatchSuccess={() => {
          setUpdateTick((prev) => prev + 1);
        }}
        catalogue={catalogue && catalogue.length > 0 ? catalogue : [model]}
      />

      {/* Large Color Display and Detailed Inspection Window */}
      {selectedDetailColor && (
        <ColorDetailModal
          colorName={selectedDetailColor}
          order={{
            styleCode: model.name,
          }}
          catalogue={catalogue}
          orders={orders}
          onOpenModel={onOpenModel}
          onClose={() => setSelectedDetailColor(null)}
        />
      )}
    </div>
  );
}
