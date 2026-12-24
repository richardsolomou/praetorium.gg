import { Link } from '@tanstack/react-router'
import { LegalLinks, LegalPage, LegalSection, PrivacyEmail } from './LegalPage'

export function PrivacyPolicy() {
  return (
    <LegalPage title="Privacy policy" updated="24 December 2026">
      <LegalSection title="Scope">
        <p>
          Praetorium builds Warhammer 40,000 army lists and tracks battles between the players seated at them. This policy covers the
          service at praetorium.gg.
        </p>
        <p>
          An account is required to save rosters to the service or play battles. A roster you try without an account stays in browser
          storage on that device, shared by its tabs and surviving reloads. You can save it to your account or discard it.
        </p>
      </LegalSection>

      <LegalSection title="What we collect">
        <h3 className="text-sm tracking-label text-bone">Account data</h3>
        <p>
          Your display name, email address, optional profile image, and sign-in credentials. You can sign in with a password or with Apple,
          Google, Discord or GitHub; when you do, those providers share your name, email address and available profile image with us.
          Passwords are stored only as hashes. If you enable two-factor sign-in we store its secret and recovery codes.
        </p>
        <h3 className="text-sm tracking-label text-bone">Your content</h3>
        <p>
          Saved rosters — their name, tags, detachment and unit picks — battle records, including the players, armies, setup choices, scores
          and actions recorded during a game, friendships, the friends you lend a roster to, datasheets in your collection with their owned,
          built and painted model counts and photos, your wishlist, favourites, the combat simulator matchups you last ran, practice
          opponents you seat, the names of guest opponents in battles from before every seat needed an account, the finished public
          BattleBase games you import, with their armies and your opponents' BattleBase names, and the BattleBase account you link, the
          finished Best Coast Pairings tournament games you import, with both factions, the final scores and the dates but not your
          opponents' names, and the Best Coast Pairings account you link. A linked account puts you in your seat in any game imported with
          you in it, whoever imports it. An imported game is public, like any battle. BattleBase games appear in records and standings; Best
          Coast Pairings games appear in battle records and stay out of standings.
        </p>
        <h3 className="text-sm tracking-label text-bone">Technical data</h3>
        <p>
          Sessions record your IP address and browser user agent. Rate-limiting counters protect sign-in and other sensitive actions. A
          cookie remembers the order you sort your rosters in on that device. We note the last day your account opened the mobile app, so
          the site stops offering it to you.
        </p>
        <p>
          Discover shows aggregate opens, copies and imports from the last 14 days. A first-party cookie counts each signed-out browser once
          per list it opens, and a keyed hash of the network address counts a signed-out copy once per list; we never keep the address
          itself. For signed-in activity we use a keyed hash of your account ID, which we remove on account deletion. The records behind
          these counts stay in Praetorium.
        </p>
        <p>
          If you connect an AI assistant or another app over MCP, we store that app’s authorization, access grants and refresh tokens. You
          can revoke its access from your profile’s security settings.
        </p>
        <p>
          If you use an AI assistant in your browser, supported browsers can let it read game references and your saved rosters, collection,
          battles and groups through your signed-in session. You review and approve proposed changes on the page. Information returned to
          the assistant may be processed by its provider under that provider's privacy policy.
        </p>
        <p>
          If you allow notifications in the mobile app, we store that device's push token, its platform, and when it was last seen. Signing
          out or deleting your account removes it. You can turn notifications off in your device settings at any time.
        </p>
        <p>
          We keep the notifications we send you, such as a friend request or a new battle, so you can read them on the web and in the app:
          your 50 most recent, for up to 90 days. Each records who caused it, what it is about, when, and whether you have read it.
        </p>
        <p>
          If you get a calendar link, we store its secret address. Anyone with the address can read your league round deadlines and
          tournament dates, with their names. Replacing or turning off the link, or deleting your account, removes the old address.
        </p>
        <p>
          If you turn on notifications in a browser, we store the address your browser's push service gave it, the keys that encrypt
          notifications for it, and when it was last seen. Turning them off, signing out or deleting your account removes them.
        </p>
        <p>
          If you use Praetorium's bot on Discord, Discord sends us each command with your Discord profile, such as your name and avatar, and
          the server and channel you ran it in. We read only your Discord user ID and the server's ID, to limit how often one person or
          server can ask, and hold them in memory without storing them. We keep none of the rest, or what you looked up.
        </p>
        <h3 className="text-sm tracking-label text-bone">Usage data</h3>
        <p>
          We measure how the product is used through PostHog: pages visited, buttons used, actions such as creating a roster, errors, and
          session replays. Measurements include counts, durations and outcomes — never list contents, search text or the details of actions
          recorded during a battle. Replays show how pages are used, but form inputs are masked and account, security and administration
          screens are not recorded. Only signed-in visitors get an identified profile, which carries their account name and email address so
          we can see who ran into a problem and reach them about it.
        </p>
        <p>
          When an AI assistant uses Praetorium over MCP, we record which tool it called, the app and model it says it is, whether the call
          worked, how long it took and how many results it found, never what it asked for or what came back. A call that fails unexpectedly
          also sends where in our code it failed. Calls within one conversation are linked to each other. Connecting or disconnecting an
          assistant, and calls made with your sign-in, count towards your account’s profile, like your visits to the site.
        </p>
        <p>
          When a command runs in our Discord bot, we record which command it was, whether it was answered, how long it took and whether the
          bot was added to a server or an account, never who asked, where, or for what.
        </p>
        <p>
          Feedback you send, and our replies to it, are stored in PostHog with any email address you add, and the page and replay of the
          visit you sent it from. The conversation belongs to the browser you sent it from or, when you are signed in, to your account. A
          screenshot you attach is stored privately and only administrators can open it. When a list fails to import or needs review, its
          text is kept in PostHog's error tracking with your visit or, when you are signed in, your account, and emailed to our
          administrators, so we can fix the importer.
        </p>
      </LegalSection>

      <LegalSection title="How we use it">
        <LegalLinks>
          <li>To run accounts: authentication, optional two-factor sign-in, password reset.</li>
          <li>To deliver the product: showing your rosters, running battles, seating players, and sending the notifications you allow.</li>
          <li>To keep the service safe: rate limiting, abuse prevention, account administration.</li>
          <li>To improve it: seeing which features are used and fixing what breaks.</li>
        </LegalLinks>
      </LegalSection>

      <LegalSection title="Who can see your content">
        <LegalLinks>
          <li>Players seated in a battle see that battle's record, including its frozen copies of the armies played.</li>
          <li>
            Saved rosters start public unless you choose another default or access level. An unlisted roster can be read by anyone holding
            its link; a public roster is also listed on your profile and in public rosters, where any player can duplicate it into their own
            rosters. Private access requires ownership or a seat in the named battle where the roster was attached.
          </li>
          <li>Your name, profile picture and profile page are public.</li>
          <li>
            Your collection's datasheets, model counts, photos and wishlist are shown on your profile, and its photos on their datasheet
            pages. A photo another player reports is hidden from everyone but you until an administrator reviews it.
          </li>
          <li>
            Battles are public: anyone can watch past and live battles, including tournament battles. Spectators cannot change a battle.
          </li>
          <li>Battles may appear on the home page and in your profile's battle record.</li>
          <li>The leaderboard counts finished games. Games you play alone, or with a guest seat that has no account, do not count.</li>
          <li>
            Sealing a tournament roster makes a separate frozen copy. Before reveal, only its assigned allies who are accepted entrants can
            read it; organizer status grants no extra access. Reveal makes accepted sealed rosters readable to anyone who can open that
            tournament.
          </li>
        </LegalLinks>
        <p>
          Returning a saved roster to private revokes its shared link. It does not revoke copies already frozen in a battle or revealed
          tournament. We do not maintain a separate anonymous statistical archive of private games. The one table built from saved lists
          only translates unit setups into the current army data, with no account, list, game or count. Copies someone has already
          downloaded or captured cannot be recalled.
        </p>
      </LegalSection>

      <LegalSection title="Third parties">
        <p>We do not sell personal data or use it for advertising. Data leaves the service only to:</p>
        <LegalLinks>
          <li>Our hosting provider, to run the service.</li>
          <li>PostHog, for the usage measurement described above.</li>
          <li>PostHog, which also holds feedback conversations and sends our email.</li>
          <li>
            Cloudflare, which receives email sent to praetorium.gg addresses and passes your answers to a conversation's reply address to
            us.
          </li>
          <li>Apple, Google, Discord or GitHub, when you use one of them to sign in.</li>
          <li>Discord, which receives our bot's answer to each command you run there.</li>
          <li>BattleBase, which receives the BattleBase username you enter when you import your games from it.</li>
          <li>
            Best Coast Pairings, which receives the Best Coast Pairings user ID in the profile link you enter when you import your games
            from it.
          </li>
          <li>
            TypeSafe, which checks each collection photo and profile picture you upload for content that does not belong on the service.
          </li>
          <li>
            Expo, with Apple or Google, to deliver the notifications you allow. A notification carries its title, text, and the page it
            opens.
          </li>
          <li>
            Your browser's push service, such as Google, Mozilla, Apple or Microsoft, to deliver the browser notifications you allow. The
            notification is encrypted so only your browser can read it.
          </li>
        </LegalLinks>
      </LegalSection>

      <LegalSection title="Email">
        <p>
          We send account and security email (address verification and password resets) and tell you when we reply to your feedback. When
          you are signed in, that email can carry our reply and the message it answers, and you can answer by replying to it. There is no
          marketing email.
        </p>
      </LegalSection>

      <LegalSection title="Retention and deletion">
        <p>
          Deleting a saved roster removes the saved list, but keeps the frozen copies already used in battles or sealed in tournaments. Only
          a battle's creator can delete it; deletion removes its record and its contribution to public rankings. Deleting a tournament
          removes its entries and sealed rosters, while battles already played keep their own copies. Deleting a group removes its
          memberships and table; its battles stay. A group's table shows the results of battles its members chose the group for, to anyone
          for a public group and to members for a private one.
        </p>
        <p>
          You can permanently delete your account from your profile. This removes your profile, rosters, friendships, notifications,
          tournament entries, tournaments you organize, group memberships, groups you own and every battle you played, including shared
          battles. The table that translates saved unit setups into the current army data holds no account, list or game, so it is not
          deleted. Session records expire on their own; usage data is kept by our analytics provider under its retention settings. The{' '}
          <Link to="/delete-account" className="text-info hover:text-parchment">
            account deletion page
          </Link>{' '}
          gives the same path outside the installed application.
        </p>
      </LegalSection>

      <LegalSection title="Children">
        <p>
          Praetorium is not directed at children. Accounts require you to be at least 13 years old, and we will delete any account we learn
          belongs to someone younger.
        </p>
      </LegalSection>

      <LegalSection title="Security">
        <p>
          Traffic is encrypted in transit, passwords are stored as hashes, and administrative access is limited to operating the service. No
          transmission or storage is perfectly secure, so choose a strong password and keep your credentials private.
        </p>
      </LegalSection>

      <LegalSection title="Changes">
        <p>
          If this policy changes, the new version is posted on this page with an updated date. The terms of service at{' '}
          <Link to="/terms" className="text-info hover:text-parchment">
            /terms
          </Link>{' '}
          govern use of the service itself.
        </p>
      </LegalSection>

      <LegalSection title="Contact">
        <p>
          Questions, and requests for access, correction or deletion: <PrivacyEmail />.
        </p>
      </LegalSection>
    </LegalPage>
  )
}
