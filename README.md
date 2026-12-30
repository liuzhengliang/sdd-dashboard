# SDD Dashboard

**在 Orca 的同一块看板里，发起需求、回答 Bot 的问题、查看代码工作树和交付结果。**

SDD 指 Spec-Driven Development（规格驱动开发）。你在看板里说清楚要做什么、核对方案、决定是否继续。FeatureDev 负责派发，七个节点 Bot 负责各自的工作。每条需求有独立动态，可以回看某一次提问、某一轮审查和最后的交付记录。

**v1.8.4** · macOS / Windows · 简体中文 · [图文实操](EXAMPLES.md) · [操作与数据说明](REFERENCE.md) · [更新记录](CHANGELOG.md) · [MIT](LICENSE)

![示例看板中九条需求对应的项目、工作树、当前节点和状态](images/light.png)

本版修复新建需求时找不到看板发件工作区的问题。提交失败时可直接查看诊断日志，核对是否已发给 FeatureDev。

## 三分钟看懂怎么用

以“笔记列表按作者和标签筛选”为例。图中沿用 v1.7.8 的 macOS 界面和模拟数据。阅读示例不触发任务，在你自己的项目里点击提交会向真实 Bot 发送消息。

| 你想做什么 | 在哪里操作 | 接下来会看到什么 |
| --- | --- | --- |
| 提一个新需求 | 点 **新建需求**，填写描述、项目和基准分支 | 看板为 FeatureDev 新开聊天，建项后显示编号 |
| 回答 Bot 的问题 | 点 **待我确认**，打开需求，点 **最新动态** | 可以单选、多选、自填或采用推荐，提交后回到原节点查看决定 |
| 给原需求补一句话 | 在允许回复的动态底部输入补充内容 | 消息发回原聊天，继续跟进同一件事 |
| 看谁在做、做到哪一步 | 点顶部常驻流程条的节点，再点 **详细日志** | 查看节点回执、Worker 状态、公开进度和工具记录 |
| 审核设计或找代码 | 点 **产物** 或 **打开工作树** | 原地查看 Markdown 与 Mermaid 图，或进入对应 Git 工作区 |
| 看返工前后发生了什么 | 在流程条切换轮次，比较 CR 与修订记录 | 前一轮的意见和新一轮的进展分开显示 |
| 接着昨天的工作 | 搜索需求名、分支或工作树，再点 **最新动态** | 找到当前事项、已提交的选择、待办和已关联工作树 |

### 新建需求

在首页按 **⌘ K**（Windows 用 **Ctrl + K**）。例如目标项目选 `notebook`，基准分支填 `main`。点击 **提交需求** 或按 **⌘ Enter**（Windows 用 **Ctrl + Enter**）。接收人固定为 FeatureDev。

> 笔记列表支持按作者和标签筛选。两个条件可以一起用，点击清空后恢复全部笔记，不改变原有可见范围。

![在新建需求窗口填写描述、目标项目和基准分支](images/new.png)

### 在同一页回答和追问

Design 提问“清空筛选后，列表从哪里开始显示？”时，可以点 **采用推荐**，核对“回到第一页”后再点 **提交决定**。想加例外条件，展开 **自填或补充**。出现 **核对决定** 时，检查摘要后再点 **确认并提交**。提交这一组只回答当前问题。

![设计节点待确认，推荐项已填入，等待用户提交](images/dark.png)

开发过程中，底部出现 **回复 FeatureDev…** 时，可以直接补充“清空筛选时保留当前排序”。按 Enter 发送，Shift + Enter 换行。普通追问与待确认卡的提交分开处理。

![在 TDD 进行中查看 Worker 并向 FeatureDev 补充验收点](images/reply.png)

**继续阅读 [完整的八步示例](EXAMPLES.md)**，了解怎么审方案、看日志、处理 CR 退回、隔天接续和核对本地合并。想了解自动关联与清理边界，请看 [操作与数据说明](REFERENCE.md)。

## 诊断日志

**列表加载慢** 时点侧栏底部的脉冲图标，查看 **列表加载耗时**。**节点状态异常** 时打开需求，点右上角的 **诊断**，查看每个节点的判定原因和首条原文。点 **导出 JSON** 可保存本机报告。

看板报告按需求分组，包含编号、名称及可核实的首条消息。可在需求诊断中清除单条记录，或从看板诊断中清除全部日志。清除后原始聊天和已导出文件均保留。

插件在本机自动保存近期查询耗时、状态变化和已关联的新需求首条原文。报告包含真实消息、路径与 ID，仅交给有权限的人。详见 [诊断和离线复盘](DIAGNOSTICS.md)。

## 安装

需要 macOS 或 Windows 桌面版 Orca 1.4.321 或更新版本，以及本机 Git。插件使用 Orca 自带的命令行工具，无需单独安装 Node.js。

### 从解压后的目录安装

下载并解压源码包。终端进入含有 `orca-plugin.json` 的这一层，先执行 `orca plugin validate .` 和 `orca plugin check .`。核对来源、版本与访问权限后，可通过 Orca 的本地文件夹安装功能或 `orca plugin install . --environment local` 安装。遇到权限审批时先核对提示，只安装可信的副本。保留这个目录以便以后从本地更新。

