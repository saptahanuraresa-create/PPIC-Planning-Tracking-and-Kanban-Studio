import React, { useEffect, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase';
import {
  ParsedPublicFgEtaData,
  parsePublicFgEtaDoc,
  savePublicFgEtaLocalCache,
  loadPublicFgEtaLocalCache,
} from '../utils/publicFgEta';
import { buildFirestoreErrorInfo, OperationType } from '../utils/firestoreErrors';
import { FGETABoard } from './FGETABoard';
import { APP_LOGO } from '../constants/logo';
import {
  LogIn,
  RefreshCw,
  TrainFront,
  Clock,
  ShieldCheck,
  ArrowLeft,
} from 'lucide-react';

interface PublicFGETAViewProps {
  onBackToLogin: () => void;
}

export default function PublicFGETAView({ onBackToLogin }: PublicFGETAViewProps) {
  const [data, setData] = useState<ParsedPublicFgEtaData | null>(() => loadPublicFgEtaLocalCache());
  const [isLoading, setIsLoading] = useState<boolean>(() => !loadPublicFgEtaLocalCache());
  const [isSyncing, setIsSyncing] = useState<boolean>(true);
  const [hasMissingDoc, setHasMissingDoc] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setIsSyncing(true);
    const path = 'public_fg_eta/default';
    const docRef = doc(db, 'public_fg_eta', 'default');

    const unsubscribe = onSnapshot(
      docRef,
      (docSnap) => {
        setIsLoading(false);
        setIsSyncing(false);

        if (!docSnap.exists()) {
          if (!(docSnap as any).metadata?.fromCache) {
            setHasMissingDoc(true);
          }
          return;
        }

        setHasMissingDoc(false);
        setErrorMsg(null);
        const raw = docSnap.data() as Record<string, any>;
        savePublicFgEtaLocalCache(raw);
        const parsed = parsePublicFgEtaDoc(raw);
        if (parsed) {
          setData(parsed);
        }
      },
      (err) => {
        setIsLoading(false);
        setIsSyncing(false);
        const errInfo = buildFirestoreErrorInfo(err, OperationType.GET, path);
        console.warn('[PublicFGETAView] Firestore listener error:', JSON.stringify(errInfo));
        const cached = loadPublicFgEtaLocalCache();
        if (cached) {
          setData(cached);
        } else {
          setErrorMsg('Unable to connect to live FG ETA feed right now.');
        }
      }
    );

    return () => unsubscribe();
  }, []);

  const formattedUpdatedAt = React.useMemo(() => {
    if (!data?.updatedAt) return '';
    try {
      const d = new Date(data.updatedAt);
      if (isNaN(d.getTime())) return '';
      return d.toLocaleString([], {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return '';
    }
  }, [data?.updatedAt]);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800 flex flex-col font-sans selection:bg-indigo-100 antialiased text-xs">
      {/* Public Top Bar */}
      <header className="bg-white text-slate-900 border-b border-slate-200 sticky top-0 z-30 shadow-xs">
        <div className="max-w-[1650px] mx-auto px-4 sm:px-6 lg:px-8 py-3 flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center space-x-3 min-w-0">
            <img
              src={APP_LOGO}
              alt="Indogarment Sugih Artha Logo"
              className="h-9 w-9 rounded-xl object-contain bg-white p-0.5 border border-slate-200 shadow-2xs shrink-0"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="font-extrabold text-sm sm:text-base tracking-tight text-slate-900 truncate">
                  ISA Schedule Monitoring
                </h1>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 text-[9.5px] font-black uppercase tracking-wider shrink-0">
                  <TrainFront size={10} className="stroke-[2.5]" />
                  <span>Live FG ETA</span>
                </span>
              </div>
              <p className="text-[10.5px] text-slate-400 font-medium truncate">
                Public Read-Only Finished Goods Arrival Board
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {/* Live Sync Status */}
            <div className="hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-100/90 border border-slate-200/80 text-[10px] font-bold text-slate-600">
              {isSyncing ? (
                <>
                  <RefreshCw size={11} className="animate-spin text-indigo-600" />
                  <span>Syncing...</span>
                </>
              ) : (
                <>
                  <span className="relative flex h-1.5 w-1.5">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                    <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-emerald-500"></span>
                  </span>
                  <span>Live Feed</span>
                  {formattedUpdatedAt && (
                    <span className="text-slate-400 font-mono text-[9.5px] flex items-center gap-1 border-l border-slate-300 pl-1.5 ml-0.5">
                      <Clock size={10} />
                      {formattedUpdatedAt}
                    </span>
                  )}
                </>
              )}
            </div>

            {/* Sign In Button */}
            <button
              type="button"
              onClick={onBackToLogin}
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-black text-[11px] uppercase tracking-wider transition-all cursor-pointer shadow-xs"
            >
              <LogIn size={12} className="stroke-[2.5]" />
              <span>Sign In</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-[1650px] w-full mx-auto px-3 sm:px-6 lg:px-8 py-4 sm:py-6">
        {isLoading ? (
          <div className="bg-white rounded-3xl border border-slate-200 p-16 flex flex-col items-center justify-center space-y-3 shadow-xs">
            <div className="h-9 w-9 border-4 border-indigo-600 border-t-transparent rounded-full animate-spin" />
            <span className="text-slate-500 font-bold text-[11px] uppercase tracking-wider animate-pulse">
              Loading Live FG ETA Board...
            </span>
          </div>
        ) : data ? (
          <FGETABoard
            orders={data.orders}
            processes={data.processes}
            offDays={data.offDays}
            ovtDays={data.ovtDays}
            ovtConfigs={data.ovtConfigs}
            modelLeadTimes={data.modelLeadTimes}
            modelCatalogue={data.modelCatalogue}
            availableLines={data.availableLines.length > 0 ? data.availableLines : ['Line 1', 'Line 2', 'Line 3']}
            selectedMonthFilter="All"
            isReadOnly={true}
            isAdmin={false}
            isPublicView={true}
          />
        ) : (
          <div className="bg-white rounded-3xl border border-slate-200 p-10 sm:p-14 max-w-xl mx-auto mt-8 text-center shadow-sm space-y-4">
            <div className="h-14 w-14 rounded-2xl bg-indigo-50 border border-indigo-100 text-indigo-600 flex items-center justify-center mx-auto">
              <TrainFront size={26} />
            </div>
            <h2 className="text-base font-black text-slate-900">
              {hasMissingDoc
                ? 'Public FG ETA Feed Awaiting Initial Sync'
                : 'FG ETA Feed Unavailable'}
            </h2>
            <p className="text-xs text-slate-500 leading-relaxed max-w-md mx-auto">
              {hasMissingDoc
                ? 'An authorized editor or administrator needs to open and sync the production board once to publish the live public FG ETA schedule.'
                : errorMsg || 'Unable to load the live FG ETA feed at the moment.'}
            </p>
            <div className="pt-2 flex items-center justify-center gap-2.5 flex-wrap">
              <button
                type="button"
                onClick={onBackToLogin}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-black text-[11px] uppercase tracking-wider shadow-sm cursor-pointer transition-all"
              >
                <ArrowLeft size={13} />
                <span>Sign In to Sync / Open Full App</span>
              </button>
            </div>
            <div className="pt-3 border-t border-slate-100 flex items-center justify-center gap-1.5 text-[10px] text-slate-400 font-semibold">
              <ShieldCheck size={12} className="text-emerald-500" />
              <span>Only active Sewing &amp; Finish Good ETA schedules are exposed on this public view.</span>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
