import { AnalysisResult, QuestionData, SufficiencyCheckResult } from "../types";

// Helper function to handle API requests to our own backend
const fetchFromApi = async (endpoint: string, body: object) => {
  try {
    const response = await fetch(`/api/gemini`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ endpoint, ...body }),
    });

    if (!response.ok) {
      const errorData = await response.json();
      throw new Error(errorData.error || `Request failed with status ${response.status}`);
    }

    return await response.json();
  } catch (error) {
    console.error(`Error fetching from /api/gemini/${endpoint}:`, error);
    throw error;
  }
};

export const generateAssessmentQuestions = async (userDefinition: string, age: string): Promise<QuestionData[]> => {
  return fetchFromApi('generateQuestions', { userDefinition, age });
};

export const checkSufficiencyAndGenerateMore = async (
  definition: string,
  age: string,
  questions: QuestionData[],
  answers: any[]
): Promise<SufficiencyCheckResult> => {
   try {
    const result = await fetchFromApi('checkSufficiency', { definition, age, questions, answers });
    return result;
  } catch (error) {
    // If the check fails for any reason, default to being sufficient to not block the user.
    console.warn("Sufficiency check failed, defaulting to sufficient=true");
    return { sufficient: true };
  }
};

export const analyzeSuccessLevel = async (
  definition: string,
  age: string,
  questions: QuestionData[],
  answers: any[]
): Promise<AnalysisResult> => {
  return fetchFromApi('analyze', { definition, age, questions, answers });
};
