#!/usr/bin/env python3
"""Compare individual callers (Mutect2, Strelka2, DeepSomatic) and ensembles.

If --truth-vcf is provided, computes SNV/Indel TP, FP, FN, Precision, Recall, F1,
and germline false-positive leakage (--germline-vcf).
"""

from __future__ import annotations

import argparse
import gzip
import pathlib
from typing import Dict, Optional, Set, Tuple

VariantKey = Tuple[str, int, str, str]


def open_vcf(path: pathlib.Path):
    return gzip.open(path, "rt", encoding="utf-8") if str(path).endswith(".gz") else open(path, "r", encoding="utf-8")


def is_snv(v: VariantKey) -> bool:
    return len(v[2]) == 1 and len(v[3]) == 1


def load_pass_variants(path: pathlib.Path, filter_pass: bool = True) -> Set[VariantKey]:
    out: Set[VariantKey] = set()
    if not path.exists():
        return out
    with open_vcf(path) as fh:
        for line in fh:
            if line.startswith("#") or not line.strip():
                continue
            parts = line.rstrip("\n").split("\t")
            if len(parts) < 7:
                continue
            chrom, pos_s, _vid, ref, alt, _qual, flt = parts[:7]
            if filter_pass and flt not in ("PASS", "."):
                continue
            if "," in alt or alt == "*":
                continue
            out.add((chrom, int(pos_s), ref, alt))
    return out


def score_set(pred: Set[VariantKey], truth: Set[VariantKey]) -> Tuple[int, int, int, float, float, float]:
    tp = len(pred & truth)
    fp = len(pred - truth)
    fn = len(truth - pred)
    prec = tp / (tp + fp) if (tp + fp) > 0 else 0.0
    rec = tp / (tp + fn) if (tp + fn) > 0 else 0.0
    f1 = 2 * prec * rec / (prec + rec) if (prec + rec) > 0 else 0.0
    return tp, fp, fn, prec, rec, f1


