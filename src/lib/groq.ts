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
  example: string
) {
  const client = getClient();
  const messages = [
    {
      role: "system" as const,
      content: `${systemPrompt} JSON only. Example: ${example}`
    },
    { role: "user" as const, content: prompt }
  ];

  for (const temperature of [0.1, 0.000001]) {
    try {
      const response = await client.chat.completions.create({
        model: groqModel,
        temperature,
        max_completion_tokens: 700,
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
    "Keys: roleTitle, mustHaveSkills, niceToHaveSkills, seniorityLevel, industryContext, searchQueries.",
    '{"roleTitle":"Senior Frontend Engineer","mustHaveSkills":["React","TypeScript"],"niceToHaveSkills":["Next.js"],"seniorityLevel":"senior","industryContext":"B2B SaaS product team","searchQueries":["Senior Frontend Engineer React TypeScript LinkedIn","Frontend Engineer Next.js React SaaS LinkedIn"]}'
  );
}
