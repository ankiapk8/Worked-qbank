import { useState, useRef, useCallback, useEffect, useMemo } from "react";
import { Link, useRoute, useLocation } from "wouter";
import { motion, AnimatePresence } from "framer-motion";
import { AmbientOrbs } from "@/components/ambient-orbs";
import { PageHeader } from "@/components/page-header";
import {
  useGetQbank,
  useListQbanks,
  useCreateQbank,
  useDeleteQbank,
  useListQbankQuestions,
  useUpdateQuestion,
  useDeleteQuestion,
  getListQbankQuestionsQueryKey,
  getGetQbankQueryKey,
  getListQbanksQueryKey,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid,
} from "recharts";
import {
  ArrowLeft, Stethoscope, Play, Search, X, Edit2, Trash2,
  Check, ChevronDown, ChevronRight, ChevronLeft, Tag, FileText,
  BarChart2, Clock, TrendingUp, TrendingDown, Award, AlertCircle,
  Brain, ClipboardList, Lightbulb, Activity, ListChecks,
  Sparkles, Loader2, Copy, BookmarkPlus, Download, FileJson,
  FolderPlus, FolderOpen, Plus,
} from "lucide-react";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useToast } from "@/hooks/use-toast";
import type { Question, Qbank } from "@workspace/api-client-react";
import {
  getQBankSessions,
  getHistoricalTopicBreakdown,
  type QBankSession,
} from "@/lib/study-stats";
import { apiUrl } from "@/lib/utils";
import { Drawer } from "vaul";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

const LETTER = ["A", "B", "C", "D", "E", "F"];
const LETTER_COLORS: Record<string, string> = {
  A: "bg-sky-500", B: "bg-orange-500", C: "bg-purple-500",
  D: "bg-pink-500", E: "bg-teal-500", F: "bg-amber-500",
};

function parseTags(tags?: string | null): string[] {
  if (!tags) return [];
  try {
    const parsed = JSON.parse(tags);
    if (Array.isArray(parsed)) return parsed.map(String).filter(Boolean);
  } catch {}
  return tags.split(",").map(t => t.trim()).filter(Boolean);
}

function formatTime(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return s > 0 ? `${m}m ${s}s` : `${m}m`;
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

// ─── Brief Breakdown ─────────────────────────────────────────────────────────

function parseBriefText(text: string) {
  const correctMatch = text.match(/✅\s*Correct answer:\s*([A-F])\.?\s+(.+?)(?:\n)([\s\S]*?)(?=\n?❌|$)/i);
  const hasWrongSection = /❌/.test(text);
  const wrongSection = hasWrongSection ? text.split(/❌[^\n]*\n?/)[1] ?? "" : "";
  const correctLetter = correctMatch?.[1]?.toUpperCase() ?? "";
  const correctText = correctMatch?.[2]?.trim() ?? "";
  const correctReason = correctMatch?.[3]?.trim() ?? "";
  const wrongItems = wrongSection
    .split("\n")
    .map(l => l.trim())
    .filter(l => /^[A-F][.)]/i.test(l))
    .map(l => {
      const full = l.match(/^([A-F])[.)]\s+(.+?)\s+—\s+(.+)/i);
      if (full) return { letter: full[1].toUpperCase(), text: full[2].trim(), reason: full[3].trim() };
      const partial = l.match(/^([A-F])[.)]\s+(.+)/i);
      if (partial) return { letter: partial[1].toUpperCase(), text: partial[2].trim(), reason: "" };
      return null;
    })
    .filter((x): x is { letter: string; text: string; reason: string } => x !== null);
  return { correctLetter, correctText, correctReason, wrongItems };
}

