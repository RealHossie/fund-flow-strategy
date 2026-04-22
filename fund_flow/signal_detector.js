#!/usr/bin/env node
function avg(arr) { return arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0; }
function max(arr) { return arr.length ? Math.max(...arr) : 0; }
function min(arr) { return arr.length ? Math.min(...arr) : 0; }

function detectLimitUp(dailyData, turnoverRate = null) {
  const data = dailyData.slice(-20);
  for (let i = 5; i < data.length; i++) {
    const d = data[i];
    const prev = data[i - 1];
    const volAvg5 = avg(data.slice(i - 5, i).map(x => +x.volume || 0));
    const isLimit = (+d.close) >= (+prev.close) * 1.098;
    const volOk = (+d.volume) >= volAvg5 * 1.5;
    const isOneWord = +d.open === +d.close && +d.close === +d.high;
    const turnOk = turnoverRate == null || turnoverRate < 15;
    if (isLimit && volOk && !isOneWord && turnOk) {
      const after = data.slice(i + 1);
      const lowest = after.length ? min(after.map(x => +x.low)) : +d.close;
      const holdOk = lowest >= (+d.close) * 0.95;
      if (holdOk) return { hit: true, score: 30, detail: `20日内涨停，放量${((+d.volume / volAvg5) || 0).toFixed(2)}倍，涨停后未明显破位` };
    }
  }
  return { hit: false, score: 0, detail: '无高质量涨停信号' };
}

function detectGap(dailyData) {
  const data = dailyData.slice(-20);
  for (let i = 5; i < data.length - 3; i++) {
    const prev = data[i - 1], d = data[i];
    const gap = (+d.low - +prev.high) / (+prev.high || 1);
    const volAvg5 = avg(data.slice(i - 5, i).map(x => +x.volume || 0));
    if (+d.low > +prev.high && gap >= 0.01 && (+d.volume) >= volAvg5 * 1.2) {
      const next3 = data.slice(i + 1, i + 4);
      if (next3.length === 3 && next3.every(x => +x.low > +prev.high)) {
        return { hit: true, score: 20, detail: `存在向上缺口，幅度${(gap * 100).toFixed(2)}%，3天未回补` };
      }
    }
  }
  return { hit: false, score: 0, detail: '无有效缺口信号' };
}

function detectConsecutiveYang(dailyData) {
  const data = dailyData.slice(-10);
  if (data.length < 4) return { hit: false, score: 0, detail: '数据不足' };
  for (let start = Math.max(0, data.length - 6); start <= data.length - 4; start++) {
    const seq = data.slice(start, start + 4);
    const gains = [];
    let ok = true;
    for (let i = 0; i < seq.length; i++) {
      const d = seq[i];
      const prevClose = i === 0 ? (data[start - 1] ? +data[start - 1].close : +d.open) : +seq[i - 1].close;
      const range = (+d.high) - (+d.low);
      const bodyRatio = range > 0 ? ((+d.close) - (+d.open)) / range : 0;
      const gain = ((+d.close) - prevClose) / (prevClose || 1);
      gains.push(gain);
      if (!(+d.close > +d.open && bodyRatio >= 0.6 && +d.low >= prevClose)) ok = false;
      if (i > 0 && !((gain > gains[i - 1]) && (+d.volume > +seq[i - 1].volume) && (+d.close > +seq[i - 1].close))) ok = false;
    }
    if (ok && gains[0] >= 0.01) return { hit: true, score: 25, detail: `出现4连阳，涨幅与成交量逐日递增` };
  }
  return { hit: false, score: 0, detail: '无标准优质连阳' };
}

function detectBreakout(dailyData, turnoverRate = null) {
  const data = dailyData.slice(-80);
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
    if (i > 0 && +data[i].high < +data[i - 1].low && +d.close > +data[i - 1].low) { gapBreak = true; break; }
  }
  if (volumeOk && turnOk && (breakout60 || platform || gapBreak)) {
    return { hit: true, score: 25, detail: `关键位放量突破，量能${((+d.volume / vol20) || 0).toFixed(2)}倍` };
  }
  return { hit: false, score: 0, detail: '无关键位置有效放量突破' };
}

function scoreStock(stock) {
  const hist = (stock.history || []).sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const turnoverRate = +(stock.turnover_rate ?? stock.daily_basic?.turnover_rate ?? 0);
  const signals = {
    limitUp: detectLimitUp(hist, turnoverRate),
    gap: detectGap(hist),
    yang: detectConsecutiveYang(hist),
    breakout: detectBreakout(hist, turnoverRate)
  };
  const hits = Object.values(signals).filter(s => s.hit).length;
  const fundRows = stock.moneyflow || [];
  const netMain = fundRows.slice(-3).reduce((s, r) => s + ((+r.buy_lg_amount || 0) - (+r.sell_lg_amount || 0) + (+r.buy_elg_amount || 0) - (+r.sell_elg_amount || 0)), 0);
  const dragon = (stock.top_list || []).length > 0;
  let total = signals.limitUp.score + signals.gap.score + signals.yang.score + signals.breakout.score;
  if (netMain > 0) total += 5;
  if (dragon) total += 5;

  let bucket = 'discard';
  if (hits === 4) bucket = 'main';
  else if (hits === 3) bucket = 'watch';
  else if (hits === 2 && total >= 60) bucket = 'watch';

  return { totalScore: total, bucket, hits, netMain, dragon, signals };
}

module.exports = { detectLimitUp, detectGap, detectConsecutiveYang, detectBreakout, scoreStock };
