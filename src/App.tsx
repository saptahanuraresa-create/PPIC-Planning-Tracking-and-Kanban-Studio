import React, { useState, useEffect, useRef, useCallback } from 'react';
import { ProductionOrder, ProductionStatus, SyncLog, Board, Checkpoint, UserProfile, UserRole, ModelLeadTimesMap, ModelCatalogueItem, MaterialItem, OvertimeDayConfig, OvertimeConfigsMap, DailyConclusionsMap, DailyConclusionRecord, PantoneColorSpec, DeletedOrderRecord } from './types';
import { INITIAL_ORDERS, MOCK_EXCEL_CSV_STRING } from './mockData';
import { exportOrdersToExcel, downloadExcelTemplate, exportCalendarToExcel, exportPlanVsActualFGReport, exportPlanVsActualComprehensiveReport } from './utils/excel';
import { calculateStageDueDates, formatLocalDate, parseLocalDate, isIndonesianBusinessDay, getAdjustedDueDate, getActualDateFromHistory, getOrderDisplayReason, countWorkingDaysDifference, isCantDeliver, isOrderDelivered } from './utils/dateHelper';
import { generateModelPONumber, getEffectiveOrderTags, getModelTags, isCmtOrder, isCmtTag, isPartialFiftyPercentOrder, migrateNurrahOrder, normalizeNurrahModelName } from './utils/modelHelper';
import { buildFactoryDailySnapshot, FACTORY_CONCLUSION_SNAPSHOT_VERSION } from './utils/factoryConditionHelper';
import { getCustomPantoneOverrides, hydrateCustomPantoneOverrides } from './utils/pantoneHelper';
import { buildPublicFgEtaPayload, computePublicFgEtaPayloadHash } from './utils/publicFgEta';
import { getBOMFingerprint } from './utils/bomHelper';
import { buildFirestoreErrorInfo, OperationType } from './utils/firestoreErrors';
import { collection, onSnapshot, doc, setDoc, deleteDoc, getDoc, updateDoc, getDocs } from 'firebase/firestore';
import { db, auth } from './firebase';
import LZString from 'lz-string';
import { 
  getArchiveCutoffMonth, 
  fetchArchivedOrdersForMonth, 
  fetchAllArchivedMonths, 
  runAutomaticArchiving,
  computeArchiveMonthCounts
} from './utils/archiveHelper';
import { 
  shouldTriggerDailyAutoBackup, 
  generateDailyAutoBackup 
} from './utils/autoBackupHelper';
import {
  SUPPORTED_BOARD_SCHEMA_VERSION,
  DAILY_AUTO_BACKUP_DOC_ID,
  decodeLegacyCheckpointsFromBoardData,
  listBackups,
  saveBackup,
  deleteBackup,
  importBackups,
  downloadRawBoardBackupJson,
  migrateLegacyCheckpointsToSubcollection,
  pruneExcessBackups,
  resetBackupsLoaded
} from './utils/backupStore';
import { 
  reconcileBoardData, 
  getBoardActualStageStats, 
  getOrderLatestActualStageTimestamp,
  isCloudRollback
} from './utils/syncHelper';
import { 
  signInWithEmailAndPassword, 
  createUserWithEmailAndPassword, 
  signInWithPopup, 
  GoogleAuthProvider, 
  signOut, 
  onAuthStateChanged, 
  updateProfile 
} from 'firebase/auth';

// Components
import StatsDashboard from './components/StatsDashboard';
import OrderCard from './components/OrderCard';
import DashboardSummary from './components/DashboardSummary';
import LoginScreen from './components/LoginScreen';
import PublicFGETAView from './components/PublicFGETAView';
import { YearMonthPicker } from './components/YearMonthPicker';
import BuyerFilterSelect, { ALL_BUYERS_VALUE, getUniqueBuyers, hasOrdersWithoutBuyer, matchesBuyerFilter } from './components/BuyerFilterSelect';
import { ErrorBoundary } from './components/ErrorBoundary';
import { INITIAL_DEFAULT_CATALOGUE } from './mockData';
import { translate, getStoredLangMode, saveLangMode, LanguageMode } from './utils/codex';
import { APP_LOGO } from './constants/logo';
import { CloudSyncModal } from './components/CloudSyncModal';
import { FirebaseWriteLogModal } from './components/FirebaseWriteLogModal';
import FGETARunningTicker from './components/FGETARunningTicker';
import ConfirmDialog, { ConfirmDialogVariant } from './components/ConfirmDialog';
import { useEscapeKey } from './hooks/useEscapeKey';
import { 
  logFirebaseWriteStart, 
  logFirebaseWriteSuccess, 
  logFirebaseWriteError, 
  logFirebaseWriteThrottled, 
  logFirebaseWriteSkipped, 
  getFirebaseWriteStats, 
  subscribeToFirebaseWriteLogs,
  downloadFirebaseWriteLogsJson,
  computeStep0BoardBreakdown,
  Step0BoardBreakdown
} from './utils/firestoreLogger';

// Lazy-loaded heavy components & modals for ultra-fast initial page load
const ImportDialog = React.lazy(() => import('./components/ImportDialog'));
const OrderFormModal = React.lazy(() => import('./components/OrderFormModal'));
const LifecycleReport = React.lazy(() => import('./components/LifecycleReport'));
const ProductionCalendar = React.lazy(() => import('./components/ProductionCalendar'));
const CheckpointModal = React.lazy(() => import('./components/CheckpointModal'));
const DeletedOrdersModal = React.lazy(() => import('./components/DeletedOrdersModal'));
const StylizedReportModal = React.lazy(() => import('./components/StylizedReportModal'));
const StylizedCalendarReportModal = React.lazy(() => import('./components/StylizedCalendarReportModal'));
const PlannedVsActualQtyReportModal = React.lazy(() => import('./components/PlannedVsActualQtyReportModal'));
const FabricUsageReportModal = React.lazy(() => import('./components/FabricUsageReportModal'));
const AnalysisReportModal = React.lazy(() => import('./components/AnalysisReportModal'));
const LinePerformanceReportModal = React.lazy(() => import('./components/LinePerformanceReportModal'));
const DailyTodayReportModal = React.lazy(() => import('./components/DailyTodayReportModal'));
const AnnualReportModal = React.lazy(() => import('./components/AnnualReportModal'));
const UpdateLogModal = React.lazy(() => import('./components/UpdateLogModal'));
const UserManagementModal = React.lazy(() => import('./components/UserManagementModal'));
const ModelLeadTimeModal = React.lazy(() => import('./components/ModelLeadTimeModal'));
const ModelCatalogue = React.lazy(() => import('./components/ModelCatalogue'));
const ModelOrderTrendMatrix = React.lazy(() => import('./components/ModelOrderTrendMatrix'));
const OrderMiniDetailModal = React.lazy(() => import('./components/OrderMiniDetailModal'));
const FGETABoard = React.lazy(() => import('./components/FGETABoard').then(m => ({ default: m.FGETABoard })));
const FactoryConclusionView = React.lazy(() => import('./components/FactoryConclusionView'));
const GlobalOrderSearchModal = React.lazy(() => import('./components/GlobalOrderSearchModal'));
const TelegramBridgeModal = React.lazy(() => import('./components/TelegramBridgeModal'));
const WhatsAppAlertsModal = React.lazy(() => import('./components/WhatsAppAlertsModal'));
import { useTelegramBridge, TelegramOrderMutationInput, TelegramOrderMutationResult } from './hooks/useTelegramBridge';
import { useWhatsAppAlerts } from './hooks/useWhatsAppAlerts';

// Icons
import { 
  Plus, 
  Activity,
  BarChart3, 
  Search, 
  FileSpreadsheet, 
  RotateCcw, 
  Settings, 
  Scissors, 
  Layers, 
  Rows3,
  CheckCircle2, 
  HelpCircle, 
  Briefcase, 
  Sparkles, 
  Database, 
  ArrowRightLeft,
  ArrowUpDown,
  ChevronRight,
  ChevronLeft,
  ChevronDown,
  ChevronUp,
  Minimize2,
  Maximize2,
  Trash2,
  Info,
  LayoutGrid,
  TrendingUp,
  Lock,
  Calendar,
  History,
  Pencil,
  LogOut,
  Menu,
  X,
  Sliders,
  BookOpen,
  Globe,
  Copy,
  Cloud,
  RefreshCw,
  HardDrive,
  Save,
  Check,
  TrainFront,
  Compass,
  ScrollText,
  Send,
  MessageCircle
} from 'lucide-react';

const getProcessStyle = (name: string, index: number) => {
  const norm = name.toLowerCase();
  if (norm.includes('start')) {
    return {
      icon: <Sparkles size={14} className="stroke-[2.2]" />,
      bgBadge: 'bg-slate-100 border-slate-200/80',
      textColor: 'text-slate-700'
    };
  } else if (norm.includes('cut')) {
    return {
      icon: <Scissors size={14} className="stroke-[2.2]" />,
      bgBadge: 'bg-blue-50 border-blue-200/80',
      textColor: 'text-blue-600'
    };
  } else if (norm.includes('sew')) {
    return {
      icon: <Layers size={14} className="stroke-[2.2]" />,
      bgBadge: 'bg-orange-50 border-orange-200/80',
      textColor: 'text-orange-600'
    };
  } else if (norm.includes('finish') || norm.includes('good') || norm.includes('completed') || norm.includes('done') || norm.includes('fg')) {
    return {
      icon: <CheckCircle2 size={14} className="stroke-[2.2]" />,
      bgBadge: 'bg-emerald-50 border-emerald-200/80',
      textColor: 'text-emerald-600'
    };
  } else {
    const colors = [
      { textColor: 'text-slate-600', bgBadge: 'bg-slate-50 border-slate-200' },
      { textColor: 'text-blue-600', bgBadge: 'bg-blue-50 border-blue-200' },
      { textColor: 'text-orange-600', bgBadge: 'bg-orange-50 border-orange-200' },
      { textColor: 'text-emerald-600', bgBadge: 'bg-emerald-50 border-emerald-200' }
    ];
    const style = colors[index % colors.length] || colors[0];
    return {
      icon: <Sparkles size={14} className="stroke-[2.2]" />,
      bgBadge: style.bgBadge,
      textColor: style.textColor
    };
  }
};

const getLineTheme = (lineName: string) => {
  const norm = lineName.toLowerCase();
  if (norm.includes('1')) {
    return {
      dotColor: 'bg-sky-500',
      ringColor: 'ring-sky-100',
      headerBg: 'bg-gradient-to-r from-sky-50/90 via-sky-50/40 to-white',
      border: 'border-sky-200/80',
      badgeBg: 'bg-sky-50',
      badgeText: 'text-sky-700',
      badgeBorder: 'border-sky-200',
    };
  }
  if (norm.includes('2')) {
    return {
      dotColor: 'bg-purple-600',
      ringColor: 'ring-purple-100',
      headerBg: 'bg-gradient-to-r from-purple-50/90 via-purple-50/40 to-white',
      border: 'border-purple-200/80',
      badgeBg: 'bg-purple-50',
      badgeText: 'text-purple-700',
      badgeBorder: 'border-purple-200',
    };
  }
  if (norm.includes('3')) {
    return {
      dotColor: 'bg-amber-500',
      ringColor: 'ring-amber-100',
      headerBg: 'bg-gradient-to-r from-amber-50/90 via-amber-50/40 to-white',
      border: 'border-amber-200/80',
      badgeBg: 'bg-amber-50',
      badgeText: 'text-amber-800',
      badgeBorder: 'border-amber-200',
    };
  }
  if (norm.includes('4')) {
    return {
      dotColor: 'bg-emerald-500',
      ringColor: 'ring-emerald-100',
      headerBg: 'bg-gradient-to-r from-emerald-50/90 via-emerald-50/40 to-white',
      border: 'border-emerald-200/80',
      badgeBg: 'bg-emerald-50',
      badgeText: 'text-emerald-700',
      badgeBorder: 'border-emerald-200',
    };
  }
  if (norm.includes('5')) {
    return {
      dotColor: 'bg-rose-500',
      ringColor: 'ring-rose-100',
      headerBg: 'bg-gradient-to-r from-rose-50/90 via-rose-50/40 to-white',
      border: 'border-rose-200/80',
      badgeBg: 'bg-rose-50',
      badgeText: 'text-rose-700',
      badgeBorder: 'border-rose-200',
    };
  }
  return {
    dotColor: 'bg-indigo-600',
    ringColor: 'ring-indigo-100',
    headerBg: 'bg-gradient-to-r from-indigo-50/90 via-indigo-50/40 to-white',
    border: 'border-indigo-200/80',
    badgeBg: 'bg-indigo-50',
    badgeText: 'text-indigo-700',
    badgeBorder: 'border-indigo-200',
  };
};

const getActualStageDate = (order: ProductionOrder, stageName: string): string => {
  const norm = stageName.toLowerCase();
  
  // 1. Direct field mappings for standard stages
  if (norm.includes('cut')) {
    if (isCmtOrder(order)) return '';
    if (order.actualCuttingStart) return order.actualCuttingStart;
  } else if (norm.includes('sew')) {
    if (order.actualSewingStart) return order.actualSewingStart;
  } else if (norm.includes('finish') || norm.includes('good') || norm.includes('fg')) {
    if (order.actualFGFinishDate) return order.actualFGFinishDate;
  }

  // 2. Scan history entries for transition into this stage
  const historyEntry = (order.history || []).find(h => (h.toStatus || '').toLowerCase() === norm);
  if (historyEntry) {
    return historyEntry.timestamp;
  }

  // 3. Fallbacks
  if (norm.includes('cut')) {
    return order.startDate || '';
  } else if (norm.includes('finish') || norm.includes('good') || norm.includes('fg')) {
    return order.dueDate || '';
  }
  
  return order.startDate || order.dueDate || '';
};

function AddStageColumnCard({ onAddProcess }: { onAddProcess: (name: string) => void }) {
  const [isAdding, setIsAdding] = useState(false);
  const [val, setVal] = useState('');

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (val.trim()) {
      onAddProcess(val);
      setVal('');
      setIsAdding(false);
    }
  };

  if (isAdding) {
    return (
      <form 
        onSubmit={submit}
        className="w-full lg:w-[calc((100%-3.75rem)/4)] lg:min-w-[260px] shrink-0 bg-white rounded-3xl border-2 border-indigo-500 p-5 flex flex-col space-y-4 min-h-[160px] shadow-xs animate-fade-in"
      >
        <span className="text-[10px] font-bold text-indigo-600 uppercase tracking-wider block">Add Process Stage</span>
        <div>
          <input
            type="text"
            className="w-full px-3 py-2 text-xs font-bold bg-slate-50 border border-slate-200 focus:bg-white focus:border-indigo-500 focus:outline-hidden rounded-xl text-slate-800"
            placeholder="e.g. Ironing, Quality Control"
            autoFocus
            value={val}
            onChange={(e) => setVal(e.target.value)}
          />
        </div>
        <div className="flex items-center space-x-2">
          <button
            type="submit"
            className="flex-1 py-2 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl cursor-pointer transition-colors"
          >
            Add Stage
          </button>
          <button
            type="button"
            onClick={() => setIsAdding(false)}
            className="px-3 py-2 text-xs font-bold text-slate-500 hover:text-slate-700 bg-slate-50 hover:bg-slate-100 rounded-xl cursor-pointer transition-colors"
          >
            Cancel
          </button>
        </div>
      </form>
    );
  }

  return (
    <button
      onClick={() => setIsAdding(true)}
      className="w-full lg:w-[calc((100%-3.75rem)/4)] lg:min-w-[260px] shrink-0 h-[110px] border-2 border-dashed border-slate-300 hover:border-indigo-400 bg-slate-100/30 hover:bg-indigo-50/20 rounded-3xl p-5 flex items-center justify-center space-x-2 text-slate-400 hover:text-indigo-600 transition-all cursor-pointer group"
    >
      <Plus size={15} className="stroke-[2.5] transform group-hover:rotate-90 transition-transform" />
      <span className="font-extrabold text-[11px] tracking-wide uppercase">Add Process Stage</span>
    </button>
  );
}

function getParameterFromUrl(name: string): string | null {
  try {
    // 1. Try URLSearchParams on hash first (completely avoids 431 Request Header Field limits)
    const hash = window.location.hash;
    if (hash) {
      const hashClean = hash.startsWith('#') ? hash.slice(1) : hash;
      const hashParams = new URLSearchParams(hashClean);
      const val = hashParams.get(name);
      if (val) return val;
    }

    // 2. Try standard window.location.search
    const searchParams = new URLSearchParams(window.location.search);
    const val = searchParams.get(name);
    if (val) return val;
  } catch (e) {
    console.warn("Failed to retrieve URL parameter: ", name, e);
  }
  return null;
}

// Strict Global Rate Limiter & Circuit Breaker (Module-Level to survive component re-renders)
let globalWriteTimestamps: number[] = [];
let globalLastSavedHash: string = '';
let globalLastWrittenPublicFgEtaHash: string | null = null;
let globalPendingSaveTimeout: any = null;
let globalIsWriting = false;
let globalLastWriteFinished = 0;
let globalPendingBoardToSave: Partial<Board> | null = null;
let globalUnsavedChangesCount = 0;

// Sync bookkeeping persisted on this device:
//  - last cloud revision we have seen (detects the cloud being rolled back to an older copy)
//  - order ids the cloud held at our last confirmed sync (stops deleted/archived orders being resurrected)
const REVISION_KEY = 'po_kanban_last_revision';
const KNOWN_IDS_KEY = 'po_kanban_known_order_ids';

const readLastSeenRevision = (): number => {
  try { return Number(localStorage.getItem(REVISION_KEY)) || 0; } catch (e) { return 0; }
};
const saveLastSeenRevision = (rev: number) => {
  try {
    if (rev > readLastSeenRevision()) localStorage.setItem(REVISION_KEY, String(rev));
  } catch (e) {}
};
const readKnownIds = (): Set<string> | undefined => {
  try {
    const raw = localStorage.getItem(KNOWN_IDS_KEY);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set<string>(parsed) : undefined;
  } catch (e) { return undefined; }
};
const saveKnownIds = (ids: string[]) => {
  try { localStorage.setItem(KNOWN_IDS_KEY, JSON.stringify(ids)); } catch (e) {}
};

// Stamps an order as explicitly edited on this device. syncHelper.compareOrdersByActualStage uses
// `updatedAt` first, so a deliberate change (move back a stage, clean a stage, flag, bulk edit)
// is not reverted by an older cloud copy that still has later actual stage dates.
function stampEdited<T extends object>(order: T): T {
  return { ...order, updatedAt: new Date().toISOString() } as T;
}

function isPublicFgEtaUrlRequested(): boolean {
  try {
    const tabParam = (getParameterFromUrl('tab') || getParameterFromUrl('view') || '').toLowerCase();
    if (tabParam === 'fg_eta' || tabParam === 'fg-eta' || tabParam === 'fgeta') return true;
    const hash = (window.location.hash || '').toLowerCase();
    if (hash === '#fg-eta' || hash === '#fg_eta') return true;
    const path = (window.location.pathname || '').toLowerCase();
    if (path.endsWith('/fg-eta') || path.endsWith('/fg_eta')) return true;
  } catch {}
  return false;
}

function isLoginUrlRequested(): boolean {
  try {
    const viewParam = (getParameterFromUrl('view') || getParameterFromUrl('tab') || '').toLowerCase();
    if (viewParam === 'login') return true;
    if (getParameterFromUrl('login') === 'true') return true;
  } catch {}
  return false;
}

export default function App() {
  // Read-only state initialized from URL
  const [isUrlReadOnly] = useState<boolean>(() => {
    try {
      const val = getParameterFromUrl('readonly') || getParameterFromUrl('readOnly');
      return val === 'true';
    } catch (e) {
      return false;
    }
  });
  const [showPublicFgEta, setShowPublicFgEta] = useState<boolean>(() => !isLoginUrlRequested());

  const openPublicFgEta = useCallback(() => {
    setShowPublicFgEta(true);
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('login');
      if (url.searchParams.get('view') === 'login') {
        url.searchParams.delete('view');
      }
      window.history.replaceState({}, '', url.toString());
    } catch {}
  }, []);

  const closePublicFgEta = useCallback(() => {
    setShowPublicFgEta(false);
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.get('tab') === 'fg_eta' || url.searchParams.get('tab') === 'fg-eta') {
        url.searchParams.delete('tab');
      }
      if (url.searchParams.get('view') === 'fg_eta' || url.searchParams.get('view') === 'fg-eta') {
        url.searchParams.delete('view');
      }
      window.history.replaceState({}, '', url.toString());
    } catch {}
  }, []);

  // Auth states
  const [currentUser, setCurrentUser] = useState<any>(null);
  const currentUserId: string | null = currentUser?.uid || null;
  const fetchedProfileUidRef = useRef<string | null>(null);
  const lastCheckedPublicFgEtaRevRef = useRef<number>(-1);
  const [currentUserProfile, setCurrentUserProfile] = useState<UserProfile | null>(() => {
    try {
      const cached = localStorage.getItem('farrasi_last_user_profile');
      if (cached) return JSON.parse(cached);
    } catch (e) {}
    return null;
  });
  const [authLoading, setAuthLoading] = useState<boolean>(true);
  const [isUserManagementOpen, setIsUserManagementOpen] = useState<boolean>(false);
  const [isTelegramModalOpen, setIsTelegramModalOpen] = useState<boolean>(false);
  const [isWhatsAppModalOpen, setIsWhatsAppModalOpen] = useState<boolean>(false);
  const notifyTelegramStageRef = useRef<((orderNumber: string, fromStatus: string, toStatus: string, line?: string) => void) | null>(null);
  const notifyWhatsAppStageRef = useRef<((orderNumber: string, fromStatus: string, toStatus: string, line?: string) => void) | null>(null);
  const [isQuotaExceeded, setIsQuotaExceeded] = useState<boolean>(() => {
    try {
      const isExceeded = localStorage.getItem('farrasi_quota_exceeded') === 'true';
      const exceededDate = localStorage.getItem('farrasi_quota_exceeded_date');
      const todayDate = formatLocalDate(new Date());
      
      // Auto-clear quota flag on a new day to test cloud sync with reset quota
      if (isExceeded && exceededDate && exceededDate !== todayDate) {
        localStorage.removeItem('farrasi_quota_exceeded');
        localStorage.removeItem('farrasi_quota_exceeded_date');
        return false;
      }
      return isExceeded;
    } catch (e) {
      return false;
    }
  });
  const [isTestingConnection, setIsTestingConnection] = useState<boolean>(false);
  const [isQuotaBannerDismissed, setIsQuotaBannerDismissed] = useState<boolean>(false);
  const [isSyncModalOpen, setIsSyncModalOpen] = useState<boolean>(false);
  const [isWriteLogModalOpen, setIsWriteLogModalOpen] = useState<boolean>(false);
  const [writeAuditStats, setWriteAuditStats] = useState(() => getFirebaseWriteStats());
  const [cloudSchemaVersion, setCloudSchemaVersion] = useState<number>(1);
  const cloudSchemaVersionRef = useRef<number>(1);
  const [isSchemaTooNew, setIsSchemaTooNew] = useState<boolean>(false);
  const [backupsLoaded, setBackupsLoaded] = useState<boolean>(false);
  const [backupsLoading, setBackupsLoading] = useState<boolean>(false);
  const [backupsLoadError, setBackupsLoadError] = useState<string | null>(null);
  const backupsLoadedRef = useRef<boolean>(false);
  const legacyCheckpointsRef = useRef<Checkpoint[]>([]);
  const [legacyCheckpointCount, setLegacyCheckpointCount] = useState<number>(0);
  const [isMigratingBackups, setIsMigratingBackups] = useState<boolean>(false);
  const [isPruningBackups, setIsPruningBackups] = useState<boolean>(false);
  const latestCheckpointsRef = useRef<Checkpoint[]>([]);
  const dailyAutoBackupInFlightRef = useRef<boolean>(false);

  useEffect(() => {
    const unsub = subscribeToFirebaseWriteLogs(() => {
      setWriteAuditStats(getFirebaseWriteStats());
    });
    return () => unsub();
  }, []);

  const markQuotaExceeded = () => {
    setIsQuotaExceeded(true);
    try {
      const todayDate = formatLocalDate(new Date());
      localStorage.setItem('farrasi_quota_exceeded_date', todayDate);
      localStorage.setItem('farrasi_quota_exceeded', 'true');
    } catch (e) {}
  };

  const clearQuotaExceeded = () => {
    setIsQuotaExceeded(false);
    try {
      localStorage.removeItem('farrasi_quota_exceeded');
      localStorage.removeItem('farrasi_quota_exceeded_date');
    } catch (e) {}
  };

  // Compute effective read-only state based on URL, schema version guard, login status, and user role/custom overrides
   const isReadOnly =
    isUrlReadOnly ||
    isSchemaTooNew ||
    !currentUser ||
    !currentUserProfile ||
    currentUserProfile.uid !== currentUser.uid ||
    (currentUserProfile.isReadOnly !== undefined
      ? currentUserProfile.isReadOnly
      : currentUserProfile.role !== 'admin' && currentUserProfile.role !== 'editor');
  const isReadOnlyRef = useRef(isReadOnly);
  isReadOnlyRef.current = isReadOnly;

  const isConfirmedReadOnly =
    isUrlReadOnly ||
    isSchemaTooNew ||
    (Boolean(currentUser && currentUserProfile && currentUserProfile.uid === currentUser.uid) && isReadOnly);
  const isConfirmedReadOnlyRef = useRef(isConfirmedReadOnly);
  isConfirmedReadOnlyRef.current = isConfirmedReadOnly;
  const lastCloudBoardSnapshotRef = useRef<Board | null>(null);

  // Listen for Auth changes
  useEffect(() => {
    const unsubscribeAuth = onAuthStateChanged(auth, async (user) => {
      if (user) {
        setCurrentUser(user);
        
        // Fast instant hydration if we have a locally cached user profile
        try {
          const cached = localStorage.getItem(`farrasi_user_profile_${user.uid}`);
          if (cached) {
            const parsed = JSON.parse(cached) as UserProfile;
            setCurrentUserProfile(parsed);
            setAuthLoading(false);
          }
        } catch (e) {}

        const todayDate = formatLocalDate(new Date());
        const nowIso = new Date().toISOString();
        const isBootstrappedAdmin = user.email?.toLowerCase() === 'purchasing.fsa@gmail.com';
        const fallbackProfile: UserProfile = {
          uid: user.uid,
          email: user.email || '',
          displayName: user.displayName || user.email?.split('@')[0] || 'User',
          role: isBootstrappedAdmin ? 'admin' : 'viewer',
          createdAt: nowIso,
          lastVisitedAt: todayDate
        };

        const isQuotaAlreadyActive = localStorage.getItem('farrasi_quota_exceeded') === 'true';
        if (fetchedProfileUidRef.current === user.uid) {
          setAuthLoading(false);
          return;
        }
        if (!isQuotaAlreadyActive) {
          fetchedProfileUidRef.current = user.uid;
          try {
            const userDocRef = doc(db, 'users', user.uid);
            const userDoc = await getDoc(userDocRef);
            if (userDoc.exists()) {
              const profileData = userDoc.data() as UserProfile;
              const existingVisitDate = profileData.lastVisitedAt ? profileData.lastVisitedAt.split('T')[0] : '';
              const shouldUpdateVisitToday = existingVisitDate !== todayDate;

              const updated: UserProfile = {
                ...profileData,
                role: isBootstrappedAdmin ? 'admin' : (profileData.role || 'viewer'),
                lastVisitedAt: shouldUpdateVisitToday ? todayDate : (profileData.lastVisitedAt || todayDate)
              };
              setCurrentUserProfile(updated);
              try {
                localStorage.setItem(`farrasi_user_profile_${user.uid}`, JSON.stringify(updated));
                localStorage.setItem('farrasi_last_user_profile', JSON.stringify(updated));
              } catch (e) {}

              // Only send a write to Firestore once per user per calendar day (todayDate)
              if (shouldUpdateVisitToday) {
                const userWriteId = logFirebaseWriteStart({
                  path: `users/${user.uid}`,
                  type: 'setDoc',
                  caller: 'auth_user_visit_touch',
                  summary: `Update user visit date to ${todayDate}`,
                  payload: { lastVisitedAt: todayDate }
                });
                setDoc(userDocRef, { lastVisitedAt: todayDate }, { merge: true })
                  .then(() => logFirebaseWriteSuccess(userWriteId))
                  .catch((err: any) => {
                    logFirebaseWriteError(userWriteId, err);
                    if (err?.code === 'resource-exhausted' || (err?.message && (err.message.includes('Quota') || err.message.includes('quota')))) {
                      markQuotaExceeded();
                    }
                  });
              }
            } else {
              const userCreateId = logFirebaseWriteStart({
                path: `users/${user.uid}`,
                type: 'setDoc',
                caller: 'auth_create_fallback_profile',
                summary: `Create profile for ${fallbackProfile.email}`,
                payload: fallbackProfile
              });
              setDoc(userDocRef, fallbackProfile)
                .then(() => logFirebaseWriteSuccess(userCreateId))
                .catch((err: any) => {
                  logFirebaseWriteError(userCreateId, err);
                  if (err?.code === 'resource-exhausted' || (err?.message && (err.message.includes('Quota') || err.message.includes('quota')))) {
                    markQuotaExceeded();
                  }
                });
              setCurrentUserProfile(fallbackProfile);
              try {
                localStorage.setItem(`farrasi_user_profile_${user.uid}`, JSON.stringify(fallbackProfile));
                localStorage.setItem('farrasi_last_user_profile', JSON.stringify(fallbackProfile));
              } catch (e) {}
            }
          } catch (err: any) {
            const isQuota = err?.code === 'resource-exhausted' || (err?.message && (err.message.includes('Quota') || err.message.includes('quota')));
            if (isQuota) {
              markQuotaExceeded();
            }
            // Ensure offline fallback user profile is loaded without blocking user interaction
            setCurrentUserProfile(prev => prev || fallbackProfile);
            try {
              localStorage.setItem(`farrasi_user_profile_${user.uid}`, JSON.stringify(fallbackProfile));
              localStorage.setItem('farrasi_last_user_profile', JSON.stringify(fallbackProfile));
            } catch (e) {}
          } finally {
            setAuthLoading(false);
          }
        } else {
          setCurrentUserProfile(prev => prev || fallbackProfile);
          setAuthLoading(false);
        }
      } else {
        fetchedProfileUidRef.current = null;
        lastCheckedPublicFgEtaRevRef.current = -1;
        resetBackupsLoaded();
        backupsLoadedRef.current = false;
        setBackupsLoaded(false);
        setBackupsLoadError(null);
        setCheckpoints([]);
        latestCheckpointsRef.current = [];
        legacyCheckpointsRef.current = [];
        setLegacyCheckpointCount(0);
        cloudSchemaVersionRef.current = 1;
        setCloudSchemaVersion(1);
        setIsSchemaTooNew(false);
        setCurrentUser(null);
        setCurrentUserProfile(null);
        setAuthLoading(false);
      }
    });

    return () => unsubscribeAuth();
  }, []);

  const handleSyncLocalToCloud = async () => {
    if (isSchemaTooNew || cloudSchemaVersionRef.current > SUPPORTED_BOARD_SCHEMA_VERSION) {
      setIsSchemaTooNew(true);
      setToastMessage('Please refresh the app — a newer database version is active.');
      return;
    }
    setIsTestingConnection(true);
    try {
      const boardDocRef = doc(db, 'boards', 'default');
      
      let baseOrders = orders;

      // Reconcile with current Cloud document if available to ensure latest actual stage dates win
      try {
        const cloudSnap = await getDoc(boardDocRef);
        if (cloudSnap.exists()) {
          const cloudData = cloudSnap.data() as any;
          const docSchemaVer = Number(cloudData.schemaVersion) || 1;
          cloudSchemaVersionRef.current = docSchemaVer;
          setCloudSchemaVersion(docSchemaVer);
          if (docSchemaVer > SUPPORTED_BOARD_SCHEMA_VERSION) {
            setIsSchemaTooNew(true);
            setToastMessage('Please refresh the app — a newer database version is active.');
            return;
          }

          let cloudOrders: ProductionOrder[] = [];
          if (cloudData.ordersCompressed) {
            try {
              const decomp = LZString.decompressFromBase64(cloudData.ordersCompressed);
              if (decomp) cloudOrders = JSON.parse(decomp);
            } catch (e) {}
          }
          if ((!cloudOrders || cloudOrders.length === 0) && Array.isArray(cloudData.orders)) {
            cloudOrders = cloudData.orders;
          }

          let deletedOrderIds = new Set<string>();
          try {
            const savedDeleted = localStorage.getItem('po_kanban_deleted_orders');
            if (savedDeleted) {
              const parsedDeleted = JSON.parse(savedDeleted);
              if (Array.isArray(parsedDeleted)) deletedOrderIds = new Set(parsedDeleted);
            }
          } catch (e) {}

          const localBoard: Board = {
            id: 'default',
            name: boardName,
            orders,
            processes,
            offDays,
            ovtDays,
            ovtConfigs,
            modelLeadTimes,
            modelCatalogue,
            materialList,
            dashboardRemarksMap
          };

          const cloudBoard: Board = {
            ...cloudData,
            id: 'default',
            orders: cloudOrders
          };

          const archivedIdsForSync = mergeArchivedIds(cloudData.archivedOrderIds);
          const reconciled = reconcileBoardData(localBoard, cloudBoard, deletedOrderIds, {
            knownIds: readKnownIds(),
            cloudRegressed: isCloudRollback(cloudData.revision, readLastSeenRevision()),
            preferOnTie: 'local',
            archivedIds: archivedIdsForSync
          });
          baseOrders = reconciled.reconciledBoard.orders;
          setOrders(baseOrders);
        }
      } catch (err) {
        console.warn('[Sync] Could not pre-fetch cloud document before push:', err);
      }

      const cleanedOrders = baseOrders.filter(o => 
        o.orderNumber !== 'PO-207' && o.id !== 'PO-207' &&
        o.orderNumber?.toUpperCase() !== 'HAFSAH0920' && o.id?.toUpperCase() !== 'HAFSAH0920'
      );
      const ordersCompressed = LZString.compressToBase64(JSON.stringify(cleanedOrders));

      let offDaysCompressed: string | null = null;
      if (offDays && offDays.length > 0) {
        try {
          offDaysCompressed = LZString.compressToBase64(JSON.stringify(offDays));
        } catch (e) {}
      }

      let ovtDaysCompressed: string | null = null;
      if (ovtDays && ovtDays.length > 0) {
        try {
          ovtDaysCompressed = LZString.compressToBase64(JSON.stringify(ovtDays));
        } catch (e) {}
      }

      let modelCatalogueCompressed: string | null = null;
      if (modelCatalogue && modelCatalogue.length > 0) {
        try {
          modelCatalogueCompressed = LZString.compressToBase64(JSON.stringify(modelCatalogue));
        } catch (e) {}
      }

      let materialListCompressed: string | null = null;
      try {
        materialListCompressed = LZString.compressToBase64(JSON.stringify(materialList || []));
      } catch (e) {}

      let pantoneOverridesCompressed: string | null = null;
      try {
        pantoneOverridesCompressed = LZString.compressToBase64(JSON.stringify(pantoneOverrides || {}));
      } catch (e) {}

      let ovtConfigsCompressed: string | null = null;
      if (ovtConfigs && Object.keys(ovtConfigs).length > 0) {
        try {
          ovtConfigsCompressed = LZString.compressToBase64(JSON.stringify(ovtConfigs));
        } catch (e) {}
      }

      let modelLeadTimesCompressed: string | null = null;
      if (modelLeadTimes && Object.keys(modelLeadTimes).length > 0) {
        try {
          modelLeadTimesCompressed = LZString.compressToBase64(JSON.stringify(modelLeadTimes));
        } catch (e) {}
      }

      let dashboardRemarksMapCompressed: string | null = null;
      if (dashboardRemarksMap && Object.keys(dashboardRemarksMap).length > 0) {
        try {
          dashboardRemarksMapCompressed = LZString.compressToBase64(JSON.stringify(dashboardRemarksMap));
        } catch (e) {}
      }

      const nextRevision = readLastSeenRevision() + 1;
      const rawPayload: Record<string, any> = {
        id: 'default',
        name: 'Main Board',
        orderCount: cleanedOrders.length,
        ordersCompressed,
        offDaysCompressed,
        ovtDaysCompressed,
        modelCatalogueCompressed,
        materialListCompressed,
        pantoneOverridesCompressed,
        customMonthsCompressed: null,
        ovtConfigsCompressed,
        modelLeadTimesCompressed,
        dashboardRemarksMapCompressed,
        processes,
        archiveMonthCounts: archiveMonthCounts || {},
        archivedOrderIds: archivedIdsRef.current,
        revision: nextRevision,
        schemaVersion: SUPPORTED_BOARD_SCHEMA_VERSION,
        updatedAt: new Date().toISOString()
      };

      const firestorePayload = JSON.parse(
        JSON.stringify(rawPayload, (key, value) => (value === undefined ? null : value))
      );

      const step0Breakdown = computeStep0BoardBreakdown(firestorePayload, []);
      const manualWriteId = logFirebaseWriteStart({
        path: 'boards/default',
        type: 'setDoc',
        caller: 'handleSyncLocalToCloud (manual button)',
        summary: `Manual push of board 'default' (${cleanedOrders.length} orders) [Total: ${step0Breakdown.totalDocKiB} KiB | Orders: ${step0Breakdown.fieldSizesKiB.orders} KiB]`,
        payload: firestorePayload,
        extraDetails: { step0Breakdown }
      });

      // Merge so any un-migrated legacy fields on cloud stay untouched until migration explicitly clears them
      await setDoc(boardDocRef, firestorePayload, { merge: true });
      saveLastSeenRevision(nextRevision);
      saveKnownIds(cleanedOrders.map(o => o.id));
      logFirebaseWriteSuccess(manualWriteId, { orderCount: cleanedOrders.length });

      // Publish sanitized public FG ETA projection so non-logged-in users stay up to date
      try {
        const publicPayload = buildPublicFgEtaPayload({
          orders: cleanedOrders,
          processes,
          offDays,
          ovtDays,
          ovtConfigs,
          modelLeadTimes,
          modelCatalogue,
          pantoneOverrides,
          sourceRevision: nextRevision,
          updatedAt: firestorePayload.updatedAt,
        });
        const pubHash = computePublicFgEtaPayloadHash(publicPayload);
        if (globalLastWrittenPublicFgEtaHash !== null && pubHash === globalLastWrittenPublicFgEtaHash) {
          logFirebaseWriteSkipped({
            path: 'public_fg_eta/default',
            caller: 'handleSyncLocalToCloud (public FG ETA projection)',
            reason: 'Public FG ETA payload hash unchanged since last session write',
            hashSnippet: pubHash
          });
        } else {
          const pubWriteId = logFirebaseWriteStart({
            path: 'public_fg_eta/default',
            type: 'setDoc',
            caller: 'handleSyncLocalToCloud (public FG ETA projection)',
            summary: `Published public FG ETA projection (${publicPayload.orderCount} eligible orders)`,
            payload: publicPayload,
          });
          await setDoc(doc(db, 'public_fg_eta', 'default'), publicPayload);
          globalLastWrittenPublicFgEtaHash = pubHash;
          lastCheckedPublicFgEtaRevRef.current = nextRevision;
          logFirebaseWriteSuccess(pubWriteId, { orderCount: publicPayload.orderCount });
        }
      } catch (pubErr: any) {
        console.warn('[PublicFGETA] Failed to publish public FG ETA snapshot:', JSON.stringify(buildFirestoreErrorInfo(pubErr, OperationType.WRITE, 'public_fg_eta/default')));
      }

      clearQuotaExceeded();
      setToastMessage("All local orders and settings have been synchronized to Google Cloud Firestore successfully (Single Board: Main Board)!");

      const log: SyncLog = {
        id: `log-${Date.now()}`,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
        fileName: 'Cloud Firestore Sync',
        recordCount: orders.length,
        status: 'success',
        details: `Synced ${orders.length} orders to Google Cloud Firestore (${currentUserProfile?.displayName || currentUser?.email || 'User'})`
      };
      setSyncLogs(prev => [log, ...prev].slice(0, 15));
      try {
        localStorage.setItem('po_kanban_sync_logs', JSON.stringify([log, ...syncLogs].slice(0, 15)));
      } catch (e) {}
    } catch (err: any) {
      if (err?.code === 'resource-exhausted' || (err?.message && (err.message.includes('Quota') || err.message.includes('quota') || err.message.includes('resource-exhausted')))) {
        markQuotaExceeded();
        setToastMessage("Firebase free daily write quota is still active on Google's servers. Changes remain safely saved locally.");
      } else {
        setToastMessage("Cloud sync error: " + (err?.message || "Unknown error"));
      }
    } finally {
      setIsTestingConnection(false);
    }
  };

  const handlePurgeSecondaryBoards = async () => {
    setToastMessage("Single-board architecture active: Only 'Main Board' (default) is used. No other boards are queried or stored.");
  };

  const handleTestCloudConnection = async () => {
    await handleSyncLocalToCloud();
  };

  const handleLogout = async () => {
    try {
      await signOut(auth);
    } catch (err) {
      console.error("Error logging out:", err);
    }
  };

  const [toastMessage, setToastMessage] = useState<string | null>(null);

  useEffect(() => {
    if (toastMessage) {
      const t = setTimeout(() => setToastMessage(null), 4000);
      return () => clearTimeout(t);
    }
  }, [toastMessage]);

  // Ids of orders that live in boards/default/archive/* (kept in the board doc so no device can
  // ever put them back on the live board). Merged from the cloud on every snapshot.
  const archivedIdsRef = useRef<string[]>([]);
  const mergeArchivedIds = (incoming: unknown): Set<string> => {
    const merged = new Set<string>(archivedIdsRef.current);
    if (Array.isArray(incoming)) incoming.forEach(v => { if (typeof v === 'string' && v) merged.add(v); });
    archivedIdsRef.current = Array.from(merged);
    return merged;
  };

  const [orders, setOrders] = useState<ProductionOrder[]>(() => {
    try {
      const saved = localStorage.getItem('po_kanban_main_board');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed?.orders && Array.isArray(parsed.orders)) {
          return parsed.orders;
        }
      }
      const legacy = localStorage.getItem('po_kanban_boards');
      if (legacy) {
        const parsed = JSON.parse(legacy);
        if (Array.isArray(parsed) && Array.isArray(parsed[0]?.orders)) {
          return parsed[0].orders;
        }
      }
    } catch (e) {}
    return [];
  });
  // In-memory cache of archived orders loaded on-demand for historical reports and exports
  const [archivedOrdersMap, setArchivedOrdersMap] = useState<Record<string, ProductionOrder[]>>({});

  // Combine live rolling-window orders with on-demand loaded archived orders for board views, reports, and exports
  const ordersForReports = React.useMemo(() => {
    const archivedList: ProductionOrder[] = [];
    Object.values(archivedOrdersMap).forEach(list => {
      if (Array.isArray(list)) {
        archivedList.push(...list);
      }
    });

    if (archivedList.length === 0) {
      return orders;
    }

    const liveIds = new Set(orders.map(o => o.id));
    const uniqueArchived = archivedList
      .filter(o => !liveIds.has(o.id))
      .map(o => ({ ...o, isArchived: true }));
    return [...orders, ...uniqueArchived];
  }, [orders, archivedOrdersMap]);

  const [searchQuery, setSearchQuery] = useState('');
  const [showFiftyPercentOnly, setShowFiftyPercentOnly] = useState<boolean>(false);
  const [kanbanQuickFilter, setKanbanQuickFilter] = useState<'all' | 'overdue' | 'due_soon' | 'bordir_payet' | 'cmt' | 'cant_deliver'>('all');
  const [showBoardFilters, setShowBoardFilters] = useState<boolean>(false);
  const [showBoardStats, setShowBoardStats] = useState<boolean>(false);
  const [isGlobalSearchOpen, setIsGlobalSearchOpen] = useState<boolean>(false);
  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string;
    message: string;
    confirmLabel?: string;
    variant?: ConfirmDialogVariant;
    onConfirm: () => void;
  } | null>(null);
  const [selectedMonthFilter, setSelectedMonthFilter] = useState<string>(() => {
    const d = new Date();
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    return `${year}-${month}`;
  });
  const [selectedLineFilter, setSelectedLineFilter] = useState<string>('All');
  const [selectedBuyerFilter, setSelectedBuyerFilter] = useState<string>(ALL_BUYERS_VALUE);
  const [sortBy, setSortBy] = useState<string>('actualDateAsc');
  const [enableSwimlanes, setEnableSwimlanes] = useState<boolean>(() => {
    try {
      return localStorage.getItem('kanban_swimlanes') === 'true';
    } catch {
      return false;
    }
  });
  const [collapsedSwimlanes, setCollapsedSwimlanes] = useState<Record<string, boolean>>({});

  const toggleSwimlanes = () => {
    setEnableSwimlanes(prev => {
      const next = !prev;
      try {
        localStorage.setItem('kanban_swimlanes', String(next));
      } catch {}
      return next;
    });
  };

  const toggleSwimlaneCollapse = (lineKey: string) => {
    setCollapsedSwimlanes(prev => ({
      ...prev,
      [lineKey]: !prev[lineKey]
    }));
  };

  // Dynamically extract all available Production Lines from orders (including archived)
  const availableLines = React.useMemo(() => {
    const linesSet = new Set<string>(['Line 1', 'Line 2', 'Line 3']);
    ordersForReports.forEach(o => {
      if (o.line) {
        linesSet.add(o.line);
      } else {
        linesSet.add('Line 2');
      }
    });
    return Array.from(linesSet).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  }, [ordersForReports]);

  // Dynamically extract all available Months from orders' FG dueDates (dueDate) including archived
  const availableMonths = React.useMemo(() => {
    const monthsSet = new Set<string>();
    ordersForReports.forEach(o => {
      const dateStr = o.dueDate;
      if (dateStr && dateStr.length >= 7) {
        monthsSet.add(dateStr.substring(0, 7));
      }
    });
    return Array.from(monthsSet).sort();
  }, [ordersForReports]);

  type MonthFormatMode = 'MMM YYYY' | 'MMM YY' | 'MM YY' | 'full';

  const formatMonthYear = (
    yearMonthStr: string, 
    mode: MonthFormatMode | 'compact' | 'abbrev' | 'long' | 'short' = 'full'
  ): string => {
    const parts = yearMonthStr.split('-');
    const year = parts[0];
    const month = parts[1];
    if (!year || !month) return yearMonthStr;
    const date = new Date(Number(year), Number(month) - 1, 1);
    const shortMonth = date.toLocaleDateString('en-US', { month: 'short' });
    const fullMonth = date.toLocaleDateString('en-US', { month: 'long' });
    const shortYear = year.slice(-2);
    const paddedMonth = month.padStart(2, '0');

    if (mode === 'MM YY') {
      return `${paddedMonth}/${shortYear}`;
    }
    if (mode === 'MMM YY' || mode === 'abbrev') {
      return `${shortMonth} '${shortYear}`;
    }
    if (mode === 'MMM YYYY' || mode === 'compact' || mode === 'short') {
      return `${shortMonth} ${year}`;
    }
    return `${fullMonth} ${year}`;
  };
  
  // Custom Production Processes state
  const [processes, setProcesses] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('po_kanban_main_board');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed?.processes && Array.isArray(parsed.processes) && parsed.processes.length > 0) {
          return parsed.processes;
        }
      }
    } catch (e) {}
    return ['Cutting', 'Sewing', 'Finish Good'];
  });
  
  // Month format display state ('MMM YYYY', 'MMM YY', 'MM YY', 'full')
  const [monthFormatMode, setMonthFormatMode] = useState<MonthFormatMode>(() => {
    try {
      const saved = localStorage.getItem('po_kanban_month_format');
      if (saved === 'compact') return 'MMM YYYY';
      if (saved === 'abbrev') return 'MMM YY';
      if (saved === 'MMM YYYY' || saved === 'MMM YY' || saved === 'MM YY' || saved === 'full') {
        return saved;
      }
      return 'MMM YYYY';
    } catch (e) {
      return 'MMM YYYY';
    }
  });
  const [selectedYearFilter, setSelectedYearFilter] = useState<string>('All');

  const handleSetMonthFormatMode = (mode: MonthFormatMode) => {
    setMonthFormatMode(mode);
    try {
      localStorage.setItem('po_kanban_month_format', mode);
    } catch (e) {}
  };
  
  // Single-board architecture state (strictly 1 Main Board: 'default')
  // Checkpoints are loaded lazily from boards/default/backups/* only when Restore Points opens.
  const [boardName, setBoardName] = useState<string>('Main Board');
  const [checkpoints, setCheckpoints] = useState<Checkpoint[]>([]);
  latestCheckpointsRef.current = checkpoints;
  const [dashboardRemarksMap, setDashboardRemarksMap] = useState<Record<string, string>>(() => {
    try {
      const saved = localStorage.getItem('po_kanban_main_board');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed?.dashboardRemarksMap) {
          return parsed.dashboardRemarksMap;
        }
      }
      const legacy = localStorage.getItem('po_kanban_boards');
      if (legacy) {
        const parsed = JSON.parse(legacy);
        if (Array.isArray(parsed) && parsed[0]?.dashboardRemarksMap) {
          return parsed[0].dashboardRemarksMap;
        }
      }
    } catch (e) {}
    return {};
  });

  const [dailyConclusions, setDailyConclusions] = useState<DailyConclusionsMap>(() => {
    try {
      const cached = localStorage.getItem('isa_daily_conclusions_v1');
      if (cached) {
        const parsedCache = JSON.parse(cached);
        if (parsedCache && typeof parsedCache === 'object') {
          return parsedCache;
        }
      }
      const saved = localStorage.getItem('po_kanban_main_board');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed?.dailyConclusions && typeof parsed.dailyConclusions === 'object') {
          return parsed.dailyConclusions;
        }
      }
    } catch (e) {}
    return {};
  });
  const [isConclusionGenerating, setIsConclusionGenerating] = useState<boolean>(false);
  const [conclusionError, setConclusionError] = useState<string | null>(null);
  const autoConclusionAttemptedRef = useRef<Record<string, boolean>>({});
  const conclusionAbortRef = useRef<AbortController | null>(null);

  const [selectedOrderIds, setSelectedOrderIds] = useState<string[]>([]);
  type MainAppTab = 'board' | 'dashboard' | 'report' | 'calendar' | 'calendar_report' | 'analysis_report' | 'plan_vs_actual_qty' | 'fabric_usage' | 'model_catalogue' | 'order_trend' | 'fg_eta' | 'conclusion';
  const [activeTab, setActiveTab] = useState<MainAppTab>(() =>
    isPublicFgEtaUrlRequested() ? 'fg_eta' : 'dashboard'
  );
  const [modelCatalogueInitialTab, setModelCatalogueInitialTab] = useState<'catalogue' | 'pantone'>('catalogue');
  const [trendMatrixInitialFilter, setTrendMatrixInitialFilter] = useState<string>('All');
  const [trendMatrixInitialPeriod, setTrendMatrixInitialPeriod] = useState<string | undefined>(undefined);
  const [salesOrderInitialSubmenu, setSalesOrderInitialSubmenu] = useState<'plan' | 'actual_delivery' | 'plan_vs_delivery'>('plan');

  const handleSelectMainTab = useCallback((nextTab: MainAppTab) => {
    const d = new Date();
    const defaultMonth = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    setSearchQuery('');
    setShowFiftyPercentOnly(false);
    setKanbanQuickFilter('all');
    setSelectedLineFilter('All');
    setSelectedYearFilter('All');
    setSelectedMonthFilter(defaultMonth);
    setShowBoardFilters(false);
    setIsPastMonthsDropdownOpen(false);
    setTrendMatrixInitialFilter('All');
    setTrendMatrixInitialPeriod(undefined);
    setSalesOrderInitialSubmenu('plan');
    setModelCatalogueInitialTab('catalogue');
    setActiveTab(nextTab);
  }, []);

  const handleNavigateToTrendMatrix = useCallback((quadrant?: 'star' | 'dog' | 'all', periodId?: string) => {
    if (quadrant && quadrant !== 'all') {
      setTrendMatrixInitialFilter(quadrant);
    } else {
      setTrendMatrixInitialFilter('All');
    }
    if (periodId && periodId !== 'All') {
      setTrendMatrixInitialPeriod(periodId);
    } else {
      setTrendMatrixInitialPeriod(undefined);
    }
    setActiveTab('order_trend');
  }, []);

  const handleJumpToOrderFromDashboard = useCallback((order: ProductionOrder) => {
    const orderDueMonth = (order.dueDate || '').substring(0, 7);
    if (orderDueMonth && selectedMonthFilter !== 'All' && selectedMonthFilter !== orderDueMonth) {
      setSelectedMonthFilter(orderDueMonth);
    }
    setSelectedLineFilter('All');
    setShowFiftyPercentOnly(false);
    setKanbanQuickFilter('all');
    setSearchQuery(order.orderNumber || order.id || '');
    setActiveTab('board');
  }, [selectedMonthFilter]);
  const [offDays, setOffDays] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('po_kanban_main_board');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed?.offDays && Array.isArray(parsed.offDays)) return parsed.offDays;
      }
    } catch (e) {}
    return [];
  });
  const [archiveMonthCounts, setArchiveMonthCounts] = useState<Record<string, number>>(() => {
    try {
      const saved = localStorage.getItem('po_kanban_main_board');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed?.archiveMonthCounts && typeof parsed.archiveMonthCounts === 'object') return parsed.archiveMonthCounts;
      }
    } catch (e) {}
    return {};
  });
  const [ovtDays, setOvtDays] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('po_kanban_main_board');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed?.ovtDays && Array.isArray(parsed.ovtDays)) return parsed.ovtDays;
      }
    } catch (e) {}
    return [];
  });
  const [ovtConfigs, setOvtConfigs] = useState<OvertimeConfigsMap>(() => {
    try {
      const saved = localStorage.getItem('po_kanban_main_board');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed?.ovtConfigs) return parsed.ovtConfigs;
      }
    } catch (e) {}
    return {};
  });
  const [modelLeadTimes, setModelLeadTimes] = useState<ModelLeadTimesMap>(() => {
    try {
      const saved = localStorage.getItem('po_kanban_main_board');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed?.modelLeadTimes) return parsed.modelLeadTimes;
      }
    } catch (e) {}
    return {};
  });
  const [modelCatalogue, setModelCatalogue] = useState<ModelCatalogueItem[]>(() => {
    try {
      const saved = localStorage.getItem('po_kanban_main_board');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed?.modelCatalogue && Array.isArray(parsed.modelCatalogue) && parsed.modelCatalogue.length > 0) {
          return parsed.modelCatalogue;
        }
      }
    } catch (e) {}
    return INITIAL_DEFAULT_CATALOGUE;
  });
  const [materialList, setMaterialList] = useState<MaterialItem[]>(() => {
    try {
      const saved = localStorage.getItem('po_kanban_main_board');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed?.materialList && Array.isArray(parsed.materialList)) {
          return parsed.materialList;
        }
      }
    } catch (e) {}
    return [];
  });
  const [pantoneOverrides, setPantoneOverrides] = useState<Record<string, PantoneColorSpec>>(() => {
    const stored = getCustomPantoneOverrides();
    if (Object.keys(stored).length > 0) return stored;
    try {
      const saved = localStorage.getItem('po_kanban_main_board');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed?.pantoneOverrides && typeof parsed.pantoneOverrides === 'object') {
          return hydrateCustomPantoneOverrides(parsed.pantoneOverrides);
        }
      }
    } catch (e) {}
    return {};
  });
  const [isModelLeadTimeOpen, setIsModelLeadTimeOpen] = useState(false);
  const [miniDetailOrder, setMiniDetailOrder] = useState<ProductionOrder | null>(null);

  // Consolidated single-board representation for backward compatibility with UI components
  const activeBoardId = 'default';
  const activeBoard: Board = React.useMemo(() => ({
    id: 'default',
    name: boardName,
    orders,
    processes,
    offDays,
    ovtDays,
    ovtConfigs,
    modelLeadTimes,
    modelCatalogue,
    materialList,
    pantoneOverrides,
    dashboardRemarksMap,
    dailyConclusions
  }), [boardName, orders, processes, offDays, ovtDays, ovtConfigs, modelLeadTimes, modelCatalogue, materialList, pantoneOverrides, dashboardRemarksMap, dailyConclusions]);
  const boards: Board[] = React.useMemo(() => [activeBoard], [activeBoard]);

  // Live Milestones Calculations - Current Month Scope (Fixed to actual real-time current month)
  const currentMonthId = React.useMemo(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  }, []);

  const currentMonthKey = currentMonthId;

  const currentMonthName = React.useMemo(() => {
    return formatMonthYear(currentMonthKey, 'MMM YYYY');
  }, [currentMonthKey]);

  const currentMonthOrders = React.useMemo(() => {
    return orders.filter(o => (o.dueDate || '').substring(0, 7) === currentMonthKey);
  }, [orders, currentMonthKey]);

  const totalTargetQty = React.useMemo(() => {
    return currentMonthOrders.reduce((sum, o) => sum + (o.quantity || 0), 0);
  }, [currentMonthOrders]);

  const totalCompletedQty = React.useMemo(() => {
    return currentMonthOrders.reduce((sum, o) => sum + (o.completedQty || 0), 0);
  }, [currentMonthOrders]);

  const overallPercent = React.useMemo(() => {
    return totalTargetQty > 0 ? Math.round((totalCompletedQty / totalTargetQty) * 100) : 0;
  }, [totalCompletedQty, totalTargetQty]);

  const completedOrdersCount = React.useMemo(() => {
    const lastProcess = processes && processes.length > 0 ? processes[processes.length - 1].toLowerCase() : 'finish good';
    return currentMonthOrders.filter(o => {
      const s = (o.status || '').toLowerCase();
      const isStatusFinished = s === lastProcess || s.includes('finish') || s.includes('selesai') || s.includes('done') || s === 'fg';
      const isQtyCompleted = (o.completedQty || 0) >= (o.quantity || 1) && (o.quantity || 0) > 0;
      return isStatusFinished || isQtyCompleted;
    }).length;
  }, [currentMonthOrders, processes]);

  const milestoneEvents = React.useMemo(() => {
    const list: {
      id: string;
      timestamp: string;
      orderNumber: string;
      styleCode: string;
      fromStatus: string;
      toStatus: string;
      notes?: string;
    }[] = [];

    orders.forEach(ord => {
      if (ord.history && Array.isArray(ord.history)) {
        ord.history.forEach((hist, index) => {
          // Only actual order movements!
          // If the order moved from start to start (fromStatus === toStatus) or was newly created, do not log it
          if (
            hist &&
            hist.fromStatus &&
            hist.toStatus &&
            hist.fromStatus !== 'Created' &&
            hist.fromStatus !== hist.toStatus
          ) {
            list.push({
              id: `${ord.id}-hist-${index}-${hist.timestamp}`,
              timestamp: hist.timestamp,
              orderNumber: ord.orderNumber,
              styleCode: ord.styleCode,
              fromStatus: hist.fromStatus,
              toStatus: hist.toStatus,
              notes: hist.notes
            });
          }
        });
      }
    });

    const sorted = list.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
    return sorted.slice(0, 10);
  }, [orders]);

  const allowedTabs = React.useMemo(() => {
    const isAdmin = currentUserProfile?.role === 'admin';
    if (!currentUserProfile) return ['dashboard', 'report', 'calendar_report', 'analysis_report', 'plan_vs_actual_qty', 'fabric_usage', 'model_catalogue', 'order_trend', 'fg_eta']; // default fallback
    if (currentUserProfile.allowedTabs && currentUserProfile.allowedTabs.length > 0) {
      let tabs = [...currentUserProfile.allowedTabs];
      if (!tabs.includes('fg_eta')) {
        tabs.push('fg_eta');
      }
      // Auto-grant plan_vs_actual_qty to existing admin profiles if missing
      if (isAdmin && !tabs.includes('plan_vs_actual_qty')) {
        tabs.push('plan_vs_actual_qty');
      }
      // Auto-grant order_trend to existing profiles with Model access (or admin) unless explicitly overridden
      if (!tabs.includes('order_trend') && !currentUserProfile.orderTrendExplicitlySet && (isAdmin || tabs.includes('model_catalogue'))) {
        tabs.push('order_trend');
      }
      // Auto-grant fabric_usage to existing profiles with Model / Sales Order / Order Trend access (or admin) unless explicitly overridden
      if (!tabs.includes('fabric_usage') && !currentUserProfile.fabricUsageExplicitlySet && (isAdmin || tabs.includes('model_catalogue') || tabs.includes('plan_vs_actual_qty') || tabs.includes('order_trend'))) {
        tabs.push('fabric_usage');
      }
      // Conclusion is strictly admin-only
      if (isAdmin) {
        if (!tabs.includes('conclusion') && !currentUserProfile.conclusionExplicitlySet) {
          tabs.push('conclusion');
        }
      } else {
        tabs = tabs.filter(t => t !== 'conclusion');
      }
      return tabs;
    }
    if (currentUserProfile.role === 'viewer') {
      return ['dashboard', 'report', 'calendar_report', 'analysis_report', 'plan_vs_actual_qty', 'fabric_usage', 'model_catalogue', 'order_trend', 'fg_eta'];
    }
    return isAdmin
      ? ['dashboard', 'board', 'report', 'calendar', 'calendar_report', 'analysis_report', 'plan_vs_actual_qty', 'fabric_usage', 'model_catalogue', 'order_trend', 'fg_eta', 'conclusion']
      : ['dashboard', 'board', 'report', 'calendar', 'calendar_report', 'analysis_report', 'plan_vs_actual_qty', 'fabric_usage', 'model_catalogue', 'order_trend', 'fg_eta'];
  }, [currentUserProfile]);

  // Restrict activeTab based on user's custom allowedTabs permissions or default role permissions
  React.useEffect(() => {
    if (currentUserProfile && allowedTabs.length > 0) {
      if (!allowedTabs.includes(activeTab)) {
        // Fallback to 'dashboard' if allowed, otherwise the first allowed tab
        const fallback = allowedTabs.includes('dashboard') ? 'dashboard' : allowedTabs[0];
        if (fallback) {
          setActiveTab(fallback as any);
        }
      }
    }
  }, [currentUserProfile, allowedTabs, activeTab]);

  // Dynamic months from active board orders and archive cache formatted with standard calendar calculations
  const displayedMonths = React.useMemo(() => {
    const list: { id: string; name: string }[] = [];
    
    // Dynamic months from orders' FG dueDates (dueDate) including live and archived
    ordersForReports.forEach(o => {
      const dateStr = o.dueDate;
      if (dateStr && dateStr.length >= 7) {
        const mId = dateStr.substring(0, 7);
        if (!list.some(m => m.id === mId)) {
          list.push({
            id: mId,
            name: formatMonthYear(mId)
          });
        }
      }
    });

    // Also include months present in the archive cache
    Object.keys(archivedOrdersMap).forEach(mId => {
      if (/^\d{4}-\d{2}$/.test(mId) && !list.some(m => m.id === mId)) {
        list.push({
          id: mId,
          name: formatMonthYear(mId)
        });
      }
    });

    // Ensure rolling 3-month window (previous, current, next month relative to real date) is always represented
    const now = new Date();
    const currY = now.getFullYear();
    const currM = now.getMonth() + 1;
    [-1, 0, 1].forEach(offset => {
      const dt = new Date(currY, currM - 1 + offset, 1);
      const mId = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
      if (!list.some(m => m.id === mId)) {
        list.push({
          id: mId,
          name: formatMonthYear(mId)
        });
      }
    });
    
    // Sort chronologically YYYY-MM
    return list.sort((a, b) => a.id.localeCompare(b.id));
  }, [ordersForReports, archivedOrdersMap]);

  const selectedMonthName = React.useMemo(() => {
    if (selectedMonthFilter === 'All') return undefined;
    const found = displayedMonths.find(m => m.id === selectedMonthFilter);
    return found ? found.name : undefined;
  }, [selectedMonthFilter, displayedMonths]);

  // Extract distinct years for year filter selector
  const availableYears = React.useMemo(() => {
    const years = new Set<string>();
    displayedMonths.forEach(m => {
      if (/^\d{4}-\d{2}$/.test(m.id)) {
        years.add(m.id.substring(0, 4));
      }
    });
    return Array.from(years).sort();
  }, [displayedMonths]);

  // Filter displayed months by active year tab
  const filteredDisplayedMonths = React.useMemo(() => {
    if (selectedYearFilter === 'All') return displayedMonths;
    return displayedMonths.filter(m => m.id.startsWith(selectedYearFilter));
  }, [displayedMonths, selectedYearFilter]);

  // Determine current timeline reference month (YYYY-MM)
  const currentTimelineMonth = React.useMemo(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  }, []);

  // Compute month distance relative to currentTimelineMonth
  const getMonthOffsetFromCurrent = React.useCallback((monthId: string): number => {
    if (!/^\d{4}-\d{2}$/.test(monthId)) return 0;
    const [y1, m1] = monthId.split('-').map(Number);
    const [y2, m2] = currentTimelineMonth.split('-').map(Number);
    return (y1 - y2) * 12 + (m1 - m2);
  }, [currentTimelineMonth]);

  // Separate active focus months (prev 2 months [-2], prev [-1], current [0], next [+1], future [>= +1], or custom/pinned) from inactive past months (<= -3)
  const { visibleFocusMonths, pastArchivedMonths } = React.useMemo(() => {
    const visible: { id: string; name: string }[] = [];
    const past: { id: string; name: string }[] = [];

    filteredDisplayedMonths.forEach((m) => {
      // Custom non standard IDs
      if (!/^\d{4}-\d{2}$/.test(m.id)) {
        visible.push(m);
        return;
      }
      const offset = getMonthOffsetFromCurrent(m.id);
      // offset -2 = 2 months prior (e.g. July when in September), -1 = previous month (August), 0 = current month, +1 = next month, >= +2 = future months
      // offset <= -3 = 3 or more months earlier than current (inactive past month archive)
      if (offset >= -2 || selectedMonthFilter === m.id) {
        visible.push(m);
      } else {
        past.push(m);
      }
    });

    return { visibleFocusMonths: visible, pastArchivedMonths: past };
  }, [filteredDisplayedMonths, getMonthOffsetFromCurrent, selectedMonthFilter]);

  const [isPastMonthsDropdownOpen, setIsPastMonthsDropdownOpen] = useState(false);

  // Helper to format month name based on user selected display mode
  const getFormattedMonthDisplay = (m: { id: string; name: string }, mode: MonthFormatMode): string => {
    if (/^\d{4}-\d{2}$/.test(m.id)) {
      const longName = formatMonthYear(m.id, 'full');
      const mmmYyyy = formatMonthYear(m.id, 'MMM YYYY');
      const mmmYy = formatMonthYear(m.id, 'MMM YY');
      const mmYy = formatMonthYear(m.id, 'MM YY');
      if (m.name === longName || m.name === mmmYyyy || m.name === mmmYy || m.name === mmYy || m.name === m.id) {
        return formatMonthYear(m.id, mode);
      }
    }
    return m.name;
  };

  const [showExportDropdown, setShowExportDropdown] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  useEscapeKey(() => setShowExportDropdown(false), showExportDropdown);
  useEscapeKey(() => setIsMobileMenuOpen(false), isMobileMenuOpen);
  const [exportLineFilter, setExportLineFilter] = useState<string>('All');
  const [exportMonthFilter, setExportMonthFilter] = useState<string>('All');

  // Sync export filters when export dropdown is opened
  React.useEffect(() => {
    if (showExportDropdown) {
      setExportLineFilter(selectedLineFilter);
      setExportMonthFilter(selectedMonthFilter);
    }
  }, [showExportDropdown, selectedLineFilter, selectedMonthFilter]);

  const filteredExportOrders = React.useMemo(() => {
    return ordersForReports.filter(order => {
      const orderMonth = (order.dueDate || '').substring(0, 7);
      const matchesMonth = exportMonthFilter === 'All' || orderMonth === exportMonthFilter;

      const orderLine = order.line || 'Line 2';
      const matchesLine = exportLineFilter === 'All' || orderLine === exportLineFilter;

      return matchesMonth && matchesLine;
    });
  }, [ordersForReports, exportLineFilter, exportMonthFilter]);

  // Header action buttons minimize state
  const [isHeaderToolbarMinimized, setIsHeaderToolbarMinimized] = useState<boolean>(() => {
    try {
      return localStorage.getItem('app_header_toolbar_minimized') === 'true';
    } catch {
      return false;
    }
  });

  const toggleHeaderToolbar = () => {
    setIsHeaderToolbarMinimized(prev => {
      const next = !prev;
      try {
        localStorage.setItem('app_header_toolbar_minimized', String(next));
      } catch {}
      return next;
    });
  };

  // Modals state
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [isCheckpointOpen, setIsCheckpointOpen] = useState(false);
  const [isDeletedOrdersModalOpen, setIsDeletedOrdersModalOpen] = useState(false);
  const [isUpdateLogOpen, setIsUpdateLogOpen] = useState(false);
  const [langMode, setLangMode] = useState<LanguageMode>(() => getStoredLangMode());

  const handleSelectLangMode = (mode: LanguageMode) => {
    setLangMode(mode);
    saveLangMode(mode);
  };

  const t = (key: string, defaultText?: string) => {
    const res = translate(key, langMode);
    return res !== key ? res : (defaultText || key);
  };
  const [editingOrder, setEditingOrder] = useState<ProductionOrder | null | undefined>(undefined); // null = new, undefined = closed
  const [isStylizedReportOpen, setIsStylizedReportOpen] = useState(false);
  const [isStylizedCalendarReportOpen, setIsStylizedCalendarReportOpen] = useState(false);
  const [isPlannedVsActualQtyReportOpen, setIsPlannedVsActualQtyReportOpen] = useState(false);
  const [isAnalysisReportOpen, setIsAnalysisReportOpen] = useState(false);
  const [isLinePerformanceReportOpen, setIsLinePerformanceReportOpen] = useState(false);
  const [isDailyTodayReportOpen, setIsDailyTodayReportOpen] = useState(false);
  const [isAnnualReportOpen, setIsAnnualReportOpen] = useState(false);
  
  // Sync history logger
  const [syncLogs, setSyncLogs] = useState<SyncLog[]>([]);
  const [autoSyncEnabled, setAutoSyncEnabled] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [unsavedChangesCount, setUnsavedChangesCount] = useState<number>(0);
  const [lastSavedTimeStr, setLastSavedTimeStr] = useState<string>('');
  const [deletedOrderNumbers, setDeletedOrderNumbers] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('po_kanban_deleted_orders');
      return saved ? JSON.parse(saved) : [];
    } catch (e) {
      return [];
    }
  });
  const [deletedOrders, setDeletedOrders] = useState<DeletedOrderRecord[]>(() => {
    try {
      const saved = localStorage.getItem('po_kanban_main_board');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed?.deletedOrders)) {
          return parsed.deletedOrders;
        }
      }
    } catch (e) {}
    return [];
  });
  
  // UI Panels
  const [showLogsPanel, setShowLogsPanel] = useState(true);
  const leftColRef = React.useRef<HTMLDivElement>(null);
  const [leftColHeight, setLeftColHeight] = useState<number | null>(null);

  React.useEffect(() => {
    if (!leftColRef.current) return;
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.contentRect.height > 0) {
          const h = Math.round(entry.borderBoxSize?.[0]?.blockSize || entry.contentRect.height);
          setLeftColHeight(prev => prev === h ? prev : h);
        }
      }
    });
    observer.observe(leftColRef.current);
    return () => observer.disconnect();
    // orders intentionally excluded: ResizeObserver tracks DOM layout resizing natively without React re-attaching on board data updates.
  }, [activeTab, showLogsPanel]);

  // Module-level rate limiting & circuit breaker state
  // (Declared outside or referenced at module level to guarantee persistence across component lifecycles)
  const getBoardFingerprint = useCallback((board: Partial<Board>): string => {
    try {
      const simplifiedOrders = (board.orders || []).map(o => ({
        id: o.id || '',
        orderNumber: o.orderNumber || '',
        styleCode: o.styleCode || '',
        customer: o.customer || '',
        priority: o.priority || '',
        status: o.status || '',
        startDate: o.startDate || '',
        dueDate: o.dueDate || '',
        originalDueDate: o.originalDueDate || '',
        cuttingDueDate: o.cuttingDueDate || '',
        sewingDueDate: o.sewingDueDate || '',
        missedReason: o.missedReason || '',
        quantity: Number(o.quantity) || 0,
        completedQty: Number(o.completedQty) || 0,
        line: o.line || '',
        color: o.color || '',
        fgEtaDate: o.fgEtaDate || '',
        actualCuttingStart: o.actualCuttingStart || '',
        actualSewingStart: o.actualSewingStart || '',
        actualFGFinishDate: o.actualFGFinishDate || '',
        notes: o.notes || '',
        tags: Array.isArray(o.tags) ? [...o.tags].sort().join(',') : '',
        historyLen: o.history?.length || 0,
        isMissed: Boolean(o.isMissed),
        isUnplanned: Boolean(o.isUnplanned),
        isCarryover: Boolean(o.isCarryover),
        isDeliveredNextMonth: Boolean(o.isDeliveredNextMonth)
      }));
      // Sort orders by ID for 100% deterministic hashing regardless of array order
      simplifiedOrders.sort((a, b) => a.id.localeCompare(b.id));

      const simplifiedCatalogue = (board.modelCatalogue || []).map(m => ({
        id: m.id || '',
        name: (m.name || '').trim().toUpperCase(),
        targetQty: Number(m.targetQty) || 0,
        price: Number(m.price) || 0,
        colors: Array.isArray(m.colors) ? [...m.colors].sort().join(',') : '',
        tags: Array.isArray(m.tags) ? [...m.tags].sort().join(',') : '',
        standardCuttingLeadDays: Number(m.standardCuttingLeadDays) || 3,
        standardSewingLeadDays: Number(m.standardSewingLeadDays) || 2,
        bomSignature: getBOMFingerprint(m.bom),
        updatedAt: m.updatedAt || ''
      }));
      simplifiedCatalogue.sort((a, b) => a.id.localeCompare(b.id));

      const simplifiedMaterials = (board.materialList || []).map(mat => ({
        id: mat.id || '',
        code: mat.code || '',
        name: mat.name || '',
        category: mat.category || '',
        specification: mat.specification || '',
        color: mat.color || '',
        supplier: mat.supplier || '',
        unit: mat.unit || '',
        unitPrice: Number(mat.unitPrice) || 0,
        notes: mat.notes || '',
        updatedAt: mat.updatedAt || ''
      }));
      simplifiedMaterials.sort((a, b) => a.id.localeCompare(b.id));

      return JSON.stringify({
        name: board.name || '',
        orders: simplifiedOrders,
        processes: board.processes || [],
        offDays: board.offDays || [],
        ovtDays: board.ovtDays || [],
        ovtConfigs: board.ovtConfigs || {},
        modelLeadTimes: board.modelLeadTimes || {},
        modelCatalogue: simplifiedCatalogue,
        materialList: simplifiedMaterials,
        pantoneOverrides: Object.keys(board.pantoneOverrides || {}).sort().map(k => {
          const v = board.pantoneOverrides?.[k];
          return `${k}:${v?.code || ''}:${v?.hex || ''}:${v?.isCustom ? '1' : '0'}:${v?.category || ''}`;
        }),
        dashboardRemarksMap: board.dashboardRemarksMap || {},
        dailyConclusions: Object.keys(board.dailyConclusions || {}).sort().map(k => `${k}:${board.dailyConclusions?.[k]?.generatedAt || ''}`),
        deletedOrders: (board.deletedOrders || []).map(r => `${r.recordId}:${r.restoredAt || ''}`)
      });
    } catch (e) {
      return '';
    }
  }, []);

  // Ref tracking latest board state to keep safePersistBoardToFirestore and auto-archiving stable
  const latestBoardDataRef = useRef({
    boardName, orders, processes, offDays, ovtDays, ovtConfigs, modelLeadTimes, modelCatalogue, materialList, pantoneOverrides, dashboardRemarksMap, dailyConclusions, deletedOrders, archiveMonthCounts
  });
  latestBoardDataRef.current = {
    boardName, orders, processes, offDays, ovtDays, ovtConfigs, modelLeadTimes, modelCatalogue, materialList, pantoneOverrides, dashboardRemarksMap, dailyConclusions, deletedOrders, archiveMonthCounts
  };

  const cloudHydratedRef = useRef(false);
  const [isCloudHydrated, setIsCloudHydrated] = useState<boolean>(false);
  const safePersistBoardToFirestore = useCallback((boardToSave: Partial<Board>, immediate: boolean = false, force: boolean = false) => {
    if (isReadOnly || cloudSchemaVersionRef.current > SUPPORTED_BOARD_SCHEMA_VERSION) return;

    const isQuotaActive = isQuotaExceeded || localStorage.getItem('farrasi_quota_exceeded') === 'true';

    // Merge into globalPendingBoardToSave so subsequent rapid edits never drop properties
    globalPendingBoardToSave = {
      ...(globalPendingBoardToSave || {}),
      ...boardToSave
    };

    const currentBoardData = latestBoardDataRef.current;
    const fullBoard: Board = {
      id: 'default',
      name: globalPendingBoardToSave.name || boardToSave.name || currentBoardData.boardName || 'Main Board',
      orders: globalPendingBoardToSave.orders !== undefined ? globalPendingBoardToSave.orders : (boardToSave.orders !== undefined ? boardToSave.orders : currentBoardData.orders),
      processes: globalPendingBoardToSave.processes !== undefined ? globalPendingBoardToSave.processes : (boardToSave.processes !== undefined ? boardToSave.processes : currentBoardData.processes),
      offDays: globalPendingBoardToSave.offDays !== undefined ? globalPendingBoardToSave.offDays : (boardToSave.offDays !== undefined ? boardToSave.offDays : currentBoardData.offDays),
      ovtDays: globalPendingBoardToSave.ovtDays !== undefined ? globalPendingBoardToSave.ovtDays : (boardToSave.ovtDays !== undefined ? boardToSave.ovtDays : currentBoardData.ovtDays),
      ovtConfigs: globalPendingBoardToSave.ovtConfigs !== undefined ? globalPendingBoardToSave.ovtConfigs : (boardToSave.ovtConfigs !== undefined ? boardToSave.ovtConfigs : currentBoardData.ovtConfigs),
      modelLeadTimes: globalPendingBoardToSave.modelLeadTimes !== undefined ? globalPendingBoardToSave.modelLeadTimes : (boardToSave.modelLeadTimes !== undefined ? boardToSave.modelLeadTimes : currentBoardData.modelLeadTimes),
      modelCatalogue: globalPendingBoardToSave.modelCatalogue !== undefined ? globalPendingBoardToSave.modelCatalogue : (boardToSave.modelCatalogue !== undefined ? boardToSave.modelCatalogue : currentBoardData.modelCatalogue),
      materialList: globalPendingBoardToSave.materialList !== undefined ? globalPendingBoardToSave.materialList : (boardToSave.materialList !== undefined ? boardToSave.materialList : currentBoardData.materialList),
      pantoneOverrides: globalPendingBoardToSave.pantoneOverrides !== undefined ? globalPendingBoardToSave.pantoneOverrides : (boardToSave.pantoneOverrides !== undefined ? boardToSave.pantoneOverrides : currentBoardData.pantoneOverrides),
      dashboardRemarksMap: globalPendingBoardToSave.dashboardRemarksMap !== undefined ? globalPendingBoardToSave.dashboardRemarksMap : (boardToSave.dashboardRemarksMap !== undefined ? boardToSave.dashboardRemarksMap : currentBoardData.dashboardRemarksMap),
      dailyConclusions: globalPendingBoardToSave.dailyConclusions !== undefined ? globalPendingBoardToSave.dailyConclusions : (boardToSave.dailyConclusions !== undefined ? boardToSave.dailyConclusions : currentBoardData.dailyConclusions),
      deletedOrders: globalPendingBoardToSave.deletedOrders !== undefined ? globalPendingBoardToSave.deletedOrders : (boardToSave.deletedOrders !== undefined ? boardToSave.deletedOrders : currentBoardData.deletedOrders),
      archiveMonthCounts: globalPendingBoardToSave.archiveMonthCounts !== undefined ? globalPendingBoardToSave.archiveMonthCounts : (boardToSave.archiveMonthCounts !== undefined ? boardToSave.archiveMonthCounts : currentBoardData.archiveMonthCounts),
      updatedAt: new Date().toISOString()
    };

    // Keep local cache up to date immediately for instantaneous offline UX (without checkpoints)
    try {
      localStorage.setItem('po_kanban_main_board', JSON.stringify(fullBoard));
    } catch (e) {
      console.warn('[LocalCache] Failed to write board to localStorage:', e);
    }

    // Cloud writes are skipped in quota mode, but the local copy above is already saved
    if (isQuotaActive) {
      setToastMessage('Cloud saving is paused (quota reached). This change is saved on this device only.');
      return;
    }

     // Never write an empty board, even when forced
    if (Array.isArray(fullBoard.orders) && fullBoard.orders.length === 0) {
      console.warn('[SafeGuard] Refusing to push 0 orders to Firestore.');
      return;
    }
    // Do not write anything to the cloud until this device has loaded the cloud board once
    if (!cloudHydratedRef.current) {
      console.warn('[SafeGuard] Cloud board not loaded yet. Keeping changes on this device only.');
      setToastMessage('Not connected to the cloud yet. This change is saved on this device only.');
      return;
    }

    const currentHash = getBoardFingerprint(fullBoard);
    if (!force && currentHash && currentHash === globalLastSavedHash) {
      // Content has not changed - strictly skip write to preserve Firestore quota
      logFirebaseWriteSkipped({
        path: 'boards/default',
        caller: 'safePersistBoardToFirestore',
        reason: 'Fingerprint identical to last saved state',
        hashSnippet: currentHash.slice(0, 16)
      });
      globalPendingBoardToSave = null;
      globalUnsavedChangesCount = 0;
      setUnsavedChangesCount(0);
      return;
    }

    if (!immediate) {
      globalUnsavedChangesCount++;
      setUnsavedChangesCount(globalUnsavedChangesCount);
    }

    if (globalPendingSaveTimeout) {
      clearTimeout(globalPendingSaveTimeout);
      globalPendingSaveTimeout = null;
    }

    const executeWrite = async () => {
      if (globalIsWriting) {
        // If a write is currently in-flight, reschedule after it finishes
        globalPendingSaveTimeout = setTimeout(executeWrite, 1000);
        return;
      }

      const now = Date.now();
      // Keep timestamps within last 60 seconds
      globalWriteTimestamps = globalWriteTimestamps.filter(t => now - t < 60000);

      // Hard quota protection: Maximum 10 writes per minute
      if (globalWriteTimestamps.length >= 10) {
        console.warn(`[LoopGuard] Rate limit: ${globalWriteTimestamps.length} writes in last 60s. Throttling to protect Firestore free tier.`);
        const oldest = globalWriteTimestamps[0];
        const waitMs = Math.max(2000, 60000 - (now - oldest) + 500);
        logFirebaseWriteThrottled({
          path: 'boards/default',
          caller: 'safePersistBoardToFirestore',
          reason: 'Hard quota rate limit (max 10 writes/60s)',
          delayMs: waitMs,
          currentRate: globalWriteTimestamps.length
        });
        globalPendingSaveTimeout = setTimeout(executeWrite, waitMs);
        return;
      }

      // Enforce minimum 1.5 second gap between consecutive writes
      const timeSinceLastWrite = now - globalLastWriteFinished;
      if (timeSinceLastWrite < 1500) {
        logFirebaseWriteThrottled({
          path: 'boards/default',
          caller: 'safePersistBoardToFirestore',
          reason: 'Cooldown gap (1.5s between writes)',
          delayMs: 1500 - timeSinceLastWrite,
          currentRate: globalWriteTimestamps.length
        });
        globalPendingSaveTimeout = setTimeout(executeWrite, 1500 - timeSinceLastWrite);
        return;
      }

      // Double-check hash in case an incoming snapshot or another write already synced it
      if (!force && currentHash === globalLastSavedHash) {
        logFirebaseWriteSkipped({
          path: 'boards/default',
          caller: 'safePersistBoardToFirestore',
          reason: 'Fingerprint verified identical before dispatch',
          hashSnippet: currentHash.slice(0, 16)
        });
        globalPendingBoardToSave = null;
        globalUnsavedChangesCount = 0;
        setUnsavedChangesCount(0);
        return;
      }

      globalPendingSaveTimeout = null;
      globalIsWriting = true;
      globalWriteTimestamps.push(now);
      globalLastSavedHash = currentHash;

      setIsSyncing(true);
      console.log(`[Firestore Write] Executing write #${globalWriteTimestamps.length} in last minute to 'boards/default'...`);
      
      const cleanedOrders = (fullBoard.orders || [])
        .filter(o => 
          o.orderNumber !== 'PO-207' && o.id !== 'PO-207' &&
          o.orderNumber?.toUpperCase() !== 'HAFSAH0920' && o.id?.toUpperCase() !== 'HAFSAH0920'
        )
        .map(migrateNurrahOrder);
      const ordersCompressed = LZString.compressToBase64(JSON.stringify(cleanedOrders));

      let offDaysCompressed: string | null = null;
      if (fullBoard.offDays && fullBoard.offDays.length > 0) {
        try {
          offDaysCompressed = LZString.compressToBase64(JSON.stringify(fullBoard.offDays));
        } catch (e) {}
      }

      let ovtDaysCompressed: string | null = null;
      if (fullBoard.ovtDays && fullBoard.ovtDays.length > 0) {
        try {
          ovtDaysCompressed = LZString.compressToBase64(JSON.stringify(fullBoard.ovtDays));
        } catch (e) {}
      }

      let modelCatalogueCompressed: string | null = null;
      if (fullBoard.modelCatalogue && fullBoard.modelCatalogue.length > 0) {
        try {
          const normCat = fullBoard.modelCatalogue.map(m => ({
            ...m,
            name: normalizeNurrahModelName(m.name)
          }));
          modelCatalogueCompressed = LZString.compressToBase64(JSON.stringify(normCat));
        } catch (e) {}
      }

      let ovtConfigsCompressed: string | null = null;
      if (fullBoard.ovtConfigs && Object.keys(fullBoard.ovtConfigs).length > 0) {
        try {
          ovtConfigsCompressed = LZString.compressToBase64(JSON.stringify(fullBoard.ovtConfigs));
        } catch (e) {}
      }

      let modelLeadTimesCompressed: string | null = null;
      if (fullBoard.modelLeadTimes && Object.keys(fullBoard.modelLeadTimes).length > 0) {
        try {
          const normLeadTimes: ModelLeadTimesMap = {};
          Object.entries(fullBoard.modelLeadTimes).forEach(([k, v]) => {
            const newKey = /nurrah/i.test(k)
              ? k.replace(/nurrah/gi, (m) => m === m.toUpperCase() ? 'NURAH' : 'Nurah')
              : k;
            normLeadTimes[newKey] = v;
          });
          modelLeadTimesCompressed = LZString.compressToBase64(JSON.stringify(normLeadTimes));
        } catch (e) {}
      }

      let dashboardRemarksMapCompressed: string | null = null;
      if (fullBoard.dashboardRemarksMap && Object.keys(fullBoard.dashboardRemarksMap).length > 0) {
        try {
          dashboardRemarksMapCompressed = LZString.compressToBase64(JSON.stringify(fullBoard.dashboardRemarksMap));
        } catch (e) {}
      }

      let dailyConclusionsCompressed: string | null = null;
      if (fullBoard.dailyConclusions && Object.keys(fullBoard.dailyConclusions).length > 0) {
        try {
          dailyConclusionsCompressed = LZString.compressToBase64(JSON.stringify(fullBoard.dailyConclusions));
        } catch (e) {}
      }

      let deletedOrdersCompressed: string | null = null;
      if (fullBoard.deletedOrders && fullBoard.deletedOrders.length > 0) {
        try {
          deletedOrdersCompressed = LZString.compressToBase64(JSON.stringify(fullBoard.deletedOrders.slice(0, 500)));
        } catch (e) {}
      }

      let pantoneOverridesCompressed: string | null = null;
      try {
        pantoneOverridesCompressed = LZString.compressToBase64(JSON.stringify(fullBoard.pantoneOverrides || {}));
      } catch (e) {}

      let materialListCompressed: string | null = null;
      try {
        materialListCompressed = LZString.compressToBase64(JSON.stringify(fullBoard.materialList || []));
      } catch (e) {}

      const nextRevision = readLastSeenRevision() + 1;
      const firestorePayload: Record<string, any> = {
        id: 'default',
        name: fullBoard.name || 'Main Board',
        orderCount: cleanedOrders.length,
        ordersCompressed,
        offDaysCompressed,
        ovtDaysCompressed,
        modelCatalogueCompressed,
        materialListCompressed,
        pantoneOverridesCompressed,
        customMonthsCompressed: null,
        ovtConfigsCompressed,
        modelLeadTimesCompressed,
        dashboardRemarksMapCompressed,
        dailyConclusionsCompressed,
        deletedOrdersCompressed,
        processes: fullBoard.processes || [],
        archiveMonthCounts: fullBoard.archiveMonthCounts || {},
        archivedOrderIds: archivedIdsRef.current,
        revision: nextRevision,
        schemaVersion: SUPPORTED_BOARD_SCHEMA_VERSION,
        updatedAt: fullBoard.updatedAt || new Date().toISOString()
      };

      const step0Breakdown = computeStep0BoardBreakdown(firestorePayload, []);
      const writeLogId = logFirebaseWriteStart({
        path: 'boards/default',
        type: 'setDoc',
        caller: 'safePersistBoardToFirestore',
        summary: `Persisting board 'default' (${cleanedOrders.length} orders) [Total: ${step0Breakdown.totalDocKiB} KiB | Orders: ${step0Breakdown.fieldSizesKiB.orders} KiB, Conclusions: ${step0Breakdown.fieldSizesKiB.dailyConclusions} KiB]`,
        payload: firestorePayload,
        extraDetails: { step0Breakdown }
      });

      try {
        const boardDocRef = doc(db, 'boards', 'default');
        await setDoc(boardDocRef, firestorePayload, { merge: true });
        saveLastSeenRevision(nextRevision);
        logFirebaseWriteSuccess(writeLogId, { orderCount: cleanedOrders.length });
        console.log(`[Firestore Write] Successfully persisted 'boards/default' to Firestore (${step0Breakdown.totalDocKiB} KiB total).`);

        // Keep public FG ETA projection in sync for unauthenticated viewers
        try {
          const publicPayload = buildPublicFgEtaPayload({
            orders: cleanedOrders,
            processes: fullBoard.processes || [],
            offDays: fullBoard.offDays || [],
            ovtDays: fullBoard.ovtDays || [],
            ovtConfigs: fullBoard.ovtConfigs || {},
            modelLeadTimes: fullBoard.modelLeadTimes || {},
            modelCatalogue: fullBoard.modelCatalogue || [],
            pantoneOverrides: fullBoard.pantoneOverrides || {},
            sourceRevision: nextRevision,
            updatedAt: firestorePayload.updatedAt,
          });
          const pubHash = computePublicFgEtaPayloadHash(publicPayload);
          if (globalLastWrittenPublicFgEtaHash !== null && pubHash === globalLastWrittenPublicFgEtaHash) {
            logFirebaseWriteSkipped({
              path: 'public_fg_eta/default',
              caller: 'safePersistBoardToFirestore (public FG ETA projection)',
              reason: 'Public FG ETA payload hash unchanged since last session write',
              hashSnippet: pubHash
            });
          } else {
            const pubWriteId = logFirebaseWriteStart({
              path: 'public_fg_eta/default',
              type: 'setDoc',
              caller: 'safePersistBoardToFirestore (public FG ETA projection)',
              summary: `Updated public FG ETA projection (${publicPayload.orderCount} eligible orders)`,
              payload: publicPayload,
            });
            await setDoc(doc(db, 'public_fg_eta', 'default'), publicPayload);
            globalLastWrittenPublicFgEtaHash = pubHash;
            lastCheckedPublicFgEtaRevRef.current = nextRevision;
            logFirebaseWriteSuccess(pubWriteId, { orderCount: publicPayload.orderCount });
          }
        } catch (pubErr: any) {
          console.warn('[PublicFGETA] Failed to sync public FG ETA projection:', JSON.stringify(buildFirestoreErrorInfo(pubErr, OperationType.WRITE, 'public_fg_eta/default')));
        }

        globalPendingBoardToSave = null;
        globalUnsavedChangesCount = 0;
        setUnsavedChangesCount(0);
        const nowTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        setLastSavedTimeStr(nowTime);
      } catch (err: any) {
        logFirebaseWriteError(writeLogId, err);
        // Reset last saved hash on failure so subsequent retries are not blocked
        globalLastSavedHash = '';
        if (err?.code === 'resource-exhausted' || (err?.message && (err.message.includes('Quota') || err.message.includes('quota') || err.message.includes('resource-exhausted')))) {
          markQuotaExceeded();
        } else {
          console.warn("Error persisting board to Firestore:", err);
          setToastMessage(`Cloud save failed (${err?.code || err?.message || 'unknown error'}). This change is only on this device.`);
        }
      } finally {
        globalIsWriting = false;
        globalLastWriteFinished = Date.now();
        setIsSyncing(false);
      }
    };

    if (immediate) {
      executeWrite();
    } else {
      // Solution B: Smart Batching mode
      // User changes persist to local state & localStorage instantly with zero delay.
      // Auto-saves to cloud after 60s of idle time, or immediately upon pressing 'Save Changes' or Ctrl+S.
      globalPendingSaveTimeout = setTimeout(executeWrite, 60000);
    }
    // Board state items read via latestBoardDataRef.current to give safePersistBoardToFirestore a stable identity
  }, [isReadOnly, isQuotaExceeded, getBoardFingerprint]);

  const handleManualSaveBoard = useCallback(() => {
    if (isReadOnly || isSyncing) return;
    if (!cloudHydratedRef.current) {
      setToastMessage('Still loading from the cloud. Please wait a moment, then save again.');
      return;
    }
    if (globalPendingSaveTimeout) {
      clearTimeout(globalPendingSaveTimeout);
      globalPendingSaveTimeout = null;
    }
    safePersistBoardToFirestore({}, true, true);
  }, [isReadOnly, isSyncing, safePersistBoardToFirestore]);

  // Keyboard shortcuts: Ctrl+S / Cmd+S to save, Ctrl+K / Cmd+K for Global Quick Search
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        handleManualSaveBoard();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        if (!currentUser) return;
        e.preventDefault();
        setIsGlobalSearchOpen(prev => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleManualSaveBoard, currentUser]);

  // Warn if user attempts to leave browser with pending batch changes
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (unsavedChangesCount > 0) {
        e.preventDefault();
        e.returnValue = 'You have unsaved changes in your batch. Click Save Changes before leaving.';
        return e.returnValue;
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [unsavedChangesCount]);

  // Load from Firestore on mount (strictly single-doc listener to 'boards/default')
  useEffect(() => {
    if (!currentUserId) {
      return;
    }

    setIsSyncing(true);
    const savedLogs = localStorage.getItem('po_kanban_sync_logs');
    if (savedLogs) {
      try {
        setSyncLogs(JSON.parse(savedLogs));
      } catch (e) {}
    }

    // Direct single-document listener to 'boards/default' (No querying collections or other boards)
    const defaultBoardRef = doc(db, 'boards', 'default');
    const unsubscribe = onSnapshot(defaultBoardRef, (docSnap) => {
      if (!docSnap.exists()) {
        // Only trust "document missing" once the server has answered (not a cold offline cache),
        // so the very first save can create the board document.
        if (!(docSnap as any).metadata?.fromCache) {
          cloudHydratedRef.current = true;
          setIsCloudHydrated(true);
          cloudSchemaVersionRef.current = SUPPORTED_BOARD_SCHEMA_VERSION;
          setCloudSchemaVersion(SUPPORTED_BOARD_SCHEMA_VERSION);
        }
        setIsSyncing(false);
        try {
          const saved = localStorage.getItem('po_kanban_main_board');
          if (saved) {
            const parsed = JSON.parse(saved);
            if (parsed?.orders && Array.isArray(parsed.orders) && parsed.orders.length > 0) {
              setOrders(prev => prev.length === 0 ? parsed.orders : prev);
            }
          }
        } catch (e) {}
        return;
      }

      const boardData = docSnap.data() as any;
      const docSchemaVersion = Number(boardData.schemaVersion) || 1;
      cloudSchemaVersionRef.current = docSchemaVersion;
      setCloudSchemaVersion(docSchemaVersion);
      if (docSchemaVersion > SUPPORTED_BOARD_SCHEMA_VERSION) {
        setIsSchemaTooNew(true);
        setToastMessage('Please refresh the app — a newer database version is active.');
      } else {
        setIsSchemaTooNew(false);
      }

      let name = boardData.name || 'Main Board';
      if (name === 'Primary Factory Line') {
        name = 'Main Board';
      }

      // Decompress orders if stored compressed, or fallback to legacy uncompressed orders
      let rawOrders: ProductionOrder[] = [];
      if (boardData.ordersCompressed) {
        try {
          const decomp = LZString.decompressFromBase64(boardData.ordersCompressed);
          if (decomp) {
            rawOrders = JSON.parse(decomp);
          }
        } catch (err) {
          console.error("[Firestore] Decompress orders error:", err);
        }
      }
      if ((!rawOrders || rawOrders.length === 0) && Array.isArray(boardData.orders)) {
        rawOrders = boardData.orders;
      }

      // Keep reading legacy checkpointsCompressed only as a fallback when schemaVersion < 2
      if (docSchemaVersion < 2) {
        const legacyList = decodeLegacyCheckpointsFromBoardData(boardData);
        legacyCheckpointsRef.current = legacyList;
        setLegacyCheckpointCount(legacyList.length);
      } else {
        legacyCheckpointsRef.current = [];
        setLegacyCheckpointCount(0);
      }

      let rawOffDays: string[] = [];
      let hasOffDaysData = false;
      if (boardData.offDaysCompressed) {
        try {
          const decomp = LZString.decompressFromBase64(boardData.offDaysCompressed);
          if (decomp) {
            rawOffDays = JSON.parse(decomp);
            hasOffDaysData = true;
          }
        } catch (err) {}
      }
      if (!hasOffDaysData && Array.isArray(boardData.offDays)) {
        rawOffDays = boardData.offDays;
        hasOffDaysData = true;
      }

      let rawOvtDays: string[] = [];
      let hasOvtDaysData = false;
      if (boardData.ovtDaysCompressed) {
        try {
          const decomp = LZString.decompressFromBase64(boardData.ovtDaysCompressed);
          if (decomp) {
            rawOvtDays = JSON.parse(decomp);
            hasOvtDaysData = true;
          }
        } catch (err) {}
      }
      if (!hasOvtDaysData && Array.isArray(boardData.ovtDays)) {
        rawOvtDays = boardData.ovtDays;
        hasOvtDaysData = true;
      }

      let rawModelCatalogue: ModelCatalogueItem[] = [];
      let hasModelCatalogueData = false;
      if (boardData.modelCatalogueCompressed) {
        try {
          const decomp = LZString.decompressFromBase64(boardData.modelCatalogueCompressed);
          if (decomp) {
            rawModelCatalogue = JSON.parse(decomp);
            hasModelCatalogueData = true;
          }
        } catch (err) {}
      }
      if (!hasModelCatalogueData && Array.isArray(boardData.modelCatalogue)) {
        rawModelCatalogue = boardData.modelCatalogue;
        hasModelCatalogueData = true;
      }

      let rawMaterialList: MaterialItem[] | undefined = undefined;
      let hasMaterialListData = false;
      if (typeof boardData.materialListCompressed === 'string' && boardData.materialListCompressed.length > 0) {
        try {
          const decomp = LZString.decompressFromBase64(boardData.materialListCompressed);
          if (decomp) {
            rawMaterialList = JSON.parse(decomp);
            hasMaterialListData = true;
          }
        } catch (err) {}
      } else if (boardData.materialListCompressed === null) {
        rawMaterialList = [];
        hasMaterialListData = true;
      }
      if (!hasMaterialListData && Array.isArray(boardData.materialList)) {
        rawMaterialList = boardData.materialList;
        hasMaterialListData = true;
      }

      let rawOvtConfigs: OvertimeConfigsMap = {};
      let hasOvtConfigsData = false;
      if (boardData.ovtConfigsCompressed) {
        try {
          const decomp = LZString.decompressFromBase64(boardData.ovtConfigsCompressed);
          if (decomp) {
            rawOvtConfigs = JSON.parse(decomp);
            hasOvtConfigsData = true;
          }
        } catch (err) {}
      }
      if (!hasOvtConfigsData && boardData.ovtConfigs && typeof boardData.ovtConfigs === 'object') {
        rawOvtConfigs = boardData.ovtConfigs;
        hasOvtConfigsData = true;
      }

      let rawModelLeadTimes: ModelLeadTimesMap = {};
      let hasModelLeadTimesData = false;
      if (boardData.modelLeadTimesCompressed) {
        try {
          const decomp = LZString.decompressFromBase64(boardData.modelLeadTimesCompressed);
          if (decomp) {
            rawModelLeadTimes = JSON.parse(decomp);
            hasModelLeadTimesData = true;
          }
        } catch (err) {}
      }
      if (!hasModelLeadTimesData && boardData.modelLeadTimes && typeof boardData.modelLeadTimes === 'object') {
        rawModelLeadTimes = boardData.modelLeadTimes;
        hasModelLeadTimesData = true;
      }

      let rawDashboardRemarksMap: Record<string, string> = {};
      let hasDashboardRemarksMapData = false;
      if (boardData.dashboardRemarksMapCompressed) {
        try {
          const decomp = LZString.decompressFromBase64(boardData.dashboardRemarksMapCompressed);
          if (decomp) {
            rawDashboardRemarksMap = JSON.parse(decomp);
            hasDashboardRemarksMapData = true;
          }
        } catch (err) {}
      }
      if (!hasDashboardRemarksMapData && boardData.dashboardRemarksMap && typeof boardData.dashboardRemarksMap === 'object') {
        rawDashboardRemarksMap = boardData.dashboardRemarksMap;
        hasDashboardRemarksMapData = true;
      }

      let rawDailyConclusions: DailyConclusionsMap = {};
      let hasDailyConclusionsData = false;
      if (boardData.dailyConclusionsCompressed) {
        try {
          const decomp = LZString.decompressFromBase64(boardData.dailyConclusionsCompressed);
          if (decomp) {
            rawDailyConclusions = JSON.parse(decomp);
            hasDailyConclusionsData = true;
          }
        } catch (err) {}
      }
      if (!hasDailyConclusionsData && boardData.dailyConclusions && typeof boardData.dailyConclusions === 'object') {
        rawDailyConclusions = boardData.dailyConclusions;
        hasDailyConclusionsData = true;
      }

      let rawDeletedOrders: DeletedOrderRecord[] | undefined = undefined;
      let hasDeletedOrdersData = false;
      if (typeof boardData.deletedOrdersCompressed === 'string' && boardData.deletedOrdersCompressed.length > 0) {
        try {
          const decomp = LZString.decompressFromBase64(boardData.deletedOrdersCompressed);
          if (decomp) {
            const parsed = JSON.parse(decomp);
            if (Array.isArray(parsed)) {
              rawDeletedOrders = parsed;
              hasDeletedOrdersData = true;
            }
          }
        } catch (err) {}
      } else if (boardData.deletedOrdersCompressed === null) {
        rawDeletedOrders = [];
        hasDeletedOrdersData = true;
      }
      if (!hasDeletedOrdersData && Array.isArray(boardData.deletedOrders)) {
        rawDeletedOrders = boardData.deletedOrders;
        hasDeletedOrdersData = true;
      }

      let hasNurrahMigration = false;
      const cleanedOrders = (rawOrders || [])
        .filter(o => 
          o.orderNumber !== 'PO-207' && o.id !== 'PO-207' &&
          o.orderNumber?.toUpperCase() !== 'HAFSAH0920' && o.id?.toUpperCase() !== 'HAFSAH0920'
        )
        .map(o => {
          const m = migrateNurrahOrder(o);
          if (m !== o) hasNurrahMigration = true;
          return m;
        });

      const cleanedCatalogue = rawModelCatalogue.map(m => {
        const normName = normalizeNurrahModelName(m.name);
        if (normName !== m.name) {
          hasNurrahMigration = true;
          return { ...m, name: normName };
        }
        return m;
      });

      const cleanedLeadTimes: ModelLeadTimesMap = {};
      Object.entries(rawModelLeadTimes).forEach(([key, val]) => {
        if (/nurrah/i.test(key)) {
          hasNurrahMigration = true;
          const newKey = key.replace(/nurrah/gi, (m) => m === m.toUpperCase() ? 'NURAH' : 'Nurah');
          cleanedLeadTimes[newKey] = val;
        } else {
          cleanedLeadTimes[key] = val;
        }
      });
      
      let rawPantoneOverrides: Record<string, PantoneColorSpec> | undefined = undefined;
      let hasPantoneOverridesData = false;
      if (typeof boardData.pantoneOverridesCompressed === 'string' && boardData.pantoneOverridesCompressed.length > 0) {
        try {
          const decomp = LZString.decompressFromBase64(boardData.pantoneOverridesCompressed);
          if (decomp) {
            rawPantoneOverrides = JSON.parse(decomp);
            hasPantoneOverridesData = true;
          }
        } catch (err) {}
      } else if (boardData.pantoneOverridesCompressed === null) {
        rawPantoneOverrides = {};
        hasPantoneOverridesData = true;
      }
      if (!hasPantoneOverridesData && boardData.pantoneOverrides && typeof boardData.pantoneOverrides === 'object') {
        rawPantoneOverrides = boardData.pantoneOverrides;
        hasPantoneOverridesData = true;
      }

      const singleBoard: Board = {
        ...boardData,
        id: 'default',
        name,
        orders: cleanedOrders,
        offDays: rawOffDays,
        ovtDays: rawOvtDays,
        modelCatalogue: cleanedCatalogue,
        ...(hasMaterialListData ? { materialList: rawMaterialList } : {}),
        ...(hasPantoneOverridesData ? { pantoneOverrides: rawPantoneOverrides } : {}),
        ovtConfigs: rawOvtConfigs,
        modelLeadTimes: cleanedLeadTimes,
        dashboardRemarksMap: rawDashboardRemarksMap,
        dailyConclusions: rawDailyConclusions,
        ...(hasDeletedOrdersData ? { deletedOrders: rawDeletedOrders } : {})
      };

      const archivedIdsForSnapshot = mergeArchivedIds(boardData.archivedOrderIds);
      const cloudKeptOrders = archivedIdsForSnapshot.size > 0
        ? singleBoard.orders.filter(o => !(o?.id && archivedIdsForSnapshot.has(o.id)))
        : singleBoard.orders;
      const authoritativeCloudBoard: Board = cloudKeptOrders.length !== singleBoard.orders.length
        ? { ...singleBoard, orders: cloudKeptOrders }
        : singleBoard;
      lastCloudBoardSnapshotRef.current = authoritativeCloudBoard;

      let reconciledBoard: Board;
      let localWonCount = 0;
      let localOnlyCount = 0;
      let shouldPushToCloud = false;
      let cloudRegressed = false;

      if (isConfirmedReadOnlyRef.current) {
        // Read-only viewers cannot make local edits: Cloud is 100% authoritative.
        // Never merge stale localStorage orders or local tombstones into Viewer state.
        reconciledBoard = authoritativeCloudBoard;
      } else {
        // 1. Read existing local board from localStorage to compare
        let localBoard: Board | null = null;
        try {
          const saved = localStorage.getItem('po_kanban_main_board');
          if (saved) {
            const parsed = JSON.parse(saved);
            if (parsed && typeof parsed === 'object') {
              delete parsed.checkpoints;
              delete parsed.checkpointsCompressed;
              localBoard = parsed;
            }
          }
        } catch (e) {}
        if (localBoard) {
          const localCustomPantone = getCustomPantoneOverrides();
          if ((!localBoard.pantoneOverrides || Object.keys(localBoard.pantoneOverrides).length === 0) && Object.keys(localCustomPantone).length > 0) {
            localBoard = { ...localBoard, pantoneOverrides: localCustomPantone };
          }
        }

        // 2. Read locally deleted order IDs so deliberately deleted orders aren't resurrected,
        //    removing any keys whose deletion record was explicitly restored in the cloud.
        let deletedOrderIds = new Set<string>();
        try {
          const savedDeleted = localStorage.getItem('po_kanban_deleted_orders');
          if (savedDeleted) {
            const parsedDeleted = JSON.parse(savedDeleted);
            if (Array.isArray(parsedDeleted)) {
              deletedOrderIds = new Set(parsedDeleted);
            }
          }
        } catch (e) {}

        if (Array.isArray(singleBoard.deletedOrders) && deletedOrderIds.size > 0) {
          const restoredKeys = new Set<string>();
          singleBoard.deletedOrders.forEach(rec => {
            if (rec?.restoredAt && rec.order) {
              if (rec.order.id) restoredKeys.add(rec.order.id);
              if (rec.order.orderNumber) restoredKeys.add(rec.order.orderNumber);
            }
          });
          if (restoredKeys.size > 0) {
            let changed = false;
            restoredKeys.forEach(k => {
              if (deletedOrderIds.delete(k)) changed = true;
            });
            if (changed) {
              const updatedDeletedArr = Array.from(deletedOrderIds);
              setDeletedOrderNumbers(updatedDeletedArr);
              try { localStorage.setItem('po_kanban_deleted_orders', JSON.stringify(updatedDeletedArr)); } catch (e) {}
            }
          }
        }

        // 3. Reconcile Cloud Board and Local Board based on latest Actual Stage Dates (Cut, Sew, FG)
        const lastSeenRevision = readLastSeenRevision();
        cloudRegressed = isCloudRollback(boardData.revision, lastSeenRevision);
        const reconcileRes = reconcileBoardData(localBoard, singleBoard, deletedOrderIds, {
          knownIds: readKnownIds(),
          cloudRegressed,
          preferOnTie: 'cloud',
          archivedIds: archivedIdsForSnapshot
        });
        reconciledBoard = reconcileRes.reconciledBoard;
        localWonCount = reconcileRes.localWonCount;
        localOnlyCount = reconcileRes.localOnlyCount;
        shouldPushToCloud = reconcileRes.shouldPushToCloud;

        console.log(`[Snapshot Sync] ${reconcileRes.summary}`);
        if (cloudRegressed) {
          console.warn('[Snapshot Sync] Cloud revision is older than what this device last saw. Trusting this device and re-pushing.');
          setToastMessage('Cloud data looked older than this device. Restoring the newer local data to the cloud.');
        }
      }

      const incomingHash = getBoardFingerprint(reconciledBoard);
      // Protect active in-flight, throttled, or batched edits from being overwritten by delayed network echoes
      if (
        !isConfirmedReadOnlyRef.current &&
        (globalUnsavedChangesCount > 0 ||
          globalPendingBoardToSave !== null ||
          globalIsWriting ||
          globalPendingSaveTimeout !== null) &&
        incomingHash !== globalLastSavedHash
      ) {
        console.log('[Snapshot] Skipping snapshot hydration because local uncommitted or in-flight write is active.');
        setIsSyncing(false);
        return;
      }

      // Remember what the cloud confirmed (skip our own unconfirmed echoes and rolled-back copies)
      if (!cloudRegressed && !docSnap.metadata.hasPendingWrites) {
        saveLastSeenRevision(Number(boardData.revision) || 0);
        saveKnownIds(cloudKeptOrders.map(o => o.id));
      }

      // Pending batch is superseded by the reconciled board below
      globalPendingBoardToSave = null;

      // Set hash so incoming snapshot never triggers an echo write unless local has newer actual dates or migration
      globalLastSavedHash = (hasNurrahMigration || shouldPushToCloud) ? '' : incomingHash;
      globalUnsavedChangesCount = 0;
      setUnsavedChangesCount(0);
      cloudHydratedRef.current = true;
      setIsCloudHydrated(true);
      // Hydrate all single-board states using the reconciled latest data
      setOrders(reconciledBoard.orders);
      setBoardName(reconciledBoard.name);
      if (reconciledBoard.processes && Array.isArray(reconciledBoard.processes)) setProcesses(reconciledBoard.processes);
      if (reconciledBoard.offDays && Array.isArray(reconciledBoard.offDays)) setOffDays(reconciledBoard.offDays);
      if (boardData.archiveMonthCounts && typeof boardData.archiveMonthCounts === 'object') {
        setArchiveMonthCounts(boardData.archiveMonthCounts);
      }
      if (reconciledBoard.ovtDays && Array.isArray(reconciledBoard.ovtDays)) setOvtDays(reconciledBoard.ovtDays);
      if (reconciledBoard.ovtConfigs) setOvtConfigs(reconciledBoard.ovtConfigs);
      if (reconciledBoard.modelLeadTimes || hasNurrahMigration) setModelLeadTimes(reconciledBoard.modelLeadTimes || cleanedLeadTimes);
      if (reconciledBoard.modelCatalogue && Array.isArray(reconciledBoard.modelCatalogue)) {
        setModelCatalogue(reconciledBoard.modelCatalogue);
      }
      if (reconciledBoard.materialList && Array.isArray(reconciledBoard.materialList)) {
        setMaterialList(reconciledBoard.materialList);
      }
      if (reconciledBoard.pantoneOverrides !== undefined) {
        const hydratedPantone = hydrateCustomPantoneOverrides(reconciledBoard.pantoneOverrides);
        setPantoneOverrides(hydratedPantone);
        reconciledBoard.pantoneOverrides = hydratedPantone;
      }
      if (reconciledBoard.dashboardRemarksMap) setDashboardRemarksMap(reconciledBoard.dashboardRemarksMap);
      if (reconciledBoard.dailyConclusions) {
        setDailyConclusions(reconciledBoard.dailyConclusions);
        try {
          localStorage.setItem('isa_daily_conclusions_v1', JSON.stringify(reconciledBoard.dailyConclusions));
        } catch (e) {}
      }
      if (Array.isArray(reconciledBoard.deletedOrders)) {
        setDeletedOrders(reconciledBoard.deletedOrders);
      }

      // Immediately synchronize latestBoardDataRef
      latestBoardDataRef.current = {
        boardName: reconciledBoard.name,
        orders: reconciledBoard.orders,
        processes: reconciledBoard.processes,
        offDays: reconciledBoard.offDays || [],
        ovtDays: reconciledBoard.ovtDays || [],
        ovtConfigs: reconciledBoard.ovtConfigs || {},
        modelLeadTimes: reconciledBoard.modelLeadTimes || {},
        modelCatalogue: reconciledBoard.modelCatalogue || [],
        materialList: reconciledBoard.materialList || [],
        pantoneOverrides: reconciledBoard.pantoneOverrides || {},
        dashboardRemarksMap: reconciledBoard.dashboardRemarksMap || {},
        dailyConclusions: reconciledBoard.dailyConclusions || {},
        deletedOrders: reconciledBoard.deletedOrders || [],
        archiveMonthCounts: boardData.archiveMonthCounts || {}
      };

      // Always save the reconciled latest board to local storage (without checkpoints)
      try {
        const localCacheCopy: any = { ...reconciledBoard };
        delete localCacheCopy.checkpoints;
        delete localCacheCopy.checkpointsCompressed;
        localStorage.setItem('po_kanban_main_board', JSON.stringify(localCacheCopy));
      } catch (e) {}

      const snapshotAllowsWrites = !isReadOnlyRef.current && docSchemaVersion <= SUPPORTED_BOARD_SCHEMA_VERSION;
      // If local data had newer actual stage dates (or local-only orders), push to Cloud so Cloud is updated and never reverts again
      if ((shouldPushToCloud || hasNurrahMigration) && snapshotAllowsWrites) {
        console.log(`[Snapshot] Local data has newer actual stages or migration. Pushing latest state to Cloud Firestore...`);
        safePersistBoardToFirestore({
          orders: reconciledBoard.orders,
          modelCatalogue: reconciledBoard.modelCatalogue,
          materialList: reconciledBoard.materialList,
          pantoneOverrides: reconciledBoard.pantoneOverrides,
          modelLeadTimes: reconciledBoard.modelLeadTimes,
          offDays: reconciledBoard.offDays,
          ovtDays: reconciledBoard.ovtDays,
          ovtConfigs: reconciledBoard.ovtConfigs,
          dashboardRemarksMap: reconciledBoard.dashboardRemarksMap,
          dailyConclusions: reconciledBoard.dailyConclusions,
          deletedOrders: reconciledBoard.deletedOrders
        }, true);
        if (localWonCount > 0 || localOnlyCount > 0) {
          setToastMessage(`Synced with Cloud: Latest actual stage data (Cut/Sew/FG) preserved (${reconciledBoard.orders.length} orders).`);
        }
      } else if (snapshotAllowsWrites && reconciledBoard.orders.length > 0 && !(docSnap as any).metadata?.fromCache) {
        // Ensure public_fg_eta/default exists and is caught up to current board revision for unauthenticated viewers
        // Checked once per revision to avoid redundant getDoc reads on snapshot echoes
        const boardRev = Number(boardData.revision) || 0;
        if (boardRev > lastCheckedPublicFgEtaRevRef.current) {
          lastCheckedPublicFgEtaRevRef.current = boardRev;
          getDoc(doc(db, 'public_fg_eta', 'default'))
            .then((pubSnap) => {
              const pubRev = pubSnap.exists() ? Number(pubSnap.data()?.sourceRevision || 0) : -1;
              if (!pubSnap.exists() || pubRev < boardRev) {
                const publicPayload = buildPublicFgEtaPayload({
                  orders: reconciledBoard.orders,
                  processes: reconciledBoard.processes || [],
                  offDays: reconciledBoard.offDays || [],
                  ovtDays: reconciledBoard.ovtDays || [],
                  ovtConfigs: reconciledBoard.ovtConfigs || {},
                  modelLeadTimes: reconciledBoard.modelLeadTimes || {},
                  modelCatalogue: reconciledBoard.modelCatalogue || [],
                  pantoneOverrides: reconciledBoard.pantoneOverrides || {},
                  sourceRevision: boardRev,
                  updatedAt: boardData.updatedAt || new Date().toISOString(),
                });
                const pubHash = computePublicFgEtaPayloadHash(publicPayload);
                return setDoc(doc(db, 'public_fg_eta', 'default'), publicPayload).then(() => {
                  globalLastWrittenPublicFgEtaHash = pubHash;
                });
              }
            })
            .catch((pubErr) => {
              lastCheckedPublicFgEtaRevRef.current = -1;
              console.warn('[PublicFGETA] Auto-backfill check skipped:', JSON.stringify(buildFirestoreErrorInfo(pubErr, OperationType.GET, 'public_fg_eta/default')));
            });
        }
      }

      setIsSyncing(false);
    }, (error: any) => {
      console.warn("[Firestore snapshot error]:", error);
      const isQuota = error?.code === 'resource-exhausted' || 
                      (error?.message && (error.message.includes('Quota') || error.message.includes('quota') || error.message.includes('resource-exhausted')));
      if (isQuota) {
        markQuotaExceeded();
      }
      try {
        const saved = localStorage.getItem('po_kanban_main_board');
        if (saved) {
          const parsed = JSON.parse(saved);
          if (parsed?.orders && Array.isArray(parsed.orders) && parsed.orders.length > 0) {
            setOrders(prev => prev.length === 0 ? parsed.orders : prev);
          }
          if (parsed?.processes && Array.isArray(parsed.processes) && parsed.processes.length > 0) {
            setProcesses(prev => prev.length === 0 ? parsed.processes : prev);
          }
          if (parsed?.offDays && Array.isArray(parsed.offDays)) {
            setOffDays(prev => prev.length === 0 ? parsed.offDays : prev);
          }
          if (parsed?.ovtDays && Array.isArray(parsed.ovtDays)) {
            setOvtDays(prev => prev.length === 0 ? parsed.ovtDays : prev);
          }
          if (parsed?.deletedOrders && Array.isArray(parsed.deletedOrders)) {
            setDeletedOrders(prev => prev.length === 0 ? parsed.deletedOrders : prev);
          }
        }
      } catch (e) {}
      setIsSyncing(false);
    });

    return () => unsubscribe();
  }, [currentUserId, getBoardFingerprint]);

  // If a snapshot arrived before the user's profile finished loading and later confirms they are
  // a read-only viewer, overwrite any stale local-only orders with the authoritative cloud snapshot.
  useEffect(() => {
    if (!isConfirmedReadOnly || !lastCloudBoardSnapshotRef.current) return;
    const cloudBoard = lastCloudBoardSnapshotRef.current;
    setOrders(cloudBoard.orders);
    if (Array.isArray(cloudBoard.deletedOrders)) setDeletedOrders(cloudBoard.deletedOrders);
    latestBoardDataRef.current = {
      ...latestBoardDataRef.current,
      orders: cloudBoard.orders,
      deletedOrders: cloudBoard.deletedOrders || []
    };
    saveKnownIds(cloudBoard.orders.map(o => o.id));
    try {
      const localCacheCopy: any = { ...cloudBoard };
      delete localCacheCopy.checkpoints;
      delete localCacheCopy.checkpointsCompressed;
      localStorage.setItem('po_kanban_main_board', JSON.stringify(localCacheCopy));
    } catch (e) {}
  }, [isConfirmedReadOnly, currentUserId, currentUserProfile?.uid]);

  // Automatic Data Archiving Trigger (Runs once per session shortly after board data is loaded)
  const archivingAttemptedRef = useRef(false);

  useEffect(() => {
    if (archivingAttemptedRef.current) return;
    if (!currentUserId || isReadOnly) return;
    if (!orders || orders.length === 0 || !processes || processes.length === 0) return;

    const sessionKey = 'farrasi_auto_archiving_session_v2';
    if (sessionStorage.getItem(sessionKey)) {
      archivingAttemptedRef.current = true;
      return;
    }

    archivingAttemptedRef.current = true;

    // Small non-blocking delay so user gets instantaneous interactive board first
    const timer = setTimeout(async () => {
      try {
        sessionStorage.setItem(sessionKey, 'in-progress');
        const currentData = latestBoardDataRef.current;
        const result = await runAutomaticArchiving(
          currentData.orders,
          currentData.processes,
          async (remainingOrders, newArchiveMonthCounts) => {
            setOrders(remainingOrders);
            try {
              localStorage.setItem('po_kanban_main_board', JSON.stringify({
                id: 'default',
                name: currentData.boardName || 'Main Board',
                orders: remainingOrders,
                processes: currentData.processes,
                offDays: currentData.offDays,
                ovtDays: currentData.ovtDays,
                ovtConfigs: currentData.ovtConfigs,
                modelLeadTimes: currentData.modelLeadTimes,
                modelCatalogue: currentData.modelCatalogue,
                dashboardRemarksMap: currentData.dashboardRemarksMap,
                deletedOrders: currentData.deletedOrders || [],
                archiveMonthCounts: { ...(currentData.archiveMonthCounts || {}), ...(newArchiveMonthCounts || {}) }
              }));
            } catch (e) {}
            // Merge newly-touched month counts with whatever was already on the board,
            // so months from previous sessions/runs are never lost.
            const mergedCounts = {
              ...(currentData.archiveMonthCounts || {}),
              ...(newArchiveMonthCounts || {})
            };
            setArchiveMonthCounts(mergedCounts);
            // Save remaining orders + updated counts to Firestore in the SAME write
            // (pruning the archived orders from boards/default, no extra write cost).
            // Record the archived ids permanently so no device can bring these orders back
            const remainingIdSet = new Set(remainingOrders.map(o => o.id));
            const newlyArchivedIds = (currentData.orders || [])
              .filter(o => !remainingIdSet.has(o.id))
              .map(o => o.id);
            mergeArchivedIds(newlyArchivedIds);
            await safePersistBoardToFirestore({ orders: remainingOrders, archiveMonthCounts: mergedCounts }, true);
          }
        );

        if (result && result.totalArchived > 0) {
          sessionStorage.setItem(sessionKey, `archived:${result.totalArchived}`);
        } else {
          sessionStorage.setItem(sessionKey, 'checked:0');
        }
      } catch (err) {
        console.error('[Archiving] Auto-archiving failed:', err);
        sessionStorage.removeItem(sessionKey);
      }
    }, 2500);

    return () => clearTimeout(timer);
    // Board state items excluded from deps: latest state accessed via latestBoardDataRef.current; guarded by archivingAttemptedRef and sessionStorage.
  }, [currentUserId, isReadOnly, orders.length > 0 && processes.length > 0, safePersistBoardToFirestore]);

  // One-time backfill: record the ids of everything already in the archive (archived before this
  // protection existed) and remove any of those orders that have crept back onto the live board.
  const archivedBackfillRef = useRef(false);
  useEffect(() => {
    if (archivedBackfillRef.current) return;
    if (!currentUserId || isReadOnly) return;
    if (!(orders.length > 0)) return;

    let cancelled = false;
    let tries = 0;
    const timer = setInterval(async () => {
      tries++;
      if (cancelled) return;
      if (!cloudHydratedRef.current) {
        if (tries > 20) clearInterval(timer); // give up for this session
        return;
      }
      clearInterval(timer);
      if (archivedBackfillRef.current) return;
      archivedBackfillRef.current = true;
      if (archivedIdsRef.current.length > 0) return; // already recorded in the cloud board

      try {
        const allArchived = await fetchAllArchivedMonths(false);
        const ids = new Set<string>();
        Object.values(allArchived).forEach(list => {
          (list || []).forEach(o => { if (o?.id) ids.add(o.id); });
        });
        if (ids.size === 0) return;
        mergeArchivedIds(Array.from(ids));
        const current = latestBoardDataRef.current.orders || [];
        const cleaned = current.filter(o => !ids.has(o.id));
        if (cleaned.length !== current.length) setOrders(cleaned);
        console.log(`[Archive] Recorded ${ids.size} archived ids; removed ${current.length - cleaned.length} archived orders from the live board.`);
        safePersistBoardToFirestore({ orders: cleaned }, true, true);
      } catch (err) {
        console.warn('[Archive] Backfill of archived ids failed:', err);
        archivedBackfillRef.current = false;
      }
    }, 1500);

    return () => { cancelled = true; clearInterval(timer); };
  }, [currentUserId, isReadOnly, orders.length > 0, safePersistBoardToFirestore]);

  // Lazy loader for Restore Points (only runs when Restore Points modal opens or 18:00 daily backup triggers)
  const loadBackupsIntoState = useCallback(async () => {
    if (!currentUserId) return [] as Checkpoint[];
    setBackupsLoading(true);
    setBackupsLoadError(null);
    try {
      const cloudBackups = await listBackups();
      backupsLoadedRef.current = true;
      setBackupsLoaded(true);

      let displayList = cloudBackups;
      if (cloudBackups.length === 0 && cloudSchemaVersionRef.current < 2 && legacyCheckpointsRef.current.length > 0) {
        // Legacy fallback when un-migrated so older board checkpoints remain visible/restorable
        displayList = legacyCheckpointsRef.current;
      }
      setCheckpoints(displayList);
      latestCheckpointsRef.current = displayList;
      return displayList;
    } catch (err: any) {
      setBackupsLoadError(err?.message || 'Failed to load backups from Firestore.');
      return latestCheckpointsRef.current;
    } finally {
      setBackupsLoading(false);
    }
  }, [currentUserId]);

  // Load backups on demand strictly when the Restore Points modal opens (never on app boot)
  useEffect(() => {
    if (!isCheckpointOpen || !currentUserId) return;
    loadBackupsIntoState();
  }, [isCheckpointOpen, currentUserId, loadBackupsIntoState]);

  // Automated Daily Backup Check
  // Runs Monday to Friday at 18:00 UTC+7 (Western Indonesia Time / WIB).
  // Overwrites fixed document boards/default/backups/auto_daily. Never reads backups on normal app boot.
  useEffect(() => {
    if (isReadOnly || !currentUserId) return;
    if (!orders || orders.length === 0) return;

    const performDailyAutoBackupCheck = async () => {
      if (dailyAutoBackupInFlightRef.current) return;
      const currentOrders = latestBoardDataRef.current.orders || orders;
      const currentProcesses = latestBoardDataRef.current.processes || processes;

      if (!currentOrders || currentOrders.length === 0) return;

      // Fast local gate: never hits Firestore before 18:00 WIB, on weekends, or if already run today
      const localEval = shouldTriggerDailyAutoBackup(
        backupsLoadedRef.current ? latestCheckpointsRef.current : []
      );
      if (!localEval.shouldRun) return;

      dailyAutoBackupInFlightRef.current = true;
      try {
        // Guard: do not write checkpoints before listBackups() has finished loading
        const loadedList = backupsLoadedRef.current
          ? latestCheckpointsRef.current
          : await loadBackupsIntoState();

        const postLoadEval = shouldTriggerDailyAutoBackup(loadedList);
        if (!postLoadEval.shouldRun) {
          try {
            localStorage.setItem('farrasi_last_daily_auto_backup_date', postLoadEval.dateStr);
          } catch {}
          return;
        }

        console.log(`[AutoBackup] Triggering scheduled daily backup at 18:00 UTC+7 for ${postLoadEval.dateStr} (${postLoadEval.info.dayName})...`);
        const { updatedCheckpoints, newCheckpoint } = generateDailyAutoBackup(
          loadedList,
          currentOrders,
          currentProcesses
        );

        await saveBackup(newCheckpoint, 'autoDailyBackup (scheduled 18:00 WIB)');
        setCheckpoints(updatedCheckpoints);
        latestCheckpointsRef.current = updatedCheckpoints;
        setToastMessage(`Automated Daily Backup saved to backups/${DAILY_AUTO_BACKUP_DOC_ID}: "${newCheckpoint.name}"`);
      } catch (err: any) {
        console.warn('[AutoBackup] Scheduled daily backup failed:', err);
      } finally {
        dailyAutoBackupInFlightRef.current = false;
      }
    };

    const initialTimer = setTimeout(performDailyAutoBackupCheck, 3500);
    const intervalTimer = setInterval(performDailyAutoBackupCheck, 30000);

    return () => {
      clearTimeout(initialTimer);
      clearInterval(intervalTimer);
    };
  }, [currentUserId, isReadOnly, orders.length > 0, loadBackupsIntoState]);

  const liveFactorySnapshot = React.useMemo(() => {
    return buildFactoryDailySnapshot({
      orders,
      processes,
      offDays,
      ovtDays,
      ovtConfigs,
      modelLeadTimes,
      modelCatalogue,
      dashboardRemarksMap,
      dailyConclusions
    });
  }, [orders, processes, offDays, ovtDays, ovtConfigs, modelLeadTimes, modelCatalogue, dashboardRemarksMap, dailyConclusions]);

  const handleRunDailyConclusion = useCallback(async (langOverride?: 'en' | 'id', isAuto: boolean = false) => {
    if (currentUserProfile?.role !== 'admin') return;
    if (isConclusionGenerating) return;
    const effectiveLang = langOverride || langMode;
    const snapshot = buildFactoryDailySnapshot({
      orders: latestBoardDataRef.current.orders,
      processes: latestBoardDataRef.current.processes,
      offDays: latestBoardDataRef.current.offDays,
      ovtDays: latestBoardDataRef.current.ovtDays,
      ovtConfigs: latestBoardDataRef.current.ovtConfigs,
      modelLeadTimes: latestBoardDataRef.current.modelLeadTimes,
      modelCatalogue: latestBoardDataRef.current.modelCatalogue,
      dashboardRemarksMap: latestBoardDataRef.current.dashboardRemarksMap,
      dailyConclusions: latestBoardDataRef.current.dailyConclusions
    });

    setIsConclusionGenerating(true);
    setConclusionError(null);

    const controller = new AbortController();
    conclusionAbortRef.current = controller;

    try {
      const response = await fetch('/api/conclusion/daily', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          snapshot,
          langMode: effectiveLang,
          boardName: latestBoardDataRef.current.boardName || 'ISA Production Board'
        })
      });

      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload?.error || `Server responded with status ${response.status}`);
      }

      const aiReport = payload.report;
      const newRecord: DailyConclusionRecord = {
        date: snapshot.date,
        generatedAt: payload.generatedAt || new Date().toISOString(),
        langMode: effectiveLang,
        overallStatus: aiReport.overallStatus || 'Watch',
        headline: aiReport.headline || 'Daily factory condition checked.',
        conciseReport: aiReport.conciseReport || '',
        keyHighlights: Array.isArray(aiReport.keyHighlights) ? aiReport.keyHighlights : [],
        immediateActions: Array.isArray(aiReport.immediateActions) ? aiReport.immediateActions : [],
        metrics: {
          date: snapshot.date,
          monthId: snapshot.monthId,
          dayStatus: snapshot.dayStatus,
          remainingWorkdaysInMonth: snapshot.remainingWorkdaysInMonth,
          totalWorkdaysInMonth: snapshot.totalWorkdaysInMonth,
          elapsedWorkdaysInMonth: snapshot.elapsedWorkdaysInMonth,
          actualDailyPacePcs: snapshot.actualDailyPacePcs,
          requiredDailyPacePcs: snapshot.requiredDailyPacePcs,
          expectedPctByWorkdays: snapshot.expectedPctByWorkdays,
          paceDeltaPct: snapshot.paceDeltaPct,
          activeLots: snapshot.activeLots,
          activePcs: snapshot.activePcs,
          completedLots: snapshot.completedLots,
          completedPcs: snapshot.completedPcs,
          completionPctPcs: snapshot.completionPctPcs,
          overdueCount: snapshot.overdueCount,
          overduePcs: snapshot.overduePcs,
          dueTodayOrTomorrowCount: snapshot.dueTodayOrTomorrowCount,
          nearDueBottleneckCount: snapshot.nearDueBottleneckCount,
          cuttingLots: snapshot.cuttingLots,
          cuttingPcs: snapshot.cuttingPcs,
          sewingLots: snapshot.sewingLots,
          sewingPcs: snapshot.sewingPcs,
          cantDeliverCount: snapshot.cantDeliverCount,
          futureScheduledLots: snapshot.futureScheduledLots,
          futureScheduledPcs: snapshot.futureScheduledPcs,
          priorMonthCarryoverLots: snapshot.priorMonthCarryoverLots,
          previousDayComparison: snapshot.previousDayComparison,
          monthlyLoadBreakdown: snapshot.monthlyLoadBreakdown,
          lineSummary: snapshot.lineSummary
        },
        isAutoCheck: isAuto,
        snapshotVersion: FACTORY_CONCLUSION_SNAPSHOT_VERSION
      };

      const existingMap = latestBoardDataRef.current.dailyConclusions || {};
      const mergedMap: DailyConclusionsMap = {
        ...existingMap,
        [snapshot.date]: newRecord
      };

      // Keep the most recent 45 days so the board document stays lightweight
      const keptKeys = Object.keys(mergedMap).sort((a, b) => b.localeCompare(a)).slice(0, 45);
      const trimmedMap: DailyConclusionsMap = {};
      keptKeys.forEach(k => {
        trimmedMap[k] = mergedMap[k];
      });

      setDailyConclusions(trimmedMap);
      latestBoardDataRef.current.dailyConclusions = trimmedMap;

      try {
        localStorage.setItem('isa_daily_conclusions_v1', JSON.stringify(trimmedMap));
        localStorage.setItem('isa_auto_conclusion_date', snapshot.date);
      } catch (e) {}

      if (!isReadOnly && cloudHydratedRef.current) {
        safePersistBoardToFirestore({ dailyConclusions: trimmedMap }, true);
      }
    } catch (err: unknown) {
      if ((err as { name?: string })?.name === 'AbortError') {
        return;
      }
      const msg = err instanceof Error ? err.message : String(err);
      console.error('[DailyConclusion] Error generating report:', msg);
      setConclusionError(msg);
    } finally {
      setIsConclusionGenerating(false);
      conclusionAbortRef.current = null;
    }
  }, [currentUserProfile?.role, isConclusionGenerating, langMode, isReadOnly, safePersistBoardToFirestore]);

  const handleCancelDailyConclusion = useCallback(() => {
    conclusionAbortRef.current?.abort();
    conclusionAbortRef.current = null;
    setIsConclusionGenerating(false);
  }, []);

  // Automatic Daily Factory Check (admin-only, runs once per calendar day or upgrades stale snapshot versions)
  useEffect(() => {
    if (!currentUser || currentUserProfile?.role !== 'admin' || orders.length === 0 || !allowedTabs.includes('conclusion')) return;
    if (!cloudHydratedRef.current) return;

    const todayStr = formatLocalDate(new Date());
    const existingToday = dailyConclusions[todayStr];
    const isStaleVersion = Boolean(existingToday && (existingToday.snapshotVersion ?? 1) < FACTORY_CONCLUSION_SNAPSHOT_VERSION);

    if (existingToday && !isStaleVersion) return;
    if (autoConclusionAttemptedRef.current[todayStr]) return;

    if (!isStaleVersion) {
      try {
        if (localStorage.getItem('isa_auto_conclusion_date') === todayStr) {
          return;
        }
      } catch (e) {}
    }

    const timer = setTimeout(() => {
      const latestMap = latestBoardDataRef.current.dailyConclusions || {};
      const latestToday = latestMap[todayStr];
      const stillNeedsUpgrade = Boolean(latestToday && (latestToday.snapshotVersion ?? 1) < FACTORY_CONCLUSION_SNAPSHOT_VERSION);
      if ((latestToday && !stillNeedsUpgrade) || autoConclusionAttemptedRef.current[todayStr]) return;
      autoConclusionAttemptedRef.current[todayStr] = true;
      handleRunDailyConclusion(latestToday?.langMode || langMode, true);
    }, 2000);

    return () => clearTimeout(timer);
  }, [currentUser, currentUserProfile?.role, orders.length, allowedTabs, dailyConclusions, langMode, handleRunDailyConclusion]);

  // On-demand fetch of historical archived orders for reporting, dashboard & export views.
  // Two genuinely different needs, handled differently:
  //  - Multi-month reports (Dashboard, Sales Order, etc.) aggregate across ALL archived
  //    months, so they still need the full fetchAllArchivedMonths() - but only once per
  //    session (hasLoadedArchiveRef gate below).
  //  - Selecting a single past month on Kanban (to view its read-only archived cards)
  //    only ever needs that ONE month's data - uses the lightweight, already-cached
  //    fetchArchivedOrdersForMonth() instead of pulling every archived month down.
  const hasLoadedArchiveRef = useRef(false);
  useEffect(() => {
    if (!currentUserId) {
      hasLoadedArchiveRef.current = false;
      return;
    }

    const isReportActive = (
      activeTab === 'dashboard' ||
      activeTab === 'report' ||
      activeTab === 'calendar_report' ||
      activeTab === 'analysis_report' ||
      activeTab === 'plan_vs_actual_qty' ||
      activeTab === 'fabric_usage' ||
      activeTab === 'fg_eta' ||
      activeTab === 'model_catalogue' ||
      activeTab === 'order_trend' ||
      isStylizedReportOpen ||
      isPlannedVsActualQtyReportOpen ||
      isAnalysisReportOpen ||
      isLinePerformanceReportOpen ||
      isAnnualReportOpen ||
      isStylizedCalendarReportOpen ||
      showExportDropdown
    );

    const cutoffMonth = getArchiveCutoffMonth(new Date());
    const isPastArchivedMonthSelected = selectedMonthFilter !== 'All' && selectedMonthFilter <= cutoffMonth;

    if (isReportActive || isPastMonthsDropdownOpen) {
      // Needs the full historical set - fetch once per session, quota-safe.
      if (hasLoadedArchiveRef.current) return;
      hasLoadedArchiveRef.current = true;

      fetchAllArchivedMonths().then(allMonths => {
        if (allMonths && Object.keys(allMonths).length > 0) {
          setArchivedOrdersMap(prev => ({ ...prev, ...allMonths }));

          // One-time backfill: if any month here isn't reflected in archiveMonthCounts yet
          // (e.g. archived before this feature existed), compute and persist counts now -
          // rides along with the fetch that already happened, no extra reads.
          const freshCounts = computeArchiveMonthCounts(allMonths);
          const currentCounts = latestBoardDataRef.current.archiveMonthCounts || {};
          const isMissingAny = Object.keys(freshCounts).some(m => currentCounts[m] !== freshCounts[m]);
          if (isMissingAny) {
            const mergedCounts = { ...currentCounts, ...freshCounts };
            setArchiveMonthCounts(mergedCounts);
            safePersistBoardToFirestore({ archiveMonthCounts: mergedCounts });
          }
        }
      }).catch(() => {});
      return;
    }

    if (isPastArchivedMonthSelected && !archivedOrdersMap[selectedMonthFilter]) {
      // Kanban is just showing one past month's read-only cards - fetch only that month.
      fetchArchivedOrdersForMonth(selectedMonthFilter).then(monthOrders => {
        setArchivedOrdersMap(prev => ({ ...prev, [selectedMonthFilter]: monthOrders }));
      }).catch(() => {});
    }
  }, [
    currentUserId,
    activeTab,
    isStylizedReportOpen,
    isPlannedVsActualQtyReportOpen,
    isAnalysisReportOpen,
    isLinePerformanceReportOpen,
    isAnnualReportOpen,
    isStylizedCalendarReportOpen,
    showExportDropdown,
    isPastMonthsDropdownOpen,
    selectedMonthFilter
  ]);

  // One-time automatic migration of any orders or catalogue items with model "Nurrah" to "Nurah"
  useEffect(() => {
    if (!cloudHydratedRef.current || !orders || orders.length === 0 || isReadOnly) return;
    // Detect changes using the exact same transforms to guarantee idempotency and prevent render/write loops
    const hasNurrahInOrders = orders.some(o => migrateNurrahOrder(o) !== o);
    const hasNurrahInCatalogue = modelCatalogue.some(m => normalizeNurrahModelName(m.name) !== (m.name || ''));
    const hasNurrahInLeadTimes = Object.keys(modelLeadTimes || {}).some(k => /nurrah/i.test(k));

    if (hasNurrahInOrders || hasNurrahInCatalogue || hasNurrahInLeadTimes) {
      console.log('[Migration] Found orders or model configuration with "Nurrah", migrating to "Nurah"...');
      const updatedOrders = hasNurrahInOrders ? orders.map(migrateNurrahOrder) : orders;
      const updatedCat = hasNurrahInCatalogue
        ? modelCatalogue.map(m => ({
            ...m,
            name: normalizeNurrahModelName(m.name)
          }))
        : modelCatalogue;
      const updatedLeadTimes: ModelLeadTimesMap = {};
      if (hasNurrahInLeadTimes) {
        Object.entries(modelLeadTimes || {}).forEach(([k, v]) => {
          const newKey = /nurrah/i.test(k)
            ? k.replace(/nurrah/gi, (m) => m === m.toUpperCase() ? 'NURAH' : 'Nurah')
            : k;
          updatedLeadTimes[newKey] = v;
        });
      }

      if (hasNurrahInOrders) setOrders(updatedOrders);
      if (hasNurrahInCatalogue) setModelCatalogue(updatedCat);
      if (hasNurrahInLeadTimes) setModelLeadTimes(updatedLeadTimes);
      safePersistBoardToFirestore({
        ...(hasNurrahInOrders ? { orders: updatedOrders } : {}),
        ...(hasNurrahInCatalogue ? { modelCatalogue: updatedCat } : {}),
        ...(hasNurrahInLeadTimes ? { modelLeadTimes: updatedLeadTimes } : {})
      }, true);
    }
  }, [orders, modelCatalogue, modelLeadTimes, isReadOnly, safePersistBoardToFirestore]);

  // Save to Firestore on updates
  const saveState = async (
    newOrders: ProductionOrder[], 
    newLogs?: SyncLog[], 
    nextProcesses?: string[],
    nextOffDays?: string[],
    nextOvtDays?: string[],
    nextModelLeadTimes?: ModelLeadTimesMap,
    nextModelCatalogue?: ModelCatalogueItem[],
    nextOvtConfigs?: OvertimeConfigsMap,
    immediate: boolean = false,
    force: boolean = false,
    nextDeletedOrders?: DeletedOrderRecord[]
  ) => {
    if (isReadOnly) {
      console.warn("Save state blocked: read-only mode is active.");
      return;
    }

    const currentOffDays = nextOffDays !== undefined ? nextOffDays : (latestBoardDataRef.current.offDays !== undefined ? latestBoardDataRef.current.offDays : offDays);
    const currentOvtDays = nextOvtDays !== undefined ? nextOvtDays : (latestBoardDataRef.current.ovtDays !== undefined ? latestBoardDataRef.current.ovtDays : ovtDays);
    const currentOvtConfigs = nextOvtConfigs !== undefined ? nextOvtConfigs : (latestBoardDataRef.current.ovtConfigs !== undefined ? latestBoardDataRef.current.ovtConfigs : ovtConfigs);
    const currentModelLeadTimes = nextModelLeadTimes !== undefined ? nextModelLeadTimes : (latestBoardDataRef.current.modelLeadTimes !== undefined ? latestBoardDataRef.current.modelLeadTimes : modelLeadTimes);
    const currentModelCatalogue = nextModelCatalogue !== undefined ? nextModelCatalogue : (latestBoardDataRef.current.modelCatalogue !== undefined ? latestBoardDataRef.current.modelCatalogue : modelCatalogue);
    const currentDeletedOrders = nextDeletedOrders !== undefined ? nextDeletedOrders : (latestBoardDataRef.current.deletedOrders !== undefined ? latestBoardDataRef.current.deletedOrders : deletedOrders);

    const processedOrders = newOrders.map(ord => {
      const migrated = migrateNurrahOrder(ord);
      const baselineDue = migrated.originalDueDate || migrated.dueDate;
      const adjustedDueDate = getAdjustedDueDate(baselineDue, currentOffDays, currentOvtDays, currentOvtConfigs);
      const dates = calculateStageDueDates(adjustedDueDate, currentOffDays, currentOvtDays, migrated.styleCode, currentModelLeadTimes, currentOvtConfigs);
      const isCmt = isCmtOrder(migrated, currentModelLeadTimes, currentModelCatalogue);
      return {
        ...migrated,
        originalDueDate: baselineDue,
        dueDate: adjustedDueDate,
        cuttingDueDate: isCmt ? undefined : dates.cuttingDueDate,
        ...(isCmt ? { actualCuttingStart: undefined } : {}),
        sewingDueDate: dates.sewingDueDate
      };
    });

    setOrders(processedOrders);
    
    const currentProcs = nextProcesses || processes;
    if (nextProcesses) {
      setProcesses(nextProcesses);
    }
    if (nextOffDays !== undefined) {
      setOffDays(nextOffDays);
    }
    if (nextOvtDays !== undefined) {
      setOvtDays(nextOvtDays);
    }
    if (nextOvtConfigs !== undefined) {
      setOvtConfigs(nextOvtConfigs);
    }
    if (nextModelLeadTimes !== undefined) {
      setModelLeadTimes(nextModelLeadTimes);
    }
    if (nextModelCatalogue !== undefined) {
      setModelCatalogue(nextModelCatalogue);
    }
    if (nextDeletedOrders !== undefined) {
      setDeletedOrders(nextDeletedOrders);
    }
    
    // Crucial: Update latestBoardDataRef immediately so subsequent calls or async handlers within the same tick use fresh data!
    latestBoardDataRef.current = {
      ...latestBoardDataRef.current,
      orders: processedOrders,
      processes: currentProcs,
      offDays: currentOffDays,
      ovtDays: currentOvtDays,
      ovtConfigs: currentOvtConfigs,
      modelLeadTimes: currentModelLeadTimes,
      modelCatalogue: currentModelCatalogue,
      deletedOrders: currentDeletedOrders,
    };

    if (newLogs) {
      setSyncLogs(newLogs);
      try {
        localStorage.setItem('po_kanban_sync_logs', JSON.stringify(newLogs));
      } catch (e) {}
    }

    safePersistBoardToFirestore({
      orders: processedOrders,
      processes: currentProcs,
      offDays: currentOffDays,
      ovtDays: currentOvtDays,
      ovtConfigs: currentOvtConfigs,
      modelLeadTimes: currentModelLeadTimes,
      modelCatalogue: currentModelCatalogue,
      deletedOrders: currentDeletedOrders
    }, immediate, force);
  };

  const handleSaveModelCatalogue = (
    newCatalogue: ModelCatalogueItem[],
    nextLeadTimes?: ModelLeadTimesMap,
    nextOrders?: ProductionOrder[]
  ) => {
    if (isReadOnly) return;
    setModelCatalogue(newCatalogue);
    latestBoardDataRef.current.modelCatalogue = newCatalogue;
    if (nextLeadTimes) {
      setModelLeadTimes(nextLeadTimes);
      latestBoardDataRef.current.modelLeadTimes = nextLeadTimes;
    }
    const currentLiveOrders = latestBoardDataRef.current.orders || orders;
    let ordersToPersist = currentLiveOrders;
    let cascadedLiveOrders: ProductionOrder[] | undefined;
    if (nextOrders !== undefined) {
      const updatedById = new Map(nextOrders.map(o => [o.id, o]));
      cascadedLiveOrders = currentLiveOrders.map(liveOrder => {
        const updated = updatedById.get(liveOrder.id);
        return updated ? { ...updated, isArchived: liveOrder.isArchived } : liveOrder;
      });
      ordersToPersist = cascadedLiveOrders;
      setOrders(ordersToPersist);
      latestBoardDataRef.current.orders = ordersToPersist;
    }
    if (globalPendingBoardToSave) {
      globalPendingBoardToSave.modelCatalogue = newCatalogue;
      if (nextLeadTimes) {
        globalPendingBoardToSave.modelLeadTimes = nextLeadTimes;
      }
      if (cascadedLiveOrders !== undefined) {
        globalPendingBoardToSave.orders = cascadedLiveOrders;
      }
    }
    try {
      const currentMain = JSON.parse(localStorage.getItem('po_kanban_main_board') || '{}');
      currentMain.modelCatalogue = newCatalogue;
      if (nextLeadTimes) currentMain.modelLeadTimes = nextLeadTimes;
      if (cascadedLiveOrders !== undefined) currentMain.orders = cascadedLiveOrders;
      localStorage.setItem('po_kanban_main_board', JSON.stringify(currentMain));
    } catch (e) {}
    // Reset globalLastSavedHash so explicit catalogue changes are guaranteed to persist without false skip
    globalLastSavedHash = '';
    saveState(ordersToPersist, undefined, undefined, undefined, undefined, nextLeadTimes, newCatalogue, undefined, true, true);
  };

  const handleSaveMaterialList = (nextMaterials: MaterialItem[]) => {
    if (isReadOnly) return;
    setMaterialList(nextMaterials);
    latestBoardDataRef.current.materialList = nextMaterials;
    if (globalPendingBoardToSave) {
      globalPendingBoardToSave.materialList = nextMaterials;
    }
    try {
      const currentMain = JSON.parse(localStorage.getItem('po_kanban_main_board') || '{}');
      currentMain.materialList = nextMaterials;
      localStorage.setItem('po_kanban_main_board', JSON.stringify(currentMain));
    } catch (e) {}
    globalLastSavedHash = '';
    safePersistBoardToFirestore({ materialList: nextMaterials }, true, true);
  };

  // Sync any Pantone database update (single edit, bulk Excel import, DB match, or reset) to Firestore
  useEffect(() => {
    const handlePantoneMutation = (e: Event) => {
      const customEvt = e as CustomEvent<Record<string, PantoneColorSpec>>;
      const nextOverrides = customEvt.detail || getCustomPantoneOverrides();
      setPantoneOverrides(nextOverrides);
      latestBoardDataRef.current.pantoneOverrides = nextOverrides;
      if (globalPendingBoardToSave) {
        globalPendingBoardToSave.pantoneOverrides = nextOverrides;
      }
      try {
        const currentMain = JSON.parse(localStorage.getItem('po_kanban_main_board') || '{}');
        currentMain.pantoneOverrides = nextOverrides;
        localStorage.setItem('po_kanban_main_board', JSON.stringify(currentMain));
      } catch (err) {}
      if (!isReadOnly) {
        globalLastSavedHash = '';
        safePersistBoardToFirestore({ pantoneOverrides: nextOverrides }, true, true);
      }
    };

    window.addEventListener('pantone-db-local-mutation', handlePantoneMutation);
    return () => window.removeEventListener('pantone-db-local-mutation', handlePantoneMutation);
  }, [isReadOnly, safePersistBoardToFirestore]);

  const handleAddNewOrderFromModel = (model: ModelCatalogueItem) => {
    const todayStr = formatLocalDate(new Date());
    const nextWeek = new Date();
    nextWeek.setDate(nextWeek.getDate() + 10);
    const nextWeekStr = formatLocalDate(nextWeek);
    const targetLine = selectedLineFilter !== 'All' ? selectedLineFilter : 'Line 2';
    const generatedPO = generateModelPONumber(model.name, nextWeekStr, orders, undefined, targetLine);
    const modelTags = (model.tags && model.tags.length > 0)
      ? model.tags
      : getModelTags(model.name, modelLeadTimes, modelCatalogue);
    const isCmtModel = modelTags.some(isCmtTag);
    const defaultStatus = isCmtModel
      ? (processes.find(p => p.toLowerCase().includes('start')) || 'Start')
      : (processes[0] || 'Cutting');

    setEditingOrder({
      id: `new-${Date.now()}`,
      orderNumber: generatedPO,
      styleCode: model.name,
      color: model.colors && model.colors.length > 0 ? model.colors.join(', ') : undefined,
      price: model.price && model.price > 0 ? model.price : undefined,
      customer: '',
      quantity: model.targetQty || 500,
      completedQty: 0,
      status: defaultStatus as ProductionStatus,
      priority: 'Medium',
      tags: modelTags,
      startDate: todayStr,
      dueDate: nextWeekStr,
      line: targetLine,
      history: []
    });
  };

  const handleSaveOvtConfig = (config: OvertimeDayConfig) => {
    if (isReadOnly) return;
    const dateStr = config.date;
    const nextOvtDays = ovtDays.includes(dateStr) ? ovtDays : [...ovtDays, dateStr];
    const nextOffDays = offDays.filter(d => d !== dateStr);
    const nextOvtConfigs: OvertimeConfigsMap = {
      ...ovtConfigs,
      [dateStr]: config
    };

    saveState(orders, undefined, undefined, nextOffDays, nextOvtDays, undefined, undefined, nextOvtConfigs);
    const stageDesc = config.stage === 'sewing' ? 'Sewing only' : config.stage === 'all' ? 'all stages' : 'Cutting only';
    const planDesc = config.adjustSchedule ? 'with schedule calculation' : 'as unplanned improvement time';
    setToastMessage(`Overtime configured for ${dateStr} (${stageDesc}, ${planDesc}).`);
  };

  const handleRemoveOvtDay = (dateStr: string) => {
    if (isReadOnly) return;
    const nextOvtDays = ovtDays.filter(d => d !== dateStr);
    const nextOvtConfigs = { ...ovtConfigs };
    delete nextOvtConfigs[dateStr];

    saveState(orders, undefined, undefined, undefined, nextOvtDays, undefined, undefined, nextOvtConfigs);
    setToastMessage(`Reset ${dateStr} to standard day.`);
  };

  const handleToggleOffDay = (dateStr: string) => {
    if (isReadOnly) return;
    const nextOffDays = offDays.includes(dateStr)
      ? offDays.filter(d => d !== dateStr)
      : [...offDays, dateStr];
    
    // If a day becomes OFF, remove it from OVT
    const nextOvtDays = ovtDays.filter(d => d !== dateStr);
    const nextOvtConfigs = { ...ovtConfigs };
    delete nextOvtConfigs[dateStr];
    
    saveState(orders, undefined, undefined, nextOffDays, nextOvtDays, undefined, undefined, nextOvtConfigs);
    setToastMessage(offDays.includes(dateStr) ? `Reset ${dateStr} to standard day.` : `Marked ${dateStr} as custom OFF day. Production schedules recalculated!`);
  };

  const handleToggleOvtDay = (dateStr: string) => {
    if (isReadOnly) return;
    if (ovtDays.includes(dateStr)) {
      handleRemoveOvtDay(dateStr);
    } else {
      // Default to cutting only, unplanned improvement time (no schedule adjustment)
      handleSaveOvtConfig({
        date: dateStr,
        stage: 'cutting',
        adjustSchedule: false,
        notes: 'Unplanned improvement overtime'
      });
    }
  };

  const handleSaveModelLeadTimes = (newMap: ModelLeadTimesMap) => {
    if (isReadOnly) return;
    setModelLeadTimes(newMap);
    latestBoardDataRef.current.modelLeadTimes = newMap;
    if (globalPendingBoardToSave) {
      globalPendingBoardToSave.modelLeadTimes = newMap;
    }
    const currentCat = latestBoardDataRef.current.modelCatalogue || modelCatalogue;
    saveState(orders, undefined, undefined, undefined, undefined, newMap, currentCat, undefined, true);
    setToastMessage('Updated model lead time exceptions. Production schedules recalculated!');
  };

  // Import handler
  const handleImportComplete = (newParsedOrders: Partial<ProductionOrder>[], fileName: string, appendOnly: boolean = false) => {
    const updatedOrders = [...orders];
    const importNowIso = new Date().toISOString();
    const importedDeleteKeys: string[] = [];
    let added = 0;
    let modified = 0;

    // Detect and dynamically add newly imported custom processes
    const importedStatuses = Array.from(new Set(newParsedOrders.map(p => p.status).filter(Boolean))) as string[];
    const missingStatuses = importedStatuses.filter(s => !processes.includes(s));
    let nextProcesses = [...processes];
    if (missingStatuses.length > 0) {
      missingStatuses.forEach(s => {
        if (!nextProcesses.includes(s)) {
          nextProcesses.push(s);
        }
      });
      setProcesses(nextProcesses);
      localStorage.setItem('po_kanban_processes', JSON.stringify(nextProcesses));
    }

    // Determine starting number for auto-generated orders if order number is empty
    let maxOrderNum = 300;
    updatedOrders.forEach(o => {
      const numMatch = o.orderNumber.match(/\d+/);
      if (numMatch) {
        const val = parseInt(numMatch[0], 10);
        if (val > maxOrderNum) {
          maxOrderNum = val;
        }
      }
    });

    newParsedOrders.forEach(parsed => {
      let orderNum = parsed.orderNumber?.toString().trim();
      
      // If the row lacks an orderNumber, auto-generate a sequential one to add as a new card
      if (!orderNum) {
        maxOrderNum++;
        orderNum = `PO-${maxOrderNum}`;
      }
      
      const existingIdx = updatedOrders.findIndex(o => o.orderNumber === orderNum);
      if (existingIdx !== -1 && !appendOnly) {
        // MERGE / UPDATE EXISTING
        const existing = updatedOrders[existingIdx];
        
        // Track history if status changed
        const historyUpdates = [...(existing.history || [])];
        if (parsed.status && parsed.status !== existing.status) {
          historyUpdates.push({
            timestamp: importNowIso,
            fromStatus: existing.status,
            toStatus: parsed.status,
            notes: `Status updated via Excel Import (${fileName})`
          });
        }

        const targetDueDate = parsed.dueDate || existing.dueDate;
        const baselineDue = existing.originalDueDate || targetDueDate;
        const adjustedDueDate = getAdjustedDueDate(baselineDue, offDays, ovtDays);
        const fallbackDates = calculateStageDueDates(adjustedDueDate, offDays, ovtDays);
        const modelTagsForExisting = getModelTags(parsed.styleCode || existing.styleCode || existing.orderNumber, modelLeadTimes, modelCatalogue);
        const resolvedExistingTags = (parsed.tags && parsed.tags.length > 0)
          ? parsed.tags
          : (existing.tags && existing.tags.length > 0 ? existing.tags : modelTagsForExisting);
        const isCmtExisting = isCmtOrder(
          { ...existing, styleCode: parsed.styleCode || existing.styleCode, tags: resolvedExistingTags } as ProductionOrder,
          modelLeadTimes,
          modelCatalogue
        );

        updatedOrders[existingIdx] = {
          ...existing,
          ...({ updatedAt: importNowIso } as any),
          styleCode: parsed.styleCode || existing.styleCode,
          customer: parsed.customer || existing.customer,
          quantity: parsed.quantity !== undefined ? parsed.quantity : existing.quantity,
          completedQty: parsed.completedQty !== undefined ? parsed.completedQty : existing.completedQty,
          status: parsed.status || existing.status,
          priority: parsed.priority || existing.priority,
          tags: resolvedExistingTags,
          startDate: parsed.startDate || existing.startDate,
          originalDueDate: baselineDue,
          dueDate: adjustedDueDate,
          cuttingDueDate: isCmtExisting ? undefined : (parsed.cuttingDueDate || existing.cuttingDueDate || fallbackDates.cuttingDueDate),
          ...(isCmtExisting ? { actualCuttingStart: undefined } : {}),
          sewingDueDate: parsed.sewingDueDate || existing.sewingDueDate || fallbackDates.sewingDueDate,
          line: parsed.line || existing.line,
          notes: parsed.notes || existing.notes,
          history: historyUpdates
        };
        if (existing.id) importedDeleteKeys.push(existing.id);
        if (existing.orderNumber) importedDeleteKeys.push(existing.orderNumber);
        modified++;
      } else {
        // ADD NEW ORDER
        // If appendOnly is true and the order number already exists, make sure it is assigned a unique name
        let finalOrderNum = orderNum;
        if (appendOnly) {
          let checkNum = orderNum;
          let suffix = 1;
          while (updatedOrders.some(o => o.orderNumber === checkNum) && suffix < 1000) {
            checkNum = `${orderNum}-${suffix}`;
            suffix++;
          }
          finalOrderNum = checkNum;
        }

        const finalDueDate = parsed.dueDate || formatLocalDate(new Date());
        const baselineDue = finalDueDate;
        const adjustedDueDate = getAdjustedDueDate(baselineDue, offDays, ovtDays, ovtConfigs);
        const computedDates = calculateStageDueDates(
          adjustedDueDate,
          offDays,
          ovtDays,
          parsed.styleCode || 'UNKNOWN',
          modelLeadTimes,
          ovtConfigs
        );
        const importedTags = parsed.tags && parsed.tags.length > 0 ? parsed.tags : [];
        const modelTagsForNew = getModelTags(parsed.styleCode || finalOrderNum, modelLeadTimes, modelCatalogue);
        const effectiveNewTags = Array.from(new Set([...importedTags, ...modelTagsForNew]));
        const isCmtNew = isCmtOrder(
          { styleCode: parsed.styleCode || 'UNKNOWN', tags: effectiveNewTags } as ProductionOrder,
          modelLeadTimes,
          modelCatalogue
        );

        const candidateId = 'PO-' + finalOrderNum;
        const safeId = updatedOrders.some(o => o.id === candidateId)
          ? `${candidateId}-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`
          : candidateId;

        const newPO: ProductionOrder = {
          id: safeId,
          orderNumber: finalOrderNum,
          ...({ updatedAt: importNowIso } as any),
          styleCode: parsed.styleCode || 'UNKNOWN',
          customer: parsed.customer !== undefined ? parsed.customer : 'Direct Retailer',
          quantity: parsed.quantity || 100,
          completedQty: parsed.completedQty || 0,
          status: parsed.status || (isCmtNew ? 'Start' : 'Cutting'),
          priority: parsed.priority || 'Medium',
          tags: effectiveNewTags,
          startDate: parsed.startDate || formatLocalDate(new Date()),
          originalDueDate: baselineDue,
          dueDate: adjustedDueDate,
          cuttingDueDate: isCmtNew ? undefined : (parsed.cuttingDueDate || computedDates.cuttingDueDate),
          sewingDueDate: parsed.sewingDueDate || computedDates.sewingDueDate,
          line: parsed.line || (selectedLineFilter !== 'All' ? selectedLineFilter : 'Line 1'),
          ...(parsed.color ? { color: parsed.color } : {}),
          ...(parsed.price !== undefined && parsed.price > 0 ? { price: parsed.price } : {}),
          ...(parsed.fgEtaDate ? { fgEtaDate: parsed.fgEtaDate } : {}),
          notes: parsed.notes || undefined,
          history: []
        };
        updatedOrders.push(newPO);
        importedDeleteKeys.push(safeId, finalOrderNum);
        added++;
      }
    });

    if (importedDeleteKeys.length > 0) {
      forgetDeleted(importedDeleteKeys);
    }

    const newLog: SyncLog = {
      id: `log-${Date.now()}`,
      timestamp: importNowIso,
      fileName: fileName,
      recordCount: newParsedOrders.length,
      status: 'success',
      details: appendOnly 
        ? `Manual upload completed. Created ${added} brand new Production Orders without overwriting.`
        : `Manual upload synchronization completed. Merged ${modified} updates and added ${added} fresh Production Orders.`
    };

    saveState(updatedOrders, [newLog, ...syncLogs].slice(0, 15));
    setIsImportOpen(false);
  };

  // State Updates helpers
  const handleOrderStatusChange = (orderId: string, nextStatus: ProductionStatus, targetLine?: string) => {
    const targetOrder = orders.find(o => o.id === orderId);
    if (!targetOrder) {
      setToastMessage('This order is archived and read-only — view it in Reports');
      return;
    }
    const currentLine = targetOrder.line || 'Line 2';
    const lineChanged = !!targetLine && targetLine !== currentLine;
    const statusChanged = targetOrder.status !== nextStatus;

    if (!statusChanged && !lineChanged) return;
    
    const nowIsoStr = new Date().toISOString();
    let changeNote = `Order moved to ${nextStatus} column on Board.`;
    if (lineChanged && statusChanged) {
      changeNote = `Order moved to ${nextStatus} and reassigned from ${currentLine} to ${targetLine}.`;
    } else if (lineChanged && !statusChanged) {
      changeNote = `Order reassigned from ${currentLine} to ${targetLine}.`;
    }

    const updatedOrder = {
      ...targetOrder,
      status: nextStatus,
      ...(lineChanged ? { line: targetLine } : {}),
      history: [
        ...(targetOrder.history || []),
        {
          timestamp: nowIsoStr,
          fromStatus: targetOrder.status,
          toStatus: nextStatus,
          notes: changeNote
        }
      ]
    };

    if (statusChanged) {
      const normNext = nextStatus.toLowerCase();
      const idx = processes.indexOf(nextStatus);
      const cutIdx = processes.findIndex(p => p.toLowerCase().includes('cut'));
      const sewIdx = processes.findIndex(p => p.toLowerCase().includes('sew'));
      const fgIdx = processes.findIndex(p => {
        const n = p.toLowerCase();
        return n.includes('finish') || n.includes('good') || n.includes('complete') || n.includes('done');
      });

      if (cutIdx !== -1 && idx < cutIdx) {
        updatedOrder.actualCuttingStart = undefined;
        updatedOrder.actualSewingStart = undefined;
        updatedOrder.actualFGFinishDate = undefined;
      } else if (sewIdx !== -1 && idx < sewIdx) {
        updatedOrder.actualSewingStart = undefined;
        updatedOrder.actualFGFinishDate = undefined;
      } else if (fgIdx !== -1 && idx < fgIdx) {
        updatedOrder.actualFGFinishDate = undefined;
      } else if (idx === -1) {
        if (!normNext.includes('cut') && !normNext.includes('sew') && !normNext.includes('finish') && !normNext.includes('good') && !normNext.includes('complete') && !normNext.includes('done')) {
          updatedOrder.actualCuttingStart = undefined;
          updatedOrder.actualSewingStart = undefined;
          updatedOrder.actualFGFinishDate = undefined;
        }
      }

      const isCmt = isCmtOrder(updatedOrder, modelLeadTimes, modelCatalogue);

      if (normNext.includes('cut')) {
        if (!isCmt && !updatedOrder.actualCuttingStart) {
          updatedOrder.actualCuttingStart = nowIsoStr;
        }
      } else if (normNext.includes('sew')) {
        if (!isCmt && !updatedOrder.actualCuttingStart) {
          updatedOrder.actualCuttingStart = nowIsoStr;
        }
        if (isCmt) {
          updatedOrder.actualCuttingStart = undefined;
        }
        if (!updatedOrder.actualSewingStart) {
          updatedOrder.actualSewingStart = nowIsoStr;
        }
      } else if (normNext.includes('finish') || normNext.includes('good') || normNext.includes('complete') || normNext.includes('done')) {
        if (!isCmt && !updatedOrder.actualCuttingStart) {
          updatedOrder.actualCuttingStart = nowIsoStr;
        }
        if (isCmt) {
          updatedOrder.actualCuttingStart = undefined;
        }
        if (!updatedOrder.actualSewingStart) {
          updatedOrder.actualSewingStart = nowIsoStr;
        }
        if (!updatedOrder.actualFGFinishDate) {
          updatedOrder.actualFGFinishDate = nowIsoStr;
        }
      }
    }

    const updated = orders.map(o => o.id === orderId ? stampEdited(updatedOrder) : o);
    saveState(updated);
    if (statusChanged) {
      notifyTelegramStageRef.current?.(targetOrder.orderNumber, targetOrder.status, nextStatus, updatedOrder.line);
      notifyWhatsAppStageRef.current?.(targetOrder.orderNumber, targetOrder.status, nextStatus, updatedOrder.line);
    }
  };

  const handleApplyTelegramOrderUpdate = useCallback(
    (mutation: TelegramOrderMutationInput): TelegramOrderMutationResult => {
      if (isReadOnly) {
        return { ok: false, summaryText: '', errorText: 'Board is in read-only mode.' };
      }
      const currentOrders = latestBoardDataRef.current.orders || orders;
      const needle = mutation.targetOrderNumber.trim().toUpperCase();
      const targetOrder = currentOrders.find(
        (o) => !o.isArchived && (o.orderNumber || '').trim().toUpperCase() === needle
      );

      if (!targetOrder) {
        return {
          ok: false,
          summaryText: '',
          errorText: `PO "${mutation.targetOrderNumber}" was not found on the live board.`,
        };
      }

      const nowIsoStr = new Date().toISOString();
      let updatedOrder: ProductionOrder = { ...targetOrder };
      const changes: string[] = [];

      // Validate and apply status change
      if (mutation.nextStatus) {
        const matchedProc = processes.find(
          (p) => p.trim().toLowerCase() === mutation.nextStatus!.trim().toLowerCase()
        );
        if (!matchedProc) {
          return {
            ok: false,
            summaryText: '',
            errorText: `Unknown stage "${mutation.nextStatus}". Valid stages: ${processes.join(', ')}.`,
          };
        }
        if (matchedProc !== targetOrder.status) {
          const prevStatus = targetOrder.status;
          updatedOrder.status = matchedProc;

          const normNext = matchedProc.toLowerCase();
          const idx = processes.indexOf(matchedProc);
          const cutIdx = processes.findIndex((p) => p.toLowerCase().includes('cut'));
          const sewIdx = processes.findIndex((p) => p.toLowerCase().includes('sew'));
          const fgIdx = processes.findIndex((p) => {
            const n = p.toLowerCase();
            return n.includes('finish') || n.includes('good') || n.includes('complete') || n.includes('done');
          });

          if (cutIdx !== -1 && idx < cutIdx) {
            updatedOrder.actualCuttingStart = undefined;
            updatedOrder.actualSewingStart = undefined;
            updatedOrder.actualFGFinishDate = undefined;
          } else if (sewIdx !== -1 && idx < sewIdx) {
            updatedOrder.actualSewingStart = undefined;
            updatedOrder.actualFGFinishDate = undefined;
          } else if (fgIdx !== -1 && idx < fgIdx) {
            updatedOrder.actualFGFinishDate = undefined;
          }

          const isCmt = isCmtOrder(updatedOrder, modelLeadTimes, modelCatalogue);
          if (normNext.includes('cut')) {
            if (!isCmt && !updatedOrder.actualCuttingStart) updatedOrder.actualCuttingStart = nowIsoStr;
          } else if (normNext.includes('sew')) {
            if (!isCmt && !updatedOrder.actualCuttingStart) updatedOrder.actualCuttingStart = nowIsoStr;
            if (isCmt) updatedOrder.actualCuttingStart = undefined;
            if (!updatedOrder.actualSewingStart) updatedOrder.actualSewingStart = nowIsoStr;
          } else if (normNext.includes('finish') || normNext.includes('good') || normNext.includes('complete') || normNext.includes('done')) {
            if (!isCmt && !updatedOrder.actualCuttingStart) updatedOrder.actualCuttingStart = nowIsoStr;
            if (isCmt) updatedOrder.actualCuttingStart = undefined;
            if (!updatedOrder.actualSewingStart) updatedOrder.actualSewingStart = nowIsoStr;
            if (!updatedOrder.actualFGFinishDate) updatedOrder.actualFGFinishDate = nowIsoStr;
          }

          updatedOrder.history = [
            ...(updatedOrder.history || []),
            {
              timestamp: nowIsoStr,
              fromStatus: prevStatus,
              toStatus: matchedProc,
              notes: `Stage updated via Telegram by ${mutation.senderName}.`,
            },
          ];
          changes.push(`Stage: ${prevStatus} -> ${matchedProc}`);
        }
      }

      // Validate and apply line change
      if (mutation.nextLine) {
        const linePool = availableLines.length > 0 ? availableLines : ['Line 1', 'Line 2', 'Line 3'];
        const matchedLine = linePool.find(
          (ln) => ln.trim().toLowerCase() === mutation.nextLine!.trim().toLowerCase()
        );
        if (!matchedLine) {
          return {
            ok: false,
            summaryText: '',
            errorText: `Unknown line "${mutation.nextLine}". Valid lines: ${linePool.join(', ')}.`,
          };
        }
        if (matchedLine !== (targetOrder.line || 'Line 2')) {
          const prevLine = targetOrder.line || 'Line 2';
          updatedOrder.line = matchedLine;
          changes.push(`Line: ${prevLine} -> ${matchedLine}`);
        }
      }

      // Completed qty
      if (typeof mutation.completedQty === 'number' && Number.isFinite(mutation.completedQty) && mutation.completedQty >= 0) {
        const cleanQty = Math.round(mutation.completedQty);
        updatedOrder.completedQty = cleanQty;
        changes.push(`Completed Qty: ${cleanQty}/${updatedOrder.quantity} pcs`);
      }

      // FG ETA Date override
      if (mutation.fgEtaDate && /^\d{4}-\d{2}-\d{2}$/.test(mutation.fgEtaDate.trim())) {
        updatedOrder.fgEtaDate = mutation.fgEtaDate.trim();
        changes.push(`FG ETA: ${updatedOrder.fgEtaDate}`);
      }

      // Append note
      if (mutation.noteAppend && mutation.noteAppend.trim()) {
        const cleanNote = mutation.noteAppend.trim().slice(0, 300);
        updatedOrder.notes = updatedOrder.notes
          ? `${updatedOrder.notes} | [TG ${mutation.senderName}] ${cleanNote}`
          : `[TG ${mutation.senderName}] ${cleanNote}`;
        changes.push(`Note added: "${cleanNote}"`);
      }

      if (changes.length === 0) {
        return {
          ok: true,
          summaryText: `${targetOrder.orderNumber} already reflects those values (${targetOrder.status}, ${targetOrder.line || 'Line 2'}).`,
        };
      }

      const nextOrders = currentOrders.map((o) =>
        o.id === targetOrder.id ? stampEdited(updatedOrder) : o
      );
      void saveState(nextOrders);

      return {
        ok: true,
        summaryText: `Updated ${targetOrder.orderNumber} (${targetOrder.styleCode}): ${changes.join(' | ')}`,
      };
    },
    [isReadOnly, orders, processes, availableLines, modelLeadTimes, modelCatalogue]
  );

  const telegramBridge = useTelegramBridge({
    enabledByRole: Boolean(currentUser) && !isReadOnly && isCloudHydrated,
    orders,
    processes,
    availableLines,
    offDays,
    ovtDays,
    ovtConfigs,
    modelLeadTimes,
    modelCatalogue,
    dashboardRemarksMap,
    dailyConclusions,
    onApplyTelegramOrderUpdate: handleApplyTelegramOrderUpdate,
    onToast: (msg) => setToastMessage(msg),
  });

  useEffect(() => {
    notifyTelegramStageRef.current = (orderNumber, fromStatus, toStatus, line) => {
      void telegramBridge.notifyOrderStageChange(orderNumber, fromStatus, toStatus, line);
    };
  }, [telegramBridge.notifyOrderStageChange]);

  const whatsAppAlerts = useWhatsAppAlerts({
    enabledByRole: Boolean(currentUser) && !isReadOnly && isCloudHydrated,
    orders,
    processes,
    availableLines,
    offDays,
    ovtDays,
    ovtConfigs,
    modelLeadTimes,
    modelCatalogue,
    dashboardRemarksMap,
    dailyConclusions,
  });

  useEffect(() => {
    notifyWhatsAppStageRef.current = (orderNumber, fromStatus, toStatus, line) => {
      void whatsAppAlerts.notifyOrderStageChange(orderNumber, fromStatus, toStatus, line);
    };
  }, [whatsAppAlerts.notifyOrderStageChange]);

  const handleCleanProcess = (orderId: string, processField: 'actualCuttingStart' | 'actualSewingStart' | 'actualFGFinishDate') => {
    const targetOrder = orders.find(o => o.id === orderId);
    if (!targetOrder) {
      setToastMessage('This order is archived and read-only — view it in Reports');
      return;
    }
    
    const updatedOrder = { ...targetOrder };
    
    if (processField === 'actualFGFinishDate') {
      updatedOrder.actualFGFinishDate = undefined;
      
      const fgIdx = processes.findIndex(p => {
        const n = p.toLowerCase();
        return n.includes('finish') || n.includes('good') || n.includes('complete');
      });
      if (fgIdx > 0) {
        updatedOrder.status = processes[fgIdx - 1];
      } else {
        updatedOrder.status = 'Sewing';
      }
      
      if (targetOrder.status !== updatedOrder.status) {
        updatedOrder.history = [
          ...(updatedOrder.history || []),
          {
            timestamp: new Date().toISOString(),
            fromStatus: targetOrder.status,
            toStatus: updatedOrder.status,
            notes: 'Cleaned Finish Good lead time and reverted status to Sewing.'
          }
        ];
      }
    } 
    else if (processField === 'actualSewingStart') {
      updatedOrder.actualSewingStart = undefined;
      updatedOrder.actualFGFinishDate = undefined;

      const targetIsCmt = isCmtOrder(targetOrder, modelLeadTimes, modelCatalogue);
      const sewIdx = processes.findIndex(p => p.toLowerCase().includes('sew'));
      if (targetIsCmt) {
        updatedOrder.status = processes[0] || 'Start';
      } else if (sewIdx > 0) {
        updatedOrder.status = processes[sewIdx - 1];
      } else {
        updatedOrder.status = 'Cutting';
      }
      
      if (targetOrder.status !== updatedOrder.status) {
        updatedOrder.history = [
          ...(updatedOrder.history || []),
          {
            timestamp: new Date().toISOString(),
            fromStatus: targetOrder.status,
            toStatus: updatedOrder.status,
            notes: targetIsCmt
              ? 'Cleaned Sewing lead time and reverted CMT order status to Start.'
              : 'Cleaned Sewing lead time and reverted status to Cutting.'
          }
        ];
      }
    } 
    else if (processField === 'actualCuttingStart') {
      updatedOrder.actualCuttingStart = undefined;
      updatedOrder.actualSewingStart = undefined;
      updatedOrder.actualFGFinishDate = undefined;
      
      updatedOrder.status = processes[0] || 'Cutting';
      
      if (targetOrder.status !== updatedOrder.status) {
        updatedOrder.history = [
          ...(updatedOrder.history || []),
          {
            timestamp: new Date().toISOString(),
            fromStatus: targetOrder.status,
            toStatus: updatedOrder.status,
            notes: 'Cleaned Cutting lead time and reset status.'
          }
        ];
      }
    }

    const updated = orders.map(o => o.id === orderId ? stampEdited(updatedOrder) : o);
    saveState(updated);
  };

  const handleSaveCheckpoint = async (name: string) => {
    if (isReadOnly || !backupsLoadedRef.current) {
      setToastMessage('Please wait until backups finish loading before saving.');
      return;
    }
    const newCheckpoint: Checkpoint = {
      id: 'cp_' + Math.random().toString(36).substring(2, 11),
      name: name,
      timestamp: new Date().toISOString(),
      orders: JSON.parse(JSON.stringify(orders)),
      processes: [...processes]
    };

    try {
      const res = await saveBackup(newCheckpoint, 'handleSaveCheckpoint');
      const updatedCheckpoints = [res.checkpoint, ...(checkpoints || [])];
      setCheckpoints(updatedCheckpoints);
      latestCheckpointsRef.current = updatedCheckpoints;
      setToastMessage(
        res.oversizeWarning
          ? `Saved backup "${name}" (${res.sizeKiB} KiB — exceeds 800 KB warning)!`
          : `Saved checkpoint "${name}" (${res.sizeKiB} KiB) to backups/${res.checkpoint.id}!`
      );
    } catch (err: any) {
      setToastMessage(`Failed to save checkpoint: ${err?.message || 'Unknown error'}`);
    }
  };

  const handleRestoreCheckpoint = (checkpointId: string) => {
    const checkpoint = checkpoints.find(cp => cp.id === checkpointId);
    if (!checkpoint) return;

    const stampedOrders = (checkpoint.orders || []).map(o => stampEdited(o));
    setOrders(stampedOrders);
    setProcesses(checkpoint.processes);
    saveState(
      stampedOrders,
      undefined,
      checkpoint.processes,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      true,
      true
    );
    setToastMessage(`Successfully restored board state to checkpoint "${checkpoint.name}"!`);
  };

  const handleDeleteCheckpoint = async (checkpointId: string) => {
    if (isReadOnly || !backupsLoadedRef.current) return;
    if (cloudSchemaVersionRef.current < 2 && legacyCheckpointsRef.current.some(cp => cp.id === checkpointId)) {
      // If migration hasn't run yet, warn user to migrate first so legacy field doesn't keep it
      setToastMessage('Run the one-time checkpoint migration first so deleted checkpoints stay deleted.');
      return;
    }
    try {
      await deleteBackup(checkpointId, 'handleDeleteCheckpoint');
      const updatedCheckpoints = checkpoints.filter(cp => cp.id !== checkpointId);
      setCheckpoints(updatedCheckpoints);
      latestCheckpointsRef.current = updatedCheckpoints;
      setToastMessage(`Deleted backup "${checkpointId}" from Firestore.`);
    } catch (err: any) {
      setToastMessage(`Failed to delete checkpoint: ${err?.message || 'Unknown error'}`);
    }
  };

  const handleImportCheckpoints = async (imported: Checkpoint[]) => {
    if (isReadOnly || !backupsLoadedRef.current) return;
    try {
      const existingIds = new Set((checkpoints || []).map(c => c.id));
      const res = await importBackups(imported, existingIds);
      const updatedCheckpoints = [...res.imported, ...(checkpoints || [])].sort(
        (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
      );
      setCheckpoints(updatedCheckpoints);
      latestCheckpointsRef.current = updatedCheckpoints;
      setToastMessage(
        `Imported ${res.imported.length} backup(s) into backups/*${res.skippedCount > 0 ? ` (${res.skippedCount} duplicate IDs skipped)` : ''}!`
      );
    } catch (err: any) {
      setToastMessage(`Import failed: ${err?.message || 'Unknown error'}`);
    }
  };

  const handleTriggerDailyAutoBackupNow = useCallback(async () => {
    if (isReadOnly || !backupsLoadedRef.current) return;
    const currentCps = latestCheckpointsRef.current || [];
    const currentOrders = latestBoardDataRef.current.orders || orders;
    const currentProcesses = latestBoardDataRef.current.processes || processes;

    if (!currentOrders || currentOrders.length === 0) return;

    const { updatedCheckpoints, newCheckpoint } = generateDailyAutoBackup(
      currentCps,
      currentOrders,
      currentProcesses
    );

    try {
      const res = await saveBackup(newCheckpoint, 'handleTriggerDailyAutoBackupNow');
      setCheckpoints(updatedCheckpoints);
      latestCheckpointsRef.current = updatedCheckpoints;
      setToastMessage(
        `Daily Auto Backup written to backups/${DAILY_AUTO_BACKUP_DOC_ID} (${res.sizeKiB} KiB): "${newCheckpoint.name}"`
      );
    } catch (err: any) {
      setToastMessage(`Daily backup failed: ${err?.message || 'Unknown error'}`);
    }
  }, [isReadOnly, orders, processes]);

  const handleDownloadRawBoardBackup = useCallback(async () => {
    await downloadRawBoardBackupJson();
    setToastMessage('Downloaded raw boards/default backup JSON.');
  }, []);

  const handleRunCheckpointsMigration = useCallback(async () => {
    if (isReadOnly || isMigratingBackups) return;
    setIsMigratingBackups(true);
    try {
      const res = await migrateLegacyCheckpointsToSubcollection();
      cloudSchemaVersionRef.current = SUPPORTED_BOARD_SCHEMA_VERSION;
      setCloudSchemaVersion(SUPPORTED_BOARD_SCHEMA_VERSION);
      setIsSchemaTooNew(false);
      legacyCheckpointsRef.current = [];
      setLegacyCheckpointCount(0);
      backupsLoadedRef.current = true;
      setBackupsLoaded(true);
      setCheckpoints(res.checkpoints);
      latestCheckpointsRef.current = res.checkpoints;

      if (res.alreadyMigrated) {
        setToastMessage(`Already migrated (schemaVersion 2). Loaded ${res.checkpoints.length} backup(s) from backups/*.`);
      } else {
        setToastMessage(
          `Migration complete! Created ${res.migratedCount} backup doc(s) (${res.skippedExistingCount} already existed) and set schemaVersion: 2.`
        );
      }
    } catch (err: any) {
      setToastMessage(`Migration failed: ${err?.message || 'Unknown error'}`);
    } finally {
      setIsMigratingBackups(false);
    }
  }, [isReadOnly, isMigratingBackups]);

  const handlePruneOldBackups = useCallback(async (toDelete: Checkpoint[]) => {
    if (isReadOnly || !backupsLoadedRef.current || isPruningBackups) return;
    setIsPruningBackups(true);
    try {
      const deletedCount = await pruneExcessBackups(toDelete);
      const deletedSet = new Set(toDelete.map(cp => cp.id));
      const remaining = (latestCheckpointsRef.current || []).filter(cp => !deletedSet.has(cp.id));
      setCheckpoints(remaining);
      latestCheckpointsRef.current = remaining;
      setToastMessage(`Pruned ${deletedCount} older backup document(s) cleanly.`);
    } catch (err: any) {
      setToastMessage(`Prune failed: ${err?.message || 'Unknown error'}`);
    } finally {
      setIsPruningBackups(false);
    }
  }, [isReadOnly, isPruningBackups]);

  const handleUpdateDashboardRemarks = (remarks: string, monthKey: string) => {
    const updatedRemarksMap = {
      ...dashboardRemarksMap,
      [monthKey]: remarks
    };

    setDashboardRemarksMap(updatedRemarksMap);
    safePersistBoardToFirestore({ dashboardRemarksMap: updatedRemarksMap }, true);
    setToastMessage(`Dashboard remarks updated successfully!`);
  };

  // Deleted-order tombstones (matched by id AND order number in syncHelper)
  const rememberDeleted = (list: ProductionOrder[]) => {
    const keys = list.flatMap(o => [o.id, o.orderNumber]).filter(Boolean) as string[];
    const next = Array.from(new Set([...deletedOrderNumbers, ...keys]));
    setDeletedOrderNumbers(next);
    try { localStorage.setItem('po_kanban_deleted_orders', JSON.stringify(next)); } catch (e) {}
  };

  const forgetDeleted = (keys: string[]) => {
    const next = deletedOrderNumbers.filter(k => !keys.includes(k));
    if (next.length !== deletedOrderNumbers.length) {
      setDeletedOrderNumbers(next);
      try { localStorage.setItem('po_kanban_deleted_orders', JSON.stringify(next)); } catch (e) {}
    }
  };

  const buildDeletedOrderRecords = (list: ProductionOrder[], source: 'single' | 'bulk'): DeletedOrderRecord[] => {
    const nowIso = new Date().toISOString();
    const actorName = currentUserProfile?.displayName || currentUser?.displayName || '';
    const actorEmail = currentUserProfile?.email || currentUser?.email || '';
    return list.map((ord, idx) => ({
      recordId: `del-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 7)}`,
      order: JSON.parse(JSON.stringify(ord)) as ProductionOrder,
      deletedAt: nowIso,
      deletedByEmail: actorEmail || undefined,
      deletedByName: actorName || undefined,
      source
    }));
  };

  const handleRestoreDeletedOrder = (record: DeletedOrderRecord) => {
    if (isReadOnly) return;
    const targetOrder = record?.order;
    if (!targetOrder) return;

    const currentOrders = latestBoardDataRef.current.orders || orders;
    const duplicateExists = currentOrders.some(
      o =>
        o.id === targetOrder.id ||
        (targetOrder.orderNumber &&
          o.orderNumber &&
          o.orderNumber.trim().toUpperCase() === targetOrder.orderNumber.trim().toUpperCase())
    );
    if (duplicateExists) {
      setToastMessage(`PO ${targetOrder.orderNumber || targetOrder.id} is already active on the board.`);
      return;
    }

    forgetDeleted([targetOrder.id, targetOrder.orderNumber].filter(Boolean) as string[]);

    const nowIso = new Date().toISOString();
    const actorLabel = currentUserProfile?.displayName || currentUserProfile?.email || currentUser?.email || 'Admin';
    const restoredOrder: ProductionOrder = {
      ...JSON.parse(JSON.stringify(targetOrder)),
      updatedAt: nowIso,
      history: [
        ...(targetOrder.history || []),
        {
          timestamp: nowIso,
          fromStatus: targetOrder.status,
          toStatus: targetOrder.status,
          notes: `Restored from Deleted Orders record by ${actorLabel}.`
        }
      ]
    };

    const currentDeletedList = latestBoardDataRef.current.deletedOrders || deletedOrders;
    const nextDeletedOrders = currentDeletedList.map(rec =>
      rec.recordId === record.recordId
        ? { ...rec, restoredAt: nowIso, restoredBy: actorLabel }
        : rec
    );

    const newLog: SyncLog = {
      id: `log-${Date.now()}`,
      timestamp: nowIso,
      fileName: 'Restore Deleted Order',
      recordCount: 1,
      status: 'success',
      details: `Restored deleted PO ${targetOrder.orderNumber || targetOrder.id} back onto board.`
    };

    saveState(
      [...currentOrders, restoredOrder],
      [newLog, ...syncLogs].slice(0, 15),
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      true,
      false,
      nextDeletedOrders
    );
    setToastMessage(`Restored PO ${targetOrder.orderNumber || targetOrder.id} back to the board.`);
  };

  const handleRemoveDeletedOrderLog = (recordId: string) => {
    if (isReadOnly) return;
    const currentDeletedList = latestBoardDataRef.current.deletedOrders || deletedOrders;
    const nextDeletedOrders = currentDeletedList.filter(r => r.recordId !== recordId);
    setDeletedOrders(nextDeletedOrders);
    latestBoardDataRef.current.deletedOrders = nextDeletedOrders;
    safePersistBoardToFirestore({ deletedOrders: nextDeletedOrders }, true, true);
    setToastMessage('Removed entry from Deleted Orders record.');
  };

  const handleClearDeletedOrderLogs = () => {
    if (isReadOnly) return;
    setDeletedOrders([]);
    latestBoardDataRef.current.deletedOrders = [];
    safePersistBoardToFirestore({ deletedOrders: [] }, true, true);
    setToastMessage('Cleared Deleted Orders record.');
  };

  const handleCreateOrUpdateOrder = async (saved: ProductionOrder) => {
    if (isReadOnly) return;
    
    // Immediately close modal for instant UI response
    setEditingOrder(undefined);

    const currentOrders = latestBoardDataRef.current.orders || orders;
    const existingOrder = currentOrders.find(o => o.id === saved.id);

    // Archived orders live outside the live list; editing one must not duplicate it into the board
    const isArchivedOrder = !existingOrder &&
      Object.values(archivedOrdersMap).some(list => Array.isArray(list) && list.some(o => o.id === saved.id));
    if (isArchivedOrder) {
      setToastMessage('This order is archived and read-only — view it in Reports');
      return;
    }

    // Re-creating a previously deleted PO must not be dropped by sync
    if (!existingOrder) {
      forgetDeleted([saved.id, saved.orderNumber].filter(Boolean) as string[]);
    }

    const hasDueDateChanged = existingOrder ? (existingOrder.dueDate !== saved.dueDate) : true;
    const baselineDue = hasDueDateChanged ? saved.dueDate : (existingOrder?.originalDueDate || saved.dueDate);

    const adjustedDueDate = getAdjustedDueDate(baselineDue, offDays, ovtDays, ovtConfigs);
    const dates = calculateStageDueDates(adjustedDueDate, offDays, ovtDays, saved.styleCode, modelLeadTimes, ovtConfigs);
    const isCmt = isCmtOrder(saved, modelLeadTimes, modelCatalogue);

    const processedSaved: ProductionOrder = {
      ...saved,
      ...({ updatedAt: new Date().toISOString() } as any),
      originalDueDate: baselineDue,
      dueDate: adjustedDueDate,
      cuttingDueDate: isCmt ? undefined : dates.cuttingDueDate,
      ...(isCmt ? { actualCuttingStart: undefined } : {}),
      sewingDueDate: dates.sewingDueDate
    };

    const updatedOrders = existingOrder
      ? currentOrders.map(o => o.id === saved.id ? processedSaved : o)
      : [...currentOrders, processedSaved];

    saveState(updatedOrders);
  };

  const handleDeleteOrder = async (orderId: string) => {
    if (isReadOnly) return;
    
    // Immediately close modal
    setEditingOrder(undefined);
    
    const currentOrders = latestBoardDataRef.current.orders || orders;
    const foundOrder = currentOrders.find(o => o.id === orderId);
    let nextDeletedOrders = latestBoardDataRef.current.deletedOrders || deletedOrders;
    if (foundOrder) {
      rememberDeleted([foundOrder]);
      const newRecords = buildDeletedOrderRecords([foundOrder], 'single');
      nextDeletedOrders = [...newRecords, ...nextDeletedOrders].slice(0, 500);
    }

    const updatedOrders = currentOrders.filter(o => o.id !== orderId);
    saveState(updatedOrders, undefined, undefined, undefined, undefined, undefined, undefined, undefined, false, false, nextDeletedOrders);
    setSelectedOrderIds(prev => prev.filter(id => id !== orderId));
  };

  const handleDuplicateOrder = async (orderToDuplicate: ProductionOrder) => {
    if (isReadOnly) return;

    // Generate unique duplicate order number
    const baseNum = orderToDuplicate.orderNumber.replace(/-COPY(-\d+)?$/i, '');
    let newOrderNum = `${baseNum}-COPY`;
    let copyCounter = 1;
    while (orders.some(o => o.orderNumber.toUpperCase() === newOrderNum.toUpperCase()) && copyCounter < 1000) {
      copyCounter++;
      newOrderNum = `${baseNum}-COPY-${copyCounter}`;
    }

    const newId = `order-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
    
    const isCmtDup = isCmtOrder(orderToDuplicate, modelLeadTimes, modelCatalogue);
    const duplicatedOrder: ProductionOrder = {
      ...orderToDuplicate,
      id: newId,
      orderNumber: newOrderNum,
      completedQty: 0,
      status: orderToDuplicate.status,
      cuttingDueDate: isCmtDup ? undefined : orderToDuplicate.cuttingDueDate,
      actualCuttingStart: undefined,
      actualSewingStart: undefined,
      actualFGFinishDate: undefined,
      isMissed: false,
      isDeliveredNextMonth: false,
      missedReason: undefined,
      history: []
    };

    await handleCreateOrUpdateOrder(duplicatedOrder);
    setToastMessage(`Duplicated order #${orderToDuplicate.orderNumber} as #${newOrderNum}`);
  };

  const handleBulkDuplicate = async () => {
    if (isReadOnly || selectedOrderIds.length === 0) return;
    const ordersToDuplicate = orders.filter(o => selectedOrderIds.includes(o.id));
    if (ordersToDuplicate.length === 0) return;

    let currentOrderList = [...orders];
    const newDuplicates: ProductionOrder[] = [];

    for (const orderToDuplicate of ordersToDuplicate) {
      const baseNum = orderToDuplicate.orderNumber.replace(/-COPY(-\d+)?$/i, '');
      let newOrderNum = `${baseNum}-COPY`;
      let copyCounter = 1;
      while (currentOrderList.some(o => o.orderNumber.toUpperCase() === newOrderNum.toUpperCase()) && copyCounter < 1000) {
        copyCounter++;
        newOrderNum = `${baseNum}-COPY-${copyCounter}`;
      }

      const newId = `order-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
      const isCmtBulkDup = isCmtOrder(orderToDuplicate, modelLeadTimes, modelCatalogue);
      const duplicatedOrder: ProductionOrder = {
        ...orderToDuplicate,
        id: newId,
        orderNumber: newOrderNum,
        completedQty: 0,
        status: orderToDuplicate.status,
        cuttingDueDate: isCmtBulkDup ? undefined : orderToDuplicate.cuttingDueDate,
        actualCuttingStart: undefined,
        actualSewingStart: undefined,
        actualFGFinishDate: undefined,
        isMissed: false,
        isDeliveredNextMonth: false,
        missedReason: undefined,
        history: []
      };
      newDuplicates.push(duplicatedOrder);
      currentOrderList.push(duplicatedOrder);
    }

    saveState([...orders, ...newDuplicates]);
    setSelectedOrderIds([]);
    setToastMessage(`Successfully duplicated ${ordersToDuplicate.length} orders!`);
  };

  const handleSelectToggle = React.useCallback((id: string) => {
    setSelectedOrderIds(prev => 
      prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id]
    );
  }, []);

  const handleSelectAllToggle = () => {
    const visibleIds = filteredOrders.map(o => o.id);
    const allAreAlreadySelected = visibleIds.every(id => selectedOrderIds.includes(id));
    
    if (allAreAlreadySelected) {
      setSelectedOrderIds(prev => prev.filter(id => !visibleIds.includes(id)));
    } else {
      setSelectedOrderIds(prev => Array.from(new Set([...prev, ...visibleIds])));
    }
  };

  const handleBulkMoveStatus = (nextStatus: string) => {
    if (selectedOrderIds.length === 0) return;
    
    const updatedOrders = orders.map(order => {
      if (selectedOrderIds.includes(order.id)) {
        const historyUpdates = [...(order.history || [])];
        if (order.status !== nextStatus) {
          historyUpdates.push({
            timestamp: new Date().toISOString(),
            fromStatus: order.status,
            toStatus: nextStatus,
            notes: 'Status updated via Mass Action selection tools.'
          });
        }
        return stampEdited({
          ...order,
          status: nextStatus,
          history: historyUpdates
        });
      }
      return order;
    });

    const newLog: SyncLog = {
      id: `log-${Date.now()}`,
      timestamp: new Date().toISOString(),
      fileName: 'Bulk Status Move',
      recordCount: selectedOrderIds.length,
      status: 'success',
      details: `Moved ${selectedOrderIds.length} orders to process phase: "${nextStatus}"`
    };

    saveState(updatedOrders, [newLog, ...syncLogs].slice(0, 15));
    setSelectedOrderIds([]);
  };

  const handleBulkTagAction = (action: string) => {
    if (selectedOrderIds.length === 0) return;

    const updatedOrders = orders.map(order => {
      if (selectedOrderIds.includes(order.id)) {
        let currentTags = order.tags ? [...order.tags] : [];
        if (action === 'mark-cant-deliver') {
          const nowIso = new Date().toISOString();
          // Can't Deliver and Delivered Next Month are mutually exclusive: switching to Can't Deliver
          // turns the Delivered Next Month flag (and its auto reason) off.
          const keepReason = order.missedReason && !/next month/i.test(order.missedReason) ? order.missedReason : "Can't Deliver";
          return stampEdited({
            ...order,
            isMissed: true,
            isDeliveredNextMonth: false,
            missedReason: keepReason,
            history: [
              ...(order.history || []),
              {
                timestamp: nowIso,
                fromStatus: order.status,
                toStatus: order.status,
                notes: "Flagged as Can't Deliver via bulk action."
              }
            ]
          });
        } else if (action === 'clear-cant-deliver') {
          const nowIso = new Date().toISOString();
          return stampEdited({
            ...order,
            isMissed: false,
            isDeliveredNextMonth: false,
            missedReason: '',
            history: [
              ...(order.history || []),
              {
                timestamp: nowIso,
                fromStatus: order.status,
                toStatus: order.status,
                notes: "Cleared Can't Deliver / Delivered Next Month flag via bulk action."
              }
            ]
          });
        } else if (action === 'mark-deliv-next-month') {
          const nowIso = new Date().toISOString();
          const targetReason = getOrderDisplayReason({ ...order, isDeliveredNextMonth: true }) || 'Delivered Next Month';
          return stampEdited({
            ...order,
            isMissed: true,
            isDeliveredNextMonth: true,
            missedReason: targetReason,
            history: [
              ...(order.history || []),
              {
                timestamp: nowIso,
                fromStatus: order.status,
                toStatus: order.status,
                notes: `Flagged as Delivered Next Month (${targetReason}) via bulk action.`
              }
            ]
          });
        } else if (action === 'clear-deliv-next-month') {
          const nowIso = new Date().toISOString();
          return stampEdited({
            ...order,
            isMissed: false,
            isDeliveredNextMonth: false,
            missedReason: '',
            history: [
              ...(order.history || []),
              {
                timestamp: nowIso,
                fromStatus: order.status,
                toStatus: order.status,
                notes: 'Cleared Delivered Next Month flag via bulk action.'
              }
            ]
          });
        } else if (action === 'add-Bordir') {
          if (!currentTags.includes('Bordir')) currentTags.push('Bordir');
        } else if (action === 'add-Payet') {
          if (!currentTags.includes('Payet')) currentTags.push('Payet');
        } else if (action === 'add-CMT') {
          if (!currentTags.includes('CMT')) currentTags.push('CMT');
        } else if (action === 'toggle-Bordir') {
          currentTags = currentTags.includes('Bordir') ? currentTags.filter(t => t !== 'Bordir') : [...currentTags, 'Bordir'];
        } else if (action === 'toggle-Payet') {
          currentTags = currentTags.includes('Payet') ? currentTags.filter(t => t !== 'Payet') : [...currentTags, 'Payet'];
        } else if (action === 'toggle-CMT') {
          currentTags = currentTags.includes('CMT') ? currentTags.filter(t => t !== 'CMT') : [...currentTags, 'CMT'];
        } else if (action === 'remove-all') {
          currentTags = [];
        }
        const nextWithTags = {
          ...order,
          tags: currentTags
        };
        const isCmtNext = isCmtOrder(nextWithTags, modelLeadTimes, modelCatalogue);
        return stampEdited(
          isCmtNext
            ? {
                ...nextWithTags,
                cuttingDueDate: undefined,
                actualCuttingStart: undefined
              }
            : nextWithTags
        );
      }
      return order;
    });

    const newLog: SyncLog = {
      id: `log-${Date.now()}`,
      timestamp: new Date().toISOString(),
      fileName: 'Bulk Tag Update',
      recordCount: selectedOrderIds.length,
      status: 'success',
      details: `Updated tags (${action}) for ${selectedOrderIds.length} orders`
    };

    saveState(updatedOrders, [newLog, ...syncLogs].slice(0, 15));
    setSelectedOrderIds([]);
  };

  const handleBulkChangePriority = (priority: 'Low' | 'Medium' | 'High') => {
    if (selectedOrderIds.length === 0) return;

    const updatedOrders = orders.map(order => {
      if (selectedOrderIds.includes(order.id)) {
        return stampEdited({
          ...order,
          priority
        });
      }
      return order;
    });

    const newLog: SyncLog = {
      id: `log-${Date.now()}`,
      timestamp: new Date().toISOString(),
      fileName: 'Bulk Priority Shift',
      recordCount: selectedOrderIds.length,
      status: 'success',
      details: `Set priorities for ${selectedOrderIds.length} orders to: "${priority}"`
    };

    saveState(updatedOrders, [newLog, ...syncLogs].slice(0, 15));
    setSelectedOrderIds([]);
  };

  const handleBulkDelete = () => {
    if (selectedOrderIds.length === 0) return;
    const countToDelete = selectedOrderIds.length;
    setPendingConfirm({
      title: `Delete ${countToDelete} Selected Order${countToDelete > 1 ? 's' : ''}`,
      message: `Are you sure you want to permanently delete the ${countToDelete} selected production orders?`,
      confirmLabel: 'Delete Selected',
      variant: 'danger',
      onConfirm: () => {
        setPendingConfirm(null);
        const currentOrders = latestBoardDataRef.current.orders || orders;
        const ordersToDelete = currentOrders.filter(o => selectedOrderIds.includes(o.id));
        rememberDeleted(ordersToDelete);

        const currentDeletedList = latestBoardDataRef.current.deletedOrders || deletedOrders;
        const newRecords = buildDeletedOrderRecords(ordersToDelete, 'bulk');
        const nextDeletedOrders = [...newRecords, ...currentDeletedList].slice(0, 500);

        const updatedOrders = currentOrders.filter(order => !selectedOrderIds.includes(order.id));

        const newLog: SyncLog = {
          id: `log-${Date.now()}`,
          timestamp: new Date().toISOString(),
          fileName: 'Bulk Record Deletion',
          recordCount: countToDelete,
          status: 'warn',
          details: `Deleted ${countToDelete} production orders from system.`
        };

        saveState(updatedOrders, [newLog, ...syncLogs].slice(0, 15), undefined, undefined, undefined, undefined, undefined, undefined, false, false, nextDeletedOrders);
        setSelectedOrderIds([]);
      }
    });
  };

  const switchBoard = (_targetBoardId: string) => {
    // Single board architecture: only 'default' board exists
  };

  const handleCreateBoard = async (name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    setBoardName(trimmed);
    safePersistBoardToFirestore({ name: trimmed }, true);
  };

  const handleRenameBoard = async (_boardId: string, newName: string) => {
    const trimmed = newName.trim();
    if (!trimmed) return;

    setBoardName(trimmed);
    safePersistBoardToFirestore({ name: trimmed }, true);

    const log: SyncLog = {
      id: `log-${Date.now()}`,
      timestamp: new Date().toISOString(),
      fileName: 'Board Renamed',
      recordCount: orders.length,
      status: 'success',
      details: `Renamed main board to "${trimmed}"`
    };
    setSyncLogs(prev => [log, ...prev].slice(0, 15));
    try {
      localStorage.setItem('po_kanban_sync_logs', JSON.stringify([log, ...syncLogs].slice(0, 15)));
    } catch (e) {}
  };

  const handleDeleteBoard = async (_boardId: string) => {
    alert("The main production board cannot be deleted in single-board mode.");
  };

  const handleAddProcess = (name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    if (processes.map(p => p.toLowerCase()).includes(trimmed.toLowerCase())) {
      alert(`A process stage with the name "${trimmed}" already exists!`);
      return;
    }
    const next = [...processes, trimmed];
    setProcesses(next);
    localStorage.setItem('po_kanban_processes', JSON.stringify(next));

    const newLog: SyncLog = {
      id: `log-${Date.now()}`,
      timestamp: new Date().toISOString(),
      fileName: 'Stage Added',
      recordCount: 0,
      status: 'success',
      details: `Added new production pipeline column: "${trimmed}"`
    };
    saveState(orders, [newLog, ...syncLogs].slice(0, 15), next);
  };

  const handleDeleteProcess = (name: string) => {
    const hasOrders = orders.some(o => o.status === name);
    if (hasOrders) {
      alert(`Cannot delete process stage "${name}" because there are production orders currently active in this phase! Please move or delete those orders first.`);
      return;
    }
    const next = processes.filter(p => p !== name);
    setProcesses(next);
    localStorage.setItem('po_kanban_processes', JSON.stringify(next));

    const newLog: SyncLog = {
      id: `log-${Date.now()}`,
      timestamp: new Date().toISOString(),
      fileName: 'Stage Deleted',
      recordCount: 0,
      status: 'warn',
      details: `Removed production pipeline column: "${name}"`
    };
    saveState(orders, [newLog, ...syncLogs].slice(0, 15), next);
  };

  const handleMoveProcess = (index: number, direction: 'left' | 'right') => {
    const nextIndex = direction === 'left' ? index - 1 : index + 1;
    if (nextIndex < 0 || nextIndex >= processes.length) return;

    const next = [...processes];
    const temp = next[index];
    next[index] = next[nextIndex];
    next[nextIndex] = temp;

    setProcesses(next);
    localStorage.setItem('po_kanban_processes', JSON.stringify(next));
    saveState(orders, undefined, next);
  };

  const executeResetAllToDefault = async () => {
    setPendingConfirm(null);
    setIsSyncing(true);
    try {
      const resetOrders = INITIAL_ORDERS.filter(o => 
        o.orderNumber !== 'PO-207' && o.id !== 'PO-207' &&
        o.orderNumber?.toUpperCase() !== 'HAFSAH0920' && o.id?.toUpperCase() !== 'HAFSAH0920'
      );
      const resetProcesses = ['Cutting', 'Sewing', 'Finish Good'];
      setBoardName('Main Board');
      setOrders(resetOrders);
      setProcesses(resetProcesses);
      setSelectedOrderIds([]);

      safePersistBoardToFirestore({
        name: 'Main Board',
        orders: resetOrders,
        processes: resetProcesses
      }, true);
      
      const resetLog: SyncLog = {
        id: `log-${Date.now()}`,
        timestamp: new Date().toISOString(),
        fileName: 'Database Reset',
        recordCount: INITIAL_ORDERS.length,
        status: 'warn',
        details: 'System restored to baseline factory schema models with primary process stages.'
      };
      setSyncLogs([resetLog]);
      try {
        localStorage.setItem('po_kanban_sync_logs', JSON.stringify([resetLog]));
      } catch (e) {}
    } catch (err: any) {
      if (err?.code === 'resource-exhausted' || (err?.message && (err.message.includes('Quota') || err.message.includes('quota') || err.message.includes('resource-exhausted')))) {
        markQuotaExceeded();
      } else {
        console.warn("Error resetting database:", err);
      }
    } finally {
      setIsSyncing(false);
    }
  };

  const resetAllToDefault = () => {
    setPendingConfirm({
      title: 'Restore Default Database',
      message: 'Are you sure you want to restore the simulation default database? This will clear current mockups.',
      confirmLabel: 'Restore Default',
      variant: 'warning',
      onConfirm: () => {
        void executeResetAllToDefault();
      }
    });
  };

  const isKanbanOrderDone = useCallback((order: ProductionOrder) => {
    const lastProc = (processes && processes.length > 0 ? processes[processes.length - 1] : 'Finish Good').trim().toLowerCase();
    const st = (order.status || '').trim().toLowerCase();
    const qty = Number(order.quantity) || 0;
    const compQty = Number(order.completedQty) || 0;
    return (
      st === lastProc ||
      st.includes('finish') ||
      st.includes('selesai') ||
      st.includes('done') ||
      st.includes('complete') ||
      st === 'fg' ||
      (qty > 0 && compQty >= qty) ||
      isOrderDelivered(order)
    );
  }, [processes]);

  const matchesKanbanQuickFilter = useCallback((order: ProductionOrder, filterMode: 'all' | 'overdue' | 'due_soon' | 'bordir_payet' | 'cmt' | 'cant_deliver', todayStr: string) => {
    if (filterMode === 'all') return true;
    if (filterMode === 'cant_deliver') return isCantDeliver(order);
    if (filterMode === 'bordir_payet') {
      return getEffectiveOrderTags(order, modelLeadTimes, modelCatalogue).some(tg => /bordir|payet/i.test(tg));
    }
    if (filterMode === 'cmt') {
      return isCmtOrder(order, modelLeadTimes, modelCatalogue);
    }
    if (isKanbanOrderDone(order) || isCantDeliver(order)) return false;
    const targetDate = order.fgEtaDate || order.dueDate;
    if (!targetDate) return false;
    if (filterMode === 'overdue') {
      return targetDate < todayStr;
    }
    if (filterMode === 'due_soon') {
      if (targetDate < todayStr) return false;
      const workingDelta = targetDate === todayStr ? 0 : countWorkingDaysDifference(targetDate, todayStr, offDays, ovtDays);
      return workingDelta <= 2;
    }
    return true;
  }, [isKanbanOrderDone, modelLeadTimes, modelCatalogue, offDays, ovtDays]);

  const kanbanBuyerOptions = React.useMemo(() => {
    const cutoffMonth = getArchiveCutoffMonth(new Date());
    const archivedForMonth = (selectedMonthFilter !== 'All' && selectedMonthFilter <= cutoffMonth)
      ? (archivedOrdersMap[selectedMonthFilter] || [])
      : [];
    const pool = archivedForMonth.length > 0 ? [...orders, ...archivedForMonth] : orders;
    return {
      buyers: getUniqueBuyers(pool),
      includeNoBuyer: hasOrdersWithoutBuyer(pool),
    };
  }, [orders, archivedOrdersMap, selectedMonthFilter]);

  const kanbanQuickFilterCounts = React.useMemo(() => {
    const todayStr = formatLocalDate(new Date());
    const counts = { all: 0, overdue: 0, due_soon: 0, bordir_payet: 0, cmt: 0, cant_deliver: 0 };
    orders.forEach(order => {
      const orderMonth = (order.dueDate || '').substring(0, 7);
      const matchesMonth = selectedMonthFilter === 'All' || orderMonth === selectedMonthFilter;
      const orderLine = order.line || 'Line 2';
      const matchesLine = selectedLineFilter === 'All' || orderLine === selectedLineFilter;
      const matchesBuyer = matchesBuyerFilter(order, selectedBuyerFilter);
      const matchesFiftyPercent = !showFiftyPercentOnly || isPartialFiftyPercentOrder(order, modelCatalogue);
      if (!matchesMonth || !matchesLine || !matchesBuyer || !matchesFiftyPercent) return;
      counts.all += 1;
      if (matchesKanbanQuickFilter(order, 'overdue', todayStr)) counts.overdue += 1;
      if (matchesKanbanQuickFilter(order, 'due_soon', todayStr)) counts.due_soon += 1;
      if (matchesKanbanQuickFilter(order, 'bordir_payet', todayStr)) counts.bordir_payet += 1;
      if (matchesKanbanQuickFilter(order, 'cmt', todayStr)) counts.cmt += 1;
      if (matchesKanbanQuickFilter(order, 'cant_deliver', todayStr)) counts.cant_deliver += 1;
    });
    return counts;
  }, [orders, selectedMonthFilter, selectedLineFilter, selectedBuyerFilter, showFiftyPercentOnly, modelCatalogue, matchesKanbanQuickFilter]);

  // Column Filters - Memoized to eliminate recalculation on unrelated re-renders
  const filteredOrders = React.useMemo(() => {
    const qLower = searchQuery.toLowerCase().trim();
    const todayStr = formatLocalDate(new Date());
    return orders.filter(order => {
      const effectiveTags = getEffectiveOrderTags(order, modelLeadTimes, modelCatalogue);
      const matchesSearch = !qLower ||
        order.orderNumber.toLowerCase().includes(qLower) ||
        order.styleCode.toLowerCase().includes(qLower) ||
        order.customer.toLowerCase().includes(qLower) ||
        (order.color && order.color.toLowerCase().includes(qLower)) ||
        effectiveTags.some(tg => tg.toLowerCase().includes(qLower)) ||
        (order.notes && order.notes.toLowerCase().includes(qLower));
        
      const matchesFiftyPercent = !showFiftyPercentOnly || isPartialFiftyPercentOrder(order, modelCatalogue);

      const orderMonth = (order.dueDate || '').substring(0, 7);
      const matchesMonth = selectedMonthFilter === 'All' || orderMonth === selectedMonthFilter;

      const orderLine = order.line || 'Line 2';
      const matchesLine = selectedLineFilter === 'All' || orderLine === selectedLineFilter;

      const matchesBuyer = matchesBuyerFilter(order, selectedBuyerFilter);

      const matchesQuick = matchesKanbanQuickFilter(order, kanbanQuickFilter, todayStr);

      return matchesSearch && matchesFiftyPercent && matchesMonth && matchesLine && matchesBuyer && matchesQuick;
    });
  }, [orders, searchQuery, showFiftyPercentOnly, selectedMonthFilter, selectedLineFilter, selectedBuyerFilter, modelLeadTimes, modelCatalogue, kanbanQuickFilter, matchesKanbanQuickFilter]);

  // Merged set strictly for rendering Kanban columns: live orders (unflagged) plus archived orders from archivedOrdersMap,
  // but only include an archived month's orders when selectedMonthFilter === that month AND that month is at or before getArchiveCutoffMonth().
  // Never show archived cards when selectedMonthFilter === 'All'.
  const boardDisplayOrders = React.useMemo(() => {
    const cutoffMonth = getArchiveCutoffMonth(new Date());
    const isPastArchivedMonth = selectedMonthFilter !== 'All' && selectedMonthFilter <= cutoffMonth;

    if (!isPastArchivedMonth) {
      return filteredOrders;
    }

    const archivedForMonth = archivedOrdersMap[selectedMonthFilter] || [];
    if (archivedForMonth.length === 0) {
      return filteredOrders;
    }

    const qLower = searchQuery.toLowerCase().trim();
    const todayStr = formatLocalDate(new Date());
    const liveIds = new Set(filteredOrders.map(o => o.id));

    const taggedArchived: ProductionOrder[] = archivedForMonth
      .filter(o => !liveIds.has(o.id))
      .map(o => ({ ...o, isArchived: true }))
      .filter(order => {
        const effectiveTags = getEffectiveOrderTags(order, modelLeadTimes, modelCatalogue);
        const matchesSearch = !qLower ||
          order.orderNumber.toLowerCase().includes(qLower) ||
          order.styleCode.toLowerCase().includes(qLower) ||
          order.customer.toLowerCase().includes(qLower) ||
          (order.color && order.color.toLowerCase().includes(qLower)) ||
          effectiveTags.some(tg => tg.toLowerCase().includes(qLower)) ||
          (order.notes && order.notes.toLowerCase().includes(qLower));

        const matchesFiftyPercent = !showFiftyPercentOnly || isPartialFiftyPercentOrder(order, modelCatalogue);

        const orderMonth = (order.dueDate || '').substring(0, 7);
        const matchesMonth = selectedMonthFilter === 'All' || orderMonth === selectedMonthFilter;

        const orderLine = order.line || 'Line 2';
        const matchesLine = selectedLineFilter === 'All' || orderLine === selectedLineFilter;

        const matchesBuyer = matchesBuyerFilter(order, selectedBuyerFilter);

        const matchesQuick = matchesKanbanQuickFilter(order, kanbanQuickFilter, todayStr);

        return matchesSearch && matchesFiftyPercent && matchesMonth && matchesLine && matchesBuyer && matchesQuick;
      });

    return [...filteredOrders, ...taggedArchived];
  }, [filteredOrders, archivedOrdersMap, selectedMonthFilter, searchQuery, showFiftyPercentOnly, selectedLineFilter, selectedBuyerFilter, modelLeadTimes, modelCatalogue, kanbanQuickFilter, matchesKanbanQuickFilter]);

  // Precomputed sorted orders grouped by process stage in single pass for instant Kanban rendering
  const sortedOrdersByProcess = React.useMemo(() => {
    const map: Record<string, ProductionOrder[]> = {};
    processes.forEach(p => {
      map[p] = [];
    });

    boardDisplayOrders.forEach(o => {
      if (map[o.status]) {
        map[o.status].push(o);
      } else {
        map[o.status] = [o];
      }
    });

    Object.keys(map).forEach(proc => {
      const list = map[proc];
      if (sortBy === 'actualDateAsc') {
        list.sort((a, b) => getActualStageDate(a, proc).localeCompare(getActualStageDate(b, proc)));
      } else if (sortBy === 'actualDateDesc') {
        list.sort((a, b) => getActualStageDate(b, proc).localeCompare(getActualStageDate(a, proc)));
      } else if (sortBy === 'dueDateAsc') {
        list.sort((a, b) => (a.dueDate || '').localeCompare(b.dueDate || ''));
      } else if (sortBy === 'dueDateDesc') {
        list.sort((a, b) => (b.dueDate || '').localeCompare(a.dueDate || ''));
      } else if (sortBy === 'startDateAsc') {
        list.sort((a, b) => (a.startDate || '').localeCompare(b.startDate || ''));
      } else if (sortBy === 'startDateDesc') {
        list.sort((a, b) => (b.startDate || '').localeCompare(a.startDate || ''));
      }
    });

    return map;
  }, [boardDisplayOrders, processes, sortBy]);

  // Swimlane lines array
  const swimlaneLines = React.useMemo(() => {
    if (selectedLineFilter !== 'All') {
      return [selectedLineFilter];
    }
    const linesSet = new Set<string>(['Line 1', 'Line 2', 'Line 3']);
    boardDisplayOrders.forEach(o => {
      linesSet.add(o.line || 'Line 2');
    });
    return Array.from(linesSet).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  }, [selectedLineFilter, boardDisplayOrders]);

  // Precomputed sorted orders grouped by line and process stage for Swimlane Kanban rendering
  const sortedOrdersByLineAndProcess = React.useMemo(() => {
    const result: Record<string, Record<string, ProductionOrder[]>> = {};
    swimlaneLines.forEach(ln => {
      result[ln] = {};
      processes.forEach(p => {
        result[ln][p] = [];
      });
    });

    boardDisplayOrders.forEach(o => {
      const ln = o.line || 'Line 2';
      if (!result[ln]) {
        result[ln] = {};
        processes.forEach(p => {
          result[ln][p] = [];
        });
      }
      const st = o.status;
      if (result[ln][st]) {
        result[ln][st].push(o);
      } else {
        result[ln][st] = [o];
      }
    });

    swimlaneLines.forEach(ln => {
      if (!result[ln]) return;
      processes.forEach(proc => {
        const list = result[ln][proc] || [];
        if (sortBy === 'actualDateAsc') {
          list.sort((a, b) => getActualStageDate(a, proc).localeCompare(getActualStageDate(b, proc)));
        } else if (sortBy === 'actualDateDesc') {
          list.sort((a, b) => getActualStageDate(b, proc).localeCompare(getActualStageDate(a, proc)));
        } else if (sortBy === 'dueDateAsc') {
          list.sort((a, b) => (a.dueDate || '').localeCompare(b.dueDate || ''));
        } else if (sortBy === 'dueDateDesc') {
          list.sort((a, b) => (b.dueDate || '').localeCompare(a.dueDate || ''));
        } else if (sortBy === 'startDateAsc') {
          list.sort((a, b) => (a.startDate || '').localeCompare(b.startDate || ''));
        } else if (sortBy === 'startDateDesc') {
          list.sort((a, b) => (b.startDate || '').localeCompare(a.startDate || ''));
        }
      });
    });

    return result;
  }, [boardDisplayOrders, swimlaneLines, processes, sortBy]);

  // Column Sort
  const sortedFilteredOrders = React.useMemo(() => {
    const list = [...filteredOrders];
    if (sortBy === 'dueDateAsc') {
      return list.sort((a, b) => {
        const da = a.dueDate || '';
        const db = b.dueDate || '';
        return da.localeCompare(db);
      });
    } else if (sortBy === 'dueDateDesc') {
      return list.sort((a, b) => {
        const da = a.dueDate || '';
        const db = b.dueDate || '';
        return db.localeCompare(da);
      });
    } else if (sortBy === 'startDateAsc') {
      return list.sort((a, b) => {
        const sa = a.startDate || '';
        const sb = b.startDate || '';
        return sa.localeCompare(sb);
      });
    } else if (sortBy === 'startDateDesc') {
      return list.sort((a, b) => {
        const sa = a.startDate || '';
        const sb = b.startDate || '';
        return sb.localeCompare(sa);
      });
    }
    return list;
  }, [filteredOrders, sortBy]);

  // Sanitize actual dates for reports so that if an order has been moved back to an early stage,
  // we do not leak subsequent actual dates onto report timelines.
  // Combines live orders with on-demand loaded historical archived orders.
  const sanitizedOrdersForReports = React.useMemo(() => {
    return ordersForReports.map(o => {
      const statusLower = o.status.toLowerCase();
      const statusIdx = processes.indexOf(o.status);
      const cIdx = processes.findIndex(p => p.toLowerCase().includes('cut'));
      const sIdx = processes.findIndex(p => p.toLowerCase().includes('sew'));
      const fIdx = processes.findIndex(p => {
        const n = p.toLowerCase();
        return n.includes('finish') || n.includes('good') || n.includes('complete') || n.includes('done');
      });

      const isBeforeCutting = (cIdx !== -1 && statusIdx !== -1 && statusIdx < cIdx) || 
        (!statusLower.includes('cut') && !statusLower.includes('sew') && !statusLower.includes('finish') && !statusLower.includes('good') && !statusLower.includes('complete') && !statusLower.includes('done'));

      const isBeforeSewing = (sIdx !== -1 && statusIdx !== -1 && statusIdx < sIdx) || 
        (!statusLower.includes('sew') && !statusLower.includes('finish') && !statusLower.includes('good') && !statusLower.includes('complete') && !statusLower.includes('done'));

      const isBeforeFG = (fIdx !== -1 && statusIdx !== -1 && statusIdx < fIdx) || 
        (!statusLower.includes('finish') && !statusLower.includes('good') && !statusLower.includes('complete') && !statusLower.includes('done'));

      const isCmt = isCmtOrder(o, modelLeadTimes, modelCatalogue);
      const actCutRaw = isCmt ? undefined : (o.actualCuttingStart || (getActualDateFromHistory(o, 'cutting') ?? undefined));
      const actSewRaw = o.actualSewingStart || (getActualDateFromHistory(o, 'sewing') ?? undefined);
      const actFGRaw = o.actualFGFinishDate || (getActualDateFromHistory(o, 'fg') ?? undefined);

      return {
        ...o,
        cuttingDueDate: isCmt ? undefined : o.cuttingDueDate,
        actualCuttingStart: (!isCmt && actCutRaw && !isBeforeCutting) ? actCutRaw : undefined,
        actualSewingStart: (actSewRaw && !isBeforeSewing) ? actSewRaw : undefined,
        actualFGFinishDate: (actFGRaw && !isBeforeFG) ? actFGRaw : undefined,
      };
    });
  }, [ordersForReports, processes, modelLeadTimes, modelCatalogue]);

  // Report filters should respect both the global Month filter and the active Line filter
  const reportOrders = sanitizedOrdersForReports.filter(order => {
    const orderMonth = (order.dueDate || '').substring(0, 7);
    const matchesMonth = selectedMonthFilter === 'All' || orderMonth === selectedMonthFilter;
    const orderLine = order.line || 'Line 2';
    const matchesLine = selectedLineFilter === 'All' || orderLine === selectedLineFilter;
    return matchesMonth && matchesLine;
  });

  // Orders passed to the LifecycleReport should only be filtered by Month.
  // The LifecycleReport has its own local, dedicated dropdown filter for Production Line,
  // which lets the user view any line independently of the Board's line selection.
  const lifecycleReportOrders = sanitizedOrdersForReports.filter(order => {
    const orderMonth = (order.dueDate || '').substring(0, 7);
    const matchesMonth = selectedMonthFilter === 'All' || orderMonth === selectedMonthFilter;
    return matchesMonth;
  });

  // StatsDashboard metrics: reflect boardDisplayOrders when a past archived month is selected,
  // but continue reflecting live-only counts when viewing "All Months" or a month within current rolling window.
  const statsOrders = React.useMemo(() => {
    const cutoffMonth = getArchiveCutoffMonth(new Date());
    const isPastArchivedMonth = selectedMonthFilter !== 'All' && selectedMonthFilter <= cutoffMonth;
    if (isPastArchivedMonth) {
      return boardDisplayOrders;
    }
    return orders.filter(order => {
      const orderMonth = (order.dueDate || '').substring(0, 7);
      const matchesMonth = selectedMonthFilter === 'All' || orderMonth === selectedMonthFilter;
      const orderLine = order.line || 'Line 2';
      const matchesLine = selectedLineFilter === 'All' || orderLine === selectedLineFilter;
      const matchesBuyer = matchesBuyerFilter(order, selectedBuyerFilter);
      return matchesMonth && matchesLine && matchesBuyer;
    });
  }, [selectedMonthFilter, boardDisplayOrders, orders, selectedLineFilter, selectedBuyerFilter]);

  // Drag and drop event handlers for Columns
  const handleDragOverColumn = (e: React.DragEvent) => {
    e.preventDefault();
  };

  const handleDropOnColumn = (e: React.DragEvent, targetStatus: ProductionStatus, targetLine?: string) => {
    e.preventDefault();
    const orderId = e.dataTransfer.getData('text/plain');
    if (orderId) {
      handleOrderStatusChange(orderId, targetStatus, targetLine);
    }
  };

  if (authLoading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center font-sans antialiased text-xs">
        <div className="flex flex-col items-center space-y-4">
          <div className="h-10 w-10 border-4 border-indigo-600 border-t-transparent rounded-full animate-spin"></div>
          <span className="text-slate-500 font-bold text-[10px] uppercase tracking-wider animate-pulse">Loading ISA Scheduling...</span>
        </div>
      </div>
    );
  }

  if (!currentUser) {
    if (showPublicFgEta) {
      return <PublicFGETAView onBackToLogin={closePublicFgEta} />;
    }
    return <LoginScreen onOpenPublicFGETA={openPublicFgEta} />;
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800 flex flex-col font-sans selection:bg-indigo-100 antialiased text-xs">
      {/* Header Utilities */}
      <header className="bg-white text-slate-900 border-b border-slate-200 sticky top-0 z-30 shadow-xs">
        <div className="max-w-[1650px] mx-auto px-4 sm:px-5 lg:px-8 py-3.5 flex items-center justify-between gap-4">
          
          {/* Logo Brand */}
          <div className="flex items-center space-x-2.5 sm:space-x-3.5 min-w-0">
            <img 
              src={APP_LOGO} 
              alt="Indogarment Sugih Artha Logo" 
              className="h-8 w-8 sm:h-10 sm:w-10 rounded-xl object-contain bg-white p-0.5 border border-slate-200 shadow-2xs shrink-0"
            />
            <div className="min-w-0">
              <h1 className="font-extrabold text-sm sm:text-base tracking-tight text-slate-900 truncate">
                ISA Schedule Monitoring
              </h1>
              <p className="text-[10px] sm:text-[11px] text-slate-400 font-medium truncate">
                Garment Cutting, Sewing & Finishing Operations
              </p>
            </div>
          </div>

          {/* Sync status button bar - Desktop Only */}
          <div className="hidden md:flex items-center flex-wrap gap-2.5 shrink-0">
            {/* Unified Cloud & Sync Engine Hub */}
            {currentUser && (
              <div className="flex items-center bg-slate-100/90 p-0.5 rounded-xl border border-slate-200/90 shadow-3xs text-[9.5px]">
                {/* 1. Connection / Sync Mode */}
                <button
                  onClick={() => setIsSyncModalOpen(true)}
                  className={`flex items-center space-x-1.5 px-2.5 py-1.5 rounded-lg font-bold transition-all cursor-pointer ${
                    isQuotaExceeded
                      ? 'bg-amber-100 text-amber-900 font-extrabold'
                      : 'hover:bg-white text-slate-700 hover:text-slate-900'
                  }`}
                  title={isQuotaExceeded ? "Firebase daily free write quota reached. Click to view sync status or push changes to cloud." : "Connected to Firebase Firestore real-time database. Click for sync details."}
                >
                  {isSyncing ? (
                    <>
                      <RefreshCw size={11} className="animate-spin text-emerald-600 stroke-[2.5]" />
                      <span>Syncing...</span>
                    </>
                  ) : isQuotaExceeded ? (
                    <>
                      <HardDrive size={11} className="text-amber-600 stroke-[2.5]" />
                      <span>Local Mode</span>
                    </>
                  ) : (
                    <>
                      <span className="relative flex h-1.5 w-1.5">
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                        <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-emerald-500"></span>
                      </span>
                      <Cloud size={11} className="text-emerald-600 stroke-[2.5]" />
                      <span>Cloud Synced</span>
                    </>
                  )}
                </button>

                <div className="h-3.5 w-px bg-slate-300/80 mx-0.5" />

                {/* 2. Batch Save Status */}
                {!isReadOnly && (
                  <button
                    onClick={handleManualSaveBoard}
                    disabled={isSyncing}
                    className={`flex items-center space-x-1 px-2.5 py-1.5 rounded-lg font-bold transition-all cursor-pointer active:scale-95 ${
                      unsavedChangesCount > 0
                        ? 'bg-amber-500 text-slate-950 font-black shadow-xs animate-pulse'
                        : 'text-slate-600 hover:bg-white hover:text-slate-900'
                    }`}
                    title={unsavedChangesCount > 0 
                      ? `${unsavedChangesCount} batch change(s) pending. Click to save (or press Ctrl+S)` 
                      : 'All changes saved to cloud (Shortcut: Ctrl+S)'}
                  >
                    {isSyncing ? (
                      <RefreshCw size={11} className="animate-spin text-slate-700 stroke-[2.5]" />
                    ) : unsavedChangesCount > 0 ? (
                      <>
                        <Save size={11} className="stroke-[2.5]" />
                        <span>Save ({unsavedChangesCount})</span>
                      </>
                    ) : (
                      <>
                        <Check size={11} className="text-emerald-600 stroke-[2.5]" />
                        <span>Saved</span>
                        {lastSavedTimeStr && (
                          <span className="text-[8px] text-slate-400 font-mono hidden xl:inline">
                            {lastSavedTimeStr}
                          </span>
                        )}
                      </>
                    )}
                  </button>
                )}

                <div className="h-3.5 w-px bg-slate-300/80 mx-0.5" />

                {/* 3. Write Logs Audit Counter */}
                {!isReadOnly && (
                  <button
                    onClick={() => setIsWriteLogModalOpen(true)}
                    className="flex items-center space-x-1 px-2 py-1.5 rounded-lg font-mono text-[9px] text-slate-500 hover:text-slate-900 hover:bg-white transition-all cursor-pointer"
                    title="Firebase Write Audit Logger: Track every write payload & download diagnostic log"
                  >
                    <Activity size={10} className="text-indigo-500" />
                    <span>Logs</span>
                    <span className={`px-1 py-0.2 rounded text-[7.5px] font-bold ${
                      writeAuditStats.totalErrors > 0 
                        ? 'bg-rose-500 text-white' 
                        : writeAuditStats.totalThrottled > 0 
                          ? 'bg-amber-500 text-slate-900' 
                          : 'bg-slate-200 text-slate-700'
                    }`}>
                      {writeAuditStats.totalAttempts}
                    </span>
                  </button>
                )}
              </div>
            )}

            {currentUser && (
              <div className="flex items-center space-x-2.5 bg-slate-100 border border-slate-200 rounded-xl px-3 py-1.5 shrink-0 select-none">
                <div className={`h-6 w-6 rounded-full flex items-center justify-center text-[10px] font-black uppercase shrink-0 border shadow-3xs ${
                  currentUserProfile?.role === 'admin' 
                    ? 'bg-rose-50 text-rose-700 border-rose-200' 
                    : currentUserProfile?.role === 'editor' 
                      ? 'bg-indigo-50 text-indigo-700 border-indigo-200' 
                      : 'bg-slate-200 text-slate-600 border-slate-300'
                }`}>
                  {(currentUserProfile?.displayName || currentUser.displayName || currentUser.email || 'US').slice(0, 2).toUpperCase()}
                </div>
                <div className="flex flex-col">
                  <span className="text-[10px] text-slate-800 font-extrabold max-w-[120px] truncate leading-tight">
                    {currentUserProfile?.displayName || currentUser.displayName || currentUser.email}
                  </span>
                  <span className={`text-[8px] font-black uppercase tracking-wider leading-none mt-0.5 ${
                    currentUserProfile?.role === 'admin'
                      ? 'text-rose-600'
                      : currentUserProfile?.role === 'editor'
                        ? 'text-indigo-600'
                        : 'text-slate-500'
                  }`}>
                    {currentUserProfile?.role || 'viewer'}
                  </span>
                </div>
                
                {currentUserProfile?.role === 'admin' && (
                  <button
                    onClick={() => setIsUserManagementOpen(true)}
                    className="p-1 hover:bg-slate-200 text-slate-500 hover:text-slate-900 rounded-md transition-all cursor-pointer"
                    title="Manage Users & Roles"
                  >
                    <Settings size={12} className="stroke-[2.5]" />
                  </button>
                )}

                <button
                  onClick={handleLogout}
                  className="p-1 hover:bg-rose-50 text-slate-400 hover:text-rose-600 rounded-md transition-all cursor-pointer"
                  title="Logout"
                >
                  <LogOut size={12} className="stroke-[2.5]" />
                </button>
              </div>
            )}

            {isReadOnly ? (
              <div className="flex items-center space-x-2 bg-amber-50 rounded-xl px-3.5 py-1.5 border border-amber-200 shrink-0 select-none animate-in fade-in duration-300">
                <span className="relative flex h-1.5 w-1.5">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-amber-500"></span>
                </span>
                <span className="text-[10px] text-amber-800 font-extrabold uppercase tracking-wide flex items-center">
                  <Lock size={10} className="mr-1 stroke-[2.5]" />
                  {isSchemaTooNew ? 'Please refresh the app (Read-Only)' : 'Read-Only Viewer Safe Mode'}
                </span>
              </div>
            ) : null}

            {/* Quick action buttons - Minimizable Header Toolbar */}
            {isHeaderToolbarMinimized ? (
              <button
                id="header-expand-tools-btn"
                onClick={toggleHeaderToolbar}
                className="flex items-center space-x-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold px-3 py-1.5 rounded-xl border border-slate-200 transition-all shadow-3xs cursor-pointer text-xs"
                title="Show Quick Tools"
              >
                <span>{t('quick_tools', 'Quick Tools')}</span>
                <ChevronRight size={14} className="stroke-[2.5]" />
              </button>
            ) : (
              <div className="flex items-center flex-wrap gap-2.5 animate-in fade-in duration-200">
                <button
                  id="header-updates-btn"
                  onClick={() => setIsUpdateLogOpen(true)}
                  className="flex items-center space-x-1.5 bg-gradient-to-r from-purple-500/10 via-indigo-500/10 to-indigo-50 hover:from-purple-500/20 hover:to-indigo-500/20 text-indigo-800 font-extrabold px-3.5 py-1.5 rounded-xl border border-indigo-200/80 transition-all shadow-3xs cursor-pointer relative"
                  title="View latest system updates, feature releases, and release notes"
                >
                  <History size={14} className="text-indigo-600 stroke-[2.5]" />
                  <span>{t('update_log', 'Update Log')}</span>
                  <span className="flex h-2 w-2 relative">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-purple-400 opacity-75"></span>
                    <span className="relative inline-flex rounded-full h-2 w-2 bg-purple-600"></span>
                  </span>
                </button>

                {!isReadOnly && (
                  <button
                    id="header-checkpoint-btn"
                    onClick={() => setIsCheckpointOpen(true)}
                    className="flex items-center space-x-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-extrabold px-3.5 py-1.5 rounded-xl border border-indigo-100 transition-all shadow-3xs cursor-pointer"
                    title="Open backups and restore states panel"
                  >
                    <Database size={13} className="stroke-[2.5]" />
                    <span>{t('restore_points', 'Restore Points')}</span>
                    {backupsLoaded && checkpoints.length > 0 ? (
                      <span className="bg-indigo-600 text-white text-[8px] font-black h-4 px-1.5 rounded-full flex items-center justify-center">
                        {checkpoints.length}
                      </span>
                    ) : null}
                  </button>
                )}

                <button
                  id="header-deleted-orders-btn"
                  onClick={() => setIsDeletedOrdersModalOpen(true)}
                  className="flex items-center space-x-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 font-extrabold px-3 py-1.5 rounded-xl border border-rose-200/80 transition-all shadow-3xs cursor-pointer"
                  title="View deleted purchase orders audit record and restore removed orders"
                >
                  <Trash2 size={13} className="stroke-[2.5]" />
                  <span>Deleted Orders</span>
                  {deletedOrders.length > 0 ? (
                    <span className="bg-rose-600 text-white text-[8px] font-black h-4 px-1.5 rounded-full flex items-center justify-center">
                      {deletedOrders.length}
                    </span>
                  ) : null}
                </button>

                {!isReadOnly && (
                  <button
                    id="header-telegram-bridge-btn"
                    onClick={() => setIsTelegramModalOpen(true)}
                    className={`flex items-center space-x-1.5 font-extrabold px-3 py-1.5 rounded-xl border transition-all shadow-3xs cursor-pointer ${
                      telegramBridge.isActiveBridgeTab && telegramBridge.status?.configured
                        ? 'bg-sky-50 hover:bg-sky-100 text-sky-800 border-sky-200'
                        : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
                    }`}
                    title="Telegram 2-Way Bot Bridge & Alerts"
                  >
                    <Send size={13} className="stroke-[2.5] text-sky-600" />
                    <span>Telegram Bot</span>
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        telegramBridge.isActiveBridgeTab && telegramBridge.status?.configured
                          ? 'bg-emerald-500 animate-pulse'
                          : telegramBridge.status?.configured
                            ? 'bg-sky-500'
                            : 'bg-amber-400'
                      }`}
                    />
                  </button>
                )}

                {!isReadOnly && (
                  <button
                    id="header-whatsapp-alerts-btn"
                    onClick={() => setIsWhatsAppModalOpen(true)}
                    className={`flex items-center space-x-1.5 font-extrabold px-3 py-1.5 rounded-xl border transition-all shadow-3xs cursor-pointer ${
                      whatsAppAlerts.status?.configured && whatsAppAlerts.status?.targetConfigured
                        ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border-emerald-200'
                        : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
                    }`}
                    title="WhatsApp 1-Way Alerts (Fonnte)"
                  >
                    <MessageCircle size={13} className="stroke-[2.5] text-emerald-600" />
                    <span>WhatsApp</span>
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        whatsAppAlerts.isActiveBridgeTab && whatsAppAlerts.status?.configured
                          ? 'bg-emerald-500 animate-pulse'
                          : whatsAppAlerts.status?.configured && whatsAppAlerts.status?.targetConfigured
                            ? 'bg-emerald-500'
                            : 'bg-amber-400'
                      }`}
                    />
                  </button>
                )}

                {/* Hide Button matching 'Hide <' design */}
                <button
                  id="header-minimize-tools-btn"
                  onClick={toggleHeaderToolbar}
                  className="flex items-center space-x-1 text-slate-500 hover:text-slate-900 font-bold text-xs px-2.5 py-1.5 rounded-xl border border-slate-200/80 bg-white hover:bg-slate-50 transition-all cursor-pointer shadow-3xs"
                  title="Hide menu"
                >
                  <span>{t('hide', 'Hide')}</span>
                  <ChevronLeft size={14} className="stroke-[2.5]" />
                </button>
              </div>
            )}

            {/* Global Quick Search Button (Ctrl+K) */}
            {currentUser && (
              <button
                id="header-global-search-btn"
                type="button"
                onClick={() => setIsGlobalSearchOpen(true)}
                className="flex items-center space-x-2 bg-slate-50 hover:bg-white text-slate-600 hover:text-slate-900 font-bold px-3 py-1.5 rounded-xl border border-slate-200 hover:border-indigo-300 transition-all shadow-3xs cursor-pointer shrink-0"
                title="Quick Search any PO, Style, Color, or Customer (Ctrl+K)"
              >
                <Search size={13} className="text-indigo-600 stroke-[2.5]" />
                <span className="text-[11px] font-extrabold hidden xl:inline">Quick Search</span>
                <kbd className="text-[9px] font-black px-1.5 py-0.5 rounded-md bg-white border border-slate-200 text-slate-400 font-mono">
                  Ctrl+K
                </kbd>
              </button>
            )}

            {/* Admin-Only Daily AI Conclusion Button in Top Sticky Header */}
            {currentUserProfile?.role === 'admin' && allowedTabs.includes('conclusion') && (() => {
              const todayConclusion = dailyConclusions[liveFactorySnapshot.date];
              const dotColor = todayConclusion
                ? todayConclusion.overallStatus === 'Healthy'
                  ? 'bg-emerald-500'
                  : todayConclusion.overallStatus === 'Critical'
                    ? 'bg-rose-500'
                    : 'bg-amber-500'
                : 'bg-indigo-400';
              const isActive = activeTab === 'conclusion';
              return (
                <button
                  id="header-conclusion-btn"
                  onClick={() => handleSelectMainTab('conclusion')}
                  className={`flex items-center space-x-1.5 font-extrabold px-3 py-1.5 rounded-xl border transition-all shadow-3xs cursor-pointer shrink-0 ${
                    isActive
                      ? 'bg-slate-900 text-white border-slate-900 ring-2 ring-indigo-500/20'
                      : 'bg-gradient-to-r from-indigo-50 via-violet-50 to-purple-50 hover:from-indigo-100 hover:to-purple-100 text-indigo-900 border-indigo-200/80'
                  }`}
                  title={todayConclusion ? `Daily AI Factory Conclusion (${todayConclusion.overallStatus})` : 'Daily AI Factory Conclusion (Admin Only)'}
                >
                  <Sparkles size={13} className={`stroke-[2.5] shrink-0 ${isActive ? 'text-indigo-300' : 'text-indigo-600'}`} />
                  <span>Conclusion</span>
                  <span className={`w-2 h-2 rounded-full shrink-0 ${dotColor} ${isConclusionGenerating ? 'animate-ping' : ''}`} />
                </button>
              );
            })()}

            <div className="relative">
              <button
                id="header-export-btn"
                onClick={() => setShowExportDropdown(!showExportDropdown)}
                className="flex items-center space-x-1.5 bg-white hover:bg-slate-50 text-slate-700 font-extrabold px-3 py-1.5 rounded-xl border border-slate-200 transition-all cursor-pointer shadow-3xs"
              >
                <FileSpreadsheet size={14} className="text-slate-500" />
                <span>{t('export_reports', 'Export Reports')}</span>
                <ChevronDown size={12} className={`text-slate-500 transition-transform duration-200 ${showExportDropdown ? 'rotate-180' : ''}`} />
              </button>

              {showExportDropdown && (
                <>
                  <div 
                    className="fixed inset-0 z-40" 
                    onClick={() => setShowExportDropdown(false)} 
                  />
                  <div className="absolute right-0 mt-2 w-80 bg-white rounded-2xl border border-slate-200 shadow-xl py-2.5 z-50 animate-fade-in text-slate-700">
                    <div className="px-4 py-1.5 border-b border-slate-100 mb-2">
                      <span className="text-[9px] font-black uppercase text-slate-400 tracking-wider">Available Reports</span>
                    </div>
                    
                    {/* Interactive Export Filters */}
                    <div className="px-4 py-2.5 border-b border-slate-100 bg-slate-50/50 space-y-2 mb-2">
                      <div className="flex justify-between items-center">
                        <span className="text-[9px] font-black uppercase text-slate-500 tracking-wider">Export Filters</span>
                        <button 
                          onClick={() => {
                            setExportLineFilter('All');
                            setExportMonthFilter('All');
                          }}
                          className="text-[8px] font-black uppercase text-indigo-600 hover:text-indigo-800 transition-colors"
                        >
                          Clear Filters
                        </button>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[8px] font-black uppercase text-slate-400 mb-0.5">Line</label>
                          <select
                            value={exportLineFilter}
                            onChange={(e) => setExportLineFilter(e.target.value)}
                            className="w-full bg-white border border-slate-200 text-slate-800 text-[10px] font-black uppercase px-2 py-1.5 rounded-lg outline-hidden cursor-pointer shadow-3xs"
                          >
                            <option value="All">All Lines</option>
                            {availableLines.map(ln => (
                              <option key={ln} value={ln}>{ln}</option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-[8px] font-black uppercase text-slate-400 mb-0.5">Month</label>
                          <YearMonthPicker
                            value={exportMonthFilter}
                            onChange={setExportMonthFilter}
                            availableMonths={availableMonths}
                            variant="dropdown"
                            className="w-full"
                            triggerClassName="w-full text-[10px] py-1.5 font-bold"
                          />
                        </div>
                      </div>
                      <div className="flex justify-between items-center text-[9px] font-bold text-slate-500 pt-1">
                        <span>Matching orders to export:</span>
                        <span className="bg-indigo-50 text-indigo-700 px-2 py-0.5 rounded-md font-extrabold text-[10px]">
                          {filteredExportOrders.length} orders
                        </span>
                      </div>
                    </div>
                             <button
                      onClick={() => {
                        setIsDailyTodayReportOpen(true);
                        setShowExportDropdown(false);
                      }}
                      className={`w-full text-left px-4 py-2.5 bg-rose-50/70 text-xs font-bold transition-all flex items-center justify-between border-b border-rose-100/50 ${
                        reportOrders.length === 0
                          ? 'opacity-40 cursor-not-allowed pointer-events-none grayscale bg-slate-100/60 border-l-3 border-slate-300'
                          : 'cursor-pointer hover:bg-rose-100/80 hover:pl-5 border-l-3 border-transparent hover:border-rose-600 active:scale-[0.99] group'
                      }`}
                      disabled={reportOrders.length === 0}
                    >
                      <div className="flex items-start space-x-2.5">
                        <span className="text-base">⚡</span>
                        <div>
                          <span className="block font-black text-rose-950 flex items-center">
                            Daily Today's Plan vs Actual (JPG/PDF)
                            <span className="ml-1.5 px-1 py-0.2 bg-rose-600 text-white text-[7px] rounded-full uppercase tracking-widest font-black leading-none">TODAY</span>
                          </span>
                          <span className="block text-[10px] font-semibold text-rose-800 mt-0.5">1-page report highlighting what happened today & on-plan status</span>
                        </div>
                      </div>
                      {reportOrders.length > 0 ? (
                        <ChevronRight className="w-3.5 h-3.5 text-rose-600 opacity-0 group-hover:opacity-100 transition-opacity shrink-0 ml-1" />
                      ) : (
                        <span className="text-[8px] font-black uppercase text-slate-400 bg-slate-200/80 px-1.5 py-0.5 rounded shrink-0">0 Orders</span>
                      )}
                    </button>

                    <button
                      onClick={() => {
                        setIsStylizedCalendarReportOpen(true);
                        setShowExportDropdown(false);
                      }}
                      className={`w-full text-left px-4 py-2.5 bg-emerald-50/60 text-xs font-bold transition-all flex items-center justify-between border-b border-emerald-100/50 ${
                        reportOrders.length === 0
                          ? 'opacity-40 cursor-not-allowed pointer-events-none grayscale bg-slate-100/60 border-l-3 border-slate-300'
                          : 'cursor-pointer hover:bg-emerald-100/80 hover:pl-5 border-l-3 border-transparent hover:border-emerald-600 active:scale-[0.99] group'
                      }`}
                      disabled={reportOrders.length === 0}
                    >
                      <div className="flex items-start space-x-2.5">
                        <span className="text-base">📅</span>
                        <div>
                          <span className="block font-black text-emerald-900 flex items-center">
                            PDF & JPG Calendar Report
                            <span className="ml-1.5 px-1 py-0.2 bg-emerald-600 text-white text-[7px] rounded-full uppercase tracking-widest font-black leading-none">HOT</span>
                          </span>
                          <span className="block text-[10px] font-semibold text-emerald-700 mt-0.5">Plan vs Actual visual calendar single-sheet document</span>
                        </div>
                      </div>
                      {reportOrders.length > 0 ? (
                        <ChevronRight className="w-3.5 h-3.5 text-emerald-600 opacity-0 group-hover:opacity-100 transition-opacity shrink-0 ml-1" />
                      ) : (
                        <span className="text-[8px] font-black uppercase text-slate-400 bg-slate-200/80 px-1.5 py-0.5 rounded shrink-0">0 Orders</span>
                      )}
                    </button>

                    <button
                      onClick={() => {
                        setIsPlannedVsActualQtyReportOpen(true);
                        setShowExportDropdown(false);
                      }}
                      className={`w-full text-left px-4 py-2.5 bg-sky-50/60 text-xs font-bold transition-all flex items-center justify-between border-b border-sky-100/50 ${
                        reportOrders.length === 0
                          ? 'opacity-40 cursor-not-allowed pointer-events-none grayscale bg-slate-100/60 border-l-3 border-slate-300'
                          : 'cursor-pointer hover:bg-sky-100/80 hover:pl-5 border-l-3 border-transparent hover:border-sky-600 active:scale-[0.99] group'
                      }`}
                      disabled={reportOrders.length === 0}
                    >
                      <div className="flex items-start space-x-2.5">
                        <span className="text-base">📊</span>
                        <div>
                          <span className="block font-black text-sky-900 flex items-center">
                            PDF & JPG Planned vs Actual Report
                          </span>
                          <span className="block text-[10px] font-semibold text-sky-700 mt-0.5">Target vs actual quantities grouped by model or order</span>
                        </div>
                      </div>
                      {reportOrders.length > 0 ? (
                        <ChevronRight className="w-3.5 h-3.5 text-sky-600 opacity-0 group-hover:opacity-100 transition-opacity shrink-0 ml-1" />
                      ) : (
                        <span className="text-[8px] font-black uppercase text-slate-400 bg-slate-200/80 px-1.5 py-0.5 rounded shrink-0">0 Orders</span>
                      )}
                    </button>

                    <button
                      onClick={() => {
                        setIsAnalysisReportOpen(true);
                        setShowExportDropdown(false);
                      }}
                      className={`w-full text-left px-4 py-2.5 bg-indigo-50/60 text-xs font-bold transition-all flex items-center justify-between border-b border-indigo-100/50 ${
                        reportOrders.length === 0
                          ? 'opacity-40 cursor-not-allowed pointer-events-none grayscale bg-slate-100/60 border-l-3 border-slate-300'
                          : 'cursor-pointer hover:bg-indigo-100/80 hover:pl-5 border-l-3 border-transparent hover:border-indigo-600 active:scale-[0.99] group'
                      }`}
                      disabled={reportOrders.length === 0}
                    >
                      <div className="flex items-start space-x-2.5">
                        <span className="text-base">📉</span>
                        <div>
                          <span className="block font-black text-indigo-900 flex items-center">
                            PDF & JPG Analysis Report
                          </span>
                          <span className="block text-[10px] font-semibold text-indigo-700 mt-0.5">On-time accuracy rates, missed styles & daily status log</span>
                        </div>
                      </div>
                      {reportOrders.length > 0 ? (
                        <ChevronRight className="w-3.5 h-3.5 text-indigo-600 opacity-0 group-hover:opacity-100 transition-opacity shrink-0 ml-1" />
                      ) : (
                        <span className="text-[8px] font-black uppercase text-slate-400 bg-slate-200/80 px-1.5 py-0.5 rounded shrink-0">0 Orders</span>
                      )}
                    </button>

                    <button
                      onClick={() => {
                        setIsLinePerformanceReportOpen(true);
                        setShowExportDropdown(false);
                      }}
                      className={`w-full text-left px-4 py-2.5 bg-emerald-50/70 text-xs font-bold transition-all flex items-center justify-between border-b border-emerald-100/50 ${
                        reportOrders.length === 0
                          ? 'opacity-40 cursor-not-allowed pointer-events-none grayscale bg-slate-100/60 border-l-3 border-slate-300'
                          : 'cursor-pointer hover:bg-emerald-100/80 hover:pl-5 border-l-3 border-transparent hover:border-emerald-600 active:scale-[0.99] group'
                      }`}
                      disabled={reportOrders.length === 0}
                    >
                      <div className="flex items-start space-x-2.5">
                        <span className="text-base">📈</span>
                        <div>
                          <span className="block font-black text-emerald-950 flex items-center">
                            PDF & JPG Line Performance Report
                            <span className="ml-1.5 px-1 py-0.2 bg-emerald-600 text-white text-[7px] rounded-full uppercase tracking-widest font-black leading-none font-bold">LINE 1 / 2 / 3</span>
                          </span>
                          <span className="block text-[10px] font-semibold text-emerald-800 mt-0.5">Comparative accuracy, strict vs acceptable rates & volume leader</span>
                        </div>
                      </div>
                      {reportOrders.length > 0 ? (
                        <ChevronRight className="w-3.5 h-3.5 text-emerald-600 opacity-0 group-hover:opacity-100 transition-opacity shrink-0 ml-1" />
                      ) : (
                        <span className="text-[8px] font-black uppercase text-slate-400 bg-slate-200/80 px-1.5 py-0.5 rounded shrink-0">0 Orders</span>
                      )}
                    </button>

                    <button
                      onClick={() => {
                        setIsAnnualReportOpen(true);
                        setShowExportDropdown(false);
                      }}
                      className={`w-full text-left px-4 py-2.5 bg-amber-50/70 text-xs font-bold transition-all flex items-center justify-between border-b border-amber-100/50 ${
                        reportOrders.length === 0
                          ? 'opacity-40 cursor-not-allowed pointer-events-none grayscale bg-slate-100/60 border-l-3 border-slate-300'
                          : 'cursor-pointer hover:bg-amber-100/80 hover:pl-5 border-l-3 border-transparent hover:border-amber-600 active:scale-[0.99] group'
                      }`}
                      disabled={reportOrders.length === 0}
                    >
                      <div className="flex items-start space-x-2.5">
                        <span className="text-base">🏆</span>
                        <div>
                          <span className="block font-black text-amber-950 flex items-center">
                            PDF & JPG Annual Production Report
                            <span className="ml-1.5 px-1 py-0.2 bg-amber-600 text-white text-[7px] rounded-full uppercase tracking-widest font-black leading-none font-bold">ANNUAL</span>
                          </span>
                          <span className="block text-[10px] font-semibold text-amber-800 mt-0.5">Yearly volume audit, monthly trends & line performance</span>
                        </div>
                      </div>
                      {reportOrders.length > 0 ? (
                        <ChevronRight className="w-3.5 h-3.5 text-amber-600 opacity-0 group-hover:opacity-100 transition-opacity shrink-0 ml-1" />
                      ) : (
                        <span className="text-[8px] font-black uppercase text-slate-400 bg-slate-200/80 px-1.5 py-0.5 rounded shrink-0">0 Orders</span>
                      )}
                    </button>

                    <button
                      onClick={() => {
                        exportOrdersToExcel(filteredExportOrders, processes, offDays, ovtDays);
                        setShowExportDropdown(false);
                      }}
                      className={`w-full text-left px-4 py-2.5 text-xs font-bold transition-all flex items-center justify-between ${
                        filteredExportOrders.length === 0
                          ? 'opacity-40 cursor-not-allowed pointer-events-none grayscale bg-slate-100/60 border-l-3 border-slate-300'
                          : 'cursor-pointer hover:bg-slate-100 hover:pl-5 border-l-3 border-transparent hover:border-slate-500 active:scale-[0.99] group'
                      }`}
                      disabled={filteredExportOrders.length === 0}
                    >
                      <div className="flex items-start space-x-2.5">
                        <span className="text-base">📋</span>
                        <div>
                          <span className="block text-slate-800">Export Production Schedule</span>
                          <span className="block text-[10px] font-medium text-slate-400 mt-0.5">Excel file list format with status and due dates</span>
                        </div>
                      </div>
                      {filteredExportOrders.length > 0 ? (
                        <ChevronRight className="w-3.5 h-3.5 text-slate-500 opacity-0 group-hover:opacity-100 transition-opacity shrink-0 ml-1" />
                      ) : (
                        <span className="text-[8px] font-black uppercase text-slate-400 bg-slate-200/80 px-1.5 py-0.5 rounded shrink-0">0 Orders</span>
                      )}
                    </button>

                    <button
                      onClick={() => {
                        exportCalendarToExcel(filteredExportOrders); // Dynamic multi-month with master list
                        setShowExportDropdown(false);
                      }}
                      className={`w-full text-left px-4 py-2.5 text-xs font-bold transition-all flex items-center justify-between border-t border-slate-100 ${
                        filteredExportOrders.length === 0
                          ? 'opacity-40 cursor-not-allowed pointer-events-none grayscale bg-slate-100/60 border-l-3 border-slate-300'
                          : 'cursor-pointer hover:bg-slate-100 hover:pl-5 border-l-3 border-transparent hover:border-slate-500 active:scale-[0.99] group'
                      }`}
                      disabled={filteredExportOrders.length === 0}
                    >
                      <div className="flex items-start space-x-2.5">
                        <span className="text-base">📅</span>
                        <div>
                          <span className="block text-slate-800">Export Complete Calendar</span>
                          <span className="block text-[10px] font-medium text-slate-400 mt-0.5">Master Plan vs Actual list + separate monthly calendar tabs</span>
                        </div>
                      </div>
                      {filteredExportOrders.length > 0 ? (
                        <ChevronRight className="w-3.5 h-3.5 text-slate-500 opacity-0 group-hover:opacity-100 transition-opacity shrink-0 ml-1" />
                      ) : (
                        <span className="text-[8px] font-black uppercase text-slate-400 bg-slate-200/80 px-1.5 py-0.5 rounded shrink-0">0 Orders</span>
                      )}
                    </button>

                    <button
                      onClick={() => {
                        exportPlanVsActualComprehensiveReport(filteredExportOrders);
                        setShowExportDropdown(false);
                      }}
                      className={`w-full text-left px-4 py-2.5 text-xs font-bold transition-all flex items-center justify-between border-t border-slate-100 ${
                        filteredExportOrders.length === 0
                          ? 'opacity-40 cursor-not-allowed pointer-events-none grayscale bg-slate-100/60 border-l-3 border-slate-300'
                          : 'cursor-pointer hover:bg-slate-100 hover:pl-5 border-l-3 border-transparent hover:border-indigo-600 active:scale-[0.99] group'
                      }`}
                      disabled={filteredExportOrders.length === 0}
                    >
                      <div className="flex items-start space-x-2.5">
                        <span className="text-base">✂️</span>
                        <div>
                          <span className="block text-slate-800">Export Plan vs Actual (All Stages)</span>
                          <span className="block text-[10px] font-medium text-indigo-700 mt-0.5 font-black">Cutting, Sewing, and Finish Goods side-by-side tabs</span>
                        </div>
                      </div>
                      {filteredExportOrders.length > 0 ? (
                        <ChevronRight className="w-3.5 h-3.5 text-indigo-600 opacity-0 group-hover:opacity-100 transition-opacity shrink-0 ml-1" />
                      ) : (
                        <span className="text-[8px] font-black uppercase text-slate-400 bg-slate-200/80 px-1.5 py-0.5 rounded shrink-0">0 Orders</span>
                      )}
                    </button>

                    <button
                      onClick={() => {
                        exportPlanVsActualFGReport(filteredExportOrders);
                        setShowExportDropdown(false);
                      }}
                      className={`w-full text-left px-4 py-2.5 text-xs font-bold transition-all flex items-center justify-between border-t border-slate-100 ${
                        filteredExportOrders.length === 0
                          ? 'opacity-40 cursor-not-allowed pointer-events-none grayscale bg-slate-100/60 border-l-3 border-slate-300'
                          : 'cursor-pointer hover:bg-slate-100 hover:pl-5 border-l-3 border-transparent hover:border-indigo-600 active:scale-[0.99] group'
                      }`}
                      disabled={filteredExportOrders.length === 0}
                    >
                      <div className="flex items-start space-x-2.5">
                        <span className="text-base">📈</span>
                        <div>
                          <span className="block text-slate-800">Export Plan vs Actual FG Gudang</span>
                          <span className="block text-[10px] font-medium text-indigo-600 mt-0.5 font-extrabold">Matches image comparison sheet for Finished Goods only</span>
                        </div>
                      </div>
                      {filteredExportOrders.length > 0 ? (
                        <ChevronRight className="w-3.5 h-3.5 text-indigo-600 opacity-0 group-hover:opacity-100 transition-opacity shrink-0 ml-1" />
                      ) : (
                        <span className="text-[8px] font-black uppercase text-slate-400 bg-slate-200/80 px-1.5 py-0.5 rounded shrink-0">0 Orders</span>
                      )}
                    </button>

                    <button
                      onClick={() => {
                        {
                          const [calY, calM] = (exportMonthFilter !== 'All' ? exportMonthFilter : selectedMonthFilter).split('-').map(Number);
                          if (calY && calM) exportCalendarToExcel(filteredExportOrders, calY, calM - 1);
                          else exportCalendarToExcel(filteredExportOrders);
                        }
                        setShowExportDropdown(false);
                      }}
                      className={`w-full text-left px-4 py-2.5 text-xs font-bold transition-all flex items-center justify-between border-t border-slate-100 ${
                        filteredExportOrders.length === 0
                          ? 'opacity-40 cursor-not-allowed pointer-events-none grayscale bg-slate-100/60 border-l-3 border-slate-300'
                          : 'cursor-pointer hover:bg-slate-100 hover:pl-5 border-l-3 border-transparent hover:border-slate-500 active:scale-[0.99] group'
                      }`}
                      disabled={filteredExportOrders.length === 0}
                    >
                      <div className="flex items-start space-x-2.5">
                        <span className="text-base">📊</span>
                        <div>
                          <span className="block text-slate-800">Export Selected Month Calendar</span>
                          <span className="block text-[10px] font-medium text-slate-400 mt-0.5">Generate visual grid for the selected month</span>
                        </div>
                      </div>
                      {filteredExportOrders.length > 0 ? (
                        <ChevronRight className="w-3.5 h-3.5 text-slate-500 opacity-0 group-hover:opacity-100 transition-opacity shrink-0 ml-1" />
                      ) : (
                        <span className="text-[8px] font-black uppercase text-slate-400 bg-slate-200/80 px-1.5 py-0.5 rounded shrink-0">0 Orders</span>
                      )}
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Mobile Batch Save Button */}
          {currentUser && !isReadOnly && (
            <button
              onClick={handleManualSaveBoard}
              disabled={isSyncing}
              className={`md:hidden flex items-center space-x-1 px-2.5 py-1.5 rounded-xl text-[9px] font-black shrink-0 transition-all active:scale-95 cursor-pointer ${
                unsavedChangesCount > 0
                  ? 'bg-amber-500 text-slate-950 border border-amber-400 shadow-sm animate-pulse'
                  : 'bg-slate-100 text-slate-600 border border-slate-200'
              }`}
              title="Save Changes to Cloud"
            >
              {isSyncing ? (
                <RefreshCw size={11} className="animate-spin text-slate-700 stroke-[2.5]" />
              ) : unsavedChangesCount > 0 ? (
                <>
                  <Save size={11} className="stroke-[2.5]" />
                  <span>Save ({unsavedChangesCount})</span>
                </>
              ) : (
                <>
                  <Check size={11} className="text-emerald-600 stroke-[2.5]" />
                  <span>Saved</span>
                </>
              )}
            </button>
          )}

          {/* Mobile Quick Search Button */}
          {currentUser && (
            <button
              id="mobile-header-global-search-btn"
              type="button"
              onClick={() => setIsGlobalSearchOpen(true)}
              className="md:hidden p-2 text-indigo-600 bg-indigo-50/70 hover:bg-indigo-100 rounded-xl transition-all cursor-pointer border border-indigo-200/80 shrink-0"
              title="Quick Search PO, Style, or Color"
            >
              <Search size={15} className="stroke-[2.5]" />
            </button>
          )}

          {/* Mobile Admin Conclusion Shortcut Button */}
          {currentUserProfile?.role === 'admin' && allowedTabs.includes('conclusion') && (() => {
            const todayConclusion = dailyConclusions[liveFactorySnapshot.date];
            const dotColor = todayConclusion
              ? todayConclusion.overallStatus === 'Healthy'
                ? 'bg-emerald-500'
                : todayConclusion.overallStatus === 'Critical'
                  ? 'bg-rose-500'
                  : 'bg-amber-500'
              : 'bg-indigo-400';
            const isActive = activeTab === 'conclusion';
            return (
              <button
                id="mobile-header-conclusion-btn"
                onClick={() => handleSelectMainTab('conclusion')}
                className={`md:hidden flex items-center space-x-1 px-2.5 py-1.5 rounded-xl text-[9px] font-black shrink-0 transition-all active:scale-95 cursor-pointer border ${
                  isActive
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-indigo-50 text-indigo-800 border-indigo-200'
                }`}
                title="Daily AI Factory Conclusion"
              >
                <Sparkles size={11} className={`stroke-[2.5] ${isActive ? 'text-indigo-300' : 'text-indigo-600'}`} />
                <span className="hidden xs:inline">Conclusion</span>
                <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dotColor} ${isConclusionGenerating ? 'animate-ping' : ''}`} />
              </button>
            );
          })()}

          {/* Hamburger Menu Toggle Button (Mobile Only) */}
          <button
            onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
            className="md:hidden p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-xl transition-all cursor-pointer border border-slate-200 shrink-0"
            title="Toggle Menu"
          >
            {isMobileMenuOpen ? <X size={18} className="stroke-[2.5]" /> : <Menu size={18} className="stroke-[2.5]" />}
          </button>

        </div>

        {/* Mobile Menu Drawer Overlay */}
        {isMobileMenuOpen && (
          <div className="md:hidden fixed inset-0 z-45 bg-slate-900/60 backdrop-blur-xs transition-opacity" onClick={() => setIsMobileMenuOpen(false)} />
        )}

        {/* Mobile Menu Drawer Panel */}
        <div className={`md:hidden fixed top-0 right-0 h-full w-[290px] bg-white z-50 border-l border-slate-200 shadow-2xl flex flex-col p-5 space-y-4 overflow-y-auto transition-transform duration-300 ease-in-out transform ${
          isMobileMenuOpen ? 'translate-x-0' : 'translate-x-full'
        }`}>
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <span className="font-black text-slate-900 text-[11px] uppercase tracking-wider">Quick Actions Menu</span>
            <button
              onClick={() => setIsMobileMenuOpen(false)}
              className="p-1.5 hover:bg-slate-100 text-slate-400 hover:text-slate-700 rounded-lg transition-all cursor-pointer"
            >
              <X size={16} className="stroke-[2.5]" />
            </button>
          </div>

          {/* User Profile info in Menu */}
          {currentUser && (
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
              <div className="flex items-center space-x-2.5">
                <div className={`h-8 w-8 rounded-full flex items-center justify-center text-[11px] font-black uppercase shrink-0 border shadow-3xs ${
                  currentUserProfile?.role === 'admin' 
                    ? 'bg-rose-50 text-rose-700 border-rose-200' 
                    : currentUserProfile?.role === 'editor' 
                      ? 'bg-indigo-50 text-indigo-700 border-indigo-200' 
                      : 'bg-slate-200 text-slate-600 border-slate-300'
                }`}>
                  {(currentUserProfile?.displayName || currentUser.displayName || currentUser.email || 'US').slice(0, 2).toUpperCase()}
                </div>
                <div className="flex flex-col truncate">
                  <span className="text-[10px] text-slate-800 font-extrabold truncate">
                    {currentUserProfile?.displayName || currentUser.displayName || currentUser.email}
                  </span>
                  <span className={`text-[8px] font-black uppercase tracking-wider leading-none mt-0.5 ${
                    currentUserProfile?.role === 'admin'
                      ? 'text-rose-600'
                      : currentUserProfile?.role === 'editor'
                        ? 'text-indigo-600'
                        : 'text-slate-500'
                  }`}>
                    {currentUserProfile?.role || 'viewer'}
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-end space-x-2 mt-3.5 pt-2.5 border-t border-slate-200/60">
                {currentUserProfile?.role === 'admin' && (
                  <button
                    onClick={() => {
                      setIsUserManagementOpen(true);
                      setIsMobileMenuOpen(false);
                    }}
                    className="flex items-center space-x-1 px-2.5 py-1.5 bg-white border border-slate-200 hover:bg-slate-50 text-slate-600 rounded-lg text-[9px] font-extrabold transition-all cursor-pointer"
                  >
                    <Settings size={11} className="stroke-[2.5]" />
                    <span>System Users</span>
                  </button>
                )}

                <button
                  onClick={() => {
                    handleLogout();
                    setIsMobileMenuOpen(false);
                  }}
                  className="flex items-center space-x-1 px-2.5 py-1.5 bg-rose-50 border border-rose-100 hover:bg-rose-100 text-rose-600 rounded-lg text-[9px] font-extrabold transition-all cursor-pointer"
                >
                  <LogOut size={11} className="stroke-[2.5]" />
                  <span>Logout</span>
                </button>
              </div>
            </div>
          )}

          {isReadOnly && (
            <div className="flex items-center space-x-2 bg-amber-50 rounded-xl px-3 py-2 border border-amber-200 select-none">
              <span className="relative flex h-1.5 w-1.5 shrink-0">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-amber-500"></span>
              </span>
              <span className="text-[9px] text-amber-800 font-extrabold uppercase tracking-wide flex items-center leading-tight">
                <Lock size={10} className="mr-1 stroke-[2.5]" />
                Read-Only Safe Mode
              </span>
            </div>
          )}

          {/* Quick action buttons as list items */}
          <div className="space-y-2.5 pt-2">
            <span className="block text-[8px] font-black uppercase text-slate-400 tracking-wider">Cloud Synchronization</span>

            {currentUser && !isReadOnly && (
              <button
                onClick={() => {
                  handleManualSaveBoard();
                  setIsMobileMenuOpen(false);
                }}
                disabled={isSyncing}
                className={`w-full flex items-center justify-between p-3 rounded-xl font-black text-xs transition-all shadow-3xs cursor-pointer ${
                  unsavedChangesCount > 0
                    ? 'bg-amber-500 hover:bg-amber-400 text-slate-950 border border-amber-400 shadow-sm animate-pulse'
                    : 'bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200'
                }`}
              >
                <div className="flex items-center space-x-2">
                  {unsavedChangesCount > 0 ? (
                    <Save size={14} className="stroke-[2.5]" />
                  ) : (
                    <Check size={14} className="text-emerald-600 stroke-[2.5]" />
                  )}
                  <span>{unsavedChangesCount > 0 ? 'Save Batch Changes' : 'All Changes Saved'}</span>
                </div>
                {unsavedChangesCount > 0 ? (
                  <span className="bg-slate-950 text-amber-300 px-2 py-0.5 rounded font-mono text-[9px] font-bold">
                    {unsavedChangesCount} pending
                  </span>
                ) : lastSavedTimeStr ? (
                  <span className="text-[9px] text-slate-400 font-mono">
                    {lastSavedTimeStr}
                  </span>
                ) : null}
              </button>
            )}

            <span className="block text-[8px] font-black uppercase text-slate-400 tracking-wider pt-1">Quick Tools</span>

            {currentUserProfile?.role === 'admin' && allowedTabs.includes('conclusion') && (() => {
              const todayConclusion = dailyConclusions[liveFactorySnapshot.date];
              const dotColor = todayConclusion
                ? todayConclusion.overallStatus === 'Healthy'
                  ? 'bg-emerald-500'
                  : todayConclusion.overallStatus === 'Critical'
                    ? 'bg-rose-500'
                    : 'bg-amber-500'
                : 'bg-indigo-400';
              return (
                <button
                  onClick={() => {
                    handleSelectMainTab('conclusion');
                    setIsMobileMenuOpen(false);
                  }}
                  className="w-full flex items-center justify-between bg-gradient-to-r from-indigo-50 to-purple-50 hover:from-indigo-100 hover:to-purple-100 text-indigo-900 font-extrabold p-3 rounded-xl border border-indigo-200 transition-all shadow-3xs cursor-pointer text-left"
                >
                  <div className="flex items-center space-x-2.5 min-w-0">
                    <Sparkles size={13} className="stroke-[2.5] text-indigo-600 shrink-0" />
                    <div className="min-w-0">
                      <span className="block text-[10px] leading-tight">Daily AI Conclusion</span>
                      <span className="block text-[8px] text-indigo-500 font-medium leading-none mt-0.5">
                        {todayConclusion ? `Today: ${todayConclusion.overallStatus}` : 'Run daily factory condition check'}
                      </span>
                    </div>
                  </div>
                  <span className={`w-2 h-2 rounded-full shrink-0 ${dotColor} ${isConclusionGenerating ? 'animate-ping' : ''}`} />
                </button>
              );
            })()}

            {!isReadOnly && (
              <button
                onClick={() => {
                  setIsCheckpointOpen(true);
                  setIsMobileMenuOpen(false);
                }}
                className="w-full flex items-center space-x-2.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-extrabold p-3 rounded-xl border border-indigo-100 transition-all shadow-3xs cursor-pointer text-left"
              >
                <Database size={13} className="stroke-[2.5] shrink-0" />
                <div className="min-w-0">
                  <div className="flex items-center space-x-1.5">
                    <span className="block text-[10px] leading-tight">Restore Points</span>
                    {backupsLoaded && checkpoints.length > 0 ? (
                      <span className="bg-indigo-600 text-white text-[8px] font-black h-3.5 px-1 rounded-full flex items-center justify-center leading-none shrink-0">
                        {checkpoints.length}
                      </span>
                    ) : null}
                  </div>
                  <span className="block text-[8px] text-indigo-500 font-medium leading-none mt-0.5">Database history snapshots</span>
                </div>
              </button>
            )}

            <button
              onClick={() => {
                setIsDeletedOrdersModalOpen(true);
                setIsMobileMenuOpen(false);
              }}
              className="w-full flex items-center space-x-2.5 bg-rose-50 hover:bg-rose-100 text-rose-700 font-extrabold p-3 rounded-xl border border-rose-200/80 transition-all shadow-3xs cursor-pointer text-left"
            >
              <Trash2 size={13} className="stroke-[2.5] shrink-0" />
              <div className="min-w-0">
                <div className="flex items-center space-x-1.5">
                  <span className="block text-[10px] leading-tight">Deleted Orders</span>
                  {deletedOrders.length > 0 ? (
                    <span className="bg-rose-600 text-white text-[8px] font-black h-3.5 px-1 rounded-full flex items-center justify-center leading-none shrink-0">
                      {deletedOrders.length}
                    </span>
                  ) : null}
                </div>
                <span className="block text-[8px] text-rose-500 font-medium leading-none mt-0.5">Audit log &amp; restore removed POs</span>
              </div>
            </button>

            {!isReadOnly && (
              <button
                onClick={() => {
                  setIsTelegramModalOpen(true);
                  setIsMobileMenuOpen(false);
                }}
                className="w-full flex items-center justify-between bg-sky-50 hover:bg-sky-100 text-sky-900 font-extrabold p-3 rounded-xl border border-sky-200 transition-all shadow-3xs cursor-pointer text-left"
              >
                <div className="flex items-center space-x-2.5 min-w-0">
                  <Send size={13} className="stroke-[2.5] text-sky-600 shrink-0" />
                  <div className="min-w-0">
                    <span className="block text-[10px] leading-tight">Telegram Bot</span>
                    <span className="block text-[8px] text-sky-600 font-medium leading-none mt-0.5">
                      {telegramBridge.isActiveBridgeTab && telegramBridge.status?.configured
                        ? '2-Way Bridge Active'
                        : 'Configure & monitor 2-way bot'}
                    </span>
                  </div>
                </div>
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    telegramBridge.isActiveBridgeTab && telegramBridge.status?.configured
                      ? 'bg-emerald-500 animate-pulse'
                      : 'bg-amber-400'
                  }`}
                />
              </button>
            )}

            {!isReadOnly && (
              <button
                onClick={() => {
                  setIsWhatsAppModalOpen(true);
                  setIsMobileMenuOpen(false);
                }}
                className="w-full flex items-center justify-between bg-emerald-50 hover:bg-emerald-100 text-emerald-900 font-extrabold p-3 rounded-xl border border-emerald-200 transition-all shadow-3xs cursor-pointer text-left"
              >
                <div className="flex items-center space-x-2.5 min-w-0">
                  <MessageCircle size={13} className="stroke-[2.5] text-emerald-600 shrink-0" />
                  <div className="min-w-0">
                    <span className="block text-[10px] leading-tight">WhatsApp Alerts</span>
                    <span className="block text-[8px] text-emerald-700 font-medium leading-none mt-0.5">
                      {whatsAppAlerts.isActiveBridgeTab && whatsAppAlerts.status?.configured
                        ? 'Read-Only Search & Alerts Active'
                        : whatsAppAlerts.status?.configured && whatsAppAlerts.status?.targetConfigured
                          ? 'Fonnte Ready'
                          : 'Configure WhatsApp info & alerts'}
                    </span>
                  </div>
                </div>
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    whatsAppAlerts.isActiveBridgeTab && whatsAppAlerts.status?.configured
                      ? 'bg-emerald-500 animate-pulse'
                      : whatsAppAlerts.status?.configured && whatsAppAlerts.status?.targetConfigured
                        ? 'bg-emerald-500'
                        : 'bg-amber-400'
                  }`}
                />
              </button>
            )}
          </div>

          {/* Export Reports section integrated cleanly directly into mobile menu */}
          <div className="pt-3 border-t border-slate-100 space-y-2.5">
            <span className="block text-[8px] font-black uppercase text-slate-400 tracking-wider">Reports & Exports</span>
            
            <div className="bg-slate-50 rounded-xl p-3 border border-slate-200 space-y-2.5">
              <div className="space-y-2">
                <div>
                  <label className="block text-[8px] font-black uppercase text-slate-400 mb-0.5">Filter Line</label>
                  <select
                    value={exportLineFilter}
                    onChange={(e) => setExportLineFilter(e.target.value)}
                    className="w-full bg-white border border-slate-200 text-slate-800 text-[9px] font-black uppercase px-2 py-1.5 rounded-lg outline-hidden cursor-pointer"
                  >
                    <option value="All">All Lines</option>
                    {availableLines.map(ln => (
                      <option key={ln} value={ln}>{ln}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[8px] font-black uppercase text-slate-400 mb-0.5">Filter Month</label>
                  <YearMonthPicker
                    value={exportMonthFilter}
                    onChange={setExportMonthFilter}
                    availableMonths={availableMonths}
                    variant="dropdown"
                    className="w-full"
                    triggerClassName="w-full text-[9px] py-1.5 font-bold"
                  />
                </div>
              </div>

              <div className="text-[8px] text-slate-500 font-black flex justify-between">
                <span>Matching Orders:</span>
                <span className="text-indigo-600">{filteredExportOrders.length}</span>
              </div>

              <div className="space-y-1.5 pt-1.5 border-t border-slate-200/60">
                <button
                  onClick={() => {
                    setIsDailyTodayReportOpen(true);
                    setIsMobileMenuOpen(false);
                  }}
                  className="w-full text-left p-2 bg-rose-50/50 hover:bg-rose-100/60 text-[9px] font-bold text-rose-900 rounded-lg transition-colors border border-rose-100/40 cursor-pointer"
                  disabled={reportOrders.length === 0}
                >
                  ⚡ Today's Plan vs Actual (JPG/PDF)
                </button>
                
                <button
                  onClick={() => {
                    setIsStylizedCalendarReportOpen(true);
                    setIsMobileMenuOpen(false);
                  }}
                  className="w-full text-left p-2 bg-emerald-50/50 hover:bg-emerald-100/60 text-[9px] font-bold text-emerald-900 rounded-lg transition-colors border border-emerald-100/40 cursor-pointer"
                  disabled={reportOrders.length === 0}
                >
                  📅 PDF/JPG Calendar Report
                </button>

                <button
                  onClick={() => {
                    setIsPlannedVsActualQtyReportOpen(true);
                    setIsMobileMenuOpen(false);
                  }}
                  className="w-full text-left p-2 bg-sky-50/50 hover:bg-sky-100/60 text-[9px] font-bold text-sky-900 rounded-lg transition-colors border border-sky-100/40 cursor-pointer"
                  disabled={reportOrders.length === 0}
                >
                  📊 Planned vs Actual Report
                </button>

                <button
                  onClick={() => {
                    setIsAnalysisReportOpen(true);
                    setIsMobileMenuOpen(false);
                  }}
                  className="w-full text-left p-2 bg-indigo-50/50 hover:bg-indigo-100/60 text-[9px] font-bold text-indigo-900 rounded-lg transition-colors border border-indigo-100/40 cursor-pointer"
                  disabled={reportOrders.length === 0}
                >
                  📉 Analysis Report
                </button>

                <button
                  onClick={() => {
                    setIsLinePerformanceReportOpen(true);
                    setIsMobileMenuOpen(false);
                  }}
                  className="w-full text-left p-2 bg-emerald-50/50 hover:bg-emerald-100/60 text-[9px] font-bold text-emerald-900 rounded-lg transition-colors border border-emerald-100/40 cursor-pointer"
                  disabled={reportOrders.length === 0}
                >
                  📈 Line Performance Report (Line 1, 2 & 3)
                </button>

                <button
                  onClick={() => {
                    setIsAnnualReportOpen(true);
                    setIsMobileMenuOpen(false);
                  }}
                  className="w-full text-left p-2 bg-amber-50/50 hover:bg-amber-100/60 text-[9px] font-bold text-amber-900 rounded-lg transition-colors border border-amber-100/40 cursor-pointer"
                  disabled={reportOrders.length === 0}
                >
                  🏆 Annual Production Report
                </button>

                <button
                  onClick={() => {
                    exportOrdersToExcel(filteredExportOrders, processes, offDays, ovtDays);
                    setIsMobileMenuOpen(false);
                  }}
                  className="w-full text-left p-2 hover:bg-white text-[9px] font-bold text-slate-700 bg-white/50 border border-slate-200/60 rounded-lg transition-colors cursor-pointer"
                  disabled={filteredExportOrders.length === 0}
                >
                  📋 Excel Production Schedule
                </button>

                <button
                  onClick={() => {
                    exportCalendarToExcel(filteredExportOrders);
                    setIsMobileMenuOpen(false);
                  }}
                  className="w-full text-left p-2 hover:bg-white text-[9px] font-bold text-slate-700 bg-white/50 border border-slate-200/60 rounded-lg transition-colors cursor-pointer"
                  disabled={filteredExportOrders.length === 0}
                >
                  📅 Excel Full Calendar Tabs
                </button>
              </div>
            </div>
          </div>
        </div>

      </header>

      {/* Schema Version Guard Banner */}
      {isSchemaTooNew && (
        <div className="bg-rose-600 text-white px-4 sm:px-8 py-2.5 text-xs select-none border-b border-rose-700">
          <div className="max-w-[1650px] mx-auto flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center space-x-2">
              <Lock size={14} className="shrink-0" />
              <span className="font-extrabold">
                A newer database schema version (v{cloudSchemaVersion}) is active. Editing is disabled to protect data — Please refresh the app.
              </span>
            </div>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center space-x-1.5 px-3 py-1 bg-white text-rose-700 hover:bg-rose-50 rounded-lg text-[11px] font-black cursor-pointer shadow-xs"
            >
              <RefreshCw size={12} />
              <span>Please refresh the app</span>
            </button>
          </div>
        </div>
      )}

      {/* Quota Notice Banner - Admin Only */}
      {!isReadOnly && isQuotaExceeded && !isQuotaBannerDismissed && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 sm:px-8 py-2.5 text-xs select-none animate-in fade-in duration-200">
          <div className="max-w-[1650px] mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex items-center space-x-2.5">
              <span className="p-1 bg-amber-200/70 rounded-lg text-amber-800 shrink-0">
                <HardDrive size={15} className="stroke-[2.5]" />
              </span>
              <div className="text-[11px] leading-snug">
                <span className="font-extrabold text-amber-950">Local Storage Mode:</span>
                <span className="ml-1 text-amber-900/90 font-medium">
                  Cloud daily free write quota is reached for today. Orders and changes are saved safely to your local browser storage and will sync to Firebase once the daily quota resets.
                </span>
              </div>
            </div>
            <div className="flex items-center space-x-2 self-end sm:self-auto shrink-0">
              {!isReadOnly && (
                <button
                  onClick={handleSyncLocalToCloud}
                  disabled={isTestingConnection}
                  className="inline-flex items-center space-x-1.5 px-3 py-1 bg-amber-900 hover:bg-amber-950 text-white rounded-lg text-[10px] font-bold transition-all shadow-3xs cursor-pointer active:scale-95 disabled:opacity-50"
                >
                  {isTestingConnection ? (
                    <>
                      <RefreshCw size={11} className="animate-spin" />
                      <span>Syncing to Cloud...</span>
                    </>
                  ) : (
                    <>
                      <Cloud size={11} />
                      <span>Sync Local to Cloud</span>
                    </>
                  )}
                </button>
              )}
              <button
                onClick={() => setIsSyncModalOpen(true)}
                className="inline-flex items-center space-x-1 px-2.5 py-1 bg-white hover:bg-amber-100 text-amber-900 border border-amber-300 rounded-lg text-[10px] font-bold transition-all shadow-3xs cursor-pointer active:scale-95"
              >
                <span>Storage Details</span>
              </button>
              <button
                onClick={() => setIsWriteLogModalOpen(true)}
                className="inline-flex items-center space-x-1 px-2.5 py-1 bg-slate-900 hover:bg-slate-950 text-white rounded-lg text-[10px] font-bold transition-all shadow-3xs cursor-pointer active:scale-95"
                title="View & Download write audit logs"
              >
                <Activity size={11} className="text-indigo-400" />
                <span>Write Logs</span>
              </button>
              <button
                onClick={() => setIsQuotaBannerDismissed(true)}
                className="p-1 text-amber-800 hover:text-amber-950 hover:bg-amber-100 rounded-lg transition-colors cursor-pointer"
                title="Dismiss banner"
              >
                <X size={14} className="stroke-[2.5]" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Workspace Frame */}
      <main className="max-w-[1650px] mx-auto px-5 lg:px-8 py-6 flex-1 flex flex-col lg:flex-row gap-6 w-full items-start">
        <div ref={leftColRef} className="flex-1 min-w-0 flex flex-col space-y-6 w-full">

          {/* Core Navigation Views Mode Tabs: Clean Single-Row White Toolbar */}
          <nav
            id="view-mode-tabs"
            aria-label="Primary Navigation"
            className="bg-white px-2.5 py-1.5 rounded-2xl border border-slate-200 shadow-3xs flex flex-wrap items-center justify-between gap-2 w-full"
          >
            {/* Primary Group: Live Operations */}
            {allowedTabs.some(t => ['dashboard', 'board', 'fg_eta', 'calendar'].includes(t)) && (
              <div className="flex flex-wrap items-center gap-1">
                {allowedTabs.includes('dashboard') && (
                  <button
                    id="tab-dashboard-btn"
                    onClick={() => handleSelectMainTab('dashboard')}
                    className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer select-none whitespace-nowrap shrink-0 ${
                      activeTab === 'dashboard'
                        ? 'bg-slate-900 text-white shadow-3xs'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                    }`}
                    title="Dashboard"
                  >
                    <BarChart3 size={13} className="stroke-[2.3] shrink-0" />
                    <span>Dashboard</span>
                  </button>
                )}

                {allowedTabs.includes('board') && (
                  <button
                    id="tab-board-btn"
                    onClick={() => handleSelectMainTab('board')}
                    className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer select-none whitespace-nowrap shrink-0 ${
                      activeTab === 'board'
                        ? 'bg-slate-900 text-white shadow-3xs'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                    }`}
                    title="Kanban"
                  >
                    <LayoutGrid size={13} className="stroke-[2.3] shrink-0" />
                    <span>Kanban</span>
                  </button>
                )}

                {allowedTabs.includes('fg_eta') && (
                  <button
                    id="tab-fg-eta-btn"
                    onClick={() => handleSelectMainTab('fg_eta')}
                    className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer select-none whitespace-nowrap shrink-0 ${
                      activeTab === 'fg_eta'
                        ? 'bg-slate-900 text-white shadow-3xs'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                    }`}
                    title="FG ETA"
                  >
                    <TrainFront
                      size={13}
                      className={`stroke-[2.3] shrink-0 ${
                        activeTab === 'fg_eta' ? 'text-amber-300' : 'text-amber-500'
                      }`}
                    />
                    <span>FG ETA</span>
                  </button>
                )}

                {allowedTabs.includes('calendar') && (
                  <button
                    id="tab-calendar-btn"
                    onClick={() => handleSelectMainTab('calendar')}
                    className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer select-none whitespace-nowrap shrink-0 ${
                      activeTab === 'calendar'
                        ? 'bg-slate-900 text-white shadow-3xs'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                    }`}
                    title="Workdays"
                  >
                    <Calendar size={13} className="stroke-[2.2] shrink-0" />
                    <span>Workdays</span>
                  </button>
                )}
              </div>
            )}

            {/* Secondary Group: Reports & Planning */}
            {allowedTabs.some(t =>
              [
                'calendar_report',
                'analysis_report',
                'plan_vs_actual_qty',
                'fabric_usage',
                'report',
                'order_trend',
                'model_catalogue',
              ].includes(t)
            ) && (
              <div className="flex flex-wrap items-center gap-1 xl:pl-3 xl:border-l xl:border-slate-200">
                {allowedTabs.includes('calendar_report') && (
                  <button
                    id="tab-calendar-report-btn"
                    onClick={() => handleSelectMainTab('calendar_report')}
                    className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer select-none whitespace-nowrap shrink-0 ${
                      activeTab === 'calendar_report'
                        ? 'bg-indigo-50 text-indigo-700 border border-indigo-200'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100 border border-transparent'
                    }`}
                    title="Schedule"
                  >
                    <FileSpreadsheet size={13} className="stroke-[2.3] shrink-0" />
                    <span>Schedule</span>
                  </button>
                )}

                {allowedTabs.includes('analysis_report') && (
                  <button
                    id="tab-analysis-report-btn"
                    onClick={() => handleSelectMainTab('analysis_report')}
                    className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer select-none whitespace-nowrap shrink-0 ${
                      activeTab === 'analysis_report'
                        ? 'bg-indigo-50 text-indigo-700 border border-indigo-200'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100 border border-transparent'
                    }`}
                    title="Analysis"
                  >
                    <TrendingUp size={13} className="stroke-[2.3] shrink-0" />
                    <span>Analysis</span>
                  </button>
                )}

                {allowedTabs.includes('plan_vs_actual_qty') && (
                  <button
                    id="tab-plan-vs-actual-qty-btn"
                    onClick={() => handleSelectMainTab('plan_vs_actual_qty')}
                    className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer select-none whitespace-nowrap shrink-0 ${
                      activeTab === 'plan_vs_actual_qty'
                        ? 'bg-indigo-50 text-indigo-700 border border-indigo-200'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100 border border-transparent'
                    }`}
                    title="Sales Order"
                  >
                    <Layers size={13} className="stroke-[2.3] shrink-0" />
                    <span>Sales Order</span>
                  </button>
                )}

                {allowedTabs.includes('fabric_usage') && (
                  <button
                    id="tab-fabric-usage-btn"
                    onClick={() => handleSelectMainTab('fabric_usage')}
                    className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer select-none whitespace-nowrap shrink-0 ${
                      activeTab === 'fabric_usage'
                        ? 'bg-indigo-50 text-indigo-700 border border-indigo-200'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100 border border-transparent'
                    }`}
                    title="Fabric Usage Report"
                  >
                    <ScrollText size={13} className="stroke-[2.3] shrink-0" />
                    <span>Fabric Usage</span>
                  </button>
                )}

                {allowedTabs.includes('report') && (
                  <button
                    id="tab-report-btn"
                    onClick={() => handleSelectMainTab('report')}
                    className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer select-none whitespace-nowrap shrink-0 ${
                      activeTab === 'report'
                        ? 'bg-indigo-50 text-indigo-700 border border-indigo-200'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100 border border-transparent'
                    }`}
                    title="Lead Time"
                  >
                    <TrendingUp size={13} className="stroke-[2.3] shrink-0" />
                    <span>Lead Time</span>
                  </button>
                )}

                {allowedTabs.includes('order_trend') && (
                  <button
                    id="tab-order-trend-btn"
                    onClick={() => handleSelectMainTab('order_trend')}
                    className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer select-none whitespace-nowrap shrink-0 ${
                      activeTab === 'order_trend'
                        ? 'bg-indigo-50 text-indigo-700 border border-indigo-200'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100 border border-transparent'
                    }`}
                    title="Order Trend & BCG Matrix"
                  >
                    <Compass size={13} className="stroke-[2.3] shrink-0 text-indigo-500" />
                    <span>Order Trend</span>
                  </button>
                )}

                {allowedTabs.includes('model_catalogue') && (
                  <button
                    id="tab-model-catalogue-btn"
                    onClick={() => handleSelectMainTab('model_catalogue')}
                    className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer select-none whitespace-nowrap shrink-0 ${
                      activeTab === 'model_catalogue'
                        ? 'bg-indigo-50 text-indigo-700 border border-indigo-200'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100 border border-transparent'
                    }`}
                    title="Model"
                  >
                    <BookOpen size={13} className="stroke-[2.3] shrink-0" />
                    <span>Model</span>
                  </button>
                )}
              </div>
            )}
          </nav>

          {/* Running Text Ticker: FG ETA Live Schedule (Overdue, Today, Tomorrow) just below the menu bar (Dashboard only) */}
          {allowedTabs.includes('fg_eta') && activeTab === 'dashboard' && (
            <FGETARunningTicker
              orders={orders}
              onNavigateToFGETA={() => handleSelectMainTab('fg_eta')}
              langMode={langMode}
              offDays={offDays}
              ovtDays={ovtDays}
              ovtConfigs={boards.find(b => b.id === activeBoardId)?.ovtConfigs || {}}
              modelLeadTimes={modelLeadTimes}
              modelCatalogue={modelCatalogue}
              isAdmin={currentUserProfile?.role === 'admin'}
            />
          )}

          {activeTab === 'board' && (
            <>
              {/* Two-Level Active Board Navigation Matrix (Global Month Schedule Filter) */}
              <div id="active-board-matrix" className="bg-white rounded-3xl border border-slate-200 p-5.5 shadow-3xs space-y-4 animate-fade-in">
            
            <div className="flex items-center justify-between flex-wrap gap-3">
              <div className="flex items-center space-x-3 flex-wrap gap-y-2">
                <div className="flex items-center space-x-2">
                  <span className="h-5 w-1.5 rounded-full bg-slate-900 block"></span>
                  <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider block">{t('prod_month_schedule', 'Production Month Schedule')}</span>
                </div>

                {/* Display Format Mode Toggle */}
                <div className="flex items-center bg-slate-100 p-0.5 rounded-xl border border-slate-200/80 text-[9.5px] font-bold text-slate-500">
                  <button
                    type="button"
                    onClick={() => handleSetMonthFormatMode('MMM YYYY')}
                    className={`px-2 py-0.5 rounded-lg transition-all cursor-pointer ${
                      monthFormatMode === 'MMM YYYY' ? 'bg-white text-slate-900 shadow-3xs font-extrabold' : 'hover:text-slate-800'
                    }`}
                    title="Format: MMM YYYY (e.g. Sep 2026)"
                  >
                    MMM YYYY
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSetMonthFormatMode('MMM YY')}
                    className={`px-2 py-0.5 rounded-lg transition-all cursor-pointer ${
                      monthFormatMode === 'MMM YY' ? 'bg-white text-slate-900 shadow-3xs font-extrabold' : 'hover:text-slate-800'
                    }`}
                    title="Format: MMM YY (e.g. Sep '26)"
                  >
                    MMM YY
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSetMonthFormatMode('MM YY')}
                    className={`px-2 py-0.5 rounded-lg transition-all cursor-pointer ${
                      monthFormatMode === 'MM YY' ? 'bg-white text-slate-900 shadow-3xs font-extrabold' : 'hover:text-slate-800'
                    }`}
                    title="Format: MM YY (e.g. 09/26)"
                  >
                    MM YY
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSetMonthFormatMode('full')}
                    className={`px-2 py-0.5 rounded-lg transition-all cursor-pointer ${
                      monthFormatMode === 'full' ? 'bg-white text-slate-900 shadow-3xs font-extrabold' : 'hover:text-slate-800'
                    }`}
                    title="Format: Full Month Name (e.g. September 2026)"
                  >
                    Full
                  </button>
                </div>
              </div>

              {(() => {
                const activeStats = statsOrders.filter(o => !isCantDeliver(o));
                const tQty = activeStats.reduce((s, o) => s + o.quantity, 0);
                const tComp = activeStats.reduce((s, o) => s + o.completedQty, 0);
                const pct = tQty > 0 ? Math.round((tComp / tQty) * 100) : 0;

                return (
                  <button
                    id="toggle-board-stats-btn"
                    type="button"
                    onClick={() => setShowBoardStats(prev => !prev)}
                    aria-expanded={showBoardStats}
                    className={`flex items-center space-x-1.5 text-[11px] px-3 py-1.5 rounded-xl border font-extrabold transition-all cursor-pointer whitespace-nowrap ${
                      showBoardStats
                        ? 'bg-indigo-50 text-indigo-700 border-indigo-200 hover:bg-indigo-100/80'
                        : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100 hover:text-slate-900'
                    }`}
                    title={showBoardStats ? 'Hide Kanban stage summary cards' : 'Show Kanban stage summary cards'}
                  >
                    <BarChart3 size={12} />
                    <span>{showBoardStats ? 'Hide Summary' : 'Show Summary'}</span>
                    {!showBoardStats && tQty > 0 && (
                      <span className="px-1.5 py-0.2 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-200/70 text-[10px] font-black font-mono">
                        {pct}%
                      </span>
                    )}
                    {showBoardStats ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                  </button>
                );
              })()}
            </div>

            <YearMonthPicker
              value={selectedMonthFilter}
              onChange={setSelectedMonthFilter}
              availableMonths={displayedMonths.map(m => m.id)}
              variant="tabs"
              langMode={langMode}
              totalOrdersCount={orders.length}
              getMonthBadge={(mId) => {
                const countForMonth = orders.filter(o => (o.dueDate || '').substring(0, 7) === mId).length;
                const cutoffMonth = getArchiveCutoffMonth();
                const isFullyArchived = mId <= cutoffMonth && (archiveMonthCounts[mId] || 0) > 0;
                const archivedCount = isFullyArchived ? archiveMonthCounts[mId] : 0;
                const showLiveCountBadge = !isFullyArchived || countForMonth > 0;
                const offset = getMonthOffsetFromCurrent(mId);
                const isCurrentMonth = offset === 0 && /^\d{4}-\d{2}$/.test(mId);
                return {
                  liveCount: countForMonth,
                  archivedCount,
                  isFullyArchived,
                  showLiveCountBadge,
                  isCurrentMonth,
                };
              }}
              isReadOnly={isReadOnly}
              monthFormatMode={monthFormatMode}
            />
          </div>

              {/* Dashboard Summary Widget (Hidden by default) */}
              {showBoardStats && (
                <div className="animate-in fade-in duration-150">
                  <StatsDashboard 
                    orders={statsOrders} 
                    processes={processes} 
                    selectedMonthName={selectedMonthName} 
                    selectedLineFilter={selectedLineFilter} 
                    langMode={langMode}
                  />
                </div>
              )}
            </>
          )}

          <ErrorBoundary fallbackTitle="View Failed to Render" onReset={() => setActiveTab('dashboard')}>
          {activeTab === 'board' ? (
            <>
              {/* Filtering and Board Controls bar */}
              <div id="board-controls" className="bg-white rounded-2xl border border-slate-200 p-3.5 sm:p-4 shadow-xs flex flex-col gap-3">
                {/* Compact Primary Row: Search, Show/Hide Filters toggle & Action Buttons */}
                <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 w-full">
                  <div className="relative flex-1">
                    <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      id="search-orders"
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder={t('search_board_placeholder', 'Search PO #, Style, Color, Customer, Tag or Notes...')}
                      className="w-full pl-9.5 pr-9 py-2 text-xs font-semibold text-slate-800 placeholder:text-slate-400 bg-slate-50 hover:bg-slate-100/50 focus:bg-white border border-slate-200 focus:border-indigo-500 focus:outline-hidden focus:ring-4 focus:ring-indigo-500/10 rounded-xl transition-all h-[36px]"
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 transition-colors cursor-pointer"
                        title="Clear search"
                      >
                        <X size={14} className="stroke-[2.5]" />
                      </button>
                    )}
                  </div>

                  <div className="flex items-center flex-wrap gap-2 shrink-0">
                    {(() => {
                      const activeFilterCount =
                        (showFiftyPercentOnly ? 1 : 0) +
                        (selectedLineFilter !== 'All' ? 1 : 0) +
                        (selectedBuyerFilter !== ALL_BUYERS_VALUE ? 1 : 0) +
                        (kanbanQuickFilter !== 'all' ? 1 : 0) +
                        (enableSwimlanes ? 1 : 0);

                      return (
                        <button
                          id="toggle-board-filters-btn"
                          type="button"
                          onClick={() => setShowBoardFilters(prev => !prev)}
                          aria-expanded={showBoardFilters}
                          className={`flex items-center space-x-1.5 text-xs px-3 h-[36px] rounded-xl border font-extrabold transition-all cursor-pointer whitespace-nowrap ${
                            showBoardFilters || activeFilterCount > 0
                              ? 'bg-indigo-50 text-indigo-700 border-indigo-200 hover:bg-indigo-100/80'
                              : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                          }`}
                          title={showBoardFilters ? 'Hide board filters & view options' : 'Show board filters & view options'}
                        >
                          <Sliders size={13} />
                          <span>{showBoardFilters ? 'Hide Filters' : 'Show Filters'}</span>
                          {!showBoardFilters && activeFilterCount > 0 && (
                            <span className="px-1.5 py-0.2 rounded-full bg-indigo-600 text-white text-[10px] font-black font-mono">
                              {activeFilterCount}
                            </span>
                          )}
                          {showBoardFilters ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                        </button>
                      );
                    })()}

                    {/* Excel Import dialog button */}
                    {!isReadOnly && (
                      <button
                        id="main-import-excel-btn"
                        onClick={() => setIsImportOpen(true)}
                        className="flex items-center space-x-1.5 text-xs text-indigo-700 bg-indigo-50 hover:bg-indigo-100/80 px-3.5 h-[36px] rounded-xl border border-indigo-200/80 font-extrabold transition-all cursor-pointer shadow-3xs"
                        title="Import new cards or sync existing entries directly from an Excel/CSV file"
                      >
                        <FileSpreadsheet size={14} className="text-indigo-600" />
                        <span>{t('import_pos_excel', 'Import POs from Excel')}</span>
                      </button>
                    )}

                    {!isReadOnly && (
                      <button
                        id="btn-add-po"
                        onClick={() => setEditingOrder(null)}
                        className="flex items-center justify-center space-x-1.5 text-xs text-white bg-slate-900 hover:bg-slate-800 px-4 h-[36px] rounded-xl font-extrabold shadow-3xs transition-all cursor-pointer border border-slate-950 shrink-0"
                      >
                        <Plus size={14} className="stroke-[2.5]" />
                        <span>{t('btn_new_order', 'New order')}</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Collapsible Filter & View Controls (Hidden by default) */}
                {showBoardFilters && (
                  <div className="pt-3 border-t border-slate-100 flex flex-col gap-3 animate-in fade-in duration-150">
                    {/* First row: Check All, 50% Orders, Swimlanes, Line and Sort */}
                    <div className="flex items-center flex-wrap gap-2.5 w-full">
                      {/* Select All Checkbox */}
                      {!isReadOnly && (
                        <div className="flex items-center space-x-2 bg-slate-50 border border-slate-200 px-3 py-1.5 rounded-xl h-[34px] shrink-0">
                          <input
                            type="checkbox"
                            id="select-all-filtered-checkbox"
                            checked={filteredOrders.length > 0 && filteredOrders.every(o => selectedOrderIds.includes(o.id))}
                            onChange={handleSelectAllToggle}
                            className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer accent-indigo-600"
                          />
                          <label htmlFor="select-all-filtered-checkbox" className="text-[10px] font-extrabold text-slate-500 uppercase tracking-wider cursor-pointer whitespace-nowrap">
                            {t('check_all', 'Check All')}
                          </label>
                        </div>
                      )}

                      {/* Standalone 50% (40–60%) Quick-Filter Toggle */}
                      <button
                        id="filter-fifty-percent-toggle"
                        type="button"
                        onClick={() => setShowFiftyPercentOnly(prev => !prev)}
                        className={`h-[34px] px-3 py-1.5 rounded-xl text-[10px] font-extrabold uppercase tracking-wide transition-all border flex items-center space-x-1.5 cursor-pointer shrink-0 ${
                          showFiftyPercentOnly
                            ? 'bg-teal-600 text-white border-teal-700 shadow-3xs'
                            : 'bg-slate-50 text-slate-600 hover:text-slate-900 border-slate-200 hover:bg-slate-100'
                        }`}
                        title="Filter orders with quantity between 40%–60% of model target"
                      >
                        <span className={`h-2 w-2 rounded-full ${showFiftyPercentOnly ? 'bg-white' : 'bg-teal-500'}`} />
                        <span>{showFiftyPercentOnly ? '50% Orders (40–60%)' : 'Show 40–60% Orders'}</span>
                      </button>

                      {/* Swimlanes Toggle Button */}
                      <button
                        id="toggle-kanban-swimlanes"
                        type="button"
                        onClick={toggleSwimlanes}
                        className={`h-[34px] px-3 py-1.5 rounded-xl text-[10px] font-extrabold uppercase tracking-wide transition-all border flex items-center space-x-2 cursor-pointer shrink-0 ${
                          enableSwimlanes
                            ? 'bg-indigo-600 text-white border-indigo-700 shadow-3xs ring-2 ring-indigo-500/20'
                            : 'bg-slate-50 text-slate-600 hover:text-slate-900 border-slate-200 hover:bg-slate-100'
                        }`}
                        title={langMode === 'id' ? 'Aktifkan mode Swimlanes untuk mengelompokkan kartu ke dalam baris jalur produksi' : 'Toggle Swimlanes: visually separate orders into horizontal rows by production line'}
                      >
                        <Rows3 size={13} className={enableSwimlanes ? 'text-white' : 'text-indigo-600'} />
                        <span>{t('toggle_swimlanes', 'Swimlanes')}</span>
                        <span className={`text-[9px] px-1.5 py-0.5 rounded-md font-mono font-black ${
                          enableSwimlanes ? 'bg-indigo-700 text-indigo-100' : 'bg-slate-200/80 text-slate-600'
                        }`}>
                          {enableSwimlanes ? 'ON' : 'OFF'}
                        </span>
                      </button>

                      {/* Production Line pill filter */}
                      <div className="bg-slate-50 p-0.5 rounded-xl flex items-center border border-slate-200 h-[34px] shrink-0">
                        <span className="text-[9px] font-black text-slate-400 uppercase tracking-wider px-2">Line:</span>
                        {['All', 'Line 1', 'Line 2', 'Line 3', 'Line 4', 'Line 5'].map((ln) => (
                          <button
                            key={ln}
                            id={`filter-line-${ln.replace(' ', '-')}`}
                            onClick={() => setSelectedLineFilter(ln)}
                            className={`px-2.5 py-1 rounded-lg text-[10px] font-extrabold tracking-wide uppercase transition-all cursor-pointer ${
                              selectedLineFilter === ln
                                ? 'bg-white text-slate-900 shadow-3xs border border-slate-200'
                                : 'text-slate-500 hover:text-slate-900'
                            }`}
                          >
                            {ln === 'All' ? t('filter_all', 'All') : ln}
                          </button>
                        ))}
                      </div>

                      {/* Buyer filter */}
                      <BuyerFilterSelect
                        id="filter-buyer-kanban"
                        value={selectedBuyerFilter}
                        onChange={setSelectedBuyerFilter}
                        buyers={kanbanBuyerOptions.buyers}
                        includeNoBuyer={kanbanBuyerOptions.includeNoBuyer}
                        variant="toolbar"
                      />

                      {/* Sort Selection filter */}
                      <div className="bg-slate-50 p-1 rounded-xl flex items-center border border-slate-200 h-[34px] shrink-0">
                        <span className="text-[9px] font-black text-slate-400 uppercase tracking-wider px-2 flex items-center gap-1">
                          <ArrowUpDown size={10} className="stroke-[2.5]" />
                          {t('sort_label', 'Sort:')}
                        </span>
                        <select
                          id="sort-orders-select"
                          value={sortBy}
                          onChange={(e) => setSortBy(e.target.value)}
                          className="bg-transparent border-none text-[10px] font-extrabold text-slate-700 uppercase tracking-wide focus:outline-hidden cursor-pointer pr-4 py-0.5"
                        >
                          <option value="actualDateAsc">{t('sort_actual_earliest', 'Actual Stage Date (Earliest First)')}</option>
                          <option value="actualDateDesc">{t('sort_actual_latest', 'Actual Stage Date (Latest First)')}</option>
                          <option value="dueDateAsc">{t('sort_due_soonest', 'Due Date (Soonest)')}</option>
                          <option value="dueDateDesc">{t('sort_due_latest', 'Due Date (Latest)')}</option>
                          <option value="startDateAsc">{t('sort_start_soonest', 'Start Date (Soonest)')}</option>
                          <option value="startDateDesc">{t('sort_start_latest', 'Start Date (Latest)')}</option>
                          <option value="default">{t('sort_default', 'Default')}</option>
                        </select>
                      </div>
                    </div>

                    {/* Second row: Quick Status/Tag Filters + Reset */}
                    <div className="flex items-center flex-wrap gap-1.5 w-full pt-2.5 border-t border-slate-100">
                      <span className="text-[9px] font-black uppercase tracking-wider text-slate-400 mr-1">
                        Quick Filter:
                      </span>
                      {(
                        [
                          { id: 'all', label: 'All', count: kanbanQuickFilterCounts.all, activeCls: 'bg-slate-900 text-white border-slate-950' },
                          { id: 'overdue', label: 'Overdue', count: kanbanQuickFilterCounts.overdue, activeCls: 'bg-rose-600 text-white border-rose-700' },
                          { id: 'due_soon', label: 'Due ≤48h', count: kanbanQuickFilterCounts.due_soon, activeCls: 'bg-amber-600 text-white border-amber-700' },
                          { id: 'bordir_payet', label: 'Bordir / Payet', count: kanbanQuickFilterCounts.bordir_payet, activeCls: 'bg-violet-600 text-white border-violet-700' },
                          { id: 'cmt', label: 'CMT (Pre-Cut)', count: kanbanQuickFilterCounts.cmt, activeCls: 'bg-sky-600 text-white border-sky-700' },
                          { id: 'cant_deliver', label: "Can't Deliver", count: kanbanQuickFilterCounts.cant_deliver, activeCls: 'bg-rose-900 text-white border-rose-950' }
                        ] as const
                      ).map(chip => {
                        const isActive = kanbanQuickFilter === chip.id;
                        return (
                          <button
                            key={chip.id}
                            type="button"
                            onClick={() => setKanbanQuickFilter(chip.id)}
                            className={`px-2.5 py-1 rounded-xl text-[10px] font-extrabold uppercase tracking-wide border transition-all cursor-pointer flex items-center gap-1.5 ${
                              isActive
                                ? chip.activeCls
                                : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100 hover:text-slate-900'
                            }`}
                          >
                            <span>{chip.label}</span>
                            {chip.id !== 'all' && chip.count > 0 && (
                              <span
                                className={`px-1.5 py-0.2 rounded-md text-[9px] font-mono ${
                                  isActive ? 'bg-white/20 text-white' : 'bg-slate-200/80 text-slate-700'
                                }`}
                              >
                                {chip.count}
                              </span>
                            )}
                          </button>
                        );
                      })}

                      {(searchQuery.trim() || showFiftyPercentOnly || kanbanQuickFilter !== 'all' || selectedLineFilter !== 'All' || selectedBuyerFilter !== ALL_BUYERS_VALUE) && (
                        <button
                          type="button"
                          onClick={() => {
                            setSearchQuery('');
                            setShowFiftyPercentOnly(false);
                            setKanbanQuickFilter('all');
                            setSelectedLineFilter('All');
                            setSelectedBuyerFilter(ALL_BUYERS_VALUE);
                          }}
                          className="ml-auto px-2.5 py-1 rounded-xl text-[10px] font-extrabold uppercase text-rose-600 bg-rose-50 hover:bg-rose-100 border border-rose-200 transition-all cursor-pointer flex items-center gap-1"
                        >
                          <X size={11} className="stroke-[2.5]" />
                          <span>Reset Filters</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
              
              {/* Kanban Scroll Wrapper */}
              <div id="board-scroll-wrapper" className="w-full max-w-full overflow-x-auto pb-4 scrollbar-thin scrollbar-thumb-slate-200">
                {!enableSwimlanes ? (
                  /* Standard Kanban Board Layout */
                  <div 
                    id="production-kanban-board" 
                    className="flex flex-col lg:flex-row gap-5 items-start w-full"
                  >
                    {processes.map((proc, index) => {
                      const columnOrders = sortedOrdersByProcess[proc] || [];
                      const count = columnOrders.length;
                      const style = getProcessStyle(proc, index);

                      return (
                        <div 
                          key={proc}
                          id={`kanban-column-${proc.toLowerCase().replace(/\s+/g, '-')}`}
                          onDragOver={handleDragOverColumn}
                          onDrop={(e) => handleDropOnColumn(e, proc)}
                          className="bg-white rounded-3xl border border-slate-200 p-4.5 flex flex-col space-y-3.5 w-full lg:w-[calc((100%-3.75rem)/4)] lg:min-w-[260px] shrink-0 shadow-3xs"
                        >
                          {/* Column Header */}
                          <div className="flex items-center justify-between border-b pb-3 border-slate-100">
                            <div className="flex items-center space-x-2">
                              <span className={`p-1.5 rounded-xl ${style.bgBadge} ${style.textColor}`}>
                                {style.icon}
                              </span>
                              <span className="font-extrabold text-slate-900 text-xs tracking-wider uppercase truncate max-w-[130px]" title={proc}>
                                {proc}
                              </span>
                            </div>
                            
                            {/* Controls to move columns & delete column */}
                            <div className="flex items-center space-x-1 p-0.5 bg-slate-50 border border-slate-100 rounded-lg shrink-0">
                              {index > 0 && (
                                <button
                                  onClick={() => handleMoveProcess(index, 'left')}
                                  className="p-1 hover:bg-white text-slate-400 hover:text-slate-700 rounded-md transition-colors cursor-pointer"
                                  title="Move column left"
                                >
                                  <ChevronLeft size={11} className="stroke-[2.5]" />
                                </button>
                              )}
                              {index < processes.length - 1 && (
                                <button
                                  onClick={() => handleMoveProcess(index, 'right')}
                                  className="p-1 hover:bg-white text-slate-400 hover:text-slate-700 rounded-md transition-colors cursor-pointer"
                                  title="Move column right"
                                >
                                  <ChevronRight size={11} className="stroke-[2.5]" />
                                </button>
                              )}
                              {processes.length > 1 && (
                                <button
                                  onClick={() => {
                                    setPendingConfirm({
                                      title: `Delete "${proc}" Column`,
                                      message: `Are you sure you want to permanently delete the "${proc}" process column?`,
                                      confirmLabel: 'Delete Column',
                                      variant: 'danger',
                                      onConfirm: () => {
                                        setPendingConfirm(null);
                                        handleDeleteProcess(proc);
                                      }
                                    });
                                  }}
                                  className="p-1 hover:bg-rose-50 text-slate-400 hover:text-rose-600 rounded-md transition-all cursor-pointer"
                                  title="Delete column"
                                >
                                  <Trash2 size={11} className="stroke-[2]" />
                                </button>
                              )}
                            </div>

                            <span className="px-2 py-0.5 rounded-full bg-slate-100 border border-slate-200/80 text-slate-800 font-extrabold text-[10px] shrink-0 font-mono whitespace-nowrap">
                              {count} · {columnOrders.reduce((sum, o) => sum + (Number(o.quantity) || 0), 0).toLocaleString()} pcs
                            </span>
                          </div>

                         {/* Orders List Container */}
                          <div
                            id={`${proc.toLowerCase().replace(/\s+/g, '-')}-items-list`}
                            className="flex flex-col gap-3 max-h-[640px] overflow-y-auto pr-1 w-full"
                          >
                            {columnOrders.map((order) => (
                              <div key={order.id} className="w-full self-start">
                                <OrderCard
                                  order={order}
                                  processes={processes}
                                  isSelected={selectedOrderIds.includes(order.id)}
                                  onSelectToggle={handleSelectToggle}
                                  onEditClick={setEditingOrder}
                                  onStatusChange={handleOrderStatusChange}
                                  onDelete={handleDeleteOrder}
                                  onDuplicate={handleDuplicateOrder}
                                  isReadOnly={isReadOnly}
                                  isArchived={order.isArchived}
                                  onOrderUpdate={handleCreateOrUpdateOrder}
                                  onCleanProcess={handleCleanProcess}
                                  selectedMonthFilter={selectedMonthFilter}
                                  offDays={offDays}
                                  ovtDays={ovtDays}
                                  modelLeadTimes={modelLeadTimes}
                                  modelCatalogue={modelCatalogue}
                                  langMode={langMode}
                                />
                              </div>
                            ))}
                            {count === 0 && (
                              <div className="w-full py-16 px-4 text-center text-slate-400 bg-slate-50/50 border border-dashed border-slate-200 rounded-2xl flex flex-col items-center justify-center space-y-2 box-border select-none">
                                {style.icon}
                                <span className="font-semibold text-[10px] text-slate-400 uppercase tracking-wider">Empty stage.</span>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}

                    {/* Inline Add Column Form Card */}
                    {!isReadOnly && <AddStageColumnCard onAddProcess={handleAddProcess} />}
                  </div>
                ) : (
                  /* Swimlane Kanban Board Layout */
                  <div
                    id="swimlane-kanban-board"
                    className="flex flex-col space-y-5 w-full"
                    style={{ minWidth: `${Math.max(100, processes.length * 290)}px` }}
                  >
                    {/* Top Process Header Sticky Bar */}
                    <div className="flex gap-4 items-center w-full sticky top-0 bg-slate-100/95 backdrop-blur-xs z-10 py-2 px-1 rounded-2xl">
                      {processes.map((proc, index) => {
                        const style = getProcessStyle(proc, index);
                        const procOrders = boardDisplayOrders.filter(o => o.status === proc);
                        const totalInProc = procOrders.length;
                        const totalProcPcs = procOrders.reduce((sum, o) => sum + (Number(o.quantity) || 0), 0);
                        return (
                          <div 
                            key={proc}
                            className="min-w-[280px] flex-1 flex items-center justify-between bg-white px-3.5 py-2.5 rounded-2xl border border-slate-200/90 shadow-3xs shrink-0"
                          >
                            <div className="flex items-center space-x-2 truncate">
                              <span className={`p-1.5 rounded-xl ${style.bgBadge} ${style.textColor}`}>
                                {style.icon}
                              </span>
                              <span className="font-extrabold text-slate-800 text-xs tracking-wider uppercase truncate" title={proc}>
                                {proc}
                              </span>
                            </div>

                            <div className="flex items-center space-x-1.5">
                              {/* Controls to move columns & delete column */}
                              <div className="flex items-center space-x-0.5 p-0.5 bg-slate-50 border border-slate-100 rounded-lg shrink-0 mr-1">
                                {index > 0 && (
                                  <button
                                    onClick={() => handleMoveProcess(index, 'left')}
                                    className="p-1 hover:bg-white text-slate-400 hover:text-slate-700 rounded-md transition-colors cursor-pointer"
                                    title="Move column left"
                                  >
                                    <ChevronLeft size={11} className="stroke-[2.5]" />
                                  </button>
                                )}
                                {index < processes.length - 1 && (
                                  <button
                                    onClick={() => handleMoveProcess(index, 'right')}
                                    className="p-1 hover:bg-white text-slate-400 hover:text-slate-700 rounded-md transition-colors cursor-pointer"
                                    title="Move column right"
                                  >
                                    <ChevronRight size={11} className="stroke-[2.5]" />
                                  </button>
                                )}
                                {processes.length > 1 && (
                                  <button
                                    onClick={() => {
                                      setPendingConfirm({
                                        title: `Delete "${proc}" Column`,
                                        message: `Are you sure you want to permanently delete the "${proc}" process column?`,
                                        confirmLabel: 'Delete Column',
                                        variant: 'danger',
                                        onConfirm: () => {
                                          setPendingConfirm(null);
                                          handleDeleteProcess(proc);
                                        }
                                      });
                                    }}
                                    className="p-1 hover:bg-rose-50 text-slate-400 hover:text-rose-600 rounded-md transition-all cursor-pointer"
                                    title="Delete column"
                                  >
                                    <Trash2 size={11} className="stroke-[2]" />
                                  </button>
                                )}
                              </div>

                              <span className="px-2 py-0.5 rounded-full bg-slate-100 border border-slate-200 text-slate-800 font-extrabold text-[10px] shrink-0 font-mono whitespace-nowrap">
                                {totalInProc} · {totalProcPcs.toLocaleString()} pcs
                              </span>
                            </div>
                          </div>
                        );
                      })}
                      {!isReadOnly && (
                        <div className="shrink-0 min-w-[200px]">
                          <AddStageColumnCard onAddProcess={handleAddProcess} />
                        </div>
                      )}
                    </div>

                    {/* Swimlane Rows by Production Line */}
                    {swimlaneLines.map((lineName) => {
                      const lineOrders = boardDisplayOrders.filter(o => (o.line || 'Line 2') === lineName);
                      const totalLineQty = lineOrders.reduce((sum, o) => sum + (o.quantity || 0), 0);
                      const completedLineQty = lineOrders.reduce((sum, o) => sum + (o.completedQty || 0), 0);
                      const completionRate = totalLineQty > 0 ? Math.round((completedLineQty / totalLineQty) * 100) : 0;
                      const isCollapsed = !!collapsedSwimlanes[lineName];
                      const theme = getLineTheme(lineName);

                      return (
                        <div 
                          key={lineName}
                          id={`swimlane-${lineName.replace(/\s+/g, '-').toLowerCase()}`}
                          className="bg-slate-100/50 rounded-3xl border border-slate-200/90 p-4 space-y-3.5 shadow-3xs transition-all w-full"
                        >
                          {/* Swimlane Header Banner */}
                          <div className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-2xl border transition-all ${theme.headerBg} ${theme.border}`}>
                            <div className="flex items-center space-x-3">
                              <button
                                type="button"
                                onClick={() => toggleSwimlaneCollapse(lineName)}
                                className="p-1.5 rounded-xl bg-white hover:bg-slate-100 border border-slate-200/80 text-slate-600 shadow-3xs transition-all cursor-pointer"
                                title={isCollapsed ? "Expand Swimlane" : "Collapse Swimlane"}
                              >
                                {isCollapsed ? <ChevronRight size={14} className="stroke-[2.5]" /> : <ChevronDown size={14} className="stroke-[2.5]" />}
                              </button>
                              
                              <div className="flex items-center space-x-2">
                                <span className={`h-3 w-3 rounded-full ${theme.dotColor} ring-4 ${theme.ringColor}`}></span>
                                <span className="font-black text-slate-900 text-sm tracking-tight">{lineName}</span>
                              </div>

                              <div className="flex items-center space-x-2 pl-2 border-l border-slate-200/60">
                                <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-lg bg-white border border-slate-200/80 text-slate-700 font-mono shadow-3xs">
                                  {lineOrders.length} {langMode === 'id' ? 'Batch' : 'Batches'}
                                </span>
                                <span className="hidden md:inline text-[10px] font-bold text-slate-500">
                                  {langMode === 'id' ? 'Rencana:' : 'Planned:'} <strong className="font-mono text-slate-800">{totalLineQty.toLocaleString()} pcs</strong>
                                </span>
                                <span className="hidden md:inline text-[10px] font-bold text-slate-500">
                                  {langMode === 'id' ? 'Selesai:' : 'Done:'} <strong className="font-mono text-emerald-600">{completedLineQty.toLocaleString()} pcs</strong>
                                </span>
                                <span className="text-[10px] font-extrabold text-indigo-700 bg-indigo-50 border border-indigo-200/60 px-2 py-0.5 rounded-lg font-mono">
                                  {completionRate}%
                                </span>
                              </div>
                            </div>

                            {/* Right side of swimlane banner */}
                            <div className="flex items-center space-x-2">
                              {!isReadOnly && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingOrder({
                                      id: `new-${Date.now()}`,
                                      orderNumber: '',
                                      styleCode: '',
                                      customer: '',
                                      quantity: 500,
                                      completedQty: 0,
                                      status: processes[0] || 'Start',
                                      startDate: formatLocalDate(new Date()),
                                      dueDate: formatLocalDate(new Date(Date.now() + 10 * 24 * 60 * 60 * 1000)),
                                      line: lineName,
                                      history: []
                                    });
                                  }}
                                  className="flex items-center space-x-1 text-[11px] font-bold text-slate-700 bg-white hover:bg-slate-50 px-2.5 py-1 rounded-xl border border-slate-200 shadow-3xs transition-all cursor-pointer"
                                  title={`Add order directly to ${lineName}`}
                                >
                                  <Plus size={12} className="stroke-[2.5] text-indigo-600" />
                                  <span>{langMode === 'id' ? `Tambah (${lineName})` : `Add to ${lineName}`}</span>
                                </button>
                              )}

                              <button
                                type="button"
                                onClick={() => toggleSwimlaneCollapse(lineName)}
                                className="text-[10px] font-extrabold text-slate-500 hover:text-slate-800 uppercase tracking-wider px-2 py-1 rounded-lg hover:bg-white/60 transition-colors cursor-pointer"
                              >
                                {isCollapsed ? (langMode === 'id' ? 'Buka' : 'Expand') : (langMode === 'id' ? 'Tutup' : 'Collapse')}
                              </button>
                            </div>
                          </div>

                          {/* Swimlane Columns Content */}
                          {!isCollapsed && (
                            <div className="flex flex-row gap-4 items-start w-full">
                              {processes.map((proc, index) => {
                                const cellOrders = sortedOrdersByLineAndProcess[lineName]?.[proc] || [];
                                const count = cellOrders.length;
                                const style = getProcessStyle(proc, index);

                                return (
                                  <div
                                    key={proc}
                                    id={`kanban-swimlane-${lineName.replace(/\s+/g, '-').toLowerCase()}-${proc.toLowerCase().replace(/\s+/g, '-')}`}
                                    onDragOver={handleDragOverColumn}
                                    onDrop={(e) => handleDropOnColumn(e, proc, lineName)}
                                    className="bg-white rounded-2xl border border-slate-200/90 p-3.5 flex flex-col space-y-3 min-w-[280px] flex-1 shrink-0 shadow-3xs transition-all hover:border-slate-300 h-auto min-h-0"
                                  >
                                    {/* Cell Mini Header */}
                                    <div className="flex items-center justify-between border-b pb-2 border-slate-100">
                                      <div className="flex items-center space-x-1.5 truncate">
                                        <span className={`p-1 rounded-lg ${style.bgBadge} ${style.textColor}`}>
                                          {React.cloneElement(style.icon as React.ReactElement<any>, { size: 12 })}
                                        </span>
                                        <span className="font-bold text-slate-700 text-[11px] truncate tracking-wide">
                                          {proc}
                                        </span>
                                      </div>
                                      <span className={`px-1.5 py-0.2 rounded-md font-mono text-[9px] font-extrabold ${
                                        count > 0 ? `${theme.badgeBg} ${theme.badgeText} border ${theme.badgeBorder}` : 'bg-slate-100 text-slate-400'
                                      }`}>
                                        {count}
                                      </span>
                                    </div>

                                    {/* Orders List Container */}
                                    <div 
                                      id={`${lineName.toLowerCase().replace(/\s+/g, '-')}-${proc.toLowerCase().replace(/\s+/g, '-')}-items-list`} 
                                      className="flex flex-col space-y-3 flex-1 min-h-fit"
                                    >
                                      {cellOrders.map((order) => (
                                        <OrderCard
                                          key={order.id}
                                          order={order}
                                          processes={processes}
                                          isSelected={selectedOrderIds.includes(order.id)}
                                          onSelectToggle={handleSelectToggle}
                                          onEditClick={setEditingOrder}
                                          onStatusChange={handleOrderStatusChange}
                                          onDelete={handleDeleteOrder}
                                          onDuplicate={handleDuplicateOrder}
                                          isReadOnly={isReadOnly}
                                          isArchived={order.isArchived}
                                          onOrderUpdate={handleCreateOrUpdateOrder}
                                          onCleanProcess={handleCleanProcess}
                                          selectedMonthFilter={selectedMonthFilter}
                                          offDays={offDays}
                                          ovtDays={ovtDays}
                                          modelLeadTimes={modelLeadTimes}
                                          modelCatalogue={modelCatalogue}
                                          langMode={langMode}
                                        />
                                      ))}
                                      {count === 0 && (
                                        <div className="w-full flex-1 min-h-[120px] border border-dashed border-slate-200/90 rounded-xl flex flex-col items-center justify-center p-3 text-center space-y-1 bg-slate-50/40">
                                          <span className="text-[10px] font-semibold text-slate-400">
                                            {langMode === 'id' ? `Kosong (${lineName})` : `Empty (${lineName})`}
                                          </span>
                                          <span className="text-[9px] text-slate-400/80">
                                            {langMode === 'id' ? 'Tarik order ke sini' : 'Drop order here'}
                                          </span>
                                        </div>
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          ) : activeTab === 'dashboard' ? (
            <DashboardSummary
              orders={ordersForReports}
              processes={processes}
              isReadOnly={isReadOnly}
              dashboardRemarksMap={boards.find(b => b.id === activeBoardId)?.dashboardRemarksMap}
              onUpdateRemarks={handleUpdateDashboardRemarks}
              langMode={langMode}
              onNavigateToTrendMatrix={handleNavigateToTrendMatrix}
              onNavigateToFGETA={() => handleSelectMainTab('fg_eta')}
              offDays={offDays}
              ovtDays={ovtDays}
              ovtConfigs={boards.find(b => b.id === activeBoardId)?.ovtConfigs || {}}
              modelLeadTimes={modelLeadTimes}
              modelCatalogue={modelCatalogue}
              onJumpToOrder={handleJumpToOrderFromDashboard}
              onEditOrder={!isReadOnly ? (order) => setEditingOrder(order) : undefined}
            />
          ) : activeTab === 'report' ? (
            <React.Suspense fallback={<div className="p-12 text-center text-slate-400 font-semibold animate-pulse">Loading Lifecycle Report...</div>}>
              <LifecycleReport 
                orders={sanitizedOrdersForReports} 
                isReadOnly={isReadOnly} 
                onCleanProcess={handleCleanProcess} 
                offDays={offDays} 
                ovtDays={ovtDays} 
                modelLeadTimes={modelLeadTimes}
                modelCatalogue={modelCatalogue}
              />
            </React.Suspense>
          ) : activeTab === 'calendar_report' ? (
            <React.Suspense fallback={<div className="p-12 text-center text-slate-400 font-semibold animate-pulse">Loading Stylized Calendar...</div>}>
              <StylizedCalendarReportModal
                isOpen={true}
                onClose={() => {}}
                orders={ordersForReports}
                processes={processes}
                offDays={offDays}
                ovtDays={ovtDays}
                activeBoardName={boards.find(b => b.id === activeBoardId)?.name || 'Production Workspace'}
                isEmbedded={true}
                onUpdateOrder={handleCreateOrUpdateOrder}
                onDeleteOrder={handleDeleteOrder}
                isReadOnly={isReadOnly}
                modelCatalogue={modelCatalogue}
                modelLeadTimes={modelLeadTimes}
                availableMonths={displayedMonths.map(m => m.id)}
              />
            </React.Suspense>
          ) : activeTab === 'analysis_report' ? (
            <React.Suspense fallback={<div className="p-12 text-center text-slate-400 font-semibold animate-pulse">Loading Analysis Report...</div>}>
              <AnalysisReportModal
                isOpen={true}
                onClose={() => {}}
                orders={ordersForReports}
                processes={processes}
                offDays={offDays}
                ovtDays={ovtDays}
                activeBoardName={boards.find(b => b.id === activeBoardId)?.name || 'Production Workspace'}
                isEmbedded={true}
                ovtConfigs={ovtConfigs}
                modelLeadTimes={modelLeadTimes}
                modelCatalogue={modelCatalogue}
              />
            </React.Suspense>
          ) : activeTab === 'plan_vs_actual_qty' ? (
            <React.Suspense fallback={<div className="p-12 text-center text-slate-400 font-semibold animate-pulse">Loading Plan vs Actual Qty Report...</div>}>
              <PlannedVsActualQtyReportModal
                isOpen={true}
                onClose={() => {}}
                orders={ordersForReports}
                processes={processes}
                modelCatalogue={modelCatalogue}
                activeBoardName={boards.find(b => b.id === activeBoardId)?.name || 'Production Workspace'}
                isEmbedded={true}
                langMode={langMode}
                initialSubmenu={salesOrderInitialSubmenu}
              />
            </React.Suspense>
          ) : activeTab === 'fabric_usage' ? (
            <React.Suspense fallback={<div className="p-12 text-center text-slate-400 font-semibold animate-pulse">Loading Fabric Usage Report...</div>}>
              <FabricUsageReportModal
                isOpen={true}
                onClose={() => {}}
                orders={ordersForReports}
                modelCatalogue={modelCatalogue}
                materialList={materialList}
                activeBoardName={boards.find(b => b.id === activeBoardId)?.name || 'Production Workspace'}
                isEmbedded={true}
              />
            </React.Suspense>
          ) : activeTab === 'order_trend' ? (
            <React.Suspense fallback={<div className="p-12 text-center text-slate-400 font-semibold animate-pulse">Loading Order Trend & BCG Matrix...</div>}>
              <ModelOrderTrendMatrix
                orders={ordersForReports}
                catalogue={modelCatalogue}
                modelLeadTimes={modelLeadTimes}
                offDays={offDays}
                ovtDays={ovtDays}
                onAddNewOrderWithModel={handleAddNewOrderFromModel}
                isReadOnly={isReadOnly}
                initialQuadrantFilter={trendMatrixInitialFilter}
                initialPeriodId={trendMatrixInitialPeriod}
              />
            </React.Suspense>
          ) : activeTab === 'model_catalogue' ? (
            <React.Suspense fallback={<div className="p-12 text-center text-slate-400 font-semibold animate-pulse">Loading Model Catalogue...</div>}>
              <ModelCatalogue
                catalogue={modelCatalogue}
                materialList={materialList}
                orders={ordersForReports}
                processes={processes}
                onSaveCatalogue={handleSaveModelCatalogue}
                onSaveMaterialList={handleSaveMaterialList}
                onAddNewOrderWithModel={handleAddNewOrderFromModel}
                modelLeadTimes={modelLeadTimes}
                onSaveModelLeadTimes={handleSaveModelLeadTimes}
                isReadOnly={isReadOnly}
                initialTab={modelCatalogueInitialTab}
              />
            </React.Suspense>
          ) : activeTab === 'fg_eta' ? (
            <React.Suspense fallback={<div className="p-12 text-center text-slate-400 font-semibold animate-pulse">Loading FG ETA Board...</div>}>
              <FGETABoard
                orders={orders}
                processes={processes}
                offDays={offDays}
                ovtDays={ovtDays}
                ovtConfigs={ovtConfigs}
                modelLeadTimes={modelLeadTimes}
                modelCatalogue={modelCatalogue}
                availableLines={availableLines}
                isReadOnly={isReadOnly}
                isAdmin={currentUserProfile?.role === 'admin'}
                onUpdateOrder={handleCreateOrUpdateOrder}
              />
            </React.Suspense>
          ) : activeTab === 'conclusion' && currentUserProfile?.role === 'admin' ? (
            <React.Suspense fallback={<div className="p-12 text-center text-slate-400 font-semibold animate-pulse">Loading AI Conclusion...</div>}>
              <FactoryConclusionView
                orders={orders}
                dailyConclusions={dailyConclusions}
                liveSnapshot={liveFactorySnapshot}
                dashboardRemarksMap={dashboardRemarksMap}
                boardName={boardName}
                isGenerating={isConclusionGenerating}
                generationError={conclusionError}
                langMode={langMode}
                isReadOnly={isReadOnly}
                onRunDailyCheck={(langOverride) => handleRunDailyConclusion(langOverride, false)}
                onCancelDailyCheck={handleCancelDailyConclusion}
                onJumpToOrder={handleJumpToOrderFromDashboard}
              />
            </React.Suspense>
          ) : (
            <React.Suspense fallback={<div className="p-12 text-center text-slate-400 font-semibold animate-pulse">Loading Production Calendar...</div>}>
              <ProductionCalendar 
                orders={orders}
                onAddOrderWithStartDate={(dateStr) => {
                  // Pre-populate safe Order Form with selected start date from the calendar day click
                  setEditingOrder({
                    id: `new-${Date.now()}`,
                    orderNumber: '',
                    styleCode: '',
                    customer: '',
                    quantity: 500,
                    completedQty: 0,
                    status: processes[0] || 'Cutting',
                    priority: 'Medium',
                    startDate: dateStr,
                    dueDate: formatLocalDate(new Date(parseLocalDate(dateStr).getTime() + 10 * 24 * 60 * 60 * 1000)),
                    history: []
                  });
                }}
                onEditOrder={(order) => {
                  setEditingOrder(order);
                }}
                isReadOnly={isReadOnly}
                offDays={offDays}
                ovtDays={ovtDays}
                ovtConfigs={ovtConfigs}
                onToggleOffDay={handleToggleOffDay}
                onToggleOvtDay={handleToggleOvtDay}
                onSaveOvtConfig={handleSaveOvtConfig}
                onRemoveOvtDay={handleRemoveOvtDay}
                modelLeadTimes={modelLeadTimes}
                modelCatalogue={modelCatalogue}
              />
            </React.Suspense>
          )}
          </ErrorBoundary>
        </div>

        {/* Sidebar Sync Log and Information panel */}
        {showLogsPanel && (
          <aside
            id="sync-history-panel"
            className="w-full lg:w-[260px] shrink-0 flex flex-col"
            style={leftColHeight ? { height: `${leftColHeight}px`, maxHeight: `${leftColHeight}px` } : undefined}
          >
            {/* Live Milestone Tracker Control Tower */}
            <div className="bg-white rounded-3xl border border-slate-200 p-5 shadow-xs flex flex-col h-full flex-1 overflow-hidden">
              
              {/* Header */}
              <div className="flex items-center justify-between border-b pb-3 border-slate-100 mb-4">
                <div className="flex items-center space-x-2 text-slate-900 font-extrabold text-xs">
                  <TrendingUp size={15} className="text-indigo-600 animate-pulse" />
                  <span className="tracking-tight uppercase">{t('live_milestone_tracker', 'Live Milestone Tracker')}</span>
                </div>
                <span className="flex items-center space-x-1">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-ping shrink-0" />
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 shrink-0" />
                  <span className="text-[8px] font-black text-emerald-600 uppercase tracking-widest pl-0.5">{langMode === 'id' ? 'Aktif' : 'Live'}</span>
                </span>
              </div>

              {/* Option 5: Circular Donut Gauge & Dual Metric (Pieces + POs) - Current Month Scope */}
              <div className="bg-slate-50 border border-slate-200/70 rounded-2xl p-3 mb-4 shrink-0">
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center space-x-1.5">
                    <span className="text-[9px] font-black text-slate-400 uppercase tracking-wider whitespace-nowrap">
                      {langMode === 'id' ? 'Output Bulan' : 'Month Output'}
                    </span>
                    <span className="text-[8px] font-black text-indigo-700 bg-indigo-50 border border-indigo-200/60 px-1.5 py-0.5 rounded-md uppercase tracking-tight whitespace-nowrap">
                      {currentMonthName}
                    </span>
                  </div>
                </div>

                <div className="flex items-center space-x-3">
                  {/* SVG Circular Donut Ring */}
                  <div className="relative w-13 h-13 shrink-0 flex items-center justify-center">
                    <svg className="w-13 h-13 -rotate-90 transform" viewBox="0 0 52 52">
                      <circle
                        cx="26"
                        cy="26"
                        r="21"
                        stroke="currentColor"
                        strokeWidth="4.5"
                        className="text-slate-200"
                        fill="transparent"
                      />
                      <circle
                        cx="26"
                        cy="26"
                        r="21"
                        stroke="currentColor"
                        strokeWidth="4.5"
                        className="text-indigo-600 transition-all duration-700 ease-out"
                        fill="transparent"
                        strokeDasharray={131.95}
                        strokeDashoffset={131.95 * (1 - Math.min(Math.max(overallPercent, 0), 100) / 100)}
                        strokeLinecap="round"
                      />
                    </svg>
                    <div className="absolute inset-0 flex flex-col items-center justify-center">
                      <span className="text-[11px] font-black text-slate-800 tracking-tight leading-none">
                        {overallPercent}%
                      </span>
                    </div>
                  </div>

                  {/* Dual Metric Column */}
                  <div className="flex-1 min-w-0 space-y-1">
                    <div>
                      <div className="text-[7.5px] font-bold text-slate-400 uppercase tracking-wider leading-none">
                        {langMode === 'id' ? 'Barang Jadi (FG)' : 'Finished Output'}
                      </div>
                      <div className="text-[11px] font-black text-slate-800 tracking-tight truncate mt-0.5">
                        {totalCompletedQty.toLocaleString()} <span className="text-[8.5px] font-semibold text-slate-400">/ {totalTargetQty.toLocaleString()} pcs</span>
                      </div>
                    </div>

                    <div className="pt-1 border-t border-slate-200/50 flex items-center justify-between text-[8px]">
                      <span className="text-slate-400 font-bold">{langMode === 'id' ? 'Order Selesai' : 'Completed POs'}</span>
                      <span className="font-extrabold text-indigo-700 font-mono">
                        {completedOrdersCount} <span className="text-slate-400 font-normal">/ {currentMonthOrders.length}</span>
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Active Cutting & Sewing WIP */}
              <div className="space-y-3 mb-4 shrink-0">
                <div className="flex items-center justify-between">
                  <span className="block text-[8.5px] font-black uppercase text-slate-400 tracking-wider">
                    {langMode === 'id' ? 'WIP Aktif: Cutting & Sewing' : 'Active: Cutting & Sewing'}
                  </span>
                  <span className="text-[8px] font-bold text-slate-400 font-mono">
                    {orders.filter(o => {
                      const s = (o.status || '').toLowerCase();
                      const isCmt = isCmtOrder(o, modelLeadTimes, modelCatalogue);
                      return (!isCmt && s.includes('cut')) || s.includes('sew');
                    }).length} {langMode === 'id' ? 'Aktif' : 'Active'}
                  </span>
                </div>
                
                <div className="relative border-l-2 border-slate-100 ml-2 pl-3.5 space-y-4 py-1">
                  {/* --- CUTTING STAGE --- */}
                  {(() => {
                    const cuttingOrders = orders.filter(o => {
                      if (isCmtOrder(o, modelLeadTimes, modelCatalogue)) return false;
                      const s = (o.status || '').toLowerCase();
                      return s === 'cutting' || s.includes('cut');
                    });
                    const cuttingQty = cuttingOrders.reduce((sum, o) => sum + (o.quantity || 0), 0);

                    // Group by Line: default split
                    const l1Orders = cuttingOrders.filter(o => (o.line || '').toLowerCase().includes('1'));
                    const l2Orders = cuttingOrders.filter(o => (o.line || '').toLowerCase().includes('2'));
                    const l3Orders = cuttingOrders.filter(o => (o.line || '').toLowerCase().includes('3'));
                    const otherOrders = cuttingOrders.filter(o => {
                      const l = (o.line || '').toLowerCase();
                      return !l.includes('1') && !l.includes('2') && !l.includes('3');
                    });

                    const l1Qty = l1Orders.reduce((sum, o) => sum + (o.quantity || 0), 0);
                    const l2Qty = l2Orders.reduce((sum, o) => sum + (o.quantity || 0), 0);
                    const l3Qty = l3Orders.reduce((sum, o) => sum + (o.quantity || 0), 0);
                    const otherQty = otherOrders.reduce((sum, o) => sum + (o.quantity || 0), 0);

                    const renderPill = (ord: ProductionOrder) => {
                      const lineMatch = (ord.line || '').match(/\d+/);
                      const lineBadge = lineMatch ? `L${lineMatch[0]}` : ord.line;

                      return (
                        <button
                          key={ord.id}
                          type="button"
                          onClick={() => setMiniDetailOrder(ord)}
                          title={`Click to view info for ${ord.orderNumber} - ${ord.styleCode}`}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-blue-50/80 hover:bg-blue-100 border border-blue-200/70 text-blue-900 shadow-2xs text-[10px] transition-all hover:scale-[1.02] cursor-pointer text-left"
                        >
                          <span className="font-black text-slate-800 uppercase tracking-tight truncate max-w-[105px]">
                            {ord.orderNumber || ord.styleCode}
                          </span>
                          <span className="text-slate-500 font-semibold text-[9px]">
                            {(ord.quantity || 0).toLocaleString()} pcs
                          </span>
                          {lineBadge && (
                            <span className="bg-white/90 border border-blue-200 text-blue-700 text-[8px] font-black px-1 py-0.2 rounded leading-none">
                              {lineBadge}
                            </span>
                          )}
                        </button>
                      );
                    };

                    return (
                      <div className="relative group space-y-2">
                        {/* Absolute indicator node */}
                        <span className="absolute -left-[21px] top-1 h-3 w-3 rounded-full border-2 bg-white flex items-center justify-center shrink-0 transition-all bg-blue-500 border-blue-200 text-blue-500">
                          <span className="h-1 w-1 rounded-full bg-current" />
                        </span>

                        <div className="flex flex-col space-y-0.5">
                          <div className="flex items-center justify-between">
                            <span className="text-[10px] font-black text-slate-800 uppercase tracking-tight">
                              {langMode === 'id' ? 'Tahap Cutting' : 'Cutting Stage'}
                            </span>
                            <span className="text-[8px] font-black px-1.5 py-0.5 rounded-md leading-none bg-blue-50 text-blue-700">
                              {cuttingOrders.length} {langMode === 'id' ? 'Order' : (cuttingOrders.length === 1 ? 'Order' : 'Orders')}
                            </span>
                          </div>
                          <div className="flex items-baseline justify-between text-[9px] text-slate-500 font-bold">
                            <span>Volume: {cuttingQty.toLocaleString()} pcs</span>
                          </div>

                          {/* Micro-meter for cutting */}
                          <div className="h-1 w-full bg-slate-100 rounded-full overflow-hidden mt-1">
                            <div 
                              className="h-full rounded-full transition-all duration-300 bg-blue-500"
                              style={{ width: `${totalTargetQty > 0 ? (cuttingQty / totalTargetQty) * 100 : 0}%` }}
                            />
                          </div>
                        </div>

                        {/* Cutting Order Pills - Split Mode by default */}
                        {cuttingOrders.length === 0 ? (
                          <div className="pt-1">
                            <span className="text-[9px] text-slate-400 italic py-1 block">
                              {langMode === 'id' ? 'Tidak ada order di Cutting' : 'No orders in Cutting'}
                            </span>
                          </div>
                        ) : (
                          <div className="space-y-2 pt-1">
                            {/* Line 1 Sub-Group */}
                            {l1Orders.length > 0 && (
                              <div className="bg-blue-50/30 rounded-xl p-1.5 border border-blue-100/80 space-y-1">
                                <div className="flex items-center justify-between px-1">
                                  <span className="flex items-center gap-1 text-[8.5px] font-black text-blue-900 uppercase tracking-tight">
                                    <span className="w-1.5 h-1.5 rounded-full bg-blue-600" />
                                    Line 1
                                  </span>
                                  <span className="text-[7.5px] font-bold text-blue-700 font-mono">
                                    {l1Orders.length} {l1Orders.length === 1 ? 'Order' : 'Orders'} • {l1Qty.toLocaleString()} pcs
                                  </span>
                                </div>
                                <div className="flex flex-wrap gap-1.5">
                                  {l1Orders.map(renderPill)}
                                </div>
                              </div>
                            )}

                            {/* Line 2 Sub-Group */}
                            {l2Orders.length > 0 && (
                              <div className="bg-indigo-50/30 rounded-xl p-1.5 border border-indigo-100/80 space-y-1">
                                <div className="flex items-center justify-between px-1">
                                  <span className="flex items-center gap-1 text-[8.5px] font-black text-indigo-900 uppercase tracking-tight">
                                    <span className="w-1.5 h-1.5 rounded-full bg-indigo-600" />
                                    Line 2
                                  </span>
                                  <span className="text-[7.5px] font-bold text-indigo-700 font-mono">
                                    {l2Orders.length} {l2Orders.length === 1 ? 'Order' : 'Orders'} • {l2Qty.toLocaleString()} pcs
                                  </span>
                                </div>
                                <div className="flex flex-wrap gap-1.5">
                                  {l2Orders.map(renderPill)}
                                </div>
                              </div>
                            )}

                            {/* Line 3 Sub-Group */}
                            {l3Orders.length > 0 && (
                              <div className="bg-amber-50/40 rounded-xl p-1.5 border border-amber-100/80 space-y-1">
                                <div className="flex items-center justify-between px-1">
                                  <span className="flex items-center gap-1 text-[8.5px] font-black text-amber-900 uppercase tracking-tight">
                                    <span className="w-1.5 h-1.5 rounded-full bg-amber-600" />
                                    Line 3
                                  </span>
                                  <span className="text-[7.5px] font-bold text-amber-700 font-mono">
                                    {l3Orders.length} {l3Orders.length === 1 ? 'Order' : 'Orders'} • {l3Qty.toLocaleString()} pcs
                                  </span>
                                </div>
                                <div className="flex flex-wrap gap-1.5">
                                  {l3Orders.map(renderPill)}
                                </div>
                              </div>
                            )}

                            {/* Other Lines Sub-Group */}
                            {otherOrders.length > 0 && (
                              <div className="bg-slate-50/60 rounded-xl p-1.5 border border-slate-200/80 space-y-1">
                                <div className="flex items-center justify-between px-1">
                                  <span className="flex items-center gap-1 text-[8.5px] font-black text-slate-700 uppercase tracking-tight">
                                    <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
                                    {langMode === 'id' ? 'Line Lain' : 'Other'}
                                  </span>
                                  <span className="text-[7.5px] font-bold text-slate-600 font-mono">
                                    {otherOrders.length} {otherOrders.length === 1 ? 'Order' : 'Orders'} • {otherQty.toLocaleString()} pcs
                                  </span>
                                </div>
                                <div className="flex flex-wrap gap-1.5">
                                  {otherOrders.map(renderPill)}
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  {/* --- SEWING STAGE --- */}
                  {(() => {
                    const sewingOrders = orders.filter(o => {
                      const s = (o.status || '').toLowerCase();
                      return s === 'sewing' || s.includes('sew');
                    });
                    const sewingQty = sewingOrders.reduce((sum, o) => sum + (o.quantity || 0), 0);

                    // Group by Line: default split
                    const l1Orders = sewingOrders.filter(o => (o.line || '').toLowerCase().includes('1'));
                    const l2Orders = sewingOrders.filter(o => (o.line || '').toLowerCase().includes('2'));
                    const l3Orders = sewingOrders.filter(o => (o.line || '').toLowerCase().includes('3'));
                    const otherOrders = sewingOrders.filter(o => {
                      const l = (o.line || '').toLowerCase();
                      return !l.includes('1') && !l.includes('2') && !l.includes('3');
                    });

                    const l1Qty = l1Orders.reduce((sum, o) => sum + (o.quantity || 0), 0);
                    const l2Qty = l2Orders.reduce((sum, o) => sum + (o.quantity || 0), 0);
                    const l3Qty = l3Orders.reduce((sum, o) => sum + (o.quantity || 0), 0);
                    const otherQty = otherOrders.reduce((sum, o) => sum + (o.quantity || 0), 0);

                    const renderPill = (ord: ProductionOrder) => {
                      const lineMatch = (ord.line || '').match(/\d+/);
                      const lineBadge = lineMatch ? `L${lineMatch[0]}` : ord.line;

                      return (
                        <button
                          key={ord.id}
                          type="button"
                          onClick={() => setMiniDetailOrder(ord)}
                          title={`Click to view info for ${ord.orderNumber} - ${ord.styleCode}`}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-amber-50/80 hover:bg-amber-100 border border-amber-200/70 text-amber-900 shadow-2xs text-[10px] transition-all hover:scale-[1.02] cursor-pointer text-left"
                        >
                          <span className="font-black text-slate-800 uppercase tracking-tight truncate max-w-[105px]">
                            {ord.orderNumber || ord.styleCode}
                          </span>
                          <span className="text-slate-500 font-semibold text-[9px]">
                            {(ord.quantity || 0).toLocaleString()} pcs
                          </span>
                          {lineBadge && (
                            <span className="bg-white/90 border border-amber-200 text-amber-700 text-[8px] font-black px-1 py-0.2 rounded leading-none">
                              {lineBadge}
                            </span>
                          )}
                        </button>
                      );
                    };

                    return (
                      <div className="relative group space-y-2">
                        {/* Absolute indicator node */}
                        <span className="absolute -left-[21px] top-1 h-3 w-3 rounded-full border-2 bg-white flex items-center justify-center shrink-0 transition-all bg-orange-500 border-orange-200 text-orange-500">
                          <span className="h-1 w-1 rounded-full bg-current" />
                        </span>

                        <div className="flex flex-col space-y-0.5">
                          <div className="flex items-center justify-between">
                            <span className="text-[10px] font-black text-slate-800 uppercase tracking-tight">
                              {langMode === 'id' ? 'Tahap Sewing' : 'Sewing Stage'}
                            </span>
                            <span className="text-[8px] font-black px-1.5 py-0.5 rounded-md leading-none bg-orange-50 text-orange-700">
                              {sewingOrders.length} {langMode === 'id' ? 'Order' : (sewingOrders.length === 1 ? 'Order' : 'Orders')}
                            </span>
                          </div>
                          <div className="flex items-baseline justify-between text-[9px] text-slate-500 font-bold">
                            <span>Volume: {sewingQty.toLocaleString()} pcs</span>
                          </div>

                          {/* Micro-meter for sewing */}
                          <div className="h-1 w-full bg-slate-100 rounded-full overflow-hidden mt-1">
                            <div 
                              className="h-full rounded-full transition-all duration-300 bg-orange-500"
                              style={{ width: `${totalTargetQty > 0 ? (sewingQty / totalTargetQty) * 100 : 0}%` }}
                            />
                          </div>
                        </div>

                        {/* Sewing Order Pills - Split Mode by default */}
                        {sewingOrders.length === 0 ? (
                          <div className="pt-1">
                            <span className="text-[9px] text-slate-400 italic py-1 block">
                              {langMode === 'id' ? 'Tidak ada order di Sewing' : 'No orders in Sewing'}
                            </span>
                          </div>
                        ) : (
                          <div className="space-y-2 pt-1">
                            {/* Line 1 Sub-Group */}
                            {l1Orders.length > 0 && (
                              <div className="bg-amber-50/40 rounded-xl p-1.5 border border-amber-100/90 space-y-1">
                                <div className="flex items-center justify-between px-1">
                                  <span className="flex items-center gap-1 text-[8.5px] font-black text-amber-900 uppercase tracking-tight">
                                    <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                                    Line 1
                                  </span>
                                  <span className="text-[7.5px] font-bold text-amber-700 font-mono">
                                    {l1Orders.length} {l1Orders.length === 1 ? 'Order' : 'Orders'} • {l1Qty.toLocaleString()} pcs
                                  </span>
                                </div>
                                <div className="flex flex-wrap gap-1.5">
                                  {l1Orders.map(renderPill)}
                                </div>
                              </div>
                            )}

                            {/* Line 2 Sub-Group */}
                            {l2Orders.length > 0 && (
                              <div className="bg-orange-50/40 rounded-xl p-1.5 border border-orange-100/90 space-y-1">
                                <div className="flex items-center justify-between px-1">
                                  <span className="flex items-center gap-1 text-[8.5px] font-black text-orange-900 uppercase tracking-tight">
                                    <span className="w-1.5 h-1.5 rounded-full bg-orange-500" />
                                    Line 2
                                  </span>
                                  <span className="text-[7.5px] font-bold text-orange-700 font-mono">
                                    {l2Orders.length} {l2Orders.length === 1 ? 'Order' : 'Orders'} • {l2Qty.toLocaleString()} pcs
                                  </span>
                                </div>
                                <div className="flex flex-wrap gap-1.5">
                                  {l2Orders.map(renderPill)}
                                </div>
                              </div>
                            )}

                            {/* Line 3 Sub-Group */}
                            {l3Orders.length > 0 && (
                              <div className="bg-teal-50/40 rounded-xl p-1.5 border border-teal-100/90 space-y-1">
                                <div className="flex items-center justify-between px-1">
                                  <span className="flex items-center gap-1 text-[8.5px] font-black text-teal-900 uppercase tracking-tight">
                                    <span className="w-1.5 h-1.5 rounded-full bg-teal-500" />
                                    Line 3
                                  </span>
                                  <span className="text-[7.5px] font-bold text-teal-700 font-mono">
                                    {l3Orders.length} {l3Orders.length === 1 ? 'Order' : 'Orders'} • {l3Qty.toLocaleString()} pcs
                                  </span>
                                </div>
                                <div className="flex flex-wrap gap-1.5">
                                  {l3Orders.map(renderPill)}
                                </div>
                              </div>
                            )}

                            {/* Other Lines Sub-Group */}
                            {otherOrders.length > 0 && (
                              <div className="bg-slate-50/60 rounded-xl p-1.5 border border-slate-200/80 space-y-1">
                                <div className="flex items-center justify-between px-1">
                                  <span className="flex items-center gap-1 text-[8.5px] font-black text-slate-700 uppercase tracking-tight">
                                    <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
                                    {langMode === 'id' ? 'Line Lain' : 'Other'}
                                  </span>
                                  <span className="text-[7.5px] font-bold text-slate-600 font-mono">
                                    {otherOrders.length} {otherOrders.length === 1 ? 'Order' : 'Orders'} • {otherQty.toLocaleString()} pcs
                                  </span>
                                </div>
                                <div className="flex flex-wrap gap-1.5">
                                  {otherOrders.map(renderPill)}
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>
              </div>

              {/* Live Order Movement Events Feed */}
              <div className="flex-1 flex flex-col min-h-0">
                <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-100 shrink-0">
                  <span className="text-[8px] font-black uppercase text-slate-400 tracking-wider">{langMode === 'id' ? 'Log Pergerakan Order' : 'Order Movement Log'}</span>
                  <span className="text-[8px] font-bold text-slate-400 font-mono">{langMode === 'id' ? 'Pembaruan Terkini' : 'Recent Moves'}</span>
                </div>

                <div className="flex-1 overflow-y-auto space-y-2.5 pr-0.5 no-scrollbar min-h-0">
                  {milestoneEvents.length === 0 ? (
                    <p className="text-slate-400 italic text-center py-6 text-[9px]">{langMode === 'id' ? 'Belum ada pergerakan order terbaru' : 'No recent order movements'}</p>
                  ) : (
                    milestoneEvents.map((evt) => {
                      // Format date & time
                      const date = new Date(evt.timestamp);
                      const isValidDate = !Number.isNaN(date.getTime());
                      const dateStr = isValidDate
                        ? date.toLocaleDateString('en-GB', {
                            day: '2-digit',
                            month: 'short',
                            ...(date.getFullYear() !== new Date().getFullYear() ? { year: '2-digit' } : {}),
                          })
                        : '';
                      const timeStr = isValidDate
                        ? date.toLocaleTimeString('en-US', { hour12: false, hour: '2-digit', minute: '2-digit' })
                        : '';
                      const timestampLabel = [dateStr, timeStr].filter(Boolean).join(' · ') || evt.timestamp;
                      
                      const toNorm = (evt.toStatus || '').toLowerCase();
                      const toPillClass = toNorm.includes('finish') || toNorm.includes('good') || toNorm.includes('fg')
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        : toNorm.includes('sew')
                          ? 'bg-orange-50 text-orange-700 border border-orange-200'
                          : toNorm.includes('cut')
                            ? 'bg-blue-50 text-blue-700 border border-blue-200'
                            : 'bg-slate-100 text-slate-700 border border-slate-200';
                      
                      return (
                        <div 
                          key={evt.id} 
                          className="p-2.5 bg-slate-50/70 border border-slate-200/60 rounded-xl flex flex-col space-y-1.5 select-none"
                        >
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="text-[9px] font-extrabold text-indigo-600 bg-indigo-50/50 border border-indigo-100/30 px-1.5 py-0.2 rounded-md font-mono leading-none truncate">
                              {evt.orderNumber}
                            </span>
                            <span
                              title={isValidDate ? date.toLocaleString() : evt.timestamp}
                              className="text-[8px] text-slate-400 font-bold font-mono whitespace-nowrap shrink-0"
                            >
                              {timestampLabel}
                            </span>
                          </div>

                          <div className="text-[10px] font-bold text-slate-700 flex items-center flex-wrap gap-x-1.5 gap-y-0.5">
                            <span className="text-slate-400 text-[9px] truncate max-w-[80px]">{evt.styleCode}</span>
                            <span className="text-slate-500 text-[8.5px] font-medium">{evt.fromStatus}</span>
                            <span className="text-slate-300 font-medium">➔</span>
                            <span className={`px-1.5 py-0.2 rounded-md text-[8px] font-extrabold uppercase tracking-wide leading-none ${toPillClass}`}>
                              {evt.toStatus}
                            </span>
                          </div>
                          
                          {evt.notes && evt.notes !== "Auto-logged on schedule sync" && (
                            <p className="text-[8px] text-slate-500 italic truncate pl-1 border-l border-slate-200 leading-tight">
                              "{evt.notes}"
                            </p>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </div>

          </aside>
        )}
      </main>

      {/* FOOTER credit and specs */}
      <footer className="bg-white border-t border-slate-200 mt-auto py-5 text-center text-[10px] text-slate-500 font-semibold">
        <div className="max-w-[1650px] mx-auto px-5 lg:px-8 flex flex-col md:flex-row md:items-center md:justify-between gap-2 uppercase tracking-wide">
          <span>ISA Schedule Monitoring Dashboard - Bento Enterprise Edition • © Resa Saptahanura</span>
          <span className="text-slate-400">Simulated Local Storage Database active</span>
        </div>
      </footer>

      {/* MODALS RENDER PANEL */}
      <ErrorBoundary fallbackTitle="Modal Failed to Open">
        <React.Suspense fallback={null}>
          {isDailyTodayReportOpen && (
            <DailyTodayReportModal
              isOpen={isDailyTodayReportOpen}
              onClose={() => setIsDailyTodayReportOpen(false)}
              orders={orders}
              processes={processes}
              offDays={offDays}
              ovtDays={ovtDays}
              activeBoardName={boards.find(b => b.id === activeBoardId)?.name || 'Production Workspace'}
              selectedLineFilter={selectedLineFilter}
              langMode={langMode}
              modelLeadTimes={modelLeadTimes}
              modelCatalogue={modelCatalogue}
            />
          )}

          {isStylizedReportOpen && (
            <StylizedReportModal
              isOpen={isStylizedReportOpen}
              onClose={() => setIsStylizedReportOpen(false)}
              orders={ordersForReports}
              processes={processes}
              offDays={offDays}
              ovtDays={ovtDays}
              activeBoardName={boards.find(b => b.id === activeBoardId)?.name || 'Production Workspace'}
              selectedMonthName={selectedMonthName}
              selectedLineFilter={selectedLineFilter}
              selectedMonthFilter={selectedMonthFilter}
              langMode={langMode}
              modelLeadTimes={modelLeadTimes}
              modelCatalogue={modelCatalogue}
            />
          )}

          {isStylizedCalendarReportOpen && (
            <StylizedCalendarReportModal
              isOpen={isStylizedCalendarReportOpen}
              onClose={() => setIsStylizedCalendarReportOpen(false)}
              orders={ordersForReports}
              processes={processes}
              offDays={offDays}
              ovtDays={ovtDays}
              activeBoardName={boards.find(b => b.id === activeBoardId)?.name || 'Production Workspace'}
              selectedMonthFilter={exportMonthFilter}
              selectedLineFilter={exportLineFilter}
              onUpdateOrder={handleCreateOrUpdateOrder}
              onDeleteOrder={handleDeleteOrder}
              isReadOnly={isReadOnly}
              langMode={langMode}
              modelCatalogue={modelCatalogue}
              modelLeadTimes={modelLeadTimes}
              availableMonths={displayedMonths.map(m => m.id)}
            />
          )}

          {isPlannedVsActualQtyReportOpen && (
            <PlannedVsActualQtyReportModal
              isOpen={isPlannedVsActualQtyReportOpen}
              onClose={() => setIsPlannedVsActualQtyReportOpen(false)}
              orders={ordersForReports}
              processes={processes}
              modelCatalogue={modelCatalogue}
              activeBoardName={boards.find(b => b.id === activeBoardId)?.name || 'Production Workspace'}
              selectedMonthFilter={exportMonthFilter}
              selectedLineFilter={exportLineFilter}
              langMode={langMode}
              initialSubmenu={salesOrderInitialSubmenu}
            />
          )}

          {isAnalysisReportOpen && (
            <AnalysisReportModal
              isOpen={isAnalysisReportOpen}
              onClose={() => setIsAnalysisReportOpen(false)}
              orders={ordersForReports}
              processes={processes}
              offDays={offDays}
              ovtDays={ovtDays}
              activeBoardName={boards.find(b => b.id === activeBoardId)?.name || 'Production Workspace'}
              selectedMonthFilter={exportMonthFilter}
              selectedLineFilter={exportLineFilter}
              langMode={langMode}
              ovtConfigs={ovtConfigs}
              modelLeadTimes={modelLeadTimes}
              modelCatalogue={modelCatalogue}
            />
          )}

          {isLinePerformanceReportOpen && (
            <LinePerformanceReportModal
              isOpen={isLinePerformanceReportOpen}
              onClose={() => setIsLinePerformanceReportOpen(false)}
              orders={ordersForReports}
              processes={processes}
              offDays={offDays}
              ovtDays={ovtDays}
              activeBoardName={boards.find(b => b.id === activeBoardId)?.name || 'Production Workspace'}
              selectedMonthFilter={exportMonthFilter !== 'All' ? exportMonthFilter : selectedMonthFilter}
              selectedLineFilter={exportLineFilter !== 'All' ? exportLineFilter : selectedLineFilter}
              modelLeadTimes={modelLeadTimes}
              modelCatalogue={modelCatalogue}
            />
          )}

          {isAnnualReportOpen && (
            <AnnualReportModal
              isOpen={isAnnualReportOpen}
              onClose={() => setIsAnnualReportOpen(false)}
              orders={ordersForReports}
              offDays={offDays}
              ovtDays={ovtDays}
              modelLeadTimes={modelLeadTimes}
              modelCatalogue={modelCatalogue}
              langMode={langMode}
            />
          )}

          {isImportOpen && (
            <ImportDialog
              onImportComplete={handleImportComplete}
              onClose={() => setIsImportOpen(false)}
              existingOrders={orders}
              processes={processes}
              offDays={offDays}
              ovtDays={ovtDays}
              ovtConfigs={ovtConfigs}
              modelLeadTimes={modelLeadTimes}
              modelCatalogue={modelCatalogue}
              defaultMonth={selectedMonthFilter !== 'All' ? selectedMonthFilter : formatLocalDate(new Date()).substring(0, 7)}
              defaultLine={selectedLineFilter !== 'All' ? selectedLineFilter : 'Line 1'}
            />
          )}

          {isModelLeadTimeOpen && (
            <ModelLeadTimeModal
              isOpen={isModelLeadTimeOpen}
              onClose={() => setIsModelLeadTimeOpen(false)}
              orders={orders}
              modelLeadTimes={modelLeadTimes}
              modelCatalogue={modelCatalogue}
              onSaveModelLeadTimes={handleSaveModelLeadTimes}
              isReadOnly={isReadOnly}
            />
          )}

          {miniDetailOrder && (
            <OrderMiniDetailModal
              order={miniDetailOrder}
              onClose={() => setMiniDetailOrder(null)}
              offDays={offDays}
              ovtDays={ovtDays}
              ovtConfigs={ovtConfigs}
              modelLeadTimes={modelLeadTimes}
              modelCatalogue={modelCatalogue}
              onJumpToKanban={(ord) => {
                setMiniDetailOrder(null);
                handleJumpToOrderFromDashboard(ord);
              }}
              onEditOrder={!isReadOnly ? (ord) => {
                setMiniDetailOrder(null);
                setEditingOrder(ord);
              } : undefined}
            />
          )}

          {isGlobalSearchOpen && (
            <GlobalOrderSearchModal
              isOpen={isGlobalSearchOpen}
              onClose={() => setIsGlobalSearchOpen(false)}
              orders={ordersForReports}
              processes={processes}
              modelLeadTimes={modelLeadTimes}
              modelCatalogue={modelCatalogue}
              isReadOnly={isReadOnly}
              onInspectOrder={(ord) => setMiniDetailOrder(ord)}
              onJumpToKanban={handleJumpToOrderFromDashboard}
              onEditOrder={!isReadOnly ? (ord) => setEditingOrder(ord) : undefined}
            />
          )}

          {editingOrder !== undefined && (
            <OrderFormModal
              order={editingOrder}
              processes={processes}
              onSave={handleCreateOrUpdateOrder}
              onDelete={handleDeleteOrder}
              onDuplicate={handleDuplicateOrder}
              onClose={() => setEditingOrder(undefined)}
              isReadOnly={isReadOnly}
              isAdmin={currentUserProfile?.role === 'admin'}
              offDays={offDays}
              ovtDays={ovtDays}
              modelLeadTimes={modelLeadTimes}
              modelCatalogue={modelCatalogue}
              orders={orders}
              onImportFromExcel={() => {
                setEditingOrder(undefined);
                setIsImportOpen(true);
              }}
            />
          )}

          {isCheckpointOpen && (
            <CheckpointModal
              checkpoints={checkpoints}
              currentOrders={orders}
              currentProcesses={processes}
              backupsLoaded={backupsLoaded}
              isLoadingBackups={backupsLoading}
              loadError={backupsLoadError}
              cloudSchemaVersion={cloudSchemaVersion}
              legacyCheckpointCount={legacyCheckpointCount}
              isMigrating={isMigratingBackups}
              isPruning={isPruningBackups}
              isReadOnly={isReadOnly}
              onRetryLoad={loadBackupsIntoState}
              onDownloadRawBackup={handleDownloadRawBoardBackup}
              onRunMigration={handleRunCheckpointsMigration}
              onPruneBackups={handlePruneOldBackups}
              onSaveCheckpoint={handleSaveCheckpoint}
              onRestoreCheckpoint={(cpId) => {
                handleRestoreCheckpoint(cpId);
                setIsCheckpointOpen(false);
              }}
              onDeleteCheckpoint={handleDeleteCheckpoint}
              onImportCheckpoints={handleImportCheckpoints}
              onTriggerDailyAutoBackup={handleTriggerDailyAutoBackupNow}
              onClose={() => setIsCheckpointOpen(false)}
            />
          )}

          {isDeletedOrdersModalOpen && (
            <DeletedOrdersModal
              isOpen={isDeletedOrdersModalOpen}
              deletedOrders={deletedOrders}
              currentOrders={orders}
              isReadOnly={isReadOnly}
              onRestoreOrder={handleRestoreDeletedOrder}
              onRemoveLogEntry={handleRemoveDeletedOrderLog}
              onClearAllLogs={handleClearDeletedOrderLogs}
              onClose={() => setIsDeletedOrdersModalOpen(false)}
            />
          )}

          <UpdateLogModal
            isOpen={isUpdateLogOpen}
            onClose={() => setIsUpdateLogOpen(false)}
          />

          <CloudSyncModal
            isOpen={isSyncModalOpen}
            onClose={() => setIsSyncModalOpen(false)}
            isQuotaExceeded={isQuotaExceeded}
            isTestingConnection={isTestingConnection}
            onSyncToCloud={handleSyncLocalToCloud}
            onPurgeSecondaryBoards={handlePurgeSecondaryBoards}
            onExportExcel={() => exportOrdersToExcel(filteredExportOrders, processes, offDays, ovtDays)}
            onOpenWriteLogs={() => setIsWriteLogModalOpen(true)}
            orders={orders}
            boards={boards}
            activeBoardId={activeBoardId}
            isReadOnly={isReadOnly}
          />

          {!isReadOnly && (
            <FirebaseWriteLogModal
              isOpen={isWriteLogModalOpen}
              onClose={() => setIsWriteLogModalOpen(false)}
              onOpenCheckpoints={() => {
                setIsWriteLogModalOpen(false);
                setIsCheckpointOpen(true);
              }}
              onOpenImport={() => {
                setIsWriteLogModalOpen(false);
                setIsImportOpen(true);
              }}
              onInspectCurrentSizes={(): Step0BoardBreakdown => {
                const cur = latestBoardDataRef.current;
                const payload: Record<string, any> = {
                  id: 'default',
                  name: cur.boardName || 'Main Board',
                  orderCount: (cur.orders || []).length,
                  ordersCompressed: LZString.compressToBase64(JSON.stringify(cur.orders || [])),
                  dailyConclusionsCompressed: Object.keys(cur.dailyConclusions || {}).length > 0 ? LZString.compressToBase64(JSON.stringify(cur.dailyConclusions || {})) : null,
                  deletedOrdersCompressed: (cur.deletedOrders || []).length > 0 ? LZString.compressToBase64(JSON.stringify(cur.deletedOrders || [])) : null,
                  modelCatalogueCompressed: (cur.modelCatalogue || []).length > 0 ? LZString.compressToBase64(JSON.stringify(cur.modelCatalogue || [])) : null,
                  materialListCompressed: LZString.compressToBase64(JSON.stringify(cur.materialList || [])),
                  pantoneOverridesCompressed: LZString.compressToBase64(JSON.stringify(cur.pantoneOverrides || {})),
                  offDaysCompressed: (cur.offDays || []).length > 0 ? LZString.compressToBase64(JSON.stringify(cur.offDays || [])) : null,
                  ovtDaysCompressed: (cur.ovtDays || []).length > 0 ? LZString.compressToBase64(JSON.stringify(cur.ovtDays || [])) : null,
                  ovtConfigsCompressed: Object.keys(cur.ovtConfigs || {}).length > 0 ? LZString.compressToBase64(JSON.stringify(cur.ovtConfigs || {})) : null,
                  modelLeadTimesCompressed: Object.keys(cur.modelLeadTimes || {}).length > 0 ? LZString.compressToBase64(JSON.stringify(cur.modelLeadTimes || {})) : null,
                  dashboardRemarksMapCompressed: Object.keys(cur.dashboardRemarksMap || {}).length > 0 ? LZString.compressToBase64(JSON.stringify(cur.dashboardRemarksMap || {})) : null,
                  processes: cur.processes || [],
                  archiveMonthCounts: cur.archiveMonthCounts || {},
                  archivedOrderIds: archivedIdsRef.current,
                  schemaVersion: SUPPORTED_BOARD_SCHEMA_VERSION,
                };
                return computeStep0BoardBreakdown(payload, []);
              }}
            />
          )}

          {isUserManagementOpen && (
            <UserManagementModal
              isOpen={isUserManagementOpen}
              onClose={() => setIsUserManagementOpen(false)}
              currentUserId={currentUser?.uid || ''}
            />
          )}

          {isTelegramModalOpen && !isReadOnly && (
            <TelegramBridgeModal
              isOpen={isTelegramModalOpen}
              onClose={() => setIsTelegramModalOpen(false)}
              status={telegramBridge.status}
              isLoadingStatus={telegramBridge.isLoadingStatus}
              onRefreshStatus={telegramBridge.refreshStatus}
              bridgeEnabled={telegramBridge.bridgeEnabled}
              onToggleBridgeEnabled={telegramBridge.setBridgeEnabled}
              autoNotifyOnStageChange={telegramBridge.autoNotifyOnStageChange}
              onToggleAutoNotify={telegramBridge.setAutoNotifyOnStageChange}
              isActiveBridgeTab={telegramBridge.isActiveBridgeTab}
              activeBridgeHolderEmail={telegramBridge.activeBridgeHolderEmail}
              isSendingSummary={telegramBridge.isSendingSummary}
              onSendDailySummary={telegramBridge.sendDailySummaryToTelegram}
            />
          )}

          {isWhatsAppModalOpen && !isReadOnly && (
            <WhatsAppAlertsModal
              isOpen={isWhatsAppModalOpen}
              onClose={() => setIsWhatsAppModalOpen(false)}
              status={whatsAppAlerts.status}
              isLoadingStatus={whatsAppAlerts.isLoadingStatus}
              onRefreshStatus={whatsAppAlerts.refreshStatus}
              bridgeEnabled={whatsAppAlerts.bridgeEnabled}
              onToggleBridgeEnabled={whatsAppAlerts.setBridgeEnabled}
              isActiveBridgeTab={whatsAppAlerts.isActiveBridgeTab}
              activeBridgeHolderEmail={whatsAppAlerts.activeBridgeHolderEmail}
              autoNotifyOnStageChange={whatsAppAlerts.autoNotifyOnStageChange}
              onToggleAutoNotify={whatsAppAlerts.setAutoNotifyOnStageChange}
              onSendDailySummary={whatsAppAlerts.sendDailySummary}
              onSendOverdueAlert={whatsAppAlerts.sendOverdueAlert}
              onSendCustomMessage={whatsAppAlerts.sendCustomMessage}
            />
          )}
        </React.Suspense>
      </ErrorBoundary>

      {/* FLOATING ACTION BAR FOR MASS SELECTIONS */}
      {!isReadOnly && selectedOrderIds.length > 0 && (
        <div id="bulk-actions-floating-bar" className="fixed bottom-6 left-1/2 -translate-x-1/2 bg-slate-900 text-white px-5 py-4 rounded-3xl shadow-2xl flex flex-col md:flex-row md:items-center gap-4 z-40 border border-slate-700 animate-in fade-in slide-in-from-bottom-5 duration-300 max-w-2xl w-[92%]">
          <div className="flex items-center space-x-3 shrink-0">
            <span className="h-6 w-6 rounded-full bg-indigo-600 flex items-center justify-center font-black text-[10px] text-white">
              {selectedOrderIds.length}
            </span>
            <div>
              <span className="font-extrabold text-[11px] block tracking-wide text-slate-100">Mass Purchase Orders Selected</span>
              <span className="text-[9px] text-slate-400 font-bold uppercase tracking-wider">Execute Group Modifications</span>
            </div>
          </div>

          <div className="h-px md:h-8 w-full md:w-px bg-slate-800 shrink-0" />

          {/* Action buttons */}
          <div className="flex items-center flex-wrap gap-2.5">
            {/* Move Status Dropdown */}
            <select
              id="bulk-move-status"
              value=""
              onChange={(e) => {
                if (e.target.value) {
                  handleBulkMoveStatus(e.target.value);
                }
              }}
              className="bg-slate-800 hover:bg-slate-750 text-slate-100 text-[10px] font-extrabold uppercase px-3 py-2 rounded-xl outline-hidden border border-slate-700 cursor-pointer"
            >
              <option value="" disabled>Move Status...</option>
              {processes.map(p => (
                <option key={p} value={p}>{p}</option>
              ))}
            </select>

            {/* Tag Actions Dropdown */}
            <select
              id="bulk-change-tag"
              value=""
              onChange={(e) => {
                if (e.target.value) {
                  handleBulkTagAction(e.target.value);
                }
              }}
              className="bg-slate-800 hover:bg-slate-750 text-slate-100 text-[10px] font-extrabold uppercase px-3 py-2 rounded-xl outline-hidden border border-slate-700 cursor-pointer"
            >
              <option value="" disabled>🏷️ Tag Actions...</option>
              <option value="mark-cant-deliver">🚫 Flag: Can't Deliver</option>
              <option value="clear-cant-deliver">✓ Clear: Can't Deliver</option>
              <option value="mark-deliv-next-month">📦 Flag: Delivered Next Month</option>
              <option value="clear-deliv-next-month">✓ Clear: Delivered Next Month</option>
              <option value="add-Bordir">➕ Add Tag: Bordir</option>
              <option value="add-Payet">➕ Add Tag: Payet</option>
              <option value="add-CMT">➕ Add Tag: CMT (Pre-Cut)</option>
              <option value="toggle-Bordir">⇄ Toggle: Bordir</option>
              <option value="toggle-Payet">⇄ Toggle: Payet</option>
              <option value="toggle-CMT">⇄ Toggle: CMT (Pre-Cut)</option>
              <option value="remove-all">✕ Clear All Tags</option>
            </select>

            {/* Mass Duplicate */}
            <button
              id="bulk-duplicate-btn"
              onClick={handleBulkDuplicate}
              className="flex items-center space-x-1.5 px-3 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold text-[10px] uppercase rounded-xl transition-all cursor-pointer shadow-3xs"
              title="Duplicate selected orders"
            >
              <Copy size={12} className="stroke-[2.5]" />
              <span>Duplicate ({selectedOrderIds.length})</span>
            </button>

            {/* Mass Deletion */}
            <button
              id="bulk-delete-btn"
              onClick={handleBulkDelete}
              className="flex items-center space-x-1.5 px-3 py-2 bg-rose-600 hover:bg-rose-700 text-white font-extrabold text-[10px] uppercase rounded-xl transition-all cursor-pointer shadow-3xs"
            >
              <Trash2 size={12} className="stroke-[2.5]" />
              <span>Delete</span>
            </button>

            {/* Clear selection */}
            <button
              id="bulk-clear-btn"
              onClick={() => setSelectedOrderIds([])}
              className="px-3 py-2 text-slate-400 hover:text-white font-extrabold text-[10px] uppercase hover:bg-slate-800 rounded-xl transition-all cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* FLOATING TOAST NOTIFICATION */}
      {toastMessage && (
        <div id="share-toast" className="fixed bottom-6 right-6 bg-slate-900 border border-slate-700 text-white px-5 py-3.5 rounded-2xl shadow-2xl flex items-center space-x-3 z-50 animate-in fade-in slide-in-from-bottom-5 duration-300">
          <div className="h-5 w-5 bg-indigo-600 rounded-full flex items-center justify-center shrink-0">
            <svg className="h-2.5 w-2.5 text-white" fill="none" stroke="currentColor" strokeWidth="3" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
            </svg>
          </div>
          <span className="text-[11px] font-extrabold tracking-wide text-slate-100">{toastMessage}</span>
        </div>
      )}
      {pendingConfirm && (
        <ConfirmDialog
          isOpen={true}
          title={pendingConfirm.title}
          message={pendingConfirm.message}
          confirmLabel={pendingConfirm.confirmLabel}
          variant={pendingConfirm.variant}
          onConfirm={pendingConfirm.onConfirm}
          onCancel={() => setPendingConfirm(null)}
        />
      )}
    </div>
  );
}
