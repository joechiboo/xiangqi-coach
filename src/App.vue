<script setup>
import { ref } from 'vue'
import PlayView from './components/PlayView.vue'
import ReviewView from './components/ReviewView.vue'
import ProfileView from './components/ProfileView.vue'
import { loadGames, saveGames } from './store/games.js'

const tab = ref('play')
const games = ref(loadGames())
const openId = ref(0)

const reload = () => (games.value = loadGames())
function go(id) {
  openId.value = 0 // 直接點分頁時回到清單，不要停在上次看的那盤
  tab.value = id
}
function review(id) {
  openId.value = id
  tab.value = 'review'
}
function remove(id) {
  saveGames(loadGames().filter((g) => g.id !== id))
  openId.value = 0
  reload()
}
const TABS = [
  { id: 'play', name: '對弈' },
  { id: 'review', name: '覆盤' },
  { id: 'profile', name: '我的棋路' },
]
</script>

<template>
  <header class="top">
    <h1>象棋教練</h1>
    <nav class="tabs">
      <button v-for="t in TABS" :key="t.id" :class="{ on: tab === t.id }" @click="go(t.id)">
        {{ t.name }}<span v-if="t.id === 'review' && games.length" class="count">{{ games.length }}</span>
      </button>
    </nav>
  </header>
  <main>
    <!-- 對弈用 v-show：切去看棋路再回來，下到一半的棋還在 -->
    <PlayView v-show="tab === 'play'" @saved="reload" @review="review" @profile="tab = 'profile'" />
    <ReviewView v-if="tab === 'review'" :games="games" :open-id="openId" @remove="remove" />
    <ProfileView v-if="tab === 'profile'" :games="games" @changed="reload" />
  </main>
</template>
