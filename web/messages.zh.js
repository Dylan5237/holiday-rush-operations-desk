// English labels are stable keys. Numbered slots preserve order IDs, dates, and values.
const rows = `
{0} priorities	{0} 项优先工作
Review all three priorities	依次复核三项工作
Follow up on Candy Canes	跟进 Candy Canes 到货
{0} orders waiting for {1}	{0} 单正等待 {1} 到货
Re-check draft for {0} units →	重新核对 {0} 份催货草稿 →
Review draft for {0} units →	复核 {0} 份催货草稿 →
Standup summary	晨会汇总
Recommended follow-up	建议跟进
Ask {0} for {1} units	向 {0} 确认能否到货 {1} 份
{0} units in transit · ETA {1} · {2}% on time	在途 {0} 份 · 预计到货 {1} · 准时率 {2}%
Compare lines →	对比供应线 →
Inspect the lot before placing a hold	现场检查后再决定是否暂扣
Outdoor humidity is a warning. No defect is confirmed and no hold has been placed.	室外湿度仅作预警。尚未确认质量问题，未实际暂扣。
Keep promise-date priority	继续按承诺日期优先
For more orders, compare the protected plan before switching priorities.	若要多履约，请先比较保护逾期承诺的方案。
Test a delivery	到货试算
Units to test	试算数量
Simulation only	仅模拟
· due {0}	· 承诺日 {0}
if {0} arrive by pick day	若拣货日前到齐 {0} 份（含当天）
· {0} units needed by pick day	· 至迟拣货日需到货 {0} 份
· {0} unit needed by pick day	· 至迟拣货日需到货 {0} 份
What if the gingerbread lot is also held?	如果同时暂扣姜饼批次，履约会怎样？
Plan together →	联合决策 →
Compare {0} supply lines	对比 {0} 条供应线
Each line can cover the same {0} blocked orders. Count each order once.	每条供应线可解锁的都是相同的 {0} 单，不可重复相加。
Selecting a line updates the simulation and draft. The recommendation stays fixed.	选择供应线后，试算与草稿随之更新，推荐保持不变。
Partial receipt · {0} of {1} units needed to clear all blocked orders.	部分到货 · 当前试算 {0} 份，解除全部阻塞需要 {1} 份。
Partial request · {0} of {1} units needed to clear all blocked orders.	部分催货 · 当前请求 {0} 份，解除全部阻塞需要 {1} 份。
Same total. #{0} replaces #{1}. Stock is unchanged.	总单数不变，#{0} 替换 #{1}。未改变实际库存。
Stock is unchanged.	未改变实际库存。
{0} Stock is unchanged.	{0} 未改变实际库存。
Only if inspection confirms a defect	仅在现场确认质量问题后考虑暂扣
This tests the hold alone. If a delivery also arrives,	此处仅模拟暂扣。若同时到货，请
check both events together →	联合核对两件事 →
Review before sharing. Nothing is sent or executed.	分享前请复核，未发送也未执行任何操作。
Edited in this browser	已在本浏览器编辑
Quick checks	快捷核对
Quick check	快捷核对
Read-only · no model call	只读核算 · 不调用模型
Checking AI availability. Quick checks still work.	正在检查模型状态。仍可使用快捷核对。
The engine calculates the numbers. AI explains them using read-only tools.	数字由引擎计算，AI 通过只读工具解释结果。
AI status is unavailable. Quick checks still work.	未能获取 AI 状态，仍可使用快捷核对。
Free-form questions are unavailable. Choose a quick check.	当前不支持自由提问，请选择快捷核对。
Check the selected decision	核对当前决策
Ask about your current selection or run a quick check.	可询问当前选项，也可以直接使用快捷核对。
Inspect the orders, shipments and lots behind this decision.	查看该决策涉及的订单、运输与批次。
Holiday Rush — Operations Desk	假日备货工作台
Skip to main workspace	跳到主工作区
Global operations context	工作台全局信息
System controls	系统工具
System	系统
Policy & Shortcuts	规则与快捷键
Warehouse controls	仓库业务控制
Warehouse actions	仓库业务操作
Sam's Operations Desk · Harrisburg, PA	Sam 的仓库工作台 · 宾州哈里斯堡
Live backend status from /api/holiday-rush/health — click for details	查看后端连接详情
Checking API…	正在检查后端…
Live SCO	SCO 已连接
Official CSV	官方 CSV 数据
API Offline · Retry	后端未连接 · 重试
Backend {0} · Source: {1} · Dataset: {2} (click for details)	后端状态 {0} · 数据源 {1} · 数据集 {2}（查看详情）
{0} — click to retry	{0}（点击重试）
Separated business timelines	业务日期
Frozen ERP snapshot date (read-only baseline facts)	固定的 ERP 快照日期
ERP Snapshot	ERP 快照
Frozen	已冻结
Pick Day	拣货日期
Scenario Pick Day	情景拣货日期
{0} (Sun)	{0}（周日）
{0} (Mon)	{0}（周一）
{0} (Tue)	{0}（周二）
{0} (Wed)	{0}（周三）
{0} (Thu)	{0}（周四）
{0} (Fri)	{0}（周五）
{0} (Sat)	{0}（周六）
Run Lot Hold Demo	试算批次停用
Open Humidity and Alerts view	打开湿度与预警
Weather…	正在加载天气…
Weather Offline	天气服务未连接
Weather signal error — click to open Humidity & Alerts	天气信号异常（点击查看湿度与预警）
Recorded Weather	历史天气
Live NWS Weather	NWS 实时天气
Synthetic Replay Weather	模拟天气回放
{0} Weather · High	{0}天气 · 湿度偏高
{0} · {1} · Outdoor weather advisory	{0} · {1} · 室外天气参考
Details & SCO	详情与 SCO
Policy	业务规则
Operations views	业务视图
Primary workbench views	主工作台页签
Monday Dispatch	周一出库
FEFO Lot Picker	先到期先拣
Suppliers & OTD	供应商准时率
Humidity & Alerts	湿度与预警
Warehouse Overview	仓库总览
Read-Only	只读
Read-only	只读
ERP read-only	ERP 只读
Loading…	加载中…
Loading metrics	正在加载指标
Loading records	正在加载记录
Unexpected error occurred.	发生未知错误。
Unable to load live data	无法加载后端数据
Unable to reach Holiday Rush REST API	无法连接 Holiday Rush 后端
Baseline context or dataset version changed. Reload to synchronize snapshot, pick day, and rule version.	基线或数据集版本已变更。请重新加载以同步快照、拣货日期和规则版本。
No fallback placeholder data is shown. Verify backend service health and retry.	请检查后端连接后重试。
↻ Retry	↻ 重试
Retry	重试
Close	关闭
Exit	退出
Copy	复制
✓ Copied	✓ 已复制
ID copied to clipboard.	编号已复制。
Lot ID copied to clipboard.	批次编号已复制。
Copy ID	复制编号
Order ID	订单编号
Customer	客户
Quantity	数量
Available Quantity	可用数量
Shipment ID	运单编号
Shipment Line ID	运单行编号
Full Shipment ID	完整运单编号
Purchase Order	采购单
Supplier	供应商
Carrier	承运商
SKU	SKU
Candy Canes (12 ct)	拐杖糖（12 支装）
Shipped	已发运
Delivered	已交付
In Transit	在途
Not reported	未上报
Empty (Unconfirmed)	未确认
Open	未结
PartialShip	部分发运
ok	正常
sco	SCO
official-csv	官方 CSV
recorded	历史记录
live	实时
demo	模拟
linked	已关联
eligible	符合条件
notTriggered	未触发
ELIGIBLE_BACKUP	符合拣货条件
EXCLUDED_DAY_21	排除：恰好剩余 21 天
EXCLUDED_SHORT_SHELF_LIFE	排除：保质期不足
EXCLUDED_EXPIRED	排除：已过期
SKIPPED_ZERO_QTY	跳过：零库存
MISSING_EXPIRY	排除：缺少到期日

Ready to Pack	可整单配齐
Whole-Order	按整单
Blocked Orders	缺料订单
Bottleneck · {0}	缺料瓶颈 · {0}
Eligible / Need	合格库存 / 需求
{0} · in-transit excluded	{0} · 不含在途
Plan Status	计划状态
Baseline (+0)	基线（+0）
Snapshot {0} · Read-only	快照 {0} · 只读
{0} due	{0} 单待发
{0} baskets remaining	剩余 {0} 份礼篮
Read-only receipt simulator	只读补货试算
Baseline (+0) · {0} (On-Hand: {1})	基线（+0）· {0}（现货 {1}）
What-If Sim	试算
What-If Receipt	假设到货
Preset receipt quantities	预设到货数量
Custom receipt quantity	自定义到货数量
Decrease simulated receipt by 1	假设到货数量减 1
Custom qualified receipt quantity	自定义合格到货数量
Increase simulated receipt by 1	假设到货数量加 1
Reset	重置
Done	完成
Baseline · Read-Only (On-Hand: {0})	基线 · 只读（现货 {0}）
🔒 Sim +{0} · Read-Only (On-Hand: {1})	🔒 假设 +{0} · 只读（现货 {1}）
🔒 Sim +{0} {1} (On-Hand {2})	🔒 假设 +{0} {1}（现货 {2}）
🔒 Sim: +{0} {1} (On-Hand: {2})	🔒 假设 +{0} {1}（现货 {2}）
Options & Dates ▾	选项与日期 ▾
Options & Dates ▴	选项与日期 ▴
Compare	对比
Simulation comparison basis	试算对比基准
vs. Baseline (+0)	对比基线（+0）
vs. Previous Step	对比上一步
Baseline +{0} → Current +{1}	基线 +{0} → 本次 +{1}
Previous +{0} → Current +{1}	上一步 +{0} → 本次 +{1}
Available	可用日期
Expiration	到期日期
Priority order queue	优先级订单队列
Filter dispatch orders	筛选出库订单
All ({0})	全部（{0}）
Blocked ({0})	受阻（{0}）
Changed ({0})	有变化（{0}）
Newly Ready ({0})	新增可配齐（{0}）
Displaced ({0})	挤出（{0}）
Search Order ID or Customer (/)	搜索订单号或客户（/）
Priority rule	优先级规则
CommittedShipDate ASC → PlacedDate ASC → OrderId ASC (Locked)	按承诺发货日、下单日、订单编号依次升序
Rank	顺位
Commit Ship	承诺发货
Remaining	剩余
Shortage / Need	缺料 / 需求
Sim Status	试算状态
Placed {0}	下单 {0}
Commit {0}	承诺发货 {0}
Past Pick Day	拣货日已逾期
Past Due on Pick Day	拣货日已逾期
{0} bskt	{0} 份礼篮
{0} short	缺 {0}
Need: Covered	所需物料齐备
Need: {0}	需要 {0}
READY	可配齐
BLOCKED	受阻
NEWLY READY	新增可配齐
DISPLACED	挤出
Inspect →	查看 →
Order evidence and inbound chase drawer	订单证据与到货追踪
Rank #{0} / {1}	顺位 #{0} / {1}
Placed: {0} | Commit Ship: {1}	下单：{0} | 承诺发货：{1}
Close order drawer	关闭订单详情
Missing components and BOM shortages	缺少的物料
BOM Shortages	物料缺口
Need {0}	缺 {0}
Inspect in FEFO Lot Picker ({0}) →	在批次拣选中查看 {0} →
Conditional unlock preview	订单配齐条件
Conditional Unlock Preview (Read-Only)	订单配齐条件（只读）
Min. Qualified Receipt (Under Stated Conditions):	按所列条件的最小合格到货量
+{0} units of {1}	+{0} 件 {1}
Assumptions: SKU {0} | Available {1} | Expiration {2} | Line {3}	假设：SKU {0} | 可用 {1} | 到期 {2} | 运单行 {3}
Order shortage:	订单缺口
units	件
{0} units	{0} 件
Preview +{0} Impact	预览 +{0} 的影响
Candidate inbound supply verification	候选到货核实
Candidate Inbound Supply	待核实在途来货
Pending dock confirmation — not counted in on-hand stock.	等待收货确认，暂未计入现货。
In-Transit (Not On-Hand)	在途（未入库）
ETA Past Snapshot · Delivery Unconfirmed	预计到货已过快照日 · 签收未确认
In-Transit Qty & Status	在途数量与状态
{0} × {1} (Shipped)	{0} × {1}（已发运）
ETA / Delivery Date	预计到货 / 实际签收
{0} / Empty (Unconfirmed)	{0} / 未确认
Shipment & tracking details	运单与追踪详情
Requested / Committed	采购要求 / 供应商承诺
Latest Coordinate	最新坐标
Copy Chase Brief	复制催货摘要
Use in Read-Only Sim	用于只读试算
Inspect Supplier OTD →	查看供应商准时率 →
Remaining demand lines	剩余需求行
Order lines ({0} remaining, {1} shipped)	订单行（{0} 行待发，{1} 行已发）
Line {0} · {1}	行 {0} · {1}
{0} remaining	剩余 {0}
{0} (Ordered {1}, Shipped {2})	{0}（已订 {1}，已发 {2}）
Already shipped by snapshot (0 remaining): {0}	快照前已发完：{0}
What-If Mode	试算模式
SCO live stock unchanged ({0})	SCO 现货仍为 {0}
Simulation Diff	试算差异
Baseline (+0): {0} → Simulated (+{1}): {2}	基线（+0）：{0} → 试算（+{1}）：{2}
Net Change: {0}	净变化：{0}
+{0} Newly Ready (Entered)	+{0} 新增可配齐
-{0} Displaced (Exited)	-{0} 从配齐队列退出
▼ Expand Entered & Displaced Breakdown ({0} / {1})	▼ 展开新增与挤出明细（{0} / {1}）
Order Swap Detected	订单换位

FEFO query controls	批次查询
FEFO Lot Picker (First-Expired, First-Out)	先到期先拣（FEFO）
Select earliest-expiring eligible lot strictly exceeding Pick Day + 21 calendar days, or test any listed lot on read-only hold.	选取拣货日后超过 21 天到期的批次，优先拣最早到期的合格批次。也可试算停用任一批次。
Strict Cutoff: > {0}	严格截止：晚于 {0}
Compare 12-11 vs 12-14	对比 12-11 与 12-14
Item SKU	物料 SKU
Quick SKU presets	快捷选料
Quick pick day toggles	快捷选日
Run FEFO Query	查询批次
FEFO rule & sort order	先到期先拣规则
Pick Rule: Quantity > 0 AND ExpirationDate > Pick Day + 21 Calendar Days (Exact Day 21 Excluded) · Sort: ExpirationDate ASC, InventoryRowUID ASC	只拣数量大于 0 且保质期超过拣货日后 21 天的批次。按到期日、批次编号依次升序。
Recommended FEFO lot	推荐先拣批次
Pick First (FEFO)	优先拣选
Pick Day: {0}	拣货日期：{0}
Inventory Row UID (Lot ID)	库存记录批次号
Copy Lot ID	复制批次号
Expiration Date	到期日期
Shelf-Life Margin vs Cutoff	剩余保质期与截止差额
{0}d from Pick Day	拣货日后 {0} 天
{0}d from Pick Day (+{1}d above cutoff)	拣货日后 {0} 天（超出截止 {1} 天）
Full lot audit table	完整批次核对表
Warehouse Lot Audit — {0}	仓库批次核对 · {0}
Click	点击
Simulate Hold	试算停用
on any known lot row to evaluate read-only dispatch impact without mutating stock.	，查看该批次停用后的订单影响。
{0} lots audited	已核对 {0} 个批次
Days from Pick Day	距拣货日天数
Cutoff (> {0})	截止（晚于 {0}）
Audit Status	批次判定
Lot-Hold Trial	停用试算
{0}d (excluded)	{0} 天（排除）
+{0}d eligible	+{0} 天（合格）
Excluded: Expired	排除：已过期
Excluded: <= 21d Shelf Life	排除：剩余不超过 21 天
Excluded: Exact Day-21 Cutoff	排除：恰好剩余 21 天
Eligible Backup	合格备选
Simulating Hold · {0}	正在试算停用 · {0}
Lot hold simulation loading	正在加载批次停用试算
Calculating read-only dispatch & lot replacement impact…	正在计算订单和换批影响…
Restore Plan	恢复计划
Restore Original Plan	恢复原计划
Restored original dispatch plan.	已恢复原出库计划。
Showing the previous results for {0} on {1}.	当前显示 {0} 在 {1} 的上次查询结果。
{0} units on hand	现货 {0} 件
Lot-Hold Simulation	批次停用试算
Lot Hold Impact	停用影响
Ready Orders	可配齐订单
Eligible Stock	合格库存
Blocked orders (previously ready, now short)	受阻订单（原可配齐）
Reassigned ready orders (replacement lot or qty shifted)	可配齐但需换批的订单
Newly ready orders (unlocked after reallocation)	重分配后新增可配齐的订单
Reassigned Ready	可配齐但需换批
Reassigned · Ready	已换批 · 可配齐
Replacement lots used	使用替换批次
Previously ready, now short	原可配齐，现缺料
Read-only dispatch	只读出库试算
{0} net	净变化 {0}
{0} orders changed allocation.	{0} 张订单的配货发生变化。
Ready orders changed by {0}.	可配齐订单净变化 {0} 单。
Before (Baseline Lots)	调整前批次
After (Simulated Lots)	试算后批次
None (Unallocated)	未分配
None (Shortage)	缺料
Shortage: {0}	缺料：{0}
Show all {0} orders ({1} more)	显示全部 {0} 单（还有 {1} 单）
No previously ready orders became blocked under this lot hold.	没有原本可配齐的订单因此受阻。
No ready orders changed lot assignments.	可配齐订单均无需换批。
No previously blocked orders became newly ready after reallocation.	重分配后没有新增可配齐订单。
Read-only lot-hold trial result	只读批次停用试算结果
Read-Only Hold (-{0} eligible)	只读停用（合格库存减少 {0} 件）
Lot {0}	批次 {0}
Pick Day: {0} · Lot Qty: {1} · Exp: {2} · Eligibility: {3} · Read-Only (SCO inventory untouched)	拣货日：{0} · 批次数量：{1} · 到期：{2} · 判定：{3} · 只读试算
Lot hold trial metrics	批次停用结果指标
Reassigned / Newly Ready	换批 / 新增可配齐
Replacement lot shifts	替换批次变动
No-Op · Already Expired	无影响 · 批次已过期
No-Op · Day-21 Boundary	无影响 · 恰好剩余 21 天
No-Op · <= 21d Shelf Life	无影响 · 剩余保质期不超过 21 天
No-Op · Zero Stock	无影响 · 零库存
No-Op · Not in Eligible Pool	无影响 · 不在合格库存内
No inventory deduction — lot is already expired	批次已过期，合格库存无变化
No inventory deduction — excluded by Day-21 cutoff	第 21 天边界已排除该批次，合格库存无变化
No inventory deduction — excluded by shelf-life rule	保质期规则已排除该批次，合格库存无变化
No inventory deduction — zero quantity on hand	批次现货为零，合格库存无变化
No inventory deduction — lot not in eligible pick pool	批次不在合格库存内，合格库存无变化
This lot expires on or before the scenario pick day and is already excluded from eligible FEFO stock. Placing a hold removes 0 eligible units and leaves dispatch allocations unchanged.	该批次在拣货日或更早到期，已排除。试算停用后配货方案不变。
This lot expires on the exact Pick Day + 21 calendar day cutoff and is already excluded under the strict > 21d shelf-life rule. Placing a hold removes 0 eligible units and causes no change.	该批次恰好在拣货日后第 21 天到期。合格批次须超过 21 天，试算停用无影响。
This lot falls within the 21-day exclusion window and is already outside eligible pickable stock. Placing a hold removes 0 eligible units.	该批次剩余保质期不足，已排除。试算停用不扣减合格库存。
This lot currently carries 0 units on hand, so placing it on hold removes 0 eligible units and leaves dispatch allocations unchanged.	该批次现货为零，试算停用不影响库存或配货。
Holding this lot removes 0 eligible units from the scenario pick pool and leaves ready and blocked orders unchanged.	试算停用不扣减合格库存，也不改变订单配齐状态。
Eligible Stock: {0} → {1} (0 removed)	合格库存：{0} → {1}（减少 0 件）
Ready Orders Unchanged: {0} → {1}	可配齐订单不变：{0} → {1}
Lot-hold trial failed for {0}	批次 {0} 停用试算失败
Failed to evaluate FEFO lots for {0}	无法查询 {0} 的拣货批次
No eligible FEFO lot	无合格拣货批次
Comparing 2026-12-11 (Fri) vs 2026-12-14 (Mon)…	正在对比 2026-12-11（周五）和 2026-12-14（周一）…
Comparison fetch failed	无法加载日期对比

Lot Hold Demo	批次停用演练
Close Lot Hold Demo	关闭批次停用演练
Calculating the impact of holding this lot…	正在试算停用该批次的影响…
Lot hold simulation failed	无法获取批次停用试算结果
Fixed Scenario Pick Day:	固定情景拣货日：
Workbench stays on {0}	工作台仍使用 {0}
· Workbench stays on {0}	· 工作台仍使用 {0}
Simulate a quality hold on a lot of {0} units of {1}.	演练假设：质检暂扣一批货，共 {0} 件{1}。
Lot and snapshot details	批次与快照详情
Target Lot ID	目标批次号
ERP Snapshot / Warehouse	ERP 快照 / 仓库
What the warehouse should do	仓库接下来怎么做
Previously ready orders to pause and review: {0}.	原本可配齐、现在要暂缓复核的订单：{0} 单。
Every previously ready order can still be packed.	原本可配齐的订单均可继续拣货。
Orders that can be packed using other lots: {0}.	换用其他批次后仍可配齐的订单：{0} 单。
No ready orders need a different lot.	可配齐的订单都可以继续使用原批次。
Blocked	受阻
Live lot-hold summary metrics	批次停用结果摘要
Affected orders and lots	查看受影响的订单和批次
Try another lot in FEFO →	前往批次拣选，试算其他批次 →
Hold simulation complete: {0} to {1} ready orders, {2} blocked, {3} reassigned.	批次停用试算完成，可配齐订单从 {0} 单变为 {1} 单，{2} 单需暂缓，{3} 单换批后可照常出库。
Ready orders changed by	可配齐订单净变化
Commit {0} · {1} bskt	承诺发货 {0} · {1} 份礼篮

Supplier OTD basis controls	供应商准时率计算口径
Suppliers & On-Time Delivery (OTD)	供应商与准时交付率
Unit: Deduplicated Delivered Supply Shipments (In-Transit excluded from OTD).	按已签收运单去重计算，准时率分母不含在途运单。
Cube alignment & deduplication note	数据立方体口径与去重说明
Multi-line SupplyShipment.UIDs count once; actualTimeOfArrival aligns to deliveredDateTime for delivered rows.	同一运单的多行只计一次。已签收记录的实际到货时间与签收时间对齐。
OTD Basis	准时率口径
Supplier OTD comparison basis	供应商准时率对比口径
vs. Supplier Committed Date	按供应商承诺日
vs. PO Requested Date	按采购单要求日
Delivered OTD Rate	已交付运单准时率
{0} / {1} delivered shipments	{0} / {1} 张已交付运单
Late Delivered	逾期交付
Snapshot {0}	快照 {0}
Lowest OTD:	最低准时率：
In-Transit / Pending Verification	在途 / 待核实
Excluded from Delivered OTD Denominator	不计入已交付准时率分母
Unclassified / Missing Dates	未归类 / 缺少日期
Separated from OTD rate for auditability	单独列示，便于核对
Supplier OTD comparison bar chart	供应商准时率对比图
OTD Comparison ({0})	准时率对比（{0}）
Sorted lowest OTD first. Select any supplier to inspect deduplicated shipments.	按准时率从低到高排列。选择供应商可查看去重运单。
Supplier OTD comparison table	供应商准时率对照表
Supplier Breakdown Table ({0})	供应商明细（{0}）
Accessible numeric view with explicit delivered, late, in-transit, and unclassified counts.	按已交付、逾期、在途和未归类列出数量。
OTD %	准时率
On-Time / Deliv	准时 / 已交付
Late	逾期
In-Transit	在途
Unclassified	未归类
Select a supplier row or chart bar above to load deduplicated shipment evidence (including multi-line counts and in-transit exceptions).	选择供应商行或柱条，查看去重运单、多行运单和在途例外。

Outdoor weather disclaimer	室外天气提示
Outdoor Weather Signal (Advisory Only) — Not an Indoor Warehouse Sensor Reading	室外天气信号，仅供安排仓内巡检参考
Outdoor Weather Signal (Advisory Only) — Not an Indoor Warehouse Sensor Reading.	室外天气信号，仅供安排仓内巡检参考。
Use high outdoor humidity strictly as an indoor inspection trigger; confirm conditions with warehouse sensors or floor checks.	室外高湿用于触发仓内检查。请用仓内传感器或现场巡查确认。
Humidity signal source controls	湿度信号来源
Humidity Signal & Indoor Inspection Alerts	湿度信号与仓内巡检预警
Project Rule: 2 consecutive valid hourly observations >= 85% RH within a 2-hour freshness window. Reading status is strictly read-only and never auto-creates an issue.	规则：两小时内连续两条有效小时观测的相对湿度均 ≥ 85%。查看状态是只读操作。
Weather observation source mode	天气观测来源
Recorded Observation	历史观测
Synthetic Demo Replay	模拟回放
Live NWS Observation	NWS 实时观测
↻ Refresh Status	↻ 刷新状态
Weather observation summary	天气观测摘要
Recorded Demo Fixture	历史演示样本
Station: {0}	观测站：{0}
Waiting for a second observation	等待第二条观测
Weather Observation Timeline: {0} (Separate from ERP Snapshot)	天气观测时间：{0}（独立于 ERP 快照）
Single historical NWS KCXY observation fixture isolated from the Dec 11 ERP snapshot.	NWS KCXY 的单条历史观测样本，独立于 12 月 11 日的 ERP 快照。
Latest Outdoor Humidity	最新室外湿度
Rule Evaluation	规则判定
{0} observation(s) in current window	当前窗口内有 {0} 条观测
SCO Inspection Issue	SCO 巡检事项
None Linked	尚未关联
None linked	尚未关联
No Issue Triggered	未触发巡检事项
Observations log	观测日志
Hourly Observation Window	小时观测窗口
Freshness & 85% RH rule readback from	新鲜度和相对湿度 85% 的规则来源
Observed Timestamp	观测时间
Outdoor Humidity	室外湿度
Threshold (>= 85%)	阈值（≥ 85%）
>= 85% High Humidity	高湿（≥ 85%）
SCO issue and readback details	SCO 事项核对详情
SCO Inspection Issue Status	SCO 巡检事项状态
Backend integration registers indoor inspection tasks idempotently per warehouse, rule, source, and episode start. This UI check is strictly read-only.	后台按仓库、规则、来源和事件开始时间去重登记巡检事项。此处仅供查询。
Linked SCO Issue ID	关联的 SCO 事项编号
No issue created for current state	当前状态尚无巡检事项
Issue State	事项状态
Source Mode	来源模式
recorded ({0})	历史记录（{0}）
demo ({0})	模拟（{0}）
live ({0})	实时（{0}）
Station	观测站
Weather Poll Reliability	天气采集可靠性
Outcomes reported by	采集结果由
to the IRIS Production Event Log.	写入 IRIS Production 事件日志。
Live NWS · last {0} hours	NWS 实时采集 · 最近 {0} 小时
{0} failed / {1} polls	{0} 次失败 / {1} 次采集
Last successful poll {0}	上次采集成功：{0}
Controlled replay · test inputs	受控回放 · 测试输入
No valid observations	缺少有效观测
Observation was stale	观测已过期
Reading IRIS Production events…	正在读取 IRIS Production 事件…
Start the SCO-backed app to read IRIS Production events.	连接 SCO 后可查询 IRIS Production 事件。
IRIS Production events could not be loaded. Use Refresh Status to retry.	无法加载 IRIS Production 事件。刷新状态可重试。

Executive warehouse summary KPIs	仓库汇总指标
Open & PartialShip Due	到期未结与部分发运订单
{0} Ready / {1} Blocked	{0} 单可配齐 / {1} 单受阻
Expiring & Expired Stock	临期与过期库存
Day-21 Rule	21 天规则
{0} expired · {1} <= 21d excluded	{0} 批已过期 · {1} 批剩余不超过 21 天
Committed	按供应商承诺日
{0} / {1} committed · {2} in-transit	{0} / {1} 张按承诺日准时 · {2} 张在途
Details →	查看详情 →
Active Warehouse Lots	仓库在库批次
Eligible > 21d lots	保质期超过 21 天的合格批次
{0} SCO Issues	{0} 条 SCO 事项
Inventory shelf-life health breakdown	库存保质期分布
Inventory Shelf-Life Health Distribution	库存保质期分布
Evaluated against Pick Day {0} using strict > 21 calendar day shelf-life rule.	以拣货日 {0} 为基准，合格批次剩余保质期须超过 21 天。
Inspect in FEFO Lot Picker →	前往批次拣选 →
Inventory shelf-life breakdown	库存保质期明细
Expired: {0}	已过期：{0}
Expiring <= 21d (Excluded): {0}	剩余不超过 21 天（已排除）：{0}
Eligible > 21d: {0}	超过 21 天（合格）：{0}
Zero Qty: {0}	零库存：{0}
Expired:	已过期：
Expiring <= 21d (Excluded):	剩余不超过 21 天（已排除）：
Eligible > 21d:	超过 21 天（合格）：
Zero Qty:	零库存：
Isolated demand forecast and inventory thresholds	独立的需求预测与库存阈值
Isolated Planning References	独立计划参考
Demand Forecast and Inventory Reorder Thresholds are displayed for reference only and are	需求预测与库存补货阈值仅供参考，
NOT	不会
added to open sales order demand or available on-hand stock.	计入未结订单需求或可用现货。
Strictly Isolated	独立展示
Demand Forecast (Separate from Open Orders)	需求预测（独立于未结订单）
{0} rows	{0} 条
Backend reported	后台共返回
isolated reference record(s).	条独立参考记录。
Inventory Reorder Thresholds (Separate from On-Hand)	库存补货阈值（独立于现货）
SCO context readback footer	SCO 上下文回读
Warehouse: {0}	仓库：{0}
ERP Snapshot: {0}	ERP 快照：{0}
Dataset: {0}	数据集：{0}
Rules: {0}	规则版本：{0}
Verify in SCO ↗	在 SCO 中核对 ↗

Operational Policy, Formulas & Boundaries	业务规则、公式与适用范围
Whole-order impact diff, read-only lot holds, and displacement attribution — calculated without mutating live stock.	整单配货变化、批次停用和挤出原因均为只读试算。
Close Policy and Formulas dialog	关闭业务规则弹窗
Whole-Order Priority & Read-Only Simulation	整单优先级与只读试算
Orders due on or before the selected	承诺发货日期不晚于所选
(with	（订单状态为
or	或
status and positive remaining quantity after snapshot shipments) are evaluated sequentially in deterministic order:	，且快照发运后仍有剩余数量），按以下顺序配货：
A whole order consumes inventory only when all remaining BOM components are available. Both receipt simulations and FEFO lot-hold trials compute strictly in memory.	整单物料可配齐时才分配库存。补货和批次停用均在内存中试算。
FEFO Shelf-Life Rule (Strict Day-21 Cutoff)	先到期先拣的保质期要求（严格排除第 21 天）
Eligible lots must satisfy	合格批次须满足
Quantity > 0	库存数量 > 0
and	且
ExpirationDate > Pick Day + 21 calendar days	到期日 > 拣货日 + 21 个自然日
. Any lot expiring on the exact 21st day is excluded.	。恰好在第 21 天到期的批次已排除。
Eligible lots are sorted by	合格批次排序依据为
so the earliest-expiring compliant lot is picked first.	，优先拣最早到期的合格批次。
Dual-Basis Supplier OTD & Deduplication	供应商准时率的两种口径与去重
Supplier On-Time Delivery is calculated per deduplicated delivered	供应商准时率以已签收运单去重计算，依据
(multi-line shipments count once). Open in-transit shipments without a confirmed delivery date are excluded from the OTD denominator and tracked separately.	（同一运单只计一次）。未确认签收的在途运单单独记录，不计入准时率分母。
Toggle explicitly between	可切换
; delivered Cube timestamps align to	。已签收数据立方体的时间戳以
Outdoor Weather Signal vs. Indoor Warehouse	室外天气与仓内巡检
Recorded observations, synthetic replay fixtures, and live NWS station feeds are kept strictly separate from the historical ERP snapshot timeline.	历史观测、模拟回放和 NWS 实时数据均使用独立于 ERP 快照的时间线。
The inspection rule checks for 2 consecutive valid hourly observations >= 85% RH within a 2-hour freshness window. Reading status never auto-creates an issue.	巡检规则要求两小时内连续两条有效小时观测均达到相对湿度 85%。查看状态是只读操作。
Isolated Demand Forecast & Thresholds	独立的需求预测与库存阈值
Demand plan rows and inventory reorder thresholds are displayed exclusively as planning references in Warehouse Overview and are never mixed into open sales order demand or eligible on-hand stock.	仓库总览单独列出需求预测和补货阈值，两者均不计入未结订单需求或合格现货。
Keyboard Shortcuts	键盘快捷键
Navigate primary tabs (in tab bar) or simulation presets	在页签栏或试算预设之间移动
Move active selection across dispatch orders; ±1 in Qty input (	移动出库订单选中项；在数量框中每次增减 1（
for ±5)	键配合时增减 5）
Open order inspection drawer / bottom sheet	打开订单详情
Focus search or SKU query input	聚焦搜索框或 SKU 查询
Step simulation receipt quantity -1 / +1	假设到货数量减 1 / 加 1
Reset simulation receipt quantity to +0	将假设到货数量重置为 0
Close the open dialog or mobile order drawer	关闭当前弹窗或移动端订单详情

System Details & SCO Verification	系统详情与 SCO 核对
Inspect live backend health, warehouse/dataset/rule versions, read-only state, and native SCO verification commands.	查看后端状态、仓库、数据集和规则版本，以及 SCO 只读核对命令。
Close System Details and SCO Verification dialog	关闭系统详情与 SCO 核对弹窗
Live Backend Health:	后端健康状态：
Backend health probe failed	后端健康检查失败
Status	状态
· Source	· 来源
· Dataset	· 数据集
Read-Only Proof:	只读核对：
All dispatch receipt simulations and FEFO lot-hold trials compute in memory and never mutate	补货与批次停用试算均在内存中计算，保持
or trigger shipments.	原值，发运动作须人工操作。
UI Sim: +{0} {1} | Live On-Hand: {2} Unchanged	界面试算：+{0} {1} | 现货仍为 {2}
Warehouse & Context Versions	仓库与上下文版本
Warehouse	仓库
ERP Snapshot (Read-Only)	ERP 快照（只读）
Workbench Pick Day	工作台拣货日
Dataset Version	数据集版本
Rule Version	规则版本
Humidity & SCO Issue Status	湿度与 SCO 事项状态
Weather Source	天气来源
Latest Observation	最近观测
SCO Issue ID	SCO 事项编号
SCO Workbench & Verification Commands	SCO 工作台与核对命令
↻ Refresh Readback	↻ 刷新状态
Copy curl Commands	复制 curl 命令
Open SCO Management Portal ↗	打开 SCO 管理门户 ↗
Retrying backend health check.	正在重试后端健康检查。
Verification curl commands copied.	已复制核对用 curl 命令。
Scenario Pick Day switched to {0}.	情景拣货日已切换至 {0}。

Failed to load Monday Dispatch baseline	无法加载周一出库基线
Read-only simulation request failed	只读试算请求失败
Failed to load order evidence	无法加载订单详情
Unlock preview unavailable	无法计算订单配齐条件
Failed to load Supplier OTD metrics	无法加载供应商准时率
Failed to load Warehouse Overview	无法加载仓库总览
Unable to load {0}	无法加载{0}
Failed to fetch	网络请求失败
Network request failed	网络请求失败
NWS observations could not be loaded	无法加载 NWS 观测数据
Each input parameter may occur once	每个输入参数只能出现一次
Reload the warehouse context before comparing results	请先重新加载仓库上下文，再比较结果
Pick day must be within the planning horizon	拣货日须在计划周期内
Choose a warehouse inventory lot	请选择一个仓库库存批次
Lot was not found in the warehouse snapshot	仓库快照中找不到该批次
Order is outside the current dispatch queue	订单不在当前出库队列中
Endpoint was not found	找不到请求的接口
Clipboard write unavailable in this browser.	当前浏览器无法写入剪贴板。
Clear pinned shipment line	清除固定的运单行
Line: {0}	运单行：{0}
Loading Order {0}…	正在加载订单 {0}…
Order {0}	订单 {0}
Selected candidate line {0} for read-only simulation.	已为只读试算选择运单行 {0}。
Lot hold trial ready: {0} to {1} ready orders ({2} net).	批次停用试算已完成：可配齐订单从 {0} 单变为 {1} 单（净变化 {2}）。
Shipment ID copied to clipboard.	运单编号已复制。
Selected supplier shipment drilldown	所选供应商的运单明细
Search Shipment or PO (/)	搜索运单号或采购单号（/）
Pick Day FEFO comparison	两天的批次拣选对比
Synthetic shift replay checkpoints	模拟班次回放检查点
Deduplicated Shipments —	去重运单 ·
Multi-line shipments display their line count and count exactly once in OTD.	多行运单显示行数，计算准时率时只计一次。
Delivered OTD: {0} / {1} ({2})	已交付准时率：{0} / {1}（{2}）
All Returned	全部运单
On-Time	准时
Shipment UID	运单编号
Lines	行数
Delivered Date	签收日
Committed Date	承诺日
Requested Date	要求日
ETA	预计到货
Late (+{0}d)	逾期 {0} 天
In-Transit (Excluded from OTD)	在途（不计入准时率）
ETA Past Snapshot	预计到货早于快照
High humidity confirmed	已确认持续高湿
Explicitly labeled synthetic replay input used for two-hour threshold & idempotent issue verification.	用于验证双观测阈值和巡检事项去重的模拟数据。
SCO Inspection Issue Linked	已关联 SCO 巡检事项
Synthetic shift replay	模拟班次回放
{0} authored hourly observations. These checkpoints preview how the rule responds during the shift. The issue above belongs to the first sustained high.	回放含 {0} 条小时观测。检查点展示规则在班次中的判定，上方事项对应第一次持续高湿。
Time (UTC)	时间（UTC）
Checkpoint	检查点
Last readings	最近读数
Decision	判定
Isolated spike	单次高湿
First sustained high	首次持续高湿
Two lower readings	两次较低读数
Below threshold	低于阈值
Second episode	第二次高湿
Source falls stale	观测过期
Observation is stale	观测已过期
No observations returned for this weather source.	当前天气来源没有观测记录。
No weather observation data loaded for the selected source mode.	所选来源没有可用的天气观测数据。
Live upstream NWS observation for the Harrisburg station.	哈里斯堡观测站的 NWS 实时观测。
No successful poll in this window.	当前窗口内无成功采集。
No polls recorded in this window.	当前窗口内无采集记录。
NWS request failed	NWS 请求失败
IRIS processing failed	IRIS 处理失败
Missing observation	缺少观测
No observations	无观测
Nothing to copy	没有可复制的内容
On Hand	现货
No bottleneck SKU reported	没有报告缺料瓶颈
No orders match the current filters.	没有符合当前筛选条件的订单。
No orders match this filter.	没有符合筛选条件的订单。
No selected order	未选择订单
Line {0} {1}	第 {0} 行 {1}
Gingerbread Cookies	姜饼
Classic Holiday Cookie Basket	经典节日饼干礼篮
Peppermint Lovers Basket	薄荷爱好者礼篮
Chocolate Deluxe Basket	精选巧克力礼篮
Gingerbread House Kit Basket	姜饼屋套件礼篮
Nutcracker Nut Sampler	胡桃夹子坚果礼盒
Fireside Snack Box	炉边零食礼盒
Winter Wonderland Grand Basket	冬日仙境大礼篮
Office Party Sharing Tray	办公室派对分享盘
Peppermint Bark (8 oz)	薄荷巧克力脆片（8 盎司）
Butter Sugar Cookies (12 ct)	黄油糖饼干（12 块装）
Gingerbread House Kit	姜饼屋套件
Shortbread Tin	罐装黄油酥饼
Milk Chocolate Truffles (12 ct)	牛奶巧克力松露（12 颗装）
Dark Chocolate Santas	圣诞老人造型黑巧克力
Hot Cocoa Mix (6 pk)	热可可冲饮（6 包装）
Roasted Cinnamon Almonds (8 oz)	烘烤肉桂杏仁（8 盎司）
Honey Roasted Cashews (8 oz)	蜂蜜烤腰果（8 盎司）
Mixed Holiday Nuts (16 oz)	节日混合坚果（16 盎司）
Caramel Popcorn Tin	罐装焦糖爆米花
Cranberry Granola Bars (6 ct)	蔓越莓燕麦棒（6 根装）
Chocolate Covered Pretzels (8 oz)	巧克力裹椒盐脆饼（8 盎司）
Gift Basket & Wrap Set	礼篮与包装套装
Prev (+{0}): {1} → Current (+{2}): {3}	上一步（+{0}）：{1} → 本次（+{2}）：{3}
Net 0 — Order Swap Detected (+{0} Entered, -{1} Displaced)	净变化为 0，订单换位（+{0} 新增，−{1} 挤出）
Queue Displacement Warning (-{0} Displaced)	订单挤出提醒（−{0} 单）
▲ Newly Ready / Entered ({0})	▲ 新增可配齐（{0}）
▼ Displaced / Exited ({0})	▼ 挤出订单（{0}）
▲ Hide Entered & Displaced Breakdown	▲ 收起新增与挤出明细
No orders entered in this comparison.	本次对比无新增可配齐订单。
No orders displaced in this comparison.	本次对比无订单挤出。
Displaced by earlier-promised order:	因更早承诺的订单优先配货而被挤出：
Earlier orders absorbed the available inventory for {0}.	更早的订单用掉了 {0} 的可用库存。
Exited ready set in this comparison.	本次对比中已退出可配齐队列。
Exited ready set in this comparison. Shortage: {0}	已退出可配齐队列。缺料：{0}
Baseline shortage resolved: {0}	基线缺口已补齐：{0}
Item was not found	找不到该物料
{0} must be YYYY-MM-DD	{0} 必须为 YYYY-MM-DD 格式
{0} must be a non-negative whole number	{0} 必须为非负整数
Choose recorded, demo, or live	请选择历史观测、模拟回放或实时观测
Use detail=all or filter by supplierId	请使用 detail=all，或按供应商编号筛选
Receipt item is not part of the target order	目标订单不需要该到货物料
Choose an unreceived shipment line for this item and warehouse	请为该仓库和物料选择一条未签收的运单行
Receipt quantity exceeds the selected inbound line	到货数量超出所选在途运单行
Switch to Recorded Observation	切换到历史观测
Switch to Synthetic Demo Replay	切换到模拟回放
Scenario Pick Day switched to	情景拣货日已切换至
. Cutoff dates and due orders recalculated from the frozen ERP snapshot.	。已依据固定 ERP 快照重新计算保质期截止与到期订单。
Dismiss	关闭提示
No orders match the current filter or search.	没有符合当前筛选或搜索条件的订单。
Try switching back to All Orders or clearing the search box.	请切回全部订单或清空搜索框。
Side-by-Side Cutoff Comparison — {0}	保质期截止日期对比 · {0}
Hide	收起
Cutoff > {0}	截止：晚于 {0}
Qty: {0} | Exp: {1}	数量：{0} | 到期：{1}
No Eligible Lot Available	没有合格批次
Baseline · Read-Only	基线 · 只读
Search order ID or customer	搜索订单编号或客户
Calculating read-only whole-order impact…	正在计算整单配货影响…
Unable to display order queue until baseline data loads.	基线加载后才能显示订单队列。
Order Evidence & Chase	订单详情与催货
Select an order from the queue to inspect remaining lines, BOM shortages, conditional unlock qty, and inbound candidate shipments.	从队列选一张订单，查看剩余订单行、缺料、配齐条件和在途候选。
None — all BOM components are covered at baseline.	基线下所需物料均可配齐。
No open in-transit shipment found for missing SKU(s). Contact purchasing to place or expedite PO.	缺料暂无在途运单。请联系采购部门下单或催货。
No active remaining lines.	没有仍需发货的订单行。
Custom pick day	自定义拣货日期
Check Inbound & Dispatch →	查看在途与出库 →
No lot has	没有批次满足：
No reference rows returned.	未返回参考记录。
No supplier OTD rows returned for the selected basis.	当前口径下没有供应商准时率记录。
Filter shipments by ID or PO	按运单号或采购单号筛选
Baseline Active | Live On-Hand ({0}): {1}	基线生效 | {0} 现货：{1}
Assumptions: SKU {0} | Available {1} | Expiration {2}	假设：SKU {0} | 可用 {1} | 到期 {2}
Minimum qualified receipt unavailable under stated conditions	按所列条件无法求出最小合格到货量
Unknown	未知
· Queue position (	· 队列顺位（
) requires at least	）要求至少
qualified units before this order unlocks.	件合格到货才能配齐本单。
Prev +{0} → Current +{1}	上一步 +{0} → 本次 +{1}
Earlier ready orders changed the available allocation of {0}.	更早配齐的订单改变了 {0} 的可用分配量。
⚠ Assumed Available Date ({0}) is after Pick Day ({1}); simulated receipt will not count on Pick Day.	⚠ 假设到货日（{0}）晚于拣货日（{1}），这批货无法用于当天配货。
⚠ Assumed Expiration Date ({0}) fails the strict > {1} (> Pick Day + 21d) shelf-life rule.	⚠ 假设到期日（{0}）须晚于 {1}，即拣货日后超过 21 天。
⚠ Assumed Available Date ({0}) is after Pick Day ({1}); simulated receipt will not count on Pick Day. Assumed Expiration Date ({2}) fails the strict > {3} (> Pick Day + 21d) shelf-life rule.	⚠ 假设到货日（{0}）晚于拣货日（{1}）。假设到期日（{2}）也须晚于 {3}，即拣货日后超过 21 天。
Assumed Available Date	假设可用日期
Assumed Expiration Date	假设到期日期
2 × >= 85% RH	连续两次相对湿度 ≥ 85%
{0}% RH	相对湿度 {0}%
Holiday Rush — Operations Workspace	假日备货运营工作台
Operations Workspace · Harrisburg, PA	运营工作台 · 宾州哈里斯堡
Operations Workspace	运营工作台
Today	今日
Today's work	今日工作
Priority queue	优先级队列
Signals	信号
Deterministic engine	确定性引擎
Inbound OTD	整体入库准时率
all suppliers · committed-date basis	全部供应商 · 按承诺日期
Now	现在
Next	下一步
Watch	观察
Why this recommendation	推荐依据
Candidate lines	候选供应线
Supplier OTD	供应商准时率
Recommended line	推荐供应线
Recommendation	建议
Minimum ask	最小催货量
Ready	可配齐
Units short	缺口件数
of {0} due	共 {0} 单到期
{0} eligible vs {1} demand	可用 {0} 件 vs 需求 {1} 件
if the full line lands	若整条在途全部到货
clears all blocked orders	可清空全部受阻订单
recommended line · committed	推荐供应线 · 按承诺日期
Unlocks {0} blocked orders	解锁 {0} 张受阻订单
{0} orders · {1} units short · {2} candidate lines	{0} 张订单 · 缺 {1} 件 · {2} 条候选供应线
{0} units · {1} orders reassign · {2} blocked	{0} 件 · {1} 张订单改分配 · {2} 张受阻
{0} ready · {1} overdue displaced	可配齐 {0} 单 · 挤出逾期 {1} 单
ETA {0} · {1}% OTD · unlocks all {2} blocked orders	预计到货 {0} · 准时率 {1}% · 解锁全部 {2} 张受阻订单
All {0} lines unlock the same {1} orders; ETA and supplier OTD break the tie.	{0} 条线解锁相同的 {1} 张订单；按预计到货与供应商准时率择优。
Draft and simulation currently use {0} {1} units.	草稿与模拟当前使用 {0} {1} 件。
Use recommended	采用推荐
Compare lines →	比较候选线 →
{0} lines · select a line to draft or simulate	{0} 条线 · 选择一条生成草稿或模拟
Qty	数量
OTD	准时率
Unlocks	解锁
Recommended	推荐
Selected	已选
Use	选用
Chase draft	催货草稿
Draft · not sent	草稿 · 未发送
Draft assumptions	草稿假设
Ask quantity	催货数量
Requested arrival	要求到货日
Regenerate	重新生成
Regenerate with these assumptions	按此假设重新生成
Regenerating replaces the current draft text.	重新生成会替换当前草稿文本。
Download .md	下载 .md
To	收件人
Subject	主题
Full line	整条在途
Receipt assumptions	到货假设
Recalculate	重新计算
Recalculating the queue…	正在重算队列…
Entered	进入
Displaced	挤出
Target	目标
Order	订单
Commit	承诺日
Effect	影响
Read-only simulation. No business data is changed.	只读模拟，不修改业务数据。
Select a candidate line first.	请先选择一条候选供应线。
No receipt	不到货
Use these assumptions in the draft	将这些假设用于草稿
Context	上下文
Selected line records	所选供应线记录
Decision records	决策记录
Assumptions and boundary	假设与边界
Snapshot	快照
Pick day	拣货日
Dataset	数据集
Rule	规则
Humidity basis	湿度口径
Selected line	所选供应线
ETA / committed	预计到货 / 承诺日
Ask the desk	询问工作台
Read-only tools over the pinned snapshot. The selected object is attached to each question.	基于固定快照的只读工具。每个问题都会带上当前所选对象。
No live AI	无实时 AI
Live AI is not configured	未配置实时 AI
Connect a server-side model key to ask free-form questions	配置服务端模型密钥后可自由提问
This preview runs without a model key, so free-form answers are unavailable. The decision, chase draft, simulation and evidence on this page are still computed by the deterministic engine.	本预览未配置模型密钥，暂时无法自由问答。页面中的决策、催货草稿、模拟与证据仍由确定性引擎计算。
{0} items · sorted by impact	{0} 项 · 按影响排序
Simulate	模拟
Evidence	证据
Scenario	情景
What changes	变化
Pick day {0} · Snapshot {1} · {2}	拣货日 {0} · 快照 {1} · {2}
Prepare chase draft	准备催货草稿
Prepare hold notice	准备冻结通知
Prepare policy memo	准备策略备忘
Ask about this	询问此事
Clear the Candy Canes blockage	打通 Candy Canes 缺料
Hold the gingerbread lot?	冻结姜饼批次？
Keep the promise-date policy	保留承诺日期策略
Promise-date policy	承诺日期策略
Outdoor humidity signal	室外湿度信号
Inbound reliability	入库可靠性
High signal	高信号
{0}% RH · {1}	湿度 {0}% · {1}
{0} shipments past ETA · {1}% OTD	{0} 票已过预计到货 · 准时率 {1}%
orders	订单
The recommendation is a default, not a lock. Selecting another line updates the draft and simulation below; the recommendation stays visible for comparison.	推荐只是默认值，不是锁定。选择其他供应线会更新下方草稿与模拟；推荐仍保留用于对照。
Candy Canes (12 ct) is the only bottleneck: 120 demanded, 70 eligible, 50 units short.	Candy Canes（12 支装）是唯一瓶颈：需求 120 件，可用 70 件，缺 50 件。
{0} in-transit lines map to the blocked orders; each unlocks all {1}.	{0} 条在途供应线都对应这些受阻订单；每条都可解锁全部 {1} 张。
Impact is identical across the candidates, so supplier reliability breaks the tie: {0} at {1}% OTD vs {2} for the other candidates.	各候选线的影响相同，因此以供应商可靠性择优：{0} 准时率 {1}%，其他候选为 {2}。
The line is already past its ETA ({0}), so the question is not whether to chase, but what to ask for.	该线已过预计到货日（{0}），问题不是是否催货，而是催多少。
Hold the lot and execute the reassignment.	冻结该批次并执行改分配。
Holding {0} units of {1} removes {2} eligible units from allocation.	冻结 {1} 的 {0} 件会从可用分配中移除 {2} 件。
{0} orders can move to other eligible lots; {1} order becomes blocked.	{0} 张订单可转到其他合格批次；{1} 张订单变为受阻。
The lot expires {0}; this is a quality hold, not a stock write.	批次到期日为 {0}；这是质量冻结，不写入库存。
Rank {0} ({1}) is the order that loses coverage.	顺位 {0}（{1}）是失去覆盖的订单。
Quality risk outweighs one ready order. The engine moves {0} orders to other lots; rank {1} ({2}) needs a customer-service follow-up.	质量风险高于一张可配齐订单。引擎将 {0} 张订单转到其他批次；顺位 {1}（{2}）需要客服跟进。
Quality risk outweighs the ready-order impact; {0} orders can be reassigned.	质量风险高于对可配齐订单的影响；{0} 张订单可改分配。
Ready before	冻结前可配齐
Ready after	冻结后可配齐
Reassigned	改分配
Overdue displaced	挤出逾期
Keep promise-date. Use Protected Promise only if a count-first push is required.	保留承诺日期策略。只有在必须优先冲量时才使用受保护承诺。
Promise-date keeps {0} ready with {1} overdue promises displaced.	承诺日期策略保留 {0} 单可配齐，挤出 {1} 张逾期承诺。
Smaller-first reaches {0} but enters {1} and displaces {2} orders.	小单优先达到 {0} 单，但进入 {1} 单、挤出 {2} 单。
Protected promise reaches {0} with {1} overdue displaced; the unprotected maximum reaches {2} with {3} overdue displaced.	受保护承诺达到 {0} 单，挤出逾期 {1} 单；未保护的最大化达到 {2} 单，挤出逾期 {3} 单。
Promise-date	承诺日期
Smaller-first	小单优先
Maximum	最大化
Protected	受保护
Protected fallback {0} ready	受保护兜底 {0} 单可配齐
Protected promise	受保护承诺
Operations workspace	运营工作台
Actions	行动成果
Action Kit	行动成果
System & SCO evidence	系统与 SCO 证据
Official CSV engine	官方 CSV 引擎
Live SCO engine	SCO 实时引擎
Zero ERP writes	不写 ERP
Standup kit	早会简报
08:00 floor huddle	08:00 班前会
Copy standup brief	复制早会简报
Preparing…	准备中…
Read-only engine · no ERP writes	只读引擎 · 不写 ERP
Only bottleneck:	唯一瓶颈：
Verified evidence	已核验证据
Receipt what-if	到货试算
Selected line · read-only · computed by the engine	所选供应线 · 只读 · 引擎计算
Units received	到货数量
Assumed arrival	假设到货日
Compare with	对比基准
No receipt	无到货
1 unit	1 件
Calculate impact	计算影响
Calculating…	计算中…
Rank by	排序
Balanced	综合推荐
Best OTD	最佳准时率
Largest line	最大批量
Earliest ETA	最早到货
Order-ID union:	订单编号并集：
Selecting a line updates the what-if and draft below; the recommendation stays visible for comparison.	选择供应线会更新下方试算与草稿；推荐保持可见以便对照。
Why this recommendation	推荐依据
Entered	进入
Displaced	挤出
Target	目标订单
Draft · not sent	草稿 · 未发送
Regenerate	重新生成
Download .md	下载 .md
Draft assumptions	草稿假设
Ask quantity	催货数量
Requested arrival	要求到货日
Full line	整条线
Regenerate with these assumptions	按这些假设重新生成
Latest what-if	最新试算
Use simulation assumptions	使用试算假设
Run lot hold demo	运行批次冻结演示
Run read-only hold simulation	运行只读冻结模拟
Reset to baseline	恢复基线
Prepare customer-impact list	准备客户影响清单
Outdoor signal · advisory trigger	室外信号 · 参考触发
Hold · read-only simulation	冻结 · 只读模拟
Confirmed lot defect · none recorded	已确认批次缺陷 · 未记录
Plan comparison	方案对比
Extra Candy Canes sensitivity	额外 Candy Canes 敏感度
Promise-date ready	承诺日期可配齐
Smaller-first ready	小单优先可配齐
Unprotected maximum	未保护最大化
Prepared materials	已准备材料
Draft only · not sent	仅草稿 · 未发送
Verified sources	已核验来源
Open the decision in Today →	在今日工作区打开决策 →
Nothing has been sent.	尚未发送任何内容。
Pick Day	拣货日期
ERP Snapshot	ERP 快照
Weather basis	天气口径
Dataset	数据集
Deterministic tool queries	确定性工具查询
Read-only engine · no model	只读引擎 · 未使用模型
No live AI	无实时 AI
Deterministic queries available	可用确定性查询
Run receipt what-if at current assumptions	按当前假设运行到货试算
Find the minimum qualified receipt	查找最小合格到货量
Run read-only lot hold impact	运行只读批次冻结影响
Show order shortages and inbound links	显示订单缺口与在途供应
Show the real policy comparison	显示真实策略对比
Show supplier OTD and delivered shipments	显示供应商准时率与已交付运单
Show the blocked-order and bottleneck summary	显示受阻订单与瓶颈汇总
Ask Partner	询问伙伴
Context	上下文
Minimum units	最小到货量
Target order	目标订单
Selected shipment line	所选运单线
Held lot	冻结批次
Orders losing coverage	失去覆盖的订单
Entered and displaced orders	进入与挤出订单
Read-only receipt simulation	只读到货模拟
Read-only hold impact	只读冻结影响
Supplier on-time delivery	供应商准时交付
Dispatch baseline	出库基线
Blocked orders	受阻订单
Draft only — nothing is sent or executed.	仅草稿 — 不发送、不执行。
Materials follow the current Pick Day and the selected chase line. They are not approvals, tasks or sent messages.	材料跟随当前拣货日期与所选催货线；它们不是审批、任务或已发送消息。
Prepared materials from the pinned snapshot and the selected decision. Drafts only — nothing is sent or executed.	基于固定快照与所选决策生成的材料。仅草稿 — 不发送、不执行。
Monday, December 14	12 月 14 日，星期一
Tuesday, December 15	12 月 15 日，星期二
Wednesday, December 16	12 月 16 日，星期三
Thursday, December 17	12 月 17 日，星期四
Friday, December 18	12 月 18 日，星期五
Friday, December 11	12 月 11 日，星期五
Synthetic replay	模拟回放
Recorded	历史观测
Live NWS	NWS 实时
{0} items · ranked by impact	{0} 项 · 按影响排序
{0} orders · {1} units short · {2} candidate lines	{0} 张订单 · 缺 {1} 件 · {2} 条候选线
{0} units · {1} orders reassign · {2} blocked	{0} 件 · {1} 张订单改分配 · {2} 张受阻
{0} ready · {1} overdue displaced	可配齐 {0} 单 · 挤出逾期 {1} 单
ETA {0} · {1}% OTD · unlocks all {2} blocked orders	预计到货 {0} · 准时率 {1}% · 解锁全部 {2} 张受阻订单
All {0} lines unlock the same {1} orders; ETA and supplier OTD break the tie. This recommendation stays fixed when you sort the comparison.	全部 {0} 条线解锁同一批 {1} 张订单；按预计到货与供应商准时率择优。排序只改变对照顺序，不改变推荐。
all {0} lines unlock the same {1} blocked orders. Do not add the line counts together.	全部 {0} 条线解锁同一批 {1} 张受阻订单。不要把各线数量相加。
Pick {0} · Snapshot {1} · {2}	拣货 {0} · 快照 {1} · {2}
{0} shipments past ETA · {1}% OTD	{0} 票已过预计到货 · 准时率 {1}%
{0} units clears all {1} blocked orders	{0} 件可清除全部 {1} 张受阻订单
{0} of {1} due	{0} / {1} 到期
{0} eligible vs {1} demand	可用 {0} 件 vs 需求 {1} 件
{0} · {1} ready · {2} blocked	{0} · 可配齐 {1} 单 · 受阻 {2} 单
Inspect the gingerbread lot	检查姜饼批次
{0} units · if held: {1} orders would reassign · {2} would be blocked	{0} 件 · 若冻结：{1} 张订单将改分配 · {2} 张将受阻
Complete the quality inspection; prepare a conditional hold plan.	完成质量检查；准备条件性冻结方案。
No quality defect is confirmed. Outdoor humidity is an advisory trigger only. If inspection decides to hold, the read-only simulation would move {0} orders to other eligible lots and leave rank {1} ({2}) without coverage; prepare the customer-service follow-up. No hold is executed.	当前没有已确认的质量缺陷。室外湿度只是提示性触发条件。如果检查决定冻结，只读模拟会把 {0} 张订单转到其他合格批次，并使顺位 {1}（{2}）失去覆盖；请准备客服跟进。不会执行任何冻结。
No quality defect is confirmed. Outdoor humidity is an advisory trigger only. If inspection decides to hold, the read-only simulation would reassign {0} orders. No hold is executed.	当前没有已确认的质量缺陷。室外湿度只是提示性触发条件。如果检查决定冻结，只读模拟会改分配 {0} 张订单。不会执行任何冻结。
If inspection holds {0} units of {1}, {2} eligible units would leave allocation.	如果检查冻结 {1} 的 {0} 件，将有 {2} 件可用库存离开分配。
{0} orders would move to other eligible lots; {1} order would become blocked.	{0} 张订单将转到其他合格批次；{1} 张订单将变为受阻。
The lot expires {0}; a quality hold would be a decision, not a stock write. No confirmed defect is recorded.	批次到期日为 {0}；质量冻结是业务决定，不是库存写入。当前没有已确认的质量缺陷。
Rank {0} ({1}) is the order that would lose coverage if a hold is confirmed.	若确认冻结，顺位 {0}（{1}）是失去覆盖的订单。
Prepare hold plan	准备冻结方案
Hold plan	冻结方案
Morning brief, chase draft, conditional hold plan and customer list are generated from this snapshot.	早会简报、催货草稿、条件性冻结方案与客户清单由当前快照生成。
Outdoor humidity is an advisory trigger only. No confirmed lot defect is recorded; no hold is executed. The simulation below is a prepared read-only contingency.	室外湿度只是提示性触发条件。当前没有已确认的批次缺陷，也不会执行冻结。下方模拟是预先准备的只读应对方案。
Conditional hold simulation	条件性冻结模拟
Read-only · native SCO stock unchanged · not executed	只读 · 原生 SCO 库存不变 · 未执行
Conditional hold · read-only simulation	条件性冻结 · 只读模拟
No hold is executed. Proceed only if the physical quality inspection confirms an issue; the reassignment and customer-impact material below are prepared, not posted.	不会执行冻结。只有现场质量检查确认问题后才继续；下方的改分配与客户影响材料只是准备稿，未提交。
Hold plan facts	冻结方案事实
Quality: complete the gingerbread lot inspection by 08:30; if a defect is confirmed, use the prepared conditional hold and reassignment plan.	质量：08:30 前完成姜饼批次检查；如确认缺陷，使用已准备的条件性冻结与改分配方案。
Conditional hold notice	条件性冻结通知
Inspection checklist and prepared hold/reassignment plan; not executed.	检查清单与预先准备的冻结/改分配方案；未执行。
Conditional gingerbread lot hold notice (draft)	条件性姜饼批次冻结通知（草稿）
{0} of {1} lines are past ETA; the {2}-unit line is the only past-ETA line from {3}. Other {3} lines share its OTD but are future-dated.	{1} 条供应线中有 {0} 条已过预计到货日；{2} 件的这条线是 {3} 唯一已过 ETA 的线。{3} 的其他供应线准时率相同，但预计到货更晚。
The engine prefers lines already past ETA, then supplier OTD, ETA, order rank and quantity. {0} at {1}% OTD leads the past-ETA pool; its {2}-unit line is its only past-ETA line. The other {0} lines ({3}) share the same OTD but are future-dated, so they sit outside the first pool.	引擎优先考虑已过预计到货日的供应线，再依次比较供应商准时率、预计到货、订单顺位和数量。{0} 以 {1}% 准时率领跑该池；{2} 件的这条线是它唯一已过 ETA 的线。{0} 的其他供应线（{3}）准时率相同但预计到货更晚，因此不在首选池内。
The {0}-unit line (ETA {1}) is the only {2} line already past the snapshot ETA; its other lines are future-dated. All {3} unlock the same {4} blocked orders, so the engine takes the past-ETA pool first and {2} leads it with {5}% OTD. Ask for the full line, or at least {6} units today.	{0} 件的这条线（ETA {1}）是 {2} 唯一已过快照 ETA 的线，其他线预计到货更晚。全部 {3} 条线都解锁同样的 {4} 张受阻订单，因此引擎先取已过 ETA 的池，{2} 以 {5}% 准时率在该池中领先。可要求整条线，或今天至少 {6} 件。
Loading the operations workspace…	正在加载运营工作台…
Preparing the pinned ERP snapshot and prioritizing today's orders. Read-only · no business data is changed.	正在准备固定的 ERP 快照并排序今日订单。只读 · 不修改任何业务数据。
Reload	重新加载
JavaScript is required to load the workspace.	加载工作台需要启用 JavaScript。
Prepared contingency only · read-only simulation · no hold executed.	仅为预先准备的应对方案 · 只读模拟 · 不执行冻结。
{0} of {1} lines are past ETA; the {2}-unit line is the only past-ETA line from {3}. Other {3} lines share its OTD but are future-dated. This recommendation stays fixed when you sort the comparison.	{1} 条供应线中有 {0} 条已过预计到货日；{2} 件的这条线是 {3} 唯一已过 ETA 的线。{3} 的其他供应线准时率相同，但预计到货更晚。排序只改变对照顺序，不改变推荐。
ETA {0} · {1}% OTD · 1 of {2} past-ETA lines · unlocks all {3} blocked orders	预计到货 {0} · 准时率 {1}% · 已过 ETA 的 {2} 条供应线之一 · 可解锁全部 {3} 张受阻订单
Standup brief	早会简报
Supplier chase message	供应商催货消息
Customer-impact list	客户影响清单
Policy memo	策略备忘
Three sentences for the floor huddle, with the decisions you need back.	用于班前会的三句话，列出需要拍板的决定。
Draft to {0} with the PO, quantity, ETA and the {1}-unit ask.	致 {0} 的草稿，包含采购单、数量、预计到货与 {1} 件的询问。
The blocked orders, ranked by promise date, for customer service.	按承诺日期排序的受阻订单，供客服使用。
Promise-date versus count-first plans, with entered and displaced orders.	承诺日期与小单优先方案的对比，含进入与挤出订单。
Ready	可配齐
Reassigned	改分配
Blocked	受阻
Native stock	原生库存
Unchanged	未改变
orders move lots	订单改批次
order loses coverage	订单失去覆盖
read-only	只读
read-only simulation	只读模拟
if held	若冻结
simulated	模拟结果
No order loses coverage under this hold.	此冻结下没有订单失去覆盖。
Start Morning Review	开始晨间复核
Resume Review	继续晨间复核
Optional 3-step morning check	可选的 3 步晨间检查
Morning Review	晨间复核
Reviewed	已复核
Deferred	已暂缓
Needs re-check	需重新核对
Pending	待复核
View Standup Summary	查看早会汇总
All 3 steps handled	3 步均已处理
Review in progress	复核进行中
Review complete	复核完成
Reviewed decisions	已复核事项
Needs re-check / pending	需重新核对 / 待复核
No decisions reviewed yet.	尚未复核任何事项。
Deferred; current queue retained (23 blocked); no chase sent.	已暂缓；维持当前队列（23 张受阻）；未发送催货。
Deferred; no hold. Floor inspection remains the next check; native stock unchanged.	已暂缓；不执行冻结。下一步仍是现场检查；原生库存不变。
Deferred; Promise-date baseline retained; no plan switched.	已暂缓；维持承诺日期基线；未切换方案。
Not reviewed; the current queue and no-chase baseline remain.	尚未复核；维持当前队列与不催货基线。
Not reviewed; no hold and floor inspection remains the next check.	尚未复核；不冻结，下一步仍是现场检查。
Not reviewed; Promise-date baseline remains in effect.	尚未复核；承诺日期基线继续生效。
Candy Canes chase	Candy Canes 催货
Quality risk check	质量风险检查
Fulfillment policy	履约策略
Step {0}	第 {0} 步
Step {0} of 3	第 {0} 步 / 共 3 步
{0}/3 reviewed	已复核 {0}/3
{0}/3 reviewed · {1} deferred	已复核 {0}/3 · 已暂缓 {1}
{0}/3 reviewed · {1} needs re-check	已复核 {0}/3 · 需重新核对 {1}
{0}/3 reviewed · {1} deferred · {2} needs re-check	已复核 {0}/3 · 已暂缓 {1} · 需重新核对 {2}
{0}/3 reviewed · optional review	已复核 {0}/3 · 可选复核
{0}/3 reviewed · {1} needs re-check · optional review	已复核 {0}/3 · 需重新核对 {1} · 可选复核
Calculate & Review Impact	计算并复核影响
Recalculate & Review Impact	重新计算并复核影响
Review Chase Draft →	复核催货草稿 →
Re-check Chase Draft →	重新核对催货草稿 →
Review Hold Notice →	复核冻结通知 →
Re-check Hold Notice →	重新核对冻结通知 →
Review Policy Memo →	复核策略备忘 →
Re-check Policy Memo →	重新核对策略备忘 →
Confirm & View Standup Plan →	确认并查看早会计划 →
Mark Reviewed & Next ({0}/3) →	标记已复核并进入下一步（{0}/3）→
Mark Reviewed & View Summary →	标记已复核并查看汇总 →
Next Step →	下一步 →
View Standup Summary →	查看早会汇总 →
Reopen & Review →	重新打开并复核 →
Reopen	重新打开
Defer	暂缓
Prev	上一步
← Prev	← 上一步
Preparing Draft…	正在准备草稿…
Retry Draft	重试草稿
Prepare Draft	准备草稿
Regenerate Chase Draft	重新生成催货草稿
Regenerate Hold Notice	重新生成冻结通知
Regenerate Policy Memo	重新生成策略备忘
Confirm Regenerate	确认重新生成
Assumptions changed — re-check this step	假设已变化，请重新核对本步
The inputs changed after this step was reviewed.	本步复核后输入已变化。
Re-check required: {0}	需要重新核对：{0}
Previous review is not presented as current.	之前的复核不再作为当前结论。
Morning Review Summary — Standup Action Plan	晨间复核汇总 — 早会行动计划
Read-only	只读
Drafts not sent	草稿未发送
ERP unchanged	ERP 未改变
8:00 AM Standup Brief	8:00 早会简报
Editable draft · generated from the pinned snapshot	可编辑草稿 · 由固定快照生成
Draft · not sent	草稿 · 未发送
Copy Standup Brief	复制早会简报
Open in Action Kit	在 Action Kit 打开
Reset to generated	恢复为生成版本
Read-only review. Drafts are not sent; ERP and SCO stock are unchanged.	只读复核。草稿未发送；ERP 与 SCO 库存未改变。
Return to Step {0}	返回第 {0} 步
Exit Review Mode	退出复核模式
Morning review complete	晨间复核完成
Morning review in progress	晨间复核进行中
No ERP changes made	未对 ERP 做任何修改
Review status changed after this brief was edited.	简报编辑后复核状态已变化。
Regenerate to include the latest facts; your edits are preserved until then.	重新生成以纳入最新事实；在此之前保留你的编辑。
Regenerate brief	重新生成简报
Review decision →	查看决策 →
The latest simulation uses different assumptions.	最新模拟使用了不同的假设。
The assumptions changed since this draft was generated.	草稿生成后假设已变化。
Regenerate draft	重新生成草稿
{0} reviewed	已复核 {0}
{0} reviewed · {1} deferred	已复核 {0} · 已暂缓 {1}
{0} reviewed · {1} deferred · {2} needs re-check	已复核 {0} · 已暂缓 {1} · 需重新核对 {2}
{0} reviewed · {1} needs re-check	已复核 {0} · 需重新核对 {1}
Candidate line or assumptions changed; re-check the chase.	候选供应线或假设已变化；请重新核对催货。
Candidate line changed; re-check the chase.	候选供应线已变化；请重新核对催货。
Simulation assumptions changed; recalculate and re-check.	模拟假设已变化；请重新计算并核对。
Simulation comparison changed; recalculate and re-check.	模拟对比条件已变化；请重新计算并核对。
Draft assumptions changed; re-check the chase draft.	草稿假设已变化；请重新核对催货草稿。
Hold simulation changed; re-check the conditional plan.	冻结模拟已变化；请重新核对条件性方案。
Hold simulation reset; re-check the conditional plan.	冻结模拟已重置；请重新核对条件性方案。
Policy plan changed; re-check the memo and promise-date impact.	策略方案已变化；请重新核对备忘与承诺日期影响。
Extra stock sensitivity changed; re-check the memo.	额外库存敏感度已变化；请重新核对备忘。
Pick Day changed; re-check this decision against the new pinned snapshot.	拣货日期已变化；请基于新的固定快照重新核对本项。
Weather basis changed; re-check the outdoor humidity advisory.	天气口径已变化；请重新核对室外湿度提示。
{0} {1}u line · {2}u needed to clear all {3} blocked orders.	{0} {1} 件供应线 · 解锁全部 {3} 张受阻订单需要 {2} 件。
Current preview only. Regenerate before sharing.	当前仅供预览。重新生成后可交接。
Prepared from the pinned snapshot and the current decisions. Drafts only — nothing is sent or executed.	根据固定快照与当前决策准备。仅供起草，不会发送或执行。
Review status, decisions and next steps for the floor huddle.	供现场早会使用的复核状态、决策与下一步行动。
Draft to the selected supplier with the PO, quantity, ETA and the ask.	按已选供应商起草，列出采购单、数量、预计到货日与本次请求。
Dataset {0} · stock unchanged	数据集 {0} · 库存未变
/{0} · read-only tools · no ERP changes	/{0} · 只读工具 · ERP 未改动
Previous edits · out of date	原手改稿 · 已失效
Earlier standalone edits · outside this review	独立草稿中的手改内容 · 未纳入本次复核
Morning Review · current session	早间复核 · 当前会话
08:00 Standup · Morning Review	08:00 早会 · 早间复核
On hold	暂停交接
Re-check	待复核
Edit in Today →	回到今日工作台编辑 →
{0} · Review this step in Today before handing it off.	{0} · 请先在今日工作台复核本步骤再交接。
Mark this step reviewed to enable copying and downloading.	将本步骤标记为已复核后可复制和下载。
Open Today to refresh the review for this Pick Day and weather basis.	请在今日工作台刷新当前拣货日与天气口径对应的复核。
Read-only what-if {0}u on {1}: ready {2} → {3}, {4} entered, {5} displaced.	只读试算 {0} 件、{1} 到货：可配齐 {2} → {3}，{4} 张进入，{5} 张挤出。
Chase draft prepared for {0}u on {1}; not sent.	催货草稿已按 {0} 件、{1} 准备；未发送。
Chase draft prepared for {0}u on {1} with manual edits; not sent.	催货草稿已按 {0} 件、{1} 准备（含手工修改）；未发送。
No chase draft was attached to this review.	本次复核未附催货草稿。
{0} · lot {1} · {2}u. Floor inspection first; outdoor humidity is advisory only; no confirmed lot defect; no hold executed.	{0} · 批次 {1} · {2} 件。先做现场检查；室外湿度只是提示；没有已确认的批次缺陷；未执行冻结。
Conditional plan if QC confirms (read-only simulation): ready {0} → {1}, {2} reassigned and {3} blocked; no hold executed.	若 QC 确认，条件性方案（只读模拟）：可配齐 {0} → {1}，{2} 张改分配、{3} 张受阻；未执行冻结。
Conditional plan if QC confirms (plan baseline): ready {0} → {1}, {2} reassigned and {3} blocked; no hold executed.	若 QC 确认，条件性方案（方案基线）：可配齐 {0} → {1}，{2} 张改分配、{3} 张受阻；未执行冻结。
Conditional hold notice prepared; not sent.	条件性冻结通知已准备；未发送。
Conditional hold notice prepared with manual edits; not sent.	条件性冻结通知已准备（含手工修改）；未发送。
No hold notice was attached to this review.	本次复核未附冻结通知。
{0} · {1} ready · {2} overdue promises displaced.	{0} · 可配齐 {1} · {2} 张逾期承诺被挤出。
{0} · {1} ready · {2} overdue promise displaced.	{0} · 可配齐 {1} · {2} 张逾期承诺被挤出。
{0} · {1} ready · {2} overdue promises displaced · +{3}u sensitivity.	{0} · 可配齐 {1} · {2} 张逾期承诺被挤出 · +{3} 件敏感度。
{0} · {1} ready · {2} overdue promise displaced · +{3}u sensitivity.	{0} · 可配齐 {1} · {2} 张逾期承诺被挤出 · +{3} 件敏感度。
Policy memo prepared; not sent. No plan was switched.	策略备忘已准备；未发送；未切换方案。
Policy memo prepared with manual edits; not sent. No plan was switched.	策略备忘已准备（含手工修改）；未发送；未切换方案。
No policy memo was attached to this review. No plan was switched.	本次复核未附策略备忘；未切换方案。
Open chase draft →	打开催货草稿 →
Open hold notice →	打开冻结通知 →
Open policy memo →	打开策略备忘 →
Reopen step →	重新打开本步 →
Open step →	打开本步 →
Re-check decision	重新核对决策
Open Step →	打开本步 →
View Standup Summary →	查看早会汇总 →
The assumptions changed after this draft was prepared.	草稿准备后假设已变化。
Your manual edits are preserved.	手工修改会被保留。
The draft was generated for a different Pick Day.	草稿基于其他拣货日期生成。
The draft was generated under a different weather basis.	草稿基于其他天气口径生成。
The selected fulfillment policy changed.	已选履约策略已变化。
The extra stock sensitivity changed.	额外库存敏感度已变化。
The selected shipment line changed.	已选供应线已变化。
The draft assumptions differ from the current inputs.	草稿假设与当前输入不同。
Regenerating replaces the current text.	重新生成会替换当前文本。
Regenerating replaces the current text and your manual edits.	重新生成会替换当前文本及手工修改。
Dispatch, stock and quality checks	履约、库存与质量巡检
SCO connected	SCO 已连接
Delivered on time against committed dates	按承诺交付日期计算的已交付准时率
Material gap	物料缺口
Materials short	短缺物料
Candy Canes only	仅计拐杖糖
Candy Canes	拐杖糖
Gingerbread Cookies (10 ct)	姜饼（10 块装）
{0} orders blocked across {1} shortages	{1} 种物料短缺，{0} 单受阻
{0} newly covered, {1} displaced. {2} still blocked.	新增覆盖 {0} 单，{1} 单失去覆盖，仍有 {2} 单受阻。
{0} units short	缺 {0} 件
if the full line lands	若整条供应线到货
Native warehouse dashboard · 4 widget definitions	原生仓库仪表盘 · 4 个组件定义
Warehouse Overview is the web view. The separate native definition can be checked in IRIS without a DeepSee portal.	仓库总览是网页视图。可在 IRIS 中独立核验原生仪表盘定义，无需 DeepSee 门户。
Business KPIs ·	业务 KPI ·
Analytics cubes ·	分析立方体 ·
`;

export const chineseMessages = rows.trim().split('\n').filter(Boolean).map((row) => row.split('\t'));
