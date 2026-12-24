import { createRequire } from "node:module";
import { resolve } from "node:path";
import { mkdirSync } from "node:fs";
import sharp from "sharp";
import { PDFDocument } from "pdf-lib";
import { merge, snapshot } from "../src/modules/presentation-documents/save";
import { normalize } from "../src/modules/presentation-documents/image";
import { project, transfer } from "../src/modules/projects/schema";
import { input, assemble } from "../src/modules/generation/service";
import { story } from "../src/modules/generation/plan";
import { test, expect } from "@playwright/test";
import { build } from "esbuild";
import { readFileSync } from "node:fs";
let html: string, js: string;
test.beforeAll(async () => {
  const bundle = await build({
    stdin: {
      loader: "tsx",
      resolveDir: process.cwd(),
      contents: `
import {createRoot} from 'react-dom/client'
import {Workspace} from './src/components/dashboard/Workspace'
import {ProjectSetup} from './src/components/dashboard/ProjectSetup'
import {DraftViewer} from './src/components/dashboard/DraftViewer'
import {documentSchema} from './src/modules/presentation-documents/schema'
import {compose} from './src/modules/templates'
import {ConfirmTerminal} from './src/components/dashboard/ConfirmTerminal'
const member={name:"Alex Rivera",email:"alex@example.test",credits:location.search==="?zero"?0:3}
const project={name:"orchard-service",languages:["TypeScript","SQL"],frameworks:["Express"],coverage:{selected:17,total:22},findings:[{title:"GET /orchards",path:"src/routes/orchard.ts",line:19},{title:"Executes a SQL operation",path:"src/routes/orchard.ts",line:1}]}
project.metrics={version:2,eligible:20,selected:17,analyzed:16,partial:1,excluded:2,warnings:["One module outside selection."],modules:["src","db"],groups:["Routing","Storage"],imports:["src/index.ts -> src/routes/orchard.ts","src/routes/orchard.ts -> src/db/query.ts"]}
if(location.pathname==="/project")project.findings.push(...["Declares recordHarvest","Declares listHarvests","Creates an Express application","Read records using SQL","Write records using SQL","POST /harvests"].map((title,i)=>({title,path:"src/routes/orchard.ts",line:25+i})));
const presentation={id:"fixture",title:"Orchard service",config:null}
const aspect=location.search==="?compact"?"4:3":"16:9"
const config={aspect,title:"Orchard service",font:"Inter",subtitle:"Mapping the API and storage layer",count:5,purpose:"Technical project overview",template:aspect==="4:3"?"Modern Corporate":location.search==="?dark"?"Midnight Terminal":"Developer Minimal"}
const plan=[
 ["title",config.title,[config.subtitle],[]],
 ["overview","Inside the service",["Express HTTP routes","SQL database migrations"],["a","b"]],
 ["stack","Project stack",["TypeScript","Express","SQL"],["a","b"]],
 ["architecture","Request dependencies",project.metrics.imports,["a","b"]],
 ["conclusion","What to review",["Inspect the API handler","Verify the migration"],["a","b"]]
].map(([type,title,items,evidenceIds])=>({type,title,items,evidenceIds,notes:"Review the orchard route handler and database migration in the repository."}))
const {count,...settings}=config
const deck=documentSchema.parse({...settings,id:"820e561a-2ec5-436b-b1e5-374120c3c2d6",projectId:"720e561a-2ec5-436b-b1e5-374120c3c2d6",createdAt:"2026-04-01T00:00:00Z",updatedAt:"2026-04-01T00:00:00Z",version:1,width:aspect==="4:3"?1200:1600,height:900,mode:"deterministic",slides:compose(plan,config),evidence:project.findings.map((f,i)=>({...f,id:i>1?"f"+i:i?"b":"a"})),revision:1})
createRoot(document.getElementById('root')).render(location.pathname==="/draft"?<Workspace editor active="/playground" member={member}><DraftViewer deck={window.savedDeck??deck} title={deck.title} repository={project.name}/></Workspace>:location.pathname==="/project"?<Workspace active="/playground" member={member}><ProjectSetup project={project} presentation={presentation} credits={member.credits} aiAvailable/></Workspace>:<ConfirmTerminal {...member} pending={location.pathname!=="/expired"} id="820e561a-2ec5-436b-b1e5-374120c3c2d6"/>)`,
    },
    jsx: "automatic",
    bundle: true,
    write: false,
    outdir: "unused",
    define: { "process.env.NODE_ENV": '"production"' },
    plugins: [
      {
        name: "offline",
        setup(b) {
          b.onResolve(
            {
              filter:
                /^(next\/link|next\/navigation|@\/modules\/auth\/LogoutButton)$/,
            },
            (a) => ({ path: a.path, namespace: "mock" }),
          );
          b.onLoad({ filter: /.*/, namespace: "mock" }, () => ({
            loader: "tsx",
            resolveDir: process.cwd(),
            contents:
              "export const useRouter=()=>({refresh:()=>{}});export default p=><a {...p}/>;export const LogoutButton=p=><button {...p}>Sign out</button>",
          }));
        },
      },
    ],
  });
  js = bundle.outputFiles.find((f) => f.path.endsWith(".js"))!.text;
  const css = bundle.outputFiles.find((f) => f.path.endsWith(".css"))!.text;
  const font = readFileSync(
    "node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2",
    "base64",
  );
  html = `<!doctype html><meta name="viewport" content="width=device-width"><style>@font-face{font-family:"Inter Variable";src:url(data:font/woff2;base64,${font});font-weight:100 900}${readFileSync("node_modules/tailwindcss/preflight.css", "utf8")}${readFileSync("src/app/globals.css", "utf8").replace('@import "tailwindcss";', "")}${css}</style><div id="root"></div>`;
});

