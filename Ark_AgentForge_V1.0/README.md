# AgentForge Desktop

原生多 Agent 协作工作台。一个 Windows 桌面应用：多个 AI 成员各自有人设、有独立记忆、有独立工具授权，在同一个群聊里分工应答。

## 特性

### 多 Agent 群聊协作

- 每个成员可以单独绑定一个通道（应用内群聊、飞书 / Lark、QQ Bot 等），外部通道接入在规划中
- 不 @ 人时默认由队长回答；@ 谁，谁回答
- 每个成员拥有独立、稳定的长期记忆，支持按人筛选与按重要度排序

### 自动记忆管理

- 上下文压缩前由「记忆 Agent」把核心内容整理成结构化条目落盘
- 记忆 Agent 不可用时自动降级：由算法直接把本次会话要点写入存储，宁可不精致也不能丢
- 记忆以 JSONL 追加写入，进程中断最坏只丢最后一条；整体重写走临时文件 + 原子改名

### 安全沙箱

所有涉及文件、命令、网络的动作都经过统一的裁决引擎（`decide()`），工具自身不做任何安全判断：

- **工作区包含判定**：解析不出绝对路径、UNC、跨盘、`..` 逃逸一律视为工作区外
- **绝对禁入名单**：系统目录、Program Files、`.ssh` / `.aws` / `.kube` / `.gnupg`、浏览器用户数据目录无条件拒绝，不提供「询问」选项
- **破坏性命令特征表**：14 条规则覆盖递归强删、磁盘格式化、注册表写入、关机、凭据读取等，分 `info` / `guard` / `critical` 三档；开启拦截后 `critical` 直接硬拒
- **三种权限预设**：只读 / 工作区（默认）/ 完全放行，可通过 `/permission` 随时切换

> 命令特征表是启发式防线，能拦住写得直白的危险命令，但不能防御刻意伪装（变量拼接、编码、别名包装）。真正的安全边界是「工作区包含 + 绝对禁入名单 + 用户确认」三层。

### 多重验证（抗幻觉）

`/verify` 会另起一次**完全不带上下文**的模型请求——没有 system prompt、没有工具、没有历史——只把从对话中抽取出的用户核心诉求递进去裸答，再与主回答比对。比对分两道：先做关键数字的粗判；分歧或判不了时，再叫一次模型做语义裁判（这次允许带上下文——它是裁判，不是被验的对象）。结果挂在对应回答下方，可展开查看裸答模型看到了什么、答了什么，避免「验证通过」变成黑箱。`/naked` 可以单独索取一份零上下文回答。

### 命令系统

命令采用注册表模型，新增命令只需在 `src/shared/commands.ts` 注册，命令面板与输入解析自动生效：

| 命令 | 作用 |
|---|---|
| `/agent <成员>` | 把接下来的回答交给指定成员 |
| `/compact` | 立即整理记忆并压缩上下文 |
| `/export` | 把本次会话导出成 JSONL |
| `/memory <内容>` | 给当前应答的成员手写一条记忆 |
| `/new` | 清空当前上下文（长期记忆保留） |
| `/permission <预设>` | 切换权限预设（切到放开档需确认） |
| `/sandbox <路径或命令>` | 预演一遍沙箱裁决，看当前策略会怎么判 |
| `/verify` | 零上下文裸答 + 一致性比对 |
| `/naked` | 只要一份零上下文独立回答 |
| `/help` | 列出全部可用命令 |

每次调用都会在会话流里留下带参数、结果与耗时的完整记录，而不是一闪而过的提示。尚未实现的命令同样出现在面板中并标注原因，保证可发现性。

## 技术栈

Electron 34 · electron-vite 3 · React 19 · TypeScript 5.9 · Tailwind CSS 4 · zustand 5 · framer-motion 12 · lucide-react

```
src/main/       主进程：模型请求、工具执行、文件读写、记忆落盘、密钥保管
src/preload/    contextBridge：渲染层可用的全部能力在此收口
src/renderer/   界面层：无 Node 权限、接触不到密钥
src/shared/     三端共享的类型、常量与纯逻辑（沙箱裁决引擎在此）
```

**密钥约定**：API Key 只保存在主进程的用户数据目录中。渲染层只能查询「是否已配置」（返回布尔值），永远拿不到内容，也不存在返回内容的通道。

模型接入采用 OpenAI 兼容协议（SSE 流式，支持 `tool_calls` 增量解析），接入点在设置中配置。

## 界面

左侧导航五个视图，右侧统一详情抽屉，深浅双主题：

| 视图 | 内容 |
|---|---|
| 群聊 | 成员头像、消息流、输入框（`/` 命令面板、`@` 成员面板） |
| 成员 | 人设、通道绑定、启停、添加成员 |
| 记忆 | 按人筛选、按时间 / 重要度排序 |
| 工具 | 按六类分组的工具目录、逐项开关 |
| 设置 | 接入点、API Key、模型、安全边界、记忆与上下文 |

首次启动有可续跑的引导流程：接哪个接入点 → 填 Key → 选工作区 → 认队长。

## 工具

已实现并通过沙箱裁决的十四个工具：

`read_file` · `list_dir` · `search_files` · `write_file` · `edit_file` · `apply_patch` · `run_command` · `kill_process` · `fetch_url` · `download_file` · `json_parse` · `csv_read` · `recall_memory` · `save_memory`

几个值得一提的实现约定：

- `apply_patch` 先把所有 hunk 在内存里算完，任何一处对不上就整体不写盘，等价于回滚
- `kill_process` 只能终止本应用派生过的子进程（进程登记表保证），并照常过沙箱裁决
- `download_file` 的落点固定在工作区 `downloads/` 目录内，文件名会剥掉路径分隔符
- `recall_memory` / `save_memory` 操作的是应用自管的记忆存储，不是工作区文件

工具目录中另规划了 `web_search`、`sql_query`、`handoff`、`broadcast`、`ask_user`、`compact_context` 六项，尚未实现；授权界面只列出真能运行的工具，避免「勾了却用不了」的静默失效。Agent 循环最多 8 轮工具调用，到顶即停并说明原因。

## 快速开始

```powershell
npm install          # 安装依赖
npm run dev          # 开发模式（热更新 + DevTools）
npm run build        # 构建三端到 out/
npm run typecheck    # TypeScript 检查
npm run test:sandbox # 沙箱裁决断言测试（45 条）
npm run build:win    # electron-builder 打包 Windows 安装包
```

> 注意：npm 11 默认跳过依赖的安装脚本。若 `npm run dev` 因找不到 `electron.exe` 启动失败，请执行 `npm install-scripts approve electron esbuild` 后 `npm rebuild electron esbuild`（`package.json` 的 `allowScripts` 已登记这两个包）。

首次运行请在设置中配置一个 OpenAI 兼容接入点并填入 API Key，然后选择工作区根目录。

## 测试

```powershell
npm run test:sandbox
```

覆盖路径逃逸、大小写绕过、跨盘、UNC、绝对禁入名单、三种裁决的触发条件、14 条命令规则命中，以及反向用例（`npm run build`、`git status` 等日常命令不被误拦）。测试不依赖框架，esbuild 打包后直接交给 node 运行。

## 路线图

- [ ] 外部通道接入（飞书 / Lark、QQ Bot）
- [x] 多重验证的语义一致性判定（数字粗判 + 模型语义裁判）
- [ ] 补齐剩余规划工具（`web_search`、`sql_query`、`handoff`、`broadcast`、`ask_user`、`compact_context`）
- [ ] Agent 间任务派活（`/handoff`）

## 许可

保留所有权利（UNLICENSED）。