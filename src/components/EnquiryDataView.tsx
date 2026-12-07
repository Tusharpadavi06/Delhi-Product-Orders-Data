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
  RotateCcw
} from 'lucide-react';
import {
  DEFAULT_ENQUIRY_WEBAPP_URL,
  ENQUIRY_STATUS_COL_INDEX_0,
  ENQUIRY_STATUS_OPTIONS,
  ENQUIRY_TAB_NAME,
  LOCAL_STORAGE_ENQUIRY_CACHE,
  LOCAL_STORAGE_ENQUIRY_COUNT,
  EnquirySheetPayload,
  EnquirySheetRow,
  buildEnquiryHeaderGroups,
  colIndexToLetter,
  isEnquiryColEditable,
  isEnquiryDateCol,
  isEnquiryFromSep2026Onwards,
  normalizeEnquiryStatus,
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
}

const DEFAULT_PAGE_SIZE = 100;

const GROUP_HEADER_PALETTE = [
  'bg-slate-900 text-slate-100 border-slate-700',
  'bg-amber-900 text-amber-50 border-amber-700',
  'bg-sky-900 text-sky-50 border-sky-700',
  'bg-teal-900 text-teal-50 border-teal-700',
  'bg-violet-900 text-violet-50 border-violet-700'
];

export const EnquiryDataView: React.FC<EnquiryDataViewProps> = ({
  isFullWidth,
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

        const nextPayload: EnquirySheetPayload = {
          headerRow1,
          headerRow2,
          headerRow3,
          rows,
          dropdowns,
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
            'Inquiry Status (Col P) update ke liye Apps Script me ALLOWED_EDIT_COLS ke andar "16: true" add karke New Version deploy karein.'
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

  const hasSubHeaderRow = useMemo(() => columnMeta.some(m => m.hasBothDistinct), [columnMeta]);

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
          <thead className="sticky top-0 z-30 select-none border-b-2 border-slate-800">
            {/* ROW 1: Section Group Banners (1. INQUIRY DETAILS, 2. CUSTOMER REQUIREMENT, etc.) */}
            <tr className="text-[10.5px] font-extrabold tracking-wide leading-tight">
              <th
                rowSpan={hasSubHeaderRow ? 3 : 2}
                className="px-2 py-1.5 text-center bg-slate-900 text-slate-200 border-r border-b border-slate-700 w-11 sticky left-0 z-40 align-middle"
              >
                Row
              </th>
              {headerGroups.map((grp, idx) => (
                <th
                  key={`grp-${grp.startCol}`}
                  colSpan={grp.colSpan}
                  className={`px-2.5 py-1.5 text-center border-r border-b whitespace-nowrap ${
                    GROUP_HEADER_PALETTE[idx % GROUP_HEADER_PALETTE.length]
                  }`}
                >
                  {grp.label || '\u00A0'}
                </th>
              ))}
            </tr>

            {/* ROW 2: Primary Column Headings from Sheet Row 2 (or Row 3 where Row 2 is blank) */}
            <tr className="text-[11px] font-bold leading-snug">
              {columnMeta.map((col) => {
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

                return (
                  <th
                    key={`h2-${col.colIdx}`}
                    rowSpan={hasSubHeaderRow && !col.hasBothDistinct ? 2 : 1}
                    className={`px-2 py-1.5 border-r border-b border-slate-300 text-center align-middle whitespace-pre-line ${bgClass}`}
                    style={{
                      minWidth: isStatusCol
                        ? '120px'
                        : isHO || isQS
                        ? '150px'
                        : FILTERABLE_COL_INDICES.has(col.colIdx)
                        ? '145px'
                        : col.colIdx === 5
                        ? '210px'
                        : '115px'
                    }}
                  >
                    <div className="flex flex-col items-center justify-center gap-1">
                      <span className="text-[9.5px] font-mono font-bold text-slate-500">
                        {col.letter}
                      </span>
                      <span>{col.primaryLabel}</span>
                      {isFilterableHere && (
                        <select
                          value={activeFilterVal}
                          onChange={(e) => {
                            const val = e.target.value;
                            setColFilters(prev => ({ ...prev, [col.colIdx]: val }));
                            setPage(1);
                          }}
                          className={`mt-0.5 w-full max-w-[140px] px-1 py-0.5 text-[10px] font-semibold rounded border focus:outline-none focus:ring-1 focus:ring-violet-500 cursor-pointer ${
                            activeFilterVal
                              ? 'bg-violet-100 border-violet-500 text-violet-950'
                              : 'bg-white border-slate-300 text-slate-700'
                          }`}
                          title={`Filter by ${col.primaryLabel}`}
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

            {/* ROW 3: Secondary Sub-Headings from Sheet Row 3 (only for columns with distinct Row 2 & Row 3 text) */}
            {hasSubHeaderRow && (
              <tr className="text-[10px] font-semibold leading-tight">
                {columnMeta.map((col) => {
                  if (!col.hasBothDistinct) return null;
                  const isHO = col.colIdx >= 7 && col.colIdx <= 14;
                  const isFilterableHere = FILTERABLE_COL_INDICES.has(col.colIdx);
                  const activeFilterVal = colFilters[col.colIdx] || '';
                  const filterOpts = colFilterOptions[col.colIdx] || [];
                  return (
                    <th
                      key={`h3-${col.colIdx}`}
                      className={`px-2 py-1 border-r border-slate-300 text-center whitespace-pre-line ${
                        isHO
                          ? 'bg-amber-100/70 text-amber-900'
                          : 'bg-slate-200/75 text-slate-700'
                      }`}
                    >
                      <div className="flex flex-col items-center justify-center gap-1">
                        <span>{col.secondaryLabel}</span>
                        {isFilterableHere && (
                          <select
                            value={activeFilterVal}
                            onChange={(e) => {
                              const val = e.target.value;
                              setColFilters(prev => ({ ...prev, [col.colIdx]: val }));
                              setPage(1);
                            }}
                            className={`w-full max-w-[140px] px-1 py-0.5 text-[10px] font-semibold rounded border focus:outline-none focus:ring-1 focus:ring-violet-500 cursor-pointer ${
                              activeFilterVal
                                ? 'bg-violet-100 border-violet-500 text-violet-950'
                                : 'bg-white border-slate-300 text-slate-700'
                            }`}
                            title={`Filter by ${col.secondaryLabel}`}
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
                  colSpan={Math.max(colCount + 1, 2)}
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

                  {columnMeta.map((col) => {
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
    </div>
  );
};
