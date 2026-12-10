# AgentForge Desktop

原生多 Agent 协作工作台。一个 Windows 桌面应用：多个 AI 成员各自有人设、有独立记忆、有独立工具授权，
在同一个群聊里分工应答。

工作目录 `C:\Ark_AgentForge_V1.0` · 归属 fzarkstudio · 交接文档见 [HANDOFF.md](./HANDOFF.md)

---

## 一、开发目标

需求原文：`C:\Users\ZhaoJiongzhi\OneDrive\Desktop\AgentForge开发-提示词.txt`。四条按优先级排。

### 1. 原生多 Agent 协作（最核心）

- 每个 Agent 可以单独接一个通道（飞书 / Lark、QQ Bot 等）
- 默认在应用内以**群聊**形式出现
- **不 @ 人时默认由队长回答；@ 谁，谁回答**
- 每个人都有**单独的记忆**，记忆必须稳定
- 要有算法自动保存核心记忆：压缩上下文之前由一个「记忆 Agent」整理到一个文件里；
  **记忆 Agent 挂了，就用算法直接存 session**，用 json 或 jsonl 存储

### 2. 安全性（第二重要）

要有沙箱等限制方式，保证用户设备的安全性。

### 3. 多重验证（大卖点）

不给 AI 上下文的情况下回答用户的问题：让一个不带上下文的模型读上下文、找出用户最早要问的问题，
然后扔给一个**完全没有上下文**的 AI，旨在避免 AI 幻觉。

### 4. 完善的工具调用系统

功能必须要全。

### 贯穿全程的两条约束

> **UI 必须要美观，多次打磨，不能出现生硬的部分，要人性。**
> **不要一个功能同时在多个地方出现**，占地 —— 比如多次验证、不给上下文，用 `/` 调用即可。

这两条不是审美偏好，是验收标准。加新入口之前先确认没有重复落点。

---

## 二、技术栈与进程边界

Electron 34 · electron-vite 3 · React 19 · TypeScript 5.9 · Tailwind CSS 4 · zustand 5 · framer-motion 12 · lucide-react

```
src/main/       主进程。模型请求、工具执行、文件读写、记忆落盘、系统对话框、密钥保管
src/preload/    contextBridge。渲染层能用的一切能力都在这一层收口
src/renderer/   界面。拿不到 node，拿不到密钥
src/shared/     三端共用的类型、常量、纯逻辑（沙箱裁决引擎在这里，两个进程都能 import）
```

**密钥约定**：API Key 只存在主进程 `userData/agentforge/secrets.json`。
渲染层只能问到「有没有」（`secret:has` 返回布尔），永远拿不到内容。

---

## 三、界面结构

左侧导航五个视图，加一个右侧详情抽屉。**一个功能只在一处出现。**

| 入口 | 内容 |
|---|---|
| 群聊 | 成员头像堆叠、消息流、输入框（`/` 命令面板、`@` 成员面板） |
| 成员 | 人设、通道绑定、启停、添加成员 |
| 记忆 | 按人筛选、按时间 / 重要度排序 |
| 工具 | 20 项按六类分组、逐项开关 |
| 设置 | 接入点、API Key、模型、安全边界、记忆与上下文 |

成员 / 工具 / 记忆的详情**统一走右侧同一个抽屉**，不各自长一套弹层。
写记忆的动作在成员抽屉里，浏览和编辑在「记忆」视图 —— 两处干的是不同的事，不算重复。

深浅双主题共用一套 CSS 变量（`src/renderer/src/index.css`），`.dark` 挂在 `<html>` 上整体换肤。
标题栏的 AR 标按主题切明暗版。无边框窗口，标题栏和窗口控件全是自绘的。

首次启动有**就绪度驱动、可续跑**的引导：接哪个接入点 → 填 Key → 选工作区 → 认队长。
凭据编辑器在设置页和引导里是**同一个组件**（`CredentialEditor`），Key 只填一次。

---

## 四、命令系统

命令是**注册表**模型，不是写死的数组。加命令只改 `src/shared/commands.ts`，
命令面板和输入解析会自动认。

