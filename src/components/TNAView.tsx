import React, { useMemo, useState } from 'react';
import {
  Search,
  RefreshCw,
  Download,
  Filter,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Calendar,
  X,
  RotateCcw,
  Plus,
  Trash2,
  History,
  Pencil,
  Check,
  MessageSquare,
  User,
  Lock,
  Unlock,
  Columns
} from 'lucide-react';
import {
  TnaDateHistoryEntry,
  TnaManualEntry,
  TnaRowItem,
  buildTnaStageDelayTooltip,
  formatTnaDelayDays,
  parseTnaDateParts,
  toHtmlDateInputValue,
  toTnaStorageDate
} from '../utils/tnaUtils';
import { MercMeetingRow, formatMercDateToday } from '../utils/mercMeetingsUtils';

export type TnaDateFieldKey =
  | 'stdCuttingSentDate'
  | 'stdCuttingReceivedDate'
  | 'labdipCommittedDate'
  | 'labdipActualDate'
  | 'labdipRejectionDate'
  | 'labdipApprovalDate'
  | 'fobCommittedDate'
  | 'fobActualDate'
  | 'fobRejectionDate'
  | 'fobApprovalDate'
  | 'actualDispatchDate'
  | 'committedBalanceDate'
  | 'actualBalanceDispatchDate';

interface TNAViewProps {
  tnaRows: TnaRowItem[];
  onUpdateField: (tnaKey: string, altKey: string, field: keyof TnaManualEntry, value: string) => void;
  onSaveDateWithHistory: (
    tnaKey: string,
    altKey: string,
    field: TnaDateFieldKey,
    newDate: string,
    remark?: string,
    fromCard?: boolean
  ) => void;
  onEditDateHistoryEntry: (
    tnaKey: string,
    altKey: string,
    field: TnaDateFieldKey,
    entryId: string,
    newDate: string,
    newRemark: string
  ) => void;
  onDeleteDateHistoryEntry: (
    tnaKey: string,
    altKey: string,
    field: TnaDateFieldKey,
    entryId: string
  ) => void;
  meetingRowByTnaKey: Record<string, MercMeetingRow>;
  editorName: string;
  setEditorName: (name: string) => void;
  onUpdateMeetingInline: (mercRow: MercMeetingRow, text: string, editor: string) => void;
  onAddMeetingEntry: (mercRow: MercMeetingRow, payload: { text: string; date: string; editorName: string }) => void;
  onEditMeetingEntry: (mercRow: MercMeetingRow, entryId: string, newText: string) => void;
  onDeleteMeetingEntry: (mercRow: MercMeetingRow, entryId: string) => void;
  onSyncSheet: () => void;
  isSyncing: boolean;
  syncNotice: string | null;
  isFullWidth: boolean;
}

type TnaColKey =
  | 'orderDate'
  | 'orderNo'
  | 'customerName'
  | 'itemName'
  | 'color'
  | 'width'
  | 'unit'
  | 'qty'
  | 'unitOfItem'
  | 'deliveryDate'
  | 'orderStatus'
  | 'stdCuttingSent'
  | 'stdCuttingReceived'
  | 'labdipCommittedDate'
  | 'labdipActualDate'
  | 'labdipRejectionDate'
  | 'labdipApprovalDate'
  | 'labdipDelayDays'
  | 'fobCommittedDate'
  | 'fobActualDate'
  | 'fobRejectionDate'
  | 'fobApprovalDate'
  | 'fobDelayDays'
  | 'actualDispatchDate'
  | 'totalDispatchedQty'
  | 'pendingQty'
  | 'committedBalanceDate'
  | 'actualBalanceDispatchDate'
  | 'balanceDispatchQty'
  | 'orderRemarks'
  | 'balanceDelayDays'
  | 'meetingUpdate';

interface TnaColDef {
  key: TnaColKey;
  label: string;
  width: number;
  group: 'order' | 'std_cutting' | 'labdip' | 'fob' | 'dispatch' | 'balance' | 'meeting';
  isNumeric?: boolean;
}

const TNA_COLUMNS: TnaColDef[] = [
  { key: 'orderDate', label: 'Order Date', width: 74, group: 'order' },
  { key: 'orderNo', label: 'Order No', width: 92, group: 'order' },
  { key: 'customerName', label: 'Customer Name', width: 124, group: 'order' },
  { key: 'itemName', label: 'Item Name', width: 124, group: 'order' },
  { key: 'color', label: 'Color', width: 76, group: 'order' },
  { key: 'width', label: 'Width', width: 62, group: 'order' },
  { key: 'unit', label: 'Unit', width: 68, group: 'order' },
  { key: 'qty', label: 'Qty', width: 60, group: 'order', isNumeric: true },
  { key: 'unitOfItem', label: 'Unit Of Item', width: 62, group: 'order' },
  { key: 'deliveryDate', label: 'Delivery Date', width: 74, group: 'order' },
  { key: 'orderStatus', label: 'Order Status', width: 88, group: 'order' },
  // Standard Cutting (Sent Date + Received Date with '+' multi-remark card)
  { key: 'stdCuttingSent', label: 'Sent Date', width: 132, group: 'std_cutting' },
  { key: 'stdCuttingReceived', label: 'Received Date', width: 132, group: 'std_cutting' },
  // Step 1. Lapdip (L-P)
  { key: 'labdipCommittedDate', label: 'Commited Date', width: 104, group: 'labdip' },
  { key: 'labdipActualDate', label: 'Actual Date', width: 104, group: 'labdip' },
  { key: 'labdipRejectionDate', label: 'Rejection Date', width: 128, group: 'labdip' },
  { key: 'labdipApprovalDate', label: 'Approval Date', width: 104, group: 'labdip' },
  { key: 'labdipDelayDays', label: 'Delay Days', width: 76, group: 'labdip', isNumeric: true },
  // Step 2. FOB (Q-U)
  { key: 'fobCommittedDate', label: 'Commited Date', width: 104, group: 'fob' },
  { key: 'fobActualDate', label: 'Actual Date', width: 104, group: 'fob' },
  { key: 'fobRejectionDate', label: 'Rejection Date', width: 128, group: 'fob' },
  { key: 'fobApprovalDate', label: 'Approval Date', width: 104, group: 'fob' },
  { key: 'fobDelayDays', label: 'Delay Days', width: 76, group: 'fob', isNumeric: true },
  // Step 3. Dispatch (V-W)
  { key: 'actualDispatchDate', label: 'Actual Dispatch Date', width: 104, group: 'dispatch' },
  { key: 'totalDispatchedQty', label: 'Total Dispatched Qty', width: 64, group: 'dispatch', isNumeric: true },
  // Step 4. Balance fabric (X-AC)
  { key: 'pendingQty', label: 'Pending Qty', width: 58, group: 'balance', isNumeric: true },
  { key: 'committedBalanceDate', label: 'Commited balance date', width: 104, group: 'balance' },
  { key: 'actualBalanceDispatchDate', label: 'Actual balance dispatch Date', width: 104, group: 'balance' },
  { key: 'balanceDispatchQty', label: 'Dispatch qty', width: 58, group: 'balance', isNumeric: true },
  { key: 'orderRemarks', label: 'Order Remarks', width: 110, group: 'balance' },
  { key: 'balanceDelayDays', label: 'Delay Days', width: 76, group: 'balance', isNumeric: true },
  // Meeting Update (Synced live with Merc Meetings)
  { key: 'meetingUpdate', label: 'Meeting Update', width: 205, group: 'meeting' }
];

const LOCAL_STORAGE_TNA_FREEZE_ORDER_COLS = 'ginza_fms_tna_freeze_order_cols_v1';
const LOCAL_STORAGE_TNA_HIDDEN_COLS = 'ginza_fms_tna_hidden_cols_v1';

const TNA_GROUP_META: {
  id: TnaColDef['group'];
  label: string;
  badgeCls: string;
}[] = [
  { id: 'order', label: 'Order Details & Status', badgeCls: 'bg-slate-800 text-slate-100' },
  { id: 'std_cutting', label: 'Standard Cutting', badgeCls: 'bg-indigo-800 text-indigo-100' },
  { id: 'labdip', label: 'Step 1. Lapdip', badgeCls: 'bg-sky-800 text-sky-100' },
  { id: 'fob', label: 'Step 2. FOB', badgeCls: 'bg-amber-800 text-amber-100' },
  { id: 'dispatch', label: 'Step 3. Dispatch', badgeCls: 'bg-emerald-800 text-emerald-100' },
  { id: 'balance', label: 'Step 4. Balance fabric', badgeCls: 'bg-purple-800 text-purple-100' },
  { id: 'meeting', label: 'Meeting', badgeCls: 'bg-cyan-800 text-cyan-100' }
];

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

function getTnaCellDisplayValue(
  row: TnaRowItem,
  colKey: TnaColKey,
  meetingRowByTnaKey?: Record<string, MercMeetingRow>
): string {
  switch (colKey) {
    case 'orderDate': return row.orderDate || '';
    case 'orderNo': return row.orderNo || '';
    case 'customerName': return row.customerName || '';
    case 'itemName': return row.itemName || '';
    case 'color': return row.color || '';
    case 'width': return row.width || '';
    case 'unit': return row.unit || '';
    case 'qty': return String(row.qty ?? 0);
    case 'unitOfItem': return row.unitOfItem || '';
    case 'deliveryDate': return row.deliveryDate || '';
    case 'orderStatus': return row.orderStatus || '';
    case 'stdCuttingSent': {
      const hist = row.manual.stepDateHistory?.stdCuttingSentDate || [];
      const latestRem = hist.length > 0 ? hist[hist.length - 1].remark : row.manual.stdCuttingSentRemark;
      return [row.manual.stdCuttingSentDate, latestRem].filter(Boolean).join(' - ');
    }
    case 'stdCuttingReceived': {
      const hist = row.manual.stepDateHistory?.stdCuttingReceivedDate || [];
      const latestRem = hist.length > 0 ? hist[hist.length - 1].remark : row.manual.stdCuttingReceivedRemark;
      return [row.manual.stdCuttingReceivedDate, latestRem].filter(Boolean).join(' - ');
    }
    case 'labdipDelayDays': return formatTnaDelayDays(row.labdipDelayDays);
    case 'fobDelayDays': return formatTnaDelayDays(row.fobDelayDays);
    case 'balanceDelayDays': return formatTnaDelayDays(row.balanceDelayDays);
    case 'meetingUpdate': return meetingRowByTnaKey?.[row.tnaKey]?.meetingUpdate || '';
    default: return String(row.manual[colKey as keyof TnaManualEntry] ?? '');
  }
}

