import {useState} from 'react'
export function HarvestDashboard(){
 const [rows,setRows]=useState([])
 async function loadHarvests(){setRows(await (await fetch('/harvests')).json())}
 async function saveHarvest(data){
 await fetch('/harvests',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(Object.fromEntries(data))})
 await loadHarvests()
 }
 return <main><form action={saveHarvest}><input name="orchard"/><input name="kg" type="number"/><button>Record harvest</button></form><button onClick={loadHarvests}>View harvests</button>{rows.map((row,i)=><p key={i}>{row.orchard} {row.kg} kg</p>)}</main>
}
