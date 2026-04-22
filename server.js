#!/usr/bin/env node
/**
 * fund-flow-strategy 前端看板轻量服务器
 *   端口 3099
 *   GET  /                 → HTML 看板
 *   GET  /api/report       → data/fund_flow/latest_report.json
 *   GET  /api/strategies   → config/strategies_enabled.json
 *   POST /api/strategies   → 写入 config/strategies_enabled.json
 *   GET  /api/status       → { running: true, time: ISO }
 *
 * 只读写本地 JSON，不调用任何外部 API，不需要 token。
 */
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = 3099;
const BASE_DIR = __dirname;
const REPORT_PATH = path.join(BASE_DIR, 'data', 'fund_flow', 'latest_report.json');
const STRATEGIES_PATH = path.join(BASE_DIR, 'config', 'strategies_enabled.json');

const STRATEGY_KEYS = ['limit_up_cn', 'gap_fill_cn', 'consecutive_yang_cn', 'breakout_cn', 'fund_flow_cn', 'resonance_cn'];
const THRESHOLD_KEYS = ['min_main_score', 'min_watch_score'];

function sendJSON(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function sendHTML(res, html) {
  const body = Buffer.from(html, 'utf-8');
  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function readJSONSafe(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf-8'));
  } catch (err) {
    return { __error: err.code === 'ENOENT' ? 'not_found' : 'parse_error', message: err.message };
  }
}

function sanitizeStrategies(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('payload must be a JSON object');
  }
  const out = {};
  for (const k of STRATEGY_KEYS) {
    if (k in input) {
      if (typeof input[k] !== 'boolean') throw new Error(`${k} must be boolean`);
      out[k] = input[k];
    }
  }
  for (const k of THRESHOLD_KEYS) {
    if (k in input) {
      const v = Number(input[k]);
      if (!Number.isFinite(v) || v < 0 || v > 1000) throw new Error(`${k} must be a number in [0,1000]`);
      out[k] = v;
    }
  }
  return out;
}

function readBody(req, limit = 65536) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(new Error('payload too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf-8')));
    req.on('error', reject);
  });
}

async function handle(req, res) {
  const urlPath = req.url.split('?')[0];

  if (req.method === 'GET' && urlPath === '/') {
    sendHTML(res, renderHTML());
    return;
  }

  if (req.method === 'GET' && urlPath === '/api/status') {
    sendJSON(res, 200, { running: true, time: new Date().toISOString() });
    return;
  }

  if (req.method === 'GET' && urlPath === '/api/report') {
    const data = readJSONSafe(REPORT_PATH);
    if (data && data.__error) {
      const status = data.__error === 'not_found' ? 404 : 500;
      sendJSON(res, status, { error: data.__error, message: data.message, hint: '请先执行 `node run_fund_flow.js` 生成最新报告' });
      return;
    }
    sendJSON(res, 200, data);
    return;
  }

  if (req.method === 'GET' && urlPath === '/api/strategies') {
    const data = readJSONSafe(STRATEGIES_PATH);
    if (data && data.__error) {
      sendJSON(res, 500, { error: data.__error, message: data.message });
      return;
    }
    sendJSON(res, 200, data);
    return;
  }

  if (req.method === 'POST' && urlPath === '/api/strategies') {
    try {
      const raw = await readBody(req);
      const payload = raw ? JSON.parse(raw) : {};
      const patch = sanitizeStrategies(payload);
      const current = readJSONSafe(STRATEGIES_PATH);
      const base = current && !current.__error ? current : {};
      const merged = { ...base, ...patch };
      fs.writeFileSync(STRATEGIES_PATH, JSON.stringify(merged, null, 2) + '\n');
      sendJSON(res, 200, merged);
    } catch (err) {
      sendJSON(res, 400, { error: 'bad_request', message: err.message });
    }
    return;
  }

  sendJSON(res, 404, { error: 'not_found', path: urlPath });
}

