import { assess } from "../src/modules/generation/quality";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { assemble, input } from "../src/modules/generation/service";
import { story } from "../src/modules/generation/plan";
import { transfer, project } from "../src/modules/projects/schema";
import { test, expect } from "@playwright/test";
import { build } from "esbuild";
import { readFileSync } from "node:fs";
import { compose } from "../src/modules/templates";
import {
  templates,
  aspects,
  type Config,
} from "../src/modules/projects/schema";
import {
  documentSchema,
  type PlanSlide,
} from "../src/modules/presentation-documents/schema";

const content: PlanSlide[] = [
  [
    "title",
    "Orchard API",
    ["A technical tour of the harvest tracking service"],
  ],
  [
    "overview",
    "Following a harvest",
    [
      "Orchard teams record each harvest",
      "Reports group weights by orchard",
      "Search returns individual harvest records",
    ],
  ],
  [
    "stack",
    "Technology stack",
    ["TypeScript", "Express", "PostgreSQL", "Vitest"],
  ],
  [
    "architecture",
    "Module imports",
    [
      "src/server.ts -> src/router.ts",
      "src/router.ts -> src/harvest.ts",
      "src/harvest.ts -> src/db.ts",
    ],
  ],
  [
    "feature",
    "Harvest records",
    [
      "Register a batch",
      "Filter by date",
      "Compare weights",
      "Export a report",
    ],
  ],
  [
    "conclusion",
    "What we covered",
    ["From a single harvest record to a season of orchard reports."],
  ],
].map(
  ([type, title, items]) =>
    ({ type, title, items, notes: "", evidenceIds: [] }) as PlanSlide,
);

let js: string;
test.beforeAll(async () => {
  js = (
    await build({
      stdin: {
        loader: "tsx",
        resolveDir: process.cwd(),
        contents: `
 import {createRoot} from "react-dom/client"
 import {SlideView} from "./src/components/dashboard/SlideView"
 const {slides,width}=window.data
 createRoot(document.getElementById("root")).render(slides.map(s=><SlideView key={s.id} slide={s} width={width} height={900}/>))
 `,
      },
      jsx: "automatic",
      bundle: true,
      write: false,
      define: { "process.env.NODE_ENV": '"production"' },
    })
  ).outputFiles[0].text;
});

