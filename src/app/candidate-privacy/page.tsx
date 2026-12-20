import type { Metadata } from "next";
import { LegalPage, Sec, Ul } from "@/components/legal/LegalPage";
import { LEGAL_ENTITY, SUBPROCESSORS } from "@/lib/legal";

export const metadata: Metadata = { title: "Candidate privacy notice | SpecRank", description: "What a SpecRank assessment collects about you, why, who sees it and how to exercise your rights." };

export default function CandidatePrivacy() {
  return (
    <LegalPage title="Candidate privacy notice" intro="You were invited to take an assessment run on SpecRank by a company that is considering you for a role. This page explains what the assessment collects, who sees it and what your choices are.">
      <Sec title="Who is responsible for your data">
        <p>The company that invited you decides why and how your results are used, so it is the <strong>controller</strong> of your data. {LEGAL_ENTITY} provides the platform and processes the data on that company's behalf, under its instructions. For access, correction, deletion or any question about how your results are used in the hiring decision, contact the company that invited you. You can also reach us and we will pass your request on.</p>
      </Sec>
      <Sec title="What the assessment collects">
        <Ul items={[
          <><strong>Your name and email</strong>, as entered by the company when it created your invitation.</>,
          <><strong>Your work:</strong> everything you type, the prompts you send to the AI helpers, the code and answers you submit, test results and your scores.</>,
          <><strong>Activity signals:</strong> copy and paste events, switches away from the assessment tab, typing speed and full-screen exits. These show how you worked; they are not your clipboard contents outside the assessment.</>,
          <><strong>For recorded assessments only:</strong> video and audio from your camera and microphone, a recording of your entire screen, a baseline photo taken in the lobby, and snapshots of any moment automated checks flagged. The lobby tells you whether your assessment is recorded before you agree to anything.</>,
          <><strong>Basic technical data</strong> such as your browser and IP address, in the hosting providers' logs.</>,
        ]} />
      </Sec>
      <Sec title="How automated checks work">
        <p>On recorded assessments, software looks at webcam frames to detect whether a person or a phone is visible and whether you are facing the screen. It does not identify who you are, compare your face to anything, or analyse your voice. Frames that look unusual may be sent to an AI model for a second look, and a short note and snapshot are saved if it confirms a problem. <strong>These flags only move an attempt into human review and adjust a score; they do not reject anyone automatically.</strong> The hiring team makes the decision. AI models also play the junior engineer you work with and help grade your answers.</p>
      </Sec>
      <Sec title="Why this data is used">
        <p>Only to assess your performance on this assessment and to protect its integrity, and to run, secure and fix the service. It is not sold, used for advertising, or used to train AI models by us. Your prompts and code are sent to the AI providers listed below to produce responses and grades.</p>
      </Sec>
      <Sec title="Who sees it">
        <p>The hiring team at the company that invited you can see your results, answers and any recordings or snapshots. Recordings are stored in a private location and are only reachable through the company's signed-in account. {LEGAL_ENTITY} staff access data only to operate or support the service. Service providers that process data for us:</p>
        <Ul items={SUBPROCESSORS.map((s) => <><strong>{s.name}</strong>: {s.purpose}.</>)} />
        <p>Your browser also loads a face-tracking component from a public content delivery network during recorded assessments. Providers may process data in the United States and other countries.</p>
      </Sec>
      <Sec title="How long it is kept">
        <p>The company chooses. It can delete your attempt, including recordings, at any time. Closing a job opening deletes every attempt linked to it, and a company can set recordings to be removed automatically after a number of days while scores are kept. Ask the company how long it keeps results for. {LEGAL_ENTITY} separately keeps a minimal billing record (the company, the date and an internal reference, with no personal details about you) so it can invoice the company.</p>
      </Sec>
      <Sec title="Your choices and rights">
        <Ul items={[
          <>You do not have to take a recorded assessment. If you are uncomfortable or need an adjustment (for a disability, for example), contact the hiring team <strong>before you begin</strong> and ask for an alternative.</>,
          <>Depending on where you live, you may have the right to access, correct or delete your data, to object to or restrict its use, to withdraw consent, and to complain to your data protection authority. Contact the company that invited you, or us, and we will help you reach the right place.</>,
          <>Consent is given by ticking the box in the lobby. If you withdraw it, the recorded attempt cannot continue.</>,
        ]} />
      </Sec>
      <Sec title="Security">
        <p>Data is encrypted in transit, recordings are held in private storage, and access is limited to the invited company's signed-in users. No system is perfectly secure; if there is a breach affecting your data we will tell the company so that it can meet its obligations to you.</p>
      </Sec>
    </LegalPage>
  );
}
