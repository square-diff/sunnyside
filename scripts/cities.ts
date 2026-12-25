// Builds src/data/cities.json from GeoNames data (npm: all-the-cities): column arrays, largest city first.
import { createRequire } from 'node:module'
import { mkdirSync, writeFileSync } from 'node:fs'
import lookup from '@photostructure/tz-lookup'
import { fold } from '../src/places.ts'

interface Row { name: string; country: string; adminCode: string; featureCode: string; population: number; loc: { coordinates: [number, number] } }

// The source gives one name per city, sometimes the English one, sometimes the local one.
// Names shown in English instead; the source's own spelling can still be typed.
const ENGLISH: Record<string, string> = {
  Köln: 'Cologne', Nürnberg: 'Nuremberg', Hannover: 'Hanover', Genève: 'Geneva', Luzern: 'Lucerne', 'Sankt Gallen': 'St. Gallen', Antwerpen: 'Antwerp', Brugge: 'Bruges', Gent: 'Ghent', Sevilla: 'Seville', Göteborg: 'Gothenburg', Århus: 'Aarhus',
  Padova: 'Padua', Mantova: 'Mantua', Siracusa: 'Syracuse', Pátra: 'Patras', Irákleion: 'Heraklion', Ródos: 'Rhodes', Gaillimh: 'Galway', Luimneach: 'Limerick', Odessa: 'Odesa', Zaporizhia: 'Zaporizhzhia', 'Rostov-na-Donu': 'Rostov-on-Don', 'Nizhniy Novgorod': 'Nizhny Novgorod',
  'Dehra Dūn': 'Dehradun', Bhubaneshwar: 'Bhubaneswar', Allahābād: 'Prayagraj', Mysore: 'Mysuru', Mangalore: 'Mangaluru', Belgaum: 'Belagavi', Dārjiling: 'Darjeeling', 'Naini Tāl': 'Nainital', Gurgaon: 'Gurugram', Madgaon: 'Margao', Chittagong: 'Chattogram',
  'Ulan Bator': 'Ulaanbaatar', 'Nur-Sultan': 'Astana', 'Nay Pyi Taw': 'Naypyidaw', Basrah: 'Basra', 'Port Elizabeth': 'Gqeberha', Juárez: 'Ciudad Juárez',
}
// Names shown as they are, with a second one people type.
const ALSO: Record<string, string> = {
  'New York City': 'NYC', Bengaluru: 'Bangalore', Mumbai: 'Bombay', Chennai: 'Madras', Kolkata: 'Calcutta', Pune: 'Poona', Thiruvananthapuram: 'Trivandrum', Visakhapatnam: 'Vizag', Puducherry: 'Pondicherry', Varanasi: 'Benares', Vadodara: 'Baroda', Kozhikode: 'Calicut', Tiruchirappalli: 'Trichy', Panaji: 'Panjim',
  Munich: 'München', Vienna: 'Wien', Rome: 'Roma', Milan: 'Milano', Turin: 'Torino', Naples: 'Napoli', Florence: 'Firenze', Venice: 'Venezia', Genoa: 'Genova', Prague: 'Praha', Lisbon: 'Lisboa', Warsaw: 'Warszawa', Copenhagen: 'København', 'The Hague': 'Den Haag', Brussels: 'Bruxelles', Bucharest: 'București', Athens: 'Athina', Moscow: 'Moskva',
  Kyiv: 'Kiev', Kharkiv: 'Kharkov', Pilsen: 'Plzeň', Lyon: 'Lyons', Marseille: 'Marseilles', Zaragoza: 'Saragossa', Basel: 'Bâle', 'A Coruña': 'La Coruña', 'Kingston upon Hull': 'Hull', Marrakesh: 'Marrakech', Fès: 'Fez', 'Ho Chi Minh City': 'Saigon', 'Da Nang': 'Danang', 'Ðà Lạt': 'Dalat', Beijing: 'Peking', Macau: 'Macao', 'George Town': 'Penang', Yogyakarta: 'Jogja', Cusco: 'Cuzco',
}
// State and province codes as the source writes them, then the name, then what people type if that differs.
const REGIONS: Record<string, string> = {
  US: 'AL Alabama,AK Alaska,AZ Arizona,AR Arkansas,CA California,CO Colorado,CT Connecticut,DE Delaware,DC District of Columbia,FL Florida,GA Georgia,HI Hawaii,ID Idaho,IL Illinois,IN Indiana,IA Iowa,KS Kansas,KY Kentucky,LA Louisiana,ME Maine,MD Maryland,MA Massachusetts,MI Michigan,MN Minnesota,MS Mississippi,MO Missouri,MT Montana,NE Nebraska,NV Nevada,NH New Hampshire,NJ New Jersey,NM New Mexico,NY New York,NC North Carolina,ND North Dakota,OH Ohio,OK Oklahoma,OR Oregon,PA Pennsylvania,RI Rhode Island,SC South Carolina,SD South Dakota,TN Tennessee,TX Texas,UT Utah,VT Vermont,VA Virginia,WA Washington,WV West Virginia,WI Wisconsin,WY Wyoming',
  CA: '01 Alberta/AB,02 British Columbia/BC,03 Manitoba/MB,04 New Brunswick/NB,05 Newfoundland and Labrador/NL,07 Nova Scotia/NS,08 Ontario/ON,09 Prince Edward Island/PE,10 Quebec/QC,11 Saskatchewan/SK,12 Yukon/YT,13 Northwest Territories/NT,14 Nunavut/NU',
  AU: '01 Australian Capital Territory/ACT,02 New South Wales/NSW,03 Northern Territory/NT,04 Queensland/QLD,05 South Australia/SA,06 Tasmania/TAS,07 Victoria/VIC,08 Western Australia/WA',
}
const region = new Map(Object.entries(REGIONS).flatMap(([country, list]) => list.split(',').map((e) => {
  const [, code, name, short] = /^(\w\w) ([^/]+)\/?(.*)$/.exec(e)!
  return [country + code, [name, short || code]] as const
})))

