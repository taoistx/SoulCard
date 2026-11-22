import * as THREE from "./vendor/three.module.js";

const UNIT_ART = new Map([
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
  return texture;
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

export async function createBattleStage(container, config, group, participants = []) {
  const artNames = new Set([config, ...participants].map((unit) => UNIT_ART.get(unit.id)).filter(Boolean));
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

  const paving = new THREE.TextureLoader().load("./assets/map-terrain/room-floor-v1.jpg");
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
  if (group) {
    for (const [z, color] of [[-1.05, 0x595142], [-4.25, 0x4a5142], [-7.55, 0x404c42]]) {
      const line = new THREE.Mesh(
        new THREE.PlaneGeometry(6.9, .045),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: .55, depthWrite: false }),
      );
      line.rotation.x = -Math.PI / 2;
      line.position.set(0, .008, z);
      scene.add(line);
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

  const primaryArt = art.get(UNIT_ART.get(config.id));
  const texture = primaryArt || paintCreature(group ? "#697951" : "#786b65", !group);
  const geometry = new THREE.PlaneGeometry(1, 1);
  const figures = new Map();
  const initialUnits = group?.units || [{ id: 0, x: .55, y: 0, z: -3.55, hp: config.stats.maxHp, alive: true }];
  for (const unit of initialUnits) {
    const height = group ? 1.74 : 2.85;
    const width = primaryArt ? height * texture.image.width / texture.image.height : group ? 1.28 : 2.06;
    const visual = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
      map: texture, transparent: true, alphaTest: .07, side: THREE.DoubleSide,
    }));
    visual.scale.set(width, height, 1);
    visual.position.set(unit.x, height / 2, unit.z);
    visual.lookAt(camera.position);
    visual.userData.unitId = unit.id;
    scene.add(visual);
    const shadow = makeShadow(scene, unit.x, unit.z, group ? .62 : .98);
    figures.set(unit.id, {
      mesh: visual, shadow, height, homeX: unit.x, homeZ: unit.z,
      targetX: unit.x, targetZ: unit.z, dead: false, deathProgress: 0, hitUntil: 0,
    });
  }

  const participantsOnStage = new Map();
  for (const [index, actor] of participants.entries()) {
    const figure = new THREE.Group();
    figure.position.set(-1.65 - index * 1.35, 0, -3.1);
    const portrait = art.get(UNIT_ART.get(actor.id));
    if (portrait) {
      const height = 2.28;
      const sprite = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
        map: portrait, transparent: true, alphaTest: .07, side: THREE.DoubleSide,
      }));
      sprite.scale.set(height * portrait.image.width / portrait.image.height, height, 1);
      sprite.position.y = height / 2;
      figure.userData.headHeight = height;
      figure.add(sprite);
      makeShadow(figure, 0, 0, .39);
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
  }
  const raycaster = new THREE.Raycaster();
  function pickActor(clientX, clientY) {
    const rect = renderer.domElement.getBoundingClientRect();
    if (clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) return null;
    raycaster.setFromCamera({ x: 2 * (clientX - rect.left) / rect.width - 1, y: 1 - 2 * (clientY - rect.top) / rect.height }, camera);
    const meshes = [...figures.values()].filter((visual) => !visual.dead).map((visual) => visual.mesh);
    for (const figure of participantsOnStage.values()) {
      if (figure.visible) meshes.push(...figure.children.filter((mesh) => !mesh.userData.groundShadow));
    }
    const hit = raycaster.intersectObjects(meshes, false).find(hitsVisiblePixel);
    return hit ? hit.object.userData.actorId || config.id : null;
  }
  function participantPoint(actor) {
    const figure = participantsOnStage.get(actor);
    if (!figure) return null;
    const v = figure.position.clone();
    v.y += figure.userData.headHeight * .61;
    v.project(camera);
    return { x: (v.x + 1) * size.width / 2, y: (1 - v.y) * size.height / 2 };
  }

  let labels = new Map();
  function setLabels(buttons) {
    labels = new Map(buttons.map((button) => [button.dataset.battleActor, { button, width: button.offsetWidth, height: button.offsetHeight }]));
    layoutLabels();
  }

  const labelPoint = new THREE.Vector3();
  const placedLabels = [];
  function positionLabel(id, object, headOffset) {
    const label = labels.get(id);
    if (!label || !object) return;
    labelPoint.copy(object.position);
    labelPoint.y += headOffset;
    labelPoint.project(camera);
    const { button, width, height } = label;
    const left = Math.max(4, Math.min(size.width - width - 4, (labelPoint.x + 1) * size.width / 2 - width / 2));
    let top = (1 - labelPoint.y) * size.height / 2 - height - 4;
    for (const box of placedLabels) {
      if (left < box.right + 4 && left + width + 4 > box.left && top < box.bottom + 4 && top + height + 4 > box.top) top = box.top - height - 4;
    }
    top = Math.max(3, Math.round(top));
    placedLabels.push({ left, right: left + width, top, bottom: top + height });
    button.style.transform = `translate(${Math.round(left)}px, ${top}px)`;
  }

  function layoutLabels() {
    placedLabels.length = 0;
    const front = figures.get(group ? living()[0]?.id : 0);
    if (front) positionLabel(config.id, front.mesh, front.height * (primaryArt ? .5 : .46));
    for (const [actor, figure] of participantsOnStage) {
      if (figure.visible) positionLabel(actor.id, figure, figure.userData.headHeight);
    }
  }

  let frame = 0;
  let disposed = false;
  let scatterUntil = 0;
  const size = { width: 0, height: 0 };
  const resize = () => {
    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    if (width === size.width && height === size.height) return;
    size.width = width;
    size.height = height;
    camera.aspect = width / height;
    // The viewport ends at the timeline. Leave enough height above the figures for their labels.
    const compact = height < 280 || camera.aspect < 1.25;
    camera.lookAt(0, compact ? 1.7 : 1.95, -3.2);
    const minHalfSpan = group ? .39 : primaryArt && participants.length ? .24 : .16;
    camera.fov = Math.max(compact ? 33 : group ? 29 : 24, THREE.MathUtils.radToDeg(2 * Math.atan(minHalfSpan / camera.aspect)));
    const span = 2 * 10.5 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect;
    if (!group) {
      const primary = figures.get(0);
      primary.homeX = primary.targetX = participants.length ? Math.min(span * (compact ? .25 : .31), 4.6) : 0;
      primary.mesh.position.x = primary.homeX;
    }
    let index = 0;
    for (const figure of participantsOnStage.values()) {
      figure.position.x = span * (-.23 - (index % 3) * .10);
      figure.position.z = -3.1 - Math.floor(index++ / 3) * 1.8;
      figure.rotation.y = Math.atan2(camera.position.x - figure.position.x, camera.position.z - figure.position.z);
    }
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
    for (const label of labels.values()) {
      label.width = label.button.offsetWidth;
      label.height = label.button.offsetHeight;
    }
    camera.updateMatrixWorld();
    layoutLabels();
  };
  const observer = new ResizeObserver(resize);
  observer.observe(container);
  resize();

  function animate() {
    if (disposed) return;
    frame = requestAnimationFrame(animate);
    if (scatterUntil && performance.now() >= scatterUntil) { scatterUntil = 0; settle(); }
    for (const visual of figures.values()) {
      const { mesh, shadow } = visual;
      mesh.position.x += (visual.targetX - mesh.position.x) * .075;
      mesh.position.z += (visual.targetZ - mesh.position.z) * .075;
      shadow.position.x = mesh.position.x;
      shadow.position.z = mesh.position.z;
      if (visual.dead) {
        visual.deathProgress = Math.min(1, visual.deathProgress + .035);
        mesh.rotation.x += (-Math.PI / 2 - mesh.rotation.x) * .08;
        mesh.position.y = visual.height / 2 * (1 - visual.deathProgress) + .08;
        mesh.scale.y = visual.height * (1 - visual.deathProgress * .35);
        shadow.material.opacity = .2;
        mesh.material.color.setHex(0x777872);
      } else {
        const recentlyHit = performance.now() < visual.hitUntil;
        mesh.material.color.setHex(recentlyHit ? 0xffc6a0 : 0xffffff);
        mesh.position.y = visual.height / 2 + Math.sin(performance.now() * .002 + mesh.userData.unitId) * .035 + (recentlyHit ? .1 : 0);
        mesh.lookAt(camera.position);
      }
    }
    for (const [actor, figure] of participantsOnStage) figure.visible = !actor.departed && !actor.joinAt && actor.hp > 0;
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
      if (visual) visual.dead = true;
    }
  }

  function updateFormation() {
    for (const unit of living()) {
      const visual = figures.get(unit.id);
      visual.homeX = unit.x;
      visual.homeZ = unit.z;
      visual.targetX = unit.x;
      visual.targetZ = unit.z;
    }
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
    const vector = visual.mesh.position.clone();
    vector.y = visual.dead ? .28 : visual.height * .65;
    vector.project(camera);
    return { x: (vector.x + 1) * size.width / 2, y: (1 - vector.y) * size.height / 2 };
  }

  function dispose() {
    disposed = true;
    cancelAnimationFrame(frame);
    observer.disconnect();
    labels.clear();
    paving.dispose();
    ruins.dispose();
    for (const map of new Set([texture, ...art.values()])) map.dispose();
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
    renderer.domElement.remove();
  }

  return { telegraph, strike, settle, hit, kill, updateFormation, collapse, getEnemyScreenPoint, participantPoint, pickActor, setLabels, dispose };
}
