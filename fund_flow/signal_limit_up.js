#!/usr/bin/env node
/**
 * 高质量涨停板检测
 * 逻辑：20日内出现涨停 + 放量≥1.5倍 + 非一字板 + 换手率<15% + 涨停后5日未破位5%
 * 满分 30 分
 */

function avg(arr) { return arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0; }
function min(arr) { return arr.length ? Math.min(...arr) : 0; }

function detectLimitUp(dailyData, turnoverRate = null) {
  const data = (dailyData || []).slice(-20);
  for (let i = 5; i < data.length; i++) {
    const d = data[i];
    const prev = data[i - 1];
    const volAvg5 = avg(data.slice(i - 5, i).map(x => +x.volume || 0));
    const isLimit = (+d.close) >= (+prev.close) * 1.098;
    const volOk = (+d.volume) >= volAvg5 * 1.5;
    const isOneWord = +d.open === +d.close && +d.close === +d.high;
    const turnOk = turnoverRate == null || turnoverRate < 15;
    if (isLimit && volOk && !isOneWord && turnOk) {
      const after = data.slice(i + 1, i + 6);
      const lowest = after.length ? min(after.map(x => +x.low)) : +d.close;
      const holdOk = lowest >= (+d.close) * 0.95;
      if (holdOk) {
        return {
          hit: true,
          score: 30,
          detail: `20日内涨停，放量${((+d.volume / volAvg5) || 0).toFixed(2)}倍，涨停后未明显破位`
        };
      }
    }
  }
  return { hit: false, score: 0, detail: '无高质量涨停信号' };
}

module.exports = { detectLimitUp };
