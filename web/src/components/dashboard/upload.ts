import { headers } from "./useDraft";
export async function upload(id: string, file: File) {
  if (
    file.size > 4194304 ||
    !["image/png", "image/jpeg", "image/webp"].includes(file.type)
  )
    throw Error();
  const data = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
  const res = await fetch("/api/v1/assets", {
    method: "POST",
    headers,
    body: JSON.stringify({ id, mime: file.type, data }),
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) throw Error();
  return (await res.json()) as {
    width: number;
    height: number;
    assetId: string;
  };
}
