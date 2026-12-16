// 搜尋：疊代加深 alpha-beta ＋ 寧靜搜尋 ＋ 置換表 ＋ 空著裁剪
export const MATE = 30000
export const NEAR_MATE = MATE - 200
const INF = 32000
const MAX_PLY = 96
const TT_BITS = 18
const TT_SIZE = 1 << TT_BITS
const TT_MASK = TT_SIZE - 1
const EXACT = 1, LOWER = 2, UPPER = 3
const MVV = [0, 1000, 12, 12, 27, 60, 28, 3]

const now = () => performance.now()

export class Searcher {
  constructor() {
    this.ttLo = new Int32Array(TT_SIZE)
    this.ttHi = new Int32Array(TT_SIZE)
    this.ttMove = new Int16Array(TT_SIZE)
    this.ttScore = new Int16Array(TT_SIZE)
    this.ttDepth = new Int8Array(TT_SIZE)
    this.ttFlag = new Int8Array(TT_SIZE)
    this.history = new Int32Array(90 * 128)
    this.killers = new Int32Array(MAX_PLY * 2)
    this.nodes = 0
  }

  /** 找最佳著法。回傳 { move, score, depth }；無著可走時 move = 0 */
  search(pos, { maxDepth = 6, timeMs = 1000 } = {}) {
    this.pos = pos
    this.nodes = 0
    this.stop = false
    this.deadline = now() + timeMs
    this.history.fill(0)
    this.killers.fill(0)
    this.rootBest = 0
    let best = { move: 0, score: -MATE, depth: 0 }
    for (let d = 1; d <= maxDepth; d++) {
      this.rootDepth = d
      const r = this.root(d)
      if (r.move) {
        best = { move: r.move, score: r.score, depth: d }
        this.rootBest = r.move
      } else if (d === 1) break // 沒有合法著法
      if (this.stop || Math.abs(best.score) >= NEAR_MATE) break
      if (now() - (this.deadline - timeMs) > timeMs * 0.6) break // 剩下的時間不夠再深一層
    }
    return best
  }

  /** 每個根著法各自完整搜尋，回傳依分數排序的清單（給低難度加隨機用） */
  rootScores(pos, depth) {
    this.pos = pos
    this.stop = false
    this.rootDepth = 1 // 不啟用計時
    this.deadline = Infinity
    this.history.fill(0)
    this.killers.fill(0)
    const s = pos.side
    const list = []
    for (const m of pos.gen(false)) {
      pos.make(m)
      if (!pos.inCheck(s)) list.push({ move: m, score: -this.negamax(depth - 1, -INF, INF, 1, true) })
      pos.undo()
    }
    return list.sort((a, b) => b.score - a.score)
  }

  root(depth) {
    const pos = this.pos, s = pos.side
    const moves = this.order(pos.gen(false), this.rootBest, 0)
    let alpha = -INF, best = 0, bestScore = -INF
    for (let i = 0; i < moves.length; i++) {
      const m = moves[i]
      pos.make(m)
      if (pos.inCheck(s)) {
        pos.undo()
        continue
      }
      const sc = -this.negamax(depth - 1, -INF, -alpha, 1, true)
      pos.undo()
      if (this.stop) break
      if (sc > bestScore) {
        bestScore = sc
        best = m
        if (sc > alpha) alpha = sc
      }
    }
    return { move: best, score: bestScore }
  }

  order(moves, ttMove, ply) {
    const b = this.pos.b, hist = this.history
    const k1 = this.killers[ply * 2], k2 = this.killers[ply * 2 + 1]
    const keys = new Array(moves.length)
    for (let i = 0; i < moves.length; i++) {
      const m = moves[i]
      let sc
      const cap = b[m & 127]
      if (m === ttMove) sc = 10000000
      else if (cap) sc = 1000000 + MVV[Math.abs(cap)] * 100 - MVV[Math.abs(b[m >> 7])]
      else if (m === k1 || m === k2) sc = 900000
      else sc = Math.min(hist[m], 800000)
      keys[i] = sc * 16384 + m
    }
    keys.sort((x, y) => y - x)
    for (let i = 0; i < keys.length; i++) moves[i] = keys[i] % 16384
    return moves
  }

  negamax(depth, alpha, beta, ply, nullOk) {
    const pos = this.pos
    if ((++this.nodes & 2047) === 0 && this.rootDepth > 1 && now() > this.deadline) this.stop = true
    if (this.stop) return 0
    if (pos.repeated()) return 0
    if (ply >= MAX_PLY - 1) return pos.evaluate()

    const s = pos.side
    const inChk = pos.inCheck(s)
    if (inChk && ply < this.rootDepth * 2 + 4) depth++
    if (depth <= 0) return this.quiesce(alpha, beta, ply, 0)

    const lo = pos.lo, hi = pos.hi, idx = lo & TT_MASK
    let ttMove = 0
    if (this.ttLo[idx] === lo && this.ttHi[idx] === hi) {
      ttMove = this.ttMove[idx]
      if (this.ttDepth[idx] >= depth) {
        let sc = this.ttScore[idx]
        if (sc > NEAR_MATE) sc -= ply
        else if (sc < -NEAR_MATE) sc += ply
        const f = this.ttFlag[idx]
        if (f === EXACT) return sc
        if (f === LOWER && sc >= beta) return sc
        if (f === UPPER && sc <= alpha) return sc
      }
    }

    if (nullOk && !inChk && depth >= 3 && pos.hasMajors()) {
      pos.makeNull()
      const sc = -this.negamax(depth - 3, -beta, -beta + 1, ply + 1, false)
      pos.undo()
      if (this.stop) return 0
      if (sc >= beta && sc < NEAR_MATE) return beta
    }

    const moves = this.order(pos.gen(false), ttMove, ply)
    const alpha0 = alpha
    let best = -INF, bestMove = 0, legal = 0
    for (let i = 0; i < moves.length; i++) {
      const m = moves[i]
      const cap = pos.b[m & 127]
      pos.make(m)
      if (pos.inCheck(s)) {
        pos.undo()
        continue
      }
      legal++
      const sc = -this.negamax(depth - 1, -beta, -alpha, ply + 1, true)
      pos.undo()
      if (this.stop) return 0
      if (sc > best) {
        best = sc
        bestMove = m
        if (sc > alpha) {
          alpha = sc
          if (sc >= beta) {
            if (!cap) {
              if (this.killers[ply * 2] !== m) {
                this.killers[ply * 2 + 1] = this.killers[ply * 2]
                this.killers[ply * 2] = m
              }
              this.history[m] += depth * depth
            }
            break
          }
        }
      }
    }
    if (!legal) return -MATE + ply // 被將死或困斃都算輸

    let store = best
    if (store > NEAR_MATE) store += ply
    else if (store < -NEAR_MATE) store -= ply
    this.ttLo[idx] = lo
    this.ttHi[idx] = hi
    this.ttMove[idx] = bestMove
    this.ttScore[idx] = store
    this.ttDepth[idx] = depth
    this.ttFlag[idx] = best >= beta ? LOWER : best > alpha0 ? EXACT : UPPER
    return best
  }