for (const width of [1440, 820, 390])
  test("project and terminal confirmation " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 930 });
    const requests: unknown[] = [];
    await page.route("http://workspace.test/**", (route) => {
      const request = route.request();
      if (request.method() === "POST") {
        requests.push([
          new URL(request.url()).pathname,
          request.headers()["x-repodeck-request"],
          request.postDataJSON(),
        ]);
        return route.fulfill({ json: { ok: true } });
      }
      return route.fulfill({ contentType: "text/html", body: html });
    });
    async function open(view: string) {
      await page.goto("http://workspace.test/" + view);
      await page.addScriptTag({ content: js });
      await expect(page.locator("h1")).toBeVisible();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
      if (view === "project" || view === "connect")
        if (process.env.REPODECK_SCREENSHOTS === "1")
          await page.screenshot({
            path: "../.repodeck-local/quality/" + view + "-" + width + ".png",
            fullPage: true,
          });
    }
    await open("project");
    await page.getByText("Inspect source findings").click();
    await expect(page.getByText("src/routes/orchard.ts:19")).toBeVisible();
    await page.getByLabel("Presentation title").fill("New title");
    await page.getByLabel("Number of slides").selectOption("12");
    await page.getByRole("button", { name: "Save configuration" }).click();
    await expect(page.getByRole("status")).toContainText("Configuration saved");
    expect(requests[0]).toEqual([
      "/api/v1/presentations",
      "session",
      {
        action: "save",
        id: "fixture",
        config: {
          title: "New title",
          subtitle: "",
          count: 12,
          font: "Inter",
          template: "Developer Minimal",
          aspect: "16:9",
          purpose: "Technical project overview",
        },
      },
    ]);
    await open("connect");
    const id = "820e561a-2ec5-436b-b1e5-374120c3c2d6";
    await expect(page.getByText(id)).toBeVisible();
    const approve = page.getByRole("button", { name: "Approve" });
    await expect(approve).toBeDisabled();
    await page.getByRole("checkbox").check();
    await approve.click();
    await expect(page.locator("h1")).toHaveText("Terminal approved");
    expect(requests[1]).toEqual([
      "/api/v1/cli/decision",
      "session",
      { id, approve: true },
    ]);
    await open("reject");
    await page.getByRole("button", { name: "Reject" }).click();
    await expect(page.locator("h1")).toHaveText("Request rejected");
    expect(requests[2]).toEqual([
      "/api/v1/cli/decision",
      "session",
      { id, approve: false },
    ]);
    await open("expired");
    await expect(approve).toHaveCount(0);
    expect(requests).toHaveLength(3);
  });

