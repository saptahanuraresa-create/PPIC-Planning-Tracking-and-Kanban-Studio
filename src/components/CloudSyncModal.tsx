import React, { useState, useEffect } from 'react';
import { 
  Cloud, 
  HardDrive, 
  RefreshCw, 
  X, 
  CheckCircle2, 
  AlertTriangle, 
  Download, 
  FileSpreadsheet, 
  ShieldCheck, 
  Info,
  Database,
  Activity,
  FileText
} from 'lucide-react';
import { ProductionOrder, Board } from '../types';
import { 
  downloadFirebaseWriteLogsJson, 
  downloadFirebaseWriteLogsTxt, 
  getFirebaseWriteStats,
  subscribeToFirebaseWriteLogs 
} from '../utils/firestoreLogger';
import { useEscapeKey } from '../hooks/useEscapeKey';

interface CloudSyncModalProps {
  isOpen: boolean;
  onClose: () => void;
  isQuotaExceeded: boolean;
  isTestingConnection: boolean;
  onSyncToCloud: () => Promise<void>;
  onPurgeSecondaryBoards?: () => Promise<void>;
  onExportExcel: () => void;
  onOpenWriteLogs?: () => void;
  orders: ProductionOrder[];
  boards: Board[];
  activeBoardId: string;
  isReadOnly?: boolean;
}

