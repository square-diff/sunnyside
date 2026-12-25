import { adviseDesk, adviseShade, analyse, type Scene } from './engine/index.ts'

/** Sends the report first so the page can move, then the slower advice. */
onmessage = ({ data: { id, scene } }: MessageEvent<{ id: number; scene: Scene }>) => {
  try {
    postMessage({ id, report: analyse(scene) })
    postMessage({ id, deskAdvice: adviseDesk(scene), shadeAdvice: adviseShade(scene) })
  } catch (e) {
    postMessage({ id, error: String(e) })
  }
}
