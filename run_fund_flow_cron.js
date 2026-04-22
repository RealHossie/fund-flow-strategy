#!/usr/bin/env node
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const BASE_DIR = __dirname;
const reportFile = path.join(BASE_DIR, 'data', 'fund_flow_report.txt');

try {
  execSync('node run_fund_flow.js', { cwd: BASE_DIR, stdio: 'inherit', timeout: 240000 });
  const report = fs.existsSync(reportFile) ? fs.readFileSync(reportFile, 'utf8') : '资金驱动策略已运行，但未找到报告文件';
  console.log('\n=== FUND_FLOW_REPORT_START ===');
  console.log(report);
  console.log('=== FUND_FLOW_REPORT_END ===');
} catch (e) {
  console.error('❌ run_fund_flow_cron 执行失败:', e.message);
  process.exit(1);
}
