import { NextResponse } from "next/server";
import { searchLinkedInProfiles } from "@/lib/exa";
import {
  extractSearchProfile,
  rankCandidatesWithConstraints,
  type HardConstraintInputs,
  type RankedCandidate
} from "@/lib/groq";

type ToggledString = { enabled: boolean; value: string };
type ToggledNumber = { enabled: boolean; value: number };
type ToggledStringList = { enabled: boolean; value: string[] };
type ToggledEducation = { enabled: boolean; value: "bachelors" | "masters" | "phd" };

type SearchBody = {
  jd?: string;
  notes?: string;
  skills?: string;
  numResults?: number;
  hardConstraints?: {
    location?: ToggledString;
    minYearsExperience?: ToggledNumber;
    minEducation?: ToggledEducation;
    allowedSchools?: ToggledStringList;
    allowedCompanies?: ToggledStringList;
    excludedCompanies?: ToggledStringList;
    customRules?: string;
  };
};

type SearchProfile = {
  roleTitle: string;
  mustHaveSkills: string[];
  niceToHaveSkills: string[];
  seniorityLevel: "junior" | "mid" | "senior" | "staff" | "lead";
  industryContext: string;
  searchQueries: string[];
};

function squeeze(value: string, max: number) {
  return value.replace(/\s+/g, " ").trim().slice(0, max);
}

function splitSkills(value: string, max: number) {
  return value
    .split(/[,/\n|]/)
    .map((skill) => squeeze(skill, 40))
    .filter(Boolean)
    .slice(0, max);
}

function normalizeSeniority(value: string): SearchProfile["seniorityLevel"] {
  const seniority = value.toLowerCase();
  if (seniority.includes("junior") || seniority.includes("entry")) return "junior";
  if (seniority.includes("staff") || seniority.includes("principal")) return "staff";
  if (seniority.includes("lead") || seniority.includes("manager")) return "lead";
  if (seniority.includes("senior")) return "senior";
  return "mid";
}

function deriveProfile(jd: string, skills: string): SearchProfile {
  const mustHaveSkills = splitSkills(skills, 6);
  const roleTitle =
    jd.match(
      /(staff|senior|lead|principal|junior|frontend|backend|full stack|devops|cloud|data|software)\s+[a-z /-]+/i
    )?.[0] ?? "Software Engineer";

  const seniority = normalizeSeniority(jd);
  const seniorityWord = seniority === "mid" ? "" : seniority;

  return {
    roleTitle: squeeze(roleTitle, 80),
    mustHaveSkills,
    niceToHaveSkills: [],
    seniorityLevel: seniority,
    industryContext: "Hiring search",
    searchQueries: Array.from(
      new Set(
        [
          `${roleTitle} ${mustHaveSkills.join(" ")}`.trim(),
          `${seniorityWord} ${roleTitle} ${mustHaveSkills.slice(0, 3).join(" ")}`.trim(),
          mustHaveSkills.join(" "),
          `${roleTitle} ${mustHaveSkills.slice(0, 2).join(" ")} hiring`
        ].filter(Boolean)
      )
    )
  };
}

function enrichQueries(base: string[], constraints: HardConstraintInputs) {
  const suffixes: string[] = [];
  if (constraints.allowedCompanies?.enabled && constraints.allowedCompanies.value.length > 0) {
    suffixes.push(constraints.allowedCompanies.value.slice(0, 4).join(" OR "));
  }
  if (constraints.allowedSchools?.enabled && constraints.allowedSchools.value.length > 0) {
    suffixes.push(constraints.allowedSchools.value.slice(0, 3).join(" OR "));
  }
  if (constraints.minEducation?.enabled) {
    const map = { bachelors: "B.S. OR B.A. OR Bachelor", masters: "M.S. OR Master", phd: "PhD" };
    suffixes.push(map[constraints.minEducation.value]);
  }

  const out = new Set<string>();
  for (const q of base) {
    out.add(q);
    if (suffixes.length > 0) {
      out.add(`${q} ${suffixes.join(" ")}`.trim());
    }
  }
  return Array.from(out).slice(0, 4);
}

function normalizeConstraints(input?: SearchBody["hardConstraints"]): HardConstraintInputs {
  return {
    location: input?.location
      ? { enabled: Boolean(input.location.enabled), value: (input.location.value || "").trim() }
      : { enabled: false, value: "" },
    minYearsExperience: input?.minYearsExperience
      ? {
          enabled: Boolean(input.minYearsExperience.enabled),
          value: Number(input.minYearsExperience.value) || 0
        }
      : { enabled: false, value: 0 },
    minEducation: input?.minEducation
      ? {
          enabled: Boolean(input.minEducation.enabled),
          value: input.minEducation.value || "bachelors"
        }
      : { enabled: false, value: "bachelors" },
    allowedSchools: input?.allowedSchools
      ? {
          enabled: Boolean(input.allowedSchools.enabled),
          value: (input.allowedSchools.value || []).map((v) => v.trim()).filter(Boolean)
        }
      : { enabled: false, value: [] },
    allowedCompanies: input?.allowedCompanies
      ? {
          enabled: Boolean(input.allowedCompanies.enabled),
          value: (input.allowedCompanies.value || []).map((v) => v.trim()).filter(Boolean)
        }
      : { enabled: false, value: [] },
    excludedCompanies: input?.excludedCompanies
      ? {
          enabled: Boolean(input.excludedCompanies.enabled),
          value: (input.excludedCompanies.value || []).map((v) => v.trim()).filter(Boolean)
        }
      : { enabled: false, value: [] },
    customRules: (input?.customRules || "").trim()
  };
}

