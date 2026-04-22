#!/usr/bin/env node
/**
 * 盘中信号引擎 v2
 * 结合历史K线技术指标 + 实时行情生成买卖信号
 */

const fs = require('fs');
const path = require('path');

const STOCKS_DIR = path.join(__dirname, '../data/stocks');

/**
 * 读取个股历史K线（最近N天）
 */
function loadHistory(code, days = 60) {
  const filePath = path.join(STOCKS_DIR, `${code}_history.json`);
  if (!fs.existsSync(filePath)) return null;
  const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  const history = data.history || [];
  return history.slice(-days);
}

/**
 * 计算简单移动平均线
 */
function calcMA(closes, period) {
  if (closes.length < period) return null;
  const slice = closes.slice(-period);
  return slice.reduce((s, v) => s + v, 0) / period;
}

/**
 * 计算MACD (12, 26, 9)
 */
function calcMACD(closes) {
  if (closes.length < 35) return null;
  
  let ema12 = closes[0], ema26 = closes[0];
  const difs = [];
  
  for (let i = 0; i < closes.length; i++) {
    ema12 = ema12 * (11/13) + closes[i] * (2/13);
    ema26 = ema26 * (25/27) + closes[i] * (2/27);
    difs.push(ema12 - ema26);
  }
  
  let dea = difs[0];
  for (let i = 0; i < difs.length; i++) {
    dea = dea * (8/10) + difs[i] * (2/10);
  }
  
  const dif = difs[difs.length - 1];
  const prevDif = difs[difs.length - 2];
  
  // 前一天的DEA
  let prevDea = difs[0];
  for (let i = 0; i < difs.length - 1; i++) {
    prevDea = prevDea * (8/10) + difs[i] * (2/10);
  }
  
  return { dif, dea, macd: (dif - dea) * 2, prevDif, prevDea };
}

/**
 * 计算RSI
 */
function calcRSI(closes, period = 14) {
  if (closes.length < period + 1) return null;
  
  let avgGain = 0, avgLoss = 0;
  for (let i = 1; i <= period; i++) {
    const change = closes[closes.length - period - 1 + i] - closes[closes.length - period - 1 + i - 1];
    if (change > 0) avgGain += change;
    else avgLoss += Math.abs(change);
  }
  avgGain /= period;
  avgLoss /= period;
  
  if (avgLoss === 0) return 100;
  const rs = avgGain / avgLoss;
  return 100 - (100 / (1 + rs));
}

/**
 * 计算布林带
 */
function calcBoll(closes, period = 20) {
  if (closes.length < period) return null;
  const slice = closes.slice(-period);
  const ma = slice.reduce((s, v) => s + v, 0) / period;
  const std = Math.sqrt(slice.reduce((s, v) => s + (v - ma) ** 2, 0) / period);
  return { upper: ma + 2 * std, mid: ma, lower: ma - 2 * std };
}

/**
 * 计算成交量比（今日量 vs 5日均量）
 */
function calcVolumeRatio(volumes, todayVolume) {
  if (volumes.length < 5) return null;
  const avg5 = volumes.slice(-5).reduce((s, v) => s + v, 0) / 5;
  if (avg5 === 0) return null;
  return todayVolume / avg5;
}

/**
 * 找支撑位和阻力位（近20天高低点）
 */
function findSupportResistance(history) {
  if (history.length < 10) return { support: null, resistance: null };
  const recent = history.slice(-20);
  const lows = recent.map(k => k.low);
  const highs = recent.map(k => k.high);
  return {
    support: Math.min(...lows),
    resistance: Math.max(...highs)
  };
}

/**
 * 综合信号生成
 */
