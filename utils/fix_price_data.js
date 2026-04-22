#!/usr/bin/env node

/**
 * 修复价格数据脚本
 * 将错误除以100的价格数据乘回来
 */

const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, '../data/stocks');

console.log('=== 修复价格数据 ===\n');

// 1. 修复 stock_list.json
const stockListPath = path.join(DATA_DIR, 'stock_list.json');
if (fs.existsSync(stockListPath)) {
  console.log('修复 stock_list.json...');
  const stockList = JSON.parse(fs.readFileSync(stockListPath, 'utf8'));
  
  stockList.stocks = stockList.stocks.map(s => ({
    ...s,
    price: s.price * 100,
    change_pct: s.change_pct * 100,
    change: s.change * 100,
    amplitude: s.amplitude * 100,
    high: s.high * 100,
    low: s.low * 100,
    open: s.open * 100,
    prev_close: s.prev_close * 100,
    pe: s.pe * 100,
    pb: s.pb * 100,
    turnover: s.turnover ? s.turnover * 100 : null
  }));
  
  fs.writeFileSync(stockListPath, JSON.stringify(stockList, null, 2));
  console.log(`✓ 修复了 ${stockList.stocks.length} 只股票的价格数据\n`);
}

// 2. 修复 universe.json
const universePath = path.join(DATA_DIR, 'universe.json');
if (fs.existsSync(universePath)) {
  console.log('修复 universe.json...');
  const universe = JSON.parse(fs.readFileSync(universePath, 'utf8'));
  
  Object.keys(universe.stocks).forEach(code => {
    const s = universe.stocks[code];
    s.price = s.price * 100;
    s.pe = s.pe * 100;
    s.pb = s.pb * 100;
  });
  
  fs.writeFileSync(universePath, JSON.stringify(universe, null, 2));
  console.log(`✓ 修复了 ${Object.keys(universe.stocks).length} 只股票的股票池数据\n`);
}

// 3. 修复 stock_scores.json
const scoresPath = path.join(DATA_DIR, 'stock_scores.json');
if (fs.existsSync(scoresPath)) {
  console.log('修复 stock_scores.json...');
  const data = JSON.parse(fs.readFileSync(scoresPath, 'utf8'));
  
  data.scores = data.scores.map(s => ({
    ...s,
    price: s.price * 100,
    pe: s.pe ? s.pe * 100 : null,
    pb: s.pb ? s.pb * 100 : null
  }));
  
  fs.writeFileSync(scoresPath, JSON.stringify(data, null, 2));
  console.log(`✓ 修复了 ${data.scores.length} 只股票的评分数据\n`);
}

// 4. 修复 selected_portfolio.json
const portfolioPath = path.join(__dirname, '../data/selected_portfolio.json');
if (fs.existsSync(portfolioPath)) {
  console.log('修复 selected_portfolio.json...');
  const portfolio = JSON.parse(fs.readFileSync(portfolioPath, 'utf8'));
  
  portfolio.portfolio = portfolio.portfolio.map(p => ({
    ...p,
    price: p.price * 100
  }));
  
  fs.writeFileSync(portfolioPath, JSON.stringify(portfolio, null, 2));
  console.log(`✓ 修复了 ${portfolio.portfolio.length} 只股票的组合数据\n`);
}

console.log('✓ 价格数据修复完成\n');
console.log('注意：周一开盘后建议重新采集数据以确保准确性');
