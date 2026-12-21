// Coordinates are local to the point of contact. All timings are visual only.
const BattleImpact = (() => {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const gold = ["#fffbea", "#ffcf78", "#f07432"];
  const steel = ["#f7ffff", "#aee5ff", "#5686ac"];
  const ember = ["#fff3cd", "#ff8951", "#bf2522"];

  // Two differently curved edges give the stroke a sharp tip at either end.
  function blade(ctx, length, bend, width, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(-length, bend);
    ctx.quadraticCurveTo(-length * .22, -bend - width, length, bend);
    ctx.quadraticCurveTo(-length * .22, -bend + width, -length, bend);
    ctx.fill();
  }

  function cut(ctx, age, angle, length, bend, width, colors) {
    const sweep = Math.min(1, age / 105);
    const fade = Math.max(0, 1 - age / 260);
    if (!fade) return;
    ctx.save();
    ctx.rotate(angle);
    ctx.translate((sweep - .68) * length * .42, 0);
    ctx.scale(.68 + .32 * sweep, fade);
    ctx.globalAlpha = fade;
    blade(ctx, length, bend, width * 2.4, "#230d0b");
    ctx.shadowBlur = 13;
    ctx.shadowColor = colors[2];
    blade(ctx, length, bend, width * 1.6, colors[2]);
    ctx.shadowBlur = 0;
    blade(ctx, length, bend, width, colors[1]);
    ctx.translate(0, -width * .18);
    blade(ctx, length, bend, width * .52, colors[0]);
    ctx.translate(-length * .16, -width * 1.4);
    blade(ctx, length * .82, bend * .8, 1.6, colors[1]);
    ctx.translate(length * .31, width * 2.9);
    blade(ctx, length * .64, bend * .56, 1, colors[0]);
    ctx.restore();
  }

  function flash(ctx, age, colors) {
    const light = Math.max(0, 1 - age / 175);
    if (!light) return;
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = light;
    const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, 80);
    glow.addColorStop(0, colors[0]);
    glow.addColorStop(.25, colors[2] + "a0");
    glow.addColorStop(1, colors[2] + "00");
    ctx.fillStyle = glow;
    ctx.fillRect(-80, -80, 160, 160);
    ctx.rotate(-.12);
    for (const length of [92, 44, 68, 33]) {
      blade(ctx, length, 0, light * 11, colors[0]);
      ctx.rotate(Math.PI / 4);
    }
    ctx.restore();
  }

  function sparks(ctx, age, colors, count) {
    // Fixed variations keep the trails coherent without consuming combat RNG.
    for (let i = 0; i < count; i++) {
      const progress = age / (270 + i * 73 % 245);
      if (progress >= 1) continue;
      const angle = i * 2.4 + .24;
      const distance = (46 + i * 47 % 132) * (1 - (1 - progress) ** 3);
      const x = Math.cos(angle) * distance;
      const y = Math.sin(angle) * distance * .74 + 42 * progress ** 2;
      const size = 1 - progress;
      ctx.save();
      ctx.globalAlpha = Math.min(1, size * 2);
      ctx.translate(x, y);
      ctx.rotate(angle + Math.cos(angle) * progress ** 2);
      const length = 1 + (5 + i * 13 % 23) * size ** 3;
      blade(ctx, length, 0, 1 + i % 3, colors[i % 3]);
      ctx.restore();
    }
  }

  function play(layer, point, kind) {
    if (reduced.matches) return;
    const large = kind === "heavy" || kind === "clash";
    const colors = kind === "guard" ? steel : kind === "hurt" || kind === "fire" ? ember : gold;
    const canvas = document.createElement("canvas");
    canvas.className = "battle-impact";
    canvas.dataset.impact = kind;
    const scale = Math.min(1.25, layer.clientHeight / 720) * (large ? 1.15 : 1);
    const size = Math.round((kind === "spark" ? 320 : 480) * scale);
    canvas.width = canvas.height = Math.round(size * Math.min(devicePixelRatio, 1.5));
    canvas.style.width = canvas.style.height = size + "px";
    canvas.style.left = point.x + "px";
    canvas.style.top = point.y + "px";
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.scale(canvas.width / 480, canvas.height / 480);
    layer.appendChild(canvas);
    const start = performance.now();
    function draw() {
      const age = performance.now() - start;
      if (!canvas.isConnected || age >= 520 || reduced.matches) {
        canvas.remove();
        return;
      }
      ctx.clearRect(-240, -240, 480, 480);
      if (kind === "clash") {
        cut(ctx, age, .77, 130, 7, 10, gold);
        cut(ctx, age, -.77, 130, 7, 10, steel);
      } else if (kind === "heavy") cut(ctx, age, .89, 181, 42, 16, colors);
      else if (kind === "sweep") cut(ctx, age, -.09, 201, -39, 10, colors);
      else if (kind === "thrust") cut(ctx, age, -.37, 161, 0, 6, colors);
      else if (kind === "slash") cut(ctx, age, -.68, 137, 26, 9, colors);
      else if (kind === "guard") cut(ctx, age, 0, 95, 47, 6, colors);
      flash(ctx, age, colors);
      sparks(ctx, age, colors, large ? 39 : 21);
      requestAnimationFrame(draw);
    }
    draw();
  }

  return { play };
})();