function generateSignal(code, realtime, score) {
  const history = loadHistory(code, 60);
  if (!history || history.length < 30) {
    return { action: 'hold', strength: 0, reasons: ['历史数据不足'] };
  }
  
  const closes = history.map(k => k.close);
  const volumes = history.map(k => k.volume);
  const price = realtime.price;
  const changePct = realtime.change_pct;
  const todayVolume = realtime.volume;
  
  // 计算技术指标
  const ma5 = calcMA(closes, 5);
  const ma10 = calcMA(closes, 10);
  const ma20 = calcMA(closes, 20);
  const macd = calcMACD(closes);
  const rsi = calcRSI(closes);
  const boll = calcBoll(closes);
  const volRatio = calcVolumeRatio(volumes, todayVolume);
  const { support, resistance } = findSupportResistance(history);
  const prevClose = closes[closes.length - 1];
  
  let buyScore = 0;
  let sellScore = 0;
  const reasons = [];
  const indicators = {};
  
  // === 均线系统 ===
  if (ma5 && ma10 && ma20) {
    indicators.ma5 = +ma5.toFixed(2);
    indicators.ma10 = +ma10.toFixed(2);
    indicators.ma20 = +ma20.toFixed(2);
    
    // 多头排列：价格 > MA5 > MA10 > MA20
    if (price > ma5 && ma5 > ma10 && ma10 > ma20) {
      buyScore += 2;
      reasons.push('均线多头排列');
    }
    // 空头排列
    else if (price < ma5 && ma5 < ma10 && ma10 < ma20) {
      sellScore += 2;
      reasons.push('均线空头排列');
    }
    
    // 站上/跌破MA20
    if (price > ma20 && prevClose <= ma20) {
      buyScore += 2;
      reasons.push('突破20日均线');
    } else if (price < ma20 && prevClose >= ma20) {
      sellScore += 2;
      reasons.push('跌破20日均线');
    }
    
    // MA5上穿MA10（金叉）
    if (ma5 > ma10) {
      const prevMA5 = calcMA(closes.slice(0, -1), 5);
      const prevMA10 = calcMA(closes.slice(0, -1), 10);
      if (prevMA5 && prevMA10 && prevMA5 <= prevMA10) {
        buyScore += 2;
        reasons.push('MA5金叉MA10');
      }
    }
  }
  
  // === MACD ===
  if (macd) {
    indicators.dif = +macd.dif.toFixed(3);
    indicators.dea = +macd.dea.toFixed(3);
    
    // MACD金叉（DIF上穿DEA）
    if (macd.dif > macd.dea && macd.prevDif <= macd.prevDea) {
      buyScore += 2;
      reasons.push('MACD金叉');
    }
    // MACD死叉
    else if (macd.dif < macd.dea && macd.prevDif >= macd.prevDea) {
      sellScore += 2;
      reasons.push('MACD死叉');
    }
    
    // 零轴上方金叉更强
    if (macd.dif > 0 && macd.dif > macd.dea) {
      buyScore += 1;
    }
  }
  
  // === RSI ===
  if (rsi !== null) {
    indicators.rsi = +rsi.toFixed(1);
    
    if (rsi < 30) {
      buyScore += 2;
      reasons.push(`RSI超卖(${rsi.toFixed(0)})`);
    } else if (rsi < 40) {
      buyScore += 1;
      reasons.push(`RSI偏低(${rsi.toFixed(0)})`);
    } else if (rsi > 80) {
      sellScore += 2;
      reasons.push(`RSI超买(${rsi.toFixed(0)})`);
    } else if (rsi > 70) {
      sellScore += 1;
      reasons.push(`RSI偏高(${rsi.toFixed(0)})`);
    }
  }
  
  // === 布林带 ===
  if (boll) {
    indicators.boll_upper = +boll.upper.toFixed(2);
    indicators.boll_lower = +boll.lower.toFixed(2);
    
    if (price <= boll.lower) {
      buyScore += 2;
      reasons.push('触及布林下轨');
    } else if (price >= boll.upper) {
      sellScore += 1;
      reasons.push('触及布林上轨');
    }
  }
  
  // === 量价配合 ===
  if (volRatio !== null) {
    indicators.volRatio = +volRatio.toFixed(2);
    
    // 放量上涨
    if (changePct > 2 && volRatio > 2) {
      buyScore += 2;
      reasons.push(`放量上涨(量比${volRatio.toFixed(1)})`);
    }
    // 放量下跌
    else if (changePct < -2 && volRatio > 2) {
      sellScore += 2;
      reasons.push(`放量下跌(量比${volRatio.toFixed(1)})`);
    }
    // 缩量回调（可能是洗盘）
    else if (changePct < -1 && volRatio < 0.6) {
      buyScore += 1;
      reasons.push('缩量回调');
    }
  }
  
  // === 支撑阻力位 ===
  if (support && resistance) {
    indicators.support = +support.toFixed(2);
    indicators.resistance = +resistance.toFixed(2);
    
    const supportDist = (price - support) / support * 100;
    const resistDist = (resistance - price) / price * 100;
    
    if (supportDist < 2) {
      buyScore += 1;
      reasons.push(`接近支撑位¥${support.toFixed(2)}`);
    }
    if (resistDist < 2) {
      sellScore += 1;
      reasons.push(`接近阻力位¥${resistance.toFixed(2)}`);
    }
    // 突破阻力位
    if (price > resistance && changePct > 1) {
      buyScore += 2;
      reasons.push('突破近期阻力位');
    }
  }
  
  // === 涨跌幅极端值 ===
  if (changePct >= 7) {
    sellScore += 2;
    reasons.push(`涨幅过大(${changePct.toFixed(1)}%)考虑止盈`);
  } else if (changePct <= -7) {
    sellScore += 2;
    reasons.push(`跌幅过大(${changePct.toFixed(1)}%)触发止损`);
  }
  
  // === 评分加成 ===
  if (score >= 72 && buyScore > sellScore) {
    buyScore += 1;
    reasons.push('高评分股');
  }
  
  // 综合判断
  const net = buyScore - sellScore;
  let action, strength;
  
  if (net >= 5) {
    action = 'strong_buy';
    strength = Math.min(net, 10);
  } else if (net >= 3) {
    action = 'buy';
    strength = net;
  } else if (net <= -5) {
    action = 'strong_sell';
    strength = Math.min(Math.abs(net), 10);
  } else if (net <= -3) {
    action = 'sell';
    strength = Math.abs(net);
  } else {
    action = 'hold';
    strength = 0;
  }
  
  return { action, strength, buyScore, sellScore, reasons, indicators };
}

