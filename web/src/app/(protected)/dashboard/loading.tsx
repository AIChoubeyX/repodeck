import s from "@/components/dashboard/workspace.module.css";
export default function Loading() {
  return (
    <div className={s.shell}>
      <p className={s.main} role="status">
        Loading your workspace…
      </p>
    </div>
  );
}
