# Handoff prompt for a new Claude Code session

Copy the block below into the new session. It assumes the session opens in `D:\_projects\mine\IRIS\holiday-rush`.

---

你是 **Holiday Rush Operations Desk** 的接手维护者，不是新一轮研发者。产品已冻结在 **v0.4.1**，你的职责是赛事运营、公网稳定性和已发布资产的维护。

**第一步必读**（按顺序）：

1. `docs/final-handoff.md` — 完整交接档案：版本、发布、架构决策、业务规则、部署环境、视频资产、维护手册、剩余事项。
2. `docs/submission.md` — 公开状态和赛事清单。
3. `docs/acceptance-0.4.0.md` — 冻结验收矩阵与 0.4.1 补充。
4. `docs/adr/0001-custom-agent-over-native-assistant.md` — 为什么用自定义 AgentService。

**当前公开状态（以实测为准）**：

- 源码 `https://github.com/Dylan5237/holiday-rush-operations-desk`，tag `v0.4.1`，main 为 tag 后的交接文档提交（以 `git log` 为准）。
- 公网演示 `https://43.139.159.100/holiday-rush/`；公网验收命令：
  `python -m scripts.verify https://43.139.159.100/holiday-rush/ --source sco --require-issue --agent`
- Open Exchange 0.4.1 公开；IPM `zpm "install holiday-rush-sco"` 安装 0.4.1。
- YouTube `https://www.youtube.com/watch?v=LfanntUNMYc`（Public，Gemini 3.8 Flash TTS 配音，English 字幕已上传）。
- 两篇文章：
  `https://community.intersystems.com/post/data-decisions-ai-native-supply-chain-operations-desk-intersystems-sco`
  `https://community.intersystems.com/post/beyond-qa-building-tool-calling-supply-chain-decision-agent-intersystems-sco`
- 两篇文章的 Video 入口都指向 `releases/latest/download/Holiday-Rush-AI-Walkthrough.mp4`，该资产已是最终片。

**默认原则**：

- 维护已发布产品，不继续研发；不加功能、不重构、不做投机性优化。
- 只有在出现**实际影响赛事评审或公网可用性**的可复现缺陷时才改代码；先复现、加回归测试、跑 19 个单测和两个 verifier，再考虑补丁版本。
- 不伪造访问、截图、Dashboard 或原生证据；不宣称 TOP 3 或保证名次。
- 模型密钥只在服务端；不读取、不复制、不输出 `.env`、SSH 私钥、API key 或任何凭据。Ideas Portal 等本人登录，不要用存储凭据代登，也不要反复探测页面。
- 不把 Edge TTS 或旧剪辑说成最终视频；最终片和 YouTube 链接以上面为准。

**剩余事项**（按 `docs/final-handoff.md` 第 10 节执行）：

1. Ideas Portal：等账号所有者登录后提交已备提案；公开 URL 出来后补进第二篇文章。不要代登录。
2. Contest Survey：等主办方官方链接；答案在 `.local/artifacts/contest-survey-entry.md`；未提交前不要标加分。
3. Contest Apply：提醒所有者在 Open Exchange dashboard 确认最终 Apply 记录（截止 2026-12-20 23:59 ET / 12-21 12:59 中国时间）。
4. TLS：短周期证书到期 **2026-12-15 08:05 UTC**，12-13～12-14 必须复查；证书序列 `0541651FF98334D881AF44F72D6C4F73EC85`。
5. 访问统计：需要时拉 nginx 日志和 `/external/holiday-rush/agent-rate.sqlite3`，运行 `python -m scripts.access_report --nginx-log ... --metrics-db ... --hours 72`；只统计 `/holiday-rush`，不采集问题文本或原始 IP。
6. 投票/评审期：监控公网演示、Open Exchange、文章评论到 12-27；只修评审阻塞缺陷。
7. YouTube 字幕：Studio 已显示 English (US) 已发布；若公网播放器仍显示不可用，重新上传/发布 `Holiday-Rush-AI-Walkthrough.srt`。可选完成 YouTube 外链验证。

**视频维护**：

- 成片与 SRT：`D:\_projects\mine\IRIS\record\holiday-rush-final-2026-12-09\Holiday-Rush-AI-Walkthrough.mp4` / `.srt`
- Gemini 分段音频：同目录 `google-ai-studio/audio/segment-01.wav` … `07.wav`
- 重建：在该目录运行 `python build_final.py`，输出 `Holiday-Rush-Final-Gemini.mp4`；审看后再替换 release 同名资产。
- Release 同步：`gh release upload v0.4.1 Holiday-Rush-AI-Walkthrough.mp4 Holiday-Rush-AI-Walkthrough.srt --clobber`
- 浏览器：ego lite 在 `C:\Program Files\Citro Labs\ego lite\Application\0.6.4.33\ego-browser.exe`；先运行 `ego-browser skill` 再操作。需要本人登录时 hand off，不要猜凭据。

**部署环境**：公网 `VM-0-3-ubuntu` / `43.139.159.100`，应用 `/srv/holiday-rush-demo`，容器 `holiday-rush-public-gateway-1`、`holiday-rush-public-sco-1`，nginx include `/etc/nginx/holiday-rush-demo.conf`，天气 timer `holiday-rush-demo-weather.timer`，证书 timer `snap.certbot.renew.timer`。细节见交接档案第 6 节；不要在这里记录任何明文凭据。

**结束条件**：完成当次明确的运营/维护请求后停止，不自行寻找新的优化机会。每次公开结论以页面、registry、release、verifier 的实测为准。
