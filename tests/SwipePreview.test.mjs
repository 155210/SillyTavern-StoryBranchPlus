import test from "node:test";
import assert from "node:assert/strict";
import { deleteSwipes, editSwipe, moveSwipe, readMark, writeMark, swipeText } from "../modules/SwipePreview.js";

const make = () => ({
  mes: "B", swipe_id: 1, swipes: ["A", "B", "C", "D"],
  swipe_info: ["a", "b", "c", "d"].map(v => ({ extra: { story_branch_plus_variant_id: v } })), extra: {},
});
const select = (message, index) => { message.swipe_id = index; message.mes = message.swipes[index]; return true; };

test("move keeps the selected reply selected", () => {
  const m = make();
  assert.equal(moveSwipe(m, 1, 1), 2);
  assert.deepEqual(m.swipes, ["A", "C", "B", "D"]);
  assert.equal(m.swipe_id, 2);
  assert.equal(m.swipe_info[2].extra.story_branch_plus_variant_id, "b");
  assert.equal(moveSwipe(m, 0, -1), 0);
});

test("delete other replies keeps current text", () => {
  const m = make();
  deleteSwipes(m, [0, 3], select);
  assert.deepEqual(m.swipes, ["B", "C"]);
  assert.equal(m.swipe_id, 0);
  assert.equal(m.mes, "B");
});

test("delete current selects nearest and keeps one", () => {
  const m = make();
  const result = deleteSwipes(m, [1], select);
  assert.equal(result.currentChanged, true);
  assert.equal(m.mes, "A");
  assert.deepEqual(m.swipes, ["A", "C", "D"]);
  assert.throws(() => deleteSwipes(m, [0, 1, 2], select), /至少/);
});

test("edit and marks follow the selected reply", () => {
  const m = make();
  editSwipe(m, 1, "B2");
  assert.equal(m.mes, "B2");
  assert.equal(swipeText(m, 1), "B2");
  writeMark(m, 1, { name: " 好结局 ", favorite: true, note: "备注" });
  assert.deepEqual(readMark(m, 1), { name: "好结局", favorite: true, note: "备注" });
  assert.equal(m.extra.story_branch_plus_mark.name, "好结局");
  writeMark(m, 2, { name: "", favorite: false, note: "" });
  assert.equal(m.swipe_info[2].extra.story_branch_plus_mark, undefined);
});
