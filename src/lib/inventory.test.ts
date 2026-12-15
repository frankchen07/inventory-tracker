import { test } from "node:test";
import assert from "node:assert/strict";
import { catalogColumns, computeBuyList, findCatalogItem, parseInventoryGrid } from "@/lib/inventory";
import type { CatalogItem } from "@/lib/types";

const item = (name: string, rowIndex: number): CatalogItem => ({
  item: name,
  location: "",
  category: "",
  supplier: "",
  unitConversion: "",
  threshold: "",
  rowIndex,
});

const CUPS = "1 box has 12 sleeves with 50 cups per sleeve";
const MILK = "1 box has 3 cartons";

test("findCatalogItem matches case- and whitespace-insensitively", () => {
  const catalog = [item("oat milk", 32), item("12 oz paper cup", 2)];
  assert.equal(findCatalogItem(catalog, "  Oat Milk ")?.rowIndex, 32);
  assert.equal(findCatalogItem(catalog, "oatmilk"), undefined);
});

test("computeBuyList flags items under threshold by count alone", () => {
  const catalog = [
    { ...item("12 oz paper cup", 2), supplier: "costco", unitConversion: CUPS, threshold: "12 sleeves" },
    { ...item("organic milk", 3), supplier: "costco", unitConversion: MILK, threshold: "8 boxes" },
    { ...item("oat milk", 4), supplier: "costco", unitConversion: MILK, threshold: "4 boxes" },
    { ...item("12 oz pet cup", 5), supplier: "costco", unitConversion: CUPS, threshold: "1 box" },
    { ...item("ice", 6), supplier: "costco", unitConversion: "1 bag", threshold: "" },
    { ...item("matcha", 7), supplier: "costco", unitConversion: "1 bag", threshold: "1 bag" },
    { ...item("12 oz pet lid", 8), supplier: "costco", unitConversion: CUPS, threshold: "1 box" },
    { ...item("napkins", 9), supplier: "costco", unitConversion: "1 pack", threshold: "1 pack" },
    { ...item("dish soap", 10), supplier: "whole foods" },
  ];
  const counts = new Map([
    ["12 oz paper cup", "10 sleeves"],
    ["organic milk", "5 boxes and 1 carton"],
    ["oat milk", "12 boxes"],
    ["12 oz pet cup", "6 sleeves"],
    ["ice", "3 bags"],
    ["matcha", ""],
    ["12 oz pet lid", "3 sleeves of cups"],
    ["napkins", "0 packs"],
  ]);
  const countDates = new Map<string, string | null>([
    ["12 oz paper cup", "2026-11-10"],
    ["organic milk", "2026-11-10"],
    ["oat milk", "2026-11-10"],
    ["12 oz pet cup", "2026-11-10"],
    ["ice", "2026-11-10"],
    ["matcha", null],
    ["12 oz pet lid", "2026-11-10"],
    ["napkins", "2026-10-15"],
  ]);
  const buyRows = [
    { item: "napkins", store: "", added: "2026-11-14", done: false, rowIndex: 2 },
    { item: "blender pitcher", store: "", added: "2026-11-15", done: false, rowIndex: 3 },
    { item: "Blender Pitcher", store: "", added: "2026-11-16", done: false, rowIndex: 4 },
    { item: "Dish Soap", store: "", added: "2026-11-16", done: false, rowIndex: 5 },
    { item: "z-folds", store: "", added: "2026-11-10", done: true, rowIndex: 6 },
  ];

  const list = computeBuyList(catalog, counts, countDates, buyRows);
  assert.deepEqual(list.low, [
    { item: "12 oz paper cup", supplier: "costco", countText: "10 sleeves", countDate: "2026-11-10" },
    { item: "organic milk", supplier: "costco", countText: "5 boxes and 1 carton", countDate: "2026-11-10" },
    { item: "12 oz pet cup", supplier: "costco", countText: "6 sleeves", countDate: "2026-11-10" },
    { item: "napkins", supplier: "costco", countText: "0 packs", countDate: "2026-10-15" },
  ]);
  assert.deepEqual(list.handAdded, [
    { item: "blender pitcher", supplier: "", added: "2026-11-15", inCatalog: false },
    { item: "dish soap", supplier: "whole foods", added: "2026-11-16", inCatalog: true },
  ]);
  assert.deepEqual(list.needsReview, [{ item: "12 oz pet lid", problem: `can't read the count "3 sleeves of cups"` }]);
});

