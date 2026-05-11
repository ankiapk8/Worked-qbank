import { Router, type IRouter } from "express";
import { inArray } from "drizzle-orm";
import { db, decksTable, cardsTable, qbanksTable, questionsTable } from "@workspace/db";

const router: IRouter = Router();

const FORMAT_VERSION = 3;
const BATCH_SIZE = 50;

// ── Deck types ─────────────────────────────────────────────────────────────

type ExportedCard = {
  front: string;
  back: string;
  tags: string | null;
  image: string | null;
  sourceImage?: string | null;
  bbox?: string | null;
  cardType?: string | null;
  choices?: string | null;
  correctIndex?: number | null;
  pageNumber?: number | null;
};

type ExportedNode = {
  name: string;
  description: string | null;
  cards: ExportedCard[];
  subDecks: ExportedNode[];
};

// ── Qbank types ────────────────────────────────────────────────────────────

type ExportedQuestion = {
  front: string;
  back: string;
  choices: string | null;
  correctIndex: number | null;
  tags: string | null;
  pageNumber: number | null;
};

type ExportedQbankNode = {
  name: string;
  description: string | null;
  questions: ExportedQuestion[];
  subBanks: ExportedQbankNode[];
};

// ── File wrapper ───────────────────────────────────────────────────────────

type ExportedFile = {
  format: "ankigen-deck";
  version: number;
  exportedAt: string;
  root?: ExportedNode;
  roots?: ExportedNode[];
  qbanks?: ExportedQbankNode[];
};

// ── Build helpers ──────────────────────────────────────────────────────────

function buildNode(
  deckId: number,
  allDecks: (typeof decksTable.$inferSelect)[],
  cardsByDeck: Map<number, (typeof cardsTable.$inferSelect)[]>
): ExportedNode {
  const deck = allDecks.find(d => d.id === deckId)!;
  const children = allDecks.filter(d => d.parentId === deckId);
  const cards = cardsByDeck.get(deckId) ?? [];
  return {
    name: deck.name,
    description: deck.description ?? null,
    cards: cards.map(c => ({
      front: c.front,
      back: c.back,
      tags: c.tags ?? null,
      image: c.image ?? null,
      sourceImage: c.sourceImage ?? null,
      bbox: c.bbox ?? null,
      cardType: c.cardType ?? null,
      choices: c.choices ?? null,
      correctIndex: c.correctIndex ?? null,
      pageNumber: c.pageNumber ?? null,
    })),
    subDecks: children.map(c => buildNode(c.id, allDecks, cardsByDeck)),
  };
}

function buildQbankNode(
  qbankId: number,
  allQbanks: (typeof qbanksTable.$inferSelect)[],
  questionsByQbank: Map<number, (typeof questionsTable.$inferSelect)[]>
): ExportedQbankNode {
  const qb = allQbanks.find(q => q.id === qbankId)!;
  const children = allQbanks.filter(q => q.parentId === qbankId);
  const questions = questionsByQbank.get(qbankId) ?? [];
  return {
    name: qb.name,
    description: qb.description ?? null,
    questions: questions.map(q => ({
      front: q.front,
      back: q.back,
      choices: q.choices ?? null,
      correctIndex: q.correctIndex ?? null,
      tags: q.tags ?? null,
      pageNumber: q.pageNumber ?? null,
    })),
    subBanks: children.map(c => buildQbankNode(c.id, allQbanks, questionsByQbank)),
  };
}

// ── CSV helpers ────────────────────────────────────────────────────────────

function csvField(val: string | null | undefined): string {
  if (val == null || val === "") return '""';
  const s = String(val);
  return `"${s.replace(/"/g, '""')}"`;
}

function buildCsvRows(
  node: ReturnType<typeof buildNode>,
  deckPath: string,
  rows: string[][]
): void {
  for (const c of node.cards) {
    rows.push([deckPath, c.front, c.back, c.tags ?? "", String(c.pageNumber ?? "")]);
  }
  for (const sub of node.subDecks) {
    buildCsvRows(sub, `${deckPath}::${sub.name}`, rows);
  }
}

