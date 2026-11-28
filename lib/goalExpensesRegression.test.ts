import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"

const ROOT = path.resolve(__dirname, "..")

function findTsFiles(dir: string): string[] {
  const results: string[] = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      results.push(...findTsFiles(full))
    } else if (entry.isFile() && (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) && !entry.name.endsWith(".test.ts")) {
      results.push(full)
    }
  }
  return results
}

test("Goal-expense pagination regression guard", async (t) => {
  await t.test("every dashboard page computing goal progress loads all expenses when paginated", () => {
    const dashboardDir = path.join(ROOT, "app", "dashboard")
    const files = findTsFiles(dashboardDir)

    const pagesComputingGoalExpenses = files.filter((filePath) => {
      const content = fs.readFileSync(filePath, "utf-8")
      return (
        content.includes("getGoalProgress(") ||
        content.includes("getTotalSpentOnGoal(") ||
        content.includes(".goalId === goal.id")
      )
    })

    assert.ok(pagesComputingGoalExpenses.length >= 5, "Expected at least 5 dashboard pages computing goal progress")

    for (const filePath of pagesComputingGoalExpenses) {
      const content = fs.readFileSync(filePath, "utf-8")
      const relPath = path.relative(ROOT, filePath)
      assert.ok(
        content.includes("hasMoreExpenses") && content.includes("loadAllExpenses"),
        `${relPath} computes goal progress from expenses but does not check hasMoreExpenses + call loadAllExpenses(). ` +
          `Because expenses are initially paginated (INITIAL_PAGE_FETCH = 20), goal-linked expenses beyond the first 20 would be missed.`
      )
    }
  })
})
