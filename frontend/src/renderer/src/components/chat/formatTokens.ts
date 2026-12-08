/** token 数的短写：1,000,000 → 1M；236,000 → 236k；950 → 950（上栏容量条 / session 菜单的元信息用） */
export function formatTokens(count: number): string {
  if (count >= 1_000_000) {
    const millions = count / 1_000_000
    return `${millions >= 10 ? Math.round(millions) : Math.round(millions * 10) / 10}M`
  }
  if (count >= 1_000) return `${Math.round(count / 1_000)}k`
  return String(Math.round(count))
}
