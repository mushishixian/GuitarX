"""Standalone soundcard input monitor (bypasses the browser entirely).

Lists input devices, picks the Scarlett/Focusrite if present (or --device),
then prints per-100ms RMS/peak level per channel. A healthy guitar signal
shows peak values moving well above the noise floor on the channel the
guitar is plugged into; flat -inf/very low values mean the OS-level
capture itself has no signal on that channel.

Usage:
  python scripts/monitor-input.py [--seconds 30] [--device NAME_OR_INDEX]
  python scripts/monitor-input.py --list
"""
import argparse
import math
import sys
import time

import numpy as np
import sounddevice as sd


def dbfs(x: float) -> str:
    if x <= 0:
        return "-inf"
    return f"{20 * math.log10(x):7.1f}"


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--seconds", type=float, default=30.0)
    ap.add_argument("--device", default="", help="device index or name substring")
    ap.add_argument("--list", action="store_true")
    args = ap.parse_args()

    devices = sd.query_devices()
    default_in = sd.default.device[0]
    print("=== input devices ===", flush=True)
    for i, d in enumerate(devices):
        if d["max_input_channels"] > 0:
            mark = " <-- default" if i == default_in else ""
            print(f"[{i}] in={d['max_input_channels']} sr={int(d['default_samplerate'])} {d['name']}{mark}", flush=True)

    if args.list:
        return 0

    dev_idx = None
    if args.device:
        if args.device.isdigit():
            dev_idx = int(args.device)
        else:
            needle = args.device.lower()
            for i, d in enumerate(devices):
                if d["max_input_channels"] > 0 and needle in d["name"].lower():
                    dev_idx = i
                    break
    if dev_idx is None:
        for i, d in enumerate(devices):
            name = d["name"].lower()
            if d["max_input_channels"] > 0 and ("focusrite" in name or "scarlett" in name):
                dev_idx = i
                break
    if dev_idx is None:
        dev_idx = default_in

    dev = devices[dev_idx]
    sr = int(dev["default_samplerate"])
    channels = min(2, int(dev["max_input_channels"]))
    print(f"=== capturing device [{dev_idx}] {dev['name']} sr={sr} ch={channels} for {args.seconds}s ===", flush=True)
    print("play now: pluck each string, then strum", flush=True)

    block = max(1, sr // 10)  # 100ms
    per_ch_peak = [0.0] * channels
    per_ch_sq = [0.0] * channels
    stats = {"blocks": 0, "frames": 0, "last_rms": [0.0] * channels, "last_peak": [0.0] * channels}

    def callback(indata, frames, _time, _status):
        stats["blocks"] += 1
        stats["frames"] += frames
        for ch in range(channels):
            col = indata[:, ch].astype(np.float64)
            stats["last_rms"][ch] = float(np.sqrt(np.mean(col**2))) if len(col) else 0.0
            stats["last_peak"][ch] = float(np.max(np.abs(col))) if len(col) else 0.0
            per_ch_peak[ch] = max(per_ch_peak[ch], stats["last_peak"][ch])
            per_ch_sq[ch] += float(np.sum(col**2))

    t0 = time.time()
    try:
        print("opening stream...", flush=True)
        with sd.InputStream(
            samplerate=sr, channels=channels, device=dev_idx, dtype="float32",
            blocksize=block, callback=callback,
        ):
            print(f"stream opened at t={time.time() - t0:.2f}s, callbacks expected every 100ms", flush=True)
            while time.time() - t0 < args.seconds:
                time.sleep(0.5)
                parts = "  ".join(
                    f"ch{ch + 1} rms={dbfs(stats['last_rms'][ch])}dB peak={dbfs(stats['last_peak'][ch])}dB"
                    for ch in range(channels)
                )
                print(
                    f"t={time.time() - t0:5.1f}s blocks={stats['blocks']} frames={stats['frames']}  {parts}",
                    flush=True,
                )
    except Exception as e:  # PortAudioError etc: report verbatim as evidence
        print(f"ERROR {type(e).__name__}: {e}", flush=True)
        return 1
    total = stats["frames"]

    print("=== summary ===", flush=True)
    for ch in range(channels):
        rms = math.sqrt(per_ch_sq[ch] / total) if total else 0.0
        print(f"ch{ch + 1}: overall rms={dbfs(rms)}dB peak={dbfs(per_ch_peak[ch])}dB samples={total}", flush=True)
    best = max(per_ch_peak) if per_ch_peak else 0.0
    print(f"verdict-by-measurement: peak={dbfs(best)}dB -> {'SIGNAL PRESENT' if best > 0.003 else 'NO SIGNAL (peak<=0.003)'}", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
