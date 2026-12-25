import type { PushMessage, PushSender } from './push'
import type { WebPushMessage, WebPushSender } from './webPush'
import { type Notice, type NoticeSubject, type StoredNotice, noticeMessage, noticeRecipients } from '../core/notifications'
import type { ProductRepository } from './productRepository'
import { reportServerFailure } from './serverTelemetry'

/** Called after the notice's write has committed and never awaited by the request that caused it. */
export type Notifier = { notify: (notices: readonly Notice[]) => void }

/**
 * Tags the page so its pageview records which kind of notice brought the player back, and names the stored notice,
 * which the page marks read.
 */
export function campaignPath(path: string, kind: Notice['kind'], noticeId?: string, medium: 'push' | 'web-push' = 'push') {
  const notice = noticeId ? `&notice=${noticeId}` : ''
  return `${path}${path.includes('?') ? '&' : '?'}utm_source=praetorium-app&utm_medium=${medium}&utm_campaign=${kind}${notice}`
}

/** By recipient. */
type IdentifiedNotice = Notice & { noticeIds?: Readonly<Record<string, string>> }

export const silentNotifier: Notifier = { notify: () => {} }

/** The name as it was when the notice was sent, which is what its recipient could read. */
type NamedNotice = StoredNotice & { subjectName?: string }

/** Undefined for a notice of neither, or for one that has gone. */
async function subjectNames(repository: Pick<ProductRepository, 'sealedEventNames' | 'groupNames'>, notices: readonly NoticeSubject[]) {
  const [sealedEvents, groups] = await Promise.all([
    repository.sealedEventNames(notices.flatMap((notice) => ('sealedEventToken' in notice ? [notice.sealedEventToken] : []))),
    repository.groupNames(notices.flatMap((notice) => ('groupToken' in notice ? [notice.groupToken] : []))),
  ])
  return notices.map((notice) =>
    'sealedEventToken' in notice
      ? sealedEvents.get(notice.sealedEventToken)
      : 'groupToken' in notice
        ? groups.get(notice.groupToken)
        : undefined,
  )
}

/** Names its actor as they are now; null once its sealed event or group has no name. */
export async function describeNotices(repository: Pick<ProductRepository, 'namesByIds'>, notices: readonly NamedNotice[]) {
  const names = await repository.namesByIds(notices.map((notice) => notice.actorId))
  return notices.map((notice) =>
    noticeMessage(notice, {
      actor: notice.actorId ? names.get(notice.actorId)?.name : undefined,
      sealedEvent: notice.subjectName,
      group: notice.subjectName,
    }),
  )
}

type NamingRepository = Pick<ProductRepository, 'namesByIds' | 'sealedEventNames' | 'groupNames'>

type PushRepository = Pick<ProductRepository, 'pushTargets' | 'webPushTargets'> & NamingRepository

export function pushNotifier(repository: PushRepository, senders: { app: PushSender | null; web: WebPushSender | null }) {
  async function deliver(notices: readonly IdentifiedNotice[]) {
    const addressed = notices.map((notice) => ({ notice, recipients: noticeRecipients(notice) })).filter((one) => one.recipients.length)
    const recipientIds = addressed.flatMap((one) => one.recipients)
    const [devices, browsers] = await Promise.all([
      senders.app ? repository.pushTargets(recipientIds) : [],
      senders.web ? repository.webPushTargets(recipientIds) : [],
    ])
    if (!devices.length && !browsers.length) return
    const subjects = await subjectNames(
      repository,
      addressed.map(({ notice }) => notice),
    )
    const described = await describeNotices(
      repository,
      addressed.map(({ notice }, index) => ({ ...notice, subjectName: subjects[index] })),
    )
    const appMessages: PushMessage[] = []
    const webMessages: WebPushMessage[] = []
    addressed.forEach(({ notice, recipients }, index) => {
      const message = described[index]
      if (!message) return
      for (const device of devices) {
        if (!recipients.includes(device.userId)) continue
        const noticeId = notice.noticeIds?.[device.userId]
        appMessages.push({ to: device.token, ...message, path: campaignPath(message.path, notice.kind, noticeId), noticeId })
      }
      for (const { userId, ...subscription } of browsers) {
        if (!recipients.includes(userId)) continue
        const noticeId = notice.noticeIds?.[userId]
        webMessages.push({ to: subscription, ...message, path: campaignPath(message.path, notice.kind, noticeId, 'web-push') })
      }
    })
    await Promise.all([
      appMessages.length ? senders.app?.send(appMessages) : undefined,
      webMessages.length ? senders.web?.send(webMessages) : undefined,
    ])
  }

  /** Settles once every push is handed over; a failure is reported, never thrown. */
  const send = (notices: readonly IdentifiedNotice[]) =>
    deliver(notices).catch((error: unknown) => reportServerFailure({ event: 'push_notice_failed', error }, 'warn'))

  return {
    notify(notices: readonly IdentifiedNotice[]) {
      void send(notices)
    },
    send,
  }
}

/**
 * Stored before it is pushed, so a push carries the ids that clear it once read anywhere; a notice that fails to store
 * is still pushed, and the stored name is today's, so a recipient who later loses access never reads a newer one.
 */
export function storingNotifier(
  repository: Pick<ProductRepository, 'storeNotices'> & NamingRepository,
  push: { notify: (notices: readonly IdentifiedNotice[]) => void },
  clock = Date.now,
): Notifier {
  return {
    notify(notices) {
      void storeNamed(repository, notices, clock())
        .catch((error: unknown) => {
          reportServerFailure({ event: 'notice_store_failed', error }, 'warn')
          return []
        })
        .then((ids) => push.notify(notices.map((notice, index) => ({ ...notice, noticeIds: ids[index] }))))
    },
  }
}

/** Ids by recipient. */
async function storeNamed(repository: Pick<ProductRepository, 'storeNotices'> & NamingRepository, notices: readonly Notice[], now: number) {
  const subjects = await subjectNames(repository, notices)
  return repository.storeNotices(
    notices.map((notice, index) => ({ ...notice, subjectName: subjects[index] })),
    now,
  )
}

/**
 * For a one-off run (`scripts/frozenPickNotices.ts`): a notice that fails to store throws rather than being pushed, so
 * nobody hears of one that was not kept.
 */
export function storeThenPush(
  repository: Pick<ProductRepository, 'storeNotices'> & NamingRepository,
  push: { send: (notices: readonly IdentifiedNotice[]) => Promise<void> },
  clock = Date.now,
) {
  return async (notices: readonly Notice[]) => {
    const ids = await storeNamed(repository, notices, clock())
    await push.send(notices.map((notice, index) => ({ ...notice, noticeIds: ids[index] })))
    return ids.filter((byRecipient) => Object.keys(byRecipient).length).length
  }
}
