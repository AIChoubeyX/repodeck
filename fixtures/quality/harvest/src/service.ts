import { DatabaseSync } from "node:sqlite"
const db = new DatabaseSync("orchard.db")
db.exec("CREATE TABLE IF NOT EXISTS harvests (orchard TEXT, kg REAL)")
export function recordHarvest({orchard, kg}){
 if(!orchard || !(kg>0))throw Error('Invalid harvest')
 return db.prepare("INSERT INTO harvests VALUES (?,?)").run(orchard,kg)
}
export function listHarvests(){return db.prepare("SELECT * FROM harvests").all()}
