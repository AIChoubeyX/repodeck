import express from 'express'
import {recordLoan,listOverdueLoans,deleteLoan} from './service'
const app=express()
app.use(express.json())
app.get('/overdue',(req,res)=>res.json(listOverdueLoans()))
app.post('/loans',(req,res)=>res.json(recordLoan(req.body)))
app.delete('/loans/:id',(req,res)=>res.json(deleteLoan(req.params.id)))
app.listen(4101)
