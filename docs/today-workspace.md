# Today Workspace · 融合后的运营工作台

候选预览：`http://43.139.159.100:58200/`。正式 v0.4.1、main、Release、IPM、Open Exchange、README、文章与视频均未改动。

## 信息架构

- 左侧固定导航：Today、Monday Dispatch、FEFO Lot Picker、Suppliers & OTD、Humidity & Alerts、Warehouse Overview、Action Kit。
- 顶栏 44px 单行：视图标题与核心摘要、ERP Snapshot、Pick Day、Weather Basis、数据源、Ask Partner（⌘K）与 System；Pick 只显示日期，不带星期后缀。
- 1280–1440 三组场景胶囊单行零重叠；主内容区不再重复页面大标题。
- `Run Lot Hold Demo` 移入 Today 的 Gingerbread 决策，不再占全局栏。
- 侧栏徽章来自真实数据：优先事项数、到期订单、过 ETA 线数、当前湿度、材料数。
- Hash 路由：`#/brief`、`#/dispatch?order=<orderId>`、`#/fefo?lot=<lotId>&item=<itemId>`、`#/suppliers?supplier=<id>`、`#/actions?kind=<artifactKind>`；刷新、后退和证据深链接可恢复，并由同一 pinned 快照回填顶栏 ERP Snapshot 与侧栏徽章。

## 单屏壳层

- document 始终锁定 100vh；≥1024px 且可视高度 >860px 时使用一屏布局，长表格/长正文保留局部滚动；可视高度 ≤860px 时正文自然增高，由工作区滚动承载，避免把内容截断在视口底部。<1024px 恢复自然滚动。
- 1440×900 与 1280×900 下 7 个页面 document 与 workspace 均无外层垂直滚动；≤860px 高度时 document 仍不滚动，workspace 仅在内容确实超出时出现内层滚动条。Dispatch 队列/详情抽屉、Suppliers 装运明细等超长列表保留局部滚动。

## Today

- 左栏吸顶滚动；顶部 44px 单行 KPI 条显示 Ready、Blocked、Short、OTD 与 Read-only；当前队列项用 2px 深青绿左边框与 `#F0FDFA` 淡底。
- 队列下方 Standup Kit 按当前快照生成早会简报；Signals 可进入 Humidity 或 Suppliers。
- 决策区保留推荐、影响、候选线、草稿和证据；Decision 标签内完成选线、到货数量/日期调整、模拟、受影响订单与带入草稿。
- 1440×900（>860px 高度）候选表内部滚动，默认完整露出 3–4 行；Receipt what-if 固定贴底，Ready/Entered/Displaced/Target 结果与订单明细/带入草稿紧凑同一行。≤860px 高度时候选全部展开、what-if 随正文下移，由工作区滚动承载，不再裁切。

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

## 页面密度

- Dispatch：KPI 与 What-if 压缩为单行，队列和右侧详情抽屉各自内部滚动，`BASKETS`、`SHORTAGE / NEED` 表头完整。
- FEFO：查询区压缩，列宽固定，状态胶囊可换行，按钮使用紧凑的 `Hold Sim` / `Restore`；>860px 时 9 行审计表内部滚动，≤860px 时审计与 hold 明细全部展开、随工作区滚动。
- Suppliers：4 KPI 单行，OTD 图与明细并排，`Excluded from OTD denominator` 可换行；≤860px 时 OTD 图/明细全部展开，drilldown 保留内部滚动（数万行装运历史）。
- Humidity：模式/预警单行，摘要与 7:5 两栏收在一屏，replay 折叠，Weather Poll Reliability 固定贴底。
- Overview：4 KPI、健康条、隔离参考与 footer 一屏；Action Kit 列表/编辑器内部滚动，来源与边界固定。

## 视觉与验证

- 色彩 token：品牌深青绿 `#0F766E`/`#115E59`、正向 `#047857`、警告 `#B45309`、阻塞 `#BE123C`，只读与数据源使用中性 slate；主按钮炭黑 `#0F172A`，每个主内容区最多一个。
- 选中态统一 2px 青绿左边框 + 淡青底；Today 候选行与 Action Kit 选中项另显示 Selected 胶囊；供应商 OTD 按 <58/58–63/≥63 着色；湿度区分 Advisory 与 Normal。
- `python -m unittest discover -s tests -q`：29 项通过。
- `python -m scripts.verify http://127.0.0.1:58200 --source official-csv --agent`：全部通过。
- 浏览器走查：1440×900 与 1280×900 的 7 页保持一屏、外层滚动 0；1440×800、1280×800、1366×768、1024×700 在工作区自然滚动，Today/FEFO/Suppliers 的选择/展开态均无 clipped/offscreen 内容；顶栏零重叠，Ask 关闭按钮可见，FEFO/Suppliers/Humidity 徽章与表头不裁切。

## 文件

- `web/app.js`、`web/shell.css`、`web/index.html`：壳层、导航、路由、全局 Ask。
- `web/views/today.js`、`web/today.css`：Today 主从工作区。
- `web/views/actions.js`、`web/actions.css`：Action Kit。
- `web/ask-drawer.js`、`web/answer.js`：全局 Ask 与回答/证据渲染。
- `rush/partner.py`、`rush/api.py`：策略订单明细、敏感度、artifact 场景、lot 深链接。
