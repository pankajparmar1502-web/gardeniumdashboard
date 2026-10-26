import { queryOptions } from "@tanstack/react-query";
import { listExpenses } from "./finance.functions";
import { expenseInput, type Expense, type EXPENSE_FIRMS, type EXPENSE_CATEGORIES } from "./finance";
export function expensesQuery(from: string, to: string, firm?: typeof EXPENSE_FIRMS[number], category?: typeof EXPENSE_CATEGORIES[number]) {
  return queryOptions({ queryKey: ["expenses", from, to, firm, category], queryFn: async () => {
    const rows: Expense[] = [];
    for (let offset = 0; ; offset += 500) {
      const page = await listExpenses({ data: { from, to, firm, category, offset } });
      rows.push(...page.map((row) => ({ ...row, ...expenseInput.parse(row) })));
      if (page.length < 500) return rows;
    }
  } });
}