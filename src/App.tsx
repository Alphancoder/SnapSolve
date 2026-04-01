/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useEffect } from 'react';
import { GoogleGenAI, GenerateContentResponse, ThinkingLevel } from "@google/genai";
import { 
  Camera, 
  Upload, 
  Send, 
  Loader2, 
  CheckCircle2, 
  ChevronRight, 
  Copy, 
  RotateCcw, 
  Sparkles,
  X,
  Image as ImageIcon,
  History as HistoryIcon,
  User as UserIcon,
  LogOut,
  Download,
  Plus,
  Trash2,
  CreditCard,
  Crown,
  FileText
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import ReactMarkdown from 'react-markdown';
import { Toaster, toast } from 'react-hot-toast';
import jsPDF from 'jspdf';
import html2canvas from 'html2canvas';

import { 
  auth, 
  db, 
  googleProvider, 
  signInWithPopup, 
  signOut, 
  onAuthStateChanged, 
  doc, 
  setDoc, 
  getDoc, 
  collection, 
  query, 
  where, 
  orderBy, 
  onSnapshot, 
  addDoc, 
  serverTimestamp,
  Timestamp,
  FirebaseUser
} from './firebase';
import { cn } from './lib/utils';

// Constants
const FREE_LIMIT = 3;
const SYSTEM_PROMPT = "You are a friendly tutor. Solve the homework step by step in a very simple way. Explain like the student is 12 years old. Structure your response with these exact headers: \n\n🧠 What is the problem?\n🪜 Step-by-step solution\n✅ Final answer\n💡 Simple explanation";

type Screen = 'home' | 'loading' | 'result' | 'paywall' | 'history' | 'auth';

interface SolveResult {
  id?: string;
  text: string;
  originalInput: {
    text?: string;
    image?: string;
  };
  isCombined?: boolean;
}

interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  isPremium: boolean;
  createdAt: any;
}

interface HistoryItem {
  id: string;
  uid: string;
  inputText?: string;
  inputImage?: string;
  resultText: string;
  isCombined?: boolean;
  createdAt: Timestamp;
}

interface CombinedExercise {
  id: string;
  text: string;
  image: string | null;
}

