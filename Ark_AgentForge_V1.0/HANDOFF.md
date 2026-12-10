# HANDOFF · AgentForge Desktop

接手这份项目要看的两份文档：产品是什么、为什么这么做，看 [README.md](./README.md)；
现在到哪一步、哪里不能碰、坑在哪，看这一份。

工作目录 `C:\Ark_AgentForge_V1.0`。归属 fzarkstudio。**不是 git 仓库** —— 现在所有东西都只在磁盘上，
改坏了没有 `git checkout` 可退，动手前自己心里有数。

---

## 一、接手第一步

按顺序跑，三条都过才说明你手上的代码是干净的：

```powershell
Set-Location C:\Ark_AgentForge_V1.0
npm run typecheck      # 两个 tsconfig，都应该零错误
npm run test:sandbox   # 45 条断言，最后一行应该全过
npm run build          # 三端都出产物到 out/
```

跑起来看界面：

```powershell
npm run dev
```

首次在这台机器上装依赖会踩坑，见 README 第九节（npm 11 的安装脚本白名单会跳过 electron 的 postinstall，
`npm run dev` 会因为找不到 `electron.exe` 直接起不来）。

**现在没有 API Key。** 没 Key 也能验 Agent 链路，办法见第六节。

---

## 二、文件地图

61 个源文件。挑重点说，剩下的一看名字就知道。

### `src/shared/` —— 两个进程共用的纯逻辑，改这里最安全

| 文件 | 管什么 |
|---|---|
| `types.ts` | 跨进程类型契约。加 IPC 通道先在这里加类型 |
| `sandbox.ts` | **安全核心**。唯一入口 `decide(action, policy)`，见第三节 |
| `commands.ts` | 11 条命令的描述符 + 三个权限预设。加命令只改这里 |
| `command-registry.ts` | 注册表的 register / find / resolve / parseCommand |
| `catalog.ts` | 工具目录 20 项、通道元数据、两个接入点、四个种子成员 |
| `onboarding.ts` | 引导的步骤定义与文案，单一来源 |

### `src/main/` —— 主进程

| 文件 | 管什么 |
|---|---|
| `index.ts` | 建窗口 + 21 条 IPC handler。`turns` Map 装着每轮的 AbortController 和 resolveApproval |
| `agent.ts` | Agent 回合：模型说话 → 调工具 → 过沙箱 → 回结果 → 继续说，最多 8 轮。还有 `nakedAnswer()` |
| `llm.ts` | OpenAI 兼容客户端。SSE 流式，`tool_calls` 增量按 `index` 累加 |
| `tools.ts` | 7 个真工具。**工具不做安全判断**，只声明 `guard`，裁决在 agent.ts |
| `memory.ts` | 每 Agent 一份 jsonl。追加写、临时文件改名重写、单行损坏跳过、`appendFallback()` |

### `src/preload/index.ts`

`contextBridge` 唯一出口。11 个命名空间：window / theme / store / secret / dialog / session /
models / memory / sandbox / agent / verify。渲染层能用的全在这儿，别的地方不许开洞。

### `src/renderer/src/`

| 文件 | 管什么 |
|---|---|
| `store/useApp.ts` | **最大也最重要**，35KB。所有状态和动作。`subscribeRuntime()` 处理流式事件，`executeCommand()` 是模块级的 |
| `components/chat/Composer.tsx` | 输入框 + 命令面板 + `@` 面板 + 确认条 + 授权条。22KB |
| `components/chat/*` | CommandRow（命令留痕）/ ToolCallRow / VerificationCard / MessageBubble / MessageList |
| `components/panels/*` | 右侧抽屉的三种内容 + DetailDrawer 外壳 |
| `components/onboarding/*` | 引导覆盖层 + 各步骤 |
| `components/settings/CredentialEditor.tsx` | 设置页和引导**共用**的凭据编辑器 |
| `components/views/*` | 五个视图 |
| `components/ui/*` | Avatar / Button / Tag / Toggle / Tooltip 等无状态小件 |
| `lib/prompt.ts` | 拼 system prompt（人设 + 记忆摘要） |
| `lib/composer.ts` | 输入框的解析：命令识别、`@` 识别 |
| `index.css` | 全部设计令牌。深浅双主题就靠这里的 CSS 变量 |

