// components/forms/expense-form.tsx
"use client"

import { useForm } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { z } from "zod"
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger
} from "@/components/ui/dialog"
import {
  Form, FormControl, FormField, FormItem, FormLabel, FormMessage
} from "@/components/ui/form"
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue
} from "@/components/ui/select"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Button } from "@/components/ui/button"
import { EXPENSE_CATEGORIES } from "@/constants/finance"
import { useFinanceData, Expense, FundingSource } from "@/hooks/use-finance-data"
import { formatCurrency, safeNumber } from "@/lib/utils"
import { useState, useEffect, useMemo } from "react"
import { Plus, Trash2, Sparkles, CheckCircle2, AlertTriangle } from "lucide-react"

const schema = z.object({
  date:     z.string().min(1, "Date is required"),
  category: z.string().min(1, "Category is required"),
  amount:   z.coerce.number().positive("Must be positive"),
  account:  z.string().min(1, "Account is required"),
  note:     z.string().optional(),
  goalId:   z.string().optional(),
  fundingSourceId: z.string().optional(),
})

type FormValues = z.infer<typeof schema>

interface ExpenseFormProps {
  initialData?: Expense | null
  triggerButton?: React.ReactNode
  open?: boolean
  onOpenChange?: (open: boolean) => void
}