export const CloudSyncModal: React.FC<CloudSyncModalProps> = ({
  isOpen,
  onClose,
  isQuotaExceeded,
  isTestingConnection,
  onSyncToCloud,
  onPurgeSecondaryBoards,
  onExportExcel,
  onOpenWriteLogs,
  orders,
  boards,
  activeBoardId,
  isReadOnly = false
}) => {
  const [stats, setStats] = useState(getFirebaseWriteStats());

  useEffect(() => {
    if (!isOpen) return;
    setStats(getFirebaseWriteStats());
    const unsub = subscribeToFirebaseWriteLogs(() => {
      setStats(getFirebaseWriteStats());
    });
    return () => unsub();
  }, [isOpen]);

  useEscapeKey(onClose, isOpen);

  if (!isOpen) return null;

  const activeBoard = boards.find(b => b.id === activeBoardId) || boards[0];

  const handleExportJsonBackup = () => {
    const backupData = {
      exportedAt: new Date().toISOString(),
      appName: "ISA Schedule Monitoring",
      activeBoardId,
      boards,
      ordersCount: orders.length
    };
    const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(backupData, null, 2));
    const downloadAnchor = document.createElement('a');
    downloadAnchor.setAttribute("href", dataStr);
    downloadAnchor.setAttribute("download", `isa_kanban_backup_${new Date().toISOString().split('T')[0]}.json`);
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div 
        className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-xl overflow-hidden flex flex-col max-h-[90vh] animate-in zoom-in-95 duration-200 text-slate-800"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className={`p-5 border-b flex items-center justify-between shrink-0 ${
          isQuotaExceeded 
            ? 'bg-amber-50/70 border-amber-100' 
            : 'bg-emerald-50/70 border-emerald-100'
        }`}>
          <div className="flex items-center space-x-3">
            <div className={`p-2.5 rounded-xl border ${
              isQuotaExceeded 
                ? 'bg-amber-100 text-amber-800 border-amber-200' 
                : 'bg-emerald-100 text-emerald-800 border-emerald-200'
            }`}>
              {isQuotaExceeded ? <HardDrive size={20} className="stroke-[2.5]" /> : <Cloud size={20} className="stroke-[2.5]" />}
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <h3 className="font-extrabold text-sm sm:text-base text-slate-900">
                  {isQuotaExceeded ? 'Local Storage Mode Active' : 'Cloud Synchronization Active'}
                </h3>
                <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full border ${
                  isQuotaExceeded 
                    ? 'bg-amber-100 text-amber-900 border-amber-300' 
                    : 'bg-emerald-100 text-emerald-900 border-emerald-300'
                }`}>
                  {isQuotaExceeded ? 'Local Storage' : 'Live Cloud Sync'}
                </span>
              </div>
              <p className="text-[11px] text-slate-500 font-medium mt-0.5">
                {isQuotaExceeded 
                  ? 'Data is actively preserved on this device' 
                  : 'Connected to Google Cloud Firestore database'}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {/* Body Content */}
        <div className="p-6 space-y-5 overflow-y-auto flex-1 min-h-0 text-xs">
          
          {/* Status Box */}
          <div className={`p-4 rounded-xl border flex flex-col space-y-3 ${
            isQuotaExceeded 
              ? 'bg-amber-50/50 border-amber-200 text-amber-950' 
              : 'bg-emerald-50/50 border-emerald-200 text-emerald-950'
          }`}>
            <div className="flex items-start space-x-3">
              {isQuotaExceeded ? (
                <AlertTriangle size={18} className="text-amber-600 shrink-0 mt-0.5" />
              ) : (
                <CheckCircle2 size={18} className="text-emerald-600 shrink-0 mt-0.5" />
              )}
              <div className="space-y-1 leading-relaxed">
                <p className="font-bold text-xs">
                  {isQuotaExceeded 
                    ? 'Why are my changes being stored locally?' 
                    : 'Your board is synced with Google Cloud'}
                </p>
                <p className="text-[11px] opacity-90">
                  {isQuotaExceeded 
                    ? 'Google Cloud Firestore free tier daily write limit (20,000 writes/day) was reached for today. To ensure you never encounter errors or lose work, ISA automatically switched to resilient Local Storage Mode.'
                    : 'All order positions, line assignments, custom calendar months, and status transitions are saving directly to Firestore in real-time.'}
                </p>
              </div>
            </div>

            <div className="pt-2 border-t border-amber-200/60 flex items-center space-x-2 text-[11px] font-semibold text-amber-900">
              <ShieldCheck size={15} className="text-emerald-600 shrink-0" />
              <span>Your data is 100% safe in your browser's persistent storage.</span>
            </div>
          </div>

          {/* Diagnostic Metrics */}
          <div className="grid grid-cols-2 gap-3">
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl">
              <span className="text-[10px] text-slate-500 font-bold uppercase tracking-wider block">Stored Orders</span>
              <span className="text-lg font-black text-slate-900">{orders.length}</span>
              <span className="text-[10px] text-slate-500 block mt-0.5">Active across all lines</span>
            </div>
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl">
              <span className="text-[10px] text-slate-500 font-bold uppercase tracking-wider block">Active Kanban Board</span>
              <span className="text-lg font-black text-slate-900 truncate block">{activeBoard?.name || 'Main Board'}</span>
              <span className="text-[10px] text-slate-500 block mt-0.5">Board ID: {activeBoardId}</span>
            </div>
          </div>

          {/* Cloud Database Info - Admin Only */}
          {!isReadOnly && (
            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center space-x-2 text-slate-700 font-bold text-xs">
                  <Database size={14} className="text-indigo-600" />
                  <span>Google Firebase Firestore Details</span>
                </div>
                <span className="text-[9px] font-extrabold px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-150">
                  ai-studio-3ff468a2-0020-45b8-a854-a92e58653b1f
                </span>
              </div>
              <p className="text-[11px] text-slate-600 leading-relaxed">
                When Google's free write quota resets (daily at midnight US Pacific Time), you can click <strong>"Sync Local Changes to Cloud"</strong> below to push all your local orders and edits up to the cloud.
              </p>
            </div>
          )}

          {/* Actions */}
          <div className="space-y-2.5 pt-2">
            {!isReadOnly && (
              <>
                <button
                  onClick={onSyncToCloud}
                  disabled={isTestingConnection}
                  className="w-full py-2.5 px-4 rounded-xl font-bold text-xs text-white bg-indigo-600 hover:bg-indigo-700 active:scale-98 transition-all flex items-center justify-center space-x-2 shadow-xs cursor-pointer disabled:opacity-50"
                >
                  {isTestingConnection ? (
                    <>
                      <RefreshCw size={14} className="animate-spin" />
                      <span>Testing Connection & Syncing to Cloud...</span>
                    </>
                  ) : (
                    <>
                      <Cloud size={14} />
                      <span>Sync Local Changes to Cloud Now</span>
                    </>
                  )}
                </button>

                {onPurgeSecondaryBoards && (
                  <button
                    onClick={onPurgeSecondaryBoards}
                    disabled={isTestingConnection}
                    className="w-full py-2 px-3 rounded-xl font-semibold text-[11px] text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200/70 border border-slate-200 transition-all flex items-center justify-center space-x-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Database size={13} className="text-slate-500" />
                    <span>Verify & Purge Stray Boards from Cloud</span>
                  </button>
                )}
              </>
            )}

            {/* Firebase Write Activity & Diagnostics Card - Admin / Editor Only */}
            {!isReadOnly && (
              <div className="p-3.5 bg-slate-900 text-white rounded-xl border border-slate-800 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center space-x-2">
                    <Activity size={15} className="text-indigo-400 animate-pulse" />
                    <span className="font-extrabold text-xs text-white">Firebase Write Activity Audit</span>
                  </div>
                  <div className="flex items-center space-x-1.5 text-[9px] font-mono">
                    <span className="bg-slate-800 px-2 py-0.5 rounded text-emerald-400 border border-slate-700">
                      {stats.totalSuccess} written
                    </span>
                    {stats.totalThrottled > 0 && (
                      <span className="bg-slate-800 px-2 py-0.5 rounded text-amber-400 border border-slate-700">
                        {stats.totalThrottled} throttled
                      </span>
                    )}
                    {stats.totalErrors > 0 && (
                      <span className="bg-slate-800 px-2 py-0.5 rounded text-rose-400 border border-slate-700">
                        {stats.totalErrors} errors
                      </span>
                    )}
                  </div>
                </div>

                <p className="text-[11px] text-slate-300 leading-snug">
                  Every Firestore network call, duplicate skip, and throttle delay is logged with exact payload size and call stack. Download this file to diagnose write volume.
                </p>

                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    onClick={downloadFirebaseWriteLogsJson}
                    className="py-2 px-3 rounded-lg font-bold text-[11px] text-white bg-indigo-600 hover:bg-indigo-500 transition-colors flex items-center justify-center space-x-1.5 cursor-pointer shadow-3xs"
                    title="Download full JSON file of all Firebase writes"
                  >
                    <Download size={13} />
                    <span>Download Log (.JSON)</span>
                  </button>

                  {onOpenWriteLogs && (
                    <button
                      onClick={() => {
                        onClose();
                        onOpenWriteLogs();
                      }}
                      className="py-2 px-3 rounded-lg font-bold text-[11px] text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 transition-colors flex items-center justify-center space-x-1.5 cursor-pointer"
                      title="View live log stream"
                    >
                      <Activity size={13} className="text-indigo-400" />
                      <span>View Live Audit Stream</span>
                    </button>
                  )}
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5">
              <button
                onClick={handleExportJsonBackup}
                className="py-2 px-3 rounded-xl font-bold text-[11px] text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 hover:border-slate-300 transition-colors flex items-center justify-center space-x-1.5 cursor-pointer shadow-3xs"
              >
                <Download size={13} className="text-slate-600" />
                <span>Export JSON Backup</span>
              </button>

              <button
                onClick={onExportExcel}
                className="py-2 px-3 rounded-xl font-bold text-[11px] text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 transition-colors flex items-center justify-center space-x-1.5 cursor-pointer shadow-3xs"
              >
                <FileSpreadsheet size={13} className="text-emerald-700" />
                <span>Export Orders (Excel)</span>
              </button>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="p-4 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-[11px] text-slate-500 shrink-0">
          <div className="flex items-center space-x-1.5">
            <Info size={13} className="text-slate-400" />
            <span>Local changes are automatically preserved even if you close the browser.</span>
          </div>
          <button
            onClick={onClose}
            className="px-3 py-1 bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 font-bold rounded-lg transition-colors cursor-pointer text-xs"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
