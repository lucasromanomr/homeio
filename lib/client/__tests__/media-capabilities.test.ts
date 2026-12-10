import { describe, expect, it } from "vitest";
import { activeCues, parseWebVtt } from "@/lib/client/media-capabilities";

describe("parseWebVtt", () => {
  it("reads cues, hours and tags", () => {
    const cues = parseWebVtt(
      "WEBVTT\n\n1\n00:00:01.000 --> 00:00:04.000\n<i>Olá</i> &amp; tchau\n\n01:00:00.500 --> 01:00:02.000 align:start\nLinha 1\nLinha 2\n",
    );
    expect(cues).toEqual([
      { start: 1, end: 4, text: "Olá & tchau" },
      { start: 3600.5, end: 3602, text: "Linha 1\nLinha 2" },
    ]);
    expect(activeCues(cues, 2)).toHaveLength(1);
    expect(activeCues(cues, 5)).toHaveLength(0);
  });
});
