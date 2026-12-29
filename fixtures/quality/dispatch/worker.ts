export function schedule(queue: { take(): Promise<string | undefined> }, deliver: (id: string) => Promise<void>) {
 return setInterval(async () => {
  const id = await queue.take()
  if (id) await deliver(id)
 }, 5000)
}
