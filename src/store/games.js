// 對局紀錄與設定都存在瀏覽器 localStorage（只在這台裝置的這個瀏覽器）
const GAMES_KEY = 'xiangqi-coach/games/v1'
const CURRENT_KEY = 'xiangqi-coach/current/v1'
const SETTINGS_KEY = 'xiangqi-coach/settings/v1'

function read(key, fallback) {
  try {
    const raw = localStorage.getItem(key)
    return raw ? JSON.parse(raw) : fallback
  } catch {
    return fallback
  }
}

function write(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
    return true
  } catch {
    return false
  }
}

export const loadGames = () => read(GAMES_KEY, [])
export const saveGames = (games) => write(GAMES_KEY, games)
export function addGame(game) {
  const games = loadGames()
  games.push(game)
  saveGames(games)
  return games
}

// 下到一半的棋：手機瀏覽器常把背景分頁回收，回來時要能接續
export const loadCurrent = () => read(CURRENT_KEY, null)
export const saveCurrent = (g) => write(CURRENT_KEY, g)

export const loadSettings = () => ({ level: 1, side: 1, warn: true, ...read(SETTINGS_KEY, {}) })
export const saveSettings = (s) => write(SETTINGS_KEY, { level: s.level, side: s.side, warn: s.warn })

export function exportGames() {
  const blob = new Blob([JSON.stringify({ app: 'xiangqi-coach', version: 1, games: loadGames() })], {
    type: 'application/json',
  })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `xiangqi-coach-${new Date().toISOString().slice(0, 10)}.json`
  a.click()
  URL.revokeObjectURL(a.href)
}

/** 匯入備份檔，跟現有紀錄合併（用 id 去重）。回傳合併後的清單 */
export function importGames(text) {
  const data = JSON.parse(text)
  if (data?.app !== 'xiangqi-coach' || !Array.isArray(data.games)) throw new Error('這不是象棋教練的備份檔')
  const byId = new Map(loadGames().map((g) => [g.id, g]))
  for (const g of data.games) if (g?.id && Array.isArray(g.moves)) byId.set(g.id, g)
  const merged = [...byId.values()].sort((a, b) => a.id - b.id)
  saveGames(merged)
  return merged
}
