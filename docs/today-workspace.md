# Today Workspace · 融合后的运营工作台

候选预览：`http://43.139.159.100:58200/`。正式 v0.4.1、main、Release、IPM、Open Exchange、README、文章与视频均未改动。

## 信息架构

- 左侧固定导航：Today、Monday Dispatch、FEFO Lot Picker、Suppliers & OTD、Humidity & Alerts、Warehouse Overview、Action Kit。
- 顶栏 44px 单行：视图标题与核心摘要、ERP Snapshot、Pick Day、Weather Basis、数据源、Ask Partner（⌘K）与 System；Pick 只显示日期，不带星期后缀。
- 1280–1440 三组场景胶囊单行零重叠；主内容区不再重复页面大标题。
- `Run Lot Hold Demo` 移入 Today 的 Gingerbread 决策，不再占全局栏。
- Hash 路由：`#/brief`、`#/dispatch?order=<orderId>`、`#/fefo?lot=<lotId>&item=<itemId>`、`#/suppliers?supplier=<id>`、`#/actions?kind=<artifactKind>`；刷新、后退和证据深链接可恢复，并由同一 pinned 快照回填顶栏 ERP Snapshot 与侧栏徽章。

## 壳层与加载

- document 始终锁定 100vh。可视高度 >860px 且宽度 >1400px 时使用一屏布局，长表格/长正文保留局部滚动；可视高度 ≤860px，或宽度 ≤1400px 且高度 ≤920px 时，正文自然增高，由 workspace 滚动承载，避免把内容截断在视口底部。<1024px 恢复自然滚动。
- 首屏在 ES modules 加载完成前就显示静态 boot splash 与 skeleton，顶栏/侧栏先可用；Today 自己的加载骨架、错误提示和 Retry 保留。首屏空白时间只呈现明确的“正在准备固定快照”，而不是无反馈的空主区。
- 1440×900 与 1920×1080 保持一屏；1280×900、1440×768、1440×800 采用自然滚动降级，document 仍不滚动。Dispatch 队列/详情抽屉、Suppliers 装运明细等超长列表保留局部滚动。
- 切换页面时重置 workspace 滚动位置；证据 chip 关闭 Ask 抽屉并跳到对应订单/批次/供应线。

## Today

- 左栏吸顶滚动；顶部 44px 单行 KPI 条显示 Ready、Blocked、Short、OTD 与 Read-only；当前队列项用 2px 深青绿左边框与 `#F0FDFA` 淡底。
- 队列下方 Standup Kit 按当前快照生成早会简报；Signals 可进入 Humidity 或 Suppliers。
- 决策区保留推荐、影响、候选线、草稿和证据；Decision 标签内完成选线、到货数量/日期调整、模拟、受影响订单与带入草稿。
- 1440×900 候选表默认完整露出 3–4 行，Receipt what-if 固定贴底，Ready/Entered/Displaced/Target 结果与订单明细/带入草稿紧凑同一行；1920×1080 可露出约 8 行。1280×900 与 1440×768 不再压缩候选表，而是展开全部候选并由页面滚动；推荐、候选与模拟器仍可顺序到达。
- 推荐行明确显示“唯一已过 ETA 的 Cocoa Ridge 线”；Why 中给出真实规则：past-ETA 池 → 可解锁订单数 → 供应商 OTD → ETA → 订单顺位 → 数量。同供应商的 160/151/250 件线虽同 OTD 但 ETA 更晚，不在首选池；数量只是最后一级并列处理。

## In-place Morning Review

