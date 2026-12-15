import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BuyListBody } from "@/app/buy-list-body";
import { Nav } from "@/app/nav";
import { buildBuyListView } from "@/lib/buy-list-view";
import type { BuyList } from "@/lib/types";

const SHEET = "https://docs.google.com/spreadsheets/d/abc/edit";
const list: BuyList = {
  low: [{ item: "8 oz paper cup", supplier: "costco", countText: "7 sleeves", countDate: "2026-11-10" }],
  handAdded: [],
  needsReview: [{ item: "oat milk", problem: `can't read the count "lots"` }],
};
const buyListHtml = (l: BuyList) =>
  renderToStaticMarkup(createElement(BuyListBody, { view: buildBuyListView(l, "2026-11-10", "2026-11-12"), sheetUrl: SHEET }));

test("AC-12: the needs-review section lists each problem after all store groups", () => {
  const html = buyListHtml(list);
  const review = html.indexOf("Needs review (1)");
  assert.ok(review > html.lastIndexOf("8 oz paper cup"), "needs review comes after the store groups");
  assert.ok(html.includes("Fix these in the sheet."));
  assert.ok(html.indexOf("Oat milk") > review);
  assert.ok(html.includes("can&#x27;t read the count &quot;lots&quot;"));
  assert.ok(!buyListHtml({ ...list, needsReview: [] }).includes("Needs review"));
});

test("AC-13: the last content element is the Open Google Sheet link, opening in a new tab", () => {
  for (const l of [list, { low: [], handAdded: [], needsReview: [] }]) {
    const html = buyListHtml(l);
    const link = html.match(/<a [^>]*>Open Google Sheet.*?<\/a>/);
    assert.ok(link, "sheet link present");
    assert.ok(link[0].includes(`href="${SHEET}"`));
    assert.ok(link[0].includes('target="_blank"'));
    assert.ok(link[0].includes('rel="noopener noreferrer"'));
    assert.ok(html.endsWith(`${link[0]}</main>`), "nothing follows the sheet link");
  }
});

test("AC-2: an empty buy list says nothing to buy, with no store groups", () => {
  const html = buyListHtml({ low: [], handAdded: [], needsReview: [] });
  assert.ok(html.includes(">0 items to buy<"));
  assert.ok(html.includes("Nothing to buy right now."));
  assert.ok(!html.includes("<section"), "no store groups");
});

test("AC-9: a low row shows its count as remaining, with no icon", () => {
  const row = buyListHtml(list).match(/<li[^>]*>.*?<\/li>/)![0];
  assert.ok(row.includes("8 oz paper cup"));
  assert.ok(row.includes("7 sleeves remaining"));
  assert.ok(!row.includes("<svg"));
});

test("AC-6: a store group's count of items to buy is bold, with a plural for more than one", () => {
  const two: BuyList = { ...list, low: [...list.low, { ...list.low[0], item: "12 oz hot lid" }] };
  assert.match(buyListHtml(list), /<span class="[^"]*font-bold[^"]*">1 item to buy<\/span>/);
  assert.match(buyListHtml(two), /<span class="[^"]*font-bold[^"]*">2 items to buy<\/span>/);
});

test("AC-28: the tab bar marks Production as the current page on /production", () => {
  const html = renderToStaticMarkup(createElement(Nav, { current: "production" }));
  const link = html.match(/<a [^>]*href="\/production"[^>]*>/);
  assert.ok(link?.[0].includes('aria-current="page"'));
  assert.equal(html.match(/aria-current/g)?.length, 1);
});

test("the tab bar links only to the buy list and production", () => {
  const html = renderToStaticMarkup(createElement(Nav, { current: "buy" }));
  assert.deepEqual([...html.matchAll(/<a [^>]*href="([^"]*)"/g)].map((m) => m[1]), ["/", "/production"]);
});
