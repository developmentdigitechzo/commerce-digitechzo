import { describe, expect, it } from "vitest";
import {
  base32Decode,
  base32Encode,
  generateTotpSecret,
  hotp,
  normalizeTotpCode,
  otpauthUri,
  totpCode,
  totpCodeAtStep,
  totpStep,
  verifyTotp,
} from "@/server/platform/totp";
import { decryptSecret, encryptSecret, getTotpKey, parseTotpKey } from "@/server/platform/secret-box";
import { generateRecoveryCode, hashRecoveryCode, normalizeRecoveryCode } from "@/server/modules/platform-2fa";

// RFC 6238 appendix B, SHA-1 rows: ASCII secret "12345678901234567890", 8 digits.
const RFC_SECRET = base32Encode(Buffer.from("12345678901234567890", "ascii"));
const RFC_VECTORS: [number, string][] = [
  [59, "94287082"],
  [1111111109, "07081804"],
  [1111111111, "14050471"],
  [1234567890, "89005924"],
  [2000000000, "69279037"],
  [20000000000, "65353130"],
];

describe("RFC 6238 TOTP", () => {
  it.each(RFC_VECTORS)("matches the RFC vector at T=%i", (t, expected) => {
    expect(totpCode(RFC_SECRET, t * 1000, 8)).toBe(expected);
  });

  it("matches the RFC 4226 HOTP vectors (6 digits)", () => {
    const key = Buffer.from("12345678901234567890", "ascii");
    const expected = ["755224", "287082", "359152", "969429", "338314", "254676", "287922", "162583", "399871", "520489"];
    expected.forEach((code, i) => expect(hotp(key, i)).toBe(code));
  });

  it("accepts exactly one step either side and returns the matched step", () => {
    const secret = generateTotpSecret();
    const now = 1_700_000_015_000; // middle of a step
    const step = totpStep(now);
    expect(verifyTotp(secret, totpCodeAtStep(secret, step), now)).toBe(step);
    expect(verifyTotp(secret, totpCodeAtStep(secret, step - 1), now)).toBe(step - 1);
    expect(verifyTotp(secret, totpCodeAtStep(secret, step + 1), now)).toBe(step + 1);
    expect(verifyTotp(secret, totpCodeAtStep(secret, step - 2), now)).toBeNull();
    expect(verifyTotp(secret, totpCodeAtStep(secret, step + 2), now)).toBeNull();
  });

  it("window edges follow the 30-second boundary exactly", () => {
    const secret = generateTotpSecret();
    const boundary = 1_700_000_010_000; // divisible by 30 s
    expect(boundary % 30_000).toBe(0);
    const code = totpCodeAtStep(secret, totpStep(boundary));
    // Last millisecond of the step before the previous one: code is two steps in the future, refused.
    expect(verifyTotp(secret, code, boundary - 30_000 - 1)).toBeNull();
    expect(verifyTotp(secret, code, boundary - 1)).toBe(totpStep(boundary)); // +1 step
    expect(verifyTotp(secret, code, boundary + 59_999)).toBe(totpStep(boundary)); // -1 step
    expect(verifyTotp(secret, code, boundary + 60_000)).toBeNull(); // -2 steps
  });

  it("rejects malformed codes and accepts spaces", () => {
    const secret = generateTotpSecret();
    const now = Date.now();
    const code = totpCode(secret, now);
    expect(verifyTotp(secret, `${code.slice(0, 3)} ${code.slice(3)}`, now)).not.toBeNull();
    for (const bad of ["", "12345", "1234567", "abcdef", "12345a", " "]) expect(verifyTotp(secret, bad, now)).toBeNull();
    expect(normalizeTotpCode("123 456")).toBe("123456");
    expect(normalizeTotpCode("１２３４５６")).toBeNull(); // full-width digits are not ASCII digits
  });

  it("generates 20-byte secrets as 32 base32 characters, all different", () => {
    const a = generateTotpSecret();
    const b = generateTotpSecret();
    expect(a).toMatch(/^[A-Z2-7]{32}$/);
    expect(base32Decode(a)).toHaveLength(20);
    expect(a).not.toBe(b);
  });

  it("builds a standard otpauth link", () => {
    const uri = otpauthUri({ secret: "JBSWY3DPEHPK3PXP", account: "staff@example.test", issuer: "DigiTechzo Commerce Staff" });
    expect(uri.startsWith("otpauth://totp/DigiTechzo%20Commerce%20Staff%3Astaff%40example.test?")).toBe(true);
    const q = new URL(uri).searchParams;
    expect(q.get("secret")).toBe("JBSWY3DPEHPK3PXP");
    expect(q.get("digits")).toBe("6");
    expect(q.get("period")).toBe("30");
    expect(q.get("algorithm")).toBe("SHA1");
  });
});

