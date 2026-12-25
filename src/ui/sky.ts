export interface Sky { top: string; mid: string; low: string; sun: string; ink: string; dark: boolean }

// Sun altitude in degrees → top, mid, low, sun colour.
const KEYS: [number, number, number, number, number][] = [
  [-18, 0x0b1230, 0x141d42, 0x1f2a55, 0x8fa3d9],
  [-8, 0x131a45, 0x2a2f66, 0x4a3f73, 0xb7a7d6],
  [-3, 0x2b3470, 0x7a5a8c, 0xe08a6a, 0xffb07a],
  [1, 0x4f6fae, 0xe9a482, 0xffcf9a, 0xffb469],
  [6, 0x6f9bd6, 0xf3cfae, 0xffe6c4, 0xffd08a],
  [15, 0x7fb2e8, 0xcfe2f3, 0xf4ead9, 0xffe7b8],
  [35, 0x6aa7e6, 0xbcd9f2, 0xeef1ee, 0xfff3d6],
  [90, 0x5b9be0, 0xb3d4f1, 0xe9f0f2, 0xfffaf0],
]

const mix = (a: number, b: number, t: number) => {
  let out = 0
  for (const sh of [16, 8, 0]) {
    const x = (a >> sh) & 255, y = (b >> sh) & 255
    out |= Math.round(x + (y - x) * t) << sh
  }
  return out
}
const hex = (n: number) => '#' + n.toString(16).padStart(6, '0')
const lum = (n: number) => {
  const c = (v: number) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
  return 0.2126 * c((n >> 16) & 255) + 0.7152 * c((n >> 8) & 255) + 0.0722 * c(n & 255)
}
const contrast = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)

export function skyAt(alt: number): Sky {
  const a = Math.min(90, Math.max(-18, alt))
  let i = 0
  while (i < KEYS.length - 2 && a > KEYS[i + 1][0]) i++
  const k0 = KEYS[i], k1 = KEYS[i + 1]
  let t = (a - k0[0]) / (k1[0] - k0[0])
  t = t * t * (3 - 2 * t)
  const mid = mix(k0[2], k1[2], t), L = lum(mid)
  // Soft inks where they pass 4.5:1; pure black or white always passes on one side.
  const ink = [0x1d1a16, 0xfff7ea, 0x000000, 0xffffff].find((c) => contrast(lum(c), L) >= 4.5) ?? 0x000000
  return { top: hex(mix(k0[1], k1[1], t)), mid: hex(mid), low: hex(mix(k0[3], k1[3], t)), sun: hex(mix(k0[4], k1[4], t)), ink: hex(ink), dark: lum(ink) > 0.5 }
}
