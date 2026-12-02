/**
 * TableGrab Pro Web Converter — Self-contained browser script.
 * Intentionally avoids ESM imports so it works identically via file:// and static hosting.
 */
(function () {
  "use strict";

  const SAMPLE_VIETNAMESE_HTML = `<table>
  <caption>Báo cáo Doanh số TMĐT Tháng 11/2026</caption>
  <thead>
    <tr>
      <th>Mã đơn</th>
      <th>Sản phẩm</th>
      <th>Phân loại</th>
      <th>Số lượng</th>
      <th>Đơn giá (VNĐ)</th>
      <th>Trạng thái</th>
      <th>Ghi chú</th>
    </tr>
  </thead>
  <tbody>
    <tr><td>DH-261101</td><td>Tai nghe Bluetooth Pro</td><td>Phụ kiện</td><td>2</td><td>450,000</td><td>Đã giao</td><td>Khách quen, giao giờ hành chính</td></tr>
    <tr><td>DH-261102</td><td>Bàn phím cơ "Silent Red"</td><td>Thiết bị VP</td><td>1</td><td>1,250,000</td><td>Đang vận chuyển</td><td>Kèm dây bọc dù</td></tr>
    <tr><td>DH-261103</td><td>Chuột công thái học M2</td><td>Thiết bị VP</td><td>3</td><td>390,000</td><td>Đã giao</td><td>Xuất hóa đơn VAT</td></tr>
    <tr><td>DH-261104</td><td>Đèn màn hình chống chói</td><td>Phụ kiện</td><td>1</td><td>520,000</td><td>Chờ xác nhận</td><td>Hà Nội - nội thành</td></tr>
    <tr><td>DH-261105</td><td>Giá đỡ Laptop Nhôm CNC</td><td>Phụ kiện</td><td>4</td><td>280,000</td><td>Đã giao</td><td>Giao nhanh 2h</td></tr>
    <tr><td>DH-261106</td><td>Hub Type-C 7 trong 1</td><td>Kết nối</td><td>2</td><td>610,000</td><td>Hoàn tất</td><td>Đã thanh toán chuyển khoản</td></tr>
  </tbody>
</table>`;

  let parsedTables = [];
  let selectedColumnIndices = new Set();
  let toastTimer = null;

  function cleanCellText(value) {
    if (value === null || value === undefined) return "";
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

  function normalizeTableData(rawTable) {
    const input = rawTable || {};
    const rawHeaders = Array.isArray(input.headers) ? input.headers : [];
    const rawRows = Array.isArray(input.rows) ? input.rows : [];
    const maxRowLength = rawRows.reduce(
      (max, row) => (Array.isArray(row) ? Math.max(max, row.length) : max),
      0
    );
    const columnCount = rawHeaders.length > 0 ? rawHeaders.length : maxRowLength;
    if (columnCount === 0) {
      return { caption: cleanCellText(input.caption), headers: [], rows: [] };
    }
    const headers = makeUniqueHeaders(rawHeaders, columnCount);
    const rows = rawRows
      .filter((r) => Array.isArray(r))
      .map((row) => {
        const out = [];
        for (let i = 0; i < columnCount; i += 1) {
          out.push(i < row.length ? cleanCellText(row[i]) : "");
        }
        return out;
      });
    return { caption: cleanCellText(input.caption), headers, rows };
  }

  function filterTable(table, { selectedIndices, searchQuery }) {
    const normalized = normalizeTableData(table);
    const activeIndices = Array.isArray(selectedIndices)
      ? selectedIndices.filter((i) => i >= 0 && i < normalized.headers.length)
      : normalized.headers.map((_, i) => i);

    const headers = activeIndices.map((i) => normalized.headers[i]);
    const query = (searchQuery || "").trim().toLowerCase();
    const projectedRows = normalized.rows.map((row) => activeIndices.map((i) => row[i] ?? ""));
    const rows = query
      ? projectedRows.filter((row) => row.some((c) => c.toLowerCase().includes(query)))
      : projectedRows;

    return { caption: normalized.caption, headers, rows };
  }

  function escapeCsvCell(value, delimiter) {
    const str = value === null || value === undefined ? "" : String(value);
    if (
      str.includes(delimiter) ||
      str.includes('"') ||
      str.includes("\n") ||
      str.includes("\r")
    ) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  }

  function toCSV(table, { delimiter = ",", includeBom = true } = {}) {
    const normalized = normalizeTableData(table);
    if (normalized.headers.length === 0) return includeBom ? "\uFEFF" : "";
    const lines = [
      normalized.headers.map((h) => escapeCsvCell(h, delimiter)).join(delimiter),
      ...normalized.rows.map((r) => r.map((c) => escapeCsvCell(c, delimiter)).join(delimiter)),
    ];
    const body = lines.join("\r\n");
    return includeBom ? `\uFEFF${body}` : body;
  }

  function toJSON(table) {
    const normalized = normalizeTableData(table);
    const records = normalized.rows.map((row) => {
      const obj = {};
      normalized.headers.forEach((h, idx) => {
        obj[h] = row[idx] ?? "";
      });
      return obj;
    });
    return JSON.stringify(records, null, 2);
  }

  function toMarkdown(table) {
    const normalized = normalizeTableData(table);
    if (normalized.headers.length === 0) return "";
    const esc = (v) => String(v ?? "").replace(/\r?\n/g, " ").replace(/\|/g, "\\|").trim();
    const head = `| ${normalized.headers.map(esc).join(" | ")} |`;
    const sep = `| ${normalized.headers.map(() => "---").join(" | ")} |`;
    const rows = normalized.rows.map((r) => `| ${r.map(esc).join(" | ")} |`);
    return [head, sep, ...rows].join("\n");
  }

  function parseDelimitedText(text, delimiter) {
    const rows = [];
    let currentRow = [];
    let field = "";
    let inQuotes = false;
    const cleanText = text.replace(/^\uFEFF/, "");

    for (let i = 0; i < cleanText.length; i += 1) {
      const ch = cleanText[i];
      const next = cleanText[i + 1];

      if (inQuotes) {
        if (ch === '"' && next === '"') {
          field += '"';
          i += 1;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          field += ch;
        }
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === delimiter) {
        currentRow.push(field);
        field = "";
      } else if (ch === "\r" && next === "\n") {
        currentRow.push(field);
        rows.push(currentRow);
        currentRow = [];
        field = "";
        i += 1;
      } else if (ch === "\n" || ch === "\r") {
        currentRow.push(field);
        rows.push(currentRow);
        currentRow = [];
        field = "";
      } else {
        field += ch;
      }
    }

    if (field.length > 0 || currentRow.length > 0) {
      currentRow.push(field);
      rows.push(currentRow);
    }

    const nonEmpty = rows.filter((r) => r.some((cell) => cell.trim() !== ""));
    if (nonEmpty.length === 0) return [];
    const headers = nonEmpty[0];
    const body = nonEmpty.slice(1);
    return [normalizeTableData({ caption: "Pasted Table", headers, rows: body })];
  }

  function parseHtmlTables(htmlText) {
    const doc = new DOMParser().parseFromString(htmlText, "text/html");
    const tables = Array.from(doc.querySelectorAll("table"));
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
          const text = (cell.textContent || "").trim();
          const span = Math.max(1, Number.parseInt(cell.getAttribute("colspan") || "1", 10) || 1);
          for (let c = 0; c < span; c += 1) {
            values.push(c === 0 ? text : "");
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
        `HTML Table ${results.length + 1}`;

      results.push(normalizeTableData({ caption, headers, rows }));
    });

    return results;
  }

  function parseJsonTables(jsonText) {
    const parsed = JSON.parse(jsonText);
    if (!Array.isArray(parsed) || parsed.length === 0) {
      throw new Error("JSON phải là một mảng không rỗng (Array of objects hoặc 2D array).");
    }

    if (Array.isArray(parsed[0])) {
      return [
        normalizeTableData({
          caption: "JSON Array Table",
          headers: parsed[0],
          rows: parsed.slice(1),
        }),
      ];
    }

    if (typeof parsed[0] === "object" && parsed[0] !== null) {
      const keySet = new Set();
      parsed.forEach((item) => {
        if (item && typeof item === "object") {
          Object.keys(item).forEach((k) => keySet.add(k));
        }
      });
      const headers = Array.from(keySet);
      const rows = parsed.map((item) =>
        headers.map((k) => {
          const val = item && typeof item === "object" ? item[k] : "";
          return typeof val === "object" && val !== null ? JSON.stringify(val) : String(val ?? "");
        })
      );
      return [normalizeTableData({ caption: "JSON Objects Table", headers, rows })];
    }

    throw new Error("Định dạng mảng JSON chưa được hỗ trợ.");
  }

  function detectFormat(text) {
    const trimmed = text.trim();
    if (!trimmed) return "csv";
    if ((trimmed.startsWith("[") || trimmed.startsWith("{")) && trimmed.endsWith("]")) {
      return "json";
    }
    if (/<table[\s>]/i.test(trimmed) && /<\/table>/i.test(trimmed)) {
      return "html";
    }
    const firstLine = trimmed.split(/\r?\n/, 1)[0] || "";
    if (firstLine.includes("\t")) return "tsv";
    return "csv";
  }

  function parseInput() {
    const raw = document.getElementById("raw-input")?.value || "";
    const statusEl = document.getElementById("parse-status");
    const pickerWrap = document.getElementById("html-table-picker-wrap");
    const picker = document.getElementById("html-table-select");
    const formatSel = document.getElementById("format-select")?.value || "auto";

    if (!raw.trim()) {
      parsedTables = [];
      pickerWrap?.classList.add("hidden");
      if (statusEl) {
        statusEl.className = "parse-status";
        statusEl.textContent = "";
      }
      renderTableSelectorAndPreview();
      return;
    }

    const fmt = formatSel === "auto" ? detectFormat(raw) : formatSel;
    try {
      let tables = [];
      if (fmt === "html") {
        tables = parseHtmlTables(raw);
      } else if (fmt === "json") {
        tables = parseJsonTables(raw);
      } else if (fmt === "tsv") {
        tables = parseDelimitedText(raw, "\t");
      } else {
        const firstLine = raw.trim().split(/\r?\n/, 1)[0] || "";
        const delimiter =
          firstLine.includes(";") && !firstLine.includes(",") ? ";" : ",";
        tables = parseDelimitedText(raw, delimiter);
      }

      parsedTables = tables.filter((t) => t.headers.length > 0);
      if (parsedTables.length === 0) {
        throw new Error("Không tìm thấy bảng hoặc dòng dữ liệu hợp lệ.");
      }

      if (picker && pickerWrap) {
        picker.innerHTML = "";
        parsedTables.forEach((t, idx) => {
          const opt = document.createElement("option");
          opt.value = String(idx);
          opt.textContent = `${t.caption} (${t.rows.length} dòng × ${t.headers.length} cột)`;
          picker.appendChild(opt);
        });
        if (parsedTables.length > 1) {
          pickerWrap.classList.remove("hidden");
        } else {
          pickerWrap.classList.add("hidden");
        }
      }

      if (statusEl) {
        statusEl.className = "parse-status";
        statusEl.textContent = `Đã nhận diện định dạng ${fmt.toUpperCase()} (${parsedTables.length} bảng).`;
      }
    } catch (err) {
      parsedTables = [];
      pickerWrap?.classList.add("hidden");
      if (statusEl) {
        statusEl.className = "parse-status error";
        statusEl.textContent = `Lỗi đọc dữ liệu: ${err.message}`;
      }
    }

    renderTableSelectorAndPreview();
  }

  function getCurrentTable() {
    const picker = document.getElementById("html-table-select");
    const idx = Number.parseInt(picker?.value || "0", 10) || 0;
    return parsedTables[idx] || null;
  }

  function renderColumnToggles(table) {
    const container = document.getElementById("columns-list");
    if (!container) return;
    container.innerHTML = "";

    if (!table) {
      selectedColumnIndices.clear();
      return;
    }

    selectedColumnIndices = new Set(table.headers.map((_, i) => i));
    table.headers.forEach((header, idx) => {
      const label = document.createElement("label");
      label.className = "col-chip";

      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.checked = true;
      cb.dataset.colIndex = String(idx);
      cb.addEventListener("change", () => {
        if (cb.checked) selectedColumnIndices.add(idx);
        else selectedColumnIndices.delete(idx);
        renderPreview();
      });

      const span = document.createElement("span");
      span.textContent = header;

      label.append(cb, span);
      container.appendChild(label);
    });
  }

  function getFilteredTable() {
    const table = getCurrentTable();
    if (!table) return { caption: "", headers: [], rows: [] };
    const query = document.getElementById("search-input")?.value || "";
    return filterTable(table, {
      selectedIndices: Array.from(selectedColumnIndices).sort((a, b) => a - b),
      searchQuery: query,
    });
  }

  function renderPreview() {
    const filtered = getFilteredTable();
    const tableEl = document.getElementById("preview-table");
    const statsEl = document.getElementById("table-stats");
    if (!tableEl || !statsEl) return;

    const thead = tableEl.querySelector("thead");
    const tbody = tableEl.querySelector("tbody");
    if (!thead || !tbody) return;

    thead.innerHTML = "";
    tbody.innerHTML = "";

    const hasCols = filtered.headers.length > 0;
    ["export-csv-btn", "export-json-btn", "copy-md-btn", "copy-csv-btn"].forEach((id) => {
      const btn = document.getElementById(id);
      if (btn) btn.disabled = !hasCols;
    });

    if (!hasCols) {
      statsEl.textContent = "Chưa có dữ liệu hoặc chưa chọn cột nào";
      return;
    }

    statsEl.textContent = `Đang hiển thị ${filtered.rows.length} dòng × ${filtered.headers.length} cột`;

    const headRow = document.createElement("tr");
    filtered.headers.forEach((h) => {
      const th = document.createElement("th");
      th.textContent = h;
      th.title = h;
      headRow.appendChild(th);
    });
    thead.appendChild(headRow);

    filtered.rows.forEach((row) => {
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

  function renderTableSelectorAndPreview() {
    renderColumnToggles(getCurrentTable());
    renderPreview();
  }

  function triggerDownload(content, filename, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function showToast(msg) {
    const toast = document.getElementById("toast");
    if (!toast) return;
    toast.textContent = msg;
    toast.classList.remove("hidden");
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.add("hidden"), 2500);
  }

  function init() {
    const rawInput = document.getElementById("raw-input");
    const formatSel = document.getElementById("format-select");
    const picker = document.getElementById("html-table-select");
    const fileInput = document.getElementById("file-input");

    rawInput?.addEventListener("input", parseInput);
    formatSel?.addEventListener("change", parseInput);
    picker?.addEventListener("change", renderTableSelectorAndPreview);
    document.getElementById("search-input")?.addEventListener("input", renderPreview);

    document.getElementById("load-sample-btn")?.addEventListener("click", () => {
      if (rawInput) rawInput.value = SAMPLE_VIETNAMESE_HTML;
      if (formatSel) formatSel.value = "auto";
      parseInput();
    });

    document.getElementById("clear-btn")?.addEventListener("click", () => {
      if (rawInput) rawInput.value = "";
      parseInput();
    });

    fileInput?.addEventListener("change", async (e) => {
      const file = e.target.files?.[0];
      if (!file || !rawInput) return;
      rawInput.value = await file.text();
      if (formatSel) formatSel.value = "auto";
      parseInput();
      fileInput.value = "";
    });

    document.getElementById("cols-all-btn")?.addEventListener("click", () => {
      document.querySelectorAll("#columns-list input[type='checkbox']").forEach((cb) => {
        cb.checked = true;
        selectedColumnIndices.add(Number.parseInt(cb.dataset.colIndex || "0", 10));
      });
      renderPreview();
    });

    document.getElementById("cols-none-btn")?.addEventListener("click", () => {
      document.querySelectorAll("#columns-list input[type='checkbox']").forEach((cb) => {
        cb.checked = false;
      });
      selectedColumnIndices.clear();
      renderPreview();
    });

    document.getElementById("export-csv-btn")?.addEventListener("click", () => {
      const filtered = getFilteredTable();
      triggerDownload(toCSV(filtered, { includeBom: true }), "tablegrab-export.csv", "text/csv;charset=utf-8");
      showToast("Đã tải file Excel CSV (chuẩn UTF-8 BOM không lỗi dấu tiếng Việt)!");
    });

    document.getElementById("export-json-btn")?.addEventListener("click", () => {
      const filtered = getFilteredTable();
      triggerDownload(toJSON(filtered), "tablegrab-export.json", "application/json;charset=utf-8");
      showToast("Đã tải file JSON!");
    });

    document.getElementById("copy-md-btn")?.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(toMarkdown(getFilteredTable()));
        showToast("Đã copy bảng Markdown vào clipboard!");
      } catch (_) {
        showToast("Trình duyệt chặn clipboard — hãy thử dùng nút tải file.");
      }
    });

    document.getElementById("copy-csv-btn")?.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(toCSV(getFilteredTable(), { includeBom: false }));
        showToast("Đã copy CSV vào clipboard!");
      } catch (_) {
        showToast("Trình duyệt chặn clipboard — hãy thử dùng nút tải file.");
      }
    });
  }

  document.addEventListener("DOMContentLoaded", init);
})();
