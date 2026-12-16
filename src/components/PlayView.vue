<script setup>
// 對弈：玩家 vs 引擎。玩家每走一步，教練都會評分並記進這盤的紀錄
import { ref, reactive, computed, watch, nextTick, onMounted } from 'vue'
import Board from './Board.vue'
import { Position, notation, mkMove, RED, BLACK } from '../engine/rules.js'
import { LEVELS } from '../engine/search.js'
import { engine } from '../engine/client.js'
import { comment, SEV_LABEL } from '../coach/judge.js'
import { loadSettings, saveSettings, addGame, loadCurrent, saveCurrent } from '../store/games.js'

const emit = defineEmits(['saved', 'review', 'profile'])
const MIN_MOVES_TO_SAVE = 5

const settings = reactive(loadSettings())
watch(settings, () => saveSettings(settings))

let pos = new Position()
let token = 0 // 每開新局加一，用來丟棄上一盤還沒回來的引擎結果
const cur = reactive({ level: 1, side: RED })
const cells = ref(Array.from(pos.b))
const record = ref([])
const sel = ref(-1)
const targets = ref([])
const lastMove = ref(0)
const arrow = ref(0)
const busy = ref(false)
const thinking = ref(false)
const checked = ref(false)
const turn = ref(RED)
const over = ref(null)
const coach = ref(null)
const warn = ref(null)
const meta = reactive({ retracted: [], takebacks: 0, hints: 0 })
const listEl = ref(null)
const showSetup = ref(false) // 只影響手機版：設定面板平常收起來

const myTurn = computed(() => !over.value && !busy.value && turn.value === cur.side)
const ownMoves = computed(() => record.value.filter((x) => x.by === 'p').length)
const levelName = (id) => LEVELS.find((l) => l.id === id)?.name ?? ''

const statusText = computed(() => {
  if (over.value) return over.value.title
  if (thinking.value) return '對手思考中…'
  if (busy.value) return '教練看棋中…'
  return checked.value ? '輪到你走——你被將軍了！' : '輪到你走'
})

const rows = computed(() => {
  const out = []
  record.value.forEach((mv, i) => {
    if (i % 2 === 0) out.push({ no: i / 2 + 1, red: mv, black: null })
    else out[out.length - 1].black = mv
  })
  return out
})

function sync() {
  cells.value = Array.from(pos.b)
  lastMove.value = pos.hist.length ? pos.hist[pos.hist.length - 1].m : 0
  turn.value = pos.side
  checked.value = pos.inCheck()
  sel.value = -1
  targets.value = []
  nextTick(() => listEl.value && (listEl.value.scrollTop = listEl.value.scrollHeight))
  persist()
}

function persist() {
  saveCurrent(over.value || !record.value.length ? null : { level: cur.level, side: cur.side, moves: record.value, meta })
}

/** 接續上次沒下完的棋。成功回傳 true */
function resume() {
  const g = loadCurrent()
  if (!g?.moves?.length) return false
  const moves = [...g.moves]
  // 停在「玩家剛走、對手還沒回」時，退回輪到玩家的局面重走那一步
  if (moves[moves.length - 1].by === 'p') moves.pop()
  if (!moves.some((x) => x.by === 'p')) return false
  const p = new Position()
  for (const x of moves) {
    if (!p.isLegal(x.m)) return false // 紀錄壞了就當作沒有
    p.make(x.m)
  }
  pos = p
  record.value = moves
  cur.level = g.level
  cur.side = g.side
  Object.assign(meta, g.meta)
  coach.value = { sev: 0, text: '接續上次沒下完的棋，輪到你走。' }
  sync()
  return true
}

function newGame(ask = true) {
  if (ask && !over.value && ownMoves.value >= 3 && !window.confirm('這盤還沒下完，確定要開新的一盤嗎？（這盤不會被記錄）')) return
  token++
  showSetup.value = false
  pos = new Position()
  record.value = []
  meta.retracted = []
  meta.takebacks = 0
  meta.hints = 0
  cur.level = settings.level
  cur.side = settings.side
  over.value = null
  warn.value = null
  arrow.value = 0
  busy.value = false
  thinking.value = false
  coach.value = { sev: 0, text: `${levelName(cur.level)}，你執${cur.side === RED ? '紅先走' : '黑後走'}。照平常的方式下，教練會把每一步記下來。` }
  sync()
  if (cur.side === BLACK) aiTurn(token)
}

function doMove(m, by) {
  const item = { m, n: notation(pos, m), by, pt: Math.abs(pos.b[m >> 7]), cap: Math.abs(pos.b[m & 127]) }
  pos.make(m)
  record.value.push(item)
  arrow.value = 0
  sync()
  return record.value[record.value.length - 1]
}