function parseCsvLine(line: string): string[] {
  const fields: string[] = [];
  let i = 0;
  while (i <= line.length) {
    if (line[i] === '"') {
      i++;
      let val = "";
      while (i < line.length) {
        if (line[i] === '"') {
          if (line[i + 1] === '"') { val += '"'; i += 2; }
          else { i++; break; }
        } else {
          val += line[i++];
        }
      }
      fields.push(val);
      if (line[i] === ",") i++;
    } else {
      const end = line.indexOf(",", i);
      if (end === -1) {
        fields.push(line.slice(i).trim());
        break;
      }
      fields.push(line.slice(i, end).trim());
      i = end + 1;
    }
  }
  return fields;
}

// ── Deck descendant helper ─────────────────────────────────────────────────

function descendantIds(
  parentId: number,
  allDecks: (typeof decksTable.$inferSelect)[]
): number[] {
  const direct = allDecks.filter(d => d.parentId === parentId).map(d => d.id);
  return [...direct, ...direct.flatMap(id => descendantIds(id, allDecks))];
}

function qbankDescendantIds(
  parentId: number,
  allQbanks: (typeof qbanksTable.$inferSelect)[]
): number[] {
  const direct = allQbanks.filter(q => q.parentId === parentId).map(q => q.id);
  return [...direct, ...direct.flatMap(id => qbankDescendantIds(id, allQbanks))];
}

// ── JSON export – entire library ───────────────────────────────────────────

router.get("/export-all-json", async (_req, res, next): Promise<void> => {
  try {
    const [allDecks, allQbanks] = await Promise.all([
      db.select().from(decksTable),
      db.select().from(qbanksTable),
    ]);

    const topDecks = allDecks
      .filter(d => d.parentId === null)
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }));
    const topQbanks = allQbanks
      .filter(q => q.parentId === null)
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }));

    if (topDecks.length === 0 && topQbanks.length === 0) {
      res.status(404).json({ error: "No decks to export." });
      return;
    }

    const [cards, questions] = await Promise.all([
      db.select().from(cardsTable).orderBy(cardsTable.createdAt),
      db.select().from(questionsTable).orderBy(questionsTable.createdAt),
    ]);

    const cardsByDeck = new Map<number, (typeof cardsTable.$inferSelect)[]>();
    for (const c of cards) {
      const list = cardsByDeck.get(c.deckId) ?? [];
      list.push(c);
      cardsByDeck.set(c.deckId, list);
    }

    const questionsByQbank = new Map<number, (typeof questionsTable.$inferSelect)[]>();
    for (const q of questions) {
      const list = questionsByQbank.get(q.qbankId) ?? [];
      list.push(q);
      questionsByQbank.set(q.qbankId, list);
    }

    const file: ExportedFile = {
      format: "ankigen-deck",
      version: FORMAT_VERSION,
      exportedAt: new Date().toISOString(),
      roots: topDecks.map(d => buildNode(d.id, allDecks, cardsByDeck)),
      qbanks: topQbanks.map(q => buildQbankNode(q.id, allQbanks, questionsByQbank)),
    };

    const stamp = new Date().toISOString().slice(0, 10);
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="ankigen-library-${stamp}.ankigen.json"`);
    res.end(JSON.stringify(file, null, 2));
  } catch (err) {
    next(err);
  }
});

// ── JSON export – single deck ──────────────────────────────────────────────

router.get("/decks/:id/export-json", async (req, res, next): Promise<void> => {
  const raw = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const id = parseInt(raw, 10);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid deck ID" }); return; }

  try {
    const allDecks = await db.select().from(decksTable);
    const root = allDecks.find(d => d.id === id);
    if (!root) { res.status(404).json({ error: "Deck not found" }); return; }

    const allIds = [id, ...descendantIds(id, allDecks)];
    const cards = await db.select().from(cardsTable).where(inArray(cardsTable.deckId, allIds)).orderBy(cardsTable.createdAt);

    const cardsByDeck = new Map<number, (typeof cardsTable.$inferSelect)[]>();
    for (const c of cards) {
      const list = cardsByDeck.get(c.deckId) ?? [];
      list.push(c);
      cardsByDeck.set(c.deckId, list);
    }

    const file: ExportedFile = {
      format: "ankigen-deck",
      version: FORMAT_VERSION,
      exportedAt: new Date().toISOString(),
      root: buildNode(id, allDecks, cardsByDeck),
    };

    const safeName = root.name.replace(/[^a-z0-9_\-]/gi, "_");
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${safeName}.ankigen.json"`);
    res.end(JSON.stringify(file, null, 2));
  } catch (err) {
    next(err);
  }
});

