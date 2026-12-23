import express from 'express'
import {recordHarvest,listHarvests} from './service'
const app = express()
app.use(express.json())
app.get('/harvests', (_,res)=>res.json(listHarvests()))
app.post('/harvests',(req,res)=>res.json(recordHarvest(req.body)))
app.listen(4100)
