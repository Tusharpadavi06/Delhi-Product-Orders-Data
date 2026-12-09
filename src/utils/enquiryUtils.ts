export const ENQUIRY_SPREADSHEET_ID = '1OoRFHEi62QorOq0iVNG6j38poqKf3pjwYqFXGIWlBRg';
export const ENQUIRY_TAB_NAME = 'Enquiry Followup';
export const DEFAULT_ENQUIRY_WEBAPP_URL =
  'https://script.google.com/macros/s/AKfycbxS7mdJqPX0qhBwmk5M0Xjjf7YTJ3D-Pq9s2FM9eZItkGFDZoTo82awHFDq577btZ65/exec';

export const LOCAL_STORAGE_ENQUIRY_WEBAPP_URL = 'ginza_fms_enquiry_webapp_url_v2';
export const LOCAL_STORAGE_ENQUIRY_CACHE = 'ginza_fms_enquiry_cache_v2';
export const LOCAL_STORAGE_ENQUIRY_COUNT = 'ginza_fms_enquiry_count_v1';
export const LOCAL_STORAGE_ENQUIRY_HISTORY = 'ginza_fms_enquiry_remark_history_v1';

/**
 * Editable columns in Enquiry Followup:
 * - H to O => 0-based indices 7..14 (1-based cols 8..15)
 * - P (Inquiry Status: OPEN / CLOSED dropdown, 17th visual col after Row #) => 0-based index 15 (1-based col 16)
 * - Q to S => 0-based indices 16..18 (1-based cols 17..19)
 */
export const ENQUIRY_STATUS_COL_INDEX_0 = 15; // Col P (1-based Col 16, Inquiry Status)
export const ENQUIRY_STATUS_OPTIONS = ['OPEN', 'CLOSED'] as const;

/** Multi-update timestamped history card columns: O (14) & Q (16) */
export const ENQUIRY_COL_O_INDEX_0 = 14; // Col O: Latest Customer Update
export const ENQUIRY_COL_Q_INDEX_0 = 16; // Col Q: Next Action Required
export const ENQUIRY_HISTORY_COL_INDICES_0: ReadonlySet<number> = new Set([
  ENQUIRY_COL_O_INDEX_0,
  ENQUIRY_COL_Q_INDEX_0
]);

export function isEnquiryHistoryCol(zeroBasedColIdx: number): boolean {
  return ENQUIRY_HISTORY_COL_INDICES_0.has(zeroBasedColIdx);
}

/** Calendar date-picker columns: L (11), M (12), R (17) */
export const ENQUIRY_DATE_COL_INDICES_0: ReadonlySet<number> = new Set([11, 12, 17]);

export function isEnquiryDateCol(zeroBasedColIdx: number): boolean {
  return ENQUIRY_DATE_COL_INDICES_0.has(zeroBasedColIdx);
}

export interface EnquiryRemarkEntry {
  id: string;
  text: string;
  timestamp: string; // e.g. "07/12/2026, 09:42:15 pm"
  createdAt: string; // ISO string
}

export function formatEnquiryTimestampNow(d: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const day = pad(d.getDate());
  const mon = pad(d.getMonth() + 1);
  const yr = d.getFullYear();
  let hrs = d.getHours();
  const mins = pad(d.getMinutes());
  const secs = pad(d.getSeconds());
  const ampm = hrs >= 12 ? 'pm' : 'am';
  hrs = hrs % 12;
  if (hrs === 0) hrs = 12;
  return `${day}/${mon}/${yr}, ${pad(hrs)}:${mins}:${secs} ${ampm}`;
}

