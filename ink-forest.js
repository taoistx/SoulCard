import * as THREE from "./vendor/three.module.js";

// 固定每一株草和地面的笔触，让开关雾效时能直接比较同一构图。
const random = () => THREE.MathUtils.seededRandom();
const between = (a, b) => a + (b - a) * random();

function surface(width, height) {
  const sheet = document.createElement("canvas");
  sheet.width = width;
  sheet.height = height;
  return sheet.getContext("2d");
}

function paintedPlane(scene, ctx, width, height, ground = false) {
  const map = new THREE.CanvasTexture(ctx.canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(width, height),
    ground ? new THREE.MeshLambertMaterial({ map }) : new THREE.MeshBasicMaterial({ map, fog: false }),
  );
  scene.add(mesh);
  return mesh;
}

// 三个通道分别为近、中、远层提供独立起伏。云层只调节明暗，颜色沿用天幕渐变。
function stormClouds() {
  const width = 1536;
  const height = 320;
  const field = surface(width, height);
  const noise = surface(640, 400);
  const dots = noise.createImageData(640, 400);
  THREE.MathUtils.seededRandom(318);
  for (let i = 0; i < dots.data.length; i += 4) {
    dots.data[i] = random() * 255;
    dots.data[i + 1] = random() * 255;
    dots.data[i + 2] = random() * 255;
    dots.data[i + 3] = 255;
  }
  noise.putImageData(dots, 0, 0);
  field.globalCompositeOperation = "lighter";
  for (let i = 0; i < 7; i++) {
    field.globalAlpha = .4 * .6 ** i;
    field.drawImage(noise.canvas, i * 19, i * 13, 8 * 2 ** i, 5 * 2 ** i, 0, 0, width, height);
  }
  const pixels = field.getImageData(0, 0, width, height);
  const data = pixels.data;
  const { smoothstep } = THREE.MathUtils;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const top = data[i] - 124;
      const body = data[i + 1] - 124;
      const haze = data[i + 2] - 124;
      // 厚云底部轮廓最清楚，更远的两层逐渐变软，林线处透出天光。
      const near = 1 - smoothstep(y - top * .38, 141, 155);
      const middle = 1 - smoothstep(y - body * .72, 170, 214);
      const far = 1 - smoothstep(y - haze * .72, 197, 282);
      // 沿风向错开浓云，在顶层留出深褐色间隙。中远层的轮廓保持不变。
      const drift = x + (y - 120) * .42 + (body - haze) * .74;
      const breaks = Math.sin(drift * .032) + .54 * Math.sin(x * .056 + y * .12) - top * .015;
      const gap = smoothstep(breaks, -.38, .89);
      const depth = (45.5 + top * .22 - 80 * gap) * near
        + (73 + body * .29) * middle + (70 + haze * .34) * far;
      data[i] = data[i + 1] = data[i + 2] = 10;
      data[i + 3] = Math.min(244, depth) * (1 - smoothstep(y, 284, height));
    }
  }
  field.putImageData(pixels, 0, 0);
  return field.canvas;
}

// 天幕是远离树林的独立平面，渐变和阴云不会被场景雾覆盖。
function addSky(scene) {
  const ctx = surface(3072, 1536);
  const gradient = ctx.createLinearGradient(0, 175, 0, 770);
  gradient.addColorStop(0, "#211b13");
  gradient.addColorStop(.32, "#67411c");
  gradient.addColorStop(.64, "#ad7125");
  gradient.addColorStop(.88, "#cf9d40");
  gradient.addColorStop(1, "#d2a55f");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 3072, 1536);
  const clouds = stormClouds();
  THREE.MathUtils.seededRandom(125);
  for (let i = 0; i < 54; i++) {
    const x = between(420, 2580);
    const y = between(270, 640);
    const w = between(32, 390);
    ctx.fillStyle = i % 3 ? "#29160534" : "#d1a24b1c";
    ctx.beginPath();
    ctx.moveTo(x - w * .5, y);
    ctx.lineTo(x + w * .15, y - between(1, 9));
    ctx.lineTo(x + w * .5, y - 5);
    ctx.fill();
  }
  ctx.drawImage(clouds, 0, 0, 3072, 640);
  const sky = paintedPlane(scene, ctx, 192, 96);
  sky.position.set(0, 1.95, -80);
  return sky;
}

