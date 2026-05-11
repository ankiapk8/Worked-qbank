import { useState, useRef, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import {
  Package, FileJson, Download, Check,
  AlertCircle, Upload, Loader2, Table2,
  ArrowUpDown, FileText, HardDrive,
} from "lucide-react";
import { apiUrl } from "@/lib/utils";
import { cn } from "@/lib/utils";

type ExportFormat = "apkg" | "json" | "csv";
type ExportPhase = "idle" | "exporting" | "success" | "error";
type ImportPhase = "idle" | "dragging" | "preview" | "importing" | "success" | "error";

interface FilePreview {
  name: string;
  format: "json" | "csv";
  file: File;
  fileSizeBytes: number;
  // Parsed metadata (may be absent for large files)
  deckName?: string;
  deckCount?: number;
  cardCount?: number;
  qbankCount?: number;
  questionCount?: number;
  largeFile?: boolean; // skipped deep parsing
}

export interface ExportImportModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  deckId?: number;
  deckName?: string;
  libraryRootIds?: number[];
  onImportSuccess?: () => void;
  defaultTab?: "export" | "import";
}

const FORMAT_DEFS = [
  {
    id: "apkg" as const,
    label: "Anki Package",
    ext: ".apkg",
    desc: "Opens in Anki desktop & AnkiMobile",
    Icon: Package,
    iconColor: "#a78bfa",
    accentClass: "border-violet-500 ring-violet-500/25",
    idleClass: "border-border/60 hover:border-violet-400/50",
    bgActive: "bg-violet-500/6",
    iconBg: "bg-violet-500/12",
    badgeClass: "bg-violet-500/12 text-violet-700 dark:text-violet-300",
    glowColor: "rgba(167,139,250,0.3)",
  },
  {
    id: "json" as const,
    label: "AnkiGen File",
    ext: ".json",
    desc: "Full backup with images & question banks",
    Icon: FileJson,
    iconColor: "#60a5fa",
    accentClass: "border-blue-500 ring-blue-500/25",
    idleClass: "border-border/60 hover:border-blue-400/50",
    bgActive: "bg-blue-500/6",
    iconBg: "bg-blue-500/12",
    badgeClass: "bg-blue-500/12 text-blue-700 dark:text-blue-300",
    glowColor: "rgba(96,165,250,0.3)",
  },
  {
    id: "csv" as const,
    label: "Spreadsheet",
    ext: ".csv",
    desc: "For Excel, Google Sheets or plain Anki",
    Icon: Table2,
    iconColor: "#34d399",
    accentClass: "border-emerald-500 ring-emerald-500/25",
    idleClass: "border-border/60 hover:border-emerald-400/50",
    bgActive: "bg-emerald-500/6",
    iconBg: "bg-emerald-500/12",
    badgeClass: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
    glowColor: "rgba(52,211,153,0.3)",
  },
] as const;

/** Only read up to 20 MB for preview parsing; above that show file info only. */
const LARGE_FILE_THRESHOLD = 20 * 1024 * 1024;

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function countCsvRows(csv: string): number {
  return Math.max(0, csv.split(/\r?\n/).filter(l => l.trim()).length - 1);
}

function extractJsonPreview(text: string): Partial<FilePreview> {
  try {
    const data = JSON.parse(text) as Record<string, unknown>;
    if (data.format !== "ankigen-deck") return {};

    let cardCount = 0;
    let deckCount = 0;
    let qbankCount = 0;
    let questionCount = 0;

    function walkDeck(node: Record<string, unknown>) {
      deckCount++;
      if (Array.isArray(node.cards)) cardCount += node.cards.length;
      if (Array.isArray(node.subDecks)) (node.subDecks as Record<string, unknown>[]).forEach(walkDeck);
    }
    function walkQbank(node: Record<string, unknown>) {
      qbankCount++;
      if (Array.isArray(node.questions)) questionCount += node.questions.length;
      if (Array.isArray(node.subBanks)) (node.subBanks as Record<string, unknown>[]).forEach(walkQbank);
    }

    const roots: Record<string, unknown>[] = Array.isArray(data.roots)
      ? (data.roots as Record<string, unknown>[])
      : data.root ? [data.root as Record<string, unknown>] : [];
    roots.forEach(walkDeck);

    if (Array.isArray(data.qbanks)) {
      (data.qbanks as Record<string, unknown>[]).forEach(walkQbank);
    }

    const deckName = roots.length === 1
      ? (roots[0].name as string)
      : roots.length > 1
      ? `${roots.length} deck${roots.length !== 1 ? "s" : ""}`
      : undefined;

    return { deckName, deckCount: deckCount || undefined, cardCount: cardCount || undefined, qbankCount: qbankCount || undefined, questionCount: questionCount || undefined };
  } catch {
    return {};
  }
}

