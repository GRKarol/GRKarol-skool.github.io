import { GoogleGenAI, Type, GenerateContentResponse } from "@google/genai";
import { AnalysisResult, QuestionData, SufficiencyCheckResult } from "../types";

// This function runs on the server, not in the browser.
// The API key is safely accessed from environment variables.

const apiKey = process.env.GEMINI_API_KEY;

if (!apiKey) {
  throw new Error("GEMINI_API_KEY environment variable not set.");
}

const ai = new GoogleGenAI({ apiKey });
const model = 'gemini-2.5-flash';

// Helper to handle transient "Model overloaded" (503) errors
const callWithRetry = async <T>(fn: () => Promise<T>, retries = 3, delay = 2000): Promise<T> => {
  try {
    return await fn();
  } catch (error: any) {
    // Check for 503 or "overloaded" in message
    const isOverloaded = 
      error.status === 503 || 
      error.code === 503 || 
      (error.message && (error.message.includes('overloaded') || error.message.includes('503')));

    if (retries > 0 && isOverloaded) {
      console.warn(`Model overloaded. Retrying in ${delay}ms... (${retries} retries left)`);
      await new Promise(resolve => setTimeout(resolve, delay));
      return callWithRetry(fn, retries - 1, delay * 2);
    }
    throw error;
  }
};

// This is the Vercel Serverless Function handler
export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  const { endpoint, ...body } = req.body;

  try {
    let result;
    switch (endpoint) {
      case 'generateQuestions':
        result = await generateAssessmentQuestions(body.userDefinition, body.age);
        break;
      case 'checkSufficiency':
        result = await checkSufficiencyAndGenerateMore(body.definition, body.age, body.questions, body.answers);
        break;
      case 'analyze':
        result = await analyzeSuccessLevel(body.definition, body.age, body.questions, body.answers);
        break;
      default:
        return res.status(400).json({ error: 'Invalid endpoint' });
    }
    return res.status(200).json(result);
  } catch (error: any) {
    console.error(`Error in endpoint /api/gemini/${endpoint}:`, error);
    return res.status(500).json({ error: `An internal error occurred: ${error.message}` });
  }
}

// --- Internal logic (moved from the original geminiService.ts) ---

const generateAssessmentQuestions = async (userDefinition: string, age: string): Promise<QuestionData[]> => {
  const prompt = `
      The user (Age: ${age}) has defined success as: "${userDefinition}".
      Your goal is to create assessment questions to measure the user's CURRENT, ACTUAL level of success based on their definition. The result should be a real-time snapshot, not a plan for the future.
      CRITICAL INSTRUCTIONS:
      1.  **Focus on the Present and Past:** Questions must be about the user's current situation, recent actions, and tangible results.
      2.  **NO Future Questions:** Do NOT ask about future plans, intentions, or what they "will do".
      3.  **Action-Oriented:** Frame questions to uncover evidence of their progress. For example, instead of "Do you want to be fit?", ask "On a scale of 1-10, how would you rate your physical fitness today?" or "How many times did you exercise last week?".
      4.  **Age Context:** Tailor questions to be realistic for a person of age ${age}.
      5.  **Question Quantity:** Generate between 6 and 10 high-value questions to cover all key aspects of their definition.
      Mix the question types ('scale', 'choice', 'multi_choice', 'text').
      Output strictly a JSON array of objects fitting the schema.
    `;

    const response = await callWithRetry<GenerateContentResponse>(() => ai.models.generateContent({
      model,
      contents: prompt,
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              id: { type: Type.INTEGER },
              text: { type: Type.STRING },
              type: { type: Type.STRING, enum: ['scale', 'choice', 'multi_choice', 'text'] },
              options: { type: Type.ARRAY, items: { type: Type.STRING } }
            },
            required: ["id", "text", "type"]
          },
        },
      },
    }));

    const text = response.text;
    if (!text) throw new Error("No response from AI");
    return JSON.parse(text);
};

