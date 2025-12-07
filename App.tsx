import React, { useState, useEffect } from 'react';
import { AppStage, AnalysisResult, QuestionData, HistoryItem } from './types';
import { generateAssessmentQuestions, analyzeSuccessLevel, checkSufficiencyAndGenerateMore } from './services/geminiService';
import { Button } from './components/Button';
import { VoiceInputButton } from './components/VoiceInputButton';

// --- Icons (Material Symbols) ---
const Icon = ({ name, className = "" }: { name: string, className?: string }) => (
  <span className={`material-symbols-outlined ${className}`}>{name}</span>
);

const App: React.FC = () => {
  // --- State ---
  const [stage, setStage] = useState<AppStage>(AppStage.INTRO);
  
  // User Data
  const [age, setAge] = useState('');
  const [definition, setDefinition] = useState('');
  
  // Assessment State
  const [questions, setQuestions] = useState<QuestionData[]>([]);
  const [currentQuestionIndex, setCurrentQuestionIndex] = useState(0);
  const [answers, setAnswers] = useState<any[]>([]); 
  const [currentAnswer, setCurrentAnswer] = useState<any>(null);
  const [otherText, setOtherText] = useState('');
  
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [sufficiencyCheckCount, setSufficiencyCheckCount] = useState(0); // Limit verification rounds

  // Load history from local storage
  useEffect(() => {
    const saved = localStorage.getItem('successometer_history');
    if (saved) {
      try {
        setHistory(JSON.parse(saved));
      } catch (e) {
        console.error("Failed to load history");
      }
    }

    // Auto-load drafts
    const savedDefinition = localStorage.getItem('successometer_definition_draft');
    if (savedDefinition && stage === AppStage.INTRO) {
      setDefinition(savedDefinition);
    }
    const savedAge = localStorage.getItem('successometer_age_draft');
    if (savedAge && stage === AppStage.INTRO) {
      setAge(savedAge);
    }
  }, []);

  // Auto-save drafts
  useEffect(() => {
    localStorage.setItem('successometer_definition_draft', definition);
  }, [definition]);
  
  useEffect(() => {
    localStorage.setItem('successometer_age_draft', age);
  }, [age]);

  const saveToHistory = (res: AnalysisResult) => {
    const newItem: HistoryItem = {
      ...res,
      id: Date.now().toString(),
      dateStr: new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
      timestamp: Date.now()
    };
    const updated = [newItem, ...history];
    setHistory(updated);
    localStorage.setItem('successometer_history', JSON.stringify(updated));
    // Clear drafts on successful completion
    localStorage.removeItem('successometer_definition_draft');
    localStorage.removeItem('successometer_age_draft');
  };

  const currentQ = questions[currentQuestionIndex];

  // Initialize current answer when question changes
  useEffect(() => {
    if (!currentQ) return;
    if (answers[currentQuestionIndex] !== undefined) {
      setCurrentAnswer(answers[currentQuestionIndex]);
    } else {
      if (currentQ.type === 'scale') setCurrentAnswer(5);
      else if (currentQ.type === 'multi_choice') setCurrentAnswer([]);
      else setCurrentAnswer(null);
    }
    setOtherText('');
    setInterimTranscript('');
  }, [currentQuestionIndex, currentQ]);


  // --- Logic Handlers ---

  const handleStart = () => {
    if (!age.trim() || parseInt(age, 10) < 12) return;
    setStage(AppStage.DEFINITION);
  };
  
  const handleViewHistory = () => setStage(AppStage.HISTORY);

  const handleRestart = () => {
    setStage(AppStage.INTRO);
    setTimeout(() => {
      setDefinition('');
      setAge('');
      localStorage.removeItem('successometer_definition_draft'); 
      localStorage.removeItem('successometer_age_draft');
      setQuestions([]);
      setCurrentQuestionIndex(0);
      setAnswers([]);
      setCurrentAnswer(null);
      setResult(null);
      setErrorMsg('');
      setOtherText('');
      setInterimTranscript('');
      setSufficiencyCheckCount(0); // Reset counter
    }, 300);
  };

  const handleDefinitionSubmit = async () => {
    if (!definition.trim()) return;
    setStage(AppStage.GENERATING_QUESTIONS);
    try {
      const generatedQuestions = await generateAssessmentQuestions(definition, age);
      setQuestions(generatedQuestions);
      setStage(AppStage.ASSESSMENT);
    } catch (e) {
      setErrorMsg("Connection interrupted. Please retry.");
      setStage(AppStage.ERROR);
    }
  };

  const performAnalysis = async (finalQuestions: QuestionData[], finalAnswers: any[]) => {
    setStage(AppStage.ANALYZING);
    try {
      const analysis = await analyzeSuccessLevel(definition, age, finalQuestions, finalAnswers);
      setResult(analysis);
      saveToHistory(analysis);
      setStage(AppStage.RESULT);
    } catch (e) {
      setErrorMsg("Analysis failed. Please retry.");
      setStage(AppStage.ERROR);
    }
  };

  const handleNextQuestion = async () => {
    let finalAnswer = currentAnswer;
    if (otherText.trim()) {
      if (Array.isArray(finalAnswer)) {
        finalAnswer = [...finalAnswer, `Other: ${otherText}`];
      } else {
        finalAnswer = `Other: ${otherText}`;
      }
    }

    // Validation
    if (finalAnswer === null || finalAnswer === '' || (Array.isArray(finalAnswer) && finalAnswer.length === 0 && !otherText)) return;

    const newAnswers = [...answers];
    newAnswers[currentQuestionIndex] = finalAnswer;
    setAnswers(newAnswers);

    if (currentQuestionIndex < questions.length - 1) {
      // Just move to next question
      setCurrentQuestionIndex(prev => prev + 1);
    } else {
      // Last question answered. Check sufficiency.
      if (sufficiencyCheckCount >= 2) {
        // Limit reached, force analysis
        await performAnalysis(questions, newAnswers);
        return;
      }

      setStage(AppStage.CHECKING_SUFFICIENCY);
      try {
        const sufficiencyResult = await checkSufficiencyAndGenerateMore(definition, age, questions, newAnswers);
        
        if (sufficiencyResult.sufficient) {
          // AI is happy, proceed to analysis
          await performAnalysis(questions, newAnswers);
        } else if (sufficiencyResult.newQuestions && sufficiencyResult.newQuestions.length > 0) {
          // AI wants more info, increment counter
          setSufficiencyCheckCount(prev => prev + 1);

          const nextIndex = questions.length;
          // Assign unique IDs to new questions to avoid key collisions if AI restarts IDs
          const newQsWithIds = sufficiencyResult.newQuestions.map((q, i) => ({
             ...q, 
             id: Date.now() + i
          }));
          
          setQuestions([...questions, ...newQsWithIds]);
          setCurrentQuestionIndex(nextIndex);
          setStage(AppStage.ASSESSMENT);
        } else {
          // Fallback
          await performAnalysis(questions, newAnswers);
        }
      } catch (e) {
        // If check fails, just proceed to analysis
        await performAnalysis(questions, newAnswers);
      }
    }
  };

  const loadHistoricalResult = (item: HistoryItem) => {
    setResult(item);
    setStage(AppStage.RESULT);
  };

  const toggleMultiChoice = (option: string) => {
    const currentIsArray = Array.isArray(currentAnswer);

    if (currentIsArray && currentAnswer.includes(option)) {
      setCurrentAnswer(currentAnswer.filter((o: string) => o !== option));
    } else if (currentIsArray) {
      setCurrentAnswer([...currentAnswer, option]);
    } else {
      // If it's not an array (e.g., it was null), initialize it as an array with the option.
      setCurrentAnswer([option]);
    }
  };

  // --- UI Renders ---

  const Header = () => (
    <nav className="fixed top-0 left-0 right-0 p-6 z-50 flex justify-between items-center bg-gradient-to-b from-black/80 to-transparent">
      <div className="pointer-events-auto flex items-center gap-2">
        <div className="w-2 h-2 bg-[#D4AF37] rotate-45"></div>
        <span className="text-white font-manrope font-bold tracking-[0.2em] text-xs uppercase">Grankers Team</span>
      </div>
      <div className="pointer-events-auto flex items-center gap-4">
        {stage !== AppStage.INTRO && stage !== AppStage.HISTORY && (
          <button onClick={handleViewHistory} className="text-zinc-500 hover:text-[#D4AF37] transition-colors">
            <Icon name="history" className="text-xl" />
          </button>
        )}
      </div>
    </nav>
  );

  const renderIntro = () => {
    const isAgeValid = age && parseInt(age, 10) >= 12;
    const showAgeError = age && parseInt(age, 10) > 0 && parseInt(age, 10) < 12;

    return (
      <div className="flex flex-col min-h-[calc(100vh-4rem)]">
        <div className="flex-grow flex flex-col items-center justify-center text-center px-4">
          <div className="mb-8 w-px h-24 bg-gradient-to-b from-transparent via-[#D4AF37] to-transparent opacity-50"></div>
          
          <h1 className="font-playfair text-5xl md:text-7xl lg:text-8xl text-white mb-6 tracking-tight">
            Successo<span className="gold-gradient">meter</span>
          </h1>
          
          <p className="font-manrope text-zinc-400 text-sm md:text-base max-w-md mx-auto leading-relaxed mb-12 tracking-wide">
            A simple tool to define your goals and measure your real progress.
          </p>

          <div className="flex flex-col gap-6 w-full max-w-xs">
            <div className="bg-zinc-900/50 border border-white/10 p-4 rounded-none">
              <label className="block text-zinc-500 text-[10px] uppercase tracking-widest font-bold mb-2">Enter Your Age</label>
              <input 
                  type="number" 
                  value={age} 
                  onChange={(e) => {
                    if (e.target.value === '' || parseInt(e.target.value, 10) >= 0) {
                        setAge(e.target.value);
                    }
                  }}
                  min="12"
                  placeholder="e.g. 24"
                  className="w-full bg-transparent text-center text-white font-playfair text-3xl focus:outline-none placeholder-zinc-700"
                  autoFocus
              />
              {showAgeError && (
                <p className="text-red-500 text-xs mt-2 text-center animate-fade-in">You must be at least 12 years old.</p>
              )}
            </div>

            <Button onClick={handleStart} variant="gold" disabled={!isAgeValid}>
              Start
            </Button>
            {history.length > 0 && (
              <Button onClick={handleViewHistory} variant="obsidian">
                Archives
              </Button>
            )}
          </div>
        </div>
        <p className="w-full text-center font-manrope text-zinc-600 text-xs tracking-widest uppercase py-6">By Grankers Team</p>
      </div>
    );
  };

  const renderHistory = () => (
    <div className="w-full max-w-3xl mx-auto pt-24 px-6 animate-fade-in pb-12">
      <div className="flex items-center justify-between mb-12 border-b border-white/10 pb-6">
        <h2 className="font-playfair text-3xl text-white">Archives</h2>
        <Button onClick={handleRestart} variant="ghost" className="!px-0">
          <Icon name="close" />
        </Button>
      </div>

      <div className="grid gap-4">
        {history.map((item) => (
          <div key={item.id} onClick={() => loadHistoricalResult(item)} className="group cursor-pointer bg-zinc-900/40 border border-white/5 hover:border-[#D4AF37]/50 p-6 rounded-none transition-all duration-300">
            <div className="flex justify-between items-center">
              <div>
                <p className="text-[#D4AF37] text-xs font-bold tracking-widest uppercase mb-2">{item.dateStr}</p>
                <p className="text-zinc-300 font-playfair text-xl line-clamp-1 italic opacity-80 group-hover:opacity-100 transition-opacity">"{item.definitionSummary}"</p>
              </div>
              <div className="text-4xl font-playfair text-white group-hover:text-[#D4AF37] transition-colors">
                {item.score}
              </div>
            </div>
          </div>
        ))}
        {history.length === 0 && (
          <p className="text-zinc-500 text-center py-12 font-manrope">No assessments recorded.</p>
        )}
      </div>
    </div>
  );

  const renderDefinition = () => (
    <div className="w-full max-w-2xl mx-auto pt-32 px-6 flex flex-col h-full animate-fade-in">
      <h2 className="font-playfair text-4xl text-white mb-2">Define Success</h2>
      <p className="text-zinc-500 font-manrope text-sm tracking-wide mb-12 uppercase">In your own terms (Age: {age})</p>
      
      <div className="relative group">
        <textarea
          className="w-full h-64 bg-transparent border-b border-white/20 text-xl md:text-2xl text-white font-playfair placeholder-zinc-700 focus:outline-none focus:border-[#D4AF37] transition-all resize-none leading-relaxed p-4 pr-16"
          placeholder="I have achieved financial sovereignty, possess a physique capable of..."
          value={definition + interimTranscript}
          onChange={(e) => {
            setDefinition(e.target.value);
            setInterimTranscript('');
          }}
          autoFocus
        />
        <VoiceInputButton
          onTranscript={(text) => {
            setDefinition(prev => prev ? `${prev.trim()} ${text}`.trim() : text);
            setInterimTranscript('');
          }}
          onInterimTranscript={setInterimTranscript}
          className="absolute top-4 right-4"
        />
      </div>

      <div className="text-right mt-2 text-zinc-600 text-xs tracking-widest font-bold opacity-0 group-hover:opacity-100 transition-opacity">
        BE SPECIFIC
      </div>

      <div className="mt-12 flex justify-end">
        <Button onClick={handleDefinitionSubmit} disabled={!definition.trim()} variant="obsidian">
          Proceed <Icon name="arrow_forward" className="ml-2 text-sm" />
        </Button>
      </div>
    </div>
  );

  const renderAssessment = () => (
    <div className="w-full max-w-xl mx-auto pt-24 px-6 flex flex-col min-h-[85vh] animate-fade-in justify-between">
      <div>
        {/* Progress */}
        <div className="flex items-center gap-4 mb-12">
           <span className="text-[#D4AF37] font-bold text-lg font-playfair">0{currentQuestionIndex + 1}</span>
           <div className="h-px flex-grow bg-white/10">
             <div className="h-full bg-[#D4AF37]" style={{ width: `${((currentQuestionIndex + 1) / questions.length) * 100}%` }}></div>
           </div>
           <span className="text-zinc-600 font-bold text-xs">0{questions.length}</span>
        </div>

        {/* Question */}
        <div className="flex gap-4 items-start mb-12">
           <h3 className="text-2xl md:text-3xl text-white font-playfair leading-tight flex-grow">
             {currentQ.text}
           </h3>
        </div>

        {/* Inputs */}
        <div className="animate-fade-in">
          
          {currentQ.type === 'scale' && (
            <div className="py-8">
              <div className="flex justify-between items-end mb-8">
                <span className="text-zinc-500 text-xs tracking-[0.2em] uppercase">Level</span>
                <span className="text-[#D4AF37] text-6xl font-playfair">{currentAnswer}</span>
              </div>
              <input 
                type="range" 
                min="1" 
                max="10" 
                value={currentAnswer || 5} 
                onChange={(e) => setCurrentAnswer(parseInt(e.target.value))}
                className="w-full h-1 bg-zinc-800 rounded-none appearance-none cursor-pointer [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:h-8 [&::-webkit-slider-thumb]:bg-[#D4AF37] [&::-webkit-slider-thumb]:shadow-[0_0_15px_#D4AF37]"
              />
              <div className="flex justify-between mt-4 text-zinc-600 text-[10px] uppercase tracking-widest font-bold">
                <span>Lowest</span>
                <span>Highest</span>
              </div>
            </div>
          )}

          {(currentQ.type === 'choice' || currentQ.type === 'multi_choice') && (
            <div className="flex flex-col gap-3">
              {currentQ.options?.map((opt, i) => {
                 const isSel = currentQ.type === 'multi_choice' 
                  ? (Array.isArray(currentAnswer) && currentAnswer.includes(opt)) 
                  : currentAnswer === opt;
                 return (
                   <button 
                    key={i}
                    onClick={() => currentQ.type === 'multi_choice' ? toggleMultiChoice(opt) : setCurrentAnswer(opt)}
                    className={`text-left p-4 border transition-all duration-300 flex justify-between items-center group
                      ${isSel ? 'border-[#D4AF37] bg-[#D4AF37]/5' : 'border-white/10 hover:border-white/30 bg-transparent'}
                    `}
                   >
                     <span className={`font-manrope text-sm tracking-wide ${isSel ? 'text-white' : 'text-zinc-400 group-hover:text-zinc-200'}`}>{opt}</span>
                     {isSel && <div className="w-1.5 h-1.5 bg-[#D4AF37] rotate-45"></div>}
                   </button>
                 )
              })}
               <div className="relative mt-2">
                  <input
                      type="text"
                      placeholder="Other..."
                      value={otherText + interimTranscript}
                      onChange={(e) => {
                        setOtherText(e.target.value);
                        setInterimTranscript('');
                        if (currentQ.type === 'choice' && e.target.value) setCurrentAnswer("Other_Input_Active");
                      }}
                      className="w-full bg-transparent border-b border-white/10 py-3 pr-12 text-white placeholder-zinc-700 focus:border-[#D4AF37] outline-none text-sm transition-colors"
                  />
                  <VoiceInputButton
                    onTranscript={(text) => {
                      const newText = otherText ? `${otherText.trim()} ${text}`.trim() : text;
                      setOtherText(newText);
                      setInterimTranscript('');
                      if (currentQ.type === 'choice' && newText) {
                        setCurrentAnswer("Other_Input_Active");
                      }
                    }}
                    onInterimTranscript={setInterimTranscript}
                    className="absolute top-1/2 -translate-y-1/2 right-2"
                  />
               </div>
            </div>
          )}

          {currentQ.type === 'text' && (
            <div className="relative group">
              <textarea
                className="w-full h-40 bg-zinc-900/20 border border-white/10 p-4 pr-16 text-white font-manrope focus:border-[#D4AF37] focus:outline-none transition-colors resize-none"
                placeholder="Elaborate..."
                value={(currentAnswer || '') + interimTranscript}
                onChange={(e) => {
                  setCurrentAnswer(e.target.value);
                  setInterimTranscript('');
                }}
              />
               <VoiceInputButton 
                onTranscript={(text) => {
                  setCurrentAnswer((prev: any) => (prev ? `${prev.trim()} ${text}`.trim() : text));
                  setInterimTranscript('');
                }}
                onInterimTranscript={setInterimTranscript}
                className="absolute top-4 right-4"
              />
            </div>
          )}

        </div>
      </div>

      <div className="py-8 flex gap-4 border-t border-white/5">
        <Button 
          variant="ghost" 
          onClick={() => currentQuestionIndex > 0 ? setCurrentQuestionIndex(p => p - 1) : null}
          disabled={currentQuestionIndex === 0}
          className="flex-1"
        >
          Back
        </Button>
        <Button 
          variant="gold" 
          onClick={handleNextQuestion}
          className="flex-1"
          disabled={
            (currentQ.type === 'text' && !currentAnswer) || 
            (currentQ.type === 'choice' && !currentAnswer && !otherText) ||
            (currentQ.type === 'multi_choice' && (!Array.isArray(currentAnswer) || currentAnswer.length === 0) && !otherText)
          }
        >
          Next
        </Button>
      </div>
    </div>
  );

  const renderResult = () => {
    if (!result) return null;

    const copyToClipboard = () => {
      const text = `Successometer Score: ${result.score}/10\nMy Definition of Success: ${result.definitionSummary}`;
      navigator.clipboard.writeText(text);
      alert("Score and definition copied to clipboard.");
    };

    const downloadReport = () => {
      const content = `SUCCESSOMETER REPORT\nBy Grankers Team\n\n` +
      `USER PROFILE: Age ${age}\n` +
      `REFINED DEFINITION:\n${result.definitionSummary}\n\n` +
      `SCORE: ${result.score}/10\n\n` +
      `KEY IMPROVEMENTS:\n${result.improvements.map(i => `- ${i}`).join('\n')}\n\n` +
      `ANALYST FEEDBACK:\n${result.detailedFeedback}`;
      
      const blob = new Blob([content], { type: 'text/plain' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Successometer_Report_${Date.now()}.txt`;
      a.click();
    };

    return (
      <div className="w-full max-w-2xl mx-auto pt-20 px-6 pb-20 animate-fade-in">
        
        {/* Score Card */}
        <div className="relative bg-black border border-[#D4AF37]/30 p-8 md:p-12 text-center mb-12 overflow-hidden">
          <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-transparent via-[#D4AF37] to-transparent"></div>
          
          <p className="text-zinc-500 text-[10px] tracking-[0.3em] uppercase mb-6 font-bold">Success Index</p>
          <div className="inline-block relative">
             <h1 className="text-8xl md:text-9xl font-playfair text-white leading-none relative z-10">{result.score}</h1>
             <span className="absolute -top-4 -right-8 text-2xl text-zinc-600 font-manrope">/10</span>
             <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-32 h-32 bg-[#D4AF37] blur-[80px] opacity-20 pointer-events-none"></div>
          </div>
        </div>

        {/* Your Definition */}
        <div className="mb-12">
           <h3 className="font-playfair text-2xl text-white mb-6 flex items-center gap-3">
             <Icon name="format_quote" className="text-[#D4AF37]" />
             Your Refined Definition of Success
           </h3>
           <blockquote className="glass-panel p-6 border-l-2 border-[#D4AF37]">
             <p className="text-zinc-300 font-manrope italic leading-relaxed">
               "{result.definitionSummary}"
             </p>
           </blockquote>
           <div className="mt-6 flex flex-col sm:flex-row gap-4">
              <Button onClick={copyToClipboard} variant="obsidian" fullWidth>
                <Icon name="content_copy" className="text-base" /> Copy
              </Button>
              <Button 
                onClick={() => window.open('https://skool.com/grankers-team-2368', '_blank', 'noopener,noreferrer')} 
                variant="obsidian" 
                fullWidth
              >
                <Icon name="share" className="text-base" /> Share Results on Skool Group
              </Button>
           </div>
        </div>

        {/* Improvements */}
        <div className="mb-12">
           <h3 className="font-playfair text-2xl text-white mb-6 flex items-center gap-3">
             <Icon name="trending_up" className="text-[#D4AF37]" />
             Key Improvements
           </h3>
           <div className="grid gap-3">
             {result.improvements.map((imp, i) => (
               <div key={i} className="flex items-start gap-4 p-4 bg-zinc-900/40 border border-white/5">
                 <span className="text-[#D4AF37] font-bold text-lg font-playfair">0{i+1}</span>
                 <p className="text-zinc-300 font-manrope text-sm leading-relaxed">{imp}</p>
               </div>
             ))}
           </div>
        </div>

        {/* Detailed Feedback */}
        <div className="mb-12 glass-panel p-8 relative">
           <Icon name="format_quote" className="absolute top-4 left-4 text-4xl text-white/5" />
           <h3 className="font-playfair text-xl text-white mb-4">Analyst Feedback</h3>
           <p className="text-zinc-400 font-manrope leading-relaxed italic border-l-2 border-[#D4AF37] pl-4">
             {result.detailedFeedback}
           </p>
        </div>

        {/* Actions */}
        <div className="flex flex-col md:flex-row gap-4">
          <Button onClick={downloadReport} variant="obsidian" fullWidth>
            <Icon name="download" className="text-base" /> Report
          </Button>
          <Button onClick={handleRestart} variant="gold" fullWidth>
            Restart
          </Button>
        </div>
      </div>
    );
  };

  const renderLoader = (text: string) => (
    <div className="flex flex-col items-center justify-center min-h-[80vh]">
      <div className="w-16 h-1 bg-zinc-800 overflow-hidden mb-8">
        <div className="h-full bg-[#D4AF37] animate-[shimmer_1s_infinite]"></div>
      </div>
      <p className="font-manrope text-zinc-400 text-xs tracking-[0.3em] uppercase animate-pulse">{text}</p>
    </div>
  );

  const renderError = () => (
    <div className="flex flex-col items-center justify-center min-h-[80vh] text-center px-6">
      <Icon name="warning" className="text-4xl text-red-500 mb-4" />
      <h2 className="font-playfair text-3xl text-white mb-2">Error</h2>
      <p className="text-zinc-500 mb-8 max-w-sm">{errorMsg}</p>
      <Button onClick={handleRestart} variant="obsidian">Return Home</Button>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#09090b] text-zinc-100 selection:bg-[#D4AF37] selection:text-black">
      <Header />
      
      <main className="container mx-auto pb-12">
        {stage === AppStage.INTRO && renderIntro()}
        {stage === AppStage.HISTORY && renderHistory()}
        {stage === AppStage.DEFINITION && renderDefinition()}
        {stage === AppStage.GENERATING_QUESTIONS && renderLoader("Calibrating Assessment...")}
        {stage === AppStage.ASSESSMENT && renderAssessment()}
        {stage === AppStage.CHECKING_SUFFICIENCY && renderLoader("Verifying completeness...")}
        {stage === AppStage.ANALYZING && renderLoader("Analyzing Results...")}
        {stage === AppStage.RESULT && renderResult()}
        {stage === AppStage.ERROR && renderError()}
      </main>
    </div>
  );
};

export default App;