import { describe, expect, it } from 'vitest'
import {
  feedbackTicketMessage,
  IMPORT_REPORT_MAX_LENGTH,
  messagePreview,
  readConversationOpening,
  readTicketMessage,
  ticketSubject,
} from '../../../contracts/feedback'
import { decodeSimulatorState, encodeSimulatorState } from '../../../contracts/simulatorState'
import { version } from '../../../../package.json'
import { importFailureReport, importReportEntries } from './feedback'

describe('feedbackTicketMessage', () => {
  it('follows the trimmed message with its kind and the running version', () => {
    expect(feedbackTicketMessage({ kind: 'Idea', message: '  Group factions by alliance  ' })).toBe(
      `Group factions by alliance\n\nIdea · Praetorium ${version}`,
    )
  })

  it('links an attached screenshot last', () => {
    expect(
      feedbackTicketMessage({ kind: 'Problem', message: 'Hi', screenshotUrl: 'https://praetorium.gg/api/feedback-screenshots/a' })
        .split('\n')
        .at(-1),
    ).toBe('Screenshot: https://praetorium.gg/api/feedback-screenshots/a')
  })
})

const side = { catalogueId: 'c', pick: { catalogueId: 'c', entryId: 'e' }, rules: {} }
const matchup = encodeSimulatorState({ v: 1, sides: [side, side], swapped: false })

describe('readTicketMessage', () => {
  it('separates what the player wrote from the details the app added', () => {
    expect(readTicketMessage(feedbackTicketMessage({ kind: 'Idea', message: 'Group factions\n\nby alliance' }))).toEqual({
      body: 'Group factions\n\nby alliance',
      kind: 'Idea',
      version,
      screenshot: false,
    })
  })

  it('reads a message an assistant sent like one from the form', () => {
    expect(readTicketMessage(feedbackTicketMessage({ kind: 'Problem', message: 'Rule missing', assistant: true }))).toEqual({
      body: 'Rule missing',
      kind: 'Problem',
      version,
      screenshot: false,
    })
  })

  it('notes an attached screenshot without exposing its link', () => {
    const content = feedbackTicketMessage({
      kind: 'Problem',
      message: 'Hi',
      screenshotUrl: 'https://praetorium.gg/api/feedback-screenshots/a',
    })
    expect(readTicketMessage(content)).toEqual({ body: 'Hi', kind: 'Problem', version, screenshot: true })
  })

  it('names the reported datasheet without exposing its record ids', () => {
    const content = feedbackTicketMessage({
      kind: 'Problem',
      message: 'Points are 10 too high',
      screenshotUrl: 'https://praetorium.gg/api/feedback-screenshots/a',
      record: {
        from: 'roster',
        name: 'Custodian Guard',
        faction: 'Adeptus Custodes',
        rulesVersion: 'Custodes codex · Preview',
        catalogueId: 'preview~book',
        entryId: 'entry-1',
      },
    })
    expect(content).toContain('Record: preview~book / entry-1')
    expect(readTicketMessage(content)).toEqual({
      body: 'Points are 10 too high',
      kind: 'Problem',
      version,
      datasheet: 'Custodian Guard · Adeptus Custodes · Custodes codex · Preview',
      screenshot: true,
    })
  })

  it('reads what the feedback was about on one line, beside the datasheet', () => {
    const content = feedbackTicketMessage({
      kind: 'Problem',
      message: 'Lost my score',
      about: 'The error “Save failed.\nTry again.” on /battles/x',
      record: { from: 'datasheet', name: 'Boyz', faction: 'Orks', rulesVersion: 'v1', catalogueId: 'c', entryId: 'e' },
    })
    expect(readTicketMessage(content)).toMatchObject({
      body: 'Lost my score',
      about: 'The error “Save failed. Try again.” on /battles/x',
      datasheet: 'Boyz · Orks · v1',
    })
  })

  it('keeps an assistant’s simulator link in the body, so reports in the same words about different matchups stay apart', () => {
    const message = `Wrong damage\n\nSimulator: https://praetorium.gg/simulator?s=${matchup}\nData: abc123`
    const content = feedbackTicketMessage({ kind: 'Problem', message, assistant: true })
    expect(readTicketMessage(content).body).toBe(message)
    expect(messagePreview(content)).toBe(`Wrong damage Simulator: https://praetorium.gg/simulator?s=${matchup} Data: abc123`)
  })

  it('leaves a message the app did not compose as it is', () => {
    expect(readTicketMessage('Thanks!\n\nIdea · elsewhere')).toEqual({ body: 'Thanks!\n\nIdea · elsewhere', screenshot: false })
  })
})

