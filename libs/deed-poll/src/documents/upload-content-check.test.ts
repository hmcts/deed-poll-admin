import { describe, expect, it } from "vitest";
import { checkUploadContent } from "./upload-content-check.js";
import {
  MAX_UPLOAD_BYTES,
  UPLOAD_CONTENT_ACTIVE_PDF,
  UPLOAD_CONTENT_ENCRYPTED,
  UPLOAD_CONTENT_MISMATCH,
  UPLOAD_CONTENT_UNSAFE_WORD,
  UPLOAD_CONTENT_WORD_FORMAT
} from "./upload-policy.js";

const PDF = "application/pdf";
const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const encoder = new TextEncoder();
const canDeflate = typeof CompressionStream !== "undefined";

const CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`;
const PACKAGE_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;
const DOCUMENT = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body/></w:document>`;

describe("documents/upload-content-check", () => {
  describe("any type", () => {
    it("should refuse an empty file as a mismatch", async () => {
      expect(await check(new Uint8Array(), PDF, 0)).toEqual({ field: "file", message: UPLOAD_CONTENT_MISMATCH });
    });

    it("should refuse a file one byte over the limit without reading it", async () => {
      expect(await check(pdf("/Type"), PDF, MAX_UPLOAD_BYTES + 1)).toEqual({ field: "file", message: UPLOAD_CONTENT_MISMATCH });
    });

    it("should refuse a declared type that is not allowed", async () => {
      expect(await check(pdf("/Type"), "application/zip")).toEqual({ field: "file", message: UPLOAD_CONTENT_MISMATCH });
    });
  });

  describe("PDF", () => {
    it("should accept a clean PDF", async () => {
      expect(await check(pdf("/Type /Catalog /Pages 2 0 R"), PDF)).toBeUndefined();
    });

    it("should refuse a file declared as PDF without the %PDF- prefix", async () => {
      expect(await check(encoder.encode("not a pdf /Type"), PDF)).toEqual({ field: "file", message: UPLOAD_CONTENT_MISMATCH });
    });

    it.each(["JS", "JavaScript", "Launch", "EmbeddedFile", "RichMedia", "XFA"])("should refuse /%s with the re-save help", async (name) => {
      expect(await check(pdf(`/OpenAction << /S /${name} >>`), PDF)).toEqual({ field: "file", message: UPLOAD_CONTENT_ACTIVE_PDF, help: "resave" });
    });

    it("should refuse /Encrypt without the re-save help", async () => {
      expect(await check(pdf("/Encrypt 5 0 R"), PDF)).toEqual({ field: "file", message: UPLOAD_CONTENT_ENCRYPTED });
    });

    it("should answer whichever name comes first, so /Encrypt before /JS is ENCRYPTED", async () => {
      expect((await check(pdf("/Encrypt 5 0 R /JS (x)"), PDF))?.message).toBe(UPLOAD_CONTENT_ENCRYPTED);
      expect((await check(pdf("/JS (x) /Encrypt 5 0 R"), PDF))?.message).toBe(UPLOAD_CONTENT_ACTIVE_PDF);
    });

    it("should decode #xx escapes, so /#4A#53 is /JS", async () => {
      expect((await check(pdf("/#4A#53 (x)"), PDF))?.message).toBe(UPLOAD_CONTENT_ACTIVE_PDF);
      expect((await check(pdf("/J#53 (x)"), PDF))?.message).toBe(UPLOAD_CONTENT_ACTIVE_PDF);
    });

    it("should leave a # that is not followed by two hex digits as it is", async () => {
      expect(await check(pdf("/J#5Z (x)"), PDF)).toBeUndefined();
    });

    it.each(["JSX", "JavaScriptX", "XJS", "js"])("should accept /%s, which is not one of api's names", async (name) => {
      expect(await check(pdf(`/${name} (x)`), PDF)).toBeUndefined();
    });

    it("should ignore a name longer than 32 bytes, as api does", async () => {
      expect(await check(pdf(`/${"J".repeat(33)}`), PDF)).toBeUndefined();
      expect(await check(pdf(`/JS${"X".repeat(31)}`), PDF)).toBeUndefined();
    });

    it.each([
      ["NUL", "\u0000"],
      ["tab", "\t"],
      ["line feed", "\n"],
      ["form feed", "\f"],
      ["carriage return", "\r"],
      ["space", " "],
      ...[..."()<>[]{}/%"].map((delimiter) => [delimiter, delimiter])
    ])("should end a name at a %s", async (_label, delimiter) => {
      expect((await check(pdf(`/JS${delimiter}x`), PDF))?.message).toBe(UPLOAD_CONTENT_ACTIVE_PDF);
    });

    it("should read adjacent names, including one ending the file", async () => {
      expect((await check(encoder.encode("%PDF-1.7\n/Type/JS"), PDF))?.message).toBe(UPLOAD_CONTENT_ACTIVE_PDF);
    });

    it("should accept a PDF name containing non-ASCII bytes", async () => {
      expect(await check(pdf("/Caf\u00e9"), PDF)).toBeUndefined();
    });

    it("should not decompress streams, so a name inside one is not seen", async () => {
      expect(await check(pdf("/Filter /FlateDecode stream x\u009cËÊ endstream"), PDF)).toBeUndefined();
    });
  });

  describe("images", () => {
    it.each([
      ["image/jpeg", [0xff, 0xd8, 0xff, 0xe0]],
      ["image/png", [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]],
      ["image/tiff", [0x49, 0x49, 0x2a, 0x00, 0x08]],
      ["image/tiff", [0x4d, 0x4d, 0x00, 0x2a, 0x00]]
    ])("should accept a %s with its signature", async (type, bytes) => {
      expect(await check(new Uint8Array(bytes), type)).toBeUndefined();
    });

    it.each([
      ["image/jpeg", [0xff, 0xd8, 0x00]],
      ["image/png", [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x00]],
      ["image/tiff", [0x49, 0x49, 0x00, 0x2a]]
    ])("should refuse a %s without its signature as a mismatch", async (type, bytes) => {
      expect(await check(new Uint8Array(bytes), type)).toEqual({ field: "file", message: UPLOAD_CONTENT_MISMATCH });
    });
  });

  describe("Word", () => {
    it("should accept a minimal clean package", async () => {
      expect(await check(await docx(), DOCX)).toBeUndefined();
    });

    it("should refuse the OLE signature as the old format, without the re-save help", async () => {
      expect(await check(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0]), DOCX)).toEqual({
        field: "file",
        message: UPLOAD_CONTENT_WORD_FORMAT
      });
    });

    it("should refuse a file that is not a zip as a mismatch", async () => {
      expect(await check(encoder.encode("plain text"), DOCX)).toEqual({ field: "file", message: UPLOAD_CONTENT_MISMATCH });
    });

    it("should accept a zip it cannot parse, leaving it to api", async () => {
      expect(await check(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3, 4, 5, 6]), DOCX)).toBeUndefined();
    });

    it.each(["word/vbaProject.bin", "word/activeX/activeX1.xml", "word/embeddings/oleObject1.bin", "customXml/VBAPROJECT.BIN"])(
      "should refuse a part named %s with the re-save help",
      async (name) => {
        expect(await check(await docx({ [name]: "x" }), DOCX)).toEqual({ field: "file", message: UPLOAD_CONTENT_UNSAFE_WORD, help: "resave" });
      }
    );

    it("should refuse a macro-enabled content type on a part that exists", async () => {
      const types = CONTENT_TYPES.replace(
        "</Types>",
        `<Override PartName="/word/vbaData.xml" ContentType="application/vnd.ms-word.vbaData+xml"/><Override PartName="/word/macros.xml" ContentType="application/vnd.ms-word.document.macroEnabled.main+xml"/></Types>`
      );
      expect((await check(await docx({ "[Content_Types].xml": types, "word/macros.xml": "<x/>" }), DOCX))?.message).toBe(UPLOAD_CONTENT_UNSAFE_WORD);
    });

    it("should refuse a macro-enabled Default that names a part's extension", async () => {
      const types = CONTENT_TYPES.replace("</Types>", `<Default Extension="bin" ContentType="application/vnd.ms-office.vbaProject"/></Types>`);
      expect((await check(await docx({ "[Content_Types].xml": types, "word/data.bin": "x" }), DOCX))?.message).toBe(UPLOAD_CONTENT_UNSAFE_WORD);
    });

    it("should accept a macro-enabled content type that names no part, as POI does", async () => {
      const types = CONTENT_TYPES.replace(
        "</Types>",
        `<Override PartName="/word/absent.xml" ContentType="application/vnd.ms-word.document.macroEnabled.main+xml"/><Default Extension="bin" ContentType="application/vnd.ms-office.activeX"/></Types>`
      );
      expect(await check(await docx({ "[Content_Types].xml": types }), DOCX)).toBeUndefined();
    });

    it.each(["attachedTemplate", "oleObject", "frame"])("should refuse an external %s relationship with the re-save help", async (type) => {
      const rels = documentRels(
        `<Relationship Id="rId9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="http://example.test/x" TargetMode="External"/>`
      );
      expect(await check(await docx({ "word/_rels/document.xml.rels": rels }), DOCX)).toEqual({
        field: "file",
        message: UPLOAD_CONTENT_UNSAFE_WORD,
        help: "resave"
      });
    });

    it("should refuse the same in the package's own relationships", async () => {
      const rels = PACKAGE_RELS.replace(
        "</Relationships>",
        `<Relationship Id="rId9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/attachedTemplate" Target="http://example.test/t.dotm" TargetMode="External"/></Relationships>`
      );
      expect((await check(await docx({ "_rels/.rels": rels }), DOCX))?.message).toBe(UPLOAD_CONTENT_UNSAFE_WORD);
    });

    it.each(["Internal", "INTERNAL"])("should accept those relationships with TargetMode=%s, as POI reads it", async (mode) => {
      const rels = documentRels(
        `<Relationship Id="rId9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/attachedTemplate" Target="t.dotm" TargetMode="${mode}"/>`
      );
      expect(await check(await docx({ "word/_rels/document.xml.rels": rels }), DOCX)).toBeUndefined();
    });

    it("should read any TargetMode other than internal as external, as POI does", async () => {
      const rels = documentRels(
        `<Relationship Id="rId9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/oleObject" Target="x" TargetMode='external'/>`
      );
      expect((await check(await docx({ "word/_rels/document.xml.rels": rels }), DOCX))?.message).toBe(UPLOAD_CONTENT_UNSAFE_WORD);
    });

    it("should accept an external relationship of another type, such as a hyperlink", async () => {
      const rels = documentRels(
        `<Relationship Id="rId9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://www.gov.uk" TargetMode="External"/>`
      );
      expect(await check(await docx({ "word/_rels/document.xml.rels": rels }), DOCX)).toBeUndefined();
    });

    it("should skip a .rels part whose source part does not exist, as POI never reads it", async () => {
      const rels = documentRels(
        `<Relationship Id="rId9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/oleObject" Target="x" TargetMode="External"/>`
      );
      expect(await check(await docx({ "word/_rels/absent.xml.rels": rels }), DOCX)).toBeUndefined();
    });

    it("should ignore a relationship inside an XML comment", async () => {
      const rels = documentRels(
        `<!-- <Relationship Id="rId9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/oleObject" Target="x" TargetMode="External"/> -->`
      );
      expect(await check(await docx({ "word/_rels/document.xml.rels": rels }), DOCX)).toBeUndefined();
    });

    describe("only what api's POI would read (Birch's review, 2026-11-26)", () => {
      const macroDefault = (extension: string) =>
        CONTENT_TYPES.replace("</Types>", `<Default Extension="${extension}" ContentType="application/vnd.ms-word.document.macroEnabled.main+xml"/></Types>`);
      const external = (type: string) =>
        `<Relationship Id="rId9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="http://example.test/t" TargetMode="External"/>`;

      it("should accept when the central directory names an entry differently from its local header", async () => {
        expect(
          await check(await docx({ "word/media/abcd.bin": "x" }, { centralNames: { "word/media/abcd.bin": "word/vbaProject.bin" } }), DOCX)
        ).toBeUndefined();
      });

      it.each([
        "word./vbaProject.bin",
        "word/embeddings/x.",
        "word/embeddings/%41.bin",
        "word/embeddings//a.bin",
        "word/embeddings/a b.bin",
        "word/embeddings/a#b.bin",
        "word/embeddings/a[b].bin"
      ])("should accept %s, which POI drops as an invalid part name", async (name) => {
        expect(await check(await docx({ [name]: "x" }), DOCX)).toBeUndefined();
      });

      it.each(["word/embeddings/é.bin", "word/embeddings/a..bin", "word/embeddings/.bin", "word/embeddings/a~!$&'()*+,;=:@b.bin"])(
        "should still refuse %s, which POI keeps as a part",
        async (name) => {
          expect((await check(await docx({ [name]: "x" }), DOCX))?.message).toBe(UPLOAD_CONTENT_UNSAFE_WORD);
        }
      );

      it("should still refuse a real external template beside a harmless CDATA section", async () => {
        const rels = documentRels(`<![CDATA[x]]>${external("attachedTemplate")}`);
        expect((await check(await docx({ "word/_rels/document.xml.rels": rels }), DOCX))?.message).toBe(UPLOAD_CONTENT_UNSAFE_WORD);
      });

      it("should accept a macro-enabled Default in a foreign namespace, which POI never reads", async () => {
        const types = CONTENT_TYPES.replace(
          "</Types>",
          `<x:Default xmlns:x="urn:other" Extension="xml" ContentType="application/vnd.ms-word.document.macroEnabled.main+xml"/></Types>`
        );
        expect(await check(await docx({ "[Content_Types].xml": types, "word/styles.xml": "<x/>" }), DOCX)).toBeUndefined();
      });

      it("should accept an external relationship in a foreign namespace", async () => {
        const rels = documentRels(
          `<x:Relationship xmlns:x="urn:other" Id="rId9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/attachedTemplate" Target="t" TargetMode="External"/>`
        );
        expect(await check(await docx({ "word/_rels/document.xml.rels": rels }), DOCX)).toBeUndefined();
      });

      it("should accept a relationships part whose root is not in the OPC namespace", async () => {
        const rels = `<Relationships xmlns="urn:other">${external("oleObject")}</Relationships>`;
        expect(await check(await docx({ "word/_rels/document.xml.rels": rels }), DOCX)).toBeUndefined();
      });

      it.each([
        ["CDATA", (inner: string) => `<![CDATA[${inner}]]>`],
        ["a processing instruction", (inner: string) => `<?x ${inner} ?>`]
      ])("should accept markup-like text inside %s in a .rels part", async (_label, wrap) => {
        expect(await check(await docx({ "word/_rels/document.xml.rels": documentRels(wrap(external("attachedTemplate"))) }), DOCX)).toBeUndefined();
      });

      it("should accept a macro-enabled Default hidden in CDATA in the content types", async () => {
        const types = CONTENT_TYPES.replace("</Types>", `<![CDATA[<Default Extension="bin" ContentType="application/vnd.ms-office.vbaProject"/>]]></Types>`);
        expect(await check(await docx({ "[Content_Types].xml": types, "word/data.bin": "x" }), DOCX)).toBeUndefined();
      });

      it("should skip the type check when an Override is percent-encoded, as POI decodes it", async () => {
        const types = macroDefault("xml")
          .replace('<Default Extension="xml" ContentType="application/xml"/>', "")
          .replace("</Types>", `<Override PartName="/word/%61.xml" ContentType="application/xml"/></Types>`);
        // `/word/%61.xml` is POI's `/word/a.xml`, so that part is application/xml there, not the macro-enabled Default.
        expect(await check(await docx({ "[Content_Types].xml": types, "word/a.xml": "<x/>" }), DOCX)).toBeUndefined();
      });

      it("should still refuse an external template whose quoted Target holds a >", async () => {
        const rels = documentRels(
          `<Relationship Id="rId9"
             Type = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/attachedTemplate'
             Target = "a>b" TargetMode = 'External' />`
        );
        expect((await check(await docx({ "word/_rels/document.xml.rels": rels }), DOCX))?.message).toBe(UPLOAD_CONTENT_UNSAFE_WORD);
      });

      it("should still read the content types and relationships behind an XML declaration and a byte order mark", async () => {
        const rels = `\uFEFF<?xml version="1.0" encoding="UTF-8"?>${documentRels(external("frame")).replace(/^<\?xml[^?]*\?>/, "")}`;
        expect((await check(await docx({ "word/_rels/document.xml.rels": rels }), DOCX))?.message).toBe(UPLOAD_CONTENT_UNSAFE_WORD);
      });
    });

    it.skipIf(!canDeflate)("should read a deflated .rels part", async () => {
      const rels = documentRels(
        `<Relationship Id="rId9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/frame" Target="http://example.test/" TargetMode="External"/>`
      );
      expect((await check(await docx({ "word/_rels/document.xml.rels": rels }, { deflate: true }), DOCX))?.message).toBe(UPLOAD_CONTENT_UNSAFE_WORD);
    });

    it.skipIf(!canDeflate)("should skip a .rels part that inflates past 1 MiB, leaving it to api", async () => {
      const rels = documentRels(
        `<Relationship Id="rId9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/frame" Target="http://example.test/" TargetMode="External"/>${" ".repeat(1024 * 1024 + 1)}`
      );
      expect(await check(await docx({ "word/_rels/document.xml.rels": rels }, { deflate: true }), DOCX)).toBeUndefined();
    });
  });
});

