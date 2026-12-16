// 個人棋路：把所有對局紀錄彙整成統計，再依統計給出提升勝率的建議
import { PIECE_NAME, K, A, B, N, R, C, P } from '../engine/rules.js'

export const PHASE_LABEL = { opening: '開局（前 10 回合）', middle: '中局', end: '殘局' }
const LOSS_CAP = 500 // 單步失分上限，避免一步漏殺把平均拉歪

/** 依玩家的第一步判斷開局類型 */
export function openingName(game) {
  const first = game.moves.find((x) => x.by === 'p')
  if (!first) return '其他'
  const from = first.m >> 7, to = first.m & 127
  const fc = from % 9, tc = to % 9
  const sameRow = ((from / 9) | 0) === ((to / 9) | 0)
  if (game.side === 1) {
    if (first.pt === C && sameRow) {
      if (tc === 4) return '中炮'
      if ((fc === 7 && tc === 5) || (fc === 1 && tc === 3)) return '士角炮'
      if ((fc === 7 && tc === 3) || (fc === 1 && tc === 5)) return '過宮炮'
    }
    if (first.pt === B) return '飛相局'
    if (first.pt === N) return '起馬局'
    if (first.pt === P && (fc === 2 || fc === 6)) return '仙人指路'
    return '其他'
  }
  if (first.pt === C && sameRow && tc === 4) return '還中炮（順炮／列炮）'
  if (first.pt === N) return '跳馬應對（屏風馬類）'
  if (first.pt === P) return '挺卒應對'
  if (first.pt === B) return '飛象應對'
  return '其他'
}

const wld = () => ({ n: 0, w: 0, l: 0, d: 0 })
const addResult = (o, result) => {
  o.n++
  if (result === 'win') o.w++
  else if (result === 'loss') o.l++
  else o.d++
}
export const winRate = (o) => (o.n ? Math.round((o.w / o.n) * 100) : 0)

export function summarize(games) {
  const s = {
    ...wld(),
    byLevel: { 1: wld(), 2: wld(), 3: wld() },
    bySide: { 1: wld(), '-1': wld() },
    openings: {},
    phases: { opening: { moves: 0, loss: 0 }, middle: { moves: 0, loss: 0 }, end: { moves: 0, loss: 0 } },
    tags: {},
    tagLoss: {},
    hung: {},
    errPiece: {},
    moves: 0,
    good: 0,
    loss: 0,
    rookDev: [],
    retracted: 0,
    hints: 0,
    takebacks: 0,
    perGame: [],
  }
  for (const g of games) {
    addResult(s, g.result)
    addResult(s.byLevel[g.level], g.result)
    addResult(s.bySide[g.side], g.result)
    const op = openingName(g)
    addResult((s.openings[op] ??= wld()), g.result)
    s.retracted += g.retracted?.length ?? 0
    s.hints += g.hints ?? 0
    s.takebacks += g.takebacks ?? 0

    let gMoves = 0, gLoss = 0, gGood = 0, own = 0, rookAt = 0
    for (const mv of g.moves) {
      if (mv.by !== 'p') continue
      own++
      if (!rookAt && mv.pt === R) rookAt = own
      const j = mv.j
      if (!j) continue
      const loss = Math.min(LOSS_CAP, j.loss)
      gMoves++
      gLoss += loss
      if (j.sev === 0) gGood++
      const ph = s.phases[j.phase]
      ph.moves++
      ph.loss += loss
      if (j.tag) {
        s.tags[j.tag] = (s.tags[j.tag] ?? 0) + 1
        s.tagLoss[j.tag] = (s.tagLoss[j.tag] ?? 0) + loss
        if (j.sev >= 2) s.errPiece[j.pt] = (s.errPiece[j.pt] ?? 0) + 1
        if (j.hung) s.hung[j.hung] = (s.hung[j.hung] ?? 0) + 1
      }
    }
    if (own >= 8) s.rookDev.push(rookAt || own)
    s.moves += gMoves
    s.loss += gLoss
    s.good += gGood
    s.perGame.push({
      id: g.id,
      date: g.date,
      level: g.level,
      result: g.result,
      avgLoss: gMoves ? gLoss / gMoves : 0,
      acc: gMoves ? gGood / gMoves : 0,
    })
  }
  s.avgLoss = s.moves ? s.loss / s.moves : 0
  s.acc = s.moves ? s.good / s.moves : 0
  s.rookDevAvg = s.rookDev.length ? s.rookDev.reduce((a, b) => a + b, 0) / s.rookDev.length : 0
  return s
}

