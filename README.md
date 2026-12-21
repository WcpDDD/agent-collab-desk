# agent-collab-desk

Agent 并行人机协作工作台。人在桌面浮层里同时盯住多个 Agent 会话：运行中的继续跑，结束后进入就绪队列，再用快捷键切到下一个待处理会话。

## 背景

现在的 AI 编程助手已经能同时跑多个 Agent 任务，但人机交互还停在“一次盯一个会话”。并行任务一多，就会出现这些问题：

- 哪个任务还在跑、哪个已经做完，只能靠人来回翻会话列表。
- 某个任务结束后，人往往还停在另一个会话里，完成提醒和上下文切换是断开的。
- Cursor、Antigravity 这类客户端各自有 hook，但没有一个独立工作台把它们收拢到一起。
- 如果把协作状态写进本地数据库，又会和 Agent 自己的会话状态打架。

`agent-collab-desk` 做成独立桌面应用，不绑死某一个 Agent 产品。核心只维护内存里的两个队列，具体客户端通过插件接入。

## 解决的问题

1. **并行任务看不见**：浮层同时列出运行中和已结束会话，不用在多个 Agent 窗口之间来回找。
2. **完成后容易漏处理**：任务结束会进入就绪队列，并给出提醒。
3. **切换成本高**：快捷键 `⌃⌘N` 会切到下一个已结束会话，并把它从就绪队列取出。
4. **多 Agent 无法统一管理**：Cursor / Grok Build 和 Google Antigravity 的任务会出现在同一个工作台里。
5. **监控接不上正在跑的任务**：插件会注入 hook，同时回看本机已在运行的会话，避免协作台启动前就开始的任务漏掉。
6. **安装后还要手工配环境**：macOS DMG 安装后会识别本机 Cursor 和 Antigravity 目录，注入 hook，并申请通知等权限。

## 核心能力

- 桌面角落是一个小浮层，里面只有两个短列表：运行中、已结束。
- 会话结束后给出提醒。
- 快捷键 `⌃⌘N` 切换下一个已结束任务：先调用对应插件切会话，再把该任务出队。
- 核心就是两个队列：`running` 和 `ready`。
- 队列状态只放内存，进程退出即清空，不写本地数据库或状态文件。

插件注入 hook 时会改对应 Agent 自己的 hook 配置，这不属于协作台的队列状态存储。

## 插件负责什么

每个插件提供两件事：

1. **任务监控 hook**：向对应 Agent 注入 hook，监听任务开始执行和结束执行，并把事件交给核心应用。
2. **会话切换 hook**：核心决定切到某个会话时，由插件把焦点切到该 Agent 的对应会话。

当前内置：

- `cursor`：向 Cursor / Grok Build 的 `hooks.json` 注入 `beforeSubmitPrompt`（开始）和 `stop`（结束），并用 `cursor://anysphere.cursor-deeplink/agent?id=...` 切换会话。hook 命令通过独立脚本启动，避免 `hooks.json` 里出现会被客户端注释解析截断的 URL。插件同时跟踪本机正在运行的会话，保证协作台启动时已经在跑的任务也会进入运行中队列。
- `antigravity`：向 Antigravity 全局 hook 文件 `~/.gemini/config/hooks.json` 注入 `PreInvocation`（开始）和 `Stop`（结束）。`PreInvocation` 只在每轮第一次模型调用时记为开始；`Stop` 在 `fullyIdle` 为 true 时记为结束。插件同时读取 `~/.gemini/antigravity/conversation_summaries.db`，把已经在跑的会话补进运行中队列。当前 Antigravity 没有按会话 ID 聚焦的公开深链。切换时会激活应用，并在系统允许辅助功能时点击侧栏里对应的 `/c/<conversationId>` 会话链接。
- `mock`：本地演示和测试用。

## 用法

### 本地运行

需要 Node.js 20+。macOS 上会拉起原生浮层；其他平台会尝试 Electron。

```bash
npm install
npm start
```

启动后会：

1. 识别本机已安装的 Cursor 和 Antigravity。
2. 分别注入 hook：Cursor 写到 `~/.cursor/hooks.json`，Antigravity 写到 `~/.gemini/config/hooks.json`。
3. 在屏幕角落显示浮层。

只开核心服务、不拉起浮层：

```bash
npm run start:server
```

演示事件：

```bash
npm run demo
```

### 日常操作

- 看浮层：运行中、已结束。
- 点某一条：切到对应 Agent 会话。
- 按 `⌃⌘N`：切到下一个已结束任务并出队。
- 浮层边框右上角有快捷键提示。

### 打包 macOS 安装镜像

```bash
npm run build:dmg
```

生成的文件在 `dist/agent-collab-desk.dmg`。把 `Agent Collab Desk.app` 拖进应用程序后打开。不要直接从磁盘镜像里启动。首次打开时，安装配置会识别本机 Cursor 和 Antigravity，分别注入 hook，并申请通知等权限。

### 测试

```bash
npm test
```

## 插件事件接口

其他 Agent 也可以按这个接口接入：

```http
POST /v1/events
{
  "type": "start" | "end",
  "pluginId": "cursor" | "antigravity",
  "sessionId": "conversation-id",
  "title": "可选标题"
}
```

其他接口：

- `GET /v1/state` 当前两个队列
- `GET /v1/stream` 浮层订阅
- `POST /v1/next` 切换下一个就绪任务并出队
- `POST /v1/focus` 切到指定会话；若它在就绪队列中则出队