const STEP_DATE_FIELDS: { key: TnaDateFieldKey; label: string }[] = [
  { key: 'stdCuttingSentDate', label: 'Standard Cutting · Sent Date' },
  { key: 'stdCuttingReceivedDate', label: 'Standard Cutting · Received Date' },
  { key: 'labdipRejectionDate', label: 'Step 1 · Labdip Rejection Date' },
  { key: 'labdipCommittedDate', label: 'Step 1 · Labdip Commited Date' },
  { key: 'labdipActualDate', label: 'Step 1 · Labdip Actual Date' },
  { key: 'labdipApprovalDate', label: 'Step 1 · Labdip Approval Date' },
  { key: 'fobRejectionDate', label: 'Step 2 · FOB Rejection Date' },
  { key: 'fobCommittedDate', label: 'Step 2 · FOB Commited Date' },
  { key: 'fobActualDate', label: 'Step 2 · FOB Actual Date' },
  { key: 'fobApprovalDate', label: 'Step 2 · FOB Approval Date' },
  { key: 'actualDispatchDate', label: 'Step 3 · Actual Dispatch Date' },
  { key: 'committedBalanceDate', label: 'Step 4 · Commited Balance Date' },
  { key: 'actualBalanceDispatchDate', label: 'Step 4 · Actual Balance Dispatch Date' }
];

