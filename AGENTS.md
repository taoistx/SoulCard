# 项目协作指引

这是一个纯前端卡牌战斗 Demo，外层是轻量 RPG / CRPG Vertical Slice。核心循环为地图探索 → 地点或 NPC 交互 → 行动或战斗 → 返回世界 → 长休推进一天 → 继续探索。

## 当前项目状态

- 当前测试地图有 4 个节点和 3 条有向揭示边。新局从初始泥滩开始，按 E 读取 `npc-dialogues/beginPoint.json`。泥滩揭示岸台营地，初次到达营地进入 3D 场景并揭示两个战斗节点。场上没有敌对单位时，点击艾迪读取 `npc-dialogues/eddie.json`。回访营地后按 E 进场。前往腐叶路口进入战斗，前往「粪怪群 · 群战测试」直接对战 6 只群体粪怪。路线以 `world-map.js`、`world-events.js` 和运行时加载的清单为准。
- 新局从第 1 天开始，完整身体最大 HP 为 66，每天 6 点体力。首次探索消耗 1 点体力，回访免除首次探索费用，部分地点另有通行伤害。只有长休换日，同时恢复 HP、体力，清空卡牌透支，并结算人物日程和临时状态。第 5 天再长休触发期限结局。世界状态保存在本局内存，重开会清空。
- 新局背包为空，所有装备槽均为空。旧切片的卡槽行动、人物和对话数据可供编辑，涉及完整路线的浏览器回归需要原地图配置。
- 战斗由独立模块执行，包含单体与群体遭遇，并以本地 Three.js 呈现 3D 战斗场景。牌组中的卡牌按实体副本记录透支，战斗结束后按副本 ID 回写剩余透支。
- 内容与路线预算见 [沿沉积山抵达教堂 · 节点报告](Docs/沿沉积山抵达教堂_节点报告.md) 和 [实施与验收](Docs/沿沉积山抵达教堂_实施与验收.md)。

## 开发边界

- 把现有卡牌战斗视为独立模块。除接入所需的小接口外，不重构战斗规则。
- 战斗 3D 场景新增单位时，默认使用朝向镜头的面片和透明 WebP 贴图。贴图放在 `assets/battle-units/`，在 `.gitignore` 放行资源文件，并在 `battle-stage.js` 的 `UNIT_ART` 按角色 ID 登记。沿用现有的透明像素点击检测，只有明确需要立体表现时才制作三维模型。
- 沿用现有节点图、事件集和具名动作。不提前建设通用任务图、通用事件框架、规则引擎、程序生成地图或完整经济系统。
- 不引入 XP、等级，以及「每次胜利固定三选一卡」。
- 天数只由长休推进。移动、对话、地点交互和战斗不推进天数。长休是地图 HUD 的常驻操作，不依赖营地。
- 献祭不依赖祭坛。World 层默认给 NPC 对话加献祭入口。艾迪的对话选项完全由 JSON 提供。完整身体必须保持为有效 Build，献祭必须有代价。
- 物品保持最小支持，覆盖获得、查看、持有判断、使用和明确槽位装备。单手装备须能选择左手或右手，双手装备占据左右手。所有装备槽均应支持卸下。

## 节点地图基础逻辑保护条款

- 节点地图的揭示逻辑与基础通行机制属于受保护的基础逻辑。除非用户特别声明允许变更，后续业务开发应沿用现有机制，不得擅自改变。
- 已探索的父节点单向揭示子节点，每条入边独立检查自身的可选 `revealFlag`。任一入边满足条件即可揭示子节点，其他未满足条件的隐藏连线仍不可见，在迷雾中也不提供邻接视野。不得让子节点反向揭示父节点、改为双向揭示或绕过条件。起点和已探索节点始终视为已揭示。
- 玩家可直接到达任意已揭示节点。不得以邻接、父子连接、路径或事件完成状态限制其可达性。通行消耗可按业务需要调整，仍须保持上述机制。
- 当前位置带有 `fog: true` 时，地图只显示当前位置及已揭示的直接父、子节点，连线只显示两端均可见的边。迷雾仅过滤显示，揭示状态和可达性沿用同一套规则。