export function ExpenseForm({ initialData, triggerButton, open: controlledOpen, onOpenChange: controlledOnOpenChange }: ExpenseFormProps) {
  const [localOpen, setLocalOpen] = useState(false)
  const isControlled = controlledOpen !== undefined
  const open = isControlled ? controlledOpen : localOpen
  const setOpen = isControlled ? controlledOnOpenChange : setLocalOpen

  const { addExpense, updateExpense, accounts, goals, savings } = useFinanceData()
  const [fundingSplits, setFundingSplits] = useState<FundingSource[]>([])
  const [splitError, setSplitError] = useState<string | null>(null)

  const form = useForm<FormValues>({
    resolver: zodResolver(schema as any),
    defaultValues: {
      date:     new Date().toISOString().split("T")[0],
      category: "",
      amount:   0,
      account:  "",
      note:     "",
      goalId:   "",
      fundingSourceId: "base_cash",
    },
  })

  const watchGoalId = form.watch("goalId")
  const watchAmount = form.watch("amount")

  const selectedGoal = useMemo(
    () => goals.find((g) => g.id === watchGoalId),
    [goals, watchGoalId]
  )

  const linkedSavings = useMemo(() => {
    if (!selectedGoal || !watchGoalId || watchGoalId === "none") return []
    return savings.filter(
      (s) =>
        s.active !== false &&
        (s.linkedGoals?.includes(watchGoalId) ||
          selectedGoal.savings_ids?.includes(s.id) ||
          selectedGoal.savings_allocations?.some((a) => a.id === s.id))
    )
  }, [selectedGoal, watchGoalId, savings])

  useEffect(() => {
    setSplitError(null)
    if (initialData && open) {
      form.reset({
        date: initialData.date,
        category: initialData.category,
        amount: initialData.amount,
        account: initialData.account,
        note: initialData.note || "",
        goalId: initialData.goalId || "",
        fundingSourceId: initialData.fundingSourceId || "base_cash",
      })
      if (initialData.fundingSources && initialData.fundingSources.length > 0) {
        setFundingSplits(initialData.fundingSources)
      } else if (initialData.goalId && initialData.goalId !== "none") {
        setFundingSplits([
          {
            savingId: initialData.fundingSourceId || "base_cash",
            amount: safeNumber(initialData.amount),
          },
        ])
      } else {
        setFundingSplits([])
      }
    } else if (!initialData && open) {
      form.reset({
        date:     new Date().toISOString().split("T")[0],
        category: "",
        amount:   0,
        account:  "",
        note:     "",
        goalId:   "",
        fundingSourceId: "base_cash",
      })
      setFundingSplits([])
    }
  }, [initialData, open, form])

  // Keep a single default split synced with amount when user hasn't added multiple rows
  useEffect(() => {
    if (!watchGoalId || watchGoalId === "none") {
      setFundingSplits([])
      setSplitError(null)
      return
    }
    const amt = safeNumber(watchAmount)
    setFundingSplits((prev) => {
      if (prev.length === 0) {
        return [{ savingId: "base_cash", amount: amt }]
      }
      if (prev.length === 1) {
        return [{ ...prev[0], amount: amt }]
      }
      return prev
    })
  }, [watchGoalId, watchAmount])

  const priorAllocationBySaving = useMemo(() => {
    const map = new Map<string, number>()
    if (!initialData?.id || !initialData.goalId) return map
    if (initialData.fundingSources && initialData.fundingSources.length > 0) {
      for (const src of initialData.fundingSources) {
        map.set(src.savingId, (map.get(src.savingId) || 0) + safeNumber(src.amount))
      }
    } else if (initialData.fundingSourceId && initialData.fundingSourceId !== "base_cash") {
      map.set(initialData.fundingSourceId, safeNumber(initialData.amount))
    }
    return map
  }, [initialData])

  const getAvailableBalance = (savingId: string): number => {
    if (savingId === "base_cash") return Infinity
    const saving = savings.find((s) => s.id === savingId)
    return safeNumber(saving?.amount) + (priorAllocationBySaving.get(savingId) || 0)
  }

  const totalAllocated = fundingSplits.reduce((sum, s) => sum + safeNumber(s.amount), 0)
  const expenseAmount = safeNumber(watchAmount)
  const splitDiff = expenseAmount - totalAllocated
  const isSplitBalanced = Math.abs(splitDiff) < 0.01

  const usedSavingIds = new Set(fundingSplits.map((s) => s.savingId))
  const availableOptions = [
    { id: "base_cash", label: "💰 Base Cash (Unallocated)", balance: Infinity },
    ...linkedSavings.map((s) => {
      const effBalance = getAvailableBalance(s.id)
      return {
        id: s.id,
        label: `🏦 ${s.name} (₹${formatCurrency(effBalance)})`,
        balance: effBalance,
      }
    }),
  ]

  const canAddSource = availableOptions.some((opt) => !usedSavingIds.has(opt.id))
  const needsMultiSplit =
    expenseAmount > 0 &&
    linkedSavings.length > 1 &&
    linkedSavings.every((s) => safeNumber(s.amount) < expenseAmount) &&
    linkedSavings.reduce((sum, s) => sum + safeNumber(s.amount), 0) >= expenseAmount

  function handleSmartSplit() {
    let remaining = expenseAmount
    const next: FundingSource[] = []
    // Sort linked savings descending by balance to minimize number of splits
    const sorted = [...linkedSavings]
      .filter((s) => safeNumber(s.amount) > 0)
      .sort((a, b) => safeNumber(b.amount) - safeNumber(a.amount))

    for (const s of sorted) {
      if (remaining <= 0) break
      const take = Math.min(remaining, safeNumber(s.amount))
      if (take > 0) {
        next.push({ savingId: s.id, amount: take })
        remaining -= take
      }
    }
    if (remaining > 0) {
      next.push({ savingId: "base_cash", amount: remaining })
    }
    setFundingSplits(next)
    setSplitError(null)
  }

  function addSplitRow() {
    const nextOpt = availableOptions.find((opt) => !usedSavingIds.has(opt.id))
    if (!nextOpt) return
    const remaining = Math.max(0, splitDiff)
    const defaultAmt =
      nextOpt.balance === Infinity ? remaining : Math.min(remaining, nextOpt.balance)
    setFundingSplits((prev) => [...prev, { savingId: nextOpt.id, amount: defaultAmt }])
    setSplitError(null)
  }

  function updateSplitRow(index: number, patch: Partial<FundingSource>) {
    setFundingSplits((prev) =>
      prev.map((row, i) => (i === index ? { ...row, ...patch } : row))
    )
    setSplitError(null)
  }

  function removeSplitRow(index: number) {
    setFundingSplits((prev) => prev.filter((_, i) => i !== index))
    setSplitError(null)
  }

  async function onSubmit(values: FormValues) {
    const hasGoal = Boolean(values.goalId && values.goalId !== "none")
    const goalMatch = goals.find((g) => g.id === values.goalId)

    let fundingSourceId: string | undefined = "base_cash"
    let fundingSources: FundingSource[] | undefined = undefined

    if (hasGoal) {
      const validSplits = fundingSplits.filter((s) => safeNumber(s.amount) > 0)
      const splitTotal = validSplits.reduce((sum, s) => sum + safeNumber(s.amount), 0)
      if (validSplits.length === 0) {
        setSplitError("Select at least one funding source with an amount > 0.")
        return
      }
      for (const split of validSplits) {
        if (split.savingId !== "base_cash") {
          const maxAvail = getAvailableBalance(split.savingId)
          if (safeNumber(split.amount) > maxAvail + 0.01) {
            const savingName = savings.find((s) => s.id === split.savingId)?.name || "Selected saving"
            setSplitError(
              `${savingName} only has ₹${formatCurrency(maxAvail)} available — cannot tag ₹${formatCurrency(split.amount)}.`
            )
            return
          }
        }
      }
      if (Math.abs(splitTotal - values.amount) >= 0.01) {
        setSplitError(
          `Tagged total (₹${formatCurrency(splitTotal)}) must match expense amount (₹${formatCurrency(values.amount)}).`
        )
        return
      }
      if (validSplits.length === 1) {
        fundingSourceId = validSplits[0].savingId
        fundingSources = undefined
      } else {
        fundingSourceId = undefined
        fundingSources = validSplits.map((s) => ({
          savingId: s.savingId,
          amount: safeNumber(s.amount),
        }))
      }
    }

    const formattedData = {
      date: values.date,
      category: values.category,
      amount: values.amount,
      account: values.account,
      note: values.note ?? "",
      goalId: hasGoal ? values.goalId : undefined,
      goalName: goalMatch ? goalMatch.name : undefined,
      fundingSourceId,
      fundingSources,
    }

    if (initialData && initialData.id) {
      await updateExpense(initialData.id, formattedData)
    } else {
      await addExpense(formattedData)
    }

    form.reset()
    setFundingSplits([])
    setSplitError(null)
    if (setOpen) setOpen(false)
  }

  const trigger = triggerButton || (
    <Button size="sm" className="font-semibold gap-1.5 shadow-sm hover:scale-[1.01] transition-transform">
      <Plus className="h-4 w-4" />
      <span>Add Expense</span>
    </Button>
  )

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {!isControlled && <DialogTrigger asChild>{trigger}</DialogTrigger>}
      <DialogContent className="sm:max-w-md backdrop-blur-lg bg-background/95 border-border/80">
        <DialogHeader>
          <DialogTitle className="text-xl font-bold tracking-tight">
            {initialData && initialData.id ? "✏️ Edit Expense Record" : initialData ? "⚡ Smart Fund Expense" : "💸 Add Expense"}
          </DialogTitle>
        </DialogHeader>
        
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4 pt-2">

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <FormField control={form.control} name="date" render={({ field }) => (
                <FormItem>
                  <FormLabel>Date</FormLabel>
                  <FormControl>
                    <Input type="date" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )} />

              <FormField control={form.control} name="amount" render={({ field }) => (
                <FormItem>
                  <FormLabel>Amount (₹)</FormLabel>
                  <FormControl>
                    <Input type="number" placeholder="0" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )} />
            </div>

            <FormField control={form.control} name="category" render={({ field }) => (
              <FormItem>
                <FormLabel>Category</FormLabel>
                <Select onValueChange={field.onChange} value={field.value}>
                  <FormControl>
                    <SelectTrigger>
                      <SelectValue placeholder="Select a category" />
                    </SelectTrigger>
                  </FormControl>
                  <SelectContent className="max-h-[300px] overflow-y-auto">
                    {EXPENSE_CATEGORIES.map((c) => (
                      <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <FormMessage />
              </FormItem>
            )} />

             <FormField control={form.control} name="account" render={({ field }) => (
              <FormItem>
                <FormLabel>Account Used</FormLabel>
                <Select onValueChange={field.onChange} value={field.value}>
                  <FormControl>
                    <SelectTrigger>
                      <SelectValue placeholder="Select source account" />
                    </SelectTrigger>
                  </FormControl>
                  <SelectContent>
                    {accounts.map((a) => (
                      <SelectItem key={a.id} value={a.id}>🏦 {a.name} (₹{formatCurrency(a.balance)})</SelectItem>
                    ))}
                    {accounts.length === 0 && (
                      <SelectItem value="none" disabled>No linked accounts found</SelectItem>
                    )}
                  </SelectContent>
                </Select>
                <FormMessage />
              </FormItem>
            )} />

            <FormField control={form.control} name="goalId" render={({ field }) => (
              <FormItem>
                <FormLabel>Tag Against Goal <span className="text-muted-foreground text-xs">(optional)</span></FormLabel>
                <Select onValueChange={field.onChange} value={field.value || "none"}>
                  <FormControl>
                    <SelectTrigger>
                      <SelectValue placeholder="No Linked Goal" />
                    </SelectTrigger>
                  </FormControl>
                  <SelectContent>
                    <SelectItem value="none">None</SelectItem>
                    {goals.map((g) => (
                      <SelectItem key={g.id} value={g.id}>🎯 {g.name} (Target: ₹{formatCurrency(g.target)})</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <FormMessage />
              </FormItem>
            )} />

            {watchGoalId && watchGoalId !== "none" && (
              <div className="space-y-2.5 rounded-xl border border-border/70 bg-muted/30 p-3">
                <div className="flex items-center justify-between gap-2">
                  <FormLabel className="text-xs font-semibold">
                    Funded By (Liquidated Asset)
                  </FormLabel>
                  {needsMultiSplit && (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      className="h-6 px-2 text-[11px] gap-1"
                      onClick={handleSmartSplit}
                    >
                      <Sparkles className="h-3 w-3 text-primary" />
                      Smart Split
                    </Button>
                  )}
                </div>

                {needsMultiSplit && fundingSplits.length <= 1 && (
                  <p className="text-[11px] text-amber-600 dark:text-amber-400">
                    No single linked saving covers ₹{formatCurrency(expenseAmount)}. Click{" "}
                    <span className="font-semibold">Smart Split</span> or add multiple sources.
                  </p>
                )}

                <div className="space-y-2">
                  {fundingSplits.map((split, idx) => {
                    const maxAvail = getAvailableBalance(split.savingId)
                    const exceedsBalance =
                      split.savingId !== "base_cash" && safeNumber(split.amount) > maxAvail + 0.01

                    return (
                      <div key={`${split.savingId}-${idx}`} className="space-y-1">
                        <div className="flex items-center gap-2">
                          <Select
                            value={split.savingId}
                            onValueChange={(val: string) => updateSplitRow(idx, { savingId: val })}
                          >
                            <SelectTrigger className="flex-1 h-9 text-xs">
                              <SelectValue placeholder="Select source" />
                            </SelectTrigger>
                            <SelectContent>
                              {availableOptions
                                .filter((opt) => opt.id === split.savingId || !usedSavingIds.has(opt.id))
                                .map((opt) => (
                                  <SelectItem key={opt.id} value={opt.id} className="text-xs">
                                    {opt.label}
                                  </SelectItem>
                                ))}
                            </SelectContent>
                          </Select>

                          <Input
                            type="number"
                            min={0}
                            max={maxAvail !== Infinity ? maxAvail : undefined}
                            step="any"
                            className={`w-28 h-9 text-xs text-right ${
                              exceedsBalance ? "border-destructive focus-visible:ring-destructive" : ""
                            }`}
                            value={split.amount}
                            onChange={(e) =>
                              updateSplitRow(idx, { amount: safeNumber(e.target.value) })
                            }
                          />

                          {fundingSplits.length > 1 && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8 shrink-0 text-muted-foreground hover:text-destructive"
                              onClick={() => removeSplitRow(idx)}
                              title="Remove source"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          )}
                        </div>
                        {exceedsBalance && (
                          <p className="text-[11px] font-medium text-destructive">
                            Exceeds available balance (₹{formatCurrency(maxAvail)})
                          </p>
                        )}
                      </div>
                    )
                  })}
                </div>

                <div className="flex items-center justify-between pt-1 gap-2">
                  {canAddSource ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-7 px-2.5 text-xs gap-1"
                      onClick={addSplitRow}
                    >
                      <Plus className="h-3 w-3" />
                      Add Source
                    </Button>
                  ) : (
                    <span />
                  )}

                  {expenseAmount > 0 && (
                    <div
                      className={`flex items-center gap-1 text-[11px] font-semibold ${
                        isSplitBalanced
                          ? "text-emerald-600 dark:text-emerald-400"
                          : "text-amber-600 dark:text-amber-400"
                      }`}
                    >
                      {isSplitBalanced ? (
                        <>
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>Matched ₹{formatCurrency(totalAllocated)}</span>
                        </>
                      ) : (
                        <>
                          <AlertTriangle className="h-3.5 w-3.5" />
                          <span>
                            {splitDiff > 0
                              ? `₹${formatCurrency(splitDiff)} untagged`
                              : `₹${formatCurrency(Math.abs(splitDiff))} over`}
                          </span>
                        </>
                      )}
                    </div>
                  )}
                </div>

                {splitError && (
                  <p className="text-xs font-medium text-destructive">{splitError}</p>
                )}
              </div>
            )}

            <FormField control={form.control} name="note" render={({ field }) => (
              <FormItem>
                <FormLabel>Merchant / Note <span className="text-muted-foreground text-xs">(optional)</span></FormLabel>
                <FormControl>
                  <Textarea placeholder="e.g. Amazon, Swiggy order, Rent payment" rows={2} {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )} />

            <div className="flex justify-end gap-2 pt-3">
              <Button type="button" variant="outline" onClick={() => setOpen?.(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={form.formState.isSubmitting} className="font-semibold px-6">
                {form.formState.isSubmitting ? "Saving..." : initialData ? "Update Expense" : "Save Expense"}
              </Button>
            </div>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  )
}