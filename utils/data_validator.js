#!/usr/bin/env node

/**
 * 数据质量检查模块
 * 验证采集的数据完整性和准确性
 */

const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, '../data/stocks');

/**
 * 检查股票列表数据质量
 */
function checkStockList() {
  console.log('=== 检查股票列表 ===\n');
  
  const stockListPath = path.join(DATA_DIR, 'stock_list.json');
  if (!fs.existsSync(stockListPath)) {
    console.error('✗ 股票列表不存在');
    return { valid: false, errors: ['股票列表文件不存在'] };
  }
  
  const stockList = JSON.parse(fs.readFileSync(stockListPath, 'utf8'));
  const stocks = stockList.stocks;
  
  const errors = [];
  const warnings = [];
  
  // 检查基础字段
  let missingPrice = 0;
  let missingPE = 0;
  let missingPB = 0;
  let missingFinancial = 0;
  
  stocks.forEach(s => {
    if (!s.price || s.price <= 0) missingPrice++;
    if (!s.pe || s.pe <= 0) missingPE++;
    if (!s.pb || s.pb <= 0) missingPB++;
    if (!s.roe && !s.net_margin && !s.revenue_growth) missingFinancial++;
  });
  
  console.log(`总股票数: ${stocks.length}`);
  console.log(`缺失价格: ${missingPrice} (${(missingPrice / stocks.length * 100).toFixed(1)}%)`);
  console.log(`缺失PE: ${missingPE} (${(missingPE / stocks.length * 100).toFixed(1)}%)`);
  console.log(`缺失PB: ${missingPB} (${(missingPB / stocks.length * 100).toFixed(1)}%)`);
  console.log(`缺失财务数据: ${missingFinancial} (${(missingFinancial / stocks.length * 100).toFixed(1)}%)`);
  
  if (missingPrice > stocks.length * 0.1) {
    errors.push(`超过10%的股票缺失价格数据`);
  }
  
  if (missingFinancial > stocks.length * 0.5) {
    warnings.push(`超过50%的股票缺失财务数据`);
  }
  
  // 检查数据时效性
  const timestamp = new Date(stockList.timestamp);
  const now = new Date();
  const ageHours = (now - timestamp) / (1000 * 60 * 60);
  
  console.log(`数据时间: ${stockList.timestamp} (${ageHours.toFixed(1)}小时前)`);
  
  if (ageHours > 24) {
    warnings.push(`数据已超过24小时，建议重新采集`);
  }
  
  console.log();
  
  return {
    valid: errors.length === 0,
    errors: errors,
    warnings: warnings,
    stats: {
      total: stocks.length,
      missing_price: missingPrice,
      missing_pe: missingPE,
      missing_pb: missingPB,
      missing_financial: missingFinancial,
      age_hours: ageHours
    }
  };
}

/**
 * 检查历史数据质量
 */
function checkHistoryData() {
  console.log('=== 检查历史数据 ===\n');
  
  const files = fs.readdirSync(DATA_DIR).filter(f => f.endsWith('_history.json'));
  
  if (files.length === 0) {
    console.error('✗ 没有历史数据文件');
    return { valid: false, errors: ['没有历史数据'] };
  }
  
  console.log(`历史数据文件数: ${files.length}`);
  
  const errors = [];
  const warnings = [];
  let totalRecords = 0;
  let minRecords = Infinity;
  let maxRecords = 0;
  let invalidFiles = 0;
  
  files.forEach(file => {
    try {
      const data = JSON.parse(fs.readFileSync(path.join(DATA_DIR, file), 'utf8'));
      const count = data.history ? data.history.length : 0;
      
      totalRecords += count;
      minRecords = Math.min(minRecords, count);
      maxRecords = Math.max(maxRecords, count);
      
      if (count < 100) {
        invalidFiles++;
      }
      
      // 检查数据连续性
      if (data.history && data.history.length > 1) {
        for (let i = 1; i < data.history.length; i++) {
          const prev = data.history[i - 1];
          const curr = data.history[i];
          
          // 检查价格异常（单日涨跌超过50%）
          if (prev.close > 0 && curr.close > 0) {
            const change = Math.abs((curr.close - prev.close) / prev.close);
            if (change > 0.5) {
              warnings.push(`${data.code} ${curr.date} 价格异常波动 ${(change * 100).toFixed(1)}%`);
            }
          }
        }
      }
    } catch (e) {
      invalidFiles++;
      errors.push(`${file} 读取失败: ${e.message}`);
    }
  });
  
  const avgRecords = totalRecords / files.length;
  
  console.log(`平均记录数: ${avgRecords.toFixed(0)}`);
  console.log(`最少记录数: ${minRecords}`);
  console.log(`最多记录数: ${maxRecords}`);
  console.log(`数据不足(<100天): ${invalidFiles} (${(invalidFiles / files.length * 100).toFixed(1)}%)`);
  
  if (invalidFiles > files.length * 0.2) {
    errors.push(`超过20%的历史数据不足100天`);
  }
  
  if (warnings.length > 0) {
    console.log(`\n⚠️  发现${warnings.length}个价格异常警告（仅显示前5个）:`);
    warnings.slice(0, 5).forEach(w => console.log(`  - ${w}`));
  }
  
  console.log();
  
  return {
    valid: errors.length === 0,
    errors: errors,
    warnings: warnings.slice(0, 10),
    stats: {
      total_files: files.length,
      total_records: totalRecords,
      avg_records: avgRecords,
      min_records: minRecords,
      max_records: maxRecords,
      invalid_files: invalidFiles
    }
  };
}

