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
  // A document is the same one on any of its sheets, slides or views, and those change
  // the address: ?gid=1743, ?node-id=3-12.
  const DOCUMENTS = [
    ['docs.google.com', /^\/(?:document|spreadsheets|presentation|forms|drawings)\/(?:u\/\d+\/)?d\/((?:e\/)?[\w-]+)/],
    ['drive.google.com', /^\/file\/(?:u\/\d+\/)?d\/([\w-]+)/],
    ['www.figma.com', /^\/(?:file|design|board|slides|proto|make)\/(\w+)/],
    ['miro.com', /^\/app\/board\/([^/]+)/],
  ];
  // Pages where the work begins and then goes on at another address, which is not further
  // inside: claude.ai/new becomes claude.ai/chat/1a2b. The part says what they stand for.
  const STARTS = [
    ['claude.ai', /^()\/new$/],
    ['docs.google.com', /^(\/(?:document|spreadsheets|presentation|forms))(?:\/u\/\d+)?$/],
    ['drive.google.com', /^(\/drive)(?:\/u\/\d+)?\/(?:my-drive|home)$/],
    ['www.figma.com', /^()\/files(?:\/.*)?$/],
    ['miro.com', /^(\/app)\/dashboard$/],
  ];
  const partOf = (rules, hostname, path) => rules.reduce((found, [host, pattern]) => found ?? (host === hostname ? (path.match(pattern) || [])[1] : undefined), undefined);
  // Some sites keep the page after the #: #/view/7, #!/inbox, #dashboards:name=A, #view/Users, #@tenant/resource.
  const ROUTE = /^#(?:[!@/]|[\w-]+[:/])/;
  const MAX_LEADS = 300;
  // Blank pages are the same everywhere: they identify nothing, and nothing is lost with
  // them. The pages of this extension count as blank too.
  const BLANK = /^(about:|(?:chrome|edge|brave|opera|vivaldi):\/\/(?:newtab|new-tab-page|startpage|vivaldi-webui\/startpage)|chrome-extension:\/\/[a-p]{32}\/(welcome|open|popup|sidepanel)\.html)/;
  const isBlank = url => !url || BLANK.test(url);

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

  // A page to log in. Nobody goes there: it is the site that sends people.
  const SIGN_IN_HOST = /^(?:login|signin|auth|sso|idp|accounts?|identity)\./;
  const SIGN_IN_PATH = /\/(?:log-?in|sign-?in|sign_in|authorize|oauth2?|openid|saml2?|sso|auth)(?:\/|$)/i;

  // An address taken apart. `key` leaves out the #fragment and a trailing slash, so
  // the same page matches itself.
  function read(url) {
    try {
      const { origin, hostname, pathname, search, hash: after } = new URL(url);
      const path = pathname.replace(/\/$/, '');
      const route = ROUTE.test(after) ? after : '';
      return {
        key: origin + path + search + route, origin, hostname, path, search, route,
        document: partOf(DOCUMENTS, hostname, path), start: partOf(STARTS, hostname, path), signIn: SIGN_IN_HOST.test(hostname) || SIGN_IN_PATH.test(path),
      };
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
    // Login pages load themselves again, each time with another address.
    if (lead && open.signIn && (saved.origin === open.origin || lead.sites.includes(hash(open.origin)))) return INSIDE;
    if (saved.origin !== open.origin) return lead && lead.sites.includes(hash(open.origin)) ? SAME_SITE : OTHER;
    if (saved.document && saved.document === open.document) return SAME;
    const part = page => page.path.split('/')[1] || '';
    const another = SEVERAL.has(saved.hostname) && part(saved) && part(open) && part(saved) !== part(open);
    const [mine, theirs] = [saved, open].map(page => (page.path.match(ACCOUNT) || [])[1]);
    const otherAccount = Boolean(mine && theirs && mine !== theirs);
    if (ONE_OF_EACH.has(saved.hostname) && !another) return otherAccount ? OTHER : SAME;
    if (saved.start !== undefined && !otherAccount && `${open.path}/`.startsWith(`${saved.start}/`)) return INSIDE;
    return isUnder(saved, open) ? INSIDE : SAME_SITE;
  }
  const isUnder = (saved, open) => saved.origin === open.origin && `${open.path}/`.startsWith(`${saved.path}/`) && (!saved.search || saved.search === open.search) && (!saved.route || open.route.startsWith(saved.route));

  // The address itself, or the address with something the site has added to it: some
  // pages reload themselves with a token or a time in the query.
  function isStill(asked, open) {
    const [a, b] = [read(asked), read(open)];
    return a.key === b.key || (!a.search && a.origin === b.origin && a.path === b.path);
  }

  // The site may have led from one to the other by itself. From a start page only a person
  // goes on, so those do not count here.
  const isInside = (saved, open) => closeness({ ...read(saved), start: undefined }, read(open), new Map()) >= INSIDE;

  const isSignIn = url => Boolean(read(url).signIn);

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

  return { SAME, INSIDE, SAME_SITE, OTHER, MAX_LEADS, isBlank, hash, read, reader, urlKey, closeness, isStill, isInside, isSignIn, learn, leadsFrom };
})();

if (typeof module !== 'undefined') module.exports = WLM_PAGES;