test("generation approval, explicit retry after provider failure, and zero credits", async ({
  page,
}) => {
  const requests: unknown[] = [];
  await page.route("https://workspace.test/**", (route) => {
    if (route.request().method() === "POST") {
      const request = route.request();
      expect(new URL(request.url()).pathname).toBe("/api/v1/generate");
      expect(request.headers()["x-repodeck-request"]).toBe("session");
      requests.push(request.postDataJSON());
      return route.fulfill({
        json:
          requests.length === 1
            ? { ok: false, error: "Provider unavailable." }
            : { ok: true },
      });
    }
    return route.fulfill({ contentType: "text/html", body: html });
  });
  await page.goto("https://workspace.test/project");
  await page.addScriptTag({ content: js });
  await page.getByText("Inspect scan details").click();
  await expect(page.getByText("Excluded files")).toBeVisible();
  const submit = page.getByRole("button", { name: "Generate presentation" });
  await expect(submit).toBeDisabled();
  await page.getByLabel("Number of slides").selectOption("8");
  await page.getByLabel("Generation mode").selectOption("ai");
  await page.getByLabel(/I reviewed/).check();
  await expect(submit).toBeDisabled();
  await page.getByLabel(/I approve sharing/).check();
  await submit.click();
  await expect(page.getByRole("status")).toContainText("Provider unavailable");
  expect(requests).toHaveLength(1);
  await page.getByLabel("Generation mode").selectOption("deterministic");
  await expect(submit).toBeDisabled();
  await page.getByLabel(/I approve spending/).check();
  await submit.click();
  await expect(page.getByRole("status")).toContainText("Draft saved");
  expect(requests).toEqual(
    ["ai", "deterministic"].map((mode) => ({
      mode,
      id: "fixture",
      requestId: expect.any(String),
      reviewed: true,
      consent: true,
      config: expect.objectContaining({ count: 8, title: "Orchard service" }),
    })),
  );
  await page.goto("https://workspace.test/project?zero");
  await page.addScriptTag({ content: js });
  await expect(page.getByText(/Upgrade required/)).toBeVisible();
  await expect(submit).toHaveCount(0);
});
for (const [width, query] of [
  [1440, ""],
  [820, "?compact"],
  [390, "?dark"],
] as const)
  test("isolated generated draft " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 930 });
    await page.route("https://workspace.test/**", (r) =>
      r.fulfill({ contentType: "text/html", body: html }),
    );
    await page.goto("https://workspace.test/draft" + query);
    await page.addScriptTag({ content: js });
    await expect(page.getByLabel("Presentation title")).toHaveValue(
      "Orchard service",
    );
    const preview = page.getByRole("group", { name: "Slide preview" });
    await expect(preview).toContainText("Orchard");
    if (process.env.REPODECK_SCREENSHOTS === "1")
      await page.screenshot({
        path: "../.repodeck-local/quality/draft-title-" + width + ".png",
        fullPage: true,
      });
    if (width === 390)
      await expect(page.getByText(/larger screen/)).toBeVisible();
    else
      await expect(
        page
          .getByRole("navigation", { name: "Slide thumbnails" })
          .getByRole("button", { name: /^Slide \d+,/ }),
      ).toHaveCount(5);
    await expect(
      page.getByRole("button", { name: "Previous slide" }),
    ).toBeDisabled();
    await page.getByRole("button", { name: "Next slide" }).click();
    await expect(preview).toContainText("Inside");
    if (width > 390) {
      await page.getByRole("button", { name: "Evidence", exact: true }).click();
      await expect(
        page.getByText("src/routes/orchard.ts:19").first(),
      ).toBeVisible();
      await page.getByRole("button", { name: "Evidence", exact: true }).click();
    }
    if (width === 390) {
      for (let i = 0; i < 2; i++)
        await page.getByRole("button", { name: "Next slide" }).click();
    } else
      await page.getByRole("button", { name: "Slide 4, architecture" }).click();
    await expect(preview).toContainText("Request");
    await expect(preview).toContainText("src/routes/orchard.ts");
    await page.evaluate(() => document.fonts.ready);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    const box = await preview.boundingBox();
    expect(box!.width / box!.height).toBeCloseTo(
      width === 820 ? 4 / 3 : 16 / 9,
      2,
    );
    if (process.env.REPODECK_SCREENSHOTS === "1")
      await page.screenshot({
        path: "../.repodeck-local/quality/draft-" + width + ".png",
        fullPage: true,
      });
    await page.keyboard.press("ArrowRight");
    await expect(
      page.getByRole("button", { name: "Next slide" }),
    ).toBeDisabled();
    await expect(preview).toContainText("What");
  });

