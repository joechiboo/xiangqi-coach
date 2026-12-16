// 象棋規則：棋盤表示、走法產生、將軍判定、中文記譜
// 棋盤 10 列 × 9 行，sq = row * 9 + col；row 0 是黑方底線，row 9 是紅方底線
// 棋子用整數：紅正黑負；著法 m = from << 7 | to
import { PV } from './eval.js'

export const RED = 1
export const BLACK = -1
export const K = 1, A = 2, B = 3, N = 4, R = 5, C = 6, P = 7
export const START_FEN = 'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w'

export const rowOf = (sq) => (sq / 9) | 0
export const colOf = (sq) => sq % 9
export const moveFrom = (m) => m >> 7
export const moveTo = (m) => m & 127
export const mkMove = (from, to) => (from << 7) | to

const inBoard = (r, c) => r >= 0 && r < 10 && c >= 0 && c < 9
const inPalace = (r, c) => c >= 3 && c <= 5 && (r <= 2 || r >= 7)

// ---- 預先算好的走法表 ----
const RAYS = [] // RAYS[sq] = 四個方向各自的格子序列
const KM = [] // 將帥
const AM = [] // 士
const BM = [] // 象：[to, 象眼, ...]
const NM = [] // 馬：[to, 馬腳, ...]
const NATK = [] // 能攻擊到 sq 的馬位：[from, 馬腳, ...]
for (let sq = 0; sq < 90; sq++) NATK.push([])
for (let sq = 0; sq < 90; sq++) {
  const r = rowOf(sq), c = colOf(sq)
  RAYS.push(
    [[-1, 0], [1, 0], [0, -1], [0, 1]].map(([dr, dc]) => {
      const a = []
      let rr = r + dr, cc = c + dc
      while (inBoard(rr, cc)) {
        a.push(rr * 9 + cc)
        rr += dr
        cc += dc
      }
      return a
    }),
  )
  const km = [], am = [], bm = [], nm = []
  if (inPalace(r, c)) {
    for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
      if (inBoard(r + dr, c + dc) && inPalace(r + dr, c + dc)) km.push((r + dr) * 9 + c + dc)
    }
    for (const [dr, dc] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) {
      if (inBoard(r + dr, c + dc) && inPalace(r + dr, c + dc)) am.push((r + dr) * 9 + c + dc)
    }
  }
  for (const [dr, dc] of [[-2, -2], [-2, 2], [2, -2], [2, 2]]) {
    const tr = r + dr, tc = c + dc
    if (inBoard(tr, tc) && r < 5 === tr < 5) bm.push(tr * 9 + tc, (r + dr / 2) * 9 + c + dc / 2)
  }
  for (const [dr, dc, lr, lc] of [
    [-2, -1, -1, 0], [-2, 1, -1, 0], [2, -1, 1, 0], [2, 1, 1, 0],
    [-1, -2, 0, -1], [1, -2, 0, -1], [-1, 2, 0, 1], [1, 2, 0, 1],
  ]) {
    const tr = r + dr, tc = c + dc
    if (inBoard(tr, tc)) {
      const leg = (r + lr) * 9 + c + lc
      nm.push(tr * 9 + tc, leg)
      NATK[tr * 9 + tc].push(sq, leg)
    }
  }
  KM.push(km)
  AM.push(am)
  BM.push(bm)
  NM.push(nm)
}

// ---- Zobrist（固定種子，結果可重現）----
function mulberry32(a) {
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return (t ^ (t >>> 14)) | 0
  }
}
const rnd = mulberry32(20261214)
const ZL = new Int32Array(15 * 90).map(() => rnd())
const ZH = new Int32Array(15 * 90).map(() => rnd())
const SIDE_L = rnd()
const SIDE_H = rnd()

const FEN_CHAR = { k: K, a: A, b: B, e: B, n: N, h: N, r: R, c: C, p: P }
const FEN_OUT = ' kabnrcp'

export class Position {
  constructor(fen = START_FEN) {
    this.b = new Int8Array(90)
    this.kpos = [0, 0] // [紅帥, 黑將]
    this.load(fen)
  }

  load(fen) {
    const [rows, side] = fen.trim().split(/\s+/)
    this.b.fill(0)
    let sq = 0
    for (const ch of rows) {
      if (ch === '/') continue
      if (ch >= '1' && ch <= '9') {
        sq += +ch
        continue
      }
      const t = FEN_CHAR[ch.toLowerCase()]
      this.b[sq++] = ch === ch.toLowerCase() ? -t : t
    }
    this.side = side === 'b' ? BLACK : RED
    this.hist = []
    this.lo = this.side === BLACK ? SIDE_L : 0
    this.hi = this.side === BLACK ? SIDE_H : 0
    this.score = 0
    for (let i = 0; i < 90; i++) {
      const p = this.b[i]
      if (!p) continue
      const j = (p + 7) * 90 + i
      this.lo ^= ZL[j]
      this.hi ^= ZH[j]
      this.score += PV[j]
      if (p === K) this.kpos[0] = i
      else if (p === -K) this.kpos[1] = i
    }
  }

