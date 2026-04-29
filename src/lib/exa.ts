import Exa from "exa-js";

function normalizeLinkedInUrl(url: string) {
  return url
    .replace(/^https?:\/\/(www\.)?/i, "https://")
    .replace(/\/+$/, "")
    .split("?")[0]
    .toLowerCase();
}

export async function searchLinkedInProfiles(queries: string[], location?: string) {
  const apiKey = process.env.EXA_API_KEY;
  if (!apiKey) {
    throw new Error("Missing EXA_API_KEY in environment.");
  }

  const exa = new Exa(apiKey);
  const searches = queries.map((query) => {
    const fullQuery = location
      ? `${query} ${location} site:linkedin.com/in`
      : `${query} site:linkedin.com/in`;

    return exa.searchAndContents(fullQuery, {
      type: "auto",
      numResults: 6,
      summary: true
    });
  });

  const results = await Promise.all(searches);
  const all = results.flatMap((result) => result.results);
  const seen = new Set<string>();

  return all
    .filter((result) => {
      if (!result.url.includes("linkedin.com/in/")) {
        return false;
      }

      const key = normalizeLinkedInUrl(result.url);
      if (seen.has(key)) {
        return false;
      }

      seen.add(key);
      return true;
    })
    .slice(0, 10);
}
