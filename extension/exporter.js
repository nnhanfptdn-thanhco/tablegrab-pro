/**
 * Core table normalization, filtering, and export utilities (ESM).
 * Zero external dependencies — safe for Chrome Extension MV3 & Node.js tests.
 */

function cleanCellText(value) {
  if (value === null || value === undefined) {
    return "";
  }
  return String(value).replace(/\r\n/g, "\n").trim();
}

function makeUniqueHeaders(rawHeaders, columnCount) {
  const counts = new Map();
  const result = [];

  for (let i = 0; i < columnCount; i += 1) {
    const raw = i < rawHeaders.length ? cleanCellText(rawHeaders[i]) : "";
    const base = raw || `Column ${i + 1}`;
    const seen = counts.get(base) || 0;

    if (seen === 0) {
      counts.set(base, 1);
      result.push(base);
    } else {
      let suffix = seen + 1;
      let candidate = `${base} (${suffix})`;
      while (counts.has(candidate)) {
        suffix += 1;
        candidate = `${base} (${suffix})`;
      }
      counts.set(base, suffix);
      counts.set(candidate, 1);
      result.push(candidate);
    }
  }
  return result;
}

/**
 * Normalize raw table structure:
 * - Fills blank headers as "Column 1", "Column 2", ...
 * - Deduplicates repeated headers as "Price (2)", "Price (3)", ...
 * - Pads short rows or trims oversized rows to match column count.
 */
export function normalizeTableData(rawTable) {
  const input = rawTable || {};
  const rawHeaders = Array.isArray(input.headers) ? input.headers : [];
  const rawRows = Array.isArray(input.rows) ? input.rows : [];

  const maxRowLength = rawRows.reduce(
    (max, row) => (Array.isArray(row) ? Math.max(max, row.length) : max),
    0
  );
  const columnCount = rawHeaders.length > 0 ? rawHeaders.length : maxRowLength;

  if (columnCount === 0) {
    return {
      caption: cleanCellText(input.caption),
      headers: [],
      rows: [],
    };
  }

  const headers = makeUniqueHeaders(rawHeaders, columnCount);
  const rows = rawRows
    .filter((row) => Array.isArray(row))
    .map((row) => {
      const normalizedRow = [];
      for (let i = 0; i < columnCount; i += 1) {
        normalizedRow.push(i < row.length ? cleanCellText(row[i]) : "");
      }
      return normalizedRow;
    });

  return {
    caption: cleanCellText(input.caption),
    headers,
    rows,
  };
}

/**
 * Filter columns by index and rows by case-insensitive substring query
 * across the visible selected columns.
 */
export function filterTable(table, { selectedColumnIndices, searchQuery } = {}) {
  const normalized = normalizeTableData(table);
  const totalCols = normalized.headers.length;

  let activeIndices;
  if (Array.isArray(selectedColumnIndices)) {
    const validSet = new Set();
    activeIndices = [];
    for (const idx of selectedColumnIndices) {
      if (Number.isInteger(idx) && idx >= 0 && idx < totalCols && !validSet.has(idx)) {
        validSet.add(idx);
        activeIndices.push(idx);
      }
    }
  } else {
    activeIndices = normalized.headers.map((_, idx) => idx);
  }

  const filteredHeaders = activeIndices.map((idx) => normalized.headers[idx]);
  const query = typeof searchQuery === "string" ? searchQuery.trim().toLowerCase() : "";

  const projectedRows = normalized.rows.map((row) =>
    activeIndices.map((idx) => row[idx] ?? "")
  );

  const filteredRows = query
    ? projectedRows.filter((row) =>
        row.some((cell) => cell.toLowerCase().includes(query))
      )
    : projectedRows;

  return {
    caption: normalized.caption,
    headers: filteredHeaders,
    rows: filteredRows,
  };
}

