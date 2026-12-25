# SDD Dashboard

**在 Orca 里，从一条需求找到对应的 Bot、审查记录和 Git 工作树。**

SDD Dashboard is a local task board for Orca on macOS. It connects FeatureDev conversations, workflow stages and Git worktrees. The interface is in Simplified Chinese.

![SDD Dashboard 任务总览，使用示例数据](images/light.png)

## 安装

需要 macOS、Git 和安装在 `/Applications/Orca.app` 的 Orca 1.4.321 或更新版本。插件使用 Orca 自带的命令行工具，无需单独安装 Node.js。

1. 在 Orca 进入 **设置 → 插件 → 添加插件 → 从 Git URL…**。
2. 粘贴下面的地址，核对发布者为 **liuzhengliang**、版本为 **1.3.2**。阅读权限提示，信任后安装并启用。

   ```text
   https://github.com/liuzhengliang/sdd-dashboard.git#v1.3.2
   ```

3. 打开一个本地工作区，点击底部状态栏的 **SDD Dashboard**。也可以在命令面板搜索 **SDD Dashboard**，或点右侧栏的仪表盘图标。

首次打开完整看板时，插件会创建 `~/.orca/sdd-dashboard/SDD Dashboard.sddboard`。这个文件只用于打开看板，不保存聊天。如果此前安装过同名的本地版，建议先在插件设置中停用旧版。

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

每个名称需要唯一且大小写一致。缺失或重名的 Bot 会被跳过。只使用其中一个 Bot 时，可以查看它的独立聊天。完整流程依赖团队自己的编排规则。看板从事项、子聊天标题和评论中识别节点，例如 `FeatureDev: 事项12 · Design · 轮次1`。记录缺失或格式不同会影响显示。

## 日常操作

- **看进度**　选择一个任务，再点流程节点查看摘要、可见回复和事项记录。遇到 CR 退回，可切换轮次查看。历史轮次保留记录，产物预览读取当前工作树的文件。
- **找代码**　点击工作树进入对应工作区，点「产物」查看工作树中 `.vibe/` 顶层的 Markdown 文件。单文件预览上限为 160 KB。
- **发起开发**　选择「新建对话」，指定 Bot、项目和基准分支。发送会通过 Orca 发出真实消息，并按需在看板工作区创建一个独立的发件终端。Bot 可能据此执行操作。需要审批时，请到 Orca 原对话中确认。
- **同步**　看板在前台时每 30 秒刷新，也可以手动刷新。打开弹窗或编辑追问时会暂停自动刷新。最多分析最近 120 个事项的完整节点记录，并读取最多 500 个本机工作区。

![深色模式下的看板，使用示例数据](images/dark.png)

## 权限和数据

插件采用 Orca 的 `trusted-worker` 执行方式。Node.js 工作进程以本机用户的权限运行。安装前请确认来源及代码可信。

- `workspace:read` 读取项目和工作区信息。
- `workspace:write` 在 Orca 中打开工作区、文件并执行相应操作。
- `storage:own` 保存从看板移除的任务标识摘要和时间。

看板通过本机 Orca CLI 读取事项、聊天和工作树，按需读取工作树中的产物。插件自身不收集使用数据。发给 Bot 的内容仍由用户在 Orca 中选择的智能体和服务处理。

**清理工作树前请备份。** 移除工作树可能永久丢失未提交、未跟踪或被 Git 忽略的文件，包括本地文档。请逐项检查清理预览。默认保留本地分支，远程分支不受影响。永久删除聊天需要在 Orca 原生界面确认。关闭聊天会保留历史。

## 开发和验证

在仓库根目录使用 Node.js 22 或更新版本、Git 和 Orca CLI 执行以下命令。

```sh
node --test test/*.test.mjs
orca plugin validate .
orca plugin check .
```

测试使用模拟 Bot、模拟会话和临时 Git 仓库。截图中的任务和仓库均为演示数据。

[MIT](LICENSE) · [liuzhengliang](https://github.com/liuzhengliang)
