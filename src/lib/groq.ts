import OpenAI from "openai";
import { z } from "zod";

const groqModel = "llama-3.1-8b-instant";

const searchProfileSchema = z.object({
  roleTitle: z.string(),
  mustHaveSkills: z.array(z.string()),
  niceToHaveSkills: z.array(z.string()),
  seniorityLevel: z.string(),
  industryContext: z.string(),
  searchQueries: z.array(z.string()).min(1)
});

// Loose schema for what the AI returns — every field optional/nullable so we
// can tolerate model wobble and normalize downstream.
const rawCandidateSchema = z
  .object({
    rank: z.number().optional(),
    name: z.string().optional(),
    headline: z.string().optional(),
    linkedinUrl: z.string().optional(),
    location: z.string().optional(),
    currentCompany: z.string().optional(),
    currentTitle: z.string().optional(),
    yearsExperience: z.union([z.number(), z.null()]).optional(),
    highestEducation: z
      .union([z.enum(["none", "bachelors", "masters", "phd"]), z.null()])
      .optional(),
    schools: z.array(z.string()).optional(),
    matchScore: z.number().optional(),
    matchReason: z.string().optional(),
    skills: z.array(z.string()).optional(),
    constraintChecks: z
      .object({
        location: z.union([z.boolean(), z.null()]).optional(),
        yearsExperience: z.union([z.boolean(), z.null()]).optional(),
        education: z.union([z.boolean(), z.null()]).optional(),
        schools: z.union([z.boolean(), z.null()]).optional(),
        companies: z.union([z.boolean(), z.null()]).optional(),
        excludedCompanies: z.union([z.boolean(), z.null()]).optional(),
        customRules: z.union([z.boolean(), z.null()]).optional()
      })
      .partial()
      .optional(),
    passesAll: z.boolean().optional()
  })
  .passthrough();

const rawCandidateListSchema = z.object({
  candidates: z.array(rawCandidateSchema)
});

// Strict app-level type — what the rest of the codebase consumes.
export type ConstraintChecks = {
  location?: boolean | null;
  yearsExperience?: boolean | null;
  education?: boolean | null;
  schools?: boolean | null;
  companies?: boolean | null;
  excludedCompanies?: boolean | null;
  customRules?: boolean | null;
};

export type RankedCandidate = {
  rank: number;
  name: string;
  headline: string;
  linkedinUrl: string;
  location: string;
  currentCompany: string;
  currentTitle: string;
  yearsExperience: number | null;
  highestEducation: "none" | "bachelors" | "masters" | "phd" | null;
  schools: string[];
  matchScore: number;
  matchReason: string;
  skills: string[];
  constraintChecks: ConstraintChecks;
  passesAll: boolean;
};

function normalizeCandidate(raw: z.infer<typeof rawCandidateSchema>): RankedCandidate {
  return {
    rank: typeof raw.rank === "number" ? raw.rank : 0,
    name: raw.name ?? "",
    headline: raw.headline ?? "",
    linkedinUrl: raw.linkedinUrl ?? "",
    location: raw.location ?? "",
    currentCompany: raw.currentCompany ?? "",
    currentTitle: raw.currentTitle ?? "",
    yearsExperience: typeof raw.yearsExperience === "number" ? raw.yearsExperience : null,
    highestEducation: raw.highestEducation ?? null,
    schools: raw.schools ?? [],
    matchScore: typeof raw.matchScore === "number" ? raw.matchScore : 50,
    matchReason: raw.matchReason ?? "",
    skills: raw.skills ?? [],
    constraintChecks: raw.constraintChecks ?? {},
    passesAll: raw.passesAll === true
  };
}

function getClient() {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    throw new Error("Missing GROQ_API_KEY in environment.");
  }

  return new OpenAI({
    apiKey,
    baseURL: "https://api.groq.com/openai/v1"
  });
}

function extractFirstJsonObject(content: string) {
  const start = content.indexOf("{");
  if (start < 0) {
    throw new Error("Groq did not return JSON.");
  }

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let index = start; index < content.length; index += 1) {
    const char = content[index];

    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (char === "\\") {
        escaped = true;
      } else if (char === '"') {
        inString = false;
      }
      continue;
    }

    if (char === '"') {
      inString = true;
      continue;
    }

    if (char === "{") {
      depth += 1;
    } else if (char === "}") {
      depth -= 1;
      if (depth === 0) {
        return content.slice(start, index + 1);
      }
    }
  }

  throw new Error("Groq returned incomplete JSON.");
}

async function requestJson<T>(
  prompt: string,
  parser: z.ZodType<T>,
  systemPrompt: string,
  example: string,
  maxTokens = 700
): Promise<T> {
  const client = getClient();
  const messages = [
    {
      role: "system" as const,
      content: `${systemPrompt} Respond with strict JSON only. Example: ${example}`
    },
    { role: "user" as const, content: prompt }
  ];

  for (const temperature of [0.1, 0.000001]) {
    try {
      const response = await client.chat.completions.create({
        model: groqModel,
        temperature,
        max_completion_tokens: maxTokens,
        response_format: { type: "json_object" },
        messages
      });

      const content = response.choices[0]?.message?.content;
      if (!content) {
        throw new Error("Groq returned an empty response.");
      }

      return parser.parse(JSON.parse(extractFirstJsonObject(content)));
    } catch (error) {
      if (temperature === 0.000001) {
        throw error;
      }
    }
  }

  throw new Error("Groq failed to return valid JSON.");
}

