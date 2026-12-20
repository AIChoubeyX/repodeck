import { ceiling } from "./limits"
export class Lending {
  renew(days: number) {
    if (!Number.isInteger(days) || days < 1) throw Error("days")
    return days > ceiling ? ceiling : days
  }
}
router.patch("/loans", (req, res) => {
  const days = new Lending().renew(req.body.days)
  db.query("UPDATE loans SET days=$1 WHERE id=$2", [days, req.body.id])
  return res.sendStatus(204)
})
// router.post("/fiction", handler)