- Today 左栏 `PRIORITY QUEUE` 顶部提供可选入口：无进度时为 `Start Morning Review`，有 Reviewed/Deferred/needs-recheck 时为 `Resume Review`；不会新增左侧一级导航，也不改变自由工作台。
- 进入后左栏切换为 `Morning Review` 标题、Reviewed/Deferred/needs-recheck 计数与 3 段进度；当前步骤深青绿，Reviewed 绿、Deferred 浅琥珀、Pending 浅灰。队列卡片显示 Step 与状态；Deferred 不计入 Reviewed。
- 右栏底部在 1440×900/1920×1080 固定为紧凑 footer：Prev（Step 2/3 起）、当前步骤、Defer/Reopen、Ask Partner 与深青绿上下文主按钮。主按钮按 Decision/Draft/status 切换为 Calculate & Review Impact、Review Chase Draft、Review Hold Notice、Review Policy Memo、Mark Reviewed & Next、Confirm & View Standup Plan 等；不伪造已完成动作。
- 复核结论只保存在当前会话的前端状态。全局 Pick Day、天气口径或关键输入（候选线、到货数量/日期、lot-hold 模拟开关、策略/敏感度、草稿参数）变化后，已 Reviewed 的受影响步骤自动降为 `needs_recheck`，显示琥珀标记与原因；不静默保留过期结论。
- `View Standup Summary` / 最后一步可打开 `Morning Review Summary — Standup Action Plan`：Reviewed 项列出真实选线、最低 ask、条件性 hold 语义与所选策略；Deferred 单独汇总；Needs re-check/Pending 诚实保留基线。右侧可编辑 8:00 AM Standup Brief 复用 `/partner/artifact?kind=standup-brief`，支持 Copy Standup Brief 与 Open in Action Kit；没有第二套文档、审批或任务系统。
- `Exit` / `Exit Review Mode` 只隐藏 footer 并回到自由浏览，保留状态和草稿；可继续点击队列、Evidence 或其他页面。低高度视口允许工作区自然滚动，footer 跟随内容，不覆盖候选表、模拟器或草稿编辑器。
- 草稿正文按 `decisionId` 在会话内缓存；Step 1→2/3 切换、Summary `Open chase draft`、跨页面返回后仍保留手工编辑。触发 `needs_recheck` 时不会静默重建或覆盖草稿，草稿区与 footer 显示“假设已变更”，Regenerate 需用户明确确认后才替换。

## 三条决策闭环

- 供应商催货：候选线可按 Balanced、Best OTD、Largest line、Earliest ETA 排序；推荐线固定，不因排序改变。Order-ID 并集单独说明。真实推荐规则为 past-ETA 池优先，再按可解锁订单数、供应商 OTD、ETA、订单顺位、数量排序；AI 工具 `rank_chase_priorities` 与 UI 使用同一规则。Receipt what-if 调 `/dispatch/simulate`，显示 Ready、Entered、Displaced、Target 与订单明细。草稿侧栏显示最新试算；仅在草稿未手工修改时自动重建，否则保留编辑并提示；重新生成需二次确认。
- 库存隔离：先完成质量检查；室外湿度只是 Advisory，当前没有已确认的批次缺陷，也不执行冻结。若现场检查确认问题，可用 `/dispatch/lot-hold` 的只读模拟查看 Ready 变化、改分配和失去覆盖订单，并使用预先准备的条件性 hold notice / customer-impact list。
- 履约策略：真实比较四种计划与进入/退出订单；Protected promise 标为 Fallback，默认仍为 Promise-date；+0/+25/+50 额外库存敏感度来自同一引擎，不伪造未预计算计划。

## Action Kit

- 五类材料：Standup brief、Supplier chase message、Conditional hold notice、Customer-impact list、Policy memo，全部走 `/partner/artifact`。
- Hold notice 明确为“检验确认缺陷后才执行”的条件性草稿；正文写明未执行冻结、原生库存未改变，并列出检查步骤与预先准备的改分配/客服跟进。
- 显示 Pick Day、天气口径、生成时间、来源记录与 Draft · not sent；上下文变化提示过期，手工编辑后重新生成需确认。
- 选中态与 Today 队列一致；Copy 是唯一实心炭黑主按钮。不建设任务、审批、通知或协同系统。

