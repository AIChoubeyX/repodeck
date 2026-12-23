import {DatabaseSync} from 'node:sqlite'
const db=new DatabaseSync("loans.db")
db.exec("CREATE TABLE IF NOT EXISTS loans(id INTEGER PRIMARY KEY, book TEXT, due TEXT)")
export function recordLoan({book,due}){
 if(!book || !due) throw Error('Missing loan fields')
 return db.prepare("INSERT INTO loans(book,due) VALUES (?,?)").run(book,due)
}
export function listOverdueLoans(){return db.prepare("SELECT * FROM loans WHERE due < date('now')").all()}
export function deleteLoan(id){return db.prepare("DELETE FROM loans WHERE id=?").run(id)}
