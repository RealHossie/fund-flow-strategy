#!/usr/bin/env node
const fs = require('fs');
const path = require('path');
const { todayCN, timeCN } = require('../utils/time_cn');

const FILE = path.join(__dirname, '../data/portfolio/fund_flow_portfolio.json');
const TRADES_FILE = path.join(__dirname, `../data/trades/fund_flow_trades_${todayCN()}.json`);

const RULE = {
  buy_commission: 0.00025,
  sell_commission: 0.00025,
  stamp_tax: 0.0005,
  transfer_fee: 0.00001,
  min_commission: 5
};

function ensureDir(file) { fs.mkdirSync(path.dirname(file), { recursive: true }); }
function readJSON(file, fallback) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; } }
function writeJSON(file, data) { ensureDir(file); fs.writeFileSync(file, JSON.stringify(data, null, 2)); }
function calcBuyCost(amount) { return +(Math.max(amount * RULE.buy_commission, RULE.min_commission) + amount * RULE.transfer_fee).toFixed(2); }
function calcSellCost(amount) { return +(Math.max(amount * RULE.sell_commission, RULE.min_commission) + amount * (RULE.transfer_fee + RULE.stamp_tax)).toFixed(2); }

function loadPortfolio() {
  const p = readJSON(FILE, null);
  if (p) return p;
  const init = { initial_cash: 1000000, cash: 1000000, total_trade_cost: 0, created: todayCN(), last_update: todayCN(), positions: [] };
  writeJSON(FILE, init);
  return init;
}

function savePortfolio(p) { p.last_update = todayCN(); writeJSON(FILE, p); }
function recordTrade(t) { const arr = readJSON(TRADES_FILE, []); arr.push({ ...t, time: timeCN(), date: todayCN() }); writeJSON(TRADES_FILE, arr); }

function buy(code, name, price, weightPct) {
  const p = loadPortfolio();
  if (p.positions.length >= 5) throw new Error('最多持有5只股票');
  if (p.positions.find(x => x.code === code)) throw new Error('该股票已持有');
  if (weightPct > 10) throw new Error('单只仓位不能超过10%');
  const targetAmount = p.initial_cash * (weightPct / 100);
  const shares = Math.floor(targetAmount / price / 100) * 100;
  if (shares <= 0) throw new Error('资金不足以买入1手');
  const amount = +(shares * price).toFixed(2);
  const cost = calcBuyCost(amount);
  if (amount + cost > p.cash) throw new Error('现金不足');
  p.cash = +(p.cash - amount - cost).toFixed(2);
  p.total_trade_cost = +(p.total_trade_cost + cost).toFixed(2);
  p.positions.push({ code, name, entry_price: price, current_price: price, shares, amount, entry_date: todayCN(), pnl_pct: 0, alert: null });
  savePortfolio(p); recordTrade({ action: 'buy', code, name, price, shares, amount, cost, weightPct });
  return p;
}

function sell(code, price = null) {
  const p = loadPortfolio();
  const idx = p.positions.findIndex(x => x.code === code);
  if (idx < 0) throw new Error('未持有该股票');
  const pos = p.positions[idx];
  const px = price || pos.current_price || pos.entry_price;
  const amount = +(pos.shares * px).toFixed(2);
  const cost = calcSellCost(amount);
  p.cash = +(p.cash + amount - cost).toFixed(2);
  p.total_trade_cost = +(p.total_trade_cost + cost).toFixed(2);
  p.positions.splice(idx, 1);
  savePortfolio(p); recordTrade({ action: 'sell', code, name: pos.name, price: px, shares: pos.shares, amount, cost });
  return p;
}

function updateMarks(priceMap = {}) {
  const p = loadPortfolio();
  let marketValue = 0;
  for (const pos of p.positions) {
    const px = +(priceMap[pos.code] || pos.current_price || pos.entry_price);
    pos.current_price = px;
    pos.market_value = +(px * pos.shares).toFixed(2);
    pos.pnl = +(pos.market_value - pos.amount).toFixed(2);
    pos.pnl_pct = +((pos.market_value - pos.amount) / pos.amount * 100).toFixed(2);
    pos.alert = pos.pnl_pct <= -5 ? '止损预警' : pos.pnl_pct >= 10 ? '止盈提示' : null;
    marketValue += pos.market_value;
  }
  p.market_value = +marketValue.toFixed(2);
  p.total_value = +(p.cash + marketValue).toFixed(2);
  p.total_pnl = +(p.total_value - p.initial_cash - p.total_trade_cost).toFixed(2);
  p.total_pnl_pct = +((p.total_pnl / p.initial_cash) * 100).toFixed(2);
  savePortfolio(p);
  return p;
}

module.exports = { loadPortfolio, savePortfolio, buy, sell, updateMarks, calcBuyCost, calcSellCost };
