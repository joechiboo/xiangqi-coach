// 主執行緒這邊呼叫引擎的包裝（Promise 介面）
let worker = null
let seq = 0
const pending = new Map()

function call(type, payload) {
  if (!worker) {
    worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' })
    worker.onmessage = (e) => {
      const p = pending.get(e.data.id)
      pending.delete(e.data.id)
      p?.(e.data.res)
    }
  }
  return new Promise((resolve) => {
    const id = ++seq
    pending.set(id, resolve)
    worker.postMessage({ id, type, ...payload })
  })
}

/** moves 一律是從開局算起的著法陣列（純數字） */
export const engine = {
  play: (moves, level) => call('play', { moves: [...moves], level }),
  judge: (moves, move) => call('judge', { moves: [...moves], move }),
  hint: (moves) => call('hint', { moves: [...moves] }),
}
