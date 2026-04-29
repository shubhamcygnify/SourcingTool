# Build: Cygnify Sourcing Agent (Bare MVP)

## What it does

A single-page Next.js app. User pastes a job description, call notes, and skills. The app uses Gemini to extract key requirements, then uses Exa API to find the top 10 matching candidate LinkedIn profiles. Displays them as a clean ranked list with match reasoning.

That's it. No database. No auth. No ATS integration. Just input → AI → results.

## Tech stack

- Next.js 14 (App Router, TypeScript, `src/` dir)
- Tailwind CSS + shadcn/ui
- Google Gemini API (`@google/generative-ai`) — model: `gemini-2.5-flash`
- Exa API (`exa-js`) — neural web search
- No database. All state in React. No auth.

## Setup

```bash
npx create-next-app@latest cygnify-sourcing --typescript --tailwind --eslint --app --src-dir --import-alias "@/*"
cd cygnify-sourcing
npm install @google/generative-ai exa-js
npx shadcn-ui@latest init
npx shadcn-ui@latest add button card input label textarea badge separator skeleton
```

## Env vars (`.env.local`)

```
GEMINI_API_KEY=your-gemini-key
EXA_API_KEY=your-exa-key
```

## File structure (only these files)

```
src/
├── app/
│   ├── layout.tsx          # Root layout
│   ├── page.tsx            # The entire app — input form + results
│   └── api/
│       └── search/
│           └── route.ts    # Single API route: takes input, returns candidates
├── lib/
│   ├── gemini.ts           # Gemini client (2 functions)
│   └── exa.ts              # Exa client (1 function)
```

That's 5 files total (excluding layout boilerplate).

## API route: `src/app/api/search/route.ts`

Single POST endpoint. Does everything:

```
Input (JSON body):
{
  "jd": "Full job description text...",
  "notes": "Call notes, hiring manager preferences, etc...",
  "skills": "React, TypeScript, system design, leadership...",
  "location": "Singapore" // optional
}

Output (JSON):
{
  "roleTitle": "Senior Frontend Engineer",
  "extractedSkills": ["React", "TypeScript", "System Design", "Leadership", "Performance Optimization"],
  "candidates": [
    {
      "rank": 1,
      "name": "Jane Doe",
      "headline": "Staff Engineer at Stripe",
      "linkedinUrl": "https://linkedin.com/in/janedoe",
      "location": "Singapore",
      "matchScore": 92,
      "matchReason": "10+ years React/TS, led frontend platform team at Stripe, system design expertise evident from blog posts",
      "skills": ["React", "TypeScript", "System Design", "Leadership"]
    },
    ...10 total
  ]
}
```

### Logic inside the route (step by step):

**Step 1 — Gemini extracts requirements:**

Call Gemini with this prompt:
```
Given this job description, call notes, and skills, extract a structured search profile.

JD: {jd}
Call Notes: {notes}
Skills/Constraints: {skills}

Return JSON:
{
  "roleTitle": "the job title",
  "mustHaveSkills": ["skill1", "skill2", ...],
  "niceToHaveSkills": ["skill1", ...],
  "seniorityLevel": "junior|mid|senior|staff|lead",
  "industryContext": "brief context about what kind of company/team",
  "searchQueries": [
    "3 different search query strings optimized for finding people on LinkedIn with these skills"
  ]
}
```

Use `responseMimeType: "application/json"` so Gemini returns valid JSON directly.

**Step 2 — Exa searches for candidates:**

Run the 3 `searchQueries` from step 1 in parallel using `Promise.all`. For each query:

```typescript
exa.searchAndContents(query + " site:linkedin.com/in", {
  type: "auto",
  numResults: 10,
  summary: true,
})
```

If a `location` was provided, append it to each query.

Merge all results. Deduplicate by URL (normalize URLs: strip trailing slash, query params, www). Keep only results where URL contains `linkedin.com/in/`. Cap at 20 unique results.

**Step 3 — Gemini ranks and scores:**