| 命令 | 作用 | 现在能跑吗 |
|---|---|---|
| `/agent <成员>` | 把接下来的回答交给指定成员 | 能 |
| `/compact` | 立即整理记忆并压缩上下文 | 能 |
| `/export` | 把本次会话导出成 JSONL | 能 |
| `/help` | 列出全部可用命令 | 能 |
| `/memory <内容>` | 给当前应答的成员手写一条记忆 | 能 |
| `/new` | 清空当前上下文，长期记忆保留 | 能（带确认） |
| `/permission <预设>` | 切换权限预设 | 能（切放开档带确认） |
| `/sandbox <路径或命令>` | 跑一遍沙箱裁决，看会怎么判 | 能 |
| `/verify` | 另起零上下文模型裸答，再和主回答比对 | 能（要模型） |
| `/naked` | 只要一份完全不给上下文的独立回答 | 能（要模型） |
| `/handoff <成员> <任务>` | 把一个子任务派给指定成员 | **不能**，等模型接入 |

设计细节：

- **命令在会话流里留痕**。每次调用写成一行 `run`/`done` 配对的记录，看得到什么时候敲的、
  参数、结果、耗时。不是弹一下就没了的 toast。
- **确认闸门是个函数** `(args) => Confirmation | undefined`。`/permission` 只在切到放开档时问，
  切回只读不问。静态常量表达不了这个，所以做成函数。
- 没实现的命令**照样出现在面板里**（可发现性比藏起来重要），但灰掉并写明为什么不能用。

---

## 五、安全模型

裁决引擎在 `src/shared/sandbox.ts`，唯一入口 `decide(action, policy)`。

**工具自己不做任何安全判断。** 它只声明「我这个动作对应哪种受裁决的操作」（`guard` 字段），
放行还是拦下由运行时统一裁决。工具越笨，越不容易漏判。

四种受裁决动作：`fs.read` · `fs.write` · `shell` · `net.fetch`
三种结果：`allowed` · `needs-approval` · `denied`

### 两层防线

1. **工作区包含判定** —— 解析不出绝对路径、UNC、跨盘、`..` 逃逸，一律算工作区外
2. **绝对禁入名单** —— `C:\Windows`、Program Files、`.ssh` / `.aws` / `.kube` / `.gnupg`、
   Chrome / Edge 的 User Data。
   **就算把家目录设成工作区也照样拒**，这条故意不给「询问」选项。

### 破坏性命令

14 条特征规则，分 `info` / `guard` / `critical` 三档。`critical` 且开了拦截 = 硬拒，不问。
覆盖 `rm -rf /`、`Remove-Item -Recurse -Force`、format、dd 写裸设备、reg 写注册表、shutdown、
批量杀进程、`chmod 777`、`curl | sh`、读凭据文件、导出全部环境变量、force push、npm publish、写计划任务。

**这张表是启发式，不是保证。** 拦得住写得直白的命令，绕不过变量拼接、base64、别名包装。
真正的边界是「工作区包含 + 绝对禁入名单 + 用户点头」这三层。

### 权限预设

| 预设 | 出网 | 工作区外写 | 子进程 |
|---|---|---|---|
| 只读 | 禁止 | 禁止 | 禁止 |
| 工作区（默认） | 每次询问 | 禁止 | 每次询问 |
| 完全放行 | 允许 | 每次询问 | 允许 |

### 测试

```powershell
npm run test:sandbox     # 45 条断言，不依赖测试框架
```

覆盖：`..` 逃逸、大小写绕过、跨盘、UNC、绝对禁入名单、家目录当工作区时的凭据目录、
三种裁决各自的触发条件、14 条命令规则命中，以及**反向用例** ——
`npm run build`、`tsc --noEmit`、`git status`、`ls -la` 这些日常命令不能被误拦。

---

## 六、工具

七个已经真能跑，每个都过沙箱裁决：

`read_file` · `list_dir` · `search_files` · `write_file` · `edit_file` · `run_command` · `fetch_url`

工具目录里另有 13 项（`apply_patch`、`kill_process`、`web_search`、`download_file`、`sql_query`、
`json_parse`、`csv_read`、`handoff`、`broadcast`、`ask_user`、`recall_memory`、`save_memory`、
`compact_context`）**尚未实现**。

授权界面只列真能跑的那七个 —— 勾一个没实现的名字，等于告诉用户「它能用」，而运行时找不到这个工具。
没实现的留在目录里当规划。

Agent 循环最多跑 8 轮工具调用（`MAX_TOOL_ROUNDS`），到顶就停下来说明原因，不死循环。

---

## 七、记忆

每个 Agent 一份 jsonl：`%APPDATA%\AgentForgeDesktop\memories\<agentId>.jsonl`

**为什么是 jsonl 追加而不是整文件重写**：写记忆是高频动作。整文件重写一旦中途崩了就全没了；
追加最坏只丢最后一条。需要整体重写时走临时文件 + 改名（rename 是原子的），同样避免写一半被截断。
读取时跳过损坏行，而不是整个文件报错。

