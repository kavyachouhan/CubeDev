import {
  LegalLink,
  LegalList,
  LegalPage,
  LegalSection,
  LegalText,
} from "@/components/legal/LegalPage";

/*
 * Keep this page in step with the code: convex/schema.ts (what is stored),
 * deleteUserAccount in convex/users.ts (what deletion removes), lib/session.ts
 * (cookies) and lib/offline/ (what stays on the device).
 */
export default function PrivacyPage() {
  return (
    <LegalPage
      title={
        <>
          Privacy <span className="text-blue">Policy</span>
        </>
      }
      lastUpdated="January 1, 2027"
    >
      <LegalSection title="Information We Collect">
        <LegalText>CubeDev collects the following information when you use it:</LegalText>
        <LegalList
          items={[
            <>
              <strong>Account information:</strong> When you sign in with the World Cube
              Association (WCA), we receive your name, email address, WCA ID, WCA user ID, country,
              gender and profile picture. If you do not have a WCA ID, we assign you a CubeDev ID. We
              also record when your account was created and when you last signed in.
            </>,
            <>
              <strong>Timer data:</strong> Your sessions and solves, including event, time,
              scramble, penalties, phase splits, timer mode, comments, tags and the date of each
              solve, together with statistics calculated from them.
            </>,
            <>
              <strong>Algorithm Trainer data:</strong> The algorithms you are learning, your answers
              and recall times, review schedule, daily activity, practice sessions, trainer settings
              and any custom algorithm sets you create.
            </>,
            <>
              <strong>Coach data:</strong> Your skill level, goals, practice schedule, training plans,
              progress history and journal entries. Journal entries can include your mood, notes and
              any photos or videos you choose to attach.
            </>,
            <>
              <strong>Competition simulations:</strong> The competition and events you select, your
              settings, results and progress.
            </>,
            <>
              <strong>Challenge rooms:</strong> Rooms you create or join, your solves, results,
              rankings and completion status.
            </>,
            <>
              <strong>Notifications:</strong> If you turn on push notifications, we store the address
              and keys your browser provides for delivery, your browser and device type, your reminder
              preferences and time zone, and a record of the notifications we send and whether you
              opened them. Announcements from CubeDev also appear in the app when push is off.
            </>,
            <>
              <strong>Preferences:</strong> Your theme, timer, accessibility and privacy settings.
            </>,
            <>
              <strong>Feedback:</strong> Your answers to feedback forms, the page you sent them from
              and your browser type. If you are signed in, feedback is linked to your account.
            </>,
            <>
              <strong>Contact messages:</strong> Your name, email address, subject and message, and
              your WCA ID if you provide it.
            </>,
            <>
              <strong>Technical data:</strong> Our servers use your IP address to limit excessive
              requests, and our hosting provider processes it to deliver the website.
            </>,
            <>
              <strong>Usage analytics:</strong> Page views, general device and browser information,
              and technical events such as whether offline changes synced successfully.
            </>,
          ]}
        />
        <LegalText>
          When you look up a WCA profile or use WCA Tools, we retrieve publicly available competition
          results. This can include information about WCA competitors who do not use CubeDev.
        </LegalText>
      </LegalSection>

      <LegalSection title="How We Use Your Information">
        <LegalList
          items={[
            "Provide the timer, statistics, Algorithm Trainer, Coach, competition simulations, challenge rooms and WCA Tools",
            "Calculate your statistics, review schedule, training plans and progress",
            "Sync your data between your devices",
            "Send the notifications and reminders you have turned on",
            "Respond to your messages and feedback",
            "Keep the service secure and prevent misuse",
            "Understand how CubeDev is used, fix problems and improve features, using aggregated data where possible",
          ]}
        />
        <LegalText>We do not sell your personal information or use it for advertising.</LegalText>
      </LegalSection>

      <LegalSection title="Information Visible to Others">
        <LegalText>
          Your CubeDev profile is public by default. It can include your name, WCA ID or CubeDev ID,
          country, gender, profile picture, the date you joined, solving statistics and activity, and
          your Coach goals and progress. Challenge room participants can see your name and results in that room.
        </LegalText>
        <LegalText>
          You can hide your profile and your challenge room statistics in{" "}
          <LegalLink href="/me">Settings</LegalLink>. Your results in active challenge rooms remain
          visible, and your profile on the WCA website is not affected. The text of your journal
          entries is not shown on your profile.
        </LegalText>
      </LegalSection>

      <LegalSection title="Services We Use">
        <LegalText>
          We share information with the following services only as needed to operate CubeDev. Each
          handles data under its own privacy policy and may process it in other countries.
        </LegalText>
        <LegalList
          items={[
            <>
              <strong>World Cube Association:</strong> sign-in, profile information and competition
              data.
            </>,
            <>
              <strong>Convex:</strong> our database and backend, where your account and CubeDev data
              are stored.
            </>,
            <>
              <strong>Vercel:</strong> website hosting and Vercel Analytics.
            </>,
            <>
              <strong>Appwrite:</strong> storage of photos and videos attached to Coach journal
              entries.
            </>,
            <>
              <strong>Email provider:</strong> delivery of contact form messages and our replies.
            </>,
            <>
              <strong>Browser push services:</strong> if you turn on notifications, they are
              delivered through the service your browser uses, such as those operated by Google,
              Mozilla, Apple or Microsoft.
            </>,
          ]}
        />
        <LegalText>
          Photos and videos attached to journal entries open through a direct link that does not
          require signing in. The links are not published, but anyone who has one can open the file.
          Please do not upload sensitive content.
        </LegalText>
        <LegalText>
          We may also disclose information with your consent, to comply with the law, to protect our
          rights or the safety of others, or as part of a transfer of the service to a new owner.
        </LegalText>
      </LegalSection>

      <LegalSection title="Cookies and Data on Your Device">
        <LegalText>
          We use only the cookies required for signing in. They cannot be read by scripts on the page.
        </LegalText>
        <LegalList
          items={[
            <>
              <strong>Session cookie:</strong> keeps you signed in for up to 7 days.
            </>,
            <>
              <strong>WCA access cookie:</strong> lets CubeDev request your WCA competition
              information for up to 2 hours after you sign in.
            </>,
            <>
              <strong>Sign-in cookies:</strong> protect the sign-in process and return you to the page
              you came from. They are removed once you have signed in.
            </>,
          ]}
        />
        <LegalText>
          CubeDev also stores data in your browser so that it loads quickly and works offline. This
          includes your basic account details, preferences, recent solves and sessions, practice
          data, and any changes that have not yet synced to your account.
        </LegalText>
        <LegalText>
          Signing out removes your solves, practice data and Coach data from the device, although some
          preferences may remain. If some changes have not synced, we ask
          whether to keep them for your next sign-in or delete them. On a shared device, choose to
          delete them. You can remove all stored data at any time by clearing this site&apos;s data in
          your browser.
        </LegalText>
        <LegalText>Vercel Analytics does not use cookies.</LegalText>
      </LegalSection>

      <LegalSection title="Data Retention and Account Deletion">
        <LegalText>
          We keep your information while your account is active. You can delete your account in{" "}
          <LegalLink href="/me">Settings</LegalLink>. When you do:
        </LegalText>
        <LegalList
          items={[
            <>
              <strong>Removed immediately:</strong> your name, email address, profile picture,
              preferences, timer sessions and solves. Your profile is hidden.
            </>,
            <>
              <strong>Retained:</strong> your WCA ID or CubeDev ID, WCA user ID, country and gender;
              calculated statistics; challenge room results, shown as &quot;Deleted User&quot;;
              Algorithm Trainer and Coach data, including journal entries and their photos and videos;
              competition simulations; notification records; and any feedback or messages you sent us.
            </>,
          ]}
        />
        <LegalText>
          To request removal of the retained information,{" "}
          <LegalLink href="/contact">contact us</LegalLink>. We may keep challenge room results without
          your identity so that other participants&apos; rankings remain correct, and information we
          are required to keep by law.
        </LegalText>
      </LegalSection>

      <LegalSection title="Your Rights and Choices">
        <LegalText>You can:</LegalText>
        <LegalList
          items={[
            "View and edit your solves, sessions, goals and journal entries in the app",
            "Export your timer sessions and solves in Settings",
            "Hide your profile and challenge room statistics in Settings",
            "Turn notifications off in Settings or in your browser",
            "Delete your account in Settings",
            "Contact us to access, correct or delete other information we hold about you, or to object to how we use it",
          ]}
        />
        <LegalText>
          Your name, country, gender and profile picture come from the WCA. To correct them, update
          your WCA profile and sign in to CubeDev again. Depending on where you live, you may have
          additional rights under local law.
        </LegalText>
      </LegalSection>

      <LegalSection title="Data Security">
        <LegalText>
          We protect your information with encrypted connections, sign-in through the WCA, and access
          checks on account data. CubeDev never receives your WCA password. No online service is
          completely secure, and we cannot guarantee absolute security.
        </LegalText>
      </LegalSection>

      <LegalSection title="Children">
        <LegalText>
          CubeDev is intended for people aged 13 or older. Anyone younger may use it only with the
          consent of a parent or guardian. If you believe a child has provided information without
          consent, contact us and we will remove it.
        </LegalText>
      </LegalSection>

      <LegalSection title="Changes to This Policy">
        <LegalText>
          We may update this policy as CubeDev changes. We will post the new version on this page and
          update the date above.
        </LegalText>
      </LegalSection>

      <LegalSection title="Contact Us">
        <LegalText>
          For questions or requests about your privacy, use{" "}
          <LegalLink href="/contact">our contact page</LegalLink>.
        </LegalText>
      </LegalSection>
    </LegalPage>
  );
}
