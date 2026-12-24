import { resolveLocaleTag } from '@/app/lib/user-format';

/**
 * A count's sentence in three forms; languages with fewer repeat one. `two` is the
 * dual of Slovenian and Upper Sorbian ("2 meseca"); without it 2 reads like few.
 */
export interface PluralForms {
  one: string;
  two?: string;
  few: string;
  many: string;
}

/** "{{count}} …" in the language's plural form. */
export function plural(locale: string, count: number, forms: PluralForms): string {
  const tag = resolveLocaleTag(locale);
  const category = new Intl.PluralRules(tag).select(count);
  const pattern =
    category === 'one'
      ? forms.one
      : category === 'two'
        ? (forms.two ?? forms.few)
        : category === 'few'
          ? forms.few
          : forms.many;
  return pattern.replace('{{count}}', new Intl.NumberFormat(tag).format(count));
}