## 本地入口

- 在项目根目录双击 [启动编辑器.cmd](启动编辑器.cmd) 打开项目导航页 `http://127.0.0.1:8765/editors.html`。游戏、编辑器和战斗测试器均可从导航页在新标签页打开。[启动Demo.cmd](启动Demo.cmd) 可直达游戏 `http://127.0.0.1:8765/index.html`，子目录内原有的启动脚本可直达对应编辑器。
- Demo 和编辑器共用同一个 Python 3.10+ 本地服务，默认监听 `127.0.0.1:8765`。同一项目目录在同一端口反复启动会复用服务。需要停止时，在启动服务的窗口按 Ctrl+C 或关闭窗口。
- 从终端可运行 `python demo-server.py --page editors`，或用 `--page demo` 直达游戏。`--no-open` 只启动服务。`--port 端口号` 可指定其他端口，浏览器地址以终端输出为准。
- 从旧版临时端口迁移时，先在原剧情编辑器标签页保存未保存的草稿，再打开新入口。浏览器会话草稿按地址和标签页隔离。

## 编辑器索引

| 编辑器 | 页面入口与职责 | 结构与维护约定 |
| --- | --- | --- |
| 地图节点 | `/node-editor/index.html` 编辑地图布局、揭示边及节点引用，保存到 `world-map.js`。 | [地图节点编辑器](node-editor/编辑器结构与约定.md#地图节点编辑器) |
| 事件集 | `/node-editor/events.html` 编辑地点事件入口、条件与权重，保存到 `world-events.js`。 | [事件集编辑器](node-editor/编辑器结构与约定.md#事件集编辑器) |
| 战斗场景 | `/battle-scene-editor/index.html` 在 3D 中摆放角色、配置受击反应与对话，保存到 `battle-scenes/scenes.json`。节点通过 `battleSceneId` 引用。 | [节点引用约定](node-editor/编辑器结构与约定.md#地图节点编辑器) |
| 战斗测试器 | `/card-tester/index.html` 选择起手、装备、对手和初始条件，通过独立页面实例启动实战。配置保存在当前标签页内存。 | `card-tester/tester.js` 定义试牌预设，可选加载 `deck-config.js` 的默认卡组，通过 `BattleBridge.startBattle` 启动。 |
| 剧情 | `/npc-editor/index.html` 用节点图、文本和状态沙盒编辑 NPC 与世界对话，可写回配置目录。 | [剧情编辑器](npc-editor/编辑器结构与约定.md) |

- 新增编辑器时，在 [editors.html](editors.html) 添加导航链接，并在本表登记页面路径、职责和配置写入位置。需要读写接口时，将路由接入 [project_server.py](project_server.py) 的项目服务，页面使用同源相对地址，沿用相关数据的校验和写回约定。

### 编辑器数据改动前确认

- 任务涉及新增、修改或删除现有编辑器可维护的项目数据时，先说明涉及的编辑器和拟改内容，并请用户选择由其在编辑器内操作，还是授权 Agent 直接修改数据文件。用户已明确指定本次改动方式时，按其指示执行。
- 等待选择期间，Agent 可以检查现有数据并梳理改法，须等用户确认后再写入相关数据。用户选择自行编辑时，提供编辑器入口和需要调整的具体内容，等用户保存后再进行依赖这些数据的接入或验证。

## 维护位置

| 范围 | 主要文件与职责 |
| --- | --- |
| 界面 | `index.html` 管理结构与脚本加载，`styles.css` 管理游戏界面样式。 |
| 本地项目服务 | `demo-server.py` 是命令入口，`project_server.py` 提供静态页面、地图、事件集和战斗场景接口，并接入 `dialogue_editor_server.py` 的剧情文件读写和动态清单。 |
| 地图和事件集 | `world-map.js` 保存节点、揭示边和地图布局，`world-events.js` 保存事件集及其入口，`node-editor/` 提供编辑页面。 |
| 世界流程 | `world.js` 管理 World State、地图移动、背包、装备、献祭、长休、NPC 交互和战斗桥接，`world-v06.js` 管理当前切片的地点行为、通行代价、人物日程与结局，`world-shop.js` 管理艾迪商店交互。 |
| 对话运行与接入 | `npc-dialogues.js` 提供共享校验、条件求值与运行时解释。NPC 与世界对话分别由 `npc-dialogue-loader.js`、`world-dialogue-loader.js` 按各自清单加载，世界具名动作通过 `world-dialogue-catalog.js` 和 `world-dialogue-bridge.js` 接入。 |
| 战斗 | `game.js` 提供 `BattleBridge`，`deck-config.js` 管理卡牌和牌组，`card-instances.js` 管理副本与透支，`group-combat.js` 管理群体战斗，`battle-stage.js` 管理场景。战斗角色由 `battle-data-loader.js` 按 `battle-data/manifest.json` 加载。 |

## 内容接入约定

- World 只能通过 `BattleBridge.startBattle(enemyId, context)` 请求战斗，并处理 `Win / Lose / Escape`。World 与 NPC 代码不得直接修改战斗内部对象。简单世界后果使用 `getFlag(key)` 和 `setFlag(key, value)`。
- 修改 NPC 时编辑其在 `npc-dialogues/` 下的独立 JSON。项目服务依据目录中的对话文件生成清单，绑定引用使用文件内的 `id`。涉及战斗的角色须在 `battle-data/` 提供已登记的配置。
- 地点、行动结果和结局使用 `kind: "world"`，项目服务会索引 `npc-dialogues/` 和 `world-dialogues/` 中的世界对话。常用 ID 前缀为 `site_`、`event_`、`ending_`。新增对话通过事件集或 World 调用点接入。
- 对话以 `start.default` 和 `start.rules` 选择入口，选项的 `next` 指向本树节点。旧配置在节点内声明 `options`，也可用顶层 `optionLists` 与节点的 `optionList` 引用共享选项组。每份 JSON 使用其中一种结构。Flag 与物品变化使用通用 `effects`，特殊行为引用明确登记的具名动作。
- 剧情编辑器写回项目目录后，刷新游戏或事件集编辑器会重建对话清单。修改对话 ID 或入口节点 ID 后，需同步更新外部引用。目录级中文 Flag 映射见该目录的 `flag-mappings.json`。字段细则见 [对话树 JSON 结构说明](npc-editor/对话树JSON结构说明.md)。

## 修改原则

- 先检查工作区状态，保留用户已有和无关改动。
- 优先做局部、可读的数据和函数，不为少量内容制造抽象层。
- 新增 World Flag、物品、对话和具名动作时使用清晰稳定的英文 ID。
- UI 文案和规则提示应与实际实现一致。
- 除非用户明确要求，不新增构建工具、框架或外部依赖。

## 最低验证

修改后至少运行以下检查。若改动其他脚本，补跑对应的语法检查与回归。

```powershell
node --check game.js
node --check world.js
node --check npc-dialogues.js
node --check npc-dialogue-loader.js
node --check npc-editor/editor.js
Get-ChildItem -Path npc-dialogues,world-dialogues,battle-data -Recurse -Filter *.json |
  ForEach-Object { Get-Content -LiteralPath $_.FullName -Raw -Encoding UTF8 | ConvertFrom-Json -ErrorAction Stop | Out-Null }
git diff --check
```

逻辑回归可运行 `node --test tests/*.test.cjs`。涉及 UI 或流程时，再通过本地服务验证地图移动、NPC 分支、长休、装备和战斗返回。现有浏览器回归见 `tests/*-flow.cjs`，例如 `sediment-flow.cjs`、`sediment-boundaries-flow.cjs`、`node-fog-flow.cjs`、`battle-card-instances-flow.cjs` 和 `dialogue-folder-flow.cjs`。可以用 `PLAYWRIGHT_MODULE` 指向环境已有的 Playwright。

UI 布局默认只在一个 16:9 视口验收，例如 1280×720，确认改动涉及的界面显示正常即可。用户明确要求其他比例或分辨率时，再补做对应验证。
