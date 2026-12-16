<script setup>
// 棋盤：純顯示＋回報點了哪一格。flipped = true 時黑方在下面
import { computed } from 'vue'

const props = defineProps({
  cells: { type: Array, required: true }, // 90 格，紅正黑負
  flipped: Boolean,
  selected: { type: Number, default: -1 },
  targets: { type: Array, default: () => [] },
  lastMove: { type: Number, default: 0 },
  arrow: { type: Number, default: 0 }, // 教練建議的著法
  interactive: Boolean,
})
defineEmits(['pick'])

const S = 60
const M = 38
const W = M * 2 + S * 8
const H = M * 2 + S * 9
const RED_CH = ['', '帥', '仕', '相', '傌', '俥', '炮', '兵']
const BLACK_CH = ['', '將', '士', '象', '馬', '車', '包', '卒']

const x = (sq) => M + (props.flipped ? 8 - (sq % 9) : sq % 9) * S
const y = (sq) => M + (props.flipped ? 9 - ((sq / 9) | 0) : (sq / 9) | 0) * S

const pieces = computed(() =>
  props.cells
    .map((p, sq) => ({ p, sq }))
    .filter((o) => o.p)
    .map(({ p, sq }) => ({
      sq,
      x: x(sq),
      y: y(sq),
      red: p > 0,
      ch: (p > 0 ? RED_CH : BLACK_CH)[Math.abs(p)],
    })),
)
const squares = computed(() => Array.from({ length: 90 }, (_, sq) => ({ sq, x: x(sq), y: y(sq) })))
const last = computed(() => (props.lastMove ? [props.lastMove >> 7, props.lastMove & 127] : []))
const arrowLine = computed(() => {
  if (!props.arrow) return null
  const from = props.arrow >> 7, to = props.arrow & 127
  return { x1: x(from), y1: y(from), x2: x(to), y2: y(to) }
})

const hLines = Array.from({ length: 10 }, (_, r) => M + r * S)
const vInner = Array.from({ length: 7 }, (_, i) => M + (i + 1) * S)
// 兵、炮位的小記號
const marks = [[2, 1], [2, 7], [3, 0], [3, 2], [3, 4], [3, 6], [3, 8], [6, 0], [6, 2], [6, 4], [6, 6], [6, 8], [7, 1], [7, 7]].map(
  ([r, c]) => ({ x: M + c * S, y: M + r * S }),
)
</script>

<template>
  <svg class="board" :viewBox="`0 0 ${W} ${H}`" role="img" aria-label="象棋棋盤">
    <defs>
      <marker id="arrowhead" markerWidth="6" markerHeight="6" refX="4.5" refY="3" orient="auto">
        <path d="M0,0 L6,3 L0,6 z" class="arrow-head" />
      </marker>
    </defs>
    <rect class="board-bg" x="0" y="0" :width="W" :height="H" rx="10" />
    <g class="grid">
      <rect :x="M" :y="M" :width="S * 8" :height="S * 9" fill="none" stroke-width="2.5" />
      <line v-for="yy in hLines" :key="'h' + yy" :x1="M" :x2="M + S * 8" :y1="yy" :y2="yy" />
      <template v-for="xx in vInner" :key="'v' + xx">
        <line :x1="xx" :x2="xx" :y1="M" :y2="M + S * 4" />
        <line :x1="xx" :x2="xx" :y1="M + S * 5" :y2="M + S * 9" />
      </template>
      <line :x1="M + S * 3" :y1="M" :x2="M + S * 5" :y2="M + S * 2" />
      <line :x1="M + S * 5" :y1="M" :x2="M + S * 3" :y2="M + S * 2" />
      <line :x1="M + S * 3" :y1="M + S * 7" :x2="M + S * 5" :y2="M + S * 9" />
      <line :x1="M + S * 5" :y1="M + S * 7" :x2="M + S * 3" :y2="M + S * 9" />
      <circle v-for="(mk, i) in marks" :key="'m' + i" :cx="mk.x" :cy="mk.y" r="3" class="mark" />
    </g>
    <text class="river" :x="M + S * 2" :y="M + S * 4.5">楚　河</text>
    <text class="river" :x="M + S * 6" :y="M + S * 4.5">漢　界</text>

    <circle v-for="sq in last" :key="'l' + sq" :cx="x(sq)" :cy="y(sq)" r="29" class="last" />

    <g v-for="pc in pieces" :key="pc.sq" class="piece" :class="{ red: pc.red, sel: pc.sq === selected }">
      <circle :cx="pc.x" :cy="pc.y + 2" r="26" class="shadow" />
      <circle :cx="pc.x" :cy="pc.y" r="26" class="disc" />
      <circle :cx="pc.x" :cy="pc.y" r="21.5" class="ring" />
      <text :x="pc.x" :y="pc.y + 1">{{ pc.ch }}</text>
    </g>

    <template v-for="t in targets" :key="'t' + t">
      <circle v-if="cells[t]" :cx="x(t)" :cy="y(t)" r="29" class="target-cap" />
      <circle v-else :cx="x(t)" :cy="y(t)" r="8" class="target" />
    </template>

    <line v-if="arrowLine" v-bind="arrowLine" class="arrow" marker-end="url(#arrowhead)" />

    <g v-if="interactive">
      <circle
        v-for="s in squares"
        :key="'c' + s.sq"
        :cx="s.x"
        :cy="s.y"
        r="29"
        class="hit"
        @click="$emit('pick', s.sq)"
      />
    </g>
  </svg>
</template>
