#!/usr/bin/env node
const fs = require('fs');
const path = require('path');
const { buy, sell, updateMarks, loadPortfolio } = require('./fund_flow/portfolio_manager');

const reportFile = path.join(__dirname, 'data/fund_flow/latest_report.json');
const stockListFile = path.join(__dirname, 'data/stocks/stock_list.json');
const latestReport = fs.existsSync(reportFile) ? JSON.parse(fs.readFileSync(reportFile, 'utf8')) : { mainPool: [], watchPool: [] };
const stocks = fs.existsSync(stockListFile) ? JSON.parse(fs.readFileSync(stockListFile, 'utf8')).stocks || [] : [];
const stockMap = new Map(stocks.map(s => [s.code, s]));

function resolveTarget(ref) {
  const text = ref.trim();
  let m = text.match(/^主池(\d+)$/);
  if (m) {
    const i = Number(m[1]) - 1;
    const item = latestReport.mainPool?.[i];
    if (!item) throw new Error(`找不到${text}`);
    return { code: item.code, name: item.name };
  }
  m = text.match(/^观察池(\d+)$/);
  if (m) {
    const i = Number(m[1]) - 1;
    const item = latestReport.watchPool?.[i];
    if (!item) throw new Error(`找不到${text}`);
    return { code: item.code, name: item.name };
  }
  m = text.match(/^持仓(\d+)$/);
  if (m) {
    const i = Number(m[1]) - 1;
    const p = loadPortfolio().positions?.[i];
    if (!p) throw new Error(`找不到${text}`);
    return { code: p.code, name: p.name };
  }
  if (/^\d{6}$/.test(text)) {
    const s = stockMap.get(text);
    return { code: text, name: s?.name || text };
  }
  throw new Error(`无法识别目标: ${text}`);
}

function currentPrice(code) {
  const s = stockMap.get(code);
  return +(s?.price || 0);
}

function parseLines(input) {
  return input.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
}

function execute(input) {
  const lines = parseLines(input);
  const receipts = [];
  if (lines.length === 1 && lines[0].toUpperCase() === 'PASS') {
    return '✅ 指令已记录\n📝 今日操作：PASS（不交易）';
  }

  receipts.push('✅ 指令执行结果');
  for (const line of lines) {
    if (/^BUY\s*:/i.test(line)) {
      const m = line.match(/^BUY\s*:\s*(.+?)\s+(\d+(?:\.\d+)?)%$/i);
      if (!m) throw new Error(`买入格式错误: ${line}`);
      const target = resolveTarget(m[1]);
      const weight = Number(m[2]);
      const px = currentPrice(target.code);
      if (!px) throw new Error(`${target.code} 无最新价格`);
      buy(target.code, target.name, px, weight);
      receipts.push(`- 买入：${target.code} ${target.name} | 仓位${weight}% | 价格${px}`);
    } else if (/^SELL\s*:/i.test(line)) {
      const m = line.match(/^SELL\s*:\s*(.+)$/i);
      if (!m) throw new Error(`卖出格式错误: ${line}`);
      const target = resolveTarget(m[1]);
      const px = currentPrice(target.code);
      sell(target.code, px || null);
      receipts.push(`- 卖出：${target.code} ${target.name}${px ? ` | 价格${px}` : ''}`);
    } else if (line.toUpperCase() === 'PASS') {
      receipts.push('- PASS：今日不交易');
    } else {
      throw new Error(`无法识别指令: ${line}`);
    }
  }

  const priceMap = Object.fromEntries(stocks.map(s => [s.code, +(s.price || 0)]));
  const p = updateMarks(priceMap);
  receipts.push('');
  receipts.push('💰 模拟仓状态');
  receipts.push(`- 现金：¥${p.cash.toLocaleString()}`);
  receipts.push(`- 总资产：¥${(p.total_value || 0).toLocaleString()}`);
  receipts.push(`- 总盈亏：${p.total_pnl_pct || 0}%`);
  if (p.positions.length) {
    receipts.push('- 当前持仓：');
    p.positions.forEach((x, idx) => receipts.push(`  ${idx + 1}. ${x.code} ${x.name} | 成本${x.entry_price} | 现价${x.current_price} | 盈亏${x.pnl_pct}%`));
  } else {
    receipts.push('- 当前持仓：空仓');
  }
  return receipts.join('\n');
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const input = args.length ? args.join('\n') : fs.readFileSync(0, 'utf8');
  try {
    console.log(execute(input));
  } catch (e) {
    console.error('❌', e.message);
    process.exit(1);
  }
}

module.exports = { execute };
