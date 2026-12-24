import sharp from "sharp";
import { z } from "zod";
const upload = z.strictObject({
  id: z.uuid(),
  mime: z.enum(["image/png", "image/jpeg", "image/webp"]),
  data: z.string().max(5592408),
});
export async function normalize(raw: unknown) {
  const { id, mime, data } = upload.parse(raw);
  const input = Buffer.from(data, "base64");
  if (input.length > 4194304 || input.toString("base64") !== data)
    throw Error();
  const image = sharp(input, { limitInputPixels: 12000000, failOn: "warning" });
  const meta = await image.metadata();
  if (
    "image/" + meta.format !== mime ||
    meta.width > 6000 ||
    meta.height > 6000 ||
    (meta.pages ?? 1) > 1
  )
    throw Error();
  const result = await image
    .rotate()
    .resize({
      width: 1600,
      height: 1600,
      fit: "inside",
      withoutEnlargement: true,
    })
    .png()
    .toBuffer({ resolveWithObject: true });
  if (result.data.length > 2097152) throw Error();
  return {
    id,
    encoded: result.data.toString("base64"),
    width: result.info.width,
    height: result.info.height,
  };
}
