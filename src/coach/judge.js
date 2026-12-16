// 教練評分：把玩家走的這一步跟引擎認為最好的一步比較，算出虧了多少、屬於哪一類失誤
import { notation, PIECE_NAME, K, A, B, N, R, C, P } from '../engine/rules.js'
import { VAL } from '../engine/eval.js'
import { NEAR_MATE } from '../engine/search.js'

export const SEV_LABEL = ['好棋', '緩著', '失誤', '大漏著']
export const TAG_LABEL = {
  hang: '送子',
  missCap: '漏吃',
  allowMate: '漏看對方殺著',
  missMate: '漏殺',
  slow: '緩著',
}

export function phaseOf(pos) {
  const moveNo = (pos.hist.length >> 1) + 1
  if (moveNo <= 10) return 'opening'
  return pos.majorCount() <= 6 ? 'end' : 'middle'
}

/** 用一句話說明這步棋好在哪（要在走這步之前呼叫） */
export function explain(pos, m, score) {
  const from = m >> 7, to = m & 127
  const t = Math.abs(pos.b[from])
  const cap = Math.abs(pos.b[to])
  if (score >= NEAR_MATE) return '這步開始有連殺，可以將死對方'
  if (cap) return `吃掉對方的${PIECE_NAME[cap]}`
  pos.make(m)
  const chk = pos.inCheck()
  pos.undo()
  if (chk) return '將軍，逼對方先應將'
  // 這顆子原本是不是正被攻擊
  pos.makeNull()
  const attacked = pos.gen(true).some((x) => (x & 127) === from)
  pos.undo()
  if (attacked && t !== K) return `你的${PIECE_NAME[t]}正被攻擊，先走開`
  switch (t) {
    case R: return '把車開到更活躍的線上'
    case N: return '出馬，加強對中路的控制'
    case C: return '調炮，瞄準對方的弱點'
    case P: return '挺兵，活通馬路或過河助攻'
    case A:
    case B: return '補士象，先把防守鞏固好'
    default: return '挪動將帥，避開對方的攻勢'
  }
}

/**
 * 評一步棋。pos 是「走這步之前」的局面。
 * 回傳 loss（虧幾分）、sev（0 好棋 / 1 緩著 / 2 失誤 / 3 大漏著）、tag（失誤類型）等
 */
export function judge(searcher, pos, move, { timeMs = 500, depth = 5 } = {}) {
  const pt = Math.abs(pos.b[move >> 7])
  const isCap = pos.b[move & 127] !== 0
  const phase = phaseOf(pos)
  const best = searcher.search(pos, { maxDepth: depth, timeMs })
  let played = best.score
  let reply = ''
  let hung = 0
  if (best.move && best.move !== move) {
    pos.make(move)
    const r = searcher.search(pos, { maxDepth: Math.max(1, best.depth - 1), timeMs: timeMs * 0.7 })
    played = -r.score
    if (r.move) {
      hung = Math.abs(pos.b[r.move & 127])
      reply = notation(pos, r.move)
    }
    pos.undo()
  }
  const loss = Math.min(1500, Math.max(0, best.score - played))
  const bestIsCap = best.move ? pos.b[best.move & 127] !== 0 : false

  let tag = null
  if (best.score >= NEAR_MATE && played < NEAR_MATE) tag = 'missMate'
  else if (played <= -NEAR_MATE && best.score > -NEAR_MATE) tag = 'allowMate'
  else if (loss >= 100 && hung) tag = 'hang'
  else if (loss >= 100 && bestIsCap && !isCap) tag = 'missCap'
  else if (loss >= 50) tag = 'slow'

  const sev = loss < 50 ? 0 : loss < 150 ? 1 : loss < 400 ? 2 : 3
  return {
    loss,
    sev,
    tag,
    hung: tag === 'hang' ? hung : 0,
    pt,
    phase,
    score: Math.max(-2000, Math.min(2000, played)),
    bestM: best.move,
    best: best.move ? notation(pos, best.move) : '',
    why: best.move ? explain(pos, best.move, best.score) : '',
    reply,
    same: best.move === move,
  }
}

/** 教練對這一步的評語 */
export function comment(j) {
  if (!j) return ''
  if (j.sev === 0) return j.same ? '好棋，跟教練想的一樣。' : '這步不錯。'
  let what
  switch (j.tag) {
    case 'hang':
      what = `對方可以走「${j.reply}」吃掉你的${PIECE_NAME[j.hung]}`
      // 虧的分數遠大於被吃的那顆子，代表損失主要在後續
      if (j.loss > VAL[j.hung] + 100) what += '，而且後面還有連帶的損失'
      break
    case 'missCap': what = '有子可以吃卻沒吃'; break
    case 'allowMate': what = '這步之後對方有殺棋'; break
    case 'missMate': what = '錯過了可以將死對方的機會'; break
    default: what = '這步比較緩，沒有抓到重點'
  }
  return `${SEV_LABEL[j.sev]}（約虧 ${j.loss} 分）：${what}。更好的是「${j.best}」——${j.why}。`
}
