#!/usr/bin/env node
const fs = require('fs');
const path = require('path');
const https = require('https');
require('../utils/env');
const { requireEnv } = require('../utils/env');
const { todayCN, lastTradingDay } = require('../utils/time_cn');
const { retryAsync, sleep } = require('../utils/retry');
const { filterStocks } = require('./stock_filter');

const BASE_DIR = path.join(__dirname, '..');
const DATA_DIR = path.join(BASE_DIR, 'data');
const STOCKS_DIR = path.join(DATA_DIR, 'stocks');
const FF_ROOT_DIR = path.join(DATA_DIR, 'fund_flow');
const FF_DATA_DIR = path.join(FF_ROOT_DIR, 'strategy_data');
const FF_HISTORY_DIR = path.join(FF_DATA_DIR, 'history_30d');
const FF_AUX_DIR = path.join(FF_DATA_DIR, 'aux');
const TOKEN = requireEnv('TUSHARE_TOKEN');

[STOCKS_DIR, FF_ROOT_DIR, FF_DATA_DIR, FF_HISTORY_DIR, FF_AUX_DIR].forEach(d => { if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true }); });

function callTushareAPI(apiName, params = {}, fields = []) {
  return new Promise((resolve, reject) => {
    const postData = JSON.stringify({ api_name: apiName, token: TOKEN, params, fields: fields.join(',') });
    const req = https.request({
      hostname: 'api.tushare.pro', port: 443, path: '/', method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(postData) }, timeout: 30000
    }, (res) => {
      let data = '';
      res.on('data', c => data += c);
      res.on('end', () => {
        try {
          const json = JSON.parse(data);
          if (json.code !== 0) return reject(new Error(json.msg || 'Tushare error'));
          resolve(json.data || { fields: [], items: [] });
        } catch (e) { reject(e); }
      });
    });
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('请求超时')));
    req.write(postData);
    req.end();
  });
}

function mapRows(data) {
  const fields = data.fields || [];
  return (data.items || []).map(item => Object.fromEntries(fields.map((f, i) => [f, item[i]])));
}
function readJSON(file, fallback = null) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; } }
function writeJSON(file, data) { fs.writeFileSync(file, JSON.stringify(data, null, 2)); }

function getRecentTradeDays(n = 30) {
  const cal = readJSON(path.join(DATA_DIR, 'trade_calendar.json'), { trading_days: [] });
  const days = (cal.trading_days || []).filter(d => d <= lastTradingDay(todayCN()));
  return days.slice(-n);
}

async function ensureStockList() {
  const file = path.join(STOCKS_DIR, 'stock_list.json');
  if (fs.existsSync(file)) return readJSON(file, {});

  // 1) 基本信息：代码、名称、行业、市场、上市日
  const basicFields = ['ts_code', 'symbol', 'name', 'area', 'industry', 'market', 'list_date', 'is_hs'];
  const basic = await retryAsync(
    () => callTushareAPI('stock_basic', { list_status: 'L' }, basicFields),
    { maxRetries: 3, delayMs: 1200 }
  );
  const basicRows = mapRows(basic);
  await sleep(300);

  // 2) 最新交易日的流通市值（circ_mv 来自 daily_basic，单位：万元）
  // 无交易日历时 lastTradingDay 会原样返回今天；若今天的数据尚未就绪，向前回退最多 5 天
  let tradeDate = lastTradingDay(todayCN());
  let circMap = new Map();
  let usedDate = '';
  for (let i = 0; i < 5; i++) {
    try {
      const db = await retryAsync(
        () => callTushareAPI('daily_basic', { trade_date: tradeDate }, ['ts_code', 'close', 'circ_mv']),
        { maxRetries: 2, delayMs: 1200 }
      );
      const dbRows = mapRows(db);
      if (dbRows.length > 0) {
        circMap = new Map(dbRows.map(r => [String(r.ts_code || ''), r]));
        usedDate = tradeDate;
        break;
      }
    } catch (e) {
      console.warn(`⚠️ daily_basic(${tradeDate}) 拉取失败：${e.message}`);
    }
    // 向前推一天继续尝试
    const y = parseInt(tradeDate.slice(0, 4));
    const m = parseInt(tradeDate.slice(4, 6)) - 1;
    const d = parseInt(tradeDate.slice(6, 8));
    const prev = new Date(Date.UTC(y, m, d - 1));
    tradeDate = `${prev.getUTCFullYear()}${String(prev.getUTCMonth() + 1).padStart(2, '0')}${String(prev.getUTCDate()).padStart(2, '0')}`;
    await sleep(300);
  }
  if (!usedDate) {
    console.warn(`⚠️ 连续 5 个交易日均未取到 daily_basic，circ_mv 将为 0`);
  }

  // 3) 合并输出；circ_mv 统一换算为「元」供 stock_filter 消费（万元 × 1e4）
  const stocks = basicRows.map(r => {
    const ts = String(r.ts_code || '');
    const db = circMap.get(ts) || {};
    const circMvWan = +(db.circ_mv || 0);
    return {
      code: ts.slice(0, 6),
      ts_code: ts,
      name: r.name || '',
      area: r.area || '',
      industry: r.industry || '',
      market: r.market || '',
      list_date: String(r.list_date || ''),
      is_hs: r.is_hs || '',
      circ_mv: Math.round(circMvWan * 1e4),
      price: +(db.close || 0)
    };
  });

  const payload = { stocks, updated_at: todayCN(), trade_date: usedDate || tradeDate, count: stocks.length };
  writeJSON(file, payload);
  return payload;
}

function sourceHistory(code) {
  const f = path.join(STOCKS_DIR, `${code}_history.json`);
  const data = readJSON(f, null);
  return data && Array.isArray(data.history) ? data.history : [];
}

