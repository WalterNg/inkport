---
name: inkport-extension-iteration
description: Update, package, and hand off changes to the InkPort Chrome extension. Use for extension UI or behavior changes in this repository.
metadata:
  short-description: Update and package InkPort extension changes
---

# InkPort Extension Iteration

When changing the InkPort Chrome extension in this repository:

1. Treat `apps/extension` as source. Preserve the existing backend/extension security boundary and use the existing tests and fixture for behavior changes.
2. After editing, run the extension tests when the user requests verification or the change is more than a small wording-only edit.
3. Run `npm run package:extension` so `dist/inkport-extension` and `dist/inkport-extension.zip` contain the current source. If this project stores versioned extension ZIPs under `dist/releases/v*/`, copy the newly generated ZIP into the active version folder too.
4. Verify the packaged `panel.js` or other changed files match the source files, especially when the user needs to try the UI.
5. Tell the user explicitly that Chrome keeps the installed extension version until it is reloaded. For a local unpacked install, open `chrome://extensions`, click **Reload** on InkPort, then reload the source webpage. If the extension has been packaged in another app or installer, identify that additional packaging step when it applies.
6. Do not commit unless the user asks. Do not imply that updating the workspace or ZIP automatically updates an extension already loaded by Chrome.
