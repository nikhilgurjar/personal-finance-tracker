import test from "node:test"
import assert from "node:assert/strict"
import { getGoalProgress, getTotalSpentOnGoal, getGoalSavingsBacking } from "./goalProgress"
import type { Expense, Goal, Saving } from "../hooks/use-finance-data"

test("getGoalProgress", async (t) => {
  await t.test("includes linked expenses alongside backing assets and base cash", () => {
    const goal: Goal = {
      id: "goal_3zt7dxqal",
      name: "Clothing groom marriage",
      category: "Marriage",
      target: 98000,
      current: 0,
      savings_ids: ["sav_1", "sav_2", "sav_3"],
      savings_allocations: [
        { id: "sav_1", amount: 10000 },
        { id: "sav_2", amount: 10000 },
        { id: "sav_3", amount: 10106 },
      ],
      color: "bg-emerald-500",
    }

    const savings: Saving[] = [
      { id: "sav_1", name: "Groom clothes - 2630", amount: 10000, app: "hdfc", provider: "hdfc", type: "cash" },
      { id: "sav_2", name: "10000", amount: 10000, app: "hdfc", provider: "hdfc", type: "cash" },
      { id: "sav_3", name: "groom clothes - 6682", amount: 10106, app: "hdfc", provider: "hdfc", type: "cash" },
    ]

    const expenses: Expense[] = [
      // Unrelated recent expenses (simulating first page of 20)
      ...Array.from({ length: 20 }, (_, i) => ({
        id: `exp_recent_${i}`,
        date: "2026-11-21",
        category: "Shopping",
        amount: 500,
        account: "HDFC Bank",
        note: `Recent item ${i}`,
      })),
      // Goal-linked expenses beyond the first 20
      { id: "exp_1", date: "2026-11-16", category: "Shopping", amount: 1913, account: "HDFC Bank", note: "vastram harda", goalId: "goal_3zt7dxqal" },
      { id: "exp_2", date: "2026-11-15", category: "Shopping", amount: 4550, account: "HDFC Bank", note: "killer jeans chachaji", goalId: "goal_3zt7dxqal" },
      { id: "exp_3", date: "2026-11-14", category: "Shopping", amount: 14145, account: "HDFC Bank", note: "for sujal clothes", goalId: "goal_3zt7dxqal" },
      { id: "exp_4", date: "2026-11-14", category: "Shopping", amount: 25000, account: "HDFC Bank", note: "for sherwani", goalId: "goal_3zt7dxqal" },
      { id: "exp_5", date: "2026-11-14", category: "Shopping", amount: 2300, account: "HDFC Bank", note: "haldi kurta", goalId: "goal_3zt7dxqal" },
      { id: "exp_6", date: "2026-11-14", category: "Shopping", amount: 5600, account: "HDFC Bank", note: "for sujal dress", goalId: "goal_3zt7dxqal" },
      { id: "exp_7", date: "2026-11-14", category: "Shopping", amount: 11500, account: "HDFC Bank", note: "devarkonda", goalId: "goal_3zt7dxqal" },
      { id: "exp_8", date: "2026-08-25", category: "Shopping", amount: 4300, account: "HDFC Bank", note: "Sujal's clothing", goalId: "goal_3zt7dxqal" },
    ]

    const progress = getGoalProgress(goal, savings, expenses)

    assert.equal(progress.linkedExpenses.length, 8)
    assert.equal(progress.totalSpent, 69308)
    assert.equal(progress.totalLinkedBacking, 30106)
    assert.equal(progress.netSaved, 99414)
    assert.equal(progress.pct, 100)
    assert.equal(progress.done, true)
    assert.equal(progress.backingPct, 31)
    assert.equal(progress.spentPct, 71)
  })

  await t.test("ignores expenses without matching goalId", () => {
    const goal: Goal = {
      id: "goal_a",
      name: "Goal A",
      category: "General",
      target: 10000,
      current: 2000,
      color: "bg-blue-500",
    }

    const expenses: Expense[] = [
      { id: "e1", date: "2026-11-01", category: "other", amount: 1000, account: "Bank", note: "matched", goalId: "goal_a" },
      { id: "e2", date: "2026-11-02", category: "other", amount: 5000, account: "Bank", note: "other goal", goalId: "goal_b" },
      { id: "e3", date: "2026-11-03", category: "other", amount: 3000, account: "Bank", note: "untagged" },
    ]

    const progress = getGoalProgress(goal, [], expenses)
    assert.equal(progress.linkedExpenses.length, 1)
    assert.equal(progress.totalSpent, 1000)
    assert.equal(progress.netSaved, 3000)
    assert.equal(progress.pct, 30)
    assert.equal(progress.done, false)
  })

  await t.test("getTotalSpentOnGoal sums only expenses matching goalId", () => {
    const expenses: Expense[] = [
      { id: "e1", date: "2026-11-01", category: "other", amount: 1200, account: "Bank", note: "a1", goalId: "g1" },
      { id: "e2", date: "2026-11-02", category: "other", amount: 800, account: "Bank", note: "a2", goalId: "g1" },
      { id: "e3", date: "2026-11-03", category: "other", amount: 500, account: "Bank", note: "b1", goalId: "g2" },
    ]
    assert.equal(getTotalSpentOnGoal("g1", expenses), 2000)
    assert.equal(getTotalSpentOnGoal("g2", expenses), 500)
    assert.equal(getTotalSpentOnGoal("g3", expenses), 0)
  })

  await t.test("getGoalSavingsBacking supports fallback linkedGoals", () => {
    const goal: Goal = {
      id: "g1",
      name: "Goal 1",
      category: "General",
      target: 50000,
      current: 0,
      color: "bg-blue-500",
    }
    const savings: Saving[] = [
      { id: "s1", name: "FD", amount: 15000, app: "hdfc", provider: "hdfc", type: "fd", linkedGoals: ["g1"] },
    ]
    const backing = getGoalSavingsBacking(goal, savings)
    assert.equal(backing.length, 1)
    assert.equal(backing[0].amount, 15000)
  })
})
