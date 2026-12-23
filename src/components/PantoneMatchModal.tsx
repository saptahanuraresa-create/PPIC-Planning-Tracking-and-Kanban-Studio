import React, { useState, useMemo } from 'react';
import { 
  X, 
  Sparkles, 
  Check, 
  Search, 
  ArrowRight, 
  Database, 
  RotateCcw,
  SlidersHorizontal,
  Layers,
  Palette
} from 'lucide-react';
import { 
  PantoneColor, 
  DatabaseColorMatch, 
  findClosestDatabaseMatches, 
  searchPantoneColors, 
  matchCustomWithDatabase,
  autoMatchAllCustomsWithDatabase
} from '../utils/pantoneHelper';
import { ModelCatalogueItem } from '../types';
import { useEscapeKey } from '../hooks/useEscapeKey';

interface PantoneMatchModalProps {
  // If matching a single color
  customColor?: PantoneColor | null;
  // If matching in batch mode (all custom colors)
  allCustomColors?: PantoneColor[];
  isOpen: boolean;
  onClose: () => void;
  onMatchSuccess: (matchedName: string, matchedCode: string) => void;
  // Optional callback to update model catalogue color names
  onUpdateCatalogueColors?: (oldColorName: string, newColorName: string) => void;
  catalogue?: ModelCatalogueItem[];
}

