"use strict";

// 由事件集编辑器导出。事件集可被任意数量的地图节点复用。
window.WORLD_EVENT_SET_BUNDLE = {
  "schemaVersion": 1,
  "eventSets": {
    "stoneBushVisit": {
      "name": "石丛",
      "entries": [{ "id": "stoneBush", "kind": "scene", "weight": 1, "battleSceneId": "stoneBush" }]
    },
    "swarmTestEncounter": {
      "name": "粪怪群 · 群战测试",
      "entries": [
        {
          "id": "swarm",
          "kind": "battle",
          "enemyId": "dung_swarm",
          "battleSourceId": "swarmTest",
          "weight": 1,
          "cardRewardPool": [
            "cut",
            "chase",
            "sweep",
            "preRead",
            "fleshCurse"
          ]
        }
      ]
    },
    "startArrival": {
      "name": "坠落处",
      "entries": [
        {
          "id": "start",
          "kind": "dialogue",
          "weight": 1,
          "dialogueId": "beginPoint"
        }
      ]
    },
    "eddieMeeting": {
      "name": "渔夫艾迪",
      "entries": [
        {
          "id": "eddieCamp",
          "kind": "scene",
          "weight": 1,
          "battleSceneId": "eddieCamp"
        }
      ]
    },
    "v06_node": {
      "name": "腐叶路口",
      "entries": [
        {
          "id": "site",
          "kind": "dialogue",
          "dialogueId": "site_node",
          "weight": 1
        }
      ]
    },
    "flat": {
      "name": "腐殖原野",
      "entries": [
        {
          "id": "dialogue",
          "kind": "dialogue",
          "dialogueId": "humusFields",
          "weight": 1
        }
      ]
    },
    "site_rockySlope": {
      "name": "土石坡",
      "entries": [
        {
          "id": "dialogue",
          "kind": "dialogue",
          "dialogueId": "site_rockySlope",
          "weight": 1
        }
      ]
    },
    "site_mudflats": {
      "name": "泥滩",
      "entries": [
        {
          "id": "dialogue",
          "kind": "dialogue",
          "dialogueId": "site_mudflats",
          "weight": 1
        }
      ]
    },
    "site_shadyTrail": {
      "name": "阴暗小径",
      "entries": [
        {
          "id": "dialogue",
          "kind": "dialogue",
          "dialogueId": "site_shadyTrail",
          "weight": 1
        }
      ]
    },
    "site_caveSanctuary": {
      "name": "洞穴庇护所",
      "entries": [
        {
          "id": "dialogue",
          "kind": "dialogue",
          "dialogueId": "caveSanctuary",
          "weight": 1
        }
      ]
    },
    "site_circularMountainFortress": {
      "name": "环形山垒",
      "entries": [
        {
          "id": "dialogue",
          "kind": "dialogue",
          "dialogueId": "site_circularMountainFortress",
          "weight": 1
        }
      ]
    },
    "site_stoneMountainRoad": {
      "name": "瘤石山路",
      "entries": [
        {
          "id": "dialogue",
          "kind": "dialogue",
          "dialogueId": "site_stoneMountainRoad",
          "weight": 1
        }
      ]
    },
    "eventSet": {
      "name": "路人篝火",
      "entries": [
        {
          "id": "dialogue",
          "kind": "npc",
          "weight": 1,
          "npcId": "mor_frist"
        }
      ]
    },
    "eventSet2": {
      "name": "刀声营地",
      "entries": [
        {
          "id": "dialogue",
          "kind": "npc",
          "weight": 1,
          "npcId": "genichiro_frist"
        }
      ]
    }
  }
};
