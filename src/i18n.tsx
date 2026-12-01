import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useState, type ReactNode } from 'react'
import enPack from '../languages/en.json'
import zhCNPack from '../languages/zh-CN.json'
import { api } from './api.ts'
import { clampSettings, letterFormat, liveSettings, type AppSettings, type LanguagePack } from './settings.ts'

const builtinStrings: Record<string, Record<string, string>> = {
  [enPack.code]: enPack.strings,
  [zhCNPack.code]: zhCNPack.strings,
}

type Translate = (key: string, vars?: Record<string, string | number>) => string

type I18nValue = {
  settings: AppSettings
  languages: LanguagePack[]
  t: Translate
  settingsOpen: boolean
  openSettings: () => void
  closeSettings: () => void
  updateSettings: (next: AppSettings) => Promise<void>
  saveLanguage: (pack: { code: string; name: string; strings: Record<string, string> }) => Promise<void>
  deleteLanguage: (code: string) => Promise<void>
}

const I18nContext = createContext<I18nValue | null>(null)

export function explain(t: Translate, error: string) {
  const key = error.startsWith('error.') ? error : `error.${error}`
  const translated = t(key)
  return translated === key ? error : translated
}

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState<{ settings: AppSettings; languages: LanguagePack[] } | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)

  const load = useCallback(async () => {
    const [rawSettings, languages] = await Promise.all([api.settings(), api.languages()])
    const settings = clampSettings(rawSettings)
    liveSettings.current = settings
    setReady({ settings, languages })
    setFailed(null)
  }, [])

  useEffect(() => {
    void load().catch((error: unknown) => {
      setFailed(error instanceof Error ? error.message : 'request_failed')
    })
  }, [load])

  useLayoutEffect(() => {
    if (!ready) return
    liveSettings.current = ready.settings
    const root = document.documentElement
    root.style.setProperty('--empty-font-size', `${letterFormat(ready.settings.paragraph).fontSize}pt`)
  }, [ready])

  const updateSettings = useCallback(async (next: AppSettings) => {
    const settings = await api.saveSettings(clampSettings(next))
    liveSettings.current = settings
    setReady((current) => (current ? { ...current, settings } : current))
  }, [])

  const saveLanguage = useCallback(async (pack: { code: string; name: string; strings: Record<string, string> }) => {
    await api.saveLanguage(pack)
    const languages = await api.languages()
    setReady((current) => (current ? { ...current, languages } : current))
  }, [])

  const deleteLanguage = useCallback(
    async (code: string) => {
      if (!ready) return
      await api.deleteLanguage(code)
      const languages = await api.languages()
      let settings = ready.settings
      if (settings.locale === code) {
        settings = await api.saveSettings(clampSettings({ ...settings, locale: 'zh-CN' }))
        liveSettings.current = settings
      }
      setReady({ settings, languages })
    },
    [ready],
  )

  const value = useMemo<I18nValue | null>(() => {
    if (!ready) return null
    const packs = new Map(
      ready.languages.map((pack) => [
        pack.code,
        pack.official && builtinStrings[pack.code]
          ? { ...pack, strings: { ...pack.strings, ...builtinStrings[pack.code] } }
          : pack,
      ]),
    )
    const t: Translate = (key, vars) => {
      const text =
        packs.get(ready.settings.locale)?.strings[key] ??
        builtinStrings[ready.settings.locale]?.[key] ??
        packs.get('zh-CN')?.strings[key] ??
        builtinStrings['zh-CN']?.[key] ??
        packs.get('en')?.strings[key] ??
        builtinStrings.en?.[key] ??
        key
      if (!vars) return text
      return Object.entries(vars).reduce((result, [name, item]) => result.replaceAll(`{${name}}`, String(item)), text)
    }
    return {
      settings: ready.settings,
      languages: ready.languages,
      t,
      settingsOpen,
      openSettings: () => setSettingsOpen(true),
      closeSettings: () => setSettingsOpen(false),
      updateSettings,
      saveLanguage,
      deleteLanguage,
    }
  }, [ready, settingsOpen, updateSettings, saveLanguage, deleteLanguage])

  if (failed) {
    return (
      <div className="docs-boot">
        <div>
          <p>{failed}</p>
          <button
            type="button"
            className="dialog-primary"
            onClick={() => {
              setFailed(null)
              void load().catch((error: unknown) => {
                setFailed(error instanceof Error ? error.message : 'request_failed')
              })
            }}
          >
            重试 / Retry
          </button>
        </div>
      </div>
    )
  }

  if (!value) return <div className="docs-boot">VirtualDoc</div>

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

export function useI18n() {
  const value = useContext(I18nContext)
  if (!value) throw new Error('settings')
  return value
}
