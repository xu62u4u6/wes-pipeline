#!/usr/bin/env python3
"""Harmonize and ensemble normalized somatic VCFs (Mutect2, Strelka2, DeepSomatic).

Produces standardized VCFv4.2 files with [NORMAL, TUMOR] sample columns and
GT:DP:AD:AF FORMAT fields compatible with pymaftools 0.6.0+.
"""

from __future__ import annotations

import argparse
import gzip
import pathlib
from dataclasses import dataclass
from typing import Dict, List, Optional, Tuple


@dataclass
class CallMetrics:
    caller: str
    chrom: str
    pos: int
    ref: str
    alt: str
    dp: int
    ad: int
    af: float
    normal_dp: int
    normal_ad: int
    normal_af: float


def open_vcf(path: pathlib.Path):
    return gzip.open(path, "rt", encoding="utf-8") if str(path).endswith(".gz") else open(path, "r", encoding="utf-8")


def safe_int(val: str, default: int = 0) -> int:
    try:
        return int(float(val))
    except (ValueError, TypeError):
        return default


def safe_float(val: str, default: float = 0.0) -> float:
    try:
        return float(val)
    except (ValueError, TypeError):
        return default


def extract_sample_metrics(
    caller: str,
    fmt_keys: List[str],
    sample_vals: List[str],
    ref: str,
    alt: str,
) -> Tuple[int, int, float]:
    fm = dict(zip(fmt_keys, sample_vals))

    # Strelka2 SNV uses AU/CU/GU/TU (tier1,tier2); Indel uses TAR/TIR (tier1,tier2)
    if caller == "strelka2":
        if len(ref) == 1 and len(alt) == 1 and f"{alt}U" in fm and f"{ref}U" in fm:
            ref_c = safe_int(fm[f"{ref}U"].split(",")[0])
            alt_c = safe_int(fm[f"{alt}U"].split(",")[0])
            dp = safe_int(fm.get("DP", "0")) or (ref_c + alt_c)
            af = alt_c / dp if dp > 0 else 0.0
            return dp, alt_c, af
        if "TIR" in fm and "TAR" in fm:
            ref_c = safe_int(fm["TAR"].split(",")[0])
            alt_c = safe_int(fm["TIR"].split(",")[0])
            dp = ref_c + alt_c
            af = alt_c / dp if dp > 0 else 0.0
            return dp, alt_c, af

    # Mutect2 & DeepSomatic (standard AD / DP / AF or VAF)
    dp = safe_int(fm.get("DP", "0"))
    ad = 0
    if "AD" in fm and "," in fm["AD"]:
        parts = fm["AD"].split(",")
        ref_c = safe_int(parts[0])
        ad = safe_int(parts[1])
        if dp == 0:
            dp = ref_c + ad
    af = 0.0
    if "AF" in fm:
        af = safe_float(fm["AF"].split(",")[0])
    elif "VAF" in fm:
        af = safe_float(fm["VAF"].split(",")[0])
    elif dp > 0:
        af = ad / dp

    return dp, ad, af


def parse_caller_vcf(
    caller: str,
    vcf_path: pathlib.Path,
    tumor_id: str,
    normal_id: str,
    min_dp: int,
    min_ad: int,
    min_af: float,
) -> Tuple[List[str], Dict[Tuple[str, int, str, str], CallMetrics]]:
    contigs: List[str] = []
    calls: Dict[Tuple[str, int, str, str], CallMetrics] = {}
    tumor_idx: Optional[int] = None
    normal_idx: Optional[int] = None

    with open_vcf(vcf_path) as fh:
        for line in fh:
            if line.startswith("##contig="):
                contigs.append(line.strip())
                continue
            if line.startswith("##"):
                continue
            if line.startswith("#CHROM"):
                cols = line.strip().split("\t")
                samples = cols[9:]
                if len(samples) == 1:
                    tumor_idx = 0
                    normal_idx = None
                elif len(samples) >= 2:
                    if tumor_id in samples and normal_id in samples:
                        tumor_idx = samples.index(tumor_id)
                        normal_idx = samples.index(normal_id)
                    elif "TUMOR" in samples and "NORMAL" in samples:
                        tumor_idx = samples.index("TUMOR")
                        normal_idx = samples.index("NORMAL")
                    else:
                        # Default convention: [NORMAL, TUMOR]
                        normal_idx = 0
                        tumor_idx = 1
                continue

            parts = line.rstrip("\n").split("\t")
            if len(parts) < 10:
                continue
            chrom, pos_s, _vid, ref, alt, _qual, flt, _info, fmt = parts[:9]
            if flt not in ("PASS", "."):
                continue
            if "," in alt or alt == "*":
                continue

            fmt_keys = fmt.split(":")
            sample_cols = parts[9:]
            t_vals = sample_cols[tumor_idx].split(":") if tumor_idx is not None else []
            dp, ad, af = extract_sample_metrics(caller, fmt_keys, t_vals, ref, alt)

            if dp < min_dp or ad < min_ad or af < min_af:
                continue

            if normal_idx is not None:
                n_vals = sample_cols[normal_idx].split(":")
                n_dp, n_ad, n_af = extract_sample_metrics(caller, fmt_keys, n_vals, ref, alt)
            else:
                n_dp, n_ad, n_af = 0, 0, 0.0

            key = (chrom, int(pos_s), ref, alt)
            calls[key] = CallMetrics(caller, chrom, int(pos_s), ref, alt, dp, ad, af, n_dp, n_ad, n_af)

    return contigs, calls