/** For large files, read first 8 KB to extract the deck name only. */
async function extractNameFromLargeJson(file: File): Promise<string | undefined> {
  try {
    const chunk = await file.slice(0, 8192).text();
    const match = chunk.match(/"name"\s*:\s*"((?:[^"\\]|\\.)*)"/);
    return match ? match[1].replace(/\\"/g, '"') : undefined;
  } catch {
    return undefined;
  }
}

export function ExportImportModal({
  open,
  onOpenChange,
  deckId,
  deckName,
  libraryRootIds,
  onImportSuccess,
  defaultTab = "export",
}: ExportImportModalProps) {
  const [tab, setTab] = useState<"export" | "import">(defaultTab);
  const [format, setFormat] = useState<ExportFormat>("apkg");
  const [exportPhase, setExportPhase] = useState<ExportPhase>("idle");
  const [exportProgress, setExportProgress] = useState(0);
  const [exportError, setExportError] = useState("");
  const [importPhase, setImportPhase] = useState<ImportPhase>("idle");
  const [preview, setPreview] = useState<FilePreview | null>(null);
  const [importError, setImportError] = useState("");
  const [importResult, setImportResult] = useState<{ deckCount: number; cardCount: number; qbankCount?: number; questionCount?: number } | null>(null);

  const importInputRef = useRef<HTMLInputElement>(null);
  const dragCounterRef = useRef(0);
  const progressIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const isLibrary = !deckId;
  const exportLabel = deckName ?? "Library";

  const resetExport = () => {
    setExportPhase("idle");
    setExportProgress(0);
    setExportError("");
  };

  const resetImport = () => {
    setImportPhase("idle");
    setPreview(null);
    setImportError("");
    setImportResult(null);
    dragCounterRef.current = 0;
  };

  const handleClose = () => {
    if (exportPhase === "exporting" || importPhase === "importing") return;
    resetExport();
    resetImport();
    onOpenChange(false);
  };

  const downloadBlob = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const a = Object.assign(document.createElement("a"), { href: url, download: filename });
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleExport = async () => {
    setExportPhase("exporting");
    setExportProgress(0);

    progressIntervalRef.current = setInterval(() => {
      setExportProgress(p => Math.min(p + Math.random() * 12 + 3, 88));
    }, 180);

    try {
      let resp: Response;
      let filename: string;
      const safeName = exportLabel.replace(/[^a-z0-9_\-]/gi, "_");

      if (format === "apkg") {
        const deckIds = deckId ? [deckId] : (libraryRootIds ?? []);
        if (deckIds.length === 0) throw new Error("No decks to export.");
        resp = await fetch(apiUrl("api/export-apkg"), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ deckIds, exportName: exportLabel }),
        });
        filename = `${safeName}.apkg`;
      } else if (format === "json") {
        resp = deckId
          ? await fetch(apiUrl(`api/decks/${deckId}/export-json`))
          : await fetch(apiUrl("api/export-all-json"));
        filename = deckId
          ? `${safeName}.ankigen.json`
          : `ankigen-library-${new Date().toISOString().slice(0, 10)}.ankigen.json`;
      } else {
        resp = deckId
          ? await fetch(apiUrl(`api/decks/${deckId}/export-csv`))
          : await fetch(apiUrl("api/export-all-csv"));
        filename = deckId
          ? `${safeName}.csv`
          : `ankigen-library-${new Date().toISOString().slice(0, 10)}.csv`;
      }

      if (!resp.ok) {
        const err = await resp.json().catch(() => ({}));
        throw new Error((err as { error?: string }).error ?? "Export failed.");
      }

      const blob = await resp.blob();
      clearInterval(progressIntervalRef.current!);
      progressIntervalRef.current = null;
      setExportProgress(100);
      await new Promise(r => setTimeout(r, 350));
      downloadBlob(blob, filename);
      setExportPhase("success");
    } catch (err) {
      if (progressIntervalRef.current) {
        clearInterval(progressIntervalRef.current);
        progressIntervalRef.current = null;
      }
      setExportError(err instanceof Error ? err.message : "Export failed.");
      setExportPhase("error");
    }
  };

  const processFile = useCallback(async (file: File) => {
    const lower = file.name.toLowerCase();
    const isJson = lower.endsWith(".json");
    const isCsv = lower.endsWith(".csv");

    if (!isJson && !isCsv) {
      setImportError("Please drop a .ankigen.json or .csv file.");
      setImportPhase("idle");
      return;
    }

    const baseName = file.name.replace(/\.(ankigen\.json|json|csv)$/i, "");

    if (isJson) {
      if (file.size > LARGE_FILE_THRESHOLD) {
        // Large file — only read first 8 KB for name extraction
        const deckName = await extractNameFromLargeJson(file);
        setPreview({
          name: baseName,
          format: "json",
          file,
          fileSizeBytes: file.size,
          deckName,
          largeFile: true,
        });
      } else {
        const content = await file.text();
        const extra = extractJsonPreview(content);
        setPreview({
          name: baseName,
          format: "json",
          file,
          fileSizeBytes: file.size,
          ...extra,
        });
      }
    } else {
      const content = await file.text();
      const rowCount = countCsvRows(content);
      setPreview({
        name: baseName,
        format: "csv",
        file,
        fileSizeBytes: file.size,
        cardCount: rowCount,
      });
    }

    setImportPhase("preview");
  }, []);

  const handleDragEnter = (e: React.DragEvent) => {
    e.preventDefault();
    dragCounterRef.current++;
    if (importPhase !== "preview") setImportPhase("dragging");
  };
  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    dragCounterRef.current--;
    if (dragCounterRef.current <= 0) {
      dragCounterRef.current = 0;
      if (importPhase === "dragging") setImportPhase("idle");
    }
  };
  const handleDragOver = (e: React.DragEvent) => { e.preventDefault(); };
  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    dragCounterRef.current = 0;
    setImportError("");
    const file = e.dataTransfer.files[0];
    if (file) await processFile(file);
  };
  const handleFileInput = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setImportError("");
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) await processFile(file);
  };

  const handleImport = async () => {
    if (!preview) return;
    setImportPhase("importing");
    setImportError("");

    try {
      let resp: Response;

      if (preview.format === "json") {
        // Send the File object directly as the request body — no memory copy needed.
        // The browser streams it; Express reads the JSON body from the stream.
        resp = await fetch(apiUrl("api/import-deck-json"), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: preview.file,
        });
      } else {
        // CSV: read content and send as JSON payload
        const csvContent = await preview.file.text();
        resp = await fetch(apiUrl("api/import-deck-csv"), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: preview.name, csv: csvContent }),
        });
      }

      if (!resp.ok) {
        const err = await resp.json().catch(() => ({}));
        throw new Error((err as { error?: string }).error ?? "Import failed.");
      }

      const result = await resp.json() as { deckCount?: number; cardCount?: number; qbankCount?: number; questionCount?: number };
      setImportResult({
        deckCount: result.deckCount ?? 0,
        cardCount: result.cardCount ?? 0,
        qbankCount: result.qbankCount,
        questionCount: result.questionCount,
      });
      setImportPhase("success");
      onImportSuccess?.();
    } catch (err) {
      setImportError(err instanceof Error ? err.message : "Import failed.");
      setImportPhase("preview");
    }
  };

  const selectedDef = FORMAT_DEFS.find(f => f.id === format)!;

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="max-w-[520px] p-0 overflow-hidden gap-0 border-border/60 shadow-2xl">
        <DialogHeader className="px-6 pt-5 pb-4 border-b border-border/50">
          <DialogTitle className="flex items-center gap-2.5 text-base font-semibold">
            <div className="h-7 w-7 rounded-lg bg-primary/10 flex items-center justify-center">
              <ArrowUpDown className="h-3.5 w-3.5 text-primary" />
            </div>
            Export &amp; Import
          </DialogTitle>
        </DialogHeader>

        {/* Tab switcher */}
        <div className="flex border-b border-border/50 px-6">
          {(["export", "import"] as const).map(t => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={cn(
                "py-3 px-1 mr-5 text-sm font-medium border-b-2 transition-colors capitalize",
                tab === t
                  ? "border-primary text-primary"
                  : "border-transparent text-muted-foreground hover:text-foreground"
              )}
            >
              {t === "export" ? (
                <span className="flex items-center gap-1.5"><Download className="h-3.5 w-3.5" /> Export</span>
              ) : (
                <span className="flex items-center gap-1.5"><Upload className="h-3.5 w-3.5" /> Import</span>
              )}
            </button>
          ))}
        </div>

        <div className="p-6 min-h-[340px]">
          <AnimatePresence mode="wait">
            {tab === "export" ? (
              <motion.div
                key="export-tab"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.2 }}
                className="space-y-5"
              >
                {/* Scope label */}
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
                    Exporting
                  </span>
                  <span className="text-xs font-medium bg-muted/60 border border-border/50 px-2 py-0.5 rounded-full flex items-center gap-1.5">
                    <FileText className="h-3 w-3 text-muted-foreground" />
                    {isLibrary ? "Entire Library" : exportLabel}
                  </span>
                </div>

                {/* Format cards */}
                <div className="grid grid-cols-3 gap-3" style={{ perspective: "900px" }}>
                  {FORMAT_DEFS.map(def => {
                    const isActive = format === def.id;
                    return (
                      <motion.button
                        key={def.id}
                        onClick={() => { setFormat(def.id); resetExport(); }}
                        disabled={exportPhase === "exporting"}
                        className={cn(
                          "relative rounded-2xl border-2 p-4 text-left transition-colors duration-150 focus:outline-none",
                          isActive
                            ? `${def.accentClass} ring-2 ${def.bgActive}`
                            : def.idleClass,
                          "disabled:opacity-50 disabled:pointer-events-none"
                        )}
                        style={isActive ? { boxShadow: `0 4px 24px ${def.glowColor}` } : {}}
                        whileHover={exportPhase === "idle" ? { rotateX: -6, rotateY: 3, scale: 1.04, z: 18 } : {}}
                        whileTap={{ scale: 0.97 }}
                        animate={isActive ? { rotateX: -2, scale: 1.02, z: 6 } : { rotateX: 0, scale: 1, z: 0 }}
                        transition={{ type: "spring", stiffness: 380, damping: 22 }}
                      >
                        <div className={cn("h-8 w-8 rounded-xl flex items-center justify-center mb-3", def.iconBg)}>
                          <def.Icon className="h-4 w-4" style={{ color: def.iconColor }} />
                        </div>
                        <div className="text-[11px] font-bold text-foreground leading-snug">{def.label}</div>
                        <div className={cn("mt-1 text-[10px] font-semibold px-1.5 py-0.5 rounded-full inline-block", def.badgeClass)}>
                          {def.ext}
                        </div>
                        <div className="text-[10px] text-muted-foreground mt-1.5 leading-snug">{def.desc}</div>
                        {isActive && (
                          <motion.div
                            layoutId="format-check"
                            className="absolute top-2 right-2 h-4 w-4 rounded-full bg-primary flex items-center justify-center"
                            initial={{ scale: 0 }}
                            animate={{ scale: 1 }}
                            transition={{ type: "spring", stiffness: 500, damping: 25 }}
                          >
                            <Check className="h-2.5 w-2.5 text-primary-foreground stroke-[3]" />
                          </motion.div>
                        )}
                      </motion.button>
                    );
                  })}
                </div>

                {/* Export action area */}
                <AnimatePresence mode="wait">
                  {exportPhase === "idle" && (
                    <motion.div
                      key="idle"
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -6 }}
                      transition={{ duration: 0.18 }}
                    >
                      <Button
                        onClick={handleExport}
                        className="w-full gap-2 h-11 text-sm font-semibold"
                        disabled={isLibrary && (!libraryRootIds || libraryRootIds.length === 0) && format === "apkg"}
                      >
                        <Download className="h-4 w-4" />
                        Export {exportLabel} as {selectedDef.ext}
                      </Button>
                    </motion.div>
                  )}

                  {exportPhase === "exporting" && (
                    <motion.div
                      key="progress"
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -6 }}
                      transition={{ duration: 0.18 }}
                      className="space-y-3"
                    >
                      <div className="flex items-center justify-between text-sm">
                        <span className="text-muted-foreground flex items-center gap-2">
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          Building {selectedDef.ext} file…
                        </span>
                        <span className="font-semibold tabular-nums">{Math.round(exportProgress)}%</span>
                      </div>
                      <div className="h-2 rounded-full bg-muted overflow-hidden">
                        <motion.div
                          className="h-full rounded-full"
                          style={{ background: `linear-gradient(90deg, ${selectedDef.glowColor.replace("0.3", "0.8")}, ${selectedDef.iconColor})` }}
                          animate={{ width: `${exportProgress}%` }}
                          transition={{ duration: 0.25, ease: "easeOut" }}
                        />
                      </div>
                    </motion.div>
                  )}

                  {exportPhase === "success" && (
                    <motion.div
                      key="success"
                      initial={{ opacity: 0, scale: 0.96, y: 6 }}
                      animate={{ opacity: 1, scale: 1, y: 0 }}
                      exit={{ opacity: 0 }}
                      transition={{ type: "spring", stiffness: 380, damping: 24 }}
                      className="rounded-xl bg-emerald-500/8 border border-emerald-500/30 p-4 flex items-center gap-3"
                    >
                      <motion.div
                        className="h-9 w-9 rounded-full bg-emerald-500 flex items-center justify-center shrink-0 shadow-sm shadow-emerald-500/30"
                        initial={{ scale: 0 }}
                        animate={{ scale: 1 }}
                        transition={{ type: "spring", stiffness: 500, damping: 22, delay: 0.1 }}
                      >
                        <Check className="h-5 w-5 text-white stroke-[2.5]" />
                      </motion.div>
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-semibold text-emerald-700 dark:text-emerald-300">Download started</div>
                        <div className="text-xs text-muted-foreground">Your {selectedDef.ext} file is ready</div>
                      </div>
                      <Button variant="ghost" size="sm" className="shrink-0 text-xs" onClick={resetExport}>
                        Export again
                      </Button>
                    </motion.div>
                  )}

                  {exportPhase === "error" && (
                    <motion.div
                      key="error"
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0 }}
                      className="rounded-xl bg-destructive/8 border border-destructive/30 p-4 flex items-start gap-3"
                    >
                      <AlertCircle className="h-4 w-4 text-destructive mt-0.5 shrink-0" />
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-medium text-destructive">Export failed</div>
                        <div className="text-xs text-muted-foreground mt-0.5">{exportError}</div>
                      </div>
                      <Button variant="ghost" size="sm" className="shrink-0 text-xs" onClick={resetExport}>
                        Retry
                      </Button>
                    </motion.div>
                  )}
                </AnimatePresence>
              </motion.div>
            ) : (
              <motion.div
                key="import-tab"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.2 }}
                className="space-y-4"
              >
                <AnimatePresence mode="wait">
                  {(importPhase === "idle" || importPhase === "dragging") && (
                    <motion.div
                      key="dropzone"
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0, scale: 0.97 }}
                      transition={{ duration: 0.18 }}
                    >
                      <div
                        className={cn(
                          "relative w-full rounded-2xl border-2 border-dashed transition-colors duration-200 cursor-pointer overflow-hidden",
                          importPhase === "dragging"
                            ? "border-primary bg-primary/5"
                            : "border-border/60 hover:border-primary/40 hover:bg-muted/30"
                        )}
                        style={{ minHeight: 200 }}
                        onDragEnter={handleDragEnter}
                        onDragLeave={handleDragLeave}
                        onDragOver={handleDragOver}
                        onDrop={handleDrop}
                        onClick={() => importInputRef.current?.click()}
                      >
                        {/* Animated lid */}
                        <motion.div
                          className="absolute top-0 left-0 right-0 rounded-t-2xl overflow-hidden pointer-events-none"
                          style={{
                            height: "40%",
                            transformOrigin: "bottom center",
                            transformStyle: "preserve-3d",
                          }}
                          animate={{ rotateX: importPhase === "dragging" ? -42 : 0 }}
                          transition={{ type: "spring", stiffness: 260, damping: 22 }}
                        >
                          <div className={cn("w-full h-full rounded-t-2xl transition-colors duration-200", importPhase === "dragging" ? "bg-primary/10" : "bg-muted/30")} />
                          <div className="absolute inset-x-0 bottom-0 h-px bg-border/40" />
                        </motion.div>

                        <div className="relative z-10 flex flex-col items-center justify-center py-12 px-6 gap-4">
                          <motion.div
                            animate={importPhase === "dragging" ? { scale: 1.12, y: -6 } : { scale: 1, y: 0 }}
                            transition={{ type: "spring", stiffness: 300, damping: 20 }}
                            className={cn(
                              "h-14 w-14 rounded-2xl flex items-center justify-center shadow-sm transition-colors duration-200",
                              importPhase === "dragging" ? "bg-primary/15 shadow-primary/20" : "bg-muted/60"
                            )}
                          >
                            <Upload className={cn("h-7 w-7 transition-colors duration-200", importPhase === "dragging" ? "text-primary" : "text-muted-foreground")} />
                          </motion.div>

                          <div className="text-center">
                            <p className={cn("text-sm font-semibold transition-colors duration-200", importPhase === "dragging" ? "text-primary" : "text-foreground")}>
                              {importPhase === "dragging" ? "Release to import" : "Drop your file here"}
                            </p>
                            <p className="text-xs text-muted-foreground mt-1">
                              or <span className="underline underline-offset-2">click to browse</span>
                            </p>
                          </div>

                          <div className="flex items-center gap-2">
                            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-blue-500/12 text-blue-700 dark:text-blue-300 border border-blue-500/20">.ankigen.json</span>
                            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20">.csv</span>
                          </div>
                        </div>
                      </div>

                      {importError && (
                        <motion.p initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} className="text-xs text-destructive flex items-center gap-1.5 mt-2">
                          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                          {importError}
                        </motion.p>
                      )}
                    </motion.div>
                  )}

                  {(importPhase === "preview" || importPhase === "importing") && preview && (
                    <motion.div
                      key="preview"
                      initial={{ opacity: 0, y: 12, scale: 0.98 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: -8 }}
                      transition={{ type: "spring", stiffness: 380, damping: 26 }}
                      className="space-y-4"
                    >
                      <div className="rounded-2xl border border-border/60 bg-card/60 backdrop-blur-sm p-4">
                        <div className="flex items-start gap-3">
                          <div className={cn("h-10 w-10 rounded-xl flex items-center justify-center shrink-0", preview.format === "json" ? "bg-blue-500/12" : "bg-emerald-500/12")}>
                            {preview.format === "json"
                              ? <FileJson className="h-5 w-5 text-blue-500" />
                              : <Table2 className="h-5 w-5 text-emerald-500" />
                            }
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-semibold truncate">{preview.name}</p>
                            <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                              <span className={cn("text-[10px] font-bold px-1.5 py-0.5 rounded-full", preview.format === "json" ? "bg-blue-500/12 text-blue-700 dark:text-blue-300" : "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300")}>
                                {preview.format === "json" ? ".ankigen.json" : ".csv"}
                              </span>
                              <span className="text-[10px] text-muted-foreground flex items-center gap-0.5">
                                <HardDrive className="h-2.5 w-2.5" />
                                {formatBytes(preview.fileSizeBytes)}
                              </span>
                              {preview.deckName && (
                                <span className="text-xs text-muted-foreground truncate">"{preview.deckName}"</span>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* Stats */}
                        {preview.largeFile ? (
                          <div className="mt-3 pt-3 border-t border-border/40">
                            <p className="text-xs text-muted-foreground flex items-center gap-1.5">
                              <HardDrive className="h-3 w-3 shrink-0" />
                              Large file — card count not shown. It will be imported in full.
                            </p>
                          </div>
                        ) : (
                          <div className="mt-3 pt-3 border-t border-border/40 flex gap-4 flex-wrap">
                            {preview.deckCount !== undefined && preview.deckCount > 0 && (
                              <div className="text-center">
                                <div className="text-lg font-bold font-serif">{preview.deckCount}</div>
                                <div className="text-[10px] text-muted-foreground uppercase tracking-wider">deck{preview.deckCount !== 1 ? "s" : ""}</div>
                              </div>
                            )}
                            {preview.cardCount !== undefined && preview.cardCount > 0 && (
                              <div className="text-center">
                                <div className="text-lg font-bold font-serif">{preview.cardCount}</div>
                                <div className="text-[10px] text-muted-foreground uppercase tracking-wider">card{preview.cardCount !== 1 ? "s" : ""}</div>
                              </div>
                            )}
                            {preview.qbankCount !== undefined && preview.qbankCount > 0 && (
                              <div className="text-center">
                                <div className="text-lg font-bold font-serif text-violet-600 dark:text-violet-400">{preview.qbankCount}</div>
                                <div className="text-[10px] text-muted-foreground uppercase tracking-wider">q-bank{preview.qbankCount !== 1 ? "s" : ""}</div>
                              </div>
                            )}
                            {preview.questionCount !== undefined && preview.questionCount > 0 && (
                              <div className="text-center">
                                <div className="text-lg font-bold font-serif text-violet-600 dark:text-violet-400">{preview.questionCount}</div>
                                <div className="text-[10px] text-muted-foreground uppercase tracking-wider">question{preview.questionCount !== 1 ? "s" : ""}</div>
                              </div>
                            )}
                          </div>
                        )}
                      </div>

                      {importError && (
                        <motion.p initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} className="text-xs text-destructive flex items-center gap-1.5">
                          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                          {importError}
                        </motion.p>
                      )}

                      <div className="flex gap-2">
                        <Button variant="outline" className="flex-1" onClick={resetImport} disabled={importPhase === "importing"}>
                          Choose different file
                        </Button>
                        <Button className="flex-1 gap-2" onClick={handleImport} disabled={importPhase === "importing"}>
                          {importPhase === "importing"
                            ? <><Loader2 className="h-4 w-4 animate-spin" /> Importing…</>
                            : <><Upload className="h-4 w-4" /> Import</>
                          }
                        </Button>
                      </div>
                    </motion.div>
                  )}

                  {importPhase === "success" && (
                    <motion.div
                      key="import-success"
                      initial={{ opacity: 0, scale: 0.95, y: 10 }}
                      animate={{ opacity: 1, scale: 1, y: 0 }}
                      transition={{ type: "spring", stiffness: 380, damping: 24 }}
                      className="flex flex-col items-center justify-center py-8 gap-5"
                    >
                      <motion.div
                        className="h-16 w-16 rounded-2xl bg-emerald-500 flex items-center justify-center shadow-lg shadow-emerald-500/30"
                        initial={{ scale: 0, rotate: -15 }}
                        animate={{ scale: 1, rotate: 0 }}
                        transition={{ type: "spring", stiffness: 460, damping: 22, delay: 0.08 }}
                      >
                        <Check className="h-8 w-8 text-white stroke-[2.5]" />
                      </motion.div>
                      <div className="text-center">
                        <p className="text-base font-semibold">Import complete</p>
                        {importResult && (
                          <div className="flex items-center justify-center gap-4 mt-3">
                            {importResult.deckCount > 0 && (
                              <div className="text-center">
                                <div className="text-xl font-bold font-serif">{importResult.cardCount}</div>
                                <div className="text-[10px] text-muted-foreground uppercase tracking-wider">flashcard{importResult.cardCount !== 1 ? "s" : ""}</div>
                              </div>
                            )}
                            {importResult.qbankCount !== undefined && importResult.qbankCount > 0 && (
                              <div className="text-center">
                                <div className="text-xl font-bold font-serif text-violet-600 dark:text-violet-400">{importResult.questionCount}</div>
                                <div className="text-[10px] text-muted-foreground uppercase tracking-wider">question{importResult.questionCount !== 1 ? "s" : ""}</div>
                              </div>
                            )}
                          </div>
                        )}
                        {preview && <p className="text-sm text-muted-foreground mt-2">"{preview.name}" added to your library</p>}
                      </div>
                      <div className="flex gap-2">
                        <Button variant="outline" onClick={resetImport}>Import another</Button>
                        <Button onClick={handleClose}>Done</Button>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>

                <input ref={importInputRef} type="file" accept=".json,.csv,application/json,text/csv" className="hidden" onChange={handleFileInput} />
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </DialogContent>
    </Dialog>
  );
}