test("owned draft edits persist and both downloads avoid generation", async ({
  page,
}) => {
  const requireLocal = createRequire(resolve("package.json"));
  const { preview } = requireLocal("../cli/dist/init.js");
  const payload = transfer.parse(
    preview(resolve("../fixtures/quality/harvest")),
  );
  const { fingerprint, ...fields } = payload;
  expect(fingerprint).toHaveLength(64);
  const source = project.parse({ ...fields, id: crypto.randomUUID() });
  const request = input.parse({
    id: crypto.randomUUID(),
    requestId: crypto.randomUUID(),
    mode: "deterministic",
    consent: true,
    reviewed: true,
    config: {
      title: "Orchard harvests",
      subtitle: "",
      count: 5,
      font: "Inter",
      aspect: "16:9",
      template: "Developer Minimal",
      purpose: "Technical project overview",
    },
  });
  const { plan, evidence } = story(source, request.config);
  let saved = assemble(request, source, plan, evidence);
  const files = new Map<string, Buffer>();
  const calls: string[] = [];
  await page.setViewportSize({ width: 1540, height: 1000 });
  await page.route("https://workspace.test/**", async (r) => {
    const req = r.request(),
      url = new URL(req.url());
    if (url.pathname === "/draft")
      return r.fulfill({ contentType: "text/html", body: html });
    calls.push(url.pathname);
    if (url.pathname === "/api/v1/draft") {
      const data = snapshot.parse(req.postDataJSON());
      const next = merge(saved, data);
      if (!next) return r.fulfill({ status: 409 });
      saved = next;
      return r.fulfill({ json: { ok: true } });
    }
    if (url.pathname === "/api/v1/assets") {
      if (req.method() === "POST") {
        const file = await normalize(req.postDataJSON());
        expect(file.id).toBe(saved.id);
        const assetId = crypto.randomUUID();
        files.set(assetId, Buffer.from(file.encoded, "base64"));
        return r.fulfill({
          json: { assetId, width: file.width, height: file.height },
        });
      }
      const image = files.get(url.searchParams.get("id")!);
      if (image && url.searchParams.get("deck") === saved.id)
        return r.fulfill({ contentType: "image/png", body: image });
    }
    return r.fulfill({ status: 404 });
  });
  page.on("pageerror", (e) => console.log(e.message.slice(0, 160)));
  page.setDefaultTimeout(18000);
  async function render() {
    await page.evaluate(
      (deck) => Object.assign(window, { savedDeck: deck }) && true,
      saved,
    );
    await page.addScriptTag({ content: js });
  }
  await page.goto("https://workspace.test/draft");
  await render();
  const canvas = page.getByRole("group", { name: "Slide preview" });
  const title = "Harvest log";
  await canvas
    .locator("text")
    .filter({ hasText: /Orchard\s*harvests/ })
    .first()
    .locator("tspan")
    .first()
    .dblclick();
  if (process.env.REPODECK_PHASE7)
    await page.screenshot({ path: "../.repodeck-local/phase7/text.png" });
  await page.getByLabel("Text content").fill(title);
  await page.getByRole("button", { name: "Italic", exact: true }).click();
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await page.getByLabel("Slide 1 actions").click();
  await page.getByRole("button", { name: "Blank after" }).click();
  await page.getByRole("button", { name: "+ Text", exact: true }).click();
  await page.getByLabel("Text content").fill("Harvest review");
  async function upload(color: string) {
    const buffer = await sharp({
      create: { width: 460, height: 172, channels: 4, background: color },
    })
      .composite([
        {
          input: Buffer.from(
            '<svg width="460" height="172"><circle cx="95" cy="85" r="50" fill="#ffe096"/><path d="M190 50H410M190 85H375M190 120H340" stroke="white" stroke-width="14"/></svg>',
          ),
        },
      ])
      .png()
      .toBuffer();
    await page
      .locator("input[type=file]")
      .setInputFiles({ name: "mark.png", mimeType: "image/png", buffer });
  }
  await upload("#246052");
  await expect(canvas.locator("image")).toHaveCount(1);
  const first = await canvas.locator("image").getAttribute("href");
  await page.getByRole("button", { name: "Replace image" }).click();
  await upload("#5344ac");
  await expect(canvas.locator("image")).not.toHaveAttribute("href", first!);
  if (process.env.REPODECK_PHASE7) {
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: "../.repodeck-local/phase7/image.png" });
  }
  const box = await canvas.locator("image").boundingBox();
  await page.mouse.move(box!.x + 20, box!.y + 20);
  await page.mouse.down();
  await page.mouse.move(box!.x + 20, box!.y + 145, { steps: 5 });
  await page.mouse.up();
  await page.getByLabel("Slide 2 actions").click();
  await page.getByRole("button", { name: "Move down" }).click();
  await expect
    .poll(
      () =>
        saved.slides[2]?.elements.some((e) => e.type === "image" && e.y > 110),
      { timeout: 15000 },
    )
    .toBeTruthy();
  expect(
    saved.slides[0].elements.some(
      (e) =>
        e.content === title &&
        e.edited &&
        e.style.italic &&
        !e.evidenceIds.length,
    ),
  ).toBe(true);
  await page.reload();
  await render();
  await expect(canvas).toContainText(/Harvest\s*log/);
  await page.getByRole("button", { name: "Slide 3, blank" }).click();
  await expect(canvas.locator("image")).toHaveCount(1);
  const out = "../.repodeck-local/phase6";
  if (process.env.REPODECK_SCREENSHOTS === "1") {
    mkdirSync(out, { recursive: true });
    await canvas.locator("image").click();
    await page.screenshot({ path: out + "/editor.png", fullPage: true });
    await page.getByRole("button", { name: "Slide 1, title" }).click();
    await canvas.locator("text").filter({ hasText: title }).first().click();
    await page.screenshot({ path: out + "/text.png", fullPage: true });
  }
  for (const format of ["PDF", "PPTX"]) {
    if (format === "PPTX") await page.keyboard.press("Escape");
    const pending = page.waitForEvent("download", { timeout: 20000 });
    await page.locator("summary").filter({ hasText: "Export" }).click();
    await page.getByRole("button", { name: "Download " + format }).click();
    const file = await pending;
    const data = readFileSync(await file.path());
    if (format === "PDF") {
      const pdf = await PDFDocument.load(data);
      expect(pdf.getPageCount()).toBe(6);
      expect(pdf.getPage(0).getSize()).toEqual({ width: 960, height: 540 });
    } else {
      const zip = await requireLocal("jszip").loadAsync(data);
      expect(
        Object.keys(zip.files).filter((n) =>
          /^ppt\/slides\/slide\d+\.xml$/.test(n),
        ),
      ).toHaveLength(6);
      expect(await zip.file("ppt/slides/slide1.xml").async("string")).toContain(
        title,
      );
      expect(await zip.file("ppt/slides/slide3.xml").async("string")).toContain(
        "<p:pic>",
      );
      expect(zip.file("ppt/notesSlides/notesSlide1.xml")).toBeTruthy();
    }
    if (process.env.REPODECK_SCREENSHOTS === "1")
      await file.saveAs(out + "/" + file.suggestedFilename());
  }
  expect(new Set(calls)).toEqual(new Set(["/api/v1/draft", "/api/v1/assets"]));
});

test("editor fit, zoom, presentation keyboard and exit", async ({ page }) => {
  await page.route("https://workspace.test/**", (r) =>
    r.fulfill({ contentType: "text/html", body: html }),
  );
  await page.goto("https://workspace.test/draft");
  await page.addScriptTag({ content: js });
  const canvas = page.getByRole("group", { name: "Slide preview" });
  for (const [width, height] of [
    [1280, 720],
    [1366, 768],
    [1440, 900],
    [1920, 1080],
  ]) {
    await page.setViewportSize({ width, height });
    await expect(canvas).toBeInViewport({ ratio: 0.98 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
  }
  await page.getByTitle("Zoom in").click();
  await expect(page.getByTitle("Reset zoom")).toHaveText("125%");
  await page.getByTitle("Fit to screen").click();
  await expect(page.getByTitle("Reset zoom")).toHaveText("100%");
  await page.getByRole("button", { name: "Present", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Presentation mode" });
  await expect(dialog).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await expect(dialog).toContainText("Inside");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});
