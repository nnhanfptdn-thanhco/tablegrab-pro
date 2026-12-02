import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizeTableData,
  filterTable,
  toCSV,
  toJSON,
  toMarkdown,
} from "../extension/exporter.js";

test("normalizeTableData fills blank headers, deduplicates repeats, and pads/trims rows", () => {
  const result = normalizeTableData({
    caption: "  Sample Report  ",
    headers: ["Name", "", "Price", "Price", "Price"],
    rows: [
      ["  Item A ", "  OK", "100"],
      ["Item B", "Note", "200", "210", "220", "EXTRA_CELL"],
    ],
  });

  assert.equal(result.caption, "Sample Report");
  assert.deepEqual(result.headers, [
    "Name",
    "Column 2",
    "Price",
    "Price (2)",
    "Price (3)",
  ]);
  assert.deepEqual(result.rows, [
    ["Item A", "OK", "100", "", ""],
    ["Item B", "Note", "200", "210", "220"],
  ]);
});

test("filterTable projects selected columns and filters rows across visible columns only", () => {
  const raw = {
    caption: "Inventory",
    headers: ["SKU", "Name", "SecretNote"],
    rows: [
      ["A1", "Keyboard", "hidden-keyword"],
      ["A2", "Mouse", "regular"],
      ["A3", "USB Hub", "other"],
    ],
  };

  // Search for 'hidden-keyword' while excluding column 2 ('SecretNote')
  const hiddenSearch = filterTable(raw, {
    selectedColumnIndices: [0, 1],
    searchQuery: "hidden-keyword",
  });
  assert.deepEqual(hiddenSearch.headers, ["SKU", "Name"]);
  assert.deepEqual(hiddenSearch.rows, []);

  // Case-insensitive match on visible column
  const match = filterTable(raw, {
    selectedColumnIndices: [0, 1],
    searchQuery: "MOUSE",
  });
  assert.deepEqual(match.headers, ["SKU", "Name"]);
  assert.deepEqual(match.rows, [["A2", "Mouse"]]);

  // Empty selection produces empty columns
  const emptyCols = filterTable(raw, { selectedColumnIndices: [], searchQuery: "" });
  assert.deepEqual(emptyCols.headers, []);
});

test("toCSV outputs UTF-8 BOM by default, preserves Vietnamese text, and escapes RFC-4180 chars", () => {
  const table = {
    headers: ["Sản phẩm", "Ghi chú"],
    rows: [
      ['Bàn phím "Pro", bản mới', "Dòng 1\nDòng 2"],
      ["Chuột thường", "Không dấu phẩy"],
    ],
  };

  const csvWithBom = toCSV(table);
  assert.ok(csvWithBom.startsWith("\uFEFF"), "Expected UTF-8 BOM prefix");
  assert.equal(
    csvWithBom,
    '\uFEFFSản phẩm,Ghi chú\r\n"Bàn phím ""Pro"", bản mới","Dòng 1\nDòng 2"\r\nChuột thường,Không dấu phẩy'
  );

  const csvNoBom = toCSV(table, { delimiter: ";", includeBom: false });
  assert.ok(!csvNoBom.startsWith("\uFEFF"));
  assert.ok(csvNoBom.includes('Sản phẩm;Ghi chú\r\n"Bàn phím ""Pro"", bản mới"'));
});

test("toJSON handles duplicate headers cleanly without silent overwrite", () => {
  const table = {
    headers: ["Price", "Price"],
    rows: [["100k", "$4"]],
  };

  const parsed = JSON.parse(toJSON(table));
  assert.deepEqual(parsed, [{ Price: "100k", "Price (2)": "$4" }]);
});

test("toMarkdown formats GFM table, escapes pipes, and flattens newlines", () => {
  const table = {
    headers: ["Col | A", "Col B"],
    rows: [["Val | 1", "Line 1\nLine 2"]],
  };

  const md = toMarkdown(table);
  assert.equal(
    md,
    "| Col \\| A | Col B |\n| --- | --- |\n| Val \\| 1 | Line 1 Line 2 |"
  );

  assert.equal(toMarkdown({ headers: [], rows: [] }), "");
});