// ── CSV export – entire library ────────────────────────────────────────────

router.get("/export-all-csv", async (_req, res, next): Promise<void> => {
  try {
    const allDecks = await db.select().from(decksTable);
    const topLevel = allDecks
      .filter(d => d.parentId === null)
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }));

    if (topLevel.length === 0) { res.status(404).json({ error: "No decks to export." }); return; }

    const cards = await db.select().from(cardsTable).orderBy(cardsTable.createdAt);
    const cardsByDeck = new Map<number, (typeof cardsTable.$inferSelect)[]>();
    for (const c of cards) {
      const list = cardsByDeck.get(c.deckId) ?? [];
      list.push(c);
      cardsByDeck.set(c.deckId, list);
    }

    const nodes = topLevel.map(d => buildNode(d.id, allDecks, cardsByDeck));
    const rows: string[][] = [];
    for (const node of nodes) buildCsvRows(node, node.name, rows);

    const header = ["deck", "front", "back", "tags", "page"].map(csvField).join(",");
    const lines = [header, ...rows.map(r => r.map(csvField).join(","))];

    const stamp = new Date().toISOString().slice(0, 10);
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="ankigen-library-${stamp}.csv"`);
    res.end(lines.join("\r\n"));
  } catch (err) {
    next(err);
  }
});

// ── CSV export – single deck ───────────────────────────────────────────────

router.get("/decks/:id/export-csv", async (req, res, next): Promise<void> => {
  const raw = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const id = parseInt(raw, 10);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid deck ID" }); return; }

  try {
    const allDecks = await db.select().from(decksTable);
    const root = allDecks.find(d => d.id === id);
    if (!root) { res.status(404).json({ error: "Deck not found" }); return; }

    const allIds = [id, ...descendantIds(id, allDecks)];
    const cards = await db.select().from(cardsTable).where(inArray(cardsTable.deckId, allIds)).orderBy(cardsTable.createdAt);
    const cardsByDeck = new Map<number, (typeof cardsTable.$inferSelect)[]>();
    for (const c of cards) {
      const list = cardsByDeck.get(c.deckId) ?? [];
      list.push(c);
      cardsByDeck.set(c.deckId, list);
    }

    const node = buildNode(id, allDecks, cardsByDeck);
    const rows: string[][] = [];
    buildCsvRows(node, node.name, rows);

    const header = ["deck", "front", "back", "tags", "page"].map(csvField).join(",");
    const lines = [header, ...rows.map(r => r.map(csvField).join(","))];

    const safeName = root.name.replace(/[^a-z0-9_\-]/gi, "_");
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${safeName}.csv"`);
    res.end(lines.join("\r\n"));
  } catch (err) {
    next(err);
  }
});

// ── Validation helpers ─────────────────────────────────────────────────────

function isString(v: unknown): v is string {
  return typeof v === "string";
}