  toFen() {
    let s = ''
    for (let r = 0; r < 10; r++) {
      let empty = 0
      for (let c = 0; c < 9; c++) {
        const p = this.b[r * 9 + c]
        if (!p) {
          empty++
          continue
        }
        if (empty) s += empty
        empty = 0
        const ch = FEN_OUT[Math.abs(p)]
        s += p > 0 ? ch.toUpperCase() : ch
      }
      if (empty) s += empty
      if (r < 9) s += '/'
    }
    return s + (this.side === RED ? ' w' : ' b')
  }

  make(m) {
    const from = m >> 7, to = m & 127, b = this.b
    const p = b[from], cap = b[to]
    this.hist.push({ m, cap, lo: this.lo, hi: this.hi, score: this.score })
    const i = (p + 7) * 90
    this.lo ^= ZL[i + from] ^ ZL[i + to] ^ SIDE_L
    this.hi ^= ZH[i + from] ^ ZH[i + to] ^ SIDE_H
    this.score += PV[i + to] - PV[i + from]
    if (cap) {
      const j = (cap + 7) * 90 + to
      this.lo ^= ZL[j]
      this.hi ^= ZH[j]
      this.score -= PV[j]
    }
    b[to] = p
    b[from] = 0
    if (p === K) this.kpos[0] = to
    else if (p === -K) this.kpos[1] = to
    this.side = -this.side
  }

  undo() {
    const h = this.hist.pop()
    this.side = -this.side
    this.lo = h.lo
    this.hi = h.hi
    this.score = h.score
    if (h.m === 0) return // 空著
    const from = h.m >> 7, to = h.m & 127, b = this.b
    const p = b[to]
    b[from] = p
    b[to] = h.cap
    if (p === K) this.kpos[0] = from
    else if (p === -K) this.kpos[1] = from
  }

  makeNull() {
    this.hist.push({ m: 0, cap: 0, lo: this.lo, hi: this.hi, score: this.score })
    this.lo ^= SIDE_L
    this.hi ^= SIDE_H
    this.side = -this.side
  }

  /** 以走子方視角的局面分 */
  evaluate() {
    return this.score * this.side
  }

  /** s 方的將帥是否被將軍（含將帥對臉） */
  inCheck(s = this.side) {
    const b = this.b
    const k = this.kpos[s === RED ? 0 : 1]
    const rays = RAYS[k]
    for (let d = 0; d < 4; d++) {
      const ray = rays[d], n = ray.length
      let i = 0
      while (i < n && !b[ray[i]]) i++
      if (i < n) {
        const q = b[ray[i]] * -s
        if (q === R || q === K) return true
        i++
        while (i < n && !b[ray[i]]) i++
        if (i < n && b[ray[i]] * -s === C) return true
      }
    }
    const na = NATK[k]
    for (let i = 0; i < na.length; i += 2) {
      if (b[na[i]] * -s === N && !b[na[i + 1]]) return true
    }
    const front = k - 9 * s
    if (front >= 0 && front < 90 && b[front] * -s === P) return true
    const c = k % 9
    if (c > 0 && b[k - 1] * -s === P) return true
    if (c < 8 && b[k + 1] * -s === P) return true
    return false
  }

  /** 產生「擬合法」著法（未排除送將），capsOnly 只產生吃子 */
  gen(capsOnly = false) {
    const b = this.b, s = this.side, out = []
    for (let sq = 0; sq < 90; sq++) {
      const p = b[sq]
      if (p * s <= 0) continue
      const base = sq << 7
      switch (p * s) {
        case K: {
          const t = KM[sq]
          for (let i = 0; i < t.length; i++) {
            const q = b[t[i]]
            if (q * s <= 0 && (q || !capsOnly)) out.push(base | t[i])
          }
          break
        }
        case A: {
          const t = AM[sq]
          for (let i = 0; i < t.length; i++) {
            const q = b[t[i]]
            if (q * s <= 0 && (q || !capsOnly)) out.push(base | t[i])
          }
          break
        }
        case B: {
          const t = BM[sq]
          for (let i = 0; i < t.length; i += 2) {
            if (b[t[i + 1]]) continue
            const q = b[t[i]]
            if (q * s <= 0 && (q || !capsOnly)) out.push(base | t[i])
          }
          break
        }
        case N: {
          const t = NM[sq]
          for (let i = 0; i < t.length; i += 2) {
            if (b[t[i + 1]]) continue
            const q = b[t[i]]
            if (q * s <= 0 && (q || !capsOnly)) out.push(base | t[i])
          }
          break
        }
        case R: {
          const rays = RAYS[sq]
          for (let d = 0; d < 4; d++) {
            const ray = rays[d]
            for (let i = 0; i < ray.length; i++) {
              const q = b[ray[i]]
              if (!q) {
                if (!capsOnly) out.push(base | ray[i])
              } else {
                if (q * s < 0) out.push(base | ray[i])
                break
              }
            }
          }
          break
        }
        case C: {
          const rays = RAYS[sq]
          for (let d = 0; d < 4; d++) {
            const ray = rays[d], n = ray.length
            let i = 0
            while (i < n && !b[ray[i]]) {
              if (!capsOnly) out.push(base | ray[i])
              i++
            }
            i++
            while (i < n) {
              const q = b[ray[i]]
              if (q) {
                if (q * s < 0) out.push(base | ray[i])
                break
              }
              i++
            }
          }
          break
        }
        case P: {
          const r = rowOf(sq), c = sq % 9
          const to = sq - 9 * s
          if (to >= 0 && to < 90) {
            const q = b[to]
            if (q * s <= 0 && (q || !capsOnly)) out.push(base | to)
          }
          if (s === RED ? r <= 4 : r >= 5) {
            if (c > 0) {
              const q = b[sq - 1]
              if (q * s <= 0 && (q || !capsOnly)) out.push(base | (sq - 1))
            }
            if (c < 8) {
              const q = b[sq + 1]
              if (q * s <= 0 && (q || !capsOnly)) out.push(base | (sq + 1))
            }
          }
          break
        }
      }
    }
    return out
  }

