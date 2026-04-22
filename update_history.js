#!/usr/bin/env node
/**
 * update_history.js
 * 每日收盘后增量更新 history_30d 目录
 * 流程：
 *   1. 从 Tushare 拉当日（或指定日期）全市场日线数据
 *   2. 按股票代码追加到 history_30d/xxx.json，保留最近30条
 *   3. 同步更新 dataset.json 里 stocks[].price 为最新收盘价
 *   4. 完成后输出更新摘要
 *
 * 用法：
 *   node update_history.js              # 更新最近一个交易日
 *   node update_history.js --date 20260421  # 更新指定日期
 *   node update_history.js --backfill   # 补全所有缺失日期（最多30天）
 */

const fs = require('fs');
const path = require('path');
const https = require('https');
require('./utils/env');
const { requireEnv } = require('./utils/env');
const { retryAsync, sleep } = require('./utils/retry');
const { todayCN, lastTradingDay, isTradingDay } = require('./utils/time_cn');

const BASE_DIR = __dirname;
const DATA_DIR = path.join(BASE_DIR, 'data');
const FF_ROOT_DIR = path.join(DATA_DIR, 'fund_flow');
const FF_DATA_DIR = path.join(FF_ROOT_DIR, 'strategy_data');
const FF_HISTORY_DIR = path.join(FF_DATA_DIR, 'history_30d');
const TOKEN = requireEnv('TUSHARE_TOKEN');

function readJSON(file, fallback = null) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}
function writeJSON(file, data) {
  fs.writeFileSync(file, JSON.stringify(data, null, 2));
}

function callTushare(apiName, params = {}, fields = []) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify({ api_name: apiName, token: TOKEN, params, fields: fields.join(',') });
    const req = https.request({
      hostname: 'api.tushare.pro', port: 443, path: '/', method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) },
      timeout: 60000
    }, res => {
      let d = '';
      res.on('data', c => d += c);
      res.on('end', () => {
        try {
          const json = JSON.parse(d);
          if (json.code !== 0) return reject(new Error(`Tushare error: ${json.msg}`));
          resolve(json.data || { fields: [], items: [] });
        } catch (e) { reject(e); }
      });
    });
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('请求超时')));
    req.write(body);
    req.end();
  });
}

function mapRows(data) {
  const fields = data.fields || [];
  return (data.items || []).map(item => Object.fromEntries(fields.map((f, i) => [f, item[i]])));
}

// 获取 history_30d 里所有股票的最新日期
function getLatestDateInCache() {
  const files = fs.readdirSync(FF_HISTORY_DIR).filter(f => f.endsWith('.json'));
  if (!files.length) return null;
  // 抽查前10个文件
  const sample = files.slice(0, 10);
  let latest = '00000000';
  for (const f of sample) {
    const rows = readJSON(path.join(FF_HISTORY_DIR, f), []);
    if (rows.length) {
      const d = rows[rows.length - 1].date || '00000000';
      if (d > latest) latest = d;
    }
  }
  return latest === '00000000' ? null : latest;
}

// 获取需要补全的交易日列表
function getMissingDates(fromDate) {
  const cal = readJSON(path.join(DATA_DIR, 'trade_calendar.json'), { trading_days: [] });
  const today = todayCN();
  const lastTrade = lastTradingDay(today);
  return (cal.trading_days || [])
    .filter(d => d > fromDate && d <= lastTrade)
    .slice(-30); // 最多补30天
}

// 拉指定交易日的全市场日线（分批，每次5000条）
async function fetchDailyForDate(tradeDate) {
  console.log(`  📡 拉取 ${tradeDate} 日线数据...`);
  const data = await retryAsync(
    () => callTushare('daily', { trade_date: tradeDate }, ['ts_code', 'trade_date', 'open', 'high', 'low', 'close', 'vol', 'amount', 'pct_chg']),
    { maxRetries: 3, delayMs: 1500 }
  );
  const rows = mapRows(data);
  console.log(`  ✅ 获取 ${rows.length} 条记录`);
  return rows;
}

