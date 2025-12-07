export enum AppStage {
  INTRO = 'INTRO',
  HISTORY = 'HISTORY',
  DEFINITION = 'DEFINITION',
  GENERATING_QUESTIONS = 'GENERATING_QUESTIONS',
  ASSESSMENT = 'ASSESSMENT',
  CHECKING_SUFFICIENCY = 'CHECKING_SUFFICIENCY',
  ANALYZING = 'ANALYZING',
  RESULT = 'RESULT',
  ERROR = 'ERROR'
}

export interface AnalysisResult {
  definitionSummary: string;
  score: number;
  improvements: string[];
  detailedFeedback: string;
  timestamp?: number;
}

export interface HistoryItem extends AnalysisResult {
  id: string;
  dateStr: string;
}

export type QuestionType = 'scale' | 'choice' | 'multi_choice' | 'text';

export interface QuestionData {
  id: number;
  text: string;
  type: QuestionType;
  options?: string[]; // Only for choice/multi_choice
}

export interface AnswerData {
  questionId: number;
  answer: string | number | string[];
}

export interface SufficiencyCheckResult {
  sufficient: boolean;
  newQuestions?: QuestionData[];
}
