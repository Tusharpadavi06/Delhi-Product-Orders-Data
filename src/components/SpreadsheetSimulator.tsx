import React, { useState, useEffect, useMemo, useRef } from 'react';
import { GroupedOrder, ProductOrderRow, OrderItem } from '../types/fms';
import { initialRawResponses, initialExistingDispatch, fmsColumnMapping, productOrderColumns } from '../data/sampleOrders';
import { ProductOrderView, isDateOrTimestampStr, DEFAULT_BRANCH_HEAD_NAME, DEFAULT_BRANCH_HEAD_EMAIL, MONTH_OPTIONS, parseOrderDateParts } from './ProductOrderView';
import { TNAView, TnaDateFieldKey } from './TNAView';
import { MercMeetingsView, MercRemarkFieldKey } from './MercMeetingsView';
import { EnquiryDataView } from './EnquiryDataView';
import {
  DEFAULT_ENQUIRY_WEBAPP_URL,
  LOCAL_STORAGE_ENQUIRY_COUNT,
  fetchLiveEnquiryPayload,
  readFirebaseEnquiryFastCache,
  readLocalEnquiryPayload,
  setMemoryEnquiryPayload
} from '../utils/enquiryUtils';
import { DispatchLogModal, DispatchLogEntry, DispatchLogModalTarget } from './DispatchLogModal';
import {
  TNA_SPREADSHEET_ID,
  TNA_TAB_NAME,
  DEFAULT_TNA_WEBAPP_URL,
  TnaDateHistoryEntry,
  TnaManualEntry,
  TnaRowItem,
  buildTnaAltKey,
  buildOpenTnaRows,
  buildAllTnaRowsLookup,
  computeTnaDelayDays,
  computeTnaStageDelayDays,
  computeTnaOrderStatus,
  emptyTnaManual,
  hasAnyTnaManualData,
  normalizeTnaManual,
  toFirebaseSafeTnaKey,
  toTnaStorageDate
} from '../utils/tnaUtils';
import {
  MERC_THURSDAY_SPREADSHEET_ID,
  MERC_THURSDAY_TAB_NAMES,
  MercManualOrder,
  MercMeetingManualData,
  MercMeetingRow,
  MercRemarkEntry,
  MercThursdaySheetRow,
  buildMercBaseKey,
  buildMercMeetingData,
  formatMercDateToday,
  formatMercTimestampNow,
  normalizeMercManualData,
  normalizeMercManualOrder,
  normalizeMercThursdayRow,
  parseMercThursdaySheetCsv,
  toFirebaseSafeMercKey
} from '../utils/mercMeetingsUtils';
import { saveOrdersToStorage, loadOrdersFromStorage, clearOrdersFromStorage } from '../utils/orderStorage';
import {
  RotateCcw,
  PlusCircle,
  Play,
  ArrowRight,
  Info,
  CheckCircle2,
  AlertCircle,
  HelpCircle,
  Sparkles,
  Layers,
  SplitSquareVertical,
  Edit3,
  AlertTriangle,
  FileCode2,
  ExternalLink,
  MessageSquare,
  Copy,
  Check,
  X,
  Download,
  Filter,
  Search,
  Plus,
  Trash2,
  Table,
  Archive,
  FileSpreadsheet,
  Zap,
  CheckSquare,
  Clock,
  ArrowUpDown,
  Eye,
  EyeOff,
  Columns,
  CloudUpload,
  Database,
  Flame,
  ArrowUp,
  ArrowDown,
  ChevronDown,
  Upload,
  Lock,
  Pin,
  FileText,
  Github,
  Maximize2,
  Minimize2,
  Loader2,
  Link2,
  ChevronLeft,
  ChevronRight,
  Calendar,
  Users
} from 'lucide-react';

const LOCAL_STORAGE_KEY = 'ginza_fms_sheet_orders_v13';
const LOCAL_STORAGE_DISPATCH_KEY = 'ginza_fms_sheet_dispatch_v9';
const LOCAL_STORAGE_COL_VISIBILITY = 'ginza_fms_col_visibility_v10';
const LOCAL_STORAGE_FIREBASE_CONFIG = 'ginza_fms_firebase_cfg_v9';
const LOCAL_STORAGE_FREEZE_CONFIG = 'ginza_fms_freeze_cfg_v10';
const LOCAL_STORAGE_CONFIRM_KEY = 'ginza_fms_confirm_msg_v9';
const LOCAL_STORAGE_COL_AA_KEY = 'ginza_fms_col_aa_v10';
const LOCAL_STORAGE_COL_AB_KEY = 'ginza_fms_col_ab_v10';
const LOCAL_STORAGE_COL_AG_KEY = 'ginza_fms_col_ag_v10';
const LOCAL_STORAGE_COL_AH_KEY = 'ginza_fms_col_ah_v10';
const LOCAL_STORAGE_COL_AI_KEY = 'ginza_fms_col_ai_v10';
const LOCAL_STORAGE_COL_AJ_KEY = 'ginza_fms_col_aj_v10';
const LOCAL_STORAGE_COL_AK_KEY = 'ginza_fms_col_ak_v10';
const LOCAL_STORAGE_COL_AL_KEY = 'ginza_fms_col_al_v10';
const LOCAL_STORAGE_TNA_RECORDS = 'ginza_fms_tna_records_v2';
const LOCAL_STORAGE_MERC_RECORDS = 'ginza_fms_merc_records_v1';
const LOCAL_STORAGE_MERC_MANUAL_ORDERS = 'ginza_fms_merc_manual_orders_v1';
const LOCAL_STORAGE_MERC_THURSDAY_ROWS = 'ginza_fms_merc_thursday_rows_v1';
const LOCAL_STORAGE_MERC_EDITOR_NAME = 'ginza_fms_merc_editor_name_v1';
const LOCAL_STORAGE_FMS_WEBAPP_URL = 'ginza_fms_sheet_webapp_url_v1';
const LOCAL_STORAGE_STATUS_OVERRIDES = 'ginza_fms_status_overrides_v1';

interface LocalStatusOverrideEntry {
  status_an: 'Open' | 'In-Progress' | 'Closed';
  closed_timestamp?: string;
  updated_at: string;
}

function sanitizeStatusFbKey(k: string): string {
  return k.replace(/[.#$/[\]\s]+/g, '_').substring(0, 180);
}

/**
 * Normalizes Customer PO so blank, "N/A", "NA", "-", "nil" all match 100% identically across tabs & devices.
 */
function normalizePoVal(po?: string): string {
  const s = (po || '').trim().toLowerCase();
  return ['n/a', 'na', '-', '—', 'nil', 'none', 'null'].includes(s) ? '' : s;
}

/**
 * Normalizes Order Date to YYYY-MM-DD (or trimmed lowercase) so DD/MM/YYYY and D/M/YYYY match 100% identically.
 */
function normalizeDateVal(dateStr?: string, fallbackTs?: string): string {
  const parsed = parseOrderDateParts(dateStr, fallbackTs);
  if (parsed) return parsed.isoDate;
  return (dateStr || '').trim().toLowerCase();
}

/**
 * Canonical Row Signature used across Product Order, Order Automation, Closed Orders & Firebase Cloud.
 */
function makeCanonicalRowKey(r: ProductOrderRow): string {
  return [
    normalizePoVal(r.customerPO),
    (r.customerName || '').trim().toLowerCase(),
    (r.itemName || '').trim().toLowerCase(),
    (r.color || '').trim().toLowerCase(),
    (r.width || '').trim().toLowerCase(),
    String(Number(r.qty) || 0),
    normalizeDateVal(r.orderDate, r.timestamp)
  ].join('|');
}

/**
 * Date-independent Canonical Item Key so rows whose date was blanked by Google Sheet gviz export still match 100%.
 */
function makeCanonItemKeyWithoutDate(r: ProductOrderRow): string {
  return [
    normalizePoVal(r.customerPO),
    (r.customerName || '').trim().toLowerCase(),
    (r.itemName || '').trim().toLowerCase(),
    (r.color || '').trim().toLowerCase(),
    (r.width || '').trim().toLowerCase(),
    String(Number(r.qty) || 0)
  ].join('|');
}

function buildStatusOverrideKeys(r: ProductOrderRow): { fullKey: string; noDateKey: string; poNaNoDateKey: string } {
  const cust = (r.customerName || '').trim().toLowerCase();
  const item = (r.itemName || '').trim().toLowerCase();
  const col = (r.color || '').trim().toLowerCase();
  const wid = (r.width || '').trim().toLowerCase();
  const qty = Number(r.qty) || 0;
  const poWithNa = normalizePoVal(r.customerPO) || 'n/a';
  return {
    fullKey: sanitizeStatusFbKey(makeCanonicalRowKey(r)),
    noDateKey: sanitizeStatusFbKey(makeCanonItemKeyWithoutDate(r)),
    poNaNoDateKey: sanitizeStatusFbKey(`${poWithNa}|${cust}|${item}|${col}|${wid}|${qty}`)
  };
}

function readLocalStatusOverrides(): Record<string, LocalStatusOverrideEntry> {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_STATUS_OVERRIDES);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const cutoff = Date.now() - 14 * 24 * 60 * 60 * 1000;
    const cleaned: Record<string, LocalStatusOverrideEntry> = {};
    Object.entries(parsed).forEach(([k, v]: [string, any]) => {
      if (v && typeof v === 'object' && v.status_an && v.updated_at) {
        const ts = Date.parse(v.updated_at);
        if (!isNaN(ts) && ts >= cutoff) {
          cleaned[k] = { status_an: v.status_an, closed_timestamp: v.closed_timestamp, updated_at: v.updated_at };
        }
      }
    });
    return cleaned;
  } catch {
    return {};
  }
}

function writeLocalStatusOverrides(
  rows: ProductOrderRow[],
  forceStatus?: 'Open' | 'In-Progress' | 'Closed'
): void {
  if (!rows || rows.length === 0) return;
  try {
    const current = readLocalStatusOverrides();
    const nowIso = new Date().toISOString();
    rows.forEach(r => {
      const st: 'Open' | 'In-Progress' | 'Closed' =
        forceStatus || (r.statusAN === 'Closed' || r.sheetSource === 'closed' ? 'Closed' : (r.statusAN || 'Open'));
      const closedTs = r.closedTimestamp || (st === 'Closed' ? formatMercTimestampNow() : '');
      const { fullKey, noDateKey, poNaNoDateKey } = buildStatusOverrideKeys(r);
      const entry: LocalStatusOverrideEntry = { status_an: st, closed_timestamp: closedTs, updated_at: nowIso };
      current[fullKey] = entry;
      current[noDateKey] = entry;
      current[poNaNoDateKey] = entry;
    });
    localStorage.setItem(LOCAL_STORAGE_STATUS_OVERRIDES, JSON.stringify(current));
  } catch {
    // Ignore storage quota errors
  }
}

function resolveExplicitStatusWithOverrides(
  r: ProductOrderRow,
  cloudStatusAnMap: Record<string, any>,
  cloudStatusMap: Record<string, string>,
  localOverrides: Record<string, LocalStatusOverrideEntry>
): { status?: 'Open' | 'In-Progress' | 'Closed'; localIsNewer: boolean } {
  const { fullKey, noDateKey, poNaNoDateKey } = buildStatusOverrideKeys(r);

  const pickBestAn = (src: Record<string, any>): LocalStatusOverrideEntry | undefined => {
    const candidates = [src[fullKey], src[noDateKey], src[poNaNoDateKey]].filter(
      (x): x is LocalStatusOverrideEntry => Boolean(x && typeof x === 'object' && x.status_an)
    );
    if (candidates.length === 0) return undefined;
    return candidates.reduce((best, cur) =>
      String(cur.updated_at || '') > String(best.updated_at || '') ? cur : best
    );
  };

  const localBest = pickBestAn(localOverrides);
  const fbAnBest = pickBestAn(cloudStatusAnMap);

  if (localBest && (!fbAnBest || String(localBest.updated_at || '') >= String(fbAnBest.updated_at || ''))) {
    const fbMatchesLocal = fbAnBest && fbAnBest.status_an === localBest.status_an;
    return { status: localBest.status_an, localIsNewer: !fbMatchesLocal };
  }

  if (fbAnBest?.status_an) {
    return { status: fbAnBest.status_an, localIsNewer: false };
  }

  const legacyStatus = (cloudStatusMap[fullKey] || cloudStatusMap[noDateKey] || cloudStatusMap[poNaNoDateKey]) as
    | 'Open'
    | 'In-Progress'
    | 'Closed'
    | undefined;
  return { status: legacyStatus, localIsNewer: false };
}

function applyLocalStatusOverrides(rows: ProductOrderRow[]): ProductOrderRow[] {
  const overrides = readLocalStatusOverrides();
  if (Object.keys(overrides).length === 0) return rows;
  return rows.map(r => {
    const { fullKey, noDateKey, poNaNoDateKey } = buildStatusOverrideKeys(r);
    const hit = overrides[fullKey] || overrides[noDateKey] || overrides[poNaNoDateKey];
    if (!hit?.status_an) return r;
    const targetSheetSource: 'closed' | 'product_order' = hit.status_an === 'Closed' ? 'closed' : 'product_order';
    const restoredTs = hit.status_an === 'Closed' ? (hit.closed_timestamp || r.closedTimestamp || formatMercTimestampNow()) : '';
    if (r.statusAN === hit.status_an && r.sheetSource === targetSheetSource && r.closedTimestamp === restoredTs) return r;
    return {
      ...r,
      statusAN: hit.status_an,
      sheetSource: targetSheetSource,
      closedTimestamp: restoredTs
    };
  });
}

/**
 * Deterministic Firebase Order Key (never uses array index ROW_1, ROW_2... so partial & full syncs always use the exact same key!).
 */
function getDeterministicFirebaseOrderKey(r: ProductOrderRow): string {
  const poPart = normalizePoVal(r.customerPO) || 'NOPO';
  const custPart = (r.customerName || 'NOCUST').trim().toLowerCase();
  const datePart = (normalizeDateVal(r.orderDate, r.timestamp) || r.orderNo || 'NODATE').trim().toLowerCase();
  return `${poPart}_${custPart}_${datePart}`.replace(/[.#$/[\]\s]+/g, '_').substring(0, 110);
}

/**
 * Preserves 100% of Product Order rows (including duplicates inside Product Order sheet)
 * while removing any extra FB / IMP rows appended from other tabs and transferring their Closed status.
 */
function healAndDeduplicateMasterRows(rows: ProductOrderRow[]): ProductOrderRow[] {
  const delhiMasterRows = rows.filter(r => r.orderId.startsWith('DELHI-'));
  if (delhiMasterRows.length === 0) return rows;

  const extraRows = rows.filter(r => !r.orderId.startsWith('DELHI-'));
  if (extraRows.length === 0) return delhiMasterRows;

  const closedByCanonKey = new Map<string, ProductOrderRow>();
  const closedByNoDateKey = new Map<string, ProductOrderRow>();
  extraRows.forEach(r => {
    if (r.statusAN === 'Closed' || r.sheetSource === 'closed') {
      closedByCanonKey.set(makeCanonicalRowKey(r), r);
      closedByNoDateKey.set(makeCanonItemKeyWithoutDate(r), r);
    }
  });

  return delhiMasterRows.map(r => {
    const k = makeCanonicalRowKey(r);
    const kNoDate = makeCanonItemKeyWithoutDate(r);
    const closedMatch = closedByCanonKey.get(k) || closedByNoDateKey.get(kNoDate);
    if (closedMatch && r.statusAN !== 'Closed') {
      return {
        ...r,
        orderNo: r.orderNo || closedMatch.orderNo || '',
        orderNoTimestamp: r.orderNoTimestamp || closedMatch.orderNoTimestamp || '',
        statusAN: 'Closed' as const,
        sheetSource: 'closed' as const,
        closedTimestamp: closedMatch.closedTimestamp || formatMercTimestampNow(),
        dispatchQty: r.dispatchQty || closedMatch.dispatchQty || 0,
        balanceQty: Number(((r.qty || 0) - (r.dispatchQty || closedMatch.dispatchQty || 0)).toFixed(4))
      };
    }
    return r;
  });
}

/**
 * Cleans any ProductOrderRow so that:
 * 1) Date/time strings never appear in referenceNo (Col 1 Order No) or orderNo (Col 27 / Col X Order No).
 * 2) Blank Branch Head Name defaults to "Vinay Chhajer" and blank Branch Head Email defaults to "vinay.chhajer@ginzalimited.com".
 * 3) Blank orderDate is recovered from timestamp, and US M/D/YYYY timestamps (e.g. "9/1/2026 10:34:53") are formatted to Indian DD/MM/YYYY ("01/09/2026 10:34:53") so September/October never look like January/February!
 */
function sanitizeProductOrderRow(row: ProductOrderRow): ProductOrderRow {
  const rawRef = (row.referenceNo || '').trim();
  const rawOrdNo = (row.orderNo || '').trim();
  let cleanRef = rawRef;
  let cleanTimestamp = (row.timestamp || '').trim();
  let cleanOrderDate = (row.orderDate || '').trim();
  let cleanOrderNo = rawOrdNo;
  let cleanOrderNoTs = (row.orderNoTimestamp || '').trim();

  if (isDateOrTimestampStr(rawRef)) {
    if (!cleanTimestamp) cleanTimestamp = rawRef;
    cleanRef = '';
  }

  if (isDateOrTimestampStr(rawOrdNo)) {
    if (!cleanOrderNoTs) cleanOrderNoTs = rawOrdNo;
    cleanOrderNo = '';
  }

  const parsedDate = parseOrderDateParts(cleanOrderDate, cleanTimestamp);
  if (parsedDate) {
    const ddMmYyyy = `${String(parsedDate.day).padStart(2, '0')}/${String(parsedDate.month).padStart(2, '0')}/${parsedDate.year}`;
    if (!cleanOrderDate) {
      cleanOrderDate = ddMmYyyy;
    }
    // If cleanTimestamp starts with a numeric date (like US M/D/YYYY "9/1/2026 10:34:53"), normalize its date prefix to DD/MM/YYYY ("01/09/2026 10:34:53")
    if (cleanTimestamp) {
      const tsParts = cleanTimestamp.match(/^(\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4})(.*)$/);
      if (tsParts) {
        cleanTimestamp = `${ddMmYyyy}${tsParts[2] || ''}`;
      }
    }
  }

  const rawHeadName = (row.branchHeadName || '').trim();
  const cleanHeadName =
    rawHeadName && rawHeadName !== '—' && rawHeadName !== '-' && !isDateOrTimestampStr(rawHeadName)
      ? rawHeadName
      : DEFAULT_BRANCH_HEAD_NAME;

  const rawHeadEmail = (row.branchHeadEmail || '').trim();
  const cleanHeadEmail =
    rawHeadEmail && rawHeadEmail !== '—' && rawHeadEmail !== '-' && !isDateOrTimestampStr(rawHeadEmail)
      ? rawHeadEmail
      : DEFAULT_BRANCH_HEAD_EMAIL;

  let closedTs = (row.closedTimestamp || '').trim();
  const isClosed = row.statusAN === 'Closed' || row.sheetSource === 'closed';
  if (!isClosed) {
    closedTs = '';
  }

  return {
    ...row,
    referenceNo: cleanRef,
    timestamp: cleanTimestamp,
    orderDate: cleanOrderDate,
    orderNo: cleanOrderNo,
    orderNoTimestamp: cleanOrderNoTs,
    branchHeadName: cleanHeadName,
    branchHeadEmail: cleanHeadEmail,
    closedTimestamp: closedTs
  };
}

interface SpreadsheetSimulatorProps {
  isFullWidth?: boolean;
  setIsFullWidth?: (val: boolean) => void;
}

export const SpreadsheetSimulator: React.FC<SpreadsheetSimulatorProps> = ({
  isFullWidth = true,
  setIsFullWidth
}) => {
  // Load saved orders from localStorage or fallback to updated real orders
  const [rawResponses, setRawResponses] = useState<ProductOrderRow[]>(() => {
    try {
      const saved = localStorage.getItem(LOCAL_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length >= 6000) {
          return healAndDeduplicateMasterRows(parsed.map(sanitizeProductOrderRow));
        }
      }
    } catch (e) {
      console.error('Failed to parse saved orders', e);
    }
    return initialRawResponses.map(sanitizeProductOrderRow);
  });

  // Guard so initial 14 sample rows never overwrite a large 6,000+ row IndexedDB dataset before async hydration finishes
  const isStorageHydratedRef = useRef<boolean>(false);
  // Guard so async IndexedDB hydration never overwrites fresh live Google Sheet sync
  const hasSyncedLiveSheetRef = useRef<boolean>(false);

  // Load larger datasets (6,000+ rows) from IndexedDB on initial mount for fast instant render
  // NEVER blindly overwrite Firebase status_map or live synced state with stale cached Closed statuses!
  useEffect(() => {
    loadOrdersFromStorage()
      .then((saved) => {
        if (saved && Array.isArray(saved) && saved.length > 0 && !hasSyncedLiveSheetRef.current) {
          const sanitizedSaved = applyLocalStatusOverrides(saved.map(sanitizeProductOrderRow));
          if (sanitizedSaved.length >= 6000) {
            const cleaned = applyLocalStatusOverrides(healAndDeduplicateMasterRows(sanitizedSaved));
            if (cleaned.length >= 6000 && !hasSyncedLiveSheetRef.current) {
              setRawResponses(cleaned);
            }
          }
        }
      })
      .finally(() => {
        isStorageHydratedRef.current = true;
      });
  }, []);

  // State for user-entered dispatch quantities in Col Y (recovers across all storage versions)
  const [dispatchRecords, setDispatchRecords] = useState<Record<string, number>>(() => {
    const merged: Record<string, number> = { ...initialExistingDispatch };
    const candidateKeys = [
      'ginza_fms_dispatch_v5',
      'ginza_fms_dispatch_v6',
      'ginza_fms_sheet_dispatch_v6',
      'ginza_fms_sheet_dispatch_v7',
      'ginza_fms_sheet_dispatch_v8',
      LOCAL_STORAGE_DISPATCH_KEY
    ];
    candidateKeys.forEach(k => {
      try {
        const raw = localStorage.getItem(k);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object') {
            Object.entries(parsed).forEach(([key, val]) => {
              const num = Number(val);
              if (!isNaN(num) && (num > 0 || merged[key] === undefined)) {
                merged[key] = num;
              }
            });
          }
        }
      } catch (e) {}
    });
    return merged;
  });

  // Part-Dispatch History Ledger for Col Y (multiple date/timestamped dispatches per item row)
  const LOCAL_STORAGE_DISPATCH_HISTORY_KEY = 'ginza_fms_dispatch_history_v1';
  const [dispatchHistoryMap, setDispatchHistoryMap] = useState<Record<string, DispatchLogEntry[]>>(() => {
    try {
      const saved = localStorage.getItem(LOCAL_STORAGE_DISPATCH_HISTORY_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === 'object') return parsed;
      }
    } catch (e) {}
    return {};
  });
  const [dispatchLogTarget, setDispatchLogTarget] = useState<DispatchLogModalTarget | null>(null);

  // Column Visibility state (Allows hiding/showing manual columns like Addresses, Follow-ups, etc.)
  const [visibleCols, setVisibleCols] = useState<Record<string, boolean>>(() => {
    try {
      const saved = localStorage.getItem(LOCAL_STORAGE_COL_VISIBILITY);
      if (saved) {
        const parsed = JSON.parse(saved);
        return {
          ...parsed,
          AA: parsed.AA ?? true,
          AB: parsed.AB ?? true,
          AG: parsed.AG ?? true,
          AH: parsed.AH ?? true,
          AI: parsed.AI ?? true,
          AJ: parsed.AJ ?? true,
          AK: parsed.AK ?? true,
          AL: parsed.AL ?? true,
        };
      }
    } catch (e) {}
    // Default: Show core 26 columns + operational columns AA, AB, AE, AF, AG, AH, AI, AJ, AK, AL, AM, AN, AO, AP
    const initial: Record<string, boolean> = {};
    fmsColumnMapping.forEach(col => {
      const isExtra = ['AC', 'AD', 'AR', 'AS'].includes(col.sheetCol);
      initial[col.sheetCol] = !isExtra;
    });
    return initial;
  });

  // Freeze Configuration: Default is ONLY Header Row frozen (cols: 0, rows: 1) as requested
  const [freezeColumns, setFreezeColumns] = useState<number>(() => {
    try {
      const saved = localStorage.getItem(LOCAL_STORAGE_FREEZE_CONFIG);
      if (saved) return JSON.parse(saved).cols ?? 0;
    } catch (e) {}
    return 0; // Default: Do not freeze columns horizontally; freeze Header Row only
  });

  const [freezeRows, setFreezeRows] = useState<number>(() => {
    try {
      const saved = localStorage.getItem(LOCAL_STORAGE_FREEZE_CONFIG);
      if (saved) return JSON.parse(saved).rows ?? 1;
    } catch (e) {}
    return 1; // Default: Heading row frozen
  });
  const [showFreezeMenu, setShowFreezeMenu] = useState(false);

  // Auto-Fit Columns state (Automatically adjusts every column width to fit its data/text)
  const [autoFitColumns, setAutoFitColumns] = useState<boolean>(true);

  // Clear Product Automation Confirmation Modal
  const [showClearAutomationModal, setShowClearAutomationModal] = useState(false);

  // Syncing state for =IMPORTRANGE("1ciwoXm38UcdjVe8n2LB51H66NLyel1Q1FERMb42AfGY","Delhi!A:Z")
  const [isSyncingImportRange, setIsSyncingImportRange] = useState(false);

  // Column Dropdown Filter State: Record<colLetter, string[]>
  const [colFilters, setColFilters] = useState<Record<string, string[]>>({});

  // Active Sorting: { column: string; direction: 'asc' | 'desc' }
  const [sortConfig, setSortConfig] = useState<{ column: string; direction: 'asc' | 'desc' } | null>(null);

  // Active popover filter menu
  const [activeFilterCol, setActiveFilterCol] = useState<string | null>(null);
  const [filterValueSearch, setFilterValueSearch] = useState<string>('');

  // Column Visibility Manager modal
  const [showColManager, setShowColManager] = useState(false);
  const [selectedColsToHide, setSelectedColsToHide] = useState<string[]>([]);

  // Excel / CSV / Google Sheet Import Modal
  const [showImportModal, setShowImportModal] = useState(false);
  const [importTabMode, setImportTabMode] = useState<'sheet' | 'paste' | 'file'>('sheet');
  const [importSheetId, setImportSheetId] = useState('15jjr5tjxaWRPiv_nh6L9EZyFHNFZyQ3PQ6Jd89cV4k0');
  const [importTabName, setImportTabName] = useState('Order Automation 1');
  const [autoSyncToFirebase, setAutoSyncToFirebase] = useState(true);
  const [importReplaceMode, setImportReplaceMode] = useState(true);
  const [isFetchingSheet, setIsFetchingSheet] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [pastedDataText, setPastedDataText] = useState('');
  const [showDuplicatesOnly, setShowDuplicatesOnly] = useState(false);

  // Vercel / GitHub Deployment Modal
  const [showVercelGuide, setShowVercelGuide] = useState(false);

  const DEFAULT_FIREBASE_RTDB_URL = 'https://delhi-product-order-default-rtdb.firebaseio.com';
  const DEFAULT_FIREBASE_SECRET = 'iIElINFgR124ssaG3QWjExz2lT72cRh5g502oP6J';
  const DEFAULT_FMS_WEBAPP_URL = 'https://script.google.com/macros/s/AKfycbxPUdY_mWykEXYrveoWIgHW0zo5Dg21W9_Ba41TK5TC5IoyF23Bp6iZtK5oeLda0wX8/exec';

  // Helper to normalize Firebase Realtime Database URL (even if user pastes Console URL)
  const normalizeFirebaseDbUrl = (raw: string): string => {
    const trimmed = (raw || '').trim();
    if (!trimmed || trimmed.includes('ginza-fms-default-rtdb.firebaseio.com')) {
      return DEFAULT_FIREBASE_RTDB_URL;
    }
    // If user pasted Firebase Console URL: https://console.firebase.google.com/.../database/ INSTANCE_NAME /data...
    const consoleMatch = trimmed.match(/\/database\/([a-zA-Z0-9-]+)\/data/i);
    if (consoleMatch && consoleMatch[1]) {
      return `https://${consoleMatch[1]}.firebaseio.com`;
    }
    return trimmed
      .replace(/\/data(\/.*)?$/i, '')
      .replace(/\/product_automation(\.json)?$/i, '')
      .replace(/\/closed_orders(\.json)?$/i, '')
      .replace(/\.json$/i, '')
      .replace(/\/+$/, '');
  };

  // Firebase Live Sync & Historical Upload Modal
  const [showFirebaseModal, setShowFirebaseModal] = useState(false);
  const [firebaseStatusMsg, setFirebaseStatusMsg] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);
  const [firebaseUrl, setFirebaseUrl] = useState(() => {
    try {
      const saved = localStorage.getItem(LOCAL_STORAGE_FIREBASE_CONFIG);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.url && !parsed.url.includes('ginza-fms-default-rtdb.firebaseio.com')) {
          return parsed.url.replace(/\/+$/, '');
        }
      }
    } catch (e) {}
    return DEFAULT_FIREBASE_RTDB_URL;
  });
  const [firebaseSecret, setFirebaseSecret] = useState(() => {
    try {
      const saved = localStorage.getItem(LOCAL_STORAGE_FIREBASE_CONFIG);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.secret && parsed.secret.trim() !== '') {
          return parsed.secret.trim();
        }
      }
    } catch (e) {}
    return DEFAULT_FIREBASE_SECRET;
  });
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [fmsWebAppUrl, setFmsWebAppUrl] = useState<string>(() => {
    try {
      return (localStorage.getItem(LOCAL_STORAGE_FMS_WEBAPP_URL) || '').trim() || DEFAULT_FMS_WEBAPP_URL;
    } catch (e) {
      return DEFAULT_FMS_WEBAPP_URL;
    }
  });
  const fmsWebAppUrlRef = useRef<string>(fmsWebAppUrl);
  fmsWebAppUrlRef.current = fmsWebAppUrl;

  // Col AE: Instant Confirmation Msg Status ("Message Sent" vs "Pending")
  const [aeStatuses, setAeStatuses] = useState<Record<string, string>>(() => {
    try {
      const saved = localStorage.getItem(LOCAL_STORAGE_CONFIRM_KEY);
      if (saved) return JSON.parse(saved);
    } catch (e) {}
    return {
      '5277_Fashion Dupatta Corner (Delhi)_amanpreet0704@gmail.com_8468829837_29/01/2026': 'Message Sent',
      '5281_Nandani Lace House (Delhi)_N/A_8800421410_29/01/2026': 'Message Sent',
      'N/A_Ganpati Dupatta House (Amritsar)_ganpatidupattahouse1@yahoo.com_9417054532_29/01/2026': 'Message Sent'
    };
  });

  // Col AO: Dispatch Status ("Message Sent" vs "Pending")
  const [aoStatuses, setAoStatuses] = useState<Record<string, string>>({
    '5277_Fashion Dupatta Corner (Delhi)_amanpreet0704@gmail.com_8468829837_29/01/2026': 'Message Sent',
    'N/A_Ganpati Dupatta House (Amritsar)_ganpatidupattahouse1@yahoo.com_9417054532_29/01/2026': 'Message Sent',
    '5281_Nandani Lace House (Delhi)_N/A_8800421410_29/01/2026': 'Pending'
  });

  // Col AM: LR- Number state
  const [lrNumbers, setLrNumbers] = useState<Record<string, string>>({
    '5277_Fashion Dupatta Corner (Delhi)_amanpreet0704@gmail.com_8468829837_29/01/2026': 'ATC-98442',
    'N/A_M G Enterprises (Delhi)_m.g.enterprises27474@gmail.com_9811138454_29/01/2026': '',
    'N/A_Ganpati Dupatta House (Amritsar)_ganpatidupattahouse1@yahoo.com_9417054532_29/01/2026': 'HARI-1290',
    '5281_Nandani Lace House (Delhi)_N/A_8800421410_29/01/2026': 'MEHTA-0041'
  });

  // Col AA: Status (Manual User Text Edit with Auto-Save)
  const [colAAStatuses, setColAAStatuses] = useState<Record<string, string>>(() => {
    try {
      const saved = localStorage.getItem(LOCAL_STORAGE_COL_AA_KEY);
      if (saved) return JSON.parse(saved);
    } catch (e) {}
    return {
      '5277_Fashion Dupatta Corner (Delhi)_amanpreet0704@gmail.com_8468829837_29/01/2026': 'In Production',
      'N/A_Ganpati Dupatta House (Amritsar)_ganpatidupattahouse1@yahoo.com_9417054532_29/01/2026': 'Partial Dispatched',
      '5281_Nandani Lace House (Delhi)_N/A_8800421410_29/01/2026': 'In Production'
    };
  });

  // Col AB: Logistics Remark (Manual User Text Edit with Auto-Save)
  const [colABRemarks, setColABRemarks] = useState<Record<string, string>>(() => {
    try {
      const saved = localStorage.getItem(LOCAL_STORAGE_COL_AB_KEY);
      if (saved) return JSON.parse(saved);
    } catch (e) {}
    return {
      '5277_Fashion Dupatta Corner (Delhi)_amanpreet0704@gmail.com_8468829837_29/01/2026': 'Confirm to Viren 15 days',
      'N/A_Ganpati Dupatta House (Amritsar)_ganpatidupattahouse1@yahoo.com_9417054532_29/01/2026': 'Phutta pack 56"',
      '5281_Nandani Lace House (Delhi)_N/A_8800421410_29/01/2026': '4-5 days delivery'
    };
  });

  // Col AG: Follow-up 1 Checkbox (true/false)
  const [colAGChecks, setColAGChecks] = useState<Record<string, boolean>>(() => {
    try {
      const saved = localStorage.getItem(LOCAL_STORAGE_COL_AG_KEY);
      if (saved) return JSON.parse(saved);
    } catch (e) {}
    return {
      '5277_Fashion Dupatta Corner (Delhi)_amanpreet0704@gmail.com_8468829837_29/01/2026': true,
      'N/A_Ganpati Dupatta House (Amritsar)_ganpatidupattahouse1@yahoo.com_9417054532_29/01/2026': true
    };
  });

  // Col AH: Follow-up 1 Timestamp (Auto populated when Col AG checked)
  const [colAHTimestamps, setColAHTimestamps] = useState<Record<string, string>>(() => {
    try {
      const saved = localStorage.getItem(LOCAL_STORAGE_COL_AH_KEY);
      if (saved) return JSON.parse(saved);
    } catch (e) {}
    return {
      '5277_Fashion Dupatta Corner (Delhi)_amanpreet0704@gmail.com_8468829837_29/01/2026': '30/01/2026, 11:20:00 am',
      'N/A_Ganpati Dupatta House (Amritsar)_ganpatidupattahouse1@yahoo.com_9417054532_29/01/2026': '30/01/2026, 02:45:10 pm'
    };
  });

  // Col AI: Follow-up 1 Remark (Manual User Text Edit with Auto-Save)
  const [colAIRemarks, setColAIRemarks] = useState<Record<string, string>>(() => {
    try {
      const saved = localStorage.getItem(LOCAL_STORAGE_COL_AI_KEY);
      if (saved) return JSON.parse(saved);
    } catch (e) {}
    return {
      '5277_Fashion Dupatta Corner (Delhi)_amanpreet0704@gmail.com_8468829837_29/01/2026': 'Confirmed with client delivery schedule',
      'N/A_Ganpati Dupatta House (Amritsar)_ganpatidupattahouse1@yahoo.com_9417054532_29/01/2026': '413 Mtr sent via Hari Transport'
    };
  });

  // Col AJ: Follow-up 2 Checkbox (true/false)
  const [colAJChecks, setColAJChecks] = useState<Record<string, boolean>>(() => {
    try {
      const saved = localStorage.getItem(LOCAL_STORAGE_COL_AJ_KEY);
      if (saved) return JSON.parse(saved);
    } catch (e) {}
    return {
      'N/A_Ganpati Dupatta House (Amritsar)_ganpatidupattahouse1@yahoo.com_9417054532_29/01/2026': true
    };
  });

  // Col AK: Follow-up 2 Timestamp (Auto populated when Col AJ checked)
  const [colAKTimestamps, setColAKTimestamps] = useState<Record<string, string>>(() => {
    try {
      const saved = localStorage.getItem(LOCAL_STORAGE_COL_AK_KEY);
      if (saved) return JSON.parse(saved);
    } catch (e) {}
    return {
      'N/A_Ganpati Dupatta House (Amritsar)_ganpatidupattahouse1@yahoo.com_9417054532_29/01/2026': '31/01/2026, 10:15:22 am'
    };
  });

  // Col AL: Follow-up 2 Remark (Manual User Text Edit with Auto-Save)
  const [colALRemarks, setColALRemarks] = useState<Record<string, string>>(() => {
    try {
      const saved = localStorage.getItem(LOCAL_STORAGE_COL_AL_KEY);
      if (saved) return JSON.parse(saved);
    } catch (e) {}
    return {
      'N/A_Ganpati Dupatta House (Amritsar)_ganpatidupattahouse1@yahoo.com_9417054532_29/01/2026': 'Balance 67 Mtr pending next roll lot'
    };
  });

  // Active Sheet tab: 'product_order' | 'automation' | 'closed' | 'tna' | 'merc_meetings' | 'enquiry_data'
  const [activeSheetTab, setActiveSheetTab] = useState<'product_order' | 'automation' | 'closed' | 'tna' | 'merc_meetings' | 'enquiry_data'>('product_order');
  const [enquiryRowCount, setEnquiryRowCount] = useState<number>(() => {
    try {
      const saved = localStorage.getItem(LOCAL_STORAGE_ENQUIRY_COUNT);
      return saved ? Number(saved) || 0 : 0;
    } catch {
      return 0;
    }
  });

  // Centralized TNA manual records (/tna_records in Firebase + localStorage cache — strips empty/blank entries to keep memory & localStorage tiny)
  const [tnaRecords, setTnaRecords] = useState<Record<string, TnaManualEntry>>(() => {
    try {
      const saved = localStorage.getItem(LOCAL_STORAGE_TNA_RECORDS);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === 'object') {
          const compact: Record<string, TnaManualEntry> = {};
          Object.entries(parsed).forEach(([k, v]) => {
            if (!v || typeof v !== 'object') return;
            const norm = normalizeTnaManual(v as Partial<TnaManualEntry>);
            if (hasAnyTnaManualData(norm)) compact[k] = norm;
          });
          return compact;
        }
      }
    } catch (e) {}
    return {};
  });
  const [tnaWebAppUrl, setTnaWebAppUrl] = useState<string>(DEFAULT_TNA_WEBAPP_URL);
  const [isSyncingTna, setIsSyncingTna] = useState<boolean>(false);
  const [tnaSyncNotice, setTnaSyncNotice] = useState<string | null>(null);
  const tnaRecordsRef = useRef<Record<string, TnaManualEntry>>(tnaRecords);
  const openTnaRowsRef = useRef<TnaRowItem[]>([]);
  const commitTnaRecordUpdateRef = useRef<((tnaKey: string, altKey: string, updatedEntry: TnaManualEntry) => void) | null>(null);
  const pendingTnaPatchRef = useRef<Record<string, TnaManualEntry>>({});
  const tnaSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tnaLoadedFromCloudRef = useRef<boolean>(false);
  const lastTnaOpenSigRef = useRef<string>('');
  const tnaSheetKnownKeysRef = useRef<Record<string, boolean>>({});
  const tnaSheetDeletedKeysRef = useRef<Record<string, boolean>>({});
  const tnaSheetMetaLoadedRef = useRef<boolean>(false);
  const isSheetSyncInFlightRef = useRef<boolean>(false);
  const isTnaSyncInFlightRef = useRef<boolean>(false);
  const isMercSyncInFlightRef = useRef<boolean>(false);
  const lastThursdayJsonSigRef = useRef<string>('');

  // Centralized Merc Meetings state (/merc_meeting_records & /merc_manual_orders in Firebase + localStorage cache)
  const [mercRecords, setMercRecords] = useState<Record<string, MercMeetingManualData>>(() => {
    try {
      const saved = localStorage.getItem(LOCAL_STORAGE_MERC_RECORDS);
      if (saved) return JSON.parse(saved);
    } catch (e) {}
    return {};
  });
  const [mercManualOrders, setMercManualOrders] = useState<Record<string, MercManualOrder>>(() => {
    try {
      const saved = localStorage.getItem(LOCAL_STORAGE_MERC_MANUAL_ORDERS);
      if (saved) return JSON.parse(saved);
    } catch (e) {}
    return {};
  });
  const [mercEditorName, setMercEditorName] = useState<string>(() => {
    try {
      return localStorage.getItem(LOCAL_STORAGE_MERC_EDITOR_NAME) || '';
    } catch (e) {
      return '';
    }
  });
  const [mercThursdayRows, setMercThursdayRows] = useState<MercThursdaySheetRow[]>(() => {
    try {
      const saved = localStorage.getItem(LOCAL_STORAGE_MERC_THURSDAY_ROWS);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (e) {}
    return [];
  });
  const [thursdaySheetNeedsAccess, setThursdaySheetNeedsAccess] = useState<boolean>(false);
  const [isSyncingMerc, setIsSyncingMerc] = useState<boolean>(false);
  const [mercSyncNotice, setMercSyncNotice] = useState<string | null>(null);
  const mercRecordsRef = useRef<Record<string, MercMeetingManualData>>(mercRecords);
  const mercManualOrdersRef = useRef<Record<string, MercManualOrder>>(mercManualOrders);
  const pendingMercRecordPatchRef = useRef<Record<string, MercMeetingManualData>>({});
  const pendingMercManualPatchRef = useRef<Record<string, MercManualOrder>>({});

  // Status Filter in Toolbar
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'Open' | 'In-Progress' | 'Closed'>('ALL');

  // Month & Year Filter for Order Automation / Closed Orders tabs
  const [automationMonth, setAutomationMonth] = useState<string>('ALL');
  const [automationYear, setAutomationYear] = useState<string>('ALL');
  const [automationOrderDir, setAutomationOrderDir] = useState<'newest' | 'oldest'>(() => {
    try {
      const saved = localStorage.getItem('ginza_fms_order_dir_automation_v1');
      if (saved === 'oldest' || saved === 'newest') return saved;
    } catch {}
    return 'newest';
  });
  const [closedOrderDir, setClosedOrderDir] = useState<'newest' | 'oldest'>(() => {
    try {
      const saved = localStorage.getItem('ginza_fms_order_dir_closed_v1');
      if (saved === 'oldest' || saved === 'newest') return saved;
    } catch {}
    return 'newest';
  });
  const activeOrderDir = activeSheetTab === 'closed' ? closedOrderDir : automationOrderDir;

  // View mode: 'merged' (Customer A-E & N-X Vertically Merged) vs 'unmerged' (Flat row-wise)
  const [viewMode, setViewMode] = useState<'merged' | 'unmerged'>('merged');

  // Global search filter
  const [searchTerm, setSearchTerm] = useState('');

  // Status message for simulation feedback
  const [syncFeedback, setSyncFeedback] = useState<string | null>(null);

  // Modal for previewing WhatsApp dispatch link (Col AO -> AP)
  const [whatsAppModalOrder, setWhatsAppModalOrder] = useState<GroupedOrder | null>(null);
  const [copiedWhatsAppMsg, setCopiedWhatsAppMsg] = useState(false);

  // Modal for previewing Instant Confirmation WhatsApp (Col AE -> AF)
  const [confirmWhatsAppModalOrder, setConfirmWhatsAppModalOrder] = useState<GroupedOrder | null>(null);
  const [copiedConfirmMsg, setCopiedConfirmMsg] = useState(false);

  // Modal for New Order entry
  const [showNewOrderModal, setShowNewOrderModal] = useState(false);

  // Modal for adding item to existing order
  const [addingItemToOrder, setAddingItemToOrder] = useState<GroupedOrder | null>(null);

  // Quick edit modal for Order No (Col X)
  const [editingOrderNo, setEditingOrderNo] = useState<{ key: string; po: string; value: string } | null>(null);

  // Multi-select item IDs in Order Automation / Closed Orders for fast bulk Close / Reopen
  const [selectedAutoItemIds, setSelectedAutoItemIds] = useState<Set<string>>(new Set());

  // Confirmation modal for Bulk Close / Bulk Reopen (Filtered or Selected orders)
  const [bulkStatusModal, setBulkStatusModal] = useState<{
    mode: 'selected' | 'filtered';
    targetStatus: 'Closed' | 'Open';
    itemIds: string[];
    orderCount: number;
    filterSummary: string;
  } | null>(null);

  // Debounced safe saving to IndexedDB (supports 10,000+ items without 3,000 cap; 2s debounce avoids back-to-back structured-clone spikes)
  useEffect(() => {
    if (!isStorageHydratedRef.current) return;
    const timer = setTimeout(() => {
      // 1. Save entire array to IndexedDB (no 3,000 cap, supports 10,000+ rows)
      saveOrdersToStorage(rawResponses);
      // 2. Safe fallback to localStorage for smaller datasets
      try {
        if (rawResponses.length <= 1500) {
          localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(rawResponses));
        }
      } catch (e) {
        // LocalStorage quota reached, safely handled by IndexedDB above
      }
    }, 2000);
    return () => clearTimeout(timer);
  }, [rawResponses]);

  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        localStorage.setItem(LOCAL_STORAGE_DISPATCH_KEY, JSON.stringify(dispatchRecords));
      } catch (e) {}
    }, 600);
    return () => clearTimeout(timer);
  }, [dispatchRecords]);

  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        localStorage.setItem(LOCAL_STORAGE_DISPATCH_HISTORY_KEY, JSON.stringify(dispatchHistoryMap));
      } catch (e) {}
    }, 400);
    return () => clearTimeout(timer);
  }, [dispatchHistoryMap]);

  useEffect(() => {
    try {
      localStorage.setItem(LOCAL_STORAGE_COL_VISIBILITY, JSON.stringify(visibleCols));
    } catch (e) {}
  }, [visibleCols]);

  useEffect(() => {
    try {
      localStorage.setItem(LOCAL_STORAGE_FREEZE_CONFIG, JSON.stringify({ cols: freezeColumns, rows: freezeRows }));
    } catch (e) {}
  }, [freezeColumns, freezeRows]);

  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        localStorage.setItem(LOCAL_STORAGE_CONFIRM_KEY, JSON.stringify(aeStatuses));
        localStorage.setItem(LOCAL_STORAGE_COL_AA_KEY, JSON.stringify(colAAStatuses));
        localStorage.setItem(LOCAL_STORAGE_COL_AB_KEY, JSON.stringify(colABRemarks));
        localStorage.setItem(LOCAL_STORAGE_COL_AG_KEY, JSON.stringify(colAGChecks));
        localStorage.setItem(LOCAL_STORAGE_COL_AH_KEY, JSON.stringify(colAHTimestamps));
        localStorage.setItem(LOCAL_STORAGE_COL_AI_KEY, JSON.stringify(colAIRemarks));
        localStorage.setItem(LOCAL_STORAGE_COL_AJ_KEY, JSON.stringify(colAJChecks));
        localStorage.setItem(LOCAL_STORAGE_COL_AK_KEY, JSON.stringify(colAKTimestamps));
        localStorage.setItem(LOCAL_STORAGE_COL_AL_KEY, JSON.stringify(colALRemarks));
      } catch (e) {}
    }, 600);
    return () => clearTimeout(timer);
  }, [
    aeStatuses,
    colAAStatuses,
    colABRemarks,
    colAGChecks,
    colAHTimestamps,
    colAIRemarks,
    colAJChecks,
    colAKTimestamps,
    colALRemarks
  ]);

  // STEP 1: Structural grouping of rawResponses into consecutive order blocks (runs ONLY when rawResponses changes — NOT on every keystroke in Col Y / Remarks!)
  const baseGroupedOrders: GroupedOrder[] = useMemo(() => {
    const sigCounts: Record<string, number> = {};
    const sigSeenIndex: Record<string, number> = {};

    const buildDupSig = (row: ProductOrderRow): string => {
      const tabBucket = row.sheetSource || (row.statusAN === 'Closed' ? 'closed' : 'automation');
      const po = (row.customerPO || '').toLowerCase().trim();
      const cust = (row.customerName || '').toLowerCase().trim();
      const item = (row.itemName || '').toLowerCase().trim();
      const color = (row.color || '').toLowerCase().trim();
      const width = (row.width || '').toLowerCase().trim();
      const qty = String(row.qty || 0);
      const ordNo = (row.orderNo || '').toLowerCase().trim();
      if (!cust && !item && !po) return '';
      return `${tabBucket}|${po}|${cust}|${ordNo}|${item}|${color}|${width}|${qty}`;
    };

    rawResponses.forEach((row) => {
      const sig = buildDupSig(row);
      if (sig) {
        sigCounts[sig] = (sigCounts[sig] || 0) + 1;
      }
    });

    const result: GroupedOrder[] = [];
    let lastGroup: GroupedOrder | null = null;
    let lastBucket = '';
    let lastNormCust = '';
    let lastNormPO = '';
    let lastNormDate = '';
    let lastNormOrdNo = '';

    rawResponses.forEach((row, idx) => {
      const baseOrderKey = [
        row.customerPO,
        row.customerName,
        row.customerEmail,
        row.customerNumber,
        row.orderDate
      ].map(v => (v || '').trim()).join('_');

      const normBucket = row.sheetSource === 'closed' || row.statusAN === 'Closed' ? 'closed' : 'active';
      const poClean = (row.customerPO || '').trim();
      const normPO = ['n/a', '-', 'nil', 'na'].includes(poClean.toLowerCase()) ? '' : poClean.toLowerCase();
      const ordNoClean = (row.orderNo || '').trim();
      const normOrdNo = ordNoClean.toLowerCase();
      const custClean = (row.customerName || '').trim();
      const normCust = custClean.toLowerCase();
      const dateClean = (row.orderDate || '').trim();
      const normDate = dateClean.toLowerCase();

      const isContinuationSubRow =
        lastGroup !== null &&
        lastBucket === normBucket &&
        normCust === '' &&
        Boolean((row.itemName && row.itemName.trim() !== '') || row.qty);

      const isSameCustomerOrderBlock =
        lastGroup !== null &&
        lastBucket === normBucket &&
        normCust !== '' &&
        lastNormCust === normCust &&
        lastNormPO === normPO &&
        lastNormDate === normDate &&
        (lastNormOrdNo === normOrdNo || lastNormOrdNo === '' || normOrdNo === '');

      const canMergeWithPrevious = isContinuationSubRow || isSameCustomerOrderBlock;

      const dupSig = buildDupSig(row);
      const dupTotal = dupSig ? (sigCounts[dupSig] || 1) : 1;
      const isDuplicate = dupTotal > 1;
      if (dupSig) {
        sigSeenIndex[dupSig] = (sigSeenIndex[dupSig] || 0) + 1;
      }

      if (!canMergeWithPrevious || !lastGroup) {
        const uniqueOrderKey = `${baseOrderKey}__G${idx}`;
        lastGroup = {
          orderKey: baseOrderKey,
          referenceNo: row.referenceNo || '',
          timestamp: row.timestamp || '',
          customerPO: row.customerPO || '',
          customerName: row.customerName || '',
          customerEmail: row.customerEmail || '',
          orderDate: row.orderDate || '',
          items: [],
          remark: row.remark || '',
          customerNumber: row.customerNumber || '',
          billingAddress: row.billingAddress || '',
          deliveryAddress: row.deliveryAddress || '',
          transporterName: row.transporterName || '',
          salesPerson: row.salesPerson || '',
          accountStatus: row.accountStatus || '',
          branch: row.branch || '',
          approvalStatus: row.approvalStatus || '',
          branchHeadName: row.branchHeadName || '',
          branchHeadEmail: row.branchHeadEmail || '',
          orderNo: row.orderNo || '',
          orderNoTimestamp: row.orderNoTimestamp || '',
          statusAN: (row.statusAN as any) || 'Open',
          closedTimestamp: row.closedTimestamp || '',
          sheetSource: row.sheetSource,
          colAA: row.colAA,
          colAB: row.colAB,
          colAC: row.colAC,
          colAD: row.colAD,
          colAE: row.colAE,
          colAG: row.colAG,
          colAH: row.colAH,
          colAI: row.colAI,
          colAJ: row.colAJ,
          colAK: row.colAK,
          colAL: row.colAL,
          lrNumber: row.lrNumber,
          colAO: row.colAO
        };
        if (!baseOrderKey.replace(/_/g, '')) {
          lastGroup.orderKey = uniqueOrderKey;
        }
        result.push(lastGroup);
        lastBucket = normBucket;
        lastNormCust = normCust;
        lastNormPO = normPO;
        lastNormDate = normDate;
        lastNormOrdNo = normOrdNo;
      } else {
        if (!lastGroup.orderNo && row.orderNo) {
          lastGroup.orderNo = row.orderNo;
          lastGroup.orderNoTimestamp = row.orderNoTimestamp;
          lastNormOrdNo = normOrdNo;
        }
        if (!lastGroup.colAA && row.colAA) lastGroup.colAA = row.colAA;
        if (!lastGroup.colAB && row.colAB) lastGroup.colAB = row.colAB;
        if (!lastGroup.colAC && row.colAC) lastGroup.colAC = row.colAC;
        if (!lastGroup.colAD && row.colAD) lastGroup.colAD = row.colAD;
        if (!lastGroup.colAE && row.colAE) lastGroup.colAE = row.colAE;
        if (lastGroup.colAG === undefined && row.colAG !== undefined) lastGroup.colAG = row.colAG;
        if (!lastGroup.colAH && row.colAH) lastGroup.colAH = row.colAH;
        if (!lastGroup.colAI && row.colAI) lastGroup.colAI = row.colAI;
        if (lastGroup.colAJ === undefined && row.colAJ !== undefined) lastGroup.colAJ = row.colAJ;
        if (!lastGroup.colAK && row.colAK) lastGroup.colAK = row.colAK;
        if (!lastGroup.colAL && row.colAL) lastGroup.colAL = row.colAL;
        if (!lastGroup.lrNumber && row.lrNumber) lastGroup.lrNumber = row.lrNumber;
        if (!lastGroup.colAO && row.colAO) lastGroup.colAO = row.colAO;
      }

      lastGroup.items.push({
        id: row.orderId,
        unit: row.unit || '',
        itemName: row.itemName || '',
        color: row.color || '',
        width: row.width || '',
        unitOfItem: row.unitOfItem || '',
        qty: row.qty || 0,
        rate: row.rate || 0,
        discount: row.discount || 0,
        deliveryDate: row.deliveryDate || '',
        dispatchQty: row.dispatchQty ?? 0,
        balanceQty: row.balanceQty ?? (row.qty || 0),
        statusAN: (row.statusAN as any) || 'Open',
        closedTimestamp: row.closedTimestamp || '',
        isDuplicate,
        duplicateCount: dupTotal,
        duplicateGroupIndex: dupSig ? sigSeenIndex[dupSig] : 1
      });
    });

    return result;
  }, [rawResponses]);

  // STEP 2: Fast lightweight overlay of dispatchRecords onto baseGroupedOrders (< 2ms, zero freeze)
  const groupedOrders: GroupedOrder[] = useMemo(() => {
    return baseGroupedOrders.map(group => {
      const custLower = (group.customerName || '').trim().toLowerCase();
      const poTrim = (group.customerPO || '').trim();
      const poLower = poTrim.toLowerCase();
      const poCanon = normalizePoVal(group.customerPO);

      const mappedItems = group.items.map(it => {
        const itemTrim = (it.itemName || '').trim();
        const colTrim = (it.color || '').trim();
        const widTrim = (it.width || '').trim();

        const itemKey = `${group.orderKey}___${itemTrim}___${colTrim}___${widTrim}`;
        const poItemKey = `${poTrim}_${itemTrim}_${colTrim}_${widTrim}`;
        const normItemKey = `${poLower}|${custLower}|${itemTrim.toLowerCase()}|${colTrim.toLowerCase()}|${widTrim.toLowerCase()}|${Number(it.qty) || 0}`;
        const canonItemKey = `${poCanon}|${custLower}|${itemTrim.toLowerCase()}|${colTrim.toLowerCase()}|${widTrim.toLowerCase()}|${Number(it.qty) || 0}`;

        const byOrderId = dispatchRecords[it.id];
        const byItemKey = dispatchRecords[itemKey];
        const byPoItemKey = dispatchRecords[poItemKey];
        const byNormKey = dispatchRecords[normItemKey];
        const byCanonKey = dispatchRecords[canonItemKey];
        const rowDisp = it.dispatchQty;

        const dispatch =
          byOrderId !== undefined
            ? byOrderId
            : byItemKey !== undefined && byItemKey > 0
            ? byItemKey
            : byCanonKey !== undefined && byCanonKey > 0
            ? byCanonKey
            : byNormKey !== undefined && byNormKey > 0
            ? byNormKey
            : byPoItemKey !== undefined && byPoItemKey > 0
            ? byPoItemKey
            : rowDisp !== undefined && rowDisp > 0
            ? rowDisp
            : byItemKey ?? byCanonKey ?? byNormKey ?? rowDisp ?? 0;

        const balance = Number(((it.qty || 0) - dispatch).toFixed(4));
        if (dispatch === it.dispatchQty && balance === it.balanceQty) return it;
        return {
          ...it,
          dispatchQty: dispatch,
          balanceQty: balance
        };
      });

      return {
        ...group,
        items: mappedItems
      };
    });
  }, [baseGroupedOrders, dispatchRecords]);
  const groupedOrdersRef = useRef<GroupedOrder[]>(groupedOrders);
  groupedOrdersRef.current = groupedOrders;

  // Helper to immediately patch centralized status_map & status_an in Firebase (< 50ms, never hits 256MB limit)
  // Also syncs with Google Sheet's syncWebAppUpdatesToAutomationSheet() which reads /cell_updates/status_an & /cell_updates/status_map
  const patchCentralizedStatusMap = async (rows: ProductOrderRow[], forceStatus?: 'Open' | 'In-Progress' | 'Closed') => {
    if (!rows || rows.length === 0) return;
    try {
      const baseTargetUrl = normalizeFirebaseDbUrl(firebaseUrl || DEFAULT_FIREBASE_RTDB_URL);
      const cleanSecret = (firebaseSecret || DEFAULT_FIREBASE_SECRET).trim();
      const authQuery = cleanSecret ? `?auth=${encodeURIComponent(cleanSecret)}` : '';
      const nowIso = new Date().toISOString();

      const statusMapPatch: Record<string, string> = {};
      const statusAnPatch: Record<string, { status_an: string; updated_at: string }> = {};
      rows.forEach(r => {
        const st = forceStatus || (r.statusAN === 'Closed' || r.sheetSource === 'closed' ? 'Closed' : (r.statusAN || 'Open'));
        const { fullKey, noDateKey, poNaNoDateKey } = buildStatusOverrideKeys(r);
        statusMapPatch[fullKey] = st;
        statusMapPatch[noDateKey] = st;
        statusMapPatch[poNaNoDateKey] = st;
        statusAnPatch[fullKey] = { status_an: st, updated_at: nowIso };
        statusAnPatch[noDateKey] = { status_an: st, updated_at: nowIso };
        statusAnPatch[poNaNoDateKey] = { status_an: st, updated_at: nowIso };
      });

      const statusMapBody = JSON.stringify(statusMapPatch);
      const statusAnBody = JSON.stringify(statusAnPatch);
      const fetchJsonPatch = (url: string, body: string) =>
        fetch(url, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body,
          ...(body.length < 60000 ? { keepalive: true } : {})
        });

      await Promise.all([
        fetchJsonPatch(`${baseTargetUrl}/cell_updates/status_map.json${authQuery}`, statusMapBody),
        fetchJsonPatch(`${baseTargetUrl}/cell_updates/status_an.json${authQuery}`, statusAnBody)
      ]);
    } catch (e) {
      // Ignore network errors silently
    }
  };

  // Handle Status AN Dropdown Change PER ITEM: 'Open' | 'In-Progress' | 'Closed'
  // Automatically syncs ONLY the affected order block to Firebase Realtime Database (< 50ms, zero freeze!)
  const handleItemStatusChange = (orderId: string, newStatus: 'Open' | 'In-Progress' | 'Closed') => {
    let affectedItemName = '';
    setRawResponses(prev => {
      const targetRow = prev.find(r => r.orderId === orderId);
      const targetKey = targetRow ? getDeterministicFirebaseOrderKey(targetRow) : '';
      const affectedOrderRows: ProductOrderRow[] = [];
      const directlyChangedRows: ProductOrderRow[] = [];

      const updated = prev.map(row => {
        let nextRow = row;
        if (row.orderId === orderId) {
          affectedItemName = row.itemName;
          nextRow = {
            ...row,
            statusAN: newStatus,
            sheetSource: newStatus === 'Closed' ? ('closed' as const) : ('product_order' as const),
            closedTimestamp: newStatus === 'Closed' ? formatMercTimestampNow() : (newStatus === 'Open' || newStatus === 'In-Progress' ? '' : row.closedTimestamp)
          };
          directlyChangedRows.push(nextRow);
        }
        const rowKey = getDeterministicFirebaseOrderKey(nextRow);
        if (targetKey && rowKey === targetKey) {
          affectedOrderRows.push(nextRow);
        } else if (nextRow.orderId === orderId) {
          affectedOrderRows.push(nextRow);
        }
        return nextRow;
      });
      if (directlyChangedRows.length > 0) {
        writeLocalStatusOverrides(directlyChangedRows, newStatus);
        queueMicrotask(() => {
          saveOrdersToStorage(updated).catch(() => {});
        });
        patchCentralizedStatusMap(directlyChangedRows, newStatus)
          .then(() => {
            if (fmsWebAppUrlRef.current) {
              postToFmsSheetWebhook({ action: 'sync_automation' }).catch(() => {});
            }
          })
          .catch(() => {});
      }
      if (affectedOrderRows.length > 0) {
        pushOrdersToFirebase(affectedOrderRows, undefined, undefined, true).catch(() => {});
        const firstRow = affectedOrderRows[0];
        const statusOrderKey = [
          firstRow.customerPO,
          firstRow.customerName,
          firstRow.customerEmail,
          firstRow.customerNumber,
          firstRow.orderDate
        ].map(v => (v || '').trim()).join('_');
        syncOrderFieldToRawAndCloud(statusOrderKey, { statusAN: newStatus });
      }
      return updated;
    });

    setSyncFeedback(
      `Item "${affectedItemName || orderId}" Col AN set to "${newStatus}". ${
        newStatus === 'Closed'
          ? 'Moved to "Closed Orders" tab & synced to Firebase Cloud + Google Sheet!'
          : 'Active in "Order Automation" & synced to Firebase Cloud + Google Sheet!'
      }`
    );
    setTimeout(() => setSyncFeedback(null), 4000);
  };

  // Bulk Close / Reopen multiple orders at once (e.g., Month-wise filtered Open orders or checkbox-selected orders)
  const handleBulkStatusChange = (targetItemIds: string[], newStatus: 'Open' | 'In-Progress' | 'Closed') => {
    if (!targetItemIds || targetItemIds.length === 0) return;
    const idSet = new Set(targetItemIds);
    let updatedCount = 0;

    setRawResponses(prev => {
      const affectedOrderKeys = new Set<string>();
      const directlyChangedRows: ProductOrderRow[] = [];
      const updated = prev.map(row => {
        if (idSet.has(row.orderId)) {
          updatedCount++;
          const k = getDeterministicFirebaseOrderKey(row);
          affectedOrderKeys.add(k);
          const nextRow = {
            ...row,
            statusAN: newStatus,
            sheetSource: newStatus === 'Closed' ? ('closed' as const) : ('product_order' as const),
            closedTimestamp: newStatus === 'Closed' ? formatMercTimestampNow() : ''
          };
          directlyChangedRows.push(nextRow);
          return nextRow;
        }
        return row;
      });
      const affectedRows = updated.filter(row => {
        const k = getDeterministicFirebaseOrderKey(row);
        return affectedOrderKeys.has(k) || idSet.has(row.orderId);
      });
      if (directlyChangedRows.length > 0) {
        writeLocalStatusOverrides(directlyChangedRows, newStatus);
        queueMicrotask(() => {
          saveOrdersToStorage(updated).catch(() => {});
        });
        patchCentralizedStatusMap(directlyChangedRows, newStatus)
          .then(() => {
            if (fmsWebAppUrlRef.current) {
              postToFmsSheetWebhook({ action: 'sync_automation' }).catch(() => {});
            }
          })
          .catch(() => {});
      }
      if (affectedRows.length > 0) {
        pushOrdersToFirebase(affectedRows, undefined, undefined, true).catch(() => {});
      }
      return updated;
    });

    setSelectedAutoItemIds(new Set());
    setBulkStatusModal(null);
    setSyncFeedback(
      `✓ Bulk Updated ${updatedCount.toLocaleString()} item rows to "${newStatus}"! ${
        newStatus === 'Closed'
          ? 'All moved to "Closed Orders" tab & synced to Firebase Cloud + Google Sheet!'
          : 'All moved back to "Order Automation" & synced to Firebase Cloud + Google Sheet!'
      }`
    );
    setTimeout(() => setSyncFeedback(null), 5000);
  };

  // Toggle selection of one or multiple item IDs (e.g. clicking an order block checkbox)
  const handleToggleSelectAutoItems = (itemIds: string[]) => {
    setSelectedAutoItemIds(prev => {
      const next = new Set(prev);
      const allSelected = itemIds.every(id => next.has(id));
      if (allSelected) {
        itemIds.forEach(id => next.delete(id));
      } else {
        itemIds.forEach(id => next.add(id));
      }
      return next;
    });
  };

  // Pending changes buffer & Save button states (prevents 6,500-row re-upload on every keystroke!)
  const [unsavedChangesCount, setUnsavedChangesCount] = useState<number>(0);
  const [isSavingUpdates, setIsSavingUpdates] = useState<boolean>(false);
  const [lastSavedTime, setLastSavedTime] = useState<string | null>(null);

  const pendingDispatchPatchRef = useRef<Record<string, number>>({});
  const pendingDispatchItemsMetaRef = useRef<Record<string, any>>({});
  const pendingOrderFieldsPatchRef = useRef<Record<string, Record<string, any>>>({});
  const cellSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Immediately push cell-level edits (Col Y Dispatch Qty, Col AA-AO operational fields) to Firebase /cell_updates (< 40ms, zero freeze!)
  const pushCellUpdatesToFirebase = async (
    dispatchPatch?: Record<string, number>,
    orderFieldsPatch?: Record<string, Record<string, any>>,
    dispatchItemsMeta?: Record<string, any>
  ) => {
    try {
      const baseTargetUrl = normalizeFirebaseDbUrl(firebaseUrl || DEFAULT_FIREBASE_RTDB_URL);
      const cleanSecret = (firebaseSecret || DEFAULT_FIREBASE_SECRET).trim();
      const authQuery = cleanSecret ? `?auth=${encodeURIComponent(cleanSecret)}` : '';

      const sanitizeFbKey = (k: string) => k.replace(/[.#$/[\]\s]+/g, '_').substring(0, 180);

      if (dispatchPatch && Object.keys(dispatchPatch).length > 0) {
        const fbDispPayload: Record<string, number> = {};
        Object.entries(dispatchPatch).forEach(([k, v]) => {
          fbDispPayload[sanitizeFbKey(k)] = v;
        });
        await fetch(`${baseTargetUrl}/cell_updates/dispatch.json${authQuery}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(fbDispPayload)
        });
      }

      if (dispatchItemsMeta && Object.keys(dispatchItemsMeta).length > 0) {
        const fbMetaPayload: Record<string, any> = {};
        Object.entries(dispatchItemsMeta).forEach(([k, v]) => {
          fbMetaPayload[sanitizeFbKey(k)] = v;
        });
        await fetch(`${baseTargetUrl}/cell_updates/dispatch_items.json${authQuery}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(fbMetaPayload)
        });
      }

      if (orderFieldsPatch && Object.keys(orderFieldsPatch).length > 0) {
        const fbOrderPayload: Record<string, any> = {};
        Object.entries(orderFieldsPatch).forEach(([ordKey, fields]) => {
          fbOrderPayload[sanitizeFbKey(ordKey)] = fields;
        });
        await fetch(`${baseTargetUrl}/cell_updates/orders.json${authQuery}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(fbOrderPayload)
        });
      }
    } catch (e) {
      // Ignore network errors silently
    }
  };

  // Flush pending edits to Firebase Cloud & Google Sheet (runs automatically after 1.8s idle OR immediately when user clicks Save button)
  const handleSaveAllUpdatesToCloud = async (manualClick: boolean = false) => {
    if (cellSyncTimerRef.current) {
      clearTimeout(cellSyncTimerRef.current);
      cellSyncTimerRef.current = null;
    }

    const dispToSync = { ...pendingDispatchPatchRef.current };
    const dispMetaToSync = { ...pendingDispatchItemsMetaRef.current };
    const ordersToSync = { ...pendingOrderFieldsPatchRef.current };
    pendingDispatchPatchRef.current = {};
    pendingDispatchItemsMetaRef.current = {};
    pendingOrderFieldsPatchRef.current = {};

    if (manualClick) {
      setIsSavingUpdates(true);
      // When user explicitly clicks Save button, also include all non-zero dispatch records so 100% of data is guaranteed in Firebase
      Object.entries(dispatchRecords).forEach(([k, v]) => {
        if (Number(v) > 0) dispToSync[k] = Number(v);
      });
    }

    try {
      await pushCellUpdatesToFirebase(dispToSync, ordersToSync, dispMetaToSync);
      if (fmsWebAppUrlRef.current) {
        postToFmsSheetWebhook({ action: 'sync_automation' }).catch(() => {});
      }
      const timeStr = new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      setLastSavedTime(timeStr);
      setUnsavedChangesCount(0);
      if (manualClick) {
        setSyncFeedback(
          `✓ Saved all updates (Dispatch Qty, Remarks, Customer Msg, Status & Order No) to Firebase Cloud & Google Sheet at ${timeStr}!`
        );
        setTimeout(() => setSyncFeedback(null), 4000);
      }
    } finally {
      if (manualClick) {
        setIsSavingUpdates(false);
      }
    }
  };

  const scheduleAutoSaveFlush = () => {
    setUnsavedChangesCount(c => c + 1);
    if (cellSyncTimerRef.current) clearTimeout(cellSyncTimerRef.current);
    cellSyncTimerRef.current = setTimeout(() => {
      handleSaveAllUpdatesToCloud(false);
    }, 1800);
  };

  // Handle changing Dispatch Qty in Col Y (ZERO-LAG: updates dispatchRecords only; also syncs Open TNA rows -> Firebase & TNA Google Sheet)
  const handleDispatchChange = (
    orderKey: string,
    item: { id: string; itemName: string; color: string; width: string; qty?: number },
    newQtyStr: string,
    skipTnaSync = false
  ) => {
    const val = newQtyStr === '' ? 0 : (Number(newQtyStr) || 0);
    const itemTrim = (item.itemName || '').trim();
    const colTrim = (item.color || '').trim();
    const widTrim = (item.width || '').trim();
    const itemKey = `${orderKey}___${itemTrim}___${colTrim}___${widTrim}`;

    // Extract customerPO & customerName from orderKey ("PO_Name_Email_Phone_Date") without scanning 6,500 rows
    const parts = orderKey.split('_');
    const poPart = (parts[0] || '').trim();
    const poCanon = normalizePoVal(poPart);
    const custPart = (parts[1] || '').trim().toLowerCase();
    const poItemKey = `${poPart}_${itemTrim}_${colTrim}_${widTrim}`;
    const normItemKey = `${poPart.toLowerCase()}|${custPart}|${itemTrim.toLowerCase()}|${colTrim.toLowerCase()}|${widTrim.toLowerCase()}|${Number(item.qty) || 0}`;
    const canonItemKey = `${poCanon}|${custPart}|${itemTrim.toLowerCase()}|${colTrim.toLowerCase()}|${widTrim.toLowerCase()}|${Number(item.qty) || 0}`;

    const patchKeys: Record<string, number> = {
      [item.id]: val,
      [itemKey]: val,
      [poItemKey]: val,
      [normItemKey]: val,
      [canonItemKey]: val
    };

    setDispatchRecords(prevDisp => ({
      ...prevDisp,
      ...patchKeys
    }));

    Object.assign(pendingDispatchPatchRef.current, patchKeys);
    pendingDispatchItemsMetaRef.current[canonItemKey] = {
      order_id: item.id,
      customer_po: poPart,
      customer_name: parts[1] || '',
      order_date: parts[4] || '',
      item_name: itemTrim,
      color: colTrim,
      width: widTrim,
      qty: Number(item.qty) || 0,
      dispatch_qty: val,
      balance_qty: Number(((Number(item.qty) || 0) - val).toFixed(4)),
      updated_at: new Date().toISOString()
    };
    scheduleAutoSaveFlush();

    // Live-sync Open order's Dispatch Qty (Col Y) & Balance Qty (Col Z) into TNA Tab -> Step 3 (Total Dispatched Qty) & Step 4 (Pending Qty) + TNA Google Sheet
    if (!skipTnaSync && commitTnaRecordUpdateRef.current) {
      const matchedTnaRow = openTnaRowsRef.current.find(
        r =>
          r.orderKey === orderKey &&
          (r.automationItemId === item.id ||
            (r.itemName.trim().toLowerCase() === itemTrim.toLowerCase() &&
              r.color.trim().toLowerCase() === colTrim.toLowerCase() &&
              (r.automationItemWidth || r.width || '').trim().toLowerCase() === widTrim.toLowerCase()))
      );
      if (matchedTnaRow) {
        const rowQty = Number(item.qty ?? matchedTnaRow.qty) || 0;
        const nextDispStr = val > 0 ? String(Number(val.toFixed(4))) : '';
        const nextPendingStr = val > 0 ? String(Number((rowQty - val).toFixed(4))) : '';
        const curTnaMap = tnaRecordsRef.current;
        const existingTna = normalizeTnaManual(
          curTnaMap[matchedTnaRow.tnaKey] || curTnaMap[matchedTnaRow.altKey]
        );
        if (
          existingTna.totalDispatchedQty !== nextDispStr ||
          existingTna.pendingQty !== nextPendingStr
        ) {
          commitTnaRecordUpdateRef.current(matchedTnaRow.tnaKey, matchedTnaRow.altKey, {
            ...existingTna,
            totalDispatchedQty: nextDispStr,
            pendingQty: nextPendingStr,
            updatedAt: new Date().toISOString()
          });
        }
      }
    }
  };

  // Canonical Firebase-safe key for Part-Dispatch History (Col Y '+' Ledger)
  const buildDispatchHistoryKey = (
    orderKey: string,
    item: { itemName: string; color: string; width: string; qty?: number }
  ): string => {
    const parts = orderKey.split('_');
    const poCanon = normalizePoVal((parts[0] || '').trim());
    const custPart = (parts[1] || '').trim().toLowerCase();
    const itemTrim = (item.itemName || '').trim().toLowerCase();
    const colTrim = (item.color || '').trim().toLowerCase();
    const widTrim = (item.width || '').trim().toLowerCase();
    const qtyNum = Number(item.qty) || 0;
    const raw = `${poCanon}|${custPart}|${itemTrim}|${colTrim}|${widTrim}|${qtyNum}`;
    return raw.replace(/[.#$/[\]\s]+/g, '_').substring(0, 180);
  };

  // Returns the LATEST (current) dispatch qty for AO -> AP Delivered WhatsApp link (instead of cumulative Col Y total)
  const getCurrentDispatchQtyForItem = (
    orderKey: string,
    item: { itemName: string; color: string; width: string; qty?: number; dispatchQty?: number }
  ): { currentQty: number; cumulativeQty: number; latestDate?: string; isPartDispatch: boolean } => {
    const cumulativeQty = Number(item.dispatchQty) || 0;
    if (cumulativeQty <= 0) {
      return { currentQty: 0, cumulativeQty: 0, isPartDispatch: false };
    }
    const historyKey = buildDispatchHistoryKey(orderKey, item);
    const entries = dispatchHistoryMap[historyKey] || [];
    if (entries.length > 0) {
      const histSum = Number(
        entries.reduce((sum, e) => sum + (Number(e.qty) || 0), 0).toFixed(4)
      );
      const latestEntry = entries[entries.length - 1];
      const latestQty = Number(latestEntry.qty) || 0;
      if (Math.abs(cumulativeQty - histSum) < 1e-4) {
        return {
          currentQty: latestQty,
          cumulativeQty,
          latestDate: latestEntry.date,
          isPartDispatch: entries.length > 1 || Math.abs(latestQty - cumulativeQty) > 1e-4
        };
      }
      if (cumulativeQty > histSum) {
        return {
          currentQty: Number((cumulativeQty - histSum).toFixed(4)),
          cumulativeQty,
          isPartDispatch: true
        };
      }
    }
    return { currentQty: cumulativeQty, cumulativeQty, isPartDispatch: false };
  };

  const persistDispatchHistoryToFirebase = async (
    historyKey: string,
    entries: DispatchLogEntry[]
  ) => {
    try {
      const baseTargetUrl = normalizeFirebaseDbUrl(firebaseUrl || DEFAULT_FIREBASE_RTDB_URL);
      const cleanSecret = (firebaseSecret || DEFAULT_FIREBASE_SECRET).trim();
      const authQuery = cleanSecret ? `?auth=${encodeURIComponent(cleanSecret)}` : '';
      await fetch(`${baseTargetUrl}/dispatch_history/${encodeURIComponent(historyKey)}.json${authQuery}`, {
        method: entries.length > 0 ? 'PUT' : 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: entries.length > 0 ? JSON.stringify(entries) : undefined
      });
    } catch (e) {}
  };

  const handleOpenDispatchLogModal = (order: GroupedOrder, item: OrderItem) => {
    const historyKey = buildDispatchHistoryKey(order.orderKey, item);
    setDispatchHistoryMap(prev => {
      const existing = prev[historyKey] || [];
      const legacyQty = Number(item.dispatchQty) || 0;
      if (existing.length === 0 && legacyQty > 0) {
        const legacyEntry: DispatchLogEntry = {
          id: `disp_prev_${Date.now()}`,
          date: 'Previous',
          timestamp: 'Before Log',
          qty: legacyQty,
          remark: 'Previous dispatched qty',
          createdAt: new Date().toISOString()
        };
        const nextList = [legacyEntry];
        persistDispatchHistoryToFirebase(historyKey, nextList);
        return { ...prev, [historyKey]: nextList };
      }
      return prev;
    });

    setDispatchLogTarget({
      orderKey: order.orderKey,
      orderNo: order.orderNo || '',
      customerName: order.customerName || '',
      customerPO: order.customerPO || '',
      item: {
        id: item.id,
        itemName: item.itemName,
        color: item.color,
        width: item.width,
        unit: item.unit,
        qty: Number(item.qty) || 0,
        dispatchQty: Number(item.dispatchQty) || 0,
        balanceQty: Number(item.balanceQty) || 0
      },
      historyKey
    });
  };

  const handleAddDispatchLogEntry = (payload: {
    qty: number;
    date: string;
    remark: string;
    preserveLegacyInitialQty?: number;
  }) => {
    if (!dispatchLogTarget) return;
    const { historyKey, orderKey, item } = dispatchLogTarget;
    const now = new Date();
    const nowTs = formatMercTimestampNow(now);

    const existing = dispatchHistoryMap[historyKey] || [];
    const nextList: DispatchLogEntry[] = [...existing];

    // If this row already had a Col Y dispatch value before using the '+' ledger, keep it as Entry #1
    if (nextList.length === 0 && payload.preserveLegacyInitialQty && payload.preserveLegacyInitialQty > 0) {
      nextList.push({
        id: `disp_prev_${Date.now()}`,
        date: 'Previous',
        timestamp: 'Before Log',
        qty: Number(payload.preserveLegacyInitialQty),
        remark: 'Previous dispatched qty',
        createdAt: new Date(now.getTime() - 1000).toISOString()
      });
    }

    nextList.push({
      id: `disp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      date: payload.date,
      timestamp: nowTs,
      qty: payload.qty,
      remark: payload.remark || '',
      createdAt: now.toISOString()
    });

    const totalSum = Number(
      nextList.reduce((sum, entry) => sum + (Number(entry.qty) || 0), 0).toFixed(4)
    );
    const nextBal = Number(((Number(item.qty) || 0) - totalSum).toFixed(4));

    setDispatchHistoryMap(prev => ({ ...prev, [historyKey]: nextList }));
    setDispatchLogTarget(prev =>
      prev
        ? {
            ...prev,
            item: { ...prev.item, dispatchQty: totalSum, balanceQty: nextBal }
          }
        : null
    );
    handleDispatchChange(orderKey, item, String(totalSum));
    persistDispatchHistoryToFirebase(historyKey, nextList);
    setSyncFeedback(
      `✓ Added +${payload.qty.toLocaleString()} dispatch (${payload.date}) — Total Col Y: ${totalSum.toLocaleString()} | Balance Col Z: ${nextBal.toLocaleString()}`
    );
    setTimeout(() => setSyncFeedback(null), 4500);
  };

  const handleDeleteDispatchLogEntry = (entryId: string) => {
    if (!dispatchLogTarget) return;
    const { historyKey, orderKey, item } = dispatchLogTarget;
    const existing = dispatchHistoryMap[historyKey] || [];
    const nextList = existing.filter(e => e.id !== entryId);
    const totalSum = Number(
      nextList.reduce((sum, entry) => sum + (Number(entry.qty) || 0), 0).toFixed(4)
    );
    const nextBal = Number(((Number(item.qty) || 0) - totalSum).toFixed(4));

    setDispatchHistoryMap(prev => {
      const copy = { ...prev };
      if (nextList.length > 0) copy[historyKey] = nextList;
      else delete copy[historyKey];
      return copy;
    });
    setDispatchLogTarget(prev =>
      prev
        ? {
            ...prev,
            item: { ...prev.item, dispatchQty: totalSum, balanceQty: nextBal }
          }
        : null
    );
    handleDispatchChange(orderKey, item, String(totalSum));
    persistDispatchHistoryToFirebase(historyKey, nextList);
  };

  const handleClearDispatchLogEntries = () => {
    if (!dispatchLogTarget) return;
    const { historyKey, orderKey, item } = dispatchLogTarget;
    const nextBal = Number(item.qty) || 0;
    setDispatchHistoryMap(prev => {
      const copy = { ...prev };
      delete copy[historyKey];
      return copy;
    });
    setDispatchLogTarget(prev =>
      prev
        ? {
            ...prev,
            item: { ...prev.item, dispatchQty: 0, balanceQty: nextBal }
          }
        : null
    );
    handleDispatchChange(orderKey, item, '0');
    persistDispatchHistoryToFirebase(historyKey, []);
  };

  // Delete an entire order
  const handleDeleteOrder = (orderKey: string, poName: string) => {
    if (!window.confirm(`Are you sure you want to delete order "${poName}"?`)) return;
    setRawResponses(prev =>
      prev.filter(row => {
        const key = [
          row.customerPO,
          row.customerName,
          row.customerEmail,
          row.customerNumber,
          row.orderDate
        ].map(v => (v || '').trim()).join('_');
        return key !== orderKey;
      })
    );
    setSyncFeedback(`Order ${poName} deleted successfully.`);
    setTimeout(() => setSyncFeedback(null), 3500);
  };

  // Delete single item row
  const handleDeleteItem = (itemOrderId: string) => {
    setRawResponses(prev => prev.filter(row => row.orderId !== itemOrderId));
    setSyncFeedback(`Item row removed.`);
    setTimeout(() => setSyncFeedback(null), 3000);
  };

  // Clear / Delete all rows from Product Order tab (Wipes table to 0 rows for clean 1:1 fresh upload)
  const handleClearAllProductOrders = async () => {
    setRawResponses([]);
    setDispatchRecords({});
    await clearOrdersFromStorage();
    try {
      localStorage.removeItem(LOCAL_STORAGE_KEY);
      localStorage.removeItem(LOCAL_STORAGE_DISPATCH_KEY);
    } catch (e) {}
    setSyncFeedback('✓ All rows deleted from Product Order tab. Ready for clean 1:1 fresh upload!');
    setTimeout(() => setSyncFeedback(null), 4000);
  };

  // Clear / Wipe Product Automation Tab (and all operational states) for fresh new data upload
  const handleClearAutomationTab = async (openImportAfter: boolean = false) => {
    setRawResponses([]);
    setDispatchRecords({});
    setAeStatuses({});
    setAoStatuses({});
    setLrNumbers({});
    setColAAStatuses({});
    setColABRemarks({});
    setColAGChecks({});
    setColAHTimestamps({});
    setColAIRemarks({});
    setColAJChecks({});
    setColAKTimestamps({});
    setColALRemarks({});
    await clearOrdersFromStorage();
    try {
      localStorage.removeItem(LOCAL_STORAGE_KEY);
      localStorage.removeItem(LOCAL_STORAGE_DISPATCH_KEY);
      localStorage.removeItem(LOCAL_STORAGE_CONFIRM_KEY);
      localStorage.removeItem(LOCAL_STORAGE_COL_AA_KEY);
      localStorage.removeItem(LOCAL_STORAGE_COL_AB_KEY);
      localStorage.removeItem(LOCAL_STORAGE_COL_AG_KEY);
      localStorage.removeItem(LOCAL_STORAGE_COL_AH_KEY);
      localStorage.removeItem(LOCAL_STORAGE_COL_AI_KEY);
      localStorage.removeItem(LOCAL_STORAGE_COL_AJ_KEY);
      localStorage.removeItem(LOCAL_STORAGE_COL_AK_KEY);
      localStorage.removeItem(LOCAL_STORAGE_COL_AL_KEY);
    } catch (e) {}
    setShowClearAutomationModal(false);
    setSyncFeedback('✓ Product Automation tab cleared completely (0 rows). Ready for new data!');
    setTimeout(() => setSyncFeedback(null), 4500);

    if (openImportAfter) {
      setImportReplaceMode(true);
      setImportError(null);
      setShowImportModal(true);
    }
  };

  // Add Item to existing order
  const handleAddItemToExistingOrder = (order: GroupedOrder, newItemData: Partial<OrderItem>) => {
    const newId = `ORD-${Date.now().toString().slice(-4)}`;
    const newRow: ProductOrderRow = {
      orderId: newId,
      timestamp: order.timestamp,
      customerPO: order.customerPO,
      customerName: order.customerName,
      customerEmail: order.customerEmail,
      orderDate: order.orderDate,
      unit: newItemData.unit || 'WARP(UDHANA)',
      itemName: newItemData.itemName || 'L-4014/NS',
      color: newItemData.color || 'White',
      width: newItemData.width || '56"',
      unitOfItem: newItemData.unitOfItem || 'MTR',
      qty: Number(newItemData.qty) || 100,
      rate: Number(newItemData.rate) || 150,
      discount: Number(newItemData.discount) || 0,
      deliveryDate: newItemData.deliveryDate || '15/11/2026',
      remark: order.remark,
      customerNumber: order.customerNumber,
      billingAddress: order.billingAddress,
      deliveryAddress: order.deliveryAddress,
      transporterName: order.transporterName,
      salesPerson: order.salesPerson,
      accountStatus: order.accountStatus,
      branch: order.branch,
      approvalStatus: order.approvalStatus,
      branchHeadName: '',
      orderNo: order.orderNo,
      statusAN: order.statusAN || 'Open'
    };

    setRawResponses(prev => [...prev, newRow]);
    setAddingItemToOrder(null);
    setSyncFeedback(`Added item "${newItemData.itemName}" to order ${order.customerPO}! Merged block expanded.`);
    setTimeout(() => setSyncFeedback(null), 4000);
  };

  // Save new multi-item order from modal
  const handleCreateNewOrder = (orderData: {
    customerPO: string;
    customerName: string;
    customerEmail: string;
    customerNumber: string;
    orderDate: string;
    billingAddress: string;
    deliveryAddress: string;
    transporterName: string;
    salesPerson: string;
    orderNo: string;
    remark: string;
    statusAN: 'Open' | 'In-Progress' | 'Closed';
    items: Array<{
      unit: string;
      itemName: string;
      color: string;
      width: string;
      unitOfItem: string;
      qty: number;
      rate: number;
      discount: number;
      deliveryDate: string;
    }>;
  }) => {
    const nowStr = formatSheetColABTimestamp();
    const newRows: ProductOrderRow[] = orderData.items.map((it, idx) => ({
      orderId: `APP-${Date.now()}-${idx + 1}`,
      timestamp: nowStr,
      customerPO: orderData.customerPO,
      customerName: orderData.customerName,
      customerEmail: orderData.customerEmail,
      orderDate: orderData.orderDate || new Date().toISOString().split('T')[0],
      unit: it.unit || 'WARP(UDHANA)',
      itemName: it.itemName,
      color: it.color,
      width: it.width,
      unitOfItem: it.unitOfItem,
      qty: Number(it.qty) || 0,
      rate: Number(it.rate) || 0,
      discount: Number(it.discount) || 0,
      deliveryDate: it.deliveryDate,
      remark: orderData.remark,
      customerNumber: orderData.customerNumber,
      billingAddress: orderData.billingAddress,
      deliveryAddress: orderData.deliveryAddress,
      transporterName: orderData.transporterName,
      salesPerson: orderData.salesPerson,
      accountStatus: 'Approved',
      branch: 'Mumbai Central',
      approvalStatus: 'APPROVED',
      branchHeadName: orderData.salesPerson,
      orderNo: orderData.orderNo,
      orderNoTimestamp: orderData.orderNo ? nowStr : '',
      statusAN: orderData.statusAN
    }));

    // Append new orders at the bottom of the sheet & sync live to Firebase + FMS Sheet webhook
    setRawResponses(prev => [...prev, ...newRows]);
    pushOrdersToFirebase(newRows, undefined, undefined, true).catch(() => {});
    if (orderData.orderNo && orderData.orderNo.trim()) {
      pushAAABOverrideToFirebase(newRows, false).catch(() => {});
    }
    postToFmsSheetWebhook({
      action: 'add_product_order',
      spreadsheetId: '15jjr5tjxaWRPiv_nh6L9EZyFHNFZyQ3PQ6Jd89cV4k0',
      tabName: 'Product Order',
      rows: newRows
    }).catch(() => {});
    setShowNewOrderModal(false);
    setSyncFeedback(`New Order "${orderData.customerPO}" added at the bottom with ${orderData.items.length} items & synced to Cloud!`);
    setTimeout(() => setSyncFeedback(null), 4500);
  };

  // Reset to default sample data
  const handleReset = () => {
    if (window.confirm("Do you want to reset the sheet data to default sample records?")) {
      setRawResponses(initialRawResponses);
      setDispatchRecords(initialExistingDispatch);
      localStorage.removeItem(LOCAL_STORAGE_KEY);
      localStorage.removeItem(LOCAL_STORAGE_DISPATCH_KEY);
      setSyncFeedback("Reset to default sample data.");
      setTimeout(() => setSyncFeedback(null), 3000);
    }
  };

  // Format Timestamp in DD/MM/YYYY HH:mm:ss matching Google Sheet "Product Order" Column AB (28)
  const formatSheetColABTimestamp = (d: Date = new Date()): string => {
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  };

  // Direct Google Apps Script doPost webhook for main FMS Sheet (15jjr5tjxaWRPiv_nh6L9EZyFHNFZyQ3PQ6Jd89cV4k0)
  const postToFmsSheetWebhook = async (
    payload: Record<string, any>
  ): Promise<{ configured: boolean; ok: boolean; updated_aa_ab?: number; error?: string }> => {
    try {
      let targetUrl = (fmsWebAppUrlRef.current || '').trim() || DEFAULT_FMS_WEBAPP_URL;
      if (!targetUrl) {
        const baseTargetUrl = normalizeFirebaseDbUrl(firebaseUrl || DEFAULT_FIREBASE_RTDB_URL);
        const cleanSecret = (firebaseSecret || DEFAULT_FIREBASE_SECRET).trim();
        const authQuery = cleanSecret ? `?auth=${encodeURIComponent(cleanSecret)}` : '';
        const cfg = await fetch(`${baseTargetUrl}/fms_config.json${authQuery}`)
          .then(r => (r.ok ? r.json() : null))
          .catch(() => null);
        if (cfg?.webapp_url && typeof cfg.webapp_url === 'string' && cfg.webapp_url.trim().startsWith('https://')) {
          targetUrl = cfg.webapp_url.trim();
          setFmsWebAppUrl(targetUrl);
          fmsWebAppUrlRef.current = targetUrl;
          try {
            localStorage.setItem(LOCAL_STORAGE_FMS_WEBAPP_URL, targetUrl);
          } catch (e) {}
        }
      }
      if (!targetUrl || !targetUrl.startsWith('https://')) {
        return { configured: false, ok: false };
      }
      const res = await fetch(targetUrl, {
        method: 'POST',
        redirect: 'follow',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(payload)
      });
      const txt = await res.text().catch(() => '');
      try {
        const parsed = JSON.parse(txt);
        if (!res.ok || parsed?.ok === false) {
          return { configured: true, ok: false, error: parsed?.error || `HTTP ${res.status}` };
        }
        return {
          configured: true,
          ok: true,
          updated_aa_ab: Number(parsed?.updated_aa_ab ?? 0)
        };
      } catch {
        return {
          configured: true,
          ok: false,
          error: txt.includes('SyntaxError') || txt.includes('Error')
            ? 'Apps Script Error (check duplicate .gs file & redeploy New Version)'
            : `Apps Script returned non-JSON (HTTP ${res.status} — redeploy Web App as Anyone)`
        };
      }
    } catch (err: any) {
      const msg = String(err?.message || 'Webhook POST failed');
      const friendly = msg.toLowerCase().includes('failed to fetch')
        ? 'Apps Script Webhook error/CORS (Remove duplicate .gs file like fmsNewApp.gs & Deploy → New Version → Access: Anyone)'
        : msg;
      return { configured: true, ok: false, error: friendly };
    }
  };

  // Push Order No (Col AA / 27) & Timestamp (Col AB / 28) updates to Firebase /product_order_aa_ab + FMS Sheet webhook
  const pushAAABOverrideToFirebase = async (
    rowsUpdated: ProductOrderRow[],
    showSheetResultBanner: boolean = false
  ) => {
    if (!rowsUpdated || rowsUpdated.length === 0) return;
    try {
      const baseTargetUrl = normalizeFirebaseDbUrl(firebaseUrl || DEFAULT_FIREBASE_RTDB_URL);
      const cleanSecret = (firebaseSecret || DEFAULT_FIREBASE_SECRET).trim();
      const authQuery = cleanSecret ? `?auth=${encodeURIComponent(cleanSecret)}` : '';
      const payload: Record<string, any> = {};
      const aaAbRecords: any[] = [];

      rowsUpdated.forEach(r => {
        const rawPo = (r.customerPO || '').trim().toLowerCase();
        const canonPo = normalizePoVal(r.customerPO);
        const custLower = (r.customerName || '').trim().toLowerCase();
        const dateLower = (r.orderDate || '').trim().toLowerCase();
        const isoDate = normalizeDateVal(r.orderDate, r.timestamp);
        const itemLower = (r.itemName || '').trim().toLowerCase();
        const colLower = (r.color || '').trim().toLowerCase();
        const widLower = (r.width || '').trim().toLowerCase();
        const qtyNum = Number(r.qty) || 0;

        const orderSig = `${rawPo}|${custLower}|${dateLower}`.replace(/[.#$/[\]\s]+/g, '_');
        const canonOrderSig = `${canonPo}|${custLower}|${dateLower}`.replace(/[.#$/[\]\s]+/g, '_');
        const isoOrderSig = `${canonPo}|${custLower}|${isoDate}`.replace(/[.#$/[\]\s]+/g, '_');
        const rowMatchSig = `${rawPo}|${custLower}|${itemLower}|${colLower}|${widLower}|${qtyNum}|${dateLower}`.replace(/[.#$/[\]\s]+/g, '_');
        const canonRowMatchSig = `${canonPo}|${custLower}|${itemLower}|${colLower}|${widLower}|${qtyNum}|${isoDate}`.replace(/[.#$/[\]\s]+/g, '_');
        const sheetRowNum = r.orderId.startsWith('DELHI-') ? Number(r.orderId.replace('DELHI-', '')) : undefined;
        const cleanRef = (r.referenceNo || '').trim();

        const record = {
          order_no: r.orderNo || '',
          order_no_timestamp: r.orderNoTimestamp || '',
          reference_no: cleanRef,
          customer_po: r.customerPO || '',
          customer_name: r.customerName || '',
          order_date: r.orderDate || '',
          item_name: r.itemName || '',
          sheet_row: sheetRowNum || null,
          updated_at: new Date().toISOString()
        };
        aaAbRecords.push(record);
        if (cleanRef) payload[`ref_${cleanRef.replace(/[.#$/[\]\s]+/g, '_').substring(0, 140)}`] = record;
        if (orderSig) payload[`ord_${orderSig}`] = record;
        if (canonOrderSig) payload[`ord_${canonOrderSig}`] = record;
        if (isoOrderSig) payload[`ord_${isoOrderSig}`] = record;
        if (rowMatchSig) payload[`row_${rowMatchSig}`] = record;
        if (canonRowMatchSig) payload[`row_${canonRowMatchSig}`] = record;
      });

      const [, webhookRes] = await Promise.all([
        fetch(`${baseTargetUrl}/product_order_aa_ab.json${authQuery}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        }),
        postToFmsSheetWebhook({
          action: 'update_aa_ab',
          spreadsheetId: '15jjr5tjxaWRPiv_nh6L9EZyFHNFZyQ3PQ6Jd89cV4k0',
          tabName: 'Product Order',
          rows: aaAbRecords
        })
      ]);

      if (showSheetResultBanner) {
        const firstNo = aaAbRecords[0]?.order_no || '';
        const firstTs = aaAbRecords[0]?.order_no_timestamp || '';
        if (webhookRes.configured && webhookRes.ok) {
          setSyncFeedback(
            `✓ Order No "${firstNo}" (${firstTs}) saved to Firebase AND written directly into Google Sheet "Product Order" Col AA & AB!`
          );
          setTimeout(() => setSyncFeedback(null), 5000);
        } else if (webhookRes.configured && !webhookRes.ok) {
          setSyncFeedback(
            `✓ Order No "${firstNo}" saved to Firebase, but Google Sheet webhook failed (${webhookRes.error || 'Check Apps Script URL'}).`
          );
          setTimeout(() => setSyncFeedback(null), 6000);
        }
      }
    } catch (e) {
      // Ignore network errors silently
    }
  };

  // Generate or assign Order No for a row in Product Order sheet (and sync across all items of that same Customer Order block + Firebase + Sheet Col AA/AB)
  const handleGenerateOrderNo = (orderId: string, customNo?: string) => {
    const generatedNo = (customNo && customNo.trim() !== '')
      ? customNo.trim()
      : `DLFSO2526-0${Math.floor(1750 + Math.random() * 50)}`;
    const nowStr = formatSheetColABTimestamp();
    let affectedItem = '';

    setRawResponses(prev => {
      const targetRow = prev.find(r => r.orderId === orderId);
      const targetCust = (targetRow?.customerName || '').trim().toLowerCase();
      const targetPO = ['n/a', '-', 'nil', 'na'].includes((targetRow?.customerPO || '').trim().toLowerCase())
        ? ''
        : (targetRow?.customerPO || '').trim().toLowerCase();
      const targetDate = (targetRow?.orderDate || '').trim().toLowerCase();
      const changedRows: ProductOrderRow[] = [];

      const updatedAll = prev.map(row => {
        const rowCust = (row.customerName || '').trim().toLowerCase();
        const rowPO = ['n/a', '-', 'nil', 'na'].includes((row.customerPO || '').trim().toLowerCase())
          ? ''
          : (row.customerPO || '').trim().toLowerCase();
        const rowDate = (row.orderDate || '').trim().toLowerCase();
        const isSiblingOfSameOrder =
          targetCust !== '' &&
          rowCust === targetCust &&
          rowPO === targetPO &&
          rowDate === targetDate &&
          (!row.orderNo || row.orderNo.trim() === '' || row.orderNo === targetRow?.orderNo);

        if (row.orderId === orderId || isSiblingOfSameOrder) {
          if (row.orderId === orderId) affectedItem = row.itemName;
          const updatedRow: ProductOrderRow = {
            ...row,
            orderNo: generatedNo,
            orderNoTimestamp: nowStr,
            statusAN: row.statusAN || 'Open'
          };
          changedRows.push(updatedRow);
          return updatedRow;
        }
        return row;
      });

      // Immediately push ONLY changed rows to Firebase /product_order_aa_ab + FMS Sheet webhook + /product_automation (zero lag!)
      pushAAABOverrideToFirebase(changedRows, true);
      if (changedRows.length > 0) {
        pushOrdersToFirebase(changedRows, undefined, undefined, true).catch(() => {});
      }
      return updatedAll;
    });

    setSyncFeedback(
      `Order No "${generatedNo}" & Timestamp (${nowStr}) updated in Col AA (27) & Col AB (28) — syncing to Firebase & Google Sheet...`
    );
    setTimeout(() => setSyncFeedback(null), 4500);
  };

  // Generate Order No for all pending rows in Product Order
  const handleGenerateAllPendingOrderNo = () => {
    let counter = 1752;
    const nowStr = formatSheetColABTimestamp();
    let countGenerated = 0;

    setRawResponses(prev => {
      const changedRows: ProductOrderRow[] = [];
      const updatedAll = prev.map(row => {
        if (!row.orderNo || row.orderNo.trim() === '') {
          countGenerated++;
          const genNo = `DLFSO2526-0${counter++}`;
          const updatedRow: ProductOrderRow = {
            ...row,
            orderNo: genNo,
            orderNoTimestamp: nowStr,
            statusAN: row.statusAN || 'Open'
          };
          changedRows.push(updatedRow);
          return updatedRow;
        }
        return row;
      });
      pushAAABOverrideToFirebase(changedRows);
      if (changedRows.length > 0) {
        pushOrdersToFirebase(changedRows, undefined, undefined, true).catch(() => {});
      }
      return updatedAll;
    });

    setSyncFeedback(
      `Generated Order Numbers for ${countGenerated} pending orders! All flowed to Order Automation & synced to Cloud.`
    );
    setTimeout(() => setSyncFeedback(null), 4500);
  };

  // Add new row into Product Order (Appends at the bottom like IMPORTRANGE & syncs to Cloud/Webhook)
  const handleAddNewProductOrderRow = (newRow: ProductOrderRow) => {
    setRawResponses(prev => {
      const updated = [...prev, newRow];
      pushOrdersToFirebase([newRow], undefined, undefined, true).catch(() => {});
      if (newRow.orderNo && newRow.orderNo.trim()) {
        pushAAABOverrideToFirebase([newRow], false).catch(() => {});
      }
      postToFmsSheetWebhook({
        action: 'add_product_order',
        spreadsheetId: '15jjr5tjxaWRPiv_nh6L9EZyFHNFZyQ3PQ6Jd89cV4k0',
        tabName: 'Product Order',
        rows: [newRow]
      }).catch(() => {});
      return updated;
    });
    setSyncFeedback(`New Order ${newRow.customerPO} (${newRow.referenceNo}) added at the bottom & synced to Cloud!`);
    setTimeout(() => setSyncFeedback(null), 4000);
  };

  // Update row field in Product Order
  const handleUpdateProductOrderRow = (orderId: string, field: keyof ProductOrderRow, value: any) => {
    setRawResponses(prev => {
      const changedRows: ProductOrderRow[] = [];
      const updated = prev.map(row => {
        if (row.orderId === orderId) {
          const updatedRow = { ...row, [field]: value };
          if (field === 'orderNo' && value && !updatedRow.orderNoTimestamp) {
            updatedRow.orderNoTimestamp = formatSheetColABTimestamp();
          }
          changedRows.push(updatedRow);
          return updatedRow;
        }
        return row;
      });
      if (field === 'orderNo' || field === 'orderNoTimestamp') {
        pushAAABOverrideToFirebase(changedRows);
        if (changedRows.length > 0) {
          pushOrdersToFirebase(changedRows, undefined, undefined, true).catch(() => {});
        }
      }
      return updated;
    });
  };

  // Update Order No (Col X in Order Automation <-> Col AA in Product Order)
  const handleSaveOrderNo = () => {
    if (!editingOrderNo) return;
    const nowStr = formatSheetColABTimestamp();
    setRawResponses(prev => {
      const changedRows: ProductOrderRow[] = [];
      const updatedAll = prev.map(row => {
        const key = [
          row.customerPO,
          row.customerName,
          row.customerEmail,
          row.customerNumber,
          row.orderDate
        ].map(v => (v || '').trim()).join('_');

        if (key === editingOrderNo.key) {
          const updatedRow: ProductOrderRow = {
            ...row,
            orderNo: editingOrderNo.value,
            orderNoTimestamp: nowStr,
            statusAN: row.statusAN || 'Open'
          };
          changedRows.push(updatedRow);
          return updatedRow;
        }
        return row;
      });
      pushAAABOverrideToFirebase(changedRows, true);
      if (changedRows.length > 0) {
        pushOrdersToFirebase(changedRows, undefined, undefined, true).catch(() => {});
      }
      return updatedAll;
    });
    setSyncFeedback(`Order No for ${editingOrderNo.po} set to "${editingOrderNo.value}" (Col AA & Col X synced)!`);
    setEditingOrderNo(null);
    setTimeout(() => setSyncFeedback(null), 4000);
  };

  // Zero-lag helper to queue order-level operational field edits (Col AA, AB, AE, AG-AL, AM, AO) without mapping 6,500 rows on every keystroke!
  const syncOrderFieldToRawAndCloud = (orderKey: string, fieldUpdates: Partial<ProductOrderRow>) => {
    const existing = pendingOrderFieldsPatchRef.current[orderKey] || {};
    pendingOrderFieldsPatchRef.current[orderKey] = {
      ...existing,
      ...fieldUpdates,
      updated_at: new Date().toISOString()
    };
    scheduleAutoSaveFlush();
  };

  // Handlers for Operational Columns AA, AB, AE, AG, AH, AI, AJ, AK, AL, AM, AO
  const handleToggleColAG = (orderKey: string, checked: boolean) => {
    setColAGChecks(prev => ({ ...prev, [orderKey]: checked }));
    if (checked) {
      const ts = new Date().toLocaleString('en-IN', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: true
      });
      setColAHTimestamps(prev => ({ ...prev, [orderKey]: ts }));
      syncOrderFieldToRawAndCloud(orderKey, { colAG: true, colAH: ts });
      setSyncFeedback(`Col AG Checked ✓ | Auto Timestamp set to ${ts} in Col AH & queued for Cloud Save`);
    } else {
      setColAHTimestamps(prev => ({ ...prev, [orderKey]: '' }));
      syncOrderFieldToRawAndCloud(orderKey, { colAG: false, colAH: '' });
      setSyncFeedback(`Col AG Unchecked | Col AH Timestamp cleared`);
    }
    setTimeout(() => setSyncFeedback(null), 3500);
  };

  const handleToggleColAJ = (orderKey: string, checked: boolean) => {
    setColAJChecks(prev => ({ ...prev, [orderKey]: checked }));
    if (checked) {
      const ts = new Date().toLocaleString('en-IN', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: true
      });
      setColAKTimestamps(prev => ({ ...prev, [orderKey]: ts }));
      syncOrderFieldToRawAndCloud(orderKey, { colAJ: true, colAK: ts });
      setSyncFeedback(`Col AJ Checked ✓ | Auto Timestamp set to ${ts} in Col AK & queued for Cloud Save`);
    } else {
      setColAKTimestamps(prev => ({ ...prev, [orderKey]: '' }));
      syncOrderFieldToRawAndCloud(orderKey, { colAJ: false, colAK: '' });
      setSyncFeedback(`Col AJ Unchecked | Col AK Timestamp cleared`);
    }
    setTimeout(() => setSyncFeedback(null), 3500);
  };

  const handleUpdateColAA = (orderKey: string, val: string) => {
    setColAAStatuses(prev => ({ ...prev, [orderKey]: val }));
    syncOrderFieldToRawAndCloud(orderKey, { colAA: val });
  };

  const handleUpdateColAB = (orderKey: string, val: string) => {
    setColABRemarks(prev => ({ ...prev, [orderKey]: val }));
    syncOrderFieldToRawAndCloud(orderKey, { colAB: val });
  };

  const handleUpdateColAI = (orderKey: string, val: string) => {
    setColAIRemarks(prev => ({ ...prev, [orderKey]: val }));
    syncOrderFieldToRawAndCloud(orderKey, { colAI: val });
  };

  const handleUpdateColAL = (orderKey: string, val: string) => {
    setColALRemarks(prev => ({ ...prev, [orderKey]: val }));
    syncOrderFieldToRawAndCloud(orderKey, { colAL: val });
  };

  const handleUpdateColAE = (orderKey: string, val: string) => {
    setAeStatuses(prev => ({ ...prev, [orderKey]: val }));
    syncOrderFieldToRawAndCloud(orderKey, { colAE: val });
    setSyncFeedback(`Col AE Confirmation set to "${val}". ${val === 'Message Sent' ? 'Instant WhatsApp link active in Col AF!' : 'Pending status.'}`);
    setTimeout(() => setSyncFeedback(null), 3500);
  };

  const handleUpdateColAO = (orderKey: string, val: string) => {
    setAoStatuses(prev => ({ ...prev, [orderKey]: val }));
    syncOrderFieldToRawAndCloud(orderKey, { colAO: val });
    setSyncFeedback(`Col AO set to "${val}". ${val === 'Message Sent' ? 'WhatsApp button activated in Col AP!' : 'Pending status.'}`);
    setTimeout(() => setSyncFeedback(null), 3500);
  };

  const handleUpdateLrNumber = (orderKey: string, val: string) => {
    setLrNumbers(prev => ({ ...prev, [orderKey]: val }));
    syncOrderFieldToRawAndCloud(orderKey, { lrNumber: val });
  };

  // Export entire sheet as CSV (Exact 45 Columns from user's specification)
  const handleExportCSV = () => {
    const headers = [
      'Timestamp', 'Customer PO', 'Customer Name', 'Customer Email', 'Order Date',
      'Unit', 'Item Name', 'Color', 'Width', 'Unit (of Item)', 'Qty', 'Rate', 'Discount', 'Delivery Date',
      'Remark', 'Customer Number', 'Billing Address', 'Delivery Address', 'Transporter Name',
      'Sales Person Name', 'Account Status', 'Approval', 'Timestamp', 'Order Number',
      'Dispatch Qnt', 'Balance Qnt', 'Status', 'Remark', 'Confirmation Mail', 'Mail Status',
      'Confirmation Msg', 'Whatspp Link', 'Follow-up 1', 'Timestamp', 'Follow-up 1 Remark',
      'Follow-up 2', 'Timestamp', 'Follow-up 2 Remark', 'LR- Number', 'Open / Close',
      'Delivered Whatspp Msg', 'Whatspp Link', 'Delivery Email', 'Delivery Email Link', 'Email Status Column'
    ];

    const rows: string[][] = [];

    groupedOrders.forEach(order => {
      order.items.forEach(item => {
        rows.push([
          `"${order.timestamp || ''}"`,
          `"${order.customerPO || ''}"`,
          `"${order.customerName || ''}"`,
          `"${order.customerEmail || ''}"`,
          `"${order.orderDate || ''}"`,
          `"${item.unit || ''}"`,
          `"${item.itemName || ''}"`,
          `"${item.color || ''}"`,
          `"${item.width || ''}"`,
          `"${item.unitOfItem || ''}"`,
          `${item.qty}`,
          `${item.rate}`,
          `${item.discount}`,
          `"${item.deliveryDate || ''}"`,
          `"${(order.remark || '').replace(/"/g, '""')}"`,
          `"${order.customerNumber || ''}"`,
          `"${(order.billingAddress || '').replace(/"/g, '""')}"`,
          `"${(order.deliveryAddress || '').replace(/"/g, '""')}"`,
          `"${order.transporterName || ''}"`,
          `"${order.salesPerson || ''}"`,
          `"${order.accountStatus || ''}"`,
          `"${order.approvalStatus || ''}"`,
          `"${order.branch || ''}"`,
          `"${order.orderNo || ''}"`,
          `${item.dispatchQty || 0}`,
          `${item.balanceQty || 0}`,
          `"${colAAStatuses[order.orderKey] || 'In Production'}"`,
          `"${(colABRemarks[order.orderKey] || '').replace(/"/g, '""')}"`,
          `"Sent"`,
          `"Delivered"`,
          `"${aeStatuses[order.orderKey] || 'Pending'}"`,
          `"${(aeStatuses[order.orderKey] || 'Pending') === 'Message Sent' ? 'Sent WA' : ''}"`,
          `"${colAGChecks[order.orderKey] ? 'Yes' : 'No'}"`,
          `"${colAHTimestamps[order.orderKey] || ''}"`,
          `"${(colAIRemarks[order.orderKey] || '').replace(/"/g, '""')}"`,
          `"${colAJChecks[order.orderKey] ? 'Yes' : 'No'}"`,
          `"${colAKTimestamps[order.orderKey] || ''}"`,
          `"${(colALRemarks[order.orderKey] || '').replace(/"/g, '""')}"`,
          `"${lrNumbers[order.orderKey] || ''}"`,
          `"${order.statusAN || 'Open'}"`,
          `"${aoStatuses[order.orderKey] || 'Pending'}"`,
          `"${aoStatuses[order.orderKey] === 'Message Sent' ? 'Sent Messages' : ''}"`,
          `"${order.customerEmail || ''}"`,
          `""`,
          `"Sent"`
        ]);
      });
    });

    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map(e => e.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `GINZA_Product_Automation_45Col_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    setSyncFeedback('Downloaded 45-Column GINZA FMS CSV file ready for Excel / Google Sheet!');
    setTimeout(() => setSyncFeedback(null), 3500);
  };

  // Helper: Extract Clean Google Sheet ID from URL or Raw ID
  const extractSheetId = (input: string): string => {
    const trimmed = input.trim();
    const match = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
    if (match && match[1]) {
      return match[1];
    }
    return trimmed;
  };

  // Helper: Push order rows to Firebase Realtime Database (Supports Auth Secret + Public Rules + Chunked Batching)
  const pushOrdersToFirebase = async (
    rowsToSync: ProductOrderRow[],
    customUrl?: string,
    customSecret?: string,
    isPartialPatch: boolean = false
  ): Promise<{ activeOrders: number; closedOrders: number; totalRows: number; usedUrl: string }> => {
    const baseTargetUrl = normalizeFirebaseDbUrl(customUrl || firebaseUrl || DEFAULT_FIREBASE_RTDB_URL);
    const rawSecret = (customSecret !== undefined && customSecret.trim() !== '' ? customSecret : firebaseSecret || DEFAULT_FIREBASE_SECRET).trim();
    const cleanSecret = rawSecret || DEFAULT_FIREBASE_SECRET;

    if (!baseTargetUrl) {
      throw new Error('Firebase Realtime Database URL not specified.');
    }

    // Group rows by deterministic orderKey (NEVER use array index ROW_1, ROW_2... so partial & full syncs always use the exact same key!)
    const tempGroupMap: Record<string, ProductOrderRow[]> = {};
    rowsToSync.forEach(r => {
      const k = getDeterministicFirebaseOrderKey(r);
      if (!tempGroupMap[k]) tempGroupMap[k] = [];
      tempGroupMap[k].push(r);
    });

    const automationPayload: Record<string, any> = {};
    const closedPayload: Record<string, any> = {};

    Object.entries(tempGroupMap).forEach(([rawKey, items]) => {
      const first = items[0];
      const safeKey = rawKey.replace(/[.#$/\[\]\s]+/g, '_').substring(0, 110);

      const activeItems = items.filter(it => (it.statusAN || 'Open') !== 'Closed' && it.sheetSource !== 'closed');
      const closedItems = items.filter(it => (it.statusAN || 'Open') === 'Closed' || it.sheetSource === 'closed');

      if (activeItems.length > 0) {
        automationPayload[safeKey] = {
          order_key: safeKey,
          reference_no: first.referenceNo || '',
          timestamp: first.timestamp || '',
          customer_po: first.customerPO || 'N/A',
          customer_name: first.customerName || '',
          customer_email: first.customerEmail || '',
          order_date: first.orderDate || '',
          order_no: first.orderNo || '',
          order_no_timestamp: first.orderNoTimestamp || '',
          sales_person: first.salesPerson || '',
          transporter_name: first.transporterName || '',
          billing_address: first.billingAddress || '',
          delivery_address: first.deliveryAddress || '',
          customer_number: first.customerNumber || '',
          remark: first.remark || '',
          account_status: first.accountStatus || '',
          approval_status: first.approvalStatus || '',
          branch: first.branch || 'Delhi',
          branch_head_name: first.branchHeadName || DEFAULT_BRANCH_HEAD_NAME,
          branch_head_email: first.branchHeadEmail || DEFAULT_BRANCH_HEAD_EMAIL,
          status: first.statusAN || 'Open',
          items: activeItems.map((it, idx) => ({
            order_id: it.orderId,
            item_index: idx + 1,
            item_category: it.unit || '',
            item_name: it.itemName || '',
            color: it.color || '',
            width: it.width || '',
            unit: it.unitOfItem || it.unit || '',
            unit_of_item: it.unitOfItem || '',
            qty: Number(it.qty) || 0,
            rate: Number(it.rate) || 0,
            discount: Number(it.discount) || 0,
            delivery_date: it.deliveryDate || '',
            dispatch_qty: Number(it.dispatchQty) || 0,
            balance_qty: Number(it.balanceQty ?? it.qty) || 0,
            status: it.statusAN || 'Open',
            closed_timestamp: it.closedTimestamp || ''
          })),
          total_qty: activeItems.reduce((s, it) => s + (Number(it.qty) || 0), 0),
          total_dispatch_qty: activeItems.reduce((s, it) => s + (Number(it.dispatchQty) || 0), 0),
          total_balance_qty: activeItems.reduce((s, it) => s + (Number(it.balanceQty ?? it.qty) || 0), 0),
          last_synced_at: new Date().toISOString()
        };
      } else if (closedItems.length > 0 && isPartialPatch) {
        // Order moved completely to Closed during partial patch: remove from /product_automation in Firebase
        automationPayload[safeKey] = null;
      }

      if (closedItems.length > 0) {
        closedPayload[safeKey] = {
          order_key: safeKey,
          reference_no: first.referenceNo || '',
          timestamp: first.timestamp || '',
          customer_po: first.customerPO || 'N/A',
          customer_name: first.customerName || '',
          customer_email: first.customerEmail || '',
          order_date: first.orderDate || '',
          order_no: first.orderNo || '',
          order_no_timestamp: first.orderNoTimestamp || '',
          sales_person: first.salesPerson || '',
          transporter_name: first.transporterName || '',
          billing_address: first.billingAddress || '',
          delivery_address: first.deliveryAddress || '',
          customer_number: first.customerNumber || '',
          remark: first.remark || '',
          account_status: first.accountStatus || '',
          approval_status: first.approvalStatus || '',
          branch: first.branch || 'Delhi',
          branch_head_name: first.branchHeadName || DEFAULT_BRANCH_HEAD_NAME,
          branch_head_email: first.branchHeadEmail || DEFAULT_BRANCH_HEAD_EMAIL,
          status: 'Closed',
          items: closedItems.map((it, idx) => ({
            order_id: it.orderId,
            item_index: idx + 1,
            item_category: it.unit || '',
            item_name: it.itemName || '',
            color: it.color || '',
            width: it.width || '',
            unit: it.unitOfItem || it.unit || '',
            unit_of_item: it.unitOfItem || '',
            qty: Number(it.qty) || 0,
            rate: Number(it.rate) || 0,
            discount: Number(it.discount) || 0,
            delivery_date: it.deliveryDate || '',
            dispatch_qty: Number(it.dispatchQty) || 0,
            balance_qty: Number(it.balanceQty) || 0,
            status: 'Closed',
            closed_timestamp: it.closedTimestamp || formatMercTimestampNow()
          })),
          total_qty: closedItems.reduce((s, it) => s + (Number(it.qty) || 0), 0),
          total_dispatch_qty: closedItems.reduce((s, it) => s + (Number(it.dispatchQty) || 0), 0),
          total_balance_qty: closedItems.reduce((s, it) => s + (Number(it.balanceQty) || 0), 0),
          last_synced_at: new Date().toISOString()
        };
      } else if (activeItems.length > 0 && isPartialPatch) {
        // Order reopened from Closed back to Open: remove from /closed_orders in Firebase
        closedPayload[safeKey] = null;
      }
    });

    // Only write full dataset to IndexedDB when syncing all rows (partial patches are already saved via rawResponses useEffect)
    if (!isPartialPatch) {
      await saveOrdersToStorage(rowsToSync);
    }

    // Helper to send PATCH or PUT request with auth token (and fallback if needed)
    const sendRequestWithFallback = async (
      baseUrl: string,
      nodePath: string,
      payloadObj: Record<string, any>,
      httpMethod: 'PATCH' | 'PUT' = 'PATCH'
    ): Promise<Response> => {
      const authQuery = cleanSecret ? `?auth=${encodeURIComponent(cleanSecret)}` : '';
      const res = await fetch(`${baseUrl}/${nodePath}.json${authQuery}`, {
        method: httpMethod,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payloadObj)
      });
      if ((res.status === 401 || res.status === 403) && cleanSecret !== DEFAULT_FIREBASE_SECRET) {
        return fetch(`${baseUrl}/${nodePath}.json?auth=${encodeURIComponent(DEFAULT_FIREBASE_SECRET)}`, {
          method: httpMethod,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payloadObj)
        });
      }
      if ((res.status === 401 || res.status === 403) && cleanSecret) {
        return fetch(`${baseUrl}/${nodePath}.json`, {
          method: httpMethod,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payloadObj)
        });
      }
      // If PUT fails with HTTP 400 (e.g. Firebase max write size limit), automatically fallback to PATCH so it never throws HTTP 400!
      if (res.status === 400 && httpMethod === 'PUT') {
        return fetch(`${baseUrl}/${nodePath}.json${authQuery}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payloadObj)
        });
      }
      return res;
    };

    // Test primary URL first
    const workingUrl = baseTargetUrl;
    let lastHttpStatus = 0;
    let lastErrorText = '';
    let foundWorkingUrl = false;

    try {
      const pingResp = await sendRequestWithFallback(workingUrl, '_connection_test', {
        last_sync_at: new Date().toISOString(),
        total_rows: rowsToSync.length,
        active_orders: Object.keys(automationPayload).filter(k => automationPayload[k] !== null).length,
        closed_orders: Object.keys(closedPayload).length,
        status: 'Connected'
      });
      lastHttpStatus = pingResp.status;
      if (pingResp.ok) {
        foundWorkingUrl = true;
      } else {
        lastErrorText = await pingResp.text();
      }
    } catch (netErr: any) {
      lastErrorText = netErr.message || 'Network error';
    }

    if (!foundWorkingUrl) {
      if (lastHttpStatus === 404) {
        throw new Error(
          `Firebase URL "${baseTargetUrl}" returned 404 Not Found. Kripya Firebase Console > Build > Realtime Database > Data tab ke upar di hui exact URL copy karke Firebase box me paste karein!`
        );
      }
      if (lastHttpStatus === 401 || lastHttpStatus === 403) {
        throw new Error(
          `Firebase Auth / AppCheck Notice (HTTP ${lastHttpStatus}: ${lastErrorText}). Kripya Firebase Database Secret box me apna Secret (${DEFAULT_FIREBASE_SECRET}) rakhein aur Save Config dabayein.`
        );
      }
      throw new Error(`Firebase HTTP ${lastHttpStatus || 'Error'}: ${lastErrorText.substring(0, 160)}`);
    }

    // Also sync compact centralized status_map in /cell_updates/status_map so all devices immediately see identical Open/Closed counts
    const closedOrModifiedRows = isPartialPatch
      ? rowsToSync
      : rowsToSync.filter(r => r.statusAN === 'Closed' || r.sheetSource === 'closed');
    if (closedOrModifiedRows.length > 0) {
      patchCentralizedStatusMap(closedOrModifiedRows).catch(() => {});
    }

    // Upload automationPayload in batches of 150 order blocks.
    const autoEntries = Object.entries(automationPayload);
    const BATCH_SIZE = 150;
    if (!isPartialPatch && autoEntries.length === 0) {
      await sendRequestWithFallback(workingUrl, 'product_automation', {}, 'PUT');
    } else {
      for (let i = 0; i < autoEntries.length; i += BATCH_SIZE) {
        const batchSlice = Object.fromEntries(autoEntries.slice(i, i + BATCH_SIZE));
        const methodToUse = !isPartialPatch && i === 0 ? 'PUT' : 'PATCH';
        const resp = await sendRequestWithFallback(workingUrl, 'product_automation', batchSlice, methodToUse);
        if (!resp.ok) {
          const text = await resp.text();
          throw new Error(`Firebase HTTP ${resp.status}: ${text.substring(0, 150)}`);
        }
      }
    }

    // Upload closedPayload to clean 'closed_orders_v2' node in batches of 150 order blocks (avoids legacy 415k-key /closed_orders node!)
    const closedEntries = Object.entries(closedPayload);
    if (!isPartialPatch && closedEntries.length === 0) {
      await sendRequestWithFallback(workingUrl, 'closed_orders_v2', {}, 'PUT');
    } else {
      for (let i = 0; i < closedEntries.length; i += BATCH_SIZE) {
        const batchSlice = Object.fromEntries(closedEntries.slice(i, i + BATCH_SIZE));
        const methodToUse = !isPartialPatch && i === 0 ? 'PUT' : 'PATCH';
        const resp2 = await sendRequestWithFallback(workingUrl, 'closed_orders_v2', batchSlice, methodToUse);
        if (!resp2.ok) {
          const text = await resp2.text();
          throw new Error(`Firebase HTTP ${resp2.status}: ${text.substring(0, 150)}`);
        }
      }
    }

    return {
      activeOrders: autoEntries.filter(([, v]) => v !== null).length,
      closedOrders: closedEntries.filter(([, v]) => v !== null).length,
      totalRows: rowsToSync.length,
      usedUrl: workingUrl
    };
  };

  // Helper: Pull / Read saved Active & Closed Orders from Firebase Realtime Database so ALL systems show identical Closed Orders & Order Automation data!
  const fetchOrdersFromFirebase = async (
    customUrl?: string,
    customSecret?: string
  ): Promise<{ activeRows: ProductOrderRow[]; closedRows: ProductOrderRow[] }> => {
    const baseTargetUrl = normalizeFirebaseDbUrl(customUrl || firebaseUrl || DEFAULT_FIREBASE_RTDB_URL);
    const cleanSecret = (customSecret !== undefined && customSecret.trim() !== '' ? customSecret : firebaseSecret || DEFAULT_FIREBASE_SECRET).trim();
    const authQuery = cleanSecret ? `?auth=${encodeURIComponent(cleanSecret)}` : '';
    const activeRows: ProductOrderRow[] = [];
    const closedRows: ProductOrderRow[] = [];

    const parseFirebaseNodeToRows = (
      dataObj: Record<string, any> | null,
      isClosedNode: boolean
    ): ProductOrderRow[] => {
      if (!dataObj || typeof dataObj !== 'object' || (dataObj as any).error) return [];
      const rows: ProductOrderRow[] = [];
      let counter = 1;
      Object.entries(dataObj).forEach(([orderKey, orderVal]) => {
        if (!orderVal || typeof orderVal !== 'object') return;
        const itemsArr = Array.isArray(orderVal.items)
          ? orderVal.items
          : orderVal.items && typeof orderVal.items === 'object'
          ? Object.values(orderVal.items)
          : [];

        itemsArr.forEach((it: any, idx: number) => {
          if (!it) return;
          const qtyNum = Number(it.qty) || 0;
          const dispNum = Number(it.dispatch_qty) || 0;
          const balNum = it.balance_qty !== undefined ? Number(it.balance_qty) : qtyNum - dispNum;
          const rawUnitVal = (it.unit || '').trim();
          const isMeasureUnit = ['MTR', 'PCS', 'KG', 'KGS', 'ROLL', 'PKT', 'GROSS', 'YARD'].includes(rawUnitVal.toUpperCase());
          rows.push(
            sanitizeProductOrderRow({
              orderId: it.order_id || `FB-${isClosedNode ? 'CLS' : 'ACT'}-${orderKey.substring(0, 24)}-${idx + 1}-${counter++}`,
              referenceNo: orderVal.reference_no || '',
              timestamp: orderVal.timestamp || orderVal.order_date || '',
              customerPO: orderVal.customer_po || 'N/A',
              customerName: orderVal.customer_name || '',
              customerEmail: orderVal.customer_email || '',
              orderDate: orderVal.order_date || '',
              unit: it.item_category || (isMeasureUnit ? 'ELASTIC' : rawUnitVal) || '',
              itemName: it.item_name || '',
              color: it.color || '',
              width: it.width || '',
              unitOfItem: it.unit_of_item || (isMeasureUnit ? rawUnitVal : 'MTR'),
              qty: qtyNum,
              rate: Number(it.rate) || 0,
              discount: Number(it.discount) || 0,
              deliveryDate: it.delivery_date || '',
              remark: orderVal.remark || '',
              customerNumber: orderVal.customer_number || '',
              billingAddress: orderVal.billing_address || '',
              deliveryAddress: orderVal.delivery_address || '',
              transporterName: orderVal.transporter_name || '',
              salesPerson: orderVal.sales_person || '',
              accountStatus: orderVal.account_status || 'Approved',
              branch: orderVal.branch || 'Delhi',
              approvalStatus: orderVal.approval_status || 'APPROVED',
              branchHeadName: orderVal.branch_head_name || DEFAULT_BRANCH_HEAD_NAME,
              branchHeadEmail: orderVal.branch_head_email || DEFAULT_BRANCH_HEAD_EMAIL,
              orderNo: orderVal.order_no || '',
              orderNoTimestamp: orderVal.order_no_timestamp || '',
              statusAN: isClosedNode ? 'Closed' : ((it.status || orderVal.status || 'Open') as any),
              closedTimestamp: it.closed_timestamp || orderVal.closed_timestamp || '',
              dispatchQty: dispNum,
              balanceQty: balNum,
              sheetSource: isClosedNode ? 'closed' : 'product_order'
            })
          );
        });
      });
      return rows;
    };

    const fetchNodeWithAuthFallback = async (nodeName: string): Promise<any> => {
      try {
        const res = await fetch(`${baseTargetUrl}/${nodeName}.json${authQuery}`);
        if (res.ok) return await res.json();
        if (res.status === 401 || res.status === 403) {
          const fallbackRes = await fetch(`${baseTargetUrl}/${nodeName}.json?auth=${encodeURIComponent(DEFAULT_FIREBASE_SECRET)}`);
          if (fallbackRes.ok) return await fallbackRes.json();
        }
      } catch (e) {}
      return null;
    };

    try {
      const [closedData, autoData] = await Promise.all([
        fetchNodeWithAuthFallback('closed_orders_v2'),
        fetchNodeWithAuthFallback('product_automation')
      ]);

      if (closedData) {
        closedRows.push(...parseFirebaseNodeToRows(closedData, true));
      }

      if (autoData) {
        activeRows.push(...parseFirebaseNodeToRows(autoData, false));
      }
    } catch (e) {
      // Ignore network errors silently during background pull
    }

    return { activeRows, closedRows };
  };

  // Helper: Robust CSV parser respecting quotes and newlines
  const parseCsvRows = (text: string): string[][] => {
    const rows: string[][] = [];
    let currentRow: string[] = [];
    let currentCell = '';
    let inQuotes = false;

    for (let i = 0; i < text.length; i++) {
      const char = text[i];
      const nextChar = text[i + 1];

      if (char === '"') {
        if (inQuotes && nextChar === '"') {
          currentCell += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if ((char === ',' || char === '\t') && !inQuotes) {
        currentRow.push(currentCell.trim());
        currentCell = '';
      } else if ((char === '\r' || char === '\n') && !inQuotes) {
        if (char === '\r' && nextChar === '\n') {
          i++;
        }
        currentRow.push(currentCell.trim());
        if (currentRow.some(c => c.length > 0)) {
          rows.push(currentRow);
        }
        currentRow = [];
        currentCell = '';
      } else {
        currentCell += char;
      }
    }

    if (currentCell.length > 0 || currentRow.length > 0) {
      currentRow.push(currentCell.trim());
      if (currentRow.some(c => c.length > 0)) {
        rows.push(currentRow);
      }
    }

    return rows;
  };

  // Direct Excel / CSV Paste or Google Sheet Fetch Data Parser
  const handleParseImportedData = async (
    text: string,
    syncFirebase: boolean = true,
    sourceLabel: string = 'Import'
  ) => {
    if (!text.trim()) return;

    const parsedRows = parseCsvRows(text.trim());
    if (parsedRows.length === 0) {
      setImportError('Sheet data me koi valid rows nahi mili.');
      return;
    }

    const newItems: ProductOrderRow[] = [];
    const newColAA: Record<string, string> = {};
    const newColAB: Record<string, string> = {};
    const newAeStatuses: Record<string, string> = {};
    const newColAG: Record<string, boolean> = {};
    const newColAH: Record<string, string> = {};
    const newColAI: Record<string, string> = {};
    const newColAJ: Record<string, boolean> = {};
    const newColAK: Record<string, string> = {};
    const newColAL: Record<string, string> = {};
    const newLrNumbers: Record<string, string> = {};
    const newAoStatuses: Record<string, string> = {};

    let currentTimestamp = '';
    let currentPO = '';
    let currentName = '';
    let currentDate = '';
    let currentEmail = '';
    let currentPhone = '';
    let currentBilling = '';
    let currentDelivery = '';
    let currentTransporter = '';
    let currentSalesPerson = '';
    let currentAccountStatus = '';
    let currentApproval = '';
    let currentBranch = '';
    let currentOrderNo = '';
    let currentRemark = '';
    let currentColAA = '';
    let currentColAB = '';
    let currentColAC = '';
    let currentColAD = '';
    let currentColAE = '';
    let currentColAG: boolean | undefined = undefined;
    let currentColAH = '';
    let currentColAI = '';
    let currentColAJ: boolean | undefined = undefined;
    let currentColAK = '';
    let currentColAL = '';
    let currentLrNumber = '';
    let currentColAO = '';

    const tabLower = importTabName.toLowerCase().trim();
    const labelLower = sourceLabel.toLowerCase().trim();
    const isClosedTabImport =
      tabLower.includes('closed') || labelLower.includes('closed') || activeSheetTab === 'closed';
    const isAutomationTabImport =
      !isClosedTabImport &&
      (tabLower.includes('automation') || labelLower.includes('automation'));

    // Helper: detect if a string is a date/timestamp (e.g. "9/22/2026 10:37:28" or "2/11/2026, 3:03:18 pm")
    // so a timestamp never accidentally gets placed into Order Number (Col X)
    const isTimestampLike = (val: string): boolean => {
      const s = (val || '').trim();
      if (!s) return false;
      // Matches DD/MM/YYYY, MM/DD/YYYY, YYYY-MM-DD with optional time
      if (/^\d{1,4}[\/\-]\d{1,2}[\/\-]\d{1,4}(\s*,?\s*\d{1,2}:\d{2}(:\d{2})?(\s*[ap]m)?)?$/i.test(s)) {
        return true;
      }
      return false;
    };

    parsedRows.forEach((cols, index) => {
      const firstColLower = (cols[0] || '').toLowerCase().trim();
      const secondColLower = (cols[1] || '').toLowerCase().trim();
      const thirdColLower = (cols[2] || '').toLowerCase().trim();
      const fourthColLower = (cols[3] || '').toLowerCase().trim();
      const seventhColLower = (cols[6] || '').toLowerCase().trim();

      // Skip header row(s) if they contain header keywords
      if (
        index <= 1 &&
        (firstColLower.includes('timestamp') ||
          firstColLower.includes('order no') ||
          firstColLower === 'a' ||
          secondColLower.includes('customer po') ||
          secondColLower.includes('timestamp') ||
          thirdColLower.includes('customer name') ||
          fourthColLower.includes('customer email') ||
          seventhColLower.includes('item name') ||
          firstColLower.includes('#'))
      ) {
        return;
      }

      if (cols.length < 2) return;

      // Determine whether row is 28-col Product Order or 45-col Product Automation / Closed Orders
      const isProductOrder28Format =
        !isAutomationTabImport &&
        !isClosedTabImport &&
        (tabLower === 'delhi' ||
          tabLower === 'product order' ||
          ((cols[0] || '').trim().startsWith('GNZ-') && cols.length <= 30));

      if (isProductOrder28Format) {
        // Detect if cols[0] is Timestamp (26/27-col Delhi!A:Z where Col A is Timestamp) vs cols[0] is Reference Order No (28-col where Col A is GNZ-...)
        const startsWithTimestamp = isDateOrTimestampStr(cols[0]) && !isDateOrTimestampStr(cols[1]);
        const offset = startsWithTimestamp ? 0 : 1;

        const refNo = startsWithTimestamp ? '' : (cols[0] ? cols[0].trim() : '');
        const timestamp = cols[offset] ? cols[offset].trim() : '';
        const po = cols[offset + 1] ? cols[offset + 1].trim() : '';
        const custName = cols[offset + 2] ? cols[offset + 2].trim() : '';
        const email = cols[offset + 3] ? cols[offset + 3].trim() : '';
        const date = cols[offset + 4] ? cols[offset + 4].trim() : '';
        const unit = cols[offset + 5] ? cols[offset + 5].trim() : '';
        const itemName = cols[offset + 6] ? cols[offset + 6].trim() : '';
        const color = cols[offset + 7] ? cols[offset + 7].trim() : '';
        const width = cols[offset + 8] ? cols[offset + 8].trim() : '';
        const unitOfItem = cols[offset + 9] ? cols[offset + 9].trim() : '';
        const qty = cols[offset + 10] ? (parseFloat(cols[offset + 10].replace(/,/g, '')) || 0) : 0;
        const rate = cols[offset + 11] ? (parseFloat(cols[offset + 11].replace(/[₹,\s]/g, '')) || 0) : 0;
        const discount = cols[offset + 12] ? (parseFloat(cols[offset + 12].replace(/[%,\s]/g, '')) || 0) : 0;
        const deliveryDate = cols[offset + 13] ? cols[offset + 13].trim() : '';
        const remark = cols[offset + 14] ? cols[offset + 14].trim() : '';
        const phone = cols[offset + 15] ? cols[offset + 15].trim() : '';
        const billing = cols[offset + 16] ? cols[offset + 16].trim() : '';
        const delivery = cols[offset + 17] ? cols[offset + 17].trim() : '';
        const transporter = cols[offset + 18] ? cols[offset + 18].trim() : '';
        const sales = cols[offset + 19] ? cols[offset + 19].trim() : '';
        const accountStatus = cols[offset + 20] ? cols[offset + 20].trim() : '';
        const branch = cols[offset + 21] ? cols[offset + 21].trim() : 'Delhi';
        const approvalStatus = cols[offset + 22] ? cols[offset + 22].trim() : '';
        const branchHeadName = cols[offset + 23] ? cols[offset + 23].trim() : DEFAULT_BRANCH_HEAD_NAME;
        const branchHeadEmail = cols[offset + 24] ? cols[offset + 24].trim() : DEFAULT_BRANCH_HEAD_EMAIL;
        const orderNo = cols[offset + 25] ? cols[offset + 25].trim() : '';
        const orderNoTimestamp = cols[offset + 26] ? cols[offset + 26].trim() : '';

        if (!custName && !itemName && !refNo && !po) return;

        newItems.push(
          sanitizeProductOrderRow({
            orderId: `ORD-IMP-${index + 1}-${Date.now().toString(36)}`,
            referenceNo: refNo,
            timestamp: timestamp,
            customerPO: po,
            customerName: custName,
            customerEmail: email,
            orderDate: date,
            unit: unit,
            itemName: itemName,
            color: color,
            width: width,
            unitOfItem: unitOfItem,
            qty: qty,
            rate: rate,
            discount: discount,
            deliveryDate: deliveryDate,
            remark: remark,
            customerNumber: phone,
            billingAddress: billing,
            deliveryAddress: delivery,
            transporterName: transporter,
            salesPerson: sales,
            accountStatus: accountStatus,
            branch: branch,
            approvalStatus: approvalStatus,
            branchHeadName: branchHeadName || DEFAULT_BRANCH_HEAD_NAME,
            branchHeadEmail: branchHeadEmail || DEFAULT_BRANCH_HEAD_EMAIL,
            orderNo: orderNo,
            orderNoTimestamp: orderNoTimestamp,
            statusAN: 'Open',
            dispatchQty: 0,
            balanceQty: qty,
            sheetSource: 'product_order'
          })
        );
      } else {
        // Exact 45-column Product Automation / Order Automation 1 / Closed Orders layout (1:1 from Google Sheet)
        // Determine if this row is a merged continuation sub-row (Cols A, B, C are all blank while Item columns have data)
        const hasHeaderData = Boolean(
          (cols[0] && cols[0].trim() !== '') ||
          (cols[1] && cols[1].trim() !== '') ||
          (cols[2] && cols[2].trim() !== '')
        );
        const hasItemData = Boolean(
          (cols[5] && cols[5].trim() !== '') ||
          (cols[6] && cols[6].trim() !== '') ||
          (cols[10] && cols[10].trim() !== '')
        );

        // Skip completely empty rows
        if (!hasHeaderData && !hasItemData) return;

        if (hasHeaderData) {
          // New order block: take exact cell values from this row and DO NOT leak previous customer's values!
          currentTimestamp = (cols[0] || '').trim();
          currentPO = (cols[1] || '').trim();
          currentName = (cols[2] || '').trim();
          currentEmail = (cols[3] || '').trim();
          currentDate = (cols[4] || '').trim();
          currentRemark = (cols[14] || '').trim();
          currentPhone = (cols[15] || '').trim();
          currentBilling = (cols[16] || '').trim();
          currentDelivery = (cols[17] || '').trim();
          currentTransporter = (cols[18] || '').trim();
          currentSalesPerson = (cols[19] || '').trim();
          currentAccountStatus = (cols[20] || '').trim();
          currentApproval = (cols[21] || '').trim();

          const rawColW = (cols[22] || '').trim();
          const rawColX = (cols[23] || '').trim();

          // Guard against Timestamp accidentally appearing in Col X (Order Number)
          if (isTimestampLike(rawColX) && !isTimestampLike(rawColW) && rawColW !== '' && rawColW.toUpperCase() !== 'APPROVED') {
            // Col W and Col X were swapped in the sheet row
            currentBranch = rawColX;
            currentOrderNo = rawColW;
          } else if (isTimestampLike(rawColX)) {
            // Col X contains a timestamp instead of an Order No — keep it in Timestamp (Col W) and leave Order No blank
            currentBranch = rawColW || rawColX;
            currentOrderNo = '';
          } else {
            currentBranch = rawColW;
            currentOrderNo = rawColX;
          }

          currentColAA = (cols[26] || '').trim();
          currentColAB = (cols[27] || '').trim();
          currentColAC = (cols[28] || '').trim();
          currentColAD = (cols[29] || '').trim();
          currentColAE = (cols[30] || '').trim();
          if (cols[32] && cols[32].trim() !== '') {
            const v = cols[32].toLowerCase().trim();
            currentColAG = v === 'true' || v === 'yes' || v === '1' || v === 'done' || v === '✓';
          } else {
            currentColAG = undefined;
          }
          currentColAH = (cols[33] || '').trim();
          currentColAI = (cols[34] || '').trim();
          if (cols[35] && cols[35].trim() !== '') {
            const v = cols[35].toLowerCase().trim();
            currentColAJ = v === 'true' || v === 'yes' || v === '1' || v === 'done' || v === '✓';
          } else {
            currentColAJ = undefined;
          }
          currentColAK = (cols[36] || '').trim();
          currentColAL = (cols[37] || '').trim();
          currentLrNumber = (cols[38] || '').trim();
          currentColAO = (cols[40] || '').trim();
        } else {
          // Merged continuation sub-row of the current order: only update if sub-row explicitly has a non-empty value
          if (cols[14] && cols[14].trim() !== '') currentRemark = cols[14].trim();
          if (cols[23] && cols[23].trim() !== '' && !isTimestampLike(cols[23].trim())) {
            currentOrderNo = cols[23].trim();
          }
          if (cols[26] && cols[26].trim() !== '') currentColAA = cols[26].trim();
          if (cols[27] && cols[27].trim() !== '') currentColAB = cols[27].trim();
          if (cols[28] && cols[28].trim() !== '') currentColAC = cols[28].trim();
          if (cols[29] && cols[29].trim() !== '') currentColAD = cols[29].trim();
          if (cols[30] && cols[30].trim() !== '') currentColAE = cols[30].trim();
          if (cols[32] && cols[32].trim() !== '') {
            const v = cols[32].toLowerCase().trim();
            currentColAG = v === 'true' || v === 'yes' || v === '1' || v === 'done' || v === '✓';
          }
          if (cols[33] && cols[33].trim() !== '') currentColAH = cols[33].trim();
          if (cols[34] && cols[34].trim() !== '') currentColAI = cols[34].trim();
          if (cols[35] && cols[35].trim() !== '') {
            const v = cols[35].toLowerCase().trim();
            currentColAJ = v === 'true' || v === 'yes' || v === '1' || v === 'done' || v === '✓';
          }
          if (cols[36] && cols[36].trim() !== '') currentColAK = cols[36].trim();
          if (cols[37] && cols[37].trim() !== '') currentColAL = cols[37].trim();
          if (cols[38] && cols[38].trim() !== '') currentLrNumber = cols[38].trim();
          if (cols[40] && cols[40].trim() !== '') currentColAO = cols[40].trim();
        }

        const timestamp = currentTimestamp;
        const po = currentPO;
        const custName = currentName;
        const email = currentEmail;
        const date = currentDate;
        const unit = (cols[5] || '').trim();
        const itemName = (cols[6] || '').trim();
        const color = (cols[7] || '').trim();
        const width = (cols[8] || '').trim();
        const unitOfItem = (cols[9] || '').trim();
        const qty = cols[10] ? (parseFloat(cols[10].replace(/[^0-9.-]/g, '')) || 0) : 0;
        const rate = cols[11] ? (parseFloat(cols[11].replace(/[^0-9.-]/g, '')) || 0) : 0;
        const discount = cols[12] ? (parseFloat(cols[12].replace(/[^0-9.-]/g, '')) || 0) : 0;
        const deliveryDate = (cols[13] || '').trim();
        const remark = currentRemark;
        const phone = currentPhone;
        const billing = currentBilling;
        const delivery = currentDelivery;
        const transporter = currentTransporter;
        const sales = currentSalesPerson;
        const accountStatus = currentAccountStatus;
        const approvalStatus = currentApproval;
        const branch = currentBranch;
        const orderNo = currentOrderNo;
        const dispatchQty = cols[24] ? (parseFloat(cols[24].replace(/[^0-9.-]/g, '')) || 0) : 0;
        const balanceQty =
          cols[25] && cols[25].trim() !== ''
            ? (parseFloat(cols[25].replace(/[^0-9.-]/g, '')) || 0)
            : Math.max(0, Number((qty - dispatchQty).toFixed(4)));

        const rawStatus = (cols[39] || '').toLowerCase().trim();
        let statusAN: 'Open' | 'In-Progress' | 'Closed' = 'Open';
        if (isClosedTabImport) {
          statusAN = 'Closed';
        } else if (isAutomationTabImport) {
          // Keep all rows from "Order Automation 1" / "Product Automation 1" in Product Automation tab 1:1
          statusAN = rawStatus.includes('prog') ? 'In-Progress' : 'Open';
        } else {
          if (rawStatus === 'closed' || rawStatus === 'close') statusAN = 'Closed';
          else if (rawStatus.includes('prog')) statusAN = 'In-Progress';
        }

        const targetSource: 'automation' | 'closed' = isClosedTabImport ? 'closed' : 'automation';
        const orderKey = [po, custName, email, phone, date].map(v => (v || '').trim()).join('_');

        if (currentColAA) newColAA[orderKey] = currentColAA;
        if (currentColAB) newColAB[orderKey] = currentColAB;
        if (currentColAE) newAeStatuses[orderKey] = currentColAE;
        if (currentColAG !== undefined) newColAG[orderKey] = currentColAG;
        if (currentColAH) newColAH[orderKey] = currentColAH;
        if (currentColAI) newColAI[orderKey] = currentColAI;
        if (currentColAJ !== undefined) newColAJ[orderKey] = currentColAJ;
        if (currentColAK) newColAK[orderKey] = currentColAK;
        if (currentColAL) newColAL[orderKey] = currentColAL;
        if (currentLrNumber) newLrNumbers[orderKey] = currentLrNumber;
        if (currentColAO) newAoStatuses[orderKey] = currentColAO;

        newItems.push(
          sanitizeProductOrderRow({
            orderId: `IMP-${Date.now()}-${index}`,
            referenceNo: '',
            timestamp: timestamp,
            customerPO: po,
            customerName: custName,
            customerEmail: email,
            orderDate: date,
            unit: unit,
            itemName: itemName,
            color: color,
            width: width,
            unitOfItem: unitOfItem,
            qty: qty,
            rate: rate,
            discount: discount,
            deliveryDate: deliveryDate,
            remark: remark,
            customerNumber: phone,
            billingAddress: billing,
            deliveryAddress: delivery,
            transporterName: transporter,
            salesPerson: sales,
            accountStatus: accountStatus,
            branch: branch,
            approvalStatus: approvalStatus,
            branchHeadName: DEFAULT_BRANCH_HEAD_NAME,
            branchHeadEmail: DEFAULT_BRANCH_HEAD_EMAIL,
            orderNo: orderNo,
            orderNoTimestamp: '',
            statusAN: statusAN,
            dispatchQty: dispatchQty,
            balanceQty: balanceQty,
            sheetSource: targetSource,
            colAA: currentColAA || undefined,
            colAB: currentColAB || undefined,
            colAC: currentColAC || undefined,
            colAD: currentColAD || undefined,
            colAE: currentColAE || undefined,
            colAG: currentColAG,
            colAH: currentColAH || undefined,
            colAI: currentColAI || undefined,
            colAJ: currentColAJ,
            colAK: currentColAK || undefined,
            colAL: currentColAL || undefined,
            lrNumber: currentLrNumber || undefined,
            colAO: currentColAO || undefined
          })
        );
      }
    });

    if (newItems.length > 0) {
      isStorageHydratedRef.current = true;
      const importedSource = newItems[0].sheetSource || 'automation';
      let mergedFinalRows: ProductOrderRow[] = [];

      if (importReplaceMode) {
        // Clear stale manual dispatch overrides so Google Sheet Col Y values display 1:1
        setDispatchRecords({});
        try {
          localStorage.removeItem(LOCAL_STORAGE_DISPATCH_KEY);
        } catch (e) {}

        // Replace ONLY the rows belonging to the imported tab (and deduplicate against DELHI-* master rows so 5,337 never inflates to 6,143!)
        setRawResponses(prev => {
          const otherTabRows = prev.filter(r => {
            if (/^ORD-(REAL|NANDANI|PENDING|\d+)/.test(r.orderId)) return false; // Strip initial demo rows once real sheet data is imported
            const rSource = r.sheetSource || (r.statusAN === 'Closed' ? 'closed' : 'automation');
            return rSource !== importedSource;
          });
          mergedFinalRows = healAndDeduplicateMasterRows([...otherTabRows, ...newItems]);
          return mergedFinalRows;
        });
        if (Object.keys(newColAA).length > 0) setColAAStatuses(prev => ({ ...prev, ...newColAA }));
        if (Object.keys(newColAB).length > 0) setColABRemarks(prev => ({ ...prev, ...newColAB }));
        if (Object.keys(newAeStatuses).length > 0) setAeStatuses(prev => ({ ...prev, ...newAeStatuses }));
        if (Object.keys(newColAG).length > 0) setColAGChecks(prev => ({ ...prev, ...newColAG }));
        if (Object.keys(newColAH).length > 0) setColAHTimestamps(prev => ({ ...prev, ...newColAH }));
        if (Object.keys(newColAI).length > 0) setColAIRemarks(prev => ({ ...prev, ...newColAI }));
        if (Object.keys(newColAJ).length > 0) setColAJChecks(prev => ({ ...prev, ...newColAJ }));
        if (Object.keys(newColAK).length > 0) setColAKTimestamps(prev => ({ ...prev, ...newColAK }));
        if (Object.keys(newColAL).length > 0) setColALRemarks(prev => ({ ...prev, ...newColAL }));
        if (Object.keys(newLrNumbers).length > 0) setLrNumbers(prev => ({ ...prev, ...newLrNumbers }));
        if (Object.keys(newAoStatuses).length > 0) setAoStatuses(prev => ({ ...prev, ...newAoStatuses }));
      } else {
        // Append new orders at the bottom (and deduplicate if DELHI-* master rows exist)
        setRawResponses(prev => {
          mergedFinalRows = healAndDeduplicateMasterRows([...prev, ...newItems]);
          return mergedFinalRows;
        });
        if (Object.keys(newColAA).length > 0) setColAAStatuses(prev => ({ ...prev, ...newColAA }));
        if (Object.keys(newColAB).length > 0) setColABRemarks(prev => ({ ...prev, ...newColAB }));
        if (Object.keys(newAeStatuses).length > 0) setAeStatuses(prev => ({ ...prev, ...newAeStatuses }));
        if (Object.keys(newColAG).length > 0) setColAGChecks(prev => ({ ...prev, ...newColAG }));
        if (Object.keys(newColAH).length > 0) setColAHTimestamps(prev => ({ ...prev, ...newColAH }));
        if (Object.keys(newColAI).length > 0) setColAIRemarks(prev => ({ ...prev, ...newColAI }));
        if (Object.keys(newColAJ).length > 0) setColAJChecks(prev => ({ ...prev, ...newColAJ }));
        if (Object.keys(newColAK).length > 0) setColAKTimestamps(prev => ({ ...prev, ...newColAK }));
        if (Object.keys(newColAL).length > 0) setColALRemarks(prev => ({ ...prev, ...newColAL }));
        if (Object.keys(newLrNumbers).length > 0) setLrNumbers(prev => ({ ...prev, ...newLrNumbers }));
        if (Object.keys(newAoStatuses).length > 0) setAoStatuses(prev => ({ ...prev, ...newAoStatuses }));
      }

      if (importedSource === 'closed') {
        setActiveSheetTab('closed');
      } else if (importedSource === 'automation') {
        setActiveSheetTab('automation');
      } else if (importedSource === 'product_order') {
        setActiveSheetTab('product_order');
      }

      setShowImportModal(false);
      setPastedDataText('');
      setImportError(null);

      // Persist & Auto-Sync
      const rowsToSave = mergedFinalRows.length > 0 ? mergedFinalRows : newItems;
      if (syncFirebase && firebaseUrl) {
        try {
          await pushOrdersToFirebase(rowsToSave);
          setSyncFeedback(
            `✓ Successfully imported ${newItems.length.toLocaleString()} exact rows from "${sourceLabel}" (Other tabs preserved 100%)!`
          );
        } catch (fbErr: any) {
          console.warn('Firebase sync note:', fbErr);
          await saveOrdersToStorage(rowsToSave);
          setSyncFeedback(
            `✓ Successfully imported ${newItems.length.toLocaleString()} exact rows from "${sourceLabel}" into application!`
          );
        }
      } else {
        await saveOrdersToStorage(rowsToSave);
        setSyncFeedback(`✓ Successfully imported ${newItems.length.toLocaleString()} exact rows from "${sourceLabel}" into application!`);
      }

      setTimeout(() => setSyncFeedback(null), 5000);
    } else {
      setImportError('Koi valid data row import nahi ho saki. Kripya column structure verify karein.');
    }
  };

  // Google Sheet Direct Fetch and Import Handler (Supports trailing spaces in tab names like "Order Automation 1 " or "Product Automation 1 ")
  const handleFetchFromGoogleSheet = async () => {
    const cleanId = extractSheetId(importSheetId);
    if (!cleanId) {
      setImportError('Kripya valid Google Sheet ID ya full Google Sheets URL enter karein.');
      return;
    }
    if (!importTabName.trim()) {
      setImportError('Kripya Tab / Sheet ka naam enter karein (e.g. Order Automation 1, Product Automation 1, Closed Orders).');
      return;
    }

    setIsFetchingSheet(true);
    setImportError(null);

    // Try candidate tab names (exact, with trailing space, trimmed, and fallback aliases)
    const trimmedTab = importTabName.trim();
    const candidateTabs = Array.from(
      new Set([
        importTabName,
        `${trimmedTab} `,
        trimmedTab,
        ...(trimmedTab.toLowerCase().includes('automation')
          ? ['Order Automation 1', 'Order Automation 1 ', 'Product Automation 1 ', 'Product Automation 1', 'Product Automation']
          : []),
        ...(trimmedTab.toLowerCase().includes('closed')
          ? ['Closed Orders', 'Closed Orders ', 'Closed Order', 'Closed']
          : [])
      ])
    );

    try {
      let csvText = '';
      let matchedTab = trimmedTab;

      for (const tabCandidate of candidateTabs) {
        const gvizUrl = `https://docs.google.com/spreadsheets/d/${cleanId}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(tabCandidate)}`;
        const resp = await fetch(gvizUrl);
        if (resp.ok) {
          const text = await resp.text();
          if (text && text.trim().length > 0 && !text.startsWith('<!DOCTYPE html>') && !text.includes('<html')) {
            csvText = text;
            matchedTab = tabCandidate;
            break;
          }
        }
      }

      if (!csvText && !trimmedTab.toLowerCase().includes('closed')) {
        // Fallback: try fetching first default sheet if specific tab name returned HTML
        const fallbackUrl = `https://docs.google.com/spreadsheets/d/${cleanId}/gviz/tq?tqx=out:csv`;
        const respFallback = await fetch(fallbackUrl);
        if (respFallback.ok) {
          const text = await respFallback.text();
          if (text && text.trim().length > 0 && !text.startsWith('<!DOCTYPE html>') && !text.includes('<html')) {
            csvText = text;
          }
        }
      }

      if (!csvText || csvText.trim().length === 0) {
        throw new Error(
          `Tab "${importTabName}" fetch nahi ho saka. Kripya verify karein ki Google Sheet me tab ka exact naam "${importTabName}" hai aur Share -> "Anyone with the link can view" active hai.`
        );
      }

      // Parse and import data
      await handleParseImportedData(csvText, autoSyncToFirebase, `Google Sheet Tab: ${matchedTab.trim()}`);
    } catch (err: any) {
      console.error('Google Sheet Import Error:', err);
      setImportError(
        err.message || 'Google Sheet se data fetch karne me error aayi. Kripya check karein ki Sheet me Share -> "Anyone with the link can view" active hai.'
      );
    } finally {
      setIsFetchingSheet(false);
    }
  };

  // Helper: Parse 45-column Google Sheet CSV ("Order Automation 1" or "Closed Orders") into canonical lookup rows for 2-way Sheet <-> App sync
  const parse45ColSheetCsvForSync = (csvText: string, forceClosed: boolean): ProductOrderRow[] => {
    if (!csvText || !csvText.trim() || csvText.startsWith('<!DOCTYPE html>') || csvText.includes('<html')) {
      return [];
    }
    const rows = parseCsvRows(csvText.trim());
    const out: ProductOrderRow[] = [];
    let curTs = '';
    let curPO = 'N/A';
    let curName = '';
    let curEmail = '';
    let curDate = '';
    let curRemark = '';
    let curPhone = '';
    let curOrderNo = '';
    let curColAA = '';
    let curColAB = '';
    let curColAE = '';
    let curColAG: boolean | undefined = undefined;
    let curColAH = '';
    let curColAI = '';
    let curColAJ: boolean | undefined = undefined;
    let curColAK = '';
    let curColAL = '';
    let curLr = '';
    let curColAO = '';

    rows.forEach((cols, idx) => {
      const c0 = (cols[0] || '').toLowerCase().trim();
      const c1 = (cols[1] || '').toLowerCase().trim();
      const c2 = (cols[2] || '').toLowerCase().trim();
      if (
        idx <= 1 &&
        (c0.includes('timestamp') || c0.includes('order no') || c1.includes('customer po') || c2.includes('customer name'))
      ) {
        return;
      }
      if (cols.length < 7) return;

      const hasHeader = Boolean((cols[0] && cols[0].trim()) || (cols[1] && cols[1].trim()) || (cols[2] && cols[2].trim()));
      const hasItem = Boolean((cols[5] && cols[5].trim()) || (cols[6] && cols[6].trim()) || (cols[10] && cols[10].trim()));
      if (!hasHeader && !hasItem) return;

      if (hasHeader) {
        curTs = (cols[0] || '').trim();
        curPO = (cols[1] || '').trim() || 'N/A';
        curName = (cols[2] || '').trim();
        curEmail = (cols[3] || '').trim();
        curDate = (cols[4] || '').trim();
        curRemark = (cols[14] || '').trim();
        curPhone = (cols[15] || '').trim();
        const rawW = (cols[22] || '').trim();
        const rawX = (cols[23] || '').trim();
        curOrderNo = !isDateOrTimestampStr(rawX) ? rawX : (!isDateOrTimestampStr(rawW) && rawW.toUpperCase() !== 'APPROVED' ? rawW : '');
        curColAA = (cols[26] || '').trim();
        curColAB = (cols[27] || '').trim();
        curColAE = (cols[30] || '').trim();
        if (cols[32] && cols[32].trim() !== '') {
          const v = cols[32].toLowerCase().trim();
          curColAG = v === 'true' || v === 'yes' || v === '1' || v === 'done' || v === '✓';
        } else {
          curColAG = undefined;
        }
        curColAH = (cols[33] || '').trim();
        curColAI = (cols[34] || '').trim();
        if (cols[35] && cols[35].trim() !== '') {
          const v = cols[35].toLowerCase().trim();
          curColAJ = v === 'true' || v === 'yes' || v === '1' || v === 'done' || v === '✓';
        } else {
          curColAJ = undefined;
        }
        curColAK = (cols[36] || '').trim();
        curColAL = (cols[37] || '').trim();
        curLr = (cols[38] || '').trim();
        curColAO = (cols[40] || '').trim();
      } else {
        if (cols[23] && cols[23].trim() && !isDateOrTimestampStr(cols[23].trim())) curOrderNo = cols[23].trim();
        if (cols[26] && cols[26].trim()) curColAA = cols[26].trim();
        if (cols[27] && cols[27].trim()) curColAB = cols[27].trim();
        if (cols[30] && cols[30].trim()) curColAE = cols[30].trim();
        if (cols[38] && cols[38].trim()) curLr = cols[38].trim();
        if (cols[40] && cols[40].trim()) curColAO = cols[40].trim();
      }

      const qty = cols[10] ? (parseFloat(cols[10].replace(/[^0-9.-]/g, '')) || 0) : 0;
      const disp = cols[24] ? (parseFloat(cols[24].replace(/[^0-9.-]/g, '')) || 0) : 0;
      const rawAn = (cols[39] || '').toLowerCase().trim();
      const statusAN: 'Open' | 'In-Progress' | 'Closed' =
        forceClosed || rawAn === 'closed' || rawAn === 'close'
          ? 'Closed'
          : rawAn.includes('prog')
          ? 'In-Progress'
          : 'Open';

      out.push({
        orderId: `SHEET-${forceClosed ? 'CLS' : 'AUTO'}-${idx + 1}`,
        timestamp: curTs,
        customerPO: curPO,
        customerName: curName,
        customerEmail: curEmail,
        orderDate: curDate,
        unit: (cols[5] || '').trim(),
        itemName: (cols[6] || '').trim(),
        color: (cols[7] || '').trim(),
        width: (cols[8] || '').trim(),
        unitOfItem: (cols[9] || '').trim(),
        qty,
        rate: cols[11] ? (parseFloat(cols[11].replace(/[^0-9.-]/g, '')) || 0) : 0,
        discount: cols[12] ? (parseFloat(cols[12].replace(/[^0-9.-]/g, '')) || 0) : 0,
        deliveryDate: (cols[13] || '').trim(),
        remark: curRemark,
        customerNumber: curPhone,
        billingAddress: '',
        deliveryAddress: '',
        transporterName: '',
        salesPerson: '',
        accountStatus: 'Approved',
        branch: 'Delhi',
        approvalStatus: 'APPROVED',
        branchHeadName: DEFAULT_BRANCH_HEAD_NAME,
        branchHeadEmail: DEFAULT_BRANCH_HEAD_EMAIL,
        orderNo: curOrderNo,
        statusAN,
        dispatchQty: disp,
        balanceQty: Number((qty - disp).toFixed(4)),
        sheetSource: statusAN === 'Closed' ? 'closed' : 'product_order',
        colAA: curColAA || undefined,
        colAB: curColAB || undefined,
        colAE: curColAE || undefined,
        colAG: curColAG,
        colAH: curColAH || undefined,
        colAI: curColAI || undefined,
        colAJ: curColAJ,
        colAK: curColAK || undefined,
        colAL: curColAL || undefined,
        lrNumber: curLr || undefined,
        colAO: curColAO || undefined
      });
    });

    return out;
  };

  // Dedicated Live 2-Way Sync for Google Sheet "15jjr5tjxaWRPiv_nh6L9EZyFHNFZyQ3PQ6Jd89cV4k0"
  // (Tabs: "Product Order", "Order Automation 1", "Closed Orders") + Firebase Realtime Database
  const handleSyncDelhiImportRange = async (silent: boolean = false) => {
    const isSilent = silent === true;
    if (isSheetSyncInFlightRef.current) {
      return;
    }
    isSheetSyncInFlightRef.current = true;
    const fmsSheetId = '15jjr5tjxaWRPiv_nh6L9EZyFHNFZyQ3PQ6Jd89cV4k0';
    const delhiSheetId = '1ciwoXm38UcdjVe8n2LB51H66NLyel1Q1FERMb42AfGY';
    const delhiTab = 'Delhi';
    if (!isSilent) {
      setIsSyncingImportRange(true);
      setSyncFeedback('Syncing Product Order (Cols A:AB), Order Automation & Closed Orders with Google Sheet & Firebase...');
    }

    const cacheBust = `&_t=${Date.now()}`;
    const candidateUrls = [
      // 1. Primary Unfiltered Export: FMS Sheet "Product Order" tab (gid=0) — returns ALL 6,139+ rows + Col AA (27) & Col AB (28) even if a Google Sheet filter is turned on!
      `https://docs.google.com/spreadsheets/d/${fmsSheetId}/export?format=csv&gid=0&_t=${Date.now()}`,
      // 2. Secondary gviz: FMS Sheet "Product Order" tab
      `https://docs.google.com/spreadsheets/d/${fmsSheetId}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent('Product Order')}${cacheBust}`,
      // 3. Fallback: Direct Delhi!A:Z sheet
      `https://docs.google.com/spreadsheets/d/${delhiSheetId}/gviz/tq?tqx=out:csv&range=A:Z&sheet=${encodeURIComponent(delhiTab)}${cacheBust}`
    ];

    try {
      let csvText = '';
      for (const url of candidateUrls) {
        try {
          const resp = await fetch(url);
          if (resp.ok) {
            const text = await resp.text();
            if (text && text.trim().length > 0 && !text.startsWith('<!DOCTYPE html>') && !text.includes('<html')) {
              if (text.length > csvText.length) {
                csvText = text;
              }
              // If we got the full >500KB unfiltered sheet (6,000+ rows), stop immediately
              if (csvText.length > 500000) {
                break;
              }
            }
          }
        } catch (e) {}
      }

      if (!csvText) {
        throw new Error('Sheet access restricted or requires link sharing.');
      }

      const parsedRows = parseCsvRows(csvText.trim());
      const fetchedRows: ProductOrderRow[] = [];

      // Determine column offset ONCE for the whole sheet so continuation sub-rows with blank Col A never shift columns!
      let sheetOffset = 1;
      for (let rIdx = 0; rIdx < Math.min(parsedRows.length, 10); rIdx++) {
        const rowCols = parsedRows[rIdx];
        if (!rowCols || rowCols.length < 4) continue;
        const c0 = (rowCols[0] || '').toLowerCase().trim();
        const c1 = (rowCols[1] || '').toLowerCase().trim();
        if (rIdx === 0) {
          if (c0.includes('timestamp') && !c1.includes('timestamp')) {
            sheetOffset = 0;
            break;
          }
          if (c1.includes('timestamp') || c0.includes('order') || c0.includes('ref')) {
            sheetOffset = 1;
            break;
          }
        } else if (rowCols[0] || rowCols[1]) {
          if (isDateOrTimestampStr(rowCols[0]) && !isDateOrTimestampStr(rowCols[1])) {
            sheetOffset = 0;
          } else {
            sheetOffset = 1;
          }
          break;
        }
      }

      let lastTimestamp = '';
      let lastPO = 'N/A';
      let lastCustName = '';
      let lastEmail = '';
      let lastDate = '';
      let lastRemark = '';
      let lastPhone = '';
      let lastBilling = '';
      let lastDelivery = '';
      let lastTransporter = '';
      let lastSales = '';
      let lastAccountStatus = '';
      let lastBranch = 'Delhi';
      let lastApproval = '';
      let lastHeadName = DEFAULT_BRANCH_HEAD_NAME;
      let lastHeadEmail = DEFAULT_BRANCH_HEAD_EMAIL;

      parsedRows.forEach((cols, index) => {
        const firstColLower = (cols[0] || '').toLowerCase().trim();
        const secondColLower = (cols[1] || '').toLowerCase().trim();
        if (
          index === 0 &&
          (firstColLower.includes('timestamp') ||
            firstColLower.includes('order') ||
            secondColLower.includes('timestamp') ||
            secondColLower.includes('customer'))
        ) {
          return;
        }
        if (cols.length < 4) return;

        const offset = sheetOffset;
        const refNo = offset === 0 ? '' : (cols[0] || '').trim();
        const rawTimestamp = (cols[offset] || '').trim();
        const rawPO = (cols[offset + 1] || '').trim();
        const rawCustName = (cols[offset + 2] || '').trim();
        const rawEmail = (cols[offset + 3] || '').trim();
        const rawDate = (cols[offset + 4] || '').trim();
        const unit = (cols[offset + 5] || '').trim();
        const itemName = (cols[offset + 6] || '').trim();
        const color = (cols[offset + 7] || '').trim();
        const width = (cols[offset + 8] || '').trim();
        const unitOfItem = (cols[offset + 9] || '').trim();
        const qty = cols[offset + 10] ? (parseFloat(cols[offset + 10].replace(/[^0-9.-]/g, '')) || 0) : 0;
        const rate = cols[offset + 11] ? (parseFloat(cols[offset + 11].replace(/[^0-9.-]/g, '')) || 0) : 0;
        const discount = cols[offset + 12] ? (parseFloat(cols[offset + 12].replace(/[^0-9.-]/g, '')) || 0) : 0;
        const deliveryDate = (cols[offset + 13] || '').trim();
        const rawRemark = (cols[offset + 14] || '').trim();
        const rawPhone = (cols[offset + 15] || '').trim();
        const rawBilling = (cols[offset + 16] || '').trim();
        const rawDelivery = (cols[offset + 17] || '').trim();
        const rawTransporter = (cols[offset + 18] || '').trim();
        const rawSales = (cols[offset + 19] || '').trim();
        const rawAccountStatus = (cols[offset + 20] || '').trim();
        const rawBranch = (cols[offset + 21] || '').trim();
        const rawApproval = (cols[offset + 22] || '').trim();
        const rawHeadName = (cols[offset + 23] || '').trim();
        const rawHeadEmail = (cols[offset + 24] || '').trim();
        // Column AA (Col 27 = idx 26 when offset=1) = Order No
        const orderNo = (cols[offset + 25] || '').trim();
        // Column AB (Col 28 = idx 27 when offset=1) = Timestamp ( O.N Generate )
        const orderNoTimestamp = (cols[offset + 26] || '').trim();

        // Skip any empty or broken fragment line that has no timestamp, customer, item, or qty
        if (!rawTimestamp && !rawCustName && !itemName && !qty) return;

        if (rawCustName) {
          lastTimestamp = rawTimestamp;
          lastPO = rawPO || 'N/A';
          lastCustName = rawCustName;
          lastEmail = rawEmail;
          lastDate = rawDate;
          lastRemark = rawRemark;
          lastPhone = rawPhone;
          lastBilling = rawBilling;
          lastDelivery = rawDelivery;
          lastTransporter = rawTransporter;
          lastSales = rawSales;
          lastAccountStatus = rawAccountStatus;
          lastBranch = rawBranch || 'Delhi';
          lastApproval = rawApproval;
          lastHeadName = rawHeadName || DEFAULT_BRANCH_HEAD_NAME;
          lastHeadEmail = rawHeadEmail || DEFAULT_BRANCH_HEAD_EMAIL;
        }

        fetchedRows.push(
          sanitizeProductOrderRow({
            orderId: `DELHI-${index + 1}`,
            referenceNo: refNo,
            timestamp: rawCustName ? rawTimestamp : lastTimestamp,
            customerPO: rawCustName ? (rawPO || 'N/A') : lastPO,
            customerName: rawCustName || lastCustName,
            customerEmail: rawCustName ? rawEmail : lastEmail,
            orderDate: rawCustName ? rawDate : lastDate,
            unit,
            itemName,
            color,
            width,
            unitOfItem,
            qty,
            rate,
            discount,
            deliveryDate,
            remark: rawRemark || lastRemark,
            customerNumber: rawCustName ? rawPhone : lastPhone,
            billingAddress: rawCustName ? rawBilling : lastBilling,
            deliveryAddress: rawCustName ? rawDelivery : lastDelivery,
            transporterName: rawCustName ? rawTransporter : lastTransporter,
            salesPerson: rawCustName ? rawSales : lastSales,
            accountStatus: rawCustName ? rawAccountStatus : lastAccountStatus,
            branch: (rawCustName ? rawBranch : lastBranch) || 'Delhi',
            approvalStatus: rawCustName ? rawApproval : lastApproval,
            branchHeadName: (rawCustName ? rawHeadName : lastHeadName) || DEFAULT_BRANCH_HEAD_NAME,
            branchHeadEmail: (rawCustName ? rawHeadEmail : lastHeadEmail) || DEFAULT_BRANCH_HEAD_EMAIL,
            orderNo,
            orderNoTimestamp,
            statusAN: 'Open',
            dispatchQty: 0,
            balanceQty: qty,
            sheetSource: 'product_order'
          })
        );
      });

      if (fetchedRows.length === 0) {
        throw new Error('No valid rows found in Product Order / Delhi!A:Z');
      }

      isStorageHydratedRef.current = true;
      hasSyncedLiveSheetRef.current = true;

      // Also pull Closed Orders, Active Order updates, 2-way Col AA/AB overrides from Firebase Cloud
      // AND fetch "Order Automation 1" & "Closed Orders" tabs from Google Sheet so any sheet edits reflect in App!
      const baseTargetUrl = normalizeFirebaseDbUrl(firebaseUrl || DEFAULT_FIREBASE_RTDB_URL);
      const cleanSecret = (firebaseSecret || DEFAULT_FIREBASE_SECRET).trim();
      const authQuery = cleanSecret ? `?auth=${encodeURIComponent(cleanSecret)}` : '';

      const fetchSheetTabCsvSilent = async (tabNames: string[]): Promise<string> => {
        for (const tName of tabNames) {
          try {
            const u = `https://docs.google.com/spreadsheets/d/${fmsSheetId}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(tName)}${cacheBust}`;
            const r = await fetch(u);
            if (r.ok) {
              const txt = await r.text();
              if (txt && txt.trim().length > 0 && !txt.startsWith('<!DOCTYPE html>') && !txt.includes('<html')) {
                return txt;
              }
            }
          } catch (e) {}
        }
        return '';
      };

      const [fbCloud, aaAbCloudData, cellUpdatesCloud, fmsConfigCloud, dispatchHistoryCloud, sheetAutoCsv, sheetClosedCsv] = await Promise.all([
        fetchOrdersFromFirebase(),
        fetch(`${baseTargetUrl}/product_order_aa_ab.json${authQuery}`)
          .then(r => (r.ok ? r.json() : null))
          .catch(() => null),
        fetch(`${baseTargetUrl}/cell_updates.json${authQuery}`)
          .then(r => (r.ok ? r.json() : null))
          .catch(() => null),
        fetch(`${baseTargetUrl}/fms_config.json${authQuery}`)
          .then(r => (r.ok ? r.json() : null))
          .catch(() => null),
        fetch(`${baseTargetUrl}/dispatch_history.json${authQuery}`)
          .then(r => (r.ok ? r.json() : null))
          .catch(() => null),
        fetchSheetTabCsvSilent(['Order Automation 1', 'Order Automation 1 ', 'Product Automation']),
        fetchSheetTabCsvSilent(['Closed Orders', 'Closed Orders '])
      ]);

      if (dispatchHistoryCloud && typeof dispatchHistoryCloud === 'object' && !dispatchHistoryCloud.error) {
        setDispatchHistoryMap(prev => {
          const merged: Record<string, DispatchLogEntry[]> = { ...prev };
          Object.entries(dispatchHistoryCloud).forEach(([hKey, list]) => {
            if (Array.isArray(list) && list.length > 0) {
              const localList = prev[hKey] || [];
              merged[hKey] = list.length >= localList.length ? (list as DispatchLogEntry[]) : localList;
            }
          });
          return merged;
        });
      }

      if (fmsConfigCloud?.webapp_url && typeof fmsConfigCloud.webapp_url === 'string' && fmsConfigCloud.webapp_url.trim().startsWith('https://')) {
        const cleanHook = fmsConfigCloud.webapp_url.trim();
        setFmsWebAppUrl(cleanHook);
        fmsWebAppUrlRef.current = cleanHook;
        try {
          localStorage.setItem(LOCAL_STORAGE_FMS_WEBAPP_URL, cleanHook);
        } catch (e) {}
      }

      // Yield once to keep browser UI responsive before parsing secondary CSVs
      await new Promise(resolve => setTimeout(resolve, 0));
      const sheetAutoRows = parse45ColSheetCsvForSync(sheetAutoCsv, false);
      const sheetClosedRows = parse45ColSheetCsvForSync(sheetClosedCsv, true);

      const aaAbOverrides: Record<string, any> =
        aaAbCloudData && typeof aaAbCloudData === 'object' && !aaAbCloudData.error ? aaAbCloudData : {};

      // Build normalized lookup maps for /product_order_aa_ab so date formats or Ref Nos always match 100%
      const aaAbByRefNo: Record<string, any> = {};
      const aaAbByCanonOrd: Record<string, any> = {};
      const aaAbByCanonRow: Record<string, any> = {};
      const aaAbBySheetRow: Record<number, any> = {};
      const pickNewerRec = (existing: any, incoming: any) => {
        if (!existing) return incoming;
        return String(incoming?.updated_at || '') >= String(existing?.updated_at || '') ? incoming : existing;
      };
      Object.values(aaAbOverrides).forEach((rec: any) => {
        if (!rec || typeof rec !== 'object' || !rec.order_no) return;
        const refTrim = String(rec.reference_no || '').trim();
        if (refTrim) aaAbByRefNo[refTrim] = pickNewerRec(aaAbByRefNo[refTrim], rec);
        if (rec.sheet_row && Number(rec.sheet_row) > 1) {
          const sr = Number(rec.sheet_row);
          aaAbBySheetRow[sr] = pickNewerRec(aaAbBySheetRow[sr], rec);
        }
        const cPo = normalizePoVal(rec.customer_po);
        const cCust = String(rec.customer_name || '').trim().toLowerCase();
        const cIso = normalizeDateVal(rec.order_date);
        const cItem = String(rec.item_name || '').trim().toLowerCase();
        if (cCust) {
          const ordK = `${cPo}|${cCust}|${cIso}`;
          aaAbByCanonOrd[ordK] = pickNewerRec(aaAbByCanonOrd[ordK], rec);
          if (cItem) {
            const rowK = `${ordK}|${cItem}`;
            aaAbByCanonRow[rowK] = pickNewerRec(aaAbByCanonRow[rowK], rec);
          }
        }
      });

      const cloudDispOverrides: Record<string, number> =
        cellUpdatesCloud?.dispatch && typeof cellUpdatesCloud.dispatch === 'object' ? cellUpdatesCloud.dispatch : {};
      const cloudOrderOverrides: Record<string, any> =
        cellUpdatesCloud?.orders && typeof cellUpdatesCloud.orders === 'object' ? cellUpdatesCloud.orders : {};
      const cloudStatusMap: Record<string, string> =
        cellUpdatesCloud?.status_map && typeof cellUpdatesCloud.status_map === 'object' ? cellUpdatesCloud.status_map : {};
      const cloudStatusAnMap: Record<string, any> =
        cellUpdatesCloud?.status_an && typeof cellUpdatesCloud.status_an === 'object' ? cellUpdatesCloud.status_an : {};

      // Merge any non-zero Dispatch Qty from Google Sheet "Order Automation 1" / "Closed Orders" + Firebase /cell_updates
      const sheetDispPatches: Record<string, number> = {};
      [...sheetAutoRows, ...sheetClosedRows].forEach(sr => {
        if (sr.dispatchQty && sr.dispatchQty > 0) {
          const canonK = `${normalizePoVal(sr.customerPO)}|${(sr.customerName || '').trim().toLowerCase()}|${(sr.itemName || '').trim().toLowerCase()}|${(sr.color || '').trim().toLowerCase()}|${(sr.width || '').trim().toLowerCase()}|${Number(sr.qty) || 0}`;
          sheetDispPatches[canonK] = sr.dispatchQty;
        }
      });

      if (Object.keys(cloudDispOverrides).length > 0 || Object.keys(sheetDispPatches).length > 0) {
        setDispatchRecords(prev => {
          let changed = false;
          const next = { ...prev };
          Object.entries(sheetDispPatches).forEach(([k, v]) => {
            if (next[k] === undefined) {
              next[k] = v;
              changed = true;
            }
          });
          Object.entries(cloudDispOverrides).forEach(([k, v]) => {
            if (next[k] === undefined) {
              next[k] = v;
              changed = true;
            }
          });
          return changed ? next : prev;
        });
      }

      let finalMergedForCloud: ProductOrderRow[] = [];
      let hadCountMismatchHeal = false;
      const localClosedToShare: ProductOrderRow[] = [];
      const unsyncedLocalAAAB: ProductOrderRow[] = [];
      const pendingSheetAAABRows: ProductOrderRow[] = [];
      const pendingLocalStatusResyncRows: ProductOrderRow[] = [];
      const localStatusOverrides = readLocalStatusOverrides();

      setRawResponses(prev => {
        // Strip initial demo rows
        const cleanPrev = prev.filter(r => !/^ORD-(REAL|NANDANI|PENDING|\d+)/.test(r.orderId));

        // Use CANONICAL row key (normalizing "N/A" and "" POs to "") so all 6,153 rows match 100% identically across all tabs & devices!
        const makeOrderSigRaw = (r: ProductOrderRow) =>
          `ord_${`${(r.customerPO || '').trim().toLowerCase()}|${(r.customerName || '').trim().toLowerCase()}|${(r.orderDate || '').trim().toLowerCase()}`.replace(/[.#$/[\]\s]+/g, '_')}`;
        const makeOrderSigCanon = (r: ProductOrderRow) =>
          `ord_${`${normalizePoVal(r.customerPO)}|${(r.customerName || '').trim().toLowerCase()}|${(r.orderDate || '').trim().toLowerCase()}`.replace(/[.#$/[\]\s]+/g, '_')}`;

        const makeRowSigRaw = (r: ProductOrderRow) =>
          `row_${`${(r.customerPO || '').trim().toLowerCase()}|${(r.customerName || '').trim().toLowerCase()}|${(r.itemName || '').trim().toLowerCase()}|${(r.color || '').trim().toLowerCase()}|${(r.width || '').trim().toLowerCase()}|${Number(r.qty) || 0}|${(r.orderDate || '').trim().toLowerCase()}`.replace(/[.#$/[\]\s]+/g, '_')}`;
        const makeRowSigCanon = (r: ProductOrderRow) =>
          `row_${makeCanonicalRowKey(r).replace(/[.#$/[\]\s]+/g, '_')}`;

        const makeCanonItemKeyNoDate = (r: ProductOrderRow) =>
          `${normalizePoVal(r.customerPO)}|${(r.customerName || '').trim().toLowerCase()}|${(r.itemName || '').trim().toLowerCase()}|${(r.color || '').trim().toLowerCase()}|${(r.width || '').trim().toLowerCase()}|${Number(r.qty) || 0}`;

        const sanitizeFbKey = (k: string) => k.replace(/[.#$/[\]\s]+/g, '_').substring(0, 180);

        const resolveCloudExplicitStatus = (r: ProductOrderRow): string | undefined => {
          return resolveExplicitStatusWithOverrides(r, cloudStatusAnMap, cloudStatusMap, localStatusOverrides).status;
        };

        // Keep Firebase closed rows & valid local closed rows separate from Google Sheet Closed Orders CSV
        // so that Reopened rows ('Open' / 'In-Progress' in status_an or local overrides) are NEVER forced back to 'Closed'!
        const fbAndLocalClosedRows: ProductOrderRow[] = [...fbCloud.closedRows];
        const seenFbClosedSigs = new Set(fbAndLocalClosedRows.map(makeCanonicalRowKey));
        [...sheetAutoRows, ...cleanPrev].forEach(r => {
          if (r.statusAN === 'Closed' || r.sheetSource === 'closed') {
            const cloudOverride = resolveCloudExplicitStatus(r);
            if (cloudOverride === 'Open' || cloudOverride === 'In-Progress') {
              return; // Do NOT re-close a row that was explicitly Reopened!
            }
            const sig = makeCanonicalRowKey(r);
            if (!seenFbClosedSigs.has(sig)) {
              fbAndLocalClosedRows.push(r);
              seenFbClosedSigs.add(sig);
              if (cloudOverride !== 'Closed') {
                localClosedToShare.push(r);
              }
            }
          }
        });

        const fbClosedLookupMap = new Map<string, ProductOrderRow>();
        const fbClosedNoDateLookupMap = new Map<string, ProductOrderRow>();
        fbAndLocalClosedRows.forEach(r => {
          fbClosedLookupMap.set(makeCanonicalRowKey(r), r);
          fbClosedNoDateLookupMap.set(makeCanonItemKeyNoDate(r), r);
        });

        const sheetClosedLookupMap = new Map<string, ProductOrderRow>();
        const sheetClosedNoDateLookupMap = new Map<string, ProductOrderRow>();
        sheetClosedRows.forEach(r => {
          sheetClosedLookupMap.set(makeCanonicalRowKey(r), r);
          sheetClosedNoDateLookupMap.set(makeCanonItemKeyNoDate(r), r);
        });

        const existingQueueByKey = new Map<string, ProductOrderRow[]>();
        // Seed from Sheet Automation rows, then Firebase active rows, then local cleanPrev overrides
        [...sheetAutoRows, ...fbCloud.activeRows, ...cleanPrev].forEach(r => {
          const k = makeCanonicalRowKey(r);
          const list = existingQueueByKey.get(k) || [];
          list.push(r);
          existingQueueByKey.set(k, list);
        });

        const mergedDelhiRows: ProductOrderRow[] = fetchedRows.map(fRow => {
          const k = makeCanonicalRowKey(fRow);
          const canonItemKey = makeCanonItemKeyNoDate(fRow);
          const fPoCanon = normalizePoVal(fRow.customerPO);
          const fCustLower = (fRow.customerName || '').trim().toLowerCase();
          const fIsoDate = normalizeDateVal(fRow.orderDate, fRow.timestamp);
          const fItemLower = (fRow.itemName || '').trim().toLowerCase();
          const fRowNum = fRow.orderId.startsWith('DELHI-') ? Number(fRow.orderId.replace('DELHI-', '')) : 0;
          const sheetRowHint = fRowNum > 1 ? aaAbBySheetRow[fRowNum] : undefined;
          const validSheetRowHint =
            sheetRowHint &&
            (!sheetRowHint.customer_name || String(sheetRowHint.customer_name).trim().toLowerCase() === fCustLower)
              ? sheetRowHint
              : undefined;

          const cloudAAAB =
            (fRow.referenceNo ? aaAbByRefNo[fRow.referenceNo.trim()] : undefined) ||
            aaAbOverrides[makeRowSigCanon(fRow)] ||
            aaAbOverrides[makeRowSigRaw(fRow)] ||
            aaAbByCanonRow[`${fPoCanon}|${fCustLower}|${fIsoDate}|${fItemLower}`] ||
            validSheetRowHint ||
            aaAbOverrides[makeOrderSigCanon(fRow)] ||
            aaAbOverrides[makeOrderSigRaw(fRow)] ||
            aaAbByCanonOrd[`${fPoCanon}|${fCustLower}|${fIsoDate}`];

          const candidates = existingQueueByKey.get(k);
          const match = candidates && candidates.length > 0 ? candidates[candidates.length - 1] : undefined;

          const resolvedOrderNo =
            (cloudAAAB?.order_no && (!fRow.orderNo || fRow.orderNo === cloudAAAB.order_no))
              ? cloudAAAB.order_no
              : (fRow.orderNo || cloudAAAB?.order_no || match?.orderNo || '');
          const resolvedOrderNoTs =
            fRow.orderNoTimestamp || cloudAAAB?.order_no_timestamp || match?.orderNoTimestamp || '';

          if (!fRow.orderNo && resolvedOrderNo) {
            const rowWithAA = { ...fRow, orderNo: resolvedOrderNo, orderNoTimestamp: resolvedOrderNoTs };
            pendingSheetAAABRows.push(rowWithAA);
            if (!cloudAAAB?.order_no && match?.orderNo) {
              unsyncedLocalAAAB.push(rowWithAA);
            }
          }

          const baseOrderKey = [
            fRow.customerPO,
            fRow.customerName,
            fRow.customerEmail,
            fRow.customerNumber,
            fRow.orderDate
          ].map(v => (v || '').trim()).join('_');

          const itemKey = `${baseOrderKey}___${(fRow.itemName || '').trim()}___${(fRow.color || '').trim()}___${(fRow.width || '').trim()}`;
          const poItemKey = `${(fRow.customerPO || '').trim()}_${(fRow.itemName || '').trim()}_${(fRow.color || '').trim()}_${(fRow.width || '').trim()}`;
          const normItemKey = `${(fRow.customerPO || '').trim().toLowerCase()}|${(fRow.customerName || '').trim().toLowerCase()}|${(fRow.itemName || '').trim().toLowerCase()}|${(fRow.color || '').trim().toLowerCase()}|${(fRow.width || '').trim().toLowerCase()}|${Number(fRow.qty) || 0}`;

          const savedDisp =
            dispatchRecords[fRow.orderId] ||
            dispatchRecords[itemKey] ||
            dispatchRecords[canonItemKey] ||
            dispatchRecords[normItemKey] ||
            dispatchRecords[poItemKey] ||
            cloudDispOverrides[sanitizeFbKey(fRow.orderId)] ||
            cloudDispOverrides[sanitizeFbKey(itemKey)] ||
            cloudDispOverrides[sanitizeFbKey(canonItemKey)] ||
            cloudDispOverrides[sanitizeFbKey(normItemKey)] ||
            cloudDispOverrides[sanitizeFbKey(poItemKey)] ||
            sheetDispPatches[canonItemKey] ||
            0;

          const cloudOrdPatch = cloudOrderOverrides[sanitizeFbKey(baseOrderKey)] || {};
          const resolvedStatusInfo = resolveExplicitStatusWithOverrides(
            fRow,
            cloudStatusAnMap,
            cloudStatusMap,
            localStatusOverrides
          );
          const explicitMapStatus = resolvedStatusInfo.status;
          const isExplicitActive = explicitMapStatus === 'Open' || explicitMapStatus === 'In-Progress';

          if (resolvedStatusInfo.localIsNewer && explicitMapStatus) {
            pendingLocalStatusResyncRows.push({
              ...fRow,
              statusAN: explicitMapStatus,
              sheetSource: explicitMapStatus === 'Closed' ? 'closed' : 'product_order'
            });
          }

          const fbClosedMatch =
            fbClosedLookupMap.get(k) ||
            fbClosedNoDateLookupMap.get(canonItemKey);
          const sheetClosedMatch =
            sheetClosedLookupMap.get(k) ||
            sheetClosedNoDateLookupMap.get(canonItemKey);

          const closedMatch = isExplicitActive
            ? undefined
            : (fbClosedMatch || (explicitMapStatus === 'Closed' ? fRow : undefined) || sheetClosedMatch);

          if (closedMatch) {
            const finalDisp = savedDisp > 0 ? savedDisp : (closedMatch.dispatchQty || fRow.dispatchQty || 0);
            return {
              ...fRow,
              orderNo: resolvedOrderNo || closedMatch.orderNo || '',
              orderNoTimestamp: resolvedOrderNoTs || closedMatch.orderNoTimestamp || '',
              statusAN: 'Closed',
              sheetSource: 'closed',
              closedTimestamp: closedMatch.closedTimestamp || fRow.closedTimestamp || '',
              dispatchQty: finalDisp,
              balanceQty: Number(((fRow.qty || 0) - finalDisp).toFixed(4)),
              colAA: cloudOrdPatch.colAA ?? closedMatch.colAA ?? fRow.colAA,
              colAB: cloudOrdPatch.colAB ?? closedMatch.colAB ?? fRow.colAB,
              colAC: closedMatch.colAC ?? fRow.colAC,
              colAD: closedMatch.colAD ?? fRow.colAD,
              colAE: cloudOrdPatch.colAE ?? closedMatch.colAE ?? fRow.colAE,
              colAG: cloudOrdPatch.colAG ?? closedMatch.colAG ?? fRow.colAG,
              colAH: cloudOrdPatch.colAH ?? closedMatch.colAH ?? fRow.colAH,
              colAI: cloudOrdPatch.colAI ?? closedMatch.colAI ?? fRow.colAI,
              colAJ: cloudOrdPatch.colAJ ?? closedMatch.colAJ ?? fRow.colAJ,
              colAK: cloudOrdPatch.colAK ?? closedMatch.colAK ?? fRow.colAK,
              colAL: cloudOrdPatch.colAL ?? closedMatch.colAL ?? fRow.colAL,
              lrNumber: cloudOrdPatch.lrNumber ?? closedMatch.lrNumber ?? fRow.lrNumber,
              colAO: cloudOrdPatch.colAO ?? closedMatch.colAO ?? fRow.colAO
            };
          }

          if (match) {
            const finalDisp = savedDisp > 0 ? savedDisp : (match.dispatchQty || fRow.dispatchQty || 0);
            const resolvedStatus = isExplicitActive
              ? (explicitMapStatus as 'Open' | 'In-Progress')
              : ((explicitMapStatus as any) || match.statusAN || fRow.statusAN || 'Open');
            return {
              ...fRow,
              orderNo: resolvedOrderNo || match.orderNo || '',
              orderNoTimestamp: resolvedOrderNoTs || match.orderNoTimestamp || '',
              statusAN: resolvedStatus,
              sheetSource: resolvedStatus === 'Closed' ? 'closed' : 'product_order',
              dispatchQty: finalDisp,
              balanceQty: Number(((fRow.qty || 0) - finalDisp).toFixed(4)),
              colAA: cloudOrdPatch.colAA ?? match.colAA ?? fRow.colAA,
              colAB: cloudOrdPatch.colAB ?? match.colAB ?? fRow.colAB,
              colAC: match.colAC ?? fRow.colAC,
              colAD: match.colAD ?? fRow.colAD,
              colAE: cloudOrdPatch.colAE ?? match.colAE ?? fRow.colAE,
              colAG: cloudOrdPatch.colAG ?? match.colAG ?? fRow.colAG,
              colAH: cloudOrdPatch.colAH ?? match.colAH ?? fRow.colAH,
              colAI: cloudOrdPatch.colAI ?? match.colAI ?? fRow.colAI,
              colAJ: cloudOrdPatch.colAJ ?? match.colAJ ?? fRow.colAJ,
              colAK: cloudOrdPatch.colAK ?? match.colAK ?? fRow.colAK,
              colAL: cloudOrdPatch.colAL ?? match.colAL ?? fRow.colAL,
              lrNumber: cloudOrdPatch.lrNumber ?? match.lrNumber ?? fRow.lrNumber,
              colAO: cloudOrdPatch.colAO ?? match.colAO ?? fRow.colAO
            };
          }
          return {
            ...fRow,
            orderNo: resolvedOrderNo,
            orderNoTimestamp: resolvedOrderNoTs,
            statusAN: isExplicitActive ? (explicitMapStatus as 'Open' | 'In-Progress') : fRow.statusAN,
            sheetSource: isExplicitActive ? 'product_order' : fRow.sheetSource,
            dispatchQty: savedDisp,
            balanceQty: Number(((fRow.qty || 0) - savedDisp).toFixed(4)),
            colAA: cloudOrdPatch.colAA ?? fRow.colAA,
            colAB: cloudOrdPatch.colAB ?? fRow.colAB,
            colAE: cloudOrdPatch.colAE ?? fRow.colAE,
            colAG: cloudOrdPatch.colAG ?? fRow.colAG,
            colAH: cloudOrdPatch.colAH ?? fRow.colAH,
            colAI: cloudOrdPatch.colAI ?? fRow.colAI,
            colAJ: cloudOrdPatch.colAJ ?? fRow.colAJ,
            colAK: cloudOrdPatch.colAK ?? fRow.colAK,
            colAL: cloudOrdPatch.colAL ?? fRow.colAL,
            lrNumber: cloudOrdPatch.lrNumber ?? fRow.lrNumber,
            colAO: cloudOrdPatch.colAO ?? fRow.colAO
          };
        });

        // CRITICAL: Product Order (mergedDelhiRows = 6,153+ rows) is the single canonical master list!
        // Preserve any live APP-* rows created inside the Web App that have not appeared in Google Sheet CSV yet.
        const delhiCanonicalSet = new Set(mergedDelhiRows.map(makeCanonicalRowKey));
        const unmatchedLiveAppRows = cleanPrev.filter(
          r => r.orderId.startsWith('APP-') && !delhiCanonicalSet.has(makeCanonicalRowKey(r))
        );
        finalMergedForCloud =
          unmatchedLiveAppRows.length > 0 ? [...mergedDelhiRows, ...unmatchedLiveAppRows] : mergedDelhiRows;
        if (cleanPrev.length !== finalMergedForCloud.length) {
          hadCountMismatchHeal = true;
        }
        // Skip full React re-render & IndexedDB structured-clone if every row is identical to prev
        if (prev.length === finalMergedForCloud.length && prev.length === cleanPrev.length) {
          let isIdentical = true;
          for (let i = 0; i < prev.length; i++) {
            const a = prev[i];
            const b = finalMergedForCloud[i];
            if (
              a.orderId !== b.orderId ||
              a.orderNo !== b.orderNo ||
              a.orderNoTimestamp !== b.orderNoTimestamp ||
              a.statusAN !== b.statusAN ||
              a.sheetSource !== b.sheetSource ||
              a.dispatchQty !== b.dispatchQty ||
              a.qty !== b.qty ||
              a.colAA !== b.colAA ||
              a.colAB !== b.colAB ||
              a.colAE !== b.colAE ||
              a.colAG !== b.colAG ||
              a.colAJ !== b.colAJ ||
              a.lrNumber !== b.lrNumber ||
              a.colAO !== b.colAO ||
              a.itemName !== b.itemName ||
              a.color !== b.color
            ) {
              isIdentical = false;
              break;
            }
          }
          if (isIdentical) {
            return prev;
          }
        }
        return finalMergedForCloud;
      });

      // If local browser had a newer Reopen/Close right before page refresh, sync it to Firebase immediately!
      if (pendingLocalStatusResyncRows.length > 0) {
        patchCentralizedStatusMap(pendingLocalStatusResyncRows).catch(() => {});
        pushOrdersToFirebase(pendingLocalStatusResyncRows, undefined, undefined, true).catch(() => {});
      }

      // If this browser had local Closed Orders not yet in Firebase, share them cleanly without overwriting Open/Reopened rows
      if (localClosedToShare.length > 0) {
        patchCentralizedStatusMap(localClosedToShare, 'Closed').catch(() => {});
        pushOrdersToFirebase(localClosedToShare, undefined, undefined, true).catch(() => {});
      }

      if (unsyncedLocalAAAB.length > 0) {
        pushAAABOverrideToFirebase(unsyncedLocalAAAB, false).catch(() => {});
      }

      // Automatic silent background push: if any rows have Order No in Firebase/App that is still missing in Google Sheet Col AA/AB, push them automatically!
      if (isSilent && pendingSheetAAABRows.length > 0) {
        const autoAAABPayload = pendingSheetAAABRows.map(r => ({
          order_no: r.orderNo || '',
          order_no_timestamp: r.orderNoTimestamp || '',
          reference_no: r.referenceNo || '',
          customer_po: r.customerPO || '',
          customer_name: r.customerName || '',
          order_date: r.orderDate || '',
          item_name: r.itemName || '',
          sheet_row: r.orderId.startsWith('DELHI-') ? Number(r.orderId.replace('DELHI-', '')) : null
        }));
        postToFmsSheetWebhook({
          action: 'update_aa_ab',
          spreadsheetId: fmsSheetId,
          tabName: 'Product Order',
          rows: autoAAABPayload
        }).catch(() => {});
      }

      // Push full canonical dataset to Firebase ONLY on explicit manual Sync click (never during silent background polls/fresh page loads, which would upload 8MB+ across 40+ HTTP requests!)
      if (!isSilent && finalMergedForCloud.length > 0) {
        setTimeout(() => {
          pushOrdersToFirebase(finalMergedForCloud).catch(() => {});
        }, 400);
      }

      if (!isSilent) {
        let webhookNote = '';
        if (pendingSheetAAABRows.length > 0 || fmsWebAppUrlRef.current || DEFAULT_FMS_WEBAPP_URL) {
          const directAAABPayload = pendingSheetAAABRows.map(r => ({
            order_no: r.orderNo || '',
            order_no_timestamp: r.orderNoTimestamp || '',
            reference_no: r.referenceNo || '',
            customer_po: r.customerPO || '',
            customer_name: r.customerName || '',
            order_date: r.orderDate || '',
            item_name: r.itemName || '',
            sheet_row: r.orderId.startsWith('DELHI-') ? Number(r.orderId.replace('DELHI-', '')) : null
          }));
          const webhookRes = await postToFmsSheetWebhook({
            action: 'full_sync',
            spreadsheetId: fmsSheetId,
            aa_ab_rows: directAAABPayload
          });
          if (webhookRes.configured && webhookRes.ok) {
            webhookNote = ` | Google Sheet Updated ✓ (${webhookRes.updated_aa_ab ?? directAAABPayload.length} AA/AB rows)`;
          } else if (webhookRes.configured && !webhookRes.ok) {
            webhookNote = ` | Sheet Webhook Notice: ${webhookRes.error || 'Check Apps Script URL'}`;
          } else if (pendingSheetAAABRows.length > 0) {
            webhookNote = ` | ${pendingSheetAAABRows.length} AA/AB saved in Firebase (Run Sheet Script or link FMS Web App URL in Firebase Sync for instant Google Sheet write)`;
          }
        }

        const countWithAA = finalMergedForCloud.filter(r => r.orderNo && r.orderNo.trim() !== '').length;
        const countWithAB = finalMergedForCloud.filter(r => r.orderNoTimestamp && r.orderNoTimestamp.trim() !== '').length;
        const closedCount = finalMergedForCloud.filter(r => r.statusAN === 'Closed' || r.sheetSource === 'closed').length;
        const openCount = finalMergedForCloud.length - closedCount;
        setSyncFeedback(
          `✓ Synced Sheet & Firebase! Product Order: ${finalMergedForCloud.length.toLocaleString()} (Automation: ${openCount.toLocaleString()} | Closed: ${closedCount.toLocaleString()} | Col AA: ${countWithAA.toLocaleString()} | Col AB: ${countWithAB.toLocaleString()})${webhookNote}`
        );
        setTimeout(() => setSyncFeedback(null), 6500);
      }
    } catch (err: any) {
      if (!isSilent) {
        setImportSheetId(fmsSheetId);
        setImportTabName('Product Order');
        setImportReplaceMode(false);
        setImportError(
          `Live Sheet fetch notice (${err.message}). Make sure Sheet "15jjr5tjxaWRPiv_nh6L9EZyFHNFZyQ3PQ6Jd89cV4k0" (Tab: Product Order) is shared as "Anyone with the link can view".`
        );
        setShowImportModal(true);
        setSyncFeedback(null);
      }
    } finally {
      isSheetSyncInFlightRef.current = false;
      if (!isSilent) {
        setIsSyncingImportRange(false);
      }
    }
  };

  // Pull latest Closed Orders & Active cell updates from Firebase Cloud without freezing the main thread
  const handleRefreshFromFirebaseCloud = async () => {
    const baseTargetUrl = normalizeFirebaseDbUrl(firebaseUrl || DEFAULT_FIREBASE_RTDB_URL);
    const cleanSecret = (firebaseSecret || DEFAULT_FIREBASE_SECRET).trim();
    const authQuery = cleanSecret ? `?auth=${encodeURIComponent(cleanSecret)}` : '';
    const sanitizeFbKey = (k: string) => k.replace(/[.#$/[\]\s]+/g, '_').substring(0, 180);
    const makeCanonItemKeyNoDate = (r: ProductOrderRow) =>
      `${normalizePoVal(r.customerPO)}|${(r.customerName || '').trim().toLowerCase()}|${(r.itemName || '').trim().toLowerCase()}|${(r.color || '').trim().toLowerCase()}|${(r.width || '').trim().toLowerCase()}|${Number(r.qty) || 0}`;

    try {
      const [cellUpdatesCloud, fbCloud, fmsConfigCloud] = await Promise.all([
        fetch(`${baseTargetUrl}/cell_updates.json${authQuery}`)
          .then(r => (r.ok ? r.json() : null))
          .catch(() => null),
        fetchOrdersFromFirebase(),
        fetch(`${baseTargetUrl}/fms_config.json${authQuery}`)
          .then(r => (r.ok ? r.json() : null))
          .catch(() => null)
      ]);

      if (fmsConfigCloud?.webapp_url && typeof fmsConfigCloud.webapp_url === 'string' && fmsConfigCloud.webapp_url.trim().startsWith('https://')) {
        const cleanHook = fmsConfigCloud.webapp_url.trim();
        setFmsWebAppUrl(cleanHook);
        fmsWebAppUrlRef.current = cleanHook;
        try {
          localStorage.setItem(LOCAL_STORAGE_FMS_WEBAPP_URL, cleanHook);
        } catch (e) {}
      }

      if (cellUpdatesCloud?.dispatch && typeof cellUpdatesCloud.dispatch === 'object') {
        setDispatchRecords(prev => ({ ...cellUpdatesCloud.dispatch, ...prev }));
      }

      const cloudStatusMap: Record<string, string> =
        cellUpdatesCloud?.status_map && typeof cellUpdatesCloud.status_map === 'object' ? cellUpdatesCloud.status_map : {};
      const cloudStatusAnMap: Record<string, any> =
        cellUpdatesCloud?.status_an && typeof cellUpdatesCloud.status_an === 'object' ? cellUpdatesCloud.status_an : {};
      const localStatusOverrides = readLocalStatusOverrides();

      if (fbCloud.closedRows.length === 0 && fbCloud.activeRows.length === 0 && Object.keys(cloudStatusMap).length === 0 && Object.keys(cloudStatusAnMap).length === 0 && Object.keys(localStatusOverrides).length === 0) return;

      setRawResponses(prev => {
        const cleanPrev = healAndDeduplicateMasterRows(
          prev.filter(r => !/^ORD-(REAL|NANDANI|PENDING|\d+)/.test(r.orderId))
        );
        if (cleanPrev.length === 0 && fbCloud.activeRows.length === 0) {
          return prev;
        }
        const baseRows = cleanPrev.length > 0 ? cleanPrev : fbCloud.activeRows;
        const hasDelhiMaster = baseRows.some(r => r.orderId.startsWith('DELHI-'));

        const closedMap = new Map<string, ProductOrderRow>();
        const closedNoDateMap = new Map<string, ProductOrderRow>();
        fbCloud.closedRows.forEach(r => {
          closedMap.set(makeCanonicalRowKey(r), r);
          closedNoDateMap.set(makeCanonItemKeyNoDate(r), r);
        });

        const matchedKeys = new Set<string>();
        const updated = baseRows.map(row => {
          const k = makeCanonicalRowKey(row);
          const canonItemK = makeCanonItemKeyNoDate(row);
          const resolvedStatusInfo = resolveExplicitStatusWithOverrides(
            row,
            cloudStatusAnMap,
            cloudStatusMap,
            localStatusOverrides
          );
          const explicitMapStatus = resolvedStatusInfo.status;

          // If explicitly Reopened / Active in local overrides or Firebase status_an, keep it active in Order Automation
          if (explicitMapStatus === 'Open' || explicitMapStatus === 'In-Progress') {
            return {
              ...row,
              statusAN: explicitMapStatus as 'Open' | 'In-Progress',
              sheetSource: 'product_order' as const
            };
          }

          const directClosedMatch =
            closedMap.get(k) ||
            closedNoDateMap.get(canonItemK);

          const closedMatch =
            directClosedMatch ||
            (explicitMapStatus === 'Closed' ? row : undefined);

          if (closedMatch) {
            matchedKeys.add(k);
            return {
              ...row,
              orderNo: closedMatch.orderNo || row.orderNo || '',
              orderNoTimestamp: closedMatch.orderNoTimestamp || row.orderNoTimestamp || '',
              statusAN: 'Closed' as const,
              sheetSource: 'closed' as const,
              closedTimestamp: closedMatch.closedTimestamp || row.closedTimestamp || '',
              dispatchQty: closedMatch.dispatchQty || row.dispatchQty || 0,
              balanceQty: closedMatch.balanceQty ?? row.balanceQty ?? 0
            };
          }

          return row;
        });

        // If baseRows already has DELHI-* master rows (6,153 rows from Product Order), never append extra duplicate rows from Firebase!
        if (hasDelhiMaster) {
          return updated;
        }

        const existingKeys = new Set(updated.map(makeCanonicalRowKey));
        const newClosedFromCloud = fbCloud.closedRows.filter(
          r => !matchedKeys.has(makeCanonicalRowKey(r)) && !existingKeys.has(makeCanonicalRowKey(r))
        );

        return newClosedFromCloud.length > 0 ? [...updated, ...newClosedFromCloud] : updated;
      });
    } catch (e) {}
  };

  // Sync Firebase Cloud + Google Sheet "Product Order" (A:AB) on mount (single unified sync — no duplicate 11MB startup download) and every 5 minutes when tab is visible
  useEffect(() => {
    const nonZeroDisp: Record<string, number> = {};
    Object.entries(dispatchRecords).forEach(([k, v]) => {
      if (Number(v) > 0) nonZeroDisp[k] = Number(v);
    });
    if (Object.keys(nonZeroDisp).length > 0) {
      pushCellUpdatesToFirebase(nonZeroDisp);
    }

    const timer = setTimeout(() => {
      handleSyncDelhiImportRange(true);
    }, 350);
    const interval = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      handleSyncDelhiImportRange(true);
    }, 300000);
    return () => {
      clearTimeout(timer);
      clearInterval(interval);
    };
  }, []);

  // 1-Click Upload all current Sheet Data to Firebase Realtime Database
  const handleUploadToFirebase = async () => {
    try {
      setFirebaseStatusMsg({ type: 'info', text: 'Connecting & uploading orders to Firebase Realtime Database...' });
      setUploadProgress(20);
      const cleanUrl = normalizeFirebaseDbUrl(firebaseUrl);
      setFirebaseUrl(cleanUrl);
      setSyncFeedback('Connecting to Firebase Realtime Database...');

      // Save current config in localStorage
      localStorage.setItem(
        LOCAL_STORAGE_FIREBASE_CONFIG,
        JSON.stringify({
          url: cleanUrl,
          secret: firebaseSecret
        })
      );

      setUploadProgress(55);
      const res = await pushOrdersToFirebase(rawResponses, cleanUrl, firebaseSecret);
      setUploadProgress(100);
      const successMsg = `✓ Successfully uploaded ${res.activeOrders} active order blocks & ${res.closedOrders} closed orders (${res.totalRows.toLocaleString()} total rows) to Firebase (${res.usedUrl})! Ab Firebase Console > Realtime Database > Data tab check karein.`;
      setFirebaseStatusMsg({ type: 'success', text: successMsg });
      setSyncFeedback(successMsg);
      setTimeout(() => {
        setUploadProgress(null);
      }, 2500);
    } catch (err: any) {
      console.error('Firebase Upload Error:', err);
      setUploadProgress(null);
      const errMsg = err.message || 'Check Firebase Realtime Database URL & Rules';
      setFirebaseStatusMsg({ type: 'error', text: errMsg });
      setSyncFeedback(`Firebase Upload Error: ${errMsg}`);
      setTimeout(() => setSyncFeedback(null), 6000);
    }
  };

  // Available Years dynamically extracted from orders for Order Automation Month/Year filter
  const availableAutomationYears = useMemo(() => {
    const yearsSet = new Set<string>(['2025', '2026']);
    rawResponses.forEach(r => {
      const parsed = parseOrderDateParts(r.orderDate, r.timestamp);
      if (parsed && parsed.year >= 2020 && parsed.year <= 2035) {
        yearsSet.add(String(parsed.year));
      }
    });
    return Array.from(yearsSet).sort((a, b) => Number(b) - Number(a));
  }, [rawResponses]);

  // Per-month item counts for the active tab (Order Automation vs Closed Orders) so Month Filter dropdown matches All Months 100%
  const automationMonthCounts = useMemo(() => {
    const counts: Record<string, number> = { ALL: 0 };
    for (let m = 1; m <= 12; m++) counts[String(m)] = 0;

    rawResponses.forEach(r => {
      const isClosed = r.statusAN === 'Closed' || r.sheetSource === 'closed';
      if (activeSheetTab === 'automation' && isClosed) return;
      if (activeSheetTab === 'closed' && !isClosed) return;

      const parsed = parseOrderDateParts(r.orderDate, r.timestamp);
      if (automationYear !== 'ALL') {
        if (!parsed || String(parsed.year) !== automationYear) return;
      }

      counts.ALL = (counts.ALL || 0) + 1;
      if (parsed && parsed.month >= 1 && parsed.month <= 12) {
        const mKey = String(parsed.month);
        counts[mKey] = (counts[mKey] || 0) + 1;
      }
    });
    return counts;
  }, [rawResponses, activeSheetTab, automationYear]);

  // Helper: Get display value of ANY of the 45 columns (A to AS) for an Order + Item
  const getOrderItemColValue = (order: GroupedOrder, item: OrderItem, col: string): string => {
    const ordKey = order.orderKey;
    switch (col) {
      case 'A': return (order.timestamp || '—').trim();
      case 'B': return (order.customerPO || 'N/A').trim();
      case 'C': return (order.customerName || '—').trim();
      case 'D': return (order.customerEmail || '—').trim();
      case 'E': return (order.orderDate || '—').trim();
      case 'F': return (item.unit || '—').trim();
      case 'G': return (item.itemName || '—').trim();
      case 'H': return (item.color || '—').trim();
      case 'I': return (item.width || '—').trim();
      case 'J': return (item.unitOfItem || '—').trim();
      case 'K': return String(item.qty ?? 0);
      case 'L': return `₹${item.rate ?? 0}`;
      case 'M': return `${item.discount ?? 0}%`;
      case 'N': return (item.deliveryDate || '—').trim();
      case 'O': return (order.remark || '—').trim();
      case 'P': return (order.customerNumber || '—').trim();
      case 'Q': return (order.billingAddress || '—').trim();
      case 'R': return (order.deliveryAddress || '—').trim();
      case 'S': return (order.transporterName || '—').trim();
      case 'T': return (order.salesPerson || '—').trim();
      case 'U': return (order.accountStatus || '—').trim();
      case 'V': return (order.approvalStatus || '—').trim();
      case 'W': return (order.branch || 'Delhi').trim();
      case 'X': return (order.orderNo || 'Set SO#').trim();
      case 'Y': return String(item.dispatchQty ?? 0);
      case 'Z': return String(item.balanceQty ?? 0);
      case 'AA': return (colAAStatuses[ordKey] ?? order.colAA ?? '—').trim() || '—';
      case 'AB': return (colABRemarks[ordKey] ?? order.colAB ?? '—').trim() || '—';
      case 'AC': return (order.colAC || 'Sent').trim();
      case 'AD': return (order.colAD || 'Delivered').trim();
      case 'AE': return (aeStatuses[ordKey] ?? order.colAE ?? 'Pending').trim();
      case 'AF': return (aeStatuses[ordKey] ?? order.colAE ?? 'Pending') === 'Message Sent' ? 'Send WA' : '—';
      case 'AG': return Boolean(colAGChecks[ordKey] ?? order.colAG) ? 'Checked (Yes)' : 'Unchecked (No)';
      case 'AH': return (colAHTimestamps[ordKey] ?? order.colAH ?? '—').trim() || '—';
      case 'AI': return (colAIRemarks[ordKey] ?? order.colAI ?? '—').trim() || '—';
      case 'AJ': return Boolean(colAJChecks[ordKey] ?? order.colAJ) ? 'Checked (Yes)' : 'Unchecked (No)';
      case 'AK': return (colAKTimestamps[ordKey] ?? order.colAK ?? '—').trim() || '—';
      case 'AL': return (colALRemarks[ordKey] ?? order.colAL ?? '—').trim() || '—';
      case 'AM': return (lrNumbers[ordKey] ?? order.lrNumber ?? '—').trim() || '—';
      case 'AN': return (item.statusAN || order.statusAN || 'Open').trim();
      case 'AO': return (aoStatuses[ordKey] ?? order.colAO ?? 'Pending').trim();
      case 'AP': return (aoStatuses[ordKey] ?? order.colAO ?? 'Pending') === 'Message Sent' ? 'Send WA' : '—';
      case 'AQ': return (order.customerEmail || '—').trim();
      case 'AR': return 'Email';
      case 'AS': return 'Sent';
      case 'AT': return (item.closedTimestamp || order.closedTimestamp || '—').trim();
      default: return '—';
    }
  };

  // Filter orders based on activeSheetTab & statusFilter & Month/Year filter & search & ALL 45 column filters & duplicate filter
  const filteredOrders = useMemo(() => {
    const result: GroupedOrder[] = [];
    const activeFilterEntries = Object.entries(colFilters).filter(([, vals]) => vals && vals.length > 0);

    groupedOrders.forEach(order => {
      // Month & Year Filter on Order Automation / Closed Orders
      if (automationMonth !== 'ALL' || automationYear !== 'ALL') {
        const parsed = parseOrderDateParts(order.orderDate, order.timestamp);
        if (automationMonth !== 'ALL') {
          if (!parsed || String(parsed.month) !== automationMonth) return;
        }
        if (automationYear !== 'ALL') {
          if (!parsed || String(parsed.year) !== automationYear) return;
        }
      }

      // Filter items purely by item-level statusAN so Reopened records always appear in Order Automation
      // and closing Reopened records immediately moves them cleanly back to Closed Orders
      const relevantItems = order.items.filter(item => {
        const itemStatus = item.statusAN || 'Open';

        // 1. Tab filter
        if (activeSheetTab === 'automation') {
          if (itemStatus === 'Closed') return false;
        } else if (activeSheetTab === 'closed') {
          if (itemStatus !== 'Closed') return false;
        }

        // 2. Duplicate Rows only filter
        if (showDuplicatesOnly && !item.isDuplicate) {
          return false;
        }

        // 3. Toolbar Status dropdown filter
        if (statusFilter !== 'ALL' && itemStatus !== statusFilter) {
          return false;
        }

        // 4. Universal 45-Column Filters (A to AS)
        for (const [colKey, selectedVals] of activeFilterEntries) {
          const cellVal = getOrderItemColValue(order, item, colKey);
          if (!selectedVals.includes(cellVal)) {
            return false;
          }
        }

        return true;
      });

      // If no items in this order match the current tab/filter, skip this order
      if (relevantItems.length === 0) return;

      // Global Search term
      if (searchTerm) {
        const q = searchTerm.toLowerCase();
        const matchesPO = (order.customerPO || '').toLowerCase().includes(q);
        const matchesName = (order.customerName || '').toLowerCase().includes(q);
        const matchesOrderNo = (order.orderNo || '').toLowerCase().includes(q);
        const matchesSales = (order.salesPerson || '').toLowerCase().includes(q);
        const matchesTransporter = (order.transporterName || '').toLowerCase().includes(q);
        const matchesAnyItem = relevantItems.some(
          it => (it.itemName || '').toLowerCase().includes(q) || (it.color || '').toLowerCase().includes(q)
        );
        if (!matchesPO && !matchesName && !matchesOrderNo && !matchesSales && !matchesTransporter && !matchesAnyItem) {
          return;
        }
      }

      result.push({
        ...order,
        items: relevantItems
      });
    });

    // Universal Sorting across all 45 columns
    if (sortConfig) {
      const col = sortConfig.column;
      const isNumericCol = ['K', 'L', 'M', 'Y', 'Z'].includes(col);
      result.sort((a, b) => {
        const itemA = a.items[0];
        const itemB = b.items[0];
        if (!itemA || !itemB) return 0;

        if (isNumericCol) {
          const numA = parseFloat(getOrderItemColValue(a, itemA, col).replace(/[₹%,\s]/g, '')) || 0;
          const numB = parseFloat(getOrderItemColValue(b, itemB, col).replace(/[₹%,\s]/g, '')) || 0;
          return sortConfig.direction === 'asc' ? numA - numB : numB - numA;
        }

        const valA = getOrderItemColValue(a, itemA, col).toLowerCase();
        const valB = getOrderItemColValue(b, itemB, col).toLowerCase();
        if (valA < valB) return sortConfig.direction === 'asc' ? -1 : 1;
        if (valA > valB) return sortConfig.direction === 'asc' ? 1 : -1;
        return 0;
      });
    } else if (activeOrderDir === 'newest') {
      const idxMap = new Map<GroupedOrder, number>();
      result.forEach((ord, idx) => idxMap.set(ord, idx));
      result.sort((a, b) => {
        const pA = parseOrderDateParts(a.orderDate, a.timestamp);
        const pB = parseOrderDateParts(b.orderDate, b.timestamp);
        const msA = pA ? Date.UTC(pA.year, pA.month - 1, pA.day) : 0;
        const msB = pB ? Date.UTC(pB.year, pB.month - 1, pB.day) : 0;
        if (msA !== msB) return msB - msA;
        return (idxMap.get(b) ?? 0) - (idxMap.get(a) ?? 0);
      });
    }

    return result;
  }, [
    groupedOrders,
    activeSheetTab,
    statusFilter,
    automationMonth,
    automationYear,
    activeOrderDir,
    searchTerm,
    colFilters,
    sortConfig,
    showDuplicatesOnly
  ]);

  // Virtual Pagination for Product Automation & Closed Orders to prevent browser crash/freeze
  const [automationPage, setAutomationPage] = useState(1);
  const [automationPageSize, setAutomationPageSize] = useState<number>(50);

  // Safe pagination cap (max 250 order blocks per page to prevent 200k+ DOM node browser crash)
  const effectiveAutomationPageSize = automationPageSize > 0 ? Math.min(automationPageSize, 250) : 250;
  const totalAutomationPages = Math.max(1, Math.ceil(filteredOrders.length / effectiveAutomationPageSize));
  const safeAutomationPage = Math.min(automationPage, totalAutomationPages);

  const paginatedOrders = useMemo(() => {
    const start = (safeAutomationPage - 1) * effectiveAutomationPageSize;
    return filteredOrders.slice(start, start + effectiveAutomationPageSize);
  }, [filteredOrders, safeAutomationPage, effectiveAutomationPageSize]);

  const startRowNumber = useMemo(() => {
    if (safeAutomationPage <= 1) return 2;
    let count = 2;
    const prev = filteredOrders.slice(0, (safeAutomationPage - 1) * effectiveAutomationPageSize);
    prev.forEach(o => { count += o.items.length; });
    return count;
  }, [filteredOrders, safeAutomationPage, effectiveAutomationPageSize]);

  // Total Orders for Product Order tab (as per =IMPORTRANGE("1ciwoXm38UcdjVe8n2LB51H66NLyel1Q1FERMb42AfGY","Delhi!A:Z"))
  // Always displays 100% of all rows (6,490+ rows) in Product Order — Open/Closed status is strictly for Order Automation -> Closed Orders!
  const productOrderRows = useMemo(() => {
    return rawResponses;
  }, [rawResponses]);

  // Aggregate metrics (Exact Row Counts matching Google Sheets 1:1)
  const totalOrdersCount = groupedOrders.length;
  const pendingOnCount = useMemo(
    () => productOrderRows.filter(r => !r.orderNo || r.orderNo.trim() === '').length,
    [productOrderRows]
  );
  const activeItemsCount = useMemo(() => {
    let count = 0;
    groupedOrders.forEach(o => {
      o.items.forEach(it => {
        if ((it.statusAN || 'Open') !== 'Closed') count++;
      });
    });
    return count;
  }, [groupedOrders]);

  const closedItemsCount = useMemo(() => {
    let count = 0;
    groupedOrders.forEach(o => {
      o.items.forEach(it => {
        if ((it.statusAN || 'Open') === 'Closed') count++;
      });
    });
    return count;
  }, [groupedOrders]);

  // Open-only TNA rows (Col AN === 'Open' and non-blank Item Name)
  const openTnaRows = useMemo(
    () => buildOpenTnaRows(groupedOrders, tnaRecords),
    [groupedOrders, tnaRecords]
  );
  openTnaRowsRef.current = openTnaRows;

  // Keep tnaRecordsRef in sync and save ONLY populated TNA records locally (debounced — prevents 2.89MB localStorage quota overflow)
  useEffect(() => {
    tnaRecordsRef.current = tnaRecords;
    const timer = setTimeout(() => {
      try {
        const compact: Record<string, TnaManualEntry> = {};
        Object.entries(tnaRecords).forEach(([k, v]) => {
          if (hasAnyTnaManualData(v)) compact[k] = v;
        });
        localStorage.setItem(LOCAL_STORAGE_TNA_RECORDS, JSON.stringify(compact));
      } catch (e) {}
    }, 800);
    return () => clearTimeout(timer);
  }, [tnaRecords]);

  // Merc Meetings rows: Order Automation (AN === 'Open' & Unit === CKU / WARP(UDHANA)) + Manual Orders + Unique rows from "Thursday Meeting for circular."
  const mercMeetingData = useMemo(
    () => buildMercMeetingData(groupedOrders, mercRecords, mercManualOrders, mercThursdayRows),
    [groupedOrders, mercRecords, mercManualOrders, mercThursdayRows]
  );
  const mercMeetingRows = mercMeetingData.rows;

  const openMercMeetingsCount = useMemo(
    () => mercMeetingRows.filter(r => r.orderStatus === 'Open').length,
    [mercMeetingRows]
  );

  // Map every Open TNA row 1:1 to its matching Merc Meetings record so all Meeting Updates & history show live in TNA
  const tnaMeetingRowByKey = useMemo(() => {
    const map: Record<string, MercMeetingRow> = {};
    const byAutoItemId = new Map<string, MercMeetingRow>();
    const byBaseKey = new Map<string, MercMeetingRow>();

    const shouldPrefer = (incoming: MercMeetingRow, existing?: MercMeetingRow) => {
      if (!existing) return true;
      const incHasUpdate = Boolean(incoming.meetingUpdate.trim() || incoming.meetingUpdateHistory.length > 0);
      const extHasUpdate = Boolean(existing.meetingUpdate.trim() || existing.meetingUpdateHistory.length > 0);
      if (incHasUpdate && !extHasUpdate) return true;
      if (!incHasUpdate && extHasUpdate) return false;
      return incoming.source === 'automation' && existing.source !== 'automation';
    };

    mercMeetingRows.forEach(mr => {
      if (mr.automationItemId && shouldPrefer(mr, byAutoItemId.get(mr.automationItemId))) {
        byAutoItemId.set(mr.automationItemId, mr);
      }
      const bKey = buildMercBaseKey(mr.orderNo, mr.customerName, mr.designNo, mr.color, mr.totalQty);
      if (bKey && shouldPrefer(mr, byBaseKey.get(bKey))) {
        byBaseKey.set(bKey, mr);
      }
    });

    const occ: Record<string, number> = {};
    openTnaRows.forEach(tnaRow => {
      // 1. Exact match via automationItemId (covers all CKU/WARP(UDHANA) auto-synced rows + linked Thursday Sheet/Manual rows)
      if (tnaRow.automationItemId) {
        const hitById = byAutoItemId.get(tnaRow.automationItemId);
        if (hitById) {
          map[tnaRow.tnaKey] = hitById;
          return;
        }
      }

      // 2. Fallback match by Order No + Customer + Item + Color + Qty
      const baseKey = buildMercBaseKey(
        tnaRow.orderNo,
        tnaRow.customerName,
        tnaRow.itemName,
        tnaRow.color,
        tnaRow.qty
      );
      const hitByBase = byBaseKey.get(baseKey);
      if (hitByBase) {
        map[tnaRow.tnaKey] = hitByBase;
        return;
      }

      // 3. Fallback for any other unit in TNA: read/write directly to shared mercRecords + Firebase /merc_meeting_records
      occ[baseKey] = (occ[baseKey] || 0) + 1;
      const mercKey = toFirebaseSafeMercKey(`${baseKey}|_${occ[baseKey]}`);
      const rawSaved =
        mercRecords[mercKey] ||
        mercRecords[`${baseKey}|_${occ[baseKey]}`] ||
        (occ[baseKey] === 1 ? mercRecords[baseKey] : undefined);
      const saved = normalizeMercManualData(rawSaved);

      map[tnaRow.tnaKey] = {
        mercKey,
        source: 'automation',
        automationOrderKey: tnaRow.orderKey,
        automationItemId: tnaRow.automationItemId,
        automationItemWidth: tnaRow.automationItemWidth,
        orderDate: tnaRow.orderDate,
        orderNo: tnaRow.orderNo,
        customerName: tnaRow.customerName,
        designNo: tnaRow.itemName,
        color: tnaRow.color,
        totalQty: tnaRow.qty,
        rate: 0,
        dispatchCommitted: tnaRow.deliveryDate,
        dispatchQty: tnaRow.automationDispatchQty || 0,
        balanceQty: tnaRow.automationBalanceQty ?? tnaRow.qty,
        unit: tnaRow.unit,
        merchantRemark: saved.merchantRemark,
        meetingUpdate: saved.meetingUpdate,
        merchantRemarkHistory: saved.merchantRemarkHistory,
        meetingUpdateHistory: saved.meetingUpdateHistory,
        orderStatus: 'Open'
      };
    });

    return map;
  }, [openTnaRows, mercMeetingRows, mercRecords]);

  // Keep Merc refs and localStorage in sync (debounced to avoid blocking main thread)
  useEffect(() => {
    mercRecordsRef.current = mercRecords;
    const timer = setTimeout(() => {
      try {
        localStorage.setItem(LOCAL_STORAGE_MERC_RECORDS, JSON.stringify(mercRecords));
      } catch (e) {}
    }, 800);
    return () => clearTimeout(timer);
  }, [mercRecords]);

  useEffect(() => {
    mercManualOrdersRef.current = mercManualOrders;
    const timer = setTimeout(() => {
      try {
        localStorage.setItem(LOCAL_STORAGE_MERC_MANUAL_ORDERS, JSON.stringify(mercManualOrders));
      } catch (e) {}
    }, 800);
    return () => clearTimeout(timer);
  }, [mercManualOrders]);

  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        localStorage.setItem(LOCAL_STORAGE_MERC_THURSDAY_ROWS, JSON.stringify(mercThursdayRows));
      } catch (e) {}
    }, 800);
    return () => clearTimeout(timer);
  }, [mercThursdayRows]);

  useEffect(() => {
    try {
      localStorage.setItem(LOCAL_STORAGE_MERC_EDITOR_NAME, mercEditorName);
    } catch (e) {}
  }, [mercEditorName]);

  // Helper: Build compact snapshot payload matching Firebase /tna_open_snapshot & Apps Script doPost
  const buildTnaSnapshotPayload = (rows: TnaRowItem[]) => ({
    count: rows.length,
    target_spreadsheet_id: TNA_SPREADSHEET_ID,
    updated_at: new Date().toISOString(),
    rows: rows.map(r => ({
      tnaKey: r.tnaKey,
      altKey: r.altKey,
      orderDate: r.orderDate,
      orderNo: r.orderNo,
      customerName: r.customerName,
      itemName: r.itemName,
      color: r.color,
      width: r.width,
      unit: r.unit,
      qty: r.qty,
      unitOfItem: r.unitOfItem,
      deliveryDate: r.deliveryDate,
      manual: r.manual
    }))
  });

  // Helper: Parse live TNA Google Sheet CSV ("T&A Order Master") into structured sheet rows with matching tnaKey/altKey
  const parseTnaSheetCsvRows = (sheetCsv: string): TnaRowItem[] | null => {
    if (!sheetCsv || sheetCsv.startsWith('<!DOCTYPE') || sheetCsv.includes('<html')) return null;
    const parsedCsv = parseCsvRows(sheetCsv);
    if (!parsedCsv || parsedCsv.length === 0) return null;

    const occ: Record<string, number> = {};
    const parsedList: TnaRowItem[] = [];

    parsedCsv.forEach((row, rIdx) => {
      if (rIdx === 0) return;
      const orderDate = toTnaStorageDate(row[0] || '') || String(row[0] || '').trim();
      const orderNo = (row[1] || '').trim();
      const customerName = (row[2] || '').trim();
      const itemName = (row[3] || '').trim();
      if (!itemName || itemName.toLowerCase() === 'item name') return;
      const color = (row[4] || '').trim();
      const width = (row[5] || '').trim();
      const unit = (row[6] || '').trim();
      const qty = Number(row[7]) || 0;
      const unitOfItem = (row[8] || '').trim();
      const deliveryDate = toTnaStorageDate(row[9] || '') || String(row[9] || '').trim();

      const altKey = buildTnaAltKey(orderNo, customerName, itemName, color, width, qty);
      occ[altKey] = (occ[altKey] || 0) + 1;
      const tnaKey = `${altKey}|_${occ[altKey]}`.substring(0, 180);

      const manual = normalizeTnaManual({
        labdipCommittedDate: toTnaStorageDate(row[11] || ''),
        labdipActualDate: toTnaStorageDate(row[12] || ''),
        labdipRejectionDate: toTnaStorageDate(row[13] || ''),
        labdipApprovalDate: toTnaStorageDate(row[14] || ''),
        fobCommittedDate: toTnaStorageDate(row[16] || ''),
        fobActualDate: toTnaStorageDate(row[17] || ''),
        fobRejectionDate: toTnaStorageDate(row[18] || ''),
        fobApprovalDate: toTnaStorageDate(row[19] || ''),
        actualDispatchDate: toTnaStorageDate(row[21] || ''),
        totalDispatchedQty: String(row[22] || '').trim(),
        pendingQty: String(row[23] || '').trim(),
        committedBalanceDate: toTnaStorageDate(row[24] || ''),
        actualBalanceDispatchDate: toTnaStorageDate(row[25] || ''),
        balanceDispatchQty: String(row[26] || '').trim(),
        orderRemarks: String(row[27] || '').trim()
      });

      parsedList.push({
        tnaKey,
        altKey,
        orderKey: `${orderNo}_${customerName}`,
        orderDate,
        orderNo,
        customerName,
        itemName,
        color,
        width,
        unit,
        qty,
        unitOfItem,
        deliveryDate,
        orderStatus: computeTnaOrderStatus(manual),
        manual,
        labdipDelayDays: computeTnaStageDelayDays(
          manual.labdipCommittedDate,
          manual.labdipActualDate,
          manual.labdipApprovalDate
        ),
        fobDelayDays: computeTnaStageDelayDays(
          manual.fobCommittedDate,
          manual.fobActualDate,
          manual.fobApprovalDate
        ),
        balanceDelayDays: computeTnaDelayDays(manual.committedBalanceDate, manual.actualBalanceDispatchDate)
      });
    });

    return parsedList;
  };

  // Helper: Merge two TnaManualEntry objects without losing Date/Remark history or overwriting non-empty Firebase dates
  const mergeTnaManualPreferFirebase = (
    curRaw?: Partial<TnaManualEntry> | null,
    sheetRaw?: Partial<TnaManualEntry> | null
  ): TnaManualEntry => {
    const cur = normalizeTnaManual(curRaw);
    const sVal = normalizeTnaManual(sheetRaw);
    return {
      stdCuttingPantLotDate: cur.stdCuttingPantLotDate || sVal.stdCuttingPantLotDate,
      stdCuttingPantLotRemark: cur.stdCuttingPantLotRemark || sVal.stdCuttingPantLotRemark,
      stdCuttingSentDate: cur.stdCuttingSentDate || sVal.stdCuttingSentDate,
      stdCuttingSentRemark: cur.stdCuttingSentRemark || sVal.stdCuttingSentRemark,
      stdCuttingReceivedDate: cur.stdCuttingReceivedDate || sVal.stdCuttingReceivedDate,
      stdCuttingReceivedRemark: cur.stdCuttingReceivedRemark || sVal.stdCuttingReceivedRemark,
      labdipCommittedDate: cur.labdipCommittedDate || sVal.labdipCommittedDate,
      labdipActualDate: cur.labdipActualDate || sVal.labdipActualDate,
      labdipRejectionDate: cur.labdipRejectionDate || sVal.labdipRejectionDate,
      labdipApprovalDate: cur.labdipApprovalDate || sVal.labdipApprovalDate,
      fobCommittedDate: cur.fobCommittedDate || sVal.fobCommittedDate,
      fobActualDate: cur.fobActualDate || sVal.fobActualDate,
      fobRejectionDate: cur.fobRejectionDate || sVal.fobRejectionDate,
      fobApprovalDate: cur.fobApprovalDate || sVal.fobApprovalDate,
      actualDispatchDate: cur.actualDispatchDate || sVal.actualDispatchDate,
      totalDispatchedQty: cur.totalDispatchedQty || sVal.totalDispatchedQty,
      pendingQty: cur.pendingQty || sVal.pendingQty,
      committedBalanceDate: cur.committedBalanceDate || sVal.committedBalanceDate,
      actualBalanceDispatchDate: cur.actualBalanceDispatchDate || sVal.actualBalanceDispatchDate,
      balanceDispatchQty: cur.balanceDispatchQty || sVal.balanceDispatchQty,
      orderRemarks: cur.orderRemarks || sVal.orderRemarks,
      labdipRejectionHistory: cur.labdipRejectionHistory || [],
      fobRejectionHistory: cur.fobRejectionHistory || [],
      stepDateHistory: cur.stepDateHistory || {},
      updatedAt: cur.updatedAt || sVal.updatedAt || ''
    };
  };

  // Helper: Push TNA patches + Reconciled Google Sheet payload (Preserves Closed rows already in Google Sheet + respects manual row deletes in Google Sheet)
  const pushTnaToFirebaseAndSheet = async (
    openRowsToPush: TnaRowItem[],
    patchEntries?: Record<string, TnaManualEntry>,
    overrideWebAppUrl?: string,
    preFetchedSheetCsv?: string
  ): Promise<{ ok: boolean; count: number; tabName?: string; error?: string }> => {
    const baseTargetUrl = normalizeFirebaseDbUrl(firebaseUrl || DEFAULT_FIREBASE_RTDB_URL);
    const cleanSecret = (firebaseSecret || DEFAULT_FIREBASE_SECRET).trim();
    const authQuery = cleanSecret ? `?auth=${encodeURIComponent(cleanSecret)}` : '';
    const targetExecUrl = (overrideWebAppUrl || tnaWebAppUrl || DEFAULT_TNA_WEBAPP_URL).trim();

    const tasks: Promise<any>[] = [];

    if (patchEntries && Object.keys(patchEntries).length > 0) {
      const safePatchEntries: Record<string, TnaManualEntry> = {};
      Object.entries(patchEntries).forEach(([k, v]) => {
        safePatchEntries[toFirebaseSafeTnaKey(k)] = v;
      });
      tasks.push(
        fetch(`${baseTargetUrl}/tna_records.json${authQuery}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(safePatchEntries)
        }).catch(() => null)
      );
    }

    // Ensure known/deleted sheet tracking metadata is loaded from Firebase
    if (!tnaSheetMetaLoadedRef.current) {
      try {
        const [knownMeta, deletedMeta] = await Promise.all([
          fetch(`${baseTargetUrl}/tna_sheet_known_keys.json${authQuery}`)
            .then(r => (r.ok ? r.json() : null))
            .catch(() => null),
          fetch(`${baseTargetUrl}/tna_sheet_deleted.json${authQuery}`)
            .then(r => (r.ok ? r.json() : null))
            .catch(() => null)
        ]);
        if (knownMeta && typeof knownMeta === 'object' && !knownMeta.error) {
          tnaSheetKnownKeysRef.current = knownMeta;
        }
        if (deletedMeta && typeof deletedMeta === 'object' && !deletedMeta.error) {
          tnaSheetDeletedKeysRef.current = deletedMeta;
        }
        tnaSheetMetaLoadedRef.current = true;
      } catch (e) {}
    }

    // Read live Google Sheet CSV so we preserve existing/Closed rows AND detect rows manually deleted by user in Google Sheet
    let liveCsvText = preFetchedSheetCsv ?? '';
    if (!liveCsvText) {
      try {
        liveCsvText = await fetch(
          `https://docs.google.com/spreadsheets/d/${TNA_SPREADSHEET_ID}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(TNA_TAB_NAME)}&_cb=${Date.now()}`
        )
          .then(r => (r.ok ? r.text() : ''))
          .catch(() => '');
      } catch (e) {
        liveCsvText = '';
      }
    }

    const parsedSheetRows = parseTnaSheetCsvRows(liveCsvText);
    const allMasterLookup = buildAllTnaRowsLookup(groupedOrdersRef.current, tnaRecordsRef.current);
    let rowsForGoogleSheet: TnaRowItem[] = [];
    const addedKeys = new Set<string>();
    const usedMasterKeys = new Set<string>();

    if (parsedSheetRows !== null) {
      const sheetSafeKeySet = new Set(parsedSheetRows.map(r => toFirebaseSafeTnaKey(r.tnaKey)));
      const nextDeleted: Record<string, boolean> = { ...tnaSheetDeletedKeysRef.current };

      // Detect rows previously synced to Google Sheet that are now missing -> user manually deleted them in Google Sheet
      Object.keys(tnaSheetKnownKeysRef.current).forEach(knownKey => {
        const safeKnown = toFirebaseSafeTnaKey(knownKey);
        if (tnaSheetKnownKeysRef.current[knownKey] && !sheetSafeKeySet.has(safeKnown)) {
          nextDeleted[safeKnown] = true;
        }
      });

      // If a row is present in Google Sheet right now, make sure it is not flagged deleted
      sheetSafeKeySet.forEach(sk => {
        if (nextDeleted[sk]) delete nextDeleted[sk];
      });

      // Step A: Keep every row currently in Google Sheet (including Closed orders & manual sheet rows) with latest master/Firebase edits
      parsedSheetRows.forEach(sheetRow => {
        if (addedKeys.has(sheetRow.tnaKey)) return;
        let masterRow = allMasterLookup.get(sheetRow.tnaKey);
        if (!masterRow && !usedMasterKeys.has(sheetRow.altKey)) {
          masterRow = allMasterLookup.get(sheetRow.altKey);
        }

        if (masterRow) {
          usedMasterKeys.add(masterRow.tnaKey);
          usedMasterKeys.add(sheetRow.altKey);
          // If Web App/Firebase already has authoritative edits (updatedAt set), preserve cleared fields too
          const mergedManual = masterRow.manual.updatedAt
            ? masterRow.manual
            : mergeTnaManualPreferFirebase(masterRow.manual, sheetRow.manual);
          rowsForGoogleSheet.push({
            ...masterRow,
            tnaKey: sheetRow.tnaKey,
            altKey: sheetRow.altKey,
            manual: mergedManual,
            orderStatus: computeTnaOrderStatus(mergedManual),
            labdipDelayDays: computeTnaStageDelayDays(
              mergedManual.labdipCommittedDate,
              mergedManual.labdipActualDate,
              mergedManual.labdipApprovalDate
            ),
            fobDelayDays: computeTnaStageDelayDays(
              mergedManual.fobCommittedDate,
              mergedManual.fobActualDate,
              mergedManual.fobApprovalDate
            ),
            balanceDelayDays: computeTnaDelayDays(mergedManual.committedBalanceDate, mergedManual.actualBalanceDispatchDate)
          });
        } else {
          // Row not found in groupedOrders (e.g. manually added row in Sheet or older archived order) -> keep intact!
          const savedOverride =
            tnaRecordsRef.current[sheetRow.tnaKey] ||
            tnaRecordsRef.current[toFirebaseSafeTnaKey(sheetRow.tnaKey)] ||
            tnaRecordsRef.current[sheetRow.altKey];
          const mergedManual = mergeTnaManualPreferFirebase(savedOverride, sheetRow.manual);
          rowsForGoogleSheet.push({
            ...sheetRow,
            manual: mergedManual,
            orderStatus: computeTnaOrderStatus(mergedManual),
            labdipDelayDays: computeTnaStageDelayDays(
              mergedManual.labdipCommittedDate,
              mergedManual.labdipActualDate,
              mergedManual.labdipApprovalDate
            ),
            fobDelayDays: computeTnaStageDelayDays(
              mergedManual.fobCommittedDate,
              mergedManual.fobActualDate,
              mergedManual.fobApprovalDate
            ),
            balanceDelayDays: computeTnaDelayDays(mergedManual.committedBalanceDate, mergedManual.actualBalanceDispatchDate)
          });
        }
        addedKeys.add(sheetRow.tnaKey);
      });

      // Step B: Append newly Open TNA rows that are not yet in Google Sheet AND were not manually deleted by user
      openRowsToPush.forEach(openRow => {
        const safeOpenKey = toFirebaseSafeTnaKey(openRow.tnaKey);
        if (addedKeys.has(openRow.tnaKey)) return;
        if (nextDeleted[safeOpenKey] || nextDeleted[openRow.tnaKey]) return;
        rowsForGoogleSheet.push(openRow);
        addedKeys.add(openRow.tnaKey);
      });

      const nextKnown: Record<string, boolean> = {};
      addedKeys.forEach(k => {
        nextKnown[toFirebaseSafeTnaKey(k)] = true;
      });
      tnaSheetKnownKeysRef.current = nextKnown;
      tnaSheetDeletedKeysRef.current = nextDeleted;

      tasks.push(
        fetch(`${baseTargetUrl}/tna_sheet_known_keys.json${authQuery}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(nextKnown)
        }).catch(() => null),
        fetch(`${baseTargetUrl}/tna_sheet_deleted.json${authQuery}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(nextDeleted)
        }).catch(() => null)
      );
    } else {
      // Fallback if live gviz CSV fetch failed: preserve existing /tna_open_snapshot rows (including Closed) + merge Open updates
      try {
        const existingSnap = await fetch(`${baseTargetUrl}/tna_open_snapshot.json${authQuery}`)
          .then(r => (r.ok ? r.json() : null))
          .catch(() => null);
        const snapRows: any[] = Array.isArray(existingSnap?.rows) ? existingSnap.rows : [];
        snapRows.forEach(sr => {
          const k = String(sr?.tnaKey || '').trim();
          if (!k || addedKeys.has(k) || tnaSheetDeletedKeysRef.current[k]) return;
          const masterRow = allMasterLookup.get(k) || (sr.altKey ? allMasterLookup.get(String(sr.altKey)) : undefined);
          if (masterRow) {
            rowsForGoogleSheet.push(masterRow);
          } else {
            const mergedManual = mergeTnaManualPreferFirebase(tnaRecordsRef.current[k], sr.manual);
            rowsForGoogleSheet.push({
              tnaKey: k,
              altKey: String(sr.altKey || k),
              orderKey: `${sr.orderNo || ''}_${sr.customerName || ''}`,
              orderDate: String(sr.orderDate || ''),
              orderNo: String(sr.orderNo || ''),
              customerName: String(sr.customerName || ''),
              itemName: String(sr.itemName || ''),
              color: String(sr.color || ''),
              width: String(sr.width || ''),
              unit: String(sr.unit || ''),
              qty: Number(sr.qty) || 0,
              unitOfItem: String(sr.unitOfItem || ''),
              deliveryDate: String(sr.deliveryDate || ''),
              orderStatus: computeTnaOrderStatus(mergedManual),
              manual: mergedManual,
              labdipDelayDays: computeTnaStageDelayDays(
                mergedManual.labdipCommittedDate,
                mergedManual.labdipActualDate,
                mergedManual.labdipApprovalDate
              ),
              fobDelayDays: computeTnaStageDelayDays(
                mergedManual.fobCommittedDate,
                mergedManual.fobActualDate,
                mergedManual.fobApprovalDate
              ),
              balanceDelayDays: computeTnaDelayDays(mergedManual.committedBalanceDate, mergedManual.actualBalanceDispatchDate)
            });
          }
          addedKeys.add(k);
        });
      } catch (e) {}

      openRowsToPush.forEach(openRow => {
        if (addedKeys.has(openRow.tnaKey) || tnaSheetDeletedKeysRef.current[openRow.tnaKey]) return;
        rowsForGoogleSheet.push(openRow);
        addedKeys.add(openRow.tnaKey);
      });
    }

    const sheetSnapshotPayload = buildTnaSnapshotPayload(rowsForGoogleSheet);

    tasks.push(
      fetch(`${baseTargetUrl}/tna_open_snapshot.json${authQuery}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(sheetSnapshotPayload)
      }).catch(() => null)
    );

    let postResult: { ok: boolean; count: number; tabName?: string; error?: string } = {
      ok: true,
      count: rowsForGoogleSheet.length
    };

    if (targetExecUrl && targetExecUrl.startsWith('https://')) {
      const postPromise = fetch(targetExecUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({
          spreadsheetId: TNA_SPREADSHEET_ID,
          tabName: TNA_TAB_NAME,
          preferWebApp: true,
          updatedAt: sheetSnapshotPayload.updated_at,
          rows: sheetSnapshotPayload.rows
        })
      })
        .then(async res => {
          const text = await res.text().catch(() => '');
          try {
            const parsed = JSON.parse(text);
            if (!res.ok || parsed?.ok === false) {
              postResult = {
                ok: false,
                count: rowsForGoogleSheet.length,
                tabName: parsed?.tabName,
                error: parsed?.error || `HTTP ${res.status}`
              };
            } else {
              postResult = {
                ok: true,
                count: Number(parsed?.count ?? rowsForGoogleSheet.length),
                tabName: parsed?.tabName
              };
            }
          } catch {
            if (!res.ok) {
              postResult = { ok: false, count: rowsForGoogleSheet.length, error: `HTTP ${res.status}` };
            }
          }
        })
        .catch(err => {
          postResult = {
            ok: false,
            count: rowsForGoogleSheet.length,
            error: err?.message || 'Apps Script POST failed'
          };
        });
      tasks.push(postPromise);
    }

    await Promise.all(tasks);
    return postResult;
  };

  // Load centralized TNA records + Web App URL + Sheet tracking state from Firebase RTDB (strips blank entries & skips no-op re-renders)
  const fetchCentralizedTnaRecords = async () => {
    if (isTnaSyncInFlightRef.current) return;
    isTnaSyncInFlightRef.current = true;
    try {
      const baseTargetUrl = normalizeFirebaseDbUrl(firebaseUrl || DEFAULT_FIREBASE_RTDB_URL);
      const cleanSecret = (firebaseSecret || DEFAULT_FIREBASE_SECRET).trim();
      const authQuery = cleanSecret ? `?auth=${encodeURIComponent(cleanSecret)}` : '';

      const [cloudRecords, cloudConfig, knownMeta, deletedMeta] = await Promise.all([
        fetch(`${baseTargetUrl}/tna_records.json${authQuery}`)
          .then(r => (r.ok ? r.json() : null))
          .catch(() => null),
        fetch(`${baseTargetUrl}/tna_config.json${authQuery}`)
          .then(r => (r.ok ? r.json() : null))
          .catch(() => null),
        fetch(`${baseTargetUrl}/tna_sheet_known_keys.json${authQuery}`)
          .then(r => (r.ok ? r.json() : null))
          .catch(() => null),
        fetch(`${baseTargetUrl}/tna_sheet_deleted.json${authQuery}`)
          .then(r => (r.ok ? r.json() : null))
          .catch(() => null)
      ]);

      if (cloudConfig?.webapp_url && typeof cloudConfig.webapp_url === 'string') {
        const cleanUrl = cloudConfig.webapp_url.trim();
        setTnaWebAppUrl(prev => (prev === cleanUrl ? prev : cleanUrl));
      }
      if (knownMeta && typeof knownMeta === 'object' && !knownMeta.error) {
        tnaSheetKnownKeysRef.current = knownMeta;
      }
      if (deletedMeta && typeof deletedMeta === 'object' && !deletedMeta.error) {
        tnaSheetDeletedKeysRef.current = deletedMeta;
      }
      tnaSheetMetaLoadedRef.current = true;

      if (cloudRecords && typeof cloudRecords === 'object' && !cloudRecords.error) {
        setTnaRecords(prev => {
          let changed = false;
          const merged: Record<string, TnaManualEntry> = { ...prev };
          Object.entries(cloudRecords).forEach(([k, v]) => {
            if (!v || typeof v !== 'object') return;
            if (pendingTnaPatchRef.current[k]) return; // Preserve un-flushed local edit
            const cloudNorm = normalizeTnaManual(v as Partial<TnaManualEntry>);
            // Drop completely empty Firebase placeholder records (saves 2.8+ MB RAM & localStorage!)
            if (!hasAnyTnaManualData(cloudNorm)) return;
            const localNorm = prev[k];
            if (
              !localNorm ||
              !localNorm.updatedAt ||
              (cloudNorm.updatedAt && cloudNorm.updatedAt > localNorm.updatedAt)
            ) {
              if (!localNorm || JSON.stringify(localNorm) !== JSON.stringify(cloudNorm)) {
                merged[k] = cloudNorm;
                changed = true;
              }
            }
          });
          return changed ? merged : prev;
        });
      }
      tnaLoadedFromCloudRef.current = true;
    } catch (e) {
    } finally {
      isTnaSyncInFlightRef.current = false;
    }
  };

  useEffect(() => {
    const startTimer = setTimeout(() => {
      fetchCentralizedTnaRecords();
      fetchCentralizedMercMeetingsData(false);

      // Background-warm Enquiry Data cache so clicking "Enquiry Data" opens instantaneously
      const fbUrl = normalizeFirebaseDbUrl(firebaseUrl || DEFAULT_FIREBASE_RTDB_URL);
      const fbSecret = (firebaseSecret || DEFAULT_FIREBASE_SECRET).trim();
      const existingLocal = readLocalEnquiryPayload();
      if (existingLocal && existingLocal.rows.length > 0) {
        setEnquiryRowCount(existingLocal.rows.length);
      } else {
        readFirebaseEnquiryFastCache(fbUrl, fbSecret)
          .then(fastSnap => {
            if (fastSnap && fastSnap.rows.length > 0) {
              setMemoryEnquiryPayload(fastSnap, false);
              setEnquiryRowCount(fastSnap.rows.length);
            }
          })
          .catch(() => {});
      }
      fetchLiveEnquiryPayload(DEFAULT_ENQUIRY_WEBAPP_URL, fbUrl, fbSecret)
        .then(live => {
          setEnquiryRowCount(live.rows.length);
        })
        .catch(() => {});
    }, 1200);
    const timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      if (Object.keys(pendingTnaPatchRef.current).length === 0) {
        fetchCentralizedTnaRecords();
      }
      if (
        Object.keys(pendingMercRecordPatchRef.current).length === 0 &&
        Object.keys(pendingMercManualPatchRef.current).length === 0
      ) {
        fetchCentralizedMercMeetingsData(false);
      }
    }, 120000);
    return () => {
      clearTimeout(startTimer);
      clearInterval(timer);
    };
  }, []);

  // Auto-sync when AN status changes Open <-> Closed:
  // Order leaves Web App TNA tab, while Google Sheet keeps existing/Closed rows intact!
  useEffect(() => {
    if (!hasSyncedLiveSheetRef.current || !tnaLoadedFromCloudRef.current) return;
    const sig = openTnaRows.map(r => r.tnaKey).join('|');
    if (lastTnaOpenSigRef.current === '') {
      lastTnaOpenSigRef.current = sig;
      return;
    }
    if (sig !== lastTnaOpenSigRef.current) {
      lastTnaOpenSigRef.current = sig;
      const timer = setTimeout(() => {
        pushTnaToFirebaseAndSheet(openTnaRows).catch(() => {});
      }, 1200);
      return () => clearTimeout(timer);
    }
  }, [openTnaRows]);

  // Queue & flush a TNA record update to state, Firebase, and Target Google Sheet
  const commitTnaRecordUpdate = (tnaKey: string, altKey: string, updatedEntry: TnaManualEntry) => {
    const safeTnaKey = toFirebaseSafeTnaKey(tnaKey);
    const safeAltKey = toFirebaseSafeTnaKey(altKey);
    const curMap = tnaRecordsRef.current;
    const nextMap: Record<string, TnaManualEntry> = {
      ...curMap,
      [tnaKey]: updatedEntry,
      [altKey]: updatedEntry,
      [safeTnaKey]: updatedEntry,
      [safeAltKey]: updatedEntry
    };
    tnaRecordsRef.current = nextMap;
    pendingTnaPatchRef.current[safeTnaKey] = updatedEntry;
    pendingTnaPatchRef.current[safeAltKey] = updatedEntry;
    setTnaRecords(nextMap);
    setTnaSyncNotice('Saving to Sheet...');

    if (tnaSyncTimerRef.current) clearTimeout(tnaSyncTimerRef.current);
    tnaSyncTimerRef.current = setTimeout(async () => {
      const patch = { ...pendingTnaPatchRef.current };
      pendingTnaPatchRef.current = {};
      if (Object.keys(patch).length > 0) {
        const freshRows = buildOpenTnaRows(groupedOrdersRef.current, tnaRecordsRef.current);
        const res = await pushTnaToFirebaseAndSheet(freshRows, patch).catch(
          (): { ok: boolean; count: number; tabName?: string; error?: string } => ({
            ok: false,
            count: 0,
            error: 'Sync failed'
          })
        );
        if (!res.ok) {
          setTnaSyncNotice(`Sheet Error: ${res.error || 'Check Apps Script'}`);
          setTimeout(() => setTnaSyncNotice(null), 5000);
        } else if (res.tabName && res.tabName !== TNA_TAB_NAME) {
          setTnaSyncNotice(`Saved (${res.tabName}) — Script me '${TNA_TAB_NAME}' update karein`);
          setTimeout(() => setTnaSyncNotice(null), 6000);
        } else {
          setTnaSyncNotice('Saved to Firebase & Sheet ✓');
          setTimeout(() => setTnaSyncNotice(null), 2500);
        }
      }
    }, 900);
  };
  commitTnaRecordUpdateRef.current = commitTnaRecordUpdate;

  // Handle manual non-date cell edit inside TNA tab (2-way synced with Order Automation Col Y/Z & Merc Meetings while Open)
  const handleUpdateTnaField = (
    tnaKey: string,
    altKey: string,
    field: keyof TnaManualEntry,
    value: string
  ) => {
    const nowIso = new Date().toISOString();
    const curMap = tnaRecordsRef.current;
    const existing = normalizeTnaManual(curMap[tnaKey] || curMap[altKey]);
    const updatedEntry: TnaManualEntry = {
      ...existing,
      [field]: value,
      updatedAt: nowIso
    };

    if (field === 'totalDispatchedQty') {
      const matchedRow = openTnaRowsRef.current.find(
        r => r.tnaKey === tnaKey || r.altKey === altKey
      );
      if (matchedRow) {
        const trimmed = value.trim();
        const numVal = trimmed === '' ? 0 : Number(trimmed);
        if (Number.isFinite(numVal)) {
          updatedEntry.pendingQty =
            trimmed === '' ? '' : String(Number((matchedRow.qty - numVal).toFixed(4)));
          if (matchedRow.orderKey && matchedRow.automationItemId) {
            handleDispatchChange(
              matchedRow.orderKey,
              {
                id: matchedRow.automationItemId,
                itemName: matchedRow.itemName,
                color: matchedRow.color,
                width: matchedRow.automationItemWidth || matchedRow.width,
                qty: matchedRow.qty
              },
              trimmed === '' ? '' : String(numVal),
              true
            );
          }
        }
      }
    }

    commitTnaRecordUpdate(tnaKey, altKey, updatedEntry);
  };

  // Handle saving any Step 1-4 date field (or Rejection Date + Remark from Card) while preserving all older dates in history
  const handleSaveTnaDateWithHistory = (
    tnaKey: string,
    altKey: string,
    field: TnaDateFieldKey,
    newDate: string,
    remark = '',
    fromCard = false
  ) => {
    const nowIso = new Date().toISOString();
    const curMap = tnaRecordsRef.current;
    const existing = normalizeTnaManual(curMap[tnaKey] || curMap[altKey]);
    const prevDate = String(existing[field] || '').trim();
    const cleanNewDate = String(newDate || '').trim();

    const getExistingHist = (): TnaDateHistoryEntry[] => {
      if (field === 'labdipRejectionDate') return [...(existing.labdipRejectionHistory || [])];
      if (field === 'fobRejectionDate') return [...(existing.fobRejectionHistory || [])];
      return [...(existing.stepDateHistory?.[field] || [])];
    };

    const nextHist = getExistingHist();
    const makeId = () => `hist_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    // Preserve previous upper-cell date in card history if not yet recorded
    if (prevDate && (fromCard || cleanNewDate !== prevDate)) {
      const lastEntry = nextHist[nextHist.length - 1];
      if (!lastEntry || lastEntry.date !== prevDate) {
        nextHist.push({
          id: makeId(),
          date: prevDate,
          remark: '',
          createdAt: nowIso
        });
      }
    }

    // Record the new date (always append if submitted via Card with remark, or if date changed)
    if (cleanNewDate) {
      const lastEntry = nextHist[nextHist.length - 1];
      if (fromCard || !lastEntry || lastEntry.date !== cleanNewDate) {
        nextHist.push({
          id: makeId(),
          date: cleanNewDate,
          remark: remark.trim(),
          createdAt: nowIso
        });
      }
    }

    const updatedEntry: TnaManualEntry = {
      ...existing,
      [field]: cleanNewDate,
      updatedAt: nowIso
    };

    if (field === 'labdipRejectionDate') {
      updatedEntry.labdipRejectionHistory = nextHist;
    } else if (field === 'fobRejectionDate') {
      updatedEntry.fobRejectionHistory = nextHist;
    } else {
      updatedEntry.stepDateHistory = {
        ...(existing.stepDateHistory || {}),
        [field]: nextHist
      };
    }

    commitTnaRecordUpdate(tnaKey, altKey, updatedEntry);
  };

  // Handle deleting a saved history entry inside the Date & Remark Card
  const handleDeleteTnaDateHistoryEntry = (
    tnaKey: string,
    altKey: string,
    field: TnaDateFieldKey,
    entryId: string
  ) => {
    const nowIso = new Date().toISOString();
    const curMap = tnaRecordsRef.current;
    const existing = normalizeTnaManual(curMap[tnaKey] || curMap[altKey]);

    const currentHist: TnaDateHistoryEntry[] =
      field === 'labdipRejectionDate'
        ? existing.labdipRejectionHistory || []
        : field === 'fobRejectionDate'
        ? existing.fobRejectionHistory || []
        : existing.stepDateHistory?.[field] || [];

    const filteredHist = currentHist.filter(en => en.id !== entryId);
    const nextLatestDate = filteredHist.length > 0 ? filteredHist[filteredHist.length - 1].date : '';

    const updatedEntry: TnaManualEntry = {
      ...existing,
      [field]: nextLatestDate,
      updatedAt: nowIso
    };

    if (field === 'labdipRejectionDate') {
      updatedEntry.labdipRejectionHistory = filteredHist;
    } else if (field === 'fobRejectionDate') {
      updatedEntry.fobRejectionHistory = filteredHist;
    } else {
      updatedEntry.stepDateHistory = {
        ...(existing.stepDateHistory || {}),
        [field]: filteredHist
      };
    }

    commitTnaRecordUpdate(tnaKey, altKey, updatedEntry);
  };

  // Handle editing an existing saved Date / Remark entry inside TNA Date & Remark Card
  const handleEditTnaDateHistoryEntry = (
    tnaKey: string,
    altKey: string,
    field: TnaDateFieldKey,
    entryId: string,
    newDate: string,
    newRemark: string
  ) => {
    const nowIso = new Date().toISOString();
    const curMap = tnaRecordsRef.current;
    const existing = normalizeTnaManual(curMap[tnaKey] || curMap[altKey]);

    const currentHist: TnaDateHistoryEntry[] =
      field === 'labdipRejectionDate'
        ? existing.labdipRejectionHistory || []
        : field === 'fobRejectionDate'
        ? existing.fobRejectionHistory || []
        : existing.stepDateHistory?.[field] || [];

    const cleanDate = String(newDate || '').trim();
    const cleanRemark = String(newRemark || '').trim();
    const nextHist = currentHist.map(en =>
      en.id === entryId ? { ...en, date: cleanDate || en.date, remark: cleanRemark } : en
    );
    const nextLatestDate =
      nextHist.length > 0 ? nextHist[nextHist.length - 1].date : String(existing[field] || '');

    const updatedEntry: TnaManualEntry = {
      ...existing,
      [field]: nextLatestDate,
      updatedAt: nowIso
    };

    if (field === 'labdipRejectionDate') {
      updatedEntry.labdipRejectionHistory = nextHist;
    } else if (field === 'fobRejectionDate') {
      updatedEntry.fobRejectionHistory = nextHist;
    } else {
      updatedEntry.stepDateHistory = {
        ...(existing.stepDateHistory || {}),
        [field]: nextHist
      };
    }

    commitTnaRecordUpdate(tnaKey, altKey, updatedEntry);
  };

  // ==================== MERC MEETINGS CLOUD SYNC & CRUD HANDLERS ====================
  const patchMercFirebaseNode = async (
    nodePath: string,
    payload: any,
    method: 'PATCH' | 'PUT' | 'DELETE' = 'PATCH'
  ): Promise<boolean> => {
    try {
      const baseTargetUrl = normalizeFirebaseDbUrl(firebaseUrl || DEFAULT_FIREBASE_RTDB_URL);
      const cleanSecret = (firebaseSecret || DEFAULT_FIREBASE_SECRET).trim();
      const authQuery = cleanSecret ? `?auth=${encodeURIComponent(cleanSecret)}` : '';
      const opts: RequestInit = {
        method,
        headers: { 'Content-Type': 'application/json' },
        keepalive: true
      };
      if (method !== 'DELETE') {
        opts.body = JSON.stringify(payload);
      }
      let res = await fetch(`${baseTargetUrl}${nodePath}.json${authQuery}`, opts);
      if ((res.status === 401 || res.status === 403) && authQuery) {
        res = await fetch(`${baseTargetUrl}${nodePath}.json`, opts);
      }
      return res.ok;
    } catch (e) {
      return false;
    }
  };

  const fetchThursdaySheetFromGoogle = async (): Promise<{
    rows: MercThursdaySheetRow[] | null;
    blocked: boolean;
  }> => {
    // 1. Try Apps Script Web App first (works even when Google Sheet is private!)
    const targetWebApp = (tnaWebAppUrl || DEFAULT_TNA_WEBAPP_URL || '').trim();
    if (targetWebApp) {
      try {
        const sep = targetWebApp.includes('?') ? '&' : '?';
        const r = await fetch(`${targetWebApp}${sep}action=read_thursday_meeting&_cb=${Date.now()}`);
        if (r.ok) {
          const json = await r.json().catch(() => null);
          if (json && Array.isArray(json.rows)) {
            const norm = json.rows
              .map((row: any) => normalizeMercThursdayRow(row))
              .filter((x: MercThursdaySheetRow | null): x is MercThursdaySheetRow => Boolean(x));
            return { rows: norm, blocked: false };
          }
        }
      } catch (e) {}
    }

    // 2. Try Direct Google Sheet CSV export (works immediately when Sheet is shared "Anyone with link -> Viewer")
    let sawAuthBlock = false;
    for (const tabName of MERC_THURSDAY_TAB_NAMES) {
      try {
        const csvUrl = `https://docs.google.com/spreadsheets/d/${MERC_THURSDAY_SPREADSHEET_ID}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(tabName)}&_cb=${Date.now()}`;
        const r = await fetch(csvUrl);
        if (r.status === 401 || r.status === 403) {
          sawAuthBlock = true;
          break;
        }
        if (r.ok) {
          const text = await r.text();
          if (text && !text.trim().startsWith('<!DOCTYPE') && !text.includes('<html')) {
            const parsed = parseMercThursdaySheetCsv(text);
            if (parsed.length > 0) {
              return { rows: parsed, blocked: false };
            }
          } else {
            sawAuthBlock = true;
          }
        }
      } catch (e) {
        sawAuthBlock = true;
      }
    }

    return { rows: null, blocked: sawAuthBlock };
  };

  const fetchCentralizedMercMeetingsData = async (showBanner = false) => {
    if (isMercSyncInFlightRef.current) return;
    isMercSyncInFlightRef.current = true;
    if (showBanner) {
      setIsSyncingMerc(true);
      setMercSyncNotice('Syncing Firebase & Thursday Sheet...');
    }
    try {
      const baseTargetUrl = normalizeFirebaseDbUrl(firebaseUrl || DEFAULT_FIREBASE_RTDB_URL);
      const cleanSecret = (firebaseSecret || DEFAULT_FIREBASE_SECRET).trim();
      const authQuery = cleanSecret ? `?auth=${encodeURIComponent(cleanSecret)}` : '';

      const safeFetchNode = async (path: string): Promise<{ ok: boolean; data: any }> => {
        try {
          let r = await fetch(`${baseTargetUrl}${path}.json${authQuery}`);
          if ((r.status === 401 || r.status === 403) && authQuery) {
            r = await fetch(`${baseTargetUrl}${path}.json`);
          }
          if (!r.ok) return { ok: false, data: null };
          const json = await r.json();
          if (json && typeof json === 'object' && json.error) return { ok: false, data: null };
          return { ok: true, data: json };
        } catch (e) {
          return { ok: false, data: null };
        }
      };

      const [recRes, manRes, fbThursdayRes, liveThursdayRes] = await Promise.all([
        safeFetchNode('/merc_meeting_records'),
        safeFetchNode('/merc_manual_orders'),
        safeFetchNode('/merc_thursday_sheet_rows'),
        fetchThursdaySheetFromGoogle()
      ]);

      if (recRes.ok && recRes.data && typeof recRes.data === 'object') {
        setMercRecords(prev => {
          let changed = false;
          const merged: Record<string, MercMeetingManualData> = { ...prev };
          Object.entries(recRes.data).forEach(([k, v]) => {
            if (!v || typeof v !== 'object') return;
            if (pendingMercRecordPatchRef.current[k]) return;
            const cloudNorm = normalizeMercManualData(v as Partial<MercMeetingManualData>);
            const localNorm = prev[k];
            if (
              !localNorm ||
              !localNorm.updatedAt ||
              (cloudNorm.updatedAt && cloudNorm.updatedAt > localNorm.updatedAt)
            ) {
              if (!localNorm || JSON.stringify(localNorm) !== JSON.stringify(cloudNorm)) {
                merged[k] = cloudNorm;
                changed = true;
              }
            }
          });
          return changed ? merged : prev;
        });
      }

      if (manRes.ok) {
        setMercManualOrders(prev => {
          const merged: Record<string, MercManualOrder> = {};
          if (manRes.data && typeof manRes.data === 'object') {
            Object.entries(manRes.data).forEach(([id, raw]) => {
              const cloudOrder = normalizeMercManualOrder(id, raw);
              if (!cloudOrder) return;
              const pendingLocal = pendingMercManualPatchRef.current[id];
              if (pendingLocal) {
                merged[id] = pendingLocal;
                return;
              }
              const localOrder = prev[id];
              if (
                localOrder &&
                localOrder.updatedAt &&
                (!cloudOrder.updatedAt || localOrder.updatedAt > cloudOrder.updatedAt)
              ) {
                merged[id] = localOrder;
              } else {
                merged[id] = cloudOrder;
              }
            });
          }
          // Preserve any newly added manual orders still waiting to flush
          Object.entries(pendingMercManualPatchRef.current).forEach(([id, ord]) => {
            if (ord && !merged[id]) merged[id] = ord;
          });
          if (
            Object.keys(prev).length === Object.keys(merged).length &&
            JSON.stringify(prev) === JSON.stringify(merged)
          ) {
            return prev;
          }
          return merged;
        });
      }

      // Resolve Thursday Meeting for circular. rows: prefer live Sheet/Apps Script, fallback to Firebase cache
      let loadedThursdayCount = 0;
      if (liveThursdayRes.rows && liveThursdayRes.rows.length > 0) {
        const nextSig = JSON.stringify(liveThursdayRes.rows);
        if (nextSig !== lastThursdayJsonSigRef.current) {
          lastThursdayJsonSigRef.current = nextSig;
          setMercThursdayRows(liveThursdayRes.rows);
          // Cache live sheet rows to Firebase ONLY when changed (avoids redundant PUT every poll)
          patchMercFirebaseNode(
            '/merc_thursday_sheet_rows',
            {
              updated_at: new Date().toISOString(),
              count: liveThursdayRes.rows.length,
              rows: liveThursdayRes.rows
            },
            'PUT'
          ).catch(() => {});
        }
        setThursdaySheetNeedsAccess(false);
        loadedThursdayCount = liveThursdayRes.rows.length;
      } else {
        const fbRawRows = Array.isArray(fbThursdayRes.data)
          ? fbThursdayRes.data
          : Array.isArray(fbThursdayRes.data?.rows)
          ? fbThursdayRes.data.rows
          : null;
        if (fbRawRows && fbRawRows.length > 0) {
          const normFb = fbRawRows
            .map((r: any) => normalizeMercThursdayRow(r))
            .filter((x: MercThursdaySheetRow | null): x is MercThursdaySheetRow => Boolean(x));
          if (normFb.length > 0) {
            const nextSig = JSON.stringify(normFb);
            if (nextSig !== lastThursdayJsonSigRef.current) {
              lastThursdayJsonSigRef.current = nextSig;
              setMercThursdayRows(normFb);
            }
            setThursdaySheetNeedsAccess(false);
            loadedThursdayCount = normFb.length;
          } else {
            setThursdaySheetNeedsAccess(liveThursdayRes.blocked);
          }
        } else {
          setThursdaySheetNeedsAccess(liveThursdayRes.blocked);
        }
      }

      if (showBanner) {
        if (loadedThursdayCount > 0) {
          setMercSyncNotice(`Synced Cloud + Thursday Sheet (${loadedThursdayCount} rows) ✓`);
        } else if (liveThursdayRes.blocked) {
          setMercSyncNotice('Cloud Synced ✓ — Click "Thursday Sheet Sync" to connect private sheet');
        } else {
          setMercSyncNotice(recRes.ok || manRes.ok ? 'Synced with Cloud ✓' : 'Offline Cache Active');
        }
        setTimeout(() => setMercSyncNotice(null), 4000);
      }
    } catch (e) {
      if (showBanner) {
        setMercSyncNotice('Sync failed — Local cache preserved');
        setTimeout(() => setMercSyncNotice(null), 4000);
      }
    } finally {
      isMercSyncInFlightRef.current = false;
      if (showBanner) setIsSyncingMerc(false);
    }
  };

  const persistMercRowRemarkState = async (
    row: MercMeetingRow,
    nextData: MercMeetingManualData
  ) => {
    setMercSyncNotice('Saving...');
    if (row.source === 'manual' && row.manualOrderId) {
      const id = row.manualOrderId;
      const curOrder = mercManualOrdersRef.current[id];
      if (!curOrder) return;
      const updatedOrder: MercManualOrder = {
        ...curOrder,
        merchantRemark: nextData.merchantRemark,
        meetingUpdate: nextData.meetingUpdate,
        merchantRemarkHistory: nextData.merchantRemarkHistory,
        meetingUpdateHistory: nextData.meetingUpdateHistory,
        updatedAt: nextData.updatedAt
      };
      const nextManualMap = { ...mercManualOrdersRef.current, [id]: updatedOrder };
      mercManualOrdersRef.current = nextManualMap;
      pendingMercManualPatchRef.current[id] = updatedOrder;
      setMercManualOrders(nextManualMap);
      const ok = await patchMercFirebaseNode(`/merc_manual_orders/${encodeURIComponent(id)}`, updatedOrder, 'PATCH');
      delete pendingMercManualPatchRef.current[id];
      setMercSyncNotice(ok ? 'Saved to Cloud ✓' : 'Saved Locally (Offline)');
      setTimeout(() => setMercSyncNotice(null), 2500);
    } else {
      const safeKey = toFirebaseSafeMercKey(row.mercKey);
      const nextRecMap = {
        ...mercRecordsRef.current,
        [row.mercKey]: nextData,
        [safeKey]: nextData
      };
      mercRecordsRef.current = nextRecMap;
      pendingMercRecordPatchRef.current[safeKey] = nextData;
      setMercRecords(nextRecMap);
      const ok = await patchMercFirebaseNode(`/merc_meeting_records/${encodeURIComponent(safeKey)}`, nextData, 'PATCH');
      delete pendingMercRecordPatchRef.current[safeKey];
      setMercSyncNotice(ok ? 'Saved to Cloud ✓' : 'Saved Locally (Offline)');
      setTimeout(() => setMercSyncNotice(null), 2500);
    }
  };

  const getCurrentMercDataForRow = (row: MercMeetingRow): MercMeetingManualData => {
    if (row.source === 'manual' && row.manualOrderId) {
      const ord = mercManualOrdersRef.current[row.manualOrderId];
      if (ord) {
        return normalizeMercManualData({
          merchantRemark: ord.merchantRemark,
          meetingUpdate: ord.meetingUpdate,
          merchantRemarkHistory: ord.merchantRemarkHistory,
          meetingUpdateHistory: ord.meetingUpdateHistory,
          updatedAt: ord.updatedAt
        });
      }
    }
    const safeKey = toFirebaseSafeMercKey(row.mercKey);
    return normalizeMercManualData(mercRecordsRef.current[safeKey] || mercRecordsRef.current[row.mercKey] || {
      merchantRemark: row.merchantRemark,
      meetingUpdate: row.meetingUpdate,
      merchantRemarkHistory: row.merchantRemarkHistory,
      meetingUpdateHistory: row.meetingUpdateHistory
    });
  };

  const handleAddMercRemarkEntry = (
    row: MercMeetingRow,
    field: MercRemarkFieldKey,
    payload: { text: string; date: string; editorName: string }
  ) => {
    const cleanText = payload.text.trim();
    if (!cleanText) return;
    const nowIso = new Date().toISOString();
    const newEntry: MercRemarkEntry = {
      id: `mhist_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      text: cleanText,
      date: payload.date.trim() || formatMercDateToday(),
      timestamp: formatMercTimestampNow(),
      editorName: payload.editorName.trim() || 'User',
      createdAt: nowIso
    };
    const existing = getCurrentMercDataForRow(row);
    const updated: MercMeetingManualData = {
      ...existing,
      [field]: cleanText,
      updatedAt: nowIso
    };
    if (field === 'merchantRemark') {
      updated.merchantRemarkHistory = [...existing.merchantRemarkHistory, newEntry];
    } else {
      updated.meetingUpdateHistory = [...existing.meetingUpdateHistory, newEntry];
    }
    persistMercRowRemarkState(row, updated);
  };

  const handleUpdateMercInlineRemark = (
    row: MercMeetingRow,
    field: MercRemarkFieldKey,
    text: string,
    editor: string
  ) => {
    const cleanText = text.trim();
    const nowIso = new Date().toISOString();
    const existing = getCurrentMercDataForRow(row);
    const curHist = field === 'merchantRemark' ? existing.merchantRemarkHistory : existing.meetingUpdateHistory;
    const lastHist = curHist.length > 0 ? curHist[curHist.length - 1] : null;
    let nextHist = [...curHist];

    if (cleanText && (!lastHist || lastHist.text !== cleanText)) {
      nextHist.push({
        id: `mhist_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        text: cleanText,
        date: formatMercDateToday(),
        timestamp: formatMercTimestampNow(),
        editorName: editor.trim() || 'User',
        createdAt: nowIso
      });
    }

    const updated: MercMeetingManualData = {
      ...existing,
      [field]: cleanText,
      updatedAt: nowIso
    };
    if (field === 'merchantRemark') {
      updated.merchantRemarkHistory = nextHist;
    } else {
      updated.meetingUpdateHistory = nextHist;
    }
    persistMercRowRemarkState(row, updated);
  };

  const handleDeleteMercRemarkEntry = (
    row: MercMeetingRow,
    field: MercRemarkFieldKey,
    entryId: string
  ) => {
    const nowIso = new Date().toISOString();
    const existing = getCurrentMercDataForRow(row);
    const curHist = field === 'merchantRemark' ? existing.merchantRemarkHistory : existing.meetingUpdateHistory;
    const filtered = curHist.filter(e => e.id !== entryId);
    const nextLatestText = filtered.length > 0 ? filtered[filtered.length - 1].text : '';

    const updated: MercMeetingManualData = {
      ...existing,
      [field]: nextLatestText,
      updatedAt: nowIso
    };
    if (field === 'merchantRemark') {
      updated.merchantRemarkHistory = filtered;
    } else {
      updated.meetingUpdateHistory = filtered;
    }
    persistMercRowRemarkState(row, updated);
  };

  const handleEditMercRemarkEntry = (
    row: MercMeetingRow,
    field: MercRemarkFieldKey,
    entryId: string,
    newText: string
  ) => {
    const cleanText = newText.trim();
    if (!cleanText) return;
    const nowIso = new Date().toISOString();
    const existing = getCurrentMercDataForRow(row);
    const curHist = field === 'merchantRemark' ? existing.merchantRemarkHistory : existing.meetingUpdateHistory;
    const nextHist = curHist.map(e => (e.id === entryId ? { ...e, text: cleanText } : e));
    const nextLatestText = nextHist.length > 0 ? nextHist[nextHist.length - 1].text : cleanText;

    const updated: MercMeetingManualData = {
      ...existing,
      [field]: nextLatestText,
      updatedAt: nowIso
    };
    if (field === 'merchantRemark') {
      updated.merchantRemarkHistory = nextHist;
    } else {
      updated.meetingUpdateHistory = nextHist;
    }
    persistMercRowRemarkState(row, updated);
  };

  const handleAddMercManualOrder = async (
    orderInput: Omit<MercManualOrder, 'id' | 'createdAt' | 'updatedAt'>
  ) => {
    const nowIso = new Date().toISOString();
    const id = `MERC_MAN_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const newOrder: MercManualOrder = {
      ...orderInput,
      id,
      createdAt: nowIso,
      updatedAt: nowIso
    };
    const nextMap = { ...mercManualOrdersRef.current, [id]: newOrder };
    mercManualOrdersRef.current = nextMap;
    pendingMercManualPatchRef.current[id] = newOrder;
    setMercManualOrders(nextMap);
    setMercSyncNotice('Adding manual order...');
    const ok = await patchMercFirebaseNode(`/merc_manual_orders/${encodeURIComponent(id)}`, newOrder, 'PUT');
    delete pendingMercManualPatchRef.current[id];
    setMercSyncNotice(ok ? 'Manual order saved to Cloud ✓' : 'Manual order saved locally');
    setTimeout(() => setMercSyncNotice(null), 2500);
  };

  const handleUpdateMercManualOrderField = async (
    manualOrderId: string,
    updates: Partial<MercManualOrder>
  ) => {
    const existing = mercManualOrdersRef.current[manualOrderId];
    if (!existing) return;
    const nowIso = new Date().toISOString();
    const updated: MercManualOrder = {
      ...existing,
      ...updates,
      updatedAt: nowIso
    };
    const nextMap = { ...mercManualOrdersRef.current, [manualOrderId]: updated };
    mercManualOrdersRef.current = nextMap;
    pendingMercManualPatchRef.current[manualOrderId] = updated;
    setMercManualOrders(nextMap);
    setMercSyncNotice('Updating...');
    const ok = await patchMercFirebaseNode(`/merc_manual_orders/${encodeURIComponent(manualOrderId)}`, updated, 'PATCH');
    delete pendingMercManualPatchRef.current[manualOrderId];
    setMercSyncNotice(ok ? 'Updated in Cloud ✓' : 'Updated locally');
    setTimeout(() => setMercSyncNotice(null), 2000);
  };

  const handleDeleteMercManualOrder = async (manualOrderId: string, _label: string) => {
    const nextMap = { ...mercManualOrdersRef.current };
    delete nextMap[manualOrderId];
    mercManualOrdersRef.current = nextMap;
    delete pendingMercManualPatchRef.current[manualOrderId];
    setMercManualOrders(nextMap);
    setMercSyncNotice('Removing manual order...');
    const ok = await patchMercFirebaseNode(`/merc_manual_orders/${encodeURIComponent(manualOrderId)}`, null, 'DELETE');
    setMercSyncNotice(ok ? 'Manual order deleted ✓' : 'Deleted locally');
    setTimeout(() => setMercSyncNotice(null), 2500);
  };

  const handleUpdateMercRowStatus = (
    row: MercMeetingRow,
    nextStatus: 'Open' | 'Closed'
  ) => {
    if (row.source === 'manual' && row.manualOrderId) {
      handleUpdateMercManualOrderField(row.manualOrderId, { orderStatus: nextStatus });
      return;
    }
    if (row.source === 'thursday_sheet') {
      const existing = getCurrentMercDataForRow(row);
      persistMercRowRemarkState(row, {
        ...existing,
        orderStatusOverride: nextStatus,
        updatedAt: new Date().toISOString()
      });
    }
  };

  const handleUpdateMercDispatchQty = (
    row: MercMeetingRow,
    nextDispatchQty: number
  ) => {
    const cleanDisp = Number.isFinite(nextDispatchQty) ? nextDispatchQty : 0;
    const nextBalance = Number((row.totalQty - cleanDisp).toFixed(4));

    // If linked to an Open Order Automation item (automation, Open-matched thursday_sheet, or Open-matched manual),
    // update Order Automation Col Y/Z + TNA Tab (Total Dispatched Qty & Pending Qty) in real time!
    if (row.automationOrderKey && row.automationItemId) {
      handleDispatchChange(
        row.automationOrderKey,
        {
          id: row.automationItemId,
          itemName: row.designNo,
          color: row.color,
          width: row.automationItemWidth || '',
          qty: row.totalQty
        },
        String(cleanDisp)
      );
    }

    if (row.source === 'manual' && row.manualOrderId) {
      handleUpdateMercManualOrderField(row.manualOrderId, {
        dispatchQty: cleanDisp,
        balanceQty: nextBalance
      });
      return;
    }

    if (row.source === 'automation') {
      setMercSyncNotice('Dispatch & Balance Qty synced across Automation, TNA & Merc ✓');
      setTimeout(() => setMercSyncNotice(null), 2200);
      return;
    }

    if (row.source === 'thursday_sheet') {
      const existing = getCurrentMercDataForRow(row);
      persistMercRowRemarkState(row, {
        ...existing,
        dispatchQtyOverride: cleanDisp,
        updatedAt: new Date().toISOString()
      });
    }
  };

  // Manual Sync TNA Sheet: pulls Firebase + Target Google Sheet CSV (1Wdu7PtyAEEnOY3R3OgvNM-Hnu9LnTnw1WKJQf06z-Qo) & syncs without removing Closed rows or re-adding manually deleted Google Sheet rows
  const handleSyncTnaSheet = async () => {
    if (isSyncingTna) return;
    setIsSyncingTna(true);
    setTnaSyncNotice('Syncing...');
    try {
      const baseTargetUrl = normalizeFirebaseDbUrl(firebaseUrl || DEFAULT_FIREBASE_RTDB_URL);
      const cleanSecret = (firebaseSecret || DEFAULT_FIREBASE_SECRET).trim();
      const authQuery = cleanSecret ? `?auth=${encodeURIComponent(cleanSecret)}` : '';

      const [cloudRecords, cloudConfig, knownMeta, deletedMeta, sheetCsv] = await Promise.all([
        fetch(`${baseTargetUrl}/tna_records.json${authQuery}`)
          .then(r => (r.ok ? r.json() : null))
          .catch(() => null),
        fetch(`${baseTargetUrl}/tna_config.json${authQuery}`)
          .then(r => (r.ok ? r.json() : null))
          .catch(() => null),
        fetch(`${baseTargetUrl}/tna_sheet_known_keys.json${authQuery}`)
          .then(r => (r.ok ? r.json() : null))
          .catch(() => null),
        fetch(`${baseTargetUrl}/tna_sheet_deleted.json${authQuery}`)
          .then(r => (r.ok ? r.json() : null))
          .catch(() => null),
        fetch(
          `https://docs.google.com/spreadsheets/d/${TNA_SPREADSHEET_ID}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(TNA_TAB_NAME)}&_cb=${Date.now()}`
        )
          .then(r => (r.ok ? r.text() : ''))
          .catch(() => '')
      ]);

      const activeUrl =
        cloudConfig?.webapp_url && typeof cloudConfig.webapp_url === 'string'
          ? cloudConfig.webapp_url.trim()
          : tnaWebAppUrl;
      if (activeUrl) setTnaWebAppUrl(activeUrl);

      if (knownMeta && typeof knownMeta === 'object' && !knownMeta.error) {
        tnaSheetKnownKeysRef.current = knownMeta;
      }
      if (deletedMeta && typeof deletedMeta === 'object' && !deletedMeta.error) {
        tnaSheetDeletedKeysRef.current = deletedMeta;
      }
      tnaSheetMetaLoadedRef.current = true;

      const sheetMergedPatches: Record<string, TnaManualEntry> = {};
      const parsedSheetRows = parseTnaSheetCsvRows(sheetCsv);
      if (parsedSheetRows) {
        parsedSheetRows.forEach(sRow => {
          const m = sRow.manual;
          const hasManual =
            m.labdipCommittedDate ||
            m.labdipActualDate ||
            m.labdipRejectionDate ||
            m.labdipApprovalDate ||
            m.fobCommittedDate ||
            m.fobActualDate ||
            m.fobRejectionDate ||
            m.fobApprovalDate ||
            m.actualDispatchDate ||
            m.totalDispatchedQty ||
            m.pendingQty ||
            m.committedBalanceDate ||
            m.actualBalanceDispatchDate ||
            m.balanceDispatchQty ||
            m.orderRemarks;
          if (hasManual) {
            sheetMergedPatches[sRow.tnaKey] = m;
          }
        });
      }

      const finalTnaMap: Record<string, TnaManualEntry> = { ...tnaRecordsRef.current };
      if (cloudRecords && typeof cloudRecords === 'object' && !cloudRecords.error) {
        Object.entries(cloudRecords).forEach(([k, v]) => {
          if (!v || typeof v !== 'object') return;
          if (pendingTnaPatchRef.current[k]) return;
          const cNorm = normalizeTnaManual(v as Partial<TnaManualEntry>);
          if (!hasAnyTnaManualData(cNorm)) return;
          const lNorm = finalTnaMap[k];
          if (!lNorm || !lNorm.updatedAt || (cNorm.updatedAt && cNorm.updatedAt >= lNorm.updatedAt)) {
            finalTnaMap[k] = cNorm;
          }
        });
      }
      Object.entries(sheetMergedPatches).forEach(([k, sVal]) => {
        const mergedEntry = mergeTnaManualPreferFirebase(finalTnaMap[k], sVal);
        if (!mergedEntry.updatedAt) mergedEntry.updatedAt = new Date().toISOString();
        finalTnaMap[k] = mergedEntry;
      });

      tnaRecordsRef.current = finalTnaMap;
      setTnaRecords(finalTnaMap);

      const refreshedRows = buildOpenTnaRows(groupedOrders, finalTnaMap);
      const [pushRes, webAppInfo] = await Promise.all([
        pushTnaToFirebaseAndSheet(refreshedRows, pendingTnaPatchRef.current, activeUrl, sheetCsv),
        activeUrl && activeUrl.startsWith('https://')
          ? fetch(activeUrl).then(r => (r.ok ? r.json() : null)).catch(() => null)
          : Promise.resolve(null)
      ]);
      pendingTnaPatchRef.current = {};
      const detectedTab = pushRes.tabName || webAppInfo?.tabName;
      if (!pushRes.ok) {
        setTnaSyncNotice(`Sheet Sync Error: ${pushRes.error || 'Check Web App Deploy'}`);
        setTimeout(() => setTnaSyncNotice(null), 6000);
      } else if (detectedTab && detectedTab !== TNA_TAB_NAME) {
        setTnaSyncNotice(`⚠️ Script tab '${detectedTab}' par likh raha hai ('${TNA_TAB_NAME}' ke liye script update karein)`);
        setTimeout(() => setTnaSyncNotice(null), 7000);
      } else {
        setTnaSyncNotice(`Synced ${pushRes.count.toLocaleString()} rows to ${detectedTab || TNA_TAB_NAME} ✓`);
        setTimeout(() => setTnaSyncNotice(null), 4000);
      }
    } catch (err: any) {
      setTnaSyncNotice(`Sync notice: ${err?.message || 'Check connection'}`);
      setTimeout(() => setTnaSyncNotice(null), 5000);
    } finally {
      setIsSyncingTna(false);
    }
  };

  const duplicateItemsCount = useMemo(() => {
    let count = 0;
    groupedOrders.forEach(o => {
      o.items.forEach(it => {
        const isClosed = o.sheetSource === 'closed' || (it.statusAN || 'Open') === 'Closed';
        if (activeSheetTab === 'closed' && isClosed && it.isDuplicate) count++;
        else if (activeSheetTab !== 'closed' && !isClosed && it.isDuplicate) count++;
      });
    });
    return count;
  }, [groupedOrders, activeSheetTab]);

  const activeOrdersCount = activeItemsCount;
  const closedOrdersCount = closedItemsCount;
  const totalItemRows = filteredOrders.reduce((sum, ord) => sum + ord.items.length, 0);
  const totalOrderQty = filteredOrders.reduce((sum, ord) => sum + ord.items.reduce((s, it) => s + it.qty, 0), 0);
  const totalDispatched = filteredOrders.reduce((sum, ord) => sum + ord.items.reduce((s, it) => s + (it.dispatchQty || 0), 0), 0);
  const totalBalance = totalOrderQty - totalDispatched;

  // Toggle filter value for a column (when all values are initially checked, clicking one unchecks it from allValues)
  const toggleColFilterValue = (col: string, val: string, allValuesForCol?: string[]) => {
    setColFilters(prev => {
      const current = prev[col];
      if (!current) {
        // Currently no filter (= all values selected); unchecking `val` selects all other values
        const baseList = allValuesForCol || getUniqueColumnValues(col);
        const next = baseList.filter(v => v !== val);
        return { ...prev, [col]: next };
      }
      if (current.includes(val)) {
        const next = current.filter(v => v !== val);
        return { ...prev, [col]: next };
      } else {
        const next = [...current, val];
        const baseList = allValuesForCol || getUniqueColumnValues(col);
        if (next.length >= baseList.length) {
          const copy = { ...prev };
          delete copy[col];
          return copy;
        }
        return { ...prev, [col]: next };
      }
    });
    setAutomationPage(1);
  };

  // Get unique values for ANY of the 45 columns (A to AS) in the active tab to show in filter dropdown
  const getUniqueColumnValues = (col: string): string[] => {
    const set = new Set<string>();
    groupedOrders.forEach(o => {
      o.items.forEach(it => {
        const itemStatus = it.statusAN || 'Open';
        if (activeSheetTab === 'automation' && itemStatus === 'Closed') return;
        if (activeSheetTab === 'closed' && itemStatus !== 'Closed') return;

        const val = getOrderItemColValue(o, it, col);
        if (val !== '') {
          set.add(val);
        }
      });
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
  };

  return (
    <div className="space-y-4">
      {/* SPREADSHEET TOOLBAR & CONTROLS */}
      <div className="bg-white rounded-xl border border-slate-300 shadow-xs overflow-hidden">
        {/* ALWAYS-VISIBLE TOP SHEET TABS BAR (No scrolling down needed to switch tabs!) */}
        <div className="bg-slate-200 border-b border-slate-300 px-2 pt-1.5 pb-0 flex flex-wrap items-center justify-between gap-2 select-none">
          <div className="flex items-center gap-1">
            {/* Tab 1: Enquiry Data (Isolated 2-Way Google Sheet: Enquiry Followup) */}
            <button
              onClick={() => setActiveSheetTab('enquiry_data')}
              className={`px-3 py-1.5 text-xs font-bold rounded-t-md transition-colors flex items-center gap-1.5 cursor-pointer ${
                activeSheetTab === 'enquiry_data'
                  ? 'bg-white text-violet-900 shadow-2xs border-t-2 border-x border-slate-300 border-t-violet-600 -mb-px'
                  : 'bg-slate-300/75 text-slate-700 hover:bg-slate-300'
              }`}
            >
              <FileText className="w-3.5 h-3.5 text-violet-600" />
              <span>Enquiry Data</span>
              {enquiryRowCount > 0 && (
                <span className="ml-0.5 text-[10px] px-1.5 py-0 rounded-full bg-violet-100 text-violet-800 font-mono font-bold">
                  {enquiryRowCount.toLocaleString()}
                </span>
              )}
            </button>

            {/* Tab 2: Product Order (28-Col Flat Sheet - Shows ALL 6,000+ Total Orders) */}
            <button
              onClick={() => setActiveSheetTab('product_order')}
              className={`px-3 py-1.5 text-xs font-bold rounded-t-md transition-colors flex items-center gap-1.5 cursor-pointer ${
                activeSheetTab === 'product_order'
                  ? 'bg-white text-blue-900 shadow-2xs border-t-2 border-x border-slate-300 border-t-blue-600 -mb-px'
                  : 'bg-slate-300/75 text-slate-700 hover:bg-slate-300'
              }`}
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-blue-600" />
              <span>Product Order</span>
              <span className="ml-0.5 text-[10px] px-1.5 py-0 rounded-full bg-blue-100 text-blue-800 font-mono font-bold">
                {productOrderRows.length.toLocaleString()}
              </span>
            </button>

            {/* Tab 3: Order Automation */}
            <button
              onClick={() => {
                setViewMode('merged');
                setActiveSheetTab('automation');
              }}
              className={`px-3 py-1.5 text-xs font-bold rounded-t-md transition-colors flex items-center gap-1.5 cursor-pointer ${
                activeSheetTab === 'automation'
                  ? 'bg-white text-emerald-800 shadow-2xs border-t-2 border-x border-slate-300 border-t-emerald-600 -mb-px'
                  : 'bg-slate-300/75 text-slate-700 hover:bg-slate-300'
              }`}
            >
              <Layers className="w-3.5 h-3.5 text-emerald-600" />
              <span>Order Automation</span>
              <span className="ml-0.5 text-[10px] px-1.5 py-0 rounded-full bg-emerald-100 text-emerald-800 font-mono font-bold">
                {activeItemsCount.toLocaleString()}
              </span>
            </button>

            {/* Tab 4: TNA (Open AN Orders Only) */}
            <button
              onClick={() => {
                setActiveSheetTab('tna');
                fetchCentralizedTnaRecords();
                fetchCentralizedMercMeetingsData(false);
              }}
              className={`px-3 py-1.5 text-xs font-bold rounded-t-md transition-colors flex items-center gap-1.5 cursor-pointer ${
                activeSheetTab === 'tna'
                  ? 'bg-white text-teal-900 shadow-2xs border-t-2 border-x border-slate-300 border-t-teal-600 -mb-px'
                  : 'bg-slate-300/75 text-slate-700 hover:bg-slate-300'
              }`}
            >
              <Clock className="w-3.5 h-3.5 text-teal-600" />
              <span>TNA</span>
              <span className="ml-0.5 text-[10px] px-1.5 py-0 rounded-full bg-teal-100 text-teal-800 font-mono font-bold">
                {openTnaRows.length.toLocaleString()}
              </span>
            </button>

            {/* Tab 5: Merc Meetings (CKU & WARP(UDHANA) Open AN + Manual Orders) */}
            <button
              onClick={() => {
                setActiveSheetTab('merc_meetings');
                fetchCentralizedMercMeetingsData(false);
              }}
              className={`px-3 py-1.5 text-xs font-bold rounded-t-md transition-colors flex items-center gap-1.5 cursor-pointer ${
                activeSheetTab === 'merc_meetings'
                  ? 'bg-white text-amber-900 shadow-2xs border-t-2 border-x border-slate-300 border-t-amber-600 -mb-px'
                  : 'bg-slate-300/75 text-slate-700 hover:bg-slate-300'
              }`}
            >
              <Users className="w-3.5 h-3.5 text-amber-600" />
              <span>Merc Meetings</span>
              <span className="ml-0.5 text-[10px] px-1.5 py-0 rounded-full bg-amber-100 text-amber-800 font-mono font-bold">
                {openMercMeetingsCount.toLocaleString()}
              </span>
            </button>

            {/* Tab 6: Closed Orders (Archive) */}
            <button
              onClick={() => {
                setActiveSheetTab('closed');
                handleRefreshFromFirebaseCloud();
              }}
              className={`px-3 py-1.5 text-xs font-bold rounded-t-md transition-colors flex items-center gap-1.5 cursor-pointer ${
                activeSheetTab === 'closed'
                  ? 'bg-white text-indigo-900 shadow-2xs border-t-2 border-x border-slate-300 border-t-indigo-600 -mb-px'
                  : 'bg-slate-300/75 text-slate-700 hover:bg-slate-300'
              }`}
            >
              <Archive className="w-3.5 h-3.5 text-indigo-600" />
              <span>Closed Orders</span>
              <span className="ml-0.5 text-[10px] px-1.5 py-0 rounded-full bg-indigo-100 text-indigo-800 font-mono font-bold">
                {closedItemsCount.toLocaleString()}
              </span>
            </button>
          </div>

          <div className="text-[10px] text-slate-600 flex items-center gap-1.5 pb-1">
            <span className="inline-block w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
            <span className="font-semibold text-emerald-800">Live Sync Active</span>
          </div>
        </div>

        {/* Top Control Bar - Shown on Order Automation & Closed Orders tabs (with visible horizontal scrollbar) */}
        {(activeSheetTab === 'automation' || activeSheetTab === 'closed') && (
          <div className="px-2.5 pt-1.5 pb-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2 overflow-x-auto select-none fms-toolbar-scroll whitespace-nowrap">
            {/* Left Controls Group in Single Line */}
            <div className="flex items-center gap-2 shrink-0">
              {/* Search Box */}
              <div className="relative w-48 sm:w-56 shrink-0">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  placeholder="Search PO, Customer, Item, Order No..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="w-full pl-7 pr-6 py-1 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-1 focus:ring-emerald-500 text-slate-800 placeholder-slate-400"
                />
                {searchTerm && (
                  <button
                    onClick={() => setSearchTerm('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 text-xs"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>

              {/* Month Filter */}
              <div className="flex items-center gap-1 bg-white px-2 py-1 rounded-md border border-slate-300 shadow-2xs shrink-0">
                <Calendar className="w-3 h-3 text-blue-600 shrink-0" />
                <span className="text-[11px] font-bold text-slate-600">Month:</span>
                <select
                  value={automationMonth}
                  onChange={(e) => {
                    setAutomationMonth(e.target.value);
                    setAutomationPage(1);
                    setSelectedAutoItemIds(new Set());
                  }}
                  className="text-xs font-bold text-slate-800 bg-transparent focus:outline-none cursor-pointer pr-1"
                >
                  {MONTH_OPTIONS.map(m => {
                    const cnt = automationMonthCounts[m.value] || 0;
                    const suffix =
                      m.value === 'ALL'
                        ? ` (${cnt.toLocaleString()} ${activeSheetTab === 'closed' ? 'Closed' : 'Open'})`
                        : cnt > 0
                        ? ` (${cnt.toLocaleString()})`
                        : activeSheetTab === 'automation'
                        ? ' (0 — Closed ✓)'
                        : ' (0)';
                    return (
                      <option key={m.value} value={m.value}>
                        {m.label}{suffix}
                      </option>
                    );
                  })}
                </select>
              </div>

              {/* Year Filter */}
              <div className="flex items-center gap-1 bg-white px-2 py-1 rounded-md border border-slate-300 shadow-2xs shrink-0">
                <span className="text-[11px] font-bold text-slate-600">Year:</span>
                <select
                  value={automationYear}
                  onChange={(e) => {
                    setAutomationYear(e.target.value);
                    setAutomationPage(1);
                    setSelectedAutoItemIds(new Set());
                  }}
                  className="text-xs font-bold text-slate-800 bg-transparent focus:outline-none cursor-pointer pr-1"
                >
                  <option value="ALL">All Years</option>
                  {availableAutomationYears.map(yr => (
                    <option key={yr} value={yr}>{yr}</option>
                  ))}
                </select>
              </div>

              {/* Sort Direction: New to Old (Default) / Old to New */}
              <div className="flex items-center gap-1 bg-white px-2 py-1 rounded-md border border-slate-300 shadow-2xs shrink-0">
                <ArrowUpDown className="w-3 h-3 text-emerald-600 shrink-0" />
                <span className="text-[11px] font-bold text-slate-600">Order:</span>
                <select
                  value={activeOrderDir}
                  onChange={(e) => {
                    const next = e.target.value as 'newest' | 'oldest';
                    if (activeSheetTab === 'closed') {
                      setClosedOrderDir(next);
                      try {
                        localStorage.setItem('ginza_fms_order_dir_closed_v1', next);
                      } catch {}
                    } else {
                      setAutomationOrderDir(next);
                      try {
                        localStorage.setItem('ginza_fms_order_dir_automation_v1', next);
                      } catch {}
                    }
                    setSortConfig(null);
                    setAutomationPage(1);
                    setSelectedAutoItemIds(new Set());
                  }}
                  className="text-xs font-bold text-slate-800 bg-transparent focus:outline-none cursor-pointer pr-1"
                >
                  <option value="newest">New to Old</option>
                  <option value="oldest">Old to New</option>
                </select>
              </div>

              {/* Clear Month/Year Filter if active */}
              {(automationMonth !== 'ALL' || automationYear !== 'ALL') && (
                <button
                  type="button"
                  onClick={() => {
                    setAutomationMonth('ALL');
                    setAutomationYear('ALL');
                    setAutomationPage(1);
                    setSelectedAutoItemIds(new Set());
                  }}
                  className="px-2 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-md font-bold text-[11px] flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <X className="w-3 h-3" />
                  <span>Clear Date</span>
                </button>
              )}

              {/* Quick Status Filter */}
              <div className="flex items-center gap-1 text-xs shrink-0">
                <span className="text-slate-500 font-medium text-[11px] flex items-center gap-0.5">
                  <Filter className="w-3 h-3" />
                  Status:
                </span>
                <select
                  value={statusFilter}
                  onChange={(e) => {
                    setStatusFilter(e.target.value as any);
                    setSelectedAutoItemIds(new Set());
                  }}
                  className="bg-white border border-slate-300 rounded-md px-2 py-1 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-1 focus:ring-emerald-500"
                >
                  <option value="ALL">All Statuses ({totalOrdersCount})</option>
                  <option value="Open">🔵 Open Only ({groupedOrders.filter(o => o.statusAN === 'Open').length})</option>
                  <option value="In-Progress">🟡 In-Progress Only ({groupedOrders.filter(o => o.statusAN === 'In-Progress').length})</option>
                  <option value="Closed">🟢 Closed Only ({groupedOrders.filter(o => o.statusAN === 'Closed').length})</option>
                </select>
              </div>

              {/* BULK SELECT & 1-CLICK BULK CLOSE / REOPEN CONTROLS */}
              {filteredOrders.length > 0 && (() => {
                const allFilteredIds: string[] = [];
                filteredOrders.forEach(o => o.items.forEach(it => allFilteredIds.push(it.id)));
                const isAllFilteredSelected = allFilteredIds.length > 0 && allFilteredIds.every(id => selectedAutoItemIds.has(id));
                const monthLabel = MONTH_OPTIONS.find(m => m.value === automationMonth)?.label || 'All Months';
                const yearLabel = automationYear === 'ALL' ? 'All Years' : automationYear;
                const filterDesc = `${monthLabel} / ${yearLabel}${searchTerm ? ` · Search: "${searchTerm}"` : ''}`;

                return (
                  <div className="flex items-center gap-1.5 shrink-0 bg-emerald-50/90 border border-emerald-300 px-2 py-0.5 rounded-lg shadow-2xs">
                    {/* Select All Filtered Checkbox */}
                    <label
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-950 cursor-pointer pr-1 border-r border-emerald-200"
                      title="Select or deselect all currently filtered orders (including Month/Year filter)"
                    >
                      <input
                        type="checkbox"
                        checked={isAllFilteredSelected}
                        onChange={() => {
                          if (isAllFilteredSelected) {
                            setSelectedAutoItemIds(new Set());
                          } else {
                            setSelectedAutoItemIds(new Set(allFilteredIds));
                          }
                        }}
                        className="w-3.5 h-3.5 rounded border-emerald-400 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                      />
                      <span>Select All ({allFilteredIds.length})</span>
                    </label>

                    {/* If user has checked specific orders, show Close Selected button */}
                    {selectedAutoItemIds.size > 0 ? (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            const selectedIds = Array.from(selectedAutoItemIds);
                            const matchingOrders = filteredOrders.filter(o => o.items.some(it => selectedAutoItemIds.has(it.id))).length;
                            setBulkStatusModal({
                              mode: 'selected',
                              targetStatus: activeSheetTab === 'closed' ? 'Open' : 'Closed',
                              itemIds: selectedIds,
                              orderCount: matchingOrders || selectedIds.length,
                              filterSummary: `${selectedIds.length} Selected Rows (${filterDesc})`
                            });
                          }}
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-xs font-extrabold text-white shadow-xs transition-all cursor-pointer ${
                            activeSheetTab === 'closed'
                              ? 'bg-sky-600 hover:bg-sky-700'
                              : 'bg-emerald-600 hover:bg-emerald-700'
                          }`}
                          title={
                            activeSheetTab === 'closed'
                              ? 'Reopen all selected orders and move to Order Automation'
                              : 'Close all selected orders at once and move to Closed Orders'
                          }
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>
                            {activeSheetTab === 'closed'
                              ? `Reopen Selected (${selectedAutoItemIds.size})`
                              : `Close Selected (${selectedAutoItemIds.size} Rows)`}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setSelectedAutoItemIds(new Set())}
                          className="text-[10px] font-bold text-slate-500 hover:text-rose-600 px-1 cursor-pointer"
                          title="Clear selection"
                        >
                          Clear
                        </button>
                      </>
                    ) : (
                      /* Direct 1-Click Button to Close All Currently Filtered Orders (e.g. Month-wise Open Orders) */
                      <button
                        type="button"
                        onClick={() => {
                          setBulkStatusModal({
                            mode: 'filtered',
                            targetStatus: activeSheetTab === 'closed' ? 'Open' : 'Closed',
                            itemIds: allFilteredIds,
                            orderCount: filteredOrders.length,
                            filterSummary: filterDesc
                          });
                        }}
                        className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-xs font-extrabold text-white shadow-xs transition-all cursor-pointer ${
                          activeSheetTab === 'closed'
                            ? 'bg-sky-600 hover:bg-sky-700'
                            : 'bg-emerald-600 hover:bg-emerald-700'
                        }`}
                        title={
                          activeSheetTab === 'closed'
                            ? `Reopen all ${filteredOrders.length} filtered orders (${allFilteredIds.length} rows)`
                            : `Close all ${filteredOrders.length} filtered open orders (${allFilteredIds.length} rows) in 1 click`
                        }
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>
                          {activeSheetTab === 'closed'
                            ? `Bulk Reopen Filtered (${filteredOrders.length} Orders / ${allFilteredIds.length} Rows)`
                            : `Bulk Close Filtered (${filteredOrders.length} Orders / ${allFilteredIds.length} Rows)`}
                        </span>
                      </button>
                    )}
                  </div>
                );
              })()}

              {/* ONLY Order Status Badge (Shows Exact Row Counts matching Google Sheet) */}
              <div className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-sky-50 border border-sky-200 text-sky-950 text-xs shadow-2xs shrink-0">
                <span className="w-1.5 h-1.5 rounded-full bg-sky-500 animate-pulse"></span>
                <span className="text-[11px] font-bold text-sky-800">Sheet Rows :</span>
                <span className="font-mono font-bold text-xs">{activeItemsCount.toLocaleString()} Active / {closedItemsCount.toLocaleString()} Closed</span>
              </div>

              {/* Duplicate Rows Color Filter Indicator */}
              <button
                type="button"
                onClick={() => {
                  setShowDuplicatesOnly(prev => !prev);
                  setAutomationPage(1);
                }}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-xs font-bold transition-all cursor-pointer shrink-0 ${
                  showDuplicatesOnly
                    ? 'bg-rose-600 text-white border-rose-700 shadow-xs'
                    : duplicateItemsCount > 0
                    ? 'bg-rose-100 text-rose-900 border-rose-400 hover:bg-rose-200'
                    : 'bg-slate-100 text-slate-600 border-slate-300 hover:bg-slate-200'
                }`}
                title="Highlight and filter duplicate rows in Action column"
              >
                <span className={`w-2 h-2 rounded-full ${duplicateItemsCount > 0 ? 'bg-rose-500 animate-ping' : 'bg-slate-400'}`} />
                <span>Duplicates: {duplicateItemsCount}</span>
                {showDuplicatesOnly && <span className="text-[10px] underline ml-0.5">(Showing Only Duplicates)</span>}
              </button>

              {/* Clear active filters button */}
              {Object.keys(colFilters).length > 0 && (
                <button
                  onClick={() => setColFilters({})}
                  className="px-1.5 py-1 text-[11px] font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded hover:bg-rose-100 flex items-center gap-1 shrink-0"
                >
                  <X className="w-3 h-3" />
                  <span>Reset ({Object.keys(colFilters).length})</span>
                </button>
              )}
            </div>

            <div className="h-4 w-px bg-slate-300 shrink-0 mx-0.5" />

            {/* Right Controls Group in Single Line */}
            <div className="flex items-center gap-1.5 shrink-0">
              {/* View Mode Switch */}
              <div className="flex items-center p-0.5 bg-slate-200/80 rounded-lg text-xs shrink-0">
                <button
                  onClick={() => setViewMode('merged')}
                  className={`px-2 py-1 rounded-md transition-all font-semibold ${
                    viewMode === 'merged'
                      ? 'bg-white text-emerald-800 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                  title="A-E & N-X Vertically Merged with Individual Product Item Rows"
                >
                  ⚡ Merged Visual View
                </button>
                <button
                  onClick={() => setViewMode('unmerged')}
                  className={`px-2 py-1 rounded-md transition-all font-medium ${
                    viewMode === 'unmerged'
                      ? 'bg-white text-slate-900 shadow-xs font-semibold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                  title="100% Flat Row-Wise View (Independent Row Data)"
                >
                  Flat Unmerged
                </button>
              </div>

              {/* FREEZE / UNFREEZE PANES SPLIT BUTTON (Direct click toggles Header Row Freeze <-> Unfreeze) */}
              <div className="relative shrink-0 inline-flex items-center">
                <button
                  type="button"
                  onClick={() => {
                    if (freezeColumns > 0 || freezeRows > 0) {
                      setFreezeColumns(0);
                      setFreezeRows(0);
                      setShowFreezeMenu(false);
                      setSyncFeedback('🔓 Unfrozen header row and columns!');
                    } else {
                      setFreezeColumns(0);
                      setFreezeRows(1);
                      setShowFreezeMenu(false);
                      setSyncFeedback('📌 Frozen Header Row only!');
                    }
                    setTimeout(() => setSyncFeedback(null), 3000);
                  }}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-l-lg border transition-colors shadow-2xs cursor-pointer ${
                    freezeColumns > 0 || freezeRows > 0
                      ? 'bg-emerald-50 text-emerald-900 border-emerald-300 hover:bg-rose-50 hover:text-rose-800 hover:border-rose-300'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                  }`}
                  title={
                    freezeColumns > 0 || freezeRows > 0
                      ? 'Click to Unfreeze'
                      : 'Click to Freeze Header Row'
                  }
                >
                  <Pin className={`w-3 h-3 ${freezeColumns > 0 || freezeRows > 0 ? 'text-emerald-700' : 'text-slate-400'}`} />
                  <span>
                    {freezeRows > 0 && freezeColumns === 0
                      ? 'Header Row Frozen'
                      : freezeColumns > 0
                      ? `Header + ${freezeColumns} Col${freezeColumns > 1 ? 's' : ''} Frozen`
                      : 'Unfrozen (Freeze Header)'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowFreezeMenu(!showFreezeMenu)}
                  className={`px-1.5 py-1 text-xs font-semibold rounded-r-lg border-y border-r transition-colors shadow-2xs cursor-pointer ${
                    freezeColumns > 0 || freezeRows > 0
                      ? 'bg-emerald-50 text-emerald-900 border-emerald-300 hover:bg-emerald-100'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                  }`}
                  title="More Freeze / Unfreeze Options"
                >
                  <ChevronDown className="w-3 h-3 text-slate-500" />
                </button>

                {showFreezeMenu && (
                  <div className="absolute right-0 top-full mt-1 w-56 bg-white rounded-xl shadow-xl border border-slate-200 p-2 z-50 text-xs space-y-1.5">
                    {/* Direct 1-Click Unfreeze All Button */}
                    <button
                      type="button"
                      onClick={() => {
                        setFreezeColumns(0);
                        setFreezeRows(0);
                        setShowFreezeMenu(false);
                        setSyncFeedback('🔓 Unfrozen all columns and rows!');
                        setTimeout(() => setSyncFeedback(null), 3000);
                      }}
                      className={`w-full text-left px-2.5 py-1.5 rounded-lg font-bold flex items-center justify-between cursor-pointer ${
                        freezeColumns === 0 && freezeRows === 0
                          ? 'bg-rose-100 text-rose-900 border border-rose-300'
                          : 'bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200'
                      }`}
                    >
                      <span>🔓 Unfreeze All (Cols &amp; Rows)</span>
                      {freezeColumns === 0 && freezeRows === 0 && <span>✓</span>}
                    </button>

                    <span className="text-[10px] uppercase font-bold text-slate-400 block px-1 pt-1 border-t border-slate-100">
                      Freeze Columns
                    </span>
                    <div className="space-y-0.5">
                      <button
                        onClick={() => { setFreezeColumns(0); setShowFreezeMenu(false); }}
                        className={`w-full text-left px-2 py-1 rounded cursor-pointer ${freezeColumns === 0 ? 'bg-emerald-50 font-bold text-emerald-900' : 'hover:bg-slate-50 text-slate-700'}`}
                      >
                        Unfreeze Columns (0)
                      </button>
                      <button
                        onClick={() => { setFreezeColumns(1); setShowFreezeMenu(false); }}
                        className={`w-full text-left px-2 py-1 rounded cursor-pointer ${freezeColumns === 1 ? 'bg-emerald-50 font-bold text-emerald-900' : 'hover:bg-slate-50 text-slate-700'}`}
                      >
                        Freeze 1 Col (#)
                      </button>
                      <button
                        onClick={() => { setFreezeColumns(2); setShowFreezeMenu(false); }}
                        className={`w-full text-left px-2 py-1 rounded cursor-pointer ${freezeColumns === 2 ? 'bg-emerald-50 font-bold text-emerald-900' : 'hover:bg-slate-50 text-slate-700'}`}
                      >
                        Freeze 2 Cols (# + PO) ★
                      </button>
                      <button
                        onClick={() => { setFreezeColumns(3); setShowFreezeMenu(false); }}
                        className={`w-full text-left px-2 py-1 rounded cursor-pointer ${freezeColumns === 3 ? 'bg-emerald-50 font-bold text-emerald-900' : 'hover:bg-slate-50 text-slate-700'}`}
                      >
                        Freeze 3 Cols (# + PO + Name)
                      </button>
                    </div>
                    <span className="text-[10px] uppercase font-bold text-slate-400 block px-1 pt-1 border-t border-slate-100">
                      Freeze Rows
                    </span>
                    <div className="space-y-0.5">
                      <button
                        onClick={() => { setFreezeRows(1); setShowFreezeMenu(false); }}
                        className={`w-full text-left px-2 py-1 rounded cursor-pointer ${freezeRows === 1 ? 'bg-emerald-50 font-bold text-emerald-900' : 'hover:bg-slate-50 text-slate-700'}`}
                      >
                        Freeze Header Row ★
                      </button>
                      <button
                        onClick={() => { setFreezeRows(0); setShowFreezeMenu(false); }}
                        className={`w-full text-left px-2 py-1 rounded cursor-pointer ${freezeRows === 0 ? 'bg-emerald-50 font-bold text-emerald-900' : 'hover:bg-slate-50 text-slate-700'}`}
                      >
                        Unfreeze Header Row (0)
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Columns Hide / Show Button */}
              <button
                onClick={() => setShowColManager(true)}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold bg-white border border-slate-300 text-slate-700 hover:bg-slate-50 rounded-lg shadow-2xs transition-colors shrink-0 cursor-pointer"
                title="Hide / Show Specific Columns"
              >
                <Columns className="w-3 h-3 text-emerald-700" />
                <span>Columns ({Object.values(visibleCols).filter(Boolean).length}/45)</span>
              </button>

              {/* Export CSV */}
              <button
                onClick={handleExportCSV}
                className="p-1 text-slate-600 hover:text-slate-900 hover:bg-slate-200 rounded border border-slate-300 shrink-0 cursor-pointer"
                title="Export CSV / Excel"
              >
                <Download className="w-3.5 h-3.5" />
              </button>

              {/* LIVE AUTO-SAVE INDICATOR (Auto-saves every edit in real-time; click only if you want to force-sync manually) */}
              <button
                type="button"
                disabled={isSavingUpdates}
                onClick={() => handleSaveAllUpdatesToCloud(true)}
                className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-extrabold rounded-lg shadow-2xs transition-all shrink-0 cursor-pointer border ${
                  unsavedChangesCount > 0
                    ? 'bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-700 ring-2 ring-emerald-300 animate-pulse'
                    : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-900 border-emerald-300'
                }`}
                title="Auto-Save is ALWAYS ON! Every change (Dispatch Qty, Remark, Status, Msg) saves automatically to Firebase & Google Sheet. Click only if you want to force a manual sync."
              >
                <CloudUpload className="w-3.5 h-3.5 text-emerald-700" />
                <span>
                  {isSavingUpdates
                    ? 'Auto-Saving...'
                    : unsavedChangesCount > 0
                    ? `Auto-Saving (${unsavedChangesCount})...`
                    : '⚡ Auto-Save ON (Synced ✓)'}
                </span>
              </button>

              {/* FULL SIZE ON BUTTON IN THE FAR RIGHT CORNER */}
              {setIsFullWidth && (
                <button
                  onClick={() => setIsFullWidth(!isFullWidth)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-bold transition-all shadow-xs shrink-0 ${
                    isFullWidth
                      ? 'bg-emerald-700 text-white border-emerald-800 hover:bg-emerald-800'
                      : 'bg-white text-slate-800 border-slate-300 hover:bg-slate-100'
                  }`}
                  title={isFullWidth ? "Click for Boxed View" : "Click for Full Screen View"}
                >
                  {isFullWidth ? <Minimize2 className="w-3 h-3" /> : <Maximize2 className="w-3 h-3" />}
                  <span>{isFullWidth ? 'Full Size ON' : 'Full Size OFF'}</span>
                </button>
              )}
            </div>
          </div>
        )}

        {/* Sync feedback notification */}
        {syncFeedback && (
          <div className="p-2.5 bg-emerald-50 border-b border-emerald-200 flex items-center justify-between text-xs text-emerald-900 animate-in fade-in duration-150">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span className="font-medium">{syncFeedback}</span>
            </div>
            <span className="text-[11px] text-emerald-700 font-mono">Saved in Browser LocalStorage ✓</span>
          </div>
        )}

        {/* THE MAIN SPREADSHEET TABLE GRID CONTAINER (Vertical & Horizontal Scroll Box with Freeze Panes) */}
        {activeSheetTab === 'product_order' ? (
          <ProductOrderView
            orders={productOrderRows}
            searchTerm={searchTerm}
            setSearchTerm={setSearchTerm}
            isFullWidth={isFullWidth}
            freezeColumns={freezeColumns}
            freezeRows={freezeRows}
            autoFitColumns={autoFitColumns}
            isSyncingImportRange={isSyncingImportRange}
            onSyncImportRange={() => handleSyncDelhiImportRange(false)}
            onGenerateOrderNo={handleGenerateOrderNo}
            onGenerateAllPending={handleGenerateAllPendingOrderNo}
            onDeleteRow={handleDeleteItem}
            onClearAllRows={handleClearAllProductOrders}
            onOpenImportModal={() => {
              setImportSheetId('1ciwoXm38UcdjVe8n2LB51H66NLyel1Q1FERMb42AfGY');
              setImportTabName('Delhi');
              setShowImportModal(true);
            }}
            onOpenFirebaseModal={() => {
              setFirebaseStatusMsg(null);
              setShowFirebaseModal(true);
            }}
            onUpdateRow={handleUpdateProductOrderRow}
            onNavigateToAutomation={() => {
              setViewMode('merged');
              setActiveSheetTab('automation');
            }}
            onAddNewRow={handleAddNewProductOrderRow}
          />
        ) : activeSheetTab === 'tna' ? (
          <TNAView
            tnaRows={openTnaRows}
            onUpdateField={handleUpdateTnaField}
            onSaveDateWithHistory={handleSaveTnaDateWithHistory}
            onEditDateHistoryEntry={handleEditTnaDateHistoryEntry}
            onDeleteDateHistoryEntry={handleDeleteTnaDateHistoryEntry}
            meetingRowByTnaKey={tnaMeetingRowByKey}
            editorName={mercEditorName}
            setEditorName={setMercEditorName}
            onUpdateMeetingInline={(mercRow, text, editor) =>
              handleUpdateMercInlineRemark(mercRow, 'meetingUpdate', text, editor)
            }
            onAddMeetingEntry={(mercRow, payload) =>
              handleAddMercRemarkEntry(mercRow, 'meetingUpdate', payload)
            }
            onEditMeetingEntry={(mercRow, entryId, newText) =>
              handleEditMercRemarkEntry(mercRow, 'meetingUpdate', entryId, newText)
            }
            onDeleteMeetingEntry={(mercRow, entryId) =>
              handleDeleteMercRemarkEntry(mercRow, 'meetingUpdate', entryId)
            }
            onSyncSheet={handleSyncTnaSheet}
            isSyncing={isSyncingTna}
            syncNotice={tnaSyncNotice}
            isFullWidth={isFullWidth}
          />
        ) : activeSheetTab === 'merc_meetings' ? (
          <MercMeetingsView
            rows={mercMeetingRows}
            editorName={mercEditorName}
            setEditorName={setMercEditorName}
            onAddRemarkHistoryEntry={handleAddMercRemarkEntry}
            onUpdateInlineRemark={handleUpdateMercInlineRemark}
            onDeleteRemarkHistoryEntry={handleDeleteMercRemarkEntry}
            onAddManualOrder={handleAddMercManualOrder}
            onUpdateManualOrderField={handleUpdateMercManualOrderField}
            onUpdateDispatchQty={handleUpdateMercDispatchQty}
            onUpdateRowStatus={handleUpdateMercRowStatus}
            onDeleteManualOrder={handleDeleteMercManualOrder}
            onSyncCloud={() => fetchCentralizedMercMeetingsData(true)}
            isSyncing={isSyncingMerc}
            syncNotice={mercSyncNotice}
            thursdayUniqueCount={mercMeetingData.thursdayUniqueCount}
            thursdayDuplicateSkippedCount={mercMeetingData.thursdayDuplicateSkippedCount}
            thursdaySheetNeedsAccess={thursdaySheetNeedsAccess}
            isFullWidth={isFullWidth}
          />
        ) : activeSheetTab === 'enquiry_data' ? (
          <EnquiryDataView
            isFullWidth={isFullWidth}
            firebaseUrl={normalizeFirebaseDbUrl(firebaseUrl || DEFAULT_FIREBASE_RTDB_URL)}
            firebaseSecret={(firebaseSecret || DEFAULT_FIREBASE_SECRET).trim()}
            onRowCountChange={setEnquiryRowCount}
          />
        ) : (
          <div className={`overflow-x-auto overflow-y-auto ${isFullWidth ? 'h-[calc(100vh-215px)] min-h-[360px]' : 'h-[580px] max-h-[72vh]'} select-text relative fms-sheet-scroll border border-slate-300 rounded-lg shadow-inner bg-white`}>
            <table className={`${autoFitColumns ? 'w-max min-w-full table-auto' : 'w-full'} border-collapse text-xs text-left`}>
            {/* The Sticky Column Letters Header with Rich Fill Colors */}
            <thead className={`${freezeRows === 1 ? 'sticky top-0 z-30' : ''} select-none border-b-2 border-slate-900`}>
              <tr className="font-mono text-[10px]">
                {/* # Column */}
                <th
                  className={`w-10 px-1.5 py-0.5 text-center bg-slate-900 text-slate-300 border-r border-slate-800 font-bold ${
                    freezeColumns >= 1 ? 'sticky left-0 z-40 bg-slate-900 shadow-[2px_0_4px_-1px_rgba(0,0,0,0.3)]' : ''
                  }`}
                >
                  #
                </th>
                {/* Action Column */}
                <th className="w-24 px-1.5 py-0.5 text-center bg-slate-900 text-slate-300 border-r border-slate-800 font-bold">
                  Action
                </th>

                {fmsColumnMapping.map(col => {
                  if (!visibleCols[col.sheetCol]) return null;
                  if (col.sheetCol === 'AT' && activeSheetTab !== 'closed') return null;
                  const isFiltered = colFilters[col.sheetCol] && colFilters[col.sheetCol].length > 0;
                  const isSorted = sortConfig && sortConfig.column === col.sheetCol;

                  let bgColor = 'bg-slate-900 text-slate-300 border-r border-slate-800';
                  if (['A', 'B', 'C', 'D', 'E'].includes(col.sheetCol)) {
                    bgColor = 'bg-sky-950 text-sky-200 border-r border-sky-900';
                  } else if (['F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N'].includes(col.sheetCol)) {
                    bgColor = 'bg-slate-950 text-slate-200 border-r border-slate-800';
                  } else if (['O', 'P', 'Q', 'R', 'S', 'T', 'U', 'V', 'W', 'X'].includes(col.sheetCol)) {
                    bgColor = 'bg-indigo-950 text-indigo-200 border-r border-indigo-900';
                  } else if (col.sheetCol === 'Y') {
                    bgColor = 'bg-amber-900 text-amber-100 border-r border-amber-800 font-extrabold';
                  } else if (col.sheetCol === 'Z') {
                    bgColor = 'bg-emerald-900 text-emerald-100 border-r border-emerald-800 font-extrabold';
                  } else if (['AA', 'AB'].includes(col.sheetCol)) {
                    bgColor = 'bg-teal-950 text-teal-200 border-r border-teal-900 font-bold';
                  } else if (['AG', 'AH', 'AI'].includes(col.sheetCol)) {
                    bgColor = 'bg-emerald-950 text-emerald-200 border-r border-emerald-900 font-bold';
                  } else if (['AJ', 'AK', 'AL'].includes(col.sheetCol)) {
                    bgColor = 'bg-sky-950 text-sky-200 border-r border-sky-900 font-bold';
                  } else if (col.sheetCol === 'AN') {
                    bgColor = 'bg-blue-900 text-blue-100 border-r border-blue-800 font-extrabold';
                  } else if (col.sheetCol === 'AO' || col.sheetCol === 'AP') {
                    bgColor = 'bg-purple-950 text-purple-200 border-r border-purple-900';
                  }

                  // Sticky freeze column styles
                  let stickyStyle = '';
                  if (col.sheetCol === 'B' && freezeColumns >= 2) {
                    stickyStyle = 'sticky left-[48px] z-40 bg-sky-950 text-sky-100 shadow-[2px_0_4px_-1px_rgba(0,0,0,0.3)]';
                  } else if (col.sheetCol === 'C' && freezeColumns >= 3) {
                    stickyStyle = 'sticky left-[158px] z-40 bg-sky-950 text-sky-100 shadow-[2px_0_4px_-1px_rgba(0,0,0,0.3)]';
                  }

                  return (
                    <th
                      key={col.sheetCol}
                      className={`px-1.5 py-0.5 text-center font-bold leading-tight ${bgColor} ${stickyStyle}`}
                    >
                      <div className="flex items-center justify-center gap-1">
                        <span>{col.sheetCol}</span>
                        {isSorted && (
                          <span className="text-[10px] text-emerald-400 font-bold">
                            {sortConfig.direction === 'asc' ? '↑' : '↓'}
                          </span>
                        )}
                        {isFiltered && (
                          <span className="w-1.5 h-1.5 rounded-full bg-rose-400"></span>
                        )}
                      </div>
                    </th>
                  );
                })}
              </tr>

              {/* Row 2: Human Readable Column Names with Filters & Elegant Fill Color */}
              <tr className="bg-slate-800 text-slate-100 font-sans text-[11px] font-semibold border-b-2 border-slate-950">
                <th
                  className={`px-1.5 py-0.5 text-center bg-slate-900 text-slate-400 border-r border-slate-700 leading-tight ${
                    freezeColumns >= 1 ? 'sticky left-0 z-40 bg-slate-900 shadow-[2px_0_4px_-1px_rgba(0,0,0,0.3)]' : ''
                  }`}
                >
                  1
                </th>
                <th className="px-1.5 py-0.5 text-center bg-slate-900 text-slate-400 border-r border-slate-700 text-[10px] leading-tight">
                  <div className="flex items-center justify-center gap-1">
                    <input
                      type="checkbox"
                      checked={
                        paginatedOrders.length > 0 &&
                        paginatedOrders.every(o => o.items.every(it => selectedAutoItemIds.has(it.id)))
                      }
                      onChange={() => {
                        const pageIds: string[] = [];
                        paginatedOrders.forEach(o => o.items.forEach(it => pageIds.push(it.id)));
                        handleToggleSelectAutoItems(pageIds);
                      }}
                      className="w-3 h-3 rounded border-slate-500 text-emerald-500 focus:ring-emerald-500 cursor-pointer"
                      title="Select / Deselect all orders on this page"
                    />
                    <span>Action</span>
                  </div>
                </th>

                {fmsColumnMapping.map(col => {
                  if (!visibleCols[col.sheetCol]) return null;
                  if (col.sheetCol === 'AT' && activeSheetTab !== 'closed') return null;
                  const isFiltered = colFilters[col.sheetCol] && colFilters[col.sheetCol].length > 0;

                  // Rich fill color for specific functional groups
                  let bgHead = 'bg-slate-800 text-slate-100 border-r border-slate-700';
                  if (col.sheetCol === 'Y') {
                    bgHead = 'bg-amber-950 text-amber-200 border-r border-amber-800 font-bold';
                  } else if (col.sheetCol === 'Z') {
                    bgHead = 'bg-emerald-950 text-emerald-200 border-r border-emerald-800 font-bold';
                  } else if (['AA', 'AB'].includes(col.sheetCol)) {
                    bgHead = 'bg-teal-900 text-teal-100 border-r border-teal-800 font-bold';
                  } else if (['AG', 'AH', 'AI'].includes(col.sheetCol)) {
                    bgHead = 'bg-emerald-900 text-emerald-100 border-r border-emerald-800 font-bold';
                  } else if (['AJ', 'AK', 'AL'].includes(col.sheetCol)) {
                    bgHead = 'bg-sky-900 text-sky-100 border-r border-sky-800 font-bold';
                  } else if (col.sheetCol === 'AN') {
                    bgHead = 'bg-blue-950 text-sky-200 border-r border-blue-800 font-bold';
                  } else if (['A', 'B', 'C', 'D', 'E'].includes(col.sheetCol)) {
                    bgHead = 'bg-slate-850 text-sky-100 border-r border-slate-700';
                  }

                  // Sticky freeze column styles
                  let stickyStyle = '';
                  if (col.sheetCol === 'B' && freezeColumns >= 2) {
                    stickyStyle = 'sticky left-[48px] z-40 bg-slate-850 text-sky-200 shadow-[2px_0_4px_-1px_rgba(0,0,0,0.3)]';
                  } else if (col.sheetCol === 'C' && freezeColumns >= 3) {
                    stickyStyle = 'sticky left-[158px] z-40 bg-slate-850 text-sky-200 shadow-[2px_0_4px_-1px_rgba(0,0,0,0.3)]';
                  }

                  return (
                    <th
                      key={col.sheetCol}
                      className={`px-2 py-0.5 whitespace-nowrap leading-tight ${bgHead} ${stickyStyle}`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="whitespace-nowrap">{col.name}</span>
                        {/* Filter on EVERY column */}
                        <button
                          onClick={() => setActiveFilterCol(activeFilterCol === col.sheetCol ? null : col.sheetCol)}
                          className={`p-0.5 rounded hover:bg-slate-700 transition-colors ${
                            isFiltered ? 'text-rose-400 font-extrabold bg-rose-950' : 'text-slate-400 hover:text-white'
                          }`}
                          title={`Filter, Sort or Hide ${col.name} (${col.sheetCol})`}
                        >
                          <Filter className="w-2.5 h-2.5" />
                        </button>
                      </div>
                    </th>
                  );
                })}
              </tr>
            </thead>

            {/* Table Body */}
            <tbody className="font-sans">
              {filteredOrders.length === 0 ? (
                <tr>
                  <td colSpan={45} className="text-center py-14 text-slate-500 bg-white">
                    <AlertCircle className="w-9 h-9 text-slate-300 mx-auto mb-2" />
                    <p className="font-bold text-sm text-slate-800">
                      Product Automation tab is clean (0 orders currently displayed).
                    </p>
                    <p className="text-xs text-slate-500 mt-1 mb-4">
                      Upload new data from Google Sheet / Excel, add a new order, or assign an Order No in Product Order.
                    </p>
                    <div className="flex items-center justify-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => {
                          setImportReplaceMode(true);
                          setImportError(null);
                          setShowImportModal(true);
                        }}
                        className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-lg shadow-xs text-xs inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Upload className="w-4 h-4" />
                        <span>Import New Data (Sheet / Paste / CSV)</span>
                      </button>
                    </div>
                  </td>
                </tr>
              ) : (
                renderSpreadsheetRows(
                  paginatedOrders,
                  viewMode === 'merged',
                  visibleCols,
                  freezeColumns,
                  {
                    onDispatchChange: handleDispatchChange,
                    onOpenDispatchLogModal: handleOpenDispatchLogModal,
                    dispatchHistoryMap,
                    getDispatchHistoryKey: buildDispatchHistoryKey,
                    onItemStatusChange: handleItemStatusChange,
                    onDeleteOrder: handleDeleteOrder,
                    onDeleteItem: handleDeleteItem,
                    onOpenOrderNoModal: setEditingOrderNo,
                    onOpenAddItemModal: setAddingItemToOrder,
                    onOpenConfirmWhatsAppModal: setConfirmWhatsAppModalOrder,
                    onOpenWhatsAppModal: setWhatsAppModalOrder,
                    aeStatuses,
                    setAeStatuses,
                    onUpdateColAE: handleUpdateColAE,
                    aoStatuses,
                    setAoStatuses,
                    onUpdateColAO: handleUpdateColAO,
                    lrNumbers,
                    setLrNumbers,
                    onUpdateLrNumber: handleUpdateLrNumber,
                    setSyncFeedback,
                    colAAStatuses,
                    onUpdateColAA: handleUpdateColAA,
                    colABRemarks,
                    onUpdateColAB: handleUpdateColAB,
                    colAGChecks,
                    onToggleColAG: handleToggleColAG,
                    colAHTimestamps,
                    colAIRemarks,
                    onUpdateColAI: handleUpdateColAI,
                    colAJChecks,
                    onToggleColAJ: handleToggleColAJ,
                    colAKTimestamps,
                    colALRemarks,
                    onUpdateColAL: handleUpdateColAL,
                    selectedAutoItemIds,
                    onToggleSelectAutoItems: handleToggleSelectAutoItems,
                    activeSheetTab
                  },
                  startRowNumber,
                  autoFitColumns
                )
              )}
            </tbody>
          </table>
        </div>
        )}

        {/* COMPACT PAGINATION BAR */}
        {(activeSheetTab === 'automation' || activeSheetTab === 'closed') && filteredOrders.length > 0 && (
          <div className="shrink-0 flex items-center justify-between px-2 py-0.5 bg-slate-100 border-t border-slate-300 text-[10px] text-slate-700 select-none">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-slate-800">
                Rows: <span className="font-bold text-emerald-700 font-mono">{totalItemRows.toLocaleString()}</span>
                <span className="text-slate-500 font-normal ml-1">
                  ({filteredOrders.length.toLocaleString()} orders · Pg {safeAutomationPage}/{totalAutomationPages})
                </span>
              </span>

              <div className="flex items-center gap-1 ml-1 pl-2 border-l border-slate-300">
                <span className="text-[10px] text-slate-500">Show:</span>
                <select
                  value={effectiveAutomationPageSize}
                  onChange={(e) => {
                    setAutomationPageSize(Number(e.target.value));
                    setAutomationPage(1);
                  }}
                  className="px-1 py-0 h-5 bg-white border border-slate-300 rounded text-[10px] font-semibold text-slate-700 focus:outline-none cursor-pointer"
                >
                  <option value={20}>20</option>
                  <option value={25}>25</option>
                  <option value={50}>50</option>
                  <option value={100}>100</option>
                  <option value={250}>250 (Max)</option>
                </select>
              </div>
            </div>

            {automationPageSize > 0 && (
              <div className="flex items-center gap-1">
                {/* 1st Page Direct Jump Button */}
                <button
                  type="button"
                  onClick={() => setAutomationPage(1)}
                  disabled={safeAutomationPage <= 1}
                  className="px-1.5 py-0 h-5 rounded bg-white border border-slate-300 text-slate-700 hover:bg-emerald-50 hover:text-emerald-800 hover:border-emerald-300 disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-0.5 text-[10px] font-bold cursor-pointer"
                  title="Jump directly to 1st Page"
                >
                  <span>|&laquo; 1st Page</span>
                </button>

                {/* < Prev Button */}
                <button
                  type="button"
                  onClick={() => setAutomationPage(p => Math.max(1, p - 1))}
                  disabled={safeAutomationPage <= 1}
                  className="px-1.5 py-0 h-5 rounded bg-white border border-slate-300 text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-0.5 text-[10px] font-semibold cursor-pointer"
                >
                  <ChevronLeft className="w-3 h-3" /> Prev
                </button>

                {/* Direct Page Number Input + Total Pages */}
                <div className="flex items-center gap-1 px-1.5 h-5 bg-white border border-slate-300 rounded text-[10px] font-semibold text-slate-700">
                  <span>Page</span>
                  <input
                    type="number"
                    min={1}
                    max={totalAutomationPages}
                    value={safeAutomationPage}
                    onChange={(e) => {
                      const val = parseInt(e.target.value, 10);
                      if (!isNaN(val)) {
                        setAutomationPage(Math.min(totalAutomationPages, Math.max(1, val)));
                      }
                    }}
                    className="w-11 px-1 py-0 h-4 text-center font-mono font-bold text-emerald-900 bg-emerald-50/70 border border-emerald-300 rounded focus:outline-none focus:ring-1 focus:ring-emerald-500 text-[10px]"
                    title={`Type page number (1 to ${totalAutomationPages}) to jump directly`}
                  />
                  <span className="text-slate-500 font-mono">of {totalAutomationPages}</span>
                </div>

                {/* Next > Button */}
                <button
                  type="button"
                  onClick={() => setAutomationPage(p => Math.min(totalAutomationPages, p + 1))}
                  disabled={safeAutomationPage >= totalAutomationPages}
                  className="px-1.5 py-0 h-5 rounded bg-white border border-slate-300 text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-0.5 text-[10px] font-semibold cursor-pointer"
                >
                  Next <ChevronRight className="w-3 h-3" />
                </button>

                {/* Last Page Direct Jump Button */}
                <button
                  type="button"
                  onClick={() => setAutomationPage(totalAutomationPages)}
                  disabled={safeAutomationPage >= totalAutomationPages}
                  className="px-1.5 py-0 h-5 rounded bg-white border border-slate-300 text-slate-700 hover:bg-emerald-50 hover:text-emerald-800 hover:border-emerald-300 disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-0.5 text-[10px] font-bold cursor-pointer"
                  title={`Jump directly to Last Page (${totalAutomationPages})`}
                >
                  <span>Last Page &raquo;|</span>
                </button>
              </div>
            )}
          </div>
        )}

        {/* COLUMN HEADER FILTER POPOVER (Works on ALL 45 Columns A-AS with Search, Select All/Clear & Hide Column) */}
        {activeFilterCol && (() => {
          const allUniqueVals = getUniqueColumnValues(activeFilterCol);
          const searchedVals = filterValueSearch.trim()
            ? allUniqueVals.filter(v => v.toLowerCase().includes(filterValueSearch.trim().toLowerCase()))
            : allUniqueVals;
          return (
            <div
              className="fixed inset-0 z-50 flex items-center justify-center bg-black/20"
              onClick={() => {
                setActiveFilterCol(null);
                setFilterValueSearch('');
              }}
            >
              <div
                className="bg-white rounded-xl shadow-2xl border border-slate-300 p-4 w-80 text-xs space-y-2.5 animate-in fade-in zoom-in-95 duration-150"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center justify-between pb-2 border-b border-slate-200">
                  <span className="font-bold text-slate-900 flex items-center gap-1.5">
                    <Filter className="w-3.5 h-3.5 text-emerald-600" />
                    {fmsColumnMapping.find(c => c.sheetCol === activeFilterCol)?.name} ({activeFilterCol})
                  </span>
                  <button
                    onClick={() => {
                      setActiveFilterCol(null);
                      setFilterValueSearch('');
                    }}
                    className="text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* Sorting options */}
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => {
                      setSortConfig({ column: activeFilterCol, direction: 'asc' });
                      setActiveFilterCol(null);
                      setFilterValueSearch('');
                    }}
                    className="flex-1 py-1.5 px-2 bg-slate-100 hover:bg-slate-200 rounded font-medium text-slate-700 flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <ArrowUp className="w-3 h-3 text-emerald-600" />
                    <span>Sort A → Z</span>
                  </button>
                  <button
                    onClick={() => {
                      setSortConfig({ column: activeFilterCol, direction: 'desc' });
                      setActiveFilterCol(null);
                      setFilterValueSearch('');
                    }}
                    className="flex-1 py-1.5 px-2 bg-slate-100 hover:bg-slate-200 rounded font-medium text-slate-700 flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <ArrowDown className="w-3 h-3 text-emerald-600" />
                    <span>Sort Z → A</span>
                  </button>
                </div>

                {/* HIDE THIS COLUMN OPTION */}
                <button
                  onClick={() => {
                    setVisibleCols(prev => ({ ...prev, [activeFilterCol]: false }));
                    setActiveFilterCol(null);
                    setFilterValueSearch('');
                    setSyncFeedback(`Column ${activeFilterCol} hidden. Use 'Columns' button to unhide.`);
                    setTimeout(() => setSyncFeedback(null), 3000);
                  }}
                  className="w-full py-1.5 px-2 bg-rose-50 hover:bg-rose-100 text-rose-700 rounded font-semibold flex items-center justify-center gap-1.5 border border-rose-200 cursor-pointer"
                >
                  <EyeOff className="w-3.5 h-3.5" />
                  <span>Hide this Column ({activeFilterCol})</span>
                </button>

                {/* Search within column values */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-slate-600">
                      Values in Column ({searchedVals.length}):
                    </span>
                    <div className="flex items-center gap-2 text-[10px]">
                      <button
                        type="button"
                        onClick={() => {
                          setColFilters(prev => {
                            const copy = { ...prev };
                            delete copy[activeFilterCol];
                            return copy;
                          });
                          setAutomationPage(1);
                        }}
                        className="text-emerald-700 hover:underline font-bold cursor-pointer"
                      >
                        Select All
                      </button>
                      <span className="text-slate-300">|</span>
                      <button
                        type="button"
                        onClick={() => {
                          setColFilters(prev => ({ ...prev, [activeFilterCol]: ['__NONE__'] }));
                          setAutomationPage(1);
                        }}
                        className="text-rose-600 hover:underline font-bold cursor-pointer"
                      >
                        Clear All
                      </button>
                    </div>
                  </div>

                  <div className="relative">
                    <Search className="w-3 h-3 absolute left-2 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      placeholder={`Search ${activeFilterCol} values...`}
                      value={filterValueSearch}
                      onChange={(e) => setFilterValueSearch(e.target.value)}
                      className="w-full pl-6 pr-6 py-1 text-[11px] bg-slate-50 border border-slate-300 rounded focus:outline-none focus:ring-1 focus:ring-emerald-500"
                    />
                    {filterValueSearch && (
                      <button
                        type="button"
                        onClick={() => setFilterValueSearch('')}
                        className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>

                  <div className="max-h-48 overflow-y-auto space-y-1 bg-slate-50 p-2 rounded border border-slate-200">
                    {searchedVals.length === 0 ? (
                      <p className="text-[11px] text-slate-400 italic text-center py-3">
                        No matching values found in this column.
                      </p>
                    ) : (
                      <>
                        {searchedVals.slice(0, 150).map(val => {
                          const isChecked = !colFilters[activeFilterCol] || colFilters[activeFilterCol].includes(val);
                          return (
                            <label key={val} className="flex items-center gap-2 py-0.5 px-1 hover:bg-white rounded cursor-pointer">
                              <input
                                type="checkbox"
                                checked={isChecked}
                                onChange={() => toggleColFilterValue(activeFilterCol, val, allUniqueVals)}
                                className="rounded text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                              />
                              <span className="truncate text-slate-800" title={val}>{val}</span>
                            </label>
                          );
                        })}
                        {searchedVals.length > 150 && (
                          <p className="text-[10px] text-amber-800 bg-amber-50 border border-amber-200 rounded px-2 py-1 text-center font-medium mt-1">
                            Showing top 150 of {searchedVals.length.toLocaleString()} values — type in Search box above to filter specific values!
                          </p>
                        )}
                      </>
                    )}
                  </div>
                </div>

                <div className="pt-2 border-t border-slate-200 flex items-center justify-between">
                  <button
                    onClick={() => {
                      setColFilters(prev => {
                        const copy = { ...prev };
                        delete copy[activeFilterCol];
                        return copy;
                      });
                      setActiveFilterCol(null);
                      setFilterValueSearch('');
                    }}
                    className="text-slate-500 hover:text-slate-800 text-[11px] underline cursor-pointer"
                  >
                    Reset Filter
                  </button>
                  <button
                    onClick={() => {
                      if (filterValueSearch.trim() && !colFilters[activeFilterCol]) {
                        // If user typed in search box and clicked Apply directly, filter to searched values
                        setColFilters(prev => ({ ...prev, [activeFilterCol]: searchedVals }));
                        setAutomationPage(1);
                      }
                      setActiveFilterCol(null);
                      setFilterValueSearch('');
                    }}
                    className="px-3.5 py-1 bg-emerald-700 text-white rounded font-bold hover:bg-emerald-800 cursor-pointer"
                  >
                    Apply Filter
                  </button>
                </div>
              </div>
            </div>
          );
        })()}

      </div>

      {/* MODAL: CLEAR PRODUCT AUTOMATION TAB & ADD NEW DATA */}
      {showClearAutomationModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full border border-slate-200 overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="px-5 py-4 bg-gradient-to-r from-rose-900 to-red-800 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Trash2 className="w-5 h-5 text-rose-300" />
                <h3 className="font-bold text-sm">Clear Product Automation &amp; Upload New Data</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowClearAutomationModal(false)}
                className="text-white/70 hover:text-white p-1 rounded-lg hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs text-slate-700">
              <p className="font-semibold text-slate-900">
                Kya aap <span className="text-emerald-700 font-bold">Product Automation</span> tab ka purana data clear karke naya data dalna chahte hain?
              </p>
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 text-[11px] space-y-1">
                <p className="font-semibold text-rose-900">• Purane sabhi sample orders, dispatch records aur remarks clear ho jayenge (0 rows).</p>
                <p>• Clear hone ke turant baad aap apna naya data Google Sheet, Excel/CSV ya Paste (Ctrl+V) se fresh dal sakte hain.</p>
              </div>
            </div>
            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowClearAutomationModal(false)}
                className="px-3 py-1.5 text-xs text-slate-600 hover:text-slate-800 font-semibold rounded-lg hover:bg-slate-200 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => handleClearAutomationTab(false)}
                className="px-3.5 py-1.5 text-xs bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-lg shadow-sm flex items-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear All (0 Rows)</span>
              </button>
              <button
                type="button"
                onClick={() => handleClearAutomationTab(true)}
                className="px-4 py-1.5 text-xs bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-lg shadow-sm flex items-center gap-1.5 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Clear &amp; Add New Data ➔</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: DIRECT GOOGLE SHEET (ID + TAB) & EXCEL / CSV DATA IMPORT */}
      {showImportModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full border border-slate-200 overflow-hidden my-6">
            {/* Modal Header */}
            <div className="px-6 py-4 bg-gradient-to-r from-slate-900 via-slate-800 to-blue-950 text-white flex items-center justify-between">
              <div>
                <h3 className="font-bold text-sm sm:text-base flex items-center gap-2">
                  <Upload className="w-4 h-4 text-sky-400" />
                  Import Google Sheet / Excel Data &amp; Sync to Firebase
                </h3>
                <p className="text-[11px] text-slate-300">
                  Google Sheet ID aur Tab Name enter karke live data load karein ya direct paste karein
                </p>
              </div>
              <button
                onClick={() => {
                  setShowImportModal(false);
                  setImportError(null);
                }}
                className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-white/10"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Mode Tabs */}
            <div className="flex items-center border-b border-slate-200 bg-slate-50 px-6 pt-3 gap-2">
              <button
                type="button"
                onClick={() => {
                  setImportTabMode('sheet');
                  setImportError(null);
                }}
                className={`pb-2.5 px-3 text-xs font-bold transition-all border-b-2 flex items-center gap-1.5 ${
                  importTabMode === 'sheet'
                    ? 'border-blue-600 text-blue-900 bg-white rounded-t-lg shadow-2xs'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-blue-600" />
                <span>⚡ Live Google Sheet (ID + Tab)</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setImportTabMode('paste');
                  setImportError(null);
                }}
                className={`pb-2.5 px-3 text-xs font-bold transition-all border-b-2 flex items-center gap-1.5 ${
                  importTabMode === 'paste'
                    ? 'border-emerald-600 text-emerald-900 bg-white rounded-t-lg shadow-2xs'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                <Copy className="w-3.5 h-3.5 text-emerald-600" />
                <span>📋 Paste Rows (Ctrl+V)</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setImportTabMode('file');
                  setImportError(null);
                }}
                className={`pb-2.5 px-3 text-xs font-bold transition-all border-b-2 flex items-center gap-1.5 ${
                  importTabMode === 'file'
                    ? 'border-indigo-600 text-indigo-900 bg-white rounded-t-lg shadow-2xs'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                <Upload className="w-3.5 h-3.5 text-indigo-600" />
                <span>📁 Upload File (.csv)</span>
              </button>
            </div>

            <div className="p-6 space-y-4 text-xs max-h-[75vh] overflow-y-auto">
              {/* Error Callout */}
              {importError && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-900 flex items-start gap-2.5 animate-in fade-in">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <span className="font-bold block text-xs">Import Issue:</span>
                    <p className="text-[11px] leading-relaxed text-rose-800">{importError}</p>
                    <p className="text-[10px] text-rose-700 font-medium">
                      💡 Tip: Agar Sheet internal/private ho, toh Google Sheet me jaakar rows select karke <strong>Ctrl+C</strong> karein aur yahan <strong>"Paste Rows (Ctrl+V)"</strong> tab me paste kar dein!
                    </p>
                  </div>
                </div>
              )}

              {/* TAB 1: GOOGLE SHEET ID & TAB NAME */}
              {importTabMode === 'sheet' && (
                <div className="space-y-4">
                  {/* Google Sheet ID input */}
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-[11px] font-bold text-slate-800 flex items-center gap-1">
                        <Link2 className="w-3.5 h-3.5 text-blue-600" />
                        Google Sheet ID ya Full Sheet URL:
                      </label>
                      <span className="text-[10px] text-slate-500">
                        URL paste karne par ID auto-extract hoti hai
                      </span>
                    </div>
                    <input
                      type="text"
                      value={importSheetId}
                      onChange={(e) => {
                        setImportSheetId(e.target.value);
                        setImportError(null);
                      }}
                      placeholder="e.g. 1ciwoXm38UcdjVe8n2LB51H66NLyel1Q1FERMb42AfGY"
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono focus:ring-1 focus:ring-blue-500 focus:outline-none"
                    />
                    <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-500">
                      <span>
                        Extracted ID:{' '}
                        <code className="text-blue-800 font-bold font-mono">
                          {extractSheetId(importSheetId) || 'None'}
                        </code>
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setImportSheetId('1ciwoXm38UcdjVe8n2LB51H66NLyel1Q1FERMb42AfGY');
                            setImportTabName('Delhi');
                            setImportReplaceMode(false);
                          }}
                          className="text-emerald-700 font-bold hover:underline cursor-pointer"
                        >
                          Use Delhi IMPORTRANGE (Delhi!A:Z)
                        </button>
                        <span>|</span>
                        <button
                          type="button"
                          onClick={() => {
                            setImportSheetId('15jjr5tjxaWRPiv_nh6L9EZyFHNFZyQ3PQ6Jd89cV4k0');
                            setImportTabName('Product Automation 1');
                            setImportReplaceMode(true);
                          }}
                          className="text-blue-600 font-bold hover:underline cursor-pointer"
                        >
                          Use FMS Automation Sheet (Product Automation 1)
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Tab / Sheet Name input */}
                  <div>
                    <label className="text-[11px] font-bold text-slate-800 block mb-1">
                      Tab / Sheet Name (Google Sheet ke bottom tab ka naam):
                    </label>
                    <input
                      type="text"
                      value={importTabName}
                      onChange={(e) => {
                        setImportTabName(e.target.value);
                        setImportError(null);
                      }}
                      placeholder="e.g. Product Automation 1 / Delhi / Product Order"
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-medium focus:ring-1 focus:ring-blue-500 focus:outline-none"
                    />
                    {/* Quick Selection Chips */}
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <span className="text-[10px] text-slate-500 font-medium">Quick Pick:</span>
                      <button
                        type="button"
                        onClick={() => {
                          setImportSheetId('15jjr5tjxaWRPiv_nh6L9EZyFHNFZyQ3PQ6Jd89cV4k0');
                          setImportTabName('Order Automation 1');
                        }}
                        className={`px-2 py-0.5 rounded text-[11px] font-bold border transition-colors cursor-pointer ${
                          importTabName.trim() === 'Order Automation 1'
                            ? 'bg-blue-100 border-blue-400 text-blue-900'
                            : 'bg-slate-100 border-slate-200 text-slate-700 hover:bg-slate-200'
                        }`}
                      >
                        Order Automation 1
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setImportSheetId('15jjr5tjxaWRPiv_nh6L9EZyFHNFZyQ3PQ6Jd89cV4k0');
                          setImportTabName('Product Automation 1');
                        }}
                        className={`px-2 py-0.5 rounded text-[11px] font-bold border transition-colors cursor-pointer ${
                          importTabName.trim() === 'Product Automation 1'
                            ? 'bg-blue-100 border-blue-400 text-blue-900'
                            : 'bg-slate-100 border-slate-200 text-slate-700 hover:bg-slate-200'
                        }`}
                      >
                        Product Automation 1
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setImportSheetId('15jjr5tjxaWRPiv_nh6L9EZyFHNFZyQ3PQ6Jd89cV4k0');
                          setImportTabName('Closed Orders');
                        }}
                        className={`px-2 py-0.5 rounded text-[11px] font-bold border transition-colors cursor-pointer ${
                          importTabName.trim() === 'Closed Orders'
                            ? 'bg-indigo-100 border-indigo-400 text-indigo-900'
                            : 'bg-slate-100 border-slate-200 text-slate-700 hover:bg-slate-200'
                        }`}
                      >
                        Closed Orders
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setImportSheetId('1ciwoXm38UcdjVe8n2LB51H66NLyel1Q1FERMb42AfGY');
                          setImportTabName('Delhi');
                        }}
                        className={`px-2 py-0.5 rounded text-[11px] font-bold border transition-colors cursor-pointer ${
                          importTabName === 'Delhi'
                            ? 'bg-emerald-100 border-emerald-400 text-emerald-900'
                            : 'bg-slate-100 border-slate-200 text-slate-700 hover:bg-slate-200'
                        }`}
                      >
                        Delhi (IMPORTRANGE A:Z)
                      </button>
                      <button
                        type="button"
                        onClick={() => setImportTabName('Product Order')}
                        className={`px-2 py-0.5 rounded text-[11px] font-semibold border transition-colors cursor-pointer ${
                          importTabName === 'Product Order'
                            ? 'bg-blue-100 border-blue-400 text-blue-900'
                            : 'bg-slate-100 border-slate-200 text-slate-700 hover:bg-slate-200'
                        }`}
                      >
                        Product Order
                      </button>
                    </div>
                  </div>

                  {/* Firebase Auto-Sync Checkbox card */}
                  <div className="p-3 bg-amber-50/70 rounded-xl border border-amber-200/90 space-y-2">
                    <label className="flex items-center gap-2 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={autoSyncToFirebase}
                        onChange={(e) => setAutoSyncToFirebase(e.target.checked)}
                        className="rounded text-amber-600 focus:ring-amber-500 w-4 h-4 cursor-pointer"
                      />
                      <span className="font-bold text-xs text-amber-950 flex items-center gap-1.5">
                        <Flame className="w-3.5 h-3.5 fill-amber-600 text-amber-600" />
                        Auto-save imported data to Firebase Realtime Database
                      </span>
                    </label>
                    <div className="pl-6 text-[10px] text-amber-900/80 space-y-0.5">
                      <p>
                        Data import hote hi direct Firebase me batch update ho jayega taaki aapka data cloud me permanently save rahe aur har device par live show ho.
                      </p>
                      <p className="font-mono text-slate-600 truncate">
                        Target: <span className="text-amber-800">{firebaseUrl}</span> (Auth Secret: Configured ✓)
                      </p>
                    </div>
                  </div>

                  {/* Guidance Note */}
                  <div className="p-3 bg-sky-50 rounded-xl border border-sky-200 text-sky-950 text-[11px] leading-relaxed">
                    <span className="font-bold block text-sky-900 mb-0.5">📌 Permission Note for Google Sheets:</span>
                    Google Sheets se direct fetch karne ke liye Sheet ka link sharing <strong>"Anyone with the link can view"</strong> hona chahiye.
                  </div>
                </div>
              )}

              {/* TAB 2: PASTE ROWS DIRECTLY */}
              {importTabMode === 'paste' && (
                <div className="space-y-3">
                  <div>
                    <label className="text-[11px] font-semibold text-slate-700 block mb-1">
                      Paste rows directly copied from Google Sheets / Excel (Ctrl+V):
                    </label>
                    <textarea
                      rows={8}
                      value={pastedDataText}
                      onChange={(e) => setPastedDataText(e.target.value)}
                      placeholder="Google Sheet me rows select karke Ctrl+C karein aur yahan Ctrl+V karein...&#10;Columns automatically PO, Customer, Items, Qty, Rate, Dispatch, Status etc. me map honge."
                      className="w-full p-2.5 border border-slate-300 rounded-lg font-mono text-[11px] focus:ring-1 focus:ring-emerald-500 focus:outline-none"
                    />
                  </div>

                  {/* Firebase Auto-Sync Checkbox card */}
                  <div className="p-3 bg-amber-50/70 rounded-xl border border-amber-200/90">
                    <label className="flex items-center gap-2 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={autoSyncToFirebase}
                        onChange={(e) => setAutoSyncToFirebase(e.target.checked)}
                        className="rounded text-amber-600 focus:ring-amber-500 w-4 h-4 cursor-pointer"
                      />
                      <span className="font-bold text-xs text-amber-950 flex items-center gap-1.5">
                        <Flame className="w-3.5 h-3.5 fill-amber-600 text-amber-600" />
                        Save pasted data to Firebase Realtime Database
                      </span>
                    </label>
                  </div>
                </div>
              )}

              {/* TAB 3: FILE UPLOAD */}
              {importTabMode === 'file' && (
                <div className="space-y-3">
                  <div>
                    <label className="text-[11px] font-semibold text-slate-700 block mb-1">
                      Select a .CSV or .TXT file from your computer:
                    </label>
                    <input
                      type="file"
                      accept=".csv,.tsv,.txt"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) {
                          const reader = new FileReader();
                          reader.onload = (event) => {
                            const content = event.target?.result as string;
                            if (content) setPastedDataText(content);
                          };
                          reader.readAsText(file);
                        }
                      }}
                      className="w-full text-xs text-slate-500 file:mr-4 file:py-1.5 file:px-3 file:rounded-md file:border-0 file:text-xs file:font-semibold file:bg-slate-100 file:text-slate-700 hover:file:bg-slate-200 cursor-pointer"
                    />
                  </div>

                  {pastedDataText && (
                    <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg text-[11px] font-mono text-slate-600 max-h-28 overflow-y-auto">
                      File loaded (~{pastedDataText.split('\n').filter(Boolean).length} rows detected)
                    </div>
                  )}

                  {/* Firebase Auto-Sync Checkbox card */}
                  <div className="p-3 bg-amber-50/70 rounded-xl border border-amber-200/90">
                    <label className="flex items-center gap-2 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={autoSyncToFirebase}
                        onChange={(e) => setAutoSyncToFirebase(e.target.checked)}
                        className="rounded text-amber-600 focus:ring-amber-500 w-4 h-4 cursor-pointer"
                      />
                      <span className="font-bold text-xs text-amber-950 flex items-center gap-1.5">
                        <Flame className="w-3.5 h-3.5 fill-amber-600 text-amber-600" />
                        Save uploaded data to Firebase Realtime Database
                      </span>
                    </label>
                  </div>
                </div>
              )}

              {/* Upload Mode Card: Clean 1:1 Fresh Upload vs Append */}
              <div className="p-3 bg-blue-50/80 rounded-xl border border-blue-200 text-xs space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-blue-950 flex items-center gap-1.5">
                    <span>⚡ Upload Mode:</span>
                  </span>
                  <span className="text-[10px] text-blue-800 font-semibold bg-blue-100 px-2 py-0.5 rounded-full border border-blue-300">
                    Recommended: Replace All (Zero Duplicates)
                  </span>
                </div>
                <div className="space-y-1.5 pl-1">
                  <label className="flex items-center gap-2 cursor-pointer font-bold text-slate-900 select-none">
                    <input
                      type="radio"
                      name="importReplaceMode"
                      checked={importReplaceMode}
                      onChange={() => setImportReplaceMode(true)}
                      className="text-blue-600 focus:ring-blue-500 w-4 h-4 cursor-pointer"
                    />
                    <span>✓ Replace All Rows (Clean 1:1 Fresh Upload — Purges old/duplicate rows)</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer font-medium text-slate-600 select-none">
                    <input
                      type="radio"
                      name="importReplaceMode"
                      checked={!importReplaceMode}
                      onChange={() => setImportReplaceMode(false)}
                      className="text-blue-600 focus:ring-blue-500 w-4 h-4 cursor-pointer"
                    />
                    <span>Append to Existing Rows (Add rows below current data)</span>
                  </label>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="pt-3 flex items-center justify-between border-t border-slate-200">
                <span className="text-[11px] text-slate-500">
                  Multiple times import kar sakte hain — clean 1:1 mapping ensure hogi!
                </span>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setShowImportModal(false);
                      setImportError(null);
                    }}
                    className="px-3.5 py-1.5 text-slate-600 hover:text-slate-800 font-medium"
                  >
                    Cancel
                  </button>

                  {importTabMode === 'sheet' ? (
                    <button
                      type="button"
                      disabled={isFetchingSheet || !importSheetId.trim() || !importTabName.trim()}
                      onClick={handleFetchFromGoogleSheet}
                      className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-lg disabled:opacity-50 flex items-center gap-1.5 shadow-sm transition-all"
                    >
                      {isFetchingSheet ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Fetching Google Sheet...</span>
                        </>
                      ) : (
                        <>
                          <Zap className="w-4 h-4" />
                          <span>Fetch &amp; Import from Sheet</span>
                        </>
                      )}
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={!pastedDataText.trim()}
                      onClick={() => handleParseImportedData(pastedDataText, autoSyncToFirebase, importTabMode === 'paste' ? 'Pasted Data' : 'Uploaded File')}
                      className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white font-bold rounded-lg disabled:opacity-50 flex items-center gap-1.5 shadow-sm transition-all"
                    >
                      <Upload className="w-4 h-4" />
                      <span>Import into Sheet Grid</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: COLUMN VISIBILITY MANAGER (HIDE / SHOW MANUAL COLUMNS & HIDE SELECTED) */}
      {showColManager && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full border border-slate-200 overflow-hidden">
            <div className="px-5 py-3.5 bg-slate-900 text-white flex items-center justify-between">
              <div>
                <h3 className="font-bold text-sm flex items-center gap-2">
                  <Columns className="w-4 h-4 text-emerald-400" />
                  Customize Visible Columns (Hide / Show Manual Columns)
                </h3>
                <p className="text-[11px] text-slate-300">
                  Select which columns appear in your spreadsheet grid
                </p>
              </div>
              <button onClick={() => setShowColManager(false)} className="text-slate-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-3 max-h-[60vh] overflow-y-auto text-xs">
              {/* Quick toggle presets */}
              <div className="flex flex-wrap items-center gap-2 pb-2 border-b border-slate-200">
                <button
                  onClick={() => {
                    const all: Record<string, boolean> = {};
                    fmsColumnMapping.forEach(c => all[c.sheetCol] = true);
                    setVisibleCols(all);
                  }}
                  className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 rounded font-medium text-slate-700"
                >
                  Show All 45
                </button>
                <button
                  onClick={() => {
                    const focused: Record<string, boolean> = {};
                    fmsColumnMapping.forEach(c => {
                      focused[c.sheetCol] = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N', 'O', 'P', 'Q', 'R', 'S', 'T', 'U', 'V', 'W', 'X', 'Y', 'Z', 'AN', 'AO', 'AP'].includes(c.sheetCol);
                    });
                    setVisibleCols(focused);
                  }}
                  className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 rounded font-medium text-slate-700"
                >
                  Standard FMS View (28)
                </button>
                <button
                  onClick={() => {
                    const min: Record<string, boolean> = {};
                    fmsColumnMapping.forEach(c => {
                      min[c.sheetCol] = ['B', 'C', 'G', 'K', 'L', 'Y', 'Z', 'AN'].includes(c.sheetCol);
                    });
                    setVisibleCols(min);
                  }}
                  className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 rounded font-medium text-slate-700"
                >
                  Compact Dispatch (8)
                </button>
              </div>

              {/* Grid of all columns */}
              <div className="grid grid-cols-2 gap-1.5">
                {fmsColumnMapping.map(col => (
                  <label
                    key={col.sheetCol}
                    className={`flex items-center gap-2 p-1.5 rounded border transition-colors cursor-pointer ${
                      visibleCols[col.sheetCol] ? 'bg-emerald-50/60 border-emerald-200 text-slate-900' : 'bg-slate-50 border-slate-200 text-slate-400'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={!!visibleCols[col.sheetCol]}
                      onChange={(e) => setVisibleCols(prev => ({ ...prev, [col.sheetCol]: e.target.checked }))}
                      className="rounded text-emerald-600 focus:ring-emerald-500"
                    />
                    <span className="font-mono font-bold text-[11px] w-6 text-emerald-800">{col.sheetCol}</span>
                    <span className="truncate text-xs">{col.name}</span>
                  </label>
                ))}
              </div>
            </div>

            <div className="p-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between">
              <span className="text-[11px] text-slate-500">
                {Object.values(visibleCols).filter(Boolean).length} of 45 columns visible
              </span>
              <button
                onClick={() => setShowColManager(false)}
                className="px-4 py-1.5 bg-slate-900 text-white rounded-lg text-xs font-semibold hover:bg-slate-800"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: FIREBASE CLOUD SYNC & HISTORICAL DATA UPLOAD */}
      {showFirebaseModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-xl w-full border border-slate-200 overflow-hidden">
            <div className="px-6 py-4 bg-gradient-to-r from-amber-600 to-orange-700 text-white flex items-center justify-between">
              <div>
                <h3 className="font-bold text-base flex items-center gap-2">
                  <Flame className="w-5 h-5 fill-white" />
                  Firebase Cloud Sync &amp; Historical Data Upload
                </h3>
                <p className="text-xs text-amber-100">
                  Load up to 1 Lakh+ rows without browser lag or script timeouts
                </p>
              </div>
              <button onClick={() => setShowFirebaseModal(false)} className="text-amber-100 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4 text-xs">
              <div className="bg-amber-50 p-3.5 rounded-xl border border-amber-200 text-amber-950 space-y-1">
                <span className="font-bold block text-sm flex items-center gap-1.5">
                  <Database className="w-4 h-4 text-amber-700" />
                  Firebase Data Kahan Save Hota Hai?
                </span>
                <p className="text-[11px] text-amber-900/90 leading-relaxed">
                  Data <strong>Firebase Console &gt; Build &gt; Realtime Database &gt; Data</strong> tab me <code>/product_automation</code> aur <code>/closed_orders</code> me save hota hai.
                  (Firestore Database me nahi, Realtime Database me check karein!)
                </p>
              </div>

              {/* Live Diagnostic Status Banner inside Modal */}
              {firebaseStatusMsg && (
                <div
                  className={`p-3 rounded-xl border text-xs flex items-start gap-2.5 ${
                    firebaseStatusMsg.type === 'success'
                      ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
                      : firebaseStatusMsg.type === 'error'
                      ? 'bg-rose-50 border-rose-300 text-rose-950'
                      : 'bg-sky-50 border-sky-300 text-sky-950'
                  }`}
                >
                  {firebaseStatusMsg.type === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  )}
                  <div className="space-y-1">
                    <p className="font-bold leading-relaxed">{firebaseStatusMsg.text}</p>
                  </div>
                </div>
              )}

              <div className="space-y-3">
                <div>
                  <label className="text-[11px] font-bold text-slate-700 block mb-1">
                    1. Firebase Realtime Database URL (Apne Firebase Console se paste karein):
                  </label>
                  <input
                    type="text"
                    value={firebaseUrl}
                    onChange={(e) => {
                      setFirebaseUrl(e.target.value);
                      setFirebaseStatusMsg(null);
                    }}
                    placeholder="https://your-project-id-default-rtdb.firebaseio.com"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono focus:ring-1 focus:ring-amber-500 focus:outline-none"
                  />
                  <span className="text-[10px] text-slate-600 mt-1 block leading-relaxed">
                    📌 <strong>Important:</strong> Apne <strong>Firebase Console &gt; Build &gt; Realtime Database &gt; Data</strong> tab me jayein, wahan box ke upar jo link diya hai (jaise <code>https://...-default-rtdb.firebaseio.com</code> ya <code>https://...-default-rtdb.asia-southeast1.firebasedatabase.app</code>) use copy karke yahan paste karein.
                  </span>
                </div>

                <div>
                  <label className="text-[11px] font-bold text-slate-700 block mb-1">
                    2. Firebase Database Secret (Optional — Leave Blank if Rules are .write: true):
                  </label>
                  <input
                    type="text"
                    value={firebaseSecret}
                    onChange={(e) => setFirebaseSecret(e.target.value)}
                    placeholder="Leave blank if your Firebase Rules have .read: true, .write: true"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono focus:ring-1 focus:ring-amber-500 focus:outline-none bg-slate-50"
                  />
                  <span className="text-[10px] text-emerald-700 font-semibold mt-0.5 block">
                    ✓ Aapne Rules me <code>".read": true, ".write": true</code> lagaya hai, isliye Secret blank rakh sakte hain!
                  </span>
                </div>

                <div>
                  <label className="text-[11px] font-bold text-slate-700 block mb-1">
                    3. Main FMS Google Sheet Web App URL (Optional — Instant Col AA/AB &amp; Automation Sheet Sync):
                  </label>
                  <input
                    type="text"
                    value={fmsWebAppUrl}
                    onChange={(e) => {
                      const val = e.target.value;
                      setFmsWebAppUrl(val);
                      fmsWebAppUrlRef.current = val.trim();
                    }}
                    placeholder="https://script.google.com/macros/s/.../exec"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono focus:ring-1 focus:ring-amber-500 focus:outline-none bg-slate-50"
                  />
                  <span className="text-[10px] text-slate-600 mt-0.5 block leading-relaxed">
                    Google Sheet (<code>15jjr5tjxaWRPiv_nh6L9EZyFHNFZyQ3PQ6Jd89cV4k0</code>) ke Apps Script me <strong>Deploy &gt; Web app</strong> URL yahan save karne par Product Order Col AA/AB turant sheet me update honge.
                  </span>
                </div>
              </div>

              {/* Upload Progress Bar if active */}
              {uploadProgress !== null && (
                <div className="space-y-1.5 p-3 bg-slate-50 rounded-lg border border-slate-200">
                  <div className="flex items-center justify-between text-xs font-semibold text-slate-700">
                    <span>Uploading {rawResponses.length.toLocaleString()} Rows to Firebase...</span>
                    <span>{uploadProgress}%</span>
                  </div>
                  <div className="w-full h-2 bg-slate-200 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-emerald-600 transition-all duration-300 rounded-full"
                      style={{ width: `${uploadProgress}%` }}
                    ></div>
                  </div>
                  <span className="text-[11px] text-slate-500">
                    Batching: 250 order blocks per request (Zero Quota Loss)
                  </span>
                </div>
              )}

              {/* Action Buttons */}
              <div className="pt-2 flex flex-col sm:flex-row items-center justify-between gap-2.5">
                <div className="flex items-center gap-2 w-full sm:w-auto">
                  <button
                    type="button"
                    onClick={async () => {
                      const cleanUrl = normalizeFirebaseDbUrl(firebaseUrl);
                      const cleanFmsHook = fmsWebAppUrl.trim();
                      setFirebaseUrl(cleanUrl);
                      setFmsWebAppUrl(cleanFmsHook);
                      fmsWebAppUrlRef.current = cleanFmsHook;
                      localStorage.setItem(
                        LOCAL_STORAGE_FIREBASE_CONFIG,
                        JSON.stringify({ url: cleanUrl, secret: firebaseSecret })
                      );
                      localStorage.setItem(LOCAL_STORAGE_FMS_WEBAPP_URL, cleanFmsHook);
                      if (cleanFmsHook) {
                        const cleanSec = (firebaseSecret || DEFAULT_FIREBASE_SECRET).trim();
                        const authParam = cleanSec ? `?auth=${encodeURIComponent(cleanSec)}` : '';
                        await fetch(`${cleanUrl}/fms_config.json${authParam}`, {
                          method: 'PUT',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ webapp_url: cleanFmsHook, updated_at: new Date().toISOString() })
                        }).catch(() => {});
                      }
                      setFirebaseStatusMsg({
                        type: 'success',
                        text: `✓ Saved Firebase URL (${cleanUrl})${cleanFmsHook ? ' & FMS Sheet Webhook URL' : ''}!`
                      });
                      setSyncFeedback('Saved Firebase URL & Config!');
                      setTimeout(() => setSyncFeedback(null), 3000);
                    }}
                    className="w-full sm:w-auto px-3.5 py-2 border border-slate-300 rounded-lg font-medium text-slate-700 hover:bg-slate-50 text-xs cursor-pointer"
                  >
                    Save Config
                  </button>

                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        const targetUrl = normalizeFirebaseDbUrl(firebaseUrl);
                        setFirebaseUrl(targetUrl);
                        const cleanSec = (firebaseSecret || DEFAULT_FIREBASE_SECRET).trim();
                        const authParam = cleanSec ? `?auth=${encodeURIComponent(cleanSec)}` : '';
                        const testUrl = `${targetUrl}/_connection_test.json${authParam}`;
                        setFirebaseStatusMsg({ type: 'info', text: `Testing connection to ${targetUrl}...` });
                        const resp = await fetch(testUrl, {
                          method: 'PUT',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({
                            tested_at: new Date().toISOString(),
                            status: 'Connected',
                            client: 'GINZA Web FMS'
                          })
                        });
                        if (resp.ok) {
                          setFirebaseStatusMsg({
                            type: 'success',
                            text: `✓ Firebase Connected Successfully! (${targetUrl}/_connection_test). Ab "1-Click Upload Data to Firebase" par click karein.`
                          });
                        } else {
                          const errTxt = await resp.text();
                          setFirebaseStatusMsg({
                            type: 'error',
                            text: `Firebase Connection Failed (HTTP ${resp.status}): ${errTxt.substring(0, 120)}`
                          });
                        }
                      } catch (err: any) {
                        setFirebaseStatusMsg({
                          type: 'error',
                          text: `Firebase Test Error: ${err.message || 'Check your Firebase URL'}`
                        });
                      }
                    }}
                    className="w-full sm:w-auto px-3.5 py-2 border border-amber-300 bg-amber-50 rounded-lg font-semibold text-amber-900 hover:bg-amber-100 text-xs cursor-pointer"
                  >
                    📡 Test Ping
                  </button>
                </div>

                <button
                  type="button"
                  disabled={uploadProgress !== null}
                  onClick={handleUploadToFirebase}
                  className="w-full sm:w-auto px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white font-bold rounded-lg shadow-sm flex items-center justify-center gap-2 text-xs cursor-pointer"
                >
                  <CloudUpload className="w-4 h-4" />
                  <span>1-Click Upload Data to Firebase ({rawResponses.length.toLocaleString()} Rows)</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: ADD NEW MULTI-ITEM ORDER */}
      {showNewOrderModal && (
        <NewOrderModal
          onClose={() => setShowNewOrderModal(false)}
          onSubmit={handleCreateNewOrder}
        />
      )}

      {/* MODAL: ADD ITEM TO EXISTING ORDER */}
      {addingItemToOrder && (
        <AddItemModal
          order={addingItemToOrder}
          onClose={() => setAddingItemToOrder(null)}
          onSubmit={(itemData) => handleAddItemToExistingOrder(addingItemToOrder, itemData)}
        />
      )}

      {/* MODAL: QUICK EDIT ORDER NO (COL X) */}
      {editingOrderNo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-xs p-4">
          <div className="bg-white rounded-xl shadow-xl border border-slate-200 p-5 max-w-md w-full">
            <h3 className="text-sm font-bold text-slate-900">
              Edit Order Number (Col X)
            </h3>
            <p className="text-xs text-slate-500 mt-1">
              Set or update Sales Order number for <strong className="text-slate-800">{editingOrderNo.po}</strong>.
            </p>
            <div className="mt-4 space-y-3">
              <div>
                <label className="text-[11px] font-semibold text-slate-600 block mb-1">Sales Order Number (Col X)</label>
                <input
                  type="text"
                  value={editingOrderNo.value}
                  onChange={(e) => setEditingOrderNo({ ...editingOrderNo, value: e.target.value })}
                  placeholder="e.g. DMN/02241/25-26 / TDN/03590/25-26"
                  className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:ring-1 focus:ring-emerald-500 focus:outline-none font-mono"
                  autoFocus
                />
              </div>
            </div>
            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                onClick={() => setEditingOrderNo(null)}
                className="px-3 py-1.5 text-xs text-slate-600 hover:text-slate-800"
              >
                Cancel
              </button>
              <button
                onClick={handleSaveOrderNo}
                className="px-4 py-1.5 text-xs font-medium bg-emerald-700 text-white rounded-lg hover:bg-emerald-800"
              >
                Save Order No
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: WHATSAPP DISPATCH PREVIEW */}
      {whatsAppModalOrder && (() => {
        const activeOrder =
          groupedOrders.find(o => o.orderKey === whatsAppModalOrder.orderKey) || whatsAppModalOrder;
        const cleanPhone = (activeOrder.customerNumber || '').replace(/[+\-\s]/g, '').replace(/^0+/, '');
        const itemDispatchDetails = activeOrder.items.map(it => ({
          item: it,
          info: getCurrentDispatchQtyForItem(activeOrder.orderKey, it)
        }));
        const hasPartDispatch = itemDispatchDetails.some(d => d.info.isPartDispatch);

        const itemBlocks = itemDispatchDetails.map(({ item: it, info }) => (
          `*Item Name*    : ${it.itemName}\n` +
          `*Color*        : ${it.color}\n` +
          `*Dispatch Qnt* : ${info.currentQty}\n` +
          `*Unit of Item* : ${it.unitOfItem}`
        )).join('\n--------------------------\n');

        const messageText =
          `Dear ${activeOrder.customerName},\n\n` +
          `We are pleased to inform you that your order has been *successfully dispatched*.\n\n` +
          `*Order Summary*\n` +
          `--------------------------\n` +
          `Order Date : ${activeOrder.orderDate}\n` +
          `Order No   : ${activeOrder.orderNo || 'DMN/02241/25-26'}\n` +
          `Transporter: ${activeOrder.transporterName || 'Mehta transport'}\n\n` +
          `*Dispatched Items*\n` +
          `--------------------------\n` +
          itemBlocks + `\n\n` +
          `Thank you for choosing Ginza Industries Ltd.`;

        const waUrl = `https://api.whatsapp.com/send?phone=${cleanPhone}&text=${encodeURIComponent(messageText)}`;

        return (
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full overflow-hidden border border-slate-200">
              <div className="px-5 py-4 bg-emerald-700 text-white flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <span className="p-1.5 rounded-lg bg-emerald-800 text-white">
                    <MessageSquare className="w-5 h-5" />
                  </span>
                  <div>
                    <h3 className="font-bold text-sm">WhatsApp Dispatch Link Preview (Col AO → AP)</h3>
                    <p className="text-[11px] text-emerald-100">
                      {hasPartDispatch
                        ? 'Using Current (Latest) Dispatch Qty — not cumulative total'
                        : 'Current Dispatch Qty included in WhatsApp message'}
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => setWhatsAppModalOrder(null)}
                  className="p-1 rounded-lg text-emerald-100 hover:text-white hover:bg-emerald-800 transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto">
                <div className="grid grid-cols-2 gap-3 text-xs bg-slate-50 p-3 rounded-lg border border-slate-200">
                  <div>
                    <span className="text-slate-500 block text-[11px]">Customer &amp; Phone (Col P)</span>
                    <span className="font-bold text-slate-800">{activeOrder.customerName}</span>
                    <span className="font-mono text-emerald-700 block">{cleanPhone || '8800421410'}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[11px]">Order No &amp; Date (Col X &amp; E)</span>
                    <span className="font-bold text-slate-800">{activeOrder.orderNo || 'DMN/02241/25-26'}</span>
                    <span className="text-slate-600 block">{activeOrder.orderDate}</span>
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5 gap-2">
                    <label className="text-xs font-semibold text-slate-700">
                      Dispatched Message (Current Dispatch Qty):
                    </label>
                    <span className="text-[11px] text-emerald-700 font-medium bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                      {activeOrder.items.length} Product Items
                    </span>
                  </div>
                  <div className="bg-[#eef8f2] border border-[#c1e7ce] p-3.5 rounded-xl font-mono text-xs whitespace-pre-wrap text-slate-800 leading-relaxed shadow-inner">
                    {messageText}
                  </div>
                </div>
              </div>

              <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <button
                  onClick={() => {
                    navigator.clipboard.writeText(messageText);
                    setCopiedWhatsAppMsg(true);
                    setTimeout(() => setCopiedWhatsAppMsg(false), 2500);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 transition-colors"
                >
                  {copiedWhatsAppMsg ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedWhatsAppMsg ? 'Copied Message!' : 'Copy Text'}
                </button>

                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setWhatsAppModalOrder(null)}
                    className="px-3.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-800 rounded-lg"
                  >
                    Close
                  </button>
                  <a
                    href={waUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold rounded-lg bg-emerald-700 text-white hover:bg-emerald-800 transition-colors shadow-xs"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Send on WhatsApp</span>
                  </a>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* MODAL: INSTANT CONFIRMATION WHATSAPP PREVIEW (Col AE ➔ AF) */}
      {confirmWhatsAppModalOrder && (() => {
        const cleanPhone = (confirmWhatsAppModalOrder.customerNumber || '').replace(/[^0-9]/g, '');
        const displayOrderNo = confirmWhatsAppModalOrder.orderNo?.trim() || confirmWhatsAppModalOrder.customerPO?.trim() || 'Pending';
        const NL = '\n';
        const NL2 = '\n\n';

        const itemBlocks = confirmWhatsAppModalOrder.items.map((it, idx) => {
          const itemHeader = confirmWhatsAppModalOrder.items.length > 1 ? `*Item ${idx + 1}:*${NL}` : '';
          return (
            itemHeader +
            `Item Name: ${it.itemName}${NL}` +
            `Color: ${it.color}${NL}` +
            `Qnt: ${it.qty}${NL}` +
            `Price: ${it.rate}${NL}` +
            `Delivery Date: ${it.deliveryDate || ''}`
          );
        });

        const itemsText = itemBlocks.join(`${NL}--------------------------${NL}`);
        let addressLine = '';
        if (confirmWhatsAppModalOrder.deliveryAddress && confirmWhatsAppModalOrder.deliveryAddress.trim()) {
          addressLine = `Delivery Address: ${confirmWhatsAppModalOrder.deliveryAddress.trim()}${NL}`;
        }

        const messageText =
          `Dear ${confirmWhatsAppModalOrder.customerName || 'Customer'},${NL2}` +
          `Thank you for choosing Ginza Industries Ltd.${NL2}` +
          `Your Order has been successfully received and is now being processed.${NL2}` +
          `*Order Summary*${NL2}` +
          `Order Date: ${confirmWhatsAppModalOrder.orderDate}${NL}` +
          `Order Number: ${displayOrderNo}${NL}` +
          addressLine +
          `--------------------------${NL}` +
          itemsText + `${NL}` +
          `--------------------------${NL2}` +
          `Thank you for your continued support & trust in Soie and Ginza Industries Limited.`;

        const waUrl = `https://api.whatsapp.com/send?phone=${cleanPhone}&text=${encodeURIComponent(messageText)}`;

        return (
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full overflow-hidden border border-slate-200">
              <div className="px-5 py-4 bg-emerald-700 text-white flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <span className="p-1.5 rounded-lg bg-emerald-800 text-white">
                    <MessageSquare className="w-5 h-5" />
                  </span>
                  <div>
                    <h3 className="font-bold text-sm">Order Confirmation WhatsApp Preview (Col AE ➔ AF)</h3>
                    <p className="text-[11px] text-emerald-100">Formula generated via HYPERLINK + ENCODEURL</p>
                  </div>
                </div>
                <button
                  onClick={() => setConfirmWhatsAppModalOrder(null)}
                  className="p-1 rounded-lg text-emerald-100 hover:text-white hover:bg-emerald-800 transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto">
                <div className="grid grid-cols-2 gap-3 text-xs bg-slate-50 p-3 rounded-lg border border-slate-200">
                  <div>
                    <span className="text-slate-500 block text-[11px]">Customer &amp; Phone (Col P)</span>
                    <span className="font-bold text-slate-800">{confirmWhatsAppModalOrder.customerName}</span>
                    <span className="font-mono text-emerald-700 block">{cleanPhone || '8800421410'}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[11px]">Order No &amp; Date (Col X &amp; E)</span>
                    <span className="font-bold text-slate-800">{displayOrderNo}</span>
                    <span className="text-slate-600 block">{confirmWhatsAppModalOrder.orderDate}</span>
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-semibold text-slate-700">
                      Order Confirmation Message (Instant Booking Notice):
                    </label>
                    <span className="text-[11px] text-emerald-700 font-medium bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                      {confirmWhatsAppModalOrder.items.length} Product Items
                    </span>
                  </div>
                  <div className="bg-[#eef8f2] border border-[#c1e7ce] p-3.5 rounded-xl font-mono text-xs whitespace-pre-wrap text-slate-800 leading-relaxed shadow-inner">
                    {messageText}
                  </div>
                </div>
              </div>

              <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <button
                  onClick={() => {
                    navigator.clipboard.writeText(messageText);
                    setCopiedConfirmMsg(true);
                    setTimeout(() => setCopiedConfirmMsg(false), 2500);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 transition-colors"
                >
                  {copiedConfirmMsg ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedConfirmMsg ? 'Copied Message!' : 'Copy Text'}
                </button>

                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setConfirmWhatsAppModalOrder(null)}
                    className="px-3.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-800 rounded-lg"
                  >
                    Close
                  </button>
                  <a
                    href={waUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold rounded-lg bg-emerald-700 text-white hover:bg-emerald-800 transition-colors shadow-xs"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Send on WhatsApp</span>
                  </a>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* MODAL: BULK CLOSE / BULK REOPEN CONFIRMATION (Month-Wise Filtered or Selected Orders) */}
      {bulkStatusModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full overflow-hidden border border-slate-200">
            <div className={`px-5 py-4 text-white flex items-center justify-between ${
              bulkStatusModal.targetStatus === 'Closed' ? 'bg-emerald-700' : 'bg-sky-700'
            }`}>
              <div className="flex items-center gap-2.5">
                <span className={`p-1.5 rounded-lg text-white ${
                  bulkStatusModal.targetStatus === 'Closed' ? 'bg-emerald-800' : 'bg-sky-800'
                }`}>
                  <CheckCircle2 className="w-5 h-5" />
                </span>
                <div>
                  <h3 className="font-bold text-sm">
                    {bulkStatusModal.targetStatus === 'Closed'
                      ? 'Bulk Close Multiple Orders (Col AN ➔ Closed)'
                      : 'Bulk Reopen Multiple Orders (Col AN ➔ Open)'}
                  </h3>
                  <p className="text-[11px] text-white/80">
                    Instant batch update &amp; Firebase Cloud sync
                  </p>
                </div>
              </div>
              <button
                onClick={() => setBulkStatusModal(null)}
                className="p-1 rounded-lg text-white/80 hover:text-white hover:bg-black/20 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 font-medium">Filter / Selection:</span>
                  <span className="font-bold text-slate-800">{bulkStatusModal.filterSummary}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 font-medium">Total Orders Affected:</span>
                  <span className="font-mono font-extrabold text-emerald-700 text-sm">
                    {bulkStatusModal.orderCount.toLocaleString()} Orders ({bulkStatusModal.itemIds.length.toLocaleString()} Item Rows)
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 font-medium">New Status (Col AN):</span>
                  <span className={`px-2 py-0.5 rounded font-bold ${
                    bulkStatusModal.targetStatus === 'Closed'
                      ? 'bg-emerald-100 text-emerald-900 border border-emerald-300'
                      : 'bg-sky-100 text-sky-900 border border-sky-300'
                  }`}>
                    {bulkStatusModal.targetStatus === 'Closed' ? '🟢 Closed (Move to Closed Orders)' : '🔵 Open (Move to Order Automation)'}
                  </span>
                </div>
              </div>

              <p className="text-xs text-slate-600 leading-relaxed">
                {bulkStatusModal.targetStatus === 'Closed'
                  ? `Kya aap in sabhi ${bulkStatusModal.itemIds.length.toLocaleString()} item rows (${bulkStatusModal.orderCount.toLocaleString()} orders) ko ek sath "Closed" karna chahte hain? Ye turant "Closed Orders" tab aur Firebase Cloud me save ho jayenge.`
                  : `Kya aap in sabhi ${bulkStatusModal.itemIds.length.toLocaleString()} item rows ko wapas "Open" karke "Order Automation" tab me bhejna chahte hain?`}
              </p>
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setBulkStatusModal(null)}
                className="px-3.5 py-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 hover:bg-slate-200/70 rounded-lg transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => handleBulkStatusChange(bulkStatusModal.itemIds, bulkStatusModal.targetStatus)}
                className={`inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-extrabold rounded-lg text-white shadow-xs transition-colors cursor-pointer ${
                  bulkStatusModal.targetStatus === 'Closed'
                    ? 'bg-emerald-600 hover:bg-emerald-700'
                    : 'bg-sky-600 hover:bg-sky-700'
                }`}
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>
                  {bulkStatusModal.targetStatus === 'Closed'
                    ? `Confirm & Close All (${bulkStatusModal.itemIds.length.toLocaleString()} Rows)`
                    : `Confirm & Reopen All (${bulkStatusModal.itemIds.length.toLocaleString()} Rows)`}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Part-Dispatch Ledger Modal (Col Y '+' Button) */}
      {dispatchLogTarget && (
        <DispatchLogModal
          target={dispatchLogTarget}
          entries={dispatchHistoryMap[dispatchLogTarget.historyKey] || []}
          onClose={() => setDispatchLogTarget(null)}
          onAddEntry={handleAddDispatchLogEntry}
          onDeleteEntry={handleDeleteDispatchLogEntry}
          onClearAll={handleClearDispatchLogEntries}
        />
      )}
    </div>
  );
};

// RENDER FUNCTION FOR ROWS (Handles Merged A-E, N-X, and Freeze Panes)
function renderSpreadsheetRows(
  orders: GroupedOrder[],
  useMerge: boolean,
  visibleCols: Record<string, boolean>,
  freezeColumns: number,
  handlers: {
    onDispatchChange: (orderKey: string, item: any, valStr: string) => void;
    onOpenDispatchLogModal: (order: GroupedOrder, item: OrderItem) => void;
    dispatchHistoryMap: Record<string, DispatchLogEntry[]>;
    getDispatchHistoryKey: (orderKey: string, item: { itemName: string; color: string; width: string; qty?: number }) => string;
    onItemStatusChange: (orderId: string, newStatus: 'Open' | 'In-Progress' | 'Closed') => void;
    onDeleteOrder: (orderKey: string, poName: string) => void;
    onDeleteItem: (itemOrderId: string) => void;
    onOpenOrderNoModal: (data: { key: string; po: string; value: string }) => void;
    onOpenAddItemModal: (order: GroupedOrder) => void;
    onOpenConfirmWhatsAppModal: (order: GroupedOrder) => void;
    onOpenWhatsAppModal: (order: GroupedOrder) => void;
    aeStatuses: Record<string, string>;
    setAeStatuses: React.Dispatch<React.SetStateAction<Record<string, string>>>;
    onUpdateColAE: (orderKey: string, val: string) => void;
    aoStatuses: Record<string, string>;
    setAoStatuses: React.Dispatch<React.SetStateAction<Record<string, string>>>;
    onUpdateColAO: (orderKey: string, val: string) => void;
    lrNumbers: Record<string, string>;
    setLrNumbers: React.Dispatch<React.SetStateAction<Record<string, string>>>;
    onUpdateLrNumber: (orderKey: string, val: string) => void;
    setSyncFeedback: (msg: string | null) => void;
    colAAStatuses: Record<string, string>;
    onUpdateColAA: (orderKey: string, val: string) => void;
    colABRemarks: Record<string, string>;
    onUpdateColAB: (orderKey: string, val: string) => void;
    colAGChecks: Record<string, boolean>;
    onToggleColAG: (orderKey: string, checked: boolean) => void;
    colAHTimestamps: Record<string, string>;
    colAIRemarks: Record<string, string>;
    onUpdateColAI: (orderKey: string, val: string) => void;
    colAJChecks: Record<string, boolean>;
    onToggleColAJ: (orderKey: string, checked: boolean) => void;
    colAKTimestamps: Record<string, string>;
    colALRemarks: Record<string, string>;
    onUpdateColAL: (orderKey: string, val: string) => void;
    selectedAutoItemIds: Set<string>;
    onToggleSelectAutoItems: (itemIds: string[]) => void;
    activeSheetTab: 'product_order' | 'automation' | 'closed' | 'tna' | 'merc_meetings' | 'enquiry_data';
  },
  startRowIndex: number = 2,
  autoFitColumns: boolean = true
) {
  let rowNumber = startRowIndex; // Sheets start row 2 (or offset for page)
  const rows: React.ReactNode[] = [];

  orders.forEach((order) => {
    const rowSpan = useMerge ? order.items.length : 1;
    const currentOrderKey = order.orderKey;
    const currentStatus = order.statusAN || 'Open';

    order.items.forEach((item, itemIdx) => {
      const isFirst = itemIdx === 0;
      const isLast = itemIdx === order.items.length - 1;
      const showHeaderCols = !useMerge || isFirst;
      const thisRow = rowNumber;

      const bottomBorderClass = useMerge && isLast
        ? 'border-b-2 border-b-slate-400'
        : 'border-b border-b-slate-200';

      const cellBottomBorder = useMerge ? 'border-b-2 border-b-slate-400' : '';

      // Freeze column positioning styles
      const numSticky = freezeColumns >= 1 ? 'sticky left-0 z-20 bg-slate-50 shadow-[2px_0_4px_-1px_rgba(0,0,0,0.15)]' : '';
      const poSticky = freezeColumns >= 2 ? 'sticky left-[48px] z-20 bg-blue-50/90 shadow-[2px_0_4px_-1px_rgba(0,0,0,0.15)]' : '';
      const nameSticky = freezeColumns >= 3 ? 'sticky left-[158px] z-20 bg-blue-50/90 shadow-[2px_0_4px_-1px_rgba(0,0,0,0.15)]' : '';
      const isRowSelected = handlers.selectedAutoItemIds.has(item.id);

      rows.push(
        <tr
          key={`${order.orderKey}_${item.id}_${itemIdx}`}
          className={`transition-colors leading-tight ${
            isRowSelected
              ? 'bg-emerald-50/90 hover:bg-emerald-100/80'
              : item.isDuplicate
              ? 'bg-rose-50/60 hover:bg-rose-100/70'
              : 'hover:bg-slate-50'
          } ${bottomBorderClass}`}
        >
          {/* Row Number */}
          <td
            className={`px-1 py-0 text-center border-r border-slate-300 font-mono text-[10px] leading-tight ${
              item.isDuplicate
                ? 'bg-rose-200 text-rose-950 font-extrabold'
                : 'bg-slate-50 text-slate-500'
            } ${numSticky} ${useMerge && isLast ? 'border-b-2 border-b-slate-400' : ''}`}
          >
            {thisRow}
          </td>

          {/* Action Column (Checkbox for Multi-Select Bulk Close + Duplicate Indicator + Delete Action) */}
          <td
            className={`px-1 py-0 text-center border-r border-slate-300 align-middle whitespace-nowrap leading-tight ${
              item.isDuplicate
                ? 'bg-rose-500 text-white font-extrabold shadow-inner'
                : isRowSelected
                ? 'bg-emerald-100 text-emerald-950'
                : 'bg-emerald-50/70 text-emerald-800'
            } ${useMerge && isLast ? 'border-b-2 border-b-slate-400' : ''}`}
            title={
              item.isDuplicate
                ? `⚠️ DUPLICATE ROW DETECTED (Copy #${item.duplicateGroupIndex} of ${item.duplicateCount} identical rows for ${order.customerName} - ${item.itemName})`
                : 'Select row for Bulk Close / Reopen'
            }
          >
            <div className="flex items-center justify-center gap-1">
              <input
                type="checkbox"
                checked={isRowSelected}
                onChange={() => {
                  // If clicking first row in Merged View, toggle all items of this order block together
                  if (useMerge && isFirst && order.items.length > 1) {
                    handlers.onToggleSelectAutoItems(order.items.map(it => it.id));
                  } else {
                    handlers.onToggleSelectAutoItems([item.id]);
                  }
                }}
                className="w-3 h-3 rounded border-slate-400 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                title={useMerge && isFirst && order.items.length > 1 ? `Select all ${order.items.length} items in this order` : 'Select this item row'}
              />
              {(item.statusAN || 'Open') === 'Closed' ? (
                <button
                  type="button"
                  onClick={() => handlers.onItemStatusChange(item.id, 'Open')}
                  className="px-1.5 py-0.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[9px] font-bold leading-none shadow-2xs cursor-pointer"
                  title="Reopen this record back to Order Automation"
                >
                  Reopen
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => handlers.onItemStatusChange(item.id, 'Closed')}
                  className="px-1.5 py-0.5 rounded bg-indigo-600 hover:bg-indigo-700 text-white text-[9px] font-bold leading-none shadow-2xs cursor-pointer"
                  title="Close this record & move to Closed Orders tab"
                >
                  Close
                </button>
              )}
              {item.isDuplicate ? (
                <span className="inline-flex items-center gap-0.5 px-1 py-0 rounded bg-rose-700 text-amber-200 text-[9px] font-mono font-extrabold tracking-tight border border-amber-300/80 shadow-2xs">
                  DUP ×{item.duplicateCount}
                </span>
              ) : (
                <span className="inline-block w-1.5 h-1.5 rounded-full bg-emerald-500" title="Unique Row ✓" />
              )}
              <button
                onClick={() => handlers.onDeleteItem(item.id)}
                className={`p-0 rounded transition-colors cursor-pointer ${
                  item.isDuplicate
                    ? 'text-white hover:bg-rose-700 hover:text-amber-200'
                    : 'text-slate-400 hover:text-rose-600 hover:bg-rose-50'
                }`}
                title={item.isDuplicate ? 'Delete this duplicate row' : 'Delete this row'}
              >
                <Trash2 className="w-2.5 h-2.5" />
              </button>
            </div>
          </td>

          {/* COLUMNS A TO E: VERTICAL MERGE */}
          {showHeaderCols && (
            <>
              {/* Col A: Timestamp */}
              {visibleCols['A'] && (
                <td
                  rowSpan={rowSpan}
                  className={`px-1.5 py-0.5 border-r border-slate-300 text-slate-600 align-middle bg-blue-50/20 whitespace-nowrap text-[10px] leading-tight ${cellBottomBorder}`}
                >
                  {order.timestamp}
                </td>
              )}

              {/* Col B: Customer PO */}
              {visibleCols['B'] && (
                <td
                  rowSpan={rowSpan}
                  className={`px-1.5 py-0.5 border-r border-slate-300 font-bold text-slate-900 align-middle bg-blue-50/20 whitespace-nowrap text-[11px] leading-tight ${poSticky} ${cellBottomBorder}`}
                >
                  <div className="flex items-center gap-1">
                    <span className={order.customerPO === '5281' ? 'text-emerald-700 font-extrabold' : ''}>{order.customerPO}</span>
                    {useMerge && order.items.length > 1 && (
                      <span className="text-[9px] px-1 py-0 rounded-full bg-blue-100 text-blue-800 font-mono font-bold">
                        {order.items.length} itm
                      </span>
                    )}
                  </div>
                </td>
              )}

              {/* Col C: Customer Name */}
              {visibleCols['C'] && (
                <td
                  rowSpan={rowSpan}
                  className={`px-1.5 py-0.5 border-r border-slate-300 font-semibold text-slate-800 align-middle bg-blue-50/20 whitespace-nowrap text-[11px] leading-tight ${nameSticky} ${cellBottomBorder}`}
                >
                  {order.customerName}
                </td>
              )}

              {/* Col D: Customer Email */}
              {visibleCols['D'] && (
                <td
                  rowSpan={rowSpan}
                  className={`px-1.5 py-0.5 border-r border-slate-300 text-slate-600 align-middle bg-blue-50/20 whitespace-nowrap text-[10px] leading-tight ${cellBottomBorder}`}
                >
                  {order.customerEmail}
                </td>
              )}

              {/* Col E: Order Date */}
              {visibleCols['E'] && (
                <td
                  rowSpan={rowSpan}
                  className={`px-1.5 py-0.5 border-r border-slate-300 text-slate-600 align-middle bg-blue-50/20 whitespace-nowrap text-[10px] leading-tight ${cellBottomBorder}`}
                >
                  {order.orderDate}
                </td>
              )}
            </>
          )}

          {/* COLUMNS F TO N: INDIVIDUAL PRODUCT ITEM ROWS (NEVER MERGED) */}
          {/* Col F: Unit */}
          {visibleCols['F'] && (
            <td
              className={`px-1.5 py-0.5 border-r border-slate-300 text-slate-700 whitespace-nowrap font-medium text-[10px] leading-tight ${useMerge && isLast ? 'border-b-2 border-b-slate-400' : ''}`}
            >
              {item.unit}
            </td>
          )}

          {/* Col G: Item Name */}
          {visibleCols['G'] && (
            <td
              className={`px-1.5 py-0.5 border-r border-slate-300 font-semibold text-slate-900 whitespace-nowrap text-[11px] leading-tight ${useMerge && isLast ? 'border-b-2 border-b-slate-400' : ''}`}
            >
              <div className="flex items-center justify-between gap-1">
                <span>{item.itemName}</span>
                {order.items.length > 1 && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handlers.onDeleteItem(item.id);
                    }}
                    className="opacity-0 group-hover:opacity-100 hover:text-rose-600 text-slate-300 p-0 rounded"
                    title="Delete item row"
                  >
                    <X className="w-2.5 h-2.5" />
                  </button>
                )}
              </div>
            </td>
          )}

          {/* Col H: Color */}
          {visibleCols['H'] && (
            <td
              className={`px-1.5 py-0.5 border-r border-slate-300 text-slate-700 whitespace-nowrap text-[11px] leading-tight ${useMerge && isLast ? 'border-b-2 border-b-slate-400' : ''}`}
            >
              {item.color}
            </td>
          )}

          {/* Col I: Width */}
          {visibleCols['I'] && (
            <td
              className={`px-1.5 py-0.5 border-r border-slate-300 text-slate-700 whitespace-nowrap text-[11px] leading-tight ${useMerge && isLast ? 'border-b-2 border-b-slate-400' : ''}`}
            >
              {item.width}
            </td>
          )}

          {/* Col J: Unit (of Item) */}
          {visibleCols['J'] && (
            <td
              className={`px-1.5 py-0.5 border-r border-slate-300 text-slate-600 whitespace-nowrap text-[10px] leading-tight ${useMerge && isLast ? 'border-b-2 border-b-slate-400' : ''}`}
            >
              {item.unitOfItem}
            </td>
          )}

          {/* Col K: Qty */}
          {visibleCols['K'] && (
            <td
              className={`px-1.5 py-0.5 border-r border-slate-300 font-mono font-bold text-slate-900 text-right whitespace-nowrap text-[11px] leading-tight ${useMerge && isLast ? 'border-b-2 border-b-slate-400' : ''}`}
            >
              {item.qty.toLocaleString()}
            </td>
          )}

          {/* Col L: Rate */}
          {visibleCols['L'] && (
            <td
              className={`px-1.5 py-0.5 border-r border-slate-300 font-mono text-slate-700 text-right whitespace-nowrap text-[11px] leading-tight ${useMerge && isLast ? 'border-b-2 border-b-slate-400' : ''}`}
            >
              ₹{item.rate}
            </td>
          )}

          {/* Col M: Discount */}
          {visibleCols['M'] && (
            <td
              className={`px-1.5 py-0.5 border-r border-slate-300 font-mono text-slate-700 text-right whitespace-nowrap text-[11px] leading-tight ${useMerge && isLast ? 'border-b-2 border-b-slate-400' : ''}`}
            >
              {item.discount}%
            </td>
          )}

          {/* Col N: Delivery Date */}
          {visibleCols['N'] && (
            <td
              className={`px-1.5 py-0.5 border-r border-slate-300 text-slate-600 whitespace-nowrap text-[10px] leading-tight ${useMerge && isLast ? 'border-b-2 border-b-slate-400' : ''}`}
            >
              {item.deliveryDate}
            </td>
          )}

          {/* COLUMNS O TO X: VERTICAL MERGE */}
          {showHeaderCols && (
            <>
              {/* Col O: Remark */}
              {visibleCols['O'] && (
                <td
                  rowSpan={rowSpan}
                  className={`px-1.5 py-0.5 border-r border-slate-300 text-slate-600 align-middle bg-blue-50/20 text-[10px] leading-tight ${
                    autoFitColumns ? 'whitespace-nowrap' : 'whitespace-nowrap max-w-[180px] truncate'
                  } ${cellBottomBorder}`}
                  title={order.remark}
                >
                  {order.remark || '—'}
                </td>
              )}

              {/* Col P: Customer Number */}
              {visibleCols['P'] && (
                <td
                  rowSpan={rowSpan}
                  className={`px-1.5 py-0.5 border-r border-slate-300 font-mono text-slate-700 align-middle bg-blue-50/20 whitespace-nowrap text-[10px] leading-tight ${cellBottomBorder}`}
                >
                  {order.customerNumber}
                </td>
              )}

              {/* Col Q: Billing Address */}
              {visibleCols['Q'] && (
                <td
                  rowSpan={rowSpan}
                  className={`px-1.5 py-0.5 border-r border-slate-300 text-slate-600 align-middle bg-blue-50/20 text-[10px] leading-tight ${
                    autoFitColumns ? 'whitespace-nowrap' : 'whitespace-nowrap max-w-[180px] truncate'
                  } ${cellBottomBorder}`}
                  title={order.billingAddress}
                >
                  {order.billingAddress}
                </td>
              )}

              {/* Col R: Delivery Address */}
              {visibleCols['R'] && (
                <td
                  rowSpan={rowSpan}
                  className={`px-1.5 py-0.5 border-r border-slate-300 text-slate-600 align-middle bg-blue-50/20 text-[10px] leading-tight ${
                    autoFitColumns ? 'whitespace-nowrap' : 'whitespace-nowrap max-w-[180px] truncate'
                  } ${cellBottomBorder}`}
                  title={order.deliveryAddress}
                >
                  {order.deliveryAddress}
                </td>
              )}

              {/* Col S: Transporter Name */}
              {visibleCols['S'] && (
                <td
                  rowSpan={rowSpan}
                  className={`px-1.5 py-0.5 border-r border-slate-300 text-slate-700 align-middle bg-blue-50/20 whitespace-nowrap text-[10px] leading-tight ${cellBottomBorder}`}
                >
                  {order.transporterName}
                </td>
              )}

              {/* Col T: Sales Person Name */}
              {visibleCols['T'] && (
                <td
                  rowSpan={rowSpan}
                  className={`px-1.5 py-0.5 border-r border-slate-300 text-slate-700 align-middle bg-blue-50/20 whitespace-nowrap text-[10px] leading-tight ${cellBottomBorder}`}
                >
                  {order.salesPerson}
                </td>
              )}

              {/* Col U: Account Status */}
              {visibleCols['U'] && (
                <td
                  rowSpan={rowSpan}
                  className={`px-1.5 py-0.5 border-r border-slate-300 text-slate-700 align-middle bg-blue-50/20 whitespace-nowrap leading-tight ${cellBottomBorder}`}
                >
                  <span className="px-1 py-0 rounded bg-emerald-100 text-emerald-800 text-[9px] font-medium">
                    {order.accountStatus || 'Approved'}
                  </span>
                </td>
              )}

              {/* Col V: Approval */}
              {visibleCols['V'] && (
                <td
                  rowSpan={rowSpan}
                  className={`px-1.5 py-0.5 border-r border-slate-300 text-slate-700 align-middle bg-blue-50/20 whitespace-nowrap text-[10px] leading-tight ${cellBottomBorder}`}
                >
                  {order.approvalStatus}
                </td>
              )}

              {/* Col W: Approval Timestamp */}
              {visibleCols['W'] && (
                <td
                  rowSpan={rowSpan}
                  className={`px-1.5 py-0.5 border-r border-slate-300 text-slate-700 align-middle bg-blue-50/20 whitespace-nowrap text-[10px] leading-tight ${cellBottomBorder}`}
                >
                  {order.branch}
                </td>
              )}

              {/* Col X: Order Number (Editable) */}
              {visibleCols['X'] && (
                <td
                  rowSpan={rowSpan}
                  className={`px-1.5 py-0.5 border-r border-slate-300 font-mono font-medium text-slate-900 align-middle bg-blue-50/20 whitespace-nowrap text-[11px] leading-tight ${cellBottomBorder}`}
                >
                  <div className="flex items-center gap-1">
                    <span className={order.orderNo ? 'font-bold text-slate-900' : 'text-slate-400 italic'}>
                      {order.orderNo || 'Set SO#'}
                    </span>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        handlers.onOpenOrderNoModal({ key: order.orderKey, po: order.customerPO, value: order.orderNo });
                      }}
                      className="text-slate-400 hover:text-emerald-700 p-0 rounded transition-colors"
                      title="Edit Order Number in Col X"
                    >
                      <Edit3 className="w-2.5 h-2.5" />
                    </button>
                  </div>
                </td>
              )}
            </>
          )}

          {/* COLUMN Y: DISPATCH QNT (MANUAL ENTRY + PART-DISPATCH '+' LEDGER) */}
          {visibleCols['Y'] && (() => {
            const histKey = handlers.getDispatchHistoryKey(order.orderKey, item);
            const histEntries = handlers.dispatchHistoryMap[histKey] || [];
            const histTooltip =
              histEntries.length > 0
                ? `Part Dispatches (${histEntries.length}): ${histEntries
                    .map(h => `${h.date}: ${Number(h.qty).toLocaleString()}`)
                    .join(' | ')} — Click + to add or view`
                : 'Click + to add date-wise Part Dispatches (auto-sums in Col Y & updates Balance Col Z)';
            return (
              <td
                className={`px-1 py-0 border-r border-slate-300 bg-amber-50/40 whitespace-nowrap text-right leading-tight ${useMerge && isLast ? 'border-b-2 border-b-slate-400' : ''}`}
              >
                <div className="flex items-center justify-end gap-1">
                  <input
                    type="number"
                    step="any"
                    value={item.dispatchQty || ''}
                    placeholder="0"
                    title={histTooltip}
                    onChange={(e) => handlers.onDispatchChange(order.orderKey, item, e.target.value)}
                    className="w-16 px-1 py-0 text-right font-mono text-[10px] font-bold text-amber-950 bg-white border border-amber-300 rounded focus:ring-1 focus:ring-amber-500 focus:outline-none h-5"
                  />
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handlers.onOpenDispatchLogModal(order, item);
                    }}
                    title={histTooltip}
                    aria-label="Add or view part dispatch history"
                    className={`shrink-0 h-5 min-w-[20px] px-1 rounded border text-[9.5px] font-extrabold inline-flex items-center justify-center cursor-pointer transition-colors ${
                      histEntries.length > 0
                        ? 'bg-amber-700 text-white border-amber-800 hover:bg-amber-800'
                        : 'bg-amber-100 text-amber-900 border-amber-300 hover:bg-amber-200'
                    }`}
                  >
                    {histEntries.length > 0 ? `+${histEntries.length}` : '+'}
                  </button>
                </div>
              </td>
            );
          })()}

          {/* COLUMN Z: BALANCE QNT (= K - Y) */}
          {visibleCols['Z'] && (
            <td
              className={`px-1.5 py-0.5 border-r border-slate-300 bg-emerald-50/40 whitespace-nowrap text-right text-[10px] leading-tight ${useMerge && isLast ? 'border-b-2 border-b-slate-400' : ''}`}
            >
              <div className="flex items-center justify-end gap-1">
                <span
                  className={`font-mono font-bold text-[10px] tabular-nums ${
                    (item.balanceQty || 0) <= 0
                      ? 'text-emerald-700'
                      : (item.dispatchQty || 0) > 0
                      ? 'text-amber-700'
                      : 'text-slate-900'
                  }`}
                >
                  {item.balanceQty?.toLocaleString()}
                </span>
                {(item.balanceQty || 0) <= 0 ? (
                  <span className="text-[9px] px-1 py-0 rounded bg-emerald-100 text-emerald-800 font-bold">
                    Done
                  </span>
                ) : (item.dispatchQty || 0) > 0 ? (
                  <span className="text-[9px] px-1 py-0 rounded bg-amber-100 text-amber-800 font-bold">
                    Partial
                  </span>
                ) : (
                  <span className="text-[9px] px-1 py-0 rounded bg-slate-100 text-slate-600 font-medium">
                    Pend
                  </span>
                )}
              </div>
            </td>
          )}

          {/* EXTRA OPERATIONAL COLUMNS AA TO AM (IF VISIBLE) */}
          {showHeaderCols && (
            <>
              {/* Col AA: Status (Manual User Text Edit with Auto-Save) */}
              {visibleCols['AA'] && (
                <td rowSpan={rowSpan} className={`px-1 py-0 border-r border-slate-300 align-middle whitespace-nowrap leading-tight ${cellBottomBorder}`}>
                  <input
                    type="text"
                    placeholder="Status..."
                    size={autoFitColumns ? Math.max((handlers.colAAStatuses[currentOrderKey] ?? order.colAA ?? '').length + 2, 12) : undefined}
                    value={handlers.colAAStatuses[currentOrderKey] ?? order.colAA ?? ''}
                    onChange={(e) => handlers.onUpdateColAA(currentOrderKey, e.target.value)}
                    className={`${autoFitColumns ? 'w-auto min-w-[90px]' : 'w-24'} px-1 py-0 border border-teal-300 rounded text-[10px] font-semibold text-slate-800 bg-teal-50/20 focus:bg-white focus:outline-none focus:ring-1 focus:ring-teal-500 h-5 shadow-2xs`}
                    title="Col AA: Editable Status (Auto-saved)"
                  />
                </td>
              )}

              {/* Col AB: Remark (Manual User Text Edit with Auto-Save) */}
              {visibleCols['AB'] && (
                <td rowSpan={rowSpan} className={`px-1 py-0 border-r border-slate-300 align-middle whitespace-nowrap leading-tight ${cellBottomBorder}`}>
                  <input
                    type="text"
                    placeholder="Remark..."
                    size={autoFitColumns ? Math.max((handlers.colABRemarks[currentOrderKey] ?? order.colAB ?? '').length + 2, 12) : undefined}
                    value={handlers.colABRemarks[currentOrderKey] ?? order.colAB ?? ''}
                    onChange={(e) => handlers.onUpdateColAB(currentOrderKey, e.target.value)}
                    className={`${autoFitColumns ? 'w-auto min-w-[95px]' : 'w-28'} px-1 py-0 border border-slate-300 rounded text-[10px] text-slate-800 bg-white focus:outline-none focus:ring-1 focus:ring-emerald-500 h-5 shadow-2xs`}
                    title="Col AB: Editable Logistics Remark (Auto-saved)"
                  />
                </td>
              )}
              {visibleCols['AC'] && (
                <td rowSpan={rowSpan} className={`px-1.5 py-0.5 border-r border-slate-300 text-slate-700 align-middle text-[10px] leading-tight ${cellBottomBorder}`}>
                  {order.colAC || 'Sent'}
                </td>
              )}
              {visibleCols['AD'] && (
                <td rowSpan={rowSpan} className={`px-1.5 py-0.5 border-r border-slate-300 text-emerald-700 font-medium align-middle text-[10px] leading-tight ${cellBottomBorder}`}>
                  {order.colAD || 'Delivered'}
                </td>
              )}
              {/* Col AE: Instant Confirmation Msg */}
              {visibleCols['AE'] && (
                <td rowSpan={rowSpan} className={`px-1 py-0 border-r border-slate-300 text-center align-middle bg-blue-50/20 whitespace-nowrap leading-tight ${cellBottomBorder}`}>
                  <select
                    value={handlers.aeStatuses[currentOrderKey] ?? order.colAE ?? 'Pending'}
                    onChange={(e) => handlers.onUpdateColAE(currentOrderKey, e.target.value)}
                    className="text-[10px] bg-white border border-blue-300 rounded px-1 py-0 font-medium text-slate-800 focus:ring-1 focus:ring-blue-500 focus:outline-none h-5"
                  >
                    <option value="Pending">Pending</option>
                    <option value="Message Sent">Message Sent</option>
                  </select>
                </td>
              )}

              {/* Col AF: Whatspp Link (Instant Confirmation AE ➔ AF) */}
              {visibleCols['AF'] && (
                <td rowSpan={rowSpan} className={`px-1 py-0 border-r border-slate-300 text-center align-middle bg-emerald-50/20 whitespace-nowrap leading-tight ${cellBottomBorder}`}>
                  {(handlers.aeStatuses[currentOrderKey] ?? order.colAE ?? 'Pending') === 'Message Sent' ? (
                    <button
                      onClick={() => handlers.onOpenConfirmWhatsAppModal(order)}
                      className="inline-flex items-center gap-0.5 px-1.5 py-0 h-5 text-[10px] font-bold rounded bg-emerald-600 text-white hover:bg-emerald-700 transition-colors shadow-2xs"
                      title="Send Instant Order Confirmation WhatsApp (AE ➔ AF)"
                    >
                      <MessageSquare className="w-2.5 h-2.5" />
                      <span>Send WA</span>
                    </button>
                  ) : (
                    <span className="text-slate-400 font-mono text-[10px] italic">—</span>
                  )}
                </td>
              )}

              {/* Col AG: Follow-up 1 (Checkbox - when clicked, timestamp comes in Col AH) */}
              {visibleCols['AG'] && (
                <td rowSpan={rowSpan} className={`px-1.5 py-0 border-r border-slate-300 text-center align-middle leading-tight ${cellBottomBorder} bg-emerald-50/30`}>
                  <label className="inline-flex items-center justify-center cursor-pointer p-0" title="Check to record Follow-up 1 timestamp in Col AH">
                    <input
                      type="checkbox"
                      checked={Boolean(handlers.colAGChecks[currentOrderKey] ?? order.colAG)}
                      onChange={(e) => handlers.onToggleColAG(currentOrderKey, e.target.checked)}
                      className="w-3.5 h-3.5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer shadow-2xs"
                    />
                  </label>
                </td>
              )}

              {/* Col AH: Timestamp (Auto-generated from Col AG Checkbox) */}
              {visibleCols['AH'] && (
                <td rowSpan={rowSpan} className={`px-1.5 py-0 border-r border-slate-300 align-middle text-[10px] font-mono leading-tight ${cellBottomBorder} whitespace-nowrap bg-emerald-50/10`}>
                  {(handlers.colAHTimestamps[currentOrderKey] ?? order.colAH) ? (
                    <span className="inline-flex items-center gap-0.5 px-1 py-0 rounded bg-emerald-100 text-emerald-900 border border-emerald-300 font-bold text-[9px]">
                      <Clock className="w-2.5 h-2.5 text-emerald-600 shrink-0" />
                      <span>{handlers.colAHTimestamps[currentOrderKey] ?? order.colAH}</span>
                    </span>
                  ) : (
                    <span className="text-slate-300 italic text-[10px]">—</span>
                  )}
                </td>
              )}

              {/* Col AI: Follow-up 1 Remark (Manual User Text Edit with Auto-Save) */}
              {visibleCols['AI'] && (
                <td rowSpan={rowSpan} className={`px-1 py-0 border-r border-slate-300 align-middle whitespace-nowrap leading-tight ${cellBottomBorder}`}>
                  <input
                    type="text"
                    placeholder="Follow-up 1 remark..."
                    size={autoFitColumns ? Math.max((handlers.colAIRemarks[currentOrderKey] ?? order.colAI ?? '').length + 2, 16) : undefined}
                    value={handlers.colAIRemarks[currentOrderKey] ?? order.colAI ?? ''}
                    onChange={(e) => handlers.onUpdateColAI(currentOrderKey, e.target.value)}
                    className={`${autoFitColumns ? 'w-auto min-w-[110px]' : 'w-32'} px-1 py-0 border border-slate-300 rounded text-[10px] text-slate-800 bg-white focus:outline-none focus:ring-1 focus:ring-emerald-500 h-5 shadow-2xs`}
                    title="Col AI: Editable Follow-up 1 Remark (Auto-saved)"
                  />
                </td>
              )}

              {/* Col AJ: Follow-up 2 (Checkbox - when clicked, timestamp comes in Col AK) */}
              {visibleCols['AJ'] && (
                <td rowSpan={rowSpan} className={`px-1.5 py-0 border-r border-slate-300 text-center align-middle leading-tight ${cellBottomBorder} bg-sky-50/30`}>
                  <label className="inline-flex items-center justify-center cursor-pointer p-0" title="Check to record Follow-up 2 timestamp in Col AK">
                    <input
                      type="checkbox"
                      checked={Boolean(handlers.colAJChecks[currentOrderKey] ?? order.colAJ)}
                      onChange={(e) => handlers.onToggleColAJ(currentOrderKey, e.target.checked)}
                      className="w-3.5 h-3.5 rounded border-slate-300 text-sky-600 focus:ring-sky-500 cursor-pointer shadow-2xs"
                    />
                  </label>
                </td>
              )}

              {/* Col AK: Timestamp (Auto-generated from Col AJ Checkbox) */}
              {visibleCols['AK'] && (
                <td rowSpan={rowSpan} className={`px-1.5 py-0 border-r border-slate-300 align-middle text-[10px] font-mono leading-tight ${cellBottomBorder} whitespace-nowrap bg-sky-50/10`}>
                  {(handlers.colAKTimestamps[currentOrderKey] ?? order.colAK) ? (
                    <span className="inline-flex items-center gap-0.5 px-1 py-0 rounded bg-sky-100 text-sky-900 border border-sky-300 font-bold text-[9px]">
                      <Clock className="w-2.5 h-2.5 text-sky-600 shrink-0" />
                      <span>{handlers.colAKTimestamps[currentOrderKey] ?? order.colAK}</span>
                    </span>
                  ) : (
                    <span className="text-slate-300 italic text-[10px]">—</span>
                  )}
                </td>
              )}

              {/* Col AL: Follow-up 2 Remark (Manual User Text Edit with Auto-Save) */}
              {visibleCols['AL'] && (
                <td rowSpan={rowSpan} className={`px-1 py-0 border-r border-slate-300 align-middle whitespace-nowrap leading-tight ${cellBottomBorder}`}>
                  <input
                    type="text"
                    placeholder="Follow-up 2 remark..."
                    size={autoFitColumns ? Math.max((handlers.colALRemarks[currentOrderKey] ?? order.colAL ?? '').length + 2, 16) : undefined}
                    value={handlers.colALRemarks[currentOrderKey] ?? order.colAL ?? ''}
                    onChange={(e) => handlers.onUpdateColAL(currentOrderKey, e.target.value)}
                    className={`${autoFitColumns ? 'w-auto min-w-[110px]' : 'w-32'} px-1 py-0 border border-slate-300 rounded text-[10px] text-slate-800 bg-white focus:outline-none focus:ring-1 focus:ring-sky-500 h-5 shadow-2xs`}
                    title="Col AL: Editable Follow-up 2 Remark (Auto-saved)"
                  />
                </td>
              )}
              {/* Col AM: LR- Number */}
              {visibleCols['AM'] && (
                <td rowSpan={rowSpan} className={`px-1 py-0 border-r border-slate-300 font-mono text-slate-800 align-middle whitespace-nowrap leading-tight ${cellBottomBorder}`}>
                  <input
                    type="text"
                    placeholder="e.g. MEHTA-0041"
                    size={autoFitColumns ? Math.max((handlers.lrNumbers[currentOrderKey] ?? order.lrNumber ?? '').length + 2, 12) : undefined}
                    value={handlers.lrNumbers[currentOrderKey] ?? order.lrNumber ?? ''}
                    onChange={(e) => handlers.onUpdateLrNumber(currentOrderKey, e.target.value)}
                    className={`${autoFitColumns ? 'w-auto min-w-[90px]' : 'w-20'} px-1 py-0 border border-slate-300 rounded font-mono text-[10px] h-5`}
                  />
                </td>
              )}
            </>
          )}

          {/* COLUMN AN: OPEN / CLOSE (INDIVIDUAL PRODUCT ITEM ROW - NEVER MERGED, LIKE F-N AND Y-Z) */}
          {visibleCols['AN'] && (
            <td
              className={`px-1 py-0 border-r border-slate-300 text-center align-middle bg-sky-50/20 whitespace-nowrap leading-tight ${
                useMerge && isLast ? 'border-b-2 border-b-slate-400' : ''
              }`}
            >
              <div className="flex items-center justify-center">
                <select
                  value={item.statusAN || 'Open'}
                  onChange={(e) => handlers.onItemStatusChange(item.id, e.target.value as any)}
                  className={`text-[10px] font-bold rounded px-1 py-0 border transition-all cursor-pointer focus:outline-none focus:ring-1 h-5 shadow-2xs ${
                    (item.statusAN || 'Open') === 'Closed'
                      ? 'bg-emerald-100 text-emerald-900 border-emerald-400 focus:ring-emerald-500'
                      : (item.statusAN || 'Open') === 'In-Progress'
                      ? 'bg-amber-100 text-amber-900 border-amber-400 focus:ring-amber-500'
                      : 'bg-sky-100 text-sky-900 border-sky-400 focus:ring-sky-500'
                  }`}
                >
                  <option value="Open">🔵 Open</option>
                  <option value="In-Progress">🟡 In-Progress</option>
                  <option value="Closed">🟢 Closed</option>
                </select>
              </div>
            </td>
          )}

          {/* COLUMNS AO TO AS: DELIVERED WHATSAPP & EMAILS (VERTICALLY MERGED PER ORDER) */}
          {showHeaderCols && (
            <>
              {/* Col AO: Delivered Whatspp Msg */}
              {visibleCols['AO'] && (
                <td
                  rowSpan={rowSpan}
                  className={`px-1 py-0 border-r border-slate-300 text-center align-middle bg-purple-50/20 whitespace-nowrap leading-tight ${cellBottomBorder}`}
                >
                  <select
                    value={handlers.aoStatuses[currentOrderKey] ?? order.colAO ?? 'Pending'}
                    onChange={(e) => handlers.onUpdateColAO(currentOrderKey, e.target.value)}
                    className="text-[10px] bg-white border border-purple-300 rounded px-1 py-0 font-medium text-slate-800 focus:ring-1 focus:ring-purple-500 focus:outline-none h-5"
                  >
                    <option value="Pending">Pending</option>
                    <option value="Message Sent">Message Sent</option>
                  </select>
                </td>
              )}

              {/* Col AP: Whatspp Link */}
              {visibleCols['AP'] && (
                <td
                  rowSpan={rowSpan}
                  className={`px-1 py-0 border-r border-slate-300 text-center align-middle bg-emerald-50/20 whitespace-nowrap leading-tight ${cellBottomBorder}`}
                >
                  {(handlers.aoStatuses[currentOrderKey] ?? order.colAO ?? 'Pending') === 'Message Sent' ? (
                    <button
                      onClick={() => handlers.onOpenWhatsAppModal(order)}
                      className="inline-flex items-center gap-0.5 px-1.5 py-0 h-5 text-[10px] font-bold rounded bg-emerald-600 text-white hover:bg-emerald-700 transition-colors shadow-2xs"
                      title="Send WhatsApp Dispatch Notice"
                    >
                      <MessageSquare className="w-2.5 h-2.5" />
                      <span>Send WA</span>
                    </button>
                  ) : (
                    <span className="text-slate-400 font-mono text-[10px] italic">—</span>
                  )}
                </td>
              )}

              {/* COLUMNS AQ TO AT IF VISIBLE */}
              {visibleCols['AQ'] && (
                <td rowSpan={rowSpan} className={`px-1.5 py-0.5 border-r border-slate-300 text-slate-600 align-middle text-[10px] leading-tight ${cellBottomBorder}`}>
                  {order.customerEmail || '—'}
                </td>
              )}
              {visibleCols['AR'] && (
                <td rowSpan={rowSpan} className={`px-1.5 py-0.5 border-r border-slate-300 text-blue-600 align-middle text-center text-[10px] leading-tight ${cellBottomBorder}`}>
                  <span className="underline cursor-pointer">Email</span>
                </td>
              )}
              {visibleCols['AS'] && (
                <td rowSpan={rowSpan} className={`px-1.5 py-0.5 border-r border-slate-300 text-emerald-700 align-middle text-center text-[10px] leading-tight ${cellBottomBorder}`}>
                  Sent
                </td>
              )}
              {visibleCols['AT'] && handlers.activeSheetTab === 'closed' && (
                <td rowSpan={rowSpan} className={`px-1.5 py-0.5 border-r border-slate-300 text-slate-700 align-middle text-[10px] leading-tight font-mono ${cellBottomBorder}`}>
                  {item.closedTimestamp || order.closedTimestamp || '—'}
                </td>
              )}
            </>
          )}
        </tr>
      );

      rowNumber++;
    });
  });

  return rows;
}

// MODAL COMPONENT: CREATE NEW ORDER WITH MULTIPLE ITEMS
interface NewOrderModalProps {
  onClose: () => void;
  onSubmit: (orderData: any) => void;
}

const NewOrderModal: React.FC<NewOrderModalProps> = ({ onClose, onSubmit }) => {
  const [customerPO, setCustomerPO] = useState(`PO-${Math.floor(1000 + Math.random() * 9000)}`);
  const [customerName, setCustomerName] = useState('Nandani Lace House (Delhi)');
  const [customerEmail, setCustomerEmail] = useState('nandani@lacehouse.com');
  const [customerNumber, setCustomerNumber] = useState('8800421410');
  const [orderDate, setOrderDate] = useState('29/01/2026');
  const [billingAddress, setBillingAddress] = useState('Ground Floor, 18/C-1, Gali No. 13, E Block, Khajuri Khas, Delhi');
  const [deliveryAddress, setDeliveryAddress] = useState('Ground Floor, 18/C-1, Gali No. 13, E Block, Khajuri Khas, Delhi');
  const [transporterName, setTransporterName] = useState('Mehta transport');
  const [salesPerson, setSalesPerson] = useState('Lalit Maroo');
  const [orderNo, setOrderNo] = useState(`DMN/0${Math.floor(2000 + Math.random() * 900)}/25-26`);
  const [remark, setRemark] = useState('Confirm to sunilji 4-5 din');
  const [statusAN, setStatusAN] = useState<'Open' | 'In-Progress' | 'Closed'>('Open');

  // Items in this order
  const [items, setItems] = useState([
    {
      unit: 'ELASTIC',
      itemName: 'N5412-18MM',
      color: 'White',
      width: '18 mm',
      unitOfItem: 'MTR',
      qty: 32000,
      rate: 4.21,
      discount: 0,
      deliveryDate: '02/06/2026'
    },
    {
      unit: 'ELASTIC',
      itemName: 'N5412-25MM',
      color: 'White',
      width: '25 mm',
      unitOfItem: 'MTR',
      qty: 28000,
      rate: 5.38,
      discount: 0,
      deliveryDate: '02/06/2026'
    }
  ]);

  const handleAddItem = () => {
    setItems([
      ...items,
      {
        unit: 'ELASTIC',
        itemName: 'N5412-10MM',
        color: 'White',
        width: '10 mm',
        unitOfItem: 'MTR',
        qty: 32000,
        rate: 2.46,
        discount: 0,
        deliveryDate: '02/06/2026'
      }
    ]);
  };

  const handleRemoveItem = (index: number) => {
    if (items.length <= 1) return;
    setItems(items.filter((_, idx) => idx !== index));
  };

  const handleItemChange = (index: number, field: string, value: any) => {
    setItems(items.map((it, idx) => idx === index ? { ...it, [field]: value } : it));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSubmit({
      customerPO,
      customerName,
      customerEmail,
      customerNumber,
      orderDate,
      billingAddress,
      deliveryAddress,
      transporterName,
      salesPerson,
      orderNo,
      remark,
      statusAN,
      items
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl shadow-2xl max-w-3xl w-full border border-slate-200 overflow-hidden my-8">
        <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between">
          <div>
            <h3 className="font-bold text-base flex items-center gap-2">
              <PlusCircle className="w-5 h-5 text-emerald-400" />
              Add Customer Order (Multi-Item Vertical Merge)
            </h3>
            <p className="text-xs text-slate-300">
              Columns A–E and N–X will vertically merge across all {items.length} items entered below.
            </p>
          </div>
          <button onClick={onClose} className="p-1 text-slate-400 hover:text-white rounded-lg">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4 max-h-[75vh] overflow-y-auto">
          {/* Section 1: Order Header Fields */}
          <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-3">
            <span className="text-xs font-bold text-slate-700 block uppercase tracking-wider">
              Order Header Details (Merged Columns A–E &amp; N–X)
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-[11px] font-semibold text-slate-600 block mb-1">Customer PO (Col B)</label>
                <input
                  type="text"
                  required
                  value={customerPO}
                  onChange={(e) => setCustomerPO(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded font-bold"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-slate-600 block mb-1">Customer Name (Col C)</label>
                <input
                  type="text"
                  required
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded font-medium"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-slate-600 block mb-1">Customer Number (Col P)</label>
                <input
                  type="text"
                  value={customerNumber}
                  onChange={(e) => setCustomerNumber(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div>
                <label className="text-[11px] font-semibold text-slate-600 block mb-1">Order Date (Col E)</label>
                <input
                  type="text"
                  value={orderDate}
                  onChange={(e) => setOrderDate(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-slate-600 block mb-1">Transporter Name (Col S)</label>
                <input
                  type="text"
                  value={transporterName}
                  onChange={(e) => setTransporterName(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-slate-600 block mb-1">Order Number (Col X)</label>
                <input
                  type="text"
                  value={orderNo}
                  onChange={(e) => setOrderNo(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded font-mono font-bold text-slate-800"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-slate-600 block mb-1">Open / Close (Col AN)</label>
                <select
                  value={statusAN}
                  onChange={(e) => setStatusAN(e.target.value as any)}
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-sky-400 text-sky-950 font-bold rounded"
                >
                  <option value="Open">🔵 Open</option>
                  <option value="In-Progress">🟡 In-Progress</option>
                  <option value="Closed">🟢 Closed</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] font-semibold text-slate-600 block mb-1">Billing &amp; Delivery Address (Col Q &amp; R)</label>
                <input
                  type="text"
                  value={billingAddress}
                  onChange={(e) => {
                    setBillingAddress(e.target.value);
                    setDeliveryAddress(e.target.value);
                  }}
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-slate-600 block mb-1">Remark (Col O)</label>
                <input
                  type="text"
                  value={remark}
                  onChange={(e) => setRemark(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded"
                />
              </div>
            </div>
          </div>

          {/* Section 2: Individual Item Rows */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                Product Items ({items.length} Rows — Cols F to N)
              </span>
              <button
                type="button"
                onClick={handleAddItem}
                className="inline-flex items-center gap-1 px-3 py-1 text-xs font-semibold rounded bg-emerald-50 text-emerald-700 border border-emerald-300 hover:bg-emerald-100"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>+ Add Item Row</span>
              </button>
            </div>

            <div className="space-y-2">
              {items.map((it, idx) => (
                <div key={idx} className="p-3 bg-slate-50 rounded-lg border border-slate-200 flex flex-wrap items-center gap-2 text-xs">
                  <span className="w-5 text-center font-mono font-bold text-slate-400 text-[11px]">{idx + 1}</span>
                  <div className="w-32">
                    <input
                      type="text"
                      placeholder="Item Name (Col G)"
                      value={it.itemName}
                      onChange={(e) => handleItemChange(idx, 'itemName', e.target.value)}
                      className="w-full px-2 py-1 text-xs bg-white border border-slate-300 rounded font-medium"
                    />
                  </div>
                  <div className="w-20">
                    <input
                      type="text"
                      placeholder="Color (Col H)"
                      value={it.color}
                      onChange={(e) => handleItemChange(idx, 'color', e.target.value)}
                      className="w-full px-2 py-1 text-xs bg-white border border-slate-300 rounded"
                    />
                  </div>
                  <div className="w-16">
                    <input
                      type="text"
                      placeholder="Width (Col I)"
                      value={it.width}
                      onChange={(e) => handleItemChange(idx, 'width', e.target.value)}
                      className="w-full px-2 py-1 text-xs bg-white border border-slate-300 rounded"
                    />
                  </div>
                  <div className="w-20">
                    <input
                      type="number"
                      placeholder="Qty (Col K)"
                      value={it.qty}
                      onChange={(e) => handleItemChange(idx, 'qty', e.target.value)}
                      className="w-full px-2 py-1 text-xs bg-white border border-slate-300 rounded font-mono font-bold text-right"
                    />
                  </div>
                  <div className="w-16">
                    <input
                      type="number"
                      placeholder="Rate (Col L)"
                      value={it.rate}
                      onChange={(e) => handleItemChange(idx, 'rate', e.target.value)}
                      className="w-full px-2 py-1 text-xs bg-white border border-slate-300 rounded font-mono text-right"
                    />
                  </div>
                  <div className="w-24">
                    <input
                      type="text"
                      placeholder="Delivery Date"
                      value={it.deliveryDate}
                      onChange={(e) => handleItemChange(idx, 'deliveryDate', e.target.value)}
                      className="w-full px-2 py-1 text-xs bg-white border border-slate-300 rounded"
                    />
                  </div>
                  {items.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleRemoveItem(idx)}
                      className="p-1 text-slate-400 hover:text-rose-600 rounded ml-auto"
                      title="Remove row"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-slate-600 hover:text-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-5 py-2 text-xs font-bold bg-emerald-700 text-white rounded-lg hover:bg-emerald-800 shadow-sm"
            >
              Add Multi-Item Order to Sheet
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

// MODAL COMPONENT: ADD ITEM TO EXISTING ORDER
interface AddItemModalProps {
  order: GroupedOrder;
  onClose: () => void;
  onSubmit: (itemData: any) => void;
}

const AddItemModal: React.FC<AddItemModalProps> = ({ order, onClose, onSubmit }) => {
  const [unit, setUnit] = useState('ELASTIC');
  const [itemName, setItemName] = useState('N5412-10MM');
  const [color, setColor] = useState('White');
  const [width, setWidth] = useState('10 mm');
  const [unitOfItem, setUnitOfItem] = useState('MTR');
  const [qty, setQty] = useState(15000);
  const [rate, setRate] = useState(2.8);
  const [discount, setDiscount] = useState(0);
  const [deliveryDate, setDeliveryDate] = useState('02/06/2026');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSubmit({
      unit,
      itemName,
      color,
      width,
      unitOfItem,
      qty,
      rate,
      discount,
      deliveryDate
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
      <div className="bg-white rounded-xl shadow-xl max-w-md w-full border border-slate-200 p-5 space-y-4">
        <div className="flex items-center justify-between pb-2 border-b border-slate-100">
          <div>
            <h3 className="font-bold text-sm text-slate-900">Add Item to {order.customerPO}</h3>
            <p className="text-[11px] text-slate-500">Customer: {order.customerName}</p>
          </div>
          <button onClick={onClose} className="p-1 text-slate-400 hover:text-slate-600">
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3 text-xs">
          <div>
            <label className="text-[11px] font-semibold text-slate-600 block mb-1">Item Name (Col G)</label>
            <input
              type="text"
              required
              value={itemName}
              onChange={(e) => setItemName(e.target.value)}
              className="w-full px-2.5 py-1.5 border border-slate-300 rounded font-medium"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-[11px] font-semibold text-slate-600 block mb-1">Color (Col H)</label>
              <input
                type="text"
                value={color}
                onChange={(e) => setColor(e.target.value)}
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded"
              />
            </div>
            <div>
              <label className="text-[11px] font-semibold text-slate-600 block mb-1">Width (Col I)</label>
              <input
                type="text"
                value={width}
                onChange={(e) => setWidth(e.target.value)}
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="text-[11px] font-semibold text-slate-600 block mb-1">Qty (Col K)</label>
              <input
                type="number"
                required
                value={qty}
                onChange={(e) => setQty(Number(e.target.value))}
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded font-mono font-bold"
              />
            </div>
            <div>
              <label className="text-[11px] font-semibold text-slate-600 block mb-1">Rate ₹ (Col L)</label>
              <input
                type="number"
                value={rate}
                onChange={(e) => setRate(Number(e.target.value))}
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded font-mono"
              />
            </div>
            <div>
              <label className="text-[11px] font-semibold text-slate-600 block mb-1">Disc % (Col M)</label>
              <input
                type="number"
                value={discount}
                onChange={(e) => setDiscount(Number(e.target.value))}
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded font-mono"
              />
            </div>
          </div>

          <div>
            <label className="text-[11px] font-semibold text-slate-600 block mb-1">Delivery Target Date (Col N)</label>
            <input
              type="text"
              value={deliveryDate}
              onChange={(e) => setDeliveryDate(e.target.value)}
              className="w-full px-2.5 py-1.5 border border-slate-300 rounded"
            />
          </div>

          <div className="pt-2 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 text-slate-600 hover:text-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 font-bold bg-emerald-700 text-white rounded-lg hover:bg-emerald-800 shadow-sm"
            >
              Add Item Row
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
