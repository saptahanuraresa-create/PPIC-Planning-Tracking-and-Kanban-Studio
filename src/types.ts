export type ProductionStatus = string;

export interface ModelLeadTimeSetting {
  cuttingLeadDays: number; // default: 3 working days before Sewing (or custom cut-to-sew lead time)
  sewingLeadDays: number; // default: 2 working days before FG
  notes?: string;
  excludedMonths?: string[]; // Months where this custom exception does NOT apply (e.g. ["2026-07"])
  tags?: string[]; // Model-level tags (e.g. ['Bordir', 'Payet', '50%']) automatically applied to all matching orders
}

export type ModelLeadTimesMap = Record<string, ModelLeadTimeSetting>;

export type BOMCategory = 'fabric' | 'lining' | 'interlining' | 'thread' | 'zipper' | 'button' | 'label' | 'packaging' | 'other';

export interface BOMItem {
  id: string;
  category: BOMCategory | string;
  itemCode?: string;
  name: string;
  specification?: string;
  spec?: string; // alias for specification in mock/historical data
  supplier?: string;
  consumption: number;
  unit: string;
  unitPrice?: number;
  unitCost?: number; // alias for unitPrice in mock/historical data
  subtotalCost?: number;
  notes?: string;
}

export interface MaterialItem {
  id: string;
  code?: string;
  name: string;
  category: BOMCategory | string;
  specification?: string;
  color?: string;
  supplier?: string;
  unit: string;
  unitPrice?: number;
  notes?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface ModelCatalogueItem {
  id: string;
  name: string;
  aliases?: string[]; // Previous names preserved across renames so archived orders still resolve to this model
  targetQty: number;
  price?: number; // Standard unit price (e.g. per piece in currency)
  colors?: string[]; // Model colors extracted from orders (separated by comma in Kanban)
  description?: string;
  standardCuttingLeadDays?: number;
  standardSewingLeadDays?: number;
  tags?: string[]; // Model-level tags (e.g. ['Bordir', 'Payet', '50%']) automatically applied to all matching orders
  bom?: BOMItem[]; // Bill of Materials breakdown (fabrics, trims, packaging)
  createdAt?: string;
  updatedAt?: string;
}

export interface Checkpoint {
  id: string;
  name: string;
  timestamp: string;
  orders: ProductionOrder[];
  processes: string[];
  isAutoDaily?: boolean; // Indicates if this checkpoint is the automated daily backup (Mon-Fri 18:00 UTC+7)
  backupDate?: string; // YYYY-MM-DD in UTC+7
}

export type OvertimeStage = 'cutting' | 'sewing' | 'all';

export interface OvertimeDayConfig {
  date: string;
  stage: OvertimeStage; // 'cutting' | 'sewing' | 'all'
  adjustSchedule: boolean; // whether this overtime recalculates / shifts planned schedule dates
  notes?: string;
}

export type OvertimeConfigsMap = Record<string, OvertimeDayConfig>;

export type ConclusionOverallStatus = 'Healthy' | 'Watch' | 'Critical';
export type ConclusionSeverity = 'good' | 'warn' | 'risk';

export interface DailyConclusionHighlight {
  label: string;
  detail: string;
  severity: ConclusionSeverity;
}

export interface DailyConclusionAction {
  action: string;
  owner: string;
  poRefs: string[];
}

export interface MonthlyLoadBreakdownItem {
  monthId: string;
  totalLots: number;
  totalPcs: number;
  completedLots: number;
  completedPcs: number;
  cuttingLots: number;
  sewingLots: number;
  finishedLots: number;
  cantDeliverLots: number;
}

export interface PreviousDayComparison {
  previousDate: string;
  completedPcsDelta: number;
  completionPctDelta: number;
  overdueLotsDelta: number;
  cuttingLotsDelta: number;
  sewingLotsDelta: number;
}

export interface DailyConclusionMetricsSnapshot {
  date: string;
  monthId: string;
  dayStatus: string;
  remainingWorkdaysInMonth: number;
  totalWorkdaysInMonth?: number;
  elapsedWorkdaysInMonth?: number;
  actualDailyPacePcs?: number;
  requiredDailyPacePcs?: number;
  expectedPctByWorkdays?: number;
  paceDeltaPct?: number;
  activeLots: number;
  activePcs: number;
  completedLots: number;
  completedPcs: number;
  completionPctPcs: number;
  overdueCount: number;
  overduePcs: number;
  dueTodayOrTomorrowCount: number;
  nearDueBottleneckCount: number;
  cuttingLots: number;
  cuttingPcs: number;
  sewingLots: number;
  sewingPcs: number;
  cantDeliverCount: number;
  futureScheduledLots?: number;
  futureScheduledPcs?: number;
  priorMonthCarryoverLots?: number;
  previousDayComparison?: PreviousDayComparison;
  monthlyLoadBreakdown?: MonthlyLoadBreakdownItem[];
  lineSummary: {
    line: string;
    lots: number;
    pcs: number;
    completedPcs: number;
    overdueCount: number;
  }[];
}

export interface DailyConclusionRecord {
  date: string; // YYYY-MM-DD
  generatedAt: string;
  langMode: 'en' | 'id';
  overallStatus: ConclusionOverallStatus;
  headline: string;
  conciseReport: string;
  keyHighlights: DailyConclusionHighlight[];
  immediateActions: DailyConclusionAction[];
  metrics: DailyConclusionMetricsSnapshot;
  isAutoCheck?: boolean;
  snapshotVersion?: number;
}

export type DailyConclusionsMap = Record<string, DailyConclusionRecord>;

export interface ConclusionChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  createdAt: string;
  modelUsed?: string;
}

