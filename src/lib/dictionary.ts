import { bareToken } from "./exercises";

/**
 * Word lookups for the reader: pronunciation and definitions from the Free Dictionary API
 * (https://dictionaryapi.dev, built on Wiktionary). Only the selected word is sent; no
 * student or class information leaves the browser. Results are cached for the session.
 */
export const DICTIONARY_URL = "https://api.dictionaryapi.dev/api/v2/entries/en/";
export const DICTIONARY_SOURCE = { name: "Free Dictionary API (Wiktionary)", url: "https://dictionaryapi.dev" };

export interface DictionaryMeaning { partOfSpeech: string; definitions: { definition: string; example?: string }[] }
export interface DictionaryEntry {
  word: string;
  /** Written pronunciation, such as /ˈkeɪ.ɒs/. */
  phonetic?: string;
  /** A recorded pronunciation, when the dictionary has one. */
  audio?: string;
  meanings: DictionaryMeaning[];
}

const MAX_MEANINGS = 3, MAX_DEFINITIONS = 2;
const text = (value: unknown) => typeof value === "string" ? value.trim() : "";
const httpsUrl = (value: unknown) => { const url = text(value); return /^https:\/\//i.test(url) ? url : ""; };

/** The word to look up for a passage token: letters only, lower case (except "I"). */
export function lookupKey(token: string) {
  const word = bareToken(token).replace(/[’']s$/i, "");
  return /^[\p{L}][\p{L}'’-]*$/u.test(word) ? (word === "I" ? word : word.toLowerCase()).replace(/’/g, "'") : "";
}

/** Reads the dictionary's JSON into one entry, keeping a few short meanings. */
export function parseDictionary(data: unknown, word: string): DictionaryEntry | null {
  if (!Array.isArray(data) || !data.length) return null;
  let phonetic = "", audio = "";
  const meanings: DictionaryMeaning[] = [];
  for (const entry of data) {
    if (!entry || typeof entry !== "object") continue;
    const phonetics = Array.isArray(entry.phonetics) ? entry.phonetics : [];
    // Prefer a US recording when there are several.
    const recorded = [...phonetics].sort((a, b) => Number(/-us\./.test(text(b?.audio))) - Number(/-us\./.test(text(a?.audio))));
    phonetic ||= text(entry.phonetic) || text(phonetics.find((p: { text?: unknown }) => text(p?.text))?.text);
    audio ||= httpsUrl(recorded.find((p: { audio?: unknown }) => httpsUrl(p?.audio))?.audio);
    for (const meaning of Array.isArray(entry.meanings) ? entry.meanings : []) {
      const partOfSpeech = text(meaning?.partOfSpeech);
      const definitions = (Array.isArray(meaning?.definitions) ? meaning.definitions : [])
        .map((d: { definition?: unknown; example?: unknown }) => ({ definition: text(d?.definition), example: text(d?.example) || undefined }))
        .filter((d: { definition: string }) => d.definition).slice(0, MAX_DEFINITIONS);
      if (!definitions.length) continue;
      const same = meanings.find(m => m.partOfSpeech === partOfSpeech);
      if (same) { if (same.definitions.length < MAX_DEFINITIONS) same.definitions.push(...definitions.slice(0, MAX_DEFINITIONS - same.definitions.length)); }
      else if (meanings.length < MAX_MEANINGS) meanings.push({ partOfSpeech, definitions });
    }
  }
  if (!meanings.length && !phonetic) return null;
  return { word: text(data[0]?.word) || word, phonetic: phonetic || undefined, audio: audio || undefined, meanings };
}

const cache = new Map<string, Promise<DictionaryEntry | null>>();
/** Looks a word up once per session. Resolves null when the dictionary does not know it. */
export function lookupWord(word: string, fetcher: typeof fetch = fetch): Promise<DictionaryEntry | null> {
  const key = word.toLowerCase();
  const saved = cache.get(key);
  if (saved) return saved;
  const task = fetcher(DICTIONARY_URL + encodeURIComponent(word)).then(async response => {
    if (response.status === 404) return null;
    if (!response.ok) throw new Error("Dictionary unavailable");
    return parseDictionary(await response.json(), word);
  });
  cache.set(key, task);
  // A network failure can be retried on the next selection.
  task.catch(() => { if (cache.get(key) === task) cache.delete(key); });
  return task;
}
export const clearDictionaryCache = () => cache.clear();
