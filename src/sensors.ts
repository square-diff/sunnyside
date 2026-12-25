// The phone's compass and tilt. The compass gives magnetic north; no declination model is applied.

const RAD = Math.PI / 180
const wrap = (deg: number) => ((deg % 360) + 360) % 360

/**
 * Where the back camera points, from DeviceOrientation angles (rotation Z alpha, X' beta, Y'' gamma
 * in an east, north, up frame): the device's -z axis. Heading clockwise from north, tilt above the horizon.
 */
export function aim(alpha: number, beta: number, gamma: number): { heading: number; tilt: number } {
  const a = alpha * RAD, b = beta * RAD, g = gamma * RAD
  const east = -(Math.cos(a) * Math.sin(g) + Math.cos(g) * Math.sin(a) * Math.sin(b))
  const north = -(Math.sin(a) * Math.sin(g) - Math.cos(a) * Math.cos(g) * Math.sin(b))
  const up = -(Math.cos(b) * Math.cos(g))
  return { heading: wrap(Math.atan2(east, north) / RAD), tilt: Math.asin(Math.max(-1, Math.min(1, up))) / RAD }
}

export const canSense = (): boolean => !!globalThis.matchMedia?.('(pointer: coarse)').matches && 'DeviceOrientationEvent' in globalThis

type Reading = DeviceOrientationEvent & { webkitCompassHeading?: number }

/** Call from a tap. Resolves with a stop function once readings arrive. */
export async function heading(cb: (headingDegrees: number, tiltDegrees: number) => void): Promise<() => void> {
  const Orientation = (globalThis as { DeviceOrientationEvent?: { requestPermission?: () => Promise<string> } }).DeviceOrientationEvent
  if (!Orientation) throw new Error('This device has no compass the browser can read.')
  if (Orientation.requestPermission) {
    const answer = await Orientation.requestPermission().catch(() => 'denied')
    if (answer !== 'granted') throw new Error('Motion access was refused. Allow it in the browser settings, then try again.')
  }
  let x = 0, y = 0, t = 0, first = true
  // iOS: alpha starts at an arbitrary zero, so learn its offset from the compass.
  let offset: number | null = null
  let ready: () => void = () => {}
  const read = (e: Reading) => {
    const { alpha, beta, gamma, webkitCompassHeading: compass } = e
    if (alpha == null || beta == null || gamma == null) return
    if (compass == null && !(e.type === 'deviceorientationabsolute' || e.absolute)) return
    const now = aim(alpha, beta, gamma)
    let h = now.heading
    if (compass != null) {
      // Only trustworthy while the camera is tipped towards the floor: past upright, iOS's compass can turn right round.
      if (beta > 20 && beta < 70 && Math.abs(gamma) < 30) offset = compass - now.heading
      h = offset == null ? compass : wrap(now.heading + offset)
    }
    const k = first ? 1 : 0.25
    x += k * (Math.cos(h * RAD) - x)
    y += k * (Math.sin(h * RAD) - y)
    t += k * (now.tilt - t)
    first = false
    ready()
    cb(wrap(Math.atan2(y, x) / RAD), t)
  }
  const events = ['deviceorientationabsolute', 'deviceorientation']
  const stop = () => events.forEach((n) => removeEventListener(n, read as EventListener))
  events.forEach((n) => addEventListener(n, read as EventListener))
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => { stop(); reject(new Error('No compass reading arrived. This device may not have one.')) }, 3000)
    ready = () => { clearTimeout(timer); resolve() }
  })
  return stop
}
