import { describe, expect, it } from "vitest";
import { assertCompleteImage, decodeEventImage, fileDownloadUrl } from "../mcp/media.js";

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);
const GIF = Buffer.from("R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==", "base64");
const JPEG = Buffer.from(
  "ffd8ffe000104a46494600010100000100010000ffdb004300080606070605080707070909080a0c140d0c0b0b0c1912130f141d1a1f1e1d1a1c1c20242e2720222c231c1c2837292c30313434341f27393d38323c2e333432ffc0000b080001000101011100ffc40014000100000000000000000000000000000003ffc40014100100000000000000000000000000000000ffda0008010100003f0037ffd9",
  "hex",
);

describe("imagen MCP", () => {
  it("acepta JPEG, PNG y GIF completos", () => {
    expect(assertCompleteImage(JPEG)).toBe("image/jpeg");
    expect(assertCompleteImage(PNG)).toBe("image/png");
    expect(assertCompleteImage(GIF)).toBe("image/gif");
  });

  it("rechaza una imagen cortada aunque el encabezado sea válido", () => {
    expect(() => assertCompleteImage(JPEG.subarray(0, JPEG.length - 2))).toThrow(/incompleta o dañada/);
    expect(() => assertCompleteImage(PNG.subarray(0, 40))).toThrow(/incompleta o dañada/);
    expect(() => assertCompleteImage(GIF.subarray(0, GIF.length - 1))).toThrow(/incompleta o dañada/);
  });

  it("decodifica base64 completo y un data URL con parámetros", () => {
    const encoded = PNG.toString("base64");
    expect(decodeEventImage(encoded).mime).toBe("image/png");
    expect(decodeEventImage(`data:image/png;charset=utf-8;base64,${encoded}`).buffer.equals(PNG)).toBe(true);
  });

  it("rechaza base64 truncado en vez de guardar una imagen a medias", () => {
    const encoded = PNG.toString("base64").slice(0, 40);
    expect(() => decodeEventImage(encoded)).toThrow(/incompleta o dañada/);
  });

  it("lee la URL temporal de un archivo de ChatGPT", () => {
    expect(fileDownloadUrl({ download_url: "https://files.example/flyer.jpg", file_id: "file_1" })).toBe(
      "https://files.example/flyer.jpg",
    );
    expect(fileDownloadUrl("https://cdn.example/flyer.png")).toBe("https://cdn.example/flyer.png");
    expect(fileDownloadUrl({ file_id: "file_1" })).toBeNull();
  });
});
