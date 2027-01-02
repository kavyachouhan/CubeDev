import {
  LegalLink,
  LegalList,
  LegalPage,
  LegalSection,
  LegalText,
} from "@/components/legal/LegalPage";

export default function TermsPage() {
  return (
    <LegalPage
      title={
        <>
          Terms of <span className="text-blue">Service</span>
        </>
      }
      lastUpdated="January 1, 2027"
    >
      <LegalSection title="Acceptance of Terms">
        <LegalText>
          By using CubeDev, including the website and the installed app, you agree to these terms. If
          you do not agree, please do not use the service.
        </LegalText>
        <LegalText>
          We may update these terms. We will post the new version on this page and update the date
          above. Continued use of CubeDev means you accept the updated terms.
        </LegalText>
      </LegalSection>

      <LegalSection title="The Service">
        <LegalText>
          CubeDev provides speedcubing tools, including a timer, statistics, Algorithm Trainer, Coach,
          competition simulations, challenge rooms, cuber profiles and WCA Tools.
        </LegalText>
        <LegalText>
          Competition results, rankings and profiles come from World Cube Association (WCA) data. They
          may be delayed or incomplete, and the WCA website remains the official source. Results from
          CubeDev, including competition simulations, are not official WCA results.
        </LegalText>
        <LegalText>
          Training plans, goals and recommendations are generated automatically from your data. They
          are for guidance only and do not guarantee any result.
        </LegalText>
      </LegalSection>

      <LegalSection title="Eligibility and Accounts">
        <LegalList
          items={[
            "You need a WCA account to sign in. A WCA ID is not required. Some tools can be used without signing in",
            "You must be at least 13 years old or have the consent of a parent or guardian",
            "You must provide accurate information",
            "You are responsible for keeping your WCA account secure and for activity on your CubeDev account",
            "Sign out when you finish using CubeDev on a shared device",
          ]}
        />
      </LegalSection>

      <LegalSection title="Acceptable Use">
        <LegalText>You agree to use CubeDev lawfully. You may not:</LegalText>
        <LegalList
          items={[
            "Submit false solve times or manipulate results",
            "Harass, abuse or harm other users",
            "Upload malicious, unlawful, explicit or abusive content",
            "Upload content that infringes the rights or privacy of others",
            "Attempt to access other accounts or disrupt the service",
            "Create multiple accounts to avoid restrictions",
            "Use bots or automated tools without permission",
            "Reverse engineer the service or attempt to extract its source code, except where the law allows it",
          ]}
        />
      </LegalSection>

      <LegalSection title="Your Content and Fair Play">
        <LegalText>
          You own the content you add to CubeDev, including solves, comments, journal entries, photos,
          videos and custom algorithm sets. You give us permission to store, process and display it as
          needed to provide and improve the service.
        </LegalText>
        <LegalText>
          You are responsible for what you upload and must have the right to share it, including the
          consent of anyone who appears in your photos or videos.
        </LegalText>
        <LegalText>
          CubeDev relies on trust within the speedcubing community. Submitting false times or cheating
          in challenge rooms may lead to suspension or a permanent ban.
        </LegalText>
      </LegalSection>

      <LegalSection title="Offline Use and Your Data">
        <LegalText>
          Some features work without an internet connection. Changes you make offline are stored only
          on your device until they sync to your account. They can be lost if you clear your browser
          data, if your browser removes stored data, or if the device is lost or damaged.
        </LegalText>
        <LegalText>
          Algorithm practice must sync within 7 days to count towards your review schedule. Solves made
          offline are normally saved with their original date, but solves older than 30 days when they
          sync are saved with the date they synced.
        </LegalText>
        <LegalText>
          You can export your timer sessions and solves in <LegalLink href="/me">Settings</LegalLink>,
          and we recommend doing so regularly.
        </LegalText>
      </LegalSection>

      <LegalSection title="Notifications">
        <LegalText>
          Push notifications are optional and are sent only if you turn them on. Delivery is not
          guaranteed. You can turn them off at any time in Settings or in your browser.
          Announcements about CubeDev may also appear inside the app.
        </LegalText>
      </LegalSection>

      <LegalSection title="Service Availability">
        <LegalText>CubeDev is in beta and is provided without a guarantee of availability:</LegalText>
        <LegalList
          items={[
            "The service may be unavailable during maintenance or because of technical problems",
            "Features may be added, changed or removed",
            "Some features depend on third-party services that we do not control",
          ]}
        />
      </LegalSection>

      <LegalSection title="Privacy">
        <LegalText>
          Our <LegalLink href="/privacy">Privacy Policy</LegalLink> explains what we collect, the
          services we use, what other people can see and what happens when you delete your account.
        </LegalText>
      </LegalSection>

      <LegalSection title="Third-Party Services and Trademarks">
        <LegalText>
          CubeDev uses third-party services, including the World Cube Association for sign-in. Their
          own terms apply to your use of them. Third-party names and trademarks belong to their owners,
          and their use does not imply endorsement of CubeDev.
        </LegalText>
      </LegalSection>

      <LegalSection title="Limitation of Liability">
        <LegalText>
          CubeDev is provided &quot;as is&quot;, without warranties of any kind. To the maximum extent
          permitted by law:
        </LegalText>
        <LegalList
          items={[
            "We are not liable for damages arising from your use of the service",
            "We are not responsible for content added by users or for loss of data",
            "We are not liable for downtime, technical problems or inaccurate competition data",
            "Our total liability is limited to the amount you paid to use the service",
          ]}
        />
      </LegalSection>

      <LegalSection title="Account Termination">
        <LegalText>
          <strong>By you:</strong> You may stop using CubeDev or delete your account in Settings at any
          time. Export any data you want to keep first, because deleted timer data cannot be recovered.
          Some information is kept after deletion, as described in the{" "}
          <LegalLink href="/privacy">Privacy Policy</LegalLink>.
        </LegalText>
        <LegalText>
          <strong>By us:</strong> We may suspend or close accounts that violate these terms, or
          discontinue the service with reasonable notice.
        </LegalText>
      </LegalSection>

      <LegalSection title="Governing Law">
        <LegalText>
          These terms are governed by applicable laws. Any disputes will be resolved through
          appropriate legal channels. If any part of these terms is found unenforceable, the remaining
          parts stay in effect.
        </LegalText>
      </LegalSection>

      <LegalSection title="Contact Information">
        <LegalText>
          If you have questions about these terms, please{" "}
          <LegalLink href="/contact">contact us</LegalLink>.
        </LegalText>
      </LegalSection>
    </LegalPage>
  );
}