  quiesce(alpha, beta, ply, qd) {
    const pos = this.pos
    this.nodes++
    if (ply >= MAX_PLY - 1) return pos.evaluate()
    const s = pos.side
    const inChk = pos.inCheck(s)
    let moves
    if (inChk) {
      if (qd >= 6) return pos.evaluate()
      moves = pos.gen(false)
    } else {
      const stand = pos.evaluate()
      if (stand >= beta) return stand
      if (stand > alpha) alpha = stand
      if (qd >= 8) return alpha
      moves = pos.gen(true)
    }
    this.order(moves, 0, ply)
    let legal = 0
    for (let i = 0; i < moves.length; i++) {
      pos.make(moves[i])
      if (pos.inCheck(s)) {
        pos.undo()
        continue
      }
      legal++
      const sc = -this.quiesce(-beta, -alpha, ply + 1, qd + 1)
      pos.undo()
      if (sc > alpha) {
        alpha = sc
        if (sc >= beta) return sc
      }
    }
    if (inChk && !legal) return -MATE + ply
    return alpha
  }
}

export const LEVELS = [
  { id: 1, name: '初級', desc: '只看兩步，偶爾會走錯' },
  { id: 2, name: '中級', desc: '看三步，不太會白送子' },
  { id: 3, name: '高級', desc: '每步想 2 秒，盡全力' },
]

function pickWithin(list, margin, rand) {
  list.sort((a, b) => b.score - a.score)
  const top = list[0].score
  const pool = list.filter((x) => x.score >= top - margin)
  return pool[Math.floor(rand() * pool.length)].move
}

// 開局的正常出子（紅方座標；黑方用 89 - sq 對稱過去）：[from, to, 加分]
const sq = (r, c) => r * 9 + c
const DEVELOP = [
  [sq(9, 1), sq(7, 2), 40], [sq(9, 7), sq(7, 6), 40], // 跳正馬
  [sq(7, 1), sq(7, 4), 35], [sq(7, 7), sq(7, 4), 35], // 中炮
  [sq(9, 0), sq(8, 0), 30], [sq(9, 8), sq(8, 8), 30], // 橫車
  [sq(9, 0), sq(9, 1), 30], [sq(9, 8), sq(9, 7), 30], // 直車
  [sq(6, 2), sq(5, 2), 18], [sq(6, 6), sq(5, 6), 18], // 挺三七兵
  [sq(9, 2), sq(7, 4), 18], [sq(9, 6), sq(7, 4), 18], // 飛相
  [sq(9, 3), sq(8, 4), 10], [sq(9, 5), sq(8, 4), 10], // 補仕
]
const OPENING_PLIES = 12

/** 開局階段替「正常出子」的著法加分，讓 AI 的開局像樣而且每盤有變化 */
function withDevelopBonus(list, side) {
  for (const x of list) {
    const from = side === 1 ? x.move >> 7 : 89 - (x.move >> 7)
    const to = side === 1 ? x.move & 127 : 89 - (x.move & 127)
    const hit = DEVELOP.find((d) => d[0] === from && d[1] === to)
    if (hit) x.score += hit[2]
  }
  return list
}

/** 依難度挑一步棋。無著可走回傳 0 */
export function aiMove(searcher, pos, level, rand = Math.random) {
  const opening = pos.hist.length < OPENING_PLIES
  if (level === 3 && !opening) return searcher.search(pos, { maxDepth: 12, timeMs: 2000 }).move
  const list = searcher.rootScores(pos, level === 1 ? 2 : level === 2 ? 3 : 4)
  if (!list.length) return 0
  if (opening) withDevelopBonus(list, pos.side)
  if (level === 1) return pickWithin(list, rand() < 0.25 ? 220 : opening ? 40 : 70, rand)
  const pick = pickWithin(list, level === 2 ? 20 : 12, rand)
  if (level === 2) return pick
  // 高級：開局挑的變化著法要通過深一點的驗算，差太多就改走引擎的最佳著法
  const best = searcher.search(pos, { maxDepth: 12, timeMs: 1200 })
  if (!best.move || best.move === pick) return pick
  pos.make(pick)
  const reply = searcher.search(pos, { maxDepth: Math.max(1, best.depth - 1), timeMs: 800 })
  pos.undo()
  return best.score + reply.score > 40 ? best.move : pick
}
