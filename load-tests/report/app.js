(function () {
  const D = JSON.parse(document.getElementById('report-data').textContent);
  const app = document.getElementById('app');
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (v) => (v == null ? '-' : v >= 1000 ? (v / 1000).toFixed(2) + ' s' : Math.round(v) + ' ms');
  const pct = (v) => (Math.round(v * 10) / 10).toFixed(1) + '%';
  const PALETTE = ['#2563eb', '#0891b2', '#7c3aed', '#db2777', '#ea580c', '#65a30d', '#0d9488', '#9333ea', '#ca8a04', '#4f46e5', '#be185d', '#0284c7', '#15803d', '#b45309', '#6d28d9', '#0f766e', '#c026d3'];
  const stepColor = (name) => PALETTE[Math.max(0, D.stepOrder.indexOf(name)) % PALETTE.length];

  const passed = D.results.filter((r) => r.ok).length;
  const failed = D.results.length - passed;
  const successRate = D.results.length ? (passed / D.results.length) * 100 : 0;
  const measured = D.steps.filter((s) => s.stat);
  const breaches = measured.filter((s) => s.stat.p95 > D.slaP95Ms);
  const apiCalls = D.api.reduce((n, a) => n + a.stat.count, 0);
  const apiErrors = D.api.reduce((n, a) => n + a.errors, 0);
  const slowest = measured.slice().sort((a, b) => b.stat.p95 - a.stat.p95)[0];
  const verdict = failed > 0 ? { label: 'Failed', cls: 'fail' } : breaches.length > 0 ? { label: 'Degraded', cls: 'warn' } : { label: 'Passed', cls: 'pass' };

  document.title = D.title;
  document.getElementById('report-name').textContent = D.title;
  document.getElementById('report-meta').textContent = new Date(D.startedAt).toLocaleString() + '  |  ' + D.users + ' concurrent users  |  ' + D.wallSeconds.toFixed(1) + ' s wall time';
  const statusEl = document.getElementById('run-status');
  statusEl.textContent = verdict.label;
  statusEl.className = 'badge ' + verdict.cls;

  const kpi = (label, value, sub, cls) => '<div class="card kpi ' + (cls || '') + '"><div class="label">' + label + '</div><div class="value">' + value + '</div><div class="sub">' + (sub || '&nbsp;') + '</div></div>';
  const slaBadge = (s) => (s.stat ? (s.stat.p95 > D.slaP95Ms ? '<span class="badge soft fail">Breach</span>' : '<span class="badge soft pass">Within SLA</span>') : '<span class="badge soft fail">No data</span>');

  function donut() {
    const r = 42, c = 2 * Math.PI * r, total = D.results.length || 1;
    const passLen = (passed / total) * c;
    return '<svg width="120" height="120" viewBox="0 0 120 120"><circle cx="60" cy="60" r="' + r + '" fill="none" stroke="var(--fail)" stroke-width="16"/>' +
      '<circle cx="60" cy="60" r="' + r + '" fill="none" stroke="var(--pass)" stroke-width="16" stroke-dasharray="' + passLen + ' ' + (c - passLen) + '" transform="rotate(-90 60 60)"/>' +
      '<text x="60" y="66" text-anchor="middle" class="donut-label">' + Math.round(successRate) + '%</text></svg>';
  }

  function dashboard() {
    const max = Math.max(D.slaP95Ms * 1.15, ...measured.map((s) => s.stat.p95), 1);
    const rows = D.steps.map((s) => {
      if (!s.stat) return '<div class="hbar-row"><div class="name" title="' + esc(s.name) + '">' + esc(s.name) + '</div><div class="muted">no successful samples</div><div class="hbar-val">' + s.errors + ' errors</div></div>';
      return '<div class="hbar-row"><div class="name" title="' + esc(s.name) + '">' + esc(s.name) + '</div><div class="track">' +
        '<div class="p95 ' + (s.stat.p95 > D.slaP95Ms ? 'over' : '') + '" style="width:' + (s.stat.p95 / max) * 100 + '%"></div>' +
        '<div class="avg" style="width:' + (s.stat.avg / max) * 100 + '%"></div>' +
        '<div class="sla" style="left:' + (D.slaP95Ms / max) * 100 + '%"></div></div>' +
        '<div class="hbar-val">avg ' + fmt(s.stat.avg) + ' &middot; p95 ' + fmt(s.stat.p95) + '</div></div>';
    }).join('');
    const top = measured.slice().sort((a, b) => b.stat.p95 - a.stat.p95).slice(0, 5).map((s) =>
      '<tr><td>' + esc(s.name) + '</td><td class="num">' + fmt(s.stat.p95) + '</td><td>' + slaBadge(s) + '</td></tr>').join('');
    const failures = D.results.filter((r) => !r.ok);
    const errSteps = D.steps.filter((s) => s.errors > 0);
    return '<div class="grid kpis">' +
      kpi('Concurrent users', D.users, 'virtual users') +
      kpi('Completed', passed + ' / ' + D.results.length, failed + ' failed', failed ? 'fail' : 'pass') +
      kpi('Success rate', pct(successRate), '', failed ? 'fail' : 'pass') +
      kpi('Wall time', D.wallSeconds.toFixed(1) + ' s', 'start to last user') +
      kpi('Slowest step (p95)', slowest ? fmt(slowest.stat.p95) : '-', slowest ? esc(slowest.name) : '', slowest && slowest.stat.p95 > D.slaP95Ms ? 'warn' : '') +
      kpi('SLA breaches', breaches.length, 'p95 &gt; ' + fmt(D.slaP95Ms), breaches.length ? 'warn' : 'pass') +
      kpi('API calls', apiCalls, 'XHR / fetch') +
      kpi('API HTTP errors', apiErrors, 'status &ge; 400', apiErrors ? 'fail' : 'pass') + '</div>' +
      '<div class="grid cols-2"><div class="card"><h2>User outcome</h2><div class="chart-wrap">' + donut() +
      '<ul class="legend"><li><span class="dot" style="background:var(--pass)"></span>Completed: <b>' + passed + '</b></li>' +
      '<li><span class="dot" style="background:var(--fail)"></span>Failed: <b>' + failed + '</b></li></ul></div></div>' +
      '<div class="card"><h2>Top 5 slowest steps</h2><table><thead><tr><th>Step</th><th class="num">p95</th><th>SLA</th></tr></thead><tbody>' + (top || '<tr><td colspan="3" class="empty">No data</td></tr>') + '</tbody></table></div></div>' +
      '<div class="card"><h2>Response time by step</h2><div class="key"><span><i style="background:var(--accent)"></i>Average</span><span><i style="background:rgba(37,99,235,.28)"></i>p95</span><span><i style="background:rgba(220,38,38,.3)"></i>p95 over SLA</span><span><i style="border-left:2px dashed var(--fail);height:10px;width:0"></i>SLA ' + fmt(D.slaP95Ms) + '</span></div>' + rows + '</div>' +
      (failures.length ? '<div class="card"><h2>Failures</h2><table><thead><tr><th>User</th><th>Workgroup</th><th>Failed step</th><th>Error</th></tr></thead><tbody>' +
        failures.map((r) => '<tr><td>' + r.user + '</td><td>' + esc(r.workgroup) + '</td><td>' + esc(r.failedStep || '-') + '</td><td class="errtext">' + esc(r.error) + '</td></tr>').join('') + '</tbody></table></div>' : '') +
      (errSteps.length ? '<div class="card"><h2>Errors by step</h2><table><thead><tr><th>Step</th><th class="num">Errors</th></tr></thead><tbody>' +
        errSteps.map((s) => '<tr><td>' + esc(s.name) + '</td><td class="num">' + s.errors + '</td></tr>').join('') + '</tbody></table></div>' : '');
  }

  const COLS = [['name', 'Name'], ['count', 'Samples'], ['errors', 'Errors'], ['min', 'Min'], ['avg', 'Avg'], ['p50', 'p50'], ['p90', 'p90'], ['p95', 'p95'], ['max', 'Max']];
  const val = (row, key) => (key === 'name' ? row.name : key === 'errors' ? row.errors : row.stat ? row.stat[key] : -1);

  function statsTable(rows, withSla, withFilter, state) {
    const maxAll = Math.max(1, ...rows.filter((r) => r.stat).map((r) => r.stat.max));
    let data = rows.filter((r) => !state.q || r.name.toLowerCase().includes(state.q));
    if (state.key) data = data.slice().sort((a, b) => { const x = val(a, state.key), y = val(b, state.key); return (x < y ? -1 : x > y ? 1 : 0) * state.dir; });
    const pos = (v) => (v / maxAll) * 100;
    const body = data.map((r) => {
      const s = r.stat;
      const dist = s ? '<div class="dist"><div class="range" style="left:' + pos(s.min) + '%;width:' + Math.max(0.5, pos(s.max) - pos(s.min)) + '%"></div><div class="body" style="left:' + pos(s.p50) + '%;width:' + Math.max(0.5, pos(s.p95) - pos(s.p50)) + '%"></div><div class="mark" style="left:' + pos(s.avg) + '%" title="avg"></div></div>' : '';
      return '<tr><td>' + esc(r.name) + '</td><td class="num">' + (s ? s.count : 0) + '</td><td class="num">' + (r.errors ? '<span class="badge soft fail">' + r.errors + '</span>' : '0') + '</td>' +
        ['min', 'avg', 'p50', 'p90', 'p95', 'max'].map((k) => '<td class="num">' + (s ? fmt(s[k]) : '-') + '</td>').join('') +
        '<td>' + dist + '</td>' + (withSla ? '<td>' + slaBadge(r) + '</td>' : '') + '</tr>';
    }).join('');
    const head = COLS.map(([k, label]) => '<th class="sortable ' + (k === 'name' ? '' : 'num') + '" data-key="' + k + '">' + label + (state.key === k ? (state.dir > 0 ? ' &#9650;' : ' &#9660;') : '') + '</th>').join('') + '<th title="min-max range, p50-p95 body, avg marker">Distribution</th>' + (withSla ? '<th>p95 SLA</th>' : '');
    return (withFilter ? '<div class="toolbar"><input type="search" id="q" placeholder="Filter by name" value="' + esc(state.q) + '"></div>' : '') +
      '<div class="scroll"><table><thead><tr>' + head + '</tr></thead><tbody>' + (body || '<tr><td colspan="12" class="empty">No data</td></tr>') + '</tbody></table></div>';
  }

  function sortableView(title, rows, withSla, withFilter, state, rerender) {
    app.innerHTML = '<div class="card"><h2>' + title + '</h2>' + statsTable(rows, withSla, withFilter, state) + '</div>';
    app.querySelectorAll('th.sortable').forEach((th) => th.addEventListener('click', () => {
      const k = th.dataset.key;
      state.dir = state.key === k ? -state.dir : k === 'name' ? 1 : -1;
      state.key = k;
      rerender();
    }));
    const q = document.getElementById('q');
    if (q) q.addEventListener('input', () => { state.q = q.value.toLowerCase(); rerender(); const n = document.getElementById('q'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); });
  }

  const stepState = { key: '', dir: 1, q: '' };
  const apiState = { key: 'p95', dir: -1, q: '' };
  const stepsView = () => sortableView('UI step response times <span class="muted">(user-perceived, ms; click a column to sort)</span>', D.steps, true, false, stepState, stepsView);
  const apiView = () => sortableView('API call response times <span class="muted">(XHR / fetch, request start to response end)</span>', D.api, false, true, apiState, apiView);

  const usersState = { filter: 'all' };
  function usersView() {
    const sample = {};
    D.samples.forEach((s) => { sample[s.user + '|' + s.step] = s; });
    const steps = D.stepOrder;
    const rows = D.results.filter((r) => usersState.filter === 'all' || (usersState.filter === 'ok') === r.ok).map((r) => {
      const cells = steps.map((st) => {
        const s = sample[r.user + '|' + st];
        if (!s) return '<td class="num">-</td>';
        if (!s.ok) return '<td class="num cellfail" title="' + esc(s.error) + '">FAIL ' + fmt(s.durationMs) + '</td>';
        const ratio = s.durationMs / D.slaP95Ms;
        return '<td class="num heat' + (ratio < 0.5 ? 0 : ratio < 1 ? 1 : 2) + '">' + fmt(s.durationMs) + '</td>';
      }).join('');
      return '<tr><td>' + r.user + '</td><td>' + esc(r.workgroup) + '</td><td>' + (r.ok ? '<span class="badge soft pass">Completed</span>' : '<span class="badge soft fail">Failed</span>') + '</td><td class="num">' + fmt(r.totalMs) + '</td>' + cells + '</tr>';
    }).join('');
    app.innerHTML = '<div class="card"><h2>Virtual users</h2><div class="toolbar"><select id="uf"><option value="all">All users</option><option value="ok">Completed</option><option value="bad">Failed</option></select>' +
      '<span class="muted">Cell colour: green &lt; 50% of the p95 SLA, amber &lt; 100%, red &ge; SLA. Hover FAIL cells for the error.</span></div>' +
      '<div class="scroll"><table><thead><tr><th>#</th><th>Workgroup</th><th>Status</th><th class="num">Active time</th>' + steps.map((st) => '<th class="num" title="' + esc(st) + '">' + esc(st) + '</th>').join('') + '</tr></thead><tbody>' +
      (rows || '<tr><td colspan="' + (steps.length + 4) + '" class="empty">No users</td></tr>') + '</tbody></table></div></div>';
    const sel = document.getElementById('uf');
    sel.value = usersState.filter;
    sel.addEventListener('change', () => { usersState.filter = sel.value; usersView(); });
  }

  function timelineView() {
    const endMs = Math.max(D.wallSeconds * 1000, ...D.samples.map((s) => s.startMs + s.durationMs), 1);
    const W = 1100, L = 56, R = 16, T = 24, rowH = 20, users = D.users;
    const H = T + users * rowH + 24;
    const x = (ms) => L + (ms / endMs) * (W - L - R);
    const nice = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600];
    const stepSec = nice.find((n) => endMs / 1000 / n <= 12) || 600;
    let svg = '<svg class="gantt" viewBox="0 0 ' + W + ' ' + H + '" width="100%">';
    for (let t = 0; t <= endMs / 1000; t += stepSec) {
      svg += '<line class="grid-line" x1="' + x(t * 1000) + '" x2="' + x(t * 1000) + '" y1="' + (T - 6) + '" y2="' + (H - 20) + '"/><text x="' + x(t * 1000) + '" y="' + (T - 10) + '" text-anchor="middle">' + t + 's</text>';
    }
    for (let u = 1; u <= users; u++) {
      const y = T + (u - 1) * rowH;
      svg += '<text x="' + (L - 8) + '" y="' + (y + 13) + '" text-anchor="end">User ' + u + '</text>';
    }
    D.samples.forEach((s) => {
      const y = T + (s.user - 1) * rowH + 2;
      const w = Math.max(1.5, x(s.startMs + s.durationMs) - x(s.startMs));
      svg += '<rect x="' + x(s.startMs) + '" y="' + y + '" width="' + w + '" height="' + (rowH - 4) + '" rx="2" fill="' + (s.ok ? stepColor(s.step) : 'var(--fail)') + '"' + (s.ok ? '' : ' stroke="#000" stroke-width="1"') + '><title>User ' + s.user + ' - ' + esc(s.step) + ': ' + fmt(s.durationMs) + (s.ok ? '' : ' (FAILED)') + '</title></rect>';
    });
    svg += '</svg>';
    const legend = '<div class="swatches">' + D.stepOrder.map((n) => '<span><i style="background:' + stepColor(n) + '"></i>' + esc(n) + '</span>').join('') + '<span><i style="background:var(--fail)"></i>Failed step</span></div>';
    app.innerHTML = '<div class="card"><h2>Concurrency timeline <span class="muted">(gaps are users waiting at synchronisation points: ' + esc(D.barrierPoints.join(', ')) + ')</span></h2>' + svg + legend + '</div>';
  }

  const trendState = { step: '__wall' };
  function trendView() {
    const current = { generatedAt: D.generatedAt, users: D.users, successRate, wallSeconds: D.wallSeconds, breaches: breaches.length, steps: {} };
    D.steps.forEach((s) => { if (s.stat) current.steps[s.name] = { avg: s.stat.avg, p95: s.stat.p95 }; });
    const runs = D.history.concat([current]);
    const names = D.stepOrder.filter((n) => runs.some((r) => r.steps && r.steps[n]));
    const pick = (r) => (trendState.step === '__wall' ? { avg: r.wallSeconds * 1000, p95: r.wallSeconds * 1000 } : r.steps && r.steps[trendState.step]);
    const pts = runs.map((r, i) => ({ i, r, v: pick(r) })).filter((p) => p.v);
    let chart = '<div class="empty">At least two runs are required to draw a trend. Results from earlier runs in load-results/ are picked up automatically.</div>';
    if (pts.length >= 2) {
      const W = 900, H = 260, L = 60, R = 20, T = 16, B = 40;
      const maxV = Math.max(...pts.map((p) => Math.max(p.v.avg, p.v.p95))) * 1.1 || 1;
      const x = (i) => L + (i / (pts.length - 1)) * (W - L - R);
      const y = (v) => T + (1 - v / maxV) * (H - T - B);
      const line = (key, color) => '<polyline fill="none" stroke="' + color + '" stroke-width="2" points="' + pts.map((p, i) => x(i) + ',' + y(p.v[key])).join(' ') + '"/>' +
        pts.map((p, i) => '<circle cx="' + x(i) + '" cy="' + y(p.v[key]) + '" r="3.5" fill="' + color + '"><title>' + new Date(p.r.generatedAt).toLocaleString() + ' ' + key + ': ' + fmt(p.v[key]) + '</title></circle>').join('');
      let grid = '';
      for (let g = 0; g <= 4; g++) { const v = (maxV / 4) * g; grid += '<line class="grid-line" stroke="var(--border)" x1="' + L + '" x2="' + (W - R) + '" y1="' + y(v) + '" y2="' + y(v) + '"/><text x="' + (L - 6) + '" y="' + (y(v) + 3) + '" text-anchor="end">' + fmt(v) + '</text>'; }
      const labels = pts.map((p, i) => '<text x="' + x(i) + '" y="' + (H - 14) + '" text-anchor="middle">' + new Date(p.r.generatedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) + ' ' + new Date(p.r.generatedAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }) + '</text>').join('');
      chart = '<svg class="line-chart" viewBox="0 0 ' + W + ' ' + H + '" width="100%">' + grid + line('p95', 'var(--fail)') + line('avg', 'var(--accent)') + labels + '</svg>' +
        '<div class="key"><span><i style="background:var(--accent)"></i>Average</span><span><i style="background:var(--fail)"></i>p95</span></div>';
    }
    const table = '<table><thead><tr><th>Run</th><th class="num">Users</th><th class="num">Success rate</th><th class="num">Wall time</th><th class="num">SLA breaches</th></tr></thead><tbody>' +
      runs.slice().reverse().map((r, i) => '<tr><td>' + new Date(r.generatedAt).toLocaleString() + (i === 0 ? ' <span class="badge soft pass">This run</span>' : '') + '</td><td class="num">' + r.users + '</td><td class="num">' + pct(r.successRate) + '</td><td class="num">' + r.wallSeconds.toFixed(1) + ' s</td><td class="num">' + r.breaches + '</td></tr>').join('') + '</tbody></table>';
    app.innerHTML = '<div class="card"><h2>Trend across runs</h2><div class="toolbar"><select id="ts"><option value="__wall">Wall time</option>' + names.map((n) => '<option value="' + esc(n) + '">' + esc(n) + '</option>').join('') + '</select></div>' + chart + '</div><div class="card"><h2>Run history</h2>' + table + '</div>';
    const sel = document.getElementById('ts');
    sel.value = trendState.step;
    sel.addEventListener('change', () => { trendState.step = sel.value; trendView(); });
  }

  function environmentView() {
    const env = Object.entries(D.environment).map(([k, v]) => '<tr><td>' + esc(k) + '</td><td>' + esc(v) + '</td></tr>').join('');
    const scenario = D.stepOrder.map((n, i) => '<tr><td>' + (i + 1) + '</td><td>' + esc(n) + '</td><td>' + (D.barrierPoints.includes(n) ? '<span class="badge soft warn">All users sync before this step</span>' : '') + '</td></tr>').join('');
    app.innerHTML = '<div class="card"><h2>Test environment</h2><table class="kv"><tbody>' + env + '</tbody></table></div>' +
      '<div class="card"><h2>Scenario</h2><table><thead><tr><th>#</th><th>Measured step</th><th>Synchronisation</th></tr></thead><tbody>' + scenario + '</tbody></table></div>';
  }

  const views = { dashboard, steps: stepsView, api: apiView, users: usersView, timeline: timelineView, trend: trendView, environment: environmentView };
  function route() {
    const name = (location.hash || '#dashboard').slice(1);
    const view = views[name] ? name : 'dashboard';
    document.querySelectorAll('.sidebar nav a').forEach((a) => a.classList.toggle('active', a.dataset.view === view));
    if (view === 'dashboard') app.innerHTML = dashboard(); else views[view]();
    window.scrollTo(0, 0);
  }

  const themeBtn = document.getElementById('theme-toggle');
  if (localStorage.getItem('load-report-theme') === 'dark') document.body.classList.add('dark');
  themeBtn.addEventListener('click', () => {
    document.body.classList.toggle('dark');
    localStorage.setItem('load-report-theme', document.body.classList.contains('dark') ? 'dark' : 'light');
  });
  document.getElementById('print-btn').addEventListener('click', () => window.print());
  window.addEventListener('hashchange', route);
  route();
})();
