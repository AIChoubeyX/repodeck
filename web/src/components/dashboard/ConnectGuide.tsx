import Link from "next/link";
import { ArrowRight, ShieldCheck, Terminal } from "lucide-react";
import { Command } from "./Command";
import s from "./workspace.module.css";
import d from "./library.module.css";
export function ConnectGuide() {
  return (
    <>
      <div className={s.intro}>
        <div>
          <p className={s.kicker}>New presentation</p>
          <h1>Connect your repository</h1>
        </div>
        <Link className={s.textLink} href="/dashboard?view=draft">
          View drafts <ArrowRight size={16} />
        </Link>
      </div>
      <div className={d.guide}>
        <ol>
          <li>
            <details>
              <summary>First time? Install the CLI locally</summary>
              <p>
                RepoDeck builds presentations from software repositories. The
                CLI is not published on npm yet. With Node.js and npm installed,
                open the <code>cli/</code> directory of your local RepoDeck
                checkout and run these commands in order.
              </p>
              <Command command={"npm ci\nnpm run build\nnpm link"} />
            </details>
          </li>
          <li>
            <h2>Open the repository you want to present</h2>
            <p>
              In VS Code, open the project folder and choose{" "}
              <strong>Terminal → New Terminal</strong>. You can also use
              PowerShell, Bash or Zsh. From the repository root, run
            </p>
            <Command command="repodeck init" />
          </li>
          <li>
            <h2>Review and approve</h2>
            <p>
              Follow the terminal prompts. Open the authorization link, sign in
              and confirm the connection for your own session. Review what the
              CLI will share before approving the upload.{" "}
            </p>
          </li>
          <li>
            <h2>Continue in the browser</h2>
            <p>
              Follow the project link in your terminal to review the repository,
              choose a design and configure your presentation.
            </p>
          </li>
        </ol>
        <aside>
          <h2 className={s.line}>
            <ShieldCheck size={20} />
            Repository privacy
          </h2>
          <p>
            The scan runs locally. Only approve sharing if you have permission.
            The summary may include file paths, languages, frameworks and
            findings. Raw source files stay on your device.
          </p>
          <p>Connecting and saving drafts use no credits.</p>
          <h2 className={s.line}>
            <Terminal size={20} />
            Troubleshooting
          </h2>
          <details>
            <summary>Command not found</summary>
            <p>
              Confirm npm link succeeded in the CLI folder. Reopen your terminal
              and check that npm’s global binaries are on your PATH.
            </p>
          </details>
          <details>
            <summary>Connection refused</summary>
            <p>
              Check that the RepoDeck development server is running at
              localhost:3000 and your database is configured.
            </p>
          </details>
          <details>
            <summary>Link expired or declined</summary>
            <p>
              Run repodeck init again to start a fresh session. Keep the
              terminal open while you approve it.
            </p>
          </details>
        </aside>
      </div>
    </>
  );
}
