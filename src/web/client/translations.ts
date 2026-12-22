/**
 * Dashboard i18n Translations Loader
 */
export type Dictionary = Record<string, string>;

export const translations: Record<string, Dictionary> = {};

export async function loadLocale(lang: string): Promise<Dictionary | null> {
  if (translations[lang]) return translations[lang];
  try {
    const res = await fetch(`locales/${lang}.json`);
    if (res.ok) {
      const data = await res.json();
      translations[lang] = data;
      return data;
    }
  } catch (e) {
    console.error(`[i18n] Error loading language ${lang}:`, e);
  }
  return null;
}

// Précharger la langue courante et les langues disponibles (fr, en, es, de)
export async function start(): Promise<void> {
  let savedLang = 'fr';
  try {
    const savedSettings = localStorage.getItem('dashboardAdvancedSettings');
    if (savedSettings) {
      const parsed = JSON.parse(savedSettings);
      if (parsed.language) savedLang = parsed.language;
    }
  } catch (e) {}

  await loadLocale(savedLang);
  const languages = ['fr', 'en', 'es', 'de'];
  for (const lang of languages) {
    if (lang !== savedLang) {
      loadLocale(lang).catch(() => {});
    }
  }
}
