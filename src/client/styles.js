// Panel styles. Scoped by the `bid-` prefix and built from host theme tokens so
// the panel follows light/dark and the host's spacing rhythm.
export const STYLE_ID = 'dsh-bi-dashboard-style'

export const CSS = `
.bid-root { display:flex; flex-direction:column; height:100%; min-height:0; color:var(--dsw-alias-label-primary,#0f172a); background:var(--dsw-alias-bg-layer-1,transparent); --bid-gutter:max(16px, calc((100% - 1440px) / 2)); --bid-row:clamp(44px, 3.1vw, 72px); }

/* Header: tabs on the left, one action on the right. */
.bid-header { display:flex; align-items:center; gap:8px; padding:10px var(--bid-gutter) 8px; border-bottom:1px solid var(--dsw-alias-border-l3,rgba(15,23,42,.12)); }
.bid-tabs { display:flex; gap:2px; overflow-x:auto; overflow-y:hidden; scrollbar-width:none; flex:1; min-width:0; }
.bid-tabs::-webkit-scrollbar { display:none; }
.bid-tab { position:relative; flex:0 0 auto; max-width:200px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; padding:7px 12px 9px; border:0; border-radius:8px; background:transparent; color:var(--dsw-alias-label-secondary,#64748b); font-size:13px; line-height:18px; cursor:pointer; }
.bid-tab:hover { background:var(--dsw-alias-interactive-bg-hover,rgba(15,23,42,.05)); color:var(--dsw-alias-label-primary,#0f172a); }
.bid-tab[aria-selected="true"] { color:var(--dsw-alias-label-primary,#0f172a); font-weight:600; }
.bid-tab[aria-selected="true"]::after { content:""; position:absolute; left:12px; right:12px; bottom:2px; height:2px; border-radius:2px; background:var(--dsw-alias-state-business-primary,#3b82f6); }
.bid-tab:focus-visible { outline:2px solid var(--dsw-alias-state-business-primary,#3b82f6); outline-offset:1px; }

.bid-actions { display:flex; align-items:center; gap:6px; flex:0 0 auto; }
.bid-btn { display:inline-flex; align-items:center; gap:4px; height:28px; padding:0 10px; border-radius:7px; border:1px solid var(--dsw-alias-border-l3,rgba(15,23,42,.12)); background:transparent; color:var(--dsw-alias-label-secondary,#64748b); font-size:12px; cursor:pointer; transition:background .15s ease,color .15s ease; }
.bid-btn:hover { background:var(--dsw-alias-interactive-bg-hover,rgba(15,23,42,.05)); color:var(--dsw-alias-label-primary,#0f172a); }
.bid-btn:disabled { opacity:.45; cursor:default; }

/* Metadata strip: quiet, one line, wrapped. */
.bid-meta { display:flex; align-items:center; flex-wrap:wrap; gap:6px 10px; padding:7px var(--bid-gutter); font-size:11.5px; line-height:16px; color:var(--dsw-alias-label-tertiary,#94a3b8); border-bottom:1px solid var(--dsw-alias-border-l3,rgba(15,23,42,.12)); }
.bid-meta > * + * { position:relative; padding-left:10px; }
.bid-meta > * + *::before { content:""; position:absolute; left:0; top:50%; width:3px; height:3px; margin-top:-1.5px; border-radius:50%; background:currentColor; opacity:.5; }
.bid-badge { padding:1px 7px; border-radius:999px; border:1px solid var(--dsw-alias-border-l3,rgba(15,23,42,.12)); color:var(--dsw-alias-label-secondary,#64748b); }
.bid-warn { color:#b45309; }
.bid-danger { color:#b91c1c; }

.bid-body { flex:1; min-height:0; overflow:auto; padding:14px var(--bid-gutter) 28px; }
.bid-grid { display:grid; grid-template-columns:repeat(12,minmax(0,1fr)); gap:12px; align-items:stretch; max-width:1440px; margin:0 auto; }
.bid-cell { grid-column:span var(--bid-span,6); min-width:0; display:flex; }
/* A docked panel is often narrow; below 720px every card takes the full row. */
@media (max-width:720px) { .bid-cell { grid-column:span 12; } }

/* Cards: one surface, a hairline border, and just enough shadow to lift them. */
.bid-card { width:100%; min-width:0; overflow:hidden; display:flex; flex-direction:column; min-height:0; padding:12px 14px 10px; border-radius:12px; border:1px solid var(--dsw-alias-border-l3,rgba(15,23,42,.12)); background:var(--dsw-alias-bg-layer-1,#fff); box-shadow:0 1px 2px rgba(15,23,42,.04); transition:box-shadow .16s ease,border-color .16s ease; }
.bid-card:hover { box-shadow:0 2px 10px rgba(15,23,42,.07); }
.bid-card-head { display:flex; align-items:center; gap:6px; margin-bottom:6px; }
.bid-card-title { flex:1; min-width:0; margin:0; font-size:12.5px; font-weight:600; line-height:18px; color:var(--dsw-alias-label-primary,#0f172a); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.bid-dot { flex:0 0 auto; width:6px; height:6px; border-radius:50%; background:var(--dsw-alias-label-tertiary,#94a3b8); }
.bid-dot[data-state="error"] { background:#ef4444; }
.bid-truncated { flex:0 0 auto; padding:0 6px; font-size:10.5px; line-height:16px; border-radius:999px; color:var(--dsw-alias-label-tertiary,#94a3b8); border:1px solid var(--dsw-alias-border-l3,rgba(15,23,42,.12)); }

.bid-canvas { width:100%; min-width:0; }
.bid-canvas-wrap { position:relative; width:100%; min-width:0; height:calc(var(--bid-h,4) * var(--bid-row) - 24px); }
.bid-donut-total { position:absolute; transform:translate(-50%,-50%); font-size:15px; font-weight:600; letter-spacing:-.01em; font-variant-numeric:tabular-nums; color:var(--dsw-alias-label-primary,#0f172a); pointer-events:none; }
.bid-empty { display:flex; align-items:center; justify-content:center; min-height:120px; padding:16px; font-size:12px; color:var(--dsw-alias-label-tertiary,#94a3b8); text-align:center; border:1px dashed var(--dsw-alias-border-l3,rgba(15,23,42,.12)); border-radius:9px; }

/* Table: sticky header, tabular numerals, right-aligned measures. */
.bid-table-wrap { overflow:auto; max-height:calc(var(--bid-h,4) * var(--bid-row)); border-radius:9px; scrollbar-width:thin; -webkit-mask-image:linear-gradient(to bottom, #000 calc(100% - 12px), transparent); mask-image:linear-gradient(to bottom, #000 calc(100% - 12px), transparent); }
.bid-table { width:100%; border-collapse:separate; border-spacing:0; font-size:12px; }
.bid-table th { position:sticky; top:0; z-index:1; text-align:left; font-weight:600; color:var(--dsw-alias-label-secondary,#64748b); background:var(--dsw-alias-bg-layer-1,#fff); border-bottom:1px solid var(--dsw-alias-border-l3,rgba(15,23,42,.12)); padding:6px 10px; white-space:nowrap; }
.bid-table td { padding:5px 10px; border-bottom:1px solid var(--dsw-alias-border-l3,rgba(15,23,42,.06)); color:var(--dsw-alias-label-primary,#0f172a); white-space:nowrap; }
.bid-table tr:last-child td { border-bottom:0; }
.bid-table tbody tr:hover td { background:var(--dsw-alias-interactive-bg-hover,rgba(15,23,42,.03)); }
.bid-table .bid-num { text-align:right; font-variant-numeric:tabular-nums; }
.bid-row-clickable { cursor:pointer; }
.bid-table-group td { position:sticky; z-index:1; top:26px; padding:6px 10px 5px; background:var(--dsw-alias-bg-layer-1,#fff); border-bottom:1px solid var(--dsw-alias-border-l3,rgba(15,23,42,.12)); }
.bid-table-group-name { font-weight:600; font-size:11.5px; color:var(--dsw-alias-label-secondary,#64748b); }
.bid-table-group-count { margin-left:6px; padding:0 6px; border-radius:999px; font-size:10.5px; color:var(--dsw-alias-label-tertiary,#94a3b8); background:var(--dsw-alias-interactive-bg-hover,rgba(15,23,42,.06)); }
.bid-chip { display:inline-flex; align-items:center; gap:3px; padding:1px 7px; border-radius:4px; font-size:11.5px; font-variant-numeric:tabular-nums; line-height:18px; }
.bid-dot-mark { display:inline-block; width:6px; height:6px; margin-right:5px; border-radius:50%; vertical-align:1px; }
.bid-cell-icon { margin-right:3px; font-size:10px; }
.bid-cell-input { width:100%; min-width:64px; padding:2px 5px; border:1px solid transparent; border-radius:5px; background:transparent; color:inherit; font:inherit; }
.bid-cell-input:hover { border-color:var(--dsw-alias-border-l3,rgba(15,23,42,.12)); }
.bid-cell-input:focus { outline:none; border-color:var(--dsw-alias-state-business-primary,#3b82f6); background:var(--dsw-alias-bg-layer-1,#fff); }
.bid-spark { display:block; overflow:visible; }
.bid-table-note { padding:5px 10px 2px; font-size:10.5px; color:var(--dsw-alias-label-tertiary,#94a3b8); }

/* In-card controls: a quiet segmented row that wraps on narrow cards. */
.bid-controls { display:flex; flex-wrap:wrap; align-items:center; gap:6px 12px; margin:0 0 8px; }
.bid-control { display:flex; align-items:center; gap:6px; min-width:0; }
.bid-control-label { font-size:11px; color:var(--dsw-alias-label-tertiary,#94a3b8); white-space:nowrap; }
.bid-control-group { display:inline-flex; flex-wrap:wrap; gap:3px; padding:2px; border-radius:8px; background:var(--dsw-alias-interactive-bg-hover,rgba(15,23,42,.05)); max-width:100%; }
.bid-control-chip { border:0; border-radius:6px; padding:3px 9px; background:transparent; color:var(--dsw-alias-label-secondary,#64748b); font-size:11.5px; line-height:16px; cursor:pointer; white-space:nowrap; }
.bid-control-chip:hover { color:var(--dsw-alias-label-primary,#0f172a); }
.bid-control-chip[aria-pressed="true"] { background:var(--dsw-alias-bg-layer-1,#fff); color:var(--dsw-alias-label-primary,#0f172a); font-weight:600; box-shadow:0 1px 2px rgba(15,23,42,.12); }
.bid-control-select { height:24px; padding:0 6px; border-radius:6px; border:1px solid var(--dsw-alias-border-l3,rgba(15,23,42,.12)); background:transparent; color:var(--dsw-alias-label-primary,#0f172a); font-size:11.5px; }
.bid-control-empty { padding:2px 8px; font-size:11px; color:var(--dsw-alias-label-tertiary,#94a3b8); }

/* Dashboard filter bar: what is currently narrowing every card. */
.bid-filters { display:flex; flex-wrap:wrap; align-items:center; gap:6px; padding:7px var(--bid-gutter); border-bottom:1px solid var(--dsw-alias-border-l3,rgba(15,23,42,.12)); font-size:11.5px; }
.bid-filters-label { color:var(--dsw-alias-label-tertiary,#94a3b8); }
.bid-filter-chip { display:inline-flex; align-items:center; gap:5px; height:24px; padding:0 8px; border-radius:999px; border:1px solid var(--dsw-alias-border-l3,rgba(15,23,42,.12)); background:var(--dsw-alias-interactive-bg-hover,rgba(15,23,42,.04)); color:var(--dsw-alias-label-secondary,#64748b); cursor:pointer; }
.bid-filter-chip:hover { color:var(--dsw-alias-label-primary,#0f172a); }
.bid-filter-key { color:var(--dsw-alias-label-tertiary,#94a3b8); }
.bid-filter-value { font-weight:600; color:var(--dsw-alias-label-primary,#0f172a); }
.bid-filter-x { font-size:13px; line-height:1; opacity:.6; }
.bid-filter-clear { border:0; background:transparent; color:var(--dsw-alias-state-business-primary,#3b82f6); font-size:11.5px; cursor:pointer; padding:0 4px; }

/* Section heading for grouped cards (① market environment, ② ranking …). */
.bid-group { margin:4px 0 0; padding:2px 2px 6px; font-size:13px; font-weight:650; letter-spacing:.01em; color:var(--dsw-alias-label-primary,#0f172a); border-bottom:1px dashed var(--dsw-alias-border-l3,rgba(15,23,42,.12)); }
.bid-group:not(:first-child) { margin-top:8px; }

/* Markdown card: banner-ish typography, inline code, coloured tokens. */
.bid-md { font-size:12.5px; line-height:21px; }
.bid-md strong { font-weight:650; color:var(--dsw-alias-label-primary,#0f172a); }
.bid-md-code { padding:0 4px; border-radius:4px; background:var(--dsw-alias-interactive-bg-hover,rgba(15,23,42,.06)); font-size:11.5px; }

/* Dashboard-level filter widgets (v0.3). */
.bid-widgets { display:flex; flex-wrap:wrap; align-items:center; gap:8px 14px; padding:8px var(--bid-gutter); border-bottom:1px solid var(--dsw-alias-border-l3,rgba(15,23,42,.12)); }
.bid-widgets-label { font-size:11px; color:var(--dsw-alias-label-tertiary,#94a3b8); }
.bid-widget { position:relative; display:flex; align-items:center; gap:6px; }
.bid-widget-label { font-size:11.5px; color:var(--dsw-alias-label-secondary,#64748b); white-space:nowrap; }
.bid-required { color:#ef4444; font-style:normal; margin-left:2px; }
.bid-widget-select { height:26px; max-width:220px; padding:0 22px 0 8px; border-radius:7px; border:1px solid var(--dsw-alias-border-l3,rgba(15,23,42,.12)); background:var(--dsw-alias-bg-layer-1,#fff); color:var(--dsw-alias-label-primary,#0f172a); font-size:11.5px; cursor:pointer; appearance:none; }
.bid-widget-select:hover { border-color:var(--dsw-alias-state-business-primary,#3b82f6); }
.bid-widget-input { height:26px; padding:0 6px; border-radius:7px; border:1px solid var(--dsw-alias-border-l3,rgba(15,23,42,.12)); background:var(--dsw-alias-bg-layer-1,#fff); color:var(--dsw-alias-label-primary,#0f172a); font-size:11.5px; }
.bid-widget-range { display:flex; align-items:center; gap:4px; }
.bid-range-sep { color:var(--dsw-alias-label-tertiary,#94a3b8); font-size:11px; }
.bid-caret { position:absolute; right:8px; top:50%; transform:translateY(-50%); font-size:9px; opacity:.6; pointer-events:none; }
.bid-multi { position:relative; }
.bid-multi .bid-widget-select { padding-right:22px; text-align:left; position:relative; }
.bid-multi-pop { position:absolute; z-index:20; top:30px; left:0; min-width:160px; max-height:260px; overflow:auto; padding:5px; border-radius:9px; border:1px solid var(--dsw-alias-border-l3,rgba(15,23,42,.12)); background:var(--dsw-alias-bg-layer-1,#fff); box-shadow:0 8px 24px rgba(15,23,42,.14); }
.bid-multi-option { display:flex; align-items:center; gap:6px; padding:4px 6px; border-radius:5px; font-size:11.5px; white-space:nowrap; cursor:pointer; }
.bid-multi-option:hover { background:var(--dsw-alias-interactive-bg-hover,rgba(15,23,42,.05)); }
.bid-multi-option input { margin:0; }

/* Pivot table. */
.bid-pivot-wrap { overflow:auto; max-height:calc(var(--bid-h,4) * var(--bid-row)); border-radius:9px; }
.bid-pivot { font-size:11.5px; }
.bid-pivot th, .bid-pivot td { padding:5px 8px; }
.bid-pivot-sticky { position:sticky; left:0; z-index:2; background:var(--dsw-alias-bg-layer-1,#fff); font-weight:600; text-align:left; }
.bid-pivot thead .bid-pivot-sticky { z-index:3; top:0; }
.bid-pivot-total { font-weight:600; background:var(--dsw-alias-interactive-bg-hover,rgba(15,23,42,.03)); }
.bid-pivot-empty { color:var(--dsw-alias-label-tertiary,#94a3b8); }
.bid-row-number { width:40px; color:var(--dsw-alias-label-tertiary,#94a3b8); }
.bid-total-label { font-weight:600; color:var(--dsw-alias-label-secondary,#64748b); }
.bid-table tfoot td { position:sticky; bottom:0; z-index:2; border-top:1px solid var(--dsw-alias-border-l3,rgba(15,23,42,.12)); border-bottom:0; background:var(--dsw-alias-bg-layer-1,#fff); }
.bid-pivot tfoot td { position:sticky; bottom:0; z-index:2; background:var(--dsw-alias-bg-layer-1,#fff); }

/* KPI trend + card export toolbar. */
.bid-kpi-delta { margin-left:7px; font-size:11px; font-weight:600; font-variant-numeric:tabular-nums; }
.bid-kpi-delta[data-dir="up"] { color:#16a34a; }
.bid-kpi-delta[data-dir="down"] { color:#dc2626; }
.bid-kpi-delta[data-dir="flat"] { color:var(--dsw-alias-label-tertiary,#94a3b8); }
.bid-kpi-spark { display:block; margin-top:4px; }
.bid-card-tools { display:flex; align-items:center; gap:2px; flex:0 0 auto; opacity:0; transition:opacity .12s ease; }
.bid-card:hover .bid-card-tools, .bid-card:focus-within .bid-card-tools { opacity:1; }
.bid-tool { height:20px; padding:0 5px; border:1px solid var(--dsw-alias-border-l3,rgba(15,23,42,.12)); border-radius:5px; background:var(--dsw-alias-bg-layer-1,#fff); color:var(--dsw-alias-label-tertiary,#94a3b8); font-size:10px; line-height:1; cursor:pointer; }
.bid-tool:hover { color:var(--dsw-alias-label-primary,#0f172a); border-color:var(--dsw-alias-label-tertiary,#94a3b8); }
.bid-root:fullscreen { background:var(--dsw-alias-bg-layer-1,#fff); overflow:auto; }

.bid-brush-clear { position:absolute; right:6px; top:4px; z-index:2; height:20px; padding:0 6px; border:1px solid var(--dsw-alias-border-l3,rgba(15,23,42,.12)); border-radius:5px; background:var(--dsw-alias-bg-layer-1,#fff); color:var(--dsw-alias-label-tertiary,#94a3b8); font-size:10.5px; cursor:pointer; opacity:.85; }
.bid-brush-clear:hover { color:var(--dsw-alias-label-primary,#0f172a); opacity:1; }

/* KPI: the number is the card, centred in whatever height the row gives it. */
.bid-kpi { flex:1; display:flex; flex-wrap:wrap; align-items:center; gap:22px; padding:8px 2px 10px; }
.bid-kpi-value { font-size:30px; line-height:36px; font-weight:650; letter-spacing:-.02em; font-variant-numeric:tabular-nums; }
.bid-kpi-label { margin-top:2px; font-size:11.5px; color:var(--dsw-alias-label-tertiary,#94a3b8); }
.bid-note { font-size:12.5px; line-height:20px; color:var(--dsw-alias-label-secondary,#64748b); white-space:pre-wrap; }

/* Empty / error states. */
.bid-empty-state { display:flex; flex-direction:column; align-items:center; justify-content:center; gap:12px; height:100%; padding:40px 24px; text-align:center; }
.bid-empty-title { font-size:15px; font-weight:600; }
.bid-empty-body { max-width:440px; font-size:12.5px; line-height:21px; color:var(--dsw-alias-label-secondary,#64748b); }
.bid-empty-hint { font-size:11.5px; color:var(--dsw-alias-label-tertiary,#94a3b8); }
.bid-empty-art { color: var(--dsw-alias-label-tertiary,#94a3b8); opacity:.8; }

/* First-paint skeleton: same geometry as the real panel, no layout shift. */
.bid-skel { display:block; border-radius:6px; background:var(--dsw-alias-interactive-bg-hover,rgba(15,23,42,.06)); animation:bid-pulse 1.4s ease-in-out infinite; }
.bid-skel-tab { width:120px; height:26px; margin:6px 4px 8px 0; }
.bid-skel-btn { width:74px; height:28px; border-radius:7px; }
.bid-skel-title { width:38%; height:12px; margin-bottom:12px; }
.bid-skel-chart { width:100%; border-radius:9px; }
@keyframes bid-pulse { 0%,100% { opacity:.55 } 50% { opacity:1 } }
@media (prefers-reduced-motion: reduce) { .bid-skel { animation:none } }

.bid-error { margin:12px var(--bid-gutter); padding:9px 12px; border-radius:9px; font-size:12px; color:#b91c1c; background:rgba(239,68,68,.08); }

`