def write_ensemble_vcf(
    out_path: pathlib.Path,
    contigs: List[str],
    normal_id: str,
    tumor_id: str,
    caller_maps: Dict[str, Dict[Tuple[str, int, str, str], CallMetrics]],
    min_callers: int,
) -> int:
    all_keys = sorted(
        {k for cmap in caller_maps.values() for k in cmap.keys()},
        key=lambda x: (x[0], x[1], x[2], x[3]),
    )
    written = 0
    with open(out_path, "w", encoding="utf-8", newline="\n") as fh:
        fh.write("##fileformat=VCFv4.2\n")
        seen_c = set()
        for c in contigs:
            if c not in seen_c:
                fh.write(c + "\n")
                seen_c.add(c)
        fh.write('##INFO=<ID=CALLERS,Number=.,Type=String,Description="Supporting somatic callers">\n')
        fh.write('##INFO=<ID=N_CALLERS,Number=1,Type=Integer,Description="Number of supporting callers">\n')
        fh.write('##FORMAT=<ID=GT,Number=1,Type=String,Description="Genotype">\n')
        fh.write('##FORMAT=<ID=DP,Number=1,Type=Integer,Description="Read depth">\n')
        fh.write('##FORMAT=<ID=AD,Number=R,Type=Integer,Description="Allelic depths for ref and alt">\n')
        fh.write('##FORMAT=<ID=AF,Number=A,Type=Float,Description="Allele fraction">\n')
        fh.write(f"#CHROM\tPOS\tID\tREF\tALT\tQUAL\tFILTER\tINFO\tFORMAT\t{normal_id}\t{tumor_id}\n")

        for key in all_keys:
            hits = [cmap[key] for name, cmap in sorted(caller_maps.items()) if key in cmap]
            if len(hits) < min_callers:
                continue
            callers_str = ",".join(h.caller for h in hits)
            # Pick Mutect2 -> DeepSomatic -> Strelka2 metrics if present for representative DP/AD/AF
            priority = {h.caller: h for h in hits}
            rep = priority.get("mutect2") or priority.get("deepsomatic") or hits[0]
            t_ref = max(0, rep.dp - rep.ad)
            n_ref = max(0, rep.normal_dp - rep.normal_ad)
            n_col = f"0/0:{rep.normal_dp}:{n_ref},{rep.normal_ad}:{rep.normal_af:.4f}"
            t_col = f"0/1:{rep.dp}:{t_ref},{rep.ad}:{rep.af:.4f}"
            chrom, pos, ref, alt = key
            fh.write(
                f"{chrom}\t{pos}\t.\t{ref}\t{alt}\t.\tPASS\t"
                f"CALLERS={callers_str};N_CALLERS={len(hits)}\tGT:DP:AD:AF\t{n_col}\t{t_col}\n"
            )
            written += 1
    return written


def main() -> None:
    ap = argparse.ArgumentParser(description="Harmonize and merge multi-caller somatic VCFs.")
    ap.add_argument("--caller-vcfs", required=True, help="Comma-separated caller=path pairs")
    ap.add_argument("--tumor-id", required=True)
    ap.add_argument("--normal-id", required=True)
    ap.add_argument("--min-dp", type=int, default=20)
    ap.add_argument("--min-ad", type=int, default=3)
    ap.add_argument("--min-af", type=float, default=0.05)
    ap.add_argument("--min-callers", type=int, default=2)
    ap.add_argument("--output", type=pathlib.Path, required=True)
    ap.add_argument("--legacy-output", type=pathlib.Path, required=True)
    args = ap.parse_args()

    caller_maps: Dict[str, Dict[Tuple[str, int, str, str], CallMetrics]] = {}
    all_contigs: List[str] = []

    for item in args.caller_vcfs.split(","):
        if "=" not in item:
            continue
        caller, path_str = item.split("=", 1)
        caller = caller.strip().lower()
        contigs, calls = parse_caller_vcf(
            caller, pathlib.Path(path_str.strip()),
            args.tumor_id, args.normal_id,
            args.min_dp, args.min_ad, args.min_af,
        )
        all_contigs.extend(contigs)
        caller_maps[caller] = calls

    effective_min = min(args.min_callers, max(1, len(caller_maps)))
    n_mod = write_ensemble_vcf(args.output, all_contigs, args.normal_id, args.tumor_id, caller_maps, effective_min)

    legacy_subset = {k: v for k, v in caller_maps.items() if k in ("mutect2", "strelka2")}
    legacy_min = 2 if len(legacy_subset) >= 2 else 1
    n_leg = write_ensemble_vcf(args.legacy_output, all_contigs, args.normal_id, args.tumor_id, legacy_subset, legacy_min)

    print(f"Harmonized callers={list(caller_maps.keys())}: modern_ensemble={n_mod}, legacy_ensemble={n_leg}")


if __name__ == "__main__":
    main()
