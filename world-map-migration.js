"use strict";

// 旧版 v3 地图和会话草稿共用这次迁移。只修改内存中的配置，保存由编辑器负责。
function migrateNodeRevealFlags(map) {
  if (!Array.isArray(map?.nodes) || !Array.isArray(map.edges)) return false;
  let migrated = false;
  for (const node of map.nodes) {
    if (node?.revealFlag === undefined) continue;
    for (const edge of map.edges) {
      if (edge && edge.to === node.id && edge.revealFlag === undefined) edge.revealFlag = node.revealFlag;
    }
    delete node.revealFlag;
    migrated = true;
  }
  return migrated;
}
