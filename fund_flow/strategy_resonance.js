#!/usr/bin/env node
/**
 * 四项共振策略（核心）
 * 复用 data_collector.js 的数据结构（history / moneyflow / top_list / daily_basic）
 *
 * 评分逻辑：
 *  - 各分项信号：limit_up_cn / gap_fill_cn / consecutive_yang_cn / breakout_cn
 *  - 资金面加分：fund_flow_cn —— 近3日主力净流入 > 0 → +5
 *  - 龙虎榜加分：上榜 → +5
 *  - 主开关：resonance_cn —— 关闭后整个策略不出信号
 *
 * 桶（bucket）划分：
 *  - main：4 项启用的信号全部命中
 *  - watch：命中 3 项；或命中 2 项且总分 ≥ min_main_score（默认60）
 *  - discard：其它
 * 注：被禁用的策略既不计入 hits，也不进入总分。
 */

const fs = require('fs');
const path = require('path');

const { detectLimitUp } = require('./signal_limit_up');
const { detectGap } = require('./signal_gap');
const { detectConsecutiveYang } = require('./signal_consecutive_yang');
const { detectBreakout } = require('./signal_breakout');

const CONFIG_FILE = path.join(__dirname, '..', 'config', 'strategies_enabled.json');

const DEFAULT_CONFIG = {
  limit_up_cn: true,
  gap_fill_cn: true,
  consecutive_yang_cn: true,
  breakout_cn: true,
  fund_flow_cn: true,
  resonance_cn: true,
  min_main_score: 60,
  min_watch_score: 40
};

function loadEnabledConfig() {
  try {
    const raw = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
    return { ...DEFAULT_CONFIG, ...raw };
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

const ZERO_SIGNAL = { hit: false, score: 0, detail: '已禁用' };

function scoreStock(stock, configOverride = null) {
  const config = configOverride || loadEnabledConfig();

  // 主开关关闭：整个策略不出信号
  if (!config.resonance_cn) {
    return {
      totalScore: 0,
      bucket: 'discard',
      hits: 0,
      enabledCount: 0,
      netMain: 0,
      dragon: false,
      signals: {
        limitUp: { ...ZERO_SIGNAL, detail: '共振策略已禁用' },
        gap: { ...ZERO_SIGNAL, detail: '共振策略已禁用' },
        yang: { ...ZERO_SIGNAL, detail: '共振策略已禁用' },
        breakout: { ...ZERO_SIGNAL, detail: '共振策略已禁用' }
      },
      enabled: { ...config }
    };
  }

  const hist = (stock.history || []).slice().sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const turnoverRate = +(stock.turnover_rate ?? stock.daily_basic?.turnover_rate ?? 0);

  const signals = {
    limitUp: config.limit_up_cn ? detectLimitUp(hist, turnoverRate) : { ...ZERO_SIGNAL },
    gap: config.gap_fill_cn ? detectGap(hist) : { ...ZERO_SIGNAL },
    yang: config.consecutive_yang_cn ? detectConsecutiveYang(hist) : { ...ZERO_SIGNAL },
    breakout: config.breakout_cn ? detectBreakout(hist, turnoverRate) : { ...ZERO_SIGNAL }
  };

  const enabledFlags = [config.limit_up_cn, config.gap_fill_cn, config.consecutive_yang_cn, config.breakout_cn];
  const enabledCount = enabledFlags.filter(Boolean).length;

  const enabledSignals = [
    config.limit_up_cn ? signals.limitUp : null,
    config.gap_fill_cn ? signals.gap : null,
    config.consecutive_yang_cn ? signals.yang : null,
    config.breakout_cn ? signals.breakout : null
  ].filter(Boolean);

  const hits = enabledSignals.filter(s => s.hit).length;
  let total = enabledSignals.reduce((sum, s) => sum + (s.score || 0), 0);

  const fundRows = stock.moneyflow || [];
  const netMain = fundRows.slice(-3).reduce(
    (s, r) => s + ((+r.buy_lg_amount || 0) - (+r.sell_lg_amount || 0) + (+r.buy_elg_amount || 0) - (+r.sell_elg_amount || 0)),
    0
  );
  const dragon = (stock.top_list || []).length > 0;

  if (config.fund_flow_cn && netMain > 0) total += 5;
  if (dragon) total += 5;

  let bucket = 'discard';
  if (enabledCount > 0) {
    if (hits === enabledCount) {
      bucket = 'main';
    } else if (enabledCount >= 3 && hits === enabledCount - 1) {
      // 启用4项时命中3项 / 启用3项时命中2项 → watch
      bucket = 'watch';
    } else if (hits >= 2 && total >= (config.min_main_score || 60)) {
      bucket = 'watch';
    }
  }

  return {
    totalScore: total,
    bucket,
    hits,
    enabledCount,
    netMain,
    dragon,
    signals,
    enabled: { ...config }
  };
}

module.exports = {
  scoreStock,
  loadEnabledConfig,
  DEFAULT_CONFIG
};
