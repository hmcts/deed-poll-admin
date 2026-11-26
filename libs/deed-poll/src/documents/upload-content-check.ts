/**
 * The browser's copy of deed-poll-api's upload content rules (`UploadContentPolicy` and `DocxContentPolicy`), so a
 * file api would refuse never leaves the caseworker's browser (plan 20261119-upload-precheck-and-gateway-fallback).
 *
 * **A usability shortcut, never the control.** api checks every upload again and its answer wins; nothing on the
 * server is relaxed because this ran. So where this port cannot be sure, it **accepts** and leaves the file to api:
 * a zip it cannot parse, a part it cannot inflate, a browser with no `DecompressionStream`. It must never refuse a
 * file api would accept, which is why the DOCX checks look only at parts that exist, as Apache POI does.
 *
 * **No dependencies**, and no DOM, so deed-poll-web can copy the file as it is (deed-poll-web#87). It reads only
 * what api reads: the bytes and the declared type, which is the browser's `file.type` because that is the type
 * admin forwards to api.
 */
import {
  ALLOWED_UPLOAD_MIME_TYPES,
  MAX_UPLOAD_BYTES,
  UPLOAD_CONTENT_ACTIVE_PDF,
  UPLOAD_CONTENT_ENCRYPTED,
  UPLOAD_CONTENT_MISMATCH,
  UPLOAD_CONTENT_UNSAFE_WORD,
  UPLOAD_CONTENT_WORD_FORMAT
} from "./upload-policy.js";

const DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const ACTIVE_PDF_NAMES = new Set(["JavaScript", "JS", "Launch", "EmbeddedFile", "RichMedia", "XFA"]);
const PDF_NAME_LIMIT = 32;
const PDF_DELIMITERS = new Set([0, 9, 10, 12, 13, 32, ..."()<>[]{}/%".split("").map((c) => c.charCodeAt(0))]);
const SLASH = 0x2f;
const HASH = 0x23;
/** The most one `[Content_Types].xml` or `.rels` part may expand to before it is skipped. */
const MAX_PART_BYTES = 1024 * 1024;
/** The most the check inflates across every part, after which it stops reading and accepts. */
const MAX_INFLATED_BYTES = 2 * 1024 * 1024;
const EXTERNAL_RELATIONSHIP_TYPES = ["/attachedTemplate", "/oleObject", "/frame"];

/**
 * api's answer for this file, or `undefined` if api would accept its content as far as this port can tell.
 *
 * `size` is the file's own size (`file.size`), so a file over the limit is refused without reading it.
 */
export async function checkUploadContent(bytes: Uint8Array, declaredType: string, size: number): Promise<UploadContentRefusal | undefined> {
  if (size === 0 || bytes.length === 0 || size > MAX_UPLOAD_BYTES || !ALLOWED_UPLOAD_MIME_TYPES.has(declaredType)) {
    return refusal(UPLOAD_CONTENT_MISMATCH);
  }
  switch (declaredType) {
    case "application/pdf":
      return startsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d]) ? scanPdfNames(bytes) : refusal(UPLOAD_CONTENT_MISMATCH);
    case "image/jpeg":
      return startsWith(bytes, [0xff, 0xd8, 0xff]) ? undefined : refusal(UPLOAD_CONTENT_MISMATCH);
    case "image/png":
      return startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) ? undefined : refusal(UPLOAD_CONTENT_MISMATCH);
    case "image/tiff":
      return startsWith(bytes, [0x49, 0x49, 0x2a, 0x00]) || startsWith(bytes, [0x4d, 0x4d, 0x00, 0x2a]) ? undefined : refusal(UPLOAD_CONTENT_MISMATCH);
    case DOCX_TYPE:
      return checkWord(bytes);
    default:
      return refusal(UPLOAD_CONTENT_MISMATCH);
  }
}

function refusal(message: string): UploadContentRefusal {
  return message === UPLOAD_CONTENT_ACTIVE_PDF || message === UPLOAD_CONTENT_UNSAFE_WORD
    ? { field: "file", message, help: "resave" }
    : { field: "file", message };
}

