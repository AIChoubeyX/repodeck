import s from "@/components/dashboard/workspace.module.css";
export default function Loading() {
  return (
    <main className={s.shell} role="status" aria-label="Loading presentations">
      <div className={s.loading}>
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} />
        ))}
      </div>
    </main>
  );
}
