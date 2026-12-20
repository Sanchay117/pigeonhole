import { createReviewer } from '../lib/reviewer.ts'
const ready = fetch(new URL('../pigeonhole.wasm', self.location.href)).then(async (r) => {
  if (!r.ok) throw Error('Reviewer contract unavailable')
  return createReviewer(new Uint8Array(await r.arrayBuffer()), async () => true)
})
self.onmessage = async (event) => {
  try {
    self.postMessage(await (await ready)(event.data))
  } catch (error) {
    self.postMessage({ error: String(error) })
  }
}
