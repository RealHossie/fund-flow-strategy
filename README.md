# 资金驱动四项共振量化选股系统

A-share quant trading system based on fund flow signals — 盘后日频，四项共振，资金驱动。

## 策略逻辑

**主池**：同时满足以下四项条件  
**观察池**：满足3项，或满足2项但强度较高

| 信号 | 说明 |
|------|------|
| 高质量涨停 | 20日内涨停，放量≥1.5倍，涨停后未明显破位 |
| 缺口不回补 | 存在有效跳空缺口，价格未回补 |
| 优质连阳 | 标准优质连阳形态 |
| 关键位放量突破 | 关键支撑/压力位放量突破 |

## 基础池口径

- A股主板 / 创业板 / 科创板
- 非ST，非北交所
- 流通市值 50–200亿
- 上市满1年
- 当前约 2000+ 只

## 数据源

- **Tushare Pro**（主）：日线、资金流向、龙虎榜、每日指标
- 需要 Tushare Pro 积分，申请：https://tushare.pro

## 快速开始

```bash
# 1. 克隆
git clone https://github.com/g666mail666-dev/fund-flow-strategy.git
cd fund-flow-strategy

# 2. 配置 token
cp .env.example .env
# 编辑 .env，填入你的 TUSHARE_TOKEN

# 3. 安装依赖（无 package.json，纯 Node.js 内置模块）
node --version  # 需要 Node.js >= 16

# 4. 盘后运行选股
node run_fund_flow.js

# 5. 手动触发（含详细日志）
node run_fund_flow_manual.js
```

## 目录结构

```
fund-flow-strategy/
├── fund_flow/
│   ├── data_collector.js    # Tushare 数据采集（日线/资金流/龙虎榜）
│   ├── stock_filter.js      # 基础池过滤（市值/上市时间/ST）
│   ├── signal_detector.js   # 四项信号检测 + 打分
│   └── portfolio_manager.js # 模拟仓管理（持仓/盈亏/止损）
├── utils/
│   ├── time_cn.js           # 交易日判断、北京时间工具
│   ├── retry.js             # 请求重试 + 限流
│   └── signals.js           # 通用信号工具
├── config/
│   └── trading_rules.json   # 策略参数配置
├── run_fund_flow.js          # 主入口：盘后选股 + 生成报告
├── run_fund_flow_manual.js   # 手动运行（详细输出）
├── run_fund_flow_trade.js    # 模拟仓交易执行
├── run_fund_flow_command.js  # 命令行交互桥接
├── run_fund_flow_cron.js     # Cron 入口（精简版）
├── .env.example              # 环境变量模板
└── data/                     # 运行时数据（不入库）
```

## 风控规则（当前版本）

- 止损预警：-5%（不自动卖出，需人工确认）
- 止盈提示：+10%（不自动卖出，需人工确认）
- 单仓上限：约10万（100万总资金）
- 行业分散：同行业最多2只

## 模拟仓

系统内置模拟仓，初始资金100万，每日盘后自动更新持仓市值和盈亏。  
持仓数据存储在 `data/portfolio/fund_flow_portfolio.json`。

## Roadmap

- [ ] 自动止损执行
- [ ] 回测引擎接入
- [ ] 多数据源降级（AKShare备用）
- [ ] Web 看板

## License

MIT
