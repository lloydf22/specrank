import type { Metadata } from "next";
import { LegalPage, Sec, Ul } from "@/components/legal/LegalPage";
import { LEGAL_ENTITY, SUBPROCESSORS } from "@/lib/legal";
import Link from "next/link";

export const metadata: Metadata = { title: "Privacy policy | SpecRank", description: "How SpecRank handles data about visitors, company users and candidates." };

export default function Privacy() {
  return (
    <LegalPage title="Privacy policy" intro={`This policy describes how ${LEGAL_ENTITY} ("we") handles personal data. It covers three groups: visitors to this website, people at companies who use SpecRank, and candidates who take an assessment.`}>
      <Sec title="Candidates">
        <p>When a company invites a candidate, the company is the controller of that candidate's data and we act as its processor. What is collected, how automated checks work, and a candidate's rights are explained on the <Link href="/candidate-privacy" className="text-primary hover:underline">candidate privacy notice</Link>. We use candidate data only to provide the service to the company that invited them.</p>
      </Sec>
      <Sec title="Visitors and demo requests">
        <p>If you fill in the demo request form we store your name, work email, company, optional role, hiring volume and message so we can reply. To limit abuse we keep a one-way hash of your IP address for rate limiting, not the address itself. We do not run advertising trackers on this site.</p>
      </Sec>
      <Sec title="Company users">
        <p>Company users sign in through our authentication provider, which gives us your name, email and organisation. We store the assessments, openings, invitations, settings and usage you create, and the reports generated from candidate results.</p>
      </Sec>
      <Sec title="How we use data">
        <Ul items={[
          "To provide, secure, support and improve the service.",
          "To answer demo and support requests.",
          "To enforce our terms and prevent abuse.",
          "We do not sell personal data, use it for third-party advertising, or train AI models on it. Content is sent to AI providers only to produce the responses and grades the service offers.",
        ]} />
      </Sec>
      <Sec title="Service providers">
        <Ul items={SUBPROCESSORS.map((s) => <><strong>{s.name}</strong>: {s.purpose}.</>)} />
        <p>These providers process data on our behalf. Data may be processed in the United States and other countries; where required we rely on appropriate transfer safeguards.</p>
      </Sec>
      <Sec title="Retention and deletion">
        <p>Customers control candidate data retention: single attempts can be deleted at any time, closing an opening deletes its attempts, and recordings can be set to expire automatically. We keep a minimal usage record for billing (the company, the date and an internal reference for each interview begun, with no candidate details), which is not deleted with the attempt. Demo requests are kept as long as needed to follow up. Backups and logs are removed on the providers' normal schedules.</p>
      </Sec>
      <Sec title="Your rights">
        <p>Depending on your location you may have rights to access, correct, delete, export or restrict your data and to object to its use. Candidates should first contact the company that invited them. Anyone can contact us and we will help or point you to the right party. You may also complain to your local data protection authority.</p>
      </Sec>
      <Sec title="Security">
        <p>We use encrypted connections, private storage for recordings, tenant isolation between customers, encrypted storage of any customer-supplied API keys, and sandboxed execution of untrusted code. No service is completely secure, and we will notify affected customers of a breach as the law requires.</p>
      </Sec>
      <Sec title="Cookies">
        <p>We use only the cookies needed to keep company users signed in. There are no advertising or analytics cookies on the public site.</p>
      </Sec>
      <Sec title="Changes">
        <p>We will update this page when our practices change and revise the date at the top. Material changes affecting customers will also be sent to them.</p>
      </Sec>
    </LegalPage>
  );
}