function validateNode(node: unknown, path: string): string | null {
  if (!node || typeof node !== "object") return `${path}: not an object`;
  const n = node as Record<string, unknown>;
  if (!isString(n.name) || n.name.trim() === "") return `${path}.name missing`;
  if (!Array.isArray(n.cards)) return `${path}.cards must be array`;
  if (!Array.isArray(n.subDecks)) return `${path}.subDecks must be array`;
  for (let i = 0; i < n.cards.length; i++) {
    const c = n.cards[i] as Record<string, unknown>;
    if (!c || typeof c !== "object") return `${path}.cards[${i}] not object`;
    if (!isString(c.front)) return `${path}.cards[${i}].front missing`;
    if (!isString(c.back)) return `${path}.cards[${i}].back missing`;
  }
  for (let i = 0; i < n.subDecks.length; i++) {
    const err = validateNode(n.subDecks[i], `${path}.subDecks[${i}]`);
    if (err) return err;
  }
  return null;
}

function validateQbankNode(node: unknown, path: string): string | null {
  if (!node || typeof node !== "object") return `${path}: not an object`;
  const n = node as Record<string, unknown>;
  if (!isString(n.name) || n.name.trim() === "") return `${path}.name missing`;
  if (!Array.isArray(n.questions)) return `${path}.questions must be array`;
  const subBanks = Array.isArray(n.subBanks) ? n.subBanks : [];
  for (let i = 0; i < (n.questions as unknown[]).length; i++) {
    const q = (n.questions as Record<string, unknown>[])[i];
    if (!q || typeof q !== "object") return `${path}.questions[${i}] not object`;
    if (!isString(q.front)) return `${path}.questions[${i}].front missing`;
    if (!isString(q.back)) return `${path}.questions[${i}].back missing`;
  }
  for (let i = 0; i < subBanks.length; i++) {
    const err = validateQbankNode(subBanks[i], `${path}.subBanks[${i}]`);
    if (err) return err;
  }
  return null;
}

// ── Import helpers ─────────────────────────────────────────────────────────

async function importNode(
  node: ExportedNode,
  parentId: number | null
): Promise<{ deckCount: number; cardCount: number }> {
  const [created] = await db
    .insert(decksTable)
    .values({ name: node.name, description: node.description ?? undefined, parentId: parentId ?? undefined })
    .returning();

  let deckCount = 1;
  let cardCount = 0;

  for (let i = 0; i < node.cards.length; i += BATCH_SIZE) {
    const batch = node.cards.slice(i, i + BATCH_SIZE);
    await db.insert(cardsTable).values(
      batch.map(c => ({
        deckId: created.id,
        front: c.front,
        back: c.back,
        tags: c.tags ?? undefined,
        image: c.image ?? undefined,
        sourceImage: c.sourceImage ?? undefined,
        bbox: c.bbox ?? undefined,
        cardType: c.cardType ?? undefined,
        choices: c.choices ?? undefined,
        correctIndex: typeof c.correctIndex === "number" ? c.correctIndex : undefined,
        pageNumber: typeof c.pageNumber === "number" ? c.pageNumber : undefined,
      }))
    );
    cardCount += batch.length;
  }

  for (const sub of node.subDecks) {
    const r = await importNode(sub, created.id);
    deckCount += r.deckCount;
    cardCount += r.cardCount;
  }

  return { deckCount, cardCount };
}

async function importQbankNode(
  node: ExportedQbankNode,
  parentId: number | null
): Promise<{ qbankCount: number; questionCount: number }> {
  const [created] = await db
    .insert(qbanksTable)
    .values({ name: node.name, description: node.description ?? undefined, parentId: parentId ?? undefined })
    .returning();

  let qbankCount = 1;
  let questionCount = 0;

  const questions = node.questions ?? [];
  for (let i = 0; i < questions.length; i += BATCH_SIZE) {
    const batch = questions.slice(i, i + BATCH_SIZE);
    await db.insert(questionsTable).values(
      batch.map(q => ({
        qbankId: created.id,
        front: q.front,
        back: q.back,
        choices: q.choices ?? undefined,
        correctIndex: typeof q.correctIndex === "number" ? q.correctIndex : undefined,
        tags: q.tags ?? undefined,
        pageNumber: typeof q.pageNumber === "number" ? q.pageNumber : undefined,
      }))
    );
    questionCount += batch.length;
  }

  const subBanks: ExportedQbankNode[] = Array.isArray(node.subBanks) ? node.subBanks : [];
  for (const sub of subBanks) {
    const r = await importQbankNode(sub, created.id);
    qbankCount += r.qbankCount;
    questionCount += r.questionCount;
  }

  return { qbankCount, questionCount };
}

