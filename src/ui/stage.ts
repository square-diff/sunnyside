import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { isLit, type Opening, type Report, type Scene, type Season, type Sun, type Wall } from '../engine/index.ts'
import type { View } from './store.svelte.ts'
import { skyAt } from './sky.ts'

export interface StageState {
  scene: Scene; sun: Sun; view: View; report: Report | null; season: Season
  pick: { x: number; z: number } | null; selected: string | null; still: boolean
  /** The day's sun path, for the arc. Optional. */
  arc?: Sun[]
}
export interface Stage {
  /** False when WebGL is missing and nothing is drawn. */
  ok: boolean
  update(s: StageState): void; resize(): void; dispose(): void
  onpick(cb: (p: { x: number; z: number }) => void): void
  ondesk(cb: (d: { x: number; z: number }) => void): void
  onopening(cb: (id: string, change: { wall?: Wall; x?: number; sill?: number }) => void): void
  onselect(cb: (id: string | null) => void): void
}

const T = 0.2 // wall thickness, same as the engine's WALL
const RAD = Math.PI / 180
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z)
const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x))

// right = +x of the wall seen from inside, out = outward normal, rot = Y rotation taking local (x, -z) to (right, out)
const WALLS: Record<Wall, { right: THREE.Vector3; out: THREE.Vector3; rot: number }> = {
  front: { right: V(1, 0, 0), out: V(0, 0, -1), rot: 0 },
  right: { right: V(0, 0, 1), out: V(1, 0, 0), rot: -Math.PI / 2 },
  back: { right: V(-1, 0, 0), out: V(0, 0, 1), rot: Math.PI },
  left: { right: V(0, 0, -1), out: V(-1, 0, 0), rot: Math.PI / 2 },
}
const WALL_IDS = Object.keys(WALLS) as Wall[]

