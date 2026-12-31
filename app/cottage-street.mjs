import {
  Scene,
  PerspectiveCamera,
  WebGLRenderer,
  Group,
  Mesh,
  InstancedBufferGeometry,
  InstancedBufferAttribute,
  BufferAttribute,
  SphereGeometry,
  CapsuleGeometry,
  TorusGeometry,
  CylinderGeometry,
  TubeGeometry,
  ExtrudeGeometry,
  PlaneGeometry,
  Shape,
  CatmullRomCurve3,
  Vector2,
  Vector3,
  Color,
  MeshStandardMaterial,
  MeshPhysicalMaterial,
  ShadowMaterial,
  DirectionalLight,
  HemisphereLight,
  PMREMGenerator,
  PCFSoftShadowMap,
  ACESFilmicToneMapping,
  SRGBColorSpace,
  MathUtils,
  Data3DTexture,
  UnsignedByteType,
  LinearFilter,
  RepeatWrapping,
  RGFormat,
  RGBAFormat,
} from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";

// The street on the home page. Loaded only there, after the still picture is on screen.
const houses = [
  { roof: "#C5603A", wall: "#F6DDB9", chim: "#1E5A66", x: -5.3, z: -0.9, s: 0.84 },
  { roof: "#D99A2B", wall: "#F3E3CC", chim: "#8A4A22", x: -2.8, z: -0.1, s: 0.94 },
  { key: true, x: 0.05, z: 0.55, s: 1.12 },
  { roof: "#1E6A7A", wall: "#F6DDB9", chim: "#C5603A", x: 2.95, z: -0.1, s: 0.94 },
  { roof: "#58C9A8", wall: "#FBEBD3", chim: "#C5603A", x: 5.5, z: -0.9, s: 0.84 },
].map(house => ({ ...house, y: (house.s - 1) * 1.32, rest: [-house.x * 0.12, -0.15] }));
const furLayers = 14;

