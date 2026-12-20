import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage, Sec, Ul } from "@/components/legal/LegalPage";
import { LEGAL_ENTITY } from "@/lib/legal";

export const metadata: Metadata = { title: "Terms of service | SpecRank", description: "The terms under which companies use SpecRank." };

export default function Terms() {
  return (
    <LegalPage title="Terms of service" intro={`These terms govern use of SpecRank by companies and their users. By creating an account or using the service you agree to them on behalf of your company. If you have signed an order form with ${LEGAL_ENTITY}, the order form controls where it differs.`}>
      <Sec title="The service">
        <p>SpecRank is a technical-screening platform: you build assessments, invite candidates by link, and review ranked reports. It is provided in early access and may change. Features such as AI-drafted questions, automated proctoring flags and scoring are tools to support your judgment, not decisions.</p>
      </Sec>
      <Sec title="Accounts and approval">
        <p>New company accounts may need our approval before they can create assessments or invite candidates, and we may decline or revoke access. You are responsible for activity under your account and for keeping credentials secure.</p>
      </Sec>
      <Sec title="Your responsibilities">
        <Ul items={[
          "You decide how results are used in hiring. Do not treat a score or a flag as the only basis for rejecting someone; a person should review it.",
          "You are responsible for lawful use with your candidates, including giving them required notices, obtaining consent where the law requires it, offering reasonable alternatives or accommodations, and complying with employment, privacy, biometric and automated-decision laws that apply to you. Some places regulate automated hiring tools or require notice or audits.",
          "Direct candidates to the candidate privacy notice and make sure the information you give them is accurate.",
          "You are the controller of candidate data and we process it for you. A data processing agreement is available on request.",
          "Do not misuse the service: no attacking or probing it, bypassing limits, running unrelated workloads in the sandbox, reselling access, or using it to discriminate unlawfully.",
        ]} />
      </Sec>
      <Sec title="Candidate data">
        <p>You can delete any attempt, including recordings, at any time, and closing an opening deletes all its attempts. You are responsible for deleting data you no longer need. We handle personal data as described in our <Link href="/privacy" className="text-primary hover:underline">privacy policy</Link>.</p>
      </Sec>
      <Sec title="Fees">
        <p>Fees are per interview a candidate begins, as agreed with you in writing. AI and code-execution costs are included unless your order form says otherwise. Unused invitations are not charged. Pilot interviews may be provided free of charge.</p>
      </Sec>
      <Sec title="Content and ownership">
        <p>You keep your content and your candidates' results. You give us the right to process them to provide the service. We keep all rights in the platform, including question mechanics, scoring and software. Aggregated, non-identifying usage statistics may be used to run and improve the service.</p>
      </Sec>
      <Sec title="Confidentiality and integrity of assessments">
        <p>Hidden tests, grading criteria and the internals of the service are confidential. You agree not to extract or publish them or to let candidates see them.</p>
      </Sec>
      <Sec title="No guarantees about accuracy">
        <p>We have not published validation studies showing that scores predict job performance. Automated proctoring can produce false positives and miss real violations. We recommend piloting the service against engineers you already know and keeping a person in the loop. The service is provided "as is" and "as available" without warranties of any kind, to the extent the law allows.</p>
      </Sec>
      <Sec title="Liability">
        <p>To the extent the law allows, we are not liable for indirect or consequential losses, lost profits or hiring outcomes, and our total liability for any claim is limited to the fees you paid us in the twelve months before the claim (or a nominal amount if you paid nothing). Nothing here limits liability that cannot lawfully be limited.</p>
      </Sec>
      <Sec title="Suspension and ending">
        <p>You may stop using the service at any time and ask us to delete your data. We may suspend or end access for breach of these terms, abuse, non-payment or legal reasons. On ending, we will delete your data on request, subject to what we must keep by law.</p>
      </Sec>
      <Sec title="Changes, law and disputes">
        <p>We may update these terms and will notify customers of material changes. Governing law and where disputes are heard are set out in your order form; if there is none, they are those of the place where {LEGAL_ENTITY} is established.</p>
      </Sec>
    </LegalPage>
  );
}