// 钟门后的低雾只托亮林木根部，树冠仍保留清晰的纯色轮廓。
function addMist(scene) {
  const ctx = surface(2, 128);
  const fade = ctx.createLinearGradient(0, 0, 0, 128);
  fade.addColorStop(0, "#80582900");
  fade.addColorStop(.67, "#80582942");
  fade.addColorStop(1, "#80582900");
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, 2, 128);
  const mist = paintedPlane(scene, ctx, 36, 3.5);
  mist.material.transparent = true;
  mist.material.depthWrite = false;
  mist.position.set(0, 1.75, -18);
  return mist;
}

function pathX(d) {
  return .045 * d - .52 * Math.sin(d * .44);
}

// 由地面坐标落笔，石块、路缘和植被阴影随透视一起缩放。
function addTrail(scene, extension) {
  const ctx = surface(2048, 2048);
  const length = 40 + extension;
  ctx.translate(1024, 2048 * 40 / length);
  ctx.scale(2048 / 40, -2048 / length);
  ctx.fillStyle = "#191814";
  ctx.fillRect(-20, -extension, 40, length);
  for (let i = 0; i < 1800; i++) {
    const d = between(1 - extension, 28);
    const x = pathX(d) + between(-3.1, 3.1);
    ctx.fillStyle = i % 2 ? "#504b442c" : "#77614322";
    ctx.beginPath();
    ctx.ellipse(x, d, between(.18, 1.65), between(.1, .62), between(-.26, .26), 0, Math.PI * 2);
    ctx.fill();
  }
  for (let i = 0; i < 4400; i++) {
    const d = between(1 - extension, 23);
    const x = between(-5, 5);
    const w = between(.018, .34);
    ctx.fillStyle = i % 4 ? "#17130f7a" : "#cfb68037";
    ctx.beginPath();
    ctx.moveTo(x, d);
    ctx.lineTo(x + w, d + between(-.1, .1));
    ctx.lineTo(x + w * .32, d + between(.018, .072));
    ctx.fill();
  }
  // 小碎石用不规则外轮廓、受光棱线和短排线，避免重复铺砖。
  for (let i = 0; i < 380; i++) {
    const d = between(2 - extension, 17);
    const x = pathX(d) + between(-3.4, 3.4);
    const w = .018 + random() ** 5 * .22;
    ctx.save();
    ctx.translate(x, d);
    ctx.rotate(between(-.6, .6));
    ctx.scale(w, w * between(.35, 1.2));
    ctx.fillStyle = "#18130cac";
    ctx.beginPath();
    ctx.moveTo(-1.24, -.3);
    ctx.lineTo(.63, -.8);
    ctx.lineTo(1.25, .12);
    ctx.lineTo(-.6, .35);
    ctx.fill();
    ctx.fillStyle = random() < .5 ? "#494338" : "#706045";
    ctx.beginPath();
    ctx.moveTo(-1, 0);
    ctx.lineTo(-.56, .66);
    ctx.lineTo(.27, .85);
    ctx.lineTo(1, .04);
    ctx.lineTo(.55, -.38);
    ctx.lineTo(-.61, -.45);
    ctx.closePath();
    ctx.strokeStyle = "#211b12";
    ctx.lineWidth = .18;
    ctx.stroke();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-1, .1);
    ctx.lineTo(.27, .85);
    ctx.lineTo(0, 0);
    ctx.fillStyle = "#c2a97685";
    ctx.fill();
    ctx.restore();
  }
  const shade = ctx.createLinearGradient(0, 2 - extension, 0, 14);
  shade.addColorStop(0, "#0c0c0bc7");
  shade.addColorStop(.62, "#221d1528");
  shade.addColorStop(1, "#9570310f");
  ctx.fillStyle = shade;
  ctx.fillRect(-20, -extension, 40, length);
  const floor = paintedPlane(scene, ctx, 40, length, true);
  floor.rotation.x = -Math.PI / 2;
  floor.position.z = (extension - 40) / 2;
  const shadow = (x, d, radius) => {
    ctx.fillStyle = "#0c0906ab";
    ctx.beginPath();
    ctx.ellipse(x, d, radius, radius * .22, -.12, 0, Math.PI * 2);
    ctx.fill();
  };
  return { floor, shadow };
}

// 单位和布景共用上亮下暗的面片，光色由场景灯光提供。
export function makeInkPlane() {
  const plane = new THREE.PlaneGeometry();
  const shade = new THREE.Color(0.4, 0.49, 0.68);
  plane.setAttribute("color", new THREE.Float32BufferAttribute([
    1, 1, 1, 1, 1, 1, ...shade, ...shade,
  ], 3));
  return plane;
}

