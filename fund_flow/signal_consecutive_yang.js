#!/usr/bin/env node
/**
 * 优质连阳检测
 * 逻辑：4连阳 + 实体比≥60% + 涨幅/成交量逐日递增
 * 满分 25 分
 */

function detectConsecutiveYang(dailyData) {
  const data = (dailyData || []).slice(-10);
  if (data.length < 4) return { hit: false, score: 0, detail: '数据不足' };
  for (let start = Math.max(0, data.length - 6); start <= data.length - 4; start++) {
    const seq = data.slice(start, start + 4);
    const gains = [];
    let ok = true;
    for (let i = 0; i < seq.length; i++) {
      const d = seq[i];
      const prevClose = i === 0
        ? (data[start - 1] ? +data[start - 1].close : +d.open)
        : +seq[i - 1].close;
      const range = (+d.high) - (+d.low);
      const bodyRatio = range > 0 ? ((+d.close) - (+d.open)) / range : 0;
      const gain = ((+d.close) - prevClose) / (prevClose || 1);
      gains.push(gain);
      if (!(+d.close > +d.open && bodyRatio >= 0.6 && +d.low >= prevClose)) ok = false;
      if (i > 0 && !((gain > gains[i - 1]) && (+d.volume > +seq[i - 1].volume) && (+d.close > +seq[i - 1].close))) ok = false;
    }
    if (ok && gains[0] >= 0.01) {
      return { hit: true, score: 25, detail: '出现4连阳，涨幅与成交量逐日递增' };
    }
  }
  return { hit: false, score: 0, detail: '无标准优质连阳' };
}

module.exports = { detectConsecutiveYang };
