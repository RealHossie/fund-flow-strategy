/**
 * 时间工具 - 统一使用北京时间 (UTC+8)
 */

function getBejingNow() {
  const now = new Date();
  // UTC毫秒 + 8小时偏移
  return new Date(now.getTime() + 8 * 60 * 60 * 1000);
}

/** 北京时间日期字符串 YYYYMMDD */
function todayCN() {
  const bj = getBejingNow();
  const y = bj.getUTCFullYear();
  const m = String(bj.getUTCMonth() + 1).padStart(2, '0');
  const d = String(bj.getUTCDate()).padStart(2, '0');
  return `${y}${m}${d}`;
}

/** 北京时间日期 YYYY-MM-DD */
function todayCNDash() {
  const s = todayCN();
  return `${s.slice(0,4)}-${s.slice(4,6)}-${s.slice(6,8)}`;
}

/** 北京时间 HH:MM */
function timeCN() {
  const bj = getBejingNow();
  return `${String(bj.getUTCHours()).padStart(2,'0')}:${String(bj.getUTCMinutes()).padStart(2,'0')}`;
}

/** 北京时间完整时间戳 */
function timestampCN() {
  return `${todayCNDash()} ${timeCN()}`;
}

/** 北京时间小时数 (0-23) */
function hourCN() {
  return getBejingNow().getUTCHours();
}

/**
 * 是否A股交易日（基于交易所日历）
 * 优先读取 data/trade_calendar.json（Tushare SSE日历）
 * 缓存未命中时降级为周一至周五判断
 * @param {string} [dateStr] - 可选，YYYYMMDD格式，默认今天
 */
let _tradingDaySet = null;
let _calendarLoadedAt = 0;

function _loadCalendar() {
  const now = Date.now();
  // 每小时最多重新加载一次
  if (_tradingDaySet && now - _calendarLoadedAt < 3600000) return _tradingDaySet;
  try {
    const fs = require('fs');
    const path = require('path');
    const calPath = path.join(__dirname, '../data/trade_calendar.json');
    if (fs.existsSync(calPath)) {
      const data = JSON.parse(fs.readFileSync(calPath, 'utf8'));
      _tradingDaySet = new Set(data.trading_days || []);
      _calendarLoadedAt = now;
      return _tradingDaySet;
    }
  } catch (e) {
    // 静默失败，降级到周末判断
  }
  return null;
}

function isTradingDay(dateStr) {
  const target = dateStr || todayCN();
  const cal = _loadCalendar();
  if (cal) {
    return cal.has(target);
  }
  // 降级：仅判断周末
  const bj = getBejingNow();
  const day = bj.getUTCDay();
  return day >= 1 && day <= 5;
}

/**
 * 获取最近的交易日（含今天，如果今天是交易日）
 * @param {string} [dateStr] - 可选，YYYYMMDD格式，默认今天
 */
function lastTradingDay(dateStr) {
  const cal = _loadCalendar();
  if (!cal) return dateStr || todayCN();
  let d = dateStr || todayCN();
  // 最多往前找30天
  for (let i = 0; i < 30; i++) {
    if (cal.has(d)) return d;
    // 日期减1天
    const y = parseInt(d.slice(0, 4));
    const m = parseInt(d.slice(4, 6)) - 1;
    const day = parseInt(d.slice(6, 8));
    const prev = new Date(Date.UTC(y, m, day - 1));
    d = `${prev.getUTCFullYear()}${String(prev.getUTCMonth() + 1).padStart(2, '0')}${String(prev.getUTCDate()).padStart(2, '0')}`;
  }
  return dateStr || todayCN();
}

/**
 * 获取下一个交易日
 * @param {string} [dateStr] - 可选，YYYYMMDD格式，默认今天
 */
function nextTradingDay(dateStr) {
  const cal = _loadCalendar();
  if (!cal) return null;
  let d = dateStr || todayCN();
  // 从明天开始找
  for (let i = 0; i < 30; i++) {
    const y = parseInt(d.slice(0, 4));
    const m = parseInt(d.slice(4, 6)) - 1;
    const day = parseInt(d.slice(6, 8));
    const next = new Date(Date.UTC(y, m, day + 1));
    d = `${next.getUTCFullYear()}${String(next.getUTCMonth() + 1).padStart(2, '0')}${String(next.getUTCDate()).padStart(2, '0')}`;
    if (cal.has(d)) return d;
  }
  return null;
}

module.exports = { todayCN, todayCNDash, timeCN, timestampCN, hourCN, isTradingDay, lastTradingDay, nextTradingDay, getBejingNow };
