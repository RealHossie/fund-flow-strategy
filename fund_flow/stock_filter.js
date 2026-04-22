#!/usr/bin/env node
const { todayCN } = require('../utils/time_cn');

function filterStocks(stocks) {
  const oneYearAgo = String(Number(todayCN().slice(0, 4)) - 1) + todayCN().slice(4);
  return (stocks || []).filter(s => {
    const name = s.name || '';
    const listDate = String(s.list_date || '');
    const circMvYuan = +(s.circ_mv || 0);
    const circMvYi = circMvYuan / 1e8;
    if (!s.code || !listDate || listDate > oneYearAgo) return false;
    if (name.includes('ST') || name.includes('*ST')) return false;
    if (circMvYi < 50 || circMvYi > 200) return false;
    if ((s.market || '').includes('北交')) return false;
    return true;
  });
}

function diversifyByIndustry(scored, maxPerIndustry = 2) {
  const count = new Map();
  const result = [];
  for (const item of scored.sort((a, b) => b.score.totalScore - a.score.totalScore)) {
    const industry = item.industry || '其他';
    const c = count.get(industry) || 0;
    if (c >= maxPerIndustry) continue;
    count.set(industry, c + 1);
    result.push(item);
  }
  return result;
}

module.exports = { filterStocks, diversifyByIndustry };
