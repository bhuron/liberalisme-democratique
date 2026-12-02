import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { assessCoverage } from './coverage.js';
import {
  nowIso,
  readJson,
  readText,
  sha256,
  writeJson,
  writeText,
} from './store.js';

export function sourcesDir(root) {
  return path.join(root, 'editorial', 'sources');
}

export function sourceDir(root, id) {
  return path.join(sourcesDir(root), String(id));
}

export function readSourceMeta(root, id) {
  return readJson(path.join(sourceDir(root, id), 'meta.json'));
}

export function listSourceMetas(root) {
  const dir = sourcesDir(root);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => readSourceMeta(root, entry.name))
    .filter(Boolean)
    .sort((a, b) => String(b.captured_at).localeCompare(String(a.captured_at)));
}

export function readSourceText(root, id) {
  return readText(path.join(sourceDir(root, id), 'text.txt'), null);
}

/** Convert every sheet of an XLSX/XLS/ODS workbook to a named CSV section. */
function extractWorkbook(file) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'desk-xlsx-'));
  const profile = path.join(directory, 'profile');
  const output = path.join(directory, 'out');
  fs.mkdirSync(profile, { recursive: true });
  fs.mkdirSync(output, { recursive: true });
  const filter =
    'csv:Text - txt - csv (StarCalc):44,34,76,1,,0,false,true,false,false,false,-1';
  const binary = process.env.LIBREOFFICE_BIN || 'libreoffice';

  try {
    const result = spawnSync(
      binary,
      [
        `-env:UserInstallation=${pathToFileURL(profile).href}`,
        '--headless',
        '--convert-to',
        filter,
        '--outdir',
        output,
        file,
      ],
      { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 120000 },
    );
    if (result.error) {
      throw new Error(
        "Lecture du classeur impossible : LibreOffice est introuvable ou n'a pas pu démarrer.",
      );
    }
    if (result.status !== 0) {
      const detail = `${result.stderr ?? ''}${result.stdout ?? ''}`.trim();
      throw new Error(
        `Lecture du classeur impossible (LibreOffice, code ${result.status})${detail ? ` : ${detail.slice(0, 400)}` : '.'}`,
      );
    }

    const base = path.basename(file, path.extname(file));
    const files = fs
      .readdirSync(output)
      .filter((entry) => entry.toLowerCase().endsWith('.csv'))
      .sort();
    if (!files.length) {
      throw new Error(
        `Le classeur « ${path.basename(file)} » ne contient aucune feuille exploitable.`,
      );
    }
    const sections = files.map((entry) => {
      const stem = path.basename(entry, '.csv');
      const sheet = stem.startsWith(`${base}-`)
        ? stem.slice(base.length + 1)
        : stem || 'Feuille 1';
      const content = fs.readFileSync(path.join(output, entry), 'utf8').trim();
      return `## Feuille : ${sheet}\n\n${content}`;
    });
    return sections.filter((section) => section.trim()).join('\n\n');
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

/**
 * Extract text from a local PDF, spreadsheet, Markdown or text document.
 * PDF uses pdftotext; XLSX/XLS/ODS use LibreOffice (one CSV section per sheet);
 * Markdown/text are read as-is.
 */
export function extractDocument(file) {
  const absolute = path.resolve(file);
  if (!fs.existsSync(absolute) || !fs.statSync(absolute).isFile()) {
    throw new Error(`Document introuvable : ${absolute}`);
  }
  const extension = path.extname(absolute).toLowerCase();
  const name = path.basename(absolute, extension);
  let text;
  let kind;

  if (extension === '.pdf') {
    const result = spawnSync('pdftotext', ['-layout', absolute, '-'], {
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    });
    if (result.error) {
      throw new Error(
        "Lecture PDF impossible : pdftotext est introuvable ou n'a pas pu démarrer.",
      );
    }
    if (result.status !== 0) {
      throw new Error(
        `Lecture PDF impossible (pdftotext, code ${result.status}).`,
      );
    }
    text = result.stdout;
    kind = 'pdf';
  } else if (['.xlsx', '.xls', '.ods'].includes(extension)) {
    text = extractWorkbook(absolute);
    kind = extension.slice(1);
  } else if (['.md', '.mdx', '.markdown', '.txt'].includes(extension)) {
    text = fs.readFileSync(absolute, 'utf8');
    kind = extension.slice(1);
  } else {
    throw new Error(
      `Format non pris en charge : ${extension || 'sans extension'} (PDF, XLSX/XLS/ODS, Markdown ou texte).`,
    );
  }

  const value = String(text ?? '').trim();
  if (!value)
    throw new Error(`Le document « ${name} » ne contient pas de texte.`);
  const heading = value.match(/^#\s+(.+)$/m)?.[1]?.trim();
  return {
    path: absolute,
    kind,
    title: heading || name,
    text: value,
  };
}

/** Freeze a local document as a desk source. */
export function createLocalSource(root, { file, title } = {}) {
  const document = extractDocument(file);
  const text = document.text;
  const wordCount = text.split(/\s+/).filter(Boolean).length;
  let id = Date.now();
  while (fs.existsSync(sourceDir(root, id))) id += 1;
  const directory = sourceDir(root, id);
  fs.mkdirSync(directory, { recursive: true });

  const now = nowIso();
  const meta = {
    bd_id: id,
    title: String(title ?? '').trim() || document.title,
    url: null,
    original_url: null,
    site: 'Document local',
    author: null,
    language: null,
    published_at: null,
    captured_at: now,
    word_count: wordCount,
    reading_time_minutes: Math.max(1, Math.round(wordCount / 200)),
    excerpt: null,
    hash: sha256(text),
    coverage: { level: 'full', reasons: [], word_count: wordCount },
    via: 'file',
    kind: document.kind,
    origin: path.relative(root, document.path) || document.path,
    snapshot_at: now,
    refreshed_at: null,
  };

  writeText(path.join(directory, 'text.txt'), text);
  writeJson(path.join(directory, 'meta.json'), meta);
  return meta;
}

/**
 * Freeze one capture into the desk.
 *
 * The desk never re-reads the capture database for a frozen source: if the
 * article disappears from the reading app, the piece keeps its evidence. The
 * hash detects a later re-capture of the same article.
 */
export async function snapshotSource(root, reader, id) {
  const article = await reader.get(id);
  if (!article) {
    throw new Error(`Article ${id} introuvable dans bookmark-digest`);
  }

  const text = String(article.content_text ?? '').trim();
  const coverage = assessCoverage({ ...article, content_text: text });
  const hash = sha256(text);
  const dir = sourceDir(root, article.id);
  const metaPath = path.join(dir, 'meta.json');
  const previous = readJson(metaPath);

  const meta = {
    bd_id: Number(article.id),
    title: article.title,
    url: article.url,
    original_url: article.original_url ?? null,
    site: article.site_name ?? null,
    author: article.author ?? null,
    language: article.language ?? null,
    published_at: article.published_at ?? null,
    captured_at: article.created_at ?? null,
    word_count: article.word_count ?? coverage.word_count ?? 0,
    reading_time_minutes: article.reading_time_minutes ?? null,
    excerpt: article.excerpt ?? null,
    hash,
    coverage,
    via: reader.via,
    snapshot_at: previous?.snapshot_at ?? nowIso(),
    refreshed_at:
      previous && previous.hash !== hash
        ? nowIso()
        : (previous?.refreshed_at ?? null),
  };

  writeText(path.join(dir, 'text.txt'), text);
  writeJson(metaPath, meta);

  return meta;
}
