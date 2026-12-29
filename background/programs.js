// The other programs of a layout. A small program for Windows, helper/windows, lists
// their windows, moves them and starts the missing ones; Chrome starts it for every
// question and it ends with the answer. Loaded by background.js. Who is who and where
// it goes is worked out in lib/programs.js.

const HELPER = 'com.sash.programs';

// Rejects when Chrome may not talk to it, when it is not on this computer, or when it
// could not do what was asked.
async function askHelper(message) {
  if (!chrome.runtime.sendNativeMessage) throw new Error('not allowed');
  const answer = await chrome.runtime.sendNativeMessage(HELPER, message);
  if (!answer || !answer.ok) throw new Error((answer && answer.error) || 'no answer');
  return answer;
}

// 'off'      not in this version, or not on this system
// 'ask'      Chrome has to ask the user first
// 'missing'  the program is not installed
// 'ready'
async function programsState() {
  if (!WLM_CONFIG.programsUrl || (await chrome.runtime.getPlatformInfo()).os !== 'win') return { state: 'off' };
  if (!await chrome.permissions.contains({ permissions: ['nativeMessaging'] })) return { state: 'ask' };
  return askHelper({ do: 'hello' }).then(({ version }) => ({ state: 'ready', version }), error => ({ state: 'missing', why: error.message }));
}

// Chrome lets the extension talk to the program only from its next start on: whatever
// is running when the user says yes never gets the means to. So the extension starts
// again at once, and goes on where the user was in a small window, because the side
// panel closes with it.
async function programsAllowed(presetName) {
  await chrome.storage.local.set({ goOnWithPrograms: { presetName, at: Date.now() } });
  chrome.runtime.reload();
}
chrome.storage.local.get('goOnWithPrograms').then(async ({ goOnWithPrograms: waiting }) => {
  if (!waiting) return;
  await chrome.storage.local.remove('goOnWithPrograms');
  if (Date.now() - waiting.at < 60000) await chrome.windows.create({ url: `sidepanel.html?programs=${encodeURIComponent(waiting.presetName)}`, type: 'popup', width: 440, height: 720 });
});

// The windows of other programs that are open now, in Chrome's measures.
async function openPrograms() {
  const [displays, { monitors, windows }] = await Promise.all([chrome.system.display.getInfo(), askHelper({ do: 'list' })]);
  const monitorOf = WLM_PROGRAMS.pairScreens(displays, monitors);
  const own = (await movableWindows()).map(({ left, top, width, height, state, tabs }) => ({
    left, top, width, height, state, displayId: WLM.getDisplayForWindow({ left, top, width, height }, displays), title: ((tabs || []).find(tab => tab.active) || {}).title || '',
  }));
  return WLM_PROGRAMS.others(windows.flatMap((win) => {
    const place = WLM_PROGRAMS.toChrome(win, displays, monitorOf);
    return place ? [{ ...place, window: win.window, id: win.id, name: win.name, title: win.title, kind: win.kind, refused: win.refused === true }] : [];
  }), own);
}

// Which programs belong to a layout. windows: those the user has picked among the
// open ones. keep: ids of programs it already had that have no window now.
async function choosePrograms(presetName, windows, keep) {
  const existing = (await getPresets())[presetName];
  if (!existing) return { success: false, message: t('Layout "{name}" not found.', { name: presetName }) };
  const places = new Map((await openPrograms()).map(win => [win.window, win]));
  const { programs } = await askHelper({ do: 'choose', windows });
  const chosen = programs.filter(({ window, refused }) => places.has(window) && !refused).map(({ window, id, name }) => ({ ...places.get(window), id, name }));
  const absent = (existing.programs || []).filter(({ id }) => keep.includes(id) && !chosen.some(program => program.id === id));
  const result = await updatePresetStore((presets, now) =>
    undoable(t('Changed the programs of "{name}"', { name: presetName }), WLM.setPrograms(presets, presetName, [...chosen, ...absent], now)));
  return asResponse(result);
}

