# FormPilot

[简体中文](README.md) | **English**

Ever missed out on a spot because you couldn’t fill out the form fast enough?

Prepare your answers in FormPilot. When the form opens, the app fills them in for you. **You submit the form yourself by default.** You can also enable automatic submission.

> Some platforms hide questions until the form opens. If the app can’t read the questions in advance, it may not be able to fill out the form on schedule.

## Compatibility

- **Platforms** — Tencent Docs Forms, Tencent Survey, Wenjuanxing (WJX), Jinshuju and WPS Forms
- **Question types** — Short and long text, phone numbers, single and multiple choice, dropdowns and acknowledgments
- **Browsers** — Supported browsers include Edge, Chrome, Chromium and Brave.

## Quick start

Download the app from the [Releases page](https://github.com/sixzjd/FormPilot/releases). It includes the runtime, so you don’t need to install Node.js or configure a debugging port.

| System | How to run |
| --- | --- |
| Windows x64 | Download the file ending in `-x64.exe` and double-click it. |
| macOS (Apple M-series) | Open the `.dmg` and drag `FormPilot.app` into Applications. |

This version is `0.1.3`. The macOS app is ad hoc signed and has not been notarized by Apple. The Windows app is unsigned. We recommend submitting manually on your first run.

1. **Open the form.** Paste the respondent link or a message containing it. Check the extracted link and click **打开问卷**. If prompted, sign in or complete verification in the new window. Return to the app and click **刷新** to refresh.
2. **Enter your answers.** Use the progress bar to track your answers and check that the choices match the form. If the page already contains different answers, the app pauses so you can review them.
3. **Check the opening time.** If the form is open, filling starts as soon as you start the plan. Otherwise, the app looks for a start time on the page. If the time is missing, ambiguous or incorrect, enter it in your computer’s local time.
4. **Start the plan.** Choose how to submit, read and acknowledge the risk notice, then click **启动计划**. Watch the countdown while you wait. Stay online and leave both the app and the form window open.

## Settings

Click the gear in the top-right corner or press `⌘ + ,` on macOS or `Ctrl + ,` on Windows.

- **Appearance** — Follow the system theme or choose light or dark mode.
- **Notifications** — By default, FormPilot sends a system notification when a plan ends. If you miss it, check the status and log in the app.
- **Prevent idle sleep** — Enabled by default while a plan is running. The display can turn off. Closing the lid or putting the computer to sleep manually can still interrupt a plan.
- **Updates** — FormPilot checks for updates once at launch. You can also click **检查更新** to check manually. Read the release notes in the app before deciding whether to download the update from GitHub.

## Submission options

**Manual (default)** — When you see **已填好**, review your answers in the browser and submit the form yourself.

**Automatic** — Read the form’s terms, then select **自动勾选问卷中的协议** to allow the app to check agreement boxes. Select **自动提交** and click **确认开启** in the dialog. This permission applies only to the current plan. Clearing the agreement option also turns off automatic submission.

The app checks only recognized agreement questions with a single unambiguous acceptance option. It verifies your answers, clicks Submit and handles standard submission confirmations. You must handle any additional choices or verification challenges in the browser.

| Status | What to do |
| --- | --- |
| 提交成功 · Submitted | The page reports a successful submission. Check the platform’s notice to see whether you secured a spot or reservation. |
| 提交失败 · Failed | Check the page for an explanation, missing required answers, remaining spots or a closed form. |
| 提交超时 · Timed out | The app waits up to 30 seconds. The platform may have received your answers. Check your submission history before trying again. |

The app does not automatically resubmit after a timeout or lost connection. To copy the log, click **一键复制** next to **日志**. Review form titles and question text before sharing it.

## Q&A

**Why can’t I prepare answers for some forms in advance?**

Some platforms hide questions until the form opens. The app can only read questions visible on the page. If you see only a countdown, wait for the questions to appear, then click **刷新** in the app.

**Why do I need to sign in again if I’m already signed in to my default browser?**

The app uses a separate browser profile. You may need to sign in the first time. The platform determines how long that session lasts.

**Will my answers still be there when I reopen the app?**

Unsaved answers are cleared when you quit. Choose **草稿 → 保存** in the top-right corner of the form link card or press `⌘S` on Mac or `Ctrl+S` on Windows. Choose a location the first time. Subsequent saves update that file. Use **另存为…** (`⇧⌘S` on Mac or `Ctrl+Shift+S` on Windows) to save a copy.

Choose **草稿 → 打开…** (`⌘O` on Mac or `Ctrl+O` on Windows), check the link, then click **打开问卷**. FormPilot restores answers when the form, questions and choices match. Review agreements, submission permissions and timing again. The JSON file contains the URL, questions and answers in plain text. Keep it private.

The app keeps a local record of submission attempts and refresh counts to avoid repeating actions after a restart. The platform itself may retain drafts or submitted responses.

**What if the link won’t open?**

Try the same link in your usual browser. If you also see “数据不存在” (data not found) or a 404 error, ask the form owner whether the form is still accepting responses and request a fresh link. Use the respondent link, not an editing or statistics page.

## Run from source

The app uses Electron, React, TypeScript and Playwright Core.

To run from source, install [Node.js 24 (includes npm)](https://nodejs.org/en/download). Open a terminal in the project root and use npm to install [pnpm 11.9.0](https://www.npmjs.com/package/pnpm/v/11.9.0). Then install the dependencies and start the app.

```bash
npm install --global pnpm@11.9.0
pnpm install --frozen-lockfile
pnpm run package:dir
pnpm start
```

On macOS, `pnpm start` opens the locally packaged app. Run `pnpm run package:dir` again after changing the source. On Windows, you can use `pnpm build` instead of the packaging step during development.

Run type checks and tests with the following commands.

```bash
pnpm typecheck
pnpm test
```

Run the appropriate command on the target operating system. Packages are written to `release/`.

```bash
pnpm run package:win  # Windows
pnpm run package:mac  # macOS
```

## Usage and license

Only fill out forms you’re authorized to complete. Follow the rules of the platform and event. The app cannot guarantee that a form will be filled, submitted or accepted. It does not support bulk submissions or bypass login or verification requirements.

This project is available under the [MIT License](LICENSE).
