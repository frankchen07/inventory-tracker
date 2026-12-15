import { test } from "node:test";
import assert from "node:assert/strict";
import { safeNextPath } from "@/lib/safe-next";

test("safeNextPath keeps same-site paths and sends anything that leaves the site home", () => {
  assert.equal(safeNextPath("/production"), "/production");
  assert.equal(safeNextPath("/production?week=2"), "/production?week=2");
  for (const bad of ["//evil.com", "/\\evil.com", "/\t/evil.com", "https://evil.com", "evil", "", null]) {
    assert.equal(safeNextPath(bad), "/", String(bad));
  }
});
