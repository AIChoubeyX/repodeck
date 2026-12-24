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
import {Workspace,Account} from './src/components/dashboard/Workspace'
import {Dashboard} from './src/components/dashboard/Dashboard'
import {ConnectGuide} from './src/components/dashboard/ConnectGuide'
import {SampleDeck} from './src/components/dashboard/SampleDeck'
import {compose} from './src/modules/templates'
import {TemplateGallery} from './src/components/dashboard/TemplateGallery'
const offline=location.search==='?offline'
const records=['configuration','draft','completed'].map((status,i)=>({id:String(i),projectId:"project-"+i,title:["New project","Release notes","Annual review"][i],repository:["studio","api","portal"][i],status,updatedAt:"2026-04-0"+(i+1)+"T12:00:00Z",slideCount:i?10:null}))
for(const record of records.slice(1)){
 const config={title:record.title,subtitle:record.repository,aspect:"16:9",template:record.status==="draft"?"Midnight Terminal":"Modern Corporate",font:"Inter",purpose:"Technical project overview"}
 record.cover=compose([{type:"title",title:record.title,items:[config.subtitle],notes:"",evidenceIds:[]}],config)[0]
}
const member={name:"Alex Rivera",email:"alex@example.test",credits:offline?null:location.search==='?zero'?0:3}
createRoot(document.getElementById('root')).render(<Workspace active={location.pathname+(location.search==='?view=templates'?location.search:'')} member={member}>{location.search==='?view=templates'?<><h1>Templates</h1><p style={{margin:"8px 0 28px"}}>Preview the designs available when setting up a presentation.</p><TemplateGallery/></>:location.pathname==='/dashboard'?<Dashboard name={member.name} credits={member.credits} presentations={offline?null:location.search==='?data'?records:[]}/>:location.pathname==='/new'?<ConnectGuide/>:location.pathname==='/account'?<Account member={member}/>:<SampleDeck/>}</Workspace>)`,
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
  test("isolated member views " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.route("http://workspace.test/**", (r) =>
      r.fulfill({ contentType: "text/html", body: html }),
    );
    for (const view of [
      "dashboard",
      "account",
      "sample",
      "new",
      "dashboard?data",
      "dashboard?offline",
    ]) {
      await page.goto("http://workspace.test/" + view);
      await page.addScriptTag({ content: js });
      await expect(page.locator("h1")).toBeVisible();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
      if (view.includes("offline")) {
        await expect(page.getByText(/balance is unavailable/)).toBeVisible();
        continue;
      }
      if (process.env.REPODECK_SCREENSHOTS === "1")
        await page.screenshot({
          path:
            "../.repodeck-local/phase5/" +
            view.replace("?", "-") +
            "-" +
            width +
            ".png",
          fullPage: true,
        });
      if (view === "new")
        await expect(
          page.getByRole("link", { name: "View drafts" }),
        ).toHaveAttribute("href", "/dashboard?view=draft");
      if (view === "dashboard")
        await expect(page.getByText(/No presentations yet/)).toBeVisible();
      if (view === "account")
        await expect(page.getByText("alex@example.test")).toBeVisible();
      if (view === "sample") {
        await page
          .getByLabel("Presentation title", { exact: true })
          .fill("Example deck");
        await expect(page.getByLabel("Slide preview")).toContainText(
          "Example deck",
        );
        await page.getByRole("button", { name: "Next slide" }).click();
        await expect(
          page.getByRole("button", { name: "Previous slide" }),
        ).toBeEnabled();
      }
    }
  });

test("dashboard filters, search, sort, credits, and new presentation route", async ({
  page,
}) => {
  await page.route("http://workspace.test/**", (r) =>
    r.fulfill({ contentType: "text/html", body: html }),
  );
  await page.goto("http://workspace.test/dashboard?data");
  await page.addScriptTag({ content: js });
  const rows = page.getByRole("article");
  await expect(rows).toHaveCount(3);
  await expect(rows.first()).toContainText("Annual review");
  await page.getByLabel("Sort by last edited").selectOption("oldest");
  await expect(rows.first()).toContainText("New project");
  await page.getByRole("button", { name: "Drafts" }).click();
  await expect(rows).toHaveCount(1);
  await expect(
    rows.locator('a[href="/playground/project-1"]').first(),
  ).toHaveAttribute("href", "/playground/project-1");
  await page.getByRole("button", { name: "Completed" }).click();
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("Annual review");
  await page.getByRole("button", { name: "All presentations" }).click();
  const input = page.getByRole("searchbox");
  await input.fill("API");
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("Release notes");
  await input.fill("review");
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("portal");
  await page.getByLabel("Actions for Annual review").click();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(rows).toHaveCount(1);
  await expect(page.locator("header")).toContainText("3");
  await page.getByRole("link", { name: "New presentation" }).last().click();
  await expect(page).toHaveURL("http://workspace.test/new");
  await page.addScriptTag({ content: js });
  await expect(
    page.getByRole("button", { name: "Copy repodeck init" }),
  ).toBeVisible();
  await page.goto("http://workspace.test/dashboard?zero");
  await page.addScriptTag({ content: js });
  await expect(page.getByText(/no credits left/)).toBeVisible();
  await expect(page.locator("header")).toContainText("0");
});

test("workspace preferences, sidebar and template previews", async ({
  page,
}) => {
  await page.route("http://workspace.test/**", (r) =>
    r.fulfill({ contentType: "text/html", body: html }),
  );
  await page.goto("http://workspace.test/dashboard?data");
  await page.addScriptTag({ content: js });
  await page.getByTitle("Collapse sidebar").click();
  await page.getByTitle("Expand sidebar").click();
  await page.getByTitle("Light theme").click();
  await expect(page.locator('[data-theme="light"]')).toBeVisible();
  await page.getByTitle("List view").click();
  await page.getByTitle("Grid view").click();
  await page.goto("http://workspace.test/dashboard?view=templates");
  await page.addScriptTag({ content: js });
  await expect(page.locator('[data-theme="light"]')).toBeVisible();
  await page.getByRole("button", { name: "Preview Developer Minimal" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
});
