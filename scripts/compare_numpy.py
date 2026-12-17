#!/usr/bin/env python3
"""
Independent NumPy reference check for Sinepad's numerical DFT, CTFT, DTFT, and Convolution engines.
Usage: python scripts/compare_numpy.py
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent


def ct_u(t: np.ndarray) -> np.ndarray:
    return np.where(t > 1e-12, 1.0, np.where(np.abs(t) <= 1e-12, 0.5, 0.0))


def dt_u(n: np.ndarray) -> np.ndarray:
    return np.where(n >= 0, 1.0, 0.0)


def ct_rect(t: np.ndarray) -> np.ndarray:
    at = np.abs(t)
    return np.where(at < 0.5 - 1e-12, 1.0, np.where(at <= 0.5 + 1e-12, 0.5, 0.0))


def load_sinepad_outputs() -> dict:
    esbuild = ROOT / "node_modules" / ".bin" / ("esbuild.cmd" if os.name == "nt" else "esbuild")
    entry = ROOT / "scripts" / "export_outputs.ts"
    with tempfile.TemporaryDirectory() as tmpdir:
        bundle = Path(tmpdir) / "export_outputs.cjs"
        subprocess.run(
            [str(esbuild), str(entry), "--bundle", "--platform=node", "--format=cjs", f"--outfile={bundle}"],
            cwd=str(ROOT),
            check=True,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
        )
        proc = subprocess.run(
            ["node", str(bundle)],
            cwd=str(ROOT),
            check=True,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
        )
        return json.loads(proc.stdout)


def max_cpx_err(re_list, im_list, ref: np.ndarray) -> float:
    actual = np.asarray(re_list, dtype=np.float64) + 1j * np.asarray(im_list, dtype=np.float64)
    return float(np.max(np.abs(actual - ref)))


def report(section: str, case_name: str, err: float, tol: float, rows: list[tuple[str, str, float, float]]) -> None:
    rows.append((section, case_name, err, tol))


def main() -> int:
    data = load_sinepad_outputs()
    rows: list[tuple[str, str, float, float]] = []

    # ---- 1. DFT ----
    dft = data["dft"]

    # rect_dt: u(n) - u(n - 6), N=16, zp=2 -> N_FFT=32, centered=True
    n = np.arange(16, dtype=np.float64)
    x = dt_u(n) - dt_u(n - 6)
    ref = np.fft.fftshift(np.fft.fft(x, n=32))
    report("DFT", "rect_dt (N=16, zp=2)", max_cpx_err(dft["rect_dt"]["dftRe"], dft["rect_dt"]["dftIm"], ref), 1e-10, rows)

    # exp_ct: exp(-t)*u(t), N=32, fs=8, scaleByDt=True
    t = np.arange(32, dtype=np.float64) / 8.0
    x = np.exp(-t) * ct_u(t)
    ref = np.fft.fftshift(np.fft.fft(x, n=32)) * (1.0 / 8.0)
    report("DFT", "exp(-t)u(t) (scaleByDt)", max_cpx_err(dft["exp_ct"]["dftRe"], dft["exp_ct"]["dftIm"], ref), 1e-10, rows)

    # non_bin_cos: cos(2*pi*5.5*t), N=32, fs=32
    t = np.arange(32, dtype=np.float64) / 32.0
    x = np.cos(2 * np.pi * 5.5 * t)
    ref = np.fft.fftshift(np.fft.fft(x, n=32))
    report("DFT", "non_bin_cos (5.5 Hz, N=32)", max_cpx_err(dft["non_bin_cos"]["dftRe"], dft["non_bin_cos"]["dftIm"], ref), 1e-10, rows)

    # short_dt_hann: [1, -2, 0, 0.5, 0...], N=15, Hann, Bluestein
    x = np.zeros(15, dtype=np.float64)
    x[0], x[1], x[3] = 1.0, -2.0, 0.5
    xw = x * np.hanning(15)
    ref = np.fft.fftshift(np.fft.fft(xw, n=15))
    report("DFT", "short_dt_hann (N=15)", max_cpx_err(dft["short_dt_hann"]["dftRe"], dft["short_dt_hann"]["dftIm"], ref), 1e-10, rows)

    # complex_odd_zp: exp(j*1.2*n)*(u(n)-u(n-8)), N=17, zp=3 -> N_FFT=51
    n = np.arange(17, dtype=np.float64)
    x = np.exp(1j * 1.2 * n) * (dt_u(n) - dt_u(n - 8))
    ref = np.fft.fftshift(np.fft.fft(x, n=51))
    report("DFT", "complex_odd_zp (N=17, zp=3)", max_cpx_err(dft["complex_odd_zp"]["dftRe"], dft["complex_odd_zp"]["dftIm"], ref), 1e-10, rows)

    # ---- 2. Numerical CTFT (trapezoidal quadrature) ----
    ctft = data["ctft"]

    def np_ctft(t_arr: np.ndarray, x_arr: np.ndarray, f_arr: np.ndarray) -> np.ndarray:
        kern = np.exp(-1j * 2 * np.pi * np.outer(f_arr, t_arr))
        return np.trapezoid(kern * x_arr[None, :], t_arr, axis=1)

    c1 = ctft["rect_pulse"]
    t1 = np.asarray(c1["tValues"], dtype=np.float64)
    f1 = np.asarray(c1["freqHzValues"], dtype=np.float64)
    ref = np_ctft(t1, ct_rect(t1 / 2.0), f1)
    report("CTFT", "rect(t/2)", max_cpx_err(c1["numRe"], c1["numIm"], ref), 1e-10, rows)

    c2 = ctft["exp_causal"]
    t2 = np.asarray(c2["tValues"], dtype=np.float64)
    f2 = np.asarray(c2["freqHzValues"], dtype=np.float64)
    ref = np_ctft(t2, np.exp(-t2) * ct_u(t2), f2)
    report("CTFT", "exp(-t)u(t)", max_cpx_err(c2["numRe"], c2["numIm"], ref), 1e-10, rows)

    c3 = ctft["non_bin_cos_windowed"]
    t3 = np.asarray(c3["tValues"], dtype=np.float64)
    f3 = np.asarray(c3["freqHzValues"], dtype=np.float64)
    ref = np_ctft(t3, np.cos(2 * np.pi * 2.3 * t3) * ct_rect(t3 / 4.0), f3)
    report("CTFT", "cos(2pi*2.3t)*rect(t/4)", max_cpx_err(c3["numRe"], c3["numIm"], ref), 1e-10, rows)

    c4 = ctft["complex_modulated_gauss"]
    t4 = np.asarray(c4["tValues"], dtype=np.float64)
    f4 = np.asarray(c4["freqHzValues"], dtype=np.float64)
    ref = np_ctft(t4, np.exp(-(t4**2)) * np.exp(1j * 2 * np.pi * 1.5 * t4), f4)
    report("CTFT", "exp(-t^2)*exp(j2pi*1.5t)", max_cpx_err(c4["numRe"], c4["numIm"], ref), 1e-10, rows)

    # ---- 3. DTFT ----
    dtft = data["dtft"]

    def np_dtft(n_arr: np.ndarray, x_arr: np.ndarray, w_arr: np.ndarray) -> np.ndarray:
        return np.exp(-1j * np.outer(w_arr, n_arr)) @ x_arr

    d1 = dtft["short_dt_seq"]
    n1 = np.asarray(d1["nValues"], dtype=np.float64)
    w1 = np.asarray(d1["omegaValues"], dtype=np.float64)
    x1 = np.where(n1 == 0, 1.0, 0.0) + 2.0 * np.where(n1 == 1, 1.0, 0.0) - np.where(n1 == 2, 1.0, 0.0) + 0.5 * np.where(n1 == 4, 1.0, 0.0)
    report("DTFT", "short_dt_seq", max_cpx_err(d1["numRe"], d1["numIm"], np_dtft(n1, x1, w1)), 1e-11, rows)

    d2 = dtft["exp_dt_causal"]
    n2 = np.asarray(d2["nValues"], dtype=np.float64)
    w2 = np.asarray(d2["omegaValues"], dtype=np.float64)
    x2 = np.exp(-0.4 * n2) * dt_u(n2)
    report("DTFT", "exp(-0.4n)u[n]", max_cpx_err(d2["numRe"], d2["numIm"], np_dtft(n2, x2, w2)), 1e-11, rows)

    d3 = dtft["non_bin_cos_dt"]
    n3 = np.asarray(d3["nValues"], dtype=np.float64)
    w3 = np.asarray(d3["omegaValues"], dtype=np.float64)
    x3 = np.cos(1.37 * n3)
    report("DTFT", "cos(1.37n)", max_cpx_err(d3["numRe"], d3["numIm"], np_dtft(n3, x3, w3)), 1e-11, rows)

    d4 = dtft["complex_dt_exp"]
    n4 = np.asarray(d4["nValues"], dtype=np.float64)
    w4 = np.asarray(d4["omegaValues"], dtype=np.float64)
    x4 = (0.8**n4) * np.exp(1j * 0.9 * n4) * dt_u(n4)
    report("DTFT", "0.8^n exp(j0.9n) u[n]", max_cpx_err(d4["numRe"], d4["numIm"], np_dtft(n4, x4, w4)), 1e-11, rows)

    # ---- 4. Convolution ----
    conv = data["convolution"]

    def np_ct_conv(tau: np.ndarray, t_out: np.ndarray, x_fn, h_fn) -> np.ndarray:
        xv = x_fn(tau)
        out = np.zeros(len(t_out), dtype=np.complex128)
        for idx, tval in enumerate(t_out):
            out[idx] = np.trapezoid(xv * h_fn(tval - tau), tau)
        return out

    v1 = conv["ct_rect_rect"]
    ref = np_ct_conv(np.asarray(v1["tauValues"]), np.asarray(v1["outAxis"]), ct_rect, ct_rect)
    report("Convolution", "CT rect * rect", max_cpx_err(v1["yRe"], v1["yIm"], ref), 1e-11, rows)

    v2 = conv["ct_exp_step"]
    ref = np_ct_conv(
        np.asarray(v2["tauValues"]),
        np.asarray(v2["outAxis"]),
        lambda z: np.exp(-z) * ct_u(z),
        ct_u,
    )
    report("Convolution", "CT exp(-t)u(t) * u(t)", max_cpx_err(v2["yRe"], v2["yIm"], ref), 1e-11, rows)

    v3 = conv["dt_short_seq"]
    # k spans [-2..8], output evaluated at [-1..7]
    k_ax = np.arange(-2, 9, dtype=np.float64)
    xk = np.where(k_ax == 0, 1.0, 0.0) + 2.0 * np.where(k_ax == 1, 1.0, 0.0) - np.where(k_ax == 2, 1.0, 0.0)
    full_x = np.array([1.0, 2.0, -1.0])
    full_h = np.array([1.0, 0.5, 0.25])
    conv_full = np.convolve(full_x, full_h)  # support n = 0..4
    ref_out = np.zeros(len(v3["outAxis"]), dtype=np.float64)
    for idx, nval in enumerate(v3["outAxis"]):
        if 0 <= nval < len(conv_full):
            ref_out[idx] = conv_full[int(nval)]
    report("Convolution", "DT short sequence (np.convolve)", max_cpx_err(v3["yRe"], v3["yIm"], ref_out), 1e-12, rows)

    v4 = conv["ct_complex_gauss_cos"]
    ref = np_ct_conv(
        np.asarray(v4["tauValues"]),
        np.asarray(v4["outAxis"]),
        lambda z: np.exp(-(z**2)) * np.exp(1j * 3.0 * z),
        lambda z: np.cos(2 * np.pi * 1.15 * z) * ct_rect(z / 2.0),
    )
    report("Convolution", "CT complex gauss * cos*rect", max_cpx_err(v4["yRe"], v4["yIm"], ref), 1e-11, rows)

    v5 = conv["dt_complex_seq"]
    # x support n=0..4, h support n=0..3
    nx = np.arange(0, 5, dtype=np.float64)
    nh = np.arange(0, 4, dtype=np.float64)
    conv_cpx = np.convolve(np.exp(1j * 0.8 * nx), 0.6**nh)  # support n=0..7
    ref_cpx = np.zeros(len(v5["outAxis"]), dtype=np.complex128)
    for idx, nval in enumerate(v5["outAxis"]):
        if 0 <= nval < len(conv_cpx):
            ref_cpx[idx] = conv_cpx[int(nval)]
    report("Convolution", "DT complex seq (np.convolve)", max_cpx_err(v5["yRe"], v5["yIm"], ref_cpx), 1e-12, rows)

    # Print summary table
    any_fail = False
    print(f"{'Module':<14} {'Case':<34} {'Max Error':>14} {'Tol':>10} {'Status':>8}")
    print("-" * 86)
    for mod, name, err, tol in rows:
        ok = err <= tol
        if not ok:
            any_fail = True
        print(f"{mod:<14} {name:<34} {err:>14.3e} {tol:>10.1e} {'PASS' if ok else 'FAIL':>8}")

    return 1 if any_fail else 0


if __name__ == "__main__":
    sys.exit(main())
