// Shifts in-story dates when floors are copied onto another timeline.
// Structured places are changed: 『date-weekday-…』 headers, <tableEdit> commands
// and <Plotline> summaries. Dates in ordinary prose are only reported.

const WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"];
const CN_DATE = /(\d{4})年(\d{1,2})月(\d{1,2})日/gu;
const ISO_DATE = /(?<!\d)(\d{4})([-/])(\d{1,2})\2(\d{1,2})(?!\d)/gu;
const WEEKDAY = /(星期|周)([一二三四五六日天])/u;
const HEADER = /『[^『』\n]{0,200}』/gu;
const BLOCKS = /<(tableEdit|Plotline)\b[^>]*>[\s\S]*?(?:<\/\1>|$)/giu;

function valid(y, m, d) {
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d ? date : null;
}

const DAY = 86400000;
export function dayNumber(date) { return Math.round(date.getTime() / DAY); }

function shifted(y, m, d, days) {
  const date = valid(Number(y), Number(m), Number(d));
  return date ? new Date(date.getTime() + days * DAY) : null;
}

function shiftDates(text, days) {
  return text
    .replace(CN_DATE, (all, y, m, d) => {
      const date = shifted(y, m, d, days);
      return date ? `${date.getUTCFullYear()}年${date.getUTCMonth() + 1}月${date.getUTCDate()}日` : all;
    })
    .replace(ISO_DATE, (all, y, separator, m, d) => {
      const date = shifted(y, m, d, days);
      if (!date) return all;
      // Keep the writer's own zero padding: 2025-06-14 stays padded, 2025/6/14 stays bare.
      const pad = (value, like) => String(value).padStart(Math.min(2, like.length), "0");
      return `${date.getUTCFullYear()}${separator}${pad(date.getUTCMonth() + 1, m)}${separator}${pad(date.getUTCDate(), d)}`;
    });
}

/** First date inside a 『…』 header, as a UTC Date, or null. */
export function headerDate(text) {
  for (const [header] of String(text ?? "").matchAll(HEADER)) {
    const match = header.match(/(\d{4})年(\d{1,2})月(\d{1,2})日/u) ?? header.match(/(\d{4})[-/](\d{1,2})[-/](\d{1,2})/u);
    const date = match && valid(Number(match[1]), Number(match[2]), Number(match[3]));
    if (date) return date;
  }
  return null;
}

/** Latest header date in messages[0..before), searching backwards. */
export function lastHeaderDate(messages, before = messages.length) {
  for (let i = Math.min(before, messages.length) - 1; i >= 0; i--) {
    const date = headerDate(messages[i]?.mes);
    if (date) return { date, index: i };
  }
  return null;
}

export function shiftText(text, days) {
  const source = String(text ?? "");
  if (!days) return source;
  return source
    .replace(HEADER, header => {
      const next = shiftDates(header, days);
      const date = headerDate(next);
      return date ? next.replace(WEEKDAY, (_, prefix) => `${prefix}${WEEKDAYS[date.getUTCDay()]}`) : next;
    })
    .replace(BLOCKS, block => shiftDates(block, days));
}

/**
 * For short standalone values such as table cells: every date in the text moves,
 * and a weekday written next to a single date follows it.
 */
export function shiftPlainText(text, days) {
  const source = String(text ?? "");
  if (!days) return source;
  const next = shiftDates(source, days);
  if (next === source) return source;
  const dates = [...next.matchAll(/(\d{4})年(\d{1,2})月(\d{1,2})日|(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?!\d)/gu)];
  if (dates.length !== 1) return next;
  const [, y1, m1, d1, y2, m2, d2] = dates[0];
  const date = valid(Number(y1 ?? y2), Number(m1 ?? m2), Number(d1 ?? d2));
  return date ? next.replace(WEEKDAY, (_, prefix) => `${prefix}${WEEKDAYS[date.getUTCDay()]}`) : next;
}

/** Dates left in prose (outside headers, tables and Plotline) that may need a manual look. */
export function proseDates(text) {
  const rest = String(text ?? "").replace(/<!--[\s\S]*?-->/gu, "").replace(HEADER, "").replace(BLOCKS, "");
  return [...rest.matchAll(/(?:\d{4}年)?\d{1,2}月\d{1,2}[日号]/gu)].map(match => match[0]);
}

export function shiftMessage(message, days) {
  if (!days) return message;
  if (typeof message.mes === "string") message.mes = shiftText(message.mes, days);
  if (Array.isArray(message.swipes)) message.swipes = message.swipes.map(text => typeof text === "string" ? shiftText(text, days) : text);
  return message;
}
