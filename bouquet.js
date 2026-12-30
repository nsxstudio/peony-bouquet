'use strict';

(() => {
  const { sin, cos, PI, sqrt, pow, abs, log, min, max, hypot } = Math;
  const GOLDEN_ANGLE = PI * (3 - sqrt(5));
  const WAIST_Y = -2.05;

  // Basic vector & math helpers
  const clamp = (x, lo = 0, hi = 1) => min(hi, max(lo, x));
  const smoothstep = (a, b, x) => {
    const t = clamp((x - a) / (b - a));
    return t * t * (3 - 2 * t);
  };
  const mix = (a, b, k) => [
    a[0] + (b[0] - a[0]) * k,
    a[1] + (b[1] - a[1]) * k,
    a[2] + (b[2] - a[2]) * k
  ];
  const add = (a, b, s = 1) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
  const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
  const cross = (a, b) => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0]
  ];
  const normalize = (v) => {
    const len = hypot(v[0], v[1], v[2]) || 1;
    return [v[0] / len, v[1] / len, v[2] / len];
  };

  // Deterministic PRNG so the bouquet looks identical on every device
  function createRandom(seed) {
    let s = seed;
    return () => {
      s = (s * 16807) % 2147483647;
      return s / 2147483647;
    };
  }

  // Four curated color palettes
  const THEMES = {
    peony: {
      label: 'Peony',
      flower: [1.00, 1.00, 1.00],
      paper:  [1.00, 0.92, 0.96],
      bow:    [1.00, 0.85, 0.92],
      petal:  [1.00, 0.24, 0.56],
      hot:    [1.00, 0.25, 0.60],
      dim:    [0.62, 0.16, 0.34],
      pale:   [1.00, 0.66, 0.84]
    },
    crimson: {
      label: 'Crimson',
      flower: [1.05, 0.28, 0.22],
      paper:  [0.88, 0.36, 0.32],
      bow:    [1.10, 0.72, 0.26],
      petal:  [1.00, 0.14, 0.16],
      hot:    [1.00, 0.48, 0.18],
      dim:    [0.42, 0.05, 0.08],
      pale:   [0.95, 0.42, 0.26]
    },
    lavender: {
      label: 'Lavender',
      flower: [0.76, 0.54, 1.18],
      paper:  [0.72, 0.66, 1.05],
      bow:    [0.86, 0.72, 1.12],
      petal:  [0.76, 0.42, 1.05],
      hot:    [0.86, 0.55, 1.00],
      dim:    [0.24, 0.12, 0.54],
      pale:   [0.74, 0.58, 1.00]
    },
    champagne: {
      label: 'Gold',
      flower: [1.12, 0.92, 0.68],
      paper:  [0.98, 0.84, 0.64],
      bow:    [1.12, 0.78, 0.34],
      petal:  [1.05, 0.82, 0.52],
      hot:    [1.00, 0.72, 0.28],
      dim:    [0.42, 0.24, 0.08],
      pale:   [1.00, 0.80, 0.54]
    }
  };

  // Fill a parametric surface with a grid of oriented letters
  function buildSheet(out, cols, rows, posFn, colorFn, bornFn, mode = 0) {
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const u = (i + 0.5) / cols;
        const v = (j + 0.5) / rows;
        const p = posFn(u, v);
        const du = add(posFn(u + 0.5 / cols, v), p, -1);
        const dv = add(posFn(u, v + 0.5 / rows), p, -1);
        const col = typeof colorFn === 'function' ? colorFn(u, v) : colorFn;
        const born = typeof bornFn === 'function' ? bornFn(u, v) : bornFn;
        out.letter(p, du, dv, col, born, mode);
      }
    }
  }

  // Build a single multi-layered peony oriented along `axis` at `origin`
  function buildPeony(out, rand, origin, axis, flowerSize, startTime, paleAmount, spinAngle) {
    const zAxis = normalize(axis);
    const refUp = abs(zAxis[1]) > 0.96 ? [0, 0, 1] : [0, 1, 0];
    const xBase = normalize(cross(refUp, zAxis));
    const yBase = cross(zAxis, xBase);

    const cs = cos(spinAngle);
    const sn = sin(spinAngle);
    const xAxis = add(scale(xBase, cs), yBase, sn);
    const yAxis = add(scale(xBase, -sn), yBase, cs);

    const toWorld = (local) => add(
      add(add(origin, xAxis, local[0] * flowerSize), yAxis, local[1] * flowerSize),
      zAxis, local[2] * flowerSize
    );

    const deepPink = [0.42, 0.00, 0.13];
    const midPink  = [1.00, 0.08, 0.48];
    const tipPink  = [1.00, 0.42, 0.74];
    const softTint = [1.00, 0.58, 0.78];

    const petalCount = 38;
    const rad = PI / 180;

    for (let n = 0; n < petalCount; n++) {
      const q = (n + 0.5) / petalCount;
      const length = (0.34 + 0.72 * pow(q, 0.8)) * (0.94 + 0.12 * rand());
      const halfW  = 0.19 + 0.44 * pow(q, 0.9);
      const az     = n * GOLDEN_ANGLE + (rand() - 0.5) * 0.22;
      const phase  = rand() * 6.28;
      const ca = cos(az);
      const sa = sin(az);

      // Open peony cup angles
      const baseAng = rad * (84 - 72 * pow(q, 1.2));
      const tipAng  = rad * (138 - 80 * pow(q, 1.7));
      const turn    = (tipAng - baseAng) || 0.001;
      const rho     = 0.26 + 0.62 * q;

      const cols = q < 0.35 ? 4 : 5;
      const rows = q < 0.35 ? 4 : 5;

      const petalPos = (u, v) => {
        const yn = clamp(v, 0.02, 0.98);
        const tipFade = clamp((yn - 0.60) / 0.40);
        const edge = halfW * sqrt(yn) * sqrt(max(0.01, 1 - tipFade * tipFade));
        const x = (u * 2 - 1) * edge;
        const y = yn * length * (1 - 0.08 * abs(sin(2.6 * x / halfW + phase)));

        const a = baseAng + turn * (y / length);
        let r = 0.02 + 0.10 * q + (length / turn) * (sin(a) - sin(baseAng));
        let h = 0.05 * (1 - q) + (length / turn) * (cos(baseAng) - cos(a));

        const side = rho * sin(x / rho);
        let lift = rho * (1 - cos(x / rho));
        const ruffle = pow(y / length, 2.4) * (
          0.034 * sin(7 * x / halfW + phase) +
          0.016 * sin(15 * x / halfW + 2 * phase)
        );
        lift += ruffle;

        r -= sin(a) * lift;
        h += cos(a) * lift;
        return toWorld([r * ca + side * sa, r * sa - side * ca, h]);
      };

      const petalColor = (u, v) => {
        const k = pow(clamp(v), 1.5);
        let col = mix(deepPink, midPink, clamp(k * 1.7));
        const rim = clamp((k - 0.62) / 0.38);
        col = mix(col, tipPink, rim * 0.85);
        const vein = pow(sin((u * 2 - 1) * 12 + phase), 2);
        col = scale(col, 0.80 + 0.20 * vein);
        if (paleAmount > 0) {
          const peak = max(col[0], col[1], col[2]);
          col = mix(col, scale(softTint, peak), paleAmount);
        }
        return col;
      };

      const petalBorn = (u, v) => startTime + 1.55 * (0.75 * v + 0.25 * (1 - q));
      buildSheet(out, cols, rows, petalPos, petalColor, petalBorn, 1);
    }
  }

  // Build a curved stem crossing through the waist up to a flower
  function buildStem(out, flowerOrigin, axis, startTime) {
    const dir = normalize(axis);
    const p0 = [-0.22 * flowerOrigin[0], WAIST_Y - 1.05, -0.22 * flowerOrigin[2]];
    const p1 = [0.06 * flowerOrigin[0], WAIST_Y + 0.15, 0.06 * flowerOrigin[2]];
    const p2 = [0.58 * flowerOrigin[0], flowerOrigin[1] - 0.85, 0.58 * flowerOrigin[2]];
    const p3 = add(flowerOrigin, dir, -0.12);

    const sampleBezier = (t) => {
      const m = 1 - t;
      const b0 = m * m * m;
      const b1 = 3 * m * m * t;
      const b2 = 3 * m * t * t;
      const b3 = t * t * t;
      return [
        b0 * p0[0] + b1 * p1[0] + b2 * p2[0] + b3 * p3[0],
        b0 * p0[1] + b1 * p1[1] + b2 * p2[1] + b3 * p3[1],
        b0 * p0[2] + b1 * p1[2] + b2 * p2[2] + b3 * p3[2]
      ];
    };

    const radius = 0.032;
    const stemGreen = [0.05, 0.62, 0.30];

    buildSheet(
      out,
      26,
      4,
      (u, v) => {
        const mid = sampleBezier(clamp(u, 0, 1));
        const theta = v * 2 * PI;
        return [mid[0] - radius * sin(theta), mid[1], mid[2] + radius * cos(theta)];
      },
      stemGreen,
      (u) => startTime + u * 1.4,
      0
    );
  }

  // Build an outward-curving leaf oriented cleanly around the 360-degree rim
  function buildLeaf(out, origin, direction, length, curl, startTime) {
    const d = normalize(direction);
    const s = normalize(cross([0, 1, 0], d));
    const n = cross(s, d);
    const width = 0.28;

    buildSheet(
      out,
      5,
      9,
      (u, v) => {
        const t = clamp(v, 0.02, 0.98);
        const edge = width * pow(sin(PI * pow(t, 0.8)), 0.8);
        const x = (u * 2 - 1) * edge;
        const y = t * length;
        const up = curl * t * t - 0.50 * abs(x) * (1 - 0.5 * t) + 0.02 * sin(16 * t);
        return add(add(add(origin, d, y), s, x), n, -up);
      },
      (u, v) => {
        const x = (u * 2 - 1) * width;
        const vein = Math.exp(-pow(x / 0.04, 2)) + 0.35 * max(0, sin((v * length - abs(x)) * 36));
        return [0.02 + 0.10 * vein, 0.27 + 0.34 * vein, 0.15 + 0.20 * vein];
      },
      (u, v) => startTime + 1.1 * v,
      0
    );
  }

  // Build a symmetrical 360-degree pleated wrapping cone
  function buildWrapper(out, startTime, duration) {
    const height = 2.05;
    buildSheet(
      out,
      56,
      20,
      (u, v) => {
        const th = (u * 2 - 1) * PI;
        const fold = sin(th * 12) * 0.045 + sin(th * 6 + 1) * 0.04;
        const r = 0.21 + 1.38 * pow(v, 1.12) + fold * (0.25 + v);
        const y = WAIST_Y + v * height * 0.92 + 0.04 * v * sin(th * 10);
        return [r * sin(th), y, r * cos(th)];
      },
      (u, v) => {
        const stripe = 0.74 + 0.26 * sin((u * 2 - 1) * PI * 12);
        const col = mix([0.85, 0.30, 0.48], [1.30, 0.85, 1.00], v * 0.8);
        return scale(col, stripe);
      },
      (u, v) => startTime + duration * v,
      2
    );
  }

  // Build a 360-degree satin waist band plus a front ribbon bow
  function buildRibbonBow(out, startTime) {
    const zFront = 0.26;
    const baseColor = [1.0, 0.64, 0.78];

    // Full 360-degree collar band around the waist
    buildSheet(
      out,
      30,
      4,
      (u, v) => {
        const th = (u * 2 - 1) * PI;
        const r = 0.245 + 0.008 * sin(th * 6);
        const y = WAIST_Y + (v - 0.5) * 0.20;
        return [r * sin(th), y, r * cos(th)];
      },
      (u, v) => {
        const edge = abs(v * 2 - 1) > 0.78 ? 0.35 : 0;
        return scale(baseColor, 0.95 + edge);
      },
      (u) => startTime + 0.6 * abs(u * 2 - 1),
      3
    );

    const addRibbon = (curveFn, halfFn, cols, rows, tone, start, duration) => {
      buildSheet(
        out,
        cols,
        rows,
        (u, v) => {
          const [pt, widthVec] = curveFn(v);
          const offset = (u * 2 - 1) * halfFn(v);
          return add(pt, widthVec, offset);
        },
        (u, v) => {
          const shine = 0.58 + 0.42 * pow(sin(v * 9 + 0.8), 2);
          const edge = abs(u * 2 - 1) > 0.8 ? 0.45 : 0;
          return scale(baseColor, (shine + edge) * tone);
        },
        (u, v) => start + duration * v,
        3
      );
    };

    for (const side of [-1, 1]) {
      // Bow loop
      addRibbon(
        (t) => {
          const a = pow(max(0, sin(PI * t)), 0.8);
          return [
            [side * 0.74 * a, WAIST_Y + 0.20 * a - 0.02, zFront + 0.20 * sin(2 * PI * t)],
            [-0.22 * side, 1.0, 0.15]
          ];
        },
        (t) => 0.05 + 0.17 * sin(PI * t),
        4, 24, 1.0, startTime + 0.25, 1.4
      );

      // Hanging tail
      addRibbon(
        (t) => [
          [side * (0.05 + 0.40 * t + 0.06 * sin(t * 7)), WAIST_Y - 1.10 * t, zFront + 0.05 + 0.07 * sin(t * 9)],
          [1.0, 0.25 * side, 0.35]
        ],
        (t) => 0.05 + 0.055 * t,
        4, 18, 0.88, startTime + 0.4, 1.2
      );
    }

    // Center knot
    addRibbon(
      (t) => {
        const a = (t - 0.5) * 3.0;
        return [[0, WAIST_Y + 0.11 * sin(a), zFront + 0.10 + 0.09 * cos(a)], [1, 0, 0]];
      },
      () => 0.085,
      4, 10, 1.15, startTime, 0.4
    );
  }

  // Runtime state returned to engine.js each frame
  const look = {
    tint: new Float32Array(24).fill(1),
    hot: new Float32Array([1.0, 0.25, 0.60]),
    dim: new Float32Array(3),
    pale: new Float32Array(3),
    time: 0
  };

  let loosePetals = [];
  let tourPath = [];
  let orbitPath = [];

  const bouquetScene = {
    id: 'bouquet',
    name: 'Peony Bouquet',
    themes: THEMES,

    init(out) {
      const rand = createRandom(7);
      const flowers = [];

      // 1. Crown hero peony — blooms immediately on frame 1 so there is zero empty intro
      flowers.push({
        origin: [0.0, 1.15, 0.0],
        axis: [0.0, 0.96, 0.28],
        size: 0.92,
        flowerStart: -0.35,
        stemStart: 1.0,
        pale: 0.00
      });

      // 2. Upper ring: 6 peonies spaced evenly around 360 degrees
      for (let i = 0; i < 6; i++) {
        const a = (i * PI) / 3;
        flowers.push({
          origin: [0.84 * sin(a), 0.72, 0.84 * cos(a)],
          axis: [0.78 * sin(a), 0.68, 0.78 * cos(a)],
          size: 0.82,
          flowerStart: 0.35 + i * 0.26,
          stemStart: 1.3 + i * 0.18,
          pale: i % 2 === 0 ? 0.08 : 0.24
        });
      }

      // 3. Lower ring: 6 offset peonies filling every gap around 360 degrees
      for (let i = 0; i < 6; i++) {
        const a = ((i + 0.5) * PI) / 3;
        flowers.push({
          origin: [1.22 * sin(a), 0.16, 1.22 * cos(a)],
          axis: [0.98 * sin(a), 0.28, 0.98 * cos(a)],
          size: 0.78,
          flowerStart: 1.15 + i * 0.28,
          stemStart: 1.8 + i * 0.20,
          pale: i % 2 === 0 ? 0.28 : 0.06
        });
      }

      flowers.forEach((f, idx) => {
        buildPeony(out, rand, f.origin, f.axis, f.size, f.flowerStart, f.pale, 1.3 * idx);
        buildStem(out, f.origin, f.axis, f.stemStart);
      });

      // 12 leaves evenly framing the 360-degree rim
      for (let i = 0; i < 12; i++) {
        const a = ((i + 0.25) * 2 * PI) / 12;
        buildLeaf(
          out,
          [1.02 * sin(a), -0.14, 1.02 * cos(a)],
          [0.92 * sin(a), 0.42, 0.92 * cos(a)],
          1.05,
          0.26,
          2.8 + (i % 4) * 0.32
        );
      }

      buildWrapper(out, 2.6, 2.8);
      buildRibbonBow(out, 4.4);

      // Drifting loose petals for the live batch
      loosePetals = [];
      for (let i = 0; i < 34; i++) {
        loosePetals.push({
          x0: (rand() < 0.5 ? -1 : 1) * (1.2 + rand() * 1.7),
          z0: -1.6 + rand() * 3.2,
          start: 2.0 + rand() * 10.5,
          speed: 0.58 + rand() * 0.44,
          phase: rand() * 6.28,
          size: 0.055 + rand() * 0.045
        });
      }

      // Snappy cinematic hook:
      // Starts tight on the bursting hero peony, spirals out quickly around the 360-degree dome,
      // and lands cleanly on the front hero angle for the final upward light wave.
      tourPath = [
        [0.0,   0.000, 0.72, log(1.85), 0.0,  1.05, 0.05],
        [1.6,   0.950, 0.58, log(3.15), 0.0,  0.72, 0.00],
        [3.8,   2.350, 0.36, log(5.40), 0.0,  0.15, 0.00],
        [6.5,   3.850, 0.22, log(7.40), 0.0, -0.35, 0.00],
        [9.8,   5.350, 0.16, log(8.15), 0.0, -0.48, 0.00],
        [12.6,  6.283, 0.14, log(7.80), 0.0, -0.48, 0.00],
        [15.0,  6.440, 0.16, log(7.35), 0.0, -0.44, 0.00]
      ];

      // Smooth 360-degree showcase orbit when Auto is toggled off
      orbitPath = [0, 1, 2, 3, 4].map((i) => [
        i * 3.75,
        (i * PI) / 2,
        0.16,
        log(7.8),
        0.0, -0.45, 0.0
      ]);
    },

    update(live, t, themeId) {
      const palette = THEMES[themeId] || THEMES.peony;
      look.time = t;

      // Mode 0: stems/leaves (natural green), 1: flowers, 2: paper, 3: bow, 4: loose petals
      look.tint.set([1, 1, 1], 0);
      look.tint.set(palette.flower, 3);
      look.tint.set(palette.paper, 6);
      look.tint.set(palette.bow, 9);
      look.tint.set(palette.petal, 12);

      look.hot.set(palette.hot);
      look.dim.set(palette.dim);
      look.pale.set(palette.pale);

      // Animate floating loose petals
      for (let i = 0; i < loosePetals.length; i++) {
        const p = loosePetals[i];
        const age = t - p.start;
        const y = 3.3 - p.speed * age;
        if (age < 0 || y < -4.2 || y > 3.3) continue;

        const fade = smoothstep(0, 0.5, age) * smoothstep(-4.2, -3.4, y);
        const x = p.x0 + 0.28 * sin(t * 0.9 + p.phase);
        const z = p.z0 + 0.14 * cos(t * 0.7 + p.phase);
        const spinA = p.phase + t * 1.1;
        const spinB = p.phase * 2 + t * 0.8;
        const sz = p.size * fade;

        live.t = i * 5;
        live.put(
          x, y, z,
          cos(spinA) * sz, sin(spinA) * cos(spinB) * sz, sin(spinA) * sin(spinB) * sz,
          -sin(spinA) * sz * 0.65, cos(spinA) * sz * 0.65, cos(spinB) * sz * 0.45,
          1.0, 1.0, 1.0, 4
        );
      }

      return look;
    },

    getCamera(t, autoTour) {
      return autoTour ? tourPath : orbitPath;
    }
  };

  window.BOUQUET_SCENE = bouquetScene;
})();
