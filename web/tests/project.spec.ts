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
createRoot(document.getElementById('root')).render(location.pathname==="/draft"?<Workspace active="/playground" member={member}><DraftViewer deck={deck} title={deck.title} repository={project.name}/></Workspace>:location.pathname==="/project"?<Workspace active="/playground" member={member}><ProjectSetup project={project} presentation={presentation} credits={member.credits} aiAvailable/></Workspace>:<ConfirmTerminal {...member} pending={location.pathname!=="/expired"} id="820e561a-2ec5-436b-b1e5-374120c3c2d6"/>)`,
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
    await expect(
      page.getByRole("heading", { name: "Orchard service" }),
    ).toBeVisible();
    const preview = page.getByRole("group", { name: "Slide preview" });
    await expect(preview).toContainText("Orchard");
    if (process.env.REPODECK_SCREENSHOTS === "1")
      await page.screenshot({
        path: "../.repodeck-local/quality/draft-title-" + width + ".png",
        fullPage: true,
      });
    await expect(
      page
        .getByRole("navigation", { name: "Slide thumbnails" })
        .getByRole("button"),
    ).toHaveCount(5);
    await expect(
      page.getByRole("button", { name: "Previous slide" }),
    ).toBeDisabled();
    await page.getByRole("button", { name: "Next slide" }).click();
    await expect(preview).toContainText("Inside");
    await expect(
      page.getByText("src/routes/orchard.ts:19").first(),
    ).toBeVisible();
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