for (const aspect of aspects)
  for (const template of templates) {
    test(template + " " + aspect, async ({ page }) => {
      const config: Config = {
        aspect,
        template,
        title: "Orchard API",
        subtitle: "",
        purpose: "Technical project overview",
        count: 5,
        font: "Inter",
      };
      const width = aspect === "16:9" ? 1600 : 1200;
      const font = readFileSync(
        "node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2",
        "base64",
      );
      await page.setViewportSize({ width: 1320, height: 720 });
      await page.setContent(
        `<style>@font-face{font-family:"Inter Variable";src:url(data:font/woff2;base64,${font});font-weight:100 900}body{margin:0;background:#18181d}#root{display:grid;grid-template-columns:1fr 1fr;gap:16px;padding:16px}</style><div id="root"></div>`,
      );
      for (const stress of [false, true]) {
        const plan = stress
          ? content.map((s) => ({
              ...s,
              title: "W".repeat(120),
              items:
                s.type === "title"
                  ? ["W".repeat(240)]
                  : Array(4).fill(
                      s.type === "architecture"
                        ? "a.ts -> " + "W".repeat(92)
                        : "W".repeat(100),
                    ),
            }))
          : content;
        const slides = compose(plan, config);
        const timestamp = "2026-01-01T00:00:00Z";
        const doc = documentSchema.parse({
          version: 1,
          id: crypto.randomUUID(),
          projectId: crypto.randomUUID(),
          title: plan[0].title,
          subtitle: plan[0].items[0],
          purpose: config.purpose,
          template,
          aspect,
          width,
          height: 900,
          font: config.font,
          mode: "deterministic",
          slides,
          evidence: [],
          revision: 1,
          createdAt: timestamp,
          updatedAt: timestamp,
        });
        const elements = slides.flatMap((s) => s.elements);
        expect(new Set(elements.map((el) => el.id)).size).toBe(elements.length);
        for (const el of elements) {
          if (
            el.x < 0 ||
            el.y < 0 ||
            el.width <= 0 ||
            el.height <= 0 ||
            el.x + el.width > width ||
            el.y + el.height > 900
          )
            throw Error("Out of bounds: " + el.id);
        }
        await page.evaluate(
          (data) => {
            Object.assign(window, { data });
            document.body.innerHTML = '<div id="root"></div>';
          },
          { slides: doc.slides, width },
        );
        await page.addScriptTag({ content: js });
        await expect(page.getByRole("img")).toHaveCount(slides.length);
        await page.evaluate(() => document.fonts.ready);
        const overflow = await page.evaluate(
          (elements) =>
            elements
              .filter((el) => {
                if (el.type !== "text") return false;
                const box = document
                  .querySelector<SVGTextElement>(
                    `[data-element="${el.id}"] text`,
                  )!
                  .getBBox();
                return (
                  box.x < el.x - 2 ||
                  box.y < el.y - 2 ||
                  box.x + box.width > el.x + el.width + 2 ||
                  box.y + box.height > el.y + el.height + 2
                );
              })
              .map((el) => ({
                el,
                box: DOMRect.fromRect(
                  document
                    .querySelector<SVGTextElement>(
                      `[data-element="${el.id}"] text`,
                    )!
                    .getBBox(),
                ).toJSON(),
              })),
          elements,
        );
        expect(overflow).toEqual([]);
        if (!stress)
          if (process.env.REPODECK_SCREENSHOTS === "1")
            await page.screenshot({
              path:
                "../.repodeck-local/quality/" +
                template.replaceAll(" ", "-") +
                "-" +
                width +
                ".png",
              fullPage: true,
            });
      }
    });
  }

test("compiled CLI to real generated fixture slides", async ({ page }) => {
  const local = createRequire(resolve("package.json"));
  const { preview } = local("../cli/dist/init.js");
  for (const [index, fixture] of [
    "quality/harvest",
    "quality/loans",
    "quality/forecast",
    "quality/expenses",
    "quality/heldout",
  ].entries()) {
    const source = transfer.parse(preview(resolve("../fixtures", fixture)));
    const { fingerprint, ...data } = source;
    expect(fingerprint).toHaveLength(64);
    const verified = project.parse({ ...data, id: crypto.randomUUID() });
    const request = input.parse({
      id: crypto.randomUUID(),
      requestId: crypto.randomUUID(),
      consent: true,
      reviewed: true,
      mode: "deterministic",
      config: {
        title: [
          "Orchard harvests",
          "Library loans",
          "Bike rental demand",
          "Expense totals",
          "Shipment filter",
        ][index],
        subtitle: "",
        count: 5,
        template: templates[index % 3],
        purpose:
          index === 2 ? "Research project" : "Technical project overview",
        aspect: "16:9",
        font: "Inter",
      },
    });
    const { plan, evidence } = story(verified, request.config);
    const deck = assemble(request, verified, plan, evidence);
    assess(plan, plan, deck);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.setContent(
      '<style>body{margin:0;background:#18181d}#root{display:grid;grid-template-columns:1fr 1fr;gap:16px;padding:16px}</style><div id="root"></div>',
    );
    await page.evaluate((data) => {
      Object.assign(window, { data });
    }, deck);
    await page.addScriptTag({ content: js });
    await expect(page.getByRole("img")).toHaveCount(5);
    if (process.env.REPODECK_SCREENSHOTS === "1")
      await page.screenshot({
        path: "../.repodeck-local/quality/generated-" + source.name + ".png",
        fullPage: true,
      });
  }
});
