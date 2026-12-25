import { describe, expect, it } from "vitest";
import { phoneForms } from "@/lib/phone";

const same = (country: string | null, a: string, b: string) => phoneForms(a, country).includes(b.replace(/[^0-9+]/g, "")) && phoneForms(b, country).includes(a.replace(/[^0-9+]/g, ""));

describe("phoneForms", () => {
  it.each([
    ["IN", "+91 98765 43210", "9876543210"],
    ["IN", "09876543210", "919876543210"],
    ["IN", "0091 98765 43210", "9876543210"],
    ["IN", "9198765432", "+91 91987 65432"], // a national number that starts with the country code
    ["SG", "+65 8123 4567", "81234567"],
    ["AE", "+971 50 123 4567", "050 123 4567"],
    ["AU", "+61 412 345 678", "0412 345 678"],
    ["GB", "+44 (0)20 7946 0018", "020 7946 0018"],
    ["US", "1-202-555-0143", "+1 202 555 0143"],
    ["IN", "+81 90 1234 5678", "0081 90 1234 5678"],
    ["ID", "628123456789", "08123456789"], // country code typed without "+", also as long as a national number
    ["ID", "628123456789", "+62 812 3456 789"],
    ["DE", "49301234567", "030 1234567"],
    ["NZ", "6421123456", "021 123 456"],
    ["MY", "6041234567", "04 123 4567"],
  ])("%s: %s and %s are one person", (country, a, b) => expect(same(country, a, b)).toBe(true));

  it.each([
    ["IN", "+1 987 654 3210", "+91 98765 43210"],
    ["IN", "+1 987 654 3210", "9876543210"],
    ["SG", "81234567", "+81 234567"],
    ["IN", "+65 9876 5432", "6598765432"],
    ["IN", "9876543210", "9876543211"],
    ["US", "+44 20 7946 0018", "2079460018"],
  ])("%s: %s and %s are different people", (country, a, b) => expect(same(country, a, b)).toBe(false));

  it("without a known country only the written number and its international forms match", () => {
    expect(phoneForms("9876543210", null)).toEqual(["9876543210"]);
    expect(phoneForms("+91 98765 43210", null)).toContain("00919876543210");
    expect(phoneForms("", "IN")).toEqual([]);
  });
});
