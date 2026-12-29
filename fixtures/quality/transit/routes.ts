import { issue } from "./passes"
declare const api: { post(path:string, fn:()=>number): void }
api.post("/passes", () => issue())
