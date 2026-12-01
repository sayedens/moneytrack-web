import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  db, rm, getSetting, setSetting, seedCategories, toDateStr, stampFor, range,
  txsBetween, loadCatMap, groupOf, nameOf, sumByGroup, resolvePlan,
} from './db'
import { LANGS, LOCALES, makeT } from './i18n'

const GROUPS = ['needs', 'wants', 'savings']
const TABS = ['home', 'history', 'categories', 'settings']
const ICONS = { home: '🏠', history: '🕑', categories: '🗂️', settings: '⚙️' }
const color = (r) => (r > 1 ? '#e53935' : r >= 0.8 ? '#fb8c00' : '#43a047')

export default function App() {
  const cfg = useLiveQuery(async () => ({
    name: await getSetting('profile_name'),
    lang: await getSetting('lang', 'ms'),
    income: await getSetting('income_cents'),
    planId: await getSetting('active_plan_id', 1),
    custom: await getSetting('custom_plan', { needs: 50, wants: 30, savings: 20 }),
  }))
  const [tab, setTab] = useState('home')
  const [showSummary, setShowSummary] = useState(true)

  if (!cfg) return null
  const t = makeT(cfg.lang)

  if (!cfg.name || !cfg.income) {
    return <Settings cfg={cfg} onboarding onDone={() => setTab('home')} />
  }

  return (
    <>
      {showSummary && <SummaryModal t={t} cfg={cfg} onClose={() => setShowSummary(false)} />}
      <div className="page">
        {tab === 'home' && <Home t={t} cfg={cfg} />}
        {tab === 'history' && <History t={t} cfg={cfg} />}
        {tab === 'categories' && <Categories t={t} />}
        {tab === 'settings' && <Settings cfg={cfg} onDone={() => setTab('home')} />}
      </div>
      <nav className="nav">
        {TABS.map((k) => (
          <button key={k} className={tab === k ? 'active' : ''} onClick={() => setTab(k)}>
            <span className="ico">{ICONS[k]}</span>{t(k)}
          </button>
        ))}
      </nav>
    </>
  )
}