/** 這盤是否結束。回傳 null 或 { result, reason } */
function endState() {
  if (!pos.legalMoves().length) {
    const playerWon = pos.side !== cur.side
    return { result: playerWon ? 'win' : 'loss', reason: pos.inCheck() ? '將死' : '困斃（無子可動）' }
  }
  if (pos.repCount() >= 2) return { result: 'draw', reason: '同一局面出現三次' }
  if (pos.quietPlies() >= 120) return { result: 'draw', reason: '六十回合沒有吃子' }
  return null
}

function finish(end) {
  const judged = record.value.filter((x) => x.by === 'p' && x.j)
  const count = (sev) => judged.filter((x) => x.j.sev === sev).length
  const saved = ownMoves.value >= MIN_MOVES_TO_SAVE
  over.value = {
    ...end,
    title: { win: '你贏了', loss: '你輸了', draw: '和棋' }[end.result] + `（${end.reason}）`,
    saved,
    acc: judged.length ? Math.round((count(0) / judged.length) * 100) : 0,
    slow: count(1),
    err: count(2),
    blunder: count(3),
    id: Date.now(),
  }
  persist()
  busy.value = false
  thinking.value = false
  if (!saved) return
  addGame(
    JSON.parse(
      JSON.stringify({
        id: over.value.id,
        date: new Date().toISOString(),
        side: cur.side,
        level: cur.level,
        result: end.result,
        reason: end.reason,
        moves: record.value,
        retracted: meta.retracted,
        takebacks: meta.takebacks,
        hints: meta.hints,
      }),
    ),
  )
  emit('saved')
}

function pick(sq) {
  if (!myTurn.value) return
  if (cells.value[sq] * cur.side > 0) {
    sel.value = sq
    targets.value = pos.legalMoves().filter((m) => m >> 7 === sq).map((m) => m & 127)
    return
  }
  if (sel.value >= 0 && targets.value.includes(sq)) playerMove(mkMove(sel.value, sq))
  else {
    sel.value = -1
    targets.value = []
  }
}

async function playerMove(m) {
  const t = token
  const before = record.value.map((x) => x.m)
  const item = doMove(m, 'p')
  const end = endState()
  if (end) {
    item.j = { loss: 0, sev: 0, tag: null, hung: 0, pt: item.pt, phase: 'end', same: true }
    coach.value = { sev: 0, text: end.result === 'win' ? '漂亮，這步結束了比賽。' : '' }
    return finish(end)
  }
  busy.value = true
  const j = await engine.judge(before, m)
  if (t !== token) return
  item.j = j
  persist()
  coach.value = { sev: j.sev, text: comment(j) }
  if (settings.warn && j.sev >= 2) {
    const keep = await new Promise((resolve) => (warn.value = { text: comment(j), resolve }))
    warn.value = null
    if (t !== token) return
    if (!keep) {
      pos.undo()
      record.value.pop()
      meta.retracted.push(j)
      sync()
      arrow.value = j.bestM
      coach.value = { sev: 1, text: `已收回。教練的建議是「${j.best}」——${j.why}。（箭頭只是參考，你也可以走別步）` }
      busy.value = false
      return
    }
  }
  await aiTurn(t)
}

async function aiTurn(t) {
  busy.value = true
  thinking.value = true
  const res = await engine.play(record.value.map((x) => x.m), cur.level)
  if (t !== token) return
  thinking.value = false
  if (!res.move) return finish({ result: 'win', reason: '對方無子可動' })
  doMove(res.move, 'a')
  const end = endState()
  if (end) return finish(end)
  busy.value = false
}

function takeBack() {
  if (!myTurn.value || !ownMoves.value) return
  while (record.value.length) {
    const mv = record.value.pop()
    pos.undo()
    if (mv.by === 'p') break
  }
  meta.takebacks++
  coach.value = { sev: 0, text: '已悔棋，重新想一步。' }
  sync()
}

async function askHint() {
  if (!myTurn.value) return
  const t = token
  busy.value = true
  const r = await engine.hint(record.value.map((x) => x.m))
  if (t !== token) return
  busy.value = false
  if (!r.move) return
  meta.hints++
  arrow.value = r.move
  coach.value = { sev: 0, text: `教練建議：「${r.text}」——${r.why}。` }
}

function resign() {
  if (over.value || !window.confirm('確定要認輸嗎？')) return
  token++
  finish({ result: 'loss', reason: '認輸' })
}

onMounted(() => resume() || newGame(false))
</script>

