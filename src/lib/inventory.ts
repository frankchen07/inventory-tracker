import {
  CATALOG_SHEET,
  BUY_LIST_SHEET,
  BUY_LIST_HEADERS,
  appendRows,
  readRows,
  getOrCreateDateColumn,
  mergeDateColumns,
  readGrid,
  readHeaderRow,
  writeCells,
  writeRow,
} from "@/lib/sheets";
import type { LatestValues } from "@/lib/sheets";
import { parseConversion, parseReportedQuantity, parseThresholdQuantity } from "@/lib/unit-conversion";
import type {
  BuyList,
  BuyListRow,
  CatalogItem,
} from "@/lib/types";

const CATALOG_FIELDS = ["item", "location", "category", "supplier", "unitConversion", "threshold"] as const;
type CatalogField = (typeof CATALOG_FIELDS)[number];
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

// Header text to column index, ignoring case and spaces ("unit conversion"
// is unitConversion). Columns the app doesn't know are left alone.
export function catalogColumns(headerRow: unknown[]): Partial<Record<CatalogField, number>> {
  const cols: Partial<Record<CatalogField, number>> = {};
  headerRow.forEach((header, i) => {
    const key = String(header ?? "").replace(/\s+/g, "").toLowerCase();
    const field = CATALOG_FIELDS.find((f) => f.toLowerCase() === key);
    if (field && cols[field] === undefined) cols[field] = i;
  });
  return cols;
}

// Reads "inventory" by header name: catalog fields wherever they sit, and
// every YYYY-MM-DD header as a count column. rowIndex is the real sheet row,
// which is what lines an item up with its counts.
export function parseInventoryGrid(grid: unknown[][]): { catalog: CatalogItem[]; latest: LatestValues } {
  const [headerRow = [], ...rows] = grid;
  const cols = catalogColumns(headerRow);
  if (cols.item === undefined) throw new Error(`The inventory tab has no "item" header.`);
  const cell = (row: unknown[] | undefined, field: CatalogField) => {
    const i = cols[field];
    return i === undefined ? "" : String(row?.[i] ?? "");
  };

  const catalog = rows.flatMap((row, r) =>
    cell(row, "item").trim() === ""
      ? []
      : [
          {
            item: cell(row, "item"),
            location: cell(row, "location"),
            category: cell(row, "category"),
            supplier: cell(row, "supplier"),
            unitConversion: cell(row, "unitConversion"),
            threshold: cell(row, "threshold"),
            rowIndex: r + 2,
          },
        ],
  );
  const dateCols = headerRow.flatMap((h, i) => (ISO_DATE.test(String(h ?? "").trim()) ? [i] : []));
  const latest = mergeDateColumns([dateCols.map((i) => headerRow[i]), ...rows.map((row) => dateCols.map((i) => row?.[i] ?? ""))]);
  return { catalog, latest };
}

export async function getCatalog(): Promise<CatalogItem[]> {
  return parseInventoryGrid(await readGrid(CATALOG_SHEET)).catalog;
}

export function findCatalogItem(catalog: CatalogItem[], name: string): CatalogItem | undefined {
  const wanted = name.trim().toLowerCase();
  return catalog.find((c) => c.item.toLowerCase() === wanted);
}

export async function writeThreshold(item: CatalogItem, threshold: string): Promise<void> {
  const col = catalogColumns(await readHeaderRow(CATALOG_SHEET)).threshold;
  if (col === undefined) throw new Error(`The inventory tab has no "threshold" header.`);
  await writeCells(col, [{ rowIndex: item.rowIndex, value: threshold }]);
}

// New items go one row past the current last item; date-column cells for
// that row start blank, i.e. "never counted".
export async function addCatalogItem(
  catalog: CatalogItem[],
  record: Omit<CatalogItem, "rowIndex">,
): Promise<number> {
  const rowIndex = Math.max(1, ...catalog.map((c) => c.rowIndex)) + 1;
  // Lay the record out under each field's header; other columns stay blank.
  const cols = catalogColumns(await readHeaderRow(CATALOG_SHEET));
  const last = Math.max(...Object.values(cols));
  const headers = Array.from({ length: last + 1 }, (_, i) => CATALOG_FIELDS.find((f) => cols[f] === i) ?? "");
  await writeRow(CATALOG_SHEET, headers, rowIndex, record as Record<string, string>);
  return rowIndex;
}

