import test from "node:test";
import assert from "node:assert/strict";
import { connectTableV2, TABLE_V2_ADAPTER_ID } from "../modules/TableV2Adapter.js";

test("registers 表格2 fields only when it is installed and enabled", () => {
  const seen = [];
  const api = { registerRouteAdapter: adapter => { seen.push(adapter); return () => seen.pop(); } };
  assert.equal(connectTableV2(api, { host: {} }), null);
  const host = { stMemoryEnhancementV2: {}, SillyTavern: { getContext: () => ({ extensionSettings: { disabledExtensions: [] } }) } };
  const off = connectTableV2(api, { host });
  assert.equal(seen[0].id, TABLE_V2_ADAPTER_ID);
  assert.ok(seen[0].messageFields.includes("hash_sheets_v2"));
  assert.ok(seen[0].metadataFields.includes("sheets_v2"));
  off();
  host.SillyTavern.getContext = () => ({ extensionSettings: { disabledExtensions: ["third-party/st-memory-enhancement-v2"] } });
  assert.equal(connectTableV2(api, { host }), null);
});
