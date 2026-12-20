import type {Line} from "../domain/pricing"
const stock = new Map<string,number>([["book",20],["pen",100]])
export function reserve(lines:Line[]){
 const needed=new Map<string,number>()
 for(const {sku,count} of lines)needed.set(sku,(needed.get(sku)??0)+count)
 for(const [sku,count] of needed)if((stock.get(sku)??0)<count)throw Error("Out of stock")
 for(const [sku,count] of needed)stock.set(sku,(stock.get(sku)??0)-count)
}
