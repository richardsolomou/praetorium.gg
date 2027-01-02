/**
 * For a section drawn open before the screen's width is known: a phone, which starts it closed, hides what it holds, so
 * neither a phone nor a wider screen moves once the width is read.
 */
export const UNSIZED_FOLD = 'max-md:[&>:not(summary)]:hidden max-md:[&>summary>svg]:rotate-0!'
