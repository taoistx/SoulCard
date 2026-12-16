import * as THREE from "./vendor/three.module.js";
import { addInkForest, bindCameraGestures } from "./ink-forest.js";

const canvas = document.querySelector("canvas");
const status = document.querySelector("[role=status]");
const footer = document.querySelector("footer");
const fogButton = document.querySelector("#fog");

async function start() {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(48, 1, .1, 100);
  const { fog, mist } = await addInkForest(scene);

  // 只在视角或雾效变化时渲染。
  function render() {
    renderer.render(scene, camera);
  }
  function resize() {
    const { clientWidth, clientHeight } = canvas;
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.setSize(clientWidth, clientHeight, false);
    camera.aspect = clientWidth / clientHeight;
    camera.updateProjectionMatrix();
    render();
  }
  function move(x, z) {
    camera.position.set(THREE.MathUtils.clamp(x, -1.6, 1.6), 1.95, THREE.MathUtils.clamp(z, -3, 1));
    render();
  }
  function toggleFog() {
    scene.fog = scene.fog ? null : fog;
    mist.visible = Boolean(scene.fog);
    fogButton.setAttribute("aria-pressed", String(Boolean(scene.fog)));
    fogButton.textContent = scene.fog ? "雾效 开 · F" : "雾效 关 · F";
    render();
  }

  camera.position.y = 1.95;
  resize();
  status.hidden = true;
  footer.hidden = false;
  let timer;
  function showControls() {
    footer.classList.remove("idle");
    clearTimeout(timer);
    timer = setTimeout(() => footer.classList.add("idle"), 2700);
  }
  showControls();
  window.addEventListener("resize", resize);
  window.addEventListener("pointermove", showControls);
  canvas.addEventListener("pointerdown", showControls);
  canvas.addEventListener("wheel", showControls);
  bindCameraGestures(canvas, camera, move);
  fogButton.addEventListener("click", toggleFog);
  document.querySelector("#reset").addEventListener("click", () => move(0, 0));
  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const { x, z } = camera.position;
    switch (event.key.toLowerCase()) {
      case "arrowleft": move(x - .2, z); break;
      case "arrowright": move(x + .2, z); break;
      case "arrowup": move(x, z - .25); break;
      case "arrowdown": move(x, z + .25); break;
      case "f": if (!event.repeat) toggleFog(); break;
      case "r": move(0, 0); break;
      default: return;
    }
    event.preventDefault();
    showControls();
  });
}

start().catch((error) => {
  console.error(error);
  status.textContent = "场景加载失败，请检查浏览器是否支持 WebGL 2 及本地服务是否正常。";
});