export const TNAView: React.FC<TNAViewProps> = ({
  tnaRows,
  onUpdateField,
  onSaveDateWithHistory,
  onEditDateHistoryEntry,
  onDeleteDateHistoryEntry,
  meetingRowByTnaKey,
  editorName,
  setEditorName,
  onUpdateMeetingInline,
  onAddMeetingEntry,
  onEditMeetingEntry,
  onDeleteMeetingEntry,
  onSyncSheet,
  isSyncing,
  syncNotice,
  isFullWidth
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [monthFilter, setMonthFilter] = useState<string>('ALL');
  const [yearFilter, setYearFilter] = useState<string>('ALL');
  const [stageFilter, setStageFilter] = useState<string>('ALL');
  const [colFilters, setColFilters] = useState<Record<string, string[]>>({});
  const [sortConfig, setSortConfig] = useState<{ key: TnaColKey; direction: 'asc' | 'desc' } | null>(null);
  const [orderDirection, setOrderDirection] = useState<'newest' | 'oldest'>(() => {
    try {
      const saved = localStorage.getItem('ginza_fms_order_dir_tna_v1');
      if (saved === 'oldest' || saved === 'newest') return saved;
    } catch {}
    return 'newest';
  });
  const [activeFilterCol, setActiveFilterCol] = useState<TnaColKey | null>(null);
  const [filterSearch, setFilterSearch] = useState('');
  const [isOrderColsFrozen, setIsOrderColsFrozen] = useState<boolean>(() => {
    try {
      return localStorage.getItem(LOCAL_STORAGE_TNA_FREEZE_ORDER_COLS) === 'true';
    } catch {
      return false;
    }
  });

  const handleToggleFreezeOrderCols = () => {
    setIsOrderColsFrozen(prev => {
      const next = !prev;
      try {
        localStorage.setItem(LOCAL_STORAGE_TNA_FREEZE_ORDER_COLS, String(next));
      } catch {
        // Ignore storage quota / private mode errors
      }
      return next;
    });
  };

  // Column Hide / Unhide state (persisted in localStorage)
  const [hiddenCols, setHiddenCols] = useState<Record<string, boolean>>(() => {
    try {
      const saved = localStorage.getItem(LOCAL_STORAGE_TNA_HIDDEN_COLS);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === 'object') return parsed;
      }
    } catch {
      // Ignore invalid JSON / storage errors
    }
    return {};
  });
  const [showColManager, setShowColManager] = useState<boolean>(false);
  const [colManagerSearch, setColManagerSearch] = useState<string>('');

  const persistHiddenCols = (next: Record<string, boolean>) => {
    try {
      localStorage.setItem(LOCAL_STORAGE_TNA_HIDDEN_COLS, JSON.stringify(next));
    } catch {
      // Ignore storage quota / private mode errors
    }
  };

  const handleToggleColumn = (key: TnaColKey) => {
    setHiddenCols(prev => {
      const next = { ...prev };
      if (next[key]) {
        delete next[key];
      } else {
        next[key] = true;
      }
      persistHiddenCols(next);
      return next;
    });
  };

  const handleToggleGroupColumns = (group: TnaColDef['group'], showAllInGroup: boolean) => {
    setHiddenCols(prev => {
      const next = { ...prev };
      TNA_COLUMNS.forEach(col => {
        if (col.group === group) {
          if (showAllInGroup) {
            delete next[col.key];
          } else {
            next[col.key] = true;
          }
        }
      });
      persistHiddenCols(next);
      return next;
    });
  };

  const handleShowAllColumns = () => {
    setHiddenCols({});
    persistHiddenCols({});
  };

  const isColVisible = (key: TnaColKey) => !hiddenCols[key];

  const visibleColumns = useMemo(
    () => TNA_COLUMNS.filter(col => !hiddenCols[col.key]),
    [hiddenCols]
  );

  const hiddenColCount = TNA_COLUMNS.length - visibleColumns.length;

  const groupVisibleCounts = useMemo(() => {
    const counts: Record<TnaColDef['group'], number> = {
      order: 0,
      std_cutting: 0,
      labdip: 0,
      fob: 0,
      dispatch: 0,
      balance: 0,
      meeting: 0
    };
    visibleColumns.forEach(col => {
      counts[col.group] += 1;
    });
    return counts;
  }, [visibleColumns]);

  const frozenLayout = useMemo(() => {
    const leftOffsets: Record<string, number> = { '#': 0 };
    let acc = 34; // '#' column width
    let lastFrozenKey: string = '#';
    for (const col of visibleColumns) {
      if (col.group === 'order') {
        leftOffsets[col.key] = acc;
        acc += col.width;
        lastFrozenKey = col.key;
      }
    }
    return { leftOffsets, lastFrozenKey };
  }, [visibleColumns]);

  // Date + Remark History Card modal state
  const [dateCardTarget, setDateCardTarget] = useState<{
    tnaKey: string;
    altKey: string;
    field: TnaDateFieldKey;
  } | null>(null);
  const [cardDateInput, setCardDateInput] = useState<string>('');
  const [cardRemarkInput, setCardRemarkInput] = useState<string>('');
  const [cardViewMode, setCardViewMode] = useState<'field' | 'all_steps'>('field');
  const [editingDateEntryId, setEditingDateEntryId] = useState<string | null>(null);
  const [editingDateVal, setEditingDateVal] = useState<string>('');
  const [editingRemarkVal, setEditingRemarkVal] = useState<string>('');

  // Meeting Update inline drafts & Card Modal state
  const [meetingDrafts, setMeetingDrafts] = useState<Record<string, string>>({});
  const [meetingCardTnaKey, setMeetingCardTnaKey] = useState<string | null>(null);
  const [meetingNewText, setMeetingNewText] = useState<string>('');
  const [meetingNewDate, setMeetingNewDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [editingMeetingEntryId, setEditingMeetingEntryId] = useState<string | null>(null);
  const [editingMeetingEntryText, setEditingMeetingEntryText] = useState<string>('');

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(50);

  const availableYears = useMemo(() => {
    const years = new Set<string>(['2025', '2026']);
    tnaRows.forEach(r => {
      const p = parseTnaDateParts(r.orderDate);
      if (p && p.year >= 2020 && p.year <= 2035) years.add(String(p.year));
    });
    return Array.from(years).sort((a, b) => Number(b) - Number(a));
  }, [tnaRows]);

  const monthCounts = useMemo(() => {
    const counts: Record<string, number> = { ALL: 0 };
    for (let m = 1; m <= 12; m++) counts[String(m)] = 0;
    tnaRows.forEach(r => {
      const p = parseTnaDateParts(r.orderDate);
      if (yearFilter !== 'ALL' && (!p || String(p.year) !== yearFilter)) return;
      counts.ALL++;
      if (p) counts[String(p.month)] = (counts[String(p.month)] || 0) + 1;
    });
    return counts;
  }, [tnaRows, yearFilter]);

  const filteredRows = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const activeFilterEntries = Object.entries(colFilters).filter(([, vals]) => vals && vals.length > 0);

    let list = tnaRows.filter(row => {
      if (monthFilter !== 'ALL' || yearFilter !== 'ALL') {
        const p = parseTnaDateParts(row.orderDate);
        if (monthFilter !== 'ALL' && (!p || String(p.month) !== monthFilter)) return false;
        if (yearFilter !== 'ALL' && (!p || String(p.year) !== yearFilter)) return false;
      }

      if (stageFilter !== 'ALL') {
        if (stageFilter === 'BLANK') {
          if (row.orderStatus !== '') return false;
        } else if (row.orderStatus !== stageFilter) {
          return false;
        }
      }

      if (q) {
        const linkedMeet = meetingRowByTnaKey[row.tnaKey];
        const hit =
          row.orderNo.toLowerCase().includes(q) ||
          row.customerName.toLowerCase().includes(q) ||
          row.itemName.toLowerCase().includes(q) ||
          row.color.toLowerCase().includes(q) ||
          row.unit.toLowerCase().includes(q) ||
          row.manual.orderRemarks.toLowerCase().includes(q) ||
          row.manual.stdCuttingSentRemark.toLowerCase().includes(q) ||
          row.manual.stdCuttingReceivedRemark.toLowerCase().includes(q) ||
          (linkedMeet?.meetingUpdate || '').toLowerCase().includes(q) ||
          (linkedMeet?.meetingUpdateHistory || []).some(h => h.text.toLowerCase().includes(q));
        if (!hit) return false;
      }

      for (const [colKey, selectedVals] of activeFilterEntries) {
        const val = getTnaCellDisplayValue(row, colKey as TnaColKey, meetingRowByTnaKey) || '(Blank)';
        if (!selectedVals.includes(val)) return false;
      }

      return true;
    });

    if (sortConfig) {
      const colDef = TNA_COLUMNS.find(c => c.key === sortConfig.key);
      list = [...list].sort((a, b) => {
        const va = getTnaCellDisplayValue(a, sortConfig.key, meetingRowByTnaKey);
        const vb = getTnaCellDisplayValue(b, sortConfig.key, meetingRowByTnaKey);
        if (colDef?.isNumeric) {
          const na = parseFloat(va) || 0;
          const nb = parseFloat(vb) || 0;
          return sortConfig.direction === 'asc' ? na - nb : nb - na;
        }
        const cmp = va.localeCompare(vb, undefined, { numeric: true, sensitivity: 'base' });
        return sortConfig.direction === 'asc' ? cmp : -cmp;
      });
    } else if (orderDirection === 'newest') {
      const idxMap = new Map<TnaRowItem, number>();
      list.forEach((row, idx) => idxMap.set(row, idx));
      list = [...list].sort((a, b) => {
        const pA = parseTnaDateParts(a.orderDate);
        const pB = parseTnaDateParts(b.orderDate);
        const msA = pA ? Date.UTC(pA.year, pA.month - 1, pA.day) : 0;
        const msB = pB ? Date.UTC(pB.year, pB.month - 1, pB.day) : 0;
        if (msA !== msB) return msB - msA;
        return (idxMap.get(b) ?? 0) - (idxMap.get(a) ?? 0);
      });
    }

    return list;
  }, [tnaRows, searchTerm, monthFilter, yearFilter, stageFilter, colFilters, sortConfig, orderDirection, meetingRowByTnaKey]);

  const totalPages = Math.max(1, pageSize === 0 ? 1 : Math.ceil(filteredRows.length / pageSize));
  const safePage = Math.min(page, totalPages);

  const paginatedRows = useMemo(() => {
    if (pageSize === 0) return filteredRows;
    const start = (safePage - 1) * pageSize;
    return filteredRows.slice(start, start + pageSize);
  }, [filteredRows, safePage, pageSize]);

  const getUniqueValuesForCol = (colKey: TnaColKey): string[] => {
    const set = new Set<string>();
    tnaRows.forEach(r => {
      const val = getTnaCellDisplayValue(r, colKey, meetingRowByTnaKey) || '(Blank)';
      set.add(val);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
  };

  const hasActiveFilters =
    searchTerm.trim() !== '' ||
    monthFilter !== 'ALL' ||
    yearFilter !== 'ALL' ||
    stageFilter !== 'ALL' ||
    sortConfig !== null ||
    Object.values(colFilters).some(v => v && v.length > 0);

  const handleClearFilters = () => {
    setSearchTerm('');
    setMonthFilter('ALL');
    setYearFilter('ALL');
    setStageFilter('ALL');
    setColFilters({});
    setSortConfig(null);
    setPage(1);
  };

  const handleExportCsv = () => {
    const exportCols = visibleColumns.length > 0 ? visibleColumns : TNA_COLUMNS;
    const headers = exportCols.map(c => c.label);
    const escapeCsv = (v: string | number) => {
      const s = String(v ?? '');
      return `"${s.replace(/"/g, '""')}"`;
    };
    const lines = [
      headers.map(escapeCsv).join(','),
      ...filteredRows.map(row =>
        exportCols.map(col => escapeCsv(getTnaCellDisplayValue(row, col.key, meetingRowByTnaKey))).join(',')
      )
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `TNA_Open_Orders_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleDateChange = (
    row: TnaRowItem,
    field: TnaDateFieldKey,
    htmlVal: string
  ) => {
    const formatted = htmlVal ? toTnaStorageDate(htmlVal) : '';
    onSaveDateWithHistory(row.tnaKey, row.altKey, field, formatted);
  };

  const openDateRemarkCard = (row: TnaRowItem, field: TnaDateFieldKey) => {
    const currentFieldVal = String(row.manual[field] ?? '');
    setDateCardTarget({ tnaKey: row.tnaKey, altKey: row.altKey, field });
    setCardDateInput(toHtmlDateInputValue(currentFieldVal) || new Date().toISOString().slice(0, 10));
    setCardRemarkInput('');
    setCardViewMode('field');
    setEditingDateEntryId(null);
  };

  const activeCardRow = useMemo(() => {
    if (!dateCardTarget) return null;
    return tnaRows.find(r => r.tnaKey === dateCardTarget.tnaKey) || null;
  }, [dateCardTarget, tnaRows]);

  const activeMeetingTnaRow = useMemo(() => {
    if (!meetingCardTnaKey) return null;
    return tnaRows.find(r => r.tnaKey === meetingCardTnaKey) || null;
  }, [meetingCardTnaKey, tnaRows]);

  const activeMeetingMercRow = useMemo(() => {
    if (!meetingCardTnaKey) return null;
    return meetingRowByTnaKey[meetingCardTnaKey] || null;
  }, [meetingCardTnaKey, meetingRowByTnaKey]);

  const getHistoryForField = (m: TnaManualEntry, field: TnaDateFieldKey): TnaDateHistoryEntry[] => {
    if (field === 'labdipRejectionDate') return m.labdipRejectionHistory || [];
    if (field === 'fobRejectionDate') return m.fobRejectionHistory || [];
    return m.stepDateHistory?.[field] || [];
  };

  const renderDelayBadge = (days: number | null, tooltip?: string) => {
    if (days === null) {
      return <span className="text-slate-300 text-[10px]">—</span>;
    }
    const safeDays = Math.max(0, Math.round(days));
    const cls =
      safeDays > 0
        ? 'bg-rose-100 text-rose-800 border-rose-300'
        : 'bg-emerald-100 text-emerald-800 border-emerald-300';
    return (
      <span
        title={tooltip || formatTnaDelayDays(safeDays)}
        className={`inline-block px-1.5 py-0 rounded border font-mono text-[10px] font-bold whitespace-nowrap ${cls}`}
      >
        {formatTnaDelayDays(safeDays)}
      </span>
    );
  };

  const renderStageBadge = (stage: TnaRowItem['orderStatus']) => {
    if (!stage) return <span className="text-slate-300 text-[10px]">—</span>;
    const styleMap: Record<string, string> = {
      'Balance Fabric': 'bg-purple-100 text-purple-900 border-purple-300',
      Dispatch: 'bg-emerald-100 text-emerald-900 border-emerald-300',
      FOB: 'bg-amber-100 text-amber-900 border-amber-300',
      Labdip: 'bg-sky-100 text-sky-900 border-sky-300'
    };
    return (
      <span className={`inline-block px-1.5 py-0.5 rounded border text-[10px] font-bold truncate max-w-full ${styleMap[stage] || ''}`}>
        {stage}
      </span>
    );
  };

  const totalTableWidth = 34 + visibleColumns.reduce((acc, c) => acc + c.width, 0);

  return (
    <div className="space-y-2">
      {/* Compact Horizontal Toolbar (No A..AC letters, No Sheet Script & Link button, No Open Orders badge) */}
      <div className="px-2.5 pt-1.5 pb-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2 overflow-x-auto select-none fms-toolbar-scroll whitespace-nowrap">
        <div className="flex items-center gap-2 shrink-0">
          {/* Search */}
          <div className="relative w-48 sm:w-56 shrink-0">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Search Order No, Customer, Item..."
              value={searchTerm}
              onChange={(e) => { setSearchTerm(e.target.value); setPage(1); }}
              className="w-full pl-7 pr-6 py-1 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-1 focus:ring-emerald-500 text-slate-800 placeholder-slate-400"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => { setSearchTerm(''); setPage(1); }}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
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
              value={monthFilter}
              onChange={(e) => { setMonthFilter(e.target.value); setPage(1); }}
              className="text-xs font-semibold text-slate-800 bg-transparent focus:outline-none cursor-pointer"
            >
              <option value="ALL">All Months ({monthCounts.ALL || 0})</option>
              {MONTH_NAMES.map((mName, i) => (
                <option key={mName} value={String(i + 1)}>
                  {mName} ({monthCounts[String(i + 1)] || 0})
                </option>
              ))}
            </select>
          </div>

          {/* Year Filter */}
          <div className="flex items-center gap-1 bg-white px-2 py-1 rounded-md border border-slate-300 shadow-2xs shrink-0">
            <span className="text-[11px] font-bold text-slate-600">Year:</span>
            <select
              value={yearFilter}
              onChange={(e) => { setYearFilter(e.target.value); setPage(1); }}
              className="text-xs font-semibold text-slate-800 bg-transparent focus:outline-none cursor-pointer"
            >
              <option value="ALL">All Years</option>
              {availableYears.map(yr => (
                <option key={yr} value={yr}>{yr}</option>
              ))}
            </select>
          </div>

          {/* Stage Filter */}
          <div className="flex items-center gap-1 bg-white px-2 py-1 rounded-md border border-slate-300 shadow-2xs shrink-0">
            <span className="text-[11px] font-bold text-slate-600">Stage:</span>
            <select
              value={stageFilter}
              onChange={(e) => { setStageFilter(e.target.value); setPage(1); }}
              className="text-xs font-semibold text-slate-800 bg-transparent focus:outline-none cursor-pointer"
            >
              <option value="ALL">All Stages</option>
              <option value="Labdip">Labdip</option>
              <option value="FOB">FOB</option>
              <option value="Dispatch">Dispatch</option>
              <option value="Balance Fabric">Balance Fabric</option>
              <option value="BLANK">Pending / Blank</option>
            </select>
          </div>

          {/* Sort Direction: New to Old (Default) / Old to New */}
          <div className="flex items-center gap-1 bg-white px-2 py-1 rounded-md border border-slate-300 shadow-2xs shrink-0">
            <ArrowUpDown className="w-3 h-3 text-teal-600 shrink-0" />
            <span className="text-[11px] font-bold text-slate-600">Order:</span>
            <select
              value={orderDirection}
              onChange={(e) => {
                const next = e.target.value as 'newest' | 'oldest';
                setOrderDirection(next);
                try {
                  localStorage.setItem('ginza_fms_order_dir_tna_v1', next);
                } catch {}
                setSortConfig(null);
                setPage(1);
              }}
              className="text-xs font-semibold text-slate-800 bg-transparent focus:outline-none cursor-pointer"
            >
              <option value="newest">New to Old</option>
              <option value="oldest">Old to New</option>
            </select>
          </div>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleClearFilters}
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100 rounded-md cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {syncNotice && (
            <span className="text-[11px] font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded">
              {syncNotice}
            </span>
          )}

          <button
            type="button"
            onClick={() => {
              setColManagerSearch('');
              setShowColManager(true);
            }}
            className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold border rounded-md shadow-2xs cursor-pointer transition-colors ${
              hiddenColCount > 0
                ? 'bg-violet-50 border-violet-300 text-violet-800 hover:bg-violet-100'
                : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
            }`}
            title="Select TNA columns to hide or unhide"
          >
            <Columns className="w-3.5 h-3.5 shrink-0" />
            <span>
              Columns ({visibleColumns.length}/{TNA_COLUMNS.length})
            </span>
          </button>

          <button
            type="button"
            onClick={handleToggleFreezeOrderCols}
            className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold border rounded-md shadow-2xs cursor-pointer transition-colors ${
              isOrderColsFrozen
                ? 'bg-teal-600 text-white border-teal-700 hover:bg-teal-700'
                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
            }`}
            title={
              isOrderColsFrozen
                ? 'Unfreeze Order Date to Order Status columns'
                : 'Freeze Order Date to Order Status columns'
            }
          >
            {isOrderColsFrozen ? (
              <Lock className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <Unlock className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            )}
            <span>{isOrderColsFrozen ? 'Unfreeze Cols' : 'Freeze Cols'}</span>
          </button>

          <button
            type="button"
            onClick={onSyncSheet}
            disabled={isSyncing}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-bold bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white rounded-md shadow-2xs cursor-pointer"
            title="Sync centralized updates with Firebase & Target TNA Google Sheet"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
            <span>{isSyncing ? 'Syncing...' : 'Sync TNA Sheet'}</span>
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold bg-white border border-slate-300 text-slate-700 hover:bg-slate-50 rounded-md shadow-2xs cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-slate-600" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* Main 29-Column TNA Table Grid (ONLY Heading Rows Freeze, Center-Aligned Headings, Left-Aligned Data) */}
      <div
        className={`overflow-x-auto overflow-y-auto ${
          isFullWidth ? 'h-[calc(100vh-215px)] min-h-[360px]' : 'h-[580px] max-h-[72vh]'
        } select-text relative fms-sheet-scroll border border-slate-300 rounded-lg shadow-inner bg-white`}
      >
        <table
          style={{ width: `${totalTableWidth}px` }}
          className="table-fixed border-separate border-spacing-0 text-xs text-left"
        >
          <colgroup>
            <col style={{ width: '34px' }} />
            {visibleColumns.map(col => (
              <col key={col.key} style={{ width: `${col.width}px` }} />
            ))}
          </colgroup>

          {/* Compact 2-Row Sticky Heading (Optional Horizontal Freeze for Order Details & Status) */}
          <thead className="sticky top-0 z-30 select-none">
            {/* Row 1: Group Headers (Compact Height, Center Aligned, Dynamic colSpan for Hidden Columns) */}
            <tr className="text-[10px] font-extrabold leading-tight">
              <th
                colSpan={1 + groupVisibleCounts.order}
                className={`px-1 py-0.5 text-center bg-slate-900 text-slate-100 border-b border-slate-700 ${
                  isOrderColsFrozen
                    ? 'sticky left-0 z-40 border-r-2 border-r-teal-400 shadow-[3px_0_6px_-2px_rgba(0,0,0,0.28)]'
                    : 'border-r'
                }`}
              >
                {groupVisibleCounts.order > 0
                  ? `Order Details & Status${isOrderColsFrozen ? ' (Frozen)' : ''}`
                  : '#'}
              </th>
              {groupVisibleCounts.std_cutting > 0 && (
                <th
                  colSpan={groupVisibleCounts.std_cutting}
                  className="px-1 py-0.5 text-center bg-indigo-900 text-indigo-100 border-r border-b border-indigo-700"
                >
                  Standard Cutting
                </th>
              )}
              {groupVisibleCounts.labdip > 0 && (
                <th
                  colSpan={groupVisibleCounts.labdip}
                  className="px-1 py-0.5 text-center bg-sky-900 text-sky-100 border-r border-b border-sky-700"
                >
                  Step 1. Lapdip
                </th>
              )}
              {groupVisibleCounts.fob > 0 && (
                <th
                  colSpan={groupVisibleCounts.fob}
                  className="px-1 py-0.5 text-center bg-amber-900 text-amber-100 border-r border-b border-amber-700"
                >
                  Step 2. FOB
                </th>
              )}
              {groupVisibleCounts.dispatch > 0 && (
                <th
                  colSpan={groupVisibleCounts.dispatch}
                  className="px-1 py-0.5 text-center bg-emerald-900 text-emerald-100 border-r border-b border-emerald-700"
                >
                  Step 3. Dispatch
                </th>
              )}
              {groupVisibleCounts.balance > 0 && (
                <th
                  colSpan={groupVisibleCounts.balance}
                  className="px-1 py-0.5 text-center bg-purple-900 text-purple-100 border-r border-b border-purple-700"
                >
                  Step 4. Balance fabric ( If goods pending )
                </th>
              )}
              {groupVisibleCounts.meeting > 0 && (
                <th
                  colSpan={groupVisibleCounts.meeting}
                  className="px-1 py-0.5 text-center bg-cyan-900 text-cyan-100 border-b border-cyan-700"
                >
                  Meeting
                </th>
              )}
            </tr>

            {/* Row 2: Column Names ONLY (No A..AC Letters, Compact Height, Center Aligned) */}
            <tr className="text-[10px] font-bold leading-tight bg-slate-800 text-white">
              <th
                style={isOrderColsFrozen ? { left: '0px' } : undefined}
                className={`px-1 py-0.5 text-center border-b-2 border-b-slate-950 bg-slate-800 ${
                  isOrderColsFrozen ? 'sticky z-40' : ''
                } ${
                  isOrderColsFrozen && frozenLayout.lastFrozenKey === '#'
                    ? 'border-r-2 border-r-teal-400 shadow-[3px_0_6px_-2px_rgba(0,0,0,0.28)]'
                    : 'border-r border-slate-700'
                }`}
              >
                #
              </th>
              {visibleColumns.map(col => {
                const isFiltered = colFilters[col.key] && colFilters[col.key].length > 0;
                const isSorted = sortConfig && sortConfig.key === col.key;
                const isFrozenCol = isOrderColsFrozen && col.group === 'order';
                const isFrozenEdge = isFrozenCol && col.key === frozenLayout.lastFrozenKey;
                const bgByGroup =
                  col.group === 'std_cutting'
                    ? 'bg-indigo-950 border-indigo-800'
                    : col.group === 'labdip'
                    ? 'bg-sky-950 border-sky-800'
                    : col.group === 'fob'
                    ? 'bg-amber-950 border-amber-800'
                    : col.group === 'dispatch'
                    ? 'bg-emerald-950 border-emerald-800'
                    : col.group === 'balance'
                    ? 'bg-purple-950 border-purple-800'
                    : col.group === 'meeting'
                    ? 'bg-cyan-950 border-cyan-800'
                    : 'bg-slate-800 border-slate-700';

                return (
                  <th
                    key={col.key}
                    style={
                      isFrozenCol
                        ? { left: `${frozenLayout.leftOffsets[col.key] ?? 0}px` }
                        : undefined
                    }
                    className={`px-1 py-0.5 text-center border-b-2 border-b-slate-950 ${bgByGroup} align-middle ${
                      isFrozenCol ? 'sticky z-40' : 'relative'
                    } ${
                      isFrozenEdge
                        ? 'border-r-2 border-r-teal-400 shadow-[3px_0_6px_-2px_rgba(0,0,0,0.28)]'
                        : 'border-r'
                    }`}
                  >
                    <div className="flex items-center justify-center gap-0.5">
                      <span className="whitespace-normal break-words leading-tight text-center">
                        {col.label}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveFilterCol(activeFilterCol === col.key ? null : col.key);
                          setFilterSearch('');
                        }}
                        className={`p-0.5 rounded shrink-0 cursor-pointer ${
                          isFiltered || isSorted
                            ? 'text-amber-300 bg-slate-900/70'
                            : 'text-slate-400 hover:text-white'
                        }`}
                        title={`Filter / Sort ${col.label}`}
                      >
                        <Filter className="w-2.5 h-2.5" />
                      </button>
                    </div>
                  </th>
                );
              })}
            </tr>
          </thead>

          {/* Body: ALL Data Cells Left-Aligned */}
          <tbody className="font-sans text-[11px] [&_td]:border-b [&_td]:border-b-slate-200">
            {paginatedRows.length === 0 ? (
              <tr>
                <td colSpan={visibleColumns.length + 1} className="py-12 text-center text-slate-500 bg-white">
                  No matching Open orders found in TNA.
                </td>
              </tr>
            ) : (
              paginatedRows.map((row, idx) => {
                const rowNum = (pageSize === 0 ? 0 : (safePage - 1) * pageSize) + idx + 1;
                const m = row.manual;
                const dateInputClass =
                  'w-full px-1 py-0.5 text-[10px] text-left bg-white border border-slate-200 rounded focus:outline-none focus:ring-1 focus:ring-emerald-500 text-slate-800';
                const textInputClass =
                  'w-full px-1 py-0.5 text-[10px] text-left bg-white border border-slate-200 rounded focus:outline-none focus:ring-1 focus:ring-emerald-500 text-slate-800';
                const getFrozenTdCls = (key: string, isStatusTint = false) => {
                  const isEdge = isOrderColsFrozen && frozenLayout.lastFrozenKey === key;
                  if (!isOrderColsFrozen) {
                    return isStatusTint
                      ? 'border-r border-slate-300 bg-slate-50/70'
                      : 'border-r border-slate-200';
                  }
                  return `sticky z-20 ${
                    isStatusTint
                      ? 'bg-slate-50 group-hover:bg-emerald-50'
                      : 'bg-white group-hover:bg-emerald-50'
                  } ${
                    isEdge
                      ? 'border-r-2 border-r-slate-400 shadow-[3px_0_6px_-2px_rgba(0,0,0,0.14)]'
                      : 'border-r border-slate-200'
                  }`;
                };
                const frozenStyle = (key: string) =>
                  isOrderColsFrozen
                    ? { left: `${frozenLayout.leftOffsets[key] ?? 0}px` }
                    : undefined;

                return (
                  <tr key={row.tnaKey} className="group hover:bg-emerald-50/40 transition-colors bg-white">
                    <td
                      style={frozenStyle('#')}
                      className={`px-1 py-0.5 text-left font-mono text-[10px] text-slate-500 ${getFrozenTdCls('#')}`}
                    >
                      {rowNum}
                    </td>
                    {isColVisible('orderDate') && (
                      <td
                        style={frozenStyle('orderDate')}
                        className={`px-1 py-0.5 text-left text-slate-700 font-mono text-[10px] whitespace-nowrap ${getFrozenTdCls('orderDate')}`}
                      >
                        {row.orderDate || '—'}
                      </td>
                    )}
                    {isColVisible('orderNo') && (
                      <td
                        style={frozenStyle('orderNo')}
                        className={`px-1 py-0.5 text-left font-semibold text-blue-900 truncate ${getFrozenTdCls('orderNo')}`}
                        title={row.orderNo}
                      >
                        {row.orderNo || '—'}
                      </td>
                    )}
                    {isColVisible('customerName') && (
                      <td
                        style={frozenStyle('customerName')}
                        className={`px-1 py-0.5 text-left font-medium text-slate-900 truncate ${getFrozenTdCls('customerName')}`}
                        title={row.customerName}
                      >
                        {row.customerName || '—'}
                      </td>
                    )}
                    {isColVisible('itemName') && (
                      <td
                        style={frozenStyle('itemName')}
                        className={`px-1 py-0.5 text-left text-slate-800 truncate ${getFrozenTdCls('itemName')}`}
                        title={row.itemName}
                      >
                        {row.itemName}
                      </td>
                    )}
                    {isColVisible('color') && (
                      <td
                        style={frozenStyle('color')}
                        className={`px-1 py-0.5 text-left text-slate-700 truncate ${getFrozenTdCls('color')}`}
                        title={row.color}
                      >
                        {row.color || '—'}
                      </td>
                    )}
                    {isColVisible('width') && (
                      <td
                        style={frozenStyle('width')}
                        className={`px-1 py-0.5 text-left text-slate-700 truncate ${getFrozenTdCls('width')}`}
                        title={row.width}
                      >
                        {row.width || '—'}
                      </td>
                    )}
                    {isColVisible('unit') && (
                      <td
                        style={frozenStyle('unit')}
                        className={`px-1 py-0.5 text-left text-slate-700 truncate ${getFrozenTdCls('unit')}`}
                        title={row.unit}
                      >
                        {row.unit || '—'}
                      </td>
                    )}
                    {isColVisible('qty') && (
                      <td
                        style={frozenStyle('qty')}
                        className={`px-1 py-0.5 text-left font-mono font-semibold text-slate-800 ${getFrozenTdCls('qty')}`}
                      >
                        {row.qty}
                      </td>
                    )}
                    {isColVisible('unitOfItem') && (
                      <td
                        style={frozenStyle('unitOfItem')}
                        className={`px-1 py-0.5 text-left text-slate-600 truncate ${getFrozenTdCls('unitOfItem')}`}
                      >
                        {row.unitOfItem || '—'}
                      </td>
                    )}
                    {isColVisible('deliveryDate') && (
                      <td
                        style={frozenStyle('deliveryDate')}
                        className={`px-1 py-0.5 text-left font-mono text-[10px] text-slate-700 whitespace-nowrap ${getFrozenTdCls('deliveryDate')}`}
                      >
                        {row.deliveryDate || '—'}
                      </td>
                    )}
                    {isColVisible('orderStatus') && (
                      <td
                        style={frozenStyle('orderStatus')}
                        className={`px-1 py-0.5 text-left ${getFrozenTdCls('orderStatus', true)}`}
                      >
                        {renderStageBadge(row.orderStatus)}
                      </td>
                    )}

                    {/* Standard Cutting: Sent Date & Received Date (Date picker + '+' button for multiple editable remarks) */}
                    {isColVisible('stdCuttingSent') && (
                      <td className="px-1 py-0.5 text-left border-r border-slate-200 bg-indigo-50/25">
                        {(() => {
                          const sentHist = m.stepDateHistory?.stdCuttingSentDate || [];
                          const latestSentRemark =
                            sentHist.length > 0
                              ? sentHist[sentHist.length - 1].remark
                              : m.stdCuttingSentRemark || '';
                          const sentBadgeCount =
                            sentHist.length > 0 ? sentHist.length : m.stdCuttingSentRemark.trim() ? 1 : 0;
                          return (
                            <div className="flex items-center gap-0.5">
                              <input
                                type="date"
                                value={toHtmlDateInputValue(m.stdCuttingSentDate)}
                                onChange={(e) => handleDateChange(row, 'stdCuttingSentDate', e.target.value)}
                                className={`${dateInputClass} flex-1 min-w-0`}
                                title={
                                  latestSentRemark
                                    ? `Latest Remark: ${latestSentRemark} (${sentBadgeCount} saved)`
                                    : 'Standard Cutting Sent Date'
                                }
                              />
                              <button
                                type="button"
                                onClick={() => openDateRemarkCard(row, 'stdCuttingSentDate')}
                                className={`shrink-0 h-5 min-w-[20px] px-1 rounded border text-[10px] font-extrabold inline-flex items-center justify-center cursor-pointer transition-colors ${
                                  sentBadgeCount > 0
                                    ? 'bg-indigo-600 text-white border-indigo-700 hover:bg-indigo-700'
                                    : 'bg-indigo-100 text-indigo-800 border-indigo-300 hover:bg-indigo-200'
                                }`}
                                title="Add / Edit Sent Date Remarks & History"
                              >
                                {sentBadgeCount > 0 ? `+${sentBadgeCount}` : '+'}
                              </button>
                            </div>
                          );
                        })()}
                      </td>
                    )}
                    {isColVisible('stdCuttingReceived') && (
                      <td className="px-1 py-0.5 text-left border-r border-slate-300 bg-indigo-50/25">
                        {(() => {
                          const recHist = m.stepDateHistory?.stdCuttingReceivedDate || [];
                          const latestRecRemark =
                            recHist.length > 0
                              ? recHist[recHist.length - 1].remark
                              : m.stdCuttingReceivedRemark || '';
                          const recBadgeCount =
                            recHist.length > 0 ? recHist.length : m.stdCuttingReceivedRemark.trim() ? 1 : 0;
                          return (
                            <div className="flex items-center gap-0.5">
                              <input
                                type="date"
                                value={toHtmlDateInputValue(m.stdCuttingReceivedDate)}
                                onChange={(e) => handleDateChange(row, 'stdCuttingReceivedDate', e.target.value)}
                                className={`${dateInputClass} flex-1 min-w-0`}
                                title={
                                  latestRecRemark
                                    ? `Latest Remark: ${latestRecRemark} (${recBadgeCount} saved)`
                                    : 'Standard Cutting Received Date'
                                }
                              />
                              <button
                                type="button"
                                onClick={() => openDateRemarkCard(row, 'stdCuttingReceivedDate')}
                                className={`shrink-0 h-5 min-w-[20px] px-1 rounded border text-[10px] font-extrabold inline-flex items-center justify-center cursor-pointer transition-colors ${
                                  recBadgeCount > 0
                                    ? 'bg-indigo-600 text-white border-indigo-700 hover:bg-indigo-700'
                                    : 'bg-indigo-100 text-indigo-800 border-indigo-300 hover:bg-indigo-200'
                                }`}
                                title="Add / Edit Received Date Remarks & History"
                              >
                                {recBadgeCount > 0 ? `+${recBadgeCount}` : '+'}
                              </button>
                            </div>
                          );
                        })()}
                      </td>
                    )}

                    {/* Step 1. Lapdip */}
                    {isColVisible('labdipCommittedDate') && (
                      <td className="px-1 py-0.5 text-left border-r border-slate-200 bg-sky-50/20">
                        <input
                          type="date"
                          value={toHtmlDateInputValue(m.labdipCommittedDate)}
                          onChange={(e) => handleDateChange(row, 'labdipCommittedDate', e.target.value)}
                          className={dateInputClass}
                        />
                      </td>
                    )}
                    {isColVisible('labdipActualDate') && (
                      <td className="px-1 py-0.5 text-left border-r border-slate-200 bg-sky-50/20">
                        <input
                          type="date"
                          value={toHtmlDateInputValue(m.labdipActualDate)}
                          onChange={(e) => handleDateChange(row, 'labdipActualDate', e.target.value)}
                          className={dateInputClass}
                        />
                      </td>
                    )}
                    {isColVisible('labdipRejectionDate') && (
                      <td className="px-1 py-0.5 text-left border-r border-slate-200 bg-sky-50/20">
                        {(() => {
                          const labRejHist = m.labdipRejectionHistory || [];
                          const latestRejRemark = labRejHist.length > 0 ? labRejHist[labRejHist.length - 1].remark : '';
                          return (
                            <div className="flex items-center gap-0.5">
                              <input
                                type="date"
                                value={toHtmlDateInputValue(m.labdipRejectionDate)}
                                onChange={(e) => handleDateChange(row, 'labdipRejectionDate', e.target.value)}
                                className={`${dateInputClass} flex-1 min-w-0`}
                                title={
                                  latestRejRemark
                                    ? `Remark: ${latestRejRemark} (${labRejHist.length} saved)`
                                    : 'Labdip Rejection Date'
                                }
                              />
                              <button
                                type="button"
                                onClick={() => openDateRemarkCard(row, 'labdipRejectionDate')}
                                className={`shrink-0 h-5 min-w-[20px] px-1 rounded border text-[10px] font-extrabold inline-flex items-center justify-center cursor-pointer transition-colors ${
                                  labRejHist.length > 0
                                    ? 'bg-sky-600 text-white border-sky-700 hover:bg-sky-700'
                                    : 'bg-sky-100 text-sky-800 border-sky-300 hover:bg-sky-200'
                                }`}
                                title="Add Rejection Date & Remark / View Old Dates"
                              >
                                {labRejHist.length > 0 ? `+${labRejHist.length}` : '+'}
                              </button>
                            </div>
                          );
                        })()}
                      </td>
                    )}
                    {isColVisible('labdipApprovalDate') && (
                      <td className="px-1 py-0.5 text-left border-r border-slate-200 bg-sky-50/20">
                        <input
                          type="date"
                          value={toHtmlDateInputValue(m.labdipApprovalDate)}
                          onChange={(e) => handleDateChange(row, 'labdipApprovalDate', e.target.value)}
                          className={dateInputClass}
                        />
                      </td>
                    )}
                    {isColVisible('labdipDelayDays') && (
                      <td className="px-1 py-0.5 text-left border-r border-slate-300 bg-sky-50/40">
                        {renderDelayBadge(
                          row.labdipDelayDays,
                          buildTnaStageDelayTooltip(
                            'Labdip',
                            m.labdipCommittedDate,
                            m.labdipActualDate,
                            m.labdipApprovalDate
                          )
                        )}
                      </td>
                    )}

                    {/* Step 2. FOB */}
                    {isColVisible('fobCommittedDate') && (
                      <td className="px-1 py-0.5 text-left border-r border-slate-200 bg-amber-50/20">
                        <input
                          type="date"
                          value={toHtmlDateInputValue(m.fobCommittedDate)}
                          onChange={(e) => handleDateChange(row, 'fobCommittedDate', e.target.value)}
                          className={dateInputClass}
                        />
                      </td>
                    )}
                    {isColVisible('fobActualDate') && (
                      <td className="px-1 py-0.5 text-left border-r border-slate-200 bg-amber-50/20">
                        <input
                          type="date"
                          value={toHtmlDateInputValue(m.fobActualDate)}
                          onChange={(e) => handleDateChange(row, 'fobActualDate', e.target.value)}
                          className={dateInputClass}
                        />
                      </td>
                    )}
                    {isColVisible('fobRejectionDate') && (
                      <td className="px-1 py-0.5 text-left border-r border-slate-200 bg-amber-50/20">
                        {(() => {
                          const fobRejHist = m.fobRejectionHistory || [];
                          const latestFobRemark = fobRejHist.length > 0 ? fobRejHist[fobRejHist.length - 1].remark : '';
                          return (
                            <div className="flex items-center gap-0.5">
                              <input
                                type="date"
                                value={toHtmlDateInputValue(m.fobRejectionDate)}
                                onChange={(e) => handleDateChange(row, 'fobRejectionDate', e.target.value)}
                                className={`${dateInputClass} flex-1 min-w-0`}
                                title={
                                  latestFobRemark
                                    ? `Remark: ${latestFobRemark} (${fobRejHist.length} saved)`
                                    : 'FOB Rejection Date'
                                }
                              />
                              <button
                                type="button"
                                onClick={() => openDateRemarkCard(row, 'fobRejectionDate')}
                                className={`shrink-0 h-5 min-w-[20px] px-1 rounded border text-[10px] font-extrabold inline-flex items-center justify-center cursor-pointer transition-colors ${
                                  fobRejHist.length > 0
                                    ? 'bg-amber-600 text-white border-amber-700 hover:bg-amber-700'
                                    : 'bg-amber-100 text-amber-900 border-amber-300 hover:bg-amber-200'
                                }`}
                                title="Add FOB Rejection Date & Remark / View Old Dates"
                              >
                                {fobRejHist.length > 0 ? `+${fobRejHist.length}` : '+'}
                              </button>
                            </div>
                          );
                        })()}
                      </td>
                    )}
                    {isColVisible('fobApprovalDate') && (
                      <td className="px-1 py-0.5 text-left border-r border-slate-200 bg-amber-50/20">
                        <input
                          type="date"
                          value={toHtmlDateInputValue(m.fobApprovalDate)}
                          onChange={(e) => handleDateChange(row, 'fobApprovalDate', e.target.value)}
                          className={dateInputClass}
                        />
                      </td>
                    )}
                    {isColVisible('fobDelayDays') && (
                      <td className="px-1 py-0.5 text-left border-r border-slate-300 bg-amber-50/40">
                        {renderDelayBadge(
                          row.fobDelayDays,
                          buildTnaStageDelayTooltip(
                            'FOB',
                            m.fobCommittedDate,
                            m.fobActualDate,
                            m.fobApprovalDate
                          )
                        )}
                      </td>
                    )}

                    {/* Step 3. Dispatch */}
                    {isColVisible('actualDispatchDate') && (
                      <td className="px-1 py-0.5 text-left border-r border-slate-200 bg-emerald-50/20">
                        <input
                          type="date"
                          value={toHtmlDateInputValue(m.actualDispatchDate)}
                          onChange={(e) => handleDateChange(row, 'actualDispatchDate', e.target.value)}
                          className={dateInputClass}
                        />
                      </td>
                    )}
                    {isColVisible('totalDispatchedQty') && (
                      <td className="px-1 py-0.5 text-left border-r border-slate-300 bg-emerald-50/20">
                        <input
                          type="text"
                          value={m.totalDispatchedQty}
                          onChange={(e) => onUpdateField(row.tnaKey, row.altKey, 'totalDispatchedQty', e.target.value)}
                          placeholder="0"
                          title="Live synced with Order Automation Dispatch Qty (Col Y) & Merc Meetings Disp (Y)"
                          className={textInputClass}
                        />
                      </td>
                    )}

                    {/* Step 4. Balance Fabric */}
                    {isColVisible('pendingQty') && (
                      <td className="px-1 py-0.5 text-left border-r border-slate-200 bg-purple-50/20">
                        <input
                          type="text"
                          value={m.pendingQty}
                          onChange={(e) => onUpdateField(row.tnaKey, row.altKey, 'pendingQty', e.target.value)}
                          placeholder={
                            row.automationBalanceQty !== undefined
                              ? String(row.automationBalanceQty)
                              : String(row.qty || 0)
                          }
                          title="Live synced with Order Automation Balance Qty (Col Z = Total Qty - Dispatch Qty)"
                          className={textInputClass}
                        />
                      </td>
                    )}
                    {isColVisible('committedBalanceDate') && (
                      <td className="px-1 py-0.5 text-left border-r border-slate-200 bg-purple-50/20">
                        <input
                          type="date"
                          value={toHtmlDateInputValue(m.committedBalanceDate)}
                          onChange={(e) => handleDateChange(row, 'committedBalanceDate', e.target.value)}
                          className={dateInputClass}
                        />
                      </td>
                    )}
                    {isColVisible('actualBalanceDispatchDate') && (
                      <td className="px-1 py-0.5 text-left border-r border-slate-200 bg-purple-50/20">
                        <input
                          type="date"
                          value={toHtmlDateInputValue(m.actualBalanceDispatchDate)}
                          onChange={(e) => handleDateChange(row, 'actualBalanceDispatchDate', e.target.value)}
                          className={dateInputClass}
                        />
                      </td>
                    )}
                    {isColVisible('balanceDispatchQty') && (
                      <td className="px-1 py-0.5 text-left border-r border-slate-200 bg-purple-50/20">
                        <input
                          type="text"
                          value={m.balanceDispatchQty}
                          onChange={(e) => onUpdateField(row.tnaKey, row.altKey, 'balanceDispatchQty', e.target.value)}
                          placeholder="0"
                          className={textInputClass}
                        />
                      </td>
                    )}
                    {isColVisible('orderRemarks') && (
                      <td className="px-1 py-0.5 text-left border-r border-slate-200 bg-purple-50/20">
                        <input
                          type="text"
                          value={m.orderRemarks}
                          onChange={(e) => onUpdateField(row.tnaKey, row.altKey, 'orderRemarks', e.target.value)}
                          placeholder="Remarks..."
                          className={textInputClass}
                        />
                      </td>
                    )}
                    {isColVisible('balanceDelayDays') && (
                      <td className="px-1 py-0.5 text-left border-r border-slate-300 bg-purple-50/40">
                        {renderDelayBadge(
                          row.balanceDelayDays,
                          row.balanceDelayDays !== null
                            ? `Committed Balance → Actual Dispatch: ${formatTnaDelayDays(row.balanceDelayDays)}`
                            : undefined
                        )}
                      </td>
                    )}

                    {/* Meeting Update (Synced 2-way with Merc Meetings + Firebase) */}
                    {isColVisible('meetingUpdate') && (
                      <td className="px-1 py-0.5 text-left bg-cyan-50/25">
                        {(() => {
                          const mercRow = meetingRowByTnaKey[row.tnaKey];
                          if (!mercRow) return <span className="text-slate-300 text-[10px]">—</span>;
                          const meetHist = mercRow.meetingUpdateHistory || [];
                          const latestMeet = meetHist.length > 0 ? meetHist[meetHist.length - 1] : null;
                          const draftVal = meetingDrafts[row.tnaKey] ?? mercRow.meetingUpdate;
                          return (
                            <div>
                              <div className="flex items-center gap-0.5">
                                <input
                                  type="text"
                                  value={draftVal}
                                  onChange={(e) =>
                                    setMeetingDrafts(prev => ({ ...prev, [row.tnaKey]: e.target.value }))
                                  }
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                                  }}
                                  onBlur={() => {
                                    const nextText = (meetingDrafts[row.tnaKey] ?? mercRow.meetingUpdate).trim();
                                    if (nextText !== mercRow.meetingUpdate.trim()) {
                                      onUpdateMeetingInline(mercRow, nextText, editorName.trim() || 'User');
                                    }
                                    setMeetingDrafts(prev => {
                                      const copy = { ...prev };
                                      delete copy[row.tnaKey];
                                      return copy;
                                    });
                                  }}
                                  placeholder="Meeting update..."
                                  title={
                                    latestMeet
                                      ? `Last by ${latestMeet.editorName} (${latestMeet.timestamp}) — Click + for all ${meetHist.length} updates`
                                      : mercRow.meetingUpdate || 'Type Meeting Update or click + for history'
                                  }
                                  className="flex-1 min-w-0 px-1.5 py-0.5 text-[10px] bg-white border border-slate-300 rounded focus:outline-none focus:ring-1 focus:ring-cyan-500 text-slate-900 placeholder-slate-400"
                                />
                                <button
                                  type="button"
                                  onClick={() => {
                                    setMeetingCardTnaKey(row.tnaKey);
                                    setMeetingNewText('');
                                    setMeetingNewDate(new Date().toISOString().slice(0, 10));
                                    setEditingMeetingEntryId(null);
                                  }}
                                  className={`shrink-0 h-5 min-w-[20px] px-1 rounded border text-[9.5px] font-extrabold inline-flex items-center justify-center cursor-pointer transition-colors ${
                                    meetHist.length > 0
                                      ? 'bg-cyan-700 text-white border-cyan-800 hover:bg-cyan-800'
                                      : 'bg-cyan-100 text-cyan-900 border-cyan-300 hover:bg-cyan-200'
                                  }`}
                                  title="Add / Edit Meeting Updates & View Full Log"
                                >
                                  {meetHist.length > 0 ? `+${meetHist.length}` : '+'}
                                </button>
                              </div>
                              {latestMeet && (
                                <div className="text-[8.5px] text-slate-500 truncate mt-0.5 font-mono tabular-nums max-w-[190px]">
                                  {latestMeet.editorName} · {latestMeet.timestamp}
                                </div>
                              )}
                            </div>
                          );
                        })()}
                      </td>
                    )}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Column Filter / Sort Popover Modal (No A..AC letters) */}
      {activeFilterCol && (
        <div className="fixed inset-0 z-50 bg-black/25 flex items-center justify-center p-4" onClick={() => setActiveFilterCol(null)}>
          <div
            className="bg-white rounded-xl shadow-2xl border border-slate-200 w-72 p-3 text-xs space-y-2.5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <span className="font-bold text-slate-900">
                {TNA_COLUMNS.find(c => c.key === activeFilterCol)?.label}
              </span>
              <button
                type="button"
                onClick={() => setActiveFilterCol(null)}
                className="text-slate-400 hover:text-slate-700 font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => { setSortConfig({ key: activeFilterCol, direction: 'asc' }); setActiveFilterCol(null); }}
                className="flex items-center justify-center gap-1 px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-800 font-semibold cursor-pointer"
              >
                <ArrowUpDown className="w-3 h-3" /> Sort A→Z
              </button>
              <button
                type="button"
                onClick={() => { setSortConfig({ key: activeFilterCol, direction: 'desc' }); setActiveFilterCol(null); }}
                className="flex items-center justify-center gap-1 px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-800 font-semibold cursor-pointer"
              >
                <ArrowUpDown className="w-3 h-3" /> Sort Z→A
              </button>
            </div>

            <input
              type="text"
              placeholder="Search values..."
              value={filterSearch}
              onChange={(e) => setFilterSearch(e.target.value)}
              className="w-full px-2 py-1 border border-slate-300 rounded text-xs focus:outline-none focus:ring-1 focus:ring-emerald-500"
            />

            <div className="max-h-48 overflow-y-auto border border-slate-200 rounded p-1 space-y-0.5">
              {getUniqueValuesForCol(activeFilterCol)
                .filter(v => v.toLowerCase().includes(filterSearch.toLowerCase()))
                .slice(0, 200)
                .map(val => {
                  const selected = colFilters[activeFilterCol] || [];
                  const checked = selected.includes(val);
                  return (
                    <label
                      key={val}
                      className="flex items-center gap-1.5 px-1.5 py-1 hover:bg-slate-50 rounded cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => {
                          const next = checked
                            ? selected.filter(x => x !== val)
                            : [...selected, val];
                          setColFilters(prev => ({ ...prev, [activeFilterCol]: next }));
                          setPage(1);
                        }}
                        className="rounded border-slate-300 text-emerald-600"
                      />
                      <span className="truncate text-slate-800">{val}</span>
                    </label>
                  );
                })}
            </div>

            <div className="flex items-center justify-between pt-1">
              <button
                type="button"
                onClick={() => {
                  setColFilters(prev => ({ ...prev, [activeFilterCol]: [] }));
                  setPage(1);
                }}
                className="text-rose-600 font-semibold hover:underline cursor-pointer"
              >
                Clear Filter
              </button>
              <button
                type="button"
                onClick={() => setActiveFilterCol(null)}
                className="px-3 py-1 bg-emerald-700 text-white font-bold rounded hover:bg-emerald-800 cursor-pointer"
              >
                Apply
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Date + Remark Card Modal (for Rejection Dates & All Step 1-4 Date History) */}
      {dateCardTarget && activeCardRow && (
        <div
          className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[1px] flex items-center justify-center p-4"
          onClick={() => setDateCardTarget(null)}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg overflow-hidden text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Card Header */}
            <div className="px-4 py-3 bg-slate-900 text-white flex items-center justify-between">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <History className="w-4 h-4 text-sky-400 shrink-0" />
                  <span className="font-bold text-sm truncate">
                    Date &amp; Remark Card
                  </span>
                </div>
                <p className="text-[11px] text-slate-300 truncate mt-0.5">
                  {activeCardRow.orderNo || 'Order'} · {activeCardRow.customerName} · {activeCardRow.itemName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDateCardTarget(null)}
                className="p-1 text-slate-400 hover:text-white rounded cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-4 max-h-[80vh] overflow-y-auto">
              {/* Step Field Selector & View Switch */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <select
                  value={dateCardTarget.field}
                  onChange={(e) => {
                    const nextField = e.target.value as TnaDateFieldKey;
                    setDateCardTarget({ ...dateCardTarget, field: nextField });
                    const curVal = String(activeCardRow.manual[nextField] ?? '');
                    setCardDateInput(toHtmlDateInputValue(curVal) || new Date().toISOString().slice(0, 10));
                    setCardViewMode('field');
                  }}
                  className="flex-1 min-w-[200px] px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg font-bold text-slate-800 focus:outline-none focus:ring-1 focus:ring-sky-500 cursor-pointer"
                >
                  {STEP_DATE_FIELDS.map(f => (
                    <option key={f.key} value={f.key}>
                      {f.label}
                    </option>
                  ))}
                </select>

                <div className="flex items-center bg-slate-100 rounded-lg p-0.5 border border-slate-200">
                  <button
                    type="button"
                    onClick={() => setCardViewMode('field')}
                    className={`px-2.5 py-1 rounded-md font-bold cursor-pointer ${
                      cardViewMode === 'field' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                    }`}
                  >
                    Selected Step
                  </button>
                  <button
                    type="button"
                    onClick={() => setCardViewMode('all_steps')}
                    className={`px-2.5 py-1 rounded-md font-bold cursor-pointer ${
                      cardViewMode === 'all_steps' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                    }`}
                  >
                    All Steps 1–4 Log
                  </button>
                </div>
              </div>

              {/* Add New Date + Remark Form (Saves old date in card & updates upper cell to new date) */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!cardDateInput) return;
                  const formatted = toTnaStorageDate(cardDateInput);
                  onSaveDateWithHistory(
                    activeCardRow.tnaKey,
                    activeCardRow.altKey,
                    dateCardTarget.field,
                    formatted,
                    cardRemarkInput.trim(),
                    true
                  );
                  setCardRemarkInput('');
                }}
                className="p-3 rounded-xl bg-sky-50/70 border border-sky-200 space-y-2.5"
              >
                <div className="flex items-center justify-between">
                  <span className="font-bold text-sky-950 flex items-center gap-1">
                    <Plus className="w-3.5 h-3.5 text-sky-700" />
                    Add New Date &amp; Remark
                  </span>
                  <span className="text-[10px] text-sky-800 font-medium">
                    Current cell shows: <strong>{String(activeCardRow.manual[dateCardTarget.field] || 'Blank')}</strong>
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 mb-0.5">New Date</label>
                    <input
                      type="date"
                      required
                      value={cardDateInput}
                      onChange={(e) => setCardDateInput(e.target.value)}
                      className="w-full px-2 py-1.5 bg-white border border-slate-300 rounded-lg text-xs text-slate-900 focus:outline-none focus:ring-1 focus:ring-sky-500"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[10px] font-bold text-slate-600 mb-0.5">Remark</label>
                    <input
                      type="text"
                      value={cardRemarkInput}
                      onChange={(e) => setCardRemarkInput(e.target.value)}
                      placeholder="Enter rejection / date remark..."
                      className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs text-slate-900 focus:outline-none focus:ring-1 focus:ring-sky-500"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between pt-1">
                  <span className="text-[10px] text-slate-500">
                    Upper table cell me sirf latest date dikhegi; purani date card me save rahegi.
                  </span>
                  <button
                    type="submit"
                    className="px-3.5 py-1.5 bg-sky-700 hover:bg-sky-800 text-white font-bold rounded-lg shadow-2xs cursor-pointer shrink-0"
                  >
                    Save Date &amp; Remark
                  </button>
                </div>
              </form>

              {/* Saved Dates & Remarks History List */}
              {cardViewMode === 'field' ? (
                <div className="space-y-2">
                  <div className="font-bold text-slate-800 flex items-center justify-between">
                    <span>
                      Saved History ({getHistoryForField(activeCardRow.manual, dateCardTarget.field).length})
                    </span>
                  </div>
                  {(() => {
                    const list = getHistoryForField(activeCardRow.manual, dateCardTarget.field);
                    const legacyStdRemark =
                      dateCardTarget.field === 'stdCuttingSentDate'
                        ? activeCardRow.manual.stdCuttingSentRemark.trim()
                        : dateCardTarget.field === 'stdCuttingReceivedDate'
                        ? activeCardRow.manual.stdCuttingReceivedRemark.trim()
                        : '';
                    if (list.length === 0 && !legacyStdRemark) {
                      return (
                        <div className="p-4 text-center text-slate-400 bg-slate-50 rounded-lg border border-dashed border-slate-200">
                          No remarks or date updates saved yet. Add a Date &amp; Remark above.
                        </div>
                      );
                    }
                    return (
                      <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                        {[...list].reverse().map((entry, revIdx) => {
                          const isCurrent = revIdx === 0 && entry.date === String(activeCardRow.manual[dateCardTarget.field] || '');
                          const isEditingThis = editingDateEntryId === entry.id;
                          return (
                            <div
                              key={entry.id}
                              className={`p-2.5 rounded-lg border flex items-start justify-between gap-2 ${
                                isCurrent
                                  ? 'bg-emerald-50/70 border-emerald-300'
                                  : 'bg-slate-50 border-slate-200'
                              }`}
                            >
                              {isEditingThis ? (
                                <div className="flex-1 min-w-0 space-y-1.5">
                                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                                    <input
                                      type="date"
                                      value={editingDateVal}
                                      onChange={(e) => setEditingDateVal(e.target.value)}
                                      className="px-2 py-1 bg-white border border-sky-400 rounded text-[11px] text-slate-900 focus:outline-none focus:ring-1 focus:ring-sky-500"
                                    />
                                    <input
                                      type="text"
                                      value={editingRemarkVal}
                                      onChange={(e) => setEditingRemarkVal(e.target.value)}
                                      placeholder="Edit remark..."
                                      className="sm:col-span-2 px-2 py-1 bg-white border border-sky-400 rounded text-[11px] text-slate-900 focus:outline-none focus:ring-1 focus:ring-sky-500"
                                    />
                                  </div>
                                  <div className="flex items-center justify-end gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => setEditingDateEntryId(null)}
                                      className="px-2 py-0.5 text-[10px] font-semibold bg-white border border-slate-300 text-slate-600 rounded hover:bg-slate-100 cursor-pointer"
                                    >
                                      Cancel
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        onEditDateHistoryEntry(
                                          activeCardRow.tnaKey,
                                          activeCardRow.altKey,
                                          dateCardTarget.field,
                                          entry.id,
                                          editingDateVal ? toTnaStorageDate(editingDateVal) : entry.date,
                                          editingRemarkVal
                                        );
                                        setEditingDateEntryId(null);
                                      }}
                                      className="inline-flex items-center gap-1 px-2.5 py-0.5 text-[10px] font-bold bg-emerald-600 hover:bg-emerald-700 text-white rounded cursor-pointer"
                                    >
                                      <Check className="w-3 h-3" /> Save
                                    </button>
                                  </div>
                                </div>
                              ) : (
                                <>
                                  <div className="min-w-0 space-y-0.5">
                                    <div className="flex items-center gap-1.5">
                                      <span className="font-mono font-bold text-slate-900 bg-white px-1.5 py-0.5 rounded border border-slate-300">
                                        {entry.date}
                                      </span>
                                      {isCurrent ? (
                                        <span className="text-[10px] px-1.5 py-0 rounded bg-emerald-600 text-white font-bold">
                                          Current (Shown)
                                        </span>
                                      ) : (
                                        <span className="text-[10px] px-1.5 py-0 rounded bg-slate-200 text-slate-700 font-semibold">
                                          Entry #{list.length - revIdx}
                                        </span>
                                      )}
                                    </div>
                                    {entry.remark ? (
                                      <p className="text-slate-700 break-words pt-0.5">{entry.remark}</p>
                                    ) : (
                                      <p className="text-slate-400 italic pt-0.5">No remark added</p>
                                    )}
                                  </div>
                                  <div className="flex items-center gap-0.5 shrink-0">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditingDateEntryId(entry.id);
                                        setEditingDateVal(toHtmlDateInputValue(entry.date));
                                        setEditingRemarkVal(entry.remark || '');
                                      }}
                                      className="p-1 text-slate-400 hover:text-sky-600 rounded cursor-pointer"
                                      title="Edit this date / remark"
                                    >
                                      <Pencil className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        onDeleteDateHistoryEntry(
                                          activeCardRow.tnaKey,
                                          activeCardRow.altKey,
                                          dateCardTarget.field,
                                          entry.id
                                        )
                                      }
                                      className="p-1 text-slate-400 hover:text-rose-600 rounded cursor-pointer"
                                      title="Delete this history entry"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                </>
                              )}
                            </div>
                          );
                        })}
                        {list.length === 0 && legacyStdRemark && (
                          <div className="p-2.5 rounded-lg border bg-amber-50/60 border-amber-200 space-y-0.5">
                            <span className="text-[10px] font-bold text-amber-900">Saved Remark</span>
                            <p className="text-slate-800 break-words">{legacyStdRemark}</p>
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>
              ) : (
                <div className="space-y-2">
                  <span className="font-bold text-slate-800 block">
                    All Date &amp; Remark Updates
                  </span>
                  <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                    {STEP_DATE_FIELDS.map(sf => {
                      const entries = getHistoryForField(activeCardRow.manual, sf.key);
                      const curVal = String(activeCardRow.manual[sf.key] ?? '');
                      if (!curVal && entries.length === 0) return null;
                      return (
                        <div key={sf.key} className="p-2 rounded-lg border border-slate-200 bg-slate-50 space-y-1">
                          <div className="flex items-center justify-between">
                            <span className="font-bold text-slate-800">{sf.label}</span>
                            <span className="font-mono font-bold text-emerald-800 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200">
                              Current: {curVal || '—'}
                            </span>
                          </div>
                          {entries.length > 0 && (
                            <div className="flex flex-wrap gap-1 pt-0.5">
                              {entries.map((en, i) => (
                                <span
                                  key={en.id}
                                  className="text-[10px] bg-white border border-slate-300 rounded px-1.5 py-0.5 text-slate-700"
                                  title={en.remark || 'Old date'}
                                >
                                  #{i + 1}: <strong>{en.date}</strong>{en.remark ? ` — ${en.remark}` : ''}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Meeting Update Log Card Modal (Live 2-Way Synced with Merc Meetings & Firebase) */}
      {meetingCardTnaKey && activeMeetingTnaRow && activeMeetingMercRow && (
        <div
          className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[1px] flex items-center justify-center p-4"
          onClick={() => setMeetingCardTnaKey(null)}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg overflow-hidden text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 bg-cyan-950 text-white flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <MessageSquare className="w-4 h-4 text-cyan-300 shrink-0" />
                  <span className="font-bold text-sm truncate">Meeting Update History</span>
                </div>
                <p className="text-[11px] text-cyan-200 truncate mt-0.5">
                  {activeMeetingTnaRow.orderNo || 'Order'} · {activeMeetingTnaRow.customerName} · {activeMeetingTnaRow.itemName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMeetingCardTnaKey(null)}
                className="p-1 text-cyan-200 hover:text-white rounded cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-4 max-h-[80vh] overflow-y-auto">
              {/* Editor Name */}
              <div className="flex items-center gap-2 bg-slate-50 px-3 py-2 rounded-lg border border-slate-200">
                <User className="w-3.5 h-3.5 text-cyan-700 shrink-0" />
                <span className="text-[11px] font-bold text-slate-700 shrink-0">Editor Name:</span>
                <input
                  type="text"
                  value={editorName}
                  onChange={(e) => setEditorName(e.target.value)}
                  placeholder="Enter your name..."
                  className="flex-1 px-2 py-1 text-xs bg-white border border-slate-300 rounded focus:outline-none focus:ring-1 focus:ring-cyan-500 text-slate-900"
                />
              </div>

              {/* Add New Meeting Update Form */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const clean = meetingNewText.trim();
                  if (!clean) return;
                  onAddMeetingEntry(activeMeetingMercRow, {
                    text: clean,
                    date: meetingNewDate ? toTnaStorageDate(meetingNewDate) : formatMercDateToday(),
                    editorName: editorName.trim() || 'User'
                  });
                  setMeetingNewText('');
                }}
                className="p-3 rounded-xl bg-cyan-50/70 border border-cyan-200 space-y-2.5"
              >
                <div className="flex items-center justify-between">
                  <span className="font-bold text-cyan-950 flex items-center gap-1">
                    <Plus className="w-3.5 h-3.5 text-cyan-700" />
                    Add New Meeting Update
                  </span>
                  <input
                    type="date"
                    value={meetingNewDate}
                    onChange={(e) => setMeetingNewDate(e.target.value)}
                    className="px-2 py-0.5 bg-white border border-slate-300 rounded text-[11px] text-slate-800 focus:outline-none focus:ring-1 focus:ring-cyan-500"
                  />
                </div>
                <textarea
                  rows={2}
                  value={meetingNewText}
                  onChange={(e) => setMeetingNewText(e.target.value)}
                  placeholder="Write meeting update..."
                  className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs text-slate-900 focus:outline-none focus:ring-1 focus:ring-cyan-500 resize-none"
                />
                <div className="flex items-center justify-between">
                  <span className="text-[10px] text-slate-500">
                    Synced live between TNA, Merc Meetings &amp; Cloud.
                  </span>
                  <button
                    type="submit"
                    disabled={!meetingNewText.trim()}
                    className="px-3.5 py-1.5 bg-cyan-700 hover:bg-cyan-800 disabled:opacity-50 text-white font-bold rounded-lg shadow-2xs cursor-pointer"
                  >
                    Save Update
                  </button>
                </div>
              </form>

              {/* Meeting Update History List */}
              <div className="space-y-2">
                <div className="font-bold text-slate-800 flex items-center justify-between">
                  <span>
                    Saved Updates ({activeMeetingMercRow.meetingUpdateHistory.length})
                  </span>
                </div>
                {activeMeetingMercRow.meetingUpdateHistory.length === 0 ? (
                  activeMeetingMercRow.meetingUpdate ? (
                    <div className="p-2.5 rounded-lg border bg-emerald-50/70 border-emerald-300 space-y-1">
                      <span className="text-[10px] px-1.5 py-0 rounded bg-emerald-600 text-white font-bold">
                        Current Update
                      </span>
                      <p className="text-slate-800 whitespace-pre-wrap">{activeMeetingMercRow.meetingUpdate}</p>
                    </div>
                  ) : (
                    <div className="p-4 text-center text-slate-400 bg-slate-50 rounded-lg border border-dashed border-slate-200">
                      No meeting updates recorded yet.
                    </div>
                  )
                ) : (
                  <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
                    {[...activeMeetingMercRow.meetingUpdateHistory].reverse().map((entry, revIdx) => {
                      const isLatest = revIdx === 0;
                      const isEditingThis = editingMeetingEntryId === entry.id;
                      return (
                        <div
                          key={entry.id}
                          className={`p-2.5 rounded-lg border flex items-start justify-between gap-2 ${
                            isLatest
                              ? 'bg-emerald-50/70 border-emerald-300'
                              : 'bg-slate-50 border-slate-200'
                          }`}
                        >
                          {isEditingThis ? (
                            <div className="flex-1 min-w-0 space-y-1.5">
                              <textarea
                                rows={2}
                                value={editingMeetingEntryText}
                                onChange={(e) => setEditingMeetingEntryText(e.target.value)}
                                className="w-full px-2 py-1 bg-white border border-cyan-400 rounded text-xs text-slate-900 focus:outline-none focus:ring-1 focus:ring-cyan-500 resize-none"
                              />
                              <div className="flex items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setEditingMeetingEntryId(null)}
                                  className="px-2 py-0.5 text-[10px] font-semibold bg-white border border-slate-300 text-slate-600 rounded hover:bg-slate-100 cursor-pointer"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (editingMeetingEntryText.trim()) {
                                      onEditMeetingEntry(activeMeetingMercRow, entry.id, editingMeetingEntryText.trim());
                                    }
                                    setEditingMeetingEntryId(null);
                                  }}
                                  className="inline-flex items-center gap-1 px-2.5 py-0.5 text-[10px] font-bold bg-emerald-600 hover:bg-emerald-700 text-white rounded cursor-pointer"
                                >
                                  <Check className="w-3 h-3" /> Save
                                </button>
                              </div>
                            </div>
                          ) : (
                            <>
                              <div className="min-w-0 space-y-1">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="font-mono text-[10px] font-bold text-slate-700 bg-white px-1.5 py-0.5 rounded border border-slate-300">
                                    #{activeMeetingMercRow.meetingUpdateHistory.length - revIdx}
                                  </span>
                                  {isLatest && (
                                    <span className="text-[10px] px-1.5 py-0 rounded bg-emerald-600 text-white font-bold">
                                      Current
                                    </span>
                                  )}
                                  <span className="text-[10px] font-bold text-cyan-800">
                                    {entry.editorName}
                                  </span>
                                  <span className="font-mono text-[10px] text-slate-500">
                                    {entry.timestamp}
                                  </span>
                                </div>
                                <p className="text-slate-800 whitespace-pre-wrap break-words">{entry.text}</p>
                              </div>
                              <div className="flex items-center gap-0.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingMeetingEntryId(entry.id);
                                    setEditingMeetingEntryText(entry.text);
                                  }}
                                  className="p-1 text-slate-400 hover:text-cyan-700 rounded cursor-pointer"
                                  title="Edit this update"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onDeleteMeetingEntry(activeMeetingMercRow, entry.id)}
                                  className="p-1 text-slate-400 hover:text-rose-600 rounded cursor-pointer"
                                  title="Delete this update"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Compact Pagination Footer */}
      <div className="px-2.5 py-1 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-700">
        <div className="flex items-center gap-2">
          <span>
            Showing <strong>{paginatedRows.length.toLocaleString()}</strong> of{' '}
            <strong>{filteredRows.length.toLocaleString()}</strong> Open TNA rows
          </span>
          <select
            value={pageSize}
            onChange={(e) => { setPageSize(Number(e.target.value)); setPage(1); }}
            className="px-1.5 py-0.5 bg-white border border-slate-300 rounded text-xs font-semibold cursor-pointer"
          >
            <option value={50}>50 / page</option>
            <option value={100}>100 / page</option>
            <option value={250}>250 / page</option>
            <option value={0}>Show All</option>
          </select>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={safePage <= 1}
            onClick={() => setPage(p => Math.max(1, p - 1))}
            className="px-2 py-0.5 bg-white border border-slate-300 rounded disabled:opacity-40 hover:bg-slate-100 cursor-pointer flex items-center"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <span className="px-2 font-mono text-[11px] font-bold">
            Page {safePage} / {totalPages}
          </span>
          <button
            type="button"
            disabled={safePage >= totalPages}
            onClick={() => setPage(p => Math.min(totalPages, p + 1))}
            className="px-2 py-0.5 bg-white border border-slate-300 rounded disabled:opacity-40 hover:bg-slate-100 cursor-pointer flex items-center"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
      {/* Column Visibility Manager Modal (Hide / Unhide TNA Columns) */}
      {showColManager && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-3"
          onClick={() => setShowColManager(false)}
        >
          <div
            className="bg-white rounded-xl shadow-2xl border border-slate-200 w-full max-w-2xl max-h-[85vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="px-4 py-3 bg-slate-900 text-white flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <Columns className="w-4 h-4 text-teal-400 shrink-0" />
                <div className="min-w-0">
                  <h3 className="text-sm font-bold leading-tight truncate">
                    TNA Columns — Hide / Unhide
                  </h3>
                  <p className="text-[11px] text-slate-300">
                    {visibleColumns.length} visible · {hiddenColCount} hidden (saved automatically)
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowColManager(false)}
                className="p-1 rounded-md text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Search & Quick Actions */}
            <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={colManagerSearch}
                  onChange={(e) => setColManagerSearch(e.target.value)}
                  placeholder="Search column name..."
                  className="w-full pl-8 pr-7 py-1.5 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-1 focus:ring-teal-500 text-slate-800"
                />
                {colManagerSearch && (
                  <button
                    type="button"
                    onClick={() => setColManagerSearch('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={handleShowAllColumns}
                disabled={hiddenColCount === 0}
                className="px-2.5 py-1.5 text-xs font-semibold rounded-md border border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 disabled:opacity-45 cursor-pointer"
              >
                Show All ({TNA_COLUMNS.length})
              </button>
            </div>

            {/* Grouped Column Checkboxes */}
            <div className="p-4 overflow-y-auto space-y-4 flex-1">
              {TNA_GROUP_META.map(group => {
                const q = colManagerSearch.trim().toLowerCase();
                const groupCols = TNA_COLUMNS.filter(
                  c => c.group === group.id && (!q || c.label.toLowerCase().includes(q) || group.label.toLowerCase().includes(q))
                );
                if (groupCols.length === 0) return null;

                const allGroupCols = TNA_COLUMNS.filter(c => c.group === group.id);
                const visibleInGroup = allGroupCols.filter(c => !hiddenCols[c.key]).length;
                const allShown = visibleInGroup === allGroupCols.length;

                return (
                  <div key={group.id} className="border border-slate-200 rounded-lg overflow-hidden">
                    <div className="px-3 py-1.5 bg-slate-100 border-b border-slate-200 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${group.badgeCls}`}>
                          {group.label}
                        </span>
                        <span className="text-[11px] font-semibold text-slate-600">
                          {visibleInGroup}/{allGroupCols.length} visible
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleToggleGroupColumns(group.id, !allShown)}
                        className="text-[11px] font-semibold text-teal-700 hover:text-teal-900 cursor-pointer"
                      >
                        {allShown ? 'Hide Section' : 'Show Section'}
                      </button>
                    </div>
                    <div className="p-2.5 grid grid-cols-2 sm:grid-cols-3 gap-1.5 bg-white">
                      {groupCols.map(col => {
                        const checked = !hiddenCols[col.key];
                        return (
                          <label
                            key={col.key}
                            className={`flex items-center gap-2 px-2 py-1.5 rounded-md border text-xs cursor-pointer transition-colors select-none ${
                              checked
                                ? 'bg-teal-50/60 border-teal-200 text-slate-800 hover:bg-teal-50'
                                : 'bg-slate-50 border-slate-200 text-slate-400 hover:bg-slate-100 line-through'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => handleToggleColumn(col.key)}
                              className="w-3.5 h-3.5 accent-teal-600 rounded cursor-pointer shrink-0"
                            />
                            <span className="truncate font-medium" title={col.label}>
                              {col.label}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Footer */}
            <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end shrink-0">
              <button
                type="button"
                onClick={() => setShowColManager(false)}
                className="px-4 py-1.5 text-xs font-bold bg-slate-900 hover:bg-slate-800 text-white rounded-md cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