function startsWith(bytes: Uint8Array, prefix: readonly number[]): boolean {
  return bytes.length >= prefix.length && prefix.every((value, index) => bytes[index] === value);
}

/**
 * `UploadContentPolicy.verifyPdf`, line for line: every `/Name` with its `#xx` escapes decoded, at most 32 bytes,
 * compared as ASCII, the first match deciding. A tripwire only: streams are not decompressed, as api does not.
 */
function scanPdfNames(bytes: Uint8Array): UploadContentRefusal | undefined {
  const name = new Uint8Array(PDF_NAME_LIMIT);
  for (let index = 0; index < bytes.length; index++) {
    if (bytes[index] !== SLASH) {
      continue;
    }
    let length = 0;
    while (++index < bytes.length && !PDF_DELIMITERS.has(bytes[index])) {
      let value = bytes[index];
      if (value === HASH && index + 2 < bytes.length) {
        const high = hexDigit(bytes[index + 1]);
        const low = hexDigit(bytes[index + 2]);
        if (high >= 0 && low >= 0) {
          value = high * 16 + low;
          index += 2;
        }
      }
      if (length < PDF_NAME_LIMIT) {
        name[length] = value;
      }
      length++;
    }
    index--;
    if (length <= PDF_NAME_LIMIT) {
      const token = ascii(name.subarray(0, length));
      if (token === "Encrypt") {
        return refusal(UPLOAD_CONTENT_ENCRYPTED);
      }
      if (ACTIVE_PDF_NAMES.has(token)) {
        return refusal(UPLOAD_CONTENT_ACTIVE_PDF);
      }
    }
  }
  return undefined;
}

/** Java's `Character.digit(c, 16)` for a byte, which only ever matches ASCII 0-9, A-F and a-f there. */
function hexDigit(value: number): number {
  if (value >= 0x30 && value <= 0x39) return value - 0x30;
  if (value >= 0x41 && value <= 0x46) return value - 0x37;
  if (value >= 0x61 && value <= 0x66) return value - 0x57;
  return -1;
}

/** US-ASCII as Java decodes it: a byte over 0x7f is the replacement character, so it can never match a name. */
function ascii(bytes: Uint8Array): string {
  let text = "";
  for (const value of bytes) {
    text += value < 0x80 ? String.fromCharCode(value) : "�";
  }
  return text;
}

