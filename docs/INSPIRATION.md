# Inspiration: what was looked at and what was taken

Only ideas were taken. No code was copied from any of these projects. Where a licence was found it is noted; check the repository before reusing anything.

| Project | What it does | Idea taken |
|---|---|---|
| Tab Session Manager (sienori) | Saves and restores windows and tabs; automatic saves; cloud sync; tab groups. | Keep a history of saved versions, so an overwrite is recoverable. Automatic saves and cloud sync are **not** built (see below). |
| Tabs Session Saver (paoloronco) | Saves windows and tab groups locally; optional cloud sync. Reported as AGPL-3.0 licensed. | Restore should keep tab groups intact. Applying a layout leaves the groups of open tabs alone, and Undo puts tabs back in their group. Saving groups in a layout is not built. |
| Tab Saver (Egrodo) | Closes and saves all open tabs to local storage so they can be restored. | Make "close everything" safe: remember what was closed so it can be brought back. Built as Undo. |
| Layout Resizer, gTile (GNOME), Tiled | Snap or resize the current window to a grid or fraction of the screen. | Layouts expressed as fractions of the screen. Built as the library's reference-screen layouts, scaled to each screen. |
| Auto Window Layout | Remembers window size and position per site. | Per-site geometry. Not built; it would need a per-site storage model and is not a current priority. |
| Tab Resize, Dualless, Split Screen for Google Chrome | Divide the screen among the open windows with one click. By far the most used of all: 900,000, 600,000 and 200,000 users. | One click in the popup. Built as "Divide this screen". |
| PowerToys Workspaces, WindowAnchor (Windows) | Open a set of programs and put them in place. | Other programs in a layout. Built as an optional helper, not shipped. |
| Moom, DisplayFusion, Putback, Display Maid (paid desktop apps) | Put the windows of every program back when a display is connected. | The trigger itself: act when the screens change, not when the user asks. Built for browser windows. |

## Not built, and why

- **Automatic saves on a schedule.** Every change is already recorded for the screens. Worth doing for layouts only if people ask for it.
- **AI in the browser.** Chrome's own model speaks English, Japanese, Spanish, German and French, not Italian, and needs 22 GB of free disk. The rules in `lib/describe.js` answer at once on every computer.
- **An MCP server.** Assistants that run commands can already open a layout by its address. A server needs a program on the computer.
- **Cloud sync.** It needs a server, and nobody has asked for it. The paid version does not depend on it.
- **Tab groups in saved layouts.** Names and colours need another permission, and Chrome keeps every group it is given: opening a layout each morning would pile up copies of them. The extension says that only their tabs are kept.