const rows: Row[] = createRequire(import.meta.url)('all-the-cities')
const countries = new Intl.DisplayNames('en', { type: 'region' })
const kept = new Map<string, number>()
const tz: string[] = [], co: string[] = [], re: string[][] = [['', '']], n: string[] = [], lat: number[] = [], lon: number[] = [], t: number[] = [], c: number[] = [], r: number[] = []
const a: Record<number, string> = {} // a second spelling, where there is one
const index = <T>(table: T[], v: T) => (table.includes(v) ? table.indexOf(v) : table.push(v) - 1)
/** The other name, for the largest city so called and no other. */
function once(table: Record<string, string>, name: string) {
  const other = table[name]
  delete table[name]
  return other
}

for (const row of rows.filter((x) => x.featureCode !== 'PPLX').sort((x, y) => y.population - x.population)) {
  // Small places are dropped to keep the file light, except capitals and the five largest of every country.
  const k = kept.get(row.country) ?? 0
  if (row.population < 15_000 && k >= 5 && row.featureCode !== 'PPLC') continue
  kept.set(row.country, k + 1)
  const [x, y] = row.loc.coordinates
  const source = row.name.normalize('NFC'), english = once(ENGLISH, source), also = english ? source : once(ALSO, source)
  if (also && fold(also) !== fold(english ?? source)) a[n.length] = also
  n.push(english ?? source)
  lat.push(Math.round(y * 100) / 100)
  lon.push(Math.round(x * 100) / 100)
  t.push(index(tz, lookup(y, x)))
  c.push(index(co, countries.of(row.country) ?? row.country))
  r.push(index(re, region.get(row.country + row.adminCode) ?? re[0]))
}
const unused = [...Object.keys(ENGLISH), ...Object.keys(ALSO)]
if (unused.length) throw new Error(`Not in the source: ${unused.join(', ')}`)

const out = JSON.stringify({ tz, co, re, n, a, lat, lon, t, c, r })
mkdirSync(new URL('../src/data/', import.meta.url), { recursive: true })
writeFileSync(new URL('../src/data/cities.json', import.meta.url), out)
console.log(`${n.length} places, ${(Buffer.byteLength(out) / 1024).toFixed(0)} KB, ${Object.keys(a).length} second names`)
