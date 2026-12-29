// Stands in for helper/windows on systems that have no Windows: speaks the same
// language with Chrome and keeps its "windows" in a file.
//   node programs-helper.js <state.json>
// state: { monitors, windows: [{ window, id, name, title, monitor, x, y, w, h, state }],
//          known: { id: name }, results: { id: result }, asked: [] }
const fs = require('fs');

const file = process.argv[2];
let input = Buffer.alloc(0);

function answer(message) {
  const state = JSON.parse(fs.readFileSync(file, 'utf8'));
  state.asked.push(message);
  const reply = { ok: true };
  const find = window => state.windows.find(win => win.window === window);
  const placeOf = ({ monitor, x, y, w, h, state: how }) => ({ monitor, x, y, w, h, state: how || 'normal' });
  switch (message.do) {
    case 'hello': Object.assign(reply, { version: 'fake', monitors: state.monitors }); break;
    case 'list': Object.assign(reply, { monitors: state.monitors, windows: state.windows }); break;
    case 'choose':
      reply.programs = state.windows.filter(win => message.windows.includes(win.window));
      for (const { id, name } of reply.programs) state.known[id] = name;
      break;
    case 'open':
      reply.programs = message.programs.map((wanted) => {
        const name = state.known[wanted.id];
        const forced = state.results[wanted.id];
        if (!name || forced) return { id: wanted.id, name, result: name ? forced : 'unknown' };
        const open = state.windows.find(win => win.id === wanted.id);
        if (!open) {
          state.windows.push({ window: String(9000 + state.windows.length), name, title: name, ...wanted });
          return { id: wanted.id, name, result: 'started' };
        }
        const before = { window: open.window, was: placeOf(open) };
        const moved = JSON.stringify(placeOf(open)) !== JSON.stringify(placeOf(wanted));
        Object.assign(open, placeOf(wanted));
        return { id: wanted.id, name, result: moved ? 'moved' : 'there', before };
      });
      break;
    case 'put':
      for (const { window, was } of message.windows) Object.assign(find(window), was);
      reply.moved = message.windows.length;
      break;
    default: return { ok: false, error: 'unknown request' };
  }
  fs.writeFileSync(file, JSON.stringify(state));
  return reply;
}

process.stdin.on('data', (data) => {
  input = Buffer.concat([input, data]);
  while (input.length >= 4 && input.length >= 4 + input.readUInt32LE(0)) {
    const size = input.readUInt32LE(0);
    const body = Buffer.from(JSON.stringify(answer(JSON.parse(input.subarray(4, 4 + size).toString('utf8')))));
    input = input.subarray(4 + size);
    const length = Buffer.alloc(4);
    length.writeUInt32LE(body.length);
    process.stdout.write(Buffer.concat([length, body]));
  }
});
process.stdin.on('end', () => process.exit(0));
