// 引擎跑在 Web Worker，避免思考時畫面卡住
import { Position, notation } from './rules.js'
import { Searcher, aiMove } from './search.js'
import { judge, explain } from '../coach/judge.js'

const searcher = new Searcher()

function build(moves) {
  const pos = new Position()
  for (const m of moves) pos.make(m)
  return pos
}

self.onmessage = (e) => {
  const { id, type, moves, level, move } = e.data
  const pos = build(moves)
  let res
  if (type === 'play') {
    res = { move: aiMove(searcher, pos, level) }
  } else if (type === 'judge') {
    res = judge(searcher, pos, move)
  } else if (type === 'hint') {
    const r = searcher.search(pos, { maxDepth: 6, timeMs: 800 })
    res = r.move ? { move: r.move, text: notation(pos, r.move), why: explain(pos, r.move, r.score) } : { move: 0 }
  }
  self.postMessage({ id, res })
}
