# Final candidate validation — 2026-12-11

候选分支：`partner/v0.5`。最终提交标识以交付消息中的 commit 为准；公网候选预览：`http://43.139.159.100:58200/`。正式 v0.4.1、正式公网 Demo、main、Release、IPM、Open Exchange、README、技术文章、YouTube 与全部参赛物料保持冻结。

## 结论

从候选验收角度，核心业务体验、四项 SCO 任务、原生 KPI/立方体/Dashboard 定义与 Live AI 工具链均已通过验证，具备进入产品定稿讨论的条件。正式定稿仍由用户与产品主控确认；需要用户介入的事项见文末。

## 本轮修复

### 1. 首次加载空白

- 根因：公网预览的 Python 静态服务器逐个加载 ES modules，首个页面在 app.js 执行前主区为空；业务 API 本身不是唯一耗时点。
- 修复：在 `index.html` 主工作区加入首屏静态 boot splash + skeleton + Reload，顶栏/侧栏先可用；Today 自己的快照骨架、错误提示和 Retry 保留；非 Today 深链接也走同一 boot splash。
- 验证：延迟 app.js 时，首屏即显示“Loading the operations workspace…”与 skeleton；app.js 加载后 splash 移除，Today 骨架接管。未启动大规模性能改造。

### 2. 低高度桌面视口

- 1440×900：7 页一屏、document/workspace 外层滚动 0；Today 候选表 266px，完整露出 3–4 行；what-if 完整。
- 1280×900：Today 改为自然滚动（workspace 326px），10 条候选全部展开，无 clipped/offscreen；其余 6 页仍一屏。
- 1440×768：Today 自然滚动（workspace 373px），候选全部展开；无 clipped/offscreen。
- 1440×800：Today 自然滚动（workspace 341px），候选全部展开。
- 1920×1080：7 页一屏；Today 候选表 450px（约 8 行）。
- 所有尺寸顶栏 `scrollWidth == clientWidth`，无胶囊重叠；Dispatch 队列/详情抽屉、Suppliers 数万行装运明细保留局部滚动。

### 3. 库存隔离业务语义

- Gingerbread 决策改为“检查姜饼批次”，不再显示“Hold the lot and execute the reassignment”。
- 全部语义统一为：室外湿度仅 Advisory；没有已确认批次缺陷；不执行冻结；若现场质量检查确认问题，使用只读模拟准备的改分配与客户影响方案；原生库存未被修改。
- 同步更新：Today 推荐/Why/边界提示、Standup brief、Action Kit 的 Conditional hold notice、Hold plan facts、Ask 的 lot focus scenario 与 Live AI 上下文。
- Action Kit 正文明确“Prepared draft only… no confirmed lot defect… no hold has been executed”。

### 4. 推荐供应线的真实依据

- 真实规则：past-ETA 池优先 → 可解锁订单数 → 供应商 OTD → ETA → 订单顺位 → 数量。
- 本轮 Cocoa Ridge 440 件：10 条线均解锁 23 单；4 条已过 ETA；Cocoa Ridge 以 67.0% OTD 领跑 past-ETA 池；440 件是 Cocoa Ridge 唯一已过 ETA 的线。同供应商的 160/151/250 件线同 OTD 但 ETA 为 2026-12-12/13/15，不在首选池；数量只是最后一级并列处理。
- UI 推荐行直接显示“only past-ETA line”，Why 展开完整规则；`rank_chase_priorities` 工具、prepared context 与 Live AI 使用同一规则。
- Live AI 专项回答：“wins on supplier OTD, not quantity”，grounding full；不再出现 AI 推荐 Harvest Hollow 与 UI 推荐 Cocoa Ridge 的不一致。

## In-place Morning Review（2026-12-11）

- Today 左栏保留自由工作台，并增加可选的三步复核入口：`Start Morning Review` / `Resume Review`；进度、Reviewed、Deferred、needs-recheck 状态、3 段进度条与队列卡片 Step/状态均就位。Deferred 不计入 Reviewed。
- 右栏 footer 只在复核激活时出现，按 Decision/Draft/status 切换主按钮：`Calculate & Review Impact` → `Review Chase Draft` → `Mark Reviewed & Next`；Step 2 `Review Hold Notice`；Step 3 `Review Policy Memo` → `Confirm & View Standup Plan`。Reviewed 项显示 `Next Step` / `View Standup Summary`，Deferred 可 Reopen。
- 全局 Pick Day 或 Weather 口径、候选线、到货数量/日期、lot-hold 模拟开关、策略/敏感度、草稿参数变化后，受影响且已 Reviewed 的步骤自动降为 `needs_recheck`，队列/进度显示琥珀状态，工作区/草稿显示原因；不静默保留过期结论。
- `View Standup Summary` 与最后一步打开 `Morning Review Summary — Standup Action Plan`：Reviewed 列表使用真实选线、最低 ask、条件性 hold 语义和所选策略；Deferred 单独列出；Pending/needs-recheck 保留基线。8:00 AM Standup Brief 复用现有 `/partner/artifact` standup-brief，可编辑、Copy、Open in Action Kit；无第二套文档/审批/任务系统。
- 已验证：完整 P1→P2→P3→summary、上下步/Defer/Reopen、Reviewed 排除 Deferred、stale 降级（line、Pick Day、Weather）、Ask Partner footer focus、Exit 保留状态与草稿、跨页面返回保留、early summary、Copy Standup Brief、Open in Action Kit；1440×900/1920×1080 单屏，1280×900/1440×768/1440×800 自然滚动；低高度 footer 跟随内容、不覆盖候选表/模拟器/草稿编辑器；modal close 按钮可见。真实 SCO 工作台 smoke 通过，`scripts.verify --source sco --native` PASS。
- 手工草稿按 `decisionId` 做前端会话缓存并回归通过：Step 1→2/3 切换、Summary `Open chase draft`、跨页面返回均保留编辑；`needs_recheck` 时手工编辑不被静默覆盖，草稿区与 footer 提示假设已变更，Regenerate 需确认后才替换。
- 说明：复核状态是本会话前端状态，不写 ERP/SCO 库存、不发送邮件、不新建审批/任务。低高度视口为自然滚动布局，footer 位于决策内容之后而非浮层覆盖；1440×900 与 1920×1080 的 footer 固定在工作区底部。

