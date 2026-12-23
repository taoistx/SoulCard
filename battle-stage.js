import * as THREE from "./vendor/three.module.js";
import { addInkForest, bindCameraGestures, makeInkPlane } from "./ink-forest.js";

const UNIT_ART = new Map([
  ["eddie", "eddie"],
  ["lucy", "lucy"],
  ["lucyRemains", "lucy"],
  ["lucyFungus", "thick-fungus"],
  ["lucyFootprints", "lucy-footprints"],
  ["dungling", "dungling"],
  ["dung_swarm", "predatory-insect"],
  ["dung_swarm_8", "predatory-insect"],
  ["dung_swarm_10", "predatory-insect"],
  ["leeFissure", "lee-fissure"],
  ["thickFungus", "thick-fungus"],
  ["whiteFungus", "white-fungus"],
  ["strandedCorpse", "stranded-corpse"],
  ["floatingSatchel", "floating-satchel"],
  ["floatingDebris", "floating-debris"],
  ["rockHoles", "rock-holes"],
  ["blackwater_offshoot", "blackwater-offshoot"],
  ["blade_thug", "blade-thug"],
  ["axe_thug", "axe-thug"],
  ["woodBurl", "wood-burl"],
  ["rottingLeaves", "rotting-leaves"],
  ["freshFlesh", "fresh-flesh"],
]);
const UNIT_HEIGHT = new Map([["whiteFungus", 1.05], ["leeFissure", 3.05], ["strandedCorpse", .92], ["floatingSatchel", .73], ["floatingDebris", .65], ["rockHoles", .95], ["woodBurl", 1.02], ["rottingLeaves", .74], ["lucyFootprints", .86]]);
const SINGLE_ENEMY_HEIGHT = 2.85;
const PLACEHOLDER_ART = "pending";

async function loadUnitArt(name) {
  const image = new Image();
  image.src = new URL(`./assets/battle-units/${name}.webp`, import.meta.url).href;
  await image.decode();
  const texture = new THREE.Texture(image);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  // Raycasting a flat image also hits its transparent corners. Keep a small
  // alpha mask so pointing between a character's limbs can reach the unit behind it.
  const canvas = document.createElement("canvas");
  canvas.height = 256;
  canvas.width = Math.max(1, Math.round(canvas.height * image.width / image.height));
  const ctx = canvas.getContext("2d");
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  texture.userData.hitMask = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return texture;
}

function hitsVisiblePixel(hit) {
  const material = hit.object.material;
  const mask = material.map?.userData.hitMask;
  if (!mask || !hit.uv) return true;
  const x = Math.min(mask.width - 1, Math.max(0, Math.floor(hit.uv.x * mask.width)));
  const y = Math.min(mask.height - 1, Math.max(0, Math.floor((1 - hit.uv.y) * mask.height)));
  return mask.data[(y * mask.width + x) * 4 + 3] >= material.alphaTest * 255;
}

function makeSpriteOutline(sprite, pixelRatio, width = 2.25) {
  const outline = new THREE.Mesh(sprite.geometry, new THREE.ShaderMaterial({
    uniforms: {
      spriteMap: { value: sprite.material.map },
      cutoff: { value: sprite.material.alphaTest },
      thickness: { value: width * pixelRatio },
      outlineColor: { value: new THREE.Color() },
    },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: `
      varying vec2 spriteUv;
      void main() {
        // Leave room for the edge even when the texture is cropped to the silhouette.
        spriteUv = (uv - 0.5) * 1.24 + 0.5;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position.xy * 1.24, position.z, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D spriteMap;
      uniform float cutoff;
      uniform float thickness;
      uniform vec3 outlineColor;
      varying vec2 spriteUv;
      float alphaAt(vec2 point) {
        vec2 edge = min(point, 1.0 - point);
        return step(0.0, min(edge.x, edge.y)) * texture2D(spriteMap, clamp(point, 0.0, 1.0)).a;
      }
      void main() {
        vec2 delta = fwidth(spriteUv) * thickness;
        vec2 diagonal = delta * 0.7071;
        float nearby = max(alphaAt(spriteUv + vec2(delta.x, 0.0)), alphaAt(spriteUv - vec2(delta.x, 0.0)));
        nearby = max(nearby, max(alphaAt(spriteUv + vec2(0.0, delta.y)), alphaAt(spriteUv - vec2(0.0, delta.y))));
        nearby = max(nearby, max(alphaAt(spriteUv + diagonal), alphaAt(spriteUv - diagonal)));
        diagonal.y = -diagonal.y;
        nearby = max(nearby, max(alphaAt(spriteUv + diagonal), alphaAt(spriteUv - diagonal)));
        float edge = smoothstep(cutoff, 0.65, nearby) * (1.0 - smoothstep(cutoff, 0.32, alphaAt(spriteUv)));
        if (edge <= 0.0) discard;
        gl_FragColor = vec4(outlineColor, edge);
        #include <colorspace_fragment>
      }
    `,
  }));
  outline.position.z = -.002;
  sprite.add(outline);
  return outline;
}