/** Builds a Firebase-safe stable key for an Enquiry row + column (O or Q) */
export function buildEnquiryHistoryKey(enquiryId: string, rowIndex: number, colIndex: number): string {
  const cleanId = String(enquiryId || '')
    .trim()
    .toLowerCase()
    .replace(/[.#$/[\]\s]+/g, '_')
    .replace(/[^a-z0-9_-]/g, '');
  const base = cleanId || `row_${rowIndex}`;
  const colTag = colIndex === ENQUIRY_COL_O_INDEX_0 ? 'colO' : colIndex === ENQUIRY_COL_Q_INDEX_0 ? 'colQ' : `col${colIndex}`;
  return `${base}__${colTag}`;
}

/** Formats all updates into a crisp hover/click card note for Google Sheets (cell.setNote) */
export function formatEnquirySheetNote(entries: EnquiryRemarkEntry[], title?: string): string {
  if (!entries || entries.length === 0) return '';
  const heading = title
    ? `${title} (${entries.length} update${entries.length > 1 ? 's' : ''})`
    : `Update History (${entries.length} update${entries.length > 1 ? 's' : ''})`;
  const divider = '──────────────────────────';
  // Show newest first in Google Sheet card so latest update is immediately visible at top
  const lines = [...entries]
    .reverse()
    .map((entry, idx) => {
      const num = entries.length - idx;
      const latestTag = idx === 0 ? ' [LATEST]' : '';
      return `#${num} [${entry.timestamp}]${latestTag}\n${entry.text}`;
    });
  return `${heading}\n${divider}\n${lines.join('\n\n')}`;
}

/** Parses a Google Sheet Note Card back into EnquiryRemarkEntry[] (oldest -> newest) */
export function parseEnquirySheetNote(noteText: string): EnquiryRemarkEntry[] {
  const clean = String(noteText || '').trim();
  if (!clean) return [];

  const blocks = clean.split(/\n\s*\n/);
  const parsed: Array<{ num: number; entry: EnquiryRemarkEntry }> = [];

  blocks.forEach((blk, idx) => {
    const trimmed = blk.trim();
    if (!trimmed) return;
    // Match "#2 [07/12/2026, 09:42:15 pm] [LATEST]\nSome remark"
    const m = trimmed.match(/^#(\d+)\s+\[([^\]]+)\](?:\s+\[LATEST\])?\s*\n([\s\S]+)$/);
    if (m) {
      parsed.push({
        num: Number(m[1]) || idx + 1,
        entry: {
          id: `sheet_note_${m[1]}_${idx}`,
          timestamp: m[2].trim(),
          text: m[3].trim(),
          createdAt: ''
        }
      });
    }
  });

  if (parsed.length === 0) return [];
  // Sort ascending by #num (oldest -> newest)
  parsed.sort((a, b) => a.num - b.num);
  return parsed.map(p => p.entry);
}

const SHORT_MONTHS: Record<string, number> = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12
};

/** Converts Google Sheet date display string (YYYY-MM-DD, M/D/YYYY, D/M/YYYY, D-MMM-YYYY) to YYYY-MM-DD for <input type="date"> */
export function toEnquiryHtmlDateValue(rawVal: string): string {
  const s = String(rawVal || '').trim();
  if (!s) return '';

  const pad = (n: number) => String(n).padStart(2, '0');

  const iso = s.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
  if (iso) {
    const y = Number(iso[1]);
    const m = Number(iso[2]);
    const d = Number(iso[3]);
    if (y >= 1900 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${y}-${pad(m)}-${pad(d)}`;
    }
  }

  const dMonY = s.match(/^(\d{1,2})[\s\-\/]([a-zA-Z]+)[\s\-\/,]+(\d{2,4})/);
  if (dMonY) {
    const d = Number(dMonY[1]);
    const m = SHORT_MONTHS[dMonY[2].toLowerCase()];
    let y = Number(dMonY[3]);
    if (y < 100) y += 2000;
    if (m && d >= 1 && d <= 31) {
      return `${y}-${pad(m)}-${pad(d)}`;
    }
  }

  const parts = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})/);
  if (parts) {
    const first = Number(parts[1]);
    const second = Number(parts[2]);
    let y = Number(parts[3]);
    if (y < 100) y += 2000;

    let m = first;
    let d = second;
    if (first > 12 && second <= 12) {
      d = first;
      m = second;
    }
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${y}-${pad(m)}-${pad(d)}`;
    }
  }

  return '';
}

/** Cutoff timestamp: 1 Sep 2026 00:00:00 UTC (only show records from Sep 2026 onwards) */
export const ENQUIRY_MIN_DATE_MS = Date.UTC(2026, 8, 1, 0, 0, 0);

/** Parses Enquiry Followup Col B timestamps into UTC milliseconds for filtering & sorting. */
export function parseEnquiryTimestampMs(rawVal: string): number | null {
  const s = String(rawVal || '').trim();
  if (!s) return null;

  const parseTime = (rest: string): [number, number, number] => {
    const tm = rest.match(/(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?(?:\s*(am|pm))?/i);
    if (!tm) return [0, 0, 0];
    let h = Number(tm[1]) || 0;
    const min = Number(tm[2]) || 0;
    const sec = Number(tm[3]) || 0;
    const mer = (tm[4] || '').toLowerCase();
    if (mer === 'pm' && h < 12) h += 12;
    if (mer === 'am' && h === 12) h = 0;
    return [h, min, sec];
  };

  const dMonY = s.match(/^(\d{1,2})[\s\-\/]([a-zA-Z]+)[\s\-\/,]+(\d{2,4})(.*)$/);
  if (dMonY) {
    const d = Number(dMonY[1]);
    const m = SHORT_MONTHS[dMonY[2].toLowerCase()];
    let y = Number(dMonY[3]);
    if (y < 100) y += 2000;
    if (m && d >= 1 && d <= 31) {
      const [h, min, sec] = parseTime(dMonY[4] || '');
      return Date.UTC(y, m - 1, d, h, min, sec);
    }
  }

  const iso = s.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})(.*)$/);
  if (iso) {
    const y = Number(iso[1]);
    const m = Number(iso[2]);
    const d = Number(iso[3]);
    if (y >= 1900 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      const [h, min, sec] = parseTime(iso[4] || '');
      return Date.UTC(y, m - 1, d, h, min, sec);
    }
  }

  const slash = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})(.*)$/);
  if (slash) {
    const first = Number(slash[1]);
    const second = Number(slash[2]);
    let y = Number(slash[3]);
    if (y < 100) y += 2000;
    let m = first;
    let d = second;
    if (first > 12 && second <= 12) {
      d = first;
      m = second;
    }
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      const [h, min, sec] = parseTime(slash[4] || '');
      return Date.UTC(y, m - 1, d, h, min, sec);
    }
  }

  return null;
}

