export type Line = {sku:string, cents:number, count:number}
export function price(lines:Line[], member:boolean){
 let total=0
 for(const line of lines){
  if(!Number.isSafeInteger(line.count)||line.count<1)throw Error("Invalid quantity")
  if(!Number.isSafeInteger(line.cents)||line.cents<0)throw Error("Invalid price")
  total+=line.cents*line.count
 }
 return member?Math.round(total*0.9):total
}