// ── JSON import ────────────────────────────────────────────────────────────

router.post("/import-deck-json", async (req, res, next): Promise<void> => {
  try {
    const body = req.body as Record<string, unknown>;
    if (!body || body.format !== "ankigen-deck") {
      res.status(400).json({ error: "Not a valid AnkiGen deck file. Make sure you are uploading a .ankigen.json file exported from AnkiGen." });
      return;
    }
    if (typeof body.version !== "number" || body.version > FORMAT_VERSION) {
      res.status(400).json({
        error: `Unsupported file version (got ${String(body.version)}, this server supports up to ${FORMAT_VERSION}).`,
      });
      return;
    }

    // ── Collect deck roots ──────────────────────────────────────────────
    let inputRoots: ExportedNode[];
    if (Array.isArray(body.roots)) {
      for (let i = 0; i < body.roots.length; i++) {
        const err = validateNode(body.roots[i], `roots[${i}]`);
        if (err) { res.status(400).json({ error: `Invalid file: ${err}` }); return; }
      }
      inputRoots = body.roots as ExportedNode[];
    } else if (body.root) {
      const err = validateNode(body.root, "root");
      if (err) { res.status(400).json({ error: `Invalid file: ${err}` }); return; }
      inputRoots = [body.root as ExportedNode];
    } else {
      inputRoots = [];
    }

    // ── Collect qbank roots ─────────────────────────────────────────────
    const inputQbanks: ExportedQbankNode[] = [];
    if (Array.isArray(body.qbanks)) {
      for (let i = 0; i < body.qbanks.length; i++) {
        const err = validateQbankNode(body.qbanks[i], `qbanks[${i}]`);
        if (err) { res.status(400).json({ error: `Invalid file: ${err}` }); return; }
        inputQbanks.push(body.qbanks[i] as ExportedQbankNode);
      }
    }

    if (inputRoots.length === 0 && inputQbanks.length === 0) {
      res.status(400).json({ error: "File contains no decks or question banks to import." });
      return;
    }

    // ── Import decks ────────────────────────────────────────────────────
    const allDecks = await db.select({ name: decksTable.name, parentId: decksTable.parentId }).from(decksTable);
    const topDeckNames = new Set(allDecks.filter(d => d.parentId === null).map(d => d.name));

    let totalDecks = 0;
    let totalCards = 0;
    const importedDeckNames: string[] = [];

    for (const root of inputRoots) {
      let importName = root.name;
      if (topDeckNames.has(importName)) {
        let i = 2;
        while (topDeckNames.has(`${root.name} (${i})`)) i++;
        importName = `${root.name} (${i})`;
      }
      topDeckNames.add(importName);
      const r = await importNode({ ...root, name: importName }, null);
      totalDecks += r.deckCount;
      totalCards += r.cardCount;
      importedDeckNames.push(importName);
    }

    // ── Import qbanks ───────────────────────────────────────────────────
    const allQbanks = await db.select({ name: qbanksTable.name, parentId: qbanksTable.parentId }).from(qbanksTable);
    const topQbankNames = new Set(allQbanks.filter(q => q.parentId === null).map(q => q.name));

    let totalQbanks = 0;
    let totalQuestions = 0;
    const importedQbankNames: string[] = [];

    for (const qbRoot of inputQbanks) {
      let importName = qbRoot.name;
      if (topQbankNames.has(importName)) {
        let i = 2;
        while (topQbankNames.has(`${qbRoot.name} (${i})`)) i++;
        importName = `${qbRoot.name} (${i})`;
      }
      topQbankNames.add(importName);
      const r = await importQbankNode({ ...qbRoot, name: importName }, null);
      totalQbanks += r.qbankCount;
      totalQuestions += r.questionCount;
      importedQbankNames.push(importName);
    }

    const allImportedNames = [...importedDeckNames, ...importedQbankNames];

    res.status(201).json({
      importedName: allImportedNames.length === 1
        ? allImportedNames[0]
        : `${allImportedNames.length} items`,
      importedNames: allImportedNames,
      deckCount: totalDecks,
      cardCount: totalCards,
      qbankCount: totalQbanks,
      questionCount: totalQuestions,
    });
  } catch (err) {
    next(err);
  }
});