const checkSufficiencyAndGenerateMore = async (
  definition: string,
  age: string,
  questions: QuestionData[],
  answers: any[]
): Promise<SufficiencyCheckResult> => {
  let transcript = `User Profile: Age ${age}\nUser's Definition of Success: "${definition}"\n\nCurrent Q&A Session:\n`;
    questions.forEach((q, i) => {
      if (answers[i] === undefined || answers[i] === null) return;
      let ansStr = Array.isArray(answers[i]) ? answers[i].join(', ') : String(answers[i]);
      transcript += `Q: ${q.text}\nA: ${ansStr}\n---\n`;
    });

    const prompt = `
      You are a rigorous success auditor. Review the user's transcript above.
      Goal: Determine if you have enough information to assign a highly accurate success score (1-10) based on their CURRENT, ACTUAL situation.
      If you are unsure about any key area, or if the user gave vague answers, generate 1 to 3 "follow-up" questions to dig deeper.
      CRITICAL: These follow-up questions must also focus on the present or recent past. Do NOT ask about future plans. They must clarify their current state.
      If you have enough information, set 'sufficient' to true and newQuestions to an empty array or null.
      Output JSON.
    `;

    const response = await callWithRetry<GenerateContentResponse>(() => ai.models.generateContent({
      model,
      contents: [{ text: transcript }, { text: prompt }],
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            sufficient: { type: Type.BOOLEAN },
            newQuestions: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  id: { type: Type.INTEGER },
                  text: { type: Type.STRING },
                  type: { type: Type.STRING, enum: ['scale', 'choice', 'multi_choice', 'text'] },
                  options: { type: Type.ARRAY, items: { type: Type.STRING } }
                },
                required: ["id", "text", "type"]
              }
            }
          },
          required: ["sufficient"]
        },
      },
    }));

    const text = response.text;
    if (!text) throw new Error("No sufficiency check response");
    return JSON.parse(text);
};

const analyzeSuccessLevel = async (
  definition: string,
  age: string,
  questions: QuestionData[],
  answers: any[]
): Promise<AnalysisResult> => {
  let transcript = `User Profile: Age ${age}\nUser's Definition of Success: "${definition}"\n\nAssessment Transcript:\n`;
    questions.forEach((q, i) => {
      let ansStr = Array.isArray(answers[i]) ? answers[i].join(', ') : String(answers[i]);
      transcript += `Question (${q.type}): ${q.text}\nAnswer: ${ansStr}\n---\n`;
    });

    const prompt = `
      You are a high-level success coach and analyst.
      Analyze the transcript of the user's answers against their own definition of success.
      Context: The user is ${age} years old. Evaluate their success and the realism of their goals based on what is legally and physically possible and expected for this age group.
      Task:
      1. Rephrase and improve the user's original definition of success. Correct any grammar or spelling mistakes, and make it sound more profound and well-written in English, while preserving the original intent. This will be shown back to the user as their refined definition.
      2. Identify 3 specific, actionable areas requiring improvement.
      3. Assign a strict, honest score from 1 to 10. 1 is just starting, 10 is absolute mastery/completion. Be realistic.
      4. Provide a detailed feedback paragraph (approx 50-80 words). Be encouraging but firm and analytical.
      Important: The output MUST be in English.
    `;

    const response = await callWithRetry<GenerateContentResponse>(() => ai.models.generateContent({
      model,
      contents: [{ text: transcript }, { text: prompt }],
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            definitionSummary: { type: Type.STRING },
            score: { type: Type.INTEGER },
            improvements: { type: Type.ARRAY, items: { type: Type.STRING } },
            detailedFeedback: { type: Type.STRING }
          },
          required: ["definitionSummary", "score", "improvements", "detailedFeedback"]
        },
      },
    }));

    const text = response.text;
    if (!text) throw new Error("No analysis generated");
    return JSON.parse(text);
};
