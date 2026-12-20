import { price, type Line } from "./domain/pricing"
import { reserve } from "./services/inventory"
const receipts = new Map<string,number>()
export function checkout(orderId:string,lines:Line[],member:boolean){
 if(receipts.has(orderId))return receipts.get(orderId)
 const amount=price(lines,member)
 reserve(lines)
 receipts.set(orderId,amount)
 return amount
}
