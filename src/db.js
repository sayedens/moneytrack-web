import Dexie from 'dexie'

export const db = new Dexie('moneytrack')

db.version(1).stores({
  transactions: '++id, type, category_id, status, occurred_at',
  categories: '++id, budget_group',
  plans: '++id',
  settings: 'key',
})

const DEFAULT_CATS = {
  ms: [
    ['Makan & Minum', 'needs'], ['Transport', 'needs'], ['Bil', 'needs'], ['Sewa', 'needs'],
    ['Pakaian', 'wants'], ['Hiburan', 'wants'], ['Simpanan', 'savings'],
  ],
  en: [
    ['Food & Drinks', 'needs'], ['Transport', 'needs'], ['Bills', 'needs'], ['Rent', 'needs'],
    ['Clothes', 'wants'], ['Entertainment', 'wants'], ['Savings', 'savings'],
  ],
  zh: [
    ['餐饮', 'needs'], ['交通', 'needs'], ['账单', 'needs'], ['房租', 'needs'],
    ['衣服', 'wants'], ['娱乐', 'wants'], ['储蓄', 'savings'],
  ],
}

export async function seed() {
  if ((await db.plans.count()) === 0) {
    await db.plans.bulkAdd([
      { name: '50/30/20', needs: 50, wants: 30, savings: 20 },
      { name: '70/20/10', needs: 70, wants: 20, savings: 10 },
    ])
  }
}

export async function seedCategories(lang) {
  if ((await db.categories.count()) > 0) return
  await db.categories.bulkAdd(
    DEFAULT_CATS[lang].map(([name, budget_group]) => ({ name, budget_group }))
  )
}

export async function getSetting(key, fallback = null) {
  const r = await db.settings.get(key)
  return r ? r.value : fallback
}
export const setSetting = (key, value) => db.settings.put({ key, value })

export const rm = (cents) => 'RM' + (cents / 100).toFixed(2)

const pad = (n) => String(n).padStart(2, '0')
export const toDateStr = (d) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

export const stampFor = (dateStr) =>
  !dateStr || dateStr === toDateStr(new Date())
    ? new Date().toISOString()
    : new Date(dateStr + 'T12:00:00').toISOString()

// value: 'YYYY-MM-DD' (day) | 'YYYY-MM' (month) | 'YYYY' (year)
export function range(period, value) {
  if (!value) return null
  if (period === 'day') {
    const [y, m, d] = value.split('-').map(Number)
    if (!y || !m || !d) return null
    return [new Date(y, m - 1, d), new Date(y, m - 1, d + 1)]
  }
  if (period === 'month') {
    const [y, m] = value.split('-').map(Number)
    if (!y || !m) return null
    return [new Date(y, m - 1, 1), new Date(y, m, 1)]
  }
  const y = Number(value)
  if (!y) return null
  return [new Date(y, 0, 1), new Date(y + 1, 0, 1)]
}

export async function txsBetween(start, end) {
  const rows = await db.transactions
    .where('occurred_at')
    .between(start.toISOString(), end.toISOString(), true, false)
    .toArray()
  return rows.filter((t) => t.type === 'expense' && t.status === 'confirmed')
}

export async function loadCatMap() {
  const cats = await db.categories.toArray()
  return Object.fromEntries(cats.map((c) => [c.id, c]))
}

export const groupOf = (t, catMap) =>
  t.group ?? catMap[t.category_id]?.budget_group ?? null
export const nameOf = (t, catMap) =>
  t.category_name ?? catMap[t.category_id]?.name ?? '—'

export function sumByGroup(txs, catMap) {
  const s = { needs: 0, wants: 0, savings: 0, total: 0 }
  for (const t of txs) {
    const g = groupOf(t, catMap)
    if (g) s[g] += t.amount_cents
    s.total += t.amount_cents
  }
  return s
}

export async function resolvePlan(planId) {
  if (planId === 'custom') {
    const c = await getSetting('custom_plan', { needs: 50, wants: 30, savings: 20 })
    return { id: 'custom', name: 'Custom', ...c }
  }
  return (await db.plans.get(planId)) ?? (await db.plans.toCollection().first())
}