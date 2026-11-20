import { useEffect, useRef } from 'react'
import { useI18n } from './i18n'
import { CATEGORY_COLORS, TRAINING_PROVIDER_COLOR } from './categoryColors'
import { TRANSIT_AGENCIES } from './transitAgencies'

// Three of the ten industry colours, as far apart as the palette gets -- just
// enough to say "the dots come in colours" without repeating the whole legend.
const SAMPLE_COLORS = [
  CATEGORY_COLORS['Transportation, Logistics & Distribution'],
  CATEGORY_COLORS['Energy, Utilities & Environmental Services'],
  CATEGORY_COLORS['Healthcare & Public Safety'],
]

const SAMPLE_ZONES = ['zone-southwest-detroit', 'zone-around-southwest-detroit', 'zone-detroit', 'zone-outside-the-area']

// The layers and filters, in the order the panel shows them. Each line reuses
// the panel's own title and description, so the two can never drift apart.
const LAYERS = [
  ['search.title', 'search.desc'],
  ['hiring.only', 'hiring.desc'],
  ['zip.title', 'zip.desc'],
  ['filter.education', 'filter.education.desc'],
  ['filter.area', 'filter.area.desc'],
  ['filter.category', 'filter.category.desc'],
  ['training.title', 'filter.training.desc'],
  ['filter.transit', 'filter.transit.desc'],
]

// The button that reopens the box. `compact` is the "?" in the mobile tab bar;
// the full one sits on the map itself.
export function HelpButton({ onClick, compact = false }) {
  const { t } = useI18n()
  return (
    <button
      type="button"
      className={`help-button${compact ? ' compact' : ''}`}
      onClick={onClick}
      aria-label={compact ? t('help.button') : undefined}
    >
      <span className="help-button-mark" aria-hidden="true">?</span>
      {!compact && t('help.button')}
    </button>
  )
}

// A dialog over the whole window, like the feedback form: it explains the map
// before the visitor has touched it, so it must not depend on which of the
// mobile List/Map tabs happens to be showing.
export default function HelpDialog({ onClose }) {
  const { t } = useI18n()
  const dialogRef = useRef(null)
  const doneRef = useRef(null)

  // Focus moves into the box when it opens and back to wherever it was when it
  // closes, and Tab stays inside it meanwhile -- otherwise a keyboard or
  // screen-reader visitor is left behind the overlay, in a page they can't see.
  useEffect(() => {
    const opener = document.activeElement
    doneRef.current?.focus()
    const onKey = (e) => {
      if (e.key === 'Escape') { onClose(); return }
      if (e.key !== 'Tab') return
      const focusable = dialogRef.current?.querySelectorAll('button, a[href]')
      if (!focusable?.length) return
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      if (opener instanceof HTMLElement) opener.focus()
    }
  }, [onClose])

  return (
    <div className="feedback-overlay help-overlay" onClick={onClose}>
      <div
        ref={dialogRef}
        className="help-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="help-dialog-title"
        onClick={e => e.stopPropagation()}
      >
        <div className="feedback-dialog-header">
          <h2 id="help-dialog-title">{t('help.title')}</h2>
          <button type="button" className="feedback-close" onClick={onClose} aria-label={t('help.close')}>
            &times;
          </button>
        </div>

        <div className="help-body">
          <p className="help-intro">{t('help.intro')}</p>

          <h3>{t('help.moveTitle')}</h3>
          <ul className="help-list">
            <li>{t('help.move.drag')}</li>
            <li>{t('help.move.zoom')}</li>
            <li>{t('help.move.click')}</li>
            <li>{t('help.move.list')}</li>
          </ul>

          <h3>{t('help.symbolsTitle')}</h3>
          <ul className="help-symbols">
            <li>
              <span className="help-symbol" aria-hidden="true"><span className="map-key-dot hiring" /></span>
              {t('help.symbol.hiring')}
            </li>
            <li>
              <span className="help-symbol" aria-hidden="true"><span className="map-key-dot not-hiring" /></span>
              {t('help.symbol.notHiring')}
            </li>
            <li>
              <span className="help-symbol" aria-hidden="true">
                {SAMPLE_COLORS.map(color => (
                  <span key={color} className="category-swatch" style={{ backgroundColor: color }} />
                ))}
              </span>
              {t('help.symbol.color')}
            </li>
            <li>
              <span className="help-symbol" aria-hidden="true">
                {SAMPLE_ZONES.map(zone => (
                  <span key={zone} className={zone}><span className="scope-marker" /></span>
                ))}
              </span>
              {t('help.symbol.area')}
            </li>
            <li>
              <span className="help-symbol" aria-hidden="true">
                <span className="training-marker-glyph" style={{ background: TRAINING_PROVIDER_COLOR }}>🎓</span>
              </span>
              {t('help.symbol.training')}
            </li>
            <li>
              <span className="help-symbol" aria-hidden="true">
                <svg width="40" height="14">
                  <line x1="0" y1="3" x2="40" y2="3" stroke={TRANSIT_AGENCIES.ddot.color} strokeWidth="2" />
                  <line x1="0" y1="11" x2="40" y2="11" stroke={TRANSIT_AGENCIES.qline.color} strokeWidth="3" />
                </svg>
              </span>
              {t('help.symbol.transit')}
            </li>
          </ul>

          <h3>{t('help.layersTitle')}</h3>
          <p className="help-intro">{t('help.layersIntro')}</p>
          <dl className="help-layers">
            {LAYERS.map(([title, desc]) => (
              <div key={title}>
                <dt>{t(title)}</dt>
                <dd>{t(desc)}</dd>
              </div>
            ))}
          </dl>
        </div>

        <div className="help-footer">
          <button ref={doneRef} type="button" className="help-done" onClick={onClose}>
            {t('help.gotIt')}
          </button>
        </div>
      </div>
    </div>
  )
}