export default function App() {
  const [screen, setScreen] = useState<Screen>('home');
  const [user, setUser] = useState<FirebaseUser | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [isAuthReady, setIsAuthReady] = useState(false);
  
  // Input states
  const [inputText, setInputText] = useState('');
  const [selectedImage, setSelectedImage] = useState<string | null>(null);
  const [combinedExercises, setCombinedExercises] = useState<CombinedExercise[]>([]);
  const [isCombineMode, setIsCombineMode] = useState(false);
  
  // App states
  const [solveCount, setSolveCount] = useState(0);
  const [result, setResult] = useState<SolveResult | null>(null);
  const [isSimplerMode, setIsSimplerMode] = useState(false);
  
  const fileInputRef = useRef<HTMLInputElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);

  // Auth Listener
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      try {
        setUser(currentUser);
        if (currentUser) {
          // Fetch or create profile
          const userDoc = await getDoc(doc(db, 'users', currentUser.uid));
          if (userDoc.exists()) {
            setProfile(userDoc.data() as UserProfile);
          } else {
            const newProfile: UserProfile = {
              uid: currentUser.uid,
              email: currentUser.email || '',
              displayName: currentUser.displayName || 'Student',
              isPremium: false,
              createdAt: serverTimestamp()
            };
            await setDoc(doc(db, 'users', currentUser.uid), newProfile);
            setProfile(newProfile);
          }
        } else {
          setProfile(null);
          setHistory([]);
        }
      } catch (error) {
        console.error("Auth profile error:", error);
        toast.error("Failed to load profile. Please refresh.");
      } finally {
        setIsAuthReady(true);
      }
    });
    return () => unsubscribe();
  }, []);

  // History Listener
  useEffect(() => {
    if (user) {
      const q = query(
        collection(db, 'history'),
        where('uid', '==', user.uid)
      );
      const unsubscribe = onSnapshot(q, (snapshot) => {
        const items = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as any));
        // Sort client-side to avoid index requirement
        items.sort((a: any, b: any) => {
          const dateA = a.createdAt?.toDate?.() || new Date(0);
          const dateB = b.createdAt?.toDate?.() || new Date(0);
          return dateB.getTime() - dateA.getTime();
        });
        setHistory(items);
        setSolveCount(items.length);
      });
      return () => unsubscribe();
    }
  }, [user]);

  const handleLogin = async () => {
    try {
      await signInWithPopup(auth, googleProvider);
      toast.success('Welcome to SnapSolve!');
      setScreen('home');
    } catch (error) {
      console.error('Login error:', error);
      toast.error('Failed to login. Please try again.');
    }
  };

  const handleLogout = async () => {
    await signOut(auth);
    toast.success('Logged out successfully');
    setScreen('home');
  };

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => {
        if (isCombineMode) {
          const newEx: CombinedExercise = {
            id: Math.random().toString(36).substr(2, 9),
            text: '',
            image: reader.result as string
          };
          setCombinedExercises([...combinedExercises, newEx]);
        } else {
          setSelectedImage(reader.result as string);
        }
      };
      reader.readAsDataURL(file);
    }
  };

  const addExercise = () => {
    const newEx: CombinedExercise = {
      id: Math.random().toString(36).substr(2, 9),
      text: '',
      image: null
    };
    setCombinedExercises([...combinedExercises, newEx]);
  };

  const removeExercise = (id: string) => {
    setCombinedExercises(combinedExercises.filter(ex => ex.id !== id));
  };

  const updateExercise = (id: string, text: string) => {
    setCombinedExercises(combinedExercises.map(ex => ex.id === id ? { ...ex, text } : ex));
  };

  const solveProblem = async (simpler = false) => {
    if (!user) {
      setScreen('auth');
      return;
    }

    const isPremium = profile?.isPremium;
    if (!isPremium && solveCount >= FREE_LIMIT && screen !== 'result') {
      setScreen('paywall');
      return;
    }

    if (!isCombineMode && !inputText && !selectedImage) return;
    if (isCombineMode && combinedExercises.length === 0) return;

    setScreen('loading');
    setIsSimplerMode(simpler);

    try {
      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY || '' });
      
      let contents: any;
      const prompt = simpler 
        ? `${SYSTEM_PROMPT}\n\nMake the explanation even simpler than before. Use very basic words.`
        : SYSTEM_PROMPT;

      if (isCombineMode) {
        const parts: any[] = [{ text: prompt + "\n\nI have multiple exercises. Solve them all one by one." }];
        combinedExercises.forEach((ex, idx) => {
          parts.push({ text: `Exercise ${idx + 1}: ${ex.text}` });
          if (ex.image) {
            parts.push({ inlineData: { mimeType: "image/jpeg", data: ex.image.split(',')[1] } });
          }
        });
        contents = { parts };
      } else if (selectedImage) {
        const base64Data = selectedImage.split(',')[1];
        contents = {
          parts: [
            { text: prompt + (inputText ? `\n\nContext: ${inputText}` : "") },
            { inlineData: { mimeType: "image/jpeg", data: base64Data } }
          ]
        };
      } else {
        contents = prompt + `\n\nProblem: ${inputText}`;
      }

      const response: GenerateContentResponse = await ai.models.generateContent({
        model: "gemini-3-flash-preview",
        contents: contents,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          maxOutputTokens: 8192,
        }
      });

      const aiText = response.text || "Sorry, I couldn't solve that. Please try again.";
      
      // Save to History
      if (!simpler) {
        const historyData = {
          uid: user.uid,
          inputText: isCombineMode ? combinedExercises.map(e => e.text).join(' | ') : inputText,
          inputImage: isCombineMode ? null : selectedImage, // Only save single image for now to save space
          resultText: aiText,
          isCombined: isCombineMode,
          createdAt: serverTimestamp()
        };
        await addDoc(collection(db, 'history'), historyData);
      }

      setResult({
        text: aiText,
        originalInput: { text: inputText, image: selectedImage || undefined },
        isCombined: isCombineMode
      });
      
      setScreen('result');
    } catch (error) {
      console.error("Error solving problem:", error);
      setScreen('home');
      toast.error("Something went wrong. Please try again.");
    }
  };

  const downloadPDF = async () => {
    if (!resultRef.current) return;
    
    toast.loading('Generating PDF...', { id: 'pdf' });
    try {
      const canvas = await html2canvas(resultRef.current, {
        scale: 2,
        useCORS: true,
        logging: false,
        backgroundColor: '#ffffff'
      });
      
      const imgData = canvas.toDataURL('image/png');
      const pdf = new jsPDF('p', 'mm', 'a4');
      const imgProps = pdf.getImageProperties(imgData);
      const pdfWidth = pdf.internal.pageSize.getWidth();
      const pdfHeight = (imgProps.height * pdfWidth) / imgProps.width;
      
      pdf.addImage(imgData, 'PNG', 0, 0, pdfWidth, pdfHeight);
      pdf.save(`SnapSolve-${new Date().getTime()}.pdf`);
      toast.success('PDF downloaded!', { id: 'pdf' });
    } catch (error) {
      console.error('PDF error:', error);
      toast.error('Failed to generate PDF', { id: 'pdf' });
    }
  };

  const simulateUpgrade = async () => {
    if (!user) return;
    
    // Open the Stripe checkout link
    window.open('https://buy.stripe.com/test_dRmdRb0iSgAFdipgvc5os00', '_blank');
    
    toast.loading('Processing payment...', { id: 'stripe' });
    
    // Simulate Stripe delay for the demo (in real app, use webhooks)
    await new Promise(r => setTimeout(r, 3000));
    
    try {
      await setDoc(doc(db, 'users', user.uid), { isPremium: true }, { merge: true });
      setProfile(prev => prev ? { ...prev, isPremium: true } : null);
      toast.success('Welcome to Premium!', { id: 'stripe' });
      setScreen('home');
    } catch (error) {
      toast.error('Payment failed', { id: 'stripe' });
    }
  };

  const reset = () => {
    setInputText('');
    setSelectedImage(null);
    setCombinedExercises([]);
    setResult(null);
    setScreen('home');
    setIsSimplerMode(false);
  };

  if (!isAuthReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#FBFBFD]">
        <Loader2 className="animate-spin text-blue-600" size={48} />
      </div>
    );
  }

  // Force login to use the site
  if (!user && screen !== 'auth') {
    return (
      <div className="min-h-screen bg-[#FBFBFD] flex flex-col items-center justify-center p-6">
        <div className="max-w-md w-full text-center space-y-8">
          <div className="flex flex-col items-center gap-4">
            <div className="w-16 h-16 bg-blue-600 rounded-2xl flex items-center justify-center text-white shadow-xl">
              <Sparkles size={32} />
            </div>
            <h1 className="text-4xl font-black text-blue-600">SnapSolve</h1>
          </div>
          <div className="space-y-4">
            <h2 className="text-2xl font-bold">Please login to continue</h2>
            <p className="text-gray-500">You need an account to solve homework problems and track your progress.</p>
          </div>
          <button
            onClick={handleLogin}
            className="w-full flex items-center justify-center gap-3 bg-white border border-gray-200 text-gray-700 font-bold py-4 rounded-2xl shadow-sm hover:bg-gray-50 transition-all"
          >
            <img src="https://www.google.com/favicon.ico" className="w-5 h-5" alt="Google" />
            Continue with Google
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#FBFBFD] text-[#1D1D1F] font-sans selection:bg-blue-100">
      <Toaster position="top-center" />
      
      {/* Navigation Header */}
      <header className="sticky top-0 z-50 bg-white/80 backdrop-blur-md border-b border-gray-100">
        <div className="max-w-4xl mx-auto px-6 h-16 flex items-center justify-between">
          <div 
            className="flex items-center gap-2 cursor-pointer" 
            onClick={() => setScreen('home')}
          >
            <div className="w-8 h-8 bg-blue-600 rounded-lg flex items-center justify-center text-white">
              <Sparkles size={18} />
            </div>
            <span className="text-xl font-bold tracking-tight text-blue-600">SnapSolve</span>
          </div>

          <div className="flex items-center gap-4">
            {user ? (
              <>
                <button 
                  onClick={() => setScreen('history')}
                  className="p-2 text-gray-500 hover:bg-gray-100 rounded-full transition-colors"
                  title="History"
                >
                  <HistoryIcon size={22} />
                </button>
                <div className="flex items-center gap-2 pl-2 border-l border-gray-200">
                  <div className="w-8 h-8 rounded-full bg-blue-50 flex items-center justify-center text-blue-600 font-bold text-xs">
                    {user.displayName?.charAt(0) || 'S'}
                  </div>
                  <button 
                    onClick={handleLogout}
                    className="p-2 text-gray-400 hover:text-red-500 transition-colors"
                  >
                    <LogOut size={20} />
                  </button>
                </div>
              </>
            ) : (
              <button 
                onClick={() => setScreen('auth')}
                className="bg-blue-600 text-white px-4 py-2 rounded-full text-sm font-bold hover:bg-blue-700 transition-colors"
              >
                Login
              </button>
            )}
          </div>
        </div>
      </header>

      <div className="max-w-2xl mx-auto px-6 py-8 md:py-12">
        
        <AnimatePresence mode="wait">
          {/* Auth Screen */}
          {screen === 'auth' && (
            <motion.div
              key="auth"
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 1.1 }}
              className="flex flex-col items-center justify-center min-h-[60vh] space-y-8"
            >
              <div className="text-center space-y-4">
                <h2 className="text-4xl font-bold">Welcome Back</h2>
                <p className="text-gray-500">Sign in to save your progress and sync across devices.</p>
              </div>
              <button
                onClick={handleLogin}
                className="w-full max-w-xs flex items-center justify-center gap-3 bg-white border border-gray-200 text-gray-700 font-bold py-4 rounded-2xl shadow-sm hover:bg-gray-50 transition-all"
              >
                <img src="https://www.google.com/favicon.ico" className="w-5 h-5" alt="Google" />
                Continue with Google
              </button>
              <button onClick={() => setScreen('home')} className="text-gray-400 font-medium hover:text-gray-600">
                Continue as guest
              </button>
            </motion.div>
          )}

          {/* Home Screen */}
          {screen === 'home' && (
            <motion.div
              key="home"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              className="space-y-10"
            >
              <div className="text-center space-y-4">
                <h1 className="text-4xl md:text-5xl font-extrabold tracking-tight">
                  Scan your homework.
                </h1>
                <p className="text-lg md:text-xl text-gray-500 font-medium">
                  Understand it instantly with step-by-step AI explanations.
                </p>
              </div>

              {/* Mode Toggle */}
              <div className="flex p-1 bg-gray-100 rounded-2xl w-fit mx-auto">
                <button 
                  onClick={() => setIsCombineMode(false)}
                  className={cn(
                    "px-6 py-2 rounded-xl text-sm font-bold transition-all",
                    !isCombineMode ? "bg-white shadow-sm text-blue-600" : "text-gray-500"
                  )}
                >
                  Single Problem
                </button>
                <button 
                  onClick={() => {
                    if (!profile?.isPremium) {
                      setScreen('paywall');
                    } else {
                      setIsCombineMode(true);
                    }
                  }}
                  className={cn(
                    "px-6 py-2 rounded-xl text-sm font-bold transition-all flex items-center gap-2",
                    isCombineMode ? "bg-white shadow-sm text-blue-600" : "text-gray-500"
                  )}
                >
                  Combine Exercises
                  {!profile?.isPremium && <Crown size={14} className="text-amber-500" />}
                </button>
              </div>

              <div className="bg-white rounded-3xl p-8 shadow-sm border border-gray-100 space-y-6">
                {!isCombineMode ? (
                  <div className="space-y-4">
                    <div 
                      onClick={() => fileInputRef.current?.click()}
                      className={cn(
                        "relative group cursor-pointer border-2 border-dashed rounded-2xl p-10 transition-all flex flex-col items-center justify-center gap-4",
                        selectedImage ? "border-blue-400 bg-blue-50" : "border-gray-200 hover:border-blue-300 hover:bg-gray-50"
                      )}
                    >
                      <input 
                        type="file" 
                        ref={fileInputRef} 
                        className="hidden" 
                        accept="image/*" 
                        onChange={handleImageUpload}
                      />
                      
                      {selectedImage ? (
                        <div className="relative w-full aspect-video rounded-lg overflow-hidden shadow-md">
                          <img src={selectedImage} alt="Selected" className="w-full h-full object-cover" />
                          <button 
                            onClick={(e) => { e.stopPropagation(); setSelectedImage(null); }}
                            className="absolute top-2 right-2 bg-black/50 text-white p-1 rounded-full hover:bg-black/70 transition-colors"
                          >
                            <X size={16} />
                          </button>
                        </div>
                      ) : (
                        <>
                          <div className="w-16 h-16 bg-blue-50 rounded-full flex items-center justify-center text-blue-500 group-hover:scale-110 transition-transform">
                            <ImageIcon size={32} />
                          </div>
                          <div className="text-center">
                            <p className="font-semibold text-lg">Upload Image</p>
                            <p className="text-sm text-gray-400">Take a photo of your problem</p>
                          </div>
                        </>
                      )}
                    </div>

                    <textarea
                      placeholder="Or paste your question here..."
                      className="w-full bg-gray-50 border-none rounded-2xl p-6 min-h-[120px] text-lg focus:ring-2 focus:ring-blue-400 transition-all resize-none"
                      value={inputText}
                      onChange={(e) => setInputText(e.target.value)}
                    />
                  </div>
                ) : (
                  <div className="space-y-4">
                    {combinedExercises.map((ex, idx) => (
                      <div key={ex.id} className="bg-gray-50 p-4 rounded-2xl space-y-3 relative group">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-gray-400 uppercase tracking-wider">Exercise {idx + 1}</span>
                          <button onClick={() => removeExercise(ex.id)} className="text-gray-300 hover:text-red-500 transition-colors">
                            <Trash2 size={16} />
                          </button>
                        </div>
                        <div className="flex gap-4">
                          {ex.image && (
                            <div className="w-20 h-20 rounded-lg overflow-hidden flex-shrink-0">
                              <img src={ex.image} className="w-full h-full object-cover" alt="Ex" />
                            </div>
                          )}
                          <textarea
                            placeholder="Enter exercise text..."
                            className="w-full bg-transparent border-none p-0 text-sm focus:ring-0 resize-none"
                            value={ex.text}
                            onChange={(e) => updateExercise(ex.id, e.target.value)}
                          />
                        </div>
                      </div>
                    ))}
                    <div className="grid grid-cols-2 gap-4">
                      <button 
                        onClick={addExercise}
                        className="flex items-center justify-center gap-2 py-3 border-2 border-dashed border-gray-200 rounded-2xl text-gray-400 hover:border-blue-300 hover:text-blue-500 transition-all"
                      >
                        <Plus size={18} />
                        Add Text
                      </button>
                      <button 
                        onClick={() => fileInputRef.current?.click()}
                        className="flex items-center justify-center gap-2 py-3 border-2 border-dashed border-gray-200 rounded-2xl text-gray-400 hover:border-blue-300 hover:text-blue-500 transition-all"
                      >
                        <ImageIcon size={18} />
                        Add Image
                      </button>
                      <input type="file" ref={fileInputRef} className="hidden" accept="image/*" onChange={handleImageUpload} />
                    </div>
                  </div>
                )}

                <button
                  onClick={() => solveProblem()}
                  disabled={(!isCombineMode && !inputText && !selectedImage) || (isCombineMode && combinedExercises.length === 0)}
                  className="w-full bg-blue-600 text-white rounded-2xl py-5 text-xl font-bold shadow-lg shadow-blue-200 hover:bg-blue-700 active:scale-[0.98] transition-all disabled:opacity-50 disabled:shadow-none flex items-center justify-center gap-2"
                >
                  Solve now
                  <ChevronRight size={24} />
                </button>

                {!profile?.isPremium && (
                  <div className="text-center">
                    <p className="text-sm text-gray-400">
                      {FREE_LIMIT - solveCount > 0 
                        ? `${FREE_LIMIT - solveCount} free solves left` 
                        : "Daily limit reached"}
                    </p>
                  </div>
                )}
              </div>
            </motion.div>
          )}

          {/* History Screen */}
          {screen === 'history' && (
            <motion.div
              key="history"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
              className="space-y-6"
            >
              <div className="flex items-center justify-between">
                <h2 className="text-2xl font-bold">Your History</h2>
                <button onClick={() => setScreen('home')} className="text-blue-600 font-bold">Back</button>
              </div>

              {history.length === 0 ? (
                <div className="bg-white rounded-3xl p-12 text-center space-y-4 border border-gray-100">
                  <div className="w-16 h-16 bg-gray-50 rounded-full flex items-center justify-center text-gray-300 mx-auto">
                    <HistoryIcon size={32} />
                  </div>
                  <p className="text-gray-500 font-medium">No problems solved yet.</p>
                </div>
              ) : (
                <div className="space-y-4">
                  {history.map((item) => (
                    <div 
                      key={item.id} 
                      onClick={() => {
                        setResult({ text: item.resultText, originalInput: { text: item.inputText, image: item.inputImage || undefined }, isCombined: item.isCombined });
                        setScreen('result');
                      }}
                      className="bg-white p-6 rounded-2xl border border-gray-100 shadow-sm hover:shadow-md transition-all cursor-pointer flex items-start justify-between gap-4"
                    >
                      <div className="space-y-2">
                        <div className="flex items-center gap-2">
                          {item.isCombined && <Crown size={14} className="text-amber-500" />}
                          <p className="font-bold text-gray-800 line-clamp-1">
                            {item.inputText || "Image Problem"}
                          </p>
                        </div>
                        <p className="text-xs text-gray-400">{item.createdAt?.toDate().toLocaleDateString()}</p>
                      </div>
                      <ChevronRight size={20} className="text-gray-300" />
                    </div>
                  ))}
                </div>
              )}
            </motion.div>
          )}

          {/* Loading Screen */}
          {screen === 'loading' && (
            <motion.div
              key="loading"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="flex flex-col items-center justify-center min-h-[60vh] space-y-8"
            >
              <div className="relative">
                <motion.div
                  animate={{ rotate: 360 }}
                  transition={{ duration: 2, repeat: Infinity, ease: "linear" }}
                  className="w-24 h-24 border-4 border-blue-100 border-t-blue-600 rounded-full"
                />
                <div className="absolute inset-0 flex items-center justify-center text-blue-600">
                  <Sparkles size={32} />
                </div>
              </div>
              <div className="text-center space-y-2">
                <h2 className="text-2xl font-bold">Solving your homework...</h2>
                <p className="text-gray-500">Our AI tutor is thinking hard</p>
              </div>
            </motion.div>
          )}

          {/* Result Screen */}
          {screen === 'result' && result && (
            <motion.div
              key="result"
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 1.05 }}
              className="space-y-8"
            >
              <div className="flex items-center justify-between">
                <button 
                  onClick={reset}
                  className="text-gray-400 hover:text-gray-600 flex items-center gap-1 font-medium"
                >
                  <RotateCcw size={18} />
                  Solve another
                </button>
                <div className="flex gap-2">
                  {profile?.isPremium && (
                    <button 
                      onClick={downloadPDF}
                      className="bg-blue-600 text-white px-6 py-2 rounded-full text-sm font-bold flex items-center gap-2 hover:bg-blue-700 transition-all shadow-lg shadow-blue-100"
                    >
                      <Download size={16} />
                      Export PDF
                    </button>
                  )}
                  <div className="bg-blue-50 text-blue-600 px-4 py-2 rounded-full text-sm font-bold flex items-center gap-1">
                    <CheckCircle2 size={14} />
                    Solved
                  </div>
                </div>
              </div>

              <div ref={resultRef} className="bg-white rounded-3xl p-8 shadow-xl border border-gray-100 space-y-8">
                <div className="prose prose-blue max-w-none">
                  <ReactMarkdown 
                    components={{
                      h1: ({node, ...props}) => <h3 className="text-2xl font-bold mt-8 mb-4 flex items-center gap-2" {...props} />,
                      h2: ({node, ...props}) => <h3 className="text-2xl font-bold mt-8 mb-4 flex items-center gap-2" {...props} />,
                      h3: ({node, ...props}) => <h3 className="text-2xl font-bold mt-8 mb-4 flex items-center gap-2" {...props} />,
                      p: ({node, ...props}) => <p className="text-lg text-gray-700 leading-relaxed mb-4" {...props} />,
                      ol: ({node, ...props}) => <ol className="space-y-4 my-6" {...props} />,
                      li: ({node, ...props}) => <li className="text-lg text-gray-700 pl-2" {...props} />,
                    }}
                  >
                    {result.text}
                  </ReactMarkdown>
                </div>

                <div className={`grid grid-cols-1 ${profile?.isPremium ? 'md:grid-cols-3' : 'md:grid-cols-2'} gap-4 pt-4 border-t border-gray-100 no-print`}>
                  <button
                    onClick={() => {
                      navigator.clipboard.writeText(result.text);
                      toast.success('Copied to clipboard!');
                    }}
                    className="flex items-center justify-center gap-2 bg-gray-50 hover:bg-gray-100 text-gray-700 font-bold py-4 rounded-2xl transition-all"
                  >
                    <Copy size={20} />
                    Copy answer
                  </button>
                  <button
                    onClick={() => solveProblem(true)}
                    className="flex items-center justify-center gap-2 bg-blue-50 hover:bg-blue-100 text-blue-600 font-bold py-4 rounded-2xl transition-all"
                  >
                    <Sparkles size={20} />
                    Explain simpler
                  </button>
                  {profile?.isPremium && (
                    <button
                      onClick={downloadPDF}
                      className="flex items-center justify-center gap-2 bg-blue-600 text-white font-bold py-4 rounded-2xl transition-all shadow-lg shadow-blue-100 hover:bg-blue-700"
                    >
                      <Download size={20} />
                      Export PDF
                    </button>
                  )}
                </div>
              </div>
            </motion.div>
          )}

          {/* Paywall Screen */}
          {screen === 'paywall' && (
            <motion.div
              key="paywall"
              initial={{ opacity: 0, y: 50 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 50 }}
              className="flex flex-col items-center justify-center min-h-[70vh] space-y-10"
            >
              <div className="w-24 h-24 bg-blue-100 rounded-3xl flex items-center justify-center text-blue-600 rotate-12">
                <Crown size={48} />
              </div>
              
              <div className="text-center space-y-4">
                <h2 className="text-4xl font-bold tracking-tight">Unlock unlimited answers</h2>
                <p className="text-xl text-gray-500 max-w-xs mx-auto">
                  Get the most out of SnapSolve with our Premium plan.
                </p>
              </div>

              <div className="bg-white p-8 rounded-3xl shadow-xl border border-gray-100 w-full max-w-sm text-center space-y-6">
                <div>
                  <span className="text-5xl font-black">4.99€</span>
                  <span className="text-gray-400 font-medium ml-1">/month</span>
                </div>
                
                <ul className="text-left space-y-3 text-gray-600 font-medium">
                  <li className="flex items-center gap-2">
                    <CheckCircle2 size={18} className="text-green-500" />
                    Unlimited AI solves
                  </li>
                  <li className="flex items-center gap-2">
                    <CheckCircle2 size={18} className="text-green-500" />
                    Combine multiple exercises <Crown size={14} className="text-amber-500" />
                  </li>
                  <li className="flex items-center gap-2">
                    <CheckCircle2 size={18} className="text-green-500" />
                    Download answers as PDF <FileText size={14} className="text-blue-500" />
                  </li>
                  <li className="flex items-center gap-2">
                    <CheckCircle2 size={18} className="text-green-500" />
                    Save full problem history
                  </li>
                </ul>

                <button
                  onClick={simulateUpgrade}
                  className="w-full bg-blue-600 text-white rounded-2xl py-5 text-xl font-bold shadow-lg shadow-blue-200 hover:bg-blue-700 active:scale-[0.98] transition-all flex items-center justify-center gap-2"
                >
                  <CreditCard size={20} />
                  Upgrade now
                </button>
              </div>

              <button 
                onClick={() => setScreen('home')}
                className="text-gray-400 font-medium hover:text-gray-600"
              >
                Maybe later
              </button>
            </motion.div>
          )}
        </AnimatePresence>

      </div>
    </div>
  );
}