export function isEnquiryFromSep2026Onwards(timestampVal: string): boolean {
  const ms = parseEnquiryTimestampMs(timestampVal);
  return ms !== null && ms >= ENQUIRY_MIN_DATE_MS;
}

export const ENQUIRY_EDITABLE_COL_INDICES_0: ReadonlySet<number> = new Set([
  7, 8, 9, 10, 11, 12, 13, 14, // H - O
  15, // P (Inquiry Status: OPEN / CLOSED)
  16, 17, 18 // Q - S
]);

export function isEnquiryColEditable(zeroBasedColIdx: number): boolean {
  return ENQUIRY_EDITABLE_COL_INDICES_0.has(zeroBasedColIdx);
}

/** Normalize Inquiry Status values (OPEN, CLOSE / Closed / CLOSED) cleanly to dropdown value */
export function normalizeEnquiryStatus(rawVal: string): string {
  const upper = String(rawVal || '').trim().toUpperCase();
  if (upper === 'OPEN') return 'OPEN';
  if (upper === 'CLOSED' || upper === 'CLOSE') return 'CLOSED';
  return String(rawVal || '').trim();
}

/** Converts 0-based column index to spreadsheet letter (0 -> A, 7 -> H, 15 -> P, 18 -> S) */
export function colIndexToLetter(zeroBasedIdx: number): string {
  let n = zeroBasedIdx + 1;
  let result = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    result = String.fromCharCode(65 + rem) + result;
    n = Math.floor((n - 1) / 26);
  }
  return result;
}

export interface EnquiryHeaderGroup {
  label: string;
  startCol: number;
  colSpan: number;
}

/** Groups Row 1 merged section banners (e.g. "1. INQUIRY DETAILS" spanning A–G) */
export function buildEnquiryHeaderGroups(row1: string[], colCount: number): EnquiryHeaderGroup[] {
  const groups: EnquiryHeaderGroup[] = [];
  const isPlaceholder = (s: string) => {
    const t = String(s || '').trim();
    return t === '' || /^Col\s+\d+$/i.test(t) || /^Col\s+[A-Z]+$/i.test(t);
  };

  let current: EnquiryHeaderGroup | null = null;
  for (let i = 0; i < colCount; i++) {
    const raw = String(row1[i] || '').trim();
    if (!isPlaceholder(raw)) {
      if (current) groups.push(current);
      current = { label: raw, startCol: i, colSpan: 1 };
    } else if (current) {
      current.colSpan += 1;
    } else {
      current = { label: '', startCol: i, colSpan: 1 };
    }
  }
  if (current) groups.push(current);
  return groups;
}

export interface EnquirySheetRow {
  /** Exact 1-based row number in Google Sheet (Row 4 = first data row after 3 heading rows) */
  rowIndex: number;
  /** Display values aligned with columns (0-based: index 0 = Col A, 15 = Col P, etc.) */
  cells: string[];
}