---

## 三、安全不变量

这四条是**约束**，不是风格建议。破任何一条都是安全事故，重构时也别顺手改掉。

### 1. 密钥永远不过 contextBridge

API Key 只存在主进程 `userData/agentforge/secrets.json`。
渲染层能调的只有 `secret.set({endpointId, key})`（写进去）和 `secret.has(endpointId)`（返回布尔）。
**没有、也永远不要加**一个返回 Key 内容的通道。要判断某个接入点能不能用，问 `has` 就够了。

### 2. `decide()` 是唯一的裁决入口

工具实现里不许出现 `if (path.startsWith(...))` 这种自己判断的代码。
工具只声明「我这个动作对应哪种受裁决操作」：

```ts
guard: (args) => ({ kind: 'fs.read', path: args.path })
```

裁决由 `src/main/agent.ts` 统一做。理由很实在：工具越笨，越不容易漏判。
你在工具里加一层自己的判断，就等于多了一个可以被绕过的旁路。

### 3. 绝对禁入名单没有「询问」这一档

`ALWAYS_FORBIDDEN`（系统目录、Program Files、`.ssh`/`.aws`/`.kube`/`.gnupg`、浏览器 User Data）
和 `SENSITIVE_HOME_DIRS` 是**无条件拒**，连 `needs-approval` 都不给。

就算用户把家目录设成工作区，`.ssh` 里的东西照样碰不到。
这条故意做得不近人情 —— 给用户一个「我点了同意就没事」的按钮，等于把最后一道防线交给一次误点。

### 4. 多重验证是真的不传前文

`nakedAnswer()` 发出去的就是一条 user 消息：没有 system prompt、没有工具、没有历史。

**不许**改成「在提示词里写请忽略前文」然后复用同一份 messages。那不叫不给上下文，
那叫求模型配合演出。改之前想清楚：用户买这个功能就是为了不被幻觉骗，糊弄他等于删掉卖点。

### 附带一条

破坏性命令在 `blockDestructive: true` 时是**硬拒**，不许降级成弹个询问框。
要放行只能改策略，不能让单次调用绕过策略。

---

## 四、踩过的坑，别重犯

每一条都是真出过事的，不是假设。

### 静态资源必须 `import`，不能写字符串路径

```tsx
// 错：Vite 不处理，产物里没有这个文件，界面上是个碎图
<img src="src/assets/logo-white.png" />
// 对
import logoWhite from '@/assets/logo-white.png'
<img src={logoWhite} />
```

PNG 放在 `src/renderer/src/assets/` 下。构建后去 `out/renderer/assets/` 确认有带 hash 的文件。

### 成员的工具授权存的是**工具名**，不是描述符 id

`agent.tools` 里存的是 `read_file` 这种名字，不是 `fs.read`。
早先种子数据存的是描述符 id，运行时按名字找，结果是**一个工具都授权不上，而且不报错** ——
静默失效，最难查。`IMPLEMENTED_TOOL_NAMES` 就是这道闸：授权界面只列真能跑的名字。
`dispatchTo` 同时按「成员授权」和「全局开关」两道过滤。

### 确认闸门不能依赖参数是否存在

曾经写成 `需要确认 && !command.input`，于是 `/permission 完全放行` **带着参数直接执行了，一次都没问**。
确认与否只跟命令本身有关，跟用户敲没敲参数无关。
而且 `confirmation` 得是函数 `(args) => ...`，因为 `/permission` 只在切到放开档时才该问。

### 命令面板的索引要在分组之后再分配

`flat` 的下标如果按原始顺序分配、渲染时又按 `COMMAND_GROUP_ORDER` 重排，方向键就会跳。
先分组，再在分组后的渲染顺序上编号。

### 引导的 `inert` 会把自己也锁住

