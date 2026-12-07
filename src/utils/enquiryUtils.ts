export const ENQUIRY_SPREADSHEET_ID = '1OoRFHEi62QorOq0iVNG6j38poqKf3pjwYqFXGIWlBRg';
export const ENQUIRY_TAB_NAME = 'Enquiry Followup';
export const DEFAULT_ENQUIRY_WEBAPP_URL =
  'https://script.google.com/macros/s/AKfycbxS7mdJqPX0qhBwmk5M0Xjjf7YTJ3D-Pq9s2FM9eZItkGFDZoTo82awHFDq577btZ65/exec';

export const LOCAL_STORAGE_ENQUIRY_WEBAPP_URL = 'ginza_fms_enquiry_webapp_url_v2';
export const LOCAL_STORAGE_ENQUIRY_CACHE = 'ginza_fms_enquiry_cache_v2';
export const LOCAL_STORAGE_ENQUIRY_COUNT = 'ginza_fms_enquiry_count_v1';

/**
 * Editable columns in Enquiry Followup:
 * - H to O => 0-based indices 7..14 (1-based cols 8..15)
 * - P (Inquiry Status: OPEN / CLOSED dropdown, 17th visual col after Row #) => 0-based index 15 (1-based col 16)
 * - Q to S => 0-based indices 16..18 (1-based cols 17..19)
 */
export const ENQUIRY_STATUS_COL_INDEX_0 = 15; // Col P (1-based Col 16, Inquiry Status)
export const ENQUIRY_STATUS_OPTIONS = ['OPEN', 'CLOSED'] as const;

/** Calendar date-picker columns: L (11), M (12), R (17) */
export const ENQUIRY_DATE_COL_INDICES_0: ReadonlySet<number> = new Set([11, 12, 17]);

export function isEnquiryDateCol(zeroBasedColIdx: number): boolean {
  return ENQUIRY_DATE_COL_INDICES_0.has(zeroBasedColIdx);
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

  // YYYY-MM-DD or YYYY/MM/DD
  const iso = s.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
  if (iso) {
    const y = Number(iso[1]);
    const m = Number(iso[2]);
    const d = Number(iso[3]);
    if (y >= 1900 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${y}-${pad(m)}-${pad(d)}`;
    }
  }

  // DD-MMM-YYYY or DD MMM YYYY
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

  // M/D/YYYY (sheet's US locale) or D/M/YYYY when first part > 12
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

/**
 * Parses Enquiry Followup Col B timestamps into UTC milliseconds for filtering & sorting.
 * Handles formats like:
 *  - "8-Sep-2026  13:16:24" / "10-Sep-2026  23:5:8"
 *  - "11/27/2024" / "11/27/2024 14:30:05"
 *  - "2026-09-08 13:16:24"
 */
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

  // 1. DD-MMM-YYYY [time] (primary 2026 sheet format: "8-Sep-2026  13:16:24")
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

  // 2. YYYY-MM-DD [time]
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

  // 3. M/D/YYYY [time] (sheet's US locale) or D/M/YYYY when first part > 12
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
  sheetName: string;
  lastSyncedAt: string;
  source: 'webapp' | 'cache';
}

/**
 * Generates the dedicated Google Apps Script code for Enquiry Followup (with Rows 1-3 as headers
 * and Cols H-O, P Status, and Q-S allowed for 2-way editing).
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
        dropdowns: {},
        timestamp: new Date().toISOString()
      });
    }

    var allValues = sheet.getRange(1, 1, lastRow, lastCol).getDisplayValues();
    var headers = allValues[0].map(function (h, idx) {
      var clean = String(h || '').trim();
      return clean || ('Col ' + (idx + 1));
    });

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

      sheet.getRange(rowNum, col1).setValue(u.value == null ? '' : String(u.value));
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