<template>
  <section class="play">
    <div class="arena">
      <div class="board-wrap">
        <div class="status" :class="{ alert: checked && myTurn, done: over }">
          <span>{{ statusText }}</span>
          <span class="muted">{{ levelName(cur.level) }}・你執{{ cur.side === RED ? '紅' : '黑' }}</span>
        </div>
        <Board
          :cells="cells"
          :flipped="cur.side === BLACK"
          :selected="sel"
          :targets="targets"
          :last-move="lastMove"
          :arrow="arrow"
          :interactive="myTurn"
          @pick="pick"
        />
        <div class="actions">
          <button class="btn phone-only" @click="showSetup = true">新的一盤</button>
          <button class="btn" :disabled="!myTurn" @click="askHint">教練提示</button>
          <button class="btn" :disabled="!myTurn || !ownMoves" @click="takeBack">悔棋</button>
          <button class="btn" :disabled="!!over || !ownMoves" @click="resign">認輸</button>
        </div>
      </div>

      <aside class="side">
        <div v-if="over" class="panel result">
          <h3>{{ over.title }}</h3>
          <template v-if="over.saved">
            <p>
              這盤你有 <b>{{ over.acc }}%</b> 的棋是好棋；緩著 {{ over.slow }} 步、失誤 {{ over.err }} 步、大漏著 {{ over.blunder }} 步<span
                v-if="meta.retracted.length"
                >，另外被教練攔下 {{ meta.retracted.length }} 步</span
              >。已記入你的棋路。
            </p>
            <div class="dialog-actions">
              <button class="btn primary" @click="emit('review', over.id)">看這盤的覆盤</button>
              <button class="btn" @click="emit('profile')">看我的棋路</button>
              <button class="btn" @click="newGame(false)">再下一盤</button>
            </div>
          </template>
          <template v-else>
            <p>這盤不到 {{ MIN_MOVES_TO_SAVE }} 步就結束了，不列入棋路紀錄。</p>
            <div class="dialog-actions">
              <button class="btn primary" @click="newGame(false)">再下一盤</button>
            </div>
          </template>
        </div>
        <div v-if="showSetup" class="backdrop" @click="showSetup = false"></div>
        <div class="panel setup" :class="{ open: showSetup }">
          <div class="field">
            <span class="label">難度</span>
            <div class="seg">
              <button
                v-for="l in LEVELS"
                :key="l.id"
                :class="{ on: settings.level === l.id }"
                :title="l.desc"
                @click="settings.level = l.id"
              >
                {{ l.name }}
              </button>
            </div>
          </div>
          <div class="field">
            <span class="label">你執</span>
            <div class="seg">
              <button :class="{ on: settings.side === RED }" @click="settings.side = RED">紅（先）</button>
              <button :class="{ on: settings.side === BLACK }" @click="settings.side = BLACK">黑（後）</button>
            </div>
          </div>
          <label class="check" title="走出失誤等級以上的棋時，教練會先問你要不要收回">
            <input v-model="settings.warn" type="checkbox" />
            教練即時提醒
          </label>
          <button class="btn primary" @click="newGame()">開新的一盤</button>
        </div>
        <p v-if="!over && ownMoves > 0 && (settings.level !== cur.level || settings.side !== cur.side)" class="note">設定會在下一盤生效。</p>
        <div v-if="coach?.text" class="panel coach" :class="'sev' + coach.sev">
          <div class="coach-head">教練</div>
          <p>{{ coach.text }}</p>
        </div>
        <div class="panel">
          <div class="panel-title">棋譜</div>
          <div ref="listEl" class="movelist">
            <p v-if="!rows.length" class="muted">還沒有著法。</p>
            <div v-for="r in rows" :key="r.no" class="mrow">
              <span class="no">{{ r.no }}.</span>
              <span v-for="mv in [r.red, r.black]" :key="mv?.n + r.no" class="mv" :class="mv?.j ? 'sev' + mv.j.sev : ''">
                <template v-if="mv">
                  {{ mv.n }}<i v-if="mv.j?.sev" class="dot" :title="SEV_LABEL[mv.j.sev]"></i>
                </template>
              </span>
            </div>
          </div>
        </div>
      </aside>
    </div>

    <div v-if="warn" class="modal" role="dialog" aria-modal="true">
      <div class="dialog">
        <h3>教練：等一下，這步要再想想</h3>
        <p>{{ warn.text }}</p>
        <div class="dialog-actions">
          <button class="btn primary" @click="warn.resolve(false)">收回重走</button>
          <button class="btn" @click="warn.resolve(true)">照走不誤</button>
        </div>
      </div>
    </div>

  </section>
</template>
