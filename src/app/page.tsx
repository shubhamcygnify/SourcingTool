"use client";

import { FormEvent, useMemo, useState } from "react";
import * as XLSX from "xlsx";

type ConstraintKey =
  | "location"
  | "yearsExperience"
  | "education"
  | "schools"
  | "companies"
  | "excludedCompanies"
  | "customRules";

type ConstraintChecks = Partial<Record<ConstraintKey, boolean | null>>;

type Candidate = {
  rank: number;
  name: string;
  headline: string;
  linkedinUrl: string;
  location: string;
  currentCompany?: string;
  currentTitle?: string;
  yearsExperience?: number | null;
  highestEducation?: "none" | "bachelors" | "masters" | "phd" | null;
  schools?: string[];
  matchScore: number;
  matchReason: string;
  skills: string[];
  constraintChecks: ConstraintChecks;
  passesAll: boolean;
};

type SearchResponse = {
  roleTitle: string;
  extractedSkills: string[];
  candidates: Candidate[];
  searchQueries: string[];
  totalFound: number;
  totalPassing: number;
};

type HardConstraints = {
  location: { enabled: boolean; value: string };
  minYearsExperience: { enabled: boolean; value: number };
  minEducation: { enabled: boolean; value: "bachelors" | "masters" | "phd" };
  allowedSchools: { enabled: boolean; value: string };
  allowedCompanies: { enabled: boolean; value: string };
  excludedCompanies: { enabled: boolean; value: string };
  customRules: string;
};

const initialForm = {
  jd: "",
  notes: "",
  skills: ""
};

const initialConstraints: HardConstraints = {
  location: { enabled: false, value: "" },
  minYearsExperience: { enabled: false, value: 5 },
  minEducation: { enabled: false, value: "bachelors" },
  allowedSchools: { enabled: false, value: "" },
  allowedCompanies: { enabled: false, value: "" },
  excludedCompanies: { enabled: false, value: "" },
  customRules: ""
};

const CONSTRAINT_LABELS: Record<ConstraintKey, string> = {
  location: "Location",
  yearsExperience: "YOE",
  education: "Education",
  schools: "School",
  companies: "Company",
  excludedCompanies: "Not blocked",
  customRules: "Custom"
};

