import { describe, it, expect } from 'vitest'
import { Position, perft, notation, mkMove, RED, BLACK, R } from '../src/engine/rules.js'
import { Searcher, aiMove, NEAR_MATE } from '../src/engine/search.js'
import { judge } from '../src/coach/judge.js'
import { summarize, advise, openingName } from '../src/coach/profile.js'

const sq = (r, c) => r * 9 + c

describe('規則', () => {
  it('開局走法數符合公認的 perft 數字', () => {
    const pos = new Position()
    expect(perft(pos, 1)).toBe(44)
    expect(perft(pos, 2)).toBe(1920)
    expect(perft(pos, 3)).toBe(79666)
  })

  it('走完再悔棋，局面與雜湊完全還原', () => {
    const pos = new Position()
    const fen = pos.toFen()
    const { lo, hi, score } = pos
    for (const m of pos.legalMoves()) {
      pos.make(m)
      pos.undo()
    }
    expect(pos.toFen()).toBe(fen)
    expect([pos.lo, pos.hi, pos.score]).toEqual([lo, hi, score])
  })

  it('中文記譜', () => {
    const pos = new Position()
    expect(notation(pos, mkMove(sq(7, 7), sq(7, 4)))).toBe('炮二平五')
    expect(notation(pos, mkMove(sq(9, 1), sq(7, 2)))).toBe('馬八進七')
    expect(notation(pos, mkMove(sq(6, 4), sq(5, 4)))).toBe('兵五進一')
    pos.make(mkMove(sq(7, 7), sq(7, 4)))
    expect(notation(pos, mkMove(sq(0, 7), sq(2, 6)))).toBe('馬8進7')
    expect(notation(pos, mkMove(sq(2, 1), sq(2, 4)))).toBe('炮2平5')
  })

  it('同一路有兩顆相同的子時用前後區分', () => {
    const pos = new Position('4k4/9/9/9/9/4R4/9/4R4/9/3K5 w')
    expect(notation(pos, mkMove(sq(5, 4), sq(5, 0)))).toBe('前車平九')
    expect(notation(pos, mkMove(sq(7, 4), sq(8, 4)))).toBe('後車退一')
  })

  it('將帥不能對臉', () => {
    const pos = new Position('4k4/9/9/9/9/9/9/9/4R4/4K4 w')
    // 車離開中路會讓將帥對臉，所以只能在中路上下走
    const rookMoves = pos.legalMoves().filter((m) => m >> 7 === sq(8, 4))
    expect(rookMoves.every((m) => (m & 127) % 9 === 4)).toBe(true)
  })

  it('被困斃（無子可動）也算輸', () => {
    // 黑將沒被將軍，但三個能走的格子都被紅車看住
    const pos = new Position('4k4/R8/9/9/9/3R1R3/9/9/9/3K5 b')
    expect(pos.inCheck(BLACK)).toBe(false)
    expect(pos.legalMoves().length).toBe(0)
    const r = new Searcher().search(pos, { maxDepth: 3, timeMs: 500 })
    expect(r.move).toBe(0)
    expect(r.score).toBeLessThanOrEqual(-NEAR_MATE)
  })
})

describe('搜尋', () => {
  it('找得到一步殺', () => {
    const pos = new Position('4k4/8R/9/9/9/R8/9/9/9/3K5 w')
    const r = new Searcher().search(pos, { maxDepth: 4, timeMs: 2000 })
    expect(r.score).toBeGreaterThanOrEqual(NEAR_MATE)
    pos.make(r.move)
    expect(pos.legalMoves().length).toBe(0)
  })

  it('有車可以白吃就會吃', () => {
    const pos = new Position('3k5/9/9/9/4r4/9/4R4/9/9/4K4 w')
    const r = new Searcher().search(pos, { maxDepth: 3, timeMs: 1000 })
    expect(r.move).toBe(mkMove(sq(6, 4), sq(4, 4)))
  })

  it('初級與中級都能自己下完 40 步而且每步合法', () => {
    for (const level of [1, 2]) {
      const pos = new Position()
      const s = new Searcher()
      let seed = 7
      const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646
      for (let i = 0; i < 40; i++) {
        const m = aiMove(s, pos, level, rand)
        if (!m) break
        expect(pos.isLegal(m)).toBe(true)
        pos.make(m)
      }
    }
  }, 60000)
})

describe('教練評分', () => {
  it('把車送到對方嘴邊會被標成送子', () => {
    // 紅車走到黑車同一橫線且無保護 → 黑車可以白吃
    const pos = new Position('2bakab2/9/9/r8/9/9/9/9/4R4/2BAKAB2 w')
    const j = judge(new Searcher(), pos, mkMove(sq(8, 4), sq(3, 4)), { timeMs: 800 })
    expect(j.tag).toBe('hang')
    expect(j.hung).toBe(R)
    expect(j.sev).toBe(3)
    expect(j.best).not.toBe('')
  })

  it('走出引擎認為最好的一步，失分為 0', () => {
    const pos = new Position('3k5/9/9/9/4r4/9/4R4/9/9/4K4 w')
    const j = judge(new Searcher(), pos, mkMove(sq(6, 4), sq(4, 4)), { timeMs: 800 })
    expect(j.loss).toBe(0)
    expect(j.sev).toBe(0)
  })
})

describe('棋路統計', () => {
  const mv = (m, pt, j) => ({ m, pt, by: 'p', j })
  const ai = { m: 1, pt: 4, by: 'a' }
  const good = { loss: 0, sev: 0, tag: null, hung: 0, pt: 4, phase: 'opening' }
  const hang = { loss: 600, sev: 3, tag: 'hang', hung: 5, pt: 5, phase: 'middle' }
  const game = (id, result) => ({
    id,
    date: '2026-12-15',
    side: RED,
    level: 1,
    result,
    moves: [mv(mkMove(sq(7, 7), sq(7, 4)), 6, good), ai, mv(mkMove(sq(9, 0), sq(8, 0)), 5, hang), ai],
  })

  it('認得出中炮開局', () => {
    expect(openingName(game(1, 'win'))).toBe('中炮')
  })

  it('彙整勝負與失誤類型', () => {
    const s = summarize([game(1, 'loss'), game(2, 'loss'), game(3, 'win')])
    expect([s.n, s.w, s.l]).toEqual([3, 1, 2])
    expect(s.tags.hang).toBe(3)
    expect(s.hung[5]).toBe(3)
    expect(s.openings['中炮'].n).toBe(3)
    expect(s.acc).toBe(0.5)
  })

  it('不到 3 盤只會請你多下幾盤；送子多時第一條建議就是送子', () => {
    expect(advise(summarize([game(1, 'loss')]))[0].key).toBe('more')
    const tips = advise(summarize([game(1, 'loss'), game(2, 'loss'), game(3, 'win')]))
    expect(tips[0].key).toBe('hang')
    expect(tips[0].why).toContain('車')
  })
})