function BriefBreakdownView({ text, isStreaming }: { text: string; isStreaming: boolean }) {
  const { correctLetter, correctText, correctReason, wrongItems } = parseBriefText(text);
  const hasCorrect = correctLetter || correctText;
  const hasWrong = wrongItems.length > 0;

  if (!hasCorrect && isStreaming) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 py-8 text-muted-foreground">
        <div className="h-8 w-8 rounded-full border-2 border-violet-200 border-t-violet-500 animate-spin" />
        <p className="text-sm">Building answer breakdown…</p>
      </div>
    );
  }

  if (!hasCorrect && !isStreaming && text.length > 0) {
    return <p className="text-sm text-muted-foreground whitespace-pre-wrap">{text}</p>;
  }

  return (
    <div className="space-y-5 pb-2">
      {hasCorrect && (
        <div className="rounded-2xl border border-emerald-200 dark:border-emerald-800/60 bg-gradient-to-br from-emerald-50 via-emerald-50/60 to-white dark:from-emerald-950/40 dark:via-emerald-950/20 dark:to-transparent overflow-hidden shadow-sm">
          <div className="px-4 pt-3.5 pb-2 flex items-center gap-2.5">
            <div className="h-6 w-6 rounded-full bg-emerald-500 flex items-center justify-center shrink-0 shadow-sm">
              <Check className="h-3.5 w-3.5 text-white stroke-[3]" />
            </div>
            <span className="text-xs font-bold text-emerald-700 dark:text-emerald-400 uppercase tracking-widest">
              Correct Answer
            </span>
            {correctLetter && (
              <span className={`ml-auto h-7 w-7 rounded-lg ${LETTER_COLORS[correctLetter] ?? "bg-emerald-500"} flex items-center justify-center text-white text-xs font-bold shadow-sm`}>
                {correctLetter}
              </span>
            )}
          </div>
          <div className="px-4 pb-4 space-y-2">
            {correctText && (
              <p className="text-[15px] font-semibold text-foreground leading-snug">{correctText}</p>
            )}
            {correctReason ? (
              <p className="text-sm text-emerald-800/80 dark:text-emerald-300/80 leading-relaxed border-t border-emerald-200/60 dark:border-emerald-800/40 pt-2 mt-2">
                {correctReason}
              </p>
            ) : isStreaming ? (
              <span className="inline-block w-1.5 h-3.5 bg-emerald-500/60 rounded-sm animate-pulse align-middle mt-1" />
            ) : null}
          </div>
        </div>
      )}

      {hasWrong && (
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <div className="h-px flex-1 bg-border/50" />
            <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground px-2">
              Why the others are wrong
            </span>
            <div className="h-px flex-1 bg-border/50" />
          </div>
          {wrongItems.map((item, i) => (
            <div key={i} className="group rounded-xl border border-rose-100 dark:border-rose-900/40 bg-rose-50/50 dark:bg-rose-950/15 p-3.5 flex gap-3 transition-colors hover:bg-rose-50 dark:hover:bg-rose-950/25">
              <div className="flex flex-col items-center gap-1.5 shrink-0 pt-0.5">
                <span className={`h-5 w-5 rounded-md ${LETTER_COLORS[item.letter] ?? "bg-muted"} flex items-center justify-center text-white text-[10px] font-bold`}>
                  {item.letter}
                </span>
                <div className="h-4 w-4 rounded-full bg-rose-200 dark:bg-rose-800/60 flex items-center justify-center">
                  <X className="h-2.5 w-2.5 text-rose-600 dark:text-rose-400 stroke-[2.5]" />
                </div>
              </div>
              <div className="min-w-0 flex-1">
                {item.text && (
                  <p className="text-sm font-semibold text-foreground leading-snug mb-1">{item.text}</p>
                )}
                {item.reason ? (
                  <p className="text-xs text-muted-foreground leading-relaxed">{item.reason}</p>
                ) : isStreaming && i === wrongItems.length - 1 ? (
                  <span className="inline-block w-1 h-3 bg-muted-foreground/40 rounded-sm animate-pulse align-middle" />
                ) : null}
              </div>
            </div>
          ))}
          {isStreaming && (
            <div className="h-10 rounded-xl border border-dashed border-rose-100 dark:border-rose-900/30 bg-rose-50/20 dark:bg-rose-950/10 flex items-center justify-center gap-2">
              <div className="h-3 w-3 rounded-full border border-rose-300 border-t-rose-500 animate-spin" />
              <span className="text-[11px] text-muted-foreground">Loading more…</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ─── Question Card ────────────────────────────────────────────────────────────

type ExplainMode = "full" | "revision" | "osce" | "brief" | "mnemonic" | "clinical";

const EXPLAIN_LABELS: Record<ExplainMode, string> = {
  full: "Full Explanation",
  revision: "Revision Sheet",
  osce: "OSCE Questions",
  brief: "Answer Breakdown",
  mnemonic: "Mnemonic",
  clinical: "Clinical Pearls",
};

function QuestionCard({
  question,
  index,
  qbankId,
  onUpdate,
  onDelete,
}: {
  question: Question;
  index: number;
  qbankId: number;
  onUpdate: (id: number, data: { front?: string; back?: string | null; tags?: string | null }) => void;
  onDelete: (id: number) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [editing, setEditing] = useState(false);
  const [front, setFront] = useState(question.front);
  const [back, setBack] = useState(question.back ?? "");
  const [tagsInput, setTagsInput] = useState(parseTags(question.tags).join(", "));
  const [confirmDelete, setConfirmDelete] = useState(false);

  // ── Explain state ────────────────────────────────────────────────────────
  const [displayText, setDisplayText] = useState<string | null>(null);
  const [explainMode, setExplainMode] = useState<ExplainMode | null>(null);
  const [isExplaining, setIsExplaining] = useState(false);
  const isExplainingRef = useRef(false);
  const streamedRef = useRef("");
  const revealPosRef = useRef(0);
  const revealTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [explainHistory, setExplainHistory] = useState<{ mode: ExplainMode; text: string }[]>([]);
  const [historyIdx, setHistoryIdx] = useState<number | null>(null);
  const [lastMode, setLastMode] = useState<ExplainMode | null>(
    () => localStorage.getItem(`ankigen-qbank-last-mode-${qbankId}`) as ExplainMode | null
  );
  const [copied, setCopied] = useState(false);
  const [noteSaved, setNoteSaved] = useState(false);
  const swipeStartXRef = useRef(0);

  const choices = question.choices ?? [];
  const correctIndex = question.correctIndex ?? 0;
  const tags = parseTags(question.tags);

  useEffect(() => {
    return () => { if (revealTimerRef.current) clearInterval(revealTimerRef.current); };
  }, []);

  const handleExplain = useCallback(async (mode: ExplainMode) => {
    if (isExplaining) return;
    if (revealTimerRef.current) { clearInterval(revealTimerRef.current); revealTimerRef.current = null; }

    streamedRef.current = "";
    revealPosRef.current = 0;
    setDisplayText("");
    setExplainMode(mode);
    setHistoryIdx(null);
    setIsExplaining(true);
    isExplainingRef.current = true;

    localStorage.setItem(`ankigen-qbank-last-mode-${qbankId}`, mode);
    setLastMode(mode);

    const recordHistory = (text: string) => {
      if (text && !text.startsWith("Failed") && !text.startsWith("Could not")) {
        setExplainHistory(prev => [{ mode, text }, ...prev.filter((_, i) => i < 4)]);
      }
    };

    revealTimerRef.current = setInterval(() => {
      const target = streamedRef.current;
      let pos = revealPosRef.current;
      if (pos >= target.length) {
        if (!isExplainingRef.current) {
          clearInterval(revealTimerRef.current!);
          revealTimerRef.current = null;
          recordHistory(target);
        }
        return;
      }
      while (pos < target.length && /\s/.test(target[pos])) pos++;
      while (pos < target.length && !/\s/.test(target[pos])) pos++;
      while (pos < target.length && /\s/.test(target[pos])) pos++;
      revealPosRef.current = pos;
      setDisplayText(target.slice(0, pos));
      if (!isExplainingRef.current && pos >= target.length) {
        clearInterval(revealTimerRef.current!);
        revealTimerRef.current = null;
        recordHistory(streamedRef.current);
      }
    }, 20);

    try {
      const resp = await fetch(apiUrl("api/explain"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          front: question.front,
          back: question.back ?? "",
          mode,
          ...(mode === "brief" && choices.length > 0 ? { choices, correctIndex } : {}),
        }),
      });
      if (!resp.ok || !resp.body) {
        const err = await resp.json().catch(() => ({}));
        const errMsg = (err as { error?: string }).error ?? "Could not get an explanation.";
        streamedRef.current = errMsg;
        setDisplayText(errMsg);
        return;
      }
      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let text = "";
      while (true) {
        const { done: streamDone, value } = await reader.read();
        if (streamDone) break;
        text += decoder.decode(value, { stream: true });
        streamedRef.current = text;
      }
    } catch {
      const errMsg = "Failed to get an explanation. Please try again.";
      streamedRef.current = errMsg;
      setDisplayText(errMsg);
    } finally {
      isExplainingRef.current = false;
      setIsExplaining(false);
    }
  }, [isExplaining, qbankId, question.front, question.back, choices, correctIndex]);

  const handleSave = () => {
    onUpdate(question.id, { front: front.trim(), back: back.trim() || null, tags: tagsInput.trim() || null });
    setEditing(false);
  };

  const handleCancel = () => {
    setFront(question.front);
    setBack(question.back ?? "");
    setTagsInput(parseTags(question.tags).join(", "));
    setEditing(false);
  };

  // ── Drawer derived values ────────────────────────────────────────────────
  const activeMode = historyIdx !== null ? (explainHistory[historyIdx]?.mode ?? explainMode) : explainMode;
  const activeText = historyIdx !== null ? (explainHistory[historyIdx]?.text ?? "") : (displayText ?? "");
  const isViolet = activeMode === "brief";
  const isAmber  = activeMode === "mnemonic";
  const isRose   = activeMode === "clinical";

  const modeIconMap: Record<string, React.ReactNode> = {
    full:     <Brain       className="h-3.5 w-3.5 text-primary" />,
    revision: <ClipboardList className="h-3.5 w-3.5 text-primary" />,
    osce:     <Stethoscope className="h-3.5 w-3.5 text-primary" />,
    mnemonic: <Lightbulb  className="h-3.5 w-3.5 text-amber-500" />,
    clinical: <Activity   className="h-3.5 w-3.5 text-rose-500" />,
    brief:    <ListChecks  className="h-3.5 w-3.5 text-violet-500" />,
  };

  const handleCopy = () => {
    if (!activeText) return;
    navigator.clipboard.writeText(activeText).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };

  const handleSaveNote = () => {
    if (!activeText) return;
    const key = `ankigen-question-notes-${question.id}`;
    const existing = localStorage.getItem(key) ?? "";
    const stamp = new Date().toLocaleString();
    const appended = existing
      ? `${existing}\n\n--- ${activeMode ? EXPLAIN_LABELS[activeMode] : "AI"} · ${stamp} ---\n${activeText}`
      : `--- ${activeMode ? EXPLAIN_LABELS[activeMode] : "AI"} · ${stamp} ---\n${activeText}`;
    localStorage.setItem(key, appended);
    setNoteSaved(true);
    setTimeout(() => setNoteSaved(false), 2500);
  };

  // ── AI buttons config ────────────────────────────────────────────────────
  type AiBtn = { mode: ExplainMode; icon: React.ReactNode; label: string; accent?: string };
  const aiButtons: AiBtn[] = [
    { mode: "brief",    icon: <ListChecks className="h-5 w-5" />,    label: "Answer Breakdown", accent: "violet" },
    { mode: "full",     icon: <Brain      className="h-5 w-5" />,    label: "Full Explanation" },
    { mode: "revision", icon: <ClipboardList className="h-5 w-5" />, label: "Revision Sheet" },
    { mode: "mnemonic", icon: <Lightbulb  className="h-5 w-5" />,   label: "Mnemonic",         accent: "amber" },
    { mode: "clinical", icon: <Activity   className="h-5 w-5" />,   label: "Clinical Pearls",  accent: "rose" },
    { mode: "osce",     icon: <Stethoscope className="h-5 w-5" />,  label: "OSCE Questions" },
  ];
  const accentMap: Record<string, string> = {
    amber:  "border-amber-500/50 hover:border-amber-500/80 hover:bg-amber-500/5",
    rose:   "border-rose-500/50  hover:border-rose-500/80  hover:bg-rose-500/5",
    violet: "border-violet-500/50 hover:border-violet-500/80 hover:bg-violet-500/5",
  };
  const accentIcon: Record<string, string> = {
    amber: "text-amber-500", rose: "text-rose-500", violet: "text-violet-500",
  };

  return (
    <>
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: index * 0.03, duration: 0.3 }}
      >
        <Card className="border-border/50 group hover:border-violet-500/30 hover:shadow-sm transition-all bg-card/70 backdrop-blur-sm">
          <CardContent className="p-0">
            {editing ? (
              <div className="p-4 space-y-4">
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Question Stem</Label>
                  <Textarea value={front} onChange={e => setFront(e.target.value)} className="min-h-[80px] text-sm" autoFocus />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Explanation</Label>
                  <Textarea value={back} onChange={e => setBack(e.target.value)} className="min-h-[80px] text-sm" placeholder="Answer explanation…" />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide flex items-center gap-1.5">
                    <Tag className="h-3 w-3" /> Tags (comma-separated)
                  </Label>
                  <Input value={tagsInput} onChange={e => setTagsInput(e.target.value)} placeholder="e.g. cardiology, heart failure" className="text-sm" />
                </div>
                <div className="flex justify-end gap-2">
                  <Button variant="ghost" size="sm" onClick={handleCancel}><X className="h-4 w-4 mr-1" /> Cancel</Button>
                  <Button size="sm" onClick={handleSave} disabled={!front.trim()}><Check className="h-4 w-4 mr-1" /> Save</Button>
                </div>
              </div>
            ) : (
              <>
                <div
                  role="button"
                  tabIndex={0}
                  className="w-full text-left p-4 flex items-start gap-3 cursor-pointer"
                  onClick={() => setExpanded(e => !e)}
                  onKeyDown={e => { if (e.key === "Enter" || e.key === " ") setExpanded(v => !v); }}
                >
                  <div className="h-6 w-6 rounded-md bg-violet-500/10 flex items-center justify-center shrink-0 mt-0.5">
                    <span className="text-[10px] font-bold text-violet-600">Q{index + 1}</span>
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-foreground leading-snug line-clamp-2 text-left">{question.front}</p>
                    <div className="flex items-center gap-2 mt-1.5 flex-wrap">
                      {choices.length > 0 && (
                        <span className="text-[10px] text-muted-foreground bg-muted/50 px-1.5 py-0.5 rounded">{choices.length} choices</span>
                      )}
                      {question.pageNumber != null && (
                        <span className="text-[10px] text-muted-foreground">p. {question.pageNumber}</span>
                      )}
                      {tags.map(t => (
                        <Badge key={t} variant="secondary" className="text-[10px] px-1.5 py-0 h-4 font-normal">{t}</Badge>
                      ))}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0 ml-auto pl-2">
                    <div className="opacity-0 group-hover:opacity-100 flex items-center gap-0.5 transition-opacity" onClick={e => e.stopPropagation()}>
                      <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-foreground"
                        onClick={(e) => { e.stopPropagation(); setEditing(true); setExpanded(true); }}>
                        <Edit2 className="h-3.5 w-3.5" />
                      </Button>
                      <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                        onClick={(e) => { e.stopPropagation(); setConfirmDelete(true); }}>
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                    {expanded ? <ChevronDown className="h-4 w-4 text-muted-foreground" /> : <ChevronRight className="h-4 w-4 text-muted-foreground" />}
                  </div>
                </div>

                <AnimatePresence>
                  {expanded && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: "auto", opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.2, ease: "easeInOut" }}
                      className="overflow-hidden"
                    >
                      <div className="px-4 pb-4 pt-0 space-y-3 border-t border-border/40 mt-0">
                        {/* Choices */}
                        {choices.length > 0 && (
                          <div className="space-y-2 pt-3">
                            {choices.map((choice, i) => {
                              const letter = LETTER[i] ?? String(i + 1);
                              const isCorrect = i === correctIndex;
                              return (
                                <div key={i} className={`flex items-start gap-2.5 rounded-lg px-3 py-2.5 ${
                                  isCorrect
                                    ? "bg-emerald-500/8 border border-emerald-200/70 dark:border-emerald-800/50"
                                    : "bg-muted/30 border border-border/40"
                                }`}>
                                  <span className={`h-5 w-5 rounded-md flex items-center justify-center text-[10px] font-bold text-white shrink-0 mt-0.5 ${
                                    isCorrect ? "bg-emerald-500" : (LETTER_COLORS[letter] ?? "bg-muted-foreground/30")
                                  }`}>
                                    {isCorrect ? <Check className="h-3 w-3 stroke-[3]" /> : letter}
                                  </span>
                                  <span className={`text-sm leading-snug ${isCorrect ? "font-medium text-emerald-900 dark:text-emerald-100" : "text-foreground"}`}>
                                    {choice}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        )}

                        {/* Explanation */}
                        {question.back && (
                          <div className="rounded-lg bg-amber-50/60 dark:bg-amber-950/20 border border-amber-200/50 dark:border-amber-800/40 p-3">
                            <p className="text-[10px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400 mb-1.5">Explanation</p>
                            <p className="text-sm text-foreground leading-relaxed whitespace-pre-wrap">{question.back}</p>
                          </div>
                        )}

                        {/* AI Tools */}
                        <div className="rounded-xl border border-border/40 bg-muted/20 p-3 space-y-3">
                          <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-widest flex items-center gap-1.5">
                            <Sparkles className="h-3 w-3" /> AI Tools
                          </p>
                          <div className="grid grid-cols-3 gap-2">
                            {aiButtons.map(({ mode, icon, label, accent }) => {
                              const isLast = lastMode === mode;
                              const lastClass = isLast
                                ? "ring-2 ring-primary/40 border-primary/60 bg-primary/5"
                                : (accent ? accentMap[accent] : "border-border/60 hover:bg-primary/5 hover:border-primary/30");
                              const iconColor = accent ? accentIcon[accent] : "text-primary";
                              return (
                                <button
                                  key={mode}
                                  onClick={() => handleExplain(mode)}
                                  disabled={isExplaining}
                                  className={`relative flex flex-col items-center gap-1.5 rounded-lg border p-3 transition-all text-center disabled:opacity-50 disabled:cursor-not-allowed group/btn bg-background ${lastClass}`}
                                >
                                  {isLast && (
                                    <span className="absolute top-1 right-1 h-1.5 w-1.5 rounded-full bg-primary" />
                                  )}
                                  <span className={`${iconColor} group-hover/btn:scale-110 transition-transform`}>{icon}</span>
                                  <span className="text-[11px] font-medium leading-tight text-foreground">{label}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </>
            )}
          </CardContent>
        </Card>
      </motion.div>

      {/* Delete dialog */}
      <Dialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete this question?</DialogTitle>
            <DialogDescription>This action cannot be undone.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmDelete(false)}>Cancel</Button>
            <Button variant="destructive" onClick={() => { setConfirmDelete(false); onDelete(question.id); }}>Delete</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* AI Explain Drawer */}
      <Drawer.Root
        open={displayText !== null}
        onOpenChange={(open) => {
          if (!open) {
            setDisplayText(null);
            setExplainMode(null);
            setHistoryIdx(null);
          }
        }}
      >
        <Drawer.Portal>
          <Drawer.Overlay className="fixed inset-0 bg-black/40 z-40" />
          <Drawer.Content
            className="fixed inset-x-0 bottom-0 z-50 flex flex-col rounded-t-2xl bg-background shadow-2xl outline-none"
            style={{ maxHeight: "88vh" }}
            onTouchStart={(e) => { swipeStartXRef.current = e.touches[0].clientX; }}
            onTouchEnd={(e) => {
              if (explainHistory.length === 0) return;
              const dx = e.changedTouches[0].clientX - swipeStartXRef.current;
              if (Math.abs(dx) < 60) return;
              if (dx < 0) {
                setHistoryIdx(prev => prev === null ? 0 : Math.min(prev + 1, explainHistory.length - 1));
              } else {
                setHistoryIdx(prev => prev === null || prev === 0 ? null : prev - 1);
              }
            }}
          >
            <div className="mx-auto mt-3 mb-1 h-1 w-10 rounded-full bg-muted-foreground/20 shrink-0" />

            {/* Drawer header */}
            <div className={`px-4 py-3 border-b flex items-center justify-between shrink-0 ${
              isViolet ? "border-violet-200/60 dark:border-violet-800/40 bg-gradient-to-r from-violet-500/5 to-transparent"
              : isAmber ? "border-amber-200/60 dark:border-amber-800/40 bg-gradient-to-r from-amber-500/5 to-transparent"
              : isRose  ? "border-rose-200/60 dark:border-rose-800/40 bg-gradient-to-r from-rose-500/5 to-transparent"
              : "border-border/50"
            }`}>
              <div className="flex items-center gap-2.5 min-w-0">
                <div className={`h-7 w-7 rounded-lg flex items-center justify-center shrink-0 ${
                  isViolet ? "bg-violet-500/15" : isAmber ? "bg-amber-500/15" : isRose ? "bg-rose-500/15" : "bg-primary/10"
                }`}>
                  {activeMode && modeIconMap[activeMode]}
                </div>
                <div className="min-w-0">
                  <p className={`font-semibold text-sm leading-none truncate ${
                    isViolet ? "text-violet-700 dark:text-violet-300"
                    : isAmber ? "text-amber-700 dark:text-amber-300"
                    : isRose  ? "text-rose-700 dark:text-rose-300"
                    : "text-foreground"
                  }`}>
                    {activeMode ? EXPLAIN_LABELS[activeMode] : "AI Explanation"}
                  </p>
                  {historyIdx !== null && (
                    <p className="text-[10px] text-muted-foreground mt-0.5 leading-none flex items-center gap-1">
                      <Clock className="h-2.5 w-2.5" /> History entry {historyIdx + 1}
                    </p>
                  )}
                </div>
                {isExplaining && historyIdx === null && (
                  <div className="flex items-center gap-1.5 text-xs text-muted-foreground ml-1 shrink-0">
                    <Loader2 className="h-3 w-3 animate-spin" /> Generating…
                  </div>
                )}
              </div>

              <div className="flex items-center gap-1 shrink-0">
                {!isExplaining && activeText && (
                  <>
                    <button
                      onClick={handleCopy}
                      title="Copy to clipboard"
                      className="h-7 w-7 flex items-center justify-center rounded-md text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
                    >
                      {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                    </button>
                    <button
                      onClick={handleSaveNote}
                      title="Save to notes"
                      className="h-7 w-7 flex items-center justify-center rounded-md text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
                    >
                      {noteSaved ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <BookmarkPlus className="h-3.5 w-3.5" />}
                    </button>
                  </>
                )}
                {/* Mode switcher chips */}
                {!isExplaining && (["brief", "full", "revision", "mnemonic", "clinical"] as ExplainMode[]).map(m => (
                  <button
                    key={m}
                    onClick={() => { setHistoryIdx(null); handleExplain(m); }}
                    className={`hidden sm:flex h-7 px-2.5 rounded-md text-[11px] font-medium transition-colors ${
                      m === activeMode && historyIdx === null
                        ? "bg-primary/10 text-primary"
                        : "text-muted-foreground hover:text-foreground hover:bg-muted"
                    }`}
                  >
                    {m === "brief" ? "Breakdown" : m === "full" ? "Full" : m === "revision" ? "Rev" : m === "mnemonic" ? "Mnem" : "Clinical"}
                  </button>
                ))}
                <button
                  onClick={() => { setDisplayText(null); setExplainMode(null); setExplainHistory([]); setHistoryIdx(null); }}
                  className="ml-1 h-7 w-7 flex items-center justify-center rounded-md text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* History strip */}
            {explainHistory.length > 0 && (
              <div className="px-3 py-1.5 flex items-center gap-1 shrink-0 border-b border-border/30">
                <Clock className="h-3 w-3 text-muted-foreground shrink-0 mr-0.5" />
                <button
                  onClick={() => setHistoryIdx(prev => prev === null ? 0 : Math.min(prev + 1, explainHistory.length - 1))}
                  disabled={historyIdx === explainHistory.length - 1}
                  className="h-6 w-6 flex items-center justify-center rounded shrink-0 text-muted-foreground hover:text-foreground hover:bg-muted disabled:opacity-25 transition-colors"
                  title="Older entry"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>
                <div className="flex items-center gap-1.5 overflow-x-auto flex-1 min-w-0">
                  <button
                    onClick={() => setHistoryIdx(null)}
                    className={`shrink-0 text-[10px] px-2.5 py-1 rounded-full border transition-all ${
                      historyIdx === null
                        ? "bg-primary text-primary-foreground border-primary"
                        : "border-border/50 text-muted-foreground hover:bg-muted"
                    }`}
                  >
                    Live
                  </button>
                  {explainHistory.map((h, i) => (
                    <button
                      key={i}
                      onClick={() => setHistoryIdx(i)}
                      className={`shrink-0 text-[10px] px-2.5 py-1 rounded-full border transition-all ${
                        historyIdx === i
                          ? "bg-primary text-primary-foreground border-primary"
                          : "border-border/50 text-muted-foreground hover:bg-muted"
                      }`}
                    >
                      {EXPLAIN_LABELS[h.mode]}
                    </button>
                  ))}
                </div>
                <button
                  onClick={() => setHistoryIdx(prev => prev === null || prev === 0 ? null : prev - 1)}
                  disabled={historyIdx === null}
                  className="h-6 w-6 flex items-center justify-center rounded shrink-0 text-muted-foreground hover:text-foreground hover:bg-muted disabled:opacity-25 transition-colors"
                  title="Newer entry"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {/* Drawer body */}
            <div className="px-5 py-5 overflow-y-auto flex-1">
              {isExplaining && historyIdx === null && (!activeText || activeText.length === 0) ? (
                <div className="flex flex-col items-center justify-center gap-3 py-12 text-muted-foreground">
                  <div className={`h-10 w-10 rounded-full border-2 animate-spin ${
                    isViolet ? "border-violet-200 border-t-violet-500"
                    : isAmber ? "border-amber-200 border-t-amber-500"
                    : isRose  ? "border-rose-200 border-t-rose-500"
                    : "border-primary/20 border-t-primary"
                  }`} />
                  <p className="text-sm">Generating {activeMode ? EXPLAIN_LABELS[activeMode] : "explanation"}…</p>
                </div>
              ) : activeMode === "brief" ? (
                <BriefBreakdownView text={activeText} isStreaming={isExplaining && historyIdx === null} />
              ) : (
                <div className="prose prose-sm dark:prose-invert max-w-none
                  prose-headings:font-semibold prose-headings:text-foreground
                  prose-h1:text-xl prose-h1:mt-6 prose-h1:mb-3
                  prose-h2:text-lg prose-h2:mt-5 prose-h2:mb-2 prose-h2:border-b prose-h2:border-border/40 prose-h2:pb-1
                  prose-h3:text-base prose-h3:mt-4 prose-h3:mb-1.5
                  prose-p:text-foreground prose-p:leading-relaxed prose-p:my-2
                  prose-strong:text-foreground prose-strong:font-semibold
                  prose-ul:my-2 prose-li:my-0.5 prose-ol:my-2
                  prose-code:bg-muted prose-code:px-1 prose-code:py-0.5 prose-code:rounded prose-code:text-xs
                  prose-blockquote:border-primary/40 prose-blockquote:text-muted-foreground
                  prose-hr:border-border/40
                ">
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>
                    {activeText}
                  </ReactMarkdown>
                  {isExplaining && historyIdx === null && (
                    <span className="inline-block w-1.5 h-4 bg-primary/60 ml-0.5 animate-pulse rounded-sm align-middle" />
                  )}
                </div>
              )}
            </div>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>
    </>
  );
}

// ─── Performance Tab ──────────────────────────────────────────────────────────

function PerformanceTab({ qbankId }: { qbankId: number }) {
  const sessions = useMemo(() => getQBankSessions(qbankId), [qbankId]);

  const stats = useMemo(() => {
    if (sessions.length === 0) return null;
    const scores = sessions.map(s => {
      const total = s.results.length;
      const correct = s.results.filter(r => r.correct).length;
      return total > 0 ? correct / total : 0;
    });
    const avg = scores.reduce((a, b) => a + b, 0) / scores.length;
    const best = Math.max(...scores);
    const totalTime = sessions.reduce((a, s) => a + s.totalSeconds, 0);
    const n = scores.length;
    let improvementDelta: number | null = null;
    if (n >= 4) {
      const half = Math.min(3, Math.floor(n / 2));
      const recentAvg = scores.slice(-half).reduce((a, b) => a + b, 0) / half;
      const earlyAvg = scores.slice(0, half).reduce((a, b) => a + b, 0) / half;
      improvementDelta = recentAvg - earlyAvg;
    }
    return { avg, best, totalTime, count: sessions.length, improvementDelta };
  }, [sessions]);

  const chartData = useMemo(() => {
    return [...sessions].reverse().slice(-20).map((s, i) => ({
      session: i + 1,
      score: Math.round((s.results.filter(r => r.correct).length / Math.max(s.results.length, 1)) * 100),
      label: new Date(s.completedAt).toLocaleDateString("en-US", { month: "short", day: "numeric" }),
    }));
  }, [sessions]);

  const topicBreakdown = useMemo(() => getHistoricalTopicBreakdown(sessions), [sessions]);

  if (sessions.length === 0) {
    return (
      <div className="text-center py-16 border-2 border-dashed border-border/50 rounded-2xl">
        <BarChart2 className="mx-auto h-10 w-10 text-muted-foreground mb-3 opacity-40" />
        <p className="font-medium text-muted-foreground">No sessions yet</p>
        <p className="text-sm text-muted-foreground mt-1">
          Complete a practice session to see your performance history.
        </p>
      </div>
    );
  }

  return (
    <motion.div className="space-y-6" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3 }}>

      {/* Summary stats */}
      {stats && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            {
              label: "Sessions",
              value: stats.count,
              icon: <BarChart2 className="h-4 w-4" />,
              color: "text-violet-600 dark:text-violet-400",
              bg: "bg-violet-500/10",
            },
            {
              label: "Avg Score",
              value: `${Math.round(stats.avg * 100)}%`,
              icon: <TrendingUp className="h-4 w-4" />,
              color: stats.avg >= 0.75 ? "text-emerald-600 dark:text-emerald-400" : stats.avg >= 0.5 ? "text-amber-600 dark:text-amber-400" : "text-rose-600 dark:text-rose-400",
              bg: stats.avg >= 0.75 ? "bg-emerald-500/10" : stats.avg >= 0.5 ? "bg-amber-500/10" : "bg-rose-500/10",
            },
            {
              label: "Best Score",
              value: `${Math.round(stats.best * 100)}%`,
              icon: <Award className="h-4 w-4" />,
              color: "text-amber-600 dark:text-amber-400",
              bg: "bg-amber-500/10",
            },
            {
              label: "Total Time",
              value: formatTime(stats.totalTime),
              icon: <Clock className="h-4 w-4" />,
              color: "text-sky-600 dark:text-sky-400",
              bg: "bg-sky-500/10",
            },
          ].map(s => (
            <div key={s.label} className={`rounded-xl border border-border/50 p-3.5 ${s.bg}`}>
              <div className={`flex items-center gap-1.5 mb-1.5 ${s.color}`}>{s.icon}</div>
              <p className={`text-xl font-bold font-serif ${s.color}`}>{s.value}</p>
              <p className="text-[11px] text-muted-foreground mt-0.5 font-medium uppercase tracking-wider">{s.label}</p>
            </div>
          ))}
        </div>
      )}

      {/* Score trend chart */}
      {chartData.length >= 2 && (
        <div className="rounded-xl border border-border/50 bg-card/60 p-4">
          <div className="flex items-center gap-3 mb-4">
            <p className="text-xs font-bold uppercase tracking-widest text-muted-foreground flex-1">Score Trend</p>
            {stats?.improvementDelta != null && (
              <span className={`inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full ${stats.improvementDelta >= 0 ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400" : "bg-rose-500/10 text-rose-600 dark:text-rose-400"}`}>
                {stats.improvementDelta >= 0
                  ? <TrendingUp className="h-3 w-3" />
                  : <TrendingDown className="h-3 w-3" />}
                {stats.improvementDelta >= 0 ? "+" : ""}{Math.round(stats.improvementDelta * 100)}% recent vs early
              </span>
            )}
          </div>
          <ResponsiveContainer width="100%" height={160}>
            <LineChart data={chartData} margin={{ top: 4, right: 4, bottom: 0, left: -24 }}>
              <CartesianGrid strokeDasharray="3 3" className="stroke-border/40" />
              <XAxis
                dataKey="label"
                tick={{ fontSize: 10, fill: "var(--muted-foreground)" }}
                tickLine={false}
                axisLine={false}
                interval="preserveStartEnd"
              />
              <YAxis
                domain={[0, 100]}
                tick={{ fontSize: 10, fill: "var(--muted-foreground)" }}
                tickLine={false}
                axisLine={false}
                tickFormatter={v => `${v}%`}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: "var(--card)",
                  border: "1px solid var(--border)",
                  borderRadius: "8px",
                  fontSize: "12px",
                }}
                formatter={(val: number) => [`${val}%`, "Score"]}
                labelFormatter={label => `Session: ${label}`}
              />
              <Line
                type="monotone"
                dataKey="score"
                stroke="#8b5cf6"
                strokeWidth={2}
                dot={{ fill: "#8b5cf6", r: 3, strokeWidth: 0 }}
                activeDot={{ r: 5, fill: "#8b5cf6" }}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}

      {/* Topic breakdown */}
      {topicBreakdown.length > 0 && (
        <div className="rounded-xl border border-border/50 bg-card/60 p-4 space-y-3">
          <div className="flex items-center gap-2">
            <p className="text-xs font-bold uppercase tracking-widest text-muted-foreground flex-1">Topic Performance</p>
            <span className="text-[10px] text-muted-foreground">(weakest first)</span>
          </div>
          <div className="space-y-2.5">
            {topicBreakdown.slice(0, 10).map((t, i) => {
              const isWeak = t.pct < 0.6;
              const isMid = t.pct >= 0.6 && t.pct < 0.8;
              return (
                <div key={t.topic} className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      {isWeak && <AlertCircle className="h-3 w-3 text-rose-500 shrink-0" />}
                      {!isWeak && !isMid && <TrendingUp className="h-3 w-3 text-emerald-500 shrink-0" />}
                      <span className="text-xs font-medium text-foreground truncate">{t.topic}</span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-[10px] text-muted-foreground">{t.correct}/{t.total}</span>
                      <span className={`text-xs font-bold ${isWeak ? "text-rose-600 dark:text-rose-400" : isMid ? "text-amber-600 dark:text-amber-400" : "text-emerald-600 dark:text-emerald-400"}`}>
                        {Math.round(t.pct * 100)}%
                      </span>
                    </div>
                  </div>
                  <div className="h-1.5 rounded-full bg-muted/40 overflow-hidden">
                    <motion.div
                      className={`h-full rounded-full ${isWeak ? "bg-rose-500" : isMid ? "bg-amber-500" : "bg-emerald-500"}`}
                      initial={{ width: 0 }}
                      animate={{ width: `${Math.round(t.pct * 100)}%` }}
                      transition={{ duration: 0.6, ease: "easeOut", delay: i * 0.04 }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Session history table */}
      <div className="rounded-xl border border-border/50 bg-card/60 overflow-hidden">
        <div className="px-4 py-3 border-b border-border/40">
          <p className="text-xs font-bold uppercase tracking-widest text-muted-foreground">Session History</p>
        </div>
        <div className="divide-y divide-border/40">
          {sessions.slice(0, 15).map((s, i) => {
            const total = s.results.length;
            const correct = s.results.filter(r => r.correct).length;
            const pct = total > 0 ? correct / total : 0;
            const scorePct = Math.round(pct * 100);
            const scoreColor = pct >= 0.75 ? "text-emerald-600 dark:text-emerald-400" : pct >= 0.5 ? "text-amber-600 dark:text-amber-400" : "text-rose-600 dark:text-rose-400";
            const filterLabels: Record<string, string> = { all: "All", unseen: "Unseen", wrong: "Wrong", flagged: "Flagged" };
            return (
              <div key={s.id} className="flex items-center gap-3 px-4 py-3 hover:bg-muted/30 transition-colors">
                <div className="h-7 w-7 rounded-lg bg-violet-500/10 flex items-center justify-center shrink-0">
                  <span className="text-[10px] font-bold text-violet-600">#{sessions.length - i}</span>
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className={`text-sm font-bold ${scoreColor}`}>{scorePct}%</span>
                    <span className="text-xs text-muted-foreground">{correct}/{total} correct</span>
                    {s.timed && (
                      <span className="inline-flex items-center gap-0.5 text-[10px] text-amber-600 dark:text-amber-400 bg-amber-500/10 px-1.5 py-0.5 rounded font-medium">
                        <Clock className="h-2.5 w-2.5" /> {formatTime(s.totalSeconds)}
                      </span>
                    )}
                    {s.filterMode !== "all" && (
                      <Badge variant="secondary" className="text-[10px] h-4 px-1.5 py-0 font-normal">
                        {filterLabels[s.filterMode] ?? s.filterMode}
                      </Badge>
                    )}
                  </div>
                  <p className="text-[11px] text-muted-foreground mt-0.5">{formatDate(s.completedAt)}</p>
                </div>
                <div className="h-8 w-8 relative shrink-0">
                  <svg viewBox="0 0 32 32" className="w-full h-full -rotate-90">
                    <circle cx="16" cy="16" r="12" fill="none" strokeWidth="3" className="stroke-muted/40" />
                    <circle
                      cx="16" cy="16" r="12" fill="none" strokeWidth="3" strokeLinecap="round"
                      strokeDasharray={`${2 * Math.PI * 12}`}
                      strokeDashoffset={`${2 * Math.PI * 12 * (1 - pct)}`}
                      className={pct >= 0.75 ? "stroke-emerald-500" : pct >= 0.5 ? "stroke-amber-500" : "stroke-rose-500"}
                    />
                  </svg>
                </div>
              </div>
            );
          })}
        </div>
        {sessions.length > 15 && (
          <div className="px-4 py-2.5 border-t border-border/40 text-center">
            <p className="text-xs text-muted-foreground">Showing 15 of {sessions.length} sessions</p>
          </div>
        )}
      </div>
    </motion.div>
  );
}

// ─── Subtopic tree helpers ────────────────────────────────────────────────────

function getAllDescendantIds(id: number, byParent: Map<number, Qbank[]>): Qbank[] {
  const direct = byParent.get(id) ?? [];
  return [...direct, ...direct.flatMap(q => getAllDescendantIds(q.id, byParent))];
}

function SubtopicRow({
  qbank,
  depth,
  byParent,
  onAddChild,
  onDelete,
}: {
  qbank: Qbank;
  depth: number;
  byParent: Map<number, Qbank[]>;
  onAddChild: (parentId: number) => void;
  onDelete: (qbank: Qbank) => void;
}) {
  const [, navigate] = useLocation();
  const [collapsed, setCollapsed] = useState(false);
  const children = (byParent.get(qbank.id) ?? []).sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" })
  );
  const hasChildren = children.length > 0;
  const allDesc = getAllDescendantIds(qbank.id, byParent);
  const totalQs = qbank.questionCount + allDesc.reduce((s, q) => s + q.questionCount, 0);
  const clampedDepth = Math.min(depth, 2);

  const cardClass = [
    "cursor-pointer transition-all border group",
    clampedDepth === 0
      ? "border-border/50 bg-card/70 backdrop-blur-sm shadow-sm hover:border-violet-500/40 hover:shadow-md hover:shadow-violet-500/5"
      : clampedDepth === 1
      ? "border-border/30 bg-muted/20 hover:border-violet-500/30 hover:shadow-sm"
      : "border-border/20 bg-muted/30 hover:border-violet-500/20",
  ].join(" ");

  const indentClass =
    depth === 0
      ? ""
      : depth === 1
      ? "ml-3 sm:ml-6 mt-1.5 space-y-1 border-l-2 pl-2 sm:pl-4 border-violet-500/20"
      : "ml-2 sm:ml-5 mt-1 space-y-1 border-l-2 pl-2 sm:pl-3 border-violet-300/30";

  return (
    <div>
      <div className="relative">
        <Card
          className={cardClass}
          onClick={() => navigate(`/qbanks/${qbank.id}`)}
        >
          <CardContent className={clampedDepth === 0 ? "p-4" : "py-2.5 px-3"}>
            <div className="flex items-center gap-2.5">
              {hasChildren && (
                <button
                  className="text-muted-foreground hover:text-foreground shrink-0"
                  onClick={e => { e.stopPropagation(); setCollapsed(c => !c); }}
                >
                  {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                </button>
              )}
              <div
                className={`${clampedDepth === 0 ? "h-9 w-9" : "h-7 w-7"} rounded-md flex items-center justify-center shrink-0 ${hasChildren ? "bg-violet-600/15" : "bg-violet-600/10"}`}
              >
                {hasChildren
                  ? <FolderOpen className={`${clampedDepth === 0 ? "h-4 w-4" : "h-3.5 w-3.5"} text-violet-600`} />
                  : <Stethoscope className={`${clampedDepth === 0 ? "h-4 w-4" : "h-3.5 w-3.5"} text-violet-500`} />}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <p className={`${clampedDepth === 0 ? "font-semibold" : "text-sm font-medium"} truncate`}>
                    {qbank.name}
                  </p>
                  {hasChildren && (
                    <Badge variant="outline" className="text-xs shrink-0 py-0 px-1.5">
                      {children.length} sub-bank{children.length !== 1 ? "s" : ""}
                    </Badge>
                  )}
                </div>
                {qbank.description && clampedDepth === 0 && (
                  <p className="text-xs text-muted-foreground mt-0.5 truncate">{qbank.description}</p>
                )}
              </div>
              <div className="flex items-center gap-1.5 shrink-0 ml-auto">
                <span className={`font-medium text-violet-600 bg-violet-500/10 rounded-md ${clampedDepth === 0 ? "text-sm px-2.5 py-1" : "text-xs px-2 py-0.5"}`}>
                  {totalQs}<span className="hidden sm:inline"> MCQ{totalQs !== 1 ? "s" : ""}</span>
                </span>
                <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
                  {qbank.questionCount > 0 && (
                    <Link href={`/practice-qbank/${qbank.id}`} onClick={e => e.stopPropagation()}>
                      <Button variant="ghost" size="icon" className="h-7 w-7 text-violet-500 hover:text-violet-700 hover:bg-violet-500/10" title="Practice">
                        <Play className="h-3 w-3" />
                      </Button>
                    </Link>
                  )}
                  <Button
                    variant="ghost" size="icon"
                    className="h-7 w-7 text-muted-foreground hover:text-violet-600 hover:bg-violet-500/10"
                    title="Add sub-topic here"
                    onClick={e => { e.stopPropagation(); onAddChild(qbank.id); }}
                  >
                    <FolderPlus className="h-3 w-3" />
                  </Button>
                  <Button
                    variant="ghost" size="icon"
                    className="h-7 w-7 text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                    title="Delete"
                    onClick={e => { e.stopPropagation(); onDelete(qbank); }}
                  >
                    <Trash2 className="h-3 w-3" />
                  </Button>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {hasChildren && !collapsed && (
        <div className={indentClass}>
          {children.map(child => (
            <SubtopicRow
              key={child.id}
              qbank={child}
              depth={depth + 1}
              byParent={byParent}
              onAddChild={onAddChild}
              onDelete={onDelete}
            />
          ))}
          <button
            className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-muted-foreground rounded-md hover:text-violet-600 hover:bg-violet-500/5 transition-colors"
            onClick={() => onAddChild(qbank.id)}
          >
            <Plus className="h-3 w-3" />
            Add sub-topic to <span className="font-medium ml-0.5">{qbank.name}</span>
          </button>
        </div>
      )}
    </div>
  );
}

// ─── Main QbankDetail ─────────────────────────────────────────────────────────

export default function QbankDetail() {
  const [, params] = useRoute("/qbanks/:id");
  const id = Number(params?.id);
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const { data: qbank, isLoading: loadingQbank } = useGetQbank(id);
  const { data: questions, isLoading: loadingQuestions } = useListQbankQuestions(id);
  const updateQuestion = useUpdateQuestion();
  const deleteQuestion = useDeleteQuestion();

  const { data: allQbanks } = useListQbanks();
  const createSubtopic = useCreateQbank();
  const deleteQbankMutation = useDeleteQbank();

  const [search, setSearch] = useState("");
  const [activeTab, setActiveTab] = useState("questions");
  const [isExporting, setIsExporting] = useState(false);

  const [showNewSubDialog, setShowNewSubDialog] = useState(false);
  const [newSubParentId, setNewSubParentId] = useState<number | null>(null);
  const [newSubName, setNewSubName] = useState("");
  const [newSubDesc, setNewSubDesc] = useState("");
  const [isCreatingSub, setIsCreatingSub] = useState(false);

  const ancestors = useMemo<Qbank[]>(() => {
    if (!allQbanks) return [];
    const map = new Map((allQbanks as Qbank[]).map(q => [q.id, q]));
    const chain: Qbank[] = [];
    let current = map.get(id);
    while (current?.parentId) {
      const parent = map.get(current.parentId);
      if (!parent) break;
      chain.unshift(parent);
      current = parent;
    }
    return chain;
  }, [allQbanks, id]);

  const qbankByParent = useMemo<Map<number, Qbank[]>>(() => {
    const byParent = new Map<number, Qbank[]>();
    (allQbanks as Qbank[] ?? []).forEach(q => {
      if (q.parentId) {
        if (!byParent.has(q.parentId)) byParent.set(q.parentId, []);
        byParent.get(q.parentId)!.push(q);
      }
    });
    return byParent;
  }, [allQbanks]);

  const directSubtopics = useMemo<Qbank[]>(() => {
    return (qbankByParent.get(id) ?? []).sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" })
    );
  }, [qbankByParent, id]);

  const openAddSubtopic = (parentId: number) => {
    setNewSubParentId(parentId);
    setNewSubName("");
    setNewSubDesc("");
    setShowNewSubDialog(true);
  };

  const handleCreateSubtopic = () => {
    if (!newSubName.trim() || newSubParentId === null) return;
    setIsCreatingSub(true);
    createSubtopic.mutate(
      { data: { name: newSubName.trim(), description: newSubDesc.trim() || null, parentId: newSubParentId } },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getListQbanksQueryKey() });
          queryClient.invalidateQueries({ queryKey: getGetQbankQueryKey(id) });
          setShowNewSubDialog(false);
          toast({ title: "Sub-topic created" });
        },
        onError: () => toast({ title: "Failed to create sub-topic", variant: "destructive" }),
        onSettled: () => setIsCreatingSub(false),
      }
    );
  };

  const handleDeleteSubtopic = (qb: Qbank) => {
    const descendants = getAllDescendantIds(qb.id, qbankByParent);
    const totalMcqs = qb.questionCount + descendants.reduce((s, q) => s + q.questionCount, 0);
    const msg = descendants.length > 0
      ? `Delete "${qb.name}" and ALL ${descendants.length} sub-bank${descendants.length !== 1 ? "s" : ""} inside it?\n\nThis will permanently remove ${totalMcqs} MCQ${totalMcqs !== 1 ? "s" : ""}. This cannot be undone.`
      : `Delete "${qb.name}"? This will permanently remove ${totalMcqs} MCQ${totalMcqs !== 1 ? "s" : ""}. This cannot be undone.`;
    if (!confirm(msg)) return;
    deleteQbankMutation.mutate(
      { id: qb.id },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getListQbanksQueryKey() });
          queryClient.invalidateQueries({ queryKey: getGetQbankQueryKey(id) });
          toast({ title: "Sub-topic deleted" });
        },
        onError: () => toast({ title: "Failed to delete", variant: "destructive" }),
      }
    );
  };

  const handleExportJson = async () => {
    setIsExporting(true);
    try {
      const resp = await fetch(apiUrl(`api/qbanks/${id}/export-json`));
      if (!resp.ok) {
        const err = await resp.json().catch(() => ({})) as { error?: string };
        throw new Error(err.error ?? "Export failed.");
      }
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = Object.assign(document.createElement("a"), {
        href: url,
        download: `${(qbank?.name ?? "qbank").replace(/[^a-z0-9_\-]/gi, "_")}.ankigen-qbank.json`,
      });
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast({ title: "Export complete", description: `Downloaded ${qbank?.name}.ankigen-qbank.json` });
    } catch (err) {
      toast({ title: "Export failed", description: err instanceof Error ? err.message : "Something went wrong.", variant: "destructive" });
    } finally {
      setIsExporting(false);
    }
  };

  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim();
    if (!q) return questions ?? [];
    return (questions ?? []).filter(
      qu => qu.front.toLowerCase().includes(q) || (qu.back ?? "").toLowerCase().includes(q)
    );
  }, [questions, search]);

  const handleUpdate = (qId: number, data: { front?: string; back?: string; tags?: string | null }) => {
    updateQuestion.mutate(
      { id: qId, data },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getListQbankQuestionsQueryKey(id) });
          queryClient.invalidateQueries({ queryKey: getGetQbankQueryKey(id) });
          toast({ title: "Question updated" });
        },
        onError: () => toast({ title: "Failed to update", variant: "destructive" }),
      }
    );
  };

  const handleDelete = (qId: number) => {
    deleteQuestion.mutate(
      { id: qId },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getListQbankQuestionsQueryKey(id) });
          queryClient.invalidateQueries({ queryKey: getGetQbankQueryKey(id) });
          toast({ title: "Question deleted" });
        },
        onError: () => toast({ title: "Failed to delete", variant: "destructive" }),
      }
    );
  };

  if (loadingQbank) {
    return (
      <div className="space-y-6 animate-in fade-in duration-300">
        <Skeleton className="h-8 w-1/2" />
        <div className="space-y-3">{[1, 2, 3, 4].map(i => <Skeleton key={i} className="h-16 rounded-xl" />)}</div>
      </div>
    );
  }

  if (!qbank) {
    return (
      <div className="text-center py-20">
        <Stethoscope className="mx-auto h-10 w-10 text-muted-foreground mb-3 opacity-40" />
        <p className="font-medium text-muted-foreground">Question bank not found</p>
        <Link href="/decks">
          <Button variant="outline" className="mt-4 gap-2">
            <ArrowLeft className="h-4 w-4" /> Back to Library
          </Button>
        </Link>
      </div>
    );
  }

  const totalQuestions = questions?.length ?? 0;

  return (
    <div className="relative space-y-6 animate-in fade-in duration-500 pb-20">
      <AmbientOrbs color="hsl(262 84% 68% / 0.08)" className="rounded-3xl" />

      {/* Header */}
      <div className="relative flex items-start justify-between flex-wrap gap-4">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1 text-sm text-muted-foreground flex-wrap mb-3">
            <Link href="/decks?tab=qbanks" className="flex items-center gap-1 hover:text-violet-500 transition-colors shrink-0">
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>QBank Library</span>
            </Link>
            {ancestors.map(a => (
              <span key={a.id} className="flex items-center gap-1 min-w-0">
                <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-40" />
                <Link href={`/qbanks/${a.id}`} className="hover:text-violet-500 transition-colors truncate max-w-[120px] sm:max-w-[180px]">
                  {a.name}
                </Link>
              </span>
            ))}
            {ancestors.length > 0 && (
              <span className="flex items-center gap-1 min-w-0">
                <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-40" />
                <span className="text-foreground font-medium truncate max-w-[120px] sm:max-w-[180px]">{qbank.name}</span>
              </span>
            )}
          </div>
          <PageHeader
            icon={Stethoscope}
            iconColor="#a78bfa"
            iconGlow="hsl(262 84% 68% / 0.5)"
            gradient="from-violet-400 via-purple-400 to-fuchsia-500"
            title={qbank.name}
            subtitle={
              qbank.description
                ? qbank.description
                : `${totalQuestions} question${totalQuestions !== 1 ? "s" : ""} total`
            }
          />
        </div>
        <div className="flex items-center gap-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" disabled={isExporting} className="gap-2">
                <Download className="h-4 w-4" />
                {isExporting ? "Exporting…" : "Export"}
                <ChevronDown className="h-3.5 w-3.5 opacity-70" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
              <DropdownMenuItem className="gap-2.5 cursor-pointer" onClick={handleExportJson}>
                <FileJson className="h-4 w-4 text-blue-500" />
                <div>
                  <div className="text-sm font-medium">AnkiGen file (.json)</div>
                  <div className="text-xs text-muted-foreground">All questions with choices &amp; answers</div>
                </div>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          {totalQuestions > 0 && (
            <Link href={`/practice-qbank/${id}`}>
              <Button className="gap-2 bg-violet-600 hover:bg-violet-700 text-white shadow-sm shadow-violet-500/20">
                <Play className="h-4 w-4" /> Practice ({totalQuestions} MCQ{totalQuestions !== 1 ? "s" : ""})
              </Button>
            </Link>
          )}
        </div>
      </div>

      {/* Stats bar */}
      <div className="flex items-center gap-4 flex-wrap text-sm text-muted-foreground border-b pb-3">
        <span className="flex items-center gap-1.5">
          <FileText className="h-4 w-4 text-violet-500" />
          <span className="font-medium text-foreground">{totalQuestions}</span> question{totalQuestions !== 1 ? "s" : ""}
        </span>
        {directSubtopics.length > 0 && (
          <span className="flex items-center gap-1.5">
            <FolderOpen className="h-4 w-4 text-violet-400" />
            <span className="font-medium text-foreground">{directSubtopics.length}</span> sub-topic{directSubtopics.length !== 1 ? "s" : ""}
          </span>
        )}
      </div>

      {/* Tabs */}
      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList className="h-9 p-1 bg-muted/60">
          <TabsTrigger value="questions" className="gap-1.5 h-7 px-3 data-[state=active]:shadow-sm text-xs">
            <FileText className="h-3.5 w-3.5" /> Questions
          </TabsTrigger>
          <TabsTrigger value="subtopics" className="gap-1.5 h-7 px-3 data-[state=active]:shadow-sm text-xs">
            <FolderOpen className="h-3.5 w-3.5" /> Sub-topics
            {directSubtopics.length > 0 && (
              <span className="ml-0.5 text-[10px] font-bold bg-violet-500/15 text-violet-600 rounded px-1">
                {directSubtopics.length}
              </span>
            )}
          </TabsTrigger>
          <TabsTrigger value="performance" className="gap-1.5 h-7 px-3 data-[state=active]:shadow-sm text-xs">
            <BarChart2 className="h-3.5 w-3.5" /> Performance
          </TabsTrigger>
        </TabsList>

        {/* Questions tab */}
        <TabsContent value="questions" className="mt-4 space-y-4">
          {totalQuestions > 4 && (
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
              <Input
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Search questions…"
                className="pl-9 pr-9"
              />
              {search && (
                <button onClick={() => setSearch("")} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
          )}

          {loadingQuestions ? (
            <div className="space-y-3">{[1, 2, 3, 4, 5].map(i => <Skeleton key={i} className="h-16 rounded-xl" />)}</div>
          ) : totalQuestions === 0 ? (
            <div className="text-center py-16 border-2 border-dashed border-border/50 rounded-2xl">
              <Stethoscope className="mx-auto h-10 w-10 text-muted-foreground mb-3 opacity-40" />
              <p className="font-medium text-muted-foreground">No questions yet</p>
              <p className="text-sm text-muted-foreground mt-1">
                Generate a question bank from the{" "}
                <Link href="/generate" className="text-violet-600 hover:underline">Generate tab</Link>.
              </p>
            </div>
          ) : filtered.length === 0 ? (
            <div className="text-center py-12">
              <p className="text-muted-foreground">No questions match "{search}"</p>
              <Button variant="ghost" size="sm" className="mt-2" onClick={() => setSearch("")}>Clear search</Button>
            </div>
          ) : (
            <div className="space-y-2">
              {search && (
                <p className="text-sm text-muted-foreground">
                  {filtered.length} of {totalQuestions} question{totalQuestions !== 1 ? "s" : ""}
                </p>
              )}
              {filtered.map((q, i) => (
                <QuestionCard key={q.id} question={q} index={i} qbankId={id} onUpdate={handleUpdate} onDelete={handleDelete} />
              ))}
            </div>
          )}
        </TabsContent>

        {/* Sub-topics tab */}
        <TabsContent value="subtopics" className="mt-4">
          <div className="flex items-center justify-between mb-4">
            <p className="text-sm text-muted-foreground">
              {directSubtopics.length === 0
                ? "No sub-topics yet. Add one to organise nested question banks."
                : `${directSubtopics.length} direct sub-topic${directSubtopics.length !== 1 ? "s" : ""} — click any to open it.`}
            </p>
            <Button
              size="sm"
              variant="outline"
              className="gap-2 text-violet-600 border-violet-500/40 hover:bg-violet-500/10 hover:border-violet-500/60 shrink-0"
              onClick={() => openAddSubtopic(id)}
            >
              <FolderPlus className="h-4 w-4" />
              New Sub-topic
            </Button>
          </div>

          {directSubtopics.length === 0 ? (
            <div className="text-center py-16 border-2 border-dashed border-border/50 rounded-2xl">
              <FolderOpen className="mx-auto h-10 w-10 text-muted-foreground mb-3 opacity-30" />
              <p className="font-medium text-muted-foreground">No sub-topics</p>
              <p className="text-sm text-muted-foreground mt-1 max-w-xs mx-auto">
                Sub-topics let you organise question banks into unlimited levels of nesting.
              </p>
              <Button
                size="sm"
                variant="outline"
                className="mt-4 gap-2 text-violet-600 border-violet-500/40 hover:bg-violet-500/10"
                onClick={() => openAddSubtopic(id)}
              >
                <FolderPlus className="h-4 w-4" />
                Add first sub-topic
              </Button>
            </div>
          ) : (
            <div className="space-y-2">
              {directSubtopics.map(sub => (
                <SubtopicRow
                  key={sub.id}
                  qbank={sub}
                  depth={0}
                  byParent={qbankByParent}
                  onAddChild={openAddSubtopic}
                  onDelete={handleDeleteSubtopic}
                />
              ))}
              <button
                className="w-full flex items-center justify-center gap-2 px-3 py-2.5 mt-2 text-sm text-muted-foreground rounded-xl border border-dashed border-border/60 hover:text-violet-600 hover:bg-violet-500/5 hover:border-violet-500/40 transition-colors"
                onClick={() => openAddSubtopic(id)}
              >
                <FolderPlus className="h-4 w-4" />
                Add another sub-topic
              </button>
            </div>
          )}
        </TabsContent>

        {/* Performance tab */}
        <TabsContent value="performance" className="mt-4">
          <PerformanceTab qbankId={id} />
        </TabsContent>
      </Tabs>

      {/* New Sub-topic Dialog */}
      <Dialog open={showNewSubDialog} onOpenChange={setShowNewSubDialog}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <FolderPlus className="h-5 w-5 text-violet-500" />
              New Sub-topic
            </DialogTitle>
            <DialogDescription>
              Create a nested question bank under{" "}
              <span className="font-medium">
                {newSubParentId === id
                  ? qbank.name
                  : (allQbanks as Qbank[] ?? []).find(q => q.id === newSubParentId)?.name ?? "this bank"}
              </span>
              .
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="sub-name">Name <span className="text-destructive">*</span></Label>
              <Input
                id="sub-name"
                placeholder="e.g. Arrhythmias"
                value={newSubName}
                onChange={e => setNewSubName(e.target.value)}
                onKeyDown={e => { if (e.key === "Enter" && newSubName.trim()) handleCreateSubtopic(); }}
                autoFocus
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="sub-desc">Description <span className="text-xs text-muted-foreground">(optional)</span></Label>
              <Textarea
                id="sub-desc"
                placeholder="Brief description…"
                value={newSubDesc}
                onChange={e => setNewSubDesc(e.target.value)}
                rows={2}
                className="resize-none"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowNewSubDialog(false)} disabled={isCreatingSub}>
              Cancel
            </Button>
            <Button
              onClick={handleCreateSubtopic}
              disabled={!newSubName.trim() || isCreatingSub}
              className="gap-2 bg-violet-600 hover:bg-violet-700 text-white"
            >
              {isCreatingSub ? <Loader2 className="h-4 w-4 animate-spin" /> : <FolderPlus className="h-4 w-4" />}
              Create Sub-topic
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