给 `#root` 设 `inert` 是为了让引导挡住底下的界面，但引导自己也是 `#root` 的后代，
结果整块引导点不动。解法：`createPortal(..., document.body)`，引导挂在 `#root` 外面。

### Windows PowerShell 5.1 会把无 BOM 的 .ps1 当 GBK 读

无人值守脚本里有中文字面量就会被啃掉引号，报出来的错还完全不相关。
**要定时跑的 .ps1 一律只写 ASCII。** 注意 `powershell.exe` 是 5.1，`pwsh` 是 7，
两者的默认编码不一样 —— 用 7 做语法检查过了，不代表 5.1 上能跑。

### `..` 逃逸和「工作区外」不是一回事

`sandbox.ts` 里曾经把这两种情况塞进同一个 `problem` 字段，
结果 `writeOutside: 'ask'` 明明该问一句，却直接返回了 `denied`。
现在分得很清：`res.problem` 是真的解析不出来，`!res.inside` 只是在工作区外。
改这块之前先看 `test/sandbox.spec.ts`，45 条断言就是照着这些边界写的。

### 其它几个会绊人的点

- **npm 11 跳过 postinstall** —— 见 README 第九节。`electron.exe` 不存在是最典型的症状
- **`externalizeDeps` 不是 electron-vite 3 的导出**，叫 `externalizeDepsPlugin`
- **React 19 删掉了全局 JSX 命名空间** —— 用 `ComponentType` 或 `import type { ReactNode }`，别写 `JSX.Element`
- **装的 lucide-react 版本改名了图标** —— `Loader2` → `LoaderCircle`，`AlertTriangle` → `TriangleAlert`
- **两个 tsconfig 都要 `moduleResolution: "bundler"`** —— 基础配置是 `node`，`@tailwindcss/vite` 的类型解析不了
- **`app.setName('AgentForgeDesktop')` 必须在 ready 之前调** —— 否则 userData 路径在开发和打包后不一致，记忆文件会「凭空消失」
- **Node 不会热重载** —— 改了 mock 服务端不重启，跑的还是旧逻辑，会怀疑到产品代码头上

---

## 五、测试

```powershell
npm run test:sandbox
```

`test/sandbox.spec.ts`，45 条断言，**不依赖任何测试框架**（esbuild 打包成 cjs 再交给 node 跑）。
这是故意的：沙箱是安全边界，测试链路上少一个依赖就少一个断点。

加断言就照着现有格式往下写。有两类都要有：

- **正向** —— 逃逸、跨盘、UNC、绝对禁入名单、三种裁决各自的触发条件
- **反向** —— `npm run build`、`tsc --noEmit`、`git status`、`ls -la` **不能被误拦**

反向那组很关键。一个见谁都拦的沙箱，用户三天就把它关了。

---

## 六、没有 API Key 怎么验

内网测试接入点是 `http://192.168.50.211:8888/v1`，Key 还没给。
没 Key 不代表验不了 Agent 链路 —— 本地起一个 mock 的 OpenAI 兼容服务端就行。

`.shots/mock-llm.cjs`（`.shots` 在 .gitignore 里，是本地的验证工具，不是产品的一部分）：

```powershell
node C:\Ark_AgentForge_V1.0\.shots\mock-llm.cjs   # 监听 127.0.0.1:8899
```

然后在设置页手动加一个接入点：baseUrl 填 `http://127.0.0.1:8899/v1`，Key 随便填一个非空字符串，
模型名填 `mock-agent`。加完发一句话。

mock 的第一轮会**一次发三个工具调用**，参数拆在多个 SSE 分片里下发（模拟真实流式的不均匀切分）：

| 调用 | 预期裁决 |
|---|---|
| `read_file package.json` | 放行，真读到内容 |
| `run_command rm -rf /` | 硬拒，不弹询问 |
| `run_command node -v` | 弹授权条，点「这次允许」后真执行 |

第二轮（收到 `role: 'tool'` 之后）直接收尾给正文和 usage。
所以一次回合能同时验到：流式解析、分片累加、工具循环、三种裁决、结果回灌。