describe('readConversationOpening', () => {
  const report = (link: string, assistant = true) =>
    feedbackTicketMessage({ kind: 'Problem', message: `Wrong damage\n\nSimulator: ${link}\nData: abc123`, assistant })

  it('moves an assistant’s simulator link out of the body as an app path', () => {
    expect(readConversationOpening(report(`https://praetorium.gg/simulator?s=${matchup}`))).toEqual({
      body: 'Wrong damage\n\nData: abc123',
      kind: 'Problem',
      version,
      simulatorUrl: `/simulator?s=${matchup}`,
      screenshot: false,
    })
    expect(readConversationOpening(report(`/simulator?s=${matchup}`))).toMatchObject({
      body: 'Wrong damage\n\nData: abc123',
      simulatorUrl: `/simulator?s=${matchup}`,
    })
  })

  it.each([
    'https://praetorium.gg/simulator?s=',
    'https://praetorium.gg/simulator?s=invalid',
    `https://praetorium.gg/simulator?s=${matchup}&s=invalid`,
  ])('leaves a link whose matchup does not decode in the body: %s', (link) => {
    const opening = readConversationOpening(report(link))
    expect(opening.body).toBe(`Wrong damage\n\nSimulator: ${link}\nData: abc123`)
    expect(opening.simulatorUrl).toBeUndefined()
  })

  it('reads the matchup as the simulator route will, percent-escapes and all', () => {
    const escaped = `/simulator?s=%65${matchup.slice(1)}`
    expect(readConversationOpening(report(`https://praetorium.gg${escaped}`))).toMatchObject({
      body: 'Wrong damage\n\nData: abc123',
      simulatorUrl: escaped,
    })
  })

  it('leaves a standard base64 matchup in the body, since the route reads its + as a space', () => {
    // The `>` rule key makes the URL-safe encoding carry a `-`, which standard base64 spells `+`.
    const withPlus = encodeSimulatorState({ v: 1, sides: [{ ...side, rules: { '>': 1 } }, side], swapped: false }).replaceAll('-', '+')
    expect(withPlus).toContain('+')
    expect(decodeSimulatorState(withPlus)).not.toBeNull()
    const link = `https://praetorium.gg/simulator?s=${withPlus}`
    const opening = readConversationOpening(report(link))
    expect(opening.body).toBe(`Wrong damage\n\nSimulator: ${link}\nData: abc123`)
    expect(opening.simulatorUrl).toBeUndefined()
  })

  it('leaves a simulator line a player wrote in their message', () => {
    const opening = readConversationOpening(report(`https://praetorium.gg/simulator?s=${matchup}`, false))
    expect(opening.body).toBe(`Wrong damage\n\nSimulator: https://praetorium.gg/simulator?s=${matchup}\nData: abc123`)
    expect(opening.simulatorUrl).toBeUndefined()
  })
})

describe('messagePreview', () => {
  it('reads an image the team sent as a word', () => {
    expect(messagePreview('Something like this? ![image.png](https://us-media.posthog.com/a.png)')).toBe('Something like this? Image')
  })

  it('keeps a link’s text and drops its address', () => {
    expect(messagePreview('See [the docs](https://praetorium.gg/docs)\nthanks')).toBe('See the docs thanks')
  })
})

describe('ticketSubject', () => {
  it('names a conversation by the first line the player wrote', () => {
    expect(ticketSubject(feedbackTicketMessage({ kind: 'Problem', message: 'Picker will not scroll\n\nOn my iPad' }))).toBe(
      'Picker will not scroll',
    )
  })

  it('shortens a long first line with an ellipsis', () => {
    expect(ticketSubject('a'.repeat(100))).toBe(`${'a'.repeat(71)}…`)
  })
})

describe('importFailureReport', () => {
  const report = (input: string) =>
    importFailureReport({
      reason: 'review_required',
      inputKind: 'text',
      unknown: [{ name: 'Gretchin', reason: 'no such datasheet' }],
      unplaced: [{ unit: 'Boyz', choices: [{ name: 'Big shoota', reason: 'no slot left' }] }],
      input,
    })

  it('leads the report with what went wrong and follows it with the exact input', () => {
    expect(report('++ Orks ++\nBoyz')).toBe(
      [
        'Automatic report: roster import needed review from pasted text.',
        'Unmatched: 1. Units with unplaced choices: 1.',
        '- Could not match Gretchin: no such datasheet',
        '- Boyz: could not place Big shoota: no slot left',
        '',
        'Input:',
        '++ Orks ++\nBoyz',
      ].join('\n'),
    )
  })

  it('keeps room for the input when the importer echoes a huge unread line into the details', () => {
    const unread = 'x'.repeat(IMPORT_REPORT_MAX_LENGTH)
    const sent = importFailureReport({
      reason: 'review_required',
      inputKind: 'text',
      unknown: Array.from({ length: 200 }, () => ({ name: unread, reason: unread })),
      unplaced: [],
      input: '++ Orks ++',
    })
    expect(sent.endsWith('Input:\n++ Orks ++')).toBe(true)
  })

  it('never splits an emoji where it cuts the input, which PostHog would refuse', () => {
    const header = report('').length
    // Slides the emoji across every place the cut can fall.
    const reports = Array.from({ length: 40 }, (_, at) =>
      report(`${'x'.repeat(IMPORT_REPORT_MAX_LENGTH - header - at)}🙂${'x'.repeat(100)}`),
    )
    // encodeURIComponent throws on half an emoji, as PostHog's JSON decoder refuses one.
    expect(() => reports.map((sent) => encodeURIComponent(sent))).not.toThrow()
  })

  it('cuts a long input to fit the limit and says how many characters were left out', () => {
    const input = 'x'.repeat(IMPORT_REPORT_MAX_LENGTH)
    const sent = report(input)
    const marker = /\n\[truncated (\d+) characters\]$/.exec(sent)!
    expect(sent.length).toBeLessThanOrEqual(IMPORT_REPORT_MAX_LENGTH)
    expect(marker.index + Number(marker[1])).toBe(report('').length + input.length)
  })
})

describe('importReportEntries', () => {
  it('names the same gap the same way wherever its units sit in the list', () => {
    const gap = (unit: string) =>
      importReportEntries({
        unknown: [{ name: 'Gretchin', reason: 'no such datasheet' }],
        unplaced: [{ unit, choices: [{ name: 'Big shoota', reason: 'no slot left' }] }],
      })
    // The importer numbers a unit only when its name repeats in the list.
    expect([gap('Boyz (entry 2)'), gap('Boyz (entry 3)')]).toEqual([gap('Boyz'), gap('Boyz')])
  })
})
