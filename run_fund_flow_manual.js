#!/usr/bin/env node
/**
 * 手动跑资金驱动策略，支持指定交易日
 * 用法: node run_fund_flow_manual.js [YYYYMMDD]
 */
const fs = require('fs');
const path = require('path');
const { collectAll } = require('./fund_flow/data_collector');
const { filterStocks, diversifyByIndustry } = require('./fund_flow/stock_filter');
const { scoreStock, loadEnabledConfig } = require('./fund_flow/strategy_resonance');
const { loadPortfolio, updateMarks } = require('./fund_flow/portfolio_manager');
const { timestampCN, todayCN, lastTradingDay, hourCN } = require('./utils/time_cn');

const DATA_DIR = path.join(__dirname, 'data');
const FF_DIR = path.join(DATA_DIR, 'fund_flow');
const REPORT = path.join(DATA_DIR, 'fund_flow_report.txt');
const JSON_REPORT = path.join(FF_DIR, 'latest_report.json');

function fmtYi(v) { return (+(v) / 1e8).toFixed(1) + '亿'; }

// 获取有效交易日：如果指定了日期用指定的，否则盘前用上一个交易日
function getEffectiveDate() {
  const arg = process.argv[2];
  if (arg && /^\d{8}$/.test(arg)) return arg;
  const hour = hourCN();
  if (hour < 16) {
    // 盘前/盘中，用上一个交易日
    const today = todayCN();
    const y = parseInt(today.slice(0, 4));
    const m = parseInt(today.slice(4, 6)) - 1;
    const d = parseInt(today.slice(6, 8));
    const prev = new Date(Date.UTC(y, m, d - 1));
    const prevStr = prev.getUTCFullYear() + String(prev.getUTCMonth() + 1).padStart(2, '0') + String(prev.getUTCDate()).padStart(2, '0');
    return lastTradingDay(prevStr);
  }
  return lastTradingDay(todayCN());
}