// When a layout is updated its programs stay the same, where they are now.
async function programsWhereTheyAre(programs) {
  if (!programs) return undefined;
  const open = await openPrograms().catch(() => []);
  return programs.map((program) => {
    const found = open.findIndex(win => win.id === program.id);
    if (found === -1) return program;
    const [{ left, top, width, height, state, displayId }] = open.splice(found, 1);
    return { ...program, left, top, width, height, state, displayId };
  });
}

// The programs of the layout applied last, while they are moved and started. Slow ones
// need many seconds, so nobody waits for them but whoever asks with programsDone().
let programsRun = { done: Promise.resolve(null), undone: false };

// raise: bring them forward. Not when the layout opens by itself: somebody may be working.
function startPrograms(layout, name, { fit, raise }) {
  const run = { undone: false };
  run.done = (async () => {
    const displays = await chrome.system.display.getInfo();
    const { monitors } = await askHelper({ do: 'hello' });
    const monitorOf = WLM_PROGRAMS.pairScreens(displays, monitors);
    const wanted = layout.programs.map(program => ({ id: program.id, ...WLM_PROGRAMS.toHelper(WLM.planPlacement(program, displays, layout.displays, { fit }), displays, monitorOf) }));
    const { programs } = await askHelper({ do: 'open', programs: wanted, raise });
    const results = programs.map(({ id, result, before }) => ({ name: layout.programs.find(program => program.id === id).name, result, before }));
    const before = results.filter(({ result }) => result === 'moved' || result === 'away').map(result => result.before);
    if (run.undone) await askHelper({ do: 'put', windows: before });
    else await rememberPrograms(name, { before, started: results.filter(({ result }) => result === 'started').map(result => result.name) });
    return results;
  })().catch((error) => {
    console.warn('The programs of the layout could not be opened:', error.message);
    return layout.programs.map(program => ({ name: program.name, result: 'helper' }));
  });
  programsRun = run;
}

// Undo puts back those that moved. Those that were started stay open: closing a program
// is up to the user, there may be work in it. When the browser windows were already in
// place there is nothing else to undo, so this makes a note of its own.
function rememberPrograms(name, programs) {
  if (programs.before.length + programs.started.length === 0) return Promise.resolve();
  return inApplyQueue(async () => {
    const { lastSession } = await chrome.storage.local.get('lastSession');
    if (lastSession && lastSession.name !== name) return; // another layout has been applied since
    if (!lastSession) await rememberForUndo({ name, open: [], closing: [], opened: { tabs: [], splits: [] }, displays: [] });
    const { lastSession: note } = await chrome.storage.local.get('lastSession');
    await chrome.storage.local.set({ lastSession: { ...note, programs } });
  });
}

async function putProgramsBack({ programs }) {
  programsRun.undone = true; // those still on their way go back when they arrive
  if (programs && programs.before.length) await askHelper({ do: 'put', windows: programs.before }).catch(error => console.warn('The programs could not be put back:', error.message));
}

const PROBLEMS = {
  refused: name => t('{name} runs as administrator: Windows does not let others move it.', { name }),
  unknown: name => t('{name} is not known on this computer: choose it again.', { name }),
  away: name => t('{name} is on another Windows desktop.', { name }),
  slow: name => t('{name} has not shown its window yet.', { name }),
  failed: name => t('{name} could not be started.', { name }),
  helper: name => t('{name} was not opened: Sash Programs does not answer.', { name }),
};

// Waits for the programs of the last layout and says how it went.
async function programsDone() {
  const results = await programsRun.done;
  if (!results) return { success: true, message: '' };
  const problems = results.filter(({ result }) => PROBLEMS[result]).map(({ name, result }) => PROBLEMS[result](name));
  return {
    success: problems.length === 0,
    message: problems.length ? problems.join(' ') : t('In place: {programs}.', { programs: [...new Set(results.map(({ name }) => name))].join(', ') }),
  };
}
