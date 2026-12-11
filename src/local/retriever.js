// Knowledge retrieval with no vector store to manage.
//
// In Agentforce, the Data Library chunks, embeds and indexes uploaded files for you.
// Locally we get the same "drop a file in, get grounded answers" experience with
// BM25 keyword ranking over chunks built at startup: no embedding pipeline,
// no database, nothing to re-index by hand. Edit data/faq.md and restart.

import fs from "node:fs";

const STOPWORDS = new Set(
  "a an and are as at be but by can do does for from how i if in is it my of on or our so that the this to was we what when where which will with you your".split(" ")
);

export function tokenize(text) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9$%\s-]/g, " ")
    .split(/[\s-]+/)
    .filter((t) => t && !STOPWORDS.has(t))
    .map(stem);
}

// Tiny suffix stripper so "returns"/"returned"/"returning" match "return".
function stem(t) {
  if (t.length > 5 && t.endsWith("ing")) return t.slice(0, -3);
  if (t.length > 4 && t.endsWith("ed")) return t.slice(0, -2);
  if (t.length > 3 && t.endsWith("es") && !t.endsWith("ses")) return t.slice(0, -2);
  if (t.length > 3 && t.endsWith("s") && !t.endsWith("ss")) return t.slice(0, -1);
  return t;
}

// Split a markdown doc into one chunk per "### question" under its "## section".
export function chunkMarkdown(md, source) {
  const chunks = [];
  let section = "";
  let current = null;
  for (const line of md.split("\n")) {
    if (line.startsWith("## ")) {
      section = line.slice(3).trim();
    } else if (line.startsWith("### ")) {
      if (current) chunks.push(current);
      current = { id: `${source}#${chunks.length + 1}`, source, section, title: line.slice(4).trim(), text: "" };
    } else if (current && line.trim()) {
      current.text += (current.text ? " " : "") + line.trim();
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

export class Bm25Index {
  constructor(chunks, { k1 = 1.4, b = 0.75 } = {}) {
    this.k1 = k1;
    this.b = b;
    this.docs = chunks.map((c) => {
      // Title and section words count twice: they say what the chunk is about.
      const tokens = [...tokenize(c.title), ...tokenize(c.title), ...tokenize(c.section), ...tokenize(c.text)];
      const tf = new Map();
      for (const t of tokens) tf.set(t, (tf.get(t) || 0) + 1);
      return { chunk: c, tf, len: tokens.length };
    });
    this.avgLen = this.docs.reduce((s, d) => s + d.len, 0) / Math.max(this.docs.length, 1);
    this.df = new Map();
    for (const d of this.docs) for (const t of d.tf.keys()) this.df.set(t, (this.df.get(t) || 0) + 1);
  }

  search(query, k = 3) {
    const terms = [...new Set(tokenize(query))];
    const N = this.docs.length;
    const scored = this.docs.map((d) => {
      let score = 0;
      for (const t of terms) {
        const f = d.tf.get(t);
        if (!f) continue;
        const df = this.df.get(t);
        const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
        score += (idf * f * (this.k1 + 1)) / (f + this.k1 * (1 - this.b + (this.b * d.len) / this.avgLen));
      }
      return { ...d.chunk, score: Number(score.toFixed(3)) };
    });
    return scored.filter((s) => s.score > 0).sort((a, b) => b.score - a.score).slice(0, k);
  }
}

// The "Data Library": every .md file passed in becomes searchable.
export function loadLibrary(files) {
  const chunks = files.flatMap((f) => chunkMarkdown(fs.readFileSync(f, "utf8"), f.split("/").pop()));
  return new Bm25Index(chunks);
}