async function checkWord(bytes: Uint8Array): Promise<UploadContentRefusal | undefined> {
  if (startsWith(bytes, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) {
    return refusal(UPLOAD_CONTENT_WORD_FORMAT);
  }
  if (!startsWith(bytes, [0x50, 0x4b, 0x03, 0x04])) {
    return refusal(UPLOAD_CONTENT_MISMATCH);
  }
  const entries = zipEntries(bytes);
  if (!entries) {
    return undefined;
  }
  return (await unsafeWordPackage(bytes, entries)) ? refusal(UPLOAD_CONTENT_UNSAFE_WORD) : undefined;
}

/**
 * `DocxContentPolicy.checkPart` and `checkRelationship` over the package's parts: part names, their content types,
 * and the relationships of the package and of each part. Only what POI would see counts: a content type applies to
 * a part that exists, and a `.rels` part counts only if its source does, so an orphan entry refuses nothing.
 */
async function unsafeWordPackage(bytes: Uint8Array, entries: ZipEntry[]): Promise<boolean> {
  const parts = entries.filter((entry) => !entry.name.endsWith("/") && entry.name !== "[Content_Types].xml");
  const partNames = new Set(parts.map((entry) => `/${entry.name}`.toLowerCase()));
  for (const part of partNames) {
    if (part.endsWith("/vbaproject.bin") || part.includes("/activex/") || part.startsWith("/word/embeddings/")) {
      return true;
    }
  }

  const budget = { left: MAX_INFLATED_BYTES };
  const contentTypes = entries.find((entry) => entry.name === "[Content_Types].xml");
  const typesXml = contentTypes ? await readText(bytes, contentTypes, budget) : undefined;
  if (typesXml !== undefined && partContentTypes(typesXml, parts).some((type) => /vbaproject|macroenabled|activex/.test(type.toLowerCase()))) {
    return true;
  }

  for (const rels of parts.filter((entry) => entry.name.toLowerCase().endsWith(".rels"))) {
    const source = relationshipSource(rels.name);
    if (source === undefined || (source !== "" && !partNames.has(source.toLowerCase()))) {
      continue;
    }
    const xml = await readText(bytes, rels, budget);
    if (xml !== undefined && externalUnsafeRelationship(xml)) {
      return true;
    }
  }
  return false;
}

/** Each part's content type as POI resolves it: an `Override` for its name, else the `Default` for its extension. */
function partContentTypes(xml: string, parts: ZipEntry[]): string[] {
  const defaults = new Map<string, string>();
  const overrides = new Map<string, string>();
  for (const attributes of elements(xml, "Default")) {
    if (attributes.Extension !== undefined && attributes.ContentType !== undefined) {
      defaults.set(attributes.Extension.toLowerCase(), attributes.ContentType);
    }
  }
  for (const attributes of elements(xml, "Override")) {
    if (attributes.PartName !== undefined && attributes.ContentType !== undefined) {
      overrides.set(attributes.PartName.toLowerCase(), attributes.ContentType);
    }
  }
  const types: string[] = [];
  for (const part of parts) {
    const name = `/${part.name}`.toLowerCase();
    const dot = name.lastIndexOf(".");
    const type = overrides.get(name) ?? (dot > name.lastIndexOf("/") ? defaults.get(name.slice(dot + 1)) : undefined);
    if (type !== undefined) {
      types.push(type);
    }
  }
  return types;
}

/** A relationship POI would call external (any `TargetMode` but `internal`, ignoring case) of a refused type. */
function externalUnsafeRelationship(xml: string): boolean {
  return elements(xml, "Relationship").some((attributes) => {
    const mode = attributes.TargetMode;
    const external = mode !== undefined && mode.toLowerCase() !== "internal";
    const type = attributes.Type ?? "";
    return external && EXTERNAL_RELATIONSHIP_TYPES.some((ending) => type.endsWith(ending));
  });
}

/**
 * The part a `.rels` part describes, as a part name, or `""` for the package's own `_rels/.rels`. OPC puts a part's
 * relationships at `<dir>/_rels/<file>.rels`; anything else under a `.rels` name has no source and is skipped.
 */
function relationshipSource(relsName: string): string | undefined {
  const match = /^(.*?)_rels\/([^/]*)\.rels$/i.exec(relsName);
  if (!match) {
    return undefined;
  }
  return match[2] === "" ? "" : `/${match[1]}${match[2]}`;
}

/**
 * The attributes of every `<name …>` element, namespace prefix allowed, with comments removed and the five XML
 * entities and numeric references decoded. Enough for the flat lists these two parts are; not a general XML parser.
 */
function elements(xml: string, name: string): Record<string, string>[] {
  const text = xml.replace(/<!--[\s\S]*?-->/g, "");
  const found: Record<string, string>[] = [];
  for (const tag of text.matchAll(new RegExp(`<(?:[\\w.-]+:)?${name}(\\s[^>]*)?/?>`, "g"))) {
    const attributes: Record<string, string> = {};
    for (const attribute of (tag[1] ?? "").matchAll(/([\w.:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
      attributes[attribute[1]] = decodeEntities(attribute[2] ?? attribute[3] ?? "");
    }
    found.push(attributes);
  }
  return found;
}

function decodeEntities(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (whole, entity: string) => {
    const lower = entity.toLowerCase();
    if (lower.startsWith("#x")) return String.fromCodePoint(Number.parseInt(lower.slice(2), 16));
    if (lower.startsWith("#")) return String.fromCodePoint(Number.parseInt(lower.slice(1), 10));
    return { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" }[lower] ?? whole;
  });
}

/**
 * The zip's central directory, or `undefined` if it cannot be read (a damaged zip, ZIP64, a split archive), in which
 * case the browser accepts and api decides.
 */
function zipEntries(bytes: Uint8Array): ZipEntry[] | undefined {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = findEndOfCentralDirectory(view);
  if (end < 0) {
    return undefined;
  }
  const count = view.getUint16(end + 10, true);
  const directorySize = view.getUint32(end + 12, true);
  const directoryOffset = view.getUint32(end + 16, true);
  if (count === 0xffff || directoryOffset === 0xffffffff || directoryOffset + directorySize > end) {
    return undefined;
  }
  const entries: ZipEntry[] = [];
  let offset = directoryOffset;
  for (let index = 0; index < count; index++) {
    if (offset + 46 > end || view.getUint32(offset, true) !== 0x02014b50) {
      return undefined;
    }
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    if (offset + 46 + nameLength > end) {
      return undefined;
    }
    entries.push({
      name: new TextDecoder().decode(bytes.subarray(offset + 46, offset + 46 + nameLength)),
      method: view.getUint16(offset + 10, true),
      compressedSize: view.getUint32(offset + 20, true),
      uncompressedSize: view.getUint32(offset + 24, true),
      localHeaderOffset: view.getUint32(offset + 42, true)
    });
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

function findEndOfCentralDirectory(view: DataView): number {
  // The record is 22 bytes, followed by a comment of at most 65,535.
  const lowest = Math.max(0, view.byteLength - 22 - 0xffff);
  for (let offset = view.byteLength - 22; offset >= lowest; offset--) {
    if (view.getUint32(offset, true) === 0x06054b50) {
      return offset;
    }
  }
  return -1;
}

/**
 * One small part's text, stored or deflated, or `undefined` to skip it: too big, an unknown method, damaged, the
 * overall budget spent, or no `DecompressionStream` in this browser.
 */
async function readText(bytes: Uint8Array, entry: ZipEntry, budget: { left: number }): Promise<string | undefined> {
  if (entry.uncompressedSize > MAX_PART_BYTES || entry.uncompressedSize > budget.left) {
    return undefined;
  }
  const data = localData(bytes, entry);
  if (!data) {
    return undefined;
  }
  let content: Uint8Array | undefined;
  if (entry.method === 0) {
    content = data;
  } else if (entry.method === 8) {
    content = await inflate(data, Math.min(MAX_PART_BYTES, budget.left));
  }
  if (!content) {
    return undefined;
  }
  budget.left -= content.length;
  return new TextDecoder().decode(content);
}

function localData(bytes: Uint8Array, entry: ZipEntry): Uint8Array | undefined {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const header = entry.localHeaderOffset;
  if (header + 30 > bytes.length || view.getUint32(header, true) !== 0x04034b50) {
    return undefined;
  }
  const start = header + 30 + view.getUint16(header + 26, true) + view.getUint16(header + 28, true);
  const stop = start + entry.compressedSize;
  return stop <= bytes.length ? bytes.subarray(start, stop) : undefined;
}

/** Raw deflate through the platform, stopping (and skipping the part) once `limit` bytes have come out. */
async function inflate(data: Uint8Array, limit: number): Promise<Uint8Array | undefined> {
  if (typeof DecompressionStream === "undefined") {
    return undefined;
  }
  try {
    // A copy, because Blob takes only a plain ArrayBuffer view; the part is at most MAX_PART_BYTES compressed.
    const reader = new Blob([data.slice()]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > limit) {
        await reader.cancel();
        return undefined;
      }
      chunks.push(value);
    }
    const out = new Uint8Array(total);
    let at = 0;
    for (const chunk of chunks) {
      out.set(chunk, at);
      at += chunk.length;
    }
    return out;
  } catch {
    return undefined;
  }
}

export interface UploadContentRefusal {
  field: "file";
  message: string;
  /** `"resave"` for the refusals a caseworker can act on: ask for a copy without scripts, macros or attachments. */
  help?: "resave";
}

interface ZipEntry {
  name: string;
  method: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
}