export interface EnquirySheetPayload {
  /** Row 1 section group headers */
  headerRow1: string[];
  /** Row 2 primary column headers */
  headerRow2: string[];
  /** Row 3 secondary/form field headers */
  headerRow3: string[];
  /** Data rows strictly from Google Sheet Row 4 onwards */
  rows: EnquirySheetRow[];
  /** Optional dropdown validation options keyed by 0-based column index */
  dropdowns: Record<number, string[]>;
  /** Optional Google Sheet cell notes for O & Q keyed by `${rowIndex}:${colIndex}` */
  notes?: Record<string, string>;
  sheetName: string;
  lastSyncedAt: string;
  source: 'webapp' | 'cache';
}

// In-memory cache so switching back and forth to Enquiry Data renders in 0ms without re-parsing or waiting
let memoryEnquiryPayload: EnquirySheetPayload | null = null;
let memoryEnquirySyncedAtMs = 0;
let inFlightEnquiryFetch: Promise<EnquirySheetPayload> | null = null;

export function getMemoryEnquiryPayload(): { payload: EnquirySheetPayload | null; syncedAtMs: number } {
  return { payload: memoryEnquiryPayload, syncedAtMs: memoryEnquirySyncedAtMs };
}

export function setMemoryEnquiryPayload(payload: EnquirySheetPayload, markFresh = true): void {
  memoryEnquiryPayload = payload;
  if (markFresh) {
    memoryEnquirySyncedAtMs = Date.now();
  }
  try {
    localStorage.setItem(LOCAL_STORAGE_ENQUIRY_CACHE, JSON.stringify(payload));
    localStorage.setItem(LOCAL_STORAGE_ENQUIRY_COUNT, String(payload.rows.length));
  } catch {}
}

export function readLocalEnquiryPayload(): EnquirySheetPayload | null {
  if (memoryEnquiryPayload && memoryEnquiryPayload.rows.length > 0) {
    return memoryEnquiryPayload;
  }
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_ENQUIRY_CACHE);
    if (raw) {
      const parsed = JSON.parse(raw) as EnquirySheetPayload;
      if (parsed && Array.isArray(parsed.headerRow1) && Array.isArray(parsed.rows)) {
        const sep2026Cached = parsed.rows.filter(r => isEnquiryFromSep2026Onwards(r.cells?.[1] || ''));
        const normalized: EnquirySheetPayload = { ...parsed, rows: sep2026Cached, source: 'cache' };
        memoryEnquiryPayload = normalized;
        return normalized;
      }
    }
  } catch {}
  return null;
}

/** Fast Firebase snapshot fallback (<300ms) for first-time browsers before Apps Script finishes cold-start */
export async function readFirebaseEnquiryFastCache(
  firebaseUrl?: string,
  firebaseSecret?: string
): Promise<EnquirySheetPayload | null> {
  const cleanBase = (firebaseUrl || '').trim().replace(/\/+$/, '');
  if (!cleanBase || !cleanBase.startsWith('http')) return null;
  const cleanSecret = (firebaseSecret || '').trim();
  const authQuery = cleanSecret ? `?auth=${encodeURIComponent(cleanSecret)}` : '';
  try {
    const res = await fetch(`${cleanBase}/enquiry_fast_cache.json${authQuery}`);
    if (!res.ok) return null;
    const data = await res.json();
    if (!data || typeof data !== 'object' || data.error || !Array.isArray(data.rows)) return null;
    const rows: EnquirySheetRow[] = data.rows
      .filter((r: any) => r && typeof r === 'object' && Array.isArray(r.cells))
      .map((r: any) => ({ rowIndex: Number(r.rowIndex), cells: r.cells.map((c: any) => String(c ?? '')) }))
      .filter((r: EnquirySheetRow) => isEnquiryFromSep2026Onwards(r.cells[1] || ''));
    if (rows.length === 0) return null;
    return {
      headerRow1: Array.isArray(data.headerRow1) ? data.headerRow1.map((x: any) => String(x ?? '')) : [],
      headerRow2: Array.isArray(data.headerRow2) ? data.headerRow2.map((x: any) => String(x ?? '')) : [],
      headerRow3: Array.isArray(data.headerRow3) ? data.headerRow3.map((x: any) => String(x ?? '')) : [],
      rows,
      dropdowns: data.dropdowns && typeof data.dropdowns === 'object' ? data.dropdowns : {},
      notes: data.notes && typeof data.notes === 'object' ? data.notes : {},
      sheetName: String(data.sheetName || ENQUIRY_TAB_NAME),
      lastSyncedAt: String(data.lastSyncedAt || ''),
      source: 'cache'
    };
  } catch {
    return null;
  }
}