const GLOW_VERT = `attribute float f; varying float vF; void main(){ vF = f; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`
const GLOW_FRAG = `uniform vec3 color; uniform float a; varying float vF;
void main(){ float k = 1.0 - vF; gl_FragColor = vec4(color, a * k * (0.3 + 0.7 * k));
#include <colorspace_fragment>
}`
const DUST_VERT = `attribute float alpha; varying float vA; uniform float px;
void main(){ vA = alpha; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = px / -mv.z; gl_Position = projectionMatrix * mv; }`
const DUST_FRAG = `uniform vec3 color; varying float vA;
void main(){ float d = length(gl_PointCoord - 0.5); gl_FragColor = vec4(color, vA * smoothstep(0.5, 0.1, d));
#include <colorspace_fragment>
}`
const MIST_VERT = `varying vec3 vW; varying vec3 vN; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * viewMatrix * w; }`
// Far volumes are part of the weather: tinted by the sky, dissolving towards the street and under the UI column.
const MIST_FRAG = `uniform vec3 tint; uniform vec3 sun; uniform float lum; uniform float vw; uniform float left; uniform float y0; uniform float y1; uniform float a; uniform float ui; varying vec3 vW; varying vec3 vN;
void main(){ float l = 0.8 + 0.22 * max(dot(vN, sun), 0.0) + 0.06 * vN.y;
  float far = smoothstep(10.0, 80.0, distance(vW, cameraPosition));
  vec3 c = mix(mix(tint, vec3(0.97, 0.95, 0.91) * l * lum, 0.6 * lum * lum), tint, far * 0.8);
  float side = mix(1.0, smoothstep(0.1, 0.5, gl_FragCoord.x / vw), left * ui);
  gl_FragColor = vec4(c, a * smoothstep(y0, y1, vW.y) * side * (1.0 - 0.45 * far));
#include <colorspace_fragment>
}`
const MAP_VERT = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`
// The wipe follows a soft noise field so new data seeps in like water instead of sliding.
const MAP_FRAG = `uniform sampler2D tA; uniform sampler2D tB; uniform float m; uniform float lum; varying vec2 vUv;
float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
void main(){ vec2 uv = vec2(vUv.x, 1.0 - vUv.y); float e = n(vUv * 3.0) * 0.7 + n(vUv * 9.0) * 0.3;
  vec4 c = mix(texture2D(tA, uv), texture2D(tB, uv), smoothstep(e - 0.25, e + 0.25, m * 1.5 - 0.25));
  vec2 edge = smoothstep(0.0, 0.04, vUv) * smoothstep(0.0, 0.04, 1.0 - vUv);
  gl_FragColor = vec4(c.rgb * lum, c.a * edge.x * edge.y);
#include <colorspace_fragment>
}`

function noop(): Stage {
  const f = () => {}
  return { ok: false, update: f, resize: f, dispose: f, onpick: f, ondesk: f, onopening: f, onselect: f }
}

export function createStage(canvas: HTMLCanvasElement): Stage {
  let renderer: THREE.WebGLRenderer
  try {
    // Ask a spare canvas first, so a browser without WebGL fails quietly.
    if (!document.createElement('canvas').getContext('webgl2')) return noop()
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' })
  } catch {
    return noop()
  }
  renderer.toneMapping = THREE.NeutralToneMapping
  renderer.toneMappingExposure = 1.05
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap

  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(26, 1, 0.1, 600)
  const fog = new THREE.Fog(0xffffff, 30, 150)
  scene.fog = fog

  // --- sky backdrop: a 1 × 64 gradient drawn behind everything
  const skyPx = new Uint8Array(64 * 4)
  const skyTex = new THREE.DataTexture(skyPx, 1, 64)
  skyTex.colorSpace = THREE.SRGBColorSpace
  skyTex.magFilter = skyTex.minFilter = THREE.LinearFilter
  scene.background = skyTex

  // --- lights
  const sunLight = new THREE.DirectionalLight(0xffffff, 0)
  sunLight.castShadow = true
  sunLight.shadow.mapSize.set(4096, 4096)
  sunLight.shadow.radius = 4
  sunLight.shadow.normalBias = 0.03
  const hemi = new THREE.HemisphereLight(0xffffff, 0xffffff, 1)
  const fill = new THREE.AmbientLight(0xffe9cf, 0)
  scene.add(sunLight, sunLight.target, hemi, fill)

  // --- shared geometry and materials
  // Pale oak planks, with a soft darkening round the edge where the walls stand.
  const plankTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 512
    const g = c.getContext('2d')!
    for (let i = 0; i < 26; i++) {
      for (let x = -Math.random() * 200; x < 512; ) {
        const len = 90 + Math.random() * 110, v = Math.random() * 9 - 4.5
        g.fillStyle = `rgb(${234 + v}, ${212 + v}, ${180 + v})`
        g.fillRect(x, (i * 512) / 26, len - 0.6, 512 / 26 - 0.5)
        x += len
      }
    }
    for (const [x0, y0, x1, y1] of [[0, 0, 40, 0], [512, 0, 472, 0], [0, 0, 0, 40], [0, 512, 0, 472]]) {
      const r = g.createLinearGradient(x0, y0, x1, y1)
      r.addColorStop(0, 'rgba(70,50,40,0.4)'); r.addColorStop(1, 'rgba(70,50,40,0)')
      g.fillStyle = r; g.fillRect(0, 0, 512, 512)
    }
    const t = new THREE.CanvasTexture(c)
    t.colorSpace = THREE.SRGBColorSpace
    t.anisotropy = 8
    return t
  })()
  const unit = new THREE.BoxGeometry(1, 1, 1)
  const std = (color: number, roughness = 0.95, extra: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness: 0, ...extra })
  const wallMats = Object.fromEntries(WALL_IDS.map((w) => [w, std(0xf8f2e8, 0.95, { transparent: true })])) as Record<Wall, THREE.MeshStandardMaterial>
  const wallFade: Record<Wall, number> = { front: 1, right: 1, back: 1, left: 1 }
  const mats = {
    floor: std(0xffffff, 0.7, { map: plankTex }), deck: std(0xc9a77e, 0.8), grass: std(0x6f8c52, 1), stone: std(0xe6e0d6),
    frame: std(0xcbb89c, 0.7), hover: new THREE.MeshBasicMaterial({ color: 0xffc27a }), selected: new THREE.MeshBasicMaterial({ color: 0xff8a3d }),
    glass: std(0xcfe6f2, 0.1, { transparent: true, opacity: 0.1, depthWrite: false }),
    // Draws nothing, but still lands in the shadow map: the ceiling.
    ghost: new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }),
    oak: std(0xc8a57a, 0.6, { transparent: true }), dark: std(0x2f3136, 0.4, { transparent: true }), cloth: std(0x8a9aa8, 0.9, { transparent: true }),
    pot: std(0xc9744f, 0.8), leaf: std(0x5d8f4e, 0.8),
  }
  const bounce = new THREE.PointLight(0xffd2a0, 0, 0, 1.6)
  scene.add(bounce)
  const mist = { tint: { value: new THREE.Color() }, sun: { value: V(0, 1, 0) }, lum: { value: 1 }, vw: { value: 1 }, left: { value: 0 } }
  const mistMat = (y0: number, y1: number, left = true) => new THREE.ShaderMaterial({ uniforms: { ...mist, y0: { value: y0 }, y1: { value: y1 }, a: { value: 1 }, ui: { value: left ? 1 : 0 } }, vertexShader: MIST_VERT, fragmentShader: MIST_FRAG, transparent: true, depthWrite: false })
  const baseMat = mistMat(-3.2, -0.2, false)
  const box = (parent: THREE.Object3D, mat: THREE.Material, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, cast = true) => {
    const m = new THREE.Mesh(unit, mat)
    m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)
    m.scale.set(Math.max(1e-3, x1 - x0), Math.max(1e-3, y1 - y0), Math.max(1e-3, z1 - z0))
    m.castShadow = cast
    m.receiveShadow = true
    parent.add(m)
    return m
  }

  // --- ground: a soft disc that fades out, like a model on a table
  const fadeTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 128
    const g = c.getContext('2d')!, r = g.createRadialGradient(64, 64, 0, 64, 64, 64)
    r.addColorStop(0, '#fff'); r.addColorStop(0.35, '#fff'); r.addColorStop(1, '#000')
    g.fillStyle = r; g.fillRect(0, 0, 128, 128)
    return new THREE.CanvasTexture(c)
  })()
  const glowTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 128
    const g = c.getContext('2d')!, r = g.createRadialGradient(64, 64, 0, 64, 64, 64)
    r.addColorStop(0, 'rgba(255,246,222,1)'); r.addColorStop(0.1, 'rgba(255,236,190,0.95)'); r.addColorStop(0.2, 'rgba(255,214,130,0.5)'); r.addColorStop(0.45, 'rgba(255,196,96,0.16)'); r.addColorStop(1, 'rgba(255,190,90,0)')
    g.fillStyle = r; g.fillRect(0, 0, 128, 128)
    return new THREE.CanvasTexture(c)
  })()
  const ground = new THREE.Mesh(new THREE.CircleGeometry(1, 64).rotateX(-Math.PI / 2), std(0xece6dc, 1, { alphaMap: fadeTex, transparent: true, fog: false }))
  ground.receiveShadow = true
  scene.add(ground)

  // --- compass ring, sun arc, sun disc
  const ringMat = new THREE.LineBasicMaterial({ transparent: true, opacity: 0.28, fog: false })
  const ring = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(Array.from({ length: 96 }, (_, i) => V(Math.sin(i / 48 * Math.PI), 0, Math.cos(i / 48 * Math.PI)))), ringMat)
  ring.position.y = 0.02
  const marks = ['N', 'E', 'S', 'W'].map((ch) => {
    const c = document.createElement('canvas'); c.width = c.height = 64
    const g = c.getContext('2d')!
    g.font = '600 40px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#fff'
    g.fillText(ch, 32, 34)
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true, fog: false, depthWrite: false, opacity: ch === 'N' ? 1 : 0.8 }))
    s.renderOrder = 5
    scene.add(s)
    return s
  })
  const arcMat = new THREE.LineBasicMaterial({ transparent: true, vertexColors: true, fog: false })
  const arc = new THREE.Line(new THREE.BufferGeometry(), arcMat)
  arc.frustumCulled = false
  const disc = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, transparent: true, fog: false, depthWrite: false, toneMapped: false }))
  scene.add(ring, arc, disc)

  // --- room, blocks, furniture groups
  const room = new THREE.Group(), blocks = new THREE.Group()
  const wallGroups = Object.fromEntries(WALL_IDS.map((w) => { const g = new THREE.Group(); g.rotation.y = WALLS[w].rot; room.add(g); return [w, g] })) as Record<Wall, THREE.Group>
  const shell = new THREE.Group()
  room.add(shell)
  scene.add(room, blocks)
  let pickables: THREE.Mesh[] = []

  const desk = new THREE.Group()
  {
    box(desk, mats.oak, -0.7, 0.7, 0.71, 0.75, -0.95, -0.3)
    for (const x of [-0.66, 0.62]) box(desk, mats.oak, x, x + 0.04, 0, 0.71, -0.93, -0.32)
    box(desk, mats.dark, -0.3, 0.3, 0.86, 1.22, -0.71, -0.69)
    box(desk, mats.dark, -0.03, 0.03, 0.75, 0.9, -0.74, -0.71)
    box(desk, mats.dark, -0.12, 0.12, 0.75, 0.765, -0.8, -0.64)
    box(desk, mats.cloth, -0.22, 0.22, 0.42, 0.48, -0.2, 0.24)
    box(desk, mats.cloth, -0.22, 0.22, 0.48, 0.95, 0.2, 0.25)
    box(desk, mats.dark, -0.025, 0.025, 0.05, 0.42, -0.005, 0.045)
    box(desk, mats.dark, -0.2, 0.2, 0, 0.05, -0.18, 0.22)
  }
  const plant = new THREE.Group()
  {
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.12, 0.26, 20), mats.pot)
    pot.position.y = 0.13
    plant.add(pot)
    const leaf = new THREE.IcosahedronGeometry(1, 2)
    for (const [x, y, z, r] of [[0, 0.55, 0, 0.24], [0.14, 0.42, 0.06, 0.17], [-0.13, 0.45, -0.08, 0.18], [0.02, 0.76, -0.04, 0.15], [-0.05, 0.4, 0.14, 0.14]]) {
      const m = new THREE.Mesh(leaf, mats.leaf)
      m.position.set(x, y, z); m.scale.setScalar(r)
      plant.add(m)
    }
    plant.traverse((o) => { o.castShadow = true; o.receiveShadow = true })
  }
  scene.add(desk, plant)

  // --- floor map
  const blank = new THREE.DataTexture(new Uint8Array(4), 1, 1)
  blank.needsUpdate = true
  const mapMat = new THREE.ShaderMaterial({ uniforms: { tA: { value: blank }, tB: { value: blank }, m: { value: 1 }, lum: { value: 1 } }, vertexShader: MAP_VERT, fragmentShader: MAP_FRAG, transparent: true, depthWrite: false })
  const map = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), mapMat)
  map.position.y = 0.006
  scene.add(map)
  let mapKey: unknown[] = []

  // --- shafts and dust
  const shaftColor = new THREE.Color()
  const shafts = new Map<string, { mesh: THREE.Mesh; mat: THREE.ShaderMaterial; a: number; lit: boolean }>()
  const SHAFT_INDEX = [0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7]
  const DUST = 180
  const dustSeed = Float32Array.from({ length: DUST * 3 }, () => Math.random())
  const dustGeo = new THREE.BufferGeometry()
  dustGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(DUST * 3), 3))
  dustGeo.setAttribute('alpha', new THREE.BufferAttribute(new Float32Array(DUST), 1))
  const dustMat = new THREE.ShaderMaterial({ uniforms: { color: { value: new THREE.Color() }, px: { value: 30 } }, vertexShader: DUST_VERT, fragmentShader: DUST_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })
  const dust = new THREE.Points(dustGeo, dustMat)
  dust.frustumCulled = false
  scene.add(dust)

  // --- state
  let st: StageState | null = null
  const cur = { w: 4, d: 4, h: 2.7, up: 0 }
  const curOpen = new Map<string, { x: number; sill: number; w: number; h: number; shade: number }>()
  let roomDirty = true, blocksKey = '', arcSrc: Sun[] | undefined
  const dir = V(0.3, 0.8, -0.5).normalize()
  let direct = 0, heat = 0, heatView = 0, deskA = 0, deskLift = 0, plantS = 0, plantV = 0, hover: string | null = null
  const cam = { az: -0.55, el: 0.62, zoom: 1, azT: -0.55, elT: 0.62, zoomT: 1, dist: 14, sx: 0, sy: 0, ty: 1 }
  let W = 1, H = 1, raf = 0, last = 0, moving = false, frame = 0, lost = false, lastAlt = 999
  const cbs = { pick: (_: { x: number; z: number }) => {}, desk: (_: { x: number; z: number }) => {}, opening: (_: string, __: { wall?: Wall; x?: number; sill?: number }) => {}, select: (_: string | null) => {} }

  const ease = (c: number, to: number, k: number, dt: number) => {
    const d = to - c
    if (Math.abs(d) < 2e-4) return to
    moving = true
    return c + d * (1 - Math.exp(-k * dt))
  }
  const wallLen = (w: Wall) => (w === 'front' || w === 'back' ? cur.w : cur.d)
  const wallDist = (w: Wall) => (w === 'front' || w === 'back' ? cur.d : cur.w) / 2
  const onWall = (w: Wall, u: number, y: number, into = 0) => WALLS[w].out.clone().multiplyScalar(wallDist(w) - into).addScaledVector(WALLS[w].right, u).setY(y)

  function clear(g: THREE.Object3D) {
    for (const c of [...g.children]) {
      g.remove(c)
      const m = c as THREE.Mesh
      if (m.geometry && m.geometry !== unit) m.geometry.dispose()
    }
  }

  function buildRoom() {
    const s = st!.scene, { w, d, h } = cur
    clear(shell)
    for (const id of WALL_IDS) clear(wallGroups[id])
    pickables = []
    box(shell, baseMat, -w / 2 - T, w / 2 + T, -3.2, -0.2, -d / 2 - T, d / 2 + T, false).visible = cur.up > 1
    if (s.space === 'open') {
      const deckLike = s.up > 1
      box(shell, deckLike ? mats.deck : mats.grass, -w / 2, w / 2, -0.2, 0, -d / 2, d / 2, false)
      if (deckLike) {
        // Rail on the three open sides; the house is behind.
        for (const id of ['front', 'left', 'right'] as Wall[]) {
          const g = wallGroups[id], L = wallLen(id), z = -wallDist(id)
          g.position.set(0, 0, 0)
          box(g, mats.stone, -L / 2, L / 2, 0.98, 1.02, z, z + 0.05)
          for (let i = 0, n = Math.round(L / 0.14); i <= n; i++) box(g, mats.stone, -L / 2 + (i / n) * (L - 0.016), -L / 2 + (i / n) * (L - 0.016) + 0.016, 0, 0.98, z + 0.017, z + 0.033)
        }
      } else {
        for (const id of WALL_IDS) { const L = wallLen(id), z = -wallDist(id); box(wallGroups[id], mats.stone, -L / 2 - 0.08, L / 2 + 0.08, -0.05, 0.09, z - 0.08, z) }
      }
      return
    }
    box(shell, mats.floor, -w / 2 - T, w / 2 + T, -0.2, 0, -d / 2 - T, d / 2 + T, false)
    box(shell, mats.ghost, -w / 2 - T, w / 2 + T, h, h + 0.15, -d / 2 - T, d / 2 + T).receiveShadow = false
    for (const id of WALL_IDS) {
      const g = wallGroups[id], L = wallLen(id), z1 = -wallDist(id), z0 = z1 - T, mat = wallMats[id]
      const holes = s.openings.filter((o) => o.wall === id && curOpen.has(o.id)).map((o) => ({ o, c: curOpen.get(o.id)! })).sort((a, b) => a.c.x - b.c.x)
      // Corners overlap by one wall thickness so no light slips through the joints.
      let at = -L / 2 - T
      for (const { o, c } of holes) {
        const l = Math.max(at, c.x - c.w / 2, -L / 2), r = Math.min(L / 2, c.x + c.w / 2), top = Math.min(h, c.sill + c.h)
        if (r - l < 0.02) continue
        if (l > at) box(g, mat, at, l, 0, h, z0, z1)
        if (c.sill > 0.01) box(g, mat, l, r, 0, c.sill, z0, z1)
        if (top < h - 0.01) box(g, mat, l, r, top, h, z0, z1)
        at = r
        const fm = st!.selected === o.id ? mats.selected : hover === o.id ? mats.hover : mats.frame, b = fm === mats.frame ? 0.035 : 0.06
        const zf0 = z0 + 0.06, zf1 = z1 - 0.06
        box(g, fm, l, l + b, c.sill, top, zf0, zf1); box(g, fm, r - b, r, c.sill, top, zf0, zf1)
        box(g, fm, l, r, top - b, top, zf0, zf1); box(g, fm, l, r, c.sill, c.sill + b, zf0, zf1)
        const glass = box(g, mats.glass, l, r, c.sill, top, (z0 + z1) / 2 - 0.005, (z0 + z1) / 2 + 0.005, false)
        glass.userData.id = o.id
        pickables.push(glass)
        if (c.shade > 0.01) box(g, mat, l - 0.2, r + 0.2, top, top + 0.05, z0 - c.shade, z0)
      }
      box(g, mat, at, L / 2 + T, 0, h, z0, z1)
    }
  }

  function buildBlocks() {
    for (const c of [...blocks.children]) {
      blocks.remove(c)
      c.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose(); (m.material as THREE.Material | undefined)?.dispose() })
    }
    for (const b of st!.scene.blocks) {
      const g = new THREE.Group()
      g.position.set(b.x, b.y0 + b.h / 2, b.z)
      g.userData.box = new THREE.Box3(V(b.x - b.w / 2, b.y0, b.z - b.d / 2), V(b.x + b.w / 2, b.y0 + b.h, b.z + b.d / 2))
      if (b.kind === 'tree') {
        const mat = std(0xa9bf95, 1, { transparent: true })
        const crownH = Math.min(b.h, Math.max(b.w, b.d) * 1.1)
        const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(0.5, 3), mat)
        crown.scale.set(b.w, crownH, b.d)
        crown.position.y = b.h / 2 - crownH / 2
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 1, 10), mat)
        const ground = Math.min(-0.2, -cur.up) - b.y0 - b.h / 2, tTop = crown.position.y
        trunk.scale.y = Math.max(0.01, tTop - ground)
        trunk.position.y = (tTop + ground) / 2
        g.add(crown, trunk)
      } else {
        const r = Math.min(0.12, b.w / 4, b.d / 4, b.h / 4)
        g.add(new THREE.Mesh(new RoundedBoxGeometry(b.w, b.h, b.d, 3, r), b.kind !== 'building' ? std(0xf1ece4, 1, { transparent: true }) : mistMat(b.y0, b.y0 + Math.min(b.h * 0.7, 9))))
      }
      g.traverse((o) => { o.castShadow = true; o.receiveShadow = true })
      blocks.add(g)
    }
  }

  function buildArc() {
    const R = ringR()
    const up = (arcSrc ?? []).filter((s) => s.alt > -1)
    arc.geometry.dispose()
    arc.geometry = new THREE.BufferGeometry().setFromPoints(up.map((s) => V(s.dir.x, s.dir.y, s.dir.z).multiplyScalar(R)))
    // Warm, and brightest where the sun stands high.
    arc.geometry.setAttribute('color', new THREE.Float32BufferAttribute(up.flatMap((s) => [1, 0.62 + 0.2 * smooth(0, 40, s.alt), 0.25 + 0.3 * smooth(0, 40, s.alt), 0.2 + 0.75 * smooth(-1, 12, s.alt)]), 4))
  }
  const ringR = () => Math.hypot(cur.w, cur.d) / 2 + 1.6

  function buildMap(): THREE.DataTexture | null {
    const r = st!.report, view = st!.view
    if (!r || (view !== 'sun' && view !== 'plants')) return null
    const n = r.nx * r.nz, px = new Uint8Array(n * 4), a = new THREE.Color(), b = new THREE.Color()
    const sunny = view === 'sun'
    a.set(sunny ? 0xffcf6b : 0x5f7f4a); b.set(sunny ? 0xff6a2a : 0x9fd27a)
    let lo = Infinity, hi = -Infinity
    for (let i = 0; i < n; i++) { const x = r.light.clear[i] + r.light.grey[i]; lo = Math.min(lo, x); hi = Math.max(hi, x) }
    for (let i = 0; i < n; i++) {
      const v = clamp(sunny ? r.hours[st!.season][i] / 8 : (r.light.clear[i] + r.light.grey[i] - lo) / Math.max(1e-6, hi - lo), 0, 1)
      px[i * 4] = (a.r + (b.r - a.r) * v) * 255; px[i * 4 + 1] = (a.g + (b.g - a.g) * v) * 255; px[i * 4 + 2] = (a.b + (b.b - a.b) * v) * 255
      px[i * 4 + 3] = sunny ? smooth(0.01, 0.6, v) * 140 : 28 + 74 * v
    }
    const t = new THREE.DataTexture(px, r.nx, r.nz)
    t.magFilter = t.minFilter = THREE.LinearFilter
    t.needsUpdate = true
    return t
  }

  function applySky(alt: number) {
    const k = skyAt(alt), u = mapMat.uniforms
    const top = new THREE.Color(k.top), mid = new THREE.Color(k.mid), low = new THREE.Color(k.low), c = new THREE.Color()
    for (let i = 0; i < 64; i++) {
      const t = i / 63
      if (t < 0.5) c.lerpColors(low, mid, smooth(0, 0.5, t)); else c.lerpColors(mid, top, smooth(0.5, 1, t))
      c.convertLinearToSRGB()
      skyPx.set([c.r * 255, c.g * 255, c.b * 255, 255], i * 4)
    }
    skyTex.needsUpdate = true
    fog.color.copy(mid)
    const day = smooth(-8, 10, alt)
    hemi.color.set(0x7f97ea).lerp(top.clone().lerp(new THREE.Color(0xffffff), 0.7), day)
    hemi.groundColor.set(0x3a4270).lerp(new THREE.Color(0xf3dcc0), day)
    hemi.intensity = 1.2 + 1.5 * day
    fill.intensity = 0.8 * day
    sunLight.color.set(0xff8a48).lerp(new THREE.Color(0xfff3e0), smooth(0, 24, alt))
    shaftColor.set(0xff8a3a).lerp(new THREE.Color(0xffd894), smooth(0, 25, alt))
    ringMat.color.set(k.ink)
    for (const m of marks) m.material.color.set(k.ink)
    u.lum.value = 0.4 + 0.6 * day
    mist.tint.value.copy(mid); mist.lum.value = 0.3 + 0.7 * day
    disc.material.color.set(0xff7a33).lerp(new THREE.Color(0xffffff), smooth(0, 16, alt))
  }

  function skylineAt(d: THREE.Vector3) {
    const sk = st!.scene.skyline
    if (!sk || sk.length < 72) return -90
    const b = ((Math.atan2(d.x, -d.z) / RAD + st!.scene.facing + 720) % 360) / 5, i = Math.floor(b) % 72
    return sk[i] + (sk[(i + 1) % 72] - sk[i]) * (b - Math.floor(b))
  }

  // Distance at which the ring, the arc and whatever stands close by all fit the free part of the canvas.
  function fitDist() {
    const sc = st!.scene, wide = W >= 900
    let R = ringR() + 0.6
    for (const g of blocks.children) {
      const bx = g.userData.box as THREE.Box3
      if (g.userData.hide || Math.hypot(Math.max(0, Math.abs((bx.min.x + bx.max.x) / 2) - sc.w / 2), Math.max(0, Math.abs((bx.min.z + bx.max.z) / 2) - sc.d / 2)) > 8) continue
      R = Math.max(R, Math.min(ringR() * 1.5, Math.hypot(Math.max(Math.abs(bx.min.x), Math.abs(bx.max.x)), bx.max.y - cam.ty, Math.max(Math.abs(bx.min.z), Math.abs(bx.max.z)))))
    }
    const avail = wide ? Math.min(W - 380, H * 0.7 * 1.15) : Math.min(W, Math.max(120, H - 80) * 1.3)
    return (R * H) / (0.95 * avail * Math.tan(13 * RAD))
  }
  const tmp = V(), tmp2 = V(), ray = new THREE.Ray()
  const WARM = new THREE.Color(1, 0.55, 0.25)
  function step(dt: number, now: number) {
    const s = st!, sc = s.scene, open = sc.space === 'open'
    // room dimensions and openings
    for (const k of ['w', 'd', 'h', 'up'] as const) { const v = ease(cur[k], sc[k], 9, dt); if (v !== cur[k]) { cur[k] = v; roomDirty = true } }
    for (const o of sc.openings) {
      const c = curOpen.get(o.id)!
      for (const k of ['x', 'sill', 'w', 'h', 'shade'] as const) { const v = ease(c[k], o[k], 14, dt); if (v !== c[k]) { c[k] = v; roomDirty = true } }
    }
    if (roomDirty) { buildRoom(); buildArc(); roomDirty = false }

    // sun
    const td = tmp.set(s.sun.dir.x, s.sun.dir.y, s.sun.dir.z)
    if (dir.distanceToSquared(td) > 1e-7) { dir.lerp(td, 1 - Math.exp(-12 * dt)).normalize(); moving = true }
    const alt = Math.asin(clamp(dir.y, -1, 1)) / RAD
    if (Math.abs(alt - lastAlt) > 0.03) { applySky(alt); lastAlt = alt }
    const sk = skylineAt(dir)
    direct = ease(direct, smooth(-0.6, 2.5, alt) * smooth(sk - 0.6, sk + 0.6, alt), 8, dt)
    sunLight.intensity = 8 * direct * (0.35 + 0.65 * smooth(0, 25, alt))
    const cy = open ? 0.6 : cur.h / 2, R = Math.hypot(cur.w + 2, cur.d + 2, (open ? 2.4 : cur.h) + 1) / 2
    if (dir.y > 0.01) {
      // Fit the depth, not the width: far blocks must still cast into the room.
      let far = R
      for (const b of sc.blocks) for (let i = 0; i < 8; i++) {
        far = Math.max(far, (b.x + (i & 1 ? 0.5 : -0.5) * b.w) * dir.x + (b.y0 + (i & 2 ? b.h : 0) - cy) * dir.y + (b.z + (i & 4 ? 0.5 : -0.5) * b.d) * dir.z)
      }
      far = Math.min(far + 1, 400)
      sunLight.target.position.set(0, cy, 0)
      sunLight.position.set(0, cy, 0).addScaledVector(dir, far)
      const c = sunLight.shadow.camera
      c.left = c.bottom = -R; c.right = c.top = R; c.near = 0.5; c.far = far + R
      c.updateProjectionMatrix()
      sunLight.shadow.bias = -0.03 / (far + R)
    }

    // ground, ring, arc, disc
    const Rr = ringR()
    ground.position.y = -0.21
    ground.visible = cur.up <= 1
    ground.scale.setScalar(Math.max(16, Rr * 2.6))
    ring.scale.setScalar(Rr)
    marks.forEach((m, i) => {
      const b = (i * 90 - sc.facing) * RAD
      m.position.set(Math.sin(b) * (Rr + 0.45), 0.05, -Math.cos(b) * (Rr + 0.45))
      m.scale.setScalar(Rr * 0.11)
    })
    disc.position.copy(dir).multiplyScalar(Rr)
    disc.scale.setScalar(Rr * 0.9)
    disc.material.opacity = smooth(-4, 1, alt) * (0.35 + 0.65 * direct)

    // camera
    cam.az = ease(cam.az, cam.azT, 7, dt); cam.el = ease(cam.el, cam.elT, 7, dt); cam.zoom = ease(cam.zoom, cam.zoomT, 8, dt)
    const wide = W >= 900
    // Wide: clear of the UI column and the bottom sheet. Narrow: under an 80 px header, fitted to the width.
    cam.sx = ease(cam.sx, wide ? 190 : 0, 6, dt); cam.sy = ease(cam.sy, wide ? H * 0.15 : -40, 6, dt)
    cam.dist = ease(cam.dist, fitDist(), 6, dt)
    cam.ty = ease(cam.ty, open ? 0.4 : cur.h * 0.35, 6, dt)
    const az = cam.az + (s.still || drag ? 0 : Math.sin(now * 0.00012) * 0.035), D = cam.dist * cam.zoom
    camera.position.set(Math.sin(az) * Math.cos(cam.el) * D, cam.ty + Math.sin(cam.el) * D, Math.cos(az) * Math.cos(cam.el) * D)
    camera.lookAt(0, cam.ty, 0)
    camera.setViewOffset(W, H, -cam.sx, cam.sy, W, H)

    // walls between the camera and the room step aside, but keep their shadows
    for (const id of WALL_IDS) {
      const facingCam = tmp.copy(camera.position).sub(onWall(id, 0, cur.h / 2)).dot(WALLS[id].out) > 0
      const a = wallFade[id] = ease(wallFade[id], facingCam && !open ? 0.05 : 1, 8, dt), m = wallMats[id]
      m.opacity = a; m.depthWrite = a > 0.95
    }
    ray.origin.copy(camera.position)
    for (const g of blocks.children) {
      const bx = g.userData.box as THREE.Box3
      let hide = bx.containsPoint(camera.position)
      for (const [x, z] of [[0, 0], [cur.w / 2, cur.d / 2], [-cur.w / 2, cur.d / 2], [cur.w / 2, -cur.d / 2], [-cur.w / 2, -cur.d / 2]]) {
        ray.direction.set(x, 0.3, z).sub(camera.position)
        const len = ray.direction.length()
        ray.direction.normalize()
        const hit = ray.intersectBox(bx, tmp2)
        if (hit && hit.distanceTo(camera.position) < len) hide = true
      }
      g.userData.hide = hide
      g.userData.a = ease(g.userData.a ?? 1, hide ? 0.04 : 1, 8, dt)
      g.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.Material | undefined; if (m instanceof THREE.ShaderMaterial) m.uniforms.a.value = g.userData.a; else if (m) { m.opacity = g.userData.a; m.depthWrite = g.userData.a > 0.95 } })
    }

    // shafts
    let gain = 0
    const pool = V()
    const lit: { id: Wall; c: { x: number; sill: number; w: number; h: number } }[] = []
    for (const o of open ? [] : sc.openings) {
      const c = curOpen.get(o.id)!, wl = WALLS[o.wall]
      let sh = shafts.get(o.id)
      if (!sh) {
        const geo = new THREE.BufferGeometry()
        geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(24), 3))
        geo.setAttribute('f', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 0, 1, 1, 1, 1]), 1))
        geo.setIndex(SHAFT_INDEX)
        const mat = new THREE.ShaderMaterial({ uniforms: { color: { value: shaftColor }, a: { value: 0 } }, vertexShader: GLOW_VERT, fragmentShader: GLOW_FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending })
        const mesh = new THREE.Mesh(geo, mat)
        mesh.frustumCulled = false
        scene.add(mesh)
        shafts.set(o.id, sh = { mesh, mat, a: 0, lit: false })
      }
      const facing = dir.dot(wl.out)
      let on = direct > 0.05 && facing > 0.02 && dir.y > 0.01
      if (on) {
        const p = onWall(o.wall, o.x, o.sill + o.h / 2, 0.25)
        try { on = isLit(sc, p, dir) } catch { /* keep the shaft */ }
      }
      sh.lit = on
      sh.a = ease(sh.a, on ? 1 : 0, 5, dt)
      sh.mesh.visible = sh.a > 0.01
      sh.mat.uniforms.a.value = sh.a * direct * 0.22
      if (on) { gain += c.w * c.h * facing; lit.push({ id: o.wall, c }) }
      if (sh.mesh.visible && dir.y > 0.01) {
        const pos = sh.mesh.geometry.getAttribute('position') as THREE.BufferAttribute
        const corners = [[-1, 0], [1, 0], [1, 1], [-1, 1]]
        corners.forEach(([sx, sy], i) => {
          const p = onWall(o.wall, c.x + sx * c.w / 2, c.sill + sy * c.h)
          let t = p.y / dir.y
          // Stop at the first wall the beam meets.
          if (Math.abs(dir.x) > 1e-4) { const tx = ((dir.x < 0 ? 1 : -1) * cur.w / 2 - p.x) / -dir.x; if (tx > 0.01) t = Math.min(t, tx) }
          if (Math.abs(dir.z) > 1e-4) { const tz = ((dir.z < 0 ? 1 : -1) * cur.d / 2 - p.z) / -dir.z; if (tz > 0.01) t = Math.min(t, tz) }
          pos.setXYZ(i, p.x, p.y, p.z)
          pos.setXYZ(i + 4, p.x - dir.x * t, p.y - dir.y * t, p.z - dir.z * t)
        })
        pos.needsUpdate = true
        if (on) pool.add(tmp2.set((pos.getX(4) + pos.getX(6)) / 2, 0, (pos.getZ(4) + pos.getZ(6)) / 2))
      }
    }
    // Warm light thrown back up from the sun patch.
    if (lit.length) bounce.position.copy(pool.divideScalar(lit.length)).setY(0.5).clampScalar(-Math.max(cur.w, cur.d) / 2, Math.max(cur.w, cur.d) / 2)
    bounce.intensity = ease(bounce.intensity, lit.length ? Math.min(6, gain * 1.6) * direct : 0, 5, dt)
    mist.sun.value.copy(dir); mist.vw.value = W * renderer.getPixelRatio(); mist.left.value = W >= 900 ? 1 : 0
    for (const [id, sh] of shafts) if (!curOpen.has(id) || open) { scene.remove(sh.mesh); sh.mesh.geometry.dispose(); sh.mat.dispose(); shafts.delete(id) }

    // dust in the beams; warm rising air in the heat view
    heat = ease(heat, clamp(gain * direct / (cur.w * cur.d * 0.2), 0, 1), 3, dt)
    heatView = ease(heatView, s.view === 'heat' && !open ? 1 : 0, 4, dt)
    const warm = heat * heatView
    dust.visible = !open && (lit.length > 0 || warm > 0.01) && direct > 0.02
    if (dust.visible) {
      const pos = dustGeo.getAttribute('position') as THREE.BufferAttribute, al = dustGeo.getAttribute('alpha') as THREE.BufferAttribute
      const t = s.still ? 0 : now * 0.001
      for (let i = 0; i < DUST; i++) {
        const sx = dustSeed[i * 3], sy = dustSeed[i * 3 + 1], sz = dustSeed[i * 3 + 2]
        const x = (((sx + t * 0.004 * (sz - 0.5) + Math.sin(t * 0.2 + i) * 0.01) % 1 + 1) % 1 - 0.5) * cur.w
        const y = (((sy + t * (0.003 + 0.03 * warm) * (0.5 + sx)) % 1 + 1) % 1) * cur.h
        const z = (((sz + t * 0.004 * (sx - 0.5) + Math.cos(t * 0.17 + i) * 0.01) % 1 + 1) % 1 - 0.5) * cur.d
        let a = 0
        for (const { id, c } of lit) {
          const wl = WALLS[id], k = (wallDist(id) - (x * wl.out.x + z * wl.out.z)) / dir.dot(wl.out)
          const u = (x + dir.x * k) * wl.right.x + (z + dir.z * k) * wl.right.z, qy = y + dir.y * k
          if (k > 0 && Math.abs(u - c.x) < c.w / 2 && qy > c.sill && qy < c.sill + c.h) a = 0.9 * direct
        }
        pos.setXYZ(i, x, y, z)
        al.setX(i, Math.max(a, warm * 0.35 * (1 - y / cur.h)) * (0.5 + 0.5 * Math.sin(i * 12.9 + t * 0.6)))
      }
      pos.needsUpdate = al.needsUpdate = true
      dustMat.uniforms.color.value.copy(shaftColor).lerp(WARM, warm * 0.7)
      dustMat.uniforms.px.value = H * 0.07 * renderer.getPixelRatio()
      if (!s.still) moving = true
    }

    // floor map
    const key = [s.report, s.season, s.view === 'sun' || s.view === 'plants' ? s.view : '']
    const u = mapMat.uniforms
    if (key.some((v, i) => v !== mapKey[i])) {
      mapKey = key
      if (u.tA.value !== blank) u.tA.value.dispose()
      u.tA.value = u.tB.value; u.tB.value = buildMap() ?? blank; u.m.value = 0
    }
    if (u.m.value < 1) { u.m.value = Math.min(1, u.m.value + dt / 1.1); moving = true }
    map.scale.set(cur.w, 1, cur.d)

    // furniture
    deskA = ease(deskA, s.view === 'desk' ? 1 : 0, 6, dt)
    deskLift = ease(deskLift, drag?.kind === 'desk' ? 0.14 : 0, 12, dt)
    desk.visible = deskA > 0.01
    desk.position.set(ease(desk.position.x, sc.desk.x, 14, dt), deskLift - (1 - deskA) * 0.1, ease(desk.position.z, sc.desk.z, 14, dt))
    let turn = -sc.desk.turn * RAD
    turn += Math.round((desk.rotation.y - turn) / (2 * Math.PI)) * 2 * Math.PI
    desk.rotation.y = ease(desk.rotation.y, turn, 9, dt)
    mats.oak.opacity = mats.dark.opacity = mats.cloth.opacity = deskA
    const showPlant = s.view === 'plants' && s.pick
    if (s.pick && (plantS < 0.02 || !plant.visible)) plant.position.set(s.pick.x, 0, s.pick.z)
    else if (s.pick) plant.position.set(ease(plant.position.x, s.pick.x, 10, dt), 0, ease(plant.position.z, s.pick.z, 10, dt))
    // A real spring, so the pot lands with a little bounce.
    plantV += ((showPlant ? 1 : 0) - plantS) * 140 * dt - plantV * 13 * dt
    plantS += plantV * dt
    if (Math.abs(plantV) > 1e-3 || Math.abs((showPlant ? 1 : 0) - plantS) > 1e-3) moving = true
    plant.visible = plantS > 0.01
    plant.scale.setScalar(Math.max(0.001, plantS))
  }

  function tick(now: number) {
    raf = 0
    if (!st || lost || document.hidden) return
    // Nothing but the idle drift going on: half the frame rate is plenty.
    if (!moving && frame++ % 2) { raf = requestAnimationFrame(tick); return }
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016)
    last = now
    moving = false
    step(dt, now)
    renderer.render(scene, camera)
    if (moving || drag || !st.still) raf = requestAnimationFrame(tick)
  }
  const kick = () => { if (!raf && st && !lost) { last = performance.now(); moving = true; raf = requestAnimationFrame(tick) } }

  // --- pointer
  const caster = new THREE.Raycaster(), ndc = new THREE.Vector2(), ptrs = new Map<number, { x: number; y: number }>()
  const floorPlane = new THREE.Plane(V(0, 1, 0), 0), plane = new THREE.Plane()
  let drag: null | { kind: 'orbit' | 'desk' | 'opening' | 'pinch'; id?: string; moved: number; ox: number; oy: number; gap: number } = null
  const aim = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect()
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1)
    caster.setFromCamera(ndc, camera)
  }
  const glassAt = () => (caster.intersectObjects(pickables, false)[0]?.object.userData.id as string | undefined) ?? null
  const wallPoint = (o: Opening) => {
    plane.setFromNormalAndCoplanarPoint(WALLS[o.wall].out, onWall(o.wall, 0, 0, -T / 2))
    const p = caster.ray.intersectPlane(plane, V())
    return p && { u: p.dot(WALLS[o.wall].right), y: p.y }
  }
  const gap = () => { const [a, b] = [...ptrs.values()]; return Math.hypot(a.x - b.x, a.y - b.y) }

  function down(e: PointerEvent) {
    if (!st) return
    canvas.setPointerCapture(e.pointerId)
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (ptrs.size === 2) { drag = { kind: 'pinch', moved: 9, ox: 0, oy: 0, gap: gap() }; return }
    aim(e)
    drag = { kind: 'orbit', moved: 0, ox: 0, oy: 0, gap: 0 }
    if (st.view === 'setup' && st.scene.space === 'room') {
      const id = glassAt(), o = st.scene.openings.find((o) => o.id === id), p = o && wallPoint(o)
      if (o && p) { drag = { kind: 'opening', id: o.id, moved: 0, ox: p.u - o.x, oy: p.y - o.sill, gap: 0 }; cbs.select(o.id) }
    } else if (st.view === 'desk' && caster.intersectObject(desk, true).length) {
      const p = caster.ray.intersectPlane(floorPlane, V())
      if (p) drag = { kind: 'desk', moved: 0, ox: p.x - st.scene.desk.x, oy: p.z - st.scene.desk.z, gap: 0 }
    }
    kick()
  }
  function move(e: PointerEvent) {
    if (!st) return
    const prev = ptrs.get(e.pointerId)
    if (!prev || !drag) {
      if (st.view === 'setup' || st.view === 'desk') {
        aim(e)
        const h = st.view === 'setup' ? glassAt() : null
        if (h !== hover) { hover = h; roomDirty = true; kick() }
        canvas.style.cursor = h || (st.view === 'desk' && caster.intersectObject(desk, true).length) ? 'grab' : ''
      }
      return
    }
    const dx = e.clientX - prev.x, dy = e.clientY - prev.y
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY })
    drag.moved += Math.abs(dx) + Math.abs(dy)
    const sc = st.scene
    if (drag.kind === 'pinch' && ptrs.size === 2) {
      const g = gap()
      cam.zoomT = clamp(cam.zoomT * drag.gap / Math.max(1, g), 0.5, 2.2)
      drag.gap = g
    } else if (drag.kind === 'orbit') {
      cam.azT -= dx * 0.006
      cam.elT = clamp(cam.elT + dy * 0.005, 0.14, 1.45)
    } else if (drag.kind === 'desk') {
      aim(e)
      const p = caster.ray.intersectPlane(floorPlane, V())
      if (p) cbs.desk({ x: clamp(p.x - drag.ox, -sc.w / 2 + 0.3, sc.w / 2 - 0.3), z: clamp(p.z - drag.oy, -sc.d / 2 + 0.3, sc.d / 2 - 0.3) })
    } else if (drag.kind === 'opening') {
      aim(e)
      const o = sc.openings.find((o) => o.id === drag!.id), p = o && wallPoint(o)
      if (o && p) {
        const half = Math.max(0, ((o.wall === 'front' || o.wall === 'back' ? sc.w : sc.d) - o.w) / 2)
        cbs.opening(o.id, { x: Math.round(clamp(p.u - drag.ox, -half, half) * 100) / 100, sill: Math.round(clamp(p.y - drag.oy, 0, Math.max(0, sc.h - o.h)) * 100) / 100 })
      }
    }
    kick()
  }
  function up(e: PointerEvent) {
    if (st && drag && drag.kind === 'orbit' && drag.moved < 6 && ptrs.has(e.pointerId)) {
      aim(e)
      const p = caster.ray.intersectPlane(floorPlane, V()), sc = st.scene
      if (st.view === 'setup') cbs.select(null)
      else if (p && Math.abs(p.x) <= sc.w / 2 && Math.abs(p.z) <= sc.d / 2) cbs.pick({ x: p.x, z: p.z })
    }
    ptrs.delete(e.pointerId)
    drag = ptrs.size ? { kind: 'orbit', moved: 9, ox: 0, oy: 0, gap: 0 } : null
    kick()
  }
  function wheel(e: WheelEvent) {
    e.preventDefault()
    cam.zoomT = clamp(cam.zoomT * Math.exp(e.deltaY * 0.0015), 0.5, 2.2)
    kick()
  }
  const onLost = (e: Event) => { e.preventDefault(); lost = true; cancelAnimationFrame(raf); raf = 0 }
  const onBack = () => { lost = false; lastAlt = 999; kick() }
  canvas.addEventListener('pointerdown', down)
  canvas.addEventListener('pointermove', move)
  canvas.addEventListener('pointerup', up)
  canvas.addEventListener('pointercancel', up)
  canvas.addEventListener('wheel', wheel, { passive: false })
  canvas.addEventListener('webglcontextlost', onLost)
  canvas.addEventListener('webglcontextrestored', onBack)
  document.addEventListener('visibilitychange', kick)

  function resize() {
    W = Math.max(1, canvas.clientWidth); H = Math.max(1, canvas.clientHeight)
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1))
    renderer.setSize(W, H, false)
    camera.aspect = W / H
    camera.updateProjectionMatrix()
    kick()
  }

  return {
    ok: true,
    update(s) {
      const first = !st
      if (st && (st.scene.space !== s.scene.space || st.selected !== s.selected || st.scene.openings.length !== s.scene.openings.length || st.scene.openings.some((o, i) => o.wall !== s.scene.openings[i].wall))) roomDirty = true
      st = s
      const ids = new Set(s.scene.openings.map((o) => o.id))
      for (const id of [...curOpen.keys()]) if (!ids.has(id)) { curOpen.delete(id); roomDirty = true }
      // A new opening grows out of its centre line instead of popping in.
      for (const o of s.scene.openings) if (!curOpen.has(o.id)) { curOpen.set(o.id, { x: o.x, sill: o.sill, w: first ? o.w : 0.05, h: o.h, shade: o.shade }); roomDirty = true }
      if (first) {
        Object.assign(cur, { w: s.scene.w, d: s.scene.d, h: s.scene.h, up: s.scene.up })
        dir.set(s.sun.dir.x, s.sun.dir.y, s.sun.dir.z)
        desk.position.set(s.scene.desk.x, 0, s.scene.desk.z)
        resize()
        cam.dist = 0
        step(0, 0)
        cam.dist = fitDist(); cam.sx = W >= 900 ? 190 : 0; cam.sy = W >= 900 ? H * 0.15 : -40
      }
      const bk = JSON.stringify(s.scene.blocks) + s.scene.up
      if (bk !== blocksKey) { blocksKey = bk; buildBlocks() }
      if (s.arc !== arcSrc) { arcSrc = s.arc; buildArc() }
      kick()
    },
    resize,
    dispose() {
      cancelAnimationFrame(raf)
      st = null
      canvas.removeEventListener('pointerdown', down)
      canvas.removeEventListener('pointermove', move)
      canvas.removeEventListener('pointerup', up)
      canvas.removeEventListener('pointercancel', up)
      canvas.removeEventListener('wheel', wheel)
      canvas.removeEventListener('webglcontextlost', onLost)
      canvas.removeEventListener('webglcontextrestored', onBack)
      document.removeEventListener('visibilitychange', kick)
      scene.traverse((o) => {
        const m = o as THREE.Mesh
        m.geometry?.dispose()
        for (const mat of ([] as THREE.Material[]).concat(m.material ?? [])) {
          for (const v of Object.values(mat)) if (v instanceof THREE.Texture) v.dispose()
          mat.dispose()
        }
      })
      for (const m of [...Object.values(mats), ...Object.values(wallMats)]) m.dispose()
      for (const t of [skyTex, fadeTex, glowTex, blank, mapMat.uniforms.tA.value, mapMat.uniforms.tB.value]) t.dispose()
      unit.dispose()
      renderer.dispose()
    },
    onpick(cb) { cbs.pick = cb },
    ondesk(cb) { cbs.desk = cb },
    onopening(cb) { cbs.opening = cb },
    onselect(cb) { cbs.select = cb },
  }
}