export async function extractSearchProfile(prompt: string) {
  return requestJson(
    prompt,
    searchProfileSchema,
    "Keys: roleTitle, mustHaveSkills, niceToHaveSkills, seniorityLevel, industryContext, searchQueries (4 distinct LinkedIn-targeted query strings).",
    '{"roleTitle":"Senior Frontend Engineer","mustHaveSkills":["React","TypeScript"],"niceToHaveSkills":["Next.js"],"seniorityLevel":"senior","industryContext":"B2B SaaS product team","searchQueries":["Senior Frontend Engineer React TypeScript","Frontend Engineer Next.js B2B SaaS","Staff Frontend Engineer design systems","Senior UI engineer React performance"]}'
  );
}

export type HardConstraintInputs = {
  location?: { enabled: boolean; value: string };
  minYearsExperience?: { enabled: boolean; value: number };
  minEducation?: { enabled: boolean; value: "bachelors" | "masters" | "phd" };
  allowedSchools?: { enabled: boolean; value: string[] };
  allowedCompanies?: { enabled: boolean; value: string[] };
  excludedCompanies?: { enabled: boolean; value: string[] };
  customRules?: string;
};

export type RankCandidatesArgs = {
  roleTitle: string;
  mustHaveSkills: string[];
  niceToHaveSkills: string[];
  seniorityLevel: string;
  industryContext: string;
  constraints: HardConstraintInputs;
  candidates: { url: string; title: string; summary: string }[];
  maxOut: number;
};

function constraintLines(c: HardConstraintInputs): string {
  const lines: string[] = [];
  lines.push(`- location: ${c.location?.enabled ? `must be in/around "${c.location.value}"` : "no constraint"}`);
  lines.push(
    `- minYearsExperience: ${c.minYearsExperience?.enabled ? `${c.minYearsExperience.value}+ years` : "no constraint"}`
  );
  lines.push(
    `- minEducation: ${c.minEducation?.enabled ? `${c.minEducation.value} or higher` : "no constraint"}`
  );
  lines.push(
    `- schools (whitelist): ${
      c.allowedSchools?.enabled && c.allowedSchools.value.length > 0
        ? c.allowedSchools.value.join(", ")
        : "no constraint"
    }`
  );
  lines.push(
    `- companies (whitelist current or prior): ${
      c.allowedCompanies?.enabled && c.allowedCompanies.value.length > 0
        ? c.allowedCompanies.value.join(", ")
        : "no constraint"
    }`
  );
  lines.push(
    `- companies (blacklist): ${
      c.excludedCompanies?.enabled && c.excludedCompanies.value.length > 0
        ? c.excludedCompanies.value.join(", ")
        : "no constraint"
    }`
  );
  lines.push(`- customRules: ${c.customRules?.trim() ? c.customRules.trim() : "no constraint"}`);
  return lines.join("\n");
}

export async function rankCandidatesWithConstraints(
  args: RankCandidatesArgs
): Promise<{ candidates: RankedCandidate[] }> {
  const {
    roleTitle,
    mustHaveSkills,
    niceToHaveSkills,
    seniorityLevel,
    industryContext,
    constraints,
    candidates,
    maxOut
  } = args;

  const candidateBlock = candidates
    .slice(0, 30)
    .map((c, i) => {
      const safeTitle = c.title.replace(/\s+/g, " ").trim().slice(0, 160);
      const safeSummary = c.summary.replace(/\s+/g, " ").trim().slice(0, 360);
      return `[#${i + 1}] URL:${c.url}\nTITLE:${safeTitle}\nSUMMARY:${safeSummary}`;
    })
    .join("\n---\n");

  const prompt = `You are ranking LinkedIn profiles for a "${roleTitle}" role.

Role context
- must-have: ${mustHaveSkills.join(", ") || "n/a"}
- nice-to-have: ${niceToHaveSkills.join(", ") || "n/a"}
- seniority: ${seniorityLevel}
- industry: ${industryContext}

Hard constraints (any candidate that fails ANY enabled constraint MUST have passesAll=false):
${constraintLines(constraints)}

Candidate profiles found:
${candidateBlock}

Return strict JSON of shape {"candidates":[ ... ]}. For each candidate include:
rank (1-based after sort), name, headline, linkedinUrl, location, currentCompany, currentTitle,
yearsExperience (best-estimate integer or null), highestEducation ("none"|"bachelors"|"masters"|"phd"|null),
schools (array), matchScore (0-100), matchReason (1-2 sentences),
skills (matched skills from must/nice-to-have), constraintChecks {
  location, yearsExperience, education, schools, companies, excludedCompanies, customRules
} where each value is true|false|null (null means the constraint is not enabled),
and passesAll (true only if every enabled check is true). If a field is unknown set it to null
and the relevant constraint to false. Sort by matchScore descending. Return at most ${Math.max(maxOut, 10)} candidates.`;

  const raw = await requestJson(
    prompt,
    rawCandidateListSchema,
    "Keys: candidates (array). Each item must have linkedinUrl, name, matchScore, passesAll, constraintChecks.",
    '{"candidates":[{"rank":1,"name":"Jane Doe","headline":"Staff Engineer at Stripe","linkedinUrl":"https://linkedin.com/in/janedoe","location":"Singapore","currentCompany":"Stripe","currentTitle":"Staff Engineer","yearsExperience":11,"highestEducation":"bachelors","schools":["NUS"],"matchScore":92,"matchReason":"10+ yrs React/TS at Stripe","skills":["React","TypeScript"],"constraintChecks":{"location":true,"yearsExperience":true,"education":true,"schools":null,"companies":null,"excludedCompanies":null,"customRules":null},"passesAll":true}]}',
    2400
  );

  return { candidates: raw.candidates.map(normalizeCandidate) };
}
