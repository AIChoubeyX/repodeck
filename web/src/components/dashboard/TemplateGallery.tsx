"use client";

import { useId, useRef, useState } from "react";
import { LockKeyhole, Maximize2, X, ChevronDown } from "lucide-react";
import {
  templates,
  purposes,
  fonts,
  type Config,
} from "@/modules/projects/schema";
import { compose, premiumDesigns } from "@/modules/templates";
import { SlideView } from "./SlideView";
import s from "./project.module.css";

const sample: Config = {
  title: "Atlas Engine",
  subtitle: "Inside the routing architecture",
  count: 5,
  aspect: "16:9",
  font: fonts[0],
  purpose: purposes[0],
  template: templates[0],
};
const descriptions = {
  "Developer Minimal": "Violet accents on warm paper",
  "Midnight Terminal": "Mint type and a dark console",
  "Modern Corporate": "Deep navy and crisp teal details",
  "Bento Studio": "Modular blocks in citrus tones",
  "Editorial Pro": "Serif headlines and bold contrast",
  Blueprint: "Technical diagrams on cobalt",
  "Pitch Deck Pro": "Oversized type and vivid shapes",
  "Research Modern": "A quiet palette for data stories",
};
type Premium = (typeof premiumDesigns)[number];
type Design = Config["template"] | Premium;

function locked(name: Design): name is Premium {
  return premiumDesigns.some((design) => design === name);
}

function Cover({ name, config }: { name: Design; config: Config }) {
  if (locked(name))
    return (
      <div className={s.concept} data-design={name} aria-hidden>
        <span>01 / {name}</span>
        <strong>
          Atlas
          <br />
          Engine
        </strong>
        <i />
        <i />
        <i />
      </div>
    );
  const [slide] = compose(
    [
      {
        type: "title",
        title: config.title,
        items: [config.subtitle],
        notes: "",
        evidenceIds: [],
      },
    ],
    { ...config, template: name },
  );
  return (
    <SlideView
      slide={slide}
      width={config.aspect === "16:9" ? 1600 : 1200}
      height={900}
    />
  );
}

export function TemplateGallery({ config }: { config?: Config }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const [preview, setPreview] = useState<Design>(templates[0]);
  function card(name: Design) {
    const premium = locked(name);
    return (
      <article key={name} className={s.tile}>
        <button
          type="button"
          aria-label={"Preview " + name}
          className={s.preview}
          onClick={() => {
            setPreview(name);
            dialog.current?.showModal();
          }}
        >
          <Cover name={name} config={config ?? sample} />
          <span>
            <Maximize2 size={13} aria-hidden />
          </span>
        </button>
        <div className={s.caption}>
          {config && !premium ? (
            <label>
              <input
                type="radio"
                name="template"
                value={name}
                defaultChecked={config.template === name}
              />
              {name}
            </label>
          ) : (
            <strong>{name}</strong>
          )}
          <small>
            {premium ? (
              <>
                <LockKeyhole size={12} aria-hidden /> Premium concept
              </>
            ) : (
              "Free"
            )}
          </small>
        </div>
        <p>{descriptions[name]}</p>
      </article>
    );
  }
  const concepts = <div className={s.tiles}>{premiumDesigns.map(card)}</div>;
  return (
    <div className={s.gallery} data-compact={!!config}>
      <div className={s.tiles}>{templates.map(card)}</div>
      {config ? (
        <details>
          <summary>
            <LockKeyhole size={14} aria-hidden />
            Premium designs <ChevronDown size={14} aria-hidden />
          </summary>
          {concepts}
        </details>
      ) : (
        <>
          <h2>Premium concepts</h2>
          {concepts}
        </>
      )}
      <dialog ref={dialog} className={s.modal} aria-labelledby={title}>
        <header>
          <strong id={title}>{preview}</strong>
          <button
            type="button"
            aria-label="Close preview"
            onClick={() => dialog.current?.close()}
          >
            <X size={18} />
          </button>
        </header>
        <Cover name={preview} config={config ?? sample} />
        <p>
          {locked(preview)
            ? "Locked premium concept · Preview only"
            : "Free · " + descriptions[preview]}
        </p>
      </dialog>
    </div>
  );
}
