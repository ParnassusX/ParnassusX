// Is a page that is open the one a layout asks for? The same address is not enough:
// sites send the browser on to another one (mail.google.com becomes
// mail.google.com/mail/u/0) and change it while people work in them (another
// channel, another week). Pure logic, no chrome.* calls.
const WLM_PAGES = (() => {
  // Mail, calendar, chat, music: people keep one of each open, whatever page it is
  // on, so any page of the site is the one a layout asks for.
  const ONE_OF_EACH = new Set([
    'mail.google.com', 'calendar.google.com', 'chat.google.com', 'messages.google.com',
    'outlook.live.com', 'outlook.office.com', 'outlook.office365.com', 'outlook.cloud.microsoft',
    'teams.microsoft.com', 'teams.live.com', 'teams.cloud.microsoft',
    'app.slack.com', 'discord.com', 'web.whatsapp.com', 'web.telegram.org', 'www.messenger.com',
    'mail.proton.me', 'calendar.proton.me', 'mail.yahoo.com', 'open.spotify.com', 'music.youtube.com',
  ]);
  // Two accounts are two pages: mail.google.com/mail/u/1, app.slack.com/client/T0123.
  const ACCOUNT = /\/(?:u|client)\/(\w+)/;
  // Some of those hosts are more than one thing: Outlook has mail and calendar, Gmail has
  // chat. There the first part of the path tells which one.
  const SEVERAL = new Set(['outlook.live.com', 'outlook.office.com', 'outlook.office365.com', 'outlook.cloud.microsoft', 'mail.google.com']);
  // Some sites keep the page after the #: #/view/7, #!/inbox, #dashboards:name=A.
  const ROUTE = /^#(?:!|\/|[\w-]+:)/;
  const MAX_LEADS = 300;

  // How close an open page is to a saved one.
  const SAME = 3;      // the same page, or the one the saved address leads to
  const INSIDE = 2;    // further inside it, as site.com/app/today is inside site.com/app
  const SAME_SITE = 1; // another page of the site
  const OTHER = 0;

  // 32-bit FNV-1a: enough to tell pages apart, too short to hold an address.
  function hash(text) {
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return (h >>> 0).toString(36);
  }

  // An address taken apart. `key` leaves out the #fragment and a trailing slash, so
  // the same page matches itself.
  function read(url) {
    try {
      const { origin, hostname, pathname, search, hash: after } = new URL(url);
      const path = pathname.replace(/\/$/, '');
      const route = ROUTE.test(after) ? after : '';
      return { key: origin + path + search + route, origin, hostname, path, search, route };
    } catch (e) {
      return { key: url, origin: url, hostname: '', path: '', search: '', route: '' };
    }
  }
  const urlKey = url => read(url).key;

  // Reads every address once: a layout can be compared with hundreds of tabs.
  function reader() {
    const known = new Map();
    return (url) => {
      if (!known.has(url)) known.set(url, read(url));
      return known.get(url);
    };
  }

  // saved, open: from read(). leads: what learn() has stored, as a Map.
  function closeness(saved, open, leads) {
    if (saved.key === open.key) return SAME;
    const lead = leads.size ? leads.get(hash(saved.key)) : undefined;
    if (lead && lead.page === hash(open.key)) return SAME;
    if (saved.origin !== open.origin) return lead && lead.sites.includes(hash(open.origin)) ? SAME_SITE : OTHER;
    const part = page => page.path.split('/')[1] || '';
    const another = SEVERAL.has(saved.hostname) && part(saved) && part(open) && part(saved) !== part(open);
    if (ONE_OF_EACH.has(saved.hostname) && !another) {
      const [mine, theirs] = [saved, open].map(page => (page.path.match(ACCOUNT) || [])[1]);
      return mine && theirs && mine !== theirs ? OTHER : SAME;
    }
    const inside = `${open.path}/`.startsWith(`${saved.path}/`) && (!saved.search || saved.search === open.search) && (!saved.route || open.route.startsWith(saved.route));
    return inside ? INSIDE : SAME_SITE;
  }

  // The address itself, or the address with something the site has added to it: some
  // pages reload themselves with a token or a time in the query.
  function isStill(asked, open) {
    const [a, b] = [read(asked), read(open)];
    return a.key === b.key || (!a.search && a.origin === b.origin && a.path === b.path);
  }

  const isInside = (saved, open) => closeness(read(saved), read(open), new Map()) >= INSIDE;

  // Where an address has led, for the next time: the page it arrived at and the
  // sites it went through. [[from, page, ...sites], ...], newest last, all hashes.
  function learn(stored, asked, landed, addresses = [landed]) {
    const [from, to] = [read(asked), read(landed)];
    const sites = [...new Set(addresses.map(url => read(url).origin))].filter(origin => origin !== from.origin);
    const others = (Array.isArray(stored) ? stored : []).filter(([known]) => known !== hash(from.key));
    if (from.key !== to.key || sites.length) others.push([hash(from.key), hash(to.key), ...sites.map(hash)]);
    return others.slice(-MAX_LEADS);
  }
  const leadsFrom = stored => new Map((Array.isArray(stored) ? stored : []).map(([from, page, ...sites]) => [from, { page, sites }]));

  return { SAME, INSIDE, SAME_SITE, OTHER, MAX_LEADS, hash, read, reader, urlKey, closeness, isStill, isInside, learn, leadsFrom };
})();

if (typeof module !== 'undefined') module.exports = WLM_PAGES;
