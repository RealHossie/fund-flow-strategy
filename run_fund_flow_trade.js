#!/usr/bin/env node
const fs = require('fs');
const path = require('path');
const { buy, sell, loadPortfolio, updateMarks } = require('./fund_flow/portfolio_manager');

const stockListFile = path.join(__dirname, 'data/stocks/stock_list.json');
const stocks = fs.existsSync(stockListFile) ? JSON.parse(fs.readFileSync(stockListFile, 'utf8')).stocks || [] : [];
const stockMap = new Map(stocks.map(s => [s.code, s]));

function usage() {
  console.log('用法:');
  console.log('  node run_fund_flow_trade.js buy 600519 10');
  console.log('  node run_fund_flow_trade.js sell 600519');
  console.log('  node run_fund_flow_trade.js status');
}

const action = process.argv[2];
const code = process.argv[3];
const arg = process.argv[4];

try {
  if (action === 'buy') {
    const s = stockMap.get(code);
    if (!s) throw new Error('找不到股票代码');
    const weight = +arg;
    const p = buy(code, s.name, +(s.price || 0), weight);
    console.log(`✅ 买入完成: ${code} ${s.name} 仓位${weight}% 价格${s.price}`);
    console.log(`现金余额: ¥${p.cash}`);
  } else if (action === 'sell') {
    const s = stockMap.get(code) || {};
    const p = sell(code, +(s.price || 0) || null);
    console.log(`✅ 卖出完成: ${code}`);
    console.log(`现金余额: ¥${p.cash}`);
  } else if (action === 'status') {
    const priceMap = Object.fromEntries(stocks.map(s => [s.code, +(s.price || 0)]));
    const p = updateMarks(priceMap);
    console.log(JSON.stringify(p, null, 2));
  } else {
    usage();
    process.exit(1);
  }
} catch (e) {
  console.error('❌', e.message);
  process.exit(1);
}