const EDUCATION_RANK = { none: 0, bachelors: 1, masters: 2, phd: 3 } as const;

function applyConstraintChecks(
  candidate: RankedCandidate,
  constraints: HardConstraintInputs
): { checks: NonNullable<RankedCandidate["constraintChecks"]>; passesAll: boolean } {
  const fromAi = candidate.constraintChecks ?? {};
  const checks: NonNullable<RankedCandidate["constraintChecks"]> = { ...fromAi };

  // Location
  if (constraints.location?.enabled && constraints.location.value) {
    const target = constraints.location.value.toLowerCase();
    if (candidate.location && candidate.location.trim()) {
      const loc = candidate.location.toLowerCase();
      const ok = target.split(/[,/]+/).some((piece) => {
        const t = piece.trim();
        return t.length > 0 && loc.includes(t);
      });
      checks.location = ok || (fromAi.location === true);
    } else {
      checks.location = fromAi.location ?? false;
    }
  } else {
    checks.location = null;
  }

  // Years of experience
  if (constraints.minYearsExperience?.enabled) {
    const min = constraints.minYearsExperience.value;
    if (typeof candidate.yearsExperience === "number") {
      checks.yearsExperience = candidate.yearsExperience >= min;
    } else {
      checks.yearsExperience = fromAi.yearsExperience ?? false;
    }
  } else {
    checks.yearsExperience = null;
  }

  // Education
  if (constraints.minEducation?.enabled) {
    const minRank = EDUCATION_RANK[constraints.minEducation.value];
    const edu = candidate.highestEducation ?? null;
    if (edu) {
      checks.education = EDUCATION_RANK[edu] >= minRank;
    } else {
      checks.education = fromAi.education ?? false;
    }
  } else {
    checks.education = null;
  }

  // Schools
  if (constraints.allowedSchools?.enabled && constraints.allowedSchools.value.length > 0) {
    const allowed = constraints.allowedSchools.value.map((s) => s.toLowerCase());
    const have = (candidate.schools ?? []).map((s) => s.toLowerCase());
    if (have.length > 0) {
      checks.schools = allowed.some((school) => have.some((h) => h.includes(school) || school.includes(h)));
    } else {
      checks.schools = fromAi.schools ?? false;
    }
  } else {
    checks.schools = null;
  }

  // Companies whitelist
  if (constraints.allowedCompanies?.enabled && constraints.allowedCompanies.value.length > 0) {
    const allowed = constraints.allowedCompanies.value.map((s) => s.toLowerCase());
    const company = (candidate.currentCompany || "").toLowerCase();
    const haystack = `${company} ${candidate.headline.toLowerCase()}`;
    const ok = allowed.some((c) => c && haystack.includes(c));
    checks.companies = ok || (fromAi.companies === true);
  } else {
    checks.companies = null;
  }

  // Companies blacklist
  if (constraints.excludedCompanies?.enabled && constraints.excludedCompanies.value.length > 0) {
    const blocked = constraints.excludedCompanies.value.map((s) => s.toLowerCase());
    const company = (candidate.currentCompany || "").toLowerCase();
    const haystack = `${company} ${candidate.headline.toLowerCase()}`;
    const hit = blocked.some((c) => c && haystack.includes(c));
    // pass if NOT in blacklist
    checks.excludedCompanies = !hit;
  } else {
    checks.excludedCompanies = null;
  }

  // Custom rules — trust the AI
  if (constraints.customRules && constraints.customRules.trim()) {
    checks.customRules = fromAi.customRules ?? null;
    if (checks.customRules === null) checks.customRules = false;
  } else {
    checks.customRules = null;
  }

  const passesAll = (
    [
      checks.location,
      checks.yearsExperience,
      checks.education,
      checks.schools,
      checks.companies,
      checks.excludedCompanies,
      checks.customRules
    ] as (boolean | null | undefined)[]
  ).every((value) => value === null || value === true);

  return { checks, passesAll };
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as SearchBody;
    const {
      jd = "",
      notes = "",
      skills = "",
      numResults = 10,
      hardConstraints
    } = body;

    if (!jd.trim() || !skills.trim()) {
      return NextResponse.json(
        { error: "Job description and key skills are required." },
        { status: 400 }
      );
    }

    if (!process.env.GROQ_API_KEY || !process.env.EXA_API_KEY) {
      return NextResponse.json(
        { error: "Missing GROQ_API_KEY or EXA_API_KEY in environment." },
        { status: 500 }
      );
    }

    const constraints = normalizeConstraints(hardConstraints);
    const wantedResults = Math.max(5, Math.min(50, Math.round(numResults)));

    const compactJd = squeeze(jd, 2500);
    const compactNotes = squeeze(notes, 600);
    const compactSkills = squeeze(skills, 300);

    let profile = deriveProfile(compactJd, compactSkills);
    try {
      const rawProfile = await extractSearchProfile(
        `JD:${compactJd}\nNotes:${compactNotes || "None"}\nSkills:${compactSkills}\nReturn 4 diverse searchQueries that look up LinkedIn profiles (no need to include 'site:linkedin.com' — added later).`
      );

      profile = {
        ...profile,
        ...rawProfile,
        seniorityLevel: normalizeSeniority(rawProfile.seniorityLevel),
        mustHaveSkills: rawProfile.mustHaveSkills.slice(0, 6),
        niceToHaveSkills: rawProfile.niceToHaveSkills.slice(0, 4),
        searchQueries: rawProfile.searchQueries.slice(0, 4)
      };
    } catch {
      // Fall back to deterministic extraction.
    }

    const enrichedQueries = enrichQueries(profile.searchQueries, constraints);

    const exaResults = await searchLinkedInProfiles(enrichedQueries, {
      location: constraints.location?.enabled ? constraints.location.value : undefined,
      perQueryResults: 15,
      maxResults: 40,
      extractionQuery:
        "Extract this person's name, current title, current company, years of experience (number), highest education (degree + school), city/country/region, and key skills."
    });

    if (exaResults.length === 0) {
      return NextResponse.json({
        roleTitle: profile.roleTitle,
        extractedSkills: [...profile.mustHaveSkills, ...profile.niceToHaveSkills].slice(0, 8),
        candidates: [],
        searchQueries: enrichedQueries,
        totalFound: 0,
        totalPassing: 0
      });
    }

    let ranked: RankedCandidate[] = [];
    try {
      const aiRanked = await rankCandidatesWithConstraints({
        roleTitle: profile.roleTitle,
        mustHaveSkills: profile.mustHaveSkills,
        niceToHaveSkills: profile.niceToHaveSkills,
        seniorityLevel: profile.seniorityLevel,
        industryContext: profile.industryContext,
        constraints,
        candidates: exaResults,
        maxOut: wantedResults
      });
      ranked = aiRanked.candidates;
    } catch (error) {
      console.error("[search] AI ranking failed, using heuristic fallback", error);
      // Heuristic fallback: rank by skill keyword matches, no per-constraint AI checks.
      const must = profile.mustHaveSkills.map((s) => s.toLowerCase());
      ranked = exaResults.map((result) => {
        const haystack = `${result.title} ${result.summary}`.toLowerCase();
        const matched = must.filter((s) => haystack.includes(s));
        const headline = squeeze(result.title.split("|")[0] ?? result.title, 120);
        const name = squeeze(headline.split(" - ")[0] ?? headline, 60);
        return {
          rank: 0,
          name,
          headline,
          linkedinUrl: result.url,
          location: "",
          currentCompany: "",
          currentTitle: "",
          yearsExperience: null,
          highestEducation: null,
          schools: [],
          matchScore: Math.min(95, 45 + matched.length * 12),
          matchReason: matched.length
            ? `Matched ${matched.slice(0, 3).join(", ")} from the role requirements.`
            : "Relevant profile based on title and summary overlap.",
          skills: matched.slice(0, 5),
          constraintChecks: {},
          passesAll: true
        } as RankedCandidate;
      });
    }

    // Re-evaluate constraint checks deterministically, overlaying AI judgments.
    const evaluated = ranked
      .filter((candidate) => candidate.linkedinUrl && candidate.linkedinUrl.includes("linkedin.com/in/"))
      .map((candidate) => {
        const { checks, passesAll } = applyConstraintChecks(candidate, constraints);
        return { ...candidate, constraintChecks: checks, passesAll };
      });

    const passing = evaluated
      .filter((candidate) => candidate.passesAll)
      .sort((a, b) => b.matchScore - a.matchScore)
      .slice(0, wantedResults)
      .map((candidate, index) => ({ ...candidate, rank: index + 1 }));

    return NextResponse.json({
      roleTitle: profile.roleTitle,
      extractedSkills: [...profile.mustHaveSkills, ...profile.niceToHaveSkills].slice(0, 8),
      candidates: passing,
      searchQueries: enrichedQueries,
      totalFound: evaluated.length,
      totalPassing: passing.length
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
