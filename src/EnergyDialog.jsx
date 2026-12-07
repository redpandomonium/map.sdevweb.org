import { ENERGY_FACTS, ENERGY_LAST_CHECKED, LAYOFF_HELP, TRAINING_PATHS } from './energyTransition'
import { useI18n } from './i18n'
import useDialogFocus from './useDialogFocus'

// "What this means for local jobs": the explainer behind the Energy transition
// layer, with layoff help and training. Built from the same parts as the help
// box. `providers` are the training features on the map; picking one closes
// the box and selects it there.
export default function EnergyDialog({ providers, onSelectProvider, onClose }) {
  const { t, label, lang } = useI18n()
  const { dialogRef, initialRef } = useDialogFocus(onClose)
  const byName = new Map(providers.map(feature => [feature.properties.provider, feature]))
  const [year, month, day] = ENERGY_LAST_CHECKED.split('-').map(Number)
  const checked = new Date(year, month - 1, day)
    .toLocaleDateString(lang === 'es' ? 'es-US' : 'en-US', { year: 'numeric', month: 'short', day: 'numeric' })

  return (
    <div className="feedback-overlay help-overlay" onClick={onClose}>
      <div
        ref={dialogRef}
        className="help-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="energy-dialog-title"
        onClick={e => e.stopPropagation()}
      >
        <div className="feedback-dialog-header">
          <h2 id="energy-dialog-title">{t('energy.dialog.title')}</h2>
          <button type="button" className="feedback-close" onClick={onClose} aria-label={t('help.close')}>
            &times;
          </button>
        </div>

        <div className="help-body energy-body">
          <p>{t('energy.dialog.intro')}</p>

          <h3>{t('energy.dialog.factsTitle')}</h3>
          <ul className="help-list">
            {ENERGY_FACTS.map(({ id, sources }) => (
              <li key={id}>
                {t(`energy.fact.${id}`)}
                {sources.map((url, i) => (
                  <span key={url}>
                    {' '}
                    <a href={url} target="_blank" rel="noopener noreferrer">
                      {t('energy.source')}{sources.length > 1 ? ` ${i + 1}` : ''}&nbsp;&#8599;
                    </a>
                  </span>
                ))}
              </li>
            ))}
          </ul>
          <p className="energy-checked">{t('energy.lastChecked', { date: checked })}</p>

          <h3>{t('energy.dialog.jobsTitle')}</h3>
          <p>{t('energy.dialog.jobs')}</p>

          <h3>{t('energy.dialog.layoffTitle')}</h3>
          <p>{t('energy.dialog.layoff')}</p>
          <dl className="help-layers">
            {LAYOFF_HELP.map(({ id, name, phone, url }) => (
              <div key={id}>
                <dt>{t(`energy.layoff.${id}`)}</dt>
                <dd>
                  <a href={url} target="_blank" rel="noopener noreferrer">{name}&nbsp;&#8599;</a>
                  {' · '}
                  <a href={`tel:+1${phone.replace(/-/g, '')}`}>{phone}</a>
                </dd>
              </div>
            ))}
          </dl>

          <h3>{t('energy.dialog.trainTitle')}</h3>
          <p>{t('energy.dialog.train')}</p>
          <dl className="help-layers">
            {TRAINING_PATHS.map(({ id, providers: names }) => (
              <div key={id}>
                <dt>{t(`energy.train.${id}`)}</dt>
                {names.filter(name => byName.has(name)).map(name => (
                  <dd key={name} className="energy-provider">
                    <button type="button" onClick={() => onSelectProvider(byName.get(name))}>{name}</button>
                    <span>{label(byName.get(name).properties.cost_notes)}</span>
                  </dd>
                ))}
              </div>
            ))}
          </dl>
        </div>

        <div className="help-footer">
          <button ref={initialRef} type="button" className="help-done" onClick={onClose}>
            {t('help.gotIt')}
          </button>
        </div>
      </div>
    </div>
  )
}