export interface InventorySnapshot {
  catalog: CatalogItem[];
  // Latest raw display text per item (e.g. "1.75 boxes"), "" if never counted.
  counts: Map<string, string>;
  // Date of the column each item's count came from, null if never counted.
  countDates: Map<string, string | null>;
  // Every recorded count per item, oldest first.
  history: Map<string, { date: string; value: string }[]>;
  latestDate: string | null;
}

export async function getInventorySnapshot(): Promise<InventorySnapshot> {
  const { catalog, latest } = parseInventoryGrid(await readGrid(CATALOG_SHEET));
  const counts = new Map(catalog.map((c) => [c.item, latest.valueAtRow(c.rowIndex)]));
  const countDates = new Map(catalog.map((c) => [c.item, latest.dateAtRow(c.rowIndex)]));
  const history = new Map(catalog.map((c) => [c.item, latest.historyAtRow(c.rowIndex)]));
  return { catalog, counts, countDates, history, latestDate: latest.latestDate };
}

export async function getBuyListRows(): Promise<BuyListRow[]> {
  const rows = await readRows(BUY_LIST_SHEET, BUY_LIST_HEADERS);
  return rows.map((r) => ({ item: r.item, store: r.store, added: r.added, done: r.done.trim().toUpperCase() === "TRUE", rowIndex: r._rowIndex }));
}

export async function addToBuyList(items: string[], date: string, store: string): Promise<void> {
  await appendRows(BUY_LIST_SHEET, BUY_LIST_HEADERS, items.map((item) => ({ item, added: date, done: "", store })));
}

export const STALE_AFTER_DAYS = 7;

// Writes a new (or updates an existing) date column. `valuesByItem` should
// only contain items actually recounted this time — every other cell is left
// as-is, so readLatestValues() carries the prior value forward at read time
// and a second entry on the same day doesn't wipe the first.
export async function writeCountColumn(
  date: string,
  valuesByItem: Map<string, string>,
  catalog: CatalogItem[],
): Promise<void> {
  const colIndex = await getOrCreateDateColumn(date);
  const cells = catalog.flatMap((c) => {
    const value = valuesByItem.get(c.item);
    return value === undefined ? [] : [{ rowIndex: c.rowIndex, value }];
  });
  await writeCells(colIndex, cells);
}

// threshold is the running-low line: an item shows when its last count is
// under it, until the next count. Items with no count or no threshold just
// don't show, since not everything gets counted.
export function computeBuyList(
  catalog: CatalogItem[],
  counts: Map<string, string>,
  countDates: Map<string, string | null>,
  buyListRows: BuyListRow[],
): BuyList {
  const list: BuyList = { low: [], handAdded: [], needsReview: [] };

  for (const c of catalog) {
    const countText = counts.get(c.item) ?? "";
    const countDate = countDates.get(c.item);
    if (countText === "" || !countDate || c.threshold.trim() === "") continue;
    const levels = parseConversion(c.unitConversion);
    const counted = parseReportedQuantity(countText, levels);
    if (counted === null) {
      list.needsReview.push({ item: c.item, problem: `can't read the count "${countText}"` });
      continue;
    }
    const threshold = parseThresholdQuantity(c.threshold, levels);
    if (threshold === null) {
      list.needsReview.push({ item: c.item, problem: `can't read the threshold "${c.threshold}"` });
      continue;
    }
    if (counted < threshold) list.low.push({ item: c.item, supplier: c.supplier, countText, countDate });
  }

  // Items already showing as low aren't repeated; repeats of a name show once.
  const listed = new Set(list.low.map((l) => l.item.toLowerCase()));
  for (const row of buyListRows) {
    if (row.done) continue;
    const match = findCatalogItem(catalog, row.item);
    const name = match?.item ?? row.item.trim();
    if (listed.has(name.toLowerCase())) continue;
    listed.add(name.toLowerCase());
    list.handAdded.push({ item: name, supplier: row.store.trim() || (match?.supplier ?? ""), added: row.added, inCatalog: match !== undefined });
  }
  return list;
}

export async function loadBuyList() {
  const [snapshot, buyListRows] = await Promise.all([getInventorySnapshot(), getBuyListRows()]);
  const list = computeBuyList(snapshot.catalog, snapshot.counts, snapshot.countDates, buyListRows);
  return { ...snapshot, list };
}