export default function PantoneMatchModal({
  customColor,
  allCustomColors = [],
  isOpen,
  onClose,
  onMatchSuccess,
  onUpdateCatalogueColors,
  catalogue = []
}: PantoneMatchModalProps) {
  const isBatchMode = !customColor && allCustomColors.length > 0;

  // Single mode state
  const [selectedMatch, setSelectedMatch] = useState<DatabaseColorMatch | null>(null);
  const [manualSearch, setManualSearch] = useState('');
  const [updateModelsCheckbox, setUpdateModelsCheckbox] = useState(true);

  // Batch mode state
  const [batchSelections, setBatchSelections] = useState<Record<string, DatabaseColorMatch>>({});

  // Compute recommendations for single mode
  const singleMatches = useMemo(() => {
    if (!customColor) return [];
    return findClosestDatabaseMatches(customColor.hex, customColor.name, 8);
  }, [customColor]);

  // If search query is typed, search database
  const searchResults = useMemo(() => {
    if (!manualSearch.trim()) return [];
    const results = searchPantoneColors(manualSearch, 6);
    return results.map(r => ({
      code: r.code,
      name: r.name,
      hex: r.hex,
      category: r.category || 'Neutrals',
      similarity: 100,
      deltaE: 0,
      matchReason: 'Database Search Result'
    } as DatabaseColorMatch));
  }, [manualSearch]);

  // Set default selection when customColor changes
  React.useEffect(() => {
    if (singleMatches.length > 0 && !selectedMatch) {
      setSelectedMatch(singleMatches[0]);
    }
  }, [singleMatches, selectedMatch]);

  // Initialize batch recommendations
  React.useEffect(() => {
    if (isBatchMode) {
      const initial: Record<string, DatabaseColorMatch> = {};
      allCustomColors.forEach(c => {
        const matches = findClosestDatabaseMatches(c.hex, c.name, 1);
        if (matches.length > 0) {
          initial[c.name] = matches[0];
        }
      });
      setBatchSelections(initial);
    }
  }, [isBatchMode, allCustomColors]);

  useEscapeKey(onClose, isOpen);

  if (!isOpen) return null;

  // Handler to apply single match
  const handleApplySingleMatch = (matchToApply: DatabaseColorMatch) => {
    if (!customColor) return;

    matchCustomWithDatabase(customColor.name, {
      name: matchToApply.name,
      code: matchToApply.code,
      hex: matchToApply.hex,
      category: matchToApply.category,
    });

    // Optionally update catalogue items
    if (updateModelsCheckbox && onUpdateCatalogueColors) {
      onUpdateCatalogueColors(customColor.name, matchToApply.name);
    }

    onMatchSuccess(matchToApply.name, matchToApply.code);
    onClose();
  };

  // Handler to apply batch matches
  const handleApplyBatchMatches = () => {
    allCustomColors.forEach(c => {
      const match = batchSelections[c.name];
      if (match) {
        matchCustomWithDatabase(c.name, {
          name: match.name,
          code: match.code,
          hex: match.hex,
          category: match.category,
        });

        if (updateModelsCheckbox && onUpdateCatalogueColors) {
          onUpdateCatalogueColors(c.name, match.name);
        }
      }
    });

    onMatchSuccess('All custom colors', `${allCustomColors.length} matched`);
    onClose();
  };

  const currentSelection = selectedMatch || (singleMatches.length > 0 ? singleMatches[0] : null);

  // Models that use this custom color
  const affectedModels = customColor && catalogue.length > 0
    ? catalogue.filter(m => Array.isArray(m.colors) && m.colors.some(c => c.toLowerCase() === customColor.name.toLowerCase()))
    : [];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div 
        className="bg-white rounded-3xl shadow-2xl border border-slate-200 w-full max-w-3xl overflow-hidden flex flex-col max-h-[92vh] animate-in zoom-in-95 duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="relative bg-gradient-to-r from-slate-900 via-purple-950 to-slate-900 text-white p-5 border-b border-purple-900/40 shrink-0">
          <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-purple-500 via-pink-500 to-amber-400" />
          
          <div className="flex items-center justify-between">
            <div className="flex items-center space-x-3">
              <div className="w-10 h-10 rounded-2xl bg-purple-500/20 border border-purple-400/30 flex items-center justify-center text-purple-300 shadow-inner">
                <Database size={20} className="stroke-[2.2]" />
              </div>
              <div>
                <div className="flex items-center space-x-2">
                  <span className="text-[10px] font-black uppercase tracking-widest bg-purple-500/30 text-purple-200 border border-purple-400/30 px-2 py-0.5 rounded-md">
                    DATABASE MATCHER
                  </span>
                  <span className="text-xs font-mono font-bold text-slate-400">
                    CANONICAL TCX ENGINE
                  </span>
                </div>
                <h3 className="text-base font-black text-white tracking-tight flex items-center gap-2 mt-0.5">
                  {isBatchMode 
                    ? `Match All Custom Colors with Database (${allCustomColors.length})` 
                    : `Match "${customColor?.name}" with Official Database`}
                </h3>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
              title="Close"
            >
              <X size={18} />
            </button>
          </div>
          <p className="text-xs text-purple-200/80 mt-2 max-w-xl">
            Match against 2,625+ authentic Pantone® Cotton TCX standards. Once matched, the specification is registered as an official standard and <strong className="text-white">is no longer custom</strong>.
          </p>
        </div>

        {/* Modal Body */}
        <div className="p-5 overflow-y-auto space-y-5 flex-1 bg-slate-50/50">
          {!isBatchMode && customColor ? (
            <>
              {/* Comparison Section: Custom vs Matched Database */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Left: Current Custom Color */}
                <div className="bg-white rounded-2xl border border-purple-200 p-4 shadow-3xs relative overflow-hidden">
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-[10px] font-black uppercase tracking-wider text-purple-700 bg-purple-50 px-2 py-0.5 rounded-md border border-purple-200">
                      Current Custom Color
                    </span>
                    <span className="text-[10px] font-bold text-rose-500 bg-rose-50 px-2 py-0.5 rounded-md">
                      Status: Custom Override
                    </span>
                  </div>

                  <div className="flex items-center space-x-3.5">
                    {/* Clean flat color swatch (no shading) */}
                    <div 
                      className="w-16 h-16 rounded-2xl border border-black/10 shrink-0 shadow-sm"
                      style={{ backgroundColor: customColor.hex }}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="font-mono text-xs font-semibold text-slate-500 truncate">
                        {customColor.code || 'No Official TCX Code'}
                      </div>
                      <div className="text-sm font-black text-slate-800 truncate mt-0.5">
                        {customColor.name}
                      </div>
                      <div className="flex items-center space-x-2 text-[10px] font-mono text-slate-500 mt-1">
                        <span>{customColor.hex.toUpperCase()}</span>
                        <span>•</span>
                        <span className="font-sans font-bold text-purple-600">{customColor.category || 'Custom'}</span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Right: Selected / Best Database Match */}
                <div className="bg-gradient-to-br from-emerald-500/5 via-white to-purple-500/5 rounded-2xl border-2 border-emerald-500/30 p-4 shadow-sm relative overflow-hidden">
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-[10px] font-black uppercase tracking-wider text-emerald-800 bg-emerald-100/70 px-2 py-0.5 rounded-md border border-emerald-300 flex items-center space-x-1">
                      <Sparkles size={11} className="text-emerald-600" />
                      <span>Official Database Match</span>
                    </span>
                    {currentSelection && (
                      <span className="text-[10px] font-black text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200">
                        {currentSelection.similarity}% Similarity {currentSelection.deltaE > 0 ? `(ΔE ${currentSelection.deltaE})` : ''}
                      </span>
                    )}
                  </div>

                  {currentSelection ? (
                    <div className="flex items-center space-x-3.5">
                      {/* Clean flat color swatch */}
                      <div 
                        className="w-16 h-16 rounded-2xl border border-black/10 shrink-0 shadow-sm"
                        style={{ backgroundColor: currentSelection.hex }}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="font-mono text-xs font-black text-emerald-900 truncate">
                          PANTONE® {currentSelection.code}
                        </div>
                        <div className="text-sm font-black text-slate-900 truncate mt-0.5">
                          {currentSelection.name}
                        </div>
                        <div className="flex items-center space-x-2 text-[10px] font-mono text-slate-500 mt-1">
                          <span>{currentSelection.hex.toUpperCase()}</span>
                          <span>•</span>
                          <span className="font-sans font-bold text-emerald-700">{currentSelection.category}</span>
                        </div>
                        <div className="text-[9px] font-bold text-emerald-600 mt-0.5">
                          ✓ No longer custom after applying
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="text-xs text-slate-400 italic py-4 text-center">
                      Select a database candidate below
                    </div>
                  )}
                </div>
              </div>

              {/* Instant 1-Click Best Match Button */}
              {currentSelection && (
                <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-3 flex flex-col sm:flex-row items-center justify-between gap-3">
                  <div className="flex items-center space-x-2 text-xs text-emerald-900 font-semibold">
                    <Check size={16} className="text-emerald-600 shrink-0" />
                    <span>
                      Apply <strong>{currentSelection.name} ({currentSelection.code})</strong> as standard specification.
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleApplySingleMatch(currentSelection)}
                    className="w-full sm:w-auto px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black shadow-sm transition-all cursor-pointer flex items-center justify-center space-x-1.5"
                  >
                    <Sparkles size={14} />
                    <span>Apply Match (No Longer Custom)</span>
                  </button>
                </div>
              )}

              {/* Database Search & Manual Filter */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-black uppercase tracking-wider text-slate-600 flex items-center space-x-1.5">
                    <SlidersHorizontal size={13} className="text-slate-400" />
                    <span>Alternative Database Candidates</span>
                  </span>
                  <span className="text-[10px] font-bold text-slate-400">
                    CIE-Lab Color Distance Engine
                  </span>
                </div>

                {/* Search input to manually find any TCX */}
                <div className="relative">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={manualSearch}
                    onChange={(e) => setManualSearch(e.target.value)}
                    placeholder="Search any specific Pantone name or TCX code in database (e.g. 19-4052, Classic Blue, Forest Green)..."
                    className="w-full pl-9 pr-8 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-800 placeholder-slate-400 focus:outline-hidden focus:border-purple-500 focus:ring-1 focus:ring-purple-500"
                  />
                  {manualSearch && (
                    <button
                      type="button"
                      onClick={() => setManualSearch('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                    >
                      <X size={13} />
                    </button>
                  )}
                </div>

                {/* Candidate Swatch Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2.5 pt-1">
                  {(searchResults.length > 0 ? searchResults : singleMatches).map((candidate, idx) => {
                    const isSelected = currentSelection?.code === candidate.code;

                    return (
                      <div
                        key={`${candidate.code}-${idx}`}
                        onClick={() => setSelectedMatch(candidate)}
                        className={`p-2.5 rounded-xl border transition-all cursor-pointer text-left flex flex-col justify-between group ${
                          isSelected
                            ? 'bg-purple-50/80 border-purple-500 shadow-sm ring-1 ring-purple-500'
                            : 'bg-white border-slate-200 hover:border-slate-300 hover:shadow-3xs'
                        }`}
                      >
                        <div>
                          {/* Flat clean color preview */}
                          <div 
                            className="h-12 w-full rounded-lg border border-black/10 mb-2 transition-transform duration-200"
                            style={{ backgroundColor: candidate.hex }}
                          />
                          <div className="font-mono text-[10.5px] font-bold text-slate-900 truncate">
                            {candidate.code}
                          </div>
                          <div className="text-[11px] font-bold text-slate-800 truncate" title={candidate.name}>
                            {candidate.name}
                          </div>
                          <div className="text-[9.5px] font-mono text-slate-400 truncate mt-0.5">
                            {candidate.hex.toUpperCase()} • {candidate.category}
                          </div>
                        </div>

                        <div className="pt-2 mt-2 border-t border-slate-100 flex items-center justify-between">
                          <span className="text-[9px] font-bold text-emerald-600 bg-emerald-50 px-1.5 py-0.2 rounded">
                            {candidate.similarity}% match
                          </span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleApplySingleMatch(candidate);
                            }}
                            className={`text-[9.5px] font-black px-2 py-0.5 rounded cursor-pointer transition-colors ${
                              isSelected
                                ? 'bg-purple-600 text-white hover:bg-purple-700'
                                : 'bg-slate-100 text-slate-700 group-hover:bg-purple-50 group-hover:text-purple-700'
                            }`}
                          >
                            Match
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Affected Model Catalogue Items */}
              {affectedModels.length > 0 && (
                <div className="p-3 bg-amber-50/70 border border-amber-200 rounded-2xl flex items-start space-x-2.5">
                  <Layers size={16} className="text-amber-600 shrink-0 mt-0.5" />
                  <div className="text-xs text-amber-900 flex-1">
                    <p className="font-bold">
                      Used in {affectedModels.length} Model{affectedModels.length > 1 ? 's' : ''}:
                    </p>
                    <div className="flex flex-wrap gap-1 mt-1">
                      {affectedModels.map(m => (
                        <span key={m.id} className="px-1.5 py-0.5 rounded bg-white border border-amber-200 font-bold text-[10px]">
                          {m.name}
                        </span>
                      ))}
                    </div>
                    {onUpdateCatalogueColors && (
                      <label className="flex items-center space-x-2 mt-2 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={updateModelsCheckbox}
                          onChange={(e) => setUpdateModelsCheckbox(e.target.checked)}
                          className="rounded text-purple-600 focus:ring-purple-500"
                        />
                        <span className="font-semibold text-[11px]">
                          Also synchronize model catalogue color names to the official matched Pantone name
                        </span>
                      </label>
                    )}
                  </div>
                </div>
              )}
            </>
          ) : (
            /* Batch Matching Mode */
            <div className="space-y-4">
              <div className="bg-purple-50 border border-purple-200 rounded-2xl p-3.5 text-xs text-purple-900">
                <p className="font-bold">
                  Batch Match All {allCustomColors.length} Custom Colors to the Official Pantone Database
                </p>
                <p className="text-purple-700 mt-1">
                  The engine automatically finds the closest official Pantone Cotton TCX record for each custom color. Review the matches below and apply all in one click to remove all custom flags.
                </p>
              </div>

              <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden divide-y divide-slate-100 shadow-3xs">
                {allCustomColors.map((color, idx) => {
                  const match = batchSelections[color.name];

                  return (
                    <div key={`${color.name}-${idx}`} className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/50">
                      {/* Left: Custom */}
                      <div className="flex items-center space-x-3 min-w-[200px]">
                        <div 
                          className="w-10 h-10 rounded-xl border border-black/10 shrink-0"
                          style={{ backgroundColor: color.hex }}
                        />
                        <div>
                          <div className="text-xs font-bold text-slate-800">{color.name}</div>
                          <div className="text-[10px] font-mono text-slate-400">{color.hex.toUpperCase()} • Custom</div>
                        </div>
                      </div>

                      <ArrowRight size={16} className="text-slate-300 hidden sm:block shrink-0" />

                      {/* Right: Matched Database */}
                      {match ? (
                        <div className="flex items-center space-x-3 flex-1 justify-end">
                          <div className="text-right">
                            <div className="text-xs font-black text-emerald-900">
                              {match.name}
                            </div>
                            <div className="text-[10px] font-mono font-bold text-slate-500">
                              {match.code} • {match.similarity}% match
                            </div>
                          </div>
                          <div 
                            className="w-10 h-10 rounded-xl border border-black/10 shrink-0"
                            style={{ backgroundColor: match.hex }}
                          />
                        </div>
                      ) : (
                        <span className="text-xs text-slate-400 italic">No match found</span>
                      )}
                    </div>
                  );
                })}
              </div>

              {onUpdateCatalogueColors && (
                <label className="flex items-center space-x-2 p-2 cursor-pointer select-none text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={updateModelsCheckbox}
                    onChange={(e) => setUpdateModelsCheckbox(e.target.checked)}
                    className="rounded text-purple-600 focus:ring-purple-500"
                  />
                  <span className="font-semibold">
                    Also synchronize model catalogue color references to the matched official names
                  </span>
                </label>
              )}
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="p-4 bg-white border-t border-slate-200 flex items-center justify-between shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
          >
            Cancel
          </button>

          {isBatchMode ? (
            <button
              type="button"
              onClick={handleApplyBatchMatches}
              className="px-5 py-2.5 bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-xs font-black shadow-md transition-all cursor-pointer flex items-center space-x-2"
            >
              <Sparkles size={14} />
              <span>Match All with Database (No Longer Custom)</span>
            </button>
          ) : currentSelection ? (
            <button
              type="button"
              onClick={() => handleApplySingleMatch(currentSelection)}
              className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black shadow-md transition-all cursor-pointer flex items-center space-x-2"
            >
              <Check size={14} />
              <span>Confirm & Apply Official TCX</span>
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
