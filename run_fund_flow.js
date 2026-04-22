#!/usr/bin/env node
const fs = require('fs');
const path = require('path');
const { collectAll } = require('./fund_flow/data_collector');
const { filterStocks, diversifyByIndustry } = require('./fund_flow/stock_filter');
const { scoreStock, loadEnabledConfig } = require('./fund_flow/strategy_resonance');
const { loadPortfolio, updateMarks } = require('./fund_flow/portfolio_manager');
const { timestampCN, todayCN, isTradingDay } = require('./utils/time_cn');

const BASE_DIR = __dirname;
const DATA_DIR = path.join(BASE_DIR, 'data');
const FF_DIR = path.join(DATA_DIR, 'fund_flow');
const REPORT = path.join(DATA_DIR, 'fund_flow_report.txt');
const JSON_REPORT = path.join(FF_DIR, 'latest_report.json');

function fmtYi(v) { return `${(+v / 1e8).toFixed(1)}亿`; }

async function main() {
  if (!isTradingDay()) {
    const msg = `⏭️ ${todayCN()} 非交易日，资金驱动策略跳过`;
    fs.writeFileSync(REPORT, msg);
    console.log(msg);
    return;
  }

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
  lines.push(`📊 资金驱动策略盘后选股报告 | ${todayCN()}`);
  lines.push(`生成时间：${timestampCN()}`);
  lines.push('');
  lines.push('🎯 策略逻辑：主池=启用项全部命中；观察池=少命中1项，或命中≥2项且总分达阈值');
  lines.push('四项条件：高质量涨停 + 缺口不回补 + 优质连阳 + 关键位放量突破');
  lines.push(`候选池：${pool.length}只 | 主池：${mainPool.length}只 | 观察池：${watchPool.length}只`);
  lines.push(`数据范围：专属目录 strategy_data，仅保留近30个交易日；日常盘后只增量更新当日数据`);
  lines.push('');
  lines.push('🧩 策略开关 (config/strategies_enabled.json)');
  lines.push(
    `  涨停:${enabled.limit_up_cn ? '✅' : '❌'}  缺口:${enabled.gap_fill_cn ? '✅' : '❌'}  连阳:${enabled.consecutive_yang_cn ? '✅' : '❌'}  突破:${enabled.breakout_cn ? '✅' : '❌'}  资金流:${enabled.fund_flow_cn ? '✅' : '❌'}  共振:${enabled.resonance_cn ? '✅' : '❌'}  | 阈值 主池≥${minMain} 观察池≥${minWatch}`
  );
  lines.push('');
  lines.push('💰 模拟仓概况');
  lines.push(`- 初始资金：100万`);
  lines.push(`- 现金：¥${(portfolio.cash || 1000000).toLocaleString()}`);
  lines.push(`- 总资产：¥${(portfolio.total_value || 1000000).toLocaleString()}`);
  lines.push(`- 总盈亏：${portfolio.total_pnl || 0} (${portfolio.total_pnl_pct || 0}%)`);
  lines.push('');

  lines.push('📦 当前持仓');
  if (portfolio.positions.length) {
    portfolio.positions.forEach((p, idx) => {
      lines.push(`${idx + 1}. ${p.code} ${p.name} | 成本${p.entry_price} | 现价${p.current_price} | 持仓市值¥${(p.market_value || 0).toLocaleString()} | 盈亏${p.pnl_pct}% ${p.alert ? '| ' + p.alert : ''}`);
    });
  } else {
    lines.push('- 当前空仓');
  }
  lines.push('');

  lines.push('🔥 主池（4项同时满足，才算正式信号）');
  if (!mainPool.length) lines.push('- 暂无');
  for (const [idx, s] of mainPool.entries()) {
    lines.push(`${idx + 1}. ${s.code} ${s.name} | ${s.industry} | 总分${s.score.totalScore} | 4项全中 | 流值${fmtYi(s.circ_mv || 0)}`);
    lines.push(`   涨停:${s.score.signals.limitUp.score} 缺口:${s.score.signals.gap.score} 连阳:${s.score.signals.yang.score} 突破:${s.score.signals.breakout.score} | 资金面:${s.score.netMain > 0 ? '净流入' : '偏弱'}${s.score.dragon ? ' | 上榜' : ''}`);
  }
  lines.push('');

  lines.push('👀 观察池（满足3项，或满足2项但强度较高）');
  if (!watchPool.length) lines.push('- 暂无');
  for (const [idx, s] of watchPool.entries()) {
    const missing = [];
    if (!s.score.signals.limitUp.hit) missing.push('高质量涨停');
    if (!s.score.signals.gap.hit) missing.push('缺口不回补');
    if (!s.score.signals.yang.hit) missing.push('优质连阳');
    if (!s.score.signals.breakout.hit) missing.push('关键位放量突破');
    lines.push(`${idx + 1}. ${s.code} ${s.name} | ${s.industry} | 总分${s.score.totalScore} | 命中${s.score.hits}/4项 | 缺：${missing.join('、') || '无'}`);
    lines.push(`   ${s.score.signals.limitUp.detail}；${s.score.signals.gap.detail}；${s.score.signals.yang.detail}；${s.score.signals.breakout.detail}`);
  }
  lines.push('');
  lines.push('📝 固定回复模板（请按这个格式回复 John4）');
  lines.push('【买入指令】');
  lines.push('BUY: 主池1 10%');
  lines.push('BUY: 观察池1 5%');
  lines.push('');
  lines.push('【卖出指令】');
  lines.push('SELL: 持仓1');
  lines.push('SELL: 600982');
  lines.push('');
  lines.push('【组合指令示例】');
  lines.push('BUY: 主池1 10%');
  lines.push('BUY: 观察池1 5%');
  lines.push('SELL: 持仓1');
  lines.push('');
  lines.push('【无操作】');
  lines.push('PASS');
  lines.push('');
  lines.push('【回复要求】');
  lines.push('- 每行只写1条指令');
  lines.push('- 严格使用 BUY: / SELL: / PASS');
  lines.push('- 不要写解释性文字');
  lines.push('');
  lines.push('规则：单只不超过10%，总持仓不超过5只；若持仓出现止损预警/止盈提示，优先处理。');

  const reportText = lines.join('\n');
  fs.mkdirSync(FF_DIR, { recursive: true });
  fs.writeFileSync(REPORT, reportText);
  fs.writeFileSync(JSON_REPORT, JSON.stringify({
    date: todayCN(),
    poolCount: pool.length,
    enabled,
    portfolio: { cash: portfolio.cash, total_value: portfolio.total_value, total_pnl: portfolio.total_pnl, total_pnl_pct: portfolio.total_pnl_pct, positions: portfolio.positions },
    mainPool: mainPool.map(x => ({ code: x.code, name: x.name, industry: x.industry, score: x.score })),
    watchPool: watchPool.map(x => ({ code: x.code, name: x.name, industry: x.industry, score: x.score }))
  }, null, 2));
  console.log(reportText);
}

main().catch(err => {
  const msg = `❌ 资金驱动策略运行失败: ${err.message}`;
  fs.writeFileSync(REPORT, msg);
  console.error(msg);
  process.exit(1);
});
