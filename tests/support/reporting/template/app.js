(function () {
  'use strict';

  const data = JSON.parse(document.getElementById('report-data').textContent);
  const app = document.getElementById('app');
  const STATUSES = ['passed', 'failed', 'flaky', 'skipped'];
  const COLORS = { passed: '#16a34a', failed: '#dc2626', flaky: '#d97706', skipped: '#6b7280' };
  const state = { status: 'all', project: 'all', search: '', selected: null, attempt: null, showApi: false };

  // ---------- helpers ----------
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const isUrl = (v) => /^https?:\/\/\S+$/i.test(String(v || '').trim());
  const linkify = (v) => (isUrl(v) ? `<a href="${esc(v)}" target="_blank" rel="noopener noreferrer">${esc(v)}</a>` : esc(v));
  const fmtDate = (ms) => (ms ? new Date(ms).toLocaleString() : '-');
  const fmtTime = (ms) => new Date(ms).toLocaleTimeString();
  function fmtDur(ms) {
    if (ms == null) return '-';
    if (ms < 1000) return `${Math.round(ms)}ms`;
    const s = Math.floor(ms / 1000), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    return h ? `${h}h ${m}m ${sec}s` : m ? `${m}m ${sec}s` : `${(ms / 1000).toFixed(1)}s`;
  }
  const badge = (status) => `<span class="badge bg-${esc(status)}">${esc(status)}</span>`;
  const STEP_LABEL = { passed: 'PASS', failed: 'FAIL', skipped: 'SKIP' };
  const stepBadge = (s) => (s.handled ? '<span class="badge bg-warning step-badge" title="Failure was caught or retried and did not fail the test">RETRY</span>' : `<span class="badge bg-${s.status} step-badge">${STEP_LABEL[s.status]}</span>`);
  const tcName = (t) => `${t.testCaseId ? `<span class="tc-id">${esc(t.testCaseId)}</span> ` : ''}${esc(t.title)}`;
  const statusIcon = (status) => `<span class="status-ico bg-${esc(status)}">${status === 'passed' || status === 'pass' ? '&#10003;' : status === 'failed' || status === 'fail' ? '&#10007;' : status === 'skipped' ? '&#8211;' : '!'}</span>`;
  const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : 0);
  function counts(tests) {
    const c = { total: tests.length, passed: 0, failed: 0, flaky: 0, skipped: 0 };
    tests.forEach((t) => c[t.status]++);
    return c;
  }
  function stackBar(c) {
    return `<div class="bar">${STATUSES.map((s) => (c[s] ? `<span class="bg-${s}" style="width:${(c[s] / c.total) * 100}%" title="${s}: ${c[s]}"></span>` : '')).join('')}</div>`;
  }
  function donut(segments, label) {
    const total = segments.reduce((a, s) => a + s.value, 0);
    const r = 52, C = 2 * Math.PI * r;
    let offset = 0;
    const arcs = total
      ? segments.filter((s) => s.value).map((s) => {
          const len = (s.value / total) * C;
          const arc = `<circle r="${r}" cx="70" cy="70" fill="none" stroke="${s.color}" stroke-width="18" stroke-dasharray="${len} ${C - len}" stroke-dashoffset="${-offset}" transform="rotate(-90 70 70)"><title>${esc(s.label)}: ${s.value}</title></circle>`;
          offset += len;
          return arc;
        }).join('')
      : `<circle r="${r}" cx="70" cy="70" fill="none" stroke="var(--border)" stroke-width="18"/>`;
    return `<div class="chart-wrap"><svg width="140" height="140" viewBox="0 0 140 140">${arcs}
      <text x="70" y="66" text-anchor="middle" font-size="22" font-weight="600" fill="currentColor">${total}</text>
      <text x="70" y="86" text-anchor="middle" font-size="11" fill="var(--muted)">${esc(label)}</text></svg>
      <ul class="legend">${segments.map((s) => `<li><span class="dot" style="background:${s.color}"></span>${esc(s.label)} <b>${s.value}</b> <span class="muted">${pct(s.value, total)}%</span></li>`).join('')}</ul></div>`;
  }
  function flattenSteps(steps, out = []) {
    steps.forEach((s) => { out.push(s); flattenSteps(s.steps, out); });
    return out;
  }
  const firstError = (t) => {
    for (let i = t.attempts.length - 1; i >= 0; i--) if (t.attempts[i].errors.length) return t.attempts[i].errors[0];
    return null;
  };
  const go = (hash) => { location.hash = hash; };

  // ---------- header ----------
  document.getElementById('report-name').textContent = data.reportName;
  document.getElementById('report-meta').textContent = `${data.title} · ${fmtDate(data.start)} · ${fmtDur(data.duration)}`;
  const runStatus = document.getElementById('run-status');
  runStatus.textContent = data.status;
  runStatus.className = `badge bg-${data.status === 'passed' ? 'passed' : 'failed'}`;
  const themeKey = 'extent-report-theme';
  if (localStorage.getItem(themeKey) === 'dark') document.body.classList.add('dark');
  document.getElementById('theme-toggle').onclick = () => {
    document.body.classList.toggle('dark');
    localStorage.setItem(themeKey, document.body.classList.contains('dark') ? 'dark' : 'light');
  };
  const lightbox = document.getElementById('lightbox');
  lightbox.onclick = () => { lightbox.hidden = true; };
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') lightbox.hidden = true; });

  // ---------- dashboard ----------
  function renderDashboard() {
    const c = counts(data.tests);
    const sum = (k) => data.tests.reduce((a, t) => a + ((t.stats && t.stats[k]) || 0), 0);
    const logs = data.tests.flatMap((t) => t.attempts.flatMap((a) => a.logs.concat(flattenSteps(a.steps).flatMap((s) => s.logs))));
    const logCount = (lvl) => logs.filter((l) => l.level === lvl).length;
    const end = data.start + data.duration;
    const byProject = groupBy((t) => [t.project || 'default']);
    const failures = data.tests.filter((t) => t.status === 'failed' || t.status === 'flaky');
    const slowest = [...data.tests].sort((a, b) => b.duration - a.duration).slice(0, 8);
    const mood = c.failed ? { face: '\u{1F622}', title: 'Some tests failed' }
      : c.flaky || c.skipped || !c.total ? { face: '\u{1F610}', title: c.flaky ? 'Some tests were flaky' : 'Some tests were skipped' }
      : { face: '\u{1F60A}', title: 'All tests passed' };
    const passRate = pct(c.passed + c.flaky, c.total - c.skipped);
    const jiraByTest = data.tests
      .map((t) => ({ t, rows: [...new Map(t.attempts.flatMap((a) => a.attachments.flatMap((x) => x.jiraLinks || [])).map((r) => [r.task + r.href, r])).values()] }))
      .filter((x) => x.rows.length);

    app.innerHTML = `
      <div class="grid kpis">
        <div class="card kpi total"><div class="value">${c.total}</div><div class="label">Total Tests</div></div>
        <div class="card kpi pass"><div class="value">${c.passed}</div><div class="label">Passed</div></div>
        <div class="card kpi fail"><div class="value">${c.failed}</div><div class="label">Failed</div></div>
        <div class="card kpi flaky"><div class="value">${c.flaky}</div><div class="label">Flaky (passed on retry)</div></div>
        <div class="card kpi skip"><div class="value">${c.skipped}</div><div class="label">Skipped</div></div>
        <div class="card kpi rate"><div class="value">${passRate}% <span style="font-size:22px">${passRate === 100 ? '\u{1F44D}' : '\u{1F44E}'}</span></div><div class="label">Pass Rate</div></div>
        <div class="card kpi time"><div class="value">${fmtDur(data.duration)} <span style="font-size:22px">&#9201;&#65039;</span></div><div class="label">Duration</div></div>
      </div>
      <div class="grid cols-4">
        <div class="card"><h2>Tests<span title="${mood.title}" style="font-size:26px;vertical-align:middle;margin-left:2px">${mood.face}</span></h2>${donut(STATUSES.map((s) => ({ label: s, value: c[s], color: COLORS[s] })), 'tests')}</div>
        <div class="card"><h2>Test Steps<svg width="26" height="26" viewBox="0 0 24 24" style="vertical-align:middle;margin-left:2px" aria-label="stairs"><path d="M2 21v-4h5v-4h5V9h5V5h5v16z" fill="#2563eb"/></svg></h2>${donut([
          { label: 'pass', value: sum('stepsPassed'), color: COLORS.passed },
          { label: 'fail', value: sum('stepsFailed'), color: COLORS.failed },
          { label: 'skip', value: sum('stepsSkipped'), color: COLORS.skipped },
        ], 'steps')}</div>
        <div class="card"><h2>Assertions<span title="Assertions" style="font-size:26px;vertical-align:middle;margin-left:2px">&#9989;</span></h2>${donut([
          { label: 'pass', value: sum('assertionsPassed'), color: COLORS.passed },
          { label: 'fail', value: sum('assertionsFailed'), color: COLORS.failed },
        ], 'assertions')}</div>
        <div class="card"><h2>Log Events<span title="Log Events" style="font-size:26px;vertical-align:middle;margin-left:2px">&#128221;</span></h2>${donut([
          { label: 'info', value: logCount('info'), color: '#2563eb' },
          { label: 'pass', value: logCount('pass'), color: COLORS.passed },
          { label: 'warning', value: logCount('warning'), color: COLORS.flaky },
          { label: 'fail / error', value: logCount('fail') + logCount('error'), color: COLORS.failed },
        ], 'events')}</div>
      </div>
      <div class="card" style="margin-bottom:16px">      <h2>Test Table</h2><table class="grid-lines"><tr><th style="width:48px">No.</th><th>Test</th><th>Browser</th><th>Status</th><th class="num">Duration</th></tr>
        ${slowest.map((t, i) => `<tr class="clickable" data-test="${t.id}"><td>${i + 1}</td><td>${esc(t.title)}</td><td>${esc(t.project)}</td><td>${badge(t.status)}</td><td class="num">${fmtDur(t.duration)}</td></tr>`).join('')}</table></div>
      <div class="grid cols-2">
        <div class="card"><h2>Environment / System Info</h2><table class="grid-lines env-compact">${Object.entries(data.environment).map(([k, v]) => `<tr><th>${esc(k)}</th><td>${linkify(v)}</td></tr>`).join('')}</table></div>
        <div class="card"><h2>Run Timeline</h2><table class="grid-lines">
          <tr><th>Started</th><td>${fmtDate(data.start)}</td></tr>
          <tr><th>Ended</th><td>${fmtDate(end)}</td></tr>
          <tr><th>Duration</th><td>${fmtDur(data.duration)}</td></tr>
          <tr><th>Retries used</th><td>${data.tests.reduce((a, t) => a + Math.max(0, t.attempts.length - 1), 0)}</td></tr>
          <tr><th>Overall status</th><td>${badge(data.status === 'passed' ? 'passed' : 'failed')}</td></tr>
        </table></div>
      </div>
      <div class="grid cols-2">
        <div class="card"><h2>Browsers / Projects</h2>${summaryTable(byProject, 'devices')}</div>
        <div class="card"><h2>Failed &amp; Flaky Tests</h2>${failures.length ? `<table class="grid-lines"><tr><th>Test</th><th>Error</th><th>Status</th></tr>${failures.map((t) => {
          const e = firstError(t);
          return `<tr class="clickable" data-test="${t.id}"><td>${esc(t.title)}<div class="muted">${esc(t.project)}</div></td><td class="muted">${esc(e ? e.message.split('\n')[0].slice(0, 140) : '')}</td><td>${badge(t.status)}</td></tr>`;
        }).join('')}</table>` : '<div class="empty">No failures &#127881;</div>'}</div>
      </div>
      <div class="card" style="margin-bottom:16px"><h2>Test Case Summary</h2><table class="grid-lines"><tr><th>Test Case</th><th>Description</th><th>Browser</th><th class="num">Steps</th><th class="num">Assertions</th><th>Execution Message</th><th>Trace</th><th>Status</th></tr>
        ${data.tests.map((t) => `<tr class="clickable" data-test="${t.id}"><td><b>${tcName(t)}</b></td><td class="muted">${esc(t.description || '-')}</td><td>${esc(t.project)}</td>
          <td class="num">${statsCell(t.stats, 'steps')}</td><td class="num">${statsCell(t.stats, 'assertions')}</td><td class="exec-msg-cell">${esc(t.executionMessage)}</td><td>${traceLink(t)}</td><td>${badge(t.status)}</td></tr>`).join('')}</table></div>
      <div class="card"><h2>Jira Links</h2>${jiraByTest.length ? jiraByTest.map(({ t, rows }) => `<h3>${esc(tcName(t))}</h3>${jiraTable(rows)}`).join('') : '<div class="empty">No Jira links were captured</div>'}</div>`;
    bindTestLinks();
  }

  function traceLink(t) {
    const links = t.attempts.flatMap((a, i) => a.attachments.filter((x) => x.name === 'trace' && x.path)
      .map((x) => `<a href="${esc(x.path)}" download onclick="event.stopPropagation()">${i === 0 ? 'run 1' : `retry ${i}`}</a>`));
    return links.length ? links.join(' · ') : '<span class="muted">-</span>';
  }

  function statsCell(s, kind) {
    if (!s) return '-';
    if (kind === 'steps') return `<span class="c-pass">${s.stepsPassed}</span> / <span class="c-fail">${s.stepsFailed}</span> / <span class="c-skip">${s.stepsSkipped}</span>`;
    return `<span class="c-pass">${s.assertionsPassed}</span> / <span class="c-fail">${s.assertionsFailed}</span>`;
  }

  function groupBy(keyFn) {
    const map = new Map();
    data.tests.forEach((t) => keyFn(t).forEach((k) => {
      if (!map.has(k)) map.set(k, []);
      map.get(k).push(t);
    }));
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }

  function summaryTable(groups, view) {
    if (!groups.length) return '<div class="empty">No data</div>';
    return `<table class="grid-lines"><tr><th>Name</th><th class="num">Total</th><th class="num">Passed</th><th class="num">Failed</th><th class="num">Flaky</th><th class="num">Skipped</th><th class="num">Pass %</th><th></th></tr>
      ${groups.map(([name, tests]) => {
        const c = counts(tests);
        return `<tr class="clickable" data-group="${esc(view)}:${esc(name)}"><td><b>${esc(name)}</b></td><td class="num">${c.total}</td><td class="num">${c.passed}</td><td class="num">${c.failed}</td><td class="num">${c.flaky}</td><td class="num">${c.skipped}</td><td class="num">${pct(c.passed + c.flaky, c.total - c.skipped)}%</td><td>${stackBar(c)}</td></tr>`;
      }).join('')}</table>`;
  }

  // ---------- grouped views ----------
  function renderGroupView(title, groups, view, emptyHint) {
    const [, selected] = decodeURIComponent(location.hash.slice(1)).split('/');
    const active = groups.find(([name]) => name === selected) || null;
    app.innerHTML = `<div class="card"><h2>${esc(title)}</h2>${groups.length ? summaryTable(groups, view) : `<div class="empty">${emptyHint}</div>`}</div>
      ${active ? `<div class="card" style="margin-top:16px"><h2>${esc(active[0])}</h2>${testTable(active[1])}</div>` : ''}`;
    app.querySelectorAll('[data-group]').forEach((row) => {
      row.onclick = () => go(`${view}/${encodeURIComponent(row.dataset.group.split(':').slice(1).join(':'))}`);
    });
    bindTestLinks();
  }

  function testTable(tests) {
    return `<table><tr><th>Test</th><th>Browser</th><th>Started</th><th class="num">Duration</th><th>Status</th></tr>
      ${tests.map((t) => `<tr class="clickable" data-test="${t.id}"><td>${tcName(t)}<div class="muted">${esc(t.file)}:${t.line}</div></td><td>${esc(t.project)}</td><td>${fmtDate(t.start)}</td><td class="num">${fmtDur(t.duration)}</td><td>${badge(t.status)}</td></tr>`).join('')}</table>`;
  }

  function renderExceptions() {
    const groups = new Map();
    data.tests.forEach((t) => t.attempts.forEach((a, i) => a.errors.forEach((e) => {
      const key = e.message.split('\n')[0].replace(/\d{3,}/g, 'N').slice(0, 200);
      if (!groups.has(key)) groups.set(key, { error: e, items: [] });
      groups.get(key).items.push({ test: t, attempt: i });
    })));
    const list = [...groups.entries()].sort((a, b) => b[1].items.length - a[1].items.length);
    app.innerHTML = `<div class="card"><h2>Exceptions (${list.length} unique)</h2>${list.length ? list.map(([key, g]) => `
      <div class="error"><b>${esc(key)}</b> <span class="chip">${g.items.length} occurrence(s)</span>
      <details><summary class="muted">Details</summary><pre>${esc(g.error.message)}${g.error.stack ? `\n\n${esc(g.error.stack)}` : ''}</pre></details>
      <div style="margin-top:6px">${g.items.map((it) => `<a href="#tests/${it.test.id}" class="chip">${esc(it.test.title)} · ${esc(it.test.project)} · ${it.attempt ? `retry ${it.attempt}` : 'run 1'}</a>`).join('')}</div></div>`).join('') : '<div class="empty">No exceptions recorded</div>'}</div>`;
  }

  function renderEnvironment() {
    app.innerHTML = `<div class="card"><h2>Environment / System Info</h2><table>${Object.entries(data.environment).map(([k, v]) => `<tr><th style="width:240px">${esc(k)}</th><td>${linkify(v)}</td></tr>`).join('')}</table>
      <p class="muted">Add rows via the reporter <code>environment</code> option or <code>REPORT_ENV_&lt;NAME&gt;</code> environment variables.</p></div>`;
  }

  // ---------- tests view ----------
  function filteredTests() {
    const q = state.search.toLowerCase();
    return data.tests.filter((t) =>
      (state.status === 'all' || t.status === state.status) &&
      (state.project === 'all' || t.project === state.project) &&
      (!q || [t.fullTitle, t.file, t.testCaseId, t.description, ...t.tags, ...t.authors].join(' ').toLowerCase().includes(q)));
  }

  function renderTests(id) {
    if (id) state.selected = id;
    const projects = [...new Set(data.tests.map((t) => t.project))].filter(Boolean);
    const c = counts(data.tests);
    app.innerHTML = `<div class="split">
      <div class="card list-panel">
        <div class="filters">
          <input type="search" id="search" placeholder="Search test case ID, name, description, tags..." value="${esc(state.search)}">
          ${['all', ...STATUSES].map((s) => `<button class="btn ${state.status === s ? 'active' : ''}" data-status="${s}">${s} ${s === 'all' ? c.total : c[s]}</button>`).join('')}
          ${projects.length > 1 ? `<select id="project"><option value="all">All browsers</option>${projects.map((p) => `<option ${state.project === p ? 'selected' : ''}>${esc(p)}</option>`).join('')}</select>` : ''}
        </div>
        <div class="test-list" id="test-list"></div>
      </div>
      <div class="card detail-panel" id="detail"></div>
    </div>`;
    app.querySelector('#search').oninput = (e) => { state.search = e.target.value; renderList(); };
    app.querySelectorAll('[data-status]').forEach((b) => (b.onclick = () => {
      state.status = b.dataset.status;
      app.querySelectorAll('[data-status]').forEach((x) => x.classList.toggle('active', x === b));
      renderList();
    }));
    const projectSelect = app.querySelector('#project');
    if (projectSelect) projectSelect.onchange = (e) => { state.project = e.target.value; renderList(); };
    renderList();
    renderDetail();
  }

  function renderList() {
    const tests = filteredTests();
    const list = document.getElementById('test-list');
    list.innerHTML = tests.length ? tests.map((t) => `
      <div class="test-item ${t.id === state.selected ? 'selected' : ''}" data-id="${t.id}" style="border-left-color:${t.id === state.selected ? '' : COLORS[t.status]}">
        <div class="t">${tcName(t)}</div>
        <div class="m"><span>${esc(t.project)} · ${fmtTime(t.start)}</span><span>${fmtDur(t.duration)} ${badge(t.status)}</span></div>
      </div>`).join('') : '<div class="empty">No tests match the filters</div>';
    list.querySelectorAll('.test-item').forEach((el) => (el.onclick = () => go(`tests/${el.dataset.id}`)));
  }

  function renderDetail() {
    const panel = document.getElementById('detail');
    const t = data.tests.find((x) => x.id === state.selected) || filteredTests()[0];
    if (!t) { panel.innerHTML = '<div class="empty">Select a test</div>'; return; }
    state.selected = t.id;
    document.querySelectorAll('.test-item').forEach((el) => el.classList.toggle('selected', el.dataset.id === t.id));
    const idx = state.attempt != null && t.attempts[state.attempt] ? state.attempt : t.attempts.length - 1;
    const a = t.attempts[idx];
    panel.innerHTML = `
      <div class="detail-head"><div><h2 style="margin:0">${tcName(t)}</h2><div class="muted">${esc(t.fullTitle)}</div></div>${badge(t.status)}</div>
      <table class="tc-table">
        ${t.testCaseId ? `<tr><th>Test Case ID</th><td>${esc(t.testCaseId)}</td></tr>` : ''}
        <tr><th>Test Case Name</th><td>${esc(t.title)}</td></tr>
        <tr><th>Description</th><td>${t.description ? esc(t.description) : '<span class="muted">No description. Add <code>annotation: { type: \'description\', description: \'...\' }</code> or <code>report.description()</code>.</span>'}</td></tr>
      </table>
      <div class="exec-msg exec-${esc(t.status)}"><b>Execution Message</b><div>${esc(t.executionMessage)}</div></div>
      <div class="meta-row">
        <span>Browser <b>${esc(t.project || '-')}</b></span>
        <span>Started <b>${fmtDate(t.start)}</b></span>
        <span>Duration <b>${fmtDur(t.duration)}</b></span>
        <span>Attempts <b>${t.attempts.length}</b></span>
        <span>Location <b>${esc(t.file)}:${t.line}</b></span>
      </div>
      <div>${t.tags.map((x) => `<span class="chip">&#9873; ${esc(x)}</span>`).join('')}${t.authors.map((x) => `<span class="chip">&#9787; ${esc(x)}</span>`).join('')}${t.devices.map((x) => `<span class="chip">&#9635; ${esc(x)}</span>`).join('')}</div>
      ${t.annotations.length ? `<h3>Annotations</h3><table>${t.annotations.map((n) => `<tr><th style="width:220px">${esc(n.type)}</th><td>${linkify(n.description)}</td></tr>`).join('')}</table>` : ''}
      ${t.attempts.length > 1 ? `<div class="tabs">${t.attempts.map((x, i) => `<button class="btn ${i === idx ? 'active' : ''}" data-attempt="${i}">${i === 0 ? 'Run 1' : `Retry ${i}`} · ${esc(x.status)}</button>`).join('')}</div>` : ''}
      ${a ? renderAttempt(a) : '<div class="empty">Not executed</div>'}`;
    panel.querySelectorAll('[data-attempt]').forEach((b) => (b.onclick = () => { state.attempt = Number(b.dataset.attempt); renderDetail(); }));
    const apiToggle = panel.querySelector('#api-toggle');
    if (apiToggle) apiToggle.onchange = (e) => { state.showApi = e.target.checked; panel.querySelector('#step-tree').classList.toggle('hide-api', !state.showApi); };
    panel.querySelectorAll('[data-rate]').forEach((b) => (b.onclick = () => {
      const video = b.closest('.video-box').querySelector('video');
      video.playbackRate = Number(b.dataset.rate);
    }));
    panel.querySelectorAll('.video-box').forEach((box) => setupSubtitles(box, a));
    panel.querySelectorAll('.step-row.has-children').forEach((row) => (row.onclick = () => row.parentElement.classList.toggle('collapsed')));
    panel.querySelectorAll('[data-jump]').forEach((row) => (row.onclick = () => {
      const target = panel.querySelector(`#${row.dataset.jump}`);
      if (!target) return;
      target.classList.remove('collapsed');
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
      target.classList.add('flash');
      setTimeout(() => target.classList.remove('flash'), 1200);
    }));
    panel.querySelectorAll('.gallery img').forEach((img) => (img.onclick = () => { lightbox.querySelector('img').src = img.src; lightbox.hidden = false; }));
    panel.scrollTop = 0;
  }

  // The recording starts at the first rendered page, after the attempt starts. It ends when the context (or,
  // in the cloud shared window, the tab) starts closing, plus about 1s of held last frame, so work the start
  // offset back from the video length. Time after that is spent saving the video (over 30s for a long test).
  function videoStartOffset(a, duration) {
    if (!Number.isFinite(duration)) return 0;
    const find = (steps, title) => steps.reduce((hit, s) => (s.title === title ? s : find(s.steps, title) || hit), null);
    const close = find(a.steps, 'Close context') || find(a.steps, 'Close page');
    const end = close ? (close.start - a.start) / 1000 : a.duration / 1000;
    return Math.max(0, end - duration + 0.5);
  }

  function vttTime(sec) {
    const ms = Math.max(0, Math.round(sec * 1000));
    const p = (n, l = 2) => String(n).padStart(l, '0');
    return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)}.${p(ms % 1000, 3)}`;
  }

  // Turns a Playwright locator description into the label a tester would see on screen.
  const words = (id) => id.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[-_]+/g, ' ').replace(/^./, (c) => c.toUpperCase());
  const FRIENDLY = [[/^Second /, 'Secondary '], [/^Va /, 'VA '], [/^Aze Subscription$/, 'Subscription'], [/^Is POC$/, 'POC'], [/ Id$/, '']];
  const friendly = (name) => FRIENDLY.reduce((n, [re, to]) => n.replace(re, to), name.trim());

  // Best-effort label for CSS/XPath locators: visible text, aria-label, form control name or id.
  function cssTarget(loc) {
    const lastOf = (re) => { const all = [...loc.matchAll(re)]; return all.length ? all[all.length - 1] : null; };
    const clean = (v) => v.replace(/\\'/g, "'").split(' - ')[0].trim();
    const text = lastOf(/hasText:\s*\/\^?\\s\*([^\\/]+?)(?:\\s\*)?\$?\//g)
      || lastOf(/hasText:\s*'((?:[^'\\]|\\.)*)'/g)
      || lastOf(/normalize-space\((?:\.)?\)\s*=\s*\\?'([^'\\]+)\\?'/g)
      || lastOf(/(?:contains|starts-with)\(normalize-space\((?:\.)?\),\s*\\?'([^'\\]+)\\?'\)/g);
    if (text) return clean(text[1]);
    const aria = lastOf(/aria-label=\\?'([^'\\]+)\\?'/g);
    if (aria) return clean(aria[1]);
    const control = lastOf(/formcontrolname=\\?'([^'\\]+)\\?'/g);
    if (control) return friendly(words(control[1]));
    const id = lastOf(/#([A-Za-z][\w-]*)/g);
    if (id) return friendly(words(id[1]).replace(/\d+$/, (d) => ` ${d}`));
    return '';
  }

  function humanTarget(loc) {
    if (!loc) return '';
    if (!/[()]/.test(loc)) return friendly(loc);
    const re = /(getByRole|getByLabel|getByPlaceholder|getByText|getByTestId|getByTitle|getByAltText)\(\s*'((?:[^'\\]|\\.)*)'(?:\s*,\s*\{[^}]*?name:\s*(?:'((?:[^'\\]|\\.)*)'|\/((?:[^/\\]|\\.)*)\/[a-z]*))?/g;
    const hits = [...loc.matchAll(re)];
    const h = hits[hits.length - 1];
    if (!h) return cssTarget(loc);
    const unescape = (v) => v.replace(/\\'/g, "'").replace(/\\\\/g, '\\');
    if (h[1] === 'getByRole') return friendly(unescape(h[3] || h[4] || ''));
    if (h[1] === 'getByTestId') return friendly(words(h[2]));
    return friendly(unescape(h[2]));
  }

  function actionText(s) {
    const t = s.title;
    const p = s.params || {};
    const loc = p.locator || s.subtitle || '';
    const raw = humanTarget(loc);
    const target = /locator\(|xpath|\/\/|\[[a-z-]+=|formcontrolname/i.test(raw) ? '' : raw;
    const secret = /pin|password|secret|token/i.test(loc);
    const q = (x) => `"${x}"`;
    const name = target || 'the highlighted item';
    const fillMatch = t.match(/^Fill "([\s\S]*)"$/);
    const value = secret ? '****' : (fillMatch ? fillMatch[1] : p.value);
    if (/^Navigate|^Go to/i.test(t)) return `Open ${p.url || 'the page'}`;
    if (/^Double click/i.test(t)) return `Double-click on ${name}`;
    if (/^Click/i.test(t)) return `Click on ${name}`;
    if (/^Fill/i.test(t)) return `Enter ${value ? q(value) : 'the value'} in ${name}`;
    if (/^Select option/i.test(t)) return `Select ${value ? q(value) : 'an option'} in ${name}`;
    if (/^Uncheck/i.test(t)) return `Clear the ${target ? `${target} ` : ''}checkbox`;
    if (/^Check/i.test(t)) return `Select the ${target ? `${target} ` : ''}checkbox`;
    if (/^Press/i.test(t)) return `Press ${(t.match(/"([^"]*)"/) || [, p.key || 'the key'])[1]}`;
    if (/^Hover/i.test(t)) return `Hover over ${name}`;
    if (/^Set input files/i.test(t)) return `Upload a file in ${name}`;
    return '';
  }

  function expectText(s) {
    if (/^Expect "/.test(s.title) && s.status === 'passed') return '';
    const text = (s.message || s.title).replace(/^(Verified|Assertion passed|PASS|FAIL):\s*/i, '');
    return s.status === 'failed' && !s.handled ? `FAILED - ${text}` : text;
  }

  // One cue per user action; the assertions that follow it are its expected result (UAT script style).
  function buildSubtitles(a, startOffset) {
    const vttText = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/-->/g, '--&gt;');
    const groups = [];
    const walk = (steps, section) => steps.forEach((s) => {
      const sec = s.category === 'test.step' ? s.title : section;
      if (s.category === 'pw:api') {
        const action = actionText(s);
        if (action) groups.push({ start: s.start, section, action, expected: [] });
      } else if (s.category === 'expect') {
        const text = expectText(s);
        if (!text) return;
        if (!groups.length || groups[groups.length - 1].section !== section) groups.push({ start: s.start, section, action: 'Review the page', expected: [] });
        if (!groups[groups.length - 1].expected.includes(text)) groups[groups.length - 1].expected.push(text);
      } else walk(s.steps, sec);
    });
    walk(a.steps, '');
    // Actions with no check of their own show the next expected result in the same section.
    for (let i = groups.length - 2; i >= 0; i--) {
      if (!groups[i].expected.length && groups[i + 1].section === groups[i].section) groups[i].expected = groups[i + 1].expected;
    }
    const offset = (t) => Math.max(0, (t - a.start) / 1000 - startOffset);
    const cues = groups.flatMap((g, i) => {
      const begin = offset(g.start);
      // Each cue stays until the next one, so seeking into a long wait still shows a subtitle.
      const end = groups[i + 1] ? offset(groups[i + 1].start) : begin + 3600;
      const shown = g.expected.slice(0, 3).map((x) => `\u2022 ${x}`);
      if (g.expected.length > 3) shown.push(`\u2022 +${g.expected.length - 3} more checks`);
      const title = `Step ${i + 1}${g.section ? ` \u00B7 ${g.section}` : ''}`;
      const lines = [title, `Action: ${g.action}`];
      if (shown.length) lines.push('Expected:', ...shown);
      const style = (line) => (line.startsWith('Step ') ? 'step' : /^(Action|Last action):/.test(line) ? 'action' : line.startsWith('Waiting') ? 'waiting' : 'expected');
      const cue = (from, to, text) => `${vttTime(from)} --> ${vttTime(to)}\n${text.map((line) => `<c.${style(line)}>${vttText(line)}</c>`).join('\n')}`;
      if (end - begin <= 15) return [cue(begin, end, lines)];
      const waiting = [title, 'Waiting for the system (no user action)', `Last action: ${g.action}`];
      return [cue(begin, begin + 8, lines), cue(begin + 8, end, waiting)];
    });
    return `WEBVTT\n\n${cues.join('\n\n')}\n`;
  }

  function setupSubtitles(box, a) {
    const video = box.querySelector('video');
    const button = box.querySelector('[data-subtitles]');
    if (!video || !button || !a) return;
    const track = document.createElement('track');
    track.kind = 'subtitles';
    track.label = 'Action & Result';
    track.srclang = 'en';
    track.default = true;
    const load = () => { track.src = URL.createObjectURL(new Blob([buildSubtitles(a, videoStartOffset(a, video.duration))], { type: 'text/vtt' })); };
    if (video.readyState > 0) load();
    else video.addEventListener('loadedmetadata', load, { once: true });
    video.appendChild(track);
    track.track.mode = 'showing';
    button.onclick = () => {
      const on = track.track.mode !== 'showing';
      track.track.mode = on ? 'showing' : 'hidden';
      button.textContent = on ? 'On' : 'Off';
    };
  }

  function renderAttempt(a) {
    const images = a.attachments.filter((x) => x.path && x.contentType.startsWith('image/'));
    const videos = a.attachments.filter((x) => x.path && x.contentType.startsWith('video/'));
    const others = a.attachments.filter((x) => !images.includes(x) && !videos.includes(x) && x.name !== 'trace' && !x.jiraLinks);
    const jira = a.attachments.flatMap((x) => x.jiraLinks || []);
    const traces = a.attachments.filter((x) => x.name === 'trace' && x.path);
    stepSeq = 0;
    const userSteps = a.steps.filter((s) => s.category === 'test.step');
    const st = a.stats;
    return `
      ${t_attemptMsg(a)}
      ${videos.map((x) => `<div class="video-box"><b>&#9654; Execution Video</b>
        <video controls preload="metadata" src="${esc(x.path)}"></video>
        <div class="muted">Subtitles: <button class="btn btn-sm" type="button" data-subtitles>On</button> (action &amp; result) · Speed:  ${[0.25, 0.5, 0.75, 1, 1.5, 2, 4].map((r) => `<button class="btn btn-sm" type="button" data-rate="${r}">${r}x${r < 1 ? ' slow' : ''}</button>`).join(' ')} · <a href="${esc(x.path)}" download>Download video</a></div></div>`).join('')}
      ${traces.map((x) => `<div class="trace-box"><b>&#9654; Playwright Trace</b> <a class="btn" href="${esc(x.path)}" download>Download trace.zip</a>
        <span class="muted">Open with <code>npx playwright show-trace ${esc(x.path)}</code> from this report folder or drop the file on trace.playwright.dev</span></div>`).join('')}
      ${a.errors.map((e) => renderError(e)).join('')}
      ${st ? `<div class="stat-row">
        <span>Steps <b class="c-pass">${st.stepsPassed} pass</b> <b class="c-fail">${st.stepsFailed} fail</b> <b class="c-skip">${st.stepsSkipped} skip</b></span>
        <span>Assertions <b class="c-pass">${st.assertionsPassed} pass</b> <b class="c-fail">${st.assertionsFailed} fail</b></span></div>` : ''}
      ${userSteps.length ? `<h3>Execution Steps</h3><table class="step-table"><tr><th style="width:36px">#</th><th>Step</th><th style="width:70px">Status</th><th class="num" style="width:80px">Duration</th><th>Execution Message</th></tr>
        ${userSteps.map((s, i) => `<tr class="clickable row-${s.handled ? 'warning' : s.status}" data-jump="step-${i}"><td>${i + 1}</td><td>${esc(s.title)}</td><td>${stepBadge(s)}</td><td class="num">${fmtDur(s.duration)}</td><td>${esc(s.message || '')}</td></tr>`).join('')}</table>` : ''}
      <h3>Step Details &amp; Assertions <label class="muted" style="text-transform:none;letter-spacing:0;float:right;font-weight:400"><input type="checkbox" id="api-toggle" ${state.showApi ? 'checked' : ''}> Show browser actions, hooks &amp; retried assertions</label></h3>
      <div id="step-tree" class="${state.showApi ? '' : 'hide-api'}">${a.steps.length || a.logs.length ? `<ul class="steps">${renderNodes(a.steps, a.logs.filter((l) => l.time))}</ul>` : '<div class="empty">No steps recorded</div>'}</div>
      ${a.logs.some((l) => !l.time) ? `<h3>Test Log</h3>${a.logs.filter((l) => !l.time).map(renderLog).join('')}` : ''}
      ${images.length ? `<h3>Screenshots</h3><div class="gallery">${images.map((x) => `<figure><img src="${esc(x.path)}" alt="${esc(x.name)}" loading="lazy"><figcaption>${esc(x.name)}</figcaption></figure>`).join('')}</div>` : ''}
      ${jira.length ? `<h3>Jira Links</h3>${jiraTable(jira)}` : ''}
      ${others.length ? `<h3>Attachments</h3><table>${others.map(renderAttachment).join('')}</table>` : ''}`;
  }

  function jiraTable(rows) {
    return `<table class="grid-lines"><tr><th>Task</th><th>Jira Link</th></tr>${rows.map((r) => `<tr><td>${esc(r.task)}</td><td><a href="${esc(r.href)}" target="_blank" rel="noopener">${esc(r.href)}</a></td></tr>`).join('')}</table>`;
  }

  function t_attemptMsg(a) {
    const t = data.tests.find((x) => x.id === state.selected);
    if (!t || t.attempts.length < 2 || !a.executionMessage) return '';
    return `<div class="exec-msg exec-${a.status === 'passed' ? 'passed' : a.status === 'skipped' ? 'skipped' : 'failed'}"><b>This attempt</b><div>${esc(a.executionMessage)}</div></div>`;
  }

  function renderAttachment(x) {
    if (x.text != null) return `<tr><th style="width:220px">${esc(x.name)}</th><td><pre>${esc(x.text)}</pre></td></tr>`;
    if (!x.path) return `<tr><th>${esc(x.name)}</th><td class="muted">File not available</td></tr>`;
    if (x.name === 'trace') return `<tr><th>Trace</th><td><a href="${esc(x.path)}" download>Download trace.zip</a> <span class="muted">— open with <code>npx playwright show-trace &lt;file&gt;</code> or drop on trace.playwright.dev</span></td></tr>`;
    return `<tr><th style="width:220px">${esc(x.name)}</th><td><a href="${esc(x.path)}" target="_blank" rel="noopener">Open</a> <span class="muted">${esc(x.contentType)}</span></td></tr>`;
  }

  function renderError(e) {
    return `<div class="error"><b>Error${e.location ? ` at ${esc(e.location)}` : ''}</b><pre>${esc(e.message)}</pre>
      ${e.snippet ? `<details><summary class="muted">Source</summary><pre style="color:var(--text)">${esc(e.snippet)}</pre></details>` : ''}
      ${e.stack ? `<details><summary class="muted">Stack trace</summary><pre style="color:var(--text)">${esc(e.stack)}</pre></details>` : ''}</div>`;
  }

  function renderLog(l) {
    return `<div class="log-row"><span class="badge bg-${esc(l.level)}">${esc(l.level)}</span>${l.time ? `<span class="muted">${fmtTime(l.time)}</span>` : ''}<span class="msg">${linkify(l.message)}</span></div>`;
  }

  function renderNodes(steps, logs, depth = 0) {
    const items = steps.map((s) => ({ time: s.start, step: s })).concat(logs.map((l) => ({ time: l.time, log: l })));
    items.sort((x, y) => x.time - y.time);
    return items.map((it) => (it.log ? `<li>${renderLog(it.log)}</li>` : renderStep(it.step, depth))).join('');
  }

  let stepSeq = 0;
  function renderStep(s, depth = 0) {
    const isUserStep = (s.category === 'test.step' || s.category === 'expect') && !s.handled;
    const hasChildren = s.steps.length || s.logs.length || s.error || s.attachments.length;
    const collapsed = hasChildren && (s.category !== 'test.step' || s.status === 'skipped') && s.status !== 'failed';
    const anchor = s.category === 'test.step' && depth === 0 ? ` id="step-${stepSeq++}"` : '';
    const isAssert = s.category === 'expect';
    const title = isAssert ? s.message || s.title : s.title;
    const assertDetails = isAssert && s.assertion && s.status === 'failed'
      ? `<div class="assert-detail">${s.assertion.locator ? `<div><span>Locator</span><code>${esc(s.assertion.locator)}</code></div>` : ''}${s.assertion.expected ? `<div><span>Expected</span><code>${esc(s.assertion.expected)}</code></div>` : ''}${s.assertion.actual ? `<div><span>Actual</span><code>${esc(s.assertion.actual)}</code></div>` : ''}</div>`
      : '';
    return `<li${anchor} class="${isUserStep ? '' : 'api-step'} ${collapsed ? 'collapsed' : ''} ${s.category === 'test.step' ? 'user-step' : ''}">
      <div class="step-row ${hasChildren ? 'has-children' : ''} ${isAssert ? 'assert-row' : ''}">
        <span class="caret">${hasChildren ? '&#9660;' : ''}</span>${s.category === 'test.step' || isAssert ? stepBadge(s) : statusIcon(s.status)}
        <span class="step-title ${s.category === 'test.step' || isAssert ? '' : 'api'} ${isAssert ? `assert-${s.handled ? 'warning' : s.status}` : ''}">${esc(title)}</span>
        <span class="step-dur">${fmtDur(s.duration)}</span>
      </div>
      ${s.category === 'test.step' && s.message ? `<div class="step-msg msg-${s.handled ? 'warning' : s.status}">${esc(s.message)}</div>` : ''}
      ${assertDetails}
      ${hasChildren ? `<ul class="steps">${renderNodes(s.steps, s.logs, depth + 1)}
        ${s.attachments.map((x) => `<li class="log-row"><span class="badge bg-info">file</span>${x.path && x.contentType.startsWith('image/') ? `<span class="gallery"><img src="${esc(x.path)}" alt="${esc(x.name)}" loading="lazy"></span>` : esc(x.name)}</li>`).join('')}
        ${s.error && !s.steps.some((c) => c.error) ? `<li>${renderError(s.error)}</li>` : ''}</ul>` : ''}
    </li>`;
  }

  function bindTestLinks() {
    app.querySelectorAll('[data-test]').forEach((row) => (row.onclick = () => go(`tests/${row.dataset.test}`)));
  }

  // ---------- routing ----------
  function route() {
    const [view, arg] = decodeURIComponent(location.hash.slice(1) || 'dashboard').split('/');
    document.querySelectorAll('.sidebar nav a').forEach((a) => a.classList.toggle('active', a.dataset.view === view));
    if (view !== 'tests') state.attempt = null;
    switch (view) {
      case 'tests':
        if (arg !== state.selected) state.attempt = null;
        if (document.getElementById('test-list') && arg) { state.selected = arg; renderDetail(); return; }
        renderTests(arg);
        break;
      case 'categories': renderGroupView('Categories / Tags', groupBy((t) => t.tags), 'categories', 'Tag tests with <code>{ tag: \'@smoke\' }</code> or <code>report.category(\'Regression\')</code>.'); break;
      case 'authors': renderGroupView('Authors', groupBy((t) => t.authors), 'authors', 'Assign authors with <code>report.author(\'Name\')</code>.'); break;
      case 'devices': renderGroupView('Browsers / Devices', groupBy((t) => t.devices), 'devices', 'No browser data.'); break;
      case 'exceptions': renderExceptions(); break;
      case 'environment': renderEnvironment(); break;
      default: renderDashboard();
    }
    window.scrollTo(0, 0);
  }
  window.addEventListener('hashchange', route);
  route();
})();
