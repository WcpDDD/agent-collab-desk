# agent-collab-desk

**Agent 并行人机协作工作台** —— 在桌面一角看清「谁在跑、谁已就绪」，用一套快捷键从容切换，不让多会话并行变成多线抢注意力。

> 运行中的任务继续后台推进；刚结束的任务进入就绪队列；按 `⌃⌘N` 切到下一个等你处理的会话。

---

## 背景

AI 编程助手已经能同时跑多个 Agent，但人的操作习惯仍像「一次只盯一个聊天窗口」。任务一多，摩擦立刻上来：

| 痛点 | 具体表现 |
|------|----------|
| 状态难一眼看清 | 哪个在跑、哪个已结束，只能靠来回翻各客户端的会话列表 |
| 完成与切换脱节 | 任务在 A 会话结束，人却正盯着 B 会话，提醒和跳转各管各的 |
| 多产品各走各路 | Cursor、Antigravity 各有 hook，缺一个中立的工作台统一收口 |
| 状态不宜落盘 | 协作队列若写进本地库，容易和 Agent 自己的会话数据缠在一起 |

**agent-collab-desk** 选择做**独立桌面应用**：不绑定单一 Agent 产品，核心只在内存里维护 **运行中** 与 **就绪** 两个队列，具体 IDE/助手通过插件接入。

---

## 解决的问题

1. **并行态势可见** —— 浮层并列展示运行中与已结束会话，少在多个窗口间盲找。
2. **完成不漏接** —— 任务结束进入就绪队列，并推送系统通知。
3. **切换更省力** —— `⌃⌘N` 聚焦下一个已结束任务，同时从就绪队列出队。
4. **多客户端一处管** —— Cursor / Grok Build 与 Google Antigravity 的任务同屏呈现。
5. **启动前已在跑也不丢** —— 注入 hook，并回补本机已在执行的会话（含 molten 日志 / summaries 库）。
6. **装好就能用** —— macOS DMG 首次启动自动识别 Cursor / Antigravity 路径，完成 hook 注入与通知权限申请。

---

## 核心能力

- **轻量浮层**：屏幕角落两个小列表 —— 运行中、已结束；边框一角标注 `⌃⌘N`。
- **双队列模型**：`running` / `ready`，状态仅存内存，进程退出即清空（不写协作状态库）。
- **一键接力**：`⌃⌘N` 先由对应插件切换会话焦点，再将该任务移出就绪队列。
- **可插拔**：新 Agent 只需实现监控与聚焦两类 hook，即可纳入同一工作台。

> 说明：插件会向各客户端写入 **其自身的** hook 配置（如 `~/.cursor/hooks.json`），这与协作台的内存队列是两套职责，互不替代。

---

## 内置插件

每个插件提供：

1. **任务监控** —— 监听开始 / 结束，向工作台汇报事件。
2. **会话切换** —— 按工作台指令，把焦点切到目标会话。

| 插件 | 说明 |
|------|------|
| **cursor** | 注入 `beforeSubmitPrompt`（开始）与 `stop`（结束）；通过包装脚本调用 hook，避免 `hooks.json` 内 URL 被客户端注释解析截断。会话切换使用 `cursor://anysphere.cursor-deeplink/agent?id=...`。并 tail molten 日志，补录协作台启动前已在跑的会话。 |
| **antigravity** | 写入 `~/.gemini/config/hooks.json`：`PreInvocation`（仅首轮调用记开始）、`Stop`（`fullyIdle` 时记结束）。轮询 `conversation_summaries.db` 补全运行中列表。无公开按 ID 深链时，通过激活应用 + 辅助功能点击侧栏 `/c/<conversationId>` 链接聚焦。 |
| **mock** | 本地演示与测试。 |

---

## 快速开始

### 环境

- **Node.js 20+**
- **macOS**：原生 Swift 浮层 + 全局快捷键
- 其他平台：可尝试 Electron 浮层路径

### 开发运行

```bash
npm install
npm start
```

启动流程：

1. 探测本机 Cursor、Antigravity 安装位置  
2. 写入各自 hook 配置  
3. 拉起角落浮层  

仅启动 HTTP 核心（不显示浮层）：

```bash
npm run start:server
```

模拟事件：

```bash
npm run demo
```

### 日常使用

- **浏览**：浮层区分运行中 / 已结束  
- **点击条目**：跳转到对应 Agent 会话  
- **`⌃⌘N`**：处理下一个就绪任务（聚焦 + 出队）

### macOS 安装包

```bash
npm run build:dmg
```

产物：`dist/agent-collab-desk.dmg`。将 **Agent Collab Desk.app** 拖入「应用程序」后打开（请勿从挂载的 DMG 卷内直接运行）。首次启动会引导完成 IDE 识别、hook 注入与权限授权。

### 测试

```bash
npm test
```

---

## HTTP API（自定义插件）

上报任务生命周期：

```http
POST /v1/events
Content-Type: application/json

{
  "type": "start",
  "pluginId": "cursor",
  "sessionId": "conversation-id",
  "title": "可选标题"
}
```

`type` 可为 `start` 或 `end`；`pluginId` 与内置插件 id 对齐即可扩展。

| 方法 | 路径 | 作用 |
|------|------|------|
| `GET` | `/v1/state` | 当前双队列快照 |
| `GET` | `/v1/stream` | 浮层 SSE 订阅 |
| `POST` | `/v1/next` | 切换下一个就绪任务并出队 |
| `POST` | `/v1/focus` | 聚焦指定会话；若在就绪队列则同时出队 |
