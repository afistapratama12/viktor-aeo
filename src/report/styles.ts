/**
 * Inline stylesheet for the report. No external fonts or images.
 * Colour pairs are chosen for WCAG AA text contrast (≥ 4.5:1). Owner: Frontend engineer.
 */
export const CSS = `
:root {
  color-scheme: light;
  --ink: #1a1f26;
  --muted: #4b5563;
  --line: #d7dce3;
  --paper: #f5f7fa;
  --card: #ffffff;
  --accent: #1d4ed8;
  --track: #e3e7ec;
}
* { box-sizing: border-box; }
html { -webkit-text-size-adjust: 100%; text-size-adjust: 100%; }
body {
  margin: 0;
  font: 16px/1.5 system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
  color: var(--ink);
  background: var(--paper);
  overflow-wrap: anywhere;
}
.wrap { max-width: 960px; margin: 0 auto; padding: 16px; }
header, main, footer, section, nav { min-width: 0; }
h1 { font-size: 1.6rem; line-height: 1.2; margin: 0 0 12px; }
h2 { font-size: 1.25rem; margin: 0 0 12px; }
h3 { font-size: 1.1rem; margin: 20px 0 8px; }
h4 { font-size: 1rem; margin: 0 0 6px; }
p { margin: 0 0 8px; }
a { color: var(--accent); }
a:focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }
.muted { color: var(--muted); }
.card {
  background: var(--card);
  border: 1px solid var(--line);
  border-radius: 10px;
  padding: 16px;
  margin: 0 0 16px;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.04);
}
.meta {
  display: grid;
  grid-template-columns: max-content minmax(0, 1fr);
  gap: 4px 12px;
  margin: 0 0 12px;
  font-size: 0.93rem;
}
.meta dt { color: var(--muted); }
.meta dd { margin: 0; }
.notice {
  background: #eef4ff;
  border: 1px solid #b7c9f0;
  border-radius: 8px;
  padding: 8px 12px;
  margin: 0 0 12px;
}
.toc { list-style: none; padding: 0; margin: 12px 0 0; display: flex; flex-wrap: wrap; gap: 6px 14px; font-size: 0.92rem; }
.score-row { display: flex; flex-wrap: wrap; align-items: baseline; gap: 8px 24px; }
.score { margin: 0; }
.score-value { font-size: 3.5rem; font-weight: 700; line-height: 1; font-variant-numeric: tabular-nums; }
.score-max { font-size: 1.25rem; color: var(--muted); margin-left: 4px; }
.grade { margin: 0; font-size: 1.2rem; }
.grade-letter { font-weight: 700; }
.bar { height: 10px; background: var(--track); border-radius: 999px; overflow: hidden; margin-top: 6px; }
.bar > span { display: block; height: 100%; background: var(--accent); border-radius: 999px; }
.bar-lg { height: 14px; margin-top: 12px; }
.cat-list { list-style: none; padding: 0; margin: 0; display: grid; gap: 14px; }
.cat-head { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 2px 12px; }
.cat-name { font-weight: 600; }
.cat-score { font-variant-numeric: tabular-nums; }
.badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 1px 8px;
  border-radius: 999px;
  border: 1px solid transparent;
  font-size: 0.85rem;
  font-weight: 600;
  line-height: 1.5;
  white-space: nowrap;
  -webkit-print-color-adjust: exact;
  print-color-adjust: exact;
}
.st-pass { color: #05512a; background: #d4f0dc; border-color: #7bc296; }
.st-partial { color: #6b3f00; background: #fde9b5; border-color: #d9a441; }
.st-fail { color: #8a1111; background: #fbd9d9; border-color: #d98383; }
.st-na { color: #3d4550; background: #e6e9ee; border-color: #aab3bf; }
.sev { color: #1f2937; background: #ffffff; border-color: #9aa5b4; font-weight: 500; }
.group { margin-top: 8px; }
.findings, .fixes { list-style: none; padding: 0; margin: 0; display: grid; gap: 12px; }
.finding { border: 1px solid var(--line); border-radius: 8px; padding: 12px; break-inside: avoid; }
.finding-meta { display: flex; flex-wrap: wrap; gap: 6px 8px; align-items: center; margin: 0 0 8px; }
.pts { color: var(--muted); font-size: 0.9rem; font-variant-numeric: tabular-nums; }
.label { margin: 8px 0 2px; font-weight: 600; font-size: 0.9rem; color: var(--muted); }
.evidence { margin: 0; padding-left: 1.25em; }
.evidence li { margin: 2px 0; }
.fix { margin: 0; }
.fix-title { margin: 0 0 4px; font-weight: 600; }
.fixes li { break-inside: avoid; }
table { width: 100%; border-collapse: collapse; font-size: 0.92rem; }
th, td { text-align: left; vertical-align: top; padding: 8px; border-bottom: 1px solid var(--line); }
th { color: var(--muted); font-weight: 600; }
footer.site-footer { color: var(--muted); font-size: 0.9rem; padding: 0 0 24px; }

@media (max-width: 600px) {
  .wrap { padding: 12px; }
  .card { padding: 12px; }
  .score-value { font-size: 3rem; }
  .meta { grid-template-columns: minmax(0, 1fr); gap: 0; }
  .meta dt { margin-top: 6px; }
  table thead { display: none; }
  table, tbody, tr, td { display: block; width: 100%; }
  tr { border-bottom: 1px solid var(--line); padding: 6px 0; }
  td { border: 0; padding: 2px 0; }
  td::before { content: attr(data-label) ": "; color: var(--muted); font-weight: 600; }
}

@media print {
  @page { margin: 14mm; }
  body { background: #ffffff; color: #000000; font-size: 11pt; }
  .card { box-shadow: none; border-color: #999999; break-inside: auto; }
  .finding, .fixes li, tr { break-inside: avoid; }
  h2, h3, h4 { break-after: avoid; }
  .toc { display: none; }
  .notice { background: #ffffff; border-color: #666666; }
  a { color: #000000; text-decoration: underline; }
  .bar { border: 1px solid #666666; background: #ffffff; }
  .bar > span { background: #000000; }
}
`;