  legalMoves() {
    const s = this.side
    return this.gen(false).filter((m) => {
      this.make(m)
      const ok = !this.inCheck(s)
      this.undo()
      return ok
    })
  }

  isLegal(m) {
    return this.legalMoves().includes(m)
  }

  /** 走子方是否還有車馬炮（空著裁剪用） */
  hasMajors() {
    const b = this.b, s = this.side
    for (let i = 0; i < 90; i++) {
      const t = b[i] * s
      if (t >= N && t <= C) return true
    }
    return false
  }

  /** 目前局面在「最後一次吃子之後」是否出現過（搜尋用） */
  repeated() {
    return this.repCount(1) >= 1
  }

  /** 目前局面在最後一次吃子之後出現過幾次（不含這次） */
  repCount(limit = 99) {
    const h = this.hist
    let n = 0
    for (let i = h.length - 1; i >= 0; i--) {
      const e = h[i]
      if (e.cap || e.m === 0) break
      if (e.lo === this.lo && e.hi === this.hi && ++n >= limit) break
    }
    return n
  }

  /** 連續未吃子的步數 */
  quietPlies() {
    const h = this.hist
    let n = 0
    for (let i = h.length - 1; i >= 0 && !h[i].cap; i--) n++
    return n
  }

  /** 車馬炮總數（判斷殘局用） */
  majorCount() {
    let n = 0
    for (let i = 0; i < 90; i++) {
      const t = Math.abs(this.b[i])
      if (t >= N && t <= C) n++
    }
    return n
  }
}

// ---- 中文記譜 ----
const CN = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九']
const NAME_R = ['', '帥', '仕', '相', '馬', '車', '炮', '兵']
const NAME_B = ['', '將', '士', '象', '馬', '車', '炮', '卒']
export const PIECE_NAME = ['', '將帥', '士', '象', '馬', '車', '炮', '兵卒']

/** 著法 → 「炮二平五」這類記法（要在走這步之前呼叫） */
export function notation(pos, m) {
  const from = m >> 7, to = m & 127, b = pos.b
  const p = b[from]
  const s = p > 0 ? RED : BLACK
  const t = p * s
  const fr = rowOf(from), fc = colOf(from), tr = rowOf(to), tc = colOf(to)
  const file = (c) => (s === RED ? CN[9 - c] : String(c + 1))
  const name = (s === RED ? NAME_R : NAME_B)[t]
  let head = name + file(fc)
  if (t === N || t === R || t === C || t === P) {
    const rows = []
    for (let r = 0; r < 10; r++) if (b[r * 9 + fc] === p) rows.push(r)
    if (rows.length > 1) {
      if (s === BLACK) rows.reverse() // 排成「前」在先
      const labels = rows.length === 2 ? ['前', '後'] : rows.length === 3 ? ['前', '中', '後'] : ['一', '二', '三', '四', '五']
      head = labels[rows.indexOf(fr)] + name
    }
  }
  const d = (fr - tr) * s
  const act = d > 0 ? '進' : d < 0 ? '退' : '平'
  const steps = Math.abs(fr - tr)
  const tail = d === 0 || t === A || t === B || t === N ? file(tc) : s === RED ? CN[steps] : String(steps)
  return head + act + tail
}

/** 計算走法數（測試規則正確性用） */
export function perft(pos, depth) {
  if (depth === 0) return 1
  let n = 0
  const s = pos.side
  for (const m of pos.gen(false)) {
    pos.make(m)
    if (!pos.inCheck(s)) n += perft(pos, depth - 1)
    pos.undo()
  }
  return n
}
