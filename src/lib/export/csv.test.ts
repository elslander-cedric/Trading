import { describe, expect, it } from "vitest";
import { toCsv } from "./csv";

describe("toCsv", () => {
  it("writes Excel on a Belgian system's dialect: BOM, semicolons, decimal commas, CRLF", () => {
    expect(toCsv(["Date", "Amount"], [["2024-01-19", -1234.5]], "excel-be")).toBe("﻿Date;Amount\r\n2024-01-19;-1234,5\r\n");
  });

  it("writes standard CSV without a BOM", () => {
    expect(toCsv(["Date", "Amount"], [["2024-01-19", -1234.5]], "standard")).toBe("Date,Amount\r\n2024-01-19,-1234.5\r\n");
  });

  it("quotes text holding the separator, quotes or line breaks", () => {
    expect(toCsv(["A"], [["x;y"], ['say "hi"'], ["a\nb"], ["x,y"]], "excel-be")).toBe('﻿A\r\n"x;y"\r\n"say ""hi"""\r\n"a\nb"\r\nx,y\r\n');
    expect(toCsv(["A"], [["x,y"]], "standard")).toBe('A\r\n"x,y"\r\n');
  });

  it("leaves empty cells empty and never writes an exponent or -0", () => {
    expect(toCsv(["A", "B", "C"], [[null, 0.0000001, -0]], "standard")).toBe("A,B,C\r\n,0.0000001,0\r\n");
  });

  it("defuses text a spreadsheet would run as a formula, but not negative numbers", () => {
    expect(toCsv(["A", "B"], [["=HYPERLINK(1)", -5]], "standard")).toBe("A,B\r\n'=HYPERLINK(1),-5\r\n");
  });
});
