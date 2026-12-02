# 世界对话

通过项目本地服务打开 `npc-editor/index.html`，在设置中选文件所在目录，类型选“世界对话”。可用 `?kind=world&id=beginPoint` 按 ID 打开，或加 `node` 参数定位树内节点。

`world-dialogues/` 顶层放 Obsidian 环境卡和当前编辑文件。`runtime/` 放现有游戏所需的事件入口、状态和结局。两处都会纳入游戏清单。`archive/` 的旧文件仅供查阅。

## 编辑与发布到本地游戏

1. 编辑标题、正文、选项、条件、连线和效果；使用状态沙盒预览。
2. 将 JSON 保存到项目的 `npc-dialogues/` 或 `world-dialogues/`，使用 `kind: "world"`。项目服务扫描这两处目录的直属文件及 `world-dialogues/runtime/`，重建 `manifest.json`。同类型、同 ID 的文件以 `npc-dialogues/` 中的文件优先。
3. 刷新事件集编辑器，在对应事件中选择该对话。也可从明确的 World 调用点引用它。

世界对话使用 `kind: "world"`。旧 NPC 文件缺少 `kind` 时仍视为 NPC。编辑器用 `类型:ID` 区分同名对话，草稿按文件夹保存在当前浏览器会话。修改树 ID 或外部入口节点 ID 后，须同步更新对应的事件集或具名 World 调用。

## 对话结构

复用 NPC 的 `schemaVersion / id / name / start / nodes / editor`。

- `start.default` 与 `start.rules` 决定入口；`next` 指向本树节点。
- `entryNodes` 标记可被 World 直接进入的节点，参与可达性检查。
- `visibleWhen` 控制选项显示，`enabledWhen` 控制可用性。条件和文本变体沿用 NPC 的格式。
- `allowClose: false` 禁止直接关闭；可选的 `allowCloseWhen` 允许在条件成立时额外关闭。未配置额外条件时只按 `allowClose` 判断。
- `onEnter` 是明确登记的 World 入口动作，执行后转场，不展示当前正文。带有该字段的节点进入时会执行具名动作。
- `action` 仅引用 `world-dialogue-catalog.js` 中的具名动作。特殊动作的实际资源检查和执行留在 World；JSON 不包含可执行脚本。

地点使用 `site_<地图节点ID>`；旧世界对话 ID 保留。行动结果、重访与后续选择集中在 `event_<事件ID>`；结局使用 `ending_`。

## 沙盒上下文

关联地点提供 `nodeId / nodeLabel`。动态上下文 JSON 可填写 `damage / npcName / npcWhereabouts`，共享变量还包括 `day / dailyStockId / dailyStockName / sacrificedCount`。未知变量会报错。

World 根据实际状态提供只读条件标记；沙盒可在 Flags 中手工设置它们以预览分支：`dialogueDamage`、`dialogueNpcLocationKnown`。

沙盒可选自动入口或任意节点。特殊动作只记日志，不运行战斗、移动或真实资源结算。非 NPC 对话不会获得自动献祭入口，也不要求战斗角色配置。
