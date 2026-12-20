const express=require("express")
const Database=require("better-sqlite3")
const db=new Database(":memory:")
db.exec(require("node:fs").readFileSync(__dirname+"/schema.sql","utf8"))
const app=express()
app.use(express.json())
app.post("/items",(req,res)=>{
 const {sku,quantity}=req.body
 if(typeof sku!=="string"||!Number.isInteger(quantity)||quantity<0)return res.sendStatus(400)
 db.prepare("INSERT OR REPLACE INTO items VALUES (?,?)").run(sku,quantity)
 res.sendStatus(201)
})
app.get("/items/:sku",(req,res)=>{
 const item=db.prepare("SELECT * FROM items WHERE sku=?").get(req.params.sku)
 if(!item)return res.sendStatus(404)
 res.json(item)
})
module.exports=app
