"use client";

import { FormEvent, useState } from "react";

type Candidate = {
  rank: number;
  name: string;
  headline: string;
  linkedinUrl: string;
  location: string;
  matchScore: number;
  matchReason: string;
  skills: string[];
};

type SearchResponse = {
  roleTitle: string;
  extractedSkills: string[];
  candidates: Candidate[];
};

const initialForm = {
  jd: "",
  notes: "",
  skills: "",
  location: ""
};

export default function HomePage() {
  const [form, setForm] = useState(initialForm);
  const [results, setResults] = useState<SearchResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [stage, setStage] = useState<"searching" | "ranking">("searching");

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setStage("searching");

    try {
      const stageTimer = window.setTimeout(() => setStage("ranking"), 1600);
      const response = await fetch("/api/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form)
      });

      window.clearTimeout(stageTimer);

      const data = (await response.json()) as SearchResponse | { error: string };
      if (!response.ok || "error" in data) {
        throw new Error("error" in data ? data.error : "Search failed.");
      }

      setResults(data);
    } catch (error) {
      window.alert(error instanceof Error ? error.message : "Something went wrong.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="min-h-screen bg-[radial-gradient(circle_at_top,_rgba(59,130,246,0.08),_transparent_35%),linear-gradient(to_bottom,_#f8fafc,_#eef2ff)] px-4 py-10">
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-6">
        <section className="rounded-[32px] border border-slate-200 bg-white/90 p-8 shadow-[0_24px_80px_-48px_rgba(15,23,42,0.45)] backdrop-blur">
          <div className="mb-8 flex flex-col gap-3">
            <p className="text-sm font-medium uppercase tracking-[0.24em] text-sky-700">
              Cygnify Sourcing Agent
            </p>
            <h1 className="text-4xl font-semibold tracking-tight text-slate-950">
              Source stronger LinkedIn candidates in one pass.
            </h1>
            <p className="max-w-2xl text-sm leading-6 text-slate-600">
              Paste the role context, let Groq structure the search, and use Exa to surface the
              best-matching profiles with ranked reasoning.
            </p>
          </div>

          {!results ? (
            <form className="flex flex-col gap-5" onSubmit={handleSubmit}>
              <label className="flex flex-col gap-2 text-sm font-medium text-slate-700">
                Paste Job Description
                <textarea
                  required
                  rows={8}
                  value={form.jd}
                  onChange={(event) => setForm((current) => ({ ...current, jd: event.target.value }))}
                  className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-sky-400 focus:bg-white"
                  placeholder="Paste the full job description here..."
                />
              </label>

              <label className="flex flex-col gap-2 text-sm font-medium text-slate-700">
                Call Notes / Hiring Manager Preferences
                <textarea
                  rows={4}
                  value={form.notes}
                  onChange={(event) =>
                    setForm((current) => ({ ...current, notes: event.target.value }))
                  }
                  className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-sky-400 focus:bg-white"
                  placeholder="Add context, preferences, or any must-avoid notes..."
                />
              </label>

              <div className="grid gap-5 md:grid-cols-2">
                <label className="flex flex-col gap-2 text-sm font-medium text-slate-700">
                  Key Skills
                  <input
                    required
                    value={form.skills}
                    onChange={(event) =>
                      setForm((current) => ({ ...current, skills: event.target.value }))
                    }
                    className="h-12 rounded-2xl border border-slate-200 bg-slate-50 px-4 text-sm text-slate-900 outline-none transition focus:border-sky-400 focus:bg-white"
                    placeholder="e.g. React, Python, system design, leadership"
                  />
                </label>

                <label className="flex flex-col gap-2 text-sm font-medium text-slate-700">
                  Location Preference
                  <input
                    value={form.location}
                    onChange={(event) =>
                      setForm((current) => ({ ...current, location: event.target.value }))
                    }
                    className="h-12 rounded-2xl border border-slate-200 bg-slate-50 px-4 text-sm text-slate-900 outline-none transition focus:border-sky-400 focus:bg-white"
                    placeholder="e.g. Singapore, Remote"
                  />
                </label>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="inline-flex h-12 items-center justify-center gap-3 rounded-2xl bg-slate-950 px-5 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-400"
              >
                {loading ? (
                  <>
                    <span className="size-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                    Find Candidates
                  </>
                ) : (
                  "Find Candidates"
                )}
              </button>

              {loading ? (
                <div className="flex flex-col gap-4 pt-2">
                  <p className="text-sm font-medium text-slate-500">
                    {stage === "searching" ? "Searching with Exa..." : "Ranking with AI..."}
                  </p>
                  {[1, 2, 3].map((item) => (
                    <div
                      key={item}
                      className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm"
                    >
                      <div className="mb-4 h-5 w-32 animate-pulse rounded-full bg-slate-200" />
                      <div className="mb-3 h-4 w-3/4 animate-pulse rounded-full bg-slate-200" />
                      <div className="h-4 w-full animate-pulse rounded-full bg-slate-200" />
                    </div>
                  ))}
                </div>
              ) : null}
            </form>
          ) : (
            <div className="flex flex-col gap-6">
              <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
                <div className="flex flex-col gap-3">
                  <button
                    type="button"
                    onClick={() => setResults(null)}
                    className="w-fit text-sm font-medium text-sky-700 transition hover:text-sky-900"
                  >
                    ← Search Again
                  </button>
                  <div className="flex flex-col gap-3">
                    <h2 className="text-3xl font-semibold tracking-tight text-slate-950">
                      {results.roleTitle}
                    </h2>
                    <div className="flex flex-wrap gap-2">
                      {results.extractedSkills.map((skill) => (
                        <span
                          key={skill}
                          className="rounded-full bg-sky-100 px-3 py-1 text-xs font-semibold text-sky-800"
                        >
                          {skill}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
                <p className="text-sm text-slate-500">
                  {results.candidates.length} ranked candidate
                  {results.candidates.length === 1 ? "" : "s"}
                </p>
              </div>

              <div className="flex flex-col gap-4">
                {results.candidates.map((candidate) => {
                  const scoreTone =
                    candidate.matchScore >= 80
                      ? "bg-emerald-100 text-emerald-700"
                      : candidate.matchScore >= 60
                        ? "bg-amber-100 text-amber-700"
                        : "bg-rose-100 text-rose-700";

                  return (
                    <article
                      key={`${candidate.linkedinUrl}-${candidate.rank}`}
                      className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm"
                    >
                      <div className="flex flex-col gap-5 md:flex-row md:items-start md:justify-between">
                        <div className="flex gap-4">
                          <div className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-slate-950 text-lg font-semibold text-white">
                            {candidate.rank}
                          </div>
                          <div className="flex flex-col gap-2">
                            <div>
                              <h3 className="text-xl font-semibold text-slate-950">
                                {candidate.name}
                              </h3>
                              <p className="text-sm text-slate-500">{candidate.headline}</p>
                            </div>
                            <p className="text-sm text-slate-600">{candidate.location}</p>
                          </div>
                        </div>
                        <div
                          className={`flex size-16 items-center justify-center rounded-full text-sm font-bold ${scoreTone}`}
                        >
                          {candidate.matchScore}
                        </div>
                      </div>

                      <p className="mt-5 text-sm italic leading-6 text-slate-600">
                        {candidate.matchReason}
                      </p>

                      <div className="mt-5 flex flex-wrap gap-2">
                        {candidate.skills.map((skill) => (
                          <span
                            key={`${candidate.linkedinUrl}-${skill}`}
                            className="rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-700"
                          >
                            {skill}
                          </span>
                        ))}
                      </div>

                      <a
                        href={candidate.linkedinUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="mt-5 inline-flex h-11 items-center justify-center rounded-2xl bg-slate-950 px-4 text-sm font-semibold text-white transition hover:bg-slate-800"
                      >
                        View LinkedIn →
                      </a>
                    </article>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
