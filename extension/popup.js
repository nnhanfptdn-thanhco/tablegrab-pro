import {
  normalizeTableData,
  filterTable,
  toCSV,
  toJSON,
  toMarkdown,
} from "./exporter.js";

let detectedTables = [];
let selectedColumnIndices = new Set();
let toastTimer = null;

function showStatus(message) {
  const banner = document.getElementById("status-banner");
  const controls = document.getElementById("controls");
  if (banner) {
    banner.textContent = message;
    banner.classList.remove("hidden");
  }
  controls?.classList.add("hidden");
}

function showControls() {
  document.getElementById("status-banner")?.classList.add("hidden");
  document.getElementById("controls")?.classList.remove("hidden");
}

function showToast(message) {
  const toast = document.getElementById("toast");
  if (!toast) return;
  toast.textContent = message;
  toast.classList.remove("hidden");
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.classList.add("hidden");
  }, 2400);
}

/**
 * Self-contained DOM scanner injected into the active tab via chrome.scripting.
 */
function pageTableExtractor() {
  const tables = Array.from(document.querySelectorAll("table"));
  const results = [];

  tables.forEach((tableEl) => {
    const trs = Array.from(tableEl.querySelectorAll("tr")).filter(
      (tr) => tr.closest("table") === tableEl
    );
    if (trs.length === 0) return;

    const matrix = [];
    for (const tr of trs) {
      const cells = Array.from(tr.children).filter(
        (el) => el.tagName === "TH" || el.tagName === "TD"
      );
      if (cells.length === 0) continue;

      const values = [];
      for (const cell of cells) {
        const text = (cell.innerText || cell.textContent || "").trim();
        const span = Math.max(1, Number.parseInt(cell.getAttribute("colspan") || "1", 10) || 1);
        for (let i = 0; i < span; i += 1) {
          values.push(i === 0 ? text : "");
        }
      }

      if (values.length > 0) {
        const isHeaderRow =
          (tr.parentElement && tr.parentElement.tagName === "THEAD") ||
          cells.every((cell) => cell.tagName === "TH");
        matrix.push({ isHeaderRow, values });
      }
    }

    if (matrix.length === 0) return;

    let headers;
    let rows;
    if (matrix[0].isHeaderRow || matrix.length > 1) {
      headers = matrix[0].values;
      rows = matrix.slice(1).map((r) => r.values);
    } else {
      headers = matrix[0].values.map((_, idx) => `Column ${idx + 1}`);
      rows = [matrix[0].values];
    }

    const captionEl = tableEl.querySelector("caption");
    const caption =
      (captionEl ? captionEl.textContent.trim() : "") ||
      tableEl.getAttribute("aria-label") ||
      `Table ${results.length + 1}`;

    results.push({ caption, headers, rows });
  });

  return results;
}

function getCurrentRawTable() {
  const select = document.getElementById("table-select");
  const idx = Number.parseInt(select?.value || "0", 10) || 0;
  return detectedTables[idx] || null;
}

function getFilteredOutput() {
  const table = getCurrentRawTable();
  if (!table) return { caption: "", headers: [], rows: [] };
  const query = document.getElementById("search-input")?.value || "";
  return filterTable(table, {
    selectedColumnIndices: Array.from(selectedColumnIndices).sort((a, b) => a - b),
    searchQuery: query,
  });
}

function renderColumnCheckboxes(table) {
  const container = document.getElementById("columns-list");
  if (!container) return;
  container.innerHTML = "";

  selectedColumnIndices = new Set(table.headers.map((_, idx) => idx));

  table.headers.forEach((header, idx) => {
    const label = document.createElement("label");
    label.className = "col-chip";

    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = true;
    checkbox.dataset.colIndex = String(idx);
    checkbox.addEventListener("change", () => {
      if (checkbox.checked) {
        selectedColumnIndices.add(idx);
      } else {
        selectedColumnIndices.delete(idx);
      }
      renderPreview();
    });

    const span = document.createElement("span");
    span.textContent = header;

    label.append(checkbox, span);
    container.appendChild(label);
  });
}

function renderPreview() {
  const filtered = getFilteredOutput();
  const tableEl = document.getElementById("preview-table");
  const counterEl = document.getElementById("row-counter");
  if (!tableEl || !counterEl) return;

  const thead = tableEl.querySelector("thead");
  const tbody = tableEl.querySelector("tbody");
  if (!thead || !tbody) return;

  thead.innerHTML = "";
  tbody.innerHTML = "";

  counterEl.textContent = `${filtered.rows.length} rows × ${filtered.headers.length} cols`;

  const hasData = filtered.headers.length > 0;
  ["download-csv-btn", "download-json-btn", "copy-md-btn", "copy-csv-btn"].forEach((id) => {
    const btn = document.getElementById(id);
    if (btn) btn.disabled = !hasData;
  });

  if (!hasData) return;

  const headTr = document.createElement("tr");
  filtered.headers.forEach((h) => {
    const th = document.createElement("th");
    th.textContent = h;
    th.title = h;
    headTr.appendChild(th);
  });
  thead.appendChild(headTr);

  filtered.rows.slice(0, 15).forEach((row) => {
    const tr = document.createElement("tr");
    row.forEach((cell) => {
      const td = document.createElement("td");
      td.textContent = cell;
      td.title = cell;
      tr.appendChild(td);
    });
    tbody.appendChild(tr);
  });
}

