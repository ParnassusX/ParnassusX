// Well-known sites: what each is for, its address, and what people call it. With this
// the open windows go to the right place of a ready-made layout, and a layout can be
// written in words (lib/describe.js). A site that is not here simply has no kind.
// Pure data and logic, no chrome.* calls. Nothing here is sent anywhere.
const WLM_SITES = (() => {
  // kind: [words for the kind itself, [address, name, other ways to write it, other hosts], ...]
  // Ways to write are regular expressions on lower case text without accents. The first
  // site of a kind is the one meant when the user has none of that kind open.
  const KINDS = {
    mail: ['posta elettronica|posta|e-?mails?|mail|inbox',
      ['https://mail.google.com/', 'Gmail', 'google mail'],
      ['https://outlook.office.com/mail/', 'Outlook', 'hotmail', 'outlook.live.com outlook.office365.com outlook.cloud.microsoft'],
      ['https://mail.yahoo.com/', 'Yahoo Mail'], ['https://mail.proton.me/', 'Proton Mail', 'protonmail'], ['https://webmail.aruba.it/', 'Aruba', '', 'webmail.pec.it'], ['https://mail.zoho.com/', 'Zoho Mail'], ['https://app.fastmail.com/', 'Fastmail']],
    calendar: ['calendario|calendar|agenda',
      ['https://calendar.google.com/', 'Google Calendar'], ['https://outlook.office.com/calendar/', 'Outlook Calendar', '', 'outlook.cloud.microsoft/calendar outlook.live.com/calendar'], ['https://calendar.notion.so/', 'Notion Calendar'], ['https://calendly.com/', 'Calendly', '', 'cal.com']],
    chat: ['chat|messaggi|messages',
      ['https://web.whatsapp.com/', 'WhatsApp', 'whats app'], ['https://app.slack.com/client', 'Slack', '', 'slack.com'], ['https://teams.microsoft.com/', 'Teams', 'microsoft teams', 'teams.live.com teams.cloud.microsoft'],
      ['https://web.telegram.org/', 'Telegram'], ['https://discord.com/app', 'Discord'], ['https://chat.google.com/', 'Google Chat'], ['https://www.messenger.com/', 'Messenger'], ['https://messages.google.com/web', 'Google Messages', '', 'app.element.io']],
    call: ['riunione|videochiamata|chiamata|meeting|video ?call|call',
      ['https://meet.google.com/', 'Google Meet', 'meet'], ['https://app.zoom.us/wc', 'Zoom', '', 'zoom.us'], ['https://web.webex.com/', 'Webex', '', 'webex.com whereby.com meet.jit.si']],
    docs: ['documento|documenti|documents?|docs?|bozza|draft',
      ['https://docs.google.com/document/u/0/', 'Google Docs', 'google doc'], ['https://word.cloud.microsoft/', 'Word', 'microsoft word'], ['https://www.overleaf.com/project', 'Overleaf', '', 'paper.dropbox.com quip.com coda.io']],
    sheets: ['fogli di calcolo|foglio di calcolo|foglio dei conti|foglio|fogli|spreadsheets?|sheets?',
      ['https://docs.google.com/spreadsheets/u/0/', 'Google Sheets', 'fogli google|foglio google|google sheet'], ['https://excel.cloud.microsoft/', 'Excel', 'microsoft excel'], ['https://airtable.com/', 'Airtable', '', 'smartsheet.com']],
    slides: ['presentazione|presentazioni|slides?|presentation',
      ['https://docs.google.com/presentation/u/0/', 'Google Slides'], ['https://powerpoint.cloud.microsoft/', 'PowerPoint', 'power point'], ['https://www.canva.com/', 'Canva'], ['https://gamma.app/', 'Gamma', '', 'pitch.com prezi.com']],
    notes: ['appunti|note|notes|notebook',
      ['https://keep.google.com/', 'Google Keep', 'keep notes'], ['https://www.notion.so/', 'Notion', '', 'app.notion.com notion.site'], ['https://www.evernote.com/client/web', 'Evernote'], ['https://onenote.cloud.microsoft/', 'OneNote', 'one note', 'obsidian.md roamresearch.com'], ['https://www.zotero.org/', 'Zotero', '', 'mendeley.com']],
    tasks: ['attivita|cose da fare|tasks?|to-?do(?: list)?',
      ['https://app.todoist.com/', 'Todoist', '', 'todoist.com'], ['https://trello.com/', 'Trello'], ['https://app.asana.com/', 'Asana'], ['https://app.clickup.com/', 'ClickUp', 'click up'], ['https://linear.app/', 'Linear'],
      ['https://monday.com/', 'monday.com'], ['https://www.atlassian.com/software/jira', 'Jira', '', 'atlassian.net'], ['https://tasks.google.com/', 'Google Tasks'], ['https://to-do.office.com/tasks/', 'Microsoft To Do', '', 'ticktick.com basecamp.com']],
    code: ['codice|code',
      ['https://github.com/', 'GitHub', 'git hub', 'github.dev'], ['https://gitlab.com/', 'GitLab', 'git lab', 'bitbucket.org dev.azure.com'], ['https://vscode.dev/', 'VS Code', 'vscode|visual studio code'], ['https://codepen.io/', 'CodePen', '', 'codesandbox.io stackblitz.com replit.com'],
      ['https://colab.research.google.com/', 'Google Colab', 'colab', 'kaggle.com'], ['https://supabase.com/dashboard', 'Supabase'], ['https://vercel.com/dashboard', 'Vercel', '', 'netlify.com']],
    reference: ['documentazione|documentation|fonti|sources|riferimenti|references?',
      ['https://developer.mozilla.org/', 'MDN'], ['https://stackoverflow.com/', 'Stack Overflow', 'stackoverflow', 'nodejs.org docs.python.org learn.microsoft.com developer.chrome.com react.dev docs.rs pkg.go.dev'], ['https://www.wikipedia.org/', 'Wikipedia', '', 'en.wikipedia.org it.wikipedia.org'],
      ['https://scholar.google.com/', 'Google Scholar', 'scholar', 'arxiv.org jstor.org pubmed.ncbi.nlm.nih.gov semanticscholar.org eur-lex.europa.eu infocuria.curia.europa.eu iate.europa.eu commons.wikimedia.org pandas.pydata.org devdocs.io'],
      ['https://www.treccani.it/', 'Treccani'], ['https://www.wordreference.com/', 'WordReference', 'word reference'], ['https://www.deepl.com/translator', 'DeepL', 'traduttore|translator', 'context.reverso.net'], ['https://translate.google.com/', 'Google Translate', 'google traduttore']],
    design: ['design|grafica',
      ['https://www.figma.com/files', 'Figma'], ['https://miro.com/app/dashboard/', 'Miro'], ['https://excalidraw.com/', 'Excalidraw', '', 'app.diagrams.net photopea.com'], ['https://dribbble.com/', 'Dribbble', '', 'behance.net sketch.com fonts.google.com coolors.co unsplash.com']],
    ai: ['assistente|assistant|intelligenza artificiale|ai|ia',
      ['https://claude.ai/', 'Claude'], ['https://claude.ai/code', 'Claude Code'], ['https://chatgpt.com/', 'ChatGPT', 'chat gpt'], ['https://gemini.google.com/app', 'Gemini'], ['https://www.perplexity.ai/', 'Perplexity'],
      ['https://copilot.microsoft.com/', 'Copilot'], ['https://notebooklm.google.com/', 'NotebookLM', 'notebook lm', 'chat.mistral.ai chat.deepseek.com grok.com aistudio.google.com']],
    files: ['file|files',
      ['https://drive.google.com/drive/my-drive', 'Google Drive', 'drive'], ['https://www.dropbox.com/home', 'Dropbox'], ['https://onedrive.live.com/', 'OneDrive', 'one drive', 'app.box.com sharepoint.com']],
    charts: ['grafici|grafico|charts?|borsa|mercati|markets?|stocks?',
      ['https://www.tradingview.com/chart/', 'TradingView', 'trading view', 'it.tradingview.com stockcharts.com barchart.com app.koyfin.com dexscreener.com'], ['https://finviz.com/', 'Finviz'], ['https://finance.yahoo.com/', 'Yahoo Finance'], ['https://www.investing.com/', 'Investing.com', 'investing', 'it.investing.com marketwatch.com forexfactory.com'],
      ['https://www.borsaitaliana.it/', 'Borsa Italiana'], ['https://www.coingecko.com/', 'CoinGecko', 'coin gecko'], ['https://coinmarketcap.com/', 'CoinMarketCap'], ['https://www.binance.com/', 'Binance', '', 'kraken.com coinbase.com'], ['https://www.degiro.it/', 'DEGIRO', '', 'web.degiro.com trader.degiro.nl']],
    news: ['notizie|giornali|news',
      ['https://news.google.com/', 'Google News'], ['https://www.ansa.it/', 'ANSA'], ['https://www.corriere.it/', 'Corriere'], ['https://www.repubblica.it/', 'Repubblica'], ['https://www.ilsole24ore.com/', 'Il Sole 24 Ore', '(?:il )?sole ?24 ?ore', 'lastampa.it milanofinanza.it ilpost.it tg24.sky.it'],
      ['https://www.bbc.com/news', 'BBC', '', 'bbc.co.uk'], ['https://www.nytimes.com/', 'New York Times', 'nytimes'], ['https://www.theguardian.com/', 'The Guardian', 'guardian'], ['https://www.reuters.com/', 'Reuters'], ['https://www.cnbc.com/', 'CNBC', '', 'bloomberg.com ft.com wsj.com apnews.com'], ['https://news.ycombinator.com/', 'Hacker News']],
    video: ['video|videos|film|movies?',
      ['https://www.youtube.com/', 'YouTube', 'you tube'], ['https://www.netflix.com/browse', 'Netflix'], ['https://www.twitch.tv/', 'Twitch'], ['https://www.primevideo.com/', 'Prime Video'], ['https://www.disneyplus.com/', 'Disney+', 'disney(?: ?plus)?'], ['https://www.raiplay.it/', 'RaiPlay', 'rai play'], ['https://www.dazn.com/', 'DAZN', '', 'vimeo.com nowtv.it']],
    music: ['musica|music',
      ['https://open.spotify.com/', 'Spotify'], ['https://music.youtube.com/', 'YouTube Music'], ['https://music.apple.com/', 'Apple Music'], ['https://soundcloud.com/', 'SoundCloud', '', 'deezer.com music.amazon.com']],
    social: ['social',
      ['https://www.linkedin.com/feed/', 'LinkedIn'], ['https://x.com/home', 'X.com', 'twitter', 'twitter.com'], ['https://www.facebook.com/', 'Facebook', '', 'business.facebook.com'], ['https://www.instagram.com/', 'Instagram'], ['https://www.reddit.com/', 'Reddit'],
      ['https://www.tiktok.com/', 'TikTok', 'tik tok'], ['https://bsky.app/', 'Bluesky', '', 'mastodon.social'], ['https://www.threads.com/', 'Threads', '', 'threads.net'], ['https://www.pinterest.com/', 'Pinterest', '', 'publish.buffer.com']],
    customers: ['crm|clienti|customers|ordini|orders',
      ['https://app.hubspot.com/', 'HubSpot'], ['https://login.salesforce.com/', 'Salesforce', '', 'salesforce.com force.com'], ['https://www.zendesk.com/', 'Zendesk'], ['https://app.intercom.com/', 'Intercom', '', 'freshdesk.com'], ['https://app.pipedrive.com/', 'Pipedrive', '', 'pipedrive.com'], ['https://dashboard.stripe.com/', 'Stripe'], ['https://admin.shopify.com/', 'Shopify', '', 'etsy.com paypal.com']],
    numbers: ['statistiche|numeri|dashboard|cruscotto|analytics',
      ['https://analytics.google.com/analytics/web/', 'Google Analytics'], ['https://search.google.com/search-console', 'Search Console'], ['https://ads.google.com/', 'Google Ads'], ['https://lookerstudio.google.com/', 'Looker Studio', 'looker'], ['https://app.powerbi.com/', 'Power BI', 'powerbi'], ['https://grafana.com/', 'Grafana', '', 'grafana.net datadoghq.com mixpanel.com'],
      ['https://sentry.io/', 'Sentry', '', 'dash.cloudflare.com trends.google.com githubstatus.com cloudflarestatus.com status.openai.com slack-status.com status.cloud.google.com health.aws.amazon.com']],
    maps: ['mappa|mappe|maps?', ['https://www.google.com/maps', 'Google Maps'], ['https://www.openstreetmap.org/', 'OpenStreetMap', '', 'waze.com flightradar24.com windy.com 17track.net']],
    clock: ['timer|cronometro|orologio|clock|pomodoro', ['https://pomofocus.io/', 'Pomofocus'], ['https://www.timeanddate.com/timer/', 'timeanddate', '', 'time.is'], ['https://track.toggl.com/timer', 'Toggl']],
  };

  // When the right kind is not open, one of these can stand in for it.
  const CLOSE = [['mail', 'calendar', 'tasks'], ['chat', 'call'], ['docs', 'notes', 'sheets', 'slides'], ['charts', 'news', 'numbers'], ['reference', 'docs', 'ai'], ['video', 'call', 'music'], ['code', 'ai']];

  const written = name => name.toLowerCase().replace(/[.+]/g, '\\$&');
  const sites = Object.entries(KINDS).flatMap(([kind, [, ...list]]) => list.map(([url, name, ways = '', hosts = '']) => ({ kind, url, name, names: [written(name), ways].filter(Boolean).join('|'), hosts })));

  // host/first folder -> kind and host -> kind. The first site on a host gives it its
  // kind, unless the host alone says nothing.
  const SAYS_NOTHING = ['google.com', 'docs.google.com'];
  const partsOf = (url) => { const { hostname, pathname } = new URL(url); return [hostname.replace(/^www\./, ''), pathname.split('/')[1]]; };
  const byHost = new Map();
  for (const { kind, url, hosts } of sites) {
    const [host, folder] = partsOf(url);
    if (folder) byHost.set(`${host}/${folder}`, kind);
    if (!byHost.has(host) && !SAYS_NOTHING.includes(host)) byHost.set(host, kind);
    for (const other of hosts.split(' ').filter(Boolean)) byHost.set(other, kind);
  }

  // Company servers say it in their first word: webmail.acme.it, gitlab.acme.it.
  const FIRST_WORD = { webmail: 'mail', mail: 'mail', posta: 'mail', gitlab: 'code', git: 'code', jira: 'tasks', grafana: 'numbers', localhost: 'code' };

  // What a page is for, or null. Looks at the address with its first folder, at the
  // address, at what it belongs to: acme.atlassian.net is atlassian.net. Then at its first word.
  function kindOf(url) {
    let host;
    let folder;
    try { [host, folder] = partsOf(url); } catch (error) { return null; }
    for (let name = host; name.includes('.'); name = name.slice(name.indexOf('.') + 1)) {
      const kind = byHost.get(`${name}/${folder}`) || byHost.get(name);
      if (kind) return kind;
    }
    const first = host.split('.')[0];
    return Object.prototype.hasOwnProperty.call(FIRST_WORD, first) ? FIRST_WORD[first] : null;
  }

  // What people call a site, or null: "Gmail" for mail.google.com. Where one host does
  // several jobs, only the exact folder has a name.
  const nameByHost = new Map();
  for (const { url, name } of sites) {
    const [host, folder] = partsOf(url);
    if (folder) nameByHost.set(`${host}/${folder}`, name);
    if (!nameByHost.has(host) && !SAYS_NOTHING.includes(host)) nameByHost.set(host, name);
  }
  function nameOf(url) {
    try {
      const [host, folder] = partsOf(url);
      return nameByHost.get(`${host}/${folder}`) || nameByHost.get(host) || null;
    } catch (error) { return null; }
  }

  const areClose = (a, b) => CLOSE.some(group => group.includes(a) && group.includes(b));
  const wordsFor = kind => KINDS[kind][0];
  const siteFor = kind => sites.find(site => site.kind === kind);

  return { kinds: Object.keys(KINDS), sites, kindOf, nameOf, areClose, wordsFor, siteFor };
})();

if (typeof module !== 'undefined') module.exports = WLM_SITES;
