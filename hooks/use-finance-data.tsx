// hooks/use-finance-data.tsx
"use client"

import React, { createContext, useContext, useState, useEffect, useRef } from "react"
import { auth, db, isConfigured } from "@/lib/firebase"
import { appendAccount as appendSheetAccount, isSheetsConfigured } from "@/lib/sheet"
import {
  onAuthStateChanged,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updateProfile,
  signOut,
  GoogleAuthProvider,
  User
} from "firebase/auth"
import {
  collection,
  doc,
  setDoc,
  deleteDoc,
  getDocs,
  writeBatch,
  query,
  orderBy,
  limit,
  startAfter,
  getCountFromServer,
  type QueryDocumentSnapshot,
  type DocumentData
} from "firebase/firestore"
import {
  ACCOUNTS,
  GOALS,
  EXPENSES,
  SAVINGS_APPS,
  SAVINGS_PROVIDERS
} from "@/constants/finance"
import type { LiquidationSuggestion, SmartLiquidationPlan } from "@/lib/smart-liquidation"
import { buildLiquidationPlan } from "@/lib/smart-liquidation"

// ─── Interfaces ───────────────────────────────────────────────────────────────

export interface Account {
  id: string
  name: string
  type: string
  bank: string
  last4: string
  balance: number
  creditLimit?: number
  note?: string
}

export interface AccountTransaction {
  id: string
  accountId: string
  date: string
  type: "CREATED" | "MANUAL_ADJUSTMENT" | "CREDIT_LIMIT_UPDATE" | "DETAILS_UPDATE"
  oldBalance?: number
  newBalance: number
  amountChange: number
  reason?: string
  metadata?: string
}

export interface FundingSource {
  savingId: string   // "base_cash" | saving.id
  amount: number     // amount funded from this source
}

export interface Expense {
  id: string
  date: string
  category: string
  amount: number
  account: string
  note: string
  goalId?: string
  goalName?: string
  fundingSourceId?: string
  fundingSources?: FundingSource[]
  linkedIncomeId?: string
}

export interface SavingAllocation {
  id: string
  amount: number
}

export interface Goal {
  id: string
  name: string
  category: string
  target: number
  current: number
  savings_ids?: string[]
  savings_allocations?: SavingAllocation[]
  deadline?: string
  color: string
  isArchived?: boolean
}

export interface Saving {
  id: string
  name: string
  owner: string
  type: string
  app: string
  provider: string
  amount: number
  linkedGoals: string[]
  frequency?: string
  active?: boolean
  tenure_months?: number
  tenure_days?: number
  account_number?: string
  maturity_date?: string
  interest_rate?: number
  note?: string
}

export interface SavingTransaction {
  id: string
  savingId: string
  date: string
  type: "CREATED" | "EXPENSE_DEDUCTION" | "TRANSFERRED" | "MANUAL_ADJUSTMENT" | "SWAPPED_IN" | "SWAPPED_OUT" | "EXPENSE_REVERSED"
  amount: number
  balanceAfter: number
  metadata?: string
}

export interface DebtTransaction {
  id: string
  personName: string
  type: "lent" | "borrowed" | "lent_repayment" | "borrowed_repayment"
  amount: number
  date: string
  note: string
}

export interface PlanNote {
  id: string
  title: string
  content: string
  createdAt: string
  updatedAt: string
}

export interface Income {
  id: string
  source: string
  amount: number
  frequency: string
  date: string
  account: string
  note?: string
}

export interface SIPSchedule {
  id: string
  name: string
  automationType?: "expense" | "investment" | "income"
  expenseCategory?: string
  incomeSource?: string
  triggerDay?: number
  investmentType: string
  amount: number
  frequency: string
  startDate: string
  endDate?: string
  account: string
  app: string
  sipStatus: "active" | "paused" | "completed"
  totalInvested?: number
  linkedGoal?: string
  note?: string
  savingId?: string
  triggeredMonths?: string[] // Track which months SIP has been triggered (e.g., ["2026-05", "2026-06"])
}

export interface TriggerHistory {
  id: string
  date: string // ISO date when triggered
  month: string // "2026-05" format
  triggeredSIPs: Array<{
    sipId: string
    sipName: string
    amount: number
    savingId?: string
    savingName?: string
    expenseCategory?: string
    incomeSource?: string
    type: "expense" | "investment" | "income"
  }>
}

interface FinanceDataContextType {
  user: User | null
  loading: boolean
  isDemo: boolean
  accounts: Account[]
  expenses: Expense[]
  goals: Goal[]
  savings: Saving[]
  debts: DebtTransaction[]
  income: Income[]
  sips: SIPSchedule[]
  planNotes: PlanNote[]
  triggerHistory: TriggerHistory[]
  savingTransactions: SavingTransaction[]
  accountTransactions: AccountTransaction[]
  apps: { value: string; label: string }[]
  providers: { value: string; label: string }[]
  
  // Actions
  loginWithGoogle: () => Promise<void>
  loginWithEmail: (email: string, password: string) => Promise<void>
  registerWithEmail: (email: string, password: string, name: string) => Promise<void>
  logout: () => Promise<void>
  
  // Accounts CRUD
  addAccount: (acc: Omit<Account, "id">) => Promise<void>
  updateAccount: (id: string, acc: Partial<Account>, reason?: string) => Promise<void>
  deleteAccount: (id: string) => Promise<void>
  addAccountTransaction: (at: Omit<AccountTransaction, "id">) => Promise<void>
  
  // Expenses CRUD
  addExpense: (exp: Omit<Expense, "id">) => Promise<void>
  addExpenses: (exps: Omit<Expense, "id">[]) => Promise<void>
  updateExpense: (id: string, exp: Partial<Expense>) => Promise<void>
  deleteExpense: (id: string) => Promise<void>
  
  // Goals CRUD
  addGoal: (goal: Omit<Goal, "id">) => Promise<void>
  updateGoal: (id: string, goal: Partial<Goal>) => Promise<void>
  deleteGoal: (id: string) => Promise<void>
  
  // Savings CRUD
  addSaving: (sav: Omit<Saving, "id" | "linkedGoals"> & { linkedGoals?: string[] }) => Promise<void>
  updateSaving: (id: string, sav: Partial<Saving>) => Promise<void>
  deleteSaving: (id: string) => Promise<void>

  // Saving Transactions
  addSavingTransaction: (st: Omit<SavingTransaction, "id">) => Promise<void>
  executeSmartLiquidation: (suggestion: LiquidationSuggestion) => Promise<SmartLiquidationPlan | null>

  // Debts CRUD
  addDebtTransaction: (debt: Omit<DebtTransaction, "id">) => Promise<void>
  updateDebtTransaction: (id: string, debt: Partial<Omit<DebtTransaction, "id">>) => Promise<void>
  deleteDebtTransaction: (id: string) => Promise<void>

  // Income CRUD
  addIncome: (inc: Omit<Income, "id">) => Promise<void>
  updateIncome: (id: string, inc: Partial<Income>) => Promise<void>
  deleteIncome: (id: string) => Promise<void>

  // SIP CRUD
  addSIP: (sip: Omit<SIPSchedule, "id">) => Promise<void>
  updateSIP: (id: string, sip: Partial<SIPSchedule>) => Promise<void>
  deleteSIP: (id: string) => Promise<void>
  triggerMonthSIPs: () => Promise<{ triggered: number; skipped: number }>
  undoLastTrigger: () => Promise<boolean>

  // Plan Notes
  addPlanNote: (note: Omit<PlanNote, "id" | "createdAt" | "updatedAt">) => Promise<string>
  updatePlanNote: (id: string, note: Partial<PlanNote>) => Promise<void>
  deletePlanNote: (id: string) => Promise<void>
  
  // Custom Apps & Providers
  addApp: (name: string) => Promise<void>
  addProvider: (name: string) => Promise<void>

  // Incremental / Paginated Loading
  expensesTotalCount: number | null
  hasMoreExpenses: boolean
  isLoadingMoreExpenses: boolean
  ensureExpensesLoaded: (targetCount: number) => Promise<void>
  loadAllExpenses: () => Promise<void>
  incomeTotalCount: number | null
  hasMoreIncome: boolean
  isLoadingMoreIncome: boolean
  ensureIncomeLoaded: (targetCount: number) => Promise<void>
  loadAllIncome: () => Promise<void>
}

// ─── Default Mock Data Seeds (used only for offline/demo localStorage) ────────

const INITIAL_ACCOUNTS: Account[] = ACCOUNTS.map((acc, index) => ({
  id: `acc_${index + 1}`,
  name: acc.name,
  type: acc.type,
  bank: acc.name.split(" ")[0],
  last4: acc.last4,
  balance: acc.balance,
}))

