<script setup>
// 覆盤：一步一步重播舊對局，看教練當時的評語與建議著法
import { ref, computed, watch, onMounted, onUnmounted } from 'vue'
import Board from './Board.vue'
import { Position, BLACK, RED } from '../engine/rules.js'
import { LEVELS } from '../engine/search.js'
import { comment } from '../coach/judge.js'

const props = defineProps({ games: { type: Array, required: true }, openId: { type: Number, default: 0 } })
const emit = defineEmits(['remove'])

const gid = ref(0)
const idx = ref(0) // 已經走了幾步
const showBest = ref(false)

const sorted = computed(() => [...props.games].sort((a, b) => b.id - a.id))
const game = computed(() => props.games.find((g) => g.id === gid.value) ?? null)
const levelName = (id) => LEVELS.find((l) => l.id === id)?.name ?? ''
const RESULT = { win: '勝', loss: '負', draw: '和' }

function accuracy(g) {
  const js = g.moves.filter((m) => m.by === 'p' && m.j)
  return js.length ? Math.round((js.filter((m) => m.j.sev === 0).length / js.length) * 100) : 0
}
const fmt = (iso) => new Date(iso).toLocaleString('zh-TW', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })

function open(id) {
  gid.value = id
  idx.value = 0
  showBest.value = false
}
watch(
  () => props.openId,
  (id) => id && props.games.some((g) => g.id === id) && open(id),
  { immediate: true },
)

const item = computed(() => (game.value && idx.value > 0 ? game.value.moves[idx.value - 1] : null))
const canShowBest = computed(() => !!item.value?.j && item.value.j.sev > 0 && !!item.value.j.bestM)

const view = computed(() => {
  const g = game.value
  if (!g) return null
  const best = showBest.value && canShowBest.value
  const upto = best ? idx.value - 1 : idx.value
  const pos = new Position()
  for (let i = 0; i < upto; i++) pos.make(g.moves[i].m)
  return {
    cells: Array.from(pos.b),
    last: upto > 0 ? g.moves[upto - 1].m : 0,
    arrow: best ? item.value.j.bestM : 0,
  }
})

const rows = computed(() => {
  const out = []
  game.value?.moves.forEach((mv, i) => {
    if (i % 2 === 0) out.push({ no: i / 2 + 1, cells: [{ mv, i: i + 1 }] })
    else out[out.length - 1].cells.push({ mv, i: i + 1 })
  })
  return out
})

function go(n) {
  if (!game.value) return
  idx.value = Math.max(0, Math.min(game.value.moves.length, n))
  showBest.value = false
}
function nextError() {
  const moves = game.value.moves
  for (let i = idx.value; i < moves.length; i++) {
    if (moves[i].j?.sev >= 2) return go(i + 1)
  }
  for (let i = 0; i < idx.value; i++) {
    if (moves[i].j?.sev >= 2) return go(i + 1)
  }
}
// 電腦上用方向鍵翻棋譜
function onKey(e) {
  if (!game.value || e.ctrlKey || e.altKey || e.metaKey) return
  const to = { ArrowLeft: idx.value - 1, ArrowRight: idx.value + 1, Home: 0, End: game.value.moves.length }[e.key]
  if (to === undefined) return
  e.preventDefault()
  go(to)
}
onMounted(() => window.addEventListener('keydown', onKey))
onUnmounted(() => window.removeEventListener('keydown', onKey))

function remove() {
  if (!window.confirm('刪除這盤紀錄？刪掉後不會再列入棋路統計。')) return
  emit('remove', gid.value)
  gid.value = 0
}
</script>

<template>
  <section class="review">
    <div v-if="!game" class="panel">
      <div class="panel-title">對局紀錄</div>
      <p v-if="!sorted.length" class="muted">還沒有紀錄。先去「對弈」下一盤，下完會自動存在這裡。</p>
      <table v-else class="table click">
        <thead>
          <tr>
            <th>時間</th>
            <th>難度</th>
            <th>執子</th>
            <th>結果</th>
            <th class="num">回合</th>
            <th class="num">好棋率</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="g in sorted" :key="g.id" @click="open(g.id)">
            <td>{{ fmt(g.date) }}</td>
            <td>{{ levelName(g.level) }}</td>
            <td>{{ g.side === RED ? '紅' : '黑' }}</td>
            <td>
              <span class="badge" :class="g.result">{{ RESULT[g.result] }}</span> <span class="muted reason">{{ g.reason }}</span>
            </td>
            <td class="num">{{ Math.ceil(g.moves.length / 2) }}</td>
            <td class="num">{{ accuracy(g) }}%</td>
          </tr>
        </tbody>
      </table>
    </div>

    <template v-else>
      <div class="review-head">
        <button class="btn" @click="gid = 0">← <span class="wide-only">回紀錄</span>清單</button>
        <span>
          {{ fmt(game.date) }}・{{ levelName(game.level) }}・執{{ game.side === RED ? '紅' : '黑' }}・
          <span class="badge" :class="game.result">{{ RESULT[game.result] }}</span>
          <span class="muted wide-only"> {{ game.reason }}</span>
        </span>
        <button class="btn danger" @click="remove">刪除<span class="wide-only">這盤</span></button>
      </div>
      <div class="arena">
        <div class="board-wrap">
          <Board :cells="view.cells" :flipped="game.side === BLACK" :last-move="view.last" :arrow="view.arrow" />
          <div class="actions">
            <button class="btn" :disabled="idx === 0" @click="go(0)">開頭</button>
            <button class="btn" :disabled="idx === 0" @click="go(idx - 1)">上一步</button>
            <button class="btn" :disabled="idx === game.moves.length" @click="go(idx + 1)">下一步</button>
            <button class="btn" :disabled="idx === game.moves.length" @click="go(game.moves.length)">結尾</button>
            <button class="btn primary" @click="nextError">下一個失誤</button>
          </div>
        </div>
        <aside class="side">
          <div class="panel coach" :class="'sev' + (item?.j?.sev ?? 0)">
            <div class="coach-head wide-only">教練</div>
            <p v-if="!item">按「下一步」（電腦可用鍵盤左右鍵）開始重播，或按「下一個失誤」直接跳到該檢討的地方。</p>
            <p v-else-if="item.by === 'a'">對手走「{{ item.n }}」。</p>
            <template v-else>
              <p>你走「{{ item.n }}」。</p>
              <p v-if="item.j">{{ comment(item.j) }}</p>
              <button v-if="canShowBest" class="btn" @click="showBest = !showBest">
                {{ showBest ? '回到實際走的局面' : '在棋盤上看教練的建議' }}
              </button>
            </template>
          </div>
          <div class="panel">
            <div class="panel-title">棋譜</div>
            <div class="movelist tall">
              <div v-for="r in rows" :key="r.no" class="mrow">
                <span class="no">{{ r.no }}.</span>
                <span
                  v-for="c in r.cells"
                  :key="c.i"
                  class="mv link"
                  :class="[c.mv.j ? 'sev' + c.mv.j.sev : '', { cur: c.i === idx }]"
                  @click="go(c.i)"
                >
                  {{ c.mv.n }}<i v-if="c.mv.j?.sev" class="dot"></i>
                </span>
              </div>
            </div>
          </div>
        </aside>
      </div>
    </template>
  </section>
</template>
