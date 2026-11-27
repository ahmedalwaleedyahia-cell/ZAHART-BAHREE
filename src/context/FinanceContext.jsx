import { createContext, useContext, useState, useEffect, useCallback } from 'react'
import {
  fetchSalaries,
  fetchExpenses,
  fetchFinanceSummary,
} from '../services/financeService.js'

const FinanceContext = createContext(null)
const CACHE_KEY = 'bahree_finance_cache_v1'
const CACHE_TTL_MS = 10 * 60 * 1000

function readFinanceCache() {
  try {
    const raw = sessionStorage.getItem(CACHE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (!parsed || Date.now() - parsed.ts > CACHE_TTL_MS) return null
    return parsed
  } catch {
    return null
  }
}

function writeFinanceCache(salaries, expenses, summary) {
  try {
    sessionStorage.setItem(
      CACHE_KEY,
      JSON.stringify({ ts: Date.now(), salaries, expenses, summary })
    )
  } catch { }
}

export function FinanceProvider({ children }) {
  const cached = readFinanceCache()

  const [salaries, setSalaries] = useState(cached?.salaries || [])
  const [expenses, setExpenses] = useState(cached?.expenses || [])
  const [summary, setSummary] = useState(
    cached?.summary || { totalSalaries: 0, totalExpenses: 0 }
  )
  const [loading, setLoading] = useState(!cached)

  const reload = useCallback(async ({ force = false } = {}) => {
    if (!force) {
      const existing = readFinanceCache()
      if (existing) {
        setSalaries(existing.salaries || [])
        setExpenses(existing.expenses || [])
        setSummary(existing.summary || { totalSalaries: 0, totalExpenses: 0 })
        setLoading(false)
        return
      }
    }

    setLoading(true)
    try {
      const [sRes, eRes, sumRes] = await Promise.all([
        fetchSalaries(),
        fetchExpenses(),
        fetchFinanceSummary(),
      ])

      const nextSalaries = !sRes.error ? sRes.data || [] : []
      const nextExpenses = !eRes.error ? eRes.data || [] : []
      const nextSummary = !sumRes.error
        ? {
          totalSalaries: Number(sumRes.totalSalaries || sumRes.total_salaries || 0),
          totalExpenses: Number(sumRes.totalExpenses || sumRes.total_expenses || 0),
        }
        : { totalSalaries: 0, totalExpenses: 0 }

      setSalaries(nextSalaries)
      setExpenses(nextExpenses)
      setSummary(nextSummary)
      writeFinanceCache(nextSalaries, nextExpenses, nextSummary)
    } catch (err) {
      console.error('[FinanceContext] load error:', err)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    reload({ force: false })
  }, [reload])

  const forceReload = useCallback(() => reload({ force: true }), [reload])

  return (
    <FinanceContext.Provider
      value={{ salaries, expenses, summary, loading, reload: forceReload }}
    >
      {children}
    </FinanceContext.Provider>
  )
}

export function useFinance() {
  const ctx = useContext(FinanceContext)
  if (!ctx) throw new Error('useFinance must be used inside FinanceProvider')
  return ctx
}