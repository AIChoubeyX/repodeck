import { fonts } from "@/modules/projects/schema";
import type { Element, Deck } from "@/modules/presentation-documents/schema";
import { textLines } from "@/modules/templates";
import type { RefObject } from "react";
import s from "./viewer.module.css";
export function Properties({
  deck,
  item,
  update,
  remove,
  replace,
  input,
}: {
  deck: Deck;
  item: Element;
  update: (e: Element, group?: string) => void;
  remove: () => void;
  replace: () => void;
  input: RefObject<HTMLTextAreaElement | null>;
}) {
  const style = item.style;
  function format(change: Element["style"]) {
    update({ ...item, style: { ...style, ...change } });
  }
  const bold = (style.weight ?? 400) >= 600;
  const size = style.size ?? 24;
  return (
    <section className={s.props}>
      <h2>{item.type}</h2>
      {item.type === "image" ? (
        <>
          <button onClick={replace}>Replace image</button>
          <small>Aspect ratio locked</small>
        </>
      ) : item.type !== "text" ? (
        <label>
          Fill{" "}
          <input
            type="color"
            aria-label="Fill"
            value={style.fill ?? "#000000"}
            onChange={(e) => format({ fill: e.target.value })}
          />
        </label>
      ) : (
        <>
          <textarea
            ref={input}
            aria-label="Text content"
            value={item.content}
            maxLength={600}
            onChange={(e) =>
              update(
                {
                  ...item,
                  content: e.target.value,
                  edited: true,
                  evidenceIds: [],
                },
                "text:" + item.id,
              )
            }
          />
          {item.edited && <small>Edited text · unverified</small>}
          {textLines(item.content, item.width - 8, size, style.font).length *
            size *
            1.22 >
            item.height && (
            <small>
              Text will shrink to fit. Enlarge the box for a larger font.
            </small>
          )}
          <select
            aria-label="Font family"
            value={style.font ?? "Inter"}
            onChange={(e) => format({ font: e.target.value })}
          >
            {[...fonts, "monospace"].map((f) => (
              <option key={f}>{f}</option>
            ))}
          </select>
          <div className={s.tools}>
            <input
              type="number"
              aria-label="Font size"
              min={8}
              max={160}
              key={item.id + size}
              defaultValue={size}
              onBlur={(e) =>
                format({
                  size: Math.min(
                    160,
                    Math.max(8, Number(e.target.value) || size),
                  ),
                })
              }
              onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
              }}
            />
            <input
              type="color"
              aria-label="Text color"
              value={style.color ?? "#171727"}
              onChange={(e) => format({ color: e.target.value })}
            />
            <button
              aria-pressed={bold}
              onClick={() => format({ weight: bold ? 400 : 700 })}
            >
              <b>Bold</b>
            </button>
            <button
              aria-pressed={!!style.italic}
              onClick={() => format({ italic: !style.italic })}
            >
              <i>Italic</i>
            </button>
            {(["left", "center", "right"] as const).map((align) => (
              <button
                key={align}
                aria-pressed={(style.align ?? "left") === align}
                onClick={() => format({ align })}
              >
                {align}
              </button>
            ))}
          </div>
        </>
      )}
      <details open>
        <summary>Position & size</summary>
        <div className={s.coords}>
          {(["x", "y", "width", "height"] as const).map((k) => (
            <label key={k}>
              {k}
              <input
                key={item.id + item[k]}
                type="number"
                defaultValue={+item[k].toFixed(2)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") e.currentTarget.blur();
                }}
                onBlur={(e) => {
                  const n = Number(e.target.value);
                  const size = k === "width" || k === "height";
                  const limit = {
                    x: deck.width - item.width,
                    y: deck.height - item.height,
                    width: deck.width - item.x,
                    height: deck.height - item.y,
                  }[k];
                  const value = Math.min(limit, Math.max(size ? 1 : 0, n));
                  if (
                    !e.target.value ||
                    n === +item[k].toFixed(2) ||
                    item[k] === value
                  ) {
                    e.target.value = String(+item[k].toFixed(2));
                    return;
                  }
                  if (size && item.type === "image") {
                    const ratio = Math.min(
                      value / item[k],
                      (deck.width - item.x) / item.width,
                      (deck.height - item.y) / item.height,
                    );
                    update({
                      ...item,
                      width: item.width * ratio,
                      height: item.height * ratio,
                    });
                  } else update({ ...item, [k]: value });
                }}
              />
            </label>
          ))}
        </div>
        <label>
          Layer order
          <input
            type="number"
            min={0}
            max={9999}
            defaultValue={item.z}
            key={item.id + item.z}
            onBlur={(e) => {
              const z = Math.max(
                0,
                Math.min(9999, Math.round(Number(e.target.value))),
              );
              e.target.value = String(z);
              if (z !== item.z) update({ ...item, z });
            }}
          />
        </label>
      </details>
      <button onClick={remove}>Delete {item.type}</button>
    </section>
  );
}
