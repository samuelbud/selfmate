/**
 * SelfMate: events finder (plan section 5d)
 * ------------------------------------------------------------
 * Once a week SelfMate reads a few event sites for the next days, keeps the events that match what you or your
 * partner like, and emails you the best picks. In the app: Dates → 🎟️ Events.
 *
 * Everything is a setting (⚙️ on the Events screen, or the Settings tab):
 *   EventInterests / PartnerEventInterests   types each of you likes (ids from EVENT_TYPES, comma separated)
 *   EventHide        kids, hungarian: what to drop before anything is kept
 *   EventSources     one web address per line; a line starting with # is switched off
 *   EventPicks       how many picks the email shows (10)
 *   EventEmailDay / EventEmailHour   when the weekly email goes out (Thu, 18)
 *
 * Any site works if it publishes schema.org events on its pages (most ticket sites do), or a calendar feed
 * (.ics / Meetup "events/ical"). Zile și Nopți and iaBilet have their own readers below.
 *
 * Run from the editor: fetchEvents() to read the sites now, weeklyEvents() to read them and send the email.
 */

// id, label, emoji. Order matters: the first that fits wins (food before craft: a bread workshop is food).
const EVENT_TYPES = [
  ['food', 'Food workshops', '🍳'], ['craft', 'Craft workshops', '🧶'], ['classical', 'Classical, opera & ballet', '🎻'],
  ['jazz', 'Jazz & acoustic', '🎷'], ['comedy', 'Improv & stand-up', '🎤'], ['film', 'Special film nights', '🎬'],
  ['exhibition', 'Exhibitions', '🖼️'], ['fair', 'Fairs & markets', '🎪'], ['sport', 'Standout sport (festivals, races)', '🧗'],
  ['match', 'Sports matches', '🤾'], ['fitness', 'Fitness & dance classes', '🧘'], ['club', 'Club nights & parties', '🪩'],
  ['theatre', 'Theatre & dance shows', '🎭'], ['concert', 'Concerts (bands)', '🎸'], ['social', 'Quiz, talks & meetups', '🗣️'],
  ['cinema', 'Regular cinema', '🍿'], ['other', 'Other', '📌'],
];
const EVENT_DAYS = 10;      // how far ahead to look for events
const WORKSHOP_DAYS = 45;   // workshops fill up and need booking, so they're shown further ahead
const WORKSHOP_TYPES = ['food', 'craft'];
// A source line is "web address | type": the type (optional) is what its events count as when their name doesn't say
// (everything at Numma is a food workshop). A line starting with # is switched off.
const EVENT_SOURCE_LINES = [
  ['https:/' + '/www.numma.ro/events-cache.json', 'food'],
  ['https:/' + '/alexandraconstantinescu.ro/wp-json/wc/store/v1/products?per_page=50&search=workshop', 'craft'],
  ['https:/' + '/littleceramicstudio.com/wp-json/wc/store/v1/products?per_page=50&search=workshop', 'craft'],
  ['https:/' + '/runoandka.com/en/collections/all.atom', 'craft'],
  ['https:/' + '/irika.ro/blogs/noutati-si-evenimente', 'craft'],
  ['https:/' + '/creativefoodlab.ro/sitemap.xml', 'food'],
  ['https:/' + '/www.cluj360.ro/wp-json/wp/v2/posts?search=atelier&per_page=40&_fields=date,title,link,excerpt,content', 'workshop'],
  ['https:/' + '/zilesinopti.ro/evenimente-cluj/', ''],
  ['https:/' + '/www.iabilet.ro/bilete-in-cluj-napoca/', ''],
  ['https:/' + '/www.eventbrite.com/d/romania--cluj-napoca/all-events/', ''],
].map(x => x[1] ? x[0] + ' | ' + x[1] : x[0]);
// onevent.ro answers 403 to every request from Google (2026-12-04), so it's kept switched off here; the Claude scout reads it.
const EVENT_SOURCE_OFF = '# https:/' + '/www.onevent.ro/cluj/atelier/ | craft   (blocks Google: the Claude scout reads it)';
const EVENT_DEFAULTS = {
  EventInterests: 'food, craft, classical, jazz, comedy, film, exhibition, fair, sport',
  EventHide: 'kids, hungarian',
  EventPicks: 10,
  EventEmailDay: 'Thu',
  EventEmailHour: 18,
  EventSources: EVENT_SOURCE_LINES.concat(EVENT_SOURCE_OFF).join('\n'),
};
const EVENT_SETTING_NOTES = {
  EventInterests: 'Event types you like (Events → ⚙️)', EventHide: 'kids, hungarian: events to leave out',
  EventPicks: 'How many picks the weekly events email shows', EventEmailDay: 'Day of the events email (Mon…Sun)',
  EventEmailHour: 'Hour of the events email (0–23)', EventSources: 'Event sites, one per line (# = switched off)',
};