async function addForest(scene, shadow, approach) {
  const loader = new THREE.TextureLoader();
  const names = ["oak", "ash", "snag", "rocks", "grass", "bramble", "belfry"];
  const batches = {};
  for (const name of names) batches[name] = [];

  // d 为从原林道起点沿 -Z 方向量出的距离。所有竖片共用朝向，
  // 同一张面片上的雾浓度相同，远处只留下镂空轮廓。
  function place(name, x, d, height, brightness, mirror = false) {
    // 只移动路缘的落点，给两侧后排留位置。近处草石可以伸入 UI 背后。
    if (approach && d > 2 && d < 10) x += Math.sign(x) * (Math.abs(x) < 3.6 ? 2.3 : .95);
    batches[name].push({ x, d, height, brightness, mirror });
    if (d < 22) shadow(x, d, height * (name === "grass" ? .35 : .34));
  }

  THREE.MathUtils.seededRandom(874);
  for (const d of [38, 28, 21]) {
    for (let x = -d; x <= d; x += between(1.3, 2.65)) {
      if (d < 36 && Math.abs(x - .7) < (d === 28 ? 4.7 : 5.5)) continue;
      const h = between(4.8, 7.3) + 1.1 * Math.sin(x * .58) + Math.abs(x) * .1;
      place(random() < .48 ? "oak" : "ash", x, d + between(-1, 1), h, .055, random() < .5);
    }
  }

  for (let x = -32; x < 32; x += 2) {
    place("bramble", x, 37, between(3.6, 5.4), .09);
    place("bramble", x, 25, between(1.5, 2.8), .10);
  }

  const bellX = approach ? 3.25 : .97;
  place("belfry", bellX, 15.5, 6.1, 1);
  place("rocks", bellX - 1.73, 15, .68, .53);
  place("bramble", bellX + 1.83, 14.9, 1.08, .44);
  place("snag", -5.2, 16.4, 6.2, .48);
  place("ash", 5.8, 17, 7.8, .32, true);
  place("oak", -6.5, 12.8, 7.1, .25, true);
  place("oak", 5.4, 11.4, 6.15, .33);
  place("ash", -4.67, 9.45, 5.45, .46);
  place("snag", 4.75, 8.5, 5.7, .52, true);
  place("oak", -4.25, 6.36, 5.9, .38);
  place("ash", 4.1, 5.7, 5.62, .25, true);
  place("rocks", -3.2, 6.85, 1.14, .81);
  place("rocks", 3.78, 9.1, 1.44, .64, true);
  place("bramble", 3.22, 5.58, 1.22, .33);
  place("bramble", -3.35, 4.85, 1.03, .15, true);

  THREE.MathUtils.seededRandom(572);
  for (const side of [-1, 1]) {
    for (let i = 0; i < 28; i++) {
      const d = between(7, 21);
      place(i % 3 ? "oak" : "snag", side * between(6, 18), d, between(4, 8), .10, i % 2);
    }
    for (let i = 0; i < 58; i++) {
      const d = between(3, 23);
      const x = pathX(d) + side * between(3.45, 11);
      place(i % 5 ? "bramble" : "rocks", x, d, between(.72, 2.1), i % 3 ? .18 : .37, i % 2);
    }
    for (let i = 0; i < 210; i++) {
      const d = between(2, 18);
      const x = pathX(d) + side * (between(1.65, 7.8) + .46 * Math.sin(i * 4.6));
      place("grass", x, d, between(.15, .99), i % 3 ? .21 : .66, i % 2);
    }
  }
  for (let i = 0; i < 170; i++) {
    const d = between(2, 14);
    const x = pathX(d) + (i % 2 ? 1 : -1) * between(1.62, 3.65);
    place("grass", x, d, between(.09, .38), i % 3 ? .15 : .55, i % 5);
  }

  // 战斗镜头向后退，沿新增路段继续布景，让草石延伸到手牌背后。
  if (approach) {
    for (const side of [-1, 1]) {
      place(side < 0 ? "oak" : "ash", side * 4.7, .8, 5.9, .32, side > 0);
      if (side < 0) place("rocks", -2.8, -.65, 1.05, .58);
      else place("rocks", 2.7, .4, .68, .45, true);
      place("bramble", side * 2.15, -2, .84, .4, side < 0);
      for (let i = 0; i < 36; i++) {
        const d = between(-3, 3);
        const x = side * between(3.9, 8);
        place(i % 5 ? "bramble" : "rocks", x, d, between(.6, 1.55), between(.13, .4), i % 2);
      }
      for (let i = 0; i < 120; i++) {
        const d = between(-approach, 2);
        const x = side * (.45 + (d + approach) * .30 + between(0, 3));
        place("grass", x, d, between(.18, .82), between(.15, .58), i % 2);
      }
    }
  }

  // 每种贴图一次实例化绘制。绕 Y 轴翻面做左右变化，避免负缩放。
  const quad = makeInkPlane();
  await Promise.all(names.map(async (name) => {
    const map = await loader.loadAsync(new URL(`./assets/ink-forest/${name}.webp`, import.meta.url).href);
    map.colorSpace = THREE.SRGBColorSpace;
    const material = new THREE.MeshLambertMaterial({
      color: name === "belfry" ? "#e4e4e4" : "#b7b7b7", vertexColors: true,
      map, alphaTest: .36, side: THREE.DoubleSide, alphaToCoverage: true,
    });
    const instances = new THREE.InstancedMesh(quad, material, batches[name].length);
    const transform = new THREE.Object3D();
    batches[name].forEach(({ x, d, height, brightness, mirror }, index) => {
      transform.scale.set(height * map.image.width / map.image.height, height, 1);
      transform.rotation.y = mirror ? Math.PI : 0;
      transform.position.set(x, height / 2 - .012, -d);
      transform.updateMatrix();
      instances.setMatrixAt(index, transform.matrix);
      instances.setColorAt(index, new THREE.Color().setScalar(brightness));
    });
    scene.add(instances);
  }));
}

