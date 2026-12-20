import { t } from '../../lib/i18n';
import type { PrivacyPurpose } from '@usms/shared';

/** Yes / No for each purpose. Nothing is chosen for the parent: silence isn't consent. */
export function ConsentAnswers({
  purposes,
  value,
  onChange,
}: {
  purposes: PrivacyPurpose[];
  value: Record<string, boolean | undefined>;
  onChange: (key: string, given: boolean) => void;
}) {
  return (
    <div className="flex flex-col gap-3">
      {purposes.map((p) => (
        <fieldset
          key={p.key}
          className="flex flex-col gap-2 rounded-[var(--radius-input)] border border-border p-3"
        >
          <legend className="px-1 text-sm font-medium">{p.title}</legend>
          <p className="text-sm text-muted">{p.detail}</p>
          <div className="flex gap-5">
            {[true, false].map((given) => (
              <label
                key={String(given)}
                className="flex min-h-9 touch:min-h-11 items-center gap-2 text-sm"
              >
                <input
                  type="radio"
                  name={`consent-${p.key}`}
                  className="size-4 accent-[var(--brand)]"
                  checked={value[p.key] === given}
                  onChange={() => onChange(p.key, given)}
                />
                {given ? t('Yes, I agree') : t('No')}
              </label>
            ))}
          </div>
        </fieldset>
      ))}
    </div>
  );
}