describe("base32 (RFC 4648)", () => {
  const vectors: [string, string][] = [
    ["", ""],
    ["f", "MY"],
    ["fo", "MZXQ"],
    ["foo", "MZXW6"],
    ["foob", "MZXW6YQ"],
    ["fooba", "MZXW6YTB"],
    ["foobar", "MZXW6YTBOI"],
  ];
  it.each(vectors)("encodes %j", (plain, enc) => {
    expect(base32Encode(Buffer.from(plain))).toBe(enc);
    expect(base32Decode(enc).toString()).toBe(plain);
  });
  it("decodes lower case, spaces and padding; rejects other characters", () => {
    expect(base32Decode("mzxw 6ytb oi======").toString()).toBe("foobar");
    expect(() => base32Decode("MZXW1")).toThrow();
    expect(() => base32Decode("MZ!W")).toThrow();
  });
  it("round-trips random bytes", () => {
    for (let i = 0; i < 50; i++) {
      const buf = Buffer.from(Array.from({ length: i }, () => Math.floor(Math.random() * 256)));
      expect(base32Decode(base32Encode(buf)).equals(buf)).toBe(true);
    }
  });
});

describe("secret encryption at rest (AES-256-GCM)", () => {
  const key = Buffer.alloc(32, 9);
  it("round-trips and never contains the plaintext", () => {
    const box = encryptSecret("JBSWY3DPEHPK3PXP", "admin-1", key);
    expect(box.startsWith("v1.")).toBe(true);
    expect(box).not.toContain("JBSWY3DPEHPK3PXP");
    expect(decryptSecret(box, "admin-1", key)).toBe("JBSWY3DPEHPK3PXP");
    // Fresh IV each time.
    expect(encryptSecret("JBSWY3DPEHPK3PXP", "admin-1", key)).not.toBe(box);
  });

  it("refuses a tampered ciphertext, tag or IV, a wrong key and another admin's id", () => {
    const box = encryptSecret("JBSWY3DPEHPK3PXP", "admin-1", key);
    const [v, iv, tag, ct] = box.split(".") as [string, string, string, string];
    const flip = (s: string) => {
      const b = Buffer.from(s, "base64url");
      b[0] = b[0]! ^ 1;
      return b.toString("base64url");
    };
    expect(() => decryptSecret([v, iv, tag, flip(ct)].join("."), "admin-1", key)).toThrow();
    expect(() => decryptSecret([v, iv, flip(tag), ct].join("."), "admin-1", key)).toThrow();
    expect(() => decryptSecret([v, flip(iv), tag, ct].join("."), "admin-1", key)).toThrow();
    expect(() => decryptSecret(box, "admin-2", key)).toThrow();
    expect(() => decryptSecret(box, "admin-1", Buffer.alloc(32, 8))).toThrow();
    expect(() => decryptSecret(`v2.${iv}.${tag}.${ct}`, "admin-1", key)).toThrow();
    expect(() => decryptSecret("garbage", "admin-1", key)).toThrow();
  });

  it("key parsing is strict and production never falls back to the development key", () => {
    const good = Buffer.alloc(32, 3).toString("base64");
    expect(parseTotpKey(good)?.length).toBe(32);
    expect(parseTotpKey(Buffer.alloc(31).toString("base64"))).toBeNull();
    expect(parseTotpKey("not base64 !!")).toBeNull();
    expect(parseTotpKey("")).toBeNull();
    expect(getTotpKey({ PLATFORM_TOTP_KEY: good, NODE_ENV: "production" }).equals(Buffer.alloc(32, 3))).toBe(true);
    expect(() => getTotpKey({ NODE_ENV: "production" })).toThrow(/required in production/);
    expect(() => getTotpKey({ PLATFORM_TOTP_KEY: "short", NODE_ENV: "development" })).toThrow(/value hidden/);
    expect(getTotpKey({ NODE_ENV: "test" })).toHaveLength(32);
  });
});

describe("recovery codes", () => {
  it("are 80-bit, readable, unique, and normalize case, spaces and dashes", () => {
    const codes = Array.from({ length: 200 }, generateRecoveryCode);
    for (const c of codes) expect(c).toMatch(/^[A-HJ-NP-Z2-9]{4}(-[A-HJ-NP-Z2-9]{4}){3}$/);
    expect(new Set(codes).size).toBe(codes.length);
    const c = codes[0]!;
    expect(normalizeRecoveryCode(c.toLowerCase().replace(/-/g, " "))).toBe(c.replace(/-/g, ""));
    expect(normalizeRecoveryCode("123456")).toBeNull();
    expect(normalizeRecoveryCode("ABCD-EFGH-IJKL-MNOP")).toBeNull(); // I and O are not in the alphabet
    expect(hashRecoveryCode(c.replace(/-/g, ""))).toMatch(/^[0-9a-f]{64}$/);
    expect(hashRecoveryCode(c.replace(/-/g, ""))).not.toContain(c.replace(/-/g, ""));
  });
});
