export const COLUMNS = ["slug", "title", "category", "keywords", "summary", "transcript", "youtubeUrl", "facebookUrl", "instagramUrl", "duration", "originalDate"];
const cell = (v) => { let s = String(v ?? ""); if (/^[=+\-@]/.test(s)) s = `'${s}`; return `"${s.replace(/"/g, '""')}"`; };
export const toCsv = (rows) => "\ufeff" + [COLUMNS.join(","), ...rows.map((r) => COLUMNS.map((c) => cell(Array.isArray(r[c]) ? r[c].join("、") : r[c])).join(","))].join("\r\n");
export function parseCsv(text) {
  const rows = [[]]; let field = "", quoted = false;
  const s = text.replace(/^\ufeff/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) { if (c !== '"') field += c; else if (s[i + 1] === '"') { field += '"'; i++; } else quoted = false; }
    else if (c === '"') quoted = true;
    else if (c === ",") { rows.at(-1).push(field); field = ""; }
    else if (c === "\n") { rows.at(-1).push(field.replace(/\r$/, "")); field = ""; rows.push([]); }
    else field += c;
  }
  rows.at(-1).push(field.replace(/\r$/, ""));
  const [head, ...body] = rows;
  return body.filter((r) => r.some((x) => x.trim())).map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), r[i] ?? ""])));
}
