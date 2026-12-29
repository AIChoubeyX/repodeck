let balance = 80
export function debit(fare:number) {
 if (fare > balance) throw Error("Insufficient funds")
 return balance -= fare
}
