// Live data: weather from Open-Meteo, and places for any other city from OpenStreetMap.
const get = async (url, o) => { const r = await fetch(url, { signal: AbortSignal.timeout(25000), ...o }); if (!r.ok) throw new Error(`${new URL(url).host} answered ${r.status}`); return r.json(); };

// Returns { day: [fromMinute, toMinute] } for days with two or more likely wet hours between 8 AM and 9 PM.
export async function rainForecast(trip) {
  const end = new Date(Date.parse(trip.start) + (trip.days - 1) * 864e5).toISOString().slice(0, 10), ahead = (Date.parse(end) - Date.now()) / 864e5;
  if (ahead > 15 || ahead < -1) return null; // the forecast only covers 16 days
  const j = await get(`https://api.open-meteo.com/v1/forecast?latitude=${trip.gate.lat}&longitude=${trip.gate.lon}&hourly=precipitation_probability&timezone=auto&start_date=${trip.start}&end_date=${end}`);
  return wetHours(j.hourly.precipitation_probability);
}

export function wetHours(chance) {
  const out = {};
  for (let d = 0; d * 24 < chance.length; d++) {
    const wet = [];
    for (let h = 8; h < 21; h++) if (chance[d * 24 + h] >= 60) wet.push(h);
    if (wet.length >= 2) out[d] = [wet[0] * 60, (wet.at(-1) + 1) * 60];
  }
  return out;
}

const TAGS = { museum: ['Art', 'History'], gallery: ['Art'], viewpoint: ['Nature'], zoo: ['Nature'], park: ['Nature'], garden: ['Nature'], marketplace: ['Markets', 'Food'], place_of_worship: ['Temples'], castle: ['History'], fort: ['History'], palace: ['History', 'Art'], temple: ['Temples', 'History'], tomb: ['History'], monument: ['History'], memorial: ['History'], archaeological_site: ['History'], ruins: ['History'], planetarium: ['Science'], attraction: ['History'] };
const DOW = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

// Reads simple opening_hours such as "Tu-Su 09:00-17:00" or "24/7". Anything harder returns null.
export function readHours(s) {
  if (!s) return null;
  if (s.trim() === '24/7') return { open: 360, close: 1380, closed: [] };
  const rules = s.split(';').map(x => x.trim()).filter(x => x && !/^PH/.test(x)), open = new Set();
  let a = 0, b = 1440;
  for (const r of rules) {
    const m = /^((?:(?:Su|Mo|Tu|We|Th|Fr|Sa)(?:-(?:Su|Mo|Tu|We|Th|Fr|Sa))?,? ?)*)\s*(off|closed|(\d\d):(\d\d)-(\d\d):(\d\d))$/.exec(r);
    if (!m) return null;
    const days = new Set();
    for (const part of (m[1].trim() || 'Su-Sa').split(/[, ]+/)) { let [x, y] = part.split('-').map(z => DOW.indexOf(z)); if (y === undefined) y = x; for (let i = x; ; i = (i + 1) % 7) { days.add(i); if (i === y) break; } }
    if (!m[3]) { days.forEach(x => open.delete(x)); continue; }
    days.forEach(x => open.add(x));
    a = Math.max(a, m[3] * 60 + +m[4]); b = Math.min(b, m[5] * 60 + +m[6]);
  }
  return b - a >= 60 ? { open: a, close: b, closed: [0, 1, 2, 3, 4, 5, 6].filter(x => !open.has(x)) } : null;
}

export async function liveCity(query) {
  const [g] = await get('https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&accept-language=en&q=' + encodeURIComponent(query));
  if (!g) throw new Error(`I couldn't find a place called "${query}".`);
  const lat = +g.lat, lon = +g.lon, near = `(around:9000,${lat},${lon})`;
const has = (tag, kinds) => `nwr["${tag}"~"^(${kinds})$"]["wikidata"]["name"]${near};`;
  const q = `[out:json][timeout:25];(${has('tourism', 'museum|gallery|viewpoint|zoo|attraction')}${has('historic', 'castle|fort|palace|monument|archaeological_site|ruins|temple|tomb')}${has('building', 'palace|temple')}${has('amenity', 'planetarium|place_of_worship')}${has('leisure', 'park|garden')}nwr["amenity"="marketplace"]["name"]${near};);out center tags 1500;`;
  const j = await get('https://overpass-api.de/api/interpreter', { method: 'POST', body: new URLSearchParams({ data: q }) });
  const places = toPlaces(j.elements).slice(0, 24);
  if (places.length < 4) throw new Error(`OpenStreetMap has too few sights listed near ${query} to plan a trip.`);
  const c = (name, dLat, night) => ({ name, lat: lat + dLat, lon, night });
  return { name: g.name || query, local: '', gate: { name: `${g.name || query} arrival point`, lat, lon }, stays: [c('Budget room, central', .004, 2000), c('Mid-range hotel, central', .002, 5000), c('Comfortable hotel, central', -.002, 11000)], food: 1200, places, source: 'live' };
}

export function toPlaces(elements) {
  const seen = new Set(), out = [];
  for (const e of elements) {
    const t = e.tags, name = t['name:en'] || t.name, lat = e.lat ?? e.center?.lat, lon = e.lon ?? e.center?.lon;
    if (!name || lat == null || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    const kind = [t.historic, t.building, t.amenity, t.leisure, t.tourism].find(k => TAGS[k]) || 'attraction', hours = readHours(t.opening_hours);
    // How well described a place is on the map is a fair stand-in for how well known it is.
    const fame = Object.keys(t).filter(k => /^name:|wikipedia|website|heritage|image/.test(k)).length * (t.tourism ? 2 : 1);
    out.push({
      id: 'osm' + e.type[0] + e.id, name, lat, lon, open: 570, close: kind === 'viewpoint' || kind === 'park' ? 1140 : 1050, closed: [], ...hours, sure: !!hours,
      dur: kind === 'museum' ? 105 : /castle|palace|zoo/.test(kind) ? 90 : kind === 'viewpoint' ? 30 : 50, fee: /museum|castle|palace|zoo/.test(kind) ? 500 : 0,
      must: 4 + Math.min(6, Math.round(Math.log2(1 + fame))), tags: TAGS[kind], indoor: ['museum', 'gallery', 'planetarium'].includes(kind), fame,
    });
  }
  return out.sort((a, b) => b.fame - a.fame);
}
