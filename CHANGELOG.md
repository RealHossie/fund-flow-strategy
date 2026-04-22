# Changelog

All notable changes to this project will be documented in this file.

Format: [Semantic Versioning](https://semver.org/) | Date: YYYY-MM-DD

---

## [1.0.0] - 2026-04-22

### 🎉 Initial Release

First public release of the 资金驱动四项共振量化选股系统.

### Core Features
- **四项共振信号检测**：高质量涨停 / 缺口不回补 / 优质连阳 / 关键位放量突破
- **基础池过滤**：A股主板/创业板/科创板，非ST，流通市值50-200亿，上市满1年，约2000+只
- **主池/观察池分级**：主池=4项同时满足；观察池=满足3项或2项高强度
- **行业分散**：同行业最多2只，避免集中持仓
- **模拟仓管理**：初始100万，自动更新持仓市值/盈亏，止损-5%预警，止盈+10%提示
- **Tushare Pro 数据源**：日线、资金流向、龙虎榜、每日指标，近30个交易日滚动存储
- **盘后日频运行**：全部判断基于收盘后日线数据，非实时

### Files
- `fund_flow/data_collector.js` — Tushare 数据采集
- `fund_flow/stock_filter.js` — 基础池过滤
- `fund_flow/signal_detector.js` — 信号检测与打分
- `fund_flow/portfolio_manager.js` — 模拟仓管理
- `run_fund_flow.js` — 主入口
- `run_fund_flow_manual.js` — 手动运行（详细日志）
- `run_fund_flow_trade.js` — 模拟仓交易执行
- `run_fund_flow_command.js` — 命令行交互桥接
- `run_fund_flow_cron.js` — Cron 精简入口

### Security
- Tushare token 改为纯环境变量（`TUSHARE_TOKEN`），不再硬编码在源码中

---

## [Unreleased]

### Added
- `server.js` — 轻量 HTTP 看板服务器（Node 原生 `http`，端口 3099），零依赖
  - `GET /` → 内嵌 HTML 暗色看板（策略开关 / 主池 / 观察池 / 模拟仓）
  - `GET /api/report` → `data/fund_flow/latest_report.json`
  - `GET /api/strategies` → `config/strategies_enabled.json`
  - `POST /api/strategies` → 校验并写入策略开关与阈值
  - `GET /api/status` → `{ running, time }` 健康检查
- `update_history.js` — 每日增量更新历史数据脚本，支持单日更新和批量补全
- 数据采集优先从 `history_30d` 读取，不再被旧数据覆盖
- **全量采集**：`history_30d` 现在存储所有 5500 只股票的历史数据，不再只限于当前筛选池
- `utils/env.js` — 极简 `.env` 加载器（无外部依赖），自动加载项目根目录的 `.env`
- `config/strategies_enabled.json` — 6 个策略开关 + 2 个评分阈值
  - `limit_up_cn` / `gap_fill_cn` / `consecutive_yang_cn` / `breakout_cn` / `fund_flow_cn` / `resonance_cn`
  - `min_main_score` / `min_watch_score`
- `fund_flow/signal_limit_up.js` — 高质量涨停板（拆分自 signal_detector）
- `fund_flow/signal_gap.js` — 缺口不补（拆分自 signal_detector）
- `fund_flow/signal_consecutive_yang.js` — 优质连阳（拆分自 signal_detector）
- `fund_flow/signal_breakout.js` — 关键位放量突破（拆分自 signal_detector）
- `fund_flow/strategy_resonance.js` — 四项共振主策略，读取 `strategies_enabled.json`，被禁用的子策略既不计入 hits 也不进入总分

### Changed
- `run_fund_flow.js` / `run_fund_flow_manual.js` 改为读取策略开关，并按 `min_main_score` / `min_watch_score` 阈值过滤池子；报告中新增"策略开关"行
- `fund_flow/signal_detector.js` 退化为聚合层（仍可向后兼容旧调用方），实际逻辑分散到上述 5 个模块
- `latest_report.json` 输出新增 `enabled` 字段，便于前端/下游消费

### Security
- **🚨 移除硬编码 token**：`update_history.js` 与 `fund_flow/data_collector.js` 不再 fallback 到硬编码的 TUSHARE_TOKEN，缺失时直接抛错；token 一律从 `.env` 读取
- 新增 `.env`（已在 `.gitignore` 中）；`.env.example` 同步加入 `TUSHARE_API_ID` 字段

### Fixed
- 修复持仓现价更新问题：`data_collector.js` 现在直接从 `history_30d` 读取最新收盘价
- 修复 `refreshHistoryCacheFromLocal` 覆盖增量数据的问题
- 修复新进池股票无历史数据的问题：现在全量采集，市值变化后符合条件的股票也有完整历史
- **MW-60**：修复 `ensureStockList` 因缺失 `collectors/python/tushare_data.py` 而崩溃的问题
  - 改为异步直接调 Tushare `stock_basic` + `daily_basic` 生成 `data/stocks/stock_list.json`
  - `circ_mv` 按「元」存储（Tushare 返回单位为万元，已 × 1e4）以对齐 `stock_filter` 的阈值判断
  - 若当日 `daily_basic` 尚未就绪，自动向前回退最多 5 个交易日
  - 同步将 `rebuildHistoryCache` / `collectAll` 改为 `await ensureStockList()`
  - 移除未使用的 `child_process.execSync` 依赖
  - `data/stocks/` 目录不存在时自动创建

### Planned
- 自动止损执行
- 回测引擎接入
- 多数据源降级（AKShare备用）