/**
 * 格式化信号报告
 */
function formatSignalReport(results) {
  const now = new Date();
  const h = String(now.getHours()).padStart(2, '0');
  const m = String(now.getMinutes()).padStart(2, '0');
  
  const buys = results.filter(r => r.signal.action === 'strong_buy' || r.signal.action === 'buy');
  const sells = results.filter(r => r.signal.action === 'strong_sell' || r.signal.action === 'sell');
  const holds = results.filter(r => r.signal.action === 'hold');
  
  let msg = `【盘中信号 ${h}:${m}】\n\n`;
  
  // 行情概览
  const sorted = [...results].sort((a, b) => b.quote.change_pct - a.quote.change_pct);
  msg += `📊 目标股行情 (${results.length}只)\n`;
  sorted.forEach((r, i) => {
    const q = r.quote;
    const emoji = q.change_pct >= 0 ? '🔴' : '🟢';
    const volStr = r.signal.indicators.volRatio ? ` 量比${r.signal.indicators.volRatio}` : '';
    msg += `${i + 1}. ${q.code} ${q.name} ¥${q.price.toFixed(2)} ${emoji}${q.change_pct >= 0 ? '+' : ''}${q.change_pct.toFixed(2)}%${volStr}\n`;
  });
  
  // 买入信号
  if (buys.length > 0) {
    msg += `\n✅ 买入信号 (${buys.length}只)\n`;
    buys.sort((a, b) => b.signal.strength - a.signal.strength);
    buys.forEach(r => {
      const q = r.quote;
      const s = r.signal;
      const strong = s.action === 'strong_buy' ? '🔥' : '';
      msg += `  ${strong}${q.code} ${q.name} ¥${q.price.toFixed(2)} (评分${r.score})\n`;
      msg += `    信号强度: ${s.strength}/10 | 买${s.buyScore} 卖${s.sellScore}\n`;
      msg += `    ${s.reasons.join('、')}\n`;
    });
  }
  
  // 卖出信号
  if (sells.length > 0) {
    msg += `\n⚠️ 卖出信号 (${sells.length}只)\n`;
    sells.sort((a, b) => b.signal.strength - a.signal.strength);
    sells.forEach(r => {
      const q = r.quote;
      const s = r.signal;
      const strong = s.action === 'strong_sell' ? '🚨' : '';
      msg += `  ${strong}${q.code} ${q.name} ¥${q.price.toFixed(2)} (评分${r.score})\n`;
      msg += `    信号强度: ${s.strength}/10 | 买${s.buyScore} 卖${s.sellScore}\n`;
      msg += `    ${s.reasons.join('、')}\n`;
    });
  }
  
  if (buys.length === 0 && sells.length === 0) {
    msg += `\n⏸️ 暂无交易信号，${holds.length}只持有观望\n`;
  }
  
  return { msg, hasTradingSignal: buys.length > 0 || sells.length > 0 };
}

module.exports = {
  loadHistory,
  calcMA,
  calcMACD,
  calcRSI,
  calcBoll,
  calcVolumeRatio,
  findSupportResistance,
  generateSignal,
  formatSignalReport
};