function populateTableSelector() {
  const select = document.getElementById("table-select");
  if (!select) return;
  select.innerHTML = "";

  detectedTables.forEach((tbl, idx) => {
    const opt = document.createElement("option");
    opt.value = String(idx);
    opt.textContent = `${tbl.caption} (${tbl.rows.length} rows × ${tbl.headers.length} cols)`;
    select.appendChild(opt);
  });

  if (detectedTables.length > 0) {
    renderColumnCheckboxes(detectedTables[0]);
    renderPreview();
  }
}

function makeSafeFilename(base, ext) {
  const slug = (base || "tablegrab-export")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "tablegrab-export";
  return `${slug}.${ext}`;
}

function triggerDownload(content, filename, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function scanActiveTab() {
  showStatus("Scanning active webpage for HTML tables...");

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !tab.id) {
      showStatus("No active tab found.");
      return;
    }

    if (
      tab.url &&
      (tab.url.startsWith("chrome://") ||
        tab.url.startsWith("edge://") ||
        tab.url.startsWith("about:") ||
        tab.url.startsWith("https://chromewebstore.google.com"))
    ) {
      showStatus(
        "Browser system pages (chrome://, Web Store) cannot be scanned for security reasons. Open a regular webpage or demo.html to test."
      );
      return;
    }

    const injectionResults = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: pageTableExtractor,
    });

    const rawTables = injectionResults?.[0]?.result || [];
    detectedTables = rawTables
      .map((raw, idx) =>
        normalizeTableData({
          caption: raw.caption || `Table ${idx + 1}`,
          headers: raw.headers,
          rows: raw.rows,
        })
      )
      .filter((t) => t.headers.length > 0);

    if (detectedTables.length === 0) {
      showStatus(
        "No HTML <table> elements found on this page. Try opening a page with data tables (e.g. demo.html or Wikipedia)."
      );
      return;
    }

    showControls();
    populateTableSelector();
  } catch (err) {
    showStatus(
      `Unable to scan this page (${err?.message || "restricted page"}). Open a regular webpage or demo.html and click Refresh.`
    );
  }
}

function init() {
  document.getElementById("rescan-btn")?.addEventListener("click", scanActiveTab);

  document.getElementById("table-select")?.addEventListener("change", () => {
    const table = getCurrentRawTable();
    if (table) {
      renderColumnCheckboxes(table);
      renderPreview();
    }
  });

  document.getElementById("search-input")?.addEventListener("input", renderPreview);

  document.getElementById("cols-all-btn")?.addEventListener("click", () => {
    const checkboxes = document.querySelectorAll("#columns-list input[type='checkbox']");
    checkboxes.forEach((cb) => {
      cb.checked = true;
      selectedColumnIndices.add(Number.parseInt(cb.dataset.colIndex || "0", 10));
    });
    renderPreview();
  });

  document.getElementById("cols-none-btn")?.addEventListener("click", () => {
    const checkboxes = document.querySelectorAll("#columns-list input[type='checkbox']");
    checkboxes.forEach((cb) => {
      cb.checked = false;
    });
    selectedColumnIndices.clear();
    renderPreview();
  });

  document.getElementById("download-csv-btn")?.addEventListener("click", () => {
    const filtered = getFilteredOutput();
    const csv = toCSV(filtered, { delimiter: ",", includeBom: true });
    triggerDownload(csv, makeSafeFilename(filtered.caption, "csv"), "text/csv;charset=utf-8");
    showToast("Downloaded Excel-ready UTF-8 CSV!");
  });

  document.getElementById("download-json-btn")?.addEventListener("click", () => {
    const filtered = getFilteredOutput();
    const json = toJSON(filtered, { pretty: true });
    triggerDownload(json, makeSafeFilename(filtered.caption, "json"), "application/json;charset=utf-8");
    showToast("Downloaded JSON file!");
  });

  document.getElementById("copy-md-btn")?.addEventListener("click", async () => {
    const filtered = getFilteredOutput();
    try {
      await navigator.clipboard.writeText(toMarkdown(filtered));
      showToast("Copied Markdown table to clipboard!");
    } catch (_) {
      showToast("Clipboard permission denied.");
    }
  });

  document.getElementById("copy-csv-btn")?.addEventListener("click", async () => {
    const filtered = getFilteredOutput();
    try {
      await navigator.clipboard.writeText(toCSV(filtered, { includeBom: false }));
      showToast("Copied CSV to clipboard!");
    } catch (_) {
      showToast("Clipboard permission denied.");
    }
  });

  scanActiveTab();
}

document.addEventListener("DOMContentLoaded", init);
