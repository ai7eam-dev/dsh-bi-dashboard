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
