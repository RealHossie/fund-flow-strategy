#!/usr/bin/env node
/**
 * 关键位放量突破检测
 * 逻辑：放量2倍 + 换手3-15% + 突破60日高点 或 横盘整理 或 缺口突破
 * 满分 25 分
 */

function avg(arr) { return arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0; }
function max(arr) { return arr.length ? Math.max(...arr) : 0; }
function min(arr) { return arr.length ? Math.min(...arr) : 0; }

function detectBreakout(dailyData, turnoverRate = null) {
  const data = (dailyData || []).slice(-80);
  if (data.length < 25) return { hit: false, score: 0, detail: '数据不足' };
  const d = data[data.length - 1];
  const vol20 = avg(data.slice(-21, -1).map(x => +x.volume || 0));
  const volumeOk = (+d.volume) >= vol20 * 2;
  const turnOk = turnoverRate == null || (turnoverRate >= 3 && turnoverRate <= 15);
  const prev60High = max(data.slice(-61, -1).map(x => +x.high || 0));
  const prev20CloseHigh = max(data.slice(-21, -1).map(x => +x.close || 0));
  const prev20High = max(data.slice(-21, -1).map(x => +x.high || 0));
  const prev20Low = min(data.slice(-21, -1).map(x => +x.low || 0));
  const amp20 = prev20Low > 0 ? (prev20High - prev20Low) / prev20Low : 999;
  const breakout60 = +d.close > prev60High;
  const platform = +d.close > prev20CloseHigh && amp20 < 0.15;
  let gapBreak = false;
  for (let i = data.length - 25; i < data.length - 1; i++) {
    if (i > 0 && +data[i].high < +data[i - 1].low && +d.close > +data[i - 1].low) {
      gapBreak = true;
      break;
    }
  }
  if (volumeOk && turnOk && (breakout60 || platform || gapBreak)) {
    return {
      hit: true,
      score: 25,
      detail: `关键位放量突破，量能${((+d.volume / vol20) || 0).toFixed(2)}倍`
    };
  }
  return { hit: false, score: 0, detail: '无关键位置有效放量突破' };
}

module.exports = { detectBreakout };
