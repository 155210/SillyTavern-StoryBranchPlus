import test from "node:test";
import assert from "node:assert/strict";
import { plotlineSummary, readableText, storySummary } from "../modules/StoryText.js";

const floor = `<bt>\n# 第1章：城南\n</bt>\n\n『2025年6月14日-星期六-14:30-城南商业街-晴』\n\n<!-- consider: 错误示范：不要显示 -->\n六月的太阳晒得柏油路面发软。\n<thinking>内部思考</thinking>\n<tableThink>\n<!-- 表格思考 -->\n</tableThink>\n<tableEdit>\n<!--\ninsertRow(0, {0: "2025年6月14日"})\n-->\n</tableEdit>\n<Plotline>\n<details><summary>摘要</summary>\n2025年6月14日，黄与妻子沈语棠前往城南商业街逛街。\n</details>\n</Plotline>`;

test("prefers the Plotline summary", () => {
  assert.equal(plotlineSummary(floor), "2025年6月14日，黄与妻子沈语棠前往城南商业街逛街。");
  assert.equal(storySummary(floor), "2025年6月14日，黄与妻子沈语棠前往城南商业街逛街。");
});

test("fallback drops comments, thinking and table commands", () => {
  const text = readableText(floor.replace(/<Plotline>[\s\S]*<\/Plotline>/u, ""));
  assert.ok(text.includes("六月的太阳"));
  assert.ok(text.includes("第1章：城南"));
  for (const hidden of ["错误示范", "内部思考", "insertRow", "表格思考", "<"]) assert.ok(!text.includes(hidden), hidden);
});

test("truncates long previews and tolerates unclosed blocks", () => {
  assert.equal(Array.from(storySummary("字".repeat(800), 100)).length, 100);
  assert.equal(storySummary("正文<!-- 没有闭合的注释"), "正文");
  assert.equal(storySummary("正文<thinking>没写完"), "正文");
});
