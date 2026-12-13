import * as THREE from "./vendor/three.module.js";

const UNIT_ART = new Map([
  ["eddie", "eddie"],
  ["lucy", "lucy"],
  ["dungling", "dungling"],
  ["dung_swarm", "dungling"],
  ["dung_swarm_8", "dungling"],
  ["dung_swarm_10", "dungling"],
  ["leeFissure", "lee-fissure"],
  ["thickFungus", "thick-fungus"],
  ["whiteFungus", "white-fungus"],
  ["strandedCorpse", "stranded-corpse"],
  ["floatingSatchel", "floating-satchel"],
  ["woodBurl", "wood-burl"],
  ["rottingLeaves", "rotting-leaves"],
]);
const UNIT_HEIGHT = new Map([["whiteFungus", 1.05], ["leeFissure", 3.05], ["strandedCorpse", .92], ["floatingSatchel", .73], ["woodBurl", 1.02], ["rottingLeaves", .74]]);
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

function makeSpriteOutline(sprite, pixelRatio) {
  const outline = new THREE.Mesh(sprite.geometry, new THREE.ShaderMaterial({
    uniforms: {
      spriteMap: { value: sprite.material.map },
      cutoff: { value: sprite.material.alphaTest },
      thickness: { value: 2.25 * pixelRatio },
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
  artNames.add(PLACEHOLDER_ART);
  const art = new Map(await Promise.all([...artNames].map(async (name) => [name, await loadUnitArt(name)])));
  const placeholder = art.get(PLACEHOLDER_ART);
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: "low-power" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.domElement.setAttribute("aria-hidden", "true");
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const fogColor = "#414437";
  const sky = document.createElement("canvas");
  sky.width = 2;
  sky.height = 256;
  const skyContext = sky.getContext("2d");
  const skyGradient = skyContext.createLinearGradient(0, 0, 0, sky.height);
  skyGradient.addColorStop(0, "#262820");
  skyGradient.addColorStop(.45, fogColor);
  skyGradient.addColorStop(1, fogColor);
  skyContext.fillStyle = skyGradient;
  skyContext.fillRect(0, 0, sky.width, sky.height);
  const skyTexture = new THREE.CanvasTexture(sky);
  skyTexture.colorSpace = THREE.SRGBColorSpace;
  scene.background = skyTexture;
  scene.fog = new THREE.FogExp2(fogColor, .043);
  const camera = new THREE.PerspectiveCamera(35, 1, .1, 100);
  camera.position.set(0, 2.05, 7.2);
  scene.add(new THREE.HemisphereLight(0x9aab9c, 0x282019, 1.7));
  const sideLight = new THREE.DirectionalLight(0xc4a88b, 1.1);
  sideLight.position.set(-3, 7, 3);
  scene.add(sideLight);

  const terrainLoader = new THREE.TextureLoader();
  const paving = terrainLoader.load(new URL("./assets/map-terrain/flesh-void-v1.jpg", import.meta.url).href);
  paving.wrapS = paving.wrapT = THREE.RepeatWrapping;
  paving.repeat.set(16, 16);
  paving.colorSpace = THREE.SRGBColorSpace;
  paving.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(70, 70),
    new THREE.MeshLambertMaterial({
      map: paving,
      // Lift the dark texture with its own color so the veins stay readable in dim scenes.
      emissive: 0xffffff,
      emissiveMap: paving,
      emissiveIntensity: 1.6,
      side: THREE.DoubleSide,
    }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -.03;
  scene.add(ground);
  const geometry = new THREE.PlaneGeometry(1, 1);
  const sceneryTextures = [];
  // Compose the stage with a cropped foreground, landmarks at each flank,
  // and taller silhouettes behind them. Leave the playable center clear.
  const scenery = [
    { name: "fungus-shelves", tint: 0x9a8c83, placements: [
      { x: -7.15, z: -1.4, height: 3.32, mirrored: true, yaw: 0 },
      { x: 8.9, z: -13.1, height: 1.45 },
      { x: -9.9, z: -23.1, height: 2.4, mirrored: true },
    ] },
    { name: "strike-rock", tint: 0xc8c0ad, placements: [
      { x: -7.35, z: -10.4, height: 3.15 },
    ] },
    { name: "fungus-caps", tint: 0xa59b90, placements: [
      { x: -7.15, z: -18.1, height: 2.55 },
      { x: 7.25, z: -15.5, height: 2.85, mirrored: true },
      { x: 8.9, z: -9.1, height: 1.18 },
      { x: -15.15, z: -22.8, height: 4.1, mirrored: true },
      { x: 17.5, z: -23.4, height: 4.4 },
    ] },
    { name: "fungus-tall", tint: 0xa79d90, placements: [
      { x: 11.6, z: -13.4, height: 5.45, mirrored: true },
      { x: -9.5, z: -24.4, height: 5.65 },
      { x: -14.5, z: -19.2, height: 4.4, mirrored: true },
      { x: 10.2, z: -25.8, height: 5.0 },
      { x: 5.75, z: -27.2, height: 2.7, mirrored: true },
    ] },
  ];
  for (const { name, tint, placements } of scenery) {
    const planes = [];
    const map = terrainLoader.load(new URL(`./assets/map-terrain/${name}.webp`, import.meta.url).href, ({ image }) => {
      for (const plane of planes) {
        plane.scale.x *= image.width / image.height;
        plane.visible = true;
      }
    });
    map.colorSpace = THREE.SRGBColorSpace;
    sceneryTextures.push(map);
    const material = new THREE.MeshBasicMaterial({ map, color: tint, alphaTest: .5 });
    for (const { x, z, height, mirrored, yaw } of placements) {
      const plane = new THREE.Mesh(geometry, material);
      plane.scale.set(mirrored ? -height : height, height, 1);
      plane.position.set(x, height / 2 - .03, z);
      plane.rotation.y = yaw ?? Math.atan2(camera.position.x - x, camera.position.z - z);
      plane.visible = false;
      planes.push(plane);
      scene.add(plane);
    }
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
    const height = group ? 1.74 : 2.85;
    const width = height * texture.image.width / texture.image.height;
    const visual = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
      map: texture, transparent: true, alphaTest: .07, side: THREE.DoubleSide,
    }));
    visual.scale.set(width, height, 1);
    visual.position.set(x, height / 2, z);
    visual.lookAt(camera.position);
    visual.userData.unitId = unit.id;
    scene.add(visual);
    const shadow = makeShadow(scene, x, z, group ? .62 : .98);
    figures.set(unit.id, {
      mesh: visual, shadow, height, homeX: x, homeZ: z,
      targetX: x, targetZ: z, pinLean: 0, dead: false, deathProgress: 0, hitUntil: 0,
    });
  }

  const participantsOnStage = new Map();
  function addParticipant(actor, index = participantsOnStage.size) {
    const figure = new THREE.Group();
    figure.position.set(actor.position?.x ?? -1.65 - index * 1.35, 0, actor.position?.z ?? -3.1);
    const portrait = art.get(UNIT_ART.get(actor.combatantId || actor.id)) || placeholder;
    const height = UNIT_HEIGHT.get(actor.combatantId) ?? 2.28;
    const width = height * portrait.image.width / portrait.image.height;
    const sprite = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
      map: portrait, transparent: true, alphaTest: .07, side: THREE.DoubleSide,
    }));
    sprite.scale.set(width, height, 1);
    sprite.position.y = height / 2;
    sprite.userData.actorId = actor.id;
    figure.add(sprite);
    const shadow = makeShadow(figure, 0, 0, .39);
    figure.userData.portrait = { sprite, shadow, width, height, fall: 0 };
    scene.add(figure);
    participantsOnStage.set(actor, figure);
    figure.rotation.y = Math.atan2(camera.position.x - figure.position.x, camera.position.z - figure.position.z);
  }
  participants.forEach(addParticipant);
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let pinnedFigure = null;
  const participantPins = new Map();

  function updateParticipantPose(figure, blend, destroyed = false) {
    const portrait = figure.userData.portrait;
    if (!portrait) return;
    const { sprite, shadow, width } = portrait;
    const height = portrait.height * (destroyed ? .55 : 1);
    sprite.scale.y = height;
    sprite.material.color.setHex(destroyed ? 0x938a80 : 0xffffff);
    const pinned = figure === pinnedFigure || [...participantPins.values()].includes(figure);
    portrait.fall = THREE.MathUtils.lerp(portrait.fall, Number(pinned), blend);
    const angle = portrait.fall * (Math.PI / 2 - .06);
    sprite.rotation.z = angle;
    sprite.position.y = (height * Math.cos(angle) + width * Math.sin(angle)) / 2;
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
  function aimRay(clientX, clientY) {
    const rect = renderer.domElement.getBoundingClientRect();
    if (!rect.width || !rect.height || clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) return false;
    raycaster.setFromCamera({ x: 2 * (clientX - rect.left) / rect.width - 1, y: 1 - 2 * (clientY - rect.top) / rect.height }, camera);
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
    const flesh = new THREE.Mesh(new THREE.IcosahedronGeometry(.28, 1), new THREE.MeshLambertMaterial({ color: 0x813c31 }));
    flesh.position.y = .14;
    flesh.scale.set(1.4, .52, .9);
    flesh.userData.actorId = actor.id;
    figure.add(flesh);
    makeShadow(figure, 0, 0, .23);
    participantsOnStage.set(actor, figure);
    scene.add(figure);
  }

  function pickActor(clientX, clientY) {
    if (!aimRay(clientX, clientY)) return null;
    const meshes = [...figures.values()].filter((visual) => !visual.dead).map((visual) => visual.mesh);
    for (const figure of participantsOnStage.values()) {
      if (figure.visible) meshes.push(...figure.children.filter((mesh) => !mesh.userData.groundShadow));
    }
    const hit = raycaster.intersectObjects(meshes, false).find(hitsVisiblePixel);
    return hit ? hit.object.userData.actorId || primaryId : null;
  }
  let outlinedSprites = [];
  function setActorOutline(actorId, color) {
    for (const sprite of outlinedSprites) sprite.userData.outline.visible = false;
    outlinedSprites = [];
    if (!actorId || !color) return;
    if (actorId === primaryId) {
      outlinedSprites = [...figures.values()].filter((figure) => !figure.dead).map((figure) => figure.mesh);
    } else {
      const entry = [...participantsOnStage].find(([actor]) => actor.id === actorId);
      const sprite = entry?.[1].userData.portrait?.sprite;
      if (sprite) outlinedSprites.push(sprite);
    }
    for (const sprite of outlinedSprites) {
      const outline = sprite.userData.outline ||= makeSpriteOutline(sprite, renderer.getPixelRatio());
      outline.material.uniforms.outlineColor.value.set(color);
      outline.visible = true;
    }
  }

  function participantPoint(actor) {
    const figure = participantsOnStage.get(actor);
    if (!figure) return null;
    const portrait = figure.userData.portrait;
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
  const storyPanel = container.closest(".battle-layout")?.querySelector("#battleStory");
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
    const lastRow = Math.max(4, size.height - height - bottomInset);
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
      const head = portrait ? portrait.sprite.position.y * 2 : figure.userData.headHeight;
      positionLabel(actor.id, figure.position, head, 0, -.76 * (portrait?.fall || 0));
    }
  }

  let frame = 0;
  let disposed = false;
  let previousFrame = performance.now();
  const size = { width: 0, height: 0 };
  const resize = () => {
    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    if (width === size.width && height === size.height) return;
    size.width = width;
    size.height = height;
    camera.aspect = width / height;
    // Frame space for intents above the portraits and vitals below their feet.
    const compact = height < 280 || camera.aspect < 1.25;
    camera.lookAt(0, compact ? 1.25 : 1.45, -3.2);
    const minHalfSpan = options.authored ? .55 : group ? .39 : primaryArt && participants.length ? .24 : .16;
    camera.fov = Math.max(compact ? 36 : 29, THREE.MathUtils.radToDeg(2 * Math.atan(minHalfSpan / camera.aspect)));
    const span = 2 * 10.5 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect;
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
    camera.updateProjectionMatrix();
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
  resize();

  function animate() {
    if (disposed) return;
    frame = requestAnimationFrame(animate);
    const now = performance.now();
    const elapsed = Math.min(.1, (now - previousFrame) / 1000);
    previousFrame = now;
    const poseBlend = reducedMotion.matches ? 1 : 1 - Math.exp(-14 * elapsed);
    for (const [actor, figure] of participantsOnStage) {
      const destroyed = actor.retainsRemains && actor.hp === 0;
      figure.visible = !actor.departed && !actor.joinAt && (actor.hp > 0 || destroyed);
      updateParticipantPose(figure, poseBlend, destroyed);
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
      if (mesh.userData.outline) mesh.userData.outline.renderOrder = mesh.renderOrder;
      shadow.position.x = mesh.position.x;
      shadow.position.z = mesh.position.z;
      if (visual.dead) {
        visual.deathProgress = Math.min(1, visual.deathProgress + .035);
        mesh.rotation.x += (-Math.PI / 2 - mesh.rotation.x) * .08;
        mesh.rotation.z *= .88;
        mesh.position.y = visual.height / 2 * (1 - visual.deathProgress) + .08;
        mesh.scale.y = visual.height * (1 - visual.deathProgress * .35);
        shadow.material.opacity = .2;
        mesh.material.color.setHex(0x777872);
      } else {
        const recentlyHit = now < visual.hitUntil;
        mesh.material.color.setHex(recentlyHit ? 0xffc6a0 : 0xffffff);
        mesh.scale.y = visual.height * (1 - .2 * visual.pinLean);
        mesh.position.y = mesh.scale.y / 2 + Math.sin(now * .002 + mesh.userData.unitId) * .035 + (recentlyHit ? .1 : 0);
        mesh.lookAt(camera.position);
        mesh.rotateZ(.15 * visual.pinLean);
      }
    }
    renderer.render(scene, camera);
    layoutLabels();
  }
  animate();

  function living() {
    return (group?.units || initialUnits).filter((unit) => unit.alive)
      .sort((a, b) => (a.band ?? 0) - (b.band ?? 0) || a.rank - b.rank);
  }

  function actors(action) {
    if (!group) return living().slice(0, 1);
    if (action === "bite" || action === "encircle") return living().filter((unit) => unit.band === 0);
    return living();
  }

  function telegraph(action) {
    for (const unit of actors(action)) {
      const visual = figures.get(unit.id);
      visual.targetZ = visual.homeZ + .52;
    }
  }

  function strike(action) {
    for (const unit of actors(action)) {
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
    figure.rotation.y = Math.atan2(camera.position.x - point.x, camera.position.z - point.z);
  }

  function hit(ids) {
    for (const id of ids) {
      const visual = figures.get(id);
      if (visual) visual.hitUntil = performance.now() + 230;
    }
  }

  function getEnemyScreenPoint(id = null) {
    const unit = id == null ? living()[0] : initialUnits.find((entry) => entry.id === id);
    const visual = figures.get(unit?.id) || figures.values().next().value;
    if (!visual) return { x: size.width / 2, y: size.height / 2 };
    return projectPoint(visual.mesh.position, visual.dead ? .28 : visual.mesh.scale.y * .65);
  }

  function dispose() {
    disposed = true;
    cancelAnimationFrame(frame);
    observer.disconnect();
    labels.clear();
    paving.dispose();
    skyTexture.dispose();
    for (const map of sceneryTextures) map.dispose();
    for (const map of art.values()) map.dispose();
    const geometries = new Set();
    const materials = new Set();
    scene.traverse((object) => {
      if (object.isMesh) {
        geometries.add(object.geometry);
        materials.add(object.material);
      }
    });
    for (const entry of geometries) entry.dispose();
    for (const entry of materials) entry.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
    speech.remove();
    renderer.domElement.remove();
  }

  return { telegraph, strike, settle, hit, kill, updateFormation, getEnemyScreenPoint, participantPoint, pickActor, setActorOutline, groundPoint, moveActor, addParticipant, addItemActor, setLabels, setSpeech, setSuppressedActor, dispose };
}
