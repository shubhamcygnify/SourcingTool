import { NextResponse } from "next/server";
import { searchLinkedInProfiles } from "@/lib/exa";
import { extractSearchProfile } from "@/lib/groq";

type SearchBody = {
  jd?: string;
  notes?: string;
  skills?: string;
  location?: string;
};

type SearchProfile = {
  roleTitle: string;
  mustHaveSkills: string[];
  niceToHaveSkills: string[];
  seniorityLevel: "junior" | "mid" | "senior" | "staff" | "lead";
  industryContext: string;
  searchQueries: string[];
};

type RankedCandidate = {
  rank: number;
  name: string;
  headline: string;
  linkedinUrl: string;
  location: string;
  matchScore: number;
  matchReason: string;
  skills: string[];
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

  return {
    roleTitle: squeeze(roleTitle, 80),
    mustHaveSkills,
    niceToHaveSkills: [],
    seniorityLevel: normalizeSeniority(jd),
    industryContext: "Hiring search",
    searchQueries: [
      `${roleTitle} ${mustHaveSkills.join(" ")}`.trim(),
      mustHaveSkills.join(" ")
    ]
  };
}

function rankResults(
  results: { url: string; title: string; summary: string }[],
  profile: SearchProfile
): RankedCandidate[] {
  const must = profile.mustHaveSkills.map((skill) => skill.toLowerCase());
  const nice = profile.niceToHaveSkills.map((skill) => skill.toLowerCase());

  return results
    .map((result) => {
      const haystack = `${result.title} ${result.summary}`.toLowerCase();
      const matchedMust = must.filter((skill) => haystack.includes(skill));
      const matchedNice = nice.filter((skill) => haystack.includes(skill));
      const seniorityBoost = haystack.includes(profile.seniorityLevel) ? 8 : 0;
      const score = Math.min(
        98,
        45 + matchedMust.length * 12 + matchedNice.length * 6 + seniorityBoost
      );
      const headline = squeeze(result.title.split("|")[0] ?? result.title, 120);
      const name = squeeze(headline.split(" - ")[0] ?? headline, 60);
      const locationMatch = result.title.match(
        /\b(Singapore|India|Remote|London|New York|San Francisco|Bengaluru|Bangalore)\b/i
      );

      return {
        rank: 0,
        name,
        headline,
        linkedinUrl: result.url,
        location: locationMatch?.[0] ?? "Unknown",
        matchScore: score,
        matchReason:
          matchedMust.length > 0
            ? `Matched ${matchedMust.slice(0, 3).join(", ")} from the role requirements.`
            : "Relevant profile based on title and summary overlap.",
        skills: [...matchedMust, ...matchedNice].slice(0, 5)
      };
    })
    .sort((a, b) => b.matchScore - a.matchScore)
    .slice(0, 10)
    .map((candidate, index) => ({ ...candidate, rank: index + 1 }));
}

export async function POST(request: Request) {
  try {
    const { jd = "", notes = "", skills = "", location = "" } = (await request.json()) as SearchBody;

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

    const compactJd = squeeze(jd, 2500);
    const compactNotes = squeeze(notes, 600);
    const compactSkills = squeeze(skills, 300);

    let profile = deriveProfile(compactJd, compactSkills);
    try {
      const rawProfile = await extractSearchProfile(
        `JD:${compactJd}\nNotes:${compactNotes || "None"}\nSkills:${compactSkills}\nReturn 2 short searchQueries.`
      );

      profile = {
        ...profile,
        ...rawProfile,
        seniorityLevel: normalizeSeniority(rawProfile.seniorityLevel),
        mustHaveSkills: rawProfile.mustHaveSkills.slice(0, 6),
        niceToHaveSkills: rawProfile.niceToHaveSkills.slice(0, 4),
        searchQueries: rawProfile.searchQueries.slice(0, 2)
      };
    } catch {
      // Fall back to deterministic extraction to avoid burning more Groq tokens.
    }

    const exaResults = await searchLinkedInProfiles(profile.searchQueries.slice(0, 2), location);
    const serializedResults = exaResults.map((result) => ({
      url: result.url,
      title: squeeze(result.title ?? "", 120),
      summary: squeeze(typeof result.summary === "string" ? result.summary : "", 220)
    }));

    const candidates = rankResults(serializedResults, profile);

    return NextResponse.json({
      roleTitle: profile.roleTitle,
      extractedSkills: [...profile.mustHaveSkills, ...profile.niceToHaveSkills].slice(0, 8),
      candidates
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