test("computeBuyList uses the store typed on the buy list, falling back to the inventory supplier", () => {
  const catalog = [{ ...item("q-tip pads", 2), supplier: "target" }, { ...item("napkins", 3), supplier: "costco" }];
  const buyRows = [
    { item: "trash bags", store: " Costco ", added: "2026-11-18", done: false, rowIndex: 2 },
    { item: "paper towels", store: "", added: "2026-11-18", done: false, rowIndex: 3 },
    { item: "Q-Tip Pads", store: "cvs", added: "2026-11-18", done: false, rowIndex: 4 },
    { item: "napkins", store: "", added: "2026-11-18", done: false, rowIndex: 5 },
  ];
  const list = computeBuyList(catalog, new Map(), new Map(), buyRows);
  assert.deepEqual(list.handAdded, [
    { item: "trash bags", supplier: "Costco", added: "2026-11-18", inCatalog: false },
    { item: "paper towels", supplier: "", added: "2026-11-18", inCatalog: false },
    { item: "q-tip pads", supplier: "cvs", added: "2026-11-18", inCatalog: true },
    { item: "napkins", supplier: "costco", added: "2026-11-18", inCatalog: true },
  ]);
});

test("parseInventoryGrid finds columns by header name, so a location column can sit anywhere", () => {
  const today = [
    ["item", "category", "supplier", "unit conversion", "threshold", "2026-10-15", "2026-11-24"],
    ["oat milk", "milk", "costco", "1 box has 6 cartons", "4 boxes", "12 boxes", ""],
    [],
    ["lids", "cups", "costco", "1 box", "1 box", "", "2 boxes"],
  ];
  const withLocation = [
    ["item", "location", "category", "supplier", "unit conversion", "threshold", "notes", "", "2026-10-15", "2026-11-24"],
    ["oat milk", "walk-in", "milk", "costco", "1 box has 6 cartons", "4 boxes", "ask Dana", "", "12 boxes", ""],
    [],
    ["lids", "front shelf", "cups", "costco", "1 box", "1 box", "", "", "", "2 boxes"],
  ];
  const a = parseInventoryGrid(today);
  const b = parseInventoryGrid(withLocation);

  assert.deepEqual(a.catalog[0], {
    item: "oat milk",
    location: "",
    category: "milk",
    supplier: "costco",
    unitConversion: "1 box has 6 cartons",
    threshold: "4 boxes",
    rowIndex: 2,
  });
  assert.deepEqual(b.catalog[0], { ...a.catalog[0], location: "walk-in" });
  assert.deepEqual(b.catalog[1], { ...a.catalog[1], location: "front shelf" });
  for (const { catalog, latest } of [a, b]) {
    assert.deepEqual(catalog.map((c) => [c.item, c.rowIndex]), [["oat milk", 2], ["lids", 4]]);
    assert.equal(latest.valueAtRow(2), "12 boxes");
    assert.equal(latest.dateAtRow(2), "2026-10-15");
    assert.equal(latest.valueAtRow(4), "2 boxes");
    assert.equal(latest.latestDate, "2026-11-24");
  }
});

test("parseInventoryGrid needs an item column", () => {
  assert.throws(() => parseInventoryGrid([["name", "threshold"], ["oat milk", "1 box"]]), /"item" header/);
});

test("catalogColumns maps header names to positions", () => {
  assert.deepEqual(catalogColumns(["item", "location", "category", "supplier", "Unit Conversion", "threshold", "2026-10-15"]), {
    item: 0,
    location: 1,
    category: 2,
    supplier: 3,
    unitConversion: 4,
    threshold: 5,
  });
});
