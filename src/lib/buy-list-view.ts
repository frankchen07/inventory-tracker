import { daysBetween, shortDate } from "@/lib/dates";
import { displayName } from "@/lib/format";
import { STALE_AFTER_DAYS } from "@/lib/inventory";
import type { BuyList } from "@/lib/types";

export interface BuyRow {
  item: string;
  right: string;
  note: string | null;
  kind: "low" | "hand";
}

export interface BuyGroup {
  title: string;
  status: string;
  rows: BuyRow[];
}

export interface BuyListView {
  headline: string;
  banner: { title: string; detail: string | null } | null;
  lastCount: string | null;
  groups: BuyGroup[];
  needsReview: { item: string; problem: string }[];
}

const NO_SUPPLIER = "No supplier yet";

const items = (n: number) => `${n} ${n === 1 ? "item" : "items"}`;

function ago(days: number): string {
  if (days < 0) return "dated in the future";
  if (days === 0) return "today";
  return days === 1 ? "1 day ago" : `${days} days ago`;
}

// What / shows: everything under its threshold at its last count, plus
// hand-added items, grouped by supplier. Counts are the only truth: an item
// stays on the list until the next count says otherwise.
export function buildBuyListView(list: BuyList, latestDate: string | null, today: string): BuyListView {
  const groups = new Map<string, { title: string; rows: BuyRow[] }>();
  const add = (supplier: string, row: BuyRow) => {
    const key = supplier.trim().toLowerCase();
    const group = groups.get(key) ?? { title: key === "" ? NO_SUPPLIER : displayName(supplier), rows: [] };
    groups.set(key, group);
    group.rows.push(row);
  };

  // Low items go in before hand-added ones, so each group lists them first.
  for (const l of list.low) {
    const note = l.countDate === latestDate ? null : `Counted ${shortDate(l.countDate)}`;
    add(l.supplier, { item: displayName(l.item), right: `${l.countText} remaining`, note, kind: "low" });
  }
  for (const h of list.handAdded) {
    const notes = [h.added.trim() && `Added ${shortDate(h.added)}`, !h.inCatalog && "not in inventory"].filter(Boolean);
    const note = notes.length > 0 ? displayName(notes.join(" · ")) : null;
    add(h.supplier, { item: displayName(h.item), right: "a la carte", note, kind: "hand" });
  }

  // Named suppliers A-Z, then no supplier.
  const ordered = [...groups.entries()]
    .sort(([ka], [kb]) => Number(ka === "") - Number(kb === "") || ka.localeCompare(kb))
    .map(([, g]) => ({ title: g.title, status: `${items(g.rows.length)} to buy`, rows: g.rows }));

  let banner: BuyListView["banner"] = null;
  let lastCount: string | null = null;
  if (latestDate === null) {
    banner = { title: "No counts recorded yet.", detail: null };
  } else {
    const days = daysBetween(latestDate, today);
    if (days >= STALE_AFTER_DAYS) {
      banner = { title: `Last count ${shortDate(latestDate)}, ${days} days ago`, detail: "Time to count." };
    } else {
      lastCount = `Last count ${shortDate(latestDate)} (${ago(days)})`;
    }
  }

  return {
    headline: `${items(list.low.length + list.handAdded.length)} to buy`,
    banner,
    lastCount,
    groups: ordered,
    needsReview: list.needsReview.map((r) => ({ item: displayName(r.item), problem: r.problem })),
  };
}