## 独立 SCO 环境验证

环境：Docker Compose `supplychainorchestrator-community:2026.1-1.7.3` + Web Gateway，独立于公网候选；datasetVersion `90f15b90705043aab2cd79092db925acc3604a62`，`source=sco`。

| 官方任务 | 验证证据 |
| --- | --- |
| Supplier Performance KPI | 原生 KPI `HolidayRushSupplierOTD` rawValue=994，baseValue=1667；API OTD 994/1667，6 家供应商；cube axis size 2 |
| Next-Expiring Lot API | `/inventory/fefo` 选中 lot 258f96f8-0007-4008-9ec4-00623a2778ea，50 件，exp 2027-01-14，cutoff 2027-01-04；9 行审计；原生库存仍为 50；Day-21 边界用例 PASS |
| Humidity Alerts | demo 状态 high，issueId 已 linked，outdoorOnly=true；recorded 为 awaitingSecondObservation；原生 issue count=1；WeatherJob replay 错误 4；湿度 KPI=88 |
| Warehouse Dashboard | API 140 due / 23 blocked，references 38 forecast / 24 threshold；原生 `HolidayRushWarehouse.dashboard` 存在，4 个 widget，supplierAxisSize=2，humidityAxisSize=1 |

- `python -m scripts.verify http://127.0.0.1:58174 --source sco --native --agent`：四项核心任务、原生 KPI/Dashboard/立方体、Live AI 全部 PASS。
- 原生 Dashboard 限制：SCO Community Edition 镜像不提供 DeepSee Web Portal，无法给出 `/csp/sys/bi` 的浏览器截图；已通过 `HolidayRush.Install.DashboardEvidence()` 打开原生定义并读取 widget/dataSource 与 MDX 轴大小。没有用自建工作台冒充原生 Dashboard。
- 为让独立 SCO 环境也能承载候选工作台与情境式 Ask，原生 `HolidayRush.Dispatch` 仅新增 `/partner/today`、`/partner/artifact`、`/partner/ask` 三条路由；已编译并验证。

## Live AI 验证

独立 SCO 环境 `/agent/status` 为 `live`；未读取、输出或复制任何密钥。

- 结构化验证 PASS：weather-labelled briefs、真实 tool-calling、bounded multi-turn（1 unit → 2 units 重算）、跨会话隔离、输入校验。
- UI Live Ask（SCO 工作台）：Today 从 Live SCO 加载；Gingerbread lot focus 正确注入；回答调用 `simulate_lot_hold` / `get_dispatch_overview`；grounding full，6/6 evidence verified；证据 chip 精确跳到 `#/fefo?lot=258f96f8-…`。
- 条件性 hold 回答：25/25 数字匹配、5/5 证据 verified；“No hold has been executed”、41 单改分配、1 单受阻、0 新可配齐、Ready 117→116；明确 outdoor humidity 只是 advisory。
- 推荐依据专项：past-ETA/OTD/quantity 层级解释正确，grounding full。
- 中文提问：模型以中文回答，grounding full；UI 关键业务标签与风险提示已翻译。
- 观察到一次 provider 503（AI_UNAVAILABLE），重试后恢复；Ask 抽屉在状态未知时显示 Checking AI status，不再误报 No live AI。
- 公网候选仍无模型密钥，保持 No live AI / Deterministic Tool Queries；不能用确定性查询替代 Live AI 验收。

## 回归与限制

- `python -m unittest discover -s tests -q`：31 项通过。
- Official CSV 公网候选：`scripts.verify --source official-csv --agent` PASS；7 页浏览器矩阵无 clipped/offscreen、无控制台错误。
- SCO：core + native + agent PASS。
- 仍需用户介入：
  1. 若要在公网候选上验收 Live AI，需授权一个候选模型配置（环境变量或 `.local/agent-config.json`）；请勿复制正式 Demo 凭据。
  2. 若正式材料必须包含原生 Dashboard 的 Portal 截图，需要启用带 DeepSee Web Portal 的 SCO 镜像；当前 CE 镜像只能提供原生定义/查询证据。
  3. 生成材料（Action Kit 草稿正文）仍为英文；UI 标签、关键结论和风险提示已中文化。若要求成品材料中文，需要服务端产物本地化。
- 未发布、未合并、未确认定稿；正式物料保持冻结。
