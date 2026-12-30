# dsh-codebuddy-link

将腾讯 CodeBuddy CLI 接入 DeepSeek Harness (DSH) 的 Cordis 插件。参考 [amlyczz/dsh-agy-link](https://github.com/amlyczz/dsh-agy-link) 的 CLI provider 桥接思路，Provider 通过 ACP stdio 原生自主执行，独立委派与后台请求保留 `stream-json` 兼容调用。

## 功能

- **模型提供方与多账户**：在 DSH 中选择 `codebuddy/default`，支持浏览器添加多个账户、固定账户或账户池轮询；同一会话优先绑定同一账户，每账户最多同时执行 1 个调用。仅从未管理账户的安装保留本机 CLI 登录回退；启用账户管理后缺失/失效授权会明确失败，不悄悄换身份。
- **ACP 原生执行（固定）**：Provider 主调用始终通过 ACP stdio 使用 CodeBuddy CLI 原生完整工具完成读写和命令，DSH 接收进度及最终结果；不再提供 bridge/DSH 工具协议解析模式（旧配置中的 `executionMode` 自动迁移，不可降级回旧模式）。
- **独立委派**：`codebuddy_ask` 接收一个独立问题，不自动发送 DSH 历史，默认关闭原生工具。
- `/codebuddy ask <问题>`、`/codebuddy explain <文本>`，以及 `status`、`models`、`runs`、`help` 子命令。
- 主模型与独立委派共享思考强度默认值、进程内 FIFO 并发队列；设置页提供脱敏调用诊断和无进展提醒。
- 文本与思考流、usage、取消、超时、Windows npm 启动器及进程树回收。

## 安装

要求 Node.js **22.18+**，以及支持当前 LlmAdapter API 的 DSH（开发时使用 `@deepseek-ai/dsh-* 0.1.2-rc.1`）。CodeBuddy CLI 需支持 `--acp --acp-transport stdio`（ACP v1，provider 必需）以及独立委派使用的 `--print`、`--output-format stream-json`、`--include-partial-messages`、`--tools` 和 `--no-session-persistence`；本项目在 **2.177.1** 上核验参数和认证失败协议。

### 1. 安装 CodeBuddy CLI

```sh
npm install -g @tencent-ai/codebuddy-code
```

可在普通终端运行 `codebuddy` 完成登录，也可安装插件后在 **设置 → CodeBuddy → 添加账户** 中授权。运行 DSH 的用户必须能找到 CLI；桌面应用 PATH 尚未更新时可显式设置 `codebuddyBin`。本仓库不包含 CodeBuddy 本体。

### 2. 直接从 GitHub 安装（推荐固定版本）

需要本机安装 Git。公开仓库使用 HTTPS，不要求 SSH 密钥。将 `web` 替换成实际使用的 DSH profile：

```sh
dsh plugin --profile web add "git+https://github.com/liubaicai/dsh-codebuddy-link.git#v0.5.1"
```

仓库**包含已构建的 dist**，安装不依赖 TypeScript、开发依赖或安装时构建脚本。CI 会重新构建并检查提交的产物，避免源码与产物不一致。

跟随开发分支（可能包含未发布变化；需要更新时重新执行安装）：

```sh
dsh plugin --profile web add "git+https://github.com/liubaicai/dsh-codebuddy-link.git#main"
```

### 3. 无 Git 安装：使用 Release 包

从 [v0.5.1 发布页](https://github.com/liubaicai/dsh-codebuddy-link/releases/tag/v0.5.1) 下载 `.tgz`，可使用同页 `SHA256SUMS.txt` 核对 SHA-256。进入下载目录后执行：

```powershell
dsh plugin --profile web add .\dsh-codebuddy-link-0.5.1.tgz
```

macOS/Linux 使用 `./dsh-codebuddy-link-0.5.1.tgz`。本地文件请带 `./`、`.\` 或使用绝对路径，不要只给裸文件名。

### 4. 启用与升级

安装后完全退出并重启对应 DSH 实例，在 **设置 → CodeBuddy** 获取模型列表，然后选择 `codebuddy/default` 或已启用模型。`/codebuddy status` 检查配置，但不代表认证已成功。升级时安装新的版本标签/安装包，再重启实例。

GitHub 安装或 Actions 不会读取你的 CodeBuddy 凭据；模型请求只在本机 DSH 调用 CLI 时使用配置的授权。插件凭据与 CLI 登录文件均不应提交到仓库。

## 设置面板与多账户

安装并重启后，在 **设置 → CodeBuddy** 或插件详情页打开同一套单页面板。账户操作立即生效。模型、功能与界面、运行与生态共用底部保存栏，只提交改动过的字段。「撤销更改」会恢复最近读取的设置，保留已经完成的账户操作。

- 账户卡片支持浏览器添加、重命名、启停、重新授权、单账户刷新和删除；积分及模型查询按账户隔离。固定模式明确选择一个账户，账户池为新会话轮询分配，同一会话保持进程内绑定（最多保留 1024 个最近会话，重启清空）。账户失效/移除后新调用可重新选择；已经排队的身份改变会报错，执行中的调用不切换、不重放。
- 进入面板自动刷新账户，再获取模型列表。按名称或 ID 筛选只影响列表显示。点击模型按钮可以启停模型，停用旁路模型时旁路命令恢复跟随默认模型。实际可用性取决于账户权限。
- 「功能与界面」提供旁路命令、会话标题栏徽标、实时思考区和自动跟随设置。徽标显示插件的授权概况，在标题栏挂载和同一页面的设置面板更新时刷新，不能据此判断本次调用使用了哪个账户。
- 「运行与生态」提供权限、Agent、工具策略、外部 MCP、上下文压缩、附加目录和无进展提醒。标题旁的 `?` 说明执行权限。运行记录默认折叠。
- 保存会立即刷新 DSH 模型目录，在会话模型选择器中选择 `codebuddy/<模型ID>`。取消启用的模型即使仍被旧会话选中，也不会继续调用。
- 默认模型用于未显式指定模型的调用（如 `codebuddy_ask`）；不会覆盖会话中明确选择的模型。`default` 特指 CLI 自己的默认模型。
- **候选模型**可多选，编号表示选择顺序；取消后重新选择会排到末尾，悬停标题可查看说明。ACP 主任务因明确的 HTTP 429 中断时，按顺序尝试启用的候选模型，每个模型最多一次，跳过当前模型。默认不选，遇到错误直接结束；候选耗尽也报错结束。切换只影响本次任务，不更改默认模型、会话所选模型或账户。独立委派和标题/压缩等后台 print 调用不使用此设置。
- Provider 固定通过 ACP stdio 原生执行：设置页不再提供执行模式开关。可单独勾选 `--dangerously-skip-permissions`；无论是否勾选，ACP 原生工具都会绕过 DSH 沙箱和逐项确认，仅用于可信任务。
- `dontAsk` / `plan` / `acceptEdits` 对独立委派及未启用权限跳过的 ACP CLI 生效。
- 设置持久化在 `${DSH_HOME}/plugins/dsh-codebuddy-link/settings.json`（默认 `~/.dsh/...`）。设置包含附加目录等主机路径，凭据另存。若文件损坏、包含未知键或配置无效，插件保留原文件，停用模型调用、独立委派和旁路问答，保留面板和状态诊断。请备份并修复该文件或管理员配置后重启 DSH。

### 共享积分（实验性，只读）

[官方定价文档](https://www.codebuddy.cn/docs/ide/Account/pricing) 说明 CodeBuddy 与 WorkBuddy 同一账号积分共享。进入设置面板、完成浏览器授权或点击“刷新账户”时，插件向中国区官方 `https://www.codebuddy.cn/v2/billing/meter/get-user-resource` 发起只读查询；不轮询，不执行签到、购买、token 刷新或登录写回。仅识别的个人积分资源会显示余额，认证失败、格式变化或结果不完整时显示“需要登录 / 暂不可用”，不会用 token usage 估算积分。

**设置页只提供浏览器授权，不再提供 JSON 导入或其 HTTP 端点。** 点击“添加账户”或“重新授权”，再点击“打开浏览器登录”。保持设置面板打开，插件每 2 秒自动检查一次登录结果，授权成功后自动刷新账户和模型列表。也可以手动检查或取消登录，链接约 10 分钟后过期。最多 20 个账户，重复登录同一身份更新原账户，重新授权必须使用同一身份。

凭据由服务端单独保存到 `${DSH_HOME}/plugins/dsh-codebuddy-link/accounts.json`（默认 `~/.dsh/...`），只保存 access token 和用户 ID，不保存 refresh token。状态接口只返回非敏感元数据，不返回凭据或用户 ID，也不写浏览器本地存储。文件是明文秘密，创建时使用 0600 权限；Windows 仍需通过系统 ACL 保护 DSH 用户目录。凭据存储路径及其祖先目录不允许符号链接或 Windows junction；请将 `DSH_HOME` 指向实际目录。不要提交仓库或上传聊天。远程访问必须使用 HTTPS 和主机认证，禁止在公开未认证实例使用。

升级时自动将旧 `credentials.json` 迁移为第一个固定账户，原文件保留备份；存在新账户存储后不再读取旧文件。**删除全部账户仍保持托管状态，拒绝回退 CLI 本地身份。** 存储损坏或运行期间被外部删除也会明确失败。

这些授权**用于中国区积分及模型配置查询，不会发送到国际区接口**。每次启动 CLI 前重新读取选中账户，清除宿主继承的 `CODEBUDDY_AUTH_TOKEN`，仅通过该子进程环境变量注入所选账户的 token（优先于 CLI 自身登录），不写进参数、日志或运行记录。未提供账户 token 时只使用 CLI 本机登录，不继承启动 DSH 的终端身份。确认认证失败时将该账户标记为需要重新授权；不会自动刷新 token、重试当前请求或重放操作。不会提取桌面凭据、解密系统凭据库或改动官方客户端文件。删除账户不撤销官方会话。

从未添加/迁移账户的安装仍保留旧的本机登录及积分文件配置方式 `DSH_CODEBUDDY_CREDENTIALS_FILE`；一旦启用多账户管理便不再回退。该积分文件使用下列结构（全部为占位值）：

```json
{
  "auth": { "accessToken": "<自己的有效个人账户 access token>", "tokenType": "Bearer" },
  "account": { "uid": "<对应的用户 ID>" }
}
```

在启动 DSH 的环境中设置该变量；更改文件后再次点击刷新即可重新读取。access token 过期时需通过官方登录流程更新，插件不使用 refresh token。暂不支持国际区、企业额度、API Key 或加密凭据文件。

**验证限制：该接口不是公开稳定 SDK 契约。** 请求与字段映射参考公开实现中的协议线索并采用独立实现；自动化测试使用模拟响应，不等于真实账户成功验收。当前环境尚未验证有效账户余额，也尚未在正在运行的 DSH 页面完成安装和视觉验收。上线前必须与同一账户的官方用量页核对；无法匹配时请保留未知状态并反馈脱敏后的字段结构，不要提交 token。

## 配置

Cordis 插件名为 `dsh-codebuddy-link`。优先级为 **面板已保存设置 > 插件 config > 环境变量 > 默认值**。账户管理另行持久化。委派 tools、并发、排队超时和 CLI 路径等由管理员配置或默认值控制。

| config | 环境变量 | 默认值 / 说明 |
| --- | --- | --- |
| `enabled` | `DSH_CODEBUDDY_ENABLED` | `true` |
| `codebuddyBin` | `DSH_CODEBUDDY_BIN` | PATH 中的 `codebuddy`；也可为 CLI JS 或 npm 启动器绝对路径 |
| `defaultModel` | `DSH_CODEBUDDY_DEFAULT_MODEL` | `default`；不传 `--model`，由 CLI 决定 |
| `fallbackModels` | 无 | `[]`；按选择顺序保存的具体模型 ID 数组，仅 ACP 主任务明确 HTTP 429 失败时使用，不含 `default` |
| `models` | `DSH_CODEBUDDY_MODELS` | 数组 / 逗号分隔模型 ID；始终包含 `default` |
| `hiddenModels` | `DSH_CODEBUDDY_HIDDEN_MODELS` | 隐藏并禁止调用的模型 ID 数组 / 逗号分隔列表 |
| `workspaceRoot` | `DSH_CODEBUDDY_WORKSPACE_ROOT` | 当前 DSH session 工作目录；ACP 原生执行必需，缺失时拒绝启动 |
| `dangerouslySkipPermissions` | `DSH_CODEBUDDY_DANGEROUSLY_SKIP_PERMISSIONS` | `false`；仅 provider ACP 主调用生效，传入 `--dangerously-skip-permissions`，不影响 `codebuddy_ask` |
| `timeoutMs` | `DSH_CODEBUDDY_TIMEOUT_MS` | `600000`，毫秒。用于 ACP 初始化、创建会话和切换模型的单次协议请求，以及独立委派和后台 print 调用的总执行预算。排队时间单独计算 |
| `reasoningEffort` | `DSH_CODEBUDDY_REASONING_EFFORT` | 默认 `auto`，主模型与独立委派共享。具体档位以各模型的官方目录为准 |
| `maxConcurrency` | `DSH_CODEBUDDY_MAX_CONCURRENCY` | `2`；整数 1–16，当前插件实例内共享并发槽位 |
| `queueTimeoutMs` | `DSH_CODEBUDDY_QUEUE_TIMEOUT_MS` | `600000`；整数 1–2147483647，排队预算 |
| `stallWarnMs` | `DSH_CODEBUDDY_STALL_WARN_MS` | `600000`（10 分钟）。对应设置页「无进展超时（分钟）」，达到阈值时在运行记录中提醒。整数 0–2147483647 毫秒，0 关闭提醒 |
| `contextWindow` | `DSH_CODEBUDDY_CONTEXT_WINDOW` | `128000`，未发现窗口信息模型的回退值 |
| `modelContext` | `DSH_CODEBUDDY_MODEL_CONTEXT` | 每个模型的上下文窗口（模型发现时从 models.dev 获取并保存），如 `{"hy3": 262144}` |
| `maxPromptChars` | `DSH_CODEBUDDY_MAX_PROMPT_CHARS` | `1000000`；超限报错，不静默截断 |
| `askTool` | `DSH_CODEBUDDY_ASK_TOOL` | `true`，注册独立委派工具 |
| `tools` | `DSH_CODEBUDDY_TOOLS` | 空字符串，禁用 CLI 内置工具；**仅影响 `codebuddy_ask`** |
| `permissionMode` | `DSH_CODEBUDDY_MODE` | `dontAsk`；可选 `plan` / `acceptEdits`；影响 `codebuddy_ask` 和未启用权限跳过的 ACP provider |
| `sideEnabled` | — | `true`，允许使用 `ask` 和 `explain` 命令，与 `askTool` 分开控制 |
| `sideModel` | — | 空字符串跟随插件默认模型，也可指定已启用的模型 ID |
| `sideEffort` | — | 空字符串跟随默认推理强度，`auto` 让 CLI 自行决定 |
| `showHeaderBadge` | — | `false`，在支持该扩展的 DSH 会话标题栏显示授权概况 |
| `progressMode` | — | `expanded`，也可选 `collapsed` 或 `hidden` |
| `followProgress` | — | `true`，自动滚动到最新的实时输出 |
| `agent` | — | 空字符串。对应 `--agent`，最多 64 个字符，以英文字母或数字开头，允许点、下划线和连字符 |
| `toolMode` | — | 空字符串。对应 `--tool-mode`，可选 `cli`、`ptc`、`minimal`、`create` |
| `strictMcp` | — | `false`。开启后传入 `--strict-mcp-config`，忽略默认外部 MCP 配置 |
| `autoCompact` | — | 空字符串。对应 `--autocompact`，可填 `"auto"` 或 `"100000"` 至 `"1000000"` 的整数字符串 |
| `addDirs` | — | 空数组。对应 `--add-dir`，最多 16 个主机绝对路径，面板每行一个 |

最后五项仅用于新的 ACP 主任务。默认不传这些参数。参数依据 CodeBuddy CLI 2.185.0 的帮助核对，使用前请确认本机版本支持。**附加目录会扩大主任务可访问的工作区范围**，影响该插件下所有账户。名称对应的 Agent 及目录需在运行 CLI 的主机上可用。

示例（放入对应 Cordis 插件条目）：

```yaml
- name: dsh-codebuddy-link
  config:
    codebuddyBin: 'C:\Users\you\AppData\Roaming\npm\codebuddy.cmd'
    models: [default]
    timeoutMs: 600000
    tools: ''
    permissionMode: dontAsk
```

`models` 是已启用列表；设置页可发现候选并保存选择。发现结果不会自动启用，也不会改变 CLI 登录区域或授予跨区调用权限。不要将其他服务的模型名直接当作 CodeBuddy ID。

旧版本插件曾提供 `executionMode`（`bridge`/`autonomous`）开关与 `DSH_CODEBUDDY_EXECUTION_MODE` 环境变量。该配置已退役：保存的旧值在加载时被丢弃并自动迁移到 ACP，设置接口收到的同名键会被忽略且不再持久化，任何旧值都不能把 provider 降级回 DSH 工具协议。

## 思考强度、调用诊断与排队

**升级到 v0.5.1 后，先打开「设置 → CodeBuddy」获取一次模型列表。** 会话的思考等级、设置页的默认推理强度和旁路推理强度会跟随各自的模型变化。选择具体模型才能看到它支持的档位。`codebuddy/default` 由 CLI 决定实际模型，只提供 `auto`。

插件在获取模型列表时读取 CodeBuddy 官方 `/v3/config` 中的 `reasoning.supportedEfforts`，同时保存官方默认档位 `defaultEffort` 和允许关闭思考的标记 `canDisableThinking`。这些信息随目录刷新并保存在本地，重启后可继续使用。账户池只展示各账户为同一模型共同声明的档位。切换账户或模式、启停或删除账户后，请点击「获取模型列表」重新加载档位。仅有 `reasoning.effort` 或缺少档位列表时，只提供 `auto`。`ultracode` 属于工作流模式，已移出模型档位。

例如，某模型声明 `low / high / max`，选择器就提供这三档和 `auto`。**`auto` 让 CLI 自行决定**，插件省略 `--effort`，并不会关闭思考。旁路命令还可以选择跟随默认推理强度。切换模型后，继承的档位如果不兼容，本次调用按 `auto` 处理。会话或 `codebuddy_ask` 显式指定不支持的档位时会报错，请改选 `auto` 或该模型支持的档位。

设置页“运行记录”和 `/codebuddy runs` 区分请求模型、CLI 返回模型（缺失为未知）、请求思考强度、DSH 声明的上下文预算及来源。**上下文预算不是 CLI 上下文覆盖；服务端实际推理强度未确认。** 仅当 CLI 返回有效的 `total_credits` / `total_cost_usd` 时显示积分/美元费用；缺失为未知，真实 0 保留，不按 token 或价格表推算。

主模型、后台请求和独立委派共享账户调度及全局队列。托管账户先取得每账户槽位（固定 1），再进入全局 FIFO 队列；账户队列和全局队列各最多 64 个等待请求，各自使用排队预算。不同账户可并行，等待同一账户不会阻塞其他账户；队列满、排队超时、执行超时和取消不会自动重试或切换模型。排队取消不启动 CLI，执行取消/超时回收进程树后才释放槽位。队列只在当前插件实例生效，不提供跨 DSH 进程/多实例的全局限流。调高并发数立即唤醒队列，调低不杀死已有进程；思考强度和排队预算修改只影响新调用，已进入某一队列的请求保留该阶段预算。独立委派的宿主总时限为执行预算 + 2 × 排队预算 + 5 秒，最多 2147483647 毫秒；宿主自身更短的截止时间仍可能提前取消。

状态包括排队、启动、等待响应、响应中、完成、失败、取消。正文、思考、工具更新、原生终端增量输出和已确认的候选模型切换都会更新进展时间。达到设置值后，运行记录显示「长时间无进展，仍在等待」。ACP 任务继续运行，直到 CLI 返回结果、用户取消或发生明确错误。修改提醒阈值对运行中的任务立即生效。进入面板时自动查询一次账户，账户可用后自动获取模型列表；手动刷新账户同样按此顺序执行。面板每 2 秒读取本机状态，等待浏览器授权时改为检查登录结果。定时检查不轮询积分或模型列表，也不会覆盖未保存的设置。

设置页运行记录仅存在进程内存，按调用入队顺序只保留最近 5 条记录（不限状态），重启清空；面板在“保存设置”下方显示，新调用在前。旧记录移出历史不会取消调用或改变队列调度。仅保留白名单元数据，不记录提示词、回复、工作目录、原始 CLI 事件、凭据或原始错误文本。模型标识限制长度/字符并拒绝 URL、绝对路径及遍历片段；这不是能识别伪装成合法模型 ID 的任意秘密的检测器。原有 `/codebuddy status` 仍展示管理员配置（含 CLI/工作目录），分享时请自行检查。

## 旁路提问与通俗解释

在 DSH 会话输入框中直接运行以下任意一行，当前会话的模型保持不变。

```text
/codebuddy ask HTTP 429 一般是什么原因？
/codebuddy explain 请求已进入队列，等待账户释放并发槽位。
```

两条命令通过 stdin 发送本次输入，不附带 DSH 对话历史。它们与主任务共用账户调度和队列，运行记录标为 `ask`。插件在临时目录启动 `--print`，关闭内置工具、外部 MCP 和 CLI 会话持久化，权限固定为 `dontAsk`。CLI 仍会继承用户级配置与环境，临时目录不提供系统沙箱。

插件对整个 `/codebuddy` 命令设置 `recordInput: false`。**DSH 会记录命令结果，回答可能复述输入，请勿粘贴密钥或隐私数据。** 旁路选项只控制上述两条命令，独立委派工具 `codebuddy_ask` 仍使用原有配置。

## 工作方式与权限边界

每次主模型调用启动一个新的 CLI 进程，通过 stdin 发送完整、有序的 DSH 对话，不使用 `--resume`，不持久化 CLI session。DSH 历史包含先前工具调用和结果，思考块不回传。这样重试、分叉和压缩后的对话不会与另一套 CLI 会话历史错位。

### ACP 原生执行（provider 固定模式）

支持聊天扩展的 DSH 版本默认展开「CodeBuddy 思考」。可改为默认折叠或隐藏插件预览，从下次主任务开始生效。开启自动跟随时，向上滚动会暂停跟随，回到底部后恢复。最终回答提交后，实时预览退出。上述设置均保留 DSH 原有工作步骤及最终回答。

Provider 主调用不需要任何开关，始终通过 ACP stdio 原生执行。如需进一步跳过 CLI 权限检查，在设置页勾选危险开关并保存，或配置：

```yaml
dangerouslySkipPermissions: true
```

ACP provider 通过 **ACP stdio**（`--acp --acp-transport stdio --tools default`）接入，使用 JSON-RPC `initialize → session/new → session/prompt`，从 `session/update` 获取原生执行事件；不使用 print 文本流作为 provider 传输，也不会失败后自动回退并重复执行任务。保留 CLI 原生系统提示并追加任务上下文，不发送 DSH 工具 schemas 或要求模型手写调用协议。CLI 自行解析、执行原生工具；插件接收进度、最终文本和错误，绝不把 CLI 已执行的操作重新发给 DSH。ACP 的上下文窗口 `usage_update.used/size` 不能当作计费 token；仅识别 CodeBuddy 扩展中明确的逐消息 token 计数和累计请求积分，按消息/请求 ID 去重。没有完整可靠字段时保持未知，不伪造为 0。工具状态、思考及最多 1024 个 UTF-16 单位的正文预览显示在思考/进度区，完整文本在成功完成并清理进程后单独显示；消息 ID 变化不会丢弃此前正文，不以 ID 猜测“最终答案”；即使最终文本像 JSON/DSML 也不再解析为 DSH 调用。标题/压缩等带 `purpose` 的后台请求始终关闭原生工具及权限跳过。每次 DSH 主调用仍使用新 CLI 进程、新 ACP session 和 DSH 历史，不跨调用复用 ACP session/load，避免分叉、重试、压缩时两套历史失配。进程 cwd 与 session/new.cwd 同时绑定会话工作目录。取消时先记录 Windows 子进程身份，再发 session/cancel，以有界等待回收进程树并核对已记录的子进程；无法确认清理成功时报错。CLI 内部逐项工具结果不回传为下一轮历史，重要结论应写入最终回答。

启用权限跳过时只传 `--dangerously-skip-permissions`，不同时传冲突的 `--permission-mode dontAsk`。**CodeBuddy 2.177.1 的帮助明确提示 HIGH/CRITICAL 操作仍可能要求确认**；插件不会另外注入 `CODEBUDDY_IS_SANDBOX=1` 来扩大该授权。ACP 若仍发出 `session/request_permission`：已启用权限跳过时，客户端选择 CLI 自己提供的“允许”选项并继续任务；未启用时返回取消并报错，提示开启权限跳过或在交互式 CodeBuddy 会话中执行。客户端不声明文件/终端代理能力，读写与命令由 CLI 原生执行；未知客户端方法返回 method-not-found。非交互调用如被 CLI 安全策略拦截，会报错而不是伪造成功。工作目录不是隔离边界；此模式允许 CLI 以当前系统用户权限访问文件和运行命令，不经过 DSH 文件沙箱或逐项工具确认。取消/超时可以终止进程，但无法撤销已完成的写入或外部操作。仅用于可信任务。

ACP 完成状态区分任务完成与执行质量：`end_turn` 配合 `SUCCESS`（或缺省 outcome）按正常完成处理；`end_turn + PARTIAL_SUCCESS` 且已有非空正文时保留完整答案，并在正文前显示固定的“部分成功，执行过程中出现错误”提示。这不代表所有工具操作或结论均成功，需核对答案；CLI 曾出现的局部工具错误也可能导致该状态。取消、拒绝、模型/工具失败、未知 outcome、缺少答案的部分成功及进程清理失败仍结束任务；仅明确 HTTP 429 导致未完成且已配置候选模型时，使用下述同会话续接。ACP 明确返回模型用量限制、账户积分/余额不足或请求限流时，错误会区分原因，显示已知 HTTP 状态与恢复时间，并给出对应建议；上游未说明的原因或恢复时间会明确标注未知，不猜测。使用插件专用错误码保留会话错误中的完整安全提示，避免宿主将 `QUOTA` 替换成固定的通用额度通知；不触发该通用通知或默认自动重试。部分成功的错误字段若明确包含配额/限流原因，正文警告也会显示该原因，不再只给含糊提示；正常成功不会因历史错误被改判失败。不直接展示可能包含凭据或私有地址的原始错误文本。

候选模型续接仅在原 CLI 进程和 ACP 会话仍可用时执行 `session/set_model`，收到目标模型确认后，在该会话发送一条继续未完成任务的指令。已提交的原生工具历史保持在 CLI 内，插件不重传原始任务、不重新启动进程、不重放工具；最终正文使用续接后的回答，切换前的草稿只保留在进度区，计费用量按消息 ID 累加。它不是逐 token 的断点恢复，也不能保证未完成工具操作恰好执行一次。CLI 不支持或未确认切换时直接停止。模型切换请求有独立的响应期限。续接后的 ACP 任务与首次执行采用相同的等待和取消行为。认证失败、非 429 错误、已完成回答中的历史 429 不触发候选。每次调用开始时固定候选顺序，执行中修改设置只影响后续调用。

### 独立委派与后台请求（受限 print 模式）

会话标题与压缩等带 `purpose` 的后台请求始终走 `--print --tools "" --permission-mode dontAsk`，不启用 CLI 原生工具。`codebuddy_ask` 同样走 print，默认关闭工具，但遵循管理员单独配置的 `tools` 与权限模式。两者均不注入 DSH 工具调用协议，也不解析结构化工具调用。

旧版 provider 的 **DSH 工具桥接模式**（NDJSON 工具协议、统一回复归一化器及解析失败诊断）已随固定 ACP 模式移除，不再作为 provider 失败面存在。`codebuddy_ask` 默认同样关闭 CLI 工具。如果管理员显式启用 `tools`，CLI 工具会在独立进程中执行，**不受 DSH 文件沙箱约束，也没有逐项 DSH 工具卡片或确认界面**。不要在不可信任务中启用；不要使用该设置绕过 DSH 的权限限制。启用工具时必须能解析到 session 工作目录，或显式配置 `workspaceRoot`。provider 的权限跳过开关不会隐式赋予 `codebuddy_ask` 权限。

CLI 会自行加载其用户配置、工作目录规则等；插件并非隔离运行 CodeBuddy 的沙箱。**原生工具可能读取认证信息**：如果 CLI 未清理派生进程环境，工具命令可以继承 `CODEBUDDY_AUTH_TOKEN`；同一系统用户还可能读取插件及 CLI 的凭据文件。通过环境注入避免了命令行泄露，但不构成工具与凭据之间的隔离。不要让不可信任务在持有真实凭据的用户环境中执行。发送给 CLI 的对话和工具描述将按 CodeBuddy 服务及账户策略处理。

模型发现会额外匿名请求公共注册表 `https://models.dev/api.json`（`credentials: 'omit'`，不携带任何登录、cookie 或 CodeBuddy 凭据）以获取各模型的上下文窗口；请求失败或离线时使用内置快照，不影响模型发现本身。如需完全离线，可在防火墙拦截该域名，窗口将回退到内置快照与 `contextWindow` 配置。

## 验证范围与限制

- 自动化测试覆盖配置、完整历史投影、流结束与错误、NDJSON/Unicode、usage 去重、argv、超时/取消和子进程树回收。
- 使用 CodeBuddy 2.177.1 验证过启动参数；ACP provider 在临时目录使用 `deepseek-v4.1-flash` 经适配器实测通过原生 `Write / Read / Bash`，核对磁盘随机校验值、命令输出、最终结果及真实用量。另以无推理握手核对 `--model minimax-m3.1-flash --effort high` 的会话配置，并实测在原生 Bash 启动时取消返回 AbortError；Windows 回收覆盖父进程先退出后存活的子/孙进程清理。历史成功/失败样本与自动化模拟测试不代表所有账户、模型和 CLI 版本均已在线验收；请按下方步骤完成自己环境中的工具闭环验证。
- 目前仅支持文本，不支持图片、附件自动上传或原生 CodeBuddy 工具回放。
- 旧版 bridge 工具协议的统一回复归一化器（0.3.14）已不再处于 provider 运行路径；其兼容矩阵与安全边界说明见对应历史版本文档。

- CLI 计费/额度以 CodeBuddy 为准；插件转发 token usage，诊断仅显示 CLI 明确返回的积分/费用，不估算费用。
- `/codebuddy status` 只显示配置，不证明登录成功。
- Windows npm shim 会解析到真实 JS 并以 Node 执行，不把用户输入交给 shell。自定义 shell wrapper 不受支持，应指定真实可执行文件或 CLI JS。

## 开发与发布

```sh
npm ci
npm run check
npm test
npm run verify:package
npm pack
```

`npm test` 会构建源码和浏览器入口。`npm pack` 仅验证并打包现有产物，不负责重新编译；修改源码后必须先运行构建/测试，并将 `dist` 与源码一起提交。`prepack` 仅使用 Node 内置模块，不需要开发依赖；即使安装端禁用生命周期脚本，已提交的产物也可以使用。

- **CI**：main 推送和 Pull Request 在 Linux/Windows、Node 22.18/24 上运行类型检查与测试，检查 dist 一致性，并验证禁用脚本的 Git 安装；上传 `.tgz` 作为构建附件。
- **Release**：更新 package.json、lockfile、CHANGELOG 和安装示例，运行完整测试并提交 dist；推送 `v<版本>` 标签会验证标签与版本一致、重跑测试，生成 GitHub Release、`.tgz` 和 `SHA256SUMS.txt`。不要覆盖已有版本标签。
- 不自动发布 npm，不需要 npm token；Release 使用仓库提供的最小范围 `GITHUB_TOKEN`。
- 不提交 `node_modules`、本地日志、诊断脚本、凭据或个人会话。报告问题时只提供脱敏信息。

### 登录后手动验收

1. `codebuddy` 普通终端问答成功。
2. 在 DSH 选择 `codebuddy/default`，发送简单问题，确认收到回复。
3. 要求读取工作目录中的一个测试文件，确认思考/进度区出现 CodeBuddy 原生工具执行记录（如 `[CodeBuddy 执行: Read]`），随后能总结内容。
4. 取消一轮长任务，确认不再输出且无遗留 CLI 子进程。
5. 切换回其他模型，调用 `codebuddy_ask` 验证独立委派。
6. 设置 → CodeBuddy 中获取模型列表并启用账户实际支持的模型，保存并确认会话模型选择器更新；取消启用后旧会话也应拒绝调用该模型。
7. 修改权限模式，确认影响独立委派和未跳过权限检查的 ACP provider；勾选/取消权限跳过开关后发起新调用验证生效，后台请求仍禁用工具。
8. 配置积分凭据文件，点击刷新并与同一账户的官方用量页核对；再使用过期凭据，确认显示认证错误而非 0 积分。

## 开发

```powershell
npm ci
npm run check
npm test
npm run build
npm pack --dry-run
```

源码位于 `src/`，测试位于 `test/`。构建结果位于 `dist/`。`cordis.patch.yml` 提供 DSH bundle 安装入口。MIT 许可证；上游参考及改动说明见 `NOTICE`。
