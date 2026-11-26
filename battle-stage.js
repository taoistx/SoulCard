import * as THREE from "./vendor/three.module.js";

const UNIT_ART = new Map([
  ["eddie", "eddie"],
  ["thomas", "lucy"],
  ["dungling", "dungling"],
  ["dung_swarm", "dungling"],
]);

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

function paintCreature(color, large = false) {
  const canvas = document.createElement("canvas");
  canvas.width = 192;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  const middle = 96;
  ctx.fillStyle = "#120f10";
  ctx.beginPath();
  ctx.moveTo(42, 240);
  ctx.quadraticCurveTo(24, 178, 52, 110);
  ctx.quadraticCurveTo(30, 67, 69, 52);
  ctx.quadraticCurveTo(77, 14, middle, 24);
  ctx.quadraticCurveTo(119, 12, 127, 52);
  ctx.quadraticCurveTo(167, 66, 139, 113);
  ctx.quadraticCurveTo(170, 192, 148, 240);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = color;
  ctx.globalAlpha = .91;
  ctx.beginPath();
  ctx.moveTo(57, 231);
  ctx.quadraticCurveTo(40, 151, 64, 112);
  ctx.quadraticCurveTo(43, 75, 78, 62);
  ctx.quadraticCurveTo(84, 34, middle, 40);
  ctx.quadraticCurveTo(109, 31, 118, 63);
  ctx.quadraticCurveTo(153, 78, 130, 114);
  ctx.quadraticCurveTo(151, 160, 135, 231);
  ctx.closePath();
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.strokeStyle = "#100e0c";
  ctx.lineWidth = large ? 9 : 6;
  [[52, 133, 19, 176], [140, 132, 172, 187], [69, 217, 53, 251], [125, 217, 139, 251]]
    .forEach(([x1, y1, x2, y2]) => {
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    });
  ctx.fillStyle = "#d6ca9b";
  ctx.fillRect(67, 92, 18, 8);
  ctx.fillRect(108, 92, 18, 8);
  ctx.fillStyle = "#120c0a";
  ctx.fillRect(73, 93, 8, 7);
  ctx.fillRect(109, 93, 8, 7);
  ctx.strokeStyle = "#31231d";
  ctx.lineWidth = 5;
  ctx.beginPath(); ctx.moveTo(72, 143); ctx.quadraticCurveTo(96, 158, 120, 142); ctx.stroke();
  for (let i = 0; i < 13; i++) {
    const x = 59 + (i * 37) % 78;
    const y = 77 + (i * 53) % 145;
    ctx.fillStyle = i % 2 ? "rgba(24,37,20,.35)" : "rgba(205,184,126,.15)";
    ctx.beginPath(); ctx.arc(x, y, 3 + i % 4, 0, Math.PI * 2); ctx.fill();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.LinearFilter;
  texture.userData.hitMask = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return texture;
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
  const art = new Map(await Promise.all([...artNames].map(async (name) => [name, await loadUnitArt(name)])));
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: "low-power" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.domElement.setAttribute("aria-hidden", "true");
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x332e2b);
  scene.fog = new THREE.FogExp2(0x332e2b, .046);
  const camera = new THREE.PerspectiveCamera(35, 1, .1, 100);
  camera.position.set(0, 2.05, 7.2);
  scene.add(new THREE.HemisphereLight(0x9aab9c, 0x282019, 1.7));
  const sideLight = new THREE.DirectionalLight(0xc4a88b, 1.1);
  sideLight.position.set(-3, 7, 3);
  scene.add(sideLight);

  const paving = new THREE.TextureLoader().load(new URL("./assets/map-terrain/room-floor-v1.jpg", import.meta.url).href);
  paving.wrapS = paving.wrapT = THREE.RepeatWrapping;
  paving.repeat.set(16, 16);
  paving.colorSpace = THREE.SRGBColorSpace;
  paving.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(70, 70),
    new THREE.MeshLambertMaterial({ color: 0xb4b4a4, map: paving, side: THREE.DoubleSide }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -.03;
  scene.add(ground);
  // Low, broken stone courses establish the far bank behind the playable space.
  const stone = new THREE.BoxGeometry(1, 1, 1);
  const masonry = new THREE.MeshLambertMaterial({ color: 0x39413f });
  const ruins = new THREE.InstancedMesh(stone, masonry, 36);
  const block = new THREE.Object3D();
  for (let i = 0; i < ruins.count; i++) {
    const side = i < 18 ? -1 : 1;
    const bay = Math.floor((i % 18) / 3), course = i % 3;
    block.position.set(side * (5.8 + bay * 2.45) + .17 * course,
      .43 + course * .83, -12 - bay * .8 + Math.sin(i * 2.4) * .25);
    block.rotation.set(.025 * Math.cos(i), side * .23, .035 * Math.sin(i));
    block.scale.set(2.5 - course * .28, .82, 1.6);
    if (course === 2 && bay % 3 === 1) block.position.y -= 2.2;
    block.updateMatrix();
    ruins.setMatrixAt(i, block.matrix);
  }
  scene.add(ruins);
  const bandLines = [];
  if (group) {
    for (const [z, color] of [[-1.05, 0x595142], [-4.25, 0x4a5142], [-7.55, 0x404c42]]) {
      const line = new THREE.Mesh(
        new THREE.PlaneGeometry(6.9, .045),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: .55, depthWrite: false }),
      );
      line.rotation.x = -Math.PI / 2;
      line.position.set(anchor?.x || 0, .008, z + (anchor ? anchor.z + 4.25 : 0));
      scene.add(line);
      bandLines.push({ line, z });
    }
  }
  for (let i = 0; i < 16; i++) {
    const x = Math.sin(i * 8.2) * (2.2 + i % 5);
    const z = 2.7 - i * .75;
    const stain = new THREE.Mesh(
      new THREE.CircleGeometry(.23 + i % 4 * .12, 12),
      new THREE.MeshBasicMaterial({ color: i % 3 ? 0x253129 : 0x3b3328, transparent: true, opacity: .5, depthWrite: false }),
    );
    stain.rotation.x = -Math.PI / 2;
    stain.position.set(x, .002, z);
    scene.add(stain);
  }

  const primaryArt = art.get(UNIT_ART.get(config?.id));
  const texture = config && (primaryArt || paintCreature(group ? "#697951" : "#786b65", !group));
  const geometry = new THREE.PlaneGeometry(1, 1);
  const figures = new Map();
  const initialUnits = group?.units || (config ? [{ id: 0, x: .55, y: 0, z: -3.55, alive: true }] : []);
  function primaryPosition(unit) {
    if (!anchor) return unit;
    return group ? { x: unit.x + anchor.x, z: unit.z + anchor.z + 4.25 } : anchor;
  }
  for (const unit of initialUnits) {
    const { x, z } = primaryPosition(unit);
    const height = group ? 1.74 : 2.85;
    const width = primaryArt ? height * texture.image.width / texture.image.height : group ? 1.28 : 2.06;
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
    const portrait = art.get(UNIT_ART.get(actor.combatantId || actor.id));
    if (portrait) {
      const height = 2.28;
      const width = height * portrait.image.width / portrait.image.height;
      const sprite = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
        map: portrait, transparent: true, alphaTest: .07, side: THREE.DoubleSide,
      }));
      sprite.scale.set(width, height, 1);
      sprite.position.y = height / 2;
      figure.userData.headHeight = height;
      figure.add(sprite);
      const shadow = makeShadow(figure, 0, 0, .39);
      figure.userData.portrait = { sprite, shadow, width, height, fall: 0 };
    } else {
      const cloak = new THREE.Mesh(new THREE.ConeGeometry(.49, 1.6, 8), new THREE.MeshLambertMaterial({ color: 0x727e80 }));
      cloak.position.y = .88;
      const head = new THREE.Mesh(new THREE.IcosahedronGeometry(.26, 1), new THREE.MeshLambertMaterial({ color: 0xc2ac8d }));
      head.position.y = 1.78;
      figure.userData.headHeight = 2.04;
      figure.add(cloak, head);
    }
    for (const mesh of figure.children) mesh.userData.actorId = actor.id;
    scene.add(figure);
    participantsOnStage.set(actor, figure);
    figure.rotation.y = Math.atan2(camera.position.x - figure.position.x, camera.position.z - figure.position.z);
  }
  participants.forEach(addParticipant);
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let pinnedFigure = null;
  const participantPins = new Map();

  function updateParticipantPose(figure, blend) {
    const portrait = figure.userData.portrait;
    if (!portrait) return;
    const { sprite, shadow, width, height } = portrait;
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
    const height = portrait ? portrait.sprite.position.y + portrait.height * .11 * (1 - portrait.fall) : figure.userData.headHeight * .61;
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
    const status = placeLabel(label.status, feet.x - label.status.width / 2, feet.y + 5, {
      topInset: feet.y + 5, bottomInset: 24,
    });
    label.status.element.style.transform = `translate(${status.left}px, ${status.top}px)`;
    if (label.intent) {
      const intent = placeLabel(label.intent, head.x - label.intent.width / 2, head.y - label.intent.height - 7);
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
  let scatterUntil = 0;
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
    if (scatterUntil && now >= scatterUntil) { scatterUntil = 0; settle(); }
    for (const [actor, figure] of participantsOnStage) {
      figure.visible = !actor.departed && !actor.joinAt && actor.hp > 0;
      updateParticipantPose(figure, poseBlend);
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
    if (action === "bite") return living().filter((unit) => unit.band === 0).slice(0, 2);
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

  function collapse() {
    for (const unit of living()) {
      const visual = figures.get(unit.id);
      visual.targetZ = visual.homeZ - .3;
      visual.targetX = visual.homeX + (unit.id % 2 ? .28 : -.28);
    }
    scatterUntil = performance.now() + 500;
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
    ruins.dispose();
    for (const map of new Set([texture, ...art.values()])) map?.dispose();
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

  return { telegraph, strike, settle, hit, kill, updateFormation, collapse, getEnemyScreenPoint, participantPoint, pickActor, setActorOutline, groundPoint, moveActor, addParticipant, addItemActor, setLabels, setSpeech, setSuppressedActor, dispose };
}
