"use client"
import { useState } from "react"
const issues = [{id:1,title:"Broken link",closed:false},{id:2,title:"Update docs",closed:true}]
export default function IssueList(){
 const [query,setQuery]=useState("")
 const [openOnly,setOpenOnly]=useState(true)
 const visible=issues.filter(issue=>(!openOnly || !issue.closed) && issue.title.toLowerCase().includes(query.toLowerCase()))
 return <main><input aria-label="Search" value={query} onChange={e=>setQuery(e.target.value)}/>
 <label><input type="checkbox" checked={openOnly} onChange={e=>setOpenOnly(e.target.checked)}/>Open only</label>
 <ul>{visible.map(i=><li key={i.id}>{i.title}</li>)}</ul></main>
}
