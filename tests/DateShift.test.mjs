import test from "node:test";
import assert from "node:assert/strict";
import { shiftText, headerDate, lastHeaderDate, dayNumber, proseDates, shiftMessage } from "../modules/DateShift.js";

const floor = `『2025年6月14日-星期六-14:30-城南商业街-晴』\n她说6月14日是纪念日。\n<tableEdit>\n<!--\ninsertRow(0, {0: "2025年6月14日", 1: "14:30"})\ninsertRow(4, {0: "事件", 1: "2025-06-14"})\n-->\n</tableEdit>\n<Plotline>\n<details><summary>摘要</summary>\n2025年6月14日，两人逛街。\n</details>\n</Plotline>`;

test("shifts headers with weekday, tables and Plotline, not prose", () => {
  const out = shiftText(floor, 3);
  assert.ok(out.includes("『2025年6月17日-星期二-14:30-城南商业街-晴』"));
  assert.ok(out.includes('{0: "2025年6月17日", 1: "14:30"}'));
  assert.ok(out.includes('"2025-06-17"'));
  assert.ok(out.includes("2025年6月17日，两人逛街"));
  assert.ok(out.includes("她说6月14日是纪念日"));
  assert.deepEqual(proseDates(out), ["6月14日"]);
});

test("crosses month and year boundaries, negative shifts", () => {
  assert.ok(shiftText("『2025年12月30日-星期二-夜』", 3).includes("2026年1月2日-星期五"));
  assert.ok(shiftText("『2025年3月1日-星期六』", -1).includes("2025年2月28日-星期五"));
  assert.equal(shiftText(floor, 0), floor);
});

test("finds header dates and day differences", () => {
  const messages = [{ mes: "无" }, { mes: "『2025年6月14日-星期六』" }, { mes: "x" }, { mes: "『2025年6月20日-星期五』" }];
  assert.equal(lastHeaderDate(messages).index, 3);
  assert.equal(lastHeaderDate(messages, 3).index, 1);
  assert.equal(dayNumber(lastHeaderDate(messages).date) - dayNumber(headerDate(messages[1].mes)), 6);
});

test("shifts every swipe", () => {
  const message = shiftMessage({ mes: "『2025年6月14日-星期六』", swipes: ["『2025年6月14日-星期六』", "『2025年6月15日-星期日』"] }, 1);
  assert.deepEqual(message.swipes, ["『2025年6月15日-星期日』", "『2025年6月16日-星期一』"]);
});
