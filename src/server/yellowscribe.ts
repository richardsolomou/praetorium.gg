import { z } from 'zod'
import { fetchWithRetry } from './fetch'

/** The name's extension is how Yellowscribe tells which format it reads. */
const CODE_URL = 'https://yellowscribe.link/makeArmyAndReturnCode?filename=roster.ros'
const answerSchema = z.object({ code: z.string().regex(/^[\da-f]{8}$/) })

/** The code the Yellowscribe mod loads this roster file by, which Yellowscribe forgets after about ten minutes. */
export async function yellowscribeCode(file: string): Promise<string> {
  try {
    const response = await fetchWithRetry(
      CODE_URL,
      { method: 'POST', headers: { 'Content-Type': 'application/xml' }, body: file },
      { timeoutMs: 8_000 },
    )
    if (!response.ok) throw new Error(`Yellowscribe answered ${response.status}`)
    return answerSchema.parse(await response.json()).code
  } catch (error) {
    console.error({ event: 'yellowscribe_code_failed', error })
    throw new Response('Yellowscribe gave no code', { status: 502 })
  }
}
