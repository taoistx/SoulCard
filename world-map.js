"use strict";

// 地图与事件编辑器共享的数据。
window.WORLD_MAP_BUNDLE = {
  "schemaVersion": 3,
  "map": {
    "meta": {
      "eyebrow": "沉积山 · 五日期限",
      "title": "岸台营地 · 战斗测试"
    },
    "startNodeId": "eddie",
    "nodes": [
      {
        "id": "eddie",
        "icon": "⌂",
        "label": "岸台营地",
        "x": 260,
        "y": 230,
        "eventSetId": "eddieMeeting",
        "siteNpcIds": ["eddie"]
      },
      {
        "id": "node",
        "label": "断堤路口",
        "icon": "◇",
        "x": 420,
        "y": 390,
        "eventSetId": "v06_node",
        "siteNpcIds": ["thomas"],
        "description": "岸路在这里爬上硬堤。左侧断口下是松泥，托马斯背贴着断边；一只粪怪正沿堤脊向她逼近。你站在仍完整的堤面上，侧下方的残骸坡能容它落脚。"
      },
      {
        "id": "swarm_test",
        "label": "粪怪群 · 群战测试",
        "icon": "⚔",
        "x": 520,
        "y": 180,
        "eventSetId": "swarmTestEncounter",
        "description": "六只粪怪盘踞在浅滩上。前往后直接进入群战：贴身 1 只、近距 2 只、远距 3 只。"
      }
    ],
    "edges": [
      {
        "to": "node",
        "from": "eddie"
      },
      {
        "to": "swarm_test",
        "from": "eddie"
      }
    ]
  }
};
