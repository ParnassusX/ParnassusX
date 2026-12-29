// Do the pages of the ready-made layouts still exist? Some sites turn robots away
// or ask for a login: that is fine, a person would get in. A page that is gone, or
// a site that no longer has an address, is not.
//   node tools/check-library-links.js
const { templates } = require('../library/templates.json');

const pages = [...new Set(templates.flatMap(({ windows }) => windows.flatMap(win => win.pages.map(({ url }) => url))))];
// Pages that exist only for who is logged in: to a stranger the site says there is nothing.
const FOR_USERS = ['https://github.com/issues'];
const headers = { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36', accept: 'text/html' };

async function look(url) {
  for (let attempt = 1; ; attempt++) {
    try {
      const answer = await fetch(url, { headers, signal: AbortSignal.timeout(20000) });
      return { url, status: answer.status, gone: [404, 410].includes(answer.status) && !FOR_USERS.includes(url), at: answer.url };
    } catch (error) {
      const reason = (error.cause && error.cause.code) || error.name;
      if (attempt === 3) return { url, status: reason, gone: reason === 'ENOTFOUND', at: url };
      await new Promise(resolve => setTimeout(resolve, 2000));
    }
  }
}

Promise.all(pages.map(look)).then((all) => {
  for (const { url, status, at } of all) console.log(String(status).padEnd(14), url, at.split('?')[0] === url.split('?')[0] ? '' : `-> ${at.slice(0, 80)}`);
  const gone = all.filter(page => page.gone);
  console.log(gone.length ? `\n${gone.length} of ${all.length} pages are gone.` : `\nAll ${all.length} pages are there.`);
  process.exit(gone.length ? 1 : 0);
});
