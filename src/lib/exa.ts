import Exa from "exa-js";

export type ExaCandidateResult = {
  url: string;
  title: string;
  summary: string;
};

export type ExaSearchOptions = {
  location?: string;
  perQueryResults?: number;
  maxResults?: number;
  extractionQuery?: string;
};

function normalizeLinkedInUrl(url: string) {
  return url
    .replace(/^https?:\/\/(www\.)?/i, "https://")
    .replace(/\/+$/, "")
    .split("?")[0]
    .toLowerCase();
}

function buildQuery(base: string, location?: string) {
  const parts = [base];
  if (location && location.trim()) {
    parts.push(location.trim());
  }
  parts.push("site:linkedin.com/in");
  return parts.join(" ");
}

type RawResult = {
  url?: string | null;
  title?: string | null;
  summary?: unknown;
};

/**
 * Run a fan-out Exa search across multiple query variations and return a
 * de-duplicated list of LinkedIn profile results. Each query is biased toward
 * extracting candidate-relevant fields (YOE, education, current role) via the
 * Exa summary extraction prompt.
 */
export async function searchLinkedInProfiles(
  queries: string[],
  options: ExaSearchOptions = {}
): Promise<ExaCandidateResult[]> {
  const apiKey = process.env.EXA_API_KEY;
  if (!apiKey) {
    throw new Error("Missing EXA_API_KEY in environment.");
  }

  const {
    location,
    perQueryResults = 15,
    maxResults = 40,
    extractionQuery = "Extract this person's current title, current company, years of experience, highest education (degree + school), city/country, and 5 key skills."
  } = options;

  const exa = new Exa(apiKey);
  const uniqueQueries = Array.from(new Set(queries.map((q) => q.trim()).filter(Boolean)));

  const searches = uniqueQueries.map(async (query) => {
    const fullQuery = buildQuery(query, location);
    try {
      const response = await exa.searchAndContents(fullQuery, {
        type: "auto",
        numResults: perQueryResults,
        summary: { query: extractionQuery }
      });
      return (response.results ?? []) as RawResult[];
    } catch (error) {
      console.error(`[exa] query failed: ${query}`, error);
      return [] as RawResult[];
    }
  });

  const responses = await Promise.all(searches);
  const all: RawResult[] = responses.flat();
  const seen = new Set<string>();

  const deduped: ExaCandidateResult[] = [];
  for (const result of all) {
    const url = result.url ?? "";
    if (!url || !url.includes("linkedin.com/in/")) continue;
    const key = normalizeLinkedInUrl(url);
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push({
      url,
      title: typeof result.title === "string" ? result.title : "",
      summary: typeof result.summary === "string" ? result.summary : ""
    });
    if (deduped.length >= maxResults) break;
  }

  return deduped;
}