export interface PantoneColorSpec {
  name: string;
  code: string;
  hex: string;
  category?: 'Neutrals' | 'Browns' | 'Greens' | 'Blues' | 'Pinks' | 'Yellows' | 'Reds' | 'Purples' | 'Custom';
  isCustom?: boolean;
  replacesCode?: string;
  updatedAt?: string;
}

export interface DeletedOrderRecord {
  recordId: string;
  order: ProductionOrder;
  deletedAt: string;
  deletedByEmail?: string;
  deletedByName?: string;
  source?: 'single' | 'bulk';
  restoredAt?: string;
  restoredBy?: string;
}

export interface Board {
  id: string;
  name: string;
  orders: ProductionOrder[];
  processes: string[];
  ordersCompressed?: string; // High-efficiency LZ-compressed payload to avoid Firestore index explosion
  checkpointsCompressed?: string | null;
  offDaysCompressed?: string | null;
  ovtDaysCompressed?: string | null;
  modelCatalogueCompressed?: string | null;
  materialListCompressed?: string | null;
  pantoneOverridesCompressed?: string | null;
  ovtConfigsCompressed?: string | null;
  modelLeadTimesCompressed?: string | null;
  dashboardRemarksMapCompressed?: string | null;
  dailyConclusionsCompressed?: string | null;
  deletedOrdersCompressed?: string | null;
  orderCount?: number;
  checkpoints?: Checkpoint[];
  offDays?: string[]; // Custom off/non-working days (YYYY-MM-DD)
  ovtDays?: string[]; // Custom overtime/working days (YYYY-MM-DD)
  ovtConfigs?: OvertimeConfigsMap; // Specific overtime settings per date
  modelLeadTimes?: ModelLeadTimesMap; // Custom lead time exceptions per model
  modelCatalogue?: ModelCatalogueItem[]; // Saved model catalogue data with target quantities
  materialList?: MaterialItem[]; // Standalone master material list (fabrics, accessories, etc.)
  pantoneOverrides?: Record<string, PantoneColorSpec>; // Cloud-synced Pantone database additions & overrides
  dashboardRemarksMap?: Record<string, string>;
  dailyConclusions?: DailyConclusionsMap;
  deletedOrders?: DeletedOrderRecord[];
  archiveMonthCounts?: Record<string, number>; // Lightweight order counts per archived month (YYYY-MM), rides along with the normal board load so tab badges never need to fetch full archive data
  schemaVersion?: number;
  updatedAt?: string;
}

export interface SyncLog {
  id: string;
  timestamp: string;
  fileName: string;
  recordCount: number;
  status: 'success' | 'warn' | 'error';
  details: string;
}

export interface StatusHistory {
  timestamp: string;
  fromStatus: ProductionStatus | 'Created';
  toStatus: ProductionStatus;
  notes?: string;
}

export type ProductionTag = 'Bordir' | 'Payet' | '50%' | 'CMT';

export interface ProductionOrder {
  id: string; // Unique ID (e.g., PO001)
  orderNumber: string; // Excel unique key
  styleCode: string; // Style code or item name
  color?: string; // Color of the order / style
  customer: string;
  quantity: number;
  completedQty: number;
  status: ProductionStatus;
  priority?: 'Low' | 'Medium' | 'High';
  tags?: string[]; // Tag system: 'Bordir', 'Payet', '50%'
  dueDate: string;
  originalDueDate?: string;
  cuttingDueDate?: string;
  sewingDueDate?: string;
  actualCuttingStart?: string;
  actualSewingStart?: string;
  actualFGFinishDate?: string;
  fgEtaDate?: string; // Finished Goods ETA (Admin editable override date YYYY-MM-DD)
  startDate: string;
  notes?: string;
  line?: string; // Production Line (e.g., 'Line 1', 'Line 2')
  price?: number; // Optional unit price (IDR) override
  history: StatusHistory[];
  isUnplanned?: boolean;
  isCarryover?: boolean;
  isMissed?: boolean;
  isDeliveredNextMonth?: boolean;
  missedReason?: string;
  isArchived?: boolean;
}

export type UserRole = 'viewer' | 'editor' | 'admin';

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  createdAt: string;
  lastVisitedAt?: string;
  allowedTabs?: string[];
  isReadOnly?: boolean;
  orderTrendExplicitlySet?: boolean;
  fabricUsageExplicitlySet?: boolean;
  conclusionExplicitlySet?: boolean;
}

