// Plain-text helpers for card previews. Pure functions: no DOM, no ST globals,
// so NativeStory (which also runs under node tests) can use them.

const HIDDEN_BLOCKS = ["thinking", "think", "tablethink", "tableedit", "status_bottom", "script", "style", "plotline"];

function decodeEntities(text) {
  return text.replace(/&(nbsp|lt|gt|amp|quot|#39|#x27);/giu, (_, name) => ({
    nbsp: " ", lt: "<", gt: ">", amp: "&", quot: '"', "#39": "'", "#x27": "'",
  })[name.toLowerCase()]);
}

function stripMarkup(text) {
  return decodeEntities(String(text ?? "")
    .replace(/<!--[\s\S]*?(?:-->|$)/gu, "")
    .replace(/<summary\b[^>]*>[\s\S]*?<\/summary>/giu, "")
    .replace(/<br\s*\/?>/giu, "\n")
    .replace(/<\/?[A-Za-z][^<>]*>/gu, ""))
    .replace(/^\s*#{1,6}\s+/gmu, "")
    .replace(/^\s*-{3,}\s*$/gmu, "")
    .replace(/\r\n?/gu, "\n")
    .replace(/[\t ]+\n/gu, "\n")
    .replace(/\n{3,}/gu, "\n\n")
    .trim();
}

/** Returns the text of the last <Plotline> summary in a floor, or "" when absent. */
export function plotlineSummary(text) {
  const source = String(text ?? "");
  const blocks = [...source.matchAll(/<plotline\b[^>]*>([\s\S]*?)(?:<\/plotline>|$)/giu)];
  for (const [, body] of blocks.reverse()) {
    const labelled = body.match(/<summary\b[^>]*>\s*摘要\s*<\/summary>([\s\S]*?)(?:<\/details>|$)/iu);
    const value = stripMarkup(labelled ? labelled[1] : body);
    if (value) return value;
  }
  return "";
}

/** Readable body text: drops comments, thinking, table commands and tags. */
export function readableText(text) {
  let source = String(text ?? "").replace(/<!--[\s\S]*?(?:-->|$)/gu, "");
  for (const tag of HIDDEN_BLOCKS) {
    source = source.replace(new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?(?:<\\/${tag}>|$)`, "giu"), "");
  }
  return stripMarkup(source);
}

export function truncateText(text, limit) {
  const characters = Array.from(String(text ?? ""));
  return characters.length > limit ? `${characters.slice(0, limit - 1).join("")}…` : characters.join("");
}

/** Card preview: Plotline summary first, readable body second. */
export function storySummary(text, limit = 600) {
  const summary = plotlineSummary(text) || readableText(text);
  return truncateText(summary.replace(/\s+/gu, " ").trim(), limit);
}
