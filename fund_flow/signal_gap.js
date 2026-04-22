#!/usr/bin/env node
/**
 * 缺口不补检测
 * 逻辑：向上跳空≥1% + 放量≥1.2倍 + 缺口后3根K线完全不补
 * 满分 20 分
 */

function avg(arr) { return arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0; }

function detectGap(dailyData) {
  const data = (dailyData || []).slice(-20);
  for (let i = 5; i < data.length - 3; i++) {
    const prev = data[i - 1];
    const d = data[i];
    const gap = (+d.low - +prev.high) / (+prev.high || 1);
    const volAvg5 = avg(data.slice(i - 5, i).map(x => +x.volume || 0));
    if (+d.low > +prev.high && gap >= 0.01 && (+d.volume) >= volAvg5 * 1.2) {
      const next3 = data.slice(i + 1, i + 4);
      if (next3.length === 3 && next3.every(x => +x.low > +prev.high)) {
        return {
          hit: true,
          score: 20,
          detail: `存在向上缺口，幅度${(gap * 100).toFixed(2)}%，3天未回补`
        };
      }
    }
  }
  return { hit: false, score: 0, detail: '无有效缺口信号' };
}

module.exports = { detectGap };