// ── CSV import ─────────────────────────────────────────────────────────────

router.post("/import-deck-csv", async (req, res, next): Promise<void> => {
  try {
    const body = req.body as Record<string, unknown>;
    const deckName = typeof body.name === "string" && body.name.trim() ? body.name.trim() : "Imported Deck";
    const csv = typeof body.csv === "string" ? body.csv : "";

    if (!csv.trim()) {
      res.status(400).json({ error: "CSV content is empty." });
      return;
    }

    const lines = csv.split(/\r?\n/).filter(l => l.trim());
    if (lines.length < 2) {
      res.status(400).json({ error: "CSV must have a header row and at least one data row." });
      return;
    }

    const header = parseCsvLine(lines[0]).map(h => h.toLowerCase().trim());
    const frontIdx = header.indexOf("front");
    const backIdx = header.indexOf("back");

    if (frontIdx === -1 || backIdx === -1) {
      res.status(400).json({ error: 'CSV must have "front" and "back" columns in the header row.' });
      return;
    }

    const tagsIdx = header.indexOf("tags");
    const pageIdx = header.indexOf("page");

    const parsedCards: { front: string; back: string; tags?: string; pageNumber?: number }[] = [];
    for (let i = 1; i < lines.length; i++) {
      const cols = parseCsvLine(lines[i]);
      const front = cols[frontIdx]?.trim() ?? "";
      const back = cols[backIdx]?.trim() ?? "";
      if (!front || !back) continue;
      const tags = tagsIdx !== -1 ? (cols[tagsIdx]?.trim() || undefined) : undefined;
      const pageRaw = pageIdx !== -1 ? cols[pageIdx]?.trim() : undefined;
      const pageNumber = pageRaw ? (parseInt(pageRaw, 10) || undefined) : undefined;
      parsedCards.push({ front, back, tags, pageNumber });
    }

    if (parsedCards.length === 0) {
      res.status(400).json({ error: "No valid cards found in the CSV file." });
      return;
    }

    const allDecks = await db.select({ name: decksTable.name, parentId: decksTable.parentId }).from(decksTable);
    const topNames = new Set(allDecks.filter(d => d.parentId === null).map(d => d.name));

    let importName = deckName;
    if (topNames.has(importName)) {
      let i = 2;
      while (topNames.has(`${deckName} (${i})`)) i++;
      importName = `${deckName} (${i})`;
    }

    const [created] = await db.insert(decksTable).values({ name: importName }).returning();

    for (let i = 0; i < parsedCards.length; i += BATCH_SIZE) {
      const batch = parsedCards.slice(i, i + BATCH_SIZE);
      await db.insert(cardsTable).values(
        batch.map(c => ({
          deckId: created.id,
          front: c.front,
          back: c.back,
          tags: c.tags,
          pageNumber: c.pageNumber,
        }))
      );
    }

    res.status(201).json({
      importedName: importName,
      deckCount: 1,
      cardCount: parsedCards.length,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
