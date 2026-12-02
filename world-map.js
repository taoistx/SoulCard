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
        "x": 127,
        "y": 80,
        "eventSetId": "startArrival"
      },
      {
        "id": "eddie",
        "icon": "⌂",
        "label": "岸台营地",
        "x": 267,
        "y": 217,
        "eventSetId": "eddieMeeting",
        "siteNpcIds": [
          "eddie"
        ]
      },
      {
        "id": "crossroads",
        "label": "腐叶路口",
        "icon": "◇",
        "x": 452,
        "y": 553,
        "eventSetId": "v06_node",
        "siteNpcIds": [
          "lucy"
        ],
        "description": "岸路在这里爬上硬堤。左侧断口下是松泥，lucy背贴着断边；一只粪怪正沿堤脊向她逼近。你站在仍完整的堤面上，侧下方的残骸坡能容它落脚。"
      },
      {
        "id": "swarm_test",
        "label": "粪怪群 · 群战测试",
        "icon": "⚔",
        "x": 590,
        "y": 228,
        "eventSetId": "swarmTestEncounter",
        "description": "六只粪怪盘踞在浅滩上。前往后直接进入群战：贴身 1 只、近距 2 只、远距 3 只。"
      },
      {
        "id": "rockySlope",
        "label": "土石坡",
        "icon": "?",
        "x": 275,
        "y": 332,
        "eventSetId": "site_rockySlope"
      },
      {
        "id": "mudflats",
        "label": "泥滩",
        "icon": "?",
        "x": 444,
        "y": 184,
        "eventSetId": "site_mudflats"
      },
      {
        "id": "shadyTrail",
        "label": "阴暗小径",
        "icon": "?",
        "x": 218,
        "y": 520,
        "eventSetId": "site_shadyTrail"
      },
      {
        "id": "humusFields",
        "label": "腐殖原野",
        "icon": "?",
        "x": 404,
        "y": 426,
        "eventSetId": "flat"
      },
      {
        "id": "circularMountainFortress",
        "label": "环形山垒",
        "icon": "?",
        "x": 200,
        "y": 658,
        "eventSetId": "site_circularMountainFortress"
      },
      {
        "id": "caveSanctuary",
        "label": "洞穴庇护所",
        "icon": "?",
        "x": 77,
        "y": 476,
        "eventSetId": "site_caveSanctuary"
      },
      {
        "id": "stoneMountainRoad",
        "label": "瘤石山路",
        "icon": "?",
        "x": 589,
        "y": 591,
        "eventSetId": "site_stoneMountainRoad"
      },
      {
        "id": "passersByBonfire",
        "label": "路人篝火",
        "icon": "?",
        "x": 317,
        "y": 514,
        "eventSetId": "eventSet"
      },
      {
        "id": "samuraiCamp",
        "label": "武士营地",
        "icon": "?",
        "x": 723,
        "y": 579,
        "eventSetId": "eventSet2"
      },
      {
        "id": "stoneBush",
        "label": "石丛",
        "icon": "?",
        "x": 561,
        "y": 451,
        "eventSetId": "swarmTestEncounter"
      }
    ],
    "edges": [
      {
        "from": "start",
        "to": "eddie"
      },
      {
        "from": "eddie",
        "to": "rockySlope"
      },
      {
        "from": "eddie",
        "to": "mudflats"
      },
      {
        "from": "rockySlope",
        "to": "humusFields"
      },
      {
        "from": "humusFields",
        "to": "crossroads"
      },
      {
        "from": "shadyTrail",
        "to": "circularMountainFortress"
      },
      {
        "from": "shadyTrail",
        "to": "caveSanctuary"
      },
      {
        "from": "crossroads",
        "to": "stoneMountainRoad"
      },
      {
        "from": "humusFields",
        "to": "passersByBonfire"
      },
      {
        "from": "passersByBonfire",
        "to": "shadyTrail"
      },
      {
        "from": "stoneMountainRoad",
        "to": "samuraiCamp"
      },
      {
        "from": "humusFields",
        "to": "stoneBush"
      },
      {
        "from": "mudflats",
        "to": "swarm_test"
      },
      {
        "from": "mudflats",
        "to": "humusFields"
      }
    ]
  }
};
