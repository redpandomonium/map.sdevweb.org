import { useMemo } from 'react'
import { Pane, CircleMarker, Marker, Popup, Tooltip } from 'react-leaflet'
import L from 'leaflet'
import { ENERGY_STYLE, HYDROGEN_SITES } from './energyTransition'
import { useI18n } from './i18n'

// The sample of each part of the layer, for the panel and the help box.
export function EnergySwatch({ kind }) {
  const { color, dash } = ENERGY_STYLE[kind]
  if (kind === 'hydrogen') return <span className="energy-swatch-h2" style={{ background: color }} aria-hidden="true">H₂</span>
  return (
    <svg className="energy-swatch" width="18" height="18" aria-hidden="true">
      <circle cx="9" cy="9" r="7.5" fill="none" stroke={color} strokeWidth="2" strokeDasharray={dash ? '3 2.9' : undefined} />
      <circle cx="9" cy="9" r="3" fill="#9ca3af" />
    </svg>
  )
}

// A pin standing above its point rather than a badge on top of it: the one
// site so far is at the same gate as the Marathon refinery, whose dot has to
// stay visible and clickable. `name` is what a screen reader announces; both
// halves of it come from this repo's own files, so it is not escaped.
const hydrogenIcon = (name) => L.divIcon({
  className: 'hydrogen-marker-icon',
  html: `<span class="hydrogen-marker-glyph" role="img" aria-label="${name}" style="background:${ENERGY_STYLE.hydrogen.color}">H₂</span><span class="hydrogen-marker-stem" style="background:${ENERGY_STYLE.hydrogen.color}"></span>`,
  iconSize: [28, 40],
  iconAnchor: [14, 40],
  popupAnchor: [0, -38],
})

function HydrogenMarker({ site, isMobile, onLearnMore }) {
  const { t } = useI18n()
  const name = `${t('energy.site.badge')}: ${site.name}`
  const icon = useMemo(() => hydrogenIcon(name), [name])
  return (
    <Marker position={[site.lat, site.lng]} icon={icon}>
      {!isMobile && <Tooltip direction="top" offset={[0, -38]}><strong>{site.name}</strong> {t('energy.site.badge')}</Tooltip>}
      {/* Top padding keeps the popup clear of the logo and the help button. */}
      <Popup maxWidth={280} minWidth={200} autoPanPaddingTopLeft={[12, 72]}>
        <div className="map-popup">
          <div className="map-popup-title">{site.name}</div>
          <div className="map-popup-status hydrogen">{t('energy.site.badge')}</div>
          <dl className="map-popup-facts">
            <dt>{t('energy.site.status')}</dt>
            <dd>{t(`energy.site.${site.id}.status`)}</dd>
            <dt>{t('energy.site.about')}</dt>
            <dd>{t(`energy.site.${site.id}.about`)}</dd>
            <dt>{t('popup.address')}</dt>
            <dd>{site.address}</dd>
          </dl>
          <div className="map-popup-actions">
            <button type="button" className="map-popup-button" onClick={onLearnMore}>{t('energy.learnMore')}</button>
            <a href={site.source} target="_blank" rel="noopener noreferrer" className="map-popup-link">
              {t('energy.source')}&nbsp;&#8599;
            </a>
          </div>
        </div>
      </Popup>
    </Marker>
  )
}

// An overlay: it adds rings around employers that are already on the map and
// never hides one. The employer's own dot keeps its industry colour, size and
// fill, so the rings sit outside it, in a pane below, and take no clicks.
// `rings` is [{ key, lat, lng, kind }].
export default function EnergyLayer({ rings, showHydrogen, isMobile, onLearnMore }) {
  return (
    <>
      <Pane name="energy-rings" style={{ zIndex: 390 }}>
        {rings.map(({ key, lat, lng, kind }) => (
          <CircleMarker
            key={key}
            center={[lat, lng]}
            radius={14}
            interactive={false}
            pathOptions={{ color: ENERGY_STYLE[kind].color, weight: 2.5, fill: false, dashArray: ENERGY_STYLE[kind].dash }}
          />
        ))}
      </Pane>
      {showHydrogen && HYDROGEN_SITES.map(site => (
        <HydrogenMarker key={site.id} site={site} isMobile={isMobile} onLearnMore={onLearnMore} />
      ))}
    </>
  )
}
