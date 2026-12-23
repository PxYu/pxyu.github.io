// Civ-style hex map that unfolds from the globe and retraces the career path.
(function () {
  const panel = document.getElementById('world-map');
  const canvas = document.getElementById('world-map-canvas');
  if (!panel || !canvas) return;

  const toggles = document.querySelectorAll('[data-map-toggle]');
  const scroller = panel.querySelector('.world-map-scroll');
  const stage = panel.querySelector('.world-map-stage');
  const log = panel.querySelector('.world-map-log');
  const nextButton = panel.querySelector('.world-map-next');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  // Equirectangular view split in Central Asia, so the Wuhan-Amherst-Lincoln
  // route crosses both oceans without leaving the map.
  const WEST = 55, NORTH = 76;
  const W = 440, H = 161, SCALE = W / 360;
  const HEX_W = 8, ROW_H = 7;
  const COLS = W / HEX_W + 1, ROWS = H / ROW_H + 1;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  const toPixel = (lat, lng) => ({
    x: ((lng - WEST + 360) % 360) * SCALE,
    y: Math.max(0, Math.min(H - 1, (NORTH - lat) * SCALE)),
  });
  const center = (hex) => {
    const row = Math.floor(hex / COLS);
    return { x: (hex % COLS) * HEX_W + (row % 2) * HEX_W / 2, y: row * ROW_H };
  };
  const hexAt = (x, y) => {
    let best = 0, bestDistance = Infinity;
    const near = Math.round(y / ROW_H);
    for (let row = Math.max(0, near - 1); row <= Math.min(ROWS - 1, near + 1); row++) {
      const col = Math.max(0, Math.min(COLS - 1, Math.round((x - (row % 2) * HEX_W / 2) / HEX_W)));
      const c = center(row * COLS + col);
      const d = (c.x - x) ** 2 + (c.y - y) ** 2;
      if (d < bestDistance) { bestDistance = d; best = row * COLS + col; }
    }
    return best;
  };
  const hexDistance = (a, b) => {
    const rowA = Math.floor(a / COLS), rowB = Math.floor(b / COLS);
    const dy = Math.abs(rowA - rowB);
    const dx = Math.abs(center(a).x - center(b).x) / HEX_W;
    return Math.max(dy, dx + dy / 2);
  };
  const hash = (n) => {
    const v = Math.sin(n * 127.1) * 43758.5453;
    return v - Math.floor(v);
  };

  const owner = new Uint16Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) owner[y * W + x] = hexAt(x, y);
  }

  const COLORS = {
    ocean: [47, 111, 158], coast: [84, 160, 190], grass: [116, 168, 84],
    plains: [186, 183, 92], desert: [226, 200, 128], jungle: [66, 132, 76],
    tundra: [156, 158, 128], snow: [232, 238, 240],
  };
  const PARCHMENT = [226, 205, 160];

  // [south, north, west, east]
  const DESERTS = [[16, 32, -17, 35], [14, 33, 35, 58], [38, 46, 78, 110], [27, 38, -118, -104], [-31, -19, 118, 142]];
  const MOUNTAINS = [[27, 38, 72, 100], [37, 58, -122, -106], [-50, 8, -78, -67], [43, 48, 5, 15]];
  const inside = (boxes, lat, lng) => boxes.some(([s, n, w, e]) => lat >= s && lat <= n && lng >= w && lng <= e);

  let terrain = null;
  const features = {};
  const buildTerrain = (land) => {
    const mask = document.createElement('canvas');
    mask.width = W;
    mask.height = H;
    const m = mask.getContext('2d');
    m.beginPath();
    const polygons = land.type === 'MultiPolygon' ? land.coordinates : [land.coordinates];
    [0, 360].forEach((shift) => polygons.forEach((polygon) => polygon.forEach((ring) => {
      ring.forEach(([lng, lat], i) => {
        m[i ? 'lineTo' : 'moveTo']((lng + shift - WEST) * SCALE, (NORTH - lat) * SCALE);
      });
      m.closePath();
    })));
    m.fill('evenodd');
    const alpha = m.getImageData(0, 0, W, H).data;

    const count = COLS * ROWS;
    const covered = new Float32Array(count), total = new Float32Array(count);
    owner.forEach((hex, p) => { covered[hex] += alpha[p * 4 + 3] / 255; total[hex] += 1; });
    const isLand = Array.from(covered, (c, hex) => c / total[hex] > 0.42);
    stops.forEach((stop) => { isLand[stop.hex] = true; });

    terrain = isLand.map((landHere, hex) => {
      if (!landHere) {
        return isLand.some((other, n) => other && hexDistance(hex, n) <= 1) ? 'coast' : 'ocean';
      }
      const c = center(hex);
      const lat = NORTH - c.y / SCALE;
      const lng = ((c.x / SCALE + WEST + 180) % 360) - 180;
      const roll = hash(hex);
      if (inside(MOUNTAINS, lat, lng) && roll < 0.6) features[hex] = 'mountain';
      else if (Math.abs(lat) < 62 && !inside(DESERTS, lat, lng) && roll > 0.62) features[hex] = 'tree';
      if (lat > 68) return 'snow';
      if (lat > 58) return 'tundra';
      if (inside(DESERTS, lat, lng)) return 'desert';
      if (Math.abs(lat) < 11) return 'jungle';
      return hash(hex + 999) < 0.35 ? 'plains' : 'grass';
    });
  };

  const stops = [
    { lat: 30.59, lng: 114.31, name: 'Wuhan', when: 'Home', text: 'Born in Wuhan, China.', sight: 2 },
    { lat: 30.59, lng: 114.31, name: 'Wuhan', when: '2014', text: 'Started my B.Eng. at Wuhan University.', sight: 4 },
    { lat: 42.39, lng: -72.53, name: 'UMass Amherst', when: '2018', text: 'Crossed the Pacific for my MS/PhD at UMass Amherst.' },
    { lat: 53.23, lng: -0.54, name: 'Lincoln, UK', when: 'Late PhD', text: 'Lived in Lincoln, England.' },
    { lat: 37.45, lng: -122.18, name: 'Snowflake', when: '2024', below: true, text: 'Joined Snowflake.' },
  ];
  const locate = (stop) => { stop.hex = hexAt(...Object.values(toPixel(stop.lat, stop.lng))); };
  stops.forEach(locate);

  const SPRITES = {
    mountain: { at: [-3, -3], rows: ['...w...', '..wws..', '..mss..', '.mmmss.', 'mmmmsss'] },
    tree: { at: [-2, -2], rows: ['.g...', 'ggg.g', '.kggg', '...k.'] },
    city: { at: [-4, -5], rows: ['...r.....', '..rrr....', '.rrrrr.r.', '.owwworrr', '.owkwowwo', '.owkwowko', '.ooooooo.'] },
    settler: { at: [-2, -6], rows: ['.pp..', '.pppp', '.pp..', '.k...', 'ooo..', 'owo..', 'ooo..'] },
    boat: { at: [-4, -6], rows: ['...ow....', '...oww...', '...owww..', '...o.....', 'kkkkkkkkk', '.kkkkkkk.'] },
  };
  const INK = { w: '#fffaf0', s: '#6d6a70', m: '#98949a', g: '#2f6b41', k: '#6b4630', o: '#26303f', p: '#7a4fb0', r: '#7a4fb0' };
  const drawSprite = (name, { x, y }, roof) => {
    const { at, rows } = SPRITES[name];
    rows.forEach((row, dy) => [...row].forEach((key, dx) => {
      if (key === '.') return;
      ctx.fillStyle = key === 'r' && roof ? roof : INK[key];
      ctx.fillRect(Math.round(x) + at[0] + dx, Math.round(y) + at[1] + dy, 1, 1);
    }));
  };

  let route = [];
  let settled = 0;
  let unit = null;
  let timer = null;
  const revealed = new Set();

  const PURPLE = [122, 79, 176], RED = [200, 72, 60];
  const territoryOf = (hex) => {
    for (let i = 0; i < settled; i++) {
      if (hexDistance(route[i].hex, hex) <= 1) return route[i].visitor ? RED : PURPLE;
    }
    return null;
  };

  const draw = () => {
    const image = ctx.createImageData(W, H);
    const territory = Array.from({ length: COLS * ROWS }, (_, hex) => territoryOf(hex));
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const p = y * W + x;
        const hex = owner[p];
        const seen = revealed.has(hex);
        const right = x + 1 < W ? owner[p + 1] : hex;
        const down = y + 1 < H ? owner[p + W] : hex;
        const left = x ? owner[p - 1] : hex;
        const up = y ? owner[p - W] : hex;
        let color = seen ? COLORS[terrain[hex]] : PARCHMENT;
        let light = seen ? 0.95 + hash(hex + 7) * 0.1 : 0.96 + hash(hex + 7) * 0.07;
        if (right !== hex || down !== hex) light *= seen ? 0.86 : 0.93;
        const mine = territory[hex];
        if (mine && [right, down, left, up].some((n) => territory[n] !== mine)) {
          color = mine;
          light = 1;
        }
        for (let i = 0; i < 3; i++) image.data[p * 4 + i] = color[i] * light;
        image.data[p * 4 + 3] = 255;
      }
    }
    ctx.putImageData(image, 0, 0);
    const cities = route.slice(0, settled);
    revealed.forEach((hex) => {
      if (features[hex] && !cities.some((c) => c.hex === hex)) drawSprite(features[hex], center(hex));
    });
    cities.forEach((c) => drawSprite('city', center(c.hex), c.visitor && '#c8483c'));
    if (unit !== null) {
      drawSprite(/ocean|coast/.test(terrain[unit]) ? 'boat' : 'settler', center(unit));
    }
  };

  const reveal = (hex, radius) => {
    for (let n = 0; n < COLS * ROWS; n++) if (hexDistance(hex, n) <= radius) revealed.add(n);
  };

  const follow = (hex) => {
    scroller.scrollLeft = center(hex).x / W * stage.offsetWidth - scroller.clientWidth / 2;
  };

  // The finale: a satellite sweep lifts the fog from the whole world.
  const revealWorld = (hex) => {
    let radius = reducedMotion.matches ? COLS : 3;
    timer = window.setInterval(() => {
      radius += 2;
      reveal(hex, radius);
      draw();
      if (radius >= COLS) window.clearInterval(timer);
    }, 60);
  };

  const addLabel = (stop, c) => {
    const label = document.createElement('span');
    label.className = `world-map-label${stop.below ? ' is-below' : ''}${stop.visitor ? ' is-visitor' : ''}`;
    label.textContent = stop.name;
    label.style.left = `${c.x / W * 100}%`;
    label.style.top = `${c.y / H * 100}%`;
    stage.appendChild(label);
  };

  const settle = () => {
    const stop = route[settled];
    settled += 1;
    unit = null;
    reveal(stop.hex, stop.sight || 3);
    const sameCity = settled > 1 && !stop.visitor && route[settled - 2].hex === stop.hex;
    if (!sameCity) addLabel(stop, center(stop.hex));
    log.innerHTML = '<span class="meta"></span> <span></span>';
    log.firstChild.textContent = stop.when;
    log.lastChild.textContent = stop.text;
    nextButton.disabled = false;
    nextButton.textContent = settled < route.length ? 'Next turn' : 'Replay';
    follow(stop.hex);
    draw();
    if (settled === route.length) revealWorld(stop.hex);
  };

  const travel = () => {
    const from = center(route[settled - 1].hex);
    const target = route[settled];
    const to = center(target.hex);
    const steps = Math.ceil(hexDistance(route[settled - 1].hex, target.hex));
    if (reducedMotion.matches || !steps) {
      for (let i = 1; i <= steps; i++) {
        reveal(hexAt(from.x + (to.x - from.x) * i / steps, from.y + (to.y - from.y) * i / steps), 2);
      }
      settle();
      return;
    }
    nextButton.disabled = true;
    let step = 0;
    timer = window.setInterval(() => {
      step += 1;
      unit = hexAt(from.x + (to.x - from.x) * step / steps, from.y + (to.y - from.y) * step / steps);
      reveal(unit, 2);
      follow(unit);
      if (step < steps) {
        draw();
        return;
      }
      window.clearInterval(timer);
      settle();
    }, 90);
  };

  const start = () => {
    window.clearInterval(timer);
    revealed.clear();
    settled = 0;
    stage.querySelectorAll('.world-map-label').forEach((label) => label.remove());
    route = stops.slice();
    const visitor = window.visitorLocation;
    if (visitor) {
      const stop = { ...visitor, visitor: true, name: 'You', when: 'Today' };
      locate(stop);
      const nearest = stops.reduce((a, b) => (hexDistance(a.hex, stop.hex) <= hexDistance(b.hex, stop.hex) ? a : b));
      stop.below = !nearest.below;
      stop.text = visitor.place ? `A visitor from ${visitor.place} has arrived!` : 'A new visitor has arrived!';
      route.push(stop);
    }
    settle();
  };

  let loading = null;
  const load = () => {
    loading = loading || fetch('./land-110m.json')
      .then((r) => r.json())
      .then((world) => {
        const land = topojson.feature(world, world.objects.land);
        buildTerrain((land.features ? land.features[0] : land).geometry);
      })
      .catch((error) => { loading = null; throw error; });
    return loading;
  };

  const mapButtons = document.querySelectorAll('.map-button');
  mapButtons.forEach((b) => b.classList.add('is-new'));

  const setOpen = (open) => {
    mapButtons.forEach((b) => {
      b.classList.remove('is-new');
      b.textContent = open ? 'Close map' : 'Explore my map';
    });
    panel.hidden = !open;
    toggles.forEach((t) => t.setAttribute('aria-expanded', String(open)));
    if (!open) window.clearInterval(timer);
  };

  toggles.forEach((toggle) => toggle.addEventListener('click', async () => {
    if (!panel.hidden) {
      setOpen(false);
      return;
    }
    try {
      await load();
    } catch {
      return;
    }
    setOpen(true);
    start();
    panel.scrollIntoView({ block: 'nearest', behavior: reducedMotion.matches ? 'auto' : 'smooth' });
  }));

  panel.querySelector('.world-map-close').addEventListener('click', () => {
    setOpen(false);
    const visible = [...toggles].find((t) => t.offsetParent);
    if (visible) visible.focus({ preventScroll: true });
  });
  nextButton.addEventListener('click', () => (settled < route.length ? travel() : start()));
})();
