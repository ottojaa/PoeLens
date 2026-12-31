# Roadmap

## v1

Done:

- Invite-only accounts: sign-up and login for the owner and friends, with email and password.
- A collector that stores poe.ninja Path of Exile 2 prices about every hour, for every category, including those poe.ninja adds later. Hours missed on the currency exchange (a category that starts being tracked late) are filled in from GGG's hourly exchange history. Uniques and other stash items have no such history, so an hour of theirs that is not collected is lost for good.
- A configurable economy view with global search.
- Per-item history charts, so every currency and item shows its trend over time.
- A watchlist for specific items.
- Dashboards you arrange yourself, and selectable themes.
- An MCP server, to ask Claude about prices.
- Clients: the web app, and the Electron desktop app for macOS and Windows, packaged for GitHub Releases, with update checks.

To do:

- The Android client.

## Later

- Sign in with Path of Exile. GGG isn't accepting new OAuth apps as of 23 November 2026; the user model is built to take it as a linked identity.
- Older leagues from GGG's public Currency Exchange history, back to December 2024.
- The Path of Exile 1 economy.
- Price alerts.
- Characters and item filters, through GGG's API.
- A desktop price-check hotkey.
