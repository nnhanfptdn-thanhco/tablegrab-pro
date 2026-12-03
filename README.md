# TableGrab Pro

**Live Demo:** **[nnhanfptdn-thanhco.github.io/tablegrab-pro](https://nnhanfptdn-thanhco.github.io/tablegrab-pro/)** ([Sample Tables Page](https://nnhanfptdn-thanhco.github.io/tablegrab-pro/demo.html))

Chrome Manifest V3 extension and standalone browser web tool for extracting HTML `<table>` elements into clean, Excel-ready **UTF-8 CSV**, **duplicate-header-safe JSON**, and **GitHub-Flavored Markdown**.

## Features

- **Dual Runtime:** Works both as a lightweight Chrome Manifest V3 popup extension (`activeTab` + `scripting`, zero background trackers) and as a standalone client-side web tool (`web-tool/`).
- **Excel-Ready CSV (`toCSV`):** Prepends a UTF-8 BOM by default so Vietnamese diacritics open cleanly in Microsoft Excel, while following RFC-4180 quoting rules.
- **Safe Normalization & JSON (`normalizeTableData`, `toJSON`):** Automatically fills blank headers, deduplicates repeated column names instead of silently overwriting keys, and pads/trims ragged rows.
- **GFM Markdown (`toMarkdown`):** Escapes pipe characters (`|`) and flattens multi-line cells into clean Markdown tables.
- **Interactive Filtering (`filterTable`):** Select specific columns and search across visible columns before exporting.

## Project Structure

- `extension/`: Chrome Manifest V3 extension (`manifest.json`, `popup.html`, `popup.js`, `exporter.js`, icons).
- `web-tool/`: Standalone browser converter (`index.html`, `app.js`, `styles.css`).
- `tests/test_exporter.js`: Automated unit test suite using Node.js native test runner.
- `demo.html`: Sample HTML page with complex tables for local testing.
- `pack_extension.py`: Build script to package the Chrome extension zip cleanly.

## Local Testing & Usage

Run the automated test suite (Node.js 18+):

```bash
npm test
```

To test the Chrome extension locally:
1. Open `chrome://extensions` and enable **Developer mode**.
2. Click **Load unpacked** and select the `extension/` folder.
3. Open `demo.html` (or any page with HTML tables) and click the **TableGrab Pro** toolbar icon.