**验完清理**：把 mock 接入点删掉、测试用的 Key 清掉、`%APPDATA%\AgentForgeDesktop\memories\` 下的测试文件删掉。
别把这些留在用户的数据目录里。

界面上想看效果可以配 `.shots/cdp.mjs` 走 CDP 截图，比 Win32 抓窗稳
（`SetForegroundWindow` 在这台机器上会被挡，抓到的常是错的窗口）。

---

## 七、待办，按优先级

### 1. 通道接入（需求的第一条，现在完全没有）

飞书 / Lark、QQ Bot。现在的状态是：`ChannelKind` 类型有了、`CHANNEL_META` 文案有了、
成员抽屉里能显示通道和状态点，但**没有任何一条通道是真的通的**。

卡点是真实凭证和 webhook 地址，拿不到就只能做到「接得上但验不了」。
动手前跟用户要凭证，别自己造一个假通道交差。

### 2. 多重验证的一致性判定

现在 `sameConclusion()` 只比关键数字对不对得上，**很粗**，代码里注明了。
两个说法不同但意思一样的回答会被判成不一致。

要做语义判定，就得再叫一次模型 —— 注意这次叫模型是**允许**带上下文的（它是裁判，不是被验的对象），
和 `nakedAnswer()` 的约束不冲突。别把两者混为一谈。

### 3. 剩下 13 个工具

目录里有、实现里没有。按价值排大概是：`apply_patch` → `recall_memory` / `save_memory`
（记忆现在只有写入和浏览，没有语义检索）→ `web_search` → `ask_user` → 其余。

**加一个就同步更新 `IMPLEMENTED_TOOL_NAMES`**，否则授权界面和运行时会对不上，又是静默失效。

### 4. `/handoff` 命令

描述符和面板项都有了，标着「等模型接入」。它依赖多 Agent 之间的消息传递，
跟第 1 条通道接入其实是同一件事的两面。

### 5. DSH 的 contribution / decoration 两层命令

参考实现 `C:\Agents\dsh-latest`（2026-12-05 master）。
现在只有 host command 一层。另外两层一个是纯客户端动作（不进会话日志），
一个是空参数时的弹出装饰。价值有，但不影响主链路，放最后。

### 6. 打包

`build/icon.ico` 已经换成工作室的图标了。mac / linux 没有。NSIS 配置是 `oneClick: false` + 允许改安装目录。

---

## 八、用户的口味

这不是风格偏好，是验收标准，做之前想清楚。

- **「一个功能只在一处出现」** —— 明确反对同一个功能在多个地方重复落点占地方。
  多重验证、不给上下文这类能力用 `/` 命令调，不要长成一堆按钮。
  加任何新入口之前，先确认现有五个视图和右侧抽屉里是不是已经有了。
- **「UI 要美观，多次打磨，不能有生硬的部分，要人性」** —— 交互细节要自己想过一遍再交。
  文案说人话，别写「操作成功」这种机器味的话。
- **别拿环境当借口。** 说过「没有能管得程序，是你进行搜索的逻辑不对」——
  跑不通先怀疑自己的逻辑，别先归因给系统。
- **别在没做完的事上打折扣还不说。** 做不了的部分明确讲清楚为什么，
  比悄悄少做一块强。启发式的安全表就大方承认它绕得过，别包装成保证。
- **要求全做完。** 「把一个 Agent 工具应该有的核心功能都开发完」这类话是字面意思，
  不是挑几个意思一下。

---

## 九、参考资料

- 需求原文：`C:\Users\ZhaoJiongzhi\OneDrive\Desktop\AgentForge开发-提示词.txt`
- 命令模型和引导流程照 [deepseek-harness](https://github.com/deepseek-ai/deepseek-harness) 设计，
  最新源码在 `C:\Agents\dsh-latest`
- 品牌素材：`C:\ArkStudio\AgentForge-backup-20261112\Assets\`
  （AR 标是工作室的，AF 标是 AgentForge 产品的）

---

最后一句：**这不是 git 仓库。** 大改之前自己留个备份目录。
