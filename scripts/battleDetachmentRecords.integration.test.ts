import fs from 'node:fs'
import { expect, it } from 'vitest'
import { battleDetachmentData, selectedBattleDetachmentData } from '../src/shared/battleDetachmentData'
import { vsDetachmentRecord } from '../src/shared/detachmentRecords'
import { detachmentReference, printedDetachmentRules } from '../src/shared/detachmentReference'
import { detachmentRulesRead } from '../src/shared/detachmentRulesRead'
import { vsDetachmentRules } from '../src/shared/catalogue'
import { constructionReads } from '../src/client/offline/constructionReads'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'

// Battle offers a Detachment's Stratagems by its VS Data record, typed as the release plays them, and only for a
// Detachment the list buys: a Titan army on the current rules version takes none, so the Blood Legion its book still
// holds brings it nothing.
it.skipIf(!fs.existsSync(directory))(
  "offers Blood Legion's recorded Stratagems, each typed with its limit, to Chaos Daemons and none to a Titan army",
  () => {
    const { catalogue, rules } = sharedSnapshot(directory)
    const offered = (bookName: string) => {
      const [catalogueId] = [...catalogue.index.catalogues].find(([, book]) => book.name === bookName)!
      return selectedBattleDetachmentData(battleDetachmentData(catalogue, rules, catalogueId)!, ['Blood Legion']).stratagems
    }
    const daemons = offered('Chaos - Chaos Daemons')
    const [daemonsId] = [...catalogue.index.catalogues].find(([, book]) => book.name === 'Chaos - Chaos Daemons')!
    const option = catalogue.detachments.get(daemonsId)!.options.find((candidate) => candidate.name === 'Blood Legion')!
    expect({
      daemons: daemons.map((stratagem) => stratagem.key).toSorted(),
      limited: daemons.every((stratagem) => stratagem.limit),
      titan: offered('Chaos - Titanicus Traitoris'),
    }).toEqual({
      daemons: vsDetachmentRecord(catalogue, rules, option.id)!
        .stratagems.map((stratagem) => stratagem.id)
        .toSorted(),
      limited: true,
      titan: [],
    })
  },
  180_000,
)

// The builder, fielding and the print pack read one rule list, the record's: a rule VS Data lists that the cards don't print,
// as Shadow Legion's Disciples of Be'lakor, is in it under its VS Data id, so a player can set its alert.
it.skipIf(!fs.existsSync(directory))(
  "lists the Detachment rules VS Data's record names, keyed by VS Data id, where the cards print none",
  () => {
    const { catalogue, rules } = sharedSnapshot(directory)
    const [catalogueId] = [...catalogue.index.catalogues].find(([, book]) => book.name === 'Chaos - Chaos Daemons')!
    const listed = detachmentReference(catalogue, rules, catalogueId, 'shadow-legion')!.rules
    expect(listed.map((rule) => 'vsDataId' in rule && rule.vsDataId)).toContain('chaos-daemons.shadow-legion.disciples-of-belakor')
  },
  180_000,
)

// Offline, a download's own construction data lists a Detachment's rules through the resolver fielding uses, whatever
// reference detail it saved, so an older download can set an alert for a rule only VS Data lists.
it.skipIf(!fs.existsSync(directory))(
  'lists a Detachment’s rules for alerts from construction data alone, VS Data’s too',
  () => {
    const { catalogue, rules } = sharedSnapshot(directory)
    const [catalogueId] = [...catalogue.index.catalogues].find(([, book]) => book.name === 'Chaos - Chaos Daemons')!
    const option = catalogue.detachments.get(catalogueId)!.options.find((candidate) => candidate.name === 'Shadow Legion')!
    const subjects = constructionReads.detachmentRuleSubjects({ catalogue, rules }, { catalogueId, detachmentIds: [option.id] })
    expect(subjects.map((subject) => subject.vsDataId)).toContain('chaos-daemons.shadow-legion.disciples-of-belakor')
  },
  180_000,
)

// Each card is one rule of the record and each rule one card: Questor Forgepact's Cogbound Alliance card is its own
// rule by id, and its Mechanicus Allies card the record's rule of that name, never Cogbound Alliance by an older alias.
// The simulator still matches granted auras against the printed cards, as Assisted Targeting by Cogbound Alliance's.
it.skipIf(!fs.existsSync(directory))(
  'pairs each Questor Forgepact card with one rule, and keeps the printed cards for the simulator’s grants',
  () => {
    const { catalogue, rules } = sharedSnapshot(directory)
    const [catalogueId] = [...catalogue.index.catalogues].find(([, book]) => book.name === 'Imperium - Imperial Knights')!
    const option = catalogue.detachments.get(catalogueId)!.options.find((candidate) => candidate.name === 'Questor Forgepact')!
    const listed = detachmentReference(catalogue, rules, catalogueId, 'questor-forgepact')!.rules
    const { read } = detachmentRulesRead(
      printedDetachmentRules(catalogue, rules, catalogueId, 'questor-forgepact'),
      vsDetachmentRules(catalogue, option.id) ?? [],
    )
    expect({
      listed: listed.map((rule) => [rule.name, 'vsDataId' in rule ? rule.vsDataId : null]),
      granted: read.map(({ rule, card }) => [rule.id, card?.name ?? null]),
    }).toEqual({
      listed: [
        ['Assisted Targeting (Aura)', 'imperial-knights.questor-forgepact.assisted-targeting-aura'],
        ['Cogbound Alliance', 'imperial-knights.questor-forgepact.cogbound-alliance'],
        ['Mechanicus Allies', 'imperial-knights.questor-forgepact.mechanicus-allies-2'],
        ['Sacristan Pledge', 'imperial-knights.questor-forgepact.sacristan-pledge'],
      ],
      granted: [['imperial-knights.questor-forgepact.assisted-targeting-aura', 'Cogbound Alliance']],
    })
  },
  180_000,
)
