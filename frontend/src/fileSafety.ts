const dangerousExtensions = new Set([
  "exe",
  "bat",
  "cmd",
  "com",
  "msi",
  "msp",
  "scr",
  "sh",
  "bash",
  "ps1",
  "psm1",
  "vbs",
  "vbe",
  "jar",
  "class",
  "dll",
  "sys",
  "bin",
  "elf",
  "apk",
  "app",
  "dmg",
  "deb",
  "rpm",
  "iso",
  "lnk",
  "reg",
  "hta",
  "html",
  "htm",
  "svg",
  "svgz",
  "js",
  "mjs",
  "cjs",
  "py",
  "php",
  "pl",
  "rb",
  "wsf",
  "docm",
  "xlsm",
  "pptm",
  "chm",
  "cpl",
  "pif",
  "gadget",
  "desktop",
  "url",
]);
const allowedTypes = {
  txt: "NOTE",
  csv: "XLS",
  pdf: "PDF",
  xlsx: "XLS",
  docx: "FILE",
  png: "IMG",
  jpg: "IMG",
  jpeg: "IMG",
  gif: "IMG",
  webp: "IMG",
} as const;
type Extension = keyof typeof allowedTypes;
const dangerousMime =
  /(?:executable|x-msdownload|portable-executable|x-msi|x-sh|shellscript|powershell|javascript|vbscript|java-archive|text\/html|svg\+xml)/i;
const maxNoteBytes = 256 * 1024;

function readExtension(file: File): string {
  const name = file.name.normalize("NFKC").trim().toLowerCase();
  const parts = name.split(".").map((part) => part.trim());
  if (
    [...name].some((character) => character.charCodeAt(0) < 32) ||
    /[\u202a-\u202e\u2066-\u2069/\\:]/.test(name) ||
    parts.slice(1).some((part) => dangerousExtensions.has(part)) ||
    dangerousMime.test(file.type)
  ) {
    throw new Error("опасное расширение или тип файла");
  }
  return parts.length > 1 ? parts[parts.length - 1] : "";
}

