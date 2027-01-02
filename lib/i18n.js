// A small translator. The English text in the code is the key; a locale file
// registers a dictionary from that English text to the translation. A missing
// entry falls back to English, so a new string is never blank.
//   t('Layout "{name}" saved.', { name })
const I18N = (() => {
  // What is said about Chrome is true of the browsers made from it too, under their names.
  const MADE_FROM_IT = { 'Microsoft Edge': 'Edge', Brave: 'Brave', Opera: 'Opera', 'Opera GX': 'Opera', Vivaldi: 'Vivaldi' };
  function nameOf(brands) {
    const known = (brands || []).find(({ brand }) => Object.prototype.hasOwnProperty.call(MADE_FROM_IT, brand));
    return known ? MADE_FROM_IT[known.brand] : 'Chrome';
  }
  let browser = nameOf(typeof navigator === 'object' && navigator.userAgentData ? navigator.userAgentData.brands : []);

  const dictionaries = {};
  let active = {};
  let language = 'en';

  function uiLanguage() {
    try {
      if (typeof chrome !== 'undefined' && chrome.i18n && chrome.i18n.getUILanguage) return chrome.i18n.getUILanguage();
    } catch (e) { /* fall through */ }
    return (typeof process !== 'undefined' && process.env && process.env.WLM_LANG) || 'en';
  }

  function select(lang) {
    language = String(lang || 'en').toLowerCase().split(/[-_]/)[0];
    active = dictionaries[language] || {};
  }

  function register(lang, dictionary) {
    dictionaries[lang] = dictionary;
    if (lang === language) active = dictionary;
  }

  function format(template, values) {
    return template.replace(/\{(\w+)\}/g, (match, key) => (values && key in values ? String(values[key]) : match));
  }

  const translate = text => (Object.prototype.hasOwnProperty.call(active, text) ? active[text] : text).replace(/\bChrome\b/g, browser);
  const t = (text, values) => format(translate(text), values);

  // "1 window" / "3 windows". The two forms are separate dictionary entries so
  // each language can inflect them.
  function count(n, word) {
    return t(n === 1 ? `{n} ${word}` : `{n} ${word}s`, { n });
  }

  // Translates the static text of a page and the attributes people read or hear,
  // then fills in {placeholders} such as {brand}. Text that is not in the
  // dictionary is left alone.
  function localizeDocument(root, values = {}) {
    const doc = root.ownerDocument || root;
    const localize = text => {
      const trimmed = text.trim();
      if (!trimmed) return text;
      return text.replace(trimmed, () => format(translate(trimmed), values));
    };
    const walker = doc.createTreeWalker(root, 4 /* NodeFilter.SHOW_TEXT */);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    for (const node of nodes) {
      const parent = node.parentNode && node.parentNode.nodeName;
      if (parent !== 'SCRIPT' && parent !== 'STYLE') node.nodeValue = localize(node.nodeValue);
    }
    for (const el of root.querySelectorAll('[placeholder],[title],[aria-label],[alt]')) {
      for (const attr of ['placeholder', 'title', 'aria-label', 'alt']) {
        if (el.hasAttribute(attr)) el.setAttribute(attr, localize(el.getAttribute(attr)));
      }
    }
    if (doc.documentElement) doc.documentElement.lang = dictionaries[language] ? language : 'en'; // the language of the text, not of the browser
  }

  select(uiLanguage());
  return { t, count, register, select, format, localizeDocument, language: () => language, dictionaries, nameOf, browser: () => browser, call: (name) => { browser = name; } };
})();
const t = I18N.t;

if (typeof module !== 'undefined') module.exports = I18N;