function cacheHistoryFile(code) { return path.join(FF_HISTORY_DIR, `${code}.json`); }
function loadCachedHistory(code) { return readJSON(cacheHistoryFile(code), []); }
function saveCachedHistory(code, rows) { writeJSON(cacheHistoryFile(code), rows.slice(-30)); }

async function rebuildHistoryCache() {
  const stockList = await ensureStockList();
  const selected = filterStocks(stockList.stocks || []);
  for (const s of selected) {
    const hist = sourceHistory(s.code).slice(-30);
    if (hist.length) saveCachedHistory(s.code, hist);
  }
  writeJSON(path.join(FF_DATA_DIR, 'universe.json'), {
    generated_at: new Date().toISOString(),
    count: selected.length,
    stocks: selected.map(s => ({ code: s.code, name: s.name, market: s.market, industry: s.industry, circ_mv: s.circ_mv, list_date: s.list_date, price: s.price, turnover_rate: s.turnover_rate }))
  });
  return { count: selected.length };
}

async function collectAuxForDate(tradeDate) {
  const mfFile = path.join(FF_AUX_DIR, `moneyflow_${tradeDate}.json`);
  const topFile = path.join(FF_AUX_DIR, `top_list_${tradeDate}.json`);
  const dbFile = path.join(FF_AUX_DIR, `daily_basic_${tradeDate}.json`);

  if (!fs.existsSync(mfFile)) {
    const data = await retryAsync(() => callTushareAPI('moneyflow', { trade_date: tradeDate }, []), { maxRetries: 3, delayMs: 1200 });
    writeJSON(mfFile, { trade_date: tradeDate, rows: mapRows(data) });
    await sleep(300);
  }
  if (!fs.existsSync(topFile)) {
    const data = await retryAsync(() => callTushareAPI('top_list', { trade_date: tradeDate }, []), { maxRetries: 3, delayMs: 1200 });
    writeJSON(topFile, { trade_date: tradeDate, rows: mapRows(data) });
    await sleep(300);
  }
  if (!fs.existsSync(dbFile)) {
    const data = await retryAsync(() => callTushareAPI('daily_basic', { trade_date: tradeDate }, []), { maxRetries: 3, delayMs: 1200 });
    writeJSON(dbFile, { trade_date: tradeDate, rows: mapRows(data) });
    await sleep(300);
  }
}

function refreshHistoryCacheFromLocal() {
  // 不再从旧的 stocks/xxx_history.json 覆盖 history_30d
  // history_30d 由 update_history.js 每日增量维护，此处跳过
}

async function collectAll({ lookback = 30, rebuild = false } = {}) {
  const stockList = await ensureStockList();
  const selected = filterStocks(stockList.stocks || []);
  if (rebuild || !fs.existsSync(path.join(FF_DATA_DIR, 'universe.json'))) await rebuildHistoryCache();
  else refreshHistoryCacheFromLocal();

  const tradeDays = getRecentTradeDays(lookback);
  const latestDay = tradeDays[tradeDays.length - 1] || lastTradingDay(todayCN());
  await collectAuxForDate(latestDay);

  const latestBasic = readJSON(path.join(FF_AUX_DIR, `daily_basic_${latestDay}.json`), { rows: [] }).rows;
  const basicMap = new Map(latestBasic.map(r => [String(r.ts_code || '').slice(0, 6), r]));

  const recentMoneyflowDays = tradeDays.slice(-5);
  const moneyflowMap = new Map();
  for (const d of recentMoneyflowDays) {
    const f = path.join(FF_AUX_DIR, `moneyflow_${d}.json`);
    if (!fs.existsSync(f)) continue;
    const rows = readJSON(f, { rows: [] }).rows;
    for (const r of rows) {
      const code = String(r.ts_code || '').slice(0, 6);
      if (!moneyflowMap.has(code)) moneyflowMap.set(code, []);
      moneyflowMap.get(code).push(r);
    }
  }

  const recentTopListDays = tradeDays.slice(-20);
  const topListMap = new Map();
  for (const d of recentTopListDays) {
    const f = path.join(FF_AUX_DIR, `top_list_${d}.json`);
    if (!fs.existsSync(f)) continue;
    const rows = readJSON(f, { rows: [] }).rows;
    for (const r of rows) {
      const code = String(r.ts_code || '').slice(0, 6);
      if (!topListMap.has(code)) topListMap.set(code, []);
      topListMap.get(code).push({ ...r, trade_date: d });
    }
  }

  const result = selected.map(s => ({
    ...s,
    // 直接从 history_30d 读最新数据，price 取最新收盘价
    price: (() => { const h = loadCachedHistory(s.code); return h.length ? h[h.length-1].close : s.price; })(),
    history: loadCachedHistory(s.code).slice(-lookback),
    daily_basic: basicMap.get(s.code) || {},
    moneyflow: moneyflowMap.get(s.code) || [],
    top_list: topListMap.get(s.code) || []
  }));

  const out = {
    success: true,
    trade_date: latestDay,
    lookback,
    count: result.length,
    generated_at: new Date().toISOString(),
    storage: { root: FF_DATA_DIR, historyDir: FF_HISTORY_DIR, auxDir: FF_AUX_DIR },
    stocks: result
  };
  writeJSON(path.join(FF_ROOT_DIR, 'dataset.json'), out);
  return out;
}

module.exports = { collectAll, callTushareAPI, mapRows, rebuildHistoryCache, refreshHistoryCacheFromLocal };

if (require.main === module) {
  const rebuild = process.argv.includes('--rebuild');
  collectAll({ rebuild }).then(r => console.log(`✅ 资金驱动数据集已生成: ${r.count}只 (${r.trade_date})`)).catch(err => {
    console.error('❌', err.message);
    process.exit(1);
  });
}
