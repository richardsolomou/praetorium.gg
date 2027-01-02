import { runInNewContext } from 'node:vm'
import { expect, it } from 'vitest'
import { referenceJsonExpression } from './embeddedReference'

it('embeds reference data without compiling it as a JavaScript object literal', () => {
  const json = JSON.stringify({ rules: 'Unicode …, "quotes", \\slashes and </script><script>throw 1</script>' })
  const expression = referenceJsonExpression(json)
  const parsed: string[] = []
  const window = {}
  runInNewContext(`window.PraetoriumOffline=${expression};`, {
    window,
    JSON: {
      parse: (input: string) => {
        parsed.push(input)
        return JSON.parse(input)
      },
    },
  })
  expect({ parsed, window, inlineScript: expression.includes('</script>') }).toEqual({
    parsed: [json],
    window: { PraetoriumOffline: JSON.parse(json) },
    inlineScript: false,
  })
})
