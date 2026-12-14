import type { ReactNode } from "react";
import { Link } from "react-router";
import { site } from "../data/site.ts";

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-10">
      <h2 className="text-2xl font-extrabold tracking-tight">{title}</h2>
      <div className="mt-3 space-y-3 text-lg text-ink-soft">{children}</div>
    </section>
  );
}

/*
  Plain-language privacy page. It describes only what the site actually does today, so it must be
  updated in the same change as any feature that collects new information (for example child profiles).
*/
export default function Privacy() {
  return (
    <article className="mx-auto max-w-3xl px-5 py-16">
      <h1 className="text-4xl font-extrabold tracking-tight">Privacy</h1>
      <p className="mt-3 text-ink-soft">Last updated: {site.privacyUpdated}</p>
      <p className="mt-6 text-lg text-ink-soft">
        This page explains what personal information {site.name} collects today, why, and who can see it. We keep it short
        and update it whenever what we collect changes.
      </p>

      <Section title="Who runs the site">
        <p>
          {site.name} is run by {site.operator}. You can reach us about anything on this page at{" "}
          <a href={`mailto:${site.privacyEmail}`} className="font-bold underline underline-offset-4">
            {site.privacyEmail}
          </a>
          .
        </p>
      </Section>

      <Section title="What we collect today">
        <ul className="list-disc space-y-2 pl-6">
          <li>
            <strong className="text-ink">If you create an account:</strong> your email address and a password. We never see
            your password; it is handled by Google's Firebase Authentication. If you sign in with Google, we receive the
            name and email address Google shares.
          </li>
          <li>
            <strong className="text-ink">Your organization:</strong> its name and the kind of care you provide (children,
            older adults, or adults with disabilities), which you give us when you register it. We also record that you
            are its owner, which tools are turned on for it, and when it was created.
          </li>
          <li>
            <strong className="text-ink">The people you care for, if you add them:</strong> each person's first and last
            name and date of birth, and one contact for them: the contact's first and last name, phone number and,
            optionally, email address. You decide what to enter, so please only add people you are allowed to record
            this for, and do not put health or other sensitive details in the name fields. When you archive a person
            they are hidden, not deleted; the record stays in your organization until we delete it for you on request.
          </li>
          <li>
            <strong className="text-ink">Shared tablets, if you pair any:</strong> a tablet gets a random anonymous
            identity (no name, email or password), a name you give it, and the date it was paired. It can see only each
            person's first name and the first letter of their last name, never birth dates or contacts. You can remove
            a tablet at any time and it loses access immediately.
          </li>
          <li>
            <strong className="text-ink">Check-ins, if you use them:</strong> each time someone is checked in or out,
            we store who it was, whether it was in or out, which tablet (or which signed-in person) recorded it, and the
            time, both as the server saw it and as the device's own clock read. Check-ins are never edited or deleted
            from the app.
          </li>
          <li>
            <strong className="text-ink">Daily log entries, if you use them:</strong> for each entry we store which
            person it is about, the kind (meal, nap, mood, activity, health, incident or note), how it went (positive,
            neutral or worth watching), the minutes for a nap, the short text you reviewed and saved, whether it was
            typed or dictated, when it happened, who saved it and when. Entries are never edited; only the owner can
            delete one. When you press "Interpret", the note you typed is sent to our own server, which checks the names
            against your organization's list of people, sends back suggested entries and forgets the note: it is not
            saved and not written to our logs. Nothing is saved until you check the suggestions and press Save.
          </li>
          <li>
            <strong className="text-ink">Dictation, if you use it:</strong> the Dictate button uses your browser's own
            speech service to turn your voice into text. In most browsers (Chrome, Edge, Safari) your voice is sent to the
            browser maker's servers (Google or Apple) to do that, under their privacy terms, not ours. We never receive
            or store your voice, only the resulting text, which goes into the note box like typed text. We ask before
            your first use in each browser session, and you can type instead at any time.
          </li>
          <li>
            <strong className="text-ink">Patterns, if you open them:</strong> our server reads your organization's recent
            check-ins and log entries (not the free text of the entries) and works out whether anyone's notes, naps or
            attendance changed, then sends the result to your screen. It does not store the result. It describes
            changes in numbers and never says what a change means.
          </li>
          <li>
            <strong className="text-ink">Your text-size choice,</strong> saved in your own browser only.
          </li>
        </ul>
        <p>
          <strong className="text-ink">Early access:</strong> the early access form on this site is not connected yet. It
          does not send or save anything you type.
        </p>
        <p>
          <strong className="text-ink">Children and other people you care for:</strong> {site.name} collects only what
          is listed above, and only what you choose to enter. It does not collect medical records or photos. Daily log
          entries are free text that you choose to write: please keep them to what the log needs, and do not put
          diagnoses or other sensitive details in them. Before we collect anything else, we will update this page and say exactly what we collect.
        </p>
      </Section>

      <Section title="Why we use it">
        <p>
          To run your account, keep you signed in, and keep it secure. We do not sell your information, and we do not use
          advertising trackers.
        </p>
      </Section>

      <Section title="Who can see it">
        <p>
          Through the app, only you can read your account details, your organization's details and the people you add
          (with their contacts). Only the organization's owner can add, change or archive them. Adding other staff to
          an organization is not built yet; when it is, we will update this page to say who they can see. The people who
          run {site.name} can reach the database through Google's administration tools.
        </p>
      </Section>

      <Section title="Cookies and browser storage">
        <p>
          We do not use advertising or analytics cookies. Your browser stores a sign-in token so you stay signed in (signing
          out removes it) and your text-size setting.
        </p>
      </Section>

      <Section title="Your choices">
        <p>
          To see, correct or delete your information, email us at the address above. Today, deleting an account is done by us
          on request.
        </p>
      </Section>

      <Section title="Children">
        <p>{site.name} is for adults who work in care settings. It is not meant for children to use.</p>
      </Section>

      <Section title="Changes">
        <p>When this changes, we will update this page and its date.</p>
      </Section>

      <p className="mt-12">
        <Link to="/" className="font-bold underline underline-offset-4">
          Back to the home page
        </Link>
      </p>
    </article>
  );
}
