// Panel styles. Scoped by the "bid-" prefix.
//
// Two layers:
//   1. a token block on .bid-root that maps the host theme tokens (--dsw-alias-*)
//      onto a small, named scale (space / radius / type / semantic colour /
//      elevation). Every rule below reads from that scale;
//   2. component rules that keep the panel's geometry consistent with the
//      Ant Design / Feishu admin conventions: 4px spacing rhythm, 10px card
//      radius, 6px control radius, hairline borders instead of heavy shadows,
//      tabular numbers, and one accent colour for every selected state.
//
// Changing the look = changing the token block, not hunting hex codes.
export const STYLE_ID = 'dsh-bi-dashboard-style'

export const CSS = `
.bid-root {
  /* --- layout scale ------------------------------------------------------ */
  --bid-space-1:4px; --bid-space-2:8px; --bid-space-3:12px; --bid-space-4:16px; --bid-space-5:24px;
  --bid-radius-xs:4px; --bid-radius-sm:6px; --bid-radius-md:8px; --bid-radius-lg:10px;
  --bid-fs-10:10px; --bid-fs-11:11px; --bid-fs-12:12px; --bid-fs-13:13px; --bid-fs-14:14px; --bid-fs-16:16px;
  --bid-motion:160ms cubic-bezier(.4,0,.2,1);
  /* --- colour, aliased to the host theme --------------------------------- */
  --bid-label-1:var(--dsw-alias-label-primary,#0f1115);
  --bid-label-2:var(--dsw-alias-label-secondary,#61666b);
  --bid-label-3:var(--dsw-alias-label-tertiary,#81858c);
  --bid-label-4:var(--dsw-alias-label-quaternary,#adb2b8);
  --bid-border:var(--dsw-alias-border-l2,rgba(15,17,21,.12));
  /* Form controls need a visible edge; separators must stay hairline. */
  --bid-border-control:var(--dsw-alias-border-l3,rgba(15,17,21,.16));
  --bid-border-weak:var(--dsw-alias-border-l1,rgba(15,17,21,.06));
  --bid-bg:var(--dsw-alias-bg-layer-1,#fff);
  --bid-canvas:color-mix(in srgb,var(--bid-label-1) 2.5%,var(--bid-bg));
  --bid-fill-1:color-mix(in srgb,var(--bid-label-1) 4%,transparent);
  --bid-fill-2:color-mix(in srgb,var(--bid-label-1) 7%,transparent);
  --bid-head:color-mix(in srgb,var(--bid-label-1) 3%,var(--bid-bg));
  --bid-accent:var(--dsw-alias-state-business-primary,#4176e6);
  --bid-accent-soft:color-mix(in srgb,var(--bid-accent) 10%,transparent);
  /* Semantic text colours are mixed toward the label colour so they stay
     readable on white and on #232324 without a second token set. */
  --bid-up:color-mix(in srgb,var(--dsw-alias-state-success-primary,#22c55e) 76%,var(--bid-label-1));
  --bid-down:color-mix(in srgb,var(--dsw-alias-state-error-primary,#ec1313) 88%,var(--bid-label-1));
  --bid-warn:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#f59e0b) 68%,var(--bid-label-1));
  --bid-danger:var(--dsw-alias-state-error-primary,#ec1313);
  --bid-shadow-1:0 1px 2px color-mix(in srgb,var(--bid-label-1) 5%,transparent);
  --bid-shadow-2:0 2px 8px color-mix(in srgb,var(--bid-label-1) 8%,transparent),0 1px 2px color-mix(in srgb,var(--bid-label-1) 4%,transparent);
  --bid-shadow-3:0 8px 24px color-mix(in srgb,var(--bid-label-1) 14%,transparent),0 2px 6px color-mix(in srgb,var(--bid-label-1) 8%,transparent);
  --bid-focus:0 0 0 2px color-mix(in srgb,var(--bid-accent) 45%,transparent);

  --bid-gutter:max(16px, calc((100% - 1440px) / 2));
  --bid-row:clamp(44px, 3.1vw, 72px);

  display:flex; flex-direction:column; height:100%; min-height:0;
  color:var(--bid-label-1); background:var(--bid-bg);
  font-size:var(--bid-fs-13); line-height:20px;
  -webkit-font-smoothing:antialiased;
}
[data-theme="dark"] .bid-root, .dark .bid-root {
  /* In dark mode the canvas has to sit *below* the cards, not above them. */
  --bid-canvas:color-mix(in srgb,#000 16%,var(--bid-bg));
  --bid-shadow-1:none;
  --bid-shadow-2:0 2px 8px rgba(0,0,0,.36);
  --bid-shadow-3:0 10px 28px rgba(0,0,0,.5);
}

/* Header: tabs on the left, actions on the right. */
.bid-header { display:flex; align-items:center; gap:var(--bid-space-2); padding:var(--bid-space-2) var(--bid-gutter) 0; border-bottom:1px solid var(--bid-border-weak); background:var(--bid-bg); }
.bid-tabs { display:flex; gap:2px; overflow-x:auto; overflow-y:hidden; scrollbar-width:none; flex:1; min-width:0; }
.bid-tabs::-webkit-scrollbar { display:none; }
.bid-tab { position:relative; flex:0 0 auto; max-width:200px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; padding:7px 12px 9px; border:0; border-radius:var(--bid-radius-sm) var(--bid-radius-sm) 0 0; background:transparent; color:var(--bid-label-2); font-size:var(--bid-fs-13); line-height:18px; cursor:pointer; transition:color var(--bid-motion),background var(--bid-motion); }
.bid-tab:hover { background:var(--bid-fill-1); color:var(--bid-label-1); }
.bid-tab[aria-selected="true"] { color:var(--bid-label-1); font-weight:600; }
.bid-tab[aria-selected="true"]::after { content:""; position:absolute; left:12px; right:12px; bottom:0; height:2px; border-radius:1px; background:var(--bid-accent); }
.bid-tab:focus-visible { outline:none; box-shadow:inset var(--bid-focus); }

.bid-actions { display:flex; align-items:center; gap:var(--bid-space-2); flex:0 0 auto; padding-bottom:var(--bid-space-2); }
.bid-btn { display:inline-flex; align-items:center; justify-content:center; gap:4px; height:26px; padding:0 10px; border-radius:var(--bid-radius-sm); border:1px solid var(--bid-border-control); background:transparent; color:var(--bid-label-2); font-size:var(--bid-fs-12); line-height:1; cursor:pointer; transition:background var(--bid-motion),color var(--bid-motion),border-color var(--bid-motion); }
.bid-btn:hover { background:var(--bid-fill-1); color:var(--bid-label-1); border-color:var(--bid-accent); }
.bid-btn:active { background:var(--bid-fill-2); }
.bid-btn:disabled { opacity:.45; cursor:default; background:transparent; }
.bid-btn:focus-visible { outline:none; box-shadow:var(--bid-focus); }

/* Metadata strip: quiet, one line, wrapped. */
.bid-meta { display:flex; align-items:center; flex-wrap:wrap; gap:4px 12px; padding:6px var(--bid-gutter); font-size:var(--bid-fs-11); line-height:16px; color:var(--bid-label-3); background:var(--bid-bg); }
.bid-meta > * + * { position:relative; padding-left:11px; }
.bid-meta > * + *::before { content:""; position:absolute; left:0; top:50%; width:3px; height:3px; margin-top:-1.5px; border-radius:50%; background:currentColor; opacity:.45; }
.bid-badge { padding:1px 6px; border-radius:var(--bid-radius-xs); border:1px solid var(--bid-border-weak); background:var(--bid-fill-1); color:var(--bid-label-2); font-size:var(--bid-fs-11); }
.bid-warn { color:var(--bid-warn); }
.bid-danger { color:var(--bid-danger); }

.bid-body { flex:1; min-height:0; overflow:auto; padding:var(--bid-space-4) var(--bid-gutter) 32px; background:var(--bid-canvas); }
.bid-grid { display:grid; grid-template-columns:repeat(12,minmax(0,1fr)); gap:var(--bid-space-4); align-items:stretch; max-width:1440px; margin:0 auto; }
.bid-cell { grid-column:span var(--bid-span,6); min-width:0; display:flex; }
/* A docked panel is often narrow; below 720px every card takes the full row. */
@media (max-width:720px) { .bid-cell { grid-column:span 12; } }

/* Cards: one surface, a hairline border, and just enough shadow to lift them. */
.bid-card { width:100%; min-width:0; overflow:hidden; display:flex; flex-direction:column; min-height:0; padding:var(--bid-space-3) var(--bid-space-4) var(--bid-space-3); border-radius:var(--bid-radius-lg); border:1px solid var(--bid-border); background:var(--bid-bg); box-shadow:var(--bid-shadow-1); transition:box-shadow var(--bid-motion),border-color var(--bid-motion); }
@media (hover:hover) { .bid-card:hover { box-shadow:var(--bid-shadow-2); border-color:var(--bid-border); } }
.bid-card:focus-within { border-color:var(--bid-border); }
.bid-card-head { display:flex; align-items:center; gap:var(--bid-space-2); margin-bottom:var(--bid-space-2); min-height:20px; }
.bid-card-title { flex:1; min-width:0; margin:0; font-size:var(--bid-fs-13); font-weight:600; line-height:18px; color:var(--bid-label-1); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.bid-dot { flex:0 0 auto; width:6px; height:6px; border-radius:50%; background:var(--bid-label-4); }
.bid-dot[data-state="error"] { background:var(--bid-danger); }
.bid-truncated { flex:0 0 auto; padding:0 6px; font-size:var(--bid-fs-11); line-height:16px; border-radius:var(--bid-radius-xs); color:var(--bid-label-3); border:1px solid var(--bid-border-weak); }

.bid-canvas { width:100%; min-width:0; }
.bid-canvas-wrap { position:relative; width:100%; min-width:0; height:calc(var(--bid-h,4) * var(--bid-row) - 24px); }
.bid-donut-total { position:absolute; transform:translate(-50%,-50%); font-size:var(--bid-fs-16); font-weight:600; letter-spacing:-.01em; font-variant-numeric:tabular-nums; color:var(--bid-label-1); pointer-events:none; }
.bid-empty { display:flex; align-items:center; justify-content:center; min-height:120px; padding:var(--bid-space-4); font-size:var(--bid-fs-12); color:var(--bid-label-3); text-align:center; border:1px dashed var(--bid-border-weak); border-radius:var(--bid-radius-md); }

/* Table: sticky header, tabular numerals, right-aligned measures.
   The header fill is opaque: it has to hide rows scrolling underneath. */
.bid-table-wrap { overflow:auto; max-height:calc(var(--bid-h,4) * var(--bid-row)); border-radius:var(--bid-radius-sm); scrollbar-width:thin; -webkit-mask-image:linear-gradient(to bottom, #000 calc(100% - 12px), transparent); mask-image:linear-gradient(to bottom, #000 calc(100% - 12px), transparent); }
.bid-table { width:100%; border-collapse:separate; border-spacing:0; font-size:var(--bid-fs-12); line-height:18px; }
.bid-table th { position:sticky; top:0; z-index:1; height:32px; text-align:left; font-weight:500; color:var(--bid-label-2); background:var(--bid-head); border-bottom:1px solid var(--bid-border-weak); padding:0 10px; white-space:nowrap; }
.bid-table td { padding:6px 10px; border-bottom:1px solid var(--bid-border-weak); color:var(--bid-label-1); white-space:nowrap; }
.bid-table tr:last-child td { border-bottom:0; }
.bid-table tbody tr { transition:background var(--bid-motion); }
.bid-table tbody tr:hover td { background:var(--bid-fill-1); }
.bid-table .bid-num { text-align:right; font-variant-numeric:tabular-nums; }
.bid-row-clickable { cursor:pointer; }
.bid-table-group td { position:sticky; z-index:1; top:32px; padding:6px 10px 5px; background:var(--bid-bg); border-bottom:1px solid var(--bid-border-weak); }
.bid-table-group-name { font-weight:600; font-size:var(--bid-fs-11); color:var(--bid-label-2); }
.bid-table-group-count { margin-left:6px; padding:0 6px; border-radius:var(--bid-radius-xs); font-size:var(--bid-fs-11); color:var(--bid-label-3); background:var(--bid-fill-1); }
.bid-chip { display:inline-flex; align-items:center; gap:3px; padding:1px 7px; border-radius:var(--bid-radius-xs); font-size:var(--bid-fs-11); font-variant-numeric:tabular-nums; line-height:18px; }
.bid-dot-mark { display:inline-block; width:6px; height:6px; margin-right:5px; border-radius:50%; vertical-align:1px; }
.bid-cell-icon { margin-right:3px; font-size:var(--bid-fs-10); }
.bid-cell-input { width:100%; min-width:64px; padding:2px 5px; border:1px solid transparent; border-radius:var(--bid-radius-xs); background:transparent; color:inherit; font:inherit; }
.bid-cell-input:hover { border-color:var(--bid-border-weak); }
.bid-cell-input:focus { outline:none; border-color:var(--bid-accent); background:var(--bid-bg); box-shadow:var(--bid-focus); }
.bid-spark { display:block; overflow:visible; }
.bid-table-note { padding:5px 10px 2px; font-size:var(--bid-fs-11); color:var(--bid-label-3); }

/* In-card controls: a quiet segmented row that wraps on narrow cards. */
.bid-controls { display:flex; flex-wrap:wrap; align-items:center; gap:6px 12px; margin:0 0 var(--bid-space-2); }
.bid-control { display:flex; align-items:center; gap:6px; min-width:0; }
.bid-control-label { font-size:var(--bid-fs-11); color:var(--bid-label-3); white-space:nowrap; }
.bid-control-group { display:inline-flex; flex-wrap:wrap; gap:2px; padding:2px; border-radius:var(--bid-radius-md); background:var(--bid-fill-1); max-width:100%; }
.bid-control-chip { border:0; border-radius:var(--bid-radius-sm); padding:2px 8px; background:transparent; color:var(--bid-label-2); font-size:var(--bid-fs-12); line-height:16px; cursor:pointer; white-space:nowrap; transition:background var(--bid-motion),color var(--bid-motion); }
.bid-control-chip:hover { color:var(--bid-label-1); }
.bid-control-chip[aria-pressed="true"] { background:var(--bid-bg); color:var(--bid-label-1); font-weight:600; box-shadow:var(--bid-shadow-1); }
.bid-control-chip:focus-visible { outline:none; box-shadow:var(--bid-focus); }
.bid-control-select { height:26px; padding:0 8px; border-radius:var(--bid-radius-sm); border:1px solid var(--bid-border-control); background:var(--bid-bg); color:var(--bid-label-1); font-size:var(--bid-fs-12); }
.bid-control-select:hover { border-color:var(--bid-border); }
.bid-control-empty { padding:2px 8px; font-size:var(--bid-fs-11); color:var(--bid-label-3); }

/* Dashboard filter bar: what is currently narrowing every card. */
.bid-filters { display:flex; flex-wrap:wrap; align-items:center; gap:6px; padding:6px var(--bid-gutter); border-bottom:1px solid var(--bid-border-weak); font-size:var(--bid-fs-11); background:var(--bid-bg); }
.bid-filters-label { color:var(--bid-label-3); }
.bid-filter-chip { display:inline-flex; align-items:center; gap:5px; height:26px; padding:0 8px; border-radius:var(--bid-radius-sm); border:1px solid var(--bid-border-control); background:var(--bid-fill-1); color:var(--bid-label-2); font-size:var(--bid-fs-11); cursor:pointer; transition:border-color var(--bid-motion),color var(--bid-motion); }
.bid-filter-chip:hover { color:var(--bid-label-1); border-color:var(--bid-border); }
.bid-filter-key { color:var(--bid-label-3); }
.bid-filter-value { font-weight:600; color:var(--bid-label-1); }
.bid-filter-x { font-size:13px; line-height:1; opacity:.55; }
.bid-filter-clear { border:0; background:transparent; color:var(--bid-accent); font-size:var(--bid-fs-11); cursor:pointer; padding:0 4px; border-radius:var(--bid-radius-xs); }
.bid-filter-clear:hover { text-decoration:underline; }
.bid-filter-clear:focus-visible { outline:none; box-shadow:var(--bid-focus); }

/* Section heading for grouped cards (① market environment, ② ranking …). */
.bid-group { margin:0; padding:2px 2px 6px; font-size:var(--bid-fs-13); font-weight:600; letter-spacing:.01em; color:var(--bid-label-1); border-bottom:1px solid var(--bid-border-weak); }
.bid-group:not(:first-child) { margin-top:var(--bid-space-2); }

/* Markdown card: banner-ish typography, inline code, coloured tokens. */
.bid-md { font-size:var(--bid-fs-13); line-height:21px; color:var(--bid-label-1); }
.bid-md strong { font-weight:600; color:var(--bid-label-1); }
.bid-md-code { padding:0 4px; border-radius:var(--bid-radius-xs); background:var(--bid-fill-1); font-size:var(--bid-fs-11); }

/* Dashboard-level filter widgets (v0.3). */
.bid-widgets { display:flex; flex-wrap:wrap; align-items:center; gap:6px 14px; padding:8px var(--bid-gutter); border-bottom:1px solid var(--bid-border-weak); background:var(--bid-bg); }
.bid-widgets-label { font-size:var(--bid-fs-11); color:var(--bid-label-3); }
.bid-widget { position:relative; display:flex; align-items:center; gap:6px; }
.bid-widget-label { font-size:var(--bid-fs-12); color:var(--bid-label-2); white-space:nowrap; }
.bid-required { color:var(--bid-danger); font-style:normal; margin-left:2px; }
.bid-widget-select { height:26px; max-width:220px; padding:0 22px 0 8px; border-radius:var(--bid-radius-sm); border:1px solid var(--bid-border-control); background:var(--bid-bg); color:var(--bid-label-1); font-size:var(--bid-fs-12); cursor:pointer; appearance:none; transition:border-color var(--bid-motion); }
.bid-widget-select:hover { border-color:var(--bid-accent); }
.bid-widget-select:focus-visible { outline:none; border-color:var(--bid-accent); box-shadow:var(--bid-focus); }
/* Self-drawn date field + calendar popover (one control language with the select). */
.bid-date { position:relative; display:inline-flex; min-width:0; }
.bid-date-btn { box-sizing:border-box; display:inline-flex; align-items:center; gap:6px; height:26px; min-width:124px; padding:0 9px; border-radius:var(--bid-radius-sm); border:1px solid var(--bid-border-control); background:var(--bid-bg); color:var(--bid-label-1); font-size:var(--bid-fs-12); font-variant-numeric:tabular-nums; cursor:pointer; transition:border-color var(--bid-motion); }
.bid-date-btn:hover { border-color:var(--bid-accent); }
.bid-date-btn:focus-visible { outline:none; border-color:var(--bid-accent); box-shadow:var(--bid-focus); }
.bid-date-btn[data-empty="true"] { color:var(--bid-label-3); }
.bid-date-icon { flex:0 0 auto; color:var(--bid-label-3); }
.bid-date-text { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.bid-date-pop { position:absolute; z-index:30; top:32px; left:0; width:236px; padding:8px; border-radius:var(--bid-radius-md); border:1px solid var(--bid-border-weak); background:var(--bid-bg); box-shadow:var(--bid-shadow-3); }
.bid-cal-head { display:flex; align-items:center; justify-content:space-between; gap:4px; margin-bottom:4px; }
.bid-cal-title { flex:1; text-align:center; font-size:var(--bid-fs-12); font-weight:600; color:var(--bid-label-1); font-variant-numeric:tabular-nums; }
.bid-cal-nav { width:22px; height:22px; display:inline-flex; align-items:center; justify-content:center; padding:0; border:0; border-radius:var(--bid-radius-xs); background:transparent; color:var(--bid-label-2); font-size:14px; line-height:1; cursor:pointer; }
.bid-cal-nav:hover { background:var(--bid-fill-1); color:var(--bid-label-1); }
.bid-cal-nav:focus-visible { outline:none; box-shadow:var(--bid-focus); }
.bid-cal-week { display:grid; grid-template-columns:repeat(7,1fr); gap:2px; padding:0 0 4px; font-size:var(--bid-fs-10); color:var(--bid-label-3); text-align:center; }
.bid-cal-grid { display:grid; grid-template-columns:repeat(7,1fr); gap:2px; }
.bid-cal-day { height:28px; padding:0; border:0; border-radius:var(--bid-radius-xs); background:transparent; color:var(--bid-label-1); font-size:var(--bid-fs-12); font-variant-numeric:tabular-nums; cursor:pointer; }
.bid-cal-day:hover { background:var(--bid-fill-1); }
.bid-cal-day:focus-visible { outline:none; box-shadow:var(--bid-focus); }
.bid-cal-day[data-outside="true"] { color:var(--bid-label-4); }
.bid-cal-day[data-today="true"] { box-shadow:inset 0 0 0 1px var(--bid-border-control); }
.bid-cal-day[aria-selected="true"] { background:var(--bid-accent); color:#fff; font-weight:600; }
.bid-cal-day[aria-selected="true"]:hover { background:var(--bid-accent); }
.bid-cal-foot { display:flex; align-items:center; justify-content:space-between; margin-top:6px; padding-top:6px; border-top:1px solid var(--bid-border-weak); }
.bid-cal-action { border:0; background:transparent; padding:2px 4px; border-radius:var(--bid-radius-xs); color:var(--bid-accent); font-size:var(--bid-fs-11); cursor:pointer; }
.bid-cal-action[data-muted="true"] { color:var(--bid-label-3); }
.bid-cal-action:hover { text-decoration:underline; }
.bid-cal-action:focus-visible { outline:none; box-shadow:var(--bid-focus); }
.bid-widget-range { display:flex; align-items:center; gap:6px; }
/* A hairline between the two dates reads as "to"; a tilde read as a minus. */
.bid-range-sep { flex:0 0 auto; width:10px; height:1px; background:var(--bid-control-line,var(--bid-border-control)); }
.bid-caret { position:absolute; right:8px; top:50%; transform:translateY(-50%); font-size:9px; opacity:.6; pointer-events:none; }
.bid-multi { position:relative; }
.bid-multi .bid-widget-select { padding-right:22px; text-align:left; position:relative; }
.bid-multi-pop { position:absolute; z-index:20; top:32px; left:0; min-width:160px; max-height:260px; overflow:auto; padding:4px; border-radius:var(--bid-radius-md); border:1px solid var(--bid-border-weak); background:var(--bid-bg); box-shadow:var(--bid-shadow-3); }
.bid-multi-option { display:flex; align-items:center; gap:6px; padding:5px 8px; border-radius:var(--bid-radius-xs); font-size:var(--bid-fs-12); white-space:nowrap; cursor:pointer; }
.bid-multi-option:hover { background:var(--bid-fill-1); }
.bid-multi-option input { margin:0; accent-color:var(--bid-accent); }

/* Pivot table. */
.bid-pivot-wrap { overflow:auto; max-height:calc(var(--bid-h,4) * var(--bid-row)); border-radius:var(--bid-radius-sm); }
.bid-pivot { font-size:var(--bid-fs-12); line-height:18px; }
.bid-pivot th, .bid-pivot td { padding:6px 8px; }
/* The pivot table reuses .bid-table; give its header the same 32px row as a
   plain table instead of inheriting the cell padding on top of a fixed height. */
.bid-pivot thead th { height:32px; padding:0 8px; }
.bid-pivot-sticky { position:sticky; left:0; z-index:2; background:var(--bid-bg); font-weight:600; text-align:left; }
.bid-pivot thead .bid-pivot-sticky { z-index:3; top:0; }
.bid-pivot-total { font-weight:600; background:var(--bid-head); }
.bid-pivot-empty { color:var(--bid-label-3); }
.bid-row-number { width:40px; color:var(--bid-label-3); }
.bid-total-label { font-weight:600; color:var(--bid-label-2); }
.bid-table tfoot td { position:sticky; bottom:0; z-index:2; border-top:1px solid var(--bid-border); border-bottom:0; background:var(--bid-head); font-weight:600; }
.bid-pivot tfoot td { position:sticky; bottom:0; z-index:2; background:var(--bid-head); }

/* KPI trend + card export toolbar. */
.bid-kpi-delta { margin-left:7px; font-size:var(--bid-fs-12); font-weight:600; font-variant-numeric:tabular-nums; }
.bid-kpi-delta[data-dir="up"] { color:var(--bid-up); }
.bid-kpi-delta[data-dir="down"] { color:var(--bid-down); }
.bid-kpi-delta[data-dir="flat"] { color:var(--bid-label-3); }
.bid-kpi-spark { display:block; margin-top:4px; }
.bid-card-tools { display:flex; align-items:center; gap:2px; flex:0 0 auto; opacity:0; transition:opacity var(--bid-motion); }
.bid-card:hover .bid-card-tools, .bid-card:focus-within .bid-card-tools { opacity:1; }
@media (hover:none) { .bid-card-tools { opacity:1; } }
.bid-tool { height:20px; padding:0 5px; border:1px solid var(--bid-border-control); border-radius:var(--bid-radius-xs); background:var(--bid-bg); color:var(--bid-label-3); font-size:var(--bid-fs-11); line-height:1; cursor:pointer; transition:color var(--bid-motion),border-color var(--bid-motion); }
.bid-tool:hover { color:var(--bid-label-1); border-color:var(--bid-border); }
.bid-tool:focus-visible { outline:none; box-shadow:var(--bid-focus); }
.bid-root:fullscreen { background:var(--bid-bg); overflow:auto; }

.bid-brush-clear { position:absolute; right:6px; top:4px; z-index:2; height:20px; padding:0 6px; border:1px solid var(--bid-border-control); border-radius:var(--bid-radius-xs); background:var(--bid-bg); color:var(--bid-label-3); font-size:var(--bid-fs-11); cursor:pointer; opacity:.85; }
.bid-brush-clear:hover { color:var(--bid-label-1); opacity:1; }

/* KPI: the number is the card, centred in whatever height the row gives it. */
.bid-kpi { flex:1; display:flex; flex-wrap:wrap; align-items:center; gap:var(--bid-space-5); padding:var(--bid-space-2) 2px var(--bid-space-3); }
.bid-kpi-value { font-size:30px; line-height:38px; font-weight:600; letter-spacing:-.02em; font-variant-numeric:tabular-nums; color:var(--bid-label-1); }
.bid-kpi-item { flex:1 1 0; min-width:120px; }
.bid-kpi-label { margin-top:2px; font-size:var(--bid-fs-12); color:var(--bid-label-2); }
.bid-note { font-size:var(--bid-fs-13); line-height:20px; color:var(--bid-label-2); white-space:pre-wrap; }

/* Empty / error states. */
.bid-empty-state { display:flex; flex-direction:column; align-items:center; justify-content:center; gap:var(--bid-space-3); height:100%; padding:40px 24px; text-align:center; }
.bid-empty-title { font-size:var(--bid-fs-16); font-weight:600; color:var(--bid-label-1); }
.bid-empty-body { max-width:440px; font-size:var(--bid-fs-12); line-height:21px; color:var(--bid-label-2); }
.bid-empty-hint { font-size:var(--bid-fs-11); color:var(--bid-label-3); }
.bid-empty-art { color:var(--bid-label-3); opacity:.7; }

/* First-paint skeleton: same geometry as the real panel, no layout shift. */
.bid-skel { display:block; border-radius:var(--bid-radius-sm); background:var(--dsw-alias-bg-skeleton,var(--bid-fill-1)); animation:bid-pulse 1.4s ease-in-out infinite; }
.bid-skel-tab { width:120px; height:26px; margin:6px 4px 8px 0; }
.bid-skel-btn { width:74px; height:26px; border-radius:var(--bid-radius-sm); }
.bid-skel-title { width:38%; height:12px; margin-bottom:12px; }
.bid-skel-chart { width:100%; border-radius:var(--bid-radius-md); }
@keyframes bid-pulse { 0%,100% { opacity:.55 } 50% { opacity:1 } }
@media (prefers-reduced-motion: reduce) { .bid-skel { animation:none } .bid-root *, .bid-root *::before, .bid-root *::after { transition:none !important; } }

.bid-error { margin:12px var(--bid-gutter); padding:8px 12px; border-radius:var(--bid-radius-md); font-size:var(--bid-fs-12); color:var(--bid-danger); background:color-mix(in srgb,var(--bid-danger) 8%,var(--bid-bg)); border:1px solid color-mix(in srgb,var(--bid-danger) 18%,transparent); }
`