function makeShadow(scene, x, z, size) {
  const mesh = new THREE.Mesh(
    new THREE.CircleGeometry(size, 24),
    new THREE.MeshBasicMaterial({ color: 0x050606, transparent: true, opacity: .47, depthWrite: false }),
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.userData.groundShadow = true;
  mesh.position.set(x, .014, z);
  scene.add(mesh);
  return mesh;
}

export async function createBattleStage(container, config, group, participants = [], options = {}) {
  const primaryId = options.actorId || config?.id;
  const anchor = options.position && { ...options.position };
  const artNames = new Set([config, ...participants].filter(Boolean).map((unit) => UNIT_ART.get(unit.combatantId || unit.id)).filter(Boolean));
  if (participants.some((unit) => unit.combatantId === "lucyFungus" && !unit.sceneUnit?.mature)) artNames.add(UNIT_ART.get("lucy"));
  if (participants.some((unit) => unit.combatantId === "floatingDebris")) artNames.add(UNIT_ART.get("blackwater_offshoot"));
  artNames.add(PLACEHOLDER_ART);
  // 投放诱饵时需要立即显示，随场景一起加载。
  artNames.add(UNIT_ART.get("freshFlesh"));
  const art = new Map(await Promise.all([...artNames].map(async (name) => [name, await loadUnitArt(name)])));
  const placeholder = art.get(PLACEHOLDER_ART);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(35, 1, .1, 100);
  const home = new THREE.Vector3(0, 1.48, 7.2);
  camera.position.copy(home);
  const { floor: ground } = await addInkForest(scene, camera);

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: "low-power" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.domElement.setAttribute("aria-hidden", "true");
  container.appendChild(renderer.domElement);
  const geometry = makeInkPlane();
  function makeUnitSprite(map) {
    // 线描贴图用灰度区分材质，只接受场景光。粪怪保留原有的纵向渐变。
    const sprite = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({
      map, vertexColors: map === art.get("dungling") || map === placeholder,
      transparent: true, alphaTest: .07, side: THREE.DoubleSide,
    }));
    // 远排也保留约一像素的外墨线。
    if (map !== placeholder) {
      const contour = makeSpriteOutline(sprite, renderer.getPixelRatio(), 1.1);
      contour.material.uniforms.outlineColor.value.setHex(0x100e0d);
      sprite.userData.contour = contour;
    }
    return sprite;
  }
  const bandLines = [];
  if (group) {
    for (const [z, color] of [[-1.05, 0x595142], [-4.25, 0x4a5142], [-7.55, 0x404c42]]) {
      const line = new THREE.Mesh(
        new THREE.PlaneGeometry(group.units.length >= 10 ? 10.8 : group.units.length >= 8 ? 8.8 : 6.9, .045),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: .55, depthWrite: false }),
      );
      line.rotation.x = -Math.PI / 2;
      line.position.set(anchor?.x || 0, .008, z + (anchor ? anchor.z + 4.25 : 0));
      scene.add(line);
      bandLines.push({ line, z });
    }
  }
  const primaryArt = art.get(UNIT_ART.get(config?.id));
  const texture = primaryArt || placeholder;
  const figures = new Map();
  const initialUnits = group?.units || (config ? [{ id: 0, x: .55, y: 0, z: -3.55, alive: true }] : []);
  function primaryPosition(unit) {
    if (!anchor) return unit;
    return group ? { x: unit.x + anchor.x, z: unit.z + anchor.z + 4.25 } : anchor;
  }
  for (const unit of initialUnits) {
    const { x, z } = primaryPosition(unit);
    const height = group ? 1.48 : SINGLE_ENEMY_HEIGHT;
    const width = height * texture.image.width / texture.image.height;
    const visual = makeUnitSprite(texture);
    visual.scale.set(width, height, 1);
    visual.position.set(x, height / 2, z);
    visual.lookAt(camera.position);
    visual.userData.unitId = unit.id;
    scene.add(visual);
    const shadow = makeShadow(scene, x, z, group ? .53 : .98);
    figures.set(unit.id, {
      mesh: visual, shadow, height, homeX: x, homeZ: z,
      targetX: x, targetZ: z, pinLean: 0, dead: false, deathProgress: 0,
    });
  }

  const participantsOnStage = new Map();
  function addParticipant(actor, index = participantsOnStage.size) {
    const figure = new THREE.Group();
    figure.position.set(actor.position?.x ?? -1.65 - index * 1.35, 0, actor.position?.z ?? -3.1);
    const portrait = art.get(UNIT_ART.get(actor.combatantId || actor.id)) || placeholder;
    const height = config && !group && actor.combatantId === config.id
      ? SINGLE_ENEMY_HEIGHT : UNIT_HEIGHT.get(actor.combatantId) ?? 2.28;
    const width = height * portrait.image.width / portrait.image.height;
    const sprite = makeUnitSprite(portrait);
    sprite.scale.set(width, height, 1);
    sprite.position.y = height / 2;
    sprite.userData.actorId = actor.id;
    figure.add(sprite);
    const shadow = makeShadow(figure, 0, 0, .39);
    figure.userData.portrait = { sprite, shadow, width, height, fall: 0, deathProgress: 0 };
    scene.add(figure);
    participantsOnStage.set(actor, figure);
    if (actor.combatantId === "lucyRemains") figure.userData.remains = true;
    if (actor.combatantId === "lucyFungus" && !actor.sceneUnit?.mature) {
      // 两张面片共用一个拾取目标。菌株完全长成后，露西也被纤维裹住。
      const texture = art.get(UNIT_ART.get("lucy"));
      const body = makeUnitSprite(texture);
      const breadth = 2.18 * texture.image.width / texture.image.height;
      body.scale.set(breadth, 2.18, 1);
      body.rotation.z = Math.PI / 2 - .06;
      body.position.set(-.16, breadth * .28, -.06);
      body.material.color.setHex(0xb8a493);
      body.userData.actorId = actor.id;
      figure.add(body);
      figure.userData.portrait.body = body;
    }
    if (actor.combatantId === "lucyFootprints") {
      // 贴地印痕固定在路面上，沿纵深补偿低机位的透视缩短。
      figure.userData.groundItem = true;
      figure.userData.headHeight = .41;
      figure.rotation.y = .23;
      shadow.visible = false;
      sprite.rotation.x = -Math.PI / 2;
      sprite.material.color.setHex(0xb4a99f);
      sprite.scale.y = 4.2;
      sprite.position.y = .012;
      return;
    }
    figure.rotation.y = Math.atan2(camera.position.x - figure.position.x, camera.position.z - figure.position.z);
  }
  participants.forEach(addParticipant);
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let pinnedFigure = null;
  const participantPins = new Map();

  function updateParticipantPose(figure, blend, destroyed = false) {
    const portrait = figure.userData.portrait;
    if (!portrait || figure.userData.groundItem) return;
    const { sprite, shadow, width, body } = portrait;
    if (body && destroyed) body.material.color.setHex(0x938a80);
    const height = portrait.height * (destroyed ? .55 : 1);
    sprite.scale.y = height;
    sprite.material.color.setHex(figure.userData.remains || destroyed ? 0x938a80 : 0xffffff);
    const pinned = figure.userData.remains || figure === pinnedFigure || [...participantPins.values()].includes(figure);
    portrait.fall = THREE.MathUtils.lerp(portrait.fall, Number(pinned), blend);
    const angle = portrait.fall * (Math.PI / 2 - .06);
    sprite.rotation.z = angle;
    sprite.position.y = (height * Math.cos(angle) + width * Math.sin(angle)) / 2;
    if (figure.userData.remains) sprite.position.y -= width * .2;
    shadow.scale.x = 1 + portrait.fall * 1.7;
  }

  function pinPosition(visual) {
    return {
      x: pinnedFigure.position.x + .77,
      z: pinnedFigure.position.z + .65 + (visual.targetZ - visual.homeZ) * .22,
    };
  }

  function snapPinPose() {
    for (const figure of participantsOnStage.values()) updateParticipantPose(figure, 1);
    const visual = figures.get(0);
    if (!visual || visual.dead) return;
    const point = pinnedFigure ? pinPosition(visual) : { x: visual.homeX, z: visual.homeZ };
    visual.mesh.position.x = point.x;
    visual.mesh.position.z = point.z;
    visual.pinLean = Number(Boolean(pinnedFigure));
  }

  function setSuppressedActor(actor, { immediate = false, sourceId = primaryId } = {}) {
    const figure = participantsOnStage.get(actor);
    if (sourceId !== primaryId) {
      if (figure) participantPins.set(sourceId, figure);
      else participantPins.delete(sourceId);
      return;
    }
    if (group || !config) return;
    const previous = pinnedFigure;
    pinnedFigure = figure?.userData.portrait ? figure : null;
    if (previous && !pinnedFigure) settle();
    if ((previous || pinnedFigure) && (immediate || reducedMotion.matches)) snapPinPose();
  }
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  function aimRay(clientX, clientY) {
    const rect = renderer.domElement.getBoundingClientRect();
    if (!rect.width || !rect.height || clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) return false;
    pointer.set(2 * (clientX - rect.left) / rect.width - 1, 1 - 2 * (clientY - rect.top) / rect.height);
    raycaster.setFromCamera(pointer, camera);
    return true;
  }

  function groundPoint(clientX, clientY) {
    if (!aimRay(clientX, clientY)) return null;
    const point = raycaster.intersectObject(ground, false)[0]?.point;
    return point ? { x: point.x, z: point.z } : null;
  }

  function addItemActor(actor, point) {
    const figure = new THREE.Group();
    figure.position.set(point.x, 0, point.z);
    figure.userData.headHeight = .33;
    figure.userData.groundItem = true;
    const texture = art.get(UNIT_ART.get(actor.itemId)) || placeholder;
    const flesh = makeUnitSprite(texture);
    const height = figure.userData.headHeight;
    flesh.position.y = height / 2;
    flesh.scale.set(height * texture.image.width / texture.image.height, height, 1);
    figure.rotation.y = Math.atan2(camera.position.x - point.x, camera.position.z - point.z);
    flesh.userData.actorId = actor.id;
    figure.add(flesh);
    makeShadow(figure, 0, 0, .23);
    participantsOnStage.set(actor, figure);
    scene.add(figure);
  }

  const imageBounds = new THREE.Box2();
  const corner = new THREE.Vector3();
  function pickCardBounds(meshes, legalIds) {
    let nearestId = null;
    let nearestDepth = Infinity;
    for (const mesh of meshes) {
      const id = mesh.userData.actorId || primaryId;
      if (!legalIds.has(id)) continue;
      // 每张贴图单独投影，群怪之间的空地仍然是空地。
      const vertices = mesh.geometry.getAttribute("position");
      imageBounds.makeEmpty();
      for (let i = 0; i < vertices.count; i++) {
        corner.fromBufferAttribute(vertices, i).applyMatrix4(mesh.matrixWorld).project(camera);
        imageBounds.expandByPoint(corner);
      }
      if (!imageBounds.containsPoint(pointer)) continue;
      const depth = corner.setFromMatrixPosition(mesh.matrixWorld).project(camera).z;
      if (depth >= -1 && depth <= 1 && depth < nearestDepth) {
        nearestId = id;
        nearestDepth = depth;
      }
    }
    return nearestId;
  }

  function pickActor(clientX, clientY, cardTargets = null) {
    if (!aimRay(clientX, clientY)) return null;
    const meshes = [...figures.values()].filter((visual) => !visual.dead).map((visual) => visual.mesh);
    for (const [actor, figure] of participantsOnStage) {
      if (figure.visible && (actor.hp > 0 || actor.retainsRemains)) {
        meshes.push(...figure.children.filter((mesh) => !mesh.userData.groundShadow));
      }
    }
    const hit = raycaster.intersectObjects(meshes, false).find(hitsVisiblePixel);
    const visibleId = hit ? hit.object.userData.actorId || primaryId : null;
    if (!cardTargets) return visibleId;
    const legalIds = new Set(cardTargets.map((actor) => actor.id));
    if (legalIds.has(visibleId)) return visibleId;
    return pickCardBounds(meshes, legalIds) ?? visibleId;
  }
  let outlinedSprites = [];
  function setActorOutline(actorId, color) {
    for (const sprite of outlinedSprites) {
      sprite.userData.outline.visible = false;
      if (sprite.userData.contour) sprite.userData.contour.visible = true;
    }
    outlinedSprites = [];
    if (!actorId || !color) return;
    if (actorId === primaryId) {
      outlinedSprites = [...figures.values()].filter((figure) => !figure.dead).map((figure) => figure.mesh);
    } else {
      const entry = [...participantsOnStage].find(([actor]) => actor.id === actorId);
      const portrait = entry?.[1].userData.portrait;
      if (portrait) outlinedSprites.push(portrait.sprite);
      if (portrait?.body) outlinedSprites.push(portrait.body);
    }
    for (const sprite of outlinedSprites) {
      const outline = sprite.userData.outline ||= makeSpriteOutline(sprite, renderer.getPixelRatio());
      if (sprite.userData.contour) sprite.userData.contour.visible = false;
      outline.material.uniforms.outlineColor.value.set(color);
      outline.visible = true;
    }
  }

  function participantPoint(actor) {
    const figure = participantsOnStage.get(actor);
    if (!figure) return null;
    const portrait = figure.userData.portrait;
    if (figure.userData.groundItem && portrait) return projectPoint(figure.position, portrait.sprite.position.y);
    const height = portrait ? portrait.sprite.position.y + portrait.sprite.scale.y * .11 * (1 - portrait.fall) : figure.userData.headHeight * .61;
    return projectPoint(figure.position, figure.position.y + height);
  }

  let labels = new Map();
  let speakerId = null;
  const speech = document.createElement("div");
  speech.className = "unit-bubble";
  speech.setAttribute("role", "status");
  speech.hidden = true;
  container.append(speech);
  const layout = container.closest(".battle-layout");
  const storyPanel = layout?.querySelector("#battleStory");
  const hud = layout?.querySelector("#battleHud");
  let storyBounds = null;
  let speechSize;

  function measure(element) {
    return { element, width: element.offsetWidth, height: element.offsetHeight };
  }

  function measureStory() {
    storyBounds = null;
    if (!storyPanel || storyPanel.hidden) return;
    const stage = container.getBoundingClientRect();
    const story = storyPanel.getBoundingClientRect();
    storyBounds = { left: story.left - stage.left, right: story.right - stage.left, top: story.top - stage.top, bottom: story.bottom - stage.top };
  }

  function setLabels(buttons) {
    labels = new Map(buttons.map((button) => {
      const intent = button.querySelector(".overhead-intent");
      return [button.dataset.battleActor, { status: measure(button), intent: intent && measure(intent) }];
    }));
    measureStory();
    layoutLabels();
  }

  function setSpeech(actorId, line) {
    speakerId = line ? actorId : null;
    speech.hidden = !line;
    speech.textContent = line;
    if (line) speechSize = measure(speech);
    layoutLabels();
  }

  const labelPoint = new THREE.Vector3();
  const placedLabels = [];
  function overlapsLabel({ left, right, top, bottom }) {
    return placedLabels.some((box) => left < box.right + 4 && right + 4 > box.left &&
      top < box.bottom + 4 && bottom + 4 > box.top);
  }

  function projectPoint(position, y, xOffset = 0) {
    labelPoint.set(position.x + xOffset, y, position.z).project(camera);
    return { x: (labelPoint.x + 1) * size.width / 2, y: (1 - labelPoint.y) * size.height / 2 };
  }

  function placeLabel({ width, height }, x, y, { topInset = 4, bottomInset = 5 } = {}) {
    const clampX = (left) => Math.max(4, Math.min(size.width - width - 4, Math.round(left)));
    const lastRow = Math.max(4, size.fieldHeight - height - bottomInset);
    const firstRow = Math.min(lastRow, Math.max(4, Math.round(topInset)));
    const clampY = (top) => Math.max(firstRow, Math.min(lastRow, Math.round(top)));
    const left = clampX(x);
    const top = clampY(y);
    let placement = { left, top, right: left + width, bottom: top + height };
    if (!overlapsLabel(placement)) {
      placedLabels.push(placement);
      return placement;
    }
    const columns = new Set([left]);
    const rows = new Set([top]);
    for (const box of placedLabels) {
      columns.add(clampX(box.left - width - 5));
      columns.add(clampX(box.right + 5));
      rows.add(clampY(box.top - height - 5));
      rows.add(clampY(box.bottom + 5));
    }
    let bestDistance = Infinity;
    for (const candidateX of columns) {
      for (const candidateY of rows) {
        const distance = Math.abs(candidateX - left) + 3 * Math.abs(candidateY - top);
        if (distance >= bestDistance) continue;
        const candidate = { left: candidateX, top: candidateY, right: candidateX + width, bottom: candidateY + height };
        if (overlapsLabel(candidate)) continue;
        placement = candidate;
        bestDistance = distance;
      }
    }
    placedLabels.push(placement);
    return placement;
  }

  function positionLabel(id, position, headY, footY, headXOffset = 0) {
    const label = labels.get(id);
    if (!label) return;
    const head = projectPoint(position, headY, headXOffset);
    const feet = projectPoint(position, footY);
    const status = placeLabel(label.status, head.x - label.status.width / 2, head.y - label.status.height - 7);
    label.status.element.style.transform = `translate(${status.left}px, ${status.top}px)`;
    if (label.intent) {
      const intent = placeLabel(label.intent, feet.x - label.intent.width / 2, feet.y + 5, {
        topInset: feet.y + 5, bottomInset: 24,
      });
      label.intent.element.style.transform = `translate(${intent.left - status.left}px, ${intent.top - status.top}px)`;
    }
    if (id === speakerId) {
      const right = head.x < size.width / 2;
      const bubble = placeLabel(speechSize, head.x + (right ? 24 : -speechSize.width - 24), head.y + 16);
      speech.dataset.side = bubble.left >= head.x ? "right" : "left";
      speech.style.transform = `translate(${bubble.left}px, ${bubble.top}px)`;
    }
  }

  function layoutLabels() {
    placedLabels.length = 0;
    if (storyBounds) placedLabels.push(storyBounds);
    const front = figures.get(group ? living()[0]?.id : 0);
    if (front && !front.dead) {
      const { mesh } = front;
      const shoulder = (size.width < 560 ? 1.5 : .85) * front.pinLean;
      positionLabel(primaryId, mesh.position, mesh.position.y + mesh.scale.y / 2, Math.max(0, mesh.position.y - mesh.scale.y / 2), shoulder);
    }
    for (const [actor, figure] of participantsOnStage) {
      if (!figure.visible) continue;
      const portrait = figure.userData.portrait;
      const head = figure.userData.headHeight ?? portrait.sprite.position.y * 2;
      // 露西的披风向左展开，站立时脸部中心约在贴图宽度的 68% 处。
      const standingOffset = (actor.combatantId || actor.id) === "lucy" ? portrait.width * .18 : 0;
      const fall = portrait?.fall || 0;
      positionLabel(actor.id, figure.position, head, 0, standingOffset * (1 - fall) - .76 * fall);
    }
  }

  let frame = 0;
  let disposed = false;
  let previousFrame = performance.now();
  const size = { width: 0, height: 0, fieldHeight: 0 };
  // 只叠加视线角度，保留滚轮和拖动设置的机位。先左右转头，再俯仰。
  let basePitch = 0;
  const focus = new THREE.Vector2();
  const look = new THREE.Vector2();
  const maxYaw = THREE.MathUtils.degToRad(1.8);
  const maxPitch = THREE.MathUtils.degToRad(1.05);
  function setPointerFocus(nx = 0, ny = 0) {
    focus.set(nx, ny).clampScalar(-1, 1);
  }

  function applyLook() {
    camera.rotation.set(basePitch - look.y * maxPitch, -look.x * maxYaw, 0, "YXZ");
  }

  function followPointer(elapsed) {
    if (reducedMotion.matches) focus.set(0, 0);
    if (look.equals(focus)) return false;
    look.lerp(focus, reducedMotion.matches ? 1 : 1 - Math.exp(-14 * elapsed));
    if (look.distanceToSquared(focus) < 0.00001) look.copy(focus);
    applyLook();
    return true;
  }

  const resize = () => {
    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    // The HUD slides without changing its height. Keep the units framed above it
    // and extend the camera view down to the bottom of the full-size canvas.
    const fieldHeight = Math.max(1, height - (hud?.offsetHeight ?? 0));
    if (width === size.width && height === size.height && fieldHeight === size.fieldHeight) return;
    Object.assign(size, { width, height, fieldHeight });
    const aspect = width / fieldHeight;
    const compact = fieldHeight < 280 || aspect < 1.25;
    basePitch = compact ? -.035 : 0;
    applyLook();
    const minHalfSpan = options.authored ? .55 : group ? .39 : primaryArt && participants.length ? .24 : .16;
    camera.fov = Math.max(compact ? 36 : 29, THREE.MathUtils.radToDeg(2 * Math.atan(minHalfSpan / aspect)));
    camera.setViewOffset(width, fieldHeight, 0, 0, width, height);
    const span = 2 * 10.5 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * aspect;
    if (config && !group && !anchor) {
      const primary = figures.get(0);
      primary.homeX = primary.targetX = participants.length ? Math.min(span * (compact ? .25 : .31), 4.6) : 0;
      if (!pinnedFigure) primary.mesh.position.x = primary.homeX;
    }
    let index = 0;
    for (const [actor, figure] of participantsOnStage) {
      if (figure.userData.groundItem) continue;
      if (!actor.position) {
        figure.position.x = span * (-.23 - (index % 3) * .10);
        figure.position.z = -3.1 - Math.floor(index++ / 3) * 1.8;
      }
      figure.rotation.y = Math.atan2(camera.position.x - figure.position.x, camera.position.z - figure.position.z);
    }
    renderer.setSize(width, height, false);
    for (const label of labels.values()) {
      label.status = measure(label.status.element);
      if (label.intent) label.intent = measure(label.intent.element);
    }
    if (speakerId) speechSize = measure(speech);
    measureStory();
    camera.updateMatrixWorld();
    if (pinnedFigure) snapPinPose();
    layoutLabels();
  };
  const observer = new ResizeObserver(resize);
  observer.observe(container);
  if (hud) observer.observe(hud);
  resize();

  function moveCamera(x, z) {
    camera.position.x = THREE.MathUtils.clamp(x, -1.6, 1.6);
    camera.position.z = THREE.MathUtils.clamp(z, home.z - 1.25, home.z + 2.5);
    camera.updateMatrixWorld();
    for (const figure of participantsOnStage.values()) {
      if (!figure.userData.portrait || figure.userData.groundItem) continue;
      figure.rotation.y = Math.atan2(camera.position.x - figure.position.x, camera.position.z - figure.position.z);
      figure.updateMatrixWorld();
    }
    layoutLabels();
  }
  function resetCamera() {
    setPointerFocus();
    look.set(0, 0);
    applyLook();
    moveCamera(home.x, home.z);
  }
  // 编辑器继续用拖动摆放单位，游戏才绑定镜头手势。
  if (options.canMoveCamera) {
    bindCameraGestures(renderer.domElement, camera, moveCamera, options.canMoveCamera);
  }

  function updateFallenPose(mesh, shadow, height, progress) {
    const nextProgress = Math.min(1, progress + .035);
    mesh.rotation.x += (-Math.PI / 2 - mesh.rotation.x) * .08;
    mesh.rotation.z *= .88;
    mesh.position.y = height / 2 * (1 - nextProgress) + .08;
    mesh.scale.y = height * (1 - nextProgress * .35);
    shadow.material.opacity = .2;
    mesh.material.color.setHex(0x777872);
    return nextProgress;
  }

  // Apply after the base pose so the recoil never drifts or moves the shadow.
  function applyRecoil(mesh, now) {
    const remaining = (mesh.userData.hitUntil || 0) - now;
    if (remaining <= 0 || reducedMotion.matches) return;
    const age = 250 - remaining;
    const kick = Math.min(1, age / 32) * (remaining / 250) ** 2 * mesh.userData.hitStrength;
    mesh.material.color.setRGB(1 + kick * 2.7, 1 + kick * .8, 1 - kick * .55);
    mesh.rotateZ(-.105 * kick);
    mesh.position.y += .14 * kick;
  }

  function animate() {
    if (disposed) return;
    frame = requestAnimationFrame(animate);
    const now = performance.now();
    const elapsed = Math.min(.1, (now - previousFrame) / 1000);
    previousFrame = now;
    const turned = followPointer(elapsed);
    const poseBlend = reducedMotion.matches ? 1 : 1 - Math.exp(-14 * elapsed);
    for (const [actor, figure] of participantsOnStage) {
      const destroyed = actor.retainsRemains && actor.hp === 0;
      const defeated = actor.id === options.fallOnDeathActorId && actor.hp === 0;
      figure.visible = !actor.departed && !actor.joinAt && !actor.sceneHidden && (actor.hp > 0 || destroyed || defeated);
      if (defeated) {
        const portrait = figure.userData.portrait;
        portrait.deathProgress = updateFallenPose(portrait.sprite, portrait.shadow, portrait.height, portrait.deathProgress);
      } else {
        updateParticipantPose(figure, poseBlend, destroyed);
        const portrait = figure.userData.portrait;
        if (portrait && !destroyed && !figure.userData.groundItem) applyRecoil(portrait.sprite, now);
      }
    }
    for (const visual of figures.values()) {
      const { mesh, shadow } = visual;
      const pinning = !group && pinnedFigure?.visible && !visual.dead;
      const point = pinning ? pinPosition(visual) : null;
      const movement = pinning || visual.pinLean > .01 ? poseBlend : .075;
      mesh.position.x = THREE.MathUtils.lerp(mesh.position.x, point?.x ?? visual.targetX, movement);
      mesh.position.z = THREE.MathUtils.lerp(mesh.position.z, point?.z ?? visual.targetZ, movement);
      visual.pinLean = THREE.MathUtils.lerp(visual.pinLean, Number(Boolean(pinning)), poseBlend);
      mesh.renderOrder = pinning ? 2 : 0;
      if (mesh.userData.contour) mesh.userData.contour.renderOrder = mesh.renderOrder;
      if (mesh.userData.outline) mesh.userData.outline.renderOrder = mesh.renderOrder;
      shadow.position.x = mesh.position.x;
      shadow.position.z = mesh.position.z;
      if (visual.dead) {
        visual.deathProgress = updateFallenPose(mesh, shadow, visual.height, visual.deathProgress);
      } else {
        mesh.material.color.setHex(0xffffff);
        mesh.scale.y = visual.height * (1 - .2 * visual.pinLean);
        mesh.position.y = mesh.scale.y / 2 + Math.sin(now * .002 + mesh.userData.unitId) * .035;
        mesh.lookAt(camera.position);
        mesh.rotateZ(.15 * visual.pinLean);
        applyRecoil(mesh, now);
      }
    }
    renderer.render(scene, camera);
    layoutLabels();
    if (turned) options.onCameraTurn?.();
  }
  animate();

  function living() {
    return (group?.units || initialUnits).filter((unit) => unit.alive)
      .sort((a, b) => (a.band ?? 0) - (b.band ?? 0) || a.rank - b.rank);
  }

  function actors(action, hitNumber = 1) {
    if (!group) return living().slice(0, 1);
    if (action === "bite" || action === "encircle") {
      const front = living().filter((unit) => unit.band === 0);
      return action === "encircle" ? front.slice(hitNumber - 1, hitNumber) : front;
    }
    return living();
  }

  function telegraph(action, hitNumber) {
    for (const unit of actors(action, hitNumber)) {
      const visual = figures.get(unit.id);
      visual.targetZ = visual.homeZ + .52;
    }
  }

  function strike(action, hitNumber) {
    for (const unit of actors(action, hitNumber)) {
      const visual = figures.get(unit.id);
      visual.targetZ += .28;
    }
  }

  function settle() {
    for (const unit of living()) {
      const visual = figures.get(unit.id);
      visual.targetX = visual.homeX;
      visual.targetZ = visual.homeZ;
    }
  }

  function kill(ids) {
    for (const id of ids) {
      const visual = figures.get(id);
      if (!visual) continue;
      visual.dead = true;
      if (visual.mesh.userData.outline) visual.mesh.userData.outline.visible = false;
    }
  }

  function updateFormation() {
    for (const unit of living()) {
      const visual = figures.get(unit.id);
      const { x, z } = primaryPosition(unit);
      visual.homeX = visual.targetX = x;
      visual.homeZ = visual.targetZ = z;
    }
  }

  function moveActor(id, point) {
    if (id === primaryId && anchor) {
      Object.assign(anchor, point);
      updateFormation();
      for (const visual of figures.values()) visual.mesh.position.set(visual.homeX, visual.mesh.position.y, visual.homeZ);
      for (const { line, z } of bandLines) line.position.set(anchor.x, .008, z + anchor.z + 4.25);
      return;
    }
    const entry = [...participantsOnStage].find(([actor]) => actor.id === id);
    if (!entry) return;
    const [actor, figure] = entry;
    actor.position = { ...point };
    figure.position.set(point.x, 0, point.z);
    if (!figure.userData.groundItem) figure.rotation.y = Math.atan2(camera.position.x - point.x, camera.position.z - point.z);
  }

  function startRecoil(mesh, damage) {
    if (!mesh || reducedMotion.matches) return;
    mesh.userData.hitUntil = performance.now() + 250;
    mesh.userData.hitStrength = Math.min(1.5, .55 + damage / 30);
  }

  function hit(ids, damage = 10) {
    for (const id of ids) startRecoil(figures.get(id)?.mesh, damage);
  }

  function hitParticipant(actor, damage) {
    startRecoil(participantsOnStage.get(actor)?.userData.portrait?.sprite, damage);
  }

  function getEnemyScreenPoint(id = null) {
    const unit = id == null ? living()[0] : initialUnits.find((entry) => entry.id === id);
    const visual = figures.get(unit?.id) || figures.values().next().value;
    if (!visual) return { x: size.width / 2, y: size.height / 2 };
    return projectPoint(visual.mesh.position, visual.deathProgress > 0 ? .28 : visual.mesh.scale.y * .65);
  }

  function dispose() {
    disposed = true;
    cancelAnimationFrame(frame);
    observer.disconnect();
    labels.clear();
    const textures = new Set(art.values());
    const geometries = new Set();
    const materials = new Set();
    scene.traverse((object) => {
      if (object.isMesh) {
        if (object.isInstancedMesh) object.dispose();
        if (object.material.map) textures.add(object.material.map);
        geometries.add(object.geometry);
        materials.add(object.material);
      }
    });
    for (const map of textures) map.dispose();
    for (const entry of geometries) entry.dispose();
    for (const entry of materials) entry.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
    speech.remove();
    renderer.domElement.remove();
  }

  return { telegraph, strike, settle, hit, hitParticipant, kill, updateFormation, getEnemyScreenPoint, participantPoint, pickActor, setActorOutline, groundPoint, moveActor, addParticipant, addItemActor, setLabels, setSpeech, setSuppressedActor, setPointerFocus, resetCamera, dispose };
}
