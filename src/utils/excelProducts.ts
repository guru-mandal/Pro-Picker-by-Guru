import * as XLSX from 'xlsx';
import type { ProductRecord } from '../types';

export interface ExcelImportResult {
  products: ProductRecord[];
  totalRows: number;
  uniqueCount: number;
  duplicatesMerged: number;
  skippedEmpty: number;
}

function normalizeHeader(header: string): string {
  return header
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, ' ');
}

function formatCellValue(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') {
    // Avoid scientific notation for long EAN numbers (e.g. 8901058851234)
    if (Number.isInteger(value)) {
      return value.toFixed(0);
    }
    return String(value).trim();
  }
  return String(value).trim();
}

const SKU_HEADER_MATCHES = new Set([
  'sku/ean code',
  'sku/ean',
  'sku ean code',
  'sku ean',
  'sku',
  'ean',
  'ean code',
  'sku code',
  'barcode',
  'item code',
  'code',
]);

const DESC_HEADER_MATCHES = new Set([
  'description',
  'name/description',
  'name description',
  'product description',
  'product name',
  'item description',
  'item name',
  'name',
  'title',
]);

/**
 * Parses an Excel (.xlsx, .xls) or CSV (.csv) file into the strict 2-column Product schema:
 *   1. SKU/EAN Code (accepts SKU/EAN Code, SKU/EAN, etc.)
 *   2. Description (accepts Description, NAME/DESCRIPTION, etc.)
 * Trims all cells and deduplicates repeated SKU/EAN Code rows keeping the latest row.
 */
export async function parseProductSpreadsheet(file: File): Promise<ExcelImportResult> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array', raw: false });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    throw new Error('The uploaded file contains no worksheets.');
  }

  const sheet = workbook.Sheets[firstSheetName];
  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    defval: '',
    raw: false,
  });

  if (!rows || rows.length === 0) {
    throw new Error('The uploaded spreadsheet is empty.');
  }

  // Locate header row (check first 5 rows in case of leading blank rows)
  let headerRowIndex = -1;
  let skuColIndex = -1;
  let descColIndex = -1;

  const scanLimit = Math.min(rows.length, 5);
  for (let r = 0; r < scanLimit; r++) {
    const row = rows[r];
    if (!Array.isArray(row)) continue;
    let foundSku = -1;
    let foundDesc = -1;
    for (let c = 0; c < row.length; c++) {
      const norm = normalizeHeader(formatCellValue(row[c]));
      if (foundSku === -1 && SKU_HEADER_MATCHES.has(norm)) {
        foundSku = c;
      } else if (foundDesc === -1 && DESC_HEADER_MATCHES.has(norm)) {
        foundDesc = c;
      }
    }
    if (foundSku !== -1 && foundDesc !== -1) {
      headerRowIndex = r;
      skuColIndex = foundSku;
      descColIndex = foundDesc;
      break;
    }
  }

  // Fallback to 2-column positional mapping (Col 0 = SKU/EAN Code, Col 1 = Description)
  let startDataRow = headerRowIndex + 1;
  if (headerRowIndex === -1) {
    skuColIndex = 0;
    descColIndex = 1;
    // Check if row 0 looks like a generic header
    const firstCol0 = formatCellValue(rows[0]?.[0]).toLowerCase();
    const firstCol1 = formatCellValue(rows[0]?.[1]).toLowerCase();
    if (
      (firstCol0.includes('sku') || firstCol0.includes('ean') || firstCol0.includes('code')) &&
      (firstCol1.includes('desc') || firstCol1.includes('name'))
    ) {
      startDataRow = 1;
    } else {
      startDataRow = 0;
    }
  }

  const uniqueMap = new Map<string, ProductRecord>();
  let totalRows = 0;
  let skippedEmpty = 0;
  let duplicatesMerged = 0;

  for (let r = startDataRow; r < rows.length; r++) {
    const row = rows[r];
    if (!Array.isArray(row)) continue;

    const skuEan = formatCellValue(row[skuColIndex]);
    const description = formatCellValue(row[descColIndex]);

    if (!skuEan && !description) {
      continue;
    }
    if (!skuEan || skuEan === '10000') {
      skippedEmpty++;
      continue;
    }

    totalRows++;
    if (uniqueMap.has(skuEan)) {
      duplicatesMerged++;
    }
    // Keep latest row for duplicate SKU/EAN Code
    uniqueMap.set(skuEan, { skuEan, description });
  }

  const products = Array.from(uniqueMap.values());
  return {
    products,
    totalRows,
    uniqueCount: products.length,
    duplicatesMerged,
    skippedEmpty,
  };
}

export function downloadProductsAsXlsx(products: ProductRecord[], filename = 'pro-picker-products.xlsx'): void {
  const data = products.map((p) => ({
    'SKU/EAN Code': p.skuEan,
    Description: p.description,
  }));
  const ws = XLSX.utils.json_to_sheet(data, { header: ['SKU/EAN Code', 'Description'] });
  ws['!cols'] = [{ wch: 22 }, { wch: 52 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Products');
  XLSX.writeFile(wb, filename);
}

export function downloadProductsAsCsv(products: ProductRecord[], filename = 'pro-picker-products.csv'): void {
  const data = products.map((p) => ({
    'SKU/EAN Code': p.skuEan,
    Description: p.description,
  }));
  const ws = XLSX.utils.json_to_sheet(data, { header: ['SKU/EAN Code', 'Description'] });
  const csv = XLSX.utils.sheet_to_csv(ws);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function downloadSampleTemplate(): void {
  const sample: ProductRecord[] = [
    { skuEan: '8901058851234', description: 'Maggi 2-Minute Masala Noodles 280g Pack' },
    { skuEan: '8901063142107', description: 'Britannia Good Day Cashew Cookies 200g' },
    { skuEan: '8901030865411', description: 'Surf Excel Quick Wash Detergent Powder 1kg' },
    { skuEan: 'SKU-FMCG-1042', description: 'Tata Salt Vacuum Evaporated Iodised 1kg' },
  ];
  downloadProductsAsXlsx(sample, 'pro-picker-sample-template.xlsx');
}