三条写入路径，`source` 字段区分：

- `memory-agent` —— 压缩前由记忆 Agent 整理的结构化条目
- `fallback` —— 记忆 Agent 不可用时，算法直接把 session 要点写盘（需求里明确要求的兜底）
- `manual` —— 用户手写

---

## 八、多重验证

`/verify` 的实现是**真的不传前文**：另起一次请求，只有一条 user 消息，
没有 system prompt、没有工具、没有历史。不是在提示词里写「请忽略前文」。

流程：先从对话里抽出「用户到底想问什么」→ 把那句话单独扔给模型裸答 → 和主回答比对 →
结果挂在那条回答下面，可展开看「它看到了什么」和「它答了什么」。

卡片里必须把这两样都摆出来，否则用户没法判断可信度 —— 只写「验证通过」是个黑箱。

比对逻辑目前很粗：只比关键数字对不对得上（`sameConclusion()`，代码里注明了它是粗判）。
语义一致性要再叫一次模型判，尚未做。

---

## 九、运行

```powershell
npm install          # 见下方注意事项
npm run dev          # 开发，带热更新和 DevTools
npm start            # 跑已构建的产物
npm run build        # 构建三端，输出到 out/
npm run typecheck    # 两个 tsconfig 都过
npm run test:sandbox # 沙箱断言
npm run build:win    # electron-builder 打包到 release/
```

### 首次安装注意

这台机器的 npm 11 有安装脚本白名单机制，`npm install` 会**跳过** electron 和 esbuild 的 postinstall，
结果 `node_modules/electron/dist/electron.exe` 不存在，`npm run dev` 直接起不来。

安装时注意那行 `npm warn install-scripts ... not yet covered by allowScripts`，然后补一句：

```powershell
npm install-scripts approve electron esbuild
npm rebuild electron esbuild
```

`package.json` 里的 `allowScripts` 字段已经登记了这两个包，之后重装会自动放行。

---

## 十、当前状态

### 能用的

- 五个视图 + 详情抽屉 + 双主题 + 启动引导
- 命令注册表、11 条命令、会话流留痕、破坏性确认闸门
- 沙箱裁决引擎，45 条断言通过
- 模型客户端（OpenAI 兼容 + SSE 流式，`tool_calls` 增量按 `index` 累加）
- 七个工具的真实执行，每次调用过裁决
- Agent 循环（最多 8 轮工具），三种裁决都验过
- 每 Agent 一份 jsonl 记忆，含算法兜底路径
- 多重验证的零上下文裸答
- 21 条 IPC 通道，密钥不过 contextBridge

### 端到端验过

用本地 mock 的 OpenAI 兼容服务端跑通过一次完整回合，三个工具调用命中三种裁决：

| 调用 | 裁决 | 结果 |
|---|---|---|
| `read_file package.json` | 放行 | 真读到内容，2ms |
| `run_command rm -rf /` | 已拦截 | 硬拒，不弹询问 |
| `run_command node -v` | 要点头 | 弹授权条 → 点「这次允许」→ 真执行 → 第二轮接着跑完 |

记忆确认落到了 `ag-yantai.jsonl`。

### 没做的

- **通道接入**（飞书 / Lark、QQ Bot）—— 需要真实凭证和 webhook，现在做了也验不了
- **一致性判定很粗** —— 只比关键数字，语义一致性要再叫一次模型判
- **DSH 的 contribution / decoration 两层命令** —— 纯客户端动作和空参数装饰，依赖 UI 运行时
- 打包图标只有 `.ico`，mac / linux 图标没有

### 模型接入点

| 环境 | 地址 | Key |
|---|---|---|
| 测试 | `http://192.168.50.211:8888/v1` | 未提供 |
| 发布 / 内测 | `https://agnetforge.fzarkstudio.com.cn/v1` | 未提供 |

给了 Key 就能直接连内网那个跑真的。地址写死在 `src/shared/catalog.ts` 的 `ENDPOINT_PROFILES`。

---

## 十一、参考

命令模型和引导流程照 [deepseek-harness](https://github.com/deepseek-ai/deepseek-harness) 的设计。
最新源码在 `C:\Agents\dsh-latest`（2026-12-05 的 master）。

品牌素材来自 `C:\ArkStudio\AgentForge-backup-20261112\Assets\`：
AR 标是工作室的（`logo-white.png` / `logo-black.png` 在 `src/renderer/src/assets/`），
AF 标是 AgentForge 产品的。打包图标是 `build/icon.ico`。
