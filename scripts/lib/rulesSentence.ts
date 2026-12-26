import { normal, sentence } from './sourceProse.fixtures'

const SUBJECT = /^(?:notice\b|this\b|the\b|all\b|each\b|every\b|for every\b|any\b|one\b|up to\b|\d+\s+(?:in every\s+\d+\s+)?models?\b)/i
const MODAL = /\b(?:can|may|must|is|are)\b/i

/**
 * An older catalogue names a short option for its instruction, as "This model can be equipped with …"; a name such as "The Flesh
 * is Weak" is too short to be a sentence.
 */
export function readsAsRulesSentence(name: string) {
  const words = name.trim().split(/\s+/).length
  return sentence(normal(name)) || words >= 12 || (words >= 6 && SUBJECT.test(name.trim()) && MODAL.test(name))
}
