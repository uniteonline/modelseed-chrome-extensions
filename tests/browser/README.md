# Native Chrome extension smoke test

This smoke test loads a temporary copy of the Modelseed AI Browser MV3 extension in an isolated Chrome for Testing profile. Its starting pattern came from the official GoogleChrome/chrome-extensions-samples `functional-samples/tutorial.puppeteer` sample (checkout `3827e62874a01562499421c457441dfaaf9b9edc`). It opens Chrome's real side panel and exercises the auth, chat, page-permission and agent UI.

## Run

Install Puppeteer and selfsigned in a scratch directory outside this repository, then point the environment variable at that directory:

```powershell
$env:MODELSEED_QA_TOOLS = 'C:\path\to\scratch-tools'
$env:QA_OUTPUT = 'dist\qa-browser'
node tests/browser/onboarding.mjs
```

The runner copies only the extension source and shared core to the output directory. It does not invoke the all-extension build, so existing store assets remain intact. Set `MODELSEED_PORTAL` if the sibling platform checkout is elsewhere.

## Test coverage

The local fixture drives the real side-panel UI and the checkout's `serveDesktopOAuth` portal page. It covers first-run sign-in, approval with the panel closed, durable key storage and acknowledgement before reopening, returning from the success page, balance display and the wallet-first click, the first standalone chat, 360/380 px header fit, missing tab permission, page-context summary after toolbar access is restored, confirmation before a risky agent click, and the 152-ФЗ block.

The fixture answers API calls locally with a test-only key and credits. No live account, token, model API, production wallet or protected site is contacted. The generated report and screenshots are written under `QA_OUTPUT`.

Run `node tests/browser/worker.mjs` with a separate output folder for all six extensions. This tests cancellation, starting again and completing a single device flow. For the browser assistant it also terminates the worker as in Google's `tutorial.terminate-sw` sample and waits for the extension's own alarm with the panel closed. Allow about two minutes.

## Optional live acceptance

This test creates one device for a dedicated tester and consumes a small amount of real account quota. It never uses the fixture or a browser profile with saved credentials.

1. Register a fresh dedicated account in a normal, separate browser window via a supported provider. Note the actual welcome grant. Do not send messages with it yet.
2. Set `MODELSEED_QA_TOOLS` as above and use a separate `QA_OUTPUT` directory. Set `MODELSEED_LIVE_QA=1` and run `node tests/browser/live.mjs`.
3. Paste the printed short-lived Modelseed login link into that same dedicated browser window. Verify the account and approve. Only the login tab URL is shown. Do not share it.
4. Compare the grant shown at registration to the initial account balance recorded in `report.json`. The runner checks unused account and token quotas, clicks the standalone trial once, and compares the raw debits and the rounded balance. It does not infer the source of the funds from the balance alone. The report contains no account identifier or key. Remove the QA device in the console after testing.

If the account is separately funded for QA, set `QA_FUNDED_ACCOUNT=1` and `QA_EXPECTED_CREDITS` to its exact known starting credits. The runner requires an unused key and a matching positive balance. This mode verifies the chat and billing path only, not the signup bonus.