function splitList(value: string): string[] {
  return value
    .split(/[,\n]/)
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function buildExportRows(candidates: Candidate[], activeKeys: ConstraintKey[]) {
  return candidates.map((c) => {
    const row: Record<string, string | number> = {
      Rank: c.rank,
      Name: c.name,
      Headline: c.headline,
      "LinkedIn URL": c.linkedinUrl,
      Location: c.location || "",
      "Current Company": c.currentCompany || "",
      "Current Title": c.currentTitle || "",
      "Years Experience": typeof c.yearsExperience === "number" ? c.yearsExperience : "",
      "Highest Education": c.highestEducation || "",
      Schools: (c.schools || []).join("; "),
      "Match Score": c.matchScore,
      "Matched Skills": (c.skills || []).join("; "),
      "Match Reason": c.matchReason
    };
    for (const key of activeKeys) {
      row[`✓ ${CONSTRAINT_LABELS[key]}`] = c.constraintChecks?.[key] === true ? "Yes" : "No";
    }
    return row;
  });
}

function downloadWorkbook(
  candidates: Candidate[],
  activeKeys: ConstraintKey[],
  bookType: "xlsx" | "csv",
  baseName: string
) {
  const rows = buildExportRows(candidates, activeKeys);
  const sheet = XLSX.utils.json_to_sheet(rows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, "Candidates");
  const extension = bookType === "csv" ? "csv" : "xlsx";
  XLSX.writeFile(workbook, `${baseName}.${extension}`, { bookType });
}

function CheckCell({ value }: { value: boolean | null | undefined }) {
  if (value === true) {
    return <span className="text-emerald-600 font-semibold" title="Pass">✓</span>;
  }
  if (value === false) {
    return <span className="text-rose-600 font-semibold" title="Fail">✗</span>;
  }
  return <span className="text-slate-300" title="Not enforced">—</span>;
}

export default function HomePage() {
  const [form, setForm] = useState(initialForm);
  const [constraints, setConstraints] = useState<HardConstraints>(initialConstraints);
  const [numResults, setNumResults] = useState(20);
  const [results, setResults] = useState<SearchResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [stage, setStage] = useState<"searching" | "ranking">("searching");

  const activeConstraintKeys = useMemo<ConstraintKey[]>(() => {
    const keys: ConstraintKey[] = [];
    if (constraints.location.enabled) keys.push("location");
    if (constraints.minYearsExperience.enabled) keys.push("yearsExperience");
    if (constraints.minEducation.enabled) keys.push("education");
    if (constraints.allowedSchools.enabled) keys.push("schools");
    if (constraints.allowedCompanies.enabled) keys.push("companies");
    if (constraints.excludedCompanies.enabled) keys.push("excludedCompanies");
    if (constraints.customRules.trim()) keys.push("customRules");
    return keys;
  }, [constraints]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setStage("searching");

    const payload = {
      ...form,
      numResults,
      hardConstraints: {
        location: constraints.location,
        minYearsExperience: constraints.minYearsExperience,
        minEducation: constraints.minEducation,
        allowedSchools: {
          enabled: constraints.allowedSchools.enabled,
          value: splitList(constraints.allowedSchools.value)
        },
        allowedCompanies: {
          enabled: constraints.allowedCompanies.enabled,
          value: splitList(constraints.allowedCompanies.value)
        },
        excludedCompanies: {
          enabled: constraints.excludedCompanies.enabled,
          value: splitList(constraints.excludedCompanies.value)
        },
        customRules: constraints.customRules
      }
    };

    try {
      const stageTimer = window.setTimeout(() => setStage("ranking"), 1800);
      const response = await fetch("/api/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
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

  const fileBase = useMemo(() => {
    const role = results?.roleTitle || "candidates";
    return role
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "candidates";
  }, [results]);

  return (
    <main className="min-h-screen bg-[radial-gradient(circle_at_top,_rgba(59,130,246,0.08),_transparent_35%),linear-gradient(to_bottom,_#f8fafc,_#eef2ff)] px-4 py-10">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
        <section className="rounded-[32px] border border-slate-200 bg-white/90 p-8 shadow-[0_24px_80px_-48px_rgba(15,23,42,0.45)] backdrop-blur">
          <div className="mb-8 flex flex-col gap-3">
            <p className="text-sm font-medium uppercase tracking-[0.24em] text-sky-700">
              Cygnify Sourcing Agent · v2
            </p>
            <h1 className="text-4xl font-semibold tracking-tight text-slate-950">
              Source candidates that actually meet your bar.
            </h1>
            <p className="max-w-2xl text-sm leading-6 text-slate-600">
              Paste the role context, set the hard constraints that can&apos;t be bent, and only
              candidates who pass every check make it onto the shortlist. Export to CSV or Excel.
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

              <div className="rounded-3xl border border-slate-200 bg-slate-50/60 p-6">
                <div className="mb-4 flex items-center justify-between">
                  <div>
                    <h2 className="text-base font-semibold text-slate-900">Hard constraints</h2>
                    <p className="text-xs text-slate-500">
                      Only candidates that pass every enabled check are returned. Leave a box
                      unchecked to ignore that filter.
                    </p>
                  </div>
                  <div className="text-xs font-medium text-slate-500">
                    {activeConstraintKeys.length} active
                  </div>
                </div>

                <div className="grid gap-4 md:grid-cols-2">
                  {/* Location */}
                  <ConstraintRow
                    label="Location"
                    enabled={constraints.location.enabled}
                    onToggle={(enabled) =>
                      setConstraints((c) => ({ ...c, location: { ...c.location, enabled } }))
                    }
                  >
                    <input
                      disabled={!constraints.location.enabled}
                      value={constraints.location.value}
                      onChange={(event) =>
                        setConstraints((c) => ({
                          ...c,
                          location: { ...c.location, value: event.target.value }
                        }))
                      }
                      className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-none focus:border-sky-400 disabled:bg-slate-100 disabled:text-slate-400"
                      placeholder="e.g. San Francisco, Bay Area, Remote-US"
                    />
                  </ConstraintRow>

                  {/* YOE */}
                  <ConstraintRow
                    label="Minimum years of experience"
                    enabled={constraints.minYearsExperience.enabled}
                    onToggle={(enabled) =>
                      setConstraints((c) => ({
                        ...c,
                        minYearsExperience: { ...c.minYearsExperience, enabled }
                      }))
                    }
                  >
                    <input
                      type="number"
                      min={0}
                      max={40}
                      disabled={!constraints.minYearsExperience.enabled}
                      value={constraints.minYearsExperience.value}
                      onChange={(event) =>
                        setConstraints((c) => ({
                          ...c,
                          minYearsExperience: {
                            ...c.minYearsExperience,
                            value: Math.max(0, Math.min(40, Number(event.target.value) || 0))
                          }
                        }))
                      }
                      className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-none focus:border-sky-400 disabled:bg-slate-100 disabled:text-slate-400"
                      placeholder="5"
                    />
                  </ConstraintRow>

                  {/* Education */}
                  <ConstraintRow
                    label="Minimum education"
                    enabled={constraints.minEducation.enabled}
                    onToggle={(enabled) =>
                      setConstraints((c) => ({
                        ...c,
                        minEducation: { ...c.minEducation, enabled }
                      }))
                    }
                  >
                    <select
                      disabled={!constraints.minEducation.enabled}
                      value={constraints.minEducation.value}
                      onChange={(event) =>
                        setConstraints((c) => ({
                          ...c,
                          minEducation: {
                            ...c.minEducation,
                            value: event.target.value as "bachelors" | "masters" | "phd"
                          }
                        }))
                      }
                      className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-none focus:border-sky-400 disabled:bg-slate-100 disabled:text-slate-400"
                    >
                      <option value="bachelors">Bachelor&apos;s or higher</option>
                      <option value="masters">Master&apos;s or higher</option>
                      <option value="phd">PhD</option>
                    </select>
                  </ConstraintRow>

                  {/* Schools */}
                  <ConstraintRow
                    label="Target schools (comma-separated)"
                    enabled={constraints.allowedSchools.enabled}
                    onToggle={(enabled) =>
                      setConstraints((c) => ({
                        ...c,
                        allowedSchools: { ...c.allowedSchools, enabled }
                      }))
                    }
                  >
                    <input
                      disabled={!constraints.allowedSchools.enabled}
                      value={constraints.allowedSchools.value}
                      onChange={(event) =>
                        setConstraints((c) => ({
                          ...c,
                          allowedSchools: { ...c.allowedSchools, value: event.target.value }
                        }))
                      }
                      className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-none focus:border-sky-400 disabled:bg-slate-100 disabled:text-slate-400"
                      placeholder="MIT, Stanford, IIT Bombay"
                    />
                  </ConstraintRow>

                  {/* Allowed Companies */}
                  <ConstraintRow
                    label="Target companies (current/past)"
                    enabled={constraints.allowedCompanies.enabled}
                    onToggle={(enabled) =>
                      setConstraints((c) => ({
                        ...c,
                        allowedCompanies: { ...c.allowedCompanies, enabled }
                      }))
                    }
                  >
                    <input
                      disabled={!constraints.allowedCompanies.enabled}
                      value={constraints.allowedCompanies.value}
                      onChange={(event) =>
                        setConstraints((c) => ({
                          ...c,
                          allowedCompanies: { ...c.allowedCompanies, value: event.target.value }
                        }))
                      }
                      className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-none focus:border-sky-400 disabled:bg-slate-100 disabled:text-slate-400"
                      placeholder="Stripe, Datadog, Notion"
                    />
                  </ConstraintRow>

                  {/* Excluded Companies */}
                  <ConstraintRow
                    label="Exclude companies"
                    enabled={constraints.excludedCompanies.enabled}
                    onToggle={(enabled) =>
                      setConstraints((c) => ({
                        ...c,
                        excludedCompanies: { ...c.excludedCompanies, enabled }
                      }))
                    }
                  >
                    <input
                      disabled={!constraints.excludedCompanies.enabled}
                      value={constraints.excludedCompanies.value}
                      onChange={(event) =>
                        setConstraints((c) => ({
                          ...c,
                          excludedCompanies: {
                            ...c.excludedCompanies,
                            value: event.target.value
                          }
                        }))
                      }
                      className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-none focus:border-sky-400 disabled:bg-slate-100 disabled:text-slate-400"
                      placeholder="Companies to avoid"
                    />
                  </ConstraintRow>
                </div>

                <label className="mt-4 flex flex-col gap-2 text-sm font-medium text-slate-700">
                  Other hard limits (free text — applied as a strict filter by the AI)
                  <textarea
                    rows={3}
                    value={constraints.customRules}
                    onChange={(event) =>
                      setConstraints((c) => ({ ...c, customRules: event.target.value }))
                    }
                    className="rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-900 outline-none focus:border-sky-400"
                    placeholder="e.g. Must have shipped production GenAI / LLM features. Excludes pure research roles. US work authorization required."
                  />
                </label>

                <div className="mt-4 flex items-center justify-between rounded-2xl border border-slate-200 bg-white px-4 py-3">
                  <div>
                    <p className="text-sm font-medium text-slate-700">Candidates to return</p>
                    <p className="text-xs text-slate-500">Only candidates passing every enabled check.</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <input
                      type="range"
                      min={5}
                      max={50}
                      step={5}
                      value={numResults}
                      onChange={(event) => setNumResults(Number(event.target.value))}
                      className="w-40 accent-sky-600"
                    />
                    <span className="w-10 text-right text-sm font-semibold text-slate-900">
                      {numResults}
                    </span>
                  </div>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="inline-flex h-12 items-center justify-center gap-3 rounded-2xl bg-slate-950 px-5 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-400"
              >
                {loading ? (
                  <>
                    <span className="size-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                    Searching...
                  </>
                ) : (
                  "Find Candidates"
                )}
              </button>

              {loading ? (
                <div className="flex flex-col gap-4 pt-2">
                  <p className="text-sm font-medium text-slate-500">
                    {stage === "searching"
                      ? "Searching LinkedIn via Exa across multiple query variations..."
                      : "Ranking and applying hard constraints..."}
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
                    <p className="text-sm text-slate-500">
                      {results.candidates.length} of {results.totalFound} reviewed profiles pass
                      every enabled hard constraint.
                    </p>
                  </div>
                </div>
                <div className="flex flex-col gap-2 md:items-end">
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        downloadWorkbook(results.candidates, activeConstraintKeys, "csv", fileBase)
                      }
                      disabled={results.candidates.length === 0}
                      className="inline-flex h-10 items-center justify-center rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:text-slate-400"
                    >
                      Export CSV
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        downloadWorkbook(results.candidates, activeConstraintKeys, "xlsx", fileBase)
                      }
                      disabled={results.candidates.length === 0}
                      className="inline-flex h-10 items-center justify-center rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-emerald-300"
                    >
                      Export Excel
                    </button>
                  </div>
                  {results.searchQueries.length > 0 ? (
                    <p className="max-w-md text-xs text-slate-400">
                      Queries used: {results.searchQueries.slice(0, 2).join(" | ")}
                      {results.searchQueries.length > 2 ? " ..." : ""}
                    </p>
                  ) : null}
                </div>
              </div>

              {results.candidates.length === 0 ? (
                <div className="rounded-3xl border border-dashed border-slate-300 bg-white p-10 text-center">
                  <p className="text-sm font-medium text-slate-700">
                    No candidates passed all of the enabled hard constraints.
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Loosen a filter (e.g. min YOE or schools) and try again — {results.totalFound} profiles were reviewed.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto rounded-3xl border border-slate-200 bg-white shadow-sm">
                  <table className="w-full min-w-[900px] border-collapse text-sm">
                    <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                      <tr>
                        <th className="px-3 py-3">#</th>
                        <th className="px-3 py-3">Candidate</th>
                        <th className="px-3 py-3">Company / Title</th>
                        <th className="px-3 py-3">Location</th>
                        <th className="px-3 py-3 text-right">YOE</th>
                        <th className="px-3 py-3">Education</th>
                        <th className="px-3 py-3 text-right">Score</th>
                        {activeConstraintKeys.map((key) => (
                          <th key={key} className="px-3 py-3 text-center">
                            {CONSTRAINT_LABELS[key]}
                          </th>
                        ))}
                        <th className="px-3 py-3"></th>
                      </tr>
                    </thead>
                    <tbody>
                      {results.candidates.map((candidate) => (
                        <tr
                          key={`${candidate.linkedinUrl}-${candidate.rank}`}
                          className="border-t border-slate-100 align-top hover:bg-slate-50/40"
                        >
                          <td className="px-3 py-4 font-semibold text-slate-900">
                            {candidate.rank}
                          </td>
                          <td className="px-3 py-4">
                            <div className="font-semibold text-slate-900">{candidate.name}</div>
                            <div className="text-xs text-slate-500">{candidate.headline}</div>
                            <div className="mt-2 flex flex-wrap gap-1">
                              {(candidate.skills || []).slice(0, 4).map((skill) => (
                                <span
                                  key={`${candidate.linkedinUrl}-${skill}`}
                                  className="rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-medium text-sky-700"
                                >
                                  {skill}
                                </span>
                              ))}
                            </div>
                            <div className="mt-2 max-w-md text-xs italic text-slate-500">
                              {candidate.matchReason}
                            </div>
                          </td>
                          <td className="px-3 py-4">
                            <div className="text-slate-900">{candidate.currentCompany || "—"}</div>
                            <div className="text-xs text-slate-500">
                              {candidate.currentTitle || ""}
                            </div>
                          </td>
                          <td className="px-3 py-4 text-slate-700">
                            {candidate.location || "—"}
                          </td>
                          <td className="px-3 py-4 text-right text-slate-700">
                            {typeof candidate.yearsExperience === "number"
                              ? candidate.yearsExperience
                              : "—"}
                          </td>
                          <td className="px-3 py-4">
                            <div className="text-slate-700 capitalize">
                              {candidate.highestEducation || "—"}
                            </div>
                            {candidate.schools && candidate.schools.length > 0 ? (
                              <div className="text-xs text-slate-500">
                                {candidate.schools.slice(0, 2).join(", ")}
                              </div>
                            ) : null}
                          </td>
                          <td className="px-3 py-4 text-right">
                            <span
                              className={
                                candidate.matchScore >= 80
                                  ? "inline-flex h-9 w-9 items-center justify-center rounded-full bg-emerald-100 text-xs font-bold text-emerald-700"
                                  : candidate.matchScore >= 60
                                    ? "inline-flex h-9 w-9 items-center justify-center rounded-full bg-amber-100 text-xs font-bold text-amber-700"
                                    : "inline-flex h-9 w-9 items-center justify-center rounded-full bg-rose-100 text-xs font-bold text-rose-700"
                              }
                            >
                              {candidate.matchScore}
                            </span>
                          </td>
                          {activeConstraintKeys.map((key) => (
                            <td key={key} className="px-3 py-4 text-center text-lg">
                              <CheckCell value={candidate.constraintChecks?.[key]} />
                            </td>
                          ))}
                          <td className="px-3 py-4">
                            <a
                              href={candidate.linkedinUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex h-9 items-center justify-center rounded-xl bg-slate-950 px-3 text-xs font-semibold text-white transition hover:bg-slate-800"
                            >
                              LinkedIn →
                            </a>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}

function ConstraintRow({
  label,
  enabled,
  onToggle,
  children
}: {
  label: string;
  enabled: boolean;
  onToggle: (enabled: boolean) => void;
  children: React.ReactNode;
}) {
  return (
    <div
      className={`rounded-2xl border p-3 transition ${
        enabled ? "border-sky-300 bg-white" : "border-slate-200 bg-slate-50"
      }`}
    >
      <label className="mb-2 flex cursor-pointer items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-600">
        <input
          type="checkbox"
          checked={enabled}
          onChange={(event) => onToggle(event.target.checked)}
          className="size-4 accent-sky-600"
        />
        {label}
      </label>
      {children}
    </div>
  );
}