Send the deduplicated Exa results to Gemini with this prompt:
```
You are ranking LinkedIn profiles for a "{roleTitle}" role.

Requirements:
- Must-have skills: {mustHaveSkills}
- Nice-to-have: {niceToHaveSkills}
- Seniority: {seniorityLevel}
- Context: {industryContext}

Here are the candidate profiles found:
{for each result: URL, title, summary}

Return the TOP 10 best matches as JSON array, ranked by fit:
[{
  "rank": 1,
  "name": "extracted full name",
  "headline": "their professional headline",
  "linkedinUrl": "the linkedin URL",
  "location": "their location or Unknown",
  "matchScore": 0-100,
  "matchReason": "1-2 sentences explaining why they're a good fit",
  "skills": ["matched skills from the requirements"]
}]

Be strict. Only include people who are genuinely a good match. If fewer than 10 qualify, return fewer.
```

Return the result as the API response.

## `src/lib/gemini.ts`

```typescript
import { GoogleGenerativeAI } from "@google/generative-ai";

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY!);

const model = genAI.getGenerativeModel({
  model: "gemini-2.5-flash",
  generationConfig: { responseMimeType: "application/json" },
});

export async function askGemini<T>(prompt: string): Promise<T> {
  const result = await model.generateContent(prompt);
  return JSON.parse(result.response.text()) as T;
}
```

That's the entire file. One export. All Gemini calls in the app use `askGemini<T>(prompt)`.

## `src/lib/exa.ts`

```typescript
import Exa from "exa-js";

const exa = new Exa(process.env.EXA_API_KEY!);

export async function searchLinkedInProfiles(queries: string[], location?: string) {
  const searches = queries.map((q) => {
    const fullQuery = location ? `${q} ${location} site:linkedin.com/in` : `${q} site:linkedin.com/in`;
    return exa.searchAndContents(fullQuery, {
      type: "auto",
      numResults: 10,
      summary: true,
    });
  });

  const results = await Promise.all(searches);
  const all = results.flatMap((r) => r.results);

  // Deduplicate by normalized URL, keep only LinkedIn profiles
  const seen = new Set<string>();
  return all.filter((r) => {
    if (!r.url.includes("linkedin.com/in/")) return false;
    const key = r.url.replace(/\/+$/, "").split("?")[0].toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
```

That's the entire file. One export.

## `src/app/page.tsx` — The entire frontend

Single page with two states: **input form** and **results**.

### Input form state:
- Big textarea: "Paste Job Description" (full width, 8 rows)
- Medium textarea: "Call Notes / Hiring Manager Preferences" (full width, 4 rows) — optional
- Text input: "Key Skills" with placeholder "e.g. React, Python, system design, leadership"
- Text input: "Location Preference" with placeholder "e.g. Singapore, Remote" — optional
- Big "Find Candidates" button
- Loading state: show skeleton cards with "Searching with Exa..." → "Ranking with AI..." text

### Results state:
- Header: Role title + extracted skills as badges
- "← Search Again" button to go back to form
- List of 10 candidate cards (numbered 1-10)

### Each candidate card:
- Left side: Rank number (big, bold), Name (bold), Headline (gray), Location
- Right side: Match score as circular badge (green ≥80, yellow ≥60, red <60)
- Below: Match reason text (italic)
- Below: Matched skills as small badges
- LinkedIn button: links to `linkedinUrl`, opens in new tab, styled as primary button with LinkedIn icon (just use text "View LinkedIn →")
- Use shadcn Card component. Clean, minimal spacing.

### Important UX:
- The form keeps its values when you go back (store in state, don't reset)
- Show a toast/alert if API returns an error
- The "Find Candidates" button shows a spinner while loading
- Results should feel instant-ish — show the results area as soon as we have them, no page transition
- Total page should look clean and professional. White background, max-width 800px centered.

## Critical implementation notes for Codex:

1. **Only 5 source files matter.** Don't create anything else. No database, no auth, no middleware, no extra components.
2. **Gemini JSON mode.** Always use `responseMimeType: "application/json"` — this means Gemini returns pure JSON, no markdown wrapping, no need to regex-parse.
3. **Exa `site:linkedin.com/in`** — Always append this to queries so we only get LinkedIn profile pages, not job posts or company pages.
4. **All processing happens in the single API route.** The frontend just sends the form data and renders the response. Zero client-side AI logic.
5. **Use `"use client"` on page.tsx** since it has form state and interactivity.
6. **Keep the code DRY.** The two lib files are ~20 lines each. The API route is ~80 lines. The page component is ~150 lines. Total app should be under 300 lines of actual code.
7. **No over-engineering.** No custom hooks, no context providers, no state management libraries. Just `useState` and `fetch`.
