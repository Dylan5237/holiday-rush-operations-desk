# Today Workspace · 融合后的运营工作台

候选预览：`http://43.139.159.100:58200/`。正式 v0.4.1、main、Release、IPM、Open Exchange、README、文章与视频均未改动。

## 信息架构

- 左侧固定导航：Today、Monday Dispatch、FEFO Lot Picker、Suppliers & OTD、Humidity & Alerts、Warehouse Overview、Action Kit。
- 顶栏一行：视图标题、ERP Snapshot、Pick Day、Weather Basis、数据源、Ask Partner（⌘K）与 System。
- `Run Lot Hold Demo` 移入 Today 的 Gingerbread 决策，不再占全局栏。
- 侧栏徽章来自真实数据：优先事项数、到期订单、过 ETA 线数、当前湿度、材料数。
- Hash 路由：`#/brief`、`#/dispatch?order=<orderId>`、`#/fefo?lot=<lotId>&item=<itemId>`、`#/suppliers?supplier=<id>`、`#/actions?kind=<artifactKind>`；刷新、后退和证据深链接可恢复。

## Today

- 左栏吸顶滚动；队列只保留文字前小圆点，当前项用 2px 深青绿左边框与 `#F0FDFA` 淡底。
- 队列下方 Standup Kit 按当前快照生成早会简报；Signals 可进入 Humidity 或 Suppliers。
- 决策区保留推荐、影响、候选线、草稿和证据；Decision 标签内完成选线、到货数量/日期调整、模拟、受影响订单与带入草稿。

## 三条决策闭环

- 供应商催货：候选线可按 Balanced、Best OTD、Largest line、Earliest ETA 排序；推荐线固定，不因排序改变。Order-ID 并集单独说明。Receipt what-if 调 `/dispatch/simulate`，显示 Ready、Entered、Displaced、Target 与订单明细。草稿侧栏显示最新试算；仅在草稿未手工修改时自动重建，否则保留编辑并提示；重新生成需二次确认。
- 库存隔离：决策内直接运行 `/dispatch/lot-hold`，显示 Ready 变化、改分配和失去覆盖订单；区分室外 Advisory、只读模拟、未确认批次缺陷；可直接准备 hold notice 与 customer-impact list。
- 履约策略：真实比较四种计划与进入/退出订单；Protected promise 标为 Fallback，默认仍为 Promise-date；+0/+25/+50 额外库存敏感度来自同一引擎，不伪造未预计算计划。

## Action Kit

- 五类材料：Standup brief、Supplier chase message、Lot hold notice、Customer-impact list、Policy memo，全部走 `/partner/artifact`。
- 显示 Pick Day、天气口径、生成时间、来源记录与 Draft · not sent；上下文变化提示过期，手工编辑后重新生成需确认。
- 选中态与 Today 队列一致；Copy 是唯一实心炭黑主按钮。不建设任务、审批、通知或协同系统。

## Ask Partner

- 全局入口与 ⌘K；Today、Dispatch、FEFO、Suppliers 的当前对象和只读模拟条件注入 focus。
- Live AI 可用时保留真实 tool-calling 与 grounding；不可用时明确显示 No live AI，只提供调用现有确定性引擎的 Deterministic tool queries，不伪造模型答案或工具轨迹。
- 证据 chip 使用绿色勾/琥珀警告与精确对象跳转。

## 视觉与验证

- 色彩 token：品牌深青绿 `#0F766E`/`#115E59`、正向 `#047857`、警告 `#B45309`、阻塞 `#BE123C`，只读与数据源使用中性 slate；主按钮炭黑 `#0F172A`，每个主内容区最多一个。
- 选中行统一 2px 青绿左边框 + 淡青底 + Selected 胶囊；供应商 OTD 按 <58/58–63/≥63 着色；湿度区分 Advisory 与 Normal。
- `python -m unittest discover -s tests -q`：29 项通过。
- `python -m scripts.verify http://127.0.0.1:58200 --source official-csv --agent`：全部通过。
- 浏览器走查：1440×900 与 1920×1080 全部 7 页与 Ask 抽屉；深链接、后退、移动导航、慢解锁提示均已验证。

## 文件

- `web/app.js`、`web/shell.css`、`web/index.html`：壳层、导航、路由、全局 Ask。
- `web/views/today.js`、`web/today.css`：Today 主从工作区。
- `web/views/actions.js`、`web/actions.css`：Action Kit。
- `web/ask-drawer.js`、`web/answer.js`：全局 Ask 与回答/证据渲染。
- `rush/partner.py`、`rush/api.py`：策略订单明细、敏感度、artifact 场景、lot 深链接。
