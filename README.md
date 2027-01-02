# Sash

**Every browser window back in its place, on every set of screens, even after Chrome was closed.** A Chrome extension (Manifest V3) that remembers the arrangement of your windows on each set of screens, divides the screen with one click, and saves window and tab layouts. English and Italian.

Version 0.10.0, not in the store yet. Measured on a Windows 11 laptop with an external monitor: while Chrome stays open Windows does this by itself; when Chrome was closed on the laptop and opened at the desk, Windows puts back 0 windows of 3 and Sash 3 of 3. Not tried on macOS; on Linux it needs X11 ([the measurement](docs/READINESS.md)).

## What it does

It asks for no method: no workspaces to build and nothing to press at the end of the day. It learns from how the windows already are.

**When your screens change.** Each set of screens (desk, home, laptop only) has its own arrangement, recorded as you work. When a set returns, windows go back to the same screen, position, size and state. It also works after Chrome was closed, when windows are recognised by the pages they show. Full-screen windows are left alone. Windows you minimized go to their place when you open them; those that Windows 11 minimized because their screen went away come back with it. A window left out of sight is brought back. Installed web apps, which Chrome does not reopen, go to their place when they are opened. Closing every window while Chrome keeps running, as on a Mac, counts as closing Chrome. A move can be undone from the popup and from the Screens tab. It can also ask first, or be switched off.

**Windows that Chrome does not reopen.** It reopens them only if it is set to, of those closed one at a time only the last, and on a slow computer it forgets one now and then. Sash notices how many are missing and opens them from Chrome's own list of closed windows, with their tabs and history, each once, in their places: with a click, or by itself at every start. The permission (`sessions`) is optional, asked on the click and given back when this is turned off (`background/reopen.js`).

**One click.** The popup divides the screen of the window in use: halves, thirds, quarters, one large and one narrow. If there are not enough windows, tabs come out of it. Undo gives them back.

**Layouts.** Save the open windows and tabs under a name, choosing which ones, then apply it from the popup, the side panel or a shortcut whose keys you choose in Chrome. What is open moves to its place without reloading, what is missing opens and nothing is closed. A page also counts as open when its site has sent it on to another address, as Gmail and Slack do (`lib/pages.js`). Two other behaviours are available: also close the rest, except the window in use and those that Undo could not open again, or always open a new copy.

**Automatic, or from elsewhere.** "Open automatically on these screens": a layout opens when those screens connect and when Chrome starts on them; while something is in full screen it waits for a click. It can also open at a set time, from its address (`open.html#code`, for bookmarks, scripts, scheduled tasks and AI assistants that run commands), or by writing `sash` and its name in the address bar.

**In words.** "WhatsApp small on the right, Gmail large on the left" becomes a drawing, and moves only after a click. Rules, not AI: it works offline and at once, in English and Italian (`lib/describe.js`).

**Compact windows.** A window of a layout that shows one page can do without tabs and address bar. An ordinary Chrome window cannot be narrower than about 500 pixels; a compact one can, so eight fit on a Full HD screen, four across. Pop-ups and installed web apps are saved this way. Switching does not reload the page.

**Ready-made.** 45 layouts for 22 kinds of work, drawn on the screens of whoever is looking: laptops, monitors, ultrawide, upright, 49 inch, one to three at a time. The open windows can take their shape, each where its kind of page belongs (`lib/shapes.js`, `lib/sites.js`).

**Also.** Split View pairs (where Chrome offers them to extensions), scaling to screens of another size, search, earlier versions, undo for the last ten edits, backup to a file, light and dark themes.

**Other browsers, several at once.** The same package runs in Edge, Brave, Opera and Vivaldi, and its texts call each by its name. Installed in two browsers or two profiles, each copy looks after its own windows. Not in Safari or Firefox: [there](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/Browser_support_for_JavaScript_APIs) an extension is not told when a window moves (`windows.onBoundsChanged`) or which screens are connected (`system.display`).

**Other programs, on Windows.** A small helper (`helper/windows`) lets a layout open and place WhatsApp, a folder, another browser. It works and is checked on Windows at every push, but it is not part of the package: it is not signed, so Windows warns about it.

## Free and Pro

Everything works for free with a click. Pro removes the click: windows go back, and linked layouts open, by themselves. One payment through Gumroad, after a trial that starts the first time windows are put back. Until `checkoutUrl` and `productId` are filled in in `lib/config.js`, the extension is in early access: everything is unlocked, no price is shown and the package does not ask for access to Gumroad. Whoever has it by then keeps everything for free. See [docs/LAUNCH.md](docs/LAUNCH.md).

## Privacy

No account, no analytics, no server. For the screens it stores positions and 32-bit hashes of the open pages, never addresses. Layouts hold addresses and titles, on this device. Private windows are never captured. The only request it can make is the license check, when the user presses Activate, and only once Pro is for sale. Full text: [site/privacy.html](site/privacy.html).

After the installation it shows what it keeps and waits: until the user agrees nothing is stored and nothing moves (`background/consent.js`).

Permissions: `tabs`, `storage`, `system.display`, `sidePanel`, `alarms`; `sessions` is optional, asked for when the user wants closed windows back; `api.gumroad.com` is optional, asked for at activation, and only in the package once Pro is for sale. Reasons in [docs/STORE-LISTING.md](docs/STORE-LISTING.md).

## Commands

```
npm test                 # unit tests, nothing to install
npm run test:e2e         # every flow in real Chrome, a few minutes (needs Playwright; CHROME_BIN picks the browser)
npm run test:live        # Windows only: measures it on this computer's real screens (add "-- unplug")
                         # "-- reopen" and "-- eight" touch no screen, and run on macOS and Linux too
npm run package          # dist/sash-<version>.zip for the store, dist/extension to load unpacked
npm run kit              # the same, and dist/negozio: pictures and an Italian guide with every text to paste
npm run trial            # dist/prova: everything, other programs included, to try on this computer
npm run site             # rebuild site/ from lib/config.js
LANG_CODE=en node tools/store-assets.js    # store images from the real interface (en or it)
```

To try it: `npm run package`, open `chrome://extensions`, turn on Developer mode, Load unpacked, choose `dist/extension`. No second monitor? Change the display resolution instead: it counts as another set of screens.

## Files

| Path | What it is |
|---|---|
| `lib/config.js` | Name, price, seller, addresses. The only file to edit before selling. |
| `lib/screens.js`, `lib/arrange.js`, `lib/pages.js`, `lib/layout.js`, `lib/pro.js` | The logic, without browser calls: what is remembered, which window and which page is which, where things go, what is unlocked. |
| `background.js`, `background/` | The service worker: saved layouts, moving windows, watching screens, the license, the user's consent. |
| `popup.*`, `sidepanel*`, `welcome.*`, `style.css`, `lib/ui.js`, `lib/preview.js` | The interface. |
| `lib/i18n.js`, `locales/`, `_locales/` | Translation. A test fails when a string is missing or unused. |
| `library/templates.json` | The ready-made layouts. |
| `tests/` | Unit tests, and end-to-end tests with a harness that plugs and unplugs monitors. |
| `site/`, `store/`, `tools/` | Website, store images, and the scripts that generate them. |
| `docs/` | [Launch steps](docs/LAUNCH.md), [how it sells](docs/MONETIZATION.md), [verdict](docs/READINESS.md), [store texts](docs/STORE-LISTING.md), earlier reviews. `docs/strategy/` holds early concept notes that do not describe what is built. |

In the stored data and in message names a layout is still called a *preset*, so that existing data keeps working.

Proprietary, all rights reserved: see [LICENSE](LICENSE).
