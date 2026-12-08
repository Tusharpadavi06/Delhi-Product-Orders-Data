import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  X,
  Check,
  AlertCircle,
  Loader2,
  Save,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  ArrowUpDown,
  RotateCcw,
  Plus,
  Trash2,
  Clock,
  MessageSquarePlus,
  Columns,
  Eye,
  EyeOff
} from 'lucide-react';
import {
  DEFAULT_ENQUIRY_WEBAPP_URL,
  ENQUIRY_COL_O_INDEX_0,
  ENQUIRY_COL_Q_INDEX_0,
  ENQUIRY_STATUS_COL_INDEX_0,
  ENQUIRY_STATUS_OPTIONS,
  ENQUIRY_TAB_NAME,
  LOCAL_STORAGE_ENQUIRY_CACHE,
  LOCAL_STORAGE_ENQUIRY_COUNT,
  LOCAL_STORAGE_ENQUIRY_HISTORY,
  EnquiryRemarkEntry,
  EnquirySheetPayload,
  EnquirySheetRow,
  buildEnquiryHeaderGroups,
  buildEnquiryHistoryKey,
  colIndexToLetter,
  formatEnquirySheetNote,
  formatEnquiryTimestampNow,
  isEnquiryColEditable,
  isEnquiryDateCol,
  isEnquiryFromSep2026Onwards,
  isEnquiryHistoryCol,
  normalizeEnquiryStatus,
  parseEnquirySheetNote,
  parseEnquiryTimestampMs,
  toEnquiryHtmlDateValue
} from '../utils/enquiryUtils';

interface EnquiryDataViewProps {
  isFullWidth: boolean;
  firebaseUrl?: string;
  firebaseSecret?: string;
  onRowCountChange?: (count: number) => void;
}

interface PendingCellUpdate {
  rowIndex: number;
  colIndex: number;
  value: string;
  note?: string;
}

const DEFAULT_PAGE_SIZE = 100;
const LOCAL_STORAGE_ENQUIRY_HIDDEN_COLS = 'ginza_fms_enquiry_hidden_cols_v1';

const GROUP_HEADER_PALETTE = [
  'bg-slate-900 text-slate-100 border-slate-700',
  'bg-amber-900 text-amber-50 border-amber-700',
  'bg-sky-900 text-sky-50 border-sky-700',
  'bg-teal-900 text-teal-50 border-teal-700',
  'bg-violet-900 text-violet-50 border-violet-700'
];

