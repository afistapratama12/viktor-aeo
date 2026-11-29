/**
 * Inline stylesheet for the report: an "inspection sheet". Warm paper, ink rules, one meaning per colour.
 * System font stacks only (the file must work offline and under CSP default-src 'self'). The web UI adds
 * Barlow Condensed / IBM Plex Mono to the frame; the stacks fall back to similar system faces.
 * Text colours meet WCAG AA (≥ 4.5:1) on their backgrounds. Owner: Frontend engineer.
 */
export const CSS = `
:root {
  color-scheme: light;
  --paper: #f3f0e8;
  --sheet: #fffdf7;
  --ink: #17150f;
  --ink-2: #4f4a40;
  --rule: #d6cfbf;
  --tint: #efeadf;
  --pass: #17643a;   --pass-bg: #e2efe3;
  --partial: #7f4f00; --partial-bg: #f7e8c4;
  --fail: #ad231b;   --fail-bg: #f8dcd8;
  --na: #4f4a40;     --na-bg: #e7e2d6;
  --gA: #17643a; --gB: #46650f; --gC: #e3a21a; --gD: #b4460e; --gF: #ad231b;
  --f-display: "Barlow Condensed", "Bahnschrift SemiCondensed", "Avenir Next Condensed", "Roboto Condensed", "Arial Narrow", sans-serif-condensed, system-ui, sans-serif;
  --f-mono: "IBM Plex Mono", ui-monospace, "SF Mono", "Cascadia Mono", Menlo, Consolas, "Liberation Mono", monospace;
  --f-body: system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
}
* { box-sizing: border-box; }
html { -webkit-text-size-adjust: 100%; text-size-adjust: 100%; }
body { margin: 0; background: var(--paper); color: var(--ink); font: 15px/1.5 var(--f-body); overflow-wrap: anywhere; }
p, ul, ol, dl, dd, h1, h2, h3, figure { margin: 0; }
ul, ol { padding: 0; list-style: none; }
a { color: var(--ink); text-decoration-thickness: 1px; text-underline-offset: 2px; }
a:hover { text-decoration-thickness: 2px; }
:focus-visible { outline: 2px solid var(--ink); outline-offset: 2px; }
.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }

.sheet { max-width: 1040px; margin: 0 auto; background: var(--sheet); border-left: 1px solid var(--rule); border-right: 1px solid var(--rule); }
.sheet > main > section, .masthead, .foot { padding: 20px 32px; border-bottom: 1px solid var(--rule); }
.label, .kicker, .f-label, .meta dt, .kv dt, .cat-name, .stamp-label, .note, .count, .log th, .p-cat, .p-pts, .f-meta, .tally, .ticks {
  font-family: var(--f-mono);
}
.label { font-size: 12px; font-weight: 600; letter-spacing: .08em; text-transform: uppercase; color: var(--ink-2); margin-bottom: 12px; }
.section-title { font: 600 28px/1.1 var(--f-display); letter-spacing: .01em; display: flex; align-items: baseline; gap: 10px; margin-bottom: 4px; }
.sub-title { font: 600 18px/1.2 var(--f-display); letter-spacing: .02em; margin: 20px 0 8px; }
.count { font-size: 14px; font-weight: 600; color: var(--ink-2); }
.note { font-size: 12.5px; color: var(--ink-2); }

/* Masthead */
.masthead { border-top: 6px solid var(--ink); }
.masthead h1 { display: flex; flex-direction: column; gap: 2px; margin-bottom: 14px; }
.kicker { font-size: 12px; font-weight: 600; letter-spacing: .1em; text-transform: uppercase; color: var(--ink-2); }
.target { font: 600 clamp(30px, 5vw, 44px)/1.05 var(--f-display); letter-spacing: .005em; }
.meta { display: grid; grid-template-columns: 1.3fr 1.3fr 1fr .9fr; border-top: 1px solid var(--ink); }
.meta > div { padding: 8px 12px 0 0; min-width: 0; }
.meta > div + div { padding-left: 12px; border-left: 1px solid var(--rule); }
.meta dt { font-size: 11px; letter-spacing: .08em; text-transform: uppercase; color: var(--ink-2); }
.meta dd { font: 13px/1.4 var(--f-mono); }
.notice { margin-top: 14px; font-size: 13px; padding: 8px 12px; background: var(--tint); border-left: 3px solid var(--ink-2); }

/* Score hero */
.hero { padding-top: 20px; }
.readout { display: grid; grid-template-columns: auto auto 1fr; align-items: end; gap: 12px 28px; }
.score { font-family: var(--f-display); font-weight: 600; line-height: .8; display: flex; align-items: baseline; }
.score-value { font-size: clamp(96px, 14vw, 136px); letter-spacing: -.02em; font-variant-numeric: tabular-nums; }
.score-max { font-size: 28px; color: var(--ink-2); margin-left: 6px; }
.stamp { display: grid; place-items: center; width: 104px; height: 104px; border: 3px solid var(--ink); color: #fff; text-align: center;
  -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.stamp-label { font-size: 11px; letter-spacing: .14em; text-transform: uppercase; align-self: end; }
.grade-letter { font: 600 64px/.9 var(--f-display); align-self: start; }
.grade-A { background: var(--gA); } .grade-B { background: var(--gB); } .grade-D { background: var(--gD); } .grade-F { background: var(--gF); }
.grade-C { background: var(--gC); color: var(--ink); } .grade-x { background: var(--na-bg); color: var(--ink); }
.verdict { align-self: center; }
.verdict-line { font: 600 26px/1.1 var(--f-display); margin-bottom: 10px; }
.tally { display: flex; flex-wrap: wrap; gap: 6px 18px; font-size: 13px; }
.tally li { display: inline-flex; align-items: center; gap: 6px; }
.tally b { font-weight: 600; }
.gauge { position: relative; margin: 22px 0 8px; }
.bands { display: flex; height: 22px; border: 1px solid var(--ink); }
.band { display: flex; align-items: center; justify-content: center; font: 600 13px/1 var(--f-display); color: var(--ink-2); border-left: 1px solid var(--ink);
  -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.band:first-child { border-left: 0; }
.band-F { background: #f6e0dc; } .band-D { background: #f6e4d6; } .band-C { background: #f8edcf; } .band-B { background: #e7edd6; } .band-A { background: #dcebdf; }
.band.is-current { color: #fff; }
.band-F.is-current { background: var(--gF); } .band-D.is-current { background: var(--gD); } .band-C.is-current { background: var(--gC); color: var(--ink); }
.band-B.is-current { background: var(--gB); } .band-A.is-current { background: var(--gA); }
.needle { position: absolute; top: -8px; height: 38px; width: 3px; margin-left: -1.5px; background: var(--ink); }
.needle::before { content: ""; position: absolute; top: -2px; left: -5px; border: 6.5px solid transparent; border-top: 8px solid var(--ink); }
.ticks { position: relative; height: 16px; margin-top: 4px; font-size: 11px; color: var(--ink-2); }
.ticks span { position: absolute; transform: translateX(-50%); white-space: nowrap; }
.ticks span:first-child { transform: none; } .ticks span:last-child { transform: translateX(-100%); }
.alert { margin-top: 4px; font-size: 13.5px; padding: 8px 12px; background: var(--partial-bg); border-left: 3px solid var(--partial); }

/* Status marks: shape + glyph + word */
.status { display: inline-flex; align-items: center; gap: 6px; font: 600 12px/1 var(--f-mono); letter-spacing: .04em; text-transform: uppercase; white-space: nowrap; }
.glyph { display: inline-grid; place-items: center; width: 18px; height: 18px; font: 700 11px/1 var(--f-body); flex: none;
  -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.st-pass { color: var(--pass); } .st-pass .glyph, .glyph.st-pass { border: 1.5px solid var(--pass); border-radius: 50%; color: var(--pass); }
.st-partial { color: var(--partial); } .st-partial .glyph, .glyph.st-partial { border: 1.5px solid var(--partial); border-radius: 50%; color: var(--partial); background: var(--partial-bg); }
.st-fail { color: var(--fail); } .st-fail .glyph, .glyph.st-fail { background: var(--fail); color: #fff; border: 1.5px solid var(--fail); }
.st-na { color: var(--na); } .st-na .glyph, .glyph.st-na { border: 1.5px dashed var(--na); color: var(--na); }

/* Scorecard */
.cats { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); border: 1px solid var(--ink); }
.cat { padding: 12px 14px 14px; min-width: 0; }
.cat + .cat { border-left: 1px solid var(--rule); }
.cat-name { font-size: 11.5px; font-weight: 600; letter-spacing: .08em; text-transform: uppercase; }
.cat-pct { font-family: var(--f-display); font-weight: 600; line-height: 1; margin: 6px 0 2px; }
.cat-pct .num { font-size: 44px; font-variant-numeric: tabular-nums; }
.cat-pct .unit { font-size: 22px; color: var(--ink-2); margin-left: 2px; }
.cat-pts { font: 12.5px/1.35 var(--f-mono); color: var(--ink-2); min-height: 17px; }
.meter { height: 8px; background: var(--tint); margin: 10px 0; border: 1px solid var(--rule); }
.meter .fill { display: block; height: 100%; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.fill.band-A { background: var(--gA); } .fill.band-B { background: var(--gB); } .fill.band-C { background: var(--gC); }
.fill.band-D { background: var(--gD); } .fill.band-F { background: var(--gF); }
.meter-na { background: repeating-linear-gradient(135deg, var(--tint) 0 4px, var(--rule) 4px 6px); }
.strip { display: flex; gap: 4px; }
.scorecard .note { margin-top: 10px; }

/* Problems */
.problems { background: var(--sheet); }
.problems > .note { margin-bottom: 14px; }
.findings { display: grid; gap: 0; border-top: 1px solid var(--ink); }
.finding { display: grid; grid-template-columns: 44px minmax(0, 1fr); gap: 0 12px; padding: 16px 0 18px; border-bottom: 1px solid var(--rule); break-inside: avoid; }
.f-no { font: 600 26px/1 var(--f-display); color: var(--ink-2); padding-top: 2px; border-top: 4px solid var(--ink); padding-top: 8px; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.is-fail .f-no { border-top-color: var(--fail); color: var(--fail); }
.is-partial .f-no { border-top-color: var(--partial); color: var(--partial); }
.f-head { display: flex; justify-content: space-between; align-items: baseline; gap: 4px 16px; flex-wrap: wrap; }
.f-title { font: 600 22px/1.15 var(--f-display); letter-spacing: .01em; }
.f-loss { font: 600 15px/1 var(--f-mono); white-space: nowrap; }
.is-fail .f-loss { color: var(--fail); } .is-partial .f-loss { color: var(--partial); }
.f-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 14px; margin: 8px 0 4px; font-size: 12px; color: var(--ink-2); }
.f-label { font-size: 11px; font-weight: 600; letter-spacing: .1em; text-transform: uppercase; color: var(--ink-2); margin: 12px 0 4px; }
.evidence { font: 12.5px/1.55 var(--f-mono); background: var(--tint); border-left: 3px solid var(--ink); padding: 8px 12px; }
.evidence li { padding-left: 1.4em; text-indent: -1.4em; }
.evidence li::before { content: "› "; color: var(--ink-2); }
.evidence-empty { color: var(--ink-2); }
.fix { max-width: 72ch; }
.f-body { display: grid; grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr); gap: 0 24px; }
.f-body > .f-col:only-child { grid-column: 1 / -1; }
.all-clear { display: flex; gap: 8px; align-items: center; font-weight: 600; }

/* Passing (collapsed) */
.passing > .note { margin-bottom: 10px; }
.passlist { border-top: 1px solid var(--ink); }
.passlist li { border-bottom: 1px solid var(--rule); break-inside: avoid; }
.passlist summary { display: grid; gap: 4px 16px; align-items: center; padding: 9px 4px 9px 0; cursor: pointer; list-style: none; }
.passlist summary::-webkit-details-marker { display: none; }
.passlist summary::after { content: "+"; font: 600 16px/1 var(--f-mono); color: var(--ink-2); width: 14px; text-align: center; }
.passlist details[open] summary::after { content: "−"; }
.passlist summary { grid-template-columns: 96px minmax(0, 1fr) auto auto 14px; }
.passlist summary:hover .p-title { text-decoration: underline; text-underline-offset: 2px; }
.p-title { font-weight: 600; }
.p-cat, .p-pts { font-size: 12px; color: var(--ink-2); white-space: nowrap; }
.passlist .evidence { margin: 0 0 12px 112px; }

/* Crawl log */
.log { width: 100%; border-collapse: collapse; font: 12.5px/1.45 var(--f-mono); border-top: 1px solid var(--ink); }
.log th, .log td { text-align: left; vertical-align: top; padding: 7px 12px 7px 0; border-bottom: 1px solid var(--rule); }
.log thead th { font-size: 11px; font-weight: 600; letter-spacing: .08em; text-transform: uppercase; color: var(--ink-2); }
.log tbody th { font-weight: 600; white-space: nowrap; }
.c-http, .c-ms, .c-size { white-space: nowrap; font-variant-numeric: tabular-nums; }
.http-ok { color: var(--pass); } .http-bad { color: var(--fail); font-weight: 600; }
.redirect { display: block; color: var(--ink-2); }
.warnings { font: 13px/1.5 var(--f-mono); border-left: 3px solid var(--partial); background: var(--partial-bg); padding: 8px 12px; }
.warnings li::before { content: "⚠ "; }

/* Method */
.method-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px 40px; font-size: 13.5px; }
.method .sub-title { margin-top: 12px; }
.kv { margin-top: 10px; display: grid; gap: 4px; }
.kv > div { display: grid; grid-template-columns: 11ch minmax(0, 1fr); gap: 8px; }
.kv dt { font-size: 11px; letter-spacing: .06em; text-transform: uppercase; color: var(--ink-2); padding-top: 2px; }
.kv dd { font: 12.5px/1.45 var(--f-mono); }
.limits li { padding-left: 1.2em; text-indent: -1.2em; margin-bottom: 4px; }
.limits li::before { content: "— "; color: var(--ink-2); }
.foot { font: 12px/1.5 var(--f-mono); color: var(--ink-2); border-bottom: 0; }

@media (max-width: 760px) {
  .meta { grid-template-columns: 1fr 1fr; }
  .meta > div:nth-child(3) { border-left: 0; padding-left: 0; }
  .meta > div:nth-child(n+3) { border-top: 1px solid var(--rule); margin-top: 8px; }
  .cats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .cat:nth-child(3) { border-left: 0; }
  .cat:nth-child(n+3) { border-top: 1px solid var(--rule); }
  .readout { grid-template-columns: auto auto; }
  .verdict { grid-column: 1 / -1; }
  .method-grid { grid-template-columns: 1fr; }
  .f-body { grid-template-columns: minmax(0, 1fr); }
}
@media (max-width: 560px) {
  body { font-size: 14.5px; }
  .sheet > main > section, .masthead, .foot { padding: 18px 16px; }
  .meta { grid-template-columns: 1fr; }
  .meta > div + div { border-left: 0; padding-left: 0; border-top: 1px solid var(--rule); margin-top: 8px; }
  .readout { gap: 10px 16px; }
  .stamp { width: 84px; height: 84px; }
  .grade-letter { font-size: 52px; }
  .verdict-line { font-size: 22px; }
  .cat { padding: 10px 10px 12px; }
  .cat-pct .num { font-size: 36px; }
  .finding { grid-template-columns: 30px minmax(0, 1fr); gap: 0 10px; }
  .f-no { font-size: 20px; }
  .f-title { font-size: 20px; }
  .passlist summary { grid-template-columns: minmax(0, 1fr) auto 14px; gap: 2px 10px; }
  .passlist summary .status { grid-column: 1; }
  .passlist summary .p-title { grid-column: 1 / 3; grid-row: 2; }
  .passlist summary .p-cat { display: none; }
  .passlist summary .p-pts { grid-column: 2; grid-row: 1; }
  .passlist summary::after { grid-column: 3; grid-row: 1 / 3; }
  .passlist .evidence { margin-left: 0; }
  .log thead { display: none; }
  .log, .log tbody { display: block; }
  .log tr { display: grid; grid-template-columns: auto auto auto 1fr; gap: 0 12px; padding: 7px 0; border-bottom: 1px solid var(--rule); }
  .log th, .log td { padding: 0; border: 0; }
  .log .c-url { grid-column: 1 / -1; padding-top: 2px; }
}

@media print {
  @page { margin: 12mm; }
  body { background: #fff; font-size: 10.5pt; }
  .sheet { max-width: none; border: 0; background: #fff; }
  .sheet > main > section, .masthead, .foot { padding: 14px 0; }
  a { text-decoration: underline; }
  .finding, .passlist li, .log tr, .cat, .readout { break-inside: avoid; }
  .section-title, .sub-title { break-after: avoid; }
  /* Closed <details> print in full: evidence is part of the record. */
  details::details-content { content-visibility: visible; display: block; }
  details > :not(summary) { display: block; }
  .passlist summary::after { content: none; }
}
`;
