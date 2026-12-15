import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Privacy Policy — BakuEstate-AI",
  description:
    "Privacy Policy and Data Usage Guidelines for BakuEstate-AI Real Estate Media & Analytics Platform.",
};

export default function PrivacyPolicyPage() {
  return (
    <main className="min-h-screen bg-obsidian-950 text-slate-200 px-6 py-12">
      <div className="mx-auto max-w-3xl space-y-6 rounded-2xl border border-slate-800 bg-obsidian-900/90 p-8 shadow-xl">
        <header className="space-y-2 border-b border-slate-800 pb-4">
          <p className="text-xs font-semibold uppercase tracking-widest text-gold-400">
            BakuEstate-AI
          </p>
          <h1 className="text-2xl font-bold text-slate-50">
            Privacy Policy (Məxfilik Siyasəti)
          </h1>
          <p className="text-xs text-slate-400">
            Last updated: December 16, 2026
          </p>
        </header>

        <section className="space-y-2 text-sm leading-relaxed text-slate-300">
          <h2 className="text-base font-semibold text-slate-100">
            1. Overview
          </h2>
          <p>
            BakuEstate-AI is an internal real estate media production, analytics,
            and customer relationship management (CRM) platform operated for
            authorized agency accounts.
          </p>
        </section>

        <section className="space-y-2 text-sm leading-relaxed text-slate-300">
          <h2 className="text-base font-semibold text-slate-100">
            2. Information Collected via Social APIs
          </h2>
          <p>
            When authorized by an account administrator via Meta (Instagram
            Graph API) or TikTok API, BakuEstate-AI accesses only the data
            needed to manage and measure published property videos:
          </p>
          <ul className="list-disc pl-5 space-y-1 text-slate-300">
            <li>Public account profile metadata (username, follower count).</li>
            <li>
              Media insights for agency-owned posts (views, likes, comments,
              shares, saves, reach, and average watch duration).
            </li>
            <li>
              Comment threads on agency-owned posts solely to detect buyer
              inquiries and respond to prospective real estate clients.
            </li>
          </ul>
        </section>

        <section className="space-y-2 text-sm leading-relaxed text-slate-300">
          <h2 className="text-base font-semibold text-slate-100">
            3. Data Storage &amp; Security
          </h2>
          <p>
            Access tokens and analytics records are stored securely in encrypted
            database storage with strict role-based access control. We do not
            sell, rent, or share any Meta or TikTok platform data with third
            parties.
          </p>
        </section>

        <section className="space-y-2 text-sm leading-relaxed text-slate-300">
          <h2 className="text-base font-semibold text-slate-100">
            4. Data Deletion &amp; Contact
          </h2>
          <p>
            Account owners may revoke API access at any time from their Meta or
            TikTok security settings, or request deletion of stored analytics
            and token records by contacting the BakuEstate-AI administrator at{" "}
            <span className="font-mono text-gold-300">
              +994 99 101 41 59
            </span>
            .
          </p>
        </section>
      </div>
    </main>
  );
}
