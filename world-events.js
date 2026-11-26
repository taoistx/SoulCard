"use strict";

// 由事件集编辑器导出。事件集可被任意数量的地图节点复用。
window.WORLD_EVENT_SET_BUNDLE = {
  "schemaVersion": 1,
  "eventSets": {
    "swarmTestEncounter": {
      "name": "粪怪群 · 群战测试",
      "entries": [
        {
          "id": "swarm",
          "kind": "battle",
          "enemyId": "dung_swarm",
          "battleSourceId": "swarmTest",
          "weight": 1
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
    }
  }
};