function decodeText(bytes: Uint8Array, allowLegacy = false) {
  // Only decoded plain text is stored, never a navigable URL for note or configuration content.
  const encoding =
    bytes[0] === 0xff && bytes[1] === 0xfe
      ? "utf-16le"
      : bytes[0] === 0xfe && bytes[1] === 0xff
        ? "utf-16be"
        : "utf-8";
  let text: string;
  try {
    text = new TextDecoder(encoding, { fatal: true }).decode(bytes);
  } catch (error) {
    if (!allowLegacy || encoding !== "utf-8") throw error;
    text = new TextDecoder("windows-1251", { fatal: true }).decode(bytes);
    // The encoding has no marker. Require Cyrillic text before using the legacy decoding.
    if (!/[А-Яа-яЁё]{2,}/.test(text)) throw error;
  }
  if (/^\s*#!/.test(text)) throw new Error("обнаружен сценарий");
  for (const character of text) {
    const code = character.charCodeAt(0);
    if ((code < 32 && code !== 9 && code !== 10 && code !== 13) || (code >= 127 && code <= 159)) {
      throw new Error("обнаружены двоичные данные");
    }
  }
  return text;
}

function validOffice(bytes: Uint8Array, extension: "xlsx" | "docx") {
  // Inspect the ZIP directory without extracting data or interpreting documents in the app.
  if (bytes.length < 22) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const localSignature = 0x04034b50;
  if (view.getUint32(0, true) !== localSignature) return false;
  let end = bytes.length - 22;
  while (
    end >= Math.max(0, bytes.length - 65557) &&
    (view.getUint32(end, true) !== 0x06054b50 ||
      end + 22 + view.getUint16(end + 20, true) !== bytes.length)
  )
    end--;
  if (end < Math.max(0, bytes.length - 65557)) return false;
  const count = view.getUint16(end + 10, true);
  let offset = view.getUint32(end + 16, true);
  if (
    view.getUint16(end + 4, true) ||
    view.getUint16(end + 6, true) ||
    view.getUint16(end + 8, true) !== count ||
    offset + view.getUint32(end + 12, true) !== end
  )
    return false;
  const expected = extension === "xlsx" ? "xl/workbook.xml" : "word/document.xml";
  const names = new Set<string>();
  for (let index = 0; index < count; index++) {
    if (
      offset + 46 > end ||
      view.getUint32(offset, true) !== 0x02014b50 ||
      view.getUint16(offset + 8, true) & 1
    )
      return false;
    const length = view.getUint16(offset + 28, true);
    const next =
      offset + 46 + length + view.getUint16(offset + 30, true) + view.getUint16(offset + 32, true);
    const local = view.getUint32(offset + 42, true);
    if (next > end || local + 30 > end || view.getUint32(local, true) !== localSignature)
      return false;
    const decoder = new TextDecoder();
    const name = decoder.decode(bytes.subarray(offset + 46, offset + 46 + length)).toLowerCase();
    const localNameLength = view.getUint16(local + 26, true);
    const localName = decoder
      .decode(bytes.subarray(local + 30, local + 30 + localNameLength))
      .toLowerCase();
    if (
      name !== localName ||
      names.has(name) ||
      /vba|macros?|activex|embeddings|\.\.|[:\\]/i.test(name) ||
      name
        .split(".")
        .slice(1)
        .some((part) => dangerousExtensions.has(part))
    )
      return false;
    names.add(name);
    offset = next;
  }
  return offset === end && names.has("[content_types].xml") && names.has(expected);
}

function matchesSignature(
  extension: Exclude<Extension, "txt" | "csv" | "xlsx" | "docx">,
  bytes: Uint8Array,
) {
  const begins = (signature: number[], offset = 0) =>
    signature.every((byte, index) => bytes[offset + index] === byte);
  switch (extension) {
    case "pdf":
      return begins([37, 80, 68, 70, 45]);
    case "png":
      return begins([0x89, 80, 78, 71, 13, 10, 26, 10]);
    case "jpg":
    case "jpeg":
      return begins([0xff, 0xd8, 0xff]);
    case "gif":
      return begins([71, 73, 70, 56]) && (bytes[4] === 55 || bytes[4] === 57) && bytes[5] === 97;
    case "webp":
      return begins([82, 73, 70, 70]) && begins([87, 69, 66, 80], 8);
  }
}

type UploadContent =
  | { type: "NOTE"; text: string }
  | { type: Exclude<(typeof allowedTypes)[Extension], "NOTE"> };

export async function checkUpload(file: File): Promise<UploadContent> {
  const extension = readExtension(file);
  if (!Object.prototype.hasOwnProperty.call(allowedTypes, extension))
    throw new Error("этот формат не поддерживается");
  const type = extension as Extension;
  const max = type === "txt" ? maxNoteBytes : 20 * 1024 * 1024;
  if (file.size > max)
    throw new Error(type === "txt" ? "заметка больше 256 КБ" : "файл больше 20 МБ");
  const binary = new Uint8Array(await file.arrayBuffer());
  if (type === "txt" || type === "csv") {
    if (binary[0] === 0x4d && binary[1] === 0x5a) throw new Error("обнаружен исполняемый файл");
    let text: string;
    try {
      text = decodeText(binary, type === "txt");
    } catch {
      throw new Error(
        type === "txt"
          ? "требуется обычный текст UTF-8, UTF-16 с BOM или Windows-1251"
          : "требуется обычный текст UTF-8 или UTF-16 с BOM",
      );
    }
    if (type === "txt" && new Blob([text]).size > maxNoteBytes)
      throw new Error("текст заметки больше 256 КБ после декодирования");
    return type === "txt" ? { type: "NOTE", text } : { type: "XLS" };
  }
  if (
    type === "xlsx" || type === "docx"
      ? !validOffice(binary, type)
      : !matchesSignature(type, binary)
  ) {
    throw new Error("содержимое не соответствует безопасному формату файла");
  }
  return { type: allowedTypes[type] };
}

export async function readSettingsFile(file: File) {
  if (readExtension(file) !== "json" || file.size > 65536)
    throw new Error("Выберите JSON-файл настроек до 64 КБ.");
  return decodeText(new Uint8Array(await file.arrayBuffer()));
}