// 将一天的日线数据追加到 history_30d
function appendToHistoryCache(rows) {
  // 按股票分组
  const byCode = new Map();
  for (const r of rows) {
    const code = String(r.ts_code || '').slice(0, 6);
    if (!code) continue;
    if (!byCode.has(code)) byCode.set(code, []);
    byCode.get(code).push({
      date: r.trade_date,
      open: +r.open,
      high: +r.high,
      low: +r.low,
      close: +r.close,
      volume: +r.vol,
      amount: +r.amount,
      pct_chg: +r.pct_chg
    });
  }

  let updated = 0;
  let created = 0;
  let unchanged = 0;

  for (const [code, newRows] of byCode) {
    const file = path.join(FF_HISTORY_DIR, `${code}.json`);
    const existing = readJSON(file, []);
    const existingDates = new Set(existing.map(r => r.date));

    const toAdd = newRows.filter(r => !existingDates.has(r.date));
    if (!toAdd.length) { unchanged++; continue; }

    const merged = [...existing, ...toAdd]
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(-30);

    writeJSON(file, merged);
    if (existing.length === 0) created++; else updated++;
  }

  return { updated, created, unchanged };
}

// 更新 dataset.json 里的 price 字段为最新收盘价
function syncDatasetPrices(rows) {
  const datasetFile = path.join(FF_ROOT_DIR, 'dataset.json');
  const dataset = readJSON(datasetFile, null);
  if (!dataset || !dataset.stocks) return 0;

  const priceMap = new Map();
  for (const r of rows) {
    const code = String(r.ts_code || '').slice(0, 6);
    if (code) priceMap.set(code, +r.close);
  }

  let synced = 0;
  for (const s of dataset.stocks) {
    const px = priceMap.get(s.code);
    if (px) { s.price = px; synced++; }
  }

  if (synced > 0) {
    dataset.trade_date = rows[0]?.trade_date || dataset.trade_date;
    dataset.generated_at = new Date().toISOString();
    writeJSON(datasetFile, dataset);
  }
  return synced;
}

async function updateForDate(tradeDate) {
  const rows = await fetchDailyForDate(tradeDate);
  if (!rows.length) {
    console.log(`  ⚠️  ${tradeDate} 无数据（可能是非交易日）`);
    return false;
  }
  const { updated, created, unchanged } = appendToHistoryCache(rows);
  const synced = syncDatasetPrices(rows);
  console.log(`  📊 history_30d 更新 ${updated} 只，新建 ${created} 只，无变化 ${unchanged} 只，dataset price 同步 ${synced} 只`);
  return true;
}

async function main() {
  const args = process.argv.slice(2);
  const dateArg = args.find(a => a.startsWith('--date='))?.split('=')[1]
    || (args.includes('--date') ? args[args.indexOf('--date') + 1] : null);
  const backfill = args.includes('--backfill');

  console.log('🔄 开始增量更新历史数据...\n');

  if (backfill) {
    // 补全模式：找出缺失的交易日并逐一补全
    const latestInCache = getLatestDateInCache();
    console.log(`📅 缓存最新日期: ${latestInCache || '未知'}`);
    const missing = getMissingDates(latestInCache || '20260101');
    if (!missing.length) {
      console.log('✅ 数据已是最新，无需补全');
      return;
    }
    console.log(`📋 需要补全 ${missing.length} 个交易日: ${missing[0]} ~ ${missing[missing.length - 1]}\n`);
    for (const d of missing) {
      await updateForDate(d);
      await sleep(500); // 限流
    }
  } else {
    // 单日模式
    const targetDate = dateArg || lastTradingDay(todayCN());
    console.log(`📅 目标日期: ${targetDate}\n`);
    await updateForDate(targetDate);
  }

  // 验证结果
  const sample = ['600982', '605299', '300531', '300668'];
  console.log('\n📋 验证更新结果:');
  for (const code of sample) {
    const rows = readJSON(path.join(FF_HISTORY_DIR, `${code}.json`), []);
    if (rows.length) {
      const last = rows[rows.length - 1];
      console.log(`  ${code}: 最新 ${last.date} close=${last.close} (共${rows.length}条)`);
    }
  }

  console.log('\n✅ 历史数据更新完成');
}

main().catch(err => {
  console.error('❌ 更新失败:', err.message);
  process.exit(1);
});
