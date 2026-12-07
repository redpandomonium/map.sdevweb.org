// The Energy transition layer: which employers, jobs and sites it marks.
//
// Kept by hand, separately from employers_master.xlsx, so that a new job
// scrape can never change or drop a label. The wording the visitor sees is in
// strings.js ('energy.*'); this file only says what belongs to the layer.
//
// After editing, run `npm run check:energy`: it lists any employer or training
// provider named here that is no longer on the map under that exact name.

// When the sites and the explainer were last checked against their sources.
// Shown to the visitor. Change it only after actually checking again.
export const ENERGY_LAST_CHECKED = '2026-12-07'

// The layer's three parts, in panel order. The two rings differ in dash as
// well as colour, so they can be told apart without seeing colour.
export const ENERGY_ORDER = ['fossil', 'clean', 'hydrogen']
export const ENERGY_STYLE = {
  fossil: { color: '#e7d3bd', dash: null },
  clean: { color: '#7ee08f', dash: '4 4' },
  hydrogen: { color: '#8fdcff' },
}

// Employers whose main work at this location depends on oil, gas or coal.
// Key: the employer's exact name on the map. Value: the 'energy.why.*' text.
// DTE's utility offices are left out on purpose: they do both kinds of work,
// so their jobs are marked one by one (see isCleanEnergyJob).
const FOSSIL_EMPLOYERS = {
  'Marathon Refinery Detroit (Marathon Petroleum Corporation)': 'refinery',
  '4526 Marathon Refining Logistics Services LLC': 'refinery',
  'Waterfront Petroleum Terminal Company & NIMM': 'terminal',
  'FTI / 2810026 Canada, Ltd. (FUELS TRANSPORTATION INC)': 'fuelHauling',
  'DTE Vantage': 'coke',
  'AK Steel': 'steel',
}
export const FOSSIL_EMPLOYER_NAMES = Object.keys(FOSSIL_EMPLOYERS)
export const fossilReason = (company) => FOSSIL_EMPLOYERS[company] || null

// Clean energy is marked job by job, from the job title, so it keeps up with
// each scrape. Titles only: many postings mention "renewable" or "hydrogen"
// in the paragraph about the company, whatever the job is.
const CLEAN_TITLE = /\b(renewables?|solar|wind (energy|power|turbines?|farms?)|clean energy|energy storage|hydrogen|fuel cells?|electroly[sz]ers?)\b/i
export const isCleanEnergyJob = (title) => CLEAN_TITLE.test(title || '')

// Hydrogen sites with a confirmed address. `name` is not translated; the rest
// of the text is 'energy.site.<id>.*'. The planned truck fueling station is
// not here because no address has been published: the explainer covers it.
export const HYDROGEN_SITES = [
  {
    id: 'airProducts',
    name: 'Air Products',
    address: '1025 Oakwood Blvd, Detroit, MI 48217',
    lat: 42.286788,
    lng: -83.156605,
    source: 'https://ghgdata.epa.gov/ghgp/html/2023.do?id=1010625&et=undefined',
  },
]

// The explainer's training suggestions: 'energy.train.<id>' is the kind of
// work, `providers` are exact names in training_providers.geojson. Costs and
// links come from that file.
export const TRAINING_PATHS = [
  { id: 'welding', providers: ['LIFT Learning Lab (LIFT Manufacturing Innovation Institute)', 'Goodwill Industries of Greater Detroit', 'Detroit Training Center'] },
  { id: 'maintenance', providers: ['Focus: HOPE', 'Emerging Industries Training Institute', 'Wayne County Community College District - Downriver Campus'] },
  { id: 'driving', providers: ['All Stars Truck Driving School', 'Focus: HOPE', 'Wayne County Community College District - Downriver Campus'] },
  { id: 'operator', providers: ['Henry Ford College - Workforce & Professional Development'] },
]

// Sources behind the explainer's "what we know" list, by 'energy.fact.<id>'.
export const ENERGY_FACTS = [
  { id: 'made', sources: ['https://ghgdata.epa.gov/ghgp/html/2023.do?id=1010625&et=undefined'] },
  { id: 'station', sources: ['https://gandernewsroom.com/news/politics/federal-funds-to-boost-michigan-hydrogen-production-and-build-truck-stop-of-the-future/'] },
  { id: 'cancelled', sources: [
    'https://www.eenews.net/articles/fortescue-cancels-detroit-factory-cites-gop-credit-clampdown',
    'https://electrek.co/2025/10/11/gm-hydrogen-the-reports-of-my-death-are-greatly-exaggerated/',
  ] },
  { id: 'steel', sources: [
    'https://www.clevelandcliffs.com/operations/steelmaking/dearborn-works',
    'https://www.steelmarketupdate.com/2025/03/25/cliffs-to-idle-dearborn-blast-furnace-and-restart-cleveland-furnace-by-july/',
  ] },
]

// Where to get help after a layoff. Phone numbers are for public job centers.
export const LAYOFF_HELP = [
  { id: 'detroit', name: 'Detroit at Work', phone: '313-962-9675', url: 'https://detroitatwork.com/locations' },
  { id: 'wayne', name: 'SEMCA Michigan Works!', phone: '800-285-9675', url: 'https://semcamiworks.org/american-job-centers/' },
]