function escapeCsvCell(value, delimiter) {
  const str = value === null || value === undefined ? "" : String(value);
  const mustQuote =
    str.includes(delimiter) ||
    str.includes('"') ||
    str.includes("\n") ||
    str.includes("\r");

  if (!mustQuote) {
    return str;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

/**
 * Convert table to RFC-4180 CSV with UTF-8 BOM by default so Excel displays
 * Vietnamese and Unicode characters properly on Windows/macOS.
 */
export function toCSV(table, { delimiter = ",", includeBom = true } = {}) {
  const normalized = normalizeTableData(table);
  if (normalized.headers.length === 0) {
    return includeBom ? "\uFEFF" : "";
  }

  const lines = [
    normalized.headers.map((h) => escapeCsvCell(h, delimiter)).join(delimiter),
    ...normalized.rows.map((row) =>
      row.map((cell) => escapeCsvCell(cell, delimiter)).join(delimiter)
    ),
  ];

  const csvBody = lines.join("\r\n");
  return includeBom ? `\uFEFF${csvBody}` : csvBody;
}

/**
 * Convert table into a JSON string representing an array of header-keyed objects.
 */
export function toJSON(table, { pretty = true } = {}) {
  const normalized = normalizeTableData(table);
  const records = normalized.rows.map((row) => {
    const obj = {};
    normalized.headers.forEach((header, idx) => {
      obj[header] = row[idx] ?? "";
    });
    return obj;
  });
  return pretty ? JSON.stringify(records, null, 2) : JSON.stringify(records);
}

function escapeMarkdownCell(value) {
  const str = value === null || value === undefined ? "" : String(value);
  return str.replace(/\r?\n/g, " ").replace(/\|/g, "\\|").trim();
}

/**
 * Convert table into GitHub-Flavored Markdown table format.
 */
export function toMarkdown(table) {
  const normalized = normalizeTableData(table);
  if (normalized.headers.length === 0) {
    return "";
  }

  const headerLine = `| ${normalized.headers.map(escapeMarkdownCell).join(" | ")} |`;
  const separatorLine = `| ${normalized.headers.map(() => "---").join(" | ")} |`;
  const rowLines = normalized.rows.map(
    (row) => `| ${row.map(escapeMarkdownCell).join(" | ")} |`
  );

  return [headerLine, separatorLine, ...rowLines].join("\n");
}

/**
 * Extract HTML <table> elements from a DOM Document (usable in browser/test).
 */
export function extractTablesFromDocument(doc) {
  if (!doc || typeof doc.querySelectorAll !== "function") {
    return [];
  }

  const tables = Array.from(doc.querySelectorAll("table"));
  const extracted = [];

  tables.forEach((tableEl, domIndex) => {
    const rowEls = Array.from(tableEl.querySelectorAll("tr")).filter(
      (tr) => tr.closest("table") === tableEl
    );
    if (rowEls.length === 0) return;

    const matrix = [];
    for (const tr of rowEls) {
      const cells = Array.from(tr.children).filter(
        (el) => el.tagName === "TH" || el.tagName === "TD"
      );
      if (cells.length === 0) continue;

      const rowValues = [];
      for (const cell of cells) {
        const text = (cell.innerText ?? cell.textContent ?? "").trim();
        const colspan = Math.max(1, Number.parseInt(cell.getAttribute("colspan") || "1", 10) || 1);
        for (let c = 0; c < colspan; c += 1) {
          rowValues.push(c === 0 ? text : "");
        }
      }
      if (rowValues.length > 0) {
        matrix.push({
          isHeaderRow:
            tr.parentElement?.tagName === "THEAD" ||
            cells.every((cell) => cell.tagName === "TH"),
          values: rowValues,
        });
      }
    }

    if (matrix.length === 0) return;

    let headers;
    let bodyRows;
    if (matrix[0].isHeaderRow || matrix.length > 1) {
      headers = matrix[0].values;
      bodyRows = matrix.slice(1).map((r) => r.values);
    } else {
      headers = matrix[0].values.map((_, idx) => `Column ${idx + 1}`);
      bodyRows = [matrix[0].values];
    }

    const captionEl = tableEl.querySelector("caption");
    const caption =
      (captionEl?.textContent || "").trim() ||
      tableEl.getAttribute("aria-label") ||
      `Table ${extracted.length + 1}`;

    const normalized = normalizeTableData({
      caption,
      headers,
      rows: bodyRows,
    });

    extracted.push({
      index: extracted.length,
      domIndex,
      caption: normalized.caption,
      headers: normalized.headers,
      rows: normalized.rows,
      rowCount: normalized.rows.length,
      colCount: normalized.headers.length,
    });
  });

  return extracted;
}
