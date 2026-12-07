import { memo, useEffect, useMemo, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { MapContainer, TileLayer, CircleMarker, Marker, Popup, Tooltip, useMap, ZoomControl } from 'react-leaflet'
import { CATEGORY_COLORS, UNCATEGORISED_LABEL, colorForCategory, TRAINING_PROVIDER_COLOR } from './categoryColors'
import useIsMobile from './useIsMobile'
import TransitLayer from './TransitLayer'
import { TRANSIT_AGENCIES, TRANSIT_ORDER } from './transitAgencies'
import EnergyLayer, { EnergySwatch } from './EnergyLayer'
import EnergyDialog from './EnergyDialog'
import { ENERGY_ORDER, HYDROGEN_SITES, fossilReason, isCleanEnergyJob } from './energyTransition'
import FeedbackButton from './Feedback'
import LanguageToggle from './LanguageToggle'
import HelpDialog, { HelpButton } from './Help'
import { readHelpSeen, saveHelpSeen } from './helpSeen'
import { useI18n } from './i18n'
import { buildSearchTest } from './searchSynonyms'
import './App.css'

// Zones are geographic, not judgements about an employer. Everything stays on
// the map; the styling just makes Southwest Detroit read first.
// The wording for each zone (and its longer hint) lives in strings.js, keyed by
// these same values -- label(zone) / hint(zone).
const ZONE_ORDER = ['Southwest Detroit', 'Around Southwest Detroit', 'Detroit', 'Outside the area']
const zoneOf = (properties) => (ZONE_ORDER.includes(properties.zone) ? properties.zone : 'Detroit')
const zoneClass = (zone) => 'zone-' + zone.toLowerCase().replace(/\s+/g, '-')
const categoryOf = (properties) => properties.category || UNCATEGORISED_LABEL

// The training-provider category values, as they exist in
// training_providers.geojson today, in the order the Training Providers panel
// lists them. A value the data introduces later still appears (see
// trainingCategoryList in App) -- it just sorts after these.
const TRAINING_CATEGORIES = ['Trade/vocational school', 'Community organization', 'Community college']

// The lowest education tier an employer is hiring at -- deliberately lowest, not
// most common, so one reachable opening is not hidden behind nine that are not.
// Populated by apply_education_to_map.py; absent until that has been run.
// "Unclassified" (has open jobs, none labelled yet) is deliberately last and
// styled differently below -- it is a pipeline gap, not a fourth rung on the
// no-degree -> degree scale the other three represent.
const EDU_ORDER = ['No degree required', 'Training or certificate', 'College degree', 'Unclassified']
const eduClass = (tier) => 'edu-' + tier.toLowerCase().replace(/[^a-z]+/g, '-').replace(/-$/, '')
const educationOf = (properties) => properties.lowest_education || null

// "Hiring" means the last scrape found at least one open posting -- the same
// number the sidebar's job badge shows. It drives the marker size on the map
// (see HIRING_STYLE), the popup's status line and the "Hiring now only" toggle.
const isHiring = (properties) => (properties.open_job_count || 0) > 0

// Search is case- and accent-insensitive ("pena" finds "Peña"), and only
// kicks in at two characters so a single keystroke doesn't match everything.
const SEARCH_MIN_CHARS = 2
const normalise = (text) =>
  (text || '').toString().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
const splitList = (value) => (value ? value.split(' | ') : [])
const isWebUrl = (url) => Boolean(url) && /^https?:\/\//.test(url)
// "Welding,CDL/Truck Driving" -> "Welding, CDL/Truck Driving" (the training
// data has no space after its commas, which also stops long lists wrapping).
const spaceCommas = (text) => (text || '').replace(/,(?=\S)/g, ', ')
// education_confidence arrives as an English sentence, "90% from posting text
// (9/10)". Pulled apart here so it can be re-said in the current language;
// anything in an unexpected shape is shown as it came.
const CONFIDENCE_PATTERN = /^(\d+)% from posting text \((.+)\)$/

// Great-circle distance in miles -- used by the ZIP filter to rank/limit
// employers by how far they are from the ZIP the visitor typed in.
function distanceMiles(lat1, lng1, lat2, lng2) {
  const R = 3958.8
  const toRad = (deg) => (deg * Math.PI) / 180
  const dLat = toRad(lat2 - lat1)
  const dLng = toRad(lng2 - lng1)
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2
  return R * 2 * Math.asin(Math.sqrt(a))
}

const ZIP_RADIUS_OPTIONS = [5, 10, 25, 50]

// Esri's World Dark Gray tiles stop at zoom 16 -- anything deeper comes back
// as a grey "Map data not yet available" placeholder (checked 2026-09-30).
// Rather than hard-stopping at 16, the map allows two more levels and Leaflet
// stretches the z16 tiles to fill them (maxNativeZoom), so crowded pins can
// still be pulled apart without ever requesting a tile that doesn't exist.
const ESRI_MAX_NATIVE_ZOOM = 16
const MAP_MAX_ZOOM = 18

// Fill weight steps down as you move away from Southwest Detroit.
const ZONE_STYLE = {
  'Southwest Detroit': { fillOpacity: 0.9, weight: 1, dash: null },
  'Around Southwest Detroit': { fillOpacity: 0.55, weight: 1, dash: null },
  'Detroit': { fillOpacity: 0.2, weight: 1.5, dash: null },
  'Outside the area': { fillOpacity: 0, weight: 1.5, dash: '3 3' },
}

// Hiring status is carried by SIZE, because fill weight (above) and hue
// (category) are both already spoken for: an employer with open jobs gets the
// full-size dot, one with none gets a smaller, fainter one. So a glance at
// the map answers "who is hiring" without opening anything, and it survives
// the zone styling -- an "Outside the area" employer is still a dashed ring
// either way, just a large or a small one.
const HIRING_STYLE = {
  hiring: { radius: 8, fade: 1 },
  notHiring: { radius: 5, fade: 0.5 },
}

// A pin, not a circle, so the two datasets are unambiguous on the map even
// before a viewer reads the legend -- see the note on TRAINING_PROVIDER_COLOR
// in categoryColors.js. Built as a function rather than a module-level
// constant because the active state needs its own (slightly larger) icon,
// and there are only ever ~16 of these markers, so recreating one on click is
// free.
// `name` is what a screen reader announces for the pin (Leaflet makes the
// marker a focusable button, but its only content is the emoji). It goes into
// an HTML string, so it is escaped first.
const escapeHtml = (text) =>
  (text || '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]))

function trainingIcon(isActive, name) {
  return L.divIcon({
    className: 'training-marker-icon',
    html: `<span class="training-marker-glyph${isActive ? ' active' : ''}" style="background:${TRAINING_PROVIDER_COLOR}" role="img" aria-label="${escapeHtml(name)}">🎓</span>`,
    iconSize: isActive ? [26, 26] : [22, 22],
    iconAnchor: isActive ? [13, 13] : [11, 11],
  })
}

// Hover tooltips have no touch equivalent (Leaflet only closes one on
// mouseout), so the tooltip is desktop-only and carries just the name. The
// full profile lives in a click/tap <Popup>, which works the same on both and
// has its own close button.
//
// Opening is driven two ways: Leaflet opens the popup itself when the marker
// is clicked, and this hook opens it when the employer is selected from the
// sidebar list instead (isActive flips without a click on the marker).
// `mapActive` is false while the map is hidden behind the mobile List tab --
// a popup opened on a zero-size map container lands in the wrong place, so
// this waits and catches up when the map is shown again, the same way
// FlyToTarget does.
function useOpenPopupWhenActive(isActive, mapActive) {
  const layerRef = useRef(null)
  useEffect(() => {
    if (isActive && mapActive) layerRef.current?.openPopup()
  }, [isActive, mapActive])
  return layerRef
}

// autoPan is off because selecting already flies the map to the marker
// (FlyToTarget) -- two competing pans make the map lurch. The offset lifts
// the popup's tip clear of the marker (Leaflet's default points it at the
// centre, which hides the top half of the selected, 11px-radius dot).
const POPUP_PROPS = { autoPan: false, maxWidth: 280, minWidth: 200, offset: [0, -6] }

// Contact names, phone numbers and emails are deliberately NOT here: they
// were removed from the public data on 2026-10-19 (see PRIVATE_COLUMNS in
// build_geojson.py). The routes to an employer this shows are its website and
// the per-job Apply links in the list.
// `fossil` is the reason text's id while the Energy transition layer marks
// this employer, otherwise null.
function EmployerPopup({ properties, zone, education, fossil, isMobile, onShowInList, onLearnMore }) {
  const { t, label, phrases } = useI18n()
  const { company, full_address, category, sub_category, business_type, open_job_count, website } = properties
  const hiring = isHiring(properties)
  return (
    <div className="map-popup">
      <div className="map-popup-title">{company}</div>
      <div className={`map-popup-status${hiring ? ' hiring' : ''}`}>
        {hiring ? t('hiring.nowWithCount', { count: open_job_count }) : t('hiring.noneLong')}
      </div>
      <dl className="map-popup-facts">
        <dt>{t('popup.industry')}</dt>
        <dd>
          <span className="category-swatch" style={{ backgroundColor: colorForCategory(category) }} />
          {label(category || UNCATEGORISED_LABEL)}{sub_category ? ` · ${label(sub_category)}` : ''}
        </dd>
        {business_type && (<><dt>{t('popup.business')}</dt><dd>{phrases(business_type.trim())}</dd></>)}
        {full_address && (<><dt>{t('popup.address')}</dt><dd>{full_address}</dd></>)}
        <dt>{t('popup.area')}</dt>
        <dd>{label(zone)}</dd>
        {hiring && education && (<><dt>{t('popup.education')}</dt><dd>{label(education)}</dd></>)}
        {fossil && (<><dt>{t('energy.popup')}</dt><dd>{t(`energy.why.${fossil}`)}</dd></>)}
      </dl>
      {fossil && (
        <button type="button" className="energy-link" onClick={onLearnMore}>{t('energy.popup.training')}</button>
      )}
      <div className="map-popup-actions">
        {hiring && (
          <button type="button" className="map-popup-button" onClick={onShowInList}>
            {isMobile ? t('popup.seeJobsInList') : t('popup.seeJobs')}
          </button>
        )}
        {isWebUrl(website) && (
          <a href={website} target="_blank" rel="noopener noreferrer" className="map-popup-link">
            {t('popup.website')}&nbsp;&#8599;
          </a>
        )}
      </div>
    </div>
  )
}

function TrainingPopup({ properties }) {
  const { t, label, phrases } = useI18n()
  const { provider, address, category, credential_focus, cost_notes, homepage_url, program_page_url } = properties
  const link = program_page_url || homepage_url
  return (
    <div className="map-popup">
      <div className="map-popup-title">{provider}</div>
      <div className="map-popup-status training">{t('training.badge')}</div>
      <dl className="map-popup-facts">
        <dt>{t('popup.type')}</dt>
        <dd>
          <span className="category-swatch training-swatch" style={{ backgroundColor: TRAINING_PROVIDER_COLOR }} />
          {label(category)}
        </dd>
        {address && (<><dt>{t('popup.address')}</dt><dd>{address}</dd></>)}
        {credential_focus && (<><dt>{t('popup.trainsFor')}</dt><dd>{phrases(spaceCommas(credential_focus))}</dd></>)}
        {cost_notes && (<><dt>{t('popup.cost')}</dt><dd>{label(cost_notes)}</dd></>)}
      </dl>
      {isWebUrl(link) && (
        <div className="map-popup-actions">
          <a href={link} target="_blank" rel="noopener noreferrer" className="map-popup-link">
            {t('training.programmePage')}&nbsp;&#8599;
          </a>
        </div>
      )}
    </div>
  )
}

const TrainingMarker = memo(function TrainingMarker({ lat, lng, properties, isActive, isMobile, mapActive, onSelect }) {
  const { t } = useI18n()
  const markerRef = useOpenPopupWhenActive(isActive, mapActive)
  const icon = trainingIcon(isActive, `${t('training.badge')}: ${properties.provider}`)
  return (
    <Marker ref={markerRef} position={[lat, lng]} icon={icon} eventHandlers={{ click: onSelect }}>
      {!isMobile && <Tooltip direction="top" offset={[0, -10]}>{properties.provider}</Tooltip>}
      <Popup {...POPUP_PROPS}>
        <TrainingPopup properties={properties} />
      </Popup>
    </Marker>
  )
})

const EmployerMarker = memo(function EmployerMarker({ lat, lng, properties, zone, education, fossil, isActive, isMobile, mapActive, onSelect, onShowInList, onLearnMore }) {
  const { t, label } = useI18n()
  const markerRef = useOpenPopupWhenActive(isActive, mapActive)
  const fill = colorForCategory(properties.category)
  const style = ZONE_STYLE[zone]
  const hiring = isHiring(properties)
  const { radius, fade } = hiring ? HIRING_STYLE.hiring : HIRING_STYLE.notHiring
  return (
    <CircleMarker
      ref={markerRef}
      center={[lat, lng]}
      radius={isActive ? 11 : radius}
      pathOptions={{
        color: isActive ? '#fff' : (style.fillOpacity > 0.5 ? 'rgba(0, 0, 0, 0.35)' : fill),
        fillColor: fill,
        opacity: isActive ? 1 : fade,
        fillOpacity: isActive ? Math.max(style.fillOpacity, 0.6) : style.fillOpacity * fade,
        weight: isActive ? 2 : style.weight,
        dashArray: style.dash,
      }}
      eventHandlers={{ click: onSelect }}
    >
      {!isMobile && (
        <Tooltip direction="top" offset={[0, -6]}>
          <strong>{properties.company}</strong>
          {/* The industry in words, not just as the dot's colour: with red-
              green colour blindness the ten industry colours fall into
              about two groups (simulated 2026-11-16), so colour can never
              be the only place the industry is given. */}
          <span className="tooltip-category">{label(categoryOf(properties))}</span>
          {hiring ? t('jobs.open', { count: properties.open_job_count }) : t('hiring.none')}
        </Tooltip>
      )}
      <Popup {...POPUP_PROPS}>
        <EmployerPopup
          properties={properties}
          zone={zone}
          education={education}
          fossil={fossil}
          isMobile={isMobile}
          onShowInList={onShowInList}
          onLearnMore={onLearnMore}
        />
      </Popup>
    </CircleMarker>
  )
})

// Collapsed by default -- three filter panels were pushing the actual employer
// listings below the fold. `defaultOpen` only seeds the initial state; each
// section remembers its own open/closed after that. The one-line description
// stays visible while collapsed: it is what says what the layer IS, which a
// visitor needs before deciding whether to open it.
function FilterSection({ title, description, activeCount, totalCount, defaultOpen = false, children }) {
  const { t } = useI18n()
  const [open, setOpen] = useState(defaultOpen)
  return (
    <div className="filter-section">
      <button
        type="button"
        className="filter-section-header"
        onClick={() => setOpen(o => !o)}
        aria-expanded={open}
      >
        <span className={`chevron${open ? ' open' : ''}`} aria-hidden="true">&#9656;</span>
        <span className="filter-section-heading">
          <span className="filter-section-title">{title}</span>
          {description && <span className="filter-section-desc">{description}</span>}
        </span>
        {activeCount < totalCount && (
          <span className="filter-section-badge">{t('filter.shown', { active: activeCount, total: totalCount })}</span>
        )}
      </button>
      {open && <div className="filter-section-body">{children}</div>}
    </div>
  )
}

// One on/off row in a filter section. On vs off is carried by the tick box
// (and aria-pressed for a screen reader), not by fading the row -- a faded
// row was both hard to read on the dark panel and no cue at all for someone
// who can't see the difference in brightness. `marker` is the little sample
// of what the row controls on the map (a colour dot, a line, a bar).
function LayerToggle({ active, onToggle, className = '', marker, label, hint, count }) {
  return (
    <button
      type="button"
      className={`scope-item ${className}${active ? '' : ' inactive'}`}
      aria-pressed={active}
      onClick={onToggle}
    >
      <span className="toggle-box" aria-hidden="true">{active ? '\u2713' : ''}</span>
      {marker}
      <span className="scope-text">
        <span className="scope-label">{label}</span>
        {hint && <span className="scope-hint">{hint}</span>}
      </span>
      {count !== undefined && <span className="scope-count">{count}</span>}
    </button>
  )
}

// The one control that ignores the industry and training panels: a visitor
// typing "welder" should not also have to guess which of ten industries
// welders fall under, or notice that they had switched that one off.
// Area, Education, ZIP and "Hiring now only" still apply on top of a search.
function SearchBox({ query, onQueryChange, searching, employerCount, trainingCount }) {
  const { t } = useI18n()
  const total = employerCount + trainingCount
  return (
    <div className="filter-section zip-filter search-filter">
      <label className="zip-filter-title" htmlFor="map-search">{t('search.title')}</label>
      <div className="zip-filter-body">
        <div className="search-input-wrap">
          <input
            id="map-search"
            type="search"
            enterKeyHint="search"
            autoComplete="off"
            placeholder={t('search.placeholder')}
            value={query}
            onChange={e => onQueryChange(e.target.value)}
            className="zip-input search-input"
          />
          {query && (
            <button type="button" className="search-clear" onClick={() => onQueryChange('')} aria-label={t('search.clear')}>
              &times;
            </button>
          )}
        </div>
        {searching && (
          <p className={`zip-status${total === 0 ? ' zip-error' : ''}`} role="status">
            {total === 0 ? t('search.none') : t('search.matches', { count: total })}
          </p>
        )}
      </div>
    </div>
  )
}

// A filter and the map's key in one place: the toggle narrows the list, and
// the two dots underneath explain the marker sizes (see HIRING_STYLE) whether
// or not the toggle is on.
function HiringFilter({ hiringOnly, onToggle, hiringCount }) {
  const { t } = useI18n()
  return (
    <div className="filter-section hiring-filter">
      <button
        type="button"
        className={`hiring-toggle${hiringOnly ? ' active' : ''}`}
        aria-pressed={hiringOnly}
        onClick={onToggle}
      >
        <span className="toggle-box" aria-hidden="true">{hiringOnly ? '\u2713' : ''}</span>
        <span className="scope-label">{t('hiring.only')}</span>
        <span className="scope-count">{hiringCount}</span>
      </button>
      <div className="map-key">
        <span className="map-key-item"><span className="map-key-dot hiring" />{t('hiring.now')}</span>
        <span className="map-key-item"><span className="map-key-dot not-hiring" />{t('hiring.none')}</span>
      </div>
    </div>
  )
}

// Not built on FilterSection -- that component's chrome (badge, chevron,
// collapsible body of toggle buttons) doesn't fit a text input, and this is
// worth showing open by default since it's a direct search rather than a
// declutter-by-default toggle list like the others. Geocoding a full 5-digit
// ZIP happens in App itself (see the zip* state/effect there); this just
// renders whatever status that effect has reached.
function ZipFilter({ zip, onZipChange, radius, onRadiusChange, status, matchCount }) {
  const { t } = useI18n()
  return (
    <div className="filter-section zip-filter">
      <label className="zip-filter-title" htmlFor="map-zip">{t('zip.title')}</label>
      <div className="zip-filter-body">
        <input
          id="map-zip"
          type="text"
          inputMode="numeric"
          autoComplete="postal-code"
          maxLength={5}
          placeholder={t('zip.placeholder')}
          value={zip}
          onChange={e => onZipChange(e.target.value.replace(/\D/g, '').slice(0, 5))}
          className="zip-input"
        />
        {zip.length === 5 && status !== 'error' && (
          <div className="zip-radius-row">
            {ZIP_RADIUS_OPTIONS.map(r => (
              <button
                key={r}
                type="button"
                className={`zip-radius-btn${radius === r ? ' active' : ''}`}
                onClick={() => onRadiusChange(r)}
              >
                {t('zip.radius', { miles: r })}
              </button>
            ))}
          </div>
        )}
        {status === 'loading' && <p className="zip-status">{t('zip.loading', { zip })}</p>}
        {status === 'error' && <p className="zip-status zip-error">{t('zip.error', { zip })}</p>}
        {status === 'ok' && (
          <p className="zip-status">{t('zip.result', { count: matchCount, miles: radius, zip })}</p>
        )}
      </div>
    </div>
  )
}

function ZoneFilter({ counts, hiddenZones, onToggle }) {
  const { t, label, hint } = useI18n()
  const total = ZONE_ORDER.filter(z => counts[z]).length
  const active = total - hiddenZones.size
  return (
    <FilterSection title={t('filter.area')} description={t('filter.area.desc')} activeCount={active} totalCount={total}>
      {ZONE_ORDER.map(zone => (
        <LayerToggle
          key={zone}
          active={!hiddenZones.has(zone)}
          onToggle={() => onToggle(zone)}
          className={zoneClass(zone)}
          marker={<span className="scope-marker" />}
          label={label(zone)}
          hint={hint(zone)}
          count={counts[zone] || 0}
        />
      ))}
    </FilterSection>
  )
}

// Renders nothing until the education pipeline has been run, so the map is
// never showing an empty filter for data that does not exist yet.
function EducationFilter({ counts, hiddenEducation, onToggle }) {
  const { t, label, hint } = useI18n()
  const present = EDU_ORDER.filter(tier => counts[tier])
  if (!present.length) return null
  const active = present.length - hiddenEducation.size
  return (
    <FilterSection
      title={t('filter.education')}
      description={t('filter.education.desc')}
      activeCount={active}
      totalCount={present.length}
    >
      {present.map(tier => (
        <LayerToggle
          key={tier}
          active={!hiddenEducation.has(tier)}
          onToggle={() => onToggle(tier)}
          className={eduClass(tier)}
          marker={tier === 'Unclassified'
            ? <span className="unclassified-marker">?</span>
            : <span className="edu-bar" />}
          label={label(tier)}
          hint={hint(tier)}
          count={counts[tier]}
        />
      ))}
    </FilterSection>
  )
}

// An overlay, not a filter -- it adds context (can a resident get there
// without a car?) rather than narrowing the employer list, so it counts
// nothing and hides nothing. The one layer that starts off: the ~340 KB of
// route/stop data isn't even downloaded until the first agency is turned on
// (see the transit fetch effect in App), and 100+ bus lines drawn over the
// employers would bury them.
function TransitFilter({ shownAgencies, onToggle, status }) {
  const { t } = useI18n()
  return (
    <FilterSection
      title={t('filter.transit')}
      description={t('filter.transit.desc')}
      activeCount={shownAgencies.size}
      totalCount={TRANSIT_ORDER.length}
    >
      {TRANSIT_ORDER.map(agency => {
        const meta = TRANSIT_AGENCIES[agency]
        return (
          <LayerToggle
            key={agency}
            active={shownAgencies.has(agency)}
            onToggle={() => onToggle(agency)}
            marker={(
              <svg className="transit-swatch" width="20" height="6" aria-hidden="true">
                <line x1="0" y1="3" x2="20" y2="3" stroke={meta.color} strokeWidth="2" strokeDasharray={meta.dash || undefined} />
              </svg>
            )}
            label={t(`transit.${agency}`)}
            hint={t(`transit.${agency}.hint`)}
          />
        )
      })}
      {status === 'loading' && <p className="transit-note">{t('transit.loading')}</p>}
      {status === 'error' && <p className="transit-note zip-error">{t('transit.error')}</p>}
      {status === 'ok' && shownAgencies.size > 0 && (
        <p className="transit-note">{t('transit.zoomHint')}</p>
      )}
    </FilterSection>
  )
}

// An overlay like Transit, and off to start with for the same reason: it marks
// places already on the map and hides nothing. What it marks is kept by hand
// in energyTransition.js.
function EnergyFilter({ shown, counts, onToggle, onLearnMore }) {
  const { t } = useI18n()
  return (
    <FilterSection
      title={t('energy.title')}
      description={t('energy.desc')}
      activeCount={shown.size}
      totalCount={ENERGY_ORDER.length}
    >
      {ENERGY_ORDER.map(kind => (
        <LayerToggle
          key={kind}
          active={shown.has(kind)}
          onToggle={() => onToggle(kind)}
          marker={<EnergySwatch kind={kind} />}
          label={t(`energy.${kind}`)}
          hint={t(`energy.${kind}.hint`)}
          count={counts[kind]}
        />
      ))}
      <button type="button" className="energy-link" onClick={onLearnMore}>{t('energy.learnMore')}</button>
    </FilterSection>
  )
}

// Employers and training providers used to share one "Category" list, which
// read as thirteen kinds of the same thing. They are two panels now, each
// saying what it holds: this one is used once for the employer industries
// (colour dots, with a select-all) and once for the three kinds of training
// provider (the amber, square-ish swatch used everywhere for that dataset).
// Only categories actually present in the data are passed in, so an empty
// bucket disappears on its own -- and reappears if a future scrape
// reintroduces one -- without anyone editing this file.
function CategoryFilter({ title, description, categories, counts, hiddenCategories, isTraining = false, onToggle, onToggleAll }) {
  const { t, label } = useI18n()
  const active = categories.filter(category => !hiddenCategories.has(category)).length
  const allActive = active === categories.length
  return (
    <FilterSection title={title} description={description} activeCount={active} totalCount={categories.length}>
      {onToggleAll && (
        <button type="button" className="category-select-all" onClick={() => onToggleAll(!allActive)}>
          {allActive ? t('filter.clearAll') : t('filter.selectAll')}
        </button>
      )}
      {categories.map(category => (
        <LayerToggle
          key={category}
          active={!hiddenCategories.has(category)}
          onToggle={() => onToggle(category)}
          marker={(
            <span
              className={`category-swatch${isTraining ? ' training-swatch' : ''}`}
              style={{ backgroundColor: isTraining ? TRAINING_PROVIDER_COLOR : colorForCategory(category) }}
            />
          )}
          label={label(category)}
          count={counts[category] || 0}
        />
      ))}
    </FilterSection>
  )
}

// `active` is false while this pane is hidden behind the mobile List/Map
// toggle (display:none via .hidden-mobile). Leaflet's flyTo animates by
// computing pixel bounds from the container's current size -- on a
// zero-size hidden container that division produces NaN and crashes the
// whole tree ("Invalid LatLng object: (NaN, NaN)"), not just a cosmetic
// glitch. So this does nothing while inactive, WITHOUT marking the target as
// handled (prevTarget stays put) -- the effect then naturally re-fires and
// catches up once the pane becomes visible again, via `active` itself being
// a dependency. invalidateSize() runs first on that same transition, since
// display:none leaves Leaflet's cached container size stale.
function FlyToTarget({ target, active }) {
  const map = useMap()
  const prevTarget = useRef(null)

  useEffect(() => {
    if (!active) return
    map.invalidateSize()
    if (target && target !== prevTarget.current) {
      prevTarget.current = target
      map.flyTo([target.lat, target.lng], 15, { duration: 1.2 })
    }
  }, [target, active, map])

  return null
}

function App() {
  const { t, label, hint, phrases, lang } = useI18n()
  const [employers, setEmployers] = useState([])
  const [trainingProviders, setTrainingProviders] = useState([])
  // { lat, lng, id, kind } -- kind distinguishes an employer's `company` from
  // a provider's `provider` name so the two id spaces can't collide, and so
  // isActive checks below (and the itemRefs key) know which list an id came
  // from.
  const [selected, setSelected] = useState(null)
  // Tracks which categories are switched OFF rather than on, for employer
  // industries and training-provider types alike. Starts empty: every
  // employer and training provider is on the map from the first paint. (It
  // used to start with everything hidden, to make the visitor choose -- but a
  // map that opens blank reads as "there are no jobs here", which is the
  // opposite of the point.) A category the data introduces later is not in
  // this set either, so it shows up too.
  const [hiddenCategories, setHiddenCategories] = useState(() => new Set())
  // Hidden-set, like categories: empty means every area is shown.
  const [hiddenZones, setHiddenZones] = useState(() => new Set())
  const [hiddenEducation, setHiddenEducation] = useState(() => new Set())
  // ZIP filter. zipInput is the raw text box value; zipCoords/zipStatus are
  // the raw result of the last completed geocode (see the effect below).
  // Everything downstream (visibleEmployers, the list's distance line) reads
  // the derived activeZipCoords/displayZipStatus instead (see below), not
  // these directly, so a half-typed, still-loading, or unrecognised ZIP
  // never filters anything out.
  const [zipInput, setZipInput] = useState('')
  const [zipRadius, setZipRadius] = useState(10)
  const [zipCoords, setZipCoords] = useState(null)
  const [zipStatus, setZipStatus] = useState('idle') // idle | ok | error
  // Which zip zipCoords/zipStatus actually describe -- lets the render below
  // derive a "still loading" state for a not-yet-geocoded zipInput without
  // an effect having to setState synchronously just to flip on a spinner
  // (see the effect itself: every setState there happens inside an async
  // fetch callback, never directly in the effect body).
  const [geocodedZip, setGeocodedZip] = useState(null)
  // Free-text search over employer names and job titles (see SearchBox).
  const [searchInput, setSearchInput] = useState('')
  // Off by default so the map still shows every employer, hiring or not --
  // an employer with nothing posted today is still a place to ask.
  const [hiringOnly, setHiringOnly] = useState(false)
  // Which of the two lists the sidebar is showing: 'employers' or 'training'.
  // They are tabs rather than one list under the other -- stacked, the
  // employer list started straight after the last training provider with
  // nothing to say a different list had begun. Selecting a pin switches to
  // the tab its row lives in (see handleSelect / handleSelectTraining).
  const [resultsTab, setResultsTab] = useState('employers')
  // The "How to use this map" box: open on a first visit, then only when
  // asked for (see helpSeen.js for how "first" is remembered).
  const [helpOpen, setHelpOpen] = useState(() => !readHelpSeen())
  // Which individual job rows have their requirements snippet expanded,
  // keyed "company#index". Only jobs with a real fetched description ever
  // get a key added here -- see hasDesc in the employer-list render below.
  const [expandedJobs, setExpandedJobs] = useState(() => new Set())
  const itemRefs = useRef({})
  const isMobile = useIsMobile()
  // Only meaningful when isMobile -- below 900px the map and sidebar become
  // full-screen tabs instead of a side-by-side layout. Defaults to the list
  // because browsing/filtering the ~126-row list, not the map, is the
  // primary task this app is used for.
  const [viewMode, setViewMode] = useState('list')
  // Shown-set (the reverse of the hidden-sets above) since the overlay starts
  // off: empty means no transit drawn.
  const [shownAgencies, setShownAgencies] = useState(() => new Set())
  // { routes, stops } once loaded; transitError if either file failed.
  const [transitData, setTransitData] = useState(null)
  const [transitError, setTransitError] = useState(false)
  const transitRequested = useRef(false)
  // Shown-set like transit: which parts of the Energy transition layer are on.
  const [shownEnergy, setShownEnergy] = useState(() => new Set())
  const [energyOpen, setEnergyOpen] = useState(false)

  useEffect(() => {
    fetch('/employers_geocoded.geojson')
      .then(res => res.json())
      .then(data => setEmployers(data.features))
  }, [])

  useEffect(() => {
    // 404s quietly to an empty layer rather than breaking the page -- this
    // file only exists once build_training_geojson.py has been run at least
    // once (see training-providers/README.md).
    fetch('/training_providers.geojson')
      .then(res => res.ok ? res.json() : { features: [] })
      .then(data => setTrainingProviders(data.features))
      .catch(() => setTrainingProviders([]))
  }, [])

  // Deferred until the visitor first turns an agency on -- most visits never
  // touch the overlay, and it's ~4x the size of the employer data. The ref
  // (not state) makes sure toggling agencies on/off while the first request
  // is in flight doesn't start a second one.
  useEffect(() => {
    if (shownAgencies.size === 0 || transitRequested.current) return
    transitRequested.current = true
    const load = (path) => fetch(path).then(res => {
      if (!res.ok) throw new Error(`${path} ${res.status}`)
      return res.json()
    })
    Promise.all([load('/transit_routes.geojson'), load('/transit_stops.geojson')])
      .then(([routes, stops]) => setTransitData({ routes: routes.features, stops: stops.features }))
      .catch(() => setTransitError(true))
  }, [shownAgencies])

  // Geocodes zipInput once it's a complete 5-digit ZIP, via Zippopotam.us --
  // free, keyless, CORS-enabled, good enough for "which corner of metro
  // Detroit is this ZIP in". Debounced 400ms so it doesn't fire on every
  // keystroke while typing. `cancelled` guards against a stale response
  // landing after a newer ZIP has already been typed (fetches aren't
  // guaranteed to resolve in request order).
  useEffect(() => {
    if (zipInput.length !== 5) return
    let cancelled = false
    const timer = setTimeout(() => {
      fetch(`https://api.zippopotam.us/us/${zipInput}`)
        .then(res => {
          if (!res.ok) throw new Error('zip not found')
          return res.json()
        })
        .then(data => {
          if (cancelled) return
          const place = data.places?.[0]
          if (!place) throw new Error('zip not found')
          setZipCoords({ lat: parseFloat(place.latitude), lng: parseFloat(place.longitude) })
          setZipStatus('ok')
          setGeocodedZip(zipInput)
        })
        .catch(() => {
          if (cancelled) return
          setZipCoords(null)
          setZipStatus('error')
          setGeocodedZip(zipInput)
        })
    }, 400)
    return () => { cancelled = true; clearTimeout(timer) }
  }, [zipInput])

  // viewMode is a dependency so that "See jobs in list" in a map popup works
  // on mobile: the list is display:none while the Map tab is showing, and
  // scrolling a hidden element does nothing, so this has to run again once
  // the List tab is actually on screen. resultsTab is one for the same
  // reason: a row only exists while its tab is the one being shown.
  useEffect(() => {
    if (selected) {
      itemRefs.current[`${selected.kind}:${selected.id}`]?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    }
  }, [selected, viewMode, resultsTab])

  // Derived display/filter state for the ZIP search -- see geocodedZip above
  // for why this is computed here rather than reset via setState in effects.
  const zipComplete = zipInput.length === 5
  const zipPending = zipComplete && geocodedZip !== zipInput
  const displayZipStatus = !zipComplete ? 'idle' : zipPending ? 'loading' : zipStatus
  const activeZipCoords = (zipComplete && !zipPending && zipStatus === 'ok') ? zipCoords : null

  // Whether the map pane is actually visible right now. On desktop it always
  // is; on mobile it's whichever of List/Map the toggle is set to. Threaded
  // into FlyToTarget below, which needs this to avoid animating a hidden,
  // zero-size map container (see the comment on FlyToTarget itself).
  const mapActive = !isMobile || viewMode === 'map'

  const searchTerm = normalise(searchInput).trim()
  const searching = searchTerm.length >= SEARCH_MIN_CHARS

  // feature -> { nameMatch, jobIndexes } for every employer the search hits;
  // null when no search is active. jobIndexes are positions in job_titles, so
  // the list can show exactly the matching openings (and keep them aligned
  // with apply_urls / job_educations / job_descriptions, which share those
  // positions).
  const employerMatches = useMemo(() => {
    if (!searching) return null
    const matchesSearch = buildSearchTest(searchTerm)
    const matches = new Map()
    for (const feature of employers) {
      const { company, category, sub_category, business_type, job_titles } = feature.properties
      // Category and sub-category are searched in English AND in the current
      // language, so "transporte" finds the same employers as "transportation".
      const nameMatch = matchesSearch(normalise(
        `${company} ${category} ${sub_category} ${business_type} ${label(category)} ${label(sub_category)}`
      ))
      const jobIndexes = []
      splitList(job_titles).forEach((title, j) => {
        if (matchesSearch(normalise(title))) jobIndexes.push(j)
      })
      if (nameMatch || jobIndexes.length) matches.set(feature, { nameMatch, jobIndexes })
    }
    return matches
  }, [employers, searching, searchTerm, label])

  const trainingMatches = useMemo(() => {
    if (!searching) return null
    const matchesSearch = buildSearchTest(searchTerm)
    return new Set(trainingProviders.filter(feature => {
      const { provider, category, credential_focus, address } = feature.properties
      return matchesSearch(normalise(
        `${provider} ${category} ${credential_focus} ${address} ${label(category)} ${phrases(credential_focus)}`
      ))
    }))
  }, [trainingProviders, searching, searchTerm, label, phrases])

  // The most recent scrape date on any employer -- i.e. when the job listings
  // were last refreshed. Shown in the sidebar header so a visitor (and SDEV
  // staff) can see at a glance how current the openings are. The date is
  // built from its parts rather than new Date('2026-10-12'), which is read as
  // midnight UTC and shows as the previous day in Detroit.
  const lastUpdated = useMemo(() => {
    const latest = employers.map(f => f.properties.latest_scrape).filter(Boolean).sort().pop()
    const parts = /^(\d{4})-(\d{2})-(\d{2})/.exec(latest || '')
    if (!parts) return null
    return new Date(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3]))
      .toLocaleDateString(lang === 'es' ? 'es-US' : 'en-US', { year: 'numeric', month: 'short', day: 'numeric' })
  }, [employers, lang])

  const hiringCount = useMemo(
    () => employers.filter(feature => isHiring(feature.properties)).length,
    [employers]
  )

  // One count table for both datasets -- an employer industry and a training
  // provider type never share a name, so the two panels can both read it.
  const categoryCounts = useMemo(() => {
    const counts = {}
    for (const feature of [...employers, ...trainingProviders]) {
      const category = categoryOf(feature.properties)
      counts[category] = (counts[category] || 0) + 1
    }
    return counts
  }, [employers, trainingProviders])

  // The two panels' rows. Known values first, in a fixed order (palette order
  // for industries, TRAINING_CATEGORIES for provider types), then any
  // unexpected value the data introduces -- so a new or blank category
  // surfaces in its panel rather than being quietly dropped.
  const employerCategories = useMemo(() => {
    const present = new Set(employers.map(feature => categoryOf(feature.properties)))
    const known = Object.keys(CATEGORY_COLORS).filter(c => present.has(c))
    const extra = [...present].filter(c => !(c in CATEGORY_COLORS)).sort()
    return [...known, ...extra]
  }, [employers])

  const trainingCategoryList = useMemo(() => {
    const present = new Set(trainingProviders.map(feature => categoryOf(feature.properties)))
    const known = TRAINING_CATEGORIES.filter(c => present.has(c))
    const extra = [...present].filter(c => !TRAINING_CATEGORIES.includes(c)).sort()
    return [...known, ...extra]
  }, [trainingProviders])

  const zoneCounts = useMemo(() => {
    const counts = {}
    for (const feature of employers) {
      const zone = zoneOf(feature.properties)
      counts[zone] = (counts[zone] || 0) + 1
    }
    return counts
  }, [employers])

  const educationCounts = useMemo(() => {
    const counts = {}
    for (const feature of employers) {
      const tier = educationOf(feature.properties)
      if (tier) counts[tier] = (counts[tier] || 0) + 1
    }
    return counts
  }, [employers])

  const energyCounts = useMemo(() => ({
    fossil: employers.filter(f => fossilReason(f.properties.company)).length,
    clean: employers.reduce((n, f) => n + splitList(f.properties.job_titles).filter(isCleanEnergyJob).length, 0),
    hydrogen: HYDROGEN_SITES.length,
  }), [employers])

  // feature -> { fossil, cleanJobs } for every employer marked by the parts of
  // the Energy transition layer that are on. cleanJobs are positions in
  // job_titles, like jobIndexes above.
  const energyMarks = useMemo(() => {
    const marks = new Map()
    if (!shownEnergy.size) return marks
    for (const feature of employers) {
      const fossil = shownEnergy.has('fossil') ? fossilReason(feature.properties.company) : null
      const cleanJobs = []
      if (shownEnergy.has('clean')) {
        splitList(feature.properties.job_titles).forEach((title, j) => {
          if (isCleanEnergyJob(title)) cleanJobs.push(j)
        })
      }
      if (fossil || cleanJobs.length) marks.set(feature, { fossil, cleanJobs })
    }
    return marks
  }, [employers, shownEnergy])

  const visibleEmployers = useMemo(() => {
    const filtered = employers.filter(feature =>
      // A search replaces the industry panel rather than stacking on it --
      // see the comment on SearchBox.
      (employerMatches
        ? employerMatches.has(feature)
        : !hiddenCategories.has(categoryOf(feature.properties))) &&
      (!hiringOnly || isHiring(feature.properties)) &&
      !hiddenZones.has(zoneOf(feature.properties)) &&
      // An employer with no education data is never filtered out by it.
      !(educationOf(feature.properties) &&
        hiddenEducation.has(educationOf(feature.properties))) &&
      // activeZipCoords is only set once zipInput has actually been geocoded
      // (see the derivation above), so a ZIP still being typed/looked
      // up/unrecognised filters nothing out.
      (!activeZipCoords || distanceMiles(
        activeZipCoords.lat, activeZipCoords.lng,
        feature.geometry.coordinates[1], feature.geometry.coordinates[0]
      ) <= zipRadius)
    )
    // Nearest-first only makes sense once there's a point to be near. Without
    // one, employers that are hiring go first (otherwise in the data's own
    // order -- sort is stable): the top of the list is the first thing a
    // visitor reads, and a screenful of "0 open jobs" there says the wrong
    // thing about a map where most employers have openings.
    // Employers the Energy transition layer marks come before both, or turning
    // it on would change nothing the visitor can see in a 127-row list.
    if (!activeZipCoords) {
      return [...filtered].sort((a, b) =>
        energyMarks.has(b) - energyMarks.has(a) || isHiring(b.properties) - isHiring(a.properties))
    }
    return [...filtered].sort((a, b) =>
      distanceMiles(activeZipCoords.lat, activeZipCoords.lng, a.geometry.coordinates[1], a.geometry.coordinates[0]) -
      distanceMiles(activeZipCoords.lat, activeZipCoords.lng, b.geometry.coordinates[1], b.geometry.coordinates[0])
    )
  }, [employers, employerMatches, hiringOnly, hiddenCategories, hiddenZones, hiddenEducation, activeZipCoords, zipRadius, energyMarks])

  // Only around employers the filters leave on the map.
  const energyRings = useMemo(() => visibleEmployers.flatMap(feature => {
    const mark = energyMarks.get(feature)
    if (!mark) return []
    const [lng, lat] = feature.geometry.coordinates
    return [{ key: feature.properties.company, lat, lng, kind: mark.fossil ? 'fossil' : 'clean' }]
  }), [visibleEmployers, energyMarks])

  // The provider-type toggles and Area both apply here: hiding a type hides
  // its map pins and its rows in the Training tab. There is no education
  // dimension for this dataset.
  const visibleTrainingProviders = useMemo(
    () => trainingProviders.filter(feature =>
      (trainingMatches
        ? trainingMatches.has(feature)
        : !hiddenCategories.has(categoryOf(feature.properties))) &&
      !hiddenZones.has(zoneOf(feature.properties))
    ),
    [trainingProviders, trainingMatches, hiddenCategories, hiddenZones]
  )

  const swVisible = useMemo(
    () => visibleEmployers.filter(feature => zoneOf(feature.properties) === 'Southwest Detroit').length,
    [visibleEmployers]
  )

  const toggleCategory = (category) => {
    setHiddenCategories(prev => {
      const next = new Set(prev)
      if (next.has(category)) next.delete(category)
      else next.add(category)
      return next
    })
  }

  // "Select all" / "Clear all" in the industry panel. Only the employer
  // industries move; whatever the visitor chose for training providers, in
  // the panel below it, is left alone.
  const toggleAllIndustries = (show) => {
    setHiddenCategories(prev => {
      const next = new Set(prev)
      for (const category of employerCategories) {
        if (show) next.delete(category)
        else next.add(category)
      }
      return next
    })
  }

  const toggleEducation = (tier) => {
    setHiddenEducation(prev => {
      const next = new Set(prev)
      if (next.has(tier)) next.delete(tier)
      else next.add(tier)
      return next
    })
  }

  const toggleZone = (zone) => {
    setHiddenZones(prev => {
      const next = new Set(prev)
      if (next.has(zone)) next.delete(zone)
      else next.add(zone)
      return next
    })
  }

  const toggleAgency = (agency) => {
    setShownAgencies(prev => {
      const next = new Set(prev)
      if (next.has(agency)) next.delete(agency)
      else next.add(agency)
      return next
    })
  }
  const toggleEnergy = (kind) => {
    setShownEnergy(prev => {
      const next = new Set(prev)
      if (next.has(kind)) next.delete(kind)
      else next.add(kind)
      return next
    })
  }
  const openEnergy = () => setEnergyOpen(true)
  const transitStatus = transitError ? 'error' : transitData ? 'ok' : shownAgencies.size ? 'loading' : 'idle'

  const handleSelect = (feature) => {
    const [lng, lat] = feature.geometry.coordinates
    setSelected({ lat, lng, id: feature.properties.company, kind: 'employer' })
    setResultsTab('employers')
  }

  // The popup's "See jobs" button. Selecting is what expands the employer's
  // card and scrolls it into view; on mobile the list is a separate tab, so
  // this also switches to it.
  const handleShowInList = (feature) => {
    handleSelect(feature)
    if (isMobile) setViewMode('list')
  }

  const handleSelectTraining = (feature) => {
    const [lng, lat] = feature.geometry.coordinates
    setSelected({ lat, lng, id: feature.properties.provider, kind: 'training' })
    setResultsTab('training')
  }

  // From the explainer, where the visitor may have filtered this provider out
  // beforehand: whatever is hiding it is undone, or the click would do nothing.
  const handleSelectFromExplainer = (feature) => {
    const without = (value) => (prev) => new Set([...prev].filter(v => v !== value))
    setHiddenCategories(without(categoryOf(feature.properties)))
    setHiddenZones(without(zoneOf(feature.properties)))
    setSearchInput('')
    handleSelectTraining(feature)
    if (isMobile) setViewMode('map')
    setEnergyOpen(false)
  }

  const closeHelp = () => {
    saveHelpSeen()
    setHelpOpen(false)
  }

  const toggleJob = (jobKey) => {
    setExpandedJobs(prev => {
      const next = new Set(prev)
      if (next.has(jobKey)) next.delete(jobKey)
      else next.add(jobKey)
      return next
    })
  }

  return (
    <div className="app-container">
      {isMobile && (
        <div className="mobile-view-toggle">
          <button
            type="button"
            className={viewMode === 'list' ? 'active' : ''}
            aria-pressed={viewMode === 'list'}
            onClick={() => setViewMode('list')}
          >
            {t('view.list')}
          </button>
          <button
            type="button"
            className={viewMode === 'map' ? 'active' : ''}
            aria-pressed={viewMode === 'map'}
            onClick={() => setViewMode('map')}
          >
            {t('view.map')}
          </button>
          {/* The sidebar (and the toggle in its header) is hidden on the Map
              tab, so on mobile the language switch lives up here where it is
              always reachable. */}
          <HelpButton compact onClick={() => setHelpOpen(true)} />
          <LanguageToggle compact />
        </div>
      )}
      <div className={`map-wrapper${isMobile && viewMode !== 'map' ? ' hidden-mobile' : ''}`}>
        <img src="/Small signature logo.png" alt={t('logo.alt')} className="logo-overlay" />
        <HelpButton onClick={() => setHelpOpen(true)} />
        {/* Everything is on by default, so this only shows once the visitor
            has filtered or searched their way down to nothing -- a blank
            basemap reads as broken, not "nothing matches". Keyed on there
            being zero visible pins, NOT on `selected`: it must clear the
            moment a toggle makes something appear. pointer-events: none (see
            CSS) so it never blocks panning/zooming the map underneath it. */}
        {visibleEmployers.length === 0 && visibleTrainingProviders.length === 0 && (
          <div className="map-empty-state">
            <div className="map-empty-state-card">
              <p className="map-empty-state-title">
                {searching ? t('empty.noMatchTitle') : t('empty.title')}
              </p>
              <p className="map-empty-state-hint">
                {searching ? t('empty.noMatchHint') : t('empty.hint')}
              </p>
            </div>
          </div>
        )}
        <MapContainer
          center={[42.2955, -83.1114]}
          zoom={11}
          minZoom={10}
          maxZoom={MAP_MAX_ZOOM}
          maxBounds={[[41.95, -84.0], [42.8, -82.65]]}
          maxBoundsViscosity={1.0}
          zoomControl={false}
          style={{ height: '100%', width: '100%' }}
        >
          <ZoomControl position="bottomright" />
          {/* CARTO's free dark_all tiles now render an "API key required"
              watermark for anonymous requests, so this uses Esri's free,
              no-key World Dark Gray basemap instead (base canvas + a
              transparent reference layer for labels/roads, matching how
              Esri splits this particular style in two). The base layer is
              darkened in CSS (.basemap-base) to get back the near-black look
              the CARTO tiles had; labels are left at full brightness. */}
          <TileLayer
            url="https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}"
            attribution='&copy; <a href="https://www.esri.com/">Esri</a>'
            className="basemap-base"
            maxNativeZoom={ESRI_MAX_NATIVE_ZOOM}
            maxZoom={MAP_MAX_ZOOM}
          />
          <TileLayer
            url="https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}"
            maxNativeZoom={ESRI_MAX_NATIVE_ZOOM}
            maxZoom={MAP_MAX_ZOOM}
          />
          <FlyToTarget target={selected} active={mapActive} />
          <TransitLayer data={transitData} shownAgencies={shownAgencies} isMobile={isMobile} />
          <EnergyLayer
            rings={energyRings}
            showHydrogen={shownEnergy.has('hydrogen')}
            isMobile={isMobile}
            onLearnMore={openEnergy}
          />
          {/* Keyed by name, not list position: with a popup attached, a
              position key would hand one employer's open popup to whichever
              employer slid into that slot when a filter changed. */}
          {visibleEmployers.map(feature => {
            const [lng, lat] = feature.geometry.coordinates
            const { company } = feature.properties
            return (
              <EmployerMarker
                key={company}
                lat={lat}
                lng={lng}
                properties={feature.properties}
                zone={zoneOf(feature.properties)}
                education={educationOf(feature.properties)}
                fossil={energyMarks.get(feature)?.fossil}
                isActive={selected?.kind === 'employer' && selected?.id === company}
                isMobile={isMobile}
                mapActive={mapActive}
                onSelect={() => handleSelect(feature)}
                onShowInList={() => handleShowInList(feature)}
                onLearnMore={openEnergy}
              />
            )
          })}
          {visibleTrainingProviders.map(feature => {
            const [lng, lat] = feature.geometry.coordinates
            const { provider } = feature.properties
            return (
              <TrainingMarker
                key={`training-${provider}`}
                lat={lat}
                lng={lng}
                properties={feature.properties}
                isActive={selected?.kind === 'training' && selected?.id === provider}
                isMobile={isMobile}
                mapActive={mapActive}
                onSelect={() => handleSelectTraining(feature)}
              />
            )
          })}
        </MapContainer>
      </div>

      <div className={`sidebar${isMobile && viewMode !== 'list' ? ' hidden-mobile' : ''}`}>
        {!isMobile && (
          <div className="sidebar-language">
            <LanguageToggle />
          </div>
        )}
        <div className="sidebar-header">
          <div className="sidebar-header-text">
            <h2>{t('header.title')}</h2>
            {lastUpdated && <p className="updated-line">{t('header.updated', { date: lastUpdated })}</p>}
          </div>
          <FeedbackButton />
        </div>
        <SearchBox
          query={searchInput}
          onQueryChange={setSearchInput}
          searching={searching}
          employerCount={visibleEmployers.length}
          trainingCount={visibleTrainingProviders.length}
        />
        <HiringFilter
          hiringOnly={hiringOnly}
          onToggle={() => setHiringOnly(on => !on)}
          hiringCount={hiringCount}
        />
        <ZipFilter
          zip={zipInput}
          onZipChange={setZipInput}
          radius={zipRadius}
          onRadiusChange={setZipRadius}
          status={displayZipStatus}
          matchCount={visibleEmployers.length}
        />
        <EducationFilter
          counts={educationCounts}
          hiddenEducation={hiddenEducation}
          onToggle={toggleEducation}
        />
        <ZoneFilter counts={zoneCounts} hiddenZones={hiddenZones} onToggle={toggleZone} />
        <CategoryFilter
          title={t('filter.category')}
          description={t('filter.category.desc')}
          categories={employerCategories}
          counts={categoryCounts}
          hiddenCategories={hiddenCategories}
          onToggle={toggleCategory}
          onToggleAll={toggleAllIndustries}
        />
        {trainingCategoryList.length > 0 && (
          <CategoryFilter
            title={t('training.title')}
            description={t('filter.training.desc')}
            categories={trainingCategoryList}
            counts={categoryCounts}
            hiddenCategories={hiddenCategories}
            isTraining
            onToggle={toggleCategory}
          />
        )}
        <TransitFilter shownAgencies={shownAgencies} onToggle={toggleAgency} status={transitStatus} />
        <EnergyFilter shown={shownEnergy} counts={energyCounts} onToggle={toggleEnergy} onLearnMore={openEnergy} />

        {/* Sticky (see CSS), so however far down a list the visitor has
            scrolled, the bar saying WHICH list it is -- and the way to the
            other one -- is still on screen. */}
        <div className="results-tabs" role="group" aria-label={t('results.label')}>
          <button
            type="button"
            className={resultsTab === 'employers' ? 'active' : ''}
            aria-pressed={resultsTab === 'employers'}
            onClick={() => setResultsTab('employers')}
          >
            {t('header.employers')}
            <span className="results-tab-count">{visibleEmployers.length}</span>
          </button>
          {trainingProviders.length > 0 && (
            <button
              type="button"
              className={`training-tab${resultsTab === 'training' ? ' active' : ''}`}
              aria-pressed={resultsTab === 'training'}
              onClick={() => setResultsTab('training')}
            >
              {t('results.training')}
              <span className="results-tab-count">{visibleTrainingProviders.length}</span>
            </button>
          )}
        </div>

        {resultsTab === 'training' && (
          <>
            <p className="results-note">{t('filter.training.desc')}</p>
            {visibleTrainingProviders.length === 0 && (
              <div className="results-empty">
                <p>{t('results.noTraining')}</p>
                {visibleEmployers.length > 0 && (
                  <button type="button" onClick={() => setResultsTab('employers')}>
                    {t('results.seeEmployers', { count: visibleEmployers.length })}
                  </button>
                )}
              </div>
            )}
            <div className="employer-list training-list">
              {visibleTrainingProviders.map(feature => {
                const {
                  provider, category, address, credential_focus,
                  cost_notes, homepage_url, program_page_url,
                } = feature.properties
                const isActive = selected?.kind === 'training' && selected?.id === provider
                const zone = zoneOf(feature.properties)
                const link = program_page_url || homepage_url
                return (
                  <div
                    key={provider}
                    ref={el => { itemRefs.current[`training:${provider}`] = el }}
                    className={`employer-item training-item${isActive ? ' active' : ''}${zone !== 'Southwest Detroit' ? ' out-of-scope' : ''}`}
                    onClick={() => handleSelectTraining(feature)}
                  >
                    {/* A real button, so the row can be reached and picked
                        from the keyboard; its click bubbles to the row's own
                        handler, so mouse and keyboard do the same thing. */}
                    <button type="button" className="company-name" aria-pressed={isActive}>{provider}</button>
                    {zone !== 'Southwest Detroit' && (
                      <div className={`scope-tag ${zoneClass(zone)}`} title={hint(zone)}>
                        {label(zone)}
                      </div>
                    )}
                    <div className="category-line">
                      <span className="category-swatch training-swatch" style={{ backgroundColor: TRAINING_PROVIDER_COLOR }} />
                      {label(category)}
                    </div>
                    {address && <div className="sub-category-line">{address}</div>}
                    {credential_focus && (
                      <div className="credential-tags-line">{phrases(spaceCommas(credential_focus))}</div>
                    )}
                    {cost_notes && <div className="cost-notes-line">{label(cost_notes)}</div>}
                    {link && (
                      <a
                        href={link}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="job-apply-link"
                        onClick={e => e.stopPropagation()}
                      >
                        {t('training.programmePage')}&nbsp;&#8599;
                      </a>
                    )}
                  </div>
                )
              })}
            </div>
          </>
        )}

        {resultsTab === 'employers' && (
        <>
        <p className="results-note">
          {t('header.locations', { count: visibleEmployers.length })}
          {swVisible !== visibleEmployers.length && <> · {t('header.inSouthwest', { count: swVisible })}</>}
          {visibleEmployers.length > 0 && <>. {t('results.employersNote')}</>}
        </p>
        {visibleEmployers.length === 0 && (
          <div className="results-empty">
            <p>{t('results.noEmployers')}</p>
            {visibleTrainingProviders.length > 0 && (
              <button type="button" onClick={() => setResultsTab('training')}>
                {t('results.seeTraining', { count: visibleTrainingProviders.length })}
              </button>
            )}
          </div>
        )}
        <div className="employer-list">
          {visibleEmployers.map(feature => {
            const {
              company, category, sub_category, open_job_count,
              job_titles, apply_urls, job_educations, job_descriptions,
            } = feature.properties
            const isActive = selected?.kind === 'employer' && selected?.id === company
            const zone = zoneOf(feature.properties)
            const [empLng, empLat] = feature.geometry.coordinates
            // Not filtered -- job_educations/job_descriptions are index-aligned
            // with job_titles/apply_urls (guaranteed by apply_education_to_map.py
            // building all four from one pass), so dropping empty titles here
            // would shift every array out of sync with the one before it.
            const titles = splitList(job_titles)
            const urls = splitList(apply_urls)
            const educations = splitList(job_educations)
            const descriptions = splitList(job_descriptions)
            // Which openings to list: all of them once the card is selected;
            // before that, only the ones a search matched by title, so a
            // search for "welder" shows the welder jobs without a click on
            // each employer. These are positions in `titles`, never a
            // filtered copy, for the alignment reason above.
            const matchedJobs = employerMatches?.get(feature)?.jobIndexes ?? []
            const energy = energyMarks.get(feature)
            const cleanJobs = energy?.cleanJobs ?? []
            const shownJobs = isActive
              ? titles.map((_, j) => j)
              : titles.map((_, j) => j).filter(j => matchedJobs.includes(j) || cleanJobs.includes(j))
            const confidence = CONFIDENCE_PATTERN.exec(feature.properties.education_confidence || '')
            const confidenceText = confidence
              ? t('jobs.confidence', { percent: confidence[1], ratio: confidence[2] })
              : (feature.properties.education_confidence || '')
            return (
              <div
                key={company}
                ref={el => { itemRefs.current[`employer:${company}`] = el }}
                className={`employer-item${isActive ? ' active' : ''}${zone !== 'Southwest Detroit' ? ' out-of-scope' : ''}`}
                onClick={() => handleSelect(feature)}
              >
                <button type="button" className="company-name" aria-expanded={isActive}>{company}</button>
                {zone !== 'Southwest Detroit' && (
                  <div className={`scope-tag ${zoneClass(zone)}`} title={hint(zone)}>
                    {label(zone)}
                  </div>
                )}
                <div className="category-line">
                  <span className="category-swatch" style={{ backgroundColor: colorForCategory(category) }} />
                  {label(categoryOf(feature.properties))}
                </div>
                {sub_category && <div className="sub-category-line">{label(sub_category)}</div>}
                {energy?.fossil && (
                  <div className="energy-line">
                    <EnergySwatch kind="fossil" />
                    {t('energy.tag.fossil')}: {t(`energy.why.${energy.fossil}`)}
                  </div>
                )}
                {activeZipCoords && (
                  <div className="zip-distance-line">
                    {t('zip.distance', {
                      miles: distanceMiles(activeZipCoords.lat, activeZipCoords.lng, empLat, empLng).toFixed(1),
                      zip: zipInput,
                    })}
                  </div>
                )}
                <span className={`job-badge${open_job_count === 0 ? ' no-jobs' : ''}`}>
                  {t('jobs.open', { count: open_job_count })}
                </span>
                {educationOf(feature.properties) && (
                  <span
                    className={`edu-badge ${eduClass(educationOf(feature.properties))}`}
                    title={confidenceText}
                  >
                    {label(educationOf(feature.properties))}
                  </span>
                )}
                {!isActive && matchedJobs.length > 0 && (
                  <div className="search-match-line">
                    {t('search.matchingJobs', { count: matchedJobs.length })}
                  </div>
                )}
                {/* Empty in English (see 'jobs.languageNote' in strings.js), so
                    this only appears where the titles below are not in the
                    language the visitor chose. */}
                {shownJobs.length > 0 && t('jobs.languageNote') && (
                  <p className="job-language-note">{t('jobs.languageNote')}</p>
                )}
                {shownJobs.length > 0 && (
                  <ul className="job-titles-list">
                    {shownJobs.map(j => {
                      const title = titles[j]
                      const url = urls[j]
                      const hasRealUrl = isWebUrl(url)
                      const tier = educations[j]
                      const description = descriptions[j]
                      // Only jobs fetch_job_descriptions.py actually fetched and
                      // classify_education.py read carry a non-empty snippet --
                      // see FETCHED_BASES in apply_education_to_map.py. A
                      // title-only job gets no expand affordance at all, rather
                      // than one that opens onto nothing.
                      const hasDescription = Boolean(description)
                      const jobKey = `${company}#${j}`
                      const isOpen = expandedJobs.has(jobKey)
                      return (
                        <li key={j}>
                          {/* Clicking the row (title, badge, whitespace) toggles the
                              description. Opening the actual posting is a separate,
                              explicit "Apply" link so the two actions never collide
                              on the same click target. */}
                          <div
                            className={`job-title-row${hasDescription ? ' expandable' : ''}`}
                            onClick={hasDescription ? (e) => { e.stopPropagation(); toggleJob(jobKey) } : undefined}
                          >
                            {hasDescription && (
                              <span className={`job-desc-toggle${isOpen ? ' open' : ''}`}>&#9656;</span>
                            )}
                            <span className="job-title-text">{title}</span>
                            {cleanJobs.includes(j) && (
                              <span className="job-edu-badge job-clean-badge">{t('energy.tag.clean')}</span>
                            )}
                            {tier && (
                              <span className={`job-edu-badge ${eduClass(tier)}`}>{label(tier)}</span>
                            )}
                            {hasRealUrl && (
                              <a
                                href={url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="job-apply-link"
                                title={t('jobs.applyTitle')}
                                onClick={e => e.stopPropagation()}
                              >
                                {t('jobs.apply')}&nbsp;&#8599;
                              </a>
                            )}
                          </div>
                          {hasDescription && isOpen && (
                            <div className="job-description" onClick={e => e.stopPropagation()}>
                              {description}
                            </div>
                          )}
                        </li>
                      )
                    })}
                  </ul>
                )}
              </div>
            )
          })}
        </div>
        </>
        )}
      </div>
      {helpOpen && <HelpDialog onClose={closeHelp} />}
      {energyOpen && (
        <EnergyDialog
          providers={trainingProviders}
          onSelectProvider={handleSelectFromExplainer}
          onClose={() => setEnergyOpen(false)}
        />
      )}
    </div>
  )
}

export default App
