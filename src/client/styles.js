// Panel styles. Scoped by the `bid-` prefix and built from host theme tokens so
// the panel follows light/dark and the host's spacing rhythm.
export const STYLE_ID = 'dsh-bi-dashboard-style'

export const CSS = `
.bid-root { display:flex; flex-direction:column; height:100%; min-height:0; color:var(--dsw-alias-label-primary,#0f172a); background:var(--dsw-alias-bg-layer-1,transparent); }
.bid-header { display:flex; align-items:center; gap:8px; padding:10px 14px 8px; border-bottom:1px solid var(--dsw-alias-border-l3,rgba(15,23,42,.12)); }
.bid-tabs { display:flex; gap:4px; overflow-x:auto; overflow-y:hidden; scrollbar-width:thin; flex:1; min-width:0; }
.bid-tab { flex:0 0 auto; max-width:180px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; padding:6px 10px; border-radius:8px; border:1px solid transparent; background:transparent; color:var(--dsw-alias-label-secondary,#64748b); font-size:12px; line-height:18px; cursor:pointer; }
.bid-tab:hover { background:var(--dsw-alias-interactive-bg-hover,rgba(15,23,42,.05)); color:var(--dsw-alias-label-primary,#0f172a); }
.bid-tab[aria-selected="true"] { background:var(--dsw-alias-interactive-bg-hover,rgba(15,23,42,.05)); color:var(--dsw-alias-label-primary,#0f172a); border-color:var(--dsw-alias-border-l3,rgba(15,23,42,.12)); font-weight:600; }
.bid-tab:focus-visible { outline:2px solid var(--dsw-alias-state-business-primary,#3b82f6); outline-offset:1px; }
.bid-actions { display:flex; align-items:center; gap:6px; flex:0 0 auto; }
.bid-btn { display:inline-flex; align-items:center; gap:4px; height:26px; padding:0 8px; border-radius:6px; border:1px solid var(--dsw-alias-border-l3,rgba(15,23,42,.12)); background:transparent; color:var(--dsw-alias-label-secondary,#64748b); font-size:12px; cursor:pointer; }
.bid-btn:hover { background:var(--dsw-alias-interactive-bg-hover,rgba(15,23,42,.05)); color:var(--dsw-alias-label-primary,#0f172a); }
.bid-btn:disabled { opacity:.5; cursor:default; }
.bid-meta { display:flex; align-items:center; gap:8px; padding:6px 14px; font-size:11px; color:var(--dsw-alias-label-tertiary,#94a3b8); border-bottom:1px solid var(--dsw-alias-border-l3,rgba(15,23,42,.12)); }
.bid-badge { padding:1px 6px; border-radius:999px; border:1px solid var(--dsw-alias-border-l3,rgba(15,23,42,.12)); }
.bid-body { flex:1; min-height:0; overflow:auto; padding:12px 14px 24px; }
.bid-grid { display:grid; grid-template-columns:repeat(12,minmax(0,1fr)); gap:12px; }
.bid-card { grid-column:span 6; display:flex; flex-direction:column; min-width:0; padding:10px 12px 8px; border-radius:10px; border:1px solid var(--dsw-alias-border-l3,rgba(15,23,42,.12)); background:var(--dsw-alias-bg-layer-1,#fff); }
.bid-card-head { display:flex; align-items:center; gap:6px; margin-bottom:4px; }
.bid-card-title { flex:1; min-width:0; margin:0; font-size:12px; font-weight:600; line-height:18px; color:var(--dsw-alias-label-primary,#0f172a); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.bid-dot { width:6px; height:6px; border-radius:50%; background:var(--dsw-alias-state-business-primary,#3b82f6); opacity:.55; flex:0 0 auto; }
.bid-canvas { width:100%; }
.bid-empty { display:flex; align-items:center; justify-content:center; min-height:120px; font-size:12px; color:var(--dsw-alias-label-tertiary,#94a3b8); border:1px dashed var(--dsw-alias-border-l3,rgba(15,23,42,.12)); border-radius:8px; }
.bid-table-wrap { overflow:auto; max-height:340px; }
.bid-table { width:100%; border-collapse:collapse; font-size:12px; }
.bid-table th { position:sticky; top:0; text-align:left; font-weight:600; color:var(--dsw-alias-label-secondary,#64748b); background:var(--dsw-alias-bg-layer-1,#fff); border-bottom:1px solid var(--dsw-alias-border-l3,rgba(15,23,42,.12)); padding:4px 8px; }
.bid-table td { padding:4px 8px; border-bottom:1px solid var(--dsw-alias-border-l3,rgba(15,23,42,.06)); color:var(--dsw-alias-label-primary,#0f172a); }
.bid-table td.bid-num { text-align:right; font-variant-numeric:tabular-nums; }
.bid-kpi { display:flex; flex-wrap:wrap; gap:16px; padding:8px 2px 12px; }
.bid-kpi-value { font-size:26px; line-height:32px; font-weight:650; letter-spacing:-.01em; font-variant-numeric:tabular-nums; }
.bid-kpi-label { font-size:11px; color:var(--dsw-alias-label-tertiary,#94a3b8); margin-top:2px; }
.bid-note { font-size:12px; line-height:20px; color:var(--dsw-alias-label-secondary,#64748b); white-space:pre-wrap; }
.bid-empty-state { display:flex; flex-direction:column; align-items:center; justify-content:center; gap:10px; height:100%; padding:32px 24px; text-align:center; }
.bid-empty-title { font-size:14px; font-weight:600; }
.bid-empty-body { max-width:420px; font-size:12px; line-height:20px; color:var(--dsw-alias-label-secondary,#64748b); }
.bid-empty-hint { font-size:11px; color:var(--dsw-alias-label-tertiary,#94a3b8); }
.bid-error { margin:12px 14px; padding:8px 10px; border-radius:8px; font-size:12px; color:#b91c1c; background:rgba(239,68,68,.08); }
`