function check(bytes: Uint8Array, type: string, size = bytes.length) {
  return checkUploadContent(bytes, type, size);
}

function pdf(body: string): Uint8Array {
  return encoder.encode(`%PDF-1.7\n1 0 obj << ${body} >> endobj\n%%EOF`);
}

function documentRels(relationships: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${relationships}</Relationships>`;
}

/** A minimal DOCX: content types, package relationships and the main part, with `extra` added or replacing. */
async function docx(extra: Record<string, string> = {}, options: { deflate?: boolean; centralNames?: Record<string, string> } = {}): Promise<Uint8Array> {
  const files = { "[Content_Types].xml": CONTENT_TYPES, "_rels/.rels": PACKAGE_RELS, "word/document.xml": DOCUMENT, ...extra };
  return zip(files, options.deflate ?? false, options.centralNames ?? {});
}

/** A zip with every entry stored, or deflated with the platform's `CompressionStream`; CRCs are left zero. */
async function zip(files: Record<string, string>, deflate: boolean, centralNames: Record<string, string> = {}): Promise<Uint8Array> {
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const nameBytes = encoder.encode(name);
    const raw = encoder.encode(text);
    const data = deflate ? await compress(raw) : raw;
    const method = deflate ? 8 : 0;
    const local = new Uint8Array(30 + nameBytes.length + data.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(8, method, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, raw.length, true);
    lv.setUint16(26, nameBytes.length, true);
    local.set(nameBytes, 30);
    local.set(data, 30 + nameBytes.length);
    // The central directory may name the entry differently from its local header, as a crafted file can.
    const centralName = encoder.encode(centralNames[name] ?? name);
    const central = new Uint8Array(46 + centralName.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(10, method, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, raw.length, true);
    cv.setUint16(28, centralName.length, true);
    cv.setUint32(42, offset, true);
    central.set(centralName, 46);
    locals.push(local);
    centrals.push(central);
    offset += local.length;
  }
  const directorySize = centrals.reduce((sum, entry) => sum + entry.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, centrals.length, true);
  ev.setUint16(10, centrals.length, true);
  ev.setUint32(12, directorySize, true);
  ev.setUint32(16, offset, true);
  return concat([...locals, ...centrals, end]);
}

async function compress(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}
