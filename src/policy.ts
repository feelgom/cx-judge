// Parses policy/cancellation-policy.md into a structured, queryable form.
//
// Article header format: "## 제N조(제목)"
// Clause line format:    "N항. 텍스트..." (every article has at least one clause, "1항.")
// A clause's text runs until the next clause line or the next article header,
// so an embedded markdown table (see 제4조 1항) is captured as part of the
// clause text and additionally parsed into a structured fee table.

export type Clause = {
  id: string; // "제4조 1항"
  article: number;
  clauseNum: number;
  text: string; // full clause text, trimmed, table rows included verbatim
};

export type Article = {
  id: string; // "제4조"
  article: number;
  title: string;
  text: string; // all clauses concatenated
  clauseIds: string[];
};

export type FeeRow =
  | { kind: "range"; minDays: number; maxDays: number; feeRate: number; label: string }
  | { kind: "min-only"; minDays: number; feeRate: number; label: string }
  | { kind: "same-day-or-noshow"; feeRate: number; label: string };

export type Policy = {
  raw: string;
  articles: Map<string, Article>;
  clauses: Map<string, Clause>;
  feeTable: FeeRow[];
};

const ARTICLE_HEADER_RE = /^## 제(\d+)조\(([^)]*)\)\s*$/;
const CLAUSE_LINE_RE = /^(\d+)항\.\s+(.*)$/;

export function parsePolicy(markdown: string): Policy {
  const lines = markdown.split("\n");

  type RawArticle = { article: number; title: string; lines: string[] };
  const rawArticles: RawArticle[] = [];
  let current: RawArticle | null = null;

  for (const line of lines) {
    const headerMatch = ARTICLE_HEADER_RE.exec(line);
    if (headerMatch) {
      current = { article: Number(headerMatch[1]), title: headerMatch[2] ?? "", lines: [] };
      rawArticles.push(current);
      continue;
    }
    if (current) current.lines.push(line);
  }

  const articles = new Map<string, Article>();
  const clauses = new Map<string, Clause>();

  for (const ra of rawArticles) {
    const articleId = `제${ra.article}조`;
    const clauseIds: string[] = [];
    const clauseBlocks: { clauseNum: number; contentLines: string[] }[] = [];
    let currentClause: { clauseNum: number; contentLines: string[] } | null = null;

    for (const line of ra.lines) {
      const clauseMatch = CLAUSE_LINE_RE.exec(line);
      if (clauseMatch) {
        currentClause = { clauseNum: Number(clauseMatch[1]), contentLines: [clauseMatch[2] ?? ""] };
        clauseBlocks.push(currentClause);
        continue;
      }
      if (currentClause) currentClause.contentLines.push(line);
    }

    const articleTextParts: string[] = [];
    for (const block of clauseBlocks) {
      const clauseId = `${articleId} ${block.clauseNum}항`;
      const text = block.contentLines.join("\n").trim();
      clauses.set(clauseId, { id: clauseId, article: ra.article, clauseNum: block.clauseNum, text });
      clauseIds.push(clauseId);
      articleTextParts.push(text);
    }

    articles.set(articleId, {
      id: articleId,
      article: ra.article,
      title: ra.title,
      text: articleTextParts.join("\n"),
      clauseIds,
    });
  }

  const feeTable = parseFeeTable(clauses.get("제4조 1항")?.text ?? "");

  return { raw: markdown, articles, clauses, feeTable };
}

const RANGE_ROW_RE = /^\|\s*(\d+)일~(\d+)일 전\s*\|\s*(\d+)%\s*\|$/;
const MIN_ONLY_ROW_RE = /^\|\s*(\d+)일 이상 전\s*\|\s*(\d+)%\s*\|$/;
const SAME_DAY_ROW_RE = /^\|\s*당일 또는 무통보 불참\s*\|\s*(\d+)%\s*\|$/;

function parseFeeTable(feeArticleText: string): FeeRow[] {
  const rows: FeeRow[] = [];
  for (const line of feeArticleText.split("\n")) {
    const trimmed = line.trim();
    const minOnly = MIN_ONLY_ROW_RE.exec(trimmed);
    if (minOnly) {
      rows.push({ kind: "min-only", minDays: Number(minOnly[1]), feeRate: Number(minOnly[2]), label: trimmed });
      continue;
    }
    const range = RANGE_ROW_RE.exec(trimmed);
    if (range) {
      rows.push({
        kind: "range",
        minDays: Number(range[1]),
        maxDays: Number(range[2]),
        feeRate: Number(range[3]),
        label: trimmed,
      });
      continue;
    }
    const sameDay = SAME_DAY_ROW_RE.exec(trimmed);
    if (sameDay) {
      rows.push({ kind: "same-day-or-noshow", feeRate: Number(sameDay[1]), label: trimmed });
      continue;
    }
  }
  return rows;
}

/** Returns the cancellation fee rate (0-100) for the given number of full days
 * remaining until departure, per the 제4조 1항 table. Returns null if no row
 * matches (e.g. a negative day count). */
export function feeRateForDaysRemaining(feeTable: FeeRow[], daysRemaining: number): number | null {
  if (daysRemaining < 0) return null;
  if (daysRemaining === 0) {
    const row = feeTable.find((r) => r.kind === "same-day-or-noshow");
    return row ? row.feeRate : null;
  }
  for (const row of feeTable) {
    if (row.kind === "range" && daysRemaining >= row.minDays && daysRemaining <= row.maxDays) return row.feeRate;
    if (row.kind === "min-only" && daysRemaining >= row.minDays) return row.feeRate;
  }
  return null;
}

/** Full days remaining between `today` (inclusive of the accrual rule in 제4조
 * 3항: the receipt date itself does not count) and `departureDate`. Both are
 * ISO date strings ("YYYY-MM-DD"). */
export function daysUntilDeparture(today: string, departureDate: string): number {
  const todayMs = Date.UTC(...parseIsoDate(today));
  const departureMs = Date.UTC(...parseIsoDate(departureDate));
  const msPerDay = 24 * 60 * 60 * 1000;
  return Math.round((departureMs - todayMs) / msPerDay);
}

function parseIsoDate(iso: string): [number, number, number] {
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) throw new Error(`invalid ISO date: ${iso}`);
  return [y, m - 1, d];
}

export function clauseExists(policy: Policy, clauseId: string): boolean {
  return policy.clauses.has(clauseId) || policy.articles.has(clauseId);
}

export function getClauseText(policy: Policy, clauseId: string): string | undefined {
  return policy.clauses.get(clauseId)?.text ?? policy.articles.get(clauseId)?.text;
}
