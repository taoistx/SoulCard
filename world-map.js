"use strict";

// 由 node-editor 导出。坐标原点位于地图左下角，X 向右、Y 向上。
window.WORLD_MAP_BUNDLE = {
  "schemaVersion": 3,
  "map": {
    "meta": {
      "eyebrow": "沉积山 · 五日期限",
      "title": "初始泥滩 · 战斗测试"
    },
    "startNodeId": "start",
    "nodes": [
      {
        "id": "start",
        "icon": "◇",
        "label": "坠落处",
        "x": 140,
        "y": 95,
        "eventSetId": "startArrival"
      },
      {
        "id": "eddie",
        "icon": "⌂",
        "label": "岸台营地",
        "x": 260,
        "y": 230,
        "eventSetId": "eddieMeeting",
        "siteNpcIds": [
          "eddie"
        ]
      },
      {
        "id": "node",
        "label": "腐叶路口",
        "icon": "◇",
        "x": 420,
        "y": 390,
        "eventSetId": "v06_node",
        "siteNpcIds": [
          "thomas"
        ],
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
      },
      {
        "id": "node2",
        "label": "测试节点",
        "icon": "?",
        "x": 116,
        "y": 377,
        "eventSetId": "eddieMeeting"
      }
    ],
    "edges": [
      {
        "from": "start",
        "to": "eddie"
      },
      {
        "to": "node",
        "from": "eddie"
      },
      {
        "to": "swarm_test",
        "from": "eddie"
      },
      {
        "from": "start",
        "to": "node2"
      }
    ]
  }
};
