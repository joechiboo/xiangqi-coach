<script setup>
// 我的棋路：所有對局彙整出來的習慣、弱點與教練建議
import { computed, ref } from 'vue'
import { summarize, advise, winRate, PHASE_LABEL } from '../coach/profile.js'
import { TAG_LABEL } from '../coach/judge.js'
import { PIECE_NAME } from '../engine/rules.js'
import { LEVELS } from '../engine/search.js'
import { exportGames, importGames, saveGames } from '../store/games.js'

const props = defineProps({ games: { type: Array, required: true } })
const emit = defineEmits(['changed'])

const s = computed(() => summarize(props.games))
const tips = computed(() => advise(s.value))
const fileEl = ref(null)
const msg = ref('')

const levels = computed(() => LEVELS.map((l) => ({ ...l, ...s.value.byLevel[l.id] })).filter((l) => l.n))
const openings = computed(() =>
  Object.entries(s.value.openings)
    .map(([name, o]) => ({ name, ...o, rate: winRate(o) }))
    .sort((a, b) => b.n - a.n),
)
const phases = computed(() => {
  const list = Object.entries(s.value.phases).map(([k, p]) => ({
    name: PHASE_LABEL[k],
    moves: p.moves,
    avg: p.moves ? p.loss / p.moves : 0,
  }))
  const max = Math.max(1, ...list.map((p) => p.avg))
  return list.map((p) => ({ ...p, pct: (p.avg / max) * 100 }))
})
const tags = computed(() => {
  const list = Object.entries(s.value.tags)
    .map(([k, n]) => ({ name: TAG_LABEL[k], n, per: n / s.value.n }))
    .sort((a, b) => b.n - a.n)
  const max = Math.max(1, ...list.map((t) => t.n))
  return list.map((t) => ({ ...t, pct: (t.n / max) * 100 }))
})
const errPieces = computed(() =>
  Object.entries(s.value.errPiece)
    .map(([pt, n]) => ({ name: PIECE_NAME[pt], n }))
    .sort((a, b) => b.n - a.n),
)
const recent = computed(() => s.value.perGame.slice(-12))

async function onImport(e) {
  const file = e.target.files[0]
  e.target.value = ''
  if (!file) return
  try {
    const merged = importGames(await file.text())
    msg.value = `匯入完成，目前共 ${merged.length} 盤。`
    emit('changed')
  } catch (err) {
    msg.value = `匯入失敗：${err.message}`
  }
}
function clearAll() {
  if (!window.confirm(`確定要清除全部 ${props.games.length} 盤紀錄嗎？這個動作無法復原，建議先匯出備份。`)) return
  saveGames([])
  msg.value = '已清除全部紀錄。'
  emit('changed')
}
</script>

