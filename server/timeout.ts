export function withTimeout<T>(ms: number, label: string, fn: () => Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`${label} timed out after ${Math.round(ms / 1000)}s — try again`))
    }, ms)
    fn()
      .then(resolve, reject)
      .finally(() => clearTimeout(timer))
  })
}