export async function writeFirebaseEnquiryFastCache(
  payload: EnquirySheetPayload,
  firebaseUrl?: string,
  firebaseSecret?: string
): Promise<void> {
  const cleanBase = (firebaseUrl || '').trim().replace(/\/+$/, '');
  if (!cleanBase || !cleanBase.startsWith('http')) return;
  const cleanSecret = (firebaseSecret || '').trim();
  const authQuery = cleanSecret ? `?auth=${encodeURIComponent(cleanSecret)}` : '';
  try {
    await fetch(`${cleanBase}/enquiry_fast_cache.json${authQuery}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        headerRow1: payload.headerRow1,
        headerRow2: payload.headerRow2,
        headerRow3: payload.headerRow3,
        rows: payload.rows,
        dropdowns: payload.dropdowns,
        notes: payload.notes || {},
        sheetName: payload.sheetName,
        lastSyncedAt: payload.lastSyncedAt,
        updatedAt: new Date().toISOString()
      })
    });
  } catch {}
}

/** Deduplicated live Apps Script fetch (reused by startup background prefetch and EnquiryDataView) */
export async function fetchLiveEnquiryPayload(
  webAppUrl: string = DEFAULT_ENQUIRY_WEBAPP_URL,
  firebaseUrl?: string,
  firebaseSecret?: string
): Promise<EnquirySheetPayload> {
  if (inFlightEnquiryFetch) return inFlightEnquiryFetch;

  inFlightEnquiryFetch = (async () => {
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

    setMemoryEnquiryPayload(nextPayload, true);
    // Update shared fast-cache in Firebase asynchronously (non-blocking)
    if (firebaseUrl) {
      writeFirebaseEnquiryFastCache(nextPayload, firebaseUrl, firebaseSecret).catch(() => {});
    }
    return nextPayload;
  })().finally(() => {
    inFlightEnquiryFetch = null;
  });

  return inFlightEnquiryFetch;
}

/**
 * Generates the dedicated Google Apps Script code for Enquiry Followup:
 * - Allows 2-way edits on Cols H-S (including Col P Inquiry Status = 16)
 * - Saves & reads Google Sheet Cell Notes (floating hover Card) on Col O (15) & Col Q (17)
 */
export function generateEnquiryAppsScriptCode(
  spreadsheetId: string = ENQUIRY_SPREADSHEET_ID,
  sheetTabName: string = ENQUIRY_TAB_NAME
): string {
  return `var ENQUIRY_SHEET_ID = '${spreadsheetId}';
var ENQUIRY_TAB_NAME = '${sheetTabName}';

// Strictly allowed 1-based columns: H-O (8..15), P Status (16), Q-S (17..19)
var ALLOWED_EDIT_COLS = {
  8: true, 9: true, 10: true, 11: true, 12: true, 13: true, 14: true, 15: true,
  16: true,
  17: true, 18: true, 19: true
};

// Columns that support Google Sheet Note Cards (O = 15, Q = 17)
var NOTE_CARD_COLS = { 15: true, 17: true };

function getTargetSheet_(requestedTab) {
  var ss = null;
  try {
    ss = SpreadsheetApp.openById(ENQUIRY_SHEET_ID);
  } catch (e) {
    ss = SpreadsheetApp.getActiveSpreadsheet();
  }
  if (!ss) throw new Error('Unable to open Google Spreadsheet: ' + ENQUIRY_SHEET_ID);

  var tabName = (requestedTab || ENQUIRY_TAB_NAME || '').toString().trim();
  var sheet = ss.getSheetByName(tabName);
  if (!sheet) {
    var sheets = ss.getSheets();
    var targetLower = tabName.toLowerCase();
    for (var i = 0; i < sheets.length; i++) {
      if (sheets[i].getName().trim().toLowerCase() === targetLower) {
        sheet = sheets[i];
        break;
      }
    }
  }
  if (!sheet) throw new Error('Sheet tab "' + tabName + '" not found.');
  return sheet;
}

function jsonOut_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
  try {
    var params = (e && e.parameter) ? e.parameter : {};
    var action = (params.action || 'read').toString().toLowerCase();
    var sheet = getTargetSheet_(params.sheet);

    var lastRow = sheet.getLastRow();
    var lastCol = Math.max(sheet.getLastColumn(), 20);

    if (action === 'ping') {
      return jsonOut_({
        ok: true,
        message: 'Connected to Enquiry Followup',
        sheetName: sheet.getName(),
        rowCount: Math.max(0, lastRow - 3),
        colCount: lastCol,
        timestamp: new Date().toISOString()
      });
    }

    if (lastRow === 0) {
      return jsonOut_({
        ok: true,
        sheetName: sheet.getName(),
        headers: [],
        rows: [],
        notes: {},
        dropdowns: {},
        timestamp: new Date().toISOString()
      });
    }

    var allValues = sheet.getRange(1, 1, lastRow, lastCol).getDisplayValues();
    var headers = allValues[0].map(function (h, idx) {
      var clean = String(h || '').trim();
      return clean || ('Col ' + (idx + 1));
    });

    // Read Google Sheet Note Cards for Column O (15) and Column Q (17)
    var notes = {};
    if (lastRow >= 4) {
      var notesO = sheet.getRange(4, 15, lastRow - 3, 1).getNotes();
      var notesQ = sheet.getRange(4, 17, lastRow - 3, 1).getNotes();
      for (var nIdx = 0; nIdx < notesO.length; nIdx++) {
        var rNum = nIdx + 4;
        var nO = String(notesO[nIdx][0] || '').trim();
        var nQ = String(notesQ[nIdx][0] || '').trim();
        if (nO) notes[rNum + ':14'] = nO;
        if (nQ) notes[rNum + ':16'] = nQ;
      }
    }

    var rows = [];
    for (var r = 1; r < allValues.length; r++) {
      var rowArr = allValues[r];
      var hasData = false;
      for (var c = 0; c < rowArr.length; c++) {
        if (String(rowArr[c] || '').trim() !== '') {
          hasData = true;
          break;
        }
      }
      if (!hasData) continue;
      rows.push({ rowIndex: r + 1, cells: rowArr });
    }

    return jsonOut_({
      ok: true,
      sheetName: sheet.getName(),
      headers: headers,
      rows: rows,
      notes: notes,
      dropdowns: {},
      timestamp: new Date().toISOString()
    });
  } catch (err) {
    return jsonOut_({ ok: false, error: err && err.message ? err.message : String(err) });
  }
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(15000);
    var rawBody = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    var payload = JSON.parse(rawBody);
    var sheet = getTargetSheet_(payload.sheet);

    var updates = Array.isArray(payload.updates) ? payload.updates : [];
    var updatedCount = 0;
    var touchedRows = {};

    for (var i = 0; i < updates.length; i++) {
      var u = updates[i];
      var rowNum = Number(u.rowIndex);
      var col1 = Number(u.colIndex) + 1;
      if (!rowNum || rowNum < 4 || !ALLOWED_EDIT_COLS[col1]) continue;

      var range = sheet.getRange(rowNum, col1);
      range.setValue(u.value == null ? '' : String(u.value));

      // Attach/update floating History Card Note in Google Sheets for Col O (15) & Col Q (17)
      if (NOTE_CARD_COLS[col1] && u.note !== undefined) {
        var noteText = String(u.note || '').trim();
        if (noteText) {
          range.setNote(noteText);
        } else {
          range.clearNote();
        }
      }

      updatedCount++;
      touchedRows[rowNum] = true;
    }

    SpreadsheetApp.flush();

    var lastCol = Math.max(sheet.getLastColumn(), 20);
    var refreshedRows = {};
    var rowKeys = Object.keys(touchedRows);
    for (var k = 0; k < rowKeys.length; k++) {
      var rIdx = Number(rowKeys[k]);
      refreshedRows[rIdx] = sheet.getRange(rIdx, 1, 1, lastCol).getDisplayValues()[0];
    }

    return jsonOut_({
      ok: true,
      updatedCount: updatedCount,
      refreshedRows: refreshedRows,
      timestamp: new Date().toISOString()
    });
  } catch (err) {
    return jsonOut_({ ok: false, error: err && err.message ? err.message : String(err) });
  } finally {
    try { lock.releaseLock(); } catch (e2) {}
  }
}
`;
}