// ---------- reading the sites (pure functions: text in, events out; tested in Node) ----------
const evDecode_ = s => String(s == null ? '' : s).replace(/<[^>]+>/g, ' ').replace(/&#0?38;|&amp;/g, '&').replace(/&#8211;|&ndash;/g, '–')
  .replace(/&#8212;|&mdash;/g, '—').replace(/&#8222;/g, '„').replace(/&#822[01];/g, '"').replace(/&#821[67];|&#0?39;|&apos;/g, "'")
  .replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
  .replace(/&#(\d+);/g, (m, n) => String.fromCharCode(+n)).replace(/\s+/g, ' ').trim();
const pad2_ = n => String(n).padStart(2, '0');

// Zile și Nopți: one page per day (…/evenimente-cluj/?zi=2026-12-05). Each event: time, category, title, place.
function evZsn_(html, day) {
  const out = [];
  String(html).split("<div class='kzn-sw-item'>").slice(1).forEach(part => {
    const a = part.match(/kzn-sw-item-titlu[^>]*>\s*<a href="(https?:\/\/[^"]*\/evenimente\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/);
    if (!a) return;   // news articles share the same layout; only /evenimente/ links are events
    const time = (part.match(/eicon-clock-o'><\/i>\s*(\d{1,2}:\d{2})/) || [])[1] || '';
    const cat = evDecode_((part.match(/kzn-sw-item-textsus-\d+'>([\s\S]*?)<\/div>/) || [])[1]);
    const venue = evDecode_((part.match(/eicon-map-pin'><\/i>\s*<a[^>]*>([\s\S]*?)<\/a>/) || [])[1]);
    out.push({ Title: evDecode_(a[2]), Start: day, Time: time.padStart(5, '0'), Venue: venue, Link: a[1], Category: cat });
  });
  return out;
}

// iaBilet city page: day + short Romanian month, title, place, a line of description (often "de la 19:00").
const RO_MONTHS = ['ian', 'feb', 'mar', 'apr', 'mai', 'iun', 'iul', 'aug', 'sep', 'oct', 'noi', 'dec'];
function evIabilet_(html, today) {
  const out = [], y = +today.slice(0, 4);
  String(html).split('data-event-list="item"').slice(1).forEach(part => {
    const link = (part.match(/<div class="title">\s*<a href="([^"]+)"/) || [])[1];
    const title = evDecode_((part.match(/<div class="title">[\s\S]*?<span>([\s\S]*?)<\/span>/) || [])[1]);
    const d = part.match(/date-day">\s*(\d{1,2})\s*<\/span>\s*<span class="date-month">\s*([a-zăî]+)/i);
    if (!link || !title || !d) return;
    const m = RO_MONTHS.indexOf(d[2].slice(0, 3).toLowerCase());
    if (m < 0) return;
    let start = y + '-' + pad2_(m + 1) + '-' + pad2_(d[1]);
    if (start < evShift_(today, -60)) start = (y + 1) + start.slice(4);   // a December page already listing January
    const venue = evDecode_((part.match(/class="venue">\s*<span>([\s\S]*?)<\/span>/) || [])[1]);
    const about = evDecode_((part.match(/<\/div>\s*<div>([\s\S]*?)<\/div>/) || [])[1]);
    const time = (about.match(/(?:de la|ora|orele|începând cu|incepand cu)\s*(\d{1,2}[:.]\d{2})/i) || [])[1] || '';
    out.push({ Title: title.replace(/^Cluj-Napoca:\s*/i, ''), Start: start, Time: time.replace('.', ':'), Venue: venue,
               Link: /^https?:/.test(link) ? link.split('?')[0] : 'https:/' + '/www.iabilet.ro' + link.split('?')[0], Category: '' });
  });
  return out;
}

// Any page with schema.org events in it (Eventbrite, onevent.ro, many ticket and venue sites).
function evJsonLd_(html) {
  const out = [], seen = new Set();
  const walk = x => {
    if (!x || typeof x !== 'object') return;
    if (Array.isArray(x)) return x.forEach(walk);
    const type = [].concat(x['@type'] || []).join(' ');
    if (/Event\b/.test(type) && x.name && x.startDate) {
      if (/Online/i.test(String(x.eventAttendanceMode || '')) && !/Mixed/i.test(String(x.eventAttendanceMode))) return;   // online only
      const s = String(x.startDate), e = String(x.endDate || ''), loc = [].concat(x.location || [])[0] || {};
      const offer = [].concat(x.offers || [])[0] || {}, price = offer.lowPrice != null ? offer.lowPrice : offer.price;
      const ev = { Title: evDecode_(x.name), Start: s.slice(0, 10), Time: /T\d{2}:\d{2}/.test(s) && !/T00:00(:00)?$/.test(s.slice(0, 19)) ? s.slice(11, 16) : '',
        End: e.slice(0, 10) > s.slice(0, 10) ? e.slice(0, 10) : '', Venue: evDecode_(typeof loc === 'string' ? loc : loc.name || ''),
        Link: String(x.url || ''), Category: '', Image: String([].concat(x.image || [])[0] || '').slice(0, 500),
        Price: price != null && price !== '' ? (Number(price) === 0 ? 'Free' : price + ' ' + (offer.priceCurrency || '')).trim() : '' };
      const k = ev.Title + '|' + ev.Start;
      if (!seen.has(k) && /^\d{4}-\d{2}-\d{2}$/.test(ev.Start)) { seen.add(k); out.push(ev); }
      return;
    }
    Object.keys(x).forEach(k => walk(x[k]));
  };
  (String(html).match(/<script[^>]*application\/ld\+json[^>]*>[\s\S]*?<\/script>/gi) || []).forEach(b => {
    try { walk(JSON.parse(b.replace(/^<script[^>]*>/i, '').replace(/<\/script>$/i, ''))); } catch (e) { /* a broken block: skip it */ }
  });
  return out;
}

// A list of events as data (.json), like Numma's: [{ name, date, endDate, location, url, image, soldOut }], or { events: [...] }.
// Times ending in Z are UTC and are turned into local time; sold-out ones are left out.
function evJsonList_(text, toLocal) {
  let d;
  try { d = JSON.parse(text); } catch (e) { return []; }
  const list = Array.isArray(d) ? d : [].concat((d && (d.events || d.items || d.data)) || []);
  const when = v => { v = String(v || ''); if (/Z$|[+-]\d{2}:?\d{2}$/.test(v) && /T\d{2}:\d{2}/.test(v)) { const l = toLocal(new Date(v)); return [l.slice(0, 10), l.slice(11, 16)]; }
    return [v.slice(0, 10), /T\d{2}:\d{2}/.test(v) && !/T00:00/.test(v) ? v.slice(11, 16) : '']; };
  return list.filter(x => x && (x.name || x.title) && (x.date || x.startDate || x.start) && !x.soldOut).map(x => {
    const s = when(x.date || x.startDate || x.start), e = when(x.endDate || x.end);
    return { Title: evDecode_(x.name || x.title), Start: s[0], Time: s[1], End: e[0] > s[0] ? e[0] : '', Venue: evDecode_(x.location || x.venue || ''),
             Link: String(x.url || x.link || ''), Category: '', Image: /^https?:/.test(x.image || '') ? String(x.image).slice(0, 500) : '' };
  }).filter(e => /^\d{4}-\d{2}-\d{2}$/.test(e.Start));
}

// A shop's public product list (WooCommerce, …/wp-json/wc/store/v1/products), as small studios sell workshop places:
// the date is either a "Session" option (2026-01-23 19:00) or in the name ("Workshop de ceramică sâmbătă, 12 decembrie ora 12:00").
// Sold-out and undated products (gift cards) are left out.
const RO_MONTHS_FULL = ['ianuarie', 'februarie', 'martie', 'aprilie', 'mai', 'iunie', 'iulie', 'august', 'septembrie', 'octombrie', 'noiembrie', 'decembrie'];
// A Romanian date in text: "12 decembrie", "5 decembrie, 2026", "joi, 29 octombrie 2026" or "12.12.2026", and a time
// after "ora", "orele", "de la" ("Ora: 13:00-15:00"). Without a year, a date over 60 days ago means next year.
function evRoDate_(text, today) {
  text = String(text);
  const m = text.match(new RegExp('\\b(\\d{1,2})\\s+(' + RO_MONTHS_FULL.join('|') + ')(?:,?\\s+(\\d{4}))?', 'i'));
  const n = text.match(/\b(\d{1,2})\.(\d{1,2})\.(20\d{2})\b/);
  let d;
  if (m && (!n || text.indexOf(m[0]) < text.indexOf(n[0]))) {
    const y = m[3] ? +m[3] : +today.slice(0, 4);
    d = y + '-' + pad2_(RO_MONTHS_FULL.indexOf(m[2].toLowerCase()) + 1) + '-' + pad2_(m[1]);
    if (!m[3] && d < evShift_(today, -60)) d = (y + 1) + d.slice(4);
  } else if (n && +n[2] >= 1 && +n[2] <= 12) d = n[3] + '-' + pad2_(n[2]) + '-' + pad2_(n[1]);
  else return null;
  const t = text.match(/(?:\bora|\borele|\bde la)\s*:?\s*(\d{1,2})[:.](\d{2})/i);
  return { day: d, time: t ? pad2_(t[1]) + ':' + t[2] : '' };
}

// A shop's product feed (Shopify: …/collections/all.atom), as Runo&Ka sells workshop places. Only dated products
// (date in the name, "12.12.2026", or in the text, "Data: 5 decembrie, 2026"); gift cards and patterns have none.
function evAtom_(text, today) {
  const out = [];
  String(text).split(/<entry[\s>]/).slice(1).forEach(x => {
    const tag = t => { const m = x.match(new RegExp('<' + t + '[^>]*>([\\s\\S]*?)</' + t + '>')); return m ? m[1].replace(/^\s*<!\[CDATA\[|\]\]>\s*$/g, '') : ''; };
    const title = evDecode_(tag('title')).trim(), type = evDecode_(tag('s:type')).trim();
    const body = evDecode_(tag('summary') || tag('content')).replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
    const link = (x.match(/<link[^>]*rel="alternate"[^>]*href="([^"]+)"/) || x.match(/<link[^>]*href="([^"]+)"/) || [])[1] || '';
    if (!title || /gift|card cadou|voucher|tipar|pattern/i.test(type + ' ' + title)) return;
    const when = evRoDate_(title, today) || evRoDate_(body.replace(/^.*?(Data|Date)\s*:/i, ''), today);
    if (!when) return;
    const price = (body.match(/Price:\s*([\d.,]+)/i) || [])[1];
    const place = (body.match(/Loca[țţt]ie\s*:\s*(.+?)(?:\s+(?:Facilitator\w*|Participarea|Pre[țţ]\w*|Durata)\b|$)/i) || [])[1] || '';
    const url = link.replace(/&amp;/g, '&');
    out.push({ Title: title.replace(/\s*\|\s*\d{1,2}\.\d{1,2}\.20\d{2}\s*$/, ''), Start: when.day, Time: when.time, Venue: place.slice(0, 120), Link: url,
               Price: price && +price > 0 ? +price + ' lei' : '', Category: /workshop|atelier|curs/i.test(type) ? 'atelier' : type,
               _avail: /\/products\/[^/?#]+$/.test(url) ? url + '.js' : '' });   // the feed doesn't say "sold out"; the product's own data does
  });
  return out;
}

// An event calendar block on a shop page (Irika's blog: day, month, name, time, place, sign-up link). No year is shown.
const RO_MONTHS_SHORT = ['ian', 'feb', 'mar', 'apr', 'mai', 'iun', 'iul', 'aug', 'sep', 'oct', 'noi', 'dec'];
function evCalCards_(html, today, base) {
  const out = [];
  String(html).split(/class="event-calender-item"/).slice(1).forEach(x => {
    const dm = x.match(/event-calender-date"[^>]*>\s*<span>\s*(\d{1,2})\s*<\/span>\s*<span>\s*([a-zăî]+)/i);
    if (!dm) return;
    const mi = RO_MONTHS_SHORT.indexOf(dm[2].toLowerCase().slice(0, 3));
    if (mi < 0) return;
    let d = today.slice(0, 4) + '-' + pad2_(mi + 1) + '-' + pad2_(dm[1]);
    if (d < evShift_(today, -60)) d = (+today.slice(0, 4) + 1) + d.slice(4);
    const head = evDecode_((x.match(/event-calender-heading"[^>]*>([\s\S]*?)<\//) || [])[1]).trim();
    const desc = evDecode_((x.match(/event-calender-desc"[^>]*>([\s\S]*?)<\/div>/) || [])[1]).replace(/\s+/g, ' ').trim();
    const time = (x.match(/event-timing[\s\S]*?(\d{1,2}:\d{2})/) || [])[1] || '';
    const place = evDecode_((x.match(/event-location"[\s\S]*?<\/svg>([\s\S]*?)<\/(?:a|span|li)>/) || [])[1]).replace(/\s+/g, ' ').trim();
    const href = (x.match(/class="button[^"]*"[^>]*href="([^"]+)"|href="([^"]+)"[^>]*class="button/) || []).slice(1).find(Boolean) || '';
    if (!head) return;
    out.push({ Title: [head, desc].filter(Boolean).join(': ').slice(0, 200), Start: d, Time: time ? time.padStart(5, '0') : '', Venue: place.slice(0, 120),
               Link: /^https?:/.test(href) ? href : href ? base + href : '', Category: 'atelier' });
  });
  return out;
}

// A sitemap whose addresses carry the date (Creative Food Lab: …/workshops/atelier-de-paine-cu-maia-…-dec-9-2026-18-00).
// The name comes from the address (no accents); a Romanian | Hungarian name keeps the Romanian part.
const EV_SLUG_HU = /^(kovaszos|kenyer|muhely|fozomuhely|szezonalis|karacsonyi|adventi|kalendarium|fuszer\w*|grillez\w*|oszi|vakacios|tini|ajandek\w*|unnepi|tavaszi|nyari|teli)$/;
function evSitemap_(xml, today) {
  const months = RO_MONTHS_FULL.concat(RO_MONTHS_SHORT, ['sept']);
  const out = [];
  (String(xml).match(/<url>[\s\S]*?<\/url>|<loc>[^<]+<\/loc>/g) || []).forEach(l => {
    const url = (l.match(/<loc>([^<]+)<\/loc>/) || [])[1].trim(), slug = decodeURIComponent(url.split('?')[0].replace(/\/$/, '').split('/').pop() || '');
    const lm = (l.match(/<lastmod>(\d{4}-\d{2}-\d{2})/) || [])[1];
    const ref = lm && lm < today ? lm : today;   // an address without a year: the year it was last changed
    const w = slug.toLowerCase().split('-');
    const mi = w.findIndex(x => months.includes(x));
    if (mi < 0 || /cutie|calendar|voucher|gift|card|cadou/.test(slug)) return;
    const mon = months.indexOf(w[mi]) % 12 + (w[mi] === 'sept' ? 8 : 0);
    let day, i = mi + 1;
    if (/^\d{1,2}$/.test(w[i] || '')) day = +w[i++]; else if (/^\d{1,2}$/.test(w[mi - 1] || '')) day = +w[mi - 1]; else return;
    let year = /^20\d{2}$/.test(w[i] || '') ? +w[i++] : 0;
    while (i < w.length && !/^\d/.test(w[i])) i++;                 // a weekday ("miercuri") before the time
    const hh = /^\d{1,2}$/.test(w[i] || '') ? w[i] : '', mm = /^\d{1,2}$/.test(w[i + 1] || '') ? w[i + 1] : '';
    let d = (year || +ref.slice(0, 4)) + '-' + pad2_(mon + 1) + '-' + pad2_(day);
    if (!year && d < evShift_(ref, -60)) d = (+ref.slice(0, 4) + 1) + d.slice(4);
    let words = w.slice(0, /^\d{1,2}$/.test(w[mi - 1] || '') ? mi - 1 : mi);
    const hu = words.findIndex(x => EV_SLUG_HU.test(x));
    if (hu >= 0 && hu < 2) return;                                  // a Hungarian-only entry (the Romanian one is listed too)
    if (hu > 0) words = words.slice(0, hu);
    while (words.length > 2 && words.indexOf(words[words.length - 1]) < words.length - 1) words.pop();   // "… babka … babka"
    if (!words.length) return;
    const title = words.join(' ').replace(/^./, c => c.toUpperCase());
    out.push({ Title: title, Start: d, Time: hh ? pad2_(hh) + ':' + pad2_(mm || 0) : '', Venue: '', Link: url, Category: '' });
  });
  return out;
}

// A WordPress site's posts (…/wp-json/wp/v2/posts?search=atelier&_fields=title,link,excerpt,content), as cluj360.ro writes
// about workshops (USAMV's bread classes, …). The event date is read from the title, then the text; undated posts are left out.
function evWpPosts_(text, today) {
  let list;
  try { list = JSON.parse(text); } catch (e) { return []; }
  if (!Array.isArray(list)) return [];
  const out = [];
  list.forEach(p => {
    const title = evDecode_((p.title || {}).rendered || p.title || '').trim();
    const ex = evDecode_((p.excerpt || {}).rendered || '').replace(/\s+/g, ' '), body = evDecode_((p.content || {}).rendered || '').replace(/\s+/g, ' ');
    // the year comes from when the post was written ("31 iulie" in a July post is that July), and the event can't be before it
    const ref = /^\d{4}-\d{2}-\d{2}/.test(p.date || '') ? String(p.date).slice(0, 10) : today;
    const when = evRoDate_(title, ref) || evRoDate_(ex, ref) || evRoDate_(body.slice(0, 1500), ref);
    if (!title || !when || when.day < evShift_(ref, -1)) return;
    const time = when.time || ((ex + ' ' + body.slice(0, 1500)).match(/(?:\bora|\borele|\bde la)\s*:?\s*(\d{1,2})[:.](\d{2})/i) || []).slice(1, 3).join(':');
    const place = (body.match(/\bla\s+((?:Sta[țţ]ia|Sala|Muzeul|Casa|Centrul|Facultatea|Biblioteca|Studio|Atelierul)[^.,;?!]{3,80})/) || [])[1] || '';
    out.push({ Title: title.slice(0, 200), Start: when.day, Time: time && time.length >= 4 ? time.padStart(5, '0') : '', Venue: place.trim(),
               Link: String(p.link || ''), Category: '' });
  });
  return out;
}
function evWoo_(text, today) {
  let list;
  try { list = JSON.parse(text); } catch (e) { return []; }
  if (!Array.isArray(list)) return [];
  const out = [];
  list.forEach(p => {
    if (!p || !p.name || p.is_in_stock === false || p.is_purchasable === false) return;
    const name = evDecode_(p.name), pr = p.prices || {};
    const price = pr.price ? (Number(pr.price) / Math.pow(10, Number(pr.currency_minor_unit) || 0)) + ' ' + (pr.currency_code === 'RON' ? 'lei' : pr.currency_code || '') : '';
    const base = { Link: String(p.permalink || ''), Venue: '', Category: '', Price: price.trim(),
      Image: String(((p.images || [])[0] || {}).src || '').slice(0, 500) };
    const sessions = [];
    (p.attributes || []).forEach(a => (a.terms || []).forEach(t => { const m = String(t.name).match(/^(\d{4}-\d{2}-\d{2})(?:[ T](\d{1,2}:\d{2}))?/); if (m) sessions.push({ day: m[1], time: m[2] ? m[2].padStart(5, '0') : '' }); }));
    const inName = evRoDate_(name, today);
    if (!sessions.length && inName) sessions.push(inName);
    const title = name.replace(new RegExp('[\\s,–-]*(luni|marți|marti|miercuri|joi|vineri|sâmbătă|sambata|duminică|duminica)?[\\s,]*\\d{1,2}\\s+(' + RO_MONTHS_FULL.join('|') + ')[\\s\\S]*$', 'i'), '').trim() || name;
    sessions.forEach(s => out.push(Object.assign({ Title: title, Start: s.day, Time: s.time }, base)));
  });
  return out;
}

// Calendar feeds (.ics, Meetup group "events/ical"). Times in UTC (ending in Z) are turned into local time.
function evIcal_(text, toLocal) {
  const out = [];
  const lines = String(text).replace(/\r?\n[ \t]/g, '').split(/\r?\n/);
  let ev = null;
  lines.forEach(l => {
    if (l === 'BEGIN:VEVENT') ev = {};
    else if (l === 'END:VEVENT' && ev) {
      if (ev.SUMMARY && ev.DTSTART) {
        let v = ev.DTSTART, start, time = '';
        if (/Z$/.test(v)) {
          const m = v.match(/(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z/);
          const loc = toLocal(new Date(Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6])));
          start = loc.slice(0, 10); time = loc.slice(11, 16);
        } else {
          start = v.slice(0, 4) + '-' + v.slice(4, 6) + '-' + v.slice(6, 8);
          if (/T\d{4}/.test(v)) time = v.slice(9, 11) + ':' + v.slice(11, 13);
        }
        const un = s => String(s || '').replace(/\\n/g, ' ').replace(/\\([,;\\])/g, '$1').trim();
        out.push({ Title: un(ev.SUMMARY), Start: start, Time: time, Venue: un(ev.LOCATION).split(',')[0], Link: un(ev.URL), Category: '' });
      }
      ev = null;
    } else if (ev) {
      const i = l.indexOf(':');
      if (i > 0) ev[l.slice(0, i).split(';')[0]] = l.slice(i + 1);
    }
  });
  return out;
}

// ---------- what kind of event is it ----------
const EV_RULES = [
  ['food', /\b(g[ăa]tit\w*|cooking|culinar\w*|p[âa]ine|bread|sourdough|maia|grill|bbq|barbecue|patiser\w*|cofet\w*|sushi|ramen|tacos|sarmale|kimchi|focaccia|babka|cocktail\w*|fermenta\w*|paste fresche|degustare|tasting|chef|buc[ăa]t[ăa]ri\w*|turt[ăa] dulce|gingerbread|f[őo]z[őo]\w*)\b/i, /eat ?& ?drink/i],
  ['craft', /\b(atelier\w*|workshop\w*|ceramic\w*|ol[ăa]rit|por[țţt]elan\w*|porcelain|tricot\w*|cro[șş]et\w*|crochet|knit\w*|coroni[țţ]\w*|wreath\w*|modelaj|handmade|lum[âa]n[ăa]ri|candle\w*|caligraf\w*|calligraph\w*|macrame|broder\w*|embroider\w*|linogravur\w*|bijuteri\w*|jewel\w*|decoupage|art ?& ?wine|pictur[ăa] pe|pictat|painting class|olari\w*|m[űu]hely\w*|sear[ăa] de crea[țţt]ie)\b/i, /^atelier$/i],
  ['classical', /(filarmonic\w*|\bopera\b|\boper[ăa]\b|balet\w*|ballet|simfonic\w*|symphon\w*|cvartet|quartet|recital|orchestr\w*|cameral[ăa]?|vivaldi|\bbach\b|mozart|beethoven|ceaikovski|tchaikovsky|chopin|sp[ăa]rg[ăa]torul de nuci|nutcracker|di[óo]t[öo]r[őo]|lacul lebedelor|swan lake|puccini|verdi|boema|boh[èe]me|\bcoral\w*|madrigal|colinde)/i, /oper[ăa]|balet|clasic/i],
  ['jazz', /(jazz|acustic|acoustic|blues|unplugged|listening session|swing|bossa|vinyl|vinil)/i, /vinyl|jazz/i],
  ['comedy', /(stand-?\s?up|comedy|comedie|improv\w*|\bimpro\b|open mic)/i, /stand-?up|comedy|improv/i],
  ['film', /(special screening|screening|maraton\w*|marathon|kinedok|documentar\w*|cine-?concert|film night|avanpremier\w*|retrospectiv\w*|festival de film|proiec[țţt]ie de film|proiec[țţt]ie special[ăa])/i, /documentar/i],
  ['exhibition', /(expozi[țţt]i\w*|exhibition|vernisaj|ki[áa]ll[íi]t[áa]s|galeri[ae]\b|gallery|muzeu|museum)/i, /expozi|pictur|sculptur|art expo/i],
  ['fair', /(t[âa]rg\w*|\bfair\b|market|bazar|christmas village)/i, /t[âa]rg/i],
  ['sport', /((escalad\w*|climb\w*|boulder\w*|c[ăa][țţt][ăa]r\w*)[\s\S]*(festival|concurs|competi\w*|\bcup\w*|campionat|\bopen\b|\bjam\b|night|noapte)|(festival|concurs|competi\w*|\bcupa\b|campionat)[\s\S]*(escalad\w*|climb\w*|boulder\w*)|semimaraton|ultramaraton|\btrail\b|\bcros\b|duatlon|triatlon|\bmtb\b|cicli\w* race)/i, null],
  ['match', /(handbal|fotbal|baschet|volei|hochei|\bmeci\b|\bvs\.?\s)/i, /^sport$|handbal|fotbal/i],
  ['fitness', /(pilates|\byoga\b|fitness|zumba|curs de dans|dance class|wellness|medita[țţt]i\w*|meditation)/i, /wellness/i],
  ['club', /(\bdj\b|dj set|\bparty\b|petrecere|techno|\bhouse\b|drum ?(&|n|and) ?bass|\brave\b|\bbal(ul)?\b)/i, /party/i],
  ['theatre', /(teatru|spectacol|premier[ăa]|performance|dans contemporan|musical|\bplay\b|el[őo]ad[áa]s)/i, /teatru|spectacol|performing|dans|musical|show/i],
  ['concert', /(concert|\blive\b|turneu|\btour\b|lansare (dublu )?(album|vinil))/i, /concert|muzic|lansare album/i],
  ['social', /(quiz|karaoke|meetup|networking|language exchange|board ?game|poezie|poetry|lansare (de )?(carte|volum)|\bbook\b|\btalk\b|conferin[țţt]\w*|schimb de haine|swap)/i, /quiz|carte/i],
  ['cinema', /(\bfilm\b|cinema|proiec[țţt]ie)/i, /film/i],
];
const EV_KIDS = /(copii|copil\b|kids|children|gyerek\w*|familie|family|bebe|mo[șş] (nicolae|cr[ăa]ciun)|mos craciun|mickey|frozen|spiridu\w*|ghetu[țţ]\w*|p[ăa]pu[șş]\w*|cipi [șş]i|burattino|chei[țţ]a de aur|aranykulcs\w*|fidibusz|kids sundays)/i;
const EV_HU_WORDS = /\b(és|műhely\w*|előadás|karácsony\w*|kiállítás|gyerek\w*|szülinap|vagyok|ünnep\w*|téli|havában|halódik|eljöhetnél|hozzám|királyi|magyar|nyelvű)\b/i;
function evKind_(e) {
  const title = String(e.Title || '').replace(/\s@\s.*$/, ''), cat = String(e.Category || ''), venue = String(e.Venue || '');
  const kids = (EV_KIDS.test(title) || /copii|kids/i.test(cat)) && !/adul[țţt]i|adults|tineri adul/i.test(title);
  const hu = (/[őűŐŰ]/.test(title) || EV_HU_WORDS.test(title) || (title.match(/[áéíóöúü]/gi) || []).length >= 2) && !/[ăâîșşțţĂÂÎȘŞȚŢ]/.test(title);
  // The name decides first (a karaoke night the site files under "Party" is still karaoke), then the site's category, then the place.
  const hit = EV_RULES.find(r => r[1].test(title)) || EV_RULES.find(r => r[2] && r[2].test(cat)) ||
    (/filarmonic|oper[ae] na[țţt]ional/i.test(venue) ? EV_RULES[2] : null);
  return { type: hit ? hit[0] : 'other', kids, hu };
}

// ---------- matching and picking (the app does the same in pickEvents) ----------
const evList_ = s => String(s == null ? '' : s).split(',').map(x => x.trim()).filter(Boolean);
function evInterests_(s) {
  return { owner: evList_(s.EventInterests === undefined ? EVENT_DEFAULTS.EventInterests : s.EventInterests),
           partner: evList_(s.PartnerEventInterests) };
}
const evLast_ = e => [e.End, e.Start].concat(evList_(e.Days)).filter(Boolean).sort().pop() || '';
function evShift_(iso, n) { const d = new Date(Date.UTC(+iso.slice(0, 4), iso.slice(5, 7) - 1, +iso.slice(8, 10) + n)); return d.toISOString().slice(0, 10); }
// Next date the event is on, from `today` (a several-day event that already started: today).
function evNext_(e, today) {
  const days = evList_(e.Days).concat(e.Start || []).filter(d => d >= today).sort();
  if (days.length) return days[0];
  return e.End && e.End >= today && e.Start <= today ? today : '';
}
// Picks for `role` (owner | partner): liked by either of you, not skipped by `role`; workshops (w) up to
// WORKSHOP_DAYS ahead, as they need booking, other events up to EVENT_DAYS.
function evPicks_(events, s, role, today) {
  const like = evInterests_(s), other = role === 'owner' ? 'partner' : 'owner';
  const mine = role === 'owner' ? 'MyStatus' : 'PartnerStatus';
  const until = evShift_(today, EVENT_DAYS), untilW = evShift_(today, WORKSHOP_DAYS);
  return events.map(e => {
    const next = evNext_(e, today), m = like[role].includes(e.Type), o = like[other].includes(e.Type), w = WORKSHOP_TYPES.includes(e.Type);
    return { e, next, m, o, w, score: (m && o ? 4 : m ? 2 : o ? 1 : 0) + (e.Booking === 'yes' ? 0.5 : 0) };
  }).filter(x => x.next && x.next <= (x.w ? untilW : until) && x.e[mine] !== 'skip' && (x.score >= 1 || x.e.Source === 'manual' || x.e[mine] || x.e[mine === 'MyStatus' ? 'PartnerStatus' : 'MyStatus']))
    .sort((a, b) => b.score - a.score || (a.next < b.next ? -1 : a.next > b.next ? 1 : 0));
}
const evByDate_ = (a, b) => a.next < b.next ? -1 : a.next > b.next ? 1 : String(a.e.Time || '') < String(b.e.Time || '') ? -1 : 1;
// The best n, at most 3 of one type while others are left (so a week with many concerts still shows a play), by date.
// Events either of you already marked Going or Maybe always come along, on top of the n.
function evTop_(picks, n) {
  const marked = x => ['going', 'maybe'].includes(x.e.MyStatus) || ['going', 'maybe'].includes(x.e.PartnerStatus);
  const rest = picks.filter(x => !marked(x)), chosen = [], per = {};
  rest.forEach(x => { if (chosen.length < n && (per[x.e.Type] || 0) < 3) { chosen.push(x); per[x.e.Type] = (per[x.e.Type] || 0) + 1; } });
  rest.forEach(x => { if (chosen.length < n && !chosen.includes(x)) chosen.push(x); });
  return picks.filter(marked).concat(chosen).sort(evByDate_);
}

// ---------- the weekly run ----------
const evNorm_ = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/^cluj[- ]napoca:\s*/, '')
  .replace(/\s@\s.*$/, '').replace(/\s[|–-]\s*cluj[- ]napoca\s*$/, '').replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 60);
function evId_(s) {   // short, stable id (FNV-1a)
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return 'ev' + h.toString(36);
}
const evSourceName_ = url => String(url).replace(/^https?:\/\/(www\.|m\.)?/i, '').split(/[/?#]/)[0];
function evReader_(url) {
  if (/\/wp-json\/wc\/store\//i.test(url)) return 'woo';
  if (/\/wp-json\/wp\/v2\/posts/i.test(url)) return 'wp';
  if (/\.atom(\?|$)/i.test(url)) return 'atom';
  if (/sitemap[^/]*\.xml(\?|$)/i.test(url)) return 'sitemap';
  if (/\.json(\?|$)/i.test(url)) return 'json';
  if (/zilesinopti\.ro/i.test(url)) return 'zsn';
  if (/iabilet\.ro/i.test(url)) return 'iabilet';
  if (/\.ics(\?|$)|\/ical\/?(\?|$)/i.test(url)) return 'ical';
  return 'jsonld';
}

// Group what the sites found: one row per event, the same show on several days gets those days in Days.
function evMerge_(found, today) {
  const until = evShift_(today, WORKSHOP_DAYS), by = {};
  found.forEach(e => {
    if (!e.Title || !/^\d{4}-\d{2}-\d{2}$/.test(e.Start) || e.Start > until || (e.End || e.Start) < today) return;
    const k = evNorm_(e.Title);
    if (!k) return;
    const g = by[k];
    if (!g) { by[k] = Object.assign({ _days: [e.Start] }, e); return; }
    if (!g._days.includes(e.Start)) g._days.push(e.Start);
    ['Time', 'Venue', 'Link', 'Image', 'Price', 'End', 'Category'].forEach(f => { if (!g[f] && e[f]) g[f] = e[f]; });
  });
  return Object.keys(by).map(k => {
    const g = by[k], days = g._days.sort();
    if (days.length > 4) { g.Start = days[0]; g.End = g.End && g.End > days[days.length - 1] ? g.End : days[days.length - 1]; g.Days = ''; }   // runs every day: a from–to
    else { g.Start = days[0]; g.Days = days.length > 1 ? days.join(', ') : ''; }
    delete g._days;
    g._key = k;
    return g;
  });
}

// Fetch all at once; if one site breaks the connection (fetchAll then fails for all), fetch each on its own so the
// others still come through and the broken one gets its own error ({ error } in its place).
function evFetchAll_(reqs) {
  if (!reqs.length) return [];
  try { return UrlFetchApp.fetchAll(reqs); } catch (e) {
    return reqs.map(q => { try { return UrlFetchApp.fetch(q.url, q); } catch (e2) { return { error: String(e2.message || e2).replace(/^Exception:\s*/, '').slice(0, 120) }; } });
  }
}

// Read the sites, keep what matches, tidy old rows. Returns what happened per site (also shown in the app).
// If the run fails anyway, the screen says so (Last look: … ⚠️ and why) instead of keeping the old result.
function fetchEvents() {
  try { return evFetchRun_(); } catch (e) {
    const msg = String(e.message || e).replace(/^Exception:\s*/, '').slice(0, 200);
    setProp_('EVENTS_LAST', JSON.stringify({ at: new Date().toISOString(), added: 0, updated: 0, removed: 0, error: msg, sources: [] }));
    throw new Error('Looking for events failed: ' + msg);
  }
}
function evFetchRun_() {
  ensureEvents_();
  const s = settings_(), today = iso_(new Date());
  const sources = String(s.EventSources || '').split(/\r?\n/).map(x => x.trim()).filter(x => x && !/^#/.test(x))
    .map(x => { const i = x.indexOf(' | '); return { url: (i < 0 ? x : x.slice(0, i)).trim(), hint: i < 0 ? '' : x.slice(i + 3).trim().split(/\s/)[0] }; });
  const reqs = [], meta = [];
  const head = { 'User-Agent': 'Mozilla/5.0 (Linux; Android 14; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Mobile Safari/537.36',
                 'Accept-Language': 'ro-RO,ro;q=0.9,en;q=0.8' };
  sources.forEach(src => {
    const url = src.url, how = evReader_(url);
    const pages = how === 'zsn' ? Array.from({ length: WORKSHOP_DAYS + 1 }, (_, i) => evShift_(today, i)) : [''];   // one page a day; past EVENT_DAYS only workshops are kept
    pages.forEach(day => {
      reqs.push({ url: day ? url + (url.includes('?') ? '&' : '?') + 'zi=' + day : url, muteHttpExceptions: true, followRedirects: true, headers: head });
      meta.push({ url, how, day, hint: src.hint });
    });
  });
  const res = evFetchAll_(reqs);
  const health = {}, found = [];
  res.forEach((r, i) => {
    const m = meta[i], h = health[m.url] = health[m.url] || { name: evSourceName_(m.url), found: 0, kept: 0, err: '' };
    try {
      if (r.error) { h.err = r.error; return; }
      if (r.getResponseCode() >= 400) { h.err = 'The site answered ' + r.getResponseCode(); return; }
      const text = r.getContentText();
      const local = d => Utilities.formatDate(d, Session.getScriptTimeZone(), "yyyy-MM-dd'T'HH:mm");
      const list = m.how === 'zsn' ? evZsn_(text, m.day) : m.how === 'iabilet' ? evIabilet_(text, today)
        : m.how === 'ical' ? evIcal_(text, local) : m.how === 'json' ? evJsonList_(text, local) : m.how === 'woo' ? evWoo_(text, today)
        : m.how === 'wp' ? evWpPosts_(text, today) : m.how === 'atom' ? evAtom_(text, today) : m.how === 'sitemap' ? evSitemap_(text, today)
        : evJsonLd_(text).concat(/event-calender-item/.test(text) ? evCalCards_(text, today, m.url.split('/').slice(0, 3).join('/')) : []);
      list.forEach(e => { e.Source = h.name; e._src = m.url; e._hint = m.hint; });
      h.found += list.length;
      Array.prototype.push.apply(found, list);
    } catch (e) { h.err = String(e.message || e).slice(0, 120); }
  });
  // Shop feed workshops coming up: ask each product whether places are left, and leave out the sold-out ones.
  const check = found.filter(e => e._avail && e.Start >= today && e.Start <= evShift_(today, WORKSHOP_DAYS));
  if (check.length) {
    const ans = evFetchAll_(check.map(e => ({ url: e._avail, muteHttpExceptions: true, followRedirects: true, headers: head })));
    ans.forEach((r, i) => { try { if (!r.error && r.getResponseCode() < 400 && JSON.parse(r.getContentText()).available === false) check[i]._soldOut = true; } catch (e) {} });
    for (let i = found.length - 1; i >= 0; i--) if (found[i]._soldOut) found.splice(i, 1);
  }
  const hide = evList_(s.EventHide === undefined ? EVENT_DEFAULTS.EventHide : s.EventHide);
  const like = evInterests_(s), wanted = new Set(like.owner.concat(like.partner));
  const soon = evShift_(today, EVENT_DAYS);
  const keep = evMerge_(found, today).filter(e => {
    const k = evKind_(e);
    // a workshop place's own list: what isn't clearly a workshop of the other kind counts as the place's kind
    // "| workshop": only what reads as a food or craft workshop is kept (a news site's posts)
    e.Type = e._hint && e._hint !== 'workshop' && !WORKSHOP_TYPES.includes(k.type) ? e._hint : k.type;
    if (e._hint === 'workshop' && !WORKSHOP_TYPES.includes(e.Type)) return false;
    return !(hide.includes('kids') && k.kids) && !(hide.includes('hungarian') && k.hu) && wanted.has(e.Type) &&
      (WORKSHOP_TYPES.includes(e.Type) || e.Start <= soon);   // workshops: up to WORKSHOP_DAYS ahead; other events: EVENT_DAYS
  });

  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  let added = 0, updated = 0, removed = 0;
  try {
    const rows = read_('Events');
    const open = {};   // rows still running or to come, by name
    rows.forEach(r => { if (evLast_(r) >= today) open[evNorm_(r.Title)] = r; });
    const fresh = [];
    keep.forEach(e => {
      const r = open[e._key];
      if (r) {   // seen before: add any new days, fill in what was missing; never touch what you changed
        const v = {}, days = [...new Set(evList_(r.Days).concat(r.Start ? [r.Start] : [], evList_(e.Days), [e.Start]))].sort();
        if (!r.End && !e.End && days.length > 1 && days.join(', ') !== evList_(r.Days).join(', ')) v.Days = days.join(', ');
        if (e.End && e.End > (r.End || '')) v.End = e.End;
        ['Time', 'Venue', 'Link', 'Image', 'Price'].forEach(f => { if (!r[f] && e[f]) v[f] = e[f]; });
        if (Object.keys(v).length) { update_('Events', r._row, v); updated++; }
      } else {
        fresh.push({ Id: evId_(e._key + '|' + e.Start), Title: e.Title.slice(0, 200), Start: e.Start, Time: e.Time || '', End: e.End || '',
          Days: e.Days || '', Venue: (e.Venue || '').slice(0, 120), Link: e.Link || '', Price: e.Price || '', Type: e.Type, Source: e.Source,
          Added: today, Booking: ['food', 'craft'].includes(e.Type) || /iabilet|eventbrite/i.test(e.Source) ? 'yes' : '', Image: e.Image || '' });
        open[e._key] = fresh[fresh.length - 1];
        health[e._src].kept++;
      }
    });
    keep.forEach(e => { if (open[e._key] && !fresh.includes(open[e._key])) health[e._src].kept++; });
    if (fresh.length) {
      const head = TABS.Events;
      appendRows_('Events', fresh.map(o => head.map(h => o[h])));
      added = fresh.length;
    }
    // Over two weeks ago and nobody marked it: remove (rows from the bottom up, so the numbers above stay right).
    const old = read_('Events').filter(r => r.Source !== 'manual' && !r.MyStatus && !r.PartnerStatus && evLast_(r) && evLast_(r) < evShift_(today, -14));
    old.map(r => r._row).sort((a, b) => b - a).forEach(n => sheet_('Events').deleteRow(n));
    removed = old.length;
  } finally {
    lock.releaseLock();
  }
  const out = { at: new Date().toISOString(), added, updated, removed, sources: Object.keys(health).map(k => health[k]) };
  setProp_('EVENTS_LAST', JSON.stringify(out));
  return out;
}

// Weekly: read the sites, then send each of you the picks.
function weeklyEvents() {
  fetchEvents();
  sendEventsEmail();
}
function sendEventsEmail() {
  const s = settings_(), l = links_(), today = iso_(new Date()), events = read_('Events');
  const n = Math.max(1, Number(s.EventPicks) || EVENT_DEFAULTS.EventPicks);
  [['owner', s.OwnerEmail, l.owner], ['partner', s.PartnerEmail, l.partner]].forEach(p => {
    if (!p[1]) return;
    const picks = evPicks_(events, s, p[0], today);
    const shops = picks.filter(x => x.w).sort(evByDate_), others = picks.filter(x => !x.w), top = evTop_(others, n);
    if (!shops.length && !top.length) return;
    const count = (k, word) => k ? k + ' ' + word + (k === 1 ? '' : 's') : '';
    MailApp.sendEmail({ to: p[1], subject: '🧶 SelfMate: ' + [count(shops.length, 'workshop'), count(top.length, 'event')].filter(Boolean).join(' + '),
      htmlBody: evEmailHtml_(shops, top, others.length - top.length, p[0], s, p[2] + '&open=events') });
  });
}
// Workshops first (all of them, as places fill up), then the other picks for the next days.
function evEmailHtml_(shops, top, more, role, s, link) {
  const type = id => EVENT_TYPES.find(t => t[0] === id) || EVENT_TYPES[EVENT_TYPES.length - 1];
  const esc = x => String(x == null ? '' : x).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const other = role === 'owner' ? s.PartnerName || 'your partner' : s.OwnerName || 'your partner';
  const day = iso => { const d = new Date(Date.UTC(+iso.slice(0, 4), iso.slice(5, 7) - 1, +iso.slice(8, 10)));
    return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getUTCDay()] + ' ' + d.getUTCDate() + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()]; };
  const rows = list => '<table style="border-collapse:collapse">' + list.map(x => {
    const e = x.e, t = type(e.Type), who = x.m && x.o ? '👥 you both' : x.m ? '' : 'for ' + esc(other);
    const going = ['going', 'maybe'].includes(e.MyStatus) || ['going', 'maybe'].includes(e.PartnerStatus) ? '✓ marked' : '';
    const name = /^https?:\/\//.test(e.Link || '') ? '<a href="' + esc(e.Link) + '" style="color:#2f6b3a">' + esc(e.Title) + '</a>' : esc(e.Title);
    return '<tr><td style="padding:6px 10px 6px 0;vertical-align:top;white-space:nowrap;color:#555">' + day(x.next) + (e.Time ? '<br>' + esc(e.Time) : '') + '</td>' +
      '<td style="padding:6px 0;vertical-align:top">' + t[2] + ' <b>' + name + '</b><br><span style="color:#666;font-size:13px">' +
      [esc(e.Venue), e.Price ? esc(e.Price) : '', e.Booking === 'yes' && e.Booked !== 'yes' ? 'book ahead' : '', who, going].filter(Boolean).join(' · ') + '</span></td></tr>';
  }).join('') + '</table>';
  const h = (t, sub) => '<h2 style="margin:18px 0 4px">' + t + '</h2>' + (sub ? '<p style="margin:0 0 8px;color:#555">' + sub + '</p>' : '');
  return '<div style="font-family:sans-serif;line-height:1.45;max-width:560px">' +
    (shops.length ? h('🧶 Workshops', 'The next ' + Math.round(WORKSHOP_DAYS / 7) + ' weeks. Places fill up, so book early.') + rows(shops) : '') +
    (top.length ? h('🎟️ Events for the next days', 'Picked from what you and ' + esc(other) + ' like.') + rows(top) : '') +
    (more > 0 ? '<p style="color:#555">' + more + ' more in the app.</p>' : '') +
    '<p style="color:#555">Mark Going, Maybe or Skip in the app.</p>' +
    '<p><a href="' + esc(link) + '" style="background:#2f6b3a;color:#fff;padding:8px 14px;border-radius:8px;text-decoration:none">Open in SelfMate</a></p></div>';
}

// ---------- set-up and app actions ----------
// The Events tab, its settings and the weekly trigger (EventEmailDay / EventEmailHour). Safe to run again.
function ensureEvents_() {
  if (!sheet_('Events')) ensureTabs_(ss_());
  const s = settings_();
  Object.keys(EVENT_DEFAULTS).forEach(k => { if (s[k] === undefined) append_('Settings', { Key: k, Value: EVENT_DEFAULTS[k], Notes: EVENT_SETTING_NOTES[k] || '' }); });
}
// Once, for a sheet set up before the workshop places were read directly: add the new sites to your list (what you
// switched off stays off), switch off onevent.ro (it blocks Google; the scout reads it) and make sure workshops are on.
function evUpgradeSources_() {
  const s = settings_(), lines = String(s.EventSources || '').split(/\r?\n/).map(x => x.trim()).filter(Boolean);
  const addr = x => x.replace(/^#\s*/, '').split(' | ')[0].trim();
  const have = new Set(lines.map(addr));
  const out = lines.map(x => /onevent\.ro/.test(x) && !/^#/.test(x) ? EVENT_SOURCE_OFF : x);
  EVENT_SOURCE_LINES.filter(x => !have.has(addr(x))).reverse().forEach(x => out.unshift(x));   // workshop places first
  if (!out.some(x => /onevent\.ro/.test(x))) out.push(EVENT_SOURCE_OFF);
  setSetting_('EventSources', out.join('\n'));
  if (s.EventInterests !== undefined) {
    const like = evList_(s.EventInterests);
    WORKSHOP_TYPES.filter(t => !like.includes(t)).forEach(t => like.unshift(t));
    setSetting_('EventInterests', like.join(', '));
  }
}
function eventTriggers_() {
  ScriptApp.getProjectTriggers().forEach(t => { if (t.getHandlerFunction() === 'weeklyEvents') ScriptApp.deleteTrigger(t); });
  const s = settings_(), days = { Mon: 'MONDAY', Tue: 'TUESDAY', Wed: 'WEDNESDAY', Thu: 'THURSDAY', Fri: 'FRIDAY', Sat: 'SATURDAY', Sun: 'SUNDAY' };
  const day = days[String(s.EventEmailDay || 'Thu').slice(0, 3)] || 'THURSDAY';
  const hour = Math.min(23, Math.max(0, Math.round(Number(s.EventEmailHour === '' || s.EventEmailHour == null ? 18 : s.EventEmailHour))));
  ScriptApp.newTrigger('weeklyEvents').timeBased().onWeekDay(ScriptApp.WeekDay[day]).atHour(hour).create();
}
// Going / Maybe / Skip: each of you has your own column; found by Id, so moving rows can't mix them up.
function eventStatus_(who, id, status) {
  if (!['going', 'maybe', 'skip', ''].includes(status)) throw new Error('Unknown choice');
  const r = read_('Events').find(x => String(x.Id) === String(id));
  if (!r) throw new Error('This event is no longer in the list. Pull down to refresh.');
  update_('Events', r._row, { [who.role === 'owner' ? 'MyStatus' : 'PartnerStatus']: status });
  return true;
}
function eventsFor_(today) {
  return read_('Events').filter(r => !evLast_(r) || evLast_(r) >= evShift_(today, -1));
}
function eventsInfo_() {
  try { return JSON.parse(prop_('EVENTS_LAST') || 'null'); } catch (e) { return null; }
}