// 使用同一台相机绘制单位和布景，地面同时用于道具投放的射线检测。
export async function addInkForest(scene, battleCamera = null) {
  // 天幕和低雾保持原色。侧前方的暖光照到竖直面片，半球光补足背光处。
  const skylight = new THREE.HemisphereLight(0xfff5e4, 0x8e8c96, 2.1);
  const key = new THREE.DirectionalLight(0xffbf6e, 1.85);
  key.position.set(-2, 4, 6);
  scene.add(skylight, key);
  const terrain = new THREE.Group();
  const approach = battleCamera ? 5.5 : 0;
  const fog = new THREE.Fog("#3e2a15", 8 + approach, 30 + approach);
  scene.fog = fog;
  const sky = addSky(scene);
  const mist = addMist(terrain);
  // 地面覆盖滚轮拉远后的机位，避免在画面底边露出天幕。
  const { floor, shadow } = addTrail(terrain, battleCamera ? approach + 2.5 : 0);
  if (battleCamera) {
    terrain.position.set(0, -.03, battleCamera.position.z - approach);
    sky.position.set(0, -1.5, -86);
    sky.scale.setScalar(.8);
  }
  await addForest(terrain, shadow, approach);
  scene.add(terrain);
  return { fog, mist, floor };
}

// 只监听从画布开始的手势。点击仍冒泡到战斗层，拖动结束不触发选人或放置。
export function bindCameraGestures(canvas, camera, move, enabled = () => true) {
  let drag = null;
  let moved = false;
  canvas.style.touchAction = "none";
  canvas.addEventListener("pointerdown", (event) => {
    if (!event.isPrimary || event.button !== 0) return;
    moved = false;
    if (!enabled()) return;
    canvas.setPointerCapture(event.pointerId);
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, start: camera.position.clone() };
  });
  canvas.addEventListener("pointermove", (event) => {
    if (drag?.id !== event.pointerId || !enabled()) return;
    const dx = drag.x - event.clientX;
    const dy = drag.y - event.clientY;
    if (!moved && Math.hypot(dx, dy) < 5) return;
    moved = true;
    canvas.style.cursor = "grabbing";
    const scale = 7 / canvas.clientHeight;
    move(drag.start.x + dx * scale, drag.start.z + dy * scale);
  });
  canvas.addEventListener("lostpointercapture", (event) => {
    if (drag?.id !== event.pointerId) return;
    drag = null;
    canvas.style.cursor = "";
  });
  canvas.addEventListener("click", (event) => {
    if (moved) event.stopPropagation();
    moved = false;
  });
  canvas.addEventListener("wheel", (event) => {
    if (event.ctrlKey || event.metaKey || drag || !enabled()) return;
    event.preventDefault();
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? canvas.clientHeight : 1;
    move(camera.position.x, camera.position.z + event.deltaY * unit * .004);
  }, { passive: false });
}
