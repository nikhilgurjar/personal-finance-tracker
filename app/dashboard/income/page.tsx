"use client"

import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Separator } from "@/components/ui/separator"
import { Plus, Trash2, Edit2, TrendingUp, Calendar, DollarSign, ArrowUpDown } from "lucide-react"
import { TablePagination } from "@/components/dashboard/table-pagination"
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell, PieChart, Pie, CartesianGrid } from "recharts"
import { IncomeForm } from "@/components/forms/income-form"
import { useFinanceData, Income } from "@/hooks/use-finance-data"
import { Progress } from "@/components/ui/progress"
import { useState } from "react"
import { safeNumber, formatCurrency } from "@/lib/utils"
import { INCOME_SOURCES, INCOME_FREQUENCY } from "@/constants/finance"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"

export default function IncomePage() {
  const {
    income,
    deleteIncome,
    accounts,
    expenses,
    savings,
    isDemo,
    incomeTotalCount,
    hasMoreIncome,
    isLoadingMoreIncome,
    ensureIncomeLoaded,
    loadAllIncome,
  } = useFinanceData()
  const [editingIncome, setEditingIncome] = useState<Income | null>(null)
  const [formOpen, setFormOpen] = useState(false)

  // Sorting, Filtering, Pagination State
  const [searchTerm, setSearchTerm] = useState("")
  const [sourceFilter, setSourceFilter] = useState("all")
  const [sortBy, setSortBy] = useState<"date" | "source" | "amount">("date")
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("desc")
  const [currentPage, setCurrentPage] = useState(1)
  const [rowsPerPage, setRowsPerPage] = useState(5)

  const handlePageChange = (nextPage: number) => {
    setCurrentPage(nextPage)
    ensureIncomeLoaded(nextPage * rowsPerPage)
  }

  const handleRowsPerPageChange = (nextSize: number) => {
    setRowsPerPage(nextSize)
    setCurrentPage(1)
    ensureIncomeLoaded(nextSize)
  }

  const uniqueIncome = new Map()
  const sortedIncome = [...income].sort((a, b) => new Date(b.date || 0).getTime() - new Date(a.date || 0).getTime())
  sortedIncome.forEach((row) => {
    if (String(row.frequency || "").toLowerCase() === "monthly") {
      const source = String(row.source || "").trim().toLowerCase()
      if (source && !uniqueIncome.has(source)) {
        uniqueIncome.set(source, safeNumber(row.amount))
      }
    }
  })
  const totalMonthlyIncome = Array.from(uniqueIncome.values()).reduce((sum, val) => sum + val, 0)

  const totalIncome = income.reduce((s, i) => s + safeNumber(i.amount), 0)

  // Dynamic 6-Month Trend Calculation
  const getPastMonths = (count = 6) => {
    const list = []
    const now = isDemo ? new Date("2026-05-30") : new Date() // Base date to align with mock data or current date
    for (let i = count - 1; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1)
      const monthStr = d.toLocaleString("default", { month: "short" })
      const yearMonth = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`
      list.push({ month: monthStr, key: yearMonth, income: 0 })
    }
    return list
  }

  const dynamicMonthlyTrend = getPastMonths(6)
  dynamicMonthlyTrend.forEach(item => {
    const incVal = income
      .filter(i => i.date.startsWith(item.key))
      .reduce((sum, i) => sum + safeNumber(i.amount), 0)

    if (isDemo && income.length > 0) {
      if (item.key === "2026-05") {
        item.income = incVal || 145000
      } else if (item.key === "2026-04") {
        item.income = 145000
      } else if (item.key === "2026-03") {
        item.income = 95000
      } else if (item.key === "2026-02") {
        item.income = 95000
      } else if (item.key === "2026-01") {
        item.income = 95000
      } else if (item.key === "2025-12") {
        item.income = 90000
      } else {
        item.income = incVal
      }
    } else {
      item.income = incVal
    }
  })

  const hasIncomeTrend = dynamicMonthlyTrend.some(item => item.income > 0)

  // Build source map
  const SOURCE_MAP = INCOME_SOURCES.reduce((acc, s) => {
    acc[s.value] = s.label
    return acc
  }, {} as Record<string, string>)

  // Group by source
  const incomeBySource = income.reduce((acc, curr) => {
    acc[curr.source] = (acc[curr.source] || 0) + safeNumber(curr.amount)
    return acc
  }, {} as Record<string, number>)

  const sourceData = Object.entries(incomeBySource).map(([key, val]) => {
    const label = SOURCE_MAP[key] || `📦 ${key}`
    const icon = label.match(/[\p{Emoji}\u200d]+/gu)?.[0] || "📊"
    return {
      name: label.replace(icon, "").trim(),
      value: val,
      icon,
    }
  })

  const COLORS = ["#3b82f6", "#0ea5e9", "#6366f1", "#06b6d4", "#14b8a6", "#a855f7", "#ec4899"]

  // --- Salary Spend Tracker Calculations ---
  // Default to current month for the tracker
  const currentYearMonth = new Date().toISOString().substring(0, 7)
  const [trackerMonth, setTrackerMonth] = useState(currentYearMonth)

  const monthIncomeTotal = income
    .filter(i => i.date.startsWith(trackerMonth))
    .reduce((s, i) => s + safeNumber(i.amount), 0)

  const monthExpensesTotal = expenses
    .filter(e => e.date.startsWith(trackerMonth))
    .reduce((s, e) => s + safeNumber(e.amount), 0)

  // Filter savings created this month (using the 'date' field)
  // or assuming new monthly savings allocations
  const monthSavingsTotal = savings.reduce((sum, sav) => {
    // Ideally we track saving transactions, but we can aggregate static savings amounts
    // where they match active and monthly frequency or were created this month.
    // For simplicity, we just look at total active savings if they are monthly.
    if (sav.active && sav.frequency === "monthly") {
      return sum + safeNumber(sav.amount)
    }
    return sum
  }, 0)

  const remainingBalance = monthIncomeTotal - monthExpensesTotal - monthSavingsTotal
  const spendPercent = monthIncomeTotal > 0 ? (monthExpensesTotal / monthIncomeTotal) * 100 : 0
  const savingsPercent = monthIncomeTotal > 0 ? (monthSavingsTotal / monthIncomeTotal) * 100 : 0

  const CustomTooltip = ({ active, payload }: any) => {
    if (active && payload && payload.length) {
      return (
        <div className="bg-background/80 backdrop-blur-md border border-border/80 p-3 rounded-xl shadow-xl">
          <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider">{payload[0].payload.month || payload[0].payload.name}</p>
          <p className="text-sm font-black text-foreground mt-1">₹{formatCurrency(payload[0]?.value)}</p>
        </div>
      )
    }
    return null
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight bg-gradient-to-r from-foreground via-foreground/90 to-muted-foreground bg-clip-text text-transparent">Income</h1>
          <p className="text-sm text-muted-foreground mt-1 font-medium">Track all income sources and streams</p>
        </div>
        <Button 
          size="sm" 
          onClick={() => {
            setEditingIncome(null)
            setFormOpen(true)
          }}
          className="font-semibold gap-1.5 shadow-sm hover:scale-[1.01] transition-transform self-start sm:self-auto"
        >
          <Plus className="h-4 w-4" />
          <span>Add Income</span>
        </Button>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <Card className="border-border/70 shadow-sm bg-background/50 backdrop-blur-xs">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-semibold text-muted-foreground">Monthly Income</CardTitle>
            <DollarSign className="h-4 w-4 text-emerald-500" />
          </CardHeader>
          <CardContent>
            <p className="text-3xl font-extrabold text-foreground tracking-tight">₹{formatCurrency(totalMonthlyIncome)}</p>
            <Badge variant="secondary" className="mt-1.5 text-[10px] font-bold text-emerald-600 bg-emerald-500/10 border-emerald-500/20">
              Recurring
            </Badge>
          </CardContent>
        </Card>

        <Card className="border-border/70 shadow-sm bg-background/50 backdrop-blur-xs">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-semibold text-muted-foreground">Total Income</CardTitle>
            <TrendingUp className="h-4 w-4 text-blue-500" />
          </CardHeader>
          <CardContent>
            <p className="text-3xl font-extrabold text-foreground tracking-tight">₹{formatCurrency(totalIncome)}</p>
            <Badge variant="secondary" className="mt-1.5 text-[10px] font-bold text-blue-600 bg-blue-500/10 border-blue-500/20">
              All sources
            </Badge>
          </CardContent>
        </Card>

        <Card className="border-border/70 shadow-sm bg-background/50 backdrop-blur-xs sm:col-span-2 lg:col-span-1">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-semibold text-muted-foreground">Income Sources</CardTitle>
            <Calendar className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <p className="text-3xl font-extrabold text-foreground tracking-tight">{income.length}</p>
            <Badge variant="secondary" className="mt-1.5 text-[10px] font-bold text-muted-foreground bg-muted">
              sources tracked
            </Badge>
          </CardContent>
        </Card>
      </div>

      <IncomeForm open={formOpen} onOpenChange={setFormOpen} initialData={editingIncome} />

      <Tabs defaultValue="trends" className="w-full">
        
        <TabsList variant="line" className="w-full border-b border-border/60">
          <TabsTrigger 
            value="trends" 
            className="px-4 py-2.5 text-xs font-bold uppercase tracking-wider"
          >
            <span>📈</span>
            <span>Monthly Trends</span>
          </TabsTrigger>
          <TabsTrigger 
            value="distribution" 
            className="px-4 py-2.5 text-xs font-bold uppercase tracking-wider"
          >
            <span>🎯</span>
            <span>Source Distribution</span>
          </TabsTrigger>
          <TabsTrigger 
            value="ledger" 
            className="px-4 py-2.5 text-xs font-bold uppercase tracking-wider"
          >
            <span>📝</span>
            <span>Income Ledger</span>
          </TabsTrigger>
          <TabsTrigger
            value="tracker"
            className="px-4 py-2.5 text-xs font-bold uppercase tracking-wider"
          >
            <span>📊</span>
            <span>Salary Spend Tracker</span>
          </TabsTrigger>
        </TabsList>
          
          {/* Monthly Trends */}
          <TabsContent value="trends" className="mt-0 focus-visible:outline-none">
            <Card className="border-border/70 shadow-sm bg-background/50 backdrop-blur-xs">
              <CardHeader className="pb-4">
                <CardTitle className="text-xl font-bold">Income Trends (6 Months)</CardTitle>
              </CardHeader>
              <CardContent className="pb-0">
                {!hasIncomeTrend ? (
                  <div className="flex flex-col items-center justify-center h-[300px] text-center px-4">
                    <TrendingUp className="h-10 w-10 text-muted-foreground/40 mb-3" />
                    <p className="text-sm font-semibold text-muted-foreground">No income trends recorded</p>
                    <p className="text-xs text-muted-foreground/60 mt-1 max-w-[280px]">
                      Add recurring or one-time income to view monthly trends.
                    </p>
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height={300}>
                    <BarChart data={dynamicMonthlyTrend}>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" opacity={0.5} />
                      <XAxis dataKey="month" stroke="var(--color-muted-foreground)" />
                      <YAxis stroke="var(--color-muted-foreground)" />
                      <Tooltip content={<CustomTooltip />} />
                      <Bar dataKey="income" fill="#10b981" radius={[8, 8, 0, 0]}>
                        {dynamicMonthlyTrend.map((_, index) => (
                          <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          {/* Source Distribution */}
          <TabsContent value="distribution" className="mt-0 focus-visible:outline-none">
            <Card className="border-border/70 shadow-sm bg-background/50 backdrop-blur-xs">
              <CardHeader className="pb-4">
                <CardTitle className="text-xl font-bold">Income by Source</CardTitle>
              </CardHeader>
              <CardContent className="pb-0">
                {sourceData.length === 0 ? (
                  <div className="flex flex-col items-center justify-center h-[300px] text-center px-4">
                    <TrendingUp className="h-10 w-10 text-muted-foreground/40 mb-3" />
                    <p className="text-sm font-semibold text-muted-foreground">No income source distribution available</p>
                    <p className="text-xs text-muted-foreground/60 mt-1 max-w-[280px]">
                      Log your income sources in the records to see category distribution.
                    </p>
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height={300}>
                    <PieChart>
                      <Pie
                        data={sourceData}
                        cx="50%"
                        cy="50%"
                        labelLine={false}
                        label={({ name, value }) => `${name}: ₹${formatCurrency(value)}`}
                        outerRadius={100}
                        fill="#8884d8"
                        dataKey="value"
                      >
                        {sourceData.map((_, index) => (
                          <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip content={<CustomTooltip />} />
                    </PieChart>
                  </ResponsiveContainer>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          {/* Ledger */}
          <TabsContent value="ledger" className="mt-0 focus-visible:outline-none">
            <Card className="border-border/70 shadow-sm bg-background/50 backdrop-blur-xs">
              <CardHeader className="flex flex-row items-center justify-between pb-4 space-y-0 flex-wrap gap-4">
                <div>
                  <CardTitle className="text-xl font-bold">Income Records</CardTitle>
                  <CardDescription>All income transactions</CardDescription>
                </div>
                <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
                  <Input
                    placeholder="Search note or source..."
                    value={searchTerm}
                    onChange={(e) => {
                      setSearchTerm(e.target.value)
                      setCurrentPage(1)
                    }}
                    className="h-8 text-xs w-[180px] bg-background"
                  />
                  <Select
                    value={sourceFilter}
                    onValueChange={(val) => {
                      setSourceFilter(val)
                      setCurrentPage(1)
                    }}
                  >
                    <SelectTrigger className="w-[140px] h-8 text-xs bg-background">
                      <SelectValue placeholder="All Sources" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">📁 All Sources</SelectItem>
                      {INCOME_SOURCES.map((src) => (
                        <SelectItem key={src.value} value={src.value}>
                          {src.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </CardHeader>
              <CardContent>
                {(() => {
                  const filteredAndSortedIncome = income
                    .filter((inc) => {
                      const matchSearch =
                        inc.note?.toLowerCase().includes(searchTerm.toLowerCase()) ||
                        (SOURCE_MAP[inc.source] || inc.source)
                          .toLowerCase()
                          .includes(searchTerm.toLowerCase())
                      const matchSource = sourceFilter === "all" || inc.source === sourceFilter
                      return matchSearch && matchSource
                    })
                    .sort((a, b) => {
                      let comparison = 0
                      if (sortBy === "date") {
                        comparison = a.date.localeCompare(b.date)
                      } else if (sortBy === "source") {
                        const sourceA = SOURCE_MAP[a.source] || a.source
                        const sourceB = SOURCE_MAP[b.source] || b.source
                        comparison = sourceA.localeCompare(sourceB)
                      } else if (sortBy === "amount") {
                        comparison = safeNumber(a.amount) - safeNumber(b.amount)
                      }
                      return sortOrder === "asc" ? comparison : -comparison
                    })

                  const isFiltered = sourceFilter !== "all" || searchTerm.trim() !== ""
                  const effectiveTotalItems =
                    !isFiltered && incomeTotalCount !== null
                      ? Math.max(incomeTotalCount, filteredAndSortedIncome.length)
                      : filteredAndSortedIncome.length
                  const totalPages = Math.ceil(effectiveTotalItems / rowsPerPage)
                  const paginatedIncome = filteredAndSortedIncome.slice(
                    (currentPage - 1) * rowsPerPage,
                    currentPage * rowsPerPage
                  )

                  const handleSort = (field: "date" | "source" | "amount") => {
                    if (sortBy === field) {
                      setSortOrder(sortOrder === "asc" ? "desc" : "asc")
                    } else {
                      setSortBy(field)
                      setSortOrder("desc")
                    }
                    setCurrentPage(1)
                  }

                  if (filteredAndSortedIncome.length === 0) {
                    return (
                      <div className="flex flex-col items-center justify-center py-8 gap-2">
                        <p className="text-muted-foreground text-sm font-medium">No income records found</p>
                        {hasMoreIncome && isFiltered && (
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={isLoadingMoreIncome}
                            onClick={loadAllIncome}
                            className="text-xs"
                          >
                            {isLoadingMoreIncome ? "Loading..." : "Load all records to search everything"}
                          </Button>
                        )}
                      </div>
                    )
                  }

                  return (
                    <div className="space-y-4">
                      <div className="rounded-xl border border-border/40 overflow-hidden bg-background/30">
                        <Table>
                          <TableHeader>
                            <TableRow>
                              <TableHead className="cursor-pointer select-none" onClick={() => handleSort("date")}>
                                <div className="flex items-center gap-1">
                                  <span>Date</span>
                                  <ArrowUpDown className="h-3 w-3 text-muted-foreground" />
                                </div>
                              </TableHead>
                              <TableHead className="cursor-pointer select-none" onClick={() => handleSort("source")}>
                                <div className="flex items-center gap-1">
                                  <span>Source</span>
                                  <ArrowUpDown className="h-3 w-3 text-muted-foreground" />
                                </div>
                              </TableHead>
                              <TableHead>Note</TableHead>
                              <TableHead className="cursor-pointer select-none text-right" onClick={() => handleSort("amount")}>
                                <div className="flex items-center gap-1 justify-end">
                                  <span>Amount</span>
                                  <ArrowUpDown className="h-3 w-3 text-muted-foreground" />
                                </div>
                              </TableHead>
                              <TableHead className="text-right">Actions</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {paginatedIncome.map((inc) => (
                              <TableRow key={inc.id}>
                                <TableCell className="font-semibold text-xs text-muted-foreground">{inc.date}</TableCell>
                                <TableCell>
                                  <span className="font-bold text-xs">{SOURCE_MAP[inc.source] || inc.source}</span>
                                  <Badge variant="outline" className="ml-2 text-[9px] capitalize py-0 bg-muted/50">
                                    {inc.frequency}
                                  </Badge>
                                </TableCell>
                                <TableCell className="text-xs text-muted-foreground max-w-[200px] truncate">{inc.note || "—"}</TableCell>
                                <TableCell className="font-black text-xs text-emerald-600 text-right">
                                  ₹{formatCurrency(inc.amount)}
                                </TableCell>
                                <TableCell className="text-right">
                                  <div className="flex justify-end gap-1">
                                    <Button
                                      variant="ghost"
                                      size="icon-xs"
                                      onClick={() => {
                                        setEditingIncome(inc)
                                        setFormOpen(true)
                                      }}
                                    >
                                      <Edit2 className="h-3 w-3 text-muted-foreground hover:text-foreground" />
                                    </Button>
                                    <Button
                                      variant="ghost"
                                      size="icon-xs"
                                      onClick={() => {
                                        if (confirm(`Delete income record for ₹${formatCurrency(inc.amount)}?`)) {
                                          deleteIncome(inc.id)
                                        }
                                      }}
                                    >
                                      <Trash2 className="h-3 w-3 text-muted-foreground hover:text-destructive" />
                                    </Button>
                                  </div>
                                </TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      </div>

                      {/* Pagination Controls */}
                      <TablePagination
                        currentPage={currentPage}
                        totalPages={totalPages}
                        rowsPerPage={rowsPerPage}
                        totalItems={effectiveTotalItems}
                        hasMore={hasMoreIncome}
                        isLoadingMore={isLoadingMoreIncome}
                        isFiltered={isFiltered}
                        onPageChange={handlePageChange}
                        onRowsPerPageChange={handleRowsPerPageChange}
                        onLoadAll={loadAllIncome}
                      />
                    </div>
                  )
                })()}
              </CardContent>
            </Card>
          </TabsContent>

          {/* Salary Spend Tracker */}
          <TabsContent value="tracker" className="mt-4 focus-visible:outline-none">
            <Card className="border-border/70 shadow-sm bg-background/50 backdrop-blur-xs">
              <CardHeader className="pb-4 flex flex-row items-center justify-between space-y-0">
                <CardTitle className="text-xl font-bold">Salary Spend Tracker</CardTitle>
                <Input
                  type="month"
                  value={trackerMonth}
                  onChange={(e) => setTrackerMonth(e.target.value)}
                  className="w-40 h-8 text-xs font-bold"
                />
              </CardHeader>
              <CardContent className="space-y-6">
                <div className="flex flex-col gap-2">
                  <div className="flex justify-between items-center text-sm font-semibold">
                    <span>Total Income</span>
                    <span className="text-primary">{formatCurrency(monthIncomeTotal)}</span>
                  </div>
                  <Separator />
                  <div className="flex justify-between items-center text-sm font-semibold">
                    <span>Total Expenses Spent</span>
                    <span className="text-destructive">{formatCurrency(monthExpensesTotal)} ({spendPercent.toFixed(1)}%)</span>
                  </div>
                  <Progress value={spendPercent} className="h-2 bg-muted/50 [&>div]:bg-destructive" />

                  <div className="flex justify-between items-center text-sm font-semibold mt-2">
                    <span>Total Savings Logged</span>
                    <span className="text-emerald-500">{formatCurrency(monthSavingsTotal)} ({savingsPercent.toFixed(1)}%)</span>
                  </div>
                  <Progress value={savingsPercent} className="h-2 bg-muted/50 [&>div]:bg-emerald-500" />
                </div>

                <div className="pt-4 border-t flex flex-col gap-1">
                  <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Remaining Balance (Unallocated)</span>
                  <span className={`text-3xl font-black ${remainingBalance < 0 ? "text-destructive" : "text-emerald-600 dark:text-emerald-500"}`}>
                    {formatCurrency(remainingBalance)}
                  </span>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

      </Tabs>
    </div>
  )
}