def main() -> None:
    ap = argparse.ArgumentParser(description="Benchmark somatic callers and ensembles.")
    ap.add_argument("--sample-id", required=True)
    ap.add_argument("--caller-vcfs", required=True)
    ap.add_argument("--modern-ensemble", type=pathlib.Path, required=True)
    ap.add_argument("--legacy-ensemble", type=pathlib.Path, required=True)
    ap.add_argument("--min-dp", type=int, default=20)
    ap.add_argument("--min-ad", type=int, default=3)
    ap.add_argument("--min-af", type=float, default=0.05)
    ap.add_argument("--truth-vcf", type=pathlib.Path, default=None)
    ap.add_argument("--germline-vcf", type=pathlib.Path, default=None)
    ap.add_argument("--out-md", type=pathlib.Path, required=True)
    ap.add_argument("--out-tsv", type=pathlib.Path, required=True)
    args = ap.parse_args()

    # Load PASS variants for each caller and ensemble
    sets: Dict[str, Set[VariantKey]] = {}
    for item in args.caller_vcfs.split(","):
        if "=" not in item:
            continue
        name, path_s = item.split("=", 1)
        sets[name.strip().lower()] = load_pass_variants(pathlib.Path(path_s.strip()), filter_pass=True)

    sets["legacy_ensemble (mutect2+strelka2)"] = load_pass_variants(args.legacy_ensemble, filter_pass=True)
    sets["modern_ensemble (>=2 callers)"] = load_pass_variants(args.modern_ensemble, filter_pass=True)

    truth: Optional[Set[VariantKey]] = load_pass_variants(args.truth_vcf, filter_pass=False) if args.truth_vcf else None
    germline: Set[VariantKey] = load_pass_variants(args.germline_vcf, filter_pass=False) if args.germline_vcf else set()

    tsv_lines = []
    md_lines = [f"# Caller Comparison Report: {args.sample_id}\n"]

    if truth is not None:
        truth_snv = {v for v in truth if is_snv(v)}
        truth_indel = {v for v in truth if not is_snv(v)}
        md_lines.append(
            f"Ground truth: **{len(truth)} somatic variants** "
            f"({len(truth_snv)} SNVs, {len(truth_indel)} Indels); "
            f"germline negative control: **{len(germline)} SNVs**.\n"
        )
        tsv_lines.append(
            "method\ttotal\tsnv_tp\tsnv_fp\tsnv_fn\tsnv_f1\tindel_tp\tindel_fp\tindel_fn\tindel_f1\tprecision\trecall\tf1\tgermline_leak"
        )
        md_lines.append(
            "| Method | Total Calls | SNV TP/Truth (F1) | Indel TP/Truth (F1) | Overall Precision | Overall Recall | Overall F1 | Germline Leak |"
        )
        md_lines.append("|---|---:|---|---|---:|---:|---:|---:|")

        for name, pred in sets.items():
            pred_snv = {v for v in pred if is_snv(v)}
            pred_indel = {v for v in pred if not is_snv(v)}
            stp, sfp, sfn, _, _, sf1 = score_set(pred_snv, truth_snv)
            itp, ifp, ifn, _, _, if1 = score_set(pred_indel, truth_indel)
            tp, fp, fn, prec, rec, f1 = score_set(pred, truth)
            leak = len(pred & germline)
            tsv_lines.append(
                f"{name}\t{len(pred)}\t{stp}\t{sfp}\t{sfn}\t{sf1:.4f}\t"
                f"{itp}\t{ifp}\t{ifn}\t{if1:.4f}\t{prec:.4f}\t{rec:.4f}\t{f1:.4f}\t{leak}"
            )
            md_lines.append(
                f"| {name} | {len(pred)} | {stp}/{len(truth_snv)} ({sf1:.3f}) | "
                f"{itp}/{len(truth_indel)} ({if1:.3f}) | {prec:.3f} | {rec:.3f} | **{f1:.3f}** | {leak} |"
            )

        # List any missed truth variants per caller
        md_lines.append("\n## Missed Truth Variants by Caller\n")
        for name, pred in sets.items():
            missed = sorted(truth - pred, key=lambda x: (x[0], x[1]))
            if not missed:
                md_lines.append(f"- **{name}**: none (100% recall)")
            else:
                desc = ", ".join(f"{c}:{p} {r}>{a}" for c, p, r, a in missed)
                md_lines.append(f"- **{name}** ({len(missed)} missed): {desc}")
    else:
        tsv_lines.append("method\ttotal\tsnv\tindel")
        md_lines.append("| Method | Total PASS Calls | SNV | Indel |")
        md_lines.append("|---|---:|---:|---:|")
        for name, pred in sets.items():
            n_snv = sum(1 for v in pred if is_snv(v))
            n_ind = len(pred) - n_snv
            tsv_lines.append(f"{name}\t{len(pred)}\t{n_snv}\t{n_ind}")
            md_lines.append(f"| {name} | {len(pred)} | {n_snv} | {n_ind} |")

    # Pairwise overlap matrix among individual callers
    base_callers = [k for k in sets.keys() if "ensemble" not in k]
    if len(base_callers) >= 2:
        md_lines.append("\n## Pairwise Concordance (PASS Calls)\n")
        header = "| Caller | " + " | ".join(base_callers) + " |"
        sep = "|---|" + "---:|" * len(base_callers)
        md_lines.extend([header, sep])
        for c1 in base_callers:
            row = [c1]
            for c2 in base_callers:
                row.append(str(len(sets[c1] & sets[c2])))
            md_lines.append("| " + " | ".join(row) + " |")

    args.out_md.write_text("\n".join(md_lines) + "\n", encoding="utf-8")
    args.out_tsv.write_text("\n".join(tsv_lines) + "\n", encoding="utf-8")
    print(args.out_md.read_text(encoding="utf-8"))


if __name__ == "__main__":
    main()