async function main() {
  const tradeDate = getEffectiveDate();
  console.log('📅 使用交易日:', tradeDate);

  const enabled = loadEnabledConfig();
  const minMain = enabled.min_main_score || 60;
  const minWatch = enabled.min_watch_score || 40;

  const dataset = await collectAll({ lookback: 30 });
  const pool = filterStocks(dataset.stocks).filter(s => (s.history || []).length >= 25);
  const scored = pool.map(s => ({ ...s, score: scoreStock(s, enabled) }))
    .filter(s => s.score.bucket !== 'discard')
    .sort((a, b) => b.score.totalScore - a.score.totalScore);

  const mainPool = diversifyByIndustry(
    scored.filter(x => x.score.bucket === 'main' && x.score.totalScore >= minMain),
    2
  ).slice(0, 10);
  const watchPool = diversifyByIndustry(
    scored.filter(x => x.score.bucket === 'watch' && x.score.totalScore >= minWatch),
    2
  ).slice(0, 12);

  const priceMap = Object.fromEntries(dataset.stocks.map(s => [s.code, +(s.price || s.history?.slice(-1)[0]?.close || 0)]));
  const portfolio = updateMarks(priceMap);

  const lines = [];
  lines.push('📊 资金驱动策略盘后选股报告 | ' + tradeDate);
  lines.push('生成时间：' + timestampCN());
  lines.push('');
  lines.push('🎯 策略逻辑：主池=启用项全部命中；观察池=少命中1项，或命中≥2项且总分达阈值');
  lines.push('四项条件：高质量涨停 + 缺口不回补 + 优质连阳 + 关键位放量突破');
  lines.push('候选池：' + pool.length + '只 | 主池：' + mainPool.length + '只 | 观察池：' + watchPool.length + '只');
  lines.push('数据范围：专属目录 strategy_data，仅保留近30个交易日；日常盘后只增量更新当日数据');
  lines.push('');
  lines.push('🧩 策略开关 (config/strategies_enabled.json)');
  lines.push(
    '  涨停:' + (enabled.limit_up_cn ? '✅' : '❌') +
    '  缺口:' + (enabled.gap_fill_cn ? '✅' : '❌') +
    '  连阳:' + (enabled.consecutive_yang_cn ? '✅' : '❌') +
    '  突破:' + (enabled.breakout_cn ? '✅' : '❌') +
    '  资金流:' + (enabled.fund_flow_cn ? '✅' : '❌') +
    '  共振:' + (enabled.resonance_cn ? '✅' : '❌') +
    '  | 阈值 主池≥' + minMain + ' 观察池≥' + minWatch
  );
  lines.push('');
  lines.push('💰 模拟仓概况');
  lines.push('- 初始资金：100万');
  lines.push('- 现金：¥' + (portfolio.cash || 1000000).toLocaleString());
  lines.push('- 总资产：¥' + (portfolio.total_value || 1000000).toLocaleString());
  lines.push('- 总盈亏：' + (portfolio.total_pnl || 0) + ' (' + (portfolio.total_pnl_pct || 0) + '%)');
  lines.push('');

  lines.push('📦 当前持仓');
  if (portfolio.positions.length) {
    portfolio.positions.forEach(function(p, idx) {
      lines.push((idx + 1) + '. ' + p.code + ' ' + p.name + ' | 成本' + p.entry_price + ' | 现价' + p.current_price + ' | 持仓市值¥' + (p.market_value || 0).toLocaleString() + ' | 盈亏' + p.pnl_pct + '% ' + (p.alert ? '| ' + p.alert : ''));
    });
  } else {
    lines.push('- 当前空仓');
  }
  lines.push('');

  lines.push('🔥 主池（4项同时满足，才算正式信号）');
  if (!mainPool.length) lines.push('- 暂无');
  mainPool.forEach(function(s, idx) {
    lines.push((idx + 1) + '. ' + s.code + ' ' + s.name + ' | ' + s.industry + ' | 总分' + s.score.totalScore + ' | 4项全中 | 流值' + fmtYi(s.circ_mv || 0));
    lines.push('   涨停:' + s.score.signals.limitUp.score + ' 缺口:' + s.score.signals.gap.score + ' 连阳:' + s.score.signals.yang.score + ' 突破:' + s.score.signals.breakout.score + ' | 资金面:' + (s.score.netMain > 0 ? '净流入' : '偏弱') + (s.score.dragon ? ' | 上榜' : ''));
  });
  lines.push('');

  lines.push('👀 观察池（满足3项，或满足2项但强度较高）');
  if (!watchPool.length) lines.push('- 暂无');
  watchPool.forEach(function(s, idx) {
    var missing = [];
    if (!s.score.signals.limitUp.hit) missing.push('高质量涨停');
    if (!s.score.signals.gap.hit) missing.push('缺口不回补');
    if (!s.score.signals.yang.hit) missing.push('优质连阳');
    if (!s.score.signals.breakout.hit) missing.push('关键位放量突破');
    lines.push((idx + 1) + '. ' + s.code + ' ' + s.name + ' | ' + s.industry + ' | 总分' + s.score.totalScore + ' | 命中' + s.score.hits + '/4项 | 缺：' + (missing.join('、') || '无'));
    lines.push('   ' + s.score.signals.limitUp.detail + '；' + s.score.signals.gap.detail + '；' + s.score.signals.yang.detail + '；' + s.score.signals.breakout.detail);
  });
  lines.push('');
  lines.push('📝 固定回复模板（请按这个格式回复 John4）');
  lines.push('【买入指令】\nBUY: 主池1 10%\nBUY: 观察池1 5%');
  lines.push('\n【卖出指令】\nSELL: 持仓1\nSELL: 600982');
  lines.push('\n【组合指令示例】\nBUY: 主池1 10%\nBUY: 观察池1 5%\nSELL: 持仓1');
  lines.push('\n【无操作】\nPASS');
  lines.push('\n【回复要求】\n- 每行只写1条指令\n- 严格使用 BUY: / SELL: / PASS\n- 不要写解释性文字');
  lines.push('\n规则：单只不超过10%，总持仓不超过5只；若持仓出现止损预警/止盈提示，优先处理。');

  var reportText = lines.join('\n');
  fs.mkdirSync(FF_DIR, { recursive: true });
  fs.writeFileSync(REPORT, reportText);
  fs.writeFileSync(JSON_REPORT, JSON.stringify({ date: tradeDate, poolCount: pool.length, mainPool: mainPool.map(function(x) { return { code: x.code, name: x.name, industry: x.industry, score: x.score }; }), watchPool: watchPool.map(function(x) { return { code: x.code, name: x.name, industry: x.industry, score: x.score }; }) }, null, 2));
  console.log(reportText);
}

main().catch(function(err) {
  var msg = '❌ 资金驱动策略运行失败: ' + err.message;
  fs.writeFileSync(REPORT, msg);
  console.error(msg);
  process.exit(1);
});