function renderHTML() {
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>🇨🇳 A股量化选股看板</title>
<style>
  :root {
    --bg: #0f1117;
    --panel: #1a1d27;
    --panel-2: #20232e;
    --border: #2a2d3a;
    --text: #e0e0e0;
    --muted: #8b94a8;
    --accent: #4a9eff;
    --main: #ff4444;
    --watch: #4a9eff;
    --up: #22c55e;
    --down: #ef4444;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    background: var(--bg);
    color: var(--text);
    font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", Helvetica, Arial, sans-serif;
    font-size: 14px;
    line-height: 1.5;
  }
  a { color: var(--accent); }
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 14px 20px;
    background: var(--panel);
    border-bottom: 1px solid var(--border);
    position: sticky; top: 0; z-index: 10;
  }
  header .title { font-size: 18px; font-weight: 600; }
  header .meta { color: var(--muted); font-size: 13px; display: flex; gap: 14px; align-items: center; }
  button {
    background: var(--panel-2);
    color: var(--text);
    border: 1px solid var(--border);
    border-radius: 6px;
    padding: 6px 12px;
    cursor: pointer;
    font-size: 13px;
    transition: background 0.15s;
  }
  button:hover:not(:disabled) { background: #2a2e3c; }
  button:disabled { opacity: 0.5; cursor: not-allowed; }
  button.primary { background: var(--accent); border-color: var(--accent); color: #fff; }
  button.primary:hover:not(:disabled) { background: #3a8ae0; }
  main { padding: 16px 20px; max-width: 1400px; margin: 0 auto; }
  section {
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 14px 18px;
    margin-bottom: 14px;
  }
  section h2 {
    margin: 0 0 12px;
    font-size: 15px;
    font-weight: 600;
    display: flex;
    align-items: center;
    gap: 8px;
  }
  section h2 .count { color: var(--muted); font-weight: 400; font-size: 13px; }
  .strategy-row { display: flex; flex-wrap: wrap; gap: 10px 14px; align-items: center; }
  .toggle {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    background: var(--panel-2);
    border: 1px solid var(--border);
    border-radius: 20px;
    padding: 5px 12px;
    cursor: pointer;
    user-select: none;
    font-size: 13px;
  }
  .toggle.on { background: #1e3a5f; border-color: var(--accent); }
  .toggle .dot {
    width: 8px; height: 8px; border-radius: 50%;
    background: #666;
  }
  .toggle.on .dot { background: var(--up); }
  .threshold {
    display: inline-flex; align-items: center; gap: 6px;
    background: var(--panel-2);
    border: 1px solid var(--border);
    border-radius: 20px;
    padding: 4px 10px 4px 12px;
    font-size: 13px;
  }
  .threshold input {
    width: 52px;
    background: transparent;
    border: none;
    color: var(--text);
    font-size: 13px;
    text-align: center;
    outline: none;
    border-bottom: 1px dashed var(--border);
  }
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 13px;
  }
  th, td {
    padding: 8px 10px;
    text-align: left;
    border-bottom: 1px solid var(--border);
    white-space: nowrap;
  }
  th {
    color: var(--muted);
    font-weight: 500;
    font-size: 12px;
    text-transform: uppercase;
    letter-spacing: 0.5px;
  }
  tbody tr.main-row { background: rgba(255, 68, 68, 0.12); }
  tbody tr.main-row:hover { background: rgba(255, 68, 68, 0.2); }
  tbody tr.watch-row { background: rgba(74, 158, 255, 0.10); }
  tbody tr.watch-row:hover { background: rgba(74, 158, 255, 0.18); }
  .pill {
    display: inline-block;
    padding: 1px 7px;
    border-radius: 10px;
    font-size: 11px;
    border: 1px solid var(--border);
    background: var(--panel-2);
    color: var(--muted);
  }
  .pill.hit { background: #14532d; color: #22c55e; border-color: #14532d; }
  .pill.miss { background: #3f1212; color: #ef4444; border-color: #3f1212; }
  .up { color: var(--up); }
  .down { color: var(--down); }
  .muted { color: var(--muted); }
  .empty { color: var(--muted); padding: 14px 4px; text-align: center; }
  .banner {
    padding: 10px 14px;
    border-radius: 6px;
    margin-bottom: 12px;
    font-size: 13px;
  }
  .banner.err { background: rgba(239,68,68,0.15); border: 1px solid #7f1d1d; color: #fecaca; }
  .banner.info { background: rgba(74,158,255,0.12); border: 1px solid #1e3a5f; color: #cbe0ff; }
  .portfolio-stats {
    display: flex; gap: 18px; flex-wrap: wrap;
    padding-bottom: 10px; margin-bottom: 10px;
    border-bottom: 1px dashed var(--border);
    font-size: 13px;
  }
  .portfolio-stats .stat { display: flex; flex-direction: column; gap: 2px; }
  .portfolio-stats .stat .label { color: var(--muted); font-size: 11px; text-transform: uppercase; letter-spacing: 0.5px; }
  .portfolio-stats .stat .val { font-size: 16px; font-weight: 600; }
  .spin {
    display: inline-block; width: 12px; height: 12px;
    border: 2px solid var(--border); border-top-color: var(--accent);
    border-radius: 50%; animation: spin 0.8s linear infinite;
    vertical-align: middle;
  }
  @keyframes spin { to { transform: rotate(360deg); } }
</style>
</head>
<body>
<header>
  <div class="title">🇨🇳 A股量化选股看板 <span class="muted" style="font-size:12px">fund-flow-strategy</span></div>
  <div class="meta">
    <span id="report-date">—</span>
    <span id="clock">—</span>
    <button id="refresh-btn" class="primary" onclick="refreshAll()">🔄 刷新</button>
  </div>
</header>

<main>
  <div id="banner-slot"></div>

  <section>
    <h2>🧩 策略开关</h2>
    <div class="strategy-row" id="toggle-row"></div>
    <div class="strategy-row" style="margin-top:10px;">
      <span class="threshold">主池阈值 <input id="th-main" type="number" min="0" max="1000" step="1" value="60" /></span>
      <span class="threshold">观察池阈值 <input id="th-watch" type="number" min="0" max="1000" step="1" value="40" /></span>
      <button id="save-btn" class="primary" onclick="saveStrategies()">💾 保存配置</button>
      <span id="save-state" class="muted"></span>
    </div>
  </section>

  <section>
    <h2>📦 模拟仓 <span class="count" id="portfolio-count"></span></h2>
    <div id="portfolio-body">
      <div class="empty"><span class="spin"></span> 加载中…</div>
    </div>
  </section>

  <section>
    <h2>🔥 主池信号 <span class="count" id="main-count">（4项全中）</span></h2>
    <div id="main-body">
      <div class="empty"><span class="spin"></span> 加载中…</div>
    </div>
  </section>

  <section>
    <h2>👀 观察池信号 <span class="count" id="watch-count">（少命中1项或强度高）</span></h2>
    <div id="watch-body">
      <div class="empty"><span class="spin"></span> 加载中…</div>
    </div>
  </section>
</main>

<script>
const STRATEGY_DEFS = [
  { key: 'limit_up_cn',       label: '涨停板' },
  { key: 'gap_fill_cn',       label: '缺口' },
  { key: 'consecutive_yang_cn', label: '连阳' },
  { key: 'breakout_cn',       label: '突破' },
  { key: 'fund_flow_cn',      label: '资金驱动' },
  { key: 'resonance_cn',      label: '四项共振' }
];

const state = {
  strategies: null,
  report: null
};

function $(id) { return document.getElementById(id); }
function fmtMoney(v) {
  if (v === null || v === undefined || isNaN(v)) return '—';
  return '¥' + Number(v).toLocaleString('zh-CN', { maximumFractionDigits: 2 });
}
function fmtPct(v) {
  if (v === null || v === undefined || isNaN(v)) return '—';
  const s = (v >= 0 ? '+' : '') + Number(v).toFixed(2) + '%';
  return '<span class="' + (v >= 0 ? 'up' : 'down') + '">' + s + '</span>';
}
function escapeHtml(s) {
  if (s === null || s === undefined) return '';
  return String(s).replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
}
function tickClock() {
  const d = new Date();
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  $('clock').textContent = '时间: ' + hh + ':' + mm + ':' + ss;
}
setInterval(tickClock, 1000); tickClock();

function banner(html, type='info') {
  $('banner-slot').innerHTML = '<div class="banner ' + type + '">' + html + '</div>';
}
function clearBanner() { $('banner-slot').innerHTML = ''; }

async function fetchJSON(url, opts) {
  const r = await fetch(url, opts);
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.message || data.error || ('HTTP ' + r.status));
  return data;
}

async function loadStrategies() {
  state.strategies = await fetchJSON('/api/strategies');
  renderToggles();
}

async function loadReport() {
  try {
    state.report = await fetchJSON('/api/report');
    clearBanner();
  } catch (e) {
    state.report = null;
    banner('⚠️ 读取最新报告失败：' + escapeHtml(e.message) + '。请先运行 <code>node run_fund_flow.js</code> 生成报告。', 'err');
  }
  renderReport();
}

function renderToggles() {
  const cfg = state.strategies || {};
  $('toggle-row').innerHTML = STRATEGY_DEFS.map(def => {
    const on = cfg[def.key] !== false;
    return '<span class="toggle ' + (on ? 'on' : '') + '" data-key="' + def.key + '">' +
      '<span class="dot"></span>' + escapeHtml(def.label) + '</span>';
  }).join('');
  $('toggle-row').querySelectorAll('.toggle').forEach(el => {
    el.addEventListener('click', () => {
      const k = el.dataset.key;
      state.strategies[k] = !state.strategies[k];
      el.classList.toggle('on', !!state.strategies[k]);
    });
  });
  $('th-main').value = cfg.min_main_score ?? 60;
  $('th-watch').value = cfg.min_watch_score ?? 40;
}

function renderReport() {
  const r = state.report;
  if (r && r.date) $('report-date').textContent = '报告: ' + r.date;
  else $('report-date').textContent = '报告: —';

  // Portfolio
  const p = r && r.portfolio ? r.portfolio : null;
  if (p) {
    const positions = p.positions || [];
    $('portfolio-count').textContent = '持仓 ' + positions.length + ' 只';
    let html = '<div class="portfolio-stats">';
    html += statCard('现金', fmtMoney(p.cash));
    html += statCard('总资产', fmtMoney(p.total_value));
    html += statCard('总盈亏', fmtMoney(p.total_pnl) + ' · ' + fmtPct(p.total_pnl_pct));
    html += '</div>';
    if (!positions.length) {
      html += '<div class="empty">当前空仓</div>';
    } else {
      html += '<table><thead><tr><th>代码</th><th>名称</th><th>成本</th><th>现价</th><th>持仓市值</th><th>盈亏%</th><th>预警</th></tr></thead><tbody>';
      for (const pos of positions) {
        html += '<tr>' +
          '<td>' + escapeHtml(pos.code) + '</td>' +
          '<td>' + escapeHtml(pos.name) + '</td>' +
          '<td>' + escapeHtml(pos.entry_price) + '</td>' +
          '<td>' + escapeHtml(pos.current_price) + '</td>' +
          '<td>' + fmtMoney(pos.market_value) + '</td>' +
          '<td>' + fmtPct(pos.pnl_pct) + '</td>' +
          '<td>' + (pos.alert ? '<span class="pill miss">' + escapeHtml(pos.alert) + '</span>' : '<span class="muted">—</span>') + '</td>' +
          '</tr>';
      }
      html += '</tbody></table>';
    }
    $('portfolio-body').innerHTML = html;
  } else {
    $('portfolio-count').textContent = '';
    $('portfolio-body').innerHTML = '<div class="empty">无模拟仓数据</div>';
  }

  // Main pool
  const main = r && Array.isArray(r.mainPool) ? r.mainPool : [];
  $('main-count').textContent = '（4项全中）共 ' + main.length + ' 只';
  $('main-body').innerHTML = renderPoolTable(main, 'main-row');

  // Watch pool
  const watch = r && Array.isArray(r.watchPool) ? r.watchPool : [];
  $('watch-count').textContent = '（少命中1项或强度高）共 ' + watch.length + ' 只';
  $('watch-body').innerHTML = renderPoolTable(watch, 'watch-row');
}

function statCard(label, valHtml) {
  return '<div class="stat"><span class="label">' + escapeHtml(label) + '</span><span class="val">' + valHtml + '</span></div>';
}

function renderPoolTable(items, rowCls) {
  if (!items.length) return '<div class="empty">暂无</div>';
  let html = '<table><thead><tr><th>代码</th><th>名称</th><th>行业</th><th>总分</th><th>命中</th><th>涨停</th><th>缺口</th><th>连阳</th><th>突破</th><th>资金面</th></tr></thead><tbody>';
  for (const s of items) {
    const sig = (s.score && s.score.signals) || {};
    html += '<tr class="' + rowCls + '">' +
      '<td><strong>' + escapeHtml(s.code) + '</strong></td>' +
      '<td>' + escapeHtml(s.name) + '</td>' +
      '<td class="muted">' + escapeHtml(s.industry || '—') + '</td>' +
      '<td><strong>' + escapeHtml(s.score?.totalScore ?? '—') + '</strong></td>' +
      '<td>' + escapeHtml((s.score?.hits ?? '—')) + '/4</td>' +
      '<td>' + signalCell(sig.limitUp) + '</td>' +
      '<td>' + signalCell(sig.gap) + '</td>' +
      '<td>' + signalCell(sig.yang) + '</td>' +
      '<td>' + signalCell(sig.breakout) + '</td>' +
      '<td>' + (s.score?.netMain > 0 ? '<span class="up">净流入</span>' : '<span class="muted">偏弱</span>') + (s.score?.dragon ? ' · 上榜' : '') + '</td>' +
      '</tr>';
  }
  html += '</tbody></table>';
  return html;
}

function signalCell(sig) {
  if (!sig) return '<span class="pill">—</span>';
  const cls = sig.hit ? 'hit' : 'miss';
  const icon = sig.hit ? '✓' : '·';
  return '<span class="pill ' + cls + '">' + icon + ' ' + escapeHtml(sig.score ?? 0) + '</span>';
}

async function refreshAll() {
  const btn = $('refresh-btn');
  btn.disabled = true; btn.textContent = '⏳ 加载中…';
  try {
    await Promise.all([loadStrategies(), loadReport()]);
  } catch (e) {
    banner('刷新失败：' + escapeHtml(e.message), 'err');
  } finally {
    btn.disabled = false; btn.textContent = '🔄 刷新';
  }
}

async function saveStrategies() {
  const btn = $('save-btn');
  const state$ = $('save-state');
  const payload = { ...state.strategies };
  const mv = Number($('th-main').value);
  const wv = Number($('th-watch').value);
  if (!Number.isFinite(mv) || !Number.isFinite(wv)) {
    state$.innerHTML = '<span class="down">阈值必须为数字</span>';
    return;
  }
  payload.min_main_score = mv;
  payload.min_watch_score = wv;
  btn.disabled = true; state$.textContent = '保存中…';
  try {
    const saved = await fetchJSON('/api/strategies', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    state.strategies = saved;
    renderToggles();
    state$.innerHTML = '<span class="up">✅ 已保存</span>';
    await loadReport();
  } catch (e) {
    state$.innerHTML = '<span class="down">保存失败：' + escapeHtml(e.message) + '</span>';
  } finally {
    btn.disabled = false;
    setTimeout(() => { state$.textContent = ''; }, 3000);
  }
}

refreshAll();
</script>
</body>
</html>`;
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((err) => {
    try { sendJSON(res, 500, { error: 'internal', message: err.message }); } catch (_) {}
  });
});

server.listen(PORT, () => {
  console.log(`🇨🇳 fund-flow-strategy 看板已启动：http://localhost:${PORT}`);
  console.log(`    报告源: ${REPORT_PATH}`);
  console.log(`    策略配置: ${STRATEGIES_PATH}`);
});