export const EnquiryDataView: React.FC<EnquiryDataViewProps> = ({
  isFullWidth,
  firebaseUrl,
  firebaseSecret,
  onRowCountChange
}) => {
  const webAppUrl = DEFAULT_ENQUIRY_WEBAPP_URL;

  const [sheetData, setSheetData] = useState<EnquirySheetPayload>(() => {
    try {
      const raw = localStorage.getItem(LOCAL_STORAGE_ENQUIRY_CACHE);
      if (raw) {
        const parsed = JSON.parse(raw) as EnquirySheetPayload;
        if (parsed && Array.isArray(parsed.headerRow1) && Array.isArray(parsed.rows)) {
          const sep2026Cached = parsed.rows.filter(r => isEnquiryFromSep2026Onwards(r.cells?.[1] || ''));
          return { ...parsed, rows: sep2026Cached, source: 'cache' };
        }
      }
    } catch {}
    return {
      headerRow1: [],
      headerRow2: [],
      headerRow3: [],
      rows: [],
      dropdowns: {},
      sheetName: ENQUIRY_TAB_NAME,
      lastSyncedAt: '',
      source: 'cache'
    };
  });

  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Cell-level saving/saved indicators keyed by `${rowIndex}:${colIndex}`
  const [savingCells, setSavingCells] = useState<Record<string, boolean>>({});
  const [savedCells, setSavedCells] = useState<Record<string, boolean>>({});
  const [pendingUpdates, setPendingUpdates] = useState<Record<string, PendingCellUpdate>>({});
  const [isSavingBatch, setIsSavingBatch] = useState<boolean>(false);

  const activeEditingCellRef = useRef<string | null>(null);
  const pendingUpdatesRef = useRef<Record<string, PendingCellUpdate>>({});
  pendingUpdatesRef.current = pendingUpdates;

  // Filters, Sorting & Pagination
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'OPEN' | 'CLOSED' | 'BLANK'>('ALL');
  const [colFilters, setColFilters] = useState<Record<number, string>>({}); // C(2), D(3), E(4), G(6)
  const [sortOrder, setSortOrder] = useState<'newest' | 'oldest'>('newest'); // Default: New to Old
  const [page, setPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(DEFAULT_PAGE_SIZE);

  // Column Hide/Show visibility state (persisted in localStorage)
  const [hiddenCols, setHiddenCols] = useState<Record<number, boolean>>(() => {
    try {
      const saved = localStorage.getItem(LOCAL_STORAGE_ENQUIRY_HIDDEN_COLS);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === 'object') return parsed;
      }
    } catch {}
    return {};
  });
  const [showColManager, setShowColManager] = useState<boolean>(false);

  useEffect(() => {
    try {
      localStorage.setItem(LOCAL_STORAGE_ENQUIRY_HIDDEN_COLS, JSON.stringify(hiddenCols));
    } catch {}
  }, [hiddenCols]);

  // Multi-update timestamped Remark History for Col O (14) & Col Q (16)
  const [remarkHistoryMap, setRemarkHistoryMap] = useState<Record<string, EnquiryRemarkEntry[]>>(() => {
    try {
      const saved = localStorage.getItem(LOCAL_STORAGE_ENQUIRY_HISTORY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === 'object') return parsed;
      }
    } catch {}
    return {};
  });
  const [historyModal, setHistoryModal] = useState<{
    rowIndex: number;
    colIndex: number; // 14 (Col O) or 16 (Col Q)
  } | null>(null);
  const [newRemarkDraft, setNewRemarkDraft] = useState<string>('');

  const persistHistoryEntryToFirebase = useCallback(
    async (histKey: string, list: EnquiryRemarkEntry[]) => {
      const cleanBase = (firebaseUrl || '').trim().replace(/\/+$/, '');
      if (!cleanBase || !cleanBase.startsWith('http')) return;
      const cleanSecret = (firebaseSecret || '').trim();
      const authQuery = cleanSecret ? `?auth=${encodeURIComponent(cleanSecret)}` : '';
      try {
        await fetch(`${cleanBase}/enquiry_remark_history/${encodeURIComponent(histKey)}.json${authQuery}`, {
          method: list.length > 0 ? 'PUT' : 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: list.length > 0 ? JSON.stringify(list) : undefined
        });
      } catch {}
    },
    [firebaseUrl, firebaseSecret]
  );

  // Sync remarkHistoryMap to localStorage whenever updated
  useEffect(() => {
    try {
      localStorage.setItem(LOCAL_STORAGE_ENQUIRY_HISTORY, JSON.stringify(remarkHistoryMap));
    } catch {}
  }, [remarkHistoryMap]);

  // Load shared remark history from isolated Firebase node on mount
  useEffect(() => {
    const cleanBase = (firebaseUrl || '').trim().replace(/\/+$/, '');
    if (!cleanBase || !cleanBase.startsWith('http')) return;
    const cleanSecret = (firebaseSecret || '').trim();
    const authQuery = cleanSecret ? `?auth=${encodeURIComponent(cleanSecret)}` : '';
    let cancelled = false;
    fetch(`${cleanBase}/enquiry_remark_history.json${authQuery}`)
      .then(r => (r.ok ? r.json() : null))
      .then(data => {
        if (cancelled || !data || typeof data !== 'object' || data.error) return;
        setRemarkHistoryMap(prev => {
          const merged = { ...prev };
          Object.entries(data).forEach(([k, val]) => {
            if (!Array.isArray(val)) return;
            const localList = prev[k] || [];
            if (val.length >= localList.length) {
              merged[k] = val as EnquiryRemarkEntry[];
            }
          });
          return merged;
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [firebaseUrl, firebaseSecret]);

  // Fetch live data from Google Sheet via deployed Web App URL
  const fetchEnquirySheet = useCallback(
    async (silent = false) => {
      // Never interrupt active typing or overwrite unsaved pending edits during silent refresh
      if (silent && (activeEditingCellRef.current || Object.keys(pendingUpdatesRef.current).length > 0)) {
        return;
      }

      if (!silent) {
        setIsLoading(true);
        setErrorMsg(null);
      }

      try {
        const sep = webAppUrl.includes('?') ? '&' : '?';
        const fetchUrl = `${webAppUrl}${sep}action=read&sheet=${encodeURIComponent(ENQUIRY_TAB_NAME)}&_cb=${Date.now()}`;
        const res = await fetch(fetchUrl, { method: 'GET', redirect: 'follow' });
        const text = await res.text();

        if (text.trim().startsWith('<')) {
          throw new Error('Unable to read Enquiry Followup sheet. Please verify Apps Script deployment access.');
        }

        const json = JSON.parse(text);
        if (!json || json.ok === false) {
          throw new Error(json?.error || 'Failed to read Enquiry Followup sheet.');
        }

        const rawRow1: string[] = Array.isArray(json.headers) ? json.headers.map((v: any) => String(v ?? '')) : [];
        const rawIncomingRows: Array<{ rowIndex: number; cells: string[] }> = Array.isArray(json.rows)
          ? json.rows.map((r: any) => ({
              rowIndex: Number(r.rowIndex),
              cells: Array.isArray(r.cells) ? r.cells.map((v: any) => String(v ?? '')) : []
            }))
          : [];

        // Extract Row 2 & Row 3 as proper multi-row headings; actual data starts at Row 4
        const row2Obj = rawIncomingRows.find(r => r.rowIndex === 2);
        const row3Obj = rawIncomingRows.find(r => r.rowIndex === 3);
        const dataIncomingRows = rawIncomingRows.filter(r => r.rowIndex >= 4);

        const colCount = Math.max(
          rawRow1.length,
          row2Obj?.cells.length || 0,
          row3Obj?.cells.length || 0,
          20
        );

        const padRow = (arr?: string[]) =>
          Array.from({ length: colCount }, (_, i) => String(arr?.[i] ?? ''));

        const headerRow1 = padRow(rawRow1);
        const headerRow2 = padRow(row2Obj?.cells);
        const headerRow3 = padRow(row3Obj?.cells);

        // Keep only records from Sep 2026 onwards (preserving exact Google Sheet rowIndex for edits)
        const rows: EnquirySheetRow[] = dataIncomingRows
          .map(r => ({
            rowIndex: r.rowIndex,
            cells: padRow(r.cells)
          }))
          .filter(r => isEnquiryFromSep2026Onwards(r.cells[1] || ''));

        const dropdowns: Record<number, string[]> = {};
        if (json.dropdowns && typeof json.dropdowns === 'object') {
          Object.entries(json.dropdowns).forEach(([k, v]) => {
            const idx = Number(k);
            if (Number.isInteger(idx) && Array.isArray(v)) {
              dropdowns[idx] = v.map(x => String(x));
            }
          });
        }

        const sheetNotes: Record<string, string> =
          json.notes && typeof json.notes === 'object' ? json.notes : {};

        // Merge any Google Sheet Note Cards (Col O & Col Q) into remarkHistoryMap
        if (Object.keys(sheetNotes).length > 0) {
          setRemarkHistoryMap(prev => {
            let changed = false;
            const merged = { ...prev };
            rows.forEach(r => {
              const enquiryId = r.cells[0] || '';
              [ENQUIRY_COL_O_INDEX_0, ENQUIRY_COL_Q_INDEX_0].forEach(cIdx => {
                const rawNote = sheetNotes[`${r.rowIndex}:${cIdx}`];
                if (!rawNote) return;
                const parsedEntries = parseEnquirySheetNote(rawNote);
                if (parsedEntries.length === 0) return;
                const hKey = buildEnquiryHistoryKey(enquiryId, r.rowIndex, cIdx);
                const existing = merged[hKey] || [];
                if (parsedEntries.length > existing.length) {
                  merged[hKey] = parsedEntries;
                  changed = true;
                }
              });
            });
            return changed ? merged : prev;
          });
        }

        const nextPayload: EnquirySheetPayload = {
          headerRow1,
          headerRow2,
          headerRow3,
          rows,
          dropdowns,
          notes: sheetNotes,
          sheetName: json.sheetName || ENQUIRY_TAB_NAME,
          lastSyncedAt: new Date().toLocaleTimeString(),
          source: 'webapp'
        };

        setSheetData(nextPayload);
        setErrorMsg(null);
        onRowCountChange?.(rows.length);

        try {
          localStorage.setItem(LOCAL_STORAGE_ENQUIRY_CACHE, JSON.stringify(nextPayload));
          localStorage.setItem(LOCAL_STORAGE_ENQUIRY_COUNT, String(rows.length));
        } catch {}
      } catch (err: any) {
        if (!silent) {
          setErrorMsg(err?.message || 'Unable to load Enquiry Followup data.');
        }
      } finally {
        if (!silent) setIsLoading(false);
      }
    },
    [webAppUrl, onRowCountChange]
  );

  // Initial load on tab open + silent background refresh every 45s while tab is active
  useEffect(() => {
    fetchEnquirySheet(false);
    const timer = setInterval(() => {
      fetchEnquirySheet(true);
    }, 45000);
    return () => clearInterval(timer);
  }, [fetchEnquirySheet]);

  // Push edited cells (Cols H-O, P Status, Q-S) to Google Sheet
  const pushCellUpdatesToSheet = useCallback(
    async (updates: PendingCellUpdate[]) => {
      const validUpdates = updates.filter(u => isEnquiryColEditable(u.colIndex) && u.rowIndex >= 4);
      if (validUpdates.length === 0) return;

      const cellKeys = validUpdates.map(u => `${u.rowIndex}:${u.colIndex}`);
      setSavingCells(prev => {
        const next = { ...prev };
        cellKeys.forEach(k => (next[k] = true));
        return next;
      });
      setIsSavingBatch(true);

      try {
        const res = await fetch(webAppUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          redirect: 'follow',
          body: JSON.stringify({
            action: 'updateCells',
            sheet: ENQUIRY_TAB_NAME,
            updates: validUpdates
          })
        });

        const text = await res.text();
        if (text.trim().startsWith('<')) {
          throw new Error('Google Sheet update failed. Please check Apps Script deployment.');
        }
        const json = JSON.parse(text);
        if (!json || json.ok === false) {
          throw new Error(json?.error || 'Google Sheet update failed.');
        }

        // Detect if Apps Script skipped Column P (Col 16) because 16: true wasn't added in Apps Script yet
        const triedStatusCol = validUpdates.some(u => u.colIndex === ENQUIRY_STATUS_COL_INDEX_0);
        if (triedStatusCol && Number(json.updatedCount || 0) === 0) {
          setErrorMsg(
            'Column P (Inquiry Status) could not be saved yet. Please add "16: true" to ALLOWED_EDIT_COLS in your Google Apps Script and deploy a New Version.'
          );
          return;
        }

        // Apply refreshed row display values from Google Sheet (recalculated formulas etc.)
        if (json.refreshedRows && typeof json.refreshedRows === 'object') {
          setSheetData(prev => {
            const colCount = Math.max(prev.headerRow1.length, 20);
            const nextRows = prev.rows.map(row => {
              const refreshed = json.refreshedRows[String(row.rowIndex)] || json.refreshedRows[row.rowIndex];
              if (!Array.isArray(refreshed)) return row;
              const padded = Array.from({ length: colCount }, (_, i) => String(refreshed[i] ?? ''));
              return { ...row, cells: padded };
            });
            const updatedPayload: EnquirySheetPayload = {
              ...prev,
              rows: nextRows,
              lastSyncedAt: new Date().toLocaleTimeString()
            };
            try {
              localStorage.setItem(LOCAL_STORAGE_ENQUIRY_CACHE, JSON.stringify(updatedPayload));
            } catch {}
            return updatedPayload;
          });
        }

        setPendingUpdates(prev => {
          const next = { ...prev };
          cellKeys.forEach(k => delete next[k]);
          return next;
        });

        setSavedCells(prev => {
          const next = { ...prev };
          cellKeys.forEach(k => (next[k] = true));
          return next;
        });
        setTimeout(() => {
          setSavedCells(prev => {
            const next = { ...prev };
            cellKeys.forEach(k => delete next[k]);
            return next;
          });
        }, 1800);

        setErrorMsg(null);
      } catch (err: any) {
        setErrorMsg(`Save failed: ${err?.message || 'Unable to update Google Sheet'}`);
      } finally {
        setSavingCells(prev => {
          const next = { ...prev };
          cellKeys.forEach(k => delete next[k]);
          return next;
        });
        setIsSavingBatch(false);
      }
    },
    [webAppUrl]
  );

  const handleCellLocalChange = (rowIndex: number, colIndex: number, newValue: string, immediateSave = false) => {
    if (!isEnquiryColEditable(colIndex)) return;
    const cellKey = `${rowIndex}:${colIndex}`;

    setSheetData(prev => {
      const nextRows = prev.rows.map(r => {
        if (r.rowIndex !== rowIndex) return r;
        const nextCells = [...r.cells];
        nextCells[colIndex] = newValue;
        return { ...r, cells: nextCells };
      });
      return { ...prev, rows: nextRows };
    });

    const updateObj: PendingCellUpdate = { rowIndex, colIndex, value: newValue };
    setPendingUpdates(prev => ({ ...prev, [cellKey]: updateObj }));

    if (immediateSave) {
      pushCellUpdatesToSheet([updateObj]);
    }
  };

  const handleCellCommit = (rowIndex: number, colIndex: number) => {
    const cellKey = `${rowIndex}:${colIndex}`;
    activeEditingCellRef.current = null;
    const pending = pendingUpdatesRef.current[cellKey];
    if (pending) {
      pushCellUpdatesToSheet([pending]);
    }
  };

  const handleSaveAllPending = () => {
    const list = Object.values(pendingUpdatesRef.current);
    if (list.length > 0) {
      pushCellUpdatesToSheet(list);
    }
  };

  // Multi-row header computation from Google Sheet Rows 1, 2, 3
  const colCount = Math.max(sheetData.headerRow1.length, sheetData.headerRow2.length, sheetData.headerRow3.length);
  const headerGroups = useMemo(
    () => buildEnquiryHeaderGroups(sheetData.headerRow1, colCount),
    [sheetData.headerRow1, colCount]
  );

  const columnMeta = useMemo(() => {
    return Array.from({ length: colCount }, (_, colIdx) => {
      const r2 = (sheetData.headerRow2[colIdx] || '').trim();
      const r3 = (sheetData.headerRow3[colIdx] || '').trim();
      const hasBothDistinct = Boolean(r2 && r3 && r2.toLowerCase() !== r3.toLowerCase());
      const primaryLabel = r2 || r3 || `Col ${colIndexToLetter(colIdx)}`;
      const secondaryLabel = hasBothDistinct ? r3 : '';
      return { colIdx, letter: colIndexToLetter(colIdx), primaryLabel, secondaryLabel, hasBothDistinct };
    });
  }, [sheetData.headerRow2, sheetData.headerRow3, colCount]);

  const visibleColumns = useMemo(() => {
    const list = columnMeta.filter(c => !hiddenCols[c.colIdx]);
    return list.length > 0 ? list : columnMeta;
  }, [columnMeta, hiddenCols]);

  const visibleColSet = useMemo(() => new Set(visibleColumns.map(c => c.colIdx)), [visibleColumns]);
  const hiddenColCount = Math.max(0, columnMeta.length - visibleColumns.length);

  const visibleHeaderGroups = useMemo(() => {
    return headerGroups
      .map((grp, grpIdx) => {
        let visibleSpan = 0;
        for (let c = grp.startCol; c < grp.startCol + grp.colSpan; c++) {
          if (visibleColSet.has(c)) visibleSpan++;
        }
        return { ...grp, grpIdx, visibleSpan };
      })
      .filter(grp => grp.visibleSpan > 0);
  }, [headerGroups, visibleColSet]);

  const hasSubHeaderRow = useMemo(() => visibleColumns.some(m => m.hasBothDistinct), [visibleColumns]);

  const toggleColumnVisibility = (colIdx: number) => {
    setHiddenCols(prev => {
      const isCurrentlyHidden = Boolean(prev[colIdx]);
      if (!isCurrentlyHidden) {
        const currentVisibleCount = columnMeta.filter(c => !prev[c.colIdx]).length;
        if (currentVisibleCount <= 1) return prev;
        return { ...prev, [colIdx]: true };
      }
      const next = { ...prev };
      delete next[colIdx];
      return next;
    });
  };

  const toggleGroupVisibility = (startCol: number, colSpan: number) => {
    const groupIndices: number[] = [];
    for (let c = startCol; c < startCol + colSpan; c++) {
      if (c < columnMeta.length) groupIndices.push(c);
    }
    if (groupIndices.length === 0) return;

    setHiddenCols(prev => {
      const allGroupHidden = groupIndices.every(c => Boolean(prev[c]));
      const next = { ...prev };
      if (allGroupHidden) {
        groupIndices.forEach(c => {
          delete next[c];
        });
        return next;
      }
      // Hide group columns while keeping at least 1 column visible overall
      const remainingVisible = columnMeta.filter(c => !prev[c.colIdx] && !groupIndices.includes(c.colIdx)).length;
      if (remainingVisible === 0) {
        // Keep the first column in the group visible so table is never empty
        groupIndices.slice(1).forEach(c => {
          next[c] = true;
        });
      } else {
        groupIndices.forEach(c => {
          next[c] = true;
        });
      }
      return next;
    });
  };

  const handleShowAllColumns = () => {
    setHiddenCols({});
  };

  // Status counts for filter dropdown
  const statusCounts = useMemo(() => {
    let open = 0;
    let closed = 0;
    let blank = 0;
    sheetData.rows.forEach(r => {
      const st = normalizeEnquiryStatus(r.cells[ENQUIRY_STATUS_COL_INDEX_0] || '');
      if (st === 'OPEN') open++;
      else if (st === 'CLOSED') closed++;
      else blank++;
    });
    return { open, closed, blank };
  }, [sheetData.rows]);

  // Distinct filter options for Columns C (2), D (3), E (4), G (6)
  const FILTERABLE_COL_INDICES = useMemo(() => new Set<number>([2, 3, 4, 6]), []);

  const colFilterOptions = useMemo(() => {
    const map: Record<number, Array<{ value: string; count: number }>> = {};
    [2, 3, 4, 6].forEach(colIdx => {
      const counts = new Map<string, number>();
      sheetData.rows.forEach(r => {
        const val = String(r.cells[colIdx] || '').trim();
        if (!val) return;
        counts.set(val, (counts.get(val) || 0) + 1);
      });
      map[colIdx] = Array.from(counts.entries())
        .sort((a, b) => a[0].localeCompare(b[0], undefined, { sensitivity: 'base' }))
        .map(([value, count]) => ({ value, count }));
    });
    return map;
  }, [sheetData.rows]);

  const hasActiveFilters = useMemo(() => {
    if (searchTerm.trim() !== '' || statusFilter !== 'ALL') return true;
    return Object.values(colFilters).some(v => String(v || '').trim() !== '');
  }, [searchTerm, statusFilter, colFilters]);

  const handleResetFilters = () => {
    setSearchTerm('');
    setStatusFilter('ALL');
    setColFilters({});
    setPage(1);
  };

  // Filtered & Sorted rows (Sep 2026+ only, Default: New to Old)
  const filteredRows = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const activeColFilters = Object.entries(colFilters).filter(([, val]) => String(val || '').trim() !== '');

    const matched = sheetData.rows.filter(row => {
      if (statusFilter !== 'ALL') {
        const st = normalizeEnquiryStatus(row.cells[ENQUIRY_STATUS_COL_INDEX_0] || '');
        if (statusFilter === 'OPEN' && st !== 'OPEN') return false;
        if (statusFilter === 'CLOSED' && st !== 'CLOSED') return false;
        if (statusFilter === 'BLANK' && st !== '') return false;
      }

      for (const [colIdxStr, filterVal] of activeColFilters) {
        const cIdx = Number(colIdxStr);
        const cellVal = String(row.cells[cIdx] || '').trim();
        if (cellVal.toLowerCase() !== filterVal.trim().toLowerCase()) {
          return false;
        }
      }

      if (!q) return true;
      if (String(row.rowIndex).includes(q)) return true;
      return row.cells.some(c => String(c || '').toLowerCase().includes(q));
    });

    return [...matched].sort((a, b) => {
      const tsA = parseEnquiryTimestampMs(a.cells[1] || '') ?? 0;
      const tsB = parseEnquiryTimestampMs(b.cells[1] || '') ?? 0;
      if (tsA !== tsB) {
        return sortOrder === 'newest' ? tsB - tsA : tsA - tsB;
      }
      return sortOrder === 'newest' ? b.rowIndex - a.rowIndex : a.rowIndex - b.rowIndex;
    });
  }, [sheetData.rows, searchTerm, statusFilter, colFilters, sortOrder]);

  const totalPages = pageSize === 0 ? 1 : Math.max(1, Math.ceil(filteredRows.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const visibleRows = useMemo(() => {
    if (pageSize === 0) return filteredRows;
    const start = (safePage - 1) * pageSize;
    return filteredRows.slice(start, start + pageSize);
  }, [filteredRows, safePage, pageSize]);

  const pendingCount = Object.keys(pendingUpdates).length;

  return (
    <div className="space-y-2 p-2.5 bg-white">
      {/* CLEAN MINIMAL TOOLBAR (Search + Status Filter + Sort + Reset) */}
      <div className="px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-lg flex flex-wrap items-center justify-between gap-2 select-none">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-56 sm:w-64">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => {
                setSearchTerm(e.target.value);
                setPage(1);
              }}
              placeholder="Search Enquiry ID, Customer, Unit..."
              className="w-full pl-8 pr-7 py-1 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-1 focus:ring-violet-500"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => {
                  setSearchTerm('');
                  setPage(1);
                }}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-1 bg-white px-2 py-1 rounded-md border border-slate-300">
            <span className="text-[11px] font-bold text-slate-600">Status:</span>
            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as 'ALL' | 'OPEN' | 'CLOSED' | 'BLANK');
                setPage(1);
              }}
              className="text-xs font-semibold text-slate-800 bg-transparent focus:outline-none cursor-pointer"
            >
              <option value="ALL">All ({sheetData.rows.length.toLocaleString()})</option>
              <option value="OPEN">OPEN ({statusCounts.open.toLocaleString()})</option>
              <option value="CLOSED">CLOSED ({statusCounts.closed.toLocaleString()})</option>
              <option value="BLANK">Blank ({statusCounts.blank.toLocaleString()})</option>
            </select>
          </div>

          <div className="flex items-center gap-1 bg-white px-2 py-1 rounded-md border border-slate-300">
            <ArrowUpDown className="w-3 h-3 text-violet-600 shrink-0" />
            <span className="text-[11px] font-bold text-slate-600">Order:</span>
            <select
              value={sortOrder}
              onChange={(e) => {
                setSortOrder(e.target.value as 'newest' | 'oldest');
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
              onClick={handleResetFilters}
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100 rounded-md cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          {columnMeta.length > 0 && (
            <button
              type="button"
              onClick={() => setShowColManager(true)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-md border cursor-pointer transition-colors ${
                hiddenColCount > 0
                  ? 'bg-violet-50 border-violet-300 text-violet-800 hover:bg-violet-100'
                  : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
              }`}
              title="Select columns to hide or show"
            >
              <Columns className="w-3.5 h-3.5" />
              <span>
                Columns ({visibleColumns.length}/{columnMeta.length})
              </span>
            </button>
          )}

          {pendingCount > 0 && (
            <button
              type="button"
              onClick={handleSaveAllPending}
              disabled={isSavingBatch}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-bold bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white rounded-md shadow-2xs cursor-pointer"
            >
              {isSavingBatch ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              <span>Save {pendingCount} Pending</span>
            </button>
          )}
        </div>
      </div>

      {/* ERROR BANNER (ONLY IF NEEDED) */}
      {errorMsg && (
        <div className="px-3 py-2 bg-amber-50 border border-amber-300 rounded-lg flex items-center justify-between gap-2 text-xs text-amber-950">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-amber-700 shrink-0" />
            <span>{errorMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="text-amber-700 hover:text-amber-900 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* MAIN SPREADSHEET TABLE WITH PROPER 3-ROW STICKY HEADERS (ROWS 1-3) */}
      <div
        className={`overflow-x-auto overflow-y-auto ${
          isFullWidth ? 'h-[calc(100vh-235px)] min-h-[360px]' : 'h-[560px] max-h-[70vh]'
        } select-text relative fms-sheet-scroll border border-slate-300 rounded-lg shadow-inner bg-white`}
      >
        <table className="w-max min-w-full border-collapse text-xs text-left">
          <thead className="sticky top-0 z-30 select-none border-b-2 border-slate-800 bg-white">
            {/* ROW 1: Compact Section Group Banners */}
            <tr className="text-[9.5px] font-extrabold tracking-wide leading-tight">
              <th
                rowSpan={hasSubHeaderRow ? 3 : 2}
                className="px-1.5 py-0.5 text-center bg-slate-900 text-slate-200 border-r border-b border-slate-700 w-10 sticky left-0 z-40 align-middle"
              >
                Row
              </th>
              {visibleHeaderGroups.map((grp) => (
                <th
                  key={`grp-${grp.startCol}`}
                  colSpan={grp.visibleSpan}
                  className={`px-2 py-0.5 text-center border-r border-b whitespace-nowrap ${
                    GROUP_HEADER_PALETTE[grp.grpIdx % GROUP_HEADER_PALETTE.length]
                  }`}
                >
                  {grp.label || '\u00A0'}
                </th>
              ))}
            </tr>

            {/* ROW 2: Compact Primary Column Headings */}
            <tr className="text-[10px] font-bold leading-tight">
              {visibleColumns.map((col) => {
                const isHO = col.colIdx >= 7 && col.colIdx <= 14;
                const isStatusCol = col.colIdx === ENQUIRY_STATUS_COL_INDEX_0;
                const isQS = col.colIdx >= 16 && col.colIdx <= 18;
                const bgClass = isStatusCol
                  ? 'bg-emerald-50 text-emerald-950'
                  : isHO
                  ? 'bg-amber-50 text-amber-950'
                  : isQS
                  ? 'bg-violet-50 text-violet-950'
                  : 'bg-slate-100 text-slate-800';

                const isFilterableHere = FILTERABLE_COL_INDICES.has(col.colIdx) && (!hasSubHeaderRow || !col.hasBothDistinct);
                const activeFilterVal = colFilters[col.colIdx] || '';
                const filterOpts = colFilterOptions[col.colIdx] || [];
                const compactPrimary = col.primaryLabel.replace(/\s*\n\s*/g, ' ').trim();

                return (
                  <th
                    key={`h2-${col.colIdx}`}
                    rowSpan={hasSubHeaderRow && !col.hasBothDistinct ? 2 : 1}
                    title={compactPrimary}
                    className={`px-1.5 py-0.5 border-r border-b border-slate-300 text-center align-middle ${bgClass}`}
                    style={{
                      minWidth: isStatusCol
                        ? '115px'
                        : isHO || isQS
                        ? '145px'
                        : FILTERABLE_COL_INDICES.has(col.colIdx)
                        ? '140px'
                        : col.colIdx === 5
                        ? '210px'
                        : '110px',
                      maxWidth: col.colIdx === 5 ? '230px' : '180px'
                    }}
                  >
                    <div className="flex flex-col items-center justify-center gap-0.5">
                      <div className="line-clamp-2 leading-tight">
                        <span className="font-mono text-[9px] font-bold text-slate-500 mr-1">
                          {col.letter}·
                        </span>
                        <span>{compactPrimary}</span>
                      </div>
                      {isFilterableHere && (
                        <select
                          value={activeFilterVal}
                          onChange={(e) => {
                            const val = e.target.value;
                            setColFilters(prev => ({ ...prev, [col.colIdx]: val }));
                            setPage(1);
                          }}
                          className={`w-full max-w-[136px] h-[18px] px-1 py-0 text-[9.5px] font-semibold rounded border focus:outline-none focus:ring-1 focus:ring-violet-500 cursor-pointer ${
                            activeFilterVal
                              ? 'bg-violet-100 border-violet-500 text-violet-950'
                              : 'bg-white border-slate-300 text-slate-700'
                          }`}
                          title={`Filter by ${compactPrimary}`}
                        >
                          <option value="">All ({filterOpts.length})</option>
                          {filterOpts.map(opt => (
                            <option key={opt.value} value={opt.value}>
                              {opt.value} ({opt.count})
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                  </th>
                );
              })}
            </tr>

            {/* ROW 3: Compact Secondary Sub-Headings (Fully Opaque so scrolling data never bleeds through) */}
            {hasSubHeaderRow && (
              <tr className="text-[9.5px] font-semibold leading-tight">
                {visibleColumns.map((col) => {
                  if (!col.hasBothDistinct) return null;
                  const isHO = col.colIdx >= 7 && col.colIdx <= 14;
                  const isFilterableHere = FILTERABLE_COL_INDICES.has(col.colIdx);
                  const activeFilterVal = colFilters[col.colIdx] || '';
                  const filterOpts = colFilterOptions[col.colIdx] || [];
                  const compactSecondary = col.secondaryLabel.replace(/\s*\n\s*/g, ' ').trim();
                  return (
                    <th
                      key={`h3-${col.colIdx}`}
                      title={compactSecondary}
                      className={`px-1.5 py-0.5 border-r border-slate-300 text-center ${
                        isHO
                          ? 'bg-amber-100 text-amber-900'
                          : 'bg-slate-200 text-slate-700'
                      }`}
                    >
                      <div className="flex flex-col items-center justify-center gap-0.5">
                        <span className="truncate max-w-[175px]">{compactSecondary}</span>
                        {isFilterableHere && (
                          <select
                            value={activeFilterVal}
                            onChange={(e) => {
                              const val = e.target.value;
                              setColFilters(prev => ({ ...prev, [col.colIdx]: val }));
                              setPage(1);
                            }}
                            className={`w-full max-w-[136px] h-[18px] px-1 py-0 text-[9.5px] font-semibold rounded border focus:outline-none focus:ring-1 focus:ring-violet-500 cursor-pointer ${
                              activeFilterVal
                                ? 'bg-violet-100 border-violet-500 text-violet-950'
                                : 'bg-white border-slate-300 text-slate-700'
                            }`}
                            title={`Filter by ${compactSecondary}`}
                          >
                            <option value="">All ({filterOpts.length})</option>
                            {filterOpts.map(opt => (
                              <option key={opt.value} value={opt.value}>
                                {opt.value} ({opt.count})
                              </option>
                            ))}
                          </select>
                        )}
                      </div>
                    </th>
                  );
                })}
              </tr>
            )}
          </thead>

          <tbody className="divide-y divide-slate-200">
            {visibleRows.length === 0 ? (
              <tr>
                <td
                  colSpan={Math.max(visibleColumns.length + 1, 2)}
                  className="py-12 text-center text-slate-400 text-xs"
                >
                  {isLoading ? 'Loading Enquiry Followup data...' : 'No matching rows found.'}
                </td>
              </tr>
            ) : (
              visibleRows.map((row) => (
                <tr key={row.rowIndex} className="hover:bg-slate-50/90 transition-colors">
                  <td className="px-2 py-1 text-center font-mono text-[10px] font-bold text-slate-500 bg-slate-50 border-r border-slate-300 sticky left-0 z-10">
                    {row.rowIndex}
                  </td>

                  {visibleColumns.map((col) => {
                    const colIdx = col.colIdx;
                    const val = row.cells[colIdx] ?? '';
                    const editable = isEnquiryColEditable(colIdx);
                    const isStatusCol = colIdx === ENQUIRY_STATUS_COL_INDEX_0;
                    const isHO = colIdx >= 7 && colIdx <= 14;
                    const isQS = colIdx >= 16 && colIdx <= 18;
                    const cellKey = `${row.rowIndex}:${colIdx}`;
                    const isSaving = Boolean(savingCells[cellKey]);
                    const isSaved = Boolean(savedCells[cellKey]);
                    const isPending = Boolean(pendingUpdates[cellKey]);
                    const dropdownOpts = sheetData.dropdowns[colIdx];

                    // Read-only columns (A-G, T+)
                    if (!editable) {
                      const trimmed = val.trim();
                      const isUrl = /^https?:\/\/\S+$/i.test(trimmed);
                      return (
                        <td
                          key={cellKey}
                          className="px-2.5 py-1 border-r border-slate-200 text-[11px] text-slate-800 whitespace-pre-line max-w-[260px]"
                          title={val}
                        >
                          {isUrl ? (
                            <a
                              href={trimmed}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-blue-700 hover:text-blue-900 font-semibold hover:underline"
                            >
                              <span>View Attachment</span>
                              <ExternalLink className="w-3 h-3 shrink-0" />
                            </a>
                          ) : (
                            <div className="line-clamp-3">{val}</div>
                          )}
                        </td>
                      );
                    }

                    // Column P (17th visual column): Inquiry Status dropdown ("OPEN" / "CLOSED")
                    if (isStatusCol) {
                      const normStatus = normalizeEnquiryStatus(val);
                      const statusSelectStyle =
                        normStatus === 'OPEN'
                          ? 'bg-emerald-50 border-emerald-400 text-emerald-900 font-bold'
                          : normStatus === 'CLOSED'
                          ? 'bg-rose-50 border-rose-300 text-rose-900 font-bold'
                          : 'bg-white border-slate-300 text-slate-700';

                      return (
                        <td
                          key={cellKey}
                          className={`px-1 py-0.5 border-r border-slate-200 whitespace-nowrap ${
                            isPending ? 'bg-amber-100/70' : 'bg-emerald-50/20'
                          }`}
                        >
                          <div className="relative flex items-center">
                            <select
                              value={normStatus}
                              onFocus={() => {
                                activeEditingCellRef.current = cellKey;
                              }}
                              onBlur={() => {
                                activeEditingCellRef.current = null;
                              }}
                              onChange={(e) =>
                                handleCellLocalChange(row.rowIndex, colIdx, e.target.value, true)
                              }
                              className={`w-full min-w-[104px] px-2 py-1 text-[11px] border rounded focus:outline-none focus:ring-1 focus:ring-violet-500 cursor-pointer ${statusSelectStyle}`}
                            >
                              <option value="">— Select —</option>
                              {normStatus &&
                                !ENQUIRY_STATUS_OPTIONS.includes(normStatus as 'OPEN' | 'CLOSED') && (
                                  <option value={normStatus}>{normStatus}</option>
                                )}
                              {ENQUIRY_STATUS_OPTIONS.map((opt) => (
                                <option key={opt} value={opt}>
                                  {opt}
                                </option>
                              ))}
                            </select>

                            {isSaving && (
                              <Loader2 className="w-3 h-3 text-violet-600 animate-spin absolute right-5 pointer-events-none" />
                            )}
                            {!isSaving && isSaved && (
                              <Check className="w-3 h-3 text-emerald-600 absolute right-5 pointer-events-none" />
                            )}
                          </div>
                        </td>
                      );
                    }

                    // Calendar Date Picker Columns: L (11), M (12), R (17)
                    if (isEnquiryDateCol(colIdx)) {
                      const htmlDateVal = toEnquiryHtmlDateValue(val);
                      return (
                        <td
                          key={cellKey}
                          className={`px-1 py-0.5 border-r border-slate-200 whitespace-nowrap ${
                            isPending
                              ? 'bg-amber-100/70'
                              : isSaved
                              ? 'bg-emerald-50/80'
                              : isHO
                              ? 'bg-amber-50/30'
                              : isQS
                              ? 'bg-violet-50/30'
                              : 'bg-white'
                          }`}
                        >
                          <div className="relative flex items-center">
                            <input
                              type="date"
                              value={htmlDateVal}
                              onFocus={() => {
                                activeEditingCellRef.current = cellKey;
                              }}
                              onBlur={() => {
                                activeEditingCellRef.current = null;
                              }}
                              onChange={(e) =>
                                handleCellLocalChange(row.rowIndex, colIdx, e.target.value, true)
                              }
                              className="w-full min-w-[132px] px-1.5 py-1 text-[11px] font-mono text-slate-900 bg-white/95 border border-slate-300/80 hover:border-slate-400 focus:border-violet-500 rounded focus:outline-none focus:ring-1 focus:ring-violet-500 cursor-pointer"
                            />
                            {isSaving && (
                              <Loader2 className="w-3 h-3 text-violet-600 animate-spin absolute right-7 pointer-events-none" />
                            )}
                            {!isSaving && isSaved && (
                              <Check className="w-3 h-3 text-emerald-600 absolute right-7 pointer-events-none" />
                            )}
                          </div>
                        </td>
                      );
                    }

                    // Multi-Update Timestamped History Card Columns: O (14) & Q (16)
                    if (isEnquiryHistoryCol(colIdx)) {
                      const enquiryId = row.cells[0] || '';
                      const hKey = buildEnquiryHistoryKey(enquiryId, row.rowIndex, colIdx);
                      const histList = remarkHistoryMap[hKey] || [];
                      const latestEntry = histList.length > 0 ? histList[histList.length - 1] : null;
                      const displayRemark = latestEntry ? latestEntry.text : val;
                      const isColO = colIdx === ENQUIRY_COL_O_INDEX_0;
                      const hoverTitle = latestEntry
                        ? `Current (${latestEntry.timestamp}): ${latestEntry.text}\nClick to view all ${histList.length} update${histList.length > 1 ? 's' : ''} or add new`
                        : val
                        ? `${val}\nClick to view history or add timestamped update`
                        : 'Click to add timestamped update';

                      return (
                        <td
                          key={cellKey}
                          className={`px-1 py-0.5 border-r border-slate-200 ${
                            isPending
                              ? 'bg-amber-100/70'
                              : isSaved
                              ? 'bg-emerald-50/80'
                              : isColO
                              ? 'bg-amber-50/35'
                              : 'bg-violet-50/35'
                          }`}
                        >
                          <div className="flex items-center gap-1 min-w-[165px] max-w-[230px]">
                            <button
                              type="button"
                              onClick={() => {
                                setNewRemarkDraft('');
                                setHistoryModal({ rowIndex: row.rowIndex, colIndex: colIdx });
                              }}
                              title={hoverTitle}
                              className="flex-1 min-w-0 text-left px-1.5 py-1 text-[11px] bg-white/95 hover:bg-white border border-slate-300/80 hover:border-violet-400 rounded cursor-pointer transition-colors"
                            >
                              {displayRemark ? (
                                <div className="truncate font-medium text-slate-900">
                                  {displayRemark}
                                </div>
                              ) : (
                                <span className="text-slate-400">— Add update...</span>
                              )}
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                setNewRemarkDraft('');
                                setHistoryModal({ rowIndex: row.rowIndex, colIndex: colIdx });
                              }}
                              title={hoverTitle}
                              className={`shrink-0 h-6 min-w-[22px] px-1.5 rounded border text-[10px] font-extrabold inline-flex items-center justify-center cursor-pointer transition-colors ${
                                histList.length > 0
                                  ? isColO
                                    ? 'bg-amber-700 text-white border-amber-800 hover:bg-amber-800'
                                    : 'bg-violet-700 text-white border-violet-800 hover:bg-violet-800'
                                  : isColO
                                  ? 'bg-amber-100 text-amber-900 border-amber-300 hover:bg-amber-200'
                                  : 'bg-violet-100 text-violet-900 border-violet-300 hover:bg-violet-200'
                              }`}
                            >
                              {isSaving ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : histList.length > 0 ? (
                                `+${histList.length}`
                              ) : (
                                '+'
                              )}
                            </button>
                          </div>
                        </td>
                      );
                    }

                    // Editable Columns H-O & Q-S
                    return (
                      <td
                        key={cellKey}
                        className={`px-1 py-0.5 border-r border-slate-200 whitespace-nowrap ${
                          isPending
                            ? 'bg-amber-100/70'
                            : isSaved
                            ? 'bg-emerald-50/80'
                            : isHO
                            ? 'bg-amber-50/30'
                            : isQS
                            ? 'bg-violet-50/30'
                            : 'bg-white'
                        }`}
                      >
                        <div className="relative flex items-center">
                          {dropdownOpts && dropdownOpts.length > 0 ? (
                            <select
                              value={val}
                              onFocus={() => {
                                activeEditingCellRef.current = cellKey;
                              }}
                              onBlur={() => {
                                activeEditingCellRef.current = null;
                              }}
                              onChange={(e) =>
                                handleCellLocalChange(row.rowIndex, colIdx, e.target.value, true)
                              }
                              className="w-full min-w-[135px] px-1.5 py-1 text-[11px] font-medium text-slate-900 bg-white border border-slate-300 rounded focus:outline-none focus:ring-1 focus:ring-violet-500 cursor-pointer"
                            >
                              <option value="">— Select —</option>
                              {val && !dropdownOpts.includes(val) && (
                                <option value={val}>{val}</option>
                              )}
                              {dropdownOpts.map((opt) => (
                                <option key={opt} value={opt}>
                                  {opt}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <input
                              type="text"
                              value={val}
                              onFocus={() => {
                                activeEditingCellRef.current = cellKey;
                              }}
                              onChange={(e) =>
                                handleCellLocalChange(row.rowIndex, colIdx, e.target.value, false)
                              }
                              onBlur={() => handleCellCommit(row.rowIndex, colIdx)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  (e.currentTarget as HTMLInputElement).blur();
                                }
                              }}
                              placeholder="—"
                              className="w-full min-w-[135px] px-1.5 py-1 text-[11px] text-slate-900 bg-white/95 border border-slate-300/80 hover:border-slate-400 focus:border-violet-500 rounded focus:outline-none focus:ring-1 focus:ring-violet-500"
                            />
                          )}

                          {isSaving && (
                            <Loader2 className="w-3 h-3 text-violet-600 animate-spin absolute right-1.5 pointer-events-none" />
                          )}
                          {!isSaving && isSaved && (
                            <Check className="w-3 h-3 text-emerald-600 absolute right-1.5 pointer-events-none" />
                          )}
                        </div>
                      </td>
                    );
                  })}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* COMPACT PAGINATION FOOTER */}
      {sheetData.rows.length > 0 && (
        <div className="px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
          <div>
            Showing <strong>{visibleRows.length.toLocaleString()}</strong> of{' '}
            <strong>{filteredRows.length.toLocaleString()}</strong> rows
          </div>

          <div className="flex items-center gap-2">
            <select
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setPage(1);
              }}
              className="px-1.5 py-0.5 bg-white border border-slate-300 rounded text-[11px] font-semibold text-slate-700 cursor-pointer"
            >
              <option value={50}>50 / page</option>
              <option value={100}>100 / page</option>
              <option value={250}>250 / page</option>
              <option value={0}>All Rows</option>
            </select>

            {pageSize > 0 && totalPages > 1 && (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage(p => Math.max(1, p - 1))}
                  className="p-1 bg-white border border-slate-300 rounded hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <span className="font-mono font-bold px-1.5">
                  {safePage} / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                  className="p-1 bg-white border border-slate-300 rounded hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* MULTI-UPDATE TIMESTAMPED HISTORY CARD MODAL (Col O & Col Q) */}
      {historyModal && (() => {
        const activeRow = sheetData.rows.find(r => r.rowIndex === historyModal.rowIndex);
        if (!activeRow) return null;

        const enquiryId = activeRow.cells[0] || `Row ${activeRow.rowIndex}`;
        const customerName = activeRow.cells[3] || '';
        const unitName = activeRow.cells[6] || '';
        const activeCol = historyModal.colIndex;
        const isColO = activeCol === ENQUIRY_COL_O_INDEX_0;

        const keyO = buildEnquiryHistoryKey(enquiryId, activeRow.rowIndex, ENQUIRY_COL_O_INDEX_0);
        const keyQ = buildEnquiryHistoryKey(enquiryId, activeRow.rowIndex, ENQUIRY_COL_Q_INDEX_0);
        const listO = remarkHistoryMap[keyO] || [];
        const listQ = remarkHistoryMap[keyQ] || [];

        const activeKey = isColO ? keyO : keyQ;
        const activeList = isColO ? listO : listQ;
        const currentCellText = String(activeRow.cells[activeCol] || '').trim();
        const hasUntrackedExisting = activeList.length === 0 && currentCellText !== '';
        const colTitle = isColO ? 'Col O · Latest Customer Update' : 'Col Q · Next Action Required';

        const commitHistoryUpdate = (nextList: EnquiryRemarkEntry[]) => {
          const latestVal = nextList.length > 0 ? nextList[nextList.length - 1].text : '';
          const noteCardText = formatEnquirySheetNote(nextList, colTitle);

          setRemarkHistoryMap(prev => {
            const copy = { ...prev };
            if (nextList.length > 0) copy[activeKey] = nextList;
            else delete copy[activeKey];
            return copy;
          });
          persistHistoryEntryToFirebase(activeKey, nextList);

          // Update visible cell immediately to latest remark
          setSheetData(prev => ({
            ...prev,
            rows: prev.rows.map(r => {
              if (r.rowIndex !== activeRow.rowIndex) return r;
              const nextCells = [...r.cells];
              nextCells[activeCol] = latestVal;
              return { ...r, cells: nextCells };
            })
          }));

          // Push BOTH latest cell value AND full Google Sheet Note Card
          const updateObj: PendingCellUpdate = {
            rowIndex: activeRow.rowIndex,
            colIndex: activeCol,
            value: latestVal,
            note: noteCardText
          };
          setPendingUpdates(prev => ({ ...prev, [`${activeRow.rowIndex}:${activeCol}`]: updateObj }));
          pushCellUpdatesToSheet([updateObj]);
        };

        const handleAddUpdate = (e: React.FormEvent) => {
          e.preventDefault();
          const cleanText = newRemarkDraft.trim();
          if (!cleanText) return;

          const now = new Date();
          const nextList: EnquiryRemarkEntry[] = [...activeList];

          // Preserve existing plain text remark as Entry #1 so nothing is lost
          if (nextList.length === 0 && currentCellText) {
            nextList.push({
              id: `prev_${Date.now()}`,
              text: currentCellText,
              timestamp: 'Previous Update',
              createdAt: new Date(now.getTime() - 1000).toISOString()
            });
          }

          nextList.push({
            id: `upd_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            text: cleanText,
            timestamp: formatEnquiryTimestampNow(now),
            createdAt: now.toISOString()
          });

          commitHistoryUpdate(nextList);
          setNewRemarkDraft('');
        };

        const handleDeleteUpdate = (entryId: string) => {
          const nextList = activeList.filter(item => item.id !== entryId);
          commitHistoryUpdate(nextList);
        };

        return (
          <div
            className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
            onClick={() => setHistoryModal(null)}
          >
            <div
              className="bg-white rounded-xl shadow-2xl border border-slate-200 w-full max-w-2xl overflow-hidden text-xs"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Modal Header */}
              <div className="px-4 py-3 bg-slate-900 text-white flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                      isColO ? 'bg-amber-600' : 'bg-violet-600'
                    }`}
                  >
                    <MessageSquarePlus className="w-4 h-4 text-white" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="font-bold text-sm text-white">Update History Card</h3>
                      <span className="font-mono text-[11px] font-bold px-1.5 py-0.5 rounded bg-white/15 text-amber-200">
                        {enquiryId}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-300 truncate mt-0.5">
                      {customerName}
                      {unitName ? ` · ${unitName}` : ''} · Sheet Row #{activeRow.rowIndex}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setHistoryModal(null)}
                  className="p-1 text-slate-400 hover:text-white hover:bg-white/10 rounded cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Column O / Column Q Switcher Tabs */}
              <div className="grid grid-cols-2 border-b border-slate-200 bg-slate-50">
                <button
                  type="button"
                  onClick={() => {
                    setNewRemarkDraft('');
                    setHistoryModal({ rowIndex: activeRow.rowIndex, colIndex: ENQUIRY_COL_O_INDEX_0 });
                  }}
                  className={`px-3 py-2 text-xs font-bold border-b-2 transition-colors cursor-pointer ${
                    isColO
                      ? 'bg-white text-amber-900 border-amber-600'
                      : 'text-slate-600 border-transparent hover:bg-slate-100'
                  }`}
                >
                  Col O · Latest Customer Update ({listO.length})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setNewRemarkDraft('');
                    setHistoryModal({ rowIndex: activeRow.rowIndex, colIndex: ENQUIRY_COL_Q_INDEX_0 });
                  }}
                  className={`px-3 py-2 text-xs font-bold border-b-2 transition-colors cursor-pointer ${
                    !isColO
                      ? 'bg-white text-violet-900 border-violet-600'
                      : 'text-slate-600 border-transparent hover:bg-slate-100'
                  }`}
                >
                  Col Q · Next Action Required ({listQ.length})
                </button>
              </div>

              <div className="p-4 space-y-3.5 max-h-[72vh] overflow-y-auto">
                {/* Add New Timestamped Update Form */}
                <form
                  onSubmit={handleAddUpdate}
                  className={`p-3 rounded-lg border space-y-2 ${
                    isColO ? 'bg-amber-50/70 border-amber-200' : 'bg-violet-50/70 border-violet-200'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-900 text-xs flex items-center gap-1.5">
                      <Plus className="w-3.5 h-3.5" />
                      Add New Update ({isColO ? 'Col O' : 'Col Q'})
                    </span>
                    <span className="text-[10px] text-slate-600 font-mono flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      Date &amp; Time auto-saved
                    </span>
                  </div>
                  <div className="flex gap-2 items-end">
                    <textarea
                      rows={2}
                      value={newRemarkDraft}
                      onChange={(e) => setNewRemarkDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          handleAddUpdate(e);
                        }
                      }}
                      placeholder={
                        isColO
                          ? 'Enter customer follow-up update (Press Enter to save)...'
                          : 'Enter next action required (Press Enter to save)...'
                      }
                      autoFocus
                      className="flex-1 px-2.5 py-1.5 bg-white border border-slate-300 rounded-md text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-violet-500 resize-none"
                    />
                    <button
                      type="submit"
                      disabled={!newRemarkDraft.trim()}
                      className={`px-3.5 py-2 text-xs font-bold text-white rounded-md shadow-xs disabled:opacity-50 cursor-pointer shrink-0 inline-flex items-center gap-1 ${
                        isColO ? 'bg-amber-700 hover:bg-amber-800' : 'bg-violet-700 hover:bg-violet-800'
                      }`}
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add</span>
                    </button>
                  </div>
                </form>

                {/* All Updates History List (Newest / Current on Top, Old Updates One-by-One Below) */}
                <div className="space-y-2">
                  <div className="text-[11px] font-bold text-slate-700 flex items-center justify-between">
                    <span>
                      All Updates ({activeList.length + (hasUntrackedExisting ? 1 : 0)})
                    </span>
                    <span className="text-[10px] font-normal text-slate-500">
                      Current remark displays in cell · Full history attaches as Card in Google Sheet
                    </span>
                  </div>

                  {activeList.length === 0 && !hasUntrackedExisting ? (
                    <div className="py-6 text-center text-slate-400 border border-dashed border-slate-200 rounded-lg">
                      No updates added yet for {isColO ? 'Column O' : 'Column Q'}.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {[...activeList].reverse().map((entry, revIdx) => {
                        const seqNum = activeList.length - revIdx;
                        const isLatest = revIdx === 0;
                        return (
                          <div
                            key={entry.id}
                            className={`p-2.5 rounded-lg border flex items-start justify-between gap-2 ${
                              isLatest
                                ? 'bg-emerald-50/60 border-emerald-300'
                                : 'bg-white border-slate-200'
                            }`}
                          >
                            <div className="min-w-0 space-y-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-mono text-[10px] font-extrabold px-1.5 py-0.5 rounded bg-slate-200 text-slate-700">
                                  #{seqNum}
                                </span>
                                {isLatest && (
                                  <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-600 text-white">
                                    Current
                                  </span>
                                )}
                                <span className="font-mono text-[10.5px] font-semibold text-slate-600 flex items-center gap-1">
                                  <Clock className="w-3 h-3 text-slate-400" />
                                  {entry.timestamp}
                                </span>
                              </div>
                              <p className="text-xs text-slate-900 whitespace-pre-wrap leading-relaxed">
                                {entry.text}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleDeleteUpdate(entry.id)}
                              title="Delete this update"
                              className="p-1 text-slate-400 hover:text-rose-600 rounded cursor-pointer shrink-0"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        );
                      })}

                      {hasUntrackedExisting && (
                        <div className="p-2.5 rounded-lg border bg-amber-50/40 border-amber-200 space-y-1">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-[10px] font-extrabold px-1.5 py-0.5 rounded bg-amber-200 text-amber-900">
                              #1
                            </span>
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-600 text-white">
                              Current
                            </span>
                            <span className="font-mono text-[10px] text-slate-500">
                              Existing Sheet Value
                            </span>
                          </div>
                          <p className="text-xs text-slate-900 whitespace-pre-wrap">{currentCellText}</p>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        );
      })()}
      {/* COLUMN HIDE / SHOW MANAGER MODAL */}
      {showColManager && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
          onClick={() => setShowColManager(false)}
        >
          <div
            className="bg-white rounded-xl shadow-2xl border border-slate-200 w-full max-w-2xl max-h-[85vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 bg-slate-900 text-white flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Columns className="w-4 h-4 text-violet-300 shrink-0" />
                <div>
                  <h3 className="text-sm font-bold leading-tight">Hide / Show Columns</h3>
                  <p className="text-[11px] text-slate-300">
                    Showing {visibleColumns.length} of {columnMeta.length} columns
                    {hiddenColCount > 0 ? ` · ${hiddenColCount} hidden` : ''}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {hiddenColCount > 0 && (
                  <button
                    type="button"
                    onClick={handleShowAllColumns}
                    className="px-2.5 py-1 text-[11px] font-bold bg-violet-600 hover:bg-violet-500 text-white rounded-md cursor-pointer transition-colors"
                  >
                    Show All
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowColManager(false)}
                  className="p-1 text-slate-300 hover:text-white rounded cursor-pointer"
                  aria-label="Close"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="p-4 overflow-y-auto space-y-4">
              {headerGroups.map((grp, grpIdx) => {
                const groupCols = columnMeta.filter(
                  c => c.colIdx >= grp.startCol && c.colIdx < grp.startCol + grp.colSpan
                );
                if (groupCols.length === 0) return null;
                const allHidden = groupCols.every(c => !visibleColSet.has(c.colIdx));
                const groupVisibleCount = groupCols.filter(c => visibleColSet.has(c.colIdx)).length;

                return (
                  <div
                    key={`col-mgr-grp-${grp.startCol}`}
                    className="border border-slate-200 rounded-lg overflow-hidden"
                  >
                    <div
                      className={`px-3 py-1.5 flex items-center justify-between gap-2 text-[11px] font-bold ${
                        GROUP_HEADER_PALETTE[grpIdx % GROUP_HEADER_PALETTE.length]
                      }`}
                    >
                      <span className="truncate">
                        {grp.label || `Section ${grpIdx + 1}`} ({groupVisibleCount}/{groupCols.length})
                      </span>
                      <button
                        type="button"
                        onClick={() => toggleGroupVisibility(grp.startCol, grp.colSpan)}
                        className="px-2 py-0.5 text-[10px] font-bold rounded bg-white/15 hover:bg-white/25 text-white cursor-pointer shrink-0 transition-colors"
                      >
                        {allHidden ? 'Show Section' : 'Hide Section'}
                      </button>
                    </div>

                    <div className="p-2 grid grid-cols-1 sm:grid-cols-2 gap-1.5 bg-slate-50/50">
                      {groupCols.map((col) => {
                        const isVisible = visibleColSet.has(col.colIdx);
                        const isLastVisible = isVisible && visibleColumns.length <= 1;
                        const labelText = col.primaryLabel.replace(/\s*\n\s*/g, ' ').trim();
                        const subText = col.secondaryLabel.replace(/\s*\n\s*/g, ' ').trim();

                        return (
                          <button
                            key={`col-toggle-${col.colIdx}`}
                            type="button"
                            disabled={isLastVisible}
                            onClick={() => toggleColumnVisibility(col.colIdx)}
                            className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-md border text-left transition-colors ${
                              isLastVisible
                                ? 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed'
                                : isVisible
                                ? 'bg-white border-emerald-300 text-slate-800 hover:bg-emerald-50/40 cursor-pointer'
                                : 'bg-slate-100/80 border-slate-200 text-slate-400 hover:bg-slate-200/60 cursor-pointer'
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className={`font-mono text-[10px] font-extrabold px-1.5 py-0.5 rounded shrink-0 ${
                                  isVisible
                                    ? 'bg-slate-900 text-white'
                                    : 'bg-slate-300 text-slate-600'
                                }`}
                              >
                                {col.letter}
                              </span>
                              <div className="min-w-0">
                                <div
                                  className={`text-xs font-semibold truncate ${
                                    isVisible ? 'text-slate-900' : 'line-through text-slate-500'
                                  }`}
                                  title={labelText}
                                >
                                  {labelText}
                                </div>
                                {subText && (
                                  <div className="text-[10px] text-slate-500 truncate" title={subText}>
                                    {subText}
                                  </div>
                                )}
                              </div>
                            </div>

                            {isVisible ? (
                              <Eye className="w-4 h-4 text-emerald-600 shrink-0" />
                            ) : (
                              <EyeOff className="w-4 h-4 text-slate-400 shrink-0" />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-2">
              <span className="text-[11px] text-slate-500">
                Click any column to hide or show it. Your layout is saved automatically.
              </span>
              <button
                type="button"
                onClick={() => setShowColManager(false)}
                className="px-3.5 py-1.5 text-xs font-bold bg-slate-900 hover:bg-slate-800 text-white rounded-md cursor-pointer"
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
