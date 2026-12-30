const TRANSLATED = /(^|\s)translated-(ltr|rtl)(\s|$)/

let translated = false

function noteTranslation() {
  translated ||= TRANSLATED.test(document.documentElement.className)
}

if (typeof document !== 'undefined') {
  noteTranslation()
  new MutationObserver(noteTranslation).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
}

/**
 * Whether Google's translator, which Chrome builds in, has rewritten this page's text. It marks `<html>` before it touches
 * any text. The mark is remembered, because React takes it off when it redraws a page that no longer matches the server's.
 */
export const pageTranslated = () => translated