/* ---------- Settings / profile ---------- */
function Settings({ cfg, onboarding, onDone }) {
  const plans = useLiveQuery(() => db.plans.toArray())
  const [name, setName] = useState(cfg.name ?? '')
  const [lang, setLang] = useState(cfg.lang)
  const [income, setIncome] = useState(cfg.income ? (cfg.income / 100).toFixed(2) : '')
  const [planId, setPlanId] = useState(cfg.planId)
  const [custom, setCustom] = useState({
    needs: String(cfg.custom.needs),
    wants: String(cfg.custom.wants),
    savings: String(cfg.custom.savings),
  })
  const t = makeT(lang)
  const cents = Math.round((parseFloat(income) || 0) * 100)

  const pct = {
    needs: parseInt(custom.needs, 10) || 0,
    wants: parseInt(custom.wants, 10) || 0,
    savings: parseInt(custom.savings, 10) || 0,
  }
  const sumPct = pct.needs + pct.wants + pct.savings
  const plan = planId === 'custom' ? pct : plans?.find((p) => p.id === planId)

  async function save() {
    if (!name.trim() || cents <= 0) return
    if (planId === 'custom') {
      if (sumPct !== 100) return
      await setSetting('custom_plan', pct)
    }
    await setSetting('profile_name', name.trim())
    await setSetting('lang', lang)
    await setSetting('income_cents', cents)
    await setSetting('active_plan_id', planId)
    await seedCategories(lang)
    onDone()
  }

  return (
    <div className={onboarding ? 'page' : undefined}>
      <h2>{onboarding ? t('setupProfile') : t('settings')}</h2>
      <div className="card">
        <label>{t('yourName')}</label>
        <input value={name} onChange={(e) => setName(e.target.value)} />
        <label>{t('language')}</label>
        <select value={lang} onChange={(e) => setLang(e.target.value)}>
          {Object.entries(LANGS).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </select>
        <label>{t('income')}</label>
        <input
          type="number"
          inputMode="decimal"
          placeholder="2500"
          value={income}
          onChange={(e) => setIncome(e.target.value)}
        />
      </div>

      <h3>{t('plan')}</h3>
      {plans?.map((p) => (
        <label key={p.id} className="card radio">
          <input type="radio" checked={planId === p.id} onChange={() => setPlanId(p.id)} />
          <span>
            <b>{p.name}</b>
            <br />
            {t('needs')} {p.needs}% · {t('wants')} {p.wants}% · {t('savings')} {p.savings}%
          </span>
        </label>
      ))}

      <label className="card radio">
        <input
          type="radio"
          checked={planId === 'custom'}
          onChange={() => setPlanId('custom')}
        />
        <span><b>{t('customPlan')}</b></span>
      </label>

      {planId === 'custom' && (
        <div className="card">
          {GROUPS.map((g) => (
            <div className="row" key={g}>
              <span>{t(g)}</span>
              <span>
                <input
                  type="number"
                  inputMode="numeric"
                  min="0"
                  max="100"
                  style={{ width: 80, display: 'inline-block' }}
                  value={custom[g]}
                  onChange={(e) => setCustom({ ...custom, [g]: e.target.value })}
                />{' '}
                %
              </span>
            </div>
          ))}
          <hr />
          <div className="row">
            <b>{t('total')}</b>
            <b style={{ color: sumPct === 100 ? '#43a047' : '#e53935' }}>{sumPct}%</b>
          </div>
          {sumPct !== 100 && (
            <div className="muted" style={{ color: '#e53935' }}>{t('mustBe100')}</div>
          )}
        </div>
      )}

      {plan && cents > 0 && (
        <div className="card">
          {GROUPS.map((g) => (
            <div key={g}>{t(g)}: {rm(Math.floor((cents * plan[g]) / 100))}</div>
          ))}
        </div>
      )}
      <button onClick={save}>{t('save')}</button>
    </div>
  )
}

/* ---------- Shared category dropdown ---------- */
function CategorySelect({ t, cats, value, onChange }) {
  const valid = cats.some((c) => c.id === Number(value))
  return (
    <select value={valid ? value : cats[0]?.id ?? ''} onChange={(e) => onChange(e.target.value)}>
      {GROUPS.map((g) => (
        <optgroup key={g} label={t(g)}>
          {cats.filter((c) => c.budget_group === g).map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </optgroup>
      ))}
    </select>
  )
}

/* ---------- Home ---------- */
function Home({ t, cfg }) {
  const data = useLiveQuery(async () => {
    const plan = await resolvePlan(cfg.planId)
    const catMap = await loadCatMap()
    const [s, e] = range('month', toDateStr(new Date()).slice(0, 7))
    const spent = sumByGroup(await txsBetween(s, e), catMap)
    const groups = GROUPS.map((g) => ({
      g,
      limit: Math.floor((cfg.income * plan[g]) / 100),
      spent: spent[g],
    }))
    const cats = await db.categories.toArray()
    return { groups, cats }
  }, [cfg.income, cfg.planId, cfg.custom.needs, cfg.custom.wants, cfg.custom.savings])

  const [amount, setAmount] = useState('')
  const [cat, setCat] = useState('')
  const [note, setNote] = useState('')
  const [date, setDate] = useState(toDateStr(new Date()))

  if (!data) return null
  const { groups, cats } = data

  async function add() {
    const cents = Math.round((parseFloat(amount) || 0) * 100)
    const c = cats.find((x) => x.id === Number(cat)) ?? cats[0]
    if (cents <= 0 || !c) return
    await db.transactions.add({
      amount_cents: cents,
      type: 'expense',
      category_id: c.id,
      category_name: c.name,
      group: c.budget_group,
      note: note.trim(),
      status: 'confirmed',
      source: 'manual',
      occurred_at: stampFor(date),
    })
    setAmount('')
    setNote('')
  }

  return (
    <div>
      <h2>{t('hello')}, {cfg.name}</h2>

      <div className="card hero">
        <div className="muted">{t('budgetLeft')}</div>
        <div className="split">
          {['needs', 'wants'].map((g) => {
            const x = groups.find((y) => y.g === g)
            const l = x.limit - x.spent
            return (
              <div key={g}>
                <div className="lbl">{t(g)}</div>
                <div className="big" style={{ color: l < 0 ? '#ff8a80' : undefined }}>
                  {rm(l)}
                </div>
              </div>
            )
          })}
        </div>
      </div>

      {groups.map((x) => {
        const r = x.limit === 0 ? 0 : x.spent / x.limit
        return (
          <div className="card" key={x.g}>
            <div className="row">
              <b>{t(x.g).toUpperCase()}</b>
              <span>{rm(x.spent)} / {rm(x.limit)}</span>
            </div>
            <div className="bar">
              <div style={{ width: Math.min(r, 1) * 100 + '%', background: color(r) }} />
            </div>
            <div className="muted">
              {Math.round(r * 100)}% {t('used')}
              {r > 1 ? ` · ${t('overBudget')}` : ''}
            </div>
          </div>
        )
      })}

      <h3>{t('quickAdd')}</h3>
      <div className="card">
        <input
          type="number"
          inputMode="decimal"
          placeholder={t('amount')}
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
        <CategorySelect t={t} cats={cats} value={cat} onChange={setCat} />
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        <input placeholder={t('note')} value={note} onChange={(e) => setNote(e.target.value)} />
        <button onClick={add}>{t('add')}</button>
      </div>
    </div>
  )
}

/* ---------- History (day / month / year) ---------- */
function History({ t, cfg }) {
  const today = toDateStr(new Date())
  const [period, setPeriod] = useState('day')
  const [value, setValue] = useState(today)
  const [editing, setEditing] = useState(null)

  const data = useLiveQuery(async () => {
    const catMap = await loadCatMap()
    const r = range(period, value)
    if (!r) return { txs: [], sums: sumByGroup([], catMap), catMap }
    const txs = (await txsBetween(r[0], r[1])).sort((a, b) =>
      b.occurred_at.localeCompare(a.occurred_at)
    )
    return { txs, sums: sumByGroup(txs, catMap), catMap }
  }, [period, value])

  function changePeriod(p) {
    setPeriod(p)
    setValue(p === 'day' ? today : p === 'month' ? today.slice(0, 7) : today.slice(0, 4))
  }

  async function remove(id) {
    if (confirm(t('confirmDeleteTx'))) await db.transactions.delete(id)
  }

  if (!data) return null
  const { txs, sums, catMap } = data

  return (
    <div>
      <h2>{t('history')}</h2>
      <div className="seg">
        {['day', 'month', 'year'].map((p) => (
          <button key={p} className={period === p ? 'on' : ''} onClick={() => changePeriod(p)}>
            {t(p)}
          </button>
        ))}
      </div>
      {period === 'day' && (
        <input type="date" value={value} onChange={(e) => setValue(e.target.value)} />
      )}
      {period === 'month' && (
        <input type="month" value={value} onChange={(e) => setValue(e.target.value)} />
      )}
      {period === 'year' && (
        <input
          type="number"
          min="2000"
          max="2100"
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
      )}

      <div className="card">
        <div className="muted">{t('total')}</div>
        <div className="big">{rm(sums.total)}</div>
        {GROUPS.map((g) => (
          <div className="row" key={g}>
            <span>{t(g)}</span>
            <span>{rm(sums[g])}</span>
          </div>
        ))}
      </div>

      {txs.length === 0 && <div className="muted">{t('noData')}</div>}
      {txs.map((x) => {
        const g = groupOf(x, catMap)
        const d = new Date(x.occurred_at).toLocaleDateString(LOCALES[cfg.lang], {
          day: 'numeric', month: 'short', year: 'numeric',
        })
        return (
          <div className="card" key={x.id}>
            <div className="row">
              <b>{nameOf(x, catMap)}</b>
              <b>{rm(x.amount_cents)}</b>
            </div>
            <div className="muted">
              {d}{g ? ` · ${t(g)}` : ''}{x.note ? ` · ${x.note}` : ''}
            </div>
            <div className="actions">
              <button className="small ghost" onClick={() => setEditing(x)}>{t('edit')}</button>
              <button className="small danger" onClick={() => remove(x.id)}>{t('delete')}</button>
            </div>
          </div>
        )
      })}

      {editing && <EditTx t={t} tx={editing} onClose={() => setEditing(null)} />}
    </div>
  )
}

function EditTx({ t, tx, onClose }) {
  const cats = useLiveQuery(() => db.categories.toArray())
  const [amount, setAmount] = useState((tx.amount_cents / 100).toFixed(2))
  const [cat, setCat] = useState(tx.category_id)
  const [note, setNote] = useState(tx.note ?? '')
  const [date, setDate] = useState(toDateStr(new Date(tx.occurred_at)))

  if (!cats) return null

  async function save() {
    const cents = Math.round((parseFloat(amount) || 0) * 100)
    if (cents <= 0) return
    const c = cats.find((x) => x.id === Number(cat)) ?? cats[0]
    const changes = { amount_cents: cents, note: note.trim() }
    if (c) {
      changes.category_id = c.id
      changes.category_name = c.name
      changes.group = c.budget_group
    }
    if (date !== toDateStr(new Date(tx.occurred_at))) changes.occurred_at = stampFor(date)
    await db.transactions.update(tx.id, changes)
    onClose()
  }

  return (
    <div className="overlay">
      <div className="modal">
        <h3>{t('editRecord')}</h3>
        <input
          type="number"
          inputMode="decimal"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />=
        <CategorySelect t={t} cats={cats} value={cat} onChange={setCat} />
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        <input placeholder={t('note')} value={note} onChange={(e) => setNote(e.target.value)} />
        <div className="actions">
          <button className="small ghost" onClick={onClose}>{t('cancel')}</button>
          <button className="small" onClick={save}>{t('save')}</button>
        </div>
      </div>
    </div>
  )
}

/* ---------- Categories (add / edit / delete) ---------- */
function Categories({ t }) {
  const cats = useLiveQuery(() => db.categories.toArray())
  const [name, setName] = useState('')
  const [group, setGroup] = useState('needs')
  const [editing, setEditing] = useState(null)

  if (!cats) return null

  async function add() {
    if (!name.trim()) return
    await db.categories.add({ name: name.trim(), budget_group: group })
    setName('')
  }

  async function saveEdit() {
    const n = editing.name.trim()
    if (!n) return
    await db.categories.update(editing.id, { name: n, budget_group: editing.group })
    await db.transactions
      .where('category_id')
      .equals(editing.id)
      .modify({ category_name: n, group: editing.group })
    setEditing(null)
  }

  async function remove(c) {
    if (confirm(t('confirmDeleteCat'))) await db.categories.delete(c.id)
  }

  return (
    <div>
      <h2>{t('categories')}</h2>

      <div className="card">
        <label>{t('addCategory')}</label>
        <input
          placeholder={t('categoryName')}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <select value={group} onChange={(e) => setGroup(e.target.value)}>
          {GROUPS.map((g) => (
            <option key={g} value={g}>{t(g)}</option>
          ))}
        </select>
        <button onClick={add}>{t('add')}</button>
      </div>

      {GROUPS.map((g) => (
        <div key={g}>
          <h3>{t(g)}</h3>
          {cats.filter((c) => c.budget_group === g).map((c) =>
            editing?.id === c.id ? (
              <div className="card" key={c.id}>
                <input
                  value={editing.name}
                  onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                />
                <select
                  value={editing.group}
                  onChange={(e) => setEditing({ ...editing, group: e.target.value })}
                >
                  {GROUPS.map((x) => (
                    <option key={x} value={x}>{t(x)}</option>
                  ))}
                </select>
                <div className="actions">
                  <button className="small ghost" onClick={() => setEditing(null)}>{t('cancel')}</button>
                  <button className="small" onClick={saveEdit}>{t('save')}</button>
                </div>
              </div>
            ) : (
              <div className="card row" key={c.id}>
                <b>{c.name}</b>
                <div className="actions" style={{ margin: 0 }}>
                  <button
                    className="small ghost"
                    onClick={() => setEditing({ id: c.id, name: c.name, group: c.budget_group })}
                  >
                    {t('edit')}
                  </button>
                  <button className="small danger" onClick={() => remove(c)}>{t('delete')}</button>
                </div>
              </div>
            )
          )}
        </div>
      ))}
    </div>
  )
}

/* ---------- Summary popup on every visit ---------- */
function SummaryModal({ t, cfg, onClose }) {
  const s = useLiveQuery(async () => {
    const catMap = await loadCatMap()
    const todayStr = toDateStr(new Date())
    const [mStart, mEnd] = range('month', todayStr.slice(0, 7))
    const txs = await txsBetween(mStart, mEnd)
    const todayTxs = txs.filter((x) => toDateStr(new Date(x.occurred_at)) === todayStr)
    const byCat = {}
    for (const x of txs) {
      const n = nameOf(x, catMap)
      byCat[n] = (byCat[n] ?? 0) + x.amount_cents
    }
    const top = Object.entries(byCat).sort((a, b) => b[1] - a[1]).slice(0, 3)
    return {
      count: txs.length,
      today: sumByGroup(todayTxs, catMap).total,
      month: sumByGroup(txs, catMap),
      top,
    }
  })

  if (!s) return null

  return (
    <div className="overlay">
      <div className="modal">
        <h2>{t('hello')}, {cfg.name}!</h2>
        <div className="muted">{t('summaryTitle')}</div>

        {s.count === 0 ? (
          <p>{t('noSpendingYet')}</p>
        ) : (
          <>
            <div className="row"><span>{t('today')}</span><b>{rm(s.today)}</b></div>
            <div className="row"><span>{t('thisMonth')}</span><b>{rm(s.month.total)}</b></div>
            <hr />
            {GROUPS.map((g) => (
              <div className="row" key={g}>
                <span>{t(g)}</span>
                <span>{rm(s.month[g])}</span>
              </div>
            ))}
            <hr />
            <div className="muted">{t('topSpending')}</div>
            {s.top.map(([n, c]) => (
              <div className="row" key={n}>
                <span>{n}</span>
                <span>{rm(c)}</span>
              </div>
            ))}
          </>
        )}

        <div className="muted" style={{ marginTop: 12 }}>{t('recordedNote')}</div>
        <button onClick={onClose} style={{ marginTop: 12 }}>{t('continue')}</button>
      </div>
    </div>
  )
}