const INITIAL_EXPENSES: Expense[] = [
  { id: "exp_1", date: "2026-05-30", category: "food_dining", amount: 420, account: "acc_1", note: "Swiggy Order" },
  { id: "exp_2", date: "2026-05-29", category: "shopping", amount: 649, account: "acc_2", note: "Netflix Subscription" },
  { id: "exp_3", date: "2026-05-25", category: "other", amount: 5000, account: "acc_3", note: "Zerodha SIP" },
  { id: "exp_4", date: "2026-05-24", category: "other", amount: 3000, account: "acc_1", note: "ATM Cash Withdrawal" },
  { id: "exp_5", date: "2026-05-20", category: "utilities", amount: 3800, account: "acc_1", note: "Electricity Bill" },
  { id: "exp_6", date: "2026-05-18", category: "groceries", amount: 1540, account: "acc_2", note: "Weekly Groceries" },
  { id: "exp_7", date: "2026-05-15", category: "entertainment", amount: 1200, account: "acc_1", note: "Movie Tickets" },
  { id: "exp_8", date: "2026-05-12", category: "transport", amount: 800, account: "acc_1", note: "Uber ride" },
  { id: "exp_9", date: "2026-05-08", category: "health", amount: 2500, account: "acc_2", note: "Pharmacy" },
  { id: "exp_10", date: "2026-05-05", category: "shopping", amount: 4500, account: "acc_1", note: "Clothes" },
  { id: "exp_11", date: "2026-04-28", category: "food_dining", amount: 950, account: "acc_2", note: "Dinner" },
  { id: "exp_12", date: "2026-04-22", category: "utilities", amount: 1500, account: "acc_1", note: "Phone Bill" },
  { id: "exp_13", date: "2026-04-18", category: "groceries", amount: 2200, account: "acc_1", note: "Supermarket" },
  { id: "exp_14", date: "2026-04-10", category: "other", amount: 500, account: "acc_3", note: "Misc" },
  { id: "exp_15", date: "2026-04-05", category: "transport", amount: 300, account: "acc_1", note: "Metro card recharge" },
  { id: "exp_16", date: "2026-03-25", category: "shopping", amount: 3200, account: "acc_2", note: "Shoes" },
  { id: "exp_17", date: "2026-03-20", category: "food_dining", amount: 1800, account: "acc_1", note: "Lunch with team" },
  { id: "exp_18", date: "2026-03-15", category: "health", amount: 1200, account: "acc_1", note: "Dentist" },
  { id: "exp_19", date: "2026-03-10", category: "utilities", amount: 2800, account: "acc_1", note: "Water & Gas" },
  { id: "exp_20", date: "2026-03-05", category: "entertainment", amount: 600, account: "acc_2", note: "Concert tickets" }
]

const INITIAL_GOALS: Goal[] = GOALS.map((g, index) => ({
  id: `goal_${index + 1}`,
  name: g.name,
  category: g.name.toLowerCase().includes("vacation") ? "vacation" : g.name.toLowerCase().includes("laptop") ? "gadget" : "emergency_fund",
  target: g.target,
  current: g.current,
  savings_ids: index === 0 ? ["sav_1", "sav_2"] : index === 1 ? ["sav_3"] : [],
  savings_allocations: index === 0 ? [
    { id: "sav_1", amount: 35000 },
    { id: "sav_2", amount: 33000 },
  ] : index === 1 ? [
    { id: "sav_3", amount: 22000 },
  ] : [],
  color: g.color,
}))

const INITIAL_SAVINGS: Saving[] = [
  { id: "sav_1", name: "Axis Small Cap Mutual Fund", owner: "John Doe", type: "mf", app: "groww", provider: "axis_small_cap", amount: 35000, linkedGoals: ["goal_1"], frequency: "Monthly", active: true },
  { id: "sav_2", name: "HDFC Tax Saver FD", owner: "John Doe", type: "fd", app: "hdfc_bank", provider: "hdfc_bank", amount: 33000, linkedGoals: ["goal_1"], frequency: "One-time", active: true },
  { id: "sav_3", name: "Zerodha PPF Account", owner: "John Doe", type: "ppf", app: "coin", provider: "sbi", amount: 22000, linkedGoals: ["goal_2"], frequency: "Monthly", active: true },
]

const INITIAL_DEBTS: DebtTransaction[] = [
  { id: "debt_1", personName: "Amit Sharma", type: "lent", amount: 12000, date: "2026-05-15", note: "Business loan for rent" },
  { id: "debt_2", personName: "Amit Sharma", type: "lent_repayment", amount: 4000, date: "2026-05-22", note: "First partial repayment" },
  { id: "debt_3", personName: "Pooja Hegde", type: "borrowed", amount: 5000, date: "2026-05-10", note: "Borrowed for shopping emergency" },
  { id: "debt_4", personName: "Pooja Hegde", type: "borrowed_repayment", amount: 2000, date: "2026-05-28", note: "Repaid partial cash" },
]

const INITIAL_INCOME: Income[] = [
  { id: "inc_1", source: "salary", amount: 80000, frequency: "monthly", date: "2026-05-01", account: "acc_1", note: "Monthly Salary" },
  { id: "inc_2", source: "freelance", amount: 15000, frequency: "monthly", date: "2026-05-15", account: "acc_2", note: "Freelance Project" },
  { id: "inc_3", source: "bonus", amount: 50000, frequency: "one-time", date: "2026-05-20", account: "acc_1", note: "Annual Bonus" },
]

const INITIAL_SIPS: SIPSchedule[] = [
  { id: "sip_1", name: "Axis Small Cap SIP", investmentType: "mf", amount: 5000, frequency: "monthly", startDate: "2026-01-01", account: "acc_2", app: "groww", sipStatus: "active", totalInvested: 25000, linkedGoal: "goal_1", note: "Equity investment for growth" },
  { id: "sip_2", name: "Zerodha Direct SIP", investmentType: "mf", amount: 10000, frequency: "monthly", startDate: "2026-02-01", account: "acc_1", app: "zerodha", sipStatus: "active", totalInvested: 40000, linkedGoal: "goal_3", note: "Large Cap Fund SIP" },
]

const INITIAL_PLAN_NOTES: PlanNote[] = []

const INITIAL_TRIGGER_HISTORY: TriggerHistory[] = []

const INITIAL_APPS = [...SAVINGS_APPS]
const INITIAL_PROVIDERS = [...SAVINGS_PROVIDERS]

// ─── Helpers ──────────────────────────────────────────────────────────────────

const normalizeGoal = (rawGoal: any): Goal => {
  const savings_ids: string[] = rawGoal.savings_ids || []
  const savings_allocations: SavingAllocation[] = rawGoal.savings_allocations || []
  const normalizedAllocations = savings_allocations.length > 0
    ? savings_allocations
    : savings_ids.map((id) => ({ id, amount: 0 }))
  return {
    ...rawGoal,
    savings_ids,
    savings_allocations: normalizedAllocations,
  }
}

const cleanUndefined = <T extends object>(obj: T): T => {
  const newObj = { ...obj }
  Object.keys(newObj).forEach((key) => {
    if (newObj[key as keyof T] === undefined) {
      delete newObj[key as keyof T]
    }
  })
  return newObj
}

const persistToSheet = async (createRow: () => Promise<unknown>) => {
  if (!isSheetsConfigured) return false
  try {
    await createRow()
    return true
  } catch (error) {
    console.error("Google Sheets sync failed:", error)
    return false
  }
}

// ─── React Context ────────────────────────────────────────────────────────────

const FinanceDataContext = createContext<FinanceDataContextType | undefined>(undefined)