<template>
  <section class="profile">
    <div class="cards">
      <div class="card">
        <div class="card-num">{{ s.n }}</div>
        <div class="card-label">總盤數</div>
      </div>
      <div class="card">
        <div class="card-num">{{ winRate(s) }}%</div>
        <div class="card-label">勝率（{{ s.w }} 勝 {{ s.l }} 負 {{ s.d }} 和）</div>
      </div>
      <div class="card">
        <div class="card-num">{{ Math.round(s.acc * 100) }}%</div>
        <div class="card-label">好棋率</div>
      </div>
      <div class="card">
        <div class="card-num">{{ s.avgLoss.toFixed(0) }}</div>
        <div class="card-label">平均每步虧幾分</div>
      </div>
    </div>
    <p class="note">分數怎麼看：一隻兵約 30 分、馬 270、炮 285、車 600。虧 50 分以上算緩著、150 以上算失誤、400 以上算大漏著。</p>

    <div class="panel">
      <div class="panel-title">教練建議：這樣下可以提升勝率</div>
      <ol class="tips">
        <li v-for="t in tips" :key="t.key">
          <h4>{{ t.title }}</h4>
          <p><b>根據：</b>{{ t.why }}</p>
          <p><b>怎麼練：</b>{{ t.how }}</p>
        </li>
      </ol>
    </div>

    <template v-if="s.n">
      <div class="grid2">
        <div class="panel">
          <div class="panel-title">你最常犯的錯</div>
          <p v-if="!tags.length" class="muted">目前沒有被記到失誤。</p>
          <div v-for="t in tags" :key="t.name" class="bar-row">
            <span class="bar-name">{{ t.name }}</span>
            <span class="bar"><i :style="{ width: t.pct + '%' }"></i></span>
            <span class="bar-val">{{ t.n }} 次（每盤 {{ t.per.toFixed(1) }}）</span>
          </div>
          <p v-if="errPieces.length" class="note">
            出錯時走的是：<span v-for="(p, i) in errPieces" :key="p.name">{{ i ? '、' : '' }}{{ p.name }} {{ p.n }} 次</span>
          </p>
          <p v-if="s.retracted" class="note">另外有 {{ s.retracted }} 步被「教練即時提醒」攔下後收回，沒有算進上面。</p>
        </div>

        <div class="panel">
          <div class="panel-title">哪個階段虧最多（平均每步失分）</div>
          <div v-for="p in phases" :key="p.name" class="bar-row">
            <span class="bar-name wide">{{ p.name }}</span>
            <span class="bar"><i :style="{ width: p.pct + '%' }"></i></span>
            <span class="bar-val">{{ p.moves ? p.avg.toFixed(0) + ' 分' : '—' }}</span>
          </div>
          <p v-if="s.rookDevAvg" class="note">你平均在第 {{ s.rookDevAvg.toFixed(0) }} 回合第一次動車。</p>
        </div>
      </div>

      <div class="grid2">
        <div class="panel">
          <div class="panel-title">你的開局習慣</div>
          <table class="table">
            <thead>
              <tr>
                <th>開局</th>
                <th class="num">盤數</th>
                <th class="num">勝／負／和</th>
                <th class="num">勝率</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="o in openings" :key="o.name">
                <td>{{ o.name }}</td>
                <td class="num">{{ o.n }}</td>
                <td class="num">{{ o.w }}／{{ o.l }}／{{ o.d }}</td>
                <td class="num">{{ o.rate }}%</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div class="panel">
          <div class="panel-title">各難度戰績</div>
          <table class="table">
            <thead>
              <tr>
                <th>難度</th>
                <th class="num">盤數</th>
                <th class="num">勝／負／和</th>
                <th class="num">勝率</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="l in levels" :key="l.id">
                <td>{{ l.name }}</td>
                <td class="num">{{ l.n }}</td>
                <td class="num">{{ l.w }}／{{ l.l }}／{{ l.d }}</td>
                <td class="num">{{ winRate(l) }}%</td>
              </tr>
            </tbody>
          </table>
          <div class="panel-title sub">最近 {{ recent.length }} 盤的好棋率</div>
          <div class="spark">
            <span v-for="g in recent" :key="g.id" class="spark-col" :title="`${Math.round(g.acc * 100)}%`">
              <i :class="g.result" :style="{ height: Math.max(6, g.acc * 100) + '%' }"></i>
            </span>
          </div>
          <p class="note">柱子越高代表那盤好棋越多；綠＝勝、紅＝負、灰＝和。</p>
        </div>
      </div>
    </template>

    <div class="panel">
      <div class="panel-title">紀錄備份</div>
      <p class="note">
        對局紀錄只存在這台裝置的這個瀏覽器裡，清除瀏覽資料或換裝置就會不見。想保留或搬到別台，請匯出備份檔。
      </p>
      <div class="dialog-actions">
        <button class="btn" :disabled="!games.length" @click="exportGames">匯出備份</button>
        <button class="btn" @click="fileEl.click()">匯入備份</button>
        <button class="btn danger" :disabled="!games.length" @click="clearAll">清除全部紀錄</button>
        <input ref="fileEl" type="file" accept="application/json,.json" hidden @change="onImport" />
      </div>
      <p v-if="msg" class="note">{{ msg }}</p>
    </div>
  </section>
</template>