## Ask Partner

- 全局入口与 ⌘K；Today、Dispatch、FEFO、Suppliers 的当前对象和只读模拟条件注入 focus。
- 打开抽屉时先显示 Checking AI status，再根据 `/agent/status` 切换 Live AI 或 No live AI；不再在状态未知时误报 No live AI。Live AI 可用时保留真实 tool-calling 与 grounding；不可用时只提供调用现有确定性引擎的 Deterministic tool queries，不伪造模型答案或工具轨迹。
- 独立 SCO 环境已验证 Live AI：对象 focus 继承、真实工具调用、多轮追问、跨会话隔离、数字 grounding 与证据跳转；公网候选仍无模型密钥，保持 No live AI 降级。
- 证据 chip 使用绿色勾/琥珀警告与精确对象跳转。

## 页面密度

- Dispatch：KPI 与 What-if 压缩为单行，队列和右侧详情抽屉各自内部滚动，`BASKETS`、`SHORTAGE / NEED` 表头完整。
- FEFO：查询区压缩，列宽固定，状态胶囊可换行，按钮使用紧凑的 `Hold Sim` / `Restore`；宽屏高视口时 9 行审计表内部滚动，低高度/窄桌面时审计与 hold 明细全部展开、随工作区滚动。
- Suppliers：4 KPI 单行，OTD 图与明细并排，`Excluded from OTD denominator` 可换行；低高度/窄桌面时 OTD 图/明细全部展开，drilldown 保留内部滚动（数万行装运历史）。
- Humidity：模式/预警单行，摘要与 7:5 两栏收在一屏，replay 折叠，Weather Poll Reliability 固定贴底。
- Overview：4 KPI、健康条、隔离参考与 footer 一屏；Action Kit 列表/编辑器内部滚动，来源与边界固定。

## 视觉与验证

- 色彩 token：品牌深青绿 `#0F766E`/`#115E59`、正向 `#047857`、警告 `#B45309`、阻塞 `#BE123C`，只读与数据源使用中性 slate；主按钮炭黑 `#0F172A`，每个主内容区最多一个。
- 选中态统一 2px 青绿左边框 + 淡青底；Today 候选行与 Action Kit 选中项另显示 Selected 胶囊；供应商 OTD 按 <58/58–63/≥63 着色；湿度区分 Advisory 与 Normal。
- `python -m unittest discover -s tests -q`：31 项通过。
- `python -m scripts.verify http://127.0.0.1:58200 --source official-csv --agent`：全部通过。
- `python -m scripts.verify http://127.0.0.1:58174 --source sco --native --agent`：核心任务、原生 KPI/Dashboard/立方体、Live AI 全部通过（独立 SCO 环境）。
- 浏览器走查：1440×900 与 1920×1080 的 7 页保持一屏、外层滚动 0；1280×900、1440×768、1440×800 在工作区自然滚动，Today/FEFO/Suppliers 的选择/展开态均无 clipped/offscreen 内容；顶栏零重叠，Ask 关闭按钮可见，FEFO/Suppliers/Humidity 徽章与表头不裁切。
- 详细证据与限制见 `docs/final-validation.md`。

## 文件

- `web/app.js`、`web/shell.css`、`web/index.html`：壳层、导航、路由、首屏 boot splash、全局 Ask。
- `web/views/today.js`、`web/today.css`：Today 主从工作区、推荐依据、条件性 hold 语义。
- `web/views/actions.js`、`web/actions.css`：Action Kit。
- `web/ask-drawer.js`、`web/answer.js`：全局 Ask、状态检查与回答/证据渲染。
- `rush/partner.py`、`rush/tools.py`、`rush/agent.py`：策略、hold 语义、推荐规则、AI 工具与 grounding。
- `iris/HolidayRush/Dispatch.cls`：原生 SCO API 注册 `/partner/today`、`/partner/artifact`、`/partner/ask`。