### 从社区目录安装（收录后）

在 Orca 的插件设置搜索 **SDD Dashboard**，核对发布者为 **liuzhengliang**，选择 1.8.4 后安装。也可以在版本标签公开后使用下方的 Git URL。

1. 在 Orca 进入 **设置 → 插件 → 添加插件 → 从 Git URL…**。
2. 粘贴下面的地址，核对发布者为 **liuzhengliang**、版本为 **1.8.4**。阅读权限提示，信任后安装并启用。

   ```text
   https://github.com/liuzhengliang/sdd-dashboard.git#v1.8.4
   ```

3. 打开一个本地工作区，点击底部状态栏的 **SDD Dashboard**。也可以在命令面板搜索 **SDD Dashboard**，或点右侧栏的仪表盘图标。

首次打开完整看板时，插件会创建 `~/.orca/sdd-dashboard/SDD Dashboard.sddboard`。这个文件只用于打开看板，不保存聊天。如果此前安装过同名的本地版，建议先在插件设置中停用旧版。

## 双平台使用与检查

| 平台 | 查找 Orca CLI | 查找 Git | 新建与提交 |
| --- | --- | --- | --- |
| macOS | Orca 应用包的 `Contents/Resources/bin/orca` 或已注册的命令行工具 | 系统 Git、Homebrew 或 PATH | ⌘ K、⌘ Enter |
| Windows | 安装目录的 `resources\bin\orca.exe` 或已注册的命令行工具 | Git for Windows 的 cmd、bin 或 PATH | Ctrl + K、Ctrl + Enter |

- Windows 使用本机盘符路径。支持中文、空格和 Git 返回的正斜杠路径。避免将工作树放在网络共享、映射网络盘或 WSL 目录中。预览图片使用 Markdown 相对路径和正斜杠。
- 找不到 Orca 命令时，在设置 → 通用 → Orca CLI 中注册工具，重启 Orca 后重试。Git 缺失时先安装 Git，再重新检查工作树。对目录、分支、实例或共享关系有疑问时插件会保留工作树。
- 在独立的本地测试工程检查新建表单、项目与分支、工作树关联、.vibe 产物预览及清理预览。真实提交会发送给 FeatureDev。核对清理预览后可以取消。
- macOS 上已验证本机 CLI 和插件加载。Windows 路径、Git 输出和快捷键有自动化用例，仍需在 Windows 桌面版上复核本机 CLI、文件和端到端交互。

## 准备 Bot

插件读取本机已有的 Bot。请自行在 Orca 中创建或导入所需的 Bot。插件不附带团队提示词、项目和账号权限，也不会更改 Bot 配置。

全流程的总控 Bot 名为 **FeatureDev**，它负责把同一事项交给各节点。七个节点按以下顺序显示。

**PRD → Design → TDD → CR → E2E → Knowledge → Merge**

| Bot | 在看板中查看 |
| --- | --- |
| PRD | 需求和验收标准 |
| Design | 方案与用户决策 |
| TDD | 开发和测试记录 |
| CR | 审查结论、退回与后续轮次 |
| E2E | 端到端测试用例 |
| Knowledge | 知识库更新建议 |
| Merge | 本地交付和合并预览 |

每个名称应唯一且大小写一致。看板依赖 Orca 事项和编排消息识别节点。请先配置 FeatureDev 的派发规则，让它为每个需求独立建项，用 `handoff` 交给节点，在需要选择时通过事项的「需要你」发出问题。节点用 `reply` 回复原消息。安装插件不会创建 Bot 或修改灵魂。团队如何生成工作树、选择模型、运行测试、审核和合并，由各 Bot 的配置与项目规范决定。

## 数据与权限

插件以 Orca `trusted-worker` 方式运行，使用本机账户的文件权限。它使用 `workspace:read` 读取项目和工作区，使用 `workspace:write` 打开文件、工作树及发件终端，使用 `storage:own` 保存本机关联和防重复提交记录。通过本机 Orca CLI 读取事项、聊天、Worker 和工作树。提交的消息由所选 Bot 和模型服务处理。不要在问题中填写密钥。

工作树移除可能导致未提交代码、本地文档和被忽略文件丢失。请先备份，再逐项核对。永久删除聊天仍需在 Orca 原生界面完成。详见 [清理说明](REFERENCE.md#删除任务)。

## 开发与自检

本仓库根目录就是插件目录，入口为 `orca-plugin.json` 和 `worker.mjs`。使用 Node.js 22 或更新版本、Git 与 Orca CLI。运行插件本身不要求安装 npm 依赖。

```sh
node --test "test/*.test.mjs"
orca plugin validate .
orca plugin check .
```

可选的浏览器回归测试需要 Playwright 和 Chromium，执行 `node --test "browser-tests/*.mjs"`。可用 `SDD_CHROME` 指定浏览器路径。测试默认使用模拟数据和临时目录。`SDD_REPORT` 可指定本地测试文档，`SDD_SHOTS` 可指定已有截图目录，请只使用示例数据。

作者 [liuzhengliang](https://github.com/liuzhengliang) · [MIT](LICENSE) · [第三方依赖及声明](vendor/NOTICES.txt)
