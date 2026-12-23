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
        "x": 142,
        "y": 84,
        "eventSetId": "startArrival",
        "description": "这是在黑水边一片相对坚硬的台地上的一个棚架，一名老者拉动着用粗麻绳索编织成的网，似乎从黑水里打捞东西。\n\n棚架的周围，各种包裹着粘稠物的打捞品杂乱对放，偶尔发出滋滋的声响。"
      },
      {
        "id": "eddie",
        "icon": "⌂",
        "label": "岸台营地",
        "x": 255,
        "y": 229,
        "eventSetId": "eddieMeeting",
        "siteNpcIds": [
          "eddie"
        ],
        "description": "这是在黑水边一片相对坚硬的台地上的一个棚架，一名老者拉动着用粗麻绳索编织成的网，似乎从黑水里打捞东西。\n\n棚架的周围，各种包裹着粘稠物的打捞品杂乱对放，偶尔发出滋滋的声响。"
      },
      {
        "id": "crossroads",
        "label": "腐叶路口",
        "icon": "◇",
        "x": 467,
        "y": 614,
        "eventSetId": "v06_node",
        "battleSceneId": "lucyCrossroads",
        "siteNpcIds": [
          "lucy"
        ]
      },
      {
        "id": "rockySlope",
        "label": "土石坡",
        "icon": "?",
        "x": 350,
        "y": 302,
        "eventSetId": "site_rockySlope",
        "battleSceneId": "rockySlopeFungi",
        "description": "这是连接近水边和内陆的一段坡地，随着坡度的攀升，泥层逐渐变得更硬实。\n\n远离黑水慢慢从你身后远去，地面出现了各式斑驳的覆盖物。"
      },
      {
        "id": "mudflats2",
        "label": "泥滩1",
        "icon": "?",
        "x": 477,
        "y": 264,
        "eventSetId": "site_mudflats",
        "battleSceneId": "mudflatsShore",
        "description": "一阵阵沉闷的水响搅动着泥泞，腥涩的寒风，从无边的黑水面上吹来。\n\n昏沉的天空下，泥滩沿着水岸一直延伸，泥泞中偶尔冒出难以辨认的物件，上面黏附着白色的丝絮。"
      },
      {
        "id": "shadyTrail1",
        "label": "阴暗小径1",
        "icon": "?",
        "x": 163,
        "y": 528,
        "eventSetId": "site_shadyTrail",
        "description": "这是一条山岩遮挡下的小径。\n\n路两边的岩石被不知名的力量侵蚀出大小不一的孔洞，有些孔洞一眼看不到底，似乎寄宿着什么的生物，又或者能通往某个神秘的地方。"
      },
      {
        "id": "humusFields",
        "label": "腐殖原野",
        "icon": "?",
        "x": 353,
        "y": 498,
        "eventSetId": "flat",
        "battleSceneId": "fallenLeafField",
        "description": "这是群山之间一片相对空旷的阔地，地上铺满层层枯败的有机质，踩上去，每一步都有种粘稠的质感。\n\n螺旋纹的岩石崎岖错落提示着上山的路，而在这旷地四周，时不时传来着陌生的响声。"
      },
      {
        "id": "circularMountainFortress1",
        "label": "环形山垒1",
        "icon": "?",
        "x": 122,
        "y": 752,
        "eventSetId": "site_circularMountainFortress",
        "description": "你来到一面巨大的石壁处。\n这个石壁不同寻常的地方在于，石头上有多凹陷，凹陷上都有着说不出是什么材质的黑色覆盖。"
      },
      {
        "id": "caveSanctuary",
        "label": "洞穴庇护所",
        "icon": "?",
        "x": 77,
        "y": 476,
        "eventSetId": "site_caveSanctuary",
        "description": "从阴暗小径那无数的腐蚀孔洞中的其中一个，经过一阵俯身的攀爬，来到了一个相当阔敞的内部空间。\n\n洞顶的岩石缝隙透着昏暗的天光，侵蚀的岩石结构天然地形成了多个洞室。这是一个理想的天然庇护所。"
      },
      {
        "id": "stoneMountainRoad1",
        "label": "瘤石山路1",
        "icon": "⚔",
        "x": 563,
        "y": 643,
        "eventSetId": "site_stoneMountainRoad",
        "description": "两只怪物正在这路上徘徊",
        "battleSceneId": "scene3"
      },
      {
        "id": "passersByBonfire",
        "label": "路人篝火",
        "icon": "?",
        "x": 242,
        "y": 612,
        "eventSetId": "eventSet",
        "description": "“你好啊，之前没见过你，你是最近才坠入这里的吗？要过来烤烤火，祛一下湿气吗？”在乱石角落处，一个穿着灰色长袍的人坐在用石头砌成的篝火前。\n\n“这里的人都叫我领路人莫尔”"
      },
      {
        "id": "samuraiCamp",
        "label": "武士营地",
        "icon": "?",
        "x": 642,
        "y": 659,
        "eventSetId": "eventSet2",
        "description": "路边菌石遮蔽处，传来磨刀的声音。顺着声音找过去，见到了一个武士，他的营地，和散落在他身边的尸块。\n\n“什么人？”他也发现了你，并警惕地握紧了刀柄。\n"
      },
      {
        "id": "stoneBush",
        "label": "石丛",
        "icon": "?",
        "x": 525,
        "y": 444,
        "eventSetId": "stoneBushVisit",
        "battleSceneId": "stoneBush",
        "siteNpcIds": [
          "lucy"
        ]
      },
      {
        "id": "stoneMountainRoad2",
        "label": "瘤石山路2",
        "icon": "?",
        "x": 483,
        "y": 760,
        "eventSetId": "stoneBushVisit",
        "description": "你隐约听到金属摩擦的声音"
      },
      {
        "id": "stoneMountainRoad3",
        "label": "瘤石山路3",
        "icon": "?",
        "x": 591,
        "y": 835,
        "eventSetId": "stoneBushVisit",
        "description": "似乎有些脚印延伸到另外一则"
      },
      {
        "id": "stoneMountainRoad4",
        "label": "瘤石山路4",
        "icon": "?",
        "x": 628,
        "y": 949,
        "eventSetId": "stoneBushVisit",
        "description": "远处，一群腐殖者正围着一个坠入者，你能听到那个可怜的人似乎还在发出微弱的呻吟。怪物并未注意到你。"
      },
      {
        "id": "turnsOffTheRocks",
        "label": "乱石岔道",
        "icon": "?",
        "x": 661,
        "y": 746,
        "eventSetId": "stoneBushVisit"
      },
      {
        "id": "branchRoad",
        "label": "支路",
        "icon": "?",
        "x": 468,
        "y": 856,
        "eventSetId": "stoneBushVisit",
        "description": "一个有着义肢武器的人，正在和一群腐殖者在战斗。\n旁边散落这几个同样接有义肢的人的尸体。"
      },
      {
        "id": "iwashitaRoad1",
        "label": "岩下道1",
        "icon": "?",
        "x": 393,
        "y": 823,
        "eventSetId": "stoneBushVisit"
      },
      {
        "id": "iwashitaRoad2",
        "label": "岩下道2",
        "icon": "?",
        "x": 308,
        "y": 832,
        "eventSetId": "stoneBushVisit"
      },
      {
        "id": "valley",
        "label": "谷地",
        "icon": "?",
        "x": 324,
        "y": 694,
        "eventSetId": "stoneBushVisit"
      },
      {
        "id": "aNarrowPathThroughAThicketOfStones",
        "label": "石丛狭道",
        "icon": "?",
        "x": 637,
        "y": 523,
        "eventSetId": "stoneBushVisit"
      },
      {
        "id": "shadyTrail2",
        "label": "阴暗小径2",
        "icon": "?",
        "x": 127,
        "y": 660,
        "eventSetId": "site_shadyTrail",
        "description": "这是一条山岩遮挡下的小径。\n\n路两边的岩石被不知名的力量侵蚀出大小不一的孔洞，有些孔洞一眼看不到底，似乎寄宿着什么的生物，又或者能通往某个神秘的地方。"
      },
      {
        "id": "miasmaJungle",
        "label": "瘴雾丛林",
        "icon": "?",
        "x": 492,
        "y": 990,
        "eventSetId": "stoneBushVisit",
        "fog": true
      },
      {
        "id": "mudflats1Copy",
        "label": "泥滩2",
        "icon": "⚔",
        "x": 632,
        "y": 309,
        "eventSetId": "site_mudflats",
        "battleSceneId": "scene1",
        "description": "泥滩上，徘徊一群危险的生物"
      },
      {
        "id": "mudflats3",
        "label": "泥滩3",
        "icon": "?",
        "x": 825,
        "y": 418,
        "eventSetId": "site_mudflats",
        "battleSceneId": "scene2",
        "description": "一阵阵沉闷的水响搅动着泥泞，腥涩的寒风，从无边的黑水面上吹来。\n\n昏沉的天空下，泥滩沿着水岸一直延伸，泥泞中偶尔冒出难以辨认的物件，上面黏附着白色的丝絮。"
      },
      {
        "id": "stoneWall",
        "label": "石壁",
        "icon": "?",
        "x": 840,
        "y": 586,
        "eventSetId": "stoneBushVisit"
      },
      {
        "id": "territorySquare",
        "label": "领地广场",
        "icon": "?",
        "x": 139,
        "y": 861,
        "eventSetId": "stoneBushVisit"
      },
      {
        "id": "circularMountainFortress2",
        "label": "环形山垒2",
        "icon": "?",
        "x": 221,
        "y": 831,
        "eventSetId": "site_circularMountainFortress",
        "description": "你来到一面巨大的石壁处。\n这个石壁不同寻常的地方在于，石头上有多凹陷，凹陷上都有着说不出是什么材质的黑色覆盖。"
      },
      {
        "id": "mudflats4",
        "label": "泥滩4",
        "icon": "?",
        "x": 997,
        "y": 627,
        "eventSetId": "stoneBushVisit"
      },
      {
        "id": "lightlessCave",
        "label": "无光洞穴",
        "icon": "?",
        "x": 758,
        "y": 651,
        "eventSetId": "stoneBushVisit"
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
        "from": "rockySlope",
        "to": "humusFields"
      },
      {
        "from": "humusFields",
        "to": "crossroads"
      },
      {
        "from": "shadyTrail1",
        "to": "caveSanctuary"
      },
      {
        "from": "crossroads",
        "to": "stoneMountainRoad1"
      },
      {
        "from": "humusFields",
        "to": "passersByBonfire"
      },
      {
        "from": "passersByBonfire",
        "to": "shadyTrail1"
      },
      {
        "from": "stoneBush",
        "to": "humusFields"
      },
      {
        "from": "crossroads",
        "to": "stoneBush",
        "revealFlag": "lucyfootstep"
      },
      {
        "from": "stoneMountainRoad1",
        "to": "stoneMountainRoad2"
      },
      {
        "from": "stoneMountainRoad2",
        "to": "stoneMountainRoad3"
      },
      {
        "from": "stoneMountainRoad3",
        "to": "stoneMountainRoad4"
      },
      {
        "from": "stoneMountainRoad2",
        "to": "turnsOffTheRocks"
      },
      {
        "from": "turnsOffTheRocks",
        "to": "samuraiCamp"
      },
      {
        "from": "stoneMountainRoad3",
        "to": "branchRoad"
      },
      {
        "from": "stoneBush",
        "to": "aNarrowPathThroughAThicketOfStones",
        "revealFlag": "climb"
      },
      {
        "from": "valley",
        "to": "iwashitaRoad2"
      },
      {
        "from": "branchRoad",
        "to": "iwashitaRoad1"
      },
      {
        "from": "iwashitaRoad1",
        "to": "iwashitaRoad2"
      },
      {
        "from": "shadyTrail1",
        "to": "shadyTrail2"
      },
      {
        "from": "shadyTrail2",
        "to": "circularMountainFortress1"
      },
      {
        "from": "stoneMountainRoad4",
        "to": "miasmaJungle"
      },
      {
        "from": "humusFields",
        "to": "valley"
      },
      {
        "from": "rockySlope",
        "to": "mudflats2",
        "revealFlag": "mudflatFound"
      },
      {
        "from": "mudflats2",
        "to": "mudflats1Copy"
      },
      {
        "from": "mudflats1Copy",
        "to": "stoneBush"
      },
      {
        "from": "mudflats1Copy",
        "to": "mudflats3"
      },
      {
        "from": "mudflats3",
        "to": "stoneWall"
      },
      {
        "from": "samuraiCamp",
        "to": "aNarrowPathThroughAThicketOfStones"
      },
      {
        "from": "circularMountainFortress1",
        "to": "territorySquare",
        "revealFlag": "openNgate"
      },
      {
        "from": "iwashitaRoad2",
        "to": "circularMountainFortress2"
      },
      {
        "from": "circularMountainFortress2",
        "to": "territorySquare",
        "revealFlag": "openEgate"
      },
      {
        "from": "mudflats3",
        "to": "mudflats4"
      },
      {
        "from": "stoneWall",
        "to": "lightlessCave",
        "revealFlag": "hasLight"
      },
      {
        "from": "mudflats4",
        "to": "stoneWall"
      }
    ]
  }
};
