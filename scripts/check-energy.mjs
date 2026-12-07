// Checks the hand-kept names in src/energyTransition.js against the map data.
//
//   npm run check:energy
//
// A renamed or removed employer would otherwise lose its Energy transition
// label without anyone noticing. Also lists the jobs currently marked as
// clean energy, so the title rule can be looked over after each scrape.
import { readFileSync } from 'node:fs'
import { FOSSIL_EMPLOYER_NAMES, TRAINING_PATHS, isCleanEnergyJob } from '../src/energyTransition.js'

const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url))).features.map(f => f.properties)
const employers = read('../public/employers_geocoded.geojson')
const providers = new Set(read('../public/training_providers.geojson').map(p => p.provider))
const companies = new Set(employers.map(e => e.company))

const missing = [
  ...FOSSIL_EMPLOYER_NAMES.filter(name => !companies.has(name)),
  ...new Set(TRAINING_PATHS.flatMap(path => path.providers).filter(name => !providers.has(name))),
]

console.log('Jobs marked as clean energy:')
for (const e of employers) {
  for (const title of (e.job_titles || '').split(' | ')) {
    if (isCleanEnergyJob(title)) console.log(`  ${e.company}: ${title}`)
  }
}

if (missing.length) {
  console.log('\nNamed in src/energyTransition.js but not on the map:')
  for (const name of missing) console.log(`  ${name}`)
  process.exit(1)
}
console.log('\nEvery employer and training provider named in the layer is on the map.')
