/*
 * xlsx.js — builds a multi-sheet spreadsheet with NO dependencies.
 * =============================================================
 * Uses the SpreadsheetML 2003 format: a single XML file that Excel, Google
 * Sheets and LibreOffice all open with real tabs (worksheets). This avoids
 * any ZIP / library so it works fully offline in the browser.
 *
 *   EvalueXLSX.build([{ name: "Jun 26 Log", rows: [[...],[...]] }, ...])  -> XML string
 */
(function (root) {
  "use strict";

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" }[c]));
  }
  function safeName(n) { return String(n).replace(/[\\\/\?\*\[\]:]/g, "-").slice(0, 31); }

  function cell(v) {
    if (v === "" || v == null) return "<Cell/>";
    const isNum = (typeof v === "number") ||
      (typeof v === "string" && v.trim() !== "" && /^-?\d*\.?\d+$/.test(v.trim()));
    if (isNum) return `<Cell><Data ss:Type="Number">${esc(Number(v))}</Data></Cell>`;
    return `<Cell><Data ss:Type="String">${esc(v)}</Data></Cell>`;
  }

  function worksheet(name, rows) {
    const body = rows.map((r) => "<Row>" + r.map(cell).join("") + "</Row>").join("");
    return `<Worksheet ss:Name="${esc(safeName(name))}"><Table>${body}</Table></Worksheet>`;
  }

  function build(sheets) {
    return '<?xml version="1.0"?>\n<?mso-application progid="Excel.Sheet"?>\n' +
      '<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" ' +
      'xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">' +
      sheets.map((s) => worksheet(s.name, s.rows)).join("") +
      "</Workbook>";
  }

  const api = { build };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.EvalueXLSX = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
