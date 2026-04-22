#!/usr/bin/env node
/**
 * 信号检测聚合层（向后兼容）
 *
 * 历史上本文件包含全部检测逻辑 + scoreStock。
 * 现已拆分为：
 *   - signal_limit_up.js
 *   - signal_gap.js
 *   - signal_consecutive_yang.js
 *   - signal_breakout.js
 *   - strategy_resonance.js（scoreStock，读取 config/strategies_enabled.json）
 *
 * 旧调用方仍然可以从这里导入相同接口。
 */

const { detectLimitUp } = require('./signal_limit_up');
const { detectGap } = require('./signal_gap');
const { detectConsecutiveYang } = require('./signal_consecutive_yang');
const { detectBreakout } = require('./signal_breakout');
const { scoreStock, loadEnabledConfig } = require('./strategy_resonance');

module.exports = {
  detectLimitUp,
  detectGap,
  detectConsecutiveYang,
  detectBreakout,
  scoreStock,
  loadEnabledConfig
};