/**
 * 检查股票池数据
 */
function checkUniverse() {
  console.log('=== 检查股票池 ===\n');
  
  const universePath = path.join(DATA_DIR, 'universe.json');
  if (!fs.existsSync(universePath)) {
    console.error('✗ 股票池不存在');
    return { valid: false, errors: ['股票池文件不存在'] };
  }
  
  const universe = JSON.parse(fs.readFileSync(universePath, 'utf8'));
  
  console.log(`股票池总数: ${universe.total}`);
  console.log(`大盘股: ${universe.large_cap.length}`);
  console.log(`中盘股: ${universe.mid_cap.length}`);
  console.log(`小盘股: ${universe.small_cap.length}`);
  
  const errors = [];
  const warnings = [];
  
  if (universe.total < 100) {
    warnings.push(`股票池数量偏少（${universe.total}只），建议放宽筛选条件`);
  }
  
  if (universe.large_cap.length < 20) {
    warnings.push(`大盘股数量偏少（${universe.large_cap.length}只）`);
  }
  
  console.log();
  
  return {
    valid: errors.length === 0,
    errors: errors,
    warnings: warnings,
    stats: {
      total: universe.total,
      large_cap: universe.large_cap.length,
      mid_cap: universe.mid_cap.length,
      small_cap: universe.small_cap.length
    }
  };
}

/**
 * 检查评分数据
 */
function checkScores() {
  console.log('=== 检查评分数据 ===\n');
  
  const scoresPath = path.join(DATA_DIR, 'stock_scores.json');
  if (!fs.existsSync(scoresPath)) {
    console.error('✗ 评分数据不存在');
    return { valid: false, errors: ['评分数据文件不存在'] };
  }
  
  const data = JSON.parse(fs.readFileSync(scoresPath, 'utf8'));
  const scores = data.scores;
  
  console.log(`评分股票数: ${scores.length}`);
  
  if (scores.length > 0) {
    const avgScore = scores.reduce((sum, s) => sum + s.scores.total, 0) / scores.length;
    const maxScore = Math.max(...scores.map(s => s.scores.total));
    const minScore = Math.min(...scores.map(s => s.scores.total));
    
    console.log(`平均得分: ${avgScore.toFixed(1)}`);
    console.log(`最高得分: ${maxScore}`);
    console.log(`最低得分: ${minScore}`);
    
    // 检查得分分布
    const highScores = scores.filter(s => s.scores.total >= 70).length;
    const lowScores = scores.filter(s => s.scores.total < 40).length;
    
    console.log(`高分股票(≥70): ${highScores} (${(highScores / scores.length * 100).toFixed(1)}%)`);
    console.log(`低分股票(<40): ${lowScores} (${(lowScores / scores.length * 100).toFixed(1)}%)`);
  }
  
  const errors = [];
  const warnings = [];
  
  if (scores.length < 50) {
    warnings.push(`评分股票数量偏少（${scores.length}只）`);
  }
  
  console.log();
  
  return {
    valid: errors.length === 0,
    errors: errors,
    warnings: warnings,
    stats: {
      total: scores.length
    }
  };
}

/**
 * 完整数据质量检查
 */
function fullCheck() {
  console.log('========================================');
  console.log('数据质量检查');
  console.log('========================================\n');
  
  const results = {
    stock_list: checkStockList(),
    history_data: checkHistoryData(),
    universe: checkUniverse(),
    scores: checkScores()
  };
  
  // 汇总
  const allErrors = [
    ...results.stock_list.errors,
    ...results.history_data.errors,
    ...results.universe.errors,
    ...results.scores.errors
  ];
  
  const allWarnings = [
    ...results.stock_list.warnings,
    ...results.history_data.warnings,
    ...results.universe.warnings,
    ...results.scores.warnings
  ];
  
  console.log('========================================');
  console.log('检查结果汇总');
  console.log('========================================\n');
  
  if (allErrors.length === 0) {
    console.log('✓ 数据质量检查通过\n');
  } else {
    console.log(`✗ 发现 ${allErrors.length} 个错误:\n`);
    allErrors.forEach(e => console.log(`  - ${e}`));
    console.log();
  }
  
  if (allWarnings.length > 0) {
    console.log(`⚠️  发现 ${allWarnings.length} 个警告:\n`);
    allWarnings.forEach(w => console.log(`  - ${w}`));
    console.log();
  }
  
  return {
    valid: allErrors.length === 0,
    errors: allErrors,
    warnings: allWarnings,
    details: results
  };
}

if (require.main === module) {
  fullCheck();
}

module.exports = {
  checkStockList,
  checkHistoryData,
  checkUniverse,
  checkScores,
  fullCheck
};
