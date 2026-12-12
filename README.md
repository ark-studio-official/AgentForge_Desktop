# AgentForge Desktop（AF）

原生多 Agent 协作工作台。一个 Windows 桌面应用：多个 AI 成员各自有人设、有独立记忆、有独立工具授权，在同一个群聊里分工应答。

## 特性

- **多 Agent 群聊**：成员可绑定不同通道（应用内群聊、飞书 / Lark、QQ Bot 等）；不 @ 人时由队长兜底应答，@ 谁谁回答
- **独立且稳定的记忆**：每个成员一份长期记忆，上下文压缩前由记忆 Agent 整理落盘；记忆 Agent 不可用时自动降级为算法直存，JSONL 追加写入保证不丢
- **统一安全沙箱**：文件、命令、网络动作全部经过唯一裁决入口 `decide()`；工作区包含判定 + 绝对禁入名单 + 破坏性命令拦截 + 用户确认，四层防线
- **多重验证（抗幻觉）**：另起一个完全不带上下文的模型裸答，再与主回答比对，结果可展开审查，避免幻觉蒙混过关
- **注册表式命令系统**：`/` 命令面板、`@` 成员面板、命令在会话流中留痕；新命令只需注册，面板自动生效
- **密钥不出主进程**：API Key 只保存在主进程，渲染层只能查询「是否已配置」，永远拿不到内容

## 仓库结构

```
Ark_AgentForge_V1.0/   应用源码（V1.0 快照）
├── src/main/          主进程：模型请求、工具执行、记忆落盘、密钥保管
├── src/preload/       contextBridge：渲染层能力的唯一出口
├── src/renderer/      界面层：React 19，无 Node 权限
├── src/shared/        三端共享：类型、沙箱裁决引擎、命令注册表
└── test/              沙箱断言测试（不依赖测试框架）
LICENSE                Apache-2.0
```

## 技术栈

Electron 34 · electron-vite 3 · React 19 · TypeScript 5.9 · Tailwind CSS 4 · zustand 5 · framer-motion 12 · lucide-react

模型接入采用 OpenAI 兼容协议（SSE 流式，支持 `tool_calls` 增量解析），接入点在应用设置中配置。

## 快速开始

```powershell
cd Ark_AgentForge_V1.0
npm install          # 安装依赖
npm run dev          # 开发模式（热更新 + DevTools）
npm run build        # 构建三端到 out/
npm run typecheck    # TypeScript 检查
npm run test:sandbox # 沙箱裁决断言测试（45 条）
npm run build:win    # electron-builder 打包 Windows 安装包
```

> 注意：npm 11 默认跳过依赖的安装脚本。若 `npm run dev` 因找不到 `electron.exe` 启动失败，请执行 `npm install-scripts approve electron esbuild` 后 `npm rebuild electron esbuild`。

首次运行请在设置中配置一个 OpenAI 兼容接入点并填入 API Key，然后选择工作区根目录。详见 [应用 README](./Ark_AgentForge_V1.0/README.md)。

## 路线图

- [ ] 外部通道接入（飞书 / Lark、QQ Bot）
- [x] 多重验证的语义一致性判定（数字粗判 + 模型语义裁判）
- [ ] 补齐剩余规划工具（`web_search`、`sql_query`、`handoff`、`broadcast`、`ask_user`、`compact_context`）
- [ ] Agent 间任务派活（`/handoff`）

## 许可

本项目采用 Apache License 2.0 授权，详见 [LICENSE](./LICENSE)。