const top = (obj) => Object.entries(obj).sort((a, b) => b[1] - a[1])[0]
const per = (x, n) => (x / n).toFixed(1)

/** 依統計產生教練建議，依「改掉之後預期能少虧多少」排序 */
export function advise(s, levelNames = ['', '初級', '中級', '高級']) {
  if (s.n < 3) {
    return [
      {
        key: 'more',
        title: '先多下幾盤，教練才看得出你的棋路',
        why: `目前只有 ${s.n} 盤紀錄，至少要 3 盤才能找出固定的習慣。`,
        how: '下的時候照平常的方式下就好，不用刻意表現。',
        weight: 0,
      },
    ]
  }
  const out = []
  const n = s.n

  if ((s.tags.hang ?? 0) / n >= 0.5) {
    const h = top(s.hung)
    out.push({
      key: 'hang',
      title: '落子前先問一句：「對方下一步能吃我什麼？」',
      why: `${n} 盤裡白送子 ${s.tags.hang} 次（平均每盤 ${per(s.tags.hang, n)} 次）${h ? `，最常丟的是${PIECE_NAME[h[0]]}` : ''}。這是目前最直接讓你輸棋的原因。`,
      how: '每一步落子前，把對方的車、馬、炮各掃一眼，看它們下一步走得到哪。開著「教練即時提醒」下，練到整盤都不跳警告。',
      weight: s.tagLoss.hang / n,
    })
  }
  if ((s.tags.missCap ?? 0) / n >= 0.5) {
    out.push({
      key: 'missCap',
      title: '輪到你時，先找有沒有子可以吃',
      why: `${n} 盤裡有 ${s.tags.missCap} 次能白吃子卻沒吃（平均每盤 ${per(s.tags.missCap, n)} 次）。`,
      how: '每步棋的思考順序固定成：能不能將軍 → 能不能吃子 → 對方在威脅什麼 → 才想佈局。',
      weight: s.tagLoss.missCap / n,
    })
  }
  if ((s.tags.allowMate ?? 0) / n >= 0.3) {
    out.push({
      key: 'allowMate',
      title: '顧好自己的將帥，對方有將軍就要先算清楚',
      why: `${n} 盤裡有 ${s.tags.allowMate} 次走完之後被對方殺棋。`,
      how: '士象不要輕易離開九宮；對方車炮對著你的中路或底線時，先補一手防守再進攻。',
      weight: s.tagLoss.allowMate / n,
    })
  }
  if ((s.tags.missMate ?? 0) / n >= 0.3) {
    out.push({
      key: 'missMate',
      title: '練基本殺法，贏棋要贏得下來',
      why: `${n} 盤裡有 ${s.tags.missMate} 次明明能將死對方卻沒看到。`,
      how: '先練這四種最常見的：馬後炮、重炮、鐵門栓、臥槽馬。看到對方將帥附近空虛時，先找連續將軍。',
      weight: s.tagLoss.missMate / n,
    })
  }

  // 哪個階段虧最多
  const phases = Object.entries(s.phases).filter(([, p]) => p.moves >= 10)
  if (phases.length >= 2 && s.avgLoss > 0) {
    const [name, p] = phases.sort((a, b) => b[1].loss / b[1].moves - a[1].loss / a[1].moves)[0]
    const avg = p.loss / p.moves
    if (avg >= 30 && avg >= s.avgLoss * 1.25) {
      const tips = {
        opening: ['開局是你最虧的階段', '開局三原則：先出車馬炮（大子）、同一顆子不要連走好幾步、不要急著用炮換馬。前 10 回合的目標是兩個車都開出來。'],
        middle: ['中局計算是你最虧的階段', '中局每步多算一層：「我走這步 → 對方最兇的回應是什麼 → 我還撐得住嗎」。先確認沒有丟子，再考慮進攻。'],
        end: ['殘局是你最虧的階段', '殘局的重點是兵和將帥的位置：兵盡量過河往中路靠、將帥可以走出來助攻。先練單車對士象、馬兵、炮兵這幾種基本殘局。'],
      }[name]
      out.push({
        key: 'phase-' + name,
        title: tips[0],
        why: `${PHASE_LABEL[name]}平均每步虧 ${avg.toFixed(0)} 分，整體平均是 ${s.avgLoss.toFixed(0)} 分。`,
        how: tips[1],
        weight: (avg - s.avgLoss) * (p.moves / n),
      })
    }
  }

  if (s.rookDev.length >= 3 && s.rookDevAvg > 7) {
    out.push({
      key: 'rook',
      title: '車出得太晚——「三步不出車，棋已輸一半」',
      why: `你平均到第 ${s.rookDevAvg.toFixed(0)} 回合才第一次動車。車是最強的子，放在角落等於少一個子在下。`,
      how: '開局 5 回合內至少讓一個車走出來（橫車或直車都可以），第二個車盡量在 10 回合內跟上。',
      weight: 60,
    })
  }

  // 開局選擇
  const ops = Object.entries(s.openings).filter(([, o]) => o.n >= 3)
  if (ops.length >= 2) {
    ops.sort((a, b) => winRate(b[1]) - winRate(a[1]))
    const bestOp = ops[0], worst = ops[ops.length - 1]
    if (winRate(bestOp[1]) - winRate(worst[1]) >= 25) {
      out.push({
        key: 'opening-choice',
        title: `多下「${bestOp[0]}」，暫時少下「${worst[0]}」`,
        why: `「${bestOp[0]}」${bestOp[1].n} 盤勝率 ${winRate(bestOp[1])}%，「${worst[0]}」${worst[1].n} 盤勝率 ${winRate(worst[1])}%。`,
        how: '先把一種開局下熟，比每種都會一點更容易贏。',
        weight: 50,
      })
    }
  }

  // 難度建議：看最近 5 盤
  const recent = s.perGame.slice(-5)
  const lv = recent[recent.length - 1].level
  const same = recent.filter((g) => g.level === lv)
  if (same.length >= 4) {
    const w = same.filter((g) => g.result === 'win').length
    const l = same.filter((g) => g.result === 'loss').length
    if (w >= 4 && lv < 3) {
      out.push({
        key: 'level-up',
        title: `可以升到${levelNames[lv + 1]}了`,
        why: `最近 ${same.length} 盤${levelNames[lv]}贏了 ${w} 盤。一直贏學不到新東西。`,
        how: `下一盤改選${levelNames[lv + 1]}，輸幾盤很正常，重點看覆盤裡教練標出來的失誤。`,
        weight: 40,
      })
    } else if (l >= 4 && lv > 1) {
      out.push({
        key: 'level-down',
        title: `先回${levelNames[lv - 1]}把基本功練穩`,
        why: `最近 ${same.length} 盤${levelNames[lv]}輸了 ${l} 盤。`,
        how: `在${levelNames[lv - 1]}練到整盤沒有「失誤」等級以上的棋，再回來挑戰。`,
        weight: 40,
      })
    }
  }

  if (!out.length) {
    out.push({
      key: 'steady',
      title: '目前沒有特別突出的弱點',
      why: `${n} 盤下來，各類失誤都不算多，平均每步只虧 ${s.avgLoss.toFixed(0)} 分。`,
      how: '可以試著挑戰更高難度，或在覆盤裡逐一看教練標的「緩著」，把小虧也補起來。',
      weight: 0,
    })
  }
  return out.sort((a, b) => b.weight - a.weight).slice(0, 5)
}