const V = (x, y, z) => new Vector3(x, y, z);
// Rounded shapes: push a sphere's points out along rays until they meet the shape.
function solid(sdf, seg = 80, c = V(0, 0, 0)) {
  const g = mergeVertices(
    new SphereGeometry(1, seg, Math.round(seg * 0.7)).deleteAttribute("uv").deleteAttribute("normal"),
  );
  const p = g.attributes.position,
    n = new Float32Array(p.count * 3),
    d = V(),
    q = V(),
    e = 0.004;
  for (let i = 0; i < p.count; i++) {
    d.fromBufferAttribute(p, i).normalize();
    let t = 4;
    for (let k = 0; k < 70; k++) {
      q.copy(d).multiplyScalar(t).add(c);
      const s = sdf(q.x, q.y, q.z);
      t -= s * 0.8;
      if (Math.abs(s) < 0.0004) break;
    }
    q.copy(d).multiplyScalar(t).add(c);
    p.setXYZ(i, q.x, q.y, q.z);
    const nx = sdf(q.x + e, q.y, q.z) - sdf(q.x - e, q.y, q.z),
      ny = sdf(q.x, q.y + e, q.z) - sdf(q.x, q.y - e, q.z),
      nz = sdf(q.x, q.y, q.z + e) - sdf(q.x, q.y, q.z - e),
      l = Math.hypot(nx, ny, nz) || 1;
    n.set([nx / l, ny / l, nz / l], i * 3);
  }
  g.setAttribute("normal", new BufferAttribute(n, 3));
  return g;
}
const box = (w, h, d, r) => (x, y, z) => {
  const a = Math.abs(x) - w + r,
    b = Math.abs(y) - h + r,
    c = Math.abs(z) - d + r;
  return Math.hypot(Math.max(a, 0), Math.max(b, 0), Math.max(c, 0)) + Math.min(Math.max(a, b, c), 0) - r;
};
function gable(w, h, d, r) {
  // triangle prism, apex up, base at y=0
  const W = w - r * 1.6,
    H = h - r * 1.9,
    L = Math.hypot(W, H);
  return (x, y, z) => {
    x = Math.abs(x);
    y -= r;
    const n1 = (x * H + (y - H) * W) / L,
      n2 = -y;
    let dd;
    if (n1 < 0 && n2 < 0) dd = Math.max(n1, n2);
    else {
      const seg = (ax, ay, bx, by) => {
        const t = Math.min(
          1,
          Math.max(0, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)),
        );
        return Math.hypot(x - ax - (bx - ax) * t, y - ay - (by - ay) * t);
      };
      dd = Math.min(seg(0, H, W, 0), seg(0, 0, W, 0));
    }
    const dz = Math.abs(z) - d + r;
    return Math.hypot(Math.max(dd, 0), Math.max(dz, 0)) + Math.min(Math.max(dd, dz), 0) - r;
  };
}
const FUR = `
precision highp sampler3D;uniform sampler3D tCell;uniform sampler3D tNoise;
`;
let baked;
function bake() {
  if (baked) return baked;
  let q = 1234567;
  const rnd = () => {
    q = (q * 1664525 + 1013904223) >>> 0;
    return q / 4294967296;
  };
  const N = 96,
    C = 12,
    K = N / C,
    pts = new Float32Array(C * C * C * 3).map(rnd),
    d = new Uint8Array(N * N * N * 2);
  let w = 0;
  for (let z = 0; z < N; z++)
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++) {
        const px = (x + 0.5) / K,
          py = (y + 0.5) / K,
          pz = (z + 0.5) / K,
          ix = px | 0,
          iy = py | 0,
          iz = pz | 0;
        let b = 9,
          id = 0;
        for (let c = -1; c < 2; c++)
          for (let e = -1; e < 2; e++)
            for (let a = -1; a < 2; a++) {
              const k = (((iz + c + C) % C) * C * C + ((iy + e + C) % C) * C + ((ix + a + C) % C)) * 3,
                X = ix + a + pts[k] - px,
                Y = iy + e + pts[k + 1] - py,
                Z = iz + c + pts[k + 2] - pz,
                D = X * X + Y * Y + Z * Z;
              if (D < b) {
                b = D;
                id = pts[k];
              }
            }
        d[w++] = Math.min(255, Math.sqrt(b) * 200);
        d[w++] = id * 255;
      }
  const M = 32,
    n = new Uint8Array(M * M * M * 4).map(() => rnd() * 255);
  const T = (a, S, f) => {
    const t = new Data3DTexture(a, S, S, S);
    t.format = f;
    t.type = UnsignedByteType;
    t.minFilter = t.magFilter = LinearFilter;
    t.wrapS = t.wrapT = t.wrapR = RepeatWrapping;
    t.unpackAlignment = 1;
    t.needsUpdate = true;
    return t;
  };
  return (baked = { cell: T(d, N, RGFormat), noise: T(n, M, RGBAFormat) });
}
// Every cottage looks toward the pointer. A phone shows the middle three.
export function mountStreet(canvas, { compact = false } = {}) {
  const still = matchMedia("(prefers-reduced-motion: reduce)"),
    touch = matchMedia("(hover: none)");
  const R = new WebGLRenderer({
    canvas,
    alpha: true,
    antialias: true,
    powerPreference: "high-performance",
  });
  R.outputColorSpace = SRGBColorSpace;
  R.toneMapping = ACESFilmicToneMapping;
  R.toneMappingExposure = 1.05;
  R.shadowMap.enabled = true;
  R.shadowMap.type = PCFSoftShadowMap;
  const S = new Scene(),
    cam = new PerspectiveCamera(21, 1, 0.1, 60);
  const pm = new PMREMGenerator(R);
  S.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
  S.environmentIntensity = 0.45;
  const B = bake(),
    furs = [];
  const wind = { value: new Vector2() };
  function fuzz(parent, geo, color, len, dens, n = furLayers) {
    const g = new InstancedBufferGeometry();
    g.index = geo.index;
    g.attributes.position = geo.attributes.position;
    g.attributes.normal = geo.attributes.normal;
    g.instanceCount = n;
    g.setAttribute(
      "aH",
      new InstancedBufferAttribute(
        new Float32Array(n).map((_, i) => i / (n - 1)),
        1,
      ),
    );
    const m = new MeshStandardMaterial({ color, roughness: 1, metalness: 0 });
    m.onBeforeCompile = s => {
      s.uniforms.uW = wind;
      s.uniforms.tCell = { value: B.cell };
      s.uniforms.tNoise = { value: B.noise };
      s.vertexShader =
        "attribute float aH;varying float vH;varying vec3 vP;uniform vec2 uW;\n" +
        s.vertexShader.replace(
          "#include <begin_vertex>",
          `vH=aH;vP=position;vec3 transformed=position+normal*aH*${len.toFixed(4)}+vec3(uW.x,-.35-uW.y,0.)*aH*aH*${(len * 0.55).toFixed(4)};`,
        );
      s.fragmentShader =
        "varying float vH;varying vec3 vP;\n" +
        FUR +
        s.fragmentShader
          .replace(
            "#include <color_fragment>",
            `#include <color_fragment>
        vec3 fp=vP*${dens.toFixed(1)};vec3 nz=texture(tNoise,fp*.35/32.).rgb-.5;fp+=nz*(1.4+vH*3.4);
        vec2 ce=texture(tCell,fp/12.).rg;float best=ce.r*1.275,id=ce.g;
        float tall=.45+.55*id;if(vH>.01&&(vH>tall||best>.62*(1.-vH/tall*.72)))discard;
        float clump=texture(tNoise,vP*7./32.).g;
        diffuseColor.rgb*=mix(.6,1.1,smoothstep(0.,.75,vH))*(.86+.2*id+.16*(clump-.5));`,
          )
          .replace(
            "#include <opaque_fragment>",
            `float rim=pow(1.-clamp(dot(normalize(vNormal),normalize(vViewPosition)),0.,1.),2.6);outgoingLight+=diffuseColor.rgb*rim*.55*(.3+vH);
        #include <opaque_fragment>`,
          );
    };
    m.customProgramCacheKey = () => "f" + len + "_" + dens;
    const mesh = new Mesh(g, m);
    mesh.frustumCulled = false;
    furs.push([g, n]);
    mesh.receiveShadow = true;
    parent.add(mesh);
    const core = new Mesh(
      geo,
      new MeshStandardMaterial({ color: new Color(color).multiplyScalar(0.5), roughness: 1 }),
    );
    core.scale.setScalar(0.995);
    core.castShadow = true;
    parent.add(core);
    return mesh;
  }
  const plain = (geo, color, x = {}) => {
    const m = new Mesh(geo, new MeshPhysicalMaterial({ color, roughness: 0.5, ...x }));
    m.castShadow = m.receiveShadow = true;
    return m;
  };
  // Shared shapes
  const G = {
    body: solid(box(1.06, 0.86, 0.92, 0.34), 84),
    roof: solid(gable(1.62, 1.5, 1.24, 0.27), 96, V(0, 0.45, 0)),
    chim: solid(box(0.2, 0.46, 0.2, 0.07), 36),
    cap: solid(box(0.28, 0.12, 0.28, 0.08), 36),
    foot: solid((x, y, z) => {
      const k = Math.hypot(x / 0.3, y / 0.2, z / 0.4);
      return Math.max((k - 1) * 0.2, -y - 0.07);
    }, 30),
    mitt: solid((x, y, z) => Math.hypot(x, y, z) - 0.15, 26),
    cheek: solid((x, y, z) => (Math.hypot(x / 0.17, y / 0.12, z / 0.06) - 1) * 0.06, 26),
    brow: solid((x, y, z) => {
      const X = Math.min(0.13, Math.max(-0.13, x));
      return Math.hypot(x - X, y + X * X * 1.3, z) - 0.055;
    }, 30),
  };
  const tube = (pts, r) => {
    const g = new TubeGeometry(new CatmullRomCurve3(pts.map(p => V(...p))), 24, r, 14);
    return g;
  };
  function cottage(c) {
    const col = {
      wall: "#F6DDB9",
      roof: "#0F7A64",
      limb: "#17403D",
      shoe: "#0B5A4B",
      chim: "#C5603A",
      capc: "#9C4622",
      iris: "#6B3A1E",
      ...c,
    };
    const n = furLayers;
    const root = new Group(),
      turn = new Group();
    root.add(turn);
    const body = new Group();
    turn.add(body);
    fuzz(body, G.body, col.wall, 0.05, 46, n);
    const roof = new Group();
    roof.position.y = 0.62;
    turn.add(roof);
    fuzz(roof, G.roof, col.roof, 0.11, 30, n);
    const ch = new Group();
    ch.position.set(0.84, 1.2, -0.3);
    roof.add(ch);
    fuzz(ch, G.chim, col.chim, 0.035, 40, Math.min(n, 14));
    const cc = new Group();
    cc.position.y = 0.46;
    ch.add(cc);
    fuzz(cc, G.cap, col.capc, 0.035, 40, Math.min(n, 14));
    const win = new Group();
    win.position.set(0, 0.63, 1.36);
    roof.add(win);
    const pane = plain(new CylinderGeometry(0.21, 0.21, 0.06, 40), "#D9F5EA", {
      roughness: 0.25,
      clearcoat: 1,
      emissive: "#D9F5EA",
      emissiveIntensity: 0.12,
    });
    pane.rotation.x = Math.PI / 2;
    win.add(pane);
    const wood = { roughness: 0.55 };
    win.add(plain(new TorusGeometry(0.225, 0.045, 14, 48), "#F2D6AE", wood));
    for (const r of [0, Math.PI / 2]) {
      const b = plain(new CapsuleGeometry(0.022, 0.38, 6, 10), "#F2D6AE", wood);
      b.rotation.z = r;
      b.position.z = 0.035;
      win.add(b);
    }
    const eyes = [],
      lids = [];
    for (const s of [-1, 1]) {
      const e = new Group();
      e.position.set(s * 0.4, 0.12, 0.82);
      turn.add(e);
      const ball = plain(new SphereGeometry(0.29, 48, 32), "#ffffff", { roughness: 0.12, clearcoat: 1 });
      e.add(ball);
      const look = new Group();
      e.add(look);
      const cap = (a, r, k, x) => {
        const m = plain(new SphereGeometry(r, 40, 20, 0, Math.PI * 2, 0, a), k, x);
        m.rotation.x = Math.PI / 2;
        m.castShadow = false;
        look.add(m);
      };
      cap(0.56, 0.2925, "#2A150B", { roughness: 0.2, clearcoat: 1 });
      cap(0.5, 0.2945, col.iris, { roughness: 0.2, clearcoat: 1 });
      cap(0.31, 0.2965, "#0b0706", { roughness: 0.05, clearcoat: 1 });
      const hi = new Mesh(
        new SphereGeometry(0.036, 16, 12),
        new MeshStandardMaterial({ color: "#fff", emissive: "#fff", emissiveIntensity: 1 }),
      );
      hi.position.set(0.075, 0.1, 0.272);
      e.add(hi);
      const lid = new Mesh(
        new SphereGeometry(0.312, 40, 20, 0, Math.PI * 2, 0, Math.PI / 2),
        new MeshStandardMaterial({ color: "#E9C79C", roughness: 1 }),
      );
      e.add(lid);
      lids.push(lid);
      eyes.push(look);
      const ck = new Group();
      ck.position.set(s * 0.73, -0.24, 0.935);
      ck.rotation.y = s * 0.3;
      turn.add(ck);
      fuzz(ck, G.cheek, "#EE8F7B", 0.03, 40, Math.min(n, 12));
      const bw = new Group();
      bw.position.set(s * 0.42, 0.52, 1.05);
      bw.rotation.z = -s * 0.1;
      turn.add(bw);
      fuzz(bw, G.brow, "#8A4A22", 0.045, 42, Math.min(n, 14));
      (eyes.brows ??= []).push(bw);
      const leg = new Group();
      leg.position.set(s * 0.42, -1.0, 0);
      root.add(leg);
      const l = plain(new CapsuleGeometry(0.105, 0.3, 8, 16), col.limb, { roughness: 1 });
      leg.add(l);
      const ft = new Group();
      ft.position.set(s * 0.05, -0.27, 0.12);
      leg.add(ft);
      fuzz(ft, G.foot, col.shoe, 0.04, 40, Math.min(n, 12));
    }
    const ms = new Shape();
    ms.moveTo(-0.25, 0.06);
    ms.quadraticCurveTo(0, -0.03, 0.25, 0.06);
    ms.bezierCurveTo(0.25, -0.16, 0.13, -0.27, 0, -0.27);
    ms.bezierCurveTo(-0.13, -0.27, -0.25, -0.16, -0.25, 0.06);
    const mouth = plain(
      new ExtrudeGeometry(ms, {
        depth: 0.02,
        bevelSize: 0.02,
        bevelThickness: 0.02,
        bevelSegments: 4,
        curveSegments: 24,
      }),
      "#4A1712",
      { roughness: 0.6 },
    );
    mouth.position.set(0, -0.3, 0.955);
    turn.add(mouth);
    const ts = new Shape();
    ts.moveTo(-0.15, -0.2);
    ts.quadraticCurveTo(0, -0.05, 0.15, -0.2);
    ts.quadraticCurveTo(0.08, -0.265, 0, -0.265);
    ts.quadraticCurveTo(-0.08, -0.265, -0.15, -0.2);
    const tongue = plain(
      new ExtrudeGeometry(ts, { depth: 0.02, bevelSize: 0.012, bevelThickness: 0.02, bevelSegments: 4 }),
      "#EE8272",
      { roughness: 0.45 },
    );
    tongue.position.set(0, -0.29, 0.98);
    turn.add(tongue);
    const arm = s => {
      const a = new Group();
      a.position.set(s * 0.98, -0.2, 0.15);
      turn.add(a);
      const t = plain(
        tube(
          s < 0
            ? [
                [0, 0, 0],
                [s * 0.28, -0.13, 0.08],
                [s * 0.5, 0.02, 0.2],
                [s * 0.58, 0.27, 0.3],
              ]
            : [
                [0, 0, 0],
                [s * 0.26, -0.16, 0.1],
                [s * 0.5, -0.12, 0.28],
                [s * 0.6, 0.03, 0.42],
              ],
          0.075,
        ),
        col.limb,
        { roughness: 1 },
      );
      a.add(t);
      const m = new Group();
      m.position.set(s * (s < 0 ? 0.58 : 0.61), s < 0 ? 0.32 : 0.08, s < 0 ? 0.31 : 0.45);
      a.add(m);
      fuzz(m, G.mitt, col.limb, 0.035, 40, Math.min(n, 12));
      return a;
    };
    const wave = arm(-1),
      hold = arm(1);
    if (c.key) {
      const k = new Group();
      k.position.set(0.66, 0.24, 0.58);
      k.rotation.set(0.12, -0.2, -0.3);
      const gold = { metalness: 1, roughness: 0.24, envMapIntensity: 2.2 };
      const y = "#F0B040";
      const ring = plain(new TorusGeometry(0.17, 0.052, 18, 48), y, gold);
      ring.position.y = 0.3;
      k.add(ring);
      const st = plain(new CylinderGeometry(0.045, 0.045, 0.6, 18), y, gold);
      st.position.y = -0.16;
      k.add(st);
      for (const [yy, w] of [
        [-0.4, 0.19],
        [-0.24, 0.14],
      ]) {
        const t = plain(new CapsuleGeometry(0.036, w, 6, 12), y, gold);
        t.rotation.z = Math.PI / 2;
        t.position.set(0.1, yy, 0);
        k.add(t);
      }
      hold.add(k);
    }
    const st = {
      yaw: 0,
      pitch: 0,
      vy: 0,
      vp: 0,
      ry: 0,
      rv: 0,
      rz: 0,
      rzv: 0,
      ex: 0,
      ey: 0,
      blink: 0,
      next: 1.5 + Math.random() * 3,
      t: Math.random() * 9,
    };
    return { root, turn, roof, eyes, lids, wave, hold, st };
  }
  const items = (compact ? houses.slice(1, 4) : houses).map(c => {
    const k = cottage(c);
    k.root.position.set(c.x, c.y, c.z);
    k.root.scale.setScalar(c.s);
    S.add(k.root);
    k.c = c;
    return k;
  });
  const ground = new Mesh(new PlaneGeometry(60, 60), new ShadowMaterial({ opacity: 0.2, color: "#0b5a4b" }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -1.32;
  ground.receiveShadow = true;
  S.add(ground);
  const key = new DirectionalLight("#fff1dc", 3.4);
  key.position.set(-3.5, 5, 5.5);
  key.castShadow = true;
  key.shadow.mapSize.set(compact ? 1024 : 2048, compact ? 1024 : 2048);
  const sc = compact ? 5 : 8;
  Object.assign(key.shadow.camera, { left: -sc, right: sc, top: sc, bottom: -sc, near: 1, far: 20 });
  key.shadow.normalBias = 0.05;
  key.shadow.radius = 6;
  S.add(key);
  S.add(new HemisphereLight("#ffffff", "#bff0df", 0.9));
  const rim = new DirectionalLight("#8ff2d0", 2.4);
  rim.position.set(4, 3, -4);
  S.add(rim);

  const cp = V(0, 1, 15),
    ct = V(0, 0.42, 0);
  function size() {
    const w = canvas.clientWidth || 1,
      h = canvas.clientHeight || 1;
    R.setPixelRatio(Math.max(0.6, Math.min(devicePixelRatio || 1, 1.5) * q));
    R.setSize(w, h, false);
    cam.aspect = w / h;
    // Step back until the whole street fits.
    const need = compact ? 1.55 : 2.75;
    const z = cam.aspect < need ? need / cam.aspect : 1;
    cam.position.copy(cp).sub(ct).multiplyScalar(z).add(ct);
    cam.lookAt(ct);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
    wake();
  }
  const mouse = { x: 0, y: 0, on: false };
  let raf = 0,
    last = 0,
    until = 0,
    dead = false,
    seen = true;
  const P = V();
  let q = 1,
    slow = 0,
    cnt = 0,
    prev = 0;
  const wake = () => {
    until = performance.now() + 3500;
    if (!raf && !dead && seen) raf = requestAnimationFrame(frame);
  };
  function target(k) {
    k.root.updateWorldMatrix(true, false);
    P.set(0, 0.12, 0.8).applyMatrix4(k.root.matrixWorld).project(cam);
    const r = canvas.getBoundingClientRect();
    const px = r.left + ((P.x + 1) / 2) * r.width,
      py = r.top + ((1 - P.y) / 2) * r.height,
      W = Math.max(innerWidth, 300);
    return [
      MathUtils.clamp((mouse.x - px) / (W * 0.42), -1, 1),
      MathUtils.clamp((mouse.y - py) / (innerHeight * 0.55), -1, 1),
    ];
  }
  function step(dt, snap) {
    for (const k of items) {
      const s = k.st;
      s.t += dt;
      let tx = 0,
        ty = 0;
      if (mouse.on && !still.matches) [tx, ty] = target(k);
      else if (!mouse.on || still.matches) [tx, ty] = k.c.rest;
      const yaw = tx * 0.62,
        pit = ty * 0.22;
      if (snap) {
        s.yaw = yaw;
        s.pitch = pit;
        s.ry = yaw;
        s.ex = tx;
        s.ey = ty;
      } else {
        const sp = (a, v, t, K, C) => {
          s[v] += ((t - s[a]) * K - s[v] * C) * dt;
          s[a] += s[v] * dt;
        };
        sp("yaw", "vy", yaw, 46, 11);
        sp("pitch", "vp", pit, 46, 11);
        sp("ry", "rv", s.yaw, 70, 7.5);
        sp("rz", "rzv", 0, 60, 6);
        const e = 1 - Math.exp(-dt * 14);
        s.ex += (tx - s.ex) * e;
        s.ey += (ty - s.ey) * e;
      }
      k.turn.rotation.set(s.pitch, s.yaw, -s.yaw * 0.06);
      k.roof.rotation.set(-s.pitch * 0.12, (s.ry - s.yaw) * 0.9, (s.ry - s.yaw) * 0.35);
      const br = still.matches ? 0 : Math.sin(s.t * 2.1) * 0.012;
      k.turn.scale.set(1 - br * 0.5, 1 + br, 1 - br * 0.5);
      for (const e of k.eyes)
        e.rotation.set(MathUtils.clamp(s.ey * 0.55, -0.5, 0.5), MathUtils.clamp(s.ex * 0.46, -0.46, 0.46), 0);
      k.eyes.brows.forEach((b, i) => {
        b.position.y = 0.52 - s.ey * 0.035;
        b.rotation.z = (i ? -1 : 1) * (0.1 + s.ey * 0.12);
      });
      s.next -= dt;
      if (s.next < 0 && !still.matches) {
        s.blink = 0.001;
        s.next = 2.5 + Math.random() * 3.5;
      }
      if (s.blink > 0) {
        s.blink += dt / 0.2;
        if (s.blink >= 1) s.blink = 0;
      }
      const c = Math.sin(Math.PI * s.blink);
      for (const l of k.lids) l.rotation.x = -0.62 + c * 2.1;
      const hey = s.hey > 0 ? ((s.hey -= dt), Math.sin(s.t * 13) * 0.38 * Math.min(1, s.hey * 2)) : 0;
      k.wave.rotation.set(0, 0, -(s.hey > 0 ? 0.35 : 0) + hey);
      wind.value.set(MathUtils.clamp(-s.vy * 0.6, -1.5, 1.5), MathUtils.clamp(s.vp * 0.4, -1, 1));
    }
  }
  function frame(now) {
    raf = 0;
    if (dead) return;
    const dt = Math.min(0.15, (now - last) / 1000 || 0.016);
    last = now;
    if (prev && now - prev < 400) {
      slow += now - prev;
      if (++cnt === 20) {
        // Fewer pixels and thinner fur on a slow graphics chip.
        const a = slow / 20;
        slow = cnt = 0;
        if (a > 26 && q > 0.55) {
          q *= 0.8;
          for (const [g, n] of furs) {
            const m = Math.max(8, Math.round(n * (0.4 + 0.6 * q)));
            for (let i = 0; i < m; i++) g.attributes.aH.setX(i, i / (m - 1));
            g.attributes.aH.needsUpdate = true;
            g.instanceCount = m;
          }
          size();
        }
      }
    }
    prev = now;
    const steps = Math.max(2, Math.ceil(dt / 0.012));
    for (let i = 0; i < steps; i++) step(dt / steps);
    R.render(S, cam);
    if ((now < until || items.some(k => k.st.hey > 0 || k.st.blink > 0)) && seen)
      raf = requestAnimationFrame(frame);
  }
  const move = e => {
    mouse.x = e.clientX;
    mouse.y = e.clientY;
    mouse.on = true;
    wake();
  };
  const tap = e => {
    const r = canvas.getBoundingClientRect();
    if (
      e.clientX > r.left &&
      e.clientX < r.right &&
      e.clientY > r.top &&
      e.clientY < r.bottom &&
      !still.matches
    )
      for (const k of items) k.st.hey = 1.6;
    move(e);
  };
  addEventListener("pointermove", move);
  addEventListener("pointerdown", tap);
  let n = 0;
  const spots = [
    [0.15, 0.3],
    [0.8, 0.25],
    [0.5, 0.8],
    [0.85, 0.7],
    [0.2, 0.7],
  ];
  const tick = setInterval(() => {
    if (still.matches) return;
    if (touch.matches && seen) {
      const s = spots[n++ % spots.length];
      mouse.x = s[0] * innerWidth;
      mouse.y = s[1] * innerHeight;
      mouse.on = true;
    }
    for (const k of items) if (Math.random() < 0.6) k.st.next = 0;
    wake();
    until = performance.now() + (touch.matches ? 1500 : 420);
  }, 3200);
  const ro = new ResizeObserver(size);
  ro.observe(canvas);
  const io = new IntersectionObserver(e => {
    seen = e[0].isIntersecting;
    if (seen) wake();
  });
  io.observe(canvas);
  size();
  step(0, true);
  R.render(S, cam);
  return {
    destroy() {
      dead = true;
      cancelAnimationFrame(raf);
      clearInterval(tick);
      ro.disconnect();
      io.disconnect();
      removeEventListener("pointermove", move);
      removeEventListener("pointerdown", tap);
      R.dispose();
      R.forceContextLoss();
    },
  };
}
