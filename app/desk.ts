import type { RequestReview } from '../lib/reviewer.ts'
export async function withReviewer<T>(run: (request: RequestReview) => Promise<T>) {
  const worker = new Worker(new URL('./reviewer.worker.ts', import.meta.url), { type: 'module' })
  const request: RequestReview = (message) =>
    new Promise((resolve, reject) => {
      worker.onerror = (e) => reject(Error(e.message || 'Reviewer unavailable'))
      worker.onmessage = (e) => (e.data.error ? reject(Error(e.data.error)) : resolve(e.data))
      worker.postMessage(message)
    })
  try {
    return await run(request)
  } finally {
    worker.terminate()
  }
}
