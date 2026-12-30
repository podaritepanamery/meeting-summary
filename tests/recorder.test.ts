import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { recorderSupport, startRecording } from "../src/lib/recorder";

class Track {
  readyState = "live";
  constructor(readonly kind: string) {}
  stop() {
    this.readyState = "ended";
  }
}
class Stream {
  constructor(readonly tracks: Track[] = []) {}
  getTracks() {
    return this.tracks;
  }
  getAudioTracks() {
    return this.tracks.filter((t) => t.kind === "audio");
  }
}
let contexts: Context[] = [];
class Context {
  state = "running";
  constructor() {
    contexts.push(this);
  }
  async close() {
    this.state = "closed";
  }
  createAnalyser() {
    return { fftSize: 0, getByteTimeDomainData: (a: Uint8Array) => a.fill(192) };
  }
  createMediaStreamSource() {
    return { connect: () => {} };
  }
  createMediaStreamDestination() {
    return { stream: new Stream([new Track("audio")]) };
  }
}
class FakeRecorder {
  static isTypeSupported = (type: string) => type.startsWith("audio/webm");
  state = "inactive";
  mimeType = "audio/webm;codecs=opus";
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  start() {
    this.state = "recording";
  }
  pause() {
    this.state = "paused";
  }
  resume() {
    this.state = "recording";
  }
  stop() {
    this.state = "inactive";
    queueMicrotask(() => {
      this.ondataavailable?.({ data: new Blob(["звук"]) });
      this.onstop?.();
    });
  }
}

let micTrack: Track;
let getUserMedia: ReturnType<typeof vi.fn>;
let getDisplayMedia: ReturnType<typeof vi.fn>;
let now = 0;

beforeEach(() => {
  contexts = [];
  now = 0;
  micTrack = new Track("audio");
  getUserMedia = vi.fn(async () => new Stream([micTrack]));
  getDisplayMedia = vi.fn(async () => new Stream([new Track("audio"), new Track("video")]));
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia, getDisplayMedia }, userAgentData: { mobile: false } });
  vi.stubGlobal("AudioContext", Context);
  vi.stubGlobal("MediaRecorder", FakeRecorder);
  vi.stubGlobal("MediaStream", Stream);
  vi.spyOn(performance, "now").mockImplementation(() => now);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function started(source: "mic" | "mic+tab" = "mic") {
  const outcome = await startRecording(source);
  if (!outcome.ok) throw new Error(outcome.message);
  return outcome.recorder;
}

describe("запись", () => {
  it("считает длительность без пауз и отпускает микрофон", async () => {
    const recorder = await started();
    now = 4000;
    expect(recorder.level()).toBe(1);
    recorder.pause();
    expect([recorder.state(), recorder.level()]).toEqual(["paused", 0]);
    now = 10000;
    expect(recorder.elapsedSeconds()).toBe(4);
    recorder.resume();
    now = 12000;
    const { file, durationSeconds } = await recorder.stop();
    expect(durationSeconds).toBe(6);
    expect(file.name).toMatch(/^Запись \d{4}-\d\d-\d\d \d\d-\d\d\.webm$/);
    expect(file.size).toBeGreaterThan(0);
    expect(micTrack.readyState).toBe("ended");
    expect(contexts[0].state).toBe("closed");
  });

  it("отмена отпускает всё, включая вкладку", async () => {
    const tab = new Stream([new Track("audio"), new Track("video")]);
    getDisplayMedia.mockResolvedValue(tab);
    const recorder = await started("mic+tab");
    recorder.cancel();
    await expect(recorder.stop()).rejects.toThrow();
    expect([micTrack, ...tab.tracks].map((t) => t.readyState)).toEqual(["ended", "ended", "ended"]);
    expect(contexts[0].state).toBe("closed");
  });
});

describe("отказы", () => {
  it.each([
    ["NotAllowedError", "denied"],
    ["NotFoundError", "no-device"],
    ["NotReadableError", "internal"],
  ])("%s даёт код %s", async (name, code) => {
    getUserMedia.mockRejectedValue(new DOMException("x", name));
    const outcome = await startRecording("mic");
    expect(outcome).toMatchObject({ ok: false, code });
    expect(!outcome.ok && outcome.message).not.toContain("—");
    expect(contexts[0].state).toBe("closed");
  });

  it("вкладка без звука: tab-no-audio, микрофон не берётся", async () => {
    const video = new Track("video");
    getDisplayMedia.mockResolvedValue(new Stream([video]));
    expect(await startRecording("mic+tab")).toMatchObject({ ok: false, code: "tab-no-audio" });
    expect(video.readyState).toBe("ended");
    expect(getUserMedia).not.toHaveBeenCalled();
  });

  it("отмена выбора вкладки: tab-no-audio", async () => {
    getDisplayMedia.mockRejectedValue(new DOMException("x", "NotAllowedError"));
    expect(await startRecording("mic+tab")).toMatchObject({ ok: false, code: "tab-no-audio" });
  });

  it("отказ микрофона после выбора вкладки отпускает вкладку", async () => {
    const audio = new Track("audio");
    getDisplayMedia.mockResolvedValue(new Stream([audio]));
    getUserMedia.mockRejectedValue(new DOMException("x", "NotAllowedError"));
    expect(await startRecording("mic+tab")).toMatchObject({ ok: false, code: "denied" });
    expect(audio.readyState).toBe("ended");
  });

  it("браузер без записи", async () => {
    vi.stubGlobal("MediaRecorder", undefined);
    expect(recorderSupport()).toEqual({ mic: false, tab: false });
    expect(await startRecording("mic")).toMatchObject({ ok: false, code: "unsupported" });
  });
});