export function FinanceDataProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState(true)
  const [isDemo, setIsDemo] = useState(true)
  
  // Data State
  const [accounts, setAccounts] = useState<Account[]>([])
  const [expenses, setExpenses] = useState<Expense[]>([])
  const [goals, setGoals] = useState<Goal[]>([])
  const [savings, setSavings] = useState<Saving[]>([])
  const [debts, setDebts] = useState<DebtTransaction[]>([])
  const [income, setIncome] = useState<Income[]>([])
  const [sips, setSIPs] = useState<SIPSchedule[]>([])
  const [planNotes, setPlanNotes] = useState<PlanNote[]>([])
  const [triggerHistory, setTriggerHistory] = useState<TriggerHistory[]>([])
  const [savingTransactions, setSavingTransactions] = useState<SavingTransaction[]>([])
  const [accountTransactions, setAccountTransactions] = useState<AccountTransaction[]>([])
  const [apps, setApps] = useState<{ value: string; label: string }[]>([])
  const [providers, setProviders] = useState<{ value: string; label: string }[]>([])

  const INITIAL_PAGE_FETCH = 20 // 4 pages of 5 entries
  const [expensesTotalCount, setExpensesTotalCount] = useState<number | null>(null)
  const [hasMoreExpenses, setHasMoreExpenses] = useState(false)
  const [isLoadingMoreExpenses, setIsLoadingMoreExpenses] = useState(false)
  const lastExpenseDocRef = useRef<QueryDocumentSnapshot<DocumentData> | null>(null)
  const loadingMoreExpensesRef = useRef(false)
  const loadedExpensesCountRef = useRef(0)

  const [incomeTotalCount, setIncomeTotalCount] = useState<number | null>(null)
  const [hasMoreIncome, setHasMoreIncome] = useState(false)
  const [isLoadingMoreIncome, setIsLoadingMoreIncome] = useState(false)
  const lastIncomeDocRef = useRef<QueryDocumentSnapshot<DocumentData> | null>(null)
  const loadingMoreIncomeRef = useRef(false)
  const loadedIncomeCountRef = useRef(0)

  // 1. Auth State & Data Loading
  useEffect(() => {
    if (!isConfigured) {
      setLoading(false)
      loadLocalStorageData()
      return
    }

    const unsubscribeAuth = onAuthStateChanged(auth, async (currentUser) => {
      setUser(currentUser)
      if (currentUser) {
        setIsDemo(false)
        await loadFirestoreData(currentUser.uid)
      } else {
        setIsDemo(true)
        loadLocalStorageData()
      }
      setLoading(false)
    })

    return () => unsubscribeAuth()
  }, [])

  // 2. Demo / Offline — load from localStorage
  const loadLocalStorageData = () => {
    const localAccounts = localStorage.getItem("finio_accounts")
    const localExpenses = localStorage.getItem("finio_expenses")
    const localGoals = localStorage.getItem("finio_goals")
    const localSavings = localStorage.getItem("finio_savings")
    const localDebts = localStorage.getItem("finio_debts")
    const localIncome = localStorage.getItem("finio_income")
    const localSIPs = localStorage.getItem("finio_sips")
    const localPlanNotes = localStorage.getItem("finio_plan_notes")
    const localTriggerHistory = localStorage.getItem("finio_trigger_history")
    const localSavingTransactions = localStorage.getItem("finio_saving_transactions")
    const localAccountTransactions = localStorage.getItem("finio_account_transactions")
    const localApps = localStorage.getItem("finio_apps")
    const localProviders = localStorage.getItem("finio_providers")

    if (localAccounts) setAccounts(JSON.parse(localAccounts))
    else {
      setAccounts(INITIAL_ACCOUNTS)
      localStorage.setItem("finio_accounts", JSON.stringify(INITIAL_ACCOUNTS))
    }

    if (localExpenses) setExpenses(JSON.parse(localExpenses))
    else {
      setExpenses(INITIAL_EXPENSES)
      localStorage.setItem("finio_expenses", JSON.stringify(INITIAL_EXPENSES))
    }

    if (localGoals) setGoals(JSON.parse(localGoals).map(normalizeGoal))
    else {
      setGoals(INITIAL_GOALS)
      localStorage.setItem("finio_goals", JSON.stringify(INITIAL_GOALS))
    }

    if (localSavings) setSavings(JSON.parse(localSavings))
    else {
      setSavings(INITIAL_SAVINGS)
      localStorage.setItem("finio_savings", JSON.stringify(INITIAL_SAVINGS))
    }

    if (localDebts) setDebts(JSON.parse(localDebts))
    else {
      setDebts(INITIAL_DEBTS)
      localStorage.setItem("finio_debts", JSON.stringify(INITIAL_DEBTS))
    }

    if (localIncome) setIncome(JSON.parse(localIncome))
    else {
      setIncome(INITIAL_INCOME)
      localStorage.setItem("finio_income", JSON.stringify(INITIAL_INCOME))
    }

    if (localSIPs) setSIPs(JSON.parse(localSIPs))
    else {
      setSIPs(INITIAL_SIPS)
      localStorage.setItem("finio_sips", JSON.stringify(INITIAL_SIPS))
    }

    if (localPlanNotes) setPlanNotes(JSON.parse(localPlanNotes))
    else {
      setPlanNotes(INITIAL_PLAN_NOTES)
      localStorage.setItem("finio_plan_notes", JSON.stringify(INITIAL_PLAN_NOTES))
    }

    if (localTriggerHistory) setTriggerHistory(JSON.parse(localTriggerHistory))
    else {
      setTriggerHistory(INITIAL_TRIGGER_HISTORY)
      localStorage.setItem("finio_trigger_history", JSON.stringify(INITIAL_TRIGGER_HISTORY))
    }

    if (localSavingTransactions) setSavingTransactions(JSON.parse(localSavingTransactions))
    else {
      setSavingTransactions([])
      localStorage.setItem("finio_saving_transactions", JSON.stringify([]))
    }

    if (localAccountTransactions) {
      setAccountTransactions(JSON.parse(localAccountTransactions))
    } else {
      const seedTransactions: AccountTransaction[] = INITIAL_ACCOUNTS.map((acc, index) => ({
        id: `at_init_${index + 1}`,
        accountId: acc.id,
        date: new Date(Date.now() - (index + 1) * 7 * 24 * 60 * 60 * 1000).toISOString(),
        type: "CREATED",
        oldBalance: 0,
        newBalance: acc.balance,
        amountChange: acc.balance,
        reason: "Initial account opening balance",
      }))
      setAccountTransactions(seedTransactions)
      localStorage.setItem("finio_account_transactions", JSON.stringify(seedTransactions))
    }

    if (localApps) setApps(JSON.parse(localApps))
    else {
      setApps(INITIAL_APPS)
      localStorage.setItem("finio_apps", JSON.stringify(INITIAL_APPS))
    }

    if (localProviders) setProviders(JSON.parse(localProviders))
    else {
      setProviders(INITIAL_PROVIDERS)
      localStorage.setItem("finio_providers", JSON.stringify(INITIAL_PROVIDERS))
    }
  }

  // 3. Cloud — initial fetch from Firestore (with paginated initial load for large collections)
  const loadFirestoreData = async (uid: string) => {
    try {
      const fetchCol = async <T,>(path: string, normalize?: (raw: any) => T): Promise<T[]> => {
        const segments = path.split("/")
        const snap = await getDocs(collection(db, segments[0], ...segments.slice(1)))
        const list: T[] = []
        snap.forEach((d) => list.push(
          normalize
            ? normalize({ id: d.id, ...d.data() })
            : ({ id: d.id, ...d.data() } as T)
        ))
        return list
      }

      const fetchPaginatedInitial = async <T extends { id: string }>(
        colName: string,
        setter: React.Dispatch<React.SetStateAction<T[]>>,
        setTotalCount: React.Dispatch<React.SetStateAction<number | null>>,
        setHasMore: React.Dispatch<React.SetStateAction<boolean>>,
        lastDocRef: React.MutableRefObject<QueryDocumentSnapshot<DocumentData> | null>,
        loadedCountRef: React.MutableRefObject<number>
      ) => {
        const colRef = collection(db, "users", uid, colName)
        const [snap, countSnap] = await Promise.all([
          getDocs(query(colRef, orderBy("date", "desc"), limit(INITIAL_PAGE_FETCH))),
          getCountFromServer(colRef).catch(() => null),
        ])
        const list: T[] = []
        snap.forEach((d: QueryDocumentSnapshot<DocumentData>) => list.push({ id: d.id, ...d.data() } as T))
        setter(list)
        lastDocRef.current = snap.docs[snap.docs.length - 1] ?? null
        loadedCountRef.current = list.length
        const total = countSnap ? countSnap.data().count : null
        setTotalCount(total)
        setHasMore(total !== null ? list.length < total : snap.docs.length === INITIAL_PAGE_FETCH)
      }

      const collections = [
        { path: `users/${uid}/accounts`, setter: setAccounts },
        { path: `users/${uid}/goals`, setter: setGoals, normalize: normalizeGoal },
        { path: `users/${uid}/savings`, setter: setSavings },
        { path: `users/${uid}/debts`, setter: setDebts },
        { path: `users/${uid}/sips`, setter: setSIPs },
        { path: `users/${uid}/planNotes`, setter: setPlanNotes },
        { path: `users/${uid}/apps`, setter: setApps },
        { path: `users/${uid}/providers`, setter: setProviders },
        { path: `users/${uid}/saving_transactions`, setter: setSavingTransactions },
        { path: `users/${uid}/account_transactions`, setter: setAccountTransactions },
      ]

      await Promise.all([
        ...collections.map(async ({ path, setter, normalize }) => {
          const data = await fetchCol(path, normalize)
          setter(data as any)
        }),
        fetchPaginatedInitial<Expense>(
          "expenses",
          setExpenses,
          setExpensesTotalCount,
          setHasMoreExpenses,
          lastExpenseDocRef,
          loadedExpensesCountRef
        ),
        fetchPaginatedInitial<Income>(
          "income",
          setIncome,
          setIncomeTotalCount,
          setHasMoreIncome,
          lastIncomeDocRef,
          loadedIncomeCountRef
        ),
      ])
    } catch (error) {
      console.error("Failed to load Firestore data, falling back to demo mode:", error)
      setIsDemo(true)
      loadLocalStorageData()
    }
  }

  const fetchMoreFromCol = async <T extends { id: string }>(options: {
    colName: string
    targetCount: number | null // null = load all remaining
    hasMore: boolean
    totalCount: number | null
    setter: React.Dispatch<React.SetStateAction<T[]>>
    setHasMore: React.Dispatch<React.SetStateAction<boolean>>
    setIsLoading: React.Dispatch<React.SetStateAction<boolean>>
    lastDocRef: React.MutableRefObject<QueryDocumentSnapshot<DocumentData> | null>
    loadingRef: React.MutableRefObject<boolean>
    loadedCountRef: React.MutableRefObject<number>
  }) => {
    const {
      colName,
      targetCount,
      hasMore,
      totalCount,
      setter,
      setHasMore,
      setIsLoading,
      lastDocRef,
      loadingRef,
      loadedCountRef,
    } = options

    if (isDemo || !user || !hasMore || loadingRef.current || !lastDocRef.current) return
    if (targetCount !== null && loadedCountRef.current >= targetCount) return

    loadingRef.current = true
    setIsLoading(true)
    try {
      const colRef = collection(db, "users", user.uid, colName)
      const batchSize = targetCount === null
        ? null
        : Math.max(INITIAL_PAGE_FETCH, targetCount - loadedCountRef.current)

      const q = batchSize !== null
        ? query(colRef, orderBy("date", "desc"), startAfter(lastDocRef.current), limit(batchSize))
        : query(colRef, orderBy("date", "desc"), startAfter(lastDocRef.current))

      const snap = await getDocs(q)
      const fetched: T[] = []
      snap.forEach((d: QueryDocumentSnapshot<DocumentData>) => fetched.push({ id: d.id, ...d.data() } as T))

      if (fetched.length > 0) {
        setter((prev) => {
          const existingIds = new Set(prev.map((item) => item.id))
          const uniqueNew = fetched.filter((item) => !existingIds.has(item.id))
          return [...prev, ...uniqueNew]
        })
        lastDocRef.current = snap.docs[snap.docs.length - 1] ?? lastDocRef.current
        loadedCountRef.current += fetched.length
      }

      if (batchSize === null) {
        setHasMore(false)
      } else {
        setHasMore(
          totalCount !== null
            ? loadedCountRef.current < totalCount && snap.docs.length === batchSize
            : snap.docs.length === batchSize
        )
      }
    } catch (error) {
      console.error(`Failed to load more ${colName}:`, error)
    } finally {
      loadingRef.current = false
      setIsLoading(false)
    }
  }

  const ensureExpensesLoaded = async (targetCount: number) => {
    await fetchMoreFromCol<Expense>({
      colName: "expenses",
      targetCount,
      hasMore: hasMoreExpenses,
      totalCount: expensesTotalCount,
      setter: setExpenses,
      setHasMore: setHasMoreExpenses,
      setIsLoading: setIsLoadingMoreExpenses,
      lastDocRef: lastExpenseDocRef,
      loadingRef: loadingMoreExpensesRef,
      loadedCountRef: loadedExpensesCountRef,
    })
  }

  const loadAllExpenses = async () => {
    await fetchMoreFromCol<Expense>({
      colName: "expenses",
      targetCount: null,
      hasMore: hasMoreExpenses,
      totalCount: expensesTotalCount,
      setter: setExpenses,
      setHasMore: setHasMoreExpenses,
      setIsLoading: setIsLoadingMoreExpenses,
      lastDocRef: lastExpenseDocRef,
      loadingRef: loadingMoreExpensesRef,
      loadedCountRef: loadedExpensesCountRef,
    })
  }

  const ensureIncomeLoaded = async (targetCount: number) => {
    await fetchMoreFromCol<Income>({
      colName: "income",
      targetCount,
      hasMore: hasMoreIncome,
      totalCount: incomeTotalCount,
      setter: setIncome,
      setHasMore: setHasMoreIncome,
      setIsLoading: setIsLoadingMoreIncome,
      lastDocRef: lastIncomeDocRef,
      loadingRef: loadingMoreIncomeRef,
      loadedCountRef: loadedIncomeCountRef,
    })
  }

  const loadAllIncome = async () => {
    await fetchMoreFromCol<Income>({
      colName: "income",
      targetCount: null,
      hasMore: hasMoreIncome,
      totalCount: incomeTotalCount,
      setter: setIncome,
      setHasMore: setHasMoreIncome,
      setIsLoading: setIsLoadingMoreIncome,
      lastDocRef: lastIncomeDocRef,
      loadingRef: loadingMoreIncomeRef,
      loadedCountRef: loadedIncomeCountRef,
    })
  }

  // 4. Authentication Action Handlers
  const loginWithGoogle = async () => {
    if (!isConfigured) return
    const provider = new GoogleAuthProvider()
    try {
      await signInWithPopup(auth, provider)
    } catch (e) {
      console.error("Google Sign-In failed:", e)
      throw e
    }
  }

  const loginWithEmail = async (email: string, password: string) => {
    // If we're not configured, OR if someone specifically requested the demo user
    if (!isConfigured || email === "demo@finio.io") {
      // Mock log in locally
      setUser({
        displayName: "Demo User",
        email: email,
        uid: "demo_uid",
        photoURL: ""
      } as any)
      // Note: when demo@finio.io is used, we intentionally set isDemo=true
      // so it only writes to localStorage even if Firebase is configured.
      setIsDemo(true)
      return
    }
    try {
      await signInWithEmailAndPassword(auth, email, password)
    } catch (e) {
      console.error("Email Login failed:", e)
      throw e
    }
  }

  const registerWithEmail = async (email: string, password: string, name: string) => {
    if (!isConfigured) {
      // Mock register locally
      setUser({
        displayName: name,
        email: email,
        uid: "demo_uid",
        photoURL: ""
      } as any)
      setIsDemo(false)
      return
    }
    try {
      const credentials = await createUserWithEmailAndPassword(auth, email, password)
      if (credentials.user) {
        await updateProfile(credentials.user, { displayName: name })
        setUser({ ...credentials.user, displayName: name })
      }
    } catch (e) {
      console.error("Email Registration failed:", e)
      throw e
    }
  }

  const logout = async () => {
    if (!isConfigured) {
      setUser(null)
      setIsDemo(true)
      loadLocalStorageData()
      return
    }
    try {
      await signOut(auth)
    } catch (e) {
      console.error("Logout failed:", e)
    }
  }

  // ─── CRUD Actions ───────────────────────────────────────────────────────────
  // Pattern: always update React state immediately, then persist to
  //          localStorage (demo) or Firestore (cloud).

  // Account Transactions
  const addAccountTransaction = async (at: Omit<AccountTransaction, "id">) => {
    const id = `at_${crypto.randomUUID().split("-")[0]}`
    const newAt = { id, ...at }
    const updated = [...accountTransactions, newAt]
    setAccountTransactions(updated)
    if (isDemo || !user) {
      localStorage.setItem("finio_account_transactions", JSON.stringify(updated))
    } else {
      await setDoc(doc(db, "users", user.uid, "account_transactions", id), cleanUndefined(newAt))
    }
  }

  // Accounts
  const addAccount = async (acc: Omit<Account, "id">) => {
    const id = `acc_${crypto.randomUUID().split("-")[0]}`
    const newAcc = { id, ...acc }
    const updated = [...accounts, newAcc]
    setAccounts(updated)

    if (isDemo || !user) {
      localStorage.setItem("finio_accounts", JSON.stringify(updated))
    } else {
      try {
        await setDoc(doc(db, "users", user.uid, "accounts", id), cleanUndefined(newAcc))
      } catch (error) {
        console.error("Firestore account save failed:", error)

        const sheetPersisted = await persistToSheet(() =>
          appendSheetAccount({
            name: newAcc.name,
            type: newAcc.type,
            bank: newAcc.bank,
            last4: newAcc.last4,
            balance: newAcc.balance,
            credit_limit: newAcc.creditLimit ?? 0,
            is_active: true,
            note: newAcc.note || "",
          })
        )

        if (!sheetPersisted) {
          localStorage.setItem("finio_accounts", JSON.stringify(updated))
        }
      }
    }

    await addAccountTransaction({
      accountId: id,
      date: new Date().toISOString(),
      type: "CREATED",
      oldBalance: 0,
      newBalance: newAcc.balance,
      amountChange: newAcc.balance,
      reason: newAcc.note ? `Account created: ${newAcc.note}` : "Account opened with initial balance",
    })
  }

  const updateAccount = async (id: string, acc: Partial<Account>, reason?: string) => {
    const oldAcc = accounts.find((a) => a.id === id)
    const updated = accounts.map((a) => (a.id === id ? { ...a, ...acc } : a))
    setAccounts(updated)
    if (isDemo || !user) {
      localStorage.setItem("finio_accounts", JSON.stringify(updated))
    } else {
      await setDoc(doc(db, "users", user.uid, "accounts", id), cleanUndefined(acc), { merge: true })
    }

    if (oldAcc) {
      const balanceChanged = acc.balance !== undefined && acc.balance !== oldAcc.balance
      const limitChanged = acc.creditLimit !== undefined && acc.creditLimit !== oldAcc.creditLimit
      const nameChanged = acc.name !== undefined && acc.name !== oldAcc.name

      if (balanceChanged) {
        const diff = (acc.balance ?? 0) - oldAcc.balance
        await addAccountTransaction({
          accountId: id,
          date: new Date().toISOString(),
          type: "MANUAL_ADJUSTMENT",
          oldBalance: oldAcc.balance,
          newBalance: acc.balance ?? 0,
          amountChange: diff,
          reason: reason || (diff > 0 ? `Balance updated (+₹${Math.abs(diff).toLocaleString("en-IN")})` : `Balance updated (-₹${Math.abs(diff).toLocaleString("en-IN")})`),
          metadata: JSON.stringify({
            oldBalance: oldAcc.balance,
            newBalance: acc.balance,
            diff,
          }),
        })
      } else if (limitChanged) {
        await addAccountTransaction({
          accountId: id,
          date: new Date().toISOString(),
          type: "CREDIT_LIMIT_UPDATE",
          oldBalance: oldAcc.balance,
          newBalance: acc.balance ?? oldAcc.balance,
          amountChange: (acc.creditLimit ?? 0) - (oldAcc.creditLimit ?? 0),
          reason: reason || `Credit limit updated to ₹${(acc.creditLimit ?? 0).toLocaleString("en-IN")}`,
        })
      } else if (nameChanged) {
        await addAccountTransaction({
          accountId: id,
          date: new Date().toISOString(),
          type: "DETAILS_UPDATE",
          oldBalance: oldAcc.balance,
          newBalance: oldAcc.balance,
          amountChange: 0,
          reason: reason || `Account details updated`,
        })
      }
    }
  }

  const deleteAccount = async (id: string) => {
    const updated = accounts.filter((a) => a.id !== id)
    setAccounts(updated)
    const updatedTxs = accountTransactions.filter((at) => at.accountId !== id)
    setAccountTransactions(updatedTxs)
    if (isDemo || !user) {
      localStorage.setItem("finio_accounts", JSON.stringify(updated))
      localStorage.setItem("finio_account_transactions", JSON.stringify(updatedTxs))
    } else {
      await deleteDoc(doc(db, "users", user.uid, "accounts", id))
    }
  }

  // Expenses
  const validateExpenseFunding = (exp: Expense, previousExp?: Expense) => {
    if (!exp.goalId) return
    const priorBySaving = new Map<string, number>()
    if (previousExp?.goalId) {
      for (const src of getExpenseFundingSources(previousExp)) {
        if (src.savingId !== "base_cash") {
          priorBySaving.set(src.savingId, (priorBySaving.get(src.savingId) || 0) + src.amount)
        }
      }
    }
    for (const src of getExpenseFundingSources(exp)) {
      if (src.savingId === "base_cash") continue
      const saving = savings.find((s) => s.id === src.savingId)
      if (!saving) continue
      const available = saving.amount + (priorBySaving.get(src.savingId) || 0)
      if (src.amount > available + 0.01) {
        throw new Error(
          `Insufficient balance in "${saving.name}" (available: ₹${available.toLocaleString("en-IN")}, requested: ₹${src.amount.toLocaleString("en-IN")}).`
        )
      }
    }
  }

  const addExpense = async (exp: Omit<Expense, "id">) => {
    const id = `exp_${crypto.randomUUID().split("-")[0]}`
    const newExp = { id, ...exp }
    validateExpenseFunding(newExp)

    setExpenses(prev => {
      const updated = [...prev, newExp]
      if (isDemo || !user) {
        localStorage.setItem("finio_expenses", JSON.stringify(updated))
      }
      return updated
    })

    if (!isDemo && user) {
      await setDoc(doc(db, "users", user.uid, "expenses", id), cleanUndefined(newExp))
      setExpensesTotalCount((c) => (c !== null ? c + 1 : null))
      loadedExpensesCountRef.current += 1
    }

    // Adjust linked goal or saving if present
    if (exp.goalId) {
      await applyExpenseFunding(newExp, id)
    }
  }

  const addExpenses = async (exps: Omit<Expense, "id">[]) => {
    if (exps.length === 0) return;

    const newExps = exps.map(exp => ({
      id: `exp_${crypto.randomUUID().split("-")[0]}`,
      ...exp
    }));

    const updated = [...expenses, ...newExps];
    setExpenses(updated);

    if (isDemo || !user) {
      localStorage.setItem("finio_expenses", JSON.stringify(updated));
    } else {
      const batch = writeBatch(db);
      newExps.forEach(exp => {
        const docRef = doc(db, "users", user.uid, "expenses", exp.id);
        batch.set(docRef, cleanUndefined(exp));
      });
      await batch.commit();
      setExpensesTotalCount((c) => (c !== null ? c + newExps.length : null));
      loadedExpensesCountRef.current += newExps.length;
    }

    // Adjust linked goals or savings using a map to prevent stale state bugs
    const accumulatedSavingDeductions = new Map<string, number>();
    const accumulatedGoalDeductions = new Map<string, number>();

    for (const exp of newExps) {
      if (exp.goalId) {
        const sources = getExpenseFundingSources(exp);
        for (const src of sources) {
          if (src.savingId !== "base_cash") {
            accumulatedSavingDeductions.set(
              src.savingId,
              (accumulatedSavingDeductions.get(src.savingId) || 0) + src.amount
            );
          } else {
            accumulatedGoalDeductions.set(
              exp.goalId,
              (accumulatedGoalDeductions.get(exp.goalId) || 0) + src.amount
            );
          }
        }
      }
    }

    for (const [savingId, totalDeduction] of accumulatedSavingDeductions.entries()) {
      const saving = savings.find((s) => s.id === savingId);
      if (saving) {
        const newAmount = Math.max(0, saving.amount - totalDeduction);
        await updateSaving(saving.id, { amount: newAmount });
        await addSavingTransaction({
          savingId: saving.id,
          date: new Date().toISOString(),
          type: "EXPENSE_DEDUCTION",
          amount: totalDeduction,
          balanceAfter: newAmount,
          metadata: JSON.stringify({ note: "Bulk expense deduction" }),
        });
      }
    }

    for (const [goalId, totalDeduction] of accumulatedGoalDeductions.entries()) {
      const goal = goals.find((g) => g.id === goalId);
      if (goal) {
        await updateGoal(goal.id, { current: Math.max(0, (goal.current || 0) - totalDeduction) });
      }
    }
  }

  const getExpenseFundingSources = (exp: Expense): FundingSource[] => {
    if (!exp.goalId) return []
    if (exp.fundingSources && exp.fundingSources.length > 0) {
      return exp.fundingSources
    }
    return [{ savingId: exp.fundingSourceId || "base_cash", amount: exp.amount }]
  }

  const restoreExpenseFunding = async (exp: Expense) => {
    if (!exp.goalId) return

    for (const src of getExpenseFundingSources(exp)) {
      if (src.savingId !== "base_cash") {
        const saving = savings.find((s) => s.id === src.savingId)
        if (saving) {
          const newAmount = saving.amount + src.amount
          await updateSaving(saving.id, { amount: newAmount })
          await addSavingTransaction({
            savingId: saving.id,
            date: new Date().toISOString(),
            type: "EXPENSE_REVERSED",
            amount: src.amount,
            balanceAfter: newAmount,
            metadata: JSON.stringify({ expenseId: exp.id, goalId: exp.goalId, reason: "expense_update" }),
          })
        }
      } else {
        const goal = goals.find((g) => g.id === exp.goalId)
        if (goal) {
          await updateGoal(goal.id, { current: (goal.current || 0) + src.amount })
        }
      }
    }
  }

  const applyExpenseFunding = async (exp: Expense, expenseId: string) => {
    if (!exp.goalId) return

    for (const src of getExpenseFundingSources(exp)) {
      if (src.savingId !== "base_cash") {
        const saving = savings.find((s) => s.id === src.savingId)
        if (saving) {
          const newAmount = Math.max(0, saving.amount - src.amount)
          await updateSaving(saving.id, { amount: newAmount })
          await addSavingTransaction({
            savingId: saving.id,
            date: new Date().toISOString(),
            type: "EXPENSE_DEDUCTION",
            amount: src.amount,
            balanceAfter: newAmount,
            metadata: JSON.stringify({ expenseId, goalId: exp.goalId }),
          })
        }
      } else {
        const goal = goals.find((g) => g.id === exp.goalId)
        if (goal) {
          await updateGoal(goal.id, { current: Math.max(0, (goal.current || 0) - src.amount) })
        }
      }
    }
  }

  const updateExpense = async (id: string, exp: Partial<Expense>) => {
    const oldExp = expenses.find((e) => e.id === id)
    if (oldExp) {
      const mergedCheck: Expense = { ...oldExp, ...exp }
      validateExpenseFunding(mergedCheck, oldExp)
    }
    const updated = expenses.map((e) => (e.id === id ? { ...e, ...exp } : e))
    setExpenses(updated)
    if (isDemo || !user) {
      localStorage.setItem("finio_expenses", JSON.stringify(updated))
    } else {
      await setDoc(doc(db, "users", user.uid, "expenses", id), cleanUndefined(exp), { merge: true })
    }

    if (oldExp) {
      const merged: Expense = { ...oldExp, ...exp }
      const fundingChanged =
        (exp.fundingSourceId !== undefined && exp.fundingSourceId !== oldExp.fundingSourceId) ||
        (exp.fundingSources !== undefined &&
          JSON.stringify(exp.fundingSources) !== JSON.stringify(oldExp.fundingSources))
      const goalChanged = exp.goalId !== undefined && exp.goalId !== oldExp.goalId
      const amountChanged = exp.amount !== undefined && exp.amount !== oldExp.amount

      if (fundingChanged || goalChanged || amountChanged) {
        await restoreExpenseFunding(oldExp)
        await applyExpenseFunding(merged, id)
      }
    }
  }

  const deleteExpense = async (id: string) => {
    const exp = expenses.find((e) => e.id === id)
    const updated = expenses.filter((e) => e.id !== id)
    setExpenses(updated)
    if (isDemo || !user) {
      localStorage.setItem("finio_expenses", JSON.stringify(updated))
    } else {
      await deleteDoc(doc(db, "users", user.uid, "expenses", id))
      setExpensesTotalCount((c) => (c !== null ? Math.max(0, c - 1) : null))
      loadedExpensesCountRef.current = Math.max(0, loadedExpensesCountRef.current - 1)
    }

    // Restore goal budget or saving if expense was linked
    if (exp && exp.goalId) {
      await restoreExpenseFunding(exp)
    }
  }

  // Goals
  const addGoal = async (goal: Omit<Goal, "id">) => {
    const id = `goal_${crypto.randomUUID().split("-")[0]}`
    const newGoal = {
      id,
      savings_ids: goal.savings_ids || [],
      savings_allocations: goal.savings_allocations || [],
      ...goal,
    }
    const updated = [...goals, newGoal]
    setGoals(updated)
    if (isDemo || !user) {
      localStorage.setItem("finio_goals", JSON.stringify(updated))
    } else {
      await setDoc(doc(db, "users", user.uid, "goals", id), cleanUndefined(newGoal))
    }
  }

  const updateGoal = async (id: string, goal: Partial<Goal>) => {
    setGoals(prev => {
      const updated = prev.map((g) => (g.id === id ? { ...g, ...goal } : g))
      if (isDemo || !user) {
        localStorage.setItem("finio_goals", JSON.stringify(updated))
      }
      return updated
    })
    if (!isDemo && user) {
      await setDoc(doc(db, "users", user.uid, "goals", id), cleanUndefined(goal), { merge: true })
    }
  }

  const deleteGoal = async (id: string) => {
    const updated = goals.filter((g) => g.id !== id)
    setGoals(updated)
    if (isDemo || !user) {
      localStorage.setItem("finio_goals", JSON.stringify(updated))
    } else {
      await deleteDoc(doc(db, "users", user.uid, "goals", id))
    }
  }

  // Savings
  const addSaving = async (sav: Omit<Saving, "id" | "linkedGoals"> & { linkedGoals?: string[] }) => {
    const id = `sav_${crypto.randomUUID().split("-")[0]}`
    const newSav = { id, linkedGoals: [], active: true, ...sav }
    const updated = [...savings, newSav]
    setSavings(updated)
    if (isDemo || !user) {
      localStorage.setItem("finio_savings", JSON.stringify(updated))
    } else {
      await setDoc(doc(db, "users", user.uid, "savings", id), cleanUndefined(newSav))
    }
    
    await addSavingTransaction({
      savingId: id,
      date: new Date().toISOString(),
      type: "CREATED",
      amount: newSav.amount,
      balanceAfter: newSav.amount,
      metadata: "Initial Creation",
    })
  }

  const updateSaving = async (id: string, sav: Partial<Saving>) => {
    // Capture old state directly from current render closure.
    // It's safe to do this here because updateSaving isn't called multiple times
    // in rapid parallel loops on the SAME record where the old amount matters in relation to self,
    // and if it is, the caller provides the full updated state.
    const oldSav = savings.find((s) => s.id === id)

    setSavings(prev => {
      const updated = prev.map((s) => (s.id === id ? { ...s, ...sav } : s))
      if (isDemo || !user) {
        localStorage.setItem("finio_savings", JSON.stringify(updated))
      }
      return updated
    })

    if (!isDemo && user) {
      await setDoc(doc(db, "users", user.uid, "savings", id), cleanUndefined(sav), { merge: true })
    }
    
    if (oldSav && sav.amount !== undefined && sav.amount !== oldSav.amount) {
      const diff = sav.amount - oldSav.amount
      await addSavingTransaction({
        savingId: id,
        date: new Date().toISOString(),
        type: "MANUAL_ADJUSTMENT",
        amount: Math.abs(diff),
        balanceAfter: sav.amount,
        metadata: diff > 0 ? "Increased manually" : "Decreased manually",
      })
    }

    if (oldSav && sav.linkedGoals !== undefined) {
      const oldGoals = new Set(oldSav.linkedGoals ?? [])
      const newGoals = new Set(sav.linkedGoals ?? [])
      for (const gid of oldGoals) {
        if (!newGoals.has(gid)) {
          await addSavingTransaction({
            savingId: id,
            date: new Date().toISOString(),
            type: "TRANSFERRED",
            amount: 0,
            balanceAfter: sav.amount ?? oldSav.amount,
            metadata: JSON.stringify({ direction: "out", fromGoalId: gid }),
          })
        }
      }
      for (const gid of newGoals) {
        if (!oldGoals.has(gid)) {
          await addSavingTransaction({
            savingId: id,
            date: new Date().toISOString(),
            type: "TRANSFERRED",
            amount: 0,
            balanceAfter: sav.amount ?? oldSav.amount,
            metadata: JSON.stringify({ direction: "in", toGoalId: gid }),
          })
        }
      }
    }
  }

  const deleteSaving = async (id: string) => {
    const updated = savings.filter((s) => s.id !== id)
    setSavings(updated)
    if (isDemo || !user) {
      localStorage.setItem("finio_savings", JSON.stringify(updated))
    } else {
      await deleteDoc(doc(db, "users", user.uid, "savings", id))
    }
  }

  const addSavingTransaction = async (st: Omit<SavingTransaction, "id">) => {
    const id = `st_${crypto.randomUUID().split("-")[0]}`
    const newSt = { id, ...st }

    setSavingTransactions(prev => {
      const updated = [...prev, newSt]
      if (isDemo || !user) {
        localStorage.setItem("finio_saving_transactions", JSON.stringify(updated))
      }
      return updated
    })

    if (!isDemo && user) {
      await setDoc(doc(db, "users", user.uid, "saving_transactions", id), cleanUndefined(newSt))
    }
  }

  const executeSmartLiquidation = async (suggestion: LiquidationSuggestion): Promise<SmartLiquidationPlan | null> => {
    const plan = buildLiquidationPlan(suggestion, suggestion.requestGoalId)
    if (!plan || !suggestion.primary) return null

    if (suggestion.primary.goalId && suggestion.primary.goalId !== suggestion.requestGoalId) {
      const sourceGoalId = suggestion.primary.goalId
      const primaryNewGoals = [...new Set([...(suggestion.primary.saving.linkedGoals ?? []).filter(id => id !== sourceGoalId), suggestion.requestGoalId])]
      await updateSaving(suggestion.primary.saving.id, { linkedGoals: primaryNewGoals })
    }

    if (suggestion.swap && suggestion.primary.goalId !== suggestion.requestGoalId) {
      const { highYieldSaving } = suggestion.swap
      const sourceGoalId = suggestion.primary.goalId
      const highYieldNewGoals = [...new Set([...(highYieldSaving.linkedGoals ?? []).filter(id => id !== suggestion.requestGoalId), sourceGoalId])]

      await updateSaving(highYieldSaving.id, { linkedGoals: highYieldNewGoals })
      await addSavingTransaction({
        savingId: highYieldSaving.id,
        date: new Date().toISOString(),
        type: "SWAPPED_OUT",
        amount: plan.amount,
        balanceAfter: highYieldSaving.amount,
        metadata: JSON.stringify({
          fromGoalId: suggestion.requestGoalId,
          toGoalId: sourceGoalId,
          pairedSavingId: suggestion.primary.saving.id,
        }),
      })
      await addSavingTransaction({
        savingId: suggestion.primary.saving.id,
        date: new Date().toISOString(),
        type: "SWAPPED_IN",
        amount: plan.amount,
        balanceAfter: suggestion.primary.saving.amount,
        metadata: JSON.stringify({
          fromGoalId: sourceGoalId,
          toGoalId: suggestion.requestGoalId,
          pairedSavingId: highYieldSaving.id,
        }),
      })
    }

    return plan
  }

  // Debts
  const addDebtTransaction = async (debt: Omit<DebtTransaction, "id">) => {
    const id = `debt_${crypto.randomUUID().split("-")[0]}`
    const newDebt = { id, ...debt }
    const updated = [...debts, newDebt]
    setDebts(updated)
    if (isDemo || !user) {
      localStorage.setItem("finio_debts", JSON.stringify(updated))
    } else {
      await setDoc(doc(db, "users", user.uid, "debts", id), cleanUndefined(newDebt))
    }
  }

  const updateDebtTransaction = async (id: string, debt: Partial<Omit<DebtTransaction, "id">>) => {
    const updated = debts.map((d) => (d.id === id ? { ...d, ...debt } : d))
    setDebts(updated)
    if (isDemo || !user) {
      localStorage.setItem("finio_debts", JSON.stringify(updated))
    } else {
      await setDoc(doc(db, "users", user.uid, "debts", id), cleanUndefined(debt), { merge: true })
    }
  }

  const deleteDebtTransaction = async (id: string) => {
    const updated = debts.filter((d) => d.id !== id)
    setDebts(updated)
    if (isDemo || !user) {
      localStorage.setItem("finio_debts", JSON.stringify(updated))
    } else {
      await deleteDoc(doc(db, "users", user.uid, "debts", id))
    }
  }

  // Apps
  const addApp = async (name: string) => {
    const value = name.toLowerCase().replace(/[^a-z0-9]/g, "_")
    const newApp = { value, label: name }
    const updated = [...apps, newApp]
    setApps(updated)
    if (isDemo || !user) {
      localStorage.setItem("finio_apps", JSON.stringify(updated))
    } else {
      await setDoc(doc(db, "users", user.uid, "apps", value), newApp)
    }
  }

  // Providers
  const addProvider = async (name: string) => {
    const value = name.toLowerCase().replace(/[^a-z0-9]/g, "_")
    const newProv = { value, label: name }
    const updated = [...providers, newProv]
    setProviders(updated)
    if (isDemo || !user) {
      localStorage.setItem("finio_providers", JSON.stringify(updated))
    } else {
      await setDoc(doc(db, "users", user.uid, "providers", value), newProv)
    }
  }

  // Income
  const addIncome = async (inc: Omit<Income, "id">) => {
    const id = `inc_${crypto.randomUUID().split("-")[0]}`
    const newInc = { id, ...inc }

    setIncome(prev => {
      const updated = [...prev, newInc]
      if (isDemo || !user) {
        localStorage.setItem("finio_income", JSON.stringify(updated))
      }
      return updated
    })

    if (!isDemo && user) {
      await setDoc(doc(db, "users", user.uid, "income", id), cleanUndefined(newInc))
      setIncomeTotalCount((c) => (c !== null ? c + 1 : null))
      loadedIncomeCountRef.current += 1
    }
  }

  const updateIncome = async (id: string, inc: Partial<Income>) => {
    const updated = income.map((i) => (i.id === id ? { ...i, ...inc } : i))
    setIncome(updated)
    if (isDemo || !user) {
      localStorage.setItem("finio_income", JSON.stringify(updated))
    } else {
      await setDoc(doc(db, "users", user.uid, "income", id), cleanUndefined(inc), { merge: true })
    }
  }

  const deleteIncome = async (id: string) => {
    const updated = income.filter((i) => i.id !== id)
    setIncome(updated)
    if (isDemo || !user) {
      localStorage.setItem("finio_income", JSON.stringify(updated))
    } else {
      await deleteDoc(doc(db, "users", user.uid, "income", id))
      setIncomeTotalCount((c) => (c !== null ? Math.max(0, c - 1) : null))
      loadedIncomeCountRef.current = Math.max(0, loadedIncomeCountRef.current - 1)
    }
  }

  // Plan Notes
  const addPlanNote = async (note: Omit<PlanNote, "id" | "createdAt" | "updatedAt">): Promise<string> => {
    const id = `pn_${crypto.randomUUID().split("-")[0]}`
    const now = new Date().toISOString()
    const newNote: PlanNote = { id, ...note, createdAt: now, updatedAt: now }
    const updated = [...planNotes, newNote]
    setPlanNotes(updated)
    if (isDemo || !user) {
      localStorage.setItem("finio_plan_notes", JSON.stringify(updated))
    } else {
      await setDoc(doc(db, "users", user.uid, "planNotes", id), cleanUndefined(newNote))
    }
    return id
  }

  const updatePlanNote = async (id: string, note: Partial<PlanNote>) => {
    const now = new Date().toISOString()
    const updatedNote = { ...note, updatedAt: now }
    const updated = planNotes.map((n) => (n.id === id ? { ...n, ...updatedNote } : n))
    setPlanNotes(updated)
    if (isDemo || !user) {
      localStorage.setItem("finio_plan_notes", JSON.stringify(updated))
    } else {
      await setDoc(doc(db, "users", user.uid, "planNotes", id), cleanUndefined(updatedNote), { merge: true })
    }
  }

  const deletePlanNote = async (id: string) => {
    const updated = planNotes.filter((n) => n.id !== id)
    setPlanNotes(updated)
    if (isDemo || !user) {
      localStorage.setItem("finio_plan_notes", JSON.stringify(updated))
    } else {
      await deleteDoc(doc(db, "users", user.uid, "planNotes", id))
    }
  }

  // SIPs
  const addSIP = async (sip: Omit<SIPSchedule, "id">) => {
    const id = `sip_${crypto.randomUUID().split("-")[0]}`
    const newSIP = { id, ...sip }
    const updated = [...sips, newSIP]
    setSIPs(updated)
    if (isDemo || !user) {
      localStorage.setItem("finio_sips", JSON.stringify(updated))
    } else {
      await setDoc(doc(db, "users", user.uid, "sips", id), cleanUndefined(newSIP))
    }
  }

  const updateSIP = async (id: string, sip: Partial<SIPSchedule>) => {
    const updated = sips.map((s) => (s.id === id ? { ...s, ...sip } : s))
    setSIPs(updated)
    if (isDemo || !user) {
      localStorage.setItem("finio_sips", JSON.stringify(updated))
    } else {
      await setDoc(doc(db, "users", user.uid, "sips", id), cleanUndefined(sip), { merge: true })
    }
  }

  const deleteSIP = async (id: string) => {
    const updated = sips.filter((s) => s.id !== id)
    setSIPs(updated)
    if (isDemo || !user) {
      localStorage.setItem("finio_sips", JSON.stringify(updated))
    } else {
      await deleteDoc(doc(db, "users", user.uid, "sips", id))
    }
  }

  // Trigger monthly Automations
  const triggerMonthSIPs = async () => {
    const today = new Date("2026-05-30") // Use consistent date for demo
    const currentMonth = today.toISOString().substring(0, 7) // "2026-05"
    
    let triggered = 0
    let skipped = 0
    const updatedSIPs = [...sips]
    const updatedSavings = [...savings]
    const triggeredSIPsList: TriggerHistory["triggeredSIPs"] = []
    const operations: Promise<void>[] = []

    // Process each active Automation
    for (const sip of sips.filter(s => s.sipStatus === "active")) {
      const triggeredMonths = sip.triggeredMonths || []
      
      // Check if already triggered this month
      if (triggeredMonths.includes(currentMonth)) {
        skipped++
        continue
      }

      // Check if trigger day is reached
      const triggerDay = sip.triggerDay || 1
      if (today.getDate() < triggerDay) {
        skipped++
        continue
      }

      if (sip.automationType === "expense") {
        // Find the last salary
        const lastSalary = income
            .filter(i => i.source.trim().toLowerCase() === "salary")
            .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())[0]

        // Create an Expense record
        const newExpense: Omit<Expense, "id"> = {
          date: today.toISOString().split("T")[0],
          category: sip.expenseCategory || "other",
          amount: sip.amount,
          account: sip.account,
          note: `Auto: ${sip.name}`,
          goalId: sip.linkedGoal,
          linkedIncomeId: lastSalary?.id,
        }
        operations.push(addExpense(newExpense))

        triggeredSIPsList.push({
          sipId: sip.id,
          sipName: sip.name,
          amount: sip.amount,
          expenseCategory: sip.expenseCategory,
          type: "expense"
        })
        triggered++
      } else if (sip.automationType === "income") {
        const newIncome: Omit<Income, "id"> = {
          date: today.toISOString().split("T")[0],
          amount: sip.amount,
          source: sip.incomeSource || sip.name,
          account: sip.account,
          frequency: sip.frequency || "monthly"
        }
        operations.push(addIncome(newIncome))

        triggeredSIPsList.push({
          sipId: sip.id,
          sipName: sip.name,
          amount: sip.amount,
          type: "income",
          incomeSource: sip.incomeSource || sip.name
        })
        triggered++
      } else {
        // Find the linked saving
        let linkedSavingId = sip.savingId
        let linkedSavingName = ""
        if (!linkedSavingId && sip.linkedGoal) {
          // Try to find a saving from the linked goal
          const linkedGoal = goals.find(g => g.id === sip.linkedGoal)
          if (linkedGoal && linkedGoal.savings_ids && linkedGoal.savings_ids.length > 0) {
            linkedSavingId = linkedGoal.savings_ids[0]
          }
        }

        // If we found a linked saving, add the SIP amount
        if (linkedSavingId) {
          const savingIndex = updatedSavings.findIndex(s => s.id === linkedSavingId)
          if (savingIndex >= 0) {
            linkedSavingName = updatedSavings[savingIndex].name
            updatedSavings[savingIndex] = {
              ...updatedSavings[savingIndex],
              amount: updatedSavings[savingIndex].amount + sip.amount,
            }

            // Record this trigger
            triggeredSIPsList.push({
              sipId: sip.id,
              sipName: sip.name,
              amount: sip.amount,
              savingId: linkedSavingId,
              savingName: linkedSavingName,
              type: "investment"
            })
            triggered++
          }
        }
      }

      // Update Automation with new triggered month
      const sipIndex = updatedSIPs.findIndex(s => s.id === sip.id)
      if (sipIndex >= 0) {
        updatedSIPs[sipIndex] = {
          ...updatedSIPs[sipIndex],
          triggeredMonths: [...triggeredMonths, currentMonth],
          totalInvested: (updatedSIPs[sipIndex].totalInvested || 0) + sip.amount,
        }
      }
    }

    await Promise.all(operations)

    // Create trigger history entry if any SIPs were triggered
    if (triggeredSIPsList.length > 0) {
      const newTriggerRecord: TriggerHistory = {
        id: `trigger_${crypto.randomUUID().split("-")[0]}`,
        date: today.toISOString(),
        month: currentMonth,
        triggeredSIPs: triggeredSIPsList,
      }
      
      const updatedHistory = [newTriggerRecord, ...triggerHistory]
      setTriggerHistory(updatedHistory)
      
      if (isDemo || !user) {
        localStorage.setItem("finio_trigger_history", JSON.stringify(updatedHistory))
      }
    }

    // Update both SIPs and Savings
    setSIPs(updatedSIPs)
    setSavings(updatedSavings)

    if (isDemo || !user) {
      localStorage.setItem("finio_sips", JSON.stringify(updatedSIPs))
      localStorage.setItem("finio_savings", JSON.stringify(updatedSavings))
    } else {
      // Persist to Firestore
      try {
        await Promise.all([
          ...updatedSIPs.map((sip) =>
            setDoc(doc(db, "users", user.uid, "sips", sip.id), cleanUndefined(sip), { merge: true })
          ),
          ...updatedSavings.map((saving) =>
            setDoc(doc(db, "users", user.uid, "savings", saving.id), cleanUndefined(saving), { merge: true })
          ),
        ])
        
        // Save trigger history
        if (triggeredSIPsList.length > 0) {
          const historyId = `trigger_${crypto.randomUUID().split("-")[0]}`
          await setDoc(
            doc(db, "users", user.uid, "trigger_history", historyId),
            {
              id: historyId,
              date: today.toISOString(),
              month: currentMonth,
              triggeredSIPs: triggeredSIPsList,
            }
          )
        }
      } catch (error) {
        console.error("Failed to trigger SIPs:", error)
      }
    }

    return { triggered, skipped }
  }

  // Undo last trigger
  const undoLastTrigger = async () => {
    if (triggerHistory.length === 0) {
      return false
    }

    const lastTrigger = triggerHistory[0]
    const updatedSIPs = [...sips]
    const updatedSavings = [...savings]
    const updatedExpenses = [...expenses]
    const updatedIncome = [...income]

    // We will collect document deletion promises and await them concurrently
    const deletePromises: Promise<void>[] = [];

    // Reverse the changes
    for (const triggeredSIP of lastTrigger.triggeredSIPs) {
      // Remove the triggered month from SIP
      const sipIndex = updatedSIPs.findIndex(s => s.id === triggeredSIP.sipId)
      if (sipIndex >= 0) {
        const updatedMonths = (updatedSIPs[sipIndex].triggeredMonths || []).filter(
          m => m !== lastTrigger.month
        )
        updatedSIPs[sipIndex] = {
          ...updatedSIPs[sipIndex],
          triggeredMonths: updatedMonths,
          totalInvested: Math.max(0, (updatedSIPs[sipIndex].totalInvested || 0) - triggeredSIP.amount),
        }
      }

      if (triggeredSIP.type === "expense") {
        // Find and delete the auto-generated expense
        // The closest heuristic is date matching today's month/day (date) and note containing the name
        const matchIndex = updatedExpenses.findIndex(e => e.amount === triggeredSIP.amount && e.note === `Auto: ${triggeredSIP.sipName}`)
        if (matchIndex >= 0) {
            const expIdToDelete = updatedExpenses[matchIndex].id;
            updatedExpenses.splice(matchIndex, 1);
            if (!isDemo && user) {
                deletePromises.push(deleteDoc(doc(db, "users", user.uid, "expenses", expIdToDelete)));
            }
        }
      } else if (triggeredSIP.type === "income") {
        const matchIndex = updatedIncome.findIndex(i => i.amount === triggeredSIP.amount && i.source === (triggeredSIP.incomeSource || triggeredSIP.sipName))
        if (matchIndex >= 0) {
            const incIdToDelete = updatedIncome[matchIndex].id;
            updatedIncome.splice(matchIndex, 1);
            if (!isDemo && user) {
                deletePromises.push(deleteDoc(doc(db, "users", user.uid, "income", incIdToDelete)));
            }
        }
      } else {
        // Reduce the saving amount
        const savingIndex = updatedSavings.findIndex(s => s.id === triggeredSIP.savingId)
        if (savingIndex >= 0) {
          updatedSavings[savingIndex] = {
            ...updatedSavings[savingIndex],
            amount: Math.max(0, updatedSavings[savingIndex].amount - triggeredSIP.amount),
          }
        }
      }
    }

    // Await all deletions concurrently
    if (deletePromises.length > 0) {
      await Promise.all(deletePromises);
    }

    // Remove from trigger history
    const updatedHistory = triggerHistory.slice(1)
    setTriggerHistory(updatedHistory)

    // Update state
    setSIPs(updatedSIPs)
    setSavings(updatedSavings)
    setExpenses(updatedExpenses)

    // Persist
    if (isDemo || !user) {
      localStorage.setItem("finio_sips", JSON.stringify(updatedSIPs))
      localStorage.setItem("finio_savings", JSON.stringify(updatedSavings))
      localStorage.setItem("finio_expenses", JSON.stringify(updatedExpenses))
      localStorage.setItem("finio_trigger_history", JSON.stringify(updatedHistory))
    } else {
      // Persist to Firestore
      try {
        await Promise.all([
          ...updatedSIPs.map((sip) =>
            setDoc(doc(db, "users", user.uid, "sips", sip.id), cleanUndefined(sip), { merge: true })
          ),
          ...updatedSavings.map((saving) =>
            setDoc(doc(db, "users", user.uid, "savings", saving.id), cleanUndefined(saving), { merge: true })
          ),
        ])
        // Delete trigger history entry
        await deleteDoc(doc(db, "users", user.uid, "trigger_history", lastTrigger.id))
      } catch (error) {
        console.error("Failed to undo trigger:", error)
        return false
      }
    }

    return true
  }

  return (
    <FinanceDataContext.Provider
      value={{
        user,
        loading,
        isDemo,
        accounts,
        expenses,
        goals,
        savings,
        debts,
        income,
        sips,
        planNotes,
        triggerHistory,
        savingTransactions,
        accountTransactions,
        apps,
        providers,
        loginWithGoogle,
        loginWithEmail,
        registerWithEmail,
        logout,
        addAccount,
        updateAccount,
        deleteAccount,
        addAccountTransaction,
        addExpense,
        addExpenses,
        updateExpense,
        deleteExpense,
        addGoal,
        updateGoal,
        deleteGoal,
        addSaving,
        updateSaving,
        deleteSaving,
        addSavingTransaction,
        executeSmartLiquidation,
        addDebtTransaction,
        updateDebtTransaction,
        deleteDebtTransaction,
        addIncome,
        updateIncome,
        deleteIncome,
        addSIP,
        updateSIP,
        deleteSIP,
        triggerMonthSIPs,
        undoLastTrigger,
        addPlanNote,
        updatePlanNote,
        deletePlanNote,
        addApp,
        addProvider,
        expensesTotalCount,
        hasMoreExpenses,
        isLoadingMoreExpenses,
        ensureExpensesLoaded,
        loadAllExpenses,
        incomeTotalCount,
        hasMoreIncome,
        isLoadingMoreIncome,
        ensureIncomeLoaded,
        loadAllIncome,
      }}
    >
      {children}
    </FinanceDataContext.Provider>
  )
}

export function useFinanceData() {
  const context = useContext(FinanceDataContext)
  if (context === undefined) {
    throw new Error("useFinanceData must be used within a FinanceDataProvider")
  }
  return context
